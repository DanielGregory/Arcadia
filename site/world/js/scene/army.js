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
    if (aTag.x > 5.5 && kit < 3.5) return false;                                     // a sword, once his spear is broken
    if (aTag.x > 4.5 && aTag.x < 5.5 && (kit > 3.5 || iMove.x == 15.0)) return false;
    if (kit > 4.5) kit = 3.0;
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
// what a man is doing (iMove.x), and how far through it he is (iMove.y):
//   0 stand  1 walk  2 run  4 shoot  5 fall (seconds since)  6 ride  7 climb, push the ram  8 shelter under his shield
//   the fighting ones all start and end in the same guard, so they follow each other smoothly (0..1 through each):
//   3 overhand thrust  9 low thrust  10 shove with the shield  11 sword cut  12 guard, or block  13 knocked back
//   14 cheer  15 throw a stone  16 beat spear on shield  17 ride a rearing horse  18 strike from the saddle
const MAN = HEAD + /* glsl */`
  vec3 turnY(vec3 p, float a) { float s = sin(a), c = cos(a); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
  float bump(float x, float a, float b) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return sin(3.14159 * t) * sin(3.14159 * t); }        // rises and falls between a and b
  float hold(float x, float a, float b, float c, float d) { return smoothstep(a, b, x) * (1.0 - smoothstep(c, d, x)); }                   // up from a to b, down from c to d
  vec3 act(vec3 p, float at) {
    float pose = floor(iMove.x + 0.5), ph = iMove.y, sw = sin(ph), arm = 0.0, off = 0.0, level = 0.0, push = 0.0, lean = 0.0, leg = 0.0, bob = 0.0, tilt = 0.0, twist = 0.0, step_ = 0.0, out_ = 0.0, part = aTag.x, kit = mod(floor(iMove.z + 0.5), 10.0), bow = kit == 2.0 ? 1.0 : 0.0, sword = kit > 3.5 ? 1.0 : 0.0;
    if (pose == 0.0) { lean = 0.02 * sin(ph); leg = 0.06; arm = 0.04 * sin(ph * 0.7); twist = 0.12 * sin(ph * 0.31); }
    else if (pose == 1.0) { leg = 0.5 * sw; arm = 0.12 * sw; off = -0.08 * sw; bob = 0.035 * abs(cos(ph)); lean = 0.05; twist = -0.06 * sw; }
    else if (pose == 2.0) { leg = 0.85 * sw; arm = 0.45 * sw - 0.2; off = -0.4 * sw * (0.3 + bow); lean = 0.24; level = 0.75; bob = 0.07 * abs(cos(ph)); twist = -0.12 * sw; }
    else if (pose == 4.0) {                                                                           // an arrow from the quiver, on to the string, drawn, held, loosed
      float f = fract(ph), reach_ = hold(f, 0.0, 0.1, 0.16, 0.28), draw = hold(f, 0.38, 0.7, 0.895, 0.905), aim = hold(f, 0.2, 0.36, 0.93, 1.0);
      off = -0.75 - 1.05 * aim; arm = -0.75 - 2.0 * reach_ - 0.4 * aim + 0.55 * draw; lean = -0.1 * aim; leg = 0.2; twist = -0.35 * aim; bob = -0.02 * draw;
    }
    else if (pose == 6.0) { arm = -0.35; level = 1.0; bob = 0.05 * abs(sw); lean = 0.08; }
    else if (pose == 17.0) { arm = -1.5; level = 1.1; lean = 0.3; }
    else if (pose == 18.0) { float hit = bump(ph, 0.35, 0.65), wind = bump(ph, 0.05, 0.42); arm = -1.0 - 0.5 * hit + 0.5 * wind; level = 1.75 + 0.3 * hit; push = 0.5 * hit - 0.2 * wind; lean = 0.1 + 0.28 * hit; twist = 0.3 * hit - 0.25 * wind; }
    else if (pose == 7.0) { leg = 0.35 * sw; arm = -0.9; off = -0.9; level = 0.4; lean = 0.32; }
    else if (pose == 8.0) { off = -1.75 + 0.05 * sin(ph); tilt = 0.55; leg = 0.15; lean = -0.03; }                             // sheltering under a raised shield
    else if (pose == 14.0) { float up = 0.8 + 0.2 * sin(ph * 5.0); arm = -2.75 * up; level = 0.12; off = -0.5; lean = -0.1; bob = 0.05 * max(0.0, sin(ph * 5.0)); leg = 0.12; twist = 0.1 * sin(ph * 1.3); }
    else if (pose == 15.0) { float up = hold(ph, 0.05, 0.45, 0.5, 0.62), go = bump(ph, 0.45, 0.85); arm = -2.9 * up - 1.1 * go; off = -2.7 * up - 1.0 * go; lean = -0.22 * up + 0.55 * go; leg = 0.2; }
    else if (pose == 16.0) { float hit = pow(max(0.0, sin(ph)), 4.0); arm = -0.55 - 0.25 * hit; level = 0.5 + 0.5 * hit; off = -0.18 - 0.08 * hit; leg = 0.14; twist = 0.12 * hit; }
    else if (pose == 3.0 || (pose > 8.5 && pose < 13.5)) {
      // the guard: left foot forward, shield up, the spear over the shoulder (or the sword back, ready)
      float sway = sin(iMove.w * 40.0 + ph * 6.283);
      leg = 0.36; lean = 0.1; off = -0.16 - 0.04 * sway; bob = -0.035; arm = sword > 0.5 ? -0.55 : -1.05; level = sword > 0.5 ? 0.35 : 1.62; twist = 0.05 * sway;
      if (pose == 3.0) { float hit = bump(ph, 0.34, 0.62), wind = bump(ph, 0.06, 0.42); arm += -0.3 * hit + 0.42 * wind; push = 0.62 * hit - 0.26 * wind; lean += 0.22 * hit - 0.06 * wind; twist += 0.4 * hit - 0.3 * wind; leg += 0.22 * hit; step_ = 0.24 * hit; }
      else if (pose == 9.0) { float in_ = hold(ph, 0.0, 0.24, 0.72, 1.0), hit = bump(ph, 0.36, 0.64), wind = bump(ph, 0.1, 0.42); arm = mix(arm, 0.3 - 0.7 * hit + 0.35 * wind, in_); level = mix(level, 1.42 + 0.1 * hit, in_); push = 0.55 * hit - 0.3 * wind; bob -= 0.1 * in_; lean += 0.24 * hit; leg += 0.3 * hit; step_ = 0.3 * hit; twist += 0.45 * hit - 0.3 * wind; off -= 0.12 * in_; }
      else if (pose == 10.0) { float wind = bump(ph, 0.05, 0.4), hit = hold(ph, 0.3, 0.42, 0.55, 0.85); off += 0.2 * wind - 0.72 * hit; lean += 0.34 * hit - 0.12 * wind; leg += 0.4 * hit; step_ = 0.42 * hit - 0.1 * wind; twist += 0.3 * wind - 0.55 * hit; bob -= 0.07 * hit; }
      else if (pose == 11.0) { float up = hold(ph, 0.04, 0.32, 0.36, 0.52), cut = bump(ph, 0.36, 0.8); arm += -2.0 * up - 0.35 * cut; level += -0.75 * up + 1.35 * cut; twist += -0.5 * up + 0.7 * cut; lean += 0.26 * cut - 0.08 * up; step_ = 0.28 * cut; leg += 0.24 * cut; out_ = 0.35 * up - 0.5 * cut; }
      else if (pose == 12.0) { float e = bump(ph, 0.2, 0.75) * step(0.0, ph); off -= 0.5 * e; lean -= 0.12 * e; bob -= 0.1 * e; step_ = -0.12 * e; twist -= 0.35 * e; tilt = 0.25 * e; }
      else { float e = hold(ph, 0.0, 0.16, 0.35, 0.95); lean -= 0.42 * e; step_ = -0.45 * e; off += 0.55 * e; arm += 0.7 * e; level -= 0.6 * e; leg -= 0.75 * e; twist += 0.5 * e; bob -= 0.05 * e; }
    }
    float knee = 0.0, fall = 0.0, way = 0.0, roll = 0.0;
    if (pose == 5.0) {                                                                                                         // struck down: four ways to go
      float kind = own(5.1), t = max(ph, 0.0);
      way = kind < 0.34 ? -1.0 : 1.0;
      knee = kind > 0.6 && kind < 0.87 ? smoothstep(0.0, 0.45, t) : 0.0;                                                       // some go to their knees first
      fall = knee > 0.0 ? smoothstep(0.75, 1.5, t) : smoothstep(0.05, 0.85, t); fall *= fall;
      roll = kind > 0.87 ? 1.0 : 0.0;                                                                                          // and some are spun round
      twist = roll * 2.4 * smoothstep(0.0, 0.7, t); lean = -0.3 * way * bump(t, 0.0, 0.5);
      arm = -1.0 * bump(t, 0.0, 0.8); off = 0.6 * bump(t, 0.0, 0.7);
      float hurt = own(8.8) < 0.3 ? (1.0 - smoothstep(9.0, 16.0, t)) * smoothstep(1.4, 2.4, t) : 0.0;                         // a while before he lies still
      arm += hurt * 0.35 * sin(t * 2.1 + own(2.2) * 6.0); leg = hurt * 0.25 * sin(t * 1.6);
    }
    if (part > 4.5) {
      // the spear (or the sword) turns in the hand, and the hand goes where the arm goes
      vec2 hand = vec2(1.115, 0.25), sh = vec2(1.38, 0.0);
      p = turnX(p, hand * at, level);
      vec3 h = turnX(vec3(0.0, hand), sh, arm);
      p.yz += (h.yz - hand) * at; p.z += push * at;
      if (out_ != 0.0) p = turnZ(p, vec2(-0.2, 1.38) * at, -out_);
    }
    else if (part == 1.0) p = pose == 6.0 || pose > 16.5 ? turnX(turnZ(p, vec2(0.1, 0.9) * at, 0.42), vec2(0.9, 0.0) * at, -0.55) : turnX(p, vec2(0.9, 0.0) * at, leg);
    else if (part == 2.0) p = pose == 6.0 || pose > 16.5 ? turnX(turnZ(p, vec2(-0.1, 0.9) * at, -0.42), vec2(0.9, 0.0) * at, -0.55) : turnX(p, vec2(0.9, 0.0) * at, -leg);
    else if (part == 3.0) { p = turnX(p, vec2(1.38, 0.0) * at, off); if (tilt > 0.0 && aTag.y == 5.0) p = turnX(p, vec2(1.62, 0.35) * at, tilt * 0.3); }
    else if (part == 4.0) { p = turnX(p, vec2(1.38, 0.0) * at, arm); p.z += push * 0.6 * at; if (out_ != 0.0) p = turnZ(p, vec2(-0.2, 1.38) * at, -out_); }
    // below the knee, a stepping leg trails; a kneeling man's shins fold back under him
    if ((part == 1.0 || part == 2.0) && (pose == 1.0 || pose == 2.0)) p.z -= at * max(0.0, 0.5 - position.y) * 0.35 * max(0.0, part == 1.0 ? cos(ph) : -cos(ph)) * (pose == 2.0 ? 1.8 : 1.0);
    if ((part == 1.0 || part == 2.0) && knee > 0.0 && position.y < 0.5) p = turnX(p, vec2(0.5, 0.0) * at, 1.5 * knee);
    // cloaks and skirts lift with the pace
    bool rides = pose == 6.0 || pose > 16.5;
    if (part == 0.0 && at > 0.5 && position.y < 0.95 && aTag.y > 0.5 && aTag.y < 3.5) { float low = 0.95 - position.y; p.z -= low * (aTag.z > 2.5 ? (pose == 2.0 || rides ? 0.9 : 0.15 + step_) : 0.0) + low * 0.35 * leg * sign(position.x) * (aTag.z > 2.5 ? 0.0 : 1.0); if (rides && aTag.z < 0.5) p.y += low * 0.55; }
    if (part != 1.0 && part != 2.0) { p = turnX(p, vec2(0.92, 0.0) * at, lean); if (twist != 0.0) p = turnY(p, twist); }
    else if (roll > 0.0) p = turnY(p, twist);
    p.y += bob * at; p.z += step_ * at * (part == 1.0 || part == 2.0 ? 0.5 : 1.0);
    if (pose == 17.0) p = turnX(p, vec2(-0.62, -0.65) * at, -ph);                                                              // up with the horse
    if (pose == 5.0) {
      p.y -= 0.44 * knee * at;
      if (part == 1.0) p = turnX(p, vec2(0.9, 0.0) * at, 0.5 * fall * own(3.3)); if (part == 3.0) p = turnZ(p, vec2(0.2, 1.38) * at, 0.8 * fall * own(7.9)); if (part == 4.0) p = turnZ(p, vec2(-0.2, 1.38) * at, -1.1 * fall * own(9.1));
      p = turnX(p, vec2(0.1, 0.0) * at, way * 1.5 * fall);
      p.y += 0.05 * fall * at;
      if (part > 4.5) { p.x -= 0.35 * fall * at; p.y = mix(p.y, 0.04, fall * at); }
    }
    return p;
  }`;
