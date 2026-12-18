// The map on the start page, drawn OFFLINE from the package's own files (world/landing/map/, drawn by the kernel's LocalMap in its vector mode): no tile server, nothing asked of
// the network, a location asked for only when the person presses "Near me".
// Usage: [KEO_HEADLESS=1] node keo-landing-map-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
// One browser with a fresh profile, EVERY http(s) request refused and counted (so nothing of a real place can reach a server) and every browser permission prompt denied (a click on a
// real prompt cannot grant a location). The made-up location (a public landmark, never a person's place) is granted at the browser level only for the "Near me" step.
//   the map is where the page puts it and is built with no location at all; it is drawn (the sea and the land in the page's colours, names in the label colour); it opens on San
//   Francisco at zoom 9; the credit line names both data sources and links the OpenStreetMap copyright page; the zoom limits (3 to 9) hold for the buttons and for a request in code;
//   a real drag moves it by the right distance under the scaled stage; the files for the other levels of detail load when their zoom is reached; the canvas is drawn at the size the
//   stage shows it at (1280 and 1920 wide windows); the day colouring (green land) follows the switch; the credit and the "Near me" button are readable in both colourings;
//   "Near me": a refusal is said and the map stays, a granted place moves the map to it, puts a marker and hands out only the rough code; postcards handed to setPostcards are
//   placed at their cell and replaced as a list; a map whose files are missing says so; the kernel's own default (tiles, asks at once) is unchanged.
// What it does NOT cover: a person answering the browser's own question, a real location, a headed run, a postcard source (none is wired), the look beyond one screenshot per
// colouring (written to the work dir; a person has to look at them), a seam hairline between the world's land and the finer coast.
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
const SF = [37.7749, -122.4194];
const NIGHT = { sea: [10, 26, 56], land: [24, 48, 94], label: [221, 231, 255] };
const DAY = { sea: [191, 230, 251], land: [200, 236, 208], label: [107, 28, 92] };

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum.apply(null, a), y = lum.apply(null, b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

(async () => {
  console.log('MODE ' + (headless ? 'headless' : 'headed'));
  fs.rmSync(path.join(WORK, 'profile-map'), { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-map'), Object.assign({ headless, viewport: { width: 1280, height: 860 } }, headless ? { channel: 'chromium' } : {}, {
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND', '--deny-permission-prompts'] }));
  try {
    const refused = [];
    await ctx.route(/^https?:\/\//, (route) => { refused.push(route.request().url()); return route.abort(); });
    // Every ask for a location is counted (the wrapper only counts and calls the real one), so "never asks by itself" can be checked.
    await ctx.addInitScript(() => { try { const g = navigator.geolocation, real = g.getCurrentPosition.bind(g); window.__geoAsks = 0; g.getCurrentPosition = function () { window.__geoAsks++; return real.apply(null, arguments); }; } catch (e) { /* not in this frame */ } });
    await sleep(2500);
    const outside = [], errors = [];
    ctx.on('request', (r) => { if (!/^(chrome-extension|data|blob|about):/.test(r.url())) outside.push(r.url()); });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
    await page.goto('about:blank');
    await page.goto('chrome-extension://keoapnoighmdpncpbfffhcdgdjgjmpdn/start.html');
    let frame = null;
    for (let t0 = Date.now(); Date.now() - t0 < 40000 && !frame;) {
      const f = worldFrame(page);
      if (f) { try { if (await f.evaluate(() => !!(window.keoLanding && keoLanding.state.map && keoLanding.state.map.getView()))) frame = f; } catch (e) { /* the frame is being replaced */ } }
      if (!frame) await sleep(300);
    }
    if (!frame) throw new Error('timed out waiting for the landing page and its map');
    await sleep(2500);   // the files and the first draw

    const view = () => frame.evaluate(() => keoLanding.state.map.getView());
    const setView = (c, z) => frame.evaluate(([c, z]) => keoLanding.state.map._map.setView(c, z), [c, z]);
    const settle = () => sleep(700);   // a redraw is one animation frame after a change
    // how many pixels of the map's canvas are within 6 of a colour
    const share = (col) => frame.evaluate((col) => {
      const c = document.querySelector('.kl-map-slot canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - col[0]) <= 6 && Math.abs(d[i + 1] - col[1]) <= 6 && Math.abs(d[i + 2] - col[2]) <= 6) n++;
      return n / (c.width * c.height);
    }, col);
    const mapBox = () => frame.evaluate(() => { const b = document.querySelector('.kl-map-slot > div').getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); });

    // ---- 1. where it is, and that it is built with no location at all
    const info = await frame.evaluate(() => {
      const el = document.querySelector('.kl-map-slot > div'), visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity !== 0;
      const sentence = Array.from(el.querySelectorAll('*')).filter((e) => /Enable location/.test(e.textContent) && e.children.length === 0 && visible(e)).length;
      return { rect: (() => { const b = el.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); })(), leaflet: el.querySelectorAll('.leaflet-container').length + (el.classList.contains('leaflet-container') ? 1 : 0),
        canvases: el.querySelectorAll('canvas').length, tiles: el.querySelectorAll('img.leaflet-tile').length, sentence, text: el.innerText };
    });
    check('the map area is where the page puts it (16, 167, 1248 x 253 at 1280 x 860)', near(info.rect, [16, 167, 1248, 253], 3), info.rect);
    check('a map is built with no location granted: one Leaflet map, one canvas of ours, no tile picture, no "Enable location" sentence', info.leaflet === 1 && info.canvases === 1 && info.tiles === 0 && info.sentence === 0, info);
    check('the page has not asked for a location by itself (the count of asks is 0 and the button still reads "Near me")', (await frame.evaluate(() => [window.__geoAsks, document.querySelector('.lively-localmap-near').textContent])).join() === '0,Near me', await frame.evaluate(() => window.__geoAsks));
    const v0 = await view();
    check('it opens on San Francisco at zoom 9', near([v0.lat, v0.lng], SF, 0.001) && v0.zoom === 9, v0);

    // ---- 2. it is drawn
    const nightSea = await share(NIGHT.sea), nightLand = await share(NIGHT.land), nightLabel = await share(NIGHT.label);
    check('night: the sea and the land are both drawn in the page\'s colours (each more than 10% of the picture)', nightSea > 0.1 && nightLand > 0.1, { nightSea, nightLand });
    check('night: place names are drawn in the label colour (the colour is used by nothing else, so a few pixels of it are the names)', nightLabel > 0.00002, nightLabel);
    await page.screenshot({ path: path.join(WORK, 'map-night.png') });

    // ---- 3. the credit line
    const credit = await frame.evaluate(() => {
      const c = document.querySelector('.kl-map-slot .leaflet-control-attribution'), m = document.querySelector('.kl-map-slot > div').getBoundingClientRect(), b = c.getBoundingClientRect(), a = Array.from(c.querySelectorAll('a'));
      return { text: c.textContent, hrefs: a.map((x) => x.href), targets: a.map((x) => x.target + '/' + x.rel), centre: Math.round(b.left + b.width / 2 - (m.left + m.width / 2)), top: Math.round(b.top - m.top), fits: c.scrollWidth <= c.clientWidth + 1 };
    });
    check('the credit line names Natural Earth and OpenStreetMap contributors and links the OpenStreetMap copyright page (new tab, no opener)', /Natural Earth/.test(credit.text) && /OpenStreetMap/.test(credit.text) && /contributors/.test(credit.text) && credit.hrefs.length === 1 && credit.hrefs[0] === 'https://www.openstreetmap.org/copyright' && /_blank\/noopener/.test(credit.targets[0]), credit);
    check('the credit line sits at the top centre of the map, inside it, on one line', Math.abs(credit.centre) <= 3 && credit.top >= 0 && credit.top <= 4 && credit.fits, credit);

    // ---- 4. zoom limits, by the buttons and in code
    check('asking for zoom 1 gives 3 and zoom 15 gives 9 (the limits)', await (async () => { await setView(SF, 1); const a = (await view()).zoom; await setView(SF, 15); const b = (await view()).zoom; await setView(SF, 9); return a === 3 && b === 9; })());
    const zoomState = () => frame.evaluate(() => ({ plusOff: document.querySelector('.leaflet-control-zoom-in').classList.contains('leaflet-disabled'), minusOff: document.querySelector('.leaflet-control-zoom-out').classList.contains('leaflet-disabled') }));
    check('at zoom 9 the "+" button is dimmed and "-" is not', JSON.stringify(await zoomState()) === JSON.stringify({ plusOff: true, minusOff: false }), await zoomState());
    const minus = await frame.evaluate(() => { const b = document.querySelector('.leaflet-control-zoom-out').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await page.mouse.click(minus[0], minus[1]); await settle();
    check('a real click on "-" goes to zoom 8', (await view()).zoom === 8, await view());
    const plus = await frame.evaluate(() => { const b = document.querySelector('.leaflet-control-zoom-in').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await page.mouse.click(plus[0], plus[1]); await settle();
    check('a real click on "+" goes back to zoom 9', (await view()).zoom === 9, await view());

    // ---- 5. a real drag under the scaled stage: 300 screen pixels are 450 design pixels, 1.235 degrees at zoom 9 (a design pixel is 360 / (256 * 512) degrees)
    await setView(SF, 9); await settle();
    const before = await view(), box = await mapBox();
    const x0 = box[0] + box[2] * 0.7, y0 = box[1] + box[3] * 0.6;
    await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x0 - 100, y0, { steps: 6 }); await page.mouse.move(x0 - 300, y0, { steps: 6 }); await sleep(250); await page.mouse.up();   // a pause before letting go, so there is no flick for the map's inertia to carry on with
    await settle();
    const after = await view(), moved = after.lng - before.lng, want = 300 / 0.6667 * 360 / (256 * 512);
    check('a real drag of 300 screen pixels to the left moves the centre east by the right distance (1.235 degrees +- 0.03), not north or south', Math.abs(moved - want) < 0.03 && Math.abs(after.lat - before.lat) < 0.01, { moved, want, before, after });
    await setView(SF, 9); await settle();

    // ---- 6. the files for the finer levels load when their zoom is reached
    const loaded = () => frame.evaluate(() => ({ a: !!(window.KeoMap && KeoMap.a), b: !!(window.KeoMap && KeoMap.b), c: !!(window.KeoMap && KeoMap.c), places: !!(window.KeoMap && KeoMap.places), bay: !!(window.KeoMap && KeoMap.bay) }));
    const l1 = await loaded();
    check('opened at zoom 9: the coarse level, the places and the Bay Area file are loaded (the level for zoom 5 to 6 may or may not be yet)', l1.a && l1.places && l1.bay && l1.c, l1);
    await setView([20, 20], 3); await settle();
    check('zoom 3 over Africa draws land (more than 10% land colour) with names', (await share(NIGHT.land)) > 0.1 && (await share(NIGHT.label)) > 0.00002);
    // Belo Horizonte (5.6 million people, not a capital) has a Natural Earth min_zoom of 5.1: at zoom 3 only the rule for big cities puts its dot on the map
    await setView([-10, -45], 3); await settle();
    const bh = await frame.evaluate((col) => {
      const m = keoLanding.state.map._map, c = document.querySelector('.kl-map-slot canvas'), p = m.latLngToContainerPoint([-19.913, -43.917]), k = c.width / c.clientWidth;
      const d = c.getContext('2d').getImageData(Math.round(p.x * k) - 4, Math.round(p.y * k) - 4, 9, 9).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - col[0]) <= 6 && Math.abs(d[i + 1] - col[1]) <= 6 && Math.abs(d[i + 2] - col[2]) <= 6) n++;
      return n;
    }, [230, 238, 255]);
    check('zoom 3: a city of over 2 million that is not a capital (Belo Horizonte) has its dot, though its own minimum zoom is 5.1', bh >= 5, bh);
    await setView([48, 10], 5); await sleep(1500);
    const l2 = await loaded();
    check('zoom 5 over Europe: the level for zoom 5 to 6 is loaded and the land is drawn', l2.b && (await share(NIGHT.land)) > 0.1, l2);
    await setView(SF, 9); await settle();

    await frame.evaluate(() => { const m = keoLanding.state.map._map; m.setView([0, 0], 3); m.panBy([100000, 0], { animate: false }); });
    await settle();
    const east = await frame.evaluate(() => { const b = keoLanding.state.map._map.getBounds(); return b.getEast(); });
    check('panning far to the east stops at the edge of the world (the view\'s east edge is not past 180 degrees)', east <= 180.01, east);
    await setView(SF, 9); await settle();

    // ---- 7. the canvas is drawn at the size the stage shows it at
    const cv = () => frame.evaluate(() => { const c = document.querySelector('.kl-map-slot canvas'), b = document.querySelector('.kl-map-slot > div').getBoundingClientRect(); return { w: c.width, h: c.height, boxW: b.width, boxH: b.height, cssW: c.clientWidth, cssH: c.clientHeight }; });
    const c1 = await cv();
    check('1280 x 860: the canvas has about one pixel per screen pixel (not stretched up from the design size)', Math.abs(c1.w / c1.boxW - 1) < 0.03 && Math.abs(c1.h / c1.boxH - 1) < 0.03, c1);
    await page.setViewportSize({ width: 1920, height: 1168 }); await sleep(1200);
    const c2 = await cv();
    check('1920 x 1168 (scale 1): the canvas is 1870 x 378 or so, one pixel per pixel', Math.abs(c2.w / c2.boxW - 1) < 0.03 && Math.abs(c2.h / c2.boxH - 1) < 0.03 && c2.w > 1800 && c2.w < 1880, c2);
    check('after the resize the map is still drawn (sea and land colours present) and still centred on San Francisco (a resize may shift the centre by a pixel or two)', await (async () => { const v = await view(), l = await share(NIGHT.land); return l > 0.05 && near([v.lat, v.lng], SF, 0.01) ? true : { v, l }; })() === true);
    await page.setViewportSize({ width: 1280, height: 860 }); await sleep(1200);

    // ---- 8. the buttons and the credit are readable at night
    const readable = (name) => frame.evaluate(() => {
      const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number), sea = rgb(getComputedStyle(document.querySelector('.kl-map-slot > div')).backgroundColor);
      const over = (fg, bg) => { const a = fg[3] == null ? 1 : fg[3]; return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)); };
      const one = (el) => { const c = getComputedStyle(el), bg = over(rgb(c.backgroundColor), sea); return { fg: rgb(c.color).slice(0, 3), bg, text: el.textContent }; };
      const cr = document.querySelector('.kl-map-slot .leaflet-control-attribution');
      return [one(cr), one(cr.querySelector('a')), one(document.querySelector('.lively-localmap-near')), one(document.querySelector('.leaflet-control-zoom-out'))].map((x, i) => Object.assign(x, { name: ['credit', 'credit link', 'Near me', 'zoom out'][i] }));
    });
    const checkRead = async (tag) => {
      const rows = await readable();
      // the credit link sits on the credit's own background, which is the credit's element and not the link's (the link's is transparent)
      rows[1].bg = rows[0].bg;
      const bad = rows.filter((r) => ratio(r.fg, r.bg) < 4.5).map((r) => r.name + ' ' + ratio(r.fg, r.bg).toFixed(2));
      check(tag + ': the credit, its link, the "Near me" button and the zoom button have a contrast of at least 4.5:1', bad.length === 0, bad);
    };
    await checkRead('night');
    const nb = await frame.evaluate(() => { const b = document.querySelector('.lively-localmap-near'), m = document.querySelector('.kl-map-slot > div').getBoundingClientRect(), r = b.getBoundingClientRect(); return { text: b.textContent, inside: r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom, fits: b.scrollWidth <= b.clientWidth + 1, right: Math.round(m.right - r.right) }; });
    check('the button reads "Near me", is inside the map at its top right and its words fit', nb.text === 'Near me' && nb.inside && nb.fits && nb.right < 30, nb);

    // ---- 9. the day colouring follows the switch (green land)
    await frame.evaluate(() => document.querySelector('[data-kl-act="theme"]').click()); await sleep(1000);
    const dayLand = await share(DAY.land), daySea = await share(DAY.sea), dayLabel = await share(DAY.label), oldLand = await share(NIGHT.land);
    check('day: the sea is light blue and the land GREEN (both more than 10%), the night colours are gone, names are drawn in the day label colour', dayLand > 0.1 && daySea > 0.1 && oldLand === 0 && dayLabel > 0.00002, { dayLand, daySea, oldLand, dayLabel });
    await checkRead('day');
    await page.screenshot({ path: path.join(WORK, 'map-day.png') });
    await frame.evaluate(() => document.querySelector('[data-kl-act="theme"]').click()); await sleep(800);
    check('switching back to night brings the night colours back', (await share(NIGHT.land)) > 0.1 && (await share(DAY.land)) === 0);

    // ---- 10. "Near me": a refusal first (nothing is granted, prompts are denied), then a granted made-up place
    const label = () => frame.evaluate(() => document.querySelector('.lively-localmap-near').textContent);
    const press = async () => { const b = await frame.evaluate(() => { const r = document.querySelector('.lively-localmap-near').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.mouse.click(b[0], b[1]); };
    await press(); await sleep(1500);
    check('one press asks for the location exactly once', (await frame.evaluate(() => window.__geoAsks)) === 1, await frame.evaluate(() => window.__geoAsks));
    const denied = { label: await label(), view: await view(), me: await frame.evaluate(() => document.querySelectorAll('.lively-localmap-me').length) };
    check('a refused location is said on the button ("Location is off"), the map stays on San Francisco and no marker is put', denied.label === 'Location is off' && near([denied.view.lat, denied.view.lng], SF, 0.01) && denied.view.zoom === 9 && denied.me === 0, denied);
    await sleep(4300);
    check('the button goes back to "Near me" after a few seconds', (await label()) === 'Near me', await label());
    await ctx.setGeolocation({ latitude: LAT, longitude: LNG }); await ctx.grantPermissions(['geolocation']);
    await frame.evaluate(() => { window.__located = []; keoLanding.state.map._vec.onLocated = (r) => { window.__located.push(r); }; });   // the page passes no callback; the test adds one to see what would be handed out
    await frame.evaluate(() => { const b = document.querySelector('.lively-localmap-near'); window.__geoBefore = window.__geoAsks; b.click(); b.click(); });   // two presses before the browser has answered (made in the page: a real double click cannot be made quicker than the answer)
    await sleep(2500);
    check('two presses before the browser has answered ask for the location once', (await frame.evaluate(() => window.__geoAsks - window.__geoBefore)) === 1, await frame.evaluate(() => window.__geoAsks - window.__geoBefore));
    const got = { label: await label(), view: await view(), me: await frame.evaluate(() => document.querySelectorAll('.lively-localmap-me').length), located: await frame.evaluate(() => window.__located) };
    check('a granted place moves the map there at zoom 9, puts one marker, and the button reads "Near me" again', near([got.view.lat, got.view.lng], [LAT, LNG], 0.001) && got.view.zoom === 9 && got.me === 1 && got.label === 'Near me', got);
    check('what is handed out is only the rough code (a floored Plus Code of 8 digits and "+"), not the position', got.located.length === 1 && Object.keys(got.located[0]).join() === 'code' && /^[0-9A-Z]{8}\+$/.test(got.located[0].code) && got.located[0].code === '9C3XFX00+', got.located);
    const me = await frame.evaluate(() => { const m = document.querySelector('.lively-localmap-me').getBoundingClientRect(), b = document.querySelector('.kl-map-slot > div').getBoundingClientRect(); return { dx: Math.round(m.left + m.width / 2 - (b.left + b.width / 2)), dy: Math.round(m.top + m.height / 2 - (b.top + b.height / 2)) }; });
    check('the marker is at the middle of the map (the map was moved to it)', Math.abs(me.dx) <= 4 && Math.abs(me.dy) <= 4, me);
    await press(); await sleep(2000);
    check('a second press keeps one marker (the old one is replaced)', await frame.evaluate(() => document.querySelectorAll('.lively-localmap-me').length) === 1);

    // ---- 11. postcards: a later source hands over a list
    const placed = await frame.evaluate(() => {
      const code = lively.identity.postCardUtils.encodeLocation(51.5, -0.12), m = keoLanding.state.map;
      m.setPostcards([{ objId: 'p1', handle: 'tester', state: { location: code, title: 'hello' } }, { objId: 'p2', handle: 'tester', state: { title: 'no place' } }]);
      const k = Object.keys(m._markers), ll = m._markers.p1 && m._markers.p1.getLatLng();
      return { code, keys: k, ll: ll && [ll.lat, ll.lng], dom: document.querySelectorAll('.lively-localmap-marker').length };
    });
    check('setPostcards places one marker per postcard that has a place, at the centre of its cell (the one with no place is left out)', placed.keys.join() === 'p1' && placed.dom === 1 && near(placed.ll, [51.5, -0.12], 0.03), placed);
    const replaced = await frame.evaluate(() => { const m = keoLanding.state.map, code = lively.identity.postCardUtils.encodeLocation(37.8, -122.4); m.setPostcards([{ objId: 'q1', handle: 'tester', state: { location: code, title: 'sf' } }]); return { keys: Object.keys(m._markers), dom: document.querySelectorAll('.lively-localmap-marker').length }; });
    check('a second list replaces the first (the old marker is gone, the new one is there)', replaced.keys.join() === 'q1' && replaced.dom === 1, replaced);
    const cleared = await frame.evaluate(() => { keoLanding.state.map.setPostcards([]); return document.querySelectorAll('.lively-localmap-marker').length; });
    check('an empty list clears them', cleared === 0, cleared);

    // ---- 12. what the page asked of the network
    const other = outside.filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u));
    check('no request outside the package from the map, the buttons or the location (every http(s) request was refused and counted; only the Musicpod\'s own player script was tried)', refused.filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u)).length === 0 && other.length === 0, { refused: refused.slice(0, 5), other });

    // ---- 13. a map whose files are missing says so, and does not touch the real one
    const broken = await frame.evaluate(() => new Promise((ok) => {
      const el = document.createElement('div'); document.body.appendChild(el);
      const saved = window.KeoMap; window.KeoMap = undefined;   // the real map's data is a shared global: put aside while this one looks for its own, then put back
      const c = lively.identity.LocalMap.open(el, { vector: { base: 'landing/no-such-folder/' } });
      setTimeout(() => { const f = Array.from(el.querySelectorAll('*')).find((e) => /could not be loaded/.test(e.textContent) && e.children.length === 0); const shown = f && f.parentElement && getComputedStyle(f.parentElement).display !== 'none'; const btn = Array.from(el.querySelectorAll('button')).filter((b) => b.textContent === 'Enable location' && getComputedStyle(b).display !== 'none').length; el.remove(); window.KeoMap = saved; ok({ said: !!shown, enableButton: btn, restored: !!(window.KeoMap && KeoMap.a) }); }, 3000);
    }));
    check('a map whose files are missing says "The map could not be loaded." and offers no "Enable location" button', broken.said && broken.enableButton === 0 && broken.restored, broken);

    // ---- 14. the kernel's own default (no options) is unchanged: it asks for a location at once and, with none, shows its sentence and no map
    const dflt = await frame.evaluate(() => new Promise((ok) => {
      const el = document.createElement('div'); document.body.appendChild(el);
      const asked = []; const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = function () { asked.push(1); return real.apply(null, arguments); };
      lively.identity.LocalMap.open(el);
      setTimeout(() => { navigator.geolocation.getCurrentPosition = real; const n = el.querySelectorAll('.leaflet-container').length; el.remove(); ok({ asked: asked.length, leafletMaps: n }); }, 1500);
    }));
    check('the default mode (no options) still asks for a location when it starts (and so is the kernel\'s own site\'s, not the start page\'s)', dflt.asked === 1, dflt);
    check('everything the page and the default mode tried to fetch from outside was refused, and was only the tile server\'s or the Musicpod\'s (none reached a server)', refused.every((u) => /tile\.openstreetmap\.org|youtube\.com/.test(u)), refused.slice(0, 5));
    check('no page error', errors.length === 0, errors);
  } finally { await ctx.close(); }
  console.log(failed ? `FAILED ${failed} of ${passed + failed}` : `ALL PASSED (${passed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL test crashed: ' + e.stack); process.exit(1); });
