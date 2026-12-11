"""The audit of a fast-forward run (engine v1): the same questions as the two-week audit, plus the new systems.

    python -m world.v1.audit_v1 --db data/world/v1/harness.db --tag 30y

Read-only (the world file is opened with sqlite's mode=ro). Writes docs/audit_v1_<tag>.md (the numbers; the summary and
verdict at its top are written by hand after reading them) and site/audit/audit_v1_<tag>.json (the Audit tab's charts).
Privacy as always: only what Corva knows. The lovers' whereabouts: whether they are known in-world, yes or no.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from world import audit as A
from world.db import ROOT

V1_MAJOR = A.MAJOR | {"succession", "house_ended", "faction_founded", "faction_ended", "faction_merged", "lawsuit", "raid", "duel",
                      "mediation", "truce", "sanction", "betrothal_broken", "festival", "blight", "rumour"}


def q(con, sql, *args):
    return A.q(con, sql, *args)


def by_year(con, sql, last, *args, default=0):
    got = {r["year"]: r["n"] for r in q(con, sql, *args)}
    return [got.get(y, default) for y in range(1, last + 1)]


def vital(con, last):
    """v1's own signs from the winter vital signs of each year."""
    out = {}
    for v in q(con, "select year, stats from vital_signs where season = 'winter' and year >= 1 order by year"):
        out[v["year"]] = json.loads(v["stats"]).get("v1", {})
    return out


