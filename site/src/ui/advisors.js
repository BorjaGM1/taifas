/* TAIFAS — UI: advisors (the dock of advisor buttons and the advisor panel; items fly the map to what they mention).
 * Under the phrases, «Las cuentas»: three figures for Spain and province rankings, all from explorer_provs. Panel and map
 * point at each other (hover a row: its province lights up; hover the map: its row is marked and the catalejo gets the
 * advisor's figure, A.tipExtra), an advisor paints its own lens, and «ver en el mapa» leaves a parchment label on arrival.
 * The Cuñado proves his correlations in the Explorer (T.explorer.show). Phones: a strip of avatars once one is chosen,
 * and «ver en el mapa» drops the sheet to a tab with the phrase and «‹ anterior · siguiente ›». */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- «Las cuentas»
  // How the provinces of explorer_provs add up to Spain: ["sum"] adds them; ["ratio", a, b, k] divides two sums (times k);
  // ["mean", w] weights each province by column w; ["since", "pop"] compares the whole population with 2001's (popChange
  // gives each province's). u: unit after a figure; say: the words after it in the catalejo; k: shown times k (a fraction
  // as %); dp: decimals, always that many (a column of figures lines up); sign: «+» on rises; log: its bars on a log scale.
  const F = {
    gdpPc: { agg: ["mean", "pop"], u: "€", say: "€ de PIB por habitante" },
    unemp: { agg: ["mean", "pop"], u: "%", dp: 1, say: "% de paro (EPA)" },
    incomePerson: { agg: ["mean", "pop"], u: "€", say: "€ de renta neta por persona" },
    tminJan: { agg: ["mean", "area"], u: "°C", dp: 1, say: "°C de mínima media en enero" },
    tmaxJul: { agg: ["mean", "area"], u: "°C", dp: 1, say: "°C de máxima media en julio" },
    hotDays: { agg: ["mean", "area"], u: "días", dp: 0, say: "días al año por encima de 35 °C" },
    precipYear: { agg: ["mean", "area"], u: "mm", say: "mm de lluvia al año" },
    sunHours: { agg: ["mean", "area"], u: "h", say: "horas de sol al año" },
    hotelNights: { agg: ["sum"], u: "noches", say: "noches de hotel al año" },
    hotelForeignSh: { agg: ["mean", "hotelNights"], u: "%", k: 100, dp: 1, say: "% de las noches de hotel, de no residentes" },
    guiri: { agg: ["mean", "pop"], u: "", dp: 1, say: "noches de no residentes por habitante" },
    beaches: { agg: ["sum"], u: "playas", say: "playas con nombre (OSM)" },
    churches: { agg: ["sum"], u: "templos", say: "templos (OSM)" },
    churchesPer10k: { agg: ["ratio", "churches", "pop", 1e4], u: "", dp: 1, say: "templos por 10.000 hab." },
    barChurch: { agg: ["ratio", "bars", "churches", 1], u: "", dp: 2, say: "bares por templo" },
    bars: { agg: ["sum"], u: "", say: "bares (OSM)" },
    barsPer10k: { agg: ["ratio", "bars", "pop", 1e4], u: "", dp: 1, say: "bares por 10.000 hab." },
    universities: { agg: ["sum"], u: "sedes", say: "sedes universitarias (OSM)" },
    tertiary: { agg: ["mean", "pop"], u: "%", dp: 1, say: "% con estudios superiores (dato de su comunidad)" },
    rd_pct_gdp: { agg: ["mean", "gdp"], u: "%", dp: 2, say: "% del PIB en I+D (dato de su comunidad)" },
    castles: { agg: ["sum"], u: "castillos", say: "castillos (OSM)" },
    castlesPer1000km2: { agg: ["ratio", "castles", "area", 1000], u: "", dp: 1, say: "castillos por 1.000 km²" },
    area: { agg: ["sum"], u: "km²", say: "km²" },
    popChange: { agg: ["since", "pop"], u: "%", dp: 1, sign: true, say: "% de población desde 2001" },
    // from Soria's 8,8 to Melilla's 7.034: on a straight scale eight of ten bars are empty (its lens is logarithmic too)
    dens: { agg: ["ratio", "pop", "area", 1], u: "hab/km²", dp: 1, log: true, say: "habitantes por km²" },
    age65: { agg: ["mean", "pop"], u: "%", dp: 1, say: "% de vecinos con 65 años o más" },
    // only the Cuñado's catalejo line uses these
    lifeExp: { agg: ["mean", "pop"], u: "años", dp: 1, say: "años de esperanza de vida" },
    mercadonaKm: { agg: ["mean", "area"], u: "km", dp: 1, say: "km de media al Mercadona" },
    elev: { agg: ["mean", "area"], u: "m", say: "m de altitud media" },
  };
  const AGG_WORDS = { pop: "habitantes", area: "superficie", gdp: "PIB", hotelNights: "noches de hotel" };
  // per advisor: three stamps [field, label]; two or three rankings {k, dir (-1: the highest first, 1: the lowest first),
  // t: title in the advisor's voice, vs: the other axis when the 52 open in the Explorer, by: "ccaa" ranks the communities
  // (a figure given per community), minArea: leaves out provinces under that many km²}; the lenses it paints with (the
  // first one on opening from Terreno); the disclaimers of meta.disclaimers it quotes in «La letra pequeña»
  const BOOK = {
    economia: {
      stamps: [["gdpPc", "PIB por habitante"], ["unemp", "Paro (EPA, media)"], ["incomePerson", "Renta neta por persona"]],
      lists: [
        { k: "gdpPc", dir: -1, t: "Quién pone el oro: PIB por habitante", vs: "unemp" },
        { k: "unemp", dir: -1, t: "Donde más aprieta el paro", vs: "gdpPc" },
        { k: "incomePerson", dir: -1, t: "Lo que entra en casa: renta neta por persona", vs: "gdpPc" },
      ],
      lenses: ["pib", "paro", "renta", "desigualdad"],
      fine: [/^Todas las cifras/, /provinciales y autonómicos/],
    },
    abuela: {
      stamps: [["tminJan", "Mínima de enero"], ["tmaxJul", "Máxima de julio"], ["sunHours", "Horas de sol al año"]],
      lists: [
        { k: "tminJan", dir: 1, t: "Ponte la rebeca: mínima media de enero", vs: "elev" },
        { k: "hotDays", dir: -1, t: "Ni se te ocurra salir a las cuatro: días por encima de 35 °C", vs: "tmaxJul" },
        { k: "precipYear", dir: -1, t: "Paraguas en el bolso: lluvia al año", vs: "sunHours" },
      ],
      lenses: ["abrigate", "chicharra", "heladas", "lluvia", "sol"],
      fine: [/^Todas las cifras/, /^Clima/],
    },
    guiris: {
      stamps: [["hotelNights", "Noches de hotel"], ["guiri", "Noches guiri por habitante"], ["beaches", "Playas con nombre"]],
      lists: [
        { k: "guiri", dir: -1, t: "Guirilandia: noches de no residentes por vecino", vs: "hotelForeignSh" },
        { k: "hotelForeignSh", dir: -1, t: "Donde el hotel habla idiomas: noches de no residentes", vs: "hotelNights" },
      ],
      lenses: ["guirimetro"],
      fine: [/^Todas las cifras/, /OpenStreetMap/],
    },
    parroco: {
      stamps: [["churches", "Iglesias y ermitas"], ["churchesPer10k", "Templos por 10.000 hab."], ["barChurch", "Bares por templo"]],
      lists: [
        { k: "churchesPer10k", dir: -1, t: "Las más devotas: templos por 10.000 almas", vs: "age65" },
        { k: "barChurch", dir: 1, t: "Donde el campanario gana al bar: bares por templo", vs: "churchesPer10k" },
      ],
      lenses: ["fe"],
      fine: [/OpenStreetMap/, /^Todas las cifras/],
    },
    camarero: {
      stamps: [["bars", "Bares mapeados"], ["barsPer10k", "Bares por 10.000 hab."], ["barChurch", "Bares por templo"]],
      lists: [
        { k: "barsPer10k", dir: -1, t: "¿Qué le pongo? Bares por 10.000 habitantes", vs: "age65" },
        { k: "barChurch", dir: -1, t: "Donde la barra gana al altar: bares por templo", vs: "barsPer10k" },
      ],
      lenses: ["bares", "barIglesia"],
      fine: [/OpenStreetMap/, /^Todas las cifras/],
    },
    ciencia: {
      stamps: [["universities", "Sedes universitarias"], ["tertiary", "Estudios superiores (25-64 años)"], ["rd_pct_gdp", "Gasto en I+D (% del PIB)"]],
      lists: [
        { k: "universities", dir: -1, t: "Más campus que tertulias: sedes universitarias", vs: "pop" },
        { k: "tertiary", dir: -1, t: "Títulos en la pared: estudios superiores, 25-64 años", vs: "incomePerson", by: "ccaa" },
        { k: "rd_pct_gdp", dir: -1, t: "Laboratorios con presupuesto: I+D sobre el PIB", vs: "gdpPc", by: "ccaa" },
      ],
      lenses: ["estudios"],
      fine: [/provinciales y autonómicos/, /OpenStreetMap/],
    },
    castillos: {
      stamps: [["castles", "Castillos, torres y fortalezas"], ["castlesPer1000km2", "Castillos por 1.000 km²"], ["area", "Territorio que defender"]],
      lists: [
        { k: "castles", dir: -1, t: "Plazas fuertes: castillos mapeados", vs: "area" },
        { k: "castlesPer1000km2", dir: -1, t: "Muralla por kilómetro: castillos por 1.000 km²", vs: "bic", minArea: 1000 },
      ],
      lenses: ["castillos", "mili"],
      fine: [/OpenStreetMap/, /^Todas las cifras/],
    },
    vaciada: {
      stamps: [["popChange", "Población desde 2001"], ["dens", "Habitantes por km²"], ["age65", "Con 65 años o más"]],
      lists: [
        { k: "popChange", dir: 1, t: "Las que más se vacían: población desde 2001", vs: "age65" },
        { k: "dens", dir: 1, t: "Sitio de sobra: habitantes por km²", vs: "age65" },
        { k: "age65", dir: -1, t: "Las más veteranas: vecinos con 65 años o más", vs: "popChange" },
      ],
      lenses: ["vaciada", "dens", "edad65", "boom"],
      fine: [/^Todas las cifras/, /se reparten entre hexágonos/],
    },
  };
  // the Cuñado's ρ counts 50 provinces (advisors.json n = 50): Ceuta and Melilla stay out of his proof too
  const AUTONOMOUS_CITIES = ["51", "52"];
  const CAVEAT = /\s*(Correlación no es causalidad[^.]*\.)\s*$/;
  // the rankings by community: the short name, so that two rows never read «Ciudad Autónoma …»
  const CCAA_SHORT = { "03": "Asturias", "09": "Cataluña", "10": "C. Valenciana", "13": "Madrid", "14": "Murcia", "15": "Navarra", "16": "País Vasco", "18": "Ceuta", "19": "Melilla" };
  // the strip of avatars on a phone (one line of 64 px): who each one is in a word
  const STRIP_NAME = { economia: "Economía", cunado: "Cuñado", abuela: "Abuela", guiris: "Guiris", parroco: "Párroco", camarero: "Camarero", ciencia: "Ciencia", castillos: "Castillos", vaciada: "Vaciada" };
  const nf = [0, 1, 2].map((d) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const num = (v) => typeof v === "number" && isFinite(v);
  const bottomSheets = () => U.isMobile() && !window.matchMedia("(max-height: 500px) and (min-aspect-ratio: 1/1)").matches;

  (T.ui = T.ui || {}).advisors = function (A) {
    const { S, DATA, cityById } = A;
    const exP = DATA.exP && DATA.exP.cols && DATA.exP.fields ? DATA.exP : null;
    const provRow = new Map();
    if (exP) exP.cols.code.forEach((c, i) => provRow.set(String(c), i));
    let dests = []; // what the panel can show on the map: {text, list, hex, name, fig, kind, group}
    let ranks = []; // the rankings on screen: {L, rows (all of them, ordered), lo, span}
    let lit = null; // hexes of the last destination followed: they come back when the pointer leaves a row
    let hovJ = -1, hotProv; // the row under the pointer; the province under the pointer on the map
    let auto = null; // {from, to}: the lens an advisor painted over and the one it painted; a lens chosen elsewhere ends it
    let still = null; // {x, y}: where the mouse rested when an avatar was clicked, until it moves

    // ---------------------------------------------------------------- numbers
    /** a figure: mode "stamp" abbreviates (32,7 mil) and leaves the unit to the caller; "row" keeps only a symbol unit
     * (€, %, °C…); "bare" drops it (the words of F[k].say follow) */
    const SYMBOL = /^(€|%|°C|mm|h|km²)$/;
    function fmtv(k, v, mode) {
      if (!num(v)) return "—";
      const f = F[k] || {}, x = v * (f.k || 1), a = Math.abs(x);
      let s;
      if (mode === "stamp" && a >= 1e6) s = nf[1].format(x / 1e6) + " M";
      else if (mode === "stamp" && a >= 1e4) s = nf[1].format(x / 1e3) + " mil";
      // fixed decimals keep a column in line (Melilla «7.033,6» under Madrid «886,7»); es-ES leaves 4 digits ungrouped
      else if (f.dp != null) s = nf[f.dp].format(x).replace(/^(-?\d)(\d{3})(?=,|$)/, "$1.$2");
      else s = U.fmt(x);
      s = U.minus(s).replace(/^\u2212(0(?:,0+)?)$/, "$1");
      if (f.sign && x > 0) s = "+" + s;
      const u = mode === "bare" || mode === "stamp" || !f.u || (mode === "row" && !SYMBOL.test(f.u)) ? "" : f.u;
      return u ? s + " " + u : s;
    }
    /** Spain as the sum of its provinces (F[k].agg) */
    function nat(k) {
      const f = F[k], c = exP && exP.cols;
      if (!f || !c || !c[k]) return null;
      const a = f.agg;
      let s = 0, w = 0;
      for (let i = 0; i < c.code.length; i++) {
        const v = c[k][i];
        if (a[0] === "sum") { if (num(v)) { s += v; w = 1; } }
        else if (a[0] === "ratio") { const x = c[a[1]] && c[a[1]][i], y = c[a[2]] && c[a[2]][i]; if (num(x) && num(y)) { s += x; w += y; } }
        else if (a[0] === "mean") { const q = c[a[1]] && c[a[1]][i]; if (num(v) && num(q)) { s += v * q; w += q; } }
        else if (a[0] === "since") { const p = c[a[1]] && c[a[1]][i]; if (num(v) && num(p) && v > -100) { s += p; w += p / (1 + v / 100); } }
      }
      if (!w) return null;
      return a[0] === "sum" ? s : a[0] === "ratio" ? (s / w) * a[3] : a[0] === "mean" ? s / w : (s / w - 1) * 100;
    }
    /** how nat(k) was made, in words (the stamp's title and «La letra pequeña») */
    function aggWords(k) {
      const a = F[k].agg, n = exP.cols.code.length, lab = (c) => ((exP.fields[c] || {}).label || c).toLowerCase();
      if (a[0] === "sum") return `suma de las ${n} provincias`;
      if (a[0] === "ratio") return `${lab(a[1])} entre ${lab(a[2])}, sumando las ${n} provincias`;
      if (a[0] === "mean") return `media de las ${n} provincias ponderada por ${AGG_WORDS[a[1]] || lab(a[1])}`;
      return `población de las ${n} provincias frente a la de 2001`;
    }
    const fieldOf = (k) => (exP && exP.fields[k]) || {};

    /** a ranking: rows {code, name, v, list, hex, ccaa}, ordered; by «ccaa» one row per community */
    function rankRows(L) {
      const c = exP.cols, rows = [];
      if (!c[L.k]) return rows;
      if (L.by === "ccaa") {
        const seen = new Map();
        for (let i = 0; i < c.code.length; i++) {
          const v = c[L.k][i], cc = String(c.ccaa[i]);
          if (!num(v)) continue;
          const r = seen.get(cc);
          // the community's largest province anchors its label on the map
          if (!r) seen.set(cc, { ccaa: cc, name: CCAA_SHORT[cc] || A.ccaaNames[cc] || cc, v, i });
          else if ((c.pop[i] || 0) > (c.pop[r.i] || 0)) r.i = i;
        }
        seen.forEach((r) => rows.push({ ccaa: r.ccaa, name: r.name, v: r.v, hex: c.hex[r.i], list: ccaaHexList(r.ccaa) }));
      } else {
        for (let i = 0; i < c.code.length; i++) {
          const v = c[L.k][i];
          if (!num(v) || (L.minArea && !(c.area[i] >= L.minArea))) continue;
          const code = String(c.code[i]);
          rows.push({ code, name: A.provNames[code] || c.name[i], v, hex: c.hex[i], list: A.provHexList(code) });
        }
      }
      rows.sort((a, b) => L.dir * (a.v - b.v));
      return rows;
    }
    let ccaaHexes = null;
    function ccaaHexList(cc) {
      if (!ccaaHexes) {
        ccaaHexes = new Map();
        const col = A.cols.ccaa;
        for (let i = 0; i < col.length; i++) { const k = String(col[i]); if (!ccaaHexes.has(k)) ccaaHexes.set(k, []); ccaaHexes.get(k).push(i); }
      }
      return ccaaHexes.get(String(cc)) || [];
    }

    // ---------------------------------------------------------------- what a phrase points at
    const norm = (s) => U.norm(s);
    // a figure in a phrase: a number with Spanish separators and the unit after it («32.612 €», «−2,2 °C», «85 días»)
    const FIG = /[-\u2212]?\d{1,3}(?:\.\d{3})*(?:,\d+)?(?:\s?(?:%|°C|M€|€|mm|km²|M\b))?(?:\s(?:días|bares|templos|castillos|instalaciones|habitantes|vecinos|playas|sedes|pernoctaciones|noches|visitantes))?/g;
    /** the number nearest to where the phrase names its place (a bare year is never the figure); a rate keeps its «por …»
     * from the rest of the clause («52,6 bares en OSM por cada 10.000 habitantes» -> «52,6 bares por 10.000 habitantes») */
    function figureIn(text, name) {
      const at = name ? norm(text).indexOf(norm(name)) : -1;
      let best = null, bd = Infinity;
      for (const m of String(text).matchAll(FIG)) {
        const s = m[0].trim();
        if (/^(1[89]|20)\d\d$/.test(s)) continue;
        const d = at < 0 ? m.index : Math.min(Math.abs(m.index - at), Math.abs(m.index - (at + name.length)));
        if (d < bd) { bd = d; best = m; }
      }
      if (!best) return null;
      // the clause ends at a comma, colon, full stop… or a bracket («10.000» is not an end)
      const rest = String(text).slice(best.index + best[0].length).split(/[.,;:](?=\s|$)|[()]/)[0];
      const per = / por (?:cada )?(.+)$/.exec(rest);
      return best[0].trim() + (per ? " por " + per[1].trim() : "");
    }
    /** a wonder the phrase names, on its own hex or next to it: the label says the wonder, not the town around it */
    function wonderIn(text) {
      const t = norm(text);
      return (DATA.wonders || []).find((w) => w.name && w.hex != null && w.hex >= 0 && t.indexOf(norm(w.name)) >= 0) || null;
    }
    let muniNames = null; // province -> [{name, n: normalised}] of explorer_munis, to name a hex by the town the phrase says
    function nameOnHex(i, text) {
      const cols = A.cols, own = cols.muniName ? cols.muniName[i] : null, t = " " + norm(text) + " ";
      const exM = DATA.exM && DATA.exM.cols;
      if (exM && exM.name && exM.prov) {
        if (!muniNames) {
          muniNames = new Map();
          exM.name.forEach((n, j) => { const p = String(exM.prov[j]); if (!muniNames.has(p)) muniNames.set(p, []); muniNames.get(p).push({ name: n, n: norm(n) }); });
        }
        let best = null, at = Infinity;
        (muniNames.get(String(cols.prov[i])) || []).forEach((m) => {
          if (m.n.length < 3) return;
          const re = new RegExp("[^a-z0-9ñ]" + m.n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[^a-z0-9ñ]");
          const r = re.exec(t);
          if (r && (r.index < at || (r.index === at && m.n.length > best.n.length))) { best = m; at = r.index; }
        });
        if (best) return best.name;
      }
      return own;
    }
    function itemDest(it, k, text) {
      const d = M.data(), cols = A.cols;
      let r = null;
      if (it.prov && A.provHexList(it.prov).length) {
        const list = A.provHexList(it.prov);
        r = { kind: "prov", list, hex: it.hex != null && String(cols.prov[it.hex]) === String(it.prov) ? it.hex : list[0], name: A.provNames[it.prov] || it.prov, prov: it.prov };
      } else if (it.city && cityById.has(it.city)) {
        const c = cityById.get(it.city);
        r = { kind: "city", list: d.muniHexes.get(c.id) || [c.hex], hex: c.hex, name: c.name, code: c.id, prov: c.prov };
      } else if (it.hex != null && it.hex >= 0) {
        const w = wonderIn(text), h = w ? w.hex : it.hex, code = cols.muni ? cols.muni[h] : null;
        r = { kind: "hex", list: (code != null && d.muniHexes.get(code)) || [h], hex: h, name: w ? w.short || w.name : nameOnHex(h, text), prov: cols.prov[h] };
      }
      if (!r || !r.list.length) return null;
      r.text = text; r.fig = figureIn(text, r.name); r.group = "items"; r.i = k;
      return r;
    }

    // ---------------------------------------------------------------- setup
    let openK = null; // the advisor the panel shows (S.advisor is cleared as it closes)
    function setupAdvisors() {
      renderAdvisorBar();
      const pick = (e) => {
        const b = e.target.closest(".adv-btn");
        if (!b) return;
        const k = b.dataset.k;
        if (S.advisor === k && !U.isMobile()) { A.closeSheet("advisorPanel"); return; }
        // the panel may open right under the resting mouse (the dock moves aside): no row lights up until it moves
        still = e.detail > 0 ? { x: e.clientX, y: e.clientY } : null;
        S.advisor = openK = k;
        renderAdvisorBar();
        renderAdvisor();
        A.openSheet("advisorPanel");
        // repainting the map with its lens takes 12-30 ms: a frame after the panel, which shows at once
        const a = DATA.advisors.find((x) => x.key === k);
        requestAnimationFrame(() => requestAnimationFrame(() => { if (S.advisor === k && $("advisorPanel").classList.contains("open")) paintFor(a); }));
        // phones: the sheet opens at half height, a third of the map in sight
        if (bottomSheets() && A.sheetLevel) A.sheetLevel("advisorPanel", "half");
      };
      $("advisorBar").addEventListener("click", pick);
      // a narrow dock (city view open) scrolls sideways: fade the edge that has more advisors behind it
      const bar = $("advisorBar");
      // the dock is one Tab stop (the advisor on show, else the first); ← → walk it
      if (U.rove) U.rove(bar, ".adv-btn", { current: () => bar.querySelector(".adv-btn.on") });
      const cue = () => {
        const o = bar.scrollWidth - bar.clientWidth;
        bar.classList.toggle("ov-l", o > 2 && bar.scrollLeft > 2);
        bar.classList.toggle("ov-r", o > 2 && bar.scrollLeft < o - 2);
      };
      bar.addEventListener("scroll", cue, { passive: true });
      bar.addEventListener("wheel", (e) => {
        if (bar.scrollWidth > bar.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { bar.scrollLeft += e.deltaY; e.preventDefault(); }
      }, { passive: false });
      if (window.ResizeObserver) new ResizeObserver(cue).observe(bar);
      $("advPicker").addEventListener("click", pick);
      setupHint();
      const body = $("advBody");
      body.addEventListener("click", (e) => {
        const t = e.target;
        const corr = t.closest(".adv-corr");
        if (corr) { prove(corr.dataset); return; }
        const ex = t.closest(".adv-ex");
        if (ex) { if (T.explorer.show) T.explorer.show({ ds: "provs", x: ex.dataset.x, y: ex.dataset.y }); return; }
        const ln = t.closest(".adv-lens");
        if (ln) { paintWith(ln.dataset.lens); return; }
        const li = t.closest("[data-d]");
        if (li) follow(+li.dataset.d);
      });
      body.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const li = e.target.closest("[data-d]");
        if (li && li === e.target) { e.preventDefault(); follow(+li.dataset.d); }
      });
      // a row or a phrase under the mouse lights up its place, without moving the map (not one that slid under a mouse at rest)
      const moved = (e) => { if (still && Math.abs(e.clientX - still.x) < 2 && Math.abs(e.clientY - still.y) < 2) return false; still = null; return true; };
      body.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse" && moved(e)) hover(e.target.closest("[data-d]")); });
      body.addEventListener("pointermove", (e) => { if (still && e.pointerType === "mouse" && moved(e)) hover(e.target.closest("[data-d]")); }, { passive: true });
      body.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hover(null); });
      body.addEventListener("focusin", (e) => { const li = e.target.closest("[data-d]"); if (li && li === e.target) hover(li); });
      body.addEventListener("focusout", () => hover(null));
      // the map under the mouse marks the rows of its province
      M.on("hover", (i) => markProv(i));
      // the keyboard inside the panel when it closes (×, Esc) goes back to the avatar that opened it, not to the page's start
      const ap0 = $("advisorPanel");
      let focusIn = false;
      ap0.addEventListener("focusin", () => { focusIn = true; });
      ap0.addEventListener("focusout", (e) => { if (e.relatedTarget) focusIn = ap0.contains(e.relatedTarget); });
      document.addEventListener("pointerdown", (e) => { if (!ap0.contains(e.target)) focusIn = false; }, true);
      // the panel closed (×, Esc, the same avatar, a link): the lens it painted goes, and so do its label and tab
      new MutationObserver(() => {
        const ap = $("advisorPanel");
        if (!ap.classList.contains("open")) {
          hideCartela();
          clearTimeout(hovT);
          if (hovJ >= 0) setHov(-1); // a row's light goes with the panel; the place it flew to stays lit
          if (S.advisor == null) { unpaint(); lit = null; }
          const ae = document.activeElement, back = focusIn && openK && $("advisorBar").querySelector(`.adv-btn[data-k="${CSS.escape(openK)}"]`);
          if (back && back.getClientRects().length && (!ae || ae === document.body || ap.contains(ae))) back.focus({ preventScroll: true });
          focusIn = false;
        } else if (S.advisor) openK = S.advisor;
        if (ap.dataset.level !== "peek") hideTab();
      }).observe($("advisorPanel"), { attributes: true, attributeFilter: ["class", "data-level"] });
      M.on("view", onView);
    }

    function advisorHTML(a, picker) {
      const role = U.esc(a.role || "");
      // phones, once one is chosen: a strip with a word for each (the full name stays for screen readers)
      const short = picker && S.advisor ? a.shortName || STRIP_NAME[a.key] : null;
      return `<button type="button" class="adv-btn${S.advisor === a.key ? " on" : ""}" data-k="${U.esc(a.key)}"` +
        (picker && !short ? "" : ` aria-label="${U.esc(a.name)}${role ? ": " + role : ""}"`) +
        `><span class="av">${U.esc(a.avatar || "🙂")}</span><span class="an">${U.esc(short || a.shortName || a.name)}</span>` +
        (picker && role ? `<span class="ar">${role}</span>` : "") + `</button>`;
    }
    function renderAdvisorBar() {
      // the keyboard stays on the avatar it chose (the dock is drawn again)
      const fo = document.activeElement, had = fo && $("advisorBar").contains(fo) && fo.dataset.k;
      $("advisorBar").innerHTML = DATA.advisors.map((a) => advisorHTML(a, false)).join("");
      const back = had && $("advisorBar").querySelector(`.adv-btn[data-k="${CSS.escape(had)}"]`);
      if (back) back.focus({ preventScroll: true });
      const pk = $("advPicker");
      pk.innerHTML = DATA.advisors.map((a) => advisorHTML(a, true)).join("");
      // phones: once an advisor is chosen the grid folds into a strip of one row, the chosen one in sight
      pk.classList.toggle("adv-strip", !!S.advisor);
      const on = S.advisor && pk.querySelector(".adv-btn.on");
      if (on) requestAnimationFrame(() => { if (pk.scrollWidth > pk.clientWidth) pk.scrollLeft = on.offsetLeft - (pk.clientWidth - on.offsetWidth) / 2; });
      if (!DATA.advisors.length) $("advisorBar").hidden = true;
    }

    function renderAdvisor() {
      const a = DATA.advisors.find((x) => x.key === S.advisor);
      dests = []; ranks = []; hovJ = -1; hotProv = undefined;
      hideTab();
      // the last advisor's label goes with it, and leaving a row no longer brings back the place it lit
      hideCartela(); lit = null;
      $("advisorPanel").classList.toggle("adv-chosen", !!a);
      // phones: the role under the title, above the strip (the CSS shows it there and hides the one in the body)
      const head = $("advisorPanel").querySelector(".panel-head");
      let hr = $("advHeadRole");
      if (!hr && head) { hr = document.createElement("div"); hr.id = "advHeadRole"; hr.className = "adv-hrole"; head.appendChild(hr); }
      if (hr) { hr.textContent = (a && a.role) || ""; hr.hidden = !(a && a.role); }
      if (!a) {
        $("advTitle").textContent = "Consejo de asesores";
        $("advBody").innerHTML = `<p class="muted">Elige a un asesor. Todos tienen opinión; algunos incluso datos.</p>`;
        return;
      }
      $("advTitle").textContent = `${a.avatar || ""} ${a.name}`;
      const items = a.items || [];
      // the Cuñado says his «correlación no es causalidad» once, on top, not after every phrase
      const caveats = items.map((it) => (it.x && it.y ? (CAVEAT.exec(it.text || "") || [])[1] : null));
      const caveat = caveats.find(Boolean);
      const lis = items.map((it, k) => {
        const text = caveats[k] ? String(it.text).replace(CAVEAT, "") : String(it.text || "");
        const d = itemDest(it, k, text);
        // a correlation: the phrase and its button open the Explorer on those two axes
        const corr = it.x && it.y && T.explorer.show && exP && exP.cols[it.x] && exP.cols[it.y];
        const proof = corr ? `<button type="button" class="btn btn-small adv-proof">Demuéstramelo</button>` : "";
        if (!d) return corr ? `<li class="adv-corr" data-i="${k}" data-x="${U.esc(it.x)}" data-y="${U.esc(it.y)}" data-n="${U.esc(it.n || "")}">${U.esc(text)}${proof}</li>` : `<li data-i="${k}">${U.esc(text)}</li>`;
        const j = dests.push(d) - 1;
        return `<li class="link" data-i="${k}" data-d="${j}" data-prov="${U.esc(d.prov || "")}" tabindex="0" role="button">${U.esc(text)} <span class="go">ver en el mapa →</span>${proof}</li>`;
      }).join("");
      $("advBody").innerHTML = `<div class="adv-role">${U.esc(a.role || "")}</div>` + lensRowHTML(a) +
        `<div class="adv-quote">«${U.esc(a.quote || "")}»</div>` +
        (caveat ? `<p class="adv-caveat">${U.esc(caveat)}</p>` : "") +
        `<ul class="adv-items">${lis}</ul>` + accountsHTML(a);
      $("advisorPanel").scrollTop = 0;
      $("advBody").scrollTop = 0;
      // more lenses than fit in the row: it slides with the wheel too, and fades at the edge that has more
      const row = $("advBody").querySelector(".adv-lenses");
      if (row) {
        const cue = () => { const o = row.scrollWidth - row.clientWidth; row.classList.toggle("ov-r", o > 2 && row.scrollLeft < o - 2); };
        row.addEventListener("scroll", cue, { passive: true });
        row.addEventListener("wheel", (e) => {
          if (row.scrollWidth > row.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { row.scrollLeft += e.deltaY; e.preventDefault(); }
        }, { passive: false });
        requestAnimationFrame(cue);
      }
    }

    // ---------------------------------------------------------------- the accounts
    function accountsHTML(a) {
      const b = BOOK[a.key];
      if (!b || !exP) return "";
      const fields = exP.fields, n = exP.cols.code.length;
      const stamps = b.stamps.filter(([k]) => F[k] && exP.cols[k]).map(([k, label]) => {
        const v = nat(k), src = fieldOf(k).source || "";
        // the figure never breaks; its unit, smaller, may go under it in a narrow column
        const fig = U.esc(fmtv(k, v, "stamp")).replace(/ /g, "\u00a0"), u = F[k].u;
        return v == null ? "" : `<div class="adv-stamp" title="${U.esc(label)}: ${U.esc(aggWords(k))}"><b>${fig}${u ? ` <i>${U.esc(u)}</i>` : ""}</b><span>${U.esc(label)}</span>${src ? `<small>${U.esc(src)}</small>` : ""}</div>`;
      }).join("");
      const lists = b.lists.filter((L) => F[L.k] && exP.cols[L.k]).map((L, g) => {
        const rows = rankRows(L);
        if (rows.length < 10) return "";
        const vs = L.vs && exP.cols[L.vs] ? L.vs : "pop";
        let lo = 0, hi = 0, mn = Infinity;
        rows.forEach((r) => { lo = Math.min(lo, r.v); hi = Math.max(hi, r.v); if (r.v > 0) mn = Math.min(mn, r.v); });
        // log: bars from the power of ten under the smallest figure (density: 1 hab/km²) up to the largest
        const log = F[L.k].log && mn < hi ? Math.floor(Math.log10(mn)) : null;
        const span = (log != null ? Math.log10(hi) - log : hi - lo) || 1, N = rows.length, G = ranks.push({ L, rows, lo, span, log }) - 1;
        const rowHTML = (r, rank) => {
          const said = `${fmtv(L.k, r.v, "bare")} ${F[L.k].say}`;
          const j = dests.push({ kind: r.ccaa ? "ccaa" : "prov", list: r.list, hex: r.hex, name: r.name, fig: said, prov: r.code, group: "list" + g,
            text: `${rank}.ª de ${N}: ${r.name}, ${said}` }) - 1;
          return `<li class="adv-row${r.v < 0 ? " neg" : ""}" data-d="${j}"${r.code ? ` data-prov="${U.esc(r.code)}"` : ` data-ccaa="${U.esc(r.ccaa)}"`} tabindex="0" role="button">` +
            rowCells(ranks[G], r, rank) + `</li>`;
        };
        rows.forEach((r, q) => { r.shown = q < 5 || q >= N - 5; });
        const top = rows.slice(0, 5).map((r, q) => rowHTML(r, q + 1)).join("");
        const tail = rows.slice(N - 5).map((r, q) => rowHTML(r, N - 4 + q)).join("");
        const note = [L.by === "ccaa" ? "dato por comunidad" : "", L.minArea ? `provincias de más de ${U.fmt(L.minArea)} km²` : "", log != null ? "escala logarítmica" : ""].filter(Boolean).join(" · ");
        return `<section class="adv-list"><h4 class="adv-lt">${U.esc(L.t)}${note ? ` <small>· ${U.esc(note)}</small>` : ""}</h4>` +
          `<div class="adv-rank"><div><div class="adv-rh">Las cinco primeras</div><ol>${top}</ol></div><div><div class="adv-rh">Las cinco últimas</div><ol>${tail}</ol></div></div>` +
          // the foot: where the province under the mouse stands, when it is not among these ten; and the way to all of them
          `<div class="adv-foot"><ol class="adv-extra" data-g="${G}"></ol><button type="button" class="adv-ex" data-x="${U.esc(vs)}" data-y="${U.esc(L.k)}">Ver las ${n} en el Explorador →</button></div></section>`;
      }).join("");
      // the small print: two or three of meta.disclaimers, how Spain was added up, and the sources with their year
      const disc = (DATA.meta && DATA.meta.disclaimers) || [];
      const fine = (b.fine || []).map((re) => disc.find((s) => re.test(s))).filter(Boolean).slice(0, 3);
      const used = Array.from(new Set(b.stamps.map((s) => s[0]).concat(b.lists.map((L) => L.k)))).filter((k) => fields[k]);
      const how = b.stamps.filter(([k]) => F[k] && exP.cols[k]).map(([k, label]) => `${label}: ${aggWords(k)}`).join("; ");
      const srcs = used.map((k) => `${fields[k].label}: ${fields[k].source || "—"}`).join(" · ");
      // the rankings are of provinces (the phrases above often speak of a town of the same name)
      return `<div class="adv-acc"><h3 class="adv-h">Las cuentas <small>España y sus ${n} provincias</small></h3>` +
        (stamps ? `<div class="adv-stamps">${stamps}</div>` : "") + lists +
        `<details class="adv-fine"><summary>La letra pequeña</summary><ul>` +
        fine.map((s) => `<li>${U.esc(s)}</li>`).join("") +
        (how ? `<li>Cómo sale cada cifra de España: ${U.esc(how)}.</li>` : "") +
        `</ul>${srcs ? `<p class="adv-src">Fuentes: ${U.esc(srcs)}.</p>` : ""}</details></div>`;
    }

    /** a ranking row's cells: place, name, figure and a gold bar from zero (to the left for negative values; R.log: from
     * the power of ten R.log, on a log scale) */
    function rowCells(R, r, rank) {
      const a0 = R.log != null ? 0 : ((Math.min(0, r.v) - R.lo) / R.span) * 100;
      const b0 = R.log != null ? (r.v > 0 ? Math.max(0, Math.log10(r.v) - R.log) / R.span : 0) * 100 : ((Math.max(0, r.v) - R.lo) / R.span) * 100;
      return `<span class="rk">${rank}</span><span class="nm">${U.esc(r.name)}</span><span class="vl">${U.esc(fmtv(R.L.k, r.v, "row"))}</span>` +
        `<i class="bar" style="--a:${a0.toFixed(1)}%;--b:${Math.max(b0, a0 + 0.8).toFixed(1)}%"></i>`;
    }

    // ---------------------------------------------------------------- the advisor's lenses
    const lensOk = (k) => S.lenses.some((l) => l.key === k);
    const lensesOf = (a) => { const b = a && BOOK[a.key]; return b ? b.lenses.filter(lensOk) : []; };
    function lensRowHTML(a) {
      const ls = lensesOf(a);
      if (!ls.length) return "";
      return `<div class="adv-lenses"><span class="adv-lens-l">Pintar el mapa con</span>` + ls.map((k) => {
        const l = S.lenses.find((x) => x.key === k);
        return `<button type="button" class="adv-lens${S.lens && S.lens.key === k ? " on" : ""}" data-lens="${U.esc(k)}" aria-pressed="${S.lens && S.lens.key === k}">${l.icon ? U.esc(l.icon) + " " : ""}${U.esc(l.label)}</button>`;
      }).join("") + `</div>`;
    }
    let shownLens = null;
    function syncLensChips() {
      shownLens = S.lens;
      $("advBody").querySelectorAll(".adv-lens").forEach((b) => {
        const on = !!S.lens && b.dataset.lens === S.lens.key;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", String(on));
      });
    }
    /** a click on an avatar: from Terreno (or over the lens the last advisor painted) the map takes this one's first lens.
     * The user did not choose it: the remembered «last lens» (A.setLens stores it) stays what it was */
    function paintFor(a) {
      const ls = lensesOf(a), ours = !!auto && !!S.lens && S.lens.key === auto.to;
      if (!ours) auto = null;
      if (ls.length && (ours || !S.lens || S.lens.group === "base")) {
        if (!auto) auto = { from: S.lens ? S.lens.key : null };
        auto.to = ls[0];
        if (!S.lens || S.lens.key !== ls[0]) { const keep = U.lsGet("lens", null); A.setLens(ls[0]); U.lsSet("lens", keep); }
      } else if (ours) { const f = auto.from; auto = null; if (lensOk(f)) A.setLens(f); }
      syncLensChips();
    }
    /** «Pintar el mapa con…»: the advisor paints; closing it gives back the lens that was there */
    function paintWith(k) {
      if (!lensOk(k)) return;
      if (!auto || !S.lens || S.lens.key !== auto.to) auto = { from: S.lens ? S.lens.key : null };
      auto.to = k;
      A.setLens(k);
      syncLensChips();
    }
    function unpaint() {
      const a = auto;
      auto = null;
      if (a && S.lens && S.lens.key === a.to && lensOk(a.from)) A.setLens(a.from);
    }

    // ---------------------------------------------------------------- panel <-> map
    let hovT = 0;
    function hover(el) {
      const j = el ? +el.dataset.d : -1;
      clearTimeout(hovT);
      if (j === hovJ) return;
      if (j < 0) { hovT = setTimeout(() => setHov(-1), 120); return; } // between two rows: no flicker of the veil
      setHov(j);
    }
    function setHov(j) {
      const was = dests[hovJ];
      hovJ = j;
      if (j < 0 && was && was.list === lit) return; // off the row just followed: its place is lit already
      const d = dests[j];
      if (d) M.setHighlight(d.list, false, { veil: true });
      else if (lit) M.setHighlight(lit, false, { veil: true });
      else M.clearHighlight();
    }
    function markProv(i) {
      if (!$("advisorPanel").classList.contains("open") || U.isMobile()) { hotProv = undefined; return; }
      const p = i >= 0 ? String(A.cols.prov[i]) : null;
      if (p === hotProv) return;
      hotProv = p;
      const body = $("advBody");
      body.querySelectorAll(".adv-hot").forEach((e) => e.classList.remove("adv-hot"));
      const cc = p == null ? null : String(A.cols.ccaa[i]);
      // a province outside the ten on show gets its own row in the ranking's foot
      body.querySelectorAll(".adv-extra").forEach((ol) => {
        const R = ranks[+ol.dataset.g];
        const q = R && p != null ? R.rows.findIndex((r) => (r.ccaa ? r.ccaa === cc : r.code === p)) : -1;
        const r = q >= 0 ? R.rows[q] : null;
        ol.innerHTML = r && !r.shown ? `<li class="adv-row adv-hot${r.v < 0 ? " neg" : ""}">${rowCells(R, r, q + 1)}</li>` : "";
      });
      if (p == null) return;
      body.querySelectorAll(`[data-prov="${CSS.escape(p)}"], [data-ccaa="${CSS.escape(cc)}"]`).forEach((e) => e.classList.add("adv-hot"));
    }
    /** the catalejo's line for hex i while an advisor is open: its province and the advisor's figure */
    A.tipExtra = function (i) {
      if (i == null || i < 0 || !exP || !$("advisorPanel").classList.contains("open")) return null;
      const a = DATA.advisors.find((x) => x.key === S.advisor);
      const p = String(A.cols.prov[i]), r = provRow.get(p);
      if (!a || r == null) return null;
      const name = A.provNames[p] || exP.cols.name[r];
      const say = (k) => { const v = exP.cols[k] && exP.cols[k][r]; return num(v) && F[k] ? `${fmtv(k, v, "bare")} ${F[k].say}` : null; };
      const b = BOOK[a.key];
      if (b) {
        // a lens by province already says that figure (PIB, guiris): the catalejo gives the next ranking's instead
        const l = S.lens, L = b.lists.find((x) => !(l && l.field === x.k && l.level === "prov"));
        const s = L && say(L.k);
        return s ? `${name}: ${s}` : null;
      }
      const it = (a.items || []).find((x) => x.x && x.y);
      if (!it) return null;
      const s = [say(it.x), say(it.y)].filter(Boolean);
      return s.length ? `${name}: ${s.join(" · ")}` : null;
    };

    function markCur(j) {
      $("advBody").querySelectorAll(".adv-cur").forEach((e) => e.classList.remove("adv-cur"));
      const el = $("advBody").querySelector(`[data-d="${j}"]`);
      if (el) el.classList.add("adv-cur");
    }
    /** «ver en el mapa»: light the place under a veil and fly there; phones drop the sheet to a tab with the phrase */
    function follow(j) {
      const d = dests[j];
      if (!d) return;
      hideCartela();
      markCur(j);
      if (bottomSheets()) showTab(j);
      lit = d.list;
      hovJ = j; // the pointer is on it: leaving restores this same place
      M.setHighlight(d.list, true, { veil: true });
      if (!U.isMobile() && (d.kind === "city" || d.kind === "hex")) A.pin(d.hex, d.kind === "city" ? { code: d.code, name: d.name } : undefined);
      if (d.kind === "prov" || d.kind === "ccaa") A.flyToList(d.list, 20); else A.flyToHex(d.hex, 20);
      armCartela(d);
    }

    // ---------------------------------------------------------------- the parchment label on arrival
    let cart = null; // {d, k: view key, t: timer, shown}
    const viewKey = () => { const v = M.view; return v.s.toPrecision(7) + "," + Math.round(v.ox) + "," + Math.round(v.oy); };
    function cartEl() {
      let el = $("advCartela");
      if (!el) { el = document.createElement("div"); el.id = "advCartela"; el.className = "adv-cartela"; el.hidden = true; el.setAttribute("aria-hidden", "true"); $("app").appendChild(el); }
      return el;
    }
    function armCartela(d) {
      if (!d.name) return;
      // flights take 900 ms (map.js); a short one (the same place again, a sheet that drops to its tab) moves under half a
      // pixel for its first 300 ms, which the view key reads as landed: wait for the landing, later moves push it back
      cart = { d, k: viewKey(), shown: false, t: setTimeout(showCartela, 950) };
    }
    function onView() {
      if (S.lens !== shownLens) syncLensChips();
      if (!cart) return;
      const k = viewKey();
      if (k === cart.k) return; // a pulse or a lens redraw: the map has not moved
      cart.k = k;
      if (cart.shown) { hideCartela(); return; }
      clearTimeout(cart.t);
      cart.t = setTimeout(showCartela, 200); // still flying: wait for it to land
    }
    function showCartela() {
      if (!cart) return;
      const d = cart.d, p = M.screenOf(d.hex), r = $("map").getBoundingClientRect();
      const x = r.left + p.x, y = r.top + p.y;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) { cart = null; return; }
      const el = cartEl();
      el.innerHTML = `<b>${U.esc(d.name)}</b>${d.fig ? ` · <span>${U.esc(d.fig)}</span>` : ""}`;
      // the advisor as a side column (desktop, a phone on its side) ends the room on the right: the label wraps short of it
      const pr = $("advisorPanel").getBoundingClientRect(), R = pr.width && pr.left > x ? pr.left - 8 : window.innerWidth - 8;
      el.style.maxWidth = Math.min(320, R - 8) + "px";
      el.hidden = false;
      const w = el.offsetWidth, h = el.offsetHeight;
      const left = Math.max(8, Math.min(R - w, x - w / 2));
      const below = y - h - 14 < $("topbar").getBoundingClientRect().bottom + 6; // no room above the hex (the top bar): hang it below
      el.classList.toggle("below", below);
      el.style.left = Math.round(left) + "px";
      el.style.top = Math.round(below ? y + 14 : y - h - 14) + "px";
      el.style.setProperty("--tip-x", Math.round(Math.max(10, Math.min(w - 10, x - left))) + "px");
      cart.shown = true;
      cart.k = viewKey();
    }
    function hideCartela() {
      if (cart) clearTimeout(cart.t);
      cart = null;
      const el = $("advCartela");
      if (el) el.hidden = true;
    }

    // ---------------------------------------------------------------- phones: the tab
    let tabJ = -1;
    const stepOf = (j, s) => { for (let q = j + s; q >= 0 && q < dests.length; q += s) if (dests[q].group === dests[j].group) return q; return -1; };
    function showTab(j) {
      const head = $("advisorPanel").querySelector(".panel-head");
      if (!head) return;
      let tab = $("advTab");
      if (!tab) {
        tab = document.createElement("div");
        tab.id = "advTab";
        tab.className = "adv-tab";
        head.appendChild(tab);
        tab.addEventListener("click", (e) => {
          const s = e.target.closest("[data-step]");
          if (s) { const q = stepOf(tabJ, +s.dataset.step); if (q >= 0) follow(q); return; }
          A.sheetLevel("advisorPanel", "half"); // a tap on the phrase brings the sheet back up
        });
      }
      tabJ = j;
      const p = stepOf(j, -1), n = stepOf(j, 1);
      tab.innerHTML = `<div class="adv-tab-t">${U.esc(dests[j].text)}</div>` +
        `<div class="adv-tab-nav"><button type="button" class="btn" data-step="-1"${p < 0 ? " disabled" : ""}>‹ anterior</button>` +
        `<button type="button" class="btn" data-step="1"${n < 0 ? " disabled" : ""}>siguiente ›</button></div>`;
      tab.hidden = false;
      A.sheetLevel("advisorPanel", "peek");
    }
    function hideTab() {
      const tab = $("advTab");
      if (!tab || tab.hidden) return;
      tab.hidden = true;
      // back up from the tab: the phrase that was followed comes into sight
      const cur = $("advBody").querySelector(".adv-cur");
      if (cur && $("advisorPanel").classList.contains("open")) requestAnimationFrame(() => cur.scrollIntoView({ block: "center" }));
    }

    // ---------------------------------------------------------------- the Cuñado proves it
    function prove(o) {
      if (!T.explorer.show) return;
      const n = +o.n, total = exP ? exP.cols.code.length : 0;
      T.explorer.show({ ds: "provs", x: o.x, y: o.y, omit: n && total && n === total - AUTONOMOUS_CITIES.length ? AUTONOMOUS_CITIES : null });
    }

    // ---------------------------------------------------------------- desktop: who is who, before entering
    function setupHint() {
      const bar = $("advisorBar");
      const hint = document.createElement("div");
      hint.id = "advHint";
      hint.className = "adv-hint";
      hint.hidden = true;
      hint.setAttribute("aria-hidden", "true");
      $("app").appendChild(hint);
      let cur = null;
      const show = (b) => {
        if (b === cur) return;
        cur = b;
        const a = b && DATA.advisors.find((x) => x.key === b.dataset.k);
        if (!a || U.isMobile()) { hint.hidden = true; return; }
        hint.innerHTML = `<b>${U.esc(a.name)}</b>${a.role ? `<span>${U.esc(a.role)}</span>` : ""}`;
        hint.hidden = false;
        const r = b.getBoundingClientRect(), w = hint.offsetWidth;
        hint.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))) + "px";
        hint.style.bottom = Math.round(window.innerHeight - r.top + 8) + "px";
      };
      bar.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse") show(e.target.closest(".adv-btn")); });
      bar.addEventListener("pointerleave", () => show(null));
      bar.addEventListener("focusin", (e) => show(e.target.closest(".adv-btn")));
      bar.addEventListener("focusout", () => show(null));
      bar.addEventListener("click", () => { cur = null; hint.hidden = true; });
      bar.addEventListener("scroll", () => show(null), { passive: true });
    }

    return { setupAdvisors, renderAdvisorBar, renderAdvisor };
  };
})(window.T);
