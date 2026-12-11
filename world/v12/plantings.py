"""The creator's planting (LOCKED, docs/world_engine.md): Danny plants one thing a week, an object, a stranger or a
dream, and never controls what it means.

He writes it in world/plantings.yaml (on main; the nightly reads the copy it clones):

    - week: 2026-12-14        # any day of the real week it is for
      kind: object            # object | stranger | dream
      what: a bronze key with seven teeth, green with sea-rust
      where: the harbour      # optional: a place's name (objects, strangers). Otherwise the engine picks
      name: Teodor            # strangers only, optional
      who: Ismene             # dreams only, optional: who dreams it. Otherwise the engine picks

What happens, the first night of that week (or later that week, if it was written late):
  object    it lies at the place, and whoever is there finds it (an event: "Ismene found a bronze key ... at the
            harbour."; a memory for the finder). The object is a row in objects; it belongs to no one yet.
  stranger  a new person arrives at the harbour (or the place given): a side person of no house, with the
            description as their appearance. Corva sees them arrive (an event).
  dream     one person dreams it this season. It goes through recall, sharing and reading like any dream, so the
            meaning Corva gives it is Corva's own (beliefs, per person).

Refused (logged, nothing planted): an unknown kind, more than 300 characters, wording that says what it means
(the same patterns the storyteller is held to: "omen", "a sign of", "destined"...), a place or person not in the
world, a second planting for the same week. Only what a thing IS is stored (creator_plantings.payload).
"""

from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

from world.db import ROOT, insert, one, rows

FILE = ROOT / "world/plantings.yaml"
KINDS = ("object", "stranger", "dream")
MAX_CHARS = 300


def ensure(con) -> None:
    con.execute("create table if not exists creator_plantings (id integer primary key, week text not null unique, year int, "
                "season text, kind text not null, payload text not null, event_id int, status text, reason text)")


def monday(day) -> str:
    d = day if isinstance(day, dt.date) else dt.date.fromisoformat(str(day))
    return (d - dt.timedelta(days=d.weekday())).isoformat()


def load(path: Path = FILE) -> list[dict]:
    if not path.exists():
        return []
    import yaml
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or []
    return [e for e in data if isinstance(e, dict)]


def _person(con, name):
    return one(con, "select * from people where name = ? and alive = 1 and absent = 0", name) if name else None


def _place(con, name):
    return one(con, "select * from places where lower(name) = lower(?)", name) if name else None


def check(con, R, e: dict) -> str | None:
    if e.get("kind") not in KINDS:
        return f"kind must be one of {', '.join(KINDS)}"
    what = str(e.get("what") or "").strip()
    if not what:
        return "nothing to plant (what is empty)"
    if len(what) > MAX_CHARS:
        return f"longer than {MAX_CHARS} characters"
    for pat in R["v12"]["meaning_patterns"]:
        if re.search(pat, what, re.I):
            return "it says what it means (the creator plants things, not meanings)"
    if e.get("where") and not _place(con, e["where"]):
        return f"no place called {e['where']!r}"
    if e.get("who") and not _person(con, e["who"]):
        return f"no living person in Corva called {e['who']!r}"
    return None


def due(con, entries: list[dict], today) -> dict | None:
    """This week's planting, if there is one and it hasn't been planted (or refused) yet."""
    ensure(con)
    week = monday(today)
    for e in entries:
        try:
            if monday(e.get("week")) != week:
                continue
        except (TypeError, ValueError):
            continue
        if not one(con, "select 1 from creator_plantings where week = ?", week):
            return {**e, "week": week}
        return None
    return None


def _sentence(what: str) -> str:
    what = what.strip().rstrip(".")
    return what[0].lower() + what[1:] if what[:1].isupper() and not what[1:2].isupper() else what


