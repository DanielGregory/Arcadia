// The houses' strongholds and their farmland (assets/island/seats.json): plain data, no three.js.
//
// Every house keeps its rooms in Corva or on its estate, but its strength is out here: a walled place on ground of its
// own, far enough from the next that an army has to march to reach it. Each has a ring wall 58 m from its middle
// (WALL in world/v12/war.py: battles are fought against the same wall), a gate, a hall and a few houses. A little way
// off is the farmland it lives on: rows of olives and some huts, which is what a raid comes to burn.
//
// addStrongholds(L, features, W) puts the houses and trees into the layout and returns the list; scene/strongholds.js
// draws the walls. It runs before addWorld, so nothing else is built on the same ground.

import { heightAt } from "./terrain.js";
import { roadDist } from "./featuremap.js";
import { rng, Grid } from "./layout.js";

export const WALL = 58, WALK = 6.2;        // the wall's distance from the middle; how high its walkway stands

// How each house builds: the stone of its walls, its towers (round or square, roofed or open), the roof tiles, and what
// kind of hall stands across the yard. PROPOSED, from what each house is.
const STYLE = {
  1: { stone: "#d3bf95", tower: "square", roofed: false, tall: 1.25, tiles: "#a4502f", hall: "keep" },       // Corvane: the ruling house
  2: { stone: "#c3bfb2", tower: "round", roofed: true, tall: 1.05, tiles: "#4c6d80", hall: "long" },          // Valerius: ships
  3: { stone: "#c9b283", tower: "square", roofed: true, tall: 0.95, tiles: "#a9583a", hall: "long" },         // Theren: olives
  4: { stone: "#ddd5c2", tower: "round", roofed: false, tall: 1.0, tiles: "#b06a43", hall: "temple" },        // Aurelian: the temple
  5: { stone: "#d2b189", tower: "square", roofed: true, tall: 1.1, tiles: "#9c4527", hall: "long" },          // Marcellan: trade
  6: { stone: "#aeaaa1", tower: "square", roofed: false, tall: 1.15, tiles: "#6f6a64", hall: "keep" },        // Cassian: quarries
  7: { stone: "#cfc6b0", tower: "square", roofed: true, tall: 1.0, tiles: "#7a4a3a", hall: "temple" },        // Severin: law
  8: { stone: "#cdb99c", tower: "round", roofed: true, tall: 0.95, tiles: "#8a5a3c", hall: "temple" },        // Damaris: healing
  9: { stone: "#9c978b", tower: "round", roofed: true, tall: 0.9, tiles: "#5d5348", hall: "long" },           // Veyra: herds
  10: { stone: "#c4b3a0", tower: "round", roofed: false, tall: 1.2, tiles: "#7d4a55", hall: "keep" },         // Solenne: faded grandeur
};
const SIGNS = { 1: "#e8b34a", 2: "#4f9fe0", 3: "#8fbf5a", 4: "#f2ede0", 5: "#d9783a", 6: "#a3998c" };

// A battle's own ground: x to the right, y from the attackers towards the defenders, turned to lie on the island.
// `u` is the way the attackers face.
export function frame(x, z, ux, uz) {
  const l = Math.hypot(ux, uz) || 1, u = { x: ux / l, z: uz / l }, v = { x: u.z, z: -u.x };
  return { x, z, u, v, yaw: Math.atan2(u.x, u.z), to: (a, b, out = {}) => { out.x = x + v.x * a + u.x * b; out.z = z + v.z * a + u.z * b; return out; } };
}

