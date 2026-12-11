"""The escalation ladder and the repeat cap (engine v1, PROPOSED, config/rules_v1.yaml escalation).

The audit found House Solenne threatening House Corvane 31 times in 12 years. Now a quarrel has to go somewhere.

Before validation, every proposal is checked against the last few seasons between the two houses:
  * the same act by the same actor against the same target is allowed `cap` times in the window; past that it cannot
    simply be repeated: the engine moves it up or down the ladder (or, for a search of the same place, refuses it);
  * hostile acts against a house that has been the target of this house's hostility before climb the ladder or come
    down from it. Up: words and threats -> sanctions (no trade) -> a lawsuit before House Severin's judges -> a raid
    -> a duel of champions. Down: mediation by a third house, a truce, an offer of marriage, a gift. Which way depends
    on the actor (pride and temper against caution and warmth), how the house feels, what it can afford, how long the
    quarrel has gone on, and whether the house is hungry;
  * a hostile act against a house under truce is mostly refused ("the truce holds"); if it goes ahead, the truce is
    broken, and the city thinks less of the house that broke it.
The engine records the change in the proposal (payload "ladder"); the storyteller's own words are kept beside it.
"""

from __future__ import annotations

import json

from world.db import insert, one, rows

LADDER = ["threaten", "sanction", "lawsuit", "raid", "duel"]          # rung 0 is any word-level hostility
WORD_LEVEL = {"threaten", "accuse", "demand", "rumor", "insult"}
RUNG = {k: 0 for k in WORD_LEVEL} | {"sanction": 1, "lawsuit": 2, "raid": 3, "duel": 4}
DOWN = ["mediation", "truce", "marriage", "gift"]
HOSTILE_V1 = WORD_LEVEL | {"sanction", "lawsuit", "raid", "duel"}
# the engine's own names for the rungs (each sorts back into its family by the rules' keywords, so none may contain
# another family's keyword: "trade", "seek", "ask", "judg"...)
NAMES = {"sanction": "close the market to", "lawsuit": "bring a lawsuit against", "raid": "raid the stores of",
         "duel": "challenge to a duel of champions", "mediation": "call for a mediator between us and", "truce": "offer a truce to",
         "marriage": "propose a marriage to", "gift": "send a peace gift to"}


def tick_of(year, season):
    return year * 4 + ["spring", "summer", "autumn", "winter"].index(season)


