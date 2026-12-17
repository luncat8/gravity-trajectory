"""Unit tests for experiments/run_common.py (stdlib unittest)."""

from __future__ import annotations

import base64
from datetime import datetime
import http.client
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import run_common  # noqa: E402


TINY_PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR").decode("ascii")


class RunCommonUnitTest(unittest.TestCase):
    def test_sanitize_slug_and_file_stamp(self) -> None:
        self.assertEqual(run_common.sanitize_slug("../Weird Name!!"), "weird-name")
        self.assertEqual(run_common.sanitize_slug("   ", fallback="fb"), "fb")
        self.assertEqual(len(run_common.sanitize_slug("a" * 200, max_len=24)), 24)
        dt = datetime(2026, 12, 17, 9, 5, 3)
        self.assertEqual(run_common.format_file_stamp(dt), "2026-12-17-09-05-03")

    def test_resolve_under_rejects_escape(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            ok = run_common.resolve_under(root, "experiments/logs", "logs-dir")
            self.assertEqual(ok, (root / "experiments" / "logs").resolve())
            with self.assertRaises(ValueError):
                run_common.resolve_under(root, "../outside", "page")

    def test_save_evidence_writes_log_and_frames_with_collision_suffix(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            logs_dir = root / "experiments" / "logs"
            when = datetime(2026, 12, 17, 14, 30, 5)
            payload = {
                "prefix": "WebGL Smoke",
                "log": "14:30:05.001 PASS\r\n",
                "frames": [{"label": "Classic Field", "mime": "image/png", "data": TINY_PNG}],
            }
            first = run_common.save_evidence(logs_dir, root, payload, when=when)
            second = run_common.save_evidence(logs_dir, root, payload, when=when)
            self.assertEqual(first["log"], "experiments/logs/webgl-smoke-2026-12-17-14-30-05.log")
            self.assertEqual(
                first["frames"],
                ["experiments/logs/webgl-smoke-2026-12-17-14-30-05-frames/01-classic-field.png"],
            )
            self.assertEqual(second["log"], "experiments/logs/webgl-smoke-2026-12-17-14-30-05-2.log")
            self.assertEqual((root / first["log"]).read_bytes(), b"14:30:05.001 PASS\n")

    def test_save_evidence_atomic_on_bad_frame(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            logs_dir = root / "experiments" / "logs"
            payload = {
                "prefix": "smoke",
                "log": "ok\n",
                "frames": [
                    {"label": "good", "mime": "image/png", "data": TINY_PNG},
                    {"label": "bad", "mime": "image/svg+xml", "data": TINY_PNG},
                ],
            }
            with self.assertRaises(ValueError):
                run_common.save_evidence(logs_dir, root, payload)
            self.assertFalse(logs_dir.exists())

    def test_save_evidence_rejects_invalid_base64_and_too_many_frames(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            logs_dir = root / "experiments" / "logs"
            with self.assertRaises(ValueError):
                run_common.save_evidence(
                    logs_dir, root, {"log": "x", "frames": [{"mime": "image/png", "data": "!!!"}]}
                )
            too_many = [{"mime": "image/png", "data": TINY_PNG} for _ in range(run_common.MAX_FRAMES + 1)]
            with self.assertRaises(ValueError):
                run_common.save_evidence(logs_dir, root, {"log": "x", "frames": too_many})


class RunCommonHttpTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / "experiments").mkdir()
        (self.root / "experiments" / "page.html").write_text("<!doctype html><p>ok</p>", encoding="utf-8")
        self.server, _ = run_common.create_server(
            host="127.0.0.1",
            port=0,
            page="experiments/page.html",
            name="webgl-smoke",
            logs_dir="experiments/logs",
            root=self.root,
            quiet=True,
        )
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        self._tmp.cleanup()

    def _request(self, method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            resp = conn.getresponse()
            data = resp.read()
            return resp.status, dict(resp.getheaders()), data
        finally:
            conn.close()

    def test_coop_coep_headers_and_no_cors(self) -> None:
        status, headers, body = self._request("GET", "/experiments/page.html")
        lower = {k.lower(): v for k, v in headers.items()}
        self.assertEqual(status, 200)
        self.assertIn(b"ok", body)
        self.assertEqual(lower.get("cross-origin-opener-policy"), "same-origin")
        self.assertEqual(lower.get("cross-origin-embedder-policy"), "require-corp")
        self.assertEqual(lower.get("cache-control"), "no-store")
        self.assertEqual(lower.get("x-content-type-options"), "nosniff")
        for key in lower:
            self.assertFalse(key.startswith("access-control-"), f"unexpected CORS header: {key}")

    def test_root_redirects_to_default_page(self) -> None:
        status, headers, _ = self._request("GET", "/?run=fft")
        lower = {k.lower(): v for k, v in headers.items()}
        self.assertEqual(status, 302)
        self.assertEqual(lower.get("location"), "/experiments/page.html?run=fft")

    def test_post_evidence_same_origin_and_cross_origin_rejection(self) -> None:
        body = json.dumps({
            "prefix": "smoke",
            "log": "12:00:00.000 PASS\n",
            "frames": [{"label": "shot", "mime": "image/png", "data": TINY_PNG}],
        }).encode("utf-8")
        # Cross-origin POST must be rejected with 403
        st_bad, _, _ = self._request(
            "POST",
            "/__evidence",
            body=body,
            headers={
                "Content-Type": "application/json",
                "Origin": "http://evil.example:9999",
            },
        )
        self.assertEqual(st_bad, 403)
        self.assertFalse((self.root / "experiments" / "logs").exists())

        # Same-origin POST succeeds
        st_ok, _, raw = self._request(
            "POST",
            "/__evidence",
            body=body,
            headers={
                "Content-Type": "application/json",
                "Origin": f"http://127.0.0.1:{self.port}",
            },
        )
        self.assertEqual(st_ok, 200)
        parsed = json.loads(raw.decode("utf-8"))
        self.assertTrue(parsed["ok"])
        self.assertTrue((self.root / parsed["log"]).is_file())
        self.assertEqual(len(parsed["frames"]), 1)
        self.assertTrue((self.root / parsed["frames"][0]).is_file())

        # OPTIONS does not grant CORS preflight
        st_opt, hdr_opt, _ = self._request("OPTIONS", "/__evidence")
        self.assertEqual(st_opt, 405)
        self.assertNotIn("access-control-allow-origin", {k.lower() for k in hdr_opt})

        # Unknown POST endpoint returns 404
        st_404, _, _ = self._request("POST", "/other", body=b"{}")
        self.assertEqual(st_404, 404)


if __name__ == "__main__":
    unittest.main()
