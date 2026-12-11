"""The two-week audit of the sandbox world (read-only).

    python -m world.audit --now <state.db> --year1 <state.db> --sizes <sizes.json> --mornings <morning_runs.json>

Reads two snapshots of the engine's state (the latest, and the one after the winter of year 1), the size of the
state file at every commit of the private model repo, the morning job's run records, and this repo's own git log.
It changes nothing: the databases are opened read-only (sqlite "mode=ro"), and the only things it writes are the
report's numbers (site/audit/audit_2wk.json, which the review page's Audit tab draws) and a markdown digest of the
same numbers (printed; docs/audit_2wk.md is written by hand around it).

Privacy, as for everything the engine publishes: only what Corva knows. It never reads private memories' text or the
sealed facts' values into its output. The one place it touches a sealed fact is the "is it known in-world?" test,
which only counts whether any public text (events, beliefs, chronicles, drives, public memories, proposals) contains
words from it, and reports yes or no.
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import subprocess
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from world.db import ROOT

SEASONS = ["spring", "summer", "autumn", "winter"]
SORDER = {s: i for i, s in enumerate(SEASONS)}
HOUSES = ["Corvane", "Valerius", "Theren", "Aurelian", "Marcellan", "Cassian", "Severin", "Damaris", "Veyra", "Solenne"]


def ro(path: str) -> sqlite3.Connection:
    """Open a state file read-only: nothing this script does can change it."""
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


def q(con, sql, *args):
    return [dict(r) for r in con.execute(sql, args)]


def when(year, season):
    """A sortable moment: year and season."""
    return year * 4 + SORDER.get(season, 0)


# ---------------------------------------------------------------------------------------------------------------
# 1. The story so far
# ---------------------------------------------------------------------------------------------------------------
MAJOR = {"wedding", "marriage", "betrothal", "birth", "death", "alliance", "confess", "promotion", "coming_of_age",
         "seat_transfer", "feast", "departure", "festival", "judgment"}


def timeline(con, last_year):
    """Major public events by year, and each year's feud: the pair of houses with the most threats between them."""
    out = []
    names = {p["id"]: p["name"] for p in q(con, "select id, name from people")}
    hname = {h["id"]: h["name"] for h in q(con, "select id, name from houses")}
    for y in range(1, last_year + 1):
        evs = q(con, "select * from events where year = ? and sealed = 0 order by id", y)
        major = [{"season": e["season"], "kind": e["kind"], "outcome": e["outcome"], "text": e["text"]}
                 for e in evs if e["kind"] in MAJOR and not (e["kind"] == "marriage" and e["outcome"] == "failure")]
        pairs = Counter()
        for e in evs:
            if e["kind"] == "threaten":
                hs = json.loads(e["houses"])
                if len(hs) >= 2 and hs[0] != hs[1]:
                    pairs[tuple(sorted((hname.get(hs[0], "?"), hname.get(hs[1], "?"))))] += 1
        searches = [e for e in evs if e["kind"] == "search"]
        out.append({"year": y, "events": major,
                    "feud": [{"houses": list(k), "threats": n} for k, n in pairs.most_common(3)],
                    "threats": sum(1 for e in evs if e["kind"] == "threaten"),
                    "searches": len(searches), "searches_found": sum(1 for e in searches if e["outcome"] == "success"),
                    "failed_marriage_offers": sum(1 for e in evs if e["kind"] == "marriage" and e["outcome"] == "failure")})
    return out


