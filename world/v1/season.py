"""One season of engine v1, end to end (used by the fast-forward harness; the nightly job still runs v0's).

  1. economy      weather, blight, production, eating, the market, debts (world/v1/economy.py)
  2. life         deaths (age, illness, accidents), succession, betrothals into weddings, marriages, births, coming of age
  3. dreams       everyone dreams (run 5, or the harness's placeholder dreams drawn from run 5's own past dreams); real-world
                  names are scrubbed before anyone remembers or tells them (world/v1/scrub.py)
  4. recall       v0's recall and telling
  5. readings     the most-told dreams are read: by the 1.5B model for a sample, otherwise by a placeholder reading
  6. culture      festivals and customs kept; proposals for new shrines, customs, festivals and legends
  7. drives       v0's drives, with dream fragments kept out, plus the factions people stand with
  8. propose      the storyteller (the 3B model, with relevance retrieval and feuds) for a sample of houses; the policy
                  for the rest; culture's proposals
  9. ladder       the repeat cap and the escalation ladder (world/v1/escalation.py)
 10. validate     v0's validation and recording, plus the new rungs, marriages that find a real couple, cultural works
 11. promotions   freed places filled
 12. factions     emerge, grow, split, merge, die; their practices
 13. beliefs      rumours, evidence, contact, fade (every change logged)
 14. clients      loyalty both ways, the unattached, the town
 15. vital signs  v0's, plus v1's
"""

from __future__ import annotations

import json
import random
from collections import Counter

from world import tick as T
from world.db import insert, one, rows
from world.v1 import beliefs as B
from world.v1 import culture as CU
from world.v1 import economy as EC
from world.v1 import escalation as ES
from world.v1 import factions as FA
from world.v1 import life as LI
from world.v1 import schema
from world.v1.scrub import clean_drive, known_names, scrub_dream

NEW_FAMILIES = {
    "sanction": ("{actor} closed the market to {target}", "pride", (-0.4, -0.3),
                 ("House {a} closed the market to us.", "House {t} will get nothing from us.")),
    "lawsuit": ("{actor} brought a lawsuit against {target}", "pride", (-0.3, -0.2),
                ("House {a} took us before the judges.", "House {t} must answer before the judges.")),
    "raid": ("{actor} raided the stores of {target}", "pride", (-0.8, -0.4),
             ("House {a} raided our stores.", "House {t} had it coming.")),
    "duel": ("{actor} challenged {target} to a duel of champions", "pride", (-0.5, -0.3),
             ("House {a} sent a champion against us.", "We met House {t}'s champion.")),
    "mediation": ("{actor} called for a mediator in the quarrel with {target}", "warmth", (0.2, 0.2),
                  ("House {a} sought peace with us.", "We sought peace with House {t}.")),
    "truce": ("{actor} offered a truce to {target}", "warmth", (0.25, 0.2),
              ("House {a} offered us a truce.", "We offered House {t} a truce.")),
    "shrine": ("{actor} built a shrine at {place}", "piety", None, None),
    "festival_found": ("{actor} founded a festival", "warmth", None, None),
    "custom": ("{actor} started a custom", "piety", None, None),
    "legend": ("{actor} told a legend of the house", "openness", None, None),
}
_installed = False


def install(R) -> None:
    """Teach v0's validator the new families (in this process only: the nightly job never imports this module)."""
    global _installed
    if _installed:
        return
    for fam, (tmpl, trait, stance, text) in NEW_FAMILIES.items():
        T.TEMPLATES[fam] = tmpl
        T.TRAIT_FOR[fam] = trait
        if stance:
            R["beliefs"]["stance"][fam] = {"target_to_actor": stance[0], "actor_to_target": stance[1]}
            T.STANCE_TEXT[fam] = text
            T.NEEDS_TARGET.add(fam)
    T.HOSTILE.update({"sanction", "lawsuit", "raid", "duel"})
    T.NEEDS_PLACE.add("shrine")
    _installed = True


# --- dreams ------------------------------------------------------------------------------------------------------
class PlaceholderDreams:
    """Cheap dreams for the harness: run 5's own past dreams (the v0 timeline's), drawn by the dreamer's voice."""
    def __init__(self, corpus_path):
        self.by_tag = {}
        for d in json.loads(open(corpus_path).read()):
            self.by_tag.setdefault(d["tag"], []).append(d["text"])
        self.all = [t for v in self.by_tag.values() for t in v]

    def dream(self, tag, r):
        return r.choice(self.by_tag.get(tag) or self.all)


