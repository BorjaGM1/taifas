/* TAIFAS — UI: the kingdom's map in small (R3-navegacion-4). A canvas over the zoom buttons, shown only close up (a radius over
 * 1.5 times the fitted one) and never on phones or with the explorer open: one dot per hex in the active lens's colour, Canarias in
 * its box and the free area of the view as a gold rectangle. A click centres the map there; a drag keeps moving it.
 * Reads M.data(), M.view, M.fitRect() and M.on("view"). */
"use strict";
(function (T) {
  const U = T.U, M = T.map;
  const $ = (id) => document.getElementById(id);
  (T.ui = T.ui || {}).minimap = function (A) {
    const { S } = A;
    const CW = 150, CH = 100, PAD = 6; // CSS px (the canvas is drawn at the screen's pixel ratio)
    let cv = null, g = null, base = null, baseKey = "", k = 1, ox = 0, oy = 0, dpr = 1, lastSig = "", shownNow = false, mobile = false;

    const lensKey = () => (S.lens ? S.lens.key : "") + "|" + M.data().bbox.join(",");
    /** the map's fitted radius in the free area now (as M.fit computes it) */
    function fitPx() {
      const d = M.data(), fr = M.fitRect(), bb = d.bbox;
      return d.R * Math.min(fr.w / (bb[2] - bb[0]), fr.h / (bb[3] - bb[1])) * 0.96;
    }
    const wanted = () => !mobile && !(T.explorer && T.explorer.isOpen && T.explorer.isOpen()) && M.hexPx() > 1.5 * fitPx();

    /** the dots, once per lens (and per placement of the Canarias box) */
    function buildBase() {
      const d = M.data(), bb = d.bbox, bw = bb[2] - bb[0], bh = bb[3] - bb[1], c = d.cols;
      k = Math.min((CW - 2 * PAD) / bw, (CH - 2 * PAD) / bh);
      ox = (CW - bw * k) / 2 - bb[0] * k;
      oy = (CH - bh * k) / 2 - bb[1] * k;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr);
      base = document.createElement("canvas");
      base.width = cv.width; base.height = cv.height;
      const b = base.getContext("2d");
      b.scale(dpr, dpr);
      const l = S.lens, sc = l && l.field && A.scaleFor ? A.scaleFor(l) : null, vals = sc ? c[l.field] : null;
      const groups = new Map();
      for (let i = 0; i < d.n; i++) {
        let col = sc && vals ? sc.color(vals[i]) : U.COVER_COLORS[c.cover ? c.cover[i] : 0] || "#b0a070";
        if (col == null) col = "#4a4f57"; // no data, as on the map
        let g2 = groups.get(col);
        if (!g2) groups.set(col, (g2 = []));
        g2.push(i);
      }
      const sz = Math.max(1, d.R * Math.sqrt(3) * k * 1.1);
      groups.forEach((list, col) => {
        b.fillStyle = col;
        for (const i of list) b.fillRect(d.X[i] * k + ox - sz / 2, d.Y[i] * k + oy - sz / 2, sz, sz);
      });
      // Canarias in its box, framed in gold as on the map (hexes.json insets: north-up box)
      const ins = A.DATA && A.DATA.hexes && A.DATA.hexes.insets;
      (ins || []).forEach((it) => {
        if (!it || !it.box) return;
        const x0 = it.box[0] * k + ox - 2, x1 = it.box[2] * k + ox + 2, y0 = -it.box[3] * k + oy - 2, y1 = -it.box[1] * k + oy + 2;
        b.strokeStyle = "rgba(216, 178, 106, 0.75)";
        b.lineWidth = 1;
        b.setLineDash([2, 2]);
        b.strokeRect(Math.round(x0) + 0.5, Math.round(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0));
        b.setLineDash([]);
      });
      baseKey = lensKey();
      lastSig = "";
    }
    /** a pinned town's Inspector reaching down to the small map (short windows): it steps aside while they would touch (.mm-under,
     * r3-navegacion.css), so the Inspector keeps its room down to the zoom buttons. Only a pinned one: its content does not change
     * under the pointer (an unpinned one stops above the small map, r3-navegacion.css, or it would blink while hovering) */
    function clearOfInspector() {
      if (!cv || cv.hidden) return;
      const ins = $("inspector"), i = ins.getBoundingClientRect(), r = cv.getBoundingClientRect();
      cv.classList.toggle("mm-under", ins.classList.contains("pinned") && i.height > 0 && i.bottom + 8 > r.top && i.left < r.right && i.right > r.left);
    }
    /** on every frame of the map (cheap: one image and one rectangle, only when something changed) */
    function draw() {
      const want = wanted();
      if (want !== shownNow) {
        shownNow = want;
        cv.hidden = !want;
        document.body.classList.toggle("mm-on", want);
        clearOfInspector();
      }
      if (!want) return;
      if (lensKey() !== baseKey) buildBase();
      const v = M.view, fr = M.fitRect();
      // the free area of the view, in minimap px
      let x0 = ((fr.x - v.ox) / v.s) * k + ox, x1 = ((fr.x + fr.w - v.ox) / v.s) * k + ox;
      let y0 = ((fr.y - v.oy) / v.s) * k + oy, y1 = ((fr.y + fr.h - v.oy) / v.s) * k + oy;
      const sig = [x0, x1, y0, y1].map((n) => Math.round(n * 4)).join(",");
      if (sig === lastSig) return;
      lastSig = sig;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
      g.drawImage(base, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      // never smaller than 4 px (a far-in view stays findable) and clipped to the canvas
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      if (x1 - x0 < 4) { x0 = cx - 2; x1 = cx + 2; }
      if (y1 - y0 < 4) { y0 = cy - 2; y1 = cy + 2; }
      x0 = Math.max(1, x0); y0 = Math.max(1, y0); x1 = Math.min(CW - 1, x1); y1 = Math.min(CH - 1, y1);
      if (x1 <= x0 || y1 <= y0) return;
      g.lineJoin = "round";
      g.strokeStyle = "rgba(8, 13, 20, 0.85)"; g.lineWidth = 3;
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
      g.strokeStyle = "#f1d595"; g.lineWidth = 1.5;
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
    /** centre the free area of the map on the point under the pointer (first: a jump that also stops any flight) */
    function moveTo(e, first) {
      const r = cv.getBoundingClientRect();
      const X = (e.clientX - r.left - ox) / k, Y = (e.clientY - r.top - oy) / k; // map coords, y down
      A.userMoved = true;
      if (first) { M.setView(X, -Y, M.hexPx()); return; }
      const fr = M.fitRect(), v = M.view;
      if (M._touch) M._touch(); // a drag: map.js reuses its picture until it settles
      v.ox = fr.x + fr.w / 2 - X * v.s;
      v.oy = fr.y + fr.h / 2 - Y * v.s;
      M.request();
    }
    function setupMinimap() {
      cv = $("minimap");
      if (!cv || !cv.getContext || !M.on) return;
      g = cv.getContext("2d");
      const readMobile = () => { mobile = U.isMobile(); };
      readMobile();
      window.addEventListener("resize", () => { readMobile(); baseKey = ""; draw(); clearOfInspector(); });
      // the Inspector grows, shrinks or hides (pin, ficha) and moves with the top bar's height
      if (window.ResizeObserver) { const ro = new ResizeObserver(clearOfInspector); ro.observe($("inspector")); ro.observe($("topbar")); }
      let drag = null;
      cv.addEventListener("pointerdown", (e) => {
        if (e.button > 0) return;
        e.preventDefault();
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
        drag = e.pointerId;
        cv.classList.add("dragging");
        moveTo(e, true);
      });
      cv.addEventListener("pointermove", (e) => { if (drag === e.pointerId) moveTo(e, false); });
      ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => cv.addEventListener(ev, (e) => {
        if (drag !== e.pointerId) return;
        drag = null;
        cv.classList.remove("dragging");
      }));
      // the wheel over the small map zooms the big one about the centre of its view: handed to the map's own wheel (same steps,
      // same easing; app.js counts it as the user's move)
      cv.addEventListener("wheel", (e) => {
        e.preventDefault();
        const mc = $("map"), r = mc.getBoundingClientRect(), fr = M.fitRect();
        mc.dispatchEvent(new WheelEvent("wheel", { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, clientX: r.left + fr.x + fr.w / 2, clientY: r.top + fr.y + fr.h / 2, bubbles: true, cancelable: true }));
      }, { passive: false });
      M.on("view", draw);
      draw();
    }

    return { setupMinimap };
  };
})(window.T);
