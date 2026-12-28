// Corva's buildings (and the villages'), built from layout data with the architecture kit
// (architecture.js): houses of eight kinds in three sizes, coloured by their town, stamped out as instances (one draw call per
// kind and size, however many houses); a Doric temple modelled whole for each temple; the
// stairway, and the quay walls and harbour moles.

import * as THREE from "../../vendor/three.module.min.js";
import { rng } from "../world/layout.js";
import { stoneMaterial } from "./surfaces.js";
import { treeKinds } from "./foliage.js";
import { houseKit, HOUSE_SIZES, templeGeometry, buildingMaterial } from "./architecture.js";

// Place a unit box (base at y = 0) with a transform.
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
function place(mesh, i, x, y, z, rot, sx, sy, sz) {
  q.setFromAxisAngle(up, rot);
  m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  mesh.setMatrixAt(i, m4);
}

// Each town has its own character (a house's `town` comes from the layout):
//   corva    the capital: every kind, rich houses with towers and balconies, ochre and pink washes
//   harbour  the fishing towns: whitewashed, flat-roofed Cycladic cubes, blue and green shutters
//   river    the valley villages: tiled gables and hips, warm ochre and cream walls, green shutters
//   hill     the mountain village: stone-built, weathered brown-grey roofs, plain wooden shutters
// kinds: how often each kind of house appears; walls / trims / roofs: colours to pick from.
const C3 = hex => new THREE.Color(hex);
const TOWNS = {
  corva: {
    kinds: { cube: 0.26, stair: 0.1, twostorey: 0.16, lshape: 0.1, gable: 0.1, hip: 0.1, tower: 0.1, courtyard: 0.08 },
    walls: ["#f1e6cf", "#ecdcbb", "#e8d3ad", "#f0dfc0", "#e6d6bb", "#f3eadb"], trims: ["#3f6f8f", "#4f7254", "#7a3b2e", "#5a3f2a", "#2f5f6f"],
    roofs: ["#b8744c", "#ad6844", "#c48a5e", "#a05f40"],
  },
  harbour: {
    kinds: { cube: 0.4, stair: 0.2, courtyard: 0.14, twostorey: 0.1, gable: 0.08, lshape: 0.08 },
    walls: ["#f6f3ec", "#f4f1ea", "#f2efe8", "#eef0ef", "#f1ebdc"], trims: ["#2f6fa0", "#3a86a8", "#2f5f8f", "#4f8a6a", "#a83a2e"],
    roofs: ["#b8744c", "#ad6844"],
  },
  river: {
    kinds: { gable: 0.3, hip: 0.18, twostorey: 0.18, lshape: 0.16, courtyard: 0.12, cube: 0.06 },
    walls: ["#e8cf9e", "#ecdcb8", "#e6c79a", "#efe2c6", "#e2c6a8"], trims: ["#4f7254", "#5f7a3a", "#5a3f2a", "#7a3b2e"],
    roofs: ["#b8744c", "#a05f40", "#ad7450", "#c48a5e"],
  },
  hill: {
    kinds: { gable: 0.28, hip: 0.22, courtyard: 0.18, lshape: 0.14, tower: 0.08, cube: 0.1 },
    walls: ["#b9ab94", "#a99c88", "#c2b49c", "#b0a28c", "#9f937f"], trims: ["#5a3f2a", "#6b4e35", "#4a3a2c"],
    roofs: ["#8a6a58", "#7d6a5e", "#94735c", "#6f6258"],
  },
};
for (const t of Object.values(TOWNS)) for (const k of ["walls", "trims", "roofs"]) t[k] = t[k].map(C3);

function pickKind(r, town) {
  let x = r();
  for (const [k, w] of Object.entries(town.kinds)) { x -= w; if (x <= 0) return k; }
  return "cube";
}
const pickOf = (r, list) => list[Math.floor(r() * list.length)];

