// RESTORING an identity WITH post-quantum keys from its backup file, against a REAL authenticator. A person must approve the OS prompts and keep their hands off
// the mouse and keyboard for the whole run (a few minutes). One browser, one origin: a restore onto another address is refused by design, and the passkey a restore
// needs is the one this origin already holds. No virtual authenticator is attached, so whatever the OS offers answers.
// Usage: [KEO_COUNT=1] [KEO_VIRTUAL=1] node tests/keo-pqrestore-real.js <repo root> <package folder, built as it ships: the switch OFF> <work dir>
// The browser loads a COPY of the package in the work dir with ONE line turned over in its keo-identity.js (checked to be there exactly once): the post-quantum
// switch, off at load with a setter the script calls, so that an identity WITH keys can be made. Restoring itself needs no switch (it uses only keys the identity
// already has); the switch is turned OFF again before the restores to show that. The shipped package is not touched.
// Prompts, in order (each is announced BEFORE it starts; the counts are the virtual authenticator's sign counter in tests/keo-pqlink-wire-test.js):
//   1 + 2 + 3  create the identity (with post-quantum keys): make the passkey, sign the inception, then sign the session certificate (the third prompt)
//   (none)  write the backup file (the file is version 2, with the attestation of the log's end); sign out; remove the identity from this webputer (the passkey
//           stays in the authenticator); five damaged files and an old-format file are refused in words with NO prompt
//   4 + 5   restore: unlock the account secret, then sign the event that adds a NEW device key (the old device key cannot be kept in a file, so the restore adds one)
//   6 + 7   sign in with the restored identity (two prompts: unlock, then sign the certificate that carries the post-quantum half)
//   (none)  write a second backup from the restored identity, sign out, remove it
//   8 + 9   restore again, from that second file (a log of two events)
//   10 + 11 sign in again
// 11 prompts in all if nothing fails. KEO_COUNT=1 adds a page-side pass-through counting the CALLS to navigator.credentials.get and .create (off by default: a wrapper
// changes the thing under test); without it the prompt count is the person's account, not measured here.
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator with PRF in a headless browser: a DRY RUN of THIS SCRIPT only. It proves nothing about a real
// authenticator and its output must never be reported as the real run.
// What this checks that the virtual authenticator cannot: that a real passkey's PRF output opens the account secret that the file's wrapped copy holds, that the
// passkey signs the event that lists the new device with its post-quantum commitment, and that restoring and signing in ask what the design says. After each
// restore, with no more prompts: the kept log verifies as the identity's present state (Node's reader), it lists one more device, with a commitment, the new
// device key is not an earlier one, the attestation covers the log's new end, the device signs with a key whose commitment the log lists, and a card from it is
// accepted by Node's reader with its post-quantum signature.
// NOT shown: a restore onto another origin (refused, not built), a file chosen through a chooser (the text is handed over), a backup older than the identity's log
// (nothing here can know), a file written to a real folder, another operating system, a phone or security key as the authenticator.
// The passkey stays in the authenticator (a web page cannot delete one): remove "Real pq restore" for the extension id in the OS passkey settings if it is not wanted.
// The work dir holds the browser profile and the package copy; delete it afterwards. A step gives up after 150 s.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const bkN = require(path.join(REPO, 'shell', 'keo-backup.js'));
const helloN = require(path.join(REPO, 'shell', 'keo-hello.js'));
const H2 = require('./pq-byhand.js');
const ID = idOfPackage(EXT), ORIGIN = 'chrome-extension://' + ID;
const virtual = process.env.KEO_VIRTUAL === '1';
const count = process.env.KEO_COUNT === '1';
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const clone = (x) => JSON.parse(JSON.stringify(x));
const bytesOf = (b64) => Buffer.from(kdN.unb64u(b64));

