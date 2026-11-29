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
    // R3-provincia-1: España, the same reference as the city sheet: the 52 provinces' mean weighted by population. Density
    // by area: that is Spain's own (Σ habitantes / Σ km²), not the density the average Spaniard lives in
    const ES_W = { dens: "area" }, esRef = {};
    function spainOf(f) {
      if (f in esRef) return esRef[f];
      const col = P[f], wc = P[ES_W[f] || "pop"];
      let s = 0, w = 0;
      if (col && wc) col.forEach((v, i) => { const p = wc[i]; if (typeof v === "number" && isFinite(v) && p > 0) { s += v * p; w += p; } });
      return (esRef[f] = w ? s / w : null);
    }
    /** «▲ España 10,6 %», printed; the arrow green or red as the lens says better is up or down */
    function esHTML(x, es, lensKey, unit) {
      if (x == null || es == null) return "";
      const d = x - es, tie = Math.abs(d) < Math.abs(es) * 0.005, b = betterOf(lensKey);
      const cls = tie || !b ? "neu" : (d > 0) === (b === "up") ? "good" : "bad";
      const t = tie ? "como la media de España" : (d > 0 ? "por encima" : "por debajo") + " de la media de España";
      return `<span class="pv-es"><span class="pv-arrow ${cls}" title="${t}" aria-label="${t}">${tie ? "＝" : d > 0 ? "▲" : "▼"}</span> España ${U.esc(U.fmt(es, unit))}</span>`;
    }
    const pct1 = (v) => (v * 100).toFixed(1).replace(".", ",") + " %";
    const x1 = (v) => v.toFixed(1).replace(".", ",");
    const fsrc = (f) => (((DATA.exP && DATA.exP.fields) || {})[f] || {}).source || "";
    /** «a, b y c» */
    const andList = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " y " + a[a.length - 1] : a[0] || "");
    /** one block's sources, grouped: «renta, mayores de 65 y extranjeros: INE (2024); paro (EPA): INE (2025)» */
    function srcLine(items) {
      const g = [];
      items.forEach(([lab, s]) => { if (!s) return; let x = g.find((y) => y.s === s); if (!x) g.push((x = { s, l: [] })); if (x.l.indexOf(lab) < 0) x.l.push(lab); });
      return g.map((x) => U.esc(andList(x.l) + ": " + x.s)).join("; ");
    }

    // R3-provincia-2: Spain's share of each sector, Σ VAB·cuota / Σ VAB over the provinces with both figures
    const esGva = {};
    function spainGva(f) {
      if (f in esGva) return esGva[f];
      let s = 0, w = 0;
      if (P[f] && P.gva) P[f].forEach((v, i) => { const g = P.gva[i]; if (typeof v === "number" && g > 0) { s += v * g; w += g; } });
      return (esGva[f] = w ? s / w : null);
    }
    function gvaRowsHTML(gv) {
      const rows = gv.map(([v, lab, col, f]) => ({ v, lab, col, es: spainGva(f) })).sort((a, b) => b.v - a.v);
      const max = Math.max(0.0001, ...rows.map((r) => Math.max(r.v, r.es || 0)));
      const w = (v) => ((v / max) * 100).toFixed(1) + "%";
      return `<div class="pv-gva-key pv-gva-rows">` + rows.map((r) => {
        const lq = r.es ? r.v / r.es : null, pill = lq != null && lq >= 1.25;
        const tip = `${r.lab}: ${pct1(r.v)} del VAB` + (r.es ? ` · España ${pct1(r.es)}` + (lq != null ? ` (×${x1(lq)})` : "") : "");
        return `<div class="pv-gva-row" title="${U.esc(tip)}"><span class="pv-gl"><i style="background:${r.col}"></i>${U.esc(r.lab)}</span>` +
          `<span class="pv-gb"><span class="b" style="width:${w(r.v)};background:${r.col}"></span>${r.es ? `<span class="n" style="left:${w(r.es)}"></span>` : ""}</span>` +
          `<span class="pv-gv"><b>${pct1(r.v)}</b>${pill ? `<span class="d-lq">×${x1(lq)}</span>` : ""}</span></div>`;
      }).join("") + `</div>`;
    }

    // R3-provincia-3: mean yield per hex and its place, computed as «Líderes» does (ui/topbar.js): only provinces with 5
    // hexes or more compete, so that Ceuta's or Melilla's single hex cannot top the table
    const MIN_HEX = 5;
    let ystats = null;
    function yieldStats() {
      if (ystats) return ystats;
      const c = A.cols, n = c && c.prov ? c.prov.length : 0, sum = {}, cnt = {}, means = {};
      for (let i = 0; i < n; i++) {
        const p = c.prov[i], s = sum[p] || (sum[p] = {});
        cnt[p] = (cnt[p] || 0) + 1;
        U.YIELDS.forEach((y) => { const col = c[y.key]; if (col) s[y.key] = (s[y.key] || 0) + (col[i] || 0); });
      }
      U.YIELDS.forEach((y) => { means[y.key] = Object.keys(cnt).filter((p) => cnt[p] >= MIN_HEX && sum[p][y.key] != null).map((p) => sum[p][y.key] / cnt[p]); });
      return (ystats = { sum, cnt, means });
    }
    function yieldsHTML(code, name) {
      const ys = yieldStats(), n = ys.cnt[code] || 0, s = ys.sum[code];
      if (!n || !s) return "";
      const ok = n >= MIN_HEX;
      let pool = 0;
      const cells = U.YIELDS.filter((y) => s[y.key] != null).map((y) => {
        const m = s[y.key] / n, all = ys.means[y.key], r = ok ? 1 + all.filter((v) => v > m).length : null;
        pool = all.length;
        const tip = `${y.label}: ${x1(m)} de 12 de media en sus ${U.fmt(n)} casillas` + (r ? ` · #${r} de ${all.length} provincias` : " · fuera del puesto");
        return `<div class="yield-cell" data-y="${y.key}" title="${U.esc(tip)}"><span class="yi">${y.icon}</span><b>${x1(m)}</b><small>${y.label}</small>` +
          `<span class="pv-yr${r && r <= 3 ? " top" : ""}">${r ? `#${r} de ${all.length}` : "sin puesto"}</span></div>`;
      }).join("");
      if (!cells) return "";
      const note = ok
        ? `Media de las notas (de 0 a 12) de sus ${U.fmt(n)} casillas. El puesto, entre las ${pool} provincias con ${MIN_HEX} casillas o más, como en «Líderes».`
        : `${U.esc(name)} tiene ${n === 1 ? "una sola casilla" : U.fmt(n) + " casillas"}: con menos de ${MIN_HEX}, una casilla decide la media, así que se queda fuera del puesto (como en «Líderes»).`;
      return `<h3>Rendimientos (media por hexágono) <button type="button" class="cv-help" data-pv-alm="rendimientos" aria-label="Cómo se calculan los rendimientos" title="Cómo se calculan (almanaque)">?</button></h3>` +
        `<div class="yield-grid">${cells}</div><div class="note${ok ? "" : " pv-warn"}">${note}</div>`;
    }

    // R3-provincia-3: «Ciudades y pueblos», the most populated municipalities (explorer_munis; until it arrives, the cities)
    function townsHTML(code) {
      const D = A.DATA || DATA, X = D.exM && D.exM.cols;
      let rows = [], total = 0;
      if (X && X.code && X.prov && X.pop) {
        for (let i = 0; i < X.code.length; i++) if (String(X.prov[i]) === code) { total++; rows.push(i); }
        rows = rows.sort((a, b) => (X.pop[b] || 0) - (X.pop[a] || 0)).slice(0, 7)
          .map((i) => ({ id: String(X.code[i]), name: X.name[i], pop: X.pop[i], hex: X.hex ? X.hex[i] : null }));
      } else {
        rows = (D.cities || []).filter((c) => String(c.prov) === code).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 7)
          .map((c) => ({ id: String(c.id), name: c.name, pop: c.pop, hex: c.hex }));
      }
      if (!rows.length) return "";
      const list = rows.map((t) => (A.cityById && A.cityById.has(t.id)
        ? `<button type="button" class="pv-town" data-pv-city="${U.esc(t.id)}" title="${U.esc("Abrir la ficha de " + t.name)}"><span class="pv-ti" aria-hidden="true">🏰</span>` +
          `<b>${U.esc(t.name)}</b><span class="pv-tp">${U.fmt(t.pop)} hab</span><span class="pv-tgo">Ver ciudad →</span></button>`
        : `<button type="button" class="pv-town" data-pv-muni="${U.esc(t.id)}" data-pv-hex="${t.hex == null ? "" : U.esc(t.hex)}" data-pv-name="${U.esc(t.name)}" title="${U.esc("Volar a " + t.name + " y fijarlo en el Inspector")}">` +
          `<span class="pv-ti" aria-hidden="true">🏘️</span><b>${U.esc(t.name)}</b><span class="pv-tp">${U.fmt(t.pop)} hab</span><span class="pv-tgo">Ver en el mapa →</span></button>`)).join("");
      const more = total > rows.length && T.explorer && T.explorer.show
        ? `<button type="button" class="cv-more pv-ex" data-pv-ex>Ver los ${U.fmt(total)} municipios en el Explorador →</button>` : "";
      return `<h3>Ciudades y pueblos</h3><div class="pv-towns">${list}</div>${more}`;
    }
    const townSrc = () => { const f = ((A.DATA || DATA).exM || {}).fields; return (f && f.pop && f.pop.source) || fsrc("pop"); };
    /** a town without a city sheet: what the search does with it (the sheet gives way to the Inspector, which shows it) */
    function flyPin(code, name, hex) {
      const mh = M.data && M.data().muniHexes, own = mh && mh.get(code);
      if (!(hex >= 0) && own && own.length) hex = own[0];
      if (!(hex >= 0)) { A.toast("Ese municipio no tiene hexágono propio (es muy pequeño)."); return; }
      if (A.fichaCam) A.fichaCam.forget();
      A.closeCity();
      const target = { code, name }, list = A.highlightMuni(code, hex);
      if (!U.isMobile()) { if ($("advisorPanel").classList.contains("open")) A.closeSheet("advisorPanel"); A.pin(hex, target); }
      else { M.setSelected(hex); A.renderInspector(hex, target); A.openSheet("inspector"); }
      if (list.length > 3) A.flyToList(list, 22); else A.flyToHex(hex, 22);
    }
    /** the province's municipalities in the Explorer: its table filtered by the INE code (they all start with it) */
    function showTowns(code) {
      if (!T.explorer || !T.explorer.show) return;
      // asked of ui/explorer.js (peticiones.md): its own province filter, which reads «Cuenca» and not the code «16»
      if (T.explorer.provFilter) { T.explorer.show({ ds: "munis", prov: code }); return; }
      if (T.explorer.show({ ds: "munis" }) === false) return;
      const q = $("exSearch");
      if (!q || (T.explorer.dataset && T.explorer.dataset() !== "munis")) return;
      q.value = code;
      q.dispatchEvent(new Event("input", { bubbles: true }));
    }

    // R3-provincia-3: the community (lights and frames its provinces) and the sister provinces (each opens its sheet)
    const ccaaOf = (k) => (P.ccaa ? P.ccaa[k] : null);
    function ccaaHexes(cc) {
      const c = A.cols, out = [];
      if (c && c.ccaa) for (let i = 0; i < c.ccaa.length; i++) if (String(c.ccaa[i]) === cc) out.push(i);
      return out;
    }
    function ccaaHTML(k, name, ccaa, ccaaName) {
      const sibs = [];
      P.code.forEach((c, i) => { if (i !== k && ccaa && ccaaOf(i) === ccaa) sibs.push([String(c), P.name[i]]); });
      if (!sibs.length) return ccaaName && U.norm(ccaaName) !== U.norm(name) ? `<div class="cv-epithet">${U.esc(ccaaName)}</div>` : ""; // not «La Rioja / La Rioja»
      return `<div class="pv-ccaa-row"><button type="button" class="cv-epithet pv-ccaa" data-pv-ccaa="${U.esc(ccaa)}" aria-pressed="false" ` +
        `title="${U.esc(`Iluminar y encuadrar las ${sibs.length + 1} provincias de ${ccaaName}`)}">${U.esc(ccaaName)}<span class="pv-ccaa-go" aria-hidden="true">🗺️</span></button>` +
        `<span class="pv-sibs" role="group" aria-label="${U.esc("Otras provincias de " + ccaaName)}">` +
        sibs.map(([c, n]) => `<button type="button" class="pv-sib" data-pv-prov="${U.esc(c)}" title="${U.esc("Ficha de la taifa de " + n)}">${U.esc(n)}</button>`).join("") + `</span></div>`;
    }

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
      const lensOn = S.lens && S.lens.key, indSrc = [];
      const inds = INDICATORS.filter(([f]) => P[f]).map(([f, lens, lab, unit]) => {
        const x = val(f), r = rankOf(f, x, 1), fd = (DATA.exP.fields || {})[f] || {};
        indSrc.push([/^.[a-zà-ÿ]/.test(lab) ? lab.charAt(0).toLowerCase() + lab.slice(1) : lab, fd.source]); // «paro (EPA)», «PIB per cápita»
        return `<div class="pv-ind${lens === lensOn ? " pv-on" : ""}" data-lens="${lens}" title="${U.esc((fd.label || lab) + (fd.source ? " · " + fd.source : ""))}"><small>${U.esc(lab)}</small>` +
          `<b>${U.esc(U.fmt(x, unit))}</b><span class="pv-rank">${r ? `#${r.r} de ${r.n}` : "sin dato"}</span>${esHTML(x, spainOf(f), lens, unit)}</div>`;
      }).join("");
      shownLens = S.lens;
      const gv = GVA.map(([f, lab, col]) => [val(f), lab, col, f]).filter(([v]) => v != null && v > 0);
      const emp = val("empTot");
      const gvaHTML = gv.length ? `<div class="pv-gva" role="img" aria-label="VAB por sector">` +
        gv.map(([v, lab, col]) => `<span style="flex:${v};background:${col}" title="${U.esc(lab)}: ${pct1(v)}"></span>`).join("") + `</div>` + gvaRowsHTML(gv) +
        `<div class="note">De mayor a menor. La raya clara marca la cuota de España (sumando el VAB de las ${P.gva ? P.gva.filter((g) => g > 0).length : 52} provincias); ×N, cuántas veces la de España, cuando la pasa en un 25 % o más.</div>` : "";
      const yHTML = yieldsHTML(code, name);
      const townHTML = townsHTML(code);
      const memeHTML = medalsHTML(val);
      // R3-provincia-1: the foot, one line per block with its source and year (explorer_provs.fields), and the Almanaque
      const memeSrc = MEMES.filter(([, ph]) => memeHTML.indexOf("en " + U.esc(ph)) >= 0).map(([f, ph]) => [ph, fsrc(f)]);
      const foot = [
        ["Cabecera", srcLine([["habitantes", fsrc("pop")], ["variación desde 2001", fsrc("popChange")]].concat(memeSrc))],
        ["Indicadores", srcLine(indSrc)],
        ["Rendimientos", yHTML ? "notas de 0 a 12 de cada casilla, hechas con las fuentes de todo el mapa (cómo, en el Almanaque › Rendimientos)" : ""],
        ["De qué vive", gvaHTML ? srcLine([["VAB por sector", fsrc("gvaSh_pub") || fsrc("gva")]].concat(emp != null ? [["ocupados", fsrc("empTot")]] : [])) : ""],
        ["Ciudades y pueblos", townHTML ? srcLine([["habitantes", townSrc()]]) : ""],
      ].filter((r) => r[1]);

      el.innerHTML = `<button class="btn-x cv-x" type="button" data-pv-close aria-label="Cerrar">×</button><div class="pv" data-prov="${U.esc(code)}">` +
        `<div class="pv-mini" aria-hidden="true"><div class="pv-mini-in"><b class="pv-mini-name">${U.esc(name)}</b><span class="pv-mini-pop">${U.fmt(pop)} hab${pr ? ` · #${pr.r} de ${pr.n}` : ""}</span></div></div>` +
        `<div class="cv-hero"><div class="pv-kicker">📜 Ficha de la taifa</div><div class="cv-name">${U.esc(name)}</div>` + ccaaHTML(k, name, ccaa, ccaaName) +
        `<div class="cv-meta"><span><b>${U.fmt(pop)}</b> habitantes</span>${pr ? `<span>#${pr.r} de ${pr.n}<span class="pv-inpop"> en población</span></span>` : ""}${chgHTML}</div>` +
        memeHTML + `<div class="cv-actions"><button class="btn btn-gold" type="button" data-pv-fly>🗺️ Ver la taifa en el mapa</button></div></div>` +
        (inds ? `<div class="cv-sec"><h3>Indicadores</h3><div class="pv-ind-grid">${inds}</div><div class="note">#1 = el valor más alto de las ${statOf("pop").n} provincias. ` +
          `España: media de las ${statOf("pop").n} provincias ponderada por población (la densidad, por superficie); en renta y paro, la misma cifra que en la ficha de ciudad.</div></div>` : "") +
        (yHTML ? `<div class="cv-sec">${yHTML}</div>` : "") +
        (gvaHTML ? `<div class="cv-sec"><h3 class="pv-h3">De qué vive (VAB por sector)${emp != null ? `<span class="pv-emp">${U.fmt(emp)} ocupados</span>` : ""}</h3>${gvaHTML}</div>` : "") +
        (townHTML ? `<div class="cv-sec" data-pv-sec="towns">${townHTML}</div>` : "") +
        `<div class="cv-sec pv-foot"><h3>Fuentes</h3>${foot.length ? `<ul class="pv-src">${foot.map(([b, t]) => `<li><b>${b}:</b> ${t}.</li>`).join("")}</ul>` : ""}` +
        `<button type="button" class="cv-more" data-pv-alm="fuentes">Fuentes y método →</button></div></div>`;
      el.hidden = false;
      el.scrollTop = 0;
      openedAt = performance.now();
      document.body.classList.add("city-open");
      S.cityId = null;
      S.provId = code;
      if (U.isMobile()) A.closeSheets();
      el.querySelector("[data-pv-close]").addEventListener("click", (e) => { if (!ghost(e)) A.closeCity(); });
      const provList = A.provHexList(code);
      el.querySelector("[data-pv-fly]").addEventListener("click", (e) => {
        if (ghost(e)) return;
        const cb = el.querySelector("[data-pv-ccaa]");
        if (cb) cb.setAttribute("aria-pressed", "false");
        flyLit(provList);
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

    /** the sheet's own «fly» buttons (the taifa, its community): lit under the veil and framed, as the user's own move */
    function flyLit(list) {
      if (!list.length) return;
      if (A.fichaCam) A.fichaCam.forget();
      // phone portrait: lower the sheet to its tab (the province stays open and in the link); without tabs, as before.
      // Phone landscape: the sheet is a side column (style.css), as on a desktop
      if (U.isMobile() && !window.matchMedia("(max-height: 500px) and (min-aspect-ratio: 1/1)").matches) { if (A.sheetLevel) A.sheetLevel("cityView", "peek"); else A.closeCity(true); }
      M.setHighlight(list, false, { veil: true });
      A.flyToList(list);
      A.userMoved = true;
    }
    const pvBox = () => { const el = $("cityView"); return el.hidden ? null : el.querySelector(".pv"); };
    // R3-provincia-2/3: the sheet's new buttons, by delegation (the towns block is drawn again when explorer_munis arrives)
    $("cityView").addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("[data-pv-city], [data-pv-muni], [data-pv-ex], [data-pv-alm], [data-pv-ccaa], [data-pv-prov]");
      const box = pvBox();
      if (!t || !box || !box.contains(t) || ghost(e)) return;
      const ds = t.dataset;
      if (ds.pvCity) { A.openCity(ds.pvCity); return; }
      if (ds.pvMuni) { flyPin(ds.pvMuni, ds.pvName || "", ds.pvHex === "" ? -1 : +ds.pvHex); return; }
      if (t.hasAttribute("data-pv-ex")) { showTowns(box.dataset.prov); return; }
      if (ds.pvAlm) { if (A.openAlmanac) A.openAlmanac(ds.pvAlm); else if (A.openModal) A.openModal(); return; }
      if (ds.pvProv) {
        // the sheet is drawn anew: the focus would fall to the page's body; it goes to the new sheet's sister provinces
        A.openProvince(ds.pvProv);
        const v = $("cityView"), nb = v.querySelector(".pv .pv-sib") || v.querySelector("[data-pv-close]");
        if (nb && document.activeElement === document.body) nb.focus({ preventScroll: true });
        return;
      }
      if (ds.pvCcaa) {
        // the community lit and framed; the same button again: back to the taifa
        const on = t.getAttribute("aria-pressed") !== "true";
        t.setAttribute("aria-pressed", String(on));
        flyLit(on ? ccaaHexes(ds.pvCcaa) : A.provHexList(box.dataset.prov));
      }
    });
    // R3-provincia-1: a compact bar (name, inhabitants and place: 52 px on a desktop, the 44 px handle on a phone) as soon
    // as the name has gone under it, so that the sheet is never left without a title
    /** the compact bar: the name wins room (the inhabitants go first, then the name shrinks), as in the city's */
    function fitMini(mi) {
      const nm = mi.querySelector(".pv-mini-name");
      mi.classList.remove("no-pop", "sm-name");
      // in fractional pixels: scrollWidth rounds (ui/city.js)
      const r = document.createRange(); r.selectNodeContents(nm);
      ["no-pop", "sm-name"].forEach((k) => { if (r.getBoundingClientRect().width > nm.getBoundingClientRect().width + 0.05) mi.classList.add(k); });
    }
    let scrollRaf = 0;
    $("cityView").addEventListener("scroll", () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        const box = pvBox(), name = box && box.querySelector(".cv-hero .cv-name"), mi = box && box.querySelector(".pv-mini-in");
        if (!name || !mi) return;
        const was = box.classList.contains("pv-compact");
        box.classList.toggle("pv-compact", name.getBoundingClientRect().bottom - mi.getBoundingClientRect().top <= mi.offsetHeight + 1);
        if (!was && box.classList.contains("pv-compact")) fitMini(mi); // the web fonts are in by now
      });
    }, { passive: true });
    // R3-provincia-1: the row of the active lens stands out, also when the lens changes with the sheet open (every lens
    // change redraws the map, which emits "view": the same watch as the advisors' chips)
    let shownLens = null;
    if (M.on) M.on("view", () => {
      if (S.lens === shownLens) return;
      shownLens = S.lens;
      const box = pvBox();
      if (box) box.querySelectorAll(".pv-ind[data-lens]").forEach((r) => r.classList.toggle("pv-on", !!S.lens && r.dataset.lens === S.lens.key));
    });
    // explorer_munis may arrive after the sheet opened (ui/app.js: «taifas:munis»): its towns replace the cities
    document.addEventListener("taifas:munis", () => {
      const box = pvBox(), sec = box && box.querySelector('[data-pv-sec="towns"]');
      if (!box) return;
      const html = townsHTML(box.dataset.prov);
      if (sec && html) sec.innerHTML = html;
    });

    return { openProvince };
  };
})(window.T);
