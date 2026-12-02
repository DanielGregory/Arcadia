"""Culture (engine v1, PROPOSED thresholds in config/rules_v1.yaml culture): what the city dreams of together can
become something it does together.

Each season the engine counts, for every dream symbol (engine/memory/symbols.py), the dreams told about it in the last
`window` seasons and its believers: living people who hold a reading of such a dream, or a belief about the symbol.
A symbol that recurs (>= `min_dreams`) and has believers in at least two houses (>= `min_believers`) prompts a
proposal from the house with most believers, carried by its surest believer: build a shrine, found a festival, start a
custom, or tell a legend. Like every proposal, the engine validates it (cost, a roll). Accepted, it becomes a place
(the shrine), a practice (festival, custom), or a legend record; and its believers come to hold a belief about the
symbol (theirs, in their words: the city's meaning lives only in beliefs). Festivals are held every year in their
season (the whole city mixes: world/v1/beliefs.py contacts); customs are kept by their believers.
"""

from __future__ import annotations

import json
from collections import Counter, defaultdict

from world.db import insert, one, rows

SHRINE_PLACE = {"sea": "the harbour", "ship": "the harbour", "harbour": "the harbour", "water": "the harbour", "wave": "the harbour",
                "fish": "the harbour", "mountain": "Mount Aetos", "stone": "the quarries", "tree": "the Theren hills",
                "olive": "the Theren hills", "star": "the summit", "moon": "the summit", "sun": "the summit", "night": "the summit"}
WORKS = {
    "shrine": ("raise a shrine to the {s}", "the Shrine of the {S}"),
    "festival": ("establish an annual holiday for the {s}", "the Festival of the {S}"),
    "custom": ("start the custom of the {s}", "the custom of the {s}"),
    "legend": ("tell the legend of the {s}", "The Legend of the {S}"),
}
# too ordinary to found a cult on (the lexicon notices them, but nobody builds a shrine to a door)
ORDINARY = {"house", "city", "crowd", "room", "door", "window", "wall", "road", "market", "man", "woman", "child", "people",
            "king", "body", "hand", "face", "eye", "voice", "letter", "book", "food", "table", "chair", "bed", "clothes", "money",
            "animal", "dog", "horse", "cattle", "water", "stairway", "palace", "column", "bridge", "soldier", "father", "mother",
            "temple", "shrine", "altar"}
CUSTOM_ACTS = ["leaving a lamp at the door for the {s}", "carving the {s} over the hearth", "wearing a token of the {s} at weddings",
               "telling the {s} dream to every newborn", "pouring a cup of wine for the {s} at the year's end"]


def symbols_of(text: str) -> set[str]:
    """The distinctive images a dream holds (world/v1/images.py: rare across all dreams, never names or modern things)."""
    from world.v1.images import candidates
    return candidates(text)