def run(db: Path, snap: Path, tag: str, minutes: float | None = None, settings: dict | None = None) -> Path:
    hot_kb = round(db.stat().st_size / 1024)
    from world.v1.archive import merged_copy, shard_dir
    shards = sorted(shard_dir(db).glob(f"{db.stem}_year*.db")) if shard_dir(db).exists() else []
    if shards:      # history in yearly shards: audit a merged copy (the world file itself is untouched)
        db = merged_copy(db, db.with_name(db.stem + "_merged.db"))
    con, con1 = A.ro(str(db)), A.ro(str(snap))
    last = q(con, "select max(year) y from vital_signs")[0]["y"]
    A.MAJOR = V1_MAJOR
    V = vital(con, last)
    Y = list(range(1, last + 1))
    # the season-level flight distribution, every winter
    flight_by_year = {k: [V.get(y, {}).get("flight", {}).get(k, {}).get("holders") for y in Y]
                      for k in ("force", "willing", "plot", "east", "north", "lost", "hidden", "mainland")}
    flight_conf = {k: [V.get(y, {}).get("flight", {}).get(k, {}).get("mean_conf") for y in Y] for k in flight_by_year}
    factions_by_year = [len(V.get(y, {}).get("factions_active", [])) for y in Y]
    faction_members = [sum(f["members"] for f in V.get(y, {}).get("factions_active", [])) for y in Y]
    factions = q(con, "select f.*, p.name leader from factions f left join people p on p.id = f.leader_id order by f.id")
    for f in factions:
        f["members_now"] = q(con, "select count(*) n from faction_members where faction_id = ? and left_year is null", f["id"])[0]["n"]
        f["members_ever"] = q(con, "select count(distinct person_id) n from faction_members where faction_id = ?", f["id"])[0]["n"]
        f["practice"] = (q(con, "select name from practices where faction_id = ? limit 1", f["id"]) or [{"name": None}])[0]["name"]
    ev = lambda kind: by_year(con, "select year, count(*) n from events where kind = ? and year >= 1 group by 1", last, kind)
    economy = {
        "hunger": ev("hunger"), "blights": ev("blight"), "storms": by_year(con, "select year, count(*) n from events where kind = 'weather' "
                                                                            "and facts like '%storm%' group by 1", last),
        "price": [round(sum(x["price"] for x in q(con, "select distinct season, price from market where year = ?", y)) / 4, 2) for y in Y],
        "food_made": [round(q(con, "select coalesce(sum(food_made), 0) s from market where year = ?", y)[0]["s"]) for y in Y],
        "food_need": [round(q(con, "select coalesce(sum(need), 0) s from market where year = ?", y)[0]["s"]) for y in Y],
        "food_bought": [round(q(con, "select coalesce(sum(food_bought), 0) s from market where year = ?", y)[0]["s"]) for y in Y],
        "debts_made": by_year(con, "select since_year year, count(*) n from debts group by 1", last),
        "debts_overdue": ev("debt"),
        "houses_fed_share": [round(q(con, "select avg(fed) a from market where year = ?", y)[0]["a"] or 0, 2) for y in Y],
        "townsfolk": [(q(con, "select count from townsfolk where year = ? and season = 'winter'", y) or [{"count": None}])[0]["count"] for y in Y],
    }
    ladder = {k: ev(k) for k in ("threaten", "accuse", "sanction", "lawsuit", "raid", "duel", "mediation", "truce")}
    ups = defaultdict(int)
    downs = defaultdict(int)
    for p in q(con, "select year, payload from storyteller_proposals where json_extract(payload, '$.ladder') is not null"):
        L = json.loads(p["payload"]).get("ladder") or {}
        (ups if L.get("to") in ("sanction", "lawsuit", "raid", "duel") else downs)[p["year"]] += 1
    refused = Counter(r["rule_broken"] for r in q(con, "select rule_broken from storyteller_proposals where rule_broken in "
                                                       "('repeat cap', 'truce in force', 'no one to marry')"))
    # the longest run of one identical act (same house, actor, family, target) in any 8 seasons
    seq = defaultdict(list)
    for p in q(con, "select house_id, year, season, payload from storyteller_proposals where event_id is not null"):
        pl = json.loads(p["payload"])
        seq[(p["house_id"], pl.get("actor"), pl.get("family"), pl.get("target"))].append(p["year"] * 4 + ["spring", "summer", "autumn", "winter"].index(p["season"]))
    worst = max((sum(1 for t in ts if t0 <= t < t0 + 8) for ts in seq.values() for t0 in ts), default=0)
    pairs = Counter()
    for e in q(con, "select houses from events where kind in ('threaten', 'accuse', 'demand', 'insult', 'rumor', 'sanction', 'lawsuit', 'raid', 'duel')"):
        hs = json.loads(e["houses"])
        if len(hs) >= 2:
            pairs[(hs[0], hs[1])] += 1
    hname = {h["id"]: h["name"] for h in q(con, "select id, name from houses")}
    top_pairs = [{"from": hname[a], "to": hname[b], "acts": n} for (a, b), n in pairs.most_common(5)]
    culture = {"shrines": [dict(r) for r in q(con, "select p.name, x.founded_year from places p left join practices x on x.place_id = p.id and x.kind = 'shrine' where p.kind = 'shrine'")],
               "practices": [dict(r) for r in q(con, "select kind, name, symbol, founded_year, active, faction_id from practices where faction_id is null order by founded_year")],
               "legends": [dict(r) for r in q(con, "select title, year, text from legends where year is not null order by year")],
               "by_year": by_year(con, "select year, count(*) n from events where json_extract(facts, '$.culture') is not null and year >= 1 group by 1", last)}
    beliefs = {"changes_by_year": by_year(con, "select year, count(*) n from belief_changes where year >= 1 group by 1", last),
               "by_cause": Counter(), "forgotten_by_year": by_year(con, "select year, count(*) n from belief_changes where cause like '%forgotten%' and year >= 1 group by 1", last),
               "rumours": ev("rumour")}
    for r in q(con, "select cause, count(*) n from belief_changes group by 1"):
        c = r["cause"].split(" (")[0]
        c = "told by someone" if c.startswith("told by someone") else ("a search found nothing" if c.startswith("a search at") else c)
        beliefs["by_cause"][c] += r["n"]
    beliefs["by_cause"] = beliefs["by_cause"].most_common(12)
    deaths = Counter((r["cause_of_death"] or "?") for r in q(con, "select cause_of_death from people where alive = 0 and died_year >= 1"))
    principals_died = q(con, "select name, died_year, cause_of_death, born_year from people where alive = 0 and died_year >= 1 and tier = 'principal' order by died_year")
    successions = q(con, "select year, text from events where kind = 'succession' order by id")
    sources = defaultdict(Counter)
    for p in q(con, "select year, payload from storyteller_proposals"):
        sources[p["year"]][json.loads(p["payload"]).get("source", "storyteller")] += 1
    # by who proposed: the storyteller model, the policy, culture
    by_src = defaultdict(lambda: {"n": 0, "families": Counter(), "status": Counter(), "ladder": 0, "course": Counter(), "seq": defaultdict(list)})
    for p in q(con, "select house_id, year, season, status, payload, event_id from storyteller_proposals"):
        pl = json.loads(p["payload"])
        src = pl.get("source", "storyteller")
        b = by_src[src]
        b["n"] += 1
        b["families"][pl.get("family") or pl.get("label")] += 1      # v1.2's acts carry a label (afterward), not a family
        b["status"][p["status"]] += 1
        b["ladder"] += bool(pl.get("ladder"))
        if pl.get("course"):
            b["course"][pl["course"]["to"]] += 1
        if p["event_id"] is not None:          # repeats are counted among acts that happened
                b["seq"][(p["house_id"], pl.get("family") or pl.get("label"), str(pl.get("target") or pl.get("target_house")))].append(p["year"] * 4 + ["spring", "summer", "autumn", "winter"].index(p["season"]))
    src_stats = {}
    for src, b in by_src.items():
        worst_key, worst = None, 0
        for k, ts in b["seq"].items():
            if not ts:
                continue
            m = max(sum(1 for t in ts if t0 <= t < t0 + 8) for t0 in ts)
            if m > worst:
                worst_key, worst = k, m
        src_stats[src] = {"n": b["n"], "families": b["families"].most_common(), "threat_share": round(b["families"]["threaten"] / max(1, b["n"]), 3),
                        "hostile_share": round(sum(b["families"][f] for f in ("threaten", "accuse", "demand", "insult", "rumor")) / max(1, b["n"]), 3),
                        "accepted": round((b["status"]["accepted"] + b["status"]["partial"]) / max(1, b["n"]), 2), "status": dict(b["status"]),
                        "ladder_conversions": b["ladder"], "course_changes": dict(b["course"]),
                        "worst_repeat_8_seasons": worst,
                        "worst_repeat": {"house": hname.get(worst_key[0]) if worst_key else None, "family": worst_key[1] if worst_key else None,
                                         "target": (hname.get(int(worst_key[2][1:])) if worst_key and worst_key[2][:1] == "h" and worst_key[2][1:].isdigit()
                                                    else worst_key[2] if worst_key else None)}}
    by_year_src = defaultdict(lambda: Counter())
    for p in q(con, "select year, payload from storyteller_proposals"):
        pl = json.loads(p["payload"])
        if pl.get("source", "storyteller") == "storyteller":
            by_year_src[p["year"]][pl.get("family")] += 1
    clues = q(con, "select year, season, text, facts from events where kind = 'clue' order by id")
    for c in clues:
        c["type"] = json.loads(c.pop("facts")).get("clue")
    legends_by_title = defaultdict(list)
    for l in q(con, "select l.title, l.year, h.name house, l.text from legends l left join houses h on h.id = l.house_id where l.year is not null order by l.id"):
        legends_by_title[l["title"]].append(l)
    works = q(con, "select kind, name, symbol, description, founded_year, active from practices where faction_id is null order by founded_year")
    stepped = q(con, "select year, text from events where kind = 'stepped_back'")
    catches = q(con, "select checker, count(*) n, group_concat(action, '; ') a from checker_catches group by 1")
    scrubbed = q(con, "select year, sum(cast(substr(context, 1, instr(context, ' of') - 1) as int)) n from checker_catches where checker = 'dream scrubber' group by 1")
    data = {
        "kind": "v1_harness", "tag": tag, "settings": settings or {}, "minutes": minutes, "last_year": last, "state": f"after the winter of year {last}",
        "timeline": A.timeline(con, last), "flight": {**A.flight(con, con1), "public_hits": public_hits(con),
                                                       "sealed_years": [r["year"] for r in q(con, "select year from events where sealed = 1 order by year")]},
        "factions": {"built": True, "count_by_year": factions_by_year, "members_by_year": faction_members,
                     "list": [{k: f[k] for k in ("name", "belief", "leader", "founded_year", "dissolved_year", "end_reason", "members_now",
                                                 "members_ever", "parent_id", "merged_into", "practice")} for f in factions],
                     "events": {k: ev(k) for k in ("faction_founded", "faction_ended", "faction_merged", "vigil")}},
        "feelings_now": A.feelings_grid(con), "feelings_year1": A.feelings_grid(con1), "clients": A.clients_over_time(con),
        "dreams": A.dreams_and_symbols(con), "population": A.population(con, last), "proposals": A.proposals(con, A_rules()),
        "proposal_sources": {y: dict(c) for y, c in sorted(sources.items())},
        "interpretation": A.lean_and_checks(con), "loops": A.repeats(con), "continuity": A.continuity(con), "checkers": A.checkers(con),
        "catches": catches, "scrubbed_by_year": {r["year"]: r["n"] for r in scrubbed},
        "by_source": src_stats, "storyteller_families_by_year": {y: dict(c) for y, c in sorted(by_year_src.items())},
        "clues": clues, "legends_by_title": legends_by_title, "works": works, "stepped_back": stepped,
        "v1": {"flight_by_year": flight_by_year, "flight_conf_by_year": flight_conf, "economy": economy, "ladder": ladder,
               "ladder_up": [ups.get(y, 0) for y in Y], "ladder_down": [downs.get(y, 0) for y in Y], "refused": dict(refused),
               "worst_identical_repeat_in_8_seasons": worst, "top_feuds": top_pairs, "culture": culture, "beliefs": beliefs,
               "deaths_by_cause": deaths.most_common(), "principals_died": principals_died, "successions": successions,
               "weddings_from_betrothal": q(con, "select count(*) n from events where kind = 'wedding' and facts like '%from_betrothal%'")[0]["n"],
               "betrothals": q(con, "select count(*) n from events where kind = 'marriage' and text like '%are to be married%'")[0]["n"],
               "runtime_by_year": [round(q(con, "select coalesce(sum(seconds), 0) s from runtimes where year = ?", y)[0]["s"] / 60, 2) for y in Y],
               "steps": {r["step"]: round(r["s"] / 60, 1) for r in q(con, "select step, sum(seconds) s from runtimes where year >= 1 group by 1 order by 2 desc")},
               "rows_by_table": {t["name"]: q(con, f"select count(*) n from {t['name']}")[0]["n"] for t in q(con, "select name from sqlite_master where type = 'table'")},
               "db_kb": round(db.stat().st_size / 1024), "hot_kb": hot_kb,
               "shards": [{"name": x.name, "kb": round(x.stat().st_size / 1024)} for x in shards]},
    }
    out = ROOT / f"site/audit/audit_v1_{tag}.json"
    out.write_text(json.dumps(data, indent=1, default=str), encoding="utf-8")
    md = ROOT / f"docs/audit_v1_{tag}.md"
    md.write_text(markdown(data), encoding="utf-8")
    print(f"wrote {out.relative_to(ROOT)} and {md.relative_to(ROOT)}")
    return md


