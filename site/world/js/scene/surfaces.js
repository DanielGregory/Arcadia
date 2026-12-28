// What things are made of: the fine detail of the ground, rock, stone walls and water, worked out
// for every pixel in the shaders instead of stored in big pictures.
//
// Three small repeating textures are made at startup and shared by everything:
//   noiseTexture()   four different cloudy patterns, one in each of red, green, blue and alpha
//   slopeTexture()   how steeply the first of those rises across and up (for bumps the light catches)
//   rippleTexture()  the slope of a patch of rippled water (many small waves added together)
// Reading them at several sizes at once (300 m, 50 m, 9 m, 2 m ...) gives detail at every distance,
// and because the sizes don't divide into each other the eye never finds the repeat. The graphics
// card's mipmaps blur them out far away, so nothing shimmers.
//
// The land's colours still come from world/ground.js (sand, grass, forest floor ...), one per grid
// point. A grid point every 5-10 m can only say roughly what a place is; the shader here adds what
// is seen from close up: rock breaking through where it is steep, layers in the cliffs, bushes on
// the hillsides, tufts and gravel underfoot.

import * as THREE from "../../vendor/three.module.min.js";

const SIZE = 256;
let noiseTex = null, rippleTex = null, slopeTex = null;

// Value noise that repeats every `period` cells, so the texture's edges join up.
function tileNoise(period, seed) {
  const g = new Float32Array(period * period);
  let a = seed >>> 0;
  for (let i = 0; i < g.length; i++) {              // mulberry32, as in layout.js
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    g[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return (u, v) => {                                 // u, v in 0..1
    const x = u * period, y = v * period, ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => g[((j % period) * period) + (i % period)];
    const p = at(ix, iy), q = at(ix + 1, iy), r = at(ix, iy + 1), s = at(ix + 1, iy + 1);
    return p + (q - p) * fx + (r - p) * fy + (p - q - r + s) * fx * fy;
  };
}

function finish(data) {
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// red: soft clouds; green: another set; blue: ridges and cracks; alpha: fine grain
export function noiseTexture() {
  if (noiseTex) return noiseTex;
  // Every other layer is turned 45 degrees ((u, v) -> (u + v, v - u) still repeats), and none sits
  // square on another, or the grid they are made from would show as a weave.
  const oct = (base, n, seed) => Array.from({ length: n }, (_, i) => {
    const f = tileNoise(base << i, seed + i * 101), wrap = t => t - Math.floor(t);
    return i % 2 ? (u, v) => f(wrap(u + v + 0.13 * i), wrap(v - u + 0.37 * i)) : (u, v) => f(wrap(u + 0.21 * i), wrap(v + 0.09 * i));
  });
  const R = oct(6, 5, 1), G = oct(8, 5, 900), B = oct(5, 5, 1800), A = oct(48, 2, 2700);
  const sum = (set, u, v, ridged) => {
    let s = 0, amp = 0.5, tot = 0;
    for (const f of set) { const n = f(u, v); s += amp * (ridged ? 1 - Math.abs(n * 2 - 1) : n); tot += amp; amp *= 0.5; }
    return s / tot;
  };
  const d = new Uint8Array(SIZE * SIZE * 4);
  const stretch = (v, k) => Math.max(0, Math.min(255, ((v - 0.5) * k + 0.5) * 255));   // use the whole 0..1 range
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const u = i / SIZE, v = j / SIZE, k = (j * SIZE + i) * 4;
    d[k] = stretch(sum(R, u, v), 1.7);
    d[k + 1] = stretch(sum(G, u, v), 1.7);
    d[k + 2] = stretch(sum(B, u, v, true), 1.5);
    d[k + 3] = stretch(sum(A, u, v), 1.3);
  }
  return (noiseTex = finish(d));
}

// The slope of the red pattern less its cracks (blue): red = across, green = up. Leaning a surface's
// normal by this makes the pattern stand out in relief.
export function slopeTexture() {
  if (slopeTex) return slopeTex;
  const n = noiseTexture().image.data, d = new Uint8Array(SIZE * SIZE * 4), M = SIZE - 1;
  const h = (i, j) => { const k = ((j & M) * SIZE + (i & M)) * 4; return n[k] + n[k + 2] * 0.5; };
  const enc = v => Math.max(0, Math.min(255, 128 + v * 2.6));
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const k = (j * SIZE + i) * 4;
    d[k] = enc(h(i + 1, j) - h(i - 1, j)); d[k + 1] = enc(h(i, j + 1) - h(i, j - 1)); d[k + 2] = 0; d[k + 3] = 255;
  }
  return (slopeTex = finish(d));
}

// The slope (red: east-west, green: north-south) of a patch of water: 48 waves that each fit the
// patch a whole number of times, mostly running one way as wind-blown water does. Blue: the height.
export function rippleTexture() {
  if (rippleTex) return rippleTex;
  const W = [];
  for (let i = 0; i < 48; i++) {
    const a = 0.6 + (((i * 0.618) % 1) - 0.5) * 2.6, len = 2 + Math.pow((i * 0.377) % 1, 1.5) * 22;
    const kx = Math.round(Math.cos(a) * len), ky = Math.round(Math.sin(a) * len);
    if (kx || ky) W.push({ kx, ky, amp: 1 / Math.pow(Math.hypot(kx, ky), 1.25), ph: i * 2.4 });
  }
  const gx = new Float32Array(SIZE * SIZE), gy = new Float32Array(SIZE * SIZE), h = new Float32Array(SIZE * SIZE);
  let m = 0, mh = 0;
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const k = j * SIZE + i;
    for (const w of W) {
      const p = ((w.kx * i + w.ky * j) / SIZE) * Math.PI * 2 + w.ph, c = Math.cos(p) * w.amp;
      gx[k] += c * w.kx; gy[k] += c * w.ky; h[k] += Math.sin(p) * w.amp;
    }
    m = Math.max(m, Math.abs(gx[k]), Math.abs(gy[k])); mh = Math.max(mh, Math.abs(h[k]));
  }
  const d = new Uint8Array(SIZE * SIZE * 4);
  for (let k = 0; k < SIZE * SIZE; k++) {
    d[k * 4] = (gx[k] / m * 0.5 + 0.5) * 255; d[k * 4 + 1] = (gy[k] / m * 0.5 + 0.5) * 255;
    d[k * 4 + 2] = (h[k] / mh * 0.5 + 0.5) * 255; d[k * 4 + 3] = 255;
  }
  return (rippleTex = finish(d));
}

