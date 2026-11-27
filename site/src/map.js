/* TAIFAS — canvas hex map renderer.
 * World coords: wx = x (m), wy = -y (m, canvas y-down). Screen: sx = wx*s + ox.
 * The static picture (sea, land, borders, labels, cities) is rendered into an offscreen
 * layer with a margin; pans within the margin are a single blit. Hover/highlight are an overlay. */
"use strict";
(function (T) {
  const U = T.U;
  const M = (T.map = {});
  const SQ3 = Math.sqrt(3);
  const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]; // axial, y-up angle 60k°
  const FONT_SC = '"Alegreya Sans SC", "Alegreya Sans", system-ui, sans-serif';
  const FONT_DISP = '"IM Fell English SC", "IM Fell English", Georgia, serif';
  const FONT_DISP_I = '"IM Fell English", Georgia, serif';
  const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

  let canvas, ctx, dpr = 1, W = 0, H = 0;
  let n = 0, R = 5773.5, cols, enums;
  let X, Y, nb, shadeLvl, muniHexes = new Map(), keyIndex = new Map();
  let cities = [], wonders = [], cityByHex = new Map(), wonderByHex = new Map(), wonderName = new Map();
  const bordered = new Set(); // regions with a land border to another (not the islands, Ceuta or Melilla)
  let geo = { neighbors: [], rivers: [], seaLabels: [], provLabels: [] };
  let insets = [];
  let bbox = [0, 0, 1, 1];
  const view = { s: 1e-3, ox: 0, oy: 0 };
  let fitS = 1e-3;
  const P = {}; // cached Path2D
  let groups = []; // [{color, path, hatch}]
  let lensState = { lens: null, scale: null, values: null };
  let layer = null; // {canvas, ctx, s, ox, oy, mx, my, w, h, hits:[]}
  let layerDirty = true, rafId = 0, anim = null, lastInput = 0, settleT = 0;
  M._touch = () => { lastInput = performance.now(); };
  let hover = -1, selected = -1;
  let hl = null; // {set, path, edges, veil, t0, pulse}
  let nullPattern = null, seaPattern = null;
  let showRes = true; // «R» hides/shows the resource icons
  // zoom cap (hex radius in px): closer than this the hexes are bare until the close-up drawing (round 2) exists
  const MAX_HEX_PX = 64;
  const maxS = () => MAX_HEX_PX / R;
  let wz = null; // wheel zoom in flight: {s: target scale, x, y: screen point kept fixed, t: last step}
  const regionSpot = new Map(); // region code -> {txt, lines, w, wx, wy}: where its name went last (width in px; world coords of the first line's middle)
  const cb = {}; // event -> listeners, in the order they were added

  M.view = view;
  M.on = function (ev, fn) { (cb[ev] || (cb[ev] = [])).push(fn); };
  function emit(ev, a, b, c, d, e) { const l = cb[ev]; if (l) for (let k = 0; k < l.length; k++) l[k](a, b, c, d, e); }

  // ---------------------------------------------------------------- init
  M.init = function (cv, data) {
    canvas = cv;
    ctx = canvas.getContext("2d");
    const hx = data.hexes;
    cols = hx.cols;
    enums = hx.enums || {};
    R = hx.hexR || 5773.5;
    n = hx.n || cols.x.length;
    insets = hx.insets || [];
    const [qa, ra] = place();
    nb = new Int32Array(n * 6).fill(-1);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 6; k++) {
        const j = keyIndex.get(key(qa[i] + DIRS[k][0], ra[i] + DIRS[k][1]));
        if (j !== undefined) nb[i * 6 + k] = j;
      }
    }
    // hillshade: lit from NW (k=2), dark toward SE (k=5)
    shadeLvl = new Int8Array(n);
    const el = cols.elev || [];
    for (let i = 0; i < n; i++) {
      const e = el[i] || 0;
      const a = nb[i * 6 + 2], b = nb[i * 6 + 5];
      const eNW = a >= 0 ? el[a] || 0 : e, eSE = b >= 0 ? el[b] || 0 : e;
      const g = (eSE - eNW) / 500;
      shadeLvl[i] = Math.max(-2, Math.min(2, Math.round(g)));
    }
    if (cols.muni) {
      for (let i = 0; i < n; i++) {
        const m = cols.muni[i];
        if (m == null) continue;
        let a = muniHexes.get(m);
        if (!a) muniHexes.set(m, (a = []));
        a.push(i);
      }
    }
    cities = (data.cities || []).slice().sort((a, b) => (a.tier - b.tier) || (b.pop - a.pop));
    cities.forEach((c) => { if (c.hex != null) cityByHex.set(c.hex, c); });
    wonders = data.wonders || [];
    wonders.forEach((w) => { if (w.hex != null) wonderByHex.set(w.hex, w); });
    wonderName = shortNames(wonders);
    geo = Object.assign({ neighbors: [], rivers: [], seaLabels: [], provLabels: [] }, data.geo || {});
    buildStatic();
    buildPatterns();
    M.setLens(null);
    resize();
    M.fit(false);
    attachInput();
    window.addEventListener("resize", () => { resize(); if (lastInput === 0 && !anim && !(M.holdFit && M.holdFit())) M.fit(false); request(true); });
  };

  function key(q, r) { return (q + 30000) * 65536 + (r + 30000); }

  /** world positions, bbox and the axial lookup used by hit testing, from cols.x/y (X/Y are filled in place) */
  function place() {
    if (!X) { X = new Float64Array(n); Y = new Float64Array(n); }
    for (let i = 0; i < n; i++) { X[i] = cols.x[i]; Y[i] = -cols.y[i]; }
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    for (let i = 0; i < n; i++) {
      if (X[i] < minx) minx = X[i]; if (X[i] > maxx) maxx = X[i];
      if (Y[i] < miny) miny = Y[i]; if (Y[i] > maxy) maxy = Y[i];
    }
    bbox = [minx - R, miny - R, maxx + R, maxy + R];
    // axial coordinates relative to hex 0
    const x0 = cols.x[0], y0 = cols.y[0];
    const qa = new Int32Array(n), ra = new Int32Array(n);
    keyIndex.clear();
    for (let i = 0; i < n; i++) {
      const r = Math.round((cols.y[i] - y0) / (1.5 * R));
      const q = Math.round((cols.x[i] - x0) / (R * SQ3) - r / 2);
      qa[i] = q; ra[i] = r;
      keyIndex.set(key(q, r), i);
    }
    M._axialOrigin = [x0, y0];
    return [qa, ra];
  }

  /** hexes, cities and labels were moved in the data (the Canarias inset, by whole lattice steps, so the neighbour
   * graph, muni lists and hex indices are unchanged): redo what depends on positions. The caller refits. */
  M.relayout = function (data) {
    place();
    insets = data.hexes.insets || [];
    geo = Object.assign({ neighbors: [], rivers: [], seaLabels: [], provLabels: [] }, data.geo || {});
    buildStatic();
    const old = hl;
    outlines = null; // the veil's hex outlines moved with the hexes
    M.setLens(lensState.lens, lensState.scale, lensState.values);
    if (old) { M.setHighlight(Array.from(old.set), old.pulse, { veil: !!old.veil }); hl.t0 = old.t0; }
    request(true);
  };

  M.data = function () { return { n, cols, enums, X, Y, R, cities, wonders, cityByHex, wonderByHex, muniHexes, bbox }; };

  // ---------------------------------------------------------------- static paths
  function hexPoly(path, i, scale) {
    const r = R * scale, cx = X[i], cy = Y[i];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 180) * (30 + 60 * k);
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
      if (k === 0) path.moveTo(px, py); else path.lineTo(px, py);
    }
    path.closePath();
  }
  function edge(path, i, k) {
    // shared edge in direction k: canvas angle -60k°, corners at ±30°
    const base = -60 * k;
    const a1 = ((base - 30) * Math.PI) / 180, a2 = ((base + 30) * Math.PI) / 180;
    path.moveTo(X[i] + R * Math.cos(a1), Y[i] + R * Math.sin(a1));
    path.lineTo(X[i] + R * Math.cos(a2), Y[i] + R * Math.sin(a2));
  }
  M._edge = edge;

  function buildStatic() {
    P.coast = new Path2D();
    P.prov = new Path2D();
    P.ccaa = new Path2D();
    const prov = cols.prov || [], ccaa = cols.ccaa || [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 6; k++) {
        const j = nb[i * 6 + k];
        if (j < 0) { edge(P.coast, i, k); continue; }
        if (j < i) continue;
        if (ccaa[i] !== ccaa[j]) { edge(P.ccaa, i, k); bordered.add(ccaa[i]).add(ccaa[j]); }
        else if (prov[i] !== prov[j]) edge(P.prov, i, k);
      }
    }
    // each region's longest stretch along a row of hexes, in hexes: a region name longer than that cannot sit on it
    P.ccaaRun = {};
    for (let i = 0; i < n; i++) {
      const c = ccaa[i], w = nb[i * 6 + 3];
      if (w >= 0 && ccaa[w] === c) continue; // counted from the west end of each stretch
      let k = 1;
      for (let j = nb[i * 6]; j >= 0 && ccaa[j] === c; j = nb[j * 6]) k++;
      if (!(P.ccaaRun[c] >= k)) P.ccaaRun[c] = k;
    }
    P.rivers = new Path2D();
    (geo.rivers || []).forEach((rv) => (rv.lines || []).forEach((ln) => {
      ln.forEach((p, k) => (k ? P.rivers.lineTo(p[0], -p[1]) : P.rivers.moveTo(p[0], -p[1])));
    }));
    // hexes flagged as river with no polyline nearby still read fine; polylines are the primary
    P.neighbors = (geo.neighbors || []).map((nbh) => {
      const p = new Path2D();
      (nbh.rings || []).forEach((ring) => {
        ring.forEach((pt, k) => (k ? p.lineTo(pt[0], -pt[1]) : p.moveTo(pt[0], -pt[1])));
        p.closePath();
      });
      return { path: p, name: nbh.name, label: nbh.label, at: labelPoint(nbh.rings || []) };
    });
    // neighbours are clipped to a box: its cut lines are the long straight segments (coast segments are < 110 km).
    // Keep them (world coords, inward normal) so renderLayer can fade the fill out toward them.
    P.clipEdges = [];
    (geo.neighbors || []).forEach((nbh) => (nbh.rings || []).forEach((ring) => {
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k ? k - 1 : ring.length - 1], c = ring[k];
        const ax = a[0], ay = -a[1], bx = c[0], by = -c[1], L = Math.hypot(bx - ax, by - ay);
        if (L < 150000) continue;
        const tx = (bx - ax) / L, ty = (by - ay) / L, mx = (ax + bx) / 2, my = (ay + by) / 2;
        let nx = -ty, ny = tx;
        if (!pip([mx + nx * 3000, my + ny * 3000], ring)) { nx = -nx; ny = -ny; }
        P.clipEdges.push({ ax, ay, bx, by, tx, ty, nx, ny, mx, my });
      }
    }));
  }

  function pip(pt, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = -ring[i][1], xj = ring[j][0], yj = -ring[j][1];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function labelPoint(rings) {
    // centroid of the part of the polygon that lies near the map (sampled), so France's label sits by the Pyrenees
    const pad = 250000;
    const bx0 = bbox[0] - pad, by0 = bbox[1] - pad, bx1 = bbox[2] + pad, by1 = bbox[3] + pad;
    let sx = 0, sy = 0, c = 0;
    const N = 70;
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
      const pt = [bx0 + ((a + 0.5) / N) * (bx1 - bx0), by0 + ((b + 0.5) / N) * (by1 - by0)];
      if (rings.some((r) => pip(pt, r))) { sx += pt[0]; sy += pt[1]; c++; }
    }
    if (!c) {
      // small polygons (Andorra, Gibraltar) miss the sample grid: use the bbox centre of the largest ring
      let best = null, bestA = -1;
      for (const r of rings) {
        if (!r.length) continue;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, -p[1]); y1 = Math.max(y1, -p[1]); }
        const a = (x1 - x0) * (y1 - y0);
        if (a > bestA) { bestA = a; best = [(x0 + x1) / 2, (y0 + y1) / 2, 0]; }
      }
      return best;
    }
    return [sx / c, sy / c, c];
  }

  function buildPatterns() {
    const nc = document.createElement("canvas");
    nc.width = nc.height = 8;
    const g = nc.getContext("2d");
    g.strokeStyle = "rgba(210,210,210,0.7)";
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-2, 10); g.lineTo(10, -2); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(6, 10); g.lineTo(10, 6); g.stroke();
    nullPattern = ctx.createPattern(nc, "repeat");
    const sc = document.createElement("canvas");
    sc.width = 96; sc.height = 64;
    const s = sc.getContext("2d");
    s.strokeStyle = "rgba(140, 190, 210, 0.07)";
    s.lineWidth = 1.2;
    for (const [x, y] of [[8, 14], [56, 30], [24, 50]]) {
      s.beginPath();
      s.moveTo(x, y); s.quadraticCurveTo(x + 6, y - 5, x + 12, y); s.quadraticCurveTo(x + 18, y + 5, x + 24, y);
      s.stroke();
    }
    seaPattern = ctx.createPattern(sc, "repeat");
  }

  // ---------------------------------------------------------------- lens / colors
  function baseColor(i) {
    let c = U.COVER_COLORS[cols.cover ? cols.cover[i] : 0] || "#b0a070";
    const t = cols.terrain ? cols.terrain[i] : 0;
    if (t === 1) c = U.mix(c, "#9a8463", 0.14);
    else if (t === 2) c = U.mix(c, "#8b7a62", 0.38);
    else if (t === 3) c = U.mix(c, "#b4aba0", 0.55);
    return U.shade(c, shadeLvl[i] * 0.075 - (t >= 2 ? 0.02 : 0));
  }
  M.setLens = function (lens, scale, values) {
    lensState = { lens, scale, values };
    const map = new Map();
    const nullPath = new Path2D();
    let hasNull = false;
    for (let i = 0; i < n; i++) {
      let c;
      if (!lens || !scale) c = baseColor(i);
      else {
        c = scale.color(values[i]);
        if (c === null) { hexPoly(nullPath, i, 1.02); hasNull = true; continue; }
      }
      let p = map.get(c);
      if (!p) map.set(c, (p = new Path2D()));
      hexPoly(p, i, 1.02);
    }
    groups = [];
    map.forEach((path, color) => groups.push({ color, path }));
    if (hasNull) groups.push({ color: "#4a4f57", path: nullPath, hatch: true });
    layerDirty = true;
    request();
  };

  // ---------------------------------------------------------------- view
  function resize() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    layerDirty = true;
  }
  M.size = () => ({ W, H });
  M.hexPx = () => R * view.s;
  function clampView() {
    const minS = fitS * 0.55;
    view.s = Math.max(minS, Math.min(maxS(), view.s));
    // keep Spain in the free gap between the panels: the land box covers at least a quarter of the gap's
    // width and height (all of itself when it is smaller than that)
    const fr = M.fitRect(), s = view.s;
    const x0 = bbox[0] * s + view.ox, x1 = bbox[2] * s + view.ox;
    const y0 = bbox[1] * s + view.oy, y1 = bbox[3] * s + view.oy;
    const nx = Math.min(fr.w * 0.25, x1 - x0), ny = Math.min(fr.h * 0.25, y1 - y0);
    if (x1 < fr.x + nx) view.ox += fr.x + nx - x1;
    else if (x0 > fr.x + fr.w - nx) view.ox -= x0 - (fr.x + fr.w - nx);
    if (y1 < fr.y + ny) view.oy += fr.y + ny - y1;
    else if (y0 > fr.y + fr.h - ny) view.oy -= y0 - (fr.y + fr.h - ny);
    // close up, a corner of the box can be open sea: then pull the nearest land hex back inside the gap
    const m = Math.min(fr.w, fr.h) * 0.15;
    const ax = fr.x + m, ay = fr.y + m, bx = fr.x + fr.w - m, by = fr.y + fr.h - m;
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const sx = X[i] * s + view.ox, sy = Y[i] * s + view.oy;
      const dx = sx < ax ? ax - sx : sx > bx ? sx - bx : 0, dy = sy < ay ? ay - sy : sy > by ? sy - by : 0;
      if (!dx && !dy) return;
      if (dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = i; }
    }
    if (bd === Infinity) return;
    const sx = X[best] * s + view.ox, sy = Y[best] * s + view.oy;
    view.ox += sx < ax ? ax - sx : sx > bx ? bx - sx : 0;
    view.oy += sy < ay ? ay - sy : sy > by ? by - sy : 0;
  }
  M.fitRect = function () {
    // free area not covered by UI chrome (set by app)
    return M._fitRect || { x: 0, y: 0, w: W, h: H };
  };
  let lastFit = null;
  /** the map still shows the last fit (nothing panned, zoomed or flew since) and that fit was squeezed by a sheet */
  M.sheetFitted = function () {
    const f = lastFit;
    return !!f && f.sheet && !anim && Math.abs(view.s / f.s - 1) < 1e-3 && Math.abs(view.ox - f.ox) < 1 && Math.abs(view.oy - f.oy) < 1;
  };
  M.fit = function (animate) {
    const fr = M.fitRect();
    const bw = bbox[2] - bbox[0], bh = bbox[3] - bbox[1];
    const s = Math.max(1e-7, Math.min(Math.abs(fr.w) / bw, Math.abs(fr.h) / bh) * 0.96);
    fitS = s;
    const cx = (bbox[0] + bbox[2]) / 2, cy = (bbox[1] + bbox[3]) / 2;
    const target = { s, ox: fr.x + fr.w / 2 - cx * s, oy: fr.y + fr.h / 2 - cy * s };
    lastFit = { s, ox: target.ox, oy: target.oy, sheet: !!fr.sheet };
    if (animate) animateTo(target, 650);
    else { wz = null; Object.assign(view, target); request(true); }
  };
  M.toggleResources = function () { showRes = !showRes; request(true); return showRes; };
  /** jump (no animation) so data point (x, y) sits at the fit rect centre with hexes hexPx px wide; cancels any fly */
  M.setView = function (x, y, hexPx) {
    const fr = M.fitRect(), s = hexPx / R;
    anim = null; wz = null;
    Object.assign(view, { s, ox: fr.x + fr.w / 2 - x * s, oy: fr.y + fr.h / 2 + y * s });
    request(true);
  };
  /** the inverse of setView: data point at the fit rect centre and hex size in px */
  M.getView = function () {
    const fr = M.fitRect();
    return { x: (fr.x + fr.w / 2 - view.ox) / view.s, y: -(fr.y + fr.h / 2 - view.oy) / view.s, hexPx: R * view.s };
  };
  M.zoomBy = function (f, sx, sy) {
    if (sx === undefined) { const fr = M.fitRect(); sx = fr.x + fr.w / 2; sy = fr.y + fr.h / 2; }
    const s2 = view.s * f;
    const target = { s: s2, ox: sx - (sx - view.ox) * f, oy: sy - (sy - view.oy) * f };
    animateTo(target, 260);
  };
  /** fly to data coords (x, y north-up). hexPx: desired hex radius on screen. at: screen point to put it at. */
  M.flyTo = function (x, y, hexPx, at) {
    const s = hexPx ? hexPx / R : view.s;
    const fr = M.fitRect();
    const p = at || { x: fr.x + fr.w / 2, y: fr.y + fr.h / 2 };
    animateTo({ s, ox: p.x - x * s, oy: p.y + y * s }, 900);
  };
  M.flyToHexes = function (list, at, maxHexPx) {
    if (!list || !list.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of list) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); y0 = Math.min(y0, Y[i]); y1 = Math.max(y1, Y[i]); }
    const fr = M.fitRect();
    const bw = x1 - x0 + 6 * R, bh = y1 - y0 + 6 * R;
    let s = Math.min(fr.w / bw, fr.h / bh) * 0.7;
    s = Math.min(s, (maxHexPx || 26) / R);
    const p = at || { x: fr.x + fr.w / 2, y: fr.y + fr.h / 2 };
    animateTo({ s, ox: p.x - ((x0 + x1) / 2) * s, oy: p.y - ((y0 + y1) / 2) * s }, 900);
  };
  function animateTo(target, dur) {
    const from = { s: view.s, ox: view.ox, oy: view.oy };
    // interpolate the world point at screen centre for a stable path
    const cxS = W / 2, cyS = H / 2;
    const fw = { x: (cxS - from.ox) / from.s, y: (cyS - from.oy) / from.s };
    const tw = { x: (cxS - target.ox) / target.s, y: (cyS - target.oy) / target.s };
    const ls0 = Math.log(from.s), ls1 = Math.log(Math.max(fitS * 0.55, Math.min(maxS(), target.s)));
    wz = null;
    anim = { t0: performance.now(), dur, step(t) {
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const s = Math.exp(ls0 + (ls1 - ls0) * e);
      const wx = fw.x + (tw.x - fw.x) * e, wy = fw.y + (tw.y - fw.y) * e;
      view.s = s; view.ox = cxS - wx * s; view.oy = cyS - wy * s;
    } };
    request();
  }

  // ---------------------------------------------------------------- frame scheduling
  function request(force) {
    if (force) layerDirty = true;
    if (!rafId) rafId = requestAnimationFrame(frame);
  }
  M.request = request;
  M.invalidate = () => request(true);

  function frame(now) {
    rafId = 0;
    if (anim) {
      const t = Math.min(1, (now - anim.t0) / anim.dur);
      anim.step(t);
      if (t >= 1) { anim = null; refreshHover(); }
    }
    if (wz) {
      // the scale chases the wheel's target (exponential, ~90 ms), zooming about the pointer so the point under it stays put
      const dt = wz.t ? Math.min(64, Math.max(0, now - wz.t)) : 16.7;
      wz.t = now;
      const r = Math.log(wz.s / view.s), done = Math.abs(r) < 0.002;
      const f = Math.exp(done ? r : r * (1 - Math.exp(-dt / 90)));
      view.ox = wz.x - (wz.x - view.ox) * f; view.oy = wz.y - (wz.y - view.oy) * f; view.s *= f;
      if (done) { wz = null; refreshHover(); }
    }
    clampView();
    const L = layer;
    const hard = layerDirty || !L || L.W !== W || L.H !== H;
    const soft = L && (L.s !== view.s || Math.abs(view.ox - L.ox) > L.mx || Math.abs(view.oy - L.oy) > L.my);
    // while the user is zooming/panning (or a fly animation runs) and renders are expensive, reuse the
    // previous layer bitmap scaled/translated and re-render once things settle
    const busy = anim || wz || now - lastInput < 140;
    // while the wheel eases, the cached picture is reused until the scale drifts 8 % from it (crisp again on settling)
    const drift = wz && L && Math.abs(Math.log(view.s / L.s)) < 0.08 && Math.abs(view.ox - L.ox) <= L.mx && Math.abs(view.oy - L.oy) <= L.my;
    if (hard || (soft && !(busy && ((M._lastRenderMs || 0) > 10 || drift)))) renderLayer();
    else if (soft) { clearTimeout(settleT); settleT = setTimeout(() => request(), 160); }
    compose(now);
    emit("view", view);
    if (anim || wz || (hl && hl.pulse && now - hl.t0 < 2400)) request();
  }

  // ---------------------------------------------------------------- layer render
  function renderLayer() {
    const t0 = performance.now();
    const pf = {}; let tp = t0; const mark = (k) => { const t = performance.now(); pf[k] = +(t - tp).toFixed(1); tp = t; };
    M._prof = pf;
    const mx = Math.round(W * 0.2), my = Math.round(H * 0.2);
    const lw = W + 2 * mx, lh = H + 2 * my;
    if (!layer) {
      const c = document.createElement("canvas"), lc = document.createElement("canvas");
      layer = { canvas: c, ctx: c.getContext("2d"), lab: lc, lctx: lc.getContext("2d") };
    }
    const Lc = layer.canvas;
    const pw = Math.round(lw * dpr), ph = Math.round(lh * dpr);
    if (Lc.width !== pw || Lc.height !== ph) { Lc.width = pw; Lc.height = ph; }
    Object.assign(layer, { s: view.s, ox: view.ox, oy: view.oy, mx, my, w: lw, h: lh, W, H, hits: [] });
    layerDirty = false;
    let g = layer.ctx;
    const s = view.s, ox = view.ox + mx, oy = view.oy + my;
    const hexPx = R * s;
    const toWorld = () => g.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
    const toScreen = () => g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const px = (v) => v / s; // screen px -> world units
    const lensOn = !!(lensState.lens && lensState.scale);

    // sea
    toScreen();
    const grd = g.createRadialGradient(lw / 2, lh / 2, 0, lw / 2, lh / 2, Math.max(lw, lh) * 0.75);
    grd.addColorStop(0, "#14304a");
    grd.addColorStop(1, "#0a1826");
    g.fillStyle = grd;
    g.fillRect(0, 0, lw, lh);
    if (seaPattern) {
      seaPattern.setTransform(new DOMMatrix([1, 0, 0, 1, ox % 96, oy % 64]));
      g.fillStyle = seaPattern;
      g.fillRect(0, 0, lw, lh);
    }

    mark("sea");
    // insets: their slightly different sea is painted after the neighbours (below)
    toWorld();

    // neighbours: drawn on the (still unused) label canvas, faded out toward their clip lines so
    // France / Morocco do not end in a hard rectangle in open sea, then blitted onto the base
    const Lb = layer.lab;
    if (Lb.width !== pw || Lb.height !== ph) { Lb.width = pw; Lb.height = ph; }
    const ng = layer.lctx;
    ng.setTransform(1, 0, 0, 1, 0, 0);
    ng.clearRect(0, 0, pw, ph);
    ng.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy);
    P.neighbors.forEach((nbh) => {
      ng.fillStyle = nbh.name === "Portugal" ? "#2b2f35" : "#2a2e33";
      ng.fill(nbh.path);
      ng.strokeStyle = "rgba(160,160,150,0.28)";
      ng.lineWidth = px(1);
      ng.stroke(nbh.path);
    });
    if (P.clipEdges.length) {
      const band = Math.max(80000, px(40));
      ng.globalCompositeOperation = "destination-out";
      for (const e of P.clipEdges) {
        const lg = ng.createLinearGradient(e.mx, e.my, e.mx + e.nx * band, e.my + e.ny * band);
        lg.addColorStop(0, "rgba(0,0,0,1)");
        lg.addColorStop(1, "rgba(0,0,0,0)");
        ng.fillStyle = lg;
        // quad from the clip line inward, a little longer than the segment so corners blend
        const ex = e.tx * band * 0.5, ey = e.ty * band * 0.5, ox2 = -e.nx * 2000, oy2 = -e.ny * 2000;
        ng.beginPath();
        ng.moveTo(e.ax - ex + ox2, e.ay - ey + oy2); ng.lineTo(e.bx + ex + ox2, e.by + ey + oy2);
        ng.lineTo(e.bx + ex + e.nx * band, e.by + ey + e.ny * band); ng.lineTo(e.ax - ex + e.nx * band, e.ay - ey + e.ny * band);
        ng.closePath(); ng.fill();
      }
      ng.globalCompositeOperation = "source-over";
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(Lb, 0, 0);
    // repaint the inset's sea above the neighbours (on portrait phones the box sits over Morocco)
    toScreen();
    insets.forEach((ins) => {
      const b = ins.box;
      if (!b) return;
      const x0 = b[0] * s + ox, y0 = -b[3] * s + oy, w = (b[2] - b[0]) * s, h = (b[3] - b[1]) * s;
      g.fillStyle = grd; g.fillRect(x0, y0, w, h);
      if (seaPattern) { g.fillStyle = seaPattern; g.fillRect(x0, y0, w, h); }
      g.fillStyle = "rgba(30, 60, 88, 0.45)"; g.fillRect(x0, y0, w, h);
    });
    toWorld();

    // shallow-water halo
    g.lineJoin = "round"; g.lineCap = "round";
    g.strokeStyle = "rgba(110, 185, 205, 0.10)";
    g.lineWidth = px(Math.max(6, hexPx * 1.1));
    g.stroke(P.coast);
    g.strokeStyle = "rgba(130, 200, 215, 0.16)";
    g.lineWidth = px(Math.max(3, hexPx * 0.45));
    g.stroke(P.coast);

    mark("neigh+halo");
    // land
    for (const gr of groups) {
      g.fillStyle = gr.color;
      g.fill(gr.path);
      if (gr.hatch && nullPattern) {
        nullPattern.setTransform(new DOMMatrix().scale(1 / (s * dpr)));
        g.fillStyle = nullPattern;
        g.fill(gr.path);
      }
    }
    mark("land");
    // subtle hex grid at close zoom
    if (hexPx >= 9) {
      g.strokeStyle = lensOn ? "rgba(0,0,0,0.18)" : "rgba(40,30,15,0.16)";
      g.lineWidth = 0.7;
      g.lineJoin = "miter";
      toScreen();
      drawVisibleHexOutlines(g, ox, oy, s, lw, lh);
      toWorld();
    }

    mark("grid");
    // relief glyphs
    if (hexPx >= 11) { toScreen(); drawGlyphs(g, ox, oy, s, lw, lh, lensOn); toWorld(); }

    mark("glyphs");
    // rivers
    g.strokeStyle = lensOn ? "rgba(120, 200, 255, 0.55)" : "#3f86b8";
    g.lineWidth = px(Math.max(1.2, Math.min(4, 1500 * s)));
    g.stroke(P.rivers);
    if (!lensOn && hexPx > 6) {
      g.strokeStyle = "rgba(170, 220, 245, 0.5)";
      g.lineWidth = px(Math.max(0.5, Math.min(1.5, 500 * s)));
      g.stroke(P.rivers);
    }

    // borders
    g.lineCap = "round";
    g.strokeStyle = lensOn ? "rgba(10,10,10,0.35)" : "rgba(45, 30, 15, 0.42)";
    g.lineWidth = px(hexPx > 8 ? 1.3 : 0.9);
    g.setLineDash(hexPx > 8 ? [px(4), px(3)] : []);
    g.stroke(P.prov);
    g.setLineDash([]);
    g.strokeStyle = lensOn ? "rgba(8,8,8,0.7)" : "rgba(40, 22, 10, 0.75)";
    g.lineWidth = px(hexPx > 8 ? 2.6 : 1.7);
    g.stroke(P.ccaa);
    g.strokeStyle = lensOn ? "rgba(255,255,255,0.4)" : "rgba(240, 215, 160, 0.35)";
    g.lineWidth = px(0.7);
    g.stroke(P.ccaa);

    // coastline
    g.strokeStyle = "rgba(6, 14, 22, 0.85)";
    g.lineWidth = px(1.4);
    g.stroke(P.coast);
    // in a lens the light inner line is stronger so land edges stay visible over dark bins
    g.strokeStyle = lensOn ? "rgba(235, 235, 235, 0.5)" : "rgba(235, 225, 190, 0.22)";
    g.lineWidth = px(lensOn ? 0.9 : 0.6);
    g.stroke(P.coast);

    // inset frames
    insets.forEach((ins) => {
      const b = ins.box;
      if (!b) return;
      g.strokeStyle = "rgba(216, 178, 106, 0.75)";
      g.lineWidth = px(1.6);
      g.setLineDash([px(8), px(5)]);
      g.strokeRect(b[0], -b[3], b[2] - b[0], b[3] - b[1]);
      g.setLineDash([]);
      g.strokeStyle = "rgba(216, 178, 106, 0.25)";
      g.lineWidth = px(5);
      g.strokeRect(b[0] - px(4), -b[3] - px(4), b[2] - b[0] + px(8), b[3] - b[1] + px(8));
    });

    mark("lines");
    // labels, banners and badges go to their own layer so compose() can put them above highlight/hover strokes
    g = layer.lctx;
    toScreen();
    g.clearRect(0, 0, lw, lh);
    const placed = [];
    // city banners drawn (normalised names + box): a province or region label of the same name next to one is a repeat
    const banners = [];
    const bannerNear = (name, r, d) => {
      const keys = normName(name).split("/");
      return banners.some((b) => keys.includes(b.name) && b.r.x0 < r.x1 + d && b.r.x1 > r.x0 - d && b.r.y0 < r.y1 + d && b.r.y1 > r.y0 - d);
    };
    // the free gap between the panels in layer coords (a side that reaches the screen edge stays open)
    const gap = M.fitRect(), tol = 24;
    const gx0 = gap.x > tol ? gap.x + mx : -Infinity, gx1 = gap.x + gap.w < W - tol ? gap.x + gap.w + mx : Infinity;
    const gy0 = gap.y > tol ? gap.y + my : -Infinity, gy1 = gap.y + gap.h < H - tol ? gap.y + gap.h + my : Infinity;
    const inGap = (b) => {
      // only the part on screen now counts: a box wholly in the margin may be panned into view later
      const x0 = Math.max(b.x0, mx), x1 = Math.min(b.x1, mx + W), y0 = Math.max(b.y0, my), y1 = Math.min(b.y1, my + H);
      return x0 >= x1 || y0 >= y1 || (x0 >= gx0 && x1 <= gx1 && y0 >= gy0 && y1 <= gy1);
    };
    // inset frames (plus their glow): neighbour and sea labels keep off them; cities and provinces inside may not
    const insetBoxes = insets.filter((ins) => ins.box).map(({ box: b }) => ({ x0: b[0] * s + ox - 7, y0: -b[3] * s + oy - 7, x1: b[2] * s + ox + 7, y1: -b[1] * s + oy + 7 }));
    // a folded side panel keeps its header tab over the map, inside the gap (the Inspector, top right): wonder names
    // keep off it, and so do the neighbour, sea and region labels («Aquí hay franceses» at 1280)
    const tabs = Array.from(document.querySelectorAll(".panel.collapsed"), (e) => e.getBoundingClientRect())
      .filter((r) => r.width && r.height && r.right > 0 && r.left < W && r.bottom > 0 && r.top < H)
      .map((r) => ({ x0: r.left + mx - 4, y0: r.top + my - 4, x1: r.right + mx + 4, y1: r.bottom + my + 4 }));
    insetBoxes.push(...tabs);
    // labels: insets, neighbours, seas
    insets.forEach((ins) => {
      const b = ins.box;
      if (!b) return;
      let x = b[0] * s + ox + 8, y = -b[3] * s + oy - 8;
      const fs = Math.round(Math.max(12, Math.min(20, hexPx * 2.4)));
      g.font = `${fs}px ${FONT_DISP}`;
      g.textAlign = "left"; g.textBaseline = "bottom";
      const txt = ins.label || ins.id;
      if (x < mx || y - fs < my || x + g.measureText(txt).width > mx + W || y > my + H) {
        // close up the title is off screen: repeat it inside the box, in the corner of the part left in view
        const vx0 = Math.max(b[0] * s + ox, gap.x + mx), vy0 = Math.max(-b[3] * s + oy, gap.y + my);
        const vx1 = Math.min(b[2] * s + ox, gap.x + gap.w + mx), vy1 = Math.min(-b[1] * s + oy, gap.y + gap.h + my);
        if (vx1 - vx0 > 60 && vy1 - vy0 > fs + 16) { x = vx0 + 8; y = vy0 + 8 + fs; }
      }
      textHalo(g, txt, x, y, "#f1d595", "rgba(5,10,16,0.9)", 3);
      // reserve the title first: on portrait phones the box sits over Morocco and its label must move
      placed.push({ x0: x - 3, y0: y - fs - 2, x1: x + g.measureText(txt).width + 3, y1: y + 2 });
    });
    // label spots away from the anchor must stay on that neighbour's land
    const onNb = (nbh, cx, cy) => layer.ctx.isPointInPath(nbh.path, cx * dpr, cy * dpr);
    // tiny neighbours (Andorra, Gibraltar: label point from the bbox fallback) go after the cities, only where free
    const drawNbLabel = (nbh, tiny) => {
      if (!nbh.at) return;
      let x = nbh.at[0] * s + ox, y = nbh.at[1] * s + oy;
      const big = nbh.name === "Portugal";
      const fs = tiny ? Math.round(Math.max(10, Math.min(14, hexPx * 1.6))) : Math.round(Math.max(11, Math.min(big ? 22 : 18, hexPx * (big ? 3.2 : 2.6))));
      if (tiny) {
        // full joke label if it fits, else the bare name; a few spots around the point
        g.font = `italic ${fs}px ${FONT_DISP_I}`;
        g.textAlign = "center"; g.textBaseline = "middle";
        for (const txt of nbh.label && nbh.label !== nbh.name ? [nbh.label, nbh.name] : [nbh.name]) {
          const w = g.measureText(txt).width;
          for (const [dx, dy] of [[0, 0], [0, -fs * 1.3], [0, fs * 1.3], [w / 2 + 12, 0], [-w / 2 - 12, 0], [0, fs * 2.4], [w / 2 + 12, fs * 1.3], [-w / 2 - 12, fs * 1.3]]) {
            const cx = x + dx, cy = y + dy;
            const r = { x0: cx - w / 2 - 3, y0: cy - fs * 0.7, x1: cx + w / 2 + 3, y1: cy + fs * 0.7 };
            if (collides(placed, r) || collides(insetBoxes, r)) continue;
            placed.push(r);
            textHalo(g, txt, cx, cy, "rgba(225,215,195,0.8)", "rgba(5,10,16,0.75)", 3);
            return;
          }
        }
        return;
      }
      g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `${Math.round(fs * 0.7)}px ${FONT_SC}`;
      let half = g.measureText(nbh.name.toUpperCase()).width / 2 + nbh.name.length;
      if (nbh.label && nbh.label !== nbh.name) {
        g.font = `italic ${fs}px ${FONT_DISP_I}`;
        half = Math.max(half, g.measureText(nbh.label).width / 2);
      } else {
        g.font = `${fs}px ${FONT_SC}`;
        half = Math.max(half, g.measureText(nbh.name.toUpperCase()).width / 2 + nbh.name.length);
      }
      // reserve only the text's own box, so a big neighbour label does not hide Madrid or Zaragoza;
      // if the inset (or an earlier label) is on the anchor, nudge it around on its own land, else skip it
      const box = (cx, cy) => ({ x0: cx - half - 4, y0: cy - fs * 1.3, x1: cx + half + 4, y1: cy + (big ? fs * 2.2 : fs * 0.8) });
      let rect = null;
      for (const [dx, dy] of [[0, 0], [0, -fs * 1.2], [0, fs * 1.2], [0, -fs * 2.4], [0, fs * 2.4], [half, 0], [-half, 0], [half, -fs * 1.2], [-half, -fs * 1.2], [half, fs * 1.2], [-half, fs * 1.2]]) {
        const r = box(x + dx, y + dy);
        if (collides(placed, r) || collides(insetBoxes, r)) continue;
        if ((dx || dy) && !onNb(nbh, x + dx, y + dy)) continue;
        rect = r; x += dx; y += dy; break;
      }
      if (!rect) return;
      placed.push(rect);
      g.font = `${Math.round(fs * 0.7)}px ${FONT_SC}`;
      g.fillStyle = "rgba(200,195,180,0.5)";
      if (nbh.label && nbh.label !== nbh.name) {
        letterSpaced(g, nbh.name.toUpperCase(), x, y - fs * 0.85, 2);
        g.font = `italic ${fs}px ${FONT_DISP_I}`;
        g.fillStyle = big ? "rgba(225, 190, 130, 0.75)" : "rgba(210,205,190,0.55)";
        g.fillText(nbh.label, x, y + fs * 0.2);
        if (big) { g.font = `${Math.round(fs * 1.3)}px ${EMOJI}`; g.globalAlpha = 0.8; g.fillText("🐉", x, y + fs * 1.5); g.globalAlpha = 1; }
      } else {
        g.font = `${fs}px ${FONT_SC}`;
        letterSpaced(g, nbh.name.toUpperCase(), x, y, 2);
      }
    };
    const isTiny = (nbh) => nbh.at && nbh.at[2] === 0;
    P.neighbors.forEach((nbh) => { if (!isTiny(nbh)) drawNbLabel(nbh, false); });

    mark("labels");
    // resources (close zoom)
    if (showRes && hexPx >= 20 && cols.resource) {
      const rEnum = enums.resource || [];
      g.font = `${Math.round(hexPx * 0.5)}px ${EMOJI}`; // grows with the hex, filling its disc
      g.textAlign = "center"; g.textBaseline = "middle";
      forVisible(ox, oy, s, lw, lh, (i, sx, sy) => {
        const ri = cols.resource[i];
        if (ri == null || cityByHex.has(i) || wonderByHex.has(i)) return;
        const name = rEnum[ri];
        const ic = U.RESOURCE_ICONS[name] || "◆";
        g.fillStyle = "rgba(10,15,20,0.45)";
        g.beginPath(); g.arc(sx, sy + hexPx * 0.28, hexPx * 0.34, 0, 7); g.fill();
        g.fillStyle = "#fff";
        g.fillText(ic, sx, sy + hexPx * 0.3);
      });
    }

    mark("res");
    // cities & wonders with declutter
    const tierMin = (t) => (t <= 2 ? 0 : t === 3 ? 7 : 13);
    // inset (Canarias) at low zoom: short names, banners prefer the sea and keep clear of the other capital's dot
    const SHORT = { "Las Palmas de Gran Canaria": "Las Palmas", "Santa Cruz de Tenerife": "S/C de Tenerife" };
    const inInset = (c) => hexPx < 8 && insets.some((ins) => ins.box && c.x >= ins.box[0] && c.x <= ins.box[2] && c.y >= ins.box[1] && c.y <= ins.box[3]);
    const insetMarks = cities.filter((c) => c.tier <= 2 && inInset(c)).map((c) => {
      const x = c.x * s + ox, y = -c.y * s + oy, mr = (c.tier === 1 ? 5.5 : 4.5) + 1;
      return { id: c.id, x0: x - mr, y0: y - mr, x1: x + mr, y1: y + mr };
    });
    const landScore = (r) => {
      // sample every ~3 px: at the national view an island is only a few pixels wide
      let k = 0;
      const na = Math.max(2, Math.ceil((r.x1 - r.x0) / 3)), nb2 = Math.max(2, Math.ceil((r.y1 - r.y0) / 3));
      for (let a = 0; a < na; a++) for (let b = 0; b < nb2; b++) {
        if (M.hexAt(r.x0 + ((a + 0.5) / na) * (r.x1 - r.x0) - mx, r.y0 + ((b + 0.5) / nb2) * (r.y1 - r.y0) - my) >= 0) k++;
      }
      return k;
    };
    const drawCity = (c) => {
      const sx = c.x * s + ox, sy = -c.y * s + oy;
      if (sx < -100 || sx > lw + 100 || sy < -40 || sy > lh + 40) return;
      // banners shrink a little at the national view so the six big cities fit together
      const fs = (c.tier === 1 ? 16 : c.tier === 2 ? 13.5 : c.tier === 3 ? 12.5 : 11.5) * (W < 720 ? 0.85 : 1) * Math.max(0.78, Math.min(1, hexPx / 2.6));
      const font = `${c.tier <= 2 ? 800 : 700} ${fs}px ${FONT_SC}`;
      g.font = font;
      const inset = inInset(c);
      const label = inset ? c.short || SHORT[c.name] || c.name : c.name;
      const tw = g.measureText(label).width;
      const showPop = c.tier <= 2 && hexPx >= 5;
      const popTxt = showPop ? U.fmtShort(c.pop) : "";
      g.font = `500 ${fs - 3}px ${FONT_SC}`;
      const pw = showPop ? g.measureText(popTxt).width + 8 : 0;
      const bw = tw + pw + 16, bh = fs + 8;
      const markerR = c.tier === 1 ? 5.5 : c.tier === 2 ? 4.5 : 3.5;
      // placement candidates: above the marker; big cities also try below, right and left (Zaragoza vs Madrid)
      const cands = [["up", sx - bw / 2, sy - markerR - 4 - bh]];
      if (c.tier <= 2) {
        const up = sy - markerR - 4 - bh, dn = sy + markerR + 4;
        cands.push(["down", sx - bw / 2, dn], ["right", sx + markerR + 5, sy - bh / 2], ["left", sx - markerR - 5 - bw, sy - bh / 2],
          ["up", sx - bw + 10, up], ["up", sx - 10, up], ["down", sx - bw + 10, dn], ["down", sx - 10, dn]);
      }
      let side = null, bx = 0, by = 0, rect = null;
      // a marker must not land on an earlier banner (Santa Cruz's dot inside "Las Palmas de Gran Canaria")
      const mRect = { x0: sx - markerR - 1, y0: sy - markerR - 1, x1: sx + markerR + 1, y1: sy + markerR + 1 };
      if (collides(placed, mRect)) return;
      const others = inset ? insetMarks.filter((m) => m.id !== c.id) : null;
      let bestLand = Infinity;
      for (const [sd, cx0, cy] of cands) {
        // keep banners of on-screen cities inside the screen (Santiago at the edge on phones)
        const cx = sx >= mx && sx <= mx + W ? Math.max(mx + 4, Math.min(cx0, mx + W - bw - 4)) : cx0;
        // the banner (plus its pointer) is what must not overlap; the small marker dot may
        const r = { x0: cx - 1, y0: cy - 1, x1: cx + bw + 1, y1: cy + bh + 1 };
        if (sd === "up") r.y1 = cy + bh; // the 4 px pointer may tuck in
        if (collides(placed, r)) continue;
        if (!inset) { side = sd; bx = cx; by = cy; rect = r; break; }
        if (collides(others, r)) continue;
        const land = landScore(r);
        if (land < bestLand) { bestLand = land; side = sd; bx = cx; by = cy; rect = r; }
      }
      if (!side) {
        // still show a dot for big ones
        if (c.tier <= 3) { g.fillStyle = "#f1d595"; g.beginPath(); g.arc(sx, sy, 2.2, 0, 7); g.fill(); }
        return;
      }
      placed.push(rect, mRect);
      for (const nm of normName(label === c.name ? c.name : c.name + "/" + label).split("/")) banners.push({ name: nm, r: rect });
      // marker
      g.beginPath(); g.arc(sx, sy, markerR + 1.5, 0, 7); g.fillStyle = "rgba(5,8,12,0.85)"; g.fill();
      g.beginPath(); g.arc(sx, sy, markerR, 0, 7);
      g.fillStyle = c.capital === "estado" ? "#ffd36b" : c.capital ? "#e9c27a" : "#d8d2c2"; g.fill();
      // banner
      const hue = U.hashHue(c.ccaa || c.prov || "x");
      roundRect(g, bx, by, bw, bh, 4);
      g.fillStyle = "rgba(12, 17, 25, 0.9)"; g.fill();
      g.lineWidth = c.tier <= 2 ? 1.3 : 1;
      g.strokeStyle = c.tier <= 2 ? "rgba(241, 213, 149, 0.8)" : "rgba(216, 178, 106, 0.45)"; g.stroke();
      g.fillStyle = `hsl(${hue} 55% 55%)`;
      g.fillRect(bx + 1, by + 1, 4, bh - 2);
      // pointer
      g.beginPath();
      if (side === "down") { g.moveTo(sx - 4, by); g.lineTo(sx + 4, by); g.lineTo(sx, by - 4); }
      else if (side === "right") { g.moveTo(bx, sy - 4); g.lineTo(bx, sy + 4); g.lineTo(bx - 4, sy); }
      else if (side === "left") { g.moveTo(bx + bw, sy - 4); g.lineTo(bx + bw, sy + 4); g.lineTo(bx + bw + 4, sy); }
      else { g.moveTo(sx - 4, by + bh); g.lineTo(sx + 4, by + bh); g.lineTo(sx, by + bh + 4); }
      g.closePath();
      g.fillStyle = "rgba(12, 17, 25, 0.9)"; g.fill();
      g.textAlign = "left"; g.textBaseline = "middle";
      g.font = font;
      g.fillStyle = c.tier <= 2 ? "#f6e6c0" : "#e8dcc2";
      let tx = bx + 9;
      if (c.capital) {
        g.fillStyle = c.capital === "estado" ? "#ffd36b" : "#f1d595";
      }
      g.fillText(label, tx, by + bh / 2 + 0.5);
      if (showPop) {
        g.font = `500 ${fs - 3}px ${FONT_SC}`;
        g.fillStyle = "rgba(200, 190, 165, 0.8)";
        g.fillText(popTxt, tx + tw + 7, by + bh / 2 + 1);
      }
      layer.hits.push({ kind: "city", id: c.id, x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: rect.y1, hex: c.hex },
        { kind: "city", id: c.id, x0: sx - markerR - 3, y0: sy - markerR - 3, x1: sx + markerR + 3, y1: sy + markerR + 3, hex: c.hex, marker: true });
    };
    const drawWonder = (w) => {
      const sx = w.x * s + ox, sy = -w.y * s + oy;
      if (sx < -40 || sx > lw + 40 || sy < -40 || sy > lh + 40) return;
      const r = hexPx >= 16 ? 13 : 10.5;
      // offset from its own hex only when a city marker sits on that hex; otherwise try a few nearby spots
      const onCity = cityByHex.has(w.hex);
      const showName = hexPx >= 22;
      const name = wonderName.get(w) || w.name;
      let nameW = 0;
      if (showName) { g.font = `600 12px ${FONT_SC}`; nameW = g.measureText(name).width; }
      const offs = onCity ? [[r + 6, r * 0.4], [r + 6, r * 1.6], [r + 6, -r * 1.2]] : [[0, 0], [0, r * 2.2], [0, -r * 2.2]];
      let cx = 0, cy = 0, rect = null, named = false;
      for (const [dx, dy] of offs) {
        const x = sx + dx, y = sy + dy;
        // a name that would run under a panel is left out (the icon still shows)
        const nbox = { x0: x + r + 3, y0: y - 9, x1: x + r + 6 + nameW, y1: y + 9 };
        const nm = showName && inGap(nbox) && !collides(tabs, nbox);
        const rc = { x0: x - r - 1, y0: y - r - 1, x1: nm ? x + r + 6 + nameW : x + r + 1, y1: y + r + 1 };
        if (!collides(placed, rc)) { cx = x; cy = y; rect = rc; named = nm; break; }
      }
      if (!rect) return;
      placed.push(rect);
      g.beginPath(); g.arc(cx, cy, r + 2, 0, 7); g.fillStyle = "rgba(5,8,12,0.8)"; g.fill();
      g.beginPath(); g.arc(cx, cy, r, 0, 7);
      const kc = { cultural: "#7b4fa8", natural: "#2f7a52", moderna: "#2f6c9a", meme: "#a8573a" }[w.kind] || "#555";
      g.fillStyle = kc; g.fill();
      g.lineWidth = 1.6; g.strokeStyle = "#f1d595"; g.stroke();
      g.font = `${Math.round(r * 1.15)}px ${EMOJI}`;
      g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff";
      g.fillText(U.WONDER_ICONS[w.kind] || "★", cx, cy + 1);
      if (named) {
        g.font = `600 12px ${FONT_SC}`; g.textAlign = "left";
        textHalo(g, name, cx + r + 5, cy, "#f1d595", "rgba(5,10,16,0.92)", 3);
      }
      layer.hits.push({ kind: "wonder", id: w.id, x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: rect.y1, hex: w.hex });
    };
    // at the national view only the big ones and regional capitals get a banner; the rest appear as you zoom
    // provincial capitals show from tier-3 zoom even when small (Soria, Teruel)
    const vis = (c) => hexPx >= tierMin(c.capital ? Math.min(c.tier, 3) : c.tier) && (c.tier !== 2 || hexPx >= 2.4 || c.pop >= 300000 || c.capital === "ccaa" || c.capital === "estado");
    // capitals first, then the rest of the cities; wonders last so they never hide a city name
    cities.filter((c) => c.tier <= 2 && (c.tier === 1 || c.capital) && vis(c)).forEach(drawCity);
    cities.filter((c) => c.tier > 2 && c.capital && vis(c)).forEach(drawCity);
    cities.filter((c) => c.tier === 2 && !c.capital && vis(c)).forEach(drawCity);
    if (hexPx >= 3) P.neighbors.forEach((nbh) => { if (isTiny(nbh)) drawNbLabel(nbh, true); });
    cities.filter((c) => c.tier > 2 && !c.capital && vis(c)).forEach(drawCity);
    if (hexPx >= 6) wonders.forEach(drawWonder);
    // region names at the national view, after the banners and only where free; the province names take over at 5.5 px
    if (hexPx >= 2 && hexPx < 5.5) {
      // 13 px, widely spaced; one step down, smaller and tighter, below 3.5 px (laptops), where the northern regions are
      // too narrow for 13 px, and for a name that does not fit its region at 13 (Cantabria, País Vasco at 1440).
      // Only these two sizes: a new size mid-zoom costs a glyph re-raster
      const SIZES = hexPx < 3.5 ? [[12, 1]] : [[13, 3], [12, 1]], fs = SIZES[0][0];
      g.textAlign = "center"; g.textBaseline = "middle";
      g.lineJoin = "round"; g.lineWidth = 3;
      g.fillStyle = lensOn ? "rgba(255, 255, 255, 0.72)" : "rgba(244, 232, 200, 0.82)";
      g.strokeStyle = "rgba(10, 12, 16, 0.7)"; // the halo carries the parchment over the yellow of farmland
      const inInsetBox = (h) => h != null && insets.some((ins) => ins.box && cols.x[h] >= ins.box[0] && cols.x[h] <= ins.box[2] && cols.y[h] >= ins.box[1] && cols.y[h] <= ins.box[3]);
      let curFs = 0; // setting the font costs; only when the size changes
      const font = (fs) => { if (fs !== curFs) { g.font = `${fs}px ${FONT_DISP}`; curFs = fs; } };
      // a name in one size: its lines, their widths and the line height
      const form =(lines, [fs, sp]) => { font(fs); const ws = lines.map((t) => g.measureText(t).width + t.length * sp); return { lines, fs, sp, ws, w: Math.max(...ws), lh: fs * 1.15 }; };
      // the name sits on its own region's land, ends included («Galicia» not out in the Atlantic, «Comunitat Valenciana»
      // not from La Mancha to the sea): checked along the middle of each line, every half hex, from 6 px inside each
      // end; those last px (less than a letter) may lean over a neighbour, never over the sea. A region with no land
      // border (Baleares, Ceuta, Melilla) may run out over the sea, as long as the name crosses its own land, never
      // onto another region
      const step = Math.max(2, hexPx * 0.8);
      const onOwn = ({ lines, ws, lh }, x, y, cc) => {
        const coast = bordered.has(cc);
        let own = coast;
        for (let k = 0; k < lines.length; k++) {
          const ym = y + (k - (lines.length - 1) / 2) * lh - my, half = ws[k] / 2, hc = M.hexAt(x - mx, ym);
          if (hc < 0 ? coast : cols.ccaa[hc] !== cc) return false; // the middle first: most spots fail there
          if (coast && (M.hexAt(x - half + 2 - mx, ym) < 0 || M.hexAt(x + half - 2 - mx, ym) < 0)) return false;
          const a = x - half + 6 - mx, b = x + half - 6 - mx, ns = Math.max(2, Math.ceil((b - a) / step));
          for (let j = 0; j <= ns; j++) {
            const h = M.hexAt(a + (b - a) * (j < 2 ? j : (j - 1) / ns), ym); // the two ends first
            if (h < 0 ? coast : cols.ccaa[h] !== cc) return false;
            if (h >= 0) own = true;
          }
        }
        return own;
      };
      // names with a space or hyphen may also go on two lines, split at the one nearest the middle
      const twoLines = (t) => {
        let best = -1;
        for (let k = 1; k < t.length - 1; k++) if ((t[k] === " " || t[k] === "-") && (best < 0 || Math.abs(k - t.length / 2) < Math.abs(best - t.length / 2))) best = k;
        return best < 0 ? null : [t.slice(0, t[best] === "-" ? best + 1 : best), t.slice(best + 1)];
      };
      // spots around the anchor on a fine, wide grid (the name must fit on its region between the banners), in eighths
      // of the name's width and in hex rows: the (first) line runs along the middle of a row of hexes, not on the zigzag
      // between two. Sorted once, nearest first for a name 80 px wide
      const OFFS = [], rowH = 1.5 * hexPx, row0 = Y[0] * s + oy, nr = Math.ceil((4 * fs) / rowH);
      for (let ux = -1.25; ux <= 1.25; ux += 0.125) for (let k = -nr; k <= nr; k++) OFFS.push([ux, k, (ux * 80) ** 2 + (k * rowH) ** 2]);
      OFFS.sort((a, b) => a[2] - b[2]);
      // a spot holds when the middle of the first line is on the region (not needed for the islands), the box is clear of
      // the banners and the whole name is on its land; (x, y) is the middle of the name, in layer px. Cheapest test first
      const fits = (cl, f, x, y) => {
        const { lines, w, lh } = f, h = lines.length * lh;
        if (cols.ccaa && bordered.has(cl.ccaa) && cols.ccaa[M.hexAt(x - mx, y - ((lines.length - 1) / 2) * lh - my)] !== cl.ccaa) return null;
        const r = { x0: x - w / 2 - 2, y0: y - h / 2, x1: x + w / 2 + 2, y1: y + h / 2 };
        if (collides(placed, r) || collides(insetBoxes, r)) return null;
        return !cols.ccaa || onOwn(f, x, y, cl.ccaa) ? r : null;
      };
      const put = (cl, txt, f, x, y, r) => {
        const { lines, lh } = f;
        placed.push(r);
        font(f.fs);
        lines.forEach((ln, k) => letterSpaced(g, ln, x, y + (k - (lines.length - 1) / 2) * lh, f.sp, true));
        regionSpot.set(cl.ccaa, { txt, lines, w: f.w, wx: (x - ox) / s, wy: (y - ((lines.length - 1) / 2) * lh - oy) / s });
      };
      // a name keeps the spot it had, pinned to the map, while that spot still holds: it does not hop about each time the
      // layer is redrawn mid-zoom. Those go first; the names whose spot no longer holds (or that have none) search again
      const todo = [];
      (geo.ccaaLabels || []).forEach((cl) => {
        let txt = cl.short || cl.name;
        if (!txt || inInsetBox(cl.hex)) return; // the Canarias box carries its own title
        const x0 = cl.x * s + ox, y0 = -cl.y * s + oy;
        // «Madrid», «Murcia»: the capital's banner already says it, so the region goes by its full name
        if (bannerNear(txt, { x0, y0, x1: x0, y1: y0 }, fs * 6)) { if (!cl.name || cl.name === txt) return; txt = cl.name; }
        const m = regionSpot.get(cl.ccaa);
        // in place it may change size: 13 px again when there is room, 12 px rather than move
        if (m && m.txt === txt) for (const z of SIZES) {
          const f = form(m.lines, z), x = m.wx * s + ox, y = m.wy * s + oy + ((m.lines.length - 1) / 2) * f.lh, r = fits(cl, f, x, y);
          if (r) { put(cl, txt, f, x, y, r); return; }
        }
        todo.push([cl, txt, x0, y0]);
      });
      todo.forEach(([cl, txt, x0, y0]) => {
        const forms = [[txt]], two = twoLines(txt);
        if (two) forms.push(two);
        // the first line goes on the anchor's row of hexes or k rows off it
        const snap = row0 + Math.round((y0 - row0) / rowH) * rowH;
        // a name pushed off its spot (a banner came) moves as little as it can: the same spots, nearest the old one first
        // (sorted once, by the width it had)
        const m = regionSpot.get(cl.ccaa);
        let offs = OFFS;
        if (m) {
          const ex = m.wx * s + ox - x0, ey = m.wy * s + oy - snap, d = OFFS.map(([ux, k]) => (ux * m.w - ex) ** 2 + (k * rowH - ey) ** 2);
          offs = OFFS.map((o, i) => i).sort((a, b) => d[a] - d[b]).map((i) => OFFS[i]);
        }
        for (const z of SIZES) for (const lines of forms) {
          const f = form(lines, z), w = f.w, l1 = ((lines.length - 1) / 2) * f.lh;
          // wider than its region's longest row of hexes (plus one, for a line between two rows): no spot can hold it
          if (bordered.has(cl.ccaa) && w - 12 > ((P.ccaaRun[cl.ccaa] || 0) + 1) * SQ3 * hexPx) continue;
          for (const [ux, k] of offs) {
            const x = x0 + ux * w, y = snap + l1 + k * rowH, r = fits(cl, f, x, y);
            if (r) { put(cl, txt, f, x, y, r); return; }
          }
        }
      });
    }

    mark("cities");
    // province labels (mid zoom)
    if (hexPx >= 5.5 && hexPx <= 40) {
      g.textAlign = "center"; g.textBaseline = "middle";
      const fs = Math.round(Math.max(10, Math.min(15, hexPx * 1.2)));
      g.font = `700 ${fs}px ${FONT_SC}`;
      (geo.provLabels || []).forEach((pl) => {
        const x0 = pl.x * s + ox, y0 = -pl.y * s + oy;
        const txt = (pl.name || "").toUpperCase();
        const w = g.measureText(txt).width + txt.length * 1.5;
        // Ceuta, Melilla: the city banner of the same name right there already says it
        if (bannerNear(pl.name, { x0: x0 - w / 2, y0: y0 - fs / 2, x1: x0 + w / 2, y1: y0 + fs / 2 }, fs * 2)) return;
        // a small nudge up or down if a banner sits on the anchor (Illes Balears vs Llucmajor)
        let x = x0, y = y0, rect = null;
        for (const dy of [0, -fs * 1.6, fs * 1.6]) {
          const r = { x0: x0 - w / 2, y0: y0 + dy - fs / 2, x1: x0 + w / 2, y1: y0 + dy + fs / 2 };
          if (!collides(placed, r)) { rect = r; y = y0 + dy; break; }
        }
        if (!rect || bannerNear(pl.name, rect, fs * 2)) return;
        placed.push(rect);
        // island provinces anchor over the sea: light text there, dark text with a light halo on land
        const overSea = M.hexAt(x - mx, y - my) < 0;
        if (lensOn || overSea) { g.fillStyle = "rgba(255,255,255,0.6)"; g.strokeStyle = "rgba(0,0,0,0.5)"; }
        else { g.fillStyle = "rgba(40, 26, 12, 0.6)"; g.strokeStyle = "rgba(236, 226, 204, 0.55)"; }
        g.lineWidth = 2.5; g.lineJoin = "round";
        letterSpaced(g, txt, x, y, 1.5, true);
      });
    }
    // sea labels last, only where free
    (geo.seaLabels || []).forEach((sl) => {
      const x = sl.x * s + ox, y = -sl.y * s + oy;
      const fs = Math.round(Math.max(12, Math.min(22, hexPx * 2.8)));
      g.font = `italic ${fs}px ${FONT_DISP_I}`;
      g.textAlign = "center"; g.textBaseline = "middle";
      const w = g.measureText(sl.text).width + sl.text.length * 1.5;
      // try a few nearby spots before giving up (Cantábrico vs the northern banners, Alborán vs the Strait)
      for (const [ddx, ddy] of [[0, 0], [0, -40], [0, 40], [-70, 0], [70, 0], [0, -80], [0, 80], [-70, -40], [70, -40], [-70, 40], [70, 40]]) {
        const cx = x + ddx, cy = y + ddy;
        const rect = { x0: cx - w / 2, y0: cy - fs / 2, x1: cx + w / 2, y1: cy + fs / 2 };
        if (collides(placed, rect) || collides(insetBoxes, rect)) continue;
        // keep it in the sea: the text centre must not sit on a land hex
        if (M.hexAt(cx - mx, cy - my) >= 0) continue;
        if (ddx || ddy) { const bc = layer.ctx; if (P.neighbors.some((nbh) => bc.isPointInPath(nbh.path, cx * dpr, cy * dpr))) continue; }
        placed.push(rect);
        g.fillStyle = "rgba(150, 200, 220, 0.5)";
        letterSpaced(g, sl.text, cx, cy, 1.5);
        break;
      }
    });
    M._lastRenderMs = performance.now() - t0;
  }

  function forVisible(ox, oy, s, lw, lh, fn) {
    const m = R * s * 1.2;
    for (let i = 0; i < n; i++) {
      const sx = X[i] * s + ox, sy = Y[i] * s + oy;
      if (sx < -m || sx > lw + m || sy < -m || sy > lh + m) continue;
      fn(i, sx, sy);
    }
  }
  function drawVisibleHexOutlines(g, ox, oy, s, lw, lh) {
    // screen space, each shared edge once (E, NE, NW edges of every hex: corners at -30..30, -90..-30, -150..-90 deg)
    const r = R * s;
    const c = [];
    for (const a of [30, -30, -90, -150]) c.push([r * Math.cos((a * Math.PI) / 180), r * Math.sin((a * Math.PI) / 180)]);
    g.beginPath();
    forVisible(ox, oy, s, lw, lh, (i, sx, sy) => {
      g.moveTo(sx + c[0][0], sy + c[0][1]);
      g.lineTo(sx + c[1][0], sy + c[1][1]);
      g.lineTo(sx + c[2][0], sy + c[2][1]);
      g.lineTo(sx + c[3][0], sy + c[3][1]);
    });
    g.stroke();
  }
  function drawGlyphs(g, ox, oy, s, lw, lh, lensOn) {
    const hp = R * s;
    const mtn = new Path2D(), snow = new Path2D(), hill = new Path2D(), tree = new Path2D(), shadow = new Path2D();
    const terr = cols.terrain || [], cov = cols.cover || [];
    forVisible(ox, oy, s, lw, lh, (i, sx, sy) => {
      if (cityByHex.has(i)) return;
      const t = terr[i];
      const sz = hp * 0.42;
      if (t >= 2) {
        const h = sz * (t === 3 ? 1.25 : 1.0);
        const bx = sx - sz * 0.15, by = sy + sz * 0.45;
        mtn.moveTo(bx - sz, by); mtn.lineTo(bx, by - h * 1.25); mtn.lineTo(bx + sz, by); mtn.closePath();
        shadow.moveTo(bx, by - h * 1.25); shadow.lineTo(bx + sz, by); shadow.lineTo(bx + sz * 0.15, by); shadow.closePath();
        if (t === 3) { snow.moveTo(bx - sz * 0.36, by - h * 0.8); snow.lineTo(bx, by - h * 1.25); snow.lineTo(bx + sz * 0.36, by - h * 0.8); snow.closePath(); }
        const b2x = sx + sz * 0.7;
        mtn.moveTo(b2x - sz * 0.6, by); mtn.lineTo(b2x, by - h * 0.75); mtn.lineTo(b2x + sz * 0.55, by); mtn.closePath();
      } else if (t === 1) {
        const by = sy + sz * 0.3;
        hill.moveTo(sx - sz * 1.0, by); hill.quadraticCurveTo(sx - sz * 0.45, by - sz * 0.9, sx + sz * 0.1, by);
        hill.moveTo(sx - sz * 0.1, by + sz * 0.05); hill.quadraticCurveTo(sx + sz * 0.45, by - sz * 0.7, sx + sz * 1.0, by + sz * 0.05);
      } else if (cov[i] === 4 && hp >= 16) {
        for (const [dx, dy] of [[-0.45, 0.1], [0.35, -0.2], [0.2, 0.45]]) {
          const tx = sx + dx * hp, ty = sy + dy * hp, r = hp * 0.13;
          tree.moveTo(tx + r, ty); tree.arc(tx, ty, r, 0, 7);
        }
      }
    });
    g.lineJoin = "round";
    if (lensOn) {
      g.fillStyle = "rgba(0,0,0,0.18)"; g.fill(mtn);
      g.strokeStyle = "rgba(0,0,0,0.3)"; g.lineWidth = 1; g.stroke(mtn); g.stroke(hill);
      return;
    }
    g.fillStyle = "rgba(120, 100, 80, 0.85)"; g.fill(mtn);
    g.fillStyle = "rgba(50, 38, 28, 0.45)"; g.fill(shadow);
    g.strokeStyle = "rgba(45, 32, 20, 0.75)"; g.lineWidth = Math.max(1, hp * 0.05); g.stroke(mtn);
    g.fillStyle = "rgba(245, 248, 250, 0.95)"; g.fill(snow);
    g.strokeStyle = "rgba(70, 52, 30, 0.6)"; g.lineWidth = Math.max(1, hp * 0.07); g.stroke(hill);
    g.fillStyle = "rgba(25, 60, 32, 0.75)"; g.fill(tree);
  }

  /** lower case, no accents: «València» and «Valencia» are the same label */
  function normName(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); }
  /** wonder -> map name. UNESCO names run to 79 characters: the data's short form, else whole words up to 28 characters
   * and «…», with more words where that cut would read like another wonder's («Parque Nacional de Sierra…» ×3) */
  function shortNames(list) {
    const words = list.map((w) => w.name.split(" "));
    const m = words.map((ws, i) => { if (list[i].name.length <= 28) return ws.length; let k = 1; while (k < ws.length && ws.slice(0, k + 1).join(" ").length <= 27) k++; return k; });
    // a cut never ends on a particle («Ciudad vieja de Ávila e…»): it goes before the «…»
    const cut = (ws, k) => { while (k > 1 && /^(de|del|la|las|los|el|y|e|en|i)$/i.test(ws[k - 1])) k--; return ws.slice(0, k).join(" ").replace(/[\s,:;·–-]+$/, "") + "…"; };
    const label = (i) => list[i].short || (m[i] >= words[i].length ? list[i].name : cut(words[i], m[i]));
    for (let clash = true; clash; ) {
      clash = false;
      const seen = new Map();
      list.forEach((w, i) => { const t = label(i); seen.set(t, (seen.get(t) || []).concat(i)); });
      seen.forEach((ix) => { if (ix.length > 1) ix.forEach((i) => { if (!list[i].short && m[i] < words[i].length) { m[i]++; clash = true; } }); });
    }
    return new Map(list.map((w, i) => [w, label(i)]));
  }
  function collides(list, r) {
    for (let k = 0; k < list.length; k++) {
      const o = list[k];
      if (r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0) return true;
    }
    return false;
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  function textHalo(g, txt, x, y, fill, halo, w) {
    g.lineJoin = "round"; g.strokeStyle = halo; g.lineWidth = w; g.strokeText(txt, x, y);
    g.fillStyle = fill; g.fillText(txt, x, y);
  }
  function letterSpaced(g, txt, x, y, sp, stroke) {
    if ("letterSpacing" in g) {
      g.letterSpacing = sp + "px";
      if (stroke) g.strokeText(txt, x, y);
      g.fillText(txt, x, y);
      g.letterSpacing = "0px";
    } else {
      if (stroke) g.strokeText(txt, x, y);
      g.fillText(txt, x, y);
    }
  }

  // ---------------------------------------------------------------- compose + overlay
  function compose(now) {
    const L = layer;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dx = Math.round((view.ox - L.ox - L.mx) * dpr), dy = Math.round((view.oy - L.oy - L.my) * dpr);
    ctx.fillStyle = "#0a1826";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const k = view.s / L.s;
    const blit = (cv) => {
      if (k === 1) ctx.drawImage(cv, dx, dy);
      else {
        const ex = (view.ox - (L.ox + L.mx) * k) * dpr, ey = (view.oy - (L.oy + L.my) * k) * dpr;
        ctx.drawImage(cv, ex, ey, cv.width * k, cv.height * k);
      }
    };
    blit(L.canvas);
    const s = view.s;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * view.ox, dpr * view.oy);
    const px = (v) => v / s;
    // highlight
    if (hl && hl.path) {
      const age = Math.max(0, now - hl.t0); // set inside this same animation frame: its timestamp is older
      if (hl.veil) {
        // night-blue veil over everything outside; inside keeps its own colour, outlined in fine gold
        ctx.fillStyle = "rgba(8, 16, 28, 0.62)";
        ctx.fill(hl.veil);
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(255, 213, 107, 0.9)"; ctx.lineWidth = px(1.2); ctx.stroke(hl.edges);
      } else {
        ctx.fillStyle = "rgba(255, 214, 120, 0.22)";
        ctx.fill(hl.path);
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(10, 8, 4, 0.8)"; ctx.lineWidth = px(4.5); ctx.stroke(hl.edges);
        ctx.strokeStyle = "#ffd56b"; ctx.lineWidth = px(2.2); ctx.stroke(hl.edges);
      }
      if (hl.pulse && age < 2400) {
        const k = (age % 1200) / 1200;
        ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const sx = hl.cx * s + view.ox, sy = hl.cy * s + view.oy;
        ctx.beginPath(); ctx.arc(sx, sy, 10 + k * 60, 0, 7);
        ctx.strokeStyle = `rgba(255, 213, 107, ${0.8 * (1 - k)})`; ctx.lineWidth = 3; ctx.stroke();
        ctx.restore();
      }
    }
    // hovered municipality + hex
    if (hover >= 0) {
      const m = cols.muni ? cols.muni[hover] : null;
      const list = m != null ? muniHexes.get(m) : null;
      if (list && list.length > 1) {
        const p = new Path2D();
        for (const i of list) hexPoly(p, i, 1);
        ctx.fillStyle = "rgba(255,255,255,0.12)";
        ctx.fill(p);
      }
      const p = new Path2D();
      hexPoly(p, hover, 1);
      ctx.strokeStyle = "rgba(0,0,0,0.7)"; ctx.lineWidth = px(3.5); ctx.stroke(p);
      ctx.strokeStyle = "#fff6df"; ctx.lineWidth = px(1.6); ctx.stroke(p);
    }
    if (selected >= 0 && selected !== hover) {
      const p = new Path2D();
      hexPoly(p, selected, 1);
      ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = px(4.5); ctx.stroke(p);
      ctx.strokeStyle = "#ffd56b"; ctx.lineWidth = px(2); ctx.stroke(p);
    }
    // labels on top of the highlight / hover strokes
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    blit(L.lab);
  }

  M.setHover = function (i) { if (i !== hover) { hover = i; request(); } };
  M.setSelected = function (i) { selected = i; request(); };
  /** opts.veil: darken the land outside the list (instead of tinting the list) and outline the set in fine gold */
  M.setHighlight = function (list, pulse, opts) {
    if (!list || !list.length) { hl = null; request(); return; }
    const set = new Set(list), veiled = !!(opts && opts.veil);
    const path = new Path2D(), edges = new Path2D();
    let cx = 0, cy = 0;
    for (const i of set) {
      if (!veiled) hexPoly(path, i, 1.0); // the tint; a veiled set keeps its own colour
      cx += X[i]; cy += Y[i];
      for (let k = 0; k < 6; k++) { const j = nb[i * 6 + k]; if (j < 0 || !set.has(j)) edge(edges, i, k); }
    }
    let veil = null;
    if (veiled) {
      // one parse of cached SVG path data: building ~6,000 hexes call by call takes ~100 ms
      const d = hexOutlines(), parts = [];
      for (let i = 0; i < n; i++) if (!set.has(i)) parts.push(d[i]);
      veil = new Path2D(parts.join(""));
    }
    hl = { set, path, edges, veil, t0: performance.now(), pulse: !!pulse, cx: cx / set.size, cy: cy / set.size };
    request();
  };
  /** every hex outline as SVG path data (world coords, 1.02 like the land fill so no sliver shows), built once */
  let outlines = null;
  function hexOutlines() {
    if (outlines) return outlines;
    const c = [];
    for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (30 + 60 * k); c.push([R * 1.02 * Math.cos(a), R * 1.02 * Math.sin(a)]); }
    outlines = new Array(n);
    for (let i = 0; i < n; i++) {
      let s = "";
      for (let k = 0; k < 6; k++) s += (k ? "L" : "M") + Math.round(X[i] + c[k][0]) + " " + Math.round(Y[i] + c[k][1]);
      outlines[i] = s + "Z";
    }
    return outlines;
  }
  M.clearHighlight = () => { hl = null; request(); };

  // ---------------------------------------------------------------- hit testing
  M.hexAt = function (sx, sy) {
    const wx = (sx - view.ox) / view.s, wy = (sy - view.oy) / view.s;
    const x = wx, y = -wy;
    const [x0, y0] = M._axialOrigin;
    const rf = (y - y0) / (1.5 * R);
    const qf = (x - x0) / (R * SQ3) - rf / 2;
    // cube rounding
    let xq = qf, zq = rf, yq = -xq - zq;
    let rx = Math.round(xq), rz = Math.round(zq), ry = Math.round(yq);
    const dxq = Math.abs(rx - xq), dyq = Math.abs(ry - yq), dzq = Math.abs(rz - zq);
    if (dxq > dyq && dxq > dzq) rx = -ry - rz; else if (dyq <= dzq) rz = -rx - ry;
    const i = keyIndex.get(key(rx, rz));
    return i === undefined ? -1 : i;
  };
  M.hitLabel = function (sx, sy) {
    const L = layer;
    if (!L) return null;
    const lx = sx - (view.ox - L.ox - L.mx), ly = sy - (view.oy - L.oy - L.my);
    // markers first (a dot is the most precise target), then banners / wonders, latest drawn first
    let hit = null;
    for (let k = L.hits.length - 1; k >= 0; k--) {
      const h = L.hits[k];
      if (lx >= h.x0 && lx <= h.x1 && ly >= h.y0 && ly <= h.y1) { if (h.marker) return h; if (!hit) hit = h; }
    }
    return hit;
  };
  M.screenOf = function (i) { return { x: X[i] * view.s + view.ox, y: Y[i] * view.s + view.oy }; };

  // ---------------------------------------------------------------- input
  let lastPtr = null; // last mouse position over the canvas (null on touch / after leaving)
  function refreshHover() {
    // the map moved under a still mouse cursor (fly animation, wheel zoom): recompute the hovered hex
    if (!lastPtr) return;
    const i = M.hexAt(lastPtr.x, lastPtr.y);
    if (i !== hover) { M.setHover(i); emit("hover", i, lastPtr, null, undefined, M.hitLabel(lastPtr.x, lastPtr.y)); }
  }
  function attachInput() {
    const pts = new Map();
    let down = null, moved = false, pinch = null, lastUp = null;
    const rel = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
      const p = rel(e);
      pts.set(e.pointerId, p);
      anim = null; wz = null;
      if (pts.size === 1) { down = { x: p.x, y: p.y, ox: view.ox, oy: view.oy, t: performance.now(), type: e.pointerType }; moved = false; }
      if (pts.size === 2) {
        const [a, b] = Array.from(pts.values());
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, s: view.s, ox: view.ox, oy: view.oy };
        moved = true;
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      const p = rel(e);
      if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
      if (pinch && pts.size >= 2) {
        const [a, b] = Array.from(pts.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const f = d / Math.max(1, pinch.d);
        const s2 = Math.max(fitS * 0.55, Math.min(maxS(), pinch.s * f));
        const k = s2 / pinch.s;
        lastInput = performance.now();
        view.s = s2;
        view.ox = mx - (pinch.mx - pinch.ox) * k;
        view.oy = my - (pinch.my - pinch.oy) * k;
        request();
        return;
      }
      if (down && pts.size === 1) {
        const dx = p.x - down.x, dy = p.y - down.y;
        if (!moved && Math.hypot(dx, dy) > (down.type === "mouse" ? 4 : 8)) { moved = true; canvas.classList.add("dragging"); }
        if (moved) { lastInput = performance.now(); view.ox = down.ox + dx; view.oy = down.oy + dy; request(); }
        return;
      }
      lastPtr = e.pointerType === "mouse" ? p : null;
      if (e.pointerType === "mouse") {
        const i = M.hexAt(p.x, p.y);
        const lab = M.hitLabel(p.x, p.y);
        canvas.style.cursor = lab ? "pointer" : "";
        // fifth argument: the banner / wonder under the pointer (as M.hitLabel), or null
        if (i !== hover) { M.setHover(i); emit("hover", i, p, e, undefined, lab); }
        else emit("hover", i, p, e, true, lab);
      }
    });
    const end = (e) => {
      const p = rel(e);
      const wasDown = down && pts.has(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 1) { const q = Array.from(pts.values())[0]; down = { x: q.x, y: q.y, ox: view.ox, oy: view.oy, t: performance.now(), type: e.pointerType }; return; }
      canvas.classList.remove("dragging");
      const now = performance.now(), dbl = e.pointerType === "mouse" && lastUp && now - lastUp.t < 400 && Math.hypot(p.x - lastUp.x, p.y - lastUp.y) < 6;
      if (wasDown && !moved && e.type === "pointerup") lastUp = dbl ? null : { t: now, x: p.x, y: p.y };
      if (wasDown && !moved && e.type === "pointerup" && !dbl) {
        const lab = M.hitLabel(p.x, p.y);
        const i = lab ? lab.hex : M.hexAt(p.x, p.y);
        emit("click", i, lab, p, e);
      }
      down = null;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("pointerleave", (e) => { lastPtr = null; if (e.pointerType === "mouse" && !down) { M.setHover(-1); emit("hover", -1, null, e, undefined, null); } });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const p = rel(e);
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 400;
      const f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018));
      anim = null;
      lastInput = performance.now();
      if (!e.ctrlKey && Math.abs(dy) >= 30) {
        // a mouse-wheel notch: frame() eases toward the target (trackpad scroll and pinch stay direct)
        wz = { s: Math.max(fitS * 0.55, Math.min(maxS(), (wz ? wz.s : view.s) * f)), x: p.x, y: p.y, t: wz ? wz.t : 0 };
        request();
        if (e.pointerType !== "touch") lastPtr = p;
        return;
      }
      wz = null;
      const s2 = Math.max(fitS * 0.55, Math.min(maxS(), view.s * f));
      const k = s2 / view.s;
      view.s = s2;
      view.ox = p.x - (p.x - view.ox) * k;
      view.oy = p.y - (p.y - view.oy) * k;
      request();
      if (e.pointerType !== "touch") { lastPtr = p; requestAnimationFrame(refreshHover); }
    }, { passive: false });
    // double click zooms in at the pointer
    canvas.addEventListener("dblclick", (e) => { e.preventDefault(); const p = rel(e); M.zoomBy(2, p.x, p.y); });
    window.addEventListener("keydown", (e) => {
      const t = e.target;
      if (e.defaultPrevented || (t && (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || t.isContentEditable))) return;
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("#modal:not([hidden])")) return;
      // arrows also scroll lists: inside the explorer, city view or a panel they keep doing that
      const arrow = e.key.startsWith("Arrow") || e.key === "Home";
      if (arrow && t && t.closest && t.closest("#explorer, #cityView, .panel")) return;
      const st = 80, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const pan = (dx, dy) => { anim = null; lastInput = performance.now(); view.ox += dx; view.oy += dy; request(); refreshHover(); };
      // «0» / Inicio: back to the starting view, like ⌂ (not a move of the user's own)
      if (k === "0" || k === "Home") { if (arrow) e.preventDefault(); M.fit(true); return; }
      if (k === "+" || k === "=") M.zoomBy(1.5);
      else if (k === "-") M.zoomBy(1 / 1.5);
      else if (k === "ArrowLeft" || k === "a") pan(st, 0);
      else if (k === "ArrowRight" || k === "d") pan(-st, 0);
      else if (k === "ArrowUp" || k === "w") pan(0, st);
      else if (k === "ArrowDown" || k === "s") pan(0, -st);
      else return;
      if (arrow) e.preventDefault(); // no page scroll
      emit("moved");
    });
  }
})(window.T);
