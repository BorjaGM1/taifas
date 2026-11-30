/* TAIFAS — utilities: palettes, scales, formatting, stats. Global namespace T. */
"use strict";
window.T = window.T || {};
(function (T) {
  const U = (T.U = {});

  // the yields' own icons: <symbol id="yi-…"> of the sprite at the top of #app (index.html), one stroke in currentColor
  // (espiga, yunque, maravedí, astrolabio, máscara, campana, concha, botijo). A <base> pointing elsewhere would send a
  // bare "#yi-…" to that address: then the reference carries this page's own address
  const yiRef = (function () {
    try { const here = location.href.split("#")[0]; return document.baseURI.split("#")[0] === here ? "#" : here.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + "#"; } catch (e) { return "#"; }
  })();
  const yi = (k) => `<svg class="yi" aria-hidden="true"><use href="${yiRef}yi-${k}"/></svg>`;
  U.YIELDS = [
    { key: "food", label: "Comida", icon: yi("food") },
    { key: "prod", label: "Producción", icon: yi("prod") },
    { key: "gold", label: "Oro", icon: yi("gold") },
    { key: "sci", label: "Ciencia", icon: yi("sci") },
    { key: "cult", label: "Cultura", icon: yi("cult") },
    { key: "faith", label: "Fe", icon: yi("faith") },
    { key: "tour", label: "Turismo", icon: yi("tour") },
    { key: "joy", label: "Alegría", icon: yi("joy") },
  ];
  /** how coarse a lens's figure is (lenses.json `level`), for the ones that are not by municipality or hexagon:
   * [mark in the lens list, words in the legend] */
  U.GRAIN = { prov: ["prov.", "por provincia"], ccaa: ["CC. AA.", "por comunidad autónoma"] };
  U.RESOURCE_ICONS = {
    "vino": "🍷", "aceite": "🫒", "jamón": "🍖", "jamon": "🍖", "pesca": "🐟", "naranjas": "🍊", "eólica": "🌬️", "eolica": "🌬️",
    "solar": "☀️", "nuclear": "☢️", "mina": "⛏️", "puerto": "⚓", "aeropuerto": "✈️", "castillo": "🏰", "queso": "🧀",
    "marisco": "🦐", "turrón": "🍬", "azafrán": "🌸", "cava": "🥂", "sidra": "🍏", "arroz": "🍚", "fresas": "🍓",
    "pimentón": "🌶️", "embalse": "💧", "esquí": "⛷️", "playa": "🏖️", "universidad": "🎓", "monasterio": "⛪",
    "catedral": "⛪", "ganado": "🐄", "ovejas": "🐑", "cerdo": "🐖", "almendra": "🌰", "trigo": "🌾", "hidroeléctrica": "💧",
    "termosolar": "🔆", "refinería": "🛢️", "petróleo": "🛢️", "astillero": "🚢", "vino tinto": "🍷", "plátano": "🍌",
  };
  U.WONDER_ICONS = { cultural: "🏛️", natural: "🏔️", moderna: "🏙️", meme: "🗿" };
  U.COVER_COLORS = [
    "#c4b064", // cultivo
    "#8e9a4e", // olivar y viñedo
    "#a8a35e", // dehesa
    "#6ea25a", // pradera
    "#3e7546", // bosque
    "#9a8a5b", // matorral
    "#d7b98a", // desierto
    "#9b918a", // urbano
    "#5a9a8f", // humedal
    "#dfe3e6", // nieve y roca
  ];

  // ---------------------------------------------------------------- color
  function hex2rgb(h) {
    h = h.replace("#", "");
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgb2hex(r, g, b) {
    const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return "#" + c(r) + c(g) + c(b);
  }
  U.hex2rgb = hex2rgb;
  U.rgb2hex = rgb2hex;
  U.shade = function (hex, f) {
    // f > 0 lighten toward white, f < 0 darken toward black
    const [r, g, b] = hex2rgb(hex);
    if (f >= 0) return rgb2hex(r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f);
    return rgb2hex(r * (1 + f), g * (1 + f), b * (1 + f));
  };
  U.mix = function (a, b, t) {
    const A = hex2rgb(a), B = hex2rgb(b);
    return rgb2hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
  };

  // perceptual-ish stops (viridis/magma/inferno-like sampled, colorbrewer-like sequential & diverging)
  const PAL = {
    viridis: ["#440154", "#482878", "#3e4989", "#31688e", "#26828e", "#1f9e89", "#35b779", "#6ece58", "#b5de2b", "#fde725"],
    magma: ["#000004", "#1c1044", "#4f127b", "#812581", "#b5367a", "#e55964", "#fb8761", "#fec287", "#fcfdbf"],
    inferno: ["#000004", "#1f0c48", "#550f6d", "#88226a", "#ba3655", "#e35933", "#f98e09", "#f9cb35", "#fcffa4"],
    heat: ["#2b1a3f", "#5b1f5e", "#8f2a5d", "#c13f4f", "#e5653a", "#f6962f", "#fbc65a", "#fdf0a6"],
    cividis: ["#00224e", "#123570", "#3b496c", "#575d6d", "#707173", "#8a8678", "#a59c74", "#c3b369", "#e1cc55", "#fee838"],
    blues: ["#0d1d36", "#123a6b", "#1a5a9a", "#2f7fc1", "#5aa3d6", "#8ec4e6", "#c6e2f3", "#eef7fc"],
    greens: ["#0b2a17", "#11502a", "#1b733b", "#2e944c", "#58b465", "#8ccf86", "#c1e6b3", "#effae8"],
    purples: ["#1d0f33", "#3a1f63", "#59368f", "#7a55b2", "#9b7ccb", "#bea6df", "#ded0ef", "#f6f1fb"],
    reds: ["#2a0a0e", "#5a0f1a", "#8c1a24", "#bb2f2f", "#df5a45", "#f08a6a", "#f8bba0", "#fde6d8"],
    amber: ["#24160a", "#4d2c0c", "#7a450f", "#a96112", "#d58318", "#f0a93a", "#f8cf7a", "#fdf0c8"],
    terrain: ["#2f6b3f", "#5f9a4f", "#a7b866", "#d7c98a", "#c49a63", "#9a6e4b", "#8a7c74", "#cfcfd2", "#ffffff"],
    rdbu: ["#67001f", "#b2182b", "#d6604d", "#f4a582", "#f2efe9", "#92c5de", "#4393c3", "#2166ac", "#053061"],
    brbg: ["#543005", "#8c510a", "#bf812d", "#dfc27d", "#f2efe9", "#80cdc1", "#35978f", "#01665e", "#003c30"],
    piyg: ["#8e0152", "#c51b7d", "#de77ae", "#f1b6da", "#f2efe9", "#b8e186", "#7fbc41", "#4d9221", "#276419"],
    puor: ["#7f3b08", "#b35806", "#e08214", "#fdb863", "#f2efe9", "#b2abd2", "#8073ac", "#542788", "#2d004b"],
    spectral: ["#9e0142", "#d53e4f", "#f46d43", "#fdae61", "#fee08b", "#e6f598", "#abdda4", "#66c2a5", "#3288bd", "#5e4fa2"],
  };
  // palettes with a neutral middle stop
  const DIV_PAL = new Set(["rdbu", "brbg", "piyg", "puor"]);
  U.CAT = ["#e8a33d", "#4fa3c7", "#d0583f", "#6fb06b", "#a27ad0", "#d9c85b", "#53c2ab", "#dc84a8", "#9aa0a6", "#b98656", "#7d8fe0", "#c0d670"];
  U.PAL = PAL;

  U.palette = function (name, scale) {
    let rev = false;
    let n = (name || "").toLowerCase();
    if (n.endsWith("_r")) { rev = true; n = n.slice(0, -2); }
    let stops = PAL[n];
    if (!stops) stops = scale === "div" ? PAL.rdbu : scale === "log" ? PAL.magma : PAL.viridis;
    stops = stops.slice();
    if (rev) stops.reverse();
    return stops;
  };
  U.ramp = function (stops, t) {
    if (!(t >= 0)) t = 0;
    if (t > 1) t = 1;
    const p = t * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(p));
    return U.mix(stops[i], stops[i + 1], p - i);
  };
  U.gradientCSS = function (stops) {
    return "linear-gradient(90deg," + stops.map((c, i) => c + " " + ((i / (stops.length - 1)) * 100).toFixed(1) + "%").join(",") + ")";
  };

  // ---------------------------------------------------------------- scales
  function quantile(sorted, q) {
    if (!sorted.length) return NaN;
    const p = (sorted.length - 1) * q, i = Math.floor(p), f = p - i;
    return i + 1 < sorted.length ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[i];
  }
  U.quantile = quantile;

  /** Build a scale for a lens: returns {type, fn(v)->t in [0,1] | catIndex | null, ticks, stops, cats} */
  U.buildScale = function (lens, values, enums) {
    const type = lens.scale || "seq";
    const vals = [];
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v !== null && v !== undefined && typeof v === "number" && isFinite(v)) vals.push(v);
    }
    const S = { type, nValid: vals.length };
    if (type === "cat") {
      const uniq = Array.from(new Set(vals)).sort((a, b) => a - b);
      let labels = lens.cats || (enums && lens.field && enums[lens.field]) || null;
      const isIndex = labels && uniq.every((v) => Number.isInteger(v) && v >= 0 && v < labels.length);
      S.cats = isIndex ? labels.map((l, i) => ({ v: i, label: l })) : uniq.map((v) => ({ v, label: String(v) }));
      // only show categories present
      const present = new Set(uniq);
      S.cats = S.cats.filter((c) => present.has(c.v));
      const colors = lens.colors || null;
      const idx = new Map(S.cats.map((c, i) => [c.v, i]));
      S.cats.forEach((c, i) => (c.color = (colors && colors[i]) || U.CAT[i % U.CAT.length]));
      // special: binary "existence" lenses look better with a dim first class
      if (S.cats.length === 2 && !colors) { S.cats[0].color = "#4b5563"; S.cats[1].color = "#e8a33d"; }
      S.color = (v) => {
        if (v === null || v === undefined) return null;
        const i = idx.get(v);
        return i === undefined ? null : S.cats[i].color;
      };
      S.labelOf = (v) => { const i = idx.get(v); return i === undefined ? String(v) : S.cats[i].label; };
      return S;
    }
    const stops = U.palette(lens.palette, type);
    // a diverging palette (neutral middle) on a log scale: the neutral colour must fall on lens.center (default 1)
    const divLog = type === "log" && DIV_PAL.has((lens.palette || "").toLowerCase().replace(/_r$/, ""));
    // on the dark map the near-black end of a ramp melts into the sea: skip a bit of whichever end is darker
    // (the high end for reversed palettes such as blues_r)
    const lum = (h) => { const [r, g, b] = hex2rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const lift = type === "div" || divLog ? 0 : 0.18;
    const darkHigh = lum(stops[stops.length - 1]) < lum(stops[0]);
    const t0 = darkHigh ? 0 : lift, t1 = darkHigh ? 1 - lift : 1;
    const at = (t) => U.ramp(stops, t0 + (t1 - t0) * t);
    const BINS = divLog ? 19 : 18; // odd: a middle bin centred on lens.center takes the neutral colour itself
    const binColors = [];
    for (let b = 0; b < BINS; b++) binColors.push(at(b / (BINS - 1)));
    S.stops = lift ? [0, 0.25, 0.5, 0.75, 1].map(at) : stops;
    S.binColors = binColors;
    let tf, lo, hi;
    if (type === "log") {
      const pos = vals.filter((v) => v > 0).map((v) => Math.log10(v)).sort((a, b) => a - b);
      lo = quantile(pos, 0.02); hi = quantile(pos, 0.98);
      if (!(hi > lo)) { lo = pos[0] || 0; hi = (pos[pos.length - 1] || 1) + 1e-9; }
      if (divLog) {
        const c = Math.log10(lens.center > 0 ? lens.center : 1), half = Math.max(Math.abs(lo - c), Math.abs(hi - c)) || 1;
        lo = c - half; hi = c + half;
        S.center = Math.pow(10, c);
      }
      tf = (v) => (v > 0 ? (Math.log10(v) - lo) / (hi - lo) : 0);
      S.domain = [Math.pow(10, lo), Math.pow(10, hi)];
      S.ticks = logTicks(S.domain[0], S.domain[1]).map((v) => ({ v, t: (Math.log10(v) - lo) / (hi - lo) }));
    } else {
      const sorted = vals.slice().sort((a, b) => a - b);
      lo = quantile(sorted, 0.02); hi = quantile(sorted, 0.98);
      if (!(hi > lo)) { lo = sorted[0] || 0; hi = (sorted[sorted.length - 1] || 1) + 1e-9; }
      if (type === "div") {
        const c = lens.center !== undefined ? lens.center : (lo < 0 && hi > 0 ? 0 : quantile(sorted, 0.5));
        const half = Math.max(Math.abs(lo - c), Math.abs(hi - c)) || 1;
        lo = c - half; hi = c + half;
        S.center = c;
      }
      tf = (v) => (v - lo) / (hi - lo);
      S.domain = [lo, hi];
      S.ticks = niceTicks(lo, hi, 4).map((v) => ({ v, t: (v - lo) / (hi - lo) }));
      if (type === "div" && !S.ticks.some((tk) => Math.abs(tk.v - S.center) < 1e-9)) S.ticks.push({ v: S.center, t: 0.5 });
      S.ticks.sort((a, b) => a.t - b.t);
    }
    S.t = (v) => (v === null || v === undefined || typeof v !== "number" || !isFinite(v) ? null : Math.max(0, Math.min(1, tf(v))));
    // log scales: zero is its own muted class (many hexes have 0 windmills/quakes), not the ramp's darkest end
    if (type === "log" && vals.some((v) => v <= 0)) S.zeroColor = U.mix(stops[0], "#8c8577", 0.45);
    S.color = (v) => {
      const t = S.t(v);
      if (t === null) return null;
      if (S.zeroColor && v <= 0) return S.zeroColor;
      return binColors[Math.min(BINS - 1, Math.round(t * (BINS - 1)))];
    };
    return S;
  };

  function niceStep(span, n) {
    const raw = span / Math.max(1, n);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }
  function niceTicks(lo, hi, n) {
    if (!(hi > lo)) return [lo];
    const st = niceStep(hi - lo, n);
    const out = [];
    for (let v = Math.ceil(lo / st) * st; v <= hi + st * 1e-6; v += st) out.push(+v.toPrecision(12));
    return out;
  }
  function logTicks(lo, hi) {
    const out = [];
    const a = Math.floor(Math.log10(lo)), b = Math.ceil(Math.log10(hi));
    for (let e = a; e <= b; e++) {
      const v = Math.pow(10, e);
      if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v);
    }
    if (out.length < 2) {
      for (let e = a; e <= b; e++) for (const m of [2, 5]) { const v = m * Math.pow(10, e); if (v >= lo && v <= hi) out.push(v); }
      out.sort((x, y) => x - y);
    }
    if (out.length < 2) return [lo, hi];
    return out;
  }
  U.niceTicks = niceTicks;
  U.logTicks = logTicks;

  // ---------------------------------------------------------------- formatting (es-ES)
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
  // a negative figure carries the minus sign (U+2212), not the keyboard hyphen: «−2,2 °C»
  const minus = (s) => s.replace("-", "\u2212");
  U.minus = minus;
  U.fmt = function (v, unit) {
    if (v === null || v === undefined || (typeof v === "number" && !isFinite(v))) return "—";
    if (typeof v !== "number") return String(v);
    // years are labels, not quantities: "2011", never "2.011 año"
    if (unit === "año") return String(Math.round(v));
    const a = Math.abs(v);
    let s = a >= 100 ? nf0.format(v) : a >= 10 ? nf1.format(v) : nf2.format(v);
    // thousands separator for 4-digit numbers too (es-ES skips it by default)
    if (a >= 1000 && a < 10000) s = s.replace(/^(-?\d)(\d{3})/, "$1.$2");
    s = minus(s);
    return unit ? s + " " + unit : s;
  };
  /** compact number for axis ticks; pass the tick step so that neighbouring ticks never collapse ("2 k", "2 k") */
  U.fmtShort = function (v, unit, step) {
    if (v === null || v === undefined || !isFinite(v)) return "—";
    if (unit === "año") return String(Math.round(v));
    const a = Math.abs(v);
    const div = a >= 1e6 ? 1e6 : a >= 1e3 ? 1e3 : 1, suf = div === 1e6 ? " M" : div === 1e3 ? " k" : "";
    if (step > 0) {
      const dec = Math.max(0, Math.ceil(-Math.log10(step / div) - 1e-9));
      if (div > 1 && dec > 2) return U.fmt(v); // the abbreviation would need too many decimals
      return minus(new Intl.NumberFormat("es-ES", { maximumFractionDigits: Math.min(6, dec) }).format(v / div)) + suf;
    }
    if (a >= 1e6) return minus(nf1.format(v / 1e6)) + " M";
    if (a >= 1e4) return minus(nf0.format(v / 1e3)) + " k";
    if (a >= 1e3) return minus(nf1.format(v / 1e3)) + " k";
    return U.fmt(v);
  };
  U.fmtPop = function (v) { return v == null ? "—" : U.fmt(v) + " hab"; };

  U.norm = function (s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
  };
  U.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  };
  U.hashHue = function (s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % 360;
  };

  // ---------------------------------------------------------------- stats
  function ranks(a) {
    const idx = a.map((v, i) => i).sort((i, j) => a[i] - a[j]);
    const r = new Float64Array(a.length);
    let k = 0;
    while (k < idx.length) {
      let m = k;
      while (m + 1 < idx.length && a[idx[m + 1]] === a[idx[k]]) m++;
      const avg = (k + m) / 2 + 1;
      for (let t = k; t <= m; t++) r[idx[t]] = avg;
      k = m + 1;
    }
    return r;
  }
  U.spearman = function (xs, ys) {
    const X = [], Y = [];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], y = ys[i];
      if (typeof x === "number" && typeof y === "number" && isFinite(x) && isFinite(y)) { X.push(x); Y.push(y); }
    }
    const n = X.length;
    if (n < 3) return { rho: null, n };
    const rx = ranks(X), ry = ranks(Y);
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += rx[i]; my += ry[i]; }
    mx /= n; my /= n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) {
      const a = rx[i] - mx, b = ry[i] - my;
      sxy += a * b; sxx += a * a; syy += b * b;
    }
    return { rho: sxx && syy ? sxy / Math.sqrt(sxx * syy) : null, n };
  };

  U.lsGet = function (k, d) { try { const v = localStorage.getItem("taifas:" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  U.lsSet = function (k, v) { try { localStorage.setItem("taifas:" + k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
  U.isMobile = function () { return window.matchMedia("(max-width: 900px), (max-height: 500px)").matches; };

  /** one Tab stop for a group of controls (roving tabindex): ← → ↑ ↓ move the focus among the visible ones, and Inicio /
   * Fin too with opts.ends (only inside a .panel: elsewhere they move the map). The one focused last keeps tabindex 0;
   * when it is gone (the group redrawn: picked up by itself) or hidden, opts.current() or the first visible one. A class
   * on the box that swaps which ones show (the top bar's Tesoro / Líderes) is picked up too: a click that does not focus
   * (Safari) would leave the stop on a hidden one and the group out of the Tab order.
   * Returns sync(el): give el the group's Tab stop (after a change of the current one) */
  U.rove = function (box, sel, opts) {
    opts = opts || {};
    if (!box) return function () {};
    let last = null;
    const shown = (b) => !b.disabled && b.getClientRects().length > 0 && getComputedStyle(b).visibility !== "hidden";
    const items = () => Array.from(box.querySelectorAll(sel));
    function sync(want) {
      const list = items();
      if (!list.length) return;
      const vis = list.filter(shown), pool = vis.length ? vis : list; // all hidden (a closed sheet): keep one anyway
      const t = [want, last, opts.current && opts.current()].find((b) => b && pool.includes(b)) || pool[0];
      last = t;
      list.forEach((b) => { b.tabIndex = b === t ? 0 : -1; });
    }
    box.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const b = e.target.closest && e.target.closest(sel);
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key] || (opts.ends && { Home: -2, End: 2 }[e.key]);
      if (!b || !d || !box.contains(b)) return;
      const vis = items().filter(shown), i = vis.indexOf(b), n = vis.length;
      if (i < 0) return;
      e.preventDefault(); // the map pans with the arrows
      const to = vis[d === -2 ? 0 : d === 2 ? n - 1 : (i + d + n) % n];
      sync(to);
      to.focus();
    });
    box.addEventListener("focusin", (e) => { const b = e.target.closest && e.target.closest(sel); if (b && box.contains(b)) sync(b); });
    if (window.MutationObserver) new MutationObserver(() => sync()).observe(box, { childList: true, attributes: true, attributeFilter: ["class", "hidden"] });
    sync();
    return sync;
  };
})(window.T);
