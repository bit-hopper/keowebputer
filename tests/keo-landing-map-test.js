// The map on the start page: does it ask for the person's location and then draw a map? (world/keo-landing.js mounts the kernel's LocalMap; the world frame
// is a sandboxed frame, and what it may ask the browser for is decided by the `allow` attribute of its <iframe> in shell/start.html.)
// Usage: [KEO_HEADLESS=1] [KEO_LIVE=1] node keo-landing-map-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
// Two browsers, each with a fresh profile:
//   A. no location granted, every browser permission prompt denied (--deny-permission-prompts, so a click on a real prompt cannot grant it): the question is ASKED (no permissions-policy block is reported), the sentence "Enable location to see postcards near you." stays,
//      no map is built and no map tile is asked for.
//   B. a made-up location granted at the browser level (a public landmark, never a person's place): the map is built, its tiles are asked for at the right
//      place, they load, the attribution is shown, the fallback sentence is gone, and the only things asked of outside are the tiles (and the Musicpod's player
//      script, which the package's policy blocks).
// By default the tile server is NOT contacted: the test answers each tile request itself with a picture it makes, so what is shown is the WIRING (permission, map
// built, tile addresses), not what the real tiles look like. KEO_LIVE=1 lets the real tiles through (a handful of requests to the public tile server, for the
// made-up place only) and adds a check that the drawn map has many colours (it is a real map and not one flat picture).
// What it does NOT cover: the browser's own permission question answered by a person (the grant is made by the test), a real location, a headed run unless
// started so, postcard markers (they come from a host, which is unreachable here), the tile server's own availability.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const headless = !!process.env.KEO_HEADLESS;
const live = !!process.env.KEO_LIVE;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); if (ok) passed++; else failed++; }
const near = (a, b, d) => Array.isArray(a) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= d);

