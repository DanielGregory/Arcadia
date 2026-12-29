// A day in the life: who is out, where they go and what they are doing at any time of day. No three.js in here.
//
// Everyone's day is a list of stretches: at home (indoors), walking somewhere, doing something there, walking on,
// and home again at night. It is worked out once per person; after that "where is Ysolde at 14:20?" is only a
// lookup. Nothing is stepped forward, so the time of day can jump (the Dawn and Night buttons) and everyone is
// simply where they would be.
//
// Two sorts of people:
//   named      the engine's own people (?world=sandbox). WHERE they belong this season comes from the location
//              model (site/js/locations.js): an act the engine recorded, else their work, else home.
//   townsfolk  unnamed, only here to fill the streets: porters, sellers, water carriers, sailors, children...
// The hours, the errands and the poses are imagined, for show. Nothing here is ever written back to the world:
// the engine alone says what happened.

import { rng } from "./layout.js";
import { coastX } from "./terrain.js";
import { boardsAlong } from "./boards.js";
import { personalDay } from "./character.js";
import { Ways, makeRoute, along, walkHeight } from "./ways.js";
import { Solids, solidsOf } from "./solids.js";

export const POSE = { stand: 0, walk: 1, talk: 2, work: 3, sit: 4, pray: 5, dance: 6, reach: 7, hold: 8 };
export const PROP = { none: 0, jar: 1, sack: 2, staff: 3, hammer: 4, spear: 5 };

// How long a day lasts on screen. Forty minutes at the daytime pace (an hour is a hundred seconds), so walking
// looks like walking and doesn't eat the whole day; the night goes by four times as fast.
export const DAY = { seconds: 2400, nightRate: 4, dusk: 0.88, dawn: 0.235 };
export const rate = t => ((t % 1) > DAY.dusk || (t % 1) < DAY.dawn ? DAY.nightRate : 1);

const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return s - Math.floor(s); };
const pick = (r, list) => list[Math.floor(r() * list.length)];