// --- helpers for the shader patches ------------------------------------------------------------
// Pass each pixel's place and facing in the world to the fragment shader.
const WORLD_VS_HEAD = `#include <common>
  varying vec3 vWp; varying vec3 vWn;`;
const WORLD_VS = `#include <begin_vertex>
  #ifdef USE_INSTANCING
    mat4 placeW = modelMatrix * instanceMatrix;
  #else
    mat4 placeW = modelMatrix;
  #endif
  vWp = (placeW * vec4(transformed, 1.0)).xyz;
  vWn = mat3(placeW) * objectNormal;`;
// lean: how far the surface tips, in the world's directions; added up with the colour, used when the
// light is worked out.
const WORLD_FS_HEAD = `#include <common>
  uniform sampler2D tNoise, tSlope;
  varying vec3 vWp; varying vec3 vWn;
  vec3 lean = vec3(0.0);
  const mat2 TURN = mat2(0.829, 0.559, -0.559, 0.829);      // 34 degrees: never square with the cliff's edges
  vec3 triLean(vec3 p, vec3 w) {
    vec2 a = (texture2D(tSlope, TURN * p.zy).rg - 0.5) * TURN, b = (texture2D(tSlope, TURN * p.xz).rg - 0.5) * TURN, c = (texture2D(tSlope, TURN * p.xy).rg - 0.5) * TURN;
    return vec3(0.0, a.y, a.x) * w.x + vec3(b.x, 0.0, b.y) * w.y + vec3(c.x, c.y, 0.0) * w.z;
  }
  // a pattern laid on from three sides, so it doesn't stretch down steep faces
  vec4 tri(vec3 p, vec3 w) {
    return texture2D(tNoise, TURN * p.zy) * w.x + texture2D(tNoise, TURN * p.xz) * w.y + texture2D(tNoise, TURN * p.xy) * w.z;
  }`;
