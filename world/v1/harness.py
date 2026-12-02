"""The fast-forward harness: simulate N years of engine v1 offline in one go, then audit the result.

    python -m world.v1.harness --years 30 --fresh                       # policy only: minutes (for tuning)
    python -m world.v1.harness --years 30 --fresh --llm 3B --llm_houses 1 --interpret 1   # the model for a sample: ~2 hours

All tuning happens here, never on nightly runs. It writes its own world file (default data/world/v1/harness.db, private:
data/ is never committed), never the nightly sandbox, never Supabase. From the seed: v0's genesis (the Flight, autumn of
year 0), with each person's traits, looks and bio taken from the archived v0 timeline (world/forks/v0_year12.db in the
private model repo) so the same people start again, and the same sealed truth. Then N years of v1 seasons, in one
process (each model is loaded once). Cheap where it can be: placeholder dreams (run 5's own past dreams, drawn by voice,
scrubbed like real ones), placeholder readings for most dreams, and the policy (world/v1/policy.py) for the houses the
model isn't asked about this season. A snapshot after year 1 is kept for the audit's comparisons.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from pathlib import Path


def seed_from_fork(con, fork_path: Path) -> int:
    """Traits, looks, bios and portraits of the people v0's genesis made, from the v0 timeline; and its sealed truth."""
    import sqlite3
    src = sqlite3.connect(f"file:{fork_path}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    n = 0
    for p in src.execute("select name, traits, appearance, bio, bio_status, sex, portrait, portrait_ref from people where year = 0 or year is null"):
        cur = con.execute("update people set traits = ?, appearance = ?, bio = ?, bio_status = ?, sex = ?, portrait = ?, portrait_ref = ? "
                          "where name = ? and year = 0", (p["traits"], p["appearance"], p["bio"], p["bio_status"], p["sex"],
                                                          p["portrait"], p["portrait_ref"], p["name"]))
        n += cur.rowcount
    # the same sealed truth (by place name; never printed)
    v = json.loads(src.execute("select value from sealed_facts where key = 'lovers_location'").fetchone()[0])
    name = src.execute("select name from places where id = ?", (v["place_id"],)).fetchone()[0]
    pid = con.execute("select id from places where name = ?", (name,)).fetchone()[0]
    v["place_id"] = pid
    con.execute("update sealed_facts set value = ? where key = 'lovers_location'", (json.dumps(v),))
    src.close()
    # anyone without traits (none, normally): drawn as the v0 backfill did
    from world.backfill_people import do_traits
    do_traits(con)
    from world.traits import derive
    for p in con.execute("select id, traits from people where traits is not null").fetchall():
        d = derive(json.loads(p[1]))
        con.execute("update people set openness = ?, caution = ?, warmth = ?, pride = ?, piety = ?, dream_temperament = ? where id = ?",
                    (d["openness"], d["caution"], d["warmth"], d["pride"], d["piety"], d["dream_temperament"], p[0]))
    con.commit()
    return n


def chronicles(con, llm, year, R) -> int:
    """The year's chronicles, by the three chroniclers, or, when one has died, by their house's eldest living principal
    (the pen passes on). Stored in the harness world only (chronicles, kind 'chronicle'); never written to docs/."""
    from world import report
    from world.db import one
    from world.tick import Clock
    evs = report.year_events(con, year, "winter")
    n = 0
    for c in R.get("chroniclers", []):
        p = one(con, "select alive, absent from people where name = ?", c["name"])
        c2 = dict(c)
        if not p or not p["alive"] or p["absent"]:
            house = c["name"].split()[-1]
            heir = one(con, "select p.name from people p join house_members m on m.person_id = p.id and m.left_year is null join houses h "
                            "on h.id = m.house_id where h.name = ? and p.alive = 1 and p.absent = 0 and ? - p.born_year >= 16 "
                            "order by p.tier = 'principal' desc, p.born_year limit 1", house, year)
            if not heir:
                continue
            c2 = {**c, "name": heir["name"], "title": f"{c['title']}, after {c['name']}"}
        if report.chronicler_history(con, llm, c2, year, evs, "the year", R, Clock(con, year, "winter")):
            n += 1
    return n


def fork_file(root: Path) -> Path:
    local = root / "data/world/v1/v0_year12.db"
    if not local.exists():
        os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
        from huggingface_hub import hf_hub_download
        local.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(hf_hub_download("DannyGregs/arcadia-dreams", "world/forks/v0_year12.db"), local)
    return local


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--years", type=int, default=30)
    ap.add_argument("--until_year", type=int, default=None, help="run until the winter of this year (resumable: a restart continues)")
    ap.add_argument("--db", default="data/world/v1/harness.db")
    ap.add_argument("--fresh", action="store_true", help="start from the seed (genesis), replacing the harness world")
    ap.add_argument("--seed", type=int, default=1717)
    ap.add_argument("--llm", choices=["none", "3B", "1.5B"], default="none", help="the storyteller model for a sample of houses")
    ap.add_argument("--llm_houses", type=int, default=1, help="houses asked of the model each season (the rest: the policy)")
    ap.add_argument("--interpret", type=int, default=0, help="dreams read by the 1.5B model each season (the rest: placeholders)")
    ap.add_argument("--llm_every", type=int, default=1, help="ask the storyteller model every Nth season only")
    ap.add_argument("--interpret_every", type=int, default=1, help="ask the reading model every Nth season only")
    ap.add_argument("--archive", action="store_true", help="move history older than two years into yearly shards (incremental state)")
    ap.add_argument("--push", default="", help="upload the hot file and new shards to this folder of the private model repo")
    ap.add_argument("--chronicle_every", type=int, default=0, help="the chroniclers write every Nth year (0: never; needs --llm)")
    ap.add_argument("--audit", action="store_true", help="run the v1 audit at the end")
    ap.add_argument("--tag", default="", help="a name for this run (in the audit's file names)")
    args = ap.parse_args()

    root = Path(__file__).resolve().parents[2]
    db = (root / args.db).resolve()
    os.environ["WORLD_DB"] = str(db)
    os.environ["WORLD_RULES"] = "config/rules_v1.yaml"
    sys.path.insert(0, str(root))
    import random
    from world import tick as T
    from world.db import connect
    from world.v1 import schema
    from world.v1 import season as S
    R = T.load_rules()
    t0 = time.time()
    if args.fresh or not db.exists():
        db.parent.mkdir(parents=True, exist_ok=True)
        from world.genesis import genesis
        import world.db as W
        W.DB_PATH = db
        import world.genesis as G
        G.create = lambda path=db: W.create(db)
        genesis(args.seed)
        con = connect(db)
        n = seed_from_fork(con, fork_file(root))
        print(f"seeded {n} people from the v0 timeline's records", flush=True)
    con = connect(db)
    schema.ensure(con)
    ctx = {"dreams": S.PlaceholderDreams(root / "data/world/v1/dream_corpus.json"), "llm_houses": args.llm_houses,
           "interpret_n": args.interpret}
    if args.llm != "none":
        from world.llm import Instruct
        model = {"3B": "Qwen/Qwen2.5-3B-Instruct", "1.5B": "Qwen/Qwen2.5-1.5B-Instruct"}[args.llm]
        ctx["llm"] = Instruct(model, dtype="bfloat16")
        from world.v1 import writer
        writer.LLM = ctx["llm"]          # legends and descriptions of shrines, customs, festivals
    if args.interpret:
        from world.llm import Instruct
        ctx["interpreter"] = ctx["llm"] if args.llm == "1.5B" else Instruct(R["interpretation"]["model"], dtype="bfloat16")
    start_year = T.next_time(con)[0]
    end_year = args.until_year if args.until_year is not None else start_year + args.years
    snap = db.with_name(db.stem + "_year1.db")
    while True:
        year, season, tick = T.next_time(con)
        if year > end_year or (year == end_year and season != "winter" and False):
            break
        s0 = time.time()
        r = random.Random(args.seed * 1000 + tick)
        ctx["llm_houses"] = args.llm_houses if tick % max(1, args.llm_every) == 0 else 0
        ctx["interpret_n"] = args.interpret if tick % max(1, args.interpret_every) == 0 else 0
        out = S.run(con, R, r, ctx)
        v1 = out["stats"]["v1"]
        fl = v1["flight"]
        print(f"y{year:>2} {season:<6} {time.time() - s0:5.1f}s | principals {v1['principals']:>2} | deaths {v1['life']['deaths']} births "
              f"{v1['life']['births']} weddings {v1['life']['weddings']} | factions {v1['factions']['active']} | "
              f"plot {fl['plot']['holders']} willing {fl['willing']['holders']} lost {fl['lost']['holders']} | "
              f"{v1['economy']['weather']}, price {v1['economy']['price']} | {v1['after']}", flush=True)
        if season == "winter" and year == 1:
            con.commit()
            shutil.copy(db, snap)
        if season == "winter" and args.chronicle_every and ctx.get("llm") and year % args.chronicle_every == 0:
            try:
                n = chronicles(con, ctx["llm"], year, R)
                print(f"  chronicles of year {year}: {n}", flush=True)
            except Exception as err:  # noqa: BLE001  (never lose a fast-forward to a chronicle)
                print(f"  chronicles of year {year} failed: {err}", flush=True)
            con.commit()
        if season == "winter" and args.archive:
            from world.v1.archive import archive_old_years
            archive_old_years(con, db, keep=2)
        if season == "winter" and year >= end_year:
            break
    con.commit()
    con.close()
    if args.push:
        from world.v1.archive import push
        sent = push(db, args.push)
        print("pushed: " + ", ".join(f"{k} {v // 1024} KB" for k, v in sent.items()), flush=True)
    print(json.dumps({"years": args.years, "minutes": round((time.time() - t0) / 60, 1), "db": str(db)}), flush=True)
    if args.audit:
        from world.v1 import audit_v1
        audit_v1.run(db, snap, args.tag or f"{args.years}y", minutes=round((time.time() - t0) / 60, 1),
                     settings={"llm": args.llm, "llm_houses": args.llm_houses, "interpret": args.interpret, "seed": args.seed})


if __name__ == "__main__":
    main()
