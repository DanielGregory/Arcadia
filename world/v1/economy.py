"""The economy (engine v1, PROPOSED rates in config/rules_v1.yaml economy): it should neither only drain nor only boom.

Each season:
  weather    one draw for the whole island (fair, normal, poor, storm); a storm hurts the sea most
  blight     now and then a blight takes one kind of land (olive blight, murrain, the fishing fails...) for a few seasons
  produce    every house: its land's own yield plus its clients' labour (clients work the land, the boats, the quarry, the
             counting house), times the season, the weather and any blight
  eat        members and clients eat; stores spoil a little
  market     houses short of food buy from houses with a surplus, paying in goods at a price set by scarcity, with
             House Marcellan taking the harbour dues; a house without goods buys on credit if the seller trusts it: a debt.
             Debts grow, are repaid from spare goods, and a debt left unpaid too long becomes a grievance (and a lawsuit)
  clients    loyalty moves toward what the house can give (food, generosity, standing), both ways; disloyal clients leave,
             and the unattached join houses that can feed them, so a recovering house wins clients back
  town       the townsfolk grow when the city eats and shrink when it starves (births join the unattached)

A house's sanctions (world/v1/escalation.py) keep it out of trade with the house it sanctioned.
"""

from __future__ import annotations

import json

from world.db import insert, one, rows

WEATHERS = ["fair", "normal", "poor", "storm"]


def weather(con, R, year, season, r) -> str:
    E = R["economy"]
    w = r.choices(WEATHERS, weights=[E["weather_odds"][k] for k in WEATHERS])[0]
    if w == "storm":
        insert(con, "events", year=year, season=season, kind="weather", actors=[], houses=[], outcome="success", facts={"weather": w},
               text=f"A great storm struck Corva in the {season}.")
    elif w == "poor":
        insert(con, "events", year=year, season=season, kind="weather", actors=[], houses=[], outcome="success", facts={"weather": w},
               text=f"The {season} was cold and grudging; the land gave little.")
    return w


def blights(con, R, year, season, tick, r) -> dict[str, float]:
    """Active blights: land kind -> multiplier. A new one starts now and then (an event)."""
    E = R["economy"]
    active = {}
    for p in rows(con, "select * from pacts where kind = 'blight' and until_tick >= ?", tick):
        active[json.loads(one(con, "select facts from events where id = ?", p["event_id"])["facts"])["land"]] = E["blight_factor"]
    if r.random() < E["blight_chance"]:
        land, text = r.choice([(k, v) for k, v in E["blight_kinds"].items()])
        if land not in active:
            n = r.randint(*E["blight_seasons"])
            ev = insert(con, "events", year=year, season=season, kind="blight", actors=[], houses=[h["id"] for h in rows(
                con, "select id from houses where land_kind = ?", land)], outcome="success", facts={"land": land, "seasons": n}, text=text)
            insert(con, "pacts", kind="blight", house_a=0, house_b=0, from_tick=tick, until_tick=tick + n - 1, event_id=ev)
            active[land] = E["blight_factor"]
    return active


def members_of(con, house_id) -> int:
    return one(con, "select count(*) n from house_members m join people p on p.id = m.person_id where m.house_id = ? "
                    "and m.left_year is null and p.alive = 1 and p.absent = 0", house_id)["n"]


def clients_of(con, house_id):
    if house_id is None:
        return one(con, "select * from house_clients where house_id is null order by id desc limit 1")
    return one(con, "select * from house_clients where house_id = ? order by id desc limit 1", house_id)


def blocked(con, a, b, tick) -> bool:
    return bool(one(con, "select 1 from pacts where kind = 'sanction' and until_tick >= ? and ((house_a = ? and house_b = ?) or "
                         "(house_a = ? and house_b = ?))", tick, a, b, b, a))