export function buildDaily(L, features, W, { townsfolk = 300, seed = 1717, trees = 0, treeStep } = {}) {
  const r = rng(seed * 13 + 5);
  const lines = [
    ...L.streets.map(s => ({ pts: s.map(p => ({ x: p.x, z: p.z })), step: 3 })),
    ...L.paths.map(p => ({ pts: p.pts, step: 4 })),
    ...features.roads.map(rd => ({ pts: rd.pts, step: 10, road: true })),
  ];
  if (L.mole) lines.push({ pts: L.mole.map(p => ({ x: p.x, z: p.z, y: 1.95 })), step: 3 });
  // what they must walk round, as it is really drawn (trees: how close together the terrain grows its own)
  const solids = new Solids(solidsOf(L, seed, L.seats || []), { wild: trees, step: treeStep }), ways = new Ways(lines, solids);
  // a spot moved off anything solid it landed in
  const safe = (q, r = 0.34, reach = 4) => { if (!solids.hit(q.x, q.z, r, q.y)) return q; const c = solids.clear(q.x, q.z, r, reach, q.y); return c ? { ...q, x: c.x, z: c.z } : q; };

  // --- places people go to --------------------------------------------------------------------------
  const taken = [], today = [];                 // spots spoken for: for good, and for today only (the engine's people)
  let spots = taken;
  const clear = (x, z, gap) => [taken, today].every(l => l.every(q => Math.abs(q.x - x) > gap || Math.abs(q.z - z) > gap || Math.hypot(q.x - x, q.z - z) > gap));
  // an open bit of ground near (x, z), the closest that is free; reserved for whoever asked
  function open(x, z, gap = 1, reach = 45, steep = 0.75, room = gap > 2 ? 1.3 : 0.4) {
    for (let k = 0; k < 420; k++) {
      const d = reach * Math.sqrt(k / 420), a = k * 2.399963, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (ways.standable(px, pz, steep, room) && clear(px, pz, gap) && !ways.enclosed(px, pz)) { const s = { x: px, z: pz }; spots.push(s); return s; }
    }
    return solids.clear(x, z, 0.4, reach) || { x, z };
  }
  class Place {
    constructor(name, x, z, { steep = 0.75, reach = 45, center = null } = {}) {
      const c = center || open(x, z, 2, reach, steep);
      Object.assign(this, { name, x: c.x, z: c.z, steep, reach, circle: null });
    }
    get hub() { return (this.gate ??= ways.access(this.x, this.z)); }     // where the network is joined (asked for once it is mended)
    at(s, yaw, extra) { s = safe(s, 0.3, 2.5); return { x: s.x, z: s.z, y: s.y, yaw, hub: this.hub, place: this, ...extra }; }
    // a spot on its own, facing anywhere
    alone(gap = 1.6) { const s = open(this.x, this.z, gap, this.reach, this.steep); return this.at(s, hash(s.x, s.z) * 6.283); }
    // a place in a little group: two to four people facing each other
    talking() {
      if (!this.circle || this.circle.left === 0) {
        const s = open(this.x, this.z, 2.4, this.reach, this.steep), n = 2 + Math.floor(hash(s.x, s.z) * 3);
        this.circle = { s, n, left: n, a0: hash(s.z, s.x) * 6.283 };
      }
      const c = this.circle, a = c.a0 + (--c.left / c.n) * Math.PI * 2, rr = 0.62 + c.n * 0.08;
      return this.at({ x: c.s.x + Math.cos(a) * rr, z: c.s.z + Math.sin(a) * rr }, Math.atan2(-Math.cos(a), -Math.sin(a)), { pose: POSE.talk });
    }
  }
  const quayX = z => coastX(z) - 4;
  const market = new Place("the market", -32.6, 4), harbour = new Place("the harbour", quayX(6), 6);
  const temple = new Place("the sea temple", 14, -26), summit = new Place("the summit temple", -92, -8);
  const upper = new Place("the terraces", -55, -36), gate = new Place("the western gate", -150, 6);
  const hall = new Place("the council hall", -8, 47);
  // the end of the mole, out in the water: a line of places to stand on its stones
  const mole = new Place("the mole", 0, 0, { center: L.mole ? L.mole[L.mole.length - 2] : { x: harbour.x, z: harbour.z } });
  mole.alone = () => { const q = L.mole ? L.mole[L.mole.length - 1 - (mole.i = ((mole.i || 0) + 1) % 6)] : harbour; return mole.at({ x: q.x + 0.8, z: q.z, y: L.mole ? 1.95 : undefined }, 1.2 + hash(mole.i) * 0.8); };
  const squares = L.squares.map((q, i) => ({ ...new Place(q.name || (features.villages[i]?.name || "the village") + "'s square", q.x, q.z, { reach: 16 }), v: features.villages[i] }))
    .map(o => Object.setPrototypeOf(o, Place.prototype));

  // this season's events get their ground before anyone else picks a place to stand
  const kept = new Map();
  for (const e of W?.events || []) {
    const p = e.year === W.now.year && e.season === W.now.season && W.place(e.place_id);
    if (!p || p.x == null) continue;
    const s = open(p.x, p.z, 6, 60, 0.6);
    for (let i = 0; i < 9; i++) taken.push({ x: s.x + Math.cos(i * 0.7) * 3.6, z: s.z + Math.sin(i * 0.7) * 3.6 });
    kept.set(e.id, s);
  }

  // market stalls: at the market, along the quay, and one or two in each village square
  const stalls = [];
  const stall = (place, x, z, reach) => {
    const s = open(x, z, 4.2, reach, 0.45);
    if (!ways.standable(s.x, s.z, 0.5)) return;
    const yaw = Math.atan2(place.x - s.x, place.z - s.z) || 0;
    // both ends on the ground: set at the average height, its posts reach down
    stalls.push({ x: s.x, z: s.z, y: walkHeight(s.x, s.z), yaw, place, tint: Math.floor(hash(s.x, 3) * 5), goods: Math.floor(hash(s.z, 4) * 4) });
  };
  for (let i = 0; i < 7; i++) stall(market, market.x + Math.cos(i * 0.9) * 9, market.z + Math.sin(i * 0.9) * 9, 34);
  for (const z of [-20, -8, 30, 44]) stall(harbour, quayX(z) - 2.4, z, 6);
  for (const q of squares) for (let i = 0; i < 2; i++) stall(q, q.x + Math.cos(i * 2.2 + 1) * 8, q.z + Math.sin(i * 2.2 + 1) * 8, 8);
  for (const s of stalls) solids.add({ x: s.x, z: s.z, w: 2.7, d: 1.5, rot: s.yaw - Math.PI / 2, top: s.y + 2.5, stall: true });
  ways.mend();
  const inFront = (s, k) => { const a = s.yaw + (k - 0.5) * 0.9; return s.place.at({ x: s.x + Math.sin(a) * 2.1, z: s.z + Math.cos(a) * 2.1 }, a + Math.PI, { pose: POSE.talk }); };
  // the dream paintings on the mole (scene/gallery.js), and the places to stand in front of them
  const boards = boardsAlong(L.mole), paintings = { front: k => { const b = boards[Math.floor(k * boards.length)]; return b && mole.at({ x: b.at.x, z: b.at.z, y: 1.95 }, Math.atan2(b.x - b.at.x, b.z - b.at.z), { pose: POSE.stand }); } };
  for (const q of [market, harbour]) q.stallFront = k => { const own = stalls.filter(s => s.place === q); return own.length ? inFront(own[Math.floor(k * own.length)], hash(k, 7)) : q.alone(); };
  const behind = s => s.place.at({ x: s.x - Math.sin(s.yaw) * 1.15, z: s.z - Math.cos(s.yaw) * 1.15 }, s.yaw, { pose: POSE.talk });

  // --- homes -------------------------------------------------------------------------------------------
  // a house's door is in the middle of its front; people come out there (or at the gate of its yard, or just below the
  // terrace wall it stands on)
  const door = h => {
    const c = Math.cos(h.face), n = -Math.sin(h.face), yaw = Math.atan2(c, n);
    if (h.door) return { ...h.door };
    for (let k = (h.gate || h.front) + 0.42; k < h.front + 9; k += 0.3) {
      const x = h.x + c * k, z = h.z + n * k;
      if (!solids.hit(x, z, 0.32) && !ways.enclosed(x, z)) return { ...(h.door = { x, z, house: h, yaw }) };
    }
    const q = solids.clear(h.x + c * (h.front + 1), h.z + n * (h.front + 1), 0.32, 12, null, (x, z) => !ways.enclosed(x, z)) || h;
    return { ...(h.door = { x: q.x, z: q.z, house: h, yaw }) };
  };
  const yard = (home, k) => {         // a spot outside one's own door
    for (let i = 0; i < 6; i++) {
      const a = home.yaw + (hash(home.x, k + i * 7) - 0.5) * 2, d = 0.5 + hash(home.z, k + i * 7) * 1.4, x = home.x + Math.sin(a) * d, z = home.z + Math.cos(a) * d;
      if (!solids.crosses(home.x, home.z, x, z, 0.3)) return { x, z, home: true, yaw: home.yaw + (hash(k, home.x) - 0.5) * 1.6 };
    }
    return { ...home, home: true };
  };
  const nearestHouse = (x, z, k = 0) => L.houses.map(h => ({ h, d: Math.hypot(h.x - x, h.z - z) })).sort((a, b) => a.d - b.d)[k]?.h;

  const people = [];
  // stops: [{ spot, until (time of day), pose, prop, label }]
  const add = p => people.push({ id: people.length, speed: 1.15 + r() * 0.4, side: (r() - 0.5) * 2, wake: 0.25 + r() * 0.05, seed: r(), prop: 0, stops: [], ...p });

  // --- the named -----------------------------------------------------------------------------------------
  const placeOf = new Map();
  const enginePlace = p => {
    if (!placeOf.has(p.id)) {
      const known = { "the market": market, "the terraces": upper, "the harbour": harbour }[p.name];
      placeOf.set(p.id, known || new Place(p.name, p.x, p.z, { steep: 1.1, reach: Math.hypot(p.x, p.z) < 400 ? 30 : 60 }));
    }
    return placeOf.get(p.id);
  };
  const WORK = {   // what work looks like at each kind of place
    market: s => s.talking(), harbour: s => ({ ...s.alone(), pose: POSE.work }), shipyard: s => ({ ...s.alone(), pose: POSE.work, prop: PROP.hammer }),
    quarry: s => ({ ...s.alone(2.5), pose: POSE.work, prop: PROP.hammer }), groves: s => ({ ...s.alone(4), pose: POSE.reach }),
    temple: s => ({ ...s.alone(), pose: POSE.pray }), pasture: s => ({ ...s.alone(6), pose: POSE.hold, prop: PROP.staff }), hall: s => s.talking(),
  };
  const named = [];
  if (W) for (const p of W.people) {
    const w = W.where(p.id);
    if (!w) continue;
    const age = W.age(p) ?? 30, k = p.id;
    // they sleep at home if it is within reach of their day, else near where they are staying
    const far = Math.hypot(w.home.x - w.now.x, w.home.z - w.now.z) > 380, bed = far ? w.now : w.home;
    const h = nearestHouse(bed.x, bed.z, Math.floor(hash(k, 1) * (Math.hypot(bed.x, bed.z) < 400 ? 4 : 3)));
    add({ person: p, home: door(h), homeName: far ? "where they are staying" : "home", bed, w, tall: age < 3 ? 0.44 : Math.min(1, 0.52 + age * 0.03) * (p.sex === "f" ? 0.95 : 1.01), old: age > 58,
          robe: p.sex === "f" || age > 58 || ["head", "priest"].includes(p.role), beard: p.sex === "m" && age > 24 && hash(k, 12) < 0.75,
          color: W.houseColor(p.house_id), hair: hairOf(p, age), speed: age < 12 ? 1.5 : age > 62 ? 0.9 : 1.25 + hash(k, 11) * 0.25 });
    named.push(people[people.length - 1]);
  }
  const agentOf = new Map(named.map(a => [a.person.id, a]));

  // A new day for the engine's people: where each will go, and with whom (world/character.js says why).
  let dayNumber = -1;
  function newDay(n) {
    dayNumber = n;
    today.length = 0;                                 // yesterday's places to stand are free again
    const circles = new Map(), hearths = new Map(), couples = new Map();
    // a seat among others at a place at a time of day: circles of up to four fill one after another, so people
    // who go to the same place at the same hour do meet; family and friends are looked for first
    const meet = (place, slot, p) => {
      const k = place.name + slot, list = circles.get(k) || circles.set(k, []).get(k);
      const kin = c => c.who.some(q => q.house_id === p.house_id || W.ties(p.id).some(t => t.p.id === q.id));
      let c = list.find(c => c.who.length < 4 && kin(c) && hash(p.id, n) < 0.6) || list.find(c => c.who.length < 4 && c.who.length > 0 && (c.who.length < 2 || hash(p.id, c.s.x) < 0.7));
      if (!c) { c = { s: open(place.x, place.z, 2.4, place.reach, place.steep), who: [], a0: hash(p.id, n) * 6.283 }; list.push(c); }
      const a = c.a0 + [0, 0.5, 0.25, 0.75][c.who.length] * Math.PI * 2;
      c.who.push(p);
      return place.at({ x: c.s.x + Math.cos(a) * 0.8, z: c.s.z + Math.sin(a) * 0.8 }, Math.atan2(-Math.cos(a), -Math.sin(a)), { pose: POSE.talk });
    };
    // supper: everyone of a house sleeping at the same place sits down together outside it
    const table = a => {
      const k = a.person.house_id + ":" + a.bed.id;
      if (!hearths.has(k)) {
        const n = named.filter(b => b.person.house_id === a.person.house_id && b.bed.id === a.bed.id && (W.age(b.person) ?? 30) >= 3).length;
        const place = enginePlace(a.bed), r = Math.max(0.9, n * 0.13), s = open(place.x, place.z, r + 1.6, 60, 0.6, r + 0.4);
        for (let i = 0; i < 8; i++) today.push({ x: s.x + Math.cos(i * 0.785) * r, z: s.z + Math.sin(i * 0.785) * r });
        hearths.set(k, { s, r, n, i: 0, place });
      }
      const q = hearths.get(k);
      if (q.n < 2) return null;
      return () => { const a = (q.i++ / q.n) * Math.PI * 2; return q.place.at({ x: q.s.x + Math.cos(a) * q.r, z: q.s.z + Math.sin(a) * q.r }, Math.atan2(-Math.cos(a), -Math.sin(a))); };
    };
    // couples keep an hour together, some days
    const partnerOf = a => {
      const tie = W.ties(a.person.id).find(t => (t.kind === "spouse" || t.kind === "betrothed") && agentOf.has(t.p.id)), b = tie && agentOf.get(tie.p.id);
      if (!b || Math.hypot(a.home.x - b.home.x, a.home.z - b.home.z) > 330) return null;
      const k = Math.min(a.person.id, b.person.id) * 1000 + Math.max(a.person.id, b.person.id);
      if (hash(k, n * 5.1) > (tie.kind === "betrothed" ? 0.8 : 0.45)) return null;
      const inCity = Math.hypot(a.home.x + 60, a.home.z) < 330;
      if (!couples.has(k)) { const place = inCity ? [mole, summit, upper, temple][Math.floor(hash(k, n) * 4)] : squareNear(a); if (!place) return null; couples.set(k, { place, s: place.alone(2.6), i: 0 }); }
      const c = couples.get(k), side = c.i++ ? 1 : -1;
      return { kind: tie.kind, name: b.person.name, spot: c.place.at({ x: c.s.x + side * 0.42, z: c.s.z, y: c.s.y }, -side * Math.PI / 2, { pose: POSE.talk }) };
    };
    const squareNear = a => (Math.hypot(a.home.x + 60, a.home.z) < 330 ? market : squares.find(q => Math.hypot(q.x - a.home.x, q.z - a.home.z) < 260));
    spots = today;
    for (const a of named) {
      const w = a.w, now = enginePlace(w.now), away = w.now.id !== w.home.id;
      const label = w.why === "act" ? `at ${w.now.name}` : `${w.doing}${w.doing.includes(w.now.name.split(" ").pop()) ? "" : `, at ${w.now.name}`}`;
      const work = away && { spot: (WORK[w.now.kind] || (s => s.talking()))(now), label, why: w.why === "act" ? "this is where the season has taken them" : null, event: w.event };
      const ctx = { POSE, places: { market, harbour, temple, summit, upper, gate, mole, hall, paintings }, city: Math.hypot(a.home.x + 60, a.home.z) < 330, square: squareNear(a), yard: k => yard(a.home, k), work, meet,
                    hearth: table(a), partner: (W.age(a.person) ?? 30) >= 14 ? partnerOf(a) : null };
      const d = personalDay(a.person, W, ctx, n);
      Object.assign(a, { stops: d.stops, wake: d.wake, bedWhy: d.bed, sleep: 0.93 });
    }
    spots = taken;
  }

  // --- townsfolk ----------------------------------------------------------------------------------------
  const cityHouses = L.houses.filter(h => Math.hypot(h.x + 60, h.z) < 210), DYES = ["#c9b28a", "#d8cdb4", "#b0785a", "#8a9a86", "#a89a80", "#9c5f4a", "#7f8ea0", "#c79a5a", "#e2dac8", "#8d7560"];
  const nobody = (kind, home, stops, extra = {}) => add({ kind, home, homeName: "home", stops, tall: 0.93 + r() * 0.12, robe: r() < 0.45, color: pick(r, DYES),
                                                          beard: r() < 0.4, hair: pick(r, ["#2a1d14", "#3a2618", "#1c1512", "#5a4028", "#8a8078"]), ...extra });
  const ROLES = [
    [16, "porter", h => { const a = harbour.alone(), b = market.alone(), s = [];       // back and forth between quay and market
      for (let t = 0.36; t < 0.72; t += 0.1) s.push({ spot: a, until: t, pose: POSE.work, carry: PROP.none, label: "loading at the quay" }, { spot: b, until: t + 0.05, carry: PROP.sack, label: "bringing goods to market" });
      return [s, { robe: false, speed: 1.3 }]; }],
    [16, "townswoman with a water jar", h => { const s = pick(r, stalls.filter(q => q.place === market)) || null, w = market.alone();
      return [[{ spot: w, until: 0.34 + r() * 0.05, pose: POSE.work, label: "drawing water" }, { spot: { ...h }, until: 0.5, inside: true, carry: PROP.jar, label: "indoors" },
               { spot: s ? inFront(s, r()) : market.talking(), until: 0.58, label: "buying at the market" }, { spot: w, until: 0.66, pose: POSE.work, label: "drawing water" }, { spot: yard(h, 4), until: 0.74, carry: PROP.jar, pose: POSE.stand, label: "outside the house" }], { robe: true }]; }],
    [18, "townsman at market", () => [[{ spot: pick(r, stalls.filter(s => s.place === market || s.place === harbour)), until: 0.4 + r() * 0.1, buy: true, label: "looking over the stalls" }, { spot: market.talking(), until: 0.6 + r() * 0.08, label: "talking in the market" }, { spot: harbour.talking(), until: 0.76 + r() * 0.08, label: "watching the boats come in" }]]],
    [12, "sailor", () => { const a = harbour.alone(2); return [[{ spot: a, until: 0.5, pose: POSE.work, label: "mending nets" }, { spot: harbour.talking(), until: 0.58, label: "talking on the quay" }, { spot: a, until: 0.7, pose: POSE.work, label: "mending nets" }, { spot: harbour.talking(), until: 0.86 + r() * 0.03, label: "drinking on the quay" }], { robe: false }]; }],
    [9, "worshipper", () => [[{ spot: { ...temple.alone(1.2), pose: POSE.pray }, until: 0.42 + r() * 0.1, label: "praying at the sea temple" }, { spot: { ...summit.alone(1.2), pose: POSE.pray }, until: 0.66, label: "praying at the summit" }, { spot: market.talking(), until: 0.8, label: "talking in the market" }], { robe: true }]],
    [9, "mason", () => { const a = { ...upper.alone(2.5), pose: POSE.work, prop: PROP.hammer }; return [[{ spot: a, until: 0.49, label: "cutting stone for a wall" }, { spot: upper.talking(), until: 0.55, label: "resting" }, { spot: a, until: 0.72, label: "cutting stone for a wall" }, { spot: market.talking(), until: 0.84, label: "talking in the market" }], { robe: false }]; }],
    [9, "old neighbour", h => [[{ spot: yard(h, 1), until: 0.5, pose: POSE.sit, label: "sitting in the sun" }, { spot: upper.talking(), until: 0.62, label: "talking with neighbours" }, { spot: yard(h, 2), until: 0.79, pose: POSE.sit, label: "sitting by the door" }], { robe: true, hair: "#c8c2b8", old: true, speed: 0.8, tall: 0.92 }]],
    [11, "child", h => [[{ spot: yard(h, 1), until: 0.38, play: 5, label: "playing" }, { spot: pick(r, [market, harbour, upper]).alone(), until: 0.6, play: 8, label: "chasing friends" }, { spot: harbour.alone(), until: 0.76, play: 9, label: "running along the quay" }], { tall: 0.62 + r() * 0.16, speed: 1.6, robe: false }]],
  ];
  const total = ROLES.reduce((s, x) => s + x[0], 0);
  const cityFolk = Math.round(townsfolk * 0.62);
  for (let i = 0; i < cityFolk; i++) {
    let k = ((i * 0.618034) % 1) * total, role = ROLES[0];
    for (const q of ROLES) { role = q; if ((k -= q[0]) < 0) break; }
    const h = door(pick(r, cityHouses)), [stops, extra] = role[2](h);
    for (const s of stops) if (s.buy) s.spot = inFront(s.spot, r());
    nobody(role[1], h, stops, extra);
  }
  for (const s of stalls) {                                        // someone behind every stall
    const h = nearestHouse(s.x, s.z, Math.floor(r() * 6));
    nobody("stallholder", door(h), [{ spot: behind(s), until: 0.74 + r() * 0.05, label: "selling at their stall" }], { wake: 0.255, robe: r() < 0.6 });
  }
  // the watch: at the gate and through the streets by night, asleep by day
  for (let i = 0; i < 6; i++) {
    const h = door(pick(r, cityHouses)), beats = [gate, market, harbour, summit, upper], s = [];
    for (let k = 0; k < 6; k++) s.push({ spot: beats[(k + i) % beats.length].alone(), until: 0.84 + k * 0.075, pose: POSE.hold, prop: PROP.spear, label: "keeping watch" });
    nobody("night watchman", h, s, { wake: 0.76, robe: false, prop: PROP.spear, lamp: true, color: "#6d3a2e", sleep: 1.3 });
  }
  // the villages: work in the lanes and fields by day, the square at evening
  squares.forEach((q, qi) => {
    const near = L.houses.filter(h => Math.hypot(h.x - q.x, h.z - q.z) < 170);
    for (let i = 0; i < Math.round((townsfolk * 0.3) / squares.length) && near.length; i++) {
      const h = door(pick(r, near)), kid = r() < 0.16;
      const a = r() * 6.283, d = 90 + r() * 90, field = open(q.x + Math.cos(a) * d, q.z + Math.sin(a) * d, 5, 40, 0.8), f = { ...field, name: "the fields", yaw: r() * 6.28, hub: q.hub, pose: r() < 0.7 ? POSE.work : POSE.reach, prop: PROP.hammer };
      nobody(kid ? "child" : "villager", h, kid ? [{ spot: q.alone(), until: 0.76, play: 8, label: `playing in ${q.name}` }]
        : [{ spot: f, until: 0.47 + r() * 0.05, label: "working the land" }, { spot: q.talking(), until: 0.57, label: `resting in ${q.name}` }, { spot: f, until: 0.68, label: "working the land" }, { spot: q.talking(), until: 0.8 + r() * 0.07, label: `out for the evening in ${q.name}` }],
        kid ? { tall: 0.7, speed: 1.6, robe: false } : {});
    }
  });
  // travellers with a loaded donkey, on the roads out of Corva and between the villages
  const donkeys = [];
  features.roads.forEach((rd, i) => {
    for (let k = 0; k < 3; k++) {
      const n = rd.pts.length, a = Math.floor(n * (k ? 0.3 + 0.25 * k : 0)), z = rd.pts[Math.min(n - 1, a + 1)], reach = rd.pts[Math.min(n - 1, a + Math.max(2, Math.round(420 / 28)))];
      const from = { ...safe({ x: z.x, z: z.z }), yaw: 0 }, to = { ...safe({ x: reach.x, z: reach.z }), yaw: 0, hub: ways.access(reach.x, reach.z) };
      nobody("traveller", from, [{ spot: to, until: 0.48, label: "resting by the road" }], { wake: 0.26 + r() * 0.1, prop: PROP.staff, robe: r() < 0.5, sleep: 0.9 });
      donkeys.push(people.length - 1);
    }
  });

  // --- herds: sheep that drift and graze, with someone watching them ------------------------------------------
  const herds = [];
  const herd = (x, z, n, name) => {
    const c = open(x, z, 12, 140, 0.55);
    if (!ways.standable(c.x, c.z, 0.7)) return;
    herds.push({ x: c.x, z: c.z, n, seed: hash(x, z) * 100 });
    const h = nearestHouse(c.x, c.z);
    const s = { ...safe({ x: c.x + 9, z: c.z + 5 }, 0.4, 8), yaw: -2.1, hub: ways.access(c.x, c.z), pose: POSE.hold, prop: PROP.staff };
    if (Math.hypot(h.x - c.x, h.z - c.z) < 400) nobody("shepherd", door(h), [{ spot: s, until: 0.75, label: `watching the flock ${name}` }], { prop: PROP.staff, wake: 0.25, robe: false, color: "#a8906a" });
  };
  herd(-20, 200, 12, "above the bay"); herd(-230, 90, 14, "outside the gate"); herd(-260, -120, 12, "on the hill");
  for (const q of squares) herd(q.x - 170, q.z + 120, 16, "by the village");
  herd(-3580, 260, 26, "on the high pastures"); herd(-3700, 420, 20, "by the steadings");

  // --- scenes: this season's events ------------------------------------------------------------------------
  // scene(event id, x, z, people) lets the sandbox put a crowd where something happened (sandbox.js)
  function scene(event, x, z, list) {
    const c = kept.get(event) || open(x, z, 7, 60, 0.6), hub = ways.access(c.x, c.z);
    for (const q of list) {
      const h = nearestHouse(c.x, c.z, Math.floor(r() * 12)), s = { ...safe({ x: c.x + q.dx, z: c.z + q.dz }), yaw: q.yaw ?? Math.atan2(-q.dx, -q.dz), hub };
      nobody(q.who, door(h), [{ spot: s, until: q.until, pose: q.pose, prop: q.prop, play: q.roam, label: q.label }],
             { wake: q.from, color: q.color || pick(r, DYES), sleep: q.until + 0.1, lamp: q.lamp, prop: q.prop || 0 });
    }
    return c;
  }

  if (W) newDay(0);
  return { people, boards, named, agentOf, newDay, get day() { return dayNumber; }, ways, stalls, herds, donkeys, scene, market, harbour, squares, plan: p => plan(p, ways) };
}

