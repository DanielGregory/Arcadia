"""Belief dynamics (engine v1, PROPOSED rates in config/rules_v1.yaml beliefs_v1). Meaning lives only in beliefs: the
engine never decides what the Flight was; it only moves how sure each person is of what they believe, and why.

Each season:
  evidence  this season's public events move the confidence of the views they bear on: a search that finds nothing at
            a place weakens "they went there" for everyone who hears of it; an accusation or a verdict against a house
            strengthens the views that blame it (or, ruled for it, weakens them); a confession before the city makes
            people surer of the confessor's house's guilt; storms make "lost at sea" easier to believe. Rumours come
            through the town now and then (a fisherman's sail, a traveller's tale): new views arrive with them.
  contact   everyone talks to a few people: family, their house, their faction, the market, and the whole city at a
            festival. Each listener is pulled toward the speaker's view by trust (the tie, how the listener's house
            feels about the speaker's, the listener's openness and suspicion); rival views in the same question weaken.
  fade      what nobody reinforces fades; a belief that fades below a floor is forgotten
  inherit   at coming of age, a child takes up their parents' views, more faintly
Every change of at least 0.02, every new belief and every forgotten one is logged (belief_changes) with its cause.

The two questions about the Flight are kept apart: WHY (force, willing, plot) and WHERE (east, north, lost, hidden,
mainland). A person's views within one question compete; across the two they don't.
"""

from __future__ import annotations

import json
from collections import defaultdict

from world.db import insert, one, rows

SEASONS = ["spring", "summer", "autumn", "winter"]


def house_feeling(con, a, b) -> float:
    """How house a's living members feel about house b (confidence-weighted stance; 0 if no record)."""
    f = one(con, "select sum(x.stance * x.confidence) / sum(x.confidence) f from beliefs x join house_members m on m.person_id = x.holder_id "
                 "join people p on p.id = x.holder_id where m.house_id = ? and x.about_house = ? and x.stance is not null and p.alive = 1",
            a, b)
    return f["f"] or 0.0


def flight_id(con) -> str:
    return str(one(con, "select id from events where kind = 'departure'")["id"])


def views(R) -> dict:
    """key -> {text, dim, about, stance, places}"""
    out = {}
    for dim, vs in R["beliefs_v1"]["flight_views"].items():
        for k, v in vs.items():
            out[k] = {**v, "dim": dim, "key": k}
    return out


def view_key(R, text: str) -> str | None:
    for k, v in views(R).items():
        if v["text"] == text:
            return k
    return None


class Log:
    def __init__(self, con, year, season):
        self.con, self.year, self.season = con, year, season
        self.n = 0

    def __call__(self, holder, subject_type, subject_id, text, before, after, cause, event_id=None, source=None):
        if before is not None and after is not None and abs(after - before) < 0.02:
            return
        self.n += 1
        insert(self.con, "belief_changes", year=self.year, season=self.season, holder_id=holder, subject_type=subject_type,
               subject_id=str(subject_id), interpretation=text[:200], before=None if before is None else round(before, 3),
               after=None if after is None else round(after, 3), cause=cause, event_id=event_id, source_person=source)


def held(con, fid) -> dict[int, dict[str, dict]]:
    """person -> view key -> belief row (living, present holders)."""
    out = defaultdict(dict)
    for b in rows(con, "select b.* from beliefs b join people p on p.id = b.holder_id where b.subject_type = 'event' and "
                       "b.subject_id = ? and p.alive = 1 and p.absent = 0", fid):
        out[b["holder_id"]][b["interpretation"]] = b
    return out


