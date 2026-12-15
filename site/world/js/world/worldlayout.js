// Step C, the world tables: what the world engine's own data puts on the island, in the layout's shape.
// No three.js in here; the scene builders read the result like any other layout.
//
// addWorld(L, W) adds to a layout (generateLayout + addVillages) from the sandbox_* tables (W from
// site/js/sandbox-data.js):
//   estates   each landed house outside the city gets its homestead at the centre of its estate: a manor and
//             one dwelling for about every four of its living people round a yard, and its land made to look
//             like what the house lives on (groves: rows of olives; quarries: cut stone benches; herds: a
//             walled fold and a scatter of shepherds' huts). Walls on land are drawn as retaining-wall pieces
//             (L.retaining: they stand on the ground), since L.walls are quay walls set at sea level.
//   places    the engine's places that the procedural layout knows nothing of: a quarry, a pasture, the
//             groves, the city gate (a stretch of wall and gate towers)
//   shrines   a practice of kind shrine at a place gets a small temple there (once sandbox_practices exists)
//   L.world   what was added and why, for the tap panel and for tests
// Estates inside the city (Corvane, Aurelian, Marcellan, Severin, Damaris, Valerius, Solenne) stay as the city
// draws them: their houses are already there.
//
// Everything is placed by the same rules as the villages (on land, not too steep, off rivers and roads,
// not on top of anything else), and from a seed made of the ids, so the same world draws the same way.

import { heightAt, inland, slopeAt } from "./terrain.js";
import { riverAt, roadDist } from "./featuremap.js";
import { rng, Grid } from "./layout.js";

const CITY_REACH = 320;          // an estate centre within this of the city's middle is part of the city

