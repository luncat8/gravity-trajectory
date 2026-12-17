"""Small stdlib HTTP server for real-browser GPU smoke tests.

Serves the repository root with cross-origin isolation headers (COOP/COEP) and
no permissive CORS setup so browsers unlock high-resolution timers and
SharedArrayBuffer while staying strictly same-origin. Pages can POST captured
logs and screenshots to /__evidence to save them into experiments/logs/.
"""

from __future__ import annotations

import argparse
import base64
import binascii
from datetime import datetime
from functools import partial
import http.server
import json
from pathlib import Path
import re
import shutil
import socketserver
import sys
import threading
import urllib.parse
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PAGE = "experiments/webgl-smoke.html"
DEFAULT_NAME = "webgl-smoke"
DEFAULT_LOGS_DIR = "experiments/logs"

MAX_BODY_BYTES = 32 * 1024 * 1024
MAX_LOG_CHARS = 2_000_000
MAX_FRAMES = 32
MAX_FRAME_BYTES = 8 * 1024 * 1024
ALLOWED_MIMES = {
    "image/webp": ".webp",
    "image/png": ".png",
    "image/jpeg": ".jpg",
}

_SLUG_RE = re.compile(r"[^a-z0-9]+")
_SAVE_LOCK = threading.Lock()


def sanitize_slug(value: str, fallback: str = "item", max_len: int = 64) -> str:
    """Reduce an arbitrary string to a safe lowercase ASCII filename slug."""
    cleaned = _SLUG_RE.sub("-", str(value or "").strip().lower()).strip("-")
    if not cleaned:
        cleaned = fallback
    return cleaned[:max_len].strip("-") or fallback


def format_file_stamp(when: datetime | None = None) -> str:
    """Return a compact local timestamp matching YYYY-MM-DD-HH-MM-SS."""
    return (when or datetime.now()).strftime("%Y-%m-%d-%H-%M-%S")


def resolve_under(root: Path, rel_or_abs: str | Path, label: str) -> Path:
    """Resolve a path and enforce that it stays inside root."""
    base = root.resolve()
    candidate = Path(rel_or_abs)
    if not candidate.is_absolute():
        candidate = base / candidate
    resolved = candidate.resolve()
    try:
        resolved.relative_to(base)
    except ValueError as exc:
        raise ValueError(f"{label} must stay inside repository root: {rel_or_abs}") from exc
    return resolved


