/* TAIFAS — UI: explorer wiring. Opens/closes the data explorer (ui/explorer.js, T.explorer) and links its rows and
 * points to the map: hover highlights, pick pins the inspector and flies there. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).explorerLink = function (A) {
    const { DATA, provNames } = A;

    // R3: explorer_munis.json may arrive after the map (app.js fires «taifas:munis», A.DATA.exM filled by then): a running
    // explorer takes it in; one that had no data at all starts now, buttons and all
    let called = false, started = false;
    document.addEventListener("taifas:munis", () => {
      const m = (A.DATA || DATA).exM;
      if (!m || !m.cols || !called) return; // before the boot's own setupExplorer: that one finds it
      if (!started) { [$("btnExplorer"), $("btnExplorer2")].forEach((b) => { if (b) b.hidden = false; }); setupExplorer(); }
      else if (T.explorer.addData) T.explorer.addData("munis", m);
    });

    function setupExplorer() {
      if (started) return;
      called = true;
      const data = {}, D0 = A.DATA || DATA;
      if (D0.exM && D0.exM.cols) data.munis = D0.exM;
      if (D0.exP && D0.exP.cols) data.provs = D0.exP;
      const btns = [$("btnExplorer"), $("btnExplorer2")];
      if (!data.munis && !data.provs) { btns.forEach((b) => (b.hidden = true)); return; }
      started = true;
      const d = M.data();
      const hexesFor = (ref) => {
        if (ref.ds === "provs") return A.provHexList(ref.code);
        return d.muniHexes.get(ref.code) || (ref.hex != null && ref.hex >= 0 ? [ref.hex] : []);
      };
      let picked = null; // hexes of the last picked row: they keep pulsing when the pointer leaves the table / plot
      T.explorer.init(data, {
        provNames,
        ccaaNames: A.ccaaNames,
        hover(ref) {
          if (!ref) { if (picked) M.setHighlight(picked, true); else M.clearHighlight(); return; }
          M.setHighlight(hexesFor(ref), false);
        },
        pick(ref) {
          const list = hexesFor(ref);
          if (!list.length) { A.toast("Sin hexágono propio: es un municipio diminuto."); return; }
          // a municipality pins its own (city) hex; a province is only highlighted
          const main = ref.ds === "munis" ? (ref.hex != null && ref.hex >= 0 ? ref.hex : list[0]) : -1;
          const target = main >= 0 ? { code: ref.code, name: ref.name } : null;
          if (U.isMobile()) {
            A.closeExplorer();
            if (main >= 0) { M.setSelected(main); A.renderInspector(main, target); A.openSheet("inspector"); }
          } else {
            picked = list;
            if (main >= 0) A.pin(main, target);
          }
          M.setHighlight(list, true);
          if (list.length > 3) A.flyToList(list, 20); else A.flyToHex(main >= 0 ? main : list[0], 20);
        },
      });
      // desktop: the view before opening, when the user had moved the map (closing returns to it), and oy2, where the
      // opening's slide takes it (same zoom and x). A view off that path means the user moved the map meanwhile: keep it
      let back = null;
      const flyBack = (v) => { const { W, H } = M.size(); M.flyTo((W / 2 - v.ox) / v.s, -(H / 2 - v.oy) / v.s, M.data().R * v.s, { x: W / 2, y: H / 2 }); };
      const onPath = (v) => { const w = M.view; return Math.abs(w.s / v.s - 1) < 1e-3 && Math.abs(w.ox - v.ox) < 1 && w.oy > Math.min(v.oy, v.oy2) - 1 && w.oy < Math.max(v.oy, v.oy2) + 1; };
      A.closeExplorer = () => {
        const fresh = !picked, v = back && onPath(back) ? back : null;
        T.explorer.close();
        picked = null;
        back = null;
        document.body.classList.remove("explorer-open");
        A.updateFitRect();
        // a pick or the user's own move went somewhere on purpose: stay there. Otherwise back to the remembered view, or
        // refit a map still untouched
        if (!U.isMobile() && fresh && v) flyBack(v);
        else if ((!U.isMobile() && fresh && !A.userMoved) || M.sheetFitted()) M.fit(true);
      };
      const toggle = () => {
        if (T.explorer.isOpen()) { A.closeExplorer(); return; }
        if (U.isMobile()) { A.closeSheets(); A.closeCity(); }
        const look = M.getView(); // the point in the middle of what is on screen now
        T.explorer.open();
        document.body.classList.add("explorer-open");
        A.updateFitRect();
        if (U.isMobile()) return;
        // desktop: the explorer takes the bottom of the screen. An untouched map is refitted into what is left; a moved one
        // keeps its zoom and only slides up if the point being looked at went under the explorer
        if (!A.userMoved && !(A.fichaCam && A.fichaCam.held())) { M.fit($("loading").classList.contains("done")); return; }
        const s = M.view.s, fr = M.fitRect();
        back = { s, ox: M.view.ox, oy: M.view.oy, oy2: M.view.oy };
        const sx = look.x * s + M.view.ox, sy = M.view.oy - look.y * s;
        if (sy > fr.y + fr.h) { M.flyTo(look.x, look.y, null, { x: sx, y: fr.y + fr.h / 2 }); back.oy2 = fr.y + fr.h / 2 + look.y * s; }
      };
      btns.forEach((b) => b.addEventListener("click", toggle));
    }
    // replaced by setupExplorer once the explorer has data
    const closeExplorer = () => { if (T.explorer && T.explorer.close) T.explorer.close(); A.refitAfterSheet(); };

    return { setupExplorer, closeExplorer };
  };
})(window.T);
