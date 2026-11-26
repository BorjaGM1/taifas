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

    function openProvince(code, hex) {
      code = code == null ? null : String(code);
      const k = P ? idxOf.get(code) : undefined;
      if (k == null) return;
      const el = $("cityView");
      // same province already on screen: keep it (and its scroll) as it is
      if (!el.hidden && el.querySelector(`.pv[data-prov="${code}"]`)) return;
      const val = (f) => (P[f] ? P[f][k] : null);
      const name = P.name[k], ccaa = P.ccaa ? P.ccaa[k] : null;
      const pop = val("pop"), chg = val("popChange"), pr = rankOf("pop", pop, 1);
      const chgHTML = chg == null ? "" : `<span>${arrowHTML(chg, 0, "vaciada")} ${chg > 0 ? "+" : ""}${U.esc(U.fmt(chg, "%"))} desde 2001</span>`;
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
      let meme = null;
      for (const [f, phrase, dir] of MEMES) {
        if (!P[f]) continue;
        const r = rankOf(f, val(f), dir);
        if (r && (!meme || r.r < meme.r.r)) meme = { f, phrase, r };
      }
      const memeHTML = meme ? `<div class="pv-meme">🏆 <b>#${meme.r.r}</b> de ${meme.r.n} en ${U.esc(meme.phrase)}` +
        ` <span class="muted">(${U.esc(U.fmt(val(meme.f), ((DATA.exP.fields || {})[meme.f] || {}).unit || ""))})</span></div>` : "";

      el.innerHTML = `<button class="btn-x cv-x" type="button" data-pv-close aria-label="Cerrar">×</button><div class="pv" data-prov="${U.esc(code)}"><div class="cv-hero">` +
        `<div class="pv-kicker">📜 Ficha de la taifa</div><div class="cv-name">${U.esc(name)}</div>` +
        (ccaa ? `<div class="cv-epithet">${U.esc(ccaaNames[ccaa] || ccaa)}</div>` : "") +
        `<div class="cv-meta"><span><b>${U.fmt(pop)}</b> habitantes</span>${pr ? `<span>#${pr.r} de ${pr.n} en población</span>` : ""}${chgHTML}</div>` +
        memeHTML + `<div class="cv-actions"><button class="btn btn-gold" type="button" data-pv-fly>🗺️ Ver la taifa en el mapa</button></div></div>` +
        (inds ? `<div class="cv-sec"><h3>Indicadores</h3><div class="pv-ind-grid">${inds}</div><div class="note">#1 = el valor más alto de las ${statOf("pop").n} provincias. ▲▼ frente a la mediana de España.</div></div>` : "") +
        (gvaHTML ? `<div class="cv-sec"><h3>De qué vive (VAB por sector)</h3>${gvaHTML}</div>` : "") +
        (citiesHTML ? `<div class="cv-sec"><h3>Ciudades principales</h3><div class="badge-row">${citiesHTML}</div></div>` : "") + `</div>`;
      el.hidden = false;
      el.scrollTop = 0;
      document.body.classList.add("city-open");
      S.cityId = null;
      if (U.isMobile()) A.closeSheets();
      el.querySelector("[data-pv-close]").addEventListener("click", () => A.closeCity());
      el.querySelectorAll("[data-pv-city]").forEach((b) => b.addEventListener("click", () => A.openCity(b.dataset.pvCity)));
      const provList = A.provHexList(code);
      el.querySelector("[data-pv-fly]").addEventListener("click", () => {
        if (U.isMobile()) A.closeCity();
        M.setHighlight(provList, false);
        A.flyToList(provList);
      });
      A.updateFitRect();
      if (!U.isMobile()) {
        M.setHighlight(provList, false);
        // the sheet now covers the right of the map: pan (same zoom) only if the clicked hex went under it
        if (hex != null && hex >= 0) {
          const p = M.screenOf(hex), fr = M._fitRect;
          if (p.x > fr.x + fr.w - 8) M.flyTo(cols.x[hex], cols.y[hex], null, { x: fr.x + fr.w / 2, y: p.y });
        }
      }
    }

    return { openProvince };
  };
})(window.T);
