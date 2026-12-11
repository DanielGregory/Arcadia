// The review page's Audit tab: the two-week audit's charts, drawn from site/audit/audit_2wk.json
// (made by `python -m world.audit`, read-only). Plain SVG, no library.
//
// Chart rules this follows (the dataviz method): one y-axis per chart; colours by series in a fixed order
// (--s1..--s7, validated for colour-blind separation in light and dark); a legend whenever there are 2+ series;
// hover shows the values; every chart has a table view, so nothing depends on colour alone; text uses the page's
// ink colours, never a series colour.

(() => {
  const el = document.getElementById("audit");
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = v => v == null ? "–" : (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : (Number.isInteger(v) ? String(v) : v.toFixed(2)));
  const charts = [];          // re-drawn on resize: [{host, spec}]
  let tip;

  // ------------------------------------------------------------------ tooltip
  function showTip(evt, html) {
    tip.innerHTML = html; tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let x = evt.clientX + 14, y = evt.clientY + 14;
    if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - 14;
    tip.style.left = `${Math.max(8, x)}px`; tip.style.top = `${Math.max(8, y)}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  // ------------------------------------------------------------------ a chart
  // spec: {title, sub, x: [labels], series: [{name, values, slot}], type: "line"|"bar"|"stack"|"stack100",
  //        yMax, yFmt, ref: {value, label}, unit}
  function chartCard(spec) {
    const card = document.createElement("figure");
    card.className = "viz-card";
    const legend = spec.series.length > 1
      ? `<div class="viz-legend">${spec.series.map(s => `<span><i style="background:var(--s${s.slot})"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
    card.innerHTML = `<figcaption><strong>${esc(spec.title)}</strong>${spec.sub ? `<span>${esc(spec.sub)}</span>` : ""}</figcaption>${legend}
      <div class="viz-plot" role="img" aria-label="${esc(spec.title)}"></div>
      <details><summary>Table</summary><div class="viz-table">${table(spec)}</div></details>`;
    const host = card.querySelector(".viz-plot");
    charts.push({ host, spec });
    return card;
  }

  function table(spec) {
    return `<table><thead><tr><th>${esc(spec.xName || "Year")}</th>${spec.series.map(s => `<th>${esc(s.name)}</th>`).join("")}</tr></thead><tbody>${
      spec.x.map((x, i) => `<tr><td>${esc(x)}</td>${spec.series.map(s => `<td>${fmt(s.values[i])}${spec.unit || ""}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }

  function draw({ host, spec }) {
    const W = host.clientWidth || 280, H = spec.height || 210, mini = H < 120;
    const m = { l: mini ? 26 : 40, r: spec.type === "line" && spec.series.length <= 4 && W > 420 ? 92 : 12, t: 8, b: mini ? 8 : 24 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b, n = spec.x.length;
    const stacked = spec.type === "stack" || spec.type === "stack100";
    const totals = spec.x.map((_, i) => spec.series.reduce((a, s) => a + (s.values[i] || 0), 0));
    let yMax = spec.yMax ?? (stacked ? Math.max(...totals) : Math.max(...spec.series.flatMap(s => s.values.filter(v => v != null)), spec.ref?.value || 0));
    if (spec.type === "stack100") yMax = 1;
    yMax = yMax || 1;
    const nice = niceTicks(yMax);
    yMax = nice[nice.length - 1];
    const y = v => m.t + ih - (v / yMax) * ih;
    const band = iw / n, cx = i => m.l + band * (i + 0.5);
    const yf = spec.yFmt || (v => spec.type === "stack100" ? `${Math.round(v * 100)}%` : fmt(v));
    let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
    for (const t of (mini ? [0, nice.at(-1)] : nice)) svg += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${m.l - 6}" y="${y(t) + 4}" text-anchor="end">${yf(t)}</text>`;
    const every = Math.ceil(n / Math.max(1, Math.floor(iw / 34)));
    if (!mini) spec.x.forEach((x, i) => { if (i % every === 0 || i === n - 1) svg += `<text class="tick" x="${cx(i)}" y="${H - 6}" text-anchor="middle">${esc(x)}</text>`; });
    if (spec.type === "line") {
      spec.series.forEach(s => {
        const pts = s.values.map((v, i) => v == null ? null : [cx(i), y(v)]);
        let d = "", pen = false;
        pts.forEach(p => { if (!p) { pen = false; return; } d += `${pen ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`; pen = true; });
        svg += `<path d="${d}" fill="none" stroke="var(--s${s.slot})" stroke-width="2" stroke-linejoin="round"/>`;
        if (n <= 16 && !mini) pts.forEach(p => p && (svg += `<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="var(--s${s.slot})" stroke="var(--card)" stroke-width="2"/>`));
        const last = [...pts].reverse().find(Boolean);
        if (m.r > 20 && last) svg += `<text class="dlabel" x="${last[0] + 8}" y="${last[1] + 4}">${esc(s.name)}</text>`;
      });
    } else {
      const k = spec.series.length, gw = Math.min(band * 0.72, stacked ? 30 : 14 * k);
      spec.x.forEach((_, i) => {
        let base = 0;
        spec.series.forEach((s, j) => {
          let v = s.values[i] || 0;
          if (spec.type === "stack100") v = totals[i] ? v / totals[i] : 0;
          if (!v) return;
          let x0, w, y0, y1;
          if (stacked) { x0 = cx(i) - gw / 2; w = gw; y0 = y(base + v); y1 = y(base); base += v; }
          else { w = gw / k; x0 = cx(i) - gw / 2 + j * w; y0 = y(v); y1 = y(0); }
          const top = stacked ? j === k - 1 || !spec.series.slice(j + 1).some(t => t.values[i]) : true;
          svg += bar(x0 + (stacked ? 0 : 1), y0, w - (stacked ? 0 : 2), y1 - y0, top, s.slot);
        });
      });
    }
    if (spec.ref) svg += `<line class="ref" x1="${m.l}" x2="${W - m.r}" y1="${y(spec.ref.value)}" y2="${y(spec.ref.value)}"/><text class="tick" x="${W - m.r - 4}" y="${y(spec.ref.value) - 5}" text-anchor="end">${esc(spec.ref.label)}</text>`;
    svg += `<line class="cross" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" visibility="hidden"/>`;
    spec.x.forEach((_, i) => svg += `<rect class="hit" data-i="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ih}"/>`);
    host.innerHTML = svg + "</svg>";
    const cross = host.querySelector(".cross");
    host.querySelectorAll(".hit").forEach(r => {
      const i = +r.dataset.i;
      const html = `<b>${esc(spec.xName || "Year")} ${esc(spec.x[i])}</b>` + spec.series.map(s => {
        let v = s.values[i];
        const pct = spec.type === "stack100" && totals[i] ? ` (${Math.round((v || 0) / totals[i] * 100)}%)` : "";
        return `<div><i style="background:var(--s${s.slot})"></i>${esc(s.name)} <b>${fmt(v)}${spec.unit || ""}</b>${pct}</div>`;
      }).join("");
      const on = e => { showTip(e, html); if (spec.type === "line") { cross.setAttribute("x1", cx(i)); cross.setAttribute("x2", cx(i)); cross.setAttribute("visibility", "visible"); } };
      r.addEventListener("pointermove", on); r.addEventListener("pointerdown", on);
      r.addEventListener("pointerleave", () => { hideTip(); cross.setAttribute("visibility", "hidden"); });
    });
  }

  // a bar with a 4px rounded data-end (top only), anchored square on the baseline
  function bar(x, y0, w, h, round, slot) {
    if (h <= 0 || w <= 0) return "";
    const r = round ? Math.min(4, w / 2, h) : 0;
    return `<path d="M${x},${y0 + h}V${y0 + r}Q${x},${y0} ${x + r},${y0}H${x + w - r}Q${x + w},${y0} ${x + w},${y0 + r}V${y0 + h}Z" fill="var(--s${slot})" stroke="var(--card)" stroke-width="1"/>`;
  }

  function niceTicks(max) {
    const step0 = max / 4, mag = 10 ** Math.floor(Math.log10(step0)), f = step0 / mag;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    const out = [];
    for (let v = 0; v <= max + step * 0.999; v += step) out.push(+v.toFixed(6));
    return out;
  }

  // ------------------------------------------------------------------ feelings grid (diverging: cold red, warm blue, grey middle)
  function grid(title, g, houses) {
    const cell = (a, b) => {
      if (a === b) return `<td class="self"></td>`;
      const v = g[`${a}>${b}`];
      if (v == null) return `<td class="none" title="no feeling recorded">·</td>`;
      const p = Math.min(100, Math.round(Math.abs(v) / 0.65 * 100));
      const bg = `color-mix(in oklab, var(${v < 0 ? "--div-neg" : "--div-pos"}) ${p}%, var(--div-mid))`;
      return `<td style="background:${bg}" class="${p > 55 ? "strong" : ""}" title="${a} → ${b}: ${v.toFixed(2)}">${v.toFixed(1).replace("-0.", "−.").replace("0.", ".")}</td>`;
    };
    return `<figure class="viz-card"><figcaption><strong>${esc(title)}</strong><span>row's feeling toward column, −1 to +1</span></figcaption>
      <div class="viz-legend"><span><i style="background:var(--div-neg)"></i>cold</span><span><i style="background:var(--div-mid)"></i>none</span><span><i style="background:var(--div-pos)"></i>warm</span><span>· no record</span></div>
      <div class="heat"><table><thead><tr><th></th>${houses.map(h => `<th>${h.slice(0, 3)}</th>`).join("")}</tr></thead>
      <tbody>${houses.map(a => `<tr><th>${a}</th>${houses.map(b => cell(a, b)).join("")}</tr>`).join("")}</tbody></table></div></figure>`;
  }

  // ------------------------------------------------------------------ the tab
  function renderV0(d, root) {
    const years = d.population.filter(p => p.year >= 1);
    const Y = years.map(p => p.year);
    const at = (arr, k) => Y.map(y => (arr.find(r => r.year === y) || {})[k] ?? null);
    const HOUSES = ["Corvane", "Valerius", "Theren", "Aurelian", "Marcellan", "Cassian", "Severin", "Damaris", "Veyra", "Solenne"];
    const unatt = Y.map(y => d.clients["(unattached)"]?.[y]?.count ?? null);
    const fams = ["threaten", "search", "confess", "marriage", "investigate"];
    const fam = f => Y.map(y => (d.proposals.find(p => p.year === y)?.families || {})[f] || 0);
    const famOther = Y.map(y => { const f = d.proposals.find(p => p.year === y)?.families || {}; return Object.entries(f).filter(([k]) => !fams.includes(k)).reduce((a, [, v]) => a + v, 0); });
    const step = (names, y) => names.reduce((a, s) => a + (d.nightly.steps[y]?.[s] || 0), 0);
    const calls = s => Y.map(y => d.nightly.calls.find(c => c.year === y && c.step === "storyteller")?.[s] ?? null);

    root.innerHTML = `
      <div class="audit-head">
        <h2>Two-week audit · 18 Nov – 1 Dec</h2>
        <p>Read-only, from the state after year 12. The full report is <a href="https://github.com/DanielGregory/Arcadia/blob/main/docs/audit_2wk.md">docs/audit_2wk.md</a>. Only what Corva knows: the lovers' whereabouts are <b>${d.flight.known_in_world ? "known" : "not known"}</b> in-world (0 sealed events, ${d.flight.searches} searches found no trace).</p>
        <div class="verdict" role="note"><b>Verdict: looping and stagnating, with an economic spiral.</b> The plumbing is healthy (12 of 13 nights ran, ~70 min each; 13 of 14 mornings published). But beliefs about the Flight are identical to year 1, threats are up to 63% of all proposals, promotions stopped in year 2, and unattached townsfolk rose from 36 to 124 as hungry houses lost their clients.</div>
      </div>
      <h3>Life</h3><div class="viz-grid" id="a-life"></div>
      <h3>Houses</h3><div class="viz-grid" id="a-houses"></div>
      <h3>Storyteller, dreams and checks</h3><div class="viz-grid" id="a-story"></div>
      <h3>Health</h3><div class="viz-grid" id="a-health"></div>
      <h3>Morning wallpaper</h3><div id="a-morning"></div>`;
    const put = (id, ...cards) => cards.forEach(c => document.getElementById(id).append(typeof c === "string" ? Object.assign(document.createElement("div"), { innerHTML: c }).firstElementChild : c));

    put("a-life",
      chartCard({ title: "Births, deaths and promotions", sub: "per year", x: Y, type: "bar",
        series: [{ name: "Births", values: at(years, "births"), slot: 1 }, { name: "Deaths", values: at(years, "deaths"), slot: 2 }, { name: "Promotions", values: at(years, "promotions"), slot: 3 }] }),
      chartCard({ title: "People by tier", sub: "alive at year's end, absent lovers excluded; townsfolk fixed at 200", x: Y, type: "line",
        series: [{ name: "Side", values: at(years, "side"), slot: 1 }, { name: "Principals", values: at(years, "principals"), slot: 2 }] }),
      chartCard({ title: "Factions", sub: "none have formed: no faction mechanism exists. The nearest thing, principals in the de facto blame-Theren camp:",
        x: Y, type: "line", series: [{ name: "Principals in the camp", values: d.factions.camp_against_theren.map(c => c.members), slot: 1 }] }));

    put("a-houses",
      chartCard({ title: "Townsfolk: with a house vs unattached", sub: "of 200, each winter", x: Y, type: "line",
        series: [{ name: "Unattached", values: unatt, slot: 1 }, { name: "With a house", values: unatt.map(u => u == null ? null : 200 - u), slot: 2 }] }));
    // clients per house: small multiples (10 houses is too many colours for one chart)
    const sm = document.createElement("figure"); sm.className = "viz-card";
    sm.innerHTML = `<figcaption><strong>Clients per house</strong><span>each winter, same scale (0–30); loyalty in the table</span></figcaption><div class="multiples"></div>
      <details><summary>Table</summary><div class="viz-table"><table><thead><tr><th>House</th>${Y.map(y => `<th>${y}</th>`).join("")}</tr></thead><tbody>${
      HOUSES.map(h => `<tr><td>${h}</td>${Y.map(y => { const c = d.clients[h]?.[y]; return `<td>${c ? `${c.count} (${c.loyalty.toFixed(2)})` : "–"}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div></details>`;
    HOUSES.forEach(h => {
      const box = document.createElement("div"); box.className = "multiple";
      box.innerHTML = `<div class="mname">${h} <b>${d.clients[h]?.[Y.at(-1)]?.count ?? "–"}</b></div><div class="viz-plot"></div>`;
      sm.querySelector(".multiples").append(box);
      charts.push({ host: box.querySelector(".viz-plot"), spec: { title: h, x: Y, type: "line", yMax: 30, height: 90, series: [{ name: "Clients", values: Y.map(y => d.clients[h]?.[y]?.count ?? null), slot: 1 }] } });
    });
    put("a-houses", sm,
      grid("Feelings between houses · year 1", d.feelings_year1, HOUSES),
      grid("Feelings between houses · year 12", d.feelings_now, HOUSES));

    put("a-story",
      chartCard({ title: "Storyteller proposals by action", sub: "share of each year's 78–80 proposals", x: Y, type: "stack100",
        series: [...fams.map((f, i) => ({ name: f[0].toUpperCase() + f.slice(1), values: fam(f), slot: i + 1 })), { name: "Everything else", values: famOther, slot: 6 }] }),
      chartCard({ title: "Proposals accepted (in full or in part)", x: Y, type: "line", yMax: 1, yFmt: v => `${Math.round(v * 100)}%`,
        series: [{ name: "Accepted", values: Y.map(y => d.proposals.find(p => p.year === y)?.acceptance ?? null), slot: 1 }] }),
      chartCard({ title: "New dream symbols", sub: "first seen that year (the symbol lexicon was used up in year 1)", x: Y, type: "bar",
        series: [{ name: "New symbols", values: at(d.dreams.symbols_by_year, "new"), slot: 1 }] }),
      chartCard({ title: "Dreams reusing earlier symbols", x: Y, type: "line", yMax: 1, yFmt: v => `${Math.round(v * 100)}%`,
        series: [{ name: "Share", values: at(d.dreams.symbols_by_year, "reuse_share"), slot: 1 }] }),
      chartCard({ title: "Out-of-world words caught", sub: "in dream interpretations (year 9's 0 is likely a gap in the stats)", x: Y, type: "bar",
        series: [{ name: "Caught", values: at(d.interpretation.checks, "caught"), slot: 1 }, { name: "Cut after a retry", values: at(d.interpretation.checks, "cut"), slot: 2 }] }),
      chartCard({ title: "Interpretations: what the readings are about", sub: "the dreamer's own reading", x: Y, type: "stack",
        series: [{ name: "No house", values: at(d.interpretation.readings, "none"), slot: 1 },
                 { name: "A house", values: Y.map(y => { const r = d.interpretation.readings.find(x => x.year === y); return r ? r.n - r.none : null; }), slot: 2 }] }));

    const runs = d.nightly.runs;
    put("a-health",
      chartCard({ title: "Nightly run time", sub: "minutes per night (one Corva year); 19 Nov failed before starting", x: runs.map(r => r.year), type: "bar", unit: " min",
        ref: { value: 120, label: "2-hour ceiling" }, yMax: 120, series: [{ name: "Minutes", values: runs.map(r => r.minutes), slot: 1 }] }),
      chartCard({ title: "Time per step", sub: "minutes per Corva year", x: Y, type: "stack", unit: " min",
        series: [{ name: "Storyteller", values: Y.map(y => step(["storyteller proposals"], y)), slot: 1 },
                 { name: "Dreams", values: Y.map(y => step(["dreams (run 5)"], y)), slot: 2 },
                 { name: "Interpretations", values: Y.map(y => step(["interpretations"], y)), slot: 3 },
                 { name: "Chronicles", values: Y.map(y => step(["chronicle (once a year)", "chronicle"], y)), slot: 4 },
                 { name: "Model loads, bios", values: Y.map(y => step(["load interpreter (1.5B)", "load storyteller (3B)", "load instruct model", "promotions and bios"], y)), slot: 5 }]
          .map(s => ({ ...s, values: s.values.map(v => +v.toFixed(1)) })) }),
      chartCard({ title: "Storyteller prompt size", sub: "tokens per call: the maximum is pinned at the trim budget", x: Y, type: "line", yMax: 1800,
        series: [{ name: "Largest", values: calls("pmax"), slot: 1 }, { name: "Average", values: calls("ptok"), slot: 2 }] }),
      chartCard({ title: "State file size", sub: "KB at each push to the private model repo", xName: "Push", x: d.growth.sizes.map(s => s.t.slice(5, 10)), type: "line",
        series: [{ name: "KB", values: d.growth.sizes.map(s => s.kb), slot: 1 }] }));

    const ms = d.mornings.filter(m => m.day >= "2026-11-18");
    const status = m => !m.published_utc ? ["missing", "✕"] : m.on_time ? ["on time", "✓"] : ["late", "!"];
    document.getElementById("a-morning").innerHTML = `<figure class="viz-card"><figcaption><strong>Mornings, published by 9:00 am Central</strong>
      <span>${ms.filter(m => m.on_time).length} on time · ${ms.filter(m => m.published_utc && !m.on_time).length} late · ${ms.filter(m => !m.published_utc).length} missing · ${ms.reduce((a, m) => a + (m.gpu_minutes || 0), 0).toFixed(1)} GPU min</span></figcaption>
      <div class="days">${ms.map(m => { const [s, icon] = status(m); return `<div class="day st-${s.replace(" ", "")}" title="${m.day}: ${s}${m.failures.length ? " · " + esc(m.failures.join("; ")) : ""}">
        <span class="ic">${icon}</span><b>${+m.day.slice(8)} ${m.day.slice(5, 7) === "11" ? "Nov" : "Dec"}</b><span>${s}</span><span class="dim">${m.starts > 1 ? m.starts + " starts" : "&nbsp;"}</span></div>`; }).join("")}</div>
      <details><summary>Table</summary><div class="viz-table"><table><thead><tr><th>Day</th><th>Published (UTC)</th><th>Status</th><th>Starts</th><th>Failures</th><th>GPU min</th></tr></thead><tbody>${
      ms.map(m => `<tr><td>${m.day}</td><td>${m.published_utc || "–"}</td><td>${status(m)[0]}</td><td>${m.starts}</td><td>${esc(m.failures.join("; ")) || "–"}</td><td>${fmt(m.gpu_minutes)}</td></tr>`).join("")}</tbody></table></div></details></figure>`;

  }

  // clients per house as small multiples (10 houses is too many colours for one chart)
  function clientMultiples(d, Y, HOUSES, yMax) {
    const sm = document.createElement("figure"); sm.className = "viz-card";
    sm.innerHTML = `<figcaption><strong>Clients per house</strong><span>each winter, same scale (0–${yMax}); loyalty in the table</span></figcaption><div class="multiples"></div>
      <details><summary>Table</summary><div class="viz-table"><table><thead><tr><th>House</th>${Y.map(y => `<th>${y}</th>`).join("")}</tr></thead><tbody>${
      HOUSES.map(h => `<tr><td>${h}</td>${Y.map(y => { const c = d.clients[h]?.[y]; return `<td>${c ? `${c.count} (${(c.loyalty ?? 0).toFixed(2)})` : "–"}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div></details>`;
    HOUSES.forEach(h => {
      const box = document.createElement("div"); box.className = "multiple";
      box.innerHTML = `<div class="mname">${h} <b>${d.clients[h]?.[Y.at(-1)]?.count ?? "–"}</b></div><div class="viz-plot"></div>`;
      sm.querySelector(".multiples").append(box);
      charts.push({ host: box.querySelector(".viz-plot"), spec: { title: h, x: Y, type: "line", yMax, height: 90, series: [{ name: "Clients", values: Y.map(y => d.clients[h]?.[y]?.count ?? null), slot: 1 }] } });
    });
    return sm;
  }

  // ------------------------------------------------------------------ engine v1: the 30-year fast-forward
  function renderV1(d, root) {
    const v = d.v1, last = d.last_year;
    const Y = Array.from({ length: last }, (_, i) => i + 1);
    const years = d.population.filter(p => p.year >= 1);
    const at = (arr, k) => Y.map(y => (arr.find(r => r.year === y) || {})[k] ?? null);
    const HOUSES = ["Corvane", "Valerius", "Theren", "Aurelian", "Marcellan", "Cassian", "Severin", "Damaris", "Veyra", "Solenne"];
    const unatt = Y.map(y => d.clients["(unattached)"]?.[y]?.count ?? null);
    const town = v.economy.townsfolk;
    const fams = ["threaten", "search", "marriage", "alliance", "work_land"];
    const fam = f => Y.map(y => (d.proposals.find(p => p.year === y)?.families || {})[f] || 0);
    const famOther = Y.map(y => { const f = d.proposals.find(p => p.year === y)?.families || {}; return Object.entries(f).filter(([k]) => !fams.includes(k)).reduce((a, [, n]) => a + n, 0); });
    const fl = v.flight_by_year;
    const summary = (d.summary || "").trim();
    root.innerHTML = `
      <div class="audit-head">
        <h2>Engine v1 · ${last}-year fast-forward (harness)</h2>
        <p>From the seed (the Flight), offline, in ${d.minutes} minutes: the 3B storyteller for a sample of houses, the cheap policy for the rest, placeholder dreams. Nothing here is the live world. The full report is <a href="https://github.com/DanielGregory/Arcadia/blob/claude/arcadia-ml-setup-hhn3dv/docs/audit_v1_${esc(d.tag)}.md">docs/audit_v1_${esc(d.tag)}.md</a>. The lovers' whereabouts are <b>${d.flight.public_hits ? "known" : "not known"}</b> in-world${d.flight.sealed_events ? ` (a trace was found privately ${d.flight.sealed_events} time${d.flight.sealed_events > 1 ? "s" : ""}; the finders told no one)` : ""}.</p>
        ${summary ? `<div class="verdict" role="note">${summary}</div>` : ""}
      </div>
      <h3>Life</h3><div class="viz-grid" id="a-life"></div>
      <h3>Beliefs and factions</h3><div class="viz-grid" id="a-beliefs"></div>
      <h3>Houses and the economy</h3><div class="viz-grid" id="a-houses"></div>
      <h3>Storyteller, the ladder, culture</h3><div class="viz-grid" id="a-story"></div>
      <h3>Health</h3><div class="viz-grid" id="a-health"></div>`;
    const put = (id, ...cards) => cards.forEach(c => document.getElementById(id).append(typeof c === "string" ? Object.assign(document.createElement("div"), { innerHTML: c }).firstElementChild : c));
    put("a-life",
      chartCard({ title: "Births, deaths and promotions", sub: "per year; principals die too, and successions free their places", x: Y, type: "bar",
        series: [{ name: "Births", values: at(years, "births"), slot: 1 }, { name: "Deaths", values: at(years, "deaths"), slot: 2 }, { name: "Promotions", values: at(years, "promotions"), slot: 3 }] }),
      chartCard({ title: "People by tier", sub: "alive at year's end, absent lovers excluded", x: Y, type: "line",
        series: [{ name: "Side", values: at(years, "side"), slot: 1 }, { name: "Principals", values: at(years, "principals"), slot: 2 }] }),
      chartCard({ title: "Weddings", sub: "per year (from betrothals and everyday marriages)", x: Y, type: "bar",
        series: [{ name: "Weddings", values: at(years, "weddings"), slot: 1 }] }));
    put("a-beliefs",
      chartCard({ title: "Why they left: who believes what", sub: "holders each winter (living people in Corva)", x: Y, type: "line",
        series: [{ name: "Carried off", values: fl.force, slot: 1 }, { name: "Her own will", values: fl.willing, slot: 2 }, { name: "Theren's plot", values: fl.plot, slot: 3 }] }),
      chartCard({ title: "Where they went: who believes what", sub: "holders each winter", x: Y, type: "line",
        series: [{ name: "East", values: fl.east, slot: 1 }, { name: "North road", values: fl.north, slot: 2 }, { name: "Lost at sea", values: fl.lost, slot: 3 },
                 { name: "Hiding on the island", values: fl.hidden, slot: 4 }, { name: "The mainland", values: fl.mainland, slot: 5 }] }),
      chartCard({ title: "Belief changes", sub: "logged changes per year (spread, evidence, fading)", x: Y, type: "bar",
        series: [{ name: "Changes", values: v.beliefs.changes_by_year, slot: 1 }] }),
      chartCard({ title: "Active factions", sub: "each winter (founded, split, merged, dwindled)", x: Y, type: "bar",
        series: [{ name: "Factions", values: d.factions.count_by_year, slot: 1 }] }),
      chartCard({ title: "Faction memberships", sub: "each winter (a person can belong to more than one)", x: Y, type: "line",
        series: [{ name: "Memberships", values: d.factions.members_by_year, slot: 1 }] }));
    put("a-houses",
      chartCard({ title: "Townsfolk: with a house vs unattached", sub: "each winter (the town grows and shrinks)", x: Y, type: "line",
        series: [{ name: "Unattached", values: unatt, slot: 1 }, { name: "With a house", values: unatt.map((u, i) => u == null || town[i] == null ? null : town[i] - u), slot: 2 }] }),
      clientMultiples(d, Y, HOUSES, Math.max(30, ...HOUSES.flatMap(h => Y.map(y => d.clients[h]?.[y]?.count || 0)))),
      chartCard({ title: "Food: made vs needed", sub: "all houses, per year (the rest is bought over the sea or goes short)", x: Y, type: "line",
        series: [{ name: "Made", values: v.economy.food_made, slot: 1 }, { name: "Needed", values: v.economy.food_need, slot: 2 }] }),
      chartCard({ title: "Hunger and blight", sub: "events per year", x: Y, type: "bar",
        series: [{ name: "A house went hungry", values: v.economy.hunger, slot: 1 }, { name: "Blights", values: v.economy.blights, slot: 2 }] }),
      grid("Feelings between houses · year 1", d.feelings_year1, HOUSES),
      grid(`Feelings between houses · year ${last}`, d.feelings_now, HOUSES));
    put("a-story",
      chartCard({ title: "Proposals by action", sub: "share of each year's proposals (storyteller, policy and culture)", x: Y, type: "stack100",
        series: [...fams.map((f, i) => ({ name: f.replace("_", " ").replace(/^./, c => c.toUpperCase()), values: fam(f), slot: i + 1 })), { name: "Everything else", values: famOther, slot: 6 }] }),
      chartCard({ title: "The escalation ladder", sub: "repeated quarrels moved up (sanctions, lawsuits, raids, duels) or down (mediation, truce, marriage, gift)", x: Y, type: "bar",
        series: [{ name: "Up", values: v.ladder_up, slot: 1 }, { name: "Down", values: v.ladder_down, slot: 2 }] }),
      chartCard({ title: "Culture: works founded", sub: "shrines, customs, festivals and legends per year", x: Y, type: "bar",
        series: [{ name: "Works", values: v.culture.by_year, slot: 1 }] }),
      chartCard({ title: "Proposals accepted (in full or in part)", x: Y, type: "line", yMax: 1, yFmt: x => `${Math.round(x * 100)}%`,
        series: [{ name: "Accepted", values: Y.map(y => d.proposals.find(p => p.year === y)?.acceptance ?? null), slot: 1 }] }));
    put("a-health",
      chartCard({ title: "Harness run time", sub: "minutes per simulated year", x: Y, type: "bar", unit: " min",
        series: [{ name: "Minutes", values: v.runtime_by_year, slot: 1 }] }),
      chartCard({ title: "Real-world names scrubbed from dreams", sub: "dreams per year that had names replaced before anyone told them", x: Y, type: "bar",
        series: [{ name: "Dreams scrubbed", values: Y.map(y => d.scrubbed_by_year?.[y] ?? 0), slot: 1 }] }));
  }

  // ------------------------------------------------------------------ the tab: which audit
  const AUDITS = [{ file: "audit/audit_2wk.json", label: "Two weeks · the live world (v0)", render: renderV0 },
                  { file: "audit/audit_v1_30y.json", label: "30 years · engine v1 harness", render: renderV1 }];
  async function load() {
    tip = document.createElement("div"); tip.className = "viz-tip"; tip.hidden = true; document.body.appendChild(tip);
    let pick = 0;
    try { pick = +(localStorage.getItem("arcadia-audit") || 0) || 0; } catch (_) {}
    el.innerHTML = `<div class="audit-pick" role="radiogroup" aria-label="Which audit">${AUDITS.map((a, i) =>
      `<button class="chip${i === pick ? " on" : ""}" data-i="${i}" role="radio" aria-checked="${i === pick}">${esc(a.label)}</button>`).join("")}</div><div id="audit-body"></div>`;
    const body = el.querySelector("#audit-body");
    const show = async i => {
      charts.length = 0;
      el.querySelectorAll(".audit-pick .chip").forEach(b => { const on = +b.dataset.i === i; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
      try { localStorage.setItem("arcadia-audit", String(i)); } catch (_) {}
      body.innerHTML = `<p class="empty">Loading…</p>`;
      try {
        const d = await (await fetch(AUDITS[i].file, { cache: "no-cache" })).json();
        AUDITS[i].render(d, body);
        charts.forEach(draw);
      } catch (e) { body.innerHTML = `<p class="empty">Couldn't load this audit: ${esc(e.message)}</p>`; }
    };
    el.querySelectorAll(".audit-pick .chip").forEach(b => b.addEventListener("click", () => show(+b.dataset.i)));
    await show(pick);
    let t; new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => charts.forEach(draw), 120); }).observe(el);
  }

  let started = false;
  const go = () => { if (started || el.hidden) return; started = true; load().catch(e => { el.innerHTML = `<p class="empty">Couldn't load the audit: ${esc(e.message)}</p>`; }); };
  new MutationObserver(go).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  go();
})();
