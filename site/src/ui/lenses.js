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
      // two tabs, one group of lenses each («En serio» takes Terreno and any other group); with tabs the group
      // headings stay in the DOM but hidden, and the hidden tab's buttons stay too (the L key walks all of them)
      const count = (t) => lenses.filter((l) => tabOf(l) === t).length;
      tabbed = count("serio") > 0 && count("meme") > 0;
      let html = "";
      TABS.forEach(([t]) => {
        if (tabbed) html += `<div class="lens-pane" id="lensPane-${t}" data-tab="${t}" role="tabpanel" aria-labelledby="lensTab-${t}">`;
        groups.forEach(([g, label]) => {
          const ls = lenses.filter((l) => l.group === g);
          if (!ls.length || (tabbed && tabOf(ls[0]) !== t) || (!tabbed && t !== TABS[0][0])) return;
          html += `<div class="lens-group"${tabbed ? " hidden" : ""}>${U.esc(label)}</div>`;
          ls.forEach((l) => {
            // its emoji before the name (several lenses share a palette) and, when the figure is coarser than a town, how coarse
            const g = U.GRAIN && U.GRAIN[l.level];
            html += `<button type="button" class="lens-item" data-k="${U.esc(l.key)}" title="${U.esc(l.desc || "")}"><span class="lens-swatch" style="background:${swatchCSS(l)}"></span>` +
              (l.icon ? `<span class="lens-ico" aria-hidden="true">${U.esc(l.icon)}</span>` : "") + `<span>${U.esc(l.label)}</span>` +
              (g ? `<abbr class="lens-grain" title="Dato ${U.esc(g[1])}">${U.esc(g[0])}</abbr>` : "") + `</button>`;
          });
        });
        if (tabbed) html += "</div>";
      });
      $("lensList").innerHTML = html;
      // the whole list is one Tab stop (the lens on show); ↑ ↓, Inicio and Fin walk it, Intro or Espacio paints
      if (U.rove) rove = U.rove($("lensList"), ".lens-item", { ends: true, current: () => $("lensList").querySelector(".lens-item.on") });
      if (tabbed) {
        const tabs = document.createElement("div");
        tabs.className = "lens-tabs";
        tabs.id = "lensTabs";
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", "Grupos de lentes");
        tabs.innerHTML = TABS.map(([t, label]) => `<button type="button" class="lens-tab" role="tab" id="lensTab-${t}" data-tab="${t}" aria-controls="lensPane-${t}">${label} · <b>${count(t)}</b></button>`).join("");
        $("lensList").before(tabs);
        tabs.addEventListener("click", (e) => {
          const b = e.target.closest(".lens-tab");
          if (b) showTab(b.dataset.tab, true);
        });
        // keyboard: ← / → (and Inicio / Fin) move between the two tabs, as in any tab list (only the chosen one is in the Tab order)
        tabs.addEventListener("keydown", (e) => {
          const i = TABS.findIndex(([t]) => t === S.lensTab), n = TABS.length;
          const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[e.key];
          if (j === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
          e.preventDefault(); // the map pans with the arrows and «Inicio» refits it
          const t = TABS[(j + n) % n][0];
          showTab(t, true);
          $("lensTab-" + t).focus();
        });
      }
      $("lensList").addEventListener("click", (e) => {
        const b = e.target.closest(".lens-item");
        if (!b) return;
        setLens(b.dataset.k);
        if (U.isMobile()) A.closeSheet("lensPanel");
      });
      // a fade at the foot while more lenses wait below
      $("lensList").addEventListener("scroll", updateFade, { passive: true });
      if (window.ResizeObserver) new ResizeObserver(updateFade).observe($("lensList"));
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
    // ---------------------------------------------------------------- tabs
    const TABS = [["serio", "En serio"], ["meme", "Medio en broma"]];
    const tabOf = (l) => (l && l.group === "meme" ? "meme" : "serio");
    let tabbed = false;
    let rove = null; // U.rove's sync for the list
    /** show one tab's lenses (S.lensTab); `fromUser`: a tab click starts at the top of its list */
    function showTab(t, fromUser) {
      if (!tabbed) return;
      const changed = S.lensTab !== t;
      S.lensTab = t;
      document.querySelectorAll("#lensTabs .lens-tab").forEach((b) => {
        const on = b.dataset.tab === t;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      document.querySelectorAll("#lensList .lens-pane").forEach((p) => { p.hidden = p.dataset.tab !== t; });
      if (rove) rove(); // the other tab: its lens on show, or its first one, takes the list's Tab stop
      if (changed && fromUser) $("lensList").scrollTop = 0;
      updateFade();
    }
    function updateFade() {
      const el = $("lensList");
      el.classList.toggle("ov-b", el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    }
    /** keep the active lens in sight inside the list (the L key and the legend arrows can land below the fold) */
    function revealActive() {
      const el = $("lensList"), b = el.querySelector(".lens-item.on");
      if (!b || !b.offsetParent || !el.clientHeight) return;
      const r = el.getBoundingClientRect(), br = b.getBoundingClientRect();
      if (br.top < r.top) el.scrollTop -= r.top - br.top + 4;
      else if (br.bottom > r.bottom) el.scrollTop += br.bottom - r.bottom + 4;
    }

    function setLens(key) {
      const l = S.lenses.find((x) => x.key === key) || S.lenses[0];
      S.lens = l;
      U.lsSet("lens", l.key);
      document.querySelectorAll(".lens-item").forEach((b) => b.classList.toggle("on", b.dataset.k === l.key));
      showTab(tabOf(l));
      if (rove) rove($("lensList").querySelector(".lens-item.on"));
      const sc = scaleFor(l);
      M.setLens(sc ? l : null, sc, sc ? cols[l.field] : null);
      A.renderLegend();
      revealActive(); // after the legend: its new height sets the list's
      if (S.inspHex >= 0) A.renderInspector(S.inspHex, S.inspTarget);
    }

    return { setupLenses, scaleFor, setLens };
  };
})(window.T);
