/* TAIFAS — UI: province sheet ("ficha de la taifa"): population, key indicators ranked against the other 51,
 * GVA by sector, top cities and the province's best meme rank. Computed client-side from explorer_provs.json and
 * cities.json. It reuses the city sheet's element (#cityView), so docking, the mobile bottom sheet, the fit rect
 * and Escape all behave as for a city; closing is A.closeCity(). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  // [field in explorer_provs, lens key in lenses.json (for `better`), short label, unit]
  const INDICATORS = [
    ["incomePerson", "renta", "Renta por persona", "€"],
    ["unemp", "paro", "Paro (EPA)", "%"],
    ["gdpPc", "pib", "PIB per cápita", "€"],
    ["age65", "edad65", "Mayores de 65", "%"],
    ["foreign", "extranjeros", "Extranjeros", "%"],
    ["dens", "dens", "Densidad", "hab/km²"],
    ["tmaxJul", "siesta", "Máxima de julio", "°C"],
  ];
  const GVA = [
    ["gvaSh_agri", "Campo y pesca", "#8fae5a"], ["gvaSh_ind", "Industria", "#6f8fb0"], ["gvaSh_constr", "Ladrillo", "#c07a4f"],
    ["gvaSh_trade", "Comercio y bares", "#d8b26a"], ["gvaSh_biz", "Banca y despachos", "#a98fc9"], ["gvaSh_pub", "Lo público", "#6fc1c9"],
  ];
  // meme ranks: [field, phrase after "#n en", dir (1 = the most is #1, -1 = the least is #1)]
  const MEMES = [
    ["roundabouts100", "rotondas por 100 km²", 1], ["barsPer10k", "bares por cada 10.000 almas", 1],
    ["barChurch", "bares por iglesia", 1], ["churchesPer10k", "templos por cada 10.000 almas", 1],
    ["castlesPer1000km2", "castillos por 1000 km²", 1], ["windTurbines", "molinos (gigantes, según don Quijote)", 1],
    ["guiri", "guiris por vecino", 1], ["beaches", "playas con nombre", 1], ["hotDays", "días de chicharra (≥ 35 °C)", 1],
    ["sunHours", "horas de sol", 1], ["precipYear", "lluvia", 1], ["quakes", "terremotos desde 1980", 1],
    ["fireHa", "hectáreas quemadas", 1], ["mercadonaKm", "cercanía al Mercadona", -1],
  ];

  (T.ui = T.ui || {}).province = function (A) {
    const { S, DATA, cols, ccaaNames } = A;
    if (S.provId === undefined) S.provId = null; // the open province (R1-fichas-5): the state, not the DOM
    const P = DATA.exP && DATA.exP.cols;
    const idxOf = new Map();
    if (P) P.code.forEach((c, i) => idxOf.set(String(c), i));
    const stats = {}; // field -> { sorted desc non-null values, median, n }
    function statOf(f) {
      if (stats[f]) return stats[f];
      const v = (P[f] || []).filter((x) => x != null && isFinite(x)).sort((a, b) => b - a);
      const n = v.length, med = n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null;
      return (stats[f] = { v, n, med });
    }
    /** competition rank (ties share it): dir 1 = highest value is #1, -1 = lowest is #1 */
    function rankOf(f, x, dir) {
      const s = statOf(f);
      if (x == null || !s.n) return null;
      let r = 1;
      for (const y of s.v) if (dir > 0 ? y > x : y < x) r++;
      return { r, n: s.n };
    }
    const betterOf = (key) => { const l = (DATA.lenses || []).find((x) => x.key === key); return l && (l.better === "up" || l.better === "down") ? l.better : null; };
    function arrowHTML(x, med, lensKey) {
      if (x == null || med == null) return "";
      const up = x > med, eq = x === med, b = betterOf(lensKey);
      const cls = eq || !b ? "neu" : (up === (b === "up")) ? "good" : "bad";
      const t = eq ? "en la mediana de España" : (up ? "por encima" : "por debajo") + " de la mediana de España (" + U.fmt(med) + ")";
      return `<span class="pv-arrow ${cls}" title="${U.esc(t)}">${eq ? "＝" : up ? "▲" : "▼"}</span>`;
    }
    const pct1 = (v) => (v * 100).toFixed(1).replace(".", ",") + " %";

    // R1-fichas-1: on a phone the tap that opens the sheet also clicks whatever button the sheet put under the finger
    let openedAt = 0;
    const ghost = (e) => e.isTrusted && performance.now() - openedAt < 350;
    const camFly = (fn) => (A.fichaCam ? A.fichaCam.fly(fn) : fn());
    /** medals (R1-fichas-6): 🏆 only for places 1-3, «farolillo rojo» for the last three; one of each end if there are
     * both, else up to two of the one there is; with neither, the best place, without a trophy. Always with the figure. */
    function medalsHTML(val) {
      const all = [];
      for (const [f, phrase, dir] of MEMES) {
        if (!P[f]) continue;
        const r = rankOf(f, val(f), dir);
        if (r) all.push({ f, phrase, r });
      }
      if (!all.length) return "";
      const pods = all.filter((m) => m.r.r <= 3).sort((a, b) => a.r.r - b.r.r);
      const lows = all.filter((m) => m.r.n > 6 && m.r.r >= m.r.n - 2).sort((a, b) => (a.r.n - a.r.r) - (b.r.n - b.r.r));
      const figure = (m) => ` <span class="muted">(${U.esc(U.fmt(val(m.f), ((DATA.exP.fields || {})[m.f] || {}).unit || ""))})</span>`;
      const pod = (m) => `<span class="pv-medal">🏆 <b>#${m.r.r}</b> de ${m.r.n} en ${U.esc(m.phrase)}${figure(m)}</span>`;
      const low = (m) => `<span class="pv-medal">🏮 Farolillo rojo en ${U.esc(m.phrase)}: <b>#${m.r.r}</b> de ${m.r.n}${figure(m)}</span>`;
      let out;
      if (pods.length && lows.length) out = pod(pods[0]) + low(lows[0]);
      else if (pods.length) out = pods.slice(0, 2).map(pod).join("");
      else if (lows.length) out = lows.slice(0, 2).map(low).join("");
      else { const m = all.sort((a, b) => a.r.r - b.r.r)[0]; out = `<span class="pv-medal">Su mejor puesto: <b>#${m.r.r}</b> de ${m.r.n} en ${U.esc(m.phrase)}${figure(m)}</span>`; }
      return `<div class="pv-meme">${out}</div>`;
    }

    function openProvince(code, hex) {
      code = code == null ? null : String(code);
      const k = P ? idxOf.get(code) : undefined;
      if (k == null) return;
      const el = $("cityView");
      // same province already on screen: keep it (and its scroll) as it is
      if (!el.hidden && S.provId === code) return;
      const auto = A.fichaCam ? A.fichaCam.open("p", code) : true;
      const val = (f) => (P[f] ? P[f][k] : null);
      const name = P.name[k], ccaa = P.ccaa ? P.ccaa[k] : null;
      const ccaaName = ccaa ? ccaaNames[ccaa] || ccaa : "";
      const pop = val("pop"), chg = val("popChange"), pr = rankOf("pop", pop, 1);
      // variation since 2001: against zero, not against a median (R1-fichas-6)
      const better = betterOf("vaciada"), chgCls = !chg || !better ? "neu" : (chg > 0) === (better === "up") ? "good" : "bad";
      const chgT = chg > 0 ? "crece desde 2001" : chg < 0 ? "mengua desde 2001" : "igual que en 2001";
      const chgHTML = chg == null ? "" : `<span><span class="pv-arrow ${chgCls}" title="${chgT}" aria-label="${chgT}">${chg > 0 ? "▲" : chg < 0 ? "▼" : "＝"}</span> ${chg > 0 ? "+" : ""}${U.esc(U.fmt(chg, "%"))} desde 2001</span>`;
      const inds = INDICATORS.filter(([f]) => P[f]).map(([f, lens, lab, unit]) => {
        const x = val(f), r = rankOf(f, x, 1), s = statOf(f), fd = (DATA.exP.fields || {})[f] || {};
        return `<div class="pv-ind" title="${U.esc((fd.label || lab) + (fd.source ? " · " + fd.source : ""))}"><small>${U.esc(lab)}</small>` +
          `<b>${U.esc(U.fmt(x, unit))}</b><span class="pv-rank">${r ? `#${r.r} de ${r.n}` : "sin dato"} ${arrowHTML(x, s.med, lens)}</span></div>`;
      }).join("");
      const gv = GVA.map(([f, lab, col]) => [val(f), lab, col]).filter(([v]) => v != null && v > 0);
      const gvaHTML = gv.length ? `<div class="pv-gva" role="img" aria-label="VAB por sector">` +
        gv.map(([v, lab, col]) => `<span style="flex:${v};background:${col}" title="${U.esc(lab)}: ${pct1(v)}"></span>`).join("") + `</div>` +
        `<div class="pv-gva-key">${gv.map(([v, lab, col]) => `<span><i style="background:${col}"></i>${U.esc(lab)} <b>${pct1(v)}</b></span>`).join("")}</div>` : "";
      const cities = (DATA.cities || []).filter((c) => String(c.prov) === code).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 5);
      const citiesHTML = cities.map((c) => `<button type="button" class="badge" data-pv-city="${U.esc(c.id)}"><span class="bi">🏰</span>` +
        `<span><b>${U.esc(c.name)}</b><small>${U.fmt(c.pop)} habitantes · Ver ciudad →</small></span></button>`).join("");
      const memeHTML = medalsHTML(val);

      el.innerHTML = `<button class="btn-x cv-x" type="button" data-pv-close aria-label="Cerrar">×</button><div class="pv" data-prov="${U.esc(code)}"><div class="cv-hero">` +
        `<div class="pv-kicker">📜 Ficha de la taifa</div><div class="cv-name">${U.esc(name)}</div>` +
        (ccaaName && U.norm(ccaaName) !== U.norm(name) ? `<div class="cv-epithet">${U.esc(ccaaName)}</div>` : "") + // not «La Rioja / La Rioja»
        `<div class="cv-meta"><span><b>${U.fmt(pop)}</b> habitantes</span>${pr ? `<span>#${pr.r} de ${pr.n} en población</span>` : ""}${chgHTML}</div>` +
        memeHTML + `<div class="cv-actions"><button class="btn btn-gold" type="button" data-pv-fly>🗺️ Ver la taifa en el mapa</button></div></div>` +
        (inds ? `<div class="cv-sec"><h3>Indicadores</h3><div class="pv-ind-grid">${inds}</div><div class="note">#1 = el valor más alto de las ${statOf("pop").n} provincias. ▲▼ frente a la mediana de España.</div></div>` : "") +
        (gvaHTML ? `<div class="cv-sec"><h3>De qué vive (VAB por sector)</h3>${gvaHTML}</div>` : "") +
        (citiesHTML ? `<div class="cv-sec"><h3>Ciudades principales</h3><div class="badge-row">${citiesHTML}</div></div>` : "") + `</div>`;
      el.hidden = false;
      el.scrollTop = 0;
      openedAt = performance.now();
      document.body.classList.add("city-open");
      S.cityId = null;
      S.provId = code;
      if (U.isMobile()) A.closeSheets();
      el.querySelector("[data-pv-close]").addEventListener("click", (e) => { if (!ghost(e)) A.closeCity(); });
      el.querySelectorAll("[data-pv-city]").forEach((b) => b.addEventListener("click", (e) => { if (!ghost(e)) A.openCity(b.dataset.pvCity); }));
      const provList = A.provHexList(code);
      el.querySelector("[data-pv-fly]").addEventListener("click", (e) => {
        if (ghost(e)) return;
        if (A.fichaCam) A.fichaCam.forget();
        // phone portrait: lower the sheet to its tab (the province stays open and in the link); without tabs, as before.
        // Phone landscape: the sheet is a side column (style.css), as on a desktop
        if (U.isMobile() && !window.matchMedia("(max-height: 500px) and (min-aspect-ratio: 1/1)").matches) { if (A.sheetLevel) A.sheetLevel("cityView", "peek"); else A.closeCity(true); }
        M.setHighlight(provList, false, { veil: true });
        A.flyToList(provList);
        A.userMoved = true;
      });
      A.updateFitRect();
      // the province lit under a veil (R1-fichas-4). Arriving by link, search or on a phone: frame it in the free area;
      // a desktop click on the map keeps the camera, unless the clicked hex went under the sheet: then pan (same zoom)
      M.setHighlight(provList, false, { veil: true });
      if (auto) camFly(() => {
        if (hex == null || hex < 0 || U.isMobile()) { A.flyToList(provList); return true; }
        const p = M.screenOf(hex), fr = M._fitRect;
        if (p.x <= fr.x + fr.w - 8) return false;
        M.flyTo(cols.x[hex], cols.y[hex], null, { x: fr.x + fr.w / 2, y: p.y });
        return true;
      });
    }

    return { openProvince };
  };
})(window.T);