def advance(con, R, year, season, tick, r) -> dict:
    """Production, eating and the market for every house. Returns {house name: {fed, food, need, security}}."""
    E = R["economy"]
    con.execute("update people set place_id = (select h.seat_place_id from house_members m join houses h on h.id = m.house_id "
                "where m.person_id = people.id and m.left_year is null limit 1) where alive = 1 and absent = 0")
    w = weather(con, R, year, season, r)
    bl = blights(con, R, year, season, tick, r)
    houses = rows(con, "select * from houses where coalesce(land_kind, '') != '' order by id")
    state = {}
    for h in houses:
        y = E["land"][h["land_kind"]]
        cl = clients_of(con, h["id"])["count"]
        cap = E["land_capacity"].get(h["land_kind"], E["land_capacity"]["default"])
        hands = min(cl, cap) + E["beyond_capacity"] * max(0, cl - cap)     # land can only use so many hands
        sea = h["land_kind"] in ("ships", "trade")
        wf = E["weather_food"][w] * (E["storm_sea"] if (w == "storm" and sea) else 1.0)
        bf = bl.get(h["land_kind"], 1.0)
        food = (y["food"] + hands * y["client_food"]) * E["season_food"][season] * wf * bf
        goods = (y["goods"] + hands * y["client_goods"]) * (E["storm_sea"] if (w == "storm" and sea) else 1.0) * (bf if sea else 1.0)
        mats = y["materials"] + hands * y["client_materials"]
        need = members_of(con, h["id"]) * E["member_food"] + cl * E["client_food"]
        state[h["id"]] = {"h": h, "food": h["food"] * (1 - E["spoil"]) + food, "goods": h["goods"] * (1 - E["goods_wear"]) + goods,
                          "materials": h["materials"] + mats, "need": need, "made": (food, goods, mats), "bought": 0.0, "sold": 0.0,
                          "clients": cl}
    # the market: buyers are houses that would end the season short (with a reserve), sellers those with a surplus
    reserve = E["reserve_seasons"]
    want = {i: max(0.0, s["need"] * (1 + reserve) - s["food"]) for i, s in state.items()}
    have = {i: max(0.0, s["food"] - s["need"] * (1 + reserve)) for i, s in state.items()}
    demand, supply = sum(want.values()), sum(have.values())
    price = E["base_price"] * min(E["price_max"], max(E["price_min"], ((demand + 1) / (supply + 1)) ** 0.5))
    marcellan = one(con, "select id from houses where name = 'Marcellan'")
    from world.v1.beliefs import house_feeling
    for b in sorted(want, key=lambda i: -want[i]):
        for sid in sorted(have, key=lambda i: -have[i]):
            if want[b] <= 0.01:
                break
            if sid == b or have[sid] <= 0.01 or blocked(con, b, sid, tick):
                continue
            q = min(want[b], have[sid])
            pay = q * price
            sb = state[b]
            cash = min(sb["goods"], pay)
            credit = pay - cash
            if credit > 0.01:
                if house_feeling(con, sid, b) < E["credit_min_feeling"]:
                    q = cash / price
                    pay, credit = cash, 0.0
                    if q <= 0.01:
                        continue
            sb["goods"] -= cash
            state[sid]["goods"] += cash * (1 - E["harbour_dues"])
            if marcellan and sid != marcellan["id"] and b != marcellan["id"]:
                state[marcellan["id"]]["goods"] += cash * E["harbour_dues"]
            sb["food"] += q
            state[sid]["food"] -= q
            sb["bought"] += q
            state[sid]["sold"] += q
            want[b] -= q
            have[sid] -= q
            if credit > 0.01:
                insert(con, "debts", debtor=b, creditor=sid, amount=round(credit, 2), since_year=year, since_season=season)
    # what Corva cannot grow it buys over the sea: grain ships at the harbour, dearer in winter and in storms, and
    # only so much a season; House Marcellan takes its dues
    imp_price = E["import_price"] * (E["import_winter"] if season == "winter" else 1.0) * (E["import_storm"] if w == "storm" else 1.0)
    room = E["import_cap"] * (0.4 if w == "storm" else 1.0)
    imported = 0.0
    for b in sorted(want, key=lambda i: -want[i]):
        sb = state[b]
        if want[b] <= 0.01 or room <= 0.01:
            continue
        q = min(want[b], room, sb["goods"] / imp_price)
        if q <= 0.01:
            continue
        sb["goods"] -= q * imp_price
        if marcellan and b != marcellan["id"]:
            state[marcellan["id"]]["goods"] += q * imp_price * E["harbour_dues"]
        sb["food"] += q
        sb["bought"] += q
        want[b] -= q
        room -= q
        imported += q
    debts_step(con, R, state, year, season, tick, r)
    report = {}
    for i, s in state.items():
        h = s["h"]
        food = s["food"] - s["need"]
        fed = food >= 0
        # how well the house can keep its people: what is left after eating, against a season's need (0 if hungry)
        security = max(0.0, min(1.0, food / s["need"])) if (s["need"] and fed) else (0.0 if s["need"] else 1.0)
        con.execute("update houses set food = ?, goods = ?, materials = ? where id = ?",
                    (round(max(0.0, food), 2), round(max(0.0, s["goods"]), 2), round(max(0.0, s["materials"]), 2), i))
        insert(con, "market", year=year, season=season, house_id=i, weather=w, blight=",".join(bl) or None,
               food_made=round(s["made"][0], 2), goods_made=round(s["made"][1], 2), materials_made=round(s["made"][2], 2),
               food_bought=round(s["bought"], 2), food_sold=round(s["sold"], 2), price=round(price, 2),
               food_after=round(max(0.0, food), 2), need=round(s["need"], 2), fed=1 if fed else 0)
        report[h["name"]] = {"fed": fed, "food": round(max(0.0, food), 1), "need": round(s["need"], 1), "security": security,
                             "id": i}
        if not fed:
            from world.traits import on_hunger
            on_hunger(con, h, year, season)
    return {"houses": report, "weather": w, "blights": sorted(bl), "price": round(price, 2), "imported": round(imported, 1)}