def flight(con, con1):
    """What Corva believes about the Flight (public views and how many hold each), then and now; and whether the
    lovers' true whereabouts have become known in-world (yes/no only)."""
    def views(c):
        fl = q(c, "select id from events where kind = 'departure'")[0]["id"]
        return {v["interpretation"]: v["n"] for v in q(c, "select interpretation, count(distinct holder_id) n from beliefs "
                                                         "where subject_type = 'event' and subject_id = ? group by 1", str(fl))}
    # the known-in-world test: any public text carrying a distinctive word pair from the sealed fact (never printed)
    secret = " ".join(v["value"] for v in q(con, "select value from sealed_facts")).lower()
    w = re.findall(r"[a-z]+", secret)
    stop = set("the a an and of to in on at by they were with that from their into have been where which went is was".split())
    probes = {f"{a} {b}" for a, b in zip(w, w[1:]) if a not in stop and b not in stop}
    public = [r["t"] for r in q(con, "select text t from events where sealed = 0") + q(con, "select interpretation t from beliefs")
              + q(con, "select text t from chronicles") + q(con, "select text t from drives")
              + q(con, "select text t from memories where private = 0")
              + q(con, "select payload || coalesce(wording, '') t from storyteller_proposals")]
    hits = sum(1 for t in public for p in probes if p in (t or "").lower())
    sealed_events = q(con, "select count(*) n from events where sealed = 1")[0]["n"]
    searches = q(con, "select count(*) n, sum(sealed = 1) ok from events where kind = 'search' "
                     "or (kind = 'act' and json_extract(facts, '$.found') is not null)")[0]     # v0 searches and v1.2 search effects
    searches["ok"] = (searches["ok"] or 0) + q(con, "select count(*) n from events where kind = 'trace' and sealed = 1")[0]["n"]   # v1.2: the trace is its own sealed event
    return {"views_year1": views(con1), "views_now": views(con), "known_in_world": bool(hits or sealed_events),
            "sealed_events": sealed_events, "searches": searches["n"], "searches_found_trace": searches["ok"] or 0,
            "confessions": q(con, "select count(*) n from events where kind = 'confess'")[0]["n"]}


CHRONICLERS = ["Iola Aurelian", "Aldric Severin", "Basil Marcellan"]
BLAME = re.compile(r"\b(suspect|suspicion|guilt|guilty|blame|accus|lie|lies|scheme|plot|betray|dishonou?r|threat|shadow|deceit|treacher)", re.I)


def first_sentences(text, n=2, cap=320):
    s = re.split(r"(?<=[.!?])\s+", text.strip())
    out = " ".join(s[:n])
    return out if len(out) <= cap else out[:cap].rsplit(" ", 1)[0] + "…"


def chroniclers(con):
    """Each chronicler's year-by-year account (their own opening), and over all years which houses each one names
    beside words of blame, and which view of the Flight each one repeats: where they disagree."""
    names = {p["id"]: p["name"] for p in q(con, "select id, name from people")}
    rows_ = q(con, "select year, author_id, text from chronicles where kind = 'chronicle' and season = 'winter' order by year")
    by = defaultdict(dict)
    blame = {c: Counter() for c in CHRONICLERS}
    blame_year = defaultdict(dict)
    views = {c: Counter() for c in CHRONICLERS}
    fl_views = {"own will": "Livia left of her own will", "arranged": "House Theren arranged it", "against her will": "Soren carried her off",
                "northern road": "they took the northern road", "sailed east": "they sailed east"}
    words = {c: 0 for c in CHRONICLERS}
    for r in rows_:
        who = names.get(r["author_id"], "?")
        if who not in CHRONICLERS:
            continue
        by[r["year"]][who] = first_sentences(r["text"])
        words[who] += len(r["text"].split())
        this = Counter()
        for s in re.split(r"(?<=[.!?])\s+", r["text"]):
            if BLAME.search(s):
                for h in HOUSES:
                    if f"House {h}" in s or f"{h}s" in s:
                        blame[who][h] += 1
                        this[h] += 1
            for k, label in fl_views.items():
                if k in s.lower():
                    views[who][label] += 1
        blame_year[r["year"]][who] = this.most_common(1)[0][0] if this else None
    years = sorted(by)
    return {"years": [{"year": y, **{c: by[y].get(c, "") for c in CHRONICLERS},
                       "most_blamed": {c: blame_year[y].get(c) for c in CHRONICLERS}} for y in years],
            "blame": {c: blame[c].most_common(4) for c in CHRONICLERS},
            "flight_view": {c: views[c].most_common(2) for c in CHRONICLERS},
            "words": words}


def camps(con, last_year):
    """No faction mechanic exists. The nearest thing: principals whose winter drives say the same thing about the
    Flight ("expose House Theren's part", "make ... House Theren answer"): a de facto camp, by year and house."""
    out = []
    for y in range(1, last_year + 1):
        r = q(con, "select count(distinct d.person_id) n, group_concat(distinct h.name) houses from drives d join house_members m "
                   "on m.person_id = d.person_id join houses h on h.id = m.house_id where d.year = ? and d.season = 'winter' and "
                   "(d.text like '%Theren%part in the Flight%' or d.text like '%House Theren answer%')", y)[0]
        out.append({"year": y, "members": r["n"], "houses": sorted((r["houses"] or "").split(",")),
                    "principals": q(con, "select count(distinct person_id) n from drives where year = ? and season = 'winter'", y)[0]["n"]})
    return out