export function addWorld(L, W, { seed = 1717 } = {}) {
  const grid = L.grid || new Grid();
  L.grid = grid;
  L.retaining ||= [];
  L.paths ||= [];
  const added = { homesteads: [], places: [], shrines: [] };
  L.world = added;
  if (!W) return L;

  const buildable = (x, z, w, d, steep = 0.7) => {
    if (!grid.free(x, z, d + 1.5, w + 1.5)) return false;
    if (inland(x, z) < 12 || heightAt(x, z) < 3 || slopeAt(x, z) > steep) return false;
    const rv = riverAt(x, z);
    if (rv && rv.d < rv.w + 8) return false;
    return roadDist(x, z) > 5;
  };
  // the nearest spot to (x, z) where a w x d footprint can stand, searched on a spiral out to `reach`
  const near = (x, z, w, d, reach, steep) => {
    for (let k = 0; k < 220; k++) {
      const rr = (k / 220) * reach, a = k * 2.399963;
      const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
      if (buildable(px, pz, w, d, steep)) return { x: px, z: pz };
    }
    return null;
  };
  const house = (x, z, w, d, h, rot, town = "hill") => {
    const y = heightAt(x, z);
    L.houses.push({ x, z, y, w, d, h, rot, town });
    grid.take(x, z, d + 1.5, w + 1.5);
  };

  // --- the homesteads of the landed houses ------------------------------------------------------------
  const alive = id => W.people.filter(p => p.house_id === id && p.alive && !p.absent).length;
  for (const h of W.houses) {
    if (h.estate_x == null || Math.hypot(h.estate_x + 60, h.estate_z) < CITY_REACH) continue;
    const r = rng(seed * 31 + h.id * 7919);
    const R = h.estate_radius || 80, n = alive(h.id);
    const at = near(h.estate_x, h.estate_z, 14, 11, Math.min(R * 0.6, 260), 0.45);
    if (!at) continue;
    // the manor faces downhill, like the village temples face their squares
    const ex = heightAt(at.x + 10, at.z) - heightAt(at.x - 10, at.z), ez = heightAt(at.x, at.z + 10) - heightAt(at.x, at.z - 10);
    const down = Math.atan2(-ez, -ex), rot = -down;
    house(at.x, at.z, 14, 10, 7.5 + Math.min(3, n * 0.15), rot);
    L.chimneys.push({ x: at.x, y: heightAt(at.x, at.z) + 9, z: at.z });
    const yard = [];
    const dwellings = Math.max(1, Math.min(9, Math.round(n / 4)));
    for (let i = 0, tries = 0; i < dwellings && tries < 60; tries++) {
      const a = down + Math.PI * (0.35 + r() * 1.3) * (r() < 0.5 ? 1 : -1), d = 16 + r() * 14;
      const x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d, w = 5 + r() * 3, dd = 4 + r() * 2;
      if (!buildable(x, z, w, dd)) continue;
      house(x, z, w, dd, 3.2 + r() * 1.8, -Math.atan2(at.z - z, at.x - x));
      yard.push({ x, z });
      i++;
    }
    // a lane from the manor to the nearest road, so the homestead joins the island's roads
    L.paths.push({ pts: lane(at, h, r), width: 2.6, surface: "earth" });
    const look = LAND[h.land_kind];
    const extra = look ? look(L, { at, R, r, buildable, grid, house, down }) : 0;
    added.homesteads.push({ house_id: h.id, name: h.name, x: at.x, z: at.z, dwellings: 1 + yard.length, people: n,
                            land: h.land_kind, extra });
  }

  // --- places the procedural layout doesn't know --------------------------------------------------
  for (const p of W.places) {
    if (p.x == null) continue;
    const r = rng(seed * 17 + p.id * 104729);
    if (p.kind === "gate") {
      gate(L, p, grid);
      added.places.push({ place_id: p.id, kind: p.kind });
    } else if ((p.kind === "quarry" || p.kind === "pasture" || p.kind === "groves") && !added.homesteads.some(s => Math.hypot(s.x - p.x, s.z - p.z) < 400)) {
      const look = LAND[{ quarry: "quarries", pasture: "herds", groves: "groves" }[p.kind]];
      look(L, { at: { x: p.x, z: p.z }, R: 160, r, buildable, grid, house, down: 0 });
      added.places.push({ place_id: p.id, kind: p.kind });
    }
  }

  // --- shrines kept by the town or a movement ---------------------------------------------------------
  for (const x of W.practices || []) {
    if (x.kind !== "shrine" || !x.active || x.place_id == null) continue;
    const p = W.place(x.place_id);
    if (!p || p.x == null) continue;
    if (L.temples.some(t => Math.hypot(t.x - p.x, t.z - p.z) < 25)) continue;
    const at = near(p.x, p.z, 8, 10, 60, 0.6);
    if (!at) continue;
    L.temples.push({ x: at.x, z: at.z, y: heightAt(at.x, at.z), w: 6, d: 8, cols: [4, 5], rot: 0, scale: 0.42 });
    grid.take(at.x, at.z, 12, 12);
    added.shrines.push({ practice_id: x.id, place_id: p.id, name: x.name, x: at.x, z: at.z });
  }
  return L;
}

// the lane from a homestead: a gently wandering line towards the city (roads lead there), 120 m long
function lane(at, h, r) {
  const a = Math.atan2(-at.z, -60 - at.x), pts = [];
  let x = at.x, z = at.z, dir = a;
  for (let i = 0; i < 16; i++) {
    pts.push({ x, z });
    dir += (r() - 0.5) * 0.3;
    x += Math.cos(dir) * 8; z += Math.sin(dir) * 8;
  }
  return pts;
}

