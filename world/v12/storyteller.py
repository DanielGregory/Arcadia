"""The storyteller, v1.2: acts in free prose. No categories, no menu of actions.

The model is asked what this house's people attempt this season, as plain sentences: who does what, to whom, where and
how. Anything a person of Corva could plausibly attempt. The words are kept verbatim as the event's description (if
the world lets it happen); the engine never needs to know what kind of act it is, only what it would change
(world/v12/extract.py, world/v12/effects.py).

It sees what v1's storyteller saw (the house, its people and their drives, relevant history by retrieval, factions)
plus its own recent acts in its own words and what came of them, and where each of its quarrels stands, measured by
the hostility of what was done, never by names of acts.
"""

from __future__ import annotations

import json
from collections import Counter

from world import tick as T
from world.db import one, rows

SYSTEM = (
    "You are the storyteller of Corva, an old island city of ten noble houses, in an age of oars and sails, oil lamps, bronze "
    "and stone. You do not decide what happens: you say what ONE house's people attempt this season, and the world decides "
    "whether it works. First answer the strategy question about the Flight (Livia Corvane and Soren of the Harbor vanished "
    "at the autumn festival). Then write up to {n} acts. Each act is one or two plain sentences: who does what, to whom, "
    "where, and how. Anything a person of Corva could plausibly attempt. Each person acts at most once a season; the house "
    "may also act together (its id, like \"h3\") or through its clients (\"c3\"). Nobody acts against themselves or their "
    "own house. Say only what people DO, never what anything means (no omens, signs, fate or the will of the gods). Use "
    "the true family ties given. Do not simply repeat what your house did lately: people change course, give up, find "
    "new ways, make peace, or go further.")


def schema(actor_ids, n):
    return {"type": "object", "properties": {
        "strategy": {"type": "string", "maxLength": 150},
        "acts": {"type": "array", "minItems": 1, "maxItems": n, "items": {"type": "object", "properties": {
            "actor": {"type": "string", "enum": actor_ids},
            "act": {"type": "string", "maxLength": 220},
            "why": {"type": "string", "maxLength": 100}},
            "required": ["actor", "act", "why"]}}},
        "required": ["strategy", "acts"]}


def propose(con, R, llm, clock, houses, year, season, drives_now, mem) -> list[dict]:
    from world.v1 import factions as FA
    from world.v1 import memory as M
    from world.v12 import ladder as L
    S = R["storyteller"]
    system = SYSTEM.format(n=S["proposals_per_house"])
    out = []
    for h in houses:
        dr = " ".join(t for pid, ts in drives_now.items() for t in ts
                      if one(con, "select 1 from house_members where person_id = ? and house_id = ? and left_year is null", pid, h["id"]))
        recent, relevant = M.history_lines(con, mem, h, dr, year, season)
        ctx, actor_ids, target_ids, places = T.house_context(con, R, h, year, season, drives_now, Counter(), recent, S["legends_in_context"])
        extra = []
        if relevant:
            extra.append("What Corva remembers that bears on this (any year): " + " ".join(relevant))
        lately = rows(con, "select status, wording, payload from storyteller_proposals where house_id = ? and kind = 'act' order by id desc limit 6", h["id"])
        if lately:
            extra.append("What your house attempted lately, and what came of it: " + " | ".join(
                f"{json.loads(x['payload']).get('prose', '')[:140]} ({x['status']})" for x in lately[::-1]))
        q = L.quarrel_lines(con, R, h, year, season)
        if q:
            extra.append("Your quarrels, by what has been done: " + "; ".join(q) + ".")
        fs = [f for f in FA.summary(con) if h["name"] in f["houses"]]
        if fs:
            extra.append("Factions your people belong to: " + "; ".join(f"{f['name']} (led by {f['leader']}; who say: {f['belief']})" for f in fs) + ".")
        lines = ctx.split("\n")
        ctx = "\n".join(lines[:-1] + extra + lines[-1:])
        sch = schema(actor_ids, S["proposals_per_house"])
        j, note = None, ""
        for _ in range(1 + S["retries"]):
            clock.calls += 1
            j = llm.json(system, ctx + note, sch, max_new_tokens=S["max_new_tokens"])
            acts = (j or {}).get("acts") if isinstance(j, dict) else None
            if isinstance(acts, list) and acts and all(isinstance(a, dict) and a.get("actor") in actor_ids and a.get("act") for a in acts):
                break
            note = "\n(Your last reply could not be used. Use only the listed ids, in the JSON asked for.)"
        acts = (j or {}).get("acts") if isinstance(j, dict) else None
        strategy = str((j or {}).get("strategy") or "") if isinstance(j, dict) else ""
        if not isinstance(acts, list) or not acts:
            out.append({"house": h, "raw": getattr(llm, "last_raw", ""), "act": None, "strategy": strategy, "source": "storyteller",
                        "ids": (actor_ids, target_ids, places)})
            continue
        for a in acts[: S["proposals_per_house"]]:
            if isinstance(a, dict) and a.get("act"):
                out.append({"house": h, "act": {"actor": a.get("actor"), "prose": str(a["act"]).strip(), "why": str(a.get("why") or "")},
                            "strategy": strategy, "source": "storyteller", "ids": (actor_ids, target_ids, places)})
    return out
