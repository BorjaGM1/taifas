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
  let dragon = null; // Portugal's dragon as last drawn: [x, y] in the map's own px at scale 1, and its size in px

  let canvas, ctx, dpr = 1, W = 0, H = 0;
  let n = 0, R = 5773.5, cols, enums;
  let X, Y, nb, shadeLvl, muniHexes = new Map(), keyIndex = new Map();
  let axGrid = null; // the axial lookup as a flat array
  let reliefOrd = new Int32Array(0); // the hexes with relief, north to south: the order the sierras are drawn in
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
  let hexFill = []; // each hex's fill colour now (land use or lens): the hills and sierras drawn on it are filled with it
  let layer = null; // {canvas, ctx, s, ox, oy, mx, my, w, h, hits:[], towns: hex -> box of the town drawn on it}
  let layerDirty = true, rafId = 0, anim = null, lastInput = 0, settleT = 0;
  let coldMs = 0; // how long the last layer render at a new scale took
  M._touch = () => { lastInput = performance.now(); };
  let hover = -1, selected = -1;
  let hl = null; // {set, path, edges, veil, t0, pulse}
  let nullPattern = null, seaPattern = null;
  // switchable layers (M.layers / M.setLayer: ui/layers.js draws the switches, the link carries the ones off; «R» moves
  // «recursos»), all on to start. With every one off only the land is left: terrain, ink, towns, coast and neighbours
  const LAYERS = [["recursos", "Recursos"], ["maravillas", "Maravillas"], ["rios", "Ríos"], ["fronteras", "Fronteras"], ["carteles", "Carteles"], ["nombres", "Nombres"], ["caminos", "Caminos"]];
  const layerOn = {};
  LAYERS.forEach(([k]) => { layerOn[k] = true; });
  // resources by zoom (buildResources): the groups of touching hexes of one resource, biggest first, and the hexes shown from 20 px
  let resGroups = [], resShow = new Uint8Array(0);
  const resSprites = new Map(); // "name@dpr" -> the group icon, drawn once
  const nearBig = new Set(); // ids of the tier 3–4 cities within two hexes of a tier 1–2 one: from 11 to 30 px, a name with a halo, no box
  const wonderById = new Map();
  const sideMemo = { s: 0, at: new Map() }; // from 11 px, at one scale: city id -> the banner spot it took last (kept while it fits)
  // zoom cap (hex radius in px): with the ink drawing (land use, relief, towns) a hex holds up to 96 px
  const MAX_HEX_PX = 96;
  const maxS = () => MAX_HEX_PX / R;
  let wz = null; // wheel zoom in flight: {s: target scale, x, y: screen point kept fixed, t: last step}
  const regionSpot = new Map(); // region code -> {txt, lines, w, wx, wy}: where its name went last (width in px; world coords of the first line's middle)
  const regionMemo = []; // the last settled views' region names: [{W, H, s, ox, oy, sig: boxes around, out: names placed, spots: regionSpot then}]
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
    wonders.forEach((w) => { if (w.hex != null) wonderByHex.set(w.hex, w); wonderById.set(w.id, w); });
    wonderName = shortNames(wonders);
    buildResources(qa, ra);
    const okHex = (h) => Number.isInteger(h) && h >= 0 && h < n;
    const big = cities.filter((c) => c.tier <= 2 && okHex(c.hex));
    cities.forEach((c) => {
      if (c.tier >= 3 && okHex(c.hex) && big.some((b) => { const dq = qa[c.hex] - qa[b.hex], dr = ra[c.hex] - ra[b.hex]; return Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr) <= 4; })) nearBig.add(c.id);
    });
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

  /** resources by zoom. The touching hexes of one resource make a group. From 6 to 20 px each group shows one icon, on its
   * central hex (the one nearest the group's middle with no city or wonder), the biggest groups first where there is room.
   * From 20 px every hex shows its own, but solar and wind (hundreds of hexes, in rows) only one hex in three: those of the
   * central hex's class in the grid's 3-colouring ((q − r) mod 3), so no two shown touch and every group keeps one */
  function buildResources(qa, ra) {
    const res = cols.resource, rEnum = enums.resource || [];
    resShow = new Uint8Array(n); resGroups = [];
    if (!res) return;
    const seen = new Uint8Array(n), cls = (j) => (((qa[j] - ra[j]) % 3) + 3) % 3;
    for (let i = 0; i < n; i++) {
      if (res[i] == null || seen[i]) continue;
      const mem = [i];
      seen[i] = 1;
      for (let k = 0; k < mem.length; k++) for (let d = 0; d < 6; d++) {
        const j = nb[mem[k] * 6 + d];
        if (j >= 0 && !seen[j] && res[j] === res[i]) { seen[j] = 1; mem.push(j); }
      }
      let cx = 0, cy = 0, c = -1, bd = Infinity;
      for (const j of mem) { cx += X[j]; cy += Y[j]; }
      cx /= mem.length; cy /= mem.length;
      for (const j of mem) {
        if (cityByHex.has(j) || wonderByHex.has(j)) continue;
        const d = (X[j] - cx) ** 2 + (Y[j] - cy) ** 2;
        if (d < bd) { bd = d; c = j; }
      }
      const name = rEnum[res[i]], thin = name === "solar" || name === "eólica";
      for (const j of mem) if (!thin || c < 0 || cls(j) === cls(c)) resShow[j] = 1;
      if (c >= 0) resGroups.push({ hex: c, size: mem.length, name });
    }
    resGroups.sort((a, b) => b.size - a.size);
  }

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
    // the same lookup as a flat array (hexAt runs thousands of times per label pass: a Map of float keys is slow)
    let q0 = Infinity, r0 = Infinity, q1 = -Infinity, r1 = -Infinity;
    for (let i = 0; i < n; i++) { q0 = Math.min(q0, qa[i]); q1 = Math.max(q1, qa[i]); r0 = Math.min(r0, ra[i]); r1 = Math.max(r1, ra[i]); }
    axGrid = { q0, r0, w: q1 - q0 + 1, h: r1 - r0 + 1, a: new Int32Array((q1 - q0 + 1) * (r1 - r0 + 1)).fill(-1) };
    for (let i = 0; i < n; i++) axGrid.a[(ra[i] - r0) * axGrid.w + qa[i] - q0] = i;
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
    inkC = relC = null; // and so did their ink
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
    const terr = cols.terrain || [];
    reliefOrd = Int32Array.from({ length: n }, (_, i) => i).filter((i) => terr[i] >= 1).sort((a, b) => Y[a] - Y[b] || X[a] - X[b]);
    // roads, railways and the AVE (geo.roads, rail, ave: a key is missing when its download failed): chains of hexes, smoothed
    P.ways = {};
    for (const k of ["roads", "rail", "ave"]) P.ways[k] = (Array.isArray(geo[k]) ? geo[k] : []).map(wayOf).filter(Boolean);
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

  /** a chain of hex ids (geo.roads / rail / ave, each id a neighbour of the one before) as world points to draw, smoothed:
   * each inner point moves toward its two neighbours (1:2:1), twice, which irons out the zigzag a chain makes through the
   * centres of a pointy-top grid; the ends stay on their hex centres, where the chains of a junction meet. null if unusable */
  function wayOf(chain) {
    if (!Array.isArray(chain) || chain.length < 2) return null;
    const m = chain.length;
    let xs = new Float64Array(m), ys = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      const i = chain[k];
      if (!Number.isInteger(i) || i < 0 || i >= n) return null;
      xs[k] = X[i]; ys[k] = Y[i];
    }
    for (let pass = 0; pass < 2; pass++) {
      const x2 = xs.slice(), y2 = ys.slice();
      for (let k = 1; k < m - 1; k++) { x2[k] = (xs[k - 1] + 2 * xs[k] + xs[k + 1]) / 4; y2[k] = (ys[k - 1] + 2 * ys[k] + ys[k + 1]) / 4; }
      xs = x2; ys = y2;
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < m; k++) { x0 = Math.min(x0, xs[k]); x1 = Math.max(x1, xs[k]); y0 = Math.min(y0, ys[k]); y1 = Math.max(y1, ys[k]); }
    return { xs, ys, x0, y0, x1, y1 };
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
        if (c === null) { hexPoly(nullPath, i, 1.02); hasNull = true; hexFill[i] = "#4a4f57"; continue; }
      }
      hexFill[i] = c;
      let p = map.get(c);
      if (!p) map.set(c, (p = new Path2D()));
      hexPoly(p, i, 1.02);
    }
    groups = [];
    map.forEach((path, color) => groups.push({ color, path }));
    if (hasNull) groups.push({ color: "#4a4f57", path: nullPath, hatch: true });
    fillVer++; // the relief is filled with these colours: drawInk builds it again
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
  /** [{key, label, on}] of the switchable layers, in menu order */
  M.layers = () => LAYERS.map(([key, label]) => ({ key, label, on: layerOn[key] }));
  /** switch a layer (a key of M.layers) on or off; unknown keys are ignored */
  M.setLayer = function (key, on) {
    if (!Object.prototype.hasOwnProperty.call(layerOn, key) || layerOn[key] === !!on) return;
    layerOn[key] = !!on;
    request(true);
  };
  M.toggleResources = function () { M.setLayer("recursos", !layerOn.recursos); return layerOn.recursos; };
  /** jump (no animation) so data point (x, y) sits at the fit rect centre with hexes hexPx px wide; cancels any fly */
  M.setView = function (x, y, hexPx) {
    // capped before placing (clampView would cap it about another point: v=…,150 opened near Girona, not on Madrid)
    const fr = M.fitRect(), s = Math.min(maxS(), hexPx / R);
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
    // the factor the caps leave (animateTo caps the scale only: at the cap a «+» or a double click moved the map)
    f = Math.max(fitS * 0.55, Math.min(maxS(), view.s * f)) / view.s;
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
    kbStop();
    anim = { t0: performance.now(), dur, step(t) {
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const s = Math.exp(ls0 + (ls1 - ls0) * e);
      const wx = fw.x + (tw.x - fw.x) * e, wy = fw.y + (tw.y - fw.y) * e;
      view.s = s; view.ox = cxS - wx * s; view.oy = cyS - wy * s;
    } };
    // prefers-reduced-motion: no flight, straight to where it would end
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { anim.step(1); anim = null; refreshHover(); }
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
    if (kbMoving()) kbStep(now);
    clampView();
    const L = layer;
    const hard = layerDirty || !L || L.W !== W || L.H !== H;
    const soft = L && (L.s !== view.s || Math.abs(view.ox - L.ox) > L.mx || Math.abs(view.oy - L.oy) > L.my);
    // while the user is zooming/panning (or a fly animation runs) and renders are expensive, reuse the
    // previous layer bitmap scaled/translated and re-render once things settle
    // (a glide on the keys is not: it has no end in sight, so once out of the margin the picture is redrawn, whatever it costs)
    const busy = anim || wz || (now - lastInput < 140 && !kbMoving());
    // while the wheel eases, the cached picture is reused until the scale drifts 8 % from it (crisp again on settling)
    const drift = wz && L && Math.abs(Math.log(view.s / L.s)) < 0.08 && Math.abs(view.ox - L.ox) <= L.mx && Math.abs(view.oy - L.oy) <= L.my;
    // (a new scale costs what the last new scale did: at the same scale the ink is already built)
    const cost = L && L.s !== view.s ? coldMs : M._lastRenderMs || 0;
    if (hard || (soft && !(busy && (cost > 10 || drift)))) renderLayer();
    else if (soft) { clearTimeout(settleT); settleT = setTimeout(() => request(), 160); }
    compose(now);
    emit("view", view);
    if (anim || wz || kbMoving() || (hl && hl.pulse && now - hl.t0 < 2400)) request();
  }

  // keyboard pan: arrows and WASD held glide at about 600 px/s on each axis (two at once: a diagonal), easing in and out
  // in about 60 ms; a tap still moves about 80 px, gliding (a tap let go early keeps going while the distance it still owes
  // is more than the braking distance). held: key -> [dx, dy]; v: px/s; owe: px left of the taps on each axis
  const KEY_DIR = { ArrowLeft: [1, 0], a: [1, 0], ArrowRight: [-1, 0], d: [-1, 0], ArrowUp: [0, 1], w: [0, 1], ArrowDown: [0, -1], s: [0, -1] };
  const KB_V = 600, KB_TAU = 60, KB_TAP = 80;
  const kb = { held: new Map(), vx: 0, vy: 0, owex: 0, owey: 0, t: 0, fx: 0, fy: 0 };
  const kbStop = () => { kb.vx = kb.vy = kb.owex = kb.owey = kb.fx = kb.fy = 0; kb.t = 0; }; // a flight or a drag takes over a glide
  const kbMoving = () => kb.held.size > 0 || kb.vx !== 0 || kb.vy !== 0 || kb.owex !== 0 || kb.owey !== 0;
  function kbStep(now) {
    const dt = kb.t ? Math.min(64, Math.max(0, now - kb.t)) : 16.7;
    kb.t = now;
    if (kb.held.size && document.querySelector("#modal:not([hidden])")) kb.held.clear(); // the help opened over a held key
    let hx = 0, hy = 0;
    kb.held.forEach((d) => { hx += d[0]; hy += d[1]; });
    // what is owed and fits in the braking distance is left to the braking
    if (!hx && Math.abs(kb.owex) <= (Math.abs(kb.vx) * KB_TAU) / 1000 + 0.5) kb.owex = 0;
    if (!hy && Math.abs(kb.owey) <= (Math.abs(kb.vy) * KB_TAU) / 1000 + 0.5) kb.owey = 0;
    const f = 1 - Math.exp(-dt / KB_TAU);
    kb.vx += (Math.sign(hx || kb.owex) * KB_V - kb.vx) * f;
    kb.vy += (Math.sign(hy || kb.owey) * KB_V - kb.vy) * f;
    const dx = (kb.vx * dt) / 1000, dy = (kb.vy * dt) / 1000;
    const pay = (owe, d) => (owe > 0 ? Math.max(0, owe - Math.max(0, d)) : Math.min(0, owe - Math.min(0, d)));
    kb.owex = pay(kb.owex, dx); kb.owey = pay(kb.owey, dy);
    // whole pixels, like a drag (the rest waits for the next frame): back at a view, the cached picture lines up exactly
    kb.fx += dx; kb.fy += dy;
    const ix = Math.trunc(kb.fx), iy = Math.trunc(kb.fy);
    kb.fx -= ix; kb.fy -= iy;
    view.ox += ix; view.oy += iy;
    if (kb.held.size) anim = null; // steering beats a flight; a glide left over does not
    lastInput = now;
    if (!kb.held.size && !kb.owex && !kb.owey && Math.abs(kb.vx) < 4 && Math.abs(kb.vy) < 4) kbStop();
    refreshHover();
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
    const newScale = layer.s !== view.s;
    Object.assign(layer, { s: view.s, ox: view.ox, oy: view.oy, mx, my, w: lw, h: lh, W, H, hits: [], towns: new Map() });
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
    // ink: land use and relief, hex by hex
    if (hexPx >= 11) { toScreen(); drawInk(g, ox, oy, s, lw, lh, lensOn); toWorld(); }

    mark("glyphs");
    // rivers
    if (layerOn.rios) {
      g.strokeStyle = lensOn ? "rgba(120, 200, 255, 0.55)" : "#3f86b8";
      g.lineWidth = px(Math.max(1.2, Math.min(4, 1500 * s)));
      g.stroke(P.rivers);
      if (!lensOn && hexPx > 6) {
        g.strokeStyle = "rgba(170, 220, 245, 0.5)";
        g.lineWidth = px(Math.max(0.5, Math.min(1.5, 500 * s)));
        g.stroke(P.rivers);
      }
    }

    // borders
    g.lineCap = "round";
    if (layerOn.fronteras) {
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
    }

    // coastline
    g.strokeStyle = "rgba(6, 14, 22, 0.85)";
    g.lineWidth = px(1.4);
    g.stroke(P.coast);
    // in a lens the light inner line is stronger so land edges stay visible over dark bins
    g.strokeStyle = lensOn ? "rgba(235, 235, 235, 0.5)" : "rgba(235, 225, 190, 0.22)";
    g.lineWidth = px(lensOn ? 0.9 : 0.6);
    g.stroke(P.coast);

    // roofs and towns, over the rivers and borders; the roads and railways (from 10 px) between the two
    const ways = layerOn.caminos && hexPx >= 10 ? () => drawWays(g, ox, oy, s, lw, lh, lensOn) : null;
    if (hexPx >= 11) { toScreen(); drawTowns(g, ox, oy, s, lw, lh, lensOn, ways); toWorld(); }
    else if (ways) { toScreen(); ways(); toWorld(); }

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
    dragon = null;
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
    // labels: insets, neighbours, seas (and regions and provinces below): the «nombres» layer
    const names = layerOn.nombres;
    insets.forEach((ins) => {
      const b = ins.box;
      if (!b || !names) return;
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
      if (!nbh.at || !names) return;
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
        if (big) { g.font = `${Math.round(fs * 1.3)}px ${EMOJI}`; g.globalAlpha = 0.8; g.fillText("🐉", x, y + fs * 1.5); g.globalAlpha = 1; dragon = [(x - ox) / s, (y + fs * 1.5 - oy) / s, Math.round(fs * 1.3)]; }
      } else {
        g.font = `${fs}px ${FONT_SC}`;
        letterSpaced(g, nbh.name.toUpperCase(), x, y, 2);
      }
    };
    const isTiny = (nbh) => nbh.at && nbh.at[2] === 0;
    P.neighbors.forEach((nbh) => { if (!isTiny(nbh)) drawNbLabel(nbh, false); });

    mark("labels");
    // resources (close zoom: every hex's own, solar and wind thinned to one in three; from 6 px, one per group, below)
    if (layerOn.recursos && hexPx >= 20 && cols.resource) {
      const rEnum = enums.resource || [];
      g.font = `${Math.round(hexPx * 0.5)}px ${EMOJI}`; // grows with the hex, filling its disc
      g.textAlign = "center"; g.textBaseline = "middle";
      forVisible(ox, oy, s, lw, lh, (i, sx, sy) => {
        const ri = cols.resource[i];
        if (ri == null || !resShow[i] || cityByHex.has(i) || wonderByHex.has(i)) return;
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
    const held = []; // towns (from 14 px) of the cities already given a banner
    const townBoxes = hexPx >= 14 ? Array.from(layer.towns.values()) : [];
    const dots = [], dotsKeep = []; // the dots of big cities left without a banner: the sea names keep off them (dotsKeep: those no population may cover)
    const done = new Set(); // cities and wonders drawn (the open city's go first)
    const later = []; // the banners with population, painted once every city has its spot (drawCity)
    // from 11 px a big city's banner keeps the spot it took last at this scale while that spot still fits (no hopping from
    // side to side while panning near a panel or the edge)
    if (sideMemo.s !== s) { sideMemo.s = s; sideMemo.at.clear(); }
    const drawCity = (c) => {
      if (done.has(c)) return;
      done.add(c);
      const sx = c.x * s + ox, sy = -c.y * s + oy;
      if (sx < -100 || sx > lw + 100 || sy < -40 || sy > lh + 40) return;
      // banners shrink a little at the national view so the six big cities fit together
      const fs = (c.tier === 1 ? 16 : c.tier === 2 ? 13.5 : c.tier === 3 ? 12.5 : 11.5) * (W < 720 ? 0.85 : 1) * Math.max(0.78, Math.min(1, hexPx / 2.6));
      const font = `${c.tier <= 2 ? 800 : 700} ${fs}px ${FONT_SC}`;
      g.font = font;
      const inset = inInset(c);
      const label = inset ? c.short || SHORT[c.name] || c.name : c.name;
      const tw = g.measureText(label).width;
      // from 11 to 30 px a small town next to a big city is a name with a halo, without a box (urban areas: fewer boxes)
      const halo = c.tier >= 3 && hexPx >= 11 && hexPx <= 30 && nearBig.has(c.id);
      // population: the big six from the national view, the other big ones from 4 px. Below 11 px, where a banner is how a
      // city shows at all, it goes in once every city has its spot (see «later») and only where the wider banner still
      // fits: the figure never costs another city its banner. From 11 px (urban areas thinned) the banner carries it from
      // the start, and goes without it where it fits nowhere
      const popTxt = c.tier === 1 || (c.tier === 2 && hexPx >= 4) ? U.fmtShort(c.pop) : "";
      g.font = `500 ${fs - 3}px ${FONT_SC}`;
      const pw = popTxt ? g.measureText(popTxt).width + 8 : 0;
      const defer = pw > 0 && hexPx < 11;
      let showPop = pw > 0 && !defer;
      let bw = halo ? tw + 6 : tw + (showPop ? pw : 0) + 16;
      const bh = halo ? fs + 4 : fs + 8;
      const markerR = c.tier === 1 ? 5.5 : c.tier === 2 ? 4.5 : 3.5;
      // what the banner points at: the marker dot or, from 14 px, the town drawn on the city's hex (above its towers,
      // never across its houses)
      const town = hexPx >= 14 && layer.towns.get(c.hex);
      const ax = town ? (town.x0 + town.x1) / 2 : sx, ay = town ? (town.y0 + town.y1) / 2 : sy;
      const mt = town ? town.y0 - 1 : sy - markerR, mb = town ? town.y1 : sy + markerR, ml = town ? town.x0 : sx - markerR, mr = town ? town.x1 : sx + markerR;
      let side = null, bx = 0, by = 0, rect = null;
      // a marker must not land on an earlier banner (Santa Cruz's dot inside "Las Palmas de Gran Canaria")
      const mRect = { x0: sx - markerR - 1, y0: sy - markerR - 1, x1: sx + markerR + 1, y1: sy + markerR + 1 };
      if (collides(placed, mRect)) return;
      const others = inset ? insetMarks.filter((m) => m.id !== c.id) : null;
      // big ones first try the spots that hide no other town (over a tenth of its box: Barcelona's banner across L'Hospitalet
      // and Santa Coloma) and lie in the free gap (not under a panel, where Reus's would go), then any
      const avoid = town && c.tier <= 2 ? townBoxes.filter((t) => t !== town) : null;
      const hides = (r) => avoid.some((t) => Math.max(0, Math.min(r.x1, t.x1) - Math.max(r.x0, t.x0)) * Math.max(0, Math.min(r.y1, t.y1) - Math.max(r.y0, t.y0)) > 0.1 * (t.x1 - t.x0) * (t.y1 - t.y0));
      // a banner across the middle of another town reads as that town's name (Alcorcón's, a whole hex to the left, on Majadahonda)
      const onTown = (r) => avoid.some((t) => { const x = (t.x0 + t.x1) / 2, y = (t.y0 + t.y1) / 2; return x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1; });
      let took = -1, overDots = false;
      // a spot for a banner bw wide (sets side, bx, by, rect, took), trying the candidate «first» before the others
      const find = (first) => {
        // placement candidates: above the marker; big cities also try below, right and left (Zaragoza vs Madrid)
        const cands = [["up", ax - bw / 2, mt - (halo ? 1 : 4) - bh]];
        if (c.tier <= 2) {
          const up = mt - 4 - bh, dn = mb + 4;
          cands.push(["down", ax - bw / 2, dn], ["right", mr + 5, ay - bh / 2], ["left", ml - 5 - bw, ay - bh / 2],
            ["up", ax - bw + 10, up], ["up", ax - 10, up], ["down", ax - bw + 10, dn], ["down", ax - 10, dn]);
          // the big six with their population, also slid along above and below, the pointer still under it (Málaga's between
          // Cádiz's banner and Granada's dot)
          if (showPop && defer && c.tier === 1) for (let d = 4; d < bw / 2 - 10; d += 4) cands.push(["up", ax - bw / 2 - d, up], ["up", ax - bw / 2 + d, up], ["down", ax - bw / 2 - d, dn], ["down", ax - bw / 2 + d, dn]);
        }
        let bestLand = Infinity;
        const order = cands.map((_, k) => k);
        if (first > 0 && first < cands.length) { order.splice(first, 1); order.unshift(first); }
        // big ones with their town drawn: first the spots that hide no town, then those not across another town, then any
        for (let pass = avoid ? 0 : 2; pass < 3 && !side; pass++) for (const k of order) {
          const [sd, cx0, cy] = cands[k];
          // keep banners of on-screen cities inside the screen (Santiago at the edge on phones)
          const cx = sx >= mx && sx <= mx + W ? Math.max(mx + 4, Math.min(cx0, mx + W - bw - 4)) : cx0;
          // the banner (plus its pointer) is what must not overlap; the small marker dot may
          const r = { x0: cx - 1, y0: cy - 1, x1: cx + bw + 1, y1: cy + bh + 1 };
          if (sd === "up") r.y1 = cy + bh; // the 4 px pointer may tuck in
          if (collides(placed, r) || collides(held, r) || (!pass && (hides(r) || !inGap(r) || collides(tabs, r))) || (pass === 1 && onTown(r))) continue;
          // (pushed back inside the screen it must not land on its own town either)
          if (!pass && cx !== cx0 && town && collides([town], r)) continue;
          if (showPop && defer && collides(overDots ? dotsKeep : dots, r)) continue; // (nor the population over a dot left without a banner)
          if (!inset) { side = sd; bx = cx; by = cy; rect = r; took = k; break; }
          if (collides(others, r)) continue;
          const land = landScore(r);
          if (land < bestLand) { bestLand = land; side = sd; bx = cx; by = cy; rect = r; }
        }
      };
      // the spot it took last first (from 11 px, at this scale)
      const memo = !inset && hexPx >= 11 ? sideMemo.at.get(c.id) : undefined;
      find(memo);
      if (!side && showPop) { showPop = false; bw -= pw; find(memo); }
      if (took >= 0 && hexPx >= 11) sideMemo.at.set(c.id, took);
      if (!side) {
        // still show a dot for big ones
        if (c.tier <= 3 && hexPx < 14) { g.fillStyle = "#f1d595"; g.beginPath(); g.arc(sx, sy, 2.2, 0, 7); g.fill(); const d = { x0: sx - 3, y0: sy - 3, x1: sx + 3, y1: sy + 3 }; dots.push(d); if (c.tier <= 2 || c.capital) dotsKeep.push(d); }
        return;
      }
      placed.push(rect, mRect);
      if (town) held.push(town); // later banners keep off this town, as off a marker
      for (const nm of normName(label === c.name ? c.name : c.name + "/" + label).split("/")) banners.push({ name: nm, r: rect });
      // marker (from 14 px the town drawn on its hex takes its place; the click target stays)
      if (hexPx < 14) {
        g.beginPath(); g.arc(sx, sy, markerR + 1.5, 0, 7); g.fillStyle = "rgba(5,8,12,0.85)"; g.fill();
        g.beginPath(); g.arc(sx, sy, markerR, 0, 7);
        g.fillStyle = c.capital === "estado" ? "#ffd36b" : c.capital ? "#e9c27a" : "#d8d2c2"; g.fill();
      }
      if (halo) {
        g.font = font; g.textAlign = "left"; g.textBaseline = "middle";
        textHalo(g, label, bx + 3, by + bh / 2 + 0.5, c.capital ? (c.capital === "estado" ? "#ffd36b" : "#f1d595") : "#f3e8cc", "rgba(8, 12, 18, 0.88)", 3);
        layer.hits.push({ kind: "city", id: c.id, x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: rect.y1, hex: c.hex },
          { kind: "city", id: c.id, x0: sx - markerR - 3, y0: sy - markerR - 3, x1: sx + markerR + 3, y1: sy + markerR + 3, hex: c.hex, marker: true });
        return;
      }
      const box = rect; // in placed: the try with the population moves it
      const paint = () => {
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
        if (side === "down") { g.moveTo(ax - 4, by); g.lineTo(ax + 4, by); g.lineTo(ax, by - 4); }
        else if (side === "right") { g.moveTo(bx, ay - 4); g.lineTo(bx, ay + 4); g.lineTo(bx - 4, ay); }
        else if (side === "left") { g.moveTo(bx + bw, ay - 4); g.lineTo(bx + bw, ay + 4); g.lineTo(bx + bw + 4, ay); }
        else { g.moveTo(ax - 4, by + bh); g.lineTo(ax + 4, by + bh); g.lineTo(ax, by + bh + 4); }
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
      if (!defer) return paint();
      // the population, once every city has its spot: where the wider banner still fits, the spot it has first; else none
      later.push({ paint, fit: () => {
        if (showPop) return;
        const was = [side, bx, by, bw, { ...box }];
        Object.assign(box, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }); // out of its own way
        side = null; bw += pw; showPop = true;
        find(took);
        // the big six, where no spot keeps off every dot, may cover that of a small town (round Madrid each spot covers one of
        // its suburbs), never that of a capital or of a big city
        if (!side && c.tier === 1) { overDots = true; find(took); overDots = false; }
        if (side) Object.assign(box, rect);
        else { [side, bx, by, bw] = was; Object.assign(box, was[4]); showPop = false; }
        rect = box;
      } });
    };
    const drawWonder = (w) => {
      if (done.has(w)) return;
      done.add(w);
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
      // from 14 px a town is drawn on that hex: below it or right of its foot first, off its roofs
      const town = onCity && hexPx >= 14 && layer.towns.get(w.hex);
      if (town) offs.unshift([(town.x0 + town.x1) / 2 - sx, town.y1 + r + 3 - sy], [town.x1 + r + 3 - sx, town.y1 - r - sy]);
      let cx = 0, cy = 0, rect = null, named = false, nameLeft = false;
      // first a spot off every town drawn, name included (on its right or, off the towns, its left); then off them without
      // the name (the tip still gives it); else any free one
      for (let pass = townBoxes.length ? 0 : 2; pass < 3 && !rect; pass++) for (const [dx, dy] of offs) {
        const x = sx + dx, y = sy + dy;
        for (const left of pass === 0 ? [false, true] : [false]) {
          // a name that would run under a panel is left out (the icon still shows)
          const nbox = left ? { x0: x - r - 6 - nameW, y0: y - 9, x1: x - r - 3, y1: y + 9 } : { x0: x + r + 3, y0: y - 9, x1: x + r + 6 + nameW, y1: y + 9 };
          const nm = showName && pass !== 1 && inGap(nbox) && !collides(tabs, nbox);
          const rc = { x0: nm && left ? nbox.x0 : x - r - 1, y0: y - r - 1, x1: nm && !left ? nbox.x1 : x + r + 1, y1: y + r + 1 };
          if (!collides(placed, rc) && (pass === 2 || !collides(townBoxes, rc))) { cx = x; cy = y; rect = rc; named = nm; nameLeft = left; break; }
        }
        if (rect) break;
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
        g.font = `600 12px ${FONT_SC}`; g.textAlign = nameLeft ? "right" : "left";
        textHalo(g, name, nameLeft ? cx - r - 5 : cx + r + 5, cy, "#f1d595", "rgba(5,10,16,0.92)", 3);
      }
      layer.hits.push({ kind: "wonder", id: w.id, x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: rect.y1, hex: w.hex });
    };
    // at the national view only the big ones and regional capitals get a banner; the rest appear as you zoom
    // provincial capitals show from tier-3 zoom even when small (Soria, Teruel)
    const vis = (c) => hexPx >= tierMin(c.capital ? Math.min(c.tier, 3) : c.tier) && (c.tier !== 2 || hexPx >= 2.4 || c.pop >= 300000 || c.capital === "ccaa" || c.capital === "estado");
    // an open city (its sheet) goes first, its wonders right after it, before the banners round it (Barcelona's four)
    const S0 = T.app && T.app.S, open = S0 && S0.cityId ? cities.find((c) => c.id === S0.cityId) : null;
    layer.openCity = open ? open.id : null;
    const showCity = (c) => { if (layerOn.carteles && vis(c)) drawCity(c); };
    if (open) {
      showCity(open);
      if (hexPx >= 6 && layerOn.maravillas) (open.wonders || []).forEach((id) => { const w = wonderById.get(id); if (w) drawWonder(w); });
    }
    // capitals first, then the rest of the cities; wonders last so they never hide a city name
    cities.filter((c) => c.tier <= 2 && (c.tier === 1 || c.capital)).forEach(showCity);
    cities.filter((c) => c.tier > 2 && c.capital).forEach(showCity);
    cities.filter((c) => c.tier === 2 && !c.capital).forEach(showCity);
    if (hexPx >= 3) P.neighbors.forEach((nbh) => { if (isTiny(nbh)) drawNbLabel(nbh, true); });
    cities.filter((c) => c.tier > 2 && !c.capital).forEach(showCity);
    // the population, biggest first; twice: a banner moved for its figure may leave room for one tried before it (Huelva's
    // for Sevilla's)
    for (let k = 0; k < 2; k++) later.forEach((j) => j.fit());
    later.forEach((j) => j.paint());
    if (hexPx >= 6 && layerOn.maravillas) wonders.forEach(drawWonder);
    mark("banners");
    // region names at the national view, after the banners and only where free; the province names take over at 5.5 px
    if (names && hexPx >= 2 && hexPx < 5.5) {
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
      const rowH = 1.5 * hexPx, row0 = Y[0] * s + oy, nr = Math.ceil((4 * fs) / rowH);
      if (!P.offs || P.offs.rowH !== rowH || P.offs.nr !== nr) { // the same while the zoom stays (a pan)
        P.offs = [];
        for (let ux = -1.25; ux <= 1.25; ux += 0.125) for (let k = -nr; k <= nr; k++) P.offs.push([ux, k, (ux * 80) ** 2 + (k * rowH) ** 2]);
        P.offs.sort((a, b) => a[2] - b[2]);
        Object.assign(P.offs, { rowH, nr });
      }
      const OFFS = P.offs;
      // a spot holds when the middle of the first line is on the region (not needed for the islands), the box is clear of
      // the banners and the whole name is on its land; (x, y) is the middle of the name, in layer px. Cheapest test first
      // near: the boxes that can reach the spots being tried (a search tries hundreds of spots in one small area)
      const fits = (cl, f, x, y, near) => {
        const { lines, w, lh } = f, h = lines.length * lh;
        if (cols.ccaa && bordered.has(cl.ccaa) && cols.ccaa[M.hexAt(x - mx, y - ((lines.length - 1) / 2) * lh - my)] !== cl.ccaa) return null;
        const r = { x0: x - w / 2 - 2, y0: y - h / 2, x1: x + w / 2 + 2, y1: y + h / 2 };
        if (near ? collides(near, r) : collides(placed, r) || collides(insetBoxes, r)) return null;
        return !cols.ccaa || onOwn(f, x, y, cl.ccaa) ? r : null;
      };
      const put = (cl, txt, f, x, y, r) => {
        const { lines, lh } = f;
        placed.push(r);
        font(f.fs);
        lines.forEach((ln, k) => letterSpaced(g, ln, x, y + (k - (lines.length - 1) / 2) * lh, f.sp, true));
        regionSpot.set(cl.ccaa, { txt, lines, w: f.w, wx: (x - ox) / s, wy: (y - ((lines.length - 1) / 2) * lh - oy) / s });
        out.push([cl, txt, lines, [f.fs, f.sp], (x - ox) / s, (y - oy) / s]);
      };
      // a view already seen settled (no fly, wheel or drag going on) with the same banners gets the names exactly where
      // they went then: opening and closing a city sheet (the map refits and comes back) does not shift them. The boxes
      // are kept relative to the view; a name that no longer fits there (fonts arrived) makes it place them afresh
      const out = [], sig = placed.concat(insetBoxes).flatMap((b) => [b.x0 - ox, b.y0 - oy, b.x1 - ox, b.y1 - oy]);
      const memo = regionMemo.find((e) => e.W === W && e.H === H && Math.abs(e.s / s - 1) < 1e-4 && Math.abs(e.ox - ox) < 1 && Math.abs(e.oy - oy) < 1 &&
        e.sig.length === sig.length && e.sig.every((v, k) => Math.abs(v - sig[k]) < 1));
      const again = [];
      if (memo) {
        const n0 = placed.length;
        for (const [cl, txt, lines, z, wx, wy] of memo.out) {
          const f = form(lines, z), x = wx * s + ox, y = wy * s + oy, r = fits(cl, f, x, y);
          if (!r) { again.length = 0; break; }
          placed.push(r); again.push([cl, txt, f, x, y, r]);
        }
        placed.length = n0;
      }
      const replayed = memo && again.length === memo.out.length;
      if (replayed) {
        again.forEach((a) => put(...a));
        regionSpot.clear(); memo.spots.forEach((v, k) => regionSpot.set(k, v));
      }
      // a name keeps the spot it had, pinned to the map, while that spot still holds: it does not hop about each time the
      // layer is redrawn mid-zoom. Those go first; the names whose spot no longer holds (or that have none) search again
      const todo = [];
      (replayed ? [] : geo.ccaaLabels || []).forEach((cl) => {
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
          const a = { x0: x0 - 1.75 * w - 3, x1: x0 + 1.75 * w + 3, y0: snap - nr * rowH - lines.length * f.lh, y1: snap + nr * rowH + lines.length * f.lh };
          const near = placed.concat(insetBoxes).filter((b) => collides([a], b));
          for (const [ux, k] of offs) {
            const x = x0 + ux * w, y = snap + l1 + k * rowH, r = fits(cl, f, x, y, near);
            if (r) { put(cl, txt, f, x, y, r); return; }
          }
        }
      });
      if (!replayed && !anim && !wz && performance.now() - lastInput >= 140) {
        regionMemo.unshift({ W, H, s, ox, oy, sig, out, spots: new Map(regionSpot) });
        regionMemo.length = Math.min(regionMemo.length, 6);
      }
    }

    mark("cities");
    // province labels (mid zoom)
    if (names && hexPx >= 5.5 && hexPx <= 40) {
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
    mark("provinces");
    // sea labels last, only where free
    (names ? geo.seaLabels || [] : []).forEach((sl) => {
      const x = sl.x * s + ox, y = -sl.y * s + oy;
      const fs = Math.round(Math.max(12, Math.min(22, hexPx * 2.8)));
      g.font = `italic ${fs}px ${FONT_DISP_I}`;
      g.textAlign = "center"; g.textBaseline = "middle";
      const w = g.measureText(sl.text).width + sl.text.length * 1.5;
      // try a few nearby spots before giving up (Cantábrico vs the northern banners, Alborán vs the Strait; last, half steps:
      // Alborán between Almería's banner, Gibraltar and Melilla at 1280 × 760)
      for (const [ddx, ddy] of [[0, 0], [0, -40], [0, 40], [-70, 0], [70, 0], [0, -80], [0, 80], [-70, -40], [70, -40], [-70, 40], [70, 40], [0, -20], [0, 20], [-35, -20], [35, -20], [-35, 20], [35, 20]]) {
        const cx = x + ddx, cy = y + ddy;
        const rect = { x0: cx - w / 2, y0: cy - fs / 2, x1: cx + w / 2, y1: cy + fs / 2 };
        // (with 3 px to spare: an italic sea name right on a banner's edge reads as stepping on it)
        const room = { x0: rect.x0 - 3, y0: rect.y0 - 3, x1: rect.x1 + 3, y1: rect.y1 + 3 };
        if (collides(placed, room) || collides(insetBoxes, rect) || collides(dots, room)) continue;
        // keep it in the sea: the text centre must not sit on a land hex
        if (M.hexAt(cx - mx, cy - my) >= 0) continue;
        if (ddx || ddy) { const bc = layer.ctx; if (P.neighbors.some((nbh) => bc.isPointInPath(nbh.path, cx * dpr, cy * dpr))) continue; }
        placed.push(rect);
        g.fillStyle = "rgba(150, 200, 220, 0.5)";
        letterSpaced(g, sl.text, cx, cy, 1.5);
        break;
      }
    });
    mark("seas");
    // resources from 6 to 20 px: one icon per group, on its central hex, the biggest groups first, only where nothing
    // else is (banners, badges, names, towns, the other icons)
    if (layerOn.recursos && hexPx >= 6 && hexPx < 20 && resGroups.length) {
      const RR = 7, pad = 2, D2 = 2 * (RR + pad), mine = new Map(); // the icons placed, by cell of D2 px
      const cell = (x, y) => Math.floor(x / D2) * 65536 + Math.floor(y / D2);
      const near = (x, y) => {
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const l = mine.get(cell(x + a * D2, y + b * D2));
          if (l) for (const p of l) if (Math.abs(p[0] - x) < D2 && Math.abs(p[1] - y) < D2) return true;
        }
        return false;
      };
      // what is already there (banners, badges, names, dots, towns, panel tabs), by cell of 32 px: hundreds of icons try
      const obst = new Map(), CS = 32;
      for (const list of [placed, tabs, dots, townBoxes]) for (const o of list) {
        for (let a = Math.floor(o.x0 / CS); a <= Math.floor(o.x1 / CS); a++) for (let b = Math.floor(o.y0 / CS); b <= Math.floor(o.y1 / CS); b++) {
          const kk = a * 65536 + b;
          (obst.get(kk) || obst.set(kk, []).get(kk)).push(o);
        }
      }
      const taken = (r) => {
        for (let a = Math.floor(r.x0 / CS); a <= Math.floor(r.x1 / CS); a++) for (let b = Math.floor(r.y0 / CS); b <= Math.floor(r.y1 / CS); b++) {
          const l = obst.get(a * 65536 + b);
          if (l && collides(l, r)) return true;
        }
        return false;
      };
      // each icon drawn once per kind (and pixel ratio) on a small canvas, then stamped: an emoji is slow to draw
      const sprite = (name) => {
        const kk = name + "@" + dpr;
        let c = resSprites.get(kk);
        if (!c) {
          c = document.createElement("canvas");
          c.width = c.height = Math.ceil((2 * RR + 2) * dpr);
          const q = c.getContext("2d");
          q.setTransform(dpr, 0, 0, dpr, 0, 0);
          q.fillStyle = "rgba(10, 15, 20, 0.55)";
          q.beginPath(); q.arc(RR + 1, RR + 1, RR, 0, 7); q.fill();
          q.font = `10px ${EMOJI}`; q.textAlign = "center"; q.textBaseline = "middle"; q.fillStyle = "#fff";
          q.fillText(U.RESOURCE_ICONS[name] || "◆", RR + 1, RR + 1.5);
          resSprites.set(kk, c);
        }
        return c;
      };
      for (const gr of resGroups) {
        const sx = X[gr.hex] * s + ox, sy = Y[gr.hex] * s + oy;
        if (sx < -RR || sx > lw + RR || sy < -RR || sy > lh + RR || near(sx, sy)) continue;
        const r = { x0: sx - RR - pad, y0: sy - RR - pad, x1: sx + RR + pad, y1: sy + RR + pad };
        if (taken(r)) continue;
        const k = cell(sx, sy);
        (mine.get(k) || mine.set(k, []).get(k)).push([sx, sy]);
        g.drawImage(sprite(gr.name), sx - RR - 1, sy - RR - 1, 2 * RR + 2, 2 * RR + 2);
      }
    }
    mark("groups");
    M._lastRenderMs = performance.now() - t0;
    if (newScale) coldMs = M._lastRenderMs;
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
  // ---------------------------------------------------------------- ink drawing (close zoom)
  // From 11 px each hex is drawn in flat sepia ink over its colour, like an old chart: its land use (furrows, rows of olive
  // trees, holm oaks, grass, forest crowns, scrub, dunes, reeds, scree), its relief (hills; sierras of 2–4 peaks by
  // altitude, snow on «nieve y roca» and the high mountains, rising into the hex above) and its roofs and towns. Every hex
  // draws its own from a seed (its id), so no two neighbours look alike. Marks keep a size in px: about as many are drawn
  // per screen at every zoom, and so is the cost.
  const TAU = Math.PI * 2;
  // random numbers in [0, 1) seeded by a hex (mulberry32): seed(i, salt) starts hex i's stream (salt: one per use), rnd() reads it
  let rs = 0;
  function seed(i, salt) { rs = Math.imul((cols.id ? cols.id[i] : i) + 1, 0x9e3779b1) ^ salt; }
  function rnd() {
    rs = (rs + 0x6d2b79f5) | 0;
    let t = Math.imul(rs ^ (rs >>> 15), 1 | rs);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const HN = [[1, 0], [0.5, SQ3 / 2], [-0.5, SQ3 / 2]]; // a pointy-top hexagon's edge normals (and their opposites)
  /** the part [t0, t1] of the line c + t·d (|d| = 1, relative to the hex centre) inside the hexagon of apothem a and, if
   * given, the half-plane cut = [nx, ny, h] (nx·x + ny·y <= h); null if none */
  function clipHex(cx, cy, dx, dy, a, cut) {
    let t0 = -1e9, t1 = 1e9;
    for (let k = 0; k < 3; k++) {
      const nx = HN[k][0], ny = HN[k][1], pc = nx * cx + ny * cy, pd = nx * dx + ny * dy;
      if (Math.abs(pd) < 1e-9) { if (Math.abs(pc) > a) return null; continue; }
      const ta = (-a - pc) / pd, tb = (a - pc) / pd;
      t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
    }
    if (cut) {
      const pc = cut[0] * cx + cut[1] * cy, pd = cut[0] * dx + cut[1] * dy;
      if (Math.abs(pd) < 1e-9) { if (pc > cut[2]) return null; }
      else if (pd > 0) t1 = Math.min(t1, (cut[2] - pc) / pd);
      else t0 = Math.max(t0, (cut[2] - pc) / pd);
    }
    return t1 > t0 ? [t0, t1] : null;
  }
  const inHex = (x, y, a) => Math.abs(x) <= a && Math.abs(0.5 * x + 0.8660254 * y) <= a && Math.abs(0.5 * x - 0.8660254 * y) <= a;
  /** the points of a jittered triangular lattice of spacing gs inside the hexagon of apothem a, a share drop left out */
  function lattice(a, gs, drop, fn) {
    const rh = gs * 0.866, ya = a * 1.155;
    for (let y = -ya + rnd() * rh, j = 0; y <= ya; y += rh, j++) {
      for (let x = -a + (j & 1 ? gs / 2 : 0) + rnd() * gs * 0.3; x <= a; x += gs) {
        if (rnd() < drop) continue;
        const px = x + (rnd() - 0.5) * gs * 0.6, py = y + (rnd() - 0.5) * rh * 0.6;
        if (inHex(px, py, a)) fn(px, py);
      }
    }
  }
  /** parallel furrows sp px apart at angle th across the hexagon of apothem a (and the half-plane cut), ends a little ragged */
  function furrows(P, sx, sy, a, sp, th, cut) {
    const dx = Math.cos(th), dy = Math.sin(th), lim = a * 1.155;
    for (let o = -lim + rnd() * sp; o < lim; o += sp) {
      const cx = -dy * o, cy = dx * o, t = clipHex(cx, cy, dx, dy, a, cut);
      if (!t) continue;
      const t0 = t[0] + rnd() * sp * 0.5, t1 = t[1] - rnd() * sp * 0.5;
      if (t1 - t0 < sp) continue;
      P.moveTo(sx + cx + dx * t0, sy + cy + dy * t0); P.lineTo(sx + cx + dx * t1, sy + cy + dy * t1);
    }
  }
  // The ink is kept per scale, as paths in px from the map's origin (on screen: these plus the layer's offset), in chunks:
  // a redraw at the same scale (a pan past the layer's margin, a layer switch) only builds the hexes not built yet. The land
  // use keeps across lenses; the relief, filled with each hex's own colour, is built again with them (fillVer). No mark
  // reaches into another hex's marks or relief, so the chunks may go one after another
  let inkC = null, relC = null, fillVer = 0;
  function drawInk(g, ox, oy, s, lw, lh, lensOn) {
    const rho = R * s, a = rho * 0.866 * 0.82; // marks keep inside 82 % of the hex
    const u = 1.2 + rho * 0.03, sp = 2.6 * u, lwT = 0.7 + rho * 0.006;
    const cov = cols.cover || [], terr = cols.terrain || [], elev = cols.elev || [];
    const lwR = 0.9 + rho * 0.012, m = rho * 1.6;
    // the hexes on the layer (with a sierra's reach) not built yet at this scale go into one new chunk of each kind
    if (!inkC || inkC.s !== s || inkC.chunks.length > 24) inkC = { s, built: new Uint8Array(n), chunks: [] };
    if (!relC || relC.s !== s || relC.ver !== fillVer || relC.chunks.length > 24) relC = { s, ver: fillVer, built: new Uint8Array(n), chunks: [] };
    const off = (i) => { const x = X[i] * s + ox, y = Y[i] * s + oy; return x < -m || x > lw + m || y < -m || y > lh + m; };
    const extent = (list) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const i of list) { const x = X[i] * s, y = Y[i] * s; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
    };
    const newInk = [], newRel = [];
    for (let i = 0; i < n; i++) if (!inkC.built[i] && !off(i)) { inkC.built[i] = 1; newInk.push(i); }
    for (let k = 0; k < reliefOrd.length; k++) { const i = reliefOrd[k]; if (!relC.built[i] && !cityByHex.has(i) && !off(i)) { relC.built[i] = 1; newRel.push(i); } }
    const LF = new Path2D(), L = new Path2D(), D = new Path2D(), TF = new Path2D();
    const tree = (x, y, r, trunk) => {
      TF.moveTo(x + r, y); TF.arc(x, y, r, 0, TAU);
      if (trunk) { L.moveTo(x, y + r); L.lineTo(x, y + r * 1.7); }
    };
    for (const i of newInk) {
      const sx = X[i] * s, sy = Y[i] * s;
      seed(i, 0);
      switch (cov[i]) {
        case 0: { // cultivo: furrows; half the hexes are two plots with a hedge between them
          const th = rnd() * Math.PI;
          if (rnd() < 0.5) {
            const ca = rnd() * Math.PI, nx = Math.cos(ca), ny = Math.sin(ca), h = (rnd() - 0.5) * a * 0.8;
            furrows(LF, sx, sy, a, sp, th, [nx, ny, h]);
            furrows(LF, sx, sy, a, sp * (0.8 + rnd() * 0.4), th + 1.2 + rnd() * 0.7, [-nx, -ny, -h]);
            const t = clipHex(nx * h, ny * h, -ny, nx, a, null);
            if (t) { L.moveTo(sx + nx * h - ny * t[0], sy + ny * h + nx * t[0]); L.lineTo(sx + nx * h - ny * t[1], sy + ny * h + nx * t[1]); }
          } else furrows(LF, sx, sy, a, sp, th, null);
          break;
        }
        case 1: { // olivar y viñedo: rows of trees, staggered
          const th = rnd() * Math.PI, dx = Math.cos(th), dy = Math.sin(th), r = Math.max(0.8, u * 0.48), lim = a * 1.155;
          for (let o = -lim + rnd() * sp, j = 0; o < lim; o += sp, j++) {
            const cx = -dy * o, cy = dx * o, t = clipHex(cx, cy, dx, dy, a, null);
            if (!t) continue;
            for (let q = t[0] + (j & 1 ? sp * 0.5 : 0) + r; q < t[1] - r; q += sp) {
              if (rnd() < 0.07) continue;
              const x = sx + cx + dx * q, y = sy + cy + dy * q;
              if (r < 1.5) D.rect(x - r, y - r, 2 * r, 2 * r);
              else { D.moveTo(x + r, y); D.arc(x, y, r, 0, TAU); }
            }
          }
          break;
        }
        case 2: { // dehesa: a few holm oaks, well apart
          const r = Math.max(1.5, rho * 0.1), pts = [];
          for (let k = 0; k < 24 && pts.length < 6; k++) {
            const x = (rnd() * 2 - 1) * a, y = (rnd() * 2 - 1) * a * 1.1;
            if (!inHex(x, y, a - r) || pts.some((p) => (p[0] - x) ** 2 + (p[1] - y) ** 2 < (rho * 0.42) ** 2)) continue;
            pts.push([x, y]); tree(sx + x, sy + y, r * (0.85 + rnd() * 0.3), true);
          }
          break;
        }
        case 3: { // pradera: tufts of grass
          const v = Math.max(1.4, rho * 0.07);
          lattice(a - v, Math.max(5, rho * 0.34), 0.3, (x, y) => {
            x += sx; y += sy;
            L.moveTo(x - v * 0.8, y - v * 1.1); L.lineTo(x, y); L.lineTo(x + v * 0.8, y - v * 1.1); L.moveTo(x, y); L.lineTo(x + v * 0.1, y - v * 1.5);
          });
          break;
        }
        case 4: { // bosque: crowns in clumps
          const r = Math.max(1.8, rho * 0.15);
          lattice(a - r * 0.5, Math.max(r * 1.9, 5.6), 0.2, (x, y) => tree(sx + x, sy + y, r * (0.8 + rnd() * 0.35), false));
          break;
        }
        case 5: { // matorral: scattered bushes
          const b = Math.max(1.3, rho * 0.06);
          lattice(a - b * 2, Math.max(4.6, rho * 0.3), 0.35, (x, y) => {
            x += sx; y += sy;
            L.moveTo(x - b, y); L.arc(x, y, b, Math.PI, TAU);
            if (rnd() < 0.5) { L.moveTo(x + b * 0.4, y); L.arc(x + b * 1.4, y, b, Math.PI, TAU); }
          });
          break;
        }
        case 6: { // desierto: dunes over a little stipple
          for (let k = 0, nd = 2 + ((rnd() * 2) | 0); k < nd; k++) {
            const w = rho * (0.2 + rnd() * 0.12), x = sx + (rnd() - 0.5) * (a - w) * 2, y = sy + (rnd() - 0.5) * a * 1.4;
            L.moveTo(x - w, y); L.quadraticCurveTo(x + w * 0.3, y - w * 0.8, x + w, y);
            L.moveTo(x - w * 0.5, y + w * 0.3); L.quadraticCurveTo(x + w * 0.3, y - w * 0.25, x + w * 0.7, y + w * 0.3);
          }
          lattice(a, Math.max(4, rho * 0.22), 0.5, (x, y) => D.rect(sx + x - 0.6, sy + y - 0.6, 1.2, 1.2));
          break;
        }
        case 8: { // humedal: reeds and still water
          const v = Math.max(1.4, rho * 0.07);
          lattice(a - v * 1.5, Math.max(6, rho * 0.4), 0.2, (x, y) => {
            x += sx; y += sy;
            if (rnd() < 0.55) { L.moveTo(x - v * 0.7, y - v * 1.7); L.lineTo(x, y); L.lineTo(x + v * 0.7, y - v * 1.7); L.moveTo(x, y); L.lineTo(x, y - v * 2.1); }
            else { L.moveTo(x - v * 1.5, y); L.lineTo(x + v * 1.5, y); L.moveTo(x - v * 0.7, y + v * 0.9); L.lineTo(x + v * 0.9, y + v * 0.9); }
          });
          break;
        }
        case 9: { // nieve y roca: scree
          const v = Math.max(1.4, rho * 0.06);
          lattice(a - v, Math.max(6, rho * 0.4), 0.45, (x, y) => { x += sx; y += sy; L.moveTo(x - v, y + v * 0.4); L.lineTo(x - v * 0.1, y - v * 0.6); L.lineTo(x + v, y + v * 0.5); });
          break;
        }
        // 7, urbano: roofs, drawn with the towns
      }
    }
    if (newInk.length) inkC.chunks.push(Object.assign(extent(newInk), { LF, L, D, TF }));

    // relief, from the north: a sierra rises into the hex above (never as far as its marks) and fills with its own hex's
    // colour, a little lighter (the sunny side): it hides the marks behind it and its foot hardly shows
    let F = null;
    const S = new Path2D(), Sh = new Path2D(), Hh = new Path2D(), Sn = new Path2D();
    const fills = new Map(), light = new Map();
    const lightOf = (c) => { let l = light.get(c); if (!l) light.set(c, (l = lensOn ? c : U.mix(c, "#f3e7c9", 0.13))); return l; };
    for (const i of newRel) {
      const sx = X[i] * s, sy = Y[i] * s;
      const col = lightOf(hexFill[i]);
      F = fills.get(col);
      if (!F) fills.set(col, (F = new Path2D()));
      seed(i, 1);
      const t = terr[i];
      if (t === 1) {
        // colinas: one or two rounded hummocks, hatched on their east side
        const nh = rnd() < 0.45 ? 2 : 1;
        for (let q = 0; q < nh; q++) {
          const w = rho * (nh === 2 ? 0.3 : 0.4) * (0.85 + rnd() * 0.3), h = w * (0.55 + rnd() * 0.2);
          const x = sx + (nh === 2 ? (q ? 0.32 : -0.3) * rho : 0) + (rnd() - 0.5) * rho * 0.2, y = sy + rho * (0.32 + (q ? 0.1 : 0));
          F.moveTo(x - w, y); F.bezierCurveTo(x - w * 0.55, y - h * 1.33, x + w * 0.55, y - h * 1.33, x + w, y);
          S.moveTo(x - w, y); S.bezierCurveTo(x - w * 0.55, y - h * 1.33, x + w * 0.55, y - h * 1.33, x + w, y);
          for (const tt of [0.62, 0.76]) {
            const bx = x + w * (-((1 - tt) ** 3) - 1.65 * (1 - tt) ** 2 * tt + 1.65 * (1 - tt) * tt * tt + tt ** 3), by = y - 4 * h * tt * (1 - tt);
            Hh.moveTo(bx, by + lwR); Hh.lineTo(bx - w * 0.06, by + (y - by) * 0.75);
          }
        }
      } else {
        // sierras: 2–4 peaks by altitude, sugarloaf flanks, the east face of each shaded and hatched, snow on the high ones
        const e = elev[i] || 0, np = t >= 3 ? 3 + (e > 1700) : 2 + (e > 1000) + (e > 1450), snowy = t >= 3 || cov[i] === 9;
        const Hm = rho * Math.min(0.98, 0.58 + Math.max(0, e - 600) / 2600), Wg = rho * Math.min(1.6, 1.12 + 0.13 * np);
        const base = sy + rho * 0.5, x0 = sx - Wg / 2 + (rnd() - 0.5) * rho * 0.12, top = (rnd() * np) | 0;
        const pts = [[x0, base]]; // foot, summit, saddle, summit, …, foot
        for (let p = 0; p < np; p++) {
          const px = x0 + (Wg * (p + 0.5)) / np + ((rnd() - 0.5) * Wg * 0.3) / np, py = base - Hm * (p === top ? 1 : 0.6 + rnd() * 0.3);
          if (p) { const pv = pts[pts.length - 1], sh = Math.min(base - pv[1], base - py) * (0.4 + rnd() * 0.2); pts.push([(pv[0] + px) / 2, base - sh]); }
          pts.push([px, py]);
        }
        pts.push([x0 + Wg, base]);
        // each flank bulges out a little: the control point sits near the summit, toward the flank's own foot
        const ctl = (p, q) => [p[0] + (q[0] - p[0]) * 0.45, p[1] + (q[1] - p[1]) * 0.18];
        F.moveTo(x0, base); S.moveTo(x0, base);
        for (let p = 0; p < np; p++) {
          const P0 = pts[2 * p], P = pts[2 * p + 1], P1 = pts[2 * p + 2], cw = ctl(P, P0), ce = ctl(P, P1);
          F.quadraticCurveTo(cw[0], cw[1], P[0], P[1]); F.quadraticCurveTo(ce[0], ce[1], P1[0], P1[1]);
          S.quadraticCurveTo(cw[0], cw[1], P[0], P[1]); S.quadraticCurveTo(ce[0], ce[1], P1[0], P1[1]);
          // the east face: from the summit down its flank to the saddle, then down a valley line to the foot below the summit
          const fx = P[0] + (P1[0] - P[0]) * 0.15;
          Sh.moveTo(P[0], P[1]); Sh.quadraticCurveTo(ce[0], ce[1], P1[0], P1[1]); Sh.lineTo(fx, base);
          const d = (base - P[1]) * 0.32, q = (A, C, B, t) => (1 - t) * (1 - t) * A + 2 * (1 - t) * t * C + t * t * B;
          if (snowy) {
            const tw = 1 - Math.min(0.9, d / (P0[1] - P[1])), te = Math.min(0.9, d / (P1[1] - P[1]));
            const ax = q(P0[0], cw[0], P[0], tw), ay = q(P0[1], cw[1], P[1], tw), bx = q(P[0], ce[0], P1[0], te), by = q(P[1], ce[1], P1[1], te);
            // the flanks' top parts (de Casteljau): control points on the segments towards the summit
            Sn.moveTo(ax, ay); Sn.quadraticCurveTo(cw[0] + (P[0] - cw[0]) * tw, cw[1] + (P[1] - cw[1]) * tw, P[0], P[1]);
            Sn.quadraticCurveTo(P[0] + (ce[0] - P[0]) * te, P[1] + (ce[1] - P[1]) * te, bx, by);
            Sn.lineTo(P[0] + (bx - P[0]) * 0.35, P[1] + d * 0.75); Sn.lineTo(P[0] - (P[0] - ax) * 0.2, P[1] + d * 1.05);
            S.moveTo(bx, by); S.lineTo(P[0] + (bx - P[0]) * 0.35, P[1] + d * 0.75); S.lineTo(P[0] - (P[0] - ax) * 0.2, P[1] + d * 1.05); S.lineTo(ax, ay);
            S.moveTo(P1[0], P1[1]);
          }
          const nh = Math.max(2, Math.min(6, Math.round((P1[0] - P[0]) / (1.6 * u))));
          for (let k2 = 1; k2 <= nh; k2++) {
            const f = k2 / (nh + 1), hx = q(P[0], ce[0], P1[0], f), hy = q(P[1], ce[1], P1[1], f);
            if (snowy && hy < P[1] + d * 1.1) continue;
            Hh.moveTo(hx, hy + lwR); Hh.lineTo(hx + (fx - hx) * 0.45, hy + (base - hy) * 0.45);
          }
        }
      }
    }
    if (newRel.length) relC.chunks.push(Object.assign(extent(newRel), { fills, S, Sh, Hh, Sn }));

    // drawing: the chunks that reach the layer, land use first, then the relief over it
    g.setTransform(dpr, 0, 0, dpr, dpr * ox, dpr * oy);
    const onLayer = (c) => c.x1 + ox >= 0 && c.x0 + ox <= lw && c.y1 + oy >= 0 && c.y0 + oy <= lh;
    g.lineCap = "round"; g.lineJoin = "round";
    // with a lens the same drawing goes over the lens colours, fainter and in plain black
    const ink = (al) => (lensOn ? `rgba(0, 0, 0, ${(al * 0.6).toFixed(2)})` : `rgba(52, 36, 20, ${al})`);
    for (const c of inkC.chunks) {
      if (!onLayer(c)) continue;
      // (and a faint light line under the dark one, so the marks still show on the darkest lens colours)
      if (lensOn) { g.lineWidth = lwT + 1.4; g.strokeStyle = "rgba(255, 255, 255, 0.12)"; g.stroke(c.LF); g.stroke(c.L); }
      g.lineWidth = lwT;
      g.strokeStyle = ink(0.35); g.stroke(c.LF);
      g.strokeStyle = ink(0.55); g.stroke(c.L);
      g.fillStyle = lensOn ? ink(0.5) : "rgba(46, 52, 22, 0.62)"; g.fill(c.D);
      // crowns: stroked wide, then filled over, so each clump keeps one outline
      g.lineWidth = lwT * 2; g.strokeStyle = ink(0.75); g.stroke(c.TF);
      g.fillStyle = lensOn ? "rgba(255, 255, 255, 0.14)" : "rgb(98, 126, 70)"; g.fill(c.TF);
    }
    for (const c of relC.chunks) {
      if (!onLayer(c)) continue;
      c.fills.forEach((path, col) => { g.fillStyle = col; g.fill(path); });
      g.fillStyle = ink(0.24); g.fill(c.Sh);
      g.fillStyle = lensOn ? "rgba(255, 255, 255, 0.55)" : "rgba(252, 252, 253, 0.95)"; g.fill(c.Sn);
      g.lineWidth = lwT; g.strokeStyle = ink(0.5); g.stroke(c.Hh);
      g.lineWidth = lwR; g.strokeStyle = ink(0.85); g.stroke(c.S);
    }
  }
  // houses in flat elevation, whitewashed with tiled roofs; b: one row's paths (rows go back to front). Filled shapes are
  // left open (a fill closes them; a roof's foot is the wall's top edge)
  function house(b, x, yb, w, h, gable) {
    const x0 = x - w / 2, top = yb - h, ov = w * 0.1;
    b.wall.rect(x0, top, w, h);
    if (gable) { b.roof.moveTo(x0 - ov, top); b.roof.lineTo(x, top - w * 0.5); b.roof.lineTo(x0 + w + ov, top); }
    else { const rh = w * 0.34; b.roof.moveTo(x0 - ov, top); b.roof.lineTo(x0 + w * 0.2, top - rh); b.roof.lineTo(x0 + w * 0.8, top - rh); b.roof.lineTo(x0 + w + ov, top); }
    if (w >= 6) b.dark.rect(x - w * 0.11, yb - h * 0.55, w * 0.22, h * 0.55);
  }
  function tower(b, x, yb, w, h) { // church tower: belfry, tiled spire, cross
    const x0 = x - w / 2, top = yb - h, ov = w * 0.12;
    b.wall.rect(x0, top, w, h);
    b.roof.moveTo(x0 - ov, top); b.roof.lineTo(x, top - w * 0.95); b.roof.lineTo(x0 + w + ov, top);
    b.dark.moveTo(x - w * 0.2, top + w * 0.95); b.dark.lineTo(x - w * 0.2, top + w * 0.45); b.dark.arc(x, top + w * 0.45, w * 0.2, Math.PI, TAU); b.dark.lineTo(x + w * 0.2, top + w * 0.95);
    b.ink.moveTo(x, top - w * 0.95); b.ink.lineTo(x, top - w * 1.45); b.ink.moveTo(x - w * 0.22, top - w * 1.24); b.ink.lineTo(x + w * 0.22, top - w * 1.24);
  }
  function arcade(b, x, yb, w, h, na) { // the plaza mayor's arcaded front
    const x0 = x - w / 2, top = yb - h, aw = (w / na) * 0.3;
    b.wall.rect(x0, top, w, h);
    b.roof.rect(x0 - w * 0.03, top - h * 0.24, w * 1.06, h * 0.24);
    for (let k = 0; k < na; k++) {
      const ax = x0 + ((k + 0.5) * w) / na;
      b.dark.moveTo(ax - aw, yb); b.dark.lineTo(ax - aw, yb - h * 0.42); b.dark.arc(ax, yb - h * 0.42, aw, Math.PI, TAU); b.dark.lineTo(ax + aw, yb);
    }
  }
  /** the roads (a continuous sepia line), the railways (a thin dark line with sleepers) and the AVE (red, dashed), from
   * the smoothed chains of P.ways, in screen px; with a lens on, at half strength. Chains off the layer are skipped */
  function drawWays(g, ox, oy, s, lw, lh, lensOn) {
    const ws = P.ways;
    if (!ws) return;
    const k = R * s, cl = (v, a, b) => Math.max(a, Math.min(b, v));
    const path = (list) => {
      let p = null;
      for (const w of list || []) {
        if (w.x1 * s + ox < -8 || w.x0 * s + ox > lw + 8 || w.y1 * s + oy < -8 || w.y0 * s + oy > lh + 8) continue;
        const xs = w.xs, ys = w.ys, last = xs.length - 1;
        if (!p) p = new Path2D();
        p.moveTo(xs[0] * s + ox, ys[0] * s + oy);
        // through the midpoints, each point a control: no corners at the hex centres
        for (let j = 1; j < last; j++) p.quadraticCurveTo(xs[j] * s + ox, ys[j] * s + oy, ((xs[j] + xs[j + 1]) / 2) * s + ox, ((ys[j] + ys[j + 1]) / 2) * s + oy);
        p.lineTo(xs[last] * s + ox, ys[last] * s + oy);
      }
      return p;
    };
    const road = path(ws.roads), rail = path(ws.rail), ave = path(ws.ave);
    if (!road && !rail && !ave) return;
    g.save();
    g.globalAlpha = lensOn ? 0.5 : 1;
    g.lineJoin = "round";
    if (road) {
      g.lineCap = "round";
      g.lineWidth = cl(0.6 + k * 0.065, 1.4, 3.6);
      g.strokeStyle = lensOn ? "rgba(25, 15, 8, 0.9)" : "rgba(118, 64, 26, 0.9)";
      g.stroke(road);
    }
    if (rail) {
      // sleepers: the same line, wide and dashed in short strokes (they turn with it), then the rail over them
      g.lineCap = "butt";
      g.strokeStyle = lensOn ? "rgba(15, 12, 10, 0.85)" : "rgba(40, 30, 22, 0.8)";
      g.lineWidth = cl(k * 0.2, 3.6, 8);
      g.setLineDash([cl(0.7 + k * 0.02, 1, 2.2), cl(k * 0.24, 4, 10)]);
      g.stroke(rail);
      g.setLineDash([]);
      g.lineWidth = cl(0.5 + k * 0.035, 1, 2.2);
      g.stroke(rail);
    }
    if (ave) {
      g.lineCap = "butt";
      g.strokeStyle = "rgba(186, 34, 28, 0.95)";
      g.lineWidth = cl(0.7 + k * 0.055, 1.6, 3.6);
      g.setLineDash([cl(k * 0.4, 6, 16), cl(k * 0.24, 4, 9)]);
      g.stroke(ave);
      g.setLineDash([]);
    }
    g.restore();
  }
  function drawTowns(g, ox, oy, s, lw, lh, lensOn, between) {
    const rho = R * s, a = rho * 0.866 * 0.84, towns = rho >= 14, cov = cols.cover || [];
    const lwH = Math.max(0.5, Math.min(1.1, rho * 0.025));
    const rowsOf = () => { const rows = []; return [rows, (j) => rows[j] || (rows[j] = { wall: new Path2D(), roof: new Path2D(), dark: new Path2D(), ink: new Path2D() })]; };
    const flush = (rows) => rows.forEach((b) => {
      g.fillStyle = "#efe7d6"; g.fill(b.wall);
      g.fillStyle = "#b5593a"; g.fill(b.roof);
      g.fillStyle = "rgba(52, 36, 20, 0.8)"; g.fill(b.dark);
      g.lineWidth = lwH; g.strokeStyle = "rgba(52, 36, 20, 0.75)"; g.stroke(b.wall); g.stroke(b.roof); g.stroke(b.ink);
    });
    g.globalAlpha = lensOn ? 0.8 : 1;
    g.lineJoin = "round";
    // roofs over the hexes of urban cover, in rows with a street here and there (round a town drawn on its hex)
    const [roofs, roofRow] = rowsOf();
    forVisible(ox, oy, s, lw, lh, (i, sx, sy) => {
      if (cov[i] !== 7) return;
      const hole = towns && cityByHex.has(i) ? a * 0.62 : 0;
      seed(i, 2);
      const ut = Math.max(2.6, rho * 0.16);
      for (let y = sy - a + ut, j = 0; y <= sy + a * 1.1; y += ut * 1.05, j++) {
        for (let x = sx - a + rnd() * ut * 0.6; x <= sx + a; ) {
          const w = ut * (0.75 + rnd() * 0.5), h = ut * (0.5 + rnd() * 0.25);
          if (rnd() < 0.12) { x += ut * 0.8; continue; }
          if (inHex(x - sx - w / 2, y - sy, a) && inHex(x - sx + w / 2, y - sy, a) && inHex(x - sx, y - sy - h - w * 0.5, a) && !(hole && inHex(x - sx, y - sy - h / 2, hole))) house(roofRow(j), x, y, w, h, rnd() < 0.5);
          x += w + ut * 0.15;
        }
      }
    });
    flush(roofs);
    if (between) between(); // (it keeps the canvas state)
    if (towns) {
      // each town on its hex, by size: three or four houses (tier 4), more with a church (3, 2), a crowd with towers
      // (the big six); capitals have a church and their arcaded plaza mayor
      const [rows, row] = rowsOf(), done = new Set();
      for (const c of cities) { // biggest first: on a hex shared by two towns the bigger is drawn
        const i = c.hex;
        if (i == null || i < 0 || done.has(i)) continue;
        done.add(i);
        const sx = X[i] * s + ox, sy = Y[i] * s + oy;
        if (sx < -2 * rho || sx > lw + 2 * rho || sy < -2 * rho || sy > lh + 2 * rho) continue;
        seed(i, 3);
        const u = Math.max(3, rho * 0.23) * (c.tier === 1 ? 1.12 : 1), cap = !!c.capital;
        const plan = c.tier === 1 ? [4, 5, 5, 4] : c.tier === 2 ? [3, 4, 3] : c.tier === 3 ? [2, 3] : rnd() < 0.5 ? [1, 2] : [2, 2];
        const nt = c.tier === 1 ? 2 + (rnd() < 0.5) : c.tier <= 3 || cap ? 1 : 0;
        const towersAt = (c.tier === 1 ? [[0, 1], [0, 3], [1, 2]] : [[0, plan[0] >> 1]]).slice(0, nt).map(([j, k]) => j + "," + k);
        const nr = plan.length, step = u * 1.12, base = sy + rho * 0.46;
        // the town's box (crosses and eaves included): its banner and wonder badge go round it, and it takes the pointer cursor
        const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: base, id: c.id };
        const ext = (x, hw, top) => { box.x0 = Math.min(box.x0, x - hw); box.x1 = Math.max(box.x1, x + hw); box.y0 = Math.min(box.y0, top); };
        for (let j = 0; j < nr; j++) {
          const b = row(j), yb = base - (nr - 1 - j) * u * 0.92, cnt = plan[j], x0 = sx - ((cnt - 1) * step) / 2 + (j & 1 ? u * 0.22 : -u * 0.1);
          for (let k = 0; k < cnt; k++) {
            const x = x0 + k * step + (rnd() - 0.5) * u * 0.2;
            if (cap && j === nr - 1 && cnt >= 2 && k === (cnt - 1) >> 1) { const w = step * 2 - u * 0.15; arcade(b, x + step / 2, yb, w, u * 0.72, 3); ext(x + step / 2, w * 0.53, yb - u * 0.9); k++; }
            else if (towersAt.includes(j + "," + k)) { const h = u * (1.7 + rnd() * 0.4); tower(b, x, yb, u * 0.55, h); ext(x, u * 0.35, yb - h - u * 0.8); }
            else { const w = u * (0.85 + rnd() * 0.25), h = u * (0.6 + rnd() * 0.2), gable = rnd() < 0.55; house(b, x, yb, w, h, gable); ext(x, w * 0.6, yb - h - w * (gable ? 0.5 : 0.34)); }
          }
        }
        layer.towns.set(i, box);
      }
      flush(rows);
    }
    g.globalAlpha = 1;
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
  // the open city's banner and wonders are drawn first (renderLayer): a sheet opened or closed redraws the labels
  function openCityChanged() { const S0 = T.app && T.app.S, id = (S0 && S0.cityId) || null; if (layer && (layer.openCity || null) !== id) request(true); }
  M.setHighlight = function (list, pulse, opts) {
    openCityChanged();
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
  M.clearHighlight = () => { openCityChanged(); hl = null; request(); };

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
    const g = axGrid, a = rx - g.q0, b = rz - g.r0;
    return a < 0 || b < 0 || a >= g.w || b >= g.h ? -1 : g.a[b * g.w + a];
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
  /** where Portugal's dragon is drawn now (screen point and size in px), or null while it is not (names off, no room) */
  M.dragonAt = function () { return dragon ? { x: dragon[0] * view.s + view.ox, y: dragon[1] * view.s + view.oy, px: dragon[2] } : null; };
  /** screen point p over the town drawn on hex i (from 14 px), whose click opens the city: it takes the pointer cursor */
  function onTown(i, p) {
    const L = layer, b = L && L.towns && L.towns.get(i);
    if (!b) return false;
    const lx = p.x - (view.ox - L.ox - L.mx), ly = p.y - (view.oy - L.oy - L.my);
    return lx >= b.x0 - 3 && lx <= b.x1 + 3 && ly >= b.y0 - 3 && ly <= b.y1 + 3; // 3 px of slack, as round a marker dot
  }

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
      anim = null; wz = null; kbStop();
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
        canvas.style.cursor = lab || onTown(i, p) ? "pointer" : "";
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
      // (a held key stops: with ⌘ down macOS sends no keyup for it)
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("#modal:not([hidden])")) { kb.held.clear(); return; }
      // arrows also scroll lists: inside the explorer, city view or a panel they keep doing that
      const arrow = e.key.startsWith("Arrow") || e.key === "Home";
      if (arrow && t && t.closest && t.closest("#explorer, #cityView, .panel")) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      // «0» / Inicio: back to the starting view, like ⌂ (not a move of the user's own)
      if (k === "0" || k === "Home") { if (arrow) e.preventDefault(); M.fit(true); return; }
      if (k === "+" || k === "=") M.zoomBy(1.5);
      else if (k === "-") M.zoomBy(1 / 1.5);
      else if (KEY_DIR[k]) {
        if (arrow) e.preventDefault(); // no page scroll
        if (kb.held.has(k)) return; // the system's key repeat: already gliding
        const d = KEY_DIR[k];
        kb.held.set(k, d);
        if (d[0]) kb.owex = (Math.sign(kb.owex) === d[0] ? kb.owex : 0) + d[0] * KB_TAP;
        if (d[1]) kb.owey = (Math.sign(kb.owey) === d[1] ? kb.owey : 0) + d[1] * KB_TAP;
        anim = null; wz = null;
        request();
      } else return;
      if (arrow) e.preventDefault();
      emit("moved");
    });
    const keyUp = (e) => { const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key; if (kb.held.delete(k)) request(); };
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", () => { if (kb.held.size) { kb.held.clear(); request(); } });
  }
})(window.T);
