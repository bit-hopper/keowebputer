// Node test for the identity backup file (shell/keo-backup.js): what is written from a record, and the one strict reader of it. No browser, no
// authenticator: a passkey is imitated the way tests/keo-did-test.js does it (an ES256 key signs authenticatorData || SHA-256(clientDataJSON)), the identity's
// log is a real one made with keo-did.js, and the wrapped secret is a real AES-KW wrap under a random key. What this does NOT show: the restore itself (a
// passkey and the page's IndexedDB: tests/keo-backup-wire-test.js).
// Usage: node keo-backup-test.js
const path = require('path');
const fs = require('fs'), os = require('os'), cp = require('child_process');
const kd = require(path.join(__dirname, '..', 'shell', 'keo-did.js'));
const pqLib = require(path.join(__dirname, '..', 'shell', 'keo-pq.js'));       // loaded so that keo-did.js finds it (it looks it up when a log shows post-quantum material)
const F = require('./pq-fixtures.js');
const bk = require(path.join(__dirname, '..', 'shell', 'keo-backup.js'));
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra ? ' ' + extra : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
// the reader's answer as { ok, msg }: a refusal must be the reader's own Error (marked .backup) with a sentence, never a TypeError from a hole in it
const read = async (text) => { try { const r = await bk.parse(text); return { ok: true, r }; } catch (e) { return { ok: false, own: !!(e && e.backup), msg: e && e.message }; } };
const refused = async (name, text, words) => { const r = await read(typeof text === 'string' ? text : JSON.stringify(text)); ok(name, !r.ok && r.own && (!words || r.msg.indexOf(words) >= 0), r.ok ? 'was accepted' : (r.own ? r.msg : 'NOT the reader\'s own error: ' + r.msg)); };

const { makeIdentity, withDeviceEvent, strip, NOW } = require('./backup-fixtures.js');

