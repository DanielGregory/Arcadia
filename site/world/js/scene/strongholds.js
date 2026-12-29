// Builds the strongholds: walls, towers, gatehouses, halls, yards and banners. world/strongholds.js has where each one
// stands and how its house builds; the houses inside the walls and in the town below them are the city's own kinds.
//
//   gate(house_id, how)   "open", "shut" or "broken" (war.js)

import * as THREE from "../../vendor/three.module.min.js";
import { mergeGeometries } from "../../vendor/addons/utils/BufferGeometryUtils.js";
import { heightAt } from "../world/terrain.js";
import { WALL, WALK } from "../world/strongholds.js";
import { stoneMaterial } from "./surfaces.js";

const PI = Math.PI;
// the wall's own shape, cut across: a splayed foot, a string course, a walkway, and a breastwork on the outer side
const PROFILE = [[2.9, -4], [2.35, 0], [1.72, 1.7], [1.45, 5.35], [1.75, 5.5], [1.75, 5.85], [1.5, 5.95], [1.5, 7.15], [1.62, 7.2], [1.62, 7.38], [0.95, 7.38], [0.95, WALK], [-1.35, WALK], [-1.45, 5.9], [-1.45, 0], [-1.6, -4]];

function wallGeometry(list) {
  const pos = [], idx = [], col = [], c = new THREE.Color(), n = 96, m = PROFILE.length;
  for (const s of list) {
    c.set(s.style.stone);
    const f = s.frame, base = pos.length / 3, gap = 0.083;
    for (let i = 0; i <= n; i++) {
      const a = PI + gap + (i / n) * (PI * 2 - gap * 2), x = Math.sin(a), y = Math.cos(a);
      const out = f.to(x * (WALL + 2), y * (WALL + 2), {}), low = Math.min(0, heightAt(out.x, out.z) - s.y);
      PROFILE.forEach(([r, h]) => { const q = f.to(x * (WALL + r), y * (WALL + r), {}); pos.push(q.x, s.y + h + (h <= 0 ? low : 0), q.z); col.push(c.r, c.g, c.b); });
    }
    for (let i = 0; i < n; i++) for (let j = 0; j + 1 < m; j++) { const a = base + i * m + j, b = a + m; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g = g.toNonIndexed(); g.computeVertexNormals();
  return g;
}

// Masonry: courses of uneven height, stones of uneven length, worn arrises, darker and mossier at the foot, streaked
// where the rain runs down. Worked out from where each point is on the island, so it never stretches.
function masonry(vertexColors = false) {
  const mat = stoneMaterial("#ffffff", { vertexColors, side: THREE.DoubleSide }), was = mat.onBeforeCompile;
  mat.name = "masonry";
  mat.onBeforeCompile = sh => {
    was(sh);
    const F = sh.fragmentShader, a = F.indexOf("vec2 size ="), b = F.indexOf("lean = triLean", a);
    sh.fragmentShader = F.slice(0, a) + `
          float near = smoothstep(190.0, 45.0, far), big = floor(q.y / 2.1), v = fract(q.y / 2.1);
          // three courses to every 2.1 m, never the same three
          float c1 = 0.27 + 0.12 * h2(vec2(big, 1.0)), c2 = c1 + 0.27 + 0.13 * h2(vec2(big, 2.0));
          float row = big * 3.0 + step(c1, v) + step(c2, v), lo = v < c1 ? 0.0 : v < c2 ? c1 : c2, hi = v < c1 ? c1 : v < c2 ? c2 : 1.0;
          float long_ = 0.75 + 0.75 * h2(vec2(row, 5.0)), u = q.x / long_ + h2(vec2(row, 3.0)) * 7.0, cellx = floor(u), cut = 0.2 * (h2(vec2(cellx, row)) - 0.5), cut2 = 0.2 * (h2(vec2(cellx + 1.0, row)) - 0.5);
          float fu = u - cellx; if (fu < cut) { cellx -= 1.0; } else if (fu > 1.0 + cut2) { cellx += 1.0; }
          float ex = min(abs(fu - cut), abs(1.0 + cut2 - fu)) * long_, ey = min(v - lo, hi - v) * 2.1;
          float wob = (n2.a - 0.5) * 0.03, joint = 1.0 - smoothstep(0.004, 0.032, min(ex, ey) + wob), edge = 1.0 - smoothstep(0.0, 0.11, min(ex, ey) + wob);
          float tone = h2(vec2(cellx, row)), warm = h2(vec2(cellx + 9.0, row));
          diffuseColor.rgb *= 0.74 + 0.36 * n1.r + 0.2 * n2.r;
          diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.80, 0.79, 0.80), vec3(1.13, 1.07, 0.95), tone) * (0.94 + 0.12 * warm), near);
          diffuseColor.rgb *= 1.0 - (0.42 * joint + 0.12 * edge) * near;
          float streak = smoothstep(0.52, 0.8, tri(vec3(vWp.x, vWp.y * 0.09, vWp.z) / 3.4, W).r) * step(A.y, 0.6);
          diffuseColor.rgb *= 1.0 - 0.24 * streak;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.14, 0.07), 0.45 * smoothstep(0.5, 0.75, n1.g) * (0.35 + 0.65 * step(0.7, A.y)));
          ` + F.slice(b).replace("* 0.25 * near", "* 0.6 * near");
  };
  mat.customProgramCacheKey = () => "masonry" + vertexColors;
  return mat;
}

export function makeStrongholds(list) {
  const group = new THREE.Group();
  if (!list.length) return { group, gate() {}, update() {} };
  const stone = [], wood = [], tiles = [], dark = [], bronze = [], gates = new Map(), banners = [], c = new THREE.Color();
  for (const s of list) {
    const f = s.frame, S = { ...s.style, tiles: "#" + new THREE.Color(s.style.tiles).lerp(new THREE.Color("#6b5a48"), 0.4).multiplyScalar(0.62).getHexString() }, base = new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw), new THREE.Vector3(1, 1, 1));
    // a piece put at (x across, y up, z inward) on the stronghold's own ground, turned by `turn`, in one of the materials
    const put = (into, g, x, y, z, turn = 0, color = "#ffffff") => {
      g = g.index ? g.toNonIndexed() : g;
      g.rotateY(turn).translate(x, y, z).applyMatrix4(base);
      for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
      c.set(color); const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(a, 3)); into.push(g);
    };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), fl = (x, y, z, size = 1.6) => { const p = new THREE.Vector3(x, y, z).applyMatrix4(base); banners.push({ x: p.x, y: p.y, z: p.z, size, color: s.color }); };
    const prism = (r0, r1, h, n) => new THREE.CylinderGeometry(r1, r0, h, n, 1).rotateY(n === 4 ? PI / 4 : 0).translate(0, h / 2, 0), SQ = Math.SQRT2;
    // the teeth along the wall, with sloping caps
    for (let k = 0; k < 150; k++) {
      const a = PI + 0.12 + (k / 149) * (PI * 2 - 0.24), x = Math.sin(a) * (WALL + 1.27), z = Math.cos(a) * (WALL + 1.27);
      put(stone, box(1.25, 0.95, 0.62), x, 7.36, z, a, S.stone);
      put(stone, new THREE.CylinderGeometry(0.02, 0.62, 0.34, 4, 1).rotateY(PI / 4).scale(1.5, 1, 0.78).translate(0, 0.17, 0), x, 8.31, z, a, S.stone);
    }
    // towers
    const tower = (a, r, w, h, roofed, round) => {
      const x = Math.sin(a) * r, z = Math.cos(a) * r, n = round ? 20 : 4, q = round ? w / 2 : (w / 2) * SQ;
      const ring = (lo, hi, k0, k1) => put(stone, prism(q * k0, q * k1, hi - lo, n), x, lo, z, a, S.stone);
      ring(-4.5, 0.6, 1.24, 1.16); ring(0.6, 2.2, 1.16, 1.0); ring(2.2, h * 0.62, 1.0, 0.97); ring(h * 0.62, h * 0.62 + 0.35, 1.05, 1.05); ring(h * 0.62 + 0.35, h - 0.9, 0.97, 0.95); ring(h - 0.9, h, 0.97, 1.16);
      for (const y of [h * 0.36, h * 0.74]) for (const t of [0, PI / 2, -PI / 2]) put(dark, box(0.26, 1.25, 0.2), x + Math.sin(a + t) * (w / 2) * 0.96, y, z + Math.cos(a + t) * (w / 2) * 0.96, a + t);      // arrow slits
      if (roofed) {
        for (let i = 0; i < (round ? 8 : 4); i++) { const e = a + (i / (round ? 8 : 4)) * PI * 2 + PI / 4, d = round ? w / 2 : (w / 2) * SQ * 0.98; put(stone, box(0.55, 1.7, 0.55), x + Math.sin(e) * d, h, z + Math.cos(e) * d, e, S.stone); }
        put(stone, prism(q * 1.12, q * 1.12, 0.55, n), x, h, z, a, S.stone);
        put(wood, prism(q * 1.3, q * 1.3, 0.16, n), x, h + 1.7, z, a, "#4d3520");
        put(tiles, new THREE.CylinderGeometry(q * 0.62, q * 1.42, w * 0.3, n, 1).rotateY(round ? 0 : PI / 4).translate(0, w * 0.15, 0), x, h + 1.82, z, a, S.tiles);          // the roof: a low skirt, then steep to a point
        put(tiles, new THREE.CylinderGeometry(0.02, q * 0.63, w * 0.55, n, 1).rotateY(round ? 0 : PI / 4).translate(0, w * 0.275, 0), x, h + 1.82 + w * 0.3, z, a, S.tiles);
        fl(x, h + 1.6 + w * 0.84, z, 1.1);
      } else {
        put(stone, prism(q * 1.16, q * 1.16, 0.7, n), x, h, z, a, S.stone);
        const m = round ? 12 : 16; for (let i = 0; i < m; i++) {
          const e = (i / m) * PI * 2 + (round ? 0 : PI / 16), k = round ? (w / 2) * 1.08 : ((w / 2) * 1.07) / Math.max(Math.abs(Math.cos(e)), Math.abs(Math.sin(e)));
          put(stone, box(0.95, 1.05, 0.55), x + Math.sin(a + e) * k, h + 0.7, z + Math.cos(a + e) * k, a + (round ? e : Math.round(e / (PI / 2)) * (PI / 2)), S.stone);
        }
        fl(x, h + 0.7, z, 1.9);
      }
    };
    const round = S.tower === "round";
    for (let k = 0; k < 6; k++) tower(PI + ((k + 0.5) / 6) * PI * 2, WALL + 0.4, 7.4, (11.2 + (k % 2) * 1.1) * S.tall, S.roofed, round);
    // the gatehouse: two strong towers with an arched way between them, a gallery over it, and doors
    for (const t of [-1, 1]) tower(PI + t * 0.128, WALL + 1.6, 7.6, 13.4 * S.tall, S.roofed, round);
    // (the archway is part of the outline, not a hole in it: a hole that touches the edge gets filled in)
    const face = new THREE.Shape();
    face.moveTo(-4.4, -1); face.lineTo(-2.75, -1); face.lineTo(-2.75, 3.3); face.absarc(0, 3.3, 2.75, PI, 0, true); face.lineTo(2.75, -1); face.lineTo(4.4, -1); face.lineTo(4.4, 11); face.lineTo(-4.4, 11); face.closePath();
    put(stone, new THREE.ExtrudeGeometry(face, { depth: 4.6, bevelEnabled: false, curveSegments: 14 }), 0, 0, -WALL - 3, 0, S.stone);
    for (let i = 0; i < 13; i++) { const e = PI * (i / 12); put(stone, box(0.62, 0.78, 0.35), Math.cos(e) * 3.12, 3.3 + Math.sin(e) * 3.12 - 0.35, -WALL - 3.12, 0, "#e3d6b8"); }        // the arch stones, paler
    for (let i = -2; i <= 2; i++) put(stone, box(1.05, 1.1, 0.6), i * 1.85, 11, -WALL - 2.7, 0, S.stone);
    put(stone, box(8.8, 0.35, 0.35), 0, 7.4, -WALL - 3.1, 0, "#e3d6b8");
    put(bronze, new THREE.CylinderGeometry(1.15, 1.15, 0.14, 26).rotateX(PI / 2), 0, 9.2, -WALL - 3.1);                                      // a bronze shield over the gate, on the house's colour
    put(tiles, new THREE.CylinderGeometry(0.9, 0.9, 0.18, 26).rotateX(PI / 2), 0, 9.2, -WALL - 3.12, 0, s.color);
    const leaves = [-1, 1].map(t => {
      const leaf = new THREE.Group(), planks = [], iron = [];
      for (let i = 0; i < 6; i++) planks.push(new THREE.BoxGeometry(0.44, 5.9 - 0.1 * i * i * 0.4, 0.18).translate(-t * (0.24 + i * 0.455), (5.9 - 0.1 * i * i * 0.4) / 2, (i % 2) * 0.03));
      for (const y of [0.8, 2.6, 4.4]) iron.push(new THREE.BoxGeometry(2.6, 0.2, 0.28).translate(-t * 1.36, y, 0));
      leaf.add(new THREE.Mesh(mergeGeometries(planks), new THREE.MeshLambertMaterial({ color: "#5d3f25" })), new THREE.Mesh(mergeGeometries(iron), new THREE.MeshLambertMaterial({ color: "#35302c" })));
      const h = new THREE.Vector3(t * 2.74, 0, -WALL - 0.6).applyMatrix4(base);
      leaf.position.copy(h); leaf.rotation.y = f.yaw; leaf.traverse(m => { m.castShadow = true; });
      group.add(leaf);
      return { leaf, t };
    });
    gates.set(s.house_id, { leaves, yaw: f.yaw, y: s.y, w: null });
    // stairs up to the walkway, on both sides of the gate
    for (const t of [-1, 1]) for (let i = 0; i < 14; i++) { const a = PI + t * (0.27 + i * 0.0115); put(stone, box(0.75, 0.45 * (i + 1), 2.1), Math.sin(a) * (WALL - 2.5), 0, Math.cos(a) * (WALL - 2.5), a, S.stone); }
    // the yard: swept earth with a paved round, a well, carts and stacks
    put(stone, new THREE.CylinderGeometry(9.5, 9.5, 0.12, 40), 0, 0.12, 6, 0, "#8f7d60");
    put(stone, new THREE.CylinderGeometry(1.25, 1.35, 0.95, 16, 1, true).translate(0, 0.5, 0), 17, 0, 10, 0, S.stone); put(stone, new THREE.TorusGeometry(1.28, 0.16, 6, 18).rotateX(PI / 2), 17, 1.0, 10, 0, "#e3d6b8"); put(dark, new THREE.CylinderGeometry(1.1, 1.1, 0.05, 16), 17, 0.7, 10);
    for (const x of [-1, 1]) put(wood, box(0.14, 2.6, 0.14), 17 + x * 1.2, 0, 10, 0, "#5b3f26"); put(tiles, new THREE.CylinderGeometry(0.02, 1.95, 0.9, 4).rotateY(PI / 4), 17, 3.0, 10, 0, S.tiles);
    for (let i = 0; i < 9; i++) put(wood, i % 3 ? new THREE.CylinderGeometry(0.42, 0.36, 1.05, 10).translate(0, 0.52, 0) : box(1.1, 0.9, 0.9), -19 - (i % 3) * 1.1, 0, 9 + Math.floor(i / 3) * 1.15, i, i % 3 ? "#7a5632" : "#8b6a42");
    // the hall
    const gable = (w, h, d, y, z, over = 0.8) => { const g = new THREE.Shape([[-w / 2 - over, 0], [w / 2 + over, 0], [0, h]].map(p => new THREE.Vector2(...p))); put(tiles, new THREE.ExtrudeGeometry(g, { depth: d + over * 2, bevelEnabled: false }).translate(0, 0, -(d / 2 + over)), 0, y, z, 0, S.tiles); };
    const column = (x, z, h, r) => { put(stone, new THREE.CylinderGeometry(r * 0.82, r, h, 14, 1).translate(0, h / 2, 0), x, 1.35, z, 0, "#e6dcc4"); put(stone, box(r * 2.7, 0.3, r * 2.7), x, 1.35 + h, z, 0, "#e6dcc4"); put(stone, box(r * 2.7, 0.22, r * 2.7), x, 1.25, z, 0, "#e6dcc4"); };
    const steps = (w, d, z) => { for (let i = 0; i < 4; i++) put(stone, box(w + (3 - i) * 0.9, 0.34, d + (3 - i) * 0.9), 0, i * 0.33, z, 0, "#d8ccb0"); };
    if (S.hall === "temple") {
      steps(17, 23, 38);
      for (let i = 0; i < 6; i++) for (const z of [27.6, 48.4]) column(-7.4 + i * 2.96, z, 7.2, 0.58);
      for (let i = 1; i < 8; i++) for (const x of [-7.4, 7.4]) column(x, 27.6 + i * 2.6, 7.2, 0.58);
      put(stone, box(10.6, 7.2, 15), 0, 1.35, 38.6, 0, S.stone); put(dark, box(2.7, 5, 0.2), 0, 1.35, 31.05);
      put(stone, box(16.8, 1.25, 22.6), 0, 8.85, 38, 0, "#e6dcc4"); put(tiles, box(17, 0.28, 22.8), 0, 9.35, 38, 0, s.color); gable(16.2, 3.7, 22, 10.1, 38, 0.7);
      const ped = new THREE.Shape([[-7.4, 0], [7.4, 0], [0, 3.05]].map(p => new THREE.Vector2(...p))); put(stone, new THREE.ShapeGeometry(ped).rotateY(PI), 0, 10.22, 26.28, 0, "#efe6d0"); put(bronze, new THREE.CylinderGeometry(0.85, 0.85, 0.14, 22).rotateX(PI / 2), 0, 11.3, 26.2);
    } else if (S.hall === "keep") {
      const K = 16, H = 17.5 * S.tall;
      put(stone, prism((K / 2) * SQ * 1.2, (K / 2) * SQ * 1.02, 3, 4), 0, -0.4, 37, 0, S.stone); put(stone, prism((K / 2) * SQ, (K / 2) * SQ * 0.95, H - 2, 4), 0, 2, 37, 0, S.stone);
      for (const y of [H * 0.38, H * 0.68]) put(stone, box(K * 1.02, 0.38, K * 1.02), 0, y, 37, 0, "#e3d6b8");
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { put(stone, prism(2.3, 2.1, H + 3.2, round ? 16 : 4), x * K * 0.49, -0.5, 37 + z * K * 0.49, 0, S.stone); put(tiles, new THREE.CylinderGeometry(0.02, 2.9, 3.6, round ? 16 : 4, 1).rotateY(PI / 4).translate(0, 1.8, 0), x * K * 0.49, H + 2.7, 37 + z * K * 0.49, 0, S.tiles); }
      put(stone, box(K + 0.7, 1.0, K + 0.7), 0, H, 37, 0, S.stone);
      for (let i = 0; i < 5; i++) for (const t of [0, 1, 2, 3]) { const u = (i - 2) * 2.6, w = K / 2 + 0.1, [x, z] = [[u, -w], [w, u], [u, w], [-w, u]][t]; put(stone, box(1.1, 1.1, 0.6), x, H + 1, 37 + z, (t % 2) * (PI / 2), S.stone); }
      for (const [y, w, h] of [[H * 0.48, 0.95, 2.1], [H * 0.76, 0.95, 2.1]]) for (let t = 0; t < 4; t++) for (const u of [-3.6, 0, 3.6]) {              // windows on every side, each with a sill and a lintel
        const at = (d, up, g, into, c) => { const a = t * PI / 2, o = K / 2 + d; put(into, g, u * Math.cos(a) - o * Math.sin(a), up, 37 - u * Math.sin(a) - o * Math.cos(a), a, c); };
        at(-0.06, y, box(w, h, 0.25), dark); at(0, y - 0.24, box(w + 0.5, 0.24, 0.5), stone, "#e3d6b8"); at(0, y + h, box(w + 0.5, 0.24, 0.5), stone, "#e3d6b8");
      }
      put(dark, box(2.6, 4.2, 0.3), 0, 0.4, 37 - K / 2 - 0.55); steps(6, 3, 37 - K / 2 - 1.6);
      put(tiles, new THREE.PlaneGeometry(2.4, 7.5, 1, 1).rotateY(PI), 0, H * 0.56, 37 - K / 2 - 0.42, 0, s.color);                             // the house's banner down the front
      fl(0, H + 1, 37, 3);
    } else {
      steps(25, 12.5, 38); put(stone, box(23, 6.4, 10), 0, 1.3, 38.6, 0, S.stone);
      const g = new THREE.Shape([[-6.6, 0], [6.6, 0], [0, 4.6]].map(p => new THREE.Vector2(...p))); put(tiles, new THREE.ExtrudeGeometry(g, { depth: 25, bevelEnabled: false }).translate(0, 0, -12.5).rotateY(PI / 2), 0, 7.6, 38.2, 0, S.tiles);
      for (let i = 0; i < 8; i++) { const x = -10.5 + i * 3; put(wood, new THREE.CylinderGeometry(0.24, 0.28, 5.4, 9).translate(0, 2.7, 0), x, 1.35, 32.2, 0, "#6d4a2c"); put(wood, box(0.75, 0.3, 0.75), x, 6.7, 32.2, 0, "#6d4a2c"); }
      put(wood, box(24, 0.42, 0.55), 0, 7.0, 32.2, 0, "#5b3f26"); put(dark, box(2.8, 4.6, 0.3), 0, 1.35, 33.55);
      for (const x of [-8.4, -5, 5, 8.4]) { put(dark, box(1.1, 1.6, 0.25), x, 3.4, 33.6); put(wood, box(1.5, 0.18, 0.4), x, 3.22, 33.5, 0, "#6d4a2c"); }
      for (const x of [-3.4, 3.4]) put(tiles, new THREE.PlaneGeometry(1.5, 4.4).rotateY(PI), x, 4.6, 33.35, 0, s.color);
      for (const x of [-12.6, 12.6]) fl(x, 12, 38, 1.4);
    }
  }
  const mesh = (parts, mat) => { const m = new THREE.Mesh(mergeGeometries(parts), mat); m.castShadow = m.receiveShadow = true; group.add(m); };
  const walls = new THREE.Mesh(wallGeometry(list), masonry(true)); walls.castShadow = walls.receiveShadow = true; group.add(walls);
  mesh(stone, masonry(true));
  mesh(tiles, tiled()); mesh(wood, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh(dark, new THREE.MeshLambertMaterial({ color: "#17110c" })); mesh(bronze, new THREE.MeshPhongMaterial({ color: "#94692c", specular: "#8a6c3a", shininess: 45 }));
  const flags = makeFlags(banners.length);
  banners.forEach((b, i) => flags.set(i, b.x, b.y, b.z, 0.6, b.size, b.color));
  flags.done(banners.length);
  group.add(flags.group);
  const api = {
    group,
    // how a gate stands: "open" (peacetime: folded back, people come and go), "shut" (a siege), or "broken" (one leaf
    // thrown flat, the other hanging back on its hinges)
    gate(id, how) {
      const g = gates.get(id);
      if (!g || g.how === how) return;
      g.how = how;
      for (const { leaf, t } of g.leaves) {
        leaf.rotation.set(0, g.yaw + (how === "open" ? t * 1.5 : 0), 0, "YXZ"); leaf.position.y = g.y;
        if (how === "broken") { if (t > 0) { leaf.rotation.x = PI / 2 - 0.08; leaf.position.y += 0.25; } else leaf.rotation.y += 1.35; }
      }
    },
    update(time) { flags.time.value = time; },
  };
  for (const id of gates.keys()) api.gate(id, "open");
  return api;
}