function hairOf(p, age) {
  if (age > 58) return "#c8c2b8";
  const h = String(p.appearance?.hair || "").toLowerCase();
  if (/white|silver|gr[ae]y/.test(h)) return "#b8b2a8";
  if (/red|auburn|copper/.test(h)) return "#7a3a1e";
  if (/fair|blond|gold|honey/.test(h)) return "#b08a4c";
  if (/brown|chestnut/.test(h)) return "#4a2f1c";
  return "#1e1612";
}

// Who is with them: everyone standing within a few steps through (most of) a stretch spent somewhere.
export function company(p, leg, people) {
  const s = p.day[leg];
  if (!s || s.route || s.hidden) return [];
  const mid = (s.t0 + s.t1) / 2, out = [], reach = s.supper ? 4.5 : 2.3;
  for (const q of people) {
    if (q === p || !q.day) continue;
    for (const o of q.day) for (const u of [mid, mid + 1]) {
      if (o.route || o.hidden || u < o.t0 || u >= o.t1) continue;
      const d = Math.hypot(o.x - s.x, o.z - s.z);
      if (d < reach && (!s.supper || o.supper || d < 2) && !out.some(e => e.q === q)) out.push({ q, d: d - (q.person ? 10 : 0) });
    }
  }
  return out.sort((a, b) => a.d - b.d).map(o => o.q);
}

