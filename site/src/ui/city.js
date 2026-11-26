/* TAIFAS — UI: city view (the city sheet: yields, districts, citizens, stats, wonders, trivia). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).city = function (A) {
    const { S, provNames, cityById, wonderById } = A;

    // ---- medallas, etiqueta y comparaciones con España (todo en el cliente, sin tocar el generador)
    const RANKS = [ // #1 = el valor más alto; low = coletilla para el fondo de la tabla
      { key: "pop", label: "en población", unit: "hab", get: (c) => c.pop, low: "(pueblo con ínfulas)" },
      { key: "income", label: "en renta por persona", unit: "€", get: (c) => c.stats && c.stats.income, low: "(bolsillo flaco)" },
      { key: "popChange", label: "en crecimiento", unit: "% desde 2001", ex: "popChange", lowNeg: "(se vacía)" },
      { key: "bars", label: "en bares por vecino", unit: "bares/10.000 hab", get: (c) => (c.stats && c.stats.bars != null && c.pop ? (c.stats.bars / c.pop) * 1e4 : null), low: "(aquí se cena en casa)" },
      { key: "sun", label: "en horas de sol", unit: "h/año", ex: "sunHours", low: "(paraguas fijo)" },
      { key: "age65", label: "en mayores de 65", unit: "%", get: (c) => c.stats && c.stats.age65, low: "(ni rastro de petanca)" },
    ];
    let rankCache = null;
    function ranks() {
      if (rankCache) return rankCache;
      const cities = (A.DATA && A.DATA.cities) || [], ex = A.DATA && A.DATA.exM && A.DATA.exM.cols;
      const exIdx = new Map();
      if (ex && ex.code) ex.code.forEach((code, i) => exIdx.set(code, i));
      rankCache = RANKS.map((r) => {
        const val = new Map();
        cities.forEach((c) => {
          let v = r.ex ? (ex && ex[r.ex] && exIdx.has(c.id) ? ex[r.ex][exIdx.get(c.id)] : null) : r.get(c);
          if (typeof v === "number" && isFinite(v)) val.set(c.id, v);
        });
        const sorted = [...val.values()].sort((a, b) => b - a);
        const rank = new Map();
        val.forEach((v, id) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] > v) lo = m + 1; else hi = m; } rank.set(id, lo + 1); }); // 1 + nº de ciudades estrictamente mejores
        return { r, val, rank, n: sorted.length };
      });
      return rankCache;
    }
    function medals(c) {
      const MED = ["🥇", "🥈", "🥉"];
      const picks = ranks().filter((x) => x.rank.has(c.id) && x.n > 1).map((x) => {
        const k = x.rank.get(c.id), v = x.val.get(c.id);
        return { x, k, v, ext: Math.min(k, x.n + 1 - k) }; // lo extremo, por arriba o por abajo
      }).sort((a, b) => a.ext - b.ext);
      // solo lo notable (cuarto de arriba o de abajo), hasta 4; si nada destaca, el puesto más extremo
      let keep = picks.filter((p) => p.ext <= p.x.n * 0.25).slice(0, 4);
      if (!keep.length) keep = picks.slice(0, 1);
      return keep.map(({ x, k, v }) => {
        const bottom = k > x.n * 0.9;
        const note = bottom ? (x.r.lowNeg ? (v < 0 ? x.r.lowNeg : "") : x.r.low || "") : "";
        const tip = `${x.r.label.replace(/^en /, "")}: ${U.fmt(v, x.r.unit)} · puesto ${k} de ${x.n} ciudades`;
        return `<span class="medal${k <= 3 ? " top" : bottom ? " low" : ""}" title="${U.esc(tip)}">${k <= 3 ? MED[k - 1] + " " : ""}#${k} ${U.esc(x.r.label)}${note ? " " + U.esc(note) : ""}</span>`;
      }).join("");
    }
    // etiqueta: primer distrito con carácter según esta prioridad (o, cuando haya `lq` numérico, el de mayor lq ≥ 1,5).
    // Fuera a propósito: cuartel (basta 1 instalación en OSM), financiero (LQ ≥ 1,3), histórico/catedral/playa (demasiado comunes).
    const TAGS = [["guirilandia", "GUIRILANDIA"], ["puerto", "CIUDAD PUERTO"], ["tapeo", "CIUDAD DE TAPEO"], ["ladrillo", "CIUDAD LADRILLO"], ["industria", "CIUDAD FABRIL"],
      ["tech", "CIUDAD TECH"], ["campus", "CIUDAD CAMPUS"], ["molinos", "CIUDAD EÓLICA"], ["huerta", "CIUDAD HUERTA"]];
    const TAG = new Map(TAGS);
    function cityTag(c) {
      const ds = (c.districts || []).filter((d) => TAG.has(d.key));
      const constr = (c.citizens || []).find((x) => x.label === "Construcción" && typeof x.lq === "number" && x.lq >= 1.5);
      if (constr) ds.push({ key: "ladrillo", label: "Construcción", reason: `${(constr.share * 100).toFixed(1).replace(".", ",")} % de empresas de construcción (LQ ${constr.lq.toFixed(2).replace(".", ",")}, DIRCE 2025)`, lq: constr.lq });
      const byLq = ds.filter((d) => typeof d.lq === "number" && d.lq >= 1.5).sort((a, b) => b.lq - a.lq)[0];
      const d = byLq || TAGS.map(([k]) => ds.find((x) => x.key === k)).find(Boolean);
      return d ? `<div class="cv-tag" title="${U.esc("Por " + d.label + ": " + (d.reason || ""))}">${TAG.get(d.key)}</div>` : "";
    }
    // referencia de España: media de las 52 provincias ponderada por población (explorer_provs)
    const ES_FIELD = { income: "incomePerson", age65: "age65", foreign: "foreign", unemp: "unemp" };
    let esCache = null;
    function spain(k) {
      if (!esCache) {
        esCache = {};
        const P = A.DATA && A.DATA.exP && A.DATA.exP.cols;
        if (P && P.pop) for (const sk in ES_FIELD) {
          const col = P[ES_FIELD[sk]]; let s = 0, w = 0;
          if (col) col.forEach((v, i) => { const p = P.pop[i]; if (typeof v === "number" && p > 0) { s += v * p; w += p; } });
          if (w) esCache[sk] = s / w;
        }
      }
      return esCache[k];
    }
    function vsSpain(k, v, unit) {
      const es = spain(k);
      if (es == null || typeof v !== "number") return "";
      const lens = ((A.DATA && A.DATA.lenses) || []).find((l) => l.field === k);
      const better = lens && (lens.better === "up" || lens.better === "down") ? lens.better : null;
      const d = v - es, tie = Math.abs(d) < Math.abs(es) * 0.005;
      const arrow = tie ? "=" : d > 0 ? "▲" : "▼";
      const cls = tie || !better ? "neu" : (d > 0) === (better === "up") ? "good" : "bad";
      return `<span class="vs-es ${cls}" title="Media de España ponderada por población (52 provincias): ${U.esc(U.fmt(es, unit))}">${arrow} España ${U.esc(U.fmt(es, unit))}</span>`;
    }

    function openCity(id) {
      const c = cityById.get(id);
      if (!c) return;
      S.cityId = id;
      const el = $("cityView");
      const caps = { estado: "👑 Capital del Estado", ccaa: "★ Capital autonómica", prov: "◆ Capital de provincia" };
      const y = c.yields || {};
      const yields = U.YIELDS.map((k) => `<div class="yield-cell" title="${k.label}"><span class="yi">${k.icon}</span><b>${y[k.key] != null ? U.fmt(y[k.key]) : "—"}</b><small>${k.label}</small></div>`).join("");
      const districts = (c.districts || []).map((d) => `<div class="district" title="${U.esc(d.reason || "")}"><span class="di">${U.esc(d.icon || "🏛️")}</span><b>${U.esc(d.label)}${typeof d.lq === "number" && isFinite(d.lq) ? ` <span class="d-lq">×${d.lq.toFixed(1).replace(".", ",")}</span>` : ""}</b><small>${U.esc(d.reason || "")}</small></div>`).join("");
      const cit = (c.citizens || []).slice(0, 12);
      const maxShare = Math.max(0.0001, ...cit.map((x) => Math.max(x.share || 0, x.natShare || 0)));
      const pct = (v) => (v * 100).toFixed(1).replace(".", ",") + " %";
      const citizens = cit.map((x) => {
        const lq = x.lq != null ? x.lq : x.natShare ? x.share / x.natShare : null;
        const cls = lq == null ? "mid" : lq >= 1.25 ? "hi" : lq <= 0.8 ? "lo" : "mid";
        return `<div class="cit-row" title="${U.esc(x.label)}: ${pct(x.share)} (España ${pct(x.natShare)})"><span class="cl">${U.esc(x.label)}</span>` +
          `<span class="cit-bars"><span class="b" style="width:${((x.share / maxShare) * 100).toFixed(1)}%"></span><span class="n" style="left:${((x.natShare / maxShare) * 100).toFixed(1)}%"></span></span>` +
          `<span class="cit-val"><span class="cit-share">${pct(x.share)}</span> <span class="lq ${cls}">LQ ${lq == null ? "—" : lq.toFixed(2).replace(".", ",")}</span></span></div>`;
      }).join("");
      const statLabels = { income: ["Renta neta por persona", "€"], age65: ["Mayores de 65", "%"], foreign: ["Extranjeros", "%"], unemp: ["Paro provincial (EPA)", "%"], bars: ["Bares en OSM", ""], churches: ["Templos en OSM", ""] };
      const stats = Object.entries(c.stats || {}).filter(([, v]) => v != null).map(([k, v]) => {
        const [lab, unit] = statLabels[k] || [k, ""];
        return `<div class="stat"><small>${U.esc(lab)}</small><b>${U.esc(U.fmt(v, unit))}</b>${vsSpain(k, v, unit)}</div>`;
      }).join("");
      const wonders = (c.wonders || []).map((wid) => wonderById.get(wid)).filter(Boolean).map((w) =>
        `<div class="badge" style="cursor:default"><span class="bi">${U.WONDER_ICONS[w.kind] || "★"}</span><span><b>${U.esc(w.name)}</b><small>${U.esc(w.stat || "")}${w.rule ? " · " + U.esc(w.rule) : ""}</small></span></div>`).join("");
      const fun = (c.fun || []).map((f) => `<li>${U.esc(f)}</li>`).join("");
      // the × sits outside the hero (sticky on its own) so it stays reachable when the hero scrolls away on phones
      const medalRow = medals(c);
      el.innerHTML = `<button class="btn-x cv-x" type="button" data-cv-close aria-label="Cerrar">×</button><div class="cv-hero">` + cityTag(c) +
        `<div class="cv-name">${U.esc(c.name)}</div>` + (c.epithet ? `<div class="cv-epithet">«${U.esc(c.epithet)}»</div>` : "") +
        `<div class="cv-meta"><span><b>${U.fmt(c.pop)}</b> habitantes</span><span>${U.esc(c.provName || provNames[c.prov] || "")}${c.ccaaName ? " · " + U.esc(c.ccaaName) : ""}</span>` +
        (c.capital && caps[c.capital] ? `<span>${caps[c.capital]}</span>` : "") + `<span>Nivel ${c.tier}</span></div>` +
        `<div class="cv-actions"><button class="btn btn-gold" type="button" data-cv-fly>🗺️ Volar en el mapa</button></div></div>` +
        (medalRow ? `<div class="cv-sec cv-medals"><h3>Medallas (entre ${ranks()[0].n} ciudades)</h3><div class="medal-row">${medalRow}</div></div>` : "") +
        `<div class="cv-sec"><h3>Rendimientos</h3><div class="yield-grid">${yields}</div></div>` +
        (districts ? `<div class="cv-sec"><h3>Distritos</h3><div class="district-grid">${districts}</div></div>` : "") +
        (citizens ? `<div class="cv-sec"><h3>Gremios (empresas)</h3><div class="cit-key"><span><i></i>${U.esc(c.name)}</span><span><i class="nk"></i>media de España</span><span>LQ = cociente de localización</span></div>${citizens}` +
          (c.citizensNote ? `<div class="note">${U.esc(c.citizensNote)}</div>` : "") + `</div>` : "") +
        (stats ? `<div class="cv-sec"><h3>Estadísticas</h3><div class="stat-grid">${stats}</div></div>` : "") +
        (wonders ? `<div class="cv-sec"><h3>Maravillas</h3><div class="badge-row">${wonders}</div></div>` : "") +
        (fun ? `<div class="cv-sec"><h3>Curiosidades</h3><ul class="fun-list">${fun}</ul></div>` : "");
      el.hidden = false;
      el.scrollTop = 0;
      document.body.classList.add("city-open");
      if (U.isMobile()) A.closeSheets();
      el.querySelector("[data-cv-close]").addEventListener("click", closeCity);
      el.querySelector("[data-cv-fly]").addEventListener("click", () => {
        if (U.isMobile()) closeCity();
        A.highlightMuni(c.id, c.hex);
        A.flyToHex(c.hex, 24);
      });
      A.updateFitRect();
      if (!U.isMobile()) { A.highlightMuni(c.id, c.hex); A.flyToHex(c.hex, M.hexPx()); /* pan (same zoom) so the city is not under the panel */ }
    }
    function closeCity() { $("cityView").hidden = true; S.cityId = null; document.body.classList.remove("city-open"); A.refitAfterSheet(); }

    return { openCity, closeCity };
  };
})(window.T);
