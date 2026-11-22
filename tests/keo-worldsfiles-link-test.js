// "My files" and "My worlds" leading to each other, by real clicks and real typing: the Worlds and Wikis chips in My files (they open My worlds
// narrowed, they do not narrow the files), the line under My files' chips that says what the same words find in My worlds, the pills in
// My worlds (All, Worlds, Wikis), the line beside them that says what the same words find in My files, and what each click lands on (one
// window of each kind, the words and the pill set, every kind and folder of files shown so the counted files are the ones listed).
// Usage: [KEO_HEADLESS=1] node keo-worldsfiles-link-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass. Needs the kernel change in the package.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const Y = require(path.join(__dirname, '..', 'shell', 'keo-yjs.js'));
const ID = 'keoapnoighmdpncpbfffhcdgdjgjmpdn';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (!ok) failed++; }
const note = (s) => console.log('NOTE ' + s);
const errors = [];
let phase = '0 start';
const headless = !!process.env.KEO_HEADLESS;

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind, name) {
  let frame = null;
  for (let i = 0; i < 200; i++) {
    frame = worldFrame(page);
    if (frame) { try { if (await frame.evaluate(([k, n]) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k && (!n || window.keo.init.startup.name === n)), [kind, name || null])) break; } catch (e) { /* not ready */ } }
    frame = null; await sleep(300);
  }
  if (!frame) throw new Error('the world did not start as ' + kind + (name ? ' ' + name : ''));
  await sleep(2500);
  return frame;
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 12000)) return v; await sleep(250); } }
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => {
  if (a && Array.isArray(a.update)) a.update = new Uint8Array(a.update);
  return window.keo.call(o, a, 60000).then((r) => ({ ok: true, r: r && r.state ? Object.assign({}, r, { state: Array.from(r.state) }) : r }), (e) => ({ ok: false, e: e.message }));
}, [op, args || {}]);

// a page written the way the shell's own tests write one: an editor's side that hands over one update per change
function editor(o) {
  const doc = new Y.Doc(); doc.clientID = o.clientId;
  if (o.state && o.state.length) Y.applyUpdate(doc, Uint8Array.from(o.state));
  let sv = Y.encodeStateVector(doc), n = 0;
  return { change: (fn) => { fn(doc); const u = Y.encodeStateAsUpdate(doc, sv); sv = Y.encodeStateVector(doc); return Array.from(u); }, n: () => n++ };
}
async function makeWikiPage(frame, name, words) {
  const o = await keoCall(frame, 'wiki.open', { name });
  if (!o.ok) return o;
  const e = editor(o.r);
  const w = await keoCall(frame, 'wiki.edit', { session: o.r.session, n: e.n(), update: e.change((d) => d.getText('body').insert(0, words)) });
  await keoCall(frame, 'wiki.close', { session: o.r.session });
  return w;
}
const addFile = (page, name, type, size, seed) => page.evaluate(async ([n, t, s, d]) => {
  const L = window.keoLibrary, bytes = new Uint8Array(s); for (let i = 0; i < s; i++) bytes[i] = (i * 31 + d) & 255;
  const b = await L.fileBegin({ name: n, type: t, size: s });
  await L.fileChunk({ upload: b.upload, n: 0, bytes });
  return (await L.fileEnd({ upload: b.upload })).id;
}, [name, type, size, seed]);

// where a morph found by `pick` is, in page coordinates (the world sits in an iframe)
async function rectOf(page, frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext().shapeNode; const b = n.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }, [pick.toString(), arg === undefined ? null : arg]);
  if (!r || !r.w) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const clickRect = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + what); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
const worldsPart = (page, frame, name) => rectOf(page, frame, (n) => { const w = $world.submorphs.find((m) => m.name === 'WorldsBrowser'); return w && w.get(n); }, name);