// Turn a person's stops into their day: stretches [{ t0, t1, ... }] from waking to the next waking. Walking takes
// as long as the way is; a stop they can't reach before night is left out.
function plan(p, ways) {
  const day = [], sleep = p.sleep ?? 0.93;
  const take = (t, len) => len / p.speed / (DAY.seconds / rate(t));     // metres -> share of the day
  let t = p.wake, here = { ...p.home }, last = p.homeName;
  const walk = (to, carry, label) => {
    const w = ways.way(here, to);
    if (!w) return false;
    const route = makeRoute(w, p.side, ways), dt = take(t, route.length);
    if (t + dt > sleep + 0.12) return false;
    if (route.length > 0.5) day.push({ t0: t, t1: t + dt, route, prop: carry, label });
    t += dt;
    return true;
  };
  for (const s of p.stops) {
    if (t > sleep - 0.02 || s.until < t) continue;
    const nm = s.spot.place?.name || (s.spot.home ? "home" : s.spot.name), going = s.inside || s.spot.home ? `walking ${p.homeName === "home" ? "home" : "back"}` : `on the way to ${nm || "work"}`;
    if (!walk(s.spot, s.carry ?? p.prop, s.supper ? "going in to supper" : `${going}${last && last !== nm ? ` from ${last}` : ""}`)) continue;
    const until = Math.max(t + 0.008, s.until);
    const q = { t0: t, t1: until, x: s.spot.x, z: s.spot.z, y: s.spot.y ?? ways.solids.floor(s.spot.x, s.spot.z), yaw: s.spot.yaw || 0, hidden: s.inside,
                pose: s.pose ?? s.spot.pose ?? POSE.stand, prop: s.prop ?? s.spot.prop ?? PROP.none, label: s.label, why: s.why, supper: s.supper, deed: s.deed, place: nm };
    if (s.play) q.play = loop(s.spot, s.play, p.seed, ways);
    day.push(q);
    t = until; here = s.spot; last = s.inside ? "home" : nm || "work";
  }
  if (here !== p.home && day.length) walk(p.home.hub == null && here.hub == null ? { ...p.home, hub: ways.access(p.home.x, p.home.z) } : p.home, p.prop, `walking ${p.homeName === "home" ? "home" : "back to " + p.homeName}`);
  const y = walkHeight(p.home.x, p.home.z);
  day.push({ t0: t, t1: p.wake + 1, x: p.home.x, y, z: p.home.z, yaw: p.home.yaw || 0, hidden: true, pose: 0, prop: 0, label: p.homeName === "home" ? "at home, indoors" : "indoors" });
  p.day = day; p.leg = 0;
  return day;
}
// a wobbly ring to run round (children at play, a search party going over the ground), kept off the houses and the water
function loop(c, size, seed, ways) {
  const pts = [], n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 * (seed < 0.5 ? 1 : -1);
    let d = size * (0.5 + 0.5 * hash(i, seed * 50));
    // (a point they can run to from the middle, and from the last point)
    const bad = () => { const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, q = pts.at(-1); return !ways.standable(x, z, 1) || ways.blocked(c.x, c.z, x, z) || (q && ways.blocked(q.x, q.z, x, z)); };
    while (d > 0.4 && bad()) d *= 0.6;
    if (d <= 0.4) d = 0;
    pts.push({ x: c.x + Math.cos(a) * d, z: c.z + Math.sin(a) * d });
  }
  while (pts.length > 1 && ways.blocked(pts.at(-1).x, pts.at(-1).z, pts[0].x, pts[0].z)) pts.pop();
  pts.push(pts[0]);
  return makeRoute(pts, 0, ways);
}

