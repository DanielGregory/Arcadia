"""Factions (engine v1, PROPOSED thresholds in config/rules_v1.yaml factions): people who hold the same belief strongly,
across houses, find each other.

Never stored: what a faction means or stands for. A faction is its name, its members, its leader, the belief its
members hold (their own words, copied from their beliefs), and its practices (what it does, which the engine turns into
events). Each season:
  emerge   a belief held strongly (confidence >= `hold`) by at least `min_size` people from at least two houses, with no
           faction yet around it, gathers one: a name (generated from the belief's subject and a word list), a leader
           (the surest and most forceful of them, principals and heads first) and a practice
  grow     people who come to hold the belief strongly, and know a member, join
  leave    members whose confidence falls below `leave_below` drift away; the dead leave
  split    when enough members have come to hold a rival view of the same question more strongly, they break away
           into a faction of their own (or join one that already holds it)
  merge    two factions around the same belief join, the smaller into the larger
  die      a faction smaller than `min_alive` dissolves; a dead leader is succeeded by the surest member
  practice the leader's faction keeps its practice now and then: an event (a vigil at a place, an assembly, a rite),
           which reinforces what its members believe (world/v1/beliefs.py evidence) and is seen by others
"""

from __future__ import annotations

import json
from collections import defaultdict

from world.db import insert, one, rows

# the words a faction's name is made from, by what its members believe (the belief's subject, never a meaning)
NAME_PARTS = {
    "east": (["Eastward", "Dawn"], ["Watch", "Sails", "Lanterns"]),
    "north": (["Northern Road", "Road"], ["Wardens", "Walkers", "Company"]),
    "lost": (["Drowned Stars", "Deep Water", "Tide"], ["Mourners", "Keepers", "Circle"]),
    "hidden": (["Hidden Hearth", "Hill Fires", "Shepherd's Path"], ["Seekers", "Brotherhood", "Lamp"]),
    "mainland": (["Far Shore", "Mainland Port"], ["Company", "Seekers", "Friends"]),
    "force": (["Broken Ring", "Stolen Bride"], ["Oath", "Avengers", "Sworn"]),
    "willing": (["Open Gate", "Free Heart"], ["Friends", "Circle", "Defenders"]),
    "plot": (["Olive Thorn", "Theren Plot"], ["Accusers", "Sworn", "Watch"]),
}
TEMPLATES = ["the {b} of the {a}", "the {a} {b}", "the {b} of the {a}"]
PRACTICES = {   # (kind, what they do, place)
    "east": ("vigil", "keeps a lamp burning on the harbour wall, facing east", "the harbour"),
    "north": ("vigil", "walks the northern road at each season's turning, asking travellers", "the northern road"),
    "lost": ("rite", "casts flowers on the water below the cliffs each season", "the harbour"),
    "hidden": ("vigil", "searches the hill country in small companies", "the mountain sheepfolds"),
    "mainland": ("vigil", "questions every crew back from the mainland", "the harbour"),
    "force": ("assembly", "meets in the council hall to demand that House Theren answer", "the council hall"),
    "willing": ("assembly", "speaks in the market for Livia's right to choose", "the market"),
    "plot": ("assembly", "gathers evidence against House Theren and presses it before the city", "the council hall"),
    "symbol": ("rite", "keeps the custom of the {s}", None),
}


def active(con) -> list[dict]:
    return rows(con, "select * from factions where dissolved_year is null and merged_into is null")


def members(con, fid) -> list[int]:
    return [m["person_id"] for m in rows(con, "select person_id from faction_members where faction_id = ? and left_year is null", fid)]


def belief_holders(con, R, key, conf_min, year):
    """People who hold the belief behind `key` at >= conf_min: (person, confidence, house)."""
    from world.v1.beliefs import flight_id, views
    if key.startswith("symbol:"):
        sym = key.split(":", 1)[1]
        return rows(con, "select b.holder_id pid, max(b.confidence) conf, m.house_id from beliefs b join people p on p.id = b.holder_id "
                         "join house_members m on m.person_id = p.id and m.left_year is null where b.subject_type = 'symbol' and "
                         "b.subject_id = ? and b.confidence >= ? and p.alive = 1 and p.absent = 0 and ? - p.born_year >= 16 group by b.holder_id",
                    sym, conf_min, year)
    v = views(R)[key]
    return rows(con, "select b.holder_id pid, b.confidence conf, m.house_id from beliefs b join people p on p.id = b.holder_id "
                     "join house_members m on m.person_id = p.id and m.left_year is null where b.subject_type = 'event' and b.subject_id = ? "
                     "and b.interpretation = ? and b.confidence >= ? and p.alive = 1 and p.absent = 0 and ? - p.born_year >= 16",
                flight_id(con), v["text"], conf_min, year)