def set_view(con, R, log, pid, key, conf, cause, year, season, fid, event_id=None, source=None, touched=None):
    """A person's confidence in one view (added if new, removed if it falls to nothing); competing views in the same
    question are scaled down so a person's confidences in one question sum to at most 1."""
    V = views(R)
    v = V[key]
    conf = max(0.0, min(0.98, conf))
    cur = one(con, "select * from beliefs where holder_id = ? and subject_type = 'event' and subject_id = ? and interpretation = ?",
              pid, fid, v["text"])
    floor = R["beliefs_v1"]["forget_below"]
    if cur is None:
        if conf < floor:
            return
        insert(con, "beliefs", year=year, season=season, holder_id=pid, subject_type="event", subject_id=fid, interpretation=v["text"],
               confidence=round(conf, 3), source_type="told_by" if source else "witnessed", source_person=source,
               about_house=v.get("about_id"), stance=v.get("stance"))
        log(pid, "event", fid, v["text"], None, conf, cause, event_id, source)
    elif conf < floor:
        con.execute("delete from beliefs where id = ?", (cur["id"],))
        log(pid, "event", fid, v["text"], cur["confidence"], None, cause + " (forgotten)", event_id, source)
    else:
        con.execute("update beliefs set confidence = ? where id = ?", (round(conf, 3), cur["id"]))
        log(pid, "event", fid, v["text"], cur["confidence"], conf, cause, event_id, source)
    if touched is not None:
        touched.add((pid, key))
    # competition within the question
    same = [k for k, x in V.items() if x["dim"] == v["dim"]]
    mine = rows(con, "select * from beliefs where holder_id = ? and subject_type = 'event' and subject_id = ? and interpretation in (%s)"
                % ",".join("?" * len(same)), pid, fid, *[V[k]["text"] for k in same])
    total = sum(b["confidence"] for b in mine)
    if total > 1.0:
        for b in mine:
            new = b["confidence"] / total
            con.execute("update beliefs set confidence = ? where id = ?", (round(new, 3), b["id"]))


def attach_houses(con, R):
    """The views that blame a house carry its id (about_house), so feelings and factions can see them."""
    hid = {h["name"]: h["id"] for h in rows(con, "select id, name from houses")}
    for dim in R["beliefs_v1"]["flight_views"].values():
        for v in dim.values():
            if v.get("about"):
                v["about_id"] = hid.get(v["about"])


