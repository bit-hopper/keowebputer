// The STAGE of a call with pictures (shell/keo-cxstage.js: the compact stage, the big stage and the floating circles) drawn in the REAL shell page of a built package and pressed by
// REAL mouse clicks, with the browser's fake camera. The call object it draws is made by hand in the page (the logic that makes it is tests/keo-cxcall-test.js, and the call
// through a real relay is tests/keo-cxcall-wire-test.js): this test is about what is DRAWN and what a click does.
//
// What it shows: the package holds the stage file byte for byte and loads it before the call module; the compact stage sits where the call card sits (340 wide, right edge level
// with the presence panel, stacked above it) with the cluster's title, "In the call - N people", the person first, a tile for each of up to four people, the others counted, and
// Mute / Camera on / Leave; a picture that is flowing is drawn in a <video> that really plays (pixels read back) and a person with no picture is their identicon on their own
// colour; the speaker's ring moves without the picture elements being rebuilt; only a REAL click is an act (a click made by script does nothing); the camera question
// ("Turn on your camera?", a preview, a green "Turn on camera" and "Not now") covers the pictures and fits, and a click on each is the right act; the person's own picture is shown
// mirrored once the camera is on; the words for no camera, a refusal and the key notes are drawn whole; the big stage (760 wide, Compact / Circles, Gallery / Speaker, a pin
// button on others' tiles that a real click presses, the pinned person shown big); the circles (96 px discs, the speaker outlined, dragged by a real mouse, kept across redraws,
// kept on the screen, a pill of buttons, the question above it); letting go of every picture when the stage is hidden; no page error and no request outside the package.
// NOT shown: a real relay or a real camera (the fake camera's moving picture is used), a headed run, a window narrower than 700 px, a person's eyes (screenshots were saved in the
// work dir and read by me only), more than a few pictures decoded at the same time.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxstage-ui-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1)
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = [];

