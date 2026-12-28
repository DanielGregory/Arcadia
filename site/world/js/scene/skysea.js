// The sky dome and the sea: two custom shaders driven by the day cycle.
//
// Sky: a gradient from the horizon colour up to the zenith colour; layered clouds (two decks of
// drifting noise, flattened toward the horizon, lit gold at the edges facing the sun and shaded
// underneath); a small bright sun with a wide soft glow; a pale moon and twinkling stars at night.
// Sea: a flat plane whose surface normal is bent by a texture of ripples, read at four sizes that
// drift different ways (surfaces.js); it reflects the sky
// (more at grazing angles, the Fresnel effect) and catches the sun in a glittering path of
// highlights: the "glint" that runs from the horizon to the shore at golden hour.

import * as THREE from "../../vendor/three.module.min.js";
import { noiseTexture, rippleTexture } from "./surfaces.js";

export function makeSky() {
  const uniforms = {
    zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() },
    sunUp: { value: 1 }, stars: { value: 0 }, moonDir: { value: new THREE.Vector3() }, time: { value: 0 },
    tNoise: { value: noiseTexture() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,   // drawn first, behind everything
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;                       // always at the far plane
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 zenith, horizon, sunDir, sunColor, moonDir;
      uniform float sunUp, stars, time;
      uniform sampler2D tNoise;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      // one deck of cloud, seen in direction d: puffs on a plane above, stretched along the horizon
      vec2 deck(vec3 d, float height, float scale, vec2 drift, float cover) {
        vec2 p = d.xz / (d.y + 0.06) * height * scale + drift;
        p.y *= 1.8;
        float n = fbm(p);
        float dens = smoothstep(cover, cover + 0.22, n);
        float thick = smoothstep(cover, cover + 0.45, fbm(p + vec2(0.35, 0.2)));   // a step toward the sun's side
        return vec2(dens, thick);
      }
      // the big clouds: heaped cumulus standing over the horizon. at = (how far round, how high).
      // (The first number counts whole repeats round the sky, so there is no seam.)
      float heap(vec2 at) {
        float u = at.x / 6.28318 + time * 0.00012;
        float n = textureLod(tNoise, vec2(u * 3.0, at.y * 1.35), 0.0).r * 0.58
                + textureLod(tNoise, vec2(u * 10.0, at.y * 4.6 + 0.3), 0.0).g * 0.29
                + textureLod(tNoise, vec2(u * 31.0, at.y * 15.0), 0.0).r * 0.13;
        // flat undersides near the horizon, thinning out toward the top of the sky
        return n - 0.055 - 0.42 * smoothstep(0.16, 0.50, at.y) - 0.20 * smoothstep(0.075, 0.015, at.y);
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizon, zenith, pow(smoothstep(0.0, 0.36, h), 0.72));   // the warm band hugs the horizon; blue above
        col = mix(col, horizon * 0.82, smoothstep(0.0, -0.25, h));              // below the horizon
        float s = max(dot(d, sunDir), 0.0);
        float above = smoothstep(-0.12, 0.02, sunDir.y);
        col *= 0.74;                                                             // (keeps the gold saturated, not washed out)
        col += sunColor * (pow(s, 6.0) * 0.1 + pow(s, 60.0) * 0.22 + pow(s, 6000.0) * 0.25) * above;  // the glow
        // clouds: two decks; dark undersides, bright gold edges where they face the sun
        if (h > 0.0) {
          float fade = smoothstep(0.0, 0.12, h);
          // (at night: dim grey-blue, just lit by the moon)
          vec3 shade = mix(zenith * 0.5 + horizon * 0.28 + vec3(0.05, 0.03, 0.06), vec3(0.035, 0.045, 0.08), stars);
          vec3 lit = mix(horizon * 1.2 + sunColor * 0.7, vec3(0.1, 0.12, 0.19), stars);
          float toward = pow(s, 3.0);
          for (int k = 1; k < 2; k++) {                // a high thin veil, then the big clouds in front
            float fk = float(k);
            vec2 c = deck(d, 1.0 + fk * 0.6, 0.26 + fk * 0.34, vec2(time * (0.004 + fk * 0.003), fk * 3.7), 0.45 + fk * 0.07);
            float edge = c.x * (1.0 - c.y);                                       // thin edges catch the light
            vec3 cc = mix(shade, lit, 0.35 + 0.65 * (1.0 - c.y) * (0.4 + 0.6 * sunUp));
            cc += sunColor * (edge * 1.4 + toward * 0.6) * sunUp * (1.0 - stars);
            col = mix(col, cc, c.x * fade * 0.35);
          }
          vec2 at = vec2(atan(d.z, d.x), h);
          float body = heap(at), dens = smoothstep(0.49, 0.56, body);
          if (dens > 0.0) {
            // light: is there less cloud a step toward the sun? then this side is lit
            vec2 sunAt = vec2(atan(sunDir.z, sunDir.x) - at.x, max(sunDir.y, 0.0) + 0.22 - at.y);
            sunAt.x = atan(sin(sunAt.x), cos(sunAt.x));
            vec2 st = sunAt / max(length(sunAt), 0.001) * vec2(0.05, 0.035);
            float lit2 = clamp(0.5 + (body - heap(at + st)) * 4.5, 0.0, 1.0);
            vec3 dark = mix(horizon * 0.42 + zenith * 0.34, vec3(0.012, 0.016, 0.030), stars);
            vec3 bright = mix(horizon * 0.62 + sunColor * 0.42 + vec3(0.06), vec3(0.050, 0.058, 0.082), stars);
            vec3 cc = mix(dark, bright, lit2);
            cc += sunColor * (1.0 - smoothstep(0.49, 0.62, body)) * (0.12 + 0.7 * pow(s, 6.0)) * sunUp * (1.0 - stars);   // a bright rim near the sun
            cc = mix(cc, col, smoothstep(0.12, 0.015, h) * 0.75);                      // far ones sink into the haze
            col = mix(col, cc, dens * mix(0.92, 0.75, stars));
          }
        }
        col += vec3(1.0, 0.95, 0.85) * 5.0 * smoothstep(0.99990, 0.99995, s) * above;    // the disk: small and white-hot
        // night: stars on a fixed grid of directions, twinkling
        vec3 g = floor(d * 260.0);
        float star = step(0.9975, hash(g)) * (0.6 + 0.4 * sin(time * 2.0 + hash(g + 1.0) * 30.0));
        col += vec3(0.9, 0.92, 1.0) * star * stars * smoothstep(0.02, 0.2, h);
        float m = max(dot(d, moonDir), 0.0);
        col += vec3(0.85, 0.88, 1.0) * (smoothstep(0.9993, 0.9996, m) * 1.6 + pow(m, 200.0) * 0.12) * stars;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  // the dome is centred on the camera wherever it goes (it is drawn at the far plane anyway)
  return { mesh, uniforms, follow(camera) { mesh.position.copy(camera.position); } };
}

// The sea needs to know how deep the water is under each point, for the turquoise shallows and the
// foam along the shore. Bake heightAt() near the coast into a small texture once, at startup.
// (Bytes, not floats: every phone can filter them smoothly.) height = value * 16 - 8 metres.
export function shoreTexture(heightAt, rect = { x: -40, z: -560, w: 420, d: 1000 }, nx = 192, nz = 448) {
  const data = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const h = heightAt(rect.x + (rect.w * i) / (nx - 1), rect.z + (rect.d * j) / (nz - 1));
    data[j * nx + i] = Math.round(Math.min(1, Math.max(0, (h + 8) / 16)) * 255);
  }
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, rect: new THREE.Vector4(rect.x, rect.z, rect.w, rect.d) };
}

