/* TAIFAS — UI: search box (municipalities, cities, provinces and communities, with common exonyms). Picking a town pins and
 * flies to it; a city or a province opens its sheet; a community is highlighted and framed. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  // exonyms still typed for provinces and communities (as shown when only they match); bilingual names like "Araba/Álava"
  // already match both halves
  const PROV_ALIASES = { "48": ["Vizcaya"], "20": ["Guipúzcoa"], "01": ["Álava"], "15": ["La Coruña"], "17": ["Gerona"], "25": ["Lérida"],
    "32": ["Orense"], "07": ["Baleares", "Islas Baleares"], "12": ["Castellón"], "03": ["Alicante"], "46": ["Valencia"] };
  const CCAA_ALIASES = { "04": ["Baleares", "Islas Baleares"], "05": ["Islas Canarias"], "10": ["Comunidad Valenciana"] };
  (T.ui = T.ui || {}).search = function (A) {
    const { DATA, cols, provNames, ccaaNames, cityById } = A;
    let ccaaHexes = null;
    function ccaaHexList(c) {
      if (!ccaaHexes) { ccaaHexes = new Map(); (cols.ccaa || []).forEach((k, i) => { if (!ccaaHexes.has(k)) ccaaHexes.set(k, []); ccaaHexes.get(k).push(i); }); }
      return ccaaHexes.get(c) || [];
    }

    function setupSearch() {
      // the index: built at boot without explorer_munis.json (cities and towns with a hex of their own) and again when it lands
      // («taifas:munis», app.js), with every town of the 8,131 and the hex the smallest ones sit on
      let idx = new Map(), all = []; // code -> entry; every entry, areas included
      function buildIndex() {
        idx = new Map();
        DATA.cities.forEach((c) => idx.set(c.id, { code: c.id, name: c.name, hex: c.hex, prov: c.prov, city: true, cap: !!c.capital, pop: c.pop, n: U.norm(c.name) }));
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
        all = Array.from(idx.values());
        // the 52 provinces (taifas) and 19 communities: their own entries (codes overlap), ranked before same-named towns
        const area = (kind, code, name, al) => ({ kind, code, name, n: U.norm(name), a: al && al.map(U.norm), al });
        Object.keys(provNames).forEach((code) => all.push(area("prov", code, provNames[code], PROV_ALIASES[code])));
        Object.keys(ccaaNames).forEach((code) => all.push(area("ccaa", code, ccaaNames[code], CCAA_ALIASES[code])));
      }
      buildIndex();
      // capitals and a city whose whole name (or alias) is what was typed come first (a taifa never goes ahead of its own
      // capital while its name is being typed); then taifas, communities, other cities, towns
      const order = (e, q) => (e.city && (e.cap || e.n === q || (e.a && e.a.includes(q))) ? 0 : e.kind === "prov" ? 1 : e.kind === "ccaa" ? 2 : e.city ? 3 : 4);
      const sub = (r) => (r.kind === "prov" ? "📜 Taifa" : r.kind === "ccaa" ? "Comunidad" : provNames[r.prov] || r.prov || "");
      const input = $("search"), list = $("searchResults");
      // a short placeholder that fits a phone's top bar; «/» badge and the keyboard's search key
      // (round 2: two more buttons in the bar, so on a desktop the hint is picked by the room the box really has)
      const placeholder = () => {
        const cs = getComputedStyle(input), w = input.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
        // measured in the box itself: the long hint takes 162 px of text room and the middle one 122 (no room known: the long one)
        input.placeholder = U.isMobile() || w < 121.5 ? "Buscar…" : w < 161.5 ? "Buscar municipio…" : "Buscar municipio o taifa…";
      };
      placeholder();
      window.addEventListener("resize", placeholder);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeholder);
      // the web fonts land after the boot (app.js, webFonts) and the top bar's boxes take their final widths then
      if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", placeholder);
      input.setAttribute("enterkeyhint", "search");
      input.setAttribute("aria-label", "Buscar municipio, ciudad, taifa o comunidad");
      input.insertAdjacentHTML("afterend", '<kbd class="search-key" aria-hidden="true" title="Pulsa / para buscar">/</kbd>');
      let res = [], via = [], sel = 0, lastQ = ""; // via[k]: the exonym that matched when the name itself does not
      const render = () => {
        if (!res.length) {
          if (lastQ.length >= 2 && !(A.magicWord && A.magicWord(input.value))) { list.innerHTML = `<li class="empty" aria-disabled="true">Sin resultados para «${U.esc(input.value.trim())}»</li>`; list.hidden = false; }
          else list.hidden = true;
          return;
        }
        list.innerHTML = res.map((r, k) => `<li role="option" class="${k === sel ? "on" : ""}" data-k="${k}"><span>${r.city ? "🏰 " : ""}${U.esc(r.name)}${via[k] ? ` (${U.esc(via[k])})` : ""}</span><span class="sub">${U.esc(sub(r))}</span></li>`).join("");
        list.hidden = false;
      };
      /** a province opens its sheet (which lights it); a community has no sheet: any open one closes and the community is
       * highlighted. Both are framed */
      const goArea = (r) => {
        const hexes = r.kind === "prov" ? A.provHexList(r.code) : ccaaHexList(r.code);
        if (!hexes.length) return;
        if (r.kind === "prov" && A.openProvince) A.openProvince(r.code); // the sheet lights its province itself
        else {
          if (U.isMobile()) A.closeSheets();
          // the user asked for this camera move: closing the open sheet must not fly back to the view from before it
          if (!$("cityView").hidden) { if (A.fichaCam) A.fichaCam.forget(); A.closeCity(); }
          M.setHighlight(hexes, true, { veil: true });
        }
        A.flyToList(hexes);
        if (A.fichaCam) A.fichaCam.forget(); // asked-for flight: closing the province sheet keeps it
      };
      /** a city or a town (an index entry): fly = false leaves the camera alone (a link with its own view, m= and v=);
       * quiet = no toast for a town with no hex. false if there was nothing to show */
      const goTown = (r, fly, quiet) => {
        const d = M.data();
        let hex = r.hex;
        if ((hex == null || hex < 0) && d.muniHexes.get(r.code)) hex = d.muniHexes.get(r.code)[0];
        if (hex == null || hex < 0) { if (!quiet) A.toast("Ese municipio no tiene hexágono propio (es muy pequeño)."); return false; }
        const target = { code: r.code, name: r.name }, city = r.city && cityById.has(r.code);
        // a town takes the place of an open sheet (it would hide the inspector); the search flies on, so no flight back
        if (!city && !$("cityView").hidden) { if (A.fichaCam) A.fichaCam.forget(); A.closeCity(); }
        const listH = A.highlightMuni(r.code, hex);
        // R3-navegacion-3: the town pinned from the search travels in the link (m=, app.js) while it stays pinned
        A.S.muni = city ? null : r.code;
        // a city opens its sheet; a town: inspector first (desktop pin / mobile sheet). Then fly into the area left free
        if (city) A.openCity(r.code);
        else if (!U.isMobile()) { if ($("advisorPanel").classList.contains("open")) A.closeSheet("advisorPanel"); A.pin(hex, target); }
        else { M.setSelected(hex); A.renderInspector(hex, target); A.openSheet("inspector"); }
        if (fly !== false) { if (listH.length > 3) A.flyToList(listH, 22); else A.flyToHex(hex, 22); }
        if (A.fichaCam) A.fichaCam.forget(); // asked-for flight: closing the city sheet keeps it
        return true;
      };
      /** A.goMuni(code, {fly, quiet}): show the town with that INE code as the search does (app.js, a link's m=) */
      A.goMuni = (code, o) => { const r = idx.get(String(code)); return !!r && goTown(r, !o || o.fly !== false, o && o.quiet); };
      const go = (r) => {
        if (!r) return;
        list.hidden = true;
        input.value = r.name;
        input.blur();
        if (A.hideWelcome) A.hideWelcome(); // the visitor has started on their own: the welcome bando goes
        if (r.kind) { A.S.muni = null; goArea(r); return; }
        goTown(r);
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
          const kn = kindOf(e.n, q);
          let k = kn, ex = null;
          if (e.a) e.a.forEach((a, j) => { const ka = kindOf(a, q); if (ka >= 0 && (k < 0 || ka < k)) { k = ka; if (kn < 0 && e.al) ex = e.al[j]; } });
          if (k >= 0) hits.push([k, e, ex]);
        }
        hits.sort((A, B) => A[0] - B[0] || order(A[1], q) - order(B[1], q) || (B[1].pop || 0) - (A[1].pop || 0));
        res = hits.slice(0, 9).map((h) => h[1]);
        via = hits.slice(0, 9).map((h) => h[2]);
        render();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { sel = Math.min(res.length - 1, sel + 1); render(); e.preventDefault(); }
        else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
        else if (e.key === "Enter") { go(res[sel]); }
        else if (e.key === "Escape") { e.stopPropagation(); list.hidden = true; input.blur(); if (A.placeToast) A.placeToast(); }
      });
      // mousedown keeps the focus in the box; selecting on click means a touch scroll of the list never picks
      list.addEventListener("mousedown", (e) => e.preventDefault());
      list.addEventListener("click", (e) => { const li = e.target.closest("li[data-k]"); if (li) go(res[+li.dataset.k]); });
      input.addEventListener("blur", () => setTimeout(() => {
        list.hidden = true;
        // phones: at rest the box is a few letters wide (Compartir and Almanaque come back beside it), and any word left in it
        // would stay cut to its first letter: it goes, with its results (a pick's name is already on the sheet it opened)
        if (U.isMobile() && input.value && document.activeElement !== input) { input.value = ""; res = []; via = []; lastQ = ""; }
      }, 150));
      input.addEventListener("focus", () => { if (res.length) render(); });
      // explorer_munis.json has landed: every town is in the index now (a word being typed searches again)
      document.addEventListener("taifas:munis", () => {
        buildIndex();
        if (document.activeElement === input && lastQ.length >= 2) input.dispatchEvent(new Event("input"));
      });
    }

    return { setupSearch };
  };
})(window.T);
