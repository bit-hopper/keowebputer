// Fixtures for tests/keo-cxlog-test.js: real identities (an inception with a device and, if asked, mail keys; a WebAuthn assertion is imitated the way
// tests/keo-cxready-test.js does it), the certificates and statements a device makes for a host, and a SCRIPTED HOST that numbers entries, signs receipts and
// serves log pages and key-change copies the way keo-server does. The host's signature is written here by hand from the written format (label, purpose,
// canonical JSON, Ed25519), not by calling shell/keo-cxlog.js, so the reader's check is not tested against itself.
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const kd = sh('keo-did.js'), mk = sh('keo-mailkey.js'), ep = sh('keo-epoch.js');
const subtle = globalThis.crypto.subtle, enc = new TextEncoder();
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const iso = (ms) => new Date(ms).toISOString();
const plain = (j) => ({ kty: j.kty, crv: j.crv, x: j.x, y: j.y });
const clone = (x) => JSON.parse(JSON.stringify(x));

function rawToDer(raw) {
  const int = (b) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.slice(i); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return Buffer.concat([Buffer.from([0x02, b.length]), b]); };
  const body = Buffer.concat([int(Buffer.from(raw.slice(0, 32))), int(Buffer.from(raw.slice(32)))]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}
async function makeAssertion(privateKey, challengeBytes) {
  const authenticatorData = rnd(37);
  const clientDataJSON = enc.encode(JSON.stringify({ type: 'webauthn.get', challenge: kd.b64u(challengeBytes), origin: 'chrome-extension://keoapnoighmdpncpbfffhcdgdjgjmpdn', crossOrigin: false }));
  const input = Buffer.concat([Buffer.from(authenticatorData), Buffer.from(await kd.sha256(clientDataJSON))]);
  const raw = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, input));
  return { authenticatorData: kd.b64u(authenticatorData), clientDataJSON: kd.b64u(clientDataJSON), signature: kd.b64u(rawToDer(raw)) };
}
const p256 = async () => { const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']); return { pair, jwk: plain(await subtle.exportKey('jwk', pair.publicKey)) }; };
const deviceId = async (jwk) => kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(plain(jwk)))));

// A person: an identity log (inception with one passkey-like authority key and one device; mail keys as asked), the keys to sign for it, and `ctx` for opening a copy.
// keys: 'inception' (mail key version 1 in the inception), 'event' (version 1 by an event), 'two' (versions 1 and 2 by events), 'none'. `t0` is when it was made.
async function person(keys, t0) {
  t0 = t0 || Date.now() - 3 * 3600 * 1000;
  const secret = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);
  const auth = await p256(), dev = await p256(), keyId = kd.b64u(rnd(16));
  const disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
  const entries = [await mk.entryFor(secret, 1), await mk.entryFor(secret, 2)];
  const devEntry = { id: await deviceId(dev.jwk), jwk: dev.jwk, addedAt: iso(t0) };
  const e0 = { v: 1, type: 'inception', seq: 0, prev: null, time: iso(t0), state: Object.assign({
    authority: { threshold: 1, keys: [{ id: keyId, jwk: auth.jwk, rpId: 'keoapnoighmdpncpbfffhcdgdjgjmpdn', kind: 'platform', addedAt: iso(t0) }] },
    devices: [devEntry], next: null, recovery: { guardians: [], threshold: 2, delayDays: 3 }, discovery: { key: disc.publicZ32, version: 1 }, services: [], claims: { handles: [] }, revoked: [] },
    keys === 'inception' ? { encryption: entries[0] } : {}) };
  const H = await kd.eventHash(e0);
  const base = { inception: e0, sigs: { discovery: kd.b64u(await subtle.sign({ name: 'Ed25519' }, disc.privateKey, H)), authority: [Object.assign({ keyId }, await makeAssertion(auth.pair.privateKey, H))] } };
  const did = (await kd.verifyInception(base)).did;
  const P = bind({ did, secret, auth, dev, devEntry, keyId, t0, log: { inception: base.inception, sigs: base.sigs, events: [] } });
  const want = keys === 'event' ? [entries[0]] : keys === 'two' ? entries : [];
  for (let i = 0; i < want.length; i++) await P.logEvent(await kd.setEncryptionKeyEvent(P.last(), want[i], iso(t0 + 1000 * (i + 1))));
  return P;
}
function bind(P) {
  P.last = () => (P.log.events.length ? P.log.events[P.log.events.length - 1].event : P.log.inception);
  P.logEvent = async (e) => { const h = await kd.eventHash(e); P.log.events.push({ event: e, sigs: { authority: [Object.assign({ keyId: P.keyId }, await makeAssertion(P.auth.pair.privateKey, h))] } }); };
  P.verified = async () => { const v = await kd.verifyLog(P.log, P.did); if (!v.ok) throw new Error('the test identity does not verify: ' + v.error); return v; };
  return P;
}
const makePerson = async (keys, t0) => { const P = await person(keys, t0); const v = await P.verified(); P.state = v.state; P.ctx = { accountSecretKey: P.secret, did: P.did, state: v.state }; return P; };
async function refresh(P) { const v = await P.verified(); P.state = v.state; P.ctx = { accountSecretKey: P.secret, did: P.did, state: v.state }; }
// a second device, added by an authority-signed log event (returns the device, which can sign and be given a certificate)
async function addDevice(P, time) {
  const d = await p256(); d.entry = { id: await deviceId(d.jwk), jwk: d.jwk, addedAt: iso(time) };
  await P.logEvent(await kd.addDeviceEvent(P.last(), d.entry, iso(time)));
  await refresh(P);
  return d;
}
async function removeDevice(P, dev, time) { await P.logEvent(await kd.removeDeviceEvent(P.last(), dev.entry ? dev.entry.id : await deviceId(dev.jwk), iso(time))); await refresh(P); }