def dream_all(con, R, year, season, r, source) -> list[dict]:
    D = R["dreaming"]
    known = known_names(con)
    dreamers = rows(con, "select p.*, h.land_kind from people p join house_members m on m.person_id = p.id and m.left_year is null "
                         "join houses h on h.id = m.house_id where p.alive = 1 and (? - p.born_year) >= 5", year)
    out, scrubbed, names = [], 0, {}
    for i, p in enumerate(dreamers + [None] * D["rumor_dreams"]):
        temper = p["dream_temperament"] if p else "mystic"
        tag = D["tag"][temper] if r.random() >= D["random_tag_chance"] else r.choice(sorted(set(D["tag"].values())))
        raw = source.dream(tag, r)
        text, replaced = scrub_dream(raw, known)
        if replaced:
            scrubbed += 1
            for w in replaced:
                names[w] = names.get(w, 0) + 1
        did = f"y{year}-{season}-{p['id'] if p else 'rumor' + str(i)}"
        v = T.vividness(text, True)
        insert(con, "dreams", id=did, year=year, season=season, dreamer_id=p["id"] if p else None, run="placeholder",
               kind="world" if p else "rumor", tag=tag, prompt="", text=text, raw=raw if replaced else None, vividness=v)
        out.append({"id": did, "person": p, "tag": tag, "text": text, "vividness": v, "temper": temper})
    if scrubbed:     # one record a season: how many dreams, and the names most often replaced
        top = sorted(names, key=lambda w: -names[w])[:12]
        schema.log_catch(con, year, season, "dream scrubber", f"{scrubbed} of {len(out)} dreams", top, f"replaced {sum(names.values())} names")
    return out, scrubbed


READ_NEG = ["warns me against House {h}", "shows me House {h} cannot be trusted", "tells me House {h} hides something"]
READ_POS = ["tells me House {h} is a friend to us", "shows me our fortunes are bound to House {h}"]
READ_NONE = ["stays with me, and I do not know why", "is the sea's to understand, not mine", "came to me before, and will again"]


def placeholder_readings(con, R, shared, year, season, r) -> list[dict]:
    """The most-told dreams, read by their dreamers in a few plain templates (the harness's stand-in for the 1.5B model)."""
    I = R["interpretation"]
    chosen = sorted(shared, key=lambda d: (len(d.get("told", [1])), d["vividness"]), reverse=True)[: I["max_per_season"]]
    houses = {h["id"]: h["name"] for h in rows(con, "select id, name from houses")}
    out = []
    for d in chosen:
        p = d["person"]
        syms = sorted(CU.symbols_of(d["text"]))
        sym = r.choice(syms) if syms else "dream"
        my = one(con, "select house_id from house_members where person_id = ? and left_year is null", p["id"])["house_id"]
        feel = {hid: B.house_feeling(con, my, hid) for hid in houses if hid != my}
        about, stance = None, None
        if feel and r.random() < 0.45:
            hid = max(feel, key=lambda k: abs(feel[k]))
            if abs(feel[hid]) > 0.15:
                about, stance = hid, max(-1, min(1, feel[hid] * 1.3))
        if about is None:
            text = f"My dream of the {sym} " + r.choice(READ_NONE) + "."
        else:
            text = f"My dream of the {sym} " + r.choice(READ_NEG if stance < 0 else READ_POS).format(h=houses[about]) + "."
        conf = round(0.4 + 0.4 * r.random(), 2)
        insert(con, "beliefs", year=year, season=season, holder_id=p["id"], subject_type="dream", subject_id=d["id"], interpretation=text,
               confidence=conf, source_type="own_dream", about_house=about, stance=stance)
        for lid in d.get("told", [])[:3]:
            insert(con, "beliefs", year=year, season=season, holder_id=lid, subject_type="dream", subject_id=d["id"], interpretation=text,
                   confidence=round(conf * I["listener_trust"], 2), source_type="told_by", source_person=p["id"], about_house=about,
                   stance=stance * 0.7 if stance is not None else None)
        out.append({"dream": d, "ok": True, "house": houses[my], "about": houses.get(about), "stance": stance, "checks": [],
                    "interpretation": text, "listener": "", "told": len(d.get("told", [1]))})
    return out


