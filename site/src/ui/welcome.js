/* TAIFAS — UI: welcome «bando». A non-blocking card on the first visit: the motto, what this is and three ways in (a joke lens,
 * a city sheet, an advisor). Closed by ×, Esc or the first gesture on the map; the «?» modal brings it back. On phones it is a
 * short sheet over the bottom bar. No figures of its own: every name comes from the data. */
"use strict";
(function (T) {
  const U = T.U;
  const $ = (id) => document.getElementById(id);
  const LENS = "siesta", CITY = "28079", ADVISOR = "cunado";
  (T.ui = T.ui || {}).welcome = function (A) {
    const { S, DATA, cityById } = A;
    let card = null;

    function render() {
      const lens = S.lenses.find((l) => l.key === LENS), city = cityById.get(CITY), adv = (DATA.advisors || []).find((a) => a.key === ADVISOR);
      const start = (k, icon, label, note) => `<button type="button" class="wl-start" data-wl="${k}"><span class="wi" aria-hidden="true">${icon}</span><span><b>${U.esc(label)}</b><small>${U.esc(note)}</small></span></button>`;
      const starts = (lens ? start("lens", "😴", lens.label, "Lente de broma, dato serio: el calor de julio.") : "") +
        (city ? start("city", "🏰", "Abre " + city.name, "Su ficha: medallas, distritos y gremios.") : "") +
        (adv ? start("adv", adv.avatar || "🧔", "Pregunta al " + adv.name.replace(/^El /, ""), "Correlaciones de verdad, conclusiones suyas.") : "");
      card.innerHTML = `<button class="btn-x" type="button" data-wl="close" aria-label="Cerrar el bando">×</button>` +
        `<div class="wl-kicker">Bando de bienvenida</div><h2 class="wl-title" id="wlTitle">Se hace saber</h2>` +
        `<p class="wl-lema">${U.esc((DATA.meta && DATA.meta.subtitle) || "España en hexágonos")}</p>` +
        `<p class="wl-text">Arrastra, acerca y toca lo que quieras: los números son de verdad; el tono, medio en broma.</p>` +
        (starts ? `<div class="wl-label">Por dónde empezar</div><div class="wl-starts">${starts}</div>` : "") +
        `<p class="wl-foot">Este bando vuelve con el botón «?».</p>`;
    }
    function showWelcome() {
      if (!card || !card.hidden) return;
      render();
      card.hidden = false;
      coverInsetTitle();
    }
    function hideWelcome() { if (card) card.hidden = true; }
    /** asked for again from «?»: what would be drawn over it goes first (the explorer; on a phone, any sheet), as when the explorer opens */
    function uncover() {
      if (T.explorer && T.explorer.isOpen && T.explorer.isOpen()) A.closeExplorer();
      if (U.isMobile()) { A.closeSheets(); A.closeCity(); }
    }
    /** where map.js writes the peninsula's «Océano Atlántico»: its first spot, centred on the label point (map.js, sea labels) */
    let measure = null;
    function seaRect() {
      const sl = ((DATA.geo && DATA.geo.seaLabels) || []).find((s) => !s.inset && /Atl/.test(s.text)), M = T.map;
      if (!sl) return null;
      const v = M.view, fs = Math.round(Math.max(12, Math.min(22, M.hexPx() * 2.8)));
      if (!measure) measure = document.createElement("canvas").getContext("2d");
      measure.font = `italic ${fs}px "IM Fell English", Georgia, serif`;
      const w = measure.measureText(sl.text).width + sl.text.length * 1.5, x = sl.x * v.s + v.ox, y = v.oy - sl.y * v.s;
      return { x0: x - w / 2, y0: y - fs / 2, x1: x + w / 2, y1: y + fs / 2 };
    }
    /** portrait phones: the card covers the Canarias box (moved under Andalucía). Its title, which map.js writes 8 px above
     * the box at 12-20 px, must not be left loose over the card's edge: the card reaches up over it (--wl-reach) */
    let reach = 0, fitKey = "";
    function coverInsetTitle() {
      const ins = ((DATA.hexes && DATA.hexes.insets) || [])[0], M = T.map;
      // desktop: the card stands over the Atlantic, right above the box. Measured, not by window height: it drops lines
      // (data-short "1": the extra line; "1 2": the buttons' notes too; "1 2 3": the kicker and the foot; "1 2 3 4": the
      // label, the buttons in a row; "… 5": tighter) until it ends 6 px above the title and needs no scroll bar. It also
      // narrows to keep clear of the banners on its right and starts under the «Océano Atlántico» label when that still fits.
      // Portrait phones: the card at the bottom drops lines (1: kicker and foot; 2: label; 3: tighter; 4: the motto; 5, the
      // low phones: one line, the three ways in beside the ×) to end under the box.
      // The key follows the view, the window and each label render of the map (M._lastRenderMs)
      const v = M.view, b = ins && ins.box, mob = U.isMobile(), portrait = mob && window.innerWidth < window.innerHeight;
      const key = !card.hidden && b && (!mob || portrait) ? [v.s, v.ox, v.oy, innerWidth, innerHeight, M._lastRenderMs].join() : "";
      if (key !== fitKey) {
        fitKey = key;
        card.removeAttribute("data-short");
        card.style.removeProperty("--wl-top");
        card.style.removeProperty("--wl-w");
        if (key) {
          const fs = Math.round(Math.max(12, Math.min(20, M.hexPx() * 2.4)));
          const title = v.oy - b[3] * v.s - 8 - fs, bottom = v.oy - b[1] * v.s + 7, x0 = b[0] * v.s + v.ox - 7, x1 = b[2] * v.s + v.ox + 7;
          const clash = () => { const r = card.getBoundingClientRect(); return (r.right > x0 && r.left < x1 && r.bottom > title - 6 && r.top < bottom) || card.scrollHeight > card.clientHeight + 1; };
          const shorten = (max) => {
            let lvl = 0, short = "";
            card.removeAttribute("data-short");
            while (lvl < max && clash()) { short += (lvl++ ? " " : "") + lvl; card.setAttribute("data-short", short); }
            return !clash();
          };
          if (portrait) shorten(5);
          else {
            // banners whose left end falls between 210 px and the card's edge (+8), above the box's title (what is lower is
            // left to the lines it drops; a banner already under the narrowest card is no reason to narrow it)
            const r0 = card.getBoundingClientRect(), y1 = Math.min(r0.bottom, title - 6), deep = new Set();
            let edge = Infinity;
            if (typeof M.hitLabel === "function") {
              for (let x = r0.left + 210; x <= r0.right + 8 && edge === Infinity; x += 3) {
                for (let y = r0.top; y < y1; y += 5) {
                  const h = M.hitLabel(x, y);
                  if (!h) continue;
                  if (x === r0.left + 210) deep.add(h.id); else if (!deep.has(h.id)) { edge = x; break; }
                }
              }
            }
            // the Canarias title first: narrow and under the sea label; narrow; under the label; as it was
            const sea = seaRect(), narrow = edge < Infinity ? Math.max(210, Math.floor(edge - 8 - r0.left)) : 0;
            for (const [w, s] of (narrow ? [[narrow, true], [narrow, false]] : []).concat([[0, true], [0, false]])) {
              if (w) card.style.setProperty("--wl-w", w + "px"); else card.style.removeProperty("--wl-w");
              card.style.removeProperty("--wl-top");
              card.removeAttribute("data-short");
              if (s) {
                const r1 = card.getBoundingClientRect();
                if (!sea || !(sea.x1 > r1.left && sea.x0 < r1.right && sea.y1 + 6 > r1.top && sea.y0 < r1.bottom)) continue;
                card.style.setProperty("--wl-top", Math.ceil(sea.y1 + 6) + "px");
              }
              if (shorten(5)) break;
            }
          }
        }
      }
      let want = 0;
      if (!card.hidden && ins && ins.box && U.isMobile() && window.innerWidth < window.innerHeight) {
        const v = M.view, top = v.oy - ins.box[3] * v.s;
        const title = top - 8 - Math.max(12, Math.min(20, M.hexPx() * 2.4)) - 4, y = card.getBoundingClientRect().top + reach;
        if (y > title && y < top + 24) want = Math.ceil(y - title); // the box's top edge (nearly) hidden: the title would float
      }
      if (want === reach) return;
      reach = want;
      if (want) card.style.setProperty("--wl-reach", want + "px"); else card.style.removeProperty("--wl-reach");
    }
    function act(k) {
      hideWelcome();
      if (k === "lens" && S.lenses.some((l) => l.key === LENS)) A.setLens(LENS);
      else if (k === "city" && cityById.has(CITY)) A.openCity(CITY);
      else if (k === "adv" && (DATA.advisors || []).some((a) => a.key === ADVISOR)) { S.advisor = ADVISOR; A.renderAdvisorBar(); A.renderAdvisor(); A.openSheet("advisorPanel"); }
    }
    /** the «?» modal is re-rendered on every opening: add the way back to the bando under its subtitle each time */
    function addToHelp(body) {
      const sub = body.querySelector(".about-sub");
      if (!sub || body.querySelector("[data-wl-again]")) return;
      const card2 = body.closest(".modal-card"), ref = $("chuleta"), y0 = ref ? ref.getBoundingClientRect().top : 0;
      sub.insertAdjacentHTML("afterend", '<p class="wl-again"><button type="button" class="btn btn-small" data-wl-again>📜 Volver a leer el bando de bienvenida</button></p>');
      // opened on the shortcut sheet («?» key): keep it where it was scrolled to
      if (card2 && ref && card2.scrollTop > 0) card2.scrollTop += ref.getBoundingClientRect().top - y0;
    }
    function setupWelcome() {
      card = document.createElement("section");
      card.id = "welcome";
      card.className = "welcome";
      card.hidden = true;
      card.setAttribute("role", "region");
      card.setAttribute("aria-labelledby", "wlTitle");
      $("topbar").after(card); // right after the top bar in the Tab order
      card.addEventListener("click", (e) => { const b = e.target.closest("[data-wl]"); if (b) act(b.dataset.wl); });
      // the first gesture on the map dismisses it (it never blocks the map), and so does starting another way: moving or
      // zooming with the keys or the buttons, or picking a lens (the search and the L key close it from their own code)
      ["pointerdown", "wheel"].forEach((ev) => $("map").addEventListener(ev, hideWelcome, { passive: true }));
      T.map.on("moved", hideWelcome);
      document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#zoomIn, #zoomOut, .lens-item, #btnExplorer, #btnExplorer2")) hideWelcome(); }, true);
      // the box it may cover moves with the fit (fonts, top bar, rotation)
      T.map.on("view", () => { if (!card.hidden) coverInsetTitle(); });
      window.addEventListener("resize", () => { if (!card.hidden) coverInsetTitle(); });
      // the card itself changes without the map moving: its height when the web fonts arrive, its top with the top bar's
      const refit = () => { fitKey = ""; if (!card.hidden) coverInsetTitle(); };
      if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", refit);
      if (window.ResizeObserver) new ResizeObserver(refit).observe($("topbar"));
      // Esc: the top layer when it is up (not while typing, not under the «?» modal)
      window.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || card.hidden || !$("modal").hidden) return;
        const t = e.target;
        if (t && (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || t.isContentEditable)) return;
        // a sheet drawn over its title (phone sheets, the explorer) is the top layer instead
        const r = card.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 30));
        if (!top || !card.contains(top)) return;
        e.stopImmediatePropagation();
        hideWelcome();
      }, true);
      const body = $("aboutBody");
      if (body && window.MutationObserver) new MutationObserver(() => addToHelp(body)).observe(body, { childList: true });
      if (body) body.addEventListener("click", (e) => { if (e.target.closest("[data-wl-again]")) { A.closeModal(); uncover(); showWelcome(); } });
    }

    return { setupWelcome, showWelcome, hideWelcome };
  };
})(window.T);
