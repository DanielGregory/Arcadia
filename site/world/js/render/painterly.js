// The look: render the 3D scene into a texture (colour + depth), then paint it.
//
// 1. Kuwahara filter: for each pixel, look at the four square regions around it and take the
//    average colour of the one that varies least. Edges stay sharp while flat areas break into
//    soft, uniform patches: it looks like brushwork. It is laid on lightly close up, where it would
//    smear windows, leaves and masonry into mush, and more fully on far hills, as a painter does.
// 1b. Ambient occlusion: corners, eaves, the feet of walls and the gaps between houses get a
//    little darker, the way soft daylight can't quite reach into them. Worked out from the depth
//    buffer: a pixel is occluded when nearby pixels are a little nearer the camera than it is.
//    (Off on low quality: it reads the depth eight more times per pixel.)
// 2. Aerial perspective: using each pixel's real distance (from the depth buffer), far things fade
//    into the colour of the sky at the horizon, cooling toward violet-blue the further they are.
//    This is what makes painted mountains recede in layers.
// 3. Glow (bloom): bright light (the sun, its path on the sea, windows and lanterns) bleeds softly
//    into its surroundings. Read from blurred, smaller copies of the image (mipmaps): cheap.
// 4. Tone mapping (ACES, as in film), then a gentle grade: a little contrast, shadows cooled toward
//    blue and lights warmed (by day; cool moonlight at night), and a faint vignette.
// 5. A trace of the brush: short streaks along the edges in the picture (found from its brightness
//    gradient). Just enough to feel by eye, never enough to hide what is drawn.
//
// The scene is drawn with multisampling (quality.samples), so thin things have clean edges. If the
// device can't keep up, main.js lowers the resolution a step at a time (setScale).

import * as THREE from "../../vendor/three.module.min.js";

