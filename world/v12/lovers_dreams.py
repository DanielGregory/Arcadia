"""The lovers' dreams reaching Corva (docs/world_engine.md, open question 2: "should they ever reach Corva, as rumour
dreams?"). Built as rumour dreams.

Livia and Soren dream like everyone else, out of Corva's sight, and until now nobody heard their dreams. Now and then
one of them crosses the water the way rumours do: a fisherman's wife, a trader, a girl at the well tells it, and nobody
can say whose it first was. It enters Corva as a rumour dream (no dreamer), goes round the town like the others, and can
be retold and read like any dream.

What stays sealed: whose dream it was. The link is kept only in sealed_facts ("lovers_dreams_heard") and never printed
or published. A dream that names any place a searcher could go is never passed on (it could point at where they are).
It never names a place or either of them. It reaches Corva more often while they are on the island than off it.
"""

from __future__ import annotations

import json

from world.db import insert, one, rows

KEY = "lovers_dreams_heard"


def heard(con) -> list[dict]:
    r = one(con, "select value from sealed_facts where key = ?", KEY)
    return json.loads(r["value"]) if r else []


def step(con, R, dreams: list[dict], year, season, r) -> dict | None:
    """Maybe one of this season's lovers' dreams reaches Corva as a rumour dream. Returns the new dream (for this
    season's dream list, so it is recalled and shared like the rest), or None. Nothing about whose it was is returned."""
    LD = R.get("lovers_dreams") or {}
    if not LD.get("enabled", True):
        return None
    life = one(con, "select value from sealed_facts where key = 'lovers_life'")
    loc = one(con, "select value from sealed_facts where key = 'lovers_location'")
    if not life or not loc:
        return None
    life = json.loads(life["value"])
    ids = {life[w]["id"] for w in ("livia", "soren") if life[w]["alive"] and life[w]["id"] not in life.get("returned", [])}
    theirs = [d for d in dreams if d.get("person") and d["person"]["id"] in ids and d["person"]["absent"]]
    if not theirs:
        return None
    place = one(con, "select on_island from places where id = ?", json.loads(loc["value"])["place_id"])
    chance = LD.get("on_island", 0.2) if place and place["on_island"] else LD.get("off_island", 0.08)
    if r.random() >= chance:
        return None
    names = [p["name"].lower().removeprefix("the ") for p in rows(con, "select name from places where kind != 'house'")]
    # nor one that names either of them (a rumour that says "Soren" says whose it is)
    names += [p["name"].split()[0].lower() for p in rows(con, f"select name from people where id in ({','.join('?' * len(ids))})", *ids)]
    safe = [d for d in theirs if not any(n and n in d["text"].lower() for n in names)]
    if not safe:
        return None
    d = max(safe, key=lambda x: x["vividness"])
    did = f"y{year}-{season}-heard{len(heard(con)) + 1}"
    insert(con, "dreams", id=did, year=year, season=season, dreamer_id=None, run="placeholder", kind="rumor", tag=d["tag"], prompt="",
           text=d["text"], raw=None, vividness=round(d["vividness"] * LD.get("fade", 0.8), 3))
    h = heard(con) + [{"year": year, "season": season, "dream": did, "from": d["id"]}]
    con.execute("insert or replace into sealed_facts (key, value) values (?, ?)", (KEY, json.dumps(h)))
    return {"id": did, "person": None, "tag": d["tag"], "text": d["text"], "vividness": round(d["vividness"] * LD.get("fade", 0.8), 3),
            "temper": "mystic"}