def validate_frames(raw_frames: object) -> list[tuple[str, str, bytes]]:
    """Decode and validate all evidence frames before touching the filesystem."""
    if raw_frames is None:
        return []
    if not isinstance(raw_frames, list):
        raise ValueError("frames must be a list")
    if len(raw_frames) > MAX_FRAMES:
        raise ValueError(f"too many frames ({len(raw_frames)} > {MAX_FRAMES})")
    decoded: list[tuple[str, str, bytes]] = []
    for idx, item in enumerate(raw_frames, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"frame {idx} must be an object")
        mime = str(item.get("mime", "")).strip().lower()
        ext = ALLOWED_MIMES.get(mime)
        if not ext:
            raise ValueError(f"frame {idx} has unsupported mime type: {mime!r}")
        data_b64 = item.get("data")
        if not isinstance(data_b64, str) or not data_b64:
            raise ValueError(f"frame {idx} is missing base64 data")
        try:
            payload = base64.b64decode(data_b64, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError(f"frame {idx} has invalid base64 data") from exc
        if not payload:
            raise ValueError(f"frame {idx} is empty")
        if len(payload) > MAX_FRAME_BYTES:
            raise ValueError(f"frame {idx} exceeds {MAX_FRAME_BYTES} bytes")
        label = sanitize_slug(str(item.get("label", "")), fallback=f"frame-{idx:02d}", max_len=48)
        decoded.append((label, ext, payload))
    return decoded


def save_evidence(
    logs_dir: Path,
    root: Path,
    payload: dict[str, object],
    default_prefix: str = DEFAULT_NAME,
    when: datetime | None = None,
) -> dict[str, object]:
    """Validate and atomically write a log file and optional screenshot frames."""
    if not isinstance(payload, dict):
        raise ValueError("payload must be a JSON object")
    log_text = payload.get("log")
    if not isinstance(log_text, str):
        raise ValueError("log must be a string")
    if len(log_text) > MAX_LOG_CHARS:
        raise ValueError(f"log exceeds {MAX_LOG_CHARS} characters")
    prefix = sanitize_slug(str(payload.get("prefix", default_prefix)), fallback=default_prefix)
    frames = validate_frames(payload.get("frames"))
    stamp = format_file_stamp(when)
    root_resolved = root.resolve()
    logs_resolved = resolve_under(root_resolved, logs_dir, "logs-dir")

    with _SAVE_LOCK:
        logs_resolved.mkdir(parents=True, exist_ok=True)
        stem = f"{prefix}-{stamp}"
        log_path = logs_resolved / f"{stem}.log"
        frames_dir = logs_resolved / f"{stem}-frames"
        suffix = 2
        while log_path.exists() or frames_dir.exists():
            stem = f"{prefix}-{stamp}-{suffix}"
            log_path = logs_resolved / f"{stem}.log"
            frames_dir = logs_resolved / f"{stem}-frames"
            suffix += 1

        written_frames: list[str] = []
        tmp_log = logs_resolved / f".{stem}.log.tmp"
        tmp_frames = logs_resolved / f".{stem}-frames.tmp"
        try:
            tmp_log.write_text(log_text.replace("\r\n", "\n"), encoding="utf-8")
            if frames:
                tmp_frames.mkdir(parents=True, exist_ok=False)
                for idx, (label, ext, raw) in enumerate(frames, start=1):
                    fname = f"{idx:02d}-{label}{ext}"
                    (tmp_frames / fname).write_bytes(raw)
                    written_frames.append(
                        (frames_dir / fname).relative_to(root_resolved).as_posix()
                    )
                tmp_frames.rename(frames_dir)
            tmp_log.rename(log_path)
        except Exception:
            tmp_log.unlink(missing_ok=True)
            if tmp_frames.exists():
                shutil.rmtree(tmp_frames, ignore_errors=True)
            if frames_dir.exists():
                shutil.rmtree(frames_dir, ignore_errors=True)
            log_path.unlink(missing_ok=True)
            raise

    return {
        "ok": True,
        "log": log_path.relative_to(root_resolved).as_posix(),
        "frames": written_frames,
    }


def _same_origin(origin: str, host_header: str) -> bool:
    if not origin:
        return True
    parsed = urllib.parse.urlparse(origin)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    return parsed.netloc.lower() == (host_header or "").strip().lower()


class IsolatedRequestHandler(http.server.SimpleHTTPRequestHandler):
    """Static handler enforcing COOP/COEP, no-store, nosniff, and no CORS."""

    def __init__(
        self,
        *args,
        directory: str,
        root: Path,
        logs_dir: Path,
        default_prefix: str,
        default_page_rel: str,
        quiet: bool = False,
        **kwargs,
    ) -> None:
        self._root = root
        self._logs_dir = logs_dir
        self._default_prefix = default_prefix
        self._default_page_rel = default_page_rel
        self._quiet = quiet
        super().__init__(*args, directory=directory, **kwargs)

    def end_headers(self) -> None:
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        if not self._quiet:
            super().log_message(format, *args)

    def _send_json(self, code: int, body: dict[str, object]) -> None:
        raw = json.dumps(body, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path in ("", "/"):
            target = "/" + self._default_page_rel.lstrip("/")
            if parsed.query:
                target += "?" + parsed.query
            self.send_response(302)
            self.send_header("Location", target)
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path != "/__evidence":
            self._send_json(404, {"ok": False, "error": "not found"})
            return
        origin = self.headers.get("Origin", "")
        host = self.headers.get("Host", "")
        if origin and not _same_origin(origin, host):
            self._send_json(403, {"ok": False, "error": "cross-origin post rejected"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"ok": False, "error": "invalid Content-Length"})
            return
        if length < 0 or length > MAX_BODY_BYTES:
            self._send_json(413, {"ok": False, "error": "payload too large"})
            return
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"ok": False, "error": "invalid JSON"})
            return
        try:
            result = save_evidence(self._logs_dir, self._root, payload, self._default_prefix)
        except ValueError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
            return
        except OSError as exc:
            self._send_json(500, {"ok": False, "error": f"write failed: {exc.strerror or exc}"})
            return
        if not self._quiet:
            print(
                f"[evidence] saved {result['log']} ({len(result['frames'])} frame(s))",
                flush=True,
            )
        self._send_json(200, result)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._send_json(405, {"ok": False, "error": "method not allowed"})


class ReusableThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def create_server(
    host: str = "127.0.0.1",
    port: int = 8000,
    page: str = DEFAULT_PAGE,
    name: str = DEFAULT_NAME,
    logs_dir: str = DEFAULT_LOGS_DIR,
    root: Path = ROOT,
    quiet: bool = False,
) -> tuple[ReusableThreadingHTTPServer, str]:
    """Build a configured HTTP server and return (server, page_rel_posix)."""
    root_resolved = root.resolve()
    page_path = resolve_under(root_resolved, page, "page")
    if not page_path.is_file():
        raise FileNotFoundError(f"page does not exist: {page_path}")
    logs_path = resolve_under(root_resolved, logs_dir, "logs-dir")
    page_rel = page_path.relative_to(root_resolved).as_posix()
    prefix = sanitize_slug(name, fallback=DEFAULT_NAME)
    handler = partial(
        IsolatedRequestHandler,
        directory=str(root_resolved),
        root=root_resolved,
        logs_dir=logs_path,
        default_prefix=prefix,
        default_page_rel=page_rel,
        quiet=quiet,
    )
    server = ReusableThreadingHTTPServer((host, port), handler)
    return server, page_rel


def build_parser(default_page: str = DEFAULT_PAGE, default_name: str = DEFAULT_NAME) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Serve a COOP/COEP-isolated real-browser GPU test page."
    )
    parser.add_argument("--page", default=default_page, help=f"HTML page under repo root (default: {default_page})")
    parser.add_argument("--name", default=default_name, help=f"Evidence filename prefix (default: {default_name})")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Bind port; 0 picks a free port (default: 8000)")
    parser.add_argument("--query", default="", help="Optional query string (e.g. run=all)")
    parser.add_argument("--logs-dir", default=DEFAULT_LOGS_DIR, help=f"Directory for saved logs/frames (default: {DEFAULT_LOGS_DIR})")
    parser.add_argument("--no-open", action="store_true", help="Do not open the URL in a browser")
    parser.add_argument("--quiet", action="store_true", help="Suppress request log lines")
    return parser


def main(
    default_page: str = DEFAULT_PAGE,
    default_name: str = DEFAULT_NAME,
    argv: list[str] | None = None,
) -> int:
    args = build_parser(default_page, default_name).parse_args(argv)
    try:
        server, page_rel = create_server(
            host=args.host,
            port=args.port,
            page=args.page,
            name=args.name,
            logs_dir=args.logs_dir,
            root=ROOT,
            quiet=args.quiet,
        )
    except (ValueError, FileNotFoundError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    bound_host, bound_port = server.server_address[:2]
    url_host = "127.0.0.1" if bound_host in ("0.0.0.0", "") else bound_host
    query = args.query.lstrip("?")
    url = f"http://{url_host}:{bound_port}/{page_rel}"
    if query:
        url += f"?{query}"

    print(f"serving {ROOT} at http://{bound_host}:{bound_port}/", flush=True)
    print(f"page    {url}", flush=True)
    print("headers COOP=same-origin COEP=require-corp Cache-Control=no-store (no CORS)", flush=True)
    print(f"logs    {args.logs_dir}", flush=True)
    print("press Ctrl-C to stop", flush=True)

    if not args.no_open:
        threading.Timer(0.25, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
