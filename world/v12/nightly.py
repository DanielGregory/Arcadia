"""Engine v1.2's nightly run, on a Kaggle T4 (pick 2): one day of the real world = one year of Corva (four seasons).

    python -m world.v12.nightly                    # on Kaggle: pull the state, run the year's remaining seasons, push the state
    python -m world.v12.nightly --out /kaggle/working/nightly    # also copy the season logs, the chronicle and a summary there

The storyteller is Qwen2.5-7B-Instruct in 4-bit (docs/compare_k3_3B_7B.md: 31 distinct acts per 100 against the 3B's 13,
and far less hostility), the reader of dreams the 1.5B model, and the dreams are run 5's own (world/v12/dreams.py), all on
the GPU. The state lives in the PRIVATE model repo (DannyGregs/arcadia-dreams, folder world/v12/): the hot file and
write-once yearly shards (world/v1/archive.py). It holds the sealed truth, so it goes nowhere else: Kaggle's output gets
only the season logs (world/v12/log.py), the year's chronicles and a summary, all public-safe.

Steps:
  1. pull the hot file (and nothing else: the engine reads only the last two years);
  2. run seasons until the year's winter is done, or until the next season might not fit in the ceiling; before each
     season the file is copied, so a crash rolls back to the last whole season rather than pushing half of one;
  3. at the winter: the chroniclers' histories of the year (stored in the world, and written to the docs folder);
  4. move history older than two years into a shard; push the hot file and any new shard.

world/run_day.py --engine v12 starts this on Kaggle (daily/kaggle_run.py, job "world"), then publishes and commits.
Nothing runs it until Danny turns the nightly back on with the new engine.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REPO = "DannyGregs/arcadia-dreams"
STATE_DIR = "world/v12"                       # in the private model repo
DB = ROOT / "data/world/v12/corva.db"         # the hot file (git-ignored, like all of data/)
DOCS = ROOT / "docs/v12"                      # season logs and chronicles of the v1.2 timeline (v0's stay in docs/)
FIRST_GUESS = 12 * 60                         # seconds a season might take on a T4 before one is timed (the k3 runs: ~6.4 min)


def pull(db: Path = DB, repo_dir: str = STATE_DIR, shards: bool = False) -> Path:
    """The hot file from the private repo (and, for reports and publishing, the shards)."""
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    from huggingface_hub import hf_hub_download, list_repo_files
    db.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(hf_hub_download(REPO, f"{repo_dir}/{db.name}", force_download=True), db)
    if shards:
        from world.v1.archive import shard_dir
        for f in list_repo_files(REPO):
            if f.startswith(f"{repo_dir}/archive/"):
                dest = shard_dir(db) / Path(f).name
                if not dest.exists():
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy(hf_hub_download(REPO, f), dest)
    print(f"state pulled from {REPO}/{repo_dir}", flush=True)
    return db


def write_chronicle(con, docs: Path, year: int) -> Path | None:
    """docs/v12/chronicle_year<Y>.md: the chroniclers' histories of the year, as stored, held back where publishing would."""
    from world.db import one, rows
    from world.publish import secret_guard
    leaks = secret_guard(con)
    cs = [c for c in rows(con, "select author_id, title, text from chronicles where year = ? and kind = 'chronicle' order by id", year)
          if not leaks(c["author_id"], c["text"])]
    if not cs:
        return None
    lines = [f"# The chronicles of year {year} (engine v1.2)", "",
             "Each chronicler's history of the year, as their house tells it: claims, not the record.", ""]
    for c in cs:
        who = one(con, "select name from people where id = ?", c["author_id"]) if c["author_id"] else None
        lines += [f"## {c['title'] or 'A history of the year'}" + (f" ({who['name']})" if who else ""), "", c["text"].strip(), ""]
    docs.mkdir(parents=True, exist_ok=True)
    path = docs / f"chronicle_year{year}.md"
    path.write_text("\n".join(lines), encoding="utf-8")
    return path