const BUMP = `#include <normal_fragment_maps>
  {
    vec3 L = lean * smoothstep(3000.0, 200.0, length(vViewPosition));
    vec3 Nw = normalize(vWn);
    L -= Nw * dot(L, Nw);                       // along the surface only
    normal = normalize(normal - (viewMatrix * vec4(L, 0.0)).xyz);
  }`;

function patchWorld(shader) {
  shader.uniforms.tNoise = { value: noiseTexture() };
  shader.uniforms.tSlope = { value: slopeTexture() };
  shader.vertexShader = shader.vertexShader.replace("#include <common>", WORLD_VS_HEAD).replace("#include <begin_vertex>", WORLD_VS);
}

// --- the ground ----------------------------------------------------------------------------------
export function groundMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = "ground";
  mat.onBeforeCompile = shader => {
    patchWorld(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", WORLD_FS_HEAD)
      .replace("#include <specularmap_fragment>", `
        {
          vec3 N = normalize(vWn), W = pow(abs(N), vec3(4.0));
          W /= W.x + W.y + W.z;
          float far = length(vViewPosition);
          vec2 p = vWp.xz;
          vec4 a = texture2D(tNoise, p / 410.0), b = texture2D(tNoise, p / 67.0), c = texture2D(tNoise, p / 13.0), d = texture2D(tNoise, p / 3.1);
          vec3 ground = diffuseColor.rgb;
          float bare = smoothstep(0.30, 0.40, ground.r);                 // sand, roads, tilled earth: no bushes there
          // broad changes of colour across a hillside: greener hollows, bleached grass on the rises
          ground *= mix(vec3(0.76, 0.79, 0.74), vec3(1.24, 1.02, 0.96), smoothstep(0.25, 0.75, a.r * 0.6 + b.g * 0.4));
          ground *= 0.50 + 0.46 * c.r + 0.26 * d.r + 0.30 * d.a;                      // tufts and gravel
          // bushes: dark, rounded clumps, thicker in some places than others
          float clump = texture2D(tNoise, p / 96.0 + 0.37).g * 0.72 + c.g * 0.28;
          float thick = mix(0.70, 0.50, smoothstep(0.3, 0.7, a.g));
          float bush = smoothstep(thick, thick + 0.07, clump) * (1.0 - bare) * smoothstep(3.5, 7.0, vWp.y) * (1.0 - smoothstep(500.0, 800.0, vWp.y));
          ground = mix(ground, vec3(0.060, 0.078, 0.028) * (0.7 + 0.9 * c.r), bush * 0.82);
          // rock: where it is steep, with a ragged edge; layered, cracked and weathered
          float steep = 1.0 - N.y;
          float rock = smoothstep(0.27, 0.36, steep + (b.r - 0.5) * 0.26 + (c.r - 0.5) * 0.12);
          rock = max(rock, smoothstep(0.66, 0.78, b.b) * smoothstep(0.07, 0.16, steep) * (1.0 - bare));   // outcrops
          if (rock > 0.01) {
            vec4 r1 = tri(vWp / vec3(74.0, 52.0, 74.0), W), r2 = tri(vWp / vec3(17.0, 11.0, 17.0), W), r3 = tri(vWp / 4.3, W);
            // from far off, bigger patterns take over from these, whose repeats would show as a grid
            float faraway = smoothstep(500.0, 1800.0, far);
            if (faraway > 0.0) {
              r1 = mix(r1, tri(vWp / vec3(530.0, 370.0, 530.0), W), faraway);
              r2 = mix(r2, tri(vWp / vec3(141.0, 97.0, 141.0), W), faraway);
            }
            float strata = texture2D(tNoise, vec2(vWp.y / 420.0 + b.r * 0.10 + r1.g * 0.06, (vWp.x + vWp.z) / 1900.0)).g;   // tilted, wandering layers
            float cracks = smoothstep(0.62, 0.92, r2.b) * 0.6 + smoothstep(0.6, 0.95, r1.b) * 0.5;
            vec3 stone = mix(vec3(0.33, 0.245, 0.155), vec3(0.66, 0.54, 0.38), smoothstep(0.25, 0.8, r1.r * 0.46 + strata * 0.18 + r2.r * 0.36));
            stone = mix(stone, vec3(0.50, 0.33, 0.19), smoothstep(0.55, 0.8, r1.g) * 0.45);                 // iron stains
            stone *= (1.0 - 0.45 * cracks) * (0.78 + 0.42 * r3.r);
            stone = mix(stone, vec3(0.075, 0.09, 0.035), smoothstep(0.52, 0.64, r2.g * 0.6 + b.g * 0.4) * smoothstep(0.62, 0.30, steep) * 0.85);   // scrub in the ledges
            ground = mix(ground, stone, rock);
            lean = (triLean(vWp / vec3(74.0, 52.0, 74.0), W) * 1.1 + triLean(vWp / vec3(17.0, 11.0, 17.0), W) * 1.1 + triLean(vWp / 4.3, W) * 0.5) * rock;
          }
          vec2 tuft = (texture2D(tSlope, p / 13.0).rg - 0.5) * 0.5 + (texture2D(tSlope, p / 3.1).rg - 0.5) * 0.3 * smoothstep(300.0, 60.0, far);
          lean += vec3(tuft.x, 0.0, tuft.y) * (1.0 - rock) * (0.6 + bush);
          // the wet edge of the beach
          ground *= mix(0.62, 1.0, smoothstep(0.1, 1.1, vWp.y + (c.r - 0.5) * 0.5));
          diffuseColor.rgb = ground;
        }
        #include <specularmap_fragment>`)
      .replace("#include <normal_fragment_maps>", BUMP);
  };
  return mat;
}

