"""The storyteller, v1.2: acts in free prose, and (since the 10-year review) their effects in the same reply.

The model is asked what this house's people attempt this season, as plain sentences: who does what, to whom, where and
how. Anything a person of Corva could plausibly attempt; no menu. In the same constrained reply it says what each act
would change if it worked (effect primitives, world/v12/effects.py), which the engine validates, caps and rolls. The
prose is kept as the event's description, with two repairs only: an id that slipped in ("p23 Quintus Severin")
becomes the person's name, and sentences that narrate an outcome ("He is met with resistance") are cut, because the
engine decides outcomes.

What it sees (the 10-year review asked for stakes): the house, its people and their drives, relevant history by
retrieval, factions, its own recent acts in its own words and what came of them; and its stakes: stores and debts,
clients and their loyalty, who of the house is free to marry, its open quarrels (by the hostility of what was done),
its recent losses, and what each rival house holds. An act that only asks questions is allowed once a house a year.
"""

from __future__ import annotations

import json
import re
from collections import Counter

from world import tick as T
from world.db import one, rows
from world.v12.effects import RESOURCES, TYPES

SYSTEM = (
    "You are the storyteller of Corva, an old island city of ten noble houses, in an age of oars and sails, oil lamps, bronze "
    "and stone. You do not decide what happens: you say what ONE house's people attempt this season, and the world decides "
    "whether it works. First answer the strategy question about the Flight (Livia Corvane and Soren of the Harbor vanished "
    "at the autumn festival). Then write up to {n} acts, each one or two plain sentences in the present tense: who does what, "
    "to whom, where and how. Write people's NAMES, never their ids. Say only what they ATTEMPT, never how it turns out (the "
    "world decides that). Anything a person of Corva could plausibly attempt, and it should change something: goods or food "
    "given, traded, demanded or taken; a marriage offered; a promise or a pact made; a building raised; someone confronted, "
    "shamed, hurt or helped; people moving. Corva is not gentle: old grudges are settled by force as often as by words, and once a "
    "quarrel is past words, raids on storehouses, beatings, ambushes on the hill roads, burned barns and (deep in a feud) killings "
    "are what houses do; the world caps them, you need not. Asking questions is allowed at most once a year for a house. Each person acts at "
    "most once a season; the house may also act together (its id, like \"h3\") or through its clients (\"c3\"). Nobody acts "
    "against their own house. Never say what anything means (no omens, signs, fate or the will of the gods). Use the true "
    "family ties given. Do not repeat what your house did lately: change course, give up, find new ways, make peace, or go "
    "further.\n"
    "For each act also give what it would change IF it worked, in effects, with ids: transfer (resource from subject house to "
    "object house; in a theft the robbed house is subject), move (subject person goes to a place), relation (how the OTHER "
    "house comes to feel about yours: -0.5 to 0.5), bond (text betrothal, alliance, truce, friendship or rivalry), claim "
    "(something said about the object house), object, harm (object person; text injury or death), place (text what is built, "
    "or 'damaged'), promise (text what, amount in seasons), standing (your house with its clients), evidence (view of the "
    "Flight), learn (only for acts that just ask questions), search (place: where your people look for Livia and Soren; it "
    "costs food, more off the island). Prefer concrete consequences; 1 to 3 effects.\n"
    "\"why\" is the goal (\"settle the old score with House Valerius\"); \"act\" is a deed toward it, never the goal again. "
    "Example, for House Theren (h3), actor p7: {{\"actor\":\"p7\",\"why\":\"settle the old score with House Valerius\","
    "\"act\":\"Corin Theren's men drive the Valerius mules off the hill road at Melissa and keep the olive oil they carry.\","
    "\"target\":\"h2\",\"difficulty\":\"moderate\",\"effects\":[{{\"type\":\"transfer\",\"subject\":\"h2\",\"object\":\"h3\","
    "\"amount\":4,\"resource\":\"goods\"}},{{\"type\":\"relation\",\"subject\":\"h2\",\"object\":\"h3\",\"amount\":-0.4}}]}}")


def schema(actor_ids, ids, places, views, n):
    eff = {"type": "object", "properties": {
        "type": {"type": "string", "enum": TYPES},
        "subject": {"type": "string", "enum": ids + ["none"]},
        "object": {"type": "string", "enum": ids + ["none"]},
        "amount": {"type": "number"},
        "resource": {"type": "string", "enum": RESOURCES + ["none"]},
        "place": {"type": "string", "enum": places + ["none"]},
        "view": {"type": "string", "enum": views + ["none"]},
        "text": {"type": "string", "maxLength": 50}},
        "required": ["type", "subject", "object", "amount"]}
    return {"type": "object", "properties": {
        "strategy": {"type": "string", "maxLength": 150},
        "acts": {"type": "array", "minItems": 1, "maxItems": n, "items": {"type": "object", "properties": {
            "actor": {"type": "string", "enum": actor_ids},
            "why": {"type": "string", "maxLength": 100},          # the goal first, so it is not written as the act
            "act": {"type": "string", "minLength": 50, "maxLength": 220},
            "target": {"type": "string", "enum": ids + ["none"]},
            "difficulty": {"type": "string", "enum": ["easy", "moderate", "hard"]},
            "effects": {"type": "array", "minItems": 1, "maxItems": 3, "items": eff}},
            "required": ["actor", "why", "act", "target", "difficulty", "effects"]}}},
        "required": ["strategy", "acts"]}


