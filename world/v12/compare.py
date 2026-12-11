"""Compare two 10-year full-storyteller runs: engine v1 (labelled actions) and v1.2 (prose acts and effects). Read-only.

    python -m world.v12.compare --v1 data/world/v1/full10.db --v12 data/world/v12/full10.db

Writes docs/compare_v1_v12.md and site/audit/compare_v1_v12.json. Only the storyteller's own acts are compared:
  variety     distinct acts: the storyteller's acts embedded (v1: its action name, target and reason; v1.2: its prose) and
              grouped greedily at cosine >= 0.80; distinct groups per 100 acts, and the spread of labels (entropy)
  repeats     the most acts by one house at one target that are alike (cosine >= 0.82) within 8 seasons, among acts
              that happened
  hostility   v1: share of acts in hostile families; v1.2: share whose effects' net hostility is above 0 (and the
              share labelled as threats, for both, from the same label prototypes)
  runtime     minutes per simulated season, in all and in the model steps
"""

from __future__ import annotations

import argparse
import json
import math
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from world.db import ROOT

HOSTILE = {"threaten", "accuse", "demand", "insult", "rumor", "sanction", "lawsuit", "raid", "duel"}
SEASONS = ["spring", "summer", "autumn", "winter"]


def ro(p):
    con = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    return con


def acts(con, version):
    out = []
    names = {h["id"]: h["name"] for h in con.execute("select id, name from houses")}
    for p in con.execute("select * from storyteller_proposals order by id"):
        pl = json.loads(p["payload"])
        if pl.get("source", "storyteller") != "storyteller":
            continue
        if version == "v1":
            t = str(pl.get("target") or "")
            tname = names.get(int(t[1:])) if t[:1] == "h" and t[1:].isdigit() else ""
            text = f"{pl.get('kind_as_proposed') or p['kind']} {('House ' + tname) if tname else ''}: {pl.get('why') or ''}"
            target = int(t[1:]) if t[:1] == "h" and t[1:].isdigit() else None
            if t[:1] == "p" and t[1:].isdigit():
                m = con.execute("select house_id from house_members where person_id = ? order by id desc limit 1", (int(t[1:]),)).fetchone()
                target = m[0] if m else None
            hostile = pl.get("family") in HOSTILE
            fam = pl.get("family")
        else:
            text = pl.get("prose", "")
            target = pl.get("target_house")
            hostile = (pl.get("hostility") or 0) > 0.3        # clearly hostile (mild prying, +0.15, is not counted)
            fam = pl.get("label")
        out.append({"house": p["house_id"], "t": p["year"] * 4 + SEASONS.index(p["season"]), "text": text, "target": target,
                    "hostile": hostile, "happened": p["event_id"] is not None, "status": p["status"], "family": fam,
                    "hostility": pl.get("hostility"), "rule": p["rule_broken"]})
    return out


def clusters(vecs, thr=0.80) -> int:
    reps = []
    for v in vecs:
        if not reps or max(float(v @ r) for r in reps) < thr:
            reps.append(v)
    return len(reps)


def entropy(c: Counter) -> float:
    n = sum(c.values())
    return round(-sum((k / n) * math.log2(k / n) for k in c.values() if k), 2) if n else 0.0


def worst_repeat(A, vecs, thr=0.82):
    worst, ex = 0, ""
    by = defaultdict(list)
    for a, v in zip(A, vecs):
        if a["happened"]:
            by[(a["house"], a["target"])].append((a["t"], v, a["text"]))
    for k, xs in by.items():
        for t0, v0, tx in xs:
            n = sum(1 for t, v, _ in xs if t0 <= t < t0 + 8 and float(v @ v0) >= thr)
            if n > worst:
                worst, ex = n, tx
    return worst, ex


