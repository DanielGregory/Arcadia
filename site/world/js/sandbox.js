// The world engine's sandbox, shown on the island: /world/?world=sandbox
//
// Everything here READS the sandbox_* tables (Supabase, publishable key: read-only). The engine
// writes them (world/publish.py, after each season); this page never writes anything.
//
//   estates   each house's land: a coloured ring draped on the ground, and its name. The positions
//             are PROPOSED (world/placements.py), so every estate label says so.
//   lanterns  one per person who is on the island, at where they are now (site/js/locations.js: an act this
//             season, else their routine place for the season by role and house, else home), in their
//             house's colour. Tap one: the character panel, with their home, routine and where they are now.
//   paths     whoever moved since last season: a dotted line on the ground from where they were to where they
//             are, with a spark running along it.
//   people    a searchable list of everyone on the island (top left): pick a name to fly to their lantern.
//   season    the engine's current season sets the light (a pale spring sun, a hard summer one, a
//             low amber autumn, a grey winter) and the colour of the leaves and grass.
//   events    what happened this season, where it happened: guards with torches at a gate, a
//             search party with lights, a crowd at the council hall, a fire for a feast. The crowd are
//             townsfolk who walk there from their homes for it, and a label you can tap gives the event's words.
//   walking   the lanterns go where their people go through the day (world/daily.js, scene/people.js); close to,
//             the nearest are named, and the character panel says what they are doing now and can follow them.
//
//   sky       the Sky: this season's dreams as stars, placed by meaning (the same positions as the Sky on the home
//             page: world/publish.py star_positions). Brighter for dreams that were remembered and told; they come
//             out at night. Tap a star: whose dream it was, and its words.
//
// The absent (Livia and Soren) have no lantern: where they are is sealed.

import * as THREE from "../vendor/three.module.min.js";
import { heightAt } from "./world/terrain.js";
import { POSE, PROP } from "./world/daily.js";

import { loadWorld, personHtml } from "../../js/sandbox-data.js";

// Everything the island needs from the sandbox, through the shared reader (site/js/sandbox-data.js), which the
// Codex uses too: the same tables, the same helpers, the same character panel.
export async function loadSandbox() {
  const W = await loadWorld();
  return { W, world: W.now, places: W.places, houses: W.houses, people: W.people, events: W.events, beliefs: W.beliefs, dreams: W.dreams };
}

// --- the season: light and foliage -------------------------------------------------------------
// sun: multiplies the sun's colour; power: its strength; foliage: the colour green things lean to,
// and how far (0..1). Spring's green is fresh, summer's is burnt gold, autumn's is rust, winter's grey.
const SEASONS = {
  // (a Mediterranean island: winter stays green, only duller; it's summer that burns the hills gold)
  spring: { sun: "#fff4e6", power: 0.95, ambient: 1.05, foliage: "#6fae4a", amount: 0.3 },
  summer: { sun: "#fff0c8", power: 1.12, ambient: 1.0, foliage: "#b5a05a", amount: 0.32 },
  autumn: { sun: "#ffd0a0", power: 0.9, ambient: 0.95, foliage: "#a8803e", amount: 0.3 },
  winter: { sun: "#e2e8ff", power: 0.78, ambient: 0.92, foliage: "#5f7a52", amount: 0.25 },
};

// Patch a material so its green parts (leaves, grass) lean toward the season's colour. "Green" is
// measured from the colour itself: how much the green channel stands above red and blue. Stone,
// plaster and earth are left alone. Any existing onBeforeCompile (the hillside detail map) is kept.
export function seasonize(material, season) {
  const S = SEASONS[season] || SEASONS.spring;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    shader.uniforms.seasonColor = { value: new THREE.Color(S.foliage) };
    shader.uniforms.seasonAmount = { value: S.amount };
    shader.fragmentShader = "uniform vec3 seasonColor;\nuniform float seasonAmount;\n" + shader.fragmentShader.replace(
      "#include <color_fragment>", `#include <color_fragment>
      {
        float green = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b) * 0.92) * 6.0, 0.0, 1.0);
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
        diffuseColor.rgb = mix(diffuseColor.rgb, seasonColor * (lum / 0.42), green * seasonAmount);
      }`);
  };
  material.customProgramCacheKey = () => "season-" + season + "-" + material.name;
  material.needsUpdate = true;
}