// The certificate a device carries for a host. kind 'signin' (the passkey signs it) or 'inception' (no signature: the device is in the inception).
async function cert(P, o) {
  const now = o.now, ttl = o.ttl === undefined ? 12 * 3600 * 1000 : o.ttl, dev = o.device || P.dev;
  const bare = { v: 1, did: P.did, devicePubKeyJwk: dev.jwk, issuedAt: iso(now), exp: iso(now + ttl), aud: o.aud, scope: o.scope || ['world:read', 'world:write', 'sign'], authorityKeyId: o.authorityKeyId || P.keyId };
  if (o.kind === 'inception') return Object.assign({ via: 'inception' }, bare);
  return Object.assign({}, bare, { assertion: Object.assign({ keyId: P.keyId }, await makeAssertion((o.authKey || P.auth).pair.privateKey, await kd.eventHash(bare))) });
}
const bundleOf = (P, c) => ({ did: P.did, inception: P.log.inception, inceptionSigs: P.log.sigs, events: P.log.events.slice(), cert: c });
const bundleRef = async (b) => kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(b))));
// A statement from a device: { msg: { hello, sig }, bundle }. `fields` are the statement's own (purpose, aud, cx, type, body).
async function statement(P, c, fields, o) {
  o = o || {};
  const bundle = Object.assign(bundleOf(P, c), o.bundleExtra || {}), dev = o.device || P.dev;      // bundleExtra: more fields of the bundle, covered by the hash (a carried name)
  const hello = Object.assign({ v: 1, time: iso(o.time), did: P.did, nonce: kd.b64u(rnd(12)) }, fields);
  hello.bundle = o.bundleRef || await bundleRef(bundle);
  const sig = kd.b64u(new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, dev.pair.privateKey, enc.encode(kd.canonicalJson(hello)))));
  return { msg: { hello, sig }, bundle };
}

// The host's signature, from the written format: 'keo/host/v1' 0x00 purpose 0x00 canonicalJson(obj), Ed25519.
async function hostSign(privateKey, purpose, obj) {
  const a = enc.encode('keo/host/v1'), b = enc.encode(purpose), c = enc.encode(kd.canonicalJson(obj));
  const m = Buffer.concat([Buffer.from(a), Buffer.from([0]), Buffer.from(b), Buffer.from([0]), Buffer.from(c)]);
  return kd.b64u(new Uint8Array(await subtle.sign({ name: 'Ed25519' }, privateKey, m)));
}
const newHostKey = async () => { const k = await kd.ed25519FromSeed(rnd(32)); return { privateKey: k.privateKey, publicZ32: k.publicZ32 }; };
const receiptHash = async (r) => kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(r))));
const helloHash = async (h) => kd.b64u(await kd.eventHash(h));

