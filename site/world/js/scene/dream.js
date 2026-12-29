// Dreams. At night a pale light stands over every house where one of the engine's people is dreaming; go into one
// and the island is gone: a still sea under the dream's own sky, and the things the dream speaks of (a ship, a stair,
// a crown, a door) stand on the water with their reflections, each coming forward as its line is told.
//
// The words are the dream as the Codex shows it (sandbox_dreams). The shapes are found by looking for words in it;
// nothing is added to the dream, and nothing here is written back.

import * as THREE from "../../vendor/three.module.min.js";
import { glowTexture } from "./life.js";

// --- the things dreams are made of: simple solids, about 4 m across ------------------------------------------
const M = (geo, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
};
function join(list) {
  const pos = [], nor = [];
  for (const g of list) { g.computeVertexNormals(); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const box = () => new THREE.BoxGeometry(1, 1, 1), ball = (d = 2) => new THREE.IcosahedronGeometry(1, d), rod = (a = 1, b = 1, n = 14) => new THREE.CylinderGeometry(a, b, 1, n), cone = (n = 14) => new THREE.ConeGeometry(1, 1, n);
const ring = (r, t, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 10, 48, arc), lathe = pts => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), 20);
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i, i / n)).flat();
const column = (x, z, h = 3) => [M(rod(0.2, 0.25), x, h / 2 - 1.2, z, 1, h, 1), M(box(), x, h - 1.1, z, 0.62, 0.2, 0.62), M(box(), x, -1.25, z, 0.66, 0.16, 0.66)];
const figure = (x = 0, z = 0, k = 1) => [M(lathe([[0.62, 0], [0.5, 1.1], [0.34, 2.1], [0.46, 2.75], [0.4, 3.1], [0.14, 3.3], [0.001, 3.32]]), x, -2 * k, z, k), M(ball(3), x, 1.56 * k, z, 0.23 * k, 0.29 * k, 0.25 * k), M(ball(), x, 1.62 * k, z - 0.16 * k, 0.15 * k)];
const SHAPES = {
  ship: () => [M(lathe([[0.001, -1], [0.45, -0.75], [0.62, 0], [0.45, 0.75], [0.001, 1]]), 0, -1.1, 0, 1, 2.5, 1.1, 0, 0, Math.PI / 2), M(rod(0.07, 0.09), 0, 0.6, 0, 1, 3.6, 1), M(rod(0.05, 0.05), 0, 2, 0, 1, 3, 1, Math.PI / 2), M(new THREE.CylinderGeometry(1.5, 1.5, 2.1, 12, 1, true, -0.95, 1.9), -1.15, 0.9, 0)],
  house: () => [M(box(), 0, -0.6, 0, 2.6, 2, 2.2), ...[1, -1].flatMap(q => [M(box(), 0.45 * q, -0.95, 1.1 * q, 0.1, 1.3, 0.12), M(box(), -0.25 * q, -0.95, 1.1 * q, 0.1, 1.3, 0.12), M(box(), 0.1 * q, -0.28, 1.1 * q, 0.85, 0.12, 0.14), M(box(), 1.3 * q, -0.3, 0, 0.12, 0.09, 0.8), M(box(), 1.3 * q, -0.85, 0, 0.12, 0.09, 0.8), M(box(), 1.3 * q, -0.57, 0, 0.1, 0.6, 0.08), M(box(), 1.3 * q, -0.57, 0.38, 0.12, 0.6, 0.08), M(box(), 1.3 * q, -0.57, -0.38, 0.12, 0.6, 0.08)]), M(new THREE.CylinderGeometry(0.02, 1, 1, 4, 1), 0, 0.95, 0, 2.1, 1.1, 1.9, 0, Math.PI / 4)],
  temple: () => [...many(4, i => [...column(-1.8 + i * 1.2, 1), ...column(-1.8 + i * 1.2, -1)]), M(box(), 0, -1.5, 0, 5, 0.35, 3.1), M(box(), 0, 2.15, 0, 4.8, 0.35, 2.9), M(new THREE.CylinderGeometry(0.01, 1, 1, 4, 1), 0, 2.8, 0, 3.3, 0.95, 2, 0, Math.PI / 4)],
  wave: () => many(5, i => M(ring(1.5 + i * 0.62, 0.09 - i * 0.008, Math.PI * 1.25), 0, i * 0.12 - 0.6, -i * 0.5, 1, 0.62, 1, -0.5, 0, -0.35)),
  mountain: () => [M(cone(7), 0, 0, 0, 2.3, 3.8, 2.1), M(cone(6), 1.9, -0.8, 0.5, 1.4, 2.2, 1.4), M(cone(6), -1.8, -0.6, -0.3, 1.5, 2.6, 1.5)],
  sun: () => [M(ball(3), 0, 0, 0, 1.15), ...many(12, (i, f) => M(cone(4), Math.sin(f * 6.283) * 1.95, Math.cos(f * 6.283) * 1.95, 0, 0.14, i % 2 ? 0.7 : 1.1, 0.14, 0, 0, -f * 6.283))],
  moon: () => { const s = new THREE.Shape(); s.absarc(0, 0, 1.9, 0.75, Math.PI * 2 - 0.75, false); s.absarc(1.05, 0, 1.36, Math.PI * 2 - 1.27, 1.27, true); return [M(new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelSize: 0.12, bevelThickness: 0.12, curveSegments: 40 }), 0, 0, -0.15)]; },
  star: () => many(9, i => M(new THREE.OctahedronGeometry(1), Math.sin(i * 2.4) * 0.72 * Math.sqrt(i) , Math.cos(i * 2.4) * 0.72 * Math.sqrt(i), Math.sin(i * 5) * 0.8, 0.16, i ? 0.34 : 0.95, 0.16)),
  door: () => [M(box(), -1.05, 0, 0, 0.4, 4, 0.5), M(box(), 1.05, 0, 0, 0.4, 4, 0.5), M(box(), 0, 2.15, 0, 3, 0.42, 0.62), M(box(), 0, -2.05, 0, 3, 0.2, 1), M(box(), 0.62, 0, 0.72, 0.09, 3.8, 1.62, 0, -0.5, 0)],
  stairs: () => many(13, i => M(box(), Math.sin(i * 0.42) * 1.5, -2.2 + i * 0.36, Math.cos(i * 0.42) * 1.5, 1.5, 0.14, 0.6, 0, i * 0.42 + Math.PI / 2, 0)),
  tree: () => [M(rod(0.13, 0.26), 0, -1, 0, 1, 2.3, 1, 0, 0, 0.08), ...many(7, i => M(ball(1), Math.sin(i * 2.4) * 0.95, 0.9 + (i % 3) * 0.42, Math.cos(i * 2.4) * 0.85, 0.75 - (i % 2) * 0.14))],
  flower: () => [M(ball(1), 0, 0.6, 0.12, 0.36), ...many(8, (i, f) => M(ball(1), Math.sin(f * 6.283) * 0.95, 0.6 + Math.cos(f * 6.283) * 0.95, 0, 0.32, 0.66, 0.12, 0, 0, -f * 6.283)), M(rod(0.05, 0.07), 0, -1.4, -0.05, 1, 3, 1)],
  fire: () => many(6, i => M(lathe([[0.001, -0.5], [0.42, -0.25], [0.4, 0.1], [0.16, 0.6], [0.001, 1.2]]), Math.sin(i * 2.1) * 0.55 * (i ? 1 : 0), -0.6 + (i ? 0 : 0.5), Math.cos(i * 2.1) * 0.55 * (i ? 1 : 0), i ? 0.9 : 1.3, i ? 1.2 + (i % 3) * 0.3 : 2.1, i ? 0.9 : 1.3)),
  sword: () => [M(new THREE.CylinderGeometry(0.26, 0.26, 1, 4, 1), 0, 0.5, 0, 1, 3.2, 0.3), M(cone(4), 0, 2.4, 0, 0.26, 0.65, 0.08), M(box(), 0, -1.15, 0, 1.4, 0.16, 0.26), M(rod(0.1, 0.1), 0, -1.6, 0, 1, 0.8, 1), M(ball(1), 0, -2.05, 0, 0.18)],
  crown: () => [M(new THREE.CylinderGeometry(1.35, 1.25, 0.6, 28, 1, true)), M(ring(1.3, 0.09), 0, -0.3, 0, 1, 1, 1, Math.PI / 2), ...many(9, (i, f) => [M(cone(4), Math.sin(f * 6.283) * 1.36, 0.75, Math.cos(f * 6.283) * 1.36, 0.28, 1, 0.12, 0, f * 6.283, 0), M(ball(1), Math.sin(f * 6.283) * 1.38, 1.32, Math.cos(f * 6.283) * 1.38, 0.12)])],
  ring: () => [M(ring(1.5, 0.17)), M(new THREE.OctahedronGeometry(1), 0, 1.8, 0, 0.36)],
  bird: () => many(5, i => { const x = (i - 2) * 1.05, y = -Math.abs(i - 2) * 0.55 + (i % 2) * 0.2, z = -Math.abs(i - 2) * 0.5; return [M(ball(1), x, y, z, 0.1, 0.1, 0.36), M(box(), x - 0.36, y + 0.13, z, 0.75, 0.03, 0.24, 0, 0.2, -0.38), M(box(), x + 0.36, y + 0.13, z, 0.75, 0.03, 0.24, 0, -0.2, 0.38)]; }),
  person: () => figure(),
  people: () => [...figure(0, 0.3, 1), ...figure(-1.2, -0.2, 0.92), ...figure(1.2, -0.1, 0.95), ...figure(-0.6, -0.9, 0.98), ...figure(0.7, -1, 0.9)],
  child: () => [...figure(-0.45, 0, 1), ...figure(0.65, 0.2, 0.58)],
  eye: () => [M(ball(3), 0, 0, 0.1, 0.72), M(ring(1.9, 0.09, Math.PI * 0.62), 0, -1.1, 0, 1, 1, 1, 0, 0, Math.PI * 0.19), M(ring(1.9, 0.09, Math.PI * 0.62), 0, 1.1, 0, 1, 1, 1, 0, 0, Math.PI * 1.19)],
  book: () => [M(box(), -0.95, 0, 0, 1.9, 2.4, 0.14, 0, 0.32, 0), M(box(), 0.95, 0, 0, 1.9, 2.4, 0.14, 0, -0.32, 0)],
  serpent: () => many(34, (i, f) => M(ball(1), Math.sin(f * 11) * (1.2 - f * 0.5), -1.8 + f * 3.8, Math.cos(f * 11) * (1.2 - f * 0.5), 0.12 + 0.17 * Math.sin(Math.min(1, f * 1.6 + 0.1) * 2.3))),
};
// which words call up which; the first match in a line wins its place, and each thing appears once
const WORDS = [
  ["ship", /\b(ships?|boats?|sails?|sailed|sailors?|vessels?|oars?|galleys?|fleet)\b/i], ["stairs", /\b(stairs?|stairway|steps|staircase|ladder)\b/i],
  ["crown", /\b(kings?|queens?|crowns?|princes?|princess|throne|royal)\b/i], ["sword", /\b(swords?|warriors?|battle|war|spears?|armou?r|soldiers?|fight\w*)\b/i],
  ["serpent", /\b(serpents?|snakes?|dragons?)\b/i], ["fire", /\b(fires?|flames?|burn\w*|torch\w*|lamps?)\b/i], ["door", /\b(doors?|gates?|rooms?|keys?|windows?|threshold)\b/i],
  ["temple", /\b(temples?|palace|columns?|altars?|gods?|goddess|priests?|citadel|castle|city)\b/i], ["mountain", /\b(mountains?|cliffs?|hills?|islands?|rocks?|valley)\b/i],
  ["moon", /\b(moon|night|dark\w*)\b/i], ["sun", /\b(sun|sunlight|morning|dawn|day|light)\b/i], ["star", /\b(stars?|sky|heavens?|clouds?)\b/i],
  ["bird", /\b(birds?|wings?|fl(y|ying|ew)|eagles?|doves?|gulls?)\b/i], ["flower", /\b(flowers?|garden|roses?|bloom\w*)\b/i], ["tree", /\b(trees?|forest|olives?|woods?|groves?|fields?)\b/i],
  ["ring", /\b(rings?|gold(en)?|jewels?|treasure|silver)\b/i], ["book", /\b(books?|letters?|read|writ\w+|school)\b/i], ["eye", /\b(eyes?|mirrors?|saw|looked|watch\w*)\b/i],
  ["wave", /\b(sea|waves?|water|rivers?|lake|harbou?r|tide|shore|rain|storm|swim\w*)\b/i], ["house", /\b(house|home|bed|village)\b/i],
  ["child", /\b(child|children|sons?|daughters?|mother|father|baby|boy|girl)\b/i], ["people", /\b(people|crowd|men|women|friends|they)\b/i], ["person", /\b(man|woman|lady|stranger|he|she|i)\b/i],
];
// the light of a dream: chosen by what it is mostly about, else by its number
const LIGHTS = {
  sea: { top: "#02141d", low: "#1f6c70", rim: "#a5fff0", body: "#0d4f58" }, gold: { top: "#120a06", low: "#a8602a", rim: "#ffe0a0", body: "#7a4212" },
  rose: { top: "#12080c", low: "#8a4038", rim: "#ffd9c4", body: "#6a2620" }, pale: { top: "#0c1420", low: "#7f97a6", rim: "#ffffff", body: "#49657a" },
};
const lightOf = text => { const n = re => (text.match(re) || []).length; const k = [["sea", n(/\b(sea|water|ship|harbou?r|river|tide|wave)\w*/gi)], ["gold", n(/\b(gold|sun|fire|king|queen|palace|day)\w*/gi)], ["rose", n(/\b(blood|love|flower|mother|child|bed|heart|battle|sword)\w*/gi)], ["pale", n(/\b(night|moon|star|cloud|snow|ghost|dead|wind)\w*/gi)]].sort((a, b) => b[1] - a[1])[0]; return LIGHTS[k[1] ? k[0] : "sea"]; };

