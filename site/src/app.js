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
  const missing = []; // optional files that did not load: the boot says so in plain words (missingToast)
  async function getJSON(name, optional) {
    try {
      const r = await fetch("data/" + name, { cache: "no-cache" });
      if (!r.ok) throw new Error("el servidor respondió " + r.status);
      return await r.json();
    } catch (e) {
      // in plain Spanish: the browser's own «Failed to fetch» is a lost connection
      if (!optional) throw new Error(`No se pudo cargar data/${name}: ${e instanceof TypeError ? "no hay conexión con el servidor" : e instanceof SyntaxError ? "el archivo llegó a medias" : e.message}.`);
      console.warn("[taifas] opcional no disponible:", name, e.message);
      missing.push(name);
      return null;
    }
  }
  const MISSING_NAMES = { "geo.json": "las fronteras y los rótulos", "cities.json": "las ciudades", "wonders.json": "las maravillas",
    "lenses.json": "las lentes", "advisors.json": "los asesores", "meta.json": "las fuentes y los avisos",
    "explorer_munis.json": "el Explorador", "explorer_provs.json": "el Explorador" };
  function missingToast(files) {
    const names = Array.from(new Set((files || missing).map((f) => MISSING_NAMES[f] || f)));
    if (!names.length) return;
    const list = names.length > 1 ? names.slice(0, -1).join(", ") + " y " + names[names.length - 1] : names[0];
    const verb = names.length > 1 || /^(los|las) /.test(names[0]) ? "faltan" : "falta"; // «falta el Explorador»
    A.toast(`El reino ha llegado a medias: ${verb} ${list}. Recarga la página para tenerlo entero.`, 9000);
  }
  /** R3-navegacion-5: index.html loads the web fonts' sheet as print (#fontsCss), so their ~150 KB do not share the line with the
   * page and the map's data; they are switched on once the data is in (boot), before the first frame, and the text and the canvas
   * labels take them as they land (the top bar's watcher and fontsReady refit). The forced layout makes the browser ask for the
   * faces in use right away, so document.fonts.ready waits for them */
  function webFonts() {
    const fl = $("fontsCss");
    if (!fl || fl.media === "all") return;
    // html.fonts-wait: the motto shows only its short part until its italic lands (settleFonts), so the top bar keeps its height
    if (document.fonts) document.documentElement.classList.add("fonts-wait");
    fl.media = "all";
    void document.body.offsetHeight;
  }
  const fellIn = () => !!document.fonts && Array.from(document.fonts).some((f) => f.family.replace(/["']/g, "") === "IM Fell English" && f.style === "italic" && f.status === "loaded");
  async function boot() {
    // the page is a fragment that lands in the document's body (build.py): the tab's icon and the description only count in its head
    if (document.head) document.querySelectorAll('link[rel~="icon"], meta[name="description"]').forEach((el) => { if (el.parentNode !== document.head) document.head.appendChild(el); });
    try {
      // R3-navegacion-5: the map does not wait for explorer_munis.json (2 MB, the explorer's and the search's small towns):
      // it comes after the first paint (loadMunis), and A.DATA.exM stays null until then
      const [hexes, geo, cities, wonders, lenses, advisors, meta, exP] = await Promise.all([
        getJSON("hexes.json"), getJSON("geo.json", true), getJSON("cities.json", true), getJSON("wonders.json", true),
        getJSON("lenses.json", true), getJSON("advisors.json", true), getJSON("meta.json", true), getJSON("explorer_provs.json", true),
      ]);
      DATA = { hexes, geo: geo || {}, cities: cities || [], wonders: wonders || [], lenses: lenses || [], advisors: advisors || [], meta: meta || {}, exM: null, exP };
    } catch (e) {
      webFonts(); // the notice in its own letters
      // the hexagon stops turning and the visitor gets a way to try again (the boot is redone from the data on)
      $("loading").innerHTML = `<div class="loading-hex loading-stop"></div><div>El reino no ha cargado</div><div class="muted" style="font-family:var(--body);font-size:var(--fs-4);max-width:420px;text-align:center">${U.esc(e.message)}</div>` +
        `<button type="button" class="btn btn-gold loading-retry" id="loadRetry">Reintentar</button>`;
      $("loadRetry").addEventListener("click", () => {
        $("loading").innerHTML = `<div class="loading-hex"></div><div>Cargando el reino…</div>`;
        missing.length = 0;
        boot();
      });
      $("loadRetry").focus(); // Intro tries again, no tabbing to it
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
    // A.munisPending(): explorer_munis.json is still on its way (what reads it waits, ui/city.js)
    Object.assign(A, { flyToHex, flyToList, provHexList, highlightMuni, focusHex, munisPending: () => munis === "loading" });
    for (const k in UI) Object.assign(A, UI[k](A));
    // opening a sheet may fly the map to it (and A.flyTo* would count that as a move): that automatic flight is not the user's
    ["openCity", "openProvince"].forEach((k) => {
      const open = A[k];
      if (typeof open === "function") A[k] = function () { const was = A.userMoved; try { return open.apply(this, arguments); } finally { A.userMoved = was; } };
    });

    webFonts();
    const fontsReady = document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : Promise.resolve();
    A.setupChrome();
    A.setupTopbar();
    A.updateFitRect();
    // registered before M.init so the fit rect is fresh when the map's own resize handler refits
    window.addEventListener("resize", () => {
      if (U.isMobile()) ["lensPanel", "inspector"].forEach((id) => { if ($(id).classList.contains("collapsed")) A.setCollapsed(id, false, true); });
      A.updateFitRect();
      followInsetPlacement();
      // the untouched map again after ⌂ / «0» (the link has no v=): map.js refits on resize only a map never touched
      if (!A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit(false);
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
    if (A.setupShare) A.setupShare();
    if (A.setupLayers) A.setupLayers();
    if (A.setupMinimap) A.setupMinimap();
    setupKeys();
    applyHash();
    setupHashSync();
    // also on every batch of fonts that lands (they come after the data now, webFonts): the top bar may change height after
    // fontsReady has had its say
    // a later batch of faces («loadingdone») refits only if it changed the free area the layout works out (A.freeRect, ui/layout.js):
    // a view or a free area set by code (a script, the trailer's plates) is not thrown back to Spain fitted between the panels
    const settleFonts = (e) => {
      if (fellIn()) document.documentElement.classList.remove("fonts-wait");
      const late = !!e && e.type === "loadingdone", was = A.freeRect, set = M._fitRect;
      A.updateFitRect();
      const now = A.freeRect;
      if (late && was && now && ["x", "y", "w", "h"].every((k) => Math.abs(was[k] - now[k]) < 0.5)) M._fitRect = set;
      else if (!A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit(false);
      // a link's v= was applied under the fallback font's top bar: centre its point again in the settled free area (if untouched)
      else if (linkView && sameView(M.view, linkView.at)) {
        M.setView(linkView.x, linkView.y, linkPx(linkView.px, linkView.vw, linkView.vh));
        linkView.at = { s: M.view.s, ox: M.view.ox, oy: M.view.oy };
      }
      M.invalidate();
    };
    fontsReady.then(settleFonts);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", settleFonts);
    loadCanvasFonts();
    setTimeout(() => $("loading").classList.add("done"), 60);
    setTimeout(() => { $("loading").hidden = true; }, 600);
    // first visit: the welcome «bando» (ui/welcome.js). A shared link that opened a sheet keeps the screen; the bando waits for a later visit
    const firstVisit = U.lsGet("visited", false);
    // pending: a link's explorer or town that waits for explorer_munis.json
    const busy = !$("cityView").hidden || $("advisorPanel").classList.contains("open") || T.explorer.isOpen() || A.userMoved || !$("modal").hidden || !!pending.ex || !!pending.muni; // userMoved: a v= view; modal: al=
    if (!firstVisit && !busy) { U.lsSet("visited", true); if (A.showWelcome) A.showWelcome(); else A.toast("Bienvenido al reino. Pulsa «?» para aprender a leer el mapa."); }
    missingToast();
    T.app = { S, DATA, openCity: A.openCity, flyToHex, highlightMuni };
    // the link's explorer (and the flight to its town) wait only while the visitor does nothing else: their first own gesture drops them
    const drop = (e) => {
      if (!e.isTrusted) return;
      pending.ex = null;
      if (pending.muni) pending.muni.fly = false;
      ["pointerdown", "keydown"].forEach((ev) => window.removeEventListener(ev, drop, true));
    };
    ["pointerdown", "keydown"].forEach((ev) => window.addEventListener(ev, drop, true));
    loadMunis();
  }

  /** R3-navegacion-5: explorer_munis.json after the first paint. When it lands, A.DATA.exM is filled and «taifas:munis» is
   * dispatched on the document (the search rebuilds its index, the city sheet its rankings, the explorer wakes up); then what a
   * link asked for and had to wait (its explorer, a town with no hex of its own) is applied */
  let munis = "loading"; // "loading" | "ready" | "missing"
  async function loadMunis() {
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); // after the map's first frame
    const exM = await getJSON("explorer_munis.json", true);
    if (exM && exM.cols) {
      DATA.exM = exM;
      munis = "ready";
      try { document.dispatchEvent(new CustomEvent("taifas:munis")); } catch (e) { console.warn("[taifas] taifas:munis:", e.message); }
    } else {
      munis = "missing";
      missingToast(["explorer_munis.json"]);
      try { document.dispatchEvent(new CustomEvent("taifas:munis-missing")); } catch (e) { /* nothing waits for it */ }
    }
    const p = pending;
    if (p.muni) { const m = p.muni; p.muni = null; if (A.goMuni) A.goMuni(m.code, { fly: m.fly }); }
    if (p.ex) { const x = p.ex; p.ex = null; openExplorerFrom(x); }
    writeHash(true);
  }
  /** a link's explorer: ex= (its state, when ui/explorer.js offers T.explorer.state / show) or e=1 */
  function openExplorerFrom(h) {
    const E = T.explorer;
    if (h.ex && typeof E.state === "function" && typeof E.show === "function") { if (!E.isOpen() || E.state() !== h.ex) E.show(h.ex); }
    else if (!E.isOpen() && !$("btnExplorer").hidden && !$("btnExplorer").disabled) $("btnExplorer").click();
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
    // ⌂, «0» and Inicio go back to the starting view (layout.js / map.js): the map is the untouched one again, so the link
    // drops v= and the panels refit it. Captured before map.js's own handler, under the same conditions it fits
    $("zoomFit").addEventListener("click", () => { A.userMoved = false; });
    window.addEventListener("keydown", (e) => {
      const k = e.key;
      if ((k !== "0" && k !== "Home") || e.defaultPrevented || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || !$("modal").hidden) return;
      if (k === "Home" && e.target && e.target.closest && e.target.closest("#explorer, #cityView, .panel, #layersMenu")) return;
      A.userMoved = false;
    }, true);
    window.addEventListener("keydown", (e) => {
      const modal = !$("modal").hidden, k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && k === "k") { e.preventDefault(); if (!modal) focusSearch(); return; }
      if (isTyping(e.target) || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (k === "?") { e.preventDefault(); if (modal) A.closeModal(); else A.openModal("keys"); return; }
      if (modal) return;
      if (k === "/") { e.preventDefault(); focusSearch(); }
      else if (k === "l") cycleLens(e.shiftKey ? -1 : 1);
      else if (k === "r") A.toast((A.toggleResources || M.toggleResources)() ? "Recursos a la vista: el trigo vuelve a brillar." : "Recursos ocultos. El mapa, más limpio que la conciencia de un notario.");
    });
  }

  // ---------------------------------------------------------------- state in the URL hash: #l=bares&c=28079&a=cunado&e=1&al=fuentes&v=x,y,hexPx
  // p=16: the province sheet (INE code), only when no city is open (c= and p= exclude each other). No l=: Terreno.
  // al=: the Almanaque's open section (ui/help.js), when that file offers A.almanacSection / A.openAlmanac
  // round 3 (navegacion): m=28028 the town pinned from the search (INE code), only with no city or province sheet; ex= the
  // explorer's state (T.explorer.state(), beside e=1); k=recursos,rios the layers switched off (ui/layers.js); vw= and vh= the
  // sender's free area in px, beside v=: whoever opens it gets the same stretch of land, whatever their screen
  const LINK_KEYS = ["l", "c", "p", "m", "a", "e", "ex", "al", "k", "v"];
  const pending = { ex: null, muni: null }; // what a link asked for and waits for explorer_munis.json (loadMunis)
  const baseLensKey = () => { const b = S.lenses.find((l) => l.group === "base") || S.lenses[0]; return b ? b.key : null; };
  /** the town the search pinned (S.muni, ui/search.js), while it is still the one shown pinned: desktop, the pinned hex with that
   * target; phone, the inspector sheet open on it */
  function curMuni() {
    const t = S.inspTarget;
    if (!S.muni || !t || String(t.code) !== String(S.muni) || S.cityId || S.provId) return null;
    const on = U.isMobile() ? $("inspector").classList.contains("open") && S.inspHex >= 0 : S.pinned >= 0 && S.pinned === S.inspHex;
    return on ? String(S.muni) : null;
  }
  function stateHash() {
    const p = [];
    if (S.lens && S.lens.key !== baseLensKey()) p.push("l=" + encodeURIComponent(S.lens.key));
    if (S.cityId) p.push("c=" + encodeURIComponent(S.cityId));
    else if (S.provId) p.push("p=" + encodeURIComponent(S.provId));
    else { const m = curMuni() || (pending.muni && pending.muni.code); if (m) p.push("m=" + encodeURIComponent(m)); }
    if (S.advisor && $("advisorPanel").classList.contains("open")) p.push("a=" + encodeURIComponent(S.advisor));
    const E = T.explorer;
    if (E && E.isOpen && E.isOpen()) {
      p.push("e=1");
      if (typeof E.state === "function") { let st = null; try { st = E.state(); } catch (err) { /* no state to share */ } if (st) p.push("ex=" + encodeURIComponent(st).replace(/%2C/g, ",")); }
    } else if (pending.ex) { p.push("e=1"); if (pending.ex.ex) p.push("ex=" + encodeURIComponent(pending.ex.ex).replace(/%2C/g, ",")); }
    if (A.almanacSection && !$("modal").hidden) { const al = A.almanacSection(); if (al) p.push("al=" + encodeURIComponent(al)); }
    const off = A.layersOff ? A.layersOff() : [];
    if (off.length) p.push("k=" + off.map(encodeURIComponent).join(","));
    // an untouched map is left out: whoever opens the link gets Spain fitted to their own screen
    if (A.userMoved) {
      const v = M.getView(), d = insetLinkShift(v.x, v.y, true), fr = M.fitRect();
      p.push("v=" + Math.round(d.x) + "," + Math.round(d.y) + "," + v.hexPx.toFixed(2), "vw=" + Math.round(fr.w), "vh=" + Math.round(fr.h));
    }
    return p.join("&");
  }
  /** v='s radius for this screen: the sender's free area (vw × vh) fits in ours, so the same stretch of land is seen */
  function linkPx(px, vw, vh) {
    const fr = M.fitRect(), kw = vw > 0 ? fr.w / vw : Infinity, kh = vh > 0 ? fr.h / vh : Infinity, k = Math.min(kw, kh);
    return isFinite(k) && k > 0 ? px * k : px;
  }
  /** document.title follows the view («Sevilla · Bares · TAIFAS»), so the browser's history tells the steps apart */
  const shortLens = (l) => String(l.label || l.key).replace(/\s*\(.*\)\s*$/, "").replace(/\s+por\s.*$/, "");
  function viewParts() {
    const parts = [], c = S.cityId && cityById.get(S.cityId);
    if (c) parts.push(c.name); else if (S.provId && provNames[S.provId]) parts.push(provNames[S.provId]);
    if (S.lens && S.lens.key !== baseLensKey()) parts.push(shortLens(S.lens));
    const a = S.advisor && $("advisorPanel").classList.contains("open") && DATA.advisors.find((x) => x.key === S.advisor);
    if (a) parts.push(a.name);
    if (T.explorer && T.explorer.isOpen && T.explorer.isOpen()) parts.push("Explorador");
    return parts;
  }
  function updateTitle() {
    const p = viewParts(), t = p.length ? p.join(" · ") + " · TAIFAS" : "TAIFAS · España en hexágonos";
    if (document.title !== t) document.title = t;
  }
  // History: a change of place (lens, city or province, advisor, explorer, the Almanaque opening or closing) is a new
  // step that Back undoes; camera moves only rewrite the current step. Without pushState (some frames), replaceState.
  // the camera (v=, vw=, vh=), the layers (k=) and the explorer's axes (ex=) are not places either: they rewrite the step
  const placeOf = (h) => (h || "").split("&").filter((kv) => kv && !/^(v|vw|vh|k|ex)=/.test(kv)).map((kv) => (kv.slice(0, 3) === "al=" ? "al" : kv)).join("&");
  let lastHash = null, hashT = 0, linkView = null, navRaw = null; // linkView: the v= view applied from a link and the screen view it gave
  const sameView = (a, b) => Math.abs(a.s / b.s - 1) < 1e-3 && Math.abs(a.ox - b.ox) < 1 && Math.abs(a.oy - b.oy) < 1;
  /** replaceOnly: the address already shows this step (boot, Back / Forward): any difference is written over it */
  function writeHash(replaceOnly) {
    clearTimeout(hashT);
    hashT = 0;
    const h = stateHash();
    if (h === lastHash) return;
    const push = !replaceOnly && lastHash !== null && placeOf(h) !== placeOf(lastHash);
    lastHash = h;
    navRaw = null;
    const url = h ? "#" + h : location.href.split("#")[0];
    let done = false;
    if (push) try { history.pushState(null, "", url); done = true; } catch (e) { /* no new steps in this frame: replace */ }
    if (!done) try { history.replaceState(history.state, "", url); } catch (e) { /* sandboxed frame */ }
    updateTitle();
  }
  function parseHash(s) {
    const h = {};
    String(s || "").replace(/^#/, "").split("&").forEach((kv) => {
      const i = kv.indexOf("=");
      if (i > 0) try { h[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { /* bad escape: skip it */ }
    });
    return h;
  }
  /** apply the whole state of a hash. On boot (no event) a hash naming nothing keeps the defaults (the remembered lens);
   * a link, a paste, Back or Forward apply all of it: what it does not name is closed and no l= means Terreno */
  function applyHash(e, raw) {
    try {
      const h = parseHash(raw == null ? location.hash : raw), boot = !e;
      const full = !boot || LINK_KEYS.some((k) => k in h);
      const lk = h.l && S.lenses.some((l) => l.key === h.l) ? h.l : full ? baseLensKey() : null;
      if (lk && (!S.lens || S.lens.key !== lk)) A.setLens(lk);
      // the layers are not a step: Back / Forward keep the ones on screen (and the step is rewritten with them)
      if (A.applyLayers && (!e || e.type !== "popstate") && ("k" in h || full)) A.applyLayers(String(h.k || "").split(",").filter(Boolean));
      // the Almanaque (al=) or the «?» help: a page over everything, closed by a step that does not name it
      const modalOpen = !$("modal").hidden;
      if (h.al && A.openAlmanac && (!modalOpen || !A.almanacSection || A.almanacSection() !== h.al)) A.openAlmanac(h.al);
      // an unknown section opens nothing; without A.almanacSection there is no telling, and the modal is left alone
      const alShown = !!h.al && (!A.almanacSection || A.almanacSection() === h.al);
      if (!alShown && !boot && !$("modal").hidden) A.closeModal();
      // the explorer opens on municipalities: while explorer_munis.json is on its way, it waits for it (loadMunis)
      const exOpen = T.explorer.isOpen(), exWant = h.e === "1" || !!h.ex;
      if (exWant && munis === "loading") pending.ex = { e: h.e, ex: h.ex };
      else if (exWant) { pending.ex = null; openExplorerFrom(h); }
      else {
        if (full) pending.ex = null;
        if (exOpen && full) A.closeExplorer();
      }
      const advOpen = $("advisorPanel").classList.contains("open");
      if (h.a && DATA.advisors.some((a) => a.key === h.a)) {
        if (h.a !== S.advisor || !advOpen) { S.advisor = h.a; A.renderAdvisorBar(); A.renderAdvisor(); A.openSheet("advisorPanel"); }
      } else if (advOpen && full) A.closeSheet("advisorPanel");
      const city = !!h.c && cityById.has(h.c), prov = !city && !!h.p && !!provNames[h.p] && !!A.openProvince;
      let closed = false;
      if (city) { if (h.c !== S.cityId) A.openCity(h.c); }
      else if (prov) { if (h.p !== S.provId) A.openProvince(h.p); }
      else if (full && !$("cityView").hidden) { A.closeCity(); closed = true; }
      const v = (h.v || "").split(",").map(Number), hasV = v.length === 3 && v.every(isFinite) && v[2] > 0;
      // m=: the town pinned and lit as the search leaves it; flown to only when the link brings no view of its own. A town with no
      // hex of its own waits for explorer_munis.json (it says on which hex it sits)
      let flew = false;
      const wantM = !city && !prov && /^\d{5}$/.test(h.m || "") ? h.m : null;
      if (wantM) {
        if (wantM !== curMuni()) {
          pending.muni = null;
          if (A.goMuni && A.goMuni(wantM, { fly: !hasV, quiet: munis === "loading" })) flew = !hasV;
          else if (munis === "loading") pending.muni = { code: wantM, fly: !hasV };
        }
      } else if (full) {
        pending.muni = null;
        if (curMuni()) { S.muni = null; if (U.isMobile()) A.closeSheet("inspector"); else if (A.unpin) A.unpin(true); M.clearHighlight(); }
      }
      const camera = (again) => {
        if (hasV) {
          A.updateFitRect(); A.userMoved = true; const d = insetLinkShift(v[0], v[1], false), vw = +h.vw, vh = +h.vh;
          M.setView(d.x, d.y, linkPx(v[2], vw, vh));
          linkView = { x: d.x, y: d.y, px: v[2], vw, vh, at: { s: M.view.s, ox: M.view.ox, oy: M.view.oy } };
        } else if (!boot && !flew && (A.userMoved || again)) {
          // this step's map was the untouched one: Spain fitted to the free area again
          A.userMoved = false; A.updateFitRect();
          if (!(A.fichaCam && A.fichaCam.held())) M.fit(true);
        }
      };
      camera(false);
      // a closed ficha puts its own view back a moment later (ui/city.js, returnView): this step's camera has the last word
      if (closed) Promise.resolve().then(() => camera(true));
    } catch (err) { console.warn("[taifas] enlace no válido:", err.message); }
  }
  /** Back / Forward (popstate) or a hash typed in the address bar (hashchange; after a popstate, its twin is skipped) */
  function onNav(e) {
    if (e.type === "hashchange" && location.hash === navRaw) return;
    const raw = location.hash;
    clearTimeout(hashT); hashT = 0;
    applyHash(e, raw);
    lastHash = raw.replace(/^#/, "");
    writeHash(true);
    updateTitle();
    navRaw = location.hash;
  }
  /** A.applyLink(text): a link pasted inside the page (ui/share.js), whole or just the part from «#». A new step (Back
   * undoes it); false if it names nothing of the kingdom */
  function applyLink(text) {
    let s = String(text || "").trim();
    const i = s.indexOf("#");
    s = i >= 0 ? s.slice(i + 1) : s.replace(/^\?/, "");
    s = s.split(/\s/)[0].replace(/[.,;:)>»"']+$/, ""); // pasted from a chat: «…#l=bares&c=41091 mira qué bueno», «…c=41091.», <…>
    // it must name something that exists (#l=nada&c=99999 names nothing): a lens, city, province, advisor, the explorer,
    // a view, or a section of the Almanaque (help.js ignores an unknown one)
    const h = parseHash(s), v = (h.v || "").split(",").map(Number);
    // round 3: a town (m=, a five-figure INE code), the explorer's state (ex=) or the layers switched off (k=, a known key)
    const layerKeys = A.layersOff ? ["recursos"].concat(typeof M.layers === "function" ? (M.layers() || []).map((l) => l.key) : []) : [];
    if (!((h.l && S.lenses.some((l) => l.key === h.l)) || (h.c && cityById.has(h.c)) || (h.p && provNames[h.p]) ||
      (h.a && DATA.advisors.some((a) => a.key === h.a)) || h.e === "1" || (A.openAlmanac && /^(como|rendimientos|terreno|lentes|recursos|maravillas|fuentes|avisos)$/.test(h.al || "")) ||
      (v.length === 3 && v.every(isFinite) && v[2] > 0) || /^\d{5}$/.test(h.m || "") || !!h.ex ||
      String(h.k || "").split(",").some((k) => layerKeys.includes(k)))) return false;
    writeHash(); // a change still waiting keeps its own step
    // into the address first: a sheet reads the link's own v= from it (ui/city.js, fichaCam)
    let inUrl = false;
    try { history.pushState(null, "", "#" + s); inUrl = true; } catch (e) { try { history.replaceState(history.state, "", "#" + s); inUrl = true; } catch (e2) { /* no history here */ } }
    applyHash({ type: "paste" }, s);
    if (inUrl) lastHash = s;
    writeHash(true);
    updateTitle();
    navRaw = location.hash;
    return true;
  }
  function setupHashSync() {
    // at most 300 ms after the first change: a pending write is not pushed back (the view event fires on every frame,
    // so re-arming it waited for the end of every flight and highlight pulse)
    const queue = () => { if (!hashT) hashT = setTimeout(writeHash, 300); };
    M.on("view", queue); // every frame: pans, zooms, flights, lens redraws
    document.addEventListener("click", queue, true); // panels, advisors, city view, explorer
    document.addEventListener("change", queue, true); // the explorer's axes and log boxes (ex=)
    window.addEventListener("keyup", queue);
    window.addEventListener("popstate", onNav); // Back / Forward through the steps
    window.addEventListener("hashchange", onNav); // a hash pasted into the address bar (standalone page)
    A.applyLink = applyLink;
    // the plain map (no hash) is shared as l=terreno: a link that says so, which a paste box can tell from any other text
    A.shareURL = () => {
      writeHash();
      const h = stateHash() || "l=" + encodeURIComponent(baseLensKey() || "terreno"), base = location.href.split("#")[0];
      return /^(about|data):/.test(base) ? "#" + h : base + "#" + h;
    };
    // the boot leaves the address as it found it if it already says this (a fresh visit keeps no #l=terreno); otherwise
    // it is corrected in place, never as a new step
    lastHash = (location.hash || "").replace(/^#/, "");
    writeHash(true);
    updateTitle();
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
