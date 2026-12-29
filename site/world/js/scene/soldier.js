// A soldier and a warhorse, each at three levels of detail: close to (every strap), in the crowd, and far off.
//
// Every point knows which limb it moves with, what colours it, and who wears it, so one body serves a whole army and
// no two men beside each other need look alike: corslets of linen, leather or bronze, crests or none, beards or
// none, cloaks on some, are all chosen in the shader from a number of the man's own (scene/army.js).
//
//   part  0 body, 1 left leg, 2 right leg, 3 left arm (and shield or bow), 4 right arm, 5 the spear, 6 a sword in its place
//   role  0 its own colour, 1 the side's cloth, 2 the house's colour, 3 corslet, 4 skin, 5 the shield's painted face, 6 hair
//   kit   0 everyone, 1 spearmen, 2 archers, 3 captains, 4 bearded, 5 crested, 6 cloaked, 7 bronze corslets, 8 bareheaded archers
//   gleam how much it shines, 0 to 1

import * as THREE from "../../vendor/three.module.min.js";
import { mergeGeometries } from "../../vendor/addons/utils/BufferGeometryUtils.js";
import { sweep } from "./sculpt.js";

const BRONZE = "#94683a", IRON = "#8f8b84", WOOD = "#5f4228", LEATHER = "#5a3823";

function part(g, { part = 0, role = 0, kit = 0, gleam = 0, color = "#ffffff", at, turn, size } = {}) {
  if (at || turn || size) g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...(at || [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(turn || [0, 0, 0]))), new THREE.Vector3(...(size || [1, 1, 1]))));
  const n = g.attributes.position.count, c = new THREE.Color(color), own = new Float32Array(n * 3), tag = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { own.set([c.r, c.g, c.b], i * 3); tag.set([part, role, kit, gleam], i * 4); }
  g.deleteAttribute("uv");
  g.setAttribute("aOwn", new THREE.BufferAttribute(own, 3)); g.setAttribute("aTag", new THREE.BufferAttribute(tag, 4));
  return g;
}
// far off, three ovals are enough to say what a shape is
const few = rows => (rows.length < 4 ? rows : [rows[0], rows[rows.length >> 1], rows.at(-1)]);
const both = f => { f(1); f(-1); };

