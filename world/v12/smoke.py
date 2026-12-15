"""A smoke run of engine v1.2 with a stub storyteller: no GPU, no model, no data files, a throwaway world in a temp file.

It checks the parts of a season the three-year Kaggle checks could not show plainly:
  * refused acts are asked again in the same season (and counted: docs/compare_k3_3B_7B.md's "0 / 0" was a counting
    bug, a LIKE on JSON with spaces that SQLite's json_set had compacted away);
  * the search effect: food spent, a public "no trace" event that moves Corva's views, and a trace only at the sealed
    place, sealed (it never prints where).

    python -m world.v12.smoke --seasons 6

The stub storyteller sends half its houses to search, and writes the same kind deed again so the repeat cap refuses it.
"""

from __future__ import annotations

import argparse
import os
import random
import re
import sys
import tempfile
import types
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
CANDIDATES = ["Elaia", "Ampelos", "Kryoneri", "Platanos", "Melissa", "the north coast coves", "the mountain sheepfolds", "Mount Aetos",
              "the eastern islands", "the mainland"]


def _embed(texts, device="cpu"):
    """Bag-of-words vectors in place of MiniLM: the same deed twice is the same vector, so the repeat cap still works."""
    out = []
    for t in texts:
        v = np.zeros(384, dtype=np.float32)
        for w in re.findall(r"\w+", t.lower()):
            v[sum(map(ord, w)) % 384] += 1
        out.append(v / (np.linalg.norm(v) or 1))
    return np.array(out)


