"""Livia and Soren, out of Corva's sight (engine v1, PROPOSED rates in config/rules_v1.yaml lovers). SEALED.

Their true life is kept only in sealed_facts ("lovers_life") and never printed, published or reported: where they are
(the sealed place), whether each is alive, their children, their moves, the ring. Each season it goes on: they age and
may die (the same hazard as everyone), may have children, may move to another of the places they could have reached,
and may have to sell the ring (Livia's mother's). Corva's people table keeps them as Corva knows them: absent, alive.

What Corva can learn are clues: public events, now and then, each a small piece and possibly a misleading one, never
the whole sealed truth at once:
  letter    a letter in Livia's hand reaches her father's house (only while she lives); it speaks of the sea, or the
            hills, or the cold: right about the kind of place more often than not
  sighting  a sailor or a traveller swears he saw them somewhere: the right place only sometimes
  ring      the ring turns up for sale in some market (once, after it was sold): the right part of the world more often than not
  rumour    traders from another island speak of a Corvan couple, perhaps with children
  death     word comes, from nowhere anyone will name, that one of them has died (only after it happened; no place)
  return    rarely, one of them comes home (with any children), and will not say where they have been
Each clue moves beliefs like any evidence (world/v1/beliefs.py: facts "shift"). A return is the only clue that changes
Corva's people table: the one who came back is present again.
"""

from __future__ import annotations

import json
import math

from world.db import insert, one, rows

COAST = {"the north coast coves", "the eastern islands", "the mainland", "Elaia", "Melissa"}
HILLS = {"Ampelos", "Kryoneri", "Platanos", "the mountain sheepfolds", "Mount Aetos"}
OFF_ISLAND = {"the eastern islands", "the mainland"}
CANDIDATES = ["Elaia", "Ampelos", "Kryoneri", "Platanos", "Melissa", "the north coast coves", "the mountain sheepfolds", "Mount Aetos",
              "the eastern islands", "the mainland"]
SEASONS = ["spring", "summer", "autumn", "winter"]


def load(con) -> dict:
    row = one(con, "select value from sealed_facts where key = 'lovers_life'")
    if row:
        return json.loads(row["value"])
    v = json.loads(one(con, "select value from sealed_facts where key = 'lovers_location'")["value"])
    ids = {n: one(con, "select id, born_year from people where name = ?", n) for n in ("Livia Corvane", "Soren of the Harbor")}
    life = {"place_id": v["place_id"], "livia": {"id": ids["Livia Corvane"]["id"], "born": ids["Livia Corvane"]["born_year"], "alive": True},
            "soren": {"id": ids["Soren of the Harbor"]["id"], "born": ids["Soren of the Harbor"]["born_year"], "alive": True},
            "children": [], "moves": [], "ring": "kept", "returned": [], "death_news": []}
    save(con, life)
    return life


def save(con, life) -> None:
    con.execute("insert or replace into sealed_facts (key, value) values ('lovers_life', ?)", (json.dumps(life),))
    v = json.loads(one(con, "select value from sealed_facts where key = 'lovers_location'")["value"])
    v["place_id"] = life["place_id"]
    con.execute("update sealed_facts set value = ? where key = 'lovers_location'", (json.dumps(v),))


def place_name(con, pid) -> str:
    return one(con, "select name from places where id = ?", pid)["name"]


