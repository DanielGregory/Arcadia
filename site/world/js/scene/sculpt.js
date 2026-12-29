// Shapes made the way a sculptor would build them up: a skin drawn over a row of ovals, each with its own place and
// size, so limbs, horses and helmets have calves, haunches and curves instead of being pipes and boxes.
//
//   sweep([[x, y, z, rx, ry], ...], { n, arc, ripple })   rx: half width across; ry: half depth the other way
//
// The ovals are set square to the line running through their centres. `arc` leaves part of the skin open (cloaks,
// saddle cloths); `ripple` = [how many, how deep at the last oval] makes cloth hang in folds.

import * as THREE from "../../vendor/three.module.min.js";

const A = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), P = new THREE.Vector3();

// a smooth curve through the given rows (each a list of numbers), with `k` steps between each pair
export function smoothRows(rows, k) {
  const out = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const p0 = rows[Math.max(0, i - 1)], p1 = rows[i], p2 = rows[i + 1], p3 = rows[Math.min(rows.length - 1, i + 2)];
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  out.push(rows.at(-1));
  return out;
}

export function sweep(rows, { n = 8, arc = null, ripple = null, smooth = 1, cap = true } = {}) {
  rows = rows.map(r => (r.length < 5 ? [...r, r[3]] : r));
  if (smooth > 1) rows = smoothRows(rows, smooth);
  const pos = [], idx = [], full = !arc, m = full ? n : n + 1, last = rows.length - 1;
  rows.forEach(([x, y, z, rx, ry], i) => {
    const a = rows[Math.max(0, i - 1)], b = rows[Math.min(last, i + 1)];
    T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    S.set(1, 0, 0).addScaledVector(T, -T.x).normalize();             // across
    U.crossVectors(S, T).normalize();                                  // the other way: forward, for something upright going down
    if (Math.abs(T.y) > 0.7 ? U.z < 0 : U.y < 0) U.negate();
    for (let j = 0; j < m; j++) {
      const q = full ? (j / n) * Math.PI * 2 : arc[0] + ((arc[1] - arc[0]) * j) / n, f = ripple ? 1 + ripple[1] * (i / last) * Math.sin(q * ripple[0]) : 1;
      P.set(x, y, z).addScaledVector(S, Math.sin(q) * Math.max(0.001, rx) * f).addScaledVector(U, Math.cos(q) * Math.max(0.001, ry) * f);
      pos.push(P.x, P.y, P.z);
    }
  });
  for (let i = 0; i < last; i++) for (let j = 0; j < (full ? n : n); j++) {
    const a = i * m + j, b = i * m + ((j + 1) % m);
    idx.push(a, a + m, b, b, a + m, b + m);
  }
  if (cap && full) for (const i of [0, last]) {
    const c = pos.length / 3; pos.push(rows[i][0], rows[i][1], rows[i][2]);
    for (let j = 0; j < n; j++) { const a = i * m + j, b = i * m + ((j + 1) % m); idx.push(...(i ? [a, c, b] : [a, b, c])); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // (whichever way the line ran, the skin must face outwards)
  const N = g.attributes.normal, first = rows[Math.floor(last / 2)], k = Math.floor(last / 2) * m;
  A.set(pos[k * 3] - first[0], pos[k * 3 + 1] - first[1], pos[k * 3 + 2] - first[2]);
  if (A.x * N.getX(k) + A.y * N.getY(k) + A.z * N.getZ(k) < 0) { for (let i = 0; i < N.count; i++) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i)); for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); }
  return g;
}