// --- cut stone: quays, retaining walls, stairs, paving ---------------------------------------------
// Courses of blocks with joints between them, laid on by world position. `block` = [length, height].
export function stoneMaterial(color, { block = [1.3, 0.55], rough = false, ...rest } = {}) {
  const mat = new THREE.MeshLambertMaterial({ color, ...rest });
  mat.name = rough ? "rock" : "stone";
  mat.onBeforeCompile = shader => {
    patchWorld(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", WORLD_FS_HEAD + `
        float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace("#include <specularmap_fragment>", `
        {
          vec3 N = normalize(vWn), A = abs(N), W = pow(A, vec3(4.0)); W /= W.x + W.y + W.z;
          vec4 n1 = tri(vWp / 9.0, W), n2 = tri(vWp / 2.1, W);
          float far = length(vViewPosition);
          ${rough ? `
          vec4 n0 = tri(vWp / vec3(41.0, 23.0, 41.0), W);
          diffuseColor.rgb *= (0.55 + 0.75 * n0.r) * (0.75 + 0.45 * n1.r) * (1.0 - 0.4 * smoothstep(0.6, 0.9, n1.b));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.45, 0.42, 0.36), smoothstep(2.6, 0.4, vWp.y));   // the tide line
          lean = triLean(vWp / vec3(41.0, 23.0, 41.0), W) * 1.1 + triLean(vWp / 9.0, W) * 0.9;` : `
          // along the wall and up it (or across the ground, for the tops of things)
          vec2 side = normalize(vec2(-N.z, N.x) + 1e-4);
          vec2 q = A.y > 0.7 ? vWp.xz : vec2(dot(vWp.xz, side), vWp.y);
          vec2 size = A.y > 0.7 ? vec2(${block[0].toFixed(2)}, ${(block[0] * 0.8).toFixed(2)}) : vec2(${block[0].toFixed(2)}, ${block[1].toFixed(2)});
          float row = floor(q.y / size.y);
          vec2 cell = vec2(q.x / size.x + h2(vec2(row, 3.0)) , q.y / size.y), f = fract(cell);
          vec2 e = min(f, 1.0 - f) * size;
          float near = smoothstep(260.0, 60.0, far);
          float joint = 1.0 - smoothstep(0.015, 0.06, min(e.x, e.y));
          diffuseColor.rgb *= 0.80 + 0.32 * n1.r + 0.14 * n2.r;
          diffuseColor.rgb *= 1.0 + (h2(floor(cell)) - 0.5) * 0.22 * near;
          diffuseColor.rgb *= 1.0 - 0.36 * joint * near;
          lean = triLean(vWp / 2.1, W) * 0.25 * near;`}
        }
        #include <specularmap_fragment>`)
      .replace("#include <normal_fragment_maps>", BUMP);
  };
  return mat;
}