const BEAST = HEAD + /* glsl */`
  vec3 act(vec3 p, float at) {
    float ph = iMove.y, go = iMove.x > 0.5 && iMove.x < 4.5 ? 1.0 : 0.0, down = iMove.x > 4.5 && iMove.x < 5.5 ? clamp(ph, 0.0, 1.0) : 0.0, up = iMove.x > 7.5 ? ph : 0.0;
    if (aTag.x > 0.5) p = turnX(p, vec2(0.95, position.z > 0.0 ? 0.55 : -0.55) * at, go * 0.75 * sin(ph + (aTag.x > 1.5 ? 1.9 : 0.0) + (position.z > 0.0 ? 0.0 : 0.8)));
    if (up > 0.0) {                                                              // rearing: forelegs striking, the whole beast turned up on its hind feet
      if (aTag.x > 0.5) p = position.z > 0.0 ? turnX(p, vec2(0.95, 0.55) * at, -up * (1.1 + 0.5 * sin(up * 14.0 + aTag.x * 2.0))) : turnX(p, vec2(0.95, -0.55) * at, up * 0.55);
      return turnX(p, vec2(0.0, -0.65) * at, -up);
    }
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
export function makeArmy({ shadows = true, near = 150, solids = null } = {}) {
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
  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.17, 0), new THREE.MeshLambertMaterial({ color: "#8d8576" }), 160);
  stones.frustumCulled = false;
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
  group.add(men.mesh, crowd.mesh, fineMen.mesh, horses.mesh, crowdHorses.mesh, fineHorses.mesh, flags.group, dust.points, fire.points, arrows, stones, ladders, ram);
  group.visible = false;

  let mid = 130, reach = 42;                                          // how near a man must be to be drawn in detail: drawn in when there are too many
  let B = null, F = null, C = [], ground = null, storm = false, floor = 0, end = 1e9;
  const SIZE = 640, STEP = 5, G = SIZE / STEP + 1;
  const high = (a, b) => {                               // the ground under the battle, read once from the island
    const x = clamp((a + SIZE / 2) / STEP, 0, G - 1.001), y = clamp((b + SIZE / 2) / STEP, 0, G - 1.001), i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * G + i;
    return (ground[k] * (1 - u) + ground[k + 1] * u) * (1 - v) + (ground[k + G] * (1 - u) + ground[k + G + 1] * u) * v;
  };
  // What stands on the field (houses, trees, the hall, the tents), in the battle's own directions: { x, y, hd, hw, r,
  // fx, fy (which way its front looks) }, by squares 8 m across.
  const O = 8, ON = SIZE / O;
  let things = [];
  function thing(s) {
    const e = Math.max(s.r || 0, s.hd || 0, s.hw || 0); s.k = 1 + Math.min(1.3, 2.6 / e + 0.25);        // how far out its influence goes, in its own size
    const reach = (s.r || Math.hypot(s.hd, s.hw)) * s.k + 0.6, lo = v => clamp(Math.floor((v - reach + SIZE / 2) / O), 0, ON - 1), hi = v => clamp(Math.floor((v + reach + SIZE / 2) / O), 0, ON - 1);
    for (let j = lo(s.y); j <= hi(s.y); j++) for (let i = lo(s.x); i <= hi(s.x); i++) (things[j * ON + i] ||= []).push(s);
  }
  function survey(at) {
    things = [];
    if (!solids) return;
    const seen = new Set(), q = {};
    for (let y = -250; y <= 250; y += 4) for (let x = -170; x <= 170; x += 4) {
      F.to(x, y, q);
      for (const s of solids.at(q.x, q.z) || []) {
        if (seen.has(s) || s.deck || s.low) continue;
        seen.add(s);
        if (at != null && s.seat === at && s.ring) continue;                    // (a stormed wall has rules of its own: stand())
        const dx = s.x - F.x, dz = s.z - F.z, o = { x: dx * F.v.x + dz * F.v.z, y: dx * F.u.x + dz * F.u.z };
        if (s.r) o.r = s.r + 0.35; else { o.hd = s.hd + 0.35; o.hw = s.hw + 0.35; o.fx = s.c * F.v.x - s.n * F.v.z; o.fy = s.c * F.u.x - s.n * F.u.z; }
        thing(o);
      }
    }
  }
  // Where the ram stands: with its crew until the gate gives way (or they run and leave it), then hauled back out of the
  // gateway and round to one side, so that the others can get in.
  const RIG = { t: -1, hd: 4.1, hw: 1.95, k: 1.5, on: false }, rigAt = {};
  function rig(t) {
    if (RIG.t === t) return RIG;
    RIG.t = t; RIG.on = false;
    const c = storm && C.find(c => c.ram);
    if (!c) return RIG;
    const gate = B.gate ?? 1e9, held = Math.min(t, c.routAt - 0.01, gate);
    sample(c, held, rigAt);
    RIG.x = rigAt.x; RIG.y = rigAt.y; RIG.face = rigAt.face; RIG.state = rigAt.state; RIG.crewed = t < gate && t < c.routAt;
    if (t > gate) { const back = ease(clamp((t - gate - 0.6) / 5.5, 0, 1)), turn = ease(clamp((t - gate - 4.5) / 6, 0, 1)); RIG.x += 10 * turn; RIG.y -= 13 * back + 3 * turn; RIG.face -= 1.15 * turn; }
    RIG.fx = Math.sin(RIG.face); RIG.fy = Math.cos(RIG.face); RIG.on = true;
    return RIG;
  }
  // Men flow round things. Everything within a house's reach is eased outwards, most at the middle and not at all at the
  // edge of its reach, so a company coming straight at it parts and closes up again behind.
  function part(out) {
    for (let pass = 0; pass < 2; pass++) {
      const list = things[clamp(Math.floor((out.y + SIZE / 2) / O), 0, ON - 1) * ON + clamp(Math.floor((out.x + SIZE / 2) / O), 0, ON - 1)];
      if (!list) break;
      for (const s of list) {
        let dx = out.x - s.x, dy = out.y - s.y, q;
        if (s.r) q = Math.hypot(dx, dy) / s.r;
        else q = Math.max(Math.abs(dx * s.fx + dy * s.fy) / s.hd, Math.abs(dx * s.fy - dy * s.fx) / s.hw);
        if (q >= s.k) continue;
        if (q < 0.02) { dx += 0.05; q = 0.02; }
        // (second time round only what is still inside something is moved)
        const to = pass ? Math.max(q, 1) : 1 + (q * (s.k - 1)) / s.k, f = to / q;
        out.x = s.x + dx * f; out.y = s.y + dy * f;
      }
    }
    if (!RIG.on || RIG.crewed) return;                     // and round the ram, once nobody is pushing it
    const dx = out.x - RIG.x, dy = out.y - RIG.y, along = dx * RIG.fx + dy * RIG.fy, off = dx * RIG.fy - dy * RIG.fx;
    if (Math.abs(along) < RIG.hd && Math.abs(off) < RIG.hw * RIG.k) {
      const q = Math.abs(off) / RIG.hw, end = 1 - ease(clamp((Math.abs(along) - RIG.hd + 0.8) / 0.8, 0, 1)), to = (1 + (q * (RIG.k - 1)) / RIG.k - q) * RIG.hw * end * (off < 0 ? -1 : 1);
      out.x += RIG.fy * to; out.y -= RIG.fx * to;
    }
  }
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
    survey(storm ? battle.at : null); RIG.t = -1; lastT = -1e9;
    C = battle.companies.map((c, id) => {
      const wide = c.arm === "horse" ? 9 : c.arm === "bows" ? 14 : 16, gap = c.arm === "horse" ? 2.2 : c.arm === "bows" ? 1.4 : 1.02, rank = c.arm === "horse" ? 3.4 : 1.45, rows = Math.ceil(c.men / wide);
      const path = c.path, dead = [];
      for (let k = 0; k + 1 < path.length; k++) for (let m = path[k][3]; m > path[k + 1][3]; m--) dead.push((k + (path[k][3] - m + 0.5) / (path[k][3] - path[k + 1][3])) * battle.every);
      // whose turn it is to fall: anyone's, but the front ranks more often, and the captain last
      const order = Array.from({ length: c.men }, (_, i) => ({ i, w: hash(id * 31 + i, 3) + 0.35 * Math.floor(i / wide) / rows + (i === (wide >> 1) ? 9 : 0) })).sort((a, b) => a.w - b.w);
      const falls = new Float32Array(c.men).fill(1e9);
      dead.forEach((t, n) => { if (order[n]) falls[order[n].i] = t; });
      const rout = path.findIndex(p => p[4] === ROUT), met = path.findIndex(p => p[4] === FIGHT), house = dyed(colours[c.house] || "#888888");
      return { ...c, sign: c.house, id, wide, gap, rank, rows, falls, fell: [], routAt: rout < 0 ? 1e9 : rout * battle.every, metAt: met < 0 ? 1e9 : met * battle.every, house, colour: colours[c.house] || "#888888", flag: new THREE.Color(...house), ram: path.some(p => p[4] === RAM),
               cloth: CLOTH[c.side], now: { x: 0, y: 0, face: 0, state: GONE, loose: 0, fight: 0, run: 0, wall: 0, back: 0, men: c.men } };
    });
    // the attackers' camp (and, on an open field, the defenders' too)
    let nt = 0; const pitched = [], cc = new THREE.Color(), q2 = {};
    if (battle.kind !== "raid") for (const s of storm ? [-1] : [-1, 1]) for (let i = 0; i < 44; i++) {
      const a = ((i % 11) - 5) * 9.5 + (hash(i, 1) - 0.5) * 4, b = s * (storm ? 186 : 176) + s * Math.floor(i / 11) * 11 + (hash(i, 2) - 0.5) * 3;
      F.to(a, b, q2);
      if (heightAt(q2.x, q2.z) < 3) continue;
      const slope = Math.abs(high(a + 3, b) - high(a - 3, b)) + Math.abs(high(a, b + 3) - high(a, b - 3));
      if (slope > 3) continue;
      const inWay = things[clamp(Math.floor((b + SIZE / 2) / O), 0, ON - 1) * ON + clamp(Math.floor((a + SIZE / 2) / O), 0, ON - 1)];
      if (inWay?.some(s => Math.hypot(s.x - a, s.y - b) < (s.r || Math.hypot(s.hd, s.hw)) + 3.2)) continue;
      pitched.push({ x: a, y: b, r: 2.3 });
      const big = i === 16 ? 1.8 : 0.85 + hash(i, 4) * 0.35;
      tents.setMatrixAt(nt, new THREE.Matrix4().compose(new THREE.Vector3(q2.x, high(a, b) - 0.12, q2.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), F.yaw + (s < 0 ? 0 : Math.PI) + (hash(i, 3) - 0.5) * 0.4), new THREE.Vector3(big, big, big)));
      tents.setColorAt(nt++, i === 16 ? cc.setRGB(...dyed(colours[s < 0 ? battle.attacker : battle.defender])) : cc.set(["#cfc0a0", "#bda988", "#d8ccb2", "#a8957a"][i % 4]));
    }
    pitched.forEach(thing);
    tents.count = nt; tents.instanceMatrix.needsUpdate = true; tents.instanceColor.needsUpdate = true;
    end = battle.moments.at(-1)?.t ?? 1e9;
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
    o.fight = w(FIGHT); o.wall = w(ONWALL); o.loose = o.fight * 0.6; o.back = 0;
    return o;
  }
  // The two front ranks stand a spear's length apart: a company pressing on another draws its middle back by however
  // much the two would overlap.
  function facing(c, t, o) {
    if (o.fight < 0.05 || c.arm === "horse") return o;
    let best = 1e9;
    for (const q of C) if (q.side !== c.side && q.now.state !== GONE && q.now.state !== ROUT && q.now.wall < 0.5) best = Math.min(best, Math.hypot(q.now.x - o.x, q.now.y - o.y));
    if (best < 14) o.back = Math.max(0, ((Math.ceil(o.men / c.wide) - 1) / 2) * c.rank + 0.8 - best / 2) * o.fight;
    return o;
  }
  // where a man of it stands: his place in the ranks, loosened by fighting, scattered by running, and parted by whatever
  // is in the way
  const soft = (x, W) => (Math.abs(x) < W * 0.6 ? x : Math.sign(x) * W * (0.6 + 0.4 * Math.tanh((Math.abs(x) / W - 0.6) / 0.4)));     // squeezed into -W..W without a jolt
  function stand(c, i, t, o, out) {
    const col = i % c.wide, row = Math.floor(i / c.wide), h1 = hash(c.id * 57 + i, 1) - 0.5, h2 = hash(c.id * 57 + i, 2) - 0.5;
    let wx, wy, wa;
    if (o.wall > 0) {                                    // along the battlements, two deep
      wa = Math.atan2(o.x, o.y) + ((Math.floor(i / 2) - c.men / 4) * 1.15) / WALL; const r = WALL + 0.3 - (i % 2) * 1.0;
      wx = Math.sin(wa) * r; wy = Math.cos(wa) * r;
      if (o.wall >= 1) { out.x = wx; out.y = wy; out.up = floor + WALK; out.face = wa; return out; }
    }
    let u = (col - (c.wide - 1) / 2) * c.gap, v = ((c.rows - 1) / 2 - row) * c.rank - o.back;
    if (c.ram && t < c.routAt && t < (B.gate ?? 1e9)) { u = (i % 2 ? 1 : -1) * (i < 28 ? 0.72 : 2.5 + 0.9 * (Math.floor(i / 2) % 2)); v = i < 28 ? (Math.floor(i / 2) / 14 - 0.5) * 6.4 : (Math.floor((i - 28) / 4) / 14 - 0.62) * 13; }
    const l = o.loose;
    u += h1 * (0.35 + 2.4 * l) + Math.sin(t * 0.9 + h1 * 40) * 0.45 * l; v += h2 * (0.3 + 2.0 * l) + Math.sin(t * 0.7 + h2 * 50) * 0.6 * l;
    if (t > c.routAt) { const far = Math.min(16, (t - c.routAt) * 0.75); u += h1 * far * 2.4; v += h2 * far * 2.4; }
    // through a broken gate they go in a column
    const gate = storm && c.side === 0 ? 1 - clamp((Math.hypot(o.x, o.y + WALL) - 14) / 22, 0, 1) : 0, thin = 1 - 0.72 * ease(gate) * clamp(2 - Math.abs(o.x) / 6, 0, 1);
    if (thin < 1 && !(c.ram && t < (B.gate ?? 1e9))) { u *= thin; v /= Math.sqrt(thin) * (0.5 + 0.5 * thin); }
    const s = Math.sin(o.face), k = Math.cos(o.face);
    out.x = o.x + u * k + v * s; out.y = o.y - u * s + v * k; out.face = o.face + h1 * 0.7 * l;
    if (storm) {                                          // nobody walks through the wall: on it, or in by the gate
      const deep = Math.abs(out.y + WALL + 1), lane = 2.1 + Math.max(0, deep - 6) * 1.1;
      if (c.side === 0 && deep < 24 && thin < 1) { const f = clamp((1 - thin) / 0.4, 0, 1); out.x += (soft(out.x, lane) - out.x) * f; }
      const d = Math.hypot(out.x, out.y) || 1, within = c.side === 1 || Math.hypot(o.x, o.y) < WALL, through = Math.abs(out.x) < 2.7 && out.y < 0;
      if (!within && !through && d < WALL + 3.2) { out.x *= (WALL + 3.2) / d; out.y *= (WALL + 3.2) / d; }
      if (within && !through && d > 27) { const to = 27 + 11.5 * Math.tanh((d - 27) / 11.5); out.x *= to / d; out.y *= to / d; }     // the houses stand round the yard
    }
    rig(t);
    part(out);
    out.up = high(out.x, out.y);
    if (o.wall > 0) { const f = ease(o.wall); out.x += (wx - out.x) * f; out.y += (wy - out.y) * f; out.up += (floor + WALK - out.up) * f; out.face += Math.atan2(Math.sin(wa - out.face), Math.cos(wa - out.face)) * f; }        // up to the wall, or down from it
    return out;
  }

  // --- one man against another --------------------------------------------------------------------------------------
  // Everyone near enough to be made out is held in these lists for a frame, so that men can keep out of each other's
  // way, turn to whoever is in front of them, and answer what he does.
  const N = 1800, X = new Float32Array(N), Z = new Float32Array(N), Y = new Float32Array(N), YAW = new Float32Array(N), PX = new Float32Array(N), PZ = new Float32Array(N), ROOM = new Float32Array(N), FREE = new Float32Array(N), SIDE = new Int8Array(N), FOE = new Int32Array(N), NEXT = new Int32Array(N), HEADS = new Int32Array(4096), WHO = new Array(N), CELL = 1.7;
  const slot = (i, j) => ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0) & 4095;
  // Where he has been jostled to (away from his place in the ranks) and which way he looks are remembered from frame to
  // frame, so he shifts his feet and turns like a man. After a jump in time, or a cut to another part of the field,
  // it is worked out afresh in one go.
  const IDS = 32768, OFFX = new Float32Array(IDS), OFFZ = new Float32Array(IDS), LOOKS = new Float32Array(IDS), SEEN = new Int32Array(IDS), RX = new Float32Array(N), RZ = new Float32Array(N);
  let tick = 1, lastT = -1e9;
  function mingle(n, t) {
    const dt = t - lastT, jump = dt < 0 || dt > 0.6; lastT = t;
    let fresh = 0;
    for (let i = 0; i < n; i++) {
      const id = WHO[i].id; RX[i] = X[i]; RZ[i] = Z[i];
      if (jump || SEEN[id] !== tick) { OFFX[id] = OFFZ[id] = 0; LOOKS[id] = NaN; fresh++; }
      else if (WHO[i].dead < 0) { const f = Math.exp(-dt * (FREE[i] ? 0.7 : 3)); OFFX[id] *= f; OFFZ[id] *= f; }
      X[i] += OFFX[id]; Z[i] += OFFZ[id];
    }
    tick++;
    const all = fresh > n * 0.3, last = all ? 4 : 1, most = all ? 0.7 : 2.4 * dt, push = all ? 0.42 : Math.min(0.42, 9 * dt);
    shoulder(n, last, most, push);
    const turn = 1 - Math.exp(-dt * 7);
    for (let i = 0; i < n; i++) {
      const id = WHO[i].id;
      OFFX[id] = X[i] - RX[i]; OFFZ[id] = Z[i] - RZ[i]; SEEN[id] = tick;
      if (LOOKS[id] === LOOKS[id]) YAW[i] = WHO[i].dead < 0 ? LOOKS[id] + Math.atan2(Math.sin(YAW[i] - LOOKS[id]), Math.cos(YAW[i] - LOOKS[id])) * turn : LOOKS[id];
      LOOKS[id] = YAW[i];
    }
  }
  function shoulder(n, passes, most, push) {
    for (let pass = 0; pass <= passes; pass++) {
      HEADS.fill(-1);
      for (let i = 0; i < n; i++) { const k = slot(Math.floor(X[i] / CELL), Math.floor(Z[i] / CELL)); NEXT[i] = HEADS[k]; HEADS[k] = i; }
      const last = pass === passes, R = last ? 2 : 1;
      for (let i = 0; i < n; i++) {
        PX[i] = PZ[i] = 0; FOE[i] = -1;
        if (!FREE[i]) continue;
        const ci = Math.floor(X[i] / CELL), cj = Math.floor(Z[i] / CELL);
        let best = 3.4, fx = 0, fz = 0;
        for (let a = ci - R; a <= ci + R; a++) for (let b = cj - R; b <= cj + R; b++) for (let j = HEADS[slot(a, b)]; j >= 0; j = NEXT[j]) {
          if (j === i || !FREE[j] || Math.floor(X[j] / CELL) !== a || Math.floor(Z[j] / CELL) !== b || Math.abs(Y[i] - Y[j]) > 2) continue;
          let dx = X[i] - X[j], dz = Z[i] - Z[j], d = Math.hypot(dx, dz);
          const foe = SIDE[i] !== SIDE[j];
          if (last) {
            if (foe && d < 3.4 && FREE[j] > 0.99) { if (d < best) { best = d; FOE[i] = j; } const w = (1 - d / 3.4) ** 2; fx -= (dx / d) * w; fz -= (dz / d) * w; }
            continue;
          }
          const want = ROOM[i] + ROOM[j] + (foe ? 0.5 : 0);
          if (d >= want) continue;
          if (d < 0.02) { dx = i < j ? 0.02 : -0.02; dz = 0; d = 0.02; }
          const f = ((want - d) / d) * push * FREE[i] * FREE[j];
          PX[i] += dx * f; PZ[i] += dz * f;
        }
        if (last && FREE[i] > 0.99 && FOE[i] >= 0) YAW[i] = Math.atan2(fx + Math.sin(YAW[i]) * 0.12, fz + Math.cos(YAW[i]) * 0.12);
      }
      if (!last) for (let i = 0; i < n; i++) if (FREE[i]) { const l = Math.hypot(PX[i], PZ[i]), k = l > most ? most / l : 1; X[i] += PX[i] * k; Z[i] += PZ[i] * k; }
    }
  }
  // What a fighting man is about, blow by blow: [pose, how far through it]. The same man does the same thing at the same
  // moment however it is looked at.
  const DEED = [0, 0], THRUST = 3, LOW = 9, SHOVE = 10, CUT = 11, GUARD = 12, REEL = 13;
  function deed(id, t, sword, foe, out = DEED) {
    const h = hash(id, 7), beat = t / (1.75 + h * 0.75) + h * 13, k = Math.floor(beat), a = hash(id * 3.7, k), f = beat - k;
    out[1] = f;
    if (sword) out[0] = a < 0.6 ? CUT : a < 0.72 ? SHOVE : a < 0.8 ? REEL : GUARD;
    else out[0] = a < 0.36 ? THRUST : a < 0.58 ? LOW : a < 0.7 ? SHOVE : a < 0.77 ? REEL : GUARD;
    if (out[0] === GUARD) {                                // watching: his shield goes up to meet the other's blow
      out[1] = -1;
      if (foe) { const [p, g] = deed(foe.id, t, foe.sword, null, [0, 0]); if (p === THRUST || p === LOW || p === CUT || p === SHOVE) out[1] = g; }
    }
    return out;
  }

  const o = {}, s = {}, w = {}, M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), D = new THREE.Vector3(), LOOK = new THREE.Vector3(), crowdAt = new Uint16Array(260), ONE = new THREE.Vector3(1, 1, 1), FRONT = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
  // one man (and his horse) into whichever of the lists of bodies suits how near he is
  function draw(e, foe, t) {
    const M = WHO[e], c = M.c, d = M.d, h = M.h, x = X[e], y = Y[e], z = Z[e], yaw = YAW[e], size = 0.98 + h * 0.1, L = d < reach && fineMen.n < near ? fineMen : d < mid && crowd.n < crowd.count ? crowd : men;
    if (M.mode && !M.horse) {
      if (foe || (M.front && h < 0.55) || d > 125) [M.pose, M.ph] = deed(M.id, t, M.sword, foe);
      else if (M.pace > 0.7) { M.pose = 1; M.ph = (t * Math.max(M.pace, 1)) / 0.27 + h * 3; }                 // closing up behind the others
      else { const k = t / 5 + h * 9; if (hash(M.id, Math.floor(k)) < 0.22) { M.pose = 14; M.ph = t + h * 20; } else { M.pose = GUARD; M.ph = -1; } }       // nobody in reach: ready, or shouting them on
    }
    if (M.horse) {
      const H = d < reach && fineHorses.n < fineHorses.count ? fineHorses : d < mid && crowdHorses.n < crowdHorses.count ? crowdHorses : horses, hide = HIDES[Math.floor(h * HIDES.length)];
      if (M.dead >= 0) {
        const f = Math.min(1, M.dead / 0.8);
        H.put(x, y, z, yaw, size, 5, M.dead / 0.9, 0, h, hide, c.house);
        L.put(x + Math.cos(yaw) * 1.2 * f, y + (1 - f) * 0.6, z - Math.sin(yaw) * 1.2 * f, yaw, size, 5, M.dead, M.kit, h, c.cloth, c.house);
      } else if (M.mode) {                                  // in the press: the horse rears and strikes, or stands while the rider does
        const beat = t / (2.3 + h) + h * 11, k = Math.floor(beat), f = beat - k, up = hash(M.id, k) < 0.36 ? 0.72 * Math.sin(Math.PI * f) ** 2 : 0;
        H.put(x, y, z, yaw, size, up > 0.001 ? 8 : 1, up > 0.001 ? up : t * 3 + h * 6, 0, h, hide, c.house);
        L.put(x, y + 0.62 * size, z, yaw, size, up > 0.001 ? 17 : 18, up > 0.001 ? up : f, M.kit, h, c.cloth, c.house);
      } else {
        const go = M.go, step = t * (2.5 + go * 1.5) + h * 6;
        H.put(x, y, z, yaw, size, go > 0.35 ? 1 : 0, step, 0, h, hide, c.house);
        L.put(x, y + 0.62 + (go > 0.35 ? 0.1 * Math.abs(Math.sin(step)) : 0), z, yaw, size, 6, t * 5 + h * 9, M.kit, h, c.cloth, c.house);
      }
    } else L.put(x, y, z, yaw, size, M.pose, M.ph, M.kit, h, c.cloth, c.house);
  }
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
    for (const c of C) facing(c, t, c.now);
    let m = 0, nst = 0;
    const won = t > end && C.some(c => c.now.state === ROUT || c.now.state === GONE);
    for (const c of C) {
      const n = c.now, fled = t > c.routAt, wide = c.wide;
      const here = n.state !== GONE;
      const kit = c.arm === "bows" ? 2 : 1, horse = c.arm === "horse";
      const climbs = storm && c.side === 0 && !c.ram && !fled && n.fight > 0.3 && n.wall < 0.1 && Math.hypot(n.x, n.y) > WALL + 1 ? Math.atan2(n.x, n.y) : null;
      const atRest = n.state === 0 && !fled && n.fight < 0.1;
      for (let i = 0; i < c.men; i++) {
        const dies = c.falls[i], dead = t > dies;
        if (!dead && !here) continue;
        let q;
        if (dead) q = c.fell[i] ||= (facing(c, dies, sample(c, dies, o)), o.loose = Math.max(o.loose, 0.4), stand(c, i, dies, o, {}));       // he lies where he fell
        else q = stand(c, i, t, n, s);
        const id = c.id * 211 + i, h = hash(id, 7), captain = c.captain != null && i === (wide >> 1);
        let pose = 0, ph = h * 6.28 + t, climbing = false;
        // up one of the three ladders: from his place to its foot, up it, a blow or two at the top, and down again, thrown or climbing
        if (climbs != null && !dead && i < 9 && !captain) {
          const turn = t / 24 + hash(i, c.id), k = turn - Math.floor(turn), thrown = hash(id, Math.floor(turn)) < 0.55;
          const a = climbs + [-4, 0, 4][i % 3] / WALL, top = 0.86, ex = n.fight > 0.95 ? 1 : 0;
          const foot = clamp(k / 0.14, 0, 1) * (1 - clamp((k - 0.88) / 0.12, 0, 1)) * ex;
          const up = (k < 0.14 ? 0 : k < 0.52 ? (k - 0.14) / 0.38 : k < 0.66 ? 1 : thrown ? 1 - ((k - 0.66) / 0.055) ** 2 : 1 - (k - 0.66) / 0.22) * top * ex, u = Math.max(0, up);
          const r = WALL + 4.75 - u * 2.75 + (thrown && k > 0.66 ? clamp((k - 0.66) / 0.055, 0, 1) * 2.2 : 0), x = Math.sin(a) * r, y = Math.cos(a) * r, g = high(x, y);
          climbing = foot > 0;
          q.x += (x - q.x) * foot; q.y += (y - q.y) * foot; q.up += (g + u * 7 - q.up) * foot; if (foot > 0.5) q.face = a + Math.PI;
          if (climbing) {
            if (foot < 1) { pose = 1; ph = t * 7; }
            else if (k > 0.52 && k < 0.66) { pose = CUT; ph = (t / 1.7 + h) % 1; }
            else if (thrown && k > 0.66) { const T = (k - 0.66) * 24; pose = 5; ph = T < 3 ? T : Math.max(0, 1.6 - (T - 3) * 0.8); }
            else { pose = 7; ph = t * 3 + i; }
          }
        }
        F.to(q.x, q.y, w);
        const d = Math.hypot(w.x - cam.x, q.up - cam.y, w.z - cam.z), yaw = F.yaw + q.face;
        if (d > 1400) continue;
        // out of sight men are left out, except near by, where one's shadow may still reach into the picture
        const ahead = (w.x - cam.x) * LOOK.x + (q.up + 1 - cam.y) * LOOK.y + (w.z - cam.z) * LOOK.z;
        if (d > 14 && ahead < d * seen) continue;
        if (d < 130) crowdAt[Math.floor(d * 2)]++;
        const inFight = n.fight > 0.4 && !fled, lost = c.metAt + 14 + hash(id, 9) * 160, sword = kit === 1 && !horse && (captain ? t > c.metAt - 3 : climbing && pose === CUT || (h < 0.62 && t > lost));
        let mode = 0;                                       // 1: settle what he does once we know who is in front of him
        if (dead) { pose = 5; ph = t - dies; }
        else if (climbing) { /* (as above) */ }
        else if (c.ram && !fled && n.state === RAM) { pose = 7; ph = t * 2.2; }
        else if (kit === 2 && (n.state === SHOOT || n.wall > 0.5)) { pose = 4; ph = t / 4.4 + h; }
        else if (n.wall > 0.5) { const k = t / 5.5 + h, f = k - Math.floor(k); if (t > 40 && hash(id, Math.floor(k)) < 0.6) { pose = 15; ph = f * 1.6; } else { pose = GUARD; ph = -1; } }
        else if (climbs != null && h < 0.7) { pose = 8; ph = t + h * 9; }
        else if (inFight) { mode = 1; }
        else if (n.pace > 0.35) { pose = n.pace > 2.4 ? 2 : 1; ph = (t * Math.max(n.pace, 1)) / (pose === 2 ? 0.42 : 0.27) + h * (fled ? 6 : 0.7); }
        else if (won && atRest && h < 0.75) { pose = 14; ph = t * (0.9 + h * 0.4) + h * 20; }
        else if (atRest && kit === 1 && t < 90 && Math.sin(t * 0.21 + c.id * 1.7) > 0.1 && h < 0.8) { pose = 16; ph = t * 4.2 + hash(id, 4) * 0.7; }        // waiting: they beat their shields
        const near_ = d < 125 && m < N;
        const e = near_ ? m++ : N - 1;
        X[e] = w.x; Y[e] = q.up; Z[e] = w.z; YAW[e] = yaw; SIDE[e] = c.side; ROOM[e] = horse ? 0.95 : 0.41;
        FREE[e] = climbing || n.wall > 0 || (c.ram && !fled && t < (B.gate ?? 1e9)) ? 0 : dead ? 0 : 1;
        const M = WHO[e] ||= {};
        M.c = c; M.id = id; M.h = h; M.d = d; M.pose = pose; M.ph = ph; M.mode = mode; M.sword = sword; M.dead = dead ? t - dies : -1; M.horse = horse; M.go = inFight ? 0 : n.pace; M.pace = n.pace; M.front = i < wide * 2;
        M.kit = (captain ? (sword ? 5 : 3) : sword ? 4 : kit) + 10 * ((c.sign - 1) % 10); M.house = c.house;
        if (!near_) draw(e, null, t);
      }
    }
    if (rig(t).on) {
      F.to(RIG.x, RIG.y, w); ram.visible = true;
      ram.position.set(w.x, high(RIG.x, RIG.y) - 0.02, w.z); ram.rotation.y = F.yaw + RIG.face;
      trunk.position.z = RIG.crewed && RIG.state === RAM ? 0.9 * Math.pow(Math.max(0, Math.sin(t * 2.2)), 3) - 0.5 : 0;
    }
    mingle(m, t);
    for (let i = 0; i < m; i++) draw(i, FOE[i] >= 0 ? WHO[FOE[i]] : null, t);

    for (const c of C) {
      const n = c.now, fled = t > c.routAt, wide = c.wide, here = n.state !== GONE, kit = c.arm === "bows" ? 2 : 1;
      if (!here) continue;
      // its banner, beside the captain's place
      if (!fled || t - c.routAt < 3) { sample(c, t, o); stand(c, Math.min(c.men - 1, (wide >> 1) + 1), t, n, s); F.to(s.x, s.y, w); flags.set(nf++, w.x, s.up + (c.arm === "horse" ? 0.7 : 0), w.z, Math.PI * 0.25 + 0.2 * Math.sin(time * 0.3), 1.15, c.flag); }
      // arrows: each archer looses one every four seconds or so
      if (c.arm === "bows" && (n.state === SHOOT || n.wall > 0.5)) {
        let e = null, best = 1e9;
        for (const q of C) if (q.side !== c.side && q.now.state !== GONE && q.now.state !== ROUT) { const d = Math.hypot(q.now.x - n.x, q.now.y - n.y); if (d < best) { best = d; e = q; } }
        if (e && best < 100) for (let i = 0; i < n.men && na < 900; i++) {
          const beat = t / 4.4 + hash(c.id * 211 + i, 7), fly = (0.7 + best / 42) / 4.4, age = (beat - Math.floor(beat) + 0.1) % 1;       // (his bow is loosed as the pose lets go, nine tenths of the way through)
          if (age > fly) continue;
          const f = age / fly, shot = Math.floor(beat + 0.1), a = stand(c, i, t, n, s), ax = a.x, ay = a.y, au = a.up + 1.5;
          const ex = e.now.x + (hash(i, shot) - 0.5) * 13, ey = e.now.y + (hash(shot, i + 9) - 0.5) * 9, eu = high(ex, ey) + (e.now.wall > 0.5 ? WALK : 0) + 0.4, arc = 2 + best * 0.17;
          const at = k => { F.to(ax + (ex - ax) * k, ay + (ey - ay) * k, w); return [w.x, au + (eu - au) * k + arc * 4 * k * (1 - k), w.z]; };
          const p = at(f), q = at(Math.min(1.02, f + 0.02));
          D.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
          arrows.setMatrixAt(na++, M4.compose(V.set(...p), Q.setFromUnitVectors(FRONT, D), ONE));
        }
      }
      // stones, thrown down from the wall on whoever is under it
      if (c.arm !== "bows" && n.wall > 0.5 && t > 40) {
        let e = null, best = 34;
        for (const q of C) if (q.side !== c.side && q.now.state !== GONE && q.now.state !== ROUT) { const d = Math.hypot(q.now.x - n.x, q.now.y - n.y); if (d < best) { best = d; e = q; } }
        if (e) for (let i = 0; i < n.men && nst < 160; i++) {
          const id = c.id * 211 + i, k = t / 5.5 + hash(id, 7), at = (k - Math.floor(k)) * 5.5 - 2.25;           // (it leaves his hands as his arms come over)
          if (hash(id, Math.floor(k)) >= 0.6 || at < 0 || at > 1.5) continue;
          const a = stand(c, i, t, n, s), out_ = 1 + at * (3 + 2.5 * hash(id, k | 0)), x = a.x * (1 + out_ / WALL), y = a.y * (1 + out_ / WALL), up = a.up + 2 + 1.5 * at - 4.9 * at * at;
          if (up < high(x, y)) continue;
          F.to(x, y, w); stones.setMatrixAt(nst++, M4.compose(V.set(w.x, up, w.z), Q.setFromAxisAngle(UP, at * 7 + i), ONE));
        }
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
    flags.done(nf); stones.count = nst; stones.instanceMatrix.needsUpdate = true; arrows.count = na; arrows.instanceMatrix.needsUpdate = true; ladders.count = nl; ladders.instanceMatrix.needsUpdate = true;
  }

  // where the eye should be: the middle of whatever is happening, or the k-th company that is in the thick of it
  function middle(t, out = {}) {
    let x = 0, y = 0, n = 0;
    for (const c of C) { const p = sample(c, t, o); if (p.state === GONE || p.state === ROUT) continue; const k = c.men * 0.012 + p.fight * 1.6 + (p.state === RAM ? 2 : 0); x += p.x * k; y += p.y * k; n += k; }
    out.x = n ? x / n : 0; out.y = n ? y / n : 0;
    return out;
  }
  // where company c's front meets the enemy's, and which way the enemy is: { x, y, dx, dy }, or null if nobody is in reach
  function clash(c, t, out = {}) {
    facing(c, t, sample(c, t, o));
    const x = o.x, y = o.y, mine = Math.max(0, ((Math.ceil(o.men / c.wide) - 1) / 2) * c.rank - o.back);
    if (o.state !== FIGHT || o.wall > 0.1) return null;
    let q = null, best = 26;
    for (const e of C) if (e.side !== c.side) { sample(e, t, o); if (o.state === GONE || o.state === ROUT || o.wall > 0.5) continue; const d = Math.hypot(o.x - x, o.y - y); if (d < best && d > 0.5) { best = d; out.dx = (o.x - x) / d; out.dy = (o.y - y) / d; q = e; } }
    if (!q) return null;
    out.gap = best;
    const on = Math.min(mine + 0.8, best * 0.6);
    out.x = x + out.dx * on; out.y = y + out.dy * on;
    return out;
  }
  function thick(t, k) {
    const L = C.filter(c => { const p = sample(c, t, o); return p.state === FIGHT || p.state === RAM; }), 
      // (the best to look at: hard at it, face to face, with nobody else's backs in the way)
      H = L.map(c => { const h = c.arm !== "bows" && clash(c, t, w); if (!h) return null; const x = h.x, y = h.y; let by = h.gap * 0.4 + (c.now.men < 12 ? 3 : 0); for (const q of C) if (q !== c) { sample(q, t, o); if (o.state !== GONE && o.state !== ROUT && Math.hypot(o.x - x, o.y - y) < 12) by++; } return { c, by }; }).filter(Boolean).sort((a, b) => a.by - b.by || a.c.id - b.c.id).slice(0, 4).map(h => h.c), M = H.length ? H : L.length ? L : C.filter(c => { const s = sample(c, t, o).state; return s !== GONE && s !== ROUT; });
    return M.length ? M[k % M.length] : null;
  }
  return { group, load, unload, update, middle, thick, clash, high, get frame() { return F; }, get companies() { return C; }, get near() { return { X, Y, Z, YAW, WHO, FREE, FOE }; },
           where(c, t, out = {}) { facing(c, t, sample(c, t, o)); stand(c, c.wide >> 1, t, o, s); F.to(s.x, s.y, out); out.y = s.up; out.state = o.state; return out; } };
}