def debts_step(con, R, state, year, season, tick, r) -> None:
    """Debts grow; spare goods pay them off; one left unpaid too long becomes a grievance (once) the creditor may take to law."""
    E = R["economy"]
    order = ["spring", "summer", "autumn", "winter"]
    now = year * 4 + order.index(season)
    for d in rows(con, "select * from debts where settled_year is null"):
        amt = d["amount"] * (1 + E["debt_interest"])
        s = state.get(d["debtor"])
        if s:
            spare = max(0.0, s["goods"] - E["goods_kept"])
            pay = min(spare, amt)
            if pay > 0:
                s["goods"] -= pay
                if d["creditor"] in state:
                    state[d["creditor"]]["goods"] += pay
                amt -= pay
        if amt <= 0.05:
            con.execute("update debts set amount = 0, settled_year = ?, settled_season = ? where id = ?", (year, season, d["id"]))
            continue
        con.execute("update debts set amount = ? where id = ?", (round(amt, 2), d["id"]))
        age = now - (d["since_year"] * 4 + order.index(d["since_season"]))
        if age >= E["debt_overdue_seasons"] and not d["event_id"]:
            a, c = one(con, "select name from houses where id = ?", d["debtor"]), one(con, "select name from houses where id = ?", d["creditor"])
            ev = insert(con, "events", year=year, season=season, kind="debt", actors=[], houses=[d["creditor"], d["debtor"]],
                        outcome="failure", facts={"amount": round(amt, 1)},
                        text=f"House {a['name']} has not paid what it owes House {c['name']}.")
            con.execute("update debts set event_id = ? where id = ?", (ev, d["id"]))
            for m in rows(con, "select p.id from people p join house_members m on m.person_id = p.id where m.house_id = ? and p.alive = 1 "
                               "and p.absent = 0 and ? - p.born_year >= 14", d["creditor"], year):
                insert(con, "beliefs", year=year, season=season, holder_id=m["id"], subject_type="event", subject_id=str(ev),
                       interpretation=f"House {a['name']} does not pay its debts.", confidence=0.55, source_type="witnessed",
                       about_house=d["debtor"], stance=E["debt_stance"])


