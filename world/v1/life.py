"""The life cycle (engine v1, PROPOSED rates in config/rules_v1.yaml life_v1): everyone ages and dies, principals too.

  deaths      a yearly hazard that rises with age (Gompertz), higher in a hungry house or a fever season, for everyone in
              Corva (the absent are beyond the engine's sight); accidents for those who work the sea and the quarries,
              worse in a storm; violence comes from raids and duels (world/v1/escalation.py). Each death: an event with
              its cause, mourning (traits.on_death), and, for a head, a succession.
  succession  the head's heir (their eldest living adult child, else the house's eldest adult) becomes head: land, rank
              and leadership pass; a side character who inherits rises to principal. A house with nobody left ends.
  weddings    a betrothal becomes a wedding within one or two seasons, unless an event between the two houses breaks it
              (a hostile act, a death); everyday marriages go on too, across houses that are not at daggers drawn, or
              to a townsperson, who joins the house
  births      married couples have children (fewer in a hungry house); names are unique within a house across
              generations: a reused name takes "the Younger", then "the Third"...
  of age      at 16: an event, and the parents' beliefs, more faintly (world/v1/beliefs.py inherit)
  promotion   when deaths free principals' places, the active and the heirs rise again
"""

from __future__ import annotations

import json
import math
import random

from world import traits as TR
from world.db import insert, one, rows
from world.life import NAMES, inherit_looks

TOWN_QUARTERS = ["the Quay", "the Terraces", "the Market", "the Western Gate", "the Shipyards", "the Lower Town", "the Hill Road", "the Fishers' Steps"]
ORDINALS = ["the Younger", "the Third", "the Fourth", "the Fifth", "the Sixth", "the Seventh"]
SEASONS = ["spring", "summer", "autumn", "winter"]


def age(p, year):
    return year - p["born_year"]


def unique_name(con, house: str, first: str) -> str:
    """'First House', unless someone of the house (alive or dead) already had it: then with an epithet."""
    base = f"{first} {house}"
    taken = {r["name"] for r in rows(con, "select name from people where name = ? or name like ?", base, base + " %")}
    if base not in taken:
        return base
    for o in ORDINALS:
        if f"{base} {o}" not in taken:
            return f"{base} {o}"
    return f"{base} {ORDINALS[-1]}"


def child_name(con, house: str, sex: str, grandparents: list, r: random.Random) -> str:
    from world.portraits import sex_of
    living = {p["name"].split()[0] for p in rows(con, "select p.name from people p join house_members m on m.person_id = p.id "
                                                       "join houses h on h.id = m.house_id where h.name = ? and p.alive = 1", house)}
    honour = [g["name"].split()[0] for g in grandparents if g and sex_of(g["name"]) == sex and g["name"].split()[0] not in living]
    from world.genesis import FEMALE, MALE
    pool = NAMES.get(house, (["Theon"], ["Zoe"]))[0 if sex == "m" else 1]
    wide = MALE if sex == "m" else FEMALE
    ever = lambda n: one(con, "select 1 from people where name = ? or name like ?", f"{n} {house}", f"{n} {house} %")
    if honour and r.random() < 0.35:
        first = r.choice(honour)                       # honouring a grandparent: "the Younger" if the name is taken
    else:
        fresh = [n for n in pool if n not in living and not ever(n)]
        if not fresh or r.random() < 0.3:              # the house's own style first, then the city's names
            fresh = fresh + [n for n in wide if n not in living and not ever(n)]
        first = r.choice(fresh or [n for n in pool + wide if n not in living] or pool)
    return unique_name(con, house, first)


def house_of(con, pid):
    return one(con, "select h.*, m.role from houses h join house_members m on m.house_id = h.id where m.person_id = ? "
                    "and m.left_year is null", pid)


# --- deaths ---------------------------------------------------------------------------------------------------
def hazard(L, a: int) -> float:
    """Yearly chance of dying of age or illness at age a."""
    if a < 5:
        return L["child_mortality"]
    return L["background_mortality"] + L["gompertz_a"] * math.exp(L["gompertz_b"] * a)


