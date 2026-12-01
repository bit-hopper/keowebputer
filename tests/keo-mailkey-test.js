// Node test for the mail key: the X-Wing library copy (shell/keo-mlkem.js), the key's derivation, the log event that publishes it
// (shell/keo-did.js set-encryption-key and the inception field) and the sealing of one message (shell/keo-mailkey.js). No browser, no authenticator:
// a WebAuthn assertion is imitated the way tests/keo-did-test.js does it, and a phone key signs the written raw message.
// Usage: node keo-mailkey-test.js
const path = require('path');
const fs = require('fs');
const crypto_ = require('crypto');
const kd = require(path.join(__dirname, '..', 'shell', 'keo-did.js'));
const mk = require(path.join(__dirname, '..', 'shell', 'keo-mailkey.js'));
const pq = require(path.join(__dirname, '..', 'shell', 'keo-mlkem.js'));
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra ? ' ' + extra : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const hex = (b) => Buffer.from(b).toString('hex'), unhex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
const sha = (b) => crypto_.createHash('sha256').update(b).digest('hex');
const throwsCode = async (f) => { try { await f(); return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };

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
// the phone's signature, built from the WRITTEN rule (label, purpose, hash, each separated by a zero byte), not from keo-did's rawMessage
const rawMsg = (purpose, h) => Buffer.concat([Buffer.from('keo/authority/v1'), Buffer.from([0]), Buffer.from(purpose), Buffer.from([0]), Buffer.from(h)]);
const phoneSign = async (keyId, pair, purpose, h) => ({ keyId, scheme: 'p256-raw', signature: kd.b64u(new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, rawMsg(purpose, h)))) });
const pubOf = async (pair) => { const j = await subtle.exportKey('jwk', pair.publicKey); return { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; };
const newSecret = () => subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);

