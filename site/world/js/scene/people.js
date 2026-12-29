// The living things on the island: puts everyone from world/daily.js where they are at this time of day, with
// their lamps at night; the herds, the donkeys, the gulls, the market stalls, and the boats that go out to fish.
//
//   update(...)     each frame
//   pick(x, y)      who is under a tap?
//   whereIs(agent)  where they are now, for the camera to follow

import * as THREE from "../../vendor/three.module.min.js";
import { mergeGeometries } from "../../vendor/addons/utils/BufferGeometryUtils.js";
import { rng } from "../world/layout.js";
import { heightAt, coastX } from "../world/terrain.js";
import { walkHeight, makeRoute, along } from "../world/ways.js";
import { whereAt, POSE, PROP } from "../world/daily.js";
import { makeBodies, makeBeasts, makeGulls } from "./figures.js";
import { boatKinds } from "./boats.js";
import { glowTexture } from "./life.js";

const DRAW = 1500;                       // people further from the camera than this are too small to see
const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return s - Math.floor(s); };

export function makePeople(daily, { lights = 0, still = false } = {}) {
  const group = new THREE.Group(), people = daily.people;
  const c = new THREE.Color(), rgb = hex => { c.set(hex); return [c.r, c.g, c.b]; };
  // a house's colour as cloth: the map's bright one, taken down to something a dyer could make
  const dyed = hex => { const [r, g, b] = rgb(hex), l = r * 0.3 + g * 0.55 + b * 0.15; return [r, g, b].map(v => (v * 0.62 + l * 0.38) * 0.72); };
  const MANTLES = ["#8c3b2c", "#d8cbb0", "#3f5a6e", "#6b6a45", "#b58a4a", "#7a5a48", "#e6dfcc", "#5a4650"];
  const sailors = fleet(daily.fleet = []);
  const dress = p => {
    if (p.tunic) return;
    // the named wear their house's colour as the mantle over pale cloth, so a house can be told at a glance
    p.tunic = p.person ? rgb(["#e4dac4", "#d9cbb0", "#cfc2a8"][p.id % 3]) : rgb(p.color);
    p.mantle = p.person ? dyed(p.color) : hash(p.id, 5) < 0.55 ? rgb(MANTLES[Math.floor(hash(p.id, 6) * MANTLES.length)]) : p.tunic.map(v => v * 0.92);
    p.hairRGB = rgb(p.hair || "#2a1d14");
    p.now = { x: p.home.x, y: 0, z: p.home.z, yaw: 0, pose: 0, phase: 0, prop: 0, hidden: true, label: "" };
  };
  for (const p of people) dress(p);
  const max = people.length + 240;           // (room for event crowds, added after this)
  const short = makeBodies(max, false), long = makeBodies(max, true);
  const FINE = 36, shortFine = makeBodies(FINE, false, true), longFine = makeBodies(FINE, true, true);      // the few close by, in detail
  group.add(short.mesh, long.mesh, shortFine.mesh, longFine.mesh);

  // planning everyone's day takes a moment: a few at a time, so the first seconds stay smooth
  let planned = 0;
  function prepare(ms) {
    const end = performance.now() + ms;
    while (waiting.length && planned >= people.length && performance.now() < end) daily.plan(waiting.pop());
    while (planned < people.length && (still || performance.now() < end)) { const p = people[planned++]; dress(p); daily.plan(p); }
  }

  // --- lamps ------------------------------------------------------------------------------------------
  const lampPos = new Float32Array(max * 3), lampOn = new Float32Array(max), lampGeo = new THREE.BufferGeometry();
  lampGeo.setAttribute("position", new THREE.BufferAttribute(lampPos, 3));
  lampGeo.setAttribute("bright", new THREE.BufferAttribute(lampOn, 1));
  const lampU = { map: { value: glowTexture(64, [[0, "rgba(255,244,214,1)"], [0.1, "rgba(255,190,100,0.8)"], [0.3, "rgba(255,140,50,0.2)"], [0.6, "rgba(255,130,45,0.05)"], [1, "rgba(255,120,40,0)"]]) }, night: { value: 0 } };
  const lamps = new THREE.Points(lampGeo, new THREE.ShaderMaterial({
    uniforms: lampU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`attribute float bright; varying float vB;
      void main() { vB = bright; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(1500.0 / -mv.z, 5.0, 90.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`uniform sampler2D map; uniform float night; varying float vB;
      void main() { vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(t.rgb * 1.5, t.a * night * vB); }`,
  }));
  lamps.frustumCulled = false;
  group.add(lamps);
  const pools = Array.from({ length: lights }, () => new THREE.PointLight("#ffb062", 0, 26, 1.6));   // real light, for the few nearest

  // --- beasts and birds ----------------------------------------------------------------------------------
  const flock = daily.herds.flatMap((h, hi) => Array.from({ length: h.n }, (_, i) => ({ h, i, a: hash(hi, i) * 6.283, d: 1 + 6 * Math.sqrt(hash(i, hi + 9)), s: 0.85 + hash(i, 3) * 0.35, lamb: hash(i, hi) < 0.2 })));
  const sheep = makeBeasts(Math.max(1, flock.length), "sheep"), donkeys = makeBeasts(Math.max(1, daily.donkeys.length), "donkey");
  const gulls = makeGulls(46);
  group.add(sheep.mesh, donkeys.mesh, gulls.mesh, makeStalls(daily.stalls), sailors.group);
  const birds = Array.from({ length: 46 }, (_, i) => {
    const far = i >= 30, z = far ? -330 + hash(i, 1) * 200 : -50 + hash(i, 1) * 110;
    return { x: coastX(z) + 10 + hash(i, 2) * 45, z, r: 9 + hash(i, 3) * 26, y: 9 + hash(i, 4) * (far ? 55 : 24), v: (6 + hash(i, 5) * 4) * (hash(i, 6) < 0.5 ? 1 : -1), p: hash(i, 7) * 100 };
  });
  // the wildness of the animals is only heights and sines: the ground under a flock is asked for a few sheep a frame
  let turn = 0;

  // Two people about to walk into each other each step to their own right; whoever is standing still is walked round.
  // Worked out afresh each frame from where everyone is, and gently, so nobody jumps.
  const solids = daily.ways.solids, squares_ = new Map();
  function giveWay(list) {
    squares_.clear();
    for (const p of list) {
      if (p.far > 110) continue;
      p.dx = p.dz = 0;
      const k = Math.floor(p.now.x / 2) * 100003 + Math.floor(p.now.z / 2), q = squares_.get(k);
      if (q) q.push(p); else squares_.set(k, [p]);
    }
    for (const p of list) {
      if (p.far > 110 || !p.now.walking) continue;
      const o = p.now, i = Math.floor(o.x / 2), j = Math.floor(o.z / 2), s = Math.sin(o.yaw), c = Math.cos(o.yaw);
      let step = 0;
      for (let u = i - 1; u <= i + 1; u++) for (let v = j - 1; v <= j + 1; v++) for (const q of squares_.get(u * 100003 + v) || []) {
        if (q === p) continue;
        const dx = q.now.x - o.x, dz = q.now.z - o.z, d = Math.hypot(dx, dz);
        if (d > 1.9) continue;
        // (going the same way: one to each side, whichever comes first in the list to the right)
        const along_ = q.now.walking ? s * Math.sin(q.now.yaw) + c * Math.cos(q.now.yaw) : -1, right = along_ > 0.3 ? (p.id < q.id ? 1 : -1) : q.now.walking ? 1 : -dx * c + dz * s > 0 ? -1 : 1;
        const side = Math.abs(dx * c - dz * s), f = 1 - d / 1.9;
        step += right * f * f * (3 - 2 * f) * Math.max(0, 1 - side / 0.9) * (q.now.walking ? 0.42 : 0.7);
      }
      step = Math.max(-0.75, Math.min(0.75, step));
      if (step) { p.dx = -c * step; p.dz = s * step; }
    }
    for (const p of list) if (p.far <= 110 && (p.dx || p.dz) && !solids.hit(p.now.x + p.dx, p.now.z + p.dz, 0.15, p.now.y)) { p.now.x += p.dx; p.now.z += p.dz; }
  }

  const out = {}, out_ = [], tail = {}, near = [];
  let t0 = 0, clock = 0;
  function update(t, time, state, camera, target) {
    t0 = t; clock = time;
    prepare(9);
    sailors.update(t, time, state);
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    let a = 0, b = 0, l = 0, fa = 0, fb = 0;
    near.length = out_.length = 0;
    for (let i = 0; i < planned; i++) {
      const p = people[i], o = whereAt(p, t, time, p.now);
      if (o.hidden) continue;
      p.far = Math.hypot(o.x - cx, o.y - cy, o.z - cz);
      if (p.far < DRAW) out_.push(p);
    }
    giveWay(out_);
    for (const p of out_) {
      const o = p.now, d = p.far;
      const fine = d < 26;
      if (p.robe) fine && fb < FINE ? longFine.set(fb++, o, p) : long.set(b++, o, p);
      else fine && fa < FINE ? shortFine.set(fa++, o, p) : short.set(a++, o, p);
      if (state.night > 0.02 && (p.lamp || (o.walking && hash(p.id, 21) < 0.7) || hash(p.id, 22) < 0.3)) {
        const s = Math.sin(o.yaw), k = Math.cos(o.yaw);
        lampPos[l * 3] = o.x + k * 0.3 + s * 0.15; lampPos[l * 3 + 1] = o.y + 0.85; lampPos[l * 3 + 2] = o.z - s * 0.3 + k * 0.15;
        lampOn[l] = 0.8 + 0.2 * Math.sin(time * 7 + p.id) * Math.sin(time * 3.1 + p.id * 2);
        if (lights) near.push({ l, d: Math.hypot(o.x - target.x, o.z - target.z) });
        l++;
      }
    }
    for (const boat of sailors.boats) for (const m of boat.crew) if (Math.hypot(m.now.x - cx, m.now.z - cz) < DRAW && a < max) short.set(a++, m.now, m);
    short.done(a); long.done(b); shortFine.done(fa); longFine.done(fb);
    lampGeo.setDrawRange(0, l);
    lampGeo.attributes.position.needsUpdate = lampGeo.attributes.bright.needsUpdate = true;
    lampU.night.value = state.night;
    lamps.visible = l > 0;
    near.sort((p, q) => p.d - q.d);
    pools.forEach((L, i) => {
      const n = near[i];
      // (dimmer and higher up when you stand beside it, or it burns out the person carrying it)
      const by = n ? Math.min(1, Math.max(0.16, Math.hypot(lampPos[n.l * 3] - camera.position.x, lampPos[n.l * 3 + 2] - camera.position.z) / 40)) : 1;
      L.intensity = n ? state.night * 45 * by * lampOn[n.l] : 0;
      if (n) L.position.set(lampPos[n.l * 3], lampPos[n.l * 3 + 1] + 0.7 + (1 - by) * 1.1, lampPos[n.l * 3 + 2]);
    });

    // sheep: the flock wanders a slow curve; each one ambles after its own place in it, head down most of the time
    let n = 0;
    for (const s of flock) {
      const h = s.h;
      if (Math.hypot(h.x - cx, h.z - cz) > 1100) continue;
      const place = q => {
        const w = q * 0.011 + h.seed, own = q * 0.05 + s.a * 7;
        return [h.x + Math.sin(w) * 9 + Math.cos(s.a + 0.25 * Math.sin(q * 0.02 + s.i)) * s.d + Math.sin(own) * 0.8, h.z + Math.cos(w * 0.8) * 8 + Math.sin(s.a + 0.25 * Math.sin(q * 0.02 + s.i)) * s.d + Math.cos(own * 0.9) * 0.8];
      };
      // they go in little starts: time for each sheep runs on, then waits
      const beat = 7 + s.s * 6, k = time / beat + s.a, f = k - Math.floor(k), q = (Math.floor(k) + Math.min(1, f / 0.35)) * beat, moving = f < 0.35;
      let [x, z] = place(q), [x1, z1] = place(q + 0.6);
      if (Math.hypot(x - cx, z - cz) < 260 && solids.hit(x, z, 0.35)) { const c = solids.clear(x, z, 0.35, 3); if (c) { x = c.x; z = c.z; } }
      if (s.y == null || (turn + s.i) % 12 === 0) s.y = heightAt(x, z);
      sheep.set(n++, x, s.y, z, Math.atan2(x1 - x, z1 - z), s.lamb ? 0.55 : s.s, moving ? time * 7 + s.a : 0, moving ? 0.15 : 0.75 + 0.2 * Math.sin(time * 2 + s.a * 5), 0.72 + 0.34 * hash(s.i, 8));
    }
    turn++;
    sheep.done(n);
    n = 0;
    for (const id of daily.donkeys) {                       // a donkey walks two and a half metres behind its owner
      const p = people[id];
      if (!p?.day || id >= planned || p.now.hidden || Math.hypot(p.now.x - cx, p.now.z - cz) > DRAW) continue;
      if (p.now.walking) { along(p.now.route, Math.max(0, p.now.at - 2.4), tail); p.beast = { x: tail.x, y: tail.y, z: tail.z, yaw: tail.yaw }; }
      if (!p.beast) { const q = solids.clear(p.now.x - Math.sin(p.now.yaw) * 2, p.now.z - Math.cos(p.now.yaw) * 2, 0.5, 3); if (q) p.beast = { x: q.x, y: p.now.y, z: q.z, yaw: p.now.yaw }; }
      const B = p.beast ||= { x: p.now.x - Math.sin(p.now.yaw) * 2, y: p.now.y, z: p.now.z - Math.cos(p.now.yaw) * 2, yaw: p.now.yaw };
      donkeys.set(n++, B.x, B.y, B.z, B.yaw, 1.15, p.now.walking ? p.now.phase * 1.2 : 0, p.now.walking ? 0.05 : 0.7 + 0.2 * Math.sin(time));
    }
    donkeys.done(n);
    // gulls: circling, flapping a while and gliding a while; at night they are down on the rocks
    gulls.mesh.visible = state.night < 0.6;
    if (gulls.mesh.visible) birds.forEach((g, i) => {
      const w = (time * g.v) / g.r + g.p, r = g.r * (1 + 0.25 * Math.sin(time * 0.13 + g.p)), glide = 0.5 + 0.5 * Math.sin(time * 0.45 + g.p * 3), go = Math.sign(g.v);
      gulls.set(i, g.x + Math.cos(w) * r, g.y + 2.5 * Math.sin(time * 0.31 + g.p), g.z + Math.sin(w) * r * 0.8, Math.atan2(-Math.sin(w) * go, Math.cos(w) * 0.8 * go), 0.45 * go,
                0.18 + (glide > 0.45 ? 0.62 * Math.sin(time * 9 + g.p * 7) : 0.05 * Math.sin(time * 2)));
    });
    gulls.done();
  }

  // a new day (time has run past midnight): the engine's people choose again what to do with it. They are planned a
  // few at a time like everyone else; until then the end of yesterday (at home, asleep) still holds
  let waiting = [];
  function newDay() { daily.newDay(daily.day + 1); waiting = daily.named.slice(); }

  // the nearest person on screen within a finger's width of a tap (not from too far off to see them)
  const v = new THREE.Vector3();
  function pick(x, y, camera, reach = 24) {
    let best = null;
    for (let i = 0; i < planned; i++) {
      const p = people[i], o = p.now;
      if (o.hidden) continue;
      v.set(o.x, o.y + 0.9 * p.tall, o.z);
      const d = camera.position.distanceTo(v);
      if (d > 420) continue;
      v.project(camera);
      if (v.z > 1) continue;
      const s = Math.hypot(((v.x + 1) / 2) * innerWidth - x, ((1 - v.y) / 2) * innerHeight - y);
      if (s < reach && (!best || s < best.s)) best = { s, p };
    }
    return best?.p || null;
  }
  return { group, lights: pools, newDay, update, pick, people, boats: sailors.boats, prepare,
           whereIs: p => whereAt(p, t0, clock, p.now), get ready() { return planned >= people.length; } };
}

// --- market stalls --------------------------------------------------------------------------------------
// Four posts, a counter heaped with goods, and a striped awning.
function makeStalls(stalls) {
  const group = new THREE.Group();
  if (!stalls.length) return group;
  const col = (g, f) => {
    g = g.toNonIndexed();
    const p = g.attributes.position, a = new Float32Array(p.count * 3), c = new THREE.Color();
    for (let i = 0; i < p.count; i += 3) { c.set(typeof f === "string" ? f : f((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3)); for (let k = 0; k < 3; k++) a.set([c.r, c.g, c.b], (i + k) * 3); }
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    g.deleteAttribute("uv");
    return g;
  };
  const CLOTH = ["#b8452f", "#3f6f86", "#c8963e", "#6f7f3f", "#8a4a5e"], GOODS = [["#d9822b", "#c8452f"], ["#5f7a2e", "#8a9a3a"], ["#b5653c", "#9a5230"], ["#c9b68a", "#e0d2a8"]];
  const kind = {};
  for (const s of stalls) (kind[s.tint + "/" + s.goods] ||= []).push(s);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), m = new THREE.Matrix4();
  for (const [k, list] of Object.entries(kind)) {
    const [tint, goods] = k.split("/").map(Number), parts = [];
    for (const x of [-1.25, 1.25]) for (const z of [-0.7, 0.75]) parts.push(col(new THREE.CylinderGeometry(0.045, 0.055, 3.6, 5).translate(x, 0.5 + (z < 0 ? 0.2 : 0), z), "#6b4d33"));
    parts.push(col(new THREE.BoxGeometry(2.5, 0.09, 0.95).translate(0, 0.86, 0.3), "#8a6a48"), col(new THREE.BoxGeometry(2.4, 1.6, 0.06).translate(0, 0.05, 0.7), "#a08058"));
    for (let i = 0; i < 6; i++) {
      const x = -1 + i * 0.4, [a, b] = GOODS[goods];
      if (goods === 2) parts.push(col(new THREE.LatheGeometry([[0.02, 0], [0.09, 0.02], [0.14, 0.18], [0.06, 0.33], [0.08, 0.38]].map(p => new THREE.Vector2(...p)), 7).translate(x, 0.9, 0.25 + (i % 2) * 0.2), i % 2 ? a : b));
      else parts.push(col(new THREE.SphereGeometry(0.2, 7, 4, 0, 6.283, 0, 1.571).scale(1, 0.8, 1.1).translate(x, 0.9, 0.3), i % 2 ? a : b));
    }
    const awning = new THREE.PlaneGeometry(3.0, 2.3, 12, 4).rotateX(-Math.PI / 2), p = awning.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, 2.42 - p.getZ(i) * 0.2 - 0.14 * Math.cos((p.getZ(i) / 2.3) * Math.PI) - (Math.abs(p.getZ(i)) > 1.1 && p.getZ(i) > 0 ? 0.16 : 0));
    parts.push(col(awning.translate(0, 0, 0.2), x => (Math.floor((x + 1.5) / 0.5) % 2 ? CLOTH[tint] : "#eadfc6")));
    const g = mergeGeometries(parts);
    g.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((s, i) => mesh.setMatrixAt(i, m.makeRotationY(s.yaw).setPosition(s.x, s.y, s.z)));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

// --- boats under way ----------------------------------------------------------------------------------------
// Fishing boats leave the shelter of the mole at first light, fish off the coast and come home through the
// afternoon; two go out at dusk with a lamp and fish by night; and two merchantmen a day pass or put in. Like the
// people, each boat's place depends only on the time of day.
function fleet() {
  const group = new THREE.Group(), kinds = boatKinds(), r = rng(808), boats = [], o = {};
  const body = new THREE.MeshLambertMaterial({ vertexColors: true }), cloth = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const foam = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { light: { value: 1 } }, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    vertexShader: "varying vec2 vP; void main() { vP = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // the wake: two pale lines spreading astern, fading
    fragmentShader: `uniform float light; varying vec2 vP;
      void main() { float back = 1.0 - vP.y, x = abs(vP.x - 0.5) * 2.0, line = smoothstep(0.16, 0.0, abs(x - 0.12 - back * 0.75));
        float churn = smoothstep(0.3, 0.0, x) * pow(1.0 - back, 3.0);
        gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * light, (line * 0.5 * (1.0 - back) + churn * 0.6) * smoothstep(0.0, 0.04, vP.y)); }`,
  });
  const lampMat = new THREE.SpriteMaterial({ map: glowTexture(64, [[0, "rgba(255,240,205,1)"], [0.15, "rgba(255,180,90,.8)"], [1, "rgba(255,120,40,0)"]]), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
  // round the end of the mole, whose tip is about 52 m off the shore at z = 36
  const gateX = coastX(58) + 66;
  function add(kind, scale, pts, legs, lamp = false) {
    const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1])), false, "centripetal").getSpacedPoints(120);
    const route = makeRoute(curve.map(p => ({ x: p.x, z: p.z, y: 0.15 })));
    const g = new THREE.Group(), K = kinds[kind], hull = new THREE.Mesh(K.body, body);
    g.add(hull);
    const sail = K.sail ? new THREE.Mesh(K.sail, cloth) : null;
    if (sail) { sail.position.set(...K.sailAt); g.add(sail); }
    g.traverse(q => { q.castShadow = true; });
    const wake = new THREE.Mesh(new THREE.PlaneGeometry(K.length * 1.3, K.length * 4).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, -K.length * 1.7), foam);
    const inner = new THREE.Group();
    inner.scale.setScalar(scale);
    inner.add(g, wake);
    const glow = lamp ? new THREE.Sprite(lampMat) : null;
    if (glow) { glow.scale.setScalar(5); glow.position.set(0, 2.6, 2.5); g.add(glow); }
    group.add(inner);
    const rgb = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
    const crew = kind === "fishing" ? [0.9, -1.7].map((z, i) => ({ z, tall: 1.0, seed: r(), tunic: rgb(i ? "#c9b28a" : "#8c5a44"), mantle: rgb("#d8cdb4"), hairRGB: rgb("#241811"), now: { x: 0, y: 0, z: 0, yaw: 0, pose: 0, phase: 0, prop: 0 } })) : [];
    boats.push({ kind, inner, g, sail, wake, route, legs, crew, scale, phase: r() * 9 });
  }
  // legs: [[time, share of the way], ...]: between two times the boat goes evenly from one to the other
  for (let i = 0; i < 8; i++) {
    const z0 = 14 + (i % 4) * 9, berth = [coastX(z0) + 14 + (i % 2) * 11, z0], z = -330 + r() * 560, out_ = 150 + r() * 420;
    const night = i >= 6, spot = night ? [coastX(-20) + 170 + i * 26, -150 + (i - 6) * 210] : [Math.min(coastX(z), 160) + out_, z];
    const go = 0.245 + r() * 0.05, back = 0.6 + r() * 0.16, span = 0.1;
    add("fishing", 0.8, [berth, [gateX - 12, 14], [gateX + 25, -4 + r() * 20], spot, [spot[0] + 30, spot[1] + 26]],
        night ? [[0, 0.93], [0.2, 1], [0.29, 0], [0.8, 0], [0.88, 0.9], [1, 0.93]] : [[0, 0], [go, 0], [go + span, 0.93], [back - 0.02, 1], [back + span, 0], [1, 0]], night);
  }
  add("merchant", 0.62, [[2300, 900], [900, 420], [gateX + 90, 40], [gateX + 45, -70]], [[0, 0], [0.32, 0], [0.62, 1], [0.8, 1], [0.801, 0], [1, 0]]);
  add("merchant", 0.62, [[260, -1700], [420, -700], [380, -100], [700, 700], [1500, 2300]], [[0, 0], [0.42, 0], [0.92, 1], [0.921, 0], [1, 0]]);
  add("galley", 0.6, [[1500, -1500], [520, -420], [330, 60], [620, 900]], [[0, 0], [0.6, 0], [0.84, 1], [0.841, 0], [1, 0]]);
  return {
    group, boats,
    update(t, time, state) {
      t = ((t % 1) + 1) % 1;
      lampMat.opacity = state.night;
      foam.uniforms.light.value = 0.25 + 0.75 * state.sunUp;
      for (const b of boats) {
        let i = 0;
        while (i < b.legs.length - 2 && t >= b.legs[i + 1][0]) i++;
        const [ta, sa] = b.legs[i], [tb, sb] = b.legs[i + 1], f = Math.min(1, Math.max(0, (t - ta) / (tb - ta))), moving = Math.abs(sb - sa) > 0.2, home = sb < sa;
        const e = moving ? f * f * (3 - 2 * f) * 0.35 + f * 0.65 : f;
        along(b.route, (sa + (sb - sa) * e) * b.route.length, o);
        if (b.kind !== "fishing") b.inner.visible = moving || (sa === 1 && sb === 1);
        // (at sea the turn for home is a slow swing round, not a flip)
        const want = o.yaw + (home ? Math.PI : 0), turnBy = b.yaw == null ? 0 : Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw));
        b.yaw = b.yaw == null || Math.abs((b.t ?? t) - t) > 0.01 ? want : b.yaw + turnBy * 0.02;
        b.t = t;
        b.inner.position.set(o.x, 0.1 + Math.sin(time * 1.1 + b.phase) * 0.1, o.z);
        b.inner.rotation.y = b.yaw;
        b.g.rotation.z = Math.sin(time * 0.9 + b.phase) * 0.06; b.g.rotation.x = Math.sin(time * 0.7 + b.phase * 2) * 0.035;
        b.wake.visible = moving && f > 0.02 && f < 0.98;
        if (b.sail) b.sail.visible = moving;
        const s = Math.sin(b.yaw), k = Math.cos(b.yaw);
        for (const m of b.crew) {
          const z = m.z * b.scale;
          Object.assign(m.now, { x: o.x + s * z, z: o.z + k * z, y: b.inner.position.y + 0.12, yaw: b.yaw + (moving ? 0 : m.z > 0 ? 1.5 : -1.4), pose: moving ? (m.z > 0 ? POSE.hold : POSE.sit) : POSE.work, phase: time * 1.7 + m.seed * 20, prop: PROP.none });
        }
      }
    },
  };
}