// How each kind of land looks round its homestead
const LAND = {
  // rows of olive trees following the slope, in a band round the house
  groves(L, { at, R, r, grid }) {
    let n = 0;
    const span = Math.min(R * 0.55, 240), step = 9;
    for (let i = -span; i <= span && n < 420; i += step) {
      for (let j = -span; j <= span && n < 420; j += step) {
        const x = at.x + i + (r() - 0.5) * 2, z = at.z + j + (r() - 0.5) * 2;
        const d = Math.hypot(i, j);
        if (d < 40 || d > span) continue;
        const y = heightAt(x, z);
        if (y < 3 || slopeAt(x, z) > 0.6 || inland(x, z) < 15 || !grid.free(x, z, 2, 2)) continue;
        const rv = riverAt(x, z);
        if ((rv && rv.d < rv.w + 6) || roadDist(x, z) < 4) continue;
        L.trees.push({ x, z, y, kind: "olive", s: 0.7 + r() * 0.35 });
        grid.take(x, z, 2, 2);
        n++;
      }
    }
    return n;
  },
  // benches of cut stone stepping up a face near the house, and a cutters' shed
  quarries(L, { at, r, grid, house }) {
    // the steepest ground within 120 m is where the stone was cut
    let best = null;
    for (let k = 0; k < 90; k++) {
      const a = k * 2.399963, rr = 30 + (k / 90) * 90, x = at.x + Math.cos(a) * rr, z = at.z + Math.sin(a) * rr;
      const s = slopeAt(x, z);
      if (heightAt(x, z) > 4 && (!best || s > best.s)) best = { x, z, s };
    }
    if (!best) return 0;
    const ex = heightAt(best.x + 8, best.z) - heightAt(best.x - 8, best.z), ez = heightAt(best.x, best.z + 8) - heightAt(best.x, best.z - 8);
    const up = Math.atan2(ez, ex);
    let n = 0;
    for (let b = 0; b < 5; b++) {
      const x = best.x + Math.cos(up) * b * 6, z = best.z + Math.sin(up) * b * 6, y = heightAt(x, z);
      L.retaining.push({ x, z, y: y - 1, top: y + 2.5 + r() * 1.5, len: 18 - b * 2, rot: -up });
      grid.take(x, z, 6, 18);
      n++;
    }
    const sx = best.x - Math.cos(up) * 14, sz = best.z - Math.sin(up) * 14;
    if (grid.free(sx, sz, 7, 7) && heightAt(sx, sz) > 3) house(sx, sz, 6, 5, 3, -up);
    return n;
  },
  // a low walled fold for the flocks, and shepherds' huts out on the pasture
  herds(L, { at, R, r, buildable, house, down }) {
    const fx = at.x + Math.cos(down) * 40, fz = at.z + Math.sin(down) * 40, fr = 18;
    let n = 0;
    for (let k = 0; k < 18; k++) {
      if (k === 4) continue;      // the gap where the flock goes in
      const a = (k / 18) * Math.PI * 2, x = fx + Math.cos(a) * fr, z = fz + Math.sin(a) * fr;
      if (heightAt(x, z) < 2) continue;
      const y = heightAt(x, z);      // (L.walls are quay walls, set at sea level; walls on land are retaining-wall pieces)
      L.retaining.push({ x, z, y, top: y + 1.2, len: 6.8, rot: -a });
      n++;
    }
    for (let i = 0, tries = 0; i < 5 && tries < 80; tries++) {
      const a = r() * Math.PI * 2, d = R * (0.3 + r() * 0.45), x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d;
      if (!buildable(x, z, 4, 4, 0.6)) continue;
      house(x, z, 4, 3.5, 2.6, r() * Math.PI);
      i++;
    }
    return n;
  },
};

// the gate of the city: two square towers and a stretch of wall each side, across the way in
function gate(L, p, grid) {
  const y = heightAt(p.x, p.z);
  const ex = heightAt(p.x + 6, p.z) - heightAt(p.x - 6, p.z), ez = heightAt(p.x, p.z + 6) - heightAt(p.x, p.z - 6);
  const across = Math.atan2(ez, ex) + Math.PI / 2;      // the wall runs along the contour
  for (const side of [-1, 1]) {
    const tx = p.x + Math.cos(across) * side * 5, tz = p.z + Math.sin(across) * side * 5;
    L.houses.push({ x: tx, z: tz, y: heightAt(tx, tz), w: 4.5, d: 4.5, h: 9, rot: -across, town: "corva", gate: true });
    grid.take(tx, tz, 6, 6);
    for (let k = 1; k <= 6; k++) {
      const x = p.x + Math.cos(across) * side * (5 + k * 4.2), z = p.z + Math.sin(across) * side * (5 + k * 4.2);
      const y = heightAt(x, z);
      L.retaining.push({ x, z, y, top: y + 4.2, len: 4.6, rot: Math.PI / 2 - across });
    }
  }
  return y;
}