export function soldier(level) {                         // 2 close, 1 crowd, 0 far
  const P = [], add = (rows, o = {}, s = {}) => P.push(part(level ? sweep(rows, s) : sweep(few(rows), { ...s, cap: false }), o)), solid = (g, o) => P.push(part(g, o));
  const n = [4, 7, 12][level], k = [1, 1, 2][level];
  both(s => {
    const x = s * 0.1, leg = { part: s > 0 ? 1 : 2 };
    if (level) add([[x, 0.92, 0, 0.1, 0.11], [x, 0.7, 0.012, 0.078, 0.088], [x, 0.5, 0.016, 0.058, 0.062], [x, 0.36, -0.012, 0.058, 0.066], [x, 0.2, -0.004, 0.042, 0.048], [x, 0.07, 0, 0.036, 0.042]], { ...leg, role: 4 }, { n: Math.max(5, n - 3), smooth: k });
    else add([[x, 0.8, 0, 0.09, 0.09], [x, 0.03, 0, 0.045, 0.06]], { ...leg, role: 4 }, { n: 3 });
    if (level) add([[x, 0.05, -0.075, 0.032, 0.035], [x, 0.045, 0.03, 0.045, 0.045], [x, 0.028, 0.175, 0.04, 0.02]], { ...leg, color: LEATHER }, { n: Math.max(5, n - 5) });
    // greaves: bronze over the shin, open at the back
    if (level) add([[x, 0.53, 0.02, 0.066, 0.072], [x, 0.44, 0.012, 0.066, 0.074], [x, 0.3, 0, 0.06, 0.068], [x, 0.13, 0.004, 0.045, 0.054]], { ...leg, kit: 1, color: BRONZE, gleam: 0.8 }, { n: Math.max(4, n - 4), arc: [-1.9, 1.9], smooth: k });
  });
  // the tunic's skirt, hanging in folds
  add([[0, 1.0, 0, 0.165, 0.125], [0, 0.86, 0, 0.2, 0.158], [0, 0.7, 0.004, 0.232, 0.19], [0, 0.56, 0.006, 0.252, 0.212]].slice(0, level ? 4 : 4), { role: 1 }, { n: [4, 12, 24][level], ripple: level ? [level > 1 ? 9 : 5, 0.09] : null, cap: false });
  // the trunk: hips, waist, ribs, shoulders
  add([[0, 0.93, 0, 0.158, 0.12], [0, 1.02, 0, 0.152, 0.112], [0, 1.18, 0.006, 0.182, 0.128], [0, 1.32, 0.004, 0.2, 0.132], [0, 1.41, -0.004, 0.172, 0.105], [0, 1.465, -0.006, 0.075, 0.07]], { role: 3, gleam: 0.35 }, { n: [5, 8, 16][level], smooth: k });
  if (level > 1) {
    for (let i = 0; i < 13; i++) {                       // the corslet's hanging flaps, two rows of them
      const a = (i / 13) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      add([[s * 0.168, 0.985, c * 0.13, 0.036, 0.008], [s * 0.208, 0.84, c * 0.168, 0.034, 0.007]], { role: 3 }, { n: 4 });
    }
    add([[0, 0.965, 0, 0.166, 0.128], [0, 0.985, 0, 0.17, 0.13], [0, 1.01, 0, 0.164, 0.124]], { color: LEATHER }, { n: 16, cap: false });
    both(s => add([[s * 0.1, 1.28, -0.13, 0.042, 0.012], [s * 0.115, 1.41, -0.1, 0.045, 0.014], [s * 0.115, 1.452, -0.01, 0.045, 0.014], [s * 0.105, 1.41, 0.09, 0.043, 0.013], [s * 0.085, 1.27, 0.142, 0.034, 0.011]], { role: 3, gleam: 0.2 }, { n: 6, smooth: 2 }));   // the shoulder yoke, tied down in front
    both(s => solid(new THREE.SphereGeometry(0.014, 6, 4), { color: BRONZE, gleam: 1, at: [s * 0.085, 1.255, 0.15] }));
    add([[0, 1.2, 0.006, 0.187, 0.133], [0, 1.225, 0.006, 0.19, 0.136]], { role: 2 }, { n: 16, cap: false });                          // a painted band in the house's colour
    both(s => add([[s * 0.075, 1.31, 0.125, 0.06, 0.05], [s * 0.075, 1.25, 0.118, 0.05, 0.035]], { role: 3, kit: 7, gleam: 1 }, { n: 8, smooth: 2 }));   // a bronze corslet has a chest beaten into it
  }
  // neck and head
  add([[0, 1.44, -0.005, 0.058, 0.06], [0, 1.54, 0.005, 0.052, 0.056]], { role: 4 }, { n: Math.max(4, n - 4), cap: false });
  add([[0, 1.515, 0.028, 0.03, 0.03], [0, 1.545, 0.022, 0.056, 0.066], [0, 1.6, 0.012, 0.073, 0.088], [0, 1.67, 0.002, 0.08, 0.1], [0, 1.735, -0.008, 0.066, 0.08], [0, 1.77, -0.012, 0.02, 0.025]], { role: 4 }, { n: [5, 7, 14][level], smooth: k });
  if (level > 1) {
    add([[0, 1.655, 0.096, 0.01, 0.012], [0, 1.625, 0.108, 0.012, 0.016], [0, 1.603, 0.108, 0.018, 0.016], [0, 1.593, 0.098, 0.012, 0.008]], { role: 4 }, { n: 6 });
    both(s => { solid(new THREE.SphereGeometry(0.0125, 7, 5), { color: "#17100c", gleam: 0.6, at: [s * 0.031, 1.644, 0.086] }); add([[s * 0.012, 1.664, 0.099, 0.004, 0.006], [s * 0.05, 1.664, 0.084, 0.004, 0.005]], { role: 6 }, { n: 4 }); });
    add([[-0.022, 1.572, 0.088, 0.005, 0.005], [0, 1.569, 0.097, 0.006, 0.006], [0.022, 1.572, 0.088, 0.005, 0.005]], { color: "#7a4034" }, { n: 5 });
  }
  if (level) add([[0, 1.6, 0.03, 0.076, 0.078], [0, 1.555, 0.036, 0.068, 0.076], [0, 1.505, 0.046, 0.045, 0.052], [0, 1.47, 0.056, 0.014, 0.016]], { role: 6, kit: 4 }, { n: n - 1, smooth: k });
  // the helmet: a bronze bowl drawn down over the neck behind, with cheek pieces
  add([[0, 1.665, -0.006, 0.098, 0.121], [0, 1.72, -0.008, 0.095, 0.116], [0, 1.775, -0.012, 0.072, 0.088], [0, 1.808, -0.014, 0.02, 0.026]], { kit: 1, color: BRONZE, gleam: 1 }, { n: [5, 8, 16][level], smooth: k });
  if (level) add([[0, 1.67, -0.006, 0.098, 0.12], [0, 1.6, -0.018, 0.092, 0.11], [0, 1.53, -0.034, 0.1, 0.118]], { kit: 1, color: BRONZE, gleam: 1 }, { n: n, arc: [1.75, Math.PI * 2 - 1.75], smooth: k });
  if (level > 1) {
    add([[0, 1.662, -0.006, 0.104, 0.127], [0, 1.676, -0.006, 0.104, 0.127]], { kit: 1, color: "#7d5722", gleam: 0.7 }, { n: 16, cap: false });
    both(s => add([[s * 0.09, 1.665, 0.035, 0.007, 0.04], [s * 0.088, 1.6, 0.052, 0.007, 0.036], [s * 0.074, 1.545, 0.072, 0.006, 0.02]], { kit: 1, color: BRONZE, gleam: 1 }, { n: 6, smooth: 2 }));
    add([[0, 1.68, 0.118, 0.012, 0.007], [0, 1.62, 0.13, 0.008, 0.006]], { kit: 1, color: BRONZE, gleam: 1 }, { n: 5 });
  }
  // horsehair crest, for some
  add([[0, 1.775, 0.115, 0.012, 0.02], [0, 1.845, 0.07, 0.02, 0.05], [0, 1.872, -0.02, 0.024, 0.06], [0, 1.835, -0.115, 0.022, 0.055], [0, 1.73, -0.18, 0.018, 0.045], [0, 1.58, -0.205, 0.01, 0.02]], { role: 2, kit: 5 }, { n: Math.max(4, n - 4), smooth: k });
  // archers: a felt cap on some, curls on the rest
  add([[0, 1.67, -0.004, 0.092, 0.112], [0, 1.73, -0.01, 0.085, 0.1], [0, 1.795, -0.02, 0.05, 0.055], [0, 1.83, -0.012, 0.018, 0.02]], { kit: 2, color: "#8a6a48" }, { n: Math.max(5, n - 2), smooth: k });
  add([[0, 1.56, -0.05, 0.07, 0.06], [0, 1.65, -0.022, 0.092, 0.1], [0, 1.74, -0.014, 0.08, 0.098], [0, 1.79, -0.012, 0.03, 0.036]], { role: 6, kit: 8 }, { n: Math.max(5, n - 2), ripple: [7, 0.05], smooth: k });
  // the spearman's arms, bent: one through the shield's straps, one closed on the spear
  both(s => {
    const l = s > 0, arm = { part: l ? 3 : 4, kit: 1 };
    const path = l ? [[0.2, 1.39, -0.004, 0.06, 0.062], [0.255, 1.28, -0.016, 0.053, 0.055], [0.29, 1.15, -0.02, 0.043, 0.044], [0.27, 1.095, 0.08, 0.043, 0.043], [0.235, 1.09, 0.25, 0.03, 0.032]]
                   : [[-0.2, 1.39, -0.004, 0.06, 0.062], [-0.26, 1.27, -0.026, 0.053, 0.055], [-0.295, 1.14, -0.035, 0.043, 0.044], [-0.3, 1.105, 0.07, 0.043, 0.043], [-0.3, 1.115, 0.22, 0.03, 0.032]];
    add(level ? path : [path[0], path[2], path[4]], { ...arm, role: 4 }, { n: Math.max(3, n - 4), smooth: k });
    if (level > 1) { solid(new THREE.SphereGeometry(0.045, 8, 6), { ...arm, role: 4, at: [path[4][0], path[4][1], path[4][2] + 0.03], size: [0.85, 1, 1.1] }); add([[path[3][0], path[3][1], 0.1, 0.05, 0.05], [path[4][0], path[4][1], 0.2, 0.038, 0.04]], { ...arm, color: LEATHER }, { n: 8 }); }
    // the archer's: the left straight, holding the bow; the right bent to the string
    const bow = { part: l ? 3 : 4, kit: 2 }, q = l ? [[0.2, 1.39, 0, 0.06, 0.062], [0.232, 1.22, 0, 0.052, 0.054], [0.24, 1.08, 0, 0.041, 0.043], [0.242, 0.96, 0.005, 0.04, 0.042], [0.242, 0.8, 0.008, 0.028, 0.03]] : [[-0.2, 1.39, 0, 0.06, 0.062], [-0.26, 1.26, -0.01, 0.052, 0.054], [-0.3, 1.13, -0.02, 0.042, 0.044], [-0.24, 1.0, 0.03, 0.04, 0.04], [-0.17, 0.89, 0.07, 0.028, 0.03]];
    add(level ? q : [q[0], q[2], q[4]], { ...bow, role: 4 }, { n: Math.max(3, n - 4), smooth: k });
    if (level) add([[s * 0.17, 1.425, 0, 0.055, 0.075], [s * 0.225, 1.38, -0.004, 0.072, 0.078], [s * 0.262, 1.27, -0.012, 0.08, 0.082]], { part: l ? 3 : 4, role: 1 }, { n: Math.max(5, n - 2), ripple: [5, 0.08], cap: false, smooth: k });   // short sleeves
  });
  // the shield: a shallow bronze-rimmed bowl, its face painted with the house's sign (the shader paints it)
  const dish = [[0, 0.075], [0.16, 0.068], [0.3, 0.046], [0.4, 0.014], [0.445, 0]].map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  solid(new THREE.LatheGeometry(level ? dish : [dish[0], dish[4]], [6, 12, 24][level]), { part: 3, role: 5, kit: 1, gleam: 0.25, at: [0.22, 1.08, 0.31], turn: [Math.PI / 2, 0, 0] });
  if (level) solid(new THREE.TorusGeometry(0.448, 0.02, level > 1 ? 7 : 4, level > 1 ? 32 : 16), { part: 3, kit: 1, color: BRONZE, gleam: 1, at: [0.22, 1.08, 0.31] });
  // the spear: ash shaft, leaf blade, bronze butt
  add([[-0.3, 0.02, 0.25, 0.012, 0.012], [-0.3, 1.2, 0.25, 0.016, 0.016], [-0.3, 2.32, 0.25, 0.011, 0.011]], { part: 5, kit: 1, color: WOOD }, { n: level > 1 ? 7 : 3 });
  add([[-0.3, 2.28, 0.25, 0.018, 0.016], [-0.3, 2.36, 0.25, 0.014, 0.012], [-0.3, 2.43, 0.25, 0.04, 0.008], [-0.3, 2.63, 0.25, 0.002, 0.002]], { part: 5, kit: 1, color: IRON, gleam: 1 }, { n: level > 1 ? 8 : 3 });
  if (level > 1) add([[-0.3, 0.06, 0.25, 0.018, 0.018], [-0.3, -0.06, 0.25, 0.003, 0.003]], { part: 5, kit: 1, color: BRONZE, gleam: 1 }, { n: 6 });
  // the sword he draws when the spear is gone: a leaf-shaped blade, a short guard, a wooden grip
  add([[-0.3, 1.18, 0.25, 0.026, 0.007], [-0.3, 1.4, 0.25, 0.022, 0.006], [-0.3, 1.62, 0.25, 0.031, 0.006], [-0.3, 1.84, 0.25, 0.003, 0.002]], { part: 6, kit: 1, color: IRON, gleam: 1 }, { n: level > 1 ? 8 : 3 });
  if (level) { add([[-0.3, 1.02, 0.25, 0.016, 0.016], [-0.3, 1.16, 0.25, 0.014, 0.014]], { part: 6, kit: 1, color: WOOD }, { n: 5 }); add([[-0.3, 1.16, 0.25, 0.055, 0.016], [-0.3, 1.185, 0.25, 0.05, 0.014]], { part: 6, kit: 1, color: BRONZE, gleam: 1 }, { n: 6 }); }
  // the bow and its string, across the left hand; a quiver on the back
  add([[0.242, 1.0, -0.62, 0.007, 0.007], [0.242, 0.87, -0.46, 0.012, 0.014], [0.242, 0.79, -0.2, 0.014, 0.018], [0.242, 0.78, 0, 0.015, 0.02], [0.242, 0.79, 0.2, 0.014, 0.018], [0.242, 0.87, 0.46, 0.012, 0.014], [0.242, 1.0, 0.62, 0.007, 0.007]], { part: 3, kit: 2, color: "#7a4c26" }, { n: level > 1 ? 7 : 3, smooth: k });
  if (level > 1) add([[0.242, 1.0, -0.62, 0.002], [0.242, 1.0, 0.62, 0.002]], { part: 3, kit: 2, color: "#e4d8b8" }, { n: 3 });
  if (level) add([[-0.02, 0.95, -0.17, 0.045, 0.045], [-0.15, 1.42, -0.17, 0.055, 0.055]], { kit: 2, color: "#7b4322" }, { n: Math.max(5, n - 4) });
  if (level > 1) for (let i = 0; i < 5; i++) add([[-0.14 + i * 0.012 - 0.024, 1.4, -0.17 + (i % 2) * 0.025, 0.004], [-0.175 + i * 0.014 - 0.028, 1.56, -0.17 + (i % 2) * 0.025, 0.014, 0.003]], { kit: 2, color: "#ded2b4" }, { n: 4 });
  // cloaks: captains wear their house's colour, a few others the side's wool
  const cloak = [[0, 1.44, -0.02, 0.15, 0.13], [0, 1.3, -0.03, 0.235, 0.175], [0, 1.0, -0.05, 0.25, 0.2], [0, 0.7, -0.075, 0.29, 0.23], [0, 0.42, -0.1, 0.32, 0.25]];
  for (const [kit, role] of [[3, 2], [6, 1]]) add(cloak, { role, kit }, { n: [4, 9, 20][level], arc: [Math.PI * 0.62, Math.PI * 1.38], ripple: level ? [8, 0.13] : null, smooth: k });
  return mergeGeometries(P.map(g => g.toNonIndexed()));
}