const FLIP = ['var PQ_PRODUCE_ENABLED = true;', 'var PQ_PRODUCE_ENABLED = false; window.__pqSwitch = function (on) { PQ_PRODUCE_ENABLED = !!on; };'];
function makeCopy(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
  const f = path.join(dst, 'keo-identity.js'); let s = fs.readFileSync(f, 'utf8');
  if (s.split(FLIP[0]).length !== 2) throw new Error('the line "' + FLIP[0] + '" is not in ' + f + ' exactly once');
  fs.writeFileSync(f, s.replace(FLIP[0], () => FLIP[1]));
}

const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);
const installCounter = (page) => !count ? Promise.resolve() : page.evaluate(() => {
  if (window.__credCalls) return;
  window.__credCalls = { get: 0, create: 0 };
  ['get', 'create'].forEach((k) => { const orig = navigator.credentials[k].bind(navigator.credentials); navigator.credentials[k] = function () { window.__credCalls[k]++; return orig.apply(null, arguments); }; });
});
const calls = (page) => !count ? Promise.resolve(null) : page.evaluate(() => window.__credCalls.get + window.__credCalls.create);
async function watch(page, label, promise, limitMs) {
  let last = '', stop = false, timer;
  const poll = (async () => {
    while (!stop) {
      try { const s = await page.evaluate(() => 'focus=' + document.hasFocus() + ' visibility=' + document.visibilityState); if (s !== last) { last = s; say('(' + label + ') page: ' + s); } } catch (e) { /* page busy */ }
      await sleep(2000);
    }
  })();
  const limit = new Promise((res) => { timer = setTimeout(() => res({ timedOut: true }), limitMs); });
  try { return await Promise.race([promise, limit]); } finally { stop = true; clearTimeout(timer); await poll; }
}
async function step(page, label, announce, fn, arg) {
  await page.bringToFront();
  say('>>> ' + announce);
  const c0 = await calls(page), t0 = Date.now();
  const r = await watch(page, label, inPage(page, fn, arg), LIMIT_MS);
  const c1 = await calls(page);
  say(label + ' finished after ' + Math.round((Date.now() - t0) / 1000) + ' s' + (count ? ' (credential calls counted: ' + (c1 - c0) + ')' : ' (prompts NOT counted: the person\'s account is the evidence)'));
  if (r && r.timedOut) return { ok: false, e: 'gave up after ' + (LIMIT_MS / 1000) + ' s', timedOut: true, calls: count ? c1 - c0 : null };
  r.calls = count ? c1 - c0 : null;
  return r;
}
const recOf = (page, did) => inPage(page, async (d) => {
  const q = indexedDB.open('keo-identities');
  const rec = await new Promise((res, rej) => { q.onsuccess = () => { const r = q.result.transaction('identities').objectStore('identities').get(d); r.onsuccess = () => { q.result.close(); res(r.result); }; r.onerror = () => rej(r.error); }; q.onerror = () => rej(q.error); });
  return rec ? { inception: rec.inception, sigs: rec.sigs, events: rec.events || [], pqHead: rec.pqHead, credentialId: rec.credentialId } : null;
}, did);
function listedPq(log) {
  const m = {};
  (log.inception.state.devices || []).forEach((d) => { m[d.id] = d.pq; });
  (log.events || []).forEach((e) => { if (e.event.add && e.event.add.device) m[e.event.add.device.id] = e.event.add.device.pq; });
  return m;
}
const flipBit = (head) => { const h = clone(head), s = kdN.unb64u(h.sig); s[10] ^= 1; h.sig = kdN.b64u(s); return h; };

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const HOOK = path.join(WORK, 'pkg-hook');
  makeCopy(EXT, HOOK);
  const same = (f) => fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('(setup) the package holds keo-identity.js and keo-backup.js as the repository\'s (so the working tree is what runs); the copy differs in the switch line only', same('keo-identity.js') && same('keo-backup.js'));
  say('origin: ' + ORIGIN + '   [package copy with the setter: ' + HOOK + ']' + (virtual ? '   [KEO_VIRTUAL=1: a DRY RUN with a virtual authenticator, NOT the real run]' : ''));
  if (!virtual) say('Have the OS passkey prompt ready. About eleven approvals are coming; each is announced first. Do not touch the browser window.');
  if (Object.values(results).some((r) => !r.ok)) { say('Stopping: the setup is wrong.'); process.exit(1); }
  const profile = path.join(WORK, 'profile-restore');
  fs.rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless: virtual, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${HOOK}`, `--load-extension=${HOOK}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, virtual ? { channel: 'chromium' } : {}));
  const errors = [];
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|beforeunload/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    if (virtual) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable', { enableUI: false });
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    }
    await page.goto(`chrome-extension://${ID}/start.html#guest`);
    await sleep(3500);
    await page.bringToFront();
    await installCounter(page);
    const ready = await page.evaluate(() => !!(window.keoIdentity && window.keoIdentity.importBackup && window.keoIdentity.exportBackup && window.keoCards && window.__pqSwitch));
    check('the shell page has the identity and cards modules and the test setter', ready);
    const env = await page.evaluate(async () => ({ ua: navigator.userAgent, uvpaa: await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(), caps: PublicKeyCredential.getClientCapabilities ? await PublicKeyCredential.getClientCapabilities() : null }));
    say('browser: ' + env.ua); say('platform authenticator available: ' + env.uvpaa);
    say('client capabilities (relevant): ' + JSON.stringify(env.caps && { prf: env.caps['extension:prf'], hybrid: env.caps.hybridTransport, uvpaa: env.caps.userVerifyingPlatformAuthenticator }));
    results.environment = { ok: true, detail: env };

    // ---- prompts 1 + 2 + 3: the identity, with keys
    await page.evaluate(() => window.__pqSwitch(true));
    const made = await step(page, 'create', 'PROMPTS 1, 2 and 3 coming: making the passkey, signing the new identity, then signing the session, which carries post-quantum keys. Approve all three.', () => window.keoIdentity.create({ label: 'Real pq restore' }));
    check('create: an identity is made on the real authenticator', made.ok && made.r && /^did:keo:/.test(made.r.did), made);
    if (!made.ok) throw new Error('create failed; nothing can be restored. If this is NotAllowedError, check the environment (browser and OS passkey provider) before suspecting the code.');
    const DID = made.r.did;
    say('DID: ' + DID);
    if (count) check('create: THREE credential requests were made', made.calls === 3, made.calls);
    await page.evaluate(() => window.__pqSwitch(false));   // restoring needs no switch: the identity already has its keys
    const rec0 = (await recOf(page, DID)).r;
    check('the new identity has post-quantum keys, one device, and an attestation of seq 0', rec0 && !!rec0.inception.state.pq && rec0.inception.state.devices.length === 1 && rec0.pqHead && rec0.pqHead.seq === 0 && rec0.events.length === 0);
    const dev0 = rec0.inception.state.devices[0].id;

    // ---- the first backup file (no prompt), the identity taken away, damaged files refused with no prompt
    const c0 = await calls(page);
    const ex = await inPage(page, (d) => window.keoIdentity.exportBackup({ did: d }), DID);
    check('backup: the file is written with no passkey asked', ex.ok && /^keo-identity-/.test(ex.r.name) && ex.r.events === 0 && ((await calls(page)) === c0 || !count), ex.ok ? { name: ex.r.name, events: ex.r.events } : ex);
    const text1 = ex.ok ? ex.r.text : '{}', fileObj = JSON.parse(text1);
    check('backup: version 2, exactly the fourteen members in the format\'s order, the attestation is the record\'s, no secret in it', fileObj.v === 2 && JSON.stringify(Object.keys(fileObj)) === JSON.stringify(bkN.MEMBERS_PQ) && JSON.stringify(fileObj.pqHead) === JSON.stringify(rec0.pqHead) && !/"d"|seed|secretKey|deviceKey|discoveryKey/i.test(text1));
    const parsed = await bkN.parse(text1).then((r) => r, (e) => ({ err: e.message }));
    check('backup: Node\'s reader accepts the file with its post-quantum state', !parsed.err && !!parsed.state.pq, parsed.err);
    await inPage(page, () => window.keoIdentity.signOut());
    const rm = await inPage(page, (d) => window.keoIdentity.remove({ did: d }), DID);
    check('(setup) the record is removed from this webputer (the passkey stays in the authenticator)', rm.ok && (await inPage(page, async () => (await window.keoIdentity.list()).length)).r === 0, rm);
    {
      const c1 = await calls(page);
      const refuse = async (name, text, re) => {
        const r = await inPage(page, (t) => window.keoIdentity.importBackup({ text: t }), text);
        const n = (await inPage(page, async () => (await window.keoIdentity.list()).length)).r;
        check('restore: ' + name + ' is refused in words, nothing is kept' + (count ? ', and no credential request was made' : ''), !r.ok && re.test(r.e) && n === 0 && (!count || (await calls(page)) === c1), [r, n]);
      };
      { const o = clone(fileObj); delete o.pqHead; await refuse('a file with no attestation', JSON.stringify(o), /incomplete/); }
      { const o = clone(fileObj); delete o.pqHead; o.v = 1; await refuse('a version 1 file of an identity with post-quantum keys', JSON.stringify(o), /does not carry the attestation/); }
      { const o = clone(fileObj); o.pqHead = flipBit(o.pqHead); await refuse('a file whose attestation signature was changed by one bit', JSON.stringify(o), /does not verify/); }
      { const o = clone(fileObj); o.pqHead = 5; await refuse('a file whose attestation is a number', JSON.stringify(o), /./); }
      { const o = clone(fileObj); o.label = 'x'.repeat(400); await refuse('a file with a label far over its limit', JSON.stringify(o), /./); }
      await refuse('text that is not a backup at all', 'not a backup', /./);
    }

    // ---- prompts 4 + 5: the restore
    const restoreStep = async (text, nums, nth, expectEvents, expectDevices) => {
      const rs = await step(page, 'restore ' + nth, 'PROMPTS ' + nums + ' coming: restoring the identity from its backup file: unlocking the account secret, then signing the event that adds a NEW device key. Approve both.', (t) => window.keoIdentity.importBackup({ text: t }), text);
      check('restore ' + nth + ': succeeded; it says it restored and names the new device', rs.ok && rs.r && rs.r.restored === true && rs.r.did === DID && typeof rs.r.deviceId === 'string' && rs.r.events === expectEvents, rs);
      if (!rs.ok) throw new Error('restore ' + nth + ' failed');
      if (count) check('restore ' + nth + ': TWO credential requests were made', rs.calls === 2, rs.calls);
      const rec = (await recOf(page, DID)).r;
      const cur = rec && await kdN.verifyCurrent(rec, DID);
      const listed = rec ? listedPq(rec) : {};
      check('restore ' + nth + ': the kept log verifies as the identity\'s PRESENT state (Node\'s reader, attestation included), ends with an add-device event, lists ' + expectDevices + ' devices each with a commitment, and the attestation covers the new end', !!cur && cur.ok && rec.events.length === expectEvents && rec.events[expectEvents - 1].event.type === 'add-device' && Object.keys(listed).length === expectDevices && Object.values(listed).every((c) => typeof c === 'string' && c.length > 20) && rec.pqHead && rec.pqHead.seq === expectEvents, [cur && cur.error, rec && rec.events.map((e) => e.event.type), Object.keys(listed).length, rec && rec.pqHead && rec.pqHead.seq]);
      check('restore ' + nth + ': the new device is a NEW key (not the inception\'s)', rs.r.deviceId !== dev0 && Object.keys(listed).includes(rs.r.deviceId), [dev0, rs.r.deviceId]);
      return { rs, rec, listed };
    };
    const afterChecks = async (nth, listed) => {
      const bytes = new Uint8Array([7, 7]);
      const sig = await inPage(page, async (a) => window.keoIdentity.devicePq(new Uint8Array(a.b), a.d, 'statement'), { b: Array.from(bytes), d: DID });
      check('restore ' + nth + ': the device signs with a key whose commitment the log lists, and the hand-written reader accepts the signature', sig.ok && sig.r && H2.verify('statement', Buffer.from(bytes), bytesOf(sig.r.sig), bytesOf(sig.r.key)) && Object.values(listed).includes(H2.commitment(bytesOf(sig.r.key))), sig);
      const card = await inPage(page, async () => window.keoCards.exportText());
      const cm = card.ok ? helloN.cardFromText(card.r) : null;
      const cv = cm ? await helloN.verifyCard(cm, { audience: ORIGIN, pin: async () => ({ status: 'new' }) }) : null;
      check('restore ' + nth + ': a card from the restored device is accepted by Node\'s reader with its post-quantum signature', card.ok && cv && cv.ok === true && !!cm.pq, [card.e, cv && cv.error, cm && Object.keys(cm)]);
    };
    const first = await restoreStep(text1, '4 and 5', '1', 1, 2);

    // ---- prompts 6 + 7: sign in
    await inPage(page, () => window.keoIdentity.signOut());
    const si1 = await step(page, 'sign-in 1', 'PROMPTS 6 and 7 coming: signing in with the restored identity: unlock the account secret, then sign the certificate that carries the post-quantum half. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in after the first restore: works, the secret is not extractable and the post-quantum key is usable', si1.ok && si1.r.secretNonExtractable === true && si1.r.pq && si1.r.pq.ok === true, si1);
    if (count) check('sign-in after the first restore: TWO credential requests were made', si1.calls === 2, si1.calls);
    await afterChecks('1', first.listed);

    // an identity that is already here is refused before any prompt
    {
      const c1 = await calls(page);
      const again = await inPage(page, (t) => window.keoIdentity.importBackup({ text: t }), text1);
      check('restore: an identity that is already on this webputer is refused in words' + (count ? ', with no credential request' : ''), !again.ok && /already on this device/.test(again.e) && (!count || (await calls(page)) === c1), again);
    }

    // ---- a second round: back up the RESTORED identity, remove it, restore it again
    const ex2 = await inPage(page, (d) => window.keoIdentity.exportBackup({ did: d }), DID);
    check('backup of the restored identity: written with no passkey asked; its log has one event and it is version 2 with the new attestation', ex2.ok && ex2.r.events === 1 && JSON.parse(ex2.r.text).v === 2 && JSON.stringify(JSON.parse(ex2.r.text).pqHead) === JSON.stringify(first.rec.pqHead), ex2.ok ? ex2.r.events : ex2);
    await inPage(page, () => window.keoIdentity.signOut());
    await inPage(page, (d) => window.keoIdentity.remove({ did: d }), DID);
    const second = await restoreStep(ex2.ok ? ex2.r.text : '{}', '8 and 9', '2', 2, 3);
    check('restore 2: the second restore added yet another device key (three different ones are listed)', second.rec && new Set(Object.keys(second.listed)).size === 3 && !!first.rs.r.deviceId && first.rs.r.deviceId !== second.rs.r.deviceId, [first.rs.r.deviceId, second.rs.r.deviceId]);
    await inPage(page, () => window.keoIdentity.signOut());
    const si2 = await step(page, 'sign-in 2', 'PROMPTS 10 and 11 coming: signing in again after the second restore. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in after the second restore: works and the post-quantum key is usable', si2.ok && si2.r.pq && si2.r.pq.ok === true, si2);
    if (count) check('sign-in after the second restore: TWO credential requests were made', si2.calls === 2, si2.calls);
    await afterChecks('2', second.listed);
    check('no page errors', errors.length === 0, errors);
  } catch (e) {
    check('the script ran to its end', false, String(e && e.message || e));
  } finally { await ctx.close(); }
  fs.writeFileSync(path.join(WORK, 'keo-pqrestore-real.json'), JSON.stringify(results, null, 2));
  const failed = Object.keys(results).filter((k) => !results[k].ok);
  say((virtual ? '[DRY RUN, virtual authenticator] ' : '') + (failed.length ? 'FAILED: ' + failed.length + ' (' + failed.join('; ') + ')' : 'ALL PASSED (' + Object.keys(results).length + ')'));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
