// keo local identities, SHELL side. Runs in the extension's own page (start.html), the only
// realm that has passkeys, IndexedDB and non-extractable keys; the sandboxed world reaches it through the bridge ops in
// shell.js and only ever receives plain data back.
//
// An identity is created ON THIS DEVICE with no server and no handle. Creation, in order (every secret stays in this page):
//   1. a passkey is created under the extension's own origin (rpId = the extension id), asking for the PRF extension;
//   2. a random 32-byte `accountSecret` (HMAC key) is generated, and from it the discovery key (Ed25519, keo-did.js);
//   3. a per-device ECDSA key is generated NON-extractable;
//   4. the inception event is built (authority = the new passkey, discovery = the Ed25519 public key, the first mail key made
//      from the secret, next = null) and hashed; the DID is did:keo:<discovery key>:<that hash>;
//   5. the new passkey signs the hash (a WebAuthn assertion whose challenge is H(e)); the same ceremony returns the PRF
//      output if step 1 did not; the discovery key signs it too (proof of possession);
//   6. the signed inception is verified (keo-did.js verifyInception) before anything is stored;
//   7. `accountSecret` is wrapped under the PRF-derived key and everything is written to IndexedDB. The secret itself is
//      then dropped; it exists unwrapped only inside this function.
// Two passkey prompts happen (create, then sign H(e)); the second is unavoidable, since the passkey's public key only
// exists after the first and the inception has to contain it. The device key is listed in the inception (state.devices), so
// the signature that makes the identity also delegates this device, and for an identity with NO post-quantum keys the first
// session needs no third prompt (see "sign-in and the session"). An identity WITH them gets a THIRD prompt, which signs the
// session certificate with its post-quantum half inside (signInPq says why), so that the first session is accepted by a peer,
// a card check and a host at once.
//
// `next` is null: a first-run account is allowed to have no pre-committed next key and is flagged notRecoverable until a
// second credential on another rpId is enrolled. Nothing here enrolls one.
// The label is the user's own name for the identity on this device. It is never part of the log and never leaves the
// device; it is also written into the passkey's user name, so the authenticator's own picker shows it.
// Not here (later steps of 9.4l): registering to a host. The backup file (exportBackup, backupPreview, importBackup, near the end) is here; its format is keo-backup.js.
(function () {
  'use strict';
  var kd = window.keoDid;
  var enc = new TextEncoder();
  var SALT = enc.encode('keo-unlock-v1');          // PRF input; a label, not a secret (kept from the 9.4g prototype)
  var DB_NAME = 'keo-identities', STORE = 'identities';
  // A new identity carries its first mail key (keo-mailkey.js, version 1) in its inception, so nobody has to publish one later and no
  // log needs the `set-encryption-key` event (which an older build refuses: see MAIL_KEY_PUBLISH_ENABLED below). An older build reading
  // such a log verifies it and ignores the member, which is why this can be on (checked in tests/keo-mailkey-wire-test.js against the keo-did.js
  // of the commit before the mail key). It is a constant only so that a test can make an identity the way an older build did (a copy of
  // the package with it false), to test publishing the first key. Never a parameter: nothing a world sends may decide it.
  var MAIL_KEY_IN_INCEPTION = true;
  // POST-QUANTUM SIGNATURES, THE PRODUCING HALF (pq-format.md; keo-pq.js is the format, keo-did.js and the other readers already CHECK it). ON since the owner's
  // say of 2026-12-22 (it shipped off until then); the conditions below were met first.
  // On, this page (a) gives every NEW identity post-quantum keys in its inception, (b) can publish `set-pq` for an existing one (publishPq, a hard break for
  // any build that does not know the event), (c) signs sessions, statements, proofs, dials, cards and wiki edits of an identity that has keys with them.
  // (c) works whatever the switch says: it only uses keys an identity already has, and an identity made by this page with the switch off has none.
  // Nothing in the world's bridge reaches any of it, and nothing here may be switched on before: every device of the people who will use it runs a build
  // that VERIFIES (slice 2), a host that can recover its owner exists (prod-ready.md item 4), and the link, restore and backup flows work for such an
  // identity (they do, since the slice after this one: they use only keys the identity already has, so they work whatever this switch says). Never a
  // parameter: nothing a world sends may decide it. A test turns it on in a scratch copy.
  var PQ_PRODUCE_ENABLED = true;

  // ---- storage: one record per identity, keyed by DID --------------------------------------------------------------
  function openDb() {
    return new Promise(function (res, rej) {
      var q = indexedDB.open(DB_NAME, 1);
      q.onupgradeneeded = function () { q.result.createObjectStore(STORE, { keyPath: 'did' }); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(q.error); };
    });
  }
  function withStore(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, mode), out;
        try { out = fn(tx.objectStore(STORE)); } catch (e) { db.close(); return rej(e); }
        tx.oncomplete = function () { db.close(); res(out && 'result' in out ? out.result : undefined); };
        tx.onabort = tx.onerror = function () { db.close(); rej(tx.error || new Error('identity store transaction failed')); };
      });
    });
  }
  function dbAll() { return withStore('readonly', function (s) { return s.getAll(); }); }
  function dbGet(did) { return withStore('readonly', function (s) { return s.get(did); }); }
  function dbPut(rec) { return withStore('readwrite', function (s) { return s.put(rec); }); }
  function dbDelete(did) { return withStore('readwrite', function (s) { return s.delete(did); }); }

  // ---- helpers ------------------------------------------------------------------------------------------------------
  function cleanLabel(s) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 64); return s || 'My identity'; }
  function rnd(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function prfKek(bytes) { return crypto.subtle.importKey('raw', bytes, 'AES-KW', false, ['wrapKey', 'unwrapKey']); }
  function prfOf(credential) {
    var r = credential.getClientExtensionResults().prf;
    return r && r.results && r.results.first ? new Uint8Array(r.results.first) : null;
  }
  // JWK reduced to its required members, so the same key always serialises (and hashes) the same way.
  function plainEcJwk(j) { return { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; }
  function assertionSig(keyId, credential) {
    var r = credential.response;
    return { keyId: keyId, authenticatorData: kd.b64u(r.authenticatorData), clientDataJSON: kd.b64u(r.clientDataJSON), signature: kd.b64u(r.signature) };
  }
  // The identity's log as it is kept here: the inception with its signatures, then the events after it (rec.events, absent on a
  // record made before events existed). keo-did.js verifyLog checks it and folds it into the current keys and devices.
  function logOf(rec) {
    var log = { inception: rec.inception, sigs: rec.sigs, events: rec.events || [] };
    if (rec.pqHead !== undefined) log.pqHead = rec.pqHead;
    return log;
  }
  // An identity with post-quantum keys moves between devices (a link, a restore from a backup) with its log AND the attestation of the log's end
  // (rec.pqHead), and what the new device can sign with is made again from the account secret, never carried. So in those flows, before anything is kept,
  // the secret in hand must make the very authority key the log names (an identity whose secret is not the one its log's keys were made from would sign
  // nothing a verifier takes), and a device the log lists must carry the commitment to the key the secret makes for it (pqDeviceMaterial). Resolves the
  // authority key pair (the caller wipes it), or throws `refusal` as the sentence for the person.
  async function pqAuthorityFor(secret, pqState, refusal) {
    var P = needPqCode(), pair = await P.authorityKeyPair(secret, pqState.version);
    if (kd.b64u(pair.publicKey) !== pqState.key) { P.wipe(pair.secretKey, pair.seed); throw new Error(refusal); }
    return pair;
  }
  // ---- post-quantum keys this page holds (see PQ_PRODUCE_ENABLED) ----------------------------------------------------------------
  // A cheap hint, with no checking, that a record's log may carry post-quantum keys: only used to decide whether to verify the log BEFORE a passkey
  // prompt (a classical identity keeps exactly the order of steps it always had). What decides is kd.verifyLog's `state.pq`.
  function looksPq(rec) {
    return rec.pqHead !== undefined || !!(rec.inception && rec.inception.state && rec.inception.state.pq !== undefined) ||
      (rec.events || []).some(function (e) { return e && e.event && e.event.type === 'set-pq'; });
  }
  function needPqCode() {
    if (!window.keoPq || !window.keoPqsig) throw new Error('The post-quantum signature code is not loaded in this page.');
    return window.keoPq;
  }
  // What a device needs to sign with its post-quantum key: { version, deviceId, pair (or null), problem (a sentence, or null) }. `devices` is the folded
  // log's device list. The key is DERIVED from the account secret, never stored; the log must list exactly the key the secret makes for this device.
  async function pqDeviceMaterial(secret, pqState, devices, deviceJwk) {
    var P = needPqCode(), id = await deviceIdOf(deviceJwk);
    var pair = await P.deviceKeyPair(secret, pqState.version, id);
    var listed = (devices || []).filter(function (d) { return d.id === id; })[0];
    if (!listed || listed.pq !== await P.commitment(pair.publicKey)) {
      P.wipe(pair.secretKey, pair.seed);
      return { version: pqState.version, deviceId: id, pair: null,
        problem: 'This device is not listed in the identity\'s record with the post-quantum key its account secret makes, so it cannot sign as this identity.' };
    }
    return { version: pqState.version, deviceId: id, pair: pair, problem: null };
  }
  // The same material kept for a reload: the SEED, sealed under the session's world key (non-extractable) with the identity in the authenticated header.
  // The seed is all that is kept; the pair is made again from it (key generation is deterministic).
  function pqAad(did) { return enc.encode('keo/pq-session/v1' + '\u0000' + did); }
  async function pqSealSeed(worldKey, did, seed) {
    var iv = rnd(12), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: pqAad(did) }, worldKey, seed));
    return { iv: kd.b64u(iv), ct: kd.b64u(ct) };
  }
  async function pqOpenSeed(worldKey, did, sealed) {
    try {
      if (!sealed || typeof sealed.iv !== 'string' || typeof sealed.ct !== 'string') return null;
      var seed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: kd.unb64u(sealed.iv), additionalData: pqAad(did) }, worldKey, kd.unb64u(sealed.ct)));
      return seed.length === 32 ? seed : null;
    } catch (e) { return null; }
  }
  // The material as the session holds it: the pair in memory, the sealed seed beside it for the saved session record. The seed copy is overwritten.
  async function pqForSession(worldKey, did, mat) {
    if (!mat) return null;
    var out = { version: mat.version, deviceId: mat.deviceId, pair: mat.pair, sealed: null, problem: mat.problem };
    if (mat.pair) { out.sealed = await pqSealSeed(worldKey, did, mat.pair.seed); mat.pair.seed.fill(0); }
    return out;
  }
  async function pqFromSaved(worldKey, did, saved) {
    if (!saved) return null;
    var out = { version: saved.version, deviceId: saved.deviceId, pair: null, sealed: saved.sealed || null, problem: saved.problem || null };
    if (!out.problem && out.sealed) {
      var seed = await pqOpenSeed(worldKey, did, out.sealed);
      if (seed) { try { out.pair = await needPqCode().pairFromSeed(seed); out.pair.seed.fill(0); } catch (e) { out.pair = null; } }
      if (!out.pair) out.problem = 'The post-quantum key of this session could not be restored: sign in again.';
    }
    return out;
  }
  function pqWipeSession(p) { if (p && p.pair) { p.pair.secretKey.fill(0); if (p.pair.seed) p.pair.seed.fill(0); } }
  // One passkey prompt that only unlocks the account secret (a random challenge: nothing is signed). Used where the secret has to be in hand BEFORE
  // the passkey signs something that contains a post-quantum signature (a session certificate), which a single prompt cannot do: the secret comes out
  // of the very prompt that signs. Resolves the secret, checked against the record's check value; non-extractable unless `extractable` (only a link, which
  // hands the secret to the new device, asks for that, and the caller lets go of it at once). `rec` needs only credentialId, wrappedAccountSecret and check, so
  // a backup file's object serves too. A refusal after the prompt (the passkey could not open the secret, a secret that is not this identity's) carries
  // `unlockFailed`, so a caller can add its own words.
  async function unlockSecret(rec, diag, step, extractable) {
    var a = await ceremony(diag, step, function () { return navigator.credentials.get({ publicKey: {
      challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required',
      extensions: { prf: { eval: { first: SALT } } } } }); });
    var prf = prfOf(a);
    if (!prf) throw new Error('No PRF output, so the account secret cannot be unlocked.');
    var secret, fail = function (msg) { var e = new Error(msg); e.unlockFailed = true; return e; };
    try { secret = await crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), await prfKek(prf), 'AES-KW', { name: 'HMAC', hash: 'SHA-256' }, extractable === true, ['sign']); }
    catch (e) { throw fail('The passkey could not open the account secret (it may be damaged, or made with another passkey).'); }
    finally { prf.fill(0); }
    if (kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check'))) !== rec.check) throw fail('The account secret did not unlock.');
    return secret;
  }
  // A session certificate with its post-quantum signature added (made BEFORE the passkey signs, because the passkey signs the certificate with it inside:
  // keo-hello.js certError). The authority key it is made with is derived from `secret` and must be the one the log names.
  async function certWithPq(secret, pqState, cert) {
    var P = needPqCode(), pair = await P.authorityKeyPair(secret, pqState.version);
    try {
      if (kd.b64u(pair.publicKey) !== pqState.key) throw new Error('The post-quantum key in this identity\'s record is not the one its account secret makes, so nothing was signed.');
      return Object.assign({}, cert, { pq: await P.makeCertPq(cert, pair, pqState.version) });
    } finally { P.wipe(pair.secretKey, pair.seed); }
  }

  // The authority keys after every event, WITHOUT checking anything: for display only. Whatever decides a signature goes through
  // verifyLog, which does check.
  function keysOf(rec) {
    return kd.listedKeys(logOf(rec));      // follows removals too, and skips events that add no key (add-device, remove-device)
  }
  function summary(rec) {
    var next = rec.inception.state.next, keys = keysOf(rec), rpIds = {};
    keys.forEach(function (k) { rpIds[k.rpId] = true; });
    return {
      did: rec.did, label: rec.label, createdAt: rec.createdAt, rpId: rec.rpId,
      authorityKeys: keys.length,
      // true until a second credential on another rpId is enrolled (a pre-committed `next` key is what makes recovery possible)
      notRecoverable: (next === null || next === undefined) && Object.keys(rpIds).length < 2
    };
  }

  // ---- ceremonies ---------------------------------------------------------------------------------------------------
  // The browser refuses a WebAuthn call from a page that does not have focus ("The operation is not allowed at this time
  // because the page does not have focus."). Creating an identity runs two ceremonies back to back, and the second starts
  // the moment the OS passkey dialog from the first closes, which may be before the browser window has taken focus back
  // (seen with a real authenticator, 2026-11-01; a virtual one never shows it). So each ceremony first waits, up to
  // FOCUS_WAIT_MS, for the page to have focus. If it never does, the call is made anyway and the browser's own error
  // surfaces, now naming the step. `diag` records what each step saw, so a failure can be told apart from a slow focus.
  var FOCUS_WAIT_MS = 15000;
  var AFTER_CREATE_PAUSE_MS = 2000;      // see create, step 5
  function whenFocused(maxMs) {
    return new Promise(function (resolve) {
      var t0 = Date.now();
      if (document.hasFocus()) return resolve({ focused: true, waitedMs: 0 });
      var timer, done = false;
      function finish(f) { if (done) return; done = true; clearInterval(timer); window.removeEventListener('focus', onFocus); resolve({ focused: f, waitedMs: Date.now() - t0 }); }
      function onFocus() { finish(true); }
      window.addEventListener('focus', onFocus);
      timer = setInterval(function () { if (document.hasFocus()) finish(true); else if (Date.now() - t0 > maxMs) finish(false); }, 100);
    });
  }
  // Runs fn() once the page has focus. A failure keeps its error name (callers and tests read it) and gains the step's
  // name and the focus state in its message.
  async function ceremony(diag, step, fn) {
    var hadFocus = document.hasFocus(), f = await whenFocused(FOCUS_WAIT_MS);
    diag.push({ step: step, hadFocusAtStart: hadFocus, focusedAfterWait: f.focused, waitedMs: f.waitedMs });
    try { return await fn(); }
    catch (e) {
      var err = new Error(step + ': ' + (e && e.message) + ' (page has focus now: ' + document.hasFocus() + ')');
      err.name = (e && e.name) || 'Error';
      throw err;
    }
  }

  // The rpId a passkey made on this page is bound to. With rp.id omitted it is the page's host on a web origin, but on an
  // extension page the browser uses the whole origin ("chrome-extension://<id>"), not just the id (checked 2026-11-01: the
  // assertion's rpIdHash matches SHA-256 of the origin, not of location.hostname). Rather than hard-code either, hash the
  // candidates and keep the one the authenticator reports in the first 32 bytes of the authenticator data. An rpId the
  // log records but does not enforce (7.4) should still be the true one.
  async function effectiveRpId(authData) {
    var got = kd.b64u(authData.slice(0, 32)), candidates = [location.origin, location.hostname];
    for (var i = 0; i < candidates.length; i++) {
      if (kd.b64u(await kd.sha256(enc.encode(candidates[i]))) === got) return candidates[i];
    }
    throw new Error('The passkey is bound to an rpId this page cannot account for.');
  }

  // ---- create -------------------------------------------------------------------------------------------------------
  var creating = false;
  function create(opts) {
    if (creating) return Promise.reject(new Error('An identity is already being created.'));
    creating = true;
    return doCreate(opts || {}).then(function (r) { creating = false; return r; }, function (e) { creating = false; throw e; });
  }

  async function doCreate(opts) {
    var label = cleanLabel(opts.label);
    var rpId;                                        // what the passkey is bound to; read from the creation response below
    var diag = [];
    // Before any passkey is made: an identity without its key would need the later event, and a passkey left behind by a refusal here is clutter.
    if (MAIL_KEY_IN_INCEPTION && (!window.keoMailKey || !window.keoMlkem)) throw new Error('The mail key code is not loaded in this page, so an identity cannot be made.');
    if (PQ_PRODUCE_ENABLED) needPqCode();

    // 1. the passkey. rp.id is omitted on purpose: the default is this origin's host, i.e. the extension id.
    var cred = await ceremony(diag, 'creating the passkey', function () { return navigator.credentials.create({ publicKey: {
      rp: { name: 'keo' }, user: { id: rnd(16), name: label, displayName: label }, challenge: rnd(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],      // ES256 only: the log's verifier handles nothing else
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: { prf: { eval: { first: SALT } } } } }); });
    if (cred.response.getPublicKeyAlgorithm() !== -7) throw new Error('This authenticator did not make an ES256 passkey.');
    rpId = await effectiveRpId(new Uint8Array(cred.response.getAuthenticatorData()));
    var credentialId = kd.b64u(cred.rawId);
    var authJwk = plainEcJwk(await crypto.subtle.exportKey('jwk', await crypto.subtle.importKey('spki',
      cred.response.getPublicKey(), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])));
    var prfAtCreate = prfOf(cred);
    var attachment = cred.authenticatorAttachment || null;

    // 2 + 3. secret, discovery key, device key
    var secret = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);
    var disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
    var deviceKey = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    var deviceJwk = plainEcJwk(await crypto.subtle.exportKey('jwk', deviceKey.publicKey));
    var deviceId = kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(deviceJwk))));
    // Post-quantum keys (PQ_PRODUCE_ENABLED): the authority key and this device's key, both made from the secret. The inception names the authority key
    // and a commitment to the device's, so the DID (a hash of the inception) pins both. The secret halves are overwritten below, whatever happens.
    var pqAuth = null, pqDev = null;
    if (PQ_PRODUCE_ENABLED) { pqAuth = await window.keoPq.authorityKeyPair(secret, 1); pqDev = await window.keoPq.deviceKeyPair(secret, 1, deviceId); }
    try {

    // 4. the inception event and the DID
    var now = new Date().toISOString();
    var mailEntry = MAIL_KEY_IN_INCEPTION ? await window.keoMailKey.entryFor(secret, 1) : null;   // public part only: { alg, version: 1, key }
    var inception = { v: 1, type: 'inception', seq: 0, prev: null, time: now, state: {
      authority: { threshold: 1, keys: [{ id: credentialId, jwk: authJwk, rpId: rpId, kind: attachment === 'cross-platform' ? 'security-key' : 'platform', addedAt: now }] },
      next: null,
      // The device key this identity was made on. Listing it here is what lets the inception signature delegate it.
      devices: [{ id: deviceId, jwk: deviceJwk, addedAt: now }],
      recovery: { guardians: [], threshold: 2, delayDays: 3 },
      discovery: { key: disc.publicZ32, version: 1 },
      services: [], claims: { handles: [] }, revoked: [] } };
    if (mailEntry) inception.state.encryption = mailEntry;
    if (pqAuth) {
      inception.state.pq = { v: 1, alg: window.keoPq.ALG, version: 1, key: kd.b64u(pqAuth.publicKey) };
      inception.state.devices[0].pq = await window.keoPq.commitment(pqDev.publicKey);
    }
    var H = await kd.eventHash(inception);
    var did = kd.didFor(disc.publicZ32, kd.b64u(H));

    // 5. signatures: the new passkey over H(e), the discovery key over H(e)
    // A short pause first. Checked 2026-12-02 on one machine (a desktop computer's built-in authenticator, the browser's own test build, a person
    // answering): a request for this passkey made about 45 ms after it was created was offered only the phone and the security key,
    // never the built-in authenticator (keo's own create, twice; a probe with the same request and no pause, once), while the same request
    // after a pause of 2 s was answered by the built-in authenticator (the probe, once), and so was the first request of two probe runs that
    // went through the script between the create and the get (a gap that was not timed). One trial of the pause, no measurement of how short
    // it can be, no other machine, no other authenticator.
    // The pause is not needed by an authenticator that does not behave this way, and costs a person making a new identity two seconds.
    await new Promise(function (resolve) { setTimeout(resolve, AFTER_CREATE_PAUSE_MS); });
    var assertion = await ceremony(diag, 'signing the new identity', function () { return navigator.credentials.get({ publicKey: {
      challenge: H, allowCredentials: [{ type: 'public-key', id: cred.rawId }], userVerification: 'required',
      extensions: { prf: { eval: { first: SALT } } } } }); });
    var prf = prfAtCreate || prfOf(assertion);
    if (!prf) throw new Error('This authenticator did not return a PRF output, so it cannot protect the account secret.');
    var sigs = {
      discovery: kd.b64u(await crypto.subtle.sign({ name: 'Ed25519' }, disc.privateKey, H)),
      authority: [assertionSig(credentialId, assertion)] };
    // the possession proof of the post-quantum key, and the attestation of the log's end (the inception alone: seq 0, head H)
    var pqHead = null;
    if (pqAuth) {
      sigs.pq = window.keoPq.authoritySig('inception', H, pqAuth, 1);
      pqHead = window.keoPq.makeHead(did, 0, H, pqAuth, 1);
    }

    // 6. never store something the verifier would reject
    var v = await kd.verifyInception({ inception: inception, sigs: sigs });
    if (!v.ok || v.did !== did) throw new Error('The new identity did not verify: ' + (v.error || 'DID mismatch'));
    if (pqAuth) {
      var headWhy = await window.keoPq.verifyHead({ inception: inception, sigs: sigs, events: [], pqHead: pqHead }, did, inception.state.pq);
      if (headWhy) throw new Error('The new identity\'s post-quantum attestation did not verify: ' + headWhy);
    }

    // 7. wrap the secret under the passkey's PRF output, then keep the record
    var wrapped = await crypto.subtle.wrapKey('raw', secret, await prfKek(prf), 'AES-KW');
    var check = kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check')));
    var rec = {
      did: did, label: label, createdAt: now, rpId: rpId, credentialId: credentialId,
      inception: inception, sigs: sigs,
      wrappedAccountSecret: kd.b64u(wrapped), check: check,
      deviceKey: { privateKey: deviceKey.privateKey, publicKey: deviceKey.publicKey, publicJwk: deviceJwk },
      discoveryKey: disc.privateKey
    };
    if (pqHead) rec.pqHead = pqHead;
    await dbPut(rec);
    // Signing in as the identity just made: the secret is in hand, and the inception's own authority signature is the
    // delegation of this device (cert.via = 'inception': a verifier checks the device key against the verified inception's
    // state.devices). Only when nobody is signed in: the world can ask for an identity to be made, and that must not swap
    // the session a person is using.
    var certSigned = null;     // for an identity with post-quantum keys: { signed: true } or { signed: false, why }; null when this call started no session
    if (!session) {
      var startCert = {
        v: 1, via: 'inception', did: did, devicePubKeyJwk: deviceJwk, authorityKeyId: credentialId,
        issuedAt: now, exp: new Date(Date.parse(now) + SESSION_MS).toISOString(), aud: location.origin, scope: SESSION_SCOPE.slice(),
        assertion: { authenticatorData: sigs.authority[0].authenticatorData, clientDataJSON: sigs.authority[0].clientDataJSON, signature: sigs.authority[0].signature }
      };
      // An identity WITH post-quantum keys must end creation with a certificate its passkey signed, with the post-quantum half inside it (signInPq says why the
      // passkey signs over it): the inception certificate has no passkey signature over a session, and a peer, a card check and a host refuse it for such an
      // identity ("the delegation is one that no passkey signed"). That is a THIRD prompt, after the one that signed the inception. The record is already kept, so a
      // prompt that is turned down or fails does not undo the identity: the session starts on the inception certificate as before (this device can use it, others
      // refuse it) and the answer says so, so the person is told to sign in again. It is never lengthened: the new certificate lasts SESSION_MS from now.
      if (pqAuth) {
        try {
          var nowC = Date.now();
          var certPq = await certWithPq(secret, inception.state.pq, { v: 1, did: did, devicePubKeyJwk: deviceJwk, issuedAt: new Date(nowC).toISOString(),
            exp: new Date(nowC + SESSION_MS).toISOString(), aud: location.origin, scope: SESSION_SCOPE.slice(), authorityKeyId: credentialId });
          var certChallenge = await kd.eventHash(certPq);
          var certAssertion = await ceremony(diag, 'signing in to the new identity', function () { return navigator.credentials.get({ publicKey: {
            challenge: certChallenge, allowCredentials: [{ type: 'public-key', id: cred.rawId }], userVerification: 'required' } }); });
          var certSig = assertionSig(credentialId, certAssertion);
          if (!(await kd.verifyAssertion(certSig, authJwk, certChallenge))) throw new Error('The passkey assertion did not verify.');
          startCert = Object.assign({}, certPq, { assertion: { authenticatorData: certSig.authenticatorData, clientDataJSON: certSig.clientDataJSON, signature: certSig.signature } });
          certSigned = { signed: true };
        } catch (e) { certSigned = { signed: false, why: (e && e.message) || 'The passkey did not sign the session.' }; }
      }
      await startSession(rec, secret, await worldKeyFrom(secret), startCert, pqDev ? { version: 1, deviceId: deviceId, pair: pqDev, problem: null } : null);
      pqDev = null;       // the session holds the pair now (and has overwritten its seed); it is not wiped below
    }
    var out = summary(rec);
    if (certSigned) { out.certSigned = certSigned.signed; if (!certSigned.signed) { out.signInAgain = true; out.certWhy = certSigned.why; } }
    out.session = sessionInfo();
    out.prfAtCreate = !!prfAtCreate;
    out.authenticatorAttachment = attachment;
    // what kind of authenticator answered (not part of the log): e.g. ["internal"] for a built-in platform authenticator,
    // ["usb"], ["hybrid"] for a phone
    out.transports = typeof cred.response.getTransports === 'function' ? cred.response.getTransports() : [];
    out.diag = diag;
    return out;
    } finally { if (pqAuth) window.keoPq.wipe(pqAuth.secretKey, pqAuth.seed); if (pqDev) window.keoPq.wipe(pqDev.secretKey, pqDev.seed); }
  }

  // ---- the rest ------------------------------------------------------------------------------------------------------
  function list() {
    return dbAll().then(function (recs) { return recs.sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; }).map(summary); });
  }
  function rename(args) {
    return dbGet(String(args.did)).then(function (rec) {
      if (!rec) throw new Error('No such identity on this device.');
      rec.label = cleanLabel(args.label);
      return dbPut(rec).then(function () { return summary(rec); });
    });
  }
  // Removes the record from THIS device. The passkey stays in the authenticator (a web page cannot delete one), and
  // without the record its wrapped secret is gone.
  function remove(args) { return dbDelete(String(args.did)).then(function () { return true; }); }

  // ---- sign-in and the session ----------------------------------------------------------------------------------------
  // Signing in is ONE passkey prompt that does two things: it unlocks the account secret (PRF) and it delegates the device
  // key (7.6). The assertion's challenge is H(cert) where cert = { v, did, devicePubKeyJwk, issuedAt, exp, aud, scope,
  // authorityKeyId }, so the same authority key that signed the inception vouches for this device for a limited time.
  //   - aud is this extension's origin: the certificate is for this shell and its world, not for a host. A host will want
  //     its own (registering with a host, a later step).
  //   - scope names what the session is for. The strings are this prototype's own and nothing enforces them yet.
  //   - exp: SESSION_MS after sign-in. A session that has expired is ended; it is never renewed without a prompt.
  // The session is held in this page's memory. The world can read the public part (session.current) and can neither start,
  // extend nor swap it, and never receives a key. Ending it is open to the world (it only lowers privilege).
  //
  // SURVIVING A REFRESH. A refresh of the tab destroys this page's memory, and a passkey prompt on every refresh made the
  // app unusable, so the session is also kept in IndexedDB (keo-session: the public part and the world key, a NON-extractable
  // key) and found again by an id in this tab's sessionStorage. What that costs: while the record exists, anyone who can read
  // this browser profile's files can use the world key without the passkey (the identity's own secret stays wrapped under
  // the passkey either way). So the record is short-lived: the live tab refreshes its 'seen' time every HEARTBEAT_MS, a
  // record is resumed only if it was seen within RESUME_WINDOW_MS, and a record not seen for longer is deleted by the next
  // page that loads. A tab closed for longer than that, or a browser restart, needs the passkey again. sessionStorage is
  // per tab, so another tab never picks up this one's session.
  var SESSION_MS = 12 * 60 * 60 * 1000;
  var SESSION_SCOPE = ['world:read', 'world:write', 'sign'];
  var HEARTBEAT_MS = 20 * 1000, RESUME_WINDOW_MS = 2 * 60 * 1000;
  var SESSION_DB = 'keo-session', SESSION_STORE = 's', TAB_KEY = 'keo.session';
  var session = null;      // { id, info, worldKey, place, pq, timer, beat }; pq is null for an identity with no post-quantum keys (see pqForSession)
  var groupRun = null;     // the group-key opening that signing in started: { sid, state, report, error, promise } (see "group keys" below)

  function sessionDb() {
    return new Promise(function (res, rej) {
      var q = indexedDB.open(SESSION_DB, 1);
      q.onupgradeneeded = function () { q.result.createObjectStore(SESSION_STORE, { keyPath: 'id' }); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(q.error); };
    });
  }
  function sessionTx(mode, fn) {
    return sessionDb().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(SESSION_STORE, mode), out;
        try { out = fn(t.objectStore(SESSION_STORE)); } catch (e) { db.close(); return rej(e); }
        t.oncomplete = function () { db.close(); res(out && 'result' in out ? out.result : undefined); };
        t.onabort = t.onerror = function () { db.close(); rej(t.error || new Error('session store transaction failed')); };
      });
    });
  }
  function tabId(set) {
    try { if (set === null) sessionStorage.removeItem(TAB_KEY); else if (set) sessionStorage.setItem(TAB_KEY, set); else return sessionStorage.getItem(TAB_KEY); } catch (e) {}
    return null;
  }
  function saveSession() {
    if (!session) return Promise.resolve();
    // pq: only the sealed seed and words, never a key (pqSealSeed)
    var pq = session.pq ? { version: session.pq.version, deviceId: session.pq.deviceId, sealed: session.pq.sealed, problem: session.pq.problem } : null;
    return sessionTx('readwrite', function (st) { return st.put({ id: session.id, info: session.info, worldKey: session.worldKey, place: session.place || null, pq: pq, seen: Date.now() }); }).catch(function () {});
  }
  // Records nobody has touched within the window belong to a tab that is gone (or a browser that was closed).
  function purgeStale() {
    return sessionTx('readwrite', function (st) {
      var c = st.openCursor();
      c.onsuccess = function () { var cur = c.result; if (!cur) return; if (Date.now() - cur.value.seen > RESUME_WINDOW_MS) cur.delete(); cur.continue(); };
    }).catch(function () {});
  }

  // Code in THIS page that holds things which belong to the session (the open connections, messages waiting for the world) asks to
  // be told when it ends, however it ends: sign-out, expiry, removal of the identity. Called once per ended session, after the
  // session is gone, so a listener that looks for it finds nobody signed in.
  var endListeners = [];
  function onEnd(fn) { endListeners.push(fn); }

  // Code in THIS page (the backup copies) asks to be told when a log kept here has just got longer: `fn(did, kind)` where kind is 'device' (a device was linked) or
  // 'mailkey'. Called after the log is written, never for a rename (the log did not change), never for an identity made or put back (those have their own paths),
  // and never holding up the caller: a listener that throws or answers late changes nothing here. A page that wants its answer keeps its own promise.
  var logListeners = [];
  function onLogGrew(fn) { logListeners.push(fn); }
  function logGrew(did, kind) { logListeners.forEach(function (fn) { try { Promise.resolve(fn(did, kind)).catch(function () {}); } catch (e) {} }); }
  // How many events the signed-in identity's kept log holds (the inception is not counted). For code in THIS page only.
  async function eventCount(args) {
    var did = String(args && args.did);
    if (!session || session.info.did !== did) throw new Error('Sign in as this identity first.');
    var rec = await dbGet(did);
    if (!rec) throw new Error('This identity is no longer on this device.');
    return (rec.events || []).length;
  }

  function endSession() {
    if (session) {
      if (session.timer) clearTimeout(session.timer);
      if (session.beat) clearInterval(session.beat);
      var id = session.id;
      pqWipeSession(session.pq);
      session = null;
      groupRun = null;   // the opening of group keys stops at its next step (it asks whether its session is still the one that started it)
      tabId(null);
      endListeners.forEach(function (fn) { try { fn(); } catch (e) {} });
      return sessionTx('readwrite', function (st) { return st.delete(id); }).catch(function () {});
    }
    return Promise.resolve();
  }
  // Public view of the session: plain data, safe to hand to the world. The certificate is a public document.
  function sessionInfo() { return session ? session.info : null; }
  function current() { return Promise.resolve(sessionInfo()); }
  function signOut() { return endSession().then(function () { return true; }); }
  // For code in THIS page only (the saved-worlds store). Never put it behind a bridge op: it is the key that decrypts
  // everything the identity has saved. Null when nobody is signed in.
  function sessionWorldKey() { return session ? { did: session.info.did, key: session.worldKey } : null; }
  // Where this tab is, when it is somewhere a refresh should return to: a wiki page ({ kind: 'wiki', id }) or the wiki's index, with the page open
  // in it if one is ({ kind: 'wikiindex', id: <page id> | null }), or the postcards page ({ kind: 'postcards', view }). It is kept in this tab's
  // session record, so it goes with the session: a refresh finds it again, and signing out, expiry and removing the identity delete it with the
  // record, and a tab that was closed leaves it to go stale with the record. It names a page, so it is exactly as private as the record is (the
  // world key sits beside it). For code in THIS page only: never behind a bridge op, and the world never reads it. Plain data or null.
  // Anything else, and anything of another shape, is no place: what is read back from the record goes through the same cleaning.
  function cleanPlace(p) {
    if (!p || typeof p !== 'object') return null;
    if (p.kind === 'wiki' && typeof p.id === 'string') return { kind: 'wiki', id: p.id };
    if (p.kind === 'wikiindex') return { kind: 'wikiindex', id: typeof p.id === 'string' ? p.id : null };
    // A constellation's lounge: only the address (host/c/name, at most 300 characters); the shell checks it is still on the list before going back to it.
    if (p.kind === 'lounge' && typeof p.address === 'string' && p.address.length <= 300) return { kind: 'lounge', address: p.address };
    if (p.kind === 'postcards') return { kind: 'postcards', view: p.view === 'stamps' ? 'stamps' : 'studio' };
    return null;
  }
  function place() { return session && session.place ? session.place : null; }
  function setPlace(p) {
    if (!session) return Promise.resolve(false);
    session.place = cleanPlace(p);
    return saveSession().then(function () { return true; });
  }

  function armSession(id, info, worldKey, place, pq) {
    var left = Date.parse(info.exp) - Date.now();
    var timer = setTimeout(function () { if (session && session.info === info) endSession(); }, Math.max(0, left));
    var beat = setInterval(function () { if (session && session.id === id) saveSession(); }, HEARTBEAT_MS);
    session = { id: id, info: info, worldKey: worldKey, place: cleanPlace(place), pq: pq || null, timer: timer, beat: beat };
  }
  // The key for saved worlds: one HMAC output of the secret under its own label, kept as a non-extractable AES-GCM key. The
  // label is all that separates it from the discovery seed and the check value, so it is never reused.
  async function worldKeyFrom(secret) {
    var wk = new Uint8Array(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/worlds/v1')));
    var key = await crypto.subtle.importKey('raw', wk, 'AES-GCM', false, ['encrypt', 'decrypt']);
    wk.fill(0);
    return key;
  }
  // Starts the session for an identity whose secret was just unlocked (or just made). cert carries its own assertion.
  // `pqMat` is what pqDeviceMaterial made for an identity that has post-quantum keys (this device's key to sign with), else absent.
  async function startSession(rec, secret, worldKey, cert, pqMat) {
    await endSession();
    var id = kd.b64u(rnd(16));
    var info = { did: rec.did, label: rec.label, issuedAt: cert.issuedAt, exp: cert.exp, cert: cert };
    armSession(id, info, worldKey, null, await pqForSession(worldKey, rec.did, pqMat));
    tabId(id);
    await saveSession();
    return info;
  }

  // Called once when a page loads, before anything is shown: picks this tab's session up again after a refresh. Null when
  // there is none, it has expired, or it was not seen within the window (the tab was closed for a while).
  async function resume() {
    await purgeStale();
    var id = tabId();
    if (!id || session) return sessionInfo();
    var rec = await sessionTx('readonly', function (st) { return st.get(id); }).catch(function () { return null; });
    if (!rec || Date.now() - rec.seen > RESUME_WINDOW_MS || Date.parse(rec.info.exp) <= Date.now()) { tabId(null); return null; }
    var ident = await dbGet(rec.info.did);
    if (!ident) { tabId(null); return null; }
    armSession(rec.id, rec.info, rec.worldKey, rec.place, await pqFromSaved(rec.worldKey, rec.info.did, rec.pq));
    await saveSession();
    return sessionInfo();
  }

  // Unlock and delegate with one passkey prompt, check the answer against the authority key in the identity's own log, unwrap
  // the account secret non-extractable and compare it with its stored check value, and start the session. Returns plain data.
  async function signIn(args) {
    var rec = await dbGet(String(args.did));
    if (!rec) throw new Error('No such identity on this device.');
    // An identity with post-quantum keys signs in by its own path (two prompts). A classical one goes on exactly as it always did.
    if (looksPq(rec)) {
      var early = await kd.verifyLog(logOf(rec));
      if (early.ok && early.state.pq) return signInPq(rec, early);
    }
    var now = Date.now(), diag = [];
    var cert = { v: 1, did: rec.did, devicePubKeyJwk: rec.deviceKey.publicJwk, issuedAt: new Date(now).toISOString(),
      exp: new Date(now + SESSION_MS).toISOString(), aud: location.origin, scope: SESSION_SCOPE.slice(), authorityKeyId: rec.credentialId };
    var challenge = await kd.eventHash(cert);
    var a = await ceremony(diag, 'unlocking with the passkey', function () { return navigator.credentials.get({ publicKey: {
      challenge: challenge, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required',
      extensions: { prf: { eval: { first: SALT } } } } }); });
    // the key is looked up in the log AFTER its events: a passkey added by a later event (one made on another origin) is not in the inception
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
    var sig = assertionSig(rec.credentialId, a);
    if (!key || !(await kd.verifyAssertion(sig, key.jwk, challenge))) throw new Error('The passkey assertion did not verify.');
    var prf = prfOf(a);
    if (!prf) throw new Error('No PRF output on sign-in.');
    var secret = await crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), await prfKek(prf), 'AES-KW',
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    if (kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check'))) !== rec.check) throw new Error('The account secret did not unlock.');
    var msg = rnd(16), dsig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, rec.deviceKey.privateKey, msg);
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, rec.deviceKey.publicKey, dsig, msg))) throw new Error('The device key did not verify.');
    var info = await startSession(rec, secret, await worldKeyFrom(secret),
      Object.assign({}, cert, { assertion: { authenticatorData: sig.authenticatorData, clientDataJSON: sig.clientDataJSON, signature: sig.signature } }));

    var out = summary(rec);
    out.assertionOrigin = JSON.parse(new TextDecoder().decode(a.response.clientDataJSON)).origin;
    out.secretNonExtractable = secret.extractable === false;
    out.session = info;
    // Does the mail key the log publishes (if it publishes one) belong to this device's secret? A person who is shown a "no" here is being told that
    // somebody holding one of their passkeys published a key of their own, and mail sent to this identity is being read by them.
    out.mailKey = await mailKeyCheck(secret, folded.state);
    out.groupKeys = startGroupKeys(secret, folded.state, out.mailKey);
    out.diag = diag;
    return out;
  }

  // Signing in as an identity WITH post-quantum keys: TWO passkey prompts, not one. The session certificate must carry a post-quantum signature that the
  // passkey then signs over (keo-hello.js certError checks the passkey's signature over the certificate WITH it, so that a build from before the layer
  // still verifies the passkey half), and that signature needs a key made from the account secret, which comes out of a passkey prompt. A single
  // prompt that both unlocks the secret and signs the certificate cannot contain a signature made from what it unlocks. (pq-format.md 4.6 said "no new
  // prompt": that is wrong for this order.) The first prompt only unlocks (a random challenge), the second signs the finished certificate.
  async function signInPq(rec, folded) {
    var P = needPqCode(), diag = [];
    var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
    if (!key) throw new Error('This device\'s passkey is not in the identity\'s log.');
    var secret = await unlockSecret(rec, diag, 'unlocking the account secret');
    var now = Date.now();
    var cert = await certWithPq(secret, folded.state.pq, { v: 1, did: rec.did, devicePubKeyJwk: rec.deviceKey.publicJwk, issuedAt: new Date(now).toISOString(),
      exp: new Date(now + SESSION_MS).toISOString(), aud: location.origin, scope: SESSION_SCOPE.slice(), authorityKeyId: rec.credentialId });
    var challenge = await kd.eventHash(cert);
    var a = await ceremony(diag, 'signing in', function () { return navigator.credentials.get({ publicKey: {
      challenge: challenge, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } }); });
    var sig = assertionSig(rec.credentialId, a);
    if (!(await kd.verifyAssertion(sig, key.jwk, challenge))) throw new Error('The passkey assertion did not verify.');
    var msg = rnd(16), dsig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, rec.deviceKey.privateKey, msg);
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, rec.deviceKey.publicKey, dsig, msg))) throw new Error('The device key did not verify.');
    var mat = await pqDeviceMaterial(secret, folded.state.pq, folded.state.devices, rec.deviceKey.publicJwk);
    var info;
    try {
      info = await startSession(rec, secret, await worldKeyFrom(secret),
        Object.assign({}, cert, { assertion: { authenticatorData: sig.authenticatorData, clientDataJSON: sig.clientDataJSON, signature: sig.signature } }), mat);
    } catch (e) { if (mat.pair) P.wipe(mat.pair.secretKey, mat.pair.seed); throw e; }
    var out = summary(rec);
    out.assertionOrigin = JSON.parse(new TextDecoder().decode(a.response.clientDataJSON)).origin;
    out.secretNonExtractable = secret.extractable === false;
    out.session = info;
    out.pq = { version: folded.state.pq.version, ok: !mat.problem, error: mat.problem };
    out.mailKey = await mailKeyCheck(secret, folded.state);
    out.groupKeys = startGroupKeys(secret, folded.state, out.mailKey);
    out.diag = diag;
    return out;
  }
  // The signed-in device's post-quantum signature over `bytes` for `purpose` ('statement' or 'wiki': keo-pq.js PURPOSES), or null when the identity has no
  // post-quantum keys (a message of such an identity carries none). Like signWithDevice: never behind a bridge op (it signs whatever it is given), no
  // prompt. The key is made from the account secret, so this proves "whoever holds the secret", NOT "this device" (pq-format.md 4.3). An identity that has
  // keys and a session that cannot sign with them is an error in words, never a quiet classical message that every verifier would refuse.
  async function devicePq(bytes, did, purpose) {
    if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
    var p = session.pq;
    if (!p) return null;
    if (!p.pair) throw new Error(p.problem || 'This session cannot sign with the identity\'s post-quantum key: sign in again.');
    return window.keoPq.deviceSig(purpose, bytes, p.pair, p.version);
  }

  // For code in THIS page only (the peer handshake, keo-p2p.js): what a stranger needs to check a signature of the signed-in
  // identity's device key (keo-hello.js): the inception with its signatures and the session's delegation certificate. Public
  // documents all of them, but kept off the bridge so the world is not handed more than session.current gives it.
  async function deviceProof() {
    if (!session) throw new Error('Sign in first.');
    var info = session.info, rec = await dbGet(info.did);
    if (!rec) throw new Error('This identity is no longer on this device.');
    var proof = { did: rec.did, inception: rec.inception, sigs: rec.sigs, events: rec.events || [], cert: info.cert };
    // the post-quantum attestation of the log's end travels with the log it attests (nothing in this build makes one yet: a record has one only if it was kept with one)
    if (rec.pqHead !== undefined) proof.pqHead = rec.pqHead;
    return proof;
  }
  // Signs `bytes` with the device key of the identity `did`, which must still be the one signed in. Never put it behind a
  // bridge op: it signs whatever it is given, so the world could make this device vouch for anything. Callers decide what is
  // signed. No passkey prompt: the device key is what the session's certificate delegates, for as long as the session lasts.
  // Resolves to the raw ECDSA signature (base64url).
  async function signWithDevice(bytes, did) {
    if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
    var rec = await dbGet(did);
    if (!rec) throw new Error('This identity is no longer on this device.');
    if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
    return kd.b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, rec.deviceKey.privateKey, bytes));
  }

  // A delegation certificate for ONE keo-server host (keo-server lib/statement.js): the same document signIn makes, with `aud` the
  // host's origin instead of this extension's, so a host never receives something that works anywhere else and the shell's own certificate
  // is never shown to a host. For code in THIS page only (keo-hostclient.js): never behind a bridge op, because it spends a passkey prompt
  // and hands out a signed delegation.
  //   args: { did, origin (the host's origin as keo-hostclient.js spells it), via (optional: 'inception') }
  // Without `via` it is ONE passkey prompt (no PRF, the account secret is not needed: the session already holds it), checked against the
  // authority key in the identity's own log like signIn does. With via 'inception' there is NO prompt: the certificate has no passkey signature
  // and a host accepts it only for a device the identity's INCEPTION lists, and only for that device's first 12.5 hours (statement.js
  // FIRST_SESSION_MS), so it is for an identity just made on this device and is refused here for any other. Either way it ends no later than
  // the session does, and it is for the device the session is using (signWithDevice signs the statement with that key).
  var HOST_FIRST_SESSION_MS = 12 * 60 * 60 * 1000 + 30 * 60 * 1000, HOST_CERT_MIN_MS = 60 * 1000;
  async function hostCertificate(args) {
    var did = String(args.did), origin = String(args.origin);
    if (!/^https?:\/\/[^\s\/]+$/.test(origin)) throw new Error('That is not the origin of a host.');
    if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
    var rec = await dbGet(did);
    if (!rec) throw new Error('This identity is no longer on this device.');
    var now = Date.now(), diag = [];
    var cert = { v: 1, did: rec.did, devicePubKeyJwk: rec.deviceKey.publicJwk, issuedAt: new Date(now).toISOString(), exp: null,
      aud: origin, scope: SESSION_SCOPE.slice(), authorityKeyId: rec.credentialId };
    var end = Math.min(now + SESSION_MS, Date.parse(session.info.exp));
    var pqFolded = null;
    if (looksPq(rec)) { var f0 = await kd.verifyLog(logOf(rec)); if (f0.ok && f0.state.pq) pqFolded = f0; }
    if (args.via === 'inception' && pqFolded) throw new Error('This identity has post-quantum keys, so a host needs its passkey to vouch for this device.');
    if (args.via === 'inception') {
      var jwk = rec.deviceKey.publicJwk, listed = ((rec.inception.state && rec.inception.state.devices) || []).some(function (d) {
        return d && d.jwk && plainEcJwk(d.jwk).x === plainEcJwk(jwk).x && plainEcJwk(d.jwk).y === plainEcJwk(jwk).y; });
      if (!listed) throw new Error('This device is not listed in the identity\'s first record, so it needs its passkey to be vouched for.');
      end = Math.min(end, Date.parse(rec.inception.time) + HOST_FIRST_SESSION_MS);
      if (!(end - now >= HOST_CERT_MIN_MS)) throw new Error('This device\'s first session has run out: use the passkey.');
      cert.via = 'inception';
      cert.exp = new Date(end).toISOString();
      return cert;
    }
    if (!(end - now >= HOST_CERT_MIN_MS)) throw new Error('This session is about to end: sign in again first.');
    cert.exp = new Date(end).toISOString();
    if (pqFolded) {
      // two prompts, for the reason signInPq gives: the first unlocks the secret, the second signs the certificate with the post-quantum signature in it
      var pkey = pqFolded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
      if (!pkey) throw new Error('This device\'s passkey is not in the identity\'s log.');
      var psecret = await unlockSecret(rec, diag, 'unlocking the account secret for a host');
      var pcert = await certWithPq(psecret, pqFolded.state.pq, cert);
      var pchallenge = await kd.eventHash(pcert);
      var pa = await ceremony(diag, 'vouching for this device to a host', function () { return navigator.credentials.get({ publicKey: {
        challenge: pchallenge, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } }); });
      var psig = assertionSig(rec.credentialId, pa);
      if (!(await kd.verifyAssertion(psig, pkey.jwk, pchallenge))) throw new Error('The passkey assertion did not verify.');
      if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
      return Object.assign({}, pcert, { assertion: { authenticatorData: psig.authenticatorData, clientDataJSON: psig.clientDataJSON, signature: psig.signature } });
    }
    var challenge = await kd.eventHash(cert);
    var a = await ceremony(diag, 'vouching for this device to a host', function () { return navigator.credentials.get({ publicKey: {
      challenge: challenge, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } }); });
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
    var sig = assertionSig(rec.credentialId, a);
    if (!key || !(await kd.verifyAssertion(sig, key.jwk, challenge))) throw new Error('The passkey assertion did not verify.');
    // the person may have signed out, or in as somebody else, while the prompt was open
    if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
    return Object.assign({}, cert, { assertion: { authenticatorData: sig.authenticatorData, clientDataJSON: sig.clientDataJSON, signature: sig.signature } });
  }

  // ---- the same identity on another origin -------------------------------------------------------------------------------
  // A passkey is bound to the origin it was made on. To use an identity on another origin (the desktop app, a new extension id) a
  // SECOND passkey is made there and added to the identity's log by an event (keo-did.js add-authority), and the account secret is
  // carried over so the new passkey can wrap it. The data sealed under the secret (saved worlds, the local library) then opens on
  // both. Three messages, each plain JSON, so any channel can carry them (the connection two devices already make, a file):
  //   1. NEW side  enrollRequest()           -> request   { key, device, ecdh } : public data only. The passkey is made here.
  //   2. OLD side  enrollGrant(did, request) -> grant     : the event signed by an existing passkey, and the secret sealed to the
  //                                                        request's ecdh key. ONE prompt: it signs the event and unlocks the secret.
  //   3. NEW side  enrollComplete(grant)     -> done      : this side's passkey co-signs, the secret is wrapped under it and kept.
  //      OLD side  enrollAccept(done)                     : takes the finished event into its own log (the logs are then equal).
  // Nothing here is meant for the world, and none of it is behind a bridge op. The reason is the words below.
  //
  // WHAT STOPS A STRANGER GETTING THE SECRET. The request travels over a channel nobody has vouched for, so a request swapped on the
  // way would make the old side seal the secret to the wrong key. Both ends therefore show eight words for the request
  // (keo-fingerprint.js requestWords) and the person compares them; enrollGrant will not run without the words the person TYPED, and
  // checks them against the request it was given. The same holds the other way: a forged grant (an attacker's own identity, adding
  // this side's key) would give the new side an identity it does not want, so enrollComplete needs the words of the identity's DID as
  // read from the old device. The words must come from a dialog the SHELL draws: a caller that could supply them could compute them.
  // A pending request lives in this page's memory only. If the page is closed after the passkey was made, the passkey stays
  // unused in the authenticator (a page cannot delete one) and the person starts again.
  //
  // HYBRID (version 2). The first version sealed the secret under an ECDH P-256 exchange alone, so anyone who kept a request and its grant
  // could open the grant once a quantum computer can break P-256: the account secret, and everything sealed under it, with it. Version 2
  // adds an X-Wing key (keo-mlkem.js: X25519 with ML-KEM-768) to the request, and the grant carries the ciphertext for it; the sealing key
  // is derived from BOTH shared secrets, so an attacker needs to break both. The request's eight words cover the whole request, the X-Wing
  // key included, so a key swapped on the way changes the words. The new side that asked for version 2 REFUSES a version 1 grant (it never
  // falls back: a downgrade would be invisible to the person). A version 1 request (an older build on the new side) can still be answered,
  // by the old classical way, while ENROLL_CLASSICAL_REQUESTS is true; the dialog says so.
  var pendingEnroll = null;
  var ENROLL_OK_KINDS = ['platform', 'security-key'];
  var ENROLL_PQ_ALG = 'x-wing', ENROLL_PQ_KEY_BYTES = 1216, ENROLL_PQ_CT_BYTES = 1120;
  // What a NEW side asks for. False makes version 1 requests exactly as an older build did; it exists so a test can stand for one, and
  // so the build can be switched back if a device that cannot answer version 2 has to be linked. Never a parameter.
  var ENROLL_HYBRID_REQUESTS = true;
  // Whether this side, as the OLD side, still answers a version 1 request (classical only). Turn off when no such device is expected.
  var ENROLL_CLASSICAL_REQUESTS = true;

  function enrollText(req) { return kd.canonicalJson(req); }
  function exactBytes(s, n) { try { var r = kd.unb64u(s); return typeof s === 'string' && /^[A-Za-z0-9_-]+$/.test(s) && r.length === n && kd.b64u(r) === s; } catch (e) { return false; } }
  function wipeBytes() { for (var i = 0; i < arguments.length; i++) if (arguments[i] && arguments[i].fill) arguments[i].fill(0); }
  function needPq() { if (!window.keoMlkem || !window.keoMlkem.xwing) throw new Error('The code that protects a link against future computers is not loaded in this page.'); return window.keoMlkem.xwing; }
  async function deviceIdOf(jwk) { return kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(plainEcJwk(jwk))))); }
  // Rebuilds a request from its known members only, so nothing else a sender added can enter the log; throws on anything malformed.
  async function cleanRequest(req) {
    var bad = new Error('That is not a valid request to add a device.');
    if (!req || (req.v !== 1 && req.v !== 2) || req.kind !== 'enroll-request' || !req.key || !req.device || !req.ecdh) throw bad;
    if (req.v === 2 && (!req.pq || typeof req.pq !== 'object' || Object.keys(req.pq).some(function (m) { return m !== 'alg' && m !== 'key'; }) ||
        req.pq.alg !== ENROLL_PQ_ALG || !exactBytes(req.pq.key, ENROLL_PQ_KEY_BYTES))) throw bad;
    var k = req.key, d = req.device;
    if (typeof k.id !== 'string' || !k.id || k.id.length > 1400 || !kd.isPublicEcJwk(k.jwk) || typeof k.rpId !== 'string' || !k.rpId ||
        ENROLL_OK_KINDS.indexOf(k.kind) < 0 || typeof k.addedAt !== 'string') throw bad;
    if (typeof d.id !== 'string' || !kd.isPublicEcJwk(d.jwk) || d.id !== await deviceIdOf(d.jwk) || typeof d.addedAt !== 'string') throw bad;
    if (!kd.isPublicEcJwk(req.ecdh)) throw bad;
    var clean = { v: req.v, kind: 'enroll-request',
      key: { id: k.id, jwk: plainEcJwk(k.jwk), rpId: k.rpId, kind: k.kind, addedAt: k.addedAt },
      device: { id: d.id, jwk: plainEcJwk(d.jwk), addedAt: d.addedAt },
      ecdh: plainEcJwk(req.ecdh) };
    if (req.v === 2) clean.pq = { alg: req.pq.alg, key: req.pq.key };
    return clean;
  }
  // The hybrid key (version 2): ECDH and the X-Wing shared secret go in together, so breaking one is not enough. The salt is the event hash
  // (as in version 1) and the info carries a hash of the whole exchange (the cleaned request, the grant's ephemeral key and the ciphertext),
  // so a grant is tied to this request, this event and these two public values and cannot be moved under another.
  async function enrollTranscript(req, grantEcdhJwk, ct) {
    return new Uint8Array(await kd.sha256(enc.encode(kd.canonicalJson({ request: enrollText(req), ecdh: plainEcJwk(grantEcdhJwk), ct: ct }))));
  }
  async function sealingKeyHybrid(privateKey, peerPublicJwk, pqShared, eventHash, transcript) {
    var pub = await crypto.subtle.importKey('jwk', plainEcJwk(peerPublicJwk), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    var bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256)), ikm = new Uint8Array(bits.length + pqShared.length), base;
    ikm.set(bits, 0); ikm.set(pqShared, bits.length);
    try { base = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey']); } finally { wipeBytes(bits, ikm); }
    var label = enc.encode('keo/enroll/v2/'), info = new Uint8Array(label.length + transcript.length);
    info.set(label, 0); info.set(transcript, label.length);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: eventHash, info: info }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  // The key the secret is sealed under: ECDH between the two ephemeral keys, then HKDF salted with the event hash, so a grant is
  // tied to this request AND this event and cannot be replayed under another.
  async function sealingKey(privateKey, peerPublicJwk, eventHash) {
    var pub = await crypto.subtle.importKey('jwk', plainEcJwk(peerPublicJwk), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    var bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256);
    var base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: eventHash, info: enc.encode('keo/enroll/v1') }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // For the dialog's live hint: do these words (as typed) belong to this request? The same test enrollGrant makes at the click, over the
  // request as it will be used (cleaned), so the hint and the gate cannot disagree. A request that is not valid is just "no".
  async function enrollWordsMatch(request, said) {
    try { return await window.keoFingerprint.requestMatches(enrollText(await cleanRequest(request)), said); } catch (e) { return false; }
  }

  // NEW side. Makes the passkey (this origin's), a device key, and a throwaway key to receive the secret with.
  async function enrollRequest(opts) {
    opts = opts || {};
    var label = cleanLabel(opts.label), diag = [];
    // Checked before any passkey is made (a refusal later would leave one behind). A new side never quietly asks for less than it can.
    var xw = ENROLL_HYBRID_REQUESTS ? needPq() : null;
    var cred = await ceremony(diag, 'creating the passkey', function () { return navigator.credentials.create({ publicKey: {
      rp: { name: 'keo' }, user: { id: rnd(16), name: label, displayName: label }, challenge: rnd(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: { prf: { eval: { first: SALT } } } } }); });
    if (cred.response.getPublicKeyAlgorithm() !== -7) throw new Error('This authenticator did not make an ES256 passkey.');
    var rpId = await effectiveRpId(new Uint8Array(cred.response.getAuthenticatorData()));
    var authJwk = plainEcJwk(await crypto.subtle.exportKey('jwk', await crypto.subtle.importKey('spki',
      cred.response.getPublicKey(), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'])));
    var attachment = cred.authenticatorAttachment || null, now = new Date().toISOString();
    var deviceKey = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    var deviceJwk = plainEcJwk(await crypto.subtle.exportKey('jwk', deviceKey.publicKey));
    var ecdh = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    var pq = xw ? xw.keygen(rnd(32)) : null;        // the secret half stays in this page's memory only, until the grant is opened or the request dropped
    var raw = { v: ENROLL_HYBRID_REQUESTS ? 2 : 1, kind: 'enroll-request',
      key: { id: kd.b64u(cred.rawId), jwk: authJwk, rpId: rpId, kind: attachment === 'cross-platform' ? 'security-key' : 'platform', addedAt: now },
      device: { id: await deviceIdOf(deviceJwk), jwk: deviceJwk, addedAt: now },
      ecdh: plainEcJwk(await crypto.subtle.exportKey('jwk', ecdh.publicKey)) };
    if (pq) raw.pq = { alg: ENROLL_PQ_ALG, key: kd.b64u(pq.publicKey) };
    var request = await cleanRequest(raw);
    dropPendingEnroll();
    pendingEnroll = { request: request, label: label, rawId: cred.rawId, prfAtCreate: prfOf(cred), deviceKey: deviceKey, ecdh: ecdh, pqSecret: pq ? pq.secretKey : null };
    return { request: request, words: await window.keoFingerprint.requestWords(enrollText(request)), rpId: rpId, diag: diag };
  }
  // Forgets a waiting request, overwriting the secret half of its X-Wing key first.
  function dropPendingEnroll() { if (pendingEnroll) wipeBytes(pendingEnroll.pqSecret); pendingEnroll = null; }
  function enrollCancel() { dropPendingEnroll(); return Promise.resolve(true); }

  // OLD side. `args`: { did, request, confirm } where `confirm` is the words the person typed from the NEW device's screen.
  async function enrollGrant(args) {
    if (!session || session.info.did !== String(args.did)) throw new Error('Sign in as this identity first.');
    var rec = await dbGet(String(args.did));
    if (!rec) throw new Error('No such identity on this device.');
    var req = await cleanRequest(args.request);
    if (!(await window.keoFingerprint.requestMatches(enrollText(req), args.confirm))) throw new Error('The words do not match the request, so nothing was approved.');
    // After the words (a request that fails them is "not approved" whatever its version) and before any passkey is asked.
    if (req.v === 1 && !ENROLL_CLASSICAL_REQUESTS) throw new Error('The other webputer is on an older version of keo that cannot be linked. Update it, then start again.');
    var xw = req.v === 2 ? needPq() : null;
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    if (folded.state.authority.threshold !== 1) throw new Error('Adding a device to an identity that needs several passkeys is not supported yet.');
    // An identity with post-quantum keys: every key it signs with is made from the account secret, which this grant hands over. A request that asked for
    // no protection against a future computer (version 1) would carry that secret under a classical seal alone and so give those keys away: refused here,
    // before a passkey is asked. The log must also carry its attestation (a record that lost it cannot be shown to anybody: verifyCurrent says so).
    var pqState = folded.state.pq || null, P = null;
    if (pqState) {
      if (!xw) throw new Error('The other webputer asked for a link that is not protected against future computers, and this identity\'s keys are. Update it, then start again.');
      P = needPqCode();
      var cur = await kd.verifyCurrent(logOf(rec), rec.did);
      if (!cur.ok) throw new Error('This identity\'s log does not verify: ' + cur.error);
    }
    var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
    if (!key) throw new Error('This device\'s passkey is not in the identity\'s log.');
    var events = rec.events || [];
    // The date written in the event is this device's clock, and verifyLog refuses a log that steps back in time: so a clock that is behind the
    // log, or a new device whose clock is well ahead of this one (the time on its request), is refused here, before the passkey is asked, with
    // a sentence the person can act on. Read once, so the date checked is the date written.
    var nowMs = Date.now(), clock = kd.newEventTimeError(logOf(rec), nowMs, [req.key.addedAt, req.device.addedAt]);
    if (clock) throw new Error(clock.error);
    var ev, H, a, sig, secret, diag = [], pqHead = null, pqPair = null;
    try {
    if (!pqState) {
    ev = await kd.addAuthorityEvent(events.length ? events[events.length - 1].event : rec.inception, req.key, req.device, new Date(nowMs).toISOString());
    H = await kd.eventHash(ev);
    // one prompt: the assertion signs the event, and the PRF output it carries unlocks the secret to hand over
    a = await ceremony(diag, 'approving the new device', function () { return navigator.credentials.get({ publicKey: {
      challenge: H, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required',
      extensions: { prf: { eval: { first: SALT } } } } }); });
    sig = assertionSig(rec.credentialId, a);
    if (!(await kd.verifyAssertion(sig, key.jwk, H))) throw new Error('The passkey assertion did not verify.');
    var prf = prfOf(a);
    if (!prf) throw new Error('No PRF output, so the secret cannot be unlocked.');
    secret = await crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), await prfKek(prf), 'AES-KW',
      { name: 'HMAC', hash: 'SHA-256' }, true, ['sign']);          // extractable for the length of this function only
    if (kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check'))) !== rec.check) throw new Error('The account secret did not unlock.');
    } else {
    // TWO prompts, for the reason publishMailKey gives: the event lists the new device's post-quantum commitment, which only the account secret can make, so
    // the secret is unlocked first (a random challenge) and the second prompt signs the finished event. The attestation of the log's new end is made here
    // too (it needs the authority key, which comes from the secret) and goes to the new device in the grant.
    secret = await unlockSecret(rec, diag, 'unlocking the account secret', true);          // extractable for the length of this function only
    pqPair = await pqAuthorityFor(secret, pqState, 'The post-quantum key in this identity\'s record is not the one its account secret makes, so nothing was approved.');
    var dp = await P.deviceKeyPair(secret, pqState.version, req.device.id), commit;
    try { commit = await P.commitment(dp.publicKey); } finally { P.wipe(dp.secretKey, dp.seed); }
    // the date written is read again: the person may have taken a while over the first prompt
    nowMs = Date.now(); clock = kd.newEventTimeError(logOf(rec), nowMs, [req.key.addedAt, req.device.addedAt]);
    if (clock) throw new Error(clock.error);
    ev = await kd.addAuthorityEvent(events.length ? events[events.length - 1].event : rec.inception, req.key, Object.assign({}, req.device, { pq: commit }), new Date(nowMs).toISOString());
    H = await kd.eventHash(ev);
    a = await ceremony(diag, 'approving the new device', function () { return navigator.credentials.get({ publicKey: {
      challenge: H, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } }); });
    sig = assertionSig(rec.credentialId, a);
    if (!(await kd.verifyAssertion(sig, key.jwk, H))) throw new Error('The passkey assertion did not verify.');
    if (!session || session.info.did !== rec.did) throw new Error('The signed-in identity changed while the passkey was being asked, so nothing was approved.');
    pqHead = P.makeHead(rec.did, ev.seq, H, pqPair, pqState.version);
    var headWhy = await P.verifyHead({ inception: rec.inception, sigs: rec.sigs, events: events.concat([{ event: ev, sigs: { authority: [sig] } }]), pqHead: pqHead }, rec.did, pqState);
    if (headWhy) throw new Error('The attestation of the log with the new device does not verify: ' + headWhy);
    }
    var raw = new Uint8Array(await crypto.subtle.exportKey('raw', secret));
    var eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    var iv = rnd(12), sealed, ephJwk = plainEcJwk(await crypto.subtle.exportKey('jwk', eph.publicKey)), pqPart = null, shared = null;
    try {
      var sealKey;
      if (xw) {
        var capsule = xw.encapsulate(kd.unb64u(req.pq.key));
        shared = capsule.sharedSecret;
        pqPart = { alg: ENROLL_PQ_ALG, ct: kd.b64u(capsule.cipherText) };
        sealKey = await sealingKeyHybrid(eph.privateKey, req.ecdh, shared, H, await enrollTranscript(req, ephJwk, pqPart.ct));
      } else sealKey = await sealingKey(eph.privateKey, req.ecdh, H);
      sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: H }, sealKey, raw);
    } finally { wipeBytes(raw, shared); }
    var grant = { v: xw ? 2 : 1, kind: 'enroll-grant', inception: rec.inception, sigs: rec.sigs, events: events, event: ev, authority: sig,
      ecdh: ephJwk, iv: kd.b64u(iv), sealed: kd.b64u(new Uint8Array(sealed)), check: rec.check };
    if (pqPart) grant.pq = pqPart;
    if (pqHead) grant.pqHead = pqHead;        // the attestation of the log as it will stand once the new device has signed
    return grant;
    } finally { if (pqPair) P.wipe(pqPair.secretKey, pqPair.seed); }
  }

  // NEW side, before asking the person anything: whose identity this grant is for, and the words to compare with the old device's.
  async function enrollPreview(grant) {
    var v = await kd.verifyLog({ inception: grant && grant.inception, sigs: grant && grant.sigs, events: grant && grant.events });
    if (!v.ok) throw new Error('That is not a valid grant: ' + v.error);
    // Before the person is asked anything: a grant for an identity with post-quantum keys that does not carry the attestation of its log, or that this page
    // could not finish (no code for it), is no use to them (enrollComplete checks the attestation itself, against the finished log).
    if (v.state.pq) {
      needPqCode();
      if (!grant.pqHead || typeof grant.pqHead !== 'object' || Array.isArray(grant.pqHead)) throw new Error('That reply is for an identity with post-quantum keys and does not carry the attestation of its log, so it cannot be used.');
    }
    return { did: v.did, words: await window.keoFingerprint.words(v.did) };
  }

  // NEW side. `args`: { grant, confirm } where `confirm` is the words of the DID as the person read them off the old device.
  async function enrollComplete(args) {
    var p = pendingEnroll, g = args && args.grant;
    if (!p) throw new Error('No request is waiting. Start again from "add this device".');
    if (!g || g.kind !== 'enroll-grant' || (g.v !== 1 && g.v !== 2) || !g.event || !g.authority || typeof g.sealed !== 'string' || typeof g.iv !== 'string' || !g.ecdh) throw new Error('That is not a valid grant.');
    // What this side asked for is what it accepts: a request that carried an X-Wing key is answered with a version 2 grant or not at all
    // (a version 1 reply would hide a downgrade), and a version 2 reply to a version 1 request is not for that request.
    var asked = p.request.v;
    if (asked === 2 && g.v !== 2) throw new Error('The other webputer is on an older version of keo, so it could not add the protection against future computers that this one asked for. Update it, then start again.');
    if (asked === 1 && g.v !== 1) throw new Error('That reply is not for the request this webputer made.');
    if (g.v === 2 && (!g.pq || typeof g.pq !== 'object' || Object.keys(g.pq).some(function (m) { return m !== 'alg' && m !== 'ct'; }) || g.pq.alg !== ENROLL_PQ_ALG || !exactBytes(g.pq.ct, ENROLL_PQ_CT_BYTES))) throw new Error('That is not a valid grant.');
    var xw = g.v === 2 ? needPq() : null;
    var base = await kd.verifyLog({ inception: g.inception, sigs: g.sigs, events: g.events });
    if (!base.ok) throw new Error('That is not a valid grant: ' + base.error);
    // An identity with post-quantum keys: this device must be able to finish it (the code), the reply must be protected against a future computer (the secret
    // in it is what every one of those keys is made from) and must carry the attestation of the log's new end. All said before a passkey is asked.
    var pqState = base.state.pq || null, PQ = null;
    if (pqState) {
      PQ = needPqCode();
      if (g.v !== 2) throw new Error('That reply is not protected against future computers, and this identity\'s keys are, so it was not used.');
      if (!g.pqHead || typeof g.pqHead !== 'object' || Array.isArray(g.pqHead)) throw new Error('That reply does not carry the attestation of the identity\'s log that its post-quantum keys need, so it was not used.');
    }
    if (!(await window.keoFingerprint.matches(base.did, args.confirm))) throw new Error('The words do not match the identity, so nothing was added.');
    if (await dbGet(base.did)) throw new Error('This identity is already on this device.');
    var ev = g.event, add = ev.add || {};
    // The device as the request made it, plus (for such an identity) the commitment to its post-quantum key, which the other side made from the secret
    // and which this side checks against the secret it receives, before anything is kept.
    var gotDevice = add.device;
    if (pqState && gotDevice && typeof gotDevice === 'object' && !Array.isArray(gotDevice)) {
      var devWhy = PQ.deviceEntryError(gotDevice, pqState);
      if (devWhy) throw new Error('The grant adds this device with no usable post-quantum key (it ' + devWhy + '), so nothing was added.');
      gotDevice = Object.assign({}, gotDevice); delete gotDevice.pq;
    }
    if (kd.canonicalJson(add.key) !== kd.canonicalJson(p.request.key) || kd.canonicalJson(gotDevice) !== kd.canonicalJson(p.request.device)) {
      throw new Error('The grant is not for the request this device made.');
    }
    // The attestation must cover the log as it will stand with this device added (the new event is the end). Checked now, before the passkey is asked, against the
    // event as it is (the new device's signature is not on it yet, and the attestation does not cover signatures); the finished log is checked again below.
    if (pqState) {
      var preHead = await PQ.verifyHead({ inception: g.inception, sigs: g.sigs, events: (g.events || []).concat([{ event: ev, sigs: {} }]), pqHead: g.pqHead }, base.did, pqState);
      if (preHead) throw new Error(preHead + ' Nothing was added.');
    }
    var H = await kd.eventHash(ev), diag = [];
    // this side's passkey signs the same event; the PRF output that comes with it is what will wrap the secret
    var a = await ceremony(diag, 'adding this device', function () { return navigator.credentials.get({ publicKey: {
      challenge: H, allowCredentials: [{ type: 'public-key', id: p.rawId }], userVerification: 'required',
      extensions: { prf: { eval: { first: SALT } } } } }); });
    var newSig = assertionSig(p.request.key.id, a);
    var prf = prfOf(a) || p.prfAtCreate;
    if (!prf) throw new Error('This authenticator did not return a PRF output, so it cannot protect the account secret.');
    var events = (g.events || []).concat([{ event: ev, sigs: { authority: [g.authority], newKey: newSig } }]);
    var log = { inception: g.inception, sigs: g.sigs, events: events };
    if (pqState) log.pqHead = g.pqHead;
    var v = pqState ? await kd.verifyCurrent(log, base.did) : await kd.verifyLog(log, base.did);
    if (!v.ok) throw new Error('The finished log does not verify: ' + v.error);
    var raw, shared = null;
    try {
      var openKey;
      if (xw) {
        shared = xw.decapsulate(kd.unb64u(g.pq.ct), p.pqSecret);      // a ciphertext that is not ours gives a different secret, so the open below fails
        openKey = await sealingKeyHybrid(p.ecdh.privateKey, g.ecdh, shared, H, await enrollTranscript(p.request, g.ecdh, g.pq.ct));
      } else openKey = await sealingKey(p.ecdh.privateKey, g.ecdh, H);
      raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: kd.unb64u(g.iv), additionalData: H }, openKey, kd.unb64u(g.sealed)));
    } catch (e) { throw new Error('The secret in the grant could not be opened.'); }
    finally { wipeBytes(shared); }
    var secret = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, true, ['sign']);
    raw.fill(0);
    var check = kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check')));
    if (check !== g.check) throw new Error('The secret in the grant is not this identity\'s.');
    var disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
    if (disc.publicZ32 !== g.inception.state.discovery.key) throw new Error('The secret in the grant does not belong to this identity.');
    // The post-quantum half of the same two checks: the secret must make the authority key the log names, and the key it makes for THIS device must be the one
    // the grant listed (otherwise this device could never sign as the identity, and would find out only at the first message a verifier refuses).
    var pqMat = null;
    if (pqState) {
      var apair = await pqAuthorityFor(secret, pqState, 'The secret in the grant does not make this identity\'s post-quantum key, so nothing was added.');
      PQ.wipe(apair.secretKey, apair.seed);
      pqMat = await pqDeviceMaterial(secret, pqState, v.state.devices, p.request.device.jwk);
      if (!pqMat.pair) throw new Error('The grant lists this device with a post-quantum key that this device\'s secret does not make, so nothing was added.');
    }
    var now = new Date().toISOString();
    var wrapped = await crypto.subtle.wrapKey('raw', secret, await prfKek(prf), 'AES-KW');
    var rec = { did: base.did, label: p.label, createdAt: now, rpId: p.request.key.rpId, credentialId: p.request.key.id,
      inception: g.inception, sigs: g.sigs, events: events,
      wrappedAccountSecret: kd.b64u(wrapped), check: check,
      deviceKey: { privateKey: p.deviceKey.privateKey, publicKey: p.deviceKey.publicKey, publicJwk: p.request.device.jwk },
      discoveryKey: disc.privateKey };
    if (pqState) rec.pqHead = g.pqHead;
    var pqUsed = false;
    try {
      await dbPut(rec);
      dropPendingEnroll();
      if (!session) {
        // For an identity with post-quantum keys the session holds this device's key (pqMat), so it can sign at once; its certificate is `via: 'log'`, which a
        // verifier refuses for such an identity until the next sign-in (as for a new identity: see create).
        pqUsed = true;
        await startSession(rec, secret, await worldKeyFrom(secret), {
          v: 1, via: 'log', did: rec.did, devicePubKeyJwk: p.request.device.jwk, authorityKeyId: rec.credentialId,
          issuedAt: now, exp: new Date(Date.parse(now) + SESSION_MS).toISOString(), aud: location.origin, scope: SESSION_SCOPE.slice(),
          assertion: { authenticatorData: newSig.authenticatorData, clientDataJSON: newSig.clientDataJSON, signature: newSig.signature }
        }, pqMat);
      }
    } finally { if (pqMat && pqMat.pair && !(pqUsed && session)) PQ.wipe(pqMat.pair.secretKey, pqMat.pair.seed); }
    var out = summary(rec);
    out.session = sessionInfo();
    // A device that has just been given the secret can tell whether the log's mail key is the one it makes from it (as signIn does).
    out.mailKey = await mailKeyCheck(secret, v.state);
    out.done = { v: 1, kind: 'enroll-done', did: rec.did, events: events };
    if (pqState) out.done.pqHead = g.pqHead;       // the other device keeps the log with the attestation of its end
    out.diag = diag;
    return out;
  }

  // OLD side (or any device that holds the identity): takes a longer log that EXTENDS the one it has. A log that is not an extension
  // (a fork: the same position holds another event) is refused, as is one that does not verify, whoever sent it.
  async function enrollAccept(args) {
    var rec = await dbGet(String(args && args.did));
    if (!rec) throw new Error('No such identity on this device.');
    var theirs = args.events;
    if (!Array.isArray(theirs)) throw new Error('That is not a valid log.');
    var v = await kd.verifyLog({ inception: rec.inception, sigs: rec.sigs, events: theirs }, rec.did);
    if (!v.ok) throw new Error('That log does not verify: ' + v.error);
    var mine = rec.events || [];
    // The shorter of the two must be the start of the longer. If it is not, they disagree about what came first (a fork).
    var common = Math.min(mine.length, theirs.length);
    for (var i = 0; i < common; i++) {
      if (kd.canonicalJson(mine[i].event) !== kd.canonicalJson(theirs[i].event)) throw new Error('That log disagrees with this device\'s own (a fork), so it was not taken.');
    }
    // The same log, or an older copy of it (a code that was kept from before): nothing new, nothing wrong.
    if (theirs.length <= mine.length) return summary(rec);
    // A longer log of an identity with post-quantum keys is taken as how things stand now only with the attestation of its end (verifyCurrent), which is kept
    // beside it: a log without one, or with one that covers another end, would be refused by every verifier, so it is refused here and the kept log stays.
    var head = null;
    if (v.state.pq) {
      var cur = await kd.verifyCurrent({ inception: rec.inception, sigs: rec.sigs, events: theirs, pqHead: args.pqHead }, rec.did);
      if (!cur.ok) throw new Error('That log does not carry a valid attestation of its end, so it was not taken: ' + cur.error);
      head = args.pqHead;
    }
    rec.events = theirs;
    if (head) rec.pqHead = head;
    await dbPut(rec);
    logGrew(rec.did, 'device');
    return summary(rec);
  }

  // ---- the mail key ---------------------------------------------------------------------------------------------------------------
  // The key mail is encrypted to (keo-mailkey.js, keo-did.js `set-encryption-key`) is made from the account secret, so a device that holds the
  // secret can make it and can check what the log publishes against it. Two things live here: CHECKING what the log publishes (every time the
  // secret is in hand: signing in, and a device that has just been given the secret), and PUBLISHING the key (one signed event on the log).
  //
  // PUBLISHING IS OFF IN EVERY BUILD. An extension that does not know the event refuses a whole log that holds one (keo-did.js verifyLog), and
  // nothing here can tell what the person's OTHER devices run. So the switch below is turned on by hand, in a build that every device of the
  // people who will use it has been updated to, and not before. Nothing in the world's bridge reaches the action (shell.js has no op for it):
  // it is for code in this page, a menu entry that the kernel does not have yet, and the tests (which turn the switch on in a scratch copy).
  var MAIL_KEY_PUBLISH_ENABLED = false;

  // What the log publishes against what this device makes from `secret`. { versions, ok } with ok true (every published key is the one this
  // device derives, or none is published), false (one is not: `version` and `error` say which), or null (it could not be checked, with
  // `error`: the code is not loaded or threw). null is NOT a pass: a caller must not read it as "all clear". Costs one key derivation per
  // published version, so nothing is spent on an identity that publishes none. Never throws.
  async function mailKeyCheck(secret, state) {
    var n = ((state && state.encryptionHistory) || []).length;
    if (!n) return { versions: 0, ok: true };
    if (!window.keoMailKey || !window.keoMlkem) return { versions: n, ok: null, error: 'The mail key could not be checked: its code is not loaded.' };
    try {
      var m = await window.keoMailKey.matchesLog(secret, state);
      return m.ok ? { versions: n, ok: true } : { versions: n, ok: false, version: m.version, error: m.error };
    } catch (e) { return { versions: n, ok: null, error: 'The mail key could not be checked: ' + (e && e.message) }; }
  }

  // What the signed-in identity's kept log says about its mail key, and whether this build would publish one. Needs no passkey: it reads the
  // log only (so it says nothing of whether the published key is THIS device's: that is checked where the secret is in hand).
  async function mailKeyState() {
    if (!session) throw new Error('Sign in first.');
    var rec = await dbGet(session.info.did);
    if (!rec) throw new Error('This identity is no longer on this device.');
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    var hist = folded.state.encryptionHistory || [];
    return { did: rec.did, versions: hist.length, version: hist.length ? hist[hist.length - 1].version : null,
      switchedOn: MAIL_KEY_PUBLISH_ENABLED, canPublish: MAIL_KEY_PUBLISH_ENABLED && !hist.length && folded.state.authority.threshold === 1 };
  }

  // ---- group keys ---------------------------------------------------------------------------------------------------------------
  // Opening a copy of a private group's key (keo-epoch.js openEpoch) needs the ACCOUNT SECRET, and the session keeps only the world key, never the secret
  // (a reload, `resume`, has none at all). So the only moments this device can open a copy by itself are the ones where the one sign-in prompt has just
  // unlocked the secret: signIn calls startGroupKeys below with it. What to open is worked out elsewhere from plain data (keo-cxopen.js: the list of groups
  // from keo-cxlist.js, each group's log read and checked by keoHostClient.readConstellation, the keys already held in keo-epochkeys.js); this file
  // contributes ONE function to that, `open`, which closes over the secret. The secret does not leave this file: `open` does the opening, gives the key to
  // keoEpochKeys.put and overwrites it, and answers { how }. Nothing here ever prompts: a key that needs the secret when it is not in hand (after a reload,
  // or a removal that happens mid-session) waits for an approval step that is not built yet.
  //
  // It runs in the BACKGROUND of signing in (signIn does not wait for it: a host that does not answer must not keep a person from signing in) and is
  // bounded: at most GROUP_KEYS_MS, and it stops at its next step when the session that started it ends. The result is plain data kept in memory only:
  // `groupKeys()` says where it stands and what it found, `whenGroupKeys()` resolves when it is over. Neither is behind the bridge (the report names the
  // person's groups), and a failure in it never fails the sign-in.
  var GROUP_KEYS_MS = 60 * 1000;

  // -> { started: true } or { started: false, why }. Never throws.
  function startGroupKeys(secret, state, mailKey) {
    try {
      var sid = session && session.id, did = session && session.info.did;
      if (!sid) return { started: false, why: 'no-session' };
      if (!window.keoCxList || !window.keoCxOpen || !window.keoCxReady || !window.keoEpochKeys || !window.keoEpoch || !window.keoHostClient) return { started: false, why: 'not-loaded' };
      // the log publishes a mail key this device did not make: nothing is opened with it (keo-epoch.js would refuse every copy for the same reason)
      if (mailKey && mailKey.ok === false) {
        groupRun = { sid: sid, state: 'done', report: null, error: window.keoCxReady.describeOpenFault({ code: 'key-mismatch' }).text, promise: Promise.resolve() };
        return { started: false, why: 'identity' };
      }
      var deadline = Date.now() + GROUP_KEYS_MS, mine = { sid: sid, state: 'running', report: null, error: null, promise: null };
      var live = function () { return !!session && session.id === sid && groupRun === mine && Date.now() < deadline; };
      var open = async function (item) {
        var r = await window.keoEpoch.openEpoch(item.body, { accountSecretKey: secret, did: did, state: state }, { sealedTo: item.sealedTo, download: item.download });
        try { await window.keoEpochKeys.put(item.space, item.epoch, r.key); } finally { r.key.fill(0); }
        return { how: r.how };
      };
      groupRun = mine;
      mine.promise = (async function () {
        try {
          var groups = await window.keoCxList.list();
          if (!live()) return;
          mine.report = await window.keoCxOpen.run({
            did: did, groups: groups, live: live, open: open,
            read: function (g) { return window.keoHostClient.readConstellation({ host: g.host, name: g.name }); },
            held: function (space) { return window.keoEpochKeys.epochs(space); },
            reach: function (space, n, reasons) { return window.keoEpochKeys.reach(space, n, reasons); }
          });
        } catch (e) { mine.error = (e && e.message) || 'The keys of the groups could not be opened.'; }
        mine.state = 'done';
      })();
      return { started: true };
    } catch (e) { return { started: false, why: 'error' }; }
  }
  // Where the opening of group keys that this session's sign-in started stands, as plain data, or null when sign-in started none (a reload does not).
  function groupKeys() {
    return groupRun ? JSON.parse(JSON.stringify({ state: groupRun.state, report: groupRun.report, error: groupRun.error })) : null;
  }
  function whenGroupKeys() { return groupRun ? groupRun.promise.then(function () { return groupKeys(); }) : Promise.resolve(null); }

  // Opens the group keys that wait for the person's passkey (the Constellations screen's "Open keys"): the same opening sign-in makes, run again with
  // a secret unlocked now. It is the ONLY way keys are opened after sign-in, because the session keeps no secret (see above). It asks the passkey ONCE
  // and nothing else: the question the person sees first is the shell's own (shell.js, op cx.approve), so this click is the gesture the passkey prompt
  // needs, and it is never started from a timer. Resolves with what the run found (groupKeys(): plain data, no key). It does not wait for a host that
  // does not answer for longer than GROUP_KEYS_MS. Throws a sentence for the person when the prompt was refused or the secret did not unlock.
  var approving = false;
  async function approveGroupKeys() {
    if (!session) throw new Error('Sign in first.');
    if (approving) throw new Error('Your passkey is already being asked for.');
    approving = true;
    try {
      var sid = session.id, did = session.info.did;
      var rec = await dbGet(did);
      if (!rec) throw new Error('This identity is no longer on this device.');
      var folded = await kd.verifyLog(logOf(rec));
      if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
      var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
      if (!key) throw new Error('This device\'s passkey is not in the identity\'s log.');
      var diag = [];
      var a = await ceremony(diag, 'unlocking the account secret', function () { return navigator.credentials.get({ publicKey: {
        challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required',
        extensions: { prf: { eval: { first: SALT } } } } }); });
      var prf = prfOf(a);
      if (!prf) throw new Error('No PRF output, so the account secret cannot be unlocked.');
      var secret = await crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), await prfKek(prf), 'AES-KW',
        { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      prf.fill(0);
      if (kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check'))) !== rec.check) throw new Error('The account secret did not unlock.');
      // the person may have signed out, or into another identity, while the prompt was up: nothing is opened for a session that is not the one that asked
      if (!session || session.id !== sid) throw new Error('The session ended while your passkey was being asked for, so no keys were opened.');
      var mk = await mailKeyCheck(secret, folded.state);
      var st = startGroupKeys(secret, folded.state, mk);
      if (!st.started) {
        var run = groupKeys();
        throw new Error((run && run.error) || (st.why === 'not-loaded' ? 'The code that opens group keys is not loaded in this page.' : 'The group keys could not be opened.'));
      }
      return await whenGroupKeys();
    } finally { approving = false; }
  }

  // Appends one event to the kept log, but only if the log still holds `expectLen` events. The passkey is asked between reading the log and
  // writing it, which can take a minute, and another tab, or the taking of a longer log (enrollAccept), may write in that time: an event
  // made on the old end would then not follow, and the log would be stuck holding a link that verifyLog refuses.
  // `pqHead`: the attestation of the log's new end, written in the same transaction as the event (an identity with post-quantum keys is not accepted
  // by a verifier with a log whose attestation covers another end).
  function dbAppendEvent(did, expectLen, entry, pqHead) {
    var moved = false;
    return withStore('readwrite', function (s) {
      var g = s.get(did);
      g.onsuccess = function () {
        var r = g.result;
        if (!r || (r.events || []).length !== expectLen) { moved = true; try { g.transaction.abort(); } catch (e) {} return; }
        r.events = (r.events || []).concat([entry]);
        if (pqHead) r.pqHead = pqHead;
        s.put(r);
      };
      return g;
    }).then(function () { return true; }, function (e) {
      if (moved) throw new Error('This identity changed on this device while the passkey was being asked, so nothing was published. Try again.');
      throw e;
    });
  }

  // Publishes the first mail key of the signed-in identity `args.did`: one `set-encryption-key` event, signed by this device's passkey.
  // TWO passkey prompts, not one (enrollGrant needs one because its event is known beforehand): the event carries the public key, which can
  // only be made from the account secret, which only the first prompt unlocks (the PRF output); the second signs the event's hash. Nothing is
  // written until the finished log verifies, and a refusal before the first prompt (the switch, the clock, a key already published) asks for
  // no passkey at all. This is for an identity made before new ones carried their first key in the inception (MAIL_KEY_IN_INCEPTION).
  // Only the FIRST key is published here. A second version made from the same secret adds no secrecy against a stolen secret (whoever
  // has the secret derives every version), but it IS the repair when a log publishes a key this device did not make, because a sender uses
  // the latest version (mailKeyCheck says when that has happened). It is not built; it would use up one of the few versions a log may hold
  // (keo-did.js ENCRYPTION_VERSIONS_MAX).
  async function publishMailKey(args) { return mailKeyOf(args, null); }
  // `shared` is { secret } when publishKeys has unlocked the secret already: the first prompt is not asked.
  async function mailKeyOf(args, shared) {
    if (!MAIL_KEY_PUBLISH_ENABLED) throw new Error('Publishing a mail key is not switched on in this build.');
    var did = String(args && args.did);
    if (!session || session.info.did !== did) throw new Error('Sign in as this identity first.');
    if (!window.keoMailKey || !window.keoMlkem) throw new Error('The mail key code is not loaded in this page.');
    var rec = await dbGet(did);
    if (!rec) throw new Error('No such identity on this device.');
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    if (folded.state.authority.threshold !== 1) throw new Error('Publishing a mail key for an identity that needs several passkeys is not supported yet.');
    var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
    if (!key) throw new Error('This device\'s passkey is not in the identity\'s log.');
    if ((folded.state.encryptionHistory || []).length) throw new Error('This identity already publishes a mail key.');
    var events = rec.events || [], diag = [];
    // the same refusal, and for the same reason, as approving a new device (enrollGrant): the date written is this device's clock
    var early = kd.newEventTimeError(logOf(rec), Date.now());
    if (early) throw new Error(early.error);

    // 1. unlock the secret (the PRF output), check it, make the public key
    var secret;
    if (shared) secret = shared.secret; else {
    var a1 = await ceremony(diag, 'unlocking the account secret', function () { return navigator.credentials.get({ publicKey: {
      challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required',
      extensions: { prf: { eval: { first: SALT } } } } }); });
    var prf = prfOf(a1);
    if (!prf) throw new Error('No PRF output, so the account secret cannot be unlocked.');
    var secret = await crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), await prfKek(prf), 'AES-KW',
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    prf.fill(0);
    if (kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check'))) !== rec.check) throw new Error('The account secret did not unlock.');
    }
    var entry = await window.keoMailKey.entryFor(secret, 1);
    // an identity with post-quantum keys: the event moves the log's end, so the attestation of the end is made again (the secret is in hand here)
    var pqPair = null;
    if (folded.state.pq) {
      pqPair = await needPqCode().authorityKeyPair(secret, folded.state.pq.version);
      if (kd.b64u(pqPair.publicKey) !== folded.state.pq.key) { window.keoPq.wipe(pqPair.secretKey, pqPair.seed); throw new Error('The post-quantum key in this identity\'s record is not the one its account secret makes, so nothing was published.'); }
    }
    try {

    // 2. the event, dated by the clock as it is NOW (the person may have taken a while over the first prompt), and signed by the passkey
    var nowMs = Date.now(), clock = kd.newEventTimeError(logOf(rec), nowMs);
    if (clock) throw new Error(clock.error);
    var ev = await kd.setEncryptionKeyEvent(events.length ? events[events.length - 1].event : rec.inception, entry, new Date(nowMs).toISOString());
    var H = await kd.eventHash(ev);
    var a2 = await ceremony(diag, 'signing the mail key', function () { return navigator.credentials.get({ publicKey: {
      challenge: H, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } }); });
    var sig = assertionSig(rec.credentialId, a2);
    if (!(await kd.verifyAssertion(sig, key.jwk, H))) throw new Error('The passkey assertion did not verify.');

    // 3. never keep a log the verifier would refuse; keep it only if nothing else wrote to the log meanwhile
    if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
    var item = { event: ev, sigs: { authority: [sig] } };
    var v = await kd.verifyLog({ inception: rec.inception, sigs: rec.sigs, events: events.concat([item]) }, did);
    if (!v.ok) throw new Error('The log with the mail key does not verify: ' + v.error);
    if (!v.state.encryption || v.state.encryption.key !== entry.key) throw new Error('The log did not take the mail key that was made.');
    var head = null;
    if (pqPair) {
      head = window.keoPq.makeHead(did, ev.seq, H, pqPair, folded.state.pq.version);
      var headWhy = await window.keoPq.verifyHead({ inception: rec.inception, sigs: rec.sigs, events: events.concat([item]), pqHead: head }, did, v.state.pq);
      if (headWhy) throw new Error('The log with the mail key does not verify: ' + headWhy);
    }
    await dbAppendEvent(did, events.length, item, head);
    logGrew(did, 'mailkey');
    return { v: 1, published: true, version: entry.version, seq: ev.seq, time: ev.time, event: ev, diag: diag };
    } finally { if (pqPair) window.keoPq.wipe(pqPair.secretKey, pqPair.seed); }
  }

  // For an identity that has NEITHER a mail key NOR post-quantum keys (made before both went into the inception): both published in ONE act that unlocks the
  // account secret once. Prompts: 1 unlock, 2 the mail key's event, 3 the `set-pq` event, 4 the new certificate (renewSessionCert); published one after the
  // other it would be 2 + 2 + 1 = 5. Not an atomic act: the mail key is written first and stays if the keys then fail (the answer says which half happened),
  // and `set-pq` goes LAST so that its attestation covers the end of the log with both events. Refused before any prompt unless both switches are on and the
  // identity has neither; an identity that has one of them uses publishMailKey or publishPq alone.
  async function publishKeys(args) {
    if (!PQ_PRODUCE_ENABLED || !MAIL_KEY_PUBLISH_ENABLED) throw new Error('Publishing both keys at once needs both switches on in this build.');
    var did = String(args && args.did);
    if (!session || session.info.did !== did) throw new Error('Sign in as this identity first.');
    needPqCode();
    if (!window.keoMailKey || !window.keoMlkem) throw new Error('The mail key code is not loaded in this page.');
    var rec = await dbGet(did);
    if (!rec) throw new Error('No such identity on this device.');
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    if (folded.state.authority.threshold !== 1) throw new Error('Publishing keys for an identity that needs several passkeys is not supported yet.');
    var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
    if (!key) throw new Error('This device\'s passkey is not in the identity\'s log.');
    if (folded.state.pq) throw new Error('This identity already has post-quantum keys: publish the mail key on its own.');
    if ((folded.state.encryptionHistory || []).length) throw new Error('This identity already publishes a mail key: publish the post-quantum keys on their own.');
    var early = kd.newEventTimeError(logOf(rec), Date.now());
    if (early) throw new Error(early.error);
    var diag = [];
    var secret = await unlockSecret(rec, diag, 'unlocking the account secret');
    var shared = { secret: secret };
    var mk = await mailKeyOf(args, shared);
    var pk;
    try { pk = await changePq(args, false, shared); }
    catch (e) { throw new Error('The mail key was published, but the post-quantum keys were not: ' + ((e && e.message) || 'it failed') + ' Run the post-quantum step again on its own.'); }
    var rec2 = await dbGet(did), f2 = rec2 ? await kd.verifyLog(logOf(rec2)) : null;
    var cr = rec2 && f2 && f2.ok && f2.state.pq ? await renewSessionCert(rec2, secret, f2.state.pq, key, diag) : { renewed: false, why: 'The identity could not be read again.' };
    return { v: 1, published: true, mailKey: { version: mk.version, seq: mk.seq }, pq: { version: pk.version, seq: pk.seq, devices: pk.devices },
      certRenewed: cr.renewed, certWhy: cr.why || null, signInAgain: cr.renewed !== true, diag: diag.concat(mk.diag || [], pk.diag || []) };
  }

  // ---- post-quantum keys for an identity that was made without them ---------------------------------------------------------------
  // What the signed-in identity's kept log says about post-quantum keys, and whether this build would publish them. No passkey: it reads the log only.
  async function pqState() {
    if (!session) throw new Error('Sign in first.');
    var rec = await dbGet(session.info.did);
    if (!rec) throw new Error('This identity is no longer on this device.');
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    var has = !!folded.state.pq;
    return { did: rec.did, hasKeys: has, version: has ? folded.state.pq.version : null, switchedOn: PQ_PRODUCE_ENABLED,
      canPublish: PQ_PRODUCE_ENABLED && !has && folded.state.authority.threshold === 1,
      canRotate: PQ_PRODUCE_ENABLED && has && folded.state.pq.version < (window.keoPq ? window.keoPq.VERSIONS_MAX : 0) && folded.state.authority.threshold === 1,
      thisDeviceCanSign: !!(session.pq && session.pq.pair),
      // why there may be nothing to press: the identity needs several passkeys (nothing here can publish for one), or has used every key version a log may hold
      severalPasskeys: folded.state.authority.threshold !== 1,
      allUsed: has && folded.state.pq.version >= (window.keoPq ? window.keoPq.VERSIONS_MAX : 0) };
  }

  // After post-quantum keys are published (publishPq) or replaced (rotatePq) the session's own certificate is still the one it had, which carries no post-quantum
  // half (or one of the old key version), and a verifier refuses it for this identity. The secret is already in hand there, so ONE more passkey prompt signs a
  // new certificate with the post-quantum half in it and the session carries on with it: nothing to sign in again. It is made AFTER the log is written and never
  // throws: a prompt that is turned down, a session that changed meanwhile or a session about to end leaves the keys published and the old certificate in place,
  // and the answer says so, so the person is told to sign in again. The new certificate ends when the session does (it never lengthens the session).
  async function renewSessionCert(rec, secret, pqState, key, diag) {
    try {
      if (!session || session.info.did !== rec.did) return { renewed: false, why: 'The signed-in identity changed, so the session was left as it was.' };
      var now = Date.now(), end = Date.parse(session.info.exp);
      if (!(end - now >= HOST_CERT_MIN_MS)) return { renewed: false, why: 'This session is about to end.' };
      var cert = await certWithPq(secret, pqState, { v: 1, did: rec.did, devicePubKeyJwk: rec.deviceKey.publicJwk, issuedAt: new Date(now).toISOString(),
        exp: new Date(end).toISOString(), aud: location.origin, scope: SESSION_SCOPE.slice(), authorityKeyId: rec.credentialId });
      var challenge = await kd.eventHash(cert);
      var a = await ceremony(diag, 'signing in with the new keys', function () { return navigator.credentials.get({ publicKey: {
        challenge: challenge, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } }); });
      var sig = assertionSig(rec.credentialId, a);
      if (!(await kd.verifyAssertion(sig, key.jwk, challenge))) return { renewed: false, why: 'The passkey assertion did not verify.' };
      // the person may have signed out, or in as somebody else, while the prompt was open
      if (!session || session.info.did !== rec.did) return { renewed: false, why: 'The signed-in identity changed, so the session was left as it was.' };
      var full = Object.assign({}, cert, { assertion: { authenticatorData: sig.authenticatorData, clientDataJSON: sig.clientDataJSON, signature: sig.signature } });
      var old = session;
      clearTimeout(old.timer); clearInterval(old.beat);
      armSession(old.id, Object.assign({}, old.info, { issuedAt: full.issuedAt, exp: full.exp, cert: full }), old.worldKey, old.place, old.pq);
      await saveSession();
      return { renewed: true };
    } catch (e) { return { renewed: false, why: (e && e.message) || 'The new certificate could not be made.' }; }
  }

  // Publishes the first post-quantum keys of the signed-in identity `args.did`: ONE `set-pq` event, signed by this device's passkey, carrying the new
  // authority key, a commitment for EVERY device the log lists now (made from the secret: this device derives each one) and the possession proof of
  // the new key. A HARD break for any build that does not know the event (it refuses the whole log), and nothing takes it back: see PQ_PRODUCE_ENABLED.
  // TWO passkey prompts, for the reason publishMailKey gives (the event holds a public key that only the first prompt's PRF output can make, so its hash
  // is unknown until then). The mail key's own publication is not folded into these two (it stays its own act). Nothing is written until the finished
  // log, with the attestation of its new end, verifies; a refusal before the first prompt (the switch, the clock, keys already there) asks for no passkey.
  // Only the FIRST version is published here: a new version is rotatePq. A THIRD prompt then gives the session a certificate with the post-quantum half
  // (renewSessionCert); if that one fails the keys stay published, the session keeps its old certificate (a verifier refuses it) and the answer says to sign in
  // again. The device's key for signing messages is in the session at once.
  async function publishPq(args) { return changePq(args, false, null); }
  // The next key version of an identity that has keys: ONE `set-pq` event that names the next version (the format allows PQ_VERSIONS_MAX), signed by the
  // passkey and by BOTH post-quantum keys (the possession proof of the new one and a signature by the one it replaces), listing a commitment for every device
  // the log has under the NEW version, and a new attestation of the log's end made with the new key. Same prompts as publishing (two, then the third that gives
  // the session its certificate). Every OTHER device of the identity signs with the old version until the person signs in there again, and a verifier
  // refuses those signatures until then (the same cost as `set-pq` itself). Nothing takes a rotation back.
  async function rotatePq(args) { return changePq(args, true, null); }
  // `shared` is { secret } when publishKeys has unlocked the secret already: the first prompt is not asked and the certificate is not renewed here (the caller
  // does that once, at the end).
  async function changePq(args, rotating, shared) {
    if (!PQ_PRODUCE_ENABLED) throw new Error('Post-quantum keys are not switched on in this build.');
    var did = String(args && args.did);
    if (!session || session.info.did !== did) throw new Error('Sign in as this identity first.');
    var P = needPqCode();
    var rec = await dbGet(did);
    if (!rec) throw new Error('No such identity on this device.');
    var folded = await kd.verifyLog(logOf(rec));
    if (!folded.ok) throw new Error('This identity\'s log does not verify: ' + folded.error);
    if (folded.state.authority.threshold !== 1) throw new Error('Publishing post-quantum keys for an identity that needs several passkeys is not supported yet.');
    var key = folded.state.authority.keys.filter(function (k) { return k.id === rec.credentialId; })[0];
    if (!key) throw new Error('This device\'s passkey is not in the identity\'s log.');
    var cur = folded.state.pq || null;
    if (rotating && !cur) throw new Error('This identity has no post-quantum keys to replace: publish them first.');
    if (!rotating && cur) throw new Error('This identity already has post-quantum keys.');
    var version = rotating ? cur.version + 1 : 1;
    if (version > P.VERSIONS_MAX) throw new Error('This identity has used every post-quantum key version a log may hold, so there is no newer one to publish.');
    var events = rec.events || [], diag = [];
    var early = kd.newEventTimeError(logOf(rec), Date.now());
    if (early) throw new Error(early.error);

    // 1. unlock the secret, make the keys (a rotation also makes the key it replaces, to sign with it, and checks it is the one the log names)
    var secret = shared ? shared.secret : await unlockSecret(rec, diag, 'unlocking the account secret');
    var oldPair = rotating ? await pqAuthorityFor(secret, cur, 'The post-quantum key in this identity\'s record is not the one its account secret makes, so nothing was published.') : null;
    var pair = await P.authorityKeyPair(secret, version), listed = [], mine = null;
    try {
      var myId = await deviceIdOf(rec.deviceKey.publicJwk);
      for (var i = 0; i < folded.state.devices.length; i++) {
        var d = folded.state.devices[i], dp = await P.deviceKeyPair(secret, version, d.id);
        listed.push({ id: d.id, publicKey: dp.publicKey });
        if (d.id === myId) mine = dp; else P.wipe(dp.secretKey, dp.seed);
      }

      // 2. the event, dated by the clock as it is NOW, and signed by the passkey
      var nowMs = Date.now(), clock = kd.newEventTimeError(logOf(rec), nowMs);
      if (clock) throw new Error(clock.error);
      var ev = await P.setPqEvent(events.length ? events[events.length - 1].event : rec.inception, await P.setPqEntry(pair.publicKey, version, listed), new Date(nowMs).toISOString());
      var H = await kd.eventHash(ev);
      var a2 = await ceremony(diag, rotating ? 'replacing the post-quantum keys' : 'publishing the post-quantum keys', function () { return navigator.credentials.get({ publicKey: {
        challenge: H, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } }); });
      var sig = assertionSig(rec.credentialId, a2);
      if (!(await kd.verifyAssertion(sig, key.jwk, H))) throw new Error('The passkey assertion did not verify.');

      // 3. the proofs, the attestation of the new end, and the check: never keep a log the verifier would refuse
      if (!session || session.info.did !== did) throw new Error('The signed-in identity changed.');
      var sigs = Object.assign({ authority: [sig] }, P.setPqSigs(H, pair, version, oldPair, rotating ? cur.version : 0));
      var item = { event: ev, sigs: sigs };
      var head = P.makeHead(did, ev.seq, H, pair, version);
      var log = { inception: rec.inception, sigs: rec.sigs, events: events.concat([item]), pqHead: head };
      var v = await kd.verifyLog(log, did);
      if (!v.ok) throw new Error('The log with the post-quantum keys does not verify: ' + v.error);
      if (!v.state.pq || v.state.pq.version !== version) throw new Error('The log did not take the post-quantum key version that was made.');
      if (!v.state.pq || v.state.pq.key !== kd.b64u(pair.publicKey)) throw new Error('The log did not take the post-quantum key that was made.');
      var headWhy = await P.verifyHead(log, did, v.state.pq);
      if (headWhy) throw new Error('The log with the post-quantum keys does not verify: ' + headWhy);
      var mat = mine ? { version: version, deviceId: myId, pair: mine, problem: null } : null;
      if (!mat || (await P.commitment(mine.publicKey)) !== (v.state.devices.filter(function (x) { return x.id === myId; })[0] || {}).pq) { mat = null; }
      await dbAppendEvent(did, events.length, item, head);
      // the session signs with the new key from now on (a session that was classical gets a post-quantum half; its own certificate does not: see above)
      if (session && session.info.did === did) {
        pqWipeSession(session.pq);
        session.pq = mat ? await pqForSession(session.worldKey, did, mat) : { version: version, deviceId: myId, pair: null, sealed: null, problem: 'This device is not listed with its post-quantum key, so it cannot sign as this identity.' };
        if (mat) mine = null;
        await saveSession();
      }
      logGrew(did, 'pq');
      var cr = shared ? { renewed: null, why: null } : await renewSessionCert(rec, secret, v.state.pq, key, diag);
      return { v: 1, published: true, rotated: !!rotating, version: version, seq: ev.seq, time: ev.time, event: ev, devices: listed.length, certRenewed: cr.renewed, certWhy: cr.why || null, signInAgain: cr.renewed !== true, diag: diag };
    } finally {
      P.wipe(pair.secretKey, pair.seed);
      if (oldPair) P.wipe(oldPair.secretKey, oldPair.seed);
      if (mine) P.wipe(mine.secretKey, mine.seed);
    }
  }

  // ---- the backup file ------------------------------------------------------------------------------------------------------
  // What the file holds and why the device key is not in it: keo-backup.js. These three are for code in THIS page only, and no bridge op names them: the
  // file is handed out by the shell's own dialog (a later step), never to the world. Nothing here writes to disk but the record of an import.
  //
  // exportBackup: the signed-in identity's file as text. No passkey prompt (everything in the file is public or wrapped under the passkey), but it needs
  // the person signed in as this identity, so a page that is not theirs cannot ask for it. The text is run through the reader before it is returned:
  // a file that this version would not take back is never handed out.
  async function exportBackup(args) {
    var did = String(args && args.did);
    if (!window.keoBackup) throw new Error('The backup code is not loaded in this page.');
    if (!session || session.info.did !== did) throw new Error('Sign in as this identity first.');
    var rec = await dbGet(did);
    if (!rec) throw new Error('This identity is no longer on this device.');
    var obj = window.keoBackup.fromRecord(rec, new Date().toISOString());
    var text = window.keoBackup.toText(obj);
    var back = await window.keoBackup.parse(text);
    return { text: text, name: window.keoBackup.fileName(obj), did: did, label: obj.label, madeAt: obj.madeAt, events: obj.events.length, bytes: text.length, rpId: back.backup.rpId };
  }

  // backupPreview: what a file is, before anything is asked of the passkey: for the dialog that shows the person what they are about to restore.
  // `problem` is a sentence when the restore would be refused for a reason that can be known from the file and this device alone, otherwise null.
  async function backupPreview(args) {
    if (!window.keoBackup) throw new Error('The backup code is not loaded in this page.');
    var p = await window.keoBackup.parse(args && args.text), b = p.backup, problem = null;
    var here = !!(await dbGet(b.did));
    if (here) problem = 'This identity is already on this device.';
    else if (b.rpId !== location.origin) problem = 'This backup was made where keo had another address, and its passkey only works there. To bring this identity here, use "Link this webputer to an identity" instead.';
    return { did: b.did, label: b.label, createdAt: b.createdAt, madeAt: b.madeAt, events: b.events.length, rpId: b.rpId, hereRpId: location.origin, alreadyHere: here, problem: problem,
      words: window.keoFingerprint ? await window.keoFingerprint.words(b.did) : null };
  }

  // importBackup: puts an identity back on THIS device from a file. ONE passkey prompt. What it does, in order, and what it refuses before the prompt:
  //   - the file is read by the strict reader (keo-backup.js); the identity must not be here already (never overwritten); the file's passkey address must be
  //     this page's own (a passkey is bound to the address it was made on); this device's clock must let a new log event be dated after the log's last one;
  //   - a NEW device key is made (non-extractable) and an `add-device` event for it is built on the end of the file's log;
  //   - the passkey signs that event's hash and, in the same answer, unlocks the account secret (PRF); the secret is checked against the file's check value
  //     and against the discovery key the log names (so a file whose secret is another identity's is refused), and is never kept unwrapped;
  //   - the finished log is verified, then the record is written, only if the identity is still not here.
  // An identity with post-quantum keys (a version 2 file) costs TWO prompts instead: the new device's event lists the commitment to its post-quantum key, which
  // only the account secret can make, so the first prompt only unlocks the secret and the second signs the finished event (restorePqStep). The new log's end is
  // attested again with the authority key the secret makes (which must be the one the file's log names), and the record keeps that attestation.
  // Nothing is written unless every step held. It does NOT sign in: the first sign-in is a second prompt, as for any identity on this device.
  // The old device key is still listed in the log (it is not removed: removing it would be a second prompt, and it is gone with the storage that held it).
  var restoring = false;
  function importBackup(args) {
    if (restoring) return Promise.reject(new Error('An identity is already being restored.'));
    restoring = true;
    return doImportBackup(args).then(function (r) { restoring = false; return r; }, function (e) { restoring = false; throw e; });
  }
  async function doImportBackup(args) {
    if (!window.keoBackup) throw new Error('The backup code is not loaded in this page.');
    var p = await window.keoBackup.parse(args && args.text), b = p.backup, diag = [];
    if (await dbGet(b.did)) throw new Error('This identity is already on this device, so nothing was changed.');
    if (b.rpId !== location.origin) throw new Error('This backup was made where keo had another address, and its passkey only works there. To bring this identity here, use "Link this webputer to an identity" instead.');
    var key = p.state.authority.keys.filter(function (k) { return k.id === b.credentialId; })[0];
    var log = { inception: b.inception, sigs: b.sigs, events: b.events };
    var nowMs = Date.now(), clock = kd.newEventTimeError(log, nowMs);
    if (clock) throw new Error(clock.error);
    var nowIso = new Date(nowMs).toISOString();
    var deviceKey = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    var deviceJwk = plainEcJwk(await crypto.subtle.exportKey('jwk', deviceKey.publicKey));
    var device = { id: await deviceIdOf(deviceJwk), jwk: deviceJwk, addedAt: nowIso };
    if (p.state.devices.some(function (d) { return d.id === device.id; })) throw new Error('The new device key is already listed, which should not happen. Nothing was changed.');
    if (p.state.pq) {
      needPqCode();          // before a passkey is asked
      var st = await restorePqStep(b, p, device, diag);
      return finishImport(b, p, deviceKey, deviceJwk, device, st.ev, st.sig, st.pqHead, st.disc, diag);
    }
    var ev = await kd.addDeviceEvent(b.events.length ? b.events[b.events.length - 1].event : b.inception, device, nowIso);
    var H = await kd.eventHash(ev);
    var a = await ceremony(diag, 'restoring the identity with its passkey', function () { return navigator.credentials.get({ publicKey: {
      challenge: H, allowCredentials: [{ type: 'public-key', id: kd.unb64u(b.credentialId) }], userVerification: 'required',
      extensions: { prf: { eval: { first: SALT } } } } }); });
    var sig = assertionSig(b.credentialId, a);
    if (!(await kd.verifyAssertion(sig, key.jwk, H))) throw new Error('The passkey answered, but not with the one this identity lists, so nothing was changed.');
    var prf = prfOf(a);
    if (!prf) throw new Error('This authenticator did not return a PRF output, so the account secret cannot be unlocked.');
    var secret;
    try {
      secret = await crypto.subtle.unwrapKey('raw', kd.unb64u(b.wrappedAccountSecret), await prfKek(prf), 'AES-KW', { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    } catch (e) { throw new Error('The passkey could not open this backup\'s secret (it may be damaged, or made with another passkey), so nothing was changed.'); }
    finally { prf.fill(0); }
    if (kd.b64u(await crypto.subtle.sign('HMAC', secret, enc.encode('keo/check'))) !== b.check) throw new Error('The account secret did not unlock, so nothing was changed.');
    var disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
    if (disc.publicZ32 !== b.inception.state.discovery.key) throw new Error('The secret in this backup does not belong to the identity it names, so nothing was changed.');
    return finishImport(b, p, deviceKey, deviceJwk, device, ev, sig, null, disc, diag);
  }

  // The post-quantum identity's restore up to the signed event: unlock the secret (prompt 1, nothing signed), check it against the file and against BOTH keys the
  // log names (the discovery key and the post-quantum authority key), list the new device with the commitment to the key the secret makes for it, have the
  // passkey sign the finished event (prompt 2) and attest the log's new end. Nothing is written here. Resolves { ev, sig, pqHead, disc }.
  async function restorePqStep(b, p, device, diag) {
    var P = needPqCode(), pqState = p.state.pq, key = p.state.authority.keys.filter(function (k) { return k.id === b.credentialId; })[0], pair = null, dp = null;
    try {
      var secret;
      try { secret = await unlockSecret(b, diag, 'unlocking the account secret', false); }
      catch (e) { if (e && e.unlockFailed) throw new Error(e.message + ' Nothing was changed.'); throw e; }
      var disc = await kd.ed25519FromSeed(await kd.discoverySeed(secret, 1));
      if (disc.publicZ32 !== b.inception.state.discovery.key) throw new Error('The secret in this backup does not belong to the identity it names, so nothing was changed.');
      pair = await pqAuthorityFor(secret, pqState, 'The secret in this backup does not make the post-quantum key the identity lists, so nothing was changed.');
      dp = await P.deviceKeyPair(secret, pqState.version, device.id);
      var commit = await P.commitment(dp.publicKey);
      // the date written is read again: the person may have taken a while over the first prompt
      var nowMs = Date.now(), clock = kd.newEventTimeError({ inception: b.inception, sigs: b.sigs, events: b.events }, nowMs);
      if (clock) throw new Error(clock.error);
      var nowIso = new Date(nowMs).toISOString(), listed = Object.assign({}, device, { addedAt: nowIso, pq: commit });
      var ev = await kd.addDeviceEvent(b.events.length ? b.events[b.events.length - 1].event : b.inception, listed, nowIso);
      var H = await kd.eventHash(ev);
      var a = await ceremony(diag, 'restoring the identity with its passkey', function () { return navigator.credentials.get({ publicKey: {
        challenge: H, allowCredentials: [{ type: 'public-key', id: kd.unb64u(b.credentialId) }], userVerification: 'required' } }); });
      var sig = assertionSig(b.credentialId, a);
      if (!(await kd.verifyAssertion(sig, key.jwk, H))) throw new Error('The passkey answered, but not with the one this identity lists, so nothing was changed.');
      return { ev: ev, sig: sig, pqHead: P.makeHead(b.did, ev.seq, H, pair, pqState.version), disc: disc };
    } finally { if (pair) P.wipe(pair.secretKey, pair.seed); if (dp) P.wipe(dp.secretKey, dp.seed); }
  }

  // The end of a restore, the same for both kinds of identity: check the finished log (for one with post-quantum keys, with the attestation of its end), build
  // the record and write it, only if the identity is still not here.
  async function finishImport(b, p, deviceKey, deviceJwk, device, ev, sig, pqHead, disc, diag) {
    var events = b.events.concat([{ event: ev, sigs: { authority: [sig] } }]);
    var log = { inception: b.inception, sigs: b.sigs, events: events };
    if (pqHead) log.pqHead = pqHead;
    var v = pqHead ? await kd.verifyCurrent(log, b.did) : await kd.verifyLog(log, b.did);
    if (!v.ok) throw new Error('The finished log does not verify: ' + v.error + '. Nothing was changed.');
    if (!v.state.devices.some(function (d) { return d.id === device.id; })) throw new Error('The log did not take the new device. Nothing was changed.');
    var rec = { did: b.did, label: b.label, createdAt: b.createdAt, rpId: b.rpId, credentialId: b.credentialId,
      inception: b.inception, sigs: b.sigs, events: events, wrappedAccountSecret: b.wrappedAccountSecret, check: b.check,
      deviceKey: { privateKey: deviceKey.privateKey, publicKey: deviceKey.publicKey, publicJwk: deviceJwk }, discoveryKey: disc.privateKey };
    if (pqHead) rec.pqHead = pqHead;
    var exists = false;
    await withStore('readwrite', function (s) {
      var g = s.get(rec.did);
      g.onsuccess = function () { if (g.result) { exists = true; try { g.transaction.abort(); } catch (e) {} return; } s.put(rec); };
      return g;
    }).catch(function (e) { if (exists) throw new Error('This identity appeared on this device while the passkey was being asked, so nothing was changed.'); throw e; });
    var out = summary(rec);
    out.restored = true; out.deviceId = device.id; out.events = events.length; out.diag = diag;
    return out;
  }

  window.keoIdentity = { create: create, list: list, rename: rename, remove: remove, signIn: signIn, current: current,
    exportBackup: exportBackup, backupPreview: backupPreview, importBackup: importBackup,
    signOut: signOut, onEnd: onEnd, onLogGrew: onLogGrew, eventCount: eventCount, resume: resume, sessionWorldKey: sessionWorldKey, place: place, setPlace: setPlace, deviceProof: deviceProof, signWithDevice: signWithDevice, hostCertificate: hostCertificate,
    enrollRequest: enrollRequest, enrollWordsMatch: enrollWordsMatch, enrollCancel: enrollCancel, enrollGrant: enrollGrant, enrollPreview: enrollPreview, enrollComplete: enrollComplete, enrollAccept: enrollAccept,
    mailKeyState: mailKeyState, publishMailKey: publishMailKey, pqState: pqState, publishPq: publishPq, rotatePq: rotatePq, publishKeys: publishKeys, devicePq: devicePq, groupKeys: groupKeys, whenGroupKeys: whenGroupKeys, approveGroupKeys: approveGroupKeys };
})();