// Where someone is at time of day t (0..1). `time` is the running clock in seconds, for idle movement. Writes into out:
// x, y, z, yaw, pose, phase (how far through the step or gesture), prop, hidden, label, walking.
export function whereAt(p, t, time, out) {
  const day = p.day;
  let u = t < p.wake ? t + 1 : t;
  let s = day[p.leg || 0];
  if (!s || u < s.t0 || u >= s.t1) {
    let i = 0;
    while (i < day.length - 1 && u >= day[i].t1) i++;
    p.leg = i; s = day[i];
  }
  out.hidden = !!s.hidden; out.label = s.label; out.prop = s.prop || 0; out.walking = false;
  if (s.route) {
    const at = ((u - s.t0) / (s.t1 - s.t0)) * s.route.length;
    along(s.route, at, out);
    out.pose = POSE.walk; out.phase = (at / 1.4) * 6.283 / Math.max(0.6, p.tall); out.walking = true; out.at = at; out.route = s.route;
  } else if (s.play) {                                             // running about, with a pause now and then
    const L = s.play.length, beat = 9 + p.seed * 7, c = time / beat + p.seed * 10, f = c - Math.floor(c), go = Math.min(1, f / 0.75);
    const at = ((Math.floor(c) + go) * L * 0.5) % L;
    along(s.play, at, out);
    out.pose = f < 0.75 ? POSE.walk : POSE.talk; out.phase = f < 0.75 ? (at / 1.2) * 6.283 : time * 3; out.walking = f < 0.75;
    // they run out from where they came to a stop, and back to it when it's time to go
    const k = Math.min(1, ((u - s.t0) * DAY.seconds) / 4, ((s.t1 - u) * DAY.seconds) / 4);
    if (k < 1) { out.x = s.x + (out.x - s.x) * k; out.y = s.y + (out.y - s.y) * k; out.z = s.z + (out.z - s.z) * k; }
  } else {
    out.x = s.x; out.y = s.y; out.z = s.z; out.yaw = s.yaw + Math.sin(time * 0.17 + p.seed * 40) * 0.22; out.pose = s.pose;
    out.phase = time * (s.pose === POSE.work ? 3.1 + p.seed : s.pose === POSE.dance ? 5.5 : 1.5 + p.seed) + p.seed * 60;
  }
  return out;
}
