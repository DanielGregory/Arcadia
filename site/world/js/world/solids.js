// Everything on the island that a person can't walk through, at the size it is really drawn. No three.js in here.
//
// The layout only says roughly how big a house is; the drawing (scene/city.js) then picks a kind (a tower, a house
// with a wing, one with a walled yard) and stretches it a little. Those choices are made here, so that the picture and
// the people agree about where the walls are.
//
//   houseLooks(L, seed)           what each house looks like: { kind, size, sx, sy, sz, turn, ... }
//   solidsOf(L, seed, seats)      the list of solid things
//   new Solids(list)              asks: hit(x, z, r)?  crosses(a, b)?  clear(x, z, r) -> the nearest free spot
//
// A solid is a box { x, z, w (across), d (front to back), rot } or a round { x, z, r }, with `top`: the height it
// reaches. Somebody whose feet are above the top walks over it (on this hillside one row's roofs can lie below the
// next row's street).

import { rng } from "./layout.js";
import { heightAt, BOUNDS } from "./terrain.js";
import { riverAt } from "./featuremap.js";
import { boardsAlong } from "./boards.js";
import { tileTrees, TILE } from "./tilework.js";
import { WALL } from "./strongholds.js";

// The height feet stand at: the ground, or over a river the bridge deck (1.6 m above the water, ramping down
// to the land over the last few metres of each bank). paths.js lays its paving with the same function.
export const LIFT = 0.18;
export function walkHeight(x, z) {
  const h = Math.max(heightAt(x, z), 0.05) + LIFT, rv = riverAt(x, z);
  if (!rv || rv.d > rv.w + 8) return h;
  const deck = rv.h + 1.6, f = 1 - Math.min(1, Math.max(0, (rv.d - rv.w) / 8));
  return Math.max(h, h + (deck - h) * f);
}

// --- what each house looks like -------------------------------------------------------------------------------------
export const HOUSE_KINDS = ["cube", "gable", "hip", "twostorey", "courtyard", "tower", "lshape", "stair"];
export const HOUSE_SIZES = [{ w: 5, d: 4.5, h: 3.3 }, { w: 7, d: 5.5, h: 3.8 }, { w: 9.5, d: 7, h: 4.4 }];
// how often each kind stands in each sort of town (their colours are in scene/city.js)
export const TOWN_KINDS = {
  corva: { cube: 0.26, stair: 0.1, twostorey: 0.16, lshape: 0.1, gable: 0.1, hip: 0.1, tower: 0.1, courtyard: 0.08 },
  harbour: { cube: 0.4, stair: 0.2, courtyard: 0.14, twostorey: 0.1, gable: 0.08, lshape: 0.08 },
  river: { gable: 0.3, hip: 0.18, twostorey: 0.18, lshape: 0.16, courtyard: 0.12, cube: 0.06 },
  hill: { gable: 0.28, hip: 0.22, courtyard: 0.18, lshape: 0.14, tower: 0.08, cube: 0.1 },
};
// wall, trim, roof: 0..1, where in the town's list of colours; shade, roofShade: how weathered
export function houseLooks(L, seed = 1717) {
  const r = rng(seed + 1);
  return L.houses.map(h => {
    const kinds = TOWN_KINDS[h.town || "corva"];
    let kind = h.style;
    if (!(kind && HOUSE_KINDS.includes(kind) && (!h.town || kinds[kind]))) {
      let x = r();
      kind = "cube";
      for (const [k, w] of Object.entries(kinds)) { x -= w; if (x <= 0) { kind = k; break; } }
    }
    const area = h.w * h.d, size = area < 28 ? 0 : area < 46 ? 1 : 2, S = HOUSE_SIZES[size];
    const base = Math.max(0.85, Math.min(1.2, Math.sqrt(area / (S.w * S.d))));
    const shade = r() < 0.2 ? 0.86 + r() * 0.08 : 1;       // a weathered house now and then
    return { h, kind, size, shade, sx: base * (0.88 + r() * 0.26), sy: base * (0.9 + r() * 0.25), sz: base * (0.88 + r() * 0.26),
             turn: (r() - 0.5) * 0.12, wall: r(), trim: r(), roof: r(), roofShade: 0.92 + r() * 0.12 };
  });
}
// The boxes one house stands on, and how far its front wall is from its middle (`front`: where the door is; `gate`:
// where its walled yard, if it has one, opens on the lane). The numbers are those of house() in scene/architecture.js.
function footprint(q) {
  const { h, kind, sx, sy, sz } = q, rot = h.rot + q.turn, c = Math.cos(rot), s = Math.sin(rot), S = HOUSE_SIZES[q.size], out = [];
  let { w, d } = S, H = S.h;
  if (kind === "twostorey") H += 2.9;
  if (kind === "tower") { H += 5.5; w *= 0.75; d *= 0.85; }
  const box = (lx, lz, dd, ww, top) => out.push({ x: h.x + lx * sx * c + lz * sz * s, z: h.z - lx * sx * s + lz * sz * c, w: ww * sz, d: dd * sx, rot, top: h.y + top * sy, house: h });
  const roof = kind === "cube" || kind === "courtyard" || kind === "stair" ? 0.35 : Math.min(2.2, d * 0.32);
  box(0, 0, d + 0.25, w + 0.25, H + roof);
  if (kind === "lshape") box(-d * 0.05, w / 2 + (w * 0.55) / 2 - 0.2, d * 0.9 + 0.25, w * 0.55 + 0.25, H * 0.8 + 1);
  if (kind === "stair") box(0, w / 2 + 0.6, d - 1.4, 1.1, H);
  if (kind === "courtyard") {
    for (const t of [1, -1]) { box(d / 2 + 2.25, t * (w / 2 - 0.15), 4.5, 0.3, 1.8); box(d / 2 + 4.35, t * w * 0.3, 0.3, w * 0.4, 1.8); }
  }
  h.front = (d / 2 + 0.12) * sx; h.gate = kind === "courtyard" ? (d / 2 + 4.5) * sx : 0; h.face = rot;
  return out;
}

