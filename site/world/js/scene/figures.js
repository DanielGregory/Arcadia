// The bodies of the living: people, sheep, donkeys and gulls. Modelled here from rings of points, like the boats.
//
// Hundreds are drawn at once, so there is ONE body in the graphics card's memory, drawn many times ("instanced"),
// and the card itself moves the limbs. Every point of the body knows which limb it belongs to; every person hands
// over which pose they are in and how far through the step; the shader below turns the limbs about the hips and
// shoulders. The poses are POSE in world/daily.js.

import * as THREE from "../../vendor/three.module.min.js";

const PI2 = Math.PI * 2;
// what a point is coloured by: the tunic, skin, hair, the mantle over it, or a colour of its own (props)
const TUNIC = 0, SKIN = 1, HAIR = 2, MANTLE = 3, OWN = 4;
// which limb it moves with
const BODY = 0, LEG_L = 1, LEG_R = 2, ARM_L = 3, ARM_R = 4, HEAD = 5;

class Shape {
  constructor() { this.pos = []; this.idx = []; this.part = []; this.role = []; this.prop = []; this.own = []; }
  // skin over a stack of rings: [y, half width, half depth, centre x, centre z]; `arc` leaves part of it open
  loft(rings, { seg = 8, part = BODY, role = TUNIC, prop = 0, own = "#ffffff", arc = [0, PI2], cap = true } = {}) {
    const base = this.pos.length / 3, c = new THREE.Color(own), full = arc[1] - arc[0] >= PI2 - 1e-3, n = full ? seg : seg + 1;
    const put = (x, y, z) => { this.pos.push(x, y, z); this.part.push(part); this.role.push(role); this.prop.push(prop); this.own.push(c.r, c.g, c.b); };
    for (const [y, rx, rz, cx = 0, cz = 0] of rings) for (let i = 0; i < n; i++) {
      const a = arc[0] + ((arc[1] - arc[0]) * i) / seg;
      put(cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz);
    }
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < seg; i++) {
      const a = base + k * n + i, b = base + k * n + ((i + 1) % n);
      this.idx.push(a, b, a + n, b, b + n, a + n);
    }
    if (cap && full) for (const [k, up] of [[0, false], [rings.length - 1, true]]) {
      const [y, , , cx = 0, cz = 0] = rings[k], m = this.pos.length / 3;
      put(cx, y, cz);
      for (let i = 0; i < seg; i++) { const a = base + k * n + i, b = base + k * n + ((i + 1) % n); up ? this.idx.push(m, a, b) : this.idx.push(m, b, a); }
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("aPart", new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute("aRole", new THREE.Float32BufferAttribute(this.role, 1));
    g.setAttribute("aProp", new THREE.Float32BufferAttribute(this.prop, 1));
    g.setAttribute("aOwn", new THREE.Float32BufferAttribute(this.own, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

// A person 1.72 m tall, facing +z. robe: a long gown to the ankles; otherwise a tunic to the knee.
// fine: the same body with rounder limbs, hands, a face and folds, for the few people nearest the camera.
function person(robe, fine = false) {
  const S = new Shape(), plain = S.loft.bind(S);
  if (fine) S.loft = (rings, o = {}) => plain(rings, { ...o, seg: Math.round((o.seg || 8) * 2.2) });
  for (const [part, x] of [[LEG_L, 0.095], [LEG_R, -0.095]]) {
    S.loft([[0.02, 0.05, 0.05, x], [0.12, 0.042, 0.048, x], [0.34, 0.06, 0.066, x, -0.01], [0.5, 0.058, 0.062, x], [0.86, 0.085, 0.09, x]], { seg: 6, part, role: SKIN });
    S.loft([[0, 0.05, 0.13, x, 0.05], [0.05, 0.05, 0.13, x, 0.05], [0.09, 0.035, 0.05, x, 0]], { seg: 6, part, role: OWN, own: "#5a3c26" });      // sandals
  }
  S.loft(robe ? [[0.1, 0.25, 0.22], [0.45, 0.215, 0.18], [0.82, 0.185, 0.14], [1.02, 0.15, 0.11], [1.24, 0.185, 0.125], [1.4, 0.19, 0.1], [1.47, 0.08, 0.07]]
              : [[0.5, 0.215, 0.175], [0.8, 0.185, 0.14], [1.0, 0.155, 0.11], [1.03, 0.165, 0.118], [1.24, 0.2, 0.13], [1.4, 0.205, 0.1], [1.47, 0.08, 0.07]], { seg: 10 });
  // the mantle: thrown over one shoulder and wrapped round the back
  S.loft([[robe ? 0.55 : 0.82, 0.235, 0.2], [1.02, 0.185, 0.15], [1.26, 0.215, 0.158], [1.43, 0.2, 0.125], [1.5, 0.1, 0.09]], { seg: 6, role: MANTLE, arc: [0.35, 4.1], cap: false });
  S.loft([[1.44, 0.055, 0.055], [1.54, 0.05, 0.052]], { seg: 6, part: HEAD, role: SKIN, cap: false });
  S.loft([[1.5, 0.045, 0.05, 0, 0.02], [1.55, 0.078, 0.09, 0, 0.012], [1.63, 0.088, 0.103], [1.7, 0.07, 0.085], [1.74, 0.02, 0.03]], { seg: 8, part: HEAD, role: SKIN });
  S.loft([[1.5, 0.05, 0.05, 0, -0.045], [1.58, 0.092, 0.09, 0, -0.03], [1.67, 0.1, 0.112, 0, -0.012], [1.74, 0.07, 0.085, 0, -0.01], [1.775, 0.01, 0.015]], { seg: 8, part: HEAD, role: HAIR });
  if (robe) S.loft([[1.57, 0.02, 0.02, 0, -0.14], [1.62, 0.055, 0.05, 0, -0.145], [1.67, 0.02, 0.02, 0, -0.135]], { seg: 6, part: HEAD, role: HAIR });   // a knot of hair
  for (const [part, x] of [[ARM_L, 0.225], [ARM_R, -0.225]]) {
    S.loft([[0.78, 0.028, 0.036, x, 0.01], [0.86, 0.034, 0.036, x], [1.1, 0.038, 0.04, x], [1.22, 0.045, 0.047, x]], { seg: 6, part, role: SKIN });
    S.loft([[1.16, 0.075, 0.07, x], [1.32, 0.066, 0.066, x * 0.97], [1.42, 0.04, 0.05, x * 0.8]], { seg: 6, part, role: TUNIC });               // the sleeve
  }
  // a beard (drawn only for those who have one: prop number 9)
  S.loft([[1.475, 0.02, 0.025, 0, 0.07], [1.515, 0.055, 0.05, 0, 0.055], [1.565, 0.074, 0.062, 0, 0.043], [1.585, 0.05, 0.03, 0, 0.06]], { seg: 8, part: HEAD, role: HAIR, prop: 9 });
  if (fine) {
    S.loft([[1.565, 0.006, 0.01, 0, 0.1], [1.578, 0.015, 0.024, 0, 0.103], [1.625, 0.007, 0.01, 0, 0.098]], { seg: 4, part: HEAD, role: SKIN });                                 // nose
    S.loft([[1.548, 0.024, 0.008, 0, 0.094], [1.558, 0.022, 0.006, 0, 0.095]], { seg: 5, part: HEAD, role: OWN, own: "#8a4a3c" });                                              // mouth
    for (const s of [1, -1]) {
      S.loft([[1.615, 0.011, 0.006, s * 0.034, 0.096], [1.624, 0.014, 0.006, s * 0.034, 0.097], [1.632, 0.009, 0.005, s * 0.034, 0.097]], { seg: 5, part: HEAD, role: OWN, own: "#1c130e" });  // eyes
      S.loft([[1.645, 0.02, 0.006, s * 0.036, 0.098], [1.65, 0.018, 0.005, s * 0.037, 0.097]], { seg: 4, part: HEAD, role: HAIR });                                             // brows
      S.loft([[1.585, 0.01, 0.018, s * 0.088, 0], [1.63, 0.012, 0.022, s * 0.09, -0.004]], { seg: 4, part: HEAD, role: SKIN });                                                 // ears
      S.loft([[0.67, 0.012, 0.022, s * 0.225, 0.025], [0.72, 0.017, 0.034, s * 0.225, 0.018], [0.79, 0.022, 0.032, s * 0.225, 0.01]], { seg: 5, part: s > 0 ? ARM_L : ARM_R, role: SKIN });   // hands
    }
    // a girdle, and a darker border at the hem
    S.loft([[0.985, 0.166, 0.122], [1.035, 0.17, 0.125]], { seg: 10, role: OWN, own: "#6d4a2c", cap: false });
    S.loft(robe ? [[0.095, 0.256, 0.226], [0.15, 0.249, 0.219]] : [[0.495, 0.221, 0.181], [0.54, 0.216, 0.176]], { seg: 10, role: MANTLE, cap: false });
  }
  // things carried; each is drawn only for people whose `prop` has its number (PROP in world/daily.js)
  S.loft([[1.76, 0.07, 0.07], [1.83, 0.15, 0.15], [1.96, 0.17, 0.17], [2.08, 0.07, 0.07], [2.14, 0.09, 0.09]], { seg: 8, part: HEAD, role: OWN, prop: 1, own: "#b5653c" });            // a jar on the head
  S.loft([[1.42, 0.1, 0.2, -0.17], [1.5, 0.17, 0.29, -0.17], [1.62, 0.16, 0.27, -0.16], [1.7, 0.06, 0.12, -0.16]], { seg: 8, role: OWN, prop: 2, own: "#cbb083" });                 // a sack on the shoulder
  S.loft([[0, 0.018, 0.018, -0.36, 0.2], [1.75, 0.022, 0.022, -0.33, 0.14]], { seg: 5, role: OWN, prop: 3, own: "#6b4a2c" });                                                        // a staff
  S.loft([[0.76, 0.016, 0.016, -0.225, 0.02], [0.8, 0.018, 0.42, -0.225, 0.3], [0.83, 0.016, 0.016, -0.225, 0.02]], { seg: 6, part: ARM_R, role: OWN, prop: 4, own: "#6b4a2c" });    // a mallet: handle
  S.loft([[0.68, 0.05, 0.05, -0.225, 0.68], [0.92, 0.05, 0.05, -0.225, 0.68]], { seg: 6, part: ARM_R, role: OWN, prop: 4, own: "#8a8580" });                                            //           head
  S.loft([[0, 0.016, 0.016, -0.36, 0.16], [2.15, 0.018, 0.018, -0.34, 0.12], [2.2, 0.045, 0.02, -0.34, 0.12], [2.45, 0.003, 0.003, -0.34, 0.12]], { seg: 5, role: OWN, prop: 5, own: "#7a5a3a" });   // a spear
  S.loft([[0, 0.2, 0.2, 0, -0.04], [0.34, 0.17, 0.17, 0, -0.04], [0.4, 0.21, 0.21, 0, -0.04]], { seg: 8, role: OWN, prop: 6, own: "#8d6a44" });                                             // a stool (sitting only)
  return S.build();
}

const MOVE = /* glsl */`
  attribute float aPart, aRole, aProp;
  attribute vec3 aOwn;
  attribute vec4 iMove;      // pose, phase, prop (+10: bearded), a number of their own
  vec3 turnX(vec3 p, float y, float a) {          // turn about a sideways axis at height y (negative: forward and up)
    float s = sin(a), c = cos(a); p.y -= y;
    return vec3(p.x, p.y * c - p.z * s + y, p.y * s + p.z * c);
  }
  vec3 turnZ(vec3 p, vec2 o, float a) { float s = sin(a), c = cos(a); p.xy -= o; return vec3(p.x * c - p.y * s + o.x, p.x * s + p.y * c + o.y, p.z); }
  // where a point of the body goes; the same function turns the normals (o = 0: a direction, only turned)
  vec3 act(vec3 p, float at) {
    float pose = floor(iMove.x + 0.5), ph = iMove.y, sw = sin(ph), prop = mod(floor(iMove.z + 0.5), 10.0);
    float legL = 0.0, legR = 0.0, armL = 0.04 * sin(ph * 0.5), armR = -armL, out_ = 0.07, bend = 0.0, drop = 0.0, nod = 0.0;
    if (pose == 1.0) { legL = -0.55 * sw; legR = 0.55 * sw; armL = 0.42 * sw; armR = -0.42 * sw; bend = 0.05; drop = -0.025 * abs(cos(ph)); }
    else if (pose == 2.0) { float g = smoothstep(0.1, 0.9, sin(ph * 0.23)); armR = -g * (1.0 + 0.45 * sin(ph * 1.9)); armL = -0.35 * smoothstep(0.3, 1.0, sin(ph * 0.31 + 2.0)); nod = 0.09 * sin(ph * 0.8); }
    else if (pose == 3.0) { bend = 0.42 + 0.16 * sw; armR = -1.35 - 0.95 * sw; armL = -1.0 - 0.45 * sw; legL = -0.3; legR = 0.2; drop = -0.03; }
    else if (pose == 4.0) { legL = -1.45; legR = -1.4; drop = -0.42; armL = -0.55; armR = -0.6 - 0.15 * smoothstep(0.7, 1.0, sin(ph * 0.2)); nod = 0.06 * sin(ph * 0.3); }
    else if (pose == 5.0) { float g = 0.5 + 0.5 * sin(ph * 0.25); armL = armR = -1.2 - 1.3 * g; nod = -0.25 * g; }
    else if (pose == 6.0) { legL = -0.4 * sw; legR = 0.4 * sw; armL = armR = -2.0; out_ = 0.5; drop = 0.06 * abs(sw); }
    else if (pose == 7.0) { armL = -2.4 + 0.5 * sw; armR = -2.4 - 0.5 * sw; nod = -0.3; }
    if (prop == 1.0) { armR = -2.85; out_ = 0.12; bend = 0.0; nod = 0.0; }                 // steadying the jar
    else if (prop == 2.0) { armR = -2.3; bend += 0.1; }
    else if (prop == 3.0 || prop == 5.0) armR = -0.45;
    // sitting: the shins (and the cloth over them) hang from the knee
    if (pose == 4.0 && (aPart == 1.0 || aPart == 2.0 || (aPart == 0.0 && aRole != 4.0 && position.y < 0.95))) p = turnX(p, 0.46 * at, 1.4 * smoothstep(0.52, 0.4, position.y));
    if (aPart == 1.0) p = turnX(p, 0.86 * at, legL);
    else if (aPart == 2.0) p = turnX(p, 0.86 * at, legR);
    else if (aPart == 3.0) p = turnX(turnZ(p, vec2(0.2, 1.38) * at, out_), 1.38 * at, armL);
    else if (aPart == 4.0) p = turnX(turnZ(p, vec2(-0.2, 1.38) * at, -out_), 1.38 * at, armR);
    else if (aPart == 5.0) p = turnX(p, 1.46 * at, nod);
    // cloth below the waist goes with the leg on its side
    if (at > 0.5 && aPart == 0.0 && aRole != 4.0 && position.y < 0.95) {
      float low = (0.95 - position.y) / 0.95, leg = mix(legR, legL, smoothstep(-0.12, 0.12, position.x));
      if (pose == 4.0) { p = turnX(p, 0.86, leg * smoothstep(0.0, 0.25, low)); } else p.z -= sin(leg) * low * 0.42;
    }
    if (aPart != 1.0 && aPart != 2.0 && position.y > 0.9 && !(aRole == 4.0 && (aProp == 3.0 || aProp == 5.0))) p = turnX(p, 0.92 * at, bend);
    if (aProp != 6.0) p.y += drop * at;
    return p;
  }`;

function animate(shader, withColour) {
  shader.vertexShader = MOVE + (withColour ? "\nattribute vec3 iMantle, iHair;\nvarying vec3 vBody;\n" : "\n") + shader.vertexShader
    .replace("#include <beginnormal_vertex>", "vec3 objectNormal = act(normal, 0.0);")
    .replace("#include <begin_vertex>", `vec3 transformed = act(position, 1.0);
      if (aProp > 8.5 ? iMove.z < 9.5 : aProp > 0.5 && abs(aProp - mod(floor(iMove.z + 0.5), 10.0)) > 0.5) transformed = vec3(0.0);
      ${withColour ? `vBody = aRole < 0.5 ? instanceColor : aRole < 1.5 ? vec3(0.50, 0.29, 0.18) * (0.75 + 0.5 * fract(iMove.w * 7.3)) : aRole < 2.5 ? iHair : aRole < 3.5 ? iMantle : aOwn;` : ""}`);
}

const herdShape = kind => {
  const S = new Shape(), donkey = kind === "donkey";
  const leg = donkey ? 0.62 : 0.34, w = donkey ? 0.2 : 0.17, len = donkey ? 0.52 : 0.33, own = donkey ? "#8a7d70" : "#e6dcc6", dark = donkey ? "#6d6157" : "#5a4a3c";
  [[LEG_L, w * 0.6, len * 0.8], [LEG_R, -w * 0.6, len * 0.8], [LEG_R, w * 0.6, -len * 0.8], [LEG_L, -w * 0.6, -len * 0.8]]
    .forEach(([part, x, z]) => S.loft([[0, 0.035, 0.04, x, z], [leg + 0.1, 0.05, 0.06, x, z]], { seg: 5, part, role: OWN, own: dark }));
  // the barrel of the body, lying along z: rings stacked from belly to back
  const b = leg + (donkey ? 0.24 : 0.17), h = donkey ? 0.26 : 0.2;
  S.loft([[b - h, w * 0.6, len * 0.75], [b - h * 0.5, w * 1.05, len * 1.08], [b + h * 0.15, w * 1.15, len * 1.15], [b + h * 0.7, w * 0.85, len * 1.0], [b + h, w * 0.3, len * 0.7]], { seg: 10, role: OWN, own });
  // neck and head (they dip together to graze)
  const nz = len * 1.0, ny = b + h * 0.35;
  S.loft([[ny - 0.05, 0.09, 0.12, 0, nz], [ny + (donkey ? 0.38 : 0.16), 0.06, 0.08, 0, nz + 0.14]], { seg: 6, part: HEAD, role: OWN, own });
  const hy = ny + (donkey ? 0.36 : 0.16);
  S.loft([[hy - 0.07, 0.045, 0.07, 0, nz + 0.3], [hy + 0.0, 0.07, 0.17, 0, nz + 0.2], [hy + 0.09, 0.055, 0.1, 0, nz + 0.13]], { seg: 6, part: HEAD, role: OWN, own: dark });
  for (const s of [1, -1]) S.loft([[hy + 0.04, 0.02, 0.03, s * 0.06, nz + 0.1], [hy + (donkey ? 0.3 : 0.06), 0.012, 0.02, s * (donkey ? 0.08 : 0.15), nz + 0.08]], { seg: 4, part: HEAD, role: OWN, own: dark });
  if (donkey) for (const s of [1, -1]) S.loft([[b - 0.16, 0.12, 0.2, s * 0.3, -0.05], [b + 0.12, 0.15, 0.24, s * 0.29, -0.05], [b + 0.2, 0.12, 0.2, s * 0.27, -0.05]], { seg: 7, role: OWN, own: "#a9814e" });   // baskets
  const g = S.build();
  g.userData = { neck: ny, hip: leg + 0.08 };
  return g;
};
const herdMove = ({ neck, hip }) => /* glsl */`
  attribute float aPart; attribute vec3 aOwn; attribute vec2 iStep;   // phase of the walk, how far the head is down (0..1)
  vec3 turnX(vec3 p, float y, float z, float a) { float s = sin(a), c = cos(a); p.y -= y; p.z -= z; return vec3(p.x, p.y * c - p.z * s + y, p.y * s + p.z * c + z); }
  vec3 act(vec3 p, float at) {
    if (aPart == 1.0) return turnX(p, ${hip.toFixed(2)} * at, 0.0, 0.0) + vec3(0.0, 0.0, at * sin(iStep.x) * 0.35 * max(0.0, ${hip.toFixed(2)} - position.y));
    if (aPart == 2.0) return p - vec3(0.0, 0.0, at * sin(iStep.x) * 0.35 * max(0.0, ${hip.toFixed(2)} - position.y));
    if (aPart == 5.0) return turnX(p, ${neck.toFixed(2)} * at, 0.28 * at, iStep.y * 1.05);
    return p;
  }`;

// a set of people drawn together: set(i, ...) each frame, then done(count)
export function makeBodies(count, robe, fine = false) {
  const geo = person(robe, fine), move = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  const mantle = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3), hair = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  move.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("iMove", move); geo.setAttribute("iMantle", mantle); geo.setAttribute("iHair", hair);
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.name = "people";
  mat.onBeforeCompile = sh => {
    animate(sh, true);
    if (fine) sh.vertexShader = sh.vertexShader.replace("vec3 transformed = act(position, 1.0);",
      // the cloth falls in folds: the skirt's surface goes in and out round the body, deeper towards the hem
      `float round_ = atan(position.x, position.z), cloth = aRole < 0.5 && aPart == 0.0 ? smoothstep(1.0, 0.45, position.y) : 0.0;
       vec3 transformed = act(position * vec3(1.0 + cloth * 0.07 * sin(round_ * 11.0), 1.0, 1.0 + cloth * 0.07 * sin(round_ * 11.0)), 1.0);
       vFold = cloth > 0.0 || aRole == 3.0 ? 0.5 * sin(round_ * 11.0) * max(cloth, 0.35) : 0.0;`).replace("varying vec3 vBody;", "varying vec3 vBody; varying float vFold;");
    sh.fragmentShader = (fine ? "varying float vFold;\n" : "") + "varying vec3 vBody;\n" + sh.fragmentShader.replace("#include <color_fragment>", fine ? "diffuseColor.rgb = vBody * (1.0 + 0.45 * vFold);" : "diffuseColor.rgb = vBody;");
  };
  mat.customProgramCacheKey = () => "people-" + fine;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.setColorAt(0, new THREE.Color());
  // shadows are drawn by a material of their own, which has to move the limbs too
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mesh.customDepthMaterial.onBeforeCompile = sh => animate(sh, false);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const M = mesh.instanceMatrix.array, C = mesh.instanceColor.array;
  return {
    mesh,
    set(i, o, look) {
      const s = look.tall, c = Math.cos(o.yaw) * s, n = Math.sin(o.yaw) * s, k = i * 16;
      M[k] = c; M[k + 1] = 0; M[k + 2] = -n; M[k + 3] = 0; M[k + 4] = 0; M[k + 5] = s; M[k + 6] = 0; M[k + 7] = 0;
      M[k + 8] = n; M[k + 9] = 0; M[k + 10] = c; M[k + 11] = 0; M[k + 12] = o.x; M[k + 13] = o.y; M[k + 14] = o.z; M[k + 15] = 1;
      move.array.set([o.pose, o.phase % 6283, (o.pose === 4 && !o.prop ? 6 : o.prop) + (look.beard ? 10 : 0), look.seed], i * 4);
      C.set(look.tunic, i * 3); mantle.array.set(look.mantle, i * 3); hair.array.set(look.hairRGB, i * 3);
    },
    done(n) { mesh.count = n; for (const a of [mesh.instanceMatrix, mesh.instanceColor, move, mantle, hair]) a.needsUpdate = true; },
  };
}

export function makeBeasts(count, kind) {
  const geo = herdShape(kind), step = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2), head = herdMove(geo.userData);
  geo.setAttribute("iStep", step);
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.name = kind;
  mat.onBeforeCompile = sh => {
    sh.vertexShader = head + "\nvarying vec3 vBody;\n" + sh.vertexShader.replace("#include <beginnormal_vertex>", "vec3 objectNormal = act(normal, 0.0);")
      .replace("#include <begin_vertex>", "vec3 transformed = act(position, 1.0); vBody = aOwn * instanceColor;");
    sh.fragmentShader = "varying vec3 vBody;\n" + sh.fragmentShader.replace("#include <color_fragment>", "diffuseColor.rgb = vBody;");
  };
  mat.customProgramCacheKey = () => "beast-" + kind;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.setColorAt(0, new THREE.Color());
  mesh.castShadow = true; mesh.frustumCulled = false;
  const M = mesh.instanceMatrix.array;
  return {
    mesh,
    set(i, x, y, z, yaw, s, phase, down, tint = 1) {
      const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s, k = i * 16;
      M.fill(0, k, k + 16);
      M[k] = c; M[k + 2] = -n; M[k + 5] = s; M[k + 8] = n; M[k + 10] = c; M[k + 12] = x; M[k + 13] = y; M[k + 14] = z; M[k + 15] = 1;
      step.array[i * 2] = phase; step.array[i * 2 + 1] = down;
      mesh.instanceColor.array.fill(tint, i * 3, i * 3 + 3);
    },
    done(n) { mesh.count = n; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = step.needsUpdate = true; },
  };
}

// Gulls: a small body and two wings of two pieces each; the card flaps them. `aWing`: how far out on the wing.
export function makeGulls(count) {
  const p = [], w = [], tri = (...pts) => pts.forEach(([x, y, z]) => { p.push(x, y, z); w.push(Math.abs(x)); });
  tri([0, 0, 0.32], [0.05, 0, -0.1], [-0.05, 0, -0.1]); tri([0.05, 0, -0.1], [0, 0, -0.38], [-0.05, 0, -0.1]);
  for (const s of [1, -1]) {
    tri([s * 0.03, 0, 0.12], [s * 0.36, 0, 0.14], [s * 0.03, 0, -0.1]); tri([s * 0.36, 0, 0.14], [s * 0.34, 0, -0.06], [s * 0.03, 0, -0.1]);
    tri([s * 0.36, 0, 0.14], [s * 0.82, 0, -0.06], [s * 0.34, 0, -0.06]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aWing", new THREE.Float32BufferAttribute(w, 1));
  g.computeVertexNormals();
  const flap = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  g.setAttribute("iFlap", flap);
  const mat = new THREE.MeshLambertMaterial({ color: "#f6f2ea", emissive: "#4a4a50", side: THREE.DoubleSide });
  mat.name = "gulls";
  mat.onBeforeCompile = sh => {
    sh.vertexShader = "attribute float aWing, iFlap;\n" + sh.vertexShader.replace("#include <begin_vertex>",
      "vec3 transformed = position; transformed.y += aWing * iFlap * 0.75 + max(0.0, aWing - 0.36) * (0.12 - iFlap * 0.9);");
  };
  const mesh = new THREE.InstancedMesh(g, mat, count), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), one = new THREE.Vector3(1.25, 1.25, 1.25);
  mesh.frustumCulled = false;
  return {
    mesh,
    set(i, x, y, z, yaw, bank, f) { mesh.setMatrixAt(i, m.compose(at.set(x, y, z), q.setFromEuler(e.set(0, yaw, bank, "YXZ")), one)); flap.array[i] = f; },
    done() { mesh.instanceMatrix.needsUpdate = flap.needsUpdate = true; },
  };
}
