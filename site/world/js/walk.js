// Walk a day with someone: from waking to sleep, beside them, at their pace.
//
// The camera keeps a few steps behind their shoulder on the way anywhere, and comes round to see them when they
// stop. A few lines underneath say what they are doing, who with and why; the strip is their whole day, and can be
// dragged. So a day doesn't take the best part of an hour, the long middles are cut: after a while at a stop or on
// a long road the picture dips and it is later. At the end you can go on with someone they met.
//
// The lines are put together from the published record only (sandbox-data.js: what the Codex shows), plus the
// day's own choices (world/character.js). A person with no record, one of the townsfolk, has only their errands.

import { company } from "./world/daily.js";
import { relation } from "./world/character.js";
import { heightAt } from "./world/terrain.js";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : "");
const list = a => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const clock = t => { const m = Math.floor((((t % 1) + 1) % 1) * 1440); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const clip = (s, n) => { s = String(s || "").trim(); if (s.length <= n) return s; const cut = s.slice(0, n), k = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "), cut.lastIndexOf(", ")); return (k > n * 0.5 ? cut.slice(0, k) : cut.slice(0, cut.lastIndexOf(" "))) + "…"; };
const crowd = kind => ({ child: "a child", "old neighbour": "an old neighbour" }[kind] || "a " + kind);

export function makeWalk({ rig, people, daily, dreams, W, setTime }) {
  const el = document.getElementById("walk"), end = document.getElementById("walkEnd"), dark = document.getElementById("walkCut");
  const self = { on: false, agent: null, start, stop, update, someone, sleep };
  let agent = null, u = 0, leg = -1, spent = 0, stayFor = 0, before = null, cutting = false, met = [], look = 0, side = 1, mark = null, hour = null, stripDay = null, dreaming = false, dreamt = false, early = false, lastCut = 0;

  // someone to begin with: one of the engine's principals who gets about, or anyone in the streets
  function someone() {
    const good = (daily.named || []).filter(a => a.day && a !== agent && a.day.filter(s => !s.route && !s.hidden).length > 3);
    const from = good.filter(a => a.person.tier === "principal").length ? good.filter(a => a.person.tier === "principal") : good.length ? good : people.people.filter(a => a.day && a !== agent && a.day.length > 6);
    if (from.length) return from[Math.floor(Math.random() * from.length)];
    // (asked for before the days are planned: a link straight to a walk)
    return (daily.named || []).find(a => a.person.tier === "principal" && a !== agent) || people.people.find(a => a !== agent);
  }

  function start(a, fromMorning = true) {
    if (!a) return;
    if (!a.day) daily.plan(a);
    if (!self.on) before = { ...rig.goal };
    dreams.leave(); dreaming = dreamt = false; document.body.classList.remove("dreaming");
    agent = self.agent = a; self.on = true; leg = -1; met = []; end.hidden = true; el.hidden = false; stripDay = null;
    document.body.classList.add("walking");
    build();
    rig.follow = () => { const q = people.whereIs(agent); return q.hidden ? { ...q, ...doorstep() } : q; };
    if (fromMorning) jump(a.wake - 0.004, true);
    else { rig.chase = { az: rig.goal.az, el: 0.24, dist: 7 }; }
  }
  function stop() {
    dreams.leave(); dreaming = false; document.body.classList.remove("dreaming");
    self.on = false; agent = self.agent = null; rig.chase = rig.follow = null; el.hidden = end.hidden = true;
    document.body.classList.remove("walking");
    if (before) rig.flyTo({ x: rig.goal.x, z: rig.goal.z, dist: Math.max(60, Math.min(before.dist, 160)), el: 0.45 });
  }
  const doorstep = () => { const h = agent.home; return { x: h.x + Math.sin(h.yaw || 0) * 1.5, z: h.z + Math.cos(h.yaw || 0) * 1.5 }; };

  // go to another moment of their day; the picture dips to dark and comes back there
  function jump(t, far = false) {
    if (cutting) return;
    cutting = true;
    dark.style.opacity = 1;
    setTimeout(() => {
      setTime(((t % 1) + 1) % 1);
      leg = -1;
      const q = people.whereIs(agent), at = agent.day.find(s => t >= s.t0 && t < s.t1) || agent.day[agent.day.length - 1];
      setTimeout(() => {                         // (once the new hour has put everyone in place)
        const p = rig.follow?.() || q, v = view(p, at);
        rig.chase = { ...v };
        rig.jump({ x: p.x, z: p.z, ...v });
        dark.style.opacity = 0;
        cutting = false; lastCut = 0;
      }, 60);
    }, far ? 420 : 360);
  }

  // where to watch from: behind the shoulder on the way; round in front, a little to the side, when they stop;
  // from over the roofs when they are indoors. The nearest bearing with nothing in the way is taken.
  // (neither the hillside nor the mole's edge may come between the eye and their knees)
  const open = (c, q) => { for (let i = 0; i < 7; i++) { const f = i / 7; if (c.y + (q.y + 0.55 - c.y) * f < heightAt(c.x + (q.x - c.x) * f, c.z + (q.z - c.z) * f) + (i ? 0.15 : 0.8)) return false; } return true; };
  function view(q, s, now = null) {
    const moving = q.walking || s.route, base = Math.atan2(Math.cos(q.yaw || 0), Math.sin(q.yaw || 0));      // the bearing they face
    let az = moving ? base + Math.PI + 0.32 * side : base + 0.6 * side, el_ = moving ? 0.2 : 0.17, dist = s.hidden ? 15 : s.supper ? 8 : moving ? 6.5 : 5.2;
    if (s.hidden) { az = Math.PI * 0.92; el_ = 0.24; dist = 38; }                       // indoors: over the roofs, with the bay beyond
    const eye = (a, e) => ({ x: q.x + dist * Math.cos(e) * Math.cos(a), y: q.y + 1.25 + dist * Math.sin(e), z: q.z + dist * Math.cos(e) * Math.sin(a) }), head = { x: q.x, y: q.y + 1.4, z: q.z };
    // nor anyone standing about
    const near = people.people.filter(p => p !== agent && p.now && !p.now.hidden && Math.abs(p.now.x - q.x) < dist + 1 && Math.abs(p.now.z - q.z) < dist + 1);
    const clear = c => !near.some(({ now: p }) => {
      const dx = c.x - q.x, dz = c.z - q.z, L = dx * dx + dz * dz, f = ((p.x - q.x) * dx + (p.z - q.z) * dz) / L;
      return f > 0.22 && f < 1.15 && Math.hypot(p.x - q.x - dx * f, p.z - q.z - dz * f) < 0.55 && c.y - (c.y - q.y - 0.9) * (1 - f) < p.y + 1.8;
    });
    const fine = (a, e) => { const c = eye(a, e); return open(c, q) && (s.hidden || (daily.ways.sees(c, head) && clear(c))); };
    // a view that still works is kept: people don't want the world swinging about them
    const off = now && Math.abs(Math.atan2(Math.sin(now.az - az), Math.cos(now.az - az)));
    if (now && !s.hidden && off < (moving ? 0.5 : 2.2) && fine(now.az, now.el)) return { az: moving ? now.az + Math.atan2(Math.sin(az - now.az), Math.cos(az - now.az)) * 0.5 : now.az, el: now.el, dist };
    for (const e of [el_, 0.42, 0.75, 1.1]) for (let k = 0; k <= 8; k++) for (const w of k ? [1, -1] : [1]) {
      const a = az + k * 0.33 * w;
      if (fine(a, e)) return { az: a, el: e, dist };
    }
    return { az, el: 1.1, dist };
  }

  // --- the words -------------------------------------------------------------------------------------------
  const nameOf = q => { if (!q.person) return crowd(q.kind); const r = agent.person ? relation(W, agent.person, q.person) : ""; return r ? `${q.person.name}, ${r}` : q.person.name; };
  function withWhom(i) {
    const c = company(agent, i, people.people), known = c.filter(q => q.person), rest = c.length - known.length;
    for (const q of known) if (!met.includes(q)) met.push(q);
    if (!known.length && rest && !agent.person) for (const q of c.slice(0, 2)) if (!met.includes(q)) met.push(q);
    const say = known.slice(0, 3).map(q => (known.length === 1 ? nameOf(q) : known.length <= 3 ? `${q.person.name}${relationShort(q)}` : q.person.name));
    if (known.length > 3) say.push(`${known.length - 3} more`);
    else if (rest) say.push(rest === 1 ? crowd(c.find(q => !q.person).kind) : `${rest} townsfolk`);
    return say.length ? `With ${list(say)}.` : "";
  }
  const relationShort = q => { const r = agent.person ? relation(W, agent.person, q.person) : ""; return r.startsWith("their ") ? ` (${r})` : ""; };
  // what they hold to be true, a different thing on each walk; and last night's dream (both are on their Codex page)
  function thought(i) {
    if (!agent.person) return "";
    const b = W.beliefsOf(agent.person.id).slice(0, 12);
    return b.length ? `On their mind: “${clip(b[(i * 5 + (daily.day || 0) * 3) % b.length].interpretation, 150)}”` : "";
  }
  function dream() {
    const all = agent.person ? W.dreamsOf(agent.person.id) : [], d = all[1] || all[0];         // last night's; tonight's is the newest
    if (!d) return "";
    return d.recalled ? `Waking from a dream: “${clip(d.retelling || d.text, 190)}”` : "Dreamt something, and lost it on waking.";
  }
  function lines(s, i) {
    if (s.hidden) {
      if (i === agent.day.length - 1) return u < agent.wake + 0.5 ? [`${agent.homeName === "home" ? "At home" : cap("where they are staying")}, just before the day begins.`, dream()] : [cap(s.label) + ", and to bed.", agent.bedWhy ? cap(agent.bedWhy) + "." : ""];
      return [cap(s.label) + "."];
    }
    if (s.route) return [cap(s.label) + ".", s.route.length > 45 ? thought(i) : ""];
    const deed = s.deed ? clip(s.deed.text, 170) : "";
    return [`${cap(s.label)}. ${withWhom(i)}`, deed ? `This season: ${deed}` : s.why ? cap(s.why) + "." : ""];
  }

  function build() {
    const p = agent.person, h = p && W.house(p.house_id), age = p && W.age(p);
    el.innerHTML = `<div class="in"><div class="who">${p ? (W.portraitUrl(p) ? W.portrait(p, 46) : W.crest(h, 46)) : ""}<div><b>${esc(p ? p.name : cap(agent.kind))}</b>
        <small>${p ? esc([h ? "House " + h.name : "", p.role, age != null ? (age < 1 ? "newborn" : age + (age === 1 ? " year old" : " years old")) : ""].filter(Boolean).join(", ")) : "One of the townsfolk"}</small></div><time></time></div>
      <div class="say" aria-live="polite"></div>
      <div class="strip" tabindex="0" role="slider" aria-label="Their day" aria-valuemin="0" aria-valuemax="100"></div>
      <div class="keys"><button class="on">Skip ahead</button><button class="other">Someone else</button><button class="leave">Leave</button></div></div>`;
    hour = el.querySelector("time");
    el.querySelector(".who img")?.addEventListener("error", e => { e.target.outerHTML = W.crest(h, 46); });
    el.querySelector(".on").onclick = () => skip();
    el.querySelector(".other").onclick = () => start(someone());
    el.querySelector(".leave").onclick = stop;
    const strip = el.querySelector(".strip"), go = e => { const r = strip.getBoundingClientRect(); jump(first() + Math.min(0.995, Math.max(0, (e.clientX - r.left) / r.width)) * (last() - first())); };
    strip.addEventListener("pointerdown", e => { strip.setPointerCapture(e.pointerId); mark?.classList.add("held"); });
    strip.addEventListener("pointermove", e => { if (strip.hasPointerCapture?.(e.pointerId) && mark) { const r = strip.getBoundingClientRect(); mark.style.left = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)) + "%"; } });
    strip.addEventListener("pointerup", e => { mark?.classList.remove("held"); go(e); });
    strip.addEventListener("keydown", e => { if (e.key === "ArrowRight") { skip(); e.stopPropagation(); } else if (e.key === "ArrowLeft") { back(); e.stopPropagation(); } });
  }
  const first = () => agent.wake - 0.006, last = () => agent.day[agent.day.length - 1].t0 + 0.02;
  function drawStrip() {
    stripDay = agent.day;
    const strip = el.querySelector(".strip"), all = last() - first();
    strip.innerHTML = `<i class="home" style="width:${(0.6 / all).toFixed(2)}%"></i>` + agent.day.map((s, i) => {
      const w = (Math.min(s.t1, last()) - s.t0) / all * 100;
      return `<i class="${s.route ? "go" : s.hidden ? "home" : s.supper ? "supper" : "stay"}" style="width:${w.toFixed(2)}%" title="${clock(s.t0)} ${esc(s.label)}"></i>`;
    }).join("") + "<span></span>";
    mark = strip.querySelector("span");
  }
  function skip() {
    if (dreaming) { dreams.next(); return; }
    if (cutting) return;
    if (early) { jump(agent.wake + 0.0003); return; }
    const s = agent.day[leg]; if (!s) return; if (leg >= agent.day.length - 1) { if (dreamt) finish(); else sleep(); } else jump(s.t1 + 0.0002); }
  function back() { jump(leg > 0 && leg < agent.day.length ? agent.day[leg - 1].t0 + 0.0002 : agent.wake + 0.0003); }

  // at the end of the day, into their dream (scene/dream.js); then whose day next
  function sleep() {
    const d = agent.person && W.dreamsOf(agent.person.id)[0];
    dreamt = true;
    if (!d) { finish(); return; }
    dreaming = true;
    document.body.classList.add("dreaming");
    const say = el.querySelector(".say"), painting = W.paintingOf(d);
    say.innerHTML = `<p>${esc(agent.person.name)} is dreaming.</p>`;
    dreams.enter({ text: d.retelling || d.text, painting }, {
      onLine: line => { say.innerHTML = line ? `<p class="told">${esc(line)}</p>` : `<p class="soft">${painting ? "Arcadia painted this one." : d.recalled ? "They will remember this one." : "By morning it will be gone."}</p>`; },
      onEnd: () => { dreaming = false; finish(); } });
  }
  function finish() {
    if (!end.hidden) return;
    const next = met.filter(q => q !== agent).slice(0, 4), other = someone();
    end.innerHTML = `<h2>${esc(agent.person ? agent.person.name : "The " + agent.kind)} is asleep</h2>
      <p>${next.length ? `They crossed paths with ${met.length === 1 ? "one person" : met.length + " people"} today. Whose day next?` : "They kept to themselves today. Whose day next?"}</p>
      <div>${[...next, ...(other && !next.includes(other) ? [other] : [])].map((q, i) => `<button data-i="${i}">${esc(q.person ? q.person.name : cap(q.kind))}</button>`).join("")}<button class="again">The same day again</button><button class="leave">Leave</button></div>`;
    end.hidden = false;
    const all = [...next, ...(other && !next.includes(other) ? [other] : [])];
    end.querySelectorAll("[data-i]").forEach(b => { b.onclick = () => start(all[+b.dataset.i]); });
    end.querySelector(".again").onclick = () => { end.hidden = true; dreams.leave(); dreamt = false; document.body.classList.remove("dreaming"); jump(agent.wake - 0.004, true); };
    end.querySelector(".leave").onclick = stop;
    end.querySelector("button").focus({ preventScroll: true });
  }

  function update(dt, t) {
    if (!self.on || !agent.day) return;
    if (stripDay !== agent.day) drawStrip();
    u = t < agent.wake ? t + 1 : t;
    let i = agent.day.findIndex(s => u >= s.t0 && u < s.t1);
    if (i < 0) i = agent.day.length - 1;
    const s = agent.day[i];
    early = i === agent.day.length - 1 && t < agent.wake && t > agent.wake - 0.06;
    if (early) u = t;                                    // the last minutes before waking belong to the start of the strip
    if (dreaming || !end.hidden) { hour.textContent = clock(t); return; }        // (asleep: the clock runs on, the words are the dream's)
    if (i !== leg) {
      leg = i; spent = 0; side = i % 2 ? 1 : -1; look = 0;
      const say = lines(s, i).filter(Boolean);
      el.querySelector(".say").innerHTML = say.map((x, k) => `<p${k ? ' class="soft"' : ""}>${esc(x)}</p>`).join("");
      stayFor = 5 + say.join(" ").split(/\s+/).length * 0.28;
    }
    spent += dt;
    hour.textContent = clock(t);
    if (!mark.classList.contains("held")) mark.style.left = Math.min(100, Math.max(0, ((u - first()) / (last() - first())) * 100)).toFixed(2) + "%";
    // keep the view: worked out afresh a couple of times a second
    if ((look -= dt) <= 0 && !cutting) {
      look = 0.45;
      const q = rig.follow?.();
      const c = rig.chase, mine = c?.hands > 0;                 // (hands: the viewer has just turned the view)
      if (q) {
        const v = view(q, s, c && c.az != null ? { az: c.az, el: c.el } : null), turn = Math.abs(Math.atan2(Math.sin(v.az - rig.view.az), Math.cos(v.az - rig.view.az)));
        // a long way round, through walls and people: cut there, as a film would, but not again and again
        lastCut += 0.45;
        if (!mine && turn > 1.1 && lastCut > 2) { lastCut = 0; rig.jump({ x: q.x, z: q.z, ...v }); }
        rig.chase = { ...v, hands: c?.hands, dist: mine ? null : v.dist };
      }
    }
    if (cutting || !end.hidden) return;
    const left = s.t1 - u, PACE = 1 / 2400;
    if (early) { if (spent > stayFor + 2) jump(agent.wake + 0.0003); }
    else if (i === agent.day.length - 1) { if (spent > 6) dreamt ? finish() : sleep(); }
    else if (s.route) { if (spent > 26 && left > 14 * PACE) jump(s.t1 - 8 * PACE); }           // a long road: cut to its last stretch
    else if (spent > stayFor && left > 4 * PACE) jump(s.t1 - 1.5 * PACE);
  }
  addEventListener("keydown", e => { if (self.on && e.key === "Escape") stop(); });
  return self;
}
