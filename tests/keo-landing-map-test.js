// The map on the start page, in its INTERIM state: the world frame is not allowed to ask for a location (no `allow` on its <iframe> in shell/start.html), so the map
// area keeps its "Enable location to see postcards near you." sentence, no map is built, and nothing is asked of any tile server, even when the browser would grant a
// location. This is the state kept on purpose until the map is drawn from a bundled offline map (the public tile server refuses keo's requests: the frame sends no
// Referer). When that map exists this test is to be rewritten for it.
// Usage: [KEO_HEADLESS=1] node keo-landing-map-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
// Two browsers, each with a fresh profile, both with every request to the tile server REFUSED and counted (so a real place can never reach it) and with every browser
// permission prompt denied (a click on a real prompt cannot grant a location):
//   A. nothing granted.
//   B. a made-up location (a public landmark, never a person's place) granted at the browser level.
// In both: the sentence and its button are shown, no map is built, no tile is requested, nothing but the Musicpod's own player script is asked of outside, no page error.
// What it does NOT cover: a person answering the browser's own question, a real location, the map once it exists.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); if (ok) passed++; else failed++; }
const near = (a, b, d) => Array.isArray(a) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= d);
const LAT = 51.4779, LNG = -0.0015;   // a public landmark, not anybody's place

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function run(profile, grant) {
  fs.rmSync(path.join(WORK, profile), { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1280, height: 860 } }, headless ? { channel: 'chromium' } : {}, {
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND', '--deny-permission-prompts'] }));
  try {
    const tiles = [];
    await ctx.route('https://tile.openstreetmap.org/**', (route) => { tiles.push(route.request().url()); return route.abort(); });
    await sleep(2500);
    if (grant) { await ctx.setGeolocation({ latitude: LAT, longitude: LNG }); await ctx.grantPermissions(['geolocation']); }
    const outside = [], errors = [];
    ctx.on('request', (r) => { if (!/^(chrome-extension|data|blob|about):/.test(r.url())) outside.push(r.url()); });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
    await page.goto('about:blank');
    await page.goto('chrome-extension://keoapnoighmdpncpbfffhcdgdjgjmpdn/start.html');
    let frame = null;
    for (let t0 = Date.now(); Date.now() - t0 < 40000 && !frame;) {
      const f = worldFrame(page);
      if (f) { try { if (await f.evaluate(() => !!(window.keoLanding && keoLanding.state.map))) frame = f; } catch (e) { /* the frame is being replaced */ } }
      if (!frame) await sleep(300);
    }
    if (!frame) throw new Error('timed out waiting for the landing page and its map');
    await sleep(11000);   // the page waits up to 8 s for an answer
    const s = await frame.evaluate(() => {
      const el = document.querySelector('.kl-map-slot').firstElementChild, b = el.getBoundingClientRect();
      const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity !== 0;
      return { rect: [b.left, b.top, b.width, b.height].map(Math.round), text: el.innerText, containers: el.querySelectorAll('.leaflet-container').length + (el.classList.contains('leaflet-container') ? 1 : 0),
        tileImgs: el.querySelectorAll('img.leaflet-tile').length, buttons: Array.from(el.querySelectorAll('*')).filter((e) => /Enable location/.test(e.textContent) && e.children.length === 0 && visible(e)).length };
    });
    const tag = grant ? 'B (a made-up location granted)' : 'A (nothing granted)';
    check(tag + ': the map area is where the page puts it (16, 197, 1248 x 195)', near(s.rect, [16, 197, 1248, 195], 3), s.rect);
    check(tag + ': the sentence "Enable location to see postcards near you." and its button are shown', /Enable location to see postcards near you\./.test(s.text) && s.buttons >= 1, { text: s.text, buttons: s.buttons });
    check(tag + ': no map is built', s.containers === 0 && s.tileImgs === 0, s);
    check(tag + ': the tile server is not asked for anything (every request to it is refused and counted)', tiles.length === 0, tiles.length);
    const other = outside.filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u) && !/^https:\/\/tile\.openstreetmap\.org\//.test(u));
    check(tag + ': nothing is asked of outside but the Musicpod\'s own player script', other.length === 0, other);
    check(tag + ': no page error', errors.length === 0, errors);
    await page.screenshot({ path: path.join(WORK, 'map-' + (grant ? 'b' : 'a') + '.png') });
  } finally { await ctx.close(); }
}

(async () => {
  console.log('MODE ' + (headless ? 'headless' : 'headed'));
  fs.mkdirSync(WORK, { recursive: true });
  await run('profile-map-a', false);
  await run('profile-map-b', true);
  console.log(failed ? `FAILED ${failed} of ${passed + failed}` : `ALL PASSED (${passed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL test crashed: ' + e.stack); process.exit(1); });
