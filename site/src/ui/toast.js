/* TAIFAS — UI: toast (one short message at a time, hides itself). */
"use strict";
(function (T) {
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).toast = function () {
    let toastT = 0;
    function toast(msg) {
      const t = $("toast");
      t.textContent = msg;
      t.hidden = false;
      clearTimeout(toastT);
      toastT = setTimeout(() => (t.hidden = true), 4200);
    }

    return { toast };
  };
})(window.T);
