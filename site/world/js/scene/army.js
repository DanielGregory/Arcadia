// The armies of a replayed battle: soldiers, horses, banners, arrows, dust and fire.
//
// A battle's record (world/v12/war.py) says only where each COMPANY was, every four seconds: its place, facing, how
// many men it had left, and what it was doing. This file turns a company into men. Each soldier has a place in the
// ranks and a turn to fall, both worked out from his number, so the whole field is a pure function of the battle's
// clock: any moment can be shown, in any order, and it always looks the same. No soldier has a name or a mind.
//
//   const army = makeArmy(quality); army.load(battle, frame, colours); army.update(t, time, camera)

import * as THREE from "../../vendor/three.module.min.js";
import { mergeGeometries } from "../../vendor/addons/utils/BufferGeometryUtils.js";
import { heightAt } from "../world/terrain.js";
import { WALL, WALK } from "../world/strongholds.js";
import { makeFlags } from "./strongholds.js";
import { soldier, warhorse } from "./soldier.js";
import { sweep } from "./sculpt.js";

const STAND = 0, MARCH = 1, SHOOT = 2, FIGHT = 3, ROUT = 4, GONE = 5, ONWALL = 6, RAM = 7;      // STATES in war.py
const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return s - Math.floor(s); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = t => t * t * (3 - 2 * t);

// --- how they move ------------------------------------------------------------------------------------------------
const HEAD = /* glsl */`
  attribute vec4 aTag; attribute vec3 aOwn, iCloth, iHouse; attribute vec4 iMove;    // what he is doing, how far through it, kit (+10 x his house's sign), a number of his own
  vec3 turnX(vec3 p, vec2 o, float a) { float s = sin(a), c = cos(a); p.yz -= o; return vec3(p.x, p.y * c - p.z * s + o.x, p.y * s + p.z * c + o.y); }
  vec3 turnZ(vec3 p, vec2 o, float a) { float s = sin(a), c = cos(a); p.xy -= o; return vec3(p.x * c - p.y * s + o.x, p.x * s + p.y * c + o.y, p.z); }
  float own(float k) { return fract(iMove.w * k); }
  // who wears this piece?
  bool worn() {
    float k = aTag.z, kit = mod(floor(iMove.z + 0.5), 10.0), bow = kit == 2.0 ? 1.0 : 0.0;
    if (k < 0.5) return true;
    if (k < 1.5) return bow == 0.0;
    if (k < 2.5) return bow == 1.0 && !(aTag.y == 0.0 && aTag.x == 0.0 && position.y > 1.6 && own(13.7) < 0.5);
    if (k < 3.5) return kit == 3.0;
    if (k < 4.5) return own(17.3) < 0.62;
    if (k < 5.5) return kit == 3.0 || (bow == 0.0 && own(23.9) < 0.4);
    if (k < 6.5) return kit != 3.0 && own(31.1) < 0.16;
    if (k < 7.5) return bow == 0.0 && own(41.7) < 0.3;
    return bow == 1.0 && own(13.7) < 0.5;
  }`;
const MAN = HEAD + /* glsl */`
  vec3 act(vec3 p, float at) {
    float pose = floor(iMove.x + 0.5), ph = iMove.y, sw = sin(ph), arm = 0.0, off = 0.0, level = 0.0, push = 0.0, lean = 0.0, leg = 0.0, bob = 0.0, tilt = 0.0, part = aTag.x, bow = mod(floor(iMove.z + 0.5), 10.0) == 2.0 ? 1.0 : 0.0;
    if (pose == 0.0) { lean = 0.02 * sin(ph); leg = 0.06; arm = 0.04 * sin(ph * 0.7); }
    else if (pose == 1.0) { leg = 0.5 * sw; arm = 0.12 * sw; off = -0.08 * sw; bob = 0.035 * abs(cos(ph)); lean = 0.05; }
    else if (pose == 2.0) { leg = 0.85 * sw; arm = 0.45 * sw - 0.2; off = -0.4 * sw * (0.3 + bow); lean = 0.24; level = 0.75; bob = 0.07 * abs(cos(ph)); }
    else if (pose == 3.0) { float hit = pow(max(0.0, sin(ph)), 5.0), wind = max(0.0, sin(ph - 1.9)); leg = 0.34 + 0.1 * hit; arm = -1.05 - 0.25 * hit + 0.35 * wind; level = 1.62; push = 0.5 * hit - 0.22 * wind; lean = 0.1 + 0.16 * hit; off = -0.12 - 0.1 * sin(ph * 0.6); }     // the spear goes in overhand
    else if (pose == 4.0) { float draw = smoothstep(0.0, 0.55, fract(ph)) * step(fract(ph), 0.9); off = -1.8; arm = -1.15 + 0.5 * draw; lean = -0.1; leg = 0.2; }
    else if (pose == 6.0) { arm = -0.35; level = 1.0; bob = 0.05 * abs(sw); lean = 0.08; }
    else if (pose == 7.0) { leg = 0.35 * sw; arm = -0.9; off = -0.9; level = 0.4; lean = 0.32; }
    else if (pose == 8.0) { off = -1.75 + 0.05 * sin(ph); tilt = 0.55; leg = 0.15; lean = -0.03; }                             // sheltering under a raised shield
    if (part == 5.0) {
      // the spear turns in the hand, and the hand goes where the arm goes
      vec2 hand = vec2(1.115, 0.25), sh = vec2(1.38, 0.0);
      p = turnX(p, hand * at, level);
      vec3 h = turnX(vec3(0.0, hand), sh, arm);
      p.yz += (h.yz - hand) * at; p.z += push * at;
    }
    else if (part == 1.0) p = pose == 6.0 ? turnX(turnZ(p, vec2(0.1, 0.9) * at, 0.42), vec2(0.9, 0.0) * at, -0.55) : turnX(p, vec2(0.9, 0.0) * at, leg);
    else if (part == 2.0) p = pose == 6.0 ? turnX(turnZ(p, vec2(-0.1, 0.9) * at, -0.42), vec2(0.9, 0.0) * at, -0.55) : turnX(p, vec2(0.9, 0.0) * at, -leg);
    else if (part == 3.0) { p = turnX(p, vec2(1.38, 0.0) * at, off); if (tilt > 0.0 && aTag.y == 5.0) p = turnX(p, vec2(1.62, 0.35) * at, tilt * 0.3); }
    else if (part == 4.0) { p = turnX(p, vec2(1.38, 0.0) * at, arm); p.z += push * 0.6 * at; }
    // below the knee, a stepping leg trails
    if ((part == 1.0 || part == 2.0) && (pose == 1.0 || pose == 2.0)) p.z -= at * max(0.0, 0.5 - position.y) * 0.35 * max(0.0, part == 1.0 ? cos(ph) : -cos(ph)) * (pose == 2.0 ? 1.8 : 1.0);
    // cloaks and skirts lift with the pace
    if (part == 0.0 && at > 0.5 && position.y < 0.95 && aTag.y > 0.5 && aTag.y < 3.5) { float low = 0.95 - position.y; p.z -= low * (aTag.z > 2.5 ? (pose == 2.0 || pose == 6.0 ? 0.9 : 0.15) : 0.0) + low * 0.35 * leg * sign(position.x) * (aTag.z > 2.5 ? 0.0 : 1.0); if (pose == 6.0 && aTag.z < 0.5) p.y += low * 0.55; }
    if (pose != 5.0) { if (part != 1.0 && part != 2.0) p = turnX(p, vec2(0.92, 0.0) * at, lean); p.y += bob * at; }
    else {                                                                                                                    // falling, and lying where he fell
      float f = clamp(ph, 0.0, 1.0), way = own(5.1) < 0.6 ? -1.0 : 1.0;
      if (part == 1.0) p = turnX(p, vec2(0.9, 0.0) * at, 0.5 * f * own(3.3)); if (part == 3.0) p = turnZ(p, vec2(0.2, 1.38) * at, 0.8 * f * own(7.9)); if (part == 4.0) p = turnZ(p, vec2(-0.2, 1.38) * at, -1.1 * f * own(9.1));
      p = turnX(p, vec2(0.1, 0.0) * at, way * 1.5 * f * f);
      p.y += 0.05 * f * at;
      if (part == 5.0) { p.x -= 0.35 * f * at; p.y = mix(p.y, 0.04, f * at); }
    }
    return p;
  }`;