def die(con, R, p, year, season, cause: str, r, event_text: str | None = None) -> int:
    con.execute("update people set alive = 0, died_year = ?, place_id = null, cause_of_death = ? where id = ?", (year, cause, p["id"]))
    h = house_of(con, p["id"])
    text = event_text or f"{p['name']} died {cause}, at {age(p, year)}."
    ev = insert(con, "events", year=year, season=season, kind="death", actors=[p["id"]], houses=[h["id"]] if h else [],
                outcome="success", facts={"cause": cause, "age": age(p, year)}, text=text)
    TR.on_death(con, p, ev, year, season)
    # their place in factions and pacts ends; a betrothal ends
    con.execute("update faction_members set left_year = ?, left_season = ?, why_left = 'died' where person_id = ? and left_year is null",
                (year, season, p["id"]))
    con.execute("delete from relationships where kind in ('betrothed', 'talks') and (person_a = ? or person_b = ?)", (p["id"], p["id"]))
    if h and h["head_id"] == p["id"]:
        succession(con, R, h, p, year, season, ev)
    return ev


def deaths(con, R, year, season, fed: dict, weather: str, r) -> list[dict]:
    L = R["life_v1"]
    out = []
    hungry = {v["id"] for v in fed["houses"].values() if not v["fed"]}
    fever = one(con, "select 1 from events where kind = 'blight' and year = ? and season = ? and facts like '%fever%'", year, season)
    for p in rows(con, "select p.*, m.house_id, h.land_kind from people p join house_members m on m.person_id = p.id and m.left_year is null "
                       "join houses h on h.id = m.house_id where p.alive = 1 and p.absent = 0"):
        a = age(p, year)
        q = hazard(L, a) / 4
        if p["house_id"] in hungry:
            q *= L["hunger_factor"]
        if fever:
            q *= L["fever_factor"]
        if r.random() < q:
            cause = "of old age" if a >= 62 and r.random() < 0.7 else r.choice(L["illnesses"]) if a >= 5 else "in infancy"
            out.append({"id": p["id"], "cause": cause, "ev": die(con, R, p, year, season, cause, r)})
            continue
        # accidents: the sea and the quarry, and a storm makes the sea worse
        risk = L["accident"].get(p["land_kind"], L["accident"]["default"]) if 16 <= a <= 65 else 0.0
        if weather == "storm" and p["land_kind"] in ("ships", "trade"):
            risk *= L["storm_factor"]
        if risk and r.random() < risk:
            cause = L["accident_causes"].get(p["land_kind"], L["accident_causes"]["default"])
            out.append({"id": p["id"], "cause": cause, "ev": die(con, R, p, year, season, cause, r)})
    return out


def succession(con, R, h, dead, year, season, death_ev) -> int | None:
    """The head is dead: their heir takes the house (land, rank, leadership)."""
    kids = rows(con, "select p.* from lineage l join people p on p.id = l.child_id join house_members m on m.person_id = p.id "
                     "and m.house_id = ? and m.left_year is null where l.parent_id = ? and p.alive = 1 and p.absent = 0 "
                     "order by p.born_year", h["id"], dead["id"])
    adults = [k for k in kids if age(k, year) >= R["population"]["adult_age"]]
    heir_row = one(con, "select p.* from people p join house_members m on m.person_id = p.id where m.house_id = ? and m.role = 'heir' "
                        "and m.left_year is null and p.alive = 1 and p.absent = 0", h["id"])
    others = rows(con, "select p.* from people p join house_members m on m.person_id = p.id where m.house_id = ? and m.left_year is null "
                       "and p.alive = 1 and p.absent = 0 and m.role not in ('servant', 'retainer') order by p.born_year", h["id"])
    heir = heir_row or (adults[0] if adults else None) or next((o for o in others if age(o, year) >= R["population"]["adult_age"]), None) \
        or (kids[0] if kids else None) or (others[0] if others else None)
    if not heir:
        insert(con, "events", year=year, season=season, kind="house_ended", actors=[], houses=[h["id"]], outcome="success", facts={},
               text=f"With {dead['name']} dead, no one is left of House {h['name']}.")
        con.execute("update houses set head_id = null, land_kind = '' where id = ?", (h["id"],))
        return None
    con.execute("update houses set head_id = ? where id = ?", (heir["id"], h["id"]))
    con.execute("update house_members set role = 'head' where person_id = ? and house_id = ? and left_year is null", (heir["id"], h["id"]))
    # the new head's eldest adult child (or the next of kin) becomes heir
    nxt = one(con, "select p.id from lineage l join people p on p.id = l.child_id join house_members m on m.person_id = p.id and "
                   "m.house_id = ? where l.parent_id = ? and p.alive = 1 order by p.born_year limit 1", h["id"], heir["id"])
    if nxt:
        con.execute("update house_members set role = 'heir' where person_id = ? and house_id = ? and left_year is null", (nxt["id"], h["id"]))
    regent = age(heir, year) < R["population"]["adult_age"]
    ev = insert(con, "events", year=year, season=season, kind="succession", actors=[heir["id"], dead["id"]], houses=[h["id"]],
                outcome="success", facts={"after": death_ev, "regency": regent},
                text=f"{heir['name']} became head of House {h['name']} after {dead['name']}" + (", with the house's elders ruling until they come of age." if regent else "."))
    for o in rows(con, "select id from objects where owner_person = ?", dead["id"]):
        con.execute("update objects set owner_person = ? where id = ?", (heir["id"], o["id"]))
    if heir["tier"] != "principal":
        con.execute("update people set tier = 'principal', promoted_from_crowd = 1 where id = ?", (heir["id"],))
        insert(con, "bio_queue", person_id=heir["id"], occasion="succession", year=year, season=season)
        make_room(con, R, year, season, keep=heir["id"])
    return ev


