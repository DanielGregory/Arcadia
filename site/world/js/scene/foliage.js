// Trees and bushes. Each is a trunk and a crown made of a dozen or two flat cards, set at all angles
// inside the crown's shape and painted with a spray of leaves (everything between the leaves is
// cut away). Two tricks make a pile of cards read as one leafy mass:
//   - every card is lit as if it were part of the round crown (its normals point out from the
//     crown's middle), so light rolls over the tree instead of flickering card by card;
//   - leaves low down and deep inside are darker, where light doesn't reach.
// One geometry per kind, stamped out as instances and tinted per tree (terrain.js, city.js).

import * as THREE from "../../vendor/three.module.min.js";
import { mergeGeometries } from "../../vendor/addons/utils/BufferGeometryUtils.js";
import { stoneMaterial } from "./surfaces.js";
import { rng } from "../world/layout.js";

// A spray of leaves, white to grey (the tint colours it), drawn once on a canvas.
let leafTex = null;
function leaves() {
  if (leafTex) return leafTex;
  const S = 256, cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d", { willReadFrequently: true }), r = rng(21);
  for (let i = 0; i < 620; i++) {                    // back to front: darker leaves first
    const a = r() * 6.283, d = Math.pow(r(), 0.62) * S * 0.44 * (0.8 + 0.2 * Math.sin(a * 5 + 1));
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, l = 7 + r() * 8;
    const v = Math.round(255 * (0.45 + 0.4 * (i / 620) + r() * 0.15));
    g.fillStyle = `rgb(${v},${v},${Math.round(v * 0.93)})`;
    g.beginPath();
    g.ellipse(x, y, l, l * 0.42, a + (r() - 0.5) * 1.8, 0, 6.283);
    g.fill();
  }
  // fill the see-through pixels with a mid grey, so blurred copies don't get black edges
  const im = g.getImageData(0, 0, S, S), px = im.data;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] < 8) px[i] = px[i + 1] = px[i + 2] = 170;
  leafTex = new THREE.DataTexture(new Uint8Array(px.buffer.slice(0)), S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  leafTex.minFilter = THREE.LinearMipmapLinearFilter;
  leafTex.magFilter = THREE.LinearFilter;
  leafTex.generateMipmaps = true;
  leafTex.anisotropy = 2;
  leafTex.needsUpdate = true;
  return leafTex;
}

// the breeze: the running time, shared by every tree (set each frame by main.js)
export const breeze = { value: 0 };

