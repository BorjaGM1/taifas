/* TAIFAS — UI: inspector (hex under the pointer; desktop click pins it). Also renders the city and wonder badges. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).inspector = function (A) {
    const { S, cols, enums, provNames, ccaaNames, cityById, wonderById } = A;

    function setupInspector() {
      let tipRaf = 0;
      M.on("hover", (i, p) => {
        if (T.explorer.isOpen()) T.explorer.hotByCode(i >= 0 ? (T.explorer.dataset() === "provs" ? cols.prov[i] : cols.muni[i]) : null);
        if (U.isMobile()) return;
        if (S.pinned >= 0) return;
        if (i !== S.inspHex) { cancelAnimationFrame(tipRaf); tipRaf = requestAnimationFrame(() => renderInspector(i)); }
      });
      M.on("click", (i, lab) => {
        if (lab && lab.kind === "city") { A.openCity(lab.id); return; }
        if (i < 0) {
          if (S.pinned >= 0) unpin(true);
          if (U.isMobile()) A.closeSheet("inspector");
          return;
        }
        if (U.isMobile()) {
          renderInspector(i); M.setSelected(i); A.openSheet("inspector");
          // the sheet now covers the bottom of the screen: pan (same zoom) only if the hex went under it
          const p = M.screenOf(i), fr = M._fitRect;
          const inX = p.x >= fr.x + 8 && p.x <= fr.x + fr.w - 8, inY = p.y >= fr.y && p.y <= fr.y + fr.h - 16;
          if (!inX || !inY) M.flyTo(cols.x[i], cols.y[i], null, { x: inX ? p.x : fr.x + fr.w / 2, y: inY ? p.y : fr.y + fr.h / 2 });
          return;
        }
        // desktop: click pins the inspector to that hex; click again to unpin
        if (S.pinned === i) unpin(false);
        else pin(i);
        const c = cols.city && cols.city[i];
        if (c && cityById.has(c) && lab == null) { /* the city hex itself: open the city view */ A.openCity(c); }
        else if (S.pinned === i && A.openProvince) A.openProvince(cols.prov[i], i); // other land: the province sheet
      });
      $("inspBody").addEventListener("click", (e) => { if (e.target.closest("[data-unpin]")) unpin(false); });
    }
    /** desktop: fix the inspector on a hex (target = the municipality the user asked for, if not the hex's own) */
    function pin(i, target) {
      S.pinned = i;
      M.setSelected(i);
      if ($("inspector").classList.contains("collapsed")) A.setCollapsed("inspector", false);
      renderInspector(i, target);
    }
    function unpin(clear) {
      S.pinned = -1;
      M.setSelected(-1);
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
        body.innerHTML = '<p class="muted">Pasa el ratón (o el dedo) por un hexágono para inspeccionarlo. Clic para fijarlo.</p>';
        return;
      }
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
      const yields = U.YIELDS.map((y) => `<div class="yield-cell" title="${y.label}"><span class="yi">${y.icon}</span><b>${cols[y.key] ? cols[y.key][i] : "—"}</b><small>${y.label}</small></div>`).join("");
      let badges = "";
      const cid = cols.city ? cols.city[i] : null;
      if (cid && cityById.has(cid)) {
        const c = cityById.get(cid);
        badges += `<button type="button" class="badge" data-city="${U.esc(cid)}"><span class="bi">🏰</span><span><b>${U.esc(c.name)}</b><small>${c.epithet ? U.esc(c.epithet) + " · " : ""}Ver ciudad →</small></span></button>`;
      }
      const wid = cols.wonder ? cols.wonder[i] : null;
      if (wid && wonderById.has(wid)) {
        const w = wonderById.get(wid);
        badges += `<div class="badge" style="cursor:default"><span class="bi">${U.WONDER_ICONS[w.kind] || "★"}</span><span><b>${U.esc(w.name)}</b><small>Maravilla ${U.esc(w.kind || "")}${w.stat ? " · " + U.esc(w.stat) : ""}${w.rule ? "<br>" + U.esc(w.rule) : ""}</small></span></div>`;
      }
      if (prov && A.openProvince) badges += `<button type="button" class="badge" data-prov="${U.esc(prov)}"><span class="bi">📜</span><span><b>Ficha de la provincia</b><small>Taifa de ${U.esc(provNames[prov] || prov)} · Ver ficha →</small></span></button>`;
      body.innerHTML = `<div class="insp-sub">${pinChip}${U.esc(provNames[prov] || prov || "")}${ccaa ? " · " + U.esc(ccaaNames[ccaa] || ccaa) : ""}${shared ? `<br>Hexágono compartido: la mayor parte es término de ${U.esc(hexMuni)}` : ""}</div>` +
        `<div class="yield-grid">${yields}</div>` + lensValueHTML(i) +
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
