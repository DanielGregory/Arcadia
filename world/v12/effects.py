"""Effect primitives (engine v1.2): what an act would change in the world, validated and capped by the engine.

The storyteller writes what someone attempts, in prose. The extractor (world/v12/extract.py) says what that act would
change if it worked, in these primitives only. The engine checks every one against the world's state, caps its size,
rolls whether the act works, and applies what survives, scaled by the outcome (success 1, partial 0.5, failure 0; a
failed hostile attempt still sours the target a little: they know what was tried).

  transfer   resource (food, goods, materials) from one house to another. A house gives only what it has; taking from
             another house is a hostile effect, capped at a share of its stores
  move       a person goes to a place in Corva (or leaves Corva: only the actor themselves)
  relation   how one house (or person) stands toward another changes: becomes beliefs of the affected house's people
             (with a stance), as v0's events did; capped
  bond       a lasting tie: betrothal (two free people of age, of different houses), alliance or truce (two houses)
  evidence   a public piece of evidence about the Flight: moves Corva's views (world/v1/beliefs.py), capped
  claim      a claim spread about a house (a rumour, an accusation): beliefs of those who hear it, with a stance
  object     an object changes hands (only an existing object, from its owner)
  harm       a person is injured or killed: killing only deep in a quarrel (the ladder's rung), at most one a season
  place      a place is built (costs materials) or damaged
  promise    an obligation from one house to another, due in a few seasons; kept or broken later, by the promiser's honour
  standing   a house's standing with its clients (loyalty), up or down; capped
  learn      the acting house tries to find something out, from someone or somewhere: if it works, a person who holds a
             private truth may let some of it slip to the actor (privately, never printed), and the house grows surer of
             what it already believed about the Flight (a little); prying into another house sours it slightly
  search     the acting house sends people to search one place for Livia and Soren. It costs food whatever comes of it (twice
             as much off the island). Only a full success at the place where they really are (the sealed location) can turn
             up a trace, and a trace is sealed: the finder knows, privately, and it is never printed or published. The city
             hears "no trace" either way, and its views of where they went shift (world/v1/beliefs.py)

Net hostility of an act = what it costs or harms its target (taking, harm, cold relations, hostile claims, damage) minus
what it gives (gifts, warm relations, bonds, promises). The escalation ladder (world/v12/ladder.py) runs on it.
"""

from __future__ import annotations

import json

from world.db import insert, one, rows

TYPES = ["transfer", "move", "relation", "bond", "evidence", "claim", "object", "harm", "place", "promise", "standing", "learn", "search"]
RESOURCES = ["food", "goods", "materials"]
BONDS = ["betrothal", "alliance", "truce", "friendship", "rivalry"]
HARMS = ["injury", "death"]
CAP = {"transfer_give": 8.0, "transfer_take_share": 0.25, "transfer_take": 6.0, "relation": 0.5, "claim": 0.6, "evidence": 0.12,
       "standing": 0.08, "place_cost": 3.0, "search_cost": 2.0}


def ref(con, s):
    """'p12' -> ('person', row) | 'h3' -> ('house', row) | (None, None)."""
    s = str(s or "").strip().lower()
    if s[:1] == "p" and s[1:].isdigit():
        r = one(con, "select p.*, m.house_id from people p left join house_members m on m.person_id = p.id and m.left_year is null "
                     "where p.id = ?", int(s[1:]))
        return ("person", r) if r else (None, None)
    if s[:1] in "hc" and s[1:].isdigit():
        r = one(con, "select * from houses where id = ?", int(s[1:]))
        return ("house", r) if r else (None, None)
    return None, None


def house_id_of(kind, row):
    return row["id"] if kind == "house" else (row.get("house_id") if row else None)