const BEAST = HEAD + /* glsl */`
  vec3 act(vec3 p, float at) {
    float ph = iMove.y, go = iMove.x > 0.5 && iMove.x < 4.5 ? 1.0 : 0.0, down = iMove.x > 4.5 ? clamp(ph, 0.0, 1.0) : 0.0;
    if (aTag.x > 0.5) p = turnX(p, vec2(0.95, position.z > 0.0 ? 0.55 : -0.55) * at, go * 0.75 * sin(ph + (aTag.x > 1.5 ? 1.9 : 0.0) + (position.z > 0.0 ? 0.0 : 0.8)));
    if (down < 0.01) { p = turnX(p, vec2(1.0, 0.0) * at, go * 0.07 * sin(ph + 1.0)); p.y += go * 0.1 * abs(sin(ph)) * at; }
    else p = turnZ(p, vec2(0.0, 0.25) * at, 1.5 * down);
    return p;
  }`;

// each house's sign, painted on its shields: ivory on the house's colour, inside a ring (q: across the shield, -1..1)
const PAINT = /* glsl */`
  float sign_(vec2 q, float id) {
    float r = length(q), a = atan(q.x, q.y), e = 0.03;
    float inside = 0.0;
    if (id < 0.5) inside = step(0.0, cos(a * 8.0) * 0.16 + 0.36 - r);                                                                        // a sun
    else if (id < 1.5) { vec2 w = vec2(q.x, q.y * 1.0); float f = 0.09 * sin(q.x * 11.0); inside = r < 0.62 ? max(max(step(abs(q.y - 0.26 - f), 0.065), step(abs(q.y - f), 0.065)), step(abs(q.y + 0.26 - f), 0.065)) : 0.0; }      // three waves
    else if (id < 2.5) { float l = abs(q.x) - 0.17 * (1.0 - pow(abs(fract((q.y + 0.6) * 2.4) * 2.0 - 1.0), 1.5)); inside = abs(q.y) < 0.6 ? max(step(l, 0.0) * step(0.035, abs(q.x)), step(abs(q.x), 0.018)) : 0.0; }                   // an olive spray
    else if (id < 3.5) inside = step(r, 0.52) * step(0.42, length(q - vec2(0.2, 0.12)));                                                        // a crescent
    else if (id < 4.5) inside = max(step(abs(length(q - vec2(0.0, 0.0)) - 0.42), 0.06), max(step(abs(q.x), 0.05), step(abs(q.y), 0.05)) * step(r, 0.42));                     // a wheel
    else if (id < 5.5) inside = step(abs(q.y + abs(q.x) * 0.95 - 0.28), 0.11) * step(r, 0.72) + step(abs(q.y + abs(q.x) * 0.95 + 0.12), 0.08) * step(r, 0.72);                  // two chevrons
    else if (id < 6.5) inside = max(step(abs(q.x), 0.045) * step(abs(q.y), 0.5), max(step(abs(q.y - 0.34), 0.045) * step(abs(q.x), 0.46), step(length(vec2(abs(q.x) - 0.42, q.y - 0.08)), 0.15) * step(q.y, 0.1)));    // a balance
    else if (id < 7.5) inside = step(abs(q.x - 0.2 * sin(q.y * 7.0)), 0.075) * step(abs(q.y), 0.58);                                              // a serpent
    else if (id < 8.5) { vec2 w = vec2(abs(q.x), q.y); inside = max(step(length(q - vec2(0.0, -0.22)), 0.2), step(abs(length(w - vec2(0.3, 0.06)) - 0.26), 0.055) * step(-0.05, w.x) * step(-0.2, w.y)); }                            // a ram's horns
    else inside = step(r, 0.2 + 0.36 * pow(abs(cos(a * 2.5)), 0.7));                                                                        // a flower
    return clamp(inside, 0.0, 1.0);
  }`;
