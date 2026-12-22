// The THIRD PASSKEY PROMPT OF CREATING AN IDENTITY TURNED DOWN, on a REAL authenticator, through the REAL create window (kernel RegisterDialog and BackupStep; shell/keo-identity.js
// doCreate). A person must answer the OS prompts and keep their hands off the mouse and keyboard, except to TURN DOWN the third prompt of the create. One browser, one origin, the
// package AS IT SHIPS (the post-quantum switch is ON), built from a kernel that holds the amber session box (BackupStep.js names `bkSession`). No virtual authenticator is attached,
// so whatever the OS offers answers.
// Usage: [KEO_VIRTUAL=1] node tests/keo-pqdecline-real.js <repo root> <package folder, built as it ships> <work dir>
// Prompts, in order (each is announced in this console WHEN the page starts the request, not before; read the line, then act on the OS dialog):
//   1  make the passkey                                       APPROVE
//   2  sign the new identity                                  APPROVE
//   3  sign the session (carries the post-quantum half)       TURN IT DOWN (cancel, or close the OS dialog)
//   4  sign in again: unlock the account secret               APPROVE
//   5  sign in again: sign the certificate                    APPROVE
// The window is driven by real clicks (tests/create-window-rig.js): the folder step is skipped ("Skip without a backup"), a name is typed, Create is pressed. The page-side wrapper
// only counts credential calls and tells this script that one began; it never refuses anything when the authenticator is real.
// What it checks: the identity is made and kept all the same; the last window shows the amber session box with its exact words; the shell's answer said certSigned false and
// signInAgain true; the session on this device is the inception certificate (no passkey signature over a session, no post-quantum half); what the box CLAIMS, measured: Node's
// reader REFUSES a card made now (the box says other webputers and signed cards will not accept this session); Continue opens the page; after signing out and in again (prompts
// 4 and 5) the certificate is the passkey-signed one and a card made now is accepted.
// KEO_VIRTUAL=1 runs the same script headless with a virtual authenticator, which cannot be turned down by a person, so the WRAPPER turns the third request down: a DRY RUN of
// THIS SCRIPT only. It proves nothing about a real authenticator and its output must never be reported as the real run.
// NOT shown: a second device (the refusal by a peer is shown by Node's reader, not by a peer), a host, another operating system, a phone or security key as the authenticator.
// The passkey stays in the authenticator (a web page cannot delete one): remove "Real pq decline" for the extension id in the OS passkey settings if it is not wanted. The work
// dir holds the browser profile; delete it afterwards. A step gives up after 180 s.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { rig: makeRig, SESSION_TEXT } = require('./create-window-rig.js');
const { idOfPackage } = require('./two-origins.js');
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const pqN = require(path.join(REPO, 'shell', 'keo-pq.js'));
const helloN = require(path.join(REPO, 'shell', 'keo-hello.js'));
const ID = idOfPackage(EXT), ORIGIN = 'chrome-extension://' + ID;
const virtual = process.env.KEO_VIRTUAL === '1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }

