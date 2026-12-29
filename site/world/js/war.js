// Watching a war: choose one, and its battles are fought again on the island, in order.
//
// The record (assets/wars/*.json, made by world/v12/war.py) says what happened; scene/army.js draws it at any moment
// of the battle's clock. Here is the clock and everything round it: play and pause, a strip to drag, how fast, the
// words for what is going on, and the camera, which either keeps with the fighting by itself or goes where it's told.
//
//   makeWar({ rig, army, strongholds, seats, setTime, names }) -> { on, open(), start(id), leave(), update(dt, time, camera, state) }
//
// A war that has not happened in Corva says so, plainly, before it starts, while it runs and when it ends.

import * as THREE from "../vendor/three.module.min.js";
import { heightAt } from "./world/terrain.js";
import { frame } from "./world/strongholds.js";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const $ = id => document.getElementById(id), clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const list = a => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1));

export function makeWar({ rig, army, strongholds, seats, setTime, onStart }) {
  const box = $("war"), pick = $("warPick"), cut = $("walkCut"), tags = $("warTags");
  let W = null, B = null, n = 0, t = 0, speed = 1, playing = true, look = "auto", shot = "", which = 0, hold = 0, over = false, loading = false;
  const mid = {}, at = {}, hit = {}, focus = { x: 0, y: 0, z: 0 }, v = new THREE.Vector3();
  const house = id => W.houses[id];

  async function open() {
    if (loading) return;
    loading = true;
    try {
      const wars = await fetch("assets/wars/index.json").then(r => { if (!r.ok) throw new Error("missing"); return r.json(); });
      pick.innerHTML = `<h2>Watch a war</h2><p>${wars.some(w => w.happened) ? "" : "Corva has not gone to war yet. "}These are worked out from how its houses stand today: who hates whom, who would join them, and how many men they could raise.</p>
        ${wars.map(w => `<button data-war="${esc(w.id)}"><b>${esc(w.name)}</b><small>${w.happened ? `Year ${w.year}, ${esc(w.season)}` : "Has not happened"}. ${esc(w.about || "")}</small></button>`).join("")}<button class="close">Not now</button>`;
      pick.showModal();
    } catch { pick.innerHTML = `<h2>Watch a war</h2><p>The wars didn't load. Check your connection and try again.</p><button class="close">Close</button>`; pick.showModal(); }
    loading = false;
  }
  pick.addEventListener("click", e => {
    if (e.target === pick || e.target.closest(".close")) { pick.close(); return; }
    const b = e.target.closest("[data-war]");
    if (b) { pick.close(); start(b.dataset.war); }
  });

  async function start(id, battle = 0) {
    const r = await fetch(`assets/wars/${encodeURIComponent(id)}.json`).catch(() => null);
    if (!r?.ok) { open(); return; }
    const next = await r.json();
    // (one war can be chosen while another is on: put the old one away first, or its battle would be read with the new one's houses)
    if (W && B) { if (B.at) strongholds.gate(B.at, "open"); army.unload(); tags.innerHTML = ""; }
    B = null; focus.c = null;
    W = next;
    onStart?.();
    document.body.classList.add("warring");
    box.hidden = false;
    draw();
    begin(battle);
  }
  function draw() {
    box.innerHTML = `<div class="in"><div class="top"><div><b class="name"></b><small class="kind"></small></div><div class="count"></div></div>
      <p class="say" aria-live="polite"></p>
      <div class="strip" role="slider" tabindex="0" aria-label="Moment of the battle" aria-valuemin="0"><i></i><span></span></div>
      <div class="keys"><button class="play">Pause</button><button class="fast">Speed 1×</button><span class="views"><button data-look="auto" aria-pressed="true">Follow it</button><button data-look="field" aria-pressed="false">Whole field</button><button data-look="line" aria-pressed="false">In the ranks</button></span><button class="next">Next battle</button><button class="leave">Leave</button></div></div>`;
    box.querySelector(".play").onclick = () => { if (over) return; playing = !playing; keys(); };
    box.querySelector(".fast").onclick = () => { speed = speed >= 4 ? 1 : speed * 2; keys(); };
    box.querySelector(".next").onclick = () => (n + 1 < W.battles.length ? begin(n + 1) : end());
    box.querySelector(".leave").onclick = leave;
    for (const b of box.querySelectorAll("[data-look]")) b.onclick = () => { if (b.dataset.look === "line" && look === "line") which++; look = b.dataset.look; shot = ""; keys(); };
    const strip = box.querySelector(".strip"), to = e => { const r = strip.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * B.seconds); };
    strip.onpointerdown = e => { strip.setPointerCapture(e.pointerId); to(e); };
    strip.onpointermove = e => { if (e.buttons) to(e); };
    strip.onkeydown = e => { const k = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (k) { seek(t + k); e.preventDefault(); e.stopPropagation(); } };
  }
  function keys() {
    box.querySelector(".play").textContent = playing ? "Pause" : "Play";
    box.querySelector(".fast").textContent = `Speed ${speed}×`;
    box.querySelector(".next").textContent = n + 1 < W.battles.length ? "Next battle" : "How it ended";
    for (const b of box.querySelectorAll("[data-look]")) b.setAttribute("aria-pressed", b.dataset.look === look);
  }
  function seek(to) { if (!B) return; t = Math.max(0, Math.min(B.seconds, to)); hold = 0; over = false; shot = ""; }

  function begin(k) {
    cut.style.opacity = 1;
    setTimeout(() => {
      if (!W) return;
      if (B?.at) strongholds.gate(B.at, "open");
      n = k; B = W.battles[k]; t = 0; hold = 0; over = false; playing = true; shot = ""; which = 0;
      const s = B.at && seats.find(q => q.house_id === B.at);
      const f = s ? s.frame : frame(B.x, B.z, B.x - B.from.x, B.z - B.from.z);
      army.load(B, f, Object.fromEntries(Object.entries(W.houses).map(([id, h]) => [id, h.color])));
      box.querySelector(".name").textContent = B.title;
      box.querySelector(".kind").textContent = `${W.name}, ${k + 1} of ${W.battles.length}. ${W.happened ? `Year ${W.year}.` : "This has not happened."}`;
      const strip = box.querySelector(".strip");
      strip.querySelectorAll("em").forEach(e => e.remove());
      for (const m of B.moments) { const e = document.createElement("em"); e.style.left = (m.t / B.seconds) * 100 + "%"; e.title = m.text; strip.append(e); }
      strip.setAttribute("aria-valuemax", B.seconds);
      tags.innerHTML = "";
      for (const c of army.companies) if (c.captain != null) { c.tag = document.createElement("span"); c.tag.textContent = W.captains[c.captain] || ""; c.tag.style.borderColor = c.colour; tags.append(c.tag); }
      keys();
      setTime(B.hour);
      cut.style.opacity = 0;
    }, 380);
  }
  const intro = () => {
    const side = id => W.sides.findIndex(s => s[0] === id), a = side(B.attacker), d = side(B.defender);
    const force = i => `House ${house(W.sides[i][0]).name}${W.sides[i].length > 1 ? ` with House ${list(W.sides[i].slice(1).map(h => house(h).name))}` : ""}`;
    return `${force(a)} brings ${B.fought[a]} men. ${force(d)} has ${B.fought[d]}.`;
  };

  // --- the camera -----------------------------------------------------------------------------------------------
  // following by itself: behind the attackers as they come, then turn about between the whole field and the thick of it
  function wants() {
    if (look !== "auto") return look + (look === "line" ? which : "");
    const clash = B.moments.find(m => /lines meet|flank|ram reaches|Ladders/.test(m.text))?.t ?? 40;
    if (t < Math.min(12, clash * 0.4)) return "field";
    if (t < clash) return "line" + (Math.floor(t / 16) % 2);
    const k = Math.floor((t - clash) / 11);
    return k % 3 === 0 ? "field" + k : "line" + k;
  }
  const clear = (x, y, z, az, el, dist) => {               // can the place be seen from there, over the land between?
    for (let k = 0.15; k <= 1; k += 0.17) { const d = dist * k; if (y + 1.5 + Math.sin(el) * d < heightAt(x + Math.cos(el) * Math.cos(az) * d, z + Math.cos(el) * Math.sin(az) * d) + 1.2) return false; }
    return true;
  };
  function aim(dt) {
    const F = army.frame, want = wants(), line = want.startsWith("line");
    let c = null;
    // (when a company has done its fighting and others are at it, go and look at them)
    if (line && focus.c && ![3, 7].includes(focus.c.now.state) && Math.abs(t - focus.since) > 4 && [3, 7].includes(army.thick(t, Number(want.slice(4)) * 5 + 1)?.now.state)) focus.c = null, shot = "";
    if (line) c = want === shot && focus.c && army.companies.includes(focus.c) && ![4, 5].includes(focus.c.now.state) ? focus.c : army.thick(t, Number(want.slice(4)) * 5 + 1);
    // in the ranks: where two companies meet, seen from the side, along the line; or a company by itself
    const met = c && army.clash(c, t, hit);
    if (met) { F.to(met.x, met.y, at); at.y = army.high(met.x, met.y); } else if (c) { army.where(c, t, at); } else { army.middle(t, mid); F.to(mid.x, mid.y, at); at.y = army.high(mid.x, mid.y); }
    focus.c = c;
    const far = want !== shot;
    if (far) { focus.x = at.x; focus.y = at.y; focus.z = at.z; }
    const k = 1 - Math.exp(-dt * (c ? 2.5 : 0.8));
    const wasX = focus.x, wasZ = focus.z;
    focus.x += (at.x - focus.x) * k; focus.y += (at.y - focus.y) * k; focus.z += (at.z - focus.z) * k;
    if (far) {
      shot = want; focus.since = t;
      const tall = innerWidth / innerHeight < 0.8, walls = B.kind === "storm";
      const wood = B.kind === "raid", dist = line ? (wood ? 20 : tall ? 17 : 15) : (walls ? 165 : 150) * (tall ? 1.3 : 1), el = line ? (wood ? 0.42 : 0.2) : walls ? 0.4 : 0.27;
      // from the side and a little behind whoever is attacking; or whichever side the land leaves open
      const base = Math.atan2(F.v.z * 0.8 - F.u.z * (line ? 0.9 : 0.35), F.v.x * 0.8 - F.u.x * (line ? 0.9 : 0.35)) + (line && c?.side === 1 ? Math.PI : 0);
      const along = met && Math.atan2(F.v.z * -met.dy + F.u.z * met.dx, F.v.x * -met.dy + F.u.x * met.dx);       // (straight along the line where they meet)
      const from = met ? along : base, high = met ? 0.36 : el, off = met && !wood ? dist * 0.8 : dist;
      let az = from, up = high;
      find: for (const e of [high, high + 0.18, high + 0.4]) for (const d of met ? [0, Math.PI, 0.35, -0.35, 2.8, 3.5, 0.8, -0.8] : [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 2, -2, 3]) if (clear(focus.x, focus.y, focus.z, from + d, e, off)) { az = from + d; up = e; break find; }
      // the words cover the bottom of the picture: look a little short of the middle, so the battle sits above them
      const short = met ? off * 0.12 : line ? 0 : dist * 0.2;
      rig.jump({ x: focus.x + Math.cos(az) * short, z: focus.z + Math.sin(az) * short, dist: off, az, el: up });
    } else if (!hands()) { rig.goal.az += dt * 0.02; rig.goal.x += focus.x - wasX; rig.goal.z += focus.z - wasZ; }      // keep up with them, from wherever the hand has put the camera
  }
  const hands = () => rig.pointers.size > 0;

  function update(dt, time, camera, state) {
    if (!W || !B) return;
    setTime(B.hour + (t / B.seconds) * 0.02);
    if (playing && !over) t = Math.min(B.seconds, t + dt * speed);
    army.update(t, time, camera, state);
    if (B.at) strongholds.gate(B.at, B.gate != null && t >= B.gate ? "broken" : "shut");
    aim(dt);
    if (t >= B.seconds && !over) { hold += dt; if (hold > 2.5) { over = true; n + 1 < W.battles.length ? begin(n + 1) : end(); } }
    // the words
    const last = B.moments.filter(m => m.t <= t).at(-1), say = !last || t < 7 ? intro() : last.text, el = box.querySelector(".say");
    if (el.textContent !== say) el.textContent = say;
    const left = [0, 0];
    for (const c of army.companies) if (![4, 5].includes(c.now.state) || t < 60 && c.now.state === 5) left[c.side] += Math.ceil(c.now.men);
    const sides = `<span><i style="background:${esc(house(B.attacker).color)}"></i>${esc(house(B.attacker).name)} ${left[0]}</span><span><i style="background:${esc(house(B.defender).color)}"></i>${esc(house(B.defender).name)} ${left[1]}</span>`, cnt = box.querySelector(".count");
    if (cnt.dataset.v !== sides) { cnt.dataset.v = sides; cnt.innerHTML = sides; }
    const f = (t / B.seconds) * 100 + "%", strip = box.querySelector(".strip");
    strip.querySelector("span").style.left = f; strip.querySelector("i").style.width = f;
    strip.setAttribute("aria-valuenow", Math.round(t)); strip.setAttribute("aria-valuetext", clock(t));
    // the captains' names, over those near enough to make out
    for (const c of army.companies) if (c.tag) {
      let show = false;
      if (![4, 5].includes(c.now.state)) {
        army.where(c, t, at); v.set(at.x, at.y + (c.arm === "horse" ? 3.1 : 2.5), at.z);
        if (camera.position.distanceTo(v) < 75) { v.project(camera); show = v.z < 1 && Math.abs(v.x) < 1 && v.y < 0.95 && v.y > -0.35; }
      }
      c.tag.style.display = show ? "" : "none";
      if (show) c.tag.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px)`;
    }
  }
  function end() {
    over = true; playing = false;
    const dead = W.dead[0] + W.dead[1], w = W.winner && house(W.winner);
    const lost = W.fallen.filter(p => p.fate === "killed").map(p => p.name), hurt = W.fallen.filter(p => p.fate === "wounded").map(p => p.name);
    pick.innerHTML = `<h2>${w ? `House ${esc(w.name)} wins the war` : "Nobody wins the war"}</h2><p>${esc(W.peace)} ${dead} men are dead.</p>
      ${lost.length ? `<p>Among the captains, ${esc(list(lost))} fell${hurt.length ? `, and ${esc(list(hurt))} came home wounded` : ""}.</p>` : ""}
      ${W.happened ? "" : "<p>None of this has happened. Everyone named here is alive in Corva today.</p>"}
      <button class="again">Watch it again</button><button class="close">Back to Corva</button>`;
    pick.showModal();
    pick.querySelector(".again").onclick = e => { e.stopPropagation(); pick.close(); begin(0); };
    pick.querySelector(".close").onclick = e => { e.stopPropagation(); pick.close(); leave(); };
  }
  function leave() {
    if (!W) return;
    if (B?.at) strongholds.gate(B.at, "open");
    W = B = null;
    army.unload(); tags.innerHTML = ""; box.hidden = true; box.innerHTML = "";
    document.body.classList.remove("warring");
    cut.style.opacity = 0;
    rig.goal.dist = 260; rig.goal.el = 0.4;
  }
  addEventListener("keydown", e => { if (W && e.key === "Escape" && !pick.open) leave(); if (W && e.key === " " && !e.target.closest?.("button,dialog")) { playing = !playing; keys(); e.preventDefault(); } });
  return { get on() { return !!W; }, open, start, leave, update, seek, begin, look: k => { look = k; shot = ""; keys(); }, get at() { return { t, battle: n, title: B?.title, shot }; }, pause() { playing = false; } };
}