def public_hits(con) -> int:
    """Has the hidden place become known in-world: a PUBLIC event that a trace was found, or a revelation? (A rumour or a
    belief that happens to name the right place is a guess, not knowledge; it is not tested, so this audit never says
    which guess is right.)"""
    return q(con, "select count(*) n from events where sealed = 0 and (json_extract(facts, '$.found') = 'a trace' or kind = 'revelation')")[0]["n"]


def A_rules():
    from world.tick import load_rules
    return load_rules()


def markdown(d) -> str:
    last = d["last_year"]
    Y = list(range(1, last + 1))
    v = d["v1"]
    L = []
    w = L.append
    w(f"# Engine v1: {last}-year fast-forward audit ({d['tag']})\n")
    w(f"*Generated by `world/v1/audit_v1.py` from the harness world (read-only). Settings: {json.dumps(d['settings'])}; "
      f"run time {d['minutes']} min. Only what Corva knows is reported.*\n")
    w("<!-- SUMMARY -->\n")
    w("## 1. The story so far\n")
    fl = d["flight"]
    public = fl.get("public_hits", 0)
    w(f"**Have the lovers' true whereabouts become known in-world? {'Yes' if public else 'No'}.** No public event, belief, "
      f"chronicle, drive or proposal carries them. {fl['searches']} searches were made; "
      + (f"{fl['sealed_events']} of them found a trace, privately: the finders told no one (sealed events, in years "
         f"{', '.join(str(y) for y in fl.get('sealed_years', []))}; where, and who, stays sealed). " if fl["sealed_events"] else "none found a trace. ")
      + f"{fl['confessions']} confessions were made.\n")
    w("Beliefs about the Flight, holders each winter (living people in Corva):\n")
    w("| View | " + " | ".join(f"y{y}" for y in Y[::3]) + " |")
    w("|---|" + "---:|" * len(Y[::3]))
    texts = {"force": "carried off against her will", "willing": "left of her own will", "plot": "Theren arranged it",
             "east": "sailed east", "north": "northern road", "lost": "lost at sea", "hidden": "hiding on the island", "mainland": "the mainland"}
    for k, vals in v["flight_by_year"].items():
        w(f"| {texts[k]} | " + " | ".join(str(vals[i - 1] if vals[i - 1] is not None else "–") for i in Y[::3]) + " |")
    w("\n### Timeline of major events\n")
    w("| Year | Major events (public record) | Feud of the year |")
    w("|---|---|---|")
    for t in d["timeline"]:
        evs = [e for e in t["events"] if e["kind"] not in ("rumour", "blight", "festival", "coming_of_age")]
        txt = "; ".join(e["text"].rstrip(".") for e in evs[:14]) + (f" … (+{len(evs) - 14})" if len(evs) > 14 else "")
        feud = ", ".join(f"{'–'.join(f['houses'])} ({f['threats']})" for f in t["feud"][:1]) or "—"
        w(f"| {t['year']} | {txt.replace('|', '/')} | {feud} |")
    w("\n### Factions\n")
    w("| Faction | Members say | Leader (last) | Founded | Ended | Members now / ever | Practice |")
    w("|---|---|---|---:|---|---:|---|")
    for f in d["factions"]["list"]:
        end = "merged" if f["merged_into"] else (f"y{f['dissolved_year']} ({f['end_reason']})" if f["dissolved_year"] else "active")
        w(f"| {f['name']} | {f['belief']} | {f['leader']} | {f['founded_year']} | {end} | {f['members_now']} / {f['members_ever']} | {f['practice'] or '—'} |")
    w("\n### Culture: shrines, customs, festivals, legends\n")
    for p in v["culture"]["practices"]:
        w(f"- year {p['founded_year']}: {p['kind']}: {p['name']}" + ("" if p["active"] else " (lapsed)"))
    for l in v["culture"]["legends"]:
        w(f"- year {l['year']}: legend: **{l['title']}**: {l['text']}")
    w("\n### House standings\n")
    H = A.HOUSES
    for label, g in (("year 1", d["feelings_year1"]), (f"year {last}", d["feelings_now"])):
        vals = [x for x in g.values() if x is not None]
        w(f"- Feelings, {label}: {len(vals)} pairs with any feeling; {sum(x > 0.1 for x in vals)} warm (> +0.1); "
          f"{sum(x <= -0.5 for x in vals)} at −0.5 or colder.")
    w("\n| House | " + " | ".join(f"y{y}" for y in [0] + Y[4::5]) + " |")
    w("|---|" + "---:|" * (1 + len(Y[4::5])))
    for h in H + ["(unattached)"]:
        c = d["clients"].get(h, {})
        w(f"| {h} | " + " | ".join(f"{c[str(y)]['count']} ({c[str(y)]['loyalty']:.2f})" if str(y) in c else (f"{c[y]['count']} ({c[y]['loyalty']:.2f})" if y in c else "–") for y in [0] + Y[4::5]) + " |")
    w("\n## 2. Vital signs\n")
    w("| Year | Principals | Side | Births | Deaths | Promotions | Weddings | Factions | Proposals | Accepted | Threat share | Ladder up / down | Hunger | Price |")
    w("|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|")
    for i, y in enumerate(Y):
        p = d["population"][y] if y < len(d["population"]) else {}
        pr = next((x for x in d["proposals"] if x["year"] == y), {"count": 0, "acceptance": 0, "families": {}})
        thr = pr["families"].get("threaten", 0) / max(1, pr["count"])
        w(f"| {y} | {p.get('principals')} | {p.get('side')} | {p.get('births')} | {p.get('deaths')} | {p.get('promotions')} | {p.get('weddings')} | "
          f"{d['factions']['count_by_year'][i]} | {pr['count']} | {pr['acceptance']:.0%} | {thr:.0%} | {v['ladder_up'][i]} / {v['ladder_down'][i]} | "
          f"{v['economy']['hunger'][i]} | {v['economy']['price'][i]} |")
    fams = Counter()
    for x in d["proposals"]:
        fams.update(x["families"])
    tot = sum(fams.values())
    w(f"\nAction mix over all years ({tot} proposals): " + ", ".join(f"{k} {n / tot:.0%}" for k, n in fams.most_common(14)) + ".")
    w(f"\nProposals by source: " + ", ".join(f"{k} {n}" for k, n in sum((Counter(s) for s in d["proposal_sources"].values()), Counter()).items()) + ".")
    w(f"\nThe worst identical repeat (same house, actor, act, target) in any 8 seasons: **{v['worst_identical_repeat_in_8_seasons']}** "
      f"(v0: Solenne threatened Corvane 31 times in 12 years). Refused before the roll: {v['refused']}.")
    w("\nHostile acts, top five pairs over all years: " + "; ".join(f"{p['from']} → {p['to']} ({p['acts']})" for p in v["top_feuds"]) + ".")
    w("\nDeaths by cause: " + ", ".join(f"{c} {n}" for c, n in v["deaths_by_cause"]) + ".")
    w(f"\nPrincipals who died: {len(v['principals_died'])}; successions: {len(v['successions'])}; weddings from betrothals: "
      f"{v['weddings_from_betrothal']} (betrothals agreed between houses: {v['betrothals']}).")
    w("\nBelief changes per year: " + ", ".join(str(n) for n in v["beliefs"]["changes_by_year"]) + ". By cause: "
      + ", ".join(f"{c} {n}" for c, n in v["beliefs"]["by_cause"]) + ".")
    w(f"\nCulture works per year: {v['culture']['by_year']}. Symbols: the ten most frequent: "
      + ", ".join(f"{s} {n}" for s, n in d["dreams"]["top_symbols"]) + ".")
    w("\n### Who proposed what\n")
    w("| Source | Proposals | Accepted | Threat share | Hostile words share | Worst identical repeat in 8 seasons | Ladder conversions | Course changes |")
    w("|---|---:|---:|---:|---:|---|---:|---|")
    for src, b in sorted(d["by_source"].items(), key=lambda kv: -kv[1]["n"]):
        wr = b["worst_repeat"]
        w(f"| {src} | {b['n']} | {b['accepted']:.0%} | {b['threat_share']:.0%} | {b['hostile_share']:.0%} | {b['worst_repeat_8_seasons']} "
          f"({wr['house']}: {wr['family']} → {wr['target']}) | {b['ladder_conversions']} | {b['course_changes'] or '—'} |")
    st = d["by_source"].get("storyteller")
    if st:
        tot = st["n"]
        w(f"\nThe storyteller's own action mix ({tot} proposals): " + ", ".join(f"{k} {n / tot:.0%}" for k, n in st["families"][:16]) + ".")
    w("\n### Clues about the lovers (public: what Corva learned)\n")
    for c in d["clues"]:
        w(f"- year {c['year']}, {c['season']} ({c['type']}): {c['text']}")
    if not d["clues"]:
        w("- none surfaced.")
    w("\n### Legends, as each house tells them\n")
    for title, vs in d["legends_by_title"].items():
        w(f"**{title}** (year {vs[0]['year']})\n")
        for v_ in vs:
            w(f"- *House {v_['house']}:* {v_['text']}")
        w("")
    w("### Shrines, customs and festivals, each described\n")
    for x in d["works"]:
        w(f"- year {x['founded_year']}, {x['kind']} ({x['symbol']}): {x['description'] or x['name']}")
    if d["stepped_back"]:
        w("\nPrincipals who stepped back to keep within the cap: " + "; ".join(f"year {x['year']}: {x['text']}" for x in d["stepped_back"]) + ".")
    w("\n## 3. Continuity and data quality\n")
    c = d["continuity"]
    w(f"- Dead people acting: {len(c['dead_acting'])}; drives of the dead: {c['drives_of_the_dead']}; alive-flag mismatches: {c['alive_flag_mismatch']}.")
    w(f"- Ages: oldest alive {c['ages']['oldest_alive']}; over 100: {c['ages']['over_100']}; parent under 15 at a birth: "
      f"{len(c['ages']['parent_under_15'])}; mother over 50: {len(c['ages']['mother_over_50'])}.")
    w(f"- Family ties: {json.dumps(c['ties'])}.")
    w(f"- Events naming nonexistent people / places / houses: {c['events_missing_person']} / {c['events_missing_place']} / {c['events_missing_house']}.")
    w(f"- Duplicate names: {c['duplicate_names'] or 'none'}.")
    w(f"- Chronicle claims leaked into facts: {c['chronicle_leaks']}.")
    w(f"- Drives that are not drives (dream text): {c['drives_not_drives']['n']} of {c['drives_not_drives']['of']}.")
    w(f"- Checker catches (logged): " + "; ".join(f"{x['checker']}: {x['n']} records" for x in d["catches"]) + ".")
    w(f"- Out-of-world words left in published chronicles: {sum(x['words_left'] for x in d['checkers']['chronicles'])}; "
      f"chronicles with calendar years: {d['checkers']['chronicles_with_calendar_years']}.")
    w("\n## 4. Health (the harness)\n")
    w(f"- Run time: {d['minutes']} min for {last} years. Minutes per year: " + ", ".join(str(x) for x in v["runtime_by_year"]) + ".")
    w("- Time per step (all years, minutes): " + ", ".join(f"{k} {m}" for k, m in v["steps"].items()) + ".")
    w(f"- Incremental state: the hot world file is {v['hot_kb']} KB after {last} years, with {len(v['shards'])} yearly history shards "
      f"(written once each; {sum(x['kb'] for x in v['shards'])} KB in all, about {round(sum(x['kb'] for x in v['shards']) / max(1, len(v['shards'])))} KB a year).")
    w(f"- World file: {v['db_kb']} KB after {last} years (hot file and shards together). Rows: " + ", ".join(f"{k} {n}" for k, n in sorted(v["rows_by_table"].items(), key=lambda kv: -kv[1])[:10]) + ".")
    return "\n".join(L) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default="data/world/v1/harness.db")
    ap.add_argument("--tag", default="30y")
    args = ap.parse_args()
    db = (ROOT / args.db).resolve()
    run(db, db.with_name(db.stem + "_year1.db"), args.tag)


if __name__ == "__main__":
    main()
