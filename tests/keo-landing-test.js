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
// change to a colour or to the veil over the pattern is caught; it is a measurement of one browser's drawing, not a reading of the standard.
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
async function launch(ext, profile, size) {
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: size,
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

    // ---- 1. the page at 1280 x 860: one scale for the whole 1920 x 1080 composition, centred
    const m = await frame.evaluate(() => {
      const s = keoLanding.state, q = (c) => s.root.querySelector(c), r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
      return { scale: s.scale, stage: r(s.stage), pod: r(s.pod.renderContext().shapeNode), sky: r(q('.lively-skywidget')), map: r(q('.kl-map-slot > div')), banner: r(q('.kl-banner')), headline: r(q('.kl-headline')),
        menubar: !!$world.get(/^MenuBar/), hidden: $world._MenuBarHidden === true, scrollSize: [document.documentElement.scrollWidth, document.documentElement.scrollHeight], doors: s.root.querySelectorAll('[data-kl]').length };
    });
    check('1280 x 860: the stage is scaled by 2/3 and centred (1280 x 720, 70 px down)', Math.abs(m.scale - 2 / 3) < 0.001 && near(m.stage, [0, 70, 1280, 720], 1), m);
    check('1280 x 860: the player sits at its place on the design (1111, 405, 132 x 248)', near(m.pod, [1111, 405, 132, 248], 3), m.pod);
    check('1280 x 860: the sky widget (22, 77) and the map (16, 153, 1248 x 240) sit at their places', near(m.sky, [22, 77, 171, 49], 2) && near(m.map, [16, 153, 1248, 240], 2), { sky: m.sky, map: m.map });
    check('the banner and the headline are each on one line', m.banner[3] < 90 && m.headline[3] < 60, { banner: m.banner, headline: m.headline });
    check('no menu bar over the page, and nothing scrolls', !m.menubar && m.hidden && m.scrollSize[0] <= 1280 && m.scrollSize[1] <= 860, m);
    check('the three buttons are there (the door, Sign in, Create a passkey)', m.doors === 3, m.doors);
    await page.screenshot({ path: path.join(WORK, 'landing-1280.png') });

    // ---- 2. a bigger window: scale 1, the design's own pixels
    await page.setViewportSize({ width: 1920, height: 1080 });
    await sleep(800);
    const big = await frame.evaluate(() => { const s = keoLanding.state, b = s.pod.renderContext().shapeNode.getBoundingClientRect(), g = s.stage.getBoundingClientRect(); return { scale: s.scale, stage: [Math.round(g.left), Math.round(g.top), Math.round(g.width), Math.round(g.height)], pod: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)] }; });
    check('1920 x 1080: scale 1, the stage fills the window, the player is at (1667, 502, 198 x 372) as the design has it', big.scale === 1 && near(big.stage, [0, 0, 1920, 1080], 1) && near(big.pod, [1667, 502, 198, 372], 2), big);
    await page.setViewportSize({ width: 2400, height: 1000 });
    await sleep(800);
    const wide = await frame.evaluate(() => { const g = keoLanding.state.stage.getBoundingClientRect(); return { scale: keoLanding.state.scale, stage: [Math.round(g.left), Math.round(g.top), Math.round(g.width), Math.round(g.height)] }; });
    check('2400 x 1000 (wider than the design): scaled by the height, centred sideways, the whole picture shown', Math.abs(wide.scale - 1000 / 1080) < 0.001 && near(wide.stage, [(2400 - 1920 * 1000 / 1080) / 2, 0, 1920 * 1000 / 1080, 1000], 1), wide);
    await page.setViewportSize({ width: 1280, height: 860 });
    await sleep(800);

    // ---- 3. what is on it: the package's own fonts and pictures, nothing from outside
    const assets = await frame.evaluate(() => ({
      fonts: Array.from(document.fonts).filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '') + ' ' + f.weight + ' ' + f.style),
      imgs: Array.from(keoLanding.state.root.querySelectorAll('img')).map((i) => [i.getAttribute('src'), i.naturalWidth > 0]),
      type: { banner: getComputedStyle(keoLanding.state.root.querySelector('.kl-banner')).fontFamily, go: getComputedStyle(keoLanding.state.root.querySelector('.kl-go')).fontSize + ' ' + getComputedStyle(keoLanding.state.root.querySelector('.kl-go')).fontWeight,
        create: getComputedStyle(keoLanding.state.root.querySelector('.kl-create')).fontSize + ' ' + getComputedStyle(keoLanding.state.root.querySelector('.kl-create')).fontStyle }
    }));
    check('the three type families are the package\'s own files, loaded (Jost 400 and 600, Silkscreen 700, Cormorant Garamond 500 and 400 italic)',
      ['Jost 400 normal', 'Jost 600 normal', 'Silkscreen 700 normal', 'Cormorant Garamond 500 normal', 'Cormorant Garamond 400 italic'].every((f) => assets.fonts.includes(f)), assets.fonts);
    check('every picture on the page loaded (the door, postcard, collectibles, cartridge and polaroid)', assets.imgs.length === 5 && assets.imgs.every((i) => i[1]), assets.imgs);
    check('the polaroid is the file polaroid.webp', assets.imgs.some((i) => i[0] === 'landing/img/polaroid.webp'), assets.imgs);
    check('the buttons keep their own type (Sign in 19px at 600, Create a passkey 23px italic)', assets.type.go === '19px 600' && assets.type.create === '23px italic', assets.type);
    const bad = outside.filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u));
    console.log('INFO requests outside the package: ' + JSON.stringify(outside));
    check('nothing outside the package is asked for, except the Musicpod\'s own player script (the package\'s policy blocks it)', bad.length === 0, bad);


    // ---- 3b. the colours of the text, measured against what is drawn under it
    const TEXT = ['.kl-h-small', '.kl-h-card', '.kl-body', '.kl-body-s', '.kl-sub', '.kl-create', '.kl-door span'];
    const boxes = await frame.evaluate((sels) => sels.map((s) => Array.from(document.querySelectorAll(s)).map((e) => {
      const b = e.getBoundingClientRect(), c = getComputedStyle(e);
      return { s, text: e.textContent.slice(0, 20), box: [b.left, b.top, b.width, b.height].map(Math.round), color: c.color, visible: b.width > 2 && b.height > 2 };
    })).flat().filter((x) => x.visible), TEXT);
    const head = await frame.evaluate(() => { const e = document.querySelector('.kl-headline'), b = e.getBoundingClientRect(); return { box: [b.left, b.top, b.width, b.height].map(Math.round), stops: (getComputedStyle(e).backgroundImage.match(/rgb\([^)]*\)/g) || []) }; });
    await frame.evaluate(() => { const s = document.createElement('style'); s.id = 'kl-test-hide'; s.textContent = '.kl-root h1,.kl-root h2,.kl-root h3,.kl-root p,.kl-root button span,.kl-root .kl-quiet{color:transparent !important;-webkit-text-fill-color:transparent !important;-webkit-text-stroke:0 !important;text-shadow:none !important;text-decoration-color:transparent !important}.kl-root .kl-headline{background:none !important}'; document.head.appendChild(s); });
    await sleep(300);
    const bare = (await page.screenshot({ type: 'png' })).toString('base64');
    await frame.evaluate(() => document.getElementById('kl-test-hide').remove());
    const contrast = await page.evaluate(async ({ bare, boxes, head }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + bare; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const under = (box) => { const d = x.getImageData(box[0], box[1], Math.min(box[2], c.width - box[0]), Math.min(box[3], c.height - box[1])).data; const out = []; for (let i = 0; i < d.length; i += 16) out.push(lum(d[i], d[i + 1], d[i + 2])); return out; };
      const worst = [];
      for (const b of boxes) { const t = rgb(b.color), tl = lum(t[0], t[1], t[2]); worst.push({ s: b.s, text: b.text, color: b.color, min: Math.min.apply(null, under(b.box).map((l) => ratio(tl, l))) }); }
      const hb = under(head.box), hl = Math.min.apply(null, hb), hh = Math.max.apply(null, hb);
      const stops = head.stops.map((s) => { const t = rgb(s), tl = lum(t[0], t[1], t[2]); return { stop: s, min: Math.min(ratio(tl, hl), ratio(tl, hh)) }; });
      return { worst, stops };
    }, { bare, boxes, head });
    const lowest = contrast.worst.reduce((a, b) => (b.min < a.min ? b : a), { min: 99 });
    console.log('INFO lowest text contrast: ' + lowest.min.toFixed(2) + ' (' + lowest.s + ' "' + lowest.text + '"), over ' + contrast.worst.length + ' lines of text; headline stops: ' + contrast.stops.map((s) => s.min.toFixed(2)).join(', '));
    check('every pink line of text is 4.5:1 or better against the darkest and the lightest pixel drawn under it', contrast.worst.length >= 8 && contrast.worst.every((w) => w.min >= 4.5), contrast.worst.filter((w) => w.min < 4.5));
    check('the headline\'s gradient stops are each 3:1 or better against the pixels under it (large type)', contrast.stops.length === 3 && contrast.stops.every((s) => s.min >= 3), contrast.stops);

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

  console.log(`\n${failed ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed} failed (${headless ? 'headless' : 'headed'})`);
  process.exit(failed ? 1 : 0);
})();