// ---- My files, as a person sees it
const readFiles = (frame) => frame.evaluate(() => {
  const wins = $world.submorphs.filter((m) => m.name === 'MyFilesBrowser'), root = document.querySelector('.mf-root');
  if (!wins.length || !root) return null;
  const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  return {
    windows: wins.length,
    rows: [...root.querySelectorAll('.mf-row')].map((r) => (r.querySelector('.mf-nmx') || {}).title || ''),
    fileKinds: [...root.querySelectorAll('.mf-kinds button[data-act=kind]')].map((b) => b.innerText).join(),
    pressed: [...root.querySelectorAll('.mf-kinds button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.innerText).join(),
    go: [...root.querySelectorAll('.mf-kinds button[data-act=goto]')].map((b) => ({ label: flat(b.childNodes[0].textContent), tip: b.title, pressed: b.hasAttribute('aria-pressed') })),
    hint: flat((root.querySelector('.mf-hint') || {}).innerText), hintShown: !!root.querySelector('.mf-hint') && root.querySelector('.mf-hint').offsetHeight > 0,
    query: root.querySelector('[data-el=q]').value
  };
});
// ---- My worlds, as a person sees it
const readWorlds = (frame) => frame.evaluate(() => {
  const wins = $world.submorphs.filter((m) => m.name === 'WorldsBrowser');
  if (!wins.length) return null;
  const win = wins[0], list = win.get('worldsList');
  const texts = (m) => { const out = []; (function walk(x) { if (typeof x.textString === 'string' && x.textString.trim()) out.push(x.textString.trim()); (x.submorphs || []).forEach(walk); })(m); return out; };
  const pill = (n) => { const p = win.get('kindPill-' + n); if (!p) return null; return { text: String(p.get('kindPillLabel').textString), bg: getComputedStyle(p.renderContext().shapeNode).backgroundColor }; };
  const hint = win.get('filesHint');
  return {
    windows: wins.length,
    rows: (list ? list.submorphs : []).filter((m) => m.name === 'worldRow').map((r) => ({ name: r.worldName, texts: texts(r) })),
    message: list ? list.submorphs.filter((m) => !m.name).map((m) => String(m.textString)).join('|') : null,
    query: win.get('searchInput') ? String(win.get('searchInput').textString) : null,
    pills: { all: pill('all'), world: pill('world'), wiki: pill('wiki') },
    hint: hint ? String(hint.textString) : null, hintShown: !!hint && hint.isVisible() && !!String(hint.textString)
  };
});
const PINK = 'rgb(240, 26, 105)';
const onPill = (s) => ['all', 'world', 'wiki'].filter((k) => s.pills[k] && s.pills[k].bg === PINK).join();
const rowNames = (s) => s.rows.map((r) => r.name || r.texts[0]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const profile = path.join(WORK, 'profile-worldsfiles-' + process.pid);
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless, viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT));
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });

    phase = '1 set up';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
    await keoCall(frame, 'world.go', { kind: 'enter' }).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    // two saved worlds (one has the word in its name), two wiki pages (the same), three files (two with the word)
    for (const name of ['Sunset trip', 'Garden']) {
      await keoCall(frame, 'world.go', { kind: 'blank', name }).catch(() => {});
      frame = await waitForWorld(page, 'blank', name);
      await frame.evaluate(() => new Promise((res) => $world.saveWorld(() => res())));
    }
    const w1 = await makeWikiPage(frame, 'Sunset notes', 'warm light');
    const w2 = await makeWikiPage(frame, 'Garden notes', 'green things');
    check('set-up: both wiki pages were accepted by the shell', w1.ok && w1.r.status === 'accepted' && w2.ok && w2.r.status === 'accepted', [w1, w2]);
    await addFile(page, 'sunset.png', 'image/png', 3000, 1);
    await addFile(page, 'sunset-2.jpg', 'image/jpeg', 3100, 2);
    await addFile(page, 'tone.wav', 'audio/wav', 5000, 3);
    const held = await page.evaluate(async () => ({ worlds: (await window.keoWorlds.list()).map((w) => w.name).sort(), pages: (await window.keoWiki.pages().list()).map((p) => p.name).sort() }));
    check('set-up: the shell holds the two worlds and the two pages', held.worlds.join() === 'Garden,Sunset trip' && held.pages.join() === 'Garden notes,Sunset notes', held);

    const menu = (label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === l)[1](); }, label);
    // the two windows open on the same spot, so one covers the other: a person would bring the one they want forward first
    const showFiles = () => frame.evaluate(() => { const w = $world.submorphs.find((m) => m.name === 'MyFilesBrowser'); if (w) w.comeForward(); });
    const typeInFiles = async (text) => { await showFiles(); await frame.click('.mf-root [data-el=q]'); await page.keyboard.press('Control+A'); if (text) await page.keyboard.type(text); else await page.keyboard.press('Delete'); };

    phase = '2 the chips in My files';
    await menu('My files');
    let f = await until(async () => { const s = await readFiles(frame); return s && s.rows.length === 3 ? s : null; });
    check('files: the window lists the three files', !!f, await readFiles(frame));
    check('files: the kinds of file are still All, Pictures, Videos, Audios, Docs, and All is chosen', f && f.fileKinds === 'All,Pictures,Videos,Audios,Docs' && f.pressed === 'All', f);
    check('files: Worlds and Wikis stand beside them, with a note of where they lead, and are not choices', f && f.go.length === 2 && f.go[0].label === 'Worlds' && f.go[1].label === 'Wikis' && /My worlds/.test(f.go[0].tip) && /My worlds/.test(f.go[1].tip) && f.go.every((g) => !g.pressed), f && f.go);
    check('files: with no words typed there is no line about My worlds', f && !f.hintShown && f.hint === '', f);

    phase = '3 the line in My files';
    await typeInFiles('sunset');
    f = await until(async () => { const s = await readFiles(frame); return s && s.hintShown ? s : null; });
    check('files: typing "sunset" says what My worlds has for it: 1 world, 1 wiki page', f && f.hint === 'Also in My worlds: 1 world, 1 wiki page', f);
    try { await page.screenshot({ path: path.join(WORK, 'worldsfiles-myfiles.png') }); } catch (e) { /* a picture for a person to look at */ }
    check('files: and the list holds the two files with that word', f && f.rows.slice().sort().join() === 'sunset-2.jpg,sunset.png', f && f.rows);
    await typeInFiles('garden');
    f = await until(async () => { const s = await readFiles(frame); return s && s.rows.length === 0 ? s : null; });
    await sleep(900);
    f = await readFiles(frame);
    check('files: "garden" is in My worlds (a world and a page) but in no file name: the line says so while the list is empty', f && f.rows.length === 0 && f.hint === 'Also in My worlds: 1 world, 1 wiki page', f);
    await typeInFiles('zebra');
    f = await until(async () => { const s = await readFiles(frame); return s && !s.hintShown ? s : null; });
    check('files: words that nothing in My worlds holds show no line (not "0 worlds")', !!f && f.hint === '', await readFiles(frame));
    await typeInFiles('');
    f = await until(async () => { const s = await readFiles(frame); return s && s.rows.length === 3 && !s.hintShown ? s : null; });
    check('files: clearing the words clears the line and lists every file', !!f, await readFiles(frame));

    phase = '4 a chip in My files';
    await typeInFiles('sunset');
    await until(async () => { const s = await readFiles(frame); return s && s.hintShown ? s : null; });
    await frame.click('.mf-root .mf-kinds button[data-goto=world]');
    let w = await until(async () => { const s = await readWorlds(frame); return s && s.rows.length > 0 && s.query === 'sunset' && onPill(s) === 'world' ? s : null; });
    check('worlds: "Worlds" in My files opens My worlds with the same words and only the Worlds pill on', !!w, await readWorlds(frame));
    check('worlds: and the list is the one world with that word (no wiki page)', w && rowNames(w).join() === 'Sunset trip', w && w.rows);
    await showFiles();
    f = await readFiles(frame);
    check('files: the files stay as they were: the chip narrowed nothing', f && f.rows.length === 2 && f.pressed === 'All' && f.query === 'sunset', f);
    await showFiles();
    await frame.click('.mf-root .mf-kinds button[data-goto=wiki]');
    w = await until(async () => { const s = await readWorlds(frame); return s && onPill(s) === 'wiki' && s.rows.length === 1 && s.rows[0].texts.join(' ').indexOf('Sunset notes') >= 0 ? s : null; });
    check('worlds: "Wikis" in My files brings the same window forward, set to the Wikis pill: the one page with that word, and one window only', !!w && w.windows === 1, await readWorlds(frame));
    await typeInFiles('');
    await showFiles();
    await frame.click('.mf-root .mf-kinds button[data-goto=wiki]');
    w = await until(async () => { const s = await readWorlds(frame); return s && s.query === '' && onPill(s) === 'wiki' && s.rows.length === 2 ? s : null; });
    check('worlds: "Wikis" with no words lists both pages and nothing else', !!w && w.rows.map((r) => r.texts.join(' ')).join('|').indexOf('Garden notes') >= 0, await readWorlds(frame));

    phase = '5 the pills in My worlds';
    await clickRect(page, await worldsPart(page, frame, 'kindPill-world'), 'Worlds pill');
    w = await until(async () => { const s = await readWorlds(frame); return s && onPill(s) === 'world' && s.rows.length === 2 ? s : null; });
    check('worlds: the Worlds pill lists the two saved worlds, no page', !!w && rowNames(w).slice().sort().join() === 'Garden,Sunset trip', await readWorlds(frame));
    await clickRect(page, await worldsPart(page, frame, 'kindPill-all'), 'All pill');
    w = await until(async () => { const s = await readWorlds(frame); return s && onPill(s) === 'all' && s.rows.length === 4 ? s : null; });
    check('worlds: the All pill lists the two worlds and the two pages', !!w, await readWorlds(frame));
    check('worlds: with no words there is no line about My files', w && !w.hintShown, w && w.hint);
    await clickRect(page, await worldsPart(page, frame, 'kindPill-wiki'), 'Wikis pill');
    await until(async () => { const s = await readWorlds(frame); return s && onPill(s) === 'wiki' ? s : null; });

    phase = '6 words typed in My worlds';
    await clickRect(page, await worldsPart(page, frame, 'searchInput'), 'search field');
    await page.keyboard.type('zebra');
    w = await until(async () => { const s = await readWorlds(frame); return s && s.rows.length === 0 && /No wiki page matches/.test(s.message || '') ? s : null; });
    check('worlds: on the Wikis pill, words that no page holds say "No wiki page matches" (not "No world")', !!w, await readWorlds(frame));
    check('worlds: and no line about files', w && !w.hintShown, w && w.hint);
    await page.keyboard.press('Control+A'); await page.keyboard.type('sunset');
    w = await until(async () => { const s = await readWorlds(frame); return s && s.query === 'sunset' && s.rows.length === 1 && s.hintShown ? s : null; });
    check('worlds: typing "sunset" on the Wikis pill leaves the one page, and the line says "Also in My files: 2 files"', !!w && w.hint === 'Also in My files: 2 files', await readWorlds(frame));
    try { await page.screenshot({ path: path.join(WORK, 'worldsfiles-myworlds.png') }); } catch (e) { /* a picture for a person to look at */ }
    await clickRect(page, await worldsPart(page, frame, 'kindPill-all'), 'All pill');
    w = await until(async () => { const s = await readWorlds(frame); return s && onPill(s) === 'all' && s.rows.length === 2 ? s : null; });
    check('worlds: the All pill with those words lists the world and the page that My files counted (1 world, 1 wiki page)', !!w, await readWorlds(frame));

    phase = '7 the line in My worlds leads to My files';
    // My files is set to something narrower first: the line must show the counted files, so it resets the kind and the folder
    await menu('My files');
    await until(async () => { const s = await readFiles(frame); return s && s.windows === 1; });
    await frame.click('.mf-root .mf-kinds button[data-kind="audio/"]');
    f = await until(async () => { const s = await readFiles(frame); return s && s.pressed === 'Audios' && s.rows.length === 1 ? s : null; });
    check('files: set to Audios beforehand', !!f && f.rows.join() === 'tone.wav', f);
    await frame.evaluate(() => { const w = $world.submorphs.find((m) => m.name === 'WorldsBrowser'); if (w) w.comeForward(); });
    await clickRect(page, await worldsPart(page, frame, 'filesHint'), 'the line about files');
    f = await until(async () => { const s = await readFiles(frame); return s && s.query === 'sunset' && s.pressed === 'All' && s.rows.length === 2 ? s : null; });
    check('files: the line brings the one My files window forward, with "sunset", every kind chosen and the two counted files listed', !!f && f.windows === 1 && f.rows.slice().sort().join() === 'sunset-2.jpg,sunset.png', await readFiles(frame));
    check('files: and it shows the line back to My worlds for the same words', f && (await until(async () => { const s = await readFiles(frame); return s && s.hint === 'Also in My worlds: 1 world, 1 wiki page'; })) !== null, await readFiles(frame));
    await showFiles();
    await frame.click('.mf-root .mf-hint button');
    w = await until(async () => { const s = await readWorlds(frame); return s && s.query === 'sunset' && onPill(s) === 'all' && s.rows.length === 2 ? s : null; });
    check('worlds: the line in My files opens My worlds on the All pill with the same words, one window', !!w && w.windows === 1, await readWorlds(frame));

    phase = '8 end';
    const f2 = await readFiles(frame), w2s = await readWorlds(frame);
    check('one window of each kind at the end', f2 && f2.windows === 1 && w2s && w2s.windows === 1, [f2 && f2.windows, w2s && w2s.windows]);
    check('no page error or console error during the run', errors.length === 0, errors);
  } catch (e) {
    check('the run reached its end: ' + e.message, false, phase);
    console.log(e.stack);
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log(failed === 0 ? 'ALL PASS' : failed + ' FAILED');
  process.exit(failed === 0 ? 0 : 1);
})();