def feelings_grid(con):
    """House-to-house feeling: the confidence-weighted mean stance of a house's members' beliefs about the other
    house (the engine's own measure, world/tick.py feeling)."""
    hid = {h["name"]: h["id"] for h in q(con, "select id, name from houses")}
    grid = {}
    for a in HOUSES:
        for b in HOUSES:
            if a == b:
                continue
            f = q(con, "select sum(b.stance * b.confidence) / sum(b.confidence) f, count(*) n from beliefs b join house_members m "
                       "on m.person_id = b.holder_id where m.house_id = ? and b.about_house = ? and b.stance is not null", hid[a], hid[b])[0]
            grid[f"{a}>{b}"] = round(f["f"], 2) if f["f"] is not None else None
    return grid


def clients_over_time(con):
    hname = {h["id"]: h["name"] for h in q(con, "select id, name from houses")}
    out = defaultdict(dict)
    for r in q(con, "select year, house_id, count, loyalty from house_clients where season = 'winter' and year >= 0"):
        out[hname.get(r["house_id"], "(unattached)")][r["year"]] = {"count": r["count"], "loyalty": round(r["loyalty"] or 0, 2)}
    return out


def dreams_and_symbols(con):
    from engine.memory.symbols import extract
    ds = q(con, "select id, year, season, dreamer_id, text, shared_with from dreams where year >= 1")
    names = {p["id"]: p["name"] for p in q(con, "select id, name from people")}
    told = Counter({r["subject_id"]: r["n"] for r in q(con, "select subject_id, count(*) n from beliefs where subject_type = 'dream' group by 1")})
    ranked = sorted(ds, key=lambda d: -(len(json.loads(d["shared_with"] or "[]")) + told[d["id"]]))[:5]
    top = [{"dreamer": names.get(d["dreamer_id"], "?"), "year": d["year"], "season": d["season"],
            "told_to": len(json.loads(d["shared_with"] or "[]")), "readings": told[d["id"]],
            "start": first_sentences(d["text"], 1, 160)} for d in ranked]
    freq, first_seen, per_year = Counter(), {}, defaultdict(lambda: {"dreams": 0, "new": 0, "reuse": 0, "with_symbols": 0})
    for d in sorted(ds, key=lambda d: (d["year"], SORDER.get(d["season"], 0))):
        syms = set(extract(d["text"]))
        py = per_year[d["year"]]
        py["dreams"] += 1
        if syms:
            py["with_symbols"] += 1
        old = {s for s in syms if s in first_seen and first_seen[s] < d["year"]}
        if old:
            py["reuse"] += 1
        for s in syms:
            freq[s] += 1
            if s not in first_seen:
                first_seen[s] = d["year"]
                py["new"] += 1
    legends = q(con, "select title, year from legends")
    return {"top_dreams": top, "top_symbols": freq.most_common(10),
            "symbols_by_year": [{"year": y, **v, "reuse_share": round(v["reuse"] / max(1, v["dreams"]), 2)} for y, v in sorted(per_year.items())],
            "legends": len(legends), "legends_since_year1": sum(1 for l in legends if (l["year"] or 0) >= 1),
            "symbol_became": "none (nothing in the engine turns a symbol into a shrine, custom or legend)"}


# ---------------------------------------------------------------------------------------------------------------
# 2. Vital signs by year
# ---------------------------------------------------------------------------------------------------------------
def population(con, last_year):
    """Who was alive at the end of each year, by tier (reconstructed: tier now, minus promotions after that year)."""
    ppl = q(con, "select id, year, born_year, died_year, tier, absent, promoted_from_crowd from people")
    promoted = {}
    names = {p["id"]: p["name"] for p in q(con, "select id, name from people")}
    for e in q(con, "select year, actors from events where kind = 'promotion'"):
        for a in json.loads(e["actors"]):
            promoted[a] = e["year"]
    out = []
    for y in range(0, last_year + 1):
        alive = [p for p in ppl if (p["year"] is None or p["year"] <= y) and (p["born_year"] or 0) <= y
                 and (p["died_year"] is None or p["died_year"] > y)]
        principal = sum(1 for p in alive if not p["absent"] and p["tier"] == "principal" and promoted.get(p["id"], -99) <= y)
        side = sum(1 for p in alive if not p["absent"]) - principal
        ev = Counter(e["kind"] for e in q(con, "select kind from events where year = ?", y))
        out.append({"year": y, "principals": principal, "side": side, "absent": sum(1 for p in alive if p["absent"]),
                    "townsfolk": 200, "births": ev["birth"], "deaths": ev["death"], "promotions": ev["promotion"],
                    "weddings": ev["wedding"], "comings_of_age": ev["coming_of_age"]})
    return out


