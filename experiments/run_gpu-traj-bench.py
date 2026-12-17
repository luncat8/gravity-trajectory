#!/usr/bin/env python3
"""Serve the GPU-vs-CPU trajectory feasibility benchmark with COOP/COEP headers."""

import run_common

if __name__ == "__main__":
    raise SystemExit(run_common.main("experiments/gpu-traj-bench.html", "gpu-traj-bench"))