def live(con, R, life, year, season, r) -> None:
    """Their sealed season: ageing and death, children, moves, the ring."""
    L, LV = R["life_v1"], R["lovers"]
    from world.v1.life import hazard
    for who in ("livia", "soren"):
        p = life[who]
        if p["alive"] and p["id"] not in life["returned"] and r.random() < hazard(L, year - p["born"]) / 4 * LV["hardship"]:
            p["alive"], p["died"] = False, [year, season]
    for c in life["children"]:
        if c["alive"] and r.random() < hazard(L, year - c["born"]) / 4 * LV["hardship"]:
            c["alive"] = False
    both = life["livia"]["alive"] and life["soren"]["alive"] and not life["returned"]
    if both and 18 <= year - life["livia"]["born"] <= 42 and r.random() < LV["birth_chance"] * (0.8 ** len(life["children"])):
        sex = r.choice("mf")
        from world.genesis import FEMALE, MALE
        life["children"].append({"name": r.choice(MALE if sex == "m" else FEMALE), "sex": sex, "born": year, "alive": True})
    if (life["livia"]["alive"] or life["soren"]["alive"]) and r.random() < LV["move_chance"]:
        here = place_name(con, life["place_id"])
        to = r.choice([c for c in CANDIDATES if c != here])
        life["moves"].append([year, season, here, to])
        life["place_id"] = one(con, "select id from places where name = ?", to)["id"]
    if life["ring"] == "kept" and r.random() < LV["ring_sold_chance"]:
        life["ring"] = "sold"
        life["ring_market"] = "the mainland" if place_name(con, life["place_id"]) in OFF_ISLAND else "the market"