def proposals(con, R):
    from world.tick import family_of
    out = []
    years = sorted({r["year"] for r in q(con, "select distinct year from storyteller_proposals")})
    for y in years:
        ps = q(con, "select kind, status from storyteller_proposals where year = ?", y)
        st = Counter(p["status"] for p in ps)
        fam = Counter(family_of(R, p["kind"]) for p in ps)
        out.append({"year": y, "count": len(ps), "acceptance": round((st["accepted"] + st["partial"]) / max(1, len(ps)), 2),
                    "status": dict(st), "families": dict(fam)})
    return out


def lean_and_checks(con):
    """Interpretation lean by the dreamer's house (own-dream readings that are about a house) and the anachronism
    checker's catches per year (from the season vital signs)."""
    lean = []
    for r in q(con, "select b.year, h.name house, count(*) n, sum(b.about_house = m.house_id) own, "
                    "avg(case when b.about_house = m.house_id then b.stance end) own_stance, "
                    "avg(case when b.about_house != m.house_id then b.stance end) other_stance "
                    "from beliefs b join house_members m on m.person_id = b.holder_id join houses h on h.id = m.house_id "
                    "where b.source_type = 'own_dream' and b.about_house is not null group by 1, 2"):
        lean.append({k: (round(v, 2) if isinstance(v, float) else v) for k, v in r.items()})
    readings = q(con, "select b.year, count(*) n, sum(b.about_house is null) none from beliefs b where b.source_type = 'own_dream' group by 1")
    checks = defaultdict(lambda: {"caught": 0, "cut": 0, "interpreted": 0, "remembered": 0, "dreamed": 0})
    for v in q(con, "select year, stats from vital_signs where year >= 1"):
        s = json.loads(v["stats"])
        c = s.get("interpretation_checks", {})
        checks[v["year"]]["caught"] += c.get("out of this world", 0)
        checks[v["year"]]["cut"] += c.get("cut sentences that were out of this world", 0)
        for k in ("interpreted", "remembered", "dreamed"):
            checks[v["year"]][k] += s.get("dreams", {}).get(k, 0)
    return {"lean": lean, "readings": readings, "checks": [{"year": y, **v} for y, v in sorted(checks.items())]}


def repeats(con):
    """Looping: the same (actor house, kind, target) proposals and events recurring year after year."""
    hname = {h["id"]: h["name"] for h in q(con, "select id, name from houses")}
    names = {p["id"]: p["name"] for p in q(con, "select id, name from people")}
    loops = Counter()
    years = defaultdict(set)
    for e in q(con, "select year, kind, text from events where year >= 1 and kind in ('confess', 'marriage', 'threaten', 'search')"):
        key = re.sub(r",? (and it came to nothing|with mixed results)\.?$", "", e["text"]).rstrip(".")
        loops[(e["kind"], key)] += 1
        years[(e["kind"], key)].add(e["year"])
    return [{"kind": k, "text": t, "times": n, "years": len(years[(k, t)])} for (k, t), n in loops.most_common(12) if n >= 4]


# ---------------------------------------------------------------------------------------------------------------
# 3. Continuity and data quality
# ---------------------------------------------------------------------------------------------------------------
def blood_house(con, pid):
    """The house a person was born into (their first membership), or None for those who married in (genesis spouses,
    townsfolk): a wedding of two people born into the same house is a same-house marriage."""
    p = q(con, "select note, origin from people where id = ?", pid)
    if not p or (p[0]["note"] or "").startswith("spouse") or p[0]["origin"] == "the town" or "married into" in (p[0]["note"] or ""):
        return None
    m = q(con, "select house_id, role from house_members where person_id = ? order by id limit 1", pid)
    return m[0]["house_id"] if m and m[0]["role"] != "spouse" else None