const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);
const recOf = (page, did) => inPage(page, async (d) => {
  const q = indexedDB.open('keo-identities');
  const rec = await new Promise((res, rej) => { q.onsuccess = () => { const r = q.result.transaction('identities').objectStore('identities').get(d); r.onsuccess = () => { q.result.close(); res(r.result); }; r.onerror = () => rej(r.error); }; q.onerror = () => rej(q.error); });
  return rec ? { inception: rec.inception, sigs: rec.sigs, events: rec.events || [], pqHead: rec.pqHead, credentialId: rec.credentialId } : null;
}, did);
// a card made now by the session that is signed in, read by Node's reader as a peer would read it
async function cardVerdict(page) {
  const card = await inPage(page, async () => window.keoCards.exportText());
  if (!card.ok) return { made: false, e: card.e };
  const cm = helloN.cardFromText(card.r);
  const cv = await helloN.verifyCard(cm, { audience: ORIGIN, pin: async () => ({ status: 'new' }) });
  return { made: true, ok: cv.ok === true, error: cv.error || null, hasPq: !!cm.pq };
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const same = (f) => fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('(setup) the package holds keo-identity.js, keo-cards.js and keo-hello.js as the repository\'s', same('keo-identity.js') && same('keo-cards.js') && same('keo-hello.js'));
  check('(setup) the shipped file has the post-quantum switch ON and no setter', /var PQ_PRODUCE_ENABLED = true;/.test(fs.readFileSync(path.join(EXT, 'keo-identity.js'), 'utf8')) && !/__pqSwitch/.test(fs.readFileSync(path.join(EXT, 'keo-identity.js'), 'utf8')));
  const bs = path.join(EXT, 'core', 'lively', 'identity', 'BackupStep.js');
  check('(setup) the package holds the kernel change (BackupStep.js names the session box)', fs.existsSync(bs) && /bkSession/.test(fs.readFileSync(bs, 'utf8')));
  say('origin: ' + ORIGIN + (virtual ? '   [KEO_VIRTUAL=1: a DRY RUN with a virtual authenticator that the wrapper turns down, NOT the real run]' : ''));
  if (Object.values(results).some((r) => !r.ok)) { say('Stopping: the setup is wrong.'); process.exit(1); }
  if (!virtual) say('Have the OS passkey prompt ready. Five prompts are coming: APPROVE 1 and 2, TURN DOWN 3, APPROVE 4 and 5. Each is announced when it opens. Do not touch the browser window except for the OS dialog.');
  const profile = 'profile-decline';
  fs.rmSync(path.join(WORK, profile), { recursive: true, force: true });
  let phase = 'create';
  const note = (what, n) => {
    if (phase === 'create') {
      if (what === 'create') say('>>> PROMPT 1 is opening (make the passkey): APPROVE it.');
      else if (n === 1) say('>>> PROMPT 2 is opening (sign the new identity): APPROVE it.');
      else if (n === 2) say(virtual ? '>>> PROMPT 3 (sign the session): the wrapper turns it down (dry run).' : '>>> PROMPT 3 is opening (sign the session): TURN IT DOWN now (cancel or close the OS dialog).');
    } else if (what === 'get') say('>>> PROMPT ' + (3 + n) + ' is opening (' + (n === 1 ? 'unlock the account secret' : 'sign the certificate') + '): APPROVE it.');
  };
  const R = await makeRig(chromium, EXT, profile, WORK, { headless: virtual, virtual, note });
  try {
    await R.page.bringToFront();
    const t0 = Date.now();
    const r = await R.make('Real pq decline', 'skip', true, 180000);
    say('create finished after ' + Math.round((Date.now() - t0) / 1000) + ' s');
    const s = r.s;
    check('create: the last window is "Identity created" and says "Created Real pq decline (...) on this device."', s.title === 'Identity created' && /^Created Real pq decline \(keo:/.test(s.pieces.bkDoneLead.text), [s.title, s.pieces.bkDoneLead && s.pieces.bkDoneLead.text]);
    check('create: the page made ONE passkey and TWO passkey requests (sign the identity, sign the session; the second was turned down)', r.counts.creates === 1 && r.counts.gets === 2, r.counts);
    if (virtual) check('create (dry run): the wrapper turned down exactly one request', r.counts.declined === 1, r.counts);
    check('create: the shell\'s answer reached the window with certSigned false and signInAgain true', !!s.answer && s.answer.certSigned === false && s.answer.signInAgain === true && s.answer.hasWhy === true, s.answer);
    check('create: the window shows the amber session box with the exact words', !!s.pieces.bkSessionText && s.pieces.bkSessionText.text === SESSION_TEXT && s.pieces.bkSession.bg === 'rgb(255, 247, 230)', s.pieces.bkSessionText && s.pieces.bkSessionText.text);
    check('create: nothing clipped, nothing overlapping, inside the screen', ['bkDoneLead', 'bkResultText', 'bkSessionText'].every((n) => s.pieces[n] && s.pieces[n].clip <= 1) && R.nonOverlap(s, ['bkDoneLead', 'bkResult', 'bkSession', 'bkDoneContinue']) && R.insideScreen(s), s.win);
    await R.page.screenshot({ path: path.join(WORK, 'pd-1-window.png') });
    const DID = s.answer && s.answer.did;
    say('DID: ' + DID);
    check('create: the page keeps the identity and the session is signed in as it', !!DID && /^did:keo:/.test(DID) && ((await inPage(R.page, () => window.keoIdentity.current())).r || {}).did === DID);
    const cur = (await inPage(R.page, () => window.keoIdentity.current())).r;
    const cert = cur && cur.cert;
    check('the session on this device is the inception certificate: no passkey signature over a session, no post-quantum half, via "inception"', !!cert && cert.via === 'inception' && !cert.pq, cert && Object.keys(cert));
    const rec = DID ? (await recOf(R.page, DID)).r : null;
    const log = rec && { inception: rec.inception, sigs: rec.sigs, events: rec.events, pqHead: rec.pqHead };
    const vc = log ? await kdN.verifyCurrent(log, DID) : { ok: false, error: 'no record' };
    check('the identity record is kept and its log verifies as the identity\'s present state, with the post-quantum attestation (Node\'s reader)', vc.ok === true, vc.error);
    // what the box claims, measured: a card made by this session is refused by Node's reader
    const cv = await cardVerdict(R.page);
    say('MEASURED: a card made now by the unsigned session -> ' + JSON.stringify(cv));
    check('what the box says: a card made now by the unsigned session is REFUSED by Node\'s reader (the reason is recorded above)', cv.made && cv.ok === false, cv);

    await R.click(r.frame, 'bkDoneContinue');
    check('Continue opens the new identity\'s page, signed in here', await R.landedAs('Real pq decline'));

    // ---- prompts 4 + 5
    await inPage(R.page, () => window.keoIdentity.signOut());
    phase = 'signin';
    await R.page.evaluate(() => { window.__gets = 0; window.__creates = 0; });
    await R.page.bringToFront();
    say('>>> PROMPTS 4 and 5 coming: signing in. APPROVE both.');
    const t1 = Date.now();
    const si = await inPage(R.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    say('sign-in finished after ' + Math.round((Date.now() - t1) / 1000) + ' s');
    const gets2 = await R.page.evaluate(() => window.__gets);
    check('sign-in: succeeded with the post-quantum key usable, after TWO passkey requests', si.ok && si.r && si.r.pq && si.r.pq.ok === true && gets2 === 2, [si, gets2]);
    const cert2 = si.ok && si.r && si.r.session && si.r.session.cert;
    const v2 = log ? await kdN.verifyLog(log, DID) : { ok: false };
    const pqErr = v2.ok && cert2 ? await pqN.certPqError(cert2, v2.state.pq) : 'no log or no certificate';
    check('sign-in: the certificate now carries cert.pq, verified by the log\'s post-quantum key, and is not an inception certificate', !!cert2 && !!cert2.pq && cert2.via === undefined && pqErr === null, pqErr);
    const cv2 = await cardVerdict(R.page);
    check('sign-in: a card made now is accepted by Node\'s reader and carries the device\'s post-quantum signature', cv2.made && cv2.ok === true && cv2.hasPq === true, cv2);
    check('no page errors', R.errors.length === 0, R.errors.slice(0, 5));
    check('no request outside the package', R.outside.length === 0, R.outside.slice(0, 5));
  } catch (e) {
    check('the run was not stopped by an exception', false, String(e && e.stack || e).slice(0, 700));
  } finally { await R.close(); }
  const bad = Object.entries(results).filter(([, r]) => !r.ok);
  say((virtual ? '[DRY RUN, virtual authenticator] ' : '[REAL authenticator] ') + (bad.length ? bad.length + ' FAILED of ' + Object.keys(results).length : 'ALL PASSED (' + Object.keys(results).length + ')'));
  if (!virtual) say('Remove the passkey "Real pq decline" for this extension id in the OS passkey settings if it is not wanted.');
  process.exit(bad.length ? 1 : 0);
})();