# --- stakes -----------------------------------------------------------------------------------------------------
def stakes(con, R, h, year, season) -> list[str]:
    from world.v12 import ladder as L
    out = []
    debts_owed = one(con, "select coalesce(sum(amount), 0) a from debts where debtor = ? and settled_year is null", h["id"])["a"]
    debts_due = one(con, "select coalesce(sum(amount), 0) a from debts where creditor = ? and settled_year is null", h["id"])["a"]
    cl = one(con, "select count, loyalty from house_clients where house_id = ? order by id desc limit 1", h["id"]) or {"count": 0, "loyalty": 0}
    out.append(f"Your stakes: food {h['food']:.0f}, goods {h['goods']:.0f}, materials {h['materials']:.0f}; you owe {debts_owed:.0f} goods and are "
               f"owed {debts_due:.0f}; {cl['count']} clients, loyalty {cl['loyalty'] or 0:.2f}.")
    from world.v1.life import free_adults
    free = free_adults(con, R, year, h["id"])
    if free:
        out.append("Free to marry: " + ", ".join(f"{p['name']} ({year - p['born_year']})" for p in free[:5]) + ".")
    q = L.quarrel_lines(con, R, h, year, season)
    if q:
        out.append("Open quarrels, by what has been done: " + "; ".join(q) + ".")
    losses = rows(con, "select text from events where year >= ? and houses like ? and kind in ('death', 'hunger', 'act', 'blight', 'debt', "
                       "'betrothal_broken', 'promise_broken') and outcome != 'failure' order by id desc limit 12", year - 1, f"%{h['id']}%")
    lost = [e["text"] for e in losses if re.search(r"died|hungry|raid|carr(y|ied) off|took|burn|blight|has not paid|broke", e["text"], re.I)][:3]
    if lost:
        out.append("Recent losses: " + " ".join(lost))
    rivals = rows(con, "select h.id, h.name, h.food, h.goods, h.materials, (select count from house_clients c where c.house_id = h.id order by c.id desc limit 1) clients "
                       "from houses h where h.id != ? and coalesce(h.land_kind, '') != ''", h["id"])
    out.append("What the other houses hold: " + "; ".join(f"{x['name']} (h{x['id']}): food {x['food']:.0f}, goods {x['goods']:.0f}, "
                                                          f"materials {x['materials']:.0f}, {x['clients'] or 0} clients" for x in rivals) + ".")
    inq = inquiry_this_year(con, h["id"], year)
    out.append("Your house has already spent this year's inquiry." if inq else "Your house may make one inquiry this year (an act that only asks questions).")
    return out


def inquiry_this_year(con, house, year) -> bool:
    return any(json.loads(p["payload"]).get("inquiry") for p in rows(
        con, "select payload from storyteller_proposals where house_id = ? and year = ? and kind = 'act' and event_id is not null", house, year))


# --- the prose, repaired ------------------------------------------------------------------------------------------
OUTCOME = re.compile(r"\b(is met with|are met with|was met with|finds that|find that|succeeds?|fails?|failed|succeeded|impressed|agrees? to|"
                     r"refuses?|refused|turns? (him|her|them) away|as a result|in the end|eventually|but (he|she|they) (find|learn|discover)|"
                     r"to no avail|which (leads|led)|the (townsfolk|clients|house) (respond|agree|refuse))\b", re.I)


def repair(con, text: str) -> tuple[str, list[str]]:
    """ids -> names; sentences that narrate an outcome are cut (the first sentence is always kept)."""
    fixes = []

    def name(m):
        k, n = m.group(1), int(m.group(2))
        r = one(con, "select name from people where id = ?", n) if k == "p" else one(con, "select name from houses where id = ?", n)
        if not r:
            return m.group(0)
        fixes.append(m.group(0))
        return r["name"] if k == "p" else (f"House {r['name']}" if k == "h" else f"the clients of House {r['name']}")
    t = re.sub(r"\b([phc])(\d{1,4})\b", name, text)
    for full in set(re.findall(r"\b([A-Z][a-z]+(?: [A-Z][a-z]+)+) \1\b", t)):   # "Quintus Severin Quintus Severin"
        t = t.replace(f"{full} {full}", full)
    t = re.sub(r"House House ", "House ", t)
    parts = re.split(r"(?<=[.!?])\s+", t.strip())
    keep = [parts[0]] + [s for s in parts[1:] if not OUTCOME.search(s)]
    if len(keep) < len(parts):
        fixes.append(f"cut {len(parts) - len(keep)} sentence(s) narrating an outcome")
    t = " ".join(keep).strip()
    if t and t[0].islower():
        t = t[0].upper() + t[1:]
    return t, fixes