def continuity(con):
    ppl = {p["id"]: p for p in q(con, "select * from people")}
    places = {p["id"] for p in q(con, "select id from places")}
    houses = {h["id"] for h in q(con, "select id from houses")}
    out = {}
    # dead people acting (events after their death), and drives / proposals given to the dead
    dead_act, missing_actor, missing_place, missing_house = [], 0, 0, 0
    for e in q(con, "select id, year, season, kind, actors, houses, place_id from events where year >= 1"):
        for a in json.loads(e["actors"]):
            p = ppl.get(a)
            if p is None:
                missing_actor += 1
            elif p["died_year"] is not None and e["year"] > p["died_year"] and e["kind"] != "death":
                dead_act.append({"event": e["id"], "year": e["year"], "kind": e["kind"], "who": p["name"], "died": p["died_year"]})
        if e["place_id"] is not None and e["place_id"] not in places:
            missing_place += 1
        missing_house += sum(1 for h in json.loads(e["houses"]) if h not in houses)
    out["dead_acting"] = dead_act
    out["events_missing_person"], out["events_missing_place"], out["events_missing_house"] = missing_actor, missing_place, missing_house
    out["drives_of_the_dead"] = sum(1 for d in q(con, "select person_id, year from drives")
                                    if ppl.get(d["person_id"]) and ppl[d["person_id"]]["died_year"] is not None
                                    and d["year"] > ppl[d["person_id"]]["died_year"])
    out["alive_flag_mismatch"] = sum(1 for p in ppl.values() if (p["died_year"] is None) != bool(p["alive"]))
    # the dead named in later chronicles (could be remembrance; counted, then checked by eye)
    later = 0
    for c in q(con, "select year, text from chronicles where kind = 'chronicle'"):
        for p in ppl.values():
            if p["died_year"] is not None and c["year"] > p["died_year"] and " " in p["name"] and p["name"] in c["text"]:
                later += 1
    out["dead_named_in_later_chronicles"] = later
    # ages
    year_now = q(con, "select max(year) y from events")[0]["y"]
    ages = [year_now - (p["born_year"] or 0) for p in ppl.values() if p["alive"]]
    par = defaultdict(list)
    for l in q(con, "select parent_id, child_id from lineage"):
        par[l["child_id"]].append(l["parent_id"])
    young_parent, old_mother = [], []
    for c, ps in par.items():
        for pp in ps:
            if pp in ppl and c in ppl:
                gap = (ppl[c]["born_year"] or 0) - (ppl[pp]["born_year"] or 0)
                if gap < 15:
                    young_parent.append({"child": ppl[c]["name"], "parent": ppl[pp]["name"], "gap": gap})
                if (ppl[pp]["sex"] == "f") and gap > 50:
                    old_mother.append({"child": ppl[c]["name"], "mother": ppl[pp]["name"], "age": gap})
    out["ages"] = {"oldest_alive": max(ages), "youngest_alive": min(ages), "over_100": sum(1 for a in ages if a > 100),
                   "negative": sum(1 for a in ages if a < 0), "parent_under_15": young_parent, "mother_over_50": old_mother,
                   "principals_age_now": sorted((year_now - (p["born_year"] or 0) for p in ppl.values() if p["alive"] and p["tier"] == "principal"), reverse=True)[:5]}
    # family ties
    spouses = defaultdict(set)
    for r in q(con, "select person_a a, person_b b from relationships where kind = 'spouse'"):
        spouses[r["a"]].add(r["b"]); spouses[r["b"]].add(r["a"])
    out["ties"] = {
        "more_than_two_parents": [ppl[c]["name"] for c, ps in par.items() if len(set(ps)) > 2 and c in ppl],
        "own_parent": sum(1 for c, ps in par.items() if c in ps),
        "married_to_parent_or_child": sum(1 for a, bs in spouses.items() for b in bs if b in par.get(a, []) or a in par.get(b, [])) // 2,
        "married_siblings": sum(1 for a, bs in spouses.items() for b in bs if set(par.get(a, [])) & set(par.get(b, []))) // 2,
        "living_people_with_two_living_spouses": sum(1 for a, bs in spouses.items() if ppl.get(a, {}).get("alive")
                                                     and sum(1 for b in bs if ppl.get(b, {}).get("alive")) > 1),
        # married within one house BY BLOOD: both born to (or founding members of) the same house; married-in spouses,
        # townsfolk and those who later became head after a spouse died are not of its blood
        "same_house_marriages": sum(1 for a, bs in spouses.items() for b in bs if a < b and blood_house(con, a) is not None
                                    and blood_house(con, a) == blood_house(con, b)),
        "same_surname_marriages": sum(1 for a, bs in spouses.items() for b in bs if a < b and a in ppl and b in ppl
                                      and len(ppl[a]["name"].split()) > 1 and ppl[a]["name"].split()[1] == (ppl[b]["name"].split() + [""])[1]
                                      and ppl[a]["name"].split()[1][0].isupper()),
    }
    # duplicate names (living or dead)
    out["duplicate_names"] = [{"name": r["name"], "n": r["n"]} for r in q(con, "select name, count(*) n from people group by name having n > 1")]
    # betrothals agreed by the houses that never became weddings
    out["betrothals"] = q(con, "select year, season, text from events where kind = 'marriage' and outcome = 'success' and year >= 1")
    # did any chronicle claim leak into the facts? (beliefs, memories, drives sourced from chronicles; events quoting them)
    out["chronicle_leaks"] = {
        "beliefs_from_chronicles": q(con, "select count(*) n from beliefs where source_type like '%chronic%'")[0]["n"],
        "memories_from_chronicles": q(con, "select count(*) n from memories where source_type like '%chronic%'")[0]["n"],
        "drives_from_chronicles": q(con, "select count(*) n from drives where source like '%chronic%'")[0]["n"],
    }
    # drives that are not drives: dream texts or interpretations that leaked into the drive list
    bad = [d for d in q(con, "select year, source, text from drives")
           if re.search(r"\bdream|reflection of|^I |\bmy\b|melanchol|chol ?eric|sanguine|phlegmatic", d["text"]) or len(d["text"]) > 110]
    out["drives_not_drives"] = {"n": len(bad), "of": q(con, "select count(*) n from drives")[0]["n"],
                                "by_source": dict(Counter(d["source"] for d in bad)),
                                "by_year": dict(Counter(d["year"] for d in bad))}
    return out


