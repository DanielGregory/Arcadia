"""War: the top of the escalation ladder (engine v1.2, PROPOSED, off unless rules say so).

The ladder went from threats up to raids and duels and stopped there. This is the rung above: two houses, their
allies, a short campaign, and an end. The engine decides everything that matters and writes it down as a record that
can be watched again (site/world/js/war.js). The record is the truth of the war; the island only draws it.

Soldiers are numbers. A company is 30 to 80 men with an arm (spears, bows, horse), a house, and a captain if one of
the house's own people leads it. Nobody in the ranks has a name, a mind, a memory or a dream: only captains are
people, and only what happens to captains (and to stores, fields and the houses' feelings) comes back to the world.

    record = make_war(state, a, b, seed)       # pure: the same state and seed give the same war

A battle is fought second by second on a flat field of metres: x across, y from the attackers (negative) to the
defenders (positive). Companies march, shoot, close, kill, lose heart and run by the few rules in `Fight.step`. Every
few seconds each company's place, facing, men and state are kept: that is the replay.
"""

from __future__ import annotations

import json
import math
import random

STATES = ["stand", "march", "shoot", "fight", "rout", "gone", "wall", "ram"]
ARMS = {        # men, skill at arms, heart, pace (m/s), spacing of ranks
    "spears": {"men": 80, "skill": 1.0, "heart": 1.0, "pace": 1.7},
    "bows": {"men": 56, "skill": 0.45, "heart": 0.75, "pace": 1.9},
    "horse": {"men": 34, "skill": 1.7, "heart": 1.0, "pace": 5.2},
}
KEEP = 4                     # seconds between the places kept in the record
WALL = 58.0                  # a stronghold's wall: metres from its middle (site/world/js/world/strongholds.js)


# --- who can fight -------------------------------------------------------------------------------------------------
def levy(h: dict) -> dict:
    """How many men a house can put in the field: its own men, its clients' sons, and the
    hired men its goods can bring over the sea."""
    own = 300 + 34 * min(40, h["clients"])
    hired = min(1000, 3.2 * (h.get("goods") or 0))
    men = own + hired
    horse = 0.16 if h["land_kind"] in ("herds", "groves", "city") else 0.07
    bows = 0.3 if h["land_kind"] in ("herds", "temple", "faded") else 0.22
    return {"men": round(men), "horse": round(men * horse), "bows": round(men * bows), "spears": round(men * (1 - horse - bows))}


def allies(state, a, b) -> tuple[list, list]:
    """Houses that come in: those that think much worse of one side than of the other (and are not at truce)."""
    F, sides = state["feelings"], ([], [])
    for h in state["houses"]:
        if h in (a, b):
            continue
        to_a, to_b = F.get((h, a), 0), F.get((h, b), 0)
        if to_b < -0.3 and to_a - to_b > 0.25:
            sides[0].append((to_a - to_b, h))
        elif to_a < -0.3 and to_b - to_a > 0.25:
            sides[1].append((to_b - to_a, h))
    return tuple([h for _, h in sorted(s, reverse=True)[:2]] for s in sides)


def likeliest(state) -> tuple[int, int, float]:
    """The quarrel nearest to war: how the two feel about each other, and how many hostile acts lie between them."""
    best = None
    ids = sorted(state["houses"])
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            hate = -(state["feelings"].get((a, b), 0) + state["feelings"].get((b, a), 0)) / 2
            score = hate + 0.012 * state["hostile"].get((a, b), 0) + 0.012 * state["hostile"].get((b, a), 0)
            # whoever has done more of the threatening marches
            first = (a, b) if state["hostile"].get((a, b), 0) >= state["hostile"].get((b, a), 0) else (b, a)
            if best is None or score > best[2]:
                best = (*first, round(score, 3))
    return best


