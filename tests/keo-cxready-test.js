// Node test for shell/keo-cxready.js: whether the people a key change must be sealed to can be given a copy, found out from THEIR identity logs (checked again
// by the file), and what is said when they cannot; and what is said when a copy will not open. No browser, no authenticator: a WebAuthn assertion is imitated
// the way tests/keo-mailkey-test.js does it, so every person here has a REAL identity log (inception, optional set-encryption-key events) that verifyLog
// accepts, and the last section drives plan -> check -> makeEpoch -> the reducer -> every person opens their copy.
// Usage: node keo-cxready-test.js
const path = require('path');
const crypto_ = require('crypto');
const kd = require(path.join(__dirname, '..', 'shell', 'keo-did.js'));
const mk = require(path.join(__dirname, '..', 'shell', 'keo-mailkey.js'));
const ep = require(path.join(__dirname, '..', 'shell', 'keo-epoch.js'));
const cx = require(path.join(__dirname, '..', 'shell', 'keo-cxstate.js'));
const rd = require(path.join(__dirname, '..', 'shell', 'keo-cxready.js'));
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra ? ' ' + extra : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const clone = (x) => JSON.parse(JSON.stringify(x));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (a) => a.slice().sort();
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const HOST = 'tinylil.world';

function rawToDer(raw) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return Buffer.concat([Buffer.from([0x02, b.length]), b]); };
  const body = Buffer.concat([int(Buffer.from(raw.slice(0, 32))), int(Buffer.from(raw.slice(32)))]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}
async function makeAssertion(privateKey, challengeBytes) {
  const authenticatorData = crypto.getRandomValues(new Uint8Array(37));
  const clientDataJSON = enc.encode(JSON.stringify({ type: 'webauthn.get', challenge: kd.b64u(challengeBytes), origin: 'chrome-extension://keoapnoighmdpncpbfffhcdgdjgjmpdn', crossOrigin: false }));
  const input = Buffer.concat([Buffer.from(authenticatorData), Buffer.from(await kd.sha256(clientDataJSON))]);
  const raw = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, input));
  return { authenticatorData: kd.b64u(authenticatorData), clientDataJSON: kd.b64u(clientDataJSON), signature: kd.b64u(rawToDer(raw)) };
}
const pubOf = async (pair) => { const j = await subtle.exportKey('jwk', pair.publicKey); return { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; };
const newSecret = () => subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);

// A person with a real identity: an inception (with the first mail key in it, or without) and, if asked, set-encryption-key events after it.
// `keys`: 'inception' (version 1 in the inception), 'event' (version 1 by an event), 'two' (versions 1 and 2 by events), 'none'.
async function person(keys) {
  const secret = await newSecret();
  const authPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keyId = kd.b64u(rnd(16));
  const disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
  const t0 = Date.now() - 60 * 1000, iso = (ms) => new Date(t0 + ms).toISOString();
  const entries = [await mk.entryFor(secret, 1), await mk.entryFor(secret, 2)];
  const e0 = { v: 1, type: 'inception', seq: 0, prev: null, time: iso(0), state: Object.assign({
    authority: { threshold: 1, keys: [{ id: keyId, jwk: await pubOf(authPair), rpId: 'keoapnoighmdpncpbfffhcdgdjgjmpdn', kind: 'platform', addedAt: iso(0) }] },
    next: null, recovery: { guardians: [], threshold: 2, delayDays: 3 }, discovery: { key: disc.publicZ32, version: 1 }, services: [], claims: { handles: [] }, revoked: [] },
    keys === 'inception' ? { encryption: entries[0] } : {}) };
  const H = await kd.eventHash(e0);
  const base = { inception: e0, sigs: { discovery: kd.b64u(await subtle.sign({ name: 'Ed25519' }, disc.privateKey, H)), authority: [Object.assign({ keyId }, await makeAssertion(authPair.privateKey, H))] } };
  const did = (await kd.verifyInception(base)).did;
  const sign = async (e) => { const h = await kd.eventHash(e); return { event: e, sigs: { authority: [Object.assign({ keyId }, await makeAssertion(authPair.privateKey, h))] } }; };
  const events = []; let prev = e0;
  const want = keys === 'event' ? [entries[0]] : keys === 'two' ? entries : [];
  for (let i = 0; i < want.length; i++) { const e = await kd.setEncryptionKeyEvent(prev, want[i], iso(1000 * (i + 1))); events.push(await sign(e)); prev = e; }
  const log = { inception: base.inception, sigs: base.sigs, events: events };
  const v = await kd.verifyLog(log, did);
  if (!v.ok) throw new Error('the test identity does not verify: ' + v.error);
  return { did, log, secret, state: v.state, entries, ctx: { accountSecretKey: secret, did, state: v.state }, name: null };
}