def check(con, R, act, e, year, level) -> tuple[dict | None, str | None]:
    """One effect, validated and capped against the world: (the effect as it may happen, or None, and why not)."""
    t = e.get("type")
    h = act["house"]
    sk, s = ref(con, e.get("subject"))
    ok, o = ref(con, e.get("object"))
    amt = abs(float(e.get("amount") or 0))
    alive = lambda k, r: r is not None and (k == "house" and r["land_kind"] or k == "person" and r["alive"] and not r["absent"])
    if t not in TYPES:
        return None, f"no such effect: {t}"
    if t == "transfer":
        res = e.get("resource")
        if res not in RESOURCES or not alive(sk, s) or not alive(ok, o):
            return None, "a transfer needs a resource and two houses or people"
        src, dst = house_id_of(sk, s), house_id_of(ok, o)
        if src is None or dst is None or src == dst:
            return None, "a transfer between one house and itself"
        store = one(con, f"select {res} v from houses where id = ?", src)["v"]
        if src == h["id"]:
            amt = min(amt, store, CAP["transfer_give"])
            return ({**e, "from": src, "to": dst, "amount": round(amt, 1), "hostility": -0.05 * amt} if amt > 0 else None), \
                (None if amt > 0 else f"House {h['name']} has no {res} to give")
        if dst == h["id"]:       # taking from another house: hostile, capped
            amt = min(amt, store * CAP["transfer_take_share"], CAP["transfer_take"])
            return ({**e, "from": src, "to": dst, "amount": round(amt, 1), "hostility": 0.1 * amt + 0.3} if amt > 0 else None), \
                (None if amt > 0 else "nothing there to take")
        return None, "a house can only give its own, or take for itself"
    if t == "move":
        if sk != "person" or not alive(sk, s):
            return None, "only a living person in Corva can move"
        place = one(con, "select * from places where name = ?", e.get("place"))
        if not place:
            return None, f"no such place: {e.get('place')}"
        if not place["on_island"] and s["id"] != (act.get("actor_id") or -1):
            return None, "only the actor may leave Corva"
        return {**e, "who": s["id"], "place_id": place["id"], "leaves": not place["on_island"], "hostility": 0.0}, None
    if t in ("relation", "claim"):
        if not alive(sk, s) or not alive(ok, o):
            return None, f"a {t} needs two living houses or people"
        a, b = house_id_of(sk, s), house_id_of(ok, o)
        if a is None or b is None or a == b:
            return None, f"a {t} within one house"
        cap = CAP[t]
        d = max(-cap, min(cap, float(e.get("amount") or 0)))
        if t == "claim":     # what is said about the object house, heard by people of other houses
            return {**e, "holders": None, "about": b, "amount": round(d, 2), "hostility": max(0.0, -d) * 1.5 - max(0.0, d) * 0.6}, None
        # a relation: how the other side (whichever is not the acting house) comes to feel about the acting house
        other, about = (b, a) if a == h["id"] else (a, b) if b == h["id"] else (b, a)
        return {**e, "holders": other, "about": about, "amount": round(d, 2), "hostility": max(0.0, -d) - max(0.0, d) * 0.6}, None
    if t == "bond":
        kind = str(e.get("text") or "").lower().split()[0] if e.get("text") else ""
        kind = next((k for k in BONDS if k in str(e.get("text") or "").lower()), None)
        if not kind or not alive(sk, s) or not alive(ok, o):
            return None, "a bond needs a kind and two living parties"
        if kind == "betrothal":
            from world.v1.life import couple_for
            ha, hb = house_id_of(sk, s), house_id_of(ok, o)
            if ha == hb or ha is None or hb is None:
                return None, "a betrothal is between two houses"
            cp = couple_for(con, R, year, ha, hb, prefer=[x["id"] for x in (s, o) if x and "born_year" in x])
            if not cp:
                return None, "no one free and of age to marry on both sides"
            return {**e, "kind": kind, "couple": [cp[0]["id"], cp[1]["id"]], "houses": [ha, hb], "hostility": -0.6}, None
        a, b = house_id_of(sk, s), house_id_of(ok, o)
        if a == b:
            return None, "a bond within one house"
        return {**e, "kind": kind, "houses": [a, b], "hostility": 0.4 if kind == "rivalry" else -0.5}, None
    if t == "evidence":
        from world.v1.beliefs import views
        v = str(e.get("view") or "")
        if v not in views(R):
            return None, f"no such view of the Flight: {v}"
        d = max(-CAP["evidence"], min(CAP["evidence"], float(e.get("amount") or 0)))
        return {**e, "view": v, "amount": round(d, 3), "hostility": 0.0}, None
    if t == "object":
        obj = one(con, "select * from objects where description like ? or kind = ?", f"%{e.get('text') or '#'}%", e.get("text") or "#")
        if not obj or not alive(ok, o):
            return None, "no such object, or no one to receive it"
        owner_h = obj["owner_house"]
        if obj["owner_person"] not in (None, (s or {}).get("id")) and owner_h != h["id"]:
            return None, "it is not theirs to give"
        return {**e, "object_id": obj["id"], "to_person": o["id"] if ok == "person" else None, "to_house": house_id_of(ok, o),
                "hostility": 0.0}, None
    if t == "harm":
        if ok != "person" or not alive(ok, o):
            return None, "harm needs a living person in Corva"
        sev = "death" if "death" in str(e.get("text") or "").lower() or "kill" in str(e.get("text") or "").lower() else "injury"
        if sev == "death" and level < R["v12"]["kill_rung"]:
            sev = "injury"           # nobody is killed at the start of a quarrel: the ladder decides
        if o["house_id"] == h["id"]:
            return None, "harm to one's own house"
        return {**e, "who": o["id"], "severity": sev, "hostility": 2.5 if sev == "death" else 1.2}, None
    if t == "place":
        what = str(e.get("text") or "")
        if "damag" in what.lower() or "burn" in what.lower() or "destroy" in what.lower():
            place = one(con, "select * from places where name = ?", e.get("place"))
            if not place or place["kind"] == "house" and place["name"] in [x["name"] for x in rows(con, "select p.name from places p join houses h on h.seat_place_id = p.id where h.id = ?", h["id"])]:
                return None, "no such place to damage"
            return {**e, "place_id": place["id"], "damage": True, "hostility": 1.0}, None
        if (h["materials"] or 0) < CAP["place_cost"]:
            return None, f"House {h['name']} lacks the materials to build"
        return {**e, "build": what[:60] or "a new building", "hostility": 0.0}, None
    if t == "promise":
        if not alive(ok, o):
            return None, "a promise to no one"
        b = house_id_of(ok, o)
        if b is None or b == h["id"]:
            return None, "a promise within one house"
        return {**e, "to": b, "due": max(1, min(8, int(e.get("amount") or 2))), "hostility": -0.3}, None
    if t == "learn":
        who = o if ok == "person" and alive(ok, o) else None
        other = house_id_of(ok, o) if o else None
        return {**e, "from_person": who["id"] if who else None, "hostility": 0.15 if other not in (None, h["id"]) else 0.0}, None
    if t == "search":
        place = one(con, "select * from places where name = ?", e.get("place"))
        if not place or place["kind"] == "house":
            return None, f"no such place to search: {e.get('place')}"
        if place["kind"] == "sea":
            return None, "no one can search the open sea"
        cost = CAP["search_cost"] * (1 if place["on_island"] else 2)
        food = (one(con, "select food v from houses where id = ?", h["id"]) or {}).get("v") or 0
        if food < cost:
            return None, f"House {h['name']} cannot feed searchers ({cost:.0f} food)"
        return {**e, "place_id": place["id"], "cost": cost, "hostility": 0.0}, None
    if t == "standing":
        hh = house_id_of(sk, s) if s else h["id"]
        d = max(-CAP["standing"], min(CAP["standing"], float(e.get("amount") or 0)))
        return {**e, "house": hh, "amount": d, "hostility": 0.4 if (hh != h["id"] and d < 0) else 0.0}, None
    return None, "unknown"