// a dream in up to `most` spoken lines of a readable length
function tell(text, most = 7) {
  const out = [];
  for (const s of String(text).replace(/\s+/g, " ").match(/[^.!?;]+[.!?;]*["”’)]*/g) || []) {
    let rest = s.trim();
    while (rest.length > 165) { let k = Math.max(rest.lastIndexOf(", ", 150), rest.slice(0, 150).search(/ (and|but|while|when|because) (?!.* (and|but|while|when|because) )/)); if (k < 45) k = rest.lastIndexOf(" ", 145); out.push(rest.slice(0, k + 1).trim()); rest = rest.slice(k + 1).trim(); }
    if (rest.length < 25 && out.length && out[out.length - 1].length < 110) out[out.length - 1] += " " + rest;
    else if (rest) out.push(rest);
    if (out.length > most) break;
  }
  if (out.length > most) { out.length = most; out[most - 1] = out[most - 1].replace(/[,;.]$/, "") + "…"; }
  return out;
}

export function makeDreams({ W, daily, mole }) {
  const group = new THREE.Group(), glow = glowTexture(128, [[0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,.35)"], [1, "rgba(255,255,255,0)"]]);

  // --- the lights over sleeping houses ---
  const sleepers = (daily.named || []).filter(a => W && W.dreamsOf(a.person.id).length), wisps = new THREE.Group();
  const taken = new Map();
  for (const a of sleepers) {
    const k = Math.round(a.home.x) + "," + Math.round(a.home.z), n = taken.get(k) || 0;
    taken.set(k, n + 1);
    const q = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: "#4f9fd0", blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false }));
    q.userData = { a, n, seed: (a.person.id * 1.618) % 6.28 };
    wisps.add(q);
  }
  group.add(wisps);

  // --- the dream itself ---
  const stage = new THREE.Group(), geo = {}, end = mole ? mole[mole.length - 1] : { x: 60, z: 36 };
  const HERE = new THREE.Vector3(end.x + 420, 60, end.z + 40);             // high over the open sea, looking away from the island
  stage.position.copy(HERE);
  stage.visible = false;
  group.add(stage);
  const shape = k => (geo[k] ||= join(SHAPES[k]()));
  const matter = light => new THREE.ShaderMaterial({
    uniforms: { rim: { value: new THREE.Color(light.rim) }, body: { value: new THREE.Color(light.body) }, lit: { value: 0 }, show: { value: 0 }, time: { value: 0 } },
    vertexShader: `uniform float time, show; varying vec3 vN, vV, vP; varying float vUp;
      void main() { vP = position; vec3 p = position * (0.4 + 0.6 * show); p.x += sin(p.y * 1.1 + time * 0.7) * 0.06; p.z += cos(p.y * 0.9 + time * 0.6) * 0.06;
        vec4 w = modelMatrix * vec4(p, 1.0); vUp = abs(w.y - ${HERE.y.toFixed(1)});
        vec4 q = viewMatrix * w; vN = mat3(modelMatrix) * normal; vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * q; }`,
    // dark solids with light along their edges, brighter towards the water; they gather out of sparks and go back to them
    fragmentShader: `uniform vec3 rim, body; uniform float lit, show, time; varying vec3 vN, vV, vP; varying float vUp;
      float h(vec3 p) { return fract(sin(dot(floor(p), vec3(12.99, 78.23, 37.72))) * 43758.55); }
      void main() { if (h(vP * 11.0) > show * 1.05) discard;
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0), v = normalize(vV);
        float f = pow(1.0 - max(dot(n, v), 0.0), 2.6), key = max(dot(n, normalize(vec3(0.35, 0.5, -0.8))), 0.0), side = max(dot(n, normalize(vec3(-0.5, 0.1, 0.85))), 0.0);
        vec3 c = body * (0.10 + 0.34 * side) + rim * (0.42 * key + 0.5 * f) * (0.45 + 0.55 * lit) + body * 0.5 * exp(-vUp * 0.5);
        gl_FragColor = vec4(c, 1.0); }`,
    side: THREE.DoubleSide });
  // the still water: the reflections are the same things upside down, seen through it
  const water = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.ShaderMaterial({ transparent: true, depthWrite: true,
    uniforms: { time: { value: 0 }, near: { value: new THREE.Color() }, far: { value: new THREE.Color() }, k: { value: 0 } },
    vertexShader: "varying vec3 w; void main() { vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
    fragmentShader: `uniform float time, k; uniform vec3 near, far; varying vec3 w;
      void main() { float d = distance(w, cameraPosition), g = clamp(1.0 - abs(cameraPosition.y - w.y) / d, 0.0, 1.0);
        float r = sin(w.x * 1.3 + sin(w.z * 0.35 + time * 0.3) * 2.0 + time * 0.8) * sin(w.z * 0.55 - time * 0.35 + sin(w.x * 0.21) * 2.0);
        vec3 c = mix(near, far, pow(g, 7.0)) * (1.0 + 0.22 * r * smoothstep(160.0, 8.0, d));
        gl_FragColor = vec4(c, mix(0.66 + 0.14 * r, 1.0, smoothstep(40.0, 130.0, d)) * k); }` }));
  water.rotation.x = -Math.PI / 2; water.renderOrder = 5; water.visible = false; water.frustumCulled = false;
  water.position.copy(HERE);
  // and under it nothing at all, so the real sea doesn't show through
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshBasicMaterial({ color: 0, fog: false }));
  floor.rotation.x = -Math.PI / 2; floor.visible = false; floor.position.set(HERE.x, HERE.y - 26, HERE.z);
  group.add(water, floor);
  const tint = { top: new THREE.Color(), low: new THREE.Color() };
  let run = null, k = 0;                                                     // the dream being told; how deep in we are (0 to 1)
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

  function clearStage() {
    for (const o of [...stage.children]) { stage.remove(o); o.traverse?.(m => { m.material?.map !== glow && m.material?.map?.dispose?.(); m.material?.dispose?.(); }); }
  }
  // begin: { text, painting } ; onLine(text | null, i, of) as each is told, onEnd() when it is over
  function enter(d, { onLine, onEnd }) {
    clearStage();
    const lines = tell(d.text), light = lightOf(d.text), used = new Set(), things = [];
    lines.forEach((line, i) => {
      const found = WORDS.map(([s, re]) => ({ s, at: line.search(re) })).filter(q => q.at >= 0 && !used.has(q.s)).slice(0, 2).sort((a, b) => a.at - b.at);
      found.forEach(({ s }, j) => { used.add(s); things.push({ s, line: i, j, of: found.length }); });
    });
    if (!things.length) things.push({ s: "star", line: 0, j: 0, of: 1 });
    things.forEach((t, n) => {
      const mat = matter(light), g = shape(t.s), m = new THREE.Mesh(g, mat), under = new THREE.Mesh(g, mat), o = new THREE.Group(), halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: light.low, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false }));
      g.boundingBox || g.computeBoundingBox();
      halo.scale.setScalar(15); halo.position.set(3, 3, 0);
      o.add(m, under, halo);
      // two loose rows going away over the water, left and right by turns
      t.rest = new THREE.Vector3(16 + n * 6, 0, (n % 2 ? 1 : -1) * (7 + n * 2.6));
      t.floats = ["sun", "moon", "star", "bird", "eye", "crown", "ring", "book"].includes(t.s) ? 1.6 : ["ship", "wave"].includes(t.s) ? -0.35 : 0;
      t.foot = -g.boundingBox.min.y; t.under = under;
      t.o = o; t.m = m; t.mat = mat; t.halo = halo; t.turn = (n % 2 ? 1 : -1) * 0.12; t.size = ["temple", "people", "wave", "mountain"].includes(t.s) ? 1.0 : 1.12;
      stage.add(o);
    });
    // drifting sparks
    const N = 420, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = -12 + Math.random() * 70; pos[i * 3 + 1] = 0.3 + Math.random() ** 2 * 26; pos[i * 3 + 2] = (Math.random() - 0.5) * 60; }
    const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ map: glow, color: light.rim, size: 0.34, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8, fog: false }));
    stage.add(dust);
    // what Arcadia painted of it, if it did, comes last: a great canvas standing on the bay
    let canvas = null;
    if (d.painting) new THREE.TextureLoader().setCrossOrigin("anonymous").load(d.painting, tex => {
      if (run?.d !== d) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace;
      const h = 15, w = h * (tex.image.width / tex.image.height);
      canvas = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, fog: false, toneMapped: false }));
      canvas.position.set(24, h / 2 + 0.4, 0); canvas.rotation.y = -Math.PI / 2;
      const under = new THREE.Mesh(canvas.geometry, canvas.material); under.scale.y = -1; under.position.y = -h - 0.8; canvas.add(under);
      stage.add(canvas); run.canvas = canvas;
    });
    tint.top.set(light.top); tint.low.set(light.low);
    water.material.uniforms.near.value.set(light.top).multiplyScalar(0.8); water.material.uniforms.far.value.set(light.low).multiplyScalar(0.62);
    run = { d, lines, things, dust, canvas, t: -1.6, line: -1, onLine, onEnd, over: false, from: null, starts: [] };
    let at = 0;
    run.starts = lines.map(l => { const s = at; at += 2.6 + l.split(" ").length * 0.33; return s; });
    run.length = at + (d.painting ? 8 : 2.5);
    run.told = at;
    stage.visible = water.visible = floor.visible = true;
  }
  function leave() { if (run) run.over = true; }
  function next() { if (run && !run.over) { const i = run.starts.findIndex(s => s > run.t); run.t = i < 0 ? run.length : run.starts[i]; } }

  const target = new THREE.Vector3(), v = new THREE.Vector3();
  return {
    group, enter, leave, next, tell,
    get on() { return !!run; },
    // turn the evening into the dream's own sky (called before the day is applied to the scene)
    tint(state) {
      if (k <= 0) return;
      const e = ease(k);
      state.zenith.lerp(tint.top, e * 0.95); state.horizon.lerp(tint.low, e * 0.85); state.fog.lerp(tint.low, e * 0.7);
      state.stars += (1 - state.stars) * e;
    },
    update(dt, time, state, camera) {
      // the lights over the houses: only by night, only for those asleep
      const night = Math.max(0, state.night * 1.5 - 0.5) * (1 - k);
      wisps.visible = night > 0.01;
      if (wisps.visible) for (const q of wisps.children) {
        const { a, n, seed } = q.userData, h = a.home, asleep = a.now?.hidden;
        const rise = (time * 0.05 + seed) % 1;
        q.position.set(h.x + Math.sin(time * 0.3 + seed) * 0.6 + (n % 3 - 1) * 1.4, (a.now?.y || 0) + 6.5 + n * 0.5 + rise * 2.5, h.z + Math.cos(time * 0.27 + seed) * 0.6 + (n % 2) * 1.2);
        const d = q.position.distanceTo(camera.position);
        q.scale.setScalar(1.2 + Math.min(6, d * 0.008));
        q.material.opacity += ((asleep ? night * (0.35 + 0.65 * Math.sin(rise * Math.PI)) : 0) - q.material.opacity) * Math.min(1, dt * 3);
      }
      if (!run) return;
      k = Math.max(0, Math.min(1, k + (run.over ? -dt : dt) / 1.5));
      if (run.over && k === 0) { run = null; stage.visible = water.visible = floor.visible = false; clearStage(); return; }
      run.t += dt;
      const now = run.starts.findLastIndex(s => run.t >= s);
      if (now !== run.line && run.t < run.told) { run.line = now; run.onLine?.(run.lines[now], now, run.lines.length); }
      if (run.t >= run.told && run.line !== -2) { run.line = -2; run.onLine?.(null, run.lines.length, run.lines.length); }
      if (run.t >= run.length && !run.ended) { run.ended = true; run.onEnd?.(); }
      for (const t of run.things) {
        const age = run.t - run.starts[t.line] - t.j * 1.3, lit = t.line === run.line ? ease(age / 1.2) : 0, end = run.canvas && run.line === -2;
        t.mat.uniforms.show.value += ((age > 0 && !end ? 1 : 0) - t.mat.uniforms.show.value) * Math.min(1, dt * 1.6);
        t.mat.uniforms.lit.value += (lit - t.mat.uniforms.lit.value) * Math.min(1, dt * 2.5);
        t.mat.uniforms.time.value = time;
        const near = t.mat.uniforms.lit.value;
        // the thing being spoken of comes forward to the middle; the rest wait further off on the water
        v.set(5, 0, t.of > 1 ? (t.j ? 1 : -1) * 3.4 : 0);
        t.o.position.copy(t.rest).lerp(v, ease(near) * 0.94);
        const up = t.floats > 0 ? t.floats + Math.sin(time * 0.6 + t.line) * 0.25 : t.floats, big = t.size * (1.15 + 0.2 * near);
        t.m.scale.setScalar(big); t.under.scale.set(big, -big, big);
        t.m.position.y = t.foot * big + up; t.under.position.y = -t.m.position.y;
        t.m.rotation.y = t.under.rotation.y = -Math.PI / 2 + 0.35 + Math.sin(time * 0.21 + t.line) * 0.35;
        t.halo.material.opacity = t.mat.uniforms.show.value * (0.12 + 0.2 * near);
        t.o.visible = t.mat.uniforms.show.value > 0.02;
      }
      if (run.canvas) run.canvas.material.opacity += ((run.line === -2 ? 1 : 0) - run.canvas.material.opacity) * Math.min(1, dt * 1.2);
      run.dust.rotation.y = Math.sin(time * 0.05) * 0.08;
      water.material.uniforms.time.value = time; water.material.uniforms.k.value = 1;
      // the viewer stands just over the water, swaying a little (further back on a narrow screen)
      const back = 11 * Math.max(1, 1.45 / camera.aspect);
      camera.position.set(HERE.x - back, HERE.y + 2.3 + Math.sin(time * 0.23) * 0.25, HERE.z + Math.sin(time * 0.17) * 1.3);
      camera.lookAt(target.set(HERE.x + 5, HERE.y + 2.5, HERE.z));
      camera.near = 0.5; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    },
    // whose dream-light is under a tap?
    pick(x, y, camera) {
      if (!wisps.visible) return null;
      let best = null, bd = 26;
      for (const q of wisps.children) {
        if (q.material.opacity < 0.12) continue;
        v.copy(q.position).project(camera);
        if (v.z > 1) continue;
        const d = Math.hypot((v.x + 1) / 2 * innerWidth - x, (1 - v.y) / 2 * innerHeight - y);
        if (d < bd) { bd = d; best = q.userData.a; }
      }
      return best;
    },
  };
}