def keys(con, R) -> list[str]:
    from world.v1.beliefs import views
    out = list(views(R))
    out += [f"symbol:{s['subject_id']}" for s in rows(con, "select distinct subject_id from beliefs where subject_type = 'symbol'")]
    return out


def belief_text(con, R, key) -> str:
    from world.v1.beliefs import views
    if key.startswith("symbol:"):
        b = one(con, "select interpretation from beliefs where subject_type = 'symbol' and subject_id = ? order by confidence desc limit 1",
                key.split(":", 1)[1])
        return b["interpretation"] if b else key
    return views(R)[key]["text"]


def make_name(con, key, r) -> str:
    if key.startswith("symbol:"):
        s = key.split(":", 1)[1].title()
        cands = [f"the Keepers of the {s}", f"the {s} Circle", f"the Children of the {s}", f"the Lamp of the {s}"]
    else:
        a, b = NAME_PARTS[key]
        cands = [t.format(a=x, b=y) for t in TEMPLATES for x in a for y in b]
    r.shuffle(cands)
    for c in cands:
        if not one(con, "select 1 from factions where name = ?", c):
            return c
    return cands[0] + " Renewed"


def leader_of(con, pids, conf: dict) -> int | None:
    best, score = None, -1
    for pid in pids:
        p = one(con, "select p.*, m.role from people p join house_members m on m.person_id = p.id and m.left_year is null where p.id = ?", pid)
        if not p or not p["alive"]:
            continue
        s = conf.get(pid, 0) + 0.3 * (p["tier"] == "principal") + 0.2 * (p["role"] == "head") + 0.3 * (p["pride"] or 0.5)
        if s > score:
            best, score = pid, s
    return best


def join(con, fid, pid, year, season):
    if not one(con, "select 1 from faction_members where faction_id = ? and person_id = ? and left_year is null", fid, pid):
        insert(con, "faction_members", faction_id=fid, person_id=pid, joined_year=year, joined_season=season)


def leave(con, fid, pid, year, season, why):
    con.execute("update faction_members set left_year = ?, left_season = ?, why_left = ? where faction_id = ? and person_id = ? "
                "and left_year is null", (year, season, why, fid, pid))


def found(con, R, key, holders, year, season, r, parent=None, why="gathered") -> int:
    F = R["factions"]
    conf = {h["pid"]: h["conf"] for h in holders}
    lead = leader_of(con, list(conf), conf)
    name = make_name(con, key, r)
    text = belief_text(con, R, key)
    lname = one(con, "select name from people where id = ?", lead)["name"]
    ev = insert(con, "events", year=year, season=season, kind="faction_founded", actors=[lead], houses=sorted({h["house_id"] for h in holders}),
                outcome="success", facts={"key": key, "members": len(holders), "parent": parent},
                text=(f"{lname} gathered {len(holders)} people of {len({h['house_id'] for h in holders})} houses who say "
                      f"\"{text}\": they call themselves {name}." if not parent else
                      f"{lname} led {len(holders)} members out of {one(con, 'select name from factions where id = ?', parent)['name']}: "
                      f"they call themselves {name}."))
    fid = insert(con, "factions", name=name, founded_year=year, founded_season=season, leader_id=lead, belief=text,
                 dimension=key, parent_id=parent, event_id=ev)
    for h in holders:
        join(con, fid, h["pid"], year, season)
    kind, what, place = PRACTICES["symbol" if key.startswith("symbol:") else key]
    pl = one(con, "select id from places where name = ?", place) if place else None
    if key.startswith("symbol:"):
        shrine = one(con, "select place_id from practices where symbol = ? and place_id is not null", key.split(":", 1)[1])
        pl = {"id": shrine["place_id"]} if shrine else None
    insert(con, "practices", kind=kind, name=what.format(s=key.split(":", 1)[-1]), faction_id=fid, place_id=pl["id"] if pl else None,
           founded_year=year, founded_season=season, founded_event=ev, symbol=key.split(":", 1)[1] if key.startswith("symbol:") else None)
    return fid


