"""Rare natural events: the strangeness budget (docs/world_engine.md §10: about two a year).

Storms and blights already come with the economy (world/v1/economy.py). These are the rarer things a Mediterranean
island sees once in a long while: a comet, an eclipse, an earthquake, a whale on the beach, red rain, a swarm of
locusts. The engine only says what happened and where, in plain words; what it means is for Corva to decide
(beliefs, per person). Each is a public event, and everyone on the island gets a memory of it, so it reaches their
dreams' readings and the storyteller's picture of the season.

Budget (config/rules_v12.yaml, strange): a chance each season (per_year / 4), never two seasons running, and at
most max_per_year in one year. Some have a small effect on the world, the rest none:
  earthquake   one building or place is damaged (places.condition)
  locusts      the groves' yield falls next season (a one-season blight on groves)
  red_tide     the fishing fails next season (a one-season blight on ships)
"""

from __future__ import annotations

from world.db import insert, one, rows

KINDS = {
    # kind: (seasons it can happen in, where: "sky" | "sea" | "land" | "place", text)
    "comet": (None, "sky", "A comet with a long pale tail hung over Corva for many nights."),
    "eclipse": (None, "sky", "In the middle of the day the sun went dark over Corva, and the stars came out for a while."),
    "falling_stars": (["summer", "autumn"], "sky", "For a night the sky over Corva was full of falling stars."),
    "earthquake": (None, "place", "The ground shook under Corva and did damage at {place}."),
    "whale": (None, "sea", "A great whale came ashore dead at {place}."),
    "red_rain": (["spring", "autumn"], "land", "A rain fell on Corva that left red dust on every roof."),
    "locusts": (["summer"], "land", "A swarm of locusts came over the sea and settled on the fields."),
    "red_tide": (["summer", "autumn"], "sea", "The sea along the shore turned red, and dead fish washed up at {place}."),
    "waterspout": (["autumn"], "sea", "A waterspout walked across the bay past {place}."),
    "spring_dry": (["summer"], "land", "The spring at {place} stopped running."),
}


def _budget(con, year, tick) -> tuple[int, bool]:
    n = one(con, "select count(*) n from events where kind = 'strange' and year = ?", year)["n"]
    last = one(con, "select max(json_extract(facts, '$.tick')) t from events where kind = 'strange'")["t"]
    return n, last is not None and last >= tick - 1


def maybe(con, R, year, season, tick, r) -> dict | None:
    S = R.get("strange") or {}
    if not S.get("per_year"):
        return None
    n, recent = _budget(con, year, tick)
    if n >= S.get("max_per_year", 3) or recent or r.random() >= S["per_year"] / 4:
        return None
    seen = {json_kind for (json_kind,) in con.execute(          # nothing repeats within three years
        "select json_extract(facts, '$.strange') from events where kind = 'strange' and year > ?", (year - 3,))}
    options = [k for k, (seasons, *_rest) in KINDS.items() if (not seasons or season in seasons) and k not in seen]
    if not options:
        return None
    kind = r.choice(options)
    _seasons, where, template = KINDS[kind]
    place = None
    if where == "sea":
        place = one(con, "select * from places where kind = 'harbour'")
    elif where in ("place", "land"):
        cand = rows(con, "select * from places where on_island = 1 and kind not in ('house', 'sea') and coalesce(condition, '') != 'damaged'")
        place = r.choice(cand) if cand else None
    text = template.format(place=place["name"] if place else "the shore")
    facts = {"strange": kind, "tick": tick}
    ev = insert(con, "events", year=year, season=season, kind="strange", place_id=place["id"] if place and where != "land" else None,
                actors=[], houses=[], outcome="success", facts=facts, text=text)
    if kind == "earthquake" and place:
        con.execute("update places set condition = 'damaged' where id = ?", (place["id"],))
    if kind in ("locusts", "red_tide"):
        land = "groves" if kind == "locusts" else "ships"     # the economy's land kinds (rules: economy.blight_kinds)
        insert(con, "pacts", kind="blight", house_a=0, house_b=0, from_tick=tick + 1, until_tick=tick + 1, event_id=ev)
        con.execute("update events set facts = json_set(facts, '$.land', ?) where id = ?", (land, ev))
    for p in rows(con, "select id from people where alive = 1 and absent = 0 and (? - born_year) >= 5 and "
                       "(place_id is null or place_id in (select id from places where on_island = 1))", year):
        insert(con, "memories", year=year, season=season, person_id=p["id"], source_type="event", source_id=str(ev),
               text=f"I saw it: {text[0].lower() + text[1:]}", vividness=S.get("vividness", 0.8), private=0)
    return {"kind": kind, "event": ev, "place": place["name"] if place else None}
