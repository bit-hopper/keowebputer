// The WRITTEN format of shell/keo-epoch.js, implemented a second time with Node's own crypto and none of keo's code: its own canonical JSON,
// its own base64url, its own HKDF, AES-GCM and Merkle tree. The only piece shared with the library is the X-Wing scheme itself (shell/keo-mlkem.js),
// which has published known answers of its own (tests/vectors/xwing.json, run by tests/keo-mailkey-test.js) and no second implementation here.
// The tree is written from RFC 6962 section 2.1 and checked against its worked example and the published vectors in tests/keo-epoch-test.js
// (tests/vectors/rfc6962.json); the proof is also checked with the verification steps of RFC 9162 section 2.1.3.2, which are a different algorithm.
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
const sha256 = (...parts) => new Uint8Array(crypto.createHash('sha256').update(Buffer.concat(parts.map((p) => Buffer.from(p)))).digest());
const hkdf = (secret, label, parts, n) => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret), Buffer.alloc(0), Buffer.from([label].concat(parts.map(String)).join('\u0000')), n));
const SEAL = 'keo-epoch-xwing-1', BODY = 'keo-space-body-1';

// ---- the tree (RFC 6962 section 2.1): the hash of a leaf is SHA-256(0x00 data), of two subtrees SHA-256(0x01 left right), the list split at the
// largest power of two below n
const leafHashOf = (data) => sha256([0], data);
const nodeHashOf = (l, r) => sha256([1], l, r);
const splitAt = (n) => { let k = 1; while (k * 2 < n) k *= 2; return k; };
const mth = (hashes) => (hashes.length === 1 ? hashes[0] : (() => { const k = splitAt(hashes.length); return nodeHashOf(mth(hashes.slice(0, k)), mth(hashes.slice(k))); })());
// PATH(m, D[n]) of section 2.1.1: the leaf's sibling first, the sibling at the top split last
const auditPath = (m, hashes) => { if (hashes.length === 1) return []; const k = splitAt(hashes.length); return m < k ? auditPath(m, hashes.slice(0, k)).concat([mth(hashes.slice(k))]) : auditPath(m - k, hashes.slice(k)).concat([mth(hashes.slice(0, k))]); };
// RFC 9162 section 2.1.3.2, the steps for verifying an inclusion proof (an iterative algorithm, unlike the recursive one in the library)
function verify9162(leaf, index, size, proof, root) {
  if (index >= size) return false;
  let fn = index, sn = size - 1, r = leaf;
  for (const p of proof) {
    if (sn === 0) return false;
    if ((fn & 1) || fn === sn) { r = nodeHashOf(p, r); if (!(fn & 1)) while (!(fn & 1) && fn !== 0) { fn >>= 1; sn >>= 1; } } else r = nodeHashOf(r, p);
    fn >>= 1; sn >>= 1;
  }
  return sn === 0 && Buffer.from(r).equals(Buffer.from(root));
}

// ---- an epoch
const copyLeaf = (c) => leafHashOf(Buffer.from(canon({ to: c.to, ver: c.ver, kem: c.kem, key: c.key })));
const membersHash = (dids) => b64u(sha256(Buffer.from('keo/epoch/members/v1\u0000' + canon(dids))));
const mailSeed = (rawSecret, ver) => new Uint8Array(crypto.createHmac('sha256', Buffer.from(rawSecret)).update(Buffer.concat([Buffer.from('keo/mail/v' + ver), Buffer.from([1])])).digest());
const ratchet = (prevKey, space, epoch) => new Uint8Array(hkdf(prevKey, 'keo/epoch/ratchet/v1', [SEAL, space, epoch], 32));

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
const sealHeader = (b, s) => ({ v: 1, suite: SEAL, space: b.space, epoch: b.epoch, prev: b.prev, reason: b.reason, history: b.history, members: b.members, to: s.to, ver: s.ver, kem: s.kem });

// o: { space, epoch, prev, reason, history, key (K(epoch)), previousKey?, members: [{ did, ver, publicKey (bytes), eseed? (64 bytes, for a fixed answer) }] }
// -> { body, copies }
function makeEpoch(o) {
  const list = o.members.slice().sort((x, y) => (x.did < y.did ? -1 : x.did > y.did ? 1 : 0));
  const b = { v: 1, suite: SEAL, space: o.space, epoch: o.epoch, prev: o.prev, reason: o.reason, history: o.history, members: { count: list.length, hash: membersHash(list.map((m) => m.did)) } };
  const copies = [];
  for (const m of list) {
    const out = xw.encapsulate(m.publicKey, m.eseed), s = { to: m.did, ver: m.ver, kem: b64u(out.cipherText) };
    s.key = b64u(gcmSeal(hkdf(out.sharedSecret, 'keo/epoch/seal/v1', [SEAL, o.space, o.epoch, m.did, m.ver], 44), sealHeader(b, s), o.key));
    copies.push({ to: s.to, ver: s.ver, kem: s.kem, key: s.key });
  }
  b.root = b64u(mth(copies.map(copyLeaf)));
  if (o.history && o.epoch > 1) b.chain = b64u(gcmSeal(hkdf(o.key, 'keo/epoch/chain/v1', [SEAL, o.space, o.epoch], 44), { v: 1, suite: SEAL, space: o.space, epoch: o.epoch, prev: o.prev }, o.previousKey));
  return { body: b, copies };
}
// what one member fetches: { copy, index, path }
function download(copies, did) {
  const at = copies.findIndex((c) => c.to === did);
  return { copy: copies[at], index: at, path: auditPath(at, copies.map(copyLeaf)).map(b64u) };
}
// checks a download against the root in the body by the RFC 9162 steps and opens the copy: { did, seed } -> K(epoch)
function openDownload(b, dl, who) {
  if (!verify9162(copyLeaf(dl.copy), dl.index, b.members.count, dl.path.map(unb64u), unb64u(b.root))) throw new Error('the copy does not lead to the root');
  return openCopy(b, dl.copy, who);
}
// opens a copy with no check of the path
function openCopy(b, s, who) {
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

module.exports = { b64u, unb64u, canon, sha256, leafHashOf, nodeHashOf, mth, auditPath, verify9162, copyLeaf, membersHash, mailSeed, ratchet, makeEpoch, download, openDownload, openCopy, openChain, sealBody, openBody, xw };
