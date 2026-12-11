"""The storyteller's memory (engine v1): relevance, not recency.

v0 gave the storyteller the last eight events and trimmed the rest away, so after year 1 it never saw the city's older
history (the audit: the prompt sat pinned at its budget, and the same moves came round forever). v1 keeps an embedding
of every public event, legend, custom and faction (all-MiniLM-L6-v2, 384 numbers each, stored once in `embeddings`),
and for each house asks: what in all of Corva's history is most like what this house's people want now (their drives,
their feuds, their factions)? It gives the storyteller the few most recent events, plus the most relevant older ones,
whatever their age, with their year; and the house's feuds with where each stands on the escalation ladder.
"""

from __future__ import annotations

import numpy as np

from world.db import rows

SKIP = ("hunger", "weather", "rumour")     # common and dull: not worth remembering one by one


def _embed(texts):
    from engine.memory.embed import embed
    return embed(texts)


def index(con) -> int:
    """Embed everything public that has no embedding yet (a season adds a few dozen; seconds)."""
    have = {(r["kind"], r["ref_id"]) for r in rows(con, "select kind, ref_id from embeddings")}
    todo = []
    for e in rows(con, "select id, year, season, text, kind from events where sealed = 0"):
        if e["kind"] not in SKIP and ("event", str(e["id"])) not in have:
            todo.append(("event", str(e["id"]), e["text"]))
    for l in rows(con, "select id, title, text from legends"):
        if ("legend", str(l["id"])) not in have:
            todo.append(("legend", str(l["id"]), f"{l['title']}: {l['text']}"))
    for p in rows(con, "select id, name, kind from practices"):
        if ("practice", str(p["id"])) not in have:
            todo.append(("practice", str(p["id"]), f"{p['kind']}: {p['name']}"))
    for f in rows(con, "select id, name, belief from factions"):
        if ("faction", str(f["id"])) not in have:
            todo.append(("faction", str(f["id"]), f"{f['name']}, who say: {f['belief']}"))
    for i in range(0, len(todo), 256):
        chunk = todo[i:i + 256]
        vecs = _embed([t for _, _, t in chunk])
        con.executemany("insert into embeddings (kind, ref_id, vec) values (?, ?, ?)",
                        [(k, ref, v.astype(np.float32).tobytes()) for (k, ref, _), v in zip(chunk, vecs)])
    return len(todo)


class Memory:
    """All embeddings in memory for one season's retrieval."""
    def __init__(self, con):
        self.refs, mats = [], []
        for r in rows(con, "select kind, ref_id, vec from embeddings"):
            self.refs.append((r["kind"], r["ref_id"]))
            mats.append(np.frombuffer(r["vec"], dtype=np.float32))
        self.M = np.vstack(mats) if mats else np.zeros((0, 384), dtype=np.float32)
        self.con = con

    def relevant(self, query: str, k: int, exclude_events: set[int], house_id: int | None = None) -> list[dict]:
        if not len(self.refs):
            return []
        q = _embed([query])[0].astype(np.float32)
        sims = self.M @ q
        order = np.argsort(-sims)
        out = []
        for i in order[: 6 * k]:
            kind, ref = self.refs[i]
            if kind == "event":
                if int(ref) in exclude_events:
                    continue
                e = rows(self.con, "select year, season, text, houses from events where id = ?", int(ref))
                if not e:
                    continue
                e = e[0]
                bonus = 0.08 if house_id is not None and f"{house_id}" in e["houses"].strip("[]").split(", ") else 0.0
                out.append({"score": float(sims[i]) + bonus, "line": f"(year {e['year']}, {e['season']}) {e['text']}"})
            elif kind == "legend":
                l = rows(self.con, "select title, text from legends where id = ?", int(ref))
                if l:
                    out.append({"score": float(sims[i]), "line": f"(a legend) {l[0]['title']}: {l[0]['text'][:180]}"})
            elif kind == "practice":
                p = rows(self.con, "select name, kind, active from practices where id = ?", int(ref))
                if p and p[0]["active"]:
                    out.append({"score": float(sims[i]), "line": f"(a {p[0]['kind']} of Corva) {p[0]['name']}"})
            elif kind == "faction":
                f = rows(self.con, "select name, belief, dissolved_year from factions where id = ?", int(ref))
                if f and f[0]["dissolved_year"] is None:
                    out.append({"score": float(sims[i]), "line": f"(a faction) {f[0]['name']}, who say: {f[0]['belief']}"})
        out.sort(key=lambda x: -x["score"])
        return out[:k]


def history_lines(con, mem: Memory, h, drives_text: str, year, season, recent_n=3, relevant_n=6) -> list[str]:
    recent = rows(con, "select id, year, season, text from events where sealed = 0 and kind not in ('hunger', 'weather') "
                       "order by id desc limit ?", recent_n)
    lines = [f"(year {e['year']}, {e['season']}) {e['text']}" for e in recent[::-1]]
    rel = mem.relevant(f"House {h['name']}. {drives_text}", relevant_n, {e["id"] for e in recent}, h["id"])
    return lines, [x["line"] for x in rel]
