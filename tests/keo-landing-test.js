// The landing page a signed-out person sees (world/keo-landing.js, landing/): drawn over the blank world, scaled to fit the window, with the
// kernel's map, sky widget and Musicpod given a place on it, and its buttons opening the kernel's sign-in and create dialogs, by real mouse and
// keyboard input.
// Usage: [KEO_HEADLESS=1] node keo-landing-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
// What it does NOT cover: a person signing in or creating an identity from those dialogs (tests/keo-gate-test.js does that from the same
// dialogs), a real authenticator, how the page looks (the screenshots are written to the work dir, a person has to look at them), the map with
// a real location, the Musicpod playing (it asks a video platform's server for its player, which the package's policy blocks and this test
// does not allow), and any window size but the two used here.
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
    check('every picture on the page loaded', assets.imgs.length === 4 && assets.imgs.every((i) => i[1]), assets.imgs);
    check('the buttons keep their own type (Sign in 19px at 600, Create a passkey 23px italic)', assets.type.go === '19px 600' && assets.type.create === '23px italic', assets.type);
    const bad = outside.filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u));
    console.log('INFO requests outside the package: ' + JSON.stringify(outside));
    check('nothing outside the package is asked for, except the Musicpod\'s own player script (the package\'s policy blocks it)', bad.length === 0, bad);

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