const LAT = 51.4779, LNG = -0.0015;   // a public landmark, not anybody's place
const Z = 13;
const tileX = Math.floor((LNG + 180) / 360 * Math.pow(2, Z));
const tileY = Math.floor((1 - Math.log(Math.tan(LAT * Math.PI / 180) + 1 / Math.cos(LAT * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, Z));

// A 256 x 256 picture, one pale colour, made here (no file, no download).
function png() {
  const w = 256, h = 256, row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) { row[1 + x * 3] = 200; row[2 + x * 3] = 225; row[3 + x * 3] = 200; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function launch(profile, setup, extraArgs) {
  fs.rmSync(path.join(WORK, profile), { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1280, height: 860 } }, headless ? { channel: 'chromium' } : {}, {
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'].concat(extraArgs || []) }));
  await sleep(2500);
  if (setup) await setup(ctx);
  const outside = [], consoleErrors = [], errors = [];
  ctx.on('request', (r) => { if (!/^(chrome-extension|data|blob|about):/.test(r.url())) outside.push(r.url()); });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  await page.goto('about:blank');
  await page.goto('chrome-extension://keoapnoighmdpncpbfffhcdgdjgjmpdn/start.html');
  return { ctx, page, outside, consoleErrors, errors };
}
async function landing(page) {
  const t0 = Date.now();
  while (Date.now() - t0 < 40000) {
    const f = worldFrame(page);
    if (f) { try { if (await f.evaluate(() => !!(window.keoLanding && keoLanding.state.map))) return f; } catch (e) { /* the frame is being replaced */ } }
    await sleep(300);
  }
  throw new Error('timed out waiting for the landing page and its map');
}
const mapState = (frame) => frame.evaluate(() => {
  const slot = document.querySelector('.kl-map-slot'), el = slot && slot.firstElementChild, q = (s) => Array.from((el || document).querySelectorAll(s));
  const b = el.getBoundingClientRect(), tiles = q('img.leaflet-tile');
  const hidden = (e) => { const c = getComputedStyle(e); return c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0; };
  return { rect: [b.left, b.top, b.width, b.height].map(Math.round), text: el.innerText, containers: q('.leaflet-container').length + (el.classList.contains('leaflet-container') ? 1 : 0),
    tiles: tiles.length, loaded: tiles.filter((t) => t.complete && t.naturalWidth > 0).length, srcs: tiles.map((t) => t.src),
    buttons: q('button, a, div').filter((e) => /Enable location/.test(e.textContent) && e.children.length === 0 && e.getClientRects().length > 0 && !hidden(e)).length,
    attribution: q('.leaflet-control-attribution').map((e) => e.textContent) };
});

(async () => {
  console.log('MODE ' + (headless ? 'headless' : 'headed') + (live ? ', LIVE tiles' : ', tiles answered by the test'));
  fs.mkdirSync(WORK, { recursive: true });
  const picture = png();

  // ---- A. nothing granted
  // The tile server must never be reached from A: if the browser were to find a location by itself (a person may click Allow on the browser's own question in a headed run), the tiles asked for
  // would name the machine's real place. Every request to it is refused here and counted.
  const aTiles = [];
  let A = await launch('profile-map-a', async (ctx) => { await ctx.route('https://tile.openstreetmap.org/**', (route) => { aTiles.push(route.request().url()); return route.abort(); }); }, ['--deny-permission-prompts']);
  try {
    const frame = await landing(A.page);
    await sleep(11000);   // the page waits up to 8 s for an answer
    const s = await mapState(frame);
    check('A: the map slot is where the page puts it (16, 197, 1248 x 195)', near(s.rect, [16, 197, 1248, 195], 3), s.rect);
    if (aTiles.length > 0) {
      // A is started with every permission prompt denied, so this should not happen; if it does, a location came from somewhere else. The two checks that need "no location" are then not made, and this says so.
      console.log('INFO A: a location arrived although every permission prompt was denied (' + aTiles.length + ' tile requests refused); the "sentence stays" and "no map" checks are NOT made in this run');
    } else {
      check('A: with no location granted the sentence "Enable location to see postcards near you." is shown with its button', /Enable location to see postcards near you\./.test(s.text) && s.buttons >= 1, { text: s.text, buttons: s.buttons });
      check('A: no map is built and no tile is asked for', s.containers === 0 && s.tiles === 0 && aTiles.length === 0, { s: { containers: s.containers, tiles: s.tiles }, tileRequests: aTiles.length });
    }
    check('A: the browser is not told the frame is blocked by a permissions policy (the question can be asked)', !A.consoleErrors.some((t) => /permissions policy violation: geolocation/i.test(t)), A.consoleErrors.filter((t) => /permissions policy violation: geolocation/i.test(t)));
    check('A: no page error', A.errors.length === 0, A.errors);
    await A.page.screenshot({ path: path.join(WORK, 'map-a.png') });
  } finally { await A.ctx.close(); }

  // ---- B. a made-up location granted
  const tileRequests = [];
  let B = await launch('profile-map-b', async (ctx) => {
    await ctx.setGeolocation({ latitude: LAT, longitude: LNG });
    await ctx.grantPermissions(['geolocation']);
    await ctx.route('https://tile.openstreetmap.org/**', (route) => {
      tileRequests.push(route.request().url());
      if (live) return route.continue();
      return route.fulfill({ status: 200, contentType: 'image/png', body: picture, headers: { 'access-control-allow-origin': '*' } });
    });
  });
  try {
    const frame = await landing(B.page);
    let s = null;
    for (let i = 0; i < 60; i++) { await sleep(500); s = await mapState(frame); if (s.tiles > 0 && s.loaded === s.tiles) break; }
    await sleep(1500);
    s = await mapState(frame);
    check('B: a map is built in the slot (a container made by the map library), still at its place', s.containers >= 1 && near(s.rect, [16, 197, 1248, 195], 3), s);
    check('B: tiles are drawn and every one of them loaded', s.tiles >= 4 && s.loaded === s.tiles, { tiles: s.tiles, loaded: s.loaded });
    const bad = s.srcs.filter((u) => !/^https:\/\/tile\.openstreetmap\.org\/13\/\d+\/\d+\.png$/.test(u));
    check('B: every tile address has the shape https://tile.openstreetmap.org/13/x/y.png', s.srcs.length > 0 && bad.length === 0, bad.slice(0, 3));
    check('B: the tile that holds the made-up place (' + tileX + ', ' + tileY + ' at zoom ' + Z + ') is among them', s.srcs.includes(`https://tile.openstreetmap.org/${Z}/${tileX}/${tileY}.png`), s.srcs.slice(0, 4));
    check('B: the map\'s credit to its data source is shown', s.attribution.some((t) => /OpenStreetMap/.test(t)), s.attribution);
    check('B: the sentence asking for the location is gone', !/Enable location to see postcards near you\./.test(s.text) && s.buttons === 0, { text: s.text, buttons: s.buttons });
    check('B: no permissions-policy block was reported', !B.consoleErrors.some((t) => /permissions policy violation: geolocation/i.test(t)), B.consoleErrors.filter((t) => /permissions policy violation: geolocation/i.test(t)));
    const other = B.outside.filter((u) => !/^https:\/\/tile\.openstreetmap\.org\//.test(u) && !/^https:\/\/www\.youtube\.com\//.test(u));
    check('B: nothing is asked of outside but the tiles (and the Musicpod\'s own player script)', other.length === 0, other);
    check('B: only plain tile requests reach the tile server: no query or fragment in the address', tileRequests.length > 0 && tileRequests.every((u) => !/[?#]/.test(u)), tileRequests.slice(0, 3));
    check('B: no page error', B.errors.length === 0, B.errors);
    await B.page.screenshot({ path: path.join(WORK, 'map-b.png') });
    const el = await frame.$('.kl-map-slot'); if (el) await el.screenshot({ path: path.join(WORK, 'map-b-slot.png') });
    if (live) {
      const png2 = fs.readFileSync(path.join(WORK, 'map-b-slot.png'));
      // Distinct colours from the picture's own bytes would need a decoder; count them in the page instead, from the screenshot drawn into a canvas.
      const colours = await B.page.evaluate(async (b64) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (let i = 0; i < d.length; i += 4 * 7) seen.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return seen.size;
      }, png2.toString('base64'));
      console.log('INFO colours in the drawn map: ' + colours);
      check('B (live): the drawn map is not one flat picture (more than 200 colours sampled)', colours > 200, colours);
    } else console.log('INFO the tiles were answered by this test, so what the real tiles look like was NOT checked; run with KEO_LIVE=1 for that');
  } finally { await B.ctx.close(); }
  console.log(failed ? `FAILED ${failed} of ${passed + failed}` : `ALL PASSED (${passed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL test crashed: ' + e.stack); process.exit(1); });
