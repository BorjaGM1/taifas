/* TAIFAS — UI: city view (the city sheet: headlines, seals, citizens, yields, districts, guilds, wonders, trivia, look-alikes). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).city = function (A) {
    const { S, provNames, cityById, wonderById } = A;
    const D = () => A.DATA || {};
    // R3-navegacion-5: explorer_munis.json still on its way (app.js): what is read from it waits («…»), never a provisional
    // rank from another source nor a «sin dato» for a figure that is coming
    const waiting = () => !D().exM && !!(A.munisPending && A.munisPending());

    // ---- columns of explorer_munis (by INE code of 5 digits) and explorer_provs (2 digits), and their sources
    const idx = { m: null, p: null };
    function colVal(kind, code, f) {
      const X = (kind === "m" ? D().exM : D().exP), C = X && X.cols;
      if (!C || !C[f] || !C.code) return null;
      if (!idx[kind]) { idx[kind] = new Map(); C.code.forEach((k, i) => idx[kind].set(String(k), i)); }
      const i = idx[kind].get(String(code)), v = i == null ? null : C[f][i];
      return typeof v === "number" && isFinite(v) ? v : null;
    }
    const mv = (c, f) => colVal("m", c.id, f);
    const pv = (code, f) => colVal("p", code, f);
    /** a column's source and year, as the explorer states it (fields[…].source) */
    const fsrc = (f, prov) => { const X = (prov ? D().exP : D().exM) || {}; return ((X.fields || {})[f] || {}).source || ""; };
    /** «Fuente: …» at the foot of a block: items [label | null, source], each source once per label */
    function srcFoot(items, extra) {
      const groups = [];
      items.forEach(([lab, s]) => {
        if (!s) return;
        let g = groups.find((x) => x.lab === lab);
        if (!g) groups.push((g = { lab, s: [] }));
        if (g.s.indexOf(s) < 0) g.s.push(s);
      });
      const labelled = groups.some((g) => g.lab);
      const txt = !groups.length ? "" : labelled
        ? "Fuente. " + groups.map((g) => (g.lab ? g.lab.charAt(0).toUpperCase() + g.lab.slice(1) + ": " : "") + g.s.join(", ") + ".").join(" ")
        : "Fuente: " + groups[0].s.join(", ") + ".";
      return txt || extra ? `<div class="cv-src">${U.esc(txt)}${extra ? (txt ? " " : "") + U.esc(extra) : ""}</div>` : "";
    }
    const lensBy = (pred) => ((D().lenses || []).find(pred) || null);
    const betterOf = (l) => (l && (l.better === "up" || l.better === "down") ? l.better : null);
    const x1 = (v) => v.toFixed(1).replace(".", ",");
    const pct = (v) => (v * 100).toFixed(1).replace(".", ",") + " %";
    const signed = (v, unit) => (v > 0 ? "+" : "") + U.fmt(v, unit);
    // bars per 10,000: the explorer's figure (the one the yields and the lens show), else the count over the population
    const barsPer10k = (c) => { const v = mv(c, "barsPer10k"); return v != null ? v : !waiting() && c.stats && c.stats.bars != null && c.pop ? (c.stats.bars / c.pop) * 1e4 : null; };
    /** the epithet's figures in Alegreya Sans (IM Fell's old-style 0 reads as an «o»): escaped piece by piece */
    const numSpans = (s) => String(s).split(/(\d+(?:[.,]\d+)*)/).map((p, i) => (i % 2 ? `<span class="num">${U.esc(p)}</span>` : U.esc(p))).join("");

    // ---- R2-ciudad-1: four fixed seals in every city and, at most, two mentions (10 first or 10 last of a longer list).
    // #1 = the highest value; low = the tag line for the bottom of the table
    const SEALS = [
      { label: "Población", unit: "hab", get: (c) => c.pop, low: "pueblo con ínfulas" },
      { label: "Renta por persona", unit: "€", get: (c) => c.stats && c.stats.income, low: "bolsillo flaco" },
      { label: "Crecimiento desde 2001", unit: "%", ex: "popChange", lowNeg: "se vacía" },
      { label: "Bares por vecino", unit: "bares/10.000 hab", get: barsPer10k, low: "aquí se cena en casa" },
    ];
    const MENTIONS = [
      { label: "en densidad", unit: "hab/km²", ex: "dens" },
      { label: "en extranjeros", unit: "%", get: (c) => c.stats && c.stats.foreign },
      { label: "en mayores de 65", unit: "%", get: (c) => c.stats && c.stats.age65, low: "ni rastro de petanca" },
      { label: "en horas de sol", unit: "h/año", ex: "sunHours", low: "paraguas fijo" },
      { label: "en rotondas por 100 km²", unit: "rotondas/100 km²", ex: "roundaboutsPer100km2" },
      { label: "en distancia al Mercadona", unit: "km", ex: "mercadonaKm" },
    ];
    const tables = new Map();
    function table(r) {
      if (tables.has(r)) return tables.get(r);
      const val = new Map();
      (D().cities || []).forEach((c) => { const v = r.ex ? mv(c, r.ex) : r.get(c); if (typeof v === "number" && isFinite(v)) val.set(c.id, v); });
      const t = { val, asc: [...val.values()].sort((a, b) => a - b) };
      tables.set(r, t);
      return t;
    }
    /** k: 1 + the cities strictly above (ties share it); ge / le: how many are at least / at most as high (ties count) */
    function place(r, id) {
      const t = table(r), v = t.val.get(id), a = t.asc, n = a.length;
      if (v == null) return null;
      let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; }
      const lt = lo; hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m + 1; else hi = m; }
      return { v, n, k: n - lo + 1, ge: n - lt, le: lo };
    }
    const METAL = { gold: "oro", silver: "plata", bronze: "cobre" };
    function sealsHTML(c) {
      return `<div class="cv-seals cv-medals" aria-label="Puesto entre las ciudades del mapa">` + SEALS.map((r) => {
        const p = place(r, c.id);
        if (!p && waiting() && (r.ex || r.get === barsPer10k)) return `<div class="seal s-none" title="${U.esc(r.label)}: llegando los datos de los municipios…"><span class="seal-sh"><b>…</b></span><span class="seal-l">${U.esc(r.label)}</span></div>`;
        if (!p) return `<div class="seal s-none" title="${U.esc(r.label)}: sin dato"><span class="seal-sh"><b>—</b></span><span class="seal-l">${U.esc(r.label)}</span></div>`;
        const m = p.k <= 10 ? "gold" : p.k <= 50 ? "silver" : "bronze", bottom = p.k > p.n * 0.9;
        const note = bottom ? (r.lowNeg ? (p.v < 0 ? r.lowNeg : "") : r.low || "") : "";
        const tip = `${r.label}: ${r.ex === "popChange" ? signed(p.v, r.unit) : U.fmt(p.v, r.unit)} · puesto ${p.k} de ${p.n} ciudades · ${METAL[m]} (oro del 1 al 10, plata hasta el 50, cobre el resto)`;
        return `<div class="seal s-${m}" title="${U.esc(tip)}"><span class="seal-sh"><b>#${p.k}</b><small>de ${p.n}</small></span>` +
          `<span class="seal-l">${U.esc(r.label)}</span>${note ? `<span class="seal-c">${U.esc(note)}</span>` : ""}</div>`;
      }).join("") + `</div>`;
    }
    function mentionsHTML(c) {
      const picks = MENTIONS.map((r) => ({ r, p: place(r, c.id) })).filter((x) => x.p && x.p.n > 20 && (x.p.ge <= 10 || x.p.le <= 10))
        .sort((a, b) => Math.min(a.p.ge, a.p.le) - Math.min(b.p.ge, b.p.le)).slice(0, 2);
      if (!picks.length) return "";
      return `<div class="medal-row cv-mentions">` + picks.map(({ r, p }) => {
        const top = p.ge <= 10, note = !top && r.low ? ` (${r.low})` : "";
        const tip = `${r.label.replace(/^en /, "")}: ${U.fmt(p.v, r.unit)} · puesto ${p.k} de ${p.n} ciudades`;
        return `<span class="medal ${top ? "top" : "low"}" title="${U.esc(tip)}">#${p.k} de ${p.n} ${U.esc(r.label)}: ${U.esc(U.fmt(p.v, r.unit))}${U.esc(note)}</span>`;
      }).join("") + `</div>`;
    }

    // ---- etiqueta: el distrito con el cociente más alto desde ×1,5 o, si no lo hay, el primero de esta lista. Fuera a
    // propósito: cuartel (basta 1 instalación en OSM), financiero (LQ ≥ 1,3), histórico/catedral/playa (demasiado comunes),
    // y todo lo que sale de un dato de la provincia (R2-ciudad-5)
    const TAGS = [["guirilandia", "GUIRILANDIA", "Guirilandia"], ["puerto", "CIUDAD PUERTO", "Ciudad Puerto"], ["tapeo", "CIUDAD DE TAPEO", "Ciudad de Tapeo"],
      ["ladrillo", "CIUDAD LADRILLO", "Ciudad Ladrillo"], ["industria", "CIUDAD FABRIL", "Ciudad Fabril"], ["tech", "CIUDAD TECH", "Ciudad Tech"],
      ["campus", "CIUDAD CAMPUS", "Ciudad Campus"], ["molinos", "CIUDAD EÓLICA", "Ciudad Eólica"], ["huerta", "CIUDAD HUERTA", "Ciudad Huerta"]];
    const TAG = new Map(TAGS), TAG_NAME = new Map(TAGS.map((t) => [t[0], t[2]]));
    /** { d: the district that gives the tag } or { prov: the best one, from the province's data } or {} */
    function tagPick(c) {
      const all = (c.districts || []).filter((d) => TAG.has(d.key));
      const provCit = /^Sin desglose/.test(c.citizensNote || ""); // guilds from the province's GVA: no Ladrillo from them
      const constr = !provCit && (c.citizens || []).find((x) => x.label === "Construcción" && typeof x.lq === "number" && x.lq >= 1.5);
      if (constr) all.push({ key: "ladrillo", label: "Construcción", reason: `${(constr.share * 100).toFixed(1).replace(".", ",")} % de empresas de construcción (LQ ${constr.lq.toFixed(2).replace(".", ",")}, DIRCE 2025)`, lq: constr.lq, level: "muni" });
      const best = (ds) => ds.filter((d) => typeof d.lq === "number" && d.lq >= 1.5).sort((a, b) => b.lq - a.lq)[0] || TAGS.map(([k]) => ds.find((x) => x.key === k)).find(Boolean);
      const d = best(all.filter((x) => x.level !== "prov"));
      return d ? { d } : { prov: best(all) };
    }
    // the source in brackets goes to the block's foot: «(LQ 1,92, DIRCE 2025)», «(Eurostat 2023)», «(INE 2025)»
    const stripSrc = (s) => String(s || "").replace(/\s*\((?:LQ [^)]*|[^()]*\b(?:19|20)\d\d\b[^()]*)\)/g, "");

    // ---- referencias de España. Renta y paro: media de las 52 provincias ponderada por población (explorer_provs);
    // vecinos (R2-ciudad-3): media de los municipios con dato ponderada por población (explorer_munis)
    const ES_FIELD = { income: "incomePerson", age65: "age65", foreign: "foreign", unemp: "unemp" };
    let esCache = null;
    function spain(k) {
      if (!esCache) {
        esCache = {};
        const P = D().exP && D().exP.cols;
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
      const better = betterOf(lensBy((l) => l.field === k));
      const d = v - es, tie = Math.abs(d) < Math.abs(es) * 0.005;
      const arrow = tie ? "=" : d > 0 ? "▲" : "▼";
      const cls = tie || !better ? "neu" : (d > 0) === (better === "up") ? "good" : "bad";
      return `<span class="vs-es ${cls}" title="Media de España ponderada por población (52 provincias): ${U.esc(U.fmt(es, unit))}">${arrow} España ${U.esc(U.fmt(es, unit))}</span>`;
    }
    const esM = {};
    function spainM(f) {
      if (!(f in esM)) {
        const X = D().exM && D().exM.cols; let s = 0, w = 0, n = 0;
        if (X && X[f] && X.pop) X[f].forEach((v, i) => { const p = X.pop[i]; if (typeof v === "number" && isFinite(v) && p > 0) { s += v * p; w += p; n++; } });
        esM[f] = w ? { v: s / w, n } : null;
      }
      return esM[f];
    }
    function vsSpainM(f, v, unit) {
      const es = spainM(f);
      if (!es || v == null) return "";
      const d = v - es.v, tie = Math.abs(d) < Math.abs(es.v) * 0.005;
      return `<span class="vs-es neu" title="Media de los ${U.esc(U.fmt(es.n))} municipios con dato, ponderada por población: ${U.esc(U.fmt(es.v, unit))}">${tie ? "=" : d > 0 ? "▲" : "▼"} España ${U.esc(U.fmt(es.v, unit))}</span>`;
    }
    const head = (label, value, extra, tip) => `<div class="cv-head"${tip ? ` title="${U.esc(tip)}"` : ""}><small>${U.esc(label)}</small><b>${U.esc(value)}</b>${extra || ""}</div>`;
    const growCls = (v) => { const b = betterOf(lensBy((l) => l.key === "vaciada")); return !v || !b ? "neu" : (v > 0) === (b === "up") ? "good" : "bad"; };

    // ---- R2-ciudad-2: three headlines under the epithet (inhabitants since 2001, income and the province's jobless rate)
    function headsHTML(c) {
      const chg = mv(c, "popChange"), inc = c.stats && c.stats.income, un = c.stats && c.stats.unemp, prov = c.provName || provNames[c.prov] || "";
      const unF = ((D().exP && D().exP.fields) || {}).unemp || {};
      return `<div class="cv-heads">` +
        head("Habitantes", U.fmt(c.pop), chg == null ? "" : `<span class="vs-es ${growCls(chg)}">${chg > 0 ? "▲" : chg < 0 ? "▼" : "="} ${U.esc(signed(chg, "%"))} desde 2001</span>`,
          `Padrón: ${fsrc("pop")}; variación desde 2001: ${fsrc("popChange")}`) +
        (inc != null ? head("Renta por persona", U.fmt(inc, "€"), vsSpain("income", inc, "€"), "Renta neta media por persona, " + fsrc("incomePerson")) : "") +
        (un != null ? head("Paro de la provincia", U.fmt(un, "%"), vsSpain("unemp", un, "%"), `${unF.desc || "Tasa de paro EPA"} de la provincia de ${prov} (la EPA no da dato municipal), ${fsrc("unemp", true)}`) : "") +
        `</div>`;
    }

    // ---- R2-ciudad-3: Vecinos
    function vecinosHTML(c) {
      const g = (f) => mv(c, f), fm = (D().exM && D().exM.fields) || {};
      const age = g("ageMean"), u = g("under18"), o = g("age65");
      let out = `<div class="cv-heads">` +
        (age != null ? head("Edad media", U.fmt(age, "años"), vsSpainM("ageMean", age, "años")) : "") +
        (u != null ? head("Menores de 18", U.fmt(u, "%"), vsSpainM("under18", u, "%")) : "") +
        (o != null ? head("65 años o más", U.fmt(o, "%"), vsSpainM("age65", o, "%")) : "") + `</div>`;
      if (u != null && o != null && c.pop > 0) {
        // «Cantera vs. Petanca»: 20 figures (5 % each, largest remainder), with Spain's split as a bar underneath
        const sh = [u, Math.max(0, 100 - u - o), o], cnt = sh.map((v) => Math.floor(v / 5));
        sh.map((v, k) => [v / 5 - cnt[k], k]).sort((a, b) => b[0] - a[0]).slice(0, Math.max(0, 20 - cnt.reduce((a, b) => a + b, 0))).forEach(([, k]) => cnt[k]++);
        const eu = spainM("under18"), eo = spainM("age65"), es = eu && eo ? [eu.v, Math.max(0, 100 - eu.v - eo.v), eo.v] : null;
        const lab = ["menores de 18", "de 18 a 64", "65 o más"], ico = ["👶", "🧑", "👴"];
        out += `<h4 class="cv-h4">Cantera vs. Petanca</h4>` +
          `<div class="cv-picto" role="img" aria-label="${U.esc(lab.map((l, k) => `${l}: ${U.fmt(sh[k], "%")}`).join(", "))}">` +
          cnt.map((n, k) => `<span class="pg pg${k}">${ico[k]}</span>`.repeat(n)).join("") + `</div>` +
          (es ? `<div class="cv-agebar" role="img" aria-label="España: ${U.esc(lab.map((l, k) => `${l} ${U.fmt(es[k], "%")}`).join(", "))}">${es.map((v, k) => `<span style="flex:${v.toFixed(2)}" title="España, ${lab[k]}: ${U.esc(U.fmt(v, "%"))}"></span>`).join("")}</div>` : "") +
          `<div class="cv-pkey">${ico.map((e, k) => `${e} ${lab[k]} <b>${U.esc(U.fmt(sh[k], "%"))}</b>`).join(" · ")}. Cada figura ≈ ${U.esc(U.fmt(Math.round(c.pop / 20)))} vecinos` +
          (es ? `; la barra de debajo es España (${es.map((v) => U.esc(U.fmt(v, "%"))).join(" · ")}).` : ".") + `</div>`;
      }
      const hh = g("hhSize"), hs = g("hhSingle"), fo = g("foreign");
      if (hh != null || hs != null || fo != null) out += `<div class="cv-heads cv-heads-2">` +
        (hh != null ? head("Personas por hogar", U.fmt(hh), vsSpainM("hhSize", hh, "")) : "") +
        (hs != null ? head("Hogares de una persona", U.fmt(hs, "%"), vsSpainM("hhSingle", hs, "%")) : "") +
        (fo != null ? head("Extranjeros", U.fmt(fo, "%"), vsSpainM("foreign", fo, "%")) : "") + `</div>`;
      // population 2001 → 2021 → today, with the year of the peak
      const now = (fsrc("pop").match(/\b(?:19|20)\d\d\b/) || [])[0], peak = g("popPeakYear");
      const stops = [["2001", g("pop2001")], ["2021", g("pop2021")], [now ? now + " (hoy)" : "Hoy", g("pop") != null ? g("pop") : c.pop]].filter((s) => s[1] != null);
      if (stops.length > 1) {
        const step = (a, b) => { const d = Math.round(((b - a) / a) * 1000) / 10; return `<span class="cv-pop-step vs-es ${growCls(d)}">${d > 0 ? "▲" : d < 0 ? "▼" : "="} ${U.esc(signed(d, "%"))} →</span>`; };
        const range = ((fm.popPeakYear || {}).desc || "").match(/\((\d{4}-\d{4})\)/);
        out += `<h4 class="cv-h4">Población</h4><div class="cv-popline">` +
          stops.map((s, k) => (k ? step(stops[k - 1][1], s[1]) : "") + `<span class="cv-pop-stop"><small>${U.esc(s[0])}</small><b>${U.esc(U.fmt(s[1]))}</b></span>`).join("") + `</div>` +
          (peak != null ? `<div class="cv-pkey">Máximo del padrón${range ? " (" + range[1] + ")" : ""}: <b>${U.esc(U.fmt(peak, "año"))}</b>${now && String(peak) === now ? ", que es hoy" : ""}.</div>` : "");
      }
      const n = spainM("ageMean");
      return out + srcFoot([["edades, hogares y extranjeros", fsrc("ageMean")], ["edades, hogares y extranjeros", fsrc("hhSize")], ["edades, hogares y extranjeros", fsrc("foreign")],
        ["población", fsrc("pop2001")], ["población", fsrc("pop2021")], ["población", fsrc("pop")]],
      n ? `España: media de los ${U.fmt(n.n)} municipios con dato, ponderada por población.` : "");
    }

    // ---- R2-ciudad-1: under each 0-12 grade, the real figure of the municipality to read it with
    function coverOf(i) { const cv = A.cols && A.cols.cover, e = A.enums && A.enums.cover; return cv && e && i != null && i >= 0 ? e[cv[i]] || null : null; }
    function yieldReal(k, c) {
      const g = (f) => mv(c, f), F = (f) => fsrc(f), prov = c.provName || provNames[c.prov] || "";
      // Oro, Ciencia and Fe are graded on the hex itself (its share of the province's GDP by population; its temples), so
      // their figure is the hex's (hexes.json), not a municipal one that can contradict the grade
      const hexCol = (f) => { const col = A.cols && A.cols[f], v = col && c.hex != null && c.hex >= 0 ? col[c.hex] : null; return typeof v === "number" && isFinite(v) ? v : null; };
      const gdpHex = () => { const gdp = pv(c.prov, "gdp"), pp = pv(c.prov, "pop"), hp = hexCol("pop"); return gdp == null || !pp || hp == null ? null : (gdp * hp) / pp; };
      if (k === "food") {
        const p = g("precipYear"), cv = coverOf(c.hex);
        return p == null ? null : { b: U.fmt(p, "mm"), s: "lluvia/año" + (cv ? " · " + cv : ""), src: [F("precipYear")],
          tip: (cv ? `La mitad de la nota es el uso agrario de la casilla, que aquí es ${cv} (CORINE). ` : "") + `Lluvia media: ${U.fmt(p, "mm")} al año.` };
      }
      if (k === "prod") {
        const v = pv(c.prov, "gvaSh_ind");
        return v == null ? null : { b: pct(v), s: "VAB industrial (prov.)", src: [fsrc("gvaSh_ind", true)], tip: `La mitad de la nota es el VAB industrial de la provincia repartido por población: en la de ${prov}, la industria pesa el ${pct(v)} del VAB.` };
      }
      if (k === "gold") {
        const v = gdpHex(), inc = c.stats && c.stats.income;
        return v == null ? null : { b: U.fmt(v, "M€"), s: "PIB estimado de su casilla", src: [fsrc("gdp", true), F("pop")],
          tip: `La nota es el PIB de la provincia de ${prov} repartido entre sus casillas por población: a esta, con unos ${U.fmt(hexCol("pop"))} vecinos, le tocan ${U.fmt(v, "M€")}.` +
            (inc != null ? ` La renta neta por persona del municipio, que no entra en la nota, es de ${U.fmt(inc, "€")}.` : "") };
      }
      if (k === "sci") {
        const v = g("universities");
        if (v) return { b: U.fmt(v), s: v === 1 ? "sede universitaria" : "sedes universitarias", src: [F("universities")], tip: "Sedes universitarias mapeadas en OSM en el término." };
        // none mapped in the municipality: what weighs is the R&D estimate (the community's % of GDP × the hex's GDP)
        const rd = pv(c.prov, "rd_pct_gdp"), gh = gdpHex();
        return rd == null || gh == null ? null : { b: U.fmt((rd / 100) * gh, "M€"), s: "I+D estimado de su casilla", src: [fsrc("rd_pct_gdp", true), fsrc("gdp", true)],
          tip: `${v === 0 ? "Ninguna sede universitaria en OSM en el término" : "Sin dato de sedes universitarias"}: pesa el gasto en I+D estimado, el ${U.fmt(rd, "%")} del PIB de ${c.ccaaName || "la comunidad"} aplicado al PIB de la casilla (${U.fmt(gh, "M€")}).` };
      }
      if (k === "cult") { const b = g("bic"), m = g("museums"); return b == null && m == null ? null : { b: U.fmt(b) + " BIC", s: U.fmt(m) + (m === 1 ? " museo" : " museos"), src: [F("bic"), F("museums")], tip: "Bienes de Interés Cultural (Wikidata) y museos (OSM) del término." }; }
      if (k === "faith") {
        const h = hexCol("churches"), n = c.stats && c.stats.churches, r = g("churchesPer10k"), v = h != null ? h : n;
        return v == null ? null : { b: U.fmt(v), s: h != null ? "templos en su casilla" : "templos", src: [F("churches")],
          tip: `Iglesias y ermitas en OSM${h != null ? " en la casilla de la ciudad" : ""}; la nota suma además 5 por catedral y 2 por monasterio.` +
            (n != null ? ` El municipio entero: ${U.fmt(n)} templos${r != null ? `, ${U.fmt(r)} por 10.000 hab.` : "."}` : "") };
      }
      if (k === "joy") { const v = g("barsPer10k"), n = c.stats && c.stats.bars; return v == null ? null : { b: U.fmt(v), s: "bares/10.000 hab", src: [F("barsPer10k")], tip: n != null ? `${U.fmt(n)} bares en OSM.` : "" }; }
      if (k === "tour") {
        const v = g("touristNightsPc");
        if (v != null) return { b: U.fmt(v), s: "noches/hab", src: [F("touristNightsPc")], tip: "Pernoctaciones en hoteles y apartamentos turísticos por habitante." };
        // not one of the INE's tourist points: the province's nights, spread by population as the grade does
        const h = pv(c.prov, "hotelNights"), a = pv(c.prov, "aptNights"), pp = pv(c.prov, "pop");
        return h == null || !pp ? null : { b: U.fmt((h + (a || 0)) / pp), s: a == null ? "noches de hotel/hab (prov.)" : "noches/hab (prov.)", src: [fsrc("hotelNights", true)],
          tip: `El INE no publica pernoctaciones de este municipio: la nota reparte las de la provincia de ${prov} por población.` };
      }
      return null;
    }
    function yieldsHTML(c) {
      const y = c.yields || {}, how = (D().meta && D().meta.howYields) || {}, src = [];
      const cells = U.YIELDS.map((k) => {
        const r = yieldReal(k.key, c);
        if (r) r.src.forEach((s) => src.push([null, s]));
        const tip = `${k.label}: ${y[k.key] != null ? y[k.key] + " de 12" : "sin dato"}. ${how[k.key] || ""}${r && r.tip ? " " + r.tip : ""}`;
        return `<div class="yield-cell" data-y="${k.key}" title="${U.esc(tip)}"><span class="yi">${k.icon}</span><b>${y[k.key] != null ? U.fmt(y[k.key]) : "—"}</b><small>${k.label}</small>` +
          (r ? `<span class="y-real"><b>${U.esc(r.b)}</b>${U.esc(r.s)}</span>` : "") + `</div>`;
      }).join("");
      return `<h3>Rendimientos de su casilla (de 0 a 12) <button type="button" class="cv-help" data-cv-help="rendimientos" aria-label="Cómo se calculan los rendimientos" title="Cómo se calculan (almanaque)">?</button></h3>` +
        `<div class="yield-grid">${cells}</div><div class="note">La nota compara la casilla de la ciudad con todas las de España (percentiles). Debajo, la cifra que más pesa en ella: del municipio, salvo donde pone «casilla» o «(prov.)»; el PIB de la provincia se reparte entre sus casillas por población.</div>` +
        srcFoot(src);
    }

    // ---- R2-ciudad-5: districts explained (the tag's reason first; provincial data says so), in whole cards
    const OSM = () => fsrc("castles");
    const UNESCO = "Wikidata (P757) / UNESCO";
    const DSRC = {
      campus: () => fsrc("universities"), puerto: OSM, aeropuerto: OSM, cuartel: OSM, catedral: OSM, museos: () => fsrc("museums"),
      playa: () => fsrc("beaches"), molinos: () => fsrc("windTurbines"), guirilandia: () => fsrc("touristNightsPc"), tapeo: () => fsrc("barsPer10k"),
      financiero: () => fsrc("biz"), tech: () => fsrc("biz"), industria: (d) => (d.level === "prov" ? fsrc("gva", true) : fsrc("bizSh_ind")),
      estadio: () => "LaLiga 2025-26 (lista curada)", historico: (d) => (/^Patrimonio Mundial/.test(d.reason || "") ? UNESCO : fsrc("bic")), paraje: () => UNESCO,
      huerta: () => [fsrc("empTot", true), "CORINE Land Cover 2018"],
    };
    function districtsHTML(c) {
      const t = tagPick(c), ds = c.districts || [];
      let why;
      if (t.d) {
        const d = t.d, lq = typeof d.lq === "number" && isFinite(d.lq) ? `, ×${x1(d.lq)} la media de España` : "";
        why = `<b>${U.esc(TAG_NAME.get(d.key))}</b> por ${d.key === "ladrillo" ? "la construcción" : "su " + U.esc(d.label)}: ${U.esc(stripSrc(d.reason))}${lq}.`;
      } else if (t.prov) why = `Sin etiqueta: su ${U.esc(t.prov.label)} sale de un dato de la provincia, y eso no basta para bautizar la ciudad.`;
      else why = ds.length ? "Sin etiqueta: ninguno de sus distritos da carácter a la ciudad." : "Ningún distrito pasa el corte. Así se eligen:";
      const cards = ds.map((d) => {
        const lq = typeof d.lq === "number" && isFinite(d.lq), prov = d.level === "prov";
        return `<div class="district" title="${U.esc((d.reason || "") + (prov ? " (dato de la provincia)" : ""))}"><span class="di">${U.esc(d.icon || "🏛️")}</span>` +
          `<b>${U.esc(d.label)}${lq ? ` <span class="d-lq">×${x1(d.lq)}</span>` : ""}</b><small>${U.esc(stripSrc(d.reason))}</small>` +
          (prov ? `<span class="d-prov">dato de la provincia</span>` : "") + `</div>`;
      }).join("");
      const nTour = (D().cities || []).filter((x) => mv(x, "touristNightsPc") != null).length;
      const rules = [
        "🎓 Campus: 3 sedes universitarias o más en OSM.", "⚓ Puerto: un puerto en OSM en el término (no cuentan los deportivos ni los astilleros).",
        "✈️ Aeropuerto: uno con código IATA en el término o a menos de 25 km (se lo queda la ciudad más poblada).",
        "🏭 Zona Industrial: empresas industriales ×1,5 la cuota de España (DIRCE); sin desglose municipal, VAB industrial de la provincia ×1,5.",
        "🏦 Distrito Financiero y 💻 Barrio Tech: empresas financieras o de información y comunicaciones ×1,3.",
        `🧳 Zona Turística: pernoctaciones por habitante en el 40 % más alto de las ${U.fmt(nTour)} ciudades con dato del INE.`,
        "🍤 Zona de Tapeo: bares por 10.000 habitantes en el 20 % más alto de las ciudades, y 20 bares como mínimo.",
        "🪖 Cuartel: basta una instalación militar en OSM.", "🏟️ Estadio: el de un club de LaLiga 2025-26.",
        "🏛️ Centro Histórico: un bien cultural Patrimonio Mundial o 10 Bienes de Interés Cultural. 🏞️ Paraje Natural: un bien natural o mixto Patrimonio Mundial.",
        "⛪ Catedral: una catedral en OSM. 🖼️ Barrio de Museos: 10 museos o más. 🏖️ Paseo Marítimo: 3 playas con nombre o más. 🌬️ Parque Eólico: 10 aerogeneradores o más.",
        "🥬 Huerta: casilla de cultivo, olivar y viñedo, dehesa o pradera (CORINE) y empleo agrario de la provincia ×1,5 la media: dato de la provincia.",
        "Ocho distritos como mucho, en este orden.",
        "La etiqueta: el distrito con el cociente más alto desde ×1,5; si no lo hay, el primero de Zona Turística, Puerto, Tapeo, Ladrillo (empresas de construcción ×1,5), Industrial, Tech, Campus, Eólico y Huerta. Nunca por un dato de la provincia; cuartel, financiero, centro histórico, catedral y playa no dan etiqueta.",
      ];
      const src = [];
      ds.forEach((d) => { const f = DSRC[d.key]; if (f) [].concat(f(d)).forEach((s) => src.push([null, s])); });
      if (t.d && t.d.key === "ladrillo") src.push([null, fsrc("biz")]);
      return `<h3>Distritos</h3><p class="cv-why">${why}</p>` + (cards ? `<div class="district-grid">${cards}</div>` : "") +
        `<details class="cv-how"><summary>Cómo se eligen los distritos</summary><ul>${rules.map((r) => `<li>${U.esc(r)}</li>`).join("")}</ul></details>` + srcFoot(src);
    }

    // ---- R2-ciudad-4: «Se parece a…»: the five cities closest in inhabitants, four columns with mini bars
    function similarHTML(c) {
      const near = (D().cities || []).filter((x) => x.id !== c.id && x.pop > 0).sort((a, b) => Math.abs(a.pop - c.pop) - Math.abs(b.pop - c.pop)).slice(0, 5);
      if (!near.length) return "";
      const rows = [c].concat(near).sort((a, b) => b.pop - a.pop);
      const COLS = [["Habitantes", (x) => x.pop, ""], ["Renta", (x) => x.stats && x.stats.income, "€"], ["Crecimiento", (x) => mv(x, "popChange"), "%"], ["Bares/10.000", barsPer10k, ""]];
      const max = COLS.map(([, g]) => Math.max(1e-9, ...rows.map((x) => Math.abs(g(x) || 0))));
      const cell = (x, [, g, unit], k) => {
        const v = g(x);
        if (v == null) return `<span class="cv-sim-c"><i>${k >= 2 && waiting() ? "…" : "—"}</i></span>`;
        return `<span class="cv-sim-c"><i>${U.esc(k === 2 ? signed(v, unit) : U.fmt(v, unit))}</i><span class="cv-bar${v < 0 ? " neg" : ""}" style="width:${((Math.abs(v) / max[k]) * 100).toFixed(1)}%"></span></span>`;
      };
      const row = (x) => {
        const inner = `<span class="cv-sim-n">${U.esc(x.name)}<small>${U.esc(x.provName || provNames[x.prov] || "")}</small></span>` + COLS.map((col, k) => cell(x, col, k)).join("");
        return x === c ? `<div class="cv-sim-row is-self" aria-current="true">${inner}</div>` : `<button type="button" class="cv-sim-row" data-cv-city="${U.esc(x.id)}" title="Abrir ${U.esc(x.name)}">${inner}</button>`;
      };
      return `<h3>Se parece a…</h3><div class="cv-sim"><div class="cv-sim-row cv-sim-head" aria-hidden="true"><span>Ciudad</span>${COLS.map(([l]) => `<span>${l}</span>`).join("")}</div>${rows.map(row).join("")}</div>` +
        srcFoot([[null, fsrc("pop")], [null, fsrc("incomePerson")], [null, fsrc("popChange")], [null, fsrc("barsPer10k")]], "Las cinco ciudades con el número de habitantes más parecido.");
    }

    // ---- cámara de la ficha (R1-fichas-3, también para province.js): la vista de antes de abrir la primera ficha y la
    // que dejó su movimiento automático; al cerrar, si nadie ha movido el mapa desde entonces, se devuelve.
    let cam = null; // { view, userMoved, left: vista que dejó la ficha (null mientras vuela), grabbed, t }
    const snap = () => ({ s: M.view.s, ox: M.view.ox, oy: M.view.oy });
    const sameView = (a, b) => Math.abs(a.s / b.s - 1) < 1e-3 && Math.abs(a.ox - b.ox) < 1 && Math.abs(a.oy - b.oy) < 1;
    // the user took the map in mid-flight: a real move as app.js's watchUserMoves counts it (a drag past the click slop,
    // 4 px mouse / 8 px finger, a pinch, the wheel, a double click, the keys), not the pointerdown of a plain click.
    // Any real move also means the view is no longer the one the sheet flew to (the fly button's label)
    const grab = () => { if (cam && !cam.left) cam.grabbed = true; unflown(); };
    const downs = new Map(), cv = $("map");
    cv.addEventListener("pointerdown", (e) => { downs.set(e.pointerId, { x: e.clientX, y: e.clientY, slop: e.pointerType === "mouse" ? 4 : 8 }); }, { passive: true });
    cv.addEventListener("pointermove", (e) => { const d = downs.get(e.pointerId); if (d && (downs.size > 1 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > d.slop)) grab(); }, { passive: true });
    ["pointerup", "pointercancel"].forEach((ev) => cv.addEventListener(ev, (e) => { downs.delete(e.pointerId); }, { passive: true }));
    ["wheel", "dblclick"].forEach((ev) => cv.addEventListener(ev, grab, { passive: true }));
    if (M.on) M.on("moved", grab);
    const fichaCam = {
      /** before showing a sheet (key "c" or "p"): remember the view if no sheet is open. false = leave the camera
       * alone: a link that carries this sheet and its own view (v=) */
      open(key, id) {
        const h = location.hash, hidden = $("cityView").hidden;
        if (new RegExp("[#&]" + key + "=" + id + "(&|$)").test(h) && /[#&]v=/.test(h)) { if (hidden) cam = null; return false; }
        if (hidden) cam = { view: snap(), userMoved: A.userMoved, left: snap(), grabbed: false };
        return true;
      },
      /** automatic camera move for the sheet: fn() moves it and returns false if it did not. It does not count as
       * the user moving the map. On a phone whose sheet leaves almost no map above it, nothing moves. */
      fly(fn) {
        const fr = M._fitRect, el = $("cityView");
        if (U.isMobile() && fr && window.innerWidth <= window.innerHeight && el.getBoundingClientRect().top - fr.y < 150) return false;
        const um = A.userMoved, moved = fn() !== false;
        A.userMoved = um;
        if (moved && cam) {
          const c = cam;
          c.left = null; c.grabbed = false;
          clearTimeout(c.t); c.t = setTimeout(() => { if (cam === c) c.left = snap(); }, 1000);
        }
        return moved;
      },
      /** the user asked the sheet for a camera move: closing will not undo it */
      forget() { cam = null; },
      /** the open sheet moved the camera by itself (A.userMoved stays false): a layout refit would throw that away */
      held() { return !!cam && !$("cityView").hidden && !sameView(M.view, cam.view); },
    };
    // for map.js's own resize refit, which cannot see A (peticiones.md, 1). Also a view that came with a link (v=), a search
    // flight or the zoom buttons: nothing touched the canvas, and resizing the window must not throw that view away either
    M.holdFit = () => fichaCam.held() || !!A.userMoved;
    function returnView(c) {
      if (c.grabbed || (c.left && !sameView(M.view, c.left))) return; // moved since: leave the map where the user put it
      if (c.left && sameView(M.view, c.view)) return; // the sheet did not move it either
      Promise.resolve().then(() => {
        if (!$("cityView").hidden) return;
        // on a phone, a sheet (inspector, lenses, advisor) or the explorer taking the sheet's place is a switch: keep the
        // view, now as the user's (the link carries v= and the panels' refits leave it alone)
        if (U.isMobile() && (["inspector", "lensPanel", "advisorPanel"].some((id) => $(id).classList.contains("open")) || !$("explorer").hidden)) { if (!sameView(M.view, c.view)) A.userMoved = true; return; }
        if (!c.userMoved) { A.userMoved = false; A.updateFitRect(); M.fit(true); }
        else { const s = c.view.s; M.flyTo(-c.view.ox / s, c.view.oy / s, s * M.data().R, { x: 0, y: 0 }); }
      });
    }
    /** pan (same zoom) only if hex i is outside the free area; returns whether the camera moved */
    function panIntoView(i) {
      const p = M.screenOf(i), fr = M._fitRect;
      const inX = p.x >= fr.x + 8 && p.x <= fr.x + fr.w - 8, inY = p.y >= fr.y + 8 && p.y <= fr.y + fr.h - 8;
      if (inX && inY) return false;
      M.flyTo(A.cols.x[i], A.cols.y[i], null, { x: inX ? p.x : fr.x + fr.w / 2, y: inY ? p.y : fr.y + fr.h / 2 });
      return true;
    }
    const muniList = (c) => { const l = M.data().muniHexes.get(c.id); return l && l.length ? l : c.hex != null && c.hex >= 0 ? [c.hex] : []; };
    function flyToCity(c, list, px) { if (list.length > 3) A.flyToList(list, px); else A.flyToHex(c.hex, px); }
    // R1-fichas-1: on a phone the tap that opens the sheet also clicks whatever button the sheet put under the finger
    let openedAt = 0, flown = false;
    const ghost = (e) => e.isTrusted && performance.now() - openedAt < 350;
    // the ficha is a bottom sheet with levels (phone portrait), not a side column (desktop, phone landscape: style.css)
    const bottomSheet = () => U.isMobile() && !window.matchMedia("(max-height: 500px) and (min-aspect-ratio: 1/1)").matches;
    const flyLabel = (b) => { b.textContent = flown && !bottomSheet() ? "⌂ Ver toda España" : "🗺️ Volar en el mapa"; };
    const flyBtnNow = () => $("cityView").querySelector("[data-cv-fly]");
    window.addEventListener("resize", () => { const b = flyBtnNow(); if (b) { flyLabel(b); fitMini(); } }); // a turned phone
    /** the view stopped being the one the sheet flew to (⌂, «0», Inicio or a move of the user's): the button flies again */
    function unflown() { if (!flown) return; flown = false; const b = flyBtnNow(); if (b) flyLabel(b); }
    $("zoomFit").addEventListener("click", unflown);
    window.addEventListener("keydown", (e) => {
      const k = e.key, t = e.target;
      if ((k !== "0" && k !== "Home") || e.metaKey || e.ctrlKey || e.altKey || !$("modal").hidden) return;
      if (t && (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || t.isContentEditable)) return;
      if (k === "Home" && t && t.closest && t.closest("#explorer, #cityView, .panel")) return; // map.js leaves Inicio to those lists
      unflown();
    });

    // ---- R2-ciudad-2: anchors, compact bar while scrolling, «?» and «Fuentes y método» to the Almanaque
    const BAR_H = 44; // the compact bar (desktop) or the sheet's handle (phones): the anchor strip sticks under it
    const almanac = (sec) => { if (A.openAlmanac) A.openAlmanac(sec); else if (A.openModal) A.openModal(); };
    let scrollRaf = 0, goKey = null; // goKey: the anchor just clicked, lit until the user scrolls by hand
    /** the compact bar: the name wins room (the inhabitants go first, then the tag, then the name shrinks) */
    function fitMini() {
      const mi = $("cityView").querySelector(".cv-mini-in"), nm = mi && mi.querySelector(".cv-mini-name");
      if (!nm) return;
      mi.classList.remove("no-pop", "no-tag", "sm-name");
      // in fractional pixels: scrollWidth rounds, and names over by 0.2-1.9 px got an ellipsis (Vitoria-Gasteiz)
      const r = document.createRange(); r.selectNodeContents(nm);
      ["no-pop", "no-tag", "sm-name"].forEach((k) => { if (r.getBoundingClientRect().width > nm.getBoundingClientRect().width + 0.05) mi.classList.add(k); });
    }
    function onSheetScroll() {
      scrollRaf = 0;
      const el = $("cityView"), box = el.querySelector(".cvc");
      const hero = box && box.querySelector(".cv-hero"), tabs = box && box.querySelector(".cv-tabs");
      if (!hero || !tabs) { el.classList.remove("cv-compact"); return; }
      const st = el.scrollTop, was = el.classList.contains("cv-compact");
      el.classList.toggle("cv-compact", hero.offsetTop + hero.offsetHeight - st <= BAR_H + 1);
      if (!was && el.classList.contains("cv-compact")) fitMini(); // the web fonts are in by now
      const lim = st + BAR_H + tabs.offsetHeight + 12;
      // the section under the strip (Rendimientos and «Se parece a…» have no anchor: none lit); at the very end, the first
      // section whose title is in view under the strip, since the last ones cannot reach it (1440×900: Curiosidades);
      // a clicked anchor stays lit until the user scrolls by hand
      const secs = [...box.querySelectorAll("[data-cv-sec]")], end = st + el.clientHeight >= el.scrollHeight - 2;
      let cur = null;
      secs.forEach((s) => { if (s.offsetTop <= lim) cur = s.dataset.cvSec; });
      const below = end && secs.find((s) => s.offsetTop >= lim - 12);
      if (below) cur = below.dataset.cvSec;
      if (goKey) cur = goKey;
      tabs.querySelectorAll("[data-cv-go]").forEach((b) => { if (b.dataset.cvGo === cur) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
    }
    $("cityView").addEventListener("scroll", () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(onSheetScroll); }, { passive: true });
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((ev) => $("cityView").addEventListener(ev, () => { goKey = null; }, { passive: true }));
    $("cityView").addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("[data-cv-help], [data-cv-go], [data-cv-wonder], [data-cv-city], [data-cv-prov]");
      if (!t || !$("cityView").contains(t) || ghost(e)) return;
      const el = $("cityView"), ds = t.dataset;
      if (ds.cvHelp) { almanac(ds.cvHelp); return; }
      if (ds.cvCity) { A.openCity(ds.cvCity); return; }
      if (ds.cvProv) { if (A.openProvince) A.openProvince(ds.cvProv); return; }
      if (ds.cvGo) {
        const s = el.querySelector(`[data-cv-sec="${ds.cvGo}"]`), tabs = el.querySelector(".cv-tabs");
        if (!s || !tabs) return;
        if (bottomSheet() && A.sheetLevel && A.sheetLevel("cityView") !== "full") A.sheetLevel("cityView", "full");
        const smooth = !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        goKey = ds.cvGo;
        el.scrollTo({ top: Math.max(0, s.offsetTop - BAR_H - tabs.offsetHeight), behavior: smooth ? "smooth" : "auto" });
        if (!scrollRaf) scrollRaf = requestAnimationFrame(onSheetScroll); // lit now, even if the sheet does not move
        return;
      }
      if (ds.cvWonder) {
        // R2-ciudad-4: the wonder's hex, lit, in the free area (phone portrait: the sheet goes down to its tab first)
        const w = wonderById.get(ds.cvWonder);
        if (!w || w.hex == null || w.hex < 0) return;
        fichaCam.forget();
        if (bottomSheet() && A.sheetLevel) A.sheetLevel("cityView", "peek");
        M.setHighlight([w.hex], true, { veil: true });
        el.querySelectorAll("[data-cv-wonder]").forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
        // close enough for the lit hex to show between the town labels of a dense area (Madrid: 24 px left it under them)
        A.flyToHex(w.hex, Math.max(M.hexPx(), 48));
        A.userMoved = true;
        flown = true;
        const b = flyBtnNow(); if (b) flyLabel(b);
      }
    });

    /** again = true: the same sheet drawn anew where it is (explorer_munis.json has landed), no camera move, same scroll */
    function openCity(id, again) {
      const c = cityById.get(id);
      if (!c) return;
      again = again === true && S.cityId === id && !$("cityView").hidden;
      const auto = again ? false : fichaCam.open("c", id), keepTop = again ? $("cityView").scrollTop : 0;
      S.cityId = id;
      S.provId = null;
      const el = $("cityView");
      const caps = { estado: "👑 Capital del Estado", ccaa: "★ Capital autonómica", prov: "◆ Capital de provincia" };
      const t = tagPick(c), provName = c.provName || provNames[c.prov] || "";
      const tagHTML = t.d ? `<div class="cv-tag" title="${U.esc("Por " + t.d.label + ": " + (t.d.reason || ""))}">${TAG.get(t.d.key)}</div>` : "";
      const cit = (c.citizens || []).slice(0, 12);
      const maxShare = Math.max(0.0001, ...cit.map((x) => Math.max(x.share || 0, x.natShare || 0)));
      const citizens = cit.map((x) => {
        const lq = x.lq != null ? x.lq : x.natShare ? x.share / x.natShare : null;
        const cls = lq == null ? "mid" : lq >= 1.25 ? "hi" : lq <= 0.8 ? "lo" : "mid";
        const lqTip = lq == null ? "" : `Cociente de localización: su cuota de empresas en ${x.label.toLowerCase()} es ${lq.toFixed(2).replace(".", ",")} veces la de España (${pct(x.share)} frente a ${pct(x.natShare)})`;
        return `<div class="cit-row" title="${U.esc(x.label)}: ${pct(x.share)} (España ${pct(x.natShare)})"><span class="cl">${U.esc(x.label)}</span>` +
          `<span class="cit-bars"><span class="b" style="width:${((x.share / maxShare) * 100).toFixed(1)}%"></span><span class="n" style="left:${((x.natShare / maxShare) * 100).toFixed(1)}%"></span></span>` +
          `<span class="cit-val"><span class="cit-share">${pct(x.share)}</span> <span class="lq ${cls}" title="${U.esc(lqTip)}">${lq == null ? "—" : "×" + x1(lq)}</span></span></div>`;
      }).join("");
      const ws = (c.wonders || []).map((wid) => wonderById.get(wid)).filter(Boolean);
      const wonders = ws.map((w) =>
        `<button type="button" class="badge" data-cv-wonder="${U.esc(w.id)}" aria-pressed="false" title="${U.esc("Volar a " + w.name + " en el mapa")}"><span class="bi">${U.WONDER_ICONS[w.kind] || "★"}</span><span><b>${U.esc(w.name)}</b><small>${U.esc(w.stat || "")}${w.rule ? " · " + U.esc(w.rule) : ""}</small></span><span class="cv-go" aria-hidden="true">🗺️</span></button>`).join("");
      const fun = (c.fun || []).map((f) => `<li>${U.esc(f)}</li>`).join("");
      const sec = (key, html) => `<div class="cv-sec" data-cv-sec="${key}">${html}</div>`;
      const anchors = [["vecinos", "Vecinos"], ["distritos", "Distritos"], ["gremios", citizens ? "Gremios" : ""], ["maravillas", wonders ? "Maravillas" : ""], ["curiosidades", fun ? "Curiosidades" : ""]].filter((a) => a[1]);
      // the × sits outside the hero (sticky on its own) so it stays reachable when the hero scrolls away on phones
      el.innerHTML = `<button class="btn-x cv-x" type="button" data-cv-close aria-label="Cerrar">×</button><div class="cvc" data-city="${U.esc(c.id)}">` +
        `<div class="cv-mini" aria-hidden="true"><div class="cv-mini-in">${t.d ? `<span class="cv-mini-tag">${TAG.get(t.d.key)}</span>` : ""}<b class="cv-mini-name">${U.esc(c.name)}</b><span class="cv-mini-pop">${U.fmt(c.pop)} hab</span></div></div>` +
        `<div class="cv-hero">` + tagHTML +
        `<div class="cv-name">${U.esc(c.name)}</div>` + (c.epithet ? `<div class="cv-epithet">«${numSpans(c.epithet)}»</div>` : "") +
        `<div class="cv-meta">${provName ? `<button type="button" class="btn btn-small btn-gold cv-prov" data-cv-prov="${U.esc(c.prov)}" title="Abrir la ficha de la provincia">📜 Taifa de ${U.esc(provName)}</button>` : ""}` +
        (c.ccaaName ? `<span>${U.esc(c.ccaaName)}</span>` : "") + (c.capital && caps[c.capital] ? `<span>${caps[c.capital]}</span>` : "") + `</div>` +
        headsHTML(c) + sealsHTML(c) + mentionsHTML(c) +
        srcFoot([["habitantes", fsrc("pop")], ["renta", fsrc("incomePerson")], ["paro de la provincia", fsrc("unemp", true)]], "Sellos: puesto entre las ciudades del mapa.") +
        `<div class="cv-actions"><button class="btn btn-gold" type="button" data-cv-fly>🗺️ Volar en el mapa</button></div></div>` +
        `<nav class="cv-tabs" aria-label="Secciones de la ficha">${anchors.map(([k, l]) => `<button type="button" data-cv-go="${k}">${l}</button>`).join("")}</nav>` +
        sec("vecinos", `<h3>Vecinos</h3>` + vecinosHTML(c)) +
        sec("rendimientos", yieldsHTML(c)) +
        sec("distritos", districtsHTML(c)) +
        (citizens ? sec("gremios", `<h3>Gremios (empresas)</h3><div class="cit-key"><span><i></i>${U.esc(c.name)}</span><span><i class="nk"></i>media de España</span><span>×N = su cuota frente a la de España</span></div>${citizens}` +
          (c.citizensNote ? `<div class="note">${U.esc(c.citizensNote)}</div>` : "") + srcFoot([[null, /^Sin desglose/.test(c.citizensNote || "") ? fsrc("gva", true) : fsrc("biz")]])) : "") +
        (wonders ? sec("maravillas", `<h3>Maravillas</h3><div class="badge-row">${wonders}</div>` + srcFoot(ws.map((w) => [null, w.source]))) : "") +
        (fun ? sec("curiosidades", `<h3>Curiosidades</h3><ul class="fun-list">${fun}</ul><div class="cv-src">Fuente y año: los que cita cada frase.</div>`) : "") +
        sec("parecidas", similarHTML(c)) +
        `<div class="cv-foot"><button type="button" class="cv-more" data-cv-help="fuentes">Fuentes y método →</button></div></div>`;
      el.hidden = false;
      el.scrollTop = keepTop;
      el.classList.remove("cv-compact");
      goKey = null;
      fitMini();
      if (again) { if (!scrollRaf) scrollRaf = requestAnimationFrame(onSheetScroll); } // the compact bar, if it was scrolled
      else openedAt = performance.now();
      document.body.classList.add("city-open");
      if (U.isMobile() && !again) A.closeSheets();
      el.querySelector("[data-cv-close]").addEventListener("click", (e) => { if (!ghost(e)) closeCity(); });
      const flyBtn = el.querySelector("[data-cv-fly]");
      flyBtn.addEventListener("click", (e) => {
        if (ghost(e)) return;
        fichaCam.forget();
        if (bottomSheet()) { if (A.sheetLevel) A.sheetLevel("cityView", "peek"); else closeCity(true); }
        else if (flown) { flown = false; flyLabel(flyBtn); A.updateFitRect(); M.fit(true); return; } // «Ver toda España»
        const list = muniList(c);
        M.setHighlight(list, true, { veil: true });
        el.querySelectorAll("[data-cv-wonder]").forEach((b) => b.setAttribute("aria-pressed", "false")); // no wonder lit now
        flyToCity(c, list, 24);
        A.userMoved = true;
        flown = true;
        flyLabel(flyBtn);
      });
      A.updateFitRect();
      if (again) { flyLabel(flyBtn); return; }
      // the municipality lit under a veil; far away (radius < 14 px), fly to its hexes in the free area; close, pan only
      // if it went under the sheet
      const list = muniList(c);
      M.setHighlight(list, true, { veil: true });
      flown = false;
      if (auto && list.length) fichaCam.fly(() => {
        if (M.hexPx() >= 14) return panIntoView(c.hex);
        flyToCity(c, list, 22);
        flown = true;
      });
      flyLabel(flyBtn);
    }
    /** close the sheet (city or province) and leave the map clean: no highlight, no pinned hex, and the view from before
     * the sheet if nobody moved the map since. keep = true: only hide it (the sheet's own «fly» buttons on a phone) */
    // R3-navegacion-5: explorer_munis.json comes after the first paint. When it lands («taifas:munis», app.js) the rankings and
    // the averages read from it are worked out again, and an open city sheet is drawn anew with them. If it never comes
    // («taifas:munis-missing»), the same: what waited («…») gives way to the fallbacks (the bars counted in OSM) or «sin dato»
    const munisSettled = () => {
      idx.m = null;
      tables.clear();
      Object.keys(esM).forEach((f) => delete esM[f]);
      if (S.cityId && !$("cityView").hidden) openCity(S.cityId, true);
    };
    document.addEventListener("taifas:munis", munisSettled);
    document.addEventListener("taifas:munis-missing", munisSettled);
    function closeCity(keep) {
      const el = $("cityView"), was = !el.hidden, c = cam;
      cam = null;
      el.hidden = true; S.cityId = null; S.provId = null; document.body.classList.remove("city-open"); A.refitAfterSheet();
      if (!was || keep === true) return;
      M.clearHighlight();
      if (S.pinned >= 0 && A.unpin) A.unpin(true);
      if (c) returnView(c);
    }

    return { openCity, closeCity, fichaCam };
  };
})(window.T);
