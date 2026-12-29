// Corva, living: the island. Wires the pieces together and runs the loop.
//
//   world/   pure data: the island's terrain function, the city layout, the day cycle (no rendering)
//   scene/   builders that turn that data into three.js objects (the ground in tiles, sky and sea,
//            the city, life, the distant islands)
//   render/  the painterly post-process
//   camera.js the fly rig: drag, pinch, twist, tap to travel; "Corva" flies home
//
// Step B added the island's villages, rivers, roads, forests and olive groves (made from the seed:
// world/features.js); next (step C) the map is stored in the world tables so the simulation can
// change it.

import * as THREE from "../vendor/three.module.min.js";
import { QUALITY, params, chooseQuality, safeSet, START_TIME } from "./config.js";
import { generateLayout, addVillages } from "./world/layout.js";
import { addWorld } from "./world/worldlayout.js";
import { generateFeatures } from "./world/features.js";
import { setFeatures } from "./world/featuremap.js";
import { makeRivers } from "./scene/rivers.js";
import { makePaths } from "./scene/paths.js";
import { makeLabels } from "./scene/labels.js";
import { dayState, TIMES } from "./world/daycycle.js";
import { makeSky, makeSea, shoreTexture, islandShoreTexture } from "./scene/skysea.js";
import { heightAt, CITY } from "./world/terrain.js";
import { Terrain } from "./scene/terrain.js";
import { makeDistantIslands } from "./scene/horizon.js";
import { makeCity, makeTrees } from "./scene/city.js";
import { makeShips, makeSmoke, makeClouds } from "./scene/life.js";
import { buildDaily, DAY, rate } from "./world/daily.js";
import { makePeople } from "./scene/people.js";
import { makeWalk } from "./walk.js";
import { makeWar } from "./war.js";
import { makeArmy } from "./scene/army.js";
import { addStrongholds } from "./world/strongholds.js";
import { makeStrongholds } from "./scene/strongholds.js";
import { makeGallery } from "./scene/gallery.js";
import { makeDreams } from "./scene/dream.js";
import { breeze } from "./scene/foliage.js";
import { Painter } from "./render/painterly.js";
import { FlyRig } from "./camera.js";
import { loadManifest, loadBackdrops, loadTextures, loadObject } from "./scene/aiassets.js";
import { at } from "./world/layout.js";
import { STORAGE } from "../../js/sandbox-data.js";
import { loadSandbox, makeSandbox, seasonize } from "./sandbox.js";

const qualityName = chooseQuality();
const Q = QUALITY[qualityName];
const seed = Number(params.get("seed")) || 1717;
const fixedTime = params.has("t") ? Number(params.get("t")) : null;
// ?world=sandbox: the world engine's sandbox on the island (estates, people as lanterns, the season,
// this season's events). Read-only, from the sandbox_* tables; without it nothing here changes.
const sandboxMode = params.get("world") === "sandbox";

// --- renderer, scene, camera --------------------------------------------------------------------
const canvas = document.getElementById("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Q.pixelRatio));
renderer.shadowMap.enabled = Q.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xffffff, 0.00018);   // light: the painter adds the real haze
const camera = new THREE.PerspectiveCamera(38, 1, 1, 60000);
const rig = new FlyRig(camera, canvas, { still: params.get("still") === "1" });
// ?view=x,z,dist,az,el: start somewhere else (for screenshots and links to a place)
if (params.has("view")) {
  const [x, z, dist, az, el] = params.get("view").split(",").map(Number);
  rig.jump({ x, z, dist, az, el });
}
const painter = new Painter(renderer, Q);

