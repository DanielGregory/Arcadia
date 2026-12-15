"""One season of engine v1.2: v1's season (world/v1/season.py), with the storyteller and its validation replaced.

  propose    the storyteller writes acts in prose for every house (world/v12/storyteller.py)
  extract    the reading model translates each house's acts into effect primitives (world/v12/extract.py)
  validate   the hard rule (no meanings), out-of-world words, the actor (alive, present, of age, of the house, once a
             season), each effect against the world (world/v12/effects.py), the repeat cap by similarity and the
             ladder by hostility (world/v12/ladder.py)
  resolve    a roll (the extractor's difficulty, the actor's nature, their drives); the act's own words become the
             event, and its effects are applied at the outcome's scale
  label      afterward, for the audit only: each act's label from its words (world/v12/labels.py)
Culture's proposals and the policy fallback (a house whose reply was unusable) still go through v1's validation.
"""

from __future__ import annotations

import json
import random
import re
from collections import Counter

import numpy as np

from world import tick as T
from world.db import insert, one, rows
from world.v1 import beliefs as B
from world.v1 import culture as CU
from world.v1 import economy as EC
from world.v1 import escalation as ES
from world.v1 import factions as FA
from world.v1 import life as LI
from world.v1 import schema
from world.v1 import season as S1
from world.v12 import effects as EF
from world.v12 import ladder as LD
from world.v12 import plantings as PL
from world.v12 import strange as RARE

TAIL = {"success": "", "partial": " It went only half as hoped.", "failure": " It came to nothing."}

# What the act's own words say happens to people. The model that writes the effects sometimes leaves out the harm in a
# raid it has just described ("they set upon his men at the ford"), and an act that confronts a house in public is told
# as if it only asked questions, so it was refused as a second inquiry. The words win: a violent act against a person of
# another house gets its harm (the engine still checks and caps it: no killing below the ladder's top rung), and a public
# confrontation sours the house confronted (a cold relation, so it is pressure, not an inquiry).
VIOLENT = re.compile(r"\b(attack|assault|ambush|beat(s|en)?|wound|stab|club(s|bed)?|cudgel|thrash|maim|set(s)? upon|cut(s)? down|"
                     r"strike(s)? down|kill|murder|slay|slew|poison|knife|knifes|bloody|bloodies|break(s)? (his|her|their) (arm|leg|head|jaw))", re.I)
DEADLY = re.compile(r"\b(kill|murder|slay|slew|poison|cut(s)? down|strike(s)? down)", re.I)
CONFRONT = re.compile(r"\b(confront|demand|accus|denounce|shame|threaten|challenge|berate|rebuke)", re.I)


def from_words(con, R, act, h, prose, valid, thouse, target, year, lv_rung) -> list[dict]:
    """Effects the act's words plainly carry and its effects left out (see VIOLENT). Checked like any other effect."""
    added = []
    if VIOLENT.search(prose) and not any(e["type"] == "harm" for e in valid):
        victim = None
        others = rows(con, "select p.id, p.name, m.house_id from people p join house_members m on m.person_id = p.id and m.left_year is null "
                           "where p.alive = 1 and p.absent = 0 and m.house_id != ?", h["id"])
        named = [p for p in others if p["name"] in prose]
        if named:
            victim = f"p{named[0]['id']}"
        elif target[0] == "person" and target[1]["house_id"] != h["id"]:
            victim = f"p{target[1]['id']}"
        if victim:
            e = {"type": "harm", "subject": f"h{h['id']}", "object": victim, "amount": 0,
                 "text": "death" if DEADLY.search(prose) else "injury", "from_words": True}
            ok, _why = EF.check(con, R, act, e, year, lv_rung)
            if ok:
                added.append(ok)
    inquiry = bool(valid) and all(e["type"] in ("learn", "move", "search") for e in valid)
    if inquiry and thouse and thouse != h["id"] and CONFRONT.search(prose):
        e = {"type": "relation", "subject": f"h{thouse}", "object": f"h{h['id']}", "amount": -0.2, "from_words": True}
        ok, _why = EF.check(con, R, act, e, year, lv_rung)
        if ok:
            added.append(ok)
    return added
