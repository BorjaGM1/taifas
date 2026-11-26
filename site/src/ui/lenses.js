/* TAIFAS — UI: lens panel (the list of lenses, the active lens and its colour scale). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).lenses = function (A) {
    const { S, DATA, cols, enums } = A;

    function setupLenses() {
      let lenses = DATA.lenses.slice();
      if (!lenses.some((l) => l.group === "base")) lenses.unshift({ key: "terreno", label: "Terreno", group: "base", field: null, desc: "Relieve, cubierta del suelo, ríos y fronteras.", source: "" });
      lenses = lenses.filter((l) => {
        if (l.group === "base" || !l.field) return true;
        const ok = Array.isArray(cols[l.field]);
        if (!ok) console.warn("[taifas] lente sin campo en hexes.json:", l.key, l.field);
        return ok;
      });
      S.lenses = lenses;
      const groups = [["base", "Base"], ["serio", "En serio"], ["meme", "Medio en broma"]];
      const known = new Set(groups.map((g) => g[0]));
      lenses.forEach((l) => { if (!known.has(l.group)) { groups.push([l.group, l.group]); known.add(l.group); } });
      let html = "";
      groups.forEach(([g, label]) => {
        const ls = lenses.filter((l) => l.group === g);
        if (!ls.length) return;
        html += `<div class="lens-group">${U.esc(label)}</div>`;
        ls.forEach((l) => {
          html += `<button type="button" class="lens-item" data-k="${U.esc(l.key)}" title="${U.esc(l.desc || "")}"><span class="lens-swatch" style="background:${swatchCSS(l)}"></span><span>${U.esc(l.label)}</span></button>`;
        });
      });
      $("lensList").innerHTML = html;
      $("lensList").addEventListener("click", (e) => {
        const b = e.target.closest(".lens-item");
        if (!b) return;
        setLens(b.dataset.k);
        if (U.isMobile()) A.closeSheet("lensPanel");
      });
      const saved = U.lsGet("lens", null);
      setLens(lenses.some((l) => l.key === saved) ? saved : (lenses.find((l) => l.group === "base") || lenses[0]).key);
    }
    function swatchCSS(l) {
      if (l.group === "base" || !l.field) return U.gradientCSS([U.COVER_COLORS[4], U.COVER_COLORS[3], U.COVER_COLORS[0], U.COVER_COLORS[6], U.COVER_COLORS[9]]);
      if (l.scale === "cat") return U.gradientCSS(U.CAT.slice(0, 5));
      return U.gradientCSS(U.palette(l.palette, l.scale));
    }
    function scaleFor(l) {
      if (!l.field) return null;
      if (!S.scales[l.key]) S.scales[l.key] = U.buildScale(l, cols[l.field], enums);
      return S.scales[l.key];
    }
    function setLens(key) {
      const l = S.lenses.find((x) => x.key === key) || S.lenses[0];
      S.lens = l;
      U.lsSet("lens", l.key);
      document.querySelectorAll(".lens-item").forEach((b) => b.classList.toggle("on", b.dataset.k === l.key));
      const sc = scaleFor(l);
      M.setLens(sc ? l : null, sc, sc ? cols[l.field] : null);
      A.renderLegend();
      if (S.inspHex >= 0) A.renderInspector(S.inspHex, S.inspTarget);
    }

    return { setupLenses, scaleFor, setLens };
  };
})(window.T);