def make_room(con, R, year, season, keep=None) -> None:
    """Succession may carry a principal past the cap (heads always lead): above the hard cap, the least active principal
    who is not a head steps back into the household."""
    L = R["life_v1"]
    n = one(con, "select count(*) n from people where tier = 'principal' and alive = 1 and absent = 0")["n"]
    while n > L["hard_cap_principals"]:
        cands = rows(con, "select p.id, p.name, h.name house, (select count(*) from events e where e.year >= ? and e.actors like '[' || p.id || '%') acts "
                          "from people p join house_members m on m.person_id = p.id and m.left_year is null join houses h on h.id = m.house_id "
                          "where p.tier = 'principal' and p.alive = 1 and p.absent = 0 and m.role != 'head' and p.id != ? order by acts, p.born_year desc",
                     year - 4, keep or -1)
        if not cands:
            return
        x = cands[0]
        con.execute("update people set tier = 'side' where id = ?", (x["id"],))
        insert(con, "events", year=year, season=season, kind="stepped_back", actors=[x["id"]], houses=[], outcome="success",
               facts={"acts_in_four_years": x["acts"]}, text=f"{x['name']} has stepped back from the affairs of House {x['house']}.")
        n -= 1


# --- marriages ------------------------------------------------------------------------------------------------
def free_adults(con, R, year, house_id=None, sex=None):
    lo, hi = R["life_v1"]["marrying_age"]
    q = ("select p.*, m.house_id from people p join house_members m on m.person_id = p.id and m.left_year is null "
         "where p.alive = 1 and p.absent = 0 and ? - p.born_year between ? and ? and p.id not in "
         "(select person_a from relationships where kind in ('spouse', 'betrothed', 'talks')) and p.id not in "
         "(select person_b from relationships where kind in ('spouse', 'betrothed', 'talks'))")
    args = [year, lo, hi]
    if house_id is not None:
        q += " and m.house_id = ?"
        args.append(house_id)
    out = rows(con, q, *args)
    if sex:
        from world.portraits import sex_of
        out = [p for p in out if (p["sex"] or sex_of(p["name"])) == sex]
    return out


def couple_for(con, R, year, house_a, house_b, prefer=()) -> tuple[dict, dict] | None:
    """A suitable couple for a marriage between two houses: unmarried adults of marrying age, a man and a woman, the
    named people first if they qualify."""
    from world.portraits import sex_of
    A, B = free_adults(con, R, year, house_a), free_adults(con, R, year, house_b)
    pref = set(prefer)
    A.sort(key=lambda p: (p["id"] not in pref, p["tier"] != "principal", p["born_year"] * -1))
    B.sort(key=lambda p: (p["id"] not in pref, p["tier"] != "principal", p["born_year"] * -1))
    for a in A:
        for b in B:
            if (a["sex"] or sex_of(a["name"])) != (b["sex"] or sex_of(b["name"])):
                return a, b
    return None