DIFF = {"easy": 0.75, "moderate": 0.55, "hard": 0.35}


def _stand_in(con, R, h, acted, year):
    """Someone else of the house to carry out an act whose named actor already acts this season (as in v1)."""
    sub = T.stand_in(con, R, h, {a for a in acted if isinstance(a, int)}, set(), year)
    if sub:
        return sub, sub["id"], None
    return None, None, "nobody of the house is free to act"


def _actor(con, R, h, ref, year, acted):
    kind, row = EF.ref(con, ref)
    if kind == "house":
        key = f"{ref[0]}:{row['id']}"
        if row["id"] != h["id"]:
            return None, key, "not this house's to command"
        if key in acted:
            return _stand_in(con, R, h, acted, year)
        return {"id": None, "name": (f"House {h['name']}" if ref[0] == "h" else f"the clients of House {h['name']}"), "group": True,
                "pride": 0.5, "warmth": 0.5}, key, None
    if kind != "person":
        return None, None, f"'{ref}' is not a person or house id"
    if not row["alive"] or row["absent"]:
        return None, None, f"{row['name']} is not in Corva"
    if year - row["born_year"] < R["population"]["adult_age"]:
        return None, None, f"{row['name']} is too young"
    if row["house_id"] != h["id"]:
        return None, None, f"{row['name']} is not of House {h['name']}"
    if row["id"] in acted:
        return _stand_in(con, R, h, acted, year)
    return row, row["id"], None