(async () => {
  // ================================================================ the library copy
  const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'xwing.json'), 'utf8'));
  const xw = pq.xwing;
  ok('the library reports the X-Wing sizes: seed 32, public key 1216, ciphertext 1120', xw.lengths.seed === 32 && xw.lengths.publicKey === 1216 && xw.lengths.cipherText === 1120 && xw.lengths.secretKey === 32, JSON.stringify(xw.lengths));
  ok('the file exposes exactly one member, xwing', Object.keys(pq).join() === 'xwing');
  const runVectors = (label, list) => {
    list.forEach((v, i) => {
      const kp = xw.keygen(unhex(v.seed)), e = xw.encapsulate(kp.publicKey, unhex(v.eseed));
      ok(label + ' ' + i + ': the public key from the seed has the known digest', sha(kp.publicKey) === v.pkSha256);
      ok(label + ' ' + i + ': encapsulating with the known randomness gives the known ciphertext and secret', sha(e.cipherText) === v.ctSha256 && hex(e.sharedSecret) === v.ss);
      ok(label + ' ' + i + ': decapsulating that ciphertext gives the same secret', hex(xw.decapsulate(e.cipherText, kp.secretKey)) === v.ss);
    });
  };
  runVectors('draft vector', V.draft.vectors);
  runVectors('x-wing crate vector', V.rustCrate.vectors);
  {
    const kp = xw.keygen(), e = xw.encapsulate(kp.publicKey);
    ok('with fresh randomness a round trip works', hex(xw.decapsulate(e.cipherText, kp.secretKey)) === hex(e.sharedSecret));
    const other = xw.keygen();
    ok('another key decapsulates to a different secret and does not throw (implicit rejection)', hex(xw.decapsulate(e.cipherText, other.secretKey)) !== hex(e.sharedSecret));
    const flipped = Uint8Array.from(e.cipherText); flipped[100] ^= 1;
    ok('a ciphertext altered in its lattice part decapsulates to a different secret', hex(xw.decapsulate(flipped, kp.secretKey)) !== hex(e.sharedSecret));
    ok('a public key of the right size that is not a key is refused when encrypting to it', (() => { try { xw.encapsulate(new Uint8Array(1216).fill(255)); return false; } catch (err) { return true; } })());
    ok('a public key of the wrong size is refused', (() => { try { xw.encapsulate(new Uint8Array(1215)); return false; } catch (err) { return true; } })());
    // The one place implementations differ (on record, not a pass/fail of the draft): a ciphertext whose X25519 part is a low-order point.
    // This copy refuses it; one other implementation's default key (the x-wing crate) accepts it. keo-mailkey.js must (and does) turn the refusal into "damaged".
    const lo = Uint8Array.from(e.cipherText); lo.fill(0, 1088);
    ok('a ciphertext whose X25519 part is the all-zero point is refused by this copy (a throw)', (() => { try { xw.decapsulate(lo, kp.secretKey); return false; } catch (err) { return true; } })());
  }

  // ================================================================ the derivation from the account secret
  const secret = await newSecret(), raw = new Uint8Array(await subtle.exportKey('raw', secret));
  const device2 = await subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);     // another device, same secret, not extractable
  const s1 = await kd.mailSeed(secret, 1), s1b = await kd.mailSeed(device2, 1), s2 = await kd.mailSeed(secret, 2);
  ok('the mail seed is 32 bytes and every device holding the account secret derives the same one', s1.length === 32 && hex(s1) === hex(s1b));
  ok('another version is another seed', hex(s1) !== hex(s2));
  ok('another account secret is another seed', hex(await kd.mailSeed(await newSecret(), 1)) !== hex(s1));
  ok('the mail seed is not the discovery seed', hex(s1) !== hex(await kd.discoverySeed(secret, 1)));
  {
    // written out from the rule: HMAC(secret, "keo/mail/v1" 0x01), without keo-did
    const want = crypto_.createHmac('sha256', Buffer.from(raw)).update(Buffer.concat([Buffer.from('keo/mail/v1'), Buffer.from([1])])).digest('hex');
    ok('the seed is HMAC-SHA-256(account secret, "keo/mail/v1" 0x01), as written in the design', hex(s1) === want);
  }
  const entry1 = await mk.entryFor(secret, 1), entry1b = await mk.entryFor(device2, 1), entry2 = await mk.entryFor(secret, 2);
  ok('the published entry is well formed, names x-wing and its version, and two devices make the same one', kd.encryptionEntryError(entry1) === null && entry1.alg === 'x-wing' && entry1.version === 1 && entry1.key === entry1b.key);
  ok('the entry holds only the public half: the key is 1216 bytes and the seed does not appear in it', kd.unb64u(entry1.key).length === 1216 && !Buffer.from(kd.unb64u(entry1.key)).includes(Buffer.from(s1)));
  ok('version 2 is a different key', entry2.key !== entry1.key && entry2.version === 2);
  ok('the key in the entry is the public key of the scheme made from that seed', entry1.key === kd.b64u(xw.keygen(s1).publicKey));

  // ================================================================ entry shape
  const bad = (name, e) => ok('an entry that ' + name + ' is refused', typeof kd.encryptionEntryError(e) === 'string', JSON.stringify(kd.encryptionEntryError(e)));
  ok('a good entry is accepted', kd.encryptionEntryError(entry1) === null);
  bad('is not an object', 'x'); bad('is null', null); bad('is a list', [entry1]);
  bad('names another scheme', Object.assign({}, entry1, { alg: 'x25519' }));
  bad('has no alg', { version: 1, key: entry1.key });
  bad('has an extra member', Object.assign({}, entry1, { note: 'hi' }));
  bad('has version 0', Object.assign({}, entry1, { version: 0 })); bad('has a fractional version', Object.assign({}, entry1, { version: 1.5 }));
  bad('has a version past the maximum', Object.assign({}, entry1, { version: kd.ENCRYPTION_VERSIONS_MAX + 1 })); bad('has a version written as text', Object.assign({}, entry1, { version: '1' }));
  bad('has a key one byte short', Object.assign({}, entry1, { key: kd.b64u(kd.unb64u(entry1.key).slice(1)) }));
  bad('has a key one byte long', Object.assign({}, entry1, { key: kd.b64u(Uint8Array.from([...kd.unb64u(entry1.key), 0])) }));
  bad('has a key that is not base64url', Object.assign({}, entry1, { key: entry1.key.slice(0, -1) + '!' }));
  bad('has a key in standard base64 (with + and /)', Object.assign({}, entry1, { key: Buffer.from(kd.unb64u(entry1.key)).toString('base64') }));
  bad('has a key whose last character carries stray bits (a second spelling of the same bytes)', Object.assign({}, entry1, { key: entry1.key.slice(0, -1) + 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(entry1.key.slice(-1))) ^ 1] }));
  bad('has a key that is a number', Object.assign({}, entry1, { key: 5 }));

  // ================================================================ a log that publishes the key
  const authPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keyId = kd.b64u(crypto.getRandomValues(new Uint8Array(16)));
  const disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
  const t0 = Date.now(), iso = (ms) => new Date(t0 + ms).toISOString();
  const mkInception = async (extraState, authorityKeys, threshold, signers) => {
    const e = { v: 1, type: 'inception', seq: 0, prev: null, time: iso(0), state: Object.assign({
      authority: { threshold: threshold || 1, keys: authorityKeys || [{ id: keyId, jwk: await pubOf(authPair), rpId: 'keoapnoighmdpncpbfffhcdgdjgjmpdn', kind: 'platform', addedAt: iso(0) }] },
      next: null, recovery: { guardians: [], threshold: 2, delayDays: 3 }, discovery: { key: disc.publicZ32, version: 1 }, services: [], claims: { handles: [] }, revoked: [] }, extraState || {}) };
    const H = await kd.eventHash(e);
    return { inception: e, sigs: { discovery: kd.b64u(await subtle.sign({ name: 'Ed25519' }, disc.privateKey, H)),
      authority: signers ? await signers(H) : [Object.assign({ keyId }, await makeAssertion(authPair.privateKey, H))] } };
  };
  const base = await mkInception();
  const did = (await kd.verifyInception(base)).did;
  const sign = async (e, signers) => { const H = await kd.eventHash(e); return { event: e, sigs: { authority: await Promise.all((signers || [{ keyId, pair: authPair }]).map(async (s) => Object.assign({ keyId: s.keyId }, await makeAssertion(s.pair.privateKey, H)))) } }; };
  const logOf = (events, b) => ({ inception: (b || base).inception, sigs: (b || base).sigs, events });

  ok('an identity with no mail key verifies as before, with an empty history and no current key', await (async () => { const r = await kd.verifyLog(logOf([])); return r.ok && r.state.encryption === undefined && Array.isArray(r.state.encryptionHistory) && r.state.encryptionHistory.length === 0; })());

  const ev1 = await kd.setEncryptionKeyEvent(base.inception, entry1, iso(1000));
  ok('the event follows the inception and carries the entry as `set`', ev1.type === 'set-encryption-key' && ev1.seq === 1 && ev1.prev === kd.b64u(await kd.eventHash(base.inception)) && ev1.set === entry1);
  const se1 = await sign(ev1);
  let r = await kd.verifyLog(logOf([se1]), did);
  ok('a signed event publishes the key: verifyLog keeps it as the current key and as history', r.ok === true && r.state && r.state.encryption && r.state.encryption.key === entry1.key && r.state.encryptionHistory.length === 1 && r.seq === 1 && r.did === did, JSON.stringify(r).slice(0, 300));
  ok('the DID is unchanged by the event', r.did === did);
  ok('the state is a copy: changing it does not change the log', (() => { r.state.encryption.key = 'x'; return se1.event.set.key === entry1.key; })());
  const ev2 = await kd.setEncryptionKeyEvent(ev1, entry2, iso(2000)), se2 = await sign(ev2);
  r = await kd.verifyLog(logOf([se1, se2]));
  ok('a second version replaces the current key and both stay in the history, oldest first', r.ok && r.state && r.state.encryption && r.state.encryption.version === 2 && r.state.encryptionHistory.map((x) => x.version).join() === '1,2' && r.state.encryptionHistory[0].key === entry1.key, JSON.stringify(r).slice(0, 200));

  const badLog = async (name, events, at, b) => { const x = await kd.verifyLog(logOf(events, b)); ok(name, x.ok === false && (at === undefined || x.failedAt === at), JSON.stringify(x).slice(0, 220)); };
  const tamper = (s, f) => { const c = JSON.parse(JSON.stringify(s)); f(c); return c; };
  await badLog('an event nobody signed is refused', [{ event: ev1, sigs: { authority: [] } }], 1);
  await badLog('an event signed by a stranger is refused', [await sign(ev1, [{ keyId, pair: await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) }])], 1);
  await badLog('changing the key after signing is refused', [tamper(se1, (c) => { c.event.set.key = entry2.key; })], 1);
  await badLog('changing the version after signing is refused', [tamper(se1, (c) => { c.event.set.version = 2; })], 1);
  await badLog('a first key that claims version 2 is refused', [await sign(await kd.setEncryptionKeyEvent(base.inception, entry2, iso(1000)))], 1);
  await badLog('a version that repeats the last is refused', [se1, await sign(await kd.setEncryptionKeyEvent(ev1, entry1, iso(2000)))], 2);
  await badLog('a version that skips one is refused', [se1, await sign(await kd.setEncryptionKeyEvent(ev1, await mk.entryFor(secret, 3), iso(2000)))], 2);
  await badLog('a version that goes backwards is refused', [se1, se2, await sign(await kd.setEncryptionKeyEvent(ev2, entry1, iso(3000)))], 3);
  await badLog('a key of the wrong size is refused', [await sign(await kd.setEncryptionKeyEvent(base.inception, Object.assign({}, entry1, { key: kd.b64u(new Uint8Array(1215)) }), iso(1000)))], 1);
  await badLog('another scheme is refused', [await sign(await kd.setEncryptionKeyEvent(base.inception, Object.assign({}, entry1, { alg: 'ml-kem-768' }), iso(1000)))], 1);
  await badLog('an event with no `set` is refused', [await sign(Object.assign({}, ev1, { set: undefined }))], 1);
  await badLog('an event that also adds a device is refused', [await sign(Object.assign({}, ev1, { add: { device: { id: 'x', jwk: await pubOf(authPair), addedAt: iso(0) } } }))], 1);
  await badLog('an event that also removes is refused', [await sign(Object.assign({}, ev1, { remove: { deviceId: 'x' } }))], 1);
  await badLog('a seq that does not follow is refused', [await sign(Object.assign({}, ev1, { seq: 2 }))], 1);
  await badLog('a prev that points elsewhere is refused', [await sign(Object.assign({}, ev1, { prev: kd.b64u(crypto.getRandomValues(new Uint8Array(32))) }))], 1);
  await badLog('an event dated before the inception beyond the allowance is refused (the log may not go back in time)', [await sign(await kd.setEncryptionKeyEvent(base.inception, entry1, iso(-60 * 60 * 1000)))], 1);
  {
    const keys = [];
    const v5 = [];
    let prev = ev2, list = [se1, se2];
    for (let v = 3; v <= kd.ENCRYPTION_VERSIONS_MAX; v++) { const e = await kd.setEncryptionKeyEvent(prev, await mk.entryFor(secret, v), iso(v * 1000)); list.push(await sign(e)); prev = e; }
    const full = await kd.verifyLog(logOf(list));
    ok('the highest version the log allows (' + kd.ENCRYPTION_VERSIONS_MAX + ') is accepted', full.ok && full.state && full.state.encryption && full.state.encryption.version === kd.ENCRYPTION_VERSIONS_MAX && full.state.encryptionHistory.length === kd.ENCRYPTION_VERSIONS_MAX, JSON.stringify(full).slice(0, 200));
    const over = await sign(await kd.setEncryptionKeyEvent(prev, Object.assign({}, entry1, { version: kd.ENCRYPTION_VERSIONS_MAX + 1 }), iso(99000)));
    await badLog('one more than that is refused', list.concat([over]), list.length + 1);
  }

  // an identity that needs two authority keys: one key signing twice is not enough
  {
    const k2 = { keyId: kd.b64u(crypto.getRandomValues(new Uint8Array(16))), pair: await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) };
    const keys = [{ id: keyId, jwk: await pubOf(authPair), rpId: 'a', kind: 'platform', addedAt: iso(0) }, { id: k2.keyId, jwk: await pubOf(k2.pair), rpId: 'a', kind: 'platform', addedAt: iso(0) }];
    const two = await mkInception({}, keys, 2, async (H) => [Object.assign({ keyId }, await makeAssertion(authPair.privateKey, H)), Object.assign({ keyId: k2.keyId }, await makeAssertion(k2.pair.privateKey, H))]);
    const e = await kd.setEncryptionKeyEvent(two.inception, entry1, iso(1000));
    await badLog('with a threshold of two, one key signing twice does not publish a mail key', [await sign(e, [{ keyId, pair: authPair }, { keyId, pair: authPair }])], 1, two);
    const okTwo = await kd.verifyLog(logOf([await sign(e, [{ keyId, pair: authPair }, k2])], two));
    ok('with a threshold of two, two different keys do', okTwo.ok === true && okTwo.state && okTwo.state.encryption && okTwo.state.encryption.key === entry1.key, JSON.stringify(okTwo).slice(0, 160));
  }

  // a phone-held identity: the raw signature must be made for the purpose set-encryption-key
  {
    const ph = { keyId: kd.b64u(crypto.getRandomValues(new Uint8Array(16))), pair: await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) };
    const phoneKeys = [{ id: ph.keyId, jwk: await pubOf(ph.pair), kind: 'phone', addedAt: iso(0) }];
    const pb = await mkInception({}, phoneKeys, 1, async (H) => [await phoneSign(ph.keyId, ph.pair, 'inception', H)]);
    const e = await kd.setEncryptionKeyEvent(pb.inception, entry1, iso(1000)), He = await kd.eventHash(e);
    const withSig = async (purpose) => ({ event: e, sigs: { authority: [await phoneSign(ph.keyId, ph.pair, purpose, He)] } });
    ok('a phone key can publish the mail key with a signature made for that purpose', (await kd.verifyLog(logOf([await withSig('set-encryption-key')], pb))).ok === true);
    await badLog('a phone signature made for another purpose (add-device) cannot be replayed for it', [await withSig('add-device')], 1, pb);
    await badLog('a phone signature made for removing a device cannot be replayed for it', [await withSig('remove-device')], 1, pb);
  }

  // the first key in the inception itself
  {
    const withKey = await mkInception({ encryption: entry1 });
    const vi = await kd.verifyInception(withKey);
    ok('an inception can carry the first mail key (version 1) and still verifies', vi.ok === true, JSON.stringify(vi));
    ok('a DID that carries a mail key is not the DID the same identity would have without one (the key is part of what the DID hashes)', vi.did !== did);
    const lg = await kd.verifyLog(logOf([], withKey));
    ok('verifyLog reports it as the current key and the first of the history', lg.ok && lg.state && lg.state.encryption && lg.state.encryption.key === entry1.key && lg.state.encryptionHistory.length === 1);
    const e2 = await kd.setEncryptionKeyEvent(withKey.inception, entry2, iso(1000));
    const l2 = await kd.verifyLog(logOf([await sign(e2)], withKey));
    ok('then an event can publish version 2', l2.ok && l2.state && l2.state.encryption && l2.state.encryption.version === 2 && l2.state.encryptionHistory.length === 2);
    const l1 = await kd.verifyLog(logOf([await sign(await kd.setEncryptionKeyEvent(withKey.inception, entry1, iso(1000)))], withKey));
    ok('but not version 1 again', l1.ok === false && l1.failedAt === 1);
    ok('an inception key that claims version 2 is refused', (await kd.verifyInception(await mkInception({ encryption: entry2 }))).ok === false);
    ok('an inception key of the wrong size is refused', (await kd.verifyInception(await mkInception({ encryption: Object.assign({}, entry1, { key: 'AAAA' }) }))).ok === false);
    ok('an inception key with an unknown member is refused', (await kd.verifyInception(await mkInception({ encryption: Object.assign({}, entry1, { x: 1 }) }))).ok === false);
  }

  // what compareLogs and listedKeys make of the new event (they must not misread it)
  {
    const a = logOf([se1]), b = logOf([se1, se2]);
    ok('compareLogs sees a log with the new event as an extension of the shorter one, and a different key at the same place as a fork',
      kd.compareLogs(a, b).status === 'extended' && kd.compareLogs(b, a).status === 'shorter' && kd.compareLogs(logOf([se1]), logOf([await sign(await kd.setEncryptionKeyEvent(base.inception, await mk.entryFor(await newSecret(), 1), iso(1000)))])).status === 'fork');
    ok('listedKeys is not changed by the new event', kd.listedKeys(b).length === 1);
  }

  // ================================================================ does this device's key match what the log publishes
  const good = await kd.verifyLog(logOf([se1, se2]));
  if (!good.ok || !good.state || !good.state.encryption) { ok('the two-version log verifies and has a current key (the rest of this file depends on it)', false, JSON.stringify(good).slice(0, 200)); console.log('\n' + passed + ' checks passed, ' + failed + ' FAILED'); return; }
  ok('matchesLog: the keys a log publishes are the ones this device derives', JSON.stringify(await mk.matchesLog(secret, good.state)) === JSON.stringify({ ok: true, versions: 2 }));
  ok('matchesLog: a second device with the same secret agrees', (await mk.matchesLog(device2, good.state)).ok === true);
  ok('matchesLog: no key published is fine (nothing to disagree with)', JSON.stringify(await mk.matchesLog(secret, (await kd.verifyLog(logOf([]))).state)) === JSON.stringify({ ok: true, versions: 0 }));
  {
    // somebody with authority over the identity publishes a key of their own for version 2
    const theirs = { alg: 'x-wing', version: 2, key: kd.b64u(xw.keygen(crypto.getRandomValues(new Uint8Array(32))).publicKey) };
    const swapped = await kd.verifyLog(logOf([se1, await sign(await kd.setEncryptionKeyEvent(ev1, theirs, iso(2000)))]));
    const m = await mk.matchesLog(secret, swapped.state);
    ok('matchesLog: a published key this device did not make is reported, with its version', swapped.ok && m.ok === false && m.version === 2 && /version 2/.test(m.error), JSON.stringify(m));
  }

  // ================================================================ sealing
  const me = { did, encryption: good.state.encryptionHistory[0] };                       // version 1
  const msg = enc.encode('Meet at the library at six. Bring the blue folder.');
  const env = await mk.seal({ did, encryption: good.state.encryption }, msg);               // version 2 (the latest)
  ok('a sealed message is an envelope with the suite and key version in `enc` and nothing else of the content outside', mk.envelopeError(env) === null && env.enc.suite === mk.SUITE && env.enc.ver === 2 && env.to === did && Object.keys(env).sort().join() === 'body,enc,to,v');
  ok('the outside holds no piece of the plaintext, in any common encoding', (() => { const j = JSON.stringify(env); return !j.includes('library') && !j.includes(Buffer.from('library').toString('base64')) && !j.includes(kd.b64u(enc.encode('library'))) && !j.includes(hex(enc.encode('library'))); })());
  ok('the body is the message length plus a 16-byte tag, and the key-exchange part is 1120 bytes', kd.unb64u(env.body).length === msg.length + 16 && kd.unb64u(env.enc.kem).length === 1120);
  const ctx = { accountSecretKey: device2, did, state: good.state };                          // the OTHER device opens it
  const code = (e, c) => throwsCode(() => mk.open(e, c));
  const opens = async (e, c, want) => { try { return Buffer.from(await mk.open(e, c)).equals(Buffer.from(want)); } catch (err) { return false; } };
  const flipb = (s, i) => kd.b64u(((u) => { u[i] ^= 1; return u; })(Uint8Array.from(kd.unb64u(s))));
  ok('the identity opens it, on a device that never saw the sealing', await opens(env, ctx, msg));
  ok('the same message sealed twice looks different on the outside (a fresh exchange each time)', (await mk.seal({ did, encryption: good.state.encryption }, msg)).enc.kem !== env.enc.kem);
  const env1 = await mk.seal({ did, encryption: me.encryption }, msg);
  ok('mail sealed to the first key is still opened after a second key is published', env1.enc.ver === 1 && await opens(env1, ctx, msg));
  ok('an empty message round-trips', await opens(await mk.seal({ did, encryption: me.encryption }, new Uint8Array(0)), ctx, new Uint8Array(0)));
  const big = new Uint8Array(crypto_.randomBytes(mk.MAX_PLAINTEXT));
  ok('the largest allowed message round-trips', await opens(await mk.seal({ did, encryption: me.encryption }, big), ctx, big));
  ok('one byte more is refused when sealing', (await throwsCode(() => mk.seal({ did, encryption: me.encryption }, new Uint8Array(mk.MAX_PLAINTEXT + 1)))) === 'too-big');

  {
    // THE WRITTEN FORMAT, implemented a second time with Node's own crypto (no keo code): opening what seal made, and sealing what open must open.
    const canonical = (header) => kd.canonicalJson(header);
    const info = (suite, to, ver) => Buffer.from('keo/mail/seal/v1\u0000' + suite + '\u0000' + to + '\u0000' + String(ver));
    const byHand = {
      open: async (e, seed) => {
        const ss = Buffer.from(xw.decapsulate(kd.unb64u(e.enc.kem), xw.keygen(seed).secretKey));
        const okm = Buffer.from(crypto_.hkdfSync('sha256', ss, Buffer.alloc(0), info('keo-mail-xwing-1', e.to, e.enc.ver), 44));
        const body = Buffer.from(kd.unb64u(e.body)), d = crypto_.createDecipheriv('aes-256-gcm', okm.subarray(0, 32), okm.subarray(32, 44));
        d.setAAD(Buffer.from(canonical({ v: e.v, to: e.to, enc: e.enc }))); d.setAuthTag(body.subarray(body.length - 16));
        return Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()]);
      },
      seal: async (to, entry, plain) => {
        const out = xw.encapsulate(kd.unb64u(entry.key)), header = { v: 1, to: to, enc: { suite: 'keo-mail-xwing-1', ver: entry.version, kem: kd.b64u(out.cipherText) } };
        const okm = Buffer.from(crypto_.hkdfSync('sha256', Buffer.from(out.sharedSecret), Buffer.alloc(0), info('keo-mail-xwing-1', to, entry.version), 44));
        const c = crypto_.createCipheriv('aes-256-gcm', okm.subarray(0, 32), okm.subarray(32, 44)); c.setAAD(Buffer.from(canonical(header)));
        const ct = Buffer.concat([c.update(Buffer.from(plain)), c.final()]);
        return Object.assign({}, header, { body: kd.b64u(Buffer.concat([ct, c.getAuthTag()])) });
      },
    };
    const handOpens = async (e, ver) => { try { return (await byHand.open(e, await kd.mailSeed(secret, ver))).equals(Buffer.from(msg)); } catch (err) { return false; } };
    ok('an envelope made by this code opens with an independent implementation of the written format (version 2 and version 1)', (await handOpens(env, 2)) && (await handOpens(env1, 1)));
    ok('an envelope made by the independent implementation opens with this code', await opens(await byHand.seal(did, good.state.encryption, msg), ctx, msg));
    ok('and so does one made for the first key version', await opens(await byHand.seal(did, good.state.encryptionHistory[0], msg), ctx, msg));
  }
  {
    const alt = (s0) => s0.slice(0, -1) + 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(s0.slice(-1)) ^ 1];
    const envOdd = await mk.seal({ did, encryption: good.state.encryption }, msg.slice(0, 49));      // 49 + 16 bytes: not a multiple of 3, so the last character has spare bits
    ok('a body spelled another way (stray bits in its last character) is refused as not an envelope, though it decodes to the same bytes', (await code(Object.assign({}, envOdd, { body: alt(envOdd.body) }), ctx)) === 'shape' && Buffer.from(kd.unb64u(alt(envOdd.body))).equals(Buffer.from(kd.unb64u(envOdd.body))) && await opens(envOdd, ctx, msg.slice(0, 49)));
    ok('so is a key-exchange part spelled another way', (await code(Object.assign({}, env, { enc: Object.assign({}, env.enc, { kem: alt(env.enc.kem) }) }), ctx)) === 'shape' && Buffer.from(kd.unb64u(alt(env.enc.kem))).equals(Buffer.from(kd.unb64u(env.enc.kem))));
  }
  ok('a body altered by one bit does not open', (await code(Object.assign({}, env, { body: flipb(env.body, 3) }), ctx)) === 'damaged');
  ok('a tag altered by one bit does not open', (await code(Object.assign({}, env, { body: flipb(env.body, kd.unb64u(env.body).length - 1) }), ctx)) === 'damaged');
  ok('a key-exchange part altered by one bit does not open', (await code(Object.assign({}, env, { enc: Object.assign({}, env.enc, { kem: flipb(env.enc.kem, 500) }) }), ctx)) === 'damaged');
  ok('the same envelope claimed for the other key version is refused (the version is in the key schedule and the data it protects)', (await code(Object.assign({}, env, { enc: Object.assign({}, env.enc, { ver: 1 }) }), ctx)) === 'damaged');
  {
    // an envelope for someone else, re-addressed to this identity: the recipient is part of the key schedule and of the data it protects
    const other = await newSecret(), otherKp = await mk.entryFor(other, 1);
    const otherDid = 'did:keo:' + 'y'.repeat(52) + ':' + 'A'.repeat(43);
    const forOther = await mk.seal({ did: otherDid, encryption: otherKp }, msg);
    ok('an envelope for another identity is refused as not for this one', (await code(forOther, ctx)) === 'not-for-me');
    ok('re-addressing it to this identity does not make it open', (await code(Object.assign({}, forOther, { to: did }), ctx)) === 'damaged' || (await code(Object.assign({}, forOther, { to: did }), ctx)) === 'unknown-version' || (await code(Object.assign({}, forOther, { to: did }), ctx)) === 'key-mismatch');
    const forMeButWrongKey = await mk.seal({ did, encryption: otherKp }, msg);       // sealed to a key that is NOT the one this identity publishes
    ok('a message sealed to a key this identity never published does not open (it is sealed to somebody else\'s key)', (await code(forMeButWrongKey, ctx)) === 'damaged', await code(forMeButWrongKey, ctx));
  }
  ok('an envelope with a version the log never published is refused as unknown', (await code(Object.assign({}, env, { enc: Object.assign({}, env.enc, { ver: 4 }) }), ctx)) === 'unknown-version');
  ok('a device whose account secret is another one finds the published key is not its own', (await code(env, Object.assign({}, ctx, { accountSecretKey: await newSecret() }))) === 'key-mismatch');
  ok('an envelope whose key-exchange part has the low-order X25519 point is "damaged", not a crash', await (async () => { const k = kd.unb64u(env.enc.kem); k.fill(0, 1088); return (await code(Object.assign({}, env, { enc: Object.assign({}, env.enc, { kem: kd.b64u(k) }) }), ctx)) === 'damaged'; })());
  for (const [name, mut] of [
    ['an extra member', (e) => Object.assign({}, e, { x: 1 })], ['a version it does not know', (e) => Object.assign({}, e, { v: 2 })], ['no recipient', (e) => Object.assign({}, e, { to: undefined })],
    ['a recipient that is not a DID', (e) => Object.assign({}, e, { to: 'bob' })], ['another suite', (e) => Object.assign({}, e, { enc: Object.assign({}, e.enc, { suite: 'other' }) })],
    ['a short key-exchange part', (e) => Object.assign({}, e, { enc: Object.assign({}, e.enc, { kem: kd.b64u(new Uint8Array(1119)) }) })], ['a body shorter than a tag', (e) => Object.assign({}, e, { body: kd.b64u(new Uint8Array(15)) })],
    ['a body that is not base64url', (e) => Object.assign({}, e, { body: 'a b' })], ['an enc with an extra member', (e) => Object.assign({}, e, { enc: Object.assign({}, e.enc, { z: 1 }) })], ['a version 0', (e) => Object.assign({}, e, { enc: Object.assign({}, e.enc, { ver: 0 }) })],
  ]) ok('an envelope with ' + name + ' is refused as not an envelope', (await code(mut(env), ctx)) === 'shape');
  ok('null, a string and a list are refused as not an envelope', (await code(null, ctx)) === 'shape' && (await code('x', ctx)) === 'shape' && (await code([], ctx)) === 'shape');
  ok('sealing to an identity with no published key says so', (await throwsCode(() => mk.seal({ did, encryption: undefined }, msg))) === 'no-key');
  ok('sealing to a key entry of the wrong size says it is bad', (await throwsCode(() => mk.seal({ did, encryption: Object.assign({}, entry1, { key: 'AAAA' }) }, msg))) === 'bad-key');
  ok('sealing to a key of the right size that is not a key says it is bad', (await throwsCode(() => mk.seal({ did, encryption: Object.assign({}, entry1, { key: kd.b64u(new Uint8Array(1216).fill(255)) }) }, msg))) === 'bad-key');
  ok('sealing to something that is not a DID is refused', (await throwsCode(() => mk.seal({ did: 'bob', encryption: entry1 }, msg))) === 'recipient');
  ok('sealing text instead of bytes is refused', (await throwsCode(() => mk.seal({ did, encryption: entry1 }, 'hello'))) === 'input');

  // ================================================================ secrets are overwritten when the work is done
  {
    // A second copy of keo-mailkey.js is loaded with a library that records every buffer that held a secret (the seed, the secret key, the shared
    // secret), so the test can look at them afterwards. This shows the buffers THIS file holds are cleared; it says nothing of copies the engine made.
    const real = pq.xwing, held = [];
    const recording = { xwing: { lengths: real.lengths, encapsulate: real.encapsulate, keygen: (seed) => { const r = real.keygen(seed); held.push(['seed', seed], ['secret key', r.secretKey]); return r; },
      decapsulate: (c, k) => { const r = real.decapsulate(c, k); held.push(['shared secret', r]); return r; } } };
    const src = fs.readFileSync(path.join(__dirname, '..', 'shell', 'keo-mailkey.js'), 'utf8');
    const mod = { exports: {} };
    new Function('require', 'module', 'globalThis', src)((f) => (f === './keo-did.js' ? kd : recording), mod, globalThis);
    const mk2 = mod.exports;
    try {
      await mk2.open(env, ctx);
      const afterOpen = held.map(([n, b]) => [n, b.every((x) => x === 0)]);
      ok('after opening a message, the seed, the secret key and the shared secret this file held are all zeros again', afterOpen.length >= 3 && afterOpen.every(([, z]) => z), JSON.stringify(afterOpen));
      held.length = 0;
      await throwsCode(() => mk2.open(Object.assign({}, env, { body: flipb(env.body, 3) }), ctx));
      ok('and the same when the message does not open', held.length >= 3 && held.every(([, b]) => b.every((x) => x === 0)));
      held.length = 0;
      await mk2.entryFor(secret, 1);
      ok('and after making the public entry for the log', held.length >= 2 && held.every(([, b]) => b.every((x) => x === 0)));
      held.length = 0;
      await mk2.matchesLog(secret, good.state);
      ok('and after comparing the published keys with the ones this device makes', held.length >= 4 && held.every(([, b]) => b.every((x) => x === 0)));
    } finally { /* nothing to restore: the first copy was never touched */ }
  }

  // ================================================================ the sizes a card has to hold (measured here, not assumed)
  {
    const size = (o) => Buffer.byteLength(JSON.stringify(o));
    ok('the public key as a log carries it is 1622 characters of base64url', entry1.key.length === 1622, String(entry1.key.length));
    const one = size(se1);
    console.log('     measured: one signed set-encryption-key event is ' + one + ' bytes of JSON (' + size(se1.event.set) + ' of it the key entry, ' + size(se1.sigs) + ' the signature); the inception with its signatures is ' + size({ inception: base.inception, sigs: base.sigs }) + ' bytes');
    console.log('     measured: an envelope for a 1 KB message is ' + size(await mk.seal({ did, encryption: entry1 }, new Uint8Array(1024))) + ' bytes of JSON');
    // a card writes the log inside a larger message and then in base64url (4 characters for 3 bytes); keo-hello.js caps the text at 24000 characters
    const logJson = (versions) => size({ inception: base.inception, sigs: base.sigs, events: [se1, se2].slice(0, versions) });
    const cardChars = (bytes) => Math.ceil(bytes * 4 / 3) + 'keocard1.'.length;
    console.log('     measured: a card carrying this one-device log with 0 / 1 / 2 key versions is about ' + cardChars(logJson(0)) + ' / ' + cardChars(logJson(1)) + ' / ' + cardChars(logJson(2)) + ' characters of the 24000 allowed, before the delegation and the hello it also holds');
    const full = cardChars(size({ inception: base.inception, sigs: base.sigs, events: Array.from({ length: kd.ENCRYPTION_VERSIONS_MAX }, () => se1) }));
    // an added second passkey with its device key: built and signed the way an add-authority event is (the old key and the new one each sign)
    const nk = { pair: await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']), id: kd.b64u(crypto.getRandomValues(new Uint8Array(16))) };
    const addEv = await kd.addAuthorityEvent(base.inception, { id: nk.id, jwk: await pubOf(nk.pair), rpId: 'keoapnoighmdpncpbfffhcdgdjgjmpdn', kind: 'platform', addedAt: iso(0) }, { id: kd.b64u(crypto.getRandomValues(new Uint8Array(32))), jwk: await pubOf(nk.pair), addedAt: iso(0) }, iso(500));
    const addSigned = await sign(addEv); addSigned.sigs.newKey = Object.assign({ keyId: nk.id }, await makeAssertion(nk.pair.privateKey, await kd.eventHash(addEv)));
    console.log('     measured: the same log with all ' + kd.ENCRYPTION_VERSIONS_MAX + ' key versions allowed is about ' + full + ' characters; one added device (a second passkey and its device key, signed by both) is ' + size(addSigned) + ' bytes of JSON, about ' + Math.ceil(size(addSigned) * 4 / 3) + ' more characters in a card');
    ok('a one-device log with every allowed key version fits a card with at least a third of the 24000 characters left for the delegation, the hello and further devices', full < 16000, String(full));
  }

  console.log('\n' + passed + ' checks passed' + (failed ? ', ' + failed + ' FAILED' : ''));
})().catch((e) => { console.error(e); process.exitCode = 1; });