// --- the world ----------------------------------------------------------------------------------
// The island's villages, rivers and roads: saved for the default seed (tools/make_features.mjs),
// made here for any other. They must be in place before anything asks the ground's height, since
// the rivers carve their valleys into it.
const features = await fetch(`assets/island/features-${seed}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null)
                 ?? generateFeatures(seed);
// the houses' strongholds and the open fields: they level the ground they stand on (world/terrain.js)
if (seed === 1717) features.seats = await fetch("assets/island/seats.json").then(r => (r.ok ? r.json() : null)).catch(() => null);
setFeatures(features);
// ?world=sandbox: the engine's tables are read first, so they can shape the layout (Step C, world/worldlayout.js:
// homesteads on the estates, the city gate, shrines); the sandbox layer itself is built further down
const sandboxData = sandboxMode ? await loadSandbox().catch(e => ({ error: e })) : null;
const layout = addVillages(generateLayout(seed, qualityName), features.villages, seed);
const seats = addStrongholds(layout, features, sandboxData && !sandboxData.error ? sandboxData.W : null, seed);
addWorld(layout, sandboxData && !sandboxData.error ? sandboxData.W : null, { seed });
// the lanes and footpaths just laid out join the features, so trees keep off them (the workers
// building the ground get this full set)
setFeatures({ ...features, paths: layout.paths });
// AI-made assets (render/make_assets.py): textures by default (?ai=0 for none). The image-to-3D
// objects of the test round lost to the modelled buildings and boats; ?aiobjects=1 still shows them.
const useAI = params.get("ai") !== "0";
const manifest = useAI ? await loadManifest() : null;
const tex = useAI ? await loadTextures(manifest) : {};
const sky = makeSky(), sea = makeSea(shoreTexture(heightAt));
const city = makeCity(layout, Q, seed, { plaster: tex.plaster || null, detail: qualityName === "low" ? 0 : 1 });
const ships = makeShips(layout);
// The painted backdrops only work from stage 1's fixed viewpoint; with free flight the real
// terrain and the distant islands take their place. ?backdrop=sdxl still shows them, to compare.
const backdrops = useAI ? await loadBackdrops(params.get("backdrop") || "none", manifest,
                                             { paintedSky: params.get("paintedsky") === "1" }) : null;
if (backdrops) scene.add(backdrops.group);
if (params.get("aiobjects") === "1") {
  const BEST = { temple: "temple_12", ship: "ship_11", statue: "statue_12", fountain: "fountain_12" };
  const have = Object.keys(manifest?.objects?.triposr || {});
  const load = name => (have.includes(BEST[name]) ? loadObject("triposr", BEST[name]) : null);
  const [statue, fountain] = [await load("statue"), await load("fountain")];
  if (statue) { const p = at(6, -27), s = statue(4.2); s.position.set(p.x, p.y, p.z); s.rotation.y = Math.PI / 2; scene.add(s); }
  if (fountain) { const p = at(37, 6), f = fountain(2.6); f.position.set(p.x, p.y - 0.2, p.z); scene.add(f); }
}
const smoke = makeSmoke(layout, Q.smoke);
const clouds = makeClouds(qualityName === "low" ? 10 : 18, qualityName === "low" ? 16 : 34);
// the ground, in tiles; the first batch is built right away so the first frame is complete
const terrain = new Terrain({ finest: Q.tileRes, levels: 5, treeSpacing: Q.treeSpacing, treeLevels: Q.treeLevels });
const rivers = makeRivers(features.rivers);
// roads, lanes, quays, squares and a footpath to every door
const paths = makePaths([...features.roads.map(rd => ({ pts: rd.pts, width: 4.5, surface: "road" })), ...layout.paths], layout.squares);
const land = terrain.group;
rig.update(0, 0);
terrain.update(camera.position, { sync: true });
// the island-wide shallows for the sea, worked out in the background (waited for in screenshots)
const shoreReady = terrain.shoreMap().then(m => sea.setIslandShore(islandShoreTexture(m)));
if (params.get("shot") === "1") await shoreReady;
const distant = makeDistantIslands();
// everyone's day: the engine's people and the townsfolk (world/daily.js), drawn further down (scene/people.js)
const daily = buildDaily(layout, features, sandboxData && !sandboxData.error ? sandboxData.W : null, { townsfolk: Q.townsfolk, seed, trees: Q.treeSpacing, treeStep: 640 / Q.tileRes });
let following = null;                 // whoever the camera is keeping up with
function follow(agent, close = true) {
  following = agent;
  rig.chase = null;
  const p = people.whereIs(agent);
  if (close) rig.flyTo({ x: p.x, z: p.z, dist: Math.min(rig.goal.dist, 23), el: Math.max(rig.goal.el, 0.62) }, 1.6);
  let look = 0;
  rig.follow = () => {
    const q = people.whereIs(agent);
    if (q.hidden) return null;
    // if a building comes between, swing round (the shorter way) to the nearest side they can be seen from
    if (clock > look) {
      look = clock + 0.7;
      const g = rig.goal, head = { x: q.x, y: q.y + 1.5, z: q.z };
      const from = az => ({ x: q.x + g.dist * Math.cos(g.el) * Math.cos(az), y: q.y + g.dist * Math.sin(g.el) + 1.5, z: q.z + g.dist * Math.cos(g.el) * Math.sin(az) });
      const clear = az => { const c = from(az); return c.y > heightAt(c.x, c.z) + 2 && daily.ways.sees(c, head); };
      rig.turnTo = null;
      for (let k = 0; k <= 12 && g.dist < 90; k++) {
        const a = [g.az + k * 0.26, g.az - k * 0.26].find(clear);
        if (a != null) { if (k) rig.turnTo = a; break; }
        if (k === 12) g.el = Math.min(1.2, g.el + 0.2);         // hemmed in: look from higher up
      }
    }
    return q;
  };
}
// the sandbox: load the engine's world, and let its season colour the leaves and grass
let sandbox = null;
if (sandboxMode) {
  try {
    if (sandboxData.error) throw sandboxData.error;
    sandbox = makeSandbox(sandboxData, { onFly: v => rig.flyTo(v), onFollow: follow, daily });
    scene.add(sandbox.group);
    seasonize(terrain.material, sandbox.season);
    for (const m of new Set(Object.values(terrain.treeKinds).map(k => k.mat))) seasonize(m, sandbox.season);   // (the trees share one)
    document.querySelector(".title").innerHTML = `<a href="/">Arcadia</a> · Corva · <a href="/#chronicle">${sandbox.title}</a>`;
  } catch (e) {
    document.querySelector(".title").textContent = `Sandbox couldn't load: ${e.message}`;
  }
}
const shot = params.get("shot") === "1";
const people = makePeople(daily, { lights: Q.lights, still: shot });
sandbox?.setPeople(people);
const strongholds = makeStrongholds(seats), army = makeArmy({ shadows: Q.shadows, near: { low: 20, medium: 55 }[qualityName] || 100, solids: daily.ways.solids });
const gallery = makeGallery(daily.boards);                                 // the dream paintings, on the mole
const dreams = makeDreams({ W: sandbox ? sandboxData.W : null, daily, mole: layout.mole });   // the lights over sleepers, and going into a dream
// the mole's deck stands above the sea bed under it: the camera looks at the deck
rig.raise = (x, z) => (layout.mole?.some(p => Math.hypot(p.x - x, p.z - z) < 3.6) ? 1.95 : null);
// a tap: someone's lantern, someone in the street (the camera goes along with them), else fly to the place
const flyTap = rig.tap.bind(rig), note = document.getElementById("note");
rig.tap = (x, y) => {
  if (war.on) return;
  if (dreams.on) { dreams.next(); return; }                               // in a dream: on to the next line
  const dreamer = !walk.on && dreams.pick(x, y, camera);
  if (dreamer) { walk.start(dreamer, false); walk.sleep(); return; }
  const picture = gallery.pick(x, y, camera);
  if (picture) { showPicture(picture); return; }
  const who = people.pick(x, y, camera);
  if (walk.on) { if (who && who !== walk.agent) walk.start(who, false); return; }      // walking with someone: tap another to go with them
  if (who?.person && sandbox) { sandbox.showPerson(who.person); follow(who); return; }
  if (who) { follow(who); return; }
  following = null;
  if (!sandbox?.tap(x, y, camera)) flyTap(x, y);
};
for (const m of Object.values(city.materials)) m.needsUpdate = true;
terrain.material.needsUpdate = true;
scene.add(sky.mesh, sea.mesh, land, distant, rivers.group, paths, city.group, makeTrees(layout, terrain.treeKinds), ships.group,
          smoke.points, people.group, gallery.group, dreams.group, strongholds.group, army.group, clouds.group, ...people.lights);