# --- a battle ------------------------------------------------------------------------------------------------------
class Company:
    def __init__(self, side, house, arm, men, x, y, captain=None, start=0):
        self.side, self.house, self.arm, self.men, self.full = side, house, arm, float(men), men
        self.x, self.y, self.face = x, y, (0.0 if side == 0 else math.pi)
        self.state, self.heart, self.captain, self.start = "stand", ARMS[arm]["heart"], captain, start
        self.home, self.target, self.job, self.kept, self.idle = (x, y), None, None, [], 0.0
        self.mark = None                                  # the enemy company he is making for
        self.via = None

    @property
    def broken(self):
        return self.state in ("rout", "gone")

    def turn(self, x, y):
        self.face = math.atan2(x - self.x, y - self.y)

    def go(self, x, y, pace):
        d = math.hypot(x - self.x, y - self.y)
        if d < 0.3:
            return True
        k = min(1.0, pace / d)
        self.turn(x, y)
        self.x += (x - self.x) * k
        self.y += (y - self.y) * k
        return d <= pace


class Fight:
    def __init__(self, kind, companies, r, gate=None, limit=420):
        self.kind, self.cs, self.r, self.t, self.limit = kind, companies, r, 0, limit
        self.gate, self.moments, self.said, self.fires = gate, [], set(), []
        self.over = None
        self.broke = None                                 # when the gate gave way
        self.quiet = 0

    def say(self, key, text, x, y):
        """Something worth watching, once. {0} and {1} stand for the two sides' houses."""
        if key not in self.said:
            self.said.add(key)
            self.moments.append({"t": self.t, "text": text, "x": round(x, 1), "y": round(y, 1)})

    def foes(self, c):
        return [e for e in self.cs if e.side != c.side and not e.broken and e.men >= 1 and self.t >= e.start]

    def inside(self, c):
        return self.gate is not None and math.hypot(c.x, c.y) < WALL - 1

    def reach(self, c, e):
        """Can the two come to blows? Not through a standing gate or a wall."""
        if self.gate is None:
            return True
        if e.state == "wall" or c.state == "wall":
            return True                                   # ladders and spears over the battlements
        return self.inside(c) == self.inside(e) or self.gate <= 0

    def step(self):
        r, t = self.r, self.t
        hits = []
        for c in self.cs:
            if t < c.start or c.state == "gone":
                continue
            A = ARMS[c.arm]
            if c.state == "rout":
                away = -1 if c.side == 0 else 1
                if self.gate is not None and c.side == 1:
                    c.go(max(-16, min(16, c.x)), WALL * 0.3, 2.2)     # nowhere to run to: back against the hall
                elif self.gate is not None and self.inside(c):
                    c.go(*((0, -WALL + 9) if c.y > -WALL + 12 else (0, -WALL - 16)), 3.0)      # out the way they came
                else:
                    c.go(c.x + (c.x * 0.004), c.y + away * 20, 3.4 if c.arm != "horse" else 6.5)
                if abs(c.y) > 235:
                    c.state = "gone"
                continue
            foes = self.foes(c)
            if not foes:
                if c.state != "wall":
                    c.state = "stand"
                continue
            # the nearest, but not where three of ours are at it already: a line spreads out and laps round the end of the other
            e = min(foes, key=lambda q: math.hypot(q.x - c.x, q.y - c.y) + 8 * sum(a.mark is q and a is not c and not a.broken for a in self.cs if a.side == c.side) + (0 if self.reach(c, q) else 60) + (8 if q.arm == "horse" and c.arm != "horse" else 0))
            d = math.hypot(e.x - c.x, e.y - c.y)
            c.mark = e
            if c.job == "wall":                           # the garrison on the battlements
                c.state = "wall"
                if d < 95:
                    c.turn(e.x, e.y)
                    hits.append((e, c.men * (0.0042 if d > 7 else 0.0075) * r.uniform(0.5, 1.5), c))
                if self.gate <= 0 and r.random() < 0.02:
                    c.job, c.state = None, "march"        # the gate is down: off the wall and into the yard
                continue
            if c.job == "ram" and self.gate > 0:
                if c.go(0, -WALL - 7.5, A["pace"] * 0.7):
                    c.state = "ram"
                    c.face = 0.0
                    self.gate -= c.men / c.full * r.uniform(0.6, 1.4)
                    self.say("ram", "The ram reaches the gate.", 0, -WALL)
                    if self.gate <= 0:
                        self.broke = t
                        self.say("gate", "The gate breaks.", 0, -WALL)
                else:
                    c.state = "march"
                continue
            if c.job == "ladders" and self.gate > 0:
                gx, gy = c.via
                if c.go(gx, gy, A["pace"]):
                    c.state = "fight"
                    c.turn(0, 0)
                    self.say("ladders", "Ladders go up against the wall.", gx, gy)
                    near = [q for q in foes if q.state == "wall" and math.hypot(q.x - c.x, q.y - c.y) < 26]
                    if near:
                        hits.append((near[0], c.men * 0.0036 * r.uniform(0.4, 1.6), c))
                else:
                    c.state = "march"
                continue
            if c.job == "burn" and t < 150:
                gx, gy = c.via
                if c.go(gx, gy, A["pace"]):
                    c.idle += 1
                    c.state = "stand"
                    if c.idle == 12:
                        self.fires.append({"t": t, "x": round(gx, 1), "y": round(gy, 1)})
                        self.say("fire", "The first fire goes up among the olives.", gx, gy)
                    if c.idle > 14:
                        c.via = (gx + r.uniform(-26, 26), gy + r.uniform(4, 22))
                        c.idle = 0
                else:
                    c.state = "march"
                if d > 24:
                    continue
            if c.arm == "bows" and 9 < d < 88 and not (self.gate is not None and c.side == 1 and not self.reach(c, e)):
                c.state = "shoot"
                c.turn(e.x, e.y)
                cover = 0.4 if e.state == "wall" else 1.0
                hits.append((e, c.men * 0.0046 * cover * r.uniform(0.4, 1.6), c))
                self.say("arrows", "The first arrows go over.", c.x, c.y)
                continue
            # hold until the lines are ready, then go; horse go wide round the end of the line and come in behind
            touch = 6.5 if c.arm != "horse" else 7.5
            if d <= touch and self.reach(c, e):
                c.state = "fight"
                c.turn(e.x, e.y)
                behind = abs(math.atan2(math.sin(e.face - c.face), math.cos(e.face - c.face))) < 1.2
                front = min(c.men, 52)
                hit = front * 0.0125 * A["skill"] * (2.1 if behind else 1.0) * r.uniform(0.3, 1.7)
                hits.append((e, hit, c))
                if behind:
                    e.heart -= 0.012
                self.say("clash", "The lines meet.", c.x, c.y)
                if c.arm == "horse":
                    self.say(f"horse{c.side}", "{%d}'s horsemen come in on the flank." % c.side, c.x, c.y)
                continue
            if c.job == "hold" and d > 26:
                c.state = "stand"
                c.turn(e.x, e.y)
                continue
            if self.gate is not None and self.gate <= 0 and c.side == 0 and not self.inside(c):
                if t < self.broke + 8:                          # the ram has to be hauled out of the gateway first
                    c.state = "stand"
                    c.turn(0, -WALL)
                    continue
                # in by the gate, one company at a time, going round under the wall to get to it
                a = math.atan2(c.x, -c.y)                       # how far round from the gate they are
                far = math.hypot(c.x, c.y + WALL)
                ahead = any(q is not c and q.side == 0 and not q.broken and math.hypot(q.x, q.y + WALL) < min(far, 19) for q in self.cs)
                if abs(c.x) > 2.5 and abs(a) > 0.3:
                    b = a - math.copysign(0.22, a)
                    c.go(math.sin(b) * (WALL + 17), -math.cos(b) * (WALL + 17), A["pace"] * 1.4)
                elif far < 34 and ahead:
                    c.state = "stand"
                    c.turn(0, -WALL)
                    continue
                elif abs(c.x) > 2.5:
                    c.go(0, -WALL - 17, A["pace"] * 1.4)
                else:
                    c.go(0, -WALL + 12, A["pace"] * 1.6)
                c.state = "march"
                self.say("in", "They pour through the gateway.", 0, -WALL + 3)
                continue
            if self.gate is not None and self.gate > 0 and c.side == 0 and not c.job:
                gx, gy = c.home[0] * 0.85, -WALL - 40 - 0.6 * (-148 - c.home[1])
                c.state = "stand" if c.go(gx, gy, A["pace"]) else "march"
                continue
            if c.arm != "horse" and d < 24 and any(self.before(c, q) for q in self.cs):
                c.state = "stand"                              # his own side is in front of him: wait behind them for a gap
                c.turn(e.x, e.y)
                continue
            pace = A["pace"]
            if c.arm == "horse" and c.via and not c.job:
                c.state = "march"
                if c.go(*c.via, pace):
                    c.via = None
                continue
            if d < 24:
                pace *= 1.7                                                  # the last few yards at a run
            c.go(e.x, e.y, pace)
            c.state = "march"
        for e, n, by in hits:
            n = min(n, e.men)
            e.men -= n
            e.heart -= 1.55 * n / e.full
        self.apart()
        for c in self.cs:
            if c.broken or t < c.start:
                continue
            c.heart += 0.0006
            fled = sum(1 for q in self.cs if q.side == c.side and q.state == "rout" and math.hypot(q.x - c.x, q.y - c.y) < 30 and t - q.idle < 3)
            c.heart -= 0.05 * fled
            if c.heart < 0.16 + r.uniform(0, 0.06) or c.men < c.full * 0.22:
                c.state, c.idle = "rout", t
                mine = [q for q in self.cs if q.side == c.side]
                k = sum(q.broken for q in mine)
                name = {"spears": "spearmen", "bows": "archers", "horse": "horsemen"}[c.arm]
                if k == 1:
                    self.say(f"break{c.side}", "{h%d}'s %s break and run." % (c.house, name), c.x, c.y)
                if k == max(2, len(mine) // 2):
                    self.say(f"half{c.side}", "Half of {%d}'s line is gone." % c.side, c.x, c.y)
        if t % KEEP == 0:
            self.keep()
        self.t += 1

    def apart(self):
        """Companies of one side don't stand on top of each other."""
        for i, a in enumerate(self.cs):
            for b in self.cs[i + 1:]:
                if a.side != b.side or a.broken or b.broken or a.job == "wall" or b.job == "wall" or "ram" in (a.state, b.state):
                    continue
                dx, dy = b.x - a.x, b.y - a.y
                d = math.hypot(dx, dy)
                if self.gate is not None and any(math.hypot(q.x, q.y + WALL) < 24 for q in (a, b)):
                    continue                              # in the gateway there is no room to step aside
                # (a company is about sixteen paces across and six deep: it needs more room beside it than behind it)
                sn, cs = math.sin(a.face), math.cos(a.face)
                q = math.hypot((dx * cs - dy * sn) / 15.5, (dx * sn + dy * cs) / 8.5)
                if d > 0.01 and q < 1:
                    k = min(0.9, (1 - q) * 1.6) / d
                    a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k

    def before(self, c, q):
        """Is company q, of the same side and already fighting, standing in c's way?"""
        if q is c or q.side != c.side or q.broken or q.state != "fight":
            return False
        dx, dy = q.x - c.x, q.y - c.y
        ahead, beside = dx * math.sin(c.face) + dy * math.cos(c.face), dx * math.cos(c.face) - dy * math.sin(c.face)
        return 0 < ahead < 10 and abs(beside) < 8

    def keep(self):
        for c in self.cs:
            c.kept.append([round(c.x, 1), round(c.y, 1), round(c.face, 2), math.ceil(c.men), STATES.index("gone" if self.t < c.start else c.state)])

    def standing(self, side):
        return sum(c.men for c in self.cs if c.side == side and not c.broken)

    def run(self):
        full = [sum(c.full for c in self.cs if c.side == s) for s in (0, 1)]
        won = None
        while self.t < self.limit:
            self.step()
            left = [self.standing(0) / full[0], self.standing(1) / full[1]]
            if won is None and (left[0] < 0.2 or left[1] < 0.2 or (self.kind == "storm" and self.gate > 0 and left[0] < 0.45)):
                won = 0 if left[1] < left[0] else 1
                lost = 1 - won
                for c in self.cs:
                    if c.side == lost and not c.broken:
                        c.state, c.idle = "rout", self.t
                end = {"field": "{%d} runs. The field belongs to {%d}." % (lost, won),
                       "raid": "{%d} is driven off." % lost if lost == 0 else "The guards give way, and the groves burn.",
                       "storm": "The stronghold falls." if won == 0 else "The attackers fall back from the wall."}[self.kind]
                self.say("end", end, 0, 0)
                self.limit = min(self.limit, self.t + 44)
        self.keep()
        if won is None:
            won = 1 if self.kind != "field" else (0 if self.standing(0) > self.standing(1) else 1)
            self.say("dusk", "The light goes, and both sides draw off.", 0, 0)
        self.over = won
        return won


# --- laying the companies out ----------------------------------------------------------------------------------------
def split(n, size):
    k = max(1, round(n / size))
    return [n // k + (1 if i < n % k else 0) for i in range(k)] if n >= 8 else []


def muster(side, houses, state, share, cap, keep=None):
    """The companies of one side: [{house, arm, men, captain}], each house's own grown people leading its spears first."""
    out = []
    for h in houses:
        L = levy(state["houses"][h])
        own = share if h == houses[0] else share * 0.55          # allies send about half
        caps = [p for p in state["captains"].get(h, [])]
        for arm in ("spears", "horse", "bows"):
            men = (keep or {}).get((h, arm), L[arm])
            for n in split(int(men * own), ARMS[arm]["men"]):
                out.append({"house": h, "arm": arm, "men": n, "captain": caps.pop(0) if caps and arm != "bows" else None})
    while sum(c["men"] for c in out) > cap:
        out.pop()
    return out


def field_battle(armies, r):
    """Two armies on open ground: the best spears in front, a second line behind them to fill the gaps, archers behind
    that, horse on both ends."""
    cs = []
    for side, army in enumerate(armies):
        s = -1 if side == 0 else 1
        spears = [c for c in army if c["arm"] == "spears"]
        front = min(8, max(3, math.ceil(len(spears) * 0.6)))
        for arm, line in (("spears", spears), ("bows", [c for c in army if c["arm"] == "bows"]), ("horse", [c for c in army if c["arm"] == "horse"])):
            for i, c in enumerate(line):
                if arm == "horse":
                    end = (1 if i % 2 else -1) * (19 * front / 2 + 20)
                    q = Company(side, c["house"], arm, c["men"], end + (1 if i % 2 else -1) * 20 * ((i // 2) % 2), s * (80 + 18 * (i // 4)), c["captain"], start=0)
                    q.via = (end * 1.2, -s * 38)
                else:
                    wide = front if arm == "spears" else 9
                    row, here = i // wide, min(wide, len(line) - (i // wide) * wide)
                    k = i % wide - (here - 1) / 2
                    q = Company(side, c["house"], arm, c["men"], k * (19 if arm == "spears" else 20), s * ((72 if arm == "spears" else 106) + 15 * row), c["captain"])
                    if arm == "spears" and side == 1:
                        q.job = "hold"
                cs.append(q)
    f = Fight("field", cs, r, limit=480)
    f.run()
    return f


def raid(armies, r):
    cs = []
    for i, c in enumerate(armies[0]):
        q = Company(0, c["house"], c["arm"], c["men"], (i - (len(armies[0]) - 1) / 2) * 27, -100 - 14 * (i % 2), c["captain"])
        if c["arm"] != "bows":
            q.job, q.via = "burn", (q.x * 1.1, r.uniform(-30, -6))
        cs.append(q)
    for i, c in enumerate(armies[1]):        # the guard is roused, company by company
        cs.append(Company(1, c["house"], c["arm"], c["men"], (i - (len(armies[1]) - 1) / 2) * 24, 92 + 12 * (i % 2), c["captain"], start=36 + 16 * i))
    f = Fight("raid", cs, r, limit=300)
    f.run()
    return f


def storm(armies, r):
    cs, ladders = [], 0
    spears = [c for c in armies[0] if c["arm"] == "spears"]
    for i, c in enumerate(armies[0]):
        k = i - (len(armies[0]) - 1) / 2
        q = Company(0, c["house"], c["arm"] if c["arm"] != "horse" else "spears", c["men"], k % 9 * 19 - 76, -148 - 14 * (i // 9), c["captain"])
        if c is spears[0]:
            q.job, q.x = "ram", 0
        elif c["arm"] == "spears" and ladders < min(6, max(2, len(spears) // 2)):
            side = -1 if ladders % 2 else 1
            a = side * [0.33, 0.92, 1.25][min(2, ladders // 2)]            # clear of the towers
            q.job, q.via = "ladders", (math.sin(a) * (WALL + 7.5), -math.cos(a) * (WALL + 7.5))
            q.x = side * (20 + 21 * (ladders // 2))
            ladders += 1
        cs.append(q)
    wall = 0
    for i, c in enumerate(armies[1]):
        if c["arm"] == "bows" or i % 3 == 0:
            a = (1 if wall % 2 else -1) * (0.3 + 0.36 * (wall // 2))
            q = Company(1, c["house"], c["arm"] if c["arm"] != "horse" else "spears", c["men"], math.sin(a) * WALL, -math.cos(a) * WALL, c["captain"])
            q.job = "wall"
            wall += 1
        else:
            q = Company(1, c["house"], c["arm"] if c["arm"] != "horse" else "spears", c["men"], (i % 3 - 1) * 19, -24 + (i // 3) * 9, c["captain"])
            q.job = "hold"
        cs.append(q)
    f = Fight("storm", cs, r, gate=75 + r.uniform(0, 40), limit=460)
    f.run()
    return f


# --- the war ----------------------------------------------------------------------------------------------------------
def tell(text, names, a, b, houses):
    out = text.replace("{0}", f"House {names[a]}").replace("{1}", f"House {names[b]}")
    for h in houses:
        out = out.replace("{h%d}" % h, f"House {names[h]}")
    return out


def make_war(state, a, b, seed, happened=False) -> dict:
    """One war, whole: who, why, three engagements at most, what it cost, who won. Nothing here touches the world."""
    r = random.Random(f"war:{seed}:{a}:{b}")
    names = {h: v["name"] for h, v in state["houses"].items()}
    with_a, with_b = allies(state, a, b)
    sides = [[a, *with_a], [b, *with_b]]
    left = [{}, {}]                                   # men by (house, arm), carried from battle to battle
    for s in (0, 1):
        for h in sides[s]:
            left[s].update({(h, arm): n for arm, n in levy(state["houses"][h]).items() if arm != "men"})
    battles, fallen, score = [], [], [0, 0]
    seats = state["seats"]

    def fight(kind, title, site, hour, att, share, cap):
        """att: which side attacks. The replay's side 0 is always the attacker."""
        order = [att, 1 - att]
        armies = [muster(i, sides[s], state, share[i], cap[i], left[s]) for i, s in enumerate(order)]
        used = {p["id"] for p in fallen}
        for army in armies:
            for c in army:
                if c["captain"] and c["captain"]["id"] in used:
                    c["captain"] = None
        f = {"field": field_battle, "raid": raid, "storm": storm}[kind](armies, r)
        won = order[f.over]
        score[won] += 1
        for c in f.cs:                                # the dead and half of those who ran don't come back
            s = order[c.side]
            lost = c.full - c.men + (0.12 * c.men if c.broken else 0)
            key = (c.house, c.arm)
            if key in left[s]:
                left[s][key] = max(0, round(left[s][key] - lost))
            if c.captain:
                risk = 0.10 + 0.5 * (1 - c.men / c.full) if c.men < c.full else 0
                if r.random() < risk * (0.4 if c.side == f.over else 0.7):
                    fate = "killed" if r.random() < 0.45 else "wounded"
                    fallen.append({**c.captain, "house": c.house, "fate": fate, "battle": len(battles)})
        pair = (sides[att][0], sides[1 - att][0])
        battles.append({
            "kind": kind, "title": title, "at": site.get("house"), "x": site["x"], "z": site["z"], "from": site.get("from"), "hour": hour,
            "attacker": pair[0], "defender": pair[1], "winner": sides[won][0], "every": KEEP, "seconds": f.t,
            "companies": [{"side": c.side, "house": c.house, "arm": c.arm, "men": c.full, "captain": c.captain and c.captain["id"],
                           "path": c.kept} for c in f.cs],
            "moments": [{**m, "text": tell(m["text"], names, *pair, names)} for m in f.moments],
            "fires": f.fires, "gate": next((m["t"] for m in f.moments if m["text"] == "The gate breaks."), None),
            "dead": [sum(round(c.full - c.men) for c in f.cs if order[c.side] == s) for s in (0, 1)],
            "fought": [sum(c.full for c in f.cs if order[c.side] == s) for s in (0, 1)],
        })
        return won

    # 1. the first blow: a night raid on the other's land; 2. the armies meet between the two seats; 3. whoever won the
    # field goes for the other's walls
    fight("raid", f"The burning of the {names[b]} land", {**state["lands"][b], "from": seats[a]}, 0.275, 0, (0.24, 0.24), (420, 380))
    won = fight("field", f"The battle of {state['field_name'](a, b)}", {**state["field"](a, b), "from": seats[a]}, 0.42, 0, (0.95, 0.95), (1500, 1500))
    last = fight("storm", f"The storming of the {names[sides[1 - won][0]]} stronghold", {**seats[sides[1 - won][0]], "house": sides[1 - won][0], "from": seats[sides[won][0]]}, 0.62, won, (0.92, 0.9), (1400, 900))
    winner = sides[won][0] if last == won else None
    dead = [sum(x["dead"][s] for x in battles) for s in (0, 1)]
    peace = (f"House {names[sides[1 - won][0]]} opened its hall and asked for terms." if winner else
             "Neither side could finish it. Both went home and buried their dead.")
    return {"id": f"{'war' if happened else 'whatif'}-{state['year']}-{a}-{b}", "happened": happened, "year": state["year"], "season": state["season"],
            "houses": {h: {"name": names[h], "color": state["houses"][h]["color"]} for s in sides for h in s},
            "captains": {p["id"]: p["name"] for s in sides for h in s for p in state["captains"].get(h, [])},
            "name": f"The war of {names[a]} and {names[b]}", "sides": sides, "hostile_acts": state["hostile"].get((a, b), 0) + state["hostile"].get((b, a), 0),
            "battles": battles, "fallen": fallen, "winner": winner, "dead": dead, "peace": peace}


# --- where: read from the same proposed map as the 3D island ------------------------------------------------------------
def from_tables(T, sites) -> dict:
    """The state a war needs, from the published tables (houses, people, feelings, clients, events) and site/world's
    war map (seats, open fields). What isn't published isn't here, so nothing sealed can shape or show in a war."""
    clients = {}
    for c in T["house_clients"]:
        if c["house_id"]:
            clients[c["house_id"]] = c["count"] or 0
    now = T["world"][0]
    houses = {h["id"]: {**h, "clients": clients.get(h["id"], 0)} for h in T["houses"]}
    hostile = {}
    for e in T["events"]:
        if e["kind"] in ("threaten", "accuse", "demand", "insult", "rumor", "sanction", "lawsuit", "raid", "duel") and len(e["houses"] or []) > 1:
            k = (e["houses"][0], e["houses"][1])
            hostile[k] = hostile.get(k, 0) + 1
    captains = {}
    rank = {"head": 1, "heir": 0, "spouse": 3, "kin": 2, "retainer": 2, "child": 2}
    for p in sorted(T["people"], key=lambda p: (rank.get(p["role"], 9), p["born_year"] or 0)):
        age = now["year"] - (p["born_year"] if p["born_year"] is not None else now["year"])
        if p["alive"] and not p["absent"] and 18 <= age <= 62 and p["role"] in rank:
            captains.setdefault(p["house_id"], []).append({"id": p["id"], "name": p["name"]})
    seats = {int(k): v for k, v in sites["seats"].items()}

    def field(a, b):
        mx, mz = (seats[a]["x"] + seats[b]["x"]) / 2, (seats[a]["z"] + seats[b]["z"]) / 2
        return min(sites["fields"], key=lambda f: math.hypot(f["x"] - mx, f["z"] - mz))
    return {"year": now["year"], "season": now["season"], "houses": houses, "hostile": hostile, "captains": captains, "seats": seats,
            "feelings": {(f["from_house"], f["to_house"]): f["feeling"] for f in T["house_feelings"]},
            "lands": {int(k): v for k, v in sites["lands"].items()}, "field": field, "field_name": lambda a, b: field(a, b)["name"]}


def about(w) -> str:
    """One line for the list of wars: why these two, and how big it is. (Not who wins.)"""
    a, b = (s[0] for s in w["sides"])
    n = {int(k): v["name"] for k, v in w["houses"].items()}
    joined = [n[h] for s in w["sides"] for h in s[1:]]
    return (f"{n[a]} and {n[b]} have quarrelled {w['hostile_acts']} times in {w['year']} years. " + (f"{' and '.join(joined)} would join in. " if joined else "")
            + f"The largest battle has {max(sum(x['fought']) for x in w['battles'])} men.")


def main():
    import argparse
    from pathlib import Path
    ap = argparse.ArgumentParser(description="Work out a war that hasn't happened, from the published world, for the 3D replay.")
    ap.add_argument("--tables", required=True, help="a folder of published tables as JSON (houses.json, people.json, ...)")
    ap.add_argument("--out", default="site/world/assets/wars")
    ap.add_argument("--seed", default="1")
    ap.add_argument("--houses", help="two house ids, e.g. 6,3 (default: the quarrel nearest to war)")
    A = ap.parse_args()
    T = {n: json.loads((Path(A.tables) / f"{n}.json").read_text()) for n in ("houses", "people", "house_feelings", "house_clients", "events", "world")}
    sites = json.loads(Path("site/world/assets/island/seats.json").read_text())
    state = from_tables(T, sites)
    a, b = map(int, A.houses.split(",")) if A.houses else likeliest(state)[:2]
    war = make_war(state, a, b, A.seed)
    out = Path(A.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{war['id']}.json").write_text(json.dumps(war, separators=(",", ":")))
    index = [{**{k: w[k] for k in ("id", "name", "year", "season", "happened")}, "about": about(w)} for w in (json.loads(p.read_text()) for p in sorted(out.glob("*-*.json")))]
    (out / "index.json").write_text(json.dumps(index, indent=1))
    print(war["name"], "sides", war["sides"], "dead", war["dead"], "winner", war["winner"])
    for x in war["battles"]:
        print(" ", x["title"], "| fought", x["fought"], "dead", x["dead"], "winner", x["winner"], f"{x['seconds']}s", len(x["companies"]), "companies")
        for m in x["moments"]:
            print("     ", m["t"], m["text"])
    print("  fallen:", [(p["name"], p["fate"]) for p in war["fallen"]], "|", war["peace"])


if __name__ == "__main__":
    main()
