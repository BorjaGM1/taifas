/* TAIFAS — Explorer: virtualized table + scatter plot, linked to the map. */
"use strict";
(function (T) {
  const U = T.U;
  const E = (T.explorer = {});
  let ROW_H = 26; // follows the CSS --ex-row-h (taller rows on mobile)
  let D = {}; // {munis: {fields, cols}, provs: {...}}
  let hooks = {};
  // omit: codes left out of the table, the plot and ρ (E.show: the Cuñado's 50 provinces); any change of axis or dataset ends it
  const st = { ds: "munis", x: null, y: null, logX: false, logY: false, sortKey: null, sortDir: -1, q: "", hot: -1, omit: null };
  let rows = []; // filtered + sorted row indices
  let inFilter = null; // Uint8Array for current filter
  let el = {};
  let plot = null; // {pts: Float32Array sx,sy per row, grid}
  let provNames = {};
  let opened = false;
  let tapArmed = -1, lastPointer = "mouse"; // touch: the first tap on a point shows it, a second tap picks it
  const readRowH = () => { ROW_H = parseFloat(getComputedStyle(el.root).getPropertyValue("--ex-row-h")) || 26; };

  E.init = function (data, h) {
    D = data;
    hooks = h || {};
    el = {
      root: document.getElementById("explorer"), x: document.getElementById("exX"), y: document.getElementById("exY"),
      logX: document.getElementById("exLogX"), logY: document.getElementById("exLogY"), search: document.getElementById("exSearch"),
      thead: document.getElementById("exThead"), scroll: document.getElementById("exScroll"), spacer: document.getElementById("exSpacer"),
      rows: document.getElementById("exRows"), count: document.getElementById("exCount"), corr: document.getElementById("exCorr"),
      canvas: document.getElementById("exCanvas"), tip: document.getElementById("exTip"), plot: document.getElementById("exPlot"),
      dsBtns: document.querySelectorAll("#exDataset button"),
    };
    if (D.provs && D.provs.cols) D.provs.cols.code.forEach((c, i) => (provNames[c] = D.provs.cols.name[i]));
    Object.assign(provNames, hooks.provNames || {});
    const saved = U.lsGet("explorer", null);
    if (saved) Object.assign(st, saved, { q: "", hot: -1 });
    if (!D[st.ds]) st.ds = D.munis ? "munis" : "provs";
    const tbl = document.getElementById("exTable");
    if (tbl) { tbl.setAttribute("role", "table"); tbl.setAttribute("aria-label", "Tabla del explorador"); }
    const seg = document.getElementById("exDataset");
    if (seg) { seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Conjunto de datos"); }
    el.dsBtns.forEach((b) => {
      if (!D[b.dataset.ds]) b.disabled = true;
      b.addEventListener("click", () => { if (D[b.dataset.ds]) { st.ds = b.dataset.ds; st.sortKey = null; st.omit = null; setupDataset(); } });
    });
    const axisChanged = () => {
      // a sort on a column that is no longer shown would be invisible
      if (st.sortKey && !["name", "prov", st.x, st.y].includes(st.sortKey)) st.sortKey = null;
      syncLogBoxes();
      if (st.omit) { st.omit = null; applyFilter(); return; }
      el.scroll.scrollTop = 0;
      refresh();
    };
    el.x.addEventListener("change", () => { st.x = el.x.value; st.logX = skewed(st.x); axisChanged(); });
    el.y.addEventListener("change", () => { st.y = el.y.value; st.logY = skewed(st.y); axisChanged(); });
    el.logX.addEventListener("change", () => { st.logX = el.logX.checked; save(); drawPlot(); });
    el.logY.addEventListener("change", () => { st.logY = el.logY.checked; save(); drawPlot(); });
    let qt = 0;
    el.search.addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => { st.q = el.search.value; applyFilter(); }, 90); });
    el.scroll.addEventListener("scroll", renderRows, { passive: true });
    el.rows.addEventListener("mouseover", (e) => { const r = e.target.closest(".ex-row"); if (r) setHot(+r.dataset.i, "table"); });
    el.rows.addEventListener("mouseleave", () => setHot(-1, "table"));
    el.rows.addEventListener("click", (e) => { const r = e.target.closest(".ex-row"); if (r) pick(+r.dataset.i); });
    el.rows.addEventListener("keydown", (e) => {
      const r = e.target.closest(".ex-row");
      if (!r) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(+r.dataset.i); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const n = e.key === "ArrowDown" ? r.nextElementSibling : r.previousElementSibling;
        if (n) { e.preventDefault(); n.focus(); setHot(+n.dataset.i, "table"); }
      }
    });
    el.rows.addEventListener("focusin", (e) => { const r = e.target.closest(".ex-row"); if (r) setHot(+r.dataset.i, "table"); });
    el.canvas.addEventListener("pointerdown", (e) => { lastPointer = e.pointerType || "mouse"; });
    el.canvas.addEventListener("pointermove", onPlotMove);
    el.canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "touch") return; el.tip.hidden = true; setHot(-1, "plot"); });
    el.canvas.addEventListener("click", (e) => {
      const i = nearest(e);
      if (i < 0) { tapArmed = -1; if (lastPointer === "touch") { el.tip.hidden = true; setHot(-1, "plot"); } return; }
      if (lastPointer === "touch" && tapArmed !== i) { tapArmed = i; onPlotMove(e); return; }
      tapArmed = -1;
      pick(i);
    });
    window.addEventListener("resize", () => { if (opened) { readRowH(); drawPlot(); renderRows(); } });
    setupDataset();
  };

  E.open = function () { opened = true; el.root.hidden = false; readRowH(); renderHead(); requestAnimationFrame(() => { drawPlot(); renderRows(); }); };
  E.close = function () { opened = false; el.root.hidden = true; el.tip.hidden = true; tapArmed = -1; setHot(-1); if (st.omit) { st.omit = null; applyFilter(); } };
  E.isOpen = () => opened;
  /** open the explorer on a dataset and two axes, the table sorted by y (the advisors: «Demuéstramelo», «Ver las 52»).
   * o = {ds, x, y, omit}: omit lists codes left out of the table, the plot and ρ (Ceuta and Melilla for the Cuñado's 50) */
  E.show = function (o) {
    o = o || {};
    if (!el.root) return false;
    if (o.ds && D[o.ds]) st.ds = o.ds;
    const f = numericFields();
    if (o.x && f.includes(o.x)) st.x = o.x;
    if (o.y && f.includes(o.y)) st.y = o.y;
    st.sortKey = null; st.q = ""; el.search.value = "";
    st.omit = Array.isArray(o.omit) && o.omit.length && ds().cols.code ? new Set(o.omit.map(String)) : null;
    setupDataset();
    if (!opened) {
      // the same door as the top bar's button (ui/explorer-link.js makes room for it), as a link's e=1 does
      const b = document.getElementById("btnExplorer");
      if (b && !b.hidden) b.click(); else E.open();
    }
    return true;
  };
  /** «sin Ceuta ni Melilla»: the names of the omitted rows */
  function omitWords() {
    if (!st.omit) return "";
    const d = ds(), names = [];
    (d.cols.code || []).forEach((c, i) => { if (st.omit.has(String(c))) names.push(d.cols.name[i]); });
    return names.length ? "sin " + (names.length > 1 ? names.slice(0, -1).join(", ") + " ni " + names[names.length - 1] : names[0]) : "";
  }

  function save() { U.lsSet("explorer", { ds: st.ds, x: st.x, y: st.y, logX: st.logX, logY: st.logY }); }
  function ds() { return D[st.ds]; }
  function numericFields() {
    const d = ds();
    return Object.keys(d.fields || {}).filter((k) => Array.isArray(d.cols[k]) && d.cols[k].some((v) => typeof v === "number"));
  }

  /** heavy right tail and strictly positive -> log axis by default */
  function skewed(k) {
    const v = (ds().cols[k] || []).filter((x) => typeof x === "number" && isFinite(x)).sort((a, b) => a - b);
    if (v.length < 5 || v[0] <= 0) return false;
    const med = U.quantile(v, 0.5), hi = U.quantile(v, 0.99);
    return med > 0 && hi / med > 20;
  }
  // ---------------------------------------------------------------- field display helpers
  /** how a field is shown: fractions as %, and the unit only when it adds something to the label */
  function fieldOf(k) { return (ds().fields || {})[k] || {}; }
  function dispOf(f) { return f.unit === "fracción" ? { k: 100, unit: "%" } : { k: 1, unit: f.unit || "" }; }
  function unitLabel(f) {
    const u = dispOf(f).unit, l = (f.label || "").toLowerCase();
    if (!u || u.toLowerCase() === l || l.includes(u.toLowerCase())) return "";
    // every word of the unit already in the label ("Empresas por 1000 hab" / "empresas/1000 hab")
    if (u.toLowerCase().split(/[\s/]+/).filter(Boolean).every((w) => l.includes(w))) return "";
    return u;
  }
  function fmtVal(v, f, withUnit) {
    if (typeof v !== "number") return U.fmt(v);
    const dp = dispOf(f);
    return U.fmt(v * dp.k, withUnit || dp.unit === "año" ? dp.unit : "");
  }
  function fmtTick(v, f, step) { const dp = dispOf(f); return U.fmtShort(v * dp.k, dp.unit, step ? step * dp.k : undefined); }
  const THEMES = [
    ["Población y sociedad", null],
    ["Renta, empleo y economía", /^(income|gini|p80|unemp|gdp|gva|emp|biz|rd_)/],
    ["Turismo", /^(hotel|apt|tourist|guiri)/],
    ["Bares, templos y otros (OSM)", null, /OSM|Wikidata/],
    ["Clima y territorio", /^(elev|tmax|tmin|precip|hotDays|frost|fire|quake|area)/],
  ];
  function themeOf(k, f) {
    for (let t = 1; t < THEMES.length; t++) {
      const [, re, src] = THEMES[t];
      if ((re && re.test(k)) || (src && src.test(f.source || ""))) return t;
    }
    return 0;
  }
  function syncLogBoxes() {
    // a log axis makes no sense for signed variables: disable it there (zeros are allowed and reported as hidden)
    [["x", el.logX, "logX"], ["y", el.logY, "logY"]].forEach(([ax, box, key]) => {
      const col = ds().cols[st[ax]] || [];
      let neg = false;
      for (const v of col) if (typeof v === "number" && v < 0) { neg = true; break; }
      if (neg) st[key] = false;
      box.disabled = neg;
      box.checked = st[key];
      const lab = box.closest("label");
      if (lab) lab.title = neg ? "Hay valores negativos: la escala logarítmica no aplica" : "Escala logarítmica (oculta los valores ≤ 0)";
    });
  }
  function setupDataset() {
    el.dsBtns.forEach((b) => { b.classList.toggle("on", b.dataset.ds === st.ds); b.setAttribute("aria-pressed", String(b.dataset.ds === st.ds)); });
    const f = numericFields();
    const d = ds();
    const opt = (k) => { const u = unitLabel(d.fields[k]); const lab = (d.fields[k].label || k).replace(u === "%" ? / \(cuota\)$/ : /$^/, ""); return `<option value="${U.esc(k)}">${U.esc(lab)}${u ? " (" + U.esc(u) + ")" : ""}</option>`; };
    const groups = THEMES.map(() => []);
    f.forEach((k) => groups[themeOf(k, d.fields[k])].push(k));
    const html = groups.map((g, t) => (g.length ? `<optgroup label="${U.esc(THEMES[t][0])}">${g.map(opt).join("")}</optgroup>` : "")).join("");
    el.x.innerHTML = html;
    el.y.innerHTML = html;
    if (!f.includes(st.x)) st.x = f.includes("pop") ? "pop" : f[0];
    if (!f.includes(st.y) || st.y === st.x) st.y = f.find((k) => k !== st.x && /income|renta/i.test(k)) || f.find((k) => k !== st.x) || f[0];
    el.x.value = st.x; el.y.value = st.y;
    if (!st._userLog) { st.logX = skewed(st.x); st.logY = skewed(st.y); }
    syncLogBoxes();
    st.hot = -1;
    applyFilter();
  }
  function refresh() { save(); sortRows(); renderHead(); renderRows(); drawPlot(); /* drawPlot also writes the caption */ }

  function applyFilter() {
    const d = ds();
    const names = d.cols.name || [];
    const nrows = names.length;
    const q = U.norm(st.q), om = st.omit && d.cols.code ? st.omit : null;
    inFilter = new Uint8Array(nrows);
    rows = [];
    for (let i = 0; i < nrows; i++) {
      if (om && om.has(String(d.cols.code[i]))) continue;
      if (!q || U.norm(names[i]).includes(q) || (d.cols.code && String(d.cols.code[i]).startsWith(q))) { inFilter[i] = 1; rows.push(i); }
    }
    if (!st.q && !om) inFilter = null;
    el.scroll.scrollTop = 0;
    refresh();
  }

  function sortRows() {
    const d = ds();
    const k = st.sortKey;
    if (!k) { rows.sort((a, b) => numOr(d.cols[st.y], b) - numOr(d.cols[st.y], a)); st.sortKeyShown = st.y; st.sortDirShown = -1; return; }
    const dir = st.sortDir;
    if (k === "name" || k === "prov") {
      const col = k === "name" ? d.cols.name : provCol();
      const coll = new Intl.Collator("es", { sensitivity: "base" });
      rows.sort((a, b) => dir * coll.compare(String(col[a] || ""), String(col[b] || "")));
    } else {
      const col = d.cols[k];
      rows.sort((a, b) => {
        const va = col[a], vb = col[b];
        const na = typeof va !== "number", nb2 = typeof vb !== "number";
        if (na || nb2) return na === nb2 ? 0 : na ? 1 : -1;
        return dir * (va - vb);
      });
    }
    st.sortKeyShown = k; st.sortDirShown = dir;
  }
  function numOr(col, i) { const v = col ? col[i] : null; return typeof v === "number" ? v : -Infinity; }
  function provCol() {
    const d = ds();
    if (st.ds === "provs") return d.cols.code;
    return (d.cols.prov || []).map((p) => provNames[p] || p);
  }

  function renderHead() {
    const d = ds();
    const fx = d.fields[st.x] || {}, fy = d.fields[st.y] || {};
    const short = (f, k) => { const u = unitLabel(f); return (f.label || k) + (u && u.length <= 8 ? ` (${u})` : ""); };
    const cols = [["name", "Nombre", ""], ["prov", st.ds === "provs" ? "Código" : "Provincia", ""], [st.x, short(fx, st.x), "num"], [st.y, short(fy, st.y), "num"]];
    el.thead.setAttribute("role", "row");
    el.thead.innerHTML = cols.map(([k, l, c]) => {
      const on = (st.sortKeyShown || st.sortKey) === k, up = (st.sortDirShown || st.sortDir) > 0;
      const arrow = on ? (up ? " ▲" : " ▼") : "";
      return `<div class="${c}" role="columnheader" aria-sort="${on ? (up ? "ascending" : "descending") : "none"}" title="${U.esc(l)}"><button type="button" class="ex-sort" data-k="${U.esc(k)}">${U.esc(l)}${arrow}</button></div>`;
    }).join("");
    el.thead.querySelectorAll(".ex-sort").forEach((h) => h.addEventListener("click", () => {
      const k = h.dataset.k;
      if (st.sortKey === k) st.sortDir = -st.sortDir; else { st.sortKey = k; st.sortDir = k === "name" || k === "prov" ? 1 : -1; }
      el.scroll.scrollTop = 0;
      sortRows(); renderHead(); renderRows();
      const again = el.thead.querySelector(`.ex-sort[data-k="${CSS.escape(k)}"]`);
      if (again) again.focus();
    }));
    const touch = window.matchMedia && window.matchMedia("(hover: none)").matches;
    el.count.textContent = `${U.fmt(rows.length)} filas` + (st.q ? ` (filtrado: «${st.q}»)` : "") + (st.omit ? ` (${omitWords()})` : "") + (touch ? " · toca para volar" : " · pasa el ratón para ver en el mapa, clic para volar");
  }

  let provCache = null, provCacheDs = null;
  function renderRows() {
    if (!opened) return;
    const d = ds();
    if (provCacheDs !== st.ds) { provCache = provCol(); provCacheDs = st.ds; }
    el.spacer.style.height = rows.length * ROW_H + "px";
    const top = el.scroll.scrollTop, h = el.scroll.clientHeight || 300;
    const a = Math.max(0, Math.floor(top / ROW_H) - 6), b = Math.min(rows.length, Math.ceil((top + h) / ROW_H) + 6);
    el.rows.style.transform = `translateY(${a * ROW_H}px)`;
    const fx = d.fields[st.x] || {}, fy = d.fields[st.y] || {};
    const cx = d.cols[st.x] || [], cy = d.cols[st.y] || [];
    if (!rows.length) {
      el.rows.innerHTML = `<div class="ex-empty">${st.ds === "provs" ? "Ninguna provincia coincide" : "Ningún municipio coincide"} con «${U.esc(st.q)}»</div>`;
      return;
    }
    // rows are re-created on scroll: keep the keyboard focus on the same row
    const ae = document.activeElement;
    const focusI = ae && ae.classList && ae.classList.contains("ex-row") && el.rows.contains(ae) ? ae.dataset.i : null;
    let html = "";
    for (let k = a; k < b; k++) {
      const i = rows[k];
      const vx = cx[i], vy = cy[i];
      html += `<div class="ex-row${i === st.hot ? " hot" : ""}" data-i="${i}" tabindex="0" role="row"><div role="cell">${U.esc(d.cols.name[i])}</div><div class="pv" role="cell">${U.esc(provCache[i] || "")}</div>` +
        `<div class="num${vx == null ? " na" : ""}" role="cell">${fmtVal(vx, fx)}</div><div class="num${vy == null ? " na" : ""}" role="cell">${fmtVal(vy, fy)}</div></div>`;
    }
    el.rows.innerHTML = html;
    if (focusI != null) { const r = el.rows.querySelector(`.ex-row[data-i="${focusI}"]`); if (r) r.focus({ preventScroll: true }); }
  }

  let plotInfo = { hidden: 0, outside: 0 };
  function corr() {
    const d = ds();
    // same points as the plot: a log axis leaves out values <= 0
    const xs = d.cols[st.x] || [], ys = d.cols[st.y] || [];
    const keep = (v, log) => typeof v === "number" && isFinite(v) && (!log || v > 0);
    const X = [], Y = [], om = st.omit && d.cols.code ? st.omit : null;
    for (let i = 0; i < xs.length; i++) if (keep(xs[i], st.logX) && keep(ys[i], st.logY) && !(om && om.has(String(d.cols.code[i])))) { X.push(xs[i]); Y.push(ys[i]); }
    const r = U.spearman(X, Y);
    const fx = d.fields[st.x] || {}, fy = d.fields[st.y] || {};
    const notes = [];
    if (plotInfo.hidden) notes.push(`${U.fmt(plotInfo.hidden)} ocultos (≤ 0) en escala log`);
    if (plotInfo.outside) notes.push(`${U.fmt(plotInfo.outside)} fuera de escala (▸ en el borde)`);
    if (st.omit) notes.push(U.esc(omitWords()));
    const note = notes.length ? ` <span class="ex-note">· ${notes.join(" · ")}</span>` : "";
    if (r.rho === null) { el.corr.innerHTML = "Sin datos suficientes para correlacionar." + note; return; }
    const a = Math.abs(r.rho);
    const strength = a > 0.7 ? "fuerte" : a > 0.4 ? "moderada" : a > 0.2 ? "débil" : "prácticamente nula";
    const sign = r.rho > 0 ? "positiva" : "negativa";
    const quips = a > 0.7
      ? ["Correlación no implica causalidad, cuñado.", "Ya, ya, pero correlación no implica causalidad, cuñado.", "Antes de ponerlo en el grupo de la familia: correlación no implica causalidad."]
      : a > 0.4 ? ["Algo hay. Pero correlación no implica causalidad, cuñado.", "Interesante… y aun así, correlación no implica causalidad."]
      : a > 0.2 ? ["Algo asoma, pero flojito. Y correlación no implica causalidad, cuñado.", "Una relación débil: ni para un titular. Correlación no implica causalidad."]
      : ["Aquí no hay nada que ver. Ni causalidad ni casi correlación, cuñado.", "Ni fu ni fa. Y recuerda: correlación no implica causalidad."];
    const q = quips[(Math.abs(Math.round(r.rho * 1000)) + st.x.length) % quips.length];
    el.corr.innerHTML = `Spearman ρ(${U.esc(fx.label || st.x)}, ${U.esc(fy.label || st.y)}) = <b>${r.rho.toFixed(2).replace(".", ",")}</b> · ${strength}${a > 0.2 ? " " + sign : ""} · n = ${U.fmt(r.n)}${note} · <em>${q}</em>`;
  }

  // ---------------------------------------------------------------- scatter
  function domain(vals, log) {
    const v = [];
    for (const x of vals) if (typeof x === "number" && isFinite(x) && (!log || x > 0)) v.push(log ? Math.log10(x) : x);
    v.sort((a, b) => a - b);
    if (!v.length) return [0, 1];
    let lo = U.quantile(v, 0.002), hi = U.quantile(v, 0.998);
    if (!(hi > lo)) { lo = v[0] - 0.5; hi = v[v.length - 1] + 0.5; }
    const pad = (hi - lo) * 0.04;
    return [lo - pad, hi + pad];
  }
  function drawPlot() {
    if (!opened) return;
    const cv = el.canvas, r = el.plot.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const Wp = Math.max(50, r.width), Hp = Math.max(50, r.height);
    cv.width = Math.round(Wp * dpr); cv.height = Math.round(Hp * dpr);
    const g = cv.getContext("2d", { willReadFrequently: true });
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, Wp, Hp);
    const d = ds();
    const xs = d.cols[st.x] || [], ys = d.cols[st.y] || [];
    const m = { l: 58, r: 14, t: 14, b: 36 };
    const dx = domain(xs, st.logX), dy = domain(ys, st.logY);
    const pw = Wp - m.l - m.r, ph = Hp - m.t - m.b;
    const tx = (v) => m.l + ((st.logX ? Math.log10(v) : v) - dx[0]) / (dx[1] - dx[0]) * pw;
    const ty = (v) => m.t + ph - ((st.logY ? Math.log10(v) : v) - dy[0]) / (dy[1] - dy[0]) * ph;
    // grid + ticks
    g.font = '12px "Alegreya Sans", system-ui, sans-serif';
    g.fillStyle = "#a39a86"; g.strokeStyle = "rgba(216,178,106,0.10)"; g.lineWidth = 1;
    const ticks = (dom, log) => (log ? U.logTicks(Math.pow(10, dom[0]), Math.pow(10, dom[1])) : U.niceTicks(dom[0], dom[1], 5));
    const stepOf = (t, log) => (!log && t.length > 1 ? t[1] - t[0] : undefined);
    const fx = d.fields[st.x] || {}, fy = d.fields[st.y] || {};
    g.textAlign = "center"; g.textBaseline = "top";
    const tX = ticks(dx, st.logX), sX = stepOf(tX, st.logX);
    tX.forEach((v) => {
      const x = tx(v); if (!(x >= m.l - 1 && x <= Wp - m.r + 1)) return;
      g.beginPath(); g.moveTo(x, m.t); g.lineTo(x, m.t + ph); g.stroke();
      g.fillText(fmtTick(v, fx, sX), x, m.t + ph + 5);
    });
    g.textAlign = "right"; g.textBaseline = "middle";
    const tY = ticks(dy, st.logY), sY = stepOf(tY, st.logY);
    tY.forEach((v) => {
      const y = ty(v); if (!(y >= m.t - 1 && y <= m.t + ph + 1)) return;
      g.beginPath(); g.moveTo(m.l, y); g.lineTo(m.l + pw, y); g.stroke();
      g.fillText(fmtTick(v, fy, sY), m.l - 6, y);
    });
    g.strokeStyle = "rgba(216,178,106,0.4)";
    g.strokeRect(m.l + 0.5, m.t + 0.5, pw, ph);
    // axis labels (shortened with an ellipsis so they never run past the plot)
    g.fillStyle = "#d8b26a"; g.font = '700 12px "Alegreya Sans SC", system-ui, sans-serif';
    const title = (f, k, log, maxW) => {
      const u = unitLabel(f), suf = `${u ? " (" + u + ")" : ""}${log ? " · log" : ""} →`;
      let lab = f.label || k;
      if (g.measureText(lab + suf).width <= maxW) return lab + suf;
      while (lab.length > 1 && g.measureText(lab + "…" + suf).width > maxW) lab = lab.slice(0, -1);
      return lab.trimEnd() + "…" + suf;
    };
    g.textAlign = "right"; g.textBaseline = "bottom";
    g.fillText(title(fx, st.x, st.logX, Wp - 8), m.l + pw, Hp - 2);
    g.save(); g.translate(12, m.t); g.rotate(-Math.PI / 2); g.textAlign = "right"; g.textBaseline = "top";
    g.fillText(title(fy, st.y, st.logY, ph), 0, 0);
    g.restore();
    // points
    const N = xs.length;
    const P = new Float32Array(N * 2).fill(NaN);
    // with a filter, the matches are what matters: size them for how many there are, and make them pop
    const nShown = inFilter ? rows.length : N;
    const big = nShown > 2000;
    const rad = big ? 1.7 : inFilter ? 3.5 : 3.2;
    g.save();
    g.beginPath(); g.rect(m.l, m.t, pw, ph); g.clip();
    const dim = new Path2D(), main = new Path2D(), out = new Path2D();
    let hidden = 0, outside = 0;
    const TS = 5; // outlier marker: an open triangle on the frame, pointing outwards
    for (let i = 0; i < N; i++) {
      const vx = xs[i], vy = ys[i];
      if (typeof vx !== "number" || typeof vy !== "number") continue;
      if ((st.logX && vx <= 0) || (st.logY && vy <= 0)) { hidden++; continue; }
      let x = tx(vx), y = ty(vy);
      const ox = x < m.l + 1 ? -1 : x > m.l + pw - 1 ? 1 : 0, oy = y < m.t + 1 ? -1 : y > m.t + ph - 1 ? 1 : 0;
      x = Math.max(m.l + 1, Math.min(m.l + pw - 1, x)); y = Math.max(m.t + 1, Math.min(m.t + ph - 1, y));
      const isDim = inFilter && !inFilter[i];
      if ((ox || oy) && !isDim) {
        outside++;
        // tip on the frame, base inside
        if (ox) { const bx = x - ox * TS * 1.6; out.moveTo(x, y); out.lineTo(bx, y - TS); out.lineTo(bx, y + TS); out.closePath(); x = x - ox * TS * 0.8; }
        else { const by = y - oy * TS * 1.6; out.moveTo(x, y); out.lineTo(x - TS, by); out.lineTo(x + TS, by); out.closePath(); y = y - oy * TS * 0.8; }
        P[i * 2] = x; P[i * 2 + 1] = y;
        continue;
      }
      P[i * 2] = x; P[i * 2 + 1] = y;
      const p = isDim ? dim : main;
      p.moveTo(x + rad, y); p.arc(x, y, rad, 0, 6.2832);
    }
    g.fillStyle = "rgba(120,120,120,0.18)"; g.fill(dim);
    g.fillStyle = inFilter ? "rgba(241, 200, 120, 0.95)" : big ? "rgba(241, 200, 120, 0.42)" : "rgba(241, 200, 120, 0.8)"; g.fill(main);
    if (!big) { g.strokeStyle = inFilter ? "rgba(0,0,0,0.75)" : "rgba(0,0,0,0.5)"; g.lineWidth = inFilter ? 1 : 0.8; g.stroke(main); }
    g.strokeStyle = "#ffd56b"; g.lineWidth = 1.3; g.stroke(out);
    g.restore();
    plotInfo = { hidden, outside };
    // spatial grid for hover
    const cell = 12, gw = Math.ceil(Wp / cell) + 1;
    const grid = new Map();
    for (let i = 0; i < N; i++) {
      const x = P[i * 2]; if (x !== x) continue;
      const k = Math.floor(P[i * 2 + 1] / cell) * gw + Math.floor(x / cell);
      let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i);
    }
    plot = { P, grid, cell, gw, g, dpr, base: g.getImageData(0, 0, cv.width, cv.height), N };
    drawHot();
    corr();
  }
  function drawHot() {
    if (!plot) return;
    const g = plot.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.putImageData(plot.base, 0, 0);
    g.setTransform(plot.dpr, 0, 0, plot.dpr, 0, 0);
    const i = st.hot;
    if (i < 0) return;
    const x = plot.P[i * 2], y = plot.P[i * 2 + 1];
    if (x !== x) return;
    g.beginPath(); g.arc(x, y, 7, 0, 6.2832);
    g.strokeStyle = "#000"; g.lineWidth = 4; g.stroke();
    g.strokeStyle = "#ffd56b"; g.lineWidth = 2; g.stroke();
    g.beginPath(); g.arc(x, y, 3, 0, 6.2832); g.fillStyle = "#fff6df"; g.fill();
  }
  function nearest(e) {
    if (!plot) return -1;
    const r = el.canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const { grid, cell, gw, P } = plot;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let best = -1, bd = 14 * 14;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = grid.get((cy + a) * gw + cx + b);
      if (!list) continue;
      for (const i of list) {
        if (inFilter && !inFilter[i]) continue;
        const d2 = (P[i * 2] - x) ** 2 + (P[i * 2 + 1] - y) ** 2;
        if (d2 < bd) { bd = d2; best = i; }
      }
    }
    return best;
  }
  function onPlotMove(e) {
    const i = nearest(e);
    if (i < 0) { el.tip.hidden = true; setHot(-1, "plot"); return; }
    setHot(i, "plot");
    const d = ds();
    const fx = d.fields[st.x] || {}, fy = d.fields[st.y] || {};
    const pv = st.ds === "munis" ? provNames[d.cols.prov[i]] || "" : "";
    el.tip.innerHTML = `<b>${U.esc(d.cols.name[i])}</b>${pv ? " · " + U.esc(pv) : ""}<br>${U.esc(fx.label || st.x)}: ${fmtVal(d.cols[st.x][i], fx, true)}<br>${U.esc(fy.label || st.y)}: ${fmtVal(d.cols[st.y][i], fy, true)}`;
    el.tip.hidden = false;
    const pr = el.plot.getBoundingClientRect();
    const x = plot.P[i * 2], y = plot.P[i * 2 + 1];
    const tw = el.tip.offsetWidth, th = el.tip.offsetHeight;
    // right of the point unless it would leave the plot; above it unless that is off the top
    let left = x + 12;
    if (left + tw > pr.width - 4) left = x - 12 - tw;
    let top = y - th - 10;
    if (top < 4) top = y + 12;
    el.tip.style.left = Math.max(4, left) + "px";
    el.tip.style.top = Math.max(4, Math.min(pr.height - th - 4, top)) + "px";
  }

  function setHot(i, from) {
    if (st.hot === i) return;
    st.hot = i;
    drawHot();
    el.rows.querySelectorAll(".ex-row.hot").forEach((r) => r.classList.remove("hot"));
    if (i >= 0) { const r = el.rows.querySelector(`.ex-row[data-i="${i}"]`); if (r) r.classList.add("hot"); }
    if (hooks.hover && from) hooks.hover(i >= 0 ? rowRef(i) : null);
  }
  function rowRef(i) {
    const d = ds();
    return { ds: st.ds, i, code: d.cols.code ? d.cols.code[i] : null, name: d.cols.name[i], hex: d.cols.hex ? d.cols.hex[i] : null };
  }
  function pick(i) { if (hooks.pick) hooks.pick(rowRef(i)); }

  /** map → explorer: highlight the row of a municipality / province code */
  E.hotByCode = function (code) {
    if (!opened) return;
    const d = ds();
    if (!d || !d.cols.code) return;
    if (!E._codeIdx || E._codeIdxDs !== st.ds) { E._codeIdx = new Map(d.cols.code.map((c, i) => [String(c), i])); E._codeIdxDs = st.ds; }
    const i = code == null ? -1 : E._codeIdx.get(String(code));
    setHot(i === undefined ? -1 : i, null);
  };
  E.dataset = () => st.ds;
})(window.T);