def checkers(con):
    """The family-tie and out-of-world checkers, run again over what was published (chronicles, bios): what got
    through. Their catches during the runs are not logged (the season logs only count ties cut at the end)."""
    from world import anachronism
    from world.ties_check import Family, wrong_ties
    fam = Family(con)
    per = defaultdict(lambda: {"ties_left": 0, "words_left": 0, "words": []})
    for c in q(con, "select year, text from chronicles where kind = 'chronicle'"):
        per[c["year"]]["ties_left"] += len(wrong_ties(con, c["text"], fam))
        found = anachronism.find(c["text"])
        per[c["year"]]["words_left"] += len(found)
        per[c["year"]]["words"] += found
    bios = q(con, "select bio from people where bio is not null")
    year_like = sum(1 for c in q(con, "select text from chronicles where kind = 'chronicle'")
                    if re.search(r"\bour Lord\b|\b1\d{3}\b", c["text"]))
    return {"chronicles": [{"year": y, **v} for y, v in sorted(per.items())],
            "bios_ties_left": sum(len(wrong_ties(con, b["bio"], fam)) for b in bios),
            "bios_words_left": sum(len(anachronism.find(b["bio"])) for b in bios),
            "chronicles_with_calendar_years": year_like}


# ---------------------------------------------------------------------------------------------------------------
# 4. Health
# ---------------------------------------------------------------------------------------------------------------
def nightly(con):
    log = subprocess.run(["git", "-C", str(ROOT), "log", "--format=%ad|%s", "--date=iso-strict", "main"],
                         capture_output=True, text=True).stdout.splitlines()
    runs = []
    for line in log:
        d, s = line.split("|", 1)
        m = re.match(r"World engine: (.+) of year (\d+) \(nightly run, (\d+) min\)", s)
        if m:
            runs.append({"date": d[:10], "year": int(m.group(2)), "seasons": m.group(1).count(",") + 1, "minutes": int(m.group(3))})
    steps = defaultdict(dict)
    for r in q(con, "select year, step, sum(seconds) s from runtimes where year >= 1 group by 1, 2"):
        steps[r["year"]][r["step"]] = round(r["s"] / 60, 1)
    calls = q(con, "select year, step, count(*) n, round(avg(prompt_tokens)) ptok, max(prompt_tokens) pmax, round(avg(seconds), 1) sec "
                   "from model_calls group by 1, 2 order by 1")
    return {"runs": sorted(runs, key=lambda r: r["year"]), "steps": steps, "calls": calls}