def history(con, a, b, year, season, window) -> list[dict]:
    """Hostile events from house a against house b in the last `window` seasons."""
    now = tick_of(year, season)
    out = []
    for e in rows(con, "select * from events where year >= ? and kind in (%s)" % ",".join("?" * len(HOSTILE_V1)),
                  year - window // 4 - 1, *sorted(HOSTILE_V1)):
        hs = json.loads(e["houses"])
        if len(hs) >= 2 and hs[0] == a and hs[1] == b and now - tick_of(e["year"], e["season"]) <= window:
            out.append(e)
    return out


def same_act(con, house, actor_ref, family, target_ref, place, year, season, window) -> int:
    """How often this house's same actor did the same thing to the same target (or place) recently."""
    now = tick_of(year, season)
    n = 0
    for p in rows(con, "select payload, year, season, wording from storyteller_proposals where house_id = ? and year >= ? and event_id is not null",
                  house, year - window // 4 - 1):
        if now - tick_of(p["year"], p["season"]) > window:
            continue
        pl = json.loads(p["payload"])
        if pl.get("family") == family and pl.get("actor") == actor_ref and (pl.get("target") or "none") == (target_ref or "none") \
                and (family != "search" or pl.get("place") == place):
            n += 1
    return n


def truce_between(con, a, b, year, season):
    return one(con, "select * from pacts where kind = 'truce' and broken_event is null and until_tick >= ? and ((house_a = ? and house_b = ?) "
                    "or (house_a = ? and house_b = ?))", tick_of(year, season), a, b, b, a)


def target_house(con, ref):
    ref = str(ref or "")
    if ref.startswith("h") and ref[1:].isdigit():
        return int(ref[1:])
    if ref.startswith("p") and ref[1:].isdigit():
        m = one(con, "select house_id from house_members where person_id = ? and left_year is null", int(ref[1:]))
        return m["house_id"] if m else None
    return None


def actor_traits(con, h, ref):
    ref = str(ref or "")
    if ref.startswith("p") and ref[1:].isdigit():
        p = one(con, "select * from people where id = ?", int(ref[1:]))
        if p:
            return p
    return one(con, "select avg(pride) pride, avg(caution) caution, avg(warmth) warmth from people p join house_members m on "
                    "m.person_id = p.id where m.house_id = ? and p.alive = 1", h["id"]) or {"pride": 0.5, "caution": 0.5, "warmth": 0.5}


def apply(con, R, items, year, season, r) -> tuple[list, list]:
    """Rewrites repeated and escalating proposals; returns (items to validate, refused items with their reason)."""
    from world.tick import family_of
    from world.v1.beliefs import house_feeling
    E = R["escalation"]
    keep, refused = [], []
    seen = {}
    for it in items:
        p = it.get("proposal")
        if not p:
            keep.append(it)
            continue
        h = it["house"]
        fam = family_of(R, str(p.get("kind") or ""))
        b = target_house(con, p.get("target"))
        n_same = same_act(con, h["id"], p.get("actor"), fam, p.get("target"), p.get("place"), year, season, E["window"])
        key = (h["id"], p.get("actor"), fam, p.get("target"), p.get("place") if fam == "search" else None)
        n_same += seen.get(key, 0)
        seen[key] = seen.get(key, 0) + 1
        if fam not in HOSTILE_V1 or b is None or b == h["id"]:
            # every act is capped, whoever of the house carries it out: the same act at the same target (or place)
            tries, fails = attempts(con, h["id"], fam, b, p.get("place"), year, season, E["window"])
            k2 = ("course", h["id"], fam, b, p.get("place") if b is None else None)
            tries += seen.get(k2, 0)
            seen[k2] = seen.get(k2, 0) + 1
            if b is not None and b != h["id"] and fam in OVERTURES and tries >= E["cap"] and fails >= 1:
                out = change_course(con, R, it, fam, b, tries, fails, year, season, r)
                (keep if out[0] == "keep" else refused).append(out[1])
            elif tries >= E["cap_routine"] and fam not in ("withdraw",):
                refused.append((it, f"House {h['name']} already did this ({fam}) {tries} times in {E['window']} seasons", "repeat cap"))
            else:
                keep.append(it)
            continue
        truce = truce_between(con, h["id"], b, year, season)
        if truce:
            if r.random() < E["truce_holds"]:
                refused.append((it, f"House {h['name']} is under a truce with that house", "truce in force"))
                continue
            p["breaks_truce"] = truce["id"]
        past = history(con, h["id"], b, year, season, E["window"])
        top = max((RUNG.get(e["kind"], 0) for e in past), default=-1)
        if n_same < E["cap"] and (len(past) < E["ladder_after"] or RUNG.get(fam, 0) > top):
            keep.append(it)                              # a new move, or a step up the house chose itself
            continue
        a = actor_traits(con, h, p.get("actor"))
        feel = house_feeling(con, h["id"], b)
        hungry = (h["food"] or 0) < 3
        up = (a["pride"] or 0.5) + (1 - (a["caution"] or 0.5)) + max(0.0, -feel) + 0.05 * len(past) * (top < 2)
        down = (a["warmth"] or 0.5) + (a["caution"] or 0.5) + E["weariness"] * len(past) + (0.4 if hungry else 0.0)
        go_up = top < len(LADDER) - 1 and r.random() < up / (up + down)
        if go_up:
            new = LADDER[min(len(LADDER) - 1, max(top, RUNG.get(fam, 0)) + 1)]
            if new == "lawsuit" and not one(con, "select 1 from houses where name = 'Severin' and coalesce(land_kind, '') != ''"):
                new = "raid"
        else:
            opts = [d for d in DOWN if d != "marriage" or _couple_possible(con, R, year, h["id"], b)]
            new = r.choices(opts, weights=[E["down_weights"][d] for d in opts])[0]
        p["ladder"] = {"from": fam, "to": new, "times": n_same + 1, "rung_before": top, "hostile_acts": len(past)}
        p["kind_as_proposed"] = p.get("kind")
        p["kind"] = NAMES[new]
        keep.append(it)
    return keep, refused


OVERTURES = {"alliance", "marriage", "gift", "petition", "bribe", "trade", "mediation", "truce", "feast", "other", "investigate", "confess"}


def attempts(con, house, family, target_house_id, place, year, season, window) -> tuple[int, int]:
    """(tries, failures): this house's proposals of this family at this target house (or, with no target, at this place)
    in the last `window` seasons, by anyone of the house, whatever came of them."""
    now = tick_of(year, season)
    tries = fails = 0
    for p in rows(con, "select payload, year, season, status from storyteller_proposals where house_id = ? and year >= ?",
                  house, year - window // 4 - 1):
        if now - tick_of(p["year"], p["season"]) > window:
            continue
        pl = json.loads(p["payload"])
        if pl.get("family") != family:
            continue
        t = target_house(con, pl.get("target"))
        if target_house_id is not None:
            if t != target_house_id:
                continue
        elif t is not None or (pl.get("place") or "none") != (place or "none"):
            continue
        tries += 1
        fails += p["status"] in ("failed", "rejected")
    return tries, fails


COURSE_NAMES = {"marriage": "propose a marriage to", "gift": "send a peace gift to", "pressure": "make demands of"}


def change_course(con, R, it, fam, b, tries, fails, year, season, r):
    """An overture that keeps failing changes course: a marriage offer or a gift, pressure (into the ladder), giving up,
    or resentment. Which one comes from the actor's nature."""
    h, p = it["house"], it["proposal"]
    a = actor_traits(con, h, p.get("actor"))
    t = json.loads(a["traits"]) if a.get("traits") else {}
    grudges = "holds grudges" in t.get("quirks", [])
    w = {"marriage": (a["warmth"] or 0.5) * (fam != "marriage" and _couple_possible(con, R, year, h["id"], b)),
         "gift": (a["warmth"] or 0.5) * 0.8 * (fam != "gift" and (h["goods"] or 0) >= 2),
         "pressure": (a["pride"] or 0.5) * 0.9,
         "give up": (a["caution"] or 0.5) * 0.9,
         "resentment": (a["pride"] or 0.5) * 0.5 + (0.8 if grudges else 0.0)}
    choice = r.choices(list(w), weights=[max(0.01, v) for v in w.values()])[0]
    p["course"] = {"from": fam, "to": choice, "tries": tries + 1, "failures": fails}
    other = one(con, "select name from houses where id = ?", b)["name"]
    if choice in COURSE_NAMES:
        p["kind_as_proposed"] = p.get("kind")
        p["kind"] = COURSE_NAMES[choice]
        if p.get("target") in (None, "none"):
            p["target"] = f"h{b}"
        return "keep", it
    if choice == "resentment":
        for m in rows(con, "select p.id from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id = ? "
                           "and p.alive = 1 and p.absent = 0 and ? - p.born_year >= 14", h["id"], year):
            insert(con, "beliefs", year=year, season=season, holder_id=m["id"], subject_type="house", subject_id=str(b),
                   interpretation=f"House {other} has spurned us again and again.", confidence=0.5, source_type="witnessed",
                   about_house=b, stance=-0.35)
        return "refuse", (it, f"after {tries} tries ({fam}), House {h['name']} turned to resentment against House {other}", "turned to resentment")
    return "refuse", (it, f"after {tries} tries ({fam}), House {h['name']} gave up on House {other}", "gave up")


def _couple_possible(con, R, year, a, b) -> bool:
    from world.v1.life import couple_for
    return couple_for(con, R, year, a, b) is not None


def record_refused(con, refused, year, season, tick) -> list[dict]:
    out = []
    for it, reason, rule in refused:
        h, p = it["house"], it["proposal"]
        payload = dict(p)
        payload["strategy"] = it.get("strategy", "")
        payload["source"] = it.get("source", "storyteller")
        from world.tick import family_of, load_rules
        payload["family"] = family_of(load_rules(), str(p.get("kind") or ""))
        insert(con, "storyteller_proposals", year=year, season=season, tick=tick, house_id=h["id"], kind=str(p.get("kind") or "?"),
               payload=payload, wording=json.dumps(p, ensure_ascii=False), status="rejected", reason=reason, rule_broken=rule)
        out.append({"house": h["name"], "proposal": p, "family": None, "status": "rejected", "reason": reason, "rule": rule,
                    "event": None, "strategy": it.get("strategy", "")})
    return out


# --- what the new rungs do (called after v0's effects) -----------------------------------------------------------
def members(con, hid, year, adult=14):
    return rows(con, "select p.* from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id = ? "
                     "and p.alive = 1 and p.absent = 0 and ? - p.born_year >= ?", hid, year, adult)


def believe(con, holders, year, season, ev, text, about, stance, conf=0.55):
    for m in holders:
        insert(con, "beliefs", year=year, season=season, holder_id=m["id"], subject_type="event", subject_id=str(ev),
               interpretation=text, confidence=conf, source_type="witnessed", about_house=about, stance=stance)


def effects(con, R, family, outcome, h, thouse, actor, tperson, ev, year, season, r, p=None) -> None:
    from world import tick as T
    from world.v1.life import die
    E = R["escalation"]
    if not thouse:
        return
    now = tick_of(year, season)
    w = {"success": 1.0, "partial": 0.6, "failure": 0.3}[outcome]
    A, B = members(con, h["id"], year), members(con, thouse["id"], year)
    tb = one(con, "select * from houses where id = ?", thouse["id"])
    facts = json.loads(one(con, "select facts from events where id = ?", ev)["facts"])
    if p and p.get("ladder"):
        facts["ladder"] = p["ladder"]
    if p and p.get("breaks_truce"):
        con.execute("update pacts set broken_event = ? where id = ?", (ev, p["breaks_truce"]))
        T.add_loyalty(con, h["id"], -0.06)
        others = rows(con, "select p.id from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id "
                           "not in (?, ?) and p.alive = 1 and p.absent = 0 and ? - p.born_year >= 16", h["id"], thouse["id"], year)
        believe(con, others[: E["outrage_reach"]], year, season, ev, f"House {h['name']} broke its truce.", h["id"], -0.3, 0.45)
        facts["broke_truce"] = True
    if family == "sanction" and outcome != "failure":
        insert(con, "pacts", kind="sanction", house_a=h["id"], house_b=thouse["id"], from_tick=now, until_tick=now + E["sanction_seasons"], event_id=ev)
    elif family == "lawsuit":
        judge = one(con, "select * from houses where name = 'Severin'")
        if judge and judge["id"] in (h["id"], thouse["id"]):
            judge = one(con, "select * from houses where name = 'Corvane'")       # the council judges the judges' own quarrels
        if judge and judge["id"] in (h["id"], thouse["id"]):
            judge = None
        from world.v1.beliefs import house_feeling
        debt = one(con, "select sum(amount) a from debts where debtor = ? and creditor = ? and settled_year is null", thouse["id"], h["id"])["a"] or 0
        lean = (house_feeling(con, judge["id"], h["id"]) - house_feeling(con, judge["id"], thouse["id"])) if judge else 0.0
        chance = 0.45 + (0.25 if debt > 0 else 0) + 0.2 * lean
        for_plaintiff = r.random() < chance
        fine = round(min(tb["goods"], E["lawsuit_fine"] + debt), 1)
        if for_plaintiff:
            con.execute("update houses set goods = goods - ? where id = ?", (fine, thouse["id"]))
            con.execute("update houses set goods = goods + ? where id = ?", (fine, h["id"]))
            con.execute("update debts set settled_year = ?, settled_season = ? where debtor = ? and creditor = ? and settled_year is null",
                        (year, season, thouse["id"], h["id"]))
            winner, loser = h, thouse
        else:
            con.execute("update houses set goods = max(0, goods - ?) where id = ?", (E["lawsuit_costs"], h["id"]))
            con.execute("update houses set goods = goods + ? where id = ?", (E["lawsuit_costs"], thouse["id"]))
            winner, loser = thouse, h
        if judge:
            con.execute("update houses set goods = goods + 1 where id = ?", (judge["id"],))
        facts.update({"judge": judge["name"] if judge else "the council", "ruled_for": "plaintiff" if for_plaintiff else "defendant",
                      "fine": fine if for_plaintiff else E["lawsuit_costs"]})
        text = (f"House {judge['name'] if judge else 'the council'}'s judges heard House {h['name']}'s suit against House "
                f"{thouse['name']} and ruled for House {winner['name']}.")
        con.execute("update events set text = ?, outcome = ? where id = ?", (text, "success" if for_plaintiff else "failure", ev))
        believe(con, members(con, loser["id"], year), year, season, ev, f"The judges favoured House {winner['name']}.", winner["id"], -0.4)
        if judge:
            believe(con, members(con, loser["id"], year), year, season, ev, f"House {judge['name']}'s judges were unjust to us.", judge["id"], -0.2, 0.4)
            believe(con, members(con, winner["id"], year), year, season, ev, f"House {judge['name']}'s judges gave us justice.", judge["id"], 0.25, 0.45)
    elif family == "raid" and outcome != "failure":
        food = round(min(tb["food"] * E["raid_food_share"], E["raid_food_max"]) * w, 1)
        goods = round(min(tb["goods"] * E["raid_goods_share"], E["raid_goods_max"]) * w, 1)
        con.execute("update houses set food = max(0, food - ?), goods = max(0, goods - ?) where id = ?", (food, goods, thouse["id"]))
        con.execute("update houses set food = food + ?, goods = goods + ? where id = ?", (food, goods, h["id"]))
        T.add_loyalty(con, thouse["id"], -0.05)
        facts.update({"taken": {"food": food, "goods": goods}})
        victims = [m for m in B if m["tier"] == "side" and 16 <= year - m["born_year"] <= 60]
        if victims and r.random() < E["raid_death"] * w:
            v = r.choice(victims)
            die(con, R, v, year, season, f"in the raid by House {h['name']}", r)
            facts["killed"] = v["id"]
        others = rows(con, "select p.id from people p join house_members m on m.person_id = p.id and m.left_year is null where m.house_id "
                           "not in (?, ?) and p.alive = 1 and p.absent = 0 and ? - p.born_year >= 16", h["id"], thouse["id"], year)
        believe(con, r.sample(others, min(len(others), E["outrage_reach"])), year, season, ev,
                f"House {h['name']} raids its neighbours like a pirate.", h["id"], -0.25, 0.4)
    elif family == "raid":
        attackers = [m for m in A if m["tier"] == "side" and 16 <= year - m["born_year"] <= 60]
        if attackers and r.random() < E["raid_death"] * 0.6:
            v = r.choice(attackers)
            die(con, R, v, year, season, f"in a failed raid on House {thouse['name']}", r)
            facts["killed"] = v["id"]
    elif family == "duel":
        champ_a = actor if actor.get("id") else (A[0] if A else None)
        champ_b = tperson or next((m for m in sorted(B, key=lambda m: m["born_year"], reverse=True) if 16 <= year - m["born_year"] <= 55), None)
        if champ_a and champ_b and champ_a.get("id"):
            loser = champ_b if outcome == "success" else champ_a if outcome == "failure" else None
            facts.update({"champions": [champ_a["id"], champ_b["id"]]})
            if loser and r.random() < E["duel_death"]:
                winner = champ_a if loser is champ_b else champ_b
                die(con, R, one(con, "select * from people where id = ?", loser["id"]), year, season,
                    f"in a duel with {winner['name']}", r)
                facts["killed"] = loser["id"]
            if r.random() < E["duel_truce"]:
                insert(con, "pacts", kind="truce", house_a=h["id"], house_b=thouse["id"], from_tick=now, until_tick=now + E["truce_seasons"] // 2,
                       event_id=ev)
                facts["honour_satisfied"] = True
    elif family in ("mediation", "truce") and outcome != "failure":
        k = 0.5 if outcome == "success" else 0.75
        for x, y in ((h["id"], thouse["id"]), (thouse["id"], h["id"])):
            con.execute("update beliefs set confidence = round(confidence * ?, 3) where about_house = ? and stance < 0 and holder_id in "
                        "(select person_id from house_members where house_id = ?)", (k, y, x))
            other = one(con, "select name from houses where id = ?", y)["name"]
            believe(con, members(con, x, year), year, season, ev, f"The quarrel with House {other} was laid down.", y,
                    E["peace_stance"] * w, 0.5)
        insert(con, "pacts", kind="truce", house_a=h["id"], house_b=thouse["id"], from_tick=now,
               until_tick=now + E["truce_seasons"], event_id=ev)
        if family == "mediation":
            m = mediator(con, h["id"], thouse["id"])
            if m:
                facts["mediator"] = m["name"]
                con.execute("update events set text = ? where id = ?", (
                    f"House {m['name']} mediated between House {h['name']} and House {thouse['name']}, "
                    + ("and the quarrel was laid down." if outcome == "success" else "and a truce was agreed, uneasily."), ev))
                believe(con, A + B, year, season, ev, f"House {m['name']} made the peace.", m["id"], 0.3, 0.45)
    con.execute("update events set facts = ? where id = ?", (json.dumps(facts), ev))


def mediator(con, a, b):
    from world.v1.beliefs import house_feeling
    best, score = None, -9
    for m in rows(con, "select * from houses where id not in (?, ?) and coalesce(land_kind, '') != ''", a, b):
        s = min(house_feeling(con, a, m["id"]), house_feeling(con, b, m["id"])) + (0.2 if m["name"] in ("Severin", "Aurelian") else 0)
        if s > score:
            best, score = m, s
    return best


def feud_lines(con, h, year, season, window=8) -> list[str]:
    """For the storyteller: each feud of this house and where it stands on the ladder."""
    out = []
    for o in rows(con, "select id, name from houses where id != ? and coalesce(land_kind, '') != ''", h["id"]):
        past = history(con, h["id"], o["id"], year, season, window)
        theirs = history(con, o["id"], h["id"], year, season, window)
        truce = truce_between(con, h["id"], o["id"], year, season)
        if not past and not theirs and not truce:
            continue
        top = max((RUNG.get(e["kind"], 0) for e in past + theirs), default=0)
        s = f"with House {o['name']}: {len(past)} hostile acts by you, {len(theirs)} by them, at '{LADDER[top]}'"
        if truce:
            s += ", under a truce"
        out.append(s)
    return out
