// Shared by tests/keo-backup-test.js and tests/keo-backup-wire-test.js: identities made in Node the way keo-identity.js create makes them, with an imitated
// passkey (an ES256 key that signs authenticatorData || SHA-256(clientDataJSON), as tests/keo-did-test.js does), a real log made with shell/keo-did.js and a
// real AES-KW wrap of the account secret under a random key. NOT a record a browser made: the wire test makes those.
const path = require('path');
const kd = require(path.join(__dirname, '..', 'shell', 'keo-did.js'));
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const clone = (x) => JSON.parse(JSON.stringify(x));
function rawToDer(raw) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return Buffer.concat([Buffer.from([0x02, b.length]), b]); };
  const body = Buffer.concat([int(Buffer.from(raw.slice(0, 32))), int(Buffer.from(raw.slice(32)))]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}
async function makeAssertion(privateKey, challengeBytes) {
  const authenticatorData = crypto.getRandomValues(new Uint8Array(37));
  const clientDataJSON = enc.encode(JSON.stringify({ type: 'webauthn.get', challenge: kd.b64u(challengeBytes), origin: 'chrome-extension://test' }));
  const input = Buffer.concat([Buffer.from(authenticatorData), Buffer.from(await kd.sha256(clientDataJSON))]);
  const raw = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, input));
  return { authenticatorData: kd.b64u(authenticatorData), clientDataJSON: kd.b64u(clientDataJSON), signature: kd.b64u(rawToDer(raw)) };
}
const rawMsg = (purpose, h) => Buffer.concat([Buffer.from('keo/authority/v1'), Buffer.from([0]), Buffer.from(purpose), Buffer.from([0]), Buffer.from(h)]);
const phoneSign = async (keyId, pair, purpose, h) => ({ keyId, scheme: 'p256-raw', signature: kd.b64u(new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, rawMsg(purpose, h)))) });
const pubOf = async (pair) => { const j = await subtle.exportKey('jwk', pair.publicKey); return { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; };
const newPair = () => subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const NOW = '2026-12-01T10:00:00.000Z';

// An identity the way keo-identity.js create makes one, in Node: returns the record as the shell keeps it (without the two CryptoKeys that cannot be
// written down, which the file must never carry; fake ones are put in by the test where it checks that).
async function makeIdentity(opts) {
  opts = opts || {};
  const secret = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);
  const disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
  const kind = opts.kind || 'platform', rpId = opts.rpId || 'chrome-extension://test';
  const passkeys = [];
  for (let i = 0; i < (opts.keys || 1); i++) { const pair = await newPair(); passkeys.push({ pair, id: (i === 0 && opts.firstKeyId) || kd.b64u(crypto.getRandomValues(new Uint8Array(32))), jwk: await pubOf(pair) }); }
  const devPair = await newPair(), devJwk = await pubOf(devPair);
  const inception = { v: 1, type: 'inception', seq: 0, prev: null, time: NOW, state: {
    authority: { threshold: opts.threshold || 1, keys: passkeys.map((p) => ({ id: p.id, jwk: p.jwk, rpId, kind, addedAt: NOW })) },
    next: null, devices: [{ id: kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(devJwk)))), jwk: devJwk, addedAt: NOW }],
    recovery: { guardians: [], threshold: 2, delayDays: 3 }, discovery: { key: disc.publicZ32, version: 1 }, services: [], claims: { handles: [] }, revoked: [] } };
  const H = await kd.eventHash(inception);
  const sign = (p, purpose, h) => kind === 'phone' ? phoneSign(p.id, p.pair, purpose, h) : makeAssertion(p.pair.privateKey, h).then((a) => Object.assign({ keyId: p.id }, a));
  const sigs = { discovery: kd.b64u(new Uint8Array(await subtle.sign({ name: 'Ed25519' }, disc.privateKey, H))), authority: [] };
  for (const p of passkeys.slice(0, opts.threshold || 1)) sigs.authority.push(await sign(p, 'inception', H));
  const kek = await subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'AES-KW', false, ['wrapKey']);
  const wrapped = await subtle.wrapKey('raw', secret, kek, 'AES-KW');
  const check = kd.b64u(new Uint8Array(await subtle.sign('HMAC', secret, enc.encode('keo/check'))));
  const rec = { did: kd.didFor(disc.publicZ32, kd.b64u(H)), label: opts.label || 'Alice laptop', createdAt: NOW, rpId, credentialId: passkeys[0].id,
    inception, sigs, events: [], wrappedAccountSecret: kd.b64u(new Uint8Array(wrapped)), check };
  rec.__passkeys = passkeys; rec.__sign = sign;             // test-only handles, never part of a record
  return rec;
}
// adds an add-device event signed by the passkey; returns the new events list
async function withDeviceEvent(rec, time) {
  const pair = await newPair(), jwk = await pubOf(pair);
  const prev = rec.events.length ? rec.events[rec.events.length - 1].event : rec.inception;
  const ev = await kd.addDeviceEvent(prev, { id: kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(jwk)))), jwk, addedAt: time }, time);
  const sig = await rec.__sign(rec.__passkeys[0], 'add-device', await kd.eventHash(ev));
  return rec.events.concat([{ event: ev, sigs: { authority: [sig] } }]);
}
const strip = (rec) => { const r = clone(Object.assign({}, rec)); delete r.__passkeys; delete r.__sign; return r; };
module.exports = { makeIdentity, withDeviceEvent, strip, makeAssertion, newPair, pubOf, NOW };