def net_hostility(effects) -> float:
    return round(sum(e.get("hostility", 0.0) for e in effects), 2)


def apply(con, R, act, effects, outcome, ev, year, season, tick, r) -> list[str]:
    """Apply the validated effects at the outcome's scale. Returns what happened, for the event's facts."""
    from world import tick as T
    from world.v1 import beliefs as B
    from world.v1.life import die
    k = {"success": 1.0, "partial": 0.5, "failure": 0.0}[outcome]
    h = act["house"]
    done = []
    hostile_attempt = net_hostility(effects) > 0
    for e in effects:
        t = e["type"]
        if t == "search":         # spent and told whatever the outcome
            done.append(search(con, R, act, e, k, ev, year, season, r))
            continue
        if k == 0:
            if t in ("relation", "claim") and e["amount"] < 0:       # a failed hostile attempt: they know what was tried
                k_e = 0.3
            else:
                continue
        else:
            k_e = k
        if t == "transfer":
            amt = round(e["amount"] * k_e, 1)
            con.execute(f"update houses set {e['resource']} = max(0, {e['resource']} - ?) where id = ?", (amt, e["from"]))
            con.execute(f"update houses set {e['resource']} = {e['resource']} + ? where id = ?", (amt, e["to"]))
            done.append(f"{amt} {e['resource']} from h{e['from']} to h{e['to']}")
        elif t == "move":
            if e["leaves"]:
                con.execute("update people set absent = 1, place_id = null where id = ?", (e["who"],))
            else:
                con.execute("update people set place_id = ? where id = ? and absent = 0", (e["place_id"], e["who"]))
            done.append(f"p{e['who']} to place {e['place_id']}")
        elif t in ("relation", "claim"):
            d = e["amount"] * k_e
            text = (e.get("text") or "")[:160] or (f"House {h['name']} wronged us." if d < 0 else f"House {h['name']} did right by us.")
            about, holders = e["about"], e["holders"]
            people = rows(con, "select p.id from people p join house_members m on m.person_id = p.id and m.left_year is null where "
                               + ("m.house_id = ?" if holders else "m.house_id != ?") + " and p.alive = 1 and p.absent = 0 and ? - p.born_year >= 14",
                          holders if holders else about, year)
            if t == "claim":
                people = r.sample(people, min(len(people), 15))
            for m in people:
                insert(con, "beliefs", year=year, season=season, holder_id=m["id"], subject_type="event", subject_id=str(ev),
                       interpretation=text, confidence=round(0.3 + 0.4 * abs(d), 2), source_type="told_by", about_house=about,
                       stance=round(max(-1, min(1, d * 2)), 2))
            done.append(f"{t} {d:+.2f}")
        elif t == "bond":
            if e["kind"] == "betrothal":
                a, b = e["couple"]
                insert(con, "relationships", year=year, season=season, person_a=a, person_b=b, kind="betrothed" if k_e == 1 else "talks",
                       strength=0.6, formed_event=ev)
            elif e["kind"] in ("alliance", "truce"):
                insert(con, "pacts", kind=e["kind"], house_a=e["houses"][0], house_b=e["houses"][1], from_tick=tick,
                       until_tick=tick + (12 if e["kind"] == "alliance" else 8), event_id=ev)
            done.append(f"bond {e['kind']}")
        elif t == "evidence":
            fid = B.flight_id(con)
            V = B.views(R)
            log = B.Log(con, year, season)
            for p in rows(con, "select id from people where alive = 1 and absent = 0 and ? - born_year >= 14", year):
                if r.random() > R["beliefs_v1"]["news_reach"]:
                    continue
                cur = one(con, "select confidence from beliefs where holder_id = ? and subject_type = 'event' and subject_id = ? and "
                               "interpretation = ?", p["id"], fid, V[e["view"]]["text"])
                if cur is None and e["amount"] <= 0:
                    continue
                B.set_view(con, R, log, p["id"], e["view"], (cur["confidence"] if cur else 0.0) + e["amount"] * k_e, "an act in Corva",
                           year, season, fid, ev)
            done.append(f"evidence {e['view']} {e['amount'] * k_e:+.2f}")
        elif t == "object":
            con.execute("update objects set owner_person = ?, owner_house = ?, location_person = ? where id = ?",
                        (e["to_person"], e["to_house"], e["to_person"], e["object_id"]))
            done.append(f"object {e['object_id']}")
        elif t == "harm":
            if k_e < 1 and e["severity"] == "death":
                e = {**e, "severity": "injury"}
            p = one(con, "select * from people where id = ?", e["who"])
            if e["severity"] == "death" and r.random() < R["v12"]["death_chance"]:
                die(con, R, p, year, season, f"at the hands of House {h['name']}", r)
                done.append(f"p{e['who']} killed")
            else:
                con.execute("update people set health = max(0.2, coalesce(health, 1) - 0.3) where id = ?", (e["who"],))
                done.append(f"p{e['who']} injured")
        elif t == "place":
            if e.get("damage"):
                con.execute("update places set condition = 'damaged' where id = ?", (e["place_id"],))
                done.append(f"place {e['place_id']} damaged")
            elif k_e == 1:
                con.execute("update houses set materials = materials - ? where id = ?", (CAP["place_cost"], h["id"]))
                pid = insert(con, "places", year=year, season=season, name=e["build"], kind="work", on_island=1, condition="new")
                done.append(f"built place {pid}")
        elif t == "promise":
            insert(con, "pacts", kind="promise", house_a=h["id"], house_b=e["to"], from_tick=tick, until_tick=tick + e["due"], event_id=ev)
            done.append(f"promise to h{e['to']}")
        elif t == "learn":
            if k_e < 1:
                continue
            if e.get("from_person") and act.get("actor_id"):
                for m in rows(con, "select * from memories where person_id = ? and private = 1", e["from_person"]):
                    if r.random() < 0.35:
                        insert(con, "memories", year=year, season=season, person_id=act["actor_id"], source_type="told_by",
                               source_id=m["source_id"], told_by=e["from_person"], text=m["text"], vividness=0.7, private=1)
            fid = B.flight_id(con)
            log = B.Log(con, year, season)
            key_of = {v["text"]: k for k, v in B.views(R).items()}
            for m in rows(con, "select p.id from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id = ? "
                               "and p.alive = 1 and p.absent = 0", h["id"]):
                b = one(con, "select interpretation, confidence from beliefs where holder_id = ? and subject_type = 'event' and subject_id = ? "
                             "order by confidence desc limit 1", m["id"], fid)
                if b and b["interpretation"] in key_of:
                    B.set_view(con, R, log, m["id"], key_of[b["interpretation"]], b["confidence"] + 0.03, "what the house found out", year, season, fid, ev)
            done.append("learned")
        elif t == "standing":
            T.add_loyalty(con, e["house"], e["amount"] * k_e)
            done.append(f"standing h{e['house']} {e['amount'] * k_e:+.2f}")
    return done