def resolve(con, R, ctx, items, year, season, tick, r, clock) -> tuple[list, dict]:
    """The storyteller's prose acts: extract, validate, roll, record, apply."""
    from engine.memory.embed import embed
    from world import anachronism
    V = R["validation"]
    stats = Counter()
    results = []
    acted = ctx.setdefault("_acted", set())     # across both passes of the season: each person acts once
    drives_now = {}
    for d in rows(con, "select person_id, text from drives where year = ? and season = ?", year, season):
        drives_now.setdefault(d["person_id"], []).append(d["text"])
    by_house = {}
    for it in items:
        by_house.setdefault(it["house"]["id"], []).append(it)
    for hid, its in by_house.items():
        h = one(con, "select * from houses where id = ?", hid)
        acts = [it for it in its if it.get("act")]
        if not acts:
            continue
        if all(it.get("extracted") for it in acts):      # effects came with the acts (one call): no extractor
            ext = [it["extracted"] for it in acts]
        else:
            from world.v12.extract import extract
            ext = extract(con, R, ctx["extractor"], clock, h, acts, acts[0]["ids"], acts[0]["ids"][2])
        vecs = embed([a["act"]["prose"] for a in acts])
        for it, x, v in zip(acts, ext, vecs):
            a = it["act"]
            prose = a["prose"]
            payload = {"source": it.get("source", "storyteller"), "actor": a["actor"], "prose": prose, "why": a["why"], "strategy": it.get("strategy", ""),
                       "extracted": x, "raw_act": a.get("raw"), "repairs": a.get("repairs"), "second_try": it.get("second_try", False),
                       "try": it.get("try", 1)}
            status = reason = rule = ev = None
            actor, key, why_not = _actor(con, R, h, a["actor"], year, acted)
            target = EF.ref(con, x.get("target"))
            thouse = EF.house_id_of(*target) if target[0] else None
            payload["target_house"] = thouse
            if any(re.search(pat, prose + " " + a["why"], re.I) for pat in R["v12"]["meaning_patterns"]):
                status, reason, rule = "rejected", "the act says what something means (the hard rule)", "asserts a meaning"
            elif anachronism.find(prose):
                status, reason, rule = "rejected", f"out of this world: {', '.join(anachronism.find(prose))}", "out of this world"
            elif why_not:
                status, reason, rule = "rejected", why_not, "actor"
            else:
                act = {"house": h, "actor_id": actor.get("id")}
                lv_rung = LD.rung(R, LD.level(con, h["id"], thouse, year, season, R["v12"]["window"])) if thouse else 0
                def validate(x):
                    valid, bad, seen = [], [], set()
                    for e in (x.get("effects") or [])[:3]:
                        e = dict(e)
                        if e.get("subject") in (None, "none"):
                            e["subject"] = a["actor"] if a["actor"][0] == "p" else f"h{h['id']}"
                        k = (e.get("type"), e.get("subject"), e.get("object"), e.get("resource"))
                        if k in seen:                         # the same effect twice is once
                            continue
                        seen.add(k)
                        if e.get("type") == "move" and e.get("place") in (None, "none"):
                            continue                          # a move with nowhere named is just how the act is told
                        if e.get("type") == "evidence" and e.get("view") in (None, "none", ""):
                            e["type"] = "learn"               # bearing on the Flight, but no view named: finding things out
                        ok, why = EF.check(con, R, act, e, year, lv_rung)
                        (valid.append(ok) if ok else bad.append(f"{e.get('type')}: {why}"))
                    return valid, bad
                valid, bad = validate(x)
                if not valid and it.get("extracted"):
                    # the effects written with the act are unusable: read the act once more, on its own, with the
                    # separate extractor (the fallback; counted, so the cost of the one-call design stays visible)
                    from world.v12.extract import extract
                    x2 = extract(con, R, ctx["extractor"], clock, h, [it], it["ids"], it["ids"][2])[0]
                    v2, b2 = validate(x2)
                    payload["fallback_extract"] = True
                    if v2:
                        x, valid, bad = x2, v2, b2
                        payload["extracted"] = x2
                        target = EF.ref(con, x.get("target"))
                        thouse = EF.house_id_of(*target) if target[0] else thouse
                        payload["target_house"] = thouse
                more = from_words(con, R, act, h, prose, valid, thouse, target, year, lv_rung)
                if more:
                    valid += more
                    payload["from_words"] = [e["type"] for e in more]
                # consistency: an act that only gives cannot sour the other side, and one that takes or harms cannot warm it
                gives = any(e["type"] in ("bond", "promise") or (e["type"] == "transfer" and e["from"] == h["id"]) for e in valid)
                takes = any(e["type"] == "harm" or (e["type"] == "transfer" and e["to"] == h["id"]) or e.get("damage") for e in valid)
                for e in valid:
                    if e["type"] == "relation" and gives and not takes and e["amount"] < 0 or e["type"] == "relation" and takes and not gives and e["amount"] > 0:
                        e["amount"] = -e["amount"]
                        e["hostility"] = max(0.0, -e["amount"]) - max(0.0, e["amount"]) * 0.6
                        e["sign_corrected"] = True
                hostility = EF.net_hostility(valid)
                inquiry = bool(valid) and all(e["type"] in ("learn", "move") for e in valid)
                payload.update({"effects": valid, "effects_refused": bad, "hostility": hostility, "difficulty": x.get("difficulty"), "inquiry": inquiry})
                from world.v12.storyteller import inquiry_this_year
                if inquiry and (inquiry_this_year(con, h["id"], year) or h["id"] in ctx.setdefault("_inquired", set())):
                    no, rl, rg = "your house has already made its inquiry this year: do something", "one inquiry a year", 0
                else:
                    no, rl, rg = LD.check(con, R, h, thouse, hostility, v, year, season, r) if valid else ("nothing in it would change the world", "no effect", 0)
                    if not no and inquiry:
                        ctx["_inquired"].add(h["id"])
                payload["rung"] = rg
                if no:
                    status, reason, rule = "rejected", no, rl
                else:
                    chance = DIFF.get(x.get("difficulty"), 0.55)
                    trait = (actor.get("pride") or 0.5) if hostility > 0 else (actor.get("warmth") or 0.5)
                    chance += (trait - 0.5) * 0.3
                    if actor.get("id") and T.drive_behind(drives_now.get(actor["id"], []), {"kind": prose, "why": a["why"]}, None, None, R):
                        chance += V.get("drive_bonus", 0)
                    roll = r.random()
                    outcome = "success" if roll < chance else "partial" if roll < chance + 0.25 else "failure"
                    acted.add(key)
                    actors = ([actor["id"]] if actor.get("id") else []) + ([target[1]["id"]] if target[0] == "person" else [])
                    ev = insert(con, "events", year=year, season=season, kind="act", actors=actors,
                                houses=[h["id"]] + ([thouse] if thouse and thouse != h["id"] else []), outcome=outcome,
                                facts={"chance": round(chance, 2), "roll": round(roll, 2), "hostility": hostility, "rung": rg},
                                text=prose.rstrip() + ("" if prose.rstrip().endswith((".", "!", "?")) else ".") + TAIL[outcome])
                    done = EF.apply(con, R, act, valid, outcome, ev, year, season, tick, r)
                    where = next((e["place_id"] for e in valid if e.get("place_id")), None)
                    if where:      # the act happened somewhere: the map (site/js/locations.js) puts its actors there
                        con.execute("update events set place_id = ? where id = ? and place_id is null", (where, ev))
                    if hostility > 0 and thouse:
                        pact = one(con, "select id from pacts where kind in ('truce', 'alliance') and broken_event is null and until_tick >= ? and "
                                        "((house_a = ? and house_b = ?) or (house_a = ? and house_b = ?))", tick, h["id"], thouse, thouse, h["id"])
                        if pact:
                            con.execute("update pacts set broken_event = ? where id = ?", (ev, pact["id"]))
                            done.append("broke a pact")
                    f = json.loads(one(con, "select facts from events where id = ?", ev)["facts"])
                    f["applied"] = done
                    con.execute("update events set facts = ? where id = ?", (json.dumps(f), ev))
                    status = {"success": "accepted", "partial": "partial", "failure": "failed"}[outcome]
                    reason = f"rolled {roll:.2f} against {chance:.2f}"
                    stats["hostile" if hostility > 0 else "friendly" if hostility < 0 else "neutral"] += 1
            pid = insert(con, "storyteller_proposals", year=year, season=season, tick=tick, house_id=h["id"], kind="act", payload=payload,
                         wording=prose, status=status, reason=reason, rule_broken=rule, event_id=ev)
            con.execute("insert or replace into embeddings (kind, ref_id, vec) values ('act', ?, ?)", (str(pid), np.asarray(v, dtype=np.float32).tobytes()))
            if ev:
                con.execute("update events set proposal_id = ? where id = ?", (pid, ev))
            stats[status] += 1
            if rule:
                stats["rule: " + rule] += 1
            results.append({"house": h["name"], "proposal": a, "family": None, "status": status, "reason": reason, "rule": rule, "event": ev,
                            "harm": bool(ev) and any(e["type"] == "harm" for e in payload.get("effects") or []),
                            "strategy": it.get("strategy", "")})
    return results, dict(stats)