export function addStrongholds(L, features, W, seed = 1717) {
  const S = features.seats, list = L.seats = [];
  if (!S) return list;
  const grid = L.grid ||= new Grid();
  for (const [id, p] of Object.entries(S.seats)) {
    const r = rng(seed * 13 + id * 7919), y = heightAt(p.x, p.z);
    // the gate looks out over the easiest ground: that is the way in
    let best = null;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      let rough = 0;
      for (const d of [90, 130, 170]) for (const e of [-40, 0, 40]) {
        const x = p.x + c * d - s * e, z = p.z + s * d + c * e;
        rough += Math.abs(heightAt(x, z) - y) + (heightAt(x, z) < 2 ? 60 : 0) + (grid.free(x, z, 8, 8) ? 0 : 25) + (roadDist(x, z) < 8 ? -1 : 0);
      }
      if (!best || rough < best.rough) best = { rough, c, s };
    }
    const f = frame(p.x, p.z, -best.c, -best.s), h = W?.house?.(Number(id));
    const S1 = { house_id: Number(id), name: h?.name || "", color: h?.color || SIGNS[id] || "#a03a2a", x: p.x, z: p.z, y, frame: f, style: STYLE[id] || STYLE[1] };
    const house = (a, b, w, d, height, turn = 0) => {
      const q = f.to(a, b), g = heightAt(q.x, q.z);
      if (g < 3 || roadDist(q.x, q.z) < 7 || !grid.free(q.x, q.z, w, d)) return;
      L.houses.push({ x: q.x, z: q.z, y: g, w, d, h: height, rot: f.yaw + turn + Math.PI / 2, town: "hill" });
      if (Math.hypot(a, b) > WALL) grid.take(q.x, q.z, w + 3, d + 3);
    };
    // inside: houses backed against the wall all the way round, looking in on the yard; a second row behind the hall
    for (let k = 0; k < 17; k++) {
      const a = 0.42 + (k / 16) * (Math.PI * 2 - 0.84) + Math.PI, rr = 45.5 - r() * 1.5;
      if (Math.abs(Math.sin(a)) * rr < 15 && Math.cos(a) > 0) continue;                 // room for the hall
      house(Math.sin(a) * rr, Math.cos(a) * rr, 7 + r() * 2.5, 5.5 + r() * 1.5, 3.6 + r() * 3.4, a);
    }
    // outside: the town that has grown up under the walls, on the sides away from the gate
    for (let k = 0; k < 26; k++) {
      const a = Math.PI + (k % 2 ? 1 : -1) * (1.55 + (Math.floor(k / 2) / 13) * 1.5 + (r() - 0.5) * 0.08), rr = 78 + (k % 3) * 13 + r() * 4;
      house(Math.sin(a) * rr, Math.cos(a) * rr, 6 + r() * 3, 5 + r() * 2, 3.2 + r() * 2.6, a + (r() - 0.5) * 0.5);
    }
    // the way up to the gate and across the yard, and a few cypresses
    const lane = []; for (let d = -170; d <= 14; d += 6) lane.push(f.to(Math.sin(d * 0.05) * 3 * Math.min(1, Math.max(0, (-d - 62) / 40)), d));
    L.paths.push({ pts: lane, width: 5, surface: "earth" });
    // a lane round the foot of the wall, that the town outside looks onto
    const round = []; for (let k = 0; k <= 72; k++) round.push(f.to(Math.sin((k / 72) * Math.PI * 2) * 69.5, -Math.cos((k / 72) * Math.PI * 2) * 69.5));
    L.paths.push({ pts: round, width: 3, surface: "earth" });
    L.paths.push({ pts: [f.to(-29, 2), f.to(-14, 4), f.to(0, 4), f.to(14, 4), f.to(29, 2)], width: 2.4, surface: "earth" });      // and across the yard inside
    L.squares.push({ ...f.to(0, 4), name: "the stronghold's yard", r: 31, surface: "earth" });
    for (const [a, b] of [[-13, 24], [13, 24], [-24, 30], [24, 30], [-66, 26], [67, 20], [-72, 8]]) { const q = f.to(a, b); L.trees.push({ x: q.x, z: q.z, y: heightAt(q.x, q.z), kind: "cypress", s: 0.8 + r() * 0.35 }); }
    grid.take(p.x, p.z, 132, 132);
    list.push(S1);
  }
  for (const [id, p] of Object.entries(S.lands)) {
    const r = rng(seed * 11 + id * 104729), turn = r() * 3.14, c = Math.cos(turn), s = Math.sin(turn);
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
      const a = i * 9 + r() * 1.5, b = j * 9 + r() * 1.5, x = p.x + a * c - b * s, z = p.z + a * s + b * c;
      if (Math.hypot(a, b) > 48 || Math.hypot(a, b) < 9 || roadDist(x, z) < 5 || !grid.free(x, z, 2, 2)) continue;
      L.trees.push({ x, z, y: heightAt(x, z), kind: "olive", s: 0.72 + r() * 0.35 });
    }
    for (let k = 0; k < 3; k++) {
      const a = turn + k * 2.1, x = p.x + Math.cos(a) * 54, z = p.z + Math.sin(a) * 54;
      if (roadDist(x, z) < 9 || !grid.free(x, z, 9, 9)) continue;
      L.houses.push({ x, z, y: heightAt(x, z), w: 7, d: 5, h: 3.4, rot: -a, town: "hill" });
      grid.take(x, z, 9, 9);
    }
    grid.take(p.x, p.z, 100, 100);
  }
  return list;
}
