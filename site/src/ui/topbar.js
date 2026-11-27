/* TAIFAS — UI: top bar. Subtitle, end-of-turn button, the second row (Tesoro del Reino totals or yield leaders, toggled), and the watcher that refits the map
 * whenever the bar's height changes. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).topbar = function (A) {
    const { DATA, cols, provNames } = A;

    function setupTopbar() {
      $("endTurn").addEventListener("click", () => {
        const jokes = (DATA.meta.jokes || []).concat(["Turno terminado. La Administración tramitará tu turno en un plazo de 3 a 6 meses.",
          "Fin de turno: la siesta se ha completado con éxito.", "Tus rivales han construido otra rotonda.", "Ha llegado un emisario de Portugal. Ruge."]);
        A.toast(jokes[Math.floor(Math.random() * jokes.length)]);
      });
      const t = DATA.meta.subtitle;
      if (t) $("subtitle").textContent = t;
    }

    function setupYieldBar() {
      const n = cols.x.length;
      const leaders = [];
      $("yieldBar").innerHTML = '<span class="yield-title">Líderes</span>' + U.YIELDS.map((y) => {
        // Yields are rank-scaled, so national sums are all alike; show the province that leads each one.
        const c = cols[y.key];
        const sum = {}, cnt = {};
        if (c) for (let i = 0; i < n; i++) { const p = cols.prov[i]; sum[p] = (sum[p] || 0) + (c[i] || 0); cnt[p] = (cnt[p] || 0) + 1; }
        let best = null;
        for (const p in sum) if (cnt[p] >= 5 && (best === null || sum[p] / cnt[p] > sum[best] / cnt[best])) best = p;
        const name = best ? (provNames[best] || best) : "—";
        leaders.push(y.label + ": " + name);
        return `<span class="yield-chip" title="${y.label}: provincia con más ${y.label.toLowerCase()} media por hexágono"><span class="yi">${y.icon}</span><span class="yl">${y.label}</span><b>${U.esc(name)}</b></span>`;
      }).join("");
      setupTesoro(leaders);
    }

    // ---- Tesoro del Reino: national totals, sharing row 2 with the leaders (a toggle swaps them, so the bar never grows)
    function tesoroItems() {
      const meta = DATA.meta || {}, c = meta.counts || {}, ex = (DATA.exP && DATA.exP.cols) || {};
      const year = (re) => { const s = (meta.sources || []).find((x) => re.test(x.name || "")); return s && s.year ? s.year : ""; };
      const osm = (meta.sources || []).find((x) => /OpenStreetMap/.test(x.name || ""));
      const osmDate = osm && (/(\d{4})-(\d{2})-(\d{2})/.exec(osm.name) || []).slice(1).reverse().join("/");
      const osmSrc = "OpenStreetMap" + (osmDate ? ", consulta del " + osmDate : osm && osm.year ? " (" + osm.year + ")" : "");
      const nf1 = (v) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      const items = [];
      if (c.habitantes) items.push({ k: "pop", icon: "🧑", val: U.fmtShort(c.habitantes), lbl: "súbditos",
        tip: `<b>Súbditos: ${U.fmt(c.habitantes)}</b>Empadronados en los ${U.fmt(c.municipios)} municipios del reino.<small>INE, Padrón municipal${year(/Padr/) ? " (" + year(/Padr/) + ")" : ""}</small>` });
      if (ex.gdp) {
        const gdp = ex.gdp.reduce((s, v) => s + (v || 0), 0); // M€
        const val = gdp >= 1e6 ? nf1(gdp / 1e6) + " bill. €" : U.fmt(gdp) + " M€";
        const full = gdp >= 1e6 ? nf1(gdp / 1e6) + " billones de €" : U.fmt(gdp) + " M€";
        items.push({ k: "gdp", icon: "💶", val, lbl: "PIB",
          tip: `<b>PIB: ${full}</b>${U.fmt(gdp)} M€: la suma del PIB de las ${ex.gdp.length} provincias, a precios corrientes. El oro del reino.<small>INE, Contabilidad Regional${year(/Contabilidad Regional/) ? " (" + year(/Contabilidad Regional/) + ")" : ""}</small>` });
      }
      if (ex.unemp && ex.pop) {
        // no labour-force field per province, so weight each province's EPA rate by population
        let s = 0, w = 0;
        ex.unemp.forEach((u, i) => { const p = ex.pop[i]; if (u != null && p) { s += u * p; w += p; } });
        const f = (DATA.exP.fields || {}).unemp || {};
        if (w) items.push({ k: "unemp", icon: "📉", val: nf1(s / w) + " %", lbl: "paro",
          tip: `<b>Paro: ${nf1(s / w)} %</b>Tasa de paro de cada provincia, ponderada por su población: los datos no traen la población activa provincial. La tasa oficial de España puede diferir unas décimas.<small>INE, ${U.esc(f.desc || "EPA")}</small>` });
      }
      if (c.bares) items.push({ k: "bars", icon: "🍺", val: U.fmt(c.bares), lbl: "bares",
        tip: `<b>Bares: ${U.fmt(c.bares)}</b>Bares mapeados en OpenStreetMap. Es un mínimo: faltan los que nadie ha apuntado.<small>${osmSrc}</small>` });
      if (c.iglesias) items.push({ k: "faith", icon: "⛪", val: U.fmt(c.iglesias), lbl: "templos",
        tip: `<b>Templos: ${U.fmt(c.iglesias)}</b>Iglesias, ermitas y demás templos mapeados en OpenStreetMap.<small>${osmSrc}</small>` });
      if (c.rotondas) {
        const more = c.bares && c.rotondas > c.bares; // the joke only if the data really says so
        items.push({ k: "round", icon: "🔄", val: U.fmt(c.rotondas), lbl: "rotondas",
          tip: `<b>Rotondas: ${U.fmt(c.rotondas)}</b>Rotondas en OpenStreetMap; los tramos a menos de 60 m cuentan como una.` +
            (more ? ` Hay ${U.fmt(c.rotondas - c.bares)} rotondas más que bares: el urbanismo le ha ganado al vermú.` : "") + `<small>${osmSrc}</small>` });
      }
      return items;
    }

    function setupTesoro(leaders) {
      const bar = $("yieldBar"), tb = $("topbar");
      const items = tesoroItems();
      if (!items.length) return;
      const byK = {};
      items.forEach((it) => { byK[it.k] = it; });
      bar.insertAdjacentHTML("beforeend", '<span class="tesoro-title">Tesoro del Reino</span>' + items.map((it) =>
        `<button type="button" class="tesoro-chip" data-k="${it.k}" aria-describedby="tesoroTip"><span class="yi">${it.icon}</span><b>${U.esc(it.val)}</b><span class="tl">${it.lbl}</span></button>`).join("") +
        '<button type="button" class="tesoro-toggle"></button>');
      const tip = document.createElement("div");
      tip.id = "tesoroTip"; tip.className = "tesoro-tip"; tip.setAttribute("role", "tooltip"); tip.hidden = true;
      tb.appendChild(tip);
      const toggle = bar.querySelector(".tesoro-toggle");
      let mode = "tesoro";
      try { if (localStorage.getItem("taifas:topbar") === "lideres") mode = "lideres"; } catch (e) { /* storage blocked */ }
      const setMode = (m) => {
        mode = m;
        bar.classList.toggle("show-tesoro", m === "tesoro");
        toggle.innerHTML = m === "tesoro" ? '<span class="yi">🏆</span><span class="tl">Líderes</span>' : '<span class="yi">💶</span><span class="tl">Tesoro</span>';
        toggle.title = m === "tesoro" ? "Ver qué provincia lidera cada rendimiento: " + leaders.join(" · ") : "Ver los totales de España";
        toggle.setAttribute("aria-label", m === "tesoro" ? "Mostrar líderes por rendimiento" : "Mostrar el Tesoro del Reino");
        hide();
      };
      toggle.addEventListener("click", () => {
        setMode(mode === "tesoro" ? "lideres" : "tesoro");
        try { localStorage.setItem("taifas:topbar", mode); } catch (e) { /* storage blocked */ }
      });

      // hover (mouse) or tap / click / focus shows the explanation under the chip
      let openK = null, pinned = false;
      function show(chip) {
        const it = byK[chip.dataset.k];
        openK = it.k;
        tip.innerHTML = it.tip;
        tip.hidden = false;
        const t = tb.getBoundingClientRect(), r = chip.getBoundingClientRect();
        const left = Math.max(8, Math.min(r.left - t.left, t.width - tip.offsetWidth - 8));
        tip.style.left = left + "px";
        tip.style.top = (r.bottom - t.top + 6) + "px";
      }
      function hide() { tip.hidden = true; openK = null; pinned = false; }
      bar.querySelectorAll(".tesoro-chip").forEach((chip) => {
        chip.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && !pinned) show(chip); });
        chip.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pinned) hide(); });
        chip.addEventListener("click", () => {
          if (openK === chip.dataset.k && pinned) { hide(); return; }
          show(chip); pinned = true;
        });
        chip.addEventListener("blur", () => { if (openK === chip.dataset.k) hide(); });
      });
      // Esc (before the global Escape layers) and a tap anywhere else close it
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !tip.hidden) { e.stopImmediatePropagation(); hide(); }
      }, true);
      document.addEventListener("pointerdown", (e) => {
        if (!tip.hidden && !e.target.closest(".tesoro-chip")) hide();
      }, true);
      setMode(mode);
    }

    function watchTopbar() {
      const tb = $("topbar");
      let lastB = -1;
      const apply = () => {
        const b = Math.round(tb.getBoundingClientRect().bottom);
        document.documentElement.style.setProperty("--topbar-b", b + "px");
        if (b === lastB) return;
        lastB = b;
        A.updateFitRect();
        if (!A.userMoved && !(A.fichaCam && A.fichaCam.held())) M.fit(false);
      };
      apply();
      if (window.ResizeObserver) new ResizeObserver(apply).observe(tb);
      window.addEventListener("resize", apply);
    }

    return { setupTopbar, setupYieldBar, watchTopbar };
  };
})(window.T);