def clue(con, R, life, year, season, r) -> int | None:
    """Now and then, a public clue (world/v1/beliefs.py moves beliefs by its `shift`)."""
    LV = R["lovers"]
    V = R["beliefs_v1"]["flight_views"]["where"]
    here = place_name(con, life["place_id"])
    liv, sor = life["livia"], life["soren"]
    alive_any = liv["alive"] or sor["alive"]
    opts = []
    if liv["alive"]:
        opts.append(("letter", LV["weights"]["letter"]))
    opts.append(("sighting", LV["weights"]["sighting"]))
    if life["ring"] == "sold" and not life.get("ring_found"):
        opts.append(("ring", LV["weights"]["ring"]))
    opts.append(("rumour", LV["weights"]["rumour"]))
    dead = [w for w in ("livia", "soren") if not life[w]["alive"] and w not in life["death_news"]]
    if dead:
        opts.append(("death", LV["weights"]["death"]))
    if alive_any and not life["returned"] and year >= LV["return_after_years"]:
        opts.append(("return", LV["weights"]["return"]))
    kind = r.choices([o[0] for o in opts], weights=[o[1] for o in opts])[0]

    def view_of(place):
        return next((k for k, v in V.items() if place in v.get("places", [])), None)

    shift, houses, actors = {}, [], []
    corvane = one(con, "select id, head_id from houses where name = 'Corvane'")
    if kind == "letter":
        truth = "coast" if here in COAST else "hills"
        said = truth if r.random() < LV["letter_true"] else ("hills" if truth == "coast" else "coast")
        detail = {"coast": "she wrote of hearing the sea at night", "hills": "she wrote of goats on the hills and cold mornings"}[said]
        kids = " and of a child" if life["children"] and r.random() < 0.5 else ""
        text = f"A letter in Livia Corvane's hand reached House Corvane, unsigned and with no place on it: {detail}{kids}, and that she was well."
        shift = {"lost": -0.2, "willing": 0.08, "force": -0.05} | ({"hidden": 0.05} if said == "hills" else {"east": 0.04, "mainland": 0.04})
        houses = [corvane["id"]]
    elif kind == "sighting":
        place = here if r.random() < LV["sighting_true"] else r.choice([c for c in CANDIDATES if c != here])
        who = r.choice(["A sailor", "A travelling tinker", "A fisherman", "A drover", "A pilgrim to the sea temple"])
        text = f"{who} swore he had seen Livia Corvane and Soren of the Harbor at {place}" + (", with a child." if life["children"] and r.random() < 0.4 else ".")
        k = view_of(place)
        shift = ({k: 0.12} if k else {}) | {"lost": -0.08}
    elif kind == "ring":
        market = life.get("ring_market", "the market") if r.random() < LV["ring_true"] else ("the market" if life.get("ring_market") == "the mainland" else "the mainland")
        text = (f"Livia's mother's gold ring was offered for sale in {'a mainland port' if market == 'the mainland' else 'the market of Corva'}"
                + (", and House Corvane bought it back." if corvane else "."))
        life["ring_found"] = True
        con.execute("update objects set condition = 'sold and bought back', owner_person = null, location_person = null where kind = 'ring'")
        shift = {"mainland": 0.12} if market == "the mainland" else {"hidden": 0.1}
        shift |= {"lost": -0.1}
        houses = [corvane["id"]]
    elif kind == "rumour":
        isle = r.choice(["the eastern islands", "the islands beyond the reef", "the mainland coast"])
        kids = life["children"] and r.random() < 0.7 or (not life["children"] and r.random() < 0.2)
        text = f"Traders from {isle} spoke of a Corvan couple living quietly among them" + (", with children." if kids else ".")
        shift = {"east": 0.1} if "island" in isle else {"mainland": 0.1}
        shift |= {"willing": 0.04}
    elif kind == "death":
        w = r.choice(dead)
        life["death_news"].append(w)
        name = "Livia Corvane" if w == "livia" else "Soren of the Harbor"
        text = f"Word came, by a boatman who would not say from where, that {name} had died."
        shift = {"lost": 0.05}
        houses = [corvane["id"]] if w == "livia" else [one(con, "select id from houses where name = 'Theren'")["id"]]
    else:   # return
        cands = [w for w in ("livia", "soren") if life[w]["alive"]]
        w = r.choice(cands)
        pid = life[w]["id"]
        name = "Livia Corvane" if w == "livia" else "Soren of the Harbor"
        life["returned"].append(pid)
        con.execute("update people set absent = 0 where id = ?", (pid,))
        house = "Corvane" if w == "livia" else "Theren"
        h = one(con, "select * from houses where name = ?", house)
        con.execute("update people set place_id = ? where id = ?", (h["seat_place_id"], pid))
        kids = [c for c in life["children"] if c["alive"]]
        made = []
        for c in kids:
            from world.v1.life import unique_name
            cn = unique_name(con, "Corvane" if w == "livia" else "Theren", c["name"])
            cid = insert(con, "people", year=year, season=season, name=cn, born_year=c["born"], origin="away", household=house,
                         openness=0.6, caution=0.4, warmth=0.6, pride=0.5, piety=0.4, dream_temperament="romantic", health=1.0,
                         place_id=h["seat_place_id"], alive=1, tier="side", proposed=1, sex=c["sex"], note=f"child of {name}, born away from Corva")
            insert(con, "house_members", house_id=h["id"], person_id=cid, role="child", joined_year=year, joined_season=season)
            insert(con, "lineage", parent_id=pid, child_id=cid, kind="blood")
            made.append(cn)
        partner = "soren" if w == "livia" else "livia"
        years = year
        text = (f"{name} came back to Corva after {years} years" + (f", with {' and '.join(made)}" if made else "")
                + ". " + ("She" if w == "livia" else "He") + " would not say where they had been"
                + ("" if life[partner]["alive"] else ", only that " + ("Soren" if partner == "soren" else "Livia") + " was dead") + ".")
        if not life[partner]["alive"] and partner not in life["death_news"]:
            life["death_news"].append(partner)
        insert(con, "memories", year=year, season=season, person_id=pid, source_type="event", source_id="return",
               text=f"Where we lived, all those years: {here}.", vividness=0.95, private=1)
        shift = {"willing": 0.3, "force": -0.25, "plot": -0.1, "lost": -0.4}
        houses, actors = [h["id"]], [pid]
    ev = insert(con, "events", year=year, season=season, kind="clue", actors=actors, houses=houses, outcome="success",
                facts={"clue": kind, "shift": shift}, text=text)
    return ev


def step(con, R, year, season, r) -> int | None:
    life = load(con)
    live(con, R, life, year, season, r)
    ev = clue(con, R, life, year, season, r) if r.random() < R["lovers"]["clue_chance"] else None
    save(con, life)
    return ev