// --- everything solid -----------------------------------------------------------------------------------------------
export function solidsOf(L, seed = 1717, seats = []) {
  const out = [];
  for (const q of houseLooks(L, seed)) out.push(...footprint(q));
  for (const b of boardsAlong(L.mole)) out.push({ x: b.x, z: b.z, w: 2.9, d: 0.35, rot: b.yaw - Math.PI / 2, top: b.y + 2.6, board: true });
  for (const w of L.retaining || []) out.push({ x: w.x, z: w.z, w: w.len, d: 1.1, rot: w.rot, top: w.top, low: true });
  for (const w of L.walls || []) out.push({ x: w.x, z: w.z, w: w.len, d: w.wide || 2.6, rot: w.rot, top: w.h + 0.04, deck: true });      // (quays: you walk along the top of them)
  for (const t of L.temples) out.push({ x: t.x, z: t.z, w: t.w + 3.2, d: t.d + 3.2, rot: t.rot, top: t.y + 11.5 * t.scale });
  for (const t of L.trees) out.push(treeSolid(t.kind, t.x, t.y, t.z, t.s));
  for (const s of seats) out.push(...strongholdSolids(s));
  return out;
}
// a tree is as wide as its trunk where a person's shoulders pass; bushes and cypresses are leaves to the ground
const STEM = { pine: 0.32, oak: 0.36, olive: 0.32, cypress: 0.6, scrub: 0.8, boulder: 0.75 };
const treeSolid = (kind, x, y, z, s) => ({ x, z, r: STEM[kind] * s, top: y + (kind === "boulder" ? 0.9 : kind === "scrub" ? 1.1 : 5) * s, tree: kind });

// A stronghold's walls, towers, hall and yard, in the shapes scene/strongholds.js builds (x across, y inward from the gate)
function strongholdSolids(S) {
  const out = [], f = S.frame, PI = Math.PI, high = S.y + 7;
  let ring = true;                                   // (part of the wall, or in the yard?)
  const box = (x, y, w, d, turn = 0, top = high) => { const p = f.to(x, y, {}); out.push({ x: p.x, z: p.z, w, d, rot: f.yaw + turn + PI / 2, top, seat: S.house_id, ring }); };
  const round = (x, y, r, top = high) => { const p = f.to(x, y, {}); out.push({ x: p.x, z: p.z, r, top, seat: S.house_id, ring }); };
  const n = 72, gap = 0.083;
  for (let i = 0; i < n; i++) { const a = PI + gap + ((i + 0.5) / n) * (PI * 2 - gap * 2), r = WALL + 0.45; box(Math.sin(a) * r, Math.cos(a) * r, 5.3, 3.9, a); }
  for (let k = 0; k < 6; k++) { const a = PI + ((k + 0.5) / 6) * PI * 2; round(Math.sin(a) * (WALL + 0.4), Math.cos(a) * (WALL + 0.4), S.style.tower === "round" ? 4.5 : 5); }
  for (const t of [-1, 1]) {
    box(Math.sin(PI + t * 0.128) * (WALL + 1.6), Math.cos(PI + t * 0.128) * (WALL + 1.6), 8, 8, t * 0.128);
    box(t * 3.6, -WALL - 0.7, 1.7, 4.8);                                                                  // the sides of the gateway
    const a = PI + t * 0.345; box(Math.sin(a) * (WALL - 2.5), Math.cos(a) * (WALL - 2.5), 9.6, 2.2, a);   // the stairs to the walkway
  }
  ring = false;
  round(17, 10, 1.45);
  box(-20.1, 10.15, 3.6, 3.6);
  const H = S.style.hall;
  if (H === "temple") box(0, 38, 20, 26);
  else if (H === "keep") { box(0, 37, 20.5, 20.5); box(0, 27.4, 8.7, 5.4); }
  else box(0, 38, 27.8, 15.4);
  return out;
}

