// The dream paintings, on the mole: Arcadia dreams, paints what it remembers, and the pictures stand here in the
// open air, newest nearest the shore. They come from the `mornings` table (read-only), so whatever is painted next
// hangs itself. Tap one to see it large, with the dream it came from.
//
// Each picture is fetched only once you are near enough to see it, one at a time, and kept small.

import * as THREE from "../../vendor/three.module.min.js";
import { table, STORAGE } from "../../../js/sandbox-data.js";
import { glowTexture } from "./life.js";

const W = 2.7, H = 1.52, NEAR = 230;

export function makeGallery(boards) {
  const group = new THREE.Group(), shown = [];
  const wood = new THREE.MeshStandardMaterial({ color: "#5b3f28", roughness: 0.9 }), unit = new THREE.BoxGeometry(1, 1, 1);
  const face = new THREE.PlaneGeometry(W, H), glow = glowTexture(64);
  const beam = (g, x, y, z, w, h, d, tilt = 0) => { const m = new THREE.Mesh(unit, wood); m.position.set(x, y, z); m.scale.set(w, h, d); m.rotation.x = tilt; m.castShadow = true; g.add(m); };
  for (const b of boards) {
    const g = new THREE.Group();
    g.position.set(b.x, b.y, b.z);
    g.rotation.y = b.yaw;
    const mid = 0.62 + H / 2;
    for (const s of [1, -1]) { beam(g, s * (W / 2 + 0.05), 1.18, 0, 0.1, 2.36, 0.12); beam(g, s * (W / 2 + 0.05), 0.55, -0.3, 0.07, 1.25, 0.07, 0.48); }
    beam(g, 0, mid + H / 2 + 0.05, 0, W + 0.2, 0.1, 0.12); beam(g, 0, mid - H / 2 - 0.05, 0, W + 0.2, 0.1, 0.12);
    beam(g, 0, mid, -0.035, W, H, 0.03);
    beam(g, 0, 2.42, 0.12, W + 0.5, 0.05, 0.62, 0.16);                    // a little roof against the spray
    // primed canvas until the picture comes; it also glows a little by its own lamp after dark
    const mat = new THREE.MeshStandardMaterial({ color: "#cdbb98", roughness: 0.75, emissive: "#ffffff", emissiveIntensity: 0 });
    const m = new THREE.Mesh(face, mat);
    m.position.set(0, mid, 0.012);
    g.add(m);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: "#ffb35c", blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    lamp.position.set(0, 2.3, 0.4); lamp.scale.setScalar(0.9);
    g.add(lamp);
    group.add(g);
    shown.push({ b, mesh: m, mat, lamp, row: null, state: "bare" });
  }

  let asked = false, busy = false, look = 0;
  async function list() {
    asked = true;
    try {
      const rows = (await table("mornings", "select=day,remembered,raw,painting,wallpaper_desktop&order=day.desc")).filter(r => r.painting);
      shown.forEach((s, i) => { s.row = rows[i] || null; });
    } catch { /* no pictures today: the boards stand bare */ }
  }
  function hang(s) {
    busy = true; s.state = "coming";
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      // cut to the board's shape and shrunk: 14 full-size paintings would be far too much for a phone
      const c = document.createElement("canvas"); c.width = 768; c.height = 432;
      const k = Math.max(c.width / img.width, c.height / img.height), w = img.width * k, h = img.height * k;
      c.getContext("2d").drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      s.mat.map = s.mat.emissiveMap = t; s.mat.color.set("#ffffff"); s.mat.needsUpdate = true;
      s.state = "hung"; busy = false;
    };
    img.onerror = () => { s.state = "failed"; busy = false; };
    img.src = STORAGE + s.row.painting;
  }

  const ray = new THREE.Raycaster(), p = new THREE.Vector2();
  return {
    group, shown,
    get hung() { return shown.filter(s => s.state === "hung").length; },
    update(camera, state, dt) {
      for (const s of shown) { s.mat.emissiveIntensity = s.state === "hung" ? 0.06 + 0.5 * state.night : 0; s.lamp.material.opacity = state.night * 0.8; }
      if (busy || (look -= dt) > 0 || !boards.length) return;
      look = 0.15;
      const d = s => Math.hypot(s.b.x - camera.position.x, s.b.y - camera.position.y, s.b.z - camera.position.z);
      if (!asked) { if (d(shown[Math.floor(shown.length / 2)]) < NEAR * 1.5) list(); return; }
      const next = shown.filter(s => s.row && s.state === "bare" && d(s) < NEAR).sort((a, b) => d(a) - d(b))[0];
      if (next) hang(next);
    },
    // the painting under a tap, if any (and near enough to have been meant)
    pick(x, y, camera) {
      p.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
      ray.setFromCamera(p, camera);
      const hit = ray.intersectObjects(shown.filter(s => s.row).map(s => s.mesh), false)[0];
      return hit && hit.distance < 160 ? shown.find(s => s.mesh === hit.object).row : null;
    },
  };
}