// The same for the whole island, but coarser (about 16 m per texel): made in a worker after
// startup, so until it arrives the sea away from the city is simply deep.
export function islandShoreTexture({ data, rect, nx, nz }) {
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, rect: new THREE.Vector4(rect.x, rect.z, rect.w, rect.d) };
}

export function makeSea(shore) {
  const none = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
  none.needsUpdate = true;
  const uniforms = {
    shoreTex: { value: shore.tex }, shoreRect: { value: shore.rect },
    islandTex: { value: none }, islandRect: { value: new THREE.Vector4(0, 0, 0, 0) },
    tRipple: { value: rippleTexture() }, tNoise: { value: noiseTexture() },
    time: { value: 0 }, sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() },
    sunUp: { value: 1 }, zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
    ambient: { value: new THREE.Color() }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0.0012 },
    lightDir: { value: new THREE.Vector3() }, night: { value: 0 },
    deep: { value: new THREE.Color("#0c4657") }, shallow: { value: new THREE.Color("#23788a") },
    turquoise: { value: new THREE.Color("#63b7a6") },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float time, sunUp, fogDensity, night;
      uniform vec3 sunDir, sunColor, zenith, horizon, ambient, fogColor, lightDir, deep, shallow, turquoise;
      uniform sampler2D shoreTex, islandTex, tRipple, tNoise; uniform vec4 shoreRect, islandRect;
      varying vec3 vWorld;
      // depth of water here, from the baked land heights: the fine map round the city, else the
      // coarse one round the whole island, else deep
      float waterDepth(vec2 p) {
        vec2 uv = (p - shoreRect.xy) / shoreRect.zw;
        if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0))))
          return -(texture2D(shoreTex, uv).r * 16.0 - 8.0);
        if (islandRect.z > 0.0) {
          uv = (p - islandRect.xy) / islandRect.zw;
          if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0))))
            return -(texture2D(islandTex, uv).r * 16.0 - 8.0);
        }
        return 30.0;
      }
      // the surface's slope: the same ripples at four sizes, each drifting its own way, so the
      // pattern never repeats to the eye. The smallest fade with distance (they'd only sparkle).
      vec2 slope(vec2 q) { return texture2D(tRipple, q).rg * 2.0 - 1.0; }
      vec2 waves(vec2 p, float dist) {
        mat2 r1 = mat2(0.80, 0.60, -0.60, 0.80), r2 = mat2(0.34, -0.94, 0.94, 0.34);
        vec2 g = slope(p / 230.0 + time * vec2(0.0050, 0.0034)) * 0.045;
        g += slope(r1 * p / 71.0 - time * vec2(0.0085, 0.0120)) * 0.085;
        g += slope(r2 * p / 23.0 + time * vec2(0.0210, 0.0160)) * 0.15 * smoothstep(3500.0, 200.0, dist);
        g += slope(p / 6.7 + time * vec2(-0.045, 0.052)) * 0.17 * smoothstep(900.0, 60.0, dist);
        // slicks and cat's-paws: calm patches and ruffled ones
        return g * mix(0.45, 1.15, texture2D(tNoise, p / 900.0 + time * 0.0006).r);
      }
      void main() {
        vec3 view = cameraPosition - vWorld;
        float dist = length(view);
        view /= dist;
        vec2 g = waves(vWorld.xz, dist) * mix(1.0, 0.5, smoothstep(300.0, 6000.0, dist));   // calmer far away
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
        fres = min(fres, 0.72);                                                  // rough water never becomes a mirror
        vec3 r = reflect(-view, n);
        r.y = abs(r.y);
        vec3 sky = mix(horizon * 0.8, zenith * 0.9, pow(clamp(r.y * 1.6, 0.0, 1.0), 0.5));
        float depth = waterDepth(vWorld.xz);
        vec3 light = ambient * 0.95 + sunColor * 0.30 * sunUp;
        // colour of the water itself: deep blue-green, paler over sand; dark patches of sea grass
        float grassy = smoothstep(0.52, 0.66, texture2D(tNoise, vWorld.xz / 160.0).g) * smoothstep(1.2, 3.0, depth);
        vec3 body = mix(deep, shallow, smoothstep(11.0, 3.0, depth) * 0.9);
        body = mix(body, turquoise, smoothstep(4.2, 0.3, depth) * 0.85);
        body = mix(body, deep * 0.9, grassy * smoothstep(9.0, 4.0, depth) * 0.6);
        body *= 1.0 + (g.x + g.y) * 0.5;                                          // light through the wave faces
        vec3 col = mix(body * light, sky, fres * mix(1.0, 0.45, smoothstep(4.0, 0.3, depth)));
        // foam: a thin lacy line where the water meets the land, and one or two fainter ones behind it
        float lace = texture2D(tNoise, vWorld.xz / 7.0 + time * 0.012).b * 0.6 + texture2D(tNoise, vWorld.xz / 2.3 - time * 0.02).g * 0.4;
        float swash = depth + sin(time * 0.55 + vWorld.x * 0.05 + vWorld.z * 0.037) * 0.16;
        float line = smoothstep(0.50, 0.05, swash) + 0.55 * smoothstep(0.22, 0.0, abs(swash - 0.95));
        float foam = clamp(line, 0.0, 1.0) * smoothstep(0.38, 0.62, lace) * smoothstep(1500.0, 300.0, dist);
        // foam is lit like everything else: bright in sun, a faint grey line by moonlight
        col = mix(col, ambient * mix(0.6, 1.1, sunUp) + sunColor * 0.45 * sunUp, foam * mix(0.35, 0.8, sunUp));
        // the sun's path: a glitter of small bright facets inside a broad soft sheen
        float s = max(dot(r, sunDir), 0.0);
        col += sunColor * (pow(s, 700.0) * 5.0 + pow(s, 90.0) * 0.5 + pow(s, 14.0) * 0.07) * sunUp;
        float m = max(dot(r, lightDir), 0.0);
        col += vec3(0.75, 0.8, 1.0) * (pow(m, 300.0) * 1.6 + pow(m, 40.0) * 0.12) * night;              // the moon's path
        float f = 1.0 - exp(-pow(fogDensity * dist, 2.0));
        gl_FragColor = vec4(mix(col, fogColor, f), 1.0);
      }`,
  });
  // 120 km across, and it follows the camera (see follow()), so the sea reaches the horizon from
  // wherever you fly. The waves are worked out from world positions, so they don't slide with it.
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000, 1, 1), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.frustumCulled = false;
  return {
    mesh, uniforms,
    follow(camera) { mesh.position.set(camera.position.x, 0, camera.position.z); },
    setIslandShore(t) { uniforms.islandTex.value = t.tex; uniforms.islandRect.value.copy(t.rect); },
  };
}