// --- helpers ---------------------------------------------------------------------------------------
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

// a ribbon round a circle, lying on the ground (so an estate's edge follows hills and valleys)
function ringRibbon(cx, cz, r, width, color) {
  const n = Math.max(48, Math.min(240, Math.round(r / 6))), pos = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    for (const k of [-0.5, 0.5]) {
      const rr = r + k * width, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      pos.push(x, Math.max(heightAt(x, z), 0) + 0.8 + r * 0.002, z);
    }
    if (i < n) { const j = i * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide,
                                          polygonOffset: true, polygonOffsetFactor: -4 });
  return new THREE.Mesh(g, m);
}

// a soft round dot for the lanterns (drawn once into a canvas)
function dotTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.25, "rgba(255,255,255,.95)");
  grad.addColorStop(0.5, "rgba(255,255,255,.35)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// how many figures an event of each kind puts on the ground, how they stand, and whether there's a fire
const EVENT_LOOK = {
  guard: { n: 6, form: "line", torches: 2, verb: "Guards" },
  search: { n: 8, form: "scatter", torches: 4, verb: "A search" },
  gathering: { n: 14, form: "ring", fire: true, verb: "A gathering" },
  festival: { n: 18, form: "ring", fire: true, verb: "A festival" },
  feast: { n: 16, form: "ring", fire: true, verb: "A feast" },
  petition: { n: 9, form: "crowd", verb: "A petition" },
  testimony: { n: 7, form: "crowd", verb: "Testimony" },
  judgment: { n: 10, form: "crowd", verb: "A judgment" },
  judge: { n: 10, form: "crowd", verb: "A judgment" },
  rite: { n: 12, form: "ring", torches: 3, fire: true, verb: "A rite" },
  accuse: { n: 7, form: "crowd", verb: "An accusation" },
  pray: { n: 6, form: "line", torches: 1, verb: "Prayers" },
  work_land: { n: 8, form: "scatter", verb: "Work on the land" },
  threaten: { n: 8, form: "crowd", torches: 2, verb: "Threats" },
  investigate: { n: 4, form: "crowd", verb: "Inquiries" },
  alliance: { n: 8, form: "ring", verb: "An alliance" },
  marriage: { n: 10, form: "ring", torches: 2, verb: "A marriage offer" },
  bribe: { n: 3, form: "crowd", verb: "A bribe" },
  rumor: { n: 9, form: "scatter", verb: "Rumours" },
  flee: { n: 2, form: "line", torches: 1, verb: "A flight" },
  confess: { n: 4, form: "crowd", verb: "A confession" },
  act: { n: 5, form: "crowd", verb: "What a house did" },
  found: { n: 4, form: "crowd", torches: 1, verb: "Something found" },
  arrival: { n: 6, form: "crowd", verb: "A stranger arrived" },
  strange: { n: 12, form: "crowd", verb: "A strange thing" },
  other: { n: 5, form: "crowd", verb: "" },
  default: { n: 5, form: "crowd", verb: "" },
};

// --- the whole sandbox layer -----------------------------------------------------------------------
export function makeSandbox(data, { onFly, onFollow, daily } = {}) {
  const { W, world, places, houses, people, events, beliefs, dreams } = data;
  const group = new THREE.Group();
  const placeById = new Map(places.map(p => [p.id, p]));
  const houseById = new Map(houses.map(h => [h.id, h]));
  const color = id => houseById.get(id)?.color || "#f4e3b0";
  const flight = events.find(e => e.kind === "departure");

  // estates: a ring round each house's land, with its name above it
  const labels = [];
  const marks = [];        // the map's own marks (estate rings, travel lines): they fade away as you come down among the people
  for (const h of houses) {
    if (h.estate_x == null) continue;
    const r = h.estate_radius || 20;
    const ring = ringRibbon(h.estate_x, h.estate_z, r, Math.max(1.2, r * 0.018), h.color);
    marks.push({ m: ring.material, full: 0.6 });
    group.add(ring);
    labels.push({ kind: "estate", x: h.estate_x, z: h.estate_z, y: heightAt(h.estate_x, h.estate_z) + Math.min(60, 12 + r * 0.08),
                  near: Math.max(120, r * 1.5), far: Math.max(2500, r * 12),
                  html: `<i style="background:${esc(h.color)}"></i>House ${esc(h.name)}<small>estate · proposed</small>`,
                  pick: () => showHouse(h) });
  }

  // lanterns: everyone on the island, at where the location model puts them now (a little scatter, so a
  // household or a crowd at the market isn't one dot)
  const where = new Map(people.map(p => [p.id, W.where(p.id)]).filter(x => x[1]));
  const present = people.filter(p => where.has(p.id));
  const atPlace = new Map();
  const pos = [], col = [], lit = [];
  const c = new THREE.Color();
  const spot = (pl, k, id) => {   // the k-th person at a place: a sunflower spiral round it
    const city = Math.hypot(pl.x, pl.z) < 400;                  // inside Corva everything is close together
    const a = k * 2.399 + hash(id) * 0.6, rr = (city ? 2.2 : 9) * Math.sqrt(k + 0.5);
    const x = pl.x + Math.cos(a) * rr, z = pl.z + Math.sin(a) * rr;
    return new THREE.Vector3(x, Math.max(heightAt(x, z), 0.5) + 2.4, z);
  };
  for (const p of present) {
    const pl = where.get(p.id).now;
    const k = atPlace.get(pl.id) || 0;
    atPlace.set(pl.id, k + 1);
    const at = spot(pl, k, p.id);
    pos.push(at.x, at.y, at.z);
    c.set(color(p.house_id));
    col.push(c.r, c.g, c.b);
    lit.push({ p, v: at });
  }
  const litById = new Map(lit.map(l => [l.p.id, l]));

  // travel paths: from last season's place to this season's, for whoever moved; draped on the ground
  const paths = [];
  const fromCount = new Map();
  for (const l of lit) {
    const w = where.get(l.p.id);
    if (!w.moved) continue;
    const k = fromCount.get(w.prev.id) || 0;
    fromCount.set(w.prev.id, k + 1);
    const a = spot(w.prev, k, l.p.id), b = l.v;
    const n = Math.max(12, Math.min(160, Math.round(a.distanceTo(b) / 12))), pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      pts.push(new THREE.Vector3(x, Math.max(heightAt(x, z), 0.3) + 1.6 + Math.sin(t * Math.PI) * Math.min(30, n * 0.4), z));
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(g, new THREE.LineDashedMaterial({ color: color(l.p.house_id), dashSize: 4, gapSize: 3,
                                                                    transparent: true, opacity: 0.7, depthWrite: false }));
    line.computeLineDistances();
    line.renderOrder = 4;
    marks.push({ m: line.material, full: 0.6 });
    group.add(line);
    paths.push({ pts, phase: hash(l.p.id), p: l.p });
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(paths.length * 3), 3));
  const sparkCol = [];
  for (const q of paths) { c.set(color(q.p.house_id)); sparkCol.push(c.r, c.g, c.b); }
  sparkGeo.setAttribute("color", new THREE.Float32BufferAttribute(sparkCol, 3));
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  lg.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const lanternMat = new THREE.PointsMaterial({ size: 13, sizeAttenuation: false, map: dotTexture(), vertexColors: true,
                                                transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const lanterns = new THREE.Points(lg, lanternMat);
  lanterns.renderOrder = 5;
  lanterns.frustumCulled = false;
  group.add(lanterns);
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, map: lanternMat.map, vertexColors: true,
                                                                       transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.renderOrder = 5;
  if (paths.length) group.add(sparks);

  // this season's events, where they happened
  const latest = events.filter(e => e.year === world.year && e.season === world.season);
  const fires = [];
  const seenPlace = new Map();
  for (const e of latest) {
    const pl = placeById.get(e.place_id);
    if (!pl || pl.x == null) continue;
    const L = EVENT_LOOK[e.kind] || EVENT_LOOK.default;
    const k = seenPlace.get(pl.id) || 0;                   // a second event at the same place stands beside the first
    seenPlace.set(pl.id, k + 1);
    const city = Math.hypot(pl.x, pl.z) < 400;
    const ox = pl.x + (k ? Math.cos(k * 2.1) * (city ? 9 : 30) : 0), oz = pl.z + (k ? Math.sin(k * 2.1) * (city ? 9 : 30) : 0);
    const hc = color(e.houses?.[0]);
    // the crowd: people who come from their homes for it (world/daily.js), at a feast by evening, else by day
    const evening = !!L.fire, crowd = [];
    for (let i = 0; i < L.n; i++) {
      let dx, dz, pose = POSE.talk;
      if (L.form === "line") { dx = (i - L.n / 2) * 1.4; dz = 0; pose = e.kind === "pray" ? POSE.pray : POSE.hold; }
      else if (L.form === "ring") { const a = (i / L.n) * Math.PI * 2; dx = Math.cos(a) * 4.5; dz = Math.sin(a) * 4.5; pose = i % 3 ? POSE.dance : POSE.talk; }
      else if (L.form === "scatter") { dx = (hash(e.id * 31 + i) - 0.5) * 26; dz = (hash(e.id * 17 + i) - 0.5) * 26; pose = e.kind === "work_land" ? POSE.work : POSE.talk; }
      else { dx = (hash(e.id * 7 + i) - 0.5) * 7; dz = (hash(e.id * 13 + i) - 0.5) * 7; }
      crowd.push({ dx, dz, pose, who: e.kind === "guard" ? "guard" : "one of the crowd", label: `${(L.verb || "gathered").toLowerCase()}, ${pl.name}`, color: i < 2 || i % 3 === 0 ? hc : null,
                   from: evening ? 0.7 + hash(i) * 0.03 : 0.3 + hash(i) * 0.05, until: evening ? 0.93 : 0.72, roam: e.kind === "search" ? 12 : 0,
                   prop: e.kind === "guard" ? PROP.spear : 0, lamp: i < (L.torches || 0) });
    }
    const c0 = daily.scene(e.id, ox, oz, crowd), ex = c0.x, ez = c0.z;
    if (L.fire) fires.push(new THREE.Vector3(ex, Math.max(heightAt(ex, ez), 0.3), ez));
    labels.push({ kind: "event", x: ex, z: ez, y: Math.max(heightAt(ex, ez), 0) + 9, near: 30, far: 1800,
                  html: `⚑ ${esc(L.verb || e.text.split(/[,.]/)[0].slice(0, 42))}<small>${esc(pl.name)}</small>`, pick: () => showEvent(e, pl) });
  }
  const flames = [];
  for (const f of fires) {
    // a fire: tongues of light, small and hot low down, wide and red above
    const flame = new THREE.Group();
    [[0, 0.3, 1.5, "#ffd890"], [0.25, 0.5, 1.7, "#ff9a3c"], [-0.25, 0.6, 1.6, "#ff8a30"], [0, 1.1, 1.5, "#ff6a20"], [0, 0.8, 7, "#7a3008"]].forEach(([x, y, w, tint]) => {
      const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: lanternMat.map, color: tint, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      q.position.set(x, y, 0);
      q.scale.set(w, w < 5 ? w * 1.5 : w, 1);
      flame.add(q);
    });
    flame.position.set(f.x, f.y, f.z);
    group.add(flame);
    flames.push(flame);
  }

  // --- the Sky: this season's dreams as stars on a dome that moves with the camera (so they stay at infinity) ----
  const SKY_R = 30000;
  const nowDreams = (dreams || []).filter(d => d.year === world.year && d.season === world.season && d.sky_x != null);
  const sky = new THREE.Group();
  const starPts = [], starCol = [], stars = [];
  for (const d of nowDreams) {
    const az = d.sky_x * Math.PI * 2, el = THREE.MathUtils.degToRad(14 + d.sky_y * 62);
    const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    const told = (d.shared_with || []).length, b = d.recalled ? (told ? 1 : 0.75) : 0.4;
    starPts.push(dir.x * SKY_R, dir.y * SKY_R, dir.z * SKY_R);
    c.set(d.house_id ? color(d.house_id) : "#cfd8ff").lerp(new THREE.Color("#ffffff"), 0.55).multiplyScalar(b);
    starCol.push(c.r, c.g, c.b);
    stars.push({ d, dir });
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPts, 3));
  starGeo.setAttribute("color", new THREE.Float32BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, map: dotTexture(), vertexColors: true,
                                             transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.frustumCulled = false;
  starPoints.renderOrder = 1;
  sky.add(starPoints);
  group.add(sky);

  // --- labels (estates and events): HTML pinned to the world -------------------------------------
  const layer = document.createElement("div");
  layer.className = "labels sandbox-labels";
  document.body.append(layer);
  labels.sort((a, b) => (a.kind === "event" ? 0 : 1) - (b.kind === "event" ? 0 : 1));
  for (const l of labels) {
    l.el = document.createElement("button");
    l.el.className = `sb-label ${l.kind}`;
    l.el.innerHTML = l.html;
    l.el.addEventListener("click", ev => { ev.stopPropagation(); l.pick(); });
    layer.append(l.el);
  }

  // --- the panel (a person, a house, an event) ----------------------------------------------------
  const panel = document.createElement("aside");
  panel.id = "sbPanel";
  panel.hidden = true;
  document.body.append(panel);
  const show = html => { panel.innerHTML = `<button class="close" aria-label="Close">×</button>${html}`; panel.hidden = false;
                         panel.querySelector(".close").onclick = () => (panel.hidden = true); };

  // the full character panel (shared with the Codex entry): portrait, house, family, patron, recent actions,
  // public beliefs, every dream (with its painting if one was made), and a link to the Codex
  function whereHtml(p) {
    const w = where.get(p.id);
    if (!w) return "";
    const why = w.why === "act" ? (w.event ? `here for what they did: ${esc(w.event.text.split(/[.;]/)[0].slice(0, 90))}` : esc(w.doing))
                                : esc(w.doing);
    return `<h4>Where <small>this season (the routine is proposed)</small></h4>
      <p class="sub">Now: <b>${esc(w.now.name)}</b> · ${why}</p>
      <p class="sub">Home: ${esc(w.home.name)} · Routine this season: ${esc(w.routine.name)}</p>
      ${w.moved ? `<p class="sub">Last season: ${esc(w.prev.name)} → came to ${esc(w.now.name)}</p>` : ""}`;
  }
  let startWalk = null;
  let folk = null, shown = null;             // everyone as they are drawn (scene/people.js), and whose panel is open
  const agentOf = new Map(daily.people.filter(a => a.person).map(a => [a.person.id, a]));
  function showPerson(p, fly = false) {
    show(personHtml(W, p, { codexLink: true, maxDreams: 24 }));
    shown = agentOf.get(p.id) || null;
    const head = panel.querySelector(".person-head");
    (head || panel.firstElementChild).insertAdjacentHTML("afterend", (shown ? `<p class="now"><b></b> <button class="follow">Follow</button> <button class="follow day">Walk their day</button></p>` : "") + whereHtml(p));
    panel.querySelector(".follow")?.addEventListener("click", () => onFollow?.(agentOf.get(p.id)));
    panel.querySelector(".day")?.addEventListener("click", () => { panel.hidden = true; startWalk?.(p); });
    const l = litById.get(p.id);
    if (fly && shown && folk && !folk.whereIs(shown).hidden) onFollow?.(shown);
    else if (fly && l) onFly?.({ x: l.v.x, z: l.v.z, dist: Math.hypot(l.v.x, l.v.z) < 400 ? 70 : 220, el: 0.5 });
    panel.querySelectorAll("[data-person]").forEach(a => a.addEventListener("click", ev => {
      const q = W.person(a.dataset.person);
      if (q && !q.absent && litById.has(q.id)) { ev.preventDefault(); showPerson(q, true); }   // stay on the island if they're here
    }));
  }
  function showHouse(h) {
    const members = people.filter(p => p.house_id === h.id);
    const head = people.find(p => p.id === h.head_id);
    show(`
      <p class="who"><i style="background:${esc(h.color)}"></i>House ${esc(h.name)}</p>
      <p class="sub">${esc(h.claim)}${h.proposed ? " · <em>placeholder family (proposed)</em>" : ""}</p>
      <p class="sub">${esc(h.land)}</p>
      <p class="sub">Head: ${esc(head?.name || "?")} · ${members.length} in the house · food ${Math.round(h.food)}</p>
      <p class="sub"><em>Where the estate is drawn is PROPOSED: a guess to be moved.</em></p>
      <p class="sub"><a href="/codex/?world=sandbox#h${h.id}">Codex entry ↗</a></p>`);
    onFly?.({ x: h.estate_x, z: h.estate_z, dist: Math.max(260, (h.estate_radius || 20) * 4), el: 0.45 });
  }
  function showEvent(e, pl) {
    const names = (e.actors || []).map(id => people.find(p => p.id === id)?.name).filter(Boolean);
    show(`
      <p class="who">${esc((EVENT_LOOK[e.kind] || {}).verb || e.kind)} at ${esc(pl.name)}</p>
      <p class="sub">${esc(e.season)}, year ${e.year} · ${esc(e.outcome || "")}${names.length ? " · " + esc(names.join(", ")) : ""}</p>
      <p class="dream">${esc(e.text)}</p>`);
  }

  // --- the people list: search by name (or house, or place), pick one to fly to their lantern --------------
  const list = document.createElement("div");
  list.id = "sbPeople";
  list.innerHTML = `<button class="toggle" aria-expanded="false">People · ${present.length}</button>
    <div class="body" hidden><input type="search" placeholder="Search a name, house or place" aria-label="Search people"><ul></ul></div>`;
  document.body.append(list);
  const ul = list.querySelector("ul"), input = list.querySelector("input"), body = list.querySelector(".body"), toggle = list.querySelector(".toggle");
  const sorted = present.slice().sort((a, b) => (a.tier === "principal" ? 0 : 1) - (b.tier === "principal" ? 0 : 1) || a.name.localeCompare(b.name));
  function renderList() {
    const q = input.value.trim().toLowerCase();
    const hits = sorted.filter(p => !q || `${p.name} ${houseById.get(p.house_id)?.name || ""} ${where.get(p.id).now.name}`.toLowerCase().includes(q));
    ul.innerHTML = hits.slice(0, 120).map(p => `<li><button data-id="${p.id}"><i style="background:${esc(color(p.house_id))}"></i>${esc(p.name)}
      <small>${esc(houseById.get(p.house_id)?.name || "")} · ${esc(where.get(p.id).now.name)}${where.get(p.id).moved ? " ↝" : ""}</small></button></li>`).join("")
      || `<li class="none">No one by that name on the island</li>`;
  }
  input.addEventListener("input", renderList);
  input.addEventListener("keydown", ev => { if (ev.key === "Enter") ul.querySelector("button")?.click(); });
  ul.addEventListener("click", ev => {
    const b = ev.target.closest("button[data-id]");
    if (b) showPerson(W.person(b.dataset.id), true);
  });
  toggle.addEventListener("click", () => {
    body.hidden = !body.hidden;
    toggle.setAttribute("aria-expanded", String(!body.hidden));
    if (!body.hidden) { renderList(); input.focus(); }
  });

  // tap a lantern: the nearest one on screen within a finger's width
  const v = new THREE.Vector3();
  function tap(clientX, clientY, camera) {
    let best = null;
    for (const l of lit) {
      v.copy(l.v).project(camera);
      if (v.z > 1) continue;
      const sx = ((v.x + 1) / 2) * innerWidth, sy = ((1 - v.y) / 2) * innerHeight, d = Math.hypot(sx - clientX, sy - clientY);
      if (d < 22 && (!best || d < best.d)) best = { d, l };
    }
    if (best) { showPerson(best.l.p); return true; }
    if (starMat.opacity < 0.3) return false;      // the stars can be picked once they show
    let star = null;
    for (const st of stars) {
      v.copy(st.dir).multiplyScalar(SKY_R).add(camera.position).project(camera);
      if (v.z > 1) continue;
      const sx = ((v.x + 1) / 2) * innerWidth, sy = ((1 - v.y) / 2) * innerHeight, d = Math.hypot(sx - clientX, sy - clientY);
      if (d < 20 && (!star || d < star.d)) star = { d, st };
    }
    if (!star) return false;
    showDream(star.st.d);
    return true;
  }
  function showDream(d) {
    const who = people.find(p => p.id === d.dreamer_id);
    const told = (d.shared_with || []).length;
    show(`
      <p class="who">A dream${who ? ` of ${esc(who.name)}` : " heard in the streets"}</p>
      <p class="sub">${esc(d.season)}, year ${d.year} · ${d.recalled ? (told ? `remembered, told to ${told}` : "remembered") : "forgotten by morning"}</p>
      <p class="dream">${esc(d.text)}</p>
      ${d.retelling ? `<p class="sub">As it was told: ${esc(d.retelling)}</p>` : ""}`);
  }

  // the season's light: applied on top of the day cycle each frame
  const S = SEASONS[world.season] || SEASONS.spring;
  const sunTint = new THREE.Color(S.sun);
  function light({ sunLight, hemi }) {
    sunLight.color.multiply(sunTint);
    sunLight.intensity *= S.power;
    hemi.intensity *= S.ambient;
  }

  // names over the nearest of the engine's people, once you are close enough to see them
  const names = Array.from({ length: 7 }, () => { const el = document.createElement("div"); el.className = "sb-name"; el.style.opacity = 0; layer.append(el); return el; });
  function nameTheNear(camera) {
    const near = [];
    for (const a of agentOf.values()) {
      if (!a.now || a.now.hidden) continue;
      const d = Math.hypot(a.now.x - camera.position.x, a.now.y - camera.position.y, a.now.z - camera.position.z);
      if (d > 170) continue;
      v.set(a.now.x, a.now.y + a.tall * 1.95, a.now.z).project(camera);
      if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) near.push({ a, d, x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight });
    }
    near.sort((p, q) => p.d - q.d);
    const placed = [];
    for (const n of near) if (placed.length < names.length && n.y > 90 && n.y < innerHeight - 130 && !placed.some(q => Math.abs(q.x - n.x) < 80 && Math.abs(q.y - n.y) < 17)
      && daily.ways.sees(camera.position, { x: n.a.now.x, y: n.a.now.y + 1.6, z: n.a.now.z })) placed.push(n);
    names.forEach((el, i) => {
      const n = placed[i];
      if (!n) { el.style.opacity = 0; return; }
      if (el.textContent !== n.a.person.name) { el.textContent = n.a.person.name; el.style.borderColor = n.a.color; }
      el.style.opacity = (1 - THREE.MathUtils.smoothstep(n.d, 110, 170)).toFixed(2);
      el.style.transform = `translate(${n.x}px, ${n.y}px) translate(-50%, -100%)`;
    });
  }
  // the lanterns go where their people go
  let nowText = "";
  function walkLanterns() {
    const P = lg.attributes.position.array;
    lit.forEach((l, i) => {
      const a = agentOf.get(l.p.id);
      if (a?.day) l.v.set(a.now.x, a.now.y + 2.5, a.now.z);
      P[i * 3] = l.v.x; P[i * 3 + 1] = l.v.y; P[i * 3 + 2] = l.v.z;
    });
    lg.attributes.position.needsUpdate = true;
    lg.boundingSphere = null;
    const b = !panel.hidden && shown?.now && panel.querySelector(".now b"), text = b ? `Right now: ${shown.now.label}` : "";
    if (b && (text !== nowText || !b.textContent)) { b.textContent = text; nowText = text; }
  }

  function update(camera, state, time) {
    walkLanterns();
    nameTheNear(camera);
    // lanterns are brightest at night, but always visible (they are how you find people)
    // (close to, by day, the people themselves are there to be seen: the lanterns are for further off)
    const high = THREE.MathUtils.smoothstep(camera.position.y - Math.max(0, heightAt(camera.position.x, camera.position.z)), 60, 260);
    for (const q of marks) { q.m.opacity = q.full * high; q.m.visible = high > 0.02; }
    sparks.visible = high > 0.02;
    lanternMat.size = (6 + 5 * high + 4 * state.night) * Math.min(devicePixelRatio || 1, 2);
    lanternMat.opacity = Math.max(0.2 + 0.6 * high, 0.85 * state.night);
    for (const f of flames) f.visible = state.t > 0.72 || state.t < 0.02;
    for (const f of flames) f.children.forEach((q, i) => { q.position.y = [0.3, 0.5, 0.6, 1.1, 0.8][i] * (1 + 0.22 * Math.sin(time * (9 + i * 2.3) + i * 2)); q.material.opacity = 0.8 + 0.2 * Math.sin(time * (11 + i * 3.1) + i); });
    sky.position.copy(camera.position);              // the dream stars stay at infinity
    starMat.opacity = 0.08 + 0.92 * THREE.MathUtils.smoothstep(state.night, 0.15, 0.7);
    starMat.size = (7 + 4 * state.night) * Math.min(devicePixelRatio || 1, 2);
    if (paths.length) {   // a spark runs along each path, from last season's place to this one's, over and over
      const arr = sparkGeo.attributes.position.array;
      paths.forEach((q, i) => {
        const t = ((time * 0.12 + q.phase) % 1) * (q.pts.length - 1), j = Math.floor(t), f = t - j;
        const a = q.pts[j], b = q.pts[Math.min(j + 1, q.pts.length - 1)];
        arr[i * 3] = a.x + (b.x - a.x) * f; arr[i * 3 + 1] = a.y + (b.y - a.y) * f + 0.6; arr[i * 3 + 2] = a.z + (b.z - a.z) * f;
      });
      sparkGeo.attributes.position.needsUpdate = true;
    }
    const w = innerWidth, h = innerHeight, placed = [];
    for (const l of labels) {
      v.set(l.x, l.y, l.z);
      const d = camera.position.distanceTo(v);
      v.project(camera);
      let a = THREE.MathUtils.smoothstep(d, l.near * 0.5, l.near) * (1 - THREE.MathUtils.smoothstep(d, l.far, l.far * 1.6));
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) a = 0;
      // no pile-ups: a label that would cover one already placed (events go first) waits until
      // you come closer and they separate
      const sx = ((v.x + 1) / 2) * w, sy = ((1 - v.y) / 2) * h;
      if (a >= 0.03) {
        const bw = l.el.offsetWidth || 120, bh = l.el.offsetHeight || 34;
        if (placed.some(r => Math.abs(r.x - sx) < (r.w + bw) / 2 + 4 && Math.abs(r.y - sy) < (r.h + bh) / 2 + 2)) a = 0;
        else placed.push({ x: sx, y: sy, w: bw, h: bh });
      }
      l.el.style.opacity = a.toFixed(2);
      l.el.style.visibility = a < 0.03 ? "hidden" : "visible";
      if (a >= 0.03) l.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%)`;
    }
  }

  const moved = paths.length;
  const title = `Sandbox · ${world.season[0].toUpperCase() + world.season.slice(1)}, year ${world.year} · ${present.length} people · ${moved} on the move` +
                (nowDreams.length ? ` · ${nowDreams.length} dreams in the sky` : "");
  return { group, update, tap, light, title, showPerson, onWalk: f => { startWalk = f; }, setPeople: q => { folk = q; }, season: world.season };
}
