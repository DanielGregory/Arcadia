"""The world engine's nightly run: one day of the real world = one year of Corva (four seasons).

    python -m world.run_day                   # the year's remaining seasons, within the 2-hour ceiling
    python -m world.run_day --ceiling 3600    # a different ceiling, in seconds
    python -m world.run_day --no_git          # don't commit and push the reports
    python -m world.run_day --engine v12      # engine v1.2 instead: the year runs on Kaggle's T4 (see run_v12 below)

Run by a scheduled task at about 3:30 AM Central (sandbox only: it touches nothing of production; the
morning wallpaper is a separate job at 7:41). Steps:
  1. state: pull the sandbox file from the private model repo if this machine doesn't have it (a fresh
     cloud session never does), and the run 5 checkpoint (world/state.py);
  2. seasons: run world.run_season once per season, each in its own process (so every model's memory is
     given back between seasons), until the year ends with its winter, which also writes the year's
     chronicle. Before each season it checks the clock: a season is only started if, at the slowest
     pace seen so far (25 minutes before any is seen), it would finish inside the ceiling. What doesn't
     fit is left for the next night, and said so;
  3. after every season: the state is pushed back (a crash loses at most one season);
  4. at the end: the snapshot is published to the sandbox_* tables (world/publish.py), and the season
     logs and the year's chronicle are committed and pushed to main.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time

from world import state
from world.db import DB_PATH, ROOT, connect
from world.tick import next_time

FIRST_GUESS = 25 * 60     # seconds a season might take before one has been timed tonight
SAFETY = 5 * 60           # kept free at the end for the publish and the git push


def git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(ROOT), *args], check=True, capture_output=True, text=True).stdout


def push_reports(files: list[str], message: str) -> None:
    git("add", *[f for f in files if (ROOT / f).exists()])
    git("commit", "-m", message)
    for attempt in range(4):
        try:
            git("pull", "--rebase", "origin", "main")
            git("push", "origin", "HEAD:main")
            print("reports pushed")
            return
        except subprocess.CalledProcessError as err:
            print(f"push failed ({err.stderr.strip()}); retrying", flush=True)
            time.sleep(2 ** (attempt + 1))
    sys.exit("could not push the reports (the state and the published snapshot are safe)")


def run_v12(no_git: bool) -> None:
    """Engine v1.2's night (docs/engine_v12_nightly.md). The year runs on Kaggle's T4 (the 7B storyteller needs a
    GPU this machine doesn't have): the notebook pulls Corva's state from the private model repo, runs the
    remaining seasons, pushes the state back after each one and returns only the season logs and the year's
    chronicle (nothing sealed). Then, here: the reports go to docs/v12/, the state is pulled with its year
    shards, put back together and published to the sandbox_* tables (a full replace, like v0's), and the
    reports are committed to main."""
    import os
    import shutil
    from pathlib import Path
    from world.v1 import archive
    from world.v12 import nightly
    out = ROOT / "out/world_nightly"
    shutil.rmtree(out, ignore_errors=True)
    subprocess.run([sys.executable, str(ROOT / "daily/kaggle_run.py"), "world"], cwd=ROOT, check=True)
    summary_path = out / "summary.json"
    if not summary_path.exists():
        sys.exit("the Kaggle run returned no summary: nothing published (the state on the model repo is whole up to "
                 "its last finished season)")
    summary = json.loads(summary_path.read_text())
    docs = nightly.DOCS
    docs.mkdir(parents=True, exist_ok=True)
    files = []
    for f in sorted(out.glob("*.md")):
        shutil.copy2(f, docs / f.name)
        files.append(str((docs / f.name).relative_to(ROOT)))
    print(json.dumps(summary), flush=True)
    if not summary.get("seasons"):
        print("no season ran tonight; nothing to publish")
        return
    nightly.pull(nightly.DB, shards=True)
    merged = Path(str(nightly.DB) + ".merged")
    archive.merged_copy(nightly.DB, merged)
    env = {**os.environ, "WORLD_DOCS": str(docs), "WORLD_RULES": str(ROOT / "config/rules_v12.yaml")}
    subprocess.run([sys.executable, "-m", "world.publish", "--db", str(merged)], cwd=ROOT, check=True, env=env)
    merged.unlink(missing_ok=True)
    done = summary["seasons"]
    if files and not no_git:
        push_reports(files, f"World engine v1.2: {', '.join(d['season'] for d in done)} of year {done[-1]['year']} "
                            f"(nightly run on Kaggle, {summary.get('minutes', 0):.0f} min)")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ceiling", type=int, default=7200, help="seconds the whole run may take (default: 2 hours)")
    ap.add_argument("--no_git", action="store_true")
    ap.add_argument("--max_seasons", type=int, default=4)
    ap.add_argument("--engine", choices=["v0", "v12"], default="v0",
                    help="v0: the current nightly (this machine). v12: engine v1.2 on Kaggle (not switched on yet)")
    args = ap.parse_args()
    if args.engine == "v12":
        return run_v12(args.no_git)
    t0 = time.time()
    if not DB_PATH.exists():
        state.pull()
    state.ensure_checkpoint()

    done, slowest, files = [], 0.0, []
    for _ in range(args.max_seasons):
        con = connect()
        year, season, tick = next_time(con)
        con.close()
        pace = slowest or FIRST_GUESS
        left = args.ceiling - (time.time() - t0) - SAFETY
        if pace > left:
            print(f"stopping before {season} of year {year}: it might take {pace / 60:.0f} min and {left / 60:.0f} min are left. "
                  f"It runs next night.", flush=True)
            break
        print(f"--- season {tick}: {season}, year {year} ({(time.time() - t0) / 60:.0f} min in)", flush=True)
        s0 = time.time()
        subprocess.run([sys.executable, "-m", "world.run_season"], cwd=ROOT, check=True)
        took = time.time() - s0
        slowest = max(slowest, took)
        done.append({"tick": tick, "season": season, "year": year, "minutes": round(took / 60, 1)})
        files.append(f"docs/season{tick}_log.md")
        if season == "winter":
            files.append(f"docs/chronicle_year{year}.md")
        state.push(f"world: after season {tick} ({season}, year {year})")
        if season == "winter":
            break                              # the year is done: one day, one year
    # anyone promoted to principal tonight gets a portrait in the chosen style (Kaggle GPU; first candidate adopted)
    try:
        from world.db import connect as _c
        from world.portraits import auto_portraits
        if time.time() - t0 < args.ceiling - 20 * 60:
            n = auto_portraits(_c())
            if n:
                print(f"portraits painted for {n} new principal(s)", flush=True)
                state.push("world: portraits for new principals")
                done = done or [{"tick": None, "season": "portraits", "year": None, "minutes": 0}]
    except BaseException as err:  # noqa: BLE001  (Kaggle unavailable, say: never lose a night's seasons to it)
        print(f"new principals' portraits not painted: {err}", flush=True)
    # portraits Danny picked on the review page since the last run become the people's portraits and references
    try:
        from world.portraits import adopt
        if adopt():
            state.push("world: adopted portrait picks")
            done = done or [{"tick": None, "season": "portraits", "year": None, "minutes": 0}]
    except Exception as err:  # noqa: BLE001  (never lose a night's seasons to the portrait step)
        print(f"portrait picks not adopted: {err}", flush=True)
    if done:
        subprocess.run([sys.executable, "-m", "world.publish"], cwd=ROOT, check=True)
    total = (time.time() - t0) / 60
    print(json.dumps({"seasons": done, "total_minutes": round(total, 1), "ceiling_minutes": args.ceiling / 60}), flush=True)
    done = [d for d in done if d["tick"] is not None]
    if done and not args.no_git:
        last = done[-1]
        push_reports(files, f"World engine: {', '.join(d['season'] for d in done)} of year {last['year']} (nightly run, {total:.0f} min)")


if __name__ == "__main__":
    main()