def tally(con, R, year, season) -> dict[str, dict]:
    C = R["culture"]
    order = ["spring", "summer", "autumn", "winter"]
    now = year * 4 + order.index(season)
    out = defaultdict(lambda: {"dreams": 0, "believers": set(), "houses": defaultdict(set), "texts": []})
    house_of = {m["person_id"]: m["house_id"] for m in rows(con, "select person_id, house_id from house_members where left_year is null")}
    alive = {p["id"] for p in rows(con, "select id from people where alive = 1 and absent = 0")}
    told = {}
    for d in rows(con, "select id, year, season, text from dreams where year >= ? and shared_with != '[]'", year - C["window"] // 4 - 1):
        if now - (d["year"] * 4 + order.index(d["season"])) > C["window"]:
            continue
        told[d["id"]] = symbols_of(d["text"])
        for s in told[d["id"]]:
            out[s]["dreams"] += 1
            out[s]["texts"].append(d["text"])
    for b in rows(con, "select holder_id, subject_id from beliefs where subject_type = 'dream' and year >= ?", year - C["window"] // 4 - 1):
        for s in told.get(b["subject_id"], ()):
            if b["holder_id"] in alive:
                out[s]["believers"].add(b["holder_id"])
                out[s]["houses"][house_of.get(b["holder_id"])].add(b["holder_id"])
    for b in rows(con, "select holder_id, subject_id from beliefs where subject_type = 'symbol'"):
        if b["holder_id"] in alive:
            out[b["subject_id"]]["believers"].add(b["holder_id"])
            out[b["subject_id"]]["houses"][house_of.get(b["holder_id"])].add(b["holder_id"])
    return out


def proposals(con, R, year, season, r) -> list[dict]:
    """Proposals for cultural works (validated by the engine like any other)."""
    C = R["culture"]
    order = ["spring", "summer", "autumn", "winter"]
    now = year * 4 + order.index(season)
    out = []
    t = tally(con, R, year, season)
    from world.v1.images import idf, phrase
    # TF-IDF-style: recurring now, rare across all dreaming; then how many hold to it
    ranked = sorted(t.items(), key=lambda kv: -(kv[1]["dreams"] * idf(kv[0]) + 0.5 * len(kv[1]["believers"])))
    for s, x in ranked:
        if len(out) >= C["max_per_season"]:
            break
        from world.anachronism import find as out_of_world
        if s in ORDINARY or out_of_world(s):      # never a shrine to a car (the 30-year run's one leak)
            continue
        houses = {h: ps for h, ps in x["houses"].items() if h}
        if x["dreams"] < C["min_dreams"] or len(x["believers"]) < C["min_believers"] or len(houses) < 2:
            continue
        works = rows(con, "select kind, founded_year, founded_season from practices where symbol = ?", s)
        legends = one(con, "select count(*) n from legends where title like ?", f"%{s.title()}%")["n"]
        if len(works) + legends >= C["max_works_per_symbol"]:
            continue
        recent = [w for w in works if now - (w["founded_year"] * 4 + order.index(w["founded_season"])) < C["cooldown"]]
        if recent or r.random() > C["propose_chance"]:
            continue
        have = {w["kind"] for w in works} | ({"legend"} if legends else set())
        if one(con, "select count(*) n from practices where kind = 'festival' and active = 1")["n"] >= C["max_festivals"]:
            have.add("festival")
        opts = [k for k in WORKS if k not in have]
        if not opts:
            continue
        sponsor = max(houses, key=lambda h: len(houses[h]))
        h = one(con, "select * from houses where id = ?", sponsor)
        if not h or not h["land_kind"]:
            continue
        weights = [C["work_weights"][k] * (1.5 if (k == "shrine" and h["land_kind"] == "temple") else 1.0) for k in opts]
        work = r.choices(opts, weights=weights)[0]
        conf = {b["holder_id"]: b["confidence"] for b in rows(con, "select holder_id, max(confidence) confidence from beliefs where holder_id in (%s) "
                                                              "group by holder_id" % ",".join("?" * len(houses[sponsor])), *houses[sponsor])}
        adults = [pid for pid in houses[sponsor] if one(con, "select 1 from people where id = ? and ? - born_year >= 16", pid, year)]
        if not adults:
            continue
        actor = max(adults, key=lambda pid: conf.get(pid, 0))
        place = (SHRINE_PLACE.get(s) or r.choice(["the summit", "the sea temple", "Mount Aetos", "the western gate", "the terraces",
                                                  "the harbour", "the Theren hills"])) if work == "shrine" else ("the harbour" if work == "festival" else "none")
        out.append({"house": h, "raw": "", "source": "culture", "strategy": f"{len(x['believers'])} people of Corva hold to the {s}",
                    "culture": {"symbol": s, "work": work, "believers": sorted(x["believers"]), "phrase": phrase(s, x["texts"][-6:])},
                    "proposal": {"kind": WORKS[work][0].format(s=s), "actor": f"p{actor}", "target": "none", "place": place,
                                 "why": f"{x['dreams']} dreams of the {s} were told in two years, and {len(x['believers'])} people hold to them"}})
    return out


def effects(con, R, it, outcome, ev, year, season, r) -> None:
    """An accepted cultural work becomes a place, a practice or a legend, each described on its own (world/v1/writer.py);
    a legend is told by the founding house and by another house that holds to the image, each its own way. Believers
    come to hold a belief about the image (theirs: the city's meaning lives only in beliefs)."""
    from world.v1 import writer as W
    c = it.get("culture")
    if not c or outcome == "failure":
        return
    s, work, h = c["symbol"], c["work"], it["house"]
    ph = c.get("phrase") or f"the {s}"
    name = WORKS[work][1].format(s=s, S=s.title())
    W.LLM_CON = con
    place_id, desc = None, None
    pname = it["proposal"].get("place") if it["proposal"].get("place") not in (None, "none") else None
    if work == "shrine":
        place_id = insert(con, "places", year=year, season=season, name=name, kind="shrine", on_island=1, condition="new")
    if work in ("shrine", "festival", "custom"):
        desc = W.describe(con, h, work, s, ph, pname, season, r)
        what = {"shrine": f"keep {name}", "festival": f"hold {name} every {season}", "custom": f"keep the custom of {ph}"}[work]
        insert(con, "practices", kind=work, name=what, symbol=s, house_id=h["id"], description=desc, place_id=place_id or (
            one(con, "select id from places where name = 'the harbour'")["id"] if work == "festival" else None),
            season=season, founded_year=year, founded_season=season, founded_event=ev)
    if work == "legend":
        dreamers = rows(con, "select p.name, d.year from dreams d join people p on p.id = d.dreamer_id where d.shared_with != '[]' and "
                             "lower(d.text) like ? order by d.year limit 2", f"%{s}%")
        tellers = [h] + [one(con, "select * from houses where id = ?", hid) for hid, n in Counter(
            one(con, "select house_id from house_members where person_id = ? and left_year is null", pid)["house_id"] for pid in c["believers"]
            if one(con, "select 1 from house_members where person_id = ? and left_year is null", pid)).most_common()
            if hid != h["id"] and n >= 2][:1]
        versions = []
        for t in tellers:
            if not t or not t["land_kind"]:
                continue
            deeds = rows(con, "select text, year from events where houses like ? and kind in ('wedding', 'death', 'succession', 'alliance', "
                              "'mediation', 'raid', 'duel', 'festival', 'faction_founded', 'clue') and year >= ? order by id desc limit 2",
                         f"%{t['id']}%", year - 4)
            text = W.legend(con, t, s, ph, dreamers, deeds, len(c["believers"]), versions, r)
            versions.append(text)
            insert(con, "legends", year=year, season=season, house_id=t["id"], title=name, text=text, events=[ev], proposed=1)
    reading = {"shrine": f"{ph[0].upper() + ph[1:]} watches over Corva; we keep its shrine.", "festival": f"We honour {ph} at its festival.",
               "custom": f"We keep the custom of {ph}.", "legend": f"{ph[0].upper() + ph[1:]} is in our house's story."}[work]
    for pid in c["believers"]:
        if one(con, "select 1 from people where id = ? and alive = 1", pid) and not one(
                con, "select 1 from beliefs where holder_id = ? and subject_type = 'symbol' and subject_id = ?", pid, s):
            insert(con, "beliefs", year=year, season=season, holder_id=pid, subject_type="symbol", subject_id=s, interpretation=reading,
                   confidence=round(0.5 + 0.2 * r.random(), 2), source_type="practice")
    f = json.loads(one(con, "select facts from events where id = ?", ev)["facts"])
    f.update({"culture": work, "symbol": s, "name": name, "phrase": ph, "description": desc})
    con.execute("update events set facts = ?, text = ? where id = ?", (json.dumps(f), _text(it, name, work, outcome), ev))


def _text(it, name, work, outcome):
    who = it["proposal"].get("_actor_name", f"House {it['house']['name']}")
    verb = {"shrine": f"built {name}", "festival": f"founded {name}", "custom": f"started {name}", "legend": f"first told {name}"}[work]
    return f"{who} {verb}" + (".", ", though few came at first.")[outcome == "partial"]


def season_practices(con, R, year, season, r) -> list[int]:
    """Festivals in their season, customs kept: events, belief reinforcement, the sponsor's clients pleased."""
    from world import tick as T
    out = []
    for p in rows(con, "select * from practices where active = 1 and faction_id is null"):
        if p["kind"] == "festival" and p["season"] == season and (p["founded_year"], p["founded_season"]) != (year, season):
            h = one(con, "select * from houses where id = ?", p["house_id"])
            if not h or not h["land_kind"] or h["food"] < 2:
                continue
            con.execute("update houses set food = food - 2 where id = ?", (h["id"],))
            name = p["name"].replace(f"hold ", "").replace(f" every {season}", "")
            out.append(insert(con, "events", year=year, season=season, kind="festival", place_id=p["place_id"], actors=[], houses=[h["id"]],
                              outcome="success", facts={"practice": p["id"], "symbol": p["symbol"]},
                              text=f"{name[0].upper() + name[1:]} was held" + (f": {p['description'].rstrip('.')[:160]}." if p.get("description") else ", and the whole city came.")))
            T.add_loyalty(con, h["id"], R["clients"]["feast_loyalty"])
            T.draw_unattached(con, h["id"], R["clients"]["join_from_unattached"])
        if p["symbol"]:
            con.execute("update beliefs set confidence = min(0.95, confidence + ?) where subject_type = 'symbol' and subject_id = ?",
                        (R["culture"]["practice_reinforce"], p["symbol"]))
    return out
