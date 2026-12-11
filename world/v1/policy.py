"""The fast-forward harness's stand-in storyteller (PROPOSED): cheap proposals for the houses the harness does not ask
the language model about this season.

It proposes what the house's people want, in the same form the model does ({kind, actor, target, place, why}), and the
engine validates it exactly like the model's. It reads the same things the model is shown: drives, feuds, stores,
clients, factions, marriageable people, beliefs about the Flight. It is deliberately simple and a little random; its
job is to keep the world moving between model calls, not to be clever. Every proposal it makes is marked source "policy".
"""

from __future__ import annotations

import json

from world.db import one, rows

WHERE_PLACES = {"east": ["the harbour", "the eastern islands"], "north": ["the northern road", "the western gate"],
                "hidden": ["Elaia", "Ampelos", "Kryoneri", "Platanos", "Melissa", "the north coast coves", "the mountain sheepfolds",
                           "Mount Aetos"], "mainland": ["the mainland"], "lost": ["the north coast coves", "the harbour"]}


def propose(con, R, h, year, season, drives: dict, r) -> list[dict]:
    from world.v1.beliefs import house_feeling, flight_id, views
    from world.v1.life import couple_for
    adult = R["population"]["adult_age"]
    ms = rows(con, "select p.*, m.role from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id = ? "
                   "and p.alive = 1 and p.absent = 0 and ? - p.born_year >= ? order by p.tier = 'principal' desc, m.role = 'head' desc", h["id"], year, adult)
    if not ms:
        return []
    others = rows(con, "select * from houses where id != ? and coalesce(land_kind, '') != ''", h["id"])
    feel = {o["id"]: house_feeling(con, h["id"], o["id"]) for o in others}
    cl = one(con, "select * from house_clients where house_id = ? order by id desc limit 1", h["id"])
    V = views(R)
    fid = flight_id(con)
    options = []      # (weight, proposal)

    def actor(prefer_principal=True):
        pool = [m for m in ms if m["tier"] == "principal"] if prefer_principal else ms
        return r.choice(pool or ms)

    # hunger: work the land, trade, a petition
    need = (one(con, "select need from market where house_id = ? order by id desc limit 1", h["id"]) or {"need": 6})["need"]
    if h["food"] < need:
        options.append((3.0, {"kind": "work the land", "actor": f"h{h['id']}", "target": "none", "place": "none", "why": "the stores are low"}))
        options.append((1.5, {"kind": "send a trading venture", "actor": f"p{actor(False)['id']}", "target": "none", "place": "the harbour",
                              "why": "to bring in food"}))
    # loyalty: a feast or a rite
    if cl and cl["loyalty"] is not None and cl["loyalty"] < 0.55 and h["food"] > 8:
        options.append((2.0, {"kind": "feast", "actor": f"h{h['id']}", "target": "none", "place": "none", "why": "to keep the clients loyal"}))
    if h["land_kind"] == "temple" or r.random() < 0.15:
        options.append((1.0, {"kind": "hold a rite", "actor": f"p{actor()['id']}", "target": "none", "place": "the sea temple",
                              "why": "to seek the sea's favour"}))
    # grievances: the coldest house
    if others:
        worst = min(others, key=lambda o: feel[o["id"]])
        if feel[worst["id"]] < -0.25:
            fam = r.choice(["threaten", "accuse", "demand", "spread a rumour about", "insult"])
            options.append((2.0 + 2 * -feel[worst["id"]], {"kind": fam, "actor": f"p{actor()['id']}", "target": f"h{worst['id']}",
                                                           "place": "the market", "why": f"to settle the old score with House {worst['name']}"}))
        best = max(others, key=lambda o: feel[o["id"]])
        if feel[best["id"]] > 0.15:
            options.append((1.2, {"kind": "propose an alliance", "actor": f"p{ms[0]['id']}", "target": f"h{best['id']}", "place": "none",
                                  "why": f"House {best['name']} has been a friend"}))
            options.append((0.8, {"kind": "send a gift", "actor": f"p{actor()['id']}", "target": f"h{best['id']}", "place": "none",
                                  "why": "to keep a friendship warm"}))
    # marriage: someone free to marry, and a house not hostile
    for o in r.sample(others, min(3, len(others))):
        if feel[o["id"]] > -0.45 and couple_for(con, R, year, h["id"], o["id"]):
            options.append((1.6, {"kind": "propose a marriage", "actor": f"p{ms[0]['id']}", "target": f"h{o['id']}", "place": "none",
                                  "why": f"a match with House {o['name']}"}))
            break
    # the Flight: search where they believe, investigate, accuse those they blame
    mine = rows(con, "select b.interpretation, b.confidence from beliefs b join house_members m on m.person_id = b.holder_id and m.left_year is null "
                     "where m.house_id = ? and b.subject_type = 'event' and b.subject_id = ?", h["id"], fid)
    where = {}
    why = {}
    for b in mine:
        k = next((k for k, v in V.items() if v["text"] == b["interpretation"]), None)
        if k and V[k]["dim"] == "where":
            where[k] = where.get(k, 0) + b["confidence"]
        elif k:
            why[k] = why.get(k, 0) + b["confidence"]
    if where:
        k = max(where, key=where.get)
        place = r.choice(WHERE_PLACES[k])
        options.append((1.0 + where[k] / max(1, len(ms)), {"kind": "search", "actor": f"p{actor(False)['id']}", "target": "none", "place": place,
                                                           "why": "to find Livia and Soren"}))
    if why:
        k = max(why, key=why.get)
        blamed = V[k].get("about_id")
        if blamed and blamed != h["id"]:
            options.append((0.8, {"kind": "accuse", "actor": f"p{actor()['id']}", "target": f"h{blamed}", "place": "the council hall",
                                  "why": "for its part in the Flight"}))
    # the drives of its principals
    for m in ms[:3]:
        for d in drives.get(m["id"], []):
            if "honour" in d or "standing" in d:
                options.append((0.6, {"kind": "petition the council", "actor": f"p{m['id']}", "target": "none", "place": "the council hall",
                                      "why": d}))
            elif "faith" in d or "favour" in d:
                options.append((0.6, {"kind": "make an offering", "actor": f"p{m['id']}", "target": "none", "place": "the sea temple", "why": d}))
            elif "kin" in d or "love" in d:
                options.append((0.5, {"kind": "guard the family", "actor": f"p{m['id']}", "target": "none", "place": "the market", "why": d}))
    options.append((0.5, {"kind": "investigate", "actor": f"p{actor(False)['id']}", "target": "none", "place": "the market",
                          "why": "to learn what the city says"}))
    picked, used_actor = [], set()
    n = R["storyteller"]["proposals_per_house"]
    for _ in range(n):
        if not options:
            break
        w, p = r.choices(options, weights=[o[0] for o in options])[0]
        options = [o for o in options if o[1] is not p and o[1]["kind"] != p["kind"]]
        if p["actor"] in used_actor:
            continue
        used_actor.add(p["actor"])
        picked.append(p)
    return picked
