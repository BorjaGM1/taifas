/* TAIFAS — UI: the «?» help (how to read the map, the general's cheat sheet for mouse, touch and keys, the share link) and
 * the «Almanaque del Reino» in the same #modal, by sections: how it was made, yields, terrain, lenses, resources, wonders,
 * sources, notes. Each section is drawn from the data when it is shown; a key the data lacks is left out, never breaks. */
"use strict";
(function (T) {
  const U = T.U;
  const $ = (id) => document.getElementById(id);
  /** Almanaque sections: key (A.openAlmanac, al= in the link), tab label, heading icon */
  const SECTIONS = [["como", "Cómo se hizo", "🧭"], ["rendimientos", "Rendimientos", "⚖️"], ["terreno", "Terreno", "⛰️"],
    ["lentes", "Lentes", "🔍"], ["recursos", "Recursos", "💎"], ["maravillas", "Maravillas", "🏛️"], ["fuentes", "Fuentes", "📚"],
    ["avisos", "Avisos y notas del cronista", "✒️"]];
  const SEC_KEYS = SECTIONS.map((s) => s[0]);
  const SRC_GROUPS = [["territorio", "Territorio y relieve"], ["gente", "Gente"], ["economia", "Economía y turismo"],
    ["clima", "Clima y riesgos"], ["osm", "OpenStreetMap"], ["curadas", "Wikidata y listas curadas"]];
  const LENS_GROUPS = [["base", "Base"], ["serio", "Clásicas"], ["meme", "Castizas"]];
  const WONDER_KINDS = [["cultural", "Culturales"], ["natural", "Naturales"], ["moderna", "Modernas"], ["meme", "Meme"]];
  const LEVEL = { hex: "por hexágono", muni: "por municipio", prov: "por provincia", ccaa: "por comunidad autónoma" };
  const SCALE = { seq: "lineal", log: "logarítmica", div: "divergente", cat: "por categorías" };
  // the Tesoro del Reino (ui/topbar.js) adds these sources up; said here while meta.sources[].usedFor.also does not say it
  const TESORO = { ine_padron: "súbditos", ine_cre: "PIB", ine_epa: "paro", osm: "bares, templos y rotondas" };
  const esc = (s) => U.esc(s == null ? "" : s);
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const r4 = (x) => (x ? +x.toPrecision(4) : 0); // «11.080», not «11.083,84»
  const pct = (w) => Math.round(w * 100) + " %";
  /** «2026-11-26» → «26 de noviembre de 2026» (and «, a las 05:15» when it brings the hour) */
  function fmtDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(s || ""));
    if (!m) return s ? String(s) : "";
    const d = new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
    return m[4] ? d + ", a las " + m[4] : d;
  }
  /** a link named after what it opens («Tabla 65349 del INE»), never «enlace» */
  function linkName(url) {
    let u;
    try { u = new URL(url); } catch (e) { return ""; }
    const host = u.hostname.replace(/^www\./, ""), path = decodeURIComponent(u.pathname);
    if (host === "ine.es" && u.searchParams.get("t")) return "Tabla " + u.searchParams.get("t") + " del INE";
    const eu = /databrowser\/view\/([^/]+)/.exec(path);
    if (host === "ec.europa.eu" && eu) return "Tabla " + eu[1] + " de Eurostat";
    const gh = /^\/[^/]+\/([^/]+)/.exec(path);
    if (host === "github.com" && gh) return "Repositorio " + gh[1] + " en GitHub";
    if (/wikipedia\.org$/.test(host) && /^\/wiki\//.test(path)) return "«" + path.slice(6).replace(/_/g, " ") + "» en Wikipedia";
    if (host === "openstreetmap.org" && /copyright/.test(path)) return "Licencia y créditos de OpenStreetMap";
    if (host === "query.wikidata.org") return "Consultas SPARQL de Wikidata";
    if (/\.pdf$/i.test(path)) return "Informe en PDF (" + host + ")";
    if (/\.csv$/i.test(path)) return "Fichero CSV (" + host + ")";
    return "Página en " + host;
  }
  /** «CORINE Land Cover 2018 (servicio WMS…)» → «CORINE Land Cover 2018»: for the short mentions */
  const shortSrc = (s) => String(s.nameEs || s.name || s.id || "").split(/\s+\(|:\s/)[0];

  (T.ui = T.ui || {}).help = function (A) {
    const { S, DATA } = A;
    const touch = () => !!(window.matchMedia && window.matchMedia("(hover: none)").matches);
    let modalReturn = null, view = null; // view: "help" («?») or "alm" (the Almanaque) while the modal is open
    const saved = U.lsGet("almanac", null);
    S.almanac = SEC_KEYS.includes(saved) ? saved : "como"; // the section the Almanaque reopens on
    const card = () => $("modal").querySelector(".modal-card");

    /** «?»: the short help. section "keys" scrolls to the cheat sheet (opened with the «?» key); a click passes an event: top.
     * An Almanaque section name opens the Almanaque there */
    function openModal(section) {
      if (typeof section === "string" && SEC_KEYS.includes(section)) return openAlmanac(section);
      if ($("modal").hidden) modalReturn = document.activeElement;
      view = "help";
      card().classList.remove("alm");
      card().classList.add("hp");
      renderAbout();
      $("modal").hidden = false;
      const c = card(), sec = section === "keys" && $("chuleta");
      c.scrollTop = 0;
      if (sec) c.scrollTop = sec.getBoundingClientRect().top - c.getBoundingClientRect().top - 12;
      const x = $("modal").querySelector(".modal-x");
      if (x) x.focus({ preventScroll: true });
    }
    function closeModal() {
      $("modal").hidden = true;
      view = null;
      if (modalReturn && modalReturn.focus && document.contains(modalReturn)) modalReturn.focus();
      modalReturn = null;
    }
    /** A.openAlmanac(section): the Almanaque on that section; without one, on the last section read (or «Cómo se hizo»).
     * An unknown section (a broken al= link) is ignored */
    function openAlmanac(section) {
      if (section && !SEC_KEYS.includes(section)) return;
      const key = section || (SEC_KEYS.includes(S.almanac) ? S.almanac : "como");
      if ($("modal").hidden) modalReturn = document.activeElement;
      view = "alm";
      card().classList.remove("hp");
      card().classList.add("alm");
      card().scrollTop = 0;
      renderAlmanac();
      $("modal").hidden = false;
      showSection(key);
      const tab = $("almTab-" + key);
      if (tab) tab.focus({ preventScroll: true });
    }
    /** A.almanacSection(): the Almanaque section on screen, or null (closed, or the «?» help) */
    function almanacSection() { return !$("modal").hidden && view === "alm" ? S.almanac : null; }

    function setupAbout() {
      $("btnAbout").addEventListener("click", openModal);
      const ba = $("btnAlmanac");
      if (ba) ba.addEventListener("click", () => openAlmanac());
      $("modal").addEventListener("click", (e) => { if (e.target === $("modal")) closeModal(); });
      $("aboutBody").addEventListener("click", (e) => { if (e.target.closest("#btnShareHelp")) copyLink(); });
      $("aboutBody").addEventListener("click", (e) => { if (e.target.closest("[data-eggs-reset]")) forgetEggs(); });
      $("aboutBody").addEventListener("click", onAlmanacClick);
      $("aboutBody").addEventListener("keydown", onTabKey);
      $("modal").addEventListener("keydown", (e) => {
        // «?» inside the Almanaque: the cheat sheet (app.js would close the modal)
        if (e.key === "?" && view === "alm" && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault(); e.stopPropagation(); openModal("keys"); return;
        }
        // keep Tab inside the dialog while it is open
        if (e.key !== "Tab") return;
        const f = Array.from($("modal").querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.disabled && x.offsetParent !== null && x.tabIndex >= 0);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
        else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
      });
    }
    // ---- «Copiar enlace del reino». Inside claude.ai the page runs in a sandboxed frame: the address bar never shows
    // the hash and the clipboard may be blocked, so the link is also shown in a selectable field. Never throws.
    function copyLink() {
      const out = $("shareOut"), field = $("shareField"), note = $("shareNote");
      let url = "", framed = true;
      try { url = A.shareURL ? A.shareURL() : location.href; } catch (e) { url = location.href; }
      try { framed = window.top !== window; } catch (e) { /* cross-origin parent: framed */ }
      if (framed && url.indexOf("#") > 0) url = url.slice(url.indexOf("#")); // the frame's own address opens nothing for anyone else
      const show = (msg) => { field.value = url; note.textContent = msg; out.hidden = false; field.focus(); field.select(); };
      const legacy = () => { try { show(""); return document.execCommand("copy"); } catch (e) { return false; } };
      // the note sits under the field (a toast would hide behind the modal)
      const done = (ok) => show(framed
        ? (ok ? "Copiado. Ojo: el mapa vive dentro de claude.ai y su barra de direcciones no cambia; la vista va en la parte desde «#»." :
                "El mapa vive dentro de claude.ai y aquí no se puede copiar solo. Selecciona y copia a mano; la vista va en la parte desde «#».")
        : (ok ? "Copiado. Pégalo donde quieras presumir de taifa." : "El navegador no deja copiar solo. Selecciona y copia a mano."));
      let p = null;
      try { if (navigator.clipboard && navigator.clipboard.writeText) p = navigator.clipboard.writeText(url); } catch (e) { p = null; }
      if (p && p.then) p.then(() => done(true), () => done(legacy()));
      else done(legacy());
    }
    const kbd = (keys) => keys.map((k) => `<kbd>${U.esc(k)}</kbd>`).join(" ");
    const SHORTCUTS = [
      [["W", "A", "S", "D"], "o las flechas: mover el mapa"], [["+", "−"], "acercar / alejar"], [["0"], "volver a ver toda España (también Inicio, como ⌂)"],
      [["L"], "siguiente lente"], [["⇧", "L"], "lente anterior"], [["R"], "mostrar / ocultar recursos"],
      [["/"], "buscar municipio (también ⌘K o Ctrl+K)"], [["?"], "esta chuleta"], [["Esc"], "cerrar lo de encima, capa a capa"],
    ];
    const MOUSE = [["Arrastrar", "mover el mapa"], ["Rueda", "acercar / alejar hacia el cursor"], ["Doble clic", "acercar ×2"],
      ["Clic en una casilla", "la ficha de su taifa; con el Inspector abierto, la fija en él"], ["Clic en una ciudad", "su ficha"],
      ["Arrastrar en la leyenda", "quedarte con un tramo de la escala"], ["⌂", "volver a ver toda España"]];
    const TOUCH = [["Arrastra", "mover el mapa"], ["Pellizca", "acercar / alejar"], ["Toca dos veces", "acercar ×2"],
      ["Toca una casilla", "el Inspector, con la ficha de su taifa"], ["Toca una ciudad", "su ficha"],
      ["Toca o arrastra la leyenda", "quedarte con un tramo de la escala"], ["⌂", "volver a ver toda España"],
      ["Abajo", "🔍 Lentes, 🧔 Consejo y 📊 Explorar"]];
    const gestures = (rows) => `<dl class="hp-dl">${rows.map(([k, d]) => `<dt>${U.esc(k)}</dt><dd>${U.esc(d)}</dd>`).join("")}</dl>`;

    /** the «?» help: how to read the map and the cheat sheet, in one screen; in words for a finger on touch screens */
    function renderAbout() {
      const m = DATA.meta || {}, tc = touch(), np = m.counts && m.counts.provincias;
      const rank = np ? `«#3 de ${U.fmt(np)}» es su puesto entre las ${U.fmt(np)} provincias` : "«#3» es su puesto entre las provincias";
      const read = (tc ? [
        `<b>Lentes</b> (🔍 abajo): recolorean las casillas con un dato real: renta, siesta, bares… La leyenda da la escala; el rayado gris es «sin dato».`,
        `<b>Casillas</b>: toca una y el Inspector dice su municipio, su terreno y sus ocho rendimientos (Comida, Oro…).`,
        `<b>Ciudades y taifas</b>: toca una ciudad para abrir su ficha; desde el Inspector, «📜 Ficha de la taifa» abre la de su provincia. Allí ${rank}: el #1 tiene el valor más alto, y ▲▼ la comparan con la mediana de España.`,
        `<b>Consejo y Explorar</b>: los asesores comentan el reino (sus avisos te llevan allí); el Explorador cruza dos datos con tabla y gráfico.`,
      ] : [
        `<b>Lentes</b> (a la izquierda, o la tecla L): recolorean las casillas con un dato real: renta, siesta, bares… La leyenda da la escala y el histograma; el rayado gris es «sin dato».`,
        `<b>Casillas</b>: el catalejo junto al cursor dice el municipio, el terreno y qué hará el clic; el Inspector, los ocho rendimientos (Comida, Oro…).`,
        `<b>Ciudades y taifas</b>: clic en una ciudad para abrir su ficha; en cualquier otra casilla, la de su taifa (la provincia). Allí ${rank}: el #1 tiene el valor más alto, y ▲▼ la comparan con la mediana de España.`,
        `<b>Asesores y Explorador</b>: los asesores comentan el reino (sus avisos te llevan allí); el Explorador 📊 cruza dos datos con tabla y gráfico.`,
      ]).map((t) => `<li>${t}</li>`).join("");
      const cheat = tc ? `<div class="hp-col"><h4>Con el dedo</h4>${gestures(TOUCH)}</div>` :
        `<div class="hp-col"><h4>Con el ratón</h4>${gestures(MOUSE)}</div>` +
        `<div class="hp-col"><h4>Con el teclado</h4><p class="muted chuleta-sub">Para mandar con el teclado, como en los buenos tiempos.</p>` +
        `<dl class="chuleta">${SHORTCUTS.map(([k, d]) => `<dt>${kbd(k)}</dt><dd>${U.esc(d)}</dd>`).join("")}</dl></div>`;
      const readHtml = `<h3>Cómo leer el mapa</h3><ul class="hp-read">${read}</ul>`, cheatHtml = `<h3 id="chuleta">Chuleta del general</h3><div class="hp-cheat">${cheat}</div>`;
      // phones in landscape: one short screen cannot hold both; the cheat sheet goes first, in sight without scrolling
      const short = !!(window.matchMedia && window.matchMedia("(max-height: 500px)").matches);
      $("aboutBody").innerHTML = `<div class="about hp-wrap"><h2 id="aboutTitle">${U.esc(m.title || "TAIFAS")}</h2><div class="about-sub">${U.esc(m.subtitle || "España en hexágonos")}</div>` +
        (short ? cheatHtml + readHtml : readHtml + cheatHtml) +
        `<p class="hp-alm"><button class="btn btn-small btn-gold" type="button" data-alm>📜 Almanaque del Reino</button>` +
        `<span>Cómo se hizo, rendimientos, lentes, recursos, maravillas y fuentes, por secciones.</span></p>` +
        `<div class="share-row"><button class="btn btn-small btn-gold" id="btnShareHelp" type="button">🔗 Copiar enlace del reino</button>` +
        `<span class="muted">Guarda la lente, la ciudad abierta y lo que estás mirando.</span>` +
        `<div id="shareOut" class="share-out" hidden><input id="shareField" type="text" readonly aria-label="Enlace del reino" spellcheck="false"><small id="shareNote"></small></div></div>` +
        eggsHtml() + `</div>`;
    }
    /** «Cuaderno de hallazgos»: the secrets of ui/eggs.js (A.eggs), a riddle each, crossed out with its name once found.
     * Without A.eggs the section is not drawn */
    function eggsHtml(forgot) {
      const E = A.eggs;
      if (!E || typeof E.list !== "function") return "";
      const list = E.list(), n = list.filter((e) => e.found).length;
      const items = list.map((e) => `<li class="hp-egg${e.found ? " on" : ""}">` + (e.found ? `<s>${U.esc(e.hint)}</s> <b class="hp-egg-name">${U.esc(e.name)}</b>` : U.esc(e.hint)) +
        (e.keyboard ? ` <span class="hp-egg-kbd">con teclado</span>` : "") + `</li>`).join("");
      return `<section class="hp-eggs" id="hpEggs" aria-labelledby="hpEggsTitle"><h3 id="hpEggsTitle">Cuaderno de hallazgos</h3>` +
        `<p class="hp-eggs-n" aria-live="polite">Has encontrado <b>${U.fmt(n)}</b> de <b>${U.fmt(list.length)}</b> secretos del reino.` +
        (forgot ? ` Olvidado todo: el reino vuelve a guardarlos.` : n === list.length ? ` Todos: el cronista se quita el sombrero.` : ` Cada uno, con su acertijo:`) + `</p>` +
        `<ul class="hp-eggs-list">${items}</ul>` +
        `<p class="hp-eggs-foot"><button class="btn btn-small" type="button" data-eggs-reset>Olvidarlo todo</button>` +
        `<span class="muted">Borra lo encontrado en este navegador.</span></p></section>`;
    }
    function forgetEggs() {
      if (!A.eggs || typeof A.eggs.reset !== "function") return;
      A.eggs.reset();
      const sec = $("hpEggs");
      if (!sec) return;
      sec.outerHTML = eggsHtml(true);
      const b = document.querySelector("#hpEggs [data-eggs-reset]");
      if (b) b.focus({ preventScroll: true });
    }

    // ---------------------------------------------------------------- Almanaque del Reino
    function renderAlmanac() {
      const tabs = SECTIONS.map(([k, label]) => {
        const lab = k === "avisos" ? `Avisos<span class="alm-tl-x"> y notas del cronista</span>` : U.esc(label);
        return `<button type="button" class="alm-tab" role="tab" id="almTab-${k}" data-sec="${k}" aria-controls="almPanel" aria-selected="false" tabindex="-1">${lab}</button>`;
      }).join("");
      $("aboutBody").innerHTML = `<div class="about alm-wrap"><div class="alm-head"><h2 id="aboutTitle">📜 Almanaque del Reino</h2>` +
        `<div class="alm-tabs" role="tablist" aria-label="Secciones del Almanaque">${tabs}</div></div>` +
        `<div class="alm-body" id="almPanel" role="tabpanel" tabindex="0"></div></div>`;
    }
    /** draw one section into the panel (and remember it: S.almanac, kept for the next visit) */
    function showSection(key) {
      if (!SEC_KEYS.includes(key)) return;
      S.almanac = key;
      U.lsSet("almanac", key);
      const panel = $("almPanel");
      if (!panel) return;
      document.querySelectorAll("#aboutBody .alm-tab").forEach((b) => {
        const on = b.dataset.sec === key;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      panel.setAttribute("aria-labelledby", "almTab-" + key);
      const [, label, icon] = SECTIONS.find((s) => s[0] === key);
      let html = "";
      try { html = RENDER[key](); } catch (err) { console.warn("[taifas] almanaque:", key, err.message); html = `<p class="muted">Esta sección no ha podido cargarse.</p>`; }
      panel.innerHTML = `<h3 class="alm-title"><span aria-hidden="true">${icon}</span> ${U.esc(label)}</h3>` + html;
      panel.scrollTop = 0;
      if (key === "lentes" && S.lens && S.lens.key) reveal(`[data-lens-card="${CSS.escape(S.lens.key)}"]`, true);
      // a sliding strip (phones in landscape): the chosen tab in sight
      const tab = $("almTab-" + key), strip = tab && tab.parentElement;
      if (strip && strip.scrollWidth > strip.clientWidth) {
        const l = tab.offsetLeft - strip.offsetLeft, r = l + tab.offsetWidth;
        if (l < strip.scrollLeft) strip.scrollLeft = l - 8;
        else if (r > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = r - strip.clientWidth + 8;
      }
    }
    function onTabKey(e) {
      const t = e.target.closest && e.target.closest(".alm-tab");
      if (!t || e.altKey || e.ctrlKey || e.metaKey) return;
      const i = SEC_KEYS.indexOf(t.dataset.sec), n = SEC_KEYS.length;
      const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault();
      const k = SEC_KEYS[(j + n) % n];
      showSection(k);
      $("almTab-" + k).focus();
    }
    function onAlmanacClick(e) {
      const el = e.target.closest("[data-sec], [data-alm], [data-go], [data-lens], [data-w], [data-jump]");
      if (!el || !$("aboutBody").contains(el)) return;
      if (el.dataset.sec) { showSection(el.dataset.sec); return; }
      if (el.hasAttribute("data-alm")) { openAlmanac(el.dataset.alm || undefined); return; }
      if (el.dataset.go) { const [sec, id] = el.dataset.go.split(":"); showSection(sec); if (id) reveal(`[data-src-card="${id}"]`); return; }
      if (el.hasAttribute("data-jump")) { reveal(`[data-group="${el.dataset.jump}"]`); return; } // "" is the «Otras» group
      if (el.dataset.lens) {
        const k = el.dataset.lens;
        if (!S.lenses.some((l) => l.key === k)) return;
        closeModal();
        if (A.hideWelcome) A.hideWelcome();
        A.setLens(k);
        return;
      }
      if (el.dataset.w) flyToWonder(el.dataset.w);
    }
    /** scroll the panel to an element of the section on screen and mark it for a moment. quiet: only if it is not already
     * in sight, and the focus stays where it is (the lens on the map, shown when Lentes opens) */
    function reveal(sel, quiet) {
      const panel = $("almPanel"), el = panel && panel.querySelector(sel);
      if (!el) return;
      const top = el.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      if (!quiet || top + el.offsetHeight > panel.clientHeight) panel.scrollTop += top - 8;
      if (el.matches(".alm-card")) {
        el.classList.remove("alm-flash");
        void el.offsetWidth; // restart the animation
        el.classList.add("alm-flash");
      }
      if (quiet) return;
      if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    }
    /** a wonder of the list: close the Almanaque and fly there, the hex shown in the Inspector (what would cover it goes first) */
    function flyToWonder(id) {
      const w = A.wonderById && A.wonderById.get(id);
      if (!w || w.hex == null || w.hex < 0) return;
      closeModal();
      if (A.hideWelcome) A.hideWelcome();
      if (!$("cityView").hidden) { if (A.fichaCam && A.fichaCam.held && A.fichaCam.held()) A.fichaCam.forget(); A.closeCity(); }
      if (!U.isMobile() && $("advisorPanel").classList.contains("open")) A.closeSheet("advisorPanel");
      A.focusHex(w.hex, { inspect: true, hexPx: 24 });
    }

    // ---- the sections
    const meta = () => DATA.meta || {};
    const sources = () => (Array.isArray(meta().sources) ? meta().sources : []);
    const lensOf = (k) => (S.lenses || []).find((l) => l.key === k) || (DATA.lenses || []).find((l) => l.key === k);
    const yieldOf = (k) => U.YIELDS.find((y) => y.key === k);
    const table = (head, rows) => `<div class="alm-tw"><table class="alm-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead>` +
      `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    /** buttons to the source cards; two with the same short name («Natural Earth») keep their longer one */
    /** chips that jump to a group's heading (<h4 data-group>) further down the section: [key, label (HTML), count] */
    const jumpChips = (aria, list) => (list.length > 1 ? `<nav class="alm-chips alm-jump" aria-label="${aria}">` +
      list.map(([k, label, n]) => `<button type="button" data-jump="${esc(k)}">${label} <b>${U.fmt(n)}</b></button>`).join("") + `</nav>` : "");
    const srcLinks = (list) => {
      const short = list.map(shortSrc), long = (s) => String(s.nameEs || s.name || s.id || "").split(/\s+\(/)[0];
      return list.map((s, i) => `<button type="button" class="alm-link" data-go="fuentes:${esc(s.id)}">${esc(short.indexOf(short[i]) !== short.lastIndexOf(short[i]) ? long(s) : short[i])}</button>`).join(" · ");
    };

    function secComo() {
      const m = meta(), me = m.method || {};
      let h = `<p>España como un mapa de <i>Civilization VI</i>: casillas hexagonales con sus rendimientos, recursos y maravillas. Solo que aquí todo sale de <b>datos públicos reales</b> y cada cifra lleva su fuente. Portugal y Francia no entran en la rejilla: allí hay dragones y franceses, respectivamente.</p>`;
      if (me.grid && me.grid.text) h += `<h4>La rejilla</h4><p>${esc(me.grid.text)}</p>`;
      if (me.cities && me.cities.text) {
        h += `<h4>Qué es una ciudad</h4><p>${esc(me.cities.text)}</p>`;
        const tiers = (me.cities.tiers || []).filter((t) => t && t.n != null);
        if (tiers.length) h += table(["Tamaño en el mapa", "Habitantes", "Ciudades"], tiers.map((t, i) => [
          "Nivel " + esc(t.tier), t.minPop ? U.fmt(t.minPop) + " o más" : i ? "menos de " + U.fmt(tiers[i - 1].minPop) : "—", `<b>${U.fmt(t.n)}</b>`]));
      }
      h += `<h4>Relieve, cubierta y rendimientos</h4><p>Cuándo una casilla es montaña o bosque, en <button type="button" class="alm-link" data-sec="terreno">Terreno</button>; cómo se calcula cada uno de los ocho rendimientos, en <button type="button" class="alm-link" data-sec="rendimientos">Rendimientos</button>; de dónde sale cada dato, en <button type="button" class="alm-link" data-sec="fuentes">Fuentes</button>.</p>`;
      const counts = Object.entries(m.counts || {}).filter(([, v]) => typeof v === "number");
      if (counts.length) h += `<h4>El reino en cifras</h4><div class="alm-counts">${counts.map(([k, v]) => `<div><b>${U.fmt(v)}</b><span>${esc(k)}</span></div>`).join("")}</div>`;
      if (m.built) h += `<p class="alm-built">Datos generados el ${esc(fmtDate(m.built))}.</p>`;
      return h;
    }

    function secRendimientos() {
      const m = meta(), parts = m.howYieldsParts || {}, how = m.howYields || {};
      let h = `<p>Cada casilla tiene ocho rendimientos: los seis de <i>Civilization VI</i> (Comida, Producción, Oro, Ciencia, Cultura y Fe) más dos de la casa, Turismo y Alegría. Son enteros de 0 a 12 calculados solo con datos reales; abajo está qué dato pesa cuánto en cada uno. La receta (qué datos entran y con qué peso) es nuestra, no un indicador oficial.</p>`;
      if (how.escala) h += `<p class="alm-sober">${esc(how.escala)}</p>`;
      const rows = U.YIELDS.map((y) => {
        const p = Array.isArray(parts[y.key]) ? parts[y.key].filter((c) => c && typeof c.weight === "number") : [];
        const comps = p.length ? p.map((c) => `<li><span class="alm-w" aria-hidden="true"><i style="width:${Math.max(2, Math.min(100, c.weight * 100)).toFixed(0)}%"></i></span>` +
          `<span class="alm-wt">${pct(c.weight)}</span><span class="alm-wl">${esc(c.label)}${c.source ? ` <small>${esc(c.source)}</small>` : ""}</span></li>`).join("")
          : how[y.key] ? `<li class="alm-wfull">${esc(how[y.key])}</li>` : "";
        return comps ? `<div class="alm-yrow"><div class="alm-yname"><span class="yi" aria-hidden="true">${y.icon}</span> ${esc(y.label)}</div><ul class="alm-ycomp">${comps}</ul></div>` : "";
      }).join("");
      return h + (rows ? `<div class="alm-yields yield-legend">${rows}</div>` : `<p class="muted">Este reino no trae las recetas de los rendimientos.</p>`);
    }

    function secTerreno() {
      const me = meta().method || {}, t = me.terrain, cv = me.cover, en = A.enums || {};
      let h = "";
      const SYM = { colinas: "⌒", "montaña": "▲", "alta montaña": "▲▲" };
      if (t) {
        h += `<h4>Relieve: cuándo es montaña</h4>` + (t.text ? `<p>${esc(t.text)}</p>` : "");
        const cl = (t.classes || []).filter((c) => c && c.key);
        if (cl.length) h += table(["Muestra", "Relieve", "Regla", "Casillas"], cl.map((c) => [
          `<span class="alm-sw alm-sym" aria-hidden="true">${SYM[c.key] || ""}</span>`, `<b>${esc(cap(c.key))}</b>`, esc(c.rule || ""), `<b>${U.fmt(c.n)}</b>`]));
        if (t.source) h += `<p class="alm-sober">Altitud: ${esc(t.source)}.</p>`;
      }
      if (cv) {
        h += `<h4>Cubierta del suelo</h4><p>${esc(cap(cv.rule || "clase CORINE mayoritaria del hexágono"))}${cv.source ? `, según ${esc(cv.source)}` : ""}.</p>`;
        const cl = (cv.classes || []).filter((c) => c && c.key), covers = en.cover || [];
        if (cl.length) h += table(["Muestra", "Cubierta", "Casillas", "Clases CORINE"], cl.map((c) => {
          const i = covers.indexOf(c.key), col = U.COVER_COLORS[i];
          return [col ? `<span class="alm-sw" style="background:${col}" aria-hidden="true"></span>` : "", `<b>${esc(cap(c.key))}</b>`, `<b>${U.fmt(c.n)}</b>`, esc((c.clc || []).join(", "))];
        }));
      }
      if (!h) {
        // no meta.method: what the map itself knows (the land-cover names and colours)
        const covers = en.cover || [];
        h = covers.length ? `<p>Cada casilla lleva la cubierta del suelo que más superficie ocupa (CORINE 2018) y un relieve: ${esc((en.terrain || []).join(", "))}.</p>` +
          `<div class="alm-chips">${covers.map((c, i) => `<span><i class="alm-sw" style="background:${U.COVER_COLORS[i] || "#888"}"></i>${esc(c)}</span>`).join("")}</div>` :
          `<p class="muted">Este reino no trae el método del terreno.</p>`;
      }
      const srcs = sources().filter((s) => s.usedFor && Array.isArray(s.usedFor.lenses) && s.usedFor.lenses.includes("terreno"));
      return h + (srcs.length ? `<p class="alm-also">Fuentes del Terreno: ${srcLinks(srcs)}</p>` : "");
    }

    // the lens range: 2 % to 98 % of the hexes with data (the span the colour scale spreads over), and the extremes
    const ranges = new Map();
    function rangeOf(l) {
      const vals = l.field && A.cols && A.cols[l.field];
      if (!Array.isArray(vals) || l.scale === "cat") return null;
      if (ranges.has(l.key)) return ranges.get(l.key);
      const v = [];
      for (const x of vals) if (typeof x === "number" && isFinite(x)) v.push(x);
      v.sort((a, b) => a - b);
      const r = v.length ? { lo: U.quantile(v, 0.02), hi: U.quantile(v, 0.98), min: v[0], max: v[v.length - 1], n: v.length, of: vals.length } : null;
      ranges.set(l.key, r);
      return r;
    }
    function lensCard(l) {
      const r = rangeOf(l), rows = [], en = A.enums || {};
      if (l.level && LEVEL[l.level]) rows.push(["Nivel", "dato " + LEVEL[l.level]]);
      if (l.year != null && l.year !== "") rows.push(["Año", esc(l.year)]);
      const nc = (en.cover || []).length, nt = (en.terrain || []).length;
      if (!l.field) rows.push(["Escala", `${nc ? U.fmt(nc) + " " : ""}cubiertas del suelo y ${nt ? U.fmt(nt) + " " : ""}relieves (<button type="button" class="alm-link" data-sec="terreno">ver Terreno</button>)`]);
      else rows.push(["Escala", esc((SCALE[l.scale] || l.scale || "lineal") + (l.center != null ? ", centrada en " + U.fmt(l.center) : ""))]);
      if (r) rows.push(["Rango", `de <b>${esc(U.fmt(r4(r.lo)))}</b> a <b>${esc(U.fmt(r4(r.hi), l.unit))}</b> en el 96 % de los hexágonos; extremos: ${esc(U.fmt(r4(r.min)))} y ${esc(U.fmt(r4(r.max)))}` +
        (r.n < r.of ? `; ${esc(U.fmt(r.of - r.n))} sin dato` : "")]);
      rows.push(["Sentido", l.better === "up" ? "▲ más es mejor" : l.better === "down" ? (l.group === "meme" ? "▼ más es peor (según tu cuñado)" : "▼ más es peor") : "ni mejor ni peor"]);
      if (l.note) rows.push(["Ojo", esc(l.note)]);
      if (l.source) rows.push(["Fuente", esc(l.source)]);
      const srcs = sources().filter((s) => s.usedFor && Array.isArray(s.usedFor.lenses) && s.usedFor.lenses.includes(l.key));
      const on = S.lens && S.lens.key === l.key;
      return `<article class="alm-card alm-lens" data-lens-card="${esc(l.key)}"><h5>${l.icon ? `<span aria-hidden="true">${esc(l.icon)}</span> ` : ""}${esc(l.label)}</h5>` +
        (l.desc ? `<p>${esc(l.desc)}</p>` : "") +
        `<dl class="alm-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` +
        `<div class="alm-acts"><button type="button" class="btn btn-small${on ? "" : " btn-gold"}" data-lens="${esc(l.key)}">${on ? "✓ Ya está en el mapa" : "🗺️ Verla en el mapa"}</button>` +
        (srcs.length ? `<span class="alm-also">En Fuentes: ${srcLinks(srcs)}</span>` : "") + `</div></article>`;
    }
    function secLentes() {
      const lenses = (S.lenses && S.lenses.length ? S.lenses : DATA.lenses || []);
      if (!lenses.length) return `<p class="muted">Este reino ha llegado sin lentes.</p>`;
      const groups = LENS_GROUPS.slice();
      lenses.forEach((l) => { if (!groups.some((g) => g[0] === l.group)) groups.push([l.group, cap(l.group || "Otras")]); });
      const shown = groups.map(([g, label]) => [g, label, lenses.filter((l) => l.group === g)]).filter((x) => x[2].length);
      return `<p>Las ${U.fmt(lenses.length)} lentes recolorean las casillas con un dato. Debajo de cada una, en letra sobria: de qué nivel es el dato, de qué año, cómo es la escala, entre qué valores se mueve, hacia dónde es mejor y de dónde sale. El rango es el que reparte los colores: del 2 % al 98 % de los hexágonos con dato.</p>` +
        jumpChips("Grupos de lentes", shown.map(([g, label, ls]) => [g, esc(label), ls.length])) +
        shown.map(([g, label, ls]) => `<h4 data-group="${esc(g)}">${esc(label)} · ${U.fmt(ls.length)}</h4><div class="alm-cards">${ls.map(lensCard).join("")}</div>`).join("");
    }

    function secRecursos() {
      const m = meta(), rules = m.resourceRules || {}, counts = m.resourceCounts || {};
      const keys = Object.keys(rules).concat(Object.keys(counts).filter((k) => !(k in rules)));
      if (!keys.length) return `<p class="muted">Este reino no trae recursos.</p>`;
      const total = keys.reduce((s, k) => s + (typeof counts[k] === "number" ? counts[k] : 0), 0), nHex = A.cols && A.cols.x ? A.cols.x.length : 0;
      const cards = keys.map((k, i) => {
        const srcs = sources().filter((s) => s.usedFor && Array.isArray(s.usedFor.resources) && s.usedFor.resources.includes(k));
        return `<article class="alm-card alm-res"><h5><span class="alm-ri" aria-hidden="true">${U.RESOURCE_ICONS[k] || "◆"}</span><b>${esc(cap(k))}</b>` +
          (typeof counts[k] === "number" ? `<span class="alm-rn">· ${U.fmt(counts[k])} hexágonos</span>` : "") + `<span class="alm-rk" title="Prioridad">${i + 1}.º</span></h5>` +
          (rules[k] ? `<p>${esc(rules[k])}</p>` : "") + (srcs.length ? `<div class="alm-also">Fuente: ${srcLinks(srcs)}</div>` : "") + `</article>`;
      }).join("");
      return `<p>Cada casilla lleva como mucho un recurso. Si cumple dos reglas, se queda con la que va antes en esta lista: por eso van en este orden.` +
        (total ? ` En total, ${U.fmt(total)} casillas con recurso${nHex ? ` de ${U.fmt(nHex)}` : ""}.` : "") +
        (touch() ? " Se ven al acercar el mapa." : ` Se ven al acercar el mapa, y la tecla <kbd>R</kbd> los muestra u oculta.`) + `</p><div class="alm-cards alm-rcards">${cards}</div>`;
    }

    function secMaravillas() {
      const ws = (DATA.wonders || []).filter((w) => w && w.id);
      if (!ws.length) return `<p class="muted">Este reino ha llegado sin maravillas.</p>`;
      const kinds = WONDER_KINDS.slice();
      ws.forEach((w) => { if (!kinds.some((k) => k[0] === w.kind)) kinds.push([w.kind, cap(w.kind || "Otras")]); });
      const shown = kinds.filter(([k]) => ws.some((w) => w.kind === k));
      return `<p>${U.fmt(ws.length)} maravillas de cuatro tipos, cada una con su dato, su regla para entrar y su fuente. ${touch() ? "Toca" : "Pulsa"} una para volar a ella.</p>` +
        jumpChips("Tipos de maravilla", shown.map(([k, label]) => [k, `${U.WONDER_ICONS[k] || "★"} ${esc(label)}`, ws.filter((w) => w.kind === k).length])) +
        kinds.map(([k, label]) => {
          const list = ws.filter((w) => w.kind === k);
          return list.length ? `<h4 data-group="${esc(k)}">${U.WONDER_ICONS[k] || "★"} ${esc(label)} · ${U.fmt(list.length)}</h4><div class="alm-wonders">` +
            list.map((w) => `<button type="button" class="alm-won" data-w="${esc(w.id)}"><b>${esc(w.name)}</b>` +
              (w.stat ? `<span>${esc(w.stat)}</span>` : "") + `<small>${esc([w.rule, w.source].filter(Boolean).join(" · "))}</small></button>`).join("") + `</div>` : "";
        }).join("");
    }

    function srcCard(s) {
      const u = s.usedFor || {}, uses = [];
      const lenses = (u.lenses || []).map(lensOf).filter(Boolean);
      if (lenses.length) uses.push([lenses.length > 1 ? "Lentes" : "Lente", lenses.map((l) => `<b>${esc(l.label)}</b>`).join(", ")]);
      const ys = (u.yields || []).map(yieldOf).filter(Boolean);
      if (ys.length) uses.push([ys.length > 1 ? "Rendimientos" : "Rendimiento", ys.map((y) => `${y.icon} ${esc(y.label)}`).join(", ")]);
      const rs = (u.resources || []).filter(Boolean);
      if (rs.length) uses.push([rs.length > 1 ? "Recursos" : "Recurso", rs.map((r) => `${U.RESOURCE_ICONS[r] || ""} ${esc(r)}`).join(", ")]);
      const also = (u.also || []).filter(Boolean);
      if (TESORO[s.id] && !also.some((a) => /tesoro/i.test(a))) also.push("Tesoro del Reino (" + TESORO[s.id] + ")");
      if (also.length) uses.push([uses.length ? "También" : "", also.map(esc).join(" · ")]);
      const levels = Array.from(new Set(lenses.map((l) => l.level).filter((v) => LEVEL[v])));
      const rows = [];
      if (s.publisher) rows.push(["Organismo", esc(s.publisher)]);
      if (s.licenseEs || s.license) rows.push(["Licencia", esc(s.licenseEs || s.license)]);
      if (levels.length === 1) rows.push(["Nivel", "dato " + LEVEL[levels[0]]]);
      if (s.year) rows.push(["Año del dato", esc(s.year)]);
      if (s.retrieved) rows.push(["Consultada", esc(fmtDate(s.retrieved))]);
      const name = linkName(s.url);
      return `<article class="alm-card alm-src" data-src-card="${esc(s.id || "")}"><h5>${esc(s.nameEs || s.name)}${s.curated ? ` <span class="alm-seal">curada a mano</span>` : ""}</h5>` +
        (uses.length ? `<div class="alm-k">La usamos para</div><ul class="alm-uses">${uses.map(([k, v]) => `<li>${k ? `<span>${k}:</span> ` : ""}${v}</li>`).join("")}</ul>` : "") +
        (s.note ? `<p><span class="alm-k">Ojo</span> ${esc(s.note)}</p>` : "") +
        `<dl class="alm-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` +
        (s.url && name ? `<a class="alm-out" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(name)} ↗</a>` : "") + `</article>`;
    }
    function secFuentes() {
      const all = sources();
      if (!all.length) return `<p class="muted">Este reino ha llegado sin su lista de fuentes.</p>`;
      const groups = SRC_GROUPS.filter(([g]) => all.some((s) => s.group === g));
      const rest = all.filter((s) => !SRC_GROUPS.some(([g]) => g === s.group));
      if (rest.length) groups.push(["", "Otras"]);
      const of = (g) => (g ? all.filter((s) => s.group === g) : rest);
      return `<p>Las ${U.fmt(all.length)} fuentes del reino, por tema: para qué la usamos, su límite, quién la publica, con qué licencia, de qué año es el dato y cuándo la consultamos.</p>` +
        `<nav class="alm-chips alm-jump" aria-label="Temas">${groups.map(([g, label]) => `<button type="button" data-jump="${esc(g)}">${esc(label)} <b>${U.fmt(of(g).length)}</b></button>`).join("")}</nav>` +
        groups.map(([g, label]) => `<h4 data-group="${esc(g)}">${esc(label)}</h4><div class="alm-cards src-list">${of(g).map(srcCard).join("")}</div>`).join("");
    }

    function secAvisos() {
      const m = meta(), d = m.disclaimers || [], j = m.jokes || [], dropped = m.droppedLenses || [];
      let h = "";
      // the yield rules left the «Cómo se calcula cada rendimiento» drop-down for the Rendimientos section: the notice that
      // still points there (meta.disclaimers, until the data says so) points to the section, and links to it
      const aviso = (x) => esc(String(x).replace(/«Cómo se calcula cada rendimiento», más arriba/, "la sección Rendimientos del Almanaque"))
        .replace("la sección Rendimientos", `la sección <button type="button" class="alm-link" data-sec="rendimientos">Rendimientos</button>`);
      // IM Fell has old-style figures only («0,0» reads «o,o»): the figures of the notes go in the body letter
      const figs = (x) => String(x).split(/(\d+(?:[.,]\d+)*)/).map((s, i) => (i % 2 ? `<span class="alm-n">${esc(s)}</span>` : esc(s))).join("");
      if (d.length) h += `<h4>Avisos</h4><ul class="alm-list">${d.map((x) => `<li>${aviso(x)}</li>`).join("")}</ul>`;
      if (dropped.length) h += `<p class="alm-sober">Lentes que se quedaron fuera por falta de datos: ${esc(dropped.map((x) => (x && (x.label || x.key)) || x).join(", "))}.</p>`;
      if (j.length) h += `<h4>Notas del cronista</h4><ul class="alm-list alm-jokes">${j.map((x) => `<li>${figs(x)}</li>`).join("")}</ul>`;
      return h || `<p class="muted">El cronista no ha dejado notas.</p>`;
    }
    const RENDER = { como: secComo, rendimientos: secRendimientos, terreno: secTerreno, lentes: secLentes, recursos: secRecursos,
      maravillas: secMaravillas, fuentes: secFuentes, avisos: secAvisos };

    return { setupAbout, openModal, closeModal, openAlmanac, almanacSection };
  };
})(window.T);
