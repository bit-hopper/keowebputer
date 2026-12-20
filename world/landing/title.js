// The start page's title, drawn as square pixel blocks: white letters with a pink outline. The pointer passing over it knocks the blocks
// loose in colour, and they spring back; now and then a block of letters is knocked by itself, so a person who never moves the mouse sees
// it move too. Ported from the design mock's pixel-break title.
// The heading element stays in the page (for the screen reader and as the size of the thing) and is made transparent once the blocks are drawn;
// if the canvas cannot be made, the heading keeps its own outline and the title is plain type, which reads the same.
// The page is scaled as a whole (a transform on its stage), so sizes are read from layout (offsetWidth), not from the scaled rectangle, and the
// pointer is turned back into stage pixels by the scale the page gives. Must not be used for text that changes: the blocks are made once per
// size of window, from the heading's type as it is then.
(function () {
  'use strict';

  var BLEED_X = 48, BLEED_Y = 44;
  // The colours a block takes while it is loose: green, pink, pink, red, purple, blue. Green, red, purple and blue come from a six-band
  // rainbow palette whose yellow and orange are replaced by pink, which therefore comes up twice as often as each of the others. This pink is
  // lighter than the title's own outline (#ec4899) so that a loose outline block still visibly changes colour.
  var ACCENTS = ['#75BD21', '#F472B6', '#F472B6', '#CF0F2B', '#B01CAB', '#00A1DE'];
  var ACCENT_RGB = ACCENTS.map(function (h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; });
  var WHITE = [255, 255, 255], NIGHT_PINK = [236, 72, 153], DAY_PINK = [219, 39, 119];

  function mix(a, b, t) { return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')'; }

  // Knock every block within `radius` of (cx, cy) away from it, harder near the middle, and heat it (heat is how coloured it is).
  function knock(blocks, cx, cy, radius, strength, pvx, pvy) {
    var rSq = radius * radius, hit = 0;
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i], dx = b.x + b.size * 0.5 - cx, dy = b.y + b.size * 0.5 - cy, d2 = dx * dx + dy * dy;
      if (d2 > rSq) continue;
      var dist = Math.sqrt(d2), fall = 1 - dist / radius;
      var ang = (dist > 0.5 ? Math.atan2(dy, dx) : Math.random() * Math.PI * 2) + (Math.random() - 0.5) * 1.4;
      var imp = strength * (0.45 + fall * 0.85) * (0.65 + Math.random() * 0.7);
      b.vx += Math.cos(ang) * imp + pvx * fall * 0.28;
      b.vy += Math.sin(ang) * imp + pvy * fall * 0.28;
      b.heat = Math.min(1, Math.max(b.heat, 0.55 + fall * 0.45));
      if (Math.random() > 0.35) b.pal = (b.pal + 1 + Math.floor(Math.random() * 3)) % ACCENTS.length;
      hit++;
    }
    return hit;
  }

  // Springs every block back toward its place; returns whether anything is still moving.
  function settle(blocks, dtMs) {
    var dt = Math.min(0.036, Math.max(0.008, dtMs / 1000)), damp = Math.exp(-9.2 * dt), any = false;
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i], dx = b.homeX - b.x, dy = b.homeY - b.y;
      if (Math.abs(dx) <= 0.12 && Math.abs(dy) <= 0.12 && Math.abs(b.vx) <= 0.35 && Math.abs(b.vy) <= 0.35 && b.heat <= 0.02) {
        b.x = b.homeX; b.y = b.homeY; b.vx = 0; b.vy = 0; b.heat = 0; continue;
      }
      any = true;
      b.vx = (b.vx + dx * 155 * dt) * damp; b.vy = (b.vy + dy * 155 * dt) * damp;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.heat = Math.max(0, b.heat - dt * 1.45);
    }
    return any;
  }

  // heading: the h1 holding the text; canvas: an empty canvas placed over it (the script positions it); opts.theme() and opts.scale() are
  // asked each time they are needed, because both change while the page is open.
  function create(heading, canvas, opts) {
    var ctx = canvas.getContext('2d');
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var blocks = [], cw = 0, ch = 0, hw = 0, hh = 0, raf = 0, lastT = 0, lastPX = -1, lastPY = -1, lastTouch = 0, gone = false, ready = false;
    var timer = 0, first = 0, demo = 0, cell = 4;

    function draw() {
      var k = Math.min(window.devicePixelRatio || 1, 2) * (opts.scale() || 1);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      var day = opts.theme() === 'day', pink = day ? '#db2777' : '#ec4899', pinkRgb = day ? DAY_PINK : NIGHT_PINK, moving = [], i, b;
      function home(x) { return Math.abs(x.x - x.homeX) <= 0.25 && Math.abs(x.y - x.homeY) <= 0.25 && x.heat <= 0.04; }
      ctx.fillStyle = pink;
      for (i = 0; i < blocks.length; i++) { b = blocks[i]; if (!home(b)) { moving.push(b); continue; } if (b.role === 'stroke') ctx.fillRect(b.homeX, b.homeY, b.size + 0.35, b.size + 0.35); }
      ctx.fillStyle = '#ffffff';
      for (i = 0; i < blocks.length; i++) { b = blocks[i]; if (b.role === 'fill' && home(b)) ctx.fillRect(b.homeX, b.homeY, b.size + 0.35, b.size + 0.35); }
      for (i = 0; i < moving.length; i++) {
        b = moving[i];
        var t = Math.min(1, b.heat * 1.45), size = Math.max(2, b.size * (1 + b.heat * (b.mult - 0.85) * 1.1)), half = (size - b.size) * 0.5;
        ctx.fillStyle = t > 0.38 ? ACCENTS[b.pal] : mix(b.role === 'fill' ? WHITE : pinkRgb, ACCENT_RGB[b.pal], t / 0.38);
        ctx.fillRect(b.x - half, b.y - half, size, size);
      }
      canvas.setAttribute('data-active-blocks', String(moving.length));
    }

    function tick(now) {
      raf = 0;
      var more = settle(blocks, Math.min(48, Math.max(8, now - lastT)));
      lastT = now;
      draw();
      if (more && !gone) raf = requestAnimationFrame(tick);
    }
    function run() { if (!raf && !gone && !reduced) { lastT = performance.now(); raf = requestAnimationFrame(tick); } }

    // Blocks are made from the heading's own type: the text is drawn twice, once stroked (the outline) and once filled, and each square
    // cell takes the role of what covers its middle.
    function build() {
      var text = heading.getAttribute('data-text') || heading.textContent;
      var cs = getComputedStyle(heading), fs = parseFloat(cs.fontSize) || 48;
      hw = heading.offsetWidth; hh = heading.offsetHeight;
      if (hw < 20 || hh < 10) return;
      cw = Math.ceil(hw + BLEED_X * 2); ch = Math.ceil(hh + BLEED_Y * 2);
      var k = Math.min(window.devicePixelRatio || 1, 2) * (opts.scale() || 1);
      canvas.width = Math.max(1, Math.floor(cw * k)); canvas.height = Math.max(1, Math.floor(ch * k));
      canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
      cell = Math.max(2, Math.round(fs / 22));   // about 22 blocks to the type size: coarser and the opening of the c is closed by the outline (read as an o)
      var cols = Math.floor(cw / cell), rows = Math.floor(ch / cell);
      function layer(stroke) {
        var c = document.createElement('canvas'); c.width = cw; c.height = ch;
        var x = c.getContext('2d', { willReadFrequently: true });
        x.font = cs.fontWeight + ' ' + fs + 'px ' + cs.fontFamily;
        if ('letterSpacing' in x && cs.letterSpacing && cs.letterSpacing !== 'normal') x.letterSpacing = cs.letterSpacing;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        if (stroke) { x.lineJoin = 'round'; x.lineCap = 'round'; x.strokeStyle = '#ffffff'; x.lineWidth = fs * 0.165; x.strokeText(text, BLEED_X + hw * 0.5, BLEED_Y + hh * 0.52); }
        else { x.fillStyle = '#ffffff'; x.fillText(text, BLEED_X + hw * 0.5, BLEED_Y + hh * 0.52); }
        return x.getImageData(0, 0, cw, ch).data;
      }
      var strokeImg = layer(true), fillImg = layer(false);
      blocks = [];
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var px = Math.min(cw - 1, Math.floor((c + 0.5) * cell)), py = Math.min(ch - 1, Math.floor((r + 0.5) * cell)), a = (py * cw + px) * 4 + 3;
          var role = fillImg[a] >= 105 ? 'fill' : strokeImg[a] >= 90 ? 'stroke' : null;
          if (!role) continue;
          blocks.push({ homeX: c * cell, homeY: r * cell, x: c * cell, y: r * cell, vx: 0, vy: 0, size: cell, role: role, heat: 0, pal: Math.floor(Math.random() * ACCENTS.length), mult: 0.72 + Math.random() * 0.72 });
        }
      }
      canvas.setAttribute('data-total-blocks', String(blocks.length));
      ready = true;
      heading.classList.add('kl-title-drawn');   // the heading is transparent from here on: the blocks are the picture
      draw();
    }

    // A pointer position in the canvas's own pixels, or null when it is outside the canvas.
    function local(e) {
      var r = canvas.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { lastPX = lastPY = -1; return null; }
      var s = opts.scale() || 1;
      return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
    }
    function onPointer(e) {
      if (!ready || reduced) return;
      var p = local(e);
      if (!p) return;
      var vx = lastPX >= 0 ? (p.x - lastPX) * 6 : 0, vy = lastPY >= 0 ? (p.y - lastPY) * 6 : 0;
      lastPX = p.x; lastPY = p.y; lastTouch = performance.now();
      if (knock(blocks, p.x, p.y, Math.max(36, Math.min(92, hh * 0.78)), e.type === 'pointerdown' || e.buttons > 0 ? 340 : 240, vx, vy) > 0) run();
    }
    // when nobody is touching it, a knock at one of four places along the title, now and then
    function ambient() {
      if (gone || reduced || !ready || performance.now() - lastTouch < 3500) return;
      var f = [0.16, 0.44, 0.78, 0.91][demo++ % 4];
      if (knock(blocks, BLEED_X + hw * f, BLEED_Y + hh * 0.56, Math.max(34, Math.min(76, hh * 0.68)), 250, 25, -18) > 0) run();
    }

    function rebuild() { if (!gone) build(); }
    // the type has to be loaded before it is measured
    var wait = document.fonts && document.fonts.load ? document.fonts.load('700 48px "Pixelify Sans"') : Promise.resolve();
    wait.then(function () { return document.fonts && document.fonts.ready; }).then(function () {
      if (gone) return;
      build();
      if (!reduced) { first = setTimeout(ambient, 280); timer = setInterval(ambient, 3800); }
    });
    window.addEventListener('pointermove', onPointer, { passive: true, capture: true });
    window.addEventListener('pointerdown', onPointer, { passive: true, capture: true });

    return {
      rebuild: rebuild,   // after the window's size (and so the scale) changed
      redraw: draw,       // after the theme changed
      destroy: function () {
        gone = true;
        if (raf) cancelAnimationFrame(raf);
        clearTimeout(first); clearInterval(timer);
        window.removeEventListener('pointermove', onPointer, true);
        window.removeEventListener('pointerdown', onPointer, true);
      }
    };
  }

  window.keoLandingTitle = { create: create };
})();