# --- drives ----------------------------------------------------------------------------------------------------
def drives(con, R, year, season) -> dict:
    from world.drives import compute_drives
    out = compute_drives(con, year, season)
    for d in rows(con, "select * from drives where year = ? and season = ? and source = 'dream'", year, season):
        clean = clean_drive(d["text"])
        if clean is None:
            con.execute("delete from drives where id = ?", (d["id"],))
            schema.log_catch(con, year, season, "drive filter", f"person {d['person_id']}", d["text"][:80], "dropped: not a drive")
        else:
            con.execute("update drives set text = ? where id = ?", (clean, d["id"]))
    for m in rows(con, "select fm.person_id, f.name from faction_members fm join factions f on f.id = fm.faction_id where fm.left_year is null "
                       "and f.dissolved_year is null and f.merged_into is null"):
        if one(con, "select 1 from people where id = ? and tier = 'principal'", m["person_id"]):
            insert(con, "drives", year=year, season=season, person_id=m["person_id"], text=f"stand with {m['name']}", source="faction")
    out = {}
    for d in rows(con, "select person_id, text from drives where year = ? and season = ?", year, season):
        if d["text"] not in out.setdefault(d["person_id"], []):
            out[d["person_id"]].append(d["text"])
    return out


# --- the storyteller with memory ----------------------------------------------------------------------------------
STORY_V1_EXTRA = (" A quarrel cannot simply be repeated: against a house you have already threatened, go up (close the market "
                  "to them, bring a lawsuit before House Severin's judges, raid their stores, challenge them to a duel of champions) "
                  "or come down (call for a mediator, offer a truce, propose a marriage, send a peace gift). Old history matters: "
                  "use what Corva remembers, from any year.")


def propose_llm(con, R, llm, clock, houses, year, season, drives_now, mem) -> list[dict]:
    from world.v1 import memory as M
    S = R["storyteller"]
    system = T.STORY_SYSTEM.format(n=S["proposals_per_house"], examples=", ".join(T.EXAMPLE_ACTIONS + ["call for a mediator", "close the market to"])) + STORY_V1_EXTRA
    out = []
    for h in houses:
        dr = " ".join(t for pid, ts in drives_now.items() for t in ts
                      if one(con, "select 1 from house_members where person_id = ? and house_id = ? and left_year is null", pid, h["id"]))
        recent, relevant = M.history_lines(con, mem, h, dr, year, season)
        ctx, actor_ids, target_ids, places = T.house_context(con, R, h, year, season, drives_now, Counter(), recent, S["legends_in_context"])
        extra = []
        if relevant:
            extra.append("What Corva remembers that bears on this (any year): " + " ".join(relevant))
        lately = rows(con, "select year, season, kind, status, payload from storyteller_proposals where house_id = ? order by id desc limit 8", h["id"])
        if lately:
            def tgt(pl):
                t = ES.target_house(con, pl.get("target"))
                return f" House {one(con, 'select name from houses where id = ?', t)['name']}" if t else ""
            extra.append("What your house tried lately, and what came of it: " + "; ".join(
                f"{x['kind']}{tgt(json.loads(x['payload']))} ({x['status']})" for x in lately[::-1])
                + ". Do not simply repeat what failed: change course.")
        feuds = ES.feud_lines(con, h, year, season)
        if feuds:
            extra.append("Your feuds: " + "; ".join(feuds) + ".")
        fs = [f for f in FA.summary(con) if h["name"] in f["houses"]]
        if fs:
            extra.append("Factions your people belong to: " + "; ".join(f"{f['name']} (led by {f['leader']}; {f['members']} members, who say: {f['belief']})" for f in fs) + ".")
        lines = ctx.split("\n")
        ctx = "\n".join(lines[:-1] + extra + lines[-1:])
        schema_ = T.proposal_schema(actor_ids, target_ids, places, S["proposals_per_house"])
        j, note = None, ""
        for attempt in range(1 + S["retries"]):
            clock.calls += 1
            j = llm.json(system, ctx + note, schema_, max_new_tokens=S["max_new_tokens"])
            props = (j or {}).get("proposals") if isinstance(j, dict) else None
            if isinstance(props, list) and props and all(isinstance(p, dict) and p.get("actor") in actor_ids for p in props):
                break
            note = "\n(Your last reply could not be used. Use only the listed ids, in the JSON asked for.)"
        props = (j or {}).get("proposals") if isinstance(j, dict) else None
        strategy = str((j or {}).get("strategy") or "") if isinstance(j, dict) else ""
        if not isinstance(props, list) or not props:
            out.append({"house": h, "raw": getattr(llm, "last_raw", ""), "proposal": None, "strategy": strategy, "source": "storyteller"})
            continue
        for p in props[: S["proposals_per_house"]]:
            if isinstance(p, dict):
                out.append({"house": h, "raw": "", "proposal": p, "strategy": strategy, "source": "storyteller"})
    return out


