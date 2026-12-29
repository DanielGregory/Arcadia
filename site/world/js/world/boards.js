// Where the dream paintings stand: a row of boards down the seaward side of the mole, facing the walk.
// Plain numbers, no three.js: the scene draws the boards here (scene/gallery.js) and people come to look (daily.js).

export function boardsAlong(mole, { every = 3.7, side = 2.1 } = {}) {
  const out = [];
  if (!mole) return out;
  let gone = 0, next = 9;                         // (the first few metres are left clear, where the mole meets the shore)
  for (let i = 0; i + 1 < mole.length; i++) {
    const a = mole[i], b = mole[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
    for (; next < gone + len; next += every) {
      const k = next - gone, x = a.x + dx * k, z = a.z + dz * k;
      // the outer side is to the right of someone walking out; the board's face looks back across the walk
      out.push({ x: x - dz * side, z: z + dx * side, y: 1.9, yaw: Math.atan2(dz, -dx), at: { x: x + dz * 0.7, z: z - dx * 0.7 } });
    }
    gone += len;
  }
  return out.slice(0, -1);                        // the very end is kept for looking at the water
}
