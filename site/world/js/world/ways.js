// Where people can walk: every street, stairway, lane and road joined into one network, and the way from any
// point to any place on it. No three.js in here.
//
// The network is a graph: a point every few metres along each line, joined to the next, and joined across to
// any other line that passes close by. To find the way, each place people go TO (a "hub": the market, the quay...)
// gets a tree of shortest ways worked out once (Dijkstra's method: spread out from the hub, always from the
// nearest point reached so far). From then on "how do I get to the market from here?" is only a matter of
// following the arrows, so hundreds of people cost almost nothing.

import { heightAt, inland, slopeAt } from "./terrain.js";
import { riverAt } from "./featuremap.js";
import { Solids, walkHeight, LIFT } from "./solids.js";
export { walkHeight, LIFT };

const BODY = 0.32;                             // how much room somebody needs to each side, metres
const key = (i, j) => i * 100003 + j;

export class Ways {
  // lines: [{ pts: [{x, z, y?}], step }]; solids: the things to walk round (world/solids.js). Once everything solid is
  // in place (the market stalls go up last), call mend().
  constructor(lines, solids = new Solids([])) {
    this.solids = solids;
    this.x = []; this.z = []; this.y = [];     // the points (y only where a line brings its own height: the mole)
    this.next = [];                            // for each point, [neighbour, metres, neighbour, metres, ...]
    this.cells = new Map();                    // points by 12 m square, to find near ones quickly
    this.trees = new Map(); this.shut = new Map(); this.doors = new Map();
    this.owner = []; this.links = [];               // (which line a point is on; the lines' own steps)
    this.roads = lines.map(l => !!l.road);
    lines.forEach((l, li) => {
      let last = -1;
      const step = l.step || 5;
      for (let i = 0; i < l.pts.length; i++) {
        const a = l.pts[i], b = l.pts[i + 1], n = b ? Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / step)) : 1;
        if (b && last >= 0 && Math.hypot(a.x - this.x[last], a.z - this.z[last]) < step * 0.7) continue;
        for (let k = 0; k < n; k++) {
          const f = k / n, id = this.x.length;
          this.x.push(b ? a.x + (b.x - a.x) * f : a.x);
          this.z.push(b ? a.z + (b.z - a.z) * f : a.z);
          this.y.push(a.y ?? null);
          this.next.push([]);
          this.owner.push(li);
          push(this.cells, key(Math.floor(this.x[id] / 12), Math.floor(this.z[id] / 12)), id);
          if (last >= 0) this.links.push(last, id);
          last = id;
        }
      }
    });
  }
  // Joins it all up, keeping clear of everything solid: a point that landed in a wall moves to open ground, a step that
  // would cut through a house goes round it, and one that can't is left out.
  mend() {
    const n = this.x.length, S = this.solids, dead = new Uint8Array(n);
    // (lanes and roads are kept clear of wild trees when those are grown: only a way round has to look out for them)
    S.asleep = true;
    this.trees.clear(); this.shut.clear(); this.doors.clear();
    for (let i = 0; i < n; i++) {
      if (!S.hit(this.x[i], this.z[i], BODY, this.y[i])) continue;
      const q = this.y[i] == null ? S.clear(this.x[i], this.z[i], BODY, 5, null, (x, z) => dry(x, z) && !this.enclosed(x, z)) : null;
      if (q) { this.x[i] = q.x; this.z[i] = q.z; } else dead[i] = 1;
    }
    this.cells.clear();
    for (let i = 0; i < n; i++) if (!dead[i]) push(this.cells, key(Math.floor(this.x[i] / 12), Math.floor(this.z[i] / 12)), i);
    for (let k = 0; k < this.links.length; k += 2) if (!dead[this.links[k]] && !dead[this.links[k + 1]]) {
      this.wide = !this.link(this.links[k], this.links[k + 1]) && this.roads[this.owner[this.links[k]]];
      if (this.wide) this.link(this.links[k], this.links[k + 1]);
      this.wide = false;
    }
    // where two lines meet or run close by, people can step across
    for (let i = 0; i < n; i++) if (!dead[i])
      for (const j of this.near(this.x[i], this.z[i], 7)) if (j > i && this.owner[j] !== this.owner[i] && !this.blocked(this.x[i], this.z[i], this.x[j], this.z[j], this.y[i] ?? this.y[j])) this.join(i, j);
    this.dead = dead;
    this.bridgeGaps();
    S.asleep = false; this.doors.clear();
  }
  // joins two points by the straight step, or by a way round what stands between; false if there is none
  link(i, j) {
    const pts = this.leg({ x: this.x[i], z: this.z[i], y: this.y[i] }, { x: this.x[j], z: this.z[j], y: this.y[j] });
    if (!pts) return false;
    let last = i;
    for (const p of pts.slice(1, -1)) {
      const id = this.x.length;
      this.x.push(p.x); this.z.push(p.z); this.y.push(null); this.next.push([]); this.owner.push(this.owner[i]);
      push(this.cells, key(Math.floor(p.x / 12), Math.floor(p.z / 12)), id);
      this.join(last, id); last = id;
    }
    this.join(last, j);
    return true;
  }
  // from a to b on foot: straight if that is clear, else round (null: no way within a few houses' reach)
  leg(a, b) {
    const was = this.solids.asleep, L = Math.hypot(b.x - a.x, b.z - a.z);
    const y = a.y ?? b.y ?? null;
    if (!this.blocked(a.x, a.z, b.x, b.z, y)) return [a, b];
    if (y != null) return null;
    this.solids.asleep = false;
    const mid = L > 34 ? this.stages(a, b, L) : this.round(a, b);
    this.solids.asleep = was;
    return mid && [a, ...mid, b];
  }
  // Is this spot shut in, on every side, within a few steps (a gap between houses, a ledge behind a terrace wall)?
  enclosed(x, z) {
    const Q = 0.5, k0 = key(Math.round(x / Q), Math.round(z / Q)), known = this.shut.get(k0);
    if (known != null) return known;
    const seen = new Set([k0]), list = [[Math.round(x / Q), Math.round(z / Q)]];
    for (let n = 0; n < list.length && list.length < 260; n++) {
      const [i, j] = list[n];
      for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const k = key(u, v);
        if (seen.has(k)) continue;
        seen.add(k);
        if (!this.solids.hit(u * Q, v * Q, BODY) && dry(u * Q, v * Q)) list.push([u, v]);
      }
    }
    const shut = list.length < 260;
    for (const [i, j] of list) this.shut.set(key(i, j), shut);      // (true of everywhere reached on the way, too)
    return shut;
  }
  // The way round, found on a fine grid laid over the ground between (A*: always try next the square that looks
  // nearest by way walked plus way left), then pulled tight like a string.
  round(a, b, Q = 0.5, M = 9 + Math.hypot(b.x - a.x, b.z - a.z) * 0.35) {
    if (Q === 0.5 && (this.enclosed(a.x, a.z) || this.enclosed(b.x, b.z))) return null;
    const x0 = Math.min(a.x, b.x) - M, z0 = Math.min(a.z, b.z) - M;
    const w = Math.ceil((Math.abs(a.x - b.x) + 2 * M) / Q) + 1, h = Math.ceil((Math.abs(a.z - b.z) + 2 * M) / Q) + 1;
    if (w * h > 90000) return null;
    const cost = new Float32Array(w * h).fill(Infinity), from = new Int32Array(w * h).fill(-1), free = new Int8Array(w * h);
    const at = p => Math.round((p.x - x0) / Q) + Math.round((p.z - z0) / Q) * w, start = at(a), goal = at(b), gx = goal % w, gz = (goal / w) | 0;
    const ok = k => (free[k] ||= k === start || k === goal || (!this.solids.hit(x0 + (k % w) * Q, z0 + ((k / w) | 0) * Q, BODY) && dry(x0 + (k % w) * Q, z0 + ((k / w) | 0) * Q)) ? 1 : -1) > 0;
    const heap = [[0, start]];
    cost[start] = 0;
    // (a way that takes this much looking for isn't one anybody would walk)
    for (let tries = Q === 0.5 ? 9000 : 40000; heap.length && tries--;) {
      const k = heapPop(heap)[1], x = k % w, z = (k / w) | 0;
      if (k === goal) break;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const u = x + i, v = z + j, q = u + v * w;
        if ((!i && !j) || u < 0 || v < 0 || u >= w || v >= h || !ok(q) || (i && j && (!ok(x + v * w) || !ok(u + z * w)))) continue;
        const c = cost[k] + (i && j ? 1.4142 : 1);
        if (c < cost[q] - 1e-4) { cost[q] = c; from[q] = k; heapPush(heap, [c + Math.hypot(gx - u, gz - v), q]); }
      }
    }
    if (from[goal] < 0) return Q === 0.5 && this.wide ? this.round(a, b, 1.25, 80) : null;      // (round a whole stronghold, if need be)
    const P = [];
    for (let k = from[goal]; k !== start && k >= 0; k = from[k]) P.push({ x: x0 + (k % w) * Q, z: z0 + ((k / w) | 0) * Q });
    P.reverse();
    const all = [a, ...P, b], out = [];
    for (let i = 0; i < all.length - 1;) {
      let j = Math.min(all.length - 1, i + 60);
      while (j > i + 1 && this.blocked(all[i].x, all[i].z, all[j].x, all[j].z)) j--;
      if (j < all.length - 1) out.push(all[j]);
      i = j;
    }
    return out;
  }
  join(a, b) {
    const d = Math.hypot(this.x[a] - this.x[b], this.z[a] - this.z[b]) + 0.01;
    this.next[a].push(b, d); this.next[b].push(a, d);
  }
  near(x, z, r) {
    const out = [];
    for (let i = Math.floor((x - r) / 12); i <= Math.floor((x + r) / 12); i++)
      for (let j = Math.floor((z - r) / 12); j <= Math.floor((z + r) / 12); j++)
        for (const id of this.cells.get(key(i, j)) || []) if (Math.hypot(this.x[id] - x, this.z[id] - z) <= r) out.push(id);
    return out;
  }
  // Pieces of the network that touch nothing else get joined to the rest at their closest points (up to 90 m).
  bridgeGaps() {
    for (let pass = 0; pass < 6; pass++) {
      const n = this.x.length, part = new Int32Array(n).fill(-1), groups = [];
      for (let i = 0; i < n; i++) {
        if (part[i] >= 0 || this.dead[i]) continue;
        const g = [i];
        part[i] = groups.length;
        for (let k = 0; k < g.length; k++) for (let e = 0; e < this.next[g[k]].length; e += 2) {
          const j = this.next[g[k]][e];
          if (part[j] < 0) { part[j] = groups.length; g.push(j); }
        }
        groups.push(g);
      }
      this.parts = groups.length;
      if (groups.length < 2) return;
      let joined = 0;
      groups.sort((a, b) => a.length - b.length);
      for (const g of groups.slice(0, -1)) {              // each but the biggest reaches for its nearest neighbour
        search: for (const reach of [15, 40, 90]) {
          const c = [];
          for (const i of g) if (!this.enclosed(this.x[i], this.z[i])) for (const j of this.near(this.x[i], this.z[i], reach)) if (part[j] !== part[i]) c.push([Math.hypot(this.x[i] - this.x[j], this.z[i] - this.z[j]), i, j]);
          c.sort((a, b) => a[0] - b[0]);
          // the nearest few, at different spots: the very closest may be on two sides of one wall
          const tried = [];
          for (const [, i, j] of c) {
            if (tried.length > 5) break;
            if (tried.some(k => Math.hypot(this.x[k] - this.x[i], this.z[k] - this.z[i]) < 5) || this.enclosed(this.x[j], this.z[j])) continue;
            tried.push(i);
            if (this.link(i, j)) { joined++; break search; }
          }
        }
      }
      if (!joined) {                                     // what is still alone out there (a stronghold's lane) gets a track to the rest
        const big = groups.at(-1);
        for (const g of groups.slice(0, -1)) {
          if (g.length < 30) continue;
          let best = [900];
          for (const j of big) for (const i of [g[0], g.at(-1)]) { const d = Math.hypot(this.x[i] - this.x[j], this.z[i] - this.z[j]); if (d < best[0]) best = [d, i, j]; }
          if (best.length > 1) this.track(best[1], best[2]);
        }
        return;
      }
    }
  }
  // a long way over open country is found in stages, each going round what is in its way
  stages(a, b, L) {
    const n = Math.ceil(L / 22), at = [a], out = [];
    for (let k = 1; k < n; k++) { const q = this.solids.clear(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n, 0.6, 16, null, (x, z) => dry(x, z) && !this.enclosed(x, z)); if (q) at.push(q); }
    at.push(b);
    for (let k = 0; k + 1 < at.length; k++) {
      const p = at[k], q = at[k + 1], mid = this.blocked(p.x, p.z, q.x, q.z) ? this.round(p, q) : [];
      if (!mid) return null;
      out.push(...mid, q);
    }
    out.pop();
    return out;
  }
  // a track from one point of the network to another far off
  track(i, j) {
    const all = this.leg({ x: this.x[i], z: this.z[i] }, { x: this.x[j], z: this.z[j] });
    if (!all) return false;
    all.shift();
    let last = i;
    for (const p of all.slice(0, -1)) {
      const id = this.x.length;
      this.x.push(p.x); this.z.push(p.z); this.y.push(null); this.next.push([]); this.owner.push(-1);
      push(this.cells, key(Math.floor(p.x / 12), Math.floor(p.z / 12)), id);
      this.join(last, id); last = id;
    }
    this.join(last, j);
    return true;
  }
  // is (x, z) inside something solid (with a margin)?
  inside(x, z, m = 0.35, y = null) { return !!this.solids.hit(x, z, m, y); }
  // can you see from one point in the air to another, or is a building in the way? (walls and roofs count, up to each
  // building's `top`; used to keep the camera's view of someone clear, and to name only people who can be seen)
  sees(a, b) {
    const n = Math.min(120, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 1.2));
    for (let i = 1; i < n; i++) {
      const f = i / n, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f;
      for (const s of this.solids.at(x, z) || []) {
        if (y > s.top || s.deck) continue;
        const dx = x - s.x, dz = z - s.z;
        if (s.r ? Math.hypot(dx, dz) < Math.max(s.r, s.tree && s.tree !== "scrub" ? 0.8 : 0) + 0.3 : Math.abs(dx * s.c - dz * s.n) < s.hd + 0.4 && Math.abs(dx * s.n + dz * s.c) < s.hw + 0.4) return false;
      }
    }
    return true;
  }
  // does the straight line between two points run into something?
  blocked(ax, az, bx, bz, y = null) { return this.solids.crosses(ax, az, bx, bz, BODY - 0.04, y); }
  // the point of the network to head for from (x, z): the nearest with nothing in the way, else one there is a way round to
  access(x, z) {
    const k = `${x.toFixed(1)},${z.toFixed(1)}`, known = this.doors.get(k);
    if (known != null) return known;
    const find = () => {
      const here = { x, z }, clear = q => !this.blocked(x, z, this.x[q.id], this.z[q.id], this.y[q.id]);
      for (const r of [30, 90, 170]) {
        const c = this.near(x, z, r).filter(id => this.next[id].length).map(id => ({ id, d: Math.hypot(this.x[id] - x, this.z[id] - z) })).sort((a, b) => a.d - b.d), hit = c.slice(0, 20).find(clear);
        if (hit) return hit.id;
        if (this.enclosed(x, z)) return -1;
        // none in plain sight: try to find a way round to a few of them, not all behind the same wall
        const tried = [];
        for (const q of c) {
          const at = { x: this.x[q.id], z: this.z[q.id], y: this.y[q.id] };
          if (tried.some(t => Math.hypot(t.x - at.x, t.z - at.z) < 7)) continue;
          if (this.leg(here, at)) return q.id;
          if (tried.push(at) > 4) break;
        }
      }
      return -1;
    };
    const id = find();
    this.doors.set(k, id);
    return id;
  }
  // the tree of shortest ways to a point: for every point, which one comes next on the way there
  tree(root) {
    if (this.trees.has(root)) return this.trees.get(root);
    const n = this.x.length, dist = new Float64Array(n).fill(Infinity), to = new Int32Array(n).fill(-1), heap = [[0, root]];
    dist[root] = 0;
    while (heap.length) {
      const [d, i] = heapPop(heap);
      if (d > dist[i]) continue;
      const e = this.next[i];
      for (let k = 0; k < e.length; k += 2) {
        const nd = d + e[k + 1];
        if (nd < dist[e[k]]) { dist[e[k]] = nd; to[e[k]] = i; heapPush(heap, [nd, e[k]]); }
      }
    }
    const t = { dist, to, root };
    this.trees.set(root, t);
    return t;
  }
  // The way from a to b, as points {x, z, y?}. One of the two must know its hub (a point of the network).
  way(a, b) {
    if (Math.hypot(a.x - b.x, a.z - b.z) < 22) { const l = this.leg(a, b); if (l) return l; }
    const back = b.hub == null;                          // going home: find the way out and turn it round
    const [from, goal] = back ? [b, a] : [a, b];
    // The tree leads everywhere to the hub. So: from the start towards the hub, and back out from it to the goal's own
    // nearest point, leaving out whatever the two have in common.
    const start = this.access(from.x, from.z), t = goal.hub >= 0 ? this.tree(goal.hub) : null, end = goal.y == null ? this.access(goal.x, goal.z) : goal.hub;
    if (!t || start < 0 || end < 0 || !Number.isFinite(t.dist[start]) || !Number.isFinite(t.dist[end])) return null;
    const out = [], back_ = [];
    for (let i = start; i >= 0; i = t.to[i]) out.push(i);
    for (let i = end; i >= 0; i = t.to[i]) back_.push(i);
    let meet = -1;
    while (out.length && back_.length && out.at(-1) === back_.at(-1)) { meet = out.pop(); back_.pop(); }
    const pts = [...out, meet, ...back_.reverse()].map(i => ({ x: this.x[i], z: this.z[i], y: this.y[i] ?? undefined }));
    // from the door to the network, and from the network to the spot itself, round whatever is in between
    const first = this.leg(from, pts[0]), last = this.leg(pts.at(-1), goal);
    if (!first || !last) return null;
    const all = [...first, ...pts.slice(1), ...last.slice(1)];
    return back ? all.reverse() : all;
  }
  // can someone stand here: dry, not too steep, outdoors, clear of a river?
  standable(x, z, steep = 0.9, room = 0.35) {
    if (inland(x, z) < 1.5 || heightAt(x, z) < 0.5 || slopeAt(x, z) > steep || this.inside(x, z, room)) return false;
    const rv = riverAt(x, z);
    return !(rv && rv.d < rv.w + 2);
  }
}