export function warhorse(level) {
  const P = [], hide = { role: 1 }, dark = { color: "#1d1410" }, add = (rows, o = hide, s = {}) => P.push(part(level ? sweep(rows, s) : sweep(rows.length > 5 ? rows.filter((_, i) => i % 2 === 0 || i === rows.length - 1) : rows, { ...s, cap: false }), o));
  const n = [5, 8, 14][level], k = [1, 1, 3][level];
  // rump, barrel, chest; then the neck, then the head
  add([[0, 1.16, -0.86, 0.05, 0.06], [0, 1.19, -0.78, 0.18, 0.2], [0, 1.18, -0.58, 0.265, 0.285], [0, 1.15, -0.28, 0.255, 0.265], [0, 1.11, 0.05, 0.262, 0.285], [0, 1.13, 0.36, 0.245, 0.3], [0, 1.18, 0.58, 0.19, 0.25], [0, 1.2, 0.72, 0.08, 0.12]], hide, { n, smooth: k });
  add([[0, 1.22, 0.42, 0.15, 0.27], [0, 1.4, 0.62, 0.115, 0.215], [0, 1.6, 0.8, 0.088, 0.165], [0, 1.8, 0.94, 0.072, 0.13], [0, 1.93, 1.0, 0.062, 0.1]], hide, { n, smooth: k });
  add([[0, 1.99, 0.95, 0.045, 0.05], [0, 1.95, 1.03, 0.075, 0.1], [0, 1.86, 1.15, 0.078, 0.115], [0, 1.74, 1.29, 0.054, 0.075], [0, 1.63, 1.41, 0.046, 0.055], [0, 1.585, 1.465, 0.036, 0.04]], hide, { n, smooth: k });
  both(s => {
    const x = s * 0.155, fore = { part: s > 0 ? 1 : 2, role: 1 }, hind = { part: s > 0 ? 2 : 1, role: 1 };
    add(level ? [[x, 1.16, 0.46, 0.1, 0.16], [x, 0.9, 0.5, 0.075, 0.1], [x, 0.7, 0.53, 0.05, 0.062], [x, 0.58, 0.53, 0.047, 0.056], [x, 0.4, 0.52, 0.03, 0.036], [x, 0.17, 0.52, 0.038, 0.042], [x, 0.09, 0.55, 0.034, 0.038]] : [[x, 1.0, 0.5, 0.08, 0.1], [x, 0.03, 0.53, 0.04, 0.05]], fore, { n: Math.max(3, n - 4), smooth: Math.min(2, k) });
    add(level ? [[x, 1.2, -0.56, 0.12, 0.23], [x, 0.95, -0.56, 0.1, 0.16], [x, 0.76, -0.63, 0.062, 0.085], [x, 0.6, -0.72, 0.042, 0.06], [x, 0.4, -0.7, 0.032, 0.04], [x, 0.17, -0.67, 0.038, 0.044], [x, 0.09, -0.64, 0.034, 0.038]] : [[x, 1.05, -0.58, 0.09, 0.14], [x, 0.03, -0.65, 0.04, 0.05]], hind, { n: Math.max(3, n - 4), smooth: Math.min(2, k) });
    if (level) { add([[x, 0.1, 0.55, 0.04, 0.046], [x, 0.0, 0.575, 0.052, 0.062]], { ...fore, role: 0, ...dark }, { n: Math.max(5, n - 5) }); add([[x, 0.1, -0.64, 0.04, 0.046], [x, 0.0, -0.615, 0.052, 0.062]], { ...hind, role: 0, ...dark }, { n: Math.max(5, n - 5) }); }
    if (level) add([[s * 0.045, 1.98, 0.955, 0.024, 0.02], [s * 0.055, 2.05, 0.96, 0.022, 0.014], [s * 0.052, 2.12, 0.985, 0.003, 0.003]], hide, { n: 5 });
    if (level > 1) { P.push(part(new THREE.SphereGeometry(0.018, 8, 6), { color: "#0d0806", gleam: 1, at: [s * 0.074, 1.9, 1.13] })); add([[s * 0.05, 1.64, 1.4, 0.008], [s * 0.12, 1.55, 0.95, 0.007], [s * 0.1, 1.5, 0.45, 0.007], [s * 0.05, 1.52, 0.2, 0.007]], { color: LEATHER }, { n: 4, smooth: 3 }); }
  });
  // mane and tail, in locks
  add([[0, 2.06, 0.99, 0.016, 0.04], [0, 1.98, 0.86, 0.03, 0.075], [0, 1.8, 0.75, 0.034, 0.09], [0, 1.6, 0.56, 0.034, 0.095], [0, 1.44, 0.33, 0.02, 0.05]], dark, { n: Math.max(4, n - 4), ripple: level > 1 ? [5, 0.25] : null, smooth: k });
  add([[0, 1.3, -0.8, 0.035, 0.035], [0, 1.24, -0.95, 0.055, 0.055], [0, 0.98, -1.03, 0.08, 0.075], [0, 0.68, -1.02, 0.07, 0.07], [0, 0.45, -0.99, 0.015, 0.015]], dark, { n: Math.max(4, n - 4), ripple: level > 1 ? [6, 0.25] : null, smooth: k });
  // the saddle cloth in the house's colour, with a girth; a chest band
  add([[0, 1.145, -0.36, 0.272, 0.285], [0, 1.13, -0.1, 0.272, 0.29], [0, 1.12, 0.16, 0.275, 0.3]], { role: 2 }, { n: Math.max(5, n), arc: [-2.05, 2.05], smooth: k });
  if (level > 1) {
    add([[0, 1.118, 0.06, 0.268, 0.29], [0, 1.118, 0.1, 0.268, 0.292]], { color: LEATHER }, { n: 14, cap: false });
    add([[0, 1.8, 1.21, 0.075, 0.108], [0, 1.785, 1.23, 0.073, 0.104]], { color: LEATHER }, { n: 12, cap: false }); add([[0, 1.95, 1.05, 0.082, 0.106], [0, 1.94, 1.065, 0.082, 0.108]], { color: LEATHER }, { n: 12, cap: false });
  }
  return mergeGeometries(P.map(g => g.toNonIndexed()));
}
