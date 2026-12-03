// The group key library in the SHELL page (shell/keo-epoch.js, loaded by start.html and shipped by extension/build.js). The library itself is
// tested without a browser (npm run test:epoch, 284 checks); this shows what only a real extension page can: that the file is in the package, that
// the page's own script policy lets it load, that it finds the X-Wing library and the mail key code loaded before it, and that its known answers
// (tests/vectors/epoch.json, made by a second hand-written implementation, not by the library) come out the same INSIDE the page. It does not
// exercise any use of the library by the shell: nothing in the shell calls it yet.
// Usage: [KEO_HEADLESS=1] node keo-epoch-wire-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1)
// NOT shown: a real authenticator (none is asked), another browser, the desktop app, anything a person can see (nothing is drawn).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const V = JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'vectors', 'epoch.json'), 'utf8'));
  const ID = idOfPackage(EXT);

  // the package holds the file, and it is the file of the repository (the build copies it unchanged)
  const inPkg = path.join(EXT, 'keo-epoch.js');
  check('the package holds keo-epoch.js', fs.existsSync(inPkg));
  check('...and it is byte for byte the repository\'s shell/keo-epoch.js', fs.existsSync(inPkg) && fs.readFileSync(inPkg).equals(fs.readFileSync(path.join(REPO, 'shell', 'keo-epoch.js'))));
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8');
  const at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads it after the X-Wing library, the mail key code and the identity log code it needs',
    at('keo-epoch.js') > at('keo-mlkem.js') && at('keo-mlkem.js') > 0 && at('keo-epoch.js') > at('keo-mailkey.js') && at('keo-mailkey.js') > 0 && at('keo-epoch.js') > at('keo-did.js') && at('keo-did.js') > 0);

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-epw'), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    await page.goto(`chrome-extension://${ID}/start.html#guest`);
    await sleep(3000);

    const loaded = await call(page, () => ({ type: typeof window.keoEpoch, suite: window.keoEpoch && window.keoEpoch.SEAL_SUITE, body: window.keoEpoch && window.keoEpoch.BODY_SUITE,
      max: window.keoEpoch && window.keoEpoch.MAX_SEALS, fns: window.keoEpoch ? ['makeEpoch', 'openEpoch', 'copyFor', 'sealBody', 'openBody', 'ratchetKey', 'epochError', 'copiesError', 'membersHash'].filter((f) => typeof window.keoEpoch[f] !== 'function') : ['all'],
      test: window.keoEpoch && typeof window.keoEpoch._tree }));
    check('the file loads in the shell page under its own script policy and exports the library', loaded.ok && loaded.r.type === 'object' && loaded.r.suite === 'keo-epoch-xwing-1' && loaded.r.body === 'keo-space-body-1' && loaded.r.max === 300 && loaded.r.fns.length === 0, loaded);
    check('the page raised no error loading it (a script the policy refused would show here)', errors.length === 0, errors);

    // the known answers, run in the real page. The hand-written implementation made them; this is the library in the page.
    const kat = await call(page, async (V) => {
      const ep = window.keoEpoch, mk = window.keoMailKey, kd = window.keoDid;
      const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (h) => parseInt(h, 16)), hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      const rows = [];
      const row = (name, ok, d) => rows.push({ name, ok: !!ok, d });
      const safe = async (f) => { try { return await f(); } catch (e) { return false; } };
      const code = async (f) => { try { await f(); return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };
      const P = {};
      for (const n of Object.keys(V.people)) {
        const secret = await crypto.subtle.importKey('raw', unhex(V.people[n].accountSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const entry = await mk.entryFor(secret, 1), did = V.people[n].did;
        P[n] = { did, ctx: { accountSecretKey: secret, did, state: { encryptionHistory: [entry] } } };
      }
      row('ratchet gives the known K(2)', hex(await ep.ratchetKey(unhex(V.ratchet.from), V.ratchet.space, V.ratchet.epoch)) === V.ratchet.to);
      const [E1, E2, E3] = V.epochs;
      for (const e of V.epochs) {
        row('epoch "' + e.name + '": body well formed and copies the ones it commits to', ep.epochError(e.body) === null && (await ep.copiesError(e.body, e.copies)) === null, ep.epochError(e.body));
        row('epoch "' + e.name + '": hash of the people is the known one', (await ep.membersHash(e.sealedTo)) === e.body.members.hash);
        for (const to of e.sealedTo) {
          const who = Object.keys(P).find((n) => P[n].did === to), dl = e.downloads[to];
          row('epoch "' + e.name + '": what is served ' + who + ' is the known copy, place and path', kd.canonicalJson(await safe(() => ep.copyFor(e.body, e.copies, to))) === kd.canonicalJson(dl));
          row('epoch "' + e.name + '": ' + who + ' opens the copy to the known key', await safe(async () => { const r = await ep.openEpoch(e.body, P[who].ctx, { sealedTo: e.sealedTo, download: dl }); return hex(r.key) === e.key && r.how === 'sealed'; }));
        }
      }
      row('epoch 2: A follows the add with K(1) and gets the known K(2)', await safe(async () => { const r = await ep.openEpoch(E2.body, P.A.ctx, { sealedTo: E2.sealedTo, previousKey: unhex(E2.previousKey) }); return r.how === 'ratcheted' && hex(r.key) === E2.key; }));
      row('epoch 3: the chain opens to the known K(2)', await safe(async () => hex(await ep.openChain(E3.body, unhex(E3.key))) === E3.previousKey));
      row('epoch 3: B, who was taken out, is refused with "not-for-me"', (await code(() => ep.openEpoch(E3.body, P.B.ctx, { sealedTo: E3.sealedTo, previousKey: unhex(E3.previousKey) }))) === 'not-for-me');
      const S = V.sealedBody, key = unhex(S.key), ctxB = { space: S.space, author: S.author, epoch: S.epoch };
      row('sealed body: opens to the known text', await safe(async () => hex(await ep.openBody(S.body, key, ctxB)) === S.plaintext));
      const bad = JSON.parse(JSON.stringify(S.body)); bad.ct = (bad.ct[0] === 'A' ? 'B' : 'A') + bad.ct.slice(1);
      row('sealed body: one changed character is "damaged"', (await code(() => ep.openBody(bad, key, ctxB))) === 'damaged');
      row('sealed body: another author\'s name is "damaged"', (await code(() => ep.openBody(S.body, key, Object.assign({}, ctxB, { author: P.B.did })))) === 'damaged');
      // a fresh key made in the page by the page's random source: two differ, 32 bytes, and a body sealed in the page opens in the page
      const k1 = ep.newKey(), k2 = ep.newKey();
      row('newKey: 32 bytes, and two calls differ', k1.length === 32 && hex(k1) !== hex(k2));
      row('a body sealed in the page opens in the page, and not under another key', await safe(async () => {
        const c = { space: 'wire-test', author: P.A.did, epoch: 1 }, sealed = await ep.sealBody(k1, c, new TextEncoder().encode('hello'));
        return new TextDecoder().decode(await ep.openBody(sealed, k1, c)) === 'hello' && (await code(() => ep.openBody(sealed, k2, c))) === 'damaged';
      }));
      return rows;
    }, V);
    if (!kat.ok) check('the known answers ran in the page', false, kat);
    else for (const r of kat.r) check('in the page: ' + r.name, r.ok, r.d);
    check('...and no error was raised in the page while they ran', errors.length === 0, errors);
  } finally {
    await ctx.close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (failed ? '' : '  (' + (headless ? 'HEADLESS' : 'headed') + ')'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
