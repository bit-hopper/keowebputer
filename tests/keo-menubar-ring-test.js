// The OUTLINE of the floating menu bar (kernel MenuBar.js `applyRingStroke`, called by `applyPillChrome`): a stroke that runs left to right through the six colours of the
// contour-map banner (green, yellow, orange, red, purple, blue), 1.5 px wide, drawn as an overlay node on the bar's shape node. It replaced a 0.5 px pink ring made of an inset
// box-shadow. Checked in a real built package with a virtual authenticator, in the real world, by reading the DOM, by reading PIXELS of a real screenshot (at ONE device pixel per css
// pixel: see DPR below) and by real mouse clicks.
// What it shows:
//   - the package's two files agree: the colours in MenuBar.js are the banner's colours in BannerLines.js, in the same order (a change to one alone fails here);
//   - exactly one overlay on the bar, lying exactly over it, taking no clicks, above the entries, as round as the bar, cut to a ring (a mask of two layers, excluded) so it does not cover the
//     bar, mixed in oklab; the old pink inset ring gone from the shadow and the drop shadow still there;
//   - in the pixels: the exact colour of each stop at its place along the top edge and again along the bottom edge, colours between the stops that are neither neighbour (smooth, not banded),
//     green at the left end and blue at the right end of the rounded caps, nothing drawn outside the rounded corner, the inside of the bar not covered, the stroke two device pixels thick (the browser snaps 1.5 css px to whole pixels at one device pixel per css pixel);
//   - a real click on an entry still opens it (its pink highlight drawn), a real mouse over the stroke reaches the bar and not the overlay, the overlay takes no room (every entry and the bar
//     keep their places with it taken away);
//   - a window made narrower and wider again: the stroke follows the bar and its stops follow its width;
//   - drawing the chrome again and again leaves one overlay; a browser that cannot cut the ring (imitated by `CSS.supports` answering no) gets NO overlay and the old pink ring, and the
//     stroke comes back when it can; after a reload the stroke is there again; no page error, no request outside the package.
// NOT shown: a headed run, a real authenticator, a browser other than the one the test starts (the fallback is IMITATED), a display with a pixel ratio other than 1 (see DPR), the
// stroke over a very narrow window (a few hundred px), anything seen by a person.
// Usage: [KEO_HEADLESS=1] node tests/keo-menubar-ring-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir; needs the kernel's MenuBar.js
// of the change in the package)
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
// ONE device pixel per css pixel, on purpose. Asked for 2 (a context made with deviceScaleFactor 2) the page's screenshot is 2400 x 1600, but the world's frame still reports
// devicePixelRatio 1 (MEASURED in this browser, 2026-12-29; the cause was not traced), so the screenshot is the frame's 1x picture enlarged with smoothed edges: the 1.5 px stroke came out
// four rows thick with blurred rows on both sides, and a row sampled next to the bar's drop shadow looked lighter. Samples of such a picture say nothing about the stroke.
const DPR = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const errors = [];

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
const rgbToHex = (s) => '#' + s.match(/\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
const listOf = (src, re) => { const m = src.match(re); return m ? (m[1].match(/#[0-9a-fA-F]{6}/g) || []).map((s) => s.toLowerCase()) : null; };

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
async function rectOf(frame, pick) {
  const r = await frame.evaluate((src) => { const m = (new Function('return (' + src + ')'))()(); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, pick);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const centre = (r, what) => { if (!r) throw new Error('nothing there: ' + (what || '?')); return [r.x + r.w / 2, r.y + r.h / 2]; };

// the bar as the page holds it
const readBar = (frame) => frame.evaluate(() => {
  const bar = $world.get(/^MenuBar/);
  if (!bar || !bar.isGlobalMenuBar) return { bar: false };
  const node = bar.renderContext().shapeNode, M = lively.morphic.tools.MenuBar;
  const rect = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const rings = Array.from(node.childNodes).filter((c) => c.getAttribute && c.getAttribute('data-keo-menubar-ring'));
  const ring = rings[0], cs = ring && getComputedStyle(ring), bs = getComputedStyle(node);
  return {
    bar: true, rings: rings.length, barRect: rect(node), ringRect: ring ? rect(ring) : null, shadow: bs.boxShadow,
    bg: cs ? cs.backgroundImage : '', origin: cs ? cs.backgroundOrigin : '', mask: cs ? cs.maskImage : '', composite: cs ? cs.maskComposite : '', pe: cs ? cs.pointerEvents : '',
    pos: cs ? cs.position : '', z: cs ? cs.zIndex : '', radius: cs ? cs.borderRadius : '', pad: cs ? cs.padding : '',
    palette: M.RING_COLORS.slice(), width: M.RING_WIDTH, height: M.HEIGHT,
    entries: bar.submorphs.map((m) => ({ name: m.name, rect: rect(m.renderContext().shapeNode) })),
  };
});
async function waitForRing(frame, tries) {
  for (let i = 0; i < (tries || 60); i++) { const b = await readBar(frame).catch(() => ({ bar: false })); if (b.bar && b.rings >= 1 && b.entries.length > 3) return b; await sleep(250); }
  return readBar(frame);
}
// pixels of one screenshot of the page: [r, g, b, a] at each css point (page coordinates), read at device pixel floor(x * DPR), floor(y * DPR)
async function pixels(page, pts) {
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([b64, p, dpr]) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    return p.map(([px, py]) => Array.from(x.getImageData(Math.floor(px * dpr), Math.floor(py * dpr), 1, 1).data));
  }, [shot, pts, DPR]);
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + '); device pixel ratio ' + DPR);

  // ---- A. the package's files agree with each other -------------------------------------------------------------------------------------------------
  phase = 'A';
  const barSrc = fs.readFileSync(path.join(EXT, 'core', 'lively', 'morphic', 'tools', 'MenuBar.js'), 'utf8');
  const bannerSrc = fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', 'BannerLines.js'), 'utf8');
  const BAR = listOf(barSrc, /RING_COLORS:\s*\[([^\]]*)\]/), BANNER = listOf(bannerSrc, /var COLORS = \[([^\]]*)\]/);
  check('the package holds the stroke code', /applyRingStroke/.test(barSrc) && /data-keo-menubar-ring/.test(barSrc));
  check('the banner lists six colours', !!BANNER && BANNER.length === 6, BANNER);
  check('the bar lists the banner\'s six colours in the banner\'s order', !!BAR && JSON.stringify(BAR) === JSON.stringify(BANNER), { BAR, BANNER });
  const PALETTE = BANNER || [];

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'mb-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 }, deviceScaleFactor: DPR,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--disable-gpu'] }, headless ? { channel: 'chromium' } : {}));
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ } if (own) outside.push(r.method() + ' ' + u); });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    // the world's start page tries to load a video player script that its own policy refuses, and the browser prints a note about a sensor: neither belongs to the bar
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com\/iframe_api/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page);
    const reload = async () => { await page.reload(); await sleep(2500); frame = await waitForWorld(page); return waitForRing(frame); };
    const frameOffset = async () => (await frame.frameElement()).boundingBox();

    // ---- B. setup ----------------------------------------------------------------------------------------------------------------------------------
    phase = 'B';
    const made = await keoCall(frame, 'identity.create', { label: 'Reader', backup: 'skip' });
    check('(setup) an identity is made', made.ok, made);
    let b = await reload();
    check('(setup) after a reload the person is signed in and the menu bar is up with its entries', b.bar === true && b.entries.length > 3, { bar: b.bar, n: b.entries && b.entries.length });
    await sleep(800);
    errors.length = 0; outside.length = 0;

    // ---- C. what is on the page --------------------------------------------------------------------------------------------------------------------
    phase = 'C';
    b = await readBar(frame);
    check('exactly one stroke overlay is on the bar', b.rings === 1, b.rings);
    const near1 = (a, c) => Math.abs(a - c) <= 0.5;
    check('the overlay lies exactly over the bar', !!b.ringRect && near1(b.ringRect.x, b.barRect.x) && near1(b.ringRect.y, b.barRect.y) && near1(b.ringRect.w, b.barRect.w) && near1(b.ringRect.h, b.barRect.h), { ring: b.ringRect, bar: b.barRect });
    check('the bar is the 32 px pill', Math.abs(b.barRect.h - 32) < 0.6 && b.height === 32, b.barRect);
    const gotColours = (b.bg.match(/rgb\(\s*\d+,\s*\d+,\s*\d+\s*\)/g) || []).map(rgbToHex);
    check('the gradient runs through the banner\'s six colours in the banner\'s order', JSON.stringify(gotColours) === JSON.stringify(PALETTE), { gotColours, PALETTE });
    check('the page\'s own list of colours is the banner\'s', JSON.stringify(b.palette.map((s) => s.toLowerCase())) === JSON.stringify(PALETTE), b.palette);
    check('the colours are mixed in oklab (this browser knows how) and run left to right', /oklab/.test(b.bg) && /90deg/.test(b.bg), b.bg);
    check('the colours span the whole bar, not the bar less its ring', b.origin === 'border-box', b.origin);
    check('the stroke is 1.5 px wide', b.width === 1.5 && b.pad === '1.5px', { width: b.width, pad: b.pad });
    check('the overlay is as round as the bar (16 px radius)', b.radius === '16px', b.radius);
    check('the ring is cut out of the gradient: a mask of two layers, excluded from each other', (b.mask.match(/linear-gradient/g) || []).length === 2 && /exclude/.test(b.composite), { mask: b.mask, composite: b.composite });
    check('the overlay takes no clicks', b.pe === 'none', b.pe);
    check('the overlay is laid over the entries (positioned, above them)', b.pos === 'absolute' && Number(b.z) >= 1, { pos: b.pos, z: b.z });
    check('the old pink inset ring is gone from the shadow', !/inset/.test(b.shadow), b.shadow);
    check('the drop shadow is still there', /18px/.test(b.shadow), b.shadow);

    // ---- D. the pixels -----------------------------------------------------------------------------------------------------------------------------
    phase = 'D';
    const sampleAll = async (label, shotName) => {
      const bb = await readBar(frame), fo = await frameOffset();
      const L = fo.x + bb.barRect.x, T = fo.y + bb.barRect.y, W = bb.barRect.w, H = bb.barRect.h;
      const stops = [0.2, 0.4, 0.6, 0.8], mids = [0.1, 0.3, 0.5, 0.7, 0.9];
      const pts = [].concat(
        stops.map((f) => [L + f * W, T + 0.5]),             // 0..3  top edge at the stops (the middle of the stroke's first pixel row)
        stops.map((f) => [L + f * W, T + H - 0.5]),         // 4..7  bottom edge at the stops (its last pixel row)
        mids.map((f) => [L + f * W, T + 0.5]),              // 8..12 between the stops
        [[L + 0.5, T + H / 2], [L + W - 0.5, T + H / 2]],   // 13, 14 the ends of the caps (first and last pixel column)
        [[L + 1.5, T + 1.5]],                               // 15 outside the rounded corner
        [[L + 0.6 * W, T + 3.5]],                           // 16 just inside the stroke
        Array.from({ length: 6 }, (_, k) => [L + 0.4 * W, T - 1 + k + 0.5])  // 17..22 a column of whole pixels across the top edge, from one above the bar to four into it
      );
      const px = await pixels(page, pts);
      const names = ['yellow', 'orange', 'red', 'purple'];
      stops.forEach((f, i) => {
        const want = PALETTE[i + 1];
        check('[' + label + '] top edge at ' + Math.round(f * 100) + '% is ' + names[i] + ' (' + want + ')', dist(px[i], hex(want)) <= 24, { got: px[i], want });
        check('[' + label + '] bottom edge at ' + Math.round(f * 100) + '% is the same ' + names[i], dist(px[4 + i], hex(want)) <= 24, { got: px[4 + i], want });
      });
      mids.forEach((f, i) => {
        const lo = Math.floor(f * 5), a = hex(PALETTE[lo]), c = hex(PALETTE[lo + 1]);
        check('[' + label + '] at ' + Math.round(f * 100) + '% the colour is between its neighbours, neither of them (smooth, not banded)', dist(px[8 + i], a) > 40 && dist(px[8 + i], c) > 40, { got: px[8 + i], a: PALETTE[lo], c: PALETTE[lo + 1] });
      });
      // The two caps are read on the curve, where the edge is smoothed into what lies behind it, so the colour there is the stroke's mixed with the background: it is judged by which colour
      // leads (green, blue), not by its distance from the exact colour, which the straight edges above are.
      check('[' + label + '] the left end of the cap is green', px[13][1] > px[13][0] + 60 && px[13][1] > px[13][2] + 60, { got: px[13] });
      check('[' + label + '] the right end of the cap is blue', px[14][2] > px[14][0] + 80 && px[14][2] > px[14][1] + 30, { got: px[14] });
      check('[' + label + '] nothing of the stroke is drawn outside the rounded corner', dist(px[15], hex(PALETTE[0])) > 80, { got: px[15] });
      check('[' + label + '] the inside of the bar is not covered by the stroke (light inside, saturated red on the line)', px[16][1] > 150 && px[2][1] < 90, { inside: px[16], line: px[2] });
      const col = px.slice(17, 23), rows = col.map((p) => dist(p, hex(PALETTE[2])) <= 40);
      const thick = rows.filter(Boolean).length;
      check('[' + label + '] the stroke is two pixels thick (1.5 css px, snapped to whole pixels), with none above the bar and the inside of the bar light under it', thick === 2 && rows[0] === false && rows[1] === true && rows[2] === true && rows[3] === false, { rows, col });
      if (shotName) {
        const bx = Math.max(0, L - 6), by = Math.max(0, T - 6), vw = page.viewportSize().width;
        await page.screenshot({ path: path.join(WORK, shotName), clip: { x: bx, y: by, width: Math.min(vw - bx, W + 12), height: H + 24 } });
      }
    };
    await sampleAll('1200 wide', 'bar-1200.png');

    // ---- E. clicks ---------------------------------------------------------------------------------------------------------------------------------
    phase = 'E';
    const windowsEntry = '() => $world.get(/^MenuBar/).submorphs.filter((m) => m.name === "LivelyWindowsMenuBarEntry")[0]';
    const entryState = () => frame.evaluate(() => { const e = $world.get(/^MenuBar/).submorphs.filter((m) => m.name === 'LivelyWindowsMenuBarEntry')[0]; return e ? { open: !!e.menu, fill: getComputedStyle(e.renderContext().shapeNode).backgroundColor } : null; });
    const overRing = await frame.evaluate(() => {
      const bar = $world.get(/^MenuBar/), node = bar.renderContext().shapeNode, ring = Array.from(node.childNodes).find((c) => c.getAttribute && c.getAttribute('data-keo-menubar-ring'));
      const r = node.getBoundingClientRect(), el = document.elementFromPoint(r.x + r.width * 0.45, r.y + 0.75);
      return { hit: !!el, notRing: !!el && el !== ring && !ring.contains(el), inBar: !!el && node.contains(el) };
    });
    check('a point on the stroke reaches the bar, not the overlay', overRing.hit && overRing.notRing && overRing.inBar, overRing);
    const e0 = await entryState();
    check('(setup) the windows entry is shut and not highlighted', e0 && e0.open === false && e0.fill !== 'rgb(240, 26, 105)', e0);
    const [ex, ey] = centre(await rectOf(frame, windowsEntry), 'windows entry');
    await page.mouse.move(ex, ey); await page.mouse.click(ex, ey);
    let e1 = null;
    for (let i = 0; i < 20; i++) { await sleep(150); e1 = await entryState(); if (e1 && e1.open) break; }
    check('a real click on an entry opens its menu', e1 && e1.open === true, e1);
    check('the open entry is drawn in the pink highlight', e1 && e1.fill === 'rgb(240, 26, 105)', e1);
    const bAfter = await readBar(frame);
    check('the stroke is still one overlay over the bar while a menu is open', bAfter.rings === 1 && Math.abs(bAfter.ringRect.w - bAfter.barRect.w) < 0.6, { rings: bAfter.rings });
    await page.mouse.click(ex, ey);
    let e2 = null;
    for (let i = 0; i < 20; i++) { await sleep(150); e2 = await entryState(); if (e2 && !e2.open) break; }
    check('a second click shuts it again', e2 && e2.open === false, e2);

    // ---- F. the overlay takes no room --------------------------------------------------------------------------------------------------------------
    phase = 'F';
    const withRing = await readBar(frame);
    const without = await frame.evaluate(() => {
      const bar = $world.get(/^MenuBar/), node = bar.renderContext().shapeNode;
      Array.from(node.childNodes).filter((c) => c.getAttribute && c.getAttribute('data-keo-menubar-ring')).forEach((c) => c.parentNode.removeChild(c));
      const rect = (n) => { const q = n.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; };
      return { bar: rect(node), entries: bar.submorphs.map((m) => ({ name: m.name, rect: rect(m.renderContext().shapeNode) })) };
    });
    const same = (p, q) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(p[k] - q[k]) < 0.01);
    check('with the overlay taken away the bar keeps its place and size', same(withRing.barRect, without.bar), { a: withRing.barRect, b: without.bar });
    check('with the overlay taken away every entry keeps its place and size', withRing.entries.length === without.entries.length && withRing.entries.every((e, i) => e.name === without.entries[i].name && same(e.rect, without.entries[i].rect)), { n: withRing.entries.length });
    await frame.evaluate(() => $world.get(/^MenuBar/).applyPillChrome());
    b = await readBar(frame);
    check('drawing the chrome again puts the overlay back', b.rings === 1, b.rings);

    // ---- G. a narrower and a wider window ----------------------------------------------------------------------------------------------------------
    phase = 'G';
    const wide0 = (await readBar(frame)).barRect.w;
    await page.setViewportSize({ width: 900, height: 800 });
    let g = null;
    for (let i = 0; i < 40; i++) { await sleep(200); g = await readBar(frame); if (g.bar && Math.abs(g.barRect.w - wide0) > 200) break; }
    check('the bar follows a narrower window', g && Math.abs(g.barRect.w - (900 - 21)) < 4, { w: g && g.barRect.w, was: wide0 });
    check('the overlay follows it, still exactly over the bar', g && g.rings === 1 && Math.abs(g.ringRect.w - g.barRect.w) < 0.6 && Math.abs(g.ringRect.h - g.barRect.h) < 0.6, g && { ring: g.ringRect, bar: g.barRect });
    await sleep(500);
    await sampleAll('900 wide', 'bar-900.png');
    await page.setViewportSize({ width: 1200, height: 800 });
    for (let i = 0; i < 40; i++) { await sleep(200); g = await readBar(frame); if (g.bar && Math.abs(g.barRect.w - wide0) < 4) break; }
    check('the bar is as wide as before when the window is again', g && Math.abs(g.barRect.w - wide0) < 4, { w: g && g.barRect.w, was: wide0 });
    await sleep(500);
    await sampleAll('1200 wide again', null);

    // ---- H. drawn again and again ------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    const rings = await frame.evaluate(() => { const bar = $world.get(/^MenuBar/); for (let i = 0; i < 3; i++) bar.applyPillChrome(); bar.alignInWorld(); const node = bar.renderContext().shapeNode; return Array.from(node.childNodes).filter((c) => c.getAttribute && c.getAttribute('data-keo-menubar-ring')).length; });
    check('drawing the chrome three times and laying the bar out again leaves one overlay', rings === 1, rings);

    // ---- I. a browser that cannot cut the ring ----------------------------------------------------------------------------------------------------
    phase = 'I';
    const noCut = await frame.evaluate(() => {
      const real = CSS.supports.bind(CSS), bar = $world.get(/^MenuBar/), node = bar.renderContext().shapeNode;
      CSS.supports = function (p) { return /mask-composite/.test(String(p)) ? false : real.apply(null, arguments); };
      try { bar.applyPillChrome(); } finally { CSS.supports = real; }
      return { rings: Array.from(node.childNodes).filter((c) => c.getAttribute && c.getAttribute('data-keo-menubar-ring')).length, shadow: getComputedStyle(node).boxShadow };
    });
    check('where the ring cannot be cut there is NO overlay (it would cover the whole bar)', noCut.rings === 0, noCut);
    check('and the old thin pink ring is drawn instead', /inset/.test(noCut.shadow) && /rgb\(240, 26, 105\)/.test(noCut.shadow) && /18px/.test(noCut.shadow), noCut.shadow);
    const onlyPrefixed = await frame.evaluate(() => {
      const real = CSS.supports.bind(CSS), bar = $world.get(/^MenuBar/), node = bar.renderContext().shapeNode;
      CSS.supports = function (p) { return String(p) === 'mask-composite' ? false : real.apply(null, arguments); };
      try { bar.applyPillChrome(); } finally { CSS.supports = real; }
      return { rings: Array.from(node.childNodes).filter((c) => c.getAttribute && c.getAttribute('data-keo-menubar-ring')).length, shadow: getComputedStyle(node).boxShadow };
    });
    check('a browser that knows only the prefixed mask-composite still gets the stroke', onlyPrefixed.rings === 1 && !/inset/.test(onlyPrefixed.shadow), onlyPrefixed);
    b = await readBar(frame);
    check('when the browser can cut again the stroke is back, one overlay, no pink ring', b.rings === 1 && !/inset/.test(b.shadow), { rings: b.rings, shadow: b.shadow });

    // ---- J. after a reload -------------------------------------------------------------------------------------------------------------------------
    phase = 'J';
    b = await reload();
    await sleep(800);
    check('after a reload the stroke is there, one overlay over the bar', b.bar && b.rings === 1 && b.ringRect && Math.abs(b.ringRect.w - b.barRect.w) < 0.6, b && { rings: b.rings });
    await sampleAll('after a reload', null);

    // ---- K. nothing else -------------------------------------------------------------------------------------------------------------------------
    phase = 'K';
    check('no page error and no console error', errors.length === 0, errors);
    check('no request outside the package', outside.length === 0, outside);
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the test stopped: ' + (e && e.stack || e));
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