def label_season(con, year, season) -> None:
    """Afterward, for the audit's charts only: each act's label from its words."""
    from world.v12.labels import label_all
    ps = rows(con, "select id, payload from storyteller_proposals where kind = 'act' and year = ? and season = ?", year, season)
    labels = label_all([json.loads(p["payload"]).get("prose", "") for p in ps])
    for p, l in zip(ps, labels):
        con.execute("update storyteller_proposals set payload = json_set(payload, '$.label', ?) where id = ?", (l, p["id"]))


def run(con, R, r: random.Random, ctx: dict) -> dict:
    S1.install(R)
    schema.ensure(con)
    B.attach_houses(con, R)
    year, season, tick = T.next_time(con)
    clock = S1.QuietClock(con, year, season)
    v1 = {}
    with clock.step("economy"):
        fed = EC.advance(con, R, year, season, tick, r)
    with clock.step("life"):
        log = B.Log(con, year, season)
        died = LI.deaths(con, R, year, season, fed, fed["weather"], r)
        wed = LI.betrothals(con, R, year, season, r)
        wed2 = LI.everyday_marriages(con, R, year, season, r)
        born = LI.births(con, R, year, season, fed, r)
        grown = LI.coming_of_age(con, R, year, season, log)
        v1["life"] = {"deaths": len(died), "death_causes": dict(Counter(d["cause"] for d in died)), "weddings": len(wed) + len(wed2),
                      "births": len(born), "came_of_age": len(grown)}
    with clock.step("strange"):      # the strangeness budget: a rare natural event now and then
        st = RARE.maybe(con, R, year, season, tick, r)
        if st:
            v1["strange"] = st
    with clock.step("dreams"):
        dreams, scrubbed = S1.dream_all(con, R, year, season, r, ctx["dreams"])
        v1["scrubbed_dreams"] = scrubbed
    with clock.step("dreams from away"):      # now and then one crosses the water as a rumour dream (whose stays sealed)
        from world.v12 import lovers_dreams as LDR
        ld = LDR.step(con, R, dreams, year, season, r)
        if ld:      # no count in the vital signs either: those are published, and the link is sealed
            dreams.append(ld)
    with clock.step("planting"):      # the creator's planting for this real week (world/plantings.yaml), once
        pl = PL.step(con, R, ctx.get("plantings"), ctx.get("today"), year, season, r)
        if pl:
            if pl.get("dream"):
                dreams.append(pl.pop("dream"))
            v1["planting"] = pl
    with clock.step("recall and sharing"):
        remembered, shared = T.recall_and_share(con, R, dreams, r, year, season)
    with clock.step("interpretations"):
        if ctx.get("interpreter") and ctx.get("interpret_n", 0):
            I = dict(R["interpretation"])
            interp = T.interpret(con, {**R, "interpretation": {**I, "max_per_season": ctx["interpret_n"]}}, shared, ctx["interpreter"], clock, year, season)
            T.record_calls(con, year, season, "interpretation", ctx["interpreter"].calls)
            interp += S1.placeholder_readings(con, {**R, "interpretation": {**I, "max_per_season": max(0, I["max_per_season"] - ctx["interpret_n"])}},
                                              [d for d in shared if d["id"] not in {x["dream"]["id"] for x in interp}], year, season, r)
        else:
            interp = S1.placeholder_readings(con, R, shared, year, season, r)
    with clock.step("culture"):
        held = CU.season_practices(con, R, year, season, r)
        culture_items = CU.proposals(con, R, year, season, r)
        v1["festivals_held"] = len(held)
    with clock.step("drives"):
        drives_now = S1.drives(con, R, year, season)
    with clock.step("storyteller proposals"):
        houses = rows(con, "select * from houses where coalesce(land_kind, '') != '' order by id")
        from world.v1 import memory as M
        from world.v12 import storyteller as ST
        M.index(con)
        mem = M.Memory(con)
        acts = ST.propose(con, R, ctx["llm"], clock, houses, year, season, drives_now, mem)
        T.record_calls(con, year, season, "storyteller", ctx["llm"].calls)
        failed = {it["house"]["id"] for it in acts if it.get("act") is None}
        fallback = []
        from world.v1 import policy as P
        for h in houses:
            if h["id"] in failed:
                for p in P.propose(con, R, h, year, season, drives_now, r):
                    p["source"] = "policy (fallback)"
                    fallback.append({"house": h, "raw": "", "proposal": p, "strategy": "", "source": "policy (fallback)"})
        for it in culture_items:
            it["proposal"]["source"] = "culture"
        v1["proposals_by_source"] = {"storyteller": sum(1 for a in acts if a.get("act")), "policy (fallback)": len(fallback), "culture": len(culture_items)}
    with clock.step("effect extraction and validation"):
        ctx["_inquired"], ctx["_acted"] = set(), set()
        results, v1["acts"] = resolve(con, R, ctx, [a for a in acts if a.get("act")], year, season, tick, r, clock)
        n_first = len(results)
        rounds = int(R["v12"].get("ask_again_rounds", 1 if R["v12"].get("ask_again") else 0))
        last = results
        for k in range(rounds):      # refused acts: another try this season, told why and what would get through
            again = []
            for h in houses:
                ref = [x for x in last if x["status"] == "rejected" and x["house"] == h["name"]]
                built = next((a.get("built") for a in acts if a["house"]["id"] == h["id"] and a.get("built")), None)
                if ref and built:
                    again += ST.ask_again(con, R, ctx["llm"], clock, h, built, [(x["proposal"]["prose"] or "", x["reason"] or "") for x in ref][:3],
                                          year, season, k + 1)
            if not again:
                break
            T.record_calls(con, year, season, "storyteller", ctx["llm"].calls)
            last, st2 = resolve(con, R, ctx, [a for a in again if a.get("act")], year, season, tick, r, clock)
            results += last
            v1["acts_second_try" if k == 0 else f"acts_try_{k + 2}"] = st2
        first = [x for x in results[:n_first] if x.get("event") or x["status"] == "rejected"]
        later = [x for x in results[n_first:] if x.get("event")]
        # follow-through: of the acts the storyteller first proposed, how many slots ended in a deed that happened
        # (the first try, or the act that replaced it when the house was asked again)
        v1["follow_through"] = {"proposed": len(first), "happened_first_try": sum(1 for x in first if x.get("event")),
                                "happened": min(len(first), sum(1 for x in first if x.get("event")) + len(later)),
                                "harm": sum(1 for x in results if x.get("harm"))}
        T.record_calls(con, year, season, "extractor", ctx["extractor"].calls)
        old = fallback + culture_items
        items, refused = S1.no_couple(con, R, old, year)
        items, refused2 = ES.apply(con, R, items, year, season, r)
        results += ES.record_refused(con, refused + refused2, year, season, tick)
        res = T.validate_and_record(con, R, items, year, season, tick, r)
        v1["after"] = S1.after(con, R, items, res, year, season, r)
        results += res
        EF.promises_due(con, R, year, season, tick, r)
    with clock.step("labels (audit only)"):
        label_season(con, year, season)
    with clock.step("promotions"):
        v1["promoted"] = len(LI.promotions(con, R, year, season))
        con.execute("delete from bio_queue")
    with clock.step("factions"):
        v1["factions"] = FA.step(con, R, year, season, r)
        v1["faction_practices"] = len(FA.practices(con, R, year, season, tick, r))
    with clock.step("the lovers (sealed)"):
        from world.v1 import lovers
        v1["clue"] = bool(lovers.step(con, R, year, season, r))
    with clock.step("beliefs"):
        v1["beliefs"] = B.step(con, R, year, season, r)
    with clock.step("clients"):
        EC.update_clients(con, R, year, season, fed, r)
    with clock.step("songs"):      # a song for each new legend, by run 5 (world/v12/songs.py)
        from world.v12 import songs as SONGS
        sung = SONGS.sing(con, R, ctx.get("dreams"), year, season, r)
        if sung:
            v1["songs"] = len(sung)
    stats = T.vital_signs(con, year, season, dreams, remembered, shared, interp, results, clock)
    v1["flight"] = B.flight_distribution(con, R)
    v1["factions_active"] = FA.summary(con)
    v1["economy"] = {"weather": fed["weather"], "blights": fed["blights"], "price": fed["price"],
                     "houses": {n: {"food": v["food"], "fed": v["fed"]} for n, v in fed["houses"].items()},
                     "debts_open": one(con, "select count(*) n, round(coalesce(sum(amount), 0), 1) a from debts where settled_year is null")}
    v1["principals"] = one(con, "select count(*) n from people where tier = 'principal' and alive = 1 and absent = 0")["n"]
    stats["v1"] = v1
    con.execute("update vital_signs set stats = ? where year = ? and season = ?", (json.dumps(stats), year, season))
    con.commit()
    return {"year": year, "season": season, "tick": tick, "stats": stats}