def betrothals(con, R, year, season, r) -> list[int]:
    """Talks become betrothals or are broken off (v0's rule); betrothals become weddings in one or two seasons, unless
    the two houses fell out this season."""
    from world import tick as T
    from world.v1.beliefs import house_feeling
    L = R["life_v1"]
    out = []
    T.resolve_talks(con, R, year, season, r)
    hostile = {tuple(sorted(json.loads(e["houses"])[:2])) for e in rows(
        con, "select houses from events where year = ? and season = ? and kind in ('threaten', 'accuse', 'insult', 'raid', 'duel', "
             "'sanction', 'lawsuit', 'rumor')", year, season) if len(json.loads(e["houses"])) >= 2}
    order = SEASONS
    now = year * 4 + order.index(season)
    for b in rows(con, "select * from relationships where kind = 'betrothed'"):
        pa, pb = one(con, "select * from people where id = ?", b["person_a"]), one(con, "select * from people where id = ?", b["person_b"])
        if not pa or not pb or not pa["alive"] or not pb["alive"] or pa["absent"] or pb["absent"]:
            continue
        ha, hb = house_of(con, pa["id"]), house_of(con, pb["id"])
        if not ha or not hb:
            continue
        since = (b["year"] or year) * 4 + order.index(b["season"] or season)
        pair = tuple(sorted((ha["id"], hb["id"])))
        if pair in hostile and r.random() < L["break_on_hostility"]:
            con.execute("delete from relationships where id = ?", (b["id"],))
            out.append(insert(con, "events", year=year, season=season, kind="betrothal_broken", actors=[pa["id"], pb["id"]],
                              houses=list(pair), outcome="failure", facts={},
                              text=f"The betrothal of {pa['name']} and {pb['name']} was broken off after the quarrel between their houses."))
            for m in rows(con, "select p.id from people p join house_members m on m.person_id = p.id where m.house_id in (?, ?) and p.alive = 1", *pair):
                other = hb["id"] if one(con, "select 1 from house_members where person_id = ? and house_id = ?", m["id"], ha["id"]) else ha["id"]
                insert(con, "beliefs", year=year, season=season, holder_id=m["id"], subject_type="event", subject_id=str(out[-1]),
                       interpretation=f"House {one(con, 'select name from houses where id = ?', other)['name']} broke faith over the betrothal.",
                       confidence=0.5, source_type="witnessed", about_house=other, stance=-0.3)
            continue
        if now - since >= 1 and (now - since >= 2 or r.random() < L["wed_after_one_season"]):
            con.execute("update relationships set kind = 'spouse', strength = 0.7, year = ?, season = ? where id = ?", (year, season, b["id"]))
            ev = insert(con, "events", year=year, season=season, kind="wedding", actors=[pa["id"], pb["id"]], houses=list(pair),
                        outcome="success", facts={"from_betrothal": True}, text=f"{pa['name']} and {pb['name']} were married.")
            for x in (pa, pb):
                TR.nudge(con, x["id"], {"values.love": 0.05, "humors.sanguine": 0.03}, year, season, ev, "a wedding")
            # a wedding between houses warms them toward each other
            for m in rows(con, "select p.id, m.house_id from people p join house_members m on m.person_id = p.id where m.house_id in (?, ?) "
                               "and p.alive = 1 and ? - p.born_year >= 14", ha["id"], hb["id"], year):
                other = hb if m["house_id"] == ha["id"] else ha
                insert(con, "beliefs", year=year, season=season, holder_id=m["id"], subject_type="event", subject_id=str(ev),
                       interpretation=f"Our blood is joined with House {other['name']}.", confidence=0.55, source_type="witnessed",
                       about_house=other["id"], stance=L["wedding_stance"])
            out.append(ev)
    return out


def everyday_marriages(con, R, year, season, r) -> list[int]:
    """Up to a few marriages a season across houses not at daggers drawn; or to a townsperson, who joins the house."""
    from world.portraits import sex_of
    from world.v1.beliefs import house_feeling
    L = R["life_v1"]
    out = []
    free = free_adults(con, R, year)
    r.shuffle(free)
    used = set()
    for a in free:
        if len(out) >= L["marriages_per_season"] or a["id"] in used or a["tier"] == "principal" and r.random() < 0.5:
            continue
        if r.random() > L["marry_chance"]:
            continue
        sa = a["sex"] or sex_of(a["name"])
        match = None
        for b in free:
            if b["id"] in used or b["id"] == a["id"] or b["house_id"] == a["house_id"] or (b["sex"] or sex_of(b["name"])) == sa:
                continue
            if house_feeling(con, a["house_id"], b["house_id"]) < L["marry_min_feeling"] or house_feeling(con, b["house_id"], a["house_id"]) < L["marry_min_feeling"]:
                continue
            match = b
            break
        if match is None and r.random() < L["townsperson_spouse"]:
            match = townsperson(con, R, a, year, season, r)
        if match is None:
            continue
        used.update((a["id"], match["id"]))
        insert(con, "relationships", year=year, season=season, person_a=a["id"], person_b=match["id"], kind="spouse", strength=0.6)
        hs = sorted({a["house_id"], match["house_id"]})
        ev = insert(con, "events", year=year, season=season, kind="wedding", actors=[a["id"], match["id"]], houses=hs, outcome="success",
                    facts={"townsperson": match.get("town", False)}, text=f"{a['name']} and {match['name']} were married.")
        for x in (a, match):
            TR.nudge(con, x["id"], {"values.love": 0.05, "humors.sanguine": 0.03}, year, season, ev, "a wedding")
        out.append(ev)
    return out


