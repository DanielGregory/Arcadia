// Where everyone is: the location model (sandbox). Read-only, derived from what the engine publishes.
//
// Each person on the island has three places, and the one they are at NOW is the first of these that applies:
//
//   act      this season, they took part in an event (they are among its actors): they are where it happened.
//            The engine's own record of where someone is (people.place_id) counts as an act when it differs from
//            their home: the engine moved them there.
//   routine  where their work takes them in this season, by their house's trade and their role: the Valerius at the
//            harbour and the shipyards, the Theren in their groves (and at market in winter to sell the oil), the
//            Veyra up on the summer pastures and down at the steadings for winter, the judges in their hall, ...
//            Not everyone goes: small children, the very old and the household servants stay home; a retainer
//            follows the head of the house; of the rest, a few each season stay home (seeded per person).
//   home     the house's seat (their estate), or for some grown kin and retainers a home of their own: in the
//            city's terraces quarter (city houses) or in the village nearest the estate (country houses).
//
// The same is worked out for the season before, so the island can draw a path for whoever moved between them.
// The absent (Livia and Soren) have no place: where they are is sealed, and nothing here guesses at it.
//
// PROPOSED: the routine table below is a guess to be edited, like the estates' positions.

const SEASONS = ["spring", "summer", "autumn", "winter"];

// house -> season -> the routine place (by name). Keyed by house name; a house not listed stays home.
export const ROUTINE = {
  Corvane:   { spring: "the council hall", summer: "the summit", autumn: "the council hall", winter: "the council hall" },
  Valerius:  { spring: "the harbour", summer: "the harbour", autumn: "the north shore shipyards", winter: "the north shore shipyards" },
  Theren:    { spring: "the Theren hills", summer: "the Theren hills", autumn: "the Theren hills", winter: "the market" },
  Aurelian:  { spring: "the sea temple", summer: "the harbour", autumn: "the sea temple", winter: "the sea temple" },
  Marcellan: { spring: "the market", summer: "the harbour", autumn: "the market", winter: "the market" },
  Cassian:   { spring: "the quarries", summer: "the quarries", autumn: "the terraces", winter: "the terraces" },
  Severin:   { spring: "the hall of judgment", summer: "the council hall", autumn: "the hall of judgment", winter: "the hall of judgment" },
  Damaris:   { spring: "the market", summer: "the terraces", autumn: "the western gate", winter: "the terraces" },
  Veyra:     { spring: "the mountain sheepfolds", summer: "the mountain sheepfolds", autumn: "Mount Aetos", winter: "the Veyra steadings on the mountain" },
  Solenne:   { spring: "the market", summer: "the terraces", autumn: "the council hall", winter: "the market" },
};
// the words for each kind of routine (for the character panel)
const DOING = {
  "the council hall": "sits in council", "the summit": "keeps the citadel", "the harbour": "works the harbour",
  "the north shore shipyards": "at the shipyards", "the Theren hills": "in the groves", "the market": "at market",
  "the sea temple": "serves at the temple", "the quarries": "cuts stone at the quarries", "the terraces": "in the terraces quarter",
  "the hall of judgment": "sits in judgment", "the western gate": "tends the sick at the western gate",
  "the mountain sheepfolds": "with the flocks on the summer pastures", "Mount Aetos": "hunting on the mountain",
};

function hash(s) {   // a small stable hash of a string, 0..1
  let h = 2166136261;
  for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

export function prevSeason(now) {
  const i = SEASONS.indexOf(now.season);
  return i > 0 ? { year: now.year, season: SEASONS[i - 1] } : { year: now.year - 1, season: "winter" };
}

// locate(W) -> Map(person id -> { home, routine, now, prev, why, doing, moved }) for everyone alive on the island.
// Places are place records (with x, z); a place with no position (off the island) is never chosen.
export function locate(W) {
  const places = W.places.filter(p => p.x != null);
  const byName = new Map(places.map(p => [p.name, p]));
  const byId = new Map(places.map(p => [p.id, p]));
  const city = p => Math.hypot(p.x, p.z) < 400;
  const villages = places.filter(p => p.kind === "village");
  const nearestVillage = p => villages.reduce((b, v) => (!b || Math.hypot(v.x - p.x, v.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? v : b), null);
  const prev = prevSeason(W.now);
  const actsIn = (y, s) => {   // person -> the place of their latest act in that season
    const m = new Map();
    for (const e of W.events) if (e.year === y && e.season === s && byId.has(e.place_id)) for (const a of e.actors || []) m.set(a, { place: byId.get(e.place_id), e });
    return m;
  };
  const actNow = actsIn(W.now.year, W.now.season), actPrev = actsIn(prev.year, prev.season);
  const out = new Map();
  const people = W.people.filter(p => p.alive && !p.absent);
  const houseOf = id => W.house(id);

  function homeOf(p) {
    const h = houseOf(p.house_id), seat = h && byId.get(h.seat_place_id);
    if (!seat) return byId.get(p.place_id) || null;
    const age = W.age(p) ?? 30;
    if (["kin", "retainer"].includes(p.role) && age >= 20 && hash(p.id + "home") < 0.3)
      return city(seat) ? byName.get("the terraces") || seat : nearestVillage(seat) || seat;
    return seat;
  }
  function routineOf(p, season, home) {
    const h = houseOf(p.house_id), age = W.age(p) ?? 30;
    if (!h || age < 12 || age >= 75 || p.role === "servant" || p.role === "child" && age < 16) return { place: home, doing: "at home" };
    if (p.role === "retainer") {   // a retainer goes where the head of the house goes
      const head = W.person(h.head_id);
      if (head && head.id !== p.id) return routineOf(head, season, home);
    }
    if (p.role !== "head" && hash(p.id + season) < 0.2) return { place: home, doing: "at home this season" };
    const name = ROUTINE[h.name]?.[season];
    const place = name && byName.get(name);
    if (place && place.id === home.id) return { place, doing: "at home" };
    return place ? { place, doing: DOING[name] || "at work" } : { place: home, doing: "at home" };
  }
  for (const p of people) {
    const home = homeOf(p);
    if (!home) continue;
    const routine = routineOf(p, W.now.season, home), routinePrev = routineOf(p, prev.season, home);
    let now = routine.place, why = "routine", doing = routine.doing, event = null;
    const a = actNow.get(p.id), engine = byId.get(p.place_id);
    if (a) { now = a.place; why = "act"; event = a.e; doing = "here for what they did this season"; }
    else if (engine && engine.id !== home.id && engine.id !== byId.get(houseOf(p.house_id)?.seat_place_id)?.id) {
      now = engine; why = "act"; doing = "the engine has them here";
    }
    const ap = actPrev.get(p.id);
    const before = ap ? ap.place : routinePrev.place;
    out.set(p.id, { home, routine: routine.place, now, prev: before, why, doing, event, moved: before.id !== now.id });
  }
  return out;
}
