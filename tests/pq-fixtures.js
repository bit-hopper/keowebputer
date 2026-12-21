// Fixtures for tests/keo-pqverify-test.js and tests/keo-pqverify-wire-test.js: a person with a REAL identity log made with keo-did.js and keo-pq.js, in which a passkey
// is IMITATED (an ES256 key signs authenticatorData || SHA-256(clientDataJSON), as tests/keo-did-test.js does) and every other signature is the real one. A person can
// be made as a classical identity, as an identity that carries post-quantum keys from its inception, or as a classical one that later publishes `set-pq`. The same
// object builds the day-to-day objects: a delegation (certificate), a signed statement and a signed wiki edit, each with or without its post-quantum half.
// Test code only: nothing here is used by the shell. The post-quantum keys come from keo-pq.js (the library under test), and the SECOND implementation of the written
// format (tests/pq-byhand.js) is used by tests/keo-pq-test.js, not here.
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const kd = sh('keo-did.js'), pq = sh('keo-pq.js');
const subtle = globalThis.crypto.subtle, enc = new TextEncoder();
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const iso = (ms) => new Date(ms).toISOString();
const plain = (j) => ({ kty: j.kty, crv: j.crv, x: j.x, y: j.y });
const clone = (x) => JSON.parse(JSON.stringify(x));
const AUD = 'chrome-extension://keoapnoighmdpncpbfffhcdgdjgjmpdn';

function rawToDer(raw) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return Buffer.concat([Buffer.from([0x02, b.length]), b]); };
  const body = Buffer.concat([int(Buffer.from(raw.slice(0, 32))), int(Buffer.from(raw.slice(32)))]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}
async function assertion(privateKey, challengeBytes) {
  const authenticatorData = rnd(37);
  const clientDataJSON = enc.encode(JSON.stringify({ type: 'webauthn.get', challenge: kd.b64u(challengeBytes), origin: AUD, crossOrigin: false }));
  const input = Buffer.concat([Buffer.from(authenticatorData), Buffer.from(await kd.sha256(clientDataJSON))]);
  const raw = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, input));
  return { authenticatorData: kd.b64u(authenticatorData), clientDataJSON: kd.b64u(clientDataJSON), signature: kd.b64u(rawToDer(raw)) };
}
const p256 = async () => { const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); return { pair, jwk: plain(await subtle.exportKey('jwk', pair.publicKey)) }; };
const deviceIdOf = async (jwk) => kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(plain(jwk)))));

// opts: { pq: false | true (post-quantum keys in the inception), t0 }
async function makePerson(opts) {
  opts = opts || {};
  const t0 = opts.t0 || Date.now() - 3 * 3600 * 1000;
  const secret = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);
  const auth = await p256(), keyId = kd.b64u(rnd(16));
  const disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
  const d0 = await p256(); d0.id = await deviceIdOf(d0.jwk);
  const P = { secret, auth, keyId, t0, devices: [d0], events: [], clock: t0, pqVersion: 0, auths: {}, devPq: {} };
  const devEntry = { id: d0.id, jwk: d0.jwk, addedAt: iso(t0) };
  const state = { authority: { threshold: 1, keys: [{ id: keyId, jwk: auth.jwk, rpId: 'keoapnoighmdpncpbfffhcdgdjgjmpdn', kind: 'platform', addedAt: iso(t0) }] },
    devices: [devEntry], next: null, recovery: { guardians: [], threshold: 2, delayDays: 3 }, discovery: { key: disc.publicZ32, version: 1 }, services: [], claims: { handles: [] }, revoked: [] };
  let apair = null;
  if (opts.pq) {
    apair = await pq.authorityKeyPair(secret, 1); P.auths[1] = apair; P.pqVersion = 1;
    const dp = await pq.deviceKeyPair(secret, 1, d0.id); P.devPq[d0.id + '@1'] = dp;
    devEntry.pq = await pq.commitment(dp.publicKey);
    state.pq = { v: 1, alg: pq.ALG, version: 1, key: kd.b64u(apair.publicKey) };
  }
  const inception = { v: 1, type: 'inception', seq: 0, prev: null, time: iso(t0), state };
  const H = await kd.eventHash(inception);
  const sigs = { discovery: kd.b64u(await subtle.sign({ name: 'Ed25519' }, disc.privateKey, H)), authority: [Object.assign({ keyId }, await assertion(auth.pair.privateKey, H))] };
  if (opts.pq) sigs.pq = pq.authoritySig('inception', H, apair, 1);
  P.inception = inception; P.sigs = sigs;
  P.did = (await kd.verifyInception({ inception, sigs })).did;
  bind(P);
  return P;
}