class StubStoryteller:
    def __init__(self):
        self.calls, self.n, self.last_raw, self.reasks, self.guided = [], 0, "", 0, 0

    def json(self, system, user, schema, max_new_tokens=300, compact=False):
        self.n += 1
        self.calls.append({"prompt_tokens": len(user) // 4, "output_tokens": 60, "seconds": 0.0})
        item = schema.get("properties", {}).get("acts", {}).get("items", {}).get("properties", {})
        if "actor" not in item:        # the separate extractor (a fallback): nothing better to say
            return {}
        actor = item["actor"]["enum"][0]
        others = [t for t in item["target"]["enum"] if t not in (actor, "none")]
        places = [p for p in CANDIDATES if p in item["effects"]["items"]["properties"]["place"]["enum"]]
        again = "The world refused" in user
        self.reasks += again
        self.guided += ("Done enough lately" in user) or ("stands at" in user)
        notable = re.findall(r"\b(p\d+) ([A-Z][a-z]+(?: [A-Z][a-z]+)+) \(", user.split("Notable people of other houses:")[-1].split("\n")[0])
        notable = [(i, nm) for i, nm in notable if i in item["target"]["enum"]]
        if not again and self.n % 3 == 0 and notable:
            # a raid told in words whose effects leave out the harm (the engine must take it from the words)
            vid, vname = notable[self.n % len(notable)]
            return {"strategy": "settle the score", "acts": [{"actor": actor, "why": "settle the old score", "target": vid, "difficulty": "hard",
                    "act": f"{actor}'s men set upon {vname} on the hill road at dusk and beat him with cudgels.",
                    "effects": [{"type": "relation", "subject": vid, "object": actor, "amount": -0.4}]}]}
        if again or (self.n % 2 == 0 and places):
            pl = places[self.n % len(places)]
            return {"strategy": "look for them", "acts": [{"actor": actor, "why": "find Livia and Soren", "target": "none", "difficulty": "moderate",
                    "act": f"{actor} leads the house's men out to search {pl} for Livia and Soren, door by door.",
                    "effects": [{"type": "search", "subject": actor, "object": "none", "amount": 0, "place": pl}]}]}
        return {"strategy": "keep the peace", "acts": [{"actor": actor, "why": "kindness", "target": others[0] if others else "none", "difficulty": "easy",
                "act": f"{actor} carries bread and oil to the neighbours' door at dusk.",
                "effects": [{"type": "relation", "subject": actor, "object": others[0] if others else "none", "amount": 0.2}]}]}


class Dreams:
    def dream(self, tag, r):
        return r.choice(["I walked by the sea and a bell rang under the water.", "A heron stood in the salt marsh and the lamp went out."])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seasons", type=int, default=6)
    ap.add_argument("--db", default="")
    args = ap.parse_args()
    db = Path(args.db or tempfile.mkdtemp(prefix="arcadia_smoke_")) / "smoke.db" if not args.db else Path(args.db)
    os.environ["WORLD_DB"] = str(db)
    os.environ["WORLD_RULES"] = "config/rules_v12.yaml"
    os.chdir(ROOT)
    sys.path.insert(0, str(ROOT))
    emb = types.ModuleType("engine.memory.embed")
    emb.embed, emb.to_pg = _embed, (lambda v: "")
    sys.modules["engine.memory.embed"] = emb
    from world import tick as T
    T.ntokens = lambda text: len(text.split()) * 4 // 3              # no tokenizer download
    from world.v1 import images
    images.corpus = lambda: {"n": 100, "df": {}}                      # no dream corpus file
    import world.db as W
    import world.genesis as G
    from world.db import connect
    if not db.exists():
        W.DB_PATH = db
        G.create = lambda path=db: W.create(db)
        G.genesis(1717)
    con = connect(db)
    from world.v1 import schema
    from world.v12 import season as S12
    schema.ensure(con)
    R = T.load_rules()
    R["lovers_dreams"] = {**R.get("lovers_dreams", {}), "on_island": 0.5, "off_island": 0.5}   # so a short run sees some
    llm = StubStoryteller()
    import datetime as _dt
    today = _dt.date(2026, 12, 16)
    ctx = {"dreams": Dreams(), "llm_houses": 99, "interpret_n": 0, "llm": llm, "extractor": llm, "today": today,
           "plantings": [{"week": "2026-12-14", "kind": "object", "what": "A bronze key with seven teeth, green with sea-rust", "where": "the harbour"}]}
    follow = []
    for _ in range(args.seasons):
        y, s, tick = T.next_time(con)
        out = S12.run(con, R, random.Random(tick), ctx)
        con.commit()
        v = out['stats']['v1']
        print(f"y{y} {s:<6} first try {v.get('acts')} | second try {v.get('acts_second_try')} | third {v.get('acts_try_3')} | {v.get('follow_through')}")
        follow.append(v.get("follow_through") or {})
    q = lambda sql: con.execute(sql).fetchone()[0]
    second = q("select count(*) from storyteller_proposals where json_extract(payload, '$.second_try') = 1")
    searches = q("select count(*) from events where kind = 'act' and json_extract(facts, '$.found') is not null")
    shifts = q("select count(*) from belief_changes where cause like 'a search at%'")
    sealed_public = q("select count(*) from events where sealed = 0 and (kind = 'trace' or json_extract(facts, '$.found') = 'a trace')")
    placed = q("select count(*) from events where kind = 'act' and json_extract(facts, '$.found') is not null and place_id is not null")
    print(f"re-asks {llm.reasks}, second tries stored {second}; searches {searches} (a trace, if any, is sealed and not shown), "
          f"belief shifts from fruitless searches {shifts}; public traces {sealed_public}; searches placed on the map {placed}")
    from world.v12 import plantings as PL
    planted = q("select count(*) from creator_plantings where status = 'planted'")
    found = q("select count(*) from events where kind = 'found' and json_extract(facts, '$.planting') = 1")
    y, s_, _t = T.next_time(con)
    rr = random.Random(5)
    refused = PL.plant(con, R, {"week": "2026-12-21", "kind": "object", "what": "an omen of the war to come"}, y, s_, rr)
    stranger = PL.plant(con, R, {"week": "2026-12-28", "kind": "stranger", "what": "a tall woman with a rope of shells", "name": "Teodora"}, y, s_, rr)
    dream = PL.plant(con, R, {"week": "2027-01-04", "kind": "dream", "what": "A white bull swims out of the sea and lies down in the market."}, y, s_, rr)
    again = PL.due(con, ctx["plantings"], today)
    strange = [tuple(x) for x in con.execute("select year, count(*) from events where kind = 'strange' group by year")]
    print(f"plantings: {planted} planted this run, {found} found; refused: {refused.get('reason')!r}; stranger: {stranger.get('person')}; "
          f"dreamer: {dream.get('dreamer')}; same week again: {again}; strange events by year: {strange}")
    ok = (llm.reasks == 0 or second > 0) and searches > 0 and shifts > 0 and sealed_public == 0 and placed == searches
    songs = q("select count(*) from legend_songs") if q("select count(*) from sqlite_master where name = 'legend_songs'") else 0
    legends = q("select count(*) from legends where year is not null")
    print(f"legends {legends}, songs {songs}")
    prop = sum(f.get("proposed", 0) for f in follow)
    first, end, harm = (sum(f.get(k, 0) for f in follow) for k in ("happened_first_try", "happened", "harm"))
    from_words = q("select count(*) from storyteller_proposals where json_extract(payload, '$.from_words') is not null and event_id is not null")
    print(f"follow-through: {first}/{prop} at once, {end}/{prop} in the end; acts that hurt someone {harm} "
          f"(harm taken from the act's words {from_words}); contexts that carried the refusal guide {llm.guided}")
    ok = ok and harm > 0 and from_words > 0 and end > first and llm.guided > 0
    ok = ok and songs == legends
    # the lovers' dreams reaching Corva: rumour dreams appear, and nothing published says whose they were
    from world.v12 import lovers_dreams as LDR
    heard = LDR.heard(con)
    heard_ids = {h["dream"] for h in heard}
    rumours_ok = all(con.execute("select dreamer_id is null and kind = 'rumor' from dreams where id = ?", (h,)).fetchone()[0] for h in heard_ids)
    vitals_leak = sum(1 for (st,) in con.execute("select stats from vital_signs")
                      if "lovers_dreams_heard" in st or any(h in st for h in heard_ids))
    from world import publish as PUB
    hidden = PUB.heard_sources(con)
    sources_hidden = all(h["from"] in hidden for h in heard) and not (heard_ids & hidden)
    fp = PUB.factions_and_practices(con)
    print("factions and practices for the site: " + ", ".join(f"{t} {len(v)}" for t, v in fp.items()))
    print(f"lovers' dreams heard in Corva: {len(heard)} (as rumours {rumours_ok}; originals hidden from the site {sources_hidden}; "
          f"vital signs that mention them {vitals_leak})")
    ok = ok and len(heard) > 0 and rumours_ok and sources_hidden and vitals_leak == 0
    ok = ok and planted == 1 and found == 1 and refused["status"] == "refused" and stranger["status"] == "planted" and \
        dream["status"] == "planted" and again is None and all(n <= R["strange"]["max_per_year"] for _y, n in strange)
    print("ok" if ok else "FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