// ground you can cross on foot: not the sea, not a river
function dry(x, z) {
  // (asked over and over: a square 4 m across that is well above the sea and away from rivers is only looked at once)
  const k = key(Math.floor(x / 4), Math.floor(z / 4));
  let plain = DRY.get(k);
  if (plain == null) {
    const cx = (Math.floor(x / 4) + 0.5) * 4, cz = (Math.floor(z / 4) + 0.5) * 4, rv = riverAt(cx, cz);
    DRY.set(k, plain = heightAt(cx, cz) > 5 && !(rv && rv.d < rv.w + 4));
  }
  if (plain) return true;
  if (heightAt(x, z) < 0.45) return false;
  const rv = riverAt(x, z);
  return !(rv && rv.d < rv.w + 0.5);
}
const DRY = new Map();

// A way made ready to walk: a point every 2 m, `side` metres to one side (so a crowd isn't in single file),
// with the height under foot and the distance so far. Rounding a corner or keeping to one side must not take anybody
// through a wall: wherever it would (ways knows), they keep to the way as it was found.
export function makeRoute(pts, side = 0, ways = null) {
  const P = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 0.05) continue;
    const n = Math.max(1, Math.round(L / 2));
    for (let k = 0; k < n; k++) P.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, y: a.y != null && b.y != null ? a.y : null });
  }
  P.push({ x: pts[pts.length - 1].x, z: pts[pts.length - 1].z, y: pts[pts.length - 1].y ?? null });
  // round the corners off
  const n = P.length, X = P.map(p => p.x), Z = P.map(p => p.z);
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i + 1 < n; i++) { X[i] = (X[i - 1] + X[i] * 2 + X[i + 1]) / 4; Z[i] = (Z[i - 1] + Z[i] * 2 + Z[i + 1]) / 4; }
  const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), d = new Float32Array(n);
  const set = (i, s) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), l = Math.hypot(X[b] - X[a], Z[b] - Z[a]) || 1;
    s *= Math.min(1, i / 3, (n - 1 - i) / 3);                 // start and end exactly where asked
    x[i] = X[i] - ((Z[b] - Z[a]) / l) * s; z[i] = Z[i] + ((X[b] - X[a]) / l) * s;
  };
  for (let i = 0; i < n; i++) set(i, side);
  if (ways) for (let pass = 0, bad = true, kept = new Uint8Array(n); pass < 6 && bad; pass++) {
    bad = false;
    for (let i = 0; i + 1 < n; i++) {
      if (!ways.solids.crosses(x[i], z[i], x[i + 1], z[i + 1], 0.2, P[i].y)) continue;
      for (const k of [i, i + 1]) if (kept[k] < 2) { bad = true; if (++kept[k] === 1 && pass < 2) set(k, 0); else { x[k] = P[k].x; z[k] = P[k].z; kept[k] = 2; } }
    }
  }
  for (let i = 0; i < n; i++) { y[i] = P[i].y ?? (ways ? ways.solids.floor(x[i], z[i]) : walkHeight(x[i], z[i])); d[i] = i ? d[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]) : 0; }
  return { x, y, z, d, n, length: d[n - 1] };
}
// where you are after `at` metres of a route, and which way you face (written into `out`)
export function along(route, at, out) {
  const { d, n } = route;
  at = Math.max(0, Math.min(route.length, at));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m] <= at) lo = m; else hi = m; }
  const f = n > 1 ? (at - d[lo]) / Math.max(1e-6, d[hi] - d[lo]) : 0;
  out.x = route.x[lo] + (route.x[hi] - route.x[lo]) * f;
  out.y = route.y[lo] + (route.y[hi] - route.y[lo]) * f;
  out.z = route.z[lo] + (route.z[hi] - route.z[lo]) * f;
  // facing: blended with the next stretch, so people turn corners rather than snap round them
  const p = Math.max(0, lo - (f < 0.5 ? 1 : 0)), q = Math.min(n - 1, hi + (f >= 0.5 ? 1 : 0));
  out.yaw = Math.atan2(route.x[q] - route.x[p], route.z[q] - route.z[p]);
  return out;
}

function push(map, k, v) { const l = map.get(k); if (l) l.push(v); else map.set(k, [v]); }
function heapPush(h, v) {
  let i = h.push(v) - 1;
  while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
}
function heapPop(h) {
  const top = h[0], last = h.pop();
  if (h.length) {
    h[0] = last;
    for (let i = 0; ;) {
      let c = 2 * i + 1;
      if (c >= h.length) break;
      if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++;
      if (h[i][0] <= h[c][0]) break;
      [h[i], h[c]] = [h[c], h[i]]; i = c;
    }
  }
  return top;
}