export function foliageMaterial() {
  const mat = new THREE.MeshLambertMaterial({ map: leaves(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
  mat.name = "foliage";
  mat.onBeforeCompile = shader => {
    // the crown leans and trembles in the breeze: more the higher up, each tree in its own time
    shader.uniforms.breeze = breeze;
    shader.vertexShader = "uniform float breeze;\n" + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
      {
        float when = breeze + instanceMatrix[3].x * 0.09 + instanceMatrix[3].z * 0.06;
        float high = max(0.0, position.y - 0.4);
        transformed.x += (sin(when * 1.1) * 0.022 + sin(when * 2.7 + position.y) * 0.010) * high;
        transformed.z += (sin(when * 0.9 + 1.7) * 0.016 + sin(when * 3.3 + position.x * 2.0) * 0.010) * high;
      }
      #endif`);
    shader.fragmentShader = shader.fragmentShader
      // blurred copies lose their thin leaves; thicken them again so far trees don't go bald
      .replace("#include <alphatest_fragment>", `
        vec2 tx = vMapUv * 256.0;
        float mip = max(0.0, 0.5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx))) + 1e-8));
        diffuseColor.a *= 1.0 + mip * 0.28;
        #include <alphatest_fragment>`)
      // both faces of a card use the crown's normal
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;");
  };
  return mat;
}

// A crown: cards spread through an ellipsoid (centre height y, radii rx, ry). size: a card's width.
function crown({ n, y, rx, ry, size, seed, tall = 1, upright = 0 }) {
  const r = rng(seed), parts = [], v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = i / n, u = 1 - 2 * ((i + 0.5) / n), a = i * 2.39996 + r();         // evenly round the shape
    const k = 0.45 + 0.35 * r(), s = Math.sqrt(1 - u * u);
    const c = new THREE.Vector3(Math.cos(a) * s * rx * k, y + u * ry * k * (upright ? 1.25 : 1), Math.sin(a) * s * rx * k);
    const w = size * (0.8 + r() * 0.45) * (upright ? 1 - 0.55 * Math.max(0, u) : 1);
    const g = new THREE.PlaneGeometry(w, w * tall);
    g.rotateZ(upright ? (r() - 0.5) * 0.5 : r() * 6.28);
    g.rotateX(upright ? (r() - 0.5) * 0.3 : (r() - 0.5) * 2.2);
    g.rotateY(a + t);
    g.translate(c.x, c.y, c.z);
    const p = g.attributes.position, nn = g.attributes.normal, col = new Float32Array(p.count * 3);
    for (let j = 0; j < p.count; j++) {
      v.set(p.getX(j) / rx, (p.getY(j) - y) / ry, p.getZ(j) / rx);
      const out = Math.min(1, v.length()), up = Math.max(-1, Math.min(1, v.y));
      v.y += 0.25; v.normalize();
      nn.setXYZ(j, v.x, v.y, v.z);
      const shade = (0.52 + 0.3 * out) * (0.82 + 0.34 * up);
      col.set([shade * 1.03, shade, shade * 0.92], j * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(g.toNonIndexed());
  }
  return parts;
}
// A trunk, tinted so it comes out grey-brown whatever green the instance is tinted.
function trunk(h, r0, lean = 0) {
  const g = new THREE.CylinderGeometry(r0 * 0.6, r0, h, 5, 1, true).translate(0, h / 2, 0);
  const p = g.attributes.position, uv = g.attributes.uv, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    p.setX(i, p.getX(i) + lean * Math.pow(p.getY(i) / h, 2));
    uv.setXY(i, 0.5, 0.5);                           // the solid middle of the leaf picture
    col.set([1.5, 0.95, 1.25], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g.toNonIndexed();
}

// base: the tint; sink: how far the foot goes into the ground. All sizes in metres at scale 1.
const KINDS = {
  pine:    { base: "#48542f", make: () => [trunk(7, 0.32, 0.5), ...crown({ n: 16, y: 7.6, rx: 3.6, ry: 1.7, size: 3.3, seed: 1 })] },
  oak:     { base: "#585f36", make: () => [trunk(3.4, 0.36), ...crown({ n: 20, y: 4.3, rx: 3.3, ry: 2.7, size: 3.3, seed: 2 })] },
  olive:   { base: "#7d8a5c", make: () => [trunk(2.0, 0.3, 0.3), ...crown({ n: 14, y: 2.8, rx: 2.1, ry: 1.5, size: 2.1, seed: 3 })] },
  cypress: { base: "#38492a", make: () => [trunk(1.2, 0.2), ...crown({ n: 16, y: 5.2, rx: 0.75, ry: 4.4, size: 1.7, seed: 4, tall: 2.0, upright: 1 })] },
  scrub:   { base: "#6a743c", make: () => crown({ n: 7, y: 0.5, rx: 1.1, ry: 0.75, size: 1.35, seed: 5 }) },
};

export function treeKinds() {
  const mat = foliageMaterial(), out = {};
  for (const [k, K] of Object.entries(KINDS)) {
    const geo = mergeGeometries(K.make());
    geo.computeBoundingSphere();
    out[k] = { geo, mat, base: new THREE.Color(K.base), fit: s => [-0.3, s, s, s] };
  }
  // boulders: lumps of the same rock as the cliffs
  const rock = new THREE.IcosahedronGeometry(1, 2), p = rock.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.8 + 0.16 * Math.sin(x * 3.1 + y * 2.3) + 0.12 * Math.sin(z * 4.7 - x * 2.2 + 1) + 0.08 * Math.sin(y * 7 + z * 5);
    p.setXYZ(i, x * n, Math.max(-0.4, y * n), z * n);
  }
  rock.computeVertexNormals();
  out.boulder = { geo: rock, mat: stoneMaterial("#ffffff", { rough: true }), base: new THREE.Color("#c9b99c"),
                  fit: s => [0.1 * s, 0.9 * s, 0.65 * s, 0.75 * s] };
  return out;
}