def search(con, R, act, e, k, ev, year, season, r) -> str:
    """One search of one place for the lovers (v0's rule: world/tick.py, family "search"). The food is spent whatever
    happens. Only a full success at the sealed location can find a trace, with v0's chance. What Corva hears is the same
    either way: the searchers came back with no trace (the act's event, public; world/v1/beliefs.py moves the city's views
    from it), because whoever found one tells no one. The trace itself is a separate sealed event and a private memory
    of the finder: never printed or published, so neither a report nor the site can tell a lucky search from the rest."""
    from world.v1 import lovers
    h = act["house"]
    con.execute("update houses set food = max(0, food - ?) where id = ?", (e["cost"], h["id"]))
    V = R["validation"]
    base = V.get("kinds", {}).get("search", {}).get("base", 0.5)
    right = e["place_id"] == lovers.load(con)["place_id"]
    found = right and k == 1 and r.random() < V["search_find_chance"] / base
    ev_row = one(con, "select facts, text from events where id = ?", ev)
    facts = json.loads(ev_row["facts"] or "{}")
    facts["found"] = "no trace"          # what the searchers told the city
    con.execute("update events set facts = ?, text = ?, place_id = ? where id = ?",
                (json.dumps(facts), ev_row["text"].rstrip() + " They found no trace of them.", e["place_id"], ev))
    if found:
        finder = act.get("actor_id")
        insert(con, "events", year=year, season=season, kind="trace", place_id=e["place_id"], actors=[finder] if finder else [],
               houses=[h["id"]], outcome="success", facts={"found": "a trace", "search_event": ev}, sealed=1,
               text="A searcher found a trace of Livia and Soren and told no one.")
        if finder:
            place = one(con, "select name from places where id = ?", e["place_id"])
            insert(con, "memories", year=year, season=season, person_id=finder, source_type="event", source_id=str(ev),
                   text=f"At {place['name']} I found a trace of Livia and Soren, and told no one.", vividness=0.95, private=1)
    return f"searched place {e['place_id']}"