def townsperson(con, R, spouse, year, season, r) -> dict:
    """Someone of the town marries into the house: a new person (PROPOSED), born of no house, who joins the spouse's."""
    from world.portraits import sex_of
    h = house_of(con, spouse["id"])
    sex = "m" if (spouse["sex"] or sex_of(spouse["name"])) == "f" else "f"
    from world.genesis import FEMALE, MALE
    first = r.choice(FEMALE if sex == "f" else MALE)
    # a townsperson keeps their own name, of the quarter they come from (not the house's: a wedding of two "Therens"
    # was a Theren and a girl of the town; they read as kin)
    quarter = r.choice(TOWN_QUARTERS)
    name = f"{first} of {quarter}"
    k = 2
    while one(con, "select 1 from people where name = ?", name):
        name = f"{first} of {quarter} ({ORDINALS[min(k - 2, len(ORDINALS) - 1)]})"
        k += 1
    a = r.randint(*R["life_v1"]["marrying_age"])
    t = TR.blend(None, None, h["name"], r)
    d = TR.derive(t)
    pid = insert(con, "people", year=year, season=season, name=name, born_year=year - a, origin="the town", household=h["name"],
                 openness=d["openness"], caution=d["caution"], warmth=d["warmth"], pride=d["pride"], piety=d["piety"],
                 dream_temperament=d["dream_temperament"], health=1.0, place_id=h["seat_place_id"], alive=1, tier="side", proposed=1,
                 sex=sex, traits=json.dumps(t), note=f"of the town; married into House {h['name']} in year {year}")
    insert(con, "house_members", house_id=h["id"], person_id=pid, role="spouse", joined_year=year, joined_season=season)
    con.execute("update house_clients set count = max(0, count - 1) where id = (select id from house_clients where house_id is null order by id desc limit 1)")
    return {"id": pid, "name": name, "house_id": h["id"], "town": True}


# --- births and coming of age -----------------------------------------------------------------------------------
def births(con, R, year, season, fed: dict, r) -> list[int]:
    from world.portraits import sex_of
    L = R["life_v1"]
    hungry = {v["id"] for v in fed["houses"].values() if not v["fed"]}
    born = []
    now = year * 4 + SEASONS.index(season)
    for c in rows(con, "select person_a a, person_b b, year y, season s from relationships where kind = 'spouse'"):
        if c["y"] is not None and c["s"] in SEASONS and now - (c["y"] * 4 + SEASONS.index(c["s"])) < 2:
            continue
        pa, pb = one(con, "select * from people where id = ?", c["a"]), one(con, "select * from people where id = ?", c["b"])
        if not pa or not pb or not (pa["alive"] and pb["alive"]) or pa["absent"] or pb["absent"]:
            continue
        mother, father = (pa, pb) if (pa["sex"] or sex_of(pa["name"])) == "f" else (pb, pa)
        if not (L["mother_age"][0] <= age(mother, year) <= L["mother_age"][1]):
            continue
        n_kids = one(con, "select count(*) n from lineage where parent_id = ?", mother["id"])["n"]
        hf, hm = house_of(con, father["id"]), house_of(con, mother["id"])
        house = hf if hf and hf["role"] != "spouse" else hm
        if not house:
            continue
        chance = L["birth_chance"] * (L["birth_hunger"] if house["id"] in hungry else 1.0) * (L["birth_decay"] ** n_kids)
        if r.random() >= chance:
            continue
        sex = "f" if r.random() < 0.5 else "m"
        grand = [one(con, "select name from people where id = ?", g["parent_id"]) for x in (mother, father)
                 for g in rows(con, "select parent_id from lineage where child_id = ?", x["id"])]
        name = child_name(con, house["name"], sex, grand, r)
        t = TR.blend(TR.load(con, mother["id"]), TR.load(con, father["id"]), house["name"], r)
        d = TR.derive(t)
        pid = insert(con, "people", year=year, season=season, name=name, born_year=year, origin="Corva", household=house["name"],
                     openness=d["openness"], caution=d["caution"], warmth=d["warmth"], pride=d["pride"], piety=d["piety"],
                     dream_temperament=d["dream_temperament"], health=1.0, place_id=house["seat_place_id"], alive=1, tier="side",
                     proposed=1, sex=sex, traits=json.dumps(t), note=f"born in the {season} of year {year}")
        looks = {k: v for k, v in inherit_looks(con, mother, father, r).items() if v}
        app = {"status": "proposed", "born_year": year, "sex": sex, "natural_hair": looks.get("natural_hair"),
               "eyes": looks.get("eyes", "dark"), "skin": looks.get("skin", "olive")}
        con.execute("update people set appearance = ? where id = ?", (json.dumps(app), pid))
        insert(con, "house_members", house_id=house["id"], person_id=pid, role="child", joined_year=year, joined_season=season)
        for parent in (mother, father):
            insert(con, "lineage", parent_id=parent["id"], child_id=pid, kind="blood")
            insert(con, "relationships", year=year, season=season, person_a=parent["id"], person_b=pid, kind="kin", strength=0.8)
        insert(con, "events", year=year, season=season, kind="birth", place_id=house["seat_place_id"], actors=[mother["id"], father["id"], pid],
               houses=[house["id"]], outcome="success", facts={}, text=f"A child, {name}, was born to {mother['name']} and {father['name']}.")
        born.append(pid)
    return born


