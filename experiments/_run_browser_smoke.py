#!/usr/bin/env python3
"""Serve the real-browser smoke harness from the repository root.

Usage: python3 experiments/_run_browser_smoke.py [--port 8765] [--no-open]
Open the printed URL in the browser/device being measured. The server intentionally
uses same-origin HTTP rather than file:// or a cross-origin test fixture.
"""
from __future__ import annotations

import argparse
import functools
import http.server
from pathlib import Path
import webbrowser

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--no-open', action='store_true', help='print URL without opening a browser')
    args = parser.parse_args()
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    try:
        server = http.server.ThreadingHTTPServer(('0.0.0.0', args.port), handler)
    except OSError as exc:
        parser.error(f'cannot listen on port {args.port}: {exc}')
    url = f'http://127.0.0.1:{server.server_port}/experiments/browser-smoke.html'
    print(f'Browser smoke harness: {url}', flush=True)
    print('Stop with Ctrl+C. Open this URL in the target real browser; export the log and screenshot from the page.', flush=True)
    if not args.no_open:
        try:
            webbrowser.open(url)
        except Exception as exc:  # browser launch is optional; server remains usable
            print(f'Could not auto-open browser: {exc}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopping browser smoke server.', flush=True)
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