function troop(geo, count, move) {
  const inst = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(count * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const iMove = inst(4), iCloth = inst(3), iHouse = inst(3), man = move === MAN;
  geo.setAttribute("iMove", iMove); geo.setAttribute("iCloth", iCloth); geo.setAttribute("iHouse", iHouse);
  const patch = (sh, colour) => {
    sh.vertexShader = move + (colour ? "\nvarying vec3 vCol, vPaint; varying float vGleam;\n" : "\n") + sh.vertexShader.replace("#include <beginnormal_vertex>", "vec3 objectNormal = act(normal, 0.0);")
      .replace("#include <begin_vertex>", `vec3 transformed = act(position, 1.0);
        ${man ? "if (!worn()) transformed = vec3(0.0);" : ""}
        ${colour ? `float role = aTag.y; vGleam = aTag.w; vPaint = vec3(0.0, 0.0, -1.0);
        vec3 skin = mix(vec3(0.52, 0.29, 0.17), vec3(0.24, 0.12, 0.065), own(11.3));
        // corslets: linen, leather or bronze, each a little worn in its own way
        vec3 mail = own(41.7) < 0.3 ? vec3(0.42, 0.24, 0.075) : own(41.7) < 0.55 ? vec3(0.16, 0.075, 0.035) : vec3(0.60, 0.51, 0.35);
        if (role == 3.0) vGleam = own(41.7) < 0.3 ? 0.9 : 0.12;
        vCol = role < 0.5 ? aOwn : role < 1.5 ? iCloth * (0.72 + 0.5 * own(7.7)) : role < 2.5 ? iHouse : role < 3.5 ? mail * (0.8 + 0.35 * own(19.1)) : role < 4.5 ? skin : role < 5.5 ? iHouse * (0.8 + 0.4 * own(29.3)) : mix(vec3(0.03, 0.018, 0.01), vec3(0.16, 0.08, 0.035), own(37.1) * own(37.1));
        if (role == 5.0) vPaint = vec3((position.x - 0.22) / 0.445, (position.y - 1.08) / 0.445, floor(iMove.z / 10.0));
        // grime, from the ground up
        ${man ? "vCol *= mix(0.62, 1.0, smoothstep(0.0, 0.9, position.y));" : "vCol *= mix(0.55, 1.0, smoothstep(0.1, 1.1, position.y));"}` : ""}`);
    if (colour) sh.fragmentShader = "varying vec3 vCol, vPaint; varying float vGleam;\n" + PAINT + "\n" + sh.fragmentShader
      .replace("#include <color_fragment>", `diffuseColor.rgb = vCol;
        if (vPaint.z >= 0.0) { float r = length(vPaint.xy); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.62, 0.46), max(sign_(vPaint.xy, vPaint.z), step(abs(r - 0.86), 0.035))); }`)
      .replace("#include <opaque_fragment>", `
        #if NUM_DIR_LIGHTS > 0
        { // bronze and iron catch the sun, and pick up a little of the sky at their edges
          vec3 V = normalize(vViewPosition), H = normalize(directionalLights[0].direction + V), N_ = normalize(normal);
          float s = pow(max(dot(N_, H), 0.0), 38.0) * 1.5 + pow(max(dot(N_, H), 0.0), 7.0) * 0.22, rim = pow(1.0 - max(dot(N_, V), 0.0), 3.0) * 0.18;
          outgoingLight += vGleam * (s * directionalLights[0].color * 0.36 + rim * ambientLightColor) * mix(vec3(1.0), vCol * 2.6, 0.75);
        }
        #endif
        #include <opaque_fragment>`);
  };
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => patch(sh, true);
  mat.customProgramCacheKey = () => (man ? "army-man" : "army-horse");
  const mesh = new THREE.InstancedMesh(geo, mat, count), M = mesh.instanceMatrix.array;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mesh.customDepthMaterial.onBeforeCompile = sh => patch(sh, false);
  mesh.customDepthMaterial.customProgramCacheKey = () => (man ? "army-man-depth" : "army-horse-depth");
  mesh.castShadow = true; mesh.frustumCulled = false; mesh.count = 0;
  return {
    mesh, count, n: 0,
    put(x, y, z, yaw, s, pose, ph, kit, seed, cloth, house) {
      if (this.n >= count) return;
      const i = this.n++, k = i * 16, c = Math.cos(yaw) * s, q = Math.sin(yaw) * s;
      M[k] = c; M[k + 1] = 0; M[k + 2] = -q; M[k + 3] = 0; M[k + 4] = 0; M[k + 5] = s; M[k + 6] = 0; M[k + 7] = 0; M[k + 8] = q; M[k + 9] = 0; M[k + 10] = c; M[k + 11] = 0; M[k + 12] = x; M[k + 13] = y; M[k + 14] = z; M[k + 15] = 1;
      const m = iMove.array, o = i * 4; m[o] = pose; m[o + 1] = ph; m[o + 2] = kit; m[o + 3] = seed;
      iCloth.array[i * 3] = cloth[0]; iCloth.array[i * 3 + 1] = cloth[1]; iCloth.array[i * 3 + 2] = cloth[2]; iHouse.array[i * 3] = house[0]; iHouse.array[i * 3 + 1] = house[1]; iHouse.array[i * 3 + 2] = house[2];
    },
    done() { mesh.count = this.n; this.n = 0; for (const a of [mesh.instanceMatrix, iMove, iCloth, iHouse]) a.needsUpdate = true; },
  };
}

// soft puffs (dust, smoke) and flames: points whose place, size and strength are set every frame
function puffs(count, additive) {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,.9)"); r.addColorStop(0.45, "rgba(255,255,255,.42)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(count * 3), look = new Float32Array(count * 2), col = new Float32Array(count * 3);
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("look", new THREE.BufferAttribute(look, 2)); geo.setAttribute("tint", new THREE.BufferAttribute(col, 3));
  const u = { map: { value: new THREE.CanvasTexture(c) }, scale: { value: 900 }, light: { value: 1 } };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `attribute vec2 look; attribute vec3 tint; uniform float scale; varying float vA; varying vec3 vC;
      void main() { vA = look.y; vC = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(700.0, look.x * scale / -mv.z); vA *= smoothstep(${additive ? "1.0, 6.0" : "7.0, 24.0"}, -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; uniform float light; varying float vA; varying vec3 vC;
      void main() { float a = texture2D(map, gl_PointCoord).a * vA${additive ? "" : " * smoothstep(0.98, 0.5, gl_PointCoord.y)"}; if (a < 0.004) discard; gl_FragColor = vec4(vC * light, a); }`,
  }));
  points.frustumCulled = false; points.renderOrder = additive ? 6 : 5;
  let n = 0;
  return { points, u, put(x, y, z, size, a, cr, cg, cb) { if (n >= count) return; pos.set([x, y, z], n * 3); look[n * 2] = size; look[n * 2 + 1] = a; col.set([cr, cg, cb], n * 3); n++; },
           done() { geo.setDrawRange(0, n); n = 0; for (const k of ["position", "look", "tint"]) geo.attributes[k].needsUpdate = true; } };
}