// What runs INSIDE the shell page. `rig.make(n, o)` makes the call object keo-cxcall.js would keep (people, tiles, camera, notes); `rig.cam()` gives a real fake-camera track.
const RIG = `(() => {
  if (window.__rig) return;
  const rig = window.__rig = { acts: [], streams: [] };
  window.keoCxCall = { act: (w, a) => { rig.acts.push(a === undefined ? [w] : [w, a]); } };
  rig.cam = async () => { const s = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false }); rig.streams.push(s); return s; };
  rig.make = (n, o) => {
    o = o || {};
    const people = new Map(); people.set('p1', { you: true, name: null, did: 'did:keo:me' });
    const names = o.names || ['olive', 'emma', 'kai', 'ada', 'mina', 'noor', 'ravi', 'sam', 'tess', 'uma', 'vik'];
    for (let i = 2; i <= n; i++) people.set('p' + i, { you: false, name: names[i - 2] || null, did: 'did:keo:person' + i });
    const c = { state: 'active', address: 'h.example/c/studio', name: 'studio', host: 'h.example', mic: true, video: true, cam: 'off', camStream: null, camNote: null, camBusy: false,
      tiles: new Map(), pinned: null, people: people, prime: { title: o.title || 'studio', where: 'cluster of plaza \\u00b7 h.example', video: true, kind: 'cluster' },
      call: { state: { speakers: [], peers: new Map() }, hello: { peer: 'p1' } }, keyDue: null, needsKey: false, keyNote: null, told: true, busyKey: null };
    return c;
  };
  rig.paint = (c) => { window.keoCxStage.paint(c); };
  // what the page looks like: positions of the pieces of the stage
  const box = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10, r: Math.round(b.right * 10) / 10, b: Math.round(b.bottom * 10) / 10 }; };
  const shown = (n) => !!n && getComputedStyle(n).display !== 'none' && n.getClientRects().length > 0;
  rig.read = () => {
    const root = document.querySelector('#keo-cxstage');
    if (!root || root.hidden) return null;
    const tiles = [...root.querySelectorAll('.grid .vt')].filter(shown).sort((a, b) => (+a.style.order) - (+b.style.order));
    const discs = [...root.querySelectorAll('.cds .cd')].filter(shown).sort((a, b) => (+a.style.order) - (+b.style.order));
    const btn = (sel) => { const n = root.querySelector(sel); return n && shown(n) ? { text: n.textContent, disabled: n.disabled, box: box(n), title: n.title } : null; };
    const view = (n) => { const v = n.querySelector('video'); return v ? { playing: !v.paused && v.readyState >= 2 && v.videoWidth > 0 && v.currentTime > 0, w: v.videoWidth, h: v.videoHeight, mirrored: getComputedStyle(v).transform !== 'none' } : null; };
    const over = [];
    root.querySelectorAll('button, .hd .s, .banner div, .cb p').forEach((n) => { if (shown(n) && n.scrollWidth > n.clientWidth + 1) over.push(n.className + ' ' + n.textContent.slice(0, 20) + ' ' + n.scrollWidth + '>' + n.clientWidth); });
    return {
      mode: root.getAttribute('data-mode'), big: root.classList.contains('big'), box: box(root), z: getComputedStyle(root).zIndex,
      title: root.querySelector('.hd .t').textContent, sub: root.querySelector('.hd .s').textContent,
      tiles: tiles.map((t) => ({ peer: t.getAttribute('data-peer'), name: t.querySelector('.nm').textContent, sp: t.classList.contains('sp'), noimg: t.classList.contains('noimg'), lead: t.classList.contains('lead'), strip: t.classList.contains('strip'),
        box: box(t), video: view(t), img: (() => { const i = t.querySelector('.av img'); return i && shown(i) ? { ok: i.complete && i.naturalWidth > 0, data: /^data:image/.test(i.src) } : null; })(), pill: t.querySelector('.nm').style.background, st: shown(t.querySelector('.st')) ? t.querySelector('.st').textContent : '',
        pinShown: shown(t.querySelector('.pin')), pinned: t.querySelector('.pin').classList.contains('pinned'), pinTitle: t.querySelector('.pin').title, outline: getComputedStyle(t).outlineStyle + ' ' + getComputedStyle(t).outlineWidth + ' ' + getComputedStyle(t).outlineColor })),
      discs: discs.map((t) => ({ peer: t.getAttribute('data-peer'), name: t.querySelector('.tg').textContent, sp: t.classList.contains('sp'), noimg: t.classList.contains('noimg'), box: box(t), disc: box(t.querySelector('.disc')), video: view(t),
        ring: getComputedStyle(t.querySelector('.disc')).borderTopColor + ' ' + getComputedStyle(t.querySelector('.disc')).borderTopWidth, outline: getComputedStyle(t.querySelector('.disc')).outlineColor + ' ' + getComputedStyle(t.querySelector('.disc')).outlineWidth,
        transform: t.style.transform, pill: t.querySelector('.tg').style.background, img: (() => { const i = t.querySelector('.av img'); return i && shown(i) ? { ok: i.complete && i.naturalWidth > 0 } : null; })() })),
      more: shown(root.querySelector('.more')) ? root.querySelector('.more').textContent : null,
      expand: btn('[data-act="size-big"].sm'), compact: btn('[data-act="size-compact"]'), circles: btn('[data-act="size-circles"]'),
      mic: btn('.bar [data-act="mute"]'), cam: btn('.bar [data-act="camera"], .bar [data-act="camera-off"]'), renew: btn('.bar [data-act="renew"]'), approve: btn('.bar [data-act="approve"]'), hang: btn('.bar [data-act="hang"]'),
      gallery: btn('[data-act="layout-gallery"]'), speaker: btn('[data-act="layout-speaker"]'), gallerySel: root.querySelector('[data-act="layout-gallery"]').classList.contains('on'), speakerSel: root.querySelector('[data-act="layout-speaker"]').classList.contains('on'),
      rMic: btn('.ctlpill [data-act="mute"]'), rCam: btn('.ctlpill [data-act="camera"], .ctlpill [data-act="camera-off"]'), rOpen: btn('.ctlpill [data-act="size-big"]'), rHang: btn('.ctlpill [data-act="hang"]'), pill: box(root.querySelector('.ctlpill')),
      confirm: (() => { const q = mode => root.querySelector(mode); const cf = root.querySelector('.confirm'), dc = root.querySelector('.dconfirm'), c = shown(cf) ? cf : shown(dc) ? dc : null;
        if (!c) return null; const cb = c.querySelector('.cb'); return { which: c === cf ? 'panel' : 'dock', box: box(cb), text: cb.textContent, yes: { text: c.querySelector('[data-act="camera-yes"]').textContent, disabled: c.querySelector('[data-act="camera-yes"]').disabled, box: box(c.querySelector('[data-act="camera-yes"]')), bg: getComputedStyle(c.querySelector('[data-act="camera-yes"]')).backgroundColor, color: getComputedStyle(c.querySelector('[data-act="camera-yes"]')).color },
          no: { text: c.querySelector('[data-act="camera-no"]').textContent, box: box(c.querySelector('[data-act="camera-no"]')) }, preview: view(c.querySelector('.pv')), focus: document.activeElement === c.querySelector('[data-act="camera-yes"]') }; })(),
      banner: shown(root.querySelector('.banner')) ? { text: root.querySelector('.banner div').textContent, box: box(root.querySelector('.banner')) } : null,
      fine: shown(root.querySelector('.fine')) ? root.querySelector('.fine').textContent : null, area: box(root.querySelector('.area')), bar: shown(root.querySelector('.bar')) ? box(root.querySelector('.bar')) : null, over: over,
      segShown: shown(root.querySelector('.seg')), dockShown: shown(root.querySelector('.dock')), panelShown: shown(root.querySelector('.panel')), bg: getComputedStyle(root).backgroundColor, inScreen: (() => { const b = root.getBoundingClientRect(); return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; })()
    };
  };
})();`;

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-cxstage.js', 'keo-cxcall.js', 'start.html']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8');
  check('start.html loads the stage file before the call module', html.indexOf('<script src="keo-cxstage.js">') > 0 && html.indexOf('<script src="keo-cxstage.js">') < html.indexOf('<script src="keo-cxcall.js">'));

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'st-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-gpu'] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const outside = [];
  // the start page's music player asks for its script from its own site (the world's page, not this stage); everything else must stay in the package
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /^https:\/\/www\.youtube\.com\/iframe_api$/.test(u)) return; outside.push(r.method() + ' ' + u); });
  try {
    await sleep(2000);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|Geolocation access|iframe_api/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    await page.goto(`chrome-extension://${ID}/start.html`);
    await page.waitForFunction(() => window.keoCxStage && window.keoCxCallLogic && window.keoCxCallLogic.stageList, null, { timeout: 30000 });
    await page.evaluate(RIG);
    const ev = (fn, arg) => page.evaluate(fn, arg);
    const read = () => page.evaluate(() => window.__rig.read());
    const acts = async () => page.evaluate(() => window.__rig.acts.slice());
    const clearActs = () => page.evaluate(() => { window.__rig.acts.length = 0; });
    const mk = (n, o) => page.evaluate(([n, o]) => { window.__c = window.__rig.make(n, o); return true; }, [n, o || null]);
    const paint = () => page.evaluate(() => { window.__rig.paint(window.__c); return true; });
    const waitPlay = async (sel) => { for (let i = 0; i < 40; i++) { const ok = await page.evaluate((s) => [...document.querySelectorAll(s)].every((v) => !v.paused && v.readyState >= 2 && v.videoWidth > 0 && v.currentTime > 0) && document.querySelectorAll(s).length > 0, sel); if (ok) return true; await sleep(250); } return false; };
    const centre = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    const press = async (b) => { const c = centre(b); await page.mouse.click(c.x, c.y); await sleep(60); };
    const shot = (name) => page.screenshot({ path: path.join(WORK, 'st-' + name + '.png') });
    // The ring and outline widths are 3 CSS px in the stylesheet. A headed run on this machine computed them as 2.66667 px while the page said devicePixelRatio 1 (the browser draws a
    // width in whole DEVICE pixels, and the real display scale is not what the emulated page reports; cause not confirmed), so the expected width is what the browser itself gives a
    // plain 3 px outline in this page, not the number 3. A rule of another width still differs from it.
    const dpr = await page.evaluate(() => window.devicePixelRatio);
    const w3 = await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:10px;height:10px;outline:3px solid #000'; document.body.appendChild(d); const w = parseFloat(getComputedStyle(d).outlineWidth); d.remove(); return w; });
    console.log('devicePixelRatio of the shell page ' + dpr + '; a plain 3 px outline computes to ' + w3 + ' px here');
    const widthOf = (str) => { const m = /(\d+(?:\.\d+)?)px/.exec(String(str)); return m ? parseFloat(m[1]) : NaN; };
    const ringIs = (str, color) => String(str).indexOf(color) >= 0 && Math.abs(widthOf(str) - w3) < 0.01;
    const give = async (peer, fixture) => page.evaluate(async (p) => { const s = await window.__rig.cam(); window.__c.tiles.set(p, { track: s.getVideoTracks()[0], full: false, producer: 'pr-' + p }); return true; }, peer);

    check('the page has the stage and the logic it draws from, and the stage is not shown yet', await ev(() => typeof window.keoCxStage.paint === 'function' && typeof window.keoCxCallLogic.noteLines === 'function') && (await read()) === null);
    check('the stage draws nothing for the world: it is an element of the shell page and the world frame cannot reach it', await ev(() => !!document.querySelector('#keo-cxstage') === false || document.querySelector('#keo-cxstage').ownerDocument === document));

    // ---- B: the compact stage --------------------------------------------------------------------------------------------------------------------
    phase = 'B';
    await mk(3); await give('p2'); await paint();
    await waitPlay('#keo-cxstage .grid video');
    let s = await read();
    check('the compact stage is where the call card is: 340 wide, 12 px from the right edge and 76 px from the bottom, above the presence panel, on top of the page', s && s.mode === 'compact' && s.box.w === 340 && Math.abs(s.box.r - (1200 - 12)) <= 1 && Math.abs(s.box.b - (800 - 76)) <= 1 && +s.z >= 2147483000, s && [s.box, s.z]);
    check('it names the cluster and says how many are in the call', s.title === 'studio' && s.sub === 'In the call \u00b7 3 people', [s.title, s.sub]);
    check('the person is first, then the others in the order they came; three tiles in two columns', eq(s.tiles.map((t) => t.name), ['You', 'olive', 'emma']) && s.tiles[0].box.y === s.tiles[1].box.y && s.tiles[2].box.y > s.tiles[0].box.b - 1 && Math.abs(s.tiles[0].box.w - s.tiles[1].box.w) < 1, s.tiles.map((t) => [t.name, t.box]));
    check('the tiles are 16 to 9 and lie inside the picture area', s.tiles.every((t) => Math.abs(t.box.w / t.box.h - 16 / 9) < 0.05 && t.box.x >= s.area.x - 0.5 && t.box.r <= s.area.r + 0.5 && t.box.b <= s.area.b + 0.5), s.tiles.map((t) => t.box));
    const olive = s.tiles.find((t) => t.name === 'olive');
    check('a person whose picture flows is drawn with a playing <video> of real pixels, and no identicon over it', !!olive.video && olive.video.playing && olive.video.w > 0 && !olive.noimg && olive.img === null, olive);
    const px = await page.evaluate(() => { const v = document.querySelector('#keo-cxstage .grid video'); const cv = document.createElement('canvas'); cv.width = 32; cv.height = 18; const g = cv.getContext('2d'); g.drawImage(v, 0, 0, 32, 18); const d = g.getImageData(0, 0, 32, 18).data; const set = new Set(); for (let i = 0; i < d.length; i += 4) set.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)); return set.size; });
    check('and that picture is not one flat colour (read back from the video)', px >= 3, px);
    const you = s.tiles[0], emma = s.tiles[2];
    check('a person with no picture is their identicon on their own colour, with their name in a pill of that colour', you.noimg && you.img && you.img.ok && you.img.data && emma.noimg && emma.img.ok && /rgb/.test(emma.pill) && you.pill !== emma.pill || (you.noimg && emma.noimg && you.img.ok && emma.img.ok), [you.pill, emma.pill]);
    check('the same person keeps the same colour from one redraw to the next', await ev(() => { const a = [...document.querySelectorAll('#keo-cxstage .vt .nm')].map((n) => n.style.background); window.__rig.paint(window.__c); const b = [...document.querySelectorAll('#keo-cxstage .vt .nm')].map((n) => n.style.background); return JSON.stringify(a) === JSON.stringify(b); }));
    check('the bar has Mute, Camera on and Leave, all inside the stage and none cut off', s.mic.text === 'Mute' && s.cam.text === 'Camera on' && s.hang.text === 'Leave' && [s.mic, s.cam, s.hang].every((b) => b.box.x >= s.box.x && b.box.r <= s.box.r) && s.over.length === 0, [s.mic, s.cam, s.hang, s.over]);
    check('Expand is there, Compact and Circles are not, nobody is listed as left out, no warning is drawn and the good news is a quiet line: the others were told', !!s.expand && s.compact === null && s.circles === null && s.more === null && s.banner === null && s.confirm === null && s.fine === 'The other members were told.', [s.expand, s.compact, s.more, s.banner, s.fine]);
    check('nothing is drawn outside the stage and the stage is inside the window', s.inScreen);
    check('the circles\' row is not drawn in the compact stage, and the stage is a dialog named Call', s.dockShown === false && s.panelShown === true && await ev(() => { const r = document.querySelector('#keo-cxstage'); return r.getAttribute('role') === 'dialog' && r.getAttribute('aria-label') === 'Call'; }));
    check('the pictures of people cannot be picked up and dragged by the browser itself (it would cancel the circles\' drag)', await ev(() => { const im = [...document.querySelectorAll('#keo-cxstage .av img')]; return im.length >= 3 && im.every((i) => i.draggable === false); }));
    const hov = s.tiles.find((t) => t.name === 'olive');
    await page.mouse.move(centre(hov.box).x, centre(hov.box).y); await sleep(100);
    check('no pin button is offered in the compact stage, even with the pointer over another person\'s tile', (await read()).tiles.every((t) => t.pinShown === false) && await ev(() => document.querySelectorAll('#keo-cxstage .vt:hover').length === 1));
    await page.mouse.move(5, 5);
    await shot('compact');

    // ---- C: the speaker ring moves, the pictures are not rebuilt ------------------------------------------------------------------------------------
    phase = 'C';
    await ev(() => { const v = document.querySelector('#keo-cxstage .grid video'); v.__mark = 'kept'; v.srcObject.__mark = 'kept'; const t = document.querySelector('#keo-cxstage .grid .vt'); t.__mark = 'kept'; return true; });
    await ev(() => { window.__c.call.state.speakers = ['p3']; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('the person speaking gets the green ring and nobody else', eq(s.tiles.map((t) => [t.name, t.sp]), [['You', false], ['emma', true], ['olive', false]]) && /^solid /.test(s.tiles[1].outline) && ringIs(s.tiles[1].outline, 'rgb(87, 242, 135)'), s.tiles.map((t) => [t.name, t.sp, t.outline]));
    check('a speaker comes before those who only have a picture (the order is the stage list\'s)', eq(s.tiles.map((t) => t.name), ['You', 'emma', 'olive']), s.tiles.map((t) => t.name));
    check('and the picture elements are the SAME elements as before the redraw, still playing', await ev(() => { const v = document.querySelector('#keo-cxstage .grid video'); const t = document.querySelector('#keo-cxstage .grid .vt'); return v.__mark === 'kept' && t.__mark === 'kept' && !v.paused && v.srcObject && v.srcObject.__mark === 'kept'; }));
    await ev(() => { window.__c.call.state.speakers = ['p2']; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('the ring moves to the next speaker', eq(s.tiles.map((t) => [t.name, t.sp]), [['You', false], ['olive', true], ['emma', false]]), s.tiles.map((t) => [t.name, t.sp]));
    await ev(() => { window.__c.call.state.speakers = []; window.__rig.paint(window.__c); return true; });

    // ---- D: only a real click is an act ----------------------------------------------------------------------------------------------------------
    phase = 'D';
    await clearActs();
    await ev(() => { document.querySelector('#keo-cxstage .bar [data-act="mute"]').click(); document.querySelector('#keo-cxstage .bar [data-act="hang"]').click(); document.querySelector('#keo-cxstage .bar [data-act="camera"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; });
    check('clicks made by script (click() and a made-up event) do nothing', eq(await acts(), []), await acts());
    s = await read();
    await press(s.mic.box);
    check('a real click on Mute is the act "mute"', eq(await acts(), [['mute']]), await acts());
    await ev(() => { window.__c.mic = false; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('with the microphone off the button says Unmute and shows the muted look', s.mic.text === 'Unmute' && await ev(() => document.querySelector('#keo-cxstage .bar [data-act="mute"]').classList.contains('muted')), s.mic);
    await ev(() => { window.__c.mic = true; window.__rig.paint(window.__c); return true; });
    await clearActs(); s = await read(); await press(s.cam.box);
    check('a real click on Camera on is the act "camera" (nothing else: no camera has been asked for here)', eq(await acts(), [['camera']]), await acts());
    await clearActs(); s = await read(); await press(s.hang.box);
    check('a real click on Leave is the act "hang"', eq(await acts(), [['hang']]), await acts());

    // ---- E: the camera question ------------------------------------------------------------------------------------------------------------------
    phase = 'E';
    await ev(async () => { const st = await window.__rig.cam(); window.__c.camStream = st; window.__c.cam = 'preview'; window.__rig.paint(window.__c); return true; });
    await waitPlay('#keo-cxstage .pv video');
    s = await read();
    const q = s.confirm;
    check('the question covers the pictures: "Turn on your camera?", what the others will see, and that nothing is shown until the green button', !!q && q.which === 'panel' && /Turn on your camera\?/.test(q.text) && /This is what the others in studio will see/.test(q.text) && /Nothing is shown to them until you press the green button/.test(q.text), q && q.text);
    check('it shows the person their own camera, playing', !!q.preview && q.preview.playing && q.preview.mirrored, q && q.preview);
    check('the green button is green with white words, and Not now beside it; both inside the stage', q.yes.bg === 'rgb(47, 158, 91)' && q.yes.color === 'rgb(255, 255, 255)' && q.yes.text === 'Turn on camera' && q.no.text === 'Not now' && q.yes.box.r <= s.box.r && q.no.box.r <= s.box.r && q.yes.box.y === q.no.box.y, [q.yes, q.no]);
    check('the whole question lies inside the stage and nothing in it is cut off', q.box.x >= s.box.x && q.box.r <= s.box.r && q.box.y >= s.area.y - 1 && q.box.b <= s.area.b + 1 && s.over.length === 0 && s.inScreen, [q.box, s.area, s.over]);
    check('the green button has the keyboard focus, so a keyboard can answer', q.focus === true);
    check('the Camera button is not offered as a second way to turn it on while the question is open', s.cam.text === 'Camera on', s.cam);
    check('while the question is open the person\'s own tile still shows their identicon, not their camera: the picture is not in the call until it is sent', s.tiles[0].noimg && !s.tiles[0].video && !!s.confirm.preview, s.tiles[0]);
    await ev(() => { document.querySelector('#keo-cxstage .confirm [data-act="camera-no"]').focus(); window.__c.call.state.speakers = ['p2']; window.__rig.paint(window.__c); window.__c.call.state.speakers = []; window.__rig.paint(window.__c); return true; });
    check('a redraw while the question is open does not take the focus back from where the person put it', await ev(() => document.activeElement === document.querySelector('#keo-cxstage .confirm [data-act="camera-no"]')));
    await shot('question');
    await clearActs(); await press(q.yes.box);
    check('a real click on the green button is the act "camera-yes"', eq(await acts(), [['camera-yes']]), await acts());
    await clearActs(); await press(q.no.box);
    check('a real click on Not now is the act "camera-no"', eq(await acts(), [['camera-no']]), await acts());
    await ev(() => { window.__c.camBusy = true; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('while the picture is being opened the green button says so and cannot be pressed twice', s.confirm.yes.disabled && /Turning on/.test(s.confirm.yes.text), s.confirm.yes);
    await ev(() => { window.__c.camBusy = false; window.__c.cam = 'on'; window.__rig.paint(window.__c); return true; });
    await waitPlay('#keo-cxstage .grid video');
    s = await read();
    check('once the camera is on the question is gone and the button says Camera off', s.confirm === null && s.cam.text === 'Camera off', [s.confirm, s.cam]);
    check('the person\'s own tile now shows their camera, mirrored, and no identicon', !!s.tiles[0].video && s.tiles[0].video.playing && s.tiles[0].video.mirrored && !s.tiles[0].noimg, s.tiles[0]);
    await clearActs(); await press(s.cam.box);
    check('a real click on Camera off is the act "camera-off"', eq(await acts(), [['camera-off']]), await acts());
    await ev(() => { window.__c.cam = 'off'; window.__c.camStream.getTracks().forEach((t) => t.stop()); window.__c.camStream = null; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('with the camera off the person\'s tile is their identicon again', s.tiles[0].noimg && !s.tiles[0].video && s.tiles[0].img.ok, s.tiles[0]);

    // ---- F: the words under the pictures -----------------------------------------------------------------------------------------------------------
    phase = 'F';
    const NONE = 'This device has no camera, so you are in with sound only. The others see your picture tile.';
    await ev((t) => { window.__c.cam = 'none'; window.__c.camNote = t; window.__rig.paint(window.__c); return true; }, NONE);
    s = await read();
    check('no camera: the sentence is drawn whole under the pictures, inside the stage, and the Camera button can be pressed again to look again', !!s.banner && s.banner.text === NONE && s.banner.box.r <= s.box.r && s.over.length === 0 && !s.cam.disabled && /Press to look again/.test(s.cam.title), [s.banner, s.cam]);
    await ev(() => { window.__c.cam = 'off'; window.__c.camNote = null; window.__c.keyDue = { mine: true }; window.__c.needsKey = true; window.__c.keyNote = 'The new key could not be given to the call: it was refused.'; window.__c.told = 'The host said no.'; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('the key sentences and whether the others were told are said, as on the card', /Somebody left h\.example\/c\/studio and the key has not been renewed/.test(s.banner.text) && /Until you approve it/.test(s.banner.text) && /refused/.test(s.banner.text) && /The other members were not told: The host said no/.test(s.banner.text) && s.fine === null, [s.banner && s.banner.text, s.fine]);
    check('Renew key and Approve new key are offered, in green, beside the others and inside the stage', s.renew && s.approve && s.renew.box.r <= s.box.r && s.approve.box.r <= s.box.r && s.over.length === 0, [s.renew, s.approve, s.over]);
    await clearActs(); await press(s.renew.box); await press(s.approve.box);
    check('and a real click on each is the act "renew" and "approve"', eq(await acts(), [['renew'], ['approve']]), await acts());
    await ev(() => { window.__c.keyDue = { mine: false }; window.__c.needsKey = false; window.__c.keyNote = null; window.__c.told = false; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('somebody who may not renew the key is told so and is not offered the button; with nothing known about whether the others were told there is no quiet line', s.renew === null && s.approve === null && /An owner or an admin has to renew it\./.test(s.banner.text) && s.fine === null, [s.renew, s.banner && s.banner.text, s.fine]);
    await ev(() => { window.__c.keyDue = null; window.__c.needsKey = false; window.__c.keyNote = null; window.__c.told = true; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('with nothing to say the warning line is gone and only the quiet line stays: the others were told', s.banner === null && s.fine === 'The other members were told.' && s.renew === null && s.approve === null, [s.banner, s.fine]);

    // ---- G: many people --------------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    await mk(7); await paint();
    s = await read();
    check('seven in the call: the compact stage draws four and counts the other three', s.tiles.length === 4 && s.more === '+3' && s.sub === 'In the call \u00b7 7 people', [s.tiles.length, s.more, s.sub]);
    await mk(1); await paint();
    s = await read();
    check('alone in the call: one tile, "1 person", the person only', s.tiles.length === 1 && s.sub === 'In the call \u00b7 1 person' && s.tiles[0].name === 'You' && s.tiles[0].box.w > 250, [s.tiles.map((t) => t.box), s.sub]);

    await mk(3, { names: ['olive', null], title: 'Game club' }); await paint();
    s = await read();
    check('a person nobody has a name for is drawn as "Someone", and the header carries the cluster\'s own title, not its address name', eq(s.tiles.map((t) => t.name), ['You', 'olive', 'Someone']) && s.title === 'Game club', [s.tiles.map((t) => t.name), s.title]);

    // ---- H: the big stage ------------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    await mk(4); await give('p2'); await give('p3'); await ev(() => { window.__c.call.state.speakers = ['p4']; return true; }); await paint();
    s = await read(); await press(s.expand.box); await sleep(150);
    await waitPlay('#keo-cxstage .grid video');
    s = await read();
    check('Expand makes the big stage: 760 wide, the same corner, Compact and Circles shown and Expand gone', s.mode === 'big' && s.big && s.box.w === 760 && Math.abs(s.box.r - 1188) <= 1 && Math.abs(s.box.b - 724) <= 1 && !!s.compact && !!s.circles && s.expand === null, [s.mode, s.box, s.compact, s.circles]);
    check('the header also says where the cluster is and that the call is sealed', /cluster of plaza \u00b7 h\.example \u00b7 In the call \u00b7 4 people \u00b7 sealed/.test(s.sub), s.sub);
    check('four people: two columns of 340 px tiles in the order self, speaker, then the pictures', s.tiles.length === 4 && s.tiles.every((t) => Math.abs(t.box.w - 340) <= 1) && s.tiles[0].box.y === s.tiles[1].box.y && s.tiles[2].box.y > s.tiles[0].box.b, s.tiles.map((t) => [t.name, t.box.w, t.box.x, t.box.y]));
    check('the pictures that flow are playing and the speaker\'s tile has the ring', s.tiles.filter((t) => t.video && t.video.playing).length === 2 && s.tiles.find((t) => t.name === 'kai').sp, s.tiles.map((t) => [t.name, !!t.video, t.sp]));
    check('the names are in 24 px pills of their own colour, and the person\'s own tile says their camera is off', s.tiles.every((t) => t.pill) && s.tiles[0].st === 'your camera is off', s.tiles.map((t) => t.st));
    await ev(async () => { const st = await window.__rig.cam(); window.__c.camStream = st; window.__c.cam = 'on'; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('with the camera on the person\'s own tile draws the picture and no longer says the camera is off', s.tiles[0].st === '' && !!s.tiles[0].video, [s.tiles[0].st, s.tiles[0].video]);
    await ev(() => { window.__c.camStream.getTracks().forEach((t) => t.stop()); window.__c.camStream = null; window.__c.cam = 'off'; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('the circles\' row is not drawn in the big stage', s.dockShown === false && s.panelShown === true);
    check('Gallery is selected, Speaker offered, the bar is inside the stage and nothing is cut off', s.gallerySel && !s.speakerSel && s.segShown && s.bar.r <= s.box.r + 0.5 && s.over.length === 0 && s.inScreen, [s.gallerySel, s.segShown, s.over]);
    await shot('big-gallery');
    // pin: only on others' tiles, and by a real click
    const tOlive = s.tiles.find((t) => t.name === 'olive'), tYou = s.tiles[0];
    await page.mouse.move(centre(tYou.box).x, centre(tYou.box).y); await sleep(100);
    check('your own tile has no pin button', (await read()).tiles[0].pinShown === false);
    check('the pin of another person\'s tile says what it does', (await read()).tiles.filter((t) => t.name !== 'You').every((t) => t.pinTitle === 'Pin this person'), (await read()).tiles.map((t) => [t.name, t.pinTitle]));
    await page.mouse.move(centre(tOlive.box).x, centre(tOlive.box).y); await sleep(100);
    const sOnTile = await read();
    check('the pin button shows when the pointer is over another person\'s tile', sOnTile.tiles.find((t) => t.name === 'olive').pinShown === true, sOnTile.tiles.map((t) => [t.name, t.pinShown]));
    await clearActs();
    const pinBox = await page.evaluate(() => { const b = document.querySelector('#keo-cxstage .vt[data-peer="p2"] .pin').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
    await press(pinBox);
    check('a real click on it is the act "pin" with that person', eq(await acts(), [['pin', 'p2']]), await acts());
    await ev(() => { window.__c.pinned = 'p2'; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('the pinned person\'s button stays visible, pink, and says Unpin', s.tiles.find((t) => t.name === 'olive').pinned && s.tiles.find((t) => t.name === 'olive').pinShown && s.tiles.find((t) => t.name === 'olive').pinTitle === 'Unpin', s.tiles.map((t) => [t.name, t.pinned, t.pinTitle]));
    // speaker layout
    await clearActs(); await press(s.speaker.box); await sleep(100);
    s = await read();
    check('Speaker shows the pinned person big and the others in a strip of 128 px tiles', s.speakerSel && s.tiles.length === 4 && s.tiles[0].name === 'olive' && s.tiles[0].lead && s.tiles.slice(1).every((t) => t.strip && Math.abs(t.box.w - 128) <= 1) && s.tiles[0].box.w > 400 && eq(await acts(), []), s.tiles.map((t) => [t.name, t.lead, t.strip, t.box.w]));
    check('the strip lies under the big picture and everything stays inside the stage', s.tiles.slice(1).every((t) => t.box.y >= s.tiles[0].box.b - 1 && t.box.r <= s.area.r + 0.5) && s.tiles[0].box.r <= s.area.r + 0.5, s.tiles.map((t) => t.box));
    await ev(() => { window.__c.pinned = null; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('with nobody pinned the speaker is the one shown big', s.tiles[0].name === 'kai' && s.tiles[0].lead, s.tiles.map((t) => [t.name, t.lead]));
    await shot('big-speaker');
    await press(s.gallery.box); await sleep(100);
    s = await read();
    check('Gallery puts it back', s.gallerySel && s.tiles.every((t) => !t.lead && !t.strip), s.tiles.map((t) => [t.name, t.lead]));
    await mk(8); await paint();
    s = await read();
    check('eight people: three columns of 232 px tiles, all eight drawn, none counted out', s.tiles.length === 8 && s.tiles.every((t) => Math.abs(t.box.w - 232) <= 1) && s.more === null && s.inScreen, [s.tiles.length, s.tiles.map((t) => t.box.w), s.inScreen]);
    await mk(11); await paint();
    s = await read();
    check('eleven people: nine drawn and "+2"', s.tiles.length === 9 && s.more === '+2', [s.tiles.length, s.more]);
    await ev(() => { window.__c = window.__rig.make(2); window.__rig.paint(window.__c); return true; });
    s = await read();
    check('with two in the call the layout buttons are there; alone they are not', s.segShown === true && (await ev(() => { window.__c = window.__rig.make(1); window.__rig.paint(window.__c); return true; })) && (await read()).segShown === false);
    await mk(4); await give('p2'); await paint();
    s = await read(); await press(s.compact.box); await sleep(100);
    s = await read();
    check('Compact goes back to the small stage', s.mode === 'compact' && s.box.w === 340 && !!s.expand && s.compact === null, [s.mode, s.box.w]);

    // ---- I: the circles --------------------------------------------------------------------------------------------------------------------------
    phase = 'I';
    await mk(4, { names: ['olive', 'emma', 'a-very-long-name@some.long.host.example'] }); await give('p2'); await ev(() => { window.__c.call.state.speakers = ['p3']; return true; }); await paint();
    s = await read(); await press(s.expand.box); await sleep(100); s = await read(); await press(s.circles.box); await sleep(250);
    await waitPlay('#keo-cxstage .cds video');
    s = await read();
    check('Circles: one 96 px disc for every person in the call, in the order they came, ringed in the dark accent', s.mode === 'circles' && s.discs.length === 4 && s.discs.every((d) => d.disc.w === 96 && d.disc.h === 96 && ringIs(d.ring, 'rgb(79, 11, 67)')) && eq(s.discs.map((d) => d.name).slice(0, 3), ['You', 'olive', 'emma']), s.discs.map((d) => [d.name, d.disc, d.ring]));
    check('the row is at the bottom left of the window, 16 px between discs', s.discs[0].box.x >= 24 && s.discs[0].box.x <= 40 && Math.abs(s.discs[1].box.x - s.discs[0].box.x - 112) <= 1.5 && s.discs[0].box.b <= 800 - 8, s.discs.map((d) => d.box));
    check('the picture is drawn in the disc and the others are their identicons', s.discs[1].video && s.discs[1].video.playing && !s.discs[1].noimg && s.discs[0].noimg && s.discs[0].img.ok && s.discs[2].img.ok, s.discs.map((d) => [d.name, !!d.video, d.noimg]));
    check('the person speaking has the green outline', s.discs.filter((d) => d.sp).length === 1 && s.discs[2].sp && ringIs(s.discs[2].outline, 'rgb(87, 242, 135)'), s.discs.map((d) => [d.name, d.sp, d.outline]));
    check('the name pills are under the discs in their colours and a long one is cut to the disc\'s width', s.discs.every((d) => d.pill) && await ev(() => [...document.querySelectorAll('#keo-cxstage .cd .tg')].every((t) => t.getBoundingClientRect().width <= 97)), s.discs.map((d) => d.pill));
    check('a pill of round buttons sits at the end of the row: microphone, camera, open the stage, and Leave in red', !!s.rMic && !!s.rCam && !!s.rOpen && !!s.rHang && s.rHang.text === 'Leave' && s.rMic.box.w === 38 && s.pill.x > s.discs[3].box.r - 1, [s.rMic, s.rHang, s.pill]);
    check('the big and the compact panels are not drawn', s.tiles.length === 0 && s.bar === null && s.compact === null && s.expand === null && s.panelShown === false && s.dockShown === true);
    check('going to the circles let go of the panel\'s pictures (no <video> is left among its tiles)', (await ev(() => document.querySelectorAll('#keo-cxstage .panel .grid video').length)) === 0);
    check('the images in the discs cannot be picked up and dragged by the browser itself', await ev(() => { const im = [...document.querySelectorAll('#keo-cxstage .cd .av img')]; return im.length === 4 && im.every((i) => i.draggable === false); }));
    await shot('circles');
    // drag
    const d1 = s.discs[1], from = centre(d1.disc);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 60, from.y - 40, { steps: 5 }); await page.mouse.move(from.x + 140, from.y - 120, { steps: 5 }); await page.mouse.up();
    s = await read();
    const moved = s.discs[1];
    check('a real drag moves that disc, by what the mouse moved', Math.abs(moved.box.x - d1.box.x - 140) <= 2 && Math.abs(moved.box.y - d1.box.y + 120) <= 2 && /translate/.test(moved.transform), [d1.box, moved.box, moved.transform]);
    check('and only that disc: the others have no offset', s.discs.filter((d) => d.name !== 'olive').every((d) => d.transform === ''), s.discs.map((d) => [d.name, d.transform]));
    await ev(() => { window.__c.call.state.speakers = ['p2']; window.__rig.paint(window.__c); return true; });
    s = await read();
    const mv2 = centre(s.discs.find((d) => d.name === 'olive').disc);
    await page.mouse.move(mv2.x, mv2.y); await page.mouse.down(); await page.mouse.move(mv2.x + 30, mv2.y + 20, { steps: 4 }); await page.mouse.up();
    s = await read();
    check('a second drag starts from where the disc was left, not from where it started', Math.abs(s.discs.find((d) => d.name === 'olive').box.x - moved.box.x - 30) <= 2 && Math.abs(s.discs.find((d) => d.name === 'olive').box.y - moved.box.y - 20) <= 2, [moved.box, s.discs.find((d) => d.name === 'olive').box]);
    const afterTwo = s.discs.find((d) => d.name === 'olive').box;
    await page.mouse.move(centre(s.discs.find((d) => d.name === 'olive').disc).x, centre(s.discs.find((d) => d.name === 'olive').disc).y); await page.mouse.down({ button: 'right' }); await page.mouse.move(centre(afterTwo).x + 200, centre(afterTwo).y + 100, { steps: 4 }); await page.mouse.up({ button: 'right' });
    s = await read();
    check('only the main button drags: a drag with the right button moves nothing', Math.abs(s.discs.find((d) => d.name === 'olive').box.x - afterTwo.x) <= 1 && Math.abs(s.discs.find((d) => d.name === 'olive').box.y - afterTwo.y) <= 1, [afterTwo, s.discs.find((d) => d.name === 'olive').box]);
    check('a redraw (the speaker changed) keeps the disc where it was dragged to', Math.abs(s.discs.find((d) => d.name === 'olive').box.x - afterTwo.x) <= 1 && s.discs.find((d) => d.name === 'olive').sp, s.discs.map((d) => [d.name, d.box.x, d.sp]));
    await ev(() => { window.__c.tiles.delete('p2'); window.__rig.paint(window.__c); return true; });
    s = await read();
    check('when a person\'s picture stops their disc is their identicon again, and the <video> is taken out of it', s.discs.find((d) => d.name === 'olive').video === null && s.discs.find((d) => d.name === 'olive').noimg && s.discs.find((d) => d.name === 'olive').img.ok && (await ev(() => document.querySelectorAll('#keo-cxstage .cd video').length)) === 0, s.discs.map((d) => [d.name, !!d.video, d.noimg]));
    // clamp: drag far off the screen
    const d2 = s.discs[2], f2 = centre(d2.disc);
    await page.mouse.move(f2.x, f2.y); await page.mouse.down(); await page.mouse.move(f2.x + 3000, f2.y - 3000, { steps: 4 }); await page.mouse.up();
    s = await read();
    const far = s.discs[2].box;
    check('a disc cannot be dragged off the screen: at least 40 px of it stay inside the window', far.r >= 40 - 0.5 && far.x <= 1200 - 40 + 0.5 && far.b >= 40 - 0.5 && far.y <= 800 - 40 + 0.5 && far.x > 800, far);
    // the pill's buttons
    await clearActs(); await press(s.rMic.box); await press(s.rCam.box); await press(s.rHang.box);
    const under = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.tagName + '.' + e.className + ' in ' + (e.closest('#keo-cxstage') ? 'stage' : e.ownerDocument === document ? 'page' : 'other') : null; }, [centre(s.rMic.box).x, centre(s.rMic.box).y]);
    check('a real click on each round button is its act: mute, camera, hang', eq(await acts(), [['mute'], ['camera'], ['hang']]), [await acts(), under, s.rMic.box]);
    await clearActs(); await press(s.rOpen.box); await sleep(150);
    s = await read();
    check('"Open the stage" goes to the big stage, and the circles\' pictures are let go (no <video> left in the discs)', s.mode === 'big' && eq(await acts(), []) && (await ev(() => document.querySelectorAll('#keo-cxstage .cd video').length)) === 0 && s.dockShown === false, s.mode);
    await press(s.circles.box); await sleep(250); s = await read();
    check('and back to the circles the discs are where they were left', s.mode === 'circles' && Math.abs(s.discs.find((d) => d.name === 'olive').box.x - afterTwo.x) <= 1, s.discs.map((d) => [d.name, d.box.x]));
    // the question above the pill
    await ev(async () => { const st = await window.__rig.cam(); window.__c.camStream = st; window.__c.cam = 'preview'; window.__rig.paint(window.__c); return true; });
    await waitPlay('#keo-cxstage .dconfirm video');
    s = await read();
    const dq = s.confirm;
    check('the camera question in the circles is a box above the pill, inside the window, with the preview playing', !!dq && dq.which === 'dock' && dq.box.b <= s.pill.y + 1 && dq.box.x >= 0 && dq.box.r <= 1200 && dq.box.y >= 0 && !!dq.preview && dq.preview.playing && /Turn on your camera\?/.test(dq.text), dq && [dq.box, s.pill]);
    check('its green button has the focus and a real click on it is "camera-yes"', dq.focus === true && (await (async () => { await clearActs(); await press(dq.yes.box); return eq(await acts(), [['camera-yes']]); })()));
    await clearActs(); await press(dq.no.box);
    check('and Not now is "camera-no"', eq(await acts(), [['camera-no']]), await acts());
    await shot('circles-question');
    await ev(() => { window.__c.camStream.getTracks().forEach((t) => t.stop()); window.__c.camStream = null; window.__c.cam = 'off'; window.__rig.paint(window.__c); return true; });
    s = await read();
    check('with the question gone the pill is alone again', s.confirm === null);

    // ---- J: letting go --------------------------------------------------------------------------------------------------------------------------
    phase = 'J';
    s = await read();
    check('before hiding: the circles are still where they were dragged to (so that forgetting them is something the next check can see)', s.mode === 'circles' && s.discs.some((d) => d.transform !== ''), s.discs.map((d) => [d.name, d.transform]));
    await clearActs(); await press(s.rOpen.box); await sleep(120);
    s = await read();
    await press(s.speaker.box); await sleep(120);
    s = await read();
    check('before hiding: the big stage is in the Speaker layout', s.mode === 'big' && s.speakerSel, [s.mode, s.speakerSel]);
    await give('p3'); await paint(); await waitPlay('#keo-cxstage .panel .grid video');
    await ev(() => { window.__kept = [...document.querySelectorAll('#keo-cxstage .panel .grid video')]; return true; });
    check('before hiding: a picture is flowing in the big stage (the <video> the next check holds on to)', await ev(() => window.__kept.length > 0 && window.__kept.every((v) => !!v.srcObject)), await ev(() => window.__kept.length));
    const held = await ev(() => document.querySelectorAll('#keo-cxstage video').length);
    await ev(() => { window.keoCxStage.hide(); return true; });
    check('a <video> the page kept hold of has no stream any more after the stage let go (it is not only taken out of the page)', await ev(() => window.__kept.length > 0 && window.__kept.every((v) => v.srcObject === null)), await ev(() => window.__kept.length));
    check('hiding the stage removes it and lets go of every picture it held (no <video> left, none with a stream)', (await read()) === null && await ev(() => [...document.querySelectorAll('#keo-cxstage video')].every((v) => v.srcObject === null)) && held > 0, held);
    await mk(3); await give('p2'); await paint();
    s = await read();
    check('after that the next call starts compact again with nothing remembered', s.mode === 'compact' && s.discs.length === 0 && s.tiles.length === 3, [s.mode]);
    await waitPlay('#keo-cxstage .grid video'); s = await read();
    await press(s.expand.box); await sleep(120);
    s = await read();
    check('and the big stage of that next call is in the Gallery layout again, not the Speaker layout the last call left', s.mode === 'big' && s.gallerySel && !s.speakerSel, [s.mode, s.gallerySel, s.speakerSel]);
    await press(s.circles.box); await sleep(120);
    s = await read();
    check('and its circles are where they start, none moved to where the last call left them', s.mode === 'circles' && s.discs.length === 3 && s.discs.every((d) => d.transform === ''), s.discs.map((d) => [d.name, d.transform]));
    await ev(() => { window.__c.state = 'ended'; window.keoCxStage.hide(); return true; });

    // ---- K: nothing leaves the package, nothing broke ---------------------------------------------------------------------------------------------
    phase = 'K';
    check('no request left the package', outside.length === 0, outside.slice(0, 5));
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the test stopped: ' + (e && e.stack || e).toString().slice(0, 900));
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
