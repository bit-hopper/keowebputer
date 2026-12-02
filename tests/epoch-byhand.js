// The WRITTEN format of shell/keo-epoch.js, implemented a second time with Node's own crypto and none of keo's code: its own canonical JSON,
// its own base64url, its own HKDF and AES-GCM. The only piece shared with the library is the X-Wing scheme itself (shell/keo-mlkem.js), which has
// published known answers of its own (tests/vectors/xwing.json, run by tests/keo-mailkey-test.js) and no second implementation here.
// Used by tests/keo-epoch-test.js (what the library makes must open here, what is made here must open in the library) and by
// tests/make-epoch-vectors.js (which freezes some of what this makes into tests/vectors/epoch.json). If this file and the library ever differ,
// one of them does not match the written format in the header of shell/keo-epoch.js.
const crypto = require('crypto');
const path = require('path');
const xw = require(path.join(__dirname, '..', 'shell', 'keo-mlkem.js')).xwing;

const b64u = (b) => Buffer.from(b).toString('base64url');
const unb64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
// sorted keys, no spaces, strings as JSON writes them: the rule keo-did.js states (and arrays in order, null as null)
function canon(x) {
  if (x === null || typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  return '{' + Object.keys(x).sort().map((k) => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}';
}
const hkdf = (secret, label, parts, n) => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret), Buffer.alloc(0), Buffer.from([label].concat(parts.map(String)).join('\u0000')), n));
const SEAL = 'keo-epoch-xwing-1', BODY = 'keo-space-body-1';

function gcmSeal(okm, header, plain) {
  const c = crypto.createCipheriv('aes-256-gcm', okm.subarray(0, 32), okm.subarray(32, 44)); c.setAAD(Buffer.from(canon(header)));
  const ct = Buffer.concat([c.update(Buffer.from(plain)), c.final()]);
  return Buffer.concat([ct, c.getAuthTag()]);
}
function gcmOpen(okm, header, data) {
  data = Buffer.from(data);
  const d = crypto.createDecipheriv('aes-256-gcm', okm.subarray(0, 32), okm.subarray(32, 44)); d.setAAD(Buffer.from(canon(header))); d.setAuthTag(data.subarray(data.length - 16));
  return Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
}

// the seed of the mail key of an account secret (raw bytes), as written in keo-did.js: HMAC-SHA-256(secret, "keo/mail/v" version 0x01)
const mailSeed = (rawSecret, ver) => new Uint8Array(crypto.createHmac('sha256', Buffer.from(rawSecret)).update(Buffer.concat([Buffer.from('keo/mail/v' + ver), Buffer.from([1])])).digest());

const ratchet = (prevKey, space, epoch) => new Uint8Array(hkdf(prevKey, 'keo/epoch/ratchet/v1', [SEAL, space, epoch], 32));

const sealHeader = (b, s) => ({ v: 1, suite: SEAL, space: b.space, epoch: b.epoch, prev: b.prev, reason: b.reason, history: b.history, to: s.to, ver: s.ver, kem: s.kem });

// o: { space, epoch, prev, reason, history, key (K(epoch)), previousKey?, members: [{ did, ver, publicKey (bytes), eseed? (64 bytes, for a fixed answer) }] }
function makeEpoch(o) {
  const b = { v: 1, suite: SEAL, space: o.space, epoch: o.epoch, prev: o.prev, reason: o.reason, history: o.history, seals: [] };
  for (const m of o.members.slice().sort((x, y) => (x.did < y.did ? -1 : x.did > y.did ? 1 : 0))) {
    const out = xw.encapsulate(m.publicKey, m.eseed), s = { to: m.did, ver: m.ver, kem: b64u(out.cipherText) };
    s.key = b64u(gcmSeal(hkdf(out.sharedSecret, 'keo/epoch/seal/v1', [SEAL, o.space, o.epoch, m.did, m.ver], 44), sealHeader(b, s), o.key));
    b.seals.push({ to: s.to, ver: s.ver, kem: s.kem, key: s.key });
  }
  if (o.history && o.epoch > 1) b.chain = b64u(gcmSeal(hkdf(o.key, 'keo/epoch/chain/v1', [SEAL, o.space, o.epoch], 44), { v: 1, suite: SEAL, space: o.space, epoch: o.epoch, prev: o.prev }, o.previousKey));
  return b;
}
// opens this identity's copy: { did, seed } -> K(epoch)
function openEpoch(b, who) {
  const s = b.seals.find((x) => x.to === who.did);
  const ss = xw.decapsulate(unb64u(s.kem), xw.keygen(who.seed).secretKey);
  return new Uint8Array(gcmOpen(hkdf(ss, 'keo/epoch/seal/v1', [SEAL, b.space, b.epoch, s.to, s.ver], 44), sealHeader(b, s), unb64u(s.key)));
}
function openChain(b, key) {
  return new Uint8Array(gcmOpen(hkdf(key, 'keo/epoch/chain/v1', [SEAL, b.space, b.epoch], 44), { v: 1, suite: SEAL, space: b.space, epoch: b.epoch, prev: b.prev }, unb64u(b.chain)));
}
// salt: 16 bytes (the library picks it at random; a fixed one gives a fixed answer)
function sealBody(key, space, epoch, author, plain, salt) {
  const b = { v: 1, suite: BODY, epoch, salt: b64u(salt) };
  b.ct = b64u(gcmSeal(hkdf(key, 'keo/epoch/body/v1', [BODY, space, epoch, b.salt], 44), { v: 1, suite: BODY, space, epoch, author, salt: b.salt }, plain));
  return b;
}
function openBody(b, key, space, author) {
  return new Uint8Array(gcmOpen(hkdf(key, 'keo/epoch/body/v1', [BODY, space, b.epoch, b.salt], 44), { v: 1, suite: BODY, space, epoch: b.epoch, author, salt: b.salt }, unb64u(b.ct)));
}

module.exports = { b64u, unb64u, canon, mailSeed, ratchet, makeEpoch, openEpoch, openChain, sealBody, openBody, xw };