const sunLight = new THREE.DirectionalLight(0xffffff, 2);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
scene.add(sunLight, sunLight.target, hemi);
sunLight.target.position.set(-50, 20, -10);
if (Q.shadows) {
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(Q.shadowSize, Q.shadowSize);
  Object.assign(sunLight.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 10, far: 900 });
  sunLight.shadow.bias = -0.0008;
  sunLight.shadow.normalBias = 0.6;
}

// --- per-frame updates --------------------------------------------------------------------------
function applyDay(state, time) {
  sky.uniforms.zenith.value.copy(state.zenith);
  sky.uniforms.horizon.value.copy(state.horizon);
  sky.uniforms.sunDir.value.copy(state.sun);
  sky.uniforms.sunColor.value.copy(state.sunColor);
  sky.uniforms.sunUp.value = state.sunUp;
  sky.uniforms.stars.value = state.stars;
  sky.uniforms.moonDir.value.copy(state.light);
  sky.uniforms.time.value = time;

  const s = sea.uniforms;
  s.time.value = time;
  s.sunDir.value.copy(state.sun); s.sunColor.value.copy(state.sunColor); s.sunUp.value = state.sunUp;
  s.zenith.value.copy(state.zenith); s.horizon.value.copy(state.horizon); s.ambient.value.copy(state.skyAmbient);
  s.fogColor.value.copy(state.fog); s.fogDensity.value = scene.fog.density;
  s.lightDir.value.copy(state.light); s.night.value = state.night;

  // (the sun light's position follows the camera's target: set in frame())
  sunLight.color.copy(state.sunColor);
  // a strong sun, and a fill from the sky of about a quarter of it: shadows are cool and clear, never
  // black (from the bay at golden hour much of the city is in shade, and has to read)
  sunLight.intensity = state.sunPower * (state.sunUp > 0.02 ? 1.75 : 1.3);
  hemi.color.copy(state.skyAmbient);
  hemi.groundColor.copy(state.groundAmbient);
  hemi.intensity = 2.7 - 0.9 * state.night;
  sandbox?.light({ sunLight, hemi });
  scene.fog.color.copy(state.fog);
  // the air thins as you climb: from high up the whole island should be visible, so the haze
  // fades with the camera's height (stage 1's view, ~60 m up, is unchanged)
  scene.fog.density = 0.0001 * airAbove();
}
// 1 near the ground, about a third by 1 km up, a tenth by 3 km
function airAbove() { return 1 / (1 + Math.max(0, camera.position.y - 150) / 350); }

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  camera.aspect = w / h;
  // tall phone screens: a wider lens, and aim at the city itself (there's no room for the whole bay)
  const portrait = w / h < 0.8;
  camera.fov = portrait ? 56 : 38;
  rig.setPortrait(portrait);
  camera.updateProjectionMatrix();
  painter.setSize(w, h);
}
addEventListener("resize", resize);
resize();