function bind(P) {
  P.last = () => (P.events.length ? P.events[P.events.length - 1].event : P.inception);
  P.tick = () => iso(P.clock += 1000);
  P.log = (withHead) => { const l = clone({ inception: P.inception, sigs: P.sigs, events: P.events }); if (withHead !== false && P.pqHead) l.pqHead = clone(P.pqHead); return l; };
  // append an event signed by the passkey (as many as asked: `sigs` replaces the default signature list, `extra` adds members to the event's sigs)
  P.push = async (e, o) => {
    o = o || {};
    const H = await kd.eventHash(e), sigs = { authority: o.authority || [Object.assign({ keyId: P.keyId }, await assertion(P.auth.pair.privateKey, H))] };
    Object.assign(sigs, o.sigs || {});
    P.events.push({ event: e, sigs });
    return e;
  };
  // a device key, derived post-quantum key and all. `pqMode`: 'auto' (carry a commitment when the identity has post-quantum keys), 'none' (carry none), 'junk' (carry a commitment that is not one)
  P.addDevice = async (o) => {
    o = o || {};
    const d = await p256(); d.id = await deviceIdOf(d.jwk);
    const entry = { id: d.id, jwk: d.jwk, addedAt: P.tick() };
    const mode = o.pqMode || 'auto';
    if (P.pqVersion > 0 && mode === 'auto') { const dp = await pq.deviceKeyPair(P.secret, P.pqVersion, d.id); P.devPq[d.id + '@' + P.pqVersion] = dp; entry.pq = await pq.commitment(dp.publicKey); }
    else if (mode === 'junk') entry.pq = 'AAAA';
    else if (mode === 'extra') entry.pq = kd.b64u(rnd(32));      // a classical identity: an extra member the verifier must ignore
    const e = await kd.addDeviceEvent(P.last(), entry, entry.addedAt);
    await P.push(e);
    P.devices.push(d);
    return d;
  };
  P.removeDevice = async (d) => { await P.push(await kd.removeDeviceEvent(P.last(), d.id, P.tick())); P.devices = P.devices.filter((x) => x !== d); };
  // the key pair of version v for a device (derived on demand, so a test can sign with a device the log lists, or with one it does not)
  P.devicePair = async (d, version) => { const k = d.id + '@' + version; if (!P.devPq[k]) P.devPq[k] = await pq.deviceKeyPair(P.secret, version, d.id); return P.devPq[k]; };
  P.authorityPair = async (version) => { if (!P.auths[version]) P.auths[version] = await pq.authorityKeyPair(P.secret, version); return P.auths[version]; };
  // `set-pq` for the devices the log lists now. o: { version (default: the next), devices (replace the list), proofs ('both' default, or an object to replace `sigs`), mutate (a function over the event) }
  P.setPq = async (o) => {
    o = o || {};
    const version = o.version || P.pqVersion + 1, pair = await P.authorityPair(version);
    const listed = (await P.folded()).state.devices.map((x) => ({ id: x.id, publicKey: null }));
    for (const x of listed) x.publicKey = (await P.devicePair({ id: x.id }, version)).publicKey;
    const entry = await pq.setPqEntry(pair.publicKey, version, o.devices || listed);
    const e = await pq.setPqEvent(P.last(), entry, P.tick());
    if (o.mutate) o.mutate(e);
    const H = await kd.eventHash(e), sigs = o.proofs || pq.setPqSigs(H, pair, version, version > 1 ? await P.authorityPair(version - 1) : null, version - 1);
    await P.push(e, { sigs });
    P.pqVersion = version;
    return e;
  };
  P.folded = async () => { const v = await kd.verifyLog(P.log(false), P.did); if (!v.ok) throw new Error('the test identity does not verify: ' + v.error); return v; };
  // the attestation of the log's end, made by the authority key of `version` (default: the current)
  P.attest = async (version) => {
    version = version || P.pqVersion;
    const last = P.last(), seq = P.events.length ? last.seq : 0;
    P.pqHead = pq.makeHead(P.did, seq, await kd.eventHash(last), await P.authorityPair(version), version);
    return P.pqHead;
  };
  // a delegation for device `d`: o { via ('inception'|'log'), pq (false: leave the post-quantum signature out; 'other': sign with a key that is not the identity's), pqVersion, mutateBefore (over the
  // certificate after the pq member is added, before the passkey signs), mutateAfter (after the passkey signed), ttl, aud, now }
  P.cert = async (d, o) => {
    o = o || {};
    const now = o.now || Date.now();
    let cert = { v: 1, did: P.did, devicePubKeyJwk: d.jwk, issuedAt: iso(now), exp: iso(now + (o.ttl || 12 * 3600e3)), aud: o.aud || AUD, scope: ['world:read', 'world:write', 'sign'], authorityKeyId: P.keyId };
    if (o.via) cert = Object.assign({ via: o.via }, cert);
    const version = o.pqVersion || P.pqVersion;
    if (version > 0 && o.pq !== false && !o.via) {
      const pair = o.pq === 'other' ? await pq.authorityKeyPair(await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']), 1) : await P.authorityPair(version);
      cert.pq = await pq.makeCertPq(cert, pair, version);
    }
    if (o.mutateBefore) o.mutateBefore(cert);
    // the passkey signs the certificate as it stands (post-quantum member included); a `via` certificate carries an assertion nobody checks, so any will do
    cert.assertion = await assertion(P.auth.pair.privateKey, await kd.eventHash(cert));
    if (o.mutateAfter) o.mutateAfter(cert);
    return cert;
  };
  // the device's signature over canonical JSON of `hello`, as keo-hello.js signedBytes. o { pq (false: none), pqVersion, pqPurpose, pqFor (a device whose derived key signs instead), pqBytes }
  P.sign = async (d, hello, o) => {
    o = o || {};
    const bytes = enc.encode(kd.canonicalJson(hello));
    const msg = { hello, sig: kd.b64u(new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, d.pair.privateKey, bytes))) };
    const version = o.pqVersion || P.pqVersion;
    if (version > 0 && o.pq !== false) msg.pq = pq.deviceSig(o.pqPurpose || 'statement', o.pqBytes || bytes, await P.devicePair(o.pqFor || d, version), version);
    return msg;
  };
  // the signed bytes of a wiki edit and the envelope with its post-quantum half
  P.signWiki = async (d, env, o) => {
    o = o || {};
    const bytes = enc.encode(kd.canonicalJson(env.event)), version = o.pqVersion || P.pqVersion;
    if (version > 0 && o.pq !== false) env.pq = pq.deviceSig(o.pqPurpose || 'wiki', bytes, await P.devicePair(o.pqFor || d, version), version);
    return env;
  };
  P.point = async () => { const last = P.last(); return { seq: P.events.length, head: kd.b64u(await kd.eventHash(last)) }; };
  P.signer = (d) => async (bytes) => kd.b64u(new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, d.pair.privateKey, bytes)));
  return P;
}

module.exports = { makePerson, assertion, p256, deviceIdOf, plain, clone, iso, rnd, AUD };
