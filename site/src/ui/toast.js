/* TAIFAS — UI: toast (one short message at a time, hides itself). It sits over the free part of the map (M.fitRect),
 * never over a ficha or the advisor column, and under the help (#modal). An open search list keeps it just below. */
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
      // the search list open over the map (a word typed in the box, ui/eggs.js): the toast goes below it, not over it
      const sr = $("searchResults"), b = sr && !sr.hidden ? sr.getBoundingClientRect().bottom : 0;
      t.style.top = "";
      if (b > 0 && b + 8 > t.getBoundingClientRect().top) t.style.top = Math.round(b + 8) + "px";
    }
    /** A.toast(msg, ms, kicker): kicker is an optional small line above the message («Secreto 3 de 11 · …») */
    function toast(msg, ms, kicker) {
      const t = $("toast");
      // IM Fell has old-style figures only («0» reads «o») and its «%» reads «⁒»: the figures go in the body letter, as in
      // the Almanaque's notes, with the « %» or « °C» that follows them
      t.textContent = "";
      String(msg == null ? "" : msg).split(/(\u2212?\d+(?:[.,]\d+)*(?:[ \u00a0\u202f]?(?:%|°C))?)/).forEach((s, i) => {
        if (!s) return;
        if (i % 2) { const n = document.createElement("span"); n.className = "toast-n"; n.textContent = s; t.appendChild(n); }
        else t.appendChild(document.createTextNode(s));
      });
      if (kicker) {
        const k = document.createElement("b");
        k.className = "toast-k";
        k.textContent = kicker;
        const sep = document.createElement("span"); // read aloud as a pause between the two lines, not seen
        sep.className = "toast-sep";
        sep.textContent = ". ";
        k.appendChild(sep);
        t.prepend(k);
      }
      t.hidden = false;
      placeToast();
      clearTimeout(toastT);
      toastT = setTimeout(() => (t.hidden = true), ms > 0 ? ms : 4200);
    }

    return { toast, placeToast };
  };
})(window.T);
