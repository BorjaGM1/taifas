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
        const better = l.better === "up" ? "▲ más es mejor" : l.better === "down" ? "▼ más es peor (según tu cuñado)" : "";
        body = `<div class="legend-scale" title="Pasa el ratón o arrastra para filtrar el mapa por rango">` +
          `<div class="legend-hist" aria-hidden="true">${bars}${h.clipLo ? '<span class="clip lo">≤p2</span>' : ""}${h.clipHi ? '<span class="clip hi">≥p98</span>' : ""}</div>` +
          `<div class="legend-bar" style="background:${U.gradientCSS(stops)}"></div>` +
          `<div class="legend-ticks" style="position:relative;height:16px">${sc.ticks.map((t) => `<span style="position:absolute;left:${(t.t * 100).toFixed(1)}%;transform:translateX(${t.t < 0.08 ? "0" : t.t > 0.92 ? "-100%" : "-50%"})">${U.fmtShort(t.v)}</span>`).join("")}</div></div>` +
          `<div class="unit">${U.esc(l.unit || "")}${sc.type === "log" ? " · escala logarítmica" : sc.type === "div" ? " · divergente" : ""}</div>` +
          (better ? `<div class="legend-better">${better}</div>` : "");
      }
      const hasNull = sc && sc.nValid < cols.x.length;
      $("legend").innerHTML = `<button class="legend-toggle" type="button" aria-label="Detalles">ⓘ</button><h3>${U.esc(l.label)}</h3>` +
        (l.desc ? `<div class="desc">${U.esc(l.desc)}</div>` : "") + body +
        (sc && sc.zeroColor ? `<div class="null-key"><i style="background:${sc.zeroColor}"></i> cero</div>` : "") +
        (hasNull ? `<div class="null-key"><i></i> sin dato</div>` : "") +
        (l.source ? `<div class="src">${U.esc(l.source)}</div>` : "");
      A.fitLensPanel();
      const tg = $("legend").querySelector(".legend-toggle");
      tg.addEventListener("click", () => $("legend").classList.toggle("expanded"));
      const scale = $("legend").querySelector(".legend-scale");
      if (scale) wireRange(scale, l, sc);
    }

    // ---------------------------------------------------------------- range filter
    let range = null; // {b0, b1, el, unitHTML} while the map is filtered by the legend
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
      const unit = $("legend").querySelector(".unit");
      if (!range || range.el !== el) { range = { el, unitHTML: unit.innerHTML }; unit.style.minHeight = unit.offsetHeight + "px"; }
      range.b0 = b0; range.b1 = b1;
      el.querySelectorAll(".legend-hist i").forEach((bar) => { const k = +bar.dataset.b; bar.classList.toggle("off", k < b0 || k > b1); });
      el.classList.add("filtering");
      if (list.length) M.setHighlight(list, false); else M.clearHighlight();
      // readout: the end bins hold everything clipped at p2 / p98, so they are open-ended
      const f = (t) => U.fmt(valAt(sc, t), l.unit === "año" ? "año" : undefined);
      const lo = b0 > 0 ? f((b0 - 0.5) / (B - 1)) : null, hi = b1 < B - 1 ? f((b1 + 0.5) / (B - 1)) : null;
      const u = l.unit && l.unit !== "año" ? " " + l.unit : "";
      const n = U.fmt(list.length) + (list.length === 1 ? " hexágono" : " hexágonos");
      const span = lo && hi ? [`entre ${lo} y ${hi}${u}`, `${lo}–${hi}${u}`] : lo ? [`por encima de ${lo}${u}`, `≥ ${lo}${u}`] : hi ? [`por debajo de ${hi}${u}`, `≤ ${hi}${u}`] : ["con dato", "con dato"];
      unit.classList.add("readout");
      unit.title = unit.textContent = `${n} ${span[0]}`;
      // too long for one line: the compact form (the legend must not grow while you drag over it)
      if (unit.scrollWidth > unit.clientWidth) unit.textContent = `${U.fmt(list.length)} hex · ${span[1]}`;
    }
    function clearRange() {
      if (!range) return;
      const { el, unitHTML } = range;
      range = null;
      if (el._unstick) el._unstick();
      el.classList.remove("filtering");
      el.querySelectorAll(".legend-hist i.off").forEach((bar) => bar.classList.remove("off"));
      const unit = $("legend").querySelector(".unit");
      if (unit) { unit.classList.remove("readout"); unit.removeAttribute("title"); unit.style.minHeight = ""; unit.innerHTML = unitHTML; }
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
