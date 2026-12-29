// Whose day is it? How one of the engine's people spends a day, from what the engine knows of them: their work
// this season, temperament (the four humours), what they value, their quirks, their family. No three.js in here.
//
// A day has the same bones for most: something early, work, the middle of the day, work again, an hour of their
// own, supper with the household, the evening, bed. What fills them is chosen here, and each choice carries its
// reason (`why`), so a day can be read as well as watched. The choices change from day to day (`n`).
//
// All of it is imagined from the published record, for show, and never written back. Sealed things are not in
// that record, so they can't slip in here.

const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return s - Math.floor(s); };

// how b stands to a, in a word or two ("their sister", "of House Theren")
export function relation(W, a, b) {
  const g = (f, m) => (b.sex === "f" ? f : b.sex === "m" ? m : null);
  const pa = W.parents(a.id).map(x => x.p.id), pb = W.parents(b.id).map(x => x.p.id);
  if (pa.includes(b.id)) return `their ${g("mother", "father") || "parent"}`;
  if (pb.includes(a.id)) return `their ${g("daughter", "son") || "child"}`;
  const tie = W.ties(a.id).find(t => t.p.id === b.id && t.kind !== "kin")?.kind;
  if (tie === "spouse") return `their ${g("wife", "husband") || "spouse"}`;
  if (tie === "betrothed") return "their betrothed";
  if (tie) return `their ${tie}`;
  if (pa.some(x => pb.includes(x))) return `their ${g("sister", "brother") || "sibling"}`;
  if (a.house_id && a.house_id === b.house_id) return b.role === "servant" || b.role === "retainer" ? "who serves the same house" : "of the same house";
  const h = W.house(b.house_id);
  return h && !b.name.includes(h.name) ? `of House ${h.name}` : "";
}

