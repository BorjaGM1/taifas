/* TAIFAS — UI: layout. The map's fit rect (the screen area the panels leave free), side panels folding,
 * bottom sheets opening/closing, and the chrome wiring shared by every panel ([data-close], [data-open], zoom, Escape). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).layout = function (A) {
    const { S } = A;

    const shown = (e) => e && !e.hidden && e.offsetHeight > 0;
    function updateFitRect() {
      const W = window.innerWidth, H = window.innerHeight;
      const ap = $("advisorPanel"), advOpen = ap.classList.contains("open");
      // desktop: an open advisor takes the right-hand column (the CSS moves the dock and the zoom off it with this class)
      document.body.classList.toggle("adv-open", advOpen && !U.isMobile());
      // phone portrait: a sheet down to its title lets the legend and the zoom stand on it (CSS)
      document.body.classList.toggle("sheet-peek", bottomSheets() && SHEETS.some((id) => levels[id] === "peek" && isOpen($(id))));
      const tb = $("topbar").getBoundingClientRect();
      if (U.isMobile()) {
        // R3-navegacion-2, phone landscape: the bottom bar is a compact dock floating over the sea in the bottom right corner and
        // the legend stands in the top left corner, over the Atlantic (r3-navegacion.css): neither takes height or a column
        const land = !bottomSheets();
        let bottom = land ? H - 8 : H - 70, left = 8, right = W - 8;
        // portrait: legend and sheets take the bottom; landscape: they are side columns and take their width
        const reserve = (r) => {
          if (W <= H || r.width > W * 0.6) bottom = Math.min(bottom, r.top);
          else if (r.left >= W / 2) right = Math.min(right, r.left - 8);
          else left = Math.max(left, r.right + 8);
        };
        if (!land && shown($("legend"))) reserve($("legend").getBoundingClientRect());
        // only a sheet that is actually on screen covers the map
        const sheet = Array.from(document.querySelectorAll(".sheet.open, .city-view:not([hidden])")).find(shown);
        if (sheet) reserve(sheet.getBoundingClientRect());
        if (!$("explorer").hidden) bottom = Math.min(bottom, $("explorer").getBoundingClientRect().top);
        if (land && !sheet && shown($("legend"))) left = clearLegend(left, right, tb.bottom, bottom, $("legend").getBoundingClientRect());
        M._fitRect = { x: left, y: tb.bottom, w: Math.max(120, right - left), h: Math.max(120, bottom - tb.bottom), sheet: !!sheet || !$("explorer").hidden };
      } else {
        // reserve the side columns the panels really take; a collapsed panel gives its width back
        const lp = $("lensPanel"), ins = $("inspector"), cv = $("cityView");
        let left = shown(lp) && !lp.classList.contains("collapsed") ? lp.getBoundingClientRect().right + 8 : 16;
        let rightEdge = shown(ins) && !ins.classList.contains("collapsed") ? ins.getBoundingClientRect().left - 8 : W - 16;
        if (shown(cv)) rightEdge = Math.min(rightEdge, cv.getBoundingClientRect().left - 8);
        if (advOpen && shown(ap)) rightEdge = Math.min(rightEdge, ap.getBoundingClientRect().left - 8);
        let bottom = H - 76;
        if (!$("explorer").hidden) bottom = $("explorer").getBoundingClientRect().top;
        if (shown($("advisorBar"))) bottom = Math.min(bottom, $("advisorBar").getBoundingClientRect().top - 4);
        // the legend stays in the bottom-left corner when Lentes is folded: keep the map (and the Canarias inset) clear of it
        const lgr = shown($("legend")) ? $("legend").getBoundingClientRect() : null;
        if (lgr && lgr.top < bottom) left = Math.max(left, lgr.right + 8);
        const x = left, w = Math.max(200, rightEdge - left);
        // the top bar is opaque down to its bottom edge: nothing of the map may be fitted under it
        M._fitRect = { x, y: tb.bottom, w, h: Math.max(160, bottom - tb.bottom),
          sheet: shown(cv) || !$("explorer").hidden || advOpen };
      }
      A.freeRect = M._fitRect; // the free area as the layout last worked it out (app.js, settleFonts)
      fitLensPanel();
      if (A.placeToast) A.placeToast();
    }
    /** phone landscape: the legend stands over the Atlantic, west of Galicia. On a narrower phone (667 px) Galicia and its labels
     * would go under it: the free area then starts further right, just enough (Spain keeps its height while there is width) */
    function clearLegend(left, right, top, bottom, lg) {
      const d = M.data && M.data();
      if (!d || !d.n || !d.X) return left;
      const bb = d.bbox, w = right - left, h = bottom - top;
      const s = Math.min(w / (bb[2] - bb[0]), h / (bb[3] - bb[1])) * 0.96;
      const ox = left + w / 2 - ((bb[0] + bb[2]) / 2) * s, oy = top + h / 2 - ((bb[1] + bb[3]) / 2) * s;
      const ins = A.DATA && A.DATA.hexes && (A.DATA.hexes.insets || [])[0], box = ins && ins.box; // north-up, the Canarias box
      let minX = Infinity;
      for (let i = 0; i < d.n; i++) {
        const sy = d.Y[i] * s + oy;
        if (sy < lg.top - 4 || sy > lg.bottom + 12) continue;
        if (box && d.X[i] >= box[0] && d.X[i] <= box[2] && -d.Y[i] >= box[1] && -d.Y[i] <= box[3]) continue;
        minX = Math.min(minX, d.X[i] * s + ox);
      }
      // 30 px: the town labels west of the coast (Santiago de Compostela)
      const need = lg.right + 30 - (minX - d.R * s);
      return need > 0 && isFinite(need) ? left + 2 * need : left;
    }
    function fitLensPanel() {
      const lp = $("lensPanel"), lg = $("legend"), ins = $("inspector"), ex = $("explorer");
      if (U.isMobile()) { lp.style.maxHeight = ""; ins.style.maxHeight = ""; return; }
      // the explorer (when open) covers the bottom of the screen, legend included
      const exTop = !ex.hidden ? ex.getBoundingClientRect().top : Infinity;
      const lt = Math.min(shown(lg) ? lg.getBoundingClientRect().top : window.innerHeight, exTop);
      lp.style.maxHeight = Math.max(140, lt - lp.getBoundingClientRect().top - 12) + "px";
      ins.style.maxHeight = exTop < Infinity ? Math.max(140, exTop - ins.getBoundingClientRect().top - 12 - 52) + "px" : "";
    }
    /** desktop: × folds a side panel down to its header (and gives its width back to the map); the header unfolds it */
    function setCollapsed(id, on, quiet) {
      const p = $(id);
      p.classList.toggle("collapsed", on);
      const x = p.querySelector(".panel-head [data-close]");
      if (x) {
        x.textContent = on ? "+" : "×";
        x.setAttribute("aria-label", on ? "Desplegar" : "Plegar");
        x.setAttribute("aria-expanded", String(!on));
      }
      if (quiet) return;
      updateFitRect();
      if (!A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit(true);
    }
    function closeSheets(except) {
      ["lensPanel", "inspector", "advisorPanel"].forEach((id) => { if (id !== except) $(id).classList.remove("open"); });
    }
    function openSheet(id) {
      if (A.hideWelcome) A.hideWelcome(); // the welcome «bando» (ui/welcome.js) gives way to whatever opens over the map
      if (U.isMobile()) { closeSheets(id); if (id !== "cityView") A.closeCity(); }
      // desktop: the advisor shares the fichas' column, under them; asked for with a ficha open, the ficha gives way to it
      else if (id === "advisorPanel" && !$("cityView").hidden) A.closeCity();
      $(id).classList.add("open");
      if (id === "advisorPanel" && !S.advisor) $(id).scrollTop = 0; // the Council from its first row, not where the last advisor was left
      updateFitRect();
      // desktop: the advisor column narrows the free area; an untouched map is fitted again into what is left,
      // so a link (#a=...) and a click on the avatar give the same view (while loading, no flight: the boot refits after the fonts)
      if (id === "advisorPanel" && !U.isMobile() && !A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit($("loading").classList.contains("done"));
      // phone landscape (R3-navegacion-2): Lentes and Consejo are a right-hand column; an untouched map is fitted into what it
      // leaves (closing it gives the whole width back: refitAfterSheet). The inspector keeps the hex just touched where it is
      else if ((id === "advisorPanel" || id === "lensPanel") && U.isMobile() && !bottomSheets() && !A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit($("loading").classList.contains("done"));
    }
    function closeSheet(id) {
      if (id === "cityView") return A.closeCity();
      if (id === "explorer") { A.closeExplorer(); return; }
      if (id === "modal") { A.closeModal(); return; }
      if (!U.isMobile() && (id === "lensPanel" || id === "inspector")) {
        const fold = !$(id).classList.contains("collapsed");
        if (fold && id === "inspector") A.unpin(true);
        setCollapsed(id, fold);
        return;
      }
      $(id).classList.remove("open");
      if (id === "advisorPanel") {
        S.advisor = null; A.renderAdvisorBar();
        if (!U.isMobile()) { updateFitRect(); if ((!A.userMoved && !(A.fichaCam && A.fichaCam.held())) || M.sheetFitted()) M.fit(true); return; }
      }
      if (id === "inspector") { S.pinned = -1; M.setSelected(-1); }
      refitAfterSheet();
    }
    /** a sheet closed: if a resize/rotation refitted the map into the strip the sheet left (and nothing moved it since),
     * fit it again to the space now free */
    function refitAfterSheet() { updateFitRect(); if (M.sheetFitted()) M.fit(true); }

    // ---------------------------------------------------------------- phone bottom sheets: three heights and a real handle
    // 'peek' (just the header), 'half' (the default: half the screen for a ficha, their own height for the other sheets)
    // and 'full' (88 %). Portrait only: in landscape the sheets are a side column and the levels do not apply (nor in CSS).
    const SHEETS = ["lensPanel", "inspector", "advisorPanel", "cityView"], LEVELS = ["peek", "half", "full"];
    const levels = (S.sheetLevels = S.sheetLevels || {});
    const bottomSheets = () => U.isMobile() && !window.matchMedia("(max-height: 500px) and (min-aspect-ratio: 1/1)").matches;
    const isOpen = (el) => (el.id === "cityView" ? !el.hidden : el.classList.contains("open"));
    /** the sheet's height down to the bottom of its title (the city or province name, or the panel header) */
    function peekHeight(el) {
      const head = el.querySelector(".cv-name, .panel-head");
      // a panel header ends in its own padding (the next line starts right under it); a ficha's name gets 4 px for its descenders
      const pad = head && head.classList.contains("cv-name") ? 4 : 0;
      const h = head ? head.getBoundingClientRect().bottom - el.getBoundingClientRect().top + el.scrollTop + pad : 64;
      return Math.round(Math.max(56, Math.min(h, window.innerHeight * 0.3)));
    }
    // set on the body: one sheet at a time is open on a phone, and the legend and the zoom read it too
    const setPeekH = (el) => document.body.style.setProperty("--peek-h", peekHeight(el) + "px");
    function setLevel(el, lvl) {
      levels[el.id] = lvl;
      if (lvl === "half") delete el.dataset.level; else el.dataset.level = lvl;
      if (lvl === "peek") { el.scrollTop = 0; setPeekH(el); }
    }
    /** A.sheetLevel(id, 'peek' | 'half' | 'full'): set a phone sheet's height and refit; with no level, the current one */
    function sheetLevel(id, lvl) {
      const el = $(id);
      if (!el || SHEETS.indexOf(id) < 0) return null;
      if (LEVELS.indexOf(lvl) < 0) return levels[id] || "half";
      setLevel(el, lvl);
      updateFitRect();
      return lvl;
    }
    function ensureGrip(el) {
      if (el.firstElementChild && el.firstElementChild.classList.contains("sheet-grip")) return;
      const g = document.createElement("div");
      g.className = "sheet-grip";
      g.setAttribute("aria-hidden", "true");
      el.insertBefore(g, el.firstChild);
    }
    function clearDrag(el) {
      el.classList.remove("sheet-drag", "sheet-anim");
      el.style.removeProperty("--sheet-dy");
      el.style.maxHeight = "";
    }
    /** height the sheet would have at level k (-1 = closed), to pick where a long drag ends */
    function levelHeight(el, k) {
      const H = window.innerHeight, content = el.scrollHeight;
      if (k < 0) return 0;
      if (k === 0) return peekHeight(el);
      return Math.min(content, H * (k === 2 ? 0.88 : el.id === "cityView" ? 0.5 : 0.72));
    }
    let drag = null, animT = 0, closing = false;
    function gripDown(e) {
      const el = e.currentTarget, g = e.target.closest && e.target.closest(".sheet-grip");
      if (!g || g.parentElement !== el || !bottomSheets() || closing || e.button > 0) return;
      e.preventDefault();
      if (animT) { clearTimeout(animT); animT = 0; clearDrag(el); }
      try { g.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
      drag = { el, pid: e.pointerId, y0: e.clientY, h0: el.getBoundingClientRect().height, dy: 0, moved: false };
      el.classList.add("sheet-drag");
    }
    function gripMove(e) {
      const d = drag;
      if (!d || e.pointerId !== d.pid) return;
      const dy = e.clientY - d.y0;
      if (!d.moved && Math.abs(dy) < 6) return;
      d.moved = true; d.dy = dy;
      // down: the sheet slides with the finger (transform only); up: it grows with it, up to the full height
      if (dy >= 0) { d.el.style.maxHeight = ""; d.el.style.setProperty("--sheet-dy", dy + "px"); }
      else { d.el.style.removeProperty("--sheet-dy"); d.el.style.maxHeight = Math.min(d.h0 - dy, window.innerHeight * 0.88) + "px"; }
    }
    function gripUp(e) {
      const d = drag;
      if (!d || e.pointerId !== d.pid) return;
      drag = null;
      const el = d.el, cur = LEVELS.indexOf(levels[el.id] || "half");
      el.classList.remove("sheet-drag");
      let next = cur; // cancelled, or a short drag: back to where it was
      // a level as tall as the sheet is now would change nothing on screen (a short sheet is as tall at 'half' as at 'full')
      const same = (k) => k >= 0 && k <= 2 && k !== cur && Math.abs(levelHeight(el, k) - d.h0) < 2;
      if (e.type !== "pointerup") { /* cancelled */ }
      else if (!d.moved) { next = cur === 1 ? 2 : 1; if (same(next)) next = 0; } // a tap: half <-> full (peek -> half); no taller: down to peek
      // from 'peek' the finger has little more than the tab's height left above the screen edge: half of it closes
      else if (Math.abs(d.dy) > (cur === 0 && d.dy > 0 ? Math.min(80, d.h0 / 2) : 80)) {
        // one level per drag, or further if the finger went past the next one (released nearer to it)
        const hv = d.h0 - d.dy, step = d.dy > 0 ? -1 : 1;
        next = cur + step;
        for (let k = next + step; k >= -1 && k <= 2; k += step) if (Math.abs(levelHeight(el, k) - hv) < Math.abs(levelHeight(el, next) - hv)) next = k;
        next = Math.max(-1, Math.min(2, next));
        while (same(next)) next += step;
        if (next > 2) next = cur; // nothing taller to grow to
      }
      el.classList.add("sheet-anim");
      void el.offsetHeight; // the transition starts from where the finger left the sheet
      if (next < 0) {
        closing = true;
        el.style.maxHeight = "";
        el.style.setProperty("--sheet-dy", (el.getBoundingClientRect().height + 16) + "px");
        animT = setTimeout(() => { animT = 0; closing = false; closeSheet(el.id); clearDrag(el); }, 170);
        return;
      }
      setLevel(el, LEVELS[next]);
      el.style.removeProperty("--sheet-dy");
      el.style.maxHeight = "";
      animT = setTimeout(() => { animT = 0; el.classList.remove("sheet-anim"); refitAfterSheet(); }, 170);
    }
    function setupSheets() {
      // a closed sheet forgets its level (it opens again at 'half'); a ficha re-rendered in #cityView gets its handle back
      const mo = new MutationObserver((recs) => recs.forEach((r) => {
        const el = r.target;
        if (r.type === "childList") {
          ensureGrip(el);
          if (levels[el.id] === "peek") { setPeekH(el); updateFitRect(); }
        } else if (!isOpen(el) && (levels[el.id] || el.dataset.level)) {
          delete levels[el.id]; delete el.dataset.level;
          if (drag && drag.el === el) { drag = null; clearDrag(el); } // closed under the finger (Esc, a tap on the map)
        }
      }));
      SHEETS.forEach((id) => {
        const el = $(id);
        ensureGrip(el);
        el.addEventListener("pointerdown", gripDown);
        el.addEventListener("pointermove", gripMove);
        ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => el.addEventListener(ev, gripUp));
        mo.observe(el, { childList: id === "cityView", attributes: true, attributeFilter: ["class", "hidden"] });
      });
    }
    /** the motto is "short: long"; below 1180 px the CSS shows only the short part (topbar.js may set it after us) */
    function splitMotto() {
      const sub = $("subtitle");
      const split = () => {
        if (sub.querySelector(".sub-long")) return;
        const t = sub.textContent, k = t.indexOf(":");
        if (k < 1) return;
        const a = document.createElement("span"), b = document.createElement("span");
        a.className = "sub-short"; a.textContent = t.slice(0, k);
        b.className = "sub-long"; b.textContent = t.slice(k);
        sub.replaceChildren(a, b);
      };
      new MutationObserver(split).observe(sub, { childList: true });
      split();
    }

    function setupChrome() {
      setupSheets();
      splitMotto();
      document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => closeSheet(b.dataset.close)));
      ["lensPanel", "inspector"].forEach((id) => $(id).querySelector(".panel-head").addEventListener("click", (e) => {
        if (!e.target.closest("[data-close]") && $(id).classList.contains("collapsed")) setCollapsed(id, false);
      }));
      document.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => {
        const id = b.dataset.open;
        if ($(id).classList.contains("open") && U.isMobile()) { closeSheet(id); return; }
        if (id === "advisorPanel") A.renderAdvisor();
        openSheet(id);
      }));
      $("zoomIn").addEventListener("click", () => { A.userMoved = true; M.zoomBy(1.6); });
      $("zoomOut").addEventListener("click", () => { A.userMoved = true; M.zoomBy(1 / 1.6); });
      $("zoomFit").addEventListener("click", () => { updateFitRect(); M.fit(true); });
      window.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        // one layer per press, top-most first
        if (!$("modal").hidden) { A.closeModal(); return; }
        if (A.layersOpen && A.layersOpen()) { A.closeLayers(true); return; } // the «Capas» menu (ui/layers.js)
        if (!$("cityView").hidden) { A.closeCity(); return; }
        if (T.explorer.isOpen()) { closeSheet("explorer"); return; }
        if ($("advisorPanel").classList.contains("open")) { closeSheet("advisorPanel"); return; }
        if (U.isMobile()) {
          const sh = ["inspector", "lensPanel"].find((id) => $(id).classList.contains("open"));
          if (sh) { closeSheet(sh); return; }
        } else if (S.pinned >= 0) { A.unpin(true); return; }
        M.clearHighlight();
      });
    }

    return { updateFitRect, fitLensPanel, setCollapsed, closeSheets, openSheet, closeSheet, refitAfterSheet, setupChrome, sheetLevel };
  };
})(window.T);
