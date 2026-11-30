/* TAIFAS — UI: «Compartir». The top-bar button and its small menu: copy the link (its field always in view, with a note that
 * says what to do with it inside a frame), the «Postal del reino», and a box to paste a link received (A.applyLink, app.js).
 * The postcard is a 1600×900 image composed from the map canvas on screen, cropped around the free area (map.js draws
 * nothing for it), with a parchment frame and a cartouche of our own: crest and name, the lens with its ramp and its
 * ends, the selection and the lens's real source. It opens in a viewer with «Descargar» and «Copiar imagen», which say
 * so when the browser or the frame does not allow them. No figure here that is not in the data. */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).share = function (A) {
    const { S, DATA } = A;
    let menu = null, btn = null, viewer = null, postal = null, viewerReturn = null;

    const framed = () => { try { return window.top !== window; } catch (e) { return true; } };
    /** a permissions-policy feature this document may use (unknown: yes); asking for a blocked one logs a violation */
    const allowed = (f) => {
      const pp = document.permissionsPolicy || document.featurePolicy;
      try { return !pp || !pp.allowsFeature || pp.allowsFeature(f); } catch (e) { return true; }
    };

    // ---------------------------------------------------------------- menu
    function buildMenu() {
      menu = document.createElement("div");
      menu.id = "shareMenu";
      menu.className = "share-menu";
      menu.hidden = true;
      menu.setAttribute("role", "dialog");
      menu.setAttribute("aria-labelledby", "shareTitle");
      menu.innerHTML = `<div class="sh-head"><h2 class="sh-title" id="shareTitle">Compartir el reino</h2>` +
        `<button class="btn-x" type="button" data-sh="close" aria-label="Cerrar">×</button></div>` +
        `<button class="btn btn-gold sh-copy" type="button" data-sh="copy">🔗 Copiar enlace del reino</button>` +
        `<input id="shareLink" class="sh-field" type="text" readonly aria-label="Enlace del reino" spellcheck="false">` +
        `<p id="shareLinkNote" class="sh-note"></p>` +
        `<button class="btn sh-postal" type="button" data-sh="postal"><span class="wi" aria-hidden="true">🖼️</span>` +
        `<span><b>Postal del reino</b><small>Imagen de 1600 × 900: mapa, lente, escala y fuente</small></span></button>` +
        // phones (r2-compartir.css): the paste box waits folded behind this line, so the menu leaves the map in view
        `<button class="sh-more" type="button" data-sh="more" aria-expanded="false" aria-controls="sharePaste">¿Te han pasado un enlace? Pégalo aquí</button>` +
        `<label class="sh-label" for="sharePaste">¿Te han pasado un enlace? Pégalo aquí</label>` +
        `<div class="sh-paste"><input id="sharePaste" class="sh-field" type="text" autocomplete="off" spellcheck="false" enterkeyhint="go" placeholder="…#l=bares&amp;c=41091">` +
        `<button class="btn btn-small" type="button" data-sh="apply">Ir</button></div>` +
        `<p id="sharePasteNote" class="sh-note">Vale el enlace entero o solo la parte desde «#».</p>`;
      $("topbar").appendChild(menu);
      menu.addEventListener("click", (e) => {
        const b = e.target.closest("[data-sh]");
        if (!b) return;
        const k = b.dataset.sh;
        if (k === "close") closeShareMenu(true);
        else if (k === "copy") copyLink();
        else if (k === "postal") openPostal();
        else if (k === "apply") applyPasted($("sharePaste").value, false);
        else if (k === "more") { menu.classList.add("paste-open"); b.setAttribute("aria-expanded", "true"); $("sharePaste").focus({ preventScroll: true }); placeMenu(); }
      });
      const paste = $("sharePaste");
      paste.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); applyPasted(paste.value, false); } });
      // pasting is the whole gesture: applied as soon as the text is in (a text that is not a link just gets the note);
      // what is pasted replaces what the box held, so a link pasted after a rejected text is not stuck onto it
      paste.addEventListener("paste", (e) => {
        const t = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
        if (t) { e.preventDefault(); paste.value = t; }
        setTimeout(() => applyPasted(paste.value, true), 0);
      });
    }
    const linkNote = () => framed()
      ? "Aquí dentro la barra de direcciones no cambia: el enlace es este trozo que empieza por «#». Quien lo reciba, que lo pegue abajo, en «¿Te han pasado un enlace?»."
      : "Guarda la lente, la ciudad o la taifa abierta y lo que estás mirando.";
    function refreshLink() {
      let url = "";
      try { url = A.shareURL ? A.shareURL() : location.href; } catch (e) { url = location.href; }
      // inside a frame the address before «#» is the frame's own and opens nothing for anyone else: give only what the paste box takes
      if (framed() && url.indexOf("#") > 0) url = url.slice(url.indexOf("#"));
      const f = $("shareLink");
      f.value = url;
      f.scrollLeft = f.scrollWidth; // the part that matters, from «#», is the end of it
      return url;
    }
    function placeMenu() {
      if (!menu || menu.hidden) return;
      const t = $("topbar").getBoundingClientRect(), r = btn.getBoundingClientRect(), w = menu.offsetWidth;
      menu.style.left = Math.round(Math.max(16 - t.left, Math.min(r.right - t.left - w, window.innerWidth - t.left - w - 16))) + "px";
      menu.style.top = Math.round(r.bottom - t.top + 8) + "px";
      menu.style.maxHeight = Math.max(160, Math.round(window.innerHeight - r.bottom - 16)) + "px";
    }
    function openShareMenu() {
      if (!menu) return;
      if (A.hideWelcome) A.hideWelcome();
      menu.hidden = false;
      menu.classList.remove("paste-open", "said");
      menu.querySelector("[data-sh=more]").setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-expanded", "true");
      refreshLink();
      $("shareLinkNote").textContent = linkNote();
      $("sharePasteNote").textContent = "Vale el enlace entero o solo la parte desde «#».";
      $("sharePasteNote").classList.remove("bad");
      placeMenu();
      menu.querySelector("[data-sh=copy]").focus({ preventScroll: true });
    }
    function closeShareMenu(refocus) {
      if (!menu || menu.hidden) return;
      const inside = menu.contains(document.activeElement);
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      if (inside || refocus === true) btn.focus({ preventScroll: true });
    }
    // ---- «Copiar enlace del reino». The old way first (it works inside a sandboxed frame and never asks for a blocked
    // permission); the clipboard API only when it fails. The field stays filled and selected either way.
    function copyLink() {
      const field = $("shareLink"), url = refreshLink(), out = framed();
      field.focus({ preventScroll: true });
      field.select();
      field.scrollLeft = field.scrollWidth;
      const done = (ok) => {
        menu.classList.add("said"); // phones show the note once it has something to say
        $("shareLinkNote").textContent = out
          ? (ok ? "Copiado. El mapa va dentro de un marco y su barra de direcciones no cambia: quien lo reciba, que abra Compartir y lo pegue en «¿Te han pasado un enlace?»."
                : "Este marco no deja copiar solo: selecciona el enlace y cópialo a mano. Quien lo reciba, que lo pegue en Compartir → «¿Te han pasado un enlace?».")
          : (ok ? "Copiado. Pégalo donde quieras presumir de taifa." : "El navegador no deja copiar solo. Selecciona el enlace y cópialo a mano.");
      };
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      if (ok) return done(true);
      let p = null;
      try { if (navigator.clipboard && navigator.clipboard.writeText && allowed("clipboard-write")) p = navigator.clipboard.writeText(url); } catch (e) { p = null; }
      if (p && p.then) p.then(() => done(true), () => done(false)); else done(false);
    }
    function applyPasted(text, fromPaste) {
      const note = $("sharePasteNote");
      if (!String(text || "").trim()) return;
      let ok = false;
      try { ok = !!(A.applyLink && A.applyLink(text)); } catch (e) { ok = false; }
      if (!ok) {
        note.textContent = "Eso no trae nada del reino: un enlace de TAIFAS lleva algo como #l=bares&c=41091.";
        note.classList.add("bad");
        if (!fromPaste) $("sharePaste").select();
        return;
      }
      $("sharePaste").value = "";
      closeShareMenu();
      const t = document.title.replace(/\s·\sTAIFAS$/, "");
      A.toast(/^TAIFAS/.test(t) ? "Enlace aplicado: el reino entero, en Terreno." : "Enlace aplicado: " + t + ".");
    }

    // ---------------------------------------------------------------- the postcard
    const PW = 1600, PH = 900, INK = "#2b2117", INK2 = "#5b4631", RED = "#7e2a1b";
    const F_SC = '"IM Fell English SC", "IM Fell English", Georgia, serif', F_I = '"IM Fell English", Georgia, serif';
    const F_ASC = '"Alegreya Sans SC", "Alegreya Sans", system-ui, sans-serif', F_A = '"Alegreya Sans", system-ui, sans-serif';
    const CREST_OUT = "M20 2 L37 11.5 V34.5 L20 44 L3 34.5 V11.5 Z", CREST_IN = "M20 10 L30 15.7 V30.3 L20 36 L10 30.3 V15.7 Z";
    function fontsReady() {
      if (!document.fonts || !document.fonts.load) return Promise.resolve();
      const specs = [`60px ${F_SC}`, `italic 26px ${F_I}`, `34px ${F_I}`, `700 17px ${F_ASC}`, `18px ${F_A}`, `700 18px ${F_A}`];
      return Promise.race([Promise.all(specs.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 1500))]);
    }
    const spacing = (g, px) => { if ("letterSpacing" in g) g.letterSpacing = px + "px"; };
    function wrap(g, text, maxW) {
      const lines = [];
      let cur = "";
      String(text || "").split(/\s+/).filter(Boolean).forEach((w) => {
        const t = cur ? cur + " " + w : w;
        if (cur && g.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
      });
      if (cur) lines.push(cur);
      return lines;
    }
    /** at most n lines: the last one shortened with «…» if the text goes on */
    function lines(g, text, maxW, n) {
      const l = wrap(g, text, maxW);
      if (l.length <= n) return l;
      const out = l.slice(0, n);
      let last = out[n - 1] + " " + l.slice(n).join(" ");
      while (last.length > 1 && g.measureText(last + "…").width > maxW) last = last.slice(0, -1);
      out[n - 1] = last.trimEnd() + "…";
      return out;
    }
    function crest(g, x, y, k, color) {
      g.save();
      g.translate(x, y); g.scale(k, k);
      g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2.4; g.lineJoin = "round";
      g.stroke(new Path2D(CREST_OUT));
      g.globalAlpha = 0.35; g.fill(new Path2D(CREST_IN)); g.globalAlpha = 1;
      g.beginPath(); g.arc(20, 23, 3.4, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    function kicker(g, text, x, y) {
      g.save();
      g.font = `700 17px ${F_ASC}`; g.fillStyle = RED; g.textAlign = "left"; spacing(g, 3);
      g.fillText(text.toUpperCase(), x, y);
      g.restore();
    }
    /** the short unit both ends carry, as in the legend (ui/legend.js): «€/persona» → «€», «%», «m», «hab/km²» */
    function endUnit(u) {
      u = String(u || "");
      const m = u.match(/^(€|%|km|mm|ha|h)[\s/]/);
      if (m) return m[1];
      return u.length <= 8 && !/\s/.test(u) && u !== "año" ? u : "";
    }
    /** screen box of a list of hexes, grown by m px */
    function hexBox(list, m) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      list.forEach((i) => { const p = M.screenOf(i); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
      return { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
    }
    /** the part of the canvas for a window of that shape: the free area of the map (M.fitRect) cut down to the land on
     * screen (a gap much wider than Spain, as above the explorer, is mostly sea), grown to the window's shape with the map
     * the canvas has around it, and at least outW / 1.6 px wide (a tiny gap is not blown up: more map around instead).
     * Where the canvas runs out (a phone), the other side goes back to the window's shape as far as it can without cutting
     * the open sheet's hexes (or, with none, the land): a crop of another shape still left is given a window of its own */
    function mapCrop(aspect, outW) {
      const cv = $("map"), { W, H } = M.size(), k = cv.width / W, fr = M.fitRect(), v = M.view, d = M.data(), bb = d.bbox;
      const land = { x0: bb[0] * v.s + v.ox - 12, y0: bb[1] * v.s + v.oy - 12, x1: bb[2] * v.s + v.ox + 12, y1: bb[3] * v.s + v.oy + 12 };
      const cut = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
      const ok = (r) => r.x1 - r.x0 > 40 && r.y1 - r.y0 > 40;
      const free = cut({ x0: fr.x, y0: fr.y, x1: fr.x + fr.w, y1: fr.y + fr.h }, { x0: 0, y0: 0, x1: W, y1: H });
      const base = ok(cut(free, land)) ? cut(free, land) : free;
      const c = S.cityId && A.cityById.get(S.cityId);
      const sel = c ? d.muniHexes.get(c.id) || (c.hex != null && c.hex >= 0 ? [c.hex] : []) : S.provId && A.provHexList ? A.provHexList(S.provId) : [];
      const keep = sel.length && ok(cut(base, hexBox(sel, M.hexPx() * 3))) ? cut(base, hexBox(sel, M.hexPx() * 3)) : base;
      let w = base.x1 - base.x0, h = base.y1 - base.y0;
      if (w / h < aspect) w = h * aspect; else h = w / aspect;
      if (w < outW / 1.6) { w = outW / 1.6; h = w / aspect; }
      if (w > W) { w = W; h = Math.min(h, Math.max(W / aspect, keep.y1 - keep.y0)); }
      if (h > H) { h = H; w = Math.min(w, Math.max(H * aspect, keep.x1 - keep.x0)); }
      const x = Math.max(0, Math.min(W - w, (keep.x0 + keep.x1) / 2 - w / 2)), y = Math.max(0, Math.min(H - h, (keep.y0 + keep.y1) / 2 - h / 2));
      return { cv, sx: x * k, sy: y * k, sw: w * k, sh: h * k };
    }
    /** what is open: a city or a province (taifa), from the state */
    function selection() {
      const c = S.cityId && A.cityById.get(S.cityId);
      if (c) return { kind: "Ciudad", name: c.name, sub: [c.provName && c.provName !== c.name ? c.provName : "", c.ccaaName || ""].filter(Boolean).join(" · ") };
      const p = S.provId, name = p && A.provNames[p];
      if (!name) return null;
      const ex = DATA.exP && DATA.exP.cols, k = ex && ex.code ? ex.code.indexOf(p) : -1, cc = k >= 0 && ex.ccaa ? ex.ccaa[k] : null;
      const ccaa = cc ? A.ccaaNames[cc] || "" : "";
      return { kind: "Taifa", name, sub: ["Provincia", ccaa && U.norm(ccaa) !== U.norm(name) ? ccaa : ""].filter(Boolean).join(" · ") };
    }
    /** the lens's key: ramp with its two ends (≤ / ≥ when values go beyond them), categories, or the land cover */
    function scaleBlock(g, l, x, w, y) {
      const sc = l.field ? A.scaleFor(l) : null;
      g.textAlign = "left";
      if (!sc || sc.type === "cat") {
        const items = sc ? sc.cats.map((c) => [c.color, c.label]) : ((A.enums && A.enums.cover) || []).map((c, i) => [U.COVER_COLORS[i] || "#888", c]);
        const shown = items.slice(0, 12), colW = w / 2;
        g.font = `18px ${F_A}`;
        shown.forEach(([col, lab], i) => {
          const cx = x + (i % 2) * colW, cy = y + Math.floor(i / 2) * 27;
          g.fillStyle = col; g.fillRect(cx, cy, 18, 18);
          g.strokeStyle = "rgba(43,33,23,0.55)"; g.lineWidth = 1; g.strokeRect(cx + 0.5, cy + 0.5, 17, 17);
          g.fillStyle = INK; g.fillText(lines(g, lab, colW - 30, 1)[0], cx + 26, cy + 15);
        });
        return y + Math.ceil(shown.length / 2) * 27;
      }
      // ramp
      const stops = sc.stops, grad = g.createLinearGradient(x, 0, x + w, 0);
      stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), c));
      g.fillStyle = grad; g.fillRect(x, y, w, 24);
      g.strokeStyle = INK; g.lineWidth = 1.5; g.strokeRect(x + 0.75, y + 0.75, w - 1.5, 22.5);
      const vals = A.cols[l.field] || [];
      let below = false, above = false;
      for (let i = 0; i < vals.length; i++) { const v = vals[i]; if (typeof v !== "number" || !isFinite(v) || (sc.zeroColor && v <= 0)) continue; if (v < sc.domain[0]) below = true; else if (v > sc.domain[1]) above = true; }
      const yr = l.unit === "año" ? "año" : undefined, eu = endUnit(l.unit), us = eu ? " " + eu : "";
      g.font = `700 18px ${F_A}`; g.fillStyle = INK;
      g.textAlign = "left"; g.fillText((below ? "≤ " : "") + U.fmt(sc.domain[0], yr) + us, x, y + 46);
      g.textAlign = "right"; g.fillText((above ? "≥ " : "") + U.fmt(sc.domain[1], yr) + us, x + w, y + 46);
      if (sc.center != null) { g.textAlign = "center"; g.font = `18px ${F_A}`; g.fillText(U.fmt(sc.center, yr), x + w / 2, y + 46); }
      let yy = y + 46;
      const unitLine = [eu === (l.unit || "") ? "" : l.unit, sc.type === "log" ? "escala logarítmica" : sc.type === "div" ? "divergente" : ""].filter(Boolean).join(" · ");
      if (unitLine) { g.textAlign = "left"; g.font = `italic 18px ${F_A}`; g.fillStyle = INK2; yy += 24; g.fillText(lines(g, unitLine, w, 1)[0], x, yy); }
      return yy + 4;
    }
    function paper(g) {
      const bg = g.createLinearGradient(0, 0, PW, PH);
      bg.addColorStop(0, "#f0e3c4"); bg.addColorStop(0.55, "#e6d4ad"); bg.addColorStop(1, "#d9c193");
      g.fillStyle = bg; g.fillRect(0, 0, PW, PH);
      const vg = g.createRadialGradient(PW / 2, PH / 2, PH * 0.35, PW / 2, PH / 2, PW * 0.62);
      vg.addColorStop(0, "rgba(90, 60, 20, 0)"); vg.addColorStop(1, "rgba(90, 60, 20, 0.28)");
      g.fillStyle = vg; g.fillRect(0, 0, PW, PH);
      g.strokeStyle = INK; g.lineWidth = 3; g.strokeRect(12.5, 12.5, PW - 25, PH - 25);
      g.strokeStyle = INK2; g.lineWidth = 1; g.strokeRect(20.5, 20.5, PW - 41, PH - 41);
    }
    function seal(g, x, y, r) {
      g.save();
      const wax = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
      wax.addColorStop(0, "#b4473a"); wax.addColorStop(0.7, "#8a2a1d"); wax.addColorStop(1, "#5e170f");
      g.beginPath();
      for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI * 2, rr = r * (i % 2 ? 0.95 : 1); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.closePath(); g.fillStyle = wax; g.fill();
      g.beginPath(); g.arc(x, y, r * 0.74, 0, Math.PI * 2); g.strokeStyle = "rgba(255, 220, 190, 0.35)"; g.lineWidth = 2; g.stroke();
      crest(g, x - r * 0.42, y - r * 0.5, (r * 0.84) / 40, "rgba(255, 228, 200, 0.8)");
      g.restore();
    }
    /** compose the postcard; resolves to { canvas, url, blob, name, alt } */
    async function makePostal() {
      await fontsReady();
      const cv = document.createElement("canvas");
      cv.width = PW; cv.height = PH;
      const g = cv.getContext("2d"), l = S.lens || { key: "terreno", label: "Terreno" }, sel = selection();
      paper(g);
      // the map, in its window. A crop of another shape (a phone's canvas has no more map to the sides) gets a window of
      // its own shape, and the window and the cartouche stand together in the middle of the card: no empty bands
      const c = mapCrop(1120 / 820, 1120), ca = c.sw / c.sh;
      const MW = Math.round(Math.min(1120, 820 * ca)), MH = Math.round(Math.min(820, 1120 / ca));
      const shift = Math.round((1120 - MW) / 2), MX = 40 + shift, MY = 40 + Math.round((820 - MH) / 2);
      g.fillStyle = "#0a1826"; g.fillRect(MX, MY, MW, MH);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.drawImage(c.cv, c.sx, c.sy, c.sw, c.sh, MX, MY, MW, MH);
      g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(MX - 2, MY - 2, MW + 4, MH + 4);
      g.strokeStyle = "rgba(216, 178, 106, 0.85)"; g.lineWidth = 1.5; g.strokeRect(MX + 4.5, MY + 4.5, MW - 9, MH - 9);
      // the cartouche, right of the map
      const X = 1186 - shift, Wc = 374, L = X + 16, TW = Wc - 32, cx = X + Wc / 2;
      let y = 62;
      crest(g, cx - 27, y, 54 / 40, INK);
      y += 62 + 58;
      g.textAlign = "center"; g.fillStyle = INK; g.font = `60px ${F_SC}`; spacing(g, 7);
      g.fillText("TAIFAS", cx + 3, y); spacing(g, 0);
      y += 34;
      g.font = `italic 26px ${F_I}`; g.fillStyle = INK2; g.fillText("España en hexágonos", cx, y);
      y += 24;
      g.strokeStyle = INK2; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(L + 20, y); g.lineTo(cx - 12, y); g.moveTo(cx + 12, y); g.lineTo(L + TW - 20, y); g.stroke();
      g.beginPath(); g.moveTo(cx, y - 6); g.lineTo(cx + 7, y); g.lineTo(cx, y + 6); g.lineTo(cx - 7, y); g.closePath(); g.fillStyle = RED; g.fill();
      y += 46;
      kicker(g, "Lente", L, y);
      y += 38;
      g.textAlign = "left"; g.fillStyle = INK; g.font = `36px ${F_I}`;
      lines(g, l.label || l.key, TW, 2).forEach((ln, i) => { if (i) y += 38; g.fillText(ln, L, y); });
      y += 20;
      y = scaleBlock(g, l, L, TW, y);
      if (sel) {
        y += 40;
        kicker(g, sel.kind, L, y);
        y += 36;
        g.textAlign = "left"; g.fillStyle = INK; g.font = `32px ${F_I}`;
        lines(g, sel.name, TW, 2).forEach((ln, i) => { if (i) y += 34; g.fillText(ln, L, y); }); // «Las Palmas de / Gran Canaria»
        if (sel.sub) { y += 26; g.font = `18px ${F_A}`; g.fillStyle = INK2; g.fillText(lines(g, sel.sub, TW, 1)[0], L, y); }
      }
      const src = String(l.source || "").trim();
      if (src) {
        y += 40;
        kicker(g, "Fuente", L, y);
        y += 27;
        g.textAlign = "left"; g.fillStyle = INK; g.font = `18px ${F_A}`;
        const room = Math.max(1, Math.min(4, Math.floor((780 - y) / 23) + 1));
        lines(g, src, TW, room).forEach((ln, i) => { if (i) y += 23; g.fillText(ln, L, y); });
      }
      // foot and seal
      g.textAlign = "left"; g.font = `italic 18px ${F_I}`; g.fillStyle = INK2;
      lines(g, "Los números son de verdad y cada uno lleva su fuente.", TW - 96, 2).forEach((ln, i) => g.fillText(ln, L, 828 + i * 22));
      seal(g, X + Wc - 50, 828, 38);
      const slug = (s) => U.norm(s).replace(/ñ/g, "n").replace(/\s+/g, "-");
      const name = ["taifas", slug(l.key), sel ? slug(sel.name) : ""].filter(Boolean).join("-") + ".png";
      const alt = "Postal del reino: lente " + (l.label || l.key) + (sel ? ", " + sel.name : ", toda España");
      const blob = await new Promise((ok) => { try { cv.toBlob(ok, "image/png"); } catch (e) { ok(null); } });
      let url = "";
      try { url = cv.toDataURL("image/png"); } catch (e) { url = ""; }
      return { canvas: cv, url, blob, name, alt };
    }

    // ---------------------------------------------------------------- the viewer
    function buildViewer() {
      viewer = document.createElement("div");
      viewer.id = "postalView";
      viewer.className = "postal-view";
      viewer.hidden = true;
      viewer.innerHTML = `<div class="postal-card" role="dialog" aria-modal="true" aria-labelledby="postalTitle">` +
        `<div class="sh-head"><h2 class="sh-title" id="postalTitle">Postal del reino</h2><button class="btn-x" type="button" data-pc="close" aria-label="Cerrar">×</button></div>` +
        `<img id="postalImg" class="postal-img" alt="">` +
        `<div class="postal-actions"><button id="postalDownload" class="btn btn-gold" type="button" data-pc="download">⬇️ Descargar</button>` +
        `<button id="postalCopy" class="btn" type="button" data-pc="copy">📋 Copiar imagen</button><span id="postalName" class="postal-name"></span></div>` +
        `<p id="postalNote" class="sh-note" role="status"></p></div>`;
      $("app").appendChild(viewer);
      viewer.addEventListener("click", (e) => {
        if (e.target === viewer) { closePostal(); return; }
        const b = e.target.closest("[data-pc]");
        if (!b) return;
        if (b.dataset.pc === "close") closePostal();
        else if (b.dataset.pc === "download") download();
        else if (b.dataset.pc === "copy") copyImage();
      });
      // keep Tab inside the viewer while it is open
      viewer.addEventListener("keydown", (e) => {
        if (e.key !== "Tab") return;
        const f = Array.from(viewer.querySelectorAll("button")).filter((x) => x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { f[f.length - 1].focus(); e.preventDefault(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { f[0].focus(); e.preventDefault(); }
      });
    }
    const say = (msg) => { $("postalNote").textContent = msg; };
    // saving it by hand: right click with a mouse, a long press on a touch screen
    const touch = () => window.matchMedia("(hover: none)").matches;
    const saveIt = () => (touch() ? "mantén el dedo sobre la imagen y elige «Guardar imagen»" : "guárdala con clic derecho sobre la imagen («Guardar imagen como…»)");
    const saveInf = () => (touch() ? "guardarla manteniendo el dedo sobre la imagen" : "guardarla con clic derecho sobre la imagen («Guardar imagen como…»)");
    let busy = false;
    async function openPostal() {
      if (busy) return;
      busy = true;
      viewerReturn = btn;
      // it takes a moment (fonts, encoding the PNG): the button says so meanwhile, the menu stays
      const pb = menu.querySelector("[data-sh=postal]"), label = pb.querySelector("b");
      pb.disabled = true; pb.setAttribute("aria-busy", "true"); label.textContent = "Pintando la postal…";
      let p = null;
      try { p = await makePostal(); } catch (e) { console.warn("[taifas] postal:", e.message); }
      busy = false;
      pb.disabled = false; pb.removeAttribute("aria-busy"); label.textContent = "Postal del reino";
      closeShareMenu();
      if (!p || !p.url) { A.toast("No se ha podido pintar la postal en este navegador."); return; }
      postal = p;
      const img = $("postalImg");
      img.src = p.url;
      img.alt = p.alt;
      $("postalName").textContent = p.name;
      say(framed() ? `Dentro de un marco puede que no se deje descargar ni copiar; si no funciona, ${saveIt()}.` : `También puedes ${saveInf()}.`);
      viewer.hidden = false;
      $("postalDownload").focus({ preventScroll: true });
    }
    function closePostal() {
      if (!viewer || viewer.hidden) return;
      viewer.hidden = true;
      if (viewerReturn && document.contains(viewerReturn)) viewerReturn.focus({ preventScroll: true });
      viewerReturn = null;
    }
    // Inside the published page a plain download link does nothing: files go through the viewer's own
    // "downloads" capability (null anywhere else, e.g. a local preview, where the link below still works).
    let saver = null;
    try { if (window.claude && window.claude.use) window.claude.use("downloads").then((d) => { saver = d; }, () => {}); } catch (e) { /* no viewer */ }
    function download() {
      const p = postal;
      if (!p) return;
      if (saver && p.blob) {
        saver.save({ filename: p.name, data: p.blob }).then(
          () => say(`Guardada «${p.name}».`),
          (e) => say(e && e.code === "declined" ? "Descarga cancelada. La postal sigue aquí." : `Aquí no se puede descargar: ${saveIt()}.`));
        return;
      }
      let href = p.url, blobUrl = null;
      try { if (p.blob && window.URL && URL.createObjectURL) href = blobUrl = URL.createObjectURL(p.blob); } catch (e) { href = p.url; }
      const a = document.createElement("a");
      a.href = href; a.download = p.name; a.rel = "noopener"; a.hidden = true;
      document.body.appendChild(a);
      try { a.click(); } catch (e) { /* the frame refused it */ }
      a.remove();
      if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
      // a refused download says nothing to the page: inside a frame, the way out is told at once
      say(framed() ? `Si no ha bajado nada, este marco no deja descargar: ${saveIt()}.` : `Bajando «${p.name}»: búscala en tus descargas.`);
    }
    function copyImage() {
      const p = postal;
      if (!p) return;
      const no = () => say(`El navegador o el marco no dejan copiar imágenes aquí: ${saveIt()}.`);
      if (!p.blob || !window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write || !allowed("clipboard-write")) return no();
      try {
        navigator.clipboard.write([new window.ClipboardItem({ "image/png": p.blob })]).then(() => say("Copiada. Pégala donde quieras presumir de taifa."), no);
      } catch (e) { no(); }
    }

    // Esc: the viewer, then the menu, before every other layer (registered before them: the factories run first)
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (viewer && !viewer.hidden) { e.stopImmediatePropagation(); e.preventDefault(); closePostal(); }
      else if (menu && !menu.hidden) { e.stopImmediatePropagation(); e.preventDefault(); closeShareMenu(true); }
    }, true);

    function setupShare() {
      btn = document.querySelector("#topbar #btnShare"); // the «?» help keeps a button of its own with the same id
      if (!btn) return;
      buildMenu();
      buildViewer();
      btn.setAttribute("aria-haspopup", "dialog");
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-controls", "shareMenu");
      btn.addEventListener("click", () => { if (menu.hidden) openShareMenu(); else closeShareMenu(); });
      // a tap anywhere else closes the menu (the map keeps its gesture)
      document.addEventListener("pointerdown", (e) => {
        if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) closeShareMenu();
      }, true);
      // and so does leaving it with Tab: the focus goes on to the next thing, with the menu closed behind it
      menu.addEventListener("focusout", (e) => {
        const to = e.relatedTarget;
        if (to && !menu.contains(to) && !btn.contains(to)) closeShareMenu();
      });
      window.addEventListener("resize", placeMenu);
      if (window.ResizeObserver) new ResizeObserver(placeMenu).observe($("topbar"));
    }

    return { setupShare, openShareMenu, closeShareMenu, makePostal, openPostal, closePostal };
  };
})(window.T);
