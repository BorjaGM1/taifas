/* TAIFAS — UI: inspector (hex under the pointer; desktop click pins it) and the «catalejo» (#mapTip: what is under
 * the mouse and what a click will do). Also renders the city and wonder badges. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  // the same words as the placeholder in index.html
  const EMPTY = "Pasa el ratón por el mapa y el catalejo te dirá qué hay. Haz clic en una casilla para fijarla aquí.";
  const EMPTY_TOUCH = "Toca una casilla para inspeccionarla.";
  // no mouse at all (phones, and tablets wide enough for the desktop layout): no catalejo, no «pasa el ratón»
  const touchOnly = () => !!(window.matchMedia && window.matchMedia("(hover: none)").matches);
  (T.ui = T.ui || {}).inspector = function (A) {
    const { S, cols, enums, provNames, ccaaNames, cityById, wonderById } = A;
    const howYields = (A.DATA && A.DATA.meta && A.DATA.meta.howYields) || {};
    // desktop: the Inspector starts folded to its header (the catalejo answers the hover); quiet, so the map's
    // first fit (app.js: updateFitRect, then M.init) already gets its width
    if (!U.isMobile() && A.setCollapsed) A.setCollapsed("inspector", true, true);
    const folded = () => $("inspector").classList.contains("collapsed");
    let autoOpen = false; // the Inspector was unfolded by pin(), not by the user
    /** code of the province sheet on screen, or null (S.provId from ui/province.js when it has it) */
    function openProv() {
      if (S.provId != null) return String(S.provId);
      const cv = $("cityView"), pv = !cv.hidden && cv.querySelector(".pv[data-prov]");
      return pv ? pv.dataset.prov : null;
    }
    /** desktop: the Inspector is unfolded and on screen (a ficha or the advisor column hide it: style.css) */
    const inspShown = () => !folded() && $("inspector").offsetWidth > 0;
    /** what a desktop click on land hex i does (the catalejo says it, the click does it):
     * city: open its city · drill: the taifa's ficha is open, show the hex itself in the Inspector · pin / unpin: the
     * Inspector is on screen, the hex goes there (its badge opens the ficha) · prov: the ficha of the taifa */
    function landAction(i) {
      const cid = cols.city && cols.city[i];
      if (cid && cityById.has(cid)) return "city";
      if (openProv() === String(cols.prov[i])) return "drill";
      if (inspShown()) return S.pinned === i ? "unpin" : "pin";
      return "prov";
    }
    /** desktop, before the Inspector shows a hex (a wonder, the drill): what hides it goes, the ficha and the advisor
     * column (style.css). A view the ficha flew to stays, as the user's: flying back would lose what was just clicked */
    function clearColumn() {
      if (!$("cityView").hidden) {
        if (A.fichaCam && A.fichaCam.held && A.fichaCam.held()) { A.fichaCam.forget(); A.userMoved = true; }
        A.closeCity();
      }
      if ($("advisorPanel").classList.contains("open")) A.closeSheet("advisorPanel");
    }

    function setupInspector() {
      let tipRaf = 0;
      M.on("hover", (i, p, e, same, lab) => {
        updateTip(i, p, e, lab);
        if (T.explorer.isOpen()) T.explorer.hotByCode(i >= 0 ? (T.explorer.dataset() === "provs" ? cols.prov[i] : cols.muni[i]) : null);
        if (U.isMobile()) return;
        if (S.pinned >= 0) return;
        if (folded()) return; // the folded header keeps saying «Inspector»
        if (i !== S.inspHex) { cancelAnimationFrame(tipRaf); tipRaf = requestAnimationFrame(() => renderInspector(i)); }
      });
      $("map").addEventListener("pointerdown", hideTip); // a drag starts (or a click: the action line changes)
      $("map").addEventListener("wheel", hideTip, { passive: true }); // the zoom changes what is under a still mouse: hidden until it moves
      window.addEventListener("resize", () => { mapRect = null; hideTip(); });
      // keys change what is under a still mouse (arrows pan, L changes the lens, Esc unpins) with no hover event: say it again
      window.addEventListener("keydown", () => { if (tipP) requestAnimationFrame(() => { if (tipP) updateTip(M.hexAt(tipP.x, tipP.y), tipP, null, M.hitLabel(tipP.x, tipP.y)); }); });
      if (touchOnly()) renderInspector(-1); // index.html's placeholder speaks of the mouse
      // desktop: a land click pins at once but the province sheet waits a moment, so that a double click only zooms
      let provT = 0, provRun = null, provAt = -1e9, undo = null, freshT = 0;
      M.on("click", (i, lab, p, e) => {
        // a tablet at desktop layout: map.js also emits the second tap of a double tap (it filters only the mouse's);
        // the dblclick right after it undoes the pair, from the state before the first tap
        if (undo && p && e && e.pointerType !== "mouse" && performance.now() - undo.t < 400 && Math.hypot(p.x - undo.x, p.y - undo.y) < 30) return;
        clearTimeout(provT); provT = 0; provAt = -1e9; undo = null; tipKey = null;
        if (lab && lab.kind === "city") { A.openCity(lab.id); return; }
        if (i < 0) {
          if (S.pinned >= 0) unpin(true);
          if (U.isMobile()) A.closeSheet("inspector");
          if (openProv() != null) { A.closeCity(); M.clearHighlight(); } // the sea clears the province sheet too
          return;
        }
        if (U.isMobile()) {
          // a tap on a wonder titles the sheet by the wonder's own municipality, as the desktop does (not by the hex's)
          renderInspector(i, lab && lab.kind === "wonder" ? wonderTarget(wonderById.get(lab.id)) : undefined); M.setSelected(i); A.openSheet("inspector");
          // the second tap of a double tap must reach the same spot of the map (whose dblclick then closes the sheet):
          // for Chrome's double-tap window (300 ms) taps go through the sheet and the map holds still
          const ins = $("inspector");
          ins.classList.add("insp-fresh");
          clearTimeout(freshT);
          freshT = setTimeout(() => {
            freshT = 0;
            ins.classList.remove("insp-fresh");
            if (!ins.classList.contains("open") || S.inspHex !== i) return;
            // the sheet now covers the bottom of the screen: pan (same zoom) only if the hex went under it
            const p = M.screenOf(i), fr = M._fitRect;
            const inX = p.x >= fr.x + 8 && p.x <= fr.x + fr.w - 8, inY = p.y >= fr.y && p.y <= fr.y + fr.h - 16;
            if (!inX || !inY) M.flyTo(cols.x[i], cols.y[i], null, { x: inX ? p.x : fr.x + fr.w / 2, y: inY ? p.y : fr.y + fr.h / 2 });
          }, 350);
          return;
        }
        // desktop (landAction): the marker at once; the Inspector only where it will be seen, never under a sheet
        undo = { pinned: S.pinned, target: S.inspTarget, folded: folded(), adv: $("advisorPanel").classList.contains("open") && S.advisor, t: performance.now(), x: p ? p.x : 0, y: p ? p.y : 0 };
        if (lab && lab.kind === "wonder") {
          // a wonder: shown in the Inspector, so what would cover it goes first (closing the ficha unpins); no province sheet
          const again = S.pinned === i && inspShown();
          clearColumn();
          if (again) unpin(false); else pin(i, wonderTarget(wonderById.get(lab.id)));
          return;
        }
        const act = landAction(i);
        if (act === "unpin") { unpin(false); return; }
        if (act === "pin") { pin(i); return; }
        pin(i, undefined, false);
        if (act === "city") { A.openCity(cols.city[i]); return; }
        // the sheet, or the drill into the hex, waits for a possible second click (Esc in between: nothing)
        const prov = cols.prov[i];
        provRun = () => {
          provT = 0;
          if (S.pinned !== i) return;
          provAt = performance.now();
          if (act === "drill") { clearColumn(); pin(i); } else if (A.openProvince) A.openProvince(prov, i);
        };
        provT = setTimeout(provRun, 150);
      });
      // a second press inside the wait may be a double click: the sheet waits for it to end instead of opening under it
      $("map").addEventListener("pointerdown", () => { if (provT) { clearTimeout(provT); provT = setTimeout(provRun, 250); } });
      // a double click only zooms (map.js): undo what its first click did
      $("map").addEventListener("dblclick", () => {
        if (U.isMobile()) {
          clearTimeout(freshT); freshT = 0; $("inspector").classList.remove("insp-fresh");
          if ($("inspector").classList.contains("open")) A.closeSheet("inspector");
          return;
        }
        const late = !provT && performance.now() - provAt < 700; // the second click came after the wait: leave the map clean
        clearTimeout(provT); provT = 0;
        const u = undo; undo = null;
        if (late) { if (openProv() != null) { A.closeCity(); M.clearHighlight(); } if (S.pinned >= 0) unpin(true); return; }
        if (!u || performance.now() - u.t > 1500) return;
        if (S.pinned !== u.pinned) { if (u.pinned >= 0) pin(u.pinned, u.target, !u.folded); else unpin(true); }
        // a wonder's first click closed the advisor to show it (clearColumn): the double click only zooms, so it comes back
        if (u.adv && !$("advisorPanel").classList.contains("open")) { S.advisor = u.adv; A.renderAdvisorBar(); A.renderAdvisor(); A.openSheet("advisorPanel"); }
      });
      $("inspBody").addEventListener("click", (e) => {
        if (e.target.closest("[data-unpin]")) { unpin(false); return; }
        // a yield cell (tap on phones, click on desktop): its rule under the grid; the same cell again hides it
        const yc = e.target.closest(".yield-cell[data-y]"), note = $("inspBody").querySelector(".yield-note");
        if (!yc || !note) return;
        const again = !note.hidden && note.dataset.y === yc.dataset.y;
        note.hidden = again;
        note.dataset.y = again ? "" : yc.dataset.y;
        note.textContent = again ? "" : yc.getAttribute("aria-label");
      });
    }

    // ---------------------------------------------------------------- catalejo (#mapTip), mouse only
    const tip = $("mapTip");
    let tipKey = null, tipXY = null, tipP = null, tipW = 0, tipH = 0, placeRaf = 0, mapRect = null;
    function hideTip() { tipKey = null; tipP = null; if (!tip.hidden) tip.hidden = true; }
    function placeTip() {
      placeRaf = 0;
      if (tip.hidden || !tipXY) return;
      // below-right of the pointer, flipped when it would leave the window: never under the cursor
      const W = window.innerWidth, H = window.innerHeight;
      let x = tipXY.x + 16, y = tipXY.y + 20;
      if (x + tipW > W - 8) x = tipXY.x - 12 - tipW;
      if (y + tipH > H - 8) y = tipXY.y - 12 - tipH;
      tip.style.transform = `translate(${Math.round(Math.max(8, x))}px, ${Math.round(Math.max(8, y))}px)`;
    }
    function updateTip(i, p, e, lab) {
      if (!p || (e && e.pointerType && e.pointerType !== "mouse") || U.isMobile()) { hideTip(); return; }
      if (lab === undefined) lab = M.hitLabel(p.x, p.y); // map.js without the label argument
      tipP = p;
      const key = [i, lab ? lab.kind + ":" + lab.id : "", S.pinned, S.lens && S.lens.key, openProv(), S.cityId, S.advisor, folded()].join("|");
      if (key !== tipKey) {
        tipKey = key;
        const html = tipHTML(i, lab);
        if (!html) { tip.hidden = true; return; }
        tip.innerHTML = html;
        tip.hidden = false;
        tipW = tip.offsetWidth; tipH = tip.offsetHeight;
      }
      if (tip.hidden) return;
      if (!mapRect) mapRect = $("map").getBoundingClientRect();
      tipXY = { x: mapRect.left + p.x, y: mapRect.top + p.y };
      if (!placeRaf) placeRaf = requestAnimationFrame(placeTip);
    }
    const act = (s) => `<div class="tip-act">${U.esc(s)}</div>`;
    function tipHTML(i, lab) {
      if (lab && lab.kind === "city" && cityById.has(lab.id)) {
        const c = cityById.get(lab.id);
        return `<b>${U.esc(c.name)}</b> · ${U.esc(U.fmt(c.pop))} hab.` + act("Clic: abrir la ciudad") + tipExtra(c.hex);
      }
      if (lab && lab.kind === "wonder" && wonderById.has(lab.id)) {
        const w = wonderById.get(lab.id);
        return `<b>${U.WONDER_ICONS[w.kind] || "★"} ${U.esc(w.name)}</b>` + (w.stat ? `<div class="tip-val">${U.esc(w.stat)}</div>` : "") +
          act(S.pinned === lab.hex && inspShown() ? "Clic: soltar la casilla" : "Clic: verla en el Inspector") + tipExtra(lab.hex);
      }
      if (i < 0) return "";
      const prov = cols.prov[i], pn = provNames[prov] || prov || "";
      const hexMuni = (cols.muniName && cols.muniName[i]) || "Casilla " + i;
      const cid = cols.city && cols.city[i], city = cid && cityById.get(cid);
      // a city placed on a hex that is mostly a neighbour's: named by the city, as the Inspector titles it
      const shared = city && cols.muni && cols.muni[i] !== city.id;
      const l = S.lens;
      let val = "";
      if (l && l.field && cols[l.field]) {
        const v = cols[l.field][i], sc = A.scaleFor ? A.scaleFor(l) : null;
        const txt = v == null ? '<span class="muted">sin dato</span>' : U.esc(sc && sc.type === "cat" ? sc.labelOf(v) : U.fmt(v, unitOf(l)));
        val = `${U.esc(l.label)}: <span class="tip-num">${txt}</span>`;
      } else if (l && !l.field) val = `${U.esc(coverName(i))} · ${U.esc(U.fmt(cols.elev ? cols.elev[i] : null, "m"))}`; // Terreno
      const a = landAction(i);
      const what = a === "city" ? "Clic: abrir " + city.name : a === "drill" ? "Clic: ver la casilla en el Inspector"
        : a === "unpin" ? "Clic: soltar la casilla" : a === "pin" ? "Clic: fijar la casilla" : "Clic: ficha de la taifa de " + pn;
      return `<b>${U.esc(shared ? city.name : hexMuni)}</b>${pn ? " · " + U.esc(pn) : ""}` +
        (shared ? `<div class="tip-sub">Casilla compartida con ${U.esc(hexMuni)}</div>` : "") +
        (val ? `<div class="tip-val">${val}</div>` : "") + act(what) + tipExtra(i);
    }
    /** the lens unit, unless its words are already all in the label («Bares por 10.000 hab: 12», not «… 12 bares/10.000 hab») */
    function unitOf(l) {
      const words = (s) => U.norm(s).match(/[a-zñ]+/g) || [], inLabel = new Set(words(l.label)), uw = words(l.unit);
      return uw.length && !/[€%°]/.test(l.unit) && uw.every((w) => inLabel.has(w)) ? "" : l.unit;
    }
    /** a wonder's own municipality (wonders.json `city`), so the Inspector is titled by it and not by a city badge on the hex */
    function wonderTarget(w) {
      if (!w || !w.city) return undefined;
      const c = cityById.get(w.city), hs = M.data().muniHexes.get(w.city);
      const name = c ? c.name : hs && hs.length && cols.muniName ? cols.muniName[hs[0]] : null;
      return name ? { code: w.city, name } : undefined;
    }
    /** optional line from another module (the advisor, round 2) */
    function tipExtra(i) {
      if (typeof A.tipExtra !== "function") return "";
      let s = null;
      try { s = A.tipExtra(i); } catch (err) { console.warn("[taifas] tipExtra:", err.message); }
      return s ? `<div class="tip-extra">${U.esc(s)}</div>` : "";
    }
    /** desktop: fix the inspector on a hex (target = the municipality the user asked for, if not the hex's own).
     * show = false: a sheet is about to cover it, so only the marker; a folded Inspector stays folded and says «Inspector» */
    function pin(i, target, show) {
      S.pinned = i;
      M.setSelected(i);
      // unfold like its «+»: an untouched map refits to the space left (callers that fly do it after this, into that space)
      if (show !== false && folded()) { A.setCollapsed("inspector", false); autoOpen = true; }
      if (!folded()) renderInspector(i, target);
    }
    function unpin(clear) {
      S.pinned = -1;
      M.setSelected(-1);
      // cleared (sea click, Esc, double click, ficha closed): an Inspector that only the pin unfolded folds back
      if (clear && autoOpen && !U.isMobile() && !folded()) A.setCollapsed("inspector", true);
      if (clear) autoOpen = false;
      if (clear) renderInspector(-1); else renderInspector(S.inspHex, S.inspTarget);
    }
    function terrainName(i) { const t = enums.terrain || []; return t[cols.terrain[i]] || "—"; }
    function coverName(i) { const t = enums.cover || []; return t[cols.cover[i]] || "—"; }
    function lensValueHTML(i) {
      const l = S.lens;
      if (!l || !l.field) return "";
      const v = cols[l.field][i];
      const sc = A.scaleFor(l);
      let txt;
      if (v == null) txt = '<span class="muted">sin dato</span>';
      else if (sc && sc.type === "cat") txt = U.esc(sc.labelOf(v));
      else txt = U.esc(U.fmt(v, l.unit));
      return `<div class="lens-val"><div class="lv-label">${U.esc(l.label)}</div><div class="lv-num">${txt}</div></div>`;
    }
    function renderInspector(i, target) {
      S.inspHex = i;
      S.inspTarget = i >= 0 && target ? target : null;
      const body = $("inspBody");
      $("inspector").classList.toggle("pinned", i >= 0 && S.pinned === i);
      if (i < 0) {
        $("inspTitle").textContent = "Inspector";
        body.innerHTML = `<p class="muted">${U.isMobile() || touchOnly() ? EMPTY_TOUCH : EMPTY}</p>`;
        return;
      }
      const mobile = U.isMobile();
      const prov = cols.prov[i], ccaa = cols.ccaa[i];
      const hexMuni = cols.muniName ? cols.muniName[i] || "Hexágono " + i : "Hexágono " + i;
      const hexCode = cols.muni ? cols.muni[i] : null;
      // a small municipality (searched for, or a city badge) can sit on a hex whose area is mostly a neighbour:
      // title it by what the user asked for and note the neighbour
      const cityHere = cols.city && cols.city[i] && cityById.get(cols.city[i]);
      let title = hexMuni, shared = false;
      if (S.inspTarget && S.inspTarget.code != null && String(S.inspTarget.code) !== String(hexCode)) { title = S.inspTarget.name; shared = true; }
      else if (!S.inspTarget && cityHere && hexCode !== cityHere.id) { title = cityHere.name; shared = true; }
      $("inspTitle").textContent = title;
      const pinChip = S.pinned === i ? '<button type="button" class="pin-chip" data-unpin title="Soltar el inspector">📌 Fijado · clic para soltar</button>' : "";
      const flags = [];
      if (cols.coast && cols.coast[i]) flags.push("🌊 costa");
      if (cols.river && cols.river[i]) flags.push("〰️ río");
      const resI = cols.resource ? cols.resource[i] : null;
      const resName = resI != null ? (enums.resource || [])[resI] : null;
      // each cell says what it is made of (meta.howYields) and that it is a mark out of 12; a tap writes it under the grid
      const yields = U.YIELDS.map((y) => {
        const v = cols[y.key] ? cols[y.key][i] : null, rule = howYields[y.key];
        const t = `${y.label}: ${v == null ? "sin dato" : v + " sobre 12"}${rule ? ". " + rule : ""}`;
        return `<button type="button" class="yield-cell" data-y="${y.key}" title="${U.esc(t)}" aria-label="${U.esc(t)}"><span class="yi" aria-hidden="true">${y.icon}</span><b>${v == null ? "—" : v}</b><small>${y.label}</small></button>`;
      }).join("");
      const yieldsHTML = `<div class="insp-h"${howYields.escala ? ` title="${U.esc(howYields.escala)}"` : ""}>Rendimientos de la casilla · de 0 a 12</div>` +
        `<div class="yield-grid">${yields}</div><div class="yield-note" hidden></div>`;
      let badges = "", ctas = "";
      const cid = cols.city ? cols.city[i] : null;
      if (cid && cityById.has(cid)) {
        const c = cityById.get(cid);
        if (mobile) ctas += `<button type="button" class="btn insp-cta" data-city="${U.esc(cid)}">🏰 Ver la ciudad de ${U.esc(c.name)}</button>`;
        else badges += `<button type="button" class="badge" data-city="${U.esc(cid)}"><span class="bi">🏰</span><span><b>${U.esc(c.name)}</b><small>${c.epithet ? U.esc(c.epithet) + " · " : ""}Ver ciudad →</small></span></button>`;
      }
      const wid = cols.wonder ? cols.wonder[i] : null;
      if (wid && wonderById.has(wid)) {
        const w = wonderById.get(wid);
        badges += `<div class="badge" style="cursor:default"><span class="bi">${U.WONDER_ICONS[w.kind] || "★"}</span><span><b>${U.esc(w.name)}</b><small>Maravilla ${U.esc(w.kind || "")}${w.stat ? " · " + U.esc(w.stat) : ""}${w.rule ? "<br>" + U.esc(w.rule) : ""}</small></span></div>`;
      }
      if (prov && A.openProvince) {
        // phones: the province sheet is one tap away, right under the title (and the city, if any, next to it)
        if (mobile) ctas = `<button type="button" class="btn btn-gold insp-cta" data-prov="${U.esc(prov)}">📜 Ficha de la taifa de ${U.esc(provNames[prov] || prov)}</button>` + ctas;
        else badges += `<button type="button" class="badge" data-prov="${U.esc(prov)}"><span class="bi">📜</span><span><b>Ficha de la provincia</b><small>Taifa de ${U.esc(provNames[prov] || prov)} · Ver ficha →</small></span></button>`;
      }
      body.innerHTML = `<div class="insp-sub">${pinChip}${U.esc(provNames[prov] || prov || "")}${ccaa ? " · " + U.esc(ccaaNames[ccaa] || ccaa) : ""}${shared ? `<br>Hexágono compartido: la mayor parte es término de ${U.esc(hexMuni)}` : ""}</div>` +
        (mobile ? lensValueHTML(i) + (ctas ? `<div class="insp-ctas">${ctas}</div>` : "") + yieldsHTML : yieldsHTML + lensValueHTML(i)) +
        `<dl class="kv"><dt>Terreno</dt><dd>${U.esc(terrainName(i))}</dd><dt>Cubierta</dt><dd>${U.esc(coverName(i))}</dd>` +
        `<dt>Altitud</dt><dd>${U.fmt(cols.elev ? cols.elev[i] : null, "m")}</dd>` +
        (resName ? `<dt>Recurso</dt><dd>${U.RESOURCE_ICONS[resName] || "◆"} ${U.esc(resName)}</dd>` : "") +
        (flags.length ? `<dt>Rasgos</dt><dd>${flags.join(" · ")}</dd>` : "") +
        `<dt>Municipio INE</dt><dd>${U.esc(hexCode || "—")}${hexCode && title !== hexMuni ? ` (${U.esc(hexMuni)})` : ""}</dd></dl>` +
        (badges ? `<div class="badge-row">${badges}</div>` : "");
      body.querySelectorAll("[data-city]").forEach((b) => b.addEventListener("click", () => A.openCity(b.dataset.city)));
      body.querySelectorAll("[data-prov]").forEach((b) => b.addEventListener("click", () => A.openProvince(b.dataset.prov, i)));
    }

    return { setupInspector, pin, unpin, renderInspector };
  };
})(window.T);
