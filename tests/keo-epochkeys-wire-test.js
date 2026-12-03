// The group key store IN THE SHELL PAGE (shell/keo-epochkeys.js: IndexedDB `keo-epochkeys`, the session's lifetime, the removal hook), running in the
// real page of a built package over a real session key. The pure logic has its own no-browser test (keo-epochkeys-test.js, an in-memory disk,
// 112 checks); this one is about what only a browser shows: that the file is in the package and loaded by start.html, that the store is closed while
// nobody is signed in, that the records are sealed on the real disk, that they survive a reload, a sign-out and a sign-in, that one identity does not see
// another's, that the one-way step run in the page gives the known answer made by the hand-written implementation, that nothing about it is reachable
// from the world, and that removing the identity (through the world's own question and a click) deletes its keys and no one else's.
// Usage: [KEO_HEADLESS=1] node keo-epochkeys-wire-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1)
// NOT shown: a real authenticator, another browser, the desktop app, anything a person can see (nothing is drawn), a browser restart, a crash in the
// middle of a write.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const errors = [];

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  let frame = null;
  for (let i = 0; i < 200; i++) {
    frame = worldFrame(page);
    if (frame) { try { if (await frame.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) break; } catch (e) { /* the frame is still loading */ } }
    frame = null; await sleep(300);
  }
  if (!frame) throw new Error('the world did not start as ' + kind);
  await sleep(2500);
  return frame;
}
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const V = JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'vectors', 'epoch.json'), 'utf8'));
  const ID = idOfPackage(EXT);

  // ---- the package -----------------------------------------------------------------------------------------------------------------
  const inPkg = path.join(EXT, 'keo-epochkeys.js');
  check('the package holds keo-epochkeys.js', fs.existsSync(inPkg));
  check('...and it is byte for byte the repository\'s shell/keo-epochkeys.js', fs.existsSync(inPkg) && fs.readFileSync(inPkg).equals(fs.readFileSync(path.join(REPO, 'shell', 'keo-epochkeys.js'))));
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads it, after the identity code and the group key library it uses and before shell.js', at('keo-epochkeys.js') > at('keo-identity.js') && at('keo-identity.js') > 0 && at('keo-epochkeys.js') > at('keo-epoch.js') && at('keo-epoch.js') > 0 && at('keo-epochkeys.js') < at('shell.js') && at('shell.js') > 0);
  const shellJs = fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8');
  check('the shell\'s removal chain purges the group keys', shellJs.indexOf('window.keoEpochKeys.purge(did)') > 0);
  check('no bridge op in the shell names the group keys (a key never goes to the world)', !/keoEpochKeys/.test(shellJs.replace(/window\.keoEpochKeys\.purge\(did\)/g, '')));

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-ekw'), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    // the disk as the test reads it: its own handle on the database, never the store's
    const installHelpers = () => {
      const open = () => new Promise((res, rej) => { const q = indexedDB.open('keo-epochkeys'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      // A database that is not there yet is NOT opened (opening would create it empty, at the version the store expects to upgrade from, and the store would then find no object store).
      const exists = async () => (await indexedDB.databases()).some((d) => d.name === 'keo-epochkeys');
      const all = async () => { if (!(await exists())) return { keys: [], vals: [] }; const db = await open(); try { return await new Promise((res, rej) => { const t = db.transaction('records'), st = t.objectStore('records'), ks = st.getAllKeys(), vs = st.getAll(); t.oncomplete = () => res({ keys: ks.result, vals: vs.result }); t.onerror = () => rej(t.error); }); } finally { db.close(); } };
      window.__t = {
        rows: async () => { const { keys, vals } = await all(); return keys.map((k, i) => ({ k, did: k.split('\n')[0], space: k.split('\n')[1], sealed: vals[i].ct instanceof Uint8Array && vals[i].iv instanceof Uint8Array, ctLen: vals[i].ct.length })); },
        // does any record, as bytes or as text, hold one of the keys (given as arrays of numbers)? Each needle is looked for as raw bytes, base64, base64url and hex.
        scan: async (needles) => {
          const { keys, vals } = await all(), found = [];
          const hay = keys.map((k, i) => { const ct = vals[i].ct, iv = vals[i].iv; const b = new Uint8Array(iv.length + ct.length); b.set(iv); b.set(ct, iv.length); return b; });
          needles.forEach((n, ni) => {
            const raw = Uint8Array.from(n), bin = String.fromCharCode.apply(null, raw), b64 = btoa(bin), forms = [bin, b64, b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), Array.from(raw, (x) => x.toString(16).padStart(2, '0')).join('')];
            hay.forEach((h) => { let s = ''; for (let j = 0; j < h.length; j += 8192) s += String.fromCharCode.apply(null, h.subarray(j, j + 8192)); if (forms.some((f) => s.indexOf(f) >= 0)) found.push(ni); });
          });
          return found;
        },
        raw: async (key) => { const db = await open(); try { return await new Promise((res, rej) => { const t = db.transaction('records'), r = t.objectStore('records').get(key); t.oncomplete = () => res(r.result); t.onerror = () => rej(t.error); }); } finally { db.close(); } },
        putRaw: async (key, rec) => { const db = await open(); try { await new Promise((res, rej) => { const t = db.transaction('records', 'readwrite'); t.objectStore('records').put(rec, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); } finally { db.close(); } },
      };
    };
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Geolocation access|youtube\.com/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });

    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    await page.evaluate(`(${installHelpers.toString()})()`);

    // ---- signed out ------------------------------------------------------------------------------------------------------------------
    check('the page has the store and the library it steps keys with', await page.evaluate(() => typeof window.keoEpochKeys === 'object' && ['put', 'get', 'head', 'epochs', 'spaces', 'reach', 'forget', 'purge'].every((m) => typeof window.keoEpochKeys[m] === 'function') && typeof window.keoEpoch.ratchetKey === 'function'));
    const closed = await page.evaluate(async () => { const e = []; for (const f of [() => window.keoEpochKeys.put('cx', 1, new Uint8Array(32)), () => window.keoEpochKeys.get('cx', 1), () => window.keoEpochKeys.spaces(), () => window.keoEpochKeys.reach('cx', 2, { 2: 'add' })]) e.push(await f().then(() => 'answered', (x) => x.message)); return e; });
    check('with nobody signed in every call is refused with "Sign in" and nothing is written', closed.every((m) => /Sign in/.test(m)) && (await page.evaluate(() => window.__t.rows())).length === 0, closed);

    // ---- a real identity ---------------------------------------------------------------------------------------------------------------
    const did = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }).then(() => window.keoIdentity.current()).then((s) => s.did));
    check('a signed-in identity was made', /^did:keo:/.test(did), did);
    const k1 = Array.from({ length: 32 }, (_, i) => (i * 11 + 3) & 255), k3 = Array.from({ length: 32 }, (_, i) => (i * 5 + 101) & 255);
    const put = await page.evaluate(async ([a, b]) => {
      const r = [await window.keoEpochKeys.put('cx-one', 1, new Uint8Array(a)), await window.keoEpochKeys.put('cx-one', 3, new Uint8Array(b)), await window.keoEpochKeys.put('cx-two', 1, new Uint8Array(a))];
      const g = await window.keoEpochKeys.get('cx-one', 3), h = await window.keoEpochKeys.head('cx-one');
      return { r, got: Array.from(g), head: h.epoch, headKey: Array.from(h.key), epochs: await window.keoEpochKeys.epochs('cx-one'), spaces: await window.keoEpochKeys.spaces(), none: await window.keoEpochKeys.get('cx-one', 2) };
    }, [k1, k3]);
    check('keys put through the page are read back exactly, the newest is the head, the groups are listed', JSON.stringify(put.r) === '[true,true,true]' && JSON.stringify(put.got) === JSON.stringify(k3) && put.head === 3 && JSON.stringify(put.headKey) === JSON.stringify(k3) && JSON.stringify(put.epochs) === '[1,3]' && JSON.stringify(put.spaces) === '["cx-one","cx-two"]' && put.none === null, put);

    // ---- on the real disk ----------------------------------------------------------------------------------------------------------------
    const rows = await page.evaluate(() => window.__t.rows());
    check('two groups, two sealed records, each named by the identity and the group and nothing else', rows.length === 2 && rows.every((r) => r.did === did && r.sealed) && JSON.stringify(rows.map((r) => r.space).sort()) === '["cx-one","cx-two"]', rows);
    const scanned = await page.evaluate((n) => window.__t.scan(n), [k1, k3]);
    check('no record holds either key, as raw bytes, base64, base64url or hex', scanned.length === 0, scanned);
    const control = await page.evaluate(async (k) => { const fake = btoa(String.fromCharCode.apply(null, k)); await window.__t.putRaw('did:keo:control\ncontrol', { iv: new Uint8Array(12), ct: new TextEncoder().encode('xx' + fake + 'yy') }); return window.__t.scan([k]); }, k1);
    check('control: the same scan finds a key placed in a record unsealed', control.length === 1, control);
    await page.evaluate(() => window.keoEpochKeys.purge('did:keo:control'));

    // ---- the one-way step, run in the page ---------------------------------------------------------------------------------------------------
    const step = await page.evaluate(async (v) => {
      const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''), unhex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));
      await window.keoEpochKeys.put(v.space, 1, unhex(v.from));
      const k = await window.keoEpochKeys.reach(v.space, v.epoch, (n) => (n === v.epoch ? 'add' : undefined));
      const refused = await window.keoEpochKeys.reach(v.space, v.epoch + 1, { [v.epoch + 1]: 'remove' }).then(() => 'taken', (e) => e.code + ' at ' + e.at);
      return { got: hex(k), epochs: await window.keoEpochKeys.epochs(v.space), refused };
    }, { space: V.ratchet.space, from: V.ratchet.from, to: V.ratchet.to, epoch: V.ratchet.epoch });
    check('the step from K(1) to K(2) done through the store in the page is the known answer (made by the hand-written implementation)', step.got === V.ratchet.to && JSON.stringify(step.epochs) === '[1,2]', step);
    check('a step over a removal is refused in the page and names the epoch', step.refused === 'not-reachable at ' + (V.ratchet.epoch + 1), step);

    // ---- a reload, a sign-out and a sign-in -----------------------------------------------------------------------------------------------------
    await page.reload(); await sleep(1500);
    await page.evaluate(`(${installHelpers.toString()})()`);
    const afterReload = await page.evaluate(async () => { try { return { session: !!(await window.keoIdentity.current()), spaces: await window.keoEpochKeys.spaces() }; } catch (e) { return { err: e.message }; } });
    if (afterReload.session) check('after a reload the same session still reads its keys', JSON.stringify(afterReload.spaces).indexOf('cx-one') > 0, afterReload);
    await page.evaluate(() => window.keoIdentity.signOut().catch(() => null));
    const outRows = (await page.evaluate(() => window.__t.rows())).length;
    check('signing out refuses the store and deletes nothing', (await page.evaluate(() => window.keoEpochKeys.get('cx-one', 1).then(() => 'answered', (e) => e.message))).indexOf('Sign in') >= 0 && outRows >= 2, outRows);
    await page.evaluate((d) => window.keoIdentity.signIn({ did: d }), did);
    const back = await page.evaluate(() => Promise.all([window.keoEpochKeys.get('cx-one', 1), window.keoEpochKeys.get('cx-one', 3), window.keoEpochKeys.epochs('cx-two')]).then(([a, b, c]) => ({ a: Array.from(a), b: Array.from(b), c })));
    check('signing in again opens the same keys (the key is the identity\'s, not the session\'s)', JSON.stringify(back.a) === JSON.stringify(k1) && JSON.stringify(back.b) === JSON.stringify(k3) && JSON.stringify(back.c) === '[1]', back);

    // ---- a record moved to another place, and another identity's records ---------------------------------------------------------------------
    const moved = await page.evaluate(async (d) => {
      const rec = await window.__t.raw(d + '\ncx-one');
      await window.__t.putRaw(d + '\ncx-moved', rec);                                           // the same sealed record under another group's name
      const a = await window.keoEpochKeys.get('cx-moved', 1).then(() => 'read', (e) => e.code);
      await window.__t.putRaw('did:keo:decoy-two\ncx-one', rec);                                // and one under another identity (never read here)
      return { a, spaces: await window.keoEpochKeys.spaces() };
    }, did);
    check('a record copied under another group\'s name is refused, and another identity\'s record is not listed', moved.a === 'unreadable' && JSON.stringify(moved.spaces) === JSON.stringify(['cx-moved', 'cx-one', 'cx-two', V.ratchet.space].sort()), moved);
    await page.evaluate(() => window.keoEpochKeys.forget('cx-moved'));
    check('forget(group) deletes that group\'s record only', JSON.stringify(await page.evaluate(() => window.keoEpochKeys.spaces())) === JSON.stringify(['cx-one', 'cx-two', V.ratchet.space].sort()));

    // the reload made a new world frame: find the one that is up now, whatever it started as
    frame = null;
    for (let i = 0; i < 100 && !frame; i++) {
      const f = worldFrame(page);
      if (f && await f.evaluate(() => !!(window.keo && window.keo.call && window.$world && window.$world.submorphs)).catch(() => false)) frame = f; else await sleep(300);
    }
    if (!frame) throw new Error('no world frame came up after the sign-in');
    await sleep(1500);

    // ---- the world cannot reach it ---------------------------------------------------------------------------------------------------------------
    const ops = await frame.evaluate(() => Promise.all(['epochkeys.get', 'epochkeys.put', 'epoch.get', 'epochs.get', 'groupkeys.get', 'keys.get'].map((op) => window.keo.call(op, { space: 'cx-one', epoch: 1 }, 5000).then((r) => 'answered', (e) => e.message))));
    check('the world is not answered for any op that could name a group key', ops.every((m) => m !== 'answered'), ops);
    check('and the page\'s keys are not on the world frame\'s side at all', await frame.evaluate(() => typeof window.keoEpochKeys === 'undefined' && typeof window.keoEpochKeysStore === 'undefined'));

    // ---- removing the identity, through the world's own question and a click -----------------------------------------------------------------------
    await page.bringToFront();
    const pend = keoCall(frame, 'identity.remove', { did }).catch((e) => ({ ok: null, e: e.message }));       // the page reloads under it
    await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 15000 });
    await page.click('#keo-confirm button[data-ans="yes"]');
    let after = null;
    for (let i = 0; i < 80 && !(after && after.ids === 0); i++) {
      await sleep(500);
      await page.evaluate(`(${installHelpers.toString()})()`).catch(() => null);
      after = await page.evaluate(async () => ({ ids: (await window.keoIdentity.list()).length, session: await window.keoIdentity.current(), rows: (await window.__t.rows()).map((r) => r.did) })).catch(() => null);
    }
    check('removing the identity ended its session and left no group key of it, and did not touch the other identity\'s record', !!after && after.ids === 0 && after.session === null && after.rows.length === 1 && after.rows[0] === 'did:keo:decoy-two', after);
    await Promise.race([pend, sleep(1000)]);

    const unload = errors.filter((e) => /Blocked attempt to show a 'beforeunload' confirmation/.test(e));
    const mine = errors.filter((e) => !unload.includes(e));
    check('no page errors or console errors during the run', mine.length === 0, mine.slice(0, 5));
  } catch (e) {
    console.log('FAIL test aborted: ' + (e && e.stack || e));
    console.log('errors seen: ' + JSON.stringify(errors.slice(-8)));
    failed++;
  } finally {
    await ctx.close();
  }
  console.log(failed ? 'FAILED: ' + failed + ' (passed ' + passed + ')' : 'ALL PASSED: ' + passed);
  process.exit(failed ? 1 : 0);
})();
