#!/usr/bin/env python3
"""Serve the GravityGPU WebGL2 browser smoke harness with COOP/COEP headers."""

import run_common

if __name__ == "__main__":
    raise SystemExit(run_common.main("experiments/webgl-smoke.html", "webgl-smoke"))
