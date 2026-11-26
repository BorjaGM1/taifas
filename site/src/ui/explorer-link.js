/* TAIFAS — UI: explorer wiring. Opens/closes the data explorer (ui/explorer.js, T.explorer) and links its rows and
 * points to the map: hover highlights, pick pins the inspector and flies there. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).explorerLink = function (A) {
    const { DATA, provNames } = A;

    function setupExplorer() {
      const data = {};
      if (DATA.exM && DATA.exM.cols) data.munis = DATA.exM;
      if (DATA.exP && DATA.exP.cols) data.provs = DATA.exP;
      const btns = [$("btnExplorer"), $("btnExplorer2")];
      if (!data.munis && !data.provs) { btns.forEach((b) => (b.hidden = true)); return; }
      const d = M.data();
      const hexesFor = (ref) => {
        if (ref.ds === "provs") return A.provHexList(ref.code);
        return d.muniHexes.get(ref.code) || (ref.hex != null && ref.hex >= 0 ? [ref.hex] : []);
      };
      let picked = null; // hexes of the last picked row: they keep pulsing when the pointer leaves the table / plot
      T.explorer.init(data, {
        provNames,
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
      A.closeExplorer = () => {
        const fresh = !picked;
        T.explorer.close();
        picked = null;
        document.body.classList.remove("explorer-open");
        A.updateFitRect();
        if ((!U.isMobile() && fresh) || M.sheetFitted()) M.fit(true);
      };
      const toggle = () => {
        if (T.explorer.isOpen()) { A.closeExplorer(); return; }
        if (U.isMobile()) { A.closeSheets(); A.closeCity(); }
        T.explorer.open();
        document.body.classList.add("explorer-open");
        A.updateFitRect();
        // desktop: the explorer takes the bottom of the screen, so refit Spain into what is left
        if (!U.isMobile()) M.fit(true);
      };
      btns.forEach((b) => b.addEventListener("click", toggle));
    }
    // replaced by setupExplorer once the explorer has data
    const closeExplorer = () => { if (T.explorer && T.explorer.close) T.explorer.close(); A.refitAfterSheet(); };

    return { setupExplorer, closeExplorer };
  };
})(window.T);