# --- after validation: marriages, rungs, culture --------------------------------------------------------------
def after(con, R, items, results, year, season, r) -> dict:
    stats = Counter()
    by_p = {id(it["proposal"]): it for it in items if it.get("proposal")}
    for res in results:
        ev = res.get("event")
        it = by_p.get(id(res.get("proposal")))
        if not ev or not it:
            continue
        e = one(con, "select * from events where id = ?", ev)
        fam, outcome = res["family"], e["outcome"]
        p = it["proposal"]
        if it.get("source"):
            con.execute("update storyteller_proposals set payload = json_set(payload, '$.source', ?) where event_id = ?", (it["source"], ev))
        if p.get("ladder"):
            stats["ladder_" + ("up" if p["ladder"]["to"] in ES.LADDER else "down")] += 1
            con.execute("update storyteller_proposals set payload = json_set(payload, '$.ladder', json(?)) where event_id = ?",
                        (json.dumps(p["ladder"]), ev))
        hs = json.loads(e["houses"])
        h = it["house"]
        thouse = one(con, "select * from houses where id = ?", hs[1]) if len(hs) > 1 else None
        acts = json.loads(e["actors"])
        actor = one(con, "select * from people where id = ?", acts[0]) if acts else {"id": None, "name": f"House {h['name']}"}
        tperson = one(con, "select * from people where id = ?", acts[1]) if len(acts) > 1 else None
        if fam == "marriage" and thouse:
            con.execute("delete from relationships where kind = 'talks' and formed_event = ?", (ev,))
            if outcome != "failure":
                pref = [x for x in (actor.get("id"), tperson["id"] if tperson else None) if x]
                cp = LI.couple_for(con, R, year, h["id"], thouse["id"], prefer=pref)
                if cp:
                    kind = "betrothed" if outcome == "success" else "talks"
                    insert(con, "relationships", year=year, season=season, person_a=cp[0]["id"], person_b=cp[1]["id"], kind=kind,
                           strength=0.6 if kind == "betrothed" else 0.3, formed_event=ev)
                    tail = (f": {cp[0]['name']} and {cp[1]['name']} are to be married." if outcome == "success"
                            else f"; talks began between {cp[0]['name']} and {cp[1]['name']}.")
                    con.execute("update events set text = ?, actors = ? where id = ?",
                                (e["text"].rstrip(".").replace(", with mixed results", "") + tail, json.dumps([cp[0]["id"], cp[1]["id"]]), ev))
                    stats["betrothals" if outcome == "success" else "talks"] += 1
        if fam in ES.NAMES or fam in ("sanction", "lawsuit", "raid", "duel", "mediation", "truce") or p.get("breaks_truce"):
            ES.effects(con, R, fam, outcome, h, thouse, actor, tperson, ev, year, season, r, p)
            stats[fam] += 1
        if e["sealed"] and acts:     # a search found a trace: the finder knows, privately (never printed, never published)
            place = one(con, "select name from places where id = ?", e["place_id"])
            insert(con, "memories", year=year, season=season, person_id=acts[0], source_type="event", source_id=str(ev),
                   text=f"At {place['name'] if place else 'that place'} I found a trace of Livia and Soren, and told no one.",
                   vividness=0.95, private=1)
        if it.get("culture"):
            p["_actor_name"] = actor.get("name")
            CU.effects(con, R, it, outcome, ev, year, season, r)
            stats["culture_" + it["culture"]["work"]] += outcome != "failure"
    return dict(stats)


def no_couple(con, R, items, year) -> tuple[list, list]:
    """A marriage proposal with nobody of marrying age, free, on both sides is refused before it is rolled."""
    keep, refused = [], []
    for it in items:
        p = it.get("proposal")
        if p and T.family_of(R, str(p.get("kind") or "")) == "marriage":
            b = ES.target_house(con, p.get("target"))
            if b and b != it["house"]["id"] and not LI.couple_for(con, R, year, it["house"]["id"], b):
                refused.append((it, "there is no one free and of age to marry on both sides", "no one to marry"))
                continue
        keep.append(it)
    return keep, refused


