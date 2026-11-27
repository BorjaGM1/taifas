/* TAIFAS — UI: help modal («?»: how to read the map, keyboard shortcuts, share link, yields, sources, disclaimers). */
"use strict";
(function (T) {
  const U = T.U;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).help = function (A) {
    const { DATA } = A;

    let modalReturn = null;
    /** section "keys" scrolls to the shortcut sheet (opened with the «?» key); a click passes an event: top */
    function openModal(section) {
      modalReturn = document.activeElement;
      renderAbout();
      $("modal").hidden = false;
      const card = $("modal").querySelector(".modal-card"), sec = section === "keys" && $("chuleta");
      card.scrollTop = 0;
      if (sec) card.scrollTop = sec.getBoundingClientRect().top - card.getBoundingClientRect().top - 12;
      const x = $("modal").querySelector(".modal-x");
      if (x) x.focus({ preventScroll: true });
    }
    function closeModal() {
      $("modal").hidden = true;
      if (modalReturn && modalReturn.focus && document.contains(modalReturn)) modalReturn.focus();
      modalReturn = null;
    }
    function setupAbout() {
      $("btnAbout").addEventListener("click", openModal);
      $("modal").addEventListener("click", (e) => { if (e.target === $("modal")) closeModal(); });
      $("aboutBody").addEventListener("click", (e) => { if (e.target.closest("#btnShare")) copyLink(); });
      // keep Tab inside the dialog while it is open
      $("modal").addEventListener("keydown", (e) => {
        if (e.key !== "Tab") return;
        const f = Array.from($("modal").querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.disabled && x.offsetParent !== null);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
        else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
      });
    }
    // ---- «Copiar enlace del reino». Inside claude.ai the page runs in a sandboxed frame: the address bar never shows
    // the hash and the clipboard may be blocked, so the link is also shown in a selectable field. Never throws.
    function copyLink() {
      const out = $("shareOut"), field = $("shareField"), note = $("shareNote");
      let url = "", framed = true;
      try { url = A.shareURL ? A.shareURL() : location.href; } catch (e) { url = location.href; }
      try { framed = window.top !== window; } catch (e) { /* cross-origin parent: framed */ }
      const show = (msg) => { field.value = url; note.textContent = msg; out.hidden = false; field.focus(); field.select(); };
      const legacy = () => { try { show(""); return document.execCommand("copy"); } catch (e) { return false; } };
      // the note sits under the field (a toast would hide behind the modal)
      const done = (ok) => show(framed
        ? (ok ? "Copiado. Ojo: el mapa vive dentro de claude.ai y su barra de direcciones no cambia; la vista va en la parte desde «#»." :
                "El mapa vive dentro de claude.ai y aquí no se puede copiar solo. Selecciona y copia a mano; la vista va en la parte desde «#».")
        : (ok ? "Copiado. Pégalo donde quieras presumir de taifa." : "El navegador no deja copiar solo. Selecciona y copia a mano."));
      let p = null;
      try { if (navigator.clipboard && navigator.clipboard.writeText) p = navigator.clipboard.writeText(url); } catch (e) { p = null; }
      if (p && p.then) p.then(() => done(true), () => done(legacy()));
      else done(legacy());
    }
    const kbd = (keys) => keys.map((k) => `<kbd>${U.esc(k)}</kbd>`).join(" ");
    const SHORTCUTS = [
      [["W", "A", "S", "D"], "o las flechas: mover el mapa"], [["+", "−"], "acercar / alejar"], [["0"], "volver a ver toda España (también Inicio, como ⌂)"],
      [["L"], "siguiente lente"], [["⇧", "L"], "lente anterior"], [["R"], "mostrar / ocultar recursos"],
      [["/"], "buscar municipio (también ⌘K o Ctrl+K)"], [["?"], "esta chuleta"], [["Esc"], "cerrar lo de encima, capa a capa"],
    ];
    function renderAbout() {
      const m = DATA.meta || {};
      const src = (m.sources || []).map((s) => `<li><b>${U.esc(s.name)}</b> — ${U.esc(s.publisher || "")}${s.year ? " (" + U.esc(s.year) + ")" : ""}${s.license ? ` · <small>${U.esc(s.license)}</small>` : ""}${s.url ? ` · <a href="${U.esc(s.url)}" target="_blank" rel="noopener noreferrer">enlace</a>` : ""}</li>`).join("");
      const counts = m.counts ? Object.entries(m.counts).map(([k, v]) => `${U.esc(k)}: <b>${U.fmt(v)}</b>`).join(" · ") : "";
      $("aboutBody").innerHTML = `<div class="about"><h2 id="aboutTitle">${U.esc(m.title || "TAIFAS")}</h2><div class="about-sub">${U.esc(m.subtitle || "España en hexágonos")}</div>` +
        `<div class="share-row"><button class="btn btn-small btn-gold" id="btnShare" type="button">🔗 Copiar enlace del reino</button>` +
        `<span class="muted">Guarda la lente, la ciudad abierta y lo que estás mirando.</span>` +
        `<div id="shareOut" class="share-out" hidden><input id="shareField" type="text" readonly aria-label="Enlace del reino" spellcheck="false"><small id="shareNote"></small></div></div>` +
        `<p>Un mapa de estrategia por turnos… sin turnos. Cada hexágono mide 10 km de lado a lado y está pintado con <b>datos públicos reales</b>, traducidos al idioma de los juegos de conquistar el mundo. Los números son de verdad; el tono, medio en broma.</p>` +
        `<h3>Cómo leer el mapa</h3><ul>` +
        `<li><b>Arrastra</b> para moverte, <b>rueda</b> o <b>pellizca</b> para hacer zoom. A más zoom, más ciudades, recursos y relieve.</li>` +
        `<li><b>Lentes</b>: recolorean los hexágonos con un dato (renta, siesta, bares…). La leyenda explica la escala; el rayado gris es «sin dato».</li>` +
        `<li><b>Pasa el ratón</b> (o toca) un hexágono para ver su municipio, terreno y rendimientos. Clic en una ciudad para abrir su <b>Vista de ciudad</b>.</li>` +
        `<li>Los <b>asesores</b> te cuentan cosas del reino; clic en sus avisos para volar allí.</li>` +
        `<li>El <b>Explorador</b> (📊) cruza dos variables para municipios o provincias, con tabla y gráfico enlazados al mapa.</li>` +
        `<li>Canarias va en su recuadro aparte, como en el mapa del tiempo. Portugal y Francia no están en la rejilla: allí hay dragones y franceses, respectivamente.</li></ul>` +
        `<h3 id="chuleta">Chuleta del general</h3><p class="muted chuleta-sub">Para mandar con el teclado, como en los buenos tiempos.</p>` +
        `<dl class="chuleta">${SHORTCUTS.map(([k, d]) => `<dt>${kbd(k)}</dt><dd>${U.esc(d)}</dd>`).join("")}</dl>` +
        `<h3>Rendimientos</h3><div class="yield-legend">${U.YIELDS.map((y) => `<span>${y.icon} ${y.label}</span>`).join("")}</div>` +
        `<p class="muted" style="font-size:14px">Valores enteros 0–12 por hexágono, derivados de los datos reales listados abajo. Son una traducción lúdica para leer el mapa como un juego, no un indicador oficial.</p>` +
        (m.howYields ? `<details><summary>Cómo se calcula cada rendimiento</summary><ul>${Object.entries(m.howYields).map(([k, v]) => `<li>${U.esc(v)}</li>`).join("")}</ul></details>` : "") +
        (m.resourceRules ? `<details><summary>Cuándo un hexágono tiene un recurso</summary><ul>${Object.entries(m.resourceRules).map(([k, v]) => `<li>${U.RESOURCE_ICONS[k] || "◆"} <b>${U.esc(k)}</b>: ${U.esc(v)}</li>`).join("")}</ul></details>` : "") +
        (src ? `<h3>Fuentes</h3><ul class="src-list">${src}</ul>` : "") +
        ((m.disclaimers || []).length ? `<h3>Avisos</h3><ul>${m.disclaimers.map((d) => `<li>${U.esc(d)}</li>`).join("")}</ul>` : "") +
        ((m.jokes || []).length ? `<h3>Notas del cronista</h3><ul>${m.jokes.map((d) => `<li>${U.esc(d)}</li>`).join("")}</ul>` : "") +
        (counts || m.built ? `<p class="muted" style="font-size:13px">${counts}${m.built ? ` · generado ${U.esc(m.built)}` : ""}</p>` : "") +
        `</div>`;
    }

    return { setupAbout, openModal, closeModal };
  };
})(window.T);
