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

// The height feet stand at: the ground, or over a river the bridge deck (1.6 m above the water, ramping down
// to the land over the last few metres of each bank). paths.js lays its paving with the same function.
export const LIFT = 0.18;
export function walkHeight(x, z) {
  const h = Math.max(heightAt(x, z), 0.05) + LIFT, rv = riverAt(x, z);
  if (!rv || rv.d > rv.w + 8) return h;
  const deck = rv.h + 1.6, f = 1 - Math.min(1, Math.max(0, (rv.d - rv.w) / 8));
  return Math.max(h, h + (deck - h) * f);
}

const key = (i, j) => i * 100003 + j;

export class Ways {
  // lines: [{ pts: [{x, z, y?}], step }]; solids: things to walk round [{ x, z, w, d, rot }]
  constructor(lines, solids = []) {
    this.x = []; this.z = []; this.y = [];     // the points (y only where a line brings its own height: the mole)
    this.next = [];                            // for each point, [neighbour, metres, neighbour, metres, ...]
    this.cells = new Map();                    // points by 12 m square, to find near ones quickly
    this.solidCells = new Map();
    this.trees = new Map();
    for (const s of solids) {
      const c = Math.cos(s.rot || 0), n = Math.sin(s.rot || 0), r = Math.hypot(s.w, s.d) / 2 + 0.6, o = { ...s, c, n };
      for (let i = Math.floor((s.x - r) / 12); i <= Math.floor((s.x + r) / 12); i++)
        for (let j = Math.floor((s.z - r) / 12); j <= Math.floor((s.z + r) / 12); j++) push(this.solidCells, key(i, j), o);
    }
    const owner = [];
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
          owner.push(li);
          push(this.cells, key(Math.floor(this.x[id] / 12), Math.floor(this.z[id] / 12)), id);
          if (last >= 0) this.join(last, id);
          last = id;
        }
      }
    });
    // where two lines meet or run close by, people can step across
    for (let i = 0; i < this.x.length; i++)
      for (const j of this.near(this.x[i], this.z[i], 7)) if (j > i && owner[j] !== owner[i]) this.join(i, j);
    this.bridgeGaps();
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
        if (part[i] >= 0) continue;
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
        let best = null;
        for (const reach of [15, 40, 90]) {
          for (const i of g) for (const j of this.near(this.x[i], this.z[i], reach)) {
            if (part[j] === part[i]) continue;
            const d = Math.hypot(this.x[i] - this.x[j], this.z[i] - this.z[j]) * (this.blocked(this.x[i], this.z[i], this.x[j], this.z[j]) ? 2 : 1);
            if (!best || d < best.d) best = { d, i, j };
          }
          if (best) break;
        }
        if (best) { this.join(best.i, best.j); joined++; }
      }
      if (!joined) return;
    }
  }
  // is (x, z) inside a building (with a margin)?
  inside(x, z, m = 0.35) {
    for (const s of this.solidCells.get(key(Math.floor(x / 12), Math.floor(z / 12))) || []) {
      if (s.soft) continue;                               // (a tree: it hides a view but nobody walks into it)
      const dx = x - s.x, dz = z - s.z;
      if (Math.abs(dx * s.c - dz * s.n) < s.d / 2 + m && Math.abs(dx * s.n + dz * s.c) < s.w / 2 + m) return true;
    }
    return false;
  }
  // can you see from one point in the air to another, or is a building in the way? (walls and roofs count, up to each
  // building's `top`; used to keep the camera's view of someone clear, and to name only people who can be seen)
  sees(a, b) {
    const n = Math.min(120, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 1.2));
    for (let i = 1; i < n; i++) {
      const f = i / n, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f;
      for (const s of this.solidCells.get(key(Math.floor(x / 12), Math.floor(z / 12))) || []) {
        if (s.top == null || y > s.top) continue;
        const dx = x - s.x, dz = z - s.z;
        if (Math.abs(dx * s.c - dz * s.n) < s.d / 2 + 0.4 && Math.abs(dx * s.n + dz * s.c) < s.w / 2 + 0.4) return false;
      }
    }
    return true;
  }
  // does the straight line between two points cross a building?
  blocked(ax, az, bx, bz) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.9);
    for (let i = 1; i < n; i++) if (this.inside(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, 0.1)) return true;
    return false;
  }
  // the point of the network to head for from (x, z): the nearest with nothing in the way
  access(x, z) {
    for (const r of [12, 30, 80]) {
      const c = this.near(x, z, r).map(id => ({ id, d: Math.hypot(this.x[id] - x, this.z[id] - z) })).sort((a, b) => a.d - b.d);
      const clear = c.slice(0, 14).find(q => !this.blocked(x, z, this.x[q.id], this.z[q.id]));
      if (clear) return clear.id;
      if (r === 80 && c.length) return c[0].id;
    }
    return -1;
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
    if (Math.hypot(a.x - b.x, a.z - b.z) < 22 && !this.blocked(a.x, a.z, b.x, b.z)) return [a, b];
    const back = b.hub == null;                          // going home: find the way out and turn it round
    const [from, goal] = back ? [b, a] : [a, b];
    const start = from.hub ?? this.access(from.x, from.z), t = goal.hub >= 0 ? this.tree(goal.hub) : null;
    if (!t || start < 0 || !Number.isFinite(t.dist[start])) return null;
    const pts = [from];
    for (let i = start; i >= 0; i = t.to[i]) pts.push({ x: this.x[i], z: this.z[i], y: this.y[i] ?? undefined });
    pts.push(goal);
    return back ? pts.reverse() : pts;
  }
  // can someone stand here: dry, not too steep, outdoors, clear of a river?
  standable(x, z, steep = 0.9) {
    if (inland(x, z) < 1.5 || heightAt(x, z) < 0.5 || slopeAt(x, z) > steep || this.inside(x, z)) return false;
    const rv = riverAt(x, z);
    return !(rv && rv.d < rv.w + 2);
  }
}

// A way made ready to walk: a point every 2 m, `side` metres to one side (so a crowd isn't in single file),
// with the height under foot and the distance so far.
export function makeRoute(pts, side = 0) {
  const P = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 0.05) continue;
    const n = Math.max(1, Math.round(L / 2));
    for (let k = 0; k < n; k++) P.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, y: a.y != null && b.y != null ? a.y : null });
  }
  P.push({ x: pts[pts.length - 1].x, z: pts[pts.length - 1].z, y: pts[pts.length - 1].y ?? null });
  // round the corners off
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i + 1 < P.length; i++) {
    P[i].x = (P[i - 1].x + P[i].x * 2 + P[i + 1].x) / 4; P[i].z = (P[i - 1].z + P[i].z * 2 + P[i + 1].z) / 4;
  }
  const n = P.length, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n), d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const s = side * Math.min(1, i / 3, (n - 1 - i) / 3);     // start and end exactly where asked
    x[i] = P[i].x - ((b.z - a.z) / l) * s; z[i] = P[i].z + ((b.x - a.x) / l) * s;
    y[i] = P[i].y ?? walkHeight(x[i], z[i]);
    d[i] = i ? d[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]) : 0;
  }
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
