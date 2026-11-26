// The identity's own BADGES on this device (the badge row on the home page, the "Add badge" picker and the "Manage badges" dialog of the kernel,
// in their local mode over shell/keo-badges.js), used the way a person would: real clicks on the page's buttons, real keys in the picker's
// field, a badge removed by pointing at it. What is looked at:
//   - with nobody signed in the badges cannot be read or written; signed in, the row is empty and offers "Add badge";
//   - a place typed and added; a transit line picked from the list with "Friends" chosen as who sees it; a school; the row shows each, and the
//     shell holds each with the who-sees choice that was clicked; a second place REPLACES the first (and the picker says so);
//   - "Manage badges": a badge moved up with its button, another badge's who-sees choice changed (the native drop-down is set through the
//     browser's select-option call, not by clicking the operating system's popup), Save keeps the order and the choice; a removal followed by
//     Cancel changes nothing;
//   - a badge removed from the row by pointing at it and clicking its round button;
//   - twenty badges: the picker says there is no room;
//   - a reload, and a sign-out then a sign-in: all of it is still there;
//   - what a hostile world could ask for through the bridge (a colour pair nobody can read, a kind that is not one, twenty-one badges, two
//     places, a stand-in id) is refused with a sentence and leaves the list as it was; any other key on a badge is dropped;
//   - the page asks no host (no request for /badges or /settings); the disk holds the record sealed, with a control; removing the identity
//     removes its badges and leaves another record alone.
// The shell's checks are in tests/keo-badges-test.js (no browser). NOT covered: a friend looking at the row (the who-sees choice is kept and
// not read yet), a real authenticator, the desktop app, a narrow window, a headed run.
// Needs a package whose kernel files hold the local mode of the badge row (HomestarBadges.isLocal) and the shell files for badges.get/set.
// Usage: [KEO_HEADLESS=1] node keo-badges-ui-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const ID = 'keoapnoighmdpncpbfffhcdgdjgjmpdn';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else failed++; }
const note = (s) => console.log('NOTE ' + s);
const errors = [];
let phase = '0 start';
const headless = !!process.env.KEO_HEADLESS;
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const lib = (n) => ({ id: 'lib' + String(n).padStart(5, '0'), kind: 'library', visibility: 'anyone', label: 'Library ' + n, abbr: 'L' + n });

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  let frame = null;
  for (let i = 0; i < 200; i++) {
    frame = worldFrame(page);
    if (frame) { try { if (await frame.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) break; } catch (e) { /* not ready */ } }
    frame = null; await sleep(300);
  }
  if (!frame) throw new Error('the world did not start as ' + kind);
  await sleep(2500);
  return frame;
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 12000)) return v; await sleep(250); } }
const frameOffset = async (frame) => (await frame.frameElement()).boundingBox();
// Every visible text of the world, outermost first
const allTexts = (frame) => frame.evaluate(() => { const out = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) out.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world); return out.filter(Boolean); });
// Where the LAST visible text with exactly these words is (the last one is the one on top: a dialog is added to the world after the page)
async function textRect(frame, words) {
  const r = await frame.evaluate((t) => { let hit = null; (function walk(m) { if (typeof m.textString === 'string' && m.textString.trim() === t && m.renderContext && m.renderContext().shapeNode) { const b = m.renderContext().shapeNode.getBoundingClientRect(); if (b.width > 0) hit = { x: b.x, y: b.y, w: b.width, h: b.height }; } (m.submorphs || []).forEach(walk); })($world); return hit; }, words);
  if (!r) return null;
  const off = await frameOffset(frame);
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
// Where a DOM node of the world is, by its aria-label
async function ariaRect(frame, label) {
  const r = await frame.evaluate((l) => { const n = Array.from(document.querySelectorAll('[aria-label]')).filter((x) => x.getAttribute('aria-label') === l).pop(); if (!n) return null; const b = n.getBoundingClientRect(); return b.width > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, label);
  if (!r) return null;
  const off = await frameOffset(frame);
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
const clickText = async (page, frame, words) => { const r = await until(() => textRect(frame, words), 8000); await click(page, r, 'text "' + words + '"'); await sleep(700); };
const clickAria = async (page, frame, label) => { const r = await until(() => ariaRect(frame, label), 8000); await click(page, r, 'control "' + label + '"'); await sleep(700); };
const getBadges = (frame) => keoCall(frame, 'badges.get');
const kinds = (r) => r.ok ? r.r.badges.map((b) => b.kind + ':' + (b.label || b.agency)).join(' | ') : 'ERR ' + r.e;
const dialogOpen = async (frame) => { const t = await allTexts(frame); return t.indexOf('Add a badge') >= 0 || t.indexOf('Who can see this badge') >= 0; };
const dialogGone = (frame) => until(async () => !(await dialogOpen(frame)), 15000);
// the home page's texts that are not the dialog's
const homeHas = async (frame, words) => (await allTexts(frame)).indexOf(words) >= 0;

// the picker, by clicks: open it, pick a kind by the words on its row
async function openPicker(page, frame, kindRow) {
  await clickText(page, frame, 'Add badge');
  const open = await until(async () => (await allTexts(frame)).indexOf('Add a badge') >= 0, 8000);
  if (!open) throw new Error('the picker did not open');
  await clickText(page, frame, kindRow);
}
const typeInto = async (page, frame, aria, text) => { await clickAria(page, frame, aria); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); await page.keyboard.type(text, { delay: 25 }); await sleep(500); };
const saveInPicker = async (page, frame) => { await clickText(page, frame, 'Add badge'); };       // the LAST "Add badge" is the dialog's own button

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const profile = path.join(WORK, 'profile-badges-' + process.pid);
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT));
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(d.type()); if (d.type() !== 'beforeunload') errors.push('DIALOG ' + d.type() + ' ' + d.message().slice(0, 200)); d.accept().catch(() => {}); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const shot = (name) => page.screenshot({ path: path.join(WORK, 'badges-' + name + '.png') }).catch(() => {});

    phase = '1 nobody signed in';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    let r = await keoCall(frame, 'badges.get');
    check('with nobody signed in the badges cannot be read', r.ok === false && /Sign in/.test(r.e), r);
    r = await keoCall(frame, 'badges.set', { badges: [] });
    check('and cannot be written', r.ok === false && /Sign in/.test(r.e), r);
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
    const did = made.did;
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    r = await getBadges(frame);
    check('signed in, nothing is stored yet: an empty list', r.ok && r.r.badges.length === 0 && r.r.stored === false, r);
    check('the home page offers "Add badge" and "Manage badges" and shows no badge', await homeHas(frame, 'Add badge') && await homeHas(frame, 'Manage badges') && !(await homeHas(frame, 'Oakland, CA')));
    check('the page knows it is a local identity (no host to ask)', await frame.evaluate(() => lively.identity.HomestarBadges.isLocal()) === true);

    phase = '2 a place';
    await openPicker(page, frame, 'A place');
    await typeInto(page, frame, 'Place', 'Oakland, CA');
    let t = await allTexts(frame);
    check('the form says what it is for and offers the choices of who sees it', t.indexOf('Who can see this badge') >= 0 && ['Anyone', 'Friends', 'Orbit', 'Only me'].every((x) => t.indexOf(x) >= 0), t.slice(-30));
    await saveInPicker(page, frame);
    check('the picker closes after "Add badge"', await dialogGone(frame));
    r = await getBadges(frame);
    check('the shell holds the place, visible to anyone (the default)', r.ok && r.r.badges.length === 1 && r.r.badges[0].kind === 'place' && r.r.badges[0].label === 'Oakland, CA' && r.r.badges[0].visibility === 'anyone' && r.r.stored === true, r);
    check('the row shows it', !!(await until(() => homeHas(frame, 'Oakland, CA'), 8000)));
    await shot('1-place');

    phase = '3 a transit line, shared with friends';
    await openPicker(page, frame, 'A transit line');
    await clickText(page, frame, 'Orange Line');
    await clickText(page, frame, 'Friends');
    await saveInPicker(page, frame);
    check('the picker closes', await dialogGone(frame));
    r = await getBadges(frame);
    const line = r.ok && r.r.badges.filter((b) => b.kind === 'transit')[0];
    check('the shell holds the line with its agency, colours and the "Friends" that was clicked', !!line && line.agency === 'BART' && line.label === 'Orange Line' && /^#[0-9A-F]{6}$/.test(line.color) && line.visibility === 'friends' && r.r.badges[0].kind === 'place', r);
    check('the row shows the line', !!(await until(() => homeHas(frame, 'Orange Line'), 8000)));

    phase = '4 a school';
    await openPicker(page, frame, 'A school or community');
    await clickText(page, frame, 'UC Berkeley');
    await saveInPicker(page, frame);
    check('the picker closes', await dialogGone(frame));
    r = await getBadges(frame);
    check('the list is the place, the line, the school (the order they were added, the place first)', kinds(r) === 'place:Oakland, CA | transit:Orange Line | school:UC Berkeley', kinds(r));
    check('the row shows the school', !!(await until(() => homeHas(frame, 'UC Berkeley'), 8000)));
    await shot('2-three');

    phase = '5 a second place replaces the first';
    await openPicker(page, frame, 'A place');
    t = await allTexts(frame);
    check('the picker says it will replace the place that is there', t.some((x) => /replaces .Oakland, CA./.test(x)), t.filter((x) => /replace/i.test(x)));
    await typeInto(page, frame, 'Place', 'Berkeley, CA');
    await saveInPicker(page, frame);
    check('the picker closes', await dialogGone(frame));
    r = await getBadges(frame);
    check('there is still one place, the new one, first', kinds(r) === 'place:Berkeley, CA | transit:Orange Line | school:UC Berkeley', kinds(r));

    phase = '6 manage badges: move, who sees, save';
    await clickText(page, frame, 'Manage badges');
    await until(() => ariaRect(frame, 'Remove UC Berkeley'), 10000);
    const names = ['Berkeley, CA', 'BART Orange Line', 'UC Berkeley'];
    const have = {}; for (const n of names) have[n] = !!(await ariaRect(frame, 'Remove ' + n));
    check('the dialog lists each badge by name (a Remove button for each)', names.every((n) => have[n]), { have, texts: await allTexts(frame) });
    await shot('3-manage');
    await clickAria(page, frame, 'Move UC Berkeley up');
    await frame.selectOption('select[aria-label="Who can see BART Orange Line"]', 'private');
    await sleep(500);
    await clickText(page, frame, 'Save');
    check('the dialog closes after Save', await until(async () => !(await allTexts(frame)).some((x) => /Move UC Berkeley/.test(x)), 15000) !== null && !(await allTexts(frame)).includes('Save'));
    r = await getBadges(frame);
    check('the order is the place, the school, the line, and the line is now "Only me"', kinds(r) === 'place:Berkeley, CA | school:UC Berkeley | transit:Orange Line' && r.r.badges[2].visibility === 'private', r.ok && r.r.badges.map((b) => b.kind + ':' + b.visibility));
    check('the content of each badge (colours, short names) is as it was', r.ok && r.r.badges[2].color === line.color && r.r.badges[2].agency === 'BART', r);

    phase = '7 manage badges: a removal, then Cancel';
    const before = JSON.stringify((await getBadges(frame)).r.badges);
    await clickText(page, frame, 'Manage badges');
    await until(async () => (await ariaRect(frame, 'Remove UC Berkeley')), 10000);
    await clickAria(page, frame, 'Remove UC Berkeley');
    t = await allTexts(frame);
    check('the dialog no longer lists the school while it is open', !t.some((x) => /Move UC Berkeley|Remove UC Berkeley/.test(x)) || (await ariaRect(frame, 'Remove UC Berkeley')) === null);
    await clickText(page, frame, 'Cancel');
    await sleep(800);
    check('Cancel kept everything: the stored list is as it was', JSON.stringify((await getBadges(frame)).r.badges) === before);
    check('and the row still shows the school', await homeHas(frame, 'UC Berkeley'));

    phase = '7b manage badges: a badge added inside the dialog';
    // "Add badge" inside the dialog opens the picker, which stores its badge straight away; the dialog then reads the stored list again and
    // merges the new badge in, keeping what was done in it. Then Save writes the whole list.
    const listBefore7b = (await getBadges(frame)).r.badges;
    await clickText(page, frame, 'Manage badges');
    await until(() => ariaRect(frame, 'Remove UC Berkeley'), 10000);
    await clickAria(page, frame, 'Move UC Berkeley down');
    await clickText(page, frame, 'Add badge');
    await until(async () => (await allTexts(frame)).indexOf('Add a badge') >= 0, 8000);
    await clickText(page, frame, 'A library');
    await typeInto(page, frame, 'Library name', 'Oakland Public Library');
    await saveInPicker(page, frame);
    check('the dialog shows the badge the picker added, keeping the move done before it', !!(await until(() => ariaRect(frame, 'Remove Oakland Public Library'), 10000)) && !!(await ariaRect(frame, 'Remove UC Berkeley')));
    check('the picker stored it straight away (before Save)', kinds(await getBadges(frame)) === kinds({ ok: true, r: { badges: listBefore7b } }) + ' | library:Oakland Public Library', kinds(await getBadges(frame)));
    await clickText(page, frame, 'Save');
    await dialogGone(frame);
    r = await getBadges(frame);
    check('Save wrote the list with the new library, a stamp of letters, and the school in the order it was left', r.ok && r.r.badges.some((b) => b.kind === 'library' && b.label === 'Oakland Public Library' && /^[A-Z0-9]{1,4}$/.test(b.abbr)) && r.r.badges.length === listBefore7b.length + 1, r.ok && r.r.badges.map((b) => b.kind + ':' + b.label));
    await shot('3b-library');
    await keoCall(frame, 'badges.set', { badges: listBefore7b });
    await page.reload();
    frame = await waitForWorld(page, 'homestar');

    phase = '8 a badge removed from the row by pointing at it';
    const rect = await textRect(frame, 'UC Berkeley');
    await page.mouse.move(rect.x + rect.w / 2, rect.y + rect.h / 2);
    const rm = await until(() => ariaRect(frame, 'Remove UC Berkeley'), 8000);
    check('pointing at a badge brings its round remove button', !!rm);
    await shot('4-hover');
    if (rm) await click(page, rm, 'remove button');
    await sleep(1200);
    r = await getBadges(frame);
    check('clicking it removed that badge and nothing else', kinds(r) === 'place:Berkeley, CA | transit:Orange Line', kinds(r));
    check('and the row no longer shows it', !(await homeHas(frame, 'UC Berkeley')) && await homeHas(frame, 'Orange Line'));

    phase = '9 twenty badges';
    const keep = (await getBadges(frame)).r.badges;
    r = await keoCall(frame, 'badges.set', { badges: Array.from({ length: 20 }, (_, i) => lib(i + 1)) });
    check('twenty badges are accepted', r.ok && r.r.badges.length === 20, r);
    await page.reload();
    frame = await waitForWorld(page, 'homestar');
    await clickText(page, frame, 'Add badge');
    await until(async () => (await allTexts(frame)).indexOf('Add a badge') >= 0, 8000);
    await clickText(page, frame, 'A library');
    t = await allTexts(frame);
    check('the picker says there is no room', t.some((x) => /already have 20 badges/.test(x)), t.filter((x) => /badge/i.test(x)));
    await clickText(page, frame, 'Cancel');
    r = await keoCall(frame, 'badges.set', { badges: keep });
    check('the earlier list is put back', r.ok && kinds(r) === 'place:Berkeley, CA | transit:Orange Line', kinds(r));

    phase = '10 reload, sign-out, sign-in';
    await page.reload();
    frame = await waitForWorld(page, 'homestar');
    r = await getBadges(frame);
    check('after a reload the badges are all there', r.ok && kinds(r) === 'place:Berkeley, CA | transit:Orange Line' && r.r.badges[1].visibility === 'private', r);
    check('and the row shows them', !!(await until(async () => (await homeHas(frame, 'Berkeley, CA')) && (await homeHas(frame, 'Orange Line')), 15000)));
    await page.evaluate(() => window.keoIdentity.signOut());
    r = await page.evaluate(() => window.keoBadges.get().then((x) => ({ ok: true, x }), (e) => ({ ok: false, e: e.message })));
    check('after sign-out the badges cannot be read', r.ok === false && /Sign in/.test(r.e), r);
    await page.evaluate((d) => window.keoIdentity.signIn({ did: d }), did);
    r = await page.evaluate(() => window.keoBadges.get().then((x) => ({ ok: true, x }), (e) => ({ ok: false, e: e.message })));
    check('after signing in again they are all there', r.ok && r.x.badges.length === 2, r);

    phase = '11 what a hostile world could ask for';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    const base = JSON.stringify((await getBadges(frame)).r);
    const good = (await getBadges(frame)).r.badges;
    const bad = [['a colour pair nobody can read', [{ id: 'abcdef12', kind: 'school', label: 'x', color: '#777777', textColor: '#888888' }], /hard to read/],
      ['a kind that is not one', [{ id: 'abcdef12', kind: 'mood', label: 'x' }], /not one of/],
      ['twenty-one badges', Array.from({ length: 21 }, (_, i) => lib(i + 1)), /at most 20/],
      ['two places', [{ id: 'abcdef12', kind: 'place', label: 'a' }, { id: 'abcdef13', kind: 'place', label: 'b' }], /only one place/],
      ['the stand-in id a host gives an old place', [{ id: '_legacy', kind: 'place', label: 'a' }], /valid id/],
      ['a list that is not a list', { a: 1 }, /must be a list/],
      ['a text colour that is not a colour', [{ id: 'abcdef12', kind: 'school', label: 'x', color: '#000000', textColor: 'red' }], /text colour/]];
    for (const [what, list, re] of bad) {
      const x = await keoCall(frame, 'badges.set', { badges: list });
      check('refused with a sentence: ' + what, x.ok === false && re.test(x.e), x);
    }
    check('and none of those left a trace', JSON.stringify((await getBadges(frame)).r) === base);
    r = await keoCall(frame, 'badges.set', { badges: [Object.assign({}, good[0], { onclick: 'alert(1)', html: '<b>' })] });
    check('any other key on a badge is dropped, not kept', r.ok && Object.keys(r.r.badges[0]).sort().join() === 'id,kind,label,visibility', r.ok && Object.keys(r.r.badges[0]));
    await keoCall(frame, 'badges.set', { badges: good });

    phase = '12 on disk and on the wire';
    await page.evaluate(() => {
      window.__scan = (words) => new Promise((res, rej) => {
        const q = indexedDB.open('keo-badges');
        q.onerror = () => rej(q.error);
        q.onsuccess = () => {
          const db = q.result, t = db.transaction('records', 'readonly'), s = t.objectStore('records'), k = s.getAllKeys(), v = s.getAll();
          t.oncomplete = () => {
            let hay = k.result.join('\n'); v.result.forEach((x) => { hay += '\n' + Array.from(new Uint8Array(x.ct)).map((b) => String.fromCharCode(b)).join(''); });
            db.close(); res({ records: k.result.length, found: words.filter((w) => hay.indexOf(w) >= 0), bytes: hay.length });
          };
        };
      });
    });
    const scan = await page.evaluate(() => window.__scan(['Berkeley', 'Oakland', 'BART', 'Orange', 'private', 'friends', 'color']));
    check('the record is on disk and none of the badges can be read in it', scan.records === 1 && scan.found.length === 0 && scan.bytes > 100, scan);
    const ctl = await page.evaluate((d) => window.__scan([d]), did);
    check('(control) the same scan finds the one thing that is meant to be readable, the identity in the key', ctl.found.length === 1 && ctl.found[0] === did, ctl);
    const hostAsked = requests.filter((u) => /\/@[^/]*\/(badges|settings)/.test(u));
    check('no request was made for /@.../badges or /@.../settings (the package\'s own badge pictures are not a host)', hostAsked.length === 0, hostAsked);

    phase = '13 removing the identity';
    await page.evaluate(() => new Promise((res, rej) => { const q = indexedDB.open('keo-badges'); q.onerror = () => rej(q.error); q.onsuccess = () => { const db = q.result, t = db.transaction('records', 'readwrite'); t.objectStore('records').put({ iv: new Uint8Array(12), ct: new Uint8Array([1, 2, 3]) }, 'did:keo:decoy-two'); t.oncomplete = () => { db.close(); res(); }; }; }));
    await page.bringToFront();
    const pend = keoCall(frame, 'identity.remove', { did }).catch(() => ({}));
    await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 15000 });
    await page.click('#keo-confirm button[data-ans="yes"]');
    let left = null;
    for (let i = 0; i < 80 && !(left && left.ids === 0); i++) {
      await sleep(500);
      left = await page.evaluate(async () => { const ids = (await window.keoIdentity.list()).length; const keys = await new Promise((res, rej) => { const q = indexedDB.open('keo-badges'); q.onerror = () => rej(q.error); q.onsuccess = () => { const db = q.result, t = db.transaction('records', 'readonly'), k = t.objectStore('records').getAllKeys(); t.oncomplete = () => { db.close(); res(k.result); }; }; }); return { ids, keys }; }).catch(() => null);
    }
    check('removing the identity removed its badges and left the other record alone', !!left && left.ids === 0 && left.keys.length === 1 && left.keys[0] === 'did:keo:decoy-two', left);
    await Promise.race([pend, sleep(1000)]);

    if (dialogs.length) note('the browser raised ' + dialogs.length + ' dialog(s), types: ' + dialogs.join(',') + ' (the test reloads the page itself; a plain reload asks "Leave site?")');
    const unload = errors.filter((x) => /Blocked attempt to show a 'beforeunload' confirmation/.test(x));
    if (unload.length) note('the browser blocked ' + unload.length + ' "Leave site?" prompt(s) while the test itself navigated');
    const mine = errors.filter((x) => !/youtube\.com|Geolocation access/.test(x) && !unload.includes(x));
    check('no page error, no console error and no browser dialog in any step', mine.length === 0, mine.slice(0, 5));
  } catch (err) {
    console.log('FATAL [' + phase + '] ' + (err && err.stack || err)); failed++;
    try { const p = ctx.pages()[0]; if (p) await p.screenshot({ path: path.join(WORK, 'badges-fatal.png') }); } catch (e) { /* none */ }
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED ' + failed + ', passed ' + passed : 'ALL ' + passed + ' PASSED') + ' (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