def plant(con, R, e: dict, year: int, season: str, r) -> dict:
    """Plant it now. Returns what happened; a dream comes back as {"dream": {...}} for the season's dream list."""
    ensure(con)
    err = check(con, R, e)
    payload = {k: e[k] for k in ("kind", "what", "where", "name", "who") if e.get(k)}
    if err:
        insert(con, "creator_plantings", week=e["week"], year=year, season=season, kind=str(e.get("kind")),
               payload=json.dumps(payload), status="refused", reason=err)
        return {"status": "refused", "reason": err, "kind": e.get("kind")}
    what = _sentence(str(e["what"]))
    ev, out = None, {"status": "planted", "kind": e["kind"]}
    if e["kind"] == "object":
        place = _place(con, e.get("where")) or r.choice(rows(con, "select * from places where on_island = 1 and kind not in ('house', 'sea')"))
        here = rows(con, "select * from people where place_id = ? and alive = 1 and absent = 0 and (? - born_year) >= 12", place["id"], year)
        finder = r.choice(here) if here else r.choice(rows(con, "select p.* from people p join house_members m on m.person_id = p.id "
                                                                "and m.left_year is null where p.alive = 1 and p.absent = 0 and (? - p.born_year) >= 12", year))
        obj = insert(con, "objects", year=year, season=season, kind="found", description=what, location_place=place["id"], condition="as found")
        ev = insert(con, "events", year=year, season=season, kind="found", place_id=place["id"], actors=[finder["id"]], objects=[obj],
                    houses=[], outcome="success", facts={"planting": True}, text=f"{finder['name']} found {what} at {place['name']}.")
        insert(con, "memories", year=year, season=season, person_id=finder["id"], source_type="event", source_id=str(ev),
               text=f"I found {what} at {place['name']}.", vividness=0.9, private=0)
        out.update(place=place["name"], finder=finder["name"])
    elif e["kind"] == "stranger":
        place = _place(con, e.get("where")) or one(con, "select * from places where kind = 'harbour'") or \
            r.choice(rows(con, "select * from places where on_island = 1"))
        name = str(e.get("name") or "").strip() or "a stranger"
        if name != "a stranger" and one(con, "select 1 from people where name = ?", name):
            name = f"{name} the stranger"
        pid = insert(con, "people", year=year, season=season, name=name, born_year=year - r.randint(22, 50), origin="stranger",
                     appearance=what, place_id=place["id"], tier="side", dream_temperament=r.choice(["mystic", "romantic", "traditionalist", "sage"]))
        ev = insert(con, "events", year=year, season=season, kind="arrival", place_id=place["id"], actors=[pid], houses=[], outcome="success",
                    facts={"planting": True}, text=f"A stranger came to Corva at {place['name']}: {what}." if name == "a stranger"
                    else f"A stranger called {name} came to Corva at {place['name']}: {what}.")
        out.update(place=place["name"], person=name)
    else:
        p = _person(con, e.get("who"))
        if not p:
            adults = rows(con, "select p.* from people p join house_members m on m.person_id = p.id and m.left_year is null "
                               "where p.alive = 1 and p.absent = 0 and (? - p.born_year) >= 12", year)
            p = r.choice(adults)
        p = one(con, "select p.*, h.land_kind from people p left join house_members m on m.person_id = p.id and m.left_year is null "
                     "left join houses h on h.id = m.house_id where p.id = ?", p["id"])
        from world import tick as T
        did = f"y{year}-{season}-planted"
        text = str(e["what"]).strip()
        v = max(T.vividness(text, True), 0.8)
        insert(con, "dreams", id=did, year=year, season=season, dreamer_id=p["id"], run="creator", kind="world", tag="dream",
               prompt="", text=text, vividness=v)
        out.update(dreamer=p["name"], dream={"id": did, "person": p, "tag": "dream", "text": text, "vividness": v,
                                             "temper": p["dream_temperament"] or "mystic"})
    insert(con, "creator_plantings", week=e["week"], year=year, season=season, kind=e["kind"], payload=json.dumps(payload),
           event_id=ev, status="planted")
    return out


def step(con, R, entries, today, year, season, r) -> dict | None:
    """The season's planting step: plants this week's entry once. Nothing to do without entries or a date."""
    if not entries or not today:
        return None
    e = due(con, entries, today)
    return plant(con, R, e, year, season, r) if e else None