def promises_due(con, R, year, season, tick, r) -> list[int]:
    """Promises that fall due are kept or broken, by the promiser's honour (its head's value of honour)."""
    out = []
    for p in rows(con, "select * from pacts where kind = 'promise' and until_tick = ? and broken_event is null", tick):
        a, b = one(con, "select * from houses where id = ?", p["house_a"]), one(con, "select * from houses where id = ?", p["house_b"])
        head = one(con, "select traits from people where id = ?", a["head_id"]) if a and a["head_id"] else None
        honour = json.loads(head["traits"])["values"].get("honor", 0.5) if head and head["traits"] else 0.5
        kept = r.random() < 0.35 + 0.6 * honour
        text = (f"House {a['name']} kept its promise to House {b['name']}." if kept else f"House {a['name']} broke its promise to House {b['name']}.")
        ev = insert(con, "events", year=year, season=season, kind="promise_kept" if kept else "promise_broken", actors=[], houses=[a["id"], b["id"]],
                    outcome="success" if kept else "failure", facts={"promise_event": p["event_id"]}, text=text)
        if not kept:
            con.execute("update pacts set broken_event = ? where id = ?", (ev, p["id"]))
        for m in rows(con, "select p.id from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id = ? "
                           "and p.alive = 1 and ? - p.born_year >= 14", b["id"], year):
            insert(con, "beliefs", year=year, season=season, holder_id=m["id"], subject_type="event", subject_id=str(ev), interpretation=text,
                   confidence=0.5, source_type="witnessed", about_house=a["id"], stance=0.25 if kept else -0.4)
        out.append(ev)
    return out
