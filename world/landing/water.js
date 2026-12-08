// The water behind the start page: a small wave simulation drawn as the page's background, in a night and a day colouring.
// Ported from the design mock's ripple field (a height field stepped as a damped wave, lit by its slope); nothing here is the kernel's.
// It makes no request and keeps no state outside its own canvas. The pointer moving or pressing anywhere in the window stirs it, so the
// listeners are on the window (in the capture phase: the world's own morphs stop events on their way up and would hide a press from them).
// Must not be used for anything that has to be read exactly: the colours move under it, and the page puts its text on panels for that reason.
(function () {
  'use strict';

  var DAMPING = 0.968;

  function createField(w, h) {
    var size = w * h;
    return { width: w, height: h, prev: new Float32Array(size), curr: new Float32Array(size), next: new Float32Array(size) };
  }

  // A raised disc with a soft edge at (nx, ny), both 0..1 of the window.
  function impulse(f, nx, ny, radius, strength) {
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;
    var cx = Math.round(nx * (f.width - 1)), cy = Math.round(ny * (f.height - 1));
    var r = Math.max(1, Math.round(radius)), rSq = r * r;
    var y0 = Math.max(1, cy - r), y1 = Math.min(f.height - 2, cy + r), x0 = Math.max(1, cx - r), x1 = Math.min(f.width - 2, cx + r);
    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
        if (d2 > rSq) continue;
        var i = y * f.width + x;
        f.curr[i] = Math.max(-500, Math.min(500, f.curr[i] + strength * (1 - Math.sqrt(d2) / (r + 0.5))));
      }
    }
  }

  // One step of the wave; returns how much movement is left (0 = the water is still and the loop can stop).
  function step(f) {
    var w = f.width, h = f.height, prev = f.prev, curr = f.curr, next = f.next, energy = 0;
    for (var y = 1; y < h - 1; y++) {
      var row = y * w;
      for (var x = 1; x < w - 1; x++) {
        var i = row + x;
        var v = ((curr[i - 1] + curr[i + 1] + curr[i - w] + curr[i + w]) * 0.5 - prev[i]) * DAMPING;
        if (Math.abs(v) < 0.015) v = 0; else energy += Math.abs(v);
        next[i] = v;
      }
    }
    f.prev = curr; f.curr = next; f.next = prev;
    return energy;
  }

  // The colour of one cell: h is the height there, slope the lean of the surface, drift the slow current that moves even when nothing has
  // touched the water. Night is deep blue with bright crests; day is pale blue with white crests and darker troughs.
  function pixel(d, i, day, yRatio, h, slope, drift) {
    var r, g, b, t, u;
    if (day) {
      var bR = 178 - yRatio * 34, bG = 217 - yRatio * 23, bB = 254 - yRatio * 5;
      t = Math.max(-1, Math.min(1, slope * 0.022 + h * 0.006 + drift * 0.035));
      if (t < 0) { u = -t; r = bR + (82 - bR) * u; g = bG + (152 - bG) * u; b = bB + (234 - bB) * u; }
      else { u = t; r = bR + (244 - bR) * u; g = bG + (250 - bG) * u; b = bB + (255 - bB) * u; }
    } else {
      var nR = 6 + yRatio * 4, nG = 14 + yRatio * 9, nB = 31 + yRatio * 18;
      u = Math.min(1, Math.max(0, (Math.abs(h) * 0.24 + Math.max(0, slope) * 0.85 + Math.max(0, drift)) / 58));
      r = nR + (82 - nR) * u; g = nG + (158 - nG) * u; b = nB + (252 - nB) * u;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }

  // canvas: the element to draw into (the script sizes it to the window); opts.theme: 'night' | 'day'.
  function create(canvas, opts) {
    var ctx = canvas.getContext('2d', { alpha: false });
    var off = document.createElement('canvas'), offCtx = off.getContext('2d');
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var theme = opts && opts.theme === 'day' ? 'day' : 'night';
    var field = null, image = null, raf = 0, last = 0, phase = 0, lastMove = 0, lastX = -1, lastY = -1, timer = 0, gone = false;

    function init() {
      var vw = Math.max(320, document.documentElement.clientWidth), vh = Math.max(320, document.documentElement.clientHeight);
      canvas.width = vw; canvas.height = vh;
      var aspect = vw / vh, sw, sh;
      if (aspect >= 1) { sw = 164; sh = Math.max(82, Math.round(164 / aspect)); } else { sh = 164; sw = Math.max(82, Math.round(164 * aspect)); }
      off.width = sw; off.height = sh;
      image = offCtx.createImageData(sw, sh);
      field = createField(sw, sh);
      if (!reduced) { impulse(field, 0.16, 0.28, 5, 300); impulse(field, 0.84, 0.44, 4.5, 270); impulse(field, 0.48, 0.72, 4, 240); }
    }

    function still() {
      var g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      if (theme === 'day') { g.addColorStop(0, '#B9E6FC'); g.addColorStop(0.5, '#9BD7F7'); g.addColorStop(1, '#79C4EE'); }
      else { g.addColorStop(0, '#050C1B'); g.addColorStop(0.5, '#071226'); g.addColorStop(1, '#0A1933'); }
      ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    function frame(now) {
      raf = 0;
      if (gone || reduced || !field) return;
      if (now - last < 30) { raf = requestAnimationFrame(frame); return; }
      last = now; phase += 0.035;
      var energy = step(field), d = image.data, w = field.width, h = field.height, c = field.curr, day = theme === 'day';
      for (var y = 0; y < h; y++) {
        var yUp = y > 0 ? y - 1 : 0, yDn = y < h - 1 ? y + 1 : h - 1, row = y * w, yr = y / h;
        for (var x = 0; x < w; x++) {
          var xL = x > 0 ? x - 1 : 0, xR = x < w - 1 ? x + 1 : w - 1, xr = x / w;
          var slope = (c[row + xR] - c[row + xL] + c[yDn * w + x] - c[yUp * w + x]) * 0.45;
          var drift = Math.sin(xr * 5.2 + phase + yr * 2.1) * Math.cos(yr * 4.4 - phase * 0.7) * 3.2;
          pixel(d, (row + x) * 4, day, yr, c[row + x], slope, drift);
        }
      }
      offCtx.putImageData(image, 0, 0);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
      ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
      canvas.setAttribute('data-energy', energy.toFixed(1));
      if (energy > 0) raf = requestAnimationFrame(frame);
    }
    function run() { if (!gone && !reduced && !raf) raf = requestAnimationFrame(frame); }

    function at(cx, cy, radius, strength) {
      if (reduced || !field) return;
      impulse(field, cx / Math.max(1, document.documentElement.clientWidth), cy / Math.max(1, document.documentElement.clientHeight), radius, strength);
      run();
    }
    function onMove(e) {
      var now = performance.now(), dist = Math.hypot(e.clientX - lastX, e.clientY - lastY);
      if (now - lastMove > 26 && dist > 6) { lastMove = now; lastX = e.clientX; lastY = e.clientY; at(e.clientX, e.clientY, 3.4, Math.min(340, 150 + dist * 1.85)); }
    }
    function onDown(e) { lastX = e.clientX; lastY = e.clientY; at(e.clientX, e.clientY, 5.2, 400); }
    function onResize() { init(); if (reduced) still(); run(); }

    init();
    if (reduced) still(); else run();
    window.addEventListener('pointermove', onMove, { passive: true, capture: true });
    window.addEventListener('pointerdown', onDown, { passive: true, capture: true });
    window.addEventListener('resize', onResize);
    // a drop now and then, so the water is never quite still
    if (!reduced) timer = setInterval(function () { if (field) { impulse(field, 0.1 + Math.random() * 0.8, 0.1 + Math.random() * 0.8, 4.2, 240); run(); } }, 3200);

    return {
      // the same drop the pointer makes, at a place given as 0..1 of the window
      pulse: function (nx, ny) { if (!reduced && field) { impulse(field, nx, ny, 4.5, 290); run(); } },
      setTheme: function (t) {
        theme = t === 'day' ? 'day' : 'night';
        if (reduced) still(); else if (field) { impulse(field, 0.5, 0.42, 5.2, 260); run(); }
      },
      destroy: function () {
        gone = true;
        if (raf) cancelAnimationFrame(raf);
        clearInterval(timer);
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('resize', onResize);
      }
    };
  }

  window.keoLandingWater = { create: create };
})();