// options: { plaster: texture for the walls, detail: 0 (phones) or 1 }
export function makeCity(L, quality, seed = 1717, { plaster = null, detail = 1 } = {}) {
  const r = rng(seed + 1);
  const group = new THREE.Group();
  const material = buildingMaterial(plaster);                        // temples
  const houseMat = buildingMaterial(plaster, { instanced: true });   // houses, with their own colours

  // --- houses: sort them into kind x size, then one instanced mesh for each -------------------
  // Each house keeps its own proportions (a little wider or deeper, taller or lower than the
  // model), a slight turn off the line, and its town's colours for walls, shutters and roof.
  const kit = houseKit(detail);
  const buckets = {};
  for (const h of L.houses) {
    const town = TOWNS[h.town || "corva"];
    const kind = h.style && kit[h.style] && (!h.town || town.kinds[h.style]) ? h.style : pickKind(r, town);
    const area = h.w * h.d, size = area < 28 ? 0 : area < 46 ? 1 : 2;
    const S = HOUSE_SIZES[size], base = THREE.MathUtils.clamp(Math.sqrt(area / (S.w * S.d)), 0.85, 1.2);
    // a weathered house now and then: its colours a little darker
    const age = r() < 0.2 ? 0.86 + r() * 0.08 : 1;
    (buckets[`${kind}:${size}`] ||= []).push({
      h, sx: base * (0.88 + r() * 0.26), sy: base * (0.9 + r() * 0.25), sz: base * (0.88 + r() * 0.26), turn: (r() - 0.5) * 0.12,
      wall: pickOf(r, town.walls).clone().multiplyScalar(age), trim: pickOf(r, town.trims), roof: pickOf(r, town.roofs).clone().multiplyScalar(0.92 + r() * 0.12),
    });
  }
  for (const [key, list] of Object.entries(buckets)) {
    const [kind, size] = key.split(":");
    const geo = kit[kind][size].clone();
    const iWall = new Float32Array(list.length * 3), iTrim = new Float32Array(list.length * 3), iRoof = new Float32Array(list.length * 3);
    list.forEach((b, i) => { b.wall.toArray(iWall, i * 3); b.trim.toArray(iTrim, i * 3); b.roof.toArray(iRoof, i * 3); });
    geo.setAttribute("iWall", new THREE.InstancedBufferAttribute(iWall, 3));
    geo.setAttribute("iTrim", new THREE.InstancedBufferAttribute(iTrim, 3));
    geo.setAttribute("iRoof", new THREE.InstancedBufferAttribute(iRoof, 3));
    const mesh = new THREE.InstancedMesh(geo, houseMat, list.length);
    list.forEach(({ h, sx, sy, sz, turn }, i) => place(mesh, i, h.x, h.y, h.z, h.rot + turn, sx, sy, sz));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // --- temples ---------------------------------------------------------------------------------
  for (const t of L.temples) {
    const mesh = new THREE.Mesh(templeGeometry(t, detail), material);
    mesh.position.set(t.x, t.y, t.z);
    mesh.rotation.y = t.rot;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // --- stairway, quay walls, harbour moles -------------------------------------------------------
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const stairs = new THREE.InstancedMesh(box, stoneMaterial("#d2c3a6", { block: [0.9, 0.3] }), L.stairs.length);
  L.stairs.forEach((s, i) => place(stairs, i, s.x, s.y - 0.9, s.z, s.rot, 3.2, 1.2, 1.3));
  const walls = new THREE.InstancedMesh(box, stoneMaterial("#bfae90", { block: [1.9, 0.75] }), L.walls.length);
  L.walls.forEach((w, i) => place(walls, i, w.x, -3, w.z, w.rot, w.wide || 2.6, w.h + 3, w.len));
  stairs.receiveShadow = walls.receiveShadow = true;
  group.add(stairs, walls);
  // retaining walls under the terraces: stone, from below the street up to the house's floor
  const ret = L.retaining || [];
  const retaining = new THREE.InstancedMesh(box, stoneMaterial("#c4b28f"), Math.max(1, ret.length));
  ret.forEach((w, i) => place(retaining, i, w.x, w.y - 1.5, w.z, w.rot, 1.1, w.top - w.y + 1.5, w.len));
  retaining.count = ret.length;
  retaining.castShadow = retaining.receiveShadow = true;
  // sea stacks: tall broken pillars of rock in the water below the cliffs
  const rocks = L.rocks || [];
  const stackGeo = new THREE.IcosahedronGeometry(1, 4);
  const stacks = new THREE.InstancedMesh(stackGeo, stoneMaterial("#c2ad8d", { rough: true }), Math.max(1, rocks.length));
  const rp = stackGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {                            // rough them up: shoulders, clefts, a broken top
    const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i), a = Math.atan2(z, x);
    const t = (y + 1) / 2;                                         // 0 at the foot .. 1 at the top
    const cleft = 0.13 * Math.sin(a * 3 + t * 5) + 0.09 * Math.sin(a * 7 - t * 9 + 1) + 0.05 * Math.sin(a * 13 + t * 21);
    const flat = Math.hypot(x, z) || 1e-4;
    const rad = (1.05 - 0.34 * t - 0.16 * Math.pow(t, 5)) * Math.min(1, flat * 2.6) * (1 + cleft * 1.5);
    rp.setXYZ(i, (x / flat) * rad, t * (0.9 + 0.12 * Math.sin(a * 2 + 0.7) + 0.06 * Math.sin(a * 5)), (z / flat) * rad);
  }
  stacks.geometry.computeVertexNormals();
  rocks.forEach((k, i) => place(stacks, i, k.x, -10, k.z, k.rot, k.w * 1.05, k.h + 10, k.w * 0.8));
  stacks.count = rocks.length;
  stacks.castShadow = stacks.receiveShadow = true;
  group.add(retaining, stacks);

  return {
    group,
    // the materials, so AI textures can be laid on them (aiassets.js)
    materials: { houses: houseMat, temples: material, stairs: stairs.material, walls: walls.material, retaining: retaining.material },
    update(state) { material.userData.night.value = houseMat.userData.night.value = state.night; },   // windows glow as night falls
  };
}

// Corva's own trees (the layout's list), from the same kinds as the wild ones (foliage.js).
// `kinds` can be shared with the terrain's, so the season colours both.
export function makeTrees(L, kinds = treeKinds()) {
  const group = new THREE.Group(), c = new THREE.Color(), r = rng(99);
  for (const [kind, K] of Object.entries(kinds)) {
    const list = L.trees.filter(t => t.kind === kind);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(K.geo, K.mat, list.length);
    list.forEach((t, i) => {
      const [dy, sx, sy, sz] = K.fit(t.s);
      place(mesh, i, t.x, t.y + dy, t.z, r() * 6.283, sx * (0.9 + r() * 0.2), sy * (0.9 + r() * 0.25), sz * (0.9 + r() * 0.2));
      c.copy(K.base).multiplyScalar(0.8 + r() * 0.45);
      if (t.bloom) c.set(t.bloom).multiplyScalar(1.1);              // bougainvillea and oleander by the doors
      mesh.setColorAt(i, c);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