# --- the calls ----------------------------------------------------------------------------------------------------
def context(con, R, h, year, season, drives_now, mem):
    from world.v1 import factions as FA
    from world.v1 import memory as M
    from world.v1.beliefs import views
    S = R["storyteller"]
    dr = " ".join(t for pid, ts in drives_now.items() for t in ts
                  if one(con, "select 1 from house_members where person_id = ? and house_id = ? and left_year is null", pid, h["id"]))
    recent, relevant = M.history_lines(con, mem, h, dr, year, season)
    ctx, actor_ids, target_ids, places = T.house_context(con, R, h, year, season, drives_now, Counter(), recent, S["legends_in_context"])
    extra = []
    if relevant:
        extra.append("What Corva remembers that bears on this (any year): " + " ".join(relevant))
    lately = rows(con, "select status, wording, reason, rule_broken from storyteller_proposals where house_id = ? and kind = 'act' order by id desc limit 6", h["id"])
    if lately:
        extra.append("What your house attempted lately, and what came of it: " + " | ".join(
            f"{(x['wording'] or '')[:120]} ({x['status']}{': ' + x['rule_broken'] if x['rule_broken'] else ''})" for x in lately[::-1]))
    extra += stakes(con, R, h, year, season)
    from world.v12 import ladder as L
    extra += L.guide(con, R, h, year, season)      # what the world would refuse now, and what would get through
    fs = [f for f in FA.summary(con) if h["name"] in f["houses"]]
    if fs:
        extra.append("Factions your people belong to: " + "; ".join(f"{f['name']} (led by {f['leader']}; who say: {f['belief']})" for f in fs) + ".")
    lines = ctx.split("\n")
    # the strategy question, wider than the Flight: in the Dec 5 check every house asked only about the Flight, every
    # season, and half its acts were the same search or the same demand for answers, refused as repeats
    ask = (f"Strategy question: what is House {h['name']} after this season (the Flight, an old quarrel, its stores and debts, a "
           f"marriage, its clients, a rival's weakness), and why?")
    ctx = "\n".join(lines[:-1] + extra + [ask])
    ids = sorted(set(actor_ids + target_ids))
    return ctx, actor_ids, ids, places, list(views(R))


def ask(con, R, llm, clock, h, built, note="", n=None):
    S = R["storyteller"]
    n = n or S["proposals_per_house"]
    ctx, actor_ids, ids, places, views = built
    sch = schema(actor_ids, ids, places, views, n)
    system = SYSTEM.format(n=n)
    j, extra = None, ""
    for _ in range(1 + S["retries"]):
        clock.calls += 1
        j = llm.json(system, ctx + note + extra, sch, max_new_tokens=R["v12"]["max_new_tokens"], compact=True)
        acts = (j or {}).get("acts") if isinstance(j, dict) else None
        if isinstance(acts, list) and acts and all(isinstance(a, dict) and a.get("actor") in actor_ids and a.get("act") for a in acts):
            break
        extra = "\n(Your last reply could not be used. Use only the listed ids, in the JSON asked for.)"
    acts = (j or {}).get("acts") if isinstance(j, dict) else None
    strategy = str((j or {}).get("strategy") or "") if isinstance(j, dict) else ""
    out = []
    if not isinstance(acts, list) or not acts:
        return [{"house": h, "raw": getattr(llm, "last_raw", ""), "act": None, "strategy": strategy, "source": "storyteller"}]
    for a in acts[:n]:
        if isinstance(a, dict) and a.get("act"):
            prose, fixes = repair(con, str(a["act"]).strip())
            out.append({"house": h, "strategy": strategy, "source": "storyteller", "ids": built[1:4],
                        "act": {"actor": a.get("actor"), "prose": prose, "raw": a["act"], "repairs": fixes, "why": str(a.get("why") or "")},
                        "extracted": {"target": a.get("target"), "difficulty": a.get("difficulty"), "effects": a.get("effects") or []}})
    return out


def propose(con, R, llm, clock, houses, year, season, drives_now, mem) -> list[dict]:
    out = []
    for h in houses:
        built = context(con, R, h, year, season, drives_now, mem)
        for it in ask(con, R, llm, clock, h, built):
            it["built"] = built
            out.append(it)
    return out


def ask_again(con, R, llm, clock, h, built, refused: list[tuple[str, str]], year=None, season=None, round_=1) -> list[dict]:
    """Another try in the same season for a house whose acts were refused, told why and told again what would get
    through (the guide, recomputed: the acts that did happen this season count now). As many acts as were refused."""
    from world.v12 import ladder as L
    guide = L.guide(con, R, h, year, season) if year is not None else []
    note = ("\n\nThe world refused what you proposed: " + " | ".join(f"\"{p[:100]}\": {why}" for p, why in refused)
            + ". " + (" ".join(guide) + " " if guide else "")
            + f"Propose {len(refused)} different act{'s' if len(refused) > 1 else ''} now: a new deed, a new target, or a step further or back.")
    out = ask(con, R, llm, clock, h, built, note, n=min(len(refused), R["storyteller"]["proposals_per_house"]))
    for it in out:
        it["second_try"] = True
        it["try"] = round_ + 1
    return out
