/* TAIFAS — UI: «Capas» (R3-navegacion-1). The button beside the zoom ones opens a small menu of switches, one per layer the map
 * offers (M.layers() / M.setLayer(); without them, only the resources, through M.toggleResources). The layers switched off travel in
 * the link (k=, app.js) and the R key moves the same state (A.toggleResources). */
"use strict";
(function (T) {
  const M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).layers = function (A) {
    let resOn = true; // without M.layers: the resources, on as map.js starts them
    const full = () => typeof M.layers === "function" && typeof M.setLayer === "function";
    /** [{key, label, on}]: the map's own list, or just the resources */
    function list() {
      if (full()) {
        try { const l = M.layers(); if (Array.isArray(l) && l.length) return l; } catch (e) { console.warn("[taifas] capas:", e.message); }
      }
      return [{ key: "recursos", label: "Recursos", on: resOn }];
    }
    function setLayer(key, on) {
      const l = list().find((x) => x.key === key);
      if (!l || !!l.on === !!on) return;
      if (full()) M.setLayer(key, !!on);
      else if (key === "recursos") resOn = M.toggleResources();
    }
    /** the R key: same state as the menu's switch; returns whether the resources are on now */
    function toggleResources() {
      const on = M.toggleResources();
      if (!full()) resOn = on;
      render();
      return on;
    }
    /** keys of the layers switched off (the link's k=) */
    const layersOff = () => list().filter((l) => !l.on).map((l) => l.key);
    /** from a link: the keys named are switched off, every other layer on (unknown keys are ignored) */
    function applyLayers(off) {
      const set = new Set(off || []);
      list().forEach((l) => setLayer(l.key, !set.has(l.key)));
      render();
    }

    // ---------------------------------------------------------------- the menu
    let menu = null;
    const btn = () => $("btnLayers");
    const layersOpen = () => !!menu && !menu.hidden;
    /** the button tells how many layers are off: a link with k= opens a map with less on it, and nothing else would say so */
    function mark() {
      const b = btn();
      if (!b) return;
      const n = layersOff().length, lab = n ? `Capas del mapa: ${n === 1 ? "1 apagada" : n + " apagadas"}` : "Capas del mapa";
      let badge = b.querySelector(".ly-badge");
      if (n && !badge) { badge = document.createElement("span"); badge.className = "ly-badge"; badge.setAttribute("aria-hidden", "true"); b.appendChild(badge); }
      if (badge) { badge.hidden = !n; badge.textContent = String(n); }
      b.setAttribute("aria-label", lab);
      b.title = lab;
    }
    function render() {
      mark();
      if (!menu || menu.hidden) return;
      const ls = list(), any = ls.some((l) => l.on);
      menu.querySelector(".ly-list").innerHTML = ls.map((l) => `<button type="button" class="ly-item" role="menuitemcheckbox" aria-checked="${l.on ? "true" : "false"}" data-layer="${T.U.esc(l.key)}"><span class="ly-box" aria-hidden="true"></span><span>${T.U.esc(l.label || l.key)}</span></button>`).join("");
      const all = menu.querySelector(".ly-all");
      all.hidden = ls.length < 2;
      all.textContent = any ? "Apagar todas" : "Encender todas";
    }
    /** while open the menu is on top of the panels (body.layers-open: the small map beside it steps aside, r3-navegacion.css)
     * and never over the advisors' dock: where it would cover an avatar (desktop, 1280 px) it rises above the dock */
    function place() {
      menu.style.bottom = "";
      const m = menu.getBoundingClientRect(), bar = $("advisorBar");
      const hit = !!bar && Array.from(bar.querySelectorAll(".adv-btn")).some((a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom;
      });
      if (hit) menu.style.bottom = Math.round($("zoomCtl").getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 8) + "px";
    }
    function openLayers(focusFirst) {
      if (!menu) return;
      menu.hidden = false;
      document.body.classList.add("layers-open");
      btn().setAttribute("aria-expanded", "true");
      render();
      place();
      if (focusFirst) { const f = menu.querySelector(".ly-item"); if (f) f.focus(); }
    }
    function closeLayers(refocus) {
      if (!layersOpen()) return;
      menu.hidden = true;
      document.body.classList.remove("layers-open");
      btn().setAttribute("aria-expanded", "false");
      if (refocus) btn().focus();
    }
    function setupLayers() {
      const b = btn(), zc = $("zoomCtl");
      if (!b || !zc) return;
      menu = document.createElement("div");
      menu.id = "layersMenu";
      menu.className = "layers-menu";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", "Capas del mapa");
      menu.hidden = true;
      menu.innerHTML = `<div class="ly-head">Capas</div><div class="ly-list"></div><button type="button" class="ly-all" role="menuitem"></button><div class="ly-key">Tecla R: recursos</div>`;
      zc.appendChild(menu);
      // a keyboard press on the button (detail 0) puts the focus on the first switch
      b.addEventListener("click", (e) => { if (layersOpen()) closeLayers(); else openLayers(e.detail === 0); });
      menu.addEventListener("click", (e) => {
        const it = e.target.closest(".ly-item");
        if (it) {
          const key = it.dataset.layer;
          setLayer(key, it.getAttribute("aria-checked") !== "true");
          render();
          // the list was redrawn: a keyboard user stays on the same switch
          if (e.detail === 0) { const again = Array.from(menu.querySelectorAll(".ly-item")).find((x) => x.dataset.layer === key); if (again) again.focus(); }
          return;
        }
        if (e.target.closest(".ly-all")) { const on = !list().some((l) => l.on); list().forEach((l) => setLayer(l.key, on)); render(); }
      });
      // as a menu: ↑ / ↓ (Inicio / Fin) go from switch to switch (the map does not pan meanwhile); Tab out of it closes it
      menu.addEventListener("keydown", (e) => {
        // Tab leaves it closed, as if it sat right after its button: on to «+», or back to the button with Mayús
        if (e.key === "Tab") { e.preventDefault(); closeLayers(); const next = b.nextElementSibling; (!e.shiftKey && next ? next : b).focus(); return; }
        const items = Array.from(menu.querySelectorAll(".ly-item, .ly-all:not([hidden])")), i = items.indexOf(document.activeElement), last = items.length - 1;
        const j = e.key === "ArrowDown" ? (i < 0 || i === last ? 0 : i + 1) : e.key === "ArrowUp" ? (i <= 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
        if (j < 0 || !items.length) return;
        e.preventDefault();
        items[j].focus();
      });
      menu.addEventListener("focusout", (e) => {
        const to = e.relatedTarget;
        if (to && !menu.contains(to) && !b.contains(to)) closeLayers();
      });
      window.addEventListener("resize", () => { if (layersOpen()) place(); });
      mark();
      // anywhere else closes it: a button or a panel does its own thing too, while a touch on the map only closes the menu
      // (no city or inspector opened by the finger that was just putting it away)
      document.addEventListener("pointerdown", (e) => {
        if (!layersOpen() || menu.contains(e.target) || b.contains(e.target)) return;
        closeLayers();
        if (e.target === $("map")) e.stopPropagation();
      }, true);
    }

    return { setupLayers, layersOff, applyLayers, toggleResources, layersOpen, closeLayers };
  };
})(window.T);
