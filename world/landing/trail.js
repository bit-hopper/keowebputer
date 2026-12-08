// The sparkle trail behind the mouse on the start page: small four-pointed stars and specks that drift off the pointer and fade, in a night
// and a day colouring. Ported from the design mock's star trail; nothing here is the kernel's.
// Night: white, pale ice and azure sparkles with a cool blue glow, on dark water. Day: white, pink and sky-blue sparkles with a sky-blue
// glow, on pale water, so the trail is seen on either (a white spark on pale water would vanish, which is why the day set has pink in it).
// It makes no request and keeps nothing outside its own canvas. The listeners are on the window, in the capture phase: the world's own
// morphs stop events on their way up and would hide a move from a listener lower down. A press (and a drag) throws a little more than a move.
// Must not be used to carry anything a person has to read: it is drawn over the page, never part of it, and takes no clicks.
(function () {
  'use strict';

  var MAX_SPARKLES = 120;
  var TINTS = ['white', 'ice', 'azure'];
  var NIGHT_RGB = { white: '255, 255, 255', ice: '186, 230, 253', azure: '96, 165, 250' };
  var DAY_RGB = { white: '255, 255, 255', ice: '244, 114, 182', azure: '14, 165, 233' };

  // A burst of count sparkles around (x, y); (dx, dy) is how far the pointer just moved, which they trail away from a little.
  function spawn(x, y, dx, dy, count) {
    var n = Math.max(1, Math.min(10, Math.round(count))), out = [];
    for (var i = 0; i < n; i++) {
      var angle = Math.random() * Math.PI * 2, speed = 0.3 + Math.random() * 0.85, star = i === 0 || Math.random() > 0.45;
      var life = star ? 540 + Math.random() * 320 : 380 + Math.random() * 240;
      out.push({
        x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10,
        vx: Math.cos(angle) * speed - dx * 0.04, vy: Math.sin(angle) * speed - dy * 0.04 + 0.12,
        size: star ? 4.5 + Math.random() * 4.5 : 1.4 + Math.random() * 1.8,
        rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.06,
        life: life, max: life, star: star, tint: TINTS[Math.floor(Math.random() * TINTS.length) % TINTS.length]
      });
    }
    return out;
  }

  // Moves every sparkle on by dtMs and drops the ones whose time is up.
  function step(list, dtMs) {
    var k = Math.max(0.2, Math.min(3, dtMs / 16.67)), next = [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i], left = p.life - dtMs;
      if (left <= 0) continue;
      next.push({ x: p.x + p.vx * k, y: p.y + p.vy * k, vx: p.vx * 0.96, vy: p.vy * 0.96 + 0.015 * k, size: p.size, rot: p.rot + p.vr * k, vr: p.vr, life: left, max: p.max, star: p.star, tint: p.tint });
    }
    return next;
  }

  // One sparkle: a soft glow round a four-pointed star with a bright pin in the middle.
  function drawStar(ctx, x, y, r, rot, alpha, rgb, day) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.2);
    glow.addColorStop(0, 'rgba(' + rgb + ', ' + (alpha * (day ? 0.65 : 0.56)) + ')');
    glow.addColorStop(0.5, day ? 'rgba(14, 165, 233, ' + (alpha * 0.28) + ')' : 'rgba(96, 165, 250, ' + (alpha * 0.2) + ')');
    glow.addColorStop(1, day ? 'rgba(14, 165, 233, 0)' : 'rgba(96, 165, 250, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2); ctx.fill();
    var inner = r * 0.24;
    ctx.fillStyle = 'rgba(' + rgb + ', ' + alpha + ')';
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(inner * 0.45, -inner * 0.45, r, 0);
    ctx.quadraticCurveTo(inner * 0.45, inner * 0.45, 0, r);
    ctx.quadraticCurveTo(-inner * 0.45, inner * 0.45, -r, 0);
    ctx.quadraticCurveTo(-inner * 0.45, -inner * 0.45, 0, -r);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, ' + Math.min(1, alpha * 1.15) + ')';
    ctx.beginPath(); ctx.arc(0, 0, Math.max(0.8, r * 0.16), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // canvas: the element to draw into (the script sizes it to the window); opts.theme() is asked each frame, because it changes while the page is open.
  function create(canvas, opts) {
    var ctx = canvas.getContext('2d');
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced || !ctx) return { destroy: function () {} };   // still page: no trail
    var list = [], dragging = false, lastX = -1, lastY = -1, lastSpawn = 0, raf = 0, lastFrame = performance.now(), gone = false, dpr = 1;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var vw = Math.max(320, document.documentElement.clientWidth), vh = Math.max(320, document.documentElement.clientHeight);
      canvas.width = Math.floor(vw * dpr); canvas.height = Math.floor(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function frame(now) {
      raf = 0;
      if (gone) return;
      var dt = Math.min(48, Math.max(8, now - lastFrame));
      lastFrame = now;
      list = step(list, dt);
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      var day = opts.theme() === 'day', palette = day ? DAY_RGB : NIGHT_RGB;
      for (var i = 0; i < list.length; i++) {
        var p = list[i], progress = p.life / p.max, alpha = Math.pow(progress, 0.82), scale = 0.55 + Math.sin(progress * Math.PI) * 0.55, rgb = palette[p.tint];
        if (p.star) drawStar(ctx, p.x, p.y, p.size * scale, p.rot, alpha, rgb, day);
        else { ctx.fillStyle = 'rgba(' + rgb + ', ' + (alpha * 0.92) + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * scale, 0, Math.PI * 2); ctx.fill(); }
      }
      canvas.setAttribute('data-active-sparkles', String(list.length));
      if (list.length > 0) raf = requestAnimationFrame(frame);
    }
    function run() { if (!raf && !gone) { lastFrame = performance.now(); raf = requestAnimationFrame(frame); } }

    function emit(x, y, count) {
      var dx = lastX >= 0 ? x - lastX : 0, dy = lastY >= 0 ? y - lastY : 0;
      lastX = x; lastY = y;
      list = list.concat(spawn(x, y, dx, dy, count)).slice(-MAX_SPARKLES);
      canvas.setAttribute('data-active-sparkles', String(list.length));
      run();
    }
    function onDown(e) { dragging = true; lastX = e.clientX; lastY = e.clientY; lastSpawn = performance.now(); emit(e.clientX, e.clientY, 3); }
    function onMove(e) { moved(e.clientX, e.clientY, e.buttons); }
    function moved(x, y, buttons) {
      var pressed = dragging || buttons > 0;
      if (lastX < 0 || lastY < 0) { lastX = x; lastY = y; lastSpawn = performance.now(); emit(x, y, pressed ? 3 : 2); return; }
      var now = performance.now(), dist = Math.hypot(x - lastX, y - lastY);
      if (now - lastSpawn >= (pressed ? 14 : 20) && dist >= (pressed ? 4 : 6)) { lastSpawn = now; emit(x, y, pressed ? (dist > 24 ? 5 : 3) : (dist > 28 ? 3 : 2)); }
    }
    // a drag of a picture (the page's pictures can be dragged) stops the pointer events; the drag's own events carry on the trail
    function onDragOver(e) { if (e.clientX === 0 && e.clientY === 0) return; moved(e.clientX, e.clientY, 1); }
    function onStop() { dragging = false; lastX = -1; lastY = -1; }

    resize();
    var cap = { capture: true, passive: true };
    window.addEventListener('pointerdown', onDown, cap);
    window.addEventListener('pointermove', onMove, cap);
    window.addEventListener('pointerup', onStop, cap);
    window.addEventListener('dragover', onDragOver, cap);
    window.addEventListener('dragend', onStop, cap);
    window.addEventListener('blur', onStop);
    window.addEventListener('resize', resize);

    return {
      destroy: function () {
        gone = true;
        if (raf) cancelAnimationFrame(raf);
        window.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onStop, true);
        window.removeEventListener('dragover', onDragOver, true);
        window.removeEventListener('dragend', onStop, true);
        window.removeEventListener('blur', onStop);
        window.removeEventListener('resize', resize);
      }
    };
  }

  window.keoLandingTrail = { create: create };
})();
