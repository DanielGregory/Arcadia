"""Run engine v1.2's 3-year checks on Kaggle's T4 (notebooks/kaggle_world_harness.ipynb) and bring the results home.

    python -m world.v12.kaggle_harness            # push, wait, download
    python -m world.v12.kaggle_harness --no_push  # just wait for / download the current run

The notebook clones this branch, takes the dream corpus and the seed people's records from the private dataset
arcadia-harness-data (no sealed facts), runs the harness with Qwen2.5-3B (fp16) and Qwen2.5-7B (4-bit), the v1 audit
of each, and the comparison. The worlds (with their own sealed truths) come back to data/world/v12/kaggle_out/ (never
committed); the audits and the comparison go to docs/ and site/audit/.
"""

from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "daily"))
JOB = {"notebook": "notebooks/kaggle_world_harness.ipynb", "slug": "arcadia-world-harness", "title": "Arcadia World Harness",
       "datasets": ["danieltgregory/arcadia-harness-data"]}


def main() -> None:
    from kaggle_run import USER, gpu_minutes, kaggle, push, wait
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no_push", action="store_true")
    args = ap.parse_args()
    kernel = f"{USER}/{JOB['slug']}"
    if not args.no_push:
        push(JOB)
    status = wait(kernel, poll=120)
    dest = ROOT / "data/world/v12/kaggle_out"
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        kaggle("kernels", "output", kernel, "-p", tmp, "--force")
        log = next(Path(tmp).glob("*.log"), None)
        minutes = gpu_minutes(log) if log else 0.0
        for f in (Path(tmp) / "out").glob("*"):
            shutil.copy2(f, dest / f.name)
        if log:
            shutil.copy2(log, dest / "kernel.log")
    for f in dest.glob("*.md"):
        shutil.copy2(f, ROOT / "docs" / f.name)
    for f in dest.glob("*.json"):
        if f.name.startswith(("audit_", "compare_")):
            shutil.copy2(f, ROOT / "site/audit" / f.name)
    print(f"{kernel}: {status} | {minutes:.1f} GPU minutes | results in {dest.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