def update_clients(con, R, year, season, fed: dict, r) -> dict:
    """Loyalty moves toward what each house can give, both ways; the disloyal leave; the unattached join the houses that
    can feed them. Events this season (feasts, rites, scandals: world/tick.py add_loyalty) add on top."""
    from world import tick as T
    C, E = R["clients"], R["economy"]
    houses = {v["id"]: v for v in fed["houses"].values()}
    un = clients_of(con, None)
    town = one(con, "select * from townsfolk order by id desc limit 1")
    total = town["count"]
    out = {}
    pool = un["count"]
    lost_total = 0
    newstate = {}
    for hid, f in houses.items():
        last = clients_of(con, hid)
        pend = T.PENDING.get(hid, {"loyalty": 0.0, "gained": 0, "lost": 0})
        gen = (C.get("generosity_memory", 0.0))
        target = C["loyalty_floor"] + C["loyalty_food"] * f["security"] + C["loyalty_event_weight"] * max(-1.0, min(1.0, pend["loyalty"] * 5))
        loyalty = last["loyalty"] + C["loyalty_pull"] * (target - last["loyalty"]) + pend["loyalty"]
        loyalty = max(0.0, min(1.0, loyalty))
        lost = int(last["count"] * C["turnover"] + r.random())      # people move, marry out, die: a few go back to the town
        lost = min(lost, last["count"])
        if loyalty < C["defect_below"] and last["count"] > 0:
            share = C["defect_rate"] * (C["defect_below"] - loyalty) / C["defect_below"]
            lost = min(last["count"], lost + int(last["count"] * share + r.random()))
        newstate[hid] = {"count": last["count"] - lost, "loyalty": loyalty, "lost": lost, "gained": 0, "security": f["security"],
                         "event_gain": pend["gained"]}
        lost_total += lost
    # a house that has ended: its clients go back to the town
    for h in rows(con, "select id from houses where coalesce(land_kind, '') = ''"):
        last = clients_of(con, h["id"])
        if last and last["count"] > 0:
            insert(con, "house_clients", year=year, season=season, house_id=h["id"], count=0, loyalty=0, gained=0, lost=last["count"])
            lost_total += last["count"]
    pool += lost_total
    # the unattached look for a patron: houses that feed their people and keep them loyal draw them
    # ... and a house whose land has lost its hands offers work to anyone who will come (so a fallen house can recover)
    base = {r["house_id"]: r["count"] for r in rows(con, "select house_id, count from house_clients where id in (select min(id) from "
                                                         "house_clients where house_id is not null group by house_id)")}
    lands = {h["id"]: h["land_kind"] for h in rows(con, "select id, land_kind from houses")}
    room = lambda hid, n: max(0.0, 1 - n / E["land_capacity"].get(lands.get(hid), E["land_capacity"]["default"]))
    attract = {hid: max(0.0, s["loyalty"] - C["join_above"]) * (0.3 + s["security"]) * room(hid, s["count"])
               + (C["hands_wanted"] if s["count"] < 0.5 * base.get(hid, 10) and s["loyalty"] >= C["hands_loyalty"] else 0.0)
               for hid, s in newstate.items()}
    joining = int(pool * C["join_rate"])
    wsum = sum(attract.values())
    if wsum > 0 and joining > 0:
        for hid, a in attract.items():
            n = int(round(joining * a / wsum))
            newstate[hid]["gained"] += n
    for hid, s in newstate.items():           # feasts and rites draw people in too
        s["gained"] += min(s["event_gain"], max(0, pool - sum(x["gained"] for x in newstate.values())))
    gained_total = sum(s["gained"] for s in newstate.values())
    if gained_total > pool:                     # never more than there are
        scale = pool / gained_total
        for s in newstate.values():
            s["gained"] = int(s["gained"] * scale)
        gained_total = sum(s["gained"] for s in newstate.values())
    for hid, s in newstate.items():
        insert(con, "house_clients", year=year, season=season, house_id=hid, count=s["count"] + s["gained"],
               loyalty=round(s["loyalty"], 3), gained=s["gained"], lost=s["lost"])
        out[hid] = s
    unattached = pool - gained_total
    # the town grows when the city eats, shrinks when it starves; births join the unattached, deaths fall on everyone
    fed_share = sum(1 for f in houses.values() if f["fed"]) / max(1, len(houses))
    rate = E["town_growth"] if fed_share >= 0.7 else (E["town_decline"] if fed_share < 0.4 else 0.0)
    change = int(round(total * rate + (r.random() - 0.5)))
    if change > 0:
        unattached += change
    elif change < 0:
        unattached = max(0, unattached + change)
    insert(con, "house_clients", year=year, season=season, house_id=None, count=unattached, loyalty=None, gained=lost_total,
           lost=gained_total)
    attached = sum(s["count"] + s["gained"] for s in newstate.values())
    insert(con, "townsfolk", year=year, season=season, count=attached + unattached, births=max(0, change), deaths=max(0, -change),
           mood=round(fed_share * 2 - 1, 2), food_share=round(fed_share, 2))
    T.PENDING.clear()
    return out