const CELL = 8, BLOCK = 64, key = (i, j) => i * 100003 + j;
export class Solids {
  // wild: the spacing of the terrain's own trees (scene/terrain.js grows them tile by tile). They are looked up the
  // first time anybody comes near, a block of land at a time.
  constructor(list, { wild = 0, step = TILE / 96 } = {}) {
    this.cells = new Map(); this.blocks = new Set(); this.wild = wild; this.step = step; this.asleep = false;      // (asleep: don't go looking for wild trees just now)
    for (const s of list) this.add(s);
  }
  add(s) {
    const c = Math.cos(s.rot || 0), n = Math.sin(s.rot || 0), o = { ...s, c, n, hd: (s.d || 0) / 2, hw: (s.w || 0) / 2 }, r = s.r || Math.hypot(o.hd, o.hw);
    for (let i = Math.floor((s.x - r - 1) / CELL); i <= Math.floor((s.x + r + 1) / CELL); i++)
      for (let j = Math.floor((s.z - r - 1) / CELL); j <= Math.floor((s.z + r + 1) / CELL); j++) { const k = key(i, j), l = this.cells.get(k); if (l) l.push(o); else this.cells.set(k, [o]); }
  }
  grow(x, z) {
    const i = Math.floor(x / BLOCK), j = Math.floor(z / BLOCK), k = key(i, j);
    if (this.blocks.has(k)) return;
    this.blocks.add(k);
    const only = { x0: i * BLOCK, z0: j * BLOCK, x1: (i + 1) * BLOCK, z1: (j + 1) * BLOCK }, t0 = v => Math.floor(v / TILE) * TILE;
    // (a block can lie across the edge of two tiles, or four)
    for (const tz of new Set([only.z0, only.z1 - 1].map(v => BOUNDS.minZ + t0(v - BOUNDS.minZ)))) for (const tx of new Set([only.x0, only.x1 - 1].map(v => BOUNDS.minX + t0(v - BOUNDS.minX)))) {
      const got = tileTrees(tx, tz, TILE, this.step, this.wild, true, only);
      for (const kind in got) for (let q = 0; q < got[kind].length; q += 6) this.add(treeSolid(kind, got[kind][q], got[kind][q + 1], got[kind][q + 2], got[kind][q + 3]));
    }
  }
  at(x, z) {
    if (this.wild && !this.asleep) this.grow(x, z);
    return this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  }
  // what stands within r of (x, z), if anything. y: the height of the feet there, if known
  hit(x, z, r = 0.3, y = null) {
    const list = this.at(x, z);
    if (list) for (const s of list) {
      if (s.deck) continue;
      const dx = x - s.x, dz = z - s.z;
      if (s.r) { if (dx * dx + dz * dz >= (s.r + r) * (s.r + r)) continue; }
      else if (Math.abs(dx * s.c - dz * s.n) >= s.hd + r || Math.abs(dx * s.n + dz * s.c) >= s.hw + r) continue;
      if (y == null) {
        // (most things stand well above the ground all round them: look once, and remember)
        if (s.tall == null) { const e = Math.max(s.r || 0, s.hd, s.hw) + 0.4; s.tall = [[0, 0], [e, e], [e, -e], [-e, e], [-e, -e]].every(([a, b]) => walkHeight(s.x + a, s.z + b) < s.top - 0.5); }
        if (s.tall) return s;
        y = walkHeight(x, z);
      }
      if (y < s.top - 0.3) return s;
    }
    return null;
  }
  // the height feet stand at: the ground, or the top of a quay
  floor(x, z) {
    let y = walkHeight(x, z);
    for (const s of this.at(x, z) || []) if (s.deck && s.top > y) { const dx = x - s.x, dz = z - s.z; if (Math.abs(dx * s.c - dz * s.n) < s.hd && Math.abs(dx * s.n + dz * s.c) < s.hw) y = s.top; }
    return y;
  }
  // does the straight walk from a to b run into something?
  crosses(ax, az, bx, bz, r = 0.3, y = null) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.45));
    for (let i = 0; i <= n; i++) if (this.hit(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, r, y)) return true;
    return false;
  }
  // the nearest free spot to (x, z), within `reach`; null if there is none
  clear(x, z, r = 0.3, reach = 14, y = null, ok = null) {
    if (!this.hit(x, z, r, y) && (!ok || ok(x, z))) return { x, z };
    for (let d = 0.3; d <= reach; d += 0.3 + d * 0.06) {
      const n = Math.max(8, Math.ceil((d * 6.283) / 0.6));
      for (let k = 0; k < n; k++) { const a = (k / n) * 6.283, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (!this.hit(px, pz, r, y) && (!ok || ok(px, pz))) return { x: px, z: pz }; }
    }
    return null;
  }
}