# --- the season ----------------------------------------------------------------------------------------------------
class QuietClock(T.Clock):
    """v0's clock (every step timed into runtimes), without printing each step."""
    def step(self, name):
        import time
        clock = self

        class _S:
            def __enter__(s):
                s.t, s.c = time.time(), clock.calls
                return s

            def __exit__(s, *exc):
                dt, n = time.time() - s.t, clock.calls - s.c
                clock.log.append((name, dt, n))
                insert(clock.con, "runtimes", year=clock.year, season=clock.season, step=name, seconds=round(dt, 2), calls=n)
        return _S()


def run(con, R, r: random.Random, ctx: dict) -> dict:
    install(R)
    schema.ensure(con)
    B.attach_houses(con, R)
    year, season, tick = T.next_time(con)
    clock = QuietClock(con, year, season)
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
    with clock.step("dreams"):
        dreams, scrubbed = dream_all(con, R, year, season, r, ctx["dreams"])
        v1["scrubbed_dreams"] = scrubbed
    with clock.step("recall and sharing"):
        remembered, shared = T.recall_and_share(con, R, dreams, r, year, season)
    with clock.step("interpretations"):
        if ctx.get("interpreter") and ctx.get("interpret_n", 0):
            I = dict(R["interpretation"])
            R2 = {**R, "interpretation": {**I, "max_per_season": ctx["interpret_n"]}}
            interp = T.interpret(con, R2, shared, ctx["interpreter"], clock, year, season)
            T.record_calls(con, year, season, "interpretation", ctx["interpreter"].calls)
            interp += placeholder_readings(con, {**R, "interpretation": {**I, "max_per_season": max(0, I["max_per_season"] - ctx["interpret_n"])}},
                                           [d for d in shared if d["id"] not in {x["dream"]["id"] for x in interp}], year, season, r)
        else:
            interp = placeholder_readings(con, R, shared, year, season, r)
    with clock.step("culture"):
        held = CU.season_practices(con, R, year, season, r)
        culture_items = CU.proposals(con, R, year, season, r)
        v1["festivals_held"] = len(held)
    with clock.step("drives"):
        drives_now = drives(con, R, year, season)
    with clock.step("storyteller proposals"):
        houses = rows(con, "select * from houses where coalesce(land_kind, '') != '' order by id")
        k = ctx.get("llm_houses", 0) if ctx.get("llm") else 0
        start = (tick * max(1, k)) % len(houses)
        asked = [houses[(start + i) % len(houses)] for i in range(k)]
        items = []
        if asked:
            from world.v1 import memory as M
            M.index(con)
            mem = M.Memory(con)
            items += propose_llm(con, R, ctx["llm"], clock, asked, year, season, drives_now, mem)
            T.record_calls(con, year, season, "storyteller", ctx["llm"].calls)
        from world.v1 import policy as P
        failed = {it["house"]["id"] for it in items if it.get("source") == "storyteller" and it.get("proposal") is None}
        for h in houses:
            if h in asked and h["id"] not in failed:
                continue
            src = "policy (fallback)" if h["id"] in failed else "policy"   # the model's reply was unusable: the policy stands in
            for p in P.propose(con, R, h, year, season, drives_now, r):
                items.append({"house": h, "raw": "", "proposal": p, "strategy": "", "source": src})
        items += culture_items
        v1["proposals_by_source"] = dict(Counter(it.get("source", "storyteller") for it in items))
    for it in items:                       # who proposed it travels with the proposal (into storyteller_proposals.payload)
        if it.get("proposal") is not None:
            it["proposal"]["source"] = it.get("source", "storyteller")
    with clock.step("validation and events"):
        items, refused = no_couple(con, R, items, year)
        items, refused2 = ES.apply(con, R, items, year, season, r)
        results = ES.record_refused(con, refused + refused2, year, season, tick)
        res = T.validate_and_record(con, R, items, year, season, tick, r)
        v1["after"] = after(con, R, items, res, year, season, r)
        results += res
        v1["refused_before_roll"] = dict(Counter(x[2] for x in refused + refused2))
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
        v1["beliefs"]["coming_of_age_inherited"] = log.n
    with clock.step("clients"):
        EC.update_clients(con, R, year, season, fed, r)
    stats = T.vital_signs(con, year, season, dreams, remembered, shared, interp, results, clock)
    # v1's own signs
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
