/* TAIFAS — UI: top bar. Subtitle, end-of-turn button, the second row (Tesoro del Reino totals or yield leaders, toggled), and the watcher that refits the map
 * whenever the bar's height changes. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).topbar = function (A) {
    const { S, DATA, cols, provNames } = A;

    function setupTopbar() {
      setupTurn();
      const t = DATA.meta.subtitle;
      if (t) $("subtitle").textContent = t;
    }

    // ---- R3: «Fin de turno» takes the map to a real finding each time: an advisor's phrase with a place, a wonder with a
    // figure or where a lens peaks. It paints the lens that tells it and says it with its figure; the label counts the
    // session's turns (S.turn) and its title gives the vintage of the data (the years of meta.sources)
    // an advisor's phrase -> the lens that tells it (the first that matches); none (or null: no lens tells it): Terreno
    const TURN_LENS = [[/I\+D|universitari/i, null], [/bares por templo|bares por cada iglesia|iglesias que bares/i, "barIglesia"], [/PIB/, "pib"], [/\bparo\b/i, "paro"],
      [/renta/i, "renta"], [/helada/i, "heladas"], [/lluev|lluvia/i, "lluvia"], [/35 °C/, "chicharra"], [/mínima|gélido/i, "abrigate"],
      [/julio|máxima/i, "siesta"], [/pernoctaciones|noches de hotel/i, "guirimetro"], [/templos|iglesias/i, "fe"], [/bares|tapeador/i, "bares"],
      [/militar/i, "mili"], [/castillos/i, "castillos"], [/habitantes por km²/i, "dens"], [/perdido|desde 2001/i, "vaciada"],
      [/65 años/i, "edad65"], [/vecinos empadronados/i, "pop"]];
    const TURN_LOW = ["abrigate"];
    function setupTurn() {
      const btn = $("endTurn"), lab = $("turnLabel");
      if (!btn) return;
      const meta = DATA.meta || {}, cnt = {};
      (meta.sources || []).forEach((s) => { const y = +s.year; if (y > 1900) cnt[y] = (cnt[y] || 0) + 1; });
      const years = Object.keys(cnt).map(Number).sort((a, b) => a - b);
      const top = years.slice().sort((a, b) => cnt[b] - cnt[a] || b - a)[0];
      const yNow = years.length ? years[years.length - 1] : +(String(meta.built || "").slice(0, 4)) || "";
      const vintage = years.length ? `Añada de los datos: de ${years[0]} a ${yNow}; la cosecha más abundante, ${top} (${cnt[top]} de ${(meta.sources || []).length} fuentes). Están todas en el Almanaque.` : "";
      if (!S.turn) S.turn = 1;
      const paint = () => { if (lab) { lab.textContent = `Turno ${S.turn} · Año del Señor${yNow ? " " + yNow : ""}`; if (vintage) lab.title = vintage; } };
      paint();
      btn.title = "Pasa el turno: el reino te lleva a un hallazgo con su cifra";
      // on a phone the top bar has no room for it: the same button, in the bottom bar
      const mob = $("endTurnM");
      // and there it carries the turn's number, which a phone shows nowhere else («⏳ Turno 3»)
      const paintMob = () => { if (mob) mob.textContent = "⏳ Turno " + S.turn; };
      if (mob) { mob.title = btn.title; mob.addEventListener("click", () => { btn.click(); paintMob(); }); paintMob(); }
      let deck = [], k = 0, lastPlace = null;
      btn.addEventListener("click", () => {
        if (k >= deck.length) { deck = turnDeck(); k = 0; }
        let f = deck[k++];
        if (f && f.place === lastPlace && k < deck.length) f = deck[k++]; // never the same place twice in a row
        if (!f) return;
        lastPlace = f.place;
        if (A.hideWelcome) A.hideWelcome();
        S.turn++;
        paint();
        // the lens is the turn's, not the user's choice: the remembered «last lens» stays (as an advisor's does)
        if (f.lens && (!S.lens || S.lens.key !== f.lens)) { const keep = U.lsGet("lens", null); A.setLens(f.lens); U.lsSet("lens", keep); }
        M.setHighlight(f.list, true);
        if (f.list.length > 3) A.flyToList(f.list); else A.flyToHex(f.hex, 20);
        A.toast(`Turno ${S.turn} · ${f.text}`, 7500);
      });
    }
    /** the findings, each source shuffled and then dealt in turn (advisor, lens, wonder…): {text, hex, list, lens, place} */
    function turnDeck() {
      const lensOk = (k) => !!k && S.lenses.some((l) => l.key === k);
      const base = (S.lenses.find((l) => l.group === "base") || {}).key || null;
      const muniHexes = M.data().muniHexes || new Map(), muniList = (hex, code) => muniHexes.get(code) || [hex];
      const adv = [], won = [], ext = [];
      // a record between 100 and 1.000 keeps its decimal («551,1 rotondas», as the secrets and the Inspector say it)
      const rec = (v, unit) => (unit !== "año" && Math.abs(v) >= 100 && Math.abs(v) < 1000 && U.fmtShort ? U.fmtShort(v, undefined, 0.1) + (unit ? " " + unit : "") : U.fmt(v, unit));
      (DATA.advisors || []).forEach((a) => (a.items || []).forEach((it) => {
        const hex = it.hex;
        // a place to go and a figure to tell; «En el otro extremo…» needs the phrase before it
        if (hex == null || hex < 0 || hex >= cols.x.length || !/\d/.test(it.text || "") || /^En el otro extremo/i.test(it.text)) return;
        const text = it.text.replace(/^Y\s+(\S)/, (m, c) => c.toUpperCase());
        const lens = (TURN_LENS.find(([re]) => re.test(text)) || [])[1];
        const list = it.prov ? A.provHexList(it.prov) : it.city ? muniList(hex, it.city) : [hex];
        adv.push({ text: (a.avatar ? a.avatar + " " : "") + (a.name ? a.name + ": " : "") + text, hex, list: list.length ? list : [hex], lens: lensOk(lens) ? lens : base, place: it.prov ? "p" + it.prov : "h" + hex });
      }));
      (DATA.wonders || []).forEach((w) => {
        if (w.hex == null || w.hex < 0 || w.hex >= cols.x.length || !/\d/.test(w.stat || "")) return;
        const stat = String(w.stat).trim();
        won.push({ text: `${U.WONDER_ICONS[w.kind] || "🏛️"} Maravilla: ${w.short || w.name}. ${stat}${/[.!?…]$/.test(stat) ? "" : "."}`, hex: w.hex, list: [w.hex], lens: base, place: "h" + w.hex });
      });
      const ccaaNames = A.ccaaNames || {};
      S.lenses.forEach((l) => {
        const c = l.field && l.scale !== "cat" && cols[l.field];
        if (!c) return;
        const icon = l.icon && !/^</.test(l.icon) ? l.icon + " " : "";
        // a diverging lens has two ends; «¡Abrígate!» (January's minimum) is told by its coldest one
        (l.scale === "div" ? [1, -1] : [TURN_LOW.includes(l.key) ? -1 : 1]).forEach((dir) => {
          let best = -1;
          for (let i = 0; i < c.length; i++) if (typeof c[i] === "number" && isFinite(c[i]) && (best < 0 || dir * (c[i] - c[best]) > 0)) best = i;
          if (best < 0) return;
          const p = cols.prov[best], cc = cols.ccaa ? cols.ccaa[best] : null;
          let place, list, key = "h" + best;
          if (l.level === "prov" && provNames[p]) { place = provNames[p]; list = A.provHexList(p); key = "p" + p; }
          else if (l.level === "ccaa" && cc && ccaaNames[cc]) { place = ccaaNames[cc]; list = []; for (let i = 0; i < c.length; i++) if (cols.ccaa[i] === cc) list.push(i); key = "c" + cc; }
          else { const mn = cols.muniName ? cols.muniName[best] : ""; place = "un hexágono de " + (mn ? mn + (provNames[p] && provNames[p] !== mn ? " (" + provNames[p] + ")" : "") : provNames[p] || "España"); list = [best]; }
          ext.push({ text: `${icon}${l.label}: el ${dir > 0 ? "máximo" : "mínimo"} de España está en ${place}, con ${rec(c[best], l.unit)}.`, hex: best, list, lens: l.key, place: key });
        });
      });
      const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      const piles = [adv, ext, won].map(shuffle), out = [];
      for (let i = 0; piles.some((q) => q.length); i++) { const q = piles[i % 3]; if (q.length) out.push(q.pop()); }
      return out;
    }

    function setupYieldBar() {
      const n = cols.x.length;
      const leaders = [];
      const nf1 = (v) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      $("yieldBar").innerHTML = '<span class="yield-title">Líderes</span>' + U.YIELDS.map((y) => {
        // Yields are rank-scaled, so national sums are all alike; show the province that leads each one.
        const c = cols[y.key];
        const sum = {}, cnt = {};
        let all = 0, top = 0;
        if (c) for (let i = 0; i < n; i++) { const p = cols.prov[i]; sum[p] = (sum[p] || 0) + (c[i] || 0); cnt[p] = (cnt[p] || 0) + 1; all += c[i] || 0; if (c[i] > top) top = c[i]; }
        let best = null;
        for (const p in sum) if (cnt[p] >= 5 && (best === null || sum[p] / cnt[p] > sum[best] / cnt[best])) best = p;
        const name = best ? (provNames[best] || best) : "—";
        leaders.push(y.label + ": " + name);
        // R3: a button that opens the province's sheet; its mean and Spain's are said on the tap (A.toast), whole
        const say = best ? `${y.label}: ${name} va en cabeza, con ${nf1(sum[best] / cnt[best])} de media por hexágono (España: ${nf1(all / n)}, en una escala de 0 a ${top}).` : "";
        return `<button type="button" class="yield-chip"${best ? ` data-prov="${U.esc(best)}" data-say="${U.esc(say)}"` : " disabled"} title="${y.label}: provincia con más ${y.label.toLowerCase()} media por hexágono${best ? ". Clic: su ficha" : ""}"><span class="yi">${y.icon}</span><span class="yl">${y.label}</span><b>${U.esc(name)}</b></button>`;
      }).join("");
      $("yieldBar").addEventListener("click", (e) => {
        const chip = e.target.closest(".yield-chip[data-prov]");
        if (!chip) return;
        if (A.openProvince) A.openProvince(chip.dataset.prov);
        A.toast(chip.dataset.say, 6000);
      });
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
      if (c.habitantes) items.push({ k: "pop", icon: "🧑", val: U.fmtShort(c.habitantes), lbl: "súbditos", f: "pop", vs: "area", lens: "pop",
        tip: `<b>Súbditos: ${U.fmt(c.habitantes)}</b>Empadronados en los ${U.fmt(c.municipios)} municipios del reino.<small>INE, Padrón municipal${year(/Padr/) ? " (" + year(/Padr/) + ")" : ""}</small>` });
      if (ex.gdp) {
        const gdp = ex.gdp.reduce((s, v) => s + (v || 0), 0); // M€
        const val = gdp >= 1e6 ? nf1(gdp / 1e6) + " bill. €" : U.fmt(gdp) + " M€";
        const full = gdp >= 1e6 ? nf1(gdp / 1e6) + " billones de €" : U.fmt(gdp) + " M€";
        items.push({ k: "gdp", icon: "💶", val, lbl: "PIB", f: "gdp", vs: "pop", lens: "pib",
          tip: `<b>PIB: ${full}</b>${U.fmt(gdp)} M€: la suma del PIB de las ${ex.gdp.length} provincias, a precios corrientes. El oro del reino.<small>INE, Contabilidad Regional${year(/Contabilidad Regional/) ? " (" + year(/Contabilidad Regional/) + ")" : ""}</small>` });
      }
      if (ex.unemp && ex.pop) {
        // no labour-force field per province, so weight each province's EPA rate by population
        let s = 0, w = 0;
        ex.unemp.forEach((u, i) => { const p = ex.pop[i]; if (u != null && p) { s += u * p; w += p; } });
        const f = (DATA.exP.fields || {}).unemp || {};
        if (w) items.push({ k: "unemp", icon: "📉", val: nf1(s / w) + " %", lbl: "paro", f: "unemp", vs: "gdpPc", lens: "paro",
          tip: `<b>Paro: ${nf1(s / w)} %</b>Tasa de paro de cada provincia, ponderada por su población: los datos no traen la población activa provincial. La tasa oficial de España puede diferir unas décimas.<small>INE, ${U.esc(f.desc || "EPA")}</small>` });
      }
      if (c.bares) items.push({ k: "bars", icon: "🍺", val: U.fmt(c.bares), lbl: "bares", f: "bars", vs: "pop", lens: "bares",
        tip: `<b>Bares: ${U.fmt(c.bares)}</b>Bares mapeados en OpenStreetMap. Es un mínimo: faltan los que nadie ha apuntado.<small>${osmSrc}</small>` });
      if (c.iglesias) items.push({ k: "faith", icon: "⛪", val: U.fmt(c.iglesias), lbl: "templos", f: "churches", vs: "pop", lens: "fe",
        tip: `<b>Templos: ${U.fmt(c.iglesias)}</b>Iglesias, ermitas y demás templos mapeados en OpenStreetMap.<small>${osmSrc}</small>` });
      if (c.rotondas) {
        const more = c.bares && c.rotondas > c.bares; // the joke only if the data really says so
        items.push({ k: "round", icon: "🔄", val: U.fmt(c.rotondas), lbl: "rotondas", f: "roundabouts", vs: "area", lens: "rotondas",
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
      tip.tabIndex = -1; // R3: a click inside it (Safari does not focus buttons) takes the focus here, so the chip's blur keeps it open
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
      // R3: and under it, the three provinces at the head and at the tail (explorer_provs), «Ver la clasificación» (the 52 in
      // the Explorer, ordered by it) and «Verlo como lente» when there is one. The pointer can go from the chip into it
      const exP = DATA.exP && DATA.exP.cols ? DATA.exP : null;
      const fmtF = (f, v) => { const u = ((exP.fields || {})[f] || {}).unit; return u === "%" || u === "M€" ? U.fmt(v, u) : U.fmt(v); };
      function extraHTML(it) {
        let html = "";
        const col = exP && it.f && exP.cols[it.f];
        const rows = col ? exP.cols.code.map((c, i) => i).filter((i) => typeof col[i] === "number").sort((a, b) => col[b] - col[a]) : [];
        if (rows.length >= 6) {
          const li = (i, r) => `<li><span class="tt-n">${r}. ${U.esc(exP.cols.name[i])}</span><span class="tt-v">${U.esc(fmtF(it.f, col[i]))}</span></li>`;
          html += `<div class="tt-rank"><div><span class="tt-h">Más ${U.esc(it.lbl)}</span><ol>${rows.slice(0, 3).map((i, r) => li(i, r + 1)).join("")}</ol></div>` +
            `<div><span class="tt-h">Menos ${U.esc(it.lbl)}</span><ol>${rows.slice(-3).map((i, r) => li(i, rows.length - 2 + r)).join("")}</ol></div></div>`;
        }
        const lens = it.lens && S.lenses.find((l) => l.key === it.lens);
        const acts = (rows.length && T.explorer && T.explorer.show ? `<button type="button" class="tt-btn" data-act="rank">📊 Ver la clasificación de las ${rows.length}</button>` : "") +
          (lens ? `<button type="button" class="tt-btn" data-act="lens">🗺️ Verlo como lente: ${U.esc(lens.label)}</button>` : "");
        return html + (acts ? `<div class="tt-acts">${acts}</div>` : "");
      }
      let openK = null, pinned = false, hideT = 0;
      function show(chip) {
        const it = byK[chip.dataset.k];
        clearTimeout(hideT);
        openK = it.k;
        tip.innerHTML = it.tip + extraHTML(it);
        tip.hidden = false;
        const t = tb.getBoundingClientRect(), r = chip.getBoundingClientRect();
        const left = Math.max(8, Math.min(r.left - t.left, t.width - tip.offsetWidth - 8));
        tip.style.left = left + "px";
        tip.style.top = (r.bottom - t.top + 6) + "px";
      }
      function hide() { clearTimeout(hideT); tip.hidden = true; openK = null; pinned = false; }
      // a mouse on its way from the chip to the tip crosses a 6 px gap: give it a moment
      const hideSoon = () => { clearTimeout(hideT); hideT = setTimeout(() => { if (!pinned) hide(); }, 160); };
      const chipOf = () => openK && bar.querySelector(`.tesoro-chip[data-k="${openK}"]`);
      bar.querySelectorAll(".tesoro-chip").forEach((chip) => {
        chip.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && !pinned) show(chip); });
        chip.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pinned) hideSoon(); });
        chip.addEventListener("click", () => {
          if (openK === chip.dataset.k && pinned) { hide(); return; }
          show(chip); pinned = true;
        });
        // focus going into the tip keeps it open
        chip.addEventListener("blur", (e) => { if (openK === chip.dataset.k && !(e.relatedTarget && tip.contains(e.relatedTarget))) hide(); });
        // keyboard: Tab from an open chip goes into its buttons
        chip.addEventListener("keydown", (e) => {
          const first = !tip.hidden && openK === chip.dataset.k && tip.querySelector(".tt-btn");
          if (e.key === "Tab" && !e.shiftKey && first) { e.preventDefault(); pinned = true; first.focus(); }
        });
      });
      tip.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") clearTimeout(hideT); });
      tip.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pinned) hideSoon(); });
      tip.addEventListener("focusout", (e) => { const to = e.relatedTarget; if (!tip.hidden && !(to && (tip.contains(to) || to === chipOf()))) hide(); });
      tip.addEventListener("click", (e) => {
        const btn = e.target.closest(".tt-btn"), it = openK && byK[openK];
        if (!btn || !it) return;
        hide();
        if (btn.dataset.act === "rank") T.explorer.show({ ds: "provs", x: it.vs, y: it.f });
        else if (btn.dataset.act === "lens") { A.setLens(it.lens); A.toast("Lente: " + S.lens.label); if (A.hideWelcome) A.hideWelcome(); }
      });
      // Esc (before the global Escape layers) and a tap anywhere else close it
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !tip.hidden) {
          e.stopImmediatePropagation();
          const back = tip.contains(document.activeElement) && chipOf();
          hide();
          if (back) back.focus();
        }
      }, true);
      document.addEventListener("pointerdown", (e) => {
        if (!tip.hidden && !e.target.closest(".tesoro-chip, .tesoro-tip")) hide();
      }, true);
      setMode(mode);
      if (U.rove) U.rove(bar, ".tesoro-chip, .yield-chip, .tesoro-toggle"); // one Tab stop for the whole row, arrows inside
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