def evidence(con, R, year, season, log, touched, r):
    """This season's events move the views they bear on."""
    B = R["beliefs_v1"]
    V = views(R)
    fid = flight_id(con)
    present = [p["id"] for p in rows(con, "select id from people where alive = 1 and absent = 0 and ? - born_year >= 14", year)]
    house_of = {m["person_id"]: m["house_id"] for m in rows(con, "select person_id, house_id from house_members where left_year is null")}
    places = {p["id"]: p["name"] for p in rows(con, "select id, name from places")}
    evs = rows(con, "select * from events where year = ? and season = ? and sealed = 0", year, season)

    def shift(pred_keys, delta, ev, cause, involved_houses=(), reach=1.0):
        for pid in present:
            w = 1.0 if house_of.get(pid) in involved_houses else B["hearsay_weight"]
            if r.random() > reach:
                continue
            for k in pred_keys:
                cur = one(con, "select confidence from beliefs where holder_id = ? and subject_type = 'event' and subject_id = ? "
                               "and interpretation = ?", pid, fid, V[k]["text"])
                if cur is None and delta <= 0:
                    continue
                base = cur["confidence"] if cur else 0.0
                if cur is None and r.random() > B["adopt_from_evidence"]:
                    continue
                set_view(con, R, log, pid, k, base + delta * w, cause, year, season, fid, ev["id"], touched=touched)

    for ev in evs:
        f = json.loads(ev["facts"] or "{}")
        hs = json.loads(ev["houses"] or "[]")
        if ev["kind"] in ("search", "act") and ev["place_id"] and "no trace" in ev["text"]:   # v0 searches and v1.2 search effects
            pname = places.get(ev["place_id"], "")
            keys = [k for k, v in V.items() if pname in v.get("places", [])]
            if keys:
                shift(keys, -B["search_fail"], ev, f"a search at {pname} found nothing", hs, reach=B["news_reach"])
            shift(["lost"], B["futility"], ev, "another search came to nothing", hs, reach=B["news_reach"] * 0.5)
        elif ev["kind"] in ("accuse", "lawsuit") and ev["outcome"] != "failure" and len(hs) > 1:
            accused = hs[1] if f.get("ruled_for") != "defendant" else None
            if ev["kind"] == "lawsuit" and f.get("ruled_for") == "defendant":
                keys = [k for k, v in V.items() if v.get("about_id") == hs[1]]
                shift(keys, -B["verdict"], ev, "the judges ruled for the accused house", hs, reach=B["news_reach"])
            elif accused:
                keys = [k for k, v in V.items() if v.get("about_id") == accused]
                d = B["verdict"] if ev["kind"] == "lawsuit" else B["accusation"]
                shift(keys, d, ev, "an accusation before the city" if ev["kind"] == "accuse" else "a verdict against the house", hs,
                      reach=B["news_reach"])
        elif ev["kind"] == "confess" and "before the city" in ev["text"] or (ev["kind"] == "confess" and "to the city" in ev["text"]):
            keys = [k for k, v in V.items() if v.get("about_id") in hs[:1]]
            shift(keys, B["confession"], ev, "a confession before the city", hs, reach=B["news_reach"])
        elif ev["kind"] == "weather" and f.get("weather") == "storm":
            shift(["lost"], B["storm_lost"], ev, "a storm at sea", (), reach=B["news_reach"] * 0.6)
        elif ev["kind"] == "rumour" and f.get("view"):
            shift([f["view"]], B["rumour"], ev, "a rumour in the town", (), reach=B["news_reach"])
        elif ev["kind"] == "clue" and f.get("shift"):        # a clue (world/v1/lovers.py): each view it bears on, by its own amount
            for k, d in f["shift"].items():
                if k in V:
                    shift([k], d, ev, f"a clue: {f.get('clue')}", hs, reach=B["news_reach"] if f.get("clue") != "return" else 1.0)
        elif ev["kind"] == "vigil" and f.get("view"):
            shift([f["view"]], B["practice"], ev, "a faction kept its practice", hs, reach=0.25)


RUMOURS = {
    "east": "A fisherman swore he had seen a sail far out to the east on the night of the festival.",
    "north": "A drover said a young couple had bought bread from him on the northern road, the autumn of the Flight.",
    "lost": "Wreckage washed up below the cliffs, and the harbour said it was from a small boat lost in the autumn storms.",
    "hidden": "A shepherd's child said she had seen a stranger's fire in the hills where no one goes.",
    "mainland": "A trader back from the mainland said a Corvan girl with a gold ring had been seen in a mainland port.",
    "willing": "A maid of House Corvane said Livia had been packing a cloak for days before the festival.",
    "force": "A boatman said he heard a woman cry out at the western gate on the night of the festival.",
    "plot": "A Theren groom was heard boasting in a tavern that his house had paid for a boat.",
}


def rumours(con, R, year, season, r) -> list[int]:
    """Now and then a rumour comes through the town (the engine's, never the truth: rumours are drawn at random)."""
    out = []
    if r.random() < R["beliefs_v1"]["rumour_chance"]:
        k = r.choice(sorted(RUMOURS))
        out.append(insert(con, "events", year=year, season=season, kind="rumour", actors=[], houses=[], outcome="success",
                          facts={"view": k}, text=RUMOURS[k]))
    return out


