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
      const tb = $("topbar").getBoundingClientRect();
      if (U.isMobile()) {
        let bottom = H - 70, left = 8, right = W - 8;
        // portrait: legend and sheets take the bottom; landscape: they are side columns and take their width
        const reserve = (r) => {
          if (W <= H || r.width > W * 0.6) bottom = Math.min(bottom, r.top);
          else if (r.left > W / 2) right = Math.min(right, r.left - 8);
          else left = Math.max(left, r.right + 8);
        };
        if (shown($("legend"))) reserve($("legend").getBoundingClientRect());
        // only a sheet that is actually on screen covers the map
        const sheet = Array.from(document.querySelectorAll(".sheet.open, .city-view:not([hidden])")).find(shown);
        if (sheet) reserve(sheet.getBoundingClientRect());
        if (!$("explorer").hidden) bottom = Math.min(bottom, $("explorer").getBoundingClientRect().top);
        M._fitRect = { x: left, y: tb.bottom, w: Math.max(120, right - left), h: Math.max(120, bottom - tb.bottom), sheet: !!sheet || !$("explorer").hidden };
      } else {
        // reserve the side columns the panels really take; a collapsed panel gives its width back
        const lp = $("lensPanel"), ins = $("inspector"), cv = $("cityView");
        let left = shown(lp) && !lp.classList.contains("collapsed") ? lp.getBoundingClientRect().right + 8 : 16;
        let rightEdge = shown(ins) && !ins.classList.contains("collapsed") ? ins.getBoundingClientRect().left - 8 : W - 16;
        if (shown(cv)) rightEdge = Math.min(rightEdge, cv.getBoundingClientRect().left - 8);
        let bottom = H - 76;
        if (!$("explorer").hidden) bottom = $("explorer").getBoundingClientRect().top;
        if ($("advisorPanel").classList.contains("open")) bottom = Math.min(bottom, $("advisorPanel").getBoundingClientRect().top);
        if (shown($("advisorBar"))) bottom = Math.min(bottom, $("advisorBar").getBoundingClientRect().top - 4);
        // the legend stays in the bottom-left corner when Lentes is folded: keep the map (and the Canarias inset) clear of it
        const lgr = shown($("legend")) ? $("legend").getBoundingClientRect() : null;
        if (lgr && lgr.top < bottom) left = Math.max(left, lgr.right + 8);
        const x = left, w = Math.max(200, rightEdge - left);
        M._fitRect = { x, y: tb.bottom - 10, w, h: Math.max(160, bottom - tb.bottom + 10),
          sheet: shown(cv) || !$("explorer").hidden || $("advisorPanel").classList.contains("open") };
      }
      fitLensPanel();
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
      if (!A.userMoved) M.fit(true);
    }
    function closeSheets(except) {
      ["lensPanel", "inspector", "advisorPanel"].forEach((id) => { if (id !== except) $(id).classList.remove("open"); });
    }
    function openSheet(id) {
      if (U.isMobile()) { closeSheets(id); if (id !== "cityView") A.closeCity(); }
      $(id).classList.add("open");
      updateFitRect();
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
      if (id === "advisorPanel") { S.advisor = null; A.renderAdvisorBar(); }
      if (id === "inspector") { S.pinned = -1; M.setSelected(-1); }
      refitAfterSheet();
    }
    /** a sheet closed: if a resize/rotation refitted the map into the strip the sheet left (and nothing moved it since),
     * fit it again to the space now free */
    function refitAfterSheet() { updateFitRect(); if (M.sheetFitted()) M.fit(true); }
    function setupChrome() {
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

    return { updateFitRect, fitLensPanel, setCollapsed, closeSheets, openSheet, closeSheet, refitAfterSheet, setupChrome };
  };
})(window.T);
