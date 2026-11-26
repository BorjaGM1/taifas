/* TAIFAS — UI: search box (municipalities and cities, with common exonyms; picking one pins and flies to it). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).search = function (A) {
    const { DATA, cols, provNames } = A;

    function setupSearch() {
      const idx = new Map(); // code -> entry
      DATA.cities.forEach((c) => idx.set(c.id, { code: c.id, name: c.name, hex: c.hex, prov: c.prov, city: true, pop: c.pop, n: U.norm(c.name) }));
      const ex = DATA.exM && DATA.exM.cols;
      if (ex && ex.code) ex.code.forEach((code, i) => {
        if (idx.has(code)) return;
        idx.set(code, { code, name: ex.name[i], hex: ex.hex ? ex.hex[i] : null, prov: ex.prov ? ex.prov[i] : code.slice(0, 2), pop: ex.pop ? ex.pop[i] : 0, n: U.norm(ex.name[i]) });
      });
      if (cols.muni) for (let i = 0; i < cols.muni.length; i++) {
        const code = cols.muni[i];
        if (code == null || idx.has(code)) continue;
        const nm = cols.muniName ? cols.muniName[i] : code;
        idx.set(code, { code, name: nm, hex: i, prov: cols.prov[i], pop: 0, n: U.norm(nm) });
      }
      // common Spanish exonyms of bilingual names (normalised alias -> INE code)
      const ALIASES = { "la coruna": "15030", "coruna": "15030", "lerida": "25120", "gerona": "17079", "orense": "32054",
        "castellon": "12040", "castellon de la plana": "12040", "alicante": "03014", "elche": "03065", "pamplona": "31201", "iruna": "31201",
        "gijon": "33024", "xixon": "33024", "san sebastian": "20069", "donostia": "20069", "vitoria": "01059", "gasteiz": "01059",
        "bilbo": "48020", "palma de mallorca": "07040" };
      Object.entries(ALIASES).forEach(([a, code]) => { const e = idx.get(code); if (e) (e.a = e.a || []).push(a); });
      const all = Array.from(idx.values());
      const input = $("search"), list = $("searchResults");
      let res = [], sel = 0, lastQ = "";
      const render = () => {
        if (!res.length) {
          if (lastQ.length >= 2) { list.innerHTML = `<li class="empty" aria-disabled="true">Sin resultados para «${U.esc(input.value.trim())}»</li>`; list.hidden = false; }
          else list.hidden = true;
          return;
        }
        list.innerHTML = res.map((r, k) => `<li role="option" class="${k === sel ? "on" : ""}" data-k="${k}"><span>${r.city ? "🏰 " : ""}${U.esc(r.name)}</span><span class="sub">${U.esc(provNames[r.prov] || r.prov || "")}</span></li>`).join("");
        list.hidden = false;
      };
      const go = (r) => {
        if (!r) return;
        list.hidden = true;
        input.value = r.name;
        input.blur();
        const d = M.data();
        let hex = r.hex;
        if ((hex == null || hex < 0) && d.muniHexes.get(r.code)) hex = d.muniHexes.get(r.code)[0];
        if (hex == null || hex < 0) { A.toast("Ese municipio no tiene hexágono propio (es muy pequeño)."); return; }
        const target = { code: r.code, name: r.name };
        const listH = A.highlightMuni(r.code, hex);
        // inspector first (desktop pin / mobile sheet), then fly into the area it leaves free
        if (!U.isMobile()) A.pin(hex, target);
        else { M.setSelected(hex); A.renderInspector(hex, target); A.openSheet("inspector"); }
        if (listH.length > 3) A.flyToList(listH, 22); else A.flyToHex(hex, 22);
      };
      // 0 = the name (or a word of it) starts with q, 1 = q inside a word, -1 = no match
      const kindOf = (s, q) => (s.startsWith(q) || s.includes(" " + q) ? 0 : q.length >= 3 && s.includes(q) ? 1 : -1);
      input.addEventListener("input", () => {
        const q = U.norm(input.value);
        sel = 0;
        lastQ = q;
        if (q.length < 2) { res = []; render(); return; }
        const hits = [];
        for (const e of all) {
          let k = kindOf(e.n, q);
          if (e.a) for (const a of e.a) { const ka = kindOf(a, q); if (ka >= 0 && (k < 0 || ka < k)) k = ka; }
          if (k >= 0) hits.push([k, e]);
        }
        hits.sort((A, B) => A[0] - B[0] || (B[1].city ? 1 : 0) - (A[1].city ? 1 : 0) || (B[1].pop || 0) - (A[1].pop || 0));
        res = hits.slice(0, 9).map((h) => h[1]);
        render();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { sel = Math.min(res.length - 1, sel + 1); render(); e.preventDefault(); }
        else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
        else if (e.key === "Enter") { go(res[sel]); }
        else if (e.key === "Escape") { e.stopPropagation(); list.hidden = true; input.blur(); }
      });
      // mousedown keeps the focus in the box; selecting on click means a touch scroll of the list never picks
      list.addEventListener("mousedown", (e) => e.preventDefault());
      list.addEventListener("click", (e) => { const li = e.target.closest("li[data-k]"); if (li) go(res[+li.dataset.k]); });
      input.addEventListener("blur", () => setTimeout(() => (list.hidden = true), 150));
      input.addEventListener("focus", () => { if (res.length) render(); });
    }

    return { setupSearch };
  };
})(window.T);
