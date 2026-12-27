// The landing page a signed-out person sees (world/keo-landing.js, landing/): drawn over the blank world, scaled to fit the window, with the
// kernel's map, sky widget and Musicpod given a place on it, and its buttons opening the kernel's sign-in and create dialogs, by real mouse and
// keyboard input.
// Usage: [KEO_HEADLESS=1] node keo-landing-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
// What it does NOT cover: a person signing in or creating an identity from those dialogs (tests/keo-gate-test.js does that from the same
// dialogs), a real authenticator, how the page looks (the screenshots are written to the work dir, a person has to look at them), the map with
// a real location, the Musicpod playing (it asks a video platform's server for its player, which the package's policy blocks and this test
// does not allow), the emulator's sound (a headless run has no audio output; only that its module loads without an error is seen), a
// phone-sized window, and any window size but the ones used here.
// The colour check measures the text against the pixels the page really draws under it (the text is made transparent for the picture), so a
// change to a colour or to a panel is caught; it is a measurement of one browser's drawing, not a reading of the standard. It is made in
// both the night and the day colouring, three screenshots each (the water moves, so the lightest and darkest pixel seen under a line is
// the lightest and darkest of those three). The pixel title (white letters, pink outline, drawn over the water, not on a panel) is NOT
// measured for contrast: it is large display type and what is claimed for it is only that it is drawn, reads (looked at by a person, in
// the screenshots written to the work dir) and moves.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); if (ok) passed++; else failed++; }
const near = (a, b, d) => Array.isArray(a) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= d);

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function launch(ext, profile, size, extra) {
  fs.rmSync(path.join(WORK, profile), { recursive: true, force: true });   // the night/day choice is kept in the profile: every run starts from none
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: size }, extra || {}, {
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  await sleep(2500);
  const id = 'keoapnoighmdpncpbfffhcdgdjgjmpdn';
  const page = await ctx.newPage();
  const outside = [], errors = [];
  page.on('request', (r) => { if (!/^(chrome-extension|data|blob|about):/.test(r.url())) outside.push(r.url().slice(0, 120)); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
  await page.goto('about:blank');
  await page.goto(`chrome-extension://${id}/start.html`);
  return { ctx, page, outside, errors };
}
async function waitFor(page, fn, what, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 40000)) {
    const f = worldFrame(page);
    if (f) { try { const r = await f.evaluate(fn); if (r) return f; } catch (e) { /* the frame is being replaced */ } }
    await sleep(300);
  }
  throw new Error('timed out waiting for ' + what);
}
const rect = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
// The dialog morphs the world holds, by name.
const dialogs = (frame) => frame.evaluate(() => { const out = []; (function walk(m) { if (/^Identity(Login|Register)Dialog$/.test(m.name)) out.push(m.name); (m.submorphs || []).forEach(walk); })($world); return out; });
// Is the dialog what the middle of its own box shows, i.e. drawn over the landing page and the map and not under them?
const dialogOnTop = (frame, name) => frame.evaluate((n) => {
  let d = null; (function walk(m) { if (m.name === n) d = m; (m.submorphs || []).forEach(walk); })($world);
  if (!d) return false;
  const b = d.renderContext().shapeNode.getBoundingClientRect();
  const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
  return !!el && d.renderContext().morphNode.contains(el);
}, name);
const closeDialogs = (frame) => frame.evaluate(() => { const all = []; (function walk(m) { if (/^Identity(Login|Register)Dialog$/.test(m.name)) all.push(m); (m.submorphs || []).forEach(walk); })($world); all.forEach((m) => m.remove()); return all.length; });

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT));
  fs.mkdirSync(WORK, { recursive: true });
  const ready = () => !!(window.keoLanding && keoLanding.state.root && keoLanding.state.pod && keoLanding.state.sky && keoLanding.state.map);
  let { ctx, page, outside, errors } = await launch(EXT, 'profile-landing', { width: 1280, height: 860 });
  try {
    const build = await page.evaluate(() => fetch('keo-build.json').then((r) => r.json()));
    check('the package says it carries the landing page', build.landing === true, build);
    let frame = await waitFor(page, ready, 'the landing page, its sky widget, map and player');
    await sleep(2500);

    // ---- 1. the page at 1280 x 860: one scale for the whole 1920 x 1168 composition, kept to the top edge (the spare height is below it)
    const m = await frame.evaluate(() => {
      const s = keoLanding.state, q = (c) => s.root.querySelector(c), r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
      return { scale: s.scale, stage: r(s.stage), pod: r(s.pod.renderContext().shapeNode), sky: r(q('.lively-skywidget')), theme: r(q('.kl-theme')), map: r(q('.kl-map-slot > div')), title: r(q('.kl-title')), headline: r(q('.kl-headline')),
        menubar: !!$world.get(/^MenuBar/), hidden: $world._MenuBarHidden === true, scrollSize: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], doors: s.root.querySelectorAll('[data-kl]').length };
    });
    check('1280 x 860: the stage is scaled by 2/3 and kept to the top edge (1280 x 779, 0 px down: the spare 81 px lie below it)', Math.abs(m.scale - 2 / 3) < 0.001 && near(m.stage, [0, 0, 1280, 779], 1), m);
    check('1280 x 860: the player sits at its place on the design (1111, 393, 132 x 248)', near(m.pod, [1111, 393, 132, 248], 3), m.pod);
    check('1280 x 860: the map (16, 127, 1248 x 253) sits at its place and the sky widget is centred in the top row, as high and as tall as the switch beside it', near(m.map, [16, 127, 1248, 253], 2) && Math.abs(m.sky[0] + m.sky[2] / 2 - 640) <= 2 && Math.abs(m.sky[1] - m.theme[1]) <= 1 && Math.abs(m.sky[3] - m.theme[3]) <= 1 && m.sky[2] > 120 && m.sky[2] < 400, { sky: m.sky, theme: m.theme, map: m.map });
    check('the title and the headline are each on one line', m.title[3] < 90 && m.headline[3] < 60, { title: m.title, headline: m.headline });
    check('no menu bar over the page, and nothing scrolls', !m.menubar && m.hidden && m.scrollSize[0] <= 1280 && m.scrollSize[1] <= 860, m);
    check('the three buttons are there (the door, Sign in, Create a passkey)', m.doors === 3, m.doors);
    await page.screenshot({ path: path.join(WORK, 'landing-1280.png') });

    // ---- 2. a bigger window: scale 1, the design's own pixels
    await page.setViewportSize({ width: 1920, height: 1168 });
    await sleep(800);
    const big = await frame.evaluate(() => { const s = keoLanding.state, b = s.pod.renderContext().shapeNode.getBoundingClientRect(), g = s.stage.getBoundingClientRect(); return { scale: s.scale, stage: [Math.round(g.left), Math.round(g.top), Math.round(g.width), Math.round(g.height)], pod: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] }; });
    check('1920 x 1168: scale 1, the stage fills the window, the player is at (1667, 590, 198 x 372) as the design has it', big.scale === 1 && near(big.stage, [0, 0, 1920, 1168], 1) && near(big.pod, [1667, 590, 198, 372], 2), big);
    await page.setViewportSize({ width: 2400, height: 1000 });
    await sleep(800);
    const wide = await frame.evaluate(() => { const g = keoLanding.state.stage.getBoundingClientRect(); return { scale: keoLanding.state.scale, stage: [Math.round(g.left), Math.round(g.top), Math.round(g.width), Math.round(g.height)] }; });
    check('2400 x 1000 (wider than the design): scaled by the height, centred sideways, the whole picture shown', Math.abs(wide.scale - 1000 / 1168) < 0.001 && near(wide.stage, [(2400 - 1920 * 1000 / 1168) / 2, 0, 1920 * 1000 / 1168, 1000], 1), wide);
    // taller than the design's shape: the scale comes from the width, and the spare height must lie BELOW the page, not above the header
    await page.setViewportSize({ width: 1400, height: 1400 });
    await sleep(800);
    const tall = await frame.evaluate(() => { const s = keoLanding.state, g = s.stage.getBoundingClientRect(), t = s.root.querySelector('.kl-theme').getBoundingClientRect();
      return { scale: s.scale, stage: [Math.round(g.left), Math.round(g.top), Math.round(g.width), Math.round(g.height)], themeTop: t.top }; });
    check('1400 x 1400 (taller than the design): scaled by the width, the stage kept to the top edge and the header buttons their own 18 design pixels (13 px) from it, the spare height below',
      Math.abs(tall.scale - 1400 / 1920) < 0.001 && near(tall.stage, [0, 0, 1400, 1168 * 1400 / 1920], 1) && Math.abs(tall.themeTop - 18 * 1400 / 1920) <= 1, tall);
    await page.setViewportSize({ width: 1280, height: 860 });
    await sleep(800);

    // ---- 3. what is on it: the package's own fonts and pictures, nothing from outside
    const assets = await frame.evaluate(() => ({
      fonts: Array.from(document.fonts).filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '') + ' ' + f.weight + ' ' + f.style),
      imgs: Array.from(keoLanding.state.root.querySelectorAll('img')).map((i) => [i.getAttribute('src'), i.naturalWidth > 0]),
      type: { go: getComputedStyle(keoLanding.state.root.querySelector('.kl-go')).fontSize + ' ' + getComputedStyle(keoLanding.state.root.querySelector('.kl-go')).fontWeight,
        create: getComputedStyle(keoLanding.state.root.querySelector('.kl-create')).fontSize + ' ' + getComputedStyle(keoLanding.state.root.querySelector('.kl-create')).fontStyle }
    }));
    check('the four type families are the package\'s own files, loaded (Jost 400 and 600, Pixelify Sans 700, Fredoka 700, Cormorant Garamond 400 italic)',
      ['Jost 400 normal', 'Jost 600 normal', 'Pixelify Sans 700 normal', 'Fredoka 700 normal', 'Cormorant Garamond 400 italic'].every((f) => assets.fonts.includes(f)), assets.fonts);
    check('every picture on the page loaded (the postcard, collectibles, cartridge and polaroid; the door and the star are drawn, not pictures)', assets.imgs.length === 4 && assets.imgs.every((i) => i[1]), assets.imgs);
    check('the polaroid is the file polaroid.webp', assets.imgs.some((i) => i[0] === 'landing/img/polaroid.webp'), assets.imgs);
    check('the buttons keep their own type (Sign in 19px at 600, Create a passkey 23px italic)', assets.type.go === '19px 600' && assets.type.create === '23px italic', assets.type);
    const bad = outside.filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u));
    console.log('INFO requests outside the package: ' + JSON.stringify(outside));
    check('nothing outside the package is asked for, except the Musicpod\'s own player script (the package\'s policy blocks it)', bad.length === 0, bad);


    // ---- 3b. the colours of the text, measured against what is drawn under it: in the night colouring (the page starts in it) and then in the day one
    const TEXT = ['.kl-h-small', '.kl-h-card', '.kl-body', '.kl-body-s', '.kl-sub', '.kl-create', '.kl-door span', '.kl-theme span', '.lively-skywidget'];
    const measure = async () => {
      const boxes = await frame.evaluate((sels) => sels.map((s) => Array.from(document.querySelectorAll(s)).map((e) => {
        const b = e.getBoundingClientRect(), c = getComputedStyle(e);
        const icon = s === '.lively-skywidget' ? 44 : 0;   // the kernel's moon, sun or planet sign is a picture at the start of the line: only the words are measured
        return { s, text: e.textContent.slice(0, 20), box: [b.left + icon, b.top, b.width - icon, b.height].map(Math.round), color: c.color, visible: b.width > 2 && b.height > 2 };
      })).flat().filter((x) => x.visible), TEXT);
      const head = await frame.evaluate(() => { const e = document.querySelector('.kl-headline'), b = e.getBoundingClientRect(); return { box: [b.left, b.top, b.width, b.height].map(Math.round), stops: (getComputedStyle(e).backgroundImage.match(/rgb\([^)]*\)/g) || []) }; });
      await frame.evaluate(() => { const s = document.createElement('style'); s.id = 'kl-test-hide'; s.textContent = '.kl-root h1,.kl-root h2,.kl-root h3,.kl-root p,.kl-root button span,.kl-root .kl-quiet{color:transparent !important;-webkit-text-fill-color:transparent !important;-webkit-text-stroke:0 !important;text-shadow:none !important;text-decoration-color:transparent !important}.kl-root .kl-headline{background:none !important}.kl-root .lively-skywidget{color:transparent !important;-webkit-text-fill-color:transparent !important}'; document.head.appendChild(s); });
      await sleep(300);
      const shots = [];
      for (let i = 0; i < 3; i++) { shots.push((await page.screenshot({ type: 'png' })).toString('base64')); await sleep(500); }   // the water moves: three moments
      await frame.evaluate(() => document.getElementById('kl-test-hide').remove());
      return page.evaluate(async ({ shots, boxes, head }) => {
        const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const worst = boxes.map((b) => ({ s: b.s, text: b.text, color: b.color, min: 99 }));
        const stops = head.stops.map((s) => ({ stop: s, min: 99 }));
        for (const shot of shots) {
          const img = new Image(); img.src = 'data:image/png;base64,' + shot; await img.decode();
          const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
          const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
          const under = (box) => { const d = x.getImageData(box[0], box[1], Math.min(box[2], c.width - box[0]), Math.min(box[3], c.height - box[1])).data; const out = []; for (let i = 0; i < d.length; i += 16) out.push(lum(d[i], d[i + 1], d[i + 2])); return out; };
          boxes.forEach((b, i) => { const t = rgb(b.color), tl = lum(t[0], t[1], t[2]); worst[i].min = Math.min(worst[i].min, Math.min.apply(null, under(b.box).map((l) => ratio(tl, l)))); });
          const hb = under(head.box), hl = Math.min.apply(null, hb), hh = Math.max.apply(null, hb);
          head.stops.forEach((s, i) => { const t = rgb(s), tl = lum(t[0], t[1], t[2]); stops[i].min = Math.min(stops[i].min, ratio(tl, hl), ratio(tl, hh)); });
        }
        return { worst, stops };
      }, { shots, boxes, head });
    };
    const reportContrast = (name, contrast) => {
      const lowest = contrast.worst.reduce((a, b) => (b.min < a.min ? b : a), { min: 99 });
      console.log('INFO ' + name + ': lowest text contrast ' + lowest.min.toFixed(2) + ' (' + lowest.s + ' "' + lowest.text + '"), over ' + contrast.worst.length + ' lines of text; headline stops: ' + contrast.stops.map((s) => s.min.toFixed(2)).join(', '));
      check(name + ': every line of text is 4.5:1 or better against the darkest and the lightest pixel drawn under it, over three moments of the water', contrast.worst.length >= 10 && contrast.worst.every((w) => w.min >= 4.5), contrast.worst.filter((w) => w.min < 4.5));
      check(name + ': the headline\'s gradient stops are each 3:1 or better against the pixels under it (large type)', contrast.stops.length === 6 && contrast.stops.every((s) => s.min >= 3), contrast.stops);
    };
    const themeNow = () => frame.evaluate(() => ({ attr: keoLanding.state.root.getAttribute('data-theme'), stored: localStorage.getItem('keo-landing-theme'), label: document.querySelector('.kl-theme').textContent.trim(), pressed: document.querySelector('.kl-theme').getAttribute('aria-pressed') }));
    const skyNow = () => frame.evaluate(() => { const e = document.querySelector('.lively-skywidget'), c = getComputedStyle(e), n = (v) => (v.match(/[\d.]+/g) || []).slice(0, 3).map(Number), l = (a) => 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
      return { text: e.textContent.trim().slice(0, 40), bg: c.backgroundColor, color: c.color, bgLum: l(n(c.backgroundColor)), textLum: l(n(c.color)) }; });
    const start = await themeNow();
    check('the page starts in the night colouring, with no choice kept yet', start.attr === 'night' && start.stored === null && start.label === 'Night' && start.pressed === 'false', start);
    const skyNight = await skyNow();
    check('night: the sky widget is a dark pill with light words, and has something to say', skyNight.text.length > 5 && skyNight.bgLum < 60 && skyNight.textLum > 180, skyNight);
    reportContrast('night', await measure());
    await page.screenshot({ path: path.join(WORK, 'landing-night.png') });

    // ---- 3c. the water, the night/day switch and the title: by real mouse and keyboard input
    const waterStats = () => frame.evaluate(() => { const c = document.querySelector('.kl-water'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let t = 0, n = 0; const seen = new Set();
      for (let i = 0; i < d.length; i += 4 * 97) { t += d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722; n++; seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)); }
      const r = c.getBoundingClientRect(); return { mean: t / n, colours: seen.size, w: c.width, h: c.height, rect: [r.left, r.top, r.width, r.height].map(Math.round), under: getComputedStyle(c).zIndex, events: getComputedStyle(c).pointerEvents }; });
    const patch = (x, y) => frame.evaluate((p) => Array.from(document.querySelector('.kl-water').getContext('2d').getImageData(p.x - 30, p.y - 30, 60, 60).data), { x, y });
    const diff = (a, b) => { let t = 0; for (let i = 0; i < a.length; i += 4) t += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return t / (a.length / 4); };
    const nightWater = await waterStats();
    check('the water is a canvas the size of the window (1280 x 860), under the stage, never in the way of a click, and not one flat colour',
      nightWater.w === 1280 && nightWater.h === 860 && near(nightWater.rect, [0, 0, 1280, 860], 1) && nightWater.under === '0' && nightWater.events === 'none' && nightWater.colours > 8, nightWater);   // 8: a loose floor, only against a blank or flat picture (night water measured 18 distinct 5-bit colours)
    const P = { x: 100, y: 760 }, C = { x: 1180, y: 760 };
    const p1 = await patch(P.x, P.y), c1 = await patch(C.x, C.y);
    await page.mouse.move(60, 740); for (let i = 1; i <= 6; i++) { await page.mouse.move(60 + i * 14, 740 + i * 7); await sleep(30); }
    await sleep(120);
    const changeP = diff(p1, await patch(P.x, P.y)), changeC = diff(c1, await patch(C.x, C.y));
    console.log('INFO water: mean change of the 60 x 60 patch the pointer crossed ' + changeP.toFixed(1) + ', of a patch far away ' + changeC.toFixed(1));
    check('the pointer moving over the water stirs it where it passes (the patch under it changes at least three times as much as one far away)', changeP > 3 * changeC && changeP > 10, { changeP, changeC });

    // the trail: a real sweep of the mouse leaves sparkles on a canvas that takes no clicks; the colours are read back from the canvas
    const trailStats = () => frame.evaluate(() => { const c = document.querySelector('.kl-trail'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let pink = 0, blue = 0, lit = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 120) continue; lit++; const r = d[i], g = d[i + 1], b = d[i + 2]; if (r > 200 && r - g > 70 && b > 120 && b < 235) pink++; else if (b > 200 && r < 150 && b - r > 90) blue++; }
      const q = getComputedStyle(c), r = c.getBoundingClientRect(), k = Math.min(window.devicePixelRatio || 1, 2); return { pink, blue, lit, sparkles: +c.getAttribute('data-active-sparkles'), w: Math.round(r.width), h: Math.round(r.height), pixelsOk: c.width === Math.floor(window.innerWidth * k) && c.height === Math.floor(window.innerHeight * k), events: q.pointerEvents, z: q.zIndex }; });   // the canvas is drawn at the screen's pixel density (up to 2), so its size in pixels is the window's times that
    const sweep = async () => { await page.mouse.move(200, 300); let best = null; for (let i = 1; i <= 26; i++) { await page.mouse.move(200 + i * 34, 300 + Math.sin(i / 3) * 60); await sleep(12); if (i > 16 && i % 3 === 0) { const t = await trailStats(); if (!best || t.lit > best.lit) best = t; } } return best; };
    const night1 = await sweep();
    console.log('INFO trail, night: ' + JSON.stringify(night1));
    check('the trail is a canvas the size of the window over the stage that takes no clicks, and a real sweep of the mouse leaves sparkles on it', night1.w === 1280 && night1.h === 860 && night1.pixelsOk && night1.events === 'none' && night1.z === '2' && night1.sparkles > 5 && night1.lit > 200, night1);
    check('night: the sparkles are white and blue (azure and ice with a blue glow), none of them pink', night1.blue > 20 && night1.pink === 0, night1);
    await page.mouse.move(5, 5);

    // the title: blocks, then the pointer breaks them and they come back
    const ttl = await frame.evaluate(() => { const h = document.querySelector('.kl-title'), c = document.querySelector('.kl-title-canvas'); return { text: h.textContent, drawn: h.classList.contains('kl-title-drawn'), color: getComputedStyle(h).color, blocks: +c.getAttribute('data-total-blocks'), star: !!h.querySelector('.kl-star'), name: h.tagName }; });
    check('the title says "travel back to the future", is drawn as thousands of pixel blocks (the heading itself transparent), and has its star', ttl.name === 'H1' && ttl.text === 'travel back to the future' && ttl.drawn && ttl.color === 'rgba(0, 0, 0, 0)' && ttl.blocks > 2000 && ttl.star, ttl);
    // the star: over the last letter (the e), tipped, with its points rounded off by a round-joined stroke; it must not drift off the word
    const starAt = await frame.evaluate(() => { const l = document.querySelector('.kl-last'), st = document.querySelector('.kl-star'), a = l.getBoundingClientRect(), b = st.getBoundingClientRect(), p = st.querySelector('path'), k = keoLanding.state.scale;
      return { letter: l.textContent, star: [b.left, b.top, b.right, b.bottom].map(Math.round), last: [a.left, a.top, a.right, a.bottom].map(Math.round), k, join: getComputedStyle(p).strokeLinejoin, tip: getComputedStyle(st).transform, centre: (b.left + b.right) / 2 }; });
    check('the star sits just above the last letter ("e"), not off to the side: its centre is over that letter\'s box (give or take half a star) and its bottom is above the letter\'s middle',
      starAt.letter === 'e' && starAt.centre >= starAt.last[0] - 0.5 * (starAt.star[2] - starAt.star[0]) && starAt.centre <= starAt.last[2] + 0.5 * (starAt.star[2] - starAt.star[0]) && starAt.star[3] <= (starAt.last[1] + starAt.last[3]) / 2 && starAt.star[3] >= starAt.last[1] - 40 * starAt.k, starAt);
    check('the star is tipped and its edges are soft (a round-joined stroke, not a sharp point)', starAt.join === 'round' && starAt.tip !== 'none' && starAt.tip !== 'matrix(1, 0, 0, 1, 0, 0)', starAt);
    const active = () => frame.evaluate(() => +document.querySelector('.kl-title-canvas').getAttribute('data-active-blocks'));
    let calm = false; for (let i = 0; i < 60 && !calm; i++) { calm = (await active()) === 0; if (!calm) await sleep(100); }
    const tb = await frame.evaluate(() => { const b = document.querySelector('.kl-title').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; });
    let peak = 0;
    await page.mouse.move(tb[0] + 30, tb[1] + tb[3] / 2);
    for (let i = 1; i <= 14; i++) { await page.mouse.move(tb[0] + 30 + (tb[2] - 60) * i / 14, tb[1] + tb[3] / 2); peak = Math.max(peak, await active()); await sleep(30); }
    for (let i = 0; i < 10; i++) { peak = Math.max(peak, await active()); await sleep(40); }
    check('the title was still before the pointer came, and the pointer sweeping across it knocked many blocks loose (peak over 100)', calm && peak > 100, { calm, peak });
    let back = false; for (let i = 0; i < 50 && !back; i++) { back = (await active()) === 0; if (!back) await sleep(100); }
    check('the blocks spring back into the letters within five seconds', back, await active());
    await page.mouse.move(5, 5);

    // the switch: a real click, then the keyboard
    await frame.locator('.kl-theme').click();
    await sleep(900);
    const day = await themeNow(), dayWater = await waterStats();
    check('a click on the switch makes the page day: the colours, the label, the pressed state, and the choice is kept', day.attr === 'day' && day.stored === 'day' && day.label === 'Day' && day.pressed === 'true', day);
    console.log('INFO water brightness: night ' + nightWater.mean.toFixed(1) + ', day ' + dayWater.mean.toFixed(1));
    check('the water turns light (day is at least twice as bright as night)', dayWater.mean > 2 * nightWater.mean, { night: nightWater.mean, day: dayWater.mean });
    await sleep(1200);   // the sparkles of the night sweep have all faded
    const day1 = await sweep();
    console.log('INFO trail, day: ' + JSON.stringify(day1));
    check('day: the same sweep leaves pink and sky-blue sparkles (so they show on pale water; the night sweep left no pink)', day1.pink > 20 && day1.blue > 20 && day1.sparkles > 5, day1);
    await page.mouse.move(5, 5);
    const skyDay = await skyNow();
    check('day: the same sky widget is a light pill with dark words (it follows the switch, not the real sun), the words unchanged', skyDay.bgLum > 180 && skyDay.textLum < 60 && skyDay.text.length > 5, skyDay);
    reportContrast('day', await measure());
    await page.screenshot({ path: path.join(WORK, 'landing-day.png') });
    await frame.locator('.kl-theme').focus();
    await page.keyboard.press('Enter');
    await sleep(500);
    const keyed = await themeNow();
    check('Enter on the focused switch makes it night again, and the choice is kept', keyed.attr === 'night' && keyed.stored === 'night' && keyed.label === 'Night', keyed);
    await frame.locator('.kl-theme').click();
    await sleep(400);
    await page.reload();
    frame = await waitFor(page, ready, 'the landing page after a reload');
    await sleep(2500);
    const kept = await themeNow();
    check('after a reload the page is day, as it was left (the choice is remembered on this device)', kept.attr === 'day' && kept.stored === 'day', kept);
    await frame.locator('.kl-theme').click();
    await sleep(400);
    check('and a click puts it back to night, for the rest of this run', (await themeNow()).attr === 'night', await themeNow());

    // ---- 4. real clicks: each of the three opens the kernel's dialog, drawn over the page and the map
    const press = async (sel, name) => {
      check('before: no dialog open', (await dialogs(frame)).length === 0, await dialogs(frame));
      await frame.locator(sel).click();
      let n = [], on = false;
      for (let i = 0; i < 40 && !n.includes(name); i++) { n = await dialogs(frame); if (!n.includes(name)) await sleep(300); }
      await sleep(600);
      on = await dialogOnTop(frame, name);
      return { n, on };
    };
    let r = await press('.kl-go', 'IdentityLoginDialog');
    check('a click on Sign in opens the sign-in dialog, over the page', r.n.includes('IdentityLoginDialog') && r.on, r);
    await page.screenshot({ path: path.join(WORK, 'landing-dialog.png') });
    await closeDialogs(frame);
    r = await press('.kl-door', 'IdentityLoginDialog');
    check('a click on the door (Get started) opens the sign-in dialog, over the page', r.n.includes('IdentityLoginDialog') && r.on, r);
    await closeDialogs(frame);
    r = await press('.kl-create', 'IdentityRegisterDialog');
    check('a click on "New here? Create a passkey" opens the create dialog, over the page', r.n.includes('IdentityRegisterDialog') && r.on, r);
    await closeDialogs(frame);
    await frame.locator('.kl-go').focus();
    await page.keyboard.press('Enter');
    let k = [];
    for (let i = 0; i < 40 && !k.includes('IdentityLoginDialog'); i++) { await sleep(300); k = await dialogs(frame); }
    check('the keyboard works too: Enter on the focused Sign in opens the dialog', k.includes('IdentityLoginDialog'), k);
    await closeDialogs(frame);


    // ---- 4b. the cartridge: a real click loads femtoBoy into a panel over the page, a real key reaches the game, "Take it out" removes it
    const stageOf = () => frame.evaluate(() => document.querySelector('.kl-cart-card').getAttribute('data-stage'));
    const waitStage = async (name) => { let s = ''; for (let i = 0; i < 100 && s !== name; i++) { s = await stageOf(); if (s !== name) await sleep(300); } return s; };
    const screenSig = () => frame.evaluate(() => { const c = document.querySelector('.kl-console canvas'); if (!c) return null; const d = c.getContext('2d').getImageData(0, 0, 160, 144).data; const seen = new Set(); let h = 0; for (let i = 0; i < d.length; i += 4) { seen.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0; } return { colours: seen.size, hash: h }; });
    const idle = await frame.evaluate(() => ({ stage: document.querySelector('.kl-cart-card').getAttribute('data-stage'), panel: document.querySelector('.kl-console').hidden, loaded: typeof window.FemtoBoyModule, caption: document.querySelector('.kl-cart-idle').textContent }));
    check('before a click: the cartridge is idle, no panel, and the emulator is not even loaded', idle.stage === 'idle' && idle.panel && idle.loaded === 'undefined' && /Load a cartridge/.test(idle.caption), idle);
    const outsideBefore = outside.length;
    await frame.locator('.kl-cart').click();
    check('a click on the cartridge loads femtoBoy and the game starts', (await waitStage('playing')) === 'playing', await stageOf());
    await sleep(1500);
    const shown = await frame.evaluate(() => { const p = document.querySelector('.kl-console'), b = p.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { open: !p.hidden, over: p.contains(e), caption: document.querySelector('.kl-cart-title').textContent, status: document.querySelector('.kl-fb-status').textContent, focus: document.activeElement === p }; });
    check('the panel is open over the page, says what is playing, and has the keys', shown.open && shown.over && shown.status === 'Playing HimesQuest.gb' && /running/.test(shown.caption) && shown.focus, shown);
    await page.screenshot({ path: path.join(WORK, 'landing-cartridge.png') });
    const first = await screenSig();
    check('the game draws a picture (three or more colours; a flat screen is one)', first && first.colours >= 3, first);
    let changed = false;
    for (let i = 0; i < 8 && !changed; i++) { await page.keyboard.press('Enter'); await sleep(500); const s = await screenSig(); changed = !!s && s.hash !== first.hash; }
    check('real Enter presses reach the game (the picture changes)', changed, await screenSig());
    check('the emulator asked for nothing outside the package', outside.slice(outsideBefore).filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u)).length === 0, outside.slice(outsideBefore));
    await frame.locator('.kl-eject').click();
    const gone = await frame.evaluate(() => ({ stage: document.querySelector('.kl-cart-card').getAttribute('data-stage'), hidden: document.querySelector('.kl-console').hidden, empty: document.querySelector('.kl-console').childElementCount === 0, fb: keoLanding.state.fb === null }));
    check('"Take it out" closes the panel, empties it and stops the game', gone.stage === 'idle' && gone.hidden && gone.empty && gone.fb, gone);
    await frame.locator('.kl-cart').click();
    check('the cartridge goes in again after it was taken out', (await waitStage('playing')) === 'playing', await stageOf());
    await frame.locator('.kl-cart').click();
    check('a second click on the cartridge itself takes it out', (await stageOf()) === 'idle', await stageOf());
    await frame.locator('.kl-go').focus();
    await page.keyboard.press('Enter');
    let again = [];
    for (let i = 0; i < 40 && !again.includes('IdentityLoginDialog'); i++) { await sleep(300); again = await dialogs(frame); }
    check('with the cartridge out, the keys are the page\'s own again (Enter on Sign in)', again.includes('IdentityLoginDialog'), again);
    await closeDialogs(frame);

    // ---- 5. the Musicpod is the real one, and a click on its screen is a click on a morph
    const pod = await frame.evaluate(() => ({ type: keoLanding.state.pod.constructor.type, inWorld: $world.submorphs.includes(keoLanding.state.pod), has: !!keoLanding.state.pod.renderContext().shapeNode.querySelector('div') }));
    check('the player is the kernel\'s Musicpod morph, in the world', pod.type === 'lively.media.Musicpod' && pod.inWorld && pod.has, pod);
    check('no page error', errors.length === 0, errors);
  } catch (e) { check('the run went through', false, String(e && e.stack || e)); }
  await ctx.close();

  // ---- 6. a package whose landing page cannot be drawn still lets the person in: the blank world with the sign-in dialog open
  const broken = path.join(WORK, 'pkg-no-landing-css');
  try {
    fs.rmSync(broken, { recursive: true, force: true });
    fs.cpSync(EXT, broken, { recursive: true });
    fs.rmSync(path.join(broken, 'landing', 'landing.css'));
    const b = await launch(broken, 'profile-landing-broken', { width: 1280, height: 860 });
    try {
      const f = await waitFor(b.page, () => !!(window.$world && window.$world.submorphs && window.keo && keo.init && keo.init.startup && keo.init.startup.kind === 'gate'), 'the gate start');
      let n = [];
      for (let i = 0; i < 60 && !n.includes('IdentityLoginDialog'); i++) { await sleep(300); n = await dialogs(f); }
      check('without its stylesheet: no landing page, the blank world starts with the sign-in dialog open', n.includes('IdentityLoginDialog') && !(await f.evaluate(() => !!document.querySelector('.kl-root'))), n);
    } finally { await b.ctx.close(); }
  } catch (e) { check('the fallback run went through', false, String(e && e.stack || e)); }
  fs.rmSync(broken, { recursive: true, force: true });

  // ---- 7. a person who asks their system for less motion: the water is a still picture (the switch still changes its colour) and the title does not break
  try {
    const r = await launch(EXT, 'profile-landing-still', { width: 1280, height: 860 }, { reducedMotion: 'reduce' });
    try {
      const f = await waitFor(r.page, ready, 'the landing page with reduced motion');
      await sleep(2500);
      const stats = () => f.evaluate(() => { const c = document.querySelector('.kl-water'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let t = 0, n = 0; const seen = new Set();
        for (let i = 0; i < d.length; i += 4 * 97) { t += d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722; n++; seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)); }
        return { mean: t / n, colours: seen.size, energy: c.getAttribute('data-energy'), asked: matchMedia('(prefers-reduced-motion: reduce)').matches }; });
      const a = await stats();
      check('reduced motion reached the page, and the water is drawn as a still picture (a gradient, no wave loop ever ran)', a.asked && a.colours > 3 && a.energy === null, a);
      const tb = await f.evaluate(() => { const b = document.querySelector('.kl-title').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; });
      await r.page.mouse.move(tb[0] + 30, tb[1] + tb[3] / 2);
      let peak = 0;
      for (let i = 1; i <= 14; i++) { await r.page.mouse.move(tb[0] + 30 + (tb[2] - 60) * i / 14, tb[1] + tb[3] / 2); peak = Math.max(peak, await f.evaluate(() => +document.querySelector('.kl-title-canvas').getAttribute('data-active-blocks'))); await sleep(30); }
      const blocks = await f.evaluate(() => +document.querySelector('.kl-title-canvas').getAttribute('data-total-blocks'));
      check('the title is still drawn (blocks) but the pointer across it breaks none', blocks > 2000 && peak === 0, { blocks, peak });
      await r.page.mouse.move(200, 300);
      for (let i = 1; i <= 20; i++) { await r.page.mouse.move(200 + i * 34, 300 + Math.sin(i / 3) * 60); await sleep(12); }
      const spark = await f.evaluate(() => +document.querySelector('.kl-trail').getAttribute('data-active-sparkles'));
      check('and the mouse across the page leaves no sparkle trail', spark === 0, spark);
      await f.locator('.kl-theme').click();
      await sleep(600);
      const b = await stats();
      check('the switch still changes the still water to day (brighter)', b.mean > 2 * a.mean && b.energy === null, { night: a.mean, day: b.mean, energy: b.energy });
      check('no page error with reduced motion', r.errors.length === 0, r.errors);
    } finally { await r.ctx.close(); }
  } catch (e) { check('the reduced-motion run went through', false, String(e && e.stack || e)); }

  // ---- 8. a package without the water and the title scripts: the page is drawn without them and still lets the person in
  const bare = path.join(WORK, 'pkg-no-extras');
  try {
    fs.rmSync(bare, { recursive: true, force: true });
    fs.cpSync(EXT, bare, { recursive: true });
    fs.rmSync(path.join(bare, 'landing', 'water.js'));
    fs.rmSync(path.join(bare, 'landing', 'title.js'));
    fs.rmSync(path.join(bare, 'landing', 'trail.js'));
    const b = await launch(bare, 'profile-landing-bare', { width: 1280, height: 860 });
    try {
      const f = await waitFor(b.page, ready, 'the landing page without its water, title and trail scripts');
      await sleep(1500);
      const got = await f.evaluate(() => { const h = document.querySelector('.kl-title'); return { water: typeof window.keoLandingWater, title: typeof window.keoLandingTitle, trail: typeof window.keoLandingTrail, drawn: h.classList.contains('kl-title-drawn'), colour: getComputedStyle(h).color, text: h.textContent, root: !!document.querySelector('.kl-root') }; });
      check('without the three scripts the page is drawn, the title is plain type (white, outlined) and nothing is drawn as blocks', got.root && got.water === 'undefined' && got.title === 'undefined' && got.trail === 'undefined' && !got.drawn && got.colour === 'rgb(255, 255, 255)' && got.text === 'travel back to the future', got);
      await f.locator('.kl-go').click();
      let n = [];
      for (let i = 0; i < 40 && !n.includes('IdentityLoginDialog'); i++) { n = await dialogs(f); if (!n.includes('IdentityLoginDialog')) await sleep(300); }
      check('and Sign in still opens the sign-in dialog', n.includes('IdentityLoginDialog'), n);
    } finally { await b.ctx.close(); }
  } catch (e) { check('the run without the scripts went through', false, String(e && e.stack || e)); }
  fs.rmSync(bare, { recursive: true, force: true });

  console.log(`\n${failed ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed} failed (${headless ? 'headless' : 'headed'})`);
  process.exit(failed ? 1 : 0);
})();
