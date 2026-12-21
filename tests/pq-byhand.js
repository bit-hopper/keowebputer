// A second, hand-written implementation of the WRITTEN FORMAT of the post-quantum signature layer (the comment at the top of shell/keo-pq.js),
// made from that description and not from the code under it. It shares no code with shell/keo-pq.js or shell/keo-did.js: its own base64url, its
// own canonical JSON, its own hashing and HMAC from node:crypto. The one thing it must share is the signature primitive itself (ML-DSA-44, from
// the vendored shell/keo-pqsig.js): that is checked against NIST's published vectors by tests/keo-pq-test.js, not by this file.
// Used by tests/make-pq-vectors.js (to write known answers) and by tests/keo-pq-test.js (both implementations opening each other's output).
const crypto = require('crypto');
const path = require('path');
const dsa = require(path.join(__dirname, '..', 'shell', 'keo-pqsig.js')).mldsa44;

const b64 = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const sha = (buf) => crypto.createHash('sha256').update(buf).digest();
const hmac = (key, buf) => crypto.createHmac('sha256', key).update(buf).digest();

// canonical JSON: keys sorted by code unit, no spaces, undefined members left out (the rule keo-did.js documents)
function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map((x) => (x === undefined ? 'null' : canon(x))).join(',') + ']';
  return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}
// H(e): SHA-256 of the canonical JSON of the event without its `sigs`
const eventHash = (e) => { const c = {}; for (const k of Object.keys(e)) if (k !== 'sigs') c[k] = e[k]; return sha(Buffer.from(canon(c))); };

// keys: seed = HMAC-SHA-256(secret, label || 0x01), label as the note says
const authoritySeed = (secret, v) => hmac(secret, Buffer.concat([Buffer.from('keo/pq-authority/v' + v), Buffer.from([1])]));
const deviceSeed = (secret, v, id) => hmac(secret, Buffer.concat([Buffer.from('keo/pq-device/v' + v), Buffer.from([1]), Buffer.from(id)]));
const keypair = (seed) => { const k = dsa.keygen(new Uint8Array(seed)); return { pk: Buffer.from(k.publicKey), sk: Buffer.from(k.secretKey) }; };

// what is signed: "keo/pq/v1" 00 purpose 00 body, an ML-DSA message with an empty context
const msg = (purpose, body) => Buffer.concat([Buffer.from('keo/pq/v1'), Buffer.from([0]), Buffer.from(purpose), Buffer.from([0]), Buffer.from(body)]);
// `det` signs with no extra randomness (a fixed answer for the vectors); otherwise the library's own randomness
const sign = (purpose, body, sk, det) => Buffer.from(dsa.sign(new Uint8Array(msg(purpose, body)), new Uint8Array(sk), { context: new Uint8Array(0), extraEntropy: det ? false : undefined }));
const verify = (purpose, body, sig, pk) => { try { return dsa.verify(new Uint8Array(sig), new Uint8Array(msg(purpose, body)), new Uint8Array(pk), { context: new Uint8Array(0) }); } catch (e) { return false; } };

const commitment = (pk) => b64(sha(pk));
const sigObj = (purpose, body, k, version, det) => ({ alg: 'ml-dsa-44', version, sig: b64(sign(purpose, body, k.sk, det)) });
const deviceSigObj = (purpose, body, k, version, det) => Object.assign(sigObj(purpose, body, k, version, det), { key: b64(k.pk) });

// set-pq: devices = [ { id, pk } ]; sorted by id by code unit
function setEntry(authorityPk, version, devices) {
  const list = devices.map((d) => ({ id: d.id, pq: commitment(d.pk) })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { v: 1, alg: 'ml-dsa-44', version, key: b64(authorityPk), devices: list };
}
const setEvent = (prev, entry, time) => ({ v: 1, type: 'set-pq', seq: prev.seq + 1, prev: b64(eventHash(prev)), time, set: entry });
function setSigs(event, newK, version, prevK, prevVersion, det) {
  const h = eventHash(event), out = { pq: sigObj('set-pq', h, newK, version, det) };
  if (version > 1) out.prevPq = sigObj('set-pq', h, prevK, prevVersion, det);
  return out;
}
// the head attestation: sig over 'log-head' with body did 00 seq-as-decimal 00 head hash (32 raw bytes)
function headObj(did, seq, headHash, k, version, det) {
  const body = Buffer.concat([Buffer.from(did), Buffer.from([0]), Buffer.from(String(seq)), Buffer.from([0]), Buffer.from(headHash)]);
  return { v: 1, alg: 'ml-dsa-44', version, seq, head: b64(headHash), sig: b64(sign('log-head', body, k.sk, det)) };
}
const headBody = (did, seq, headHash) => Buffer.concat([Buffer.from(did), Buffer.from([0]), Buffer.from(String(seq)), Buffer.from([0]), Buffer.from(headHash)]);

module.exports = { b64, unb, sha, hmac, canon, eventHash, authoritySeed, deviceSeed, keypair, msg, sign, verify, commitment, sigObj, deviceSigObj, setEntry, setEvent, setSigs, headObj, headBody };
