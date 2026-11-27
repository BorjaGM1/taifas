/* TAIFAS — app entry point and glue: loads the data, builds the shared context, starts the map and every UI
 * component (ui/*.js), and holds the map-side helpers they share (Canarias inset placement, fly/highlight). */
"use strict";
(function (T) {
  const U = T.U, M = T.map, UI = T.ui;
  const $ = (id) => document.getElementById(id);
  const CCAA_NAMES = { "01": "Andalucía", "02": "Aragón", "03": "Principado de Asturias", "04": "Illes Balears", "05": "Canarias",
    "06": "Cantabria", "07": "Castilla y León", "08": "Castilla-La Mancha", "09": "Cataluña", "10": "Comunitat Valenciana",
    "11": "Extremadura", "12": "Galicia", "13": "Comunidad de Madrid", "14": "Región de Murcia", "15": "Comunidad Foral de Navarra",
    "16": "País Vasco", "17": "La Rioja", "18": "Ceuta", "19": "Melilla" };
  const S = { lens: null, lenses: [], scales: {}, inspHex: -1, inspTarget: null, pinned: -1, advisor: null, cityId: null };
  // Shared context handed to every ui/ component factory: state, data, lookups, and (after boot) every component's
  // public functions, so components call each other as A.fn() at call time, whatever order the files load in.
  // A.userMoved: set on the first real move (drag, wheel, pinch, keys, zoom buttons, a flight the user asked for); after that,
  // layout changes no longer refit the map. A plain click and the automatic flight of a sheet opening do not set it.
  const A = { S, userMoved: false };
  let DATA = {}, cols, enums, provNames = {}, ccaaNames = Object.assign({}, CCAA_NAMES), cityById = new Map(), wonderById = new Map();

  // ---------------------------------------------------------------- load
  async function getJSON(name, optional) {
    try {
      const r = await fetch("data/" + name, { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status + " " + r.statusText);
      return await r.json();
    } catch (e) {
      if (!optional) throw new Error(`No se pudo cargar data/${name}: ${e.message}`);
      console.warn("[taifas] opcional no disponible:", name, e.message);
      return null;
    }
  }
  async function boot() {
    try {
      const [hexes, geo, cities, wonders, lenses, advisors, meta, exM, exP] = await Promise.all([
        getJSON("hexes.json"), getJSON("geo.json", true), getJSON("cities.json", true), getJSON("wonders.json", true),
        getJSON("lenses.json", true), getJSON("advisors.json", true), getJSON("meta.json", true),
        getJSON("explorer_munis.json", true), getJSON("explorer_provs.json", true),
      ]);
      DATA = { hexes, geo: geo || {}, cities: cities || [], wonders: wonders || [], lenses: lenses || [], advisors: advisors || [], meta: meta || {}, exM, exP };
    } catch (e) {
      $("loading").innerHTML = `<div class="loading-hex"></div><div>El reino no ha cargado</div><div class="muted" style="font-family:var(--body);font-size:15px;max-width:420px;text-align:center">${U.esc(e.message)}</div>`;
      console.error(e);
      return;
    }
    cols = DATA.hexes.cols;
    enums = DATA.hexes.enums || {};
    DATA.cities.forEach((c) => {
      cityById.set(c.id, c);
      if (c.prov && c.provName) provNames[c.prov] = c.provName;
      if (c.ccaa && c.ccaaName) ccaaNames[c.ccaa] = c.ccaaName;
    });
    (DATA.geo.provLabels || []).forEach((p) => { if (!provNames[p.prov]) provNames[p.prov] = p.name; });
    if (DATA.exP && DATA.exP.cols) DATA.exP.cols.code.forEach((c, i) => { if (!provNames[c]) provNames[c] = DATA.exP.cols.name[i]; });
    DATA.wonders.forEach((w) => wonderById.set(w.id, w));
    Object.assign(A, { DATA, cols, enums, provNames, ccaaNames, cityById, wonderById });
    Object.assign(A, { flyToHex, flyToList, provHexList, highlightMuni, focusHex });
    for (const k in UI) Object.assign(A, UI[k](A));
    // opening a sheet may fly the map to it (and A.flyTo* would count that as a move): that automatic flight is not the user's
    ["openCity", "openProvince"].forEach((k) => {
      const open = A[k];
      if (typeof open === "function") A[k] = function () { const was = A.userMoved; try { return open.apply(this, arguments); } finally { A.userMoved = was; } };
    });

    const fontsReady = document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : Promise.resolve();
    A.setupChrome();
    A.setupTopbar();
    A.updateFitRect();
    // registered before M.init so the fit rect is fresh when the map's own resize handler refits
    window.addEventListener("resize", () => {
      if (U.isMobile()) ["lensPanel", "inspector"].forEach((id) => { if ($(id).classList.contains("collapsed")) A.setCollapsed(id, false, true); });
      A.updateFitRect();
      followInsetPlacement();
    });
    moveInsetBelow(DATA, insetBelowWanted());
    M.init($("map"), DATA);
    watchUserMoves($("map"));
    M.on("moved", () => { A.userMoved = true; }); // keyboard pan / zoom
    A.setupLenses();
    A.setupYieldBar();
    // the yield chips set the top bar's final height: measure it now (and whenever it changes) and refit
    A.watchTopbar();
    A.setupInspector();
    A.setupAdvisors();
    A.setupSearch();
    A.setupAbout();
    A.setupExplorer();
    if (A.setupWelcome) A.setupWelcome();
    setupKeys();
    applyHash();
    setupHashSync();
    fontsReady.then(() => {
      A.updateFitRect();
      if (!A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit(false);
      // a link's v= was applied under the fallback font's top bar: centre its point again in the settled free area (if untouched)
      else if (linkView && sameView(M.view, linkView.at)) M.setView(linkView.x, linkView.y, linkView.px);
      M.invalidate();
    });
    loadCanvasFonts();
    setTimeout(() => $("loading").classList.add("done"), 60);
    setTimeout(() => { $("loading").hidden = true; }, 600);
    // first visit: the welcome «bando» (ui/welcome.js). A shared link that opened a sheet keeps the screen; the bando waits for a later visit
    const firstVisit = U.lsGet("visited", false);
    const busy = !$("cityView").hidden || $("advisorPanel").classList.contains("open") || T.explorer.isOpen() || A.userMoved; // userMoved: a v= view
    if (!firstVisit && !busy) { U.lsSet("visited", true); if (A.showWelcome) A.showWelcome(); else A.toast("Bienvenido al reino. Pulsa «?» para aprender a leer el mapa."); }
    T.app = { S, DATA, openCity: A.openCity, flyToHex, highlightMuni };
  }

  /** A.userMoved on the canvas: a drag past the map's own click slop (4 px mouse, 8 px finger), a pinch, the wheel or a double
   * click / tap (zoom). A plain click or tap is not a move: the link keeps no v= and the map keeps refitting to the panels. */
  function watchUserMoves(cv) {
    const down = new Map(); // pointerId -> where it went down
    const moved = () => { A.userMoved = true; };
    cv.addEventListener("pointerdown", (e) => { down.set(e.pointerId, { x: e.clientX, y: e.clientY, slop: e.pointerType === "mouse" ? 4 : 8 }); }, { passive: true });
    cv.addEventListener("pointermove", (e) => {
      const d = down.get(e.pointerId);
      if (d && (down.size > 1 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > d.slop)) moved();
    }, { passive: true });
    ["pointerup", "pointercancel"].forEach((ev) => cv.addEventListener(ev, (e) => { down.delete(e.pointerId); }, { passive: true }));
    ["wheel", "dblclick"].forEach((ev) => cv.addEventListener(ev, moved, { passive: true }));
  }

  // ---------------------------------------------------------------- keyboard (pan / zoom / R live in map.js; Esc in ui/layout.js)
  const isTyping = (t) => !!t && (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || t.isContentEditable);
  function focusSearch() { const q = $("search"); q.focus(); q.select(); }
  function cycleLens(step) {
    const keys = Array.from(document.querySelectorAll("#lensList .lens-item"), (b) => b.dataset.k);
    if (!keys.length) return;
    const i = keys.indexOf(S.lens && S.lens.key);
    A.setLens(keys[(i + step + keys.length) % keys.length]);
    A.toast("Lente: " + S.lens.label);
    if (A.hideWelcome) A.hideWelcome();
  }
  function setupKeys() {
    window.addEventListener("keydown", (e) => {
      const modal = !$("modal").hidden, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && k === "k") { e.preventDefault(); if (!modal) focusSearch(); return; }
      if (isTyping(e.target) || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (k === "?") { e.preventDefault(); if (modal) A.closeModal(); else A.openModal("keys"); return; }
      if (modal) return;
      if (k === "/") { e.preventDefault(); focusSearch(); }
      else if (k === "l") cycleLens(e.shiftKey ? -1 : 1);
      else if (k === "r") A.toast(M.toggleResources() ? "Recursos a la vista: el trigo vuelve a brillar." : "Recursos ocultos. El mapa, más limpio que la conciencia de un notario.");
    });
  }

  // ---------------------------------------------------------------- state in the URL hash: #l=bares&c=28079&a=cunado&e=1&v=x,y,hexPx
  // p=16: the province sheet (INE code), only when no city is open (c= and p= exclude each other)
  function stateHash() {
    const p = [];
    if (S.lens) p.push("l=" + encodeURIComponent(S.lens.key));
    if (S.cityId) p.push("c=" + encodeURIComponent(S.cityId));
    else if (S.provId) p.push("p=" + encodeURIComponent(S.provId));
    if (S.advisor && $("advisorPanel").classList.contains("open")) p.push("a=" + encodeURIComponent(S.advisor));
    if (T.explorer && T.explorer.isOpen && T.explorer.isOpen()) p.push("e=1");
    // an untouched map is left out: whoever opens the link gets Spain fitted to their own screen
    if (A.userMoved) { const v = M.getView(), d = insetLinkShift(v.x, v.y, true); p.push("v=" + Math.round(d.x) + "," + Math.round(d.y) + "," + v.hexPx.toFixed(2)); }
    return p.join("&");
  }
  let lastHash = null, hashT = 0, linkView = null; // linkView: the v= view applied from a link and the screen view it gave
  const sameView = (a, b) => Math.abs(a.s / b.s - 1) < 1e-3 && Math.abs(a.ox - b.ox) < 1 && Math.abs(a.oy - b.oy) < 1;
  function writeHash() {
    clearTimeout(hashT);
    hashT = 0;
    const h = stateHash();
    if (h === lastHash) return;
    lastHash = h;
    try { history.replaceState(history.state, "", h ? "#" + h : location.pathname + location.search); } catch (e) { /* sandboxed frame */ }
  }
  function applyHash() {
    try {
      const h = {};
      (location.hash || "").replace(/^#/, "").split("&").forEach((kv) => {
        const i = kv.indexOf("=");
        if (i > 0) try { h[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { /* bad escape: skip it */ }
      });
      if (h.l && S.lenses.some((l) => l.key === h.l) && (!S.lens || S.lens.key !== h.l)) A.setLens(h.l);
      if (h.e === "1" && !T.explorer.isOpen() && !$("btnExplorer").hidden) $("btnExplorer").click();
      if (h.a && h.a !== S.advisor && DATA.advisors.some((a) => a.key === h.a)) { S.advisor = h.a; A.renderAdvisorBar(); A.renderAdvisor(); A.openSheet("advisorPanel"); }
      const city = !!h.c && cityById.has(h.c);
      if (city && h.c !== S.cityId) A.openCity(h.c);
      else if (!city && h.p && h.p !== S.provId && provNames[h.p] && A.openProvince) A.openProvince(h.p);
      const v = (h.v || "").split(",").map(Number);
      if (v.length === 3 && v.every(isFinite) && v[2] > 0) {
        A.updateFitRect(); A.userMoved = true; const d = insetLinkShift(v[0], v[1], false); M.setView(d.x, d.y, v[2]);
        linkView = { x: d.x, y: d.y, px: v[2], at: { s: M.view.s, ox: M.view.ox, oy: M.view.oy } };
      }
    } catch (e) { console.warn("[taifas] enlace no válido:", e.message); }
  }
  function setupHashSync() {
    // at most 300 ms after the first change: a pending write is not pushed back (the view event fires on every frame,
    // so re-arming it waited for the end of every flight and highlight pulse)
    const queue = () => { if (!hashT) hashT = setTimeout(writeHash, 300); };
    M.on("view", queue); // every frame: pans, zooms, flights, lens redraws
    document.addEventListener("click", queue, true); // panels, advisors, city view, explorer
    window.addEventListener("keyup", queue);
    window.addEventListener("hashchange", applyHash); // a hash pasted into the address bar (standalone page)
    A.shareURL = () => {
      writeHash();
      const h = stateHash(), base = location.href.split("#")[0];
      return /^(about|data):/.test(base) ? "#" + h : base + (h ? "#" + h : "");
    };
  }

  // On portrait phones the Canarias box (west of Galicia) makes Spain 1.5x wider than the peninsula, and the map
  // is width-limited, so everything is drawn small. There we move the box under Andalucía, over the empty
  // south of the frame, by a whole hex-lattice step so the grid stays aligned. Follows the orientation (resize).
  const insetBelowWanted = () => window.innerWidth < window.innerHeight && window.innerWidth < 700;
  let insetBelow = false, insetMembers = null, insetMove = null; // insetMove: the box's original place and the shift "below" applies
  /** v= is in the data's own coordinates: a view centred in the moved box (with a margin well short of Melilla) is written at the
   * box's real place (toData), and a point in the real box is read into the moved one, so a link means the same on every screen */
  function insetLinkShift(x, y, toData) {
    const k = insetBelow && insetMove, m = 20000;
    if (!k) return { x, y };
    const b = k.box, sx = toData ? k.dx : 0, sy = toData ? k.dy : 0;
    if (x < b[0] + sx - m || x > b[2] + sx + m || y < b[1] + sy - m || y > b[3] + sy + m) return { x, y };
    return toData ? { x: x - k.dx, y: y - k.dy } : { x: x + k.dx, y: y + k.dy };
  }
  /** move the inset (and what is in it) under Andalucía (below=true) or back to its original place; returns the shift applied */
  function moveInsetBelow(D, below) {
    const hx = D.hexes, ins = hx && hx.insets && hx.insets[0];
    if (!ins || !ins.box || below === insetBelow) return null;
    const R = hx.hexR || 5773.5, dq = 77, dr = -34, sg = below ? 1 : -1;
    const dx = sg * R * Math.sqrt(3) * (dq + dr / 2), dy = sg * 1.5 * R * dr;
    const b = ins.box, c = hx.cols, g = D.geo || {};
    if (below) insetMove = { box: b.slice(), dx, dy };
    if (!insetMembers) {
      // what belongs to the inset is decided once, in the original place (the moved box may overlap other things)
      const inBox = (x, y, m) => x >= b[0] - m && x <= b[2] + m && y >= b[1] - m && y <= b[3] + m;
      const hexes = [];
      for (let i = 0; i < c.x.length; i++) if (inBox(c.x[i], c.y[i], 0)) hexes.push(i);
      const objs = [].concat(D.cities || [], D.wonders || [], g.provLabels || []).filter((o) => o && o.x != null && inBox(o.x, o.y, 0));
      // the Atlantic label just south of the old box would end up over Morocco
      const sea = g.seaLabels, seaBelow = sea && sea.filter((sl) => !inBox(sl.x, sl.y, 60000));
      insetMembers = { hexes, objs, sea, seaBelow };
    }
    insetMembers.hexes.forEach((i) => { c.x[i] += dx; c.y[i] += dy; });
    insetMembers.objs.forEach((o) => { o.x += dx; o.y += dy; });
    if (insetMembers.sea) g.seaLabels = below ? insetMembers.seaBelow : insetMembers.sea;
    ins.box = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
    insetBelow = below;
    return { dx, dy, box: b };
  }
  /** on resize: put the inset where the new orientation wants it and keep the map consistent */
  function followInsetPlacement() {
    const old = M.view, { W, H } = M.size();
    const wx = (W / 2 - old.ox) / old.s, wy = -(H / 2 - old.oy) / old.s; // data coords at the old screen centre
    const sh = moveInsetBelow(DATA, insetBelowWanted());
    if (!sh) return;
    M.relayout(DATA);
    // the user was looking into the box: keep it under their eyes (an untouched map is refitted anyway)
    const b = sh.box;
    if (!A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit(false);
    else if (wx >= b[0] && wx <= b[2] && wy >= b[1] && wy <= b[3]) {
      const r = $("map").getBoundingClientRect(); // already the new size (the map's own resize runs after this)
      old.ox = r.width / 2 - (wx + sh.dx) * old.s; old.oy = r.height / 2 + (wy + sh.dy) * old.s;
    }
  }

  function loadCanvasFonts() {
    // weights used only on the canvas are never requested by the DOM: ask for them, then redraw the labels
    if (!document.fonts || !document.fonts.load) return;
    const SC = '"Alegreya Sans SC"';
    const specs = [`800 16px ${SC}`, `700 16px ${SC}`, `600 12px ${SC}`, `500 16px ${SC}`, `16px ${SC}`, '16px "IM Fell English SC"', 'italic 16px "IM Fell English"', '12px "Alegreya Sans"'];
    Promise.all(specs.map((f) => document.fonts.load(f).catch(() => null))).then(() => M.invalidate());
  }

  // ---------------------------------------------------------------- fly helpers
  function flyTarget() {
    A.updateFitRect();
    const fr = M._fitRect;
    return { x: fr.x + fr.w / 2, y: fr.y + fr.h / 2 };
  }
  function flyToHex(i, hexPx) {
    if (i == null || i < 0) return;
    A.userMoved = true;
    const at = flyTarget();
    M.flyTo(cols.x[i], cols.y[i], hexPx || Math.max(M.hexPx(), 16), at);
  }
  function flyToList(list, hexPx) {
    if (!list || !list.length) return;
    if (list.length > 3) { A.userMoved = true; M.flyToHexes(list, flyTarget(), hexPx); } else flyToHex(list[0], hexPx);
  }
  let provHexes = null;
  function provHexList(p) {
    if (!provHexes) { provHexes = new Map(); for (let i = 0; i < cols.prov.length; i++) { const k = cols.prov[i]; if (!provHexes.has(k)) provHexes.set(k, []); provHexes.get(k).push(i); } }
    return provHexes.get(p) || [];
  }
  function highlightMuni(code, fallbackHex) {
    const d = M.data();
    const list = (code != null && d.muniHexes.get(code)) || (fallbackHex != null && fallbackHex >= 0 ? [fallbackHex] : []);
    M.setHighlight(list, true);
    return list;
  }
  function focusHex(i, opts) {
    if (i == null || i < 0) return;
    opts = opts || {};
    const code = cols.muni ? cols.muni[i] : null;
    highlightMuni(code, i);
    // open the inspector first so the fly target accounts for the panel / sheet it takes
    if (!U.isMobile()) A.pin(i, opts.target);
    else if (opts.inspect) { M.setSelected(i); A.renderInspector(i, opts.target); A.openSheet("inspector"); }
    flyToHex(i, opts.hexPx || 20);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})(window.T);