def coming_of_age(con, R, year, season, log) -> list[int]:
    from world.v1.beliefs import inherit
    if season != "spring":
        return []
    out = []
    for p in rows(con, "select p.*, m.house_id from people p join house_members m on m.person_id = p.id and m.left_year is null "
                       "where p.alive = 1 and ? - p.born_year = ?", year, R["population"]["adult_age"]):
        insert(con, "events", year=year, season=season, kind="coming_of_age", actors=[p["id"]], houses=[p["house_id"]],
               outcome="success", facts={}, text=f"{p['name']} came of age.")
        inherit(con, R, p["id"], year, season, log)
        out.append(p["id"])
    return out


# --- promotions -------------------------------------------------------------------------------------------------
def promotions(con, R, year, season) -> list[int]:
    """Freed places are filled: first any house with fewer than two principals takes its heir or eldest adult; then the
    side characters who have acted most in the last four years."""
    L = R["life_v1"]
    adult = R["population"]["adult_age"]
    n = one(con, "select count(*) n from people where tier = 'principal' and alive = 1 and absent = 0")["n"]
    out = []

    def promote(p, why):
        con.execute("update people set tier = 'principal', promoted_from_crowd = 1 where id = ?", (p["id"],))
        h = house_of(con, p["id"])
        insert(con, "events", year=year, season=season, kind="promotion", actors=[p["id"]], houses=[h["id"]] if h else [], outcome="success",
               facts={"why": why}, text=f"{p['name']} has risen to prominence in House {h['name'] if h else ''}.")
        insert(con, "bio_queue", person_id=p["id"], occasion="promotion", year=year, season=season)
        out.append(p["id"])

    for h in rows(con, "select * from houses where coalesce(land_kind, '') != ''"):
        if n >= L["max_principals"]:
            break
        k = one(con, "select count(*) n from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id = ? "
                     "and p.tier = 'principal' and p.alive = 1 and p.absent = 0", h["id"])["n"]
        if k >= L["min_principals_per_house"]:
            continue
        cand = one(con, "select p.* from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id = ? "
                        "and p.tier = 'side' and p.alive = 1 and p.absent = 0 and ? - p.born_year >= ? and m.role not in ('servant', 'retainer') "
                        "order by m.role = 'heir' desc, p.born_year limit 1", h["id"], year, adult)
        if cand:
            promote(cand, "to keep the house's voice")
            n += 1
    if n < L["max_principals"]:
        from collections import Counter
        acted = Counter()
        for e in rows(con, "select actors from events where sealed = 0 and year >= ?", year - 4):
            for a in json.loads(e["actors"])[:1]:
                acted[a] += 1
        for pid, k in acted.most_common():
            if n >= L["max_principals"] or len(out) >= L["promotions_per_season"] + 2 or k < L["promote_after_events"]:
                break
            p = one(con, "select * from people where id = ?", pid)
            if p and p["tier"] == "side" and p["alive"] and not p["absent"] and age(p, year) >= adult:
                promote(p, f"{k} acts in four years")
                n += 1
    return out