def end(con, f, year, season, reason, into=None):
    con.execute("update factions set dissolved_year = ?, dissolved_season = ?, end_reason = ?, merged_into = ? where id = ?",
                (year, season, reason, into, f["id"]))
    for pid in members(con, f["id"]):
        leave(con, f["id"], pid, year, season, "the faction " + ("merged" if into else "dissolved"))
    con.execute("update practices set active = 0 where faction_id = ?", (f["id"],))
    text = (f"{f['name']} joined {one(con, 'select name from factions where id = ?', into)['name']}." if into
            else f"{f['name']} broke up ({reason}).")
    insert(con, "events", year=year, season=season, kind="faction_merged" if into else "faction_ended", actors=[], houses=[],
           outcome="success", facts={"faction": f["id"], "reason": reason}, text=text)


def step(con, R, year, season, r) -> dict:
    from world.v1.beliefs import views
    F = R["factions"]
    V = views(R)
    stats = {"founded": 0, "joined": 0, "left": 0, "split": 0, "merged": 0, "ended": 0}
    # leave / die / leaders
    for f in active(con):
        conf = {h["pid"]: h["conf"] for h in belief_holders(con, R, f["dimension"], 0.0, year)}
        for pid in members(con, f["id"]):
            p = one(con, "select alive, absent from people where id = ?", pid)
            if not p or not p["alive"] or p["absent"]:
                leave(con, f["id"], pid, year, season, "gone")
                stats["left"] += 1
            elif conf.get(pid, 0) < F["leave_below"] and r.random() < F["drift_away"]:
                leave(con, f["id"], pid, year, season, "no longer believes it")
                stats["left"] += 1
        ms = members(con, f["id"])
        if len(ms) < F["min_alive"]:
            end(con, f, year, season, "too few left")
            stats["ended"] += 1
            continue
        if f["leader_id"] not in ms:
            new = leader_of(con, ms, conf)
            con.execute("update factions set leader_id = ? where id = ?", (new, f["id"]))
            insert(con, "events", year=year, season=season, kind="faction_leader", actors=[new], houses=[], outcome="success",
                   facts={"faction": f["id"]}, text=f"{one(con, 'select name from people where id = ?', new)['name']} now leads {f['name']}.")
    # merge: two factions around the same belief
    by_key = defaultdict(list)
    for f in active(con):
        by_key[f["dimension"]].append(f)
    for k, fs in by_key.items():
        if len(fs) > 1:
            fs.sort(key=lambda f: -len(members(con, f["id"])))
            for small in fs[1:]:
                for pid in members(con, small["id"]):
                    join(con, fs[0]["id"], pid, year, season)
                end(con, small, year, season, "merged", into=fs[0]["id"])
                stats["merged"] += 1
    # merge: two factions whose memberships have come to overlap
    act = active(con)
    for i, a in enumerate(act):
        for b in act[i + 1:]:
            ma, mb = set(members(con, a["id"])), set(members(con, b["id"]))
            small, big = (a, b) if len(ma) <= len(mb) else (b, a)
            ms, mbig = (ma, mb) if small is a else (mb, ma)
            age = (year * 4 + ["spring", "summer", "autumn", "winter"].index(season)) - (
                small["founded_year"] * 4 + ["spring", "summer", "autumn", "winter"].index(small["founded_season"]))
            def question(f):
                return "symbol" if f["dimension"].startswith("symbol:") else V[f["dimension"]]["dim"]
            if question(a) != question(b):
                continue           # only factions about the same question can become one
            if ms and age >= F["merge_min_age"] and len(ms & mbig) >= F["merge_overlap"] * len(ms) and one(
                    con, "select 1 from factions where id = ? and merged_into is null and dissolved_year is null", small["id"]):
                for pid in ms:
                    join(con, big["id"], pid, year, season)
                end(con, small, year, season, "merged", into=big["id"])
                stats["merged"] += 1
    # split: members who now hold a rival view of the same question more strongly
    for f in active(con):
        if f["dimension"].startswith("symbol:"):
            continue
        dim = V[f["dimension"]]["dim"]
        ms = members(con, f["id"])
        rivals = defaultdict(list)
        for pid in ms:
            mine = {b["interpretation"]: b["confidence"] for b in rows(con, "select interpretation, confidence from beliefs where holder_id = ? "
                                                                         "and subject_type = 'event'", pid)}
            own = mine.get(V[f["dimension"]]["text"], 0)
            for k, v in V.items():
                if v["dim"] == dim and k != f["dimension"] and mine.get(v["text"], 0) > own + 0.1 and mine.get(v["text"], 0) >= F["hold"]:
                    rivals[k].append(pid)
        for k, pids in rivals.items():
            if len(pids) >= F["split_min"] and len(pids) >= F["split_share"] * len(ms) and pids:
                for pid in pids:
                    leave(con, f["id"], pid, year, season, "split away")
                existing = next((g for g in active(con) if g["dimension"] == k), None)
                if existing:
                    for pid in pids:
                        join(con, existing["id"], pid, year, season)
                else:
                    hs = [{"pid": pid, "conf": 0.7, "house_id": one(con, "select house_id from house_members where person_id = ? and left_year is null", pid)["house_id"]} for pid in pids]
                    found(con, R, k, hs, year, season, r, parent=f["id"])
                stats["split"] += 1
                break
    # emerge and grow
    have = {f["dimension"]: f for f in active(con)}
    absorbed = {}       # a key whose faction merged into a living one: its people are there now, not re-founded
    for f in rows(con, "select f.dimension, g.id into_id from factions f join factions g on g.id = f.merged_into where "
                       "g.dissolved_year is null and g.merged_into is null"):
        absorbed[f["dimension"]] = f["into_id"]
    for k in keys(con, R):
        holders = belief_holders(con, R, k, F["hold"], year)
        if k in have:
            ms = set(members(con, have[k]["id"]))
            fam = set()
            for pid in ms:
                for x in rows(con, "select case when person_a = ? then person_b else person_a end o from relationships where person_a = ? or person_b = ?", pid, pid, pid):
                    fam.add(x["o"])
                for x in rows(con, "select person_id from house_members where house_id = (select house_id from house_members where person_id = ? "
                                   "and left_year is null) and left_year is null", pid):
                    fam.add(x["person_id"])
            for h in holders:
                if h["pid"] not in ms and (h["pid"] in fam or r.random() < F["join_stranger"]) and r.random() < F["join_chance"]:
                    join(con, have[k]["id"], h["pid"], year, season)
                    stats["joined"] += 1
            continue
        if len(active(con)) >= F["max_active"] or k in absorbed:
            continue
        if len(holders) >= F["min_size"] and len({h["house_id"] for h in holders}) >= F["min_houses"] and r.random() < F["gather_chance"]:
            found(con, R, k, holders, year, season, r)
            stats["founded"] += 1
    stats["active"] = len(active(con))
    return stats