// --- the field ----------------------------------------------------------------------------------------------------
export function makeArmy({ shadows = true, near = 150 } = {}) {
  const group = new THREE.Group(), MAX = 4200;
  const men = troop(soldier(0), MAX, MAN), crowd = troop(soldier(1), near * 4, MAN), fineMen = troop(soldier(2), near, MAN);
  const horses = troop(warhorse(0), 520, BEAST), crowdHorses = troop(warhorse(1), near * 2, BEAST), fineHorses = troop(warhorse(2), Math.ceil(near / 4), BEAST);
  if (!shadows) for (const t of [men, crowd, fineMen, horses, crowdHorses, fineHorses]) t.mesh.castShadow = false;
  const flags = makeFlags(60), dust = puffs(1100, false), fire = puffs(500, true);
  const shaft = new THREE.CylinderGeometry(0.022, 0.022, 0.95, 3).rotateX(Math.PI / 2), arrows = new THREE.InstancedMesh(shaft, new THREE.MeshLambertMaterial({ color: "#3a2a1c" }), 900);
  arrows.frustumCulled = false;
  const ladderGeo = mergeGeometries([[-0.28, 0], [0.28, 0]].map(([x]) => new THREE.CylinderGeometry(0.04, 0.05, 9.2, 6).translate(x, 4.6, 0)).concat(Array.from({ length: 17 }, (_, i) => new THREE.CylinderGeometry(0.022, 0.022, 0.6, 5).rotateZ(Math.PI / 2).translate(0, 0.4 + i * 0.53, 0))));
  const ladders = new THREE.InstancedMesh(ladderGeo, new THREE.MeshLambertMaterial({ color: "#7a5636" }), 24);
  ladders.frustumCulled = false;
  // the ram: a trunk shod with bronze, slung on ropes under a hide-covered roof that rolls on six wheels
  const timber = new THREE.MeshLambertMaterial({ color: "#54391f" }), ram = new THREE.Group(), shed = [], slope = 0.85;
  for (const z of [-3.4, -1.1, 1.2, 3.4]) for (const x of [-1, 1]) { shed.push(new THREE.BoxGeometry(0.17, 2.5, 0.17).translate(x * 1.55, 1.55, z)); shed.push(new THREE.BoxGeometry(2.2, 0.15, 0.15).rotateZ(-x * slope).translate(x * 0.78, 3.6, z)); }
  for (const x of [-1, 1]) { shed.push(new THREE.BoxGeometry(0.2, 0.2, 7.2).translate(x * 1.55, 2.78, 0), new THREE.BoxGeometry(0.2, 0.2, 7.2).translate(x * 1.55, 0.6, 0)); for (const z of [-2.7, 0, 2.7]) shed.push(new THREE.CylinderGeometry(0.52, 0.52, 0.16, 14).rotateZ(Math.PI / 2).translate(x * 1.82, 0.52, z)); }
  const hides = []; for (const x of [-1, 1]) for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) hides.push(new THREE.BoxGeometry(1.35, 0.07, 1.62).rotateZ(-x * (slope + (j ? 0.03 : 0))).rotateY(Math.sin(i * 7 + j * 3 + x) * 0.05).translate(x * (0.48 + j * 0.76), 4.03 - j * 0.86, -3.05 + i * 1.52));
  const trunk = new THREE.Group();
  trunk.add(new THREE.Mesh(sweep([[0, 0, -3.8, 0.27, 0.27], [0, 0.02, -1, 0.31, 0.31], [0, 0, 2, 0.3, 0.3], [0, 0, 4, 0.31, 0.31]], { n: 12, smooth: 3 }), timber),
            new THREE.Mesh(sweep([[0, 0, 3.7, 0.35, 0.35], [0, 0, 4.2, 0.36, 0.36], [0, -0.02, 4.55, 0.27, 0.3], [0, -0.04, 4.85, 0.16, 0.2], [0, -0.04, 4.95, 0.05, 0.06]], { n: 14, smooth: 2 }), new THREE.MeshPhongMaterial({ color: "#8a6229", specular: "#6d5530", shininess: 40 })));
  trunk.position.y = 1.45;
  const roof = new THREE.Mesh(mergeGeometries(hides), new THREE.MeshLambertMaterial({ color: "#7a5f45" }));
  ram.add(new THREE.Mesh(mergeGeometries(shed), timber), roof, trunk);
  ram.traverse(m => { m.castShadow = true; });
  // tents behind the lines
  const tentShape = new THREE.BufferGeometry(), W2 = 1.9, L2 = 2.6, H2 = 2.3, tv = [], quad = (a, b, c, d) => tv.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < 4; i++) for (const x of [1, -1]) for (let j = 0; j < 3; j++) {                 // the cloth sags between ridge and pegs
    const at = (u, v) => [x * W2 * u, H2 * (1 - u) - 0.42 * Math.sin(Math.PI * u) - 0.12 * Math.sin(Math.PI * v), (v * 2 - 1) * L2];
    quad(at(j / 3, i / 4), at((j + 1) / 3, i / 4), at((j + 1) / 3, (i + 1) / 4), at(j / 3, (i + 1) / 4));
  }
  tv.push(0, H2, -L2, W2, 0, -L2, -W2, 0, -L2, 0, H2, L2, 0.25, 0, L2 + 0.1, W2, 0, L2, 0, H2, L2, -W2, 0, L2, -0.7, 0, L2 + 0.5);
  tentShape.setAttribute("position", new THREE.Float32BufferAttribute(tv, 3)); tentShape.computeVertexNormals();
  const tents = new THREE.InstancedMesh(tentShape, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 120);
  tents.setColorAt(0, new THREE.Color()); tents.frustumCulled = false; tents.castShadow = tents.receiveShadow = true;
  group.add(tents);
  group.add(men.mesh, crowd.mesh, fineMen.mesh, horses.mesh, crowdHorses.mesh, fineHorses.mesh, flags.group, dust.points, fire.points, arrows, ladders, ram);
  group.visible = false;

  let mid = 130, reach = 42;                                          // how near a man must be to be drawn in detail: drawn in when there are too many
  let B = null, F = null, C = [], ground = null, storm = false, floor = 0;
  const SIZE = 640, STEP = 5, G = SIZE / STEP + 1;
  const high = (a, b) => {                               // the ground under the battle, read once from the island
    const x = clamp((a + SIZE / 2) / STEP, 0, G - 1.001), y = clamp((b + SIZE / 2) / STEP, 0, G - 1.001), i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * G + i;
    return (ground[k] * (1 - u) + ground[k + 1] * u) * (1 - v) + (ground[k + G] * (1 - u) + ground[k + G + 1] * u) * v;
  };
  const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  // a house's bright map colour as something a dyer or a shield painter could make
  const dyed = hex => { const [r, g, b] = rgb(hex), l = r * 0.3 + g * 0.55 + b * 0.15; return [r, g, b].map(v => (v * 0.68 + l * 0.32) * 0.62); };
  // the side's cloth: undyed wool for the attackers, madder red for the defenders, so the two can be told apart
  const CLOTH = [rgb("#d8cba8"), rgb("#7c2f22")], HIDES = ["#5a3a24", "#3a2618", "#7a5432", "#8f8478", "#2a211b"].map(rgb);

  function load(battle, frame, colours) {
    B = battle; F = frame; storm = battle.kind === "storm";
    ground = new Float32Array(G * G);
    const q = {};
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { F.to(i * STEP - SIZE / 2, j * STEP - SIZE / 2, q); ground[j * G + i] = heightAt(q.x, q.z); }
    floor = high(0, 0);
    C = battle.companies.map((c, id) => {
      const wide = c.arm === "horse" ? 9 : c.arm === "bows" ? 14 : 16, gap = c.arm === "horse" ? 2.2 : c.arm === "bows" ? 1.4 : 1.02, rank = c.arm === "horse" ? 3.4 : 1.45, rows = Math.ceil(c.men / wide);
      const path = c.path, dead = [];
      for (let k = 0; k + 1 < path.length; k++) for (let m = path[k][3]; m > path[k + 1][3]; m--) dead.push((k + (path[k][3] - m + 0.5) / (path[k][3] - path[k + 1][3])) * battle.every);
      // whose turn it is to fall: anyone's, but the front ranks more often, and the captain last
      const order = Array.from({ length: c.men }, (_, i) => ({ i, w: hash(id * 31 + i, 3) + 0.35 * Math.floor(i / wide) / rows + (i === (wide >> 1) ? 9 : 0) })).sort((a, b) => a.w - b.w);
      const falls = new Float32Array(c.men).fill(1e9);
      dead.forEach((t, n) => { if (order[n]) falls[order[n].i] = t; });
      const rout = path.findIndex(p => p[4] === ROUT), house = dyed(colours[c.house] || "#888888");
      return { ...c, sign: c.house, id, wide, gap, rank, rows, falls, fell: [], routAt: rout < 0 ? 1e9 : rout * battle.every, house, colour: colours[c.house] || "#888888", flag: new THREE.Color(...house), ram: path.some(p => p[4] === RAM),
               cloth: CLOTH[c.side], now: { x: 0, y: 0, face: 0, state: GONE, loose: 0, fight: 0, run: 0, wall: 0, men: c.men } };
    });
    // the attackers' camp (and, on an open field, the defenders' too)
    let nt = 0; const cc = new THREE.Color(), q2 = {};
    if (battle.kind !== "raid") for (const s of storm ? [-1] : [-1, 1]) for (let i = 0; i < 44; i++) {
      const a = ((i % 11) - 5) * 9.5 + (hash(i, 1) - 0.5) * 4, b = s * (storm ? 186 : 176) + s * Math.floor(i / 11) * 11 + (hash(i, 2) - 0.5) * 3;
      F.to(a, b, q2);
      if (heightAt(q2.x, q2.z) < 3) continue;
      const slope = Math.abs(high(a + 3, b) - high(a - 3, b)) + Math.abs(high(a, b + 3) - high(a, b - 3));
      if (slope > 3) continue;
      const big = i === 16 ? 1.8 : 0.85 + hash(i, 4) * 0.35;
      tents.setMatrixAt(nt, new THREE.Matrix4().compose(new THREE.Vector3(q2.x, high(a, b) - 0.12, q2.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), F.yaw + (s < 0 ? 0 : Math.PI) + (hash(i, 3) - 0.5) * 0.4), new THREE.Vector3(big, big, big)));
      tents.setColorAt(nt++, i === 16 ? cc.setRGB(...dyed(colours[s < 0 ? battle.attacker : battle.defender])) : cc.set(["#cfc0a0", "#bda988", "#d8ccb2", "#a8957a"][i % 4]));
    }
    tents.count = nt; tents.instanceMatrix.needsUpdate = true; tents.instanceColor.needsUpdate = true;
    group.visible = true;
  }
  function unload() { group.visible = false; B = null; C = []; }

  // where a company is at time t, between the places in the record
  function sample(c, t, o) {
    const p = c.path, k = clamp(t / B.every, 0, p.length - 1.0001), i = Math.floor(k), f = k - i, a = p[i], b = p[Math.min(i + 1, p.length - 1)];
    o.x = a[0] + (b[0] - a[0]) * f; o.y = a[1] + (b[1] - a[1]) * f;
    o.face = a[2] + Math.atan2(Math.sin(b[2] - a[2]), Math.cos(b[2] - a[2])) * f;
    o.men = a[3] + (b[3] - a[3]) * f;
    o.state = a[4]; o.pace = Math.hypot(b[0] - a[0], b[1] - a[1]) / B.every;
    const w = s => (a[4] === s ? 1 - f : 0) + (b[4] === s ? f : 0);
    o.fight = w(FIGHT); o.wall = w(ONWALL); o.loose = o.fight * 0.6;
    return o;
  }
  // where a man of it stands: his place in the ranks, loosened by fighting, scattered by running
  function stand(c, i, t, o, out) {
    const col = i % c.wide, row = Math.floor(i / c.wide), h1 = hash(c.id * 57 + i, 1) - 0.5, h2 = hash(c.id * 57 + i, 2) - 0.5;
    if (o.wall > 0.5) {                                  // along the battlements, two deep
      const a = Math.atan2(o.x, o.y) + ((Math.floor(i / 2) - c.men / 4) * 1.15) / WALL, r = WALL + 0.3 - (i % 2) * 1.0;
      out.x = Math.sin(a) * r; out.y = Math.cos(a) * r; out.up = floor + WALK; out.face = a;
      return out;
    }
    let u = (col - (c.wide - 1) / 2) * c.gap, v = ((c.rows - 1) / 2 - row) * c.rank;
    if (c.ram && t < c.routAt) { u = (i % 2 ? 1 : -1) * (i < 28 ? 0.72 : 2.5 + 0.9 * (Math.floor(i / 2) % 2)); v = i < 28 ? (Math.floor(i / 2) / 14 - 0.5) * 6.4 : (Math.floor((i - 28) / 4) / 14 - 0.62) * 13; }
    const l = o.loose;
    u += h1 * (0.35 + 3.2 * l) + Math.sin(t * 0.9 + h1 * 40) * 0.55 * l; v += h2 * (0.3 + 2.8 * l) + (Math.sin(t * 0.7 + h2 * 50) * 0.9 + 1.2) * l;
    if (t > c.routAt) { const far = Math.min(16, (t - c.routAt) * 0.75); u += h1 * far * 2.4; v += h2 * far * 2.4; }
    const s = Math.sin(o.face), k = Math.cos(o.face);
    out.x = o.x + u * k + v * s; out.y = o.y - u * s + v * k; out.face = o.face + h1 * 0.7 * l;
    out.up = high(out.x, out.y);
    if (storm) {                                          // nobody walks through the wall: on it, or in by the gate
      const d = Math.hypot(out.x, out.y);
      if (d > WALL - 2.6 && d < WALL + 2.4 && Math.abs(out.x) > 2.6) { const to = Math.hypot(o.x, o.y) > WALL ? WALL + 2.4 : WALL - 2.6; if (out.y < -WALL * 0.8 && Math.abs(o.x) < 4 && o.y < 0) out.x = clamp(out.x, -2.6, 2.6); else { out.x *= to / d; out.y *= to / d; } }
    }
    return out;
  }

  const o = {}, s = {}, w = {}, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), D = new THREE.Vector3(), LOOK = new THREE.Vector3(), crowdAt = new Uint16Array(260), ONE = new THREE.Vector3(1, 1, 1), FRONT = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
  function update(t, time, camera, state) {
    if (!B) return;
    flags.time.value = time;
    const cam = camera.position, light = 0.2 + 0.8 * state.sunUp, scale = innerHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    let nf = 0, na = 0, nl = 0;
    ram.visible = false;
    camera.getWorldDirection(LOOK);
    crowdAt.fill(0);
    const across = Math.tan((camera.fov * Math.PI) / 360), seen = Math.cos(Math.min(1.5, Math.atan(across * Math.hypot(1, camera.aspect)) + 0.16));
    for (const c of C) sample(c, t, c.now);
    for (const c of C) {
      const n = c.now, fled = t > c.routAt, wide = c.wide;
      const here = n.state !== GONE;
      const kit = c.arm === "bows" ? 2 : 1;
      const climbs = storm && c.side === 0 && !c.ram && !fled && n.fight > 0.3 && n.wall < 0.1 && Math.hypot(n.x, n.y) > WALL + 1 ? Math.atan2(n.x, n.y) : null;
      for (let i = 0; i < c.men; i++) {
        const dies = c.falls[i], dead = t > dies;
        if (!dead && !here) continue;
        let q;
        if (dead) q = c.fell[i] ||= (sample(c, dies, o), o.loose = Math.max(o.loose, 0.4), stand(c, i, dies, o, {}));       // he lies where he fell
        else q = stand(c, i, t, n, s);
        const up = climbs != null && !dead && i < 9 && i !== (wide >> 1) ? (t / 9 + hash(i, c.id)) % 1 : -1;       // on one of the three ladders
        if (up >= 0) { const a = climbs + [-4, 0, 4][i % 3] / WALL, r = WALL + 4.75 - up * 2.75; q.x = Math.sin(a) * r; q.y = Math.cos(a) * r; q.up = high(q.x, q.y) + up * 7; q.face = a + Math.PI; }
        F.to(q.x, q.y, w);
        const d = Math.hypot(w.x - cam.x, q.up - cam.y, w.z - cam.z), id = c.id * 211 + i, h = hash(id, 7), yaw = F.yaw + q.face, size = 0.98 + h * 0.1;
        const captain = c.captain != null && i === (wide >> 1), k = (captain ? 3 : kit) + 10 * ((c.sign - 1) % 10);
        if (d > 1400) continue;
        // out of sight men are left out, except near by, where one's shadow may still reach into the picture
        const ahead = (w.x - cam.x) * LOOK.x + (q.up + 1 - cam.y) * LOOK.y + (w.z - cam.z) * LOOK.z;
        if (d > 14 && ahead < d * seen) continue;
        if (d < 130) crowdAt[Math.floor(d * 2)]++;
        const M = d < reach && fineMen.n < near ? fineMen : d < mid && crowd.n < crowd.count ? crowd : men;
        let pose = 0, ph = h * 6.28;
        if (dead) { pose = 5; ph = (t - dies) / 0.8; }
        else if (c.ram && !fled && n.state === RAM) { pose = 7; ph = t * 2.2; }
        else if (n.state === SHOOT || (n.wall > 0.5 && kit === 2)) { pose = kit === 2 ? 4 : 3; ph = kit === 2 ? t / 4.4 + h : t * 3 + h * 6; }
        else if (n.fight > 0.4 || (n.wall > 0.5 && t > 40)) { const front = i < wide * 2 || h > 0.5; pose = front ? 3 : 0; ph = t * (3.2 + h * 2) + h * 20; }
        else if (n.pace > 0.35) { pose = n.pace > 2.4 ? 2 : 1; ph = (t * Math.max(n.pace, 1)) / (pose === 2 ? 0.42 : 0.27) + h * (fled ? 6 : 0.7); }
        if (up >= 0) { pose = 7; ph = t * 3 + i; }
        else if (climbs != null && !dead && h < 0.7) { pose = 8; ph = t + h * 9; }
        if (c.arm === "horse") {
          const H = d < reach && fineHorses.n < fineHorses.count ? fineHorses : d < mid && crowdHorses.n < crowdHorses.count ? crowdHorses : horses, go = n.fight > 0.4 ? 0.9 : n.pace;
          H.put(w.x, q.up, w.z, yaw, size, dead ? 5 : go > 0.35 ? 1 : 0, dead ? (t - dies) / 0.9 : t * (2.5 + go * 1.5) + h * 6, 0, h, HIDES[Math.floor(h * HIDES.length)], c.house);
          if (dead) { const e = Math.min(1, (t - dies) / 0.8); M.put(w.x + Math.cos(yaw) * 1.2 * e, q.up + (1 - e) * 0.6, w.z - Math.sin(yaw) * 1.2 * e, yaw, size, 5, e, k, h, c.cloth, c.house); }
          else M.put(w.x, q.up + 0.62 + (go > 0.35 ? 0.1 * Math.abs(Math.sin(t * (2.5 + go * 1.5) + h * 6)) : 0), w.z, yaw, size, 6, t * 5 + h * 9, k, h, c.cloth, c.house);
        } else M.put(w.x, q.up, w.z, yaw, size, pose, ph, k, h, c.cloth, c.house);
      }
      if (!here) continue;
      // its banner, beside the captain's place
      if (!fled || t - c.routAt < 3) { sample(c, t, o); stand(c, Math.min(c.men - 1, (wide >> 1) + 1), t, n, s); F.to(s.x, s.y, w); flags.set(nf++, w.x, s.up + (c.arm === "horse" ? 0.7 : 0), w.z, Math.PI * 0.25 + 0.2 * Math.sin(time * 0.3), 1.15, c.flag); }
      // arrows: each archer looses one every four seconds or so
      if (c.arm === "bows" && (n.state === SHOOT || n.wall > 0.5)) {
        let e = null, best = 1e9;
        for (const q of C) if (q.side !== c.side && q.now.state !== GONE && q.now.state !== ROUT) { const d = Math.hypot(q.now.x - n.x, q.now.y - n.y); if (d < best) { best = d; e = q; } }
        if (e && best < 100) for (let i = 0; i < n.men && na < 900; i++) {
          const beat = t / 4.4 + hash(c.id * 211 + i, 7), fly = (0.7 + best / 42) / 4.4, age = (beat - Math.floor(beat) - 0.1 + 1) % 1;       // (his bow is loosed as the pose lets go)
          if (age > fly) continue;
          const f = age / fly, shot = Math.floor(beat - 0.1), a = stand(c, i, t, n, s), ax = a.x, ay = a.y, au = a.up + 1.5;
          const ex = e.now.x + (hash(i, shot) - 0.5) * 13, ey = e.now.y + (hash(shot, i + 9) - 0.5) * 9, eu = high(ex, ey) + (e.now.wall > 0.5 ? WALK : 0) + 0.4, arc = 2 + best * 0.17;
          const at = k => { F.to(ax + (ex - ax) * k, ay + (ey - ay) * k, w); return [w.x, au + (eu - au) * k + arc * 4 * k * (1 - k), w.z]; };
          const p = at(f), q = at(Math.min(1.02, f + 0.02));
          D.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
          arrows.setMatrixAt(na++, M4.compose(V.set(...p), Q.setFromUnitVectors(FRONT, D), ONE));
        }
      }
      if (c.ram && t < c.routAt && here) {
        F.to(n.x, n.y, w); ram.visible = true;
        const swing = n.state === RAM ? 0.9 * Math.pow(Math.max(0, Math.sin(t * 2.2)), 3) - 0.5 : 0;
        ram.position.set(w.x, high(n.x, n.y) - 0.02, w.z); trunk.position.z = swing; ram.rotation.y = F.yaw + n.face;
      }
      // ladders, wherever foot soldiers are fighting at the foot of the wall
      if (storm && c.side === 0 && !c.ram && n.fight > 0.3 && Math.hypot(n.x, n.y) > WALL + 1) for (const q of [-4, 0, 4]) {
        const a = Math.atan2(n.x, n.y) + q / WALL, x = Math.sin(a) * (WALL + 4.7), y = Math.cos(a) * (WALL + 4.7);
        F.to(x, y, w);
        M4.compose(V.set(w.x, high(x, y), w.z), Q.setFromAxisAngle(UP, F.yaw + a + Math.PI).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.36)), ONE);
        if (nl < 24) ladders.setMatrixAt(nl++, M4);
      }
      // dust, where feet and hooves are busy
      const stir = n.fight > 0.3 ? 1 : n.pace > 3 ? 1 : n.pace > 0.6 ? 0.35 : 0;
      if (stir) for (let i = 0; i < 16; i++) {
        const age = (t / 5 + hash(c.id, i)) % 1, turn = Math.floor(t / 5 + hash(c.id, i)), a = hash(turn, i + c.id) * 6.28, d = 7 * Math.sqrt(hash(i, turn + c.id * 3));
        const x = n.x + Math.cos(a) * d - Math.sin(n.face) * age * n.pace * 4, y = n.y + Math.sin(a) * d - Math.cos(n.face) * age * n.pace * 4;
        F.to(x, y, w);
        dust.put(w.x, high(x, y) + 0.9 + age * 3.4, w.z, 2.2 + age * 6, 0.2 * stir * Math.sin(age * Math.PI), 0.72, 0.62, 0.47);
      }
    }
    for (const [j, f] of B.fires.entries()) {
      const on = clamp((t - f.t) / 14, 0, 1);
      if (!on) continue;
      F.to(f.x, f.y, w);
      const y = high(f.x, f.y);
      for (let i = 0; i < 22; i++) {
        const v = 0.8 + hash(i, j) * 0.5, age = (time * v + hash(j, i)) % 1, a = hash(i, j + 5) * 6.28, d = 3.4 * on * Math.sqrt(hash(j + 2, i)) * (1 - age * 0.6);
        fire.put(w.x + Math.cos(a) * d, y + 0.4 + age * 5.5 * on, w.z + Math.sin(a) * d, (2.6 - age * 1.9) * on, 0.75 * (1 - age), 1.5, 0.62 - age * 0.35, 0.14);
      }
      for (let i = 0; i < 18; i++) {
        const age = (time * 0.09 + hash(j, i + 40)) % 1, a = hash(i, j + 15) * 6.28;
        dust.put(w.x + Math.cos(a) * 2 + age * 16, y + 4 + age * 34 * on, w.z + Math.sin(a) * 2 + age * 7, 4 + age * 15, 0.42 * on * Math.sin(Math.PI * Math.min(1, age * 1.05)), 0.2, 0.18, 0.17);
      }
    }
    // how far out the full men, and then the simpler ones, will go round: counted from this frame, used in the next
    let men_ = 0; reach = mid = 130;
    for (let i = 0; i < 260; i++) {
      men_ += crowdAt[i];
      if (reach === 130 && (men_ > near || i >= 84)) reach = i / 2;
      if (men_ > near + crowd.count) { mid = i / 2; break; }
    }
    for (const x of [men, crowd, fineMen, horses, crowdHorses, fineHorses, dust, fire]) x.done();
    dust.u.scale.value = fire.u.scale.value = scale; dust.u.light.value = light;
    flags.done(nf); arrows.count = na; arrows.instanceMatrix.needsUpdate = true; ladders.count = nl; ladders.instanceMatrix.needsUpdate = true;
  }

  // where the eye should be: the middle of whatever is happening, or the k-th company that is in the thick of it
  function middle(t, out = {}) {
    let x = 0, y = 0, n = 0;
    for (const c of C) { const p = sample(c, t, o); if (p.state === GONE || p.state === ROUT) continue; const k = c.men * 0.012 + p.fight * 1.6 + (p.state === RAM ? 2 : 0); x += p.x * k; y += p.y * k; n += k; }
    out.x = n ? x / n : 0; out.y = n ? y / n : 0;
    return out;
  }
  function thick(t, k) {
    const L = C.filter(c => { const p = sample(c, t, o); return p.state === FIGHT || p.state === RAM; }), M = L.length ? L : C.filter(c => { const s = sample(c, t, o).state; return s !== GONE && s !== ROUT; });
    return M.length ? M[k % M.length] : null;
  }
  return { group, load, unload, update, middle, thick, high, get frame() { return F; }, get companies() { return C; },
           where(c, t, out = {}) { sample(c, t, o); stand(c, c.wide >> 1, t, o, s); F.to(s.x, s.y, out); out.y = s.up; out.state = o.state; return out; } };
}
