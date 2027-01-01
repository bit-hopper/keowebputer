// A reader of a host's constellation log: what a device may BELIEVE of a log a host hands it, and what it then gives the rest of the shell.
// Loaded as a plain script in the shell page (window.keoCxLog) and require()d by the tests that run without a browser. Reached through
// keoHostClient.readConstellation (the glue that fetches with a pinned host key), which the sign-in step, the Constellations window, the writing ops and the
// postcard reader (keo-cxfeed.js) all read through; nothing calls this file directly.
//
// What it checks, entry by entry and in the order the host numbered them (keo-server lib/clog.js verifyEntry and lib/statement.js verifyStatement, copied
// rule for rule with their sentences, so that a device and a host never disagree about what an entry did; keo-server tests/cxlog-agreement.test.js runs
// the same entries through both):
//   1. THE HOST'S RECEIPT. Signed by the host's key (the one this device PINNED for that host, never the one a log page says), numbered one after the last,
//      pointing at the last receipt's hash, dated no earlier than the one before and not in the future, naming this event and this constellation. The
//      receipts are a hash chain: a host cannot reorder, drop or insert an entry for anybody who saw the chain.
//   2. THE AUTHOR'S STATEMENT. Signed from a device the author's identity log vouches for, made for THIS host's origin, judged as of the moment the host
//      received it (an author may be offline for hours), through the log book (`pin`) so a removed device cannot show an older log of its identity.
//   3. THE RULE. Only then does the entry go to keo-cxstate.js, which says whether this author may do this and what it changes.
// An entry whose statement or rule fails is DISPUTED, not a fault: it keeps its place in the numbering and has no effect (the host's own reading). A
// fault in the host's receipts or chain is STRUCTURAL: an honest host never produces one. The reader then stops for good ("fault"), keeps what it took
// before it, and refuses everything after.
//
// What it hands on, all read from entries that were checked and applied (never from what a host says about itself):
//   state / plan / canPost   for keo-cxstate.js's callers (who is in, what the next key change must be);
//   epochs / reasonOf        each key change's number, id, reason, the people it was sealed to and its checked body, so keo-epochkeys.js `reach` is given
//                            the REASON of every epoch from the log and nowhere else (a reason that is not 'add' stops it, which is what keeps a removed
//                            person out), and keo-epoch.js openEpoch is given `sealedTo`;
//   logOf(did)               the identity log an author showed, the longest one seen, for keo-cxready.js (which checks it again itself).
// `fetchCopy` asks the host for a member's copy of a key change and checks only that the answer is for that place and has the shape of a copy with its
// path; keo-epoch.js openEpoch checks the path leads to the root this reader holds, and opens it.
//
// What this does NOT do. It keeps nothing between runs: a reader starts from the first entry every time, so the cost grows with the log, and a host that
// later shows a SHORTER or different history is noticed only if the caller keeps `chain()` and compares it (compareChains). It does not read a mirror (the
// copy a second host keeps; a mirror serves no key-change copies yet either). It does not fetch a member's identity log from anywhere but the entries it
// read. It decides nothing about the host's key: the caller pins it (first key seen for a host stays, a different one later is refused) and passes the pinned
// one in.
//
// POSTS. A sealed post that was TAKEN (its statement checked, its author in, the rule satisfied: a disputed post has no effect and is not kept) is kept as
// { id, seq, author, receivedAt, epoch, sealed }, in the host's order. `author` is the DID of the statement that checked out, never a field the host sent;
// `receivedAt` is the host's own claim about the time (signed by the host, only held to be no earlier than the receipt before it), so it orders nothing: `seq`
// does. `epoch` is the key change the post was sealed under, which the rule above has already made equal to the log's current one when the post was taken.
// `sealed` is REBUILT from the five members a sealed body has, never the object the host sent. This file opens nothing: it holds no key, and what a sealed
// post says is for keo-cxfeed.js (with keo-cxpost.js and the keys this device holds). The memory is bounded: past MAX_POST_BYTES of sealed text the OLDEST
// posts are let go and counted (`postsDropped`), so a long log is read in full for its numbering and chain but only its newest posts are held.
// A PUBLIC post (a constellation that is not private) is a postcard in the clear, { kind: 'card', card }, kept in a list of its own, `cards()`, as
// { id, seq, author, receivedAt, card } under the same rules (taken, author from the checked statement, the card a CLONE of the body, never the host's object)
// and the same bound (`cardsDropped`). The rule has already judged the card (keo-cxstate.js: the card checker and the size), and keo-cxfeed.js checks it again
// and rebuilds it before anything is drawn. A plain TEXT post is not a card: it is only counted (`textPosts`), the lounge draws none.
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-did.js') : root.keoDid, node ? require('./keo-epoch.js') : root.keoEpoch, node ? require('./keo-cxstate.js') : root.keoCxState);
  if (node) module.exports = api; else root.keoCxLog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kd, ke, cs) {
  'use strict';

  var EVENT_PURPOSE = 'keo-cx-event', RECEIPT_PURPOSE = 'cx-receipt', HOST_LABEL = 'keo/host/v1';
  var EVENT_QUEUE_MS = 24 * 60 * 60 * 1000;                  // how old an author's statement may be when the host took it in
  var SKEW_MS = 2 * 60 * 1000, MAX_CERT_MS = 13 * 60 * 60 * 1000, FIRST_SESSION_MS = 12 * 60 * 60 * 1000 + 30 * 60 * 1000, MAX_AUD = 16;
  var NONCE_RE = /^[A-Za-z0-9_-]{16,32}$/;
  var PAGE = 50, MAX_ENTRIES = 20000;                        // entries asked for at a time; the most one read takes (a host may hold more: said in words)
  var MAX_POST_BYTES = 32 * 1024 * 1024;                     // how much sealed text of posts one reader holds (characters of the sealed contents); the oldest go first
  // A member may carry ONE of their own signed name records in the bundle of their statement (see NAMES below). The reader keeps the latest one each author showed, at
  // most this many bytes of it (JSON) and for at most this many authors (the oldest-shown go first), so a hostile member cannot make a reader hold much.
  var MAX_CARRIED_BYTES = 32 * 1024, MAX_CARRIED_AUTHORS = 300;
  var MAX_LOOK_ENTRY = 16 * 1024;                            // the most a kept `room-set` body may be (JSON); a look is at most 2,048 bytes opened, so none that is honest is near it
  var SEALED_CAP = 32000;                                    // the host's cap on one sealed post (keo-cxstate.js MAX_SEALED_BYTES)
  var subtle = globalThis.crypto.subtle, enc = new TextEncoder();

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function plainJwk(j) { return { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; }
  function jwkText(j) { return kd.canonicalJson(plainJwk(j)); }
  function signedBytes(hello) { return enc.encode(kd.canonicalJson(hello)); }
  // The log a bundle carries, as the log book keeps it: `pqHead` (the post-quantum attestation of the log's end) is a member only when the bundle has one.
  function bundleLog(bundle) {
    var log = { inception: bundle.inception, sigs: bundle.inceptionSigs, events: bundle.events || [] };
    if (bundle.pqHead !== undefined) log.pqHead = bundle.pqHead;
    return log;
  }
  async function bundleRef(bundle) { return kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(bundle)))); }
  async function helloHash(hello) { return kd.b64u(await kd.eventHash(hello)); }
  async function receiptHash(r) { return kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(r)))); }

  // ---- the host's signature (keo-server lib/hostkey.js verifyHost): label 0x00 purpose 0x00 canonicalJson(obj), Ed25519, the key as z-base-32
  async function verifyHost(keyZ32, purpose, obj, sig) {
    try {
      var raw = kd.z32decode(keyZ32);
      if (raw.length !== 32 || kd.z32encode(raw) !== keyZ32) return false;
      var a = enc.encode(HOST_LABEL), b = enc.encode(purpose), c = enc.encode(kd.canonicalJson(obj));
      var msg = new Uint8Array(a.length + 1 + b.length + 1 + c.length);
      msg.set(a, 0); msg[a.length] = 0; msg.set(b, a.length + 1); msg[a.length + 1 + b.length] = 0; msg.set(c, a.length + b.length + 2);
      var key = await subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
      return await subtle.verify({ name: 'Ed25519' }, key, kd.unb64u(sig), msg);
    } catch (e) { return false; }
  }

  // ---- the author's statement (keo-server lib/statement.js), judged as of `received`
  // When (ms) the log removed each device, keyed by the device's public key. `seenAt` (one entry per event: when the log book first saw it) stops a removal
  // written with an old date from reaching back over what was received before the book knew of it.
  function removalTimes(log, seenAt) {
    var idToJwk = new Map(), out = new Map(), st = log.inception && log.inception.state;
    ((st && st.devices) || []).forEach(function (d) { idToJwk.set(d.id, d.jwk); });
    (log.events || []).forEach(function (x, i) {
      var e = x && x.event;
      if (!e) return;
      if (e.add && e.add.device) idToJwk.set(e.add.device.id, e.add.device.jwk);
      if (e.remove && e.remove.deviceId && idToJwk.has(e.remove.deviceId)) {
        var own = Date.parse(e.time), seen = seenAt && seenAt[i];
        out.set(jwkText(idToJwk.get(e.remove.deviceId)), typeof seen === 'number' && seen > own ? seen : own);
      }
    });
    return out;
  }
  function listedAt(devJwk, log) {
    var want = jwkText(devJwk);
    function has(l) { return (l || []).some(function (d) { return d && d.jwk && jwkText(d.jwk) === want; }); }
    if (has(log.inception.state.devices)) return Date.parse(log.inception.time);
    var evs = log.events || [];
    for (var i = 0; i < evs.length; i++) { var e = evs[i] && evs[i].event; if (e && e.add && e.add.device && has([e.add.device])) return Date.parse(e.time); }
    return null;
  }
  // null when the certificate stands for the device at time t (ms), else a sentence. The certificate is for the HOST: cert.aud is its origin or a list that has it.
  async function certError(cert, bundleLog, state, did, t, received, audience, seenAt) {
    if (!cert || typeof cert !== 'object' || cert.v !== 1 || cert.did !== did) return 'the delegation is not for this identity';
    var exp = Date.parse(cert.exp), iat = Date.parse(cert.issuedAt);
    if (!(iat > 0) || !(exp > 0)) return 'the delegation has no dates';
    if (!(exp > t)) return 'the delegation had expired when the statement was made';
    if (!(iat <= t + SKEW_MS)) return 'the delegation is dated after the statement';
    if (exp - iat > MAX_CERT_MS) return 'the delegation lasts longer than a session may';
    var auds = Array.isArray(cert.aud) ? cert.aud : [cert.aud];
    if (auds.length < 1 || auds.length > MAX_AUD || !auds.every(function (a) { return typeof a === 'string'; })) return 'the delegation names no usable host';
    if (auds.indexOf(audience) < 0) return 'the delegation is for another host';
    if (!Array.isArray(cert.scope) || cert.scope.indexOf('sign') < 0) return 'the delegation does not allow signing';
    var dj = cert.devicePubKeyJwk;
    if (!kd.isPublicEcJwk(dj)) return 'the device key is malformed';
    // removed before the host took the statement in: refused whatever vouches for it; removed after: the statement was good when it was received
    var gone = removalTimes(bundleLog, seenAt).get(jwkText(dj));
    if (gone !== undefined && gone <= received) return 'the device had been removed from the identity';
    if ((state.revokedDevices || []).some(function (d) { return jwkText(d.jwk) === jwkText(dj); }) && gone === undefined) return 'the device has been removed from the identity';
    var key = state.authority.keys.filter(function (k) { return k.id === cert.authorityKeyId; })[0];
    if (!key) return 'the delegation names an authority key the identity does not have';
    if (cert.via === 'inception' || cert.via === 'log') {
      var from = cert.via === 'inception' ? bundleLog.inception.state.devices : state.devices;
      if (!(from || []).some(function (d) { return jwkText(d.jwk) === jwkText(dj); })) return 'the device is not listed in the identity\'s ' + (cert.via === 'inception' ? 'inception' : 'log');
      var at = listedAt(dj, bundleLog);
      if (!(at > 0) || !(exp <= at + FIRST_SESSION_MS)) return 'the device\'s first session has run out (it must sign in again with its passkey)';
      return null;
    }
    if (cert.via !== undefined) return 'the delegation is of an unknown kind';
    var bare = {};
    Object.keys(cert).forEach(function (k) { if (k !== 'assertion') bare[k] = cert[k]; });
    var ok = cert.assertion && (await kd.verifySignature(cert.assertion, key, await kd.eventHash(bare), 'session'));
    return ok ? null : 'the delegation\'s passkey signature does not verify';
  }

  // msg = { hello, sig }; bundle = { did, inception, inceptionSigs, events?, cert }. opts: { audience, purposes, now, received, maxQueue, pin, cache? }.
  // `cache` (a Map) keeps the answer of verifyLog per bundle reference: the same bytes always verify the same way, and an identity's log is the dear part.
  // Resolves { ok: true, did, hello } or { ok: false, error }.
  async function verifyStatement(msg, bundle, opts) {
    var fail = function (m) { return { ok: false, error: m }; };
    try {
      if (!opts || !opts.audience || !Array.isArray(opts.purposes)) return fail('verifyStatement was not told what to accept');
      var now = opts.now === undefined ? Date.now() : opts.now, received = opts.received === undefined ? now : opts.received;
      var maxQueue = opts.maxQueue === undefined ? 5 * 60 * 1000 : opts.maxQueue, h = msg && msg.hello;
      if (!h || typeof h !== 'object' || typeof msg.sig !== 'string' || h.v !== 1) return fail('That is not a keo statement.');
      if (opts.purposes.indexOf(h.purpose) < 0) return fail('That statement is for something else.');
      if (h.aud !== opts.audience) return fail('That statement is for another host.');
      if (typeof h.nonce !== 'string' || !NONCE_RE.test(h.nonce)) return fail('That statement has a bad nonce.');
      var ref = (bundle && typeof bundle === 'object') ? await bundleRef(bundle) : null;
      if (!bundle || typeof bundle !== 'object' || typeof h.bundle !== 'string' || h.bundle !== ref) return fail('The proof does not match the statement.');
      if (typeof h.did !== 'string' || bundle.did !== h.did) return fail('The proof is for another identity.');
      var t = Date.parse(h.time);
      if (!(t > received - maxQueue)) return fail('That statement is too old.');
      if (t > received + SKEW_MS) return fail('That statement is dated in the future (check the clock).');
      var log = bundleLog(bundle);
      // verifyCurrent: an identity with post-quantum keys must show the attestation that its log ends where it does (see keo-did.js)
      var v = opts.cache && opts.cache.has(ref) ? opts.cache.get(ref) : await kd.verifyCurrent(log);
      if (opts.cache && !opts.cache.has(ref)) opts.cache.set(ref, v);
      if (!v.ok) return fail('The identity does not verify: ' + v.error);
      if (v.did !== h.did) return fail('The identity does not match its proof.');
      var state = v.state, seenAt = null;
      if (opts.pin) {
        var r = await opts.pin(h.did, log), status = r && r.status;
        seenAt = (r && r.seenAt) || null;
        if (status === 'shorter') {
          // an older copy of a log this device already keeps: nothing it shows is taken as the present state, the kept, newer log decides
          var kv = r.kept && (await kd.verifyCurrent(r.kept, h.did));
          if (!kv || !kv.ok) return fail('The identity\'s kept log could not be used to check this one.');
          state = kv.state; log = r.kept;
        } else if (status === 'fork') return fail('That identity\'s history disagrees with what this host has already seen of it.');
        else if (status === 'full') return fail('This host is not taking in new identities at the moment.');
        else if (status !== 'new' && status !== 'same' && status !== 'extended') return fail('That identity could not be checked against what this host already knows of it.');
      }
      var ce = await certError(bundle.cert, log, state, h.did, t, received, opts.audience, seenAt);
      if (ce) return fail('The device is not vouched for: ' + ce + '.');
      var P = state.pq ? kd.pqLib() : null;
      if (state.pq) {
        // An identity with post-quantum keys: the delegation carries a post-quantum signature too, and is not one that no passkey signed
        if (!P) return fail('This identity has post-quantum keys and this build cannot check them.');
        var pce = await P.certPqError(bundle.cert, state.pq);
        if (pce) return fail('The device is not vouched for: ' + pce + '.');
      }
      var devKey = await subtle.importKey('jwk', plainJwk(bundle.cert.devicePubKeyJwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      var sigOk = false;
      try { sigOk = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, devKey, kd.unb64u(msg.sig), signedBytes(h)); } catch (e) { sigOk = false; }
      if (!sigOk) return fail('The signature does not match.');
      if (P) {
        var pde = await P.devicePqError(msg.pq, 'statement', signedBytes(h), state, bundle.cert.devicePubKeyJwk);
        if (pde) return fail('The signature is not enough for this identity: ' + pde + '.');
      }
      return { ok: true, did: h.did, hello: h, keyed: !!(state && state.encryption) };
    } catch (e) {
      return fail('That statement could not be checked.');
    }
  }

  // Two lists of receipt hashes (what two readers compare to see whether they were shown the same history): the same rule as the identity log book.
  function compareChains(kept, shown) {
    if (!kept) return { status: 'new' };
    var n = Math.min(kept.length, shown.length);
    for (var i = 0; i < n; i++) if (kept[i] !== shown[i]) return { status: 'fork', at: i + 1 };
    return { status: shown.length > kept.length ? 'extended' : shown.length === kept.length ? 'same' : 'shorter' };
  }

  // ---- the reader
  // o: { host (as the host writes its own name), origin (the audience a certificate must name: keoHostClient.originOf(host)), hostKey (the PINNED key, z-base-32),
  //      pin (the log book: (did, log) -> { status, kept?, seenAt? }; give it always), now (ms or a function; default the clock),
  //      maxPostBytes (how much sealed text of posts to hold; default MAX_POST_BYTES) }
  function createReader(o) {
    if (!o || typeof o.host !== 'string' || typeof o.origin !== 'string' || typeof o.hostKey !== 'string') throw new Error('A reader needs the host, its origin and its pinned key.');
    var R = { state: cs.emptyState(o.host), head: null, lastReceived: 0, chain: [], epochs: {}, logs: {}, fault: null, cache: new Map(), applied: 0, created: null, posts: [], postBytes: 0, postsDropped: 0, cards: [], cardBytes: 0, cardsDropped: 0, notes: [], noteBytes: 0, notesDropped: 0, textPosts: 0, carried: Object.create(null), carriedOrder: [], look: null, createdBy: null };
    var queue = Promise.resolve();
    var postCap = o.maxPostBytes > 0 ? o.maxPostBytes : MAX_POST_BYTES;   // `maxPostBytes` is for tests and callers that want less
    var clock = function () { return typeof o.now === 'function' ? o.now() : o.now === undefined ? Date.now() : o.now; };

    function noteLog(bundle) {
      var log = bundleLog(bundle), kept = R.logs[bundle.did];
      var c = kd.compareLogs(kept, log);
      if (c.status === 'new' || c.status === 'extended') R.logs[bundle.did] = log;
    }

    // What an author carries: the name record in `bundle.names` of a statement that checked out and whose event was TAKEN (the bundle is covered by the statement's
    // signature, so the author chose it). It is only kept here, as the author's own words, and is NOT believed: keo-hostclient.js checks it against the host that
    // signed it. The author's latest statement decides (one that carries nothing clears it), except a key change, which carries nothing by design (its request is full
    // of copies) and says nothing about a name. A record that is not exactly one object, or is over the byte cap, counts as carrying nothing.
    function noteCarried(did, bundle, type) {
      if (type === 'epoch') return;
      var n = bundle && bundle.names, rec = Array.isArray(n) && n.length === 1 && isObj(n[0]) ? n[0] : null, text = null;
      if (rec) { try { text = JSON.stringify(rec); } catch (e) { text = null; } }
      if (text === null || text.length > MAX_CARRIED_BYTES) { if (R.carried[did] !== undefined) { delete R.carried[did]; R.carriedOrder.splice(R.carriedOrder.indexOf(did), 1); } return; }
      if (R.carried[did] === undefined) R.carriedOrder.push(did);
      R.carried[did] = text;
      while (R.carriedOrder.length > MAX_CARRIED_AUTHORS) delete R.carried[R.carriedOrder.shift()];
    }

    // Keeps a post that was taken. `author` is the verified statement's DID. The body was already judged by the rule (exactly kind and sealed, the sealed body of a
    // valid shape within the host's cap, under the current key), and is looked at again here because what is kept is what a caller will open. `role` is what the author WAS
    // in the constellation when the host took the post ('owner', 'admin' or 'member', worked out from the log as it stood then, never from a later change): the host cannot tell
    // what a sealed post says, so a rule that depends on who was allowed to say it (a description: keo-cxfeed.js aboutOf) can only be applied from here.
    function keepPost(id, rc, author, sealed, role) {
      if (ke.bodyError(sealed, SEALED_CAP)) return;
      var s = { v: sealed.v, suite: sealed.suite, epoch: sealed.epoch, salt: sealed.salt, ct: sealed.ct };
      R.posts.push({ id: id, seq: rc.seq, author: author, receivedAt: rc.receivedAt, epoch: s.epoch, role: role === 'owner' || role === 'admin' ? role : 'member', sealed: s });
      R.postBytes += s.ct.length;
      while (R.postBytes > postCap && R.posts.length > 1) { R.postBytes -= R.posts.shift().sealed.ct.length; R.postsDropped++; }
    }

    // Keeps a public post that was taken. The card is copied through JSON, so what is kept is plain data and not an object the host's answer holds.
    function keepCard(id, rc, author, card) {
      var copy = JSON.parse(JSON.stringify(card)), size = JSON.stringify(copy).length;
      R.cards.push({ id: id, seq: rc.seq, author: author, receivedAt: rc.receivedAt, card: copy, size: size });
      R.cardBytes += size;
      while (R.cardBytes > postCap && R.cards.length > 1) { R.cardBytes -= R.cards.shift().size; R.cardsDropped++; }
    }

    // Keeps a public note (a description, an event or an answer to one, in the clear: keo-cxpost.js noteRead) that was taken. `role` is what the author WAS when the host took it, as for
    // keepPost: the host already refuses a description or an event from anybody but an owner or an admin (keo-cxstate.js), and keo-cxfeed.js applies the same rule from this role again.
    // Copied through JSON, so what is kept is plain data. The same bound as the cards, counted apart (`notesDropped`).
    function keepNote(id, rc, author, note, role) {
      var copy = JSON.parse(JSON.stringify(note)), size = JSON.stringify(copy).length;
      R.notes.push({ id: id, seq: rc.seq, author: author, receivedAt: rc.receivedAt, role: role === 'owner' || role === 'admin' ? role : 'member', note: copy, size: size });
      R.noteBytes += size;
      while (R.noteBytes > postCap && R.notes.length > 1) { R.noteBytes -= R.notes.shift().size; R.notesDropped++; }
    }

    // Keeps the latest `room-set` that was taken: a room's settings and look. `author` is the verified statement's DID (an owner or an admin, by the rule). The body is
    // a CLONE of what the rule judged (the settings in the clear and either the look's fields in the clear or one sealed body), so what is kept is plain data; the
    // reader does not open it (keo-cxfeed.js roomView does, with a key this device holds). A body larger than any the rule lets through clears the kept look instead
    // of leaving an older one in its place, so a look is never shown as current when it is not.
    function keepLook(rc, author, body) {
      var copy = JSON.parse(JSON.stringify(body));
      R.look = JSON.stringify(copy).length > MAX_LOOK_ENTRY ? null : { seq: rc.seq, receivedAt: rc.receivedAt, author: author, body: copy };
    }

    // One entry. -> { ok: true, applied, error? } or { ok: false, error } (structural: nothing was changed).
    async function takeOne(entry, bundles) {
      var fail = function (m) { return { ok: false, error: m }; };
      try {
        var rc = entry && entry.receipt, S = R.state;
        if (!isObj(rc) || rc.v !== 1 || rc.type !== 'receipt' || typeof entry.rsig !== 'string' || !isObj(entry.msg) || !isObj(entry.msg.hello)) return fail('That is not a log entry.');
        if (rc.host !== o.host) return fail('That receipt is from another host.');
        if (rc.seq !== S.seq + 1) return fail('That receipt does not follow the last one (seq).');
        if (rc.prev !== R.head) return fail('That receipt does not point at the last one (prev).');
        if (!(await verifyHost(o.hostKey, RECEIPT_PURPOSE, rc, entry.rsig))) return fail('The host did not sign that receipt.');
        var received = Date.parse(rc.receivedAt);
        if (!(received > 0)) return fail('That receipt has no time.');
        if (received < R.lastReceived) return fail('That receipt is dated before the one before it.');
        if (received > clock() + SKEW_MS) return fail('That receipt is dated in the future (check the clock).');
        var id = await helloHash(entry.msg.hello);
        if (rc.event !== id) return fail('That receipt is for a different event.');
        if (rc.cx !== (rc.seq === 1 ? id : S.cx)) return fail('That receipt is for another constellation.');
        if (rc.seq === 1) R.created = rc.receivedAt;      // the host's own claim of when the constellation began: for a screen to show, it proves nothing
        var bundle = bundles && bundles[entry.msg.hello.bundle], head = await receiptHash(rc), h = entry.msg.hello;
        var dispute = function (why) {
          S.seq = rc.seq; S.disputed.push({ seq: rc.seq, error: why });
          R.head = head; R.lastReceived = received; R.chain.push(head);
          return { ok: true, applied: false, error: why };
        };
        if (!bundle) return dispute('the author\'s proof was not sent');
        var v = await verifyStatement(entry.msg, bundle, { audience: o.origin, purposes: [EVENT_PURPOSE], now: received, received: received, maxQueue: EVENT_QUEUE_MS, pin: o.pin, cache: R.cache });
        if (!v.ok) return dispute(v.error);
        // what the rule is given: a type or a constellation that is not text is something no rule accepts, so it is named by a sentinel no real value equals
        var ev = { id: id, type: typeof h.type === 'string' ? h.type : '\u0000', cx: (h.cx === null || typeof h.cx === 'string') ? h.cx : '\u0000', who: v.did, keyed: v.keyed === true, body: h.body };
        var due = null;
        if (ev.type === 'epoch' && isObj(h.body) && typeof h.body.reason === 'string') due = h.body.reason === 'add' ? (S.epochPending || []).slice().sort() : Object.keys(S.members).sort();
        var res = await cs.apply(S, ev, { inPlace: true });
        if (!res.ok) return fail('That entry could not be checked.');
        R.head = head; R.lastReceived = received; R.chain.push(head);
        noteLog(bundle);
        if (res.applied) {
          R.applied++;
          noteCarried(v.did, bundle, ev.type);
          if (ev.type === 'genesis') R.createdBy = v.did;      // who began it: the author of the verified first statement, for a screen to name
          if (ev.type === 'post' && S.policy && isObj(h.body)) {
            if (S.policy.sealed) { if (h.body.kind === 'sealed' && isObj(h.body.sealed)) keepPost(id, rc, v.did, h.body.sealed, S.members[v.did] && S.members[v.did].role); }
            else if (h.body.kind === 'card' && isObj(h.body.card)) keepCard(id, rc, v.did, h.body.card);
            else if (h.body.kind === 'note' && isObj(h.body.note)) keepNote(id, rc, v.did, h.body.note, S.members[v.did] && S.members[v.did].role);
            else R.textPosts++;
          }
          if (ev.type === 'room-set' && isObj(h.body)) keepLook(rc, v.did, h.body);
          if (due) R.epochs[h.body.epoch] = { n: h.body.epoch, id: id, seq: rc.seq, receivedAt: rc.receivedAt, reason: h.body.reason, history: !!h.body.history, sealedTo: due, body: JSON.parse(JSON.stringify(h.body)) };
        }
        return { ok: true, applied: res.applied, error: res.error };
      } catch (e) {
        return fail('That entry could not be checked.');
      }
    }

    // Takes entries in the host's order, continuing from what was taken. -> { ok: true, taken, applied, seq, head } or { ok: false, error, at } (`at` is the number the
    // failing entry should have had; what came before it was kept). After a failure the reader refuses everything: an honest host never fails this way.
    function add(entries, bundles) {
      var p = queue.then(async function () {
        if (R.fault) return { ok: false, error: R.fault.error, at: R.fault.at };
        if (!Array.isArray(entries)) return { ok: false, error: 'That is not a list of entries.', at: R.state.seq + 1 };
        var taken = 0, applied = 0;
        for (var i = 0; i < entries.length; i++) {
          var r = await takeOne(entries[i], bundles);
          if (!r.ok) { R.fault = { error: r.error, at: R.state.seq + 1 }; return { ok: false, error: r.error, at: R.fault.at, taken: taken }; }
          taken++; if (r.applied) applied++;
        }
        return { ok: true, taken: taken, applied: applied, seq: R.state.seq, head: R.head };
      });
      queue = p.catch(function () {});
      return p;
    }

    function clone(x) { return JSON.parse(JSON.stringify(x)); }
    var api = {
      add: add,
      get seq() { return R.state.seq; },
      get head() { return R.head; },
      get cx() { return R.state.cx; },
      get fault() { return R.fault ? { error: R.fault.error, at: R.fault.at } : null; },
      // the receipt hashes in order (keep them to notice a host that later shows another history: compareChains)
      chain: function () { return R.chain.slice(); },
      // a copy of what is read of the constellation; `seen` (every event id) is left out
      info: function () {
        var s = R.state, out = { host: s.host, cx: s.cx, name: s.name, policy: clone(s.policy), seq: s.seq, head: R.head, members: clone(s.members), disputed: clone(s.disputed), created: R.created, createdBy: R.createdBy };
        if (s.parent !== undefined) out.parent = s.parent;      // a room: the constellation it belongs to, and its settings that are on (voice, video, ephemeral, look)
        if (s.room) out.room = clone(s.room);
        if (s.archived) out.archived = true;                    // a room that was archived and not restored (`room-archive`)
        if (s.policy && s.policy.sealed) { out.epoch = clone(s.epoch); out.epochPending = s.epochPending.slice(); out.epochFresh = s.epochFresh; }
        return out;
      },
      plan: function () { return cs.plan(R.state); },
      canPost: function () { return cs.canPost(R.state); },
      // every key change that was TAKEN (a refused one is not here), in order: { n, id, seq, receivedAt, reason, history, sealedTo, body }
      epochs: function () { return Object.keys(R.epochs).map(Number).sort(function (a, b) { return a - b; }).map(function (n) { return clone(R.epochs[n]); }); },
      epoch: function (n) { return R.epochs[n] ? clone(R.epochs[n]) : null; },
      // why each epoch was made, for keo-epochkeys.js `reach` (an object { n: reason } or, as a function, reasonOf)
      reasons: function () { var out = {}; Object.keys(R.epochs).forEach(function (n) { out[n] = R.epochs[n].reason; }); return out; },
      reasonOf: function (n) { return R.epochs[n] ? R.epochs[n].reason : undefined; },
      // the sealed posts that were taken and are still held, oldest first: { id, seq, author, receivedAt, epoch, role (the author's role when it was taken), sealed } (see POSTS above). Fresh objects every time.
      posts: function () { return R.posts.map(function (p) { return { id: p.id, seq: p.seq, author: p.author, receivedAt: p.receivedAt, epoch: p.epoch, role: p.role, sealed: { v: p.sealed.v, suite: p.sealed.suite, epoch: p.sealed.epoch, salt: p.sealed.salt, ct: p.sealed.ct } }; }); },
      // how many taken posts were let go because the reader holds only so much (the oldest first)
      get postsDropped() { return R.postsDropped; },
      // the public postcards that were taken and are still held, oldest first: { id, seq, author, receivedAt, card } (see POSTS above). Fresh copies every time.
      cards: function () { return R.cards.map(function (c) { return { id: c.id, seq: c.seq, author: c.author, receivedAt: c.receivedAt, card: JSON.parse(JSON.stringify(c.card)) }; }); },
      get cardsDropped() { return R.cardsDropped; },
      // the public notes (descriptions, events and answers in the clear) that were taken and are still held, oldest first: { id, seq, author, receivedAt, role (the author's role when it was
      // taken), note }. Fresh copies every time. A constellation that is private holds none (its are sealed posts).
      notes: function () { return R.notes.map(function (n) { return { id: n.id, seq: n.seq, author: n.author, receivedAt: n.receivedAt, role: n.role, note: JSON.parse(JSON.stringify(n.note)) }; }); },
      get notesDropped() { return R.notesDropped; },
      // how many plain text posts were taken (a constellation that is not private; they are not cards and nothing here holds them)
      get textPosts() { return R.textPosts; },
      // the name record this author last carried (a fresh copy), or null. It is what the author SAID, not checked: see NAMES below and keo-hostclient.js `names`.
      carried: function (did) { return typeof did === 'string' && R.carried[did] !== undefined ? JSON.parse(R.carried[did]) : null; },
      // a room's latest settings entry that was taken, or null: { seq, receivedAt, author, body } (a fresh copy). It is what the room's owner or an admin SAID: the body is
      // the settings in the clear and the look in the clear (a room that is not private) or sealed (a private one), unopened. `seq` equals `info().room.look`.
      lookEntry: function () { return R.look ? clone(R.look) : null; },
      // the identity log an author of this constellation showed in a statement that checked out (the longest seen), or null; for keo-cxready.js `logOf`
      logOf: function (did) { return R.logs[did] ? clone(R.logs[did]) : null; }
    };
    return api;
  }

  // ---- fetching. `get(url)` resolves { status, ok, body } (keoHostClient's request) or throws a sentence; the caller has already checked the host name and pinned the key.
  function fetchFail(m, extra) { var e = { ok: false, error: m }; if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; }); return e; }

  // Reads a constellation's whole log from its home host, page by page, checking as it goes. o: createReader's options plus { name, get, pageSize?, maxEntries? }.
  // -> { ok: true, reader } or { ok: false, error, at?, notFound? }.
  async function read(o) {
    var reader, limit = o && o.pageSize > 0 && o.pageSize <= 200 ? Math.floor(o.pageSize) : PAGE, cap = (o && o.maxEntries) || MAX_ENTRIES;
    try { reader = createReader(o); } catch (e) { return fetchFail(e.message); }
    var nameWhy = cs.nameError(o.name);
    if (nameWhy) return fetchFail(nameWhy);
    var after = 0, b = null;
    for (;;) {
      var res;
      try { res = await o.get(o.origin + '/c/' + encodeURIComponent(o.name) + '/log?after=' + after + '&limit=' + limit); }
      catch (e) { return fetchFail(e && e.message ? e.message : 'The host could not be reached.'); }
      if (res && res.status === 404) return fetchFail('That host has no constellation of that name.', { notFound: true });
      b = res && res.body;
      if (!res || !res.ok || !isObj(b) || b.ok !== true) return fetchFail((isObj(b) && typeof b.error === 'string' && b.error) || 'The host did not give that log.');
      if (!Array.isArray(b.entries) || !isObj(b.bundles) || b.entries.length > limit || !Number.isInteger(b.seq) || b.seq < 0 || b.name !== o.name) return fetchFail('The host\'s answer is not a page of a log.');
      var r = await reader.add(b.entries, b.bundles);
      if (!r.ok) return fetchFail(r.error, { at: r.at });
      if (reader.seq > b.seq) return fetchFail('The host\'s log page contradicts itself.');
      if (reader.seq === b.seq) break;
      if (b.entries.length === 0) return fetchFail('The host\'s log is shorter than it says.');
      if (reader.seq >= cap) return fetchFail('This constellation\'s log is longer than this device will read (' + cap + ' entries).');
      after = reader.seq;
    }
    if (reader.head !== (b.head === undefined ? null : b.head)) return fetchFail('The host\'s own summary of its log does not match its entries.');
    if (reader.cx !== null && typeof b.cx === 'string' && b.cx !== reader.cx) return fetchFail('The host\'s log page is for another constellation.');
    return { ok: true, reader: reader };
  }

  // A member's copy of one key change, with the path that leads it to the root the log holds. Checks that the answer is for this constellation, this key
  // change and this person, that it has the shape of a copy with its path, and that it sits where the log's list of people says it should; whether the path
  // really leads to the root is keo-epoch.js openEpoch's check (it has the root, from reader.epoch(n).body).
  // -> { ok: true, download: { copy, index, path } } or { ok: false, error }
  async function fetchCopy(o) {
    try {
      var e = o.reader.epoch(o.epoch);
      if (!e) return fetchFail('That key change is not in the log this device read.');
      var at = e.sealedTo.indexOf(o.did);
      if (at < 0) return fetchFail('That key change was not made for this person: they follow it from the one before.', { notSealed: true });
      var res = await o.get(o.origin + '/c/' + encodeURIComponent(o.name) + '/epoch/' + o.epoch + '/copy/' + encodeURIComponent(o.did));
      if (res && res.status === 404) return fetchFail('The host holds no copy of that key change for this person.', { notFound: true });
      var b = res && res.body;
      if (!res || !res.ok || !isObj(b) || b.ok !== true) return fetchFail((isObj(b) && typeof b.error === 'string' && b.error) || 'The host did not give that copy.');
      if (b.cx !== o.reader.cx || b.epoch !== o.epoch) return fetchFail('The host\'s answer is for another key change.');
      var why = ke.downloadError(b.download);
      if (why) return fetchFail('The host\'s copy ' + why + '.');
      if (b.download.copy.to !== o.did || b.download.index !== at) return fetchFail('That is not this person\'s copy.');
      return { ok: true, download: b.download };
    } catch (err) {
      return fetchFail(err && err.message ? err.message : 'The copy could not be fetched.');
    }
  }

  // ---- NAMES: which name@host a member holds on the constellation's own host.
  // The log holds only DIDs. A host gives each person one name (keo-server lib/handles.js), signs a record that binds it to the DID, and keeps the person's own signed
  // claim that record rests on. A record is believed here only when ALL of it checks, as handles.js verifyRecord checks it: the host's signature under the PINNED key,
  // the address (this host, a name the host's rules allow), the DID asked about, 'active', the claim by that DID for that name and addressed to this host, and the
  // claim's hash equal to the one the host signed. Without the claim a host could put any name on any DID; without the signature anybody could. A record that
  // fails any step is left out, never half believed: the person is then shown by their short DID.
  // What this proves: that the host, when it signed, gave this name to this identity with the identity's consent. It does not prove the host still does (a record has no
  // expiry; a name given back is a newer record), so a name is a LABEL for the person on screen and the DID stays who they are. `fetchNames` asks only the
  // constellation's own host. A person whose name is on ANOTHER host is never asked about there (that host would learn who is in this constellation): the person
  // CARRIES their own record in the bundle of their statements (`reader.carried`), and keo-hostclient.js `names` checks it with `verifyNameRecord` under that host's key.
  var CLAIM_PURPOSE = 'keo-host-claim', HANDLE_PURPOSE = 'handle', HANDLE_VERSION = 2, CLAIM_QUEUE_MS = 60 * 60 * 1000, NAMES_ASK = 20;

  // rec = { attestation, sig, claim: { msg, bundle } }. o: { host, origin, hostKey (pinned, z-base-32), did (whom the record must be about), pin, cache?, now? }.
  // -> { ok: true, address: 'name@host', seq } or { ok: false, error }
  async function verifyNameRecord(rec, o) {
    var fail = function (m) { return { ok: false, error: m }; };
    try {
      var a = isObj(rec) ? rec.attestation : null, c = isObj(rec) ? rec.claim : null;
      if (!isObj(a) || a.v !== HANDLE_VERSION || a.type !== 'handle' || typeof rec.sig !== 'string') return fail('That is not a name record.');
      if (a.host !== o.host || cs.nameError(a.name)) return fail('That name record is for another host or has a name this host could not give.');
      if (a.did !== o.did) return fail('That name record is for another identity.');
      if (a.status !== 'active' || a.to !== undefined) return fail('That name record is not an active one.');
      if (!Number.isInteger(a.seq) || a.seq < 1) return fail('That name record has a bad sequence number.');
      if (!(await verifyHost(o.hostKey, HANDLE_PURPOSE, a, rec.sig))) return fail('The host did not sign that name record.');
      var t = Date.parse(a.time), now = o.now === undefined ? Date.now() : o.now;
      if (!(t > 0) || t > now + SKEW_MS) return fail('That name record has a bad date.');
      if (!isObj(c) || !isObj(c.msg) || !isObj(c.bundle) || !isObj(c.msg.hello)) return fail('That name record comes without the claim it rests on.');
      if (a.claim !== (await helloHash(c.msg.hello))) return fail('The claim is not the one the host recorded.');
      var v = await verifyStatement(c.msg, c.bundle, { audience: o.origin, purposes: [CLAIM_PURPOSE], now: t, received: t, maxQueue: CLAIM_QUEUE_MS, pin: o.pin, cache: o.cache });
      if (!v.ok) return fail('The person\'s claim does not hold: ' + v.error);
      if (v.did !== a.did || v.hello.name !== a.name) return fail('The claim is by another identity or for another name than the record says.');
      return { ok: true, address: a.name + '@' + a.host, seq: a.seq };
    } catch (e) {
      return fail('That name record could not be checked.');
    }
  }

  // Asks the constellation's host (GET /c/<name>/names) for the names of some of its people and keeps those whose record checks. o: { host, origin, hostKey, name, get,
  // dids (DIDs, any number; asked NAMES_ASK at a time), pin, cache? }. -> { ok: true, names: { did: 'name@host' }, refused (records that did not check) } or
  // { ok: false, error, notFound? } (a host that has no such route answers 404: `notFound`, and nobody is named). It decides nothing about who is a member: that is the log.
  async function fetchNames(o) {
    try {
      var nameWhy = cs.nameError(o.name);
      if (nameWhy) return fetchFail(nameWhy);
      var want = [], seen = Object.create(null);
      (o.dids || []).forEach(function (d) { if (typeof d === 'string' && !seen[d]) { seen[d] = true; want.push(d); } });
      var out = {}, refused = 0, cache = o.cache || new Map();
      for (var at = 0; at < want.length; at += NAMES_ASK) {
        var chunk = want.slice(at, at + NAMES_ASK);
        var res = await o.get(o.origin + '/c/' + encodeURIComponent(o.name) + '/names?dids=' + chunk.map(encodeURIComponent).join(','));
        if (res && res.status === 404) return fetchFail('That host does not give the names of a constellation\'s people.', { notFound: true });
        var b = res && res.body;
        if (!res || !res.ok || !isObj(b) || b.ok !== true) return fetchFail((isObj(b) && typeof b.error === 'string' && b.error) || 'The host did not give those names.');
        if (b.host !== o.host || b.name !== o.name || !isObj(b.names)) return fetchFail('The host\'s answer is not a list of names for this constellation.');
        for (var i = 0; i < chunk.length; i++) {
          var rec = Object.prototype.hasOwnProperty.call(b.names, chunk[i]) ? b.names[chunk[i]] : undefined;
          if (rec === undefined) continue;
          var v = await verifyNameRecord(rec, { host: o.host, origin: o.origin, hostKey: o.hostKey, did: chunk[i], pin: o.pin, cache: cache, now: o.now });
          if (v.ok) out[chunk[i]] = v.address; else refused++;
        }
      }
      return { ok: true, names: out, refused: refused };
    } catch (err) {
      return fetchFail(err && err.message ? err.message : 'The names could not be fetched.');
    }
  }

  return {
    EVENT_PURPOSE: EVENT_PURPOSE, RECEIPT_PURPOSE: RECEIPT_PURPOSE, EVENT_QUEUE_MS: EVENT_QUEUE_MS, PAGE: PAGE, MAX_ENTRIES: MAX_ENTRIES, MAX_POST_BYTES: MAX_POST_BYTES, NAMES_ASK: NAMES_ASK, MAX_CARRIED_BYTES: MAX_CARRIED_BYTES, MAX_CARRIED_AUTHORS: MAX_CARRIED_AUTHORS,
    createReader: createReader, read: read, fetchCopy: fetchCopy, fetchNames: fetchNames, verifyNameRecord: verifyNameRecord, verifyStatement: verifyStatement, verifyHost: verifyHost, compareChains: compareChains,
    receiptHash: receiptHash, helloHash: helloHash, bundleRef: bundleRef
  };
});