def contacts(con, R, year, season, r) -> list[tuple[int, int, float, str]]:
    """(speaker, listener, trust, kind) pairs for this season."""
    B = R["beliefs_v1"]
    ppl = {p["id"]: p for p in rows(con, "select p.*, m.house_id from people p join house_members m on m.person_id = p.id and "
                                         "m.left_year is null where p.alive = 1 and p.absent = 0 and ? - p.born_year >= 14", year)}
    ids = list(ppl)
    fam = defaultdict(set)
    for x in rows(con, "select person_a a, person_b b from relationships where kind in ('spouse', 'kin', 'betrothed')"):
        fam[x["a"]].add(x["b"]); fam[x["b"]].add(x["a"])
    for x in rows(con, "select parent_id a, child_id b from lineage"):
        fam[x["a"]].add(x["b"]); fam[x["b"]].add(x["a"])
    by_house = defaultdict(list)
    for i, p in ppl.items():
        by_house[p["house_id"]].append(i)
    fmembers = defaultdict(list)
    fof = defaultdict(list)
    for m in rows(con, "select faction_id, person_id from faction_members where left_year is null"):
        if m["person_id"] in ppl:
            fmembers[m["faction_id"]].append(m["person_id"]); fof[m["person_id"]].append(m["faction_id"])
    festival = bool(one(con, "select 1 from events where year = ? and season = ? and kind in ('festival', 'feast')", year, season))
    feel = {}
    hids = [h["id"] for h in rows(con, "select id from houses")]
    for a in hids:
        for b in hids:
            if a != b:
                feel[(a, b)] = house_feeling(con, a, b)
    out = []
    for i, p in ppl.items():
        def add(j, base, kind):
            if j == i or j not in ppl:
                return
            q = ppl[j]
            f = 1.0 if q["house_id"] == p["house_id"] else max(0.1, min(1.4, 1 + feel.get((p["house_id"], q["house_id"]), 0)))
            trust = base * f * (0.6 + 0.8 * (p["openness"] or 0.5)) * (1.2 - 0.6 * (p["caution"] or 0.5))
            out.append((j, i, min(1.0, trust), kind))
        for j in list(fam[i])[:4]:
            add(j, B["trust"]["family"], "family")
        for j in r.sample(by_house[p["house_id"]], min(2, len(by_house[p["house_id"]]))):
            add(j, B["trust"]["house"], "house")
        for f in fof[i]:
            if fmembers[f]:
                add(r.choice(fmembers[f]), B["trust"]["faction"], "faction")
        for _ in range(B["gossip_contacts"]):
            add(r.choice(ids), B["trust"]["gossip"], "gossip")
        if festival:
            for _ in range(B["festival_contacts"]):
                add(r.choice(ids), B["trust"]["festival"], "festival")
    return out


def spread(con, R, year, season, log, touched, r) -> int:
    """Each listener is pulled toward each speaker's strongest view, in each question, by trust."""
    B = R["beliefs_v1"]
    V = views(R)
    fid = flight_id(con)
    H = held(con, fid)
    text_key = {v["text"]: k for k, v in V.items()}
    n = 0
    for speaker, listener, trust, kind in contacts(con, R, year, season, r):
        sv = H.get(speaker, {})
        for dim in ("why", "where"):
            best = max(((b["confidence"], text_key[t]) for t, b in sv.items() if t in text_key and V[text_key[t]]["dim"] == dim),
                       default=None)
            if not best or best[0] < B["speak_above"]:
                continue
            cs, k = best
            lv = H.get(listener, {}).get(V[k]["text"])
            cl = lv["confidence"] if lv else 0.0
            rate = trust * B["persuasion"]
            if cs <= cl:
                new = cl + rate * 0.25 * (1 - cl)        # hearing it again from someone trusted: a little surer
            else:
                new = cl + rate * (cs - cl)
            if lv is None and new < B["adopt_floor"]:
                continue
            set_view(con, R, log, listener, k, new, f"told by someone ({kind})", year, season, fid, source=speaker, touched=touched)
            n += 1
            H = H if lv else held(con, fid) if n % 50 == 0 else H
    return n