// roof tiles in rows, running down the slope
function tiled() {
  const mat = stoneMaterial("#ffffff", { vertexColors: true, side: THREE.DoubleSide }), was = mat.onBeforeCompile;
  mat.onBeforeCompile = sh => {
    was(sh);
    const F = sh.fragmentShader, a = F.indexOf("vec2 size ="), b = F.indexOf("lean = triLean", a);
    sh.fragmentShader = F.slice(0, a) + `
          vec2 along = normalize(vec2(-N.z, N.x) + 1e-4); float near = smoothstep(130.0, 30.0, far);
          float ribs = dot(vWp.xz, along) / 0.34, rows = vWp.y / 0.3, rib = abs(fract(ribs) - 0.5) * 2.0;
          diffuseColor.rgb *= 0.78 + 0.3 * n1.r + 0.16 * n2.r;
          if (A.y > 0.15 && A.y < 0.97) { diffuseColor.rgb *= mix(1.0, (0.7 + 0.42 * (1.0 - rib * rib)) * (0.86 + 0.14 * smoothstep(0.0, 0.25, fract(rows))), near); diffuseColor.rgb *= 1.0 + near * 0.26 * (h2(vec2(floor(ribs), floor(rows))) - 0.5); }
          ` + F.slice(b);
  };
  mat.customProgramCacheKey = () => "tiled";
  return mat;
}

