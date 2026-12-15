"""The season log for engine v1.2 (the nightly): the engine's side of one season, written to the timeline's docs folder.

What it shows: the record (public events only), each house's strategy, every act the storyteller proposed with its
effects and what the world made of it (first try and second try), the dream readings' count, the runtime per step and
the vital signs. What it never shows: private memories, sealed facts or sealed events, or where any search found
anything (a search is shown as made; the city heard "no trace" either way).
"""

from __future__ import annotations

import json
from pathlib import Path

from world.db import one, rows


def _name(con, ref) -> str:
    ref = str(ref or "")
    if ref[:1] == "p" and ref[1:].isdigit():
        r = one(con, "select name from people where id = ?", int(ref[1:]))
        return r["name"] if r else ref
    if ref[:1] in "hc" and ref[1:].isdigit():
        r = one(con, "select name from houses where id = ?", int(ref[1:]))
        return (f"House {r['name']}" if ref[0] == "h" else f"House {r['name']}'s clients") if r else ref
    return "" if ref in ("none", "None") else ref


def _effects(e: list) -> str:
    out = []
    for x in e or []:
        t = x.get("type")
        if t == "search":
            out.append("search")
        elif t in ("relation", "claim", "standing", "evidence"):
            out.append(f"{t} {float(x.get('amount') or 0):+.2f}")
        elif t == "transfer":
            out.append(f"transfer {x.get('amount')} {x.get('resource')}")
        else:
            out.append(str(t))
    return ", ".join(out)


def write(con, docs: Path, year: int, season: str, tick: int, stats: dict) -> Path:
    v1 = stats.get("v1", {})
    lines = [f"# Season {tick} log: {season}, year {year} (world engine v1.2)", "",
             "The engine's side of the season: what each house attempted, what the world made of it, and how long it took. "
             "(Never shown here: private truths, the sealed location, sealed events, or what any search turned up.)", "",
             "## The record", ""]
    evs = rows(con, "select text from events where year = ? and season = ? and sealed = 0 order by id", year, season)
    lines += [f"- {e['text']}" for e in evs] or ["- Nothing was recorded."]
    props = rows(con, "select s.*, h.name house from storyteller_proposals s join houses h on h.id = s.house_id "
                      "where s.tick = ? and s.kind = 'act' order by s.id", tick)
    pl = v1.get("planting")
    if pl:      # the creator's planting this week: what went in, or why it was refused (never what it means)
        lines += ["", "## The creator's planting", ""]
        if pl["status"] == "planted":
            who = pl.get("finder") or pl.get("person") or pl.get("dreamer")
            lines += [f"Planted: a {pl['kind']}" + (f" at {pl['place']}" if pl.get("place") else "") + (f" ({who})" if who else "") + "."]
        else:
            lines += [f"Not planted: {pl.get('reason')}. Nothing went into the world; fix it in world/plantings.yaml for next week."]
    songs = rows(con, "select s.text, l.title, h.name house from legend_songs s join legends l on l.id = s.legend_id "
                      "left join houses h on h.id = l.house_id where s.year = ? and s.season = ? order by s.id", year, season) \
        if one(con, "select 1 from sqlite_master where name = 'legend_songs'") else []
    if songs:      # run 5's verses for the season's new legends
        lines += ["", "## Songs of the new legends", ""]
        for sg in songs:
            lines += [f"**{sg['title']}**" + (f" (as House {sg['house']} sings it)" if sg["house"] else ""), ""]
            lines += [f"> {ln}" if ln.strip() else ">" for ln in sg["text"].splitlines()] + [""]
    lines += ["", "## Each house's strategy this season", ""]
    seen = set()
    for p in props:
        st = json.loads(p["payload"]).get("strategy", "") if p["payload"] else ""
        if p["house"] not in seen and st:
            seen.add(p["house"])
            lines.append(f"- **{p['house']}:** {st}")
    lines += ["", "## Acts", "", f"Acts proposed: {len(props)}. First try: " + ", ".join(f"{k} {v}" for k, v in (v1.get("acts") or {}).items())
              + ". Asked again (refused acts, told why and what would get through): " + (", ".join(f"{k} {v}" for k, v in (v1.get("acts_second_try") or {}).items()) or "none")
              + "".join(f"; try {k.rsplit('_', 1)[-1]}: " + ", ".join(f"{a} {b}" for a, b in v.items()) for k, v in v1.items() if k.startswith("acts_try_")) + ".",
              *([f"Follow-through: of {ft['proposed']} acts first proposed, {ft['happened_first_try']} happened at once and {ft['happened']} in the end "
                 f"(the rest refused even when asked again); {ft['harm']} hurt someone."] if (ft := v1.get("follow_through")) else []), "",
              "| House | Actor | Act | Effects | Try | Status | The engine's reason |", "|---|---|---|---|---|---|---|"]
    for p in props:
        x = json.loads(p["payload"] or "{}")
        searched = any(e.get("type") == "search" for e in x.get("effects") or [])
        status = "searched" if searched and p["status"] in ("accepted", "partial", "failed") else p["status"]
        reason = "" if searched and status == "searched" else (p["reason"] or "") + (f" (`{p['rule_broken']}`)" if p["rule_broken"] else "")
        cell = lambda s: str(s or "").replace("|", "/").replace("\n", " ")
        lines.append(f"| {p['house']} | {cell(_name(con, x.get('actor')))} | {cell(p['wording'])[:220]} | {cell(_effects(x.get('effects')))} | "
                     f"{({1: '1st', 2: '2nd', 3: '3rd'}).get(x.get('try') or (2 if x.get('second_try') else 1), 'later')} | **{status}** | {cell(reason)} |")
    rt = rows(con, "select step, seconds, calls from runtimes where year = ? and season = ?", year, season)
    lines += ["", "## Runtime", "", "| Step | Seconds | Model calls |", "|---|---:|---:|"]
    lines += [f"| {r['step']} | {r['seconds']:.0f} | {r['calls']} |" for r in rt]
    lines += [f"| **total** | **{sum(r['seconds'] for r in rt):.0f}** | **{sum(r['calls'] for r in rt)}** |"]
    safe = {k: v for k, v in stats.items() if k not in ("runtime",)}
    lines += ["", "## Vital signs", "", "```json", json.dumps(safe, indent=1, default=str), "```", ""]
    docs.mkdir(parents=True, exist_ok=True)
    path = docs / f"season{tick}_log.md"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path
