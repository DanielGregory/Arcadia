"""The repeat cap and the escalation ladder, v1.2: on what acts DO, not what they are called.

Repeat cap: every act is embedded (all-MiniLM-L6-v2). An act too like (cosine >= `similar`) the house's acts aimed at
the same target in the last `window` seasons, already `cap` times, is refused: the house has to do something else.

Ladder: a quarrel's level between two houses is the net hostility of what each has done to the other in the window
(the sum of their acts' effects' hostility, world/v12/effects.py; friendly acts count against it, the other side's
acts at half). Rungs: 0 words (below `rungs[0]`), 1 pressure, 2 force, 3 blood. Once a quarrel is past words, a
hostile act that is no harsher than what this house has already done to that house is refused ("the quarrel must
move"): it must go further (harsher effects) or come down (an act whose effects are friendly). Killing is possible only
at the top rung (effects.py caps harm below it). A hostile act against a house under truce or alliance is mostly
refused; if it goes ahead, the pact is broken.
"""

from __future__ import annotations

import json

import numpy as np

from world.db import one, rows

SEASONS = ["spring", "summer", "autumn", "winter"]
RUNG_NAMES = ["words", "pressure", "force", "blood"]


def tick_of(y, s):
    return y * 4 + SEASONS.index(s)


def past_acts(con, house, year, season, window):
    now = tick_of(year, season)
    out = []
    for p in rows(con, "select id, year, season, payload, event_id, status from storyteller_proposals where house_id = ? and kind = 'act' and year >= ?",
                  house, year - window // 4 - 1):
        if now - tick_of(p["year"], p["season"]) <= window:
            pl = json.loads(p["payload"])
            out.append({"id": p["id"], "target": pl.get("target_house"), "hostility": pl.get("hostility", 0.0), "event": p["event_id"],
                        "status": p["status"], "prose": pl.get("prose", "")})
    return out


def level(con, a, b, year, season, window) -> float:
    mine = [x["hostility"] for x in past_acts(con, a, year, season, window) if x["target"] == b and x["event"]]
    theirs = [x["hostility"] for x in past_acts(con, b, year, season, window) if x["target"] == a and x["event"]]
    return max(0.0, sum(mine) + 0.5 * sum(theirs))


def rung(R, lv) -> int:
    t = R["v12"]["rungs"]
    return sum(lv >= x for x in t)


def vec(con, pid):
    r = one(con, "select vec from embeddings where kind = 'act' and ref_id = ?", str(pid))
    return np.frombuffer(r["vec"], dtype=np.float32) if r else None


def similar_count(con, R, house, target, v, year, season) -> tuple[int, str]:
    E = R["v12"]
    n, example = 0, ""
    for x in past_acts(con, house, year, season, E["window"]):
        if x["target"] != target or x["status"] == "rejected":
            continue
        w = vec(con, x["id"])
        if w is not None and float(v @ w) >= E["similar"]:
            n += 1
            example = x["prose"][:80]
    return n, example


def check(con, R, h, target, hostility, v, year, season, r) -> tuple[str | None, str | None, int]:
    """(refusal reason, rule, rung) for an act of house h at target house (or None) with this net hostility."""
    E = R["v12"]
    n, ex = similar_count(con, R, h["id"], target, v, year, season)
    if n >= E["cap"]:
        return f"House {h['name']} has done much the same {n} times lately (\"{ex}\")", "similar act repeated", 0
    if target is None or target == h["id"]:
        return None, None, 0
    lv = level(con, h["id"], target, year, season, E["window"])
    rg = rung(R, lv)
    if hostility > 0:
        pact = one(con, "select * from pacts where kind in ('truce', 'alliance') and broken_event is null and until_tick >= ? and "
                        "((house_a = ? and house_b = ?) or (house_a = ? and house_b = ?))", tick_of(year, season), h["id"], target, target, h["id"])
        if pact and r.random() < E["pact_holds"]:
            return f"House {h['name']} is bound by a {pact['kind']} with that house", f"{pact['kind']} in force", rg
        if rg >= 1:
            harshest = max((x["hostility"] for x in past_acts(con, h["id"], year, season, E["window"]) if x["target"] == target and x["event"]), default=0.0)
            if hostility <= harshest + E["escalate_margin"]:
                return (f"the quarrel with that house stands at {RUNG_NAMES[min(rg, 3)]}: more of the same is not enough; it must go further "
                        f"or come down", "the quarrel must move", rg)
    return None, None, rg


def quarrel_lines(con, R, h, year, season) -> list[str]:
    E = R["v12"]
    out = []
    for o in rows(con, "select id, name from houses where id != ? and coalesce(land_kind, '') != ''", h["id"]):
        lv = level(con, h["id"], o["id"], year, season, E["window"])
        lv2 = level(con, o["id"], h["id"], year, season, E["window"])
        if lv > 0.3 or lv2 > 0.3:
            out.append(f"with House {o['name']}: at {RUNG_NAMES[min(rung(R, max(lv, lv2)), 3)]} (what you did {lv:.1f}, what they did {lv2:.1f})")
    return out


# --- what the world will refuse, told up front (act follow-through) --------------------------------------------------
# In the Dec 5 7B check about half the storyteller's acts never happened: refused before the roll for repeating an act
# (51), a second inquiry in a year (26), or a quarrel that did not move (21). The storyteller was told the rules only in
# general and found out the bar after the fact. Now it is told, before it writes, which of its acts the world will
# refuse again, how far each quarrel stands and what would count as going further, and who of the other house it could
# reach. Typical net hostility of each harsher kind of act (effects.py's weights, with the cold relation that comes with
# it); a kind is offered only if it would clear the bar.
HARSHER = [
    ("an open accusation or public shaming (a claim against them)", 1.0),
    ("taking their goods or food by force (a transfer from them to you)", 1.1),
    ("wrecking or burning something of theirs (a place, damaged)", 1.4),
    ("beating or wounding one of their people (harm, injury)", 1.6),
    ("a raid that takes their stores and wounds a guard (transfer and harm)", 2.3),
    ("killing one of their people (harm, death)", 2.9),
]


def _clusters(con, R, acts):
    """Acts grouped by similarity (the repeat cap's own test), largest first."""
    E = R["v12"]
    groups = []
    for x in acts:
        v = vec(con, x["id"])
        if v is None:
            continue
        for g in groups:
            if float(v @ g["v"]) >= E["similar"]:
                g["n"] += 1
                break
        else:
            groups.append({"v": v, "n": 1, "prose": x["prose"]})
    return sorted(groups, key=lambda g: -g["n"])


def guide(con, R, h, year, season) -> list[str]:
    """Lines for the storyteller's context: what the world would refuse this season, and what would get through."""
    E = R["v12"]
    out = []
    names = {o["id"]: o["name"] for o in rows(con, "select id, name from houses")}
    done = [x for x in past_acts(con, h["id"], year, season, E["window"]) if x["event"]]
    by_target = {}
    for x in done:
        by_target.setdefault(x["target"], []).append(x)
    capped = []
    for t, xs in by_target.items():
        for g in _clusters(con, R, xs):
            if g["n"] >= E["cap"]:
                at = f"at House {names.get(t, '?')}" if t else "with no house as its target"
                capped.append(f"\"{g['prose'][:90]}\" ({g['n']} times, {at})")
    if capped:
        out.append("Done enough lately, and the world refuses it again (do something else, or the same to someone else): "
                   + "; ".join(capped[:4]) + ".")
    kill = E["kill_rung"]
    for o in rows(con, "select id, name from houses where id != ? and coalesce(land_kind, '') != '' order by id", h["id"]):
        rg = rung(R, level(con, h["id"], o["id"], year, season, E["window"]))
        pact = one(con, "select kind from pacts where kind in ('truce', 'alliance') and broken_event is null and until_tick >= ? and "
                        "((house_a = ? and house_b = ?) or (house_a = ? and house_b = ?))", tick_of(year, season), h["id"], o["id"], o["id"], h["id"])
        if pact:
            out.append(f"You are under a {pact['kind']} with House {o['name']}: a hostile act against them is usually refused, and one "
                       f"that goes ahead breaks the {pact['kind']}.")
            continue
        if rg < 1:
            continue
        harshest = max((x["hostility"] for x in done if x["target"] == o["id"]), default=0.0)
        need = harshest + E["escalate_margin"]
        ok = [k for k, w in HARSHER if w > need and (rg >= kill or "killing" not in k)]
        if not ok:
            ok = [HARSHER[-2][0]] + ([HARSHER[-1][0]] if rg >= kill else [])
        who = rows(con, "select p.id, p.name from people p join house_members m on m.person_id = p.id and m.left_year is null "
                        "where m.house_id = ? and p.tier = 'principal' and p.alive = 1 and p.absent = 0 order by p.id limit 4", o["id"])
        out.append(f"Your quarrel with House {o['name']} (h{o['id']}) stands at {RUNG_NAMES[min(rg, 3)]}: more of the same is refused. To go "
                   f"further: " + "; or ".join(ok[:3]) + ". Or come down: a gift, a truce, a marriage offer."
                   + (" Their people within reach: " + ", ".join(f"p{p['id']} {p['name']}" for p in who) + "." if who else ""))
    return out