def run(v1db: Path, v12db: Path, labels=("v1", "v1.2"), kinds=("v1", "v12"), name="v1_v12") -> dict:
    from engine.memory.embed import embed
    from world.v12.labels import label_all
    out = {}
    for ver, db, kind in ((labels[0], v1db, kinds[0]), (labels[1], v12db, kinds[1])):
        con = ro(db)
        A = acts(con, kind)
        vecs = embed([a["text"] for a in A]) if A else np.zeros((0, 384))
        labs = label_all([a["text"] for a in A])          # the same label prototypes for both
        seasons = con.execute("select count(*) from vital_signs").fetchone()[0]
        rt = {r["step"]: r["s"] for r in con.execute("select step, sum(seconds) s from runtimes group by 1")}
        total = sum(rt.values())
        model = sum(v for k, v in rt.items() if k in ("storyteller proposals", "effect extraction and validation", "interpretations"))
        w, ex = worst_repeat(A, vecs)
        out[ver] = {
            "acts": len(A), "seasons": seasons, "happened": sum(a["happened"] for a in A),
            "distinct_groups": clusters(list(vecs)), "distinct_per_100": round(100 * clusters(list(vecs)) / max(1, len(A)), 1),
            "label_entropy_bits": entropy(Counter(labs)), "labels": Counter(labs).most_common(),
            "threat_label_share": round(sum(l == "threaten" for l in labs) / max(1, len(A)), 3),
            "hostile_share": round(sum(a["hostile"] for a in A) / max(1, len(A)), 3),
            "worst_repeat_8_seasons": w, "worst_repeat_example": ex[:160],
            "refused": Counter(a["rule"] for a in A if a["rule"]).most_common(8),
            "minutes_per_season": round(total / 60 / max(1, seasons), 2), "model_minutes_per_season": round(model / 60 / max(1, seasons), 2),
            "deaths_by_violence": con.execute("select count(*) from people where cause_of_death like '%hands of%' or cause_of_death like '%raid%' "
                                              "or cause_of_death like '%duel%'").fetchone()[0],
            "sample": [a["text"][:200] for a in A[:: max(1, len(A) // 12)]][:12],
        }
        effects = Counter()
        for p in con.execute("select payload from storyteller_proposals where kind = 'act' and event_id is not null"):
            for e in json.loads(p["payload"]).get("effects") or []:
                effects[e.get("type")] += 1
        out[ver]["effect_mix"] = effects.most_common()
        out[ver]["second_tries"] = con.execute("select count(*) from storyteller_proposals where json_extract(payload, '$.second_try') = 1").fetchone()[0]
        out[ver]["fallback_extracts"] = con.execute("select count(*) from storyteller_proposals where json_extract(payload, '$.fallback_extract') = 1").fetchone()[0]
        out[ver]["repaired"] = con.execute("select count(*) from storyteller_proposals where json_array_length(json_extract(payload, '$.repairs')) > 0").fetchone()[0]
        if kind == "v12":
            hs = [a["hostility"] for a in A if a["hostility"] is not None]
            out[ver]["mean_net_hostility"] = round(sum(hs) / max(1, len(hs)), 2)
            out[ver]["friendly_share"] = round(sum(1 for x in hs if x < 0) / max(1, len(A)), 3)
    (ROOT / f"site/audit/compare_{name}.json").write_text(json.dumps(out, indent=1, default=str))
    L = [f"# {labels[0]} vs {labels[1]}: the full storyteller", "",
         "*`world/v12/compare.py`, read-only. Only the storyteller's own acts. Labels come from the same prototypes for both "
         "(world/v12/labels.py), assigned afterward; v1.2's storyteller never saw a category.*", "",
         f"| | {labels[0]} | {labels[1]} |", "|---|---:|---:|"]
    a, b = out[labels[0]], out[labels[1]]
    rows_ = [("Storyteller acts", "acts"), ("…that happened", "happened"), ("Distinct acts (embedding groups)", "distinct_groups"),
             ("Distinct per 100 acts", "distinct_per_100"), ("Spread of labels (bits)", "label_entropy_bits"),
             ("Worst repeat: alike acts, one house at one target, 8 seasons", "worst_repeat_8_seasons"),
             ("Hostile share", "hostile_share"), ("Labelled as threats", "threat_label_share"),
             ("Deaths by violence", "deaths_by_violence"), ("Minutes per season", "minutes_per_season"),
             ("…of which the models", "model_minutes_per_season")]
    for label, k in rows_:
        fa, fb = a.get(k), b.get(k)
        f = (lambda x: f"{x:.0%}") if k.endswith("share") else str
        L.append(f"| {label} | {f(fa)} | {f(fb)} |")
    L += ["", f"{labels[1]}: mean net hostility of an act {b.get('mean_net_hostility')}; friendly acts {b.get('friendly_share', 0):.0%}.",
          f"Effect mix (effects of acts that happened): {labels[0]}: {a['effect_mix']}; {labels[1]}: {b['effect_mix']}.",
          f"Second tries after a refusal: {a['second_tries']} / {b['second_tries']}; acts whose own effects were unusable and were read again by the extractor: {a.get('fallback_extracts', 0)} / {b.get('fallback_extracts', 0)}; acts repaired (ids to names, outcomes cut): {a['repaired']} / {b['repaired']}.", "",
          "**Labels (afterward):**", "", f"- {labels[0]}: " + ", ".join(f"{k} {n}" for k, n in a["labels"][:12]),
          f"- {labels[1]}: " + ", ".join(f"{k} {n}" for k, n in b["labels"][:12]), "",
          "**Refused, and why:**", "", f"- {labels[0]}: {a['refused']}", f"- {labels[1]}: {b['refused']}", "",
          f"**Worst repeat.** {labels[0]}: \"{a['worst_repeat_example']}\". {labels[1]}: \"{b['worst_repeat_example']}\".", "",
          f"**A sample of {labels[0]}'s acts, verbatim:**", ""] + [f"- {s}" for s in a["sample"]] + [
          "", f"**A sample of {labels[1]}'s acts, verbatim:**", ""] + [f"- {s}" for s in b["sample"]]
    (ROOT / f"docs/compare_{name}.md").write_text("\n".join(L) + "\n")
    print(f"wrote docs/compare_{name}.md")
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", "--v1", dest="a", default="data/world/v1/full10_merged.db")
    ap.add_argument("--b", "--v12", dest="b", default="data/world/v12/full10_merged.db")
    ap.add_argument("--a_label", default="v1")
    ap.add_argument("--b_label", default="v1.2")
    ap.add_argument("--a_kind", default="v1")
    ap.add_argument("--b_kind", default="v12")
    ap.add_argument("--name", default="v1_v12")
    a = ap.parse_args()
    run(ROOT / a.a, ROOT / a.b, (a.a_label, a.b_label), (a.a_kind, a.b_kind), a.name)