// ctx (from daily.js): places { market, harbour, temple, summit, upper, gate, mole }, the person's own { agent, home, work, yard, square },
// and meet(place, slot, who): a seat in a circle of people there. Returns the stops and when they wake.
export function personalDay(p, W, ctx, n) {
  const t = p.traits || {}, H = t.humors || {}, V = t.values || {}, Q = new Set(t.quirks || []);
  const age = W.age(p) ?? 30, chance = k => hash(p.id * 3.7 + k, n * 17.3 + k * 1.9);
  const { places: P, city, square, yard, work, meet, hearth, partner, POSE } = ctx, stops = [];
  const seaShy = Q.has("afraid of the sea");
  const out = (spot, until, label, why, extra) => { if (spot) stops.push({ spot, until, label, why, ...extra }); };

  if (age < 3) {                                                // the smallest: carried out into the sun by the door
    out(yard(1), 0.44, "sitting in the sun by the door", null, { pose: POSE.sit });
    out(yard(2), 0.72, "being minded outside the house", null, { pose: POSE.sit });
    return { stops, wake: 0.31 };
  }
  if (age < 13) {
    out(yard(1), 0.36, "playing by the house", null, { play: 5 });
    if (square) out(square.alone(), 0.56 + chance(1) * 0.04, `playing in ${square.name}`, Q.has("cannot keep still") ? "cannot keep still" : null, { play: 8 });
    if (city && !seaShy && chance(2) < 0.6) out(P.harbour.alone(), 0.7, "watching the boats", "wants to see what the boats bring in", { pose: POSE.stand });
    else out(yard(3), 0.7, "helping about the house", null, { pose: POSE.work });
    if (hearth) out(hearth(p), 0.79, "at supper with the household", null, { pose: POSE.sit, supper: true });
    return { stops, wake: 0.28 + chance(3) * 0.03 };
  }

  // --- early -----------------------------------------------------------------------------------------------
  let wake = 0.268 + chance(4) * 0.03;
  if (city) {
    if (V.faith > 0.62 || (Q.has("superstitious") && chance(5) < 0.6))
      out({ ...P.temple.alone(1.2), pose: POSE.pray }, wake + 0.1, "praying at the sea temple", V.faith > 0.62 ? "begins the day with the gods" : "superstitious: would not start a day without it");
    else if (H.melancholic > 0.33 && !seaShy && chance(6) < 0.6) out(P.mole.alone(), wake + 0.1, "alone at the end of the mole, looking at the water", "melancholic: likes the harbour before anyone is about", { pose: POSE.stand });
    else if (Q.has("cannot keep still")) out(P.gate.alone(), wake + 0.1, "walking the walls before work", "cannot keep still");
  }
  // --- work, and the middle of the day -------------------------------------------------------------------------
  const sings = Q.has("sings while working") ? ", singing" : "";
  if (work) out(work.spot, 0.47 + chance(7) * 0.03, work.label + sings, work.why, { deed: work.event });
  else out(yard(1), 0.43, `${age > 64 ? "sitting outside" : "busy about"} the house${age > 64 ? "" : sings}`, null, { pose: age > 64 ? POSE.sit : POSE.work });
  // (whoever works a long way from the square eats where they work)
  const nearWork = !work || !square || Math.hypot(work.spot.x - square.x, work.spot.z - square.z) < 170;
  if (square && age < 90 && nearWork) {
    const noon = 0.57 + chance(8) * 0.03, place = city ? (seaShy ? P.market : chance(9) < 0.65 ? P.market : P.harbour) : square;
    if (Q.has("collects old things") && city) out(P.market.stallFront(chance(10)), noon, "turning over what's on the stalls", "collects old things, and never passes a stall");
    else if (Q.has("generous to strangers") && city && chance(11) < 0.6) out(meet(P.gate, "noon", p), noon, "sharing bread with travellers at the gate", "generous to strangers");
    else if (Q.has("a gossip")) out(meet(place, "noon", p), noon + 0.03, `hearing the news in ${place.name}`, "a gossip: the news comes first");
    else out(meet(place, "noon", p), noon, `resting in ${place.name}`, null);
  }
  if (work && (chance(12) < 0.8 || !nearWork)) out(work.spot, 0.67 + chance(13) * 0.02, work.label + sings, null);
  else if (!work) out(yard(2), 0.66, age > 50 ? "sitting outside the house" : "at work by the door" + sings, null, { pose: age > 50 ? POSE.sit : POSE.work });

  const own = 0.718 + chance(20) * 0.024;                                   // (not everyone sets off at the same moment)
  // --- an hour of their own -----------------------------------------------------------------------------------
  if (partner) out(partner.spot, own, partner.kind === "betrothed" ? `walking out with ${partner.name}` : `with ${partner.name}, away from the house`,
                   partner.kind === "betrothed" ? "betrothed, and the evenings are long" : V.love > 0.55 ? "keeps an hour for the two of them" : null);
  else if (city && !seaShy && chance(17) < 0.3) out(P.paintings.front(chance(18)), own, "looking at the dream paintings on the mole",
    Q.has("superstitious") ? "superstitious: looks for a sign in them" : H.melancholic > 0.33 ? "melancholic: one of them looks like a place they know" : "wants to see what was dreamt");
  else if (city) {
    if (V.ambition > 0.65) out(meet(P.hall, "late", p), own, "being seen at the council hall", "ambitious: goes where decisions are made");
    else if (V.wealth > 0.65) out(P.harbour.stallFront(chance(14)), own, "asking prices along the quay", "keeps an eye on what things are worth");
    else if (Q.has("dotes on children")) out(meet(P.upper, "late", p), own, "among the children on the terraces", "dotes on children");
    else if (H.melancholic > 0.33) out(P.summit.alone(2), own, "up by the summit temple, alone", "melancholic: wants the height and the quiet", { pose: POSE.stand });
    else if (H.phlegmatic > 0.33) out(yard(4), own, "sitting by the door doing nothing at all", "phlegmatic: in no hurry", { pose: POSE.sit });
  }
  // --- supper and after ---------------------------------------------------------------------------------------
  if (hearth) out(hearth(p), 0.78 + chance(21) * 0.012, "at supper with the household", V.family > 0.7 ? "family before everything" : null, { pose: POSE.sit, supper: true });
  const early = Q.has("fears the dark");
  if (square && age < 76 && !early) {
    const late = Q.has("drinks too much") ? 0.89 : 0.835 + chance(15) * 0.03, sociable = (H.sanguine || 0) + (Q.has("a gossip") ? 0.3 : 0) + (Q.has("a gambler") || Q.has("drinks too much") ? 0.6 : 0);
    const place = city && !seaShy ? P.harbour : square;
    if (sociable + chance(16) * 0.5 > 0.5) out(meet(place, "night", p), late,
      Q.has("a gambler") ? `throwing dice in ${place.name}` : Q.has("drinks too much") ? `drinking late in ${place.name}` : `out for the evening in ${place.name}`,
      Q.has("a gambler") ? "a gambler" : Q.has("drinks too much") ? "drinks too much, and stays too long" : H.sanguine > 0.33 ? "sanguine: happiest in company" : null);
  }
  return { stops, wake, bed: early ? "home before dark: fears the dark" : null };
}