(async () => {
  const rec = await makeIdentity();
  const MADE = '2026-12-16T09:30:00.000Z';

  // ================================================================ what is written
  const obj = bk.fromRecord(rec, MADE);
  ok('fromRecord: exactly the thirteen members of the format, in the format\'s order', JSON.stringify(Object.keys(obj)) === JSON.stringify(bk.MEMBERS) && bk.MEMBERS.length === 13);
  ok('fromRecord: version 1 and the kind', obj.v === 1 && obj.kind === 'keo-identity-backup' && obj.madeAt === MADE);
  ok('fromRecord: the record\'s own values', obj.did === rec.did && obj.label === 'Alice laptop' && obj.credentialId === rec.credentialId && obj.wrappedAccountSecret === rec.wrappedAccountSecret && obj.check === rec.check && obj.rpId === 'chrome-extension://test');
  const withKeys = Object.assign({}, rec, { deviceKey: { privateKey: 'DEVICE-PRIVATE-KEY', publicKey: 'x', publicJwk: { d: 'DEVICE-D' } }, discoveryKey: 'DISCOVERY-PRIVATE', extra: 'MORE', session: 'S' });
  const objK = bk.fromRecord(withKeys, MADE), textK = bk.toText(objK);
  ok('fromRecord: a key kept in the record never reaches the file (a device key, a discovery key, anything else added to the record)', !/DEVICE|DISCOVERY|MORE|"extra"|"session"|deviceKey|discoveryKey/.test(textK), textK.slice(0, 200));
  ok('fromRecord: a copy that shares nothing with the record', obj.inception !== rec.inception && obj.sigs !== rec.sigs && obj.events !== rec.events);
  const noEvents = Object.assign({}, rec); delete noEvents.events;
  ok('fromRecord: a record with no events list (made before events existed) gives an empty list', Array.isArray(bk.fromRecord(noEvents, MADE).events) && bk.fromRecord(noEvents, MADE).events.length === 0);
  let threw = null; try { bk.fromRecord(null, MADE); } catch (e) { threw = e; }
  ok('fromRecord: nothing to back up is an error in words', threw && threw.backup && /no identity record/.test(threw.message));
  const text = bk.toText(obj);
  ok('toText: JSON, members in the format\'s order, ends with a newline', text.endsWith('\n') && JSON.stringify(Object.keys(JSON.parse(text))) === JSON.stringify(bk.MEMBERS));
  const fn = bk.fileName(obj);
  ok('fileName: keo-identity-<8 characters of the discovery key>-<day>-<hhmmss in UTC>.json, and not the label', /^keo-identity-[ybndrfg8ejkmcpqxot1uwisza345h769]{8}-2026-12-16-093000\.json$/.test(fn) && fn.indexOf('Alice') < 0, fn);
  ok('the file holds no private member of any key (no "d")', (function walk(x) { if (Array.isArray(x)) return x.every(walk); if (x && typeof x === 'object') return Object.keys(x).every((k) => k !== 'd' && walk(x[k])); return true; })(JSON.parse(text)));

  // ================================================================ what is accepted
  const good = await read(text);
  ok('parse: a file made from a record is accepted', good.ok, good.msg);
  ok('parse: gives the DID, the clean object and the folded log', good.ok && good.r.did === rec.did && good.r.backup.did === rec.did && good.r.state.devices.length === 1 && good.r.state.authority.keys.length === 1);
  ok('parse: the answer holds exactly the members that were written, as written', good.ok && JSON.stringify(good.r.backup) === JSON.stringify(JSON.parse(text)));
  ok('parse: a leading byte-order mark (a text editor\'s) does not matter', (await read('﻿' + text)).ok);
  ok('parse: a label with accents and an apostrophe', (await read(bk.toText(bk.fromRecord(Object.assign({}, rec, { label: 'Mamá\'s laptop ☃' }), MADE)))).ok);
  const events1 = await withDeviceEvent(rec, '2026-12-05T12:00:00.000Z');
  const rec1 = Object.assign({}, rec, { events: events1 }), r1 = await read(bk.toText(bk.fromRecord(rec1, MADE)));
  ok('parse: a log with an add-device event is accepted and folded (two devices)', r1.ok && r1.r.state.devices.length === 2 && r1.r.backup.events.length === 1, r1.msg);
  const events2 = await withDeviceEvent(Object.assign({}, rec, { events: events1 }), '2026-12-06T12:00:00.000Z');
  ok('parse: two events', (await read(bk.toText(bk.fromRecord(Object.assign({}, rec, { events: events2 }), MADE)))).ok);

  // ================================================================ what is refused (a file is hostile input)
  const J = () => JSON.parse(text);
  await refused('refuses something that is not text', undefined, 'not a keo identity backup');
  await refused('refuses a number', 42, 'not a keo identity backup');
  await refused('refuses text that is not JSON', 'hello', 'not readable');
  await refused('refuses JSON that is a list', '[]', 'not a keo identity backup');
  await refused('refuses JSON that is null', 'null', 'not a keo identity backup');
  await refused('refuses another kind of file', Object.assign(J(), { kind: 'keo-data-backup' }), 'not a keo identity backup');
  await refused('refuses another version (says which)', Object.assign(J(), { v: 3 }), 'version 3');
  await refused('refuses version 2 on a file that has no attestation member (version 2 is the post-quantum file)', Object.assign(J(), { v: 2 }), 'incomplete');
  await refused('refuses a version that is text', Object.assign(J(), { v: '1' }), 'no version');
  await refused('refuses a file with no version', (() => { const o = J(); delete o.v; return o; })(), 'no version');
  await refused('refuses a file over the size limit', ' '.repeat(bk.TEXT_MAX + 1), 'too big');
  await refused('refuses a trailing second document', text + '{}', 'not readable');
  for (const m of bk.MEMBERS.filter((k) => k !== 'v' && k !== 'kind')) await refused('refuses a file with no "' + m + '"', (() => { const o = J(); delete o[m]; return o; })(), 'incomplete');
  await refused('refuses an extra member (a device key a hand-made file might carry)', Object.assign(J(), { deviceKey: { d: 'x' } }), 'does not know');
  await refused('refuses an extra member that is a prototype key', text.replace('"v": 1,', '"__proto__": {}, "v": 1,'), 'does not know');
  await refused('refuses a made-at that is not a date', Object.assign(J(), { madeAt: 'yesterday' }), 'date');
  await refused('refuses a made-at that is a date written another way', Object.assign(J(), { madeAt: '2026-12-16' }), 'date');
  await refused('refuses a created-at that is not a date', Object.assign(J(), { createdAt: 5 }), 'date');
  await refused('refuses an empty label', Object.assign(J(), { label: '' }), 'name for the identity');
  await refused('refuses a label of 65 characters', Object.assign(J(), { label: 'x'.repeat(65) }), 'name for the identity');
  await refused('refuses a label with a control character', Object.assign(J(), { label: 'a\nb' }), 'name for the identity');
  await refused('refuses a label that is a number', Object.assign(J(), { label: 7 }), 'name for the identity');
  await refused('refuses a DID that is not one', Object.assign(J(), { did: 'did:web:example.com' }), 'does not name a keo identity');
  const other = await makeIdentity();
  await refused('refuses another identity\'s DID over this log', Object.assign(J(), { did: other.did }), 'does not check out');
  await refused('refuses an empty rpId', Object.assign(J(), { rpId: '' }), 'passkey address');
  await refused('refuses a rpId of 301 characters', Object.assign(J(), { rpId: 'x'.repeat(301) }), 'passkey address');
  await refused('refuses a credential id that is not base64url', Object.assign(J(), { credentialId: 'not base64!' }), 'passkey that cannot');
  await refused('refuses a credential id of 1404 characters (valid base64url, too long)', Object.assign(J(), { credentialId: 'A'.repeat(1404) }), 'passkey that cannot');
  const w = rec.wrappedAccountSecret;
  await refused('refuses a wrapped secret one byte short', Object.assign(J(), { wrappedAccountSecret: kd.b64u(kd.unb64u(w).slice(1)) }), 'secret is damaged');
  await refused('refuses a wrapped secret one byte long', Object.assign(J(), { wrappedAccountSecret: kd.b64u(new Uint8Array([...kd.unb64u(w), 0])) }), 'secret is damaged');
  await refused('refuses a wrapped secret written with padding or the other alphabet', Object.assign(J(), { wrappedAccountSecret: w + '=' }), 'secret is damaged');
  await refused('refuses a check value of 31 bytes', Object.assign(J(), { check: kd.b64u(kd.unb64u(rec.check).slice(1)) }), 'secret is damaged');
  await refused('refuses a wrapped secret that is a number', Object.assign(J(), { wrappedAccountSecret: 5 }), 'secret is damaged');
  await refused('refuses an inception that is a list', Object.assign(J(), { inception: [] }), 'record is damaged');
  await refused('refuses sigs that are null', Object.assign(J(), { sigs: null }), 'record is damaged');
  await refused('refuses events that are not a list', Object.assign(J(), { events: {} }), 'log is damaged');
  await refused('refuses more events than this version reads', Object.assign(J(), { events: new Array(bk.EVENTS_MAX + 1).fill({}) }), 'longer than');
  const tampered = J(); tampered.inception.state.devices[0].addedAt = '2026-12-02T10:00:00.000Z';
  await refused('refuses an inception changed after it was signed', tampered, 'does not check out');
  const noDisc = J(); noDisc.sigs.discovery = kd.b64u(crypto.getRandomValues(new Uint8Array(64)));
  await refused('refuses a discovery signature that is not the identity\'s', noDisc, 'does not check out');
  const noAuth = J(); noAuth.sigs.authority = [];
  await refused('refuses an inception with no passkey signature', noAuth, 'does not check out');
  // events
  const evBad = clone(JSON.parse(bk.toText(bk.fromRecord(rec1, MADE))));
  const mutate = (f) => { const o = clone(evBad); f(o); return o; };
  await refused('refuses an event whose signature was made over another event', mutate((o) => { o.events[0].event.time = '2026-12-05T12:00:01.000Z'; }), 'does not check out');
  await refused('refuses an event that points at the wrong earlier event', mutate((o) => { o.events[0].event.prev = kd.b64u(crypto.getRandomValues(new Uint8Array(32))); }), 'does not check out');
  await refused('refuses an event with no signatures', mutate((o) => { delete o.events[0].sigs; }), 'does not check out');
  await refused('refuses an event of a kind that is not known', mutate((o) => { o.events[0].event.type = 'set-pq'; }), 'does not check out');
  await refused('refuses an event signed by a key the identity does not list', (() => { const o = clone(evBad); const s = o.events[0].sigs.authority[0]; s.keyId = kd.b64u(crypto.getRandomValues(new Uint8Array(32))); return o; })(), 'does not check out');
  const goneBack = clone(evBad); goneBack.events[0].event.time = '2026-11-01T00:00:00.000Z';
  await refused('refuses an event dated before the identity existed (a log may not go back in time)', goneBack, 'does not check out');
  // the passkey
  const rec2 = await makeIdentity(), obj2 = bk.fromRecord(rec2, MADE);
  await refused('refuses a credential id the log does not list (a valid id, another passkey)', Object.assign(clone(obj2), { credentialId: kd.b64u(crypto.getRandomValues(new Uint8Array(32))) }), 'not one the identity lists');
  await refused('refuses a rpId that is not the one the log records for the passkey', Object.assign(clone(obj2), { rpId: 'chrome-extension://elsewhere' }), 'different place');
  const rec3 = await makeIdentity({ keys: 2, threshold: 2 });
  await refused('refuses an identity that needs two passkeys (not restored yet)', bk.fromRecord(rec3, MADE), 'several passkeys');
  const recP = await makeIdentity({ kind: 'phone' });
  await refused('refuses an identity held on a phone', bk.fromRecord(recP, MADE), 'phone');
  ok('the phone identity\'s own log did verify (the refusal above is about the phone, not a broken log)', (await kd.verifyLog({ inception: recP.inception, sigs: recP.sigs, events: [] }, recP.did)).ok);
  ok('a second ordinary identity is accepted (the refusals above are not a reader that refuses everything)', (await read(bk.toText(obj2))).ok);

  // ================================================================ an identity WITH post-quantum keys (version 2: one more member, the attestation of the log's end)
  // Identities made with keo-did.js and keo-pq.js through tests/pq-fixtures.js (an imitated passkey, the real signatures otherwise). The record is what keo-identity.js keeps:
  // the log, the attestation `pqHead` beside it, and the wrapped secret and check value (wrapped under a random key here, as in the classical fixture).
  const recOf = async (P, extra) => {
    const secretRaw = new Uint8Array(await subtle.exportKey('raw', P.secret));
    const kek = await subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'AES-KW', false, ['wrapKey']);
    const wrapped = await subtle.wrapKey('raw', P.secret, kek, 'AES-KW');
    const rec = { did: P.did, label: 'Pq laptop', createdAt: P.inception.time, rpId: 'keoapnoighmdpncpbfffhcdgdjgjmpdn', credentialId: P.keyId,
      inception: clone(P.inception), sigs: clone(P.sigs), events: clone(P.events), wrappedAccountSecret: kd.b64u(new Uint8Array(wrapped)),
      check: kd.b64u(new Uint8Array(await subtle.sign('HMAC', P.secret, enc.encode('keo/check')))) };
    if (P.pqHead) rec.pqHead = clone(P.pqHead);
    secretRaw.fill(0);
    return Object.assign(rec, extra || {});
  };
  const PQ = await F.makePerson({ pq: true }); await PQ.addDevice(); await PQ.attest();
  const recPq = await recOf(PQ), objPq = bk.fromRecord(recPq, MADE), textPq = bk.toText(objPq);
  ok('pq: a record with post-quantum keys is written as version 2 with the fourteen members, the attestation after the log', objPq.v === 2 && bk.VERSION_PQ === 2 && JSON.stringify(Object.keys(objPq)) === JSON.stringify(bk.MEMBERS_PQ) && bk.MEMBERS_PQ.length === 14 && bk.MEMBERS_PQ.indexOf('pqHead') === bk.MEMBERS_PQ.indexOf('events') + 1);
  ok('pq: the attestation in the file is the record\'s, a copy that shares nothing with it', JSON.stringify(objPq.pqHead) === JSON.stringify(recPq.pqHead) && objPq.pqHead !== recPq.pqHead);
  ok('pq: the text holds the members in the version\'s order', JSON.stringify(Object.keys(JSON.parse(textPq))) === JSON.stringify(bk.MEMBERS_PQ));
  const goodPq = await read(textPq);
  ok('pq: the file is accepted, with the DID, the folded log (post-quantum state, two devices) and the attestation as written', goodPq.ok && goodPq.r.did === PQ.did && !!goodPq.r.state.pq && goodPq.r.state.devices.length === 2 && JSON.stringify(goodPq.r.backup.pqHead) === JSON.stringify(PQ.pqHead), goodPq.msg);
  ok('pq: the file holds no private member of any key, and no member that is a secret key (no "d", no seed)', !/"d"|seed|secretKey/i.test(textPq));
  const PU = await F.makePerson(); await PU.addDevice(); await PU.setPq(); await PU.attest();                 // a classical identity that later published set-pq
  const goodU = await read(bk.toText(bk.fromRecord(await recOf(PU), MADE)));
  ok('pq: an identity that published `set-pq` after it was made is written as version 2 and accepted', goodU.ok && !!goodU.r.state.pq, goodU.msg);
  const CL = await F.makePerson(); await CL.addDevice();
  const recCl = await recOf(CL), objCl = bk.fromRecord(recCl, MADE);
  ok('classical: an identity with no post-quantum keys is still written as version 1 with the thirteen members and no attestation', objCl.v === 1 && JSON.stringify(Object.keys(objCl)) === JSON.stringify(bk.MEMBERS) && !('pqHead' in objCl) && (await read(bk.toText(objCl))).ok);
  const JP = () => JSON.parse(textPq);
  await refused('pq: a version 1 file of an identity with post-quantum keys (made by hand, the attestation left out) is refused in words about the attestation', (() => { const o = JP(); delete o.pqHead; o.v = 1; return o; })(), 'does not carry the attestation');
  await refused('pq: a version 2 file with no attestation is incomplete', (() => { const o = JP(); delete o.pqHead; return o; })(), 'incomplete (it has no "pqHead")');
  await refused('pq: a version 2 file whose attestation is null is damaged', Object.assign(JP(), { pqHead: null }), 'attestation of its log is damaged');
  await refused('pq: a version 2 file whose attestation is a list is damaged', Object.assign(JP(), { pqHead: [] }), 'attestation of its log is damaged');
  await refused('pq: a version 1 file that carries an attestation is refused as holding something this version does not know', (() => { const o = JSON.parse(bk.toText(objCl)); o.pqHead = clone(PQ.pqHead); return o; })(), 'does not know (pqHead)');
  await refused('pq: a version 2 file with another extra member is refused', Object.assign(JP(), { deviceKey: { d: 'x' } }), 'does not know');
  const stale = await recOf(PQ);                                                                     // the log grew by one device after the attestation was made
  await PQ.addDevice();
  const grownRec = await recOf(PQ, { pqHead: stale.pqHead });
  await refused('pq: an attestation that covers an EARLIER end of the log (a log extended after it was made) is refused', bk.fromRecord(grownRec, MADE), 'another point');
  await PQ.attest();
  const cutRec = await recOf(PQ); cutRec.events = cutRec.events.slice(0, -1);
  await refused('pq: a log cut short under an attestation of its later end is refused', bk.fromRecord(cutRec, MADE), 'another point');
  const badSig = JP(); const sg = kd.unb64u(badSig.pqHead.sig); sg[10] ^= 1; badSig.pqHead.sig = kd.b64u(sg);
  await refused('pq: an attestation whose signature was changed by one bit is refused', badSig, 'does not verify');
  const OT = await F.makePerson({ pq: true }); await OT.attest();
  const otherHead = JP(); otherHead.pqHead = clone(OT.pqHead);
  await refused('pq: an attestation by another identity\'s post-quantum key is refused', otherHead, 'attestation');
  const forged = await recOf(PQ); delete forged.pqHead;
  await refused('pq: a record that has post-quantum keys but lost its attestation is written as an incomplete version 2 file and refused (never as a version 1 file that would pass for a classical identity)', bk.fromRecord(forged, MADE), 'incomplete');
  const stray = await recOf(CL, { pqHead: clone(PQ.pqHead) });
  await refused('pq: a stray attestation on a record whose log shows no post-quantum keys is refused (fail closed: nothing is handed out as a classical file)', bk.fromRecord(stray, MADE), 'shows none');
  await refused('pq: a version 2 file for an identity with no post-quantum keys is refused', (() => { const o = JSON.parse(bk.toText(objCl)); o.v = 2; o.pqHead = clone(PQ.pqHead); return JSON.parse(JSON.stringify(Object.assign({}, bk.MEMBERS_PQ.reduce((a, m) => (a[m] = o[m], a), {})))); })(), 'shows none');
  ok('pq: the log of a file the reader accepted verifies as the identity\'s present state by keo-did.js verifyCurrent', (await kd.verifyCurrent({ inception: goodPq.r.backup.inception, sigs: goodPq.r.backup.sigs, events: goodPq.r.backup.events, pqHead: goodPq.r.backup.pqHead }, PQ.did)).ok);

  // ---- an OLDER build (the commit before this change) against the new files ----
  {
    let old = null, note = '';
    try {
      const text = cp.execFileSync('git', ['show', 'fdf65ea:shell/keo-backup.js'], { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] });
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keo-old-backup-'));
      fs.writeFileSync(path.join(dir, 'keo-did.js'), fs.readFileSync(path.join(__dirname, '..', 'shell', 'keo-did.js')));
      fs.writeFileSync(path.join(dir, 'keo-backup.js'), text);
      old = require(path.join(dir, 'keo-backup.js'));
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) { note = String(e.message).split('\n')[0]; }
    if (!old) console.log('SKIPPED the older-build checks: could not read keo-backup.js of commit fdf65ea (' + note + ')');
    else {
      ok('older build: this is the older reader (version 1 only, no attestation member)', old.VERSION === 1 && old.MEMBERS.length === 13 && old.VERSION_PQ === undefined);
      const oldRead = async (t) => { try { return { ok: true, r: await old.parse(t) }; } catch (e) { return { ok: false, msg: e && e.message, own: !!(e && e.backup) }; } };
      const clText = bk.toText(objCl);
      const o1 = await oldRead(clText);
      ok('older build: reads the version 1 file the new code writes for a classical identity, and it has the same text as the older code writes', o1.ok && old.toText(old.fromRecord(recCl, MADE)) === clText);
      const o2 = await oldRead(textPq);
      ok('older build: REFUSES the version 2 file of an identity with post-quantum keys, in words that name the version, and changes nothing (its own marked refusal)', !o2.ok && o2.own && /version 2/.test(o2.msg) && /Nothing was changed/.test(o2.msg), o2.msg);
      const o3 = old.toText(old.fromRecord(recPq, MADE));
      const o3r = await oldRead(o3);
      ok('older build: what it WRITES for an identity with post-quantum keys has no attestation, and the NEW reader refuses it (the file cannot pass for a restorable one)', !JSON.parse(o3).pqHead && !(await read(o3)).ok);
    }
  }

  // ================================================================ the reader's own state
  const before = JSON.stringify(good.r.backup);
  const again = await read(text);
  ok('parse twice gives the same answer and keeps no state', again.ok && JSON.stringify(again.r.backup) === before);
  const parsedOnce = good.r.backup; parsedOnce.label = 'changed';
  ok('the answer belongs to the caller (changing it changes no later read)', (await read(text)).r.backup.label === 'Alice laptop');
  const wrong = await read(JSON.stringify(Object.assign(J(), { label: 'x'.repeat(65) })));
  ok('every refusal above came from the reader\'s own checks (marked, with a sentence), none from a hole that threw something else', wrong.own === true);

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