def growth(con, con1, sizes):
    tables = [r["name"] for r in q(con, "select name from sqlite_master where type = 'table'")]
    try:
        bytes_ = {r["name"]: r["b"] for r in q(con, "select name, sum(pgsize) b from dbstat group by name")}
    except sqlite3.OperationalError:
        bytes_ = {}
    per = {}
    for t in tables:
        cols = [c["name"] for c in q(con, f"pragma table_info({t})")]
        now = q(con, f"select count(*) n from {t}")[0]["n"]
        y1 = q(con1, f"select count(*) n from {t}")[0]["n"] if t in [r["name"] for r in q(con1, "select name from sqlite_master where type='table'")] else 0
        by = {r["year"]: r["n"] for r in q(con, f"select year, count(*) n from {t} where year >= 1 group by 1")} if "year" in cols else {}
        per[t] = {"rows_now": now, "rows_year1": y1, "bytes": bytes_.get(t, 0), "rows_by_year": by}
    pts = sorted(({"t": s["t"], "kb": round(s["bytes"] / 1024), "title": s["title"]} for s in sizes), key=lambda s: s["t"])
    # bytes per Corva year over the last eight years, and a real year ahead (365 nights = 365 Corva years)
    ends = {int(m.group(1)): s["kb"] for s in pts for m in [re.search(r"winter, year (\d+)\)", s["title"])] if m}
    ys = sorted(ends)
    recent = [y for y in ys if y >= ys[-1] - 8]
    slope = (ends[recent[-1]] - ends[recent[0]]) / max(1, recent[-1] - recent[0])
    return {"tables": per, "sizes": pts, "kb_per_year": round(slope), "kb_now": pts[-1]["kb"],
            "projected_kb_in_one_real_year": round(pts[-1]["kb"] + slope * 365)}


def mornings(runs_file):
    """The morning wallpaper: published (the run's 'ok') by 9:00 am Central (15:00 UTC), failures, re-waits."""
    rows_ = json.load(open(runs_file))
    days = defaultdict(list)
    for r in rows_:
        days[r[0]].append(r)
    recs = {p.stem: json.load(open(p)) for p in sorted((ROOT / "daily/mornings").glob("*.json"))}
    out = []
    for d in sorted(set(days) | set(recs)):
        ok = [r for r in days.get(d, []) if r[1] == "ok"]
        published = ok[0][2] if ok else None
        out.append({"day": d, "published_utc": published, "on_time": bool(published and published < "15:00"),
                    "starts": sum(1 for r in days.get(d, []) if r[1] == "started"),
                    "failures": [r[3] for r in days.get(d, []) if r[1] == "failed"],
                    "gpu_minutes": recs.get(d, {}).get("gpu_minutes"), "record_on_main": d in recs})
    return out


# ---------------------------------------------------------------------------------------------------------------
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--now", required=True)
    ap.add_argument("--year1", required=True)
    ap.add_argument("--sizes", required=True)
    ap.add_argument("--mornings", required=True)
    ap.add_argument("--out", default=str(ROOT / "site/audit/audit_2wk.json"))
    args = ap.parse_args()
    from world.tick import load_rules
    R = load_rules()
    con, con1 = ro(args.now), ro(args.year1)
    last = q(con, "select max(year) y from storyteller_proposals")[0]["y"]
    data = {
        "made": datetime.now().isoformat(timespec="minutes"), "state": "after season 49 (winter, year 12)", "last_year": last,
        "timeline": timeline(con, last), "flight": flight(con, con1), "chroniclers": chroniclers(con),
        "factions": {"built": False, "count_by_year": [0] * last, "camp_against_theren": camps(con, last)},
        "feelings_now": feelings_grid(con), "feelings_year1": feelings_grid(con1), "clients": clients_over_time(con),
        "dreams": dreams_and_symbols(con), "population": population(con, last), "proposals": proposals(con, R),
        "interpretation": lean_and_checks(con), "loops": repeats(con), "continuity": continuity(con), "checkers": checkers(con),
        "nightly": nightly(con), "growth": growth(con, con1, json.load(open(args.sizes))), "mornings": mornings(args.mornings),
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(data, indent=1, default=str), encoding="utf-8")
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
