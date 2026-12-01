// The key mail is encrypted to, and the sealing of one message to it. Pure functions over WebCrypto and the X-Wing scheme (keo-mlkem.js): no
// storage, no DOM, no network, nothing that signs. Loaded as a plain script in the shell page (window.keoMailKey) and require()d from Node tests.
//
// What this is for. A person's identity log lists signing keys only (keo-did.js), so until now there was nothing to encrypt TO. The mail key is
// one more thing in that log: ONE key per identity (not per device), made from the account secret that every one of the person's devices holds,
// so every device reads all of the person's mail, including mail sent before the device was linked. It is published by a signed log event
// (`set-encryption-key`, keo-did.js) or in the inception, which is how a sender finds it with nothing but the person's DID and a log it has
// checked. The scheme is X-Wing: ML-KEM-768 (the lattice scheme, safe against a quantum computer if the lattice assumptions hold) and X25519
// (the classic curve, safe if the lattice assumptions do not), combined so that an attacker has to break BOTH. Public key 1216 bytes.
//
// What it is NOT. No forward secrecy: whoever gets the account secret reads all mail past and future (the secret is what every device holds).
// No sender proof: a sealed message says nothing about who wrote it; the author's signed statement goes INSIDE the plaintext (the mailbox layer,
// not here), so the recipient learns who wrote it and a host cannot. Nothing is hidden from a host except the content: the recipient, the time
// and the SIZE are visible (no padding yet). The upstream library is not independently audited and is plain JavaScript with no promise of
// constant-time execution: fine for a message opened on the recipient's own device, which is the only place a secret key is used.
//
// The key is handed to JavaScript (WebCrypto has no such scheme): it is derived when needed and overwritten when done. That removes the copy this
// file holds; it cannot remove copies the engine made.
//
// THE ENVELOPE (what a host stores and a mailbox carries; everything but `body` is the outside, readable by anyone):
//   { v: 1, to: <recipient DID>, enc: { suite: 'keo-mail-xwing-1', ver: <key version>, kem: b64u(1120 bytes) }, body: b64u(AES-256-GCM ciphertext and tag) }
//   key and nonce = HKDF-SHA-256(secret = the X-Wing shared secret, salt = empty,
//                                info = "keo/mail/seal/v1" 0x00 suite 0x00 to 0x00 ver as decimal text), 44 bytes: 32 key, 12 nonce.
//   additional data = canonicalJson({ v, to, enc }): the whole outside, so changing the recipient, the version or the suite makes it fail to open.
// A fresh X-Wing encapsulation is made for every message, so a key and nonce are never used twice; that is why the nonce can be derived.
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-did.js') : root.keoDid, node ? require('./keo-mlkem.js') : root.keoMlkem);
  if (node) module.exports = api; else root.keoMailKey = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kd, pq) {
  'use strict';

  var subtle = globalThis.crypto.subtle, enc = new TextEncoder();
  var SUITE = 'keo-mail-xwing-1';
  var KEM_BYTES = 1120, TAG_BYTES = 16;
  // A message this file will seal or open. The mailbox sets its own, smaller or larger, limit; this one only stops a runaway buffer.
  var MAX_PLAINTEXT = 1 << 20;

  function fail(code, msg) { var e = new Error(msg); e.name = 'MailKeyError'; e.code = code; return e; }
  function same(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }

  // The key pair of one version, from the account secret. The caller gets the public key and a function-free handle; the secret key (the seed)
  // is returned only to code in this file's callers that must use it (open, matchesLog), so it is a plain Uint8Array that THEY overwrite.
  async function keyPair(accountSecretKey, version) {
    var seed = await kd.mailSeed(accountSecretKey, version);
    var kp = pq.xwing.keygen(seed);
    return { publicKey: kp.publicKey, secretKey: kp.secretKey, seed: seed };
  }
  function wipe() { for (var i = 0; i < arguments.length; i++) if (arguments[i] && arguments[i].fill) arguments[i].fill(0); }

  // The entry a log carries for version `version` of this identity's mail key: { alg, version, key }. Nothing secret is returned.
  async function entryFor(accountSecretKey, version) {
    var kp = await keyPair(accountSecretKey, version);
    try { return { alg: kd.ENCRYPTION_ALG, version: version, key: kd.b64u(kp.publicKey) }; } finally { wipe(kp.seed, kp.secretKey); }
  }

  // Whether the keys a verified log (`state` from kd.verifyLog) publishes are the ones THIS device derives from its account secret. A device
  // that has the account secret can tell, which a sender cannot: a key published that this device did not make means somebody with authority
  // over the identity (a stolen device's passkey, say) put their own key there, and mail sent to it is read by them. Returns
  // { ok: true, versions } or { ok: false, version, error }. No key published is { ok: true, versions: 0 } (nothing to disagree with).
  async function matchesLog(accountSecretKey, state) {
    var hist = (state && state.encryptionHistory) || [];
    for (var i = 0; i < hist.length; i++) {
      var mine = await entryFor(accountSecretKey, hist[i].version);
      if (mine.key !== hist[i].key) return { ok: false, version: hist[i].version, error: 'The mail key this identity publishes (version ' + hist[i].version + ') is not the one this device makes from the account secret.' };
    }
    return { ok: true, versions: hist.length };
  }

  // The shape of an envelope, which a host can check with no key. null when it is well formed, otherwise a few words.
  function envelopeError(env, maxBody) {
    if (!env || typeof env !== 'object' || Array.isArray(env)) return 'is not an envelope';
    if (Object.keys(env).some(function (m) { return m !== 'v' && m !== 'to' && m !== 'enc' && m !== 'body'; })) return 'has members an envelope does not';
    if (env.v !== 1) return 'is of a version that is not known';
    if (typeof env.to !== 'string' || !kd.parseDid(env.to)) return 'has no valid recipient';
    var e = env.enc;
    if (!e || typeof e !== 'object' || Array.isArray(e) || Object.keys(e).some(function (m) { return m !== 'suite' && m !== 'ver' && m !== 'kem'; })) return 'has no valid encryption header';
    if (e.suite !== SUITE) return 'uses a scheme that is not known';
    if (typeof e.ver !== 'number' || e.ver % 1 !== 0 || e.ver < 1 || e.ver > kd.ENCRYPTION_VERSIONS_MAX) return 'names a bad key version';
    var kem = unb(e.kem);
    if (!kem || kem.length !== KEM_BYTES || kd.b64u(kem) !== e.kem) return 'has a key-exchange part of the wrong size';
    var body = unb(env.body);
    if (!body || kd.b64u(body) !== env.body || body.length < TAG_BYTES || body.length > (maxBody || MAX_PLAINTEXT) + TAG_BYTES) return 'has a body of the wrong size';
    return null;
  }
  function unb(s) { if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) return null; try { return kd.unb64u(s); } catch (e) { return null; } }

  // key and nonce for one message
  async function schedule(sharedSecret, to, ver) {
    var info = enc.encode('keo/mail/seal/v1\u0000' + SUITE + '\u0000' + to + '\u0000' + String(ver));
    var base = await subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveBits']);
    var bits = new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: info }, base, 44 * 8));
    var key = await subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    var iv = bits.slice(32, 44); wipe(bits);
    return { key: key, iv: iv };
  }
  function headerBytes(env) { return enc.encode(kd.canonicalJson({ v: env.v, to: env.to, enc: env.enc })); }

  // Seals `plaintext` (bytes) to a person. `recipient` is { did, encryption } where `encryption` is the entry the person's VERIFIED log
  // publishes (verifyLog's state.encryption: take the latest, or the one a person chose). The caller must have verified the log: this checks
  // only that the entry is well formed and that the key is a usable one. Resolves to the envelope.
  async function seal(recipient, plaintext) {
    if (!recipient || typeof recipient.did !== 'string' || !kd.parseDid(recipient.did)) throw fail('recipient', 'There is no valid identity to send this to.');
    var entry = recipient.encryption;
    if (!entry) throw fail('no-key', 'This identity has not published a key to send mail to.');
    var why = kd.encryptionEntryError(entry);
    if (why) throw fail('bad-key', 'This identity\'s mail key ' + why + '.');
    if (!(plaintext instanceof Uint8Array)) throw fail('input', 'A message to seal must be bytes.');
    if (plaintext.length > MAX_PLAINTEXT) throw fail('too-big', 'That message is too big to send.');
    var out;
    try { out = pq.xwing.encapsulate(kd.unb64u(entry.key)); } catch (e) { throw fail('bad-key', 'This identity\'s mail key is not a usable key.'); }
    try {
      var env = { v: 1, to: recipient.did, enc: { suite: SUITE, ver: entry.version, kem: kd.b64u(out.cipherText) } };
      var ks = await schedule(out.sharedSecret, env.to, env.enc.ver);
      env.body = kd.b64u(new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: ks.iv, additionalData: headerBytes(env), tagLength: 128 }, ks.key, plaintext)));
      return env;
    } finally { wipe(out.sharedSecret); }
  }

  // Opens an envelope addressed to this identity. ctx: { accountSecretKey (the account secret, as keo-identity.js holds it), did (this
  // identity's DID), state (from kd.verifyLog of this identity's own log) }. Resolves to the plaintext bytes, or throws a MailKeyError whose
  // `code` is 'shape' (not an envelope), 'not-for-me', 'unknown-version' (the log publishes no such version), 'key-mismatch' (the log publishes
  // a key this device did not make), 'damaged' (does not open: altered, or made for another key).
  async function open(env, ctx) {
    var bad = envelopeError(env, MAX_PLAINTEXT);
    if (bad) throw fail('shape', 'This message ' + bad + '.');
    if (!ctx || env.to !== ctx.did) throw fail('not-for-me', 'This message is not for this identity.');
    var hist = (ctx.state && ctx.state.encryptionHistory) || [], entry = null;
    for (var i = 0; i < hist.length; i++) if (hist[i].version === env.enc.ver) entry = hist[i];
    if (!entry) throw fail('unknown-version', 'This message uses a mail key version this identity never published.');
    var kp = await keyPair(ctx.accountSecretKey, env.enc.ver), ss = null;
    try {
      if (!same(kp.publicKey, kd.unb64u(entry.key))) throw fail('key-mismatch', 'The mail key this identity publishes is not the one this device makes from the account secret.');
      try { ss = pq.xwing.decapsulate(kd.unb64u(env.enc.kem), kp.secretKey); } catch (e) { throw fail('damaged', 'This message could not be opened.'); }
      var ks = await schedule(ss, env.to, env.enc.ver);
      try {
        return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: ks.iv, additionalData: headerBytes(env), tagLength: 128 }, ks.key, kd.unb64u(env.body)));
      } catch (e) { throw fail('damaged', 'This message could not be opened.'); }
    } finally { wipe(kp.seed, kp.secretKey, ss); }
  }

  return { SUITE: SUITE, MAX_PLAINTEXT: MAX_PLAINTEXT, entryFor: entryFor, matchesLog: matchesLog, envelopeError: envelopeError, seal: seal, open: open };
});