(async () => {
  // the people, and a book of their logs (the way the log book would hand them over)
  const P = {};
  for (const [n, k] of [['O', 'inception'], ['A', 'event'], ['B', 'two'], ['C', 'inception'], ['N', 'none'], ['N2', 'none'], ['N3', 'none'], ['N4', 'none'], ['N5', 'none']]) P[n] = await person(k);
  const book = {}; Object.values(P).forEach((p) => { book[p.did] = p.log; });
  const logOf = async (did) => book[did] || null;
  const nameOf = (did) => { const p = Object.entries(P).find((e) => e[1].did === did); return p ? { O: 'Olive', A: 'Ana', B: 'Bo', C: 'Cy', N: 'Nell', N2: 'Ned' }[p[0]] || null : null; };
  const ALL_DIDS = Object.values(P).map((p) => p.did);

  await section('the key of one person, read from their own log', async () => {
    let r = await rd.keyOf(P.O.did, logOf);
    ok('a first key in the inception is found', r.ok === true && r.encryption.version === 1 && r.encryption.key === P.O.entries[0].key, JSON.stringify(r).slice(0, 200));
    r = await rd.keyOf(P.A.did, logOf);
    ok('a first key published by an event is found', r.ok === true && r.encryption.version === 1 && r.encryption.key === P.A.entries[0].key);
    r = await rd.keyOf(P.B.did, logOf);
    ok('with two versions published the LATEST is the one given', r.ok === true && r.encryption.version === 2 && r.encryption.key === P.B.entries[1].key);
    r = await rd.keyOf(P.N.did, logOf);
    ok('a good log that publishes no key is "no-key", not an error of the log', r.ok === false && r.why === 'no-key' && typeof r.error === 'string', JSON.stringify(r));
    r = await rd.keyOf(P.N.did, async () => null);
    ok('a log nobody brought is "no-log", which is not the same as "no-key"', r.ok === false && r.why === 'no-log', JSON.stringify(r));
    r = await rd.keyOf(P.N.did, async () => { throw new Error('the disk fell over: /secret/place'); });
    ok('a log that could not be read is "no-log", and the reason it was unreadable is not passed on', r.ok === false && r.why === 'no-log' && !/secret|disk/.test(r.error), JSON.stringify(r));
    r = await rd.keyOf(P.O.did, async () => P.C.log);
    ok('somebody else\'s log offered for this DID is "bad-log": a key is never taken from a log that is not this identity\'s', r.ok === false && r.why === 'bad-log', JSON.stringify(r));
    const forged = clone(P.N.log); forged.inception.state.encryption = P.O.entries[0];
    r = await rd.keyOf(P.N.did, async () => forged);
    ok('a key written into a log that does not carry it (the inception changed after signing) is "bad-log"', r.ok === false && r.why === 'bad-log', JSON.stringify(r));
    const swapped = clone(P.A.log); swapped.events[0].event.set = P.C.entries[0];
    r = await rd.keyOf(P.A.did, async () => swapped);
    ok('a key swapped into a signed event is "bad-log"', r.ok === false && r.why === 'bad-log', JSON.stringify(r));
    for (const [label, junk] of [['text', 'hello'], ['a number', 7], ['an empty object', {}], ['a list', []]]) {
      r = await rd.keyOf(P.A.did, async () => junk);
      ok('a log that is ' + label + ' is "bad-log" or "no-log" and nothing throws', r.ok === false && (r.why === 'bad-log' || r.why === 'no-log'), JSON.stringify(r));
    }
    const booby = { get inception() { throw new Error('boom'); } };
    r = await rd.keyOf(P.A.did, async () => booby);
    ok('a log that throws when it is read is "bad-log" and nothing throws', r.ok === false && r.why === 'bad-log' && !/boom/.test(r.error), JSON.stringify(r));
    r = await rd.keyOf(P.A.did, 'not a function');
    ok('a lookup that is not a function does not throw either', r.ok === false && r.why === 'no-log', JSON.stringify(r));
    const cut = clone(P.B.log); cut.events.pop();
    r = await rd.keyOf(P.B.did, async () => cut);
    ok('an older, shorter copy of a good log still verifies and gives ITS latest key (the log book is what keeps the longest, not this file)', r.ok === true && r.encryption.version === 1);
  });

  await section('when nothing is due', async () => {
    const calls = []; const spy = async (d) => { calls.push(d); return book[d]; };
    for (const [label, plan] of [['not a private constellation', { sealed: false }], ['a current key', { sealed: true, due: false }], ['no plan at all', null], ['junk', 'x']]) {
      calls.length = 0;
      const r = await rd.check(plan, { logOf: spy });
      ok(label + ': ok, nothing due, no recipients and no log is read', r.ok === true && r.due === false && eq(r.recipients, []) && calls.length === 0, JSON.stringify(r));
    }
    const odd = await rd.check({ sealed: false, due: true, sealedTo: [P.N.did] }, { logOf: spy });
    ok('a plan that says it is not private is not checked even if it says "due"', odd.ok === true && odd.due === false && calls.length === 0, JSON.stringify(odd));
    const r = await rd.check({ sealed: true, due: true, reason: 'add', sealedTo: [], epoch: 2, prev: 'x', history: false }, { logOf });
    ok('a due change with nobody to give it to is refused in words (that never happens from keo-cxstate)', r.ok === false && /nobody/i.test(r.sentence), JSON.stringify(r));
  });

  await section('everybody has a key', async () => {
    const plan = { sealed: true, due: true, reason: 'create', epoch: 1, prev: null, history: false, sealedTo: sorted([P.O.did, P.A.did, P.B.did, P.C.did]) };
    const before = clone(plan), bookBefore = clone(book);
    const r = await rd.check(plan, { logOf, self: P.O.did, nameOf });
    ok('ok, due, one recipient per person in the order the plan lists them', r.ok === true && r.due === true && eq(r.recipients.map((x) => x.did), plan.sealedTo), JSON.stringify(r).slice(0, 300));
    ok('each recipient carries that person\'s latest published entry, and nothing else', r.recipients.every((x) => { const p = Object.values(P).find((q) => q.did === x.did); return eq(Object.keys(x).sort(), ['did', 'encryption']) && eq(x.encryption, p.state.encryption); }));
    ok('neither the plan nor the logs were changed', eq(plan, before) && eq(book, bookBefore));
    ok('nothing secret is in the answer (no account secret, no key seed)', !JSON.stringify(r).includes(b64u(await kd.mailSeed(P.O.secret, 1))));
  });

  await section('somebody has no key', async () => {
    const mkPlan = (dids, reason) => ({ sealed: true, due: true, reason: reason || 'create', epoch: 1, prev: null, history: false, sealedTo: sorted(dids) });
    // one other person
    let r = await rd.check(mkPlan([P.O.did, P.N.did]), { logOf, self: P.O.did, nameOf });
    ok('refused, naming the person, saying nobody can post, and offering nothing to the person at the screen', r.ok === false && eq(r.missing.map((m) => m.did), [P.N.did]) && r.missing[0].why === 'no-key' && r.missing[0].self === false && r.offer === null &&
      /^Nell has not set up a way to receive a private group's key yet\./.test(r.sentence) && /nobody can post/i.test(r.sentence) && /take them out/.test(r.sentence), r.sentence);
    ok('the sentence has no DID in it and says nothing about a key to repair', !ALL_DIDS.some((d) => r.sentence.includes(d)) && !/repair|fix/i.test(r.sentence), r.sentence);
    // two others
    r = await rd.check(mkPlan([P.O.did, P.N.did, P.N2.did]), { logOf, self: P.O.did, nameOf });
    ok('two people: both named, "have"', r.ok === false && r.missing.length === 2 && /^(Nell and Ned|Ned and Nell) have not set up/.test(r.sentence), r.sentence);
    // people with no name given are counted, never shown by their DID
    r = await rd.check(mkPlan([P.O.did, P.N.did, P.N2.did, P.N3.did]), { logOf, self: P.O.did });
    ok('three people with no names: "3 people", no DID shown', r.ok === false && /^3 people have not set up/.test(r.sentence) && !ALL_DIDS.some((d) => r.sentence.includes(d)), r.sentence);
    r = await rd.check(mkPlan([P.O.did, P.N.did]), { logOf, self: P.O.did });
    ok('one person with no name: "one person has"', r.ok === false && /^one person has not set up/i.test(r.sentence), r.sentence);
    r = await rd.check(mkPlan([P.O.did, P.N.did, P.N2.did, P.N3.did, P.N4.did, P.N5.did]), { logOf, self: P.O.did, nameOf });
    ok('five missing, two named: the names, then the others counted as people', r.ok === false && /^(Nell, Ned|Ned, Nell) and 3 more people have not set up/.test(r.sentence), r.sentence);
    const all5 = { [P.N.did]: 'Nell', [P.N2.did]: 'Ned', [P.N3.did]: 'Nia', [P.N4.did]: 'Nat', [P.N5.did]: 'Nox' };
    r = await rd.check(mkPlan([P.O.did, P.N.did, P.N2.did, P.N3.did, P.N4.did, P.N5.did]), { logOf, self: P.O.did, nameOf: (d) => all5[d] || null });
    ok('five missing, all named: two names and a count of the others', r.ok === false && r.missing.length === 5 && /^(Nell|Ned|Nia|Nat|Nox), (Nell|Ned|Nia|Nat|Nox) and 3 others have not set up/.test(r.sentence), r.sentence);
    // the person at the screen
    r = await rd.check(mkPlan([P.N.did, P.A.did]), { logOf, self: P.N.did, nameOf, canPublishOwn: true });
    ok('the person at the screen has no key and this build can publish: ONE offer, in plain words about one approval', r.ok === false && r.offer === 'publish-own' && r.missing[0].self === true && /Your identity has not set up/.test(r.sentence) && /one approval/.test(r.sentence), r.sentence);
    r = await rd.check(mkPlan([P.N.did, P.A.did]), { logOf, self: P.N.did, nameOf, canPublishOwn: false });
    ok('the person at the screen has no key and this build cannot publish: no offer, and it says so', r.ok === false && r.offer === null && /cannot set it up for you/.test(r.sentence), r.sentence);
    ok('the offer is never made for somebody else\'s missing key', (await rd.check(mkPlan([P.O.did, P.N.did]), { logOf, self: P.O.did, nameOf, canPublishOwn: true })).offer === null);
    r = await rd.check(mkPlan([P.N.did, P.N2.did]), { logOf, self: P.N.did, nameOf, canPublishOwn: true });
    ok('the person at the screen AND another: both parts are said, the offer is for the person at the screen', r.offer === 'publish-own' && /Your identity/.test(r.sentence) && /Ned has not set up/.test(r.sentence), r.sentence);
    // the other reasons
    const stranger = (await person('inception')).did;
    r = await rd.check(mkPlan([P.O.did, stranger]), { logOf, self: P.O.did, nameOf });
    ok('a member whose log this device does not hold: its own sentence, which does not say they have no key', r.ok === false && r.missing[0].why === 'no-log' && /no checked record of one person/.test(r.sentence) && !/not set up a way/.test(r.sentence), r.sentence);
    const bad = async (d) => d === P.A.did ? Object.assign(clone(P.A.log), { sigs: { discovery: 'AAAA', authority: [] } }) : book[d];
    r = await rd.check(mkPlan([P.O.did, P.A.did]), { logOf: bad, self: P.O.did, nameOf });
    ok('a member whose log does not check out: its own sentence, and no key is taken from it', r.ok === false && r.missing[0].why === 'bad-log' && /record this device holds for Ana does not check out/.test(r.sentence), r.sentence);
    r = await rd.check(mkPlan([P.O.did, stranger, P.N.did]), { logOf, self: P.O.did, nameOf });
    ok('a mix is said in parts, each with its own words', r.ok === false && r.missing.length === 2 && /Nell has not set up/.test(r.sentence) && /no checked record of/.test(r.sentence), r.sentence);
    ok('with a key change for an add, the same: the people to be given a copy are the ones checked, not the whole group', (await rd.check(mkPlan([P.C.did], 'add'), { logOf, self: P.O.did, nameOf })).ok === true && (await rd.check(mkPlan([P.N.did], 'add'), { logOf, self: P.O.did, nameOf })).ok === false);
    r = await rd.check(mkPlan([P.O.did, P.N.did]), {});
    ok('no way to find logs given: nobody is checked as having a key, and nothing throws', r.ok === false && r.missing.length === 2 && r.missing.every((m) => m.why === 'no-log'), JSON.stringify(r).slice(0, 200));
  });

  await section('the person at the screen, and a key that cannot be used', async () => {
    const mkPlan = (dids) => ({ sealed: true, due: true, reason: 'create', epoch: 1, prev: null, history: false, sealedTo: sorted(dids) });
    let r = await rd.check(mkPlan([P.O.did, P.A.did]), { logOf: async (d) => d === P.O.did ? null : book[d], self: P.O.did, nameOf, canPublishOwn: true });
    ok('the person at the screen whose own record is not here: told so, no offer, nothing about a key to set up', r.ok === false && r.offer === null && /cannot check your own identity's record/.test(r.sentence) && !/set up a way/.test(r.sentence), r.sentence);
    // verifyLog is looked up at call time, so a copy that passes a malformed entry can stand in for it; it is put back whatever happens
    const real = kd.verifyLog;
    try {
      kd.verifyLog = async function (log, did) { const v = await real.apply(kd, arguments); if (v.ok && did === P.A.did) v.state.encryption = Object.assign({}, v.state.encryption, { key: 'AAAA' }); return v; };
      r = await rd.keyOf(P.A.did, logOf);
      ok('an entry that is not a usable key is "bad-key", whatever the log said', r.ok === false && r.why === 'bad-key', JSON.stringify(r));
      r = await rd.check(mkPlan([P.O.did, P.A.did]), { logOf, self: P.O.did, nameOf });
      ok('somebody else with a key that cannot be used: named, and the group is stuck until it is sorted', r.ok === false && r.missing[0].why === 'bad-key' && /^The key Ana publishes cannot be used for this group. Until then nobody can post/.test(r.sentence), r.sentence);
      r = await rd.check(mkPlan([P.A.did, P.N.did]), { logOf, self: P.A.did, nameOf });
      ok('the person at the screen with a key that cannot be used: told so, no offer', r.ok === false && r.offer === null && /^The key your identity publishes cannot be used for this group./.test(r.sentence), r.sentence);
      r = await rd.addCheck(P.A.did, { logOf, nameOf });
      ok('a person whose key cannot be used may not be added, and the words do not say nobody can post', r.ok === false && r.why === 'bad-key' && /cannot be used for this group.$/.test(r.sentence), r.sentence);
    } finally { kd.verifyLog = real; }
    ok('the stand-in is gone: the same person\'s key is found again', (await rd.keyOf(P.A.did, logOf)).ok === true);
  });

  await section('before somebody is added', async () => {
    let r = await rd.addCheck(P.A.did, { logOf, nameOf });
    ok('a person with a key may be added, and their entry comes back', r.ok === true && eq(r.encryption, P.A.state.encryption));
    r = await rd.addCheck(P.N.did, { logOf, nameOf, self: P.O.did });
    ok('a person with no key may not: plain words, naming them, saying what to do first, no mention of nobody posting (they are not in yet)', r.ok === false && r.why === 'no-key' && r.offer === null &&
      r.sentence === 'Nell has not set up a way to receive a private group\'s key yet, so they cannot be added yet. Ask them to set that up first.', r.sentence);
    r = await rd.addCheck(P.N.did, {});
    ok('no log lookup given: refused as "no-log", not as "no key"', r.ok === false && r.why === 'no-log' && !/not set up a way/.test(r.sentence), r.sentence);
    const stranger = (await person('inception')).did;
    r = await rd.addCheck(stranger, { logOf, nameOf });
    ok('a person this device holds no record of may not be added either, with the right words', r.ok === false && r.why === 'no-log' && /no checked record of one person/.test(r.sentence) && !/Until then/.test(r.sentence), r.sentence);
  });

  await section('a copy that will not open, with the real errors the library gives', async () => {
    // a private constellation of three, a key change made for them, then each way of failing to open it
    const L = { s: cx.emptyState(HOST), cx: null, n: 0 };
    const push = async (type, who, body) => { const id = b64u(crypto_.createHash('sha256').update('e' + (++L.n)).digest()); const r = await cx.apply(L.s, { id, type, cx: type === 'genesis' ? null : L.cx, who, body }); if (r.ok) L.s = r.state; if (r.applied && type === 'genesis') L.cx = id; return r; };
    await push('genesis', P.O.did, { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true, history: false } });
    await push('member-add', P.O.did, { did: P.A.did }); await push('member-add', P.O.did, { did: P.C.did });
    const plan = cx.plan(L.s), c = await rd.check(plan, { logOf, self: P.O.did, nameOf });
    const made = await ep.makeEpoch({ space: L.cx, epoch: plan.epoch, prev: plan.prev, reason: plan.reason, history: plan.history, recipients: c.recipients });
    const dl = await ep.copyFor(made.body, made.copies, P.A.did);
    const code = async (f) => { try { await f(); return { code: null }; } catch (e) { return e; } };
    const faults = {};
    faults.fine = await code(() => ep.openEpoch(made.body, P.A.ctx, { sealedTo: plan.sealedTo, download: dl }));
    ok('the unbroken copy opens (the control for the rest)', faults.fine.code === null);
    const flip = clone(dl); flip.copy.key = b64u(Buffer.from(kd.unb64u(flip.copy.key)).map((b, i) => i === 3 ? b ^ 1 : b));
    const mangled = clone(dl); mangled.copy.kem = b64u(Buffer.from(kd.unb64u(mangled.copy.kem)).map((b, i) => i === 7 ? b ^ 1 : b));
    // the copy's own leaf is part of the root, so changing it breaks the path BEFORE it breaks opening; to reach "damaged" the copies are re-made with a wrong key
    const madeBad = await ep.makeEpoch({ space: L.cx, epoch: plan.epoch, prev: plan.prev, reason: plan.reason, history: plan.history, recipients: [{ did: P.O.did, encryption: P.O.state.encryption }, { did: P.A.did, encryption: P.C.state.encryption }, { did: P.C.did, encryption: P.C.state.encryption }] });
    const dlBad = await ep.copyFor(madeBad.body, madeBad.copies, P.A.did);
    faults.damaged = await code(() => ep.openEpoch(madeBad.body, P.A.ctx, { sealedTo: plan.sealedTo, download: dlBad }));
    faults.path = await code(() => ep.openEpoch(made.body, P.A.ctx, { sealedTo: plan.sealedTo, download: flip }));
    faults.needCopy = await code(() => ep.openEpoch(made.body, P.A.ctx, { sealedTo: plan.sealedTo }));
    faults.members = await code(() => ep.openEpoch(made.body, P.A.ctx, { sealedTo: [P.O.did, P.A.did], download: dl }));
    faults.notForMe = await code(() => ep.openEpoch(made.body, P.B.ctx, { sealedTo: plan.sealedTo }));
    faults.mismatch = await code(() => ep.openEpoch(made.body, Object.assign({}, P.A.ctx, { accountSecretKey: P.C.secret }), { sealedTo: plan.sealedTo, download: dl }));
    faults.unknownVersion = await code(() => ep.openEpoch(made.body, Object.assign({}, P.A.ctx, { state: { encryptionHistory: [] } }), { sealedTo: plan.sealedTo, download: dl }));
    faults.input = await code(() => ep.openEpoch(made.body, P.A.ctx, {}));
    ok('the library gives the codes this test expects (the errors below are real, not made up)',
      faults.damaged.code === 'damaged' && faults.path.code === 'bad-path' && faults.needCopy.code === 'need-copy' && faults.members.code === 'bad-members' && faults.notForMe.code === 'not-for-me' &&
      faults.mismatch.code === 'key-mismatch' && faults.unknownVersion.code === 'unknown-version' && faults.input.code === 'input', Object.keys(faults).map((k) => k + '=' + faults[k].code).join(' '));
    const d = (e) => rd.describeOpenFault(e, { author: P.O.did, nameOf });
    const forbidden = /repair|fix|your key|new key|regenerate|reset|publish/i;
    for (const k of ['damaged', 'path', 'unknownVersion']) {
      const x = d(faults[k]);
      ok(k + ': a plain fault of the person who made the key change, named; nothing for the person to repair', x.kind === 'fault' && x.blame === 'author' && x.repair === null && /made by Olive/.test(x.text) && /nothing on your side can repair it/.test(x.text) && /owner or admin/.test(x.text), JSON.stringify(x));
    }
    ok('"damaged" never sends the person to a key of their own (no "your key", "new key", "reset", "publish" in the words)', !forbidden.test(d(faults.damaged).text.replace('nothing on your side can repair it', '')), d(faults.damaged).text);
    let x = d(faults.needCopy);
    ok('a copy not here yet is a wait, not a fault of anybody', x.kind === 'wait' && x.blame === null && x.repair === null && /not received its copy/.test(x.text) && /nothing is wrong with your identity/.test(x.text), JSON.stringify(x));
    x = d(faults.notForMe);
    ok('a key change not made for this person is said so, without blame', x.kind === 'not-in' && x.blame === null && x.repair === null, JSON.stringify(x));
    x = d(faults.members);
    ok('a disagreement about who it was for is not blamed on anybody, and nothing is lost', x.kind === 'disagree' && x.blame === null && x.repair === null && /Nothing is lost/.test(x.text), JSON.stringify(x));
    x = d(faults.mismatch);
    ok('a published key this device did not make is about the person\'s own identity, and is not called a fault of the key change', x.kind === 'identity' && x.blame === null && x.repair === null && !/made by/.test(x.text), JSON.stringify(x));
    x = d(faults.input);
    ok('a bad call is this program\'s fault, in few words', x.kind === 'internal' && x.repair === null, JSON.stringify(x));
    x = rd.describeOpenFault(faults.damaged, {});
    ok('with no author given, nobody is named and the sentence still reads', x.kind === 'fault' && /made by the person who changed the key/.test(x.text), x.text);
    x = rd.describeOpenFault({ code: 'something-new' }, { author: P.O.did });
    ok('an error code nobody knows is "internal", not a fault of the author', x.kind === 'internal' && x.blame === null, JSON.stringify(x));
    ok('an error with no code, nothing at all, and text instead are all "internal"', [new Error('x'), null, undefined, 'boom'].every((e) => rd.describeOpenFault(e).kind === 'internal'));
    ok('every answer has the same four members and `repair` is null for every code the library can give', ['damaged', 'unknown-version', 'bad-path', 'shape', 'need-copy', 'need-previous', 'not-for-me', 'bad-members', 'key-mismatch', 'input', 'x'].every((c) => { const y = rd.describeOpenFault({ code: c }, { author: P.O.did, nameOf }); return eq(Object.keys(y).sort(), ['blame', 'kind', 'repair', 'text']) && y.repair === null && typeof y.text === 'string' && y.text.length > 20; }));
    ok('an author name that is not a name (an empty text) is not used', rd.describeOpenFault(faults.damaged, { author: P.O.did, nameOf: () => '' }).text.includes('made by the person who changed the key'));
  });

  await section('the whole round with real identities: plan, check, make, apply, open', async () => {
    for (const history of [false, true]) {
      const L = { s: cx.emptyState(HOST), cx: null, n: 0 };
      const push = async (type, who, body) => { const id = b64u(crypto_.createHash('sha256').update('r' + history + (++L.n)).digest()); const r = await cx.apply(L.s, { id, type, cx: type === 'genesis' ? null : L.cx, who, body }); if (r.ok) L.s = r.state; if (r.applied && type === 'genesis') L.cx = id; r.id = id; return r; };
      const tag = history ? 'history on: ' : 'history off: ';
      const keys = {};
      await push('genesis', P.O.did, { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true, history } });
      const round = async (label, o) => {
        const plan = cx.plan(L.s);
        const c = await rd.check(plan, Object.assign({ logOf, self: P.O.did, nameOf }, o));
        if (!c.ok) return { c };
        const made = await ep.makeEpoch({ space: L.cx, epoch: plan.epoch, prev: plan.prev, reason: plan.reason, history: plan.history, previousKey: keys[plan.epoch - 1], recipients: c.recipients });
        const r = await push('epoch', P.O.did, made.body);
        ok(tag + label + ': the key change made from check\'s recipients is taken by the reducer', r.applied === true, JSON.stringify(r.error));
        keys[plan.epoch] = made.key;
        for (const dd of plan.sealedTo) {
          const p = Object.values(P).find((q) => q.did === dd), got = await ep.openEpoch(made.body, p.ctx, { sealedTo: plan.sealedTo, download: await ep.copyFor(made.body, made.copies, dd) });
          if (Buffer.from(got.key).compare(Buffer.from(made.key)) !== 0) ok(tag + label + ': ' + dd + ' opens the key', false);
        }
        ok(tag + label + ': every person on the list opens their copy to the key', true);
        return { c, plan };
      };
      await round('first key');
      // somebody with no key is added by the log (the host would take it); the key change cannot then be made, and the words say who
      ok(tag + 'the check before adding says no for a person with no key', (await rd.addCheck(P.N.did, { logOf, nameOf, self: P.O.did })).ok === false);
      const forced = await push('member-add', P.O.did, { did: P.N.did });
      ok(tag + 'the log itself would take that add (the host has no say about keys), which is why the check before it matters', forced.applied === true);
      const stuck = await round('add of a person with no key');
      ok(tag + 'the key change cannot be made while that person is in: refused in words, posts stay refused', stuck.c.ok === false && /Nell has not set up/.test(stuck.c.sentence) && cx.canPost(L.s) === false, JSON.stringify(stuck.c));
      await push('member-remove', P.O.did, { did: P.N.did });
      const after = await round('after taking them out');
      ok(tag + 'after they are taken out the due change is a fresh key for the people left, and it is made', after.plan.reason === 'remove' && eq(after.plan.sealedTo, [P.O.did]) && cx.canPost(L.s) === true);
      const okAdd = await rd.addCheck(P.A.did, { logOf, nameOf });
      await push('member-add', P.O.did, { did: P.A.did });
      const added = await round('add of a person with a key');
      ok(tag + 'a person with a key is added, the check said yes first, and a key change for them alone is made', okAdd.ok === true && added.plan.reason === 'add' && eq(added.plan.sealedTo, [P.A.did]) && cx.canPost(L.s) === true);
    }
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})();
