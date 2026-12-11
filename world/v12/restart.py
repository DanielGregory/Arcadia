"""Start engine v1.2's timeline from the Flight (NOT RUN: Danny decides when; docs/engine_v12_nightly.md).

    python -m world.v12.restart                 # build the new year-0 world here and stop (nothing leaves this machine)
    python -m world.v12.restart --push          # also keep v0's timeline as a fork and upload the new world

What it does:
  1. pulls v0's current state (world/sandbox.db in the private model repo) to data/world/sandbox.db;
  2. with --push, uploads a COPY of it as world/forks/v0_year<Y>.db, so the v0 timeline stays whole and can be read
     or resumed later. Nothing of v0 is deleted or changed: world/sandbox.db stays where it is;
  3. runs v0's genesis again (the Flight, autumn of year 0) into data/world/v12/corva.db and gives its people the
     traits, looks, bios and portraits they have in the v0 timeline, and the same sealed truth (world/v1/harness.py's
     seed_from_fork; the sealed facts are never printed);
  4. with --push, uploads the new world to world/v12/ for the nightly (world/v12/nightly.py) to continue.

It refuses to replace a v1.2 timeline that already exists in the model repo (that would throw its years away).
The website keeps showing v0 until the first v1.2 night publishes (world/run_day.py --engine v12).
"""

from __future__ import annotations

import argparse
import os
import shutil
import sqlite3
import sys
from pathlib import Path

from world.v12.nightly import DB, REPO, ROOT, STATE_DIR


def exists_remote(path: str) -> bool:
    from huggingface_hub import list_repo_files
    return path in list_repo_files(REPO)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--push", action="store_true", help="keep v0 as a fork in the model repo and upload the new world")
    ap.add_argument("--seed", type=int, default=1717, help="genesis seed (v0's own)")
    args = ap.parse_args()
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    os.environ["WORLD_DB"] = str(DB)
    os.environ["WORLD_RULES"] = "config/rules_v12.yaml"
    sys.path.insert(0, str(ROOT))

    if exists_remote(f"{STATE_DIR}/{DB.name}"):
        sys.exit(f"{REPO}/{STATE_DIR}/{DB.name} already exists: the v1.2 timeline has started. Not replacing it.")

    from world import state
    state.pull()
    v0 = sqlite3.connect(f"file:{state.DB_PATH}?mode=ro", uri=True)
    year = v0.execute("select coalesce(max(year), 0) from vital_signs").fetchone()[0]
    v0.close()
    fork = ROOT / f"data/world/forks/v0_year{year}.db"
    fork.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(state.DB_PATH, fork)
    print(f"v0 timeline at year {year} copied to {fork.relative_to(ROOT)}")

    if DB.exists():
        keep = DB.with_suffix(".before_restart.db")
        shutil.move(DB, keep)
        print(f"an earlier local v1.2 world was moved aside to {keep.relative_to(ROOT)}")
    DB.parent.mkdir(parents=True, exist_ok=True)
    import world.db as W
    import world.genesis as G
    W.DB_PATH = DB
    G.create = lambda path=DB: W.create(DB)
    G.genesis(args.seed)
    from world.db import connect
    from world.v1 import schema
    from world.v1.harness import seed_from_fork
    con = connect(DB)
    n = seed_from_fork(con, fork)
    schema.ensure(con)
    con.commit()
    con.close()
    print(f"new world at the Flight: {n} people carried over from the v0 timeline -> {DB.relative_to(ROOT)}")

    if not args.push:
        print("not uploaded (run with --push to start the timeline)")
        return
    from huggingface_hub import HfApi
    remote_fork = f"world/forks/{fork.name}"
    if not exists_remote(remote_fork):
        HfApi().upload_file(path_or_fileobj=str(fork), path_in_repo=remote_fork, repo_id=REPO,
                            commit_message=f"world: v0 timeline kept as a fork at year {year}")
        print(f"v0 kept as {REPO}/{remote_fork}")
    from world.v1.archive import push
    push(DB, STATE_DIR, REPO, message="world v1.2: a new timeline from the Flight")
    print(f"v1.2 timeline started at {REPO}/{STATE_DIR}")


if __name__ == "__main__":
    main()
