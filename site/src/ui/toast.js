/* TAIFAS — UI: toast (one short message at a time, hides itself). It sits over the free part of the map (M.fitRect),
 * never over a ficha or the advisor column, and under the help (#modal). */
"use strict";
(function (T) {
  const M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).toast = function () {
    let toastT = 0;
    /** centre the toast on the free area of the map; ui/layout.js calls it again whenever that area changes */
    function placeToast() {
      const t = $("toast"), fr = M.fitRect && M.fitRect();
      if (t.hidden || !fr || !(fr.w > 0)) return;
      t.style.left = Math.round(fr.x + fr.w / 2) + "px";
      t.style.maxWidth = Math.round(Math.max(160, Math.min(520, fr.w - 16))) + "px";
    }
    function toast(msg, ms) {
      const t = $("toast");
      t.textContent = msg;
      t.hidden = false;
      placeToast();
      clearTimeout(toastT);
      toastT = setTimeout(() => (t.hidden = true), ms > 0 ? ms : 4200);
    }

    return { toast, placeToast };
  };
})(window.T);