const hazeNear = new THREE.Color(), hazeFar = new THREE.Color(), skyEdge = new THREE.Color(), VIOLET = new THREE.Color("#7f8cbf");
// (time always runs, except in screenshots: a held clock would freeze everyone mid-step)
let raised = 0;
let dayT = fixedTime ?? START_TIME, live = !(shot && fixedTime !== null), clock = 0, lastNow = performance.now(), frames = 0;
if (shot) clock = 40;   // as if the scene had been running a while
function frame(now) {
  requestAnimationFrame(frame);                              // (asked for first, so that one bad moment can't stop the picture for good)
  // (never negative: the first frame's timestamp can be from before loading finished)
  const dt = Math.max(0, Math.min(0.1, (now - lastNow) / 1000));
  lastNow = now;
  clock += dt;
  if (live) {
    dayT += (dt * rate(dayT)) / DAY.seconds;
    if (dayT >= 1) { dayT -= 1; people.newDay(); }
  }
  walk.update(dt, dayT);
  war.update(dt, clock, camera, dayState(dayT));
  strongholds.update(clock);
  const state = dayState(dayT);
  dreams.tint(state);
  applyDay(state, clock);
  rig.update(dt, clock);
  dreams.update(dt, clock, state, camera);
  // walking with someone, the words take the bottom of the screen: slide the picture up so they stay in view
  const lift = (walk.on || war.on ? 1 : 0) - raised;
  if (Math.abs(lift) > 0.001 || raised > 0.001) { raised += lift * Math.min(1, dt * 4); camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.17 * raised, innerWidth, innerHeight); }
  else if (camera.view?.enabled) camera.clearViewOffset();
  gallery.update(camera, state, dt);
  sky.follow(camera);
  sea.follow(camera);
  terrain.update(camera.position);
  // the sun's shadows cover the area round what you're looking at, wider when far away
  const reach = THREE.MathUtils.clamp(rig.view.dist * 0.55, 170, 1400);
  sunLight.target.position.copy(rig.target);
  Object.assign(sunLight.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, far: 1800 + reach * 2 });
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.position.copy(rig.target).addScaledVector(state.light, 900 + reach);
  city.update(state);
  ships.update(clock);
  smoke.update(clock, state);
  breeze.value = clock;
  people.update(dayT, clock, state, camera, rig.target);
  sayWho();
  clouds.update(dt, state, camera);
  rivers.update(state, clock, scene.fog.density);
  labels.update(camera, rig.view.dist);
  sandbox?.update(camera, state, clock);
  if (backdrops) backdrops.update(state, rig.target);
  fpsCount(dt);
  // aerial perspective: near haze is the light in the air, far haze cools toward violet-blue
  // aerial perspective: warm light in the near air, cooling to blue-violet with distance (the
  // beige wash over everything came from too much of the warm near haze)
  // (at the very far end it meets the sky's own colour at the horizon, 0.74 x horizon: skysea.js)
  hazeNear.copy(state.fog).lerp(state.horizon, 0.35).lerp(VIOLET, 0.25).multiplyScalar(0.8);
  hazeFar.copy(state.horizon).multiplyScalar(0.76).lerp(VIOLET, 0.22 * state.sunUp);
  painter.render(scene, camera, { exposure: 1.2 + 0.9 * state.night, night: state.night, hazeNear, hazeFar, skyEdge: skyEdge.copy(state.horizon).multiplyScalar(0.75),
                                  hazeScale: (0.00028 + 0.00012 * (1 - Math.abs(state.sun.y))) * airAbove() });
  document.getElementById("clock").textContent = timeLabel(dayT);
  showHour();
  frames++;
  // ?shot=1: draw a few frames (so smoke and lanterns settle), then stop, for screenshots
  if (shot && frames >= 6) { window.__corvaDone = true; return; }
}
requestAnimationFrame(frame);

