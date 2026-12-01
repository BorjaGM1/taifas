/* TAIFAS — UI: huevos de pascua con dato. Once secretos que se disparan con un gesto curioso (teclas, buscador, toques en
 * el mapa, quedarse quieto, la hora de la siesta, la consola) y contestan con una frase en nuestra voz que lleva una cifra
 * calculada en el momento con los datos cargados: ningún número escrito a mano. Nunca bloquean ni roban un atajo: solo
 * escuchan. Lo encontrado vive en S.eggs y en localStorage («taifas:eggs»); el «?» lo enseña (A.eggs: found, total, list()).
 * También: las frases de la pantalla de carga (antes de que lleguen los datos, sin cifras) y el saludo de la consola. */
"use strict";
(function (T) {
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- pantalla de carga: una frase que rota (sin cifras)
  const PHRASES = ["Contando bares…", "Trazando rotondas…", "Despertando al cuñado…", "Desempolvando castillos…",
    "Midiendo la distancia al Mercadona…", "Calentando la siesta…", "Poniendo a girar los molinos…", "Pidiendo paso al dragón…",
    "Abrigando a la abuela…", "Afinando las campanas…", "Regando el olivar…", "Repartiendo hexágonos…"];
  (function loadingPhrases() {
    const ld = $("loading");
    if (!ld || ld.hidden || ld.classList.contains("done")) return;
    const order = PHRASES.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const el = document.createElement("div");
    el.className = "loading-phrase";
    el.setAttribute("aria-hidden", "true");
    let k = 0, timer = 0, mo = null;
    const show = () => {
      el.textContent = order[k++ % order.length];
      el.classList.remove("in");
      void el.offsetWidth; // restart the fade
      el.classList.add("in");
    };
    // loaded («done»): the phrase stays still and fades out with the screen, and goes once the screen is hidden. The error
    // message (app.js: a stopped hex and a «Reintentar» button) takes it away at once, so nothing covers it; when «Reintentar»
    // puts «Cargando el reino…» back, the phrases come back too
    const halt = () => { clearInterval(timer); timer = 0; };
    const finish = () => { halt(); if (mo) mo.disconnect(); el.remove(); };
    const failed = () => !!ld.querySelector(".loading-stop, button");
    const tick = () => {
      if (ld.hidden) finish();
      else if (!el.isConnected || ld.classList.contains("done")) halt();
      else show();
    };
    const start = () => { show(); if (!el.parentNode) ld.appendChild(el); halt(); timer = setInterval(tick, 1500); };
    start();
    if (window.MutationObserver) {
      mo = new MutationObserver((recs) => {
        if (ld.hidden) finish();
        else if (ld.classList.contains("done")) halt();
        else if (recs.some((r) => r.type === "childList")) {
          if (failed()) { halt(); el.remove(); }
          else if (!el.parentNode) start();
        }
      });
      mo.observe(ld, { childList: true, attributes: true, attributeFilter: ["class", "hidden"] });
    }
  })();

  // ---------------------------------------------------------------- the eggs: key, name (shown once found), riddle
  // kbd: needs a keyboard (said so in the «?»). auto: comes on its own once the condition holds (once per visit)
  const EGGS = [
    { key: "konami", name: "Siesta nacional", kbd: true,
      hint: "El truco de las recreativas de antes (arriba, arriba, abajo, abajo…) convierte la siesta en ley." },
    { key: "teruel", name: "Sí, Teruel existe", hint: "Pregunta al buscador por la capital de la que media España duda que exista." },
    { key: "raya", name: "Más allá de la raya", hint: "Escribe en el buscador el nombre de un país con el que compartimos frontera en la península: no sale en la rejilla, pero el reino lleva la cuenta." },
    { key: "dragon", name: "El dragón de la raya", hint: "Donde el mapa avisa de dragones, llama tres veces." },
    { key: "escudo", name: "El escudo y sus taifas", hint: "El escudo del reino, arriba a la izquierda, no aguanta que lo toquen con insistencia." },
    { key: "kmcero", name: "Kilómetro Cero", auto: true, hint: "Acércate todo lo que dé el mapa al punto del que salen las carreteras." },
    { key: "palabras", name: "Palabras mágicas",
      hint: "Tres palabras que el buscador encuentra en sus lentes y no en el mapa: donde se pide la caña, lo que se rodea en coche y donde se hace la compra." },
    { key: "siesta", name: "Traspuesto", auto: true, hint: "Deja el mapa quieto un buen rato, sin tocar nada, y verás qué costumbre se impone." },
    { key: "hora", name: "La hora sagrada", auto: true, hint: "Visita el reino entre la comida y la merienda, cuando aprieta el sol." },
    { key: "ene", name: "La letra nuestra", hint: "La letra que solo tenemos nosotros, pulsada a solas sobre el mapa o en el buscador." },
    { key: "consola", name: "El cuñado de la consola", kbd: true,
      hint: "Abre las tripas del navegador: el cuñado espera a que lo llames por su nombre, con paréntesis." },
  ];
  const BY = new Map(EGGS.map((e) => [e.key, e]));
  const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"].join(",");
  const IDLE_MS = 120000; // «un buen rato» sin tocar nada
  const SIESTA_C = 35; // la frontera de la lente Índice Siesta («por encima de 35 °C la siesta deja de ser opcional»)
  /** lower case, no accents, but the ñ kept (U.norm turns it into an n) */
  const word = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/ñ/g, "ñ").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const typing = (t) => !!t && (/INPUT|SELECT|TEXTAREA/.test(t.tagName) || t.isContentEditable);
  const num = (v) => typeof v === "number" && isFinite(v);

  (T.ui = T.ui || {}).eggs = function (A) {
    const U = T.U, M = T.map, S = A.S, D = A.DATA || {};
    const f = (v, unit) => U.fmt(v, unit);
    // a record as the JSON has it: one decimal kept under 1.000 («108,5 km», where U.fmt would say «109»)
    const f1 = (v) => (Math.abs(v) < 1000 && U.fmtShort ? U.fmtShort(v, undefined, 0.1) : U.fmt(v));
    const counts = () => (D.meta && D.meta.counts) || {};

    // ---- state: what has been found (and the day the siesta hour last winked), in S.eggs and localStorage
    const state = { found: {}, day: {} };
    const saved = U.lsGet("eggs", null);
    if (saved && typeof saved === "object") {
      if (saved.found && typeof saved.found === "object") Object.keys(saved.found).forEach((k) => { if (BY.has(k)) state.found[k] = saved.found[k]; });
      if (saved.day && typeof saved.day === "object") state.day = Object.assign({}, saved.day);
    }
    S.eggs = state;
    const save = () => U.lsSet("eggs", state);
    const foundCount = () => EGGS.filter((e) => state.found[e.key]).length;
    const said = new Map(); // what was said this visit: egg (or egg:word) -> when

    /** say an egg: the first time it counts as found («Secreto 3 de 11»); again, only after a while (auto ones: once a visit) */
    function fire(key, msg, variant) {
      const e = BY.get(key);
      if (!e || !msg || !A.toast) return false;
      const id = variant ? key + ":" + variant : key, now = Date.now(), last = said.get(id);
      if (last != null && (e.auto || now - last < 20000)) return false;
      said.set(id, now);
      const first = !state.found[key];
      if (first) { state.found[key] = now; save(); }
      A.toast(msg, 8000, first ? `Secreto ${foundCount()} de ${EGGS.length} · ${e.name}` : `Secreto del reino · ${e.name}`);
      return true;
    }

    // ---- figures, from the data on screen (memoised: the data does not change while the page is open)
    const cols = A.cols || (D.hexes && D.hexes.cols) || {};
    const memo = new Map();
    const once = (k, fn) => { if (!memo.has(k)) { let v = null; try { v = fn(); } catch (err) { v = null; } memo.set(k, v); } return memo.get(k); };
    /** the hex with the largest value of a column: {v, i, muni} */
    const fieldMax = (field) => once("max:" + field, () => {
      const v = cols[field];
      if (!Array.isArray(v)) return null;
      let b = -1;
      for (let i = 0; i < v.length; i++) if (num(v[i]) && (b < 0 || v[i] > v[b])) b = i;
      // where: its municipality, or else its province (a hex with no town of its own)
      const where = (cols.muniName && cols.muniName[b]) || (A.provNames && cols.prov ? A.provNames[cols.prov[b]] : "") || "";
      return b < 0 ? null : { v: v[b], i: b, muni: where };
    });
    const countAbove = (field, thr) => once("above:" + field + thr, () => {
      const v = cols[field];
      if (!Array.isArray(v)) return null;
      let n = 0, of = 0;
      for (const x of v) if (num(x)) { of++; if (x > thr) n++; }
      return of ? { n, of } : null;
    });
    const city = (id, name) => (A.cityById && A.cityById.get(id)) || (D.cities || []).find((c) => c.name === name) || null;
    const hasLens = (k) => (S.lenses || []).some((l) => l.key === k);
    const lens = (k) => { if (hasLens(k) && A.setLens) { A.setLens(k); if (A.hideWelcome) A.hideWelcome(); } };
    function pip(x, y, ring) {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    }
    const country = (name) => ((D.geo && D.geo.neighbors) || []).find((n) => n && n.name === name && Array.isArray(n.rings) && n.rings.length) || null;
    const inCountry = (nb, x, y) => nb.rings.some((r) => pip(x, y, r));
    /** the hexes of Spain whose neighbour (one lattice step away) falls in that country: the «raya» */
    const raya = (name) => once("raya:" + name, () => {
      const nb = country(name);
      if (!nb || !Array.isArray(cols.x)) return null;
      const R = (D.hexes && D.hexes.hexR) || 5773.5, d = Math.sqrt(3) * R;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      nb.rings.forEach((r) => r.forEach((p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }));
      const hexes = [];
      for (let i = 0; i < cols.x.length; i++) {
        if (cols.inset && cols.inset[i]) continue; // Canarias (moved under Andalucía on portrait phones)
        const x = cols.x[i], y = cols.y[i];
        if (x < x0 - d || x > x1 + d || y < y0 - d || y > y1 + d) continue;
        for (let k = 0; k < 6; k++) if (inCountry(nb, x + d * Math.cos((k * Math.PI) / 3), y + d * Math.sin((k * Math.PI) / 3))) { hexes.push(i); break; }
      }
      if (!hexes.length) return null;
      const tm = ((A.enums && A.enums.terrain) || []).indexOf("montaña");
      return {
        n: hexes.length,
        munis: cols.muni ? new Set(hexes.map((i) => cols.muni[i])).size : 0,
        provs: cols.prov ? Array.from(new Set(hexes.map((i) => cols.prov[i]))) : [],
        castles: Array.isArray(cols.castles) ? hexes.reduce((s, i) => s + (num(cols.castles[i]) ? cols.castles[i] : 0), 0) : null,
        mount: tm >= 0 && cols.terrain ? hexes.filter((i) => cols.terrain[i] >= tm).length : 0,
      };
    });
    /** municipality names: the 8.131 of the Explorer when they are here, else the ones with a hex of their own */
    function muniNames() {
      const ex = D.exM && D.exM.cols, live = A.DATA && A.DATA.exM && A.DATA.exM.cols;
      const c = (live && live.name) || (ex && ex.name);
      if (Array.isArray(c) && c.length) return { names: c, provs: (live || ex).prov, all: true };
      if (!cols.muniName) return null;
      const seen = new Map();
      cols.muniName.forEach((nm, i) => { const code = cols.muni ? cols.muni[i] : nm; if (nm && !seen.has(code)) seen.set(code, [nm, cols.prov ? cols.prov[i] : null]); });
      const v = Array.from(seen.values());
      return { names: v.map((x) => x[0]), provs: v.map((x) => x[1]), all: false };
    }
    const pick = (list) => list[Math.floor(Math.random() * list.length)];

    // ---- what each egg says
    const SAY = {
      konami() {
        const m = fieldMax("tmaxJul");
        if (!m || !m.muni) return null;
        lens("siesta");
        return `Siesta nacional decretada. La casilla más calurosa del reino, en ${m.muni}, llega a ${f1(m.v)} °C de máxima media en julio.`;
      },
      teruel() {
        const c = city("44216", "Teruel");
        return c && num(c.pop) ? `Sí, Teruel existe: ${f(c.pop)} vecinos en la capital, según el padrón del INE.` : null;
      },
      portugal() {
        const r = raya("Portugal");
        return r && r.munis ? `Portugal no entra en la rejilla: aquí hay dragones. Pero ${f(r.munis)} municipios de este lado tienen casilla en la raya.` : null;
      },
      francia() {
        const r = raya("Francia");
        if (!r) return null;
        return `Aquí hay franceses: ${f(r.n)} casillas de España miran a Francia` +
          (r.mount > r.n / 2 ? `, y ${f(r.mount)} de ellas son de montaña. Los Pirineos hacen de portero.` : ".");
      },
      andorra() {
        const r = raya("Andorra");
        if (!r) return null;
        const pn = r.provs.length === 1 && A.provNames ? A.provNames[r.provs[0]] : "";
        let s = `Andorra (de compras) se queda fuera de la rejilla, a tiro de maletero de ${f(r.n)} casillas${pn ? " de " + pn : ""}.`;
        const mn = muniNames(), k = mn ? mn.names.findIndex((nm) => word(nm) === "andorra") : -1;
        const op = k >= 0 && mn.provs && A.provNames ? A.provNames[mn.provs[k]] : "";
        if (op) s += ` La otra Andorra, la de ${op}, sí sale en el buscador.`;
        return s;
      },
      dragon() {
        const r = raya("Portugal");
        if (!r) return null;
        return r.castles ? `¡Has despertado al dragón! Tranquilo: la raya está bien guardada, con ${f(r.castles)} castillos en las ${f(r.n)} casillas que miran a Portugal.`
          : `¡Has despertado al dragón! Vigila ${f(r.n)} casillas de raya, y ninguna se le escapa.`;
      },
      escudo() {
        const c = counts(), np = num(c.provincias) ? c.provincias : A.provNames ? Object.keys(A.provNames).length : 0;
        if (!np) return null;
        const nc = num(c.ciudades) ? c.ciudades : (D.cities || []).length;
        return `Por mucho que frotes el escudo, salen las mismas taifas: ${f(np)}, una por provincia` + (nc ? `, y ${f(nc)} ciudades que defender.` : ".");
      },
      kmcero() {
        const c = city("28079", "Madrid"), st = c && c.stats;
        if (!c) return null;
        if (st && num(st.bars)) return `Kilómetro Cero: de aquí salen las carreteras radiales. Y, para repostar, ${f(st.bars)} bares de Madrid en OpenStreetMap.`;
        return num(c.pop) ? `Kilómetro Cero: de aquí salen las carreteras radiales, y alrededor viven ${f(c.pop)} madrileños.` : null;
      },
      bares() {
        const cs = (D.cities || []).filter((c) => c && num(c.pop) && c.pop > 0 && c.stats && num(c.stats.bars));
        if (!cs.length) return null;
        const b = cs.reduce((a, c) => (c.stats.bars / c.pop > a.stats.bars / a.pop ? c : a));
        lens("bares");
        return `De las ${f(cs.length)} ciudades del reino, la de más bares por vecino es ${b.name}: ${f((b.stats.bars / b.pop) * 1e4)} por cada 10.000 habitantes en OpenStreetMap.`;
      },
      rotondas() {
        const m = fieldMax("roundabouts100");
        if (!m || !m.muni) return null;
        lens("rotondas");
        return `Récord de rotondismo: ${f1(m.v)} rotondas por cada 100 km² en una casilla de ${m.muni}. Ceda el paso.`;
      },
      mercadona() {
        const m = fieldMax("mercadonaKm");
        if (!m || !m.muni) return null;
        lens("mercadona");
        return `La casilla más lejos de un Mercadona está a ${f1(m.v)} km en línea recta, en ${m.muni}. Allí la lista de la compra se escribe con tiempo.`;
      },
      siesta() {
        const c = countAbove("tmaxJul", SIESTA_C);
        return c && c.n ? `Llevas un buen rato sin tocar el mapa: el reino se ha echado la siesta. No es pereza: en ${f(c.n)} de sus ${f(c.of)} casillas la máxima de julio pasa de ${SIESTA_C} °C.` : null;
      },
      hora() {
        const m = fieldMax("sunHours");
        if (!m || !m.muni) return null;
        const hh = new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
        return `Son las ${hh}: hora sagrada de la siesta. El sol no perdona; en ${m.muni} luce ${f1(m.v)} horas al año.`;
      },
      ene() {
        const mn = muniNames();
        if (!mn) return null;
        const w = mn.names.filter((nm) => /ñ/i.test(nm || ""));
        if (!w.length) return null;
        return `¡Eñe! ${f(w.length)} de los ${f(mn.names.length)} municipios${mn.all ? "" : " con casilla propia"} la llevan en el nombre, como ${pick(w)}.`;
      },
    };
    /** the console's cuñado: a line of his, with the kingdom's real counts */
    function cunadoLine() {
      const c = counts(), L = [];
      if (num(c.bares) && num(c.iglesias)) L.push(`Te lo digo yo: en este reino hay ${f(c.bares)} bares y ${f(c.iglesias)} iglesias en OpenStreetMap. ` +
        (c.bares >= c.iglesias ? `Gana la barra por ${f(c.bares - c.iglesias)}.` : `Gana el campanario por ${f(c.iglesias - c.bares)}.`));
      if (num(c.rotondas) && num(c.castillos)) L.push(`${f(c.rotondas)} rotondas y solo ${f(c.castillos)} castillos: antes defendíamos el reino, ahora le damos vueltas. Eso lo sé yo.`);
      if (num(c.habitantes) && num(c.bares) && c.bares > 0) L.push(`Sale un bar por cada ${f(Math.round(c.habitantes / c.bares))} habitantes, y aun así no hay sitio en la terraza. Mira lo que te digo.`);
      if (num(c.aerogeneradores)) L.push(`${f(c.aerogeneradores)} aerogeneradores en OpenStreetMap. ¿Gigantes? Molinos, Sancho, molinos. Que me lo digan a mí.`);
      return L.length ? pick(L) : null;
    }

    // ---- the gestures. All passive: nothing is prevented, every key keeps doing what it did
    const WORDS = { teruel: ["teruel"], portugal: ["raya", "portugal"], francia: ["raya", "francia"], andorra: ["raya", "andorra"],
      bar: ["palabras", "bares"], bares: ["palabras", "bares"], tapas: ["palabras", "bares"], rotonda: ["palabras", "rotondas"], rotondas: ["palabras", "rotondas"],
      glorieta: ["palabras", "rotondas"], mercadona: ["palabras", "mercadona"], supermercado: ["palabras", "mercadona"] };
    A.magicWord = (s) => !!WORDS[word(s)]; // ui/search.js: such a word is not a search with no results
    // «bar» also starts Barcelona, Barakaldo…: a longer pause, and Intro is the search's, so whoever wants one of them picks it
    // from the list (the box then holds its name) before the lens changes
    const SLOW = { bar: 2500 };
    let lastAct = Date.now(), idleSaid = false;
    const t0 = Date.now();
    const shown = (id) => !!$(id) && !$(id).hidden;
    // the automatic ones wait for a clear screen: no «?», no other notice, no welcome, no Explorer (on a phone it would cover its controls)
    const calm = () => $("modal").hidden && $("toast").hidden && !shown("welcome") && !shown("explorer");

    let setUp = false;
    function setupEggs() {
      if (setUp) return;
      setUp = true;
      // keys: the old arcade code (a rolling window of the last ten keys) and the ñ; never while typing or under the «?»
      const keys = [];
      window.addEventListener("keydown", (e) => {
        lastAct = Date.now();
        if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || !$("modal").hidden) return;
        const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (k === "ñ") { fire("ene", SAY.ene()); return; }
        keys.push(k);
        if (keys.length > 10) keys.shift();
        if (keys.join(",") === KONAMI) { keys.length = 0; fire("konami", SAY.konami()); }
      });
      // the search box: a word typed and left there a moment (or confirmed, or picked from the list)
      const q = $("search");
      if (q) {
        let st = 0;
        const check = () => {
          clearTimeout(st); st = 0;
          const w = word(q.value);
          if (w === "ñ") { fire("ene", SAY.ene()); return; }
          const hit = WORDS[w];
          if (hit) { const egg = hit[0], v = hit[1] || hit[0]; fire(egg, SAY[v](), v); }
        };
        q.addEventListener("input", () => { clearTimeout(st); st = setTimeout(check, SLOW[word(q.value)] || 750); });
        q.addEventListener("keydown", (e) => { if (e.key === "Enter" && !SLOW[word(q.value)]) check(); });
        q.addEventListener("blur", () => { if (st) check(); else if (word(q.value) === "teruel") check(); });
      }
      // the crest, tapped five times in a row (it wobbles from the second, so a curious finger keeps going)
      const crest = document.querySelector("#topbar .brand .crest");
      if (crest) {
        let taps = [];
        crest.addEventListener("click", () => {
          const now = Date.now();
          taps = taps.filter((t) => now - t < 3000);
          taps.push(now);
          if (taps.length >= 2) { crest.classList.remove("egg-wobble"); void crest.offsetWidth; crest.classList.add("egg-wobble"); }
          if (taps.length >= 5) { taps = []; fire("escudo", SAY.escudo()); }
        });
        crest.addEventListener("animationend", () => crest.classList.remove("egg-wobble"));
      }
      // the map: three knocks on Portugal (off the Spanish hexes), and the idle clock
      const cv = $("map"), downs = new Map();
      // knocking at a natural pace makes a double click or a double tap, and that zooms ×2 (map.js, left as it is): when the
      // dragon wakes, the map flies back to the view of the first knock. k0: that view; kDbl: a double click came between the
      // knocks; kLate: until when the double click of the last knock (it comes after its pointerup) is undone too
      let knocks = [], k0 = null, kDbl = false, kLate = 0;
      // the dragon wakes: the one drawn under «Aquí hay dragones» grows, turns to Spain, spits three flames and goes back
      // to sleep. It plays on a layer over the canvas that follows the view (the map may fly back meanwhile); with the
      // names off there is no dragon drawn, and it comes out where the last knock fell
      let drg = null;
      const placeDragon = () => {
        const at = (M.dragonAt && M.dragonAt()) || drg.at;
        drg.at = at;
        drg.el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
        drg.el.style.fontSize = at.px + "px";
        // grown, it is some 100 px wide whatever the size it is drawn at (--k), and steps in from the edge of a phone (--sx)
        const big = Math.max(84, Math.min(120, cv.clientWidth * 0.09));
        drg.el.style.setProperty("--k", (big / at.px).toFixed(2));
        drg.el.style.setProperty("--sx", Math.max(0, Math.round(big / 2 + 8 - at.x)) + "px");
      };
      const sleepDragon = () => { if (drg) { clearTimeout(drg.t); drg.el.remove(); drg = null; } };
      const wakeDragon = (sx, sy) => {
        if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        sleepDragon();
        const el = document.createElement("div");
        el.className = "egg-dragon";
        el.setAttribute("aria-hidden", "true");
        el.innerHTML = '<span class="egg-dragon-d">🐉</span><i>🔥</i><i>🔥</i><i>🔥</i>';
        drg = { el, at: { x: sx, y: sy, px: 22 }, t: setTimeout(sleepDragon, 4500) };
        placeDragon();
        el.firstChild.addEventListener("animationend", sleepDragon);
        cv.insertAdjacentElement("afterend", el);
      };
      if (M.on) M.on("view", () => { if (drg) placeDragon(); });
      const unzoom = () => { const v = k0; if (v && M.flyTo) setTimeout(() => M.flyTo(v.x, v.y, v.hexPx), 0); };
      if (cv) {
        cv.addEventListener("dblclick", () => { if (Date.now() < kLate) unzoom(); else if (knocks.length) kDbl = true; }, { passive: true });
        cv.addEventListener("pointerdown", (e) => { lastAct = Date.now(); downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now() }); }, { passive: true });
        const up = (e) => {
          const d = downs.get(e.pointerId);
          downs.delete(e.pointerId);
          if (e.type !== "pointerup" || !d || downs.size || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || Date.now() - d.t > 700) return;
          const pt = country("Portugal");
          if (!pt || !M.view) return;
          const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, v = M.view;
          const x = (sx - v.ox) / v.s, y = -(sy - v.oy) / v.s;
          // a Spanish hex or a banner over the border (a city, a wonder) is not a knock on Portugal
          if ((M.hexAt && M.hexAt(sx, sy) >= 0) || (M.hitLabel && M.hitLabel(sx, sy)) || !inCountry(pt, x, y)) { knocks = []; return; }
          const now = Date.now();
          knocks = knocks.filter((t) => now - t < 5000);
          if (!knocks.length) { k0 = M.getView ? M.getView() : null; kDbl = false; }
          knocks.push(now);
          if (knocks.length >= 3) {
            knocks = [];
            if (fire("dragon", SAY.dragon())) { wakeDragon(sx, sy); if (kDbl) unzoom(); else kLate = now + 600; }
          }
        };
        cv.addEventListener("pointerup", up, { passive: true });
        cv.addEventListener("pointercancel", up, { passive: true });
      }
      ["pointerdown", "pointermove", "wheel", "touchstart"].forEach((ev) => window.addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true, capture: true }));
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") lastAct = Date.now(); });
      // Kilómetro Cero: Madrid's hex in the free area with the map close to its zoom cap (checked a moment after the view moves)
      let kmT = 0;
      const checkKm = () => {
        kmT = 0;
        if (said.has("kmcero") || !M.hexPx || M.hexPx() < 60 || Date.now() - lastAct > 5000) return;
        const c = city("28079", "Madrid");
        if (!c || c.hex == null || c.hex < 0 || !M.screenOf) return;
        const p = M.screenOf(c.hex), fr = (M.fitRect && M.fitRect()) || M._fitRect;
        if (!fr) return;
        const m = Math.min(M.hexPx() / 2, fr.w / 4, fr.h / 4); // its hex in the free area, at least half of it (a short phone in landscape too)
        if (p.x >= fr.x + m && p.x <= fr.x + fr.w - m && p.y >= fr.y + m && p.y <= fr.y + fr.h - m) fire("kmcero", SAY.kmcero());
      };
      if (M.on) M.on("view", () => { if (!kmT && !said.has("kmcero")) kmT = setTimeout(checkKm, 400); });
      // the slow clock: the siesta of a still map, and the siesta hour of the visitor's own clock (once a day)
      setInterval(() => {
        const now = Date.now();
        if (!idleSaid && document.visibilityState === "visible" && now - lastAct > IDLE_MS && calm()) idleSaid = fire("siesta", SAY.siesta()) || idleSaid;
        const d = new Date(), h = d.getHours(), day = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
        if (h >= 14 && h < 17 && state.day.hora !== day && now - t0 > 20000 && document.visibilityState === "visible" && calm()) {
          if (fire("hora", SAY.hora())) { state.day.hora = day; save(); }
        }
      }, 5000);
      // the console: a greeting with the real counts, and the cuñado for whoever calls him
      const cun = function () {
        const line = cunadoLine();
        if (!line) return;
        try { console.log("%cEl Cuñado:%c " + line, "font-weight:700;color:#d8b26a", "color:inherit"); } catch (e) { /* no console */ }
        fire("consola", line);
      };
      try { window["cuñado"] = cun; window.cunado = cun; } catch (e) { /* frozen window */ }
      greet();
    }
    function greet() {
      const c = counts(), parts = Object.keys(c).filter((k) => num(c[k])).map((k) => f(c[k]) + " " + k);
      if (!parts.length) return;
      try {
        console.log("%cTAIFAS%c · España en hexágonos, con datos de verdad\n%c" + parts.join(" · ") +
          `\n\nHay ${EGGS.length} secretos escondidos por el reino. Ya que has abierto la consola, uno vive aquí: escribe cuñado()`,
          "font: 700 16px Georgia, serif; color: #d8b26a; letter-spacing: .12em", "font: italic 13px Georgia, serif; color: #a39a86", "color: inherit");
      } catch (e) { /* no console */ }
    }
    setupEggs(); // everything it uses is read when a gesture happens, so it can listen from the start

    /** A.eggs: what the «?» shows. found and total are counts; list() the eggs in order; reset() forgets them all */
    const api = {
      get found() { return foundCount(); },
      total: EGGS.length,
      list() { return EGGS.map((e) => ({ key: e.key, name: e.name, hint: e.hint, keyboard: !!e.kbd, found: !!state.found[e.key] })); },
      reset() { state.found = {}; state.day = {}; said.clear(); idleSaid = false; save(); },
    };
    return { eggs: api, setupEggs };
  };
})(window.T);