def run_year(db: Path, docs: Path, llm: str, device: str | None, interpret: int, ceiling: int, max_seasons: int, seed: int,
             after_season=None) -> dict:
    """after_season(entry) runs once each season is whole and committed (the nightly pushes the state there,
    so a crash later in the night loses at most the season it was in)."""
    os.environ["WORLD_DB"] = str(db)
    os.environ["WORLD_RULES"] = "config/rules_v12.yaml"
    os.environ["WORLD_DOCS"] = str(docs)
    sys.path.insert(0, str(ROOT))
    from world import tick as T
    from world.db import connect
    from world.llm import Instruct
    from world.v1 import schema, writer
    from world.v1.archive import archive_old_years
    from world.v1.harness import chronicles
    from world.v12 import log as LOG
    from world.v12 import season as S12
    from world.v12.dreams import Run5Dreams
    from world.v12 import plantings as PL
    import datetime as dt
    t0 = time.time()
    R = T.load_rules()
    model = {"3B": "Qwen/Qwen2.5-3B-Instruct", "7B": "Qwen/Qwen2.5-7B-Instruct"}[llm]
    dt = "float16" if device else "bfloat16"
    teller = Instruct(model, dtype=dt, device=device, load_4bit=(llm == "7B"))
    reader = Instruct(R["interpretation"]["model"], dtype=dt, device=device)
    dreams = Run5Dreams(R, device or "cpu")
    print(f"models loaded in {time.time() - t0:.0f} s on {device or 'cpu'}", flush=True)
    writer.LLM = teller
    done, slowest = [], 0.0
    for _ in range(max_seasons):
        con = connect(db)
        schema.ensure(con)
        year, season, tick = T.next_time(con)
        left = ceiling - (time.time() - t0)
        if (slowest or FIRST_GUESS) > left:
            print(f"stopping before {season} of year {year}: {left / 60:.0f} min left. It runs next night.", flush=True)
            con.close()
            break
        con.close()
        backup = db.with_suffix(".before_season.db")
        shutil.copy(db, backup)
        con = connect(db)
        s0 = time.time()
        try:
            ctx = {"dreams": dreams, "llm": teller, "extractor": teller, "interpreter": reader, "llm_houses": 99, "interpret_n": interpret,
                   "plantings": PL.load(), "today": dt.date.today()}
            out = S12.run(con, R, random.Random(seed * 1000 + tick), ctx)
            con.commit()
            LOG.write(con, docs, year, season, tick, out["stats"])
            chron = None
            if season == "winter":
                n = chronicles(con, teller, year, R)
                con.commit()
                chron = write_chronicle(con, docs, year)
                print(f"  chronicles of year {year}: {n}", flush=True)
                archive_old_years(con, db, keep=2)
            con.commit()
            con.close()
        except BaseException:
            con.close()
            shutil.copy(backup, db)          # never push half a season
            raise
        took = time.time() - s0
        slowest = max(slowest, took)
        done.append({"tick": tick, "season": season, "year": year, "minutes": round(took / 60, 1),
                     "log": f"season{tick}_log.md", "chronicle": chron.name if season == "winter" and chron else None})
        print(f"y{year} {season}: {took / 60:.1f} min", flush=True)
        if after_season:
            after_season(done[-1])
        if season == "winter":
            break
    return {"seasons": done, "minutes": round((time.time() - t0) / 60, 1), "llm": llm, "device": device or "cpu"}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--llm", choices=["3B", "7B"], default="7B")
    ap.add_argument("--device", default="cuda")
    ap.add_argument("--interpret", type=int, default=4, help="dreams read by the 1.5B model each season (the most-told ones)")
    ap.add_argument("--ceiling", type=int, default=3 * 3600, help="seconds the seasons may take (Kaggle allows 12 hours)")
    ap.add_argument("--max_seasons", type=int, default=4)
    ap.add_argument("--seed", type=int, default=1717)
    ap.add_argument("--db", type=Path, default=DB)
    ap.add_argument("--no_pull", action="store_true", help="use the hot file already here")
    ap.add_argument("--no_push", action="store_true", help="don't upload the state (a test)")
    ap.add_argument("--out", type=Path, help="copy the season logs, the chronicle and summary.json here (Kaggle's output)")
    args = ap.parse_args()
    if not args.no_pull:
        pull(args.db)
    from world.state import ensure_checkpoint
    ensure_checkpoint()          # run 5, the dream model (from the same private repo)
    pushed = {}

    def push_state(y: dict) -> None:
        from world.v1.archive import push
        sent = push(args.db, STATE_DIR, REPO, message=f"world v1.2: after {y['season']} of year {y['year']}")
        for k, v in sent.items():
            pushed[k] = pushed.get(k, 0) + v // 1024

    summary = run_year(args.db, DOCS, args.llm, None if args.device == "cpu" else args.device, args.interpret, args.ceiling,
                       args.max_seasons, args.seed, after_season=None if args.no_push else push_state)
    summary["pushed_kb"] = pushed
    if args.out:
        args.out.mkdir(parents=True, exist_ok=True)
        for s in summary["seasons"]:
            for f in (s["log"], s["chronicle"]):
                if f and (DOCS / f).exists():
                    shutil.copy(DOCS / f, args.out / f)
        (args.out / "summary.json").write_text(json.dumps(summary, indent=1))
    print(json.dumps(summary), flush=True)


if __name__ == "__main__":
    main()