// walk a day with someone, waking to sleep (walk.js)
const walk = makeWalk({ rig, people, daily, dreams, W: sandbox ? sandboxData.W : null, setTime: t => { dayT = t; } });
sandbox?.onWalk(p => { const a = daily.agentOf.get(p.id); if (a) walk.start(a); });
document.getElementById("walkStart").addEventListener("click", () => walk.start(following || walk.someone()));
// (?walk=ID starts with one of the engine's people: links to a person's day)
if (params.has("walk")) { const a = daily.agentOf.get(Number(params.get("walk"))) || walk.someone(); setTimeout(() => walk.start(a), 50); }

// a war, fought again (war.js). (?war=ID starts one; ?war=1 opens the list)
const war = makeWar({ rig, army, strongholds, seats, setTime: t => { dayT = t; }, onStart: () => { walk.stop?.(); following = null; rig.follow = rig.chase = null; } });
document.getElementById("seeWar").addEventListener("click", () => war.open());
if (params.has("war")) setTimeout(() => (params.get("war").includes("-") ? war.start(params.get("war"), Number(params.get("battle")) || 0) : war.open()), 50);

// a painting, seen close: the picture and the dream it came from
const picture = document.getElementById("picture");
function showPicture(row) {
  const day = new Date(row.day + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  picture.querySelector("img").src = STORAGE + row.painting;
  picture.querySelector("h2").textContent = `Dreamt on ${day}`;
  picture.querySelector("p").textContent = row.remembered || row.raw || "";
  picture.showModal();
}
picture.addEventListener("click", e => { if (e.target === picture || e.target.closest("button")) picture.close(); });
document.getElementById("seeDreams").addEventListener("click", () => {
  const b = daily.boards[1];
  following = null; rig.follow = rig.chase = null;
  if (b) rig.flyTo({ x: b.x, z: b.z, dist: 7.5, az: Math.atan2(b.at.z - b.z, b.at.x - b.x) + 0.85, el: 0.1 }, 4);
});

// who the camera is following and what they are doing: a line above the bar
let said = "";
const hour = t => t > 0.9 || t < 0.2;        // when most of the island is asleep
function sayWho() {
  if (walk.on) following = null;
  if (following && !rig.follow) following = null;      // (dragging the view lets go of them)
  const p = following;
  if (war.on) { note.hidden = true; said = ""; return; }
  const text = !p && sandbox && !walk.on && hour(dayT) && rig.view.dist < 900 ? "Tap a light over a house to go into a dream" : p ? `${p.person ? p.person.name : p.kind[0].toUpperCase() + p.kind.slice(1)}: ${p.now.label}` : "";
  if (text !== said && note) { said = text; note.textContent = text; note.hidden = !text; }
}

// --- the little control bar ---------------------------------------------------------------------
// which part of the day it is, lit up on the bar
const hours = { dawn: [0.25, 0.36], noon: [0.36, 0.67], golden: [0.67, 0.8], night: [0.8, 1.25] };
function showHour() {
  for (const b of document.querySelectorAll("[data-time]")) {
    const [a, z] = hours[b.dataset.time], on = (dayT >= a && dayT < z) || (dayT + 1 >= a && dayT + 1 < z);
    if (b.getAttribute("aria-pressed") !== String(on)) b.setAttribute("aria-pressed", on);
  }
}
function timeLabel(t) {
  const m = Math.round(t * 24 * 60), hh = Math.floor(m / 60) % 24, mm = m % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
for (const btn of document.querySelectorAll("[data-time]")) {
  btn.addEventListener("click", () => {
    dayT = TIMES[btn.dataset.time];       // jump to that hour; the day goes on from there
  });
}
const qsel = document.getElementById("quality");
qsel.value = qualityName;
qsel.addEventListener("change", () => { safeSet("corva-quality", qsel.value); location.search = `?q=${qsel.value}`; });
// ?fps (or ?fps=1): an on-screen frame counter (frames per second, averaged over a second).
// It shows "measuring…" at once, so you can tell the counter is on before the first second is up.
const fpsEl = params.has("fps") && params.get("fps") !== "0"
  ? Object.assign(document.createElement("div"), { id: "fps", textContent: "measuring…" }) : null;
if (fpsEl) document.body.append(fpsEl);
// If the device can't keep up, draw fewer pixels: a step down after three slow seconds in a row, to
// no less than 0.55 of the screen's. (Not in screenshots, and not while the tab is just starting.)
let slow = 0;
function keepUp(fps) {
  if (shot || clock < 6 || document.hidden) return;
  slow = fps < 27 ? slow + 1 : 0;
  if (slow >= 3 && painter.scale > 0.56) { painter.setScale(Math.max(0.55, painter.scale * 0.82)); slow = 0; }
  else if (slow >= 5 && sunLight.castShadow) sunLight.castShadow = false;     // the last resort
}
let fpsFrames = 0, fpsTime = 0, fpsValue = 0;
function fpsCount(dt) {
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 1) { fpsValue = fpsFrames / fpsTime; keepUp(fpsValue); fpsFrames = 0; fpsTime = 0; if (fpsEl) fpsEl.textContent = `${fpsValue.toFixed(0)} fps · ${qualityName}`; }
}
// Place names: tap one to fly there
const labels = makeLabels([
  { name: "Corva", kind: "city", x: CITY.x, z: CITY.z, y: heightAt(CITY.x, CITY.z) + 30 },
  ...features.villages.map(v => ({ name: v.name, kind: "village", x: v.x, z: v.z, y: heightAt(v.x, v.z) })),
  { name: features.mountain.name, kind: "mountain", x: features.mountain.x, z: features.mountain.z,
    y: heightAt(features.mountain.x, features.mountain.z) },
], p => (p.kind === "city" ? rig.home() : rig.flyTo({ x: p.x, z: p.z, dist: p.kind === "mountain" ? 2600 : 520, el: 0.3 })));
// "Corva": fly home to the city
document.getElementById("home")?.addEventListener("click", () => { rig.follow = null; rig.home(); });
// a one-time hint on how to fly, gone after the first touch (or 9 s)
const hint = document.getElementById("hint");
if (hint && !shot) {
  const hide = () => hint.classList.add("gone");
  canvas.addEventListener("pointerdown", hide, { once: true });
  setTimeout(hide, 9000);
} else hint?.remove();
window.__corva = { war, army, seats, walk, gallery, dreams, showPicture, painter, people, daily, follow, sandbox, camera, layout, features, renderer, rig, terrain, fps: () => fpsValue, setTime: t => { dayT = t; } };   // for tests