// Banners: a pole and a cloth that ripples, many drawn together. set(i, x, y, z, yaw, size, colour)
export function makeFlags(count) {
  const group = new THREE.Group(), time = { value: 0 };
  const cloth = new THREE.PlaneGeometry(1.5, 0.95, 10, 2).translate(0.78, 3.0, 0), pole = new THREE.CylinderGeometry(0.035, 0.045, 3.7, 5).translate(0, 1.85, 0);
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => {
    sh.uniforms.time = time;
    sh.vertexShader = "uniform float time;\n" + sh.vertexShader.replace("#include <begin_vertex>",
      `vec3 transformed = position; float own = instanceMatrix[3][0] * 0.7 + instanceMatrix[3][2] * 0.3;
       transformed.z += sin(position.x * 4.2 - time * 6.0 + own) * 0.16 * position.x; transformed.y -= position.x * position.x * 0.07;`);
  };
  const a = new THREE.InstancedMesh(cloth, mat, count), b = new THREE.InstancedMesh(pole, new THREE.MeshLambertMaterial({ color: "#6b4a2c" }), count);
  a.setColorAt(0, new THREE.Color());
  a.frustumCulled = b.frustumCulled = false;
  a.castShadow = true;
  group.add(a, b);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), Z = new THREE.Vector3(), c = new THREE.Color();
  return {
    group, time,
    set(i, x, y, z, yaw, size, colour) { M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, yaw), Z.setScalar(size)); a.setMatrixAt(i, M); b.setMatrixAt(i, M); a.setColorAt(i, c.set(colour)); },
    done(n) { a.count = b.count = n; a.instanceMatrix.needsUpdate = b.instanceMatrix.needsUpdate = a.instanceColor.needsUpdate = true; },
  };
}