const quadVS = /* glsl */`out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const paintFS = /* glsl */`
  precision highp float;
  uniform sampler2D tScene, tDepth;
  uniform vec2 texel; uniform int radius;
  uniform float exposure, night, near, far, hazeStart, hazeScale, glow, ao, tanHalfFov, strokes;
  uniform vec3 hazeNear, hazeFar, skyEdge;
  in vec2 vUv; out vec4 outColor;
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
  }
  float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
  float viewDist(vec2 uv) {
    float d = texture(tDepth, uv).r;
    float z = d * 2.0 - 1.0;
    return (2.0 * near * far) / (far + near - z * (far - near));
  }
  void main() {
    vec3 col;
    vec3 sharp = min(texture(tScene, vUv).rgb, vec3(6.0));
    col = sharp;
    if (radius > 0) {
      vec3 m[4]; vec3 s[4];
      for (int k = 0; k < 4; k++) { m[k] = vec3(0.0); s[k] = vec3(0.0); }
      float n = 0.0;
      for (int j = 0; j <= 5; j++) {
        if (j > radius) break;
        for (int i = 0; i <= 5; i++) {
          if (i > radius) break;
          vec3 a = textureLod(tScene, vUv + vec2(-i, -j) * texel, 0.0).rgb;
          vec3 b = textureLod(tScene, vUv + vec2( i, -j) * texel, 0.0).rgb;
          vec3 c = textureLod(tScene, vUv + vec2(-i,  j) * texel, 0.0).rgb;
          vec3 d = textureLod(tScene, vUv + vec2( i,  j) * texel, 0.0).rgb;
          m[0] += a; s[0] += a * a; m[1] += b; s[1] += b * b;
          m[2] += c; s[2] += c * c; m[3] += d; s[3] += d * d;
          n += 1.0;
        }
      }
      float best = 1e9;
      for (int k = 0; k < 4; k++) {
        vec3 mean = m[k] / n;
        vec3 v = abs(s[k] / n - mean * mean);
        float sigma = v.r + v.g + v.b;
        if (sigma < best) { best = sigma; col = mean; }
      }
      col = mix(sharp, min(col, vec3(6.0)), mix(0.20, 0.5, smoothstep(120.0, 1500.0, viewDist(vUv))));
    }
    float rawDepth = texture(tDepth, vUv).r;
    // ambient occlusion: eight samples on a small ring ~2.5 m across in the world, wherever it is
    if (ao > 0.0 && rawDepth < 0.99999) {
      float dc = viewDist(vUv);
      float rad = clamp(1.25 / (dc * tanHalfFov), 0.0015, 0.05);
      float occ = 0.0;
      for (int k = 0; k < 8; k++) {
        float a = float(k) * 0.7854 + 0.3;
        float rr = rad * (0.45 + 0.55 * fract(float(k) * 0.618));
        vec2 o = vec2(cos(a) * texel.y / texel.x, sin(a)) * rr;
        float diff = dc - viewDist(vUv + o);
        float thick = 0.02 * dc + 0.6;                      // how much nearer counts, growing with distance
        occ += smoothstep(0.08 * thick, thick, diff) * (1.0 - smoothstep(thick * 3.0, thick * 6.0, diff));
      }
      col *= 1.0 - ao * occ / 8.0 * smoothstep(1400.0, 300.0, dc);
    }
    // aerial perspective (the sky itself, at the far plane, is left alone)
    if (rawDepth < 0.99999) {
      float dist = viewDist(vUv);
      float h = 1.0 - exp(-pow(max(0.0, dist - hazeStart) * hazeScale, 1.25));
      vec3 haze = mix(hazeNear, hazeFar, smoothstep(250.0, 2200.0, dist));
      haze = mix(haze, skyEdge, smoothstep(5000.0, 26000.0, dist));
      // (past ~8 km it goes all the way, so the sea melts into the sky instead of ending in a line)
      col = mix(col, haze, clamp(h, 0.0, mix(0.84, 1.0, smoothstep(6000.0, 20000.0, dist))));
    }
    // glow from blurred copies of the bright parts of the image
    // (each copy is read at four spread points, or its big pixels would show as squares)
    vec3 bloom = vec3(0.0);
    for (int k = 0; k < 4; k++) {
      vec2 o = vec2(k == 0 || k == 3 ? 1.0 : -1.0, k < 2 ? 1.0 : -1.0) * texel;
      bloom += min(max(textureLod(tScene, vUv + o * 2.0, 2.0).rgb - 1.0, 0.0), 3.0) * 0.06;
      bloom += min(max(textureLod(tScene, vUv + o * 9.0, 4.0).rgb - 0.9, 0.0), 3.0) * 0.08;
      bloom += min(max(textureLod(tScene, vUv + o * 30.0, 6.0).rgb - 0.85, 0.0), 3.0) * 0.07;
    }
    col += bloom * glow;

    col = aces(col * exposure);
    float l = lum(col);
    // contrast: an S-curve round the middle tones
    col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
    l = lum(col);
    // split toning. By day: shadows toward a deep blue-violet, lights toward gold. At night a cool
    // moonlit grade (warm lamps stay warm: they're bright).
    vec3 shadowTone = mix(vec3(0.93, 0.97, 1.08), vec3(0.90, 0.96, 1.05), night);
    vec3 lightTone = mix(vec3(1.04, 1.0, 0.91), vec3(1.0), night);
    col *= mix(shadowTone, vec3(1.0), smoothstep(0.08, 0.45, l));
    col *= mix(vec3(1.0), lightTone, smoothstep(0.45, 0.95, l));
    col += mix(vec3(0.012, 0.006, 0.0), vec3(0.0, 0.004, 0.014), night) * (1.0 - l);
    // richer colour
    col = mix(vec3(lum(col)), col, mix(1.06, 0.74, night));
    col = clamp(col, 0.0, 1.0);
    // brush strokes along the forms: streaks laid perpendicular to the brightness gradient
    if (strokes > 0.0) {
      vec2 px = vUv / texel;
      float gx = lum(texture(tScene, vUv + vec2(2.0 * texel.x, 0.0)).rgb) - lum(texture(tScene, vUv - vec2(2.0 * texel.x, 0.0)).rgb);
      float gy = lum(texture(tScene, vUv + vec2(0.0, 2.0 * texel.y)).rgb) - lum(texture(tScene, vUv - vec2(0.0, 2.0 * texel.y)).rgb);
      float ang = atan(gy, gx) + 1.5708 + (vnoise(px * 0.02) - 0.5) * 1.2;   // along the edge, wandering
      vec2 d = vec2(cos(ang), sin(ang));
      vec2 sp = vec2(dot(px, d) * 0.09, dot(px, vec2(-d.y, d.x)) * 0.55);  // long along, narrow across
      float n1 = vnoise(sp), n2 = vnoise(sp + vec2(0.0, 0.35));
      float impasto = (n2 - n1) * 1.6;                                      // lit from one side: raised paint
      float weave = (sin(px.x * 1.9) * sin(px.y * 1.9)) * 0.5 + 0.5;
      col *= 1.0 + strokes * ((n1 - 0.5) * 0.045 + impasto * 0.02 - (weave - 0.5) * 0.008);
    }
    vec2 dv = vUv - 0.5;
    float vig = smoothstep(0.85, 0.25, length(dv * vec2(1.15, 1.0)));
    col = mix(col * vec3(0.80, 0.76, 0.74), col, vig);
    float grain = fract(sin(dot(floor(vUv / texel), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col += grain * 0.012 * (0.15 + lum(col));
    outColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.2)), 1.0);   // to the screen's sRGB
  }`;

const blitFS = /* glsl */`precision highp float; uniform sampler2D tPaint; in vec2 vUv; out vec4 outColor;
  void main() { outColor = texture(tPaint, vUv); }`;

export class Painter {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.quality = quality;
    // Colour with mipmaps (the glow reads the blurred levels) and a depth texture (the haze).
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, generateMipmaps: true,
                                                        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: quality.samples ?? 0 });
    this.sceneRT.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.paintRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType });
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.paintMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: quadVS, fragmentShader: paintFS, depthTest: false, depthWrite: false,
      uniforms: {
        tScene: { value: this.sceneRT.texture }, tDepth: { value: this.sceneRT.depthTexture },
        texel: { value: new THREE.Vector2() }, radius: { value: quality.kuwahara },
        exposure: { value: 1 }, night: { value: 0 }, near: { value: 1 }, far: { value: 9000 },
        hazeStart: { value: 220 }, hazeScale: { value: 0.0006 }, glow: { value: quality.glow ?? 1 },
        ao: { value: quality.ao ?? 0 }, tanHalfFov: { value: 0.35 }, strokes: { value: quality.strokes ?? 1 },
        hazeNear: { value: new THREE.Color() }, hazeFar: { value: new THREE.Color() }, skyEdge: { value: new THREE.Color() },
      },
    });
    this.blitMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: quadVS, fragmentShader: blitFS,
                                              depthTest: false, depthWrite: false, uniforms: { tPaint: { value: this.paintRT.texture } } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.paintMat);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene().add(this.quad);
    this.scale = quality.renderScale;
  }
  setSize(width, height) {
    this.size = [width, height];
    const pr = this.renderer.getPixelRatio(), s = this.scale;
    const w = Math.max(1, Math.round(width * pr * s)), h = Math.max(1, Math.round(height * pr * s));
    this.sceneRT.setSize(w, h);
    this.paintRT.setSize(w, h);
    this.paintMat.uniforms.texel.value.set(1 / w, 1 / h);
  }
  // Draw fewer pixels (or more): the share of the screen's pixels the scene is rendered at.
  setScale(s) { this.scale = s; this.setSize(...this.size); }
  // look: { exposure, night, hazeNear, hazeFar, skyEdge, hazeScale }
  render(scene, camera, look) {
    const r = this.renderer, u = this.paintMat.uniforms;
    u.exposure.value = look.exposure;
    u.night.value = look.night;
    u.hazeNear.value.copy(look.hazeNear);
    u.hazeFar.value.copy(look.hazeFar);
    u.skyEdge.value.copy(look.skyEdge);
    u.hazeScale.value = look.hazeScale;
    u.near.value = camera.near;
    u.tanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    u.far.value = camera.far;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    this.quad.material = this.paintMat;
    r.setRenderTarget(this.paintRT);
    r.render(this.quadScene, this.camera);
    this.quad.material = this.blitMat;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.camera);
  }
}