def fade(con, R, year, season, log, touched) -> None:
    """What nobody reinforced this season fades; below the floor it is forgotten. (Beliefs about houses fade too, more
    slowly when the grievance is strong.)"""
    B = R["beliefs_v1"]
    V = views(R)
    fid = flight_id(con)
    key_of = {v["text"]: k for k, v in V.items()}
    for b in rows(con, "select b.* from beliefs b join people p on p.id = b.holder_id where p.alive = 1 and b.subject_type = 'event' "
                       "and b.subject_id = ?", fid):
        k = key_of.get(b["interpretation"])
        if not k or (b["holder_id"], k) in touched:
            continue
        new = b["confidence"] * (1 - B["fade_flight"])
        if new < B["forget_below"]:
            con.execute("delete from beliefs where id = ?", (b["id"],))
            log(b["holder_id"], "event", fid, b["interpretation"], b["confidence"], None, "forgotten (nobody spoke of it)")
        else:
            con.execute("update beliefs set confidence = ? where id = ?", (round(new, 3), b["id"]))
    # other beliefs (about houses, events, dreams): fade, and the faint ones are forgotten
    con.execute("update beliefs set confidence = round(confidence * ?, 3) where subject_id != ? and about_house is not null",
                (1 - B["fade_grievance"], fid))
    con.execute("update beliefs set confidence = round(confidence * ?, 3) where subject_id != ? and about_house is null",
                (1 - B["fade_other"], fid))
    gone = con.execute("select count(*) from beliefs where subject_id != ? and confidence < ?", (fid, B["forget_below"])).fetchone()[0]
    if gone:
        log(0, "various", "-", f"{gone} faint beliefs about houses, events and dreams", None, None, "forgotten (faded)")
        con.execute("delete from beliefs where subject_id != ? and confidence < ?", (fid, B["forget_below"]))


def inherit(con, R, child_id, year, season, log) -> None:
    """At coming of age: the parents' views of the Flight, and their house's grievances, more faintly."""
    fid = flight_id(con)
    f = R["beliefs"]["inherit_factor"]
    parents = [x["parent_id"] for x in rows(con, "select parent_id from lineage where child_id = ?", child_id)]
    V = views(R)
    key_of = {v["text"]: k for k, v in V.items()}
    for b in rows(con, "select * from beliefs where holder_id in (%s) and subject_type = 'event'" % ",".join("?" * len(parents)) if parents
                  else "select * from beliefs where 0", *parents):
        if one(con, "select 1 from beliefs where holder_id = ? and subject_id = ? and interpretation = ?", child_id, b["subject_id"], b["interpretation"]):
            continue
        if b["subject_id"] == fid and b["interpretation"] in key_of:
            set_view(con, R, log, child_id, key_of[b["interpretation"]], b["confidence"] * f, "taught by their parents", year, season, fid,
                     source=b["holder_id"])
        elif b["stance"] is not None and b["confidence"] * f > R["beliefs_v1"]["forget_below"]:
            insert(con, "beliefs", year=year, season=season, holder_id=child_id, subject_type=b["subject_type"], subject_id=b["subject_id"],
                   interpretation=b["interpretation"], confidence=round(b["confidence"] * f, 3), source_type="told_by",
                   source_person=b["holder_id"], about_house=b["about_house"], stance=b["stance"])


def step(con, R, year, season, r) -> dict:
    attach_houses(con, R)
    log = Log(con, year, season)
    touched: set = set()
    rumours(con, R, year, season, r)
    evidence(con, R, year, season, log, touched, r)
    n = spread(con, R, year, season, log, touched, r)
    fade(con, R, year, season, log, touched)
    return {"belief_changes": log.n, "contacts_heard": n}


def flight_distribution(con, R) -> dict[str, dict]:
    """Holders and mean confidence of each view (living, present people)."""
    V = views(R)
    fid = flight_id(con)
    out = {}
    for k, v in V.items():
        x = one(con, "select count(*) n, avg(b.confidence) c from beliefs b join people p on p.id = b.holder_id where p.alive = 1 "
                     "and p.absent = 0 and b.subject_type = 'event' and b.subject_id = ? and b.interpretation = ?", fid, v["text"])
        out[k] = {"holders": x["n"], "mean_conf": round(x["c"] or 0, 2), "dim": v["dim"]}
    return out