def practices(con, R, year, season, tick, r) -> list[int]:
    """Factions keep their practices now and then: an event, which reinforces their belief (world/v1/beliefs.py)."""
    F = R["factions"]
    out = []
    for f in active(con):
        pr = one(con, "select * from practices where faction_id = ? and active = 1", f["id"])
        if not pr or r.random() > F["practice_chance"]:
            continue
        ms = members(con, f["id"])
        houses = sorted({one(con, "select house_id from house_members where person_id = ? and left_year is null", m)["house_id"] for m in ms})
        lead = one(con, "select name from people where id = ?", f["leader_id"])
        view = None if f["dimension"].startswith("symbol:") else f["dimension"]
        ev = insert(con, "events", year=year, season=season, kind="vigil", place_id=pr["place_id"], actors=[f["leader_id"]], houses=houses,
                    outcome="success", facts={"faction": f["id"], "view": view, "practice": pr["id"]},
                    text=f"{f['name'][0].upper() + f['name'][1:]}, led by {lead['name']}, {pr['name']}.")
        con.execute("update practices set last_held_tick = ? where id = ?", (tick, pr["id"]))
        if f["dimension"].startswith("symbol:"):
            con.execute("update beliefs set confidence = min(0.95, confidence + 0.03) where subject_type = 'symbol' and subject_id = ? and "
                        "holder_id in (%s)" % ",".join("?" * len(ms)), (f["dimension"].split(":", 1)[1], *ms))
        out.append(ev)
    return out


def summary(con) -> list[dict]:
    out = []
    for f in active(con):
        ms = members(con, f["id"])
        hs = {one(con, "select h.name from houses h join house_members m on m.house_id = h.id where m.person_id = ? and m.left_year is null", pid)["name"] for pid in ms}
        out.append({"id": f["id"], "name": f["name"], "belief": f["belief"], "key": f["dimension"], "members": len(ms),
                    "houses": sorted(hs), "leader": one(con, "select name from people where id = ?", f["leader_id"])["name"],
                    "since": f["founded_year"]})
    return out
