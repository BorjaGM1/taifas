/* TAIFAS — UI: legend (key of the active lens: colour bar or categories, unit, source).
 * Numeric lenses also get a histogram (hexes per colour bin) that filters the map by range on hover / drag / tap. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).legend = function (A) {
    const { S, cols, enums } = A;

    // hexes per colour bin, the same binning as U.buildScale's S.color (zero class of log lenses left out)
    let hist = null; // {key, bins: [[hex]], max}
    function binsFor(l, sc) {
      if (hist && hist.key === l.key) return hist;
      const vals = cols[l.field], B = sc.binColors.length, bins = Array.from({ length: B }, () => []);
      let clipLo = false, clipHi = false; // values beyond the p2 / p98 domain, folded into the end bins
      for (let i = 0; i < vals.length; i++) {
        const t = sc.t(vals[i]);
        if (t === null || (sc.zeroColor && vals[i] <= 0)) continue;
        if (vals[i] < sc.domain[0]) clipLo = true; else if (vals[i] > sc.domain[1]) clipHi = true;
        bins[Math.min(B - 1, Math.round(t * (B - 1)))].push(i);
      }
      return (hist = { key: l.key, bins, clipLo, clipHi, max: Math.max(1, ...bins.map((b) => b.length)) });
    }
    // value at position t of the ramp (inverse of the scale)
    function valAt(sc, t) {
      const [lo, hi] = sc.domain;
      return sc.type === "log" ? lo * Math.pow(hi / lo, t) : lo + (hi - lo) * t;
    }

    // ---------------------------------------------------------------- scale labels
    // the two ends carry the real domain value ("≤" / "≥" when values beyond it are folded into the end colour) and both
    // a short unit; the round ticks in between, in the same notation, are kept only where they fit (fitTicks)
    function tickUnit(u) {
      u = String(u || "");
      // the leading unit of a longer one («€/persona», «mm/año», «ha quemadas», «h de sol/año»): the whole one goes on the line below
      const m = u.match(/^(€|%|km|mm|ha|h)[\s/]/);
      if (m) return m[1];
      // short ones whole (m, %, °C, años, hab/km², días/año); counts and ratios («bares/10.000 hab», «castillos») keep theirs below
      return u.length <= 8 && !/\s/.test(u) && u !== "año" ? u : "";
    }
    function ticksHTML(l, sc, h) {
      const yr = l.unit === "año" ? "año" : undefined, tu = tickUnit(l.unit), [lo, hi] = sc.domain, us = tu ? " " + U.esc(tu) : "";
      const out = [`<span class="lo" data-p="0">${h.clipLo ? "≤ " : ""}${U.fmt(lo, yr)}${us}</span>`,
        `<span class="hi" data-p="0">${h.clipHi ? "≥ " : ""}${U.fmt(hi, yr)}${us}</span>`];
      const ticks = sc.ticks.map((tk) => ({ v: tk.v, t: tk.t, p: sc.center != null && Math.abs(tk.v - sc.center) < 1e-9 ? 1 : 2 })); // the neutral middle first
      if (sc.type === "log") {
        // log scales: after the powers of ten, the 5s and then the 2s where they fit
        const l0 = Math.log10(lo), l1 = Math.log10(hi), have = new Set(sc.ticks.map((tk) => +tk.v.toPrecision(6)));
        for (let e = Math.floor(l0); e <= Math.ceil(l1); e++) [[5, 3], [2, 4]].forEach(([m, p]) => {
          const v = +(m * Math.pow(10, e)).toPrecision(6);
          if (!have.has(v)) ticks.push({ v, t: (Math.log10(v) - l0) / (l1 - l0), p });
        });
      }
      ticks.forEach((tk) => {
        if (!(tk.t > 0.001 && tk.t < 0.999)) return;
        out.push(`<span data-p="${tk.p}" data-t="${tk.t.toFixed(4)}" style="left:${(tk.t * 100).toFixed(2)}%">${U.fmt(tk.v, yr)}</span>`);
      });
      return out.join("");
    }
    /** hide the ticks that would touch the ends or each other (ends first, then by priority) */
    function fitTicks(box) {
      const W = box.clientWidth;
      if (!W) return;
      const spans = Array.from(box.children);
      spans.forEach((s) => { s.hidden = false; });
      const at = spans.map((s) => {
        const w = s.offsetWidth, x = s.classList.contains("lo") ? 0 : s.classList.contains("hi") ? W - w : +s.dataset.t * W - w / 2;
        return [x, x + w];
      });
      const kept = [];
      spans.map((s, i) => i).sort((a, b) => spans[a].dataset.p - spans[b].dataset.p).forEach((i) => {
        const [a, b] = at[i], free = a >= 0 && b <= W && kept.every(([c, d]) => b + 10 <= c || a >= d + 10);
        if (free || spans[i].dataset.p === "0") kept.push(at[i]); else spans[i].hidden = true;
      });
    }
    /** the title shares its line with ◀ ▶ ×: a long one shrinks a little (down to 13 px) instead of taking a second line */
    function fitTitle() {
      const h3 = $("legend").querySelector(".legend-head h3");
      if (!h3) return;
      h3.style.fontSize = "";
      if (!h3.clientWidth) return;
      const cs = getComputedStyle(h3), twoLines = parseFloat(cs.lineHeight) * 1.5;
      for (let fs = parseFloat(cs.fontSize); h3.offsetHeight > twoLines && fs > 13; ) { fs -= 0.5; h3.style.fontSize = fs + "px"; }
    }
    // refit when the legend gets its width (it may be rendered hidden) and when the web fonts arrive
    const tickRO = window.ResizeObserver ? new ResizeObserver((es) => { fitTitle(); es.forEach((e) => fitTicks(e.target)); }) : null;
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", () => {
      fitTitle();
      const box = $("legend").querySelector(".legend-ticks");
      if (box) fitTicks(box);
    });
    // «INE, Atlas de … Hogares 2024 · Wikidata (superficie)» → «INE 2024 · Wikidata»: organism and year, for the folded mobile legend
    function shortSource(src, desc) {
      const YEAR = /\b(?:1[89]|20)\d\d(?:\s*[-–]\s*(?:1[89]|20)\d\d)?\b/g;
      const parts = String(src || "").replace(/©\s*/g, "").split(/\s+[·+]\s+/).map((part) => {
        const words = part.split(/[,(]/)[0].trim().split(/\s+/), org = [];
        for (const w of words) { if (!/^[A-ZÁÉÍÓÚÑ]/.test(w)) break; org.push(w); }
        let s = org.join(" ") || words[0] || "";
        const years = part.match(YEAR);
        if (years) {
          const y = years[years.length - 1], before = part.slice(0, part.lastIndexOf(y)).trim().split(/\s+/).pop();
          // «NASA POWER … normales AEMET 1991-2020»: the year belongs to the second organism
          if (!part.includes(",") && /^[A-ZÁÉÍÓÚÑ]{3,}$/.test(before) && !org.includes(before)) s += " · " + before;
          s += " " + y;
        }
        return s.trim();
      });
      const s = Array.from(new Set(parts.filter(Boolean))).join(" · ");
      // a source with no year («INE, Encuesta de Población Activa»): the one year (or span) the description's first sentence
      // gives for the data («media anual 2025», «(2024)»); not a «desde 1980», nor a year from the joke that follows
      const dy = String(src || "").match(YEAR) ? null : String(desc || "").split(/\.\s/)[0].replace(/\bdesde\s+\d{4}/g, "").match(YEAR);
      return dy && dy.length === 1 ? s + " " + dy[0] : s;
    }
    const hintText = () => (window.matchMedia("(hover: none)").matches ? "Toca" : "Pasa") + " o arrastra por la escala para quedarte con un tramo";
    /** ◀ ▶ in the legend: the same walk as L / Shift+L (every lens in list order, Terreno included) */
    function stepLens(step) {
      const keys = Array.from(document.querySelectorAll("#lensList .lens-item"), (b) => b.dataset.k);
      if (!keys.length) return;
      const i = keys.indexOf(S.lens && S.lens.key);
      A.setLens(keys[(i + step + keys.length) % keys.length]);
    }
    const baseLens = () => S.lenses.find((x) => x.group === "base") || S.lenses[0];

    function renderLegend() {
      clearRange();
      const l = S.lens, sc = A.scaleFor(l);
      let body = "";
      if (!sc) {
        const cov = enums.cover || [];
        body = `<div class="legend-cats">${cov.map((c, i) => `<span><i style="background:${U.COVER_COLORS[i] || "#888"}"></i><em>${U.esc(c)}</em></span>`).join("")}</div>` +
          `<div class="legend-key"><span>▲ montaña</span><span>⌒ colinas</span><span><b style="color:#5aa3d6">━</b> ríos</span><span>┅ provincias</span><span>━ CCAA</span></div>`;
      } else if (sc.type === "cat") {
        body = `<div class="legend-cats">${sc.cats.map((c) => `<span><i style="background:${c.color}"></i><em>${U.esc(c.label)}</em></span>`).join("")}</div>`;
      } else {
        const stops = sc.stops, h = binsFor(l, sc), B = h.bins.length;
        // bin b is centred on t = b/(B-1), so the end bins are half as wide: the bars line up with the ramp below
        const bars = h.bins.map((b, k) => `<i data-b="${k}" style="flex-grow:${k === 0 || k === B - 1 ? 1 : 2};--h:${b.length ? Math.max(4, (b.length / h.max) * 100).toFixed(1) : 0}%;background:${sc.binColors[k]}"></i>`).join("");
        // the brother-in-law's caveat only on the joke lenses: unemployment or wildfires are plainly worse
        const better = l.better === "up" ? "▲ más es mejor" : l.better === "down" ? (l.group === "meme" ? "▼ más es peor (según tu cuñado)" : "▼ más es peor") : "";
        // the unit line: not again when both ends already carry the whole unit («m», «%», «hab/km²»)
        const unitLine = [tickUnit(l.unit) === (l.unit || "") ? "" : l.unit, sc.type === "log" ? "escala logarítmica" : sc.type === "div" ? "divergente" : ""].filter(Boolean).join(" · ");
        body = `<div class="legend-scale" title="Pasa el ratón o arrastra para filtrar el mapa por rango">` +
          `<div class="legend-hist" aria-hidden="true">${bars}</div>` +
          `<div class="legend-bar" style="background:${U.gradientCSS(stops)}"></div>` +
          `<div class="legend-ticks" style="position:relative;height:16px">${ticksHTML(l, sc, h)}</div></div>` +
          `<div class="unit"${unitLine ? "" : " hidden"}>${U.esc(unitLine)}</div>` +
          `<div class="legend-hint">${hintText()}</div>` +
          (better ? `<div class="legend-better">${better}</div>` : "");
      }
      const hasNull = sc && sc.nValid < cols.x.length, off = l !== baseLens() && !!l.field;
      $("legend").innerHTML = `<button class="legend-toggle" type="button" aria-label="Detalles">ⓘ</button>` +
        `<div class="legend-head${off ? " with-off" : ""}"><h3>${U.esc(l.label)}</h3><span class="legend-nav">` +
        `<button type="button" class="legend-step" data-step="-1" title="Lente anterior (Mayús+L)" aria-label="Lente anterior">◀</button>` +
        `<button type="button" class="legend-step" data-step="1" title="Lente siguiente (L)" aria-label="Lente siguiente">▶</button>` +
        (off ? `<button type="button" class="legend-off" title="Quitar la lente y volver a ${U.esc(baseLens().label)}" aria-label="Volver a ${U.esc(baseLens().label)}">×</button>` : "") +
        `</span></div>` +
        (l.desc ? `<div class="desc">${U.esc(l.desc)}</div>` : "") + body +
        (sc && sc.zeroColor ? `<div class="null-key"><i style="background:${sc.zeroColor}"></i> cero</div>` : "") +
        (hasNull ? `<div class="null-key"><i></i> sin dato</div>` : "") +
        (l.source ? `<div class="src" title="${U.esc(l.source)}">${U.esc(l.source)}</div><div class="legend-src-short">${U.esc(shortSource(l.source, l.desc))}</div>` : "");
      fitTitle();
      A.fitLensPanel();
      const tg = $("legend").querySelector(".legend-toggle");
      tg.addEventListener("click", () => $("legend").classList.toggle("expanded"));
      $("legend").querySelectorAll(".legend-step, .legend-off").forEach((b) => b.addEventListener("click", () => {
        const step = +b.dataset.step || 0, refocus = document.activeElement === b;
        if (step) stepLens(step); else A.setLens(baseLens().key);
        // the legend was redrawn: keep the keyboard on the same arrow
        const again = refocus && step && $("legend").querySelector(`.legend-step[data-step="${step}"]`);
        if (again) again.focus();
      }));
      const ticks = $("legend").querySelector(".legend-ticks");
      if (tickRO) tickRO.disconnect();
      if (ticks) { if (tickRO) tickRO.observe(ticks); else fitTicks(ticks); }
      const scale = $("legend").querySelector(".legend-scale");
      if (scale) wireRange(scale, l, sc);
    }

    // ---------------------------------------------------------------- range filter
    let range = null; // {b0, b1, el, hintHTML} while the map is filtered by the legend
    function wireRange(el, l, sc) {
      const h = binsFor(l, sc), B = h.bins.length;
      const binAt = (x) => {
        const r = el.getBoundingClientRect();
        return Math.max(0, Math.min(B - 1, Math.round(((x - r.left) / r.width) * (B - 1))));
      };
      let start = -1, sticky = false; // start: bin where the drag began; sticky: set by a drag or a tap, survives hover
      el.addEventListener("pointerdown", (e) => {
        if (e.button > 0) return;
        e.preventDefault();
        start = binAt(e.clientX); sticky = true;
        try { el.setPointerCapture(e.pointerId); } catch (_) { /* old browsers: the drag still works inside the bar */ }
        setRange(el, l, sc, start, start);
      });
      el.addEventListener("pointermove", (e) => {
        if (start >= 0) setRange(el, l, sc, start, binAt(e.clientX));
        else if (e.pointerType === "mouse" && !sticky) { const b = binAt(e.clientX); setRange(el, l, sc, b, b); }
      });
      const end = (e) => {
        start = -1;
        // a mouse that lets go outside the bar is a mouse-out
        if (e.pointerType === "mouse" && !el.matches(":hover")) { sticky = false; clearRange(); }
      };
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
      el.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && start < 0) { sticky = false; clearRange(); } });
      el._unstick = () => { sticky = false; start = -1; };
    }
    function setRange(el, l, sc, a, b) {
      const b0 = Math.min(a, b), b1 = Math.max(a, b);
      if (range && range.el === el && range.b0 === b0 && range.b1 === b1) return;
      const h = binsFor(l, sc), B = h.bins.length, list = [];
      for (let k = b0; k <= b1; k++) for (const i of h.bins[k]) list.push(i);
      // the count takes the place of the hint line, at the hint's height (the legend must not jump while you drag)
      const hint = $("legend").querySelector(".legend-hint");
      if (!range || range.el !== el) { range = { el, hintHTML: hint.innerHTML }; hint.style.minHeight = hint.style.maxHeight = hint.offsetHeight + "px"; }
      range.b0 = b0; range.b1 = b1;
      el.querySelectorAll(".legend-hist i").forEach((bar) => { const k = +bar.dataset.b; bar.classList.toggle("off", k < b0 || k > b1); });
      el.classList.add("filtering");
      // the veil dims everything outside the range (map lane; older maps ignore the third argument and only outline it)
      if (list.length) M.setHighlight(list, false, { veil: true }); else M.clearHighlight();
      // readout: the end bins hold everything clipped at p2 / p98, so they are open-ended
      const f = (t) => U.fmt(valAt(sc, t), l.unit === "año" ? "año" : undefined);
      const lo = b0 > 0 ? f((b0 - 0.5) / (B - 1)) : null, hi = b1 < B - 1 ? f((b1 + 0.5) / (B - 1)) : null;
      const u = l.unit && l.unit !== "año" ? " " + l.unit : "";
      const n = U.fmt(list.length) + (list.length === 1 ? " hexágono" : " hexágonos");
      const span = lo && hi ? [`entre ${lo} y ${hi}${u}`, `${lo}–${hi}${u}`] : lo ? [`por encima de ${lo}${u}`, `≥ ${lo}${u}`] : hi ? [`por debajo de ${hi}${u}`, `≤ ${hi}${u}`] : ["con dato", "con dato"];
      hint.classList.add("readout");
      hint.title = hint.textContent = `${n} ${span[0]}`;
      // too long for the hint's lines: the compact form
      if (hint.scrollHeight > hint.clientHeight + 1) hint.textContent = `${U.fmt(list.length)} hex · ${span[1]}`;
    }
    function clearRange() {
      if (!range) return;
      const { el, hintHTML } = range;
      range = null;
      if (el._unstick) el._unstick();
      el.classList.remove("filtering");
      el.querySelectorAll(".legend-hist i.off").forEach((bar) => bar.classList.remove("off"));
      const hint = $("legend").querySelector(".legend-hint");
      if (hint) { hint.classList.remove("readout"); hint.removeAttribute("title"); hint.style.minHeight = hint.style.maxHeight = ""; hint.innerHTML = hintHTML; }
      // give a pinned hex its outline back; any other highlight is gone, as with the explorer's hover
      const code = S.pinned >= 0 && cols.muni ? cols.muni[S.pinned] : null;
      const pinned = S.pinned >= 0 ? (code != null && M.data().muniHexes.get(code)) || [S.pinned] : null;
      if (pinned) M.setHighlight(pinned, false); else M.clearHighlight();
    }
    // Esc (before the global Escape layers) and a tap / click anywhere else clear the filter
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && range) { e.stopImmediatePropagation(); clearRange(); }
    }, true);
    document.addEventListener("pointerdown", (e) => {
      if (range && !range.el.contains(e.target)) clearRange();
    }, true);

    return { renderLegend };
  };
})(window.T);