// A scripted home host for one constellation. `take` builds an author's statement, numbers it and signs the receipt; pages and copies are served as the real host does.
class Host {
  constructor(o) {
    this.host = o.host || 'tinylil.world'; this.origin = o.origin || 'https://' + this.host; this.name = o.name || 'garden'; this.key = o.key;
    this.clock = o.start; this.entries = []; this.bundles = {}; this.cx = null; this.head = null; this.epochs = {};
  }
  tick(ms) { this.clock += ms === undefined ? 1000 : ms; return this.clock; }
  // an author's statement as it would be sent
  async statement(P, c, type, body, o) {
    o = o || {};
    return statement(P, c, { purpose: o.purpose || 'keo-cx-event', aud: o.aud || this.origin, cx: o.cx !== undefined ? o.cx : (type === 'genesis' ? null : this.cx), type, body }, { time: o.time !== undefined ? o.time : this.clock, device: o.device, bundleRef: o.bundleRef, bundleExtra: o.bundleExtra });
  }
  // the host takes a statement in: a receipt, signed and chained
  async receive(st, o) {
    o = o || {};
    this.tick(o.after);
    const id = await helloHash(st.msg.hello);
    const rc = { v: 1, type: 'receipt', host: o.host || this.host, cx: this.entries.length === 0 ? id : this.cx, seq: this.entries.length + 1, prev: this.head, event: id, receivedAt: iso(o.receivedAt !== undefined ? o.receivedAt : this.clock) };
    Object.assign(rc, o.receipt || {});
    const entry = { receipt: rc, rsig: await hostSign((o.key || this.key).privateKey, 'cx-receipt', rc), msg: st.msg };
    if (this.entries.length === 0) this.cx = id;
    this.entries.push(entry); this.bundles[st.msg.hello.bundle] = st.bundle;
    this.head = await receiptHash(rc);
    if (o.copies) this.epochs[st.msg.hello.body.epoch] = { body: st.msg.hello.body, copies: o.copies };
    return { id, entry };
  }
  async take(P, c, type, body, o) { return this.receive(await this.statement(P, c, type, body, o), o); }
  // what GET /c/<name>/log?after&limit answers
  page(after, limit) {
    const entries = this.entries.slice(after, after + limit), bundles = {};
    entries.forEach((e) => { const r = e.msg.hello.bundle; if (!bundles[r]) bundles[r] = this.bundles[r]; });
    return { ok: true, host: this.host, name: this.name, cx: this.cx, seq: this.entries.length, head: this.head, entries: clone(entries), bundles: clone(bundles) };
  }
  // a stand-in for the shell's request(): { status, ok, body }, with `edit(url, body)` free to change what is answered
  get(edit) {
    return async (url) => {
      const u = url.slice(this.origin.length); let m, body, status = 200;
      if ((m = /^\/c\/([^\/?]+)\/log\?after=(\d+)&limit=(\d+)$/.exec(u))) {
        if (decodeURIComponent(m[1]) !== this.name) { status = 404; body = { ok: false, error: 'There is no such constellation here.' }; } else body = this.page(+m[2], +m[3]);
      } else if ((m = /^\/c\/([^\/]+)\/epoch\/(\d+)\/copy\/([^\/]+)$/.exec(u))) {
        const e = this.epochs[+m[2]];
        let dl = null; if (e) { try { dl = await ep.copyFor(e.body, e.copies, decodeURIComponent(m[3])); } catch (x) { dl = null; } }
        if (!dl) { status = 404; body = { ok: false, error: 'That key change has no copy for that person.' }; } else body = { ok: true, host: this.host, name: this.name, cx: this.cx, epoch: +m[2], download: dl };
      } else { status = 404; body = { ok: false, error: 'No such thing.' }; }
      if (edit) { const r = edit(u, body, status); if (r) { body = r.body !== undefined ? r.body : body; status = r.status !== undefined ? r.status : status; } }
      return { status, ok: status >= 200 && status < 300, body: clone(body) };
    };
  }
}

module.exports = { rnd, iso, clone, makePerson, addDevice, removeDevice, refresh, cert, statement, bundleOf, bundleRef, hostSign, newHostKey, receiptHash, helloHash, Host, makeAssertion, deviceId };
