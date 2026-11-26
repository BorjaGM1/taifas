/* TAIFAS — UI: advisors (the dock of advisor buttons and the advisor panel; items fly the map to what they mention). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).advisors = function (A) {
    const { S, DATA, cityById } = A;

    function setupAdvisors() {
      renderAdvisorBar();
      const pick = (e) => {
        const b = e.target.closest(".adv-btn");
        if (!b) return;
        const k = b.dataset.k;
        if (S.advisor === k && !U.isMobile()) { A.closeSheet("advisorPanel"); return; }
        S.advisor = k;
        renderAdvisorBar();
        renderAdvisor();
        A.openSheet("advisorPanel");
      };
      $("advisorBar").addEventListener("click", pick);
      // a narrow dock (city view open) scrolls sideways: fade the edge that has more advisors behind it
      const bar = $("advisorBar");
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
      const follow = (li) => {
        const a = DATA.advisors.find((x) => x.key === S.advisor);
        const it = a && a.items[+li.dataset.i];
        if (!it) return;
        if (U.isMobile()) { $("advisorPanel").classList.remove("open"); A.updateFitRect(); }
        if (it.prov && A.provHexList(it.prov).length) {
          // a province-level fact: light up the whole province
          const list = A.provHexList(it.prov);
          M.setHighlight(list, true);
          A.flyToList(list, 20);
        } else if (it.city && cityById.has(it.city)) {
          const c = cityById.get(it.city);
          A.highlightMuni(c.id, c.hex);
          if (!U.isMobile()) A.pin(c.hex, { code: c.id, name: c.name });
          A.flyToHex(c.hex, 20);
        } else if (it.hex != null) {
          A.focusHex(it.hex, { hexPx: 20 });
        }
      };
      $("advBody").addEventListener("click", (e) => { const li = e.target.closest("li.link"); if (li) follow(li); });
      $("advBody").addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const li = e.target.closest("li.link");
        if (li) { e.preventDefault(); follow(li); }
      });
    }
    function renderAdvisorBar() {
      const html = DATA.advisors.map((a) => `<button type="button" class="adv-btn${S.advisor === a.key ? " on" : ""}" data-k="${U.esc(a.key)}" title="${U.esc(a.name)} — ${U.esc(a.role || "")}"><span class="av">${U.esc(a.avatar || "🙂")}</span><span class="an">${U.esc(a.shortName || a.name)}</span></button>`).join("");
      $("advisorBar").innerHTML = html;
      $("advPicker").innerHTML = html;
      if (!DATA.advisors.length) $("advisorBar").hidden = true;
    }
    function renderAdvisor() {
      const a = DATA.advisors.find((x) => x.key === S.advisor);
      if (!a) {
        $("advTitle").textContent = "Consejo de asesores";
        $("advBody").innerHTML = `<p class="muted">Elige a un asesor. Todos tienen opinión; algunos incluso datos.</p>`;
        return;
      }
      $("advTitle").textContent = `${a.avatar || ""} ${a.name}`;
      $("advBody").innerHTML = `<div class="adv-role">${U.esc(a.role || "")}</div><div class="adv-quote">«${U.esc(a.quote || "")}»</div>` +
        `<ul class="adv-items">${(a.items || []).map((it, k) => {
          const link = it.prov || it.city || it.hex != null;
          return `<li class="${link ? "link" : ""}" data-i="${k}"${link ? ' tabindex="0" role="button"' : ""}>${link ? '<span class="go">ver en el mapa →</span>' : ""}${U.esc(it.text)}</li>`;
        }).join("")}</ul>`;
      $("advisorPanel").scrollTop = 0;
      $("advBody").scrollTop = 0;
    }

    return { setupAdvisors, renderAdvisorBar, renderAdvisor };
  };
})(window.T);
