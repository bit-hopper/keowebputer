// Claiming a name on a keo-server host (name@host) as the signed-in identity: the person's side of POST /handles (keo-server lib/handles.js).
// Runs in the extension's own page. The sandboxed world reaches it only through the bridge op `host.claim` (which asks the person first) and
// `host.records`, never with a key. Not the desktop-app bridge: that is keo-host.js, which has nothing to do with this file.
//
// WHAT IS SENT. A statement { msg: { hello, sig }, bundle }:
//   hello   { v: 1, purpose: 'keo-host-claim', aud: <the host's origin>, nonce, time, did, bundle: <ref>, name }
//   sig     the identity's DEVICE key over canonicalJson(hello) (keo-identity.js signWithDevice: no passkey prompt for this)
//   bundle  { did, inception, inceptionSigs, events, cert, pqHead? }: the identity's log and a delegation certificate whose `aud` is THIS host's origin
//           (keo-identity.js hostCertificate: ONE passkey prompt, or none for the first 12.5 hours of an identity made on this device).
//   ref     base64url SHA-256 of canonicalJson(bundle), so the statement is small and the proof travels beside it.
// The certificate is for this host alone: a host that receives it cannot use it anywhere else, and the certificate the shell signed in with
// (aud = the extension's own origin) is never sent to a host. A certificate is kept in memory for the session and asked for again when it is
// about to run out or the session ends.
//
// WHAT COMES BACK AND WHAT IS CHECKED. The host answers { ok, record: { attestation, sig, claim }, address, web }. Before anything is kept this
// file checks that the attestation is for the address asked, for this identity, active, rests on exactly the claim that was sent (its hash),
// has sane dates, and is SIGNED BY THE HOST'S KEY. That key comes from /.well-known/keo/host.json (self-signed) and is PINNED the first time it
// is seen for a host: a different key for the same host later is refused, never believed (keo-server lib/hostkey.js). It is read BEFORE the claim
// is sent, so a host whose key changed is found out before this device says anything to it.
//
// WHAT IS KEPT. One record per identity, sealed under the identity's world key (AES-GCM, the identity as additional data, so it cannot be
// moved to another identity), IndexedDB `keo-hostclient`: the pinned host keys and, per address, the host's answer with the claim it rests on
// (a reader needs both to check the binding with no call to the host). The simplest thing that follows the other stores (keo-profile.js); not
// a design for many hosts. A record has NO expiry (version 1 had one and stopped verifying a week after the claim; version 2, 2026-12-03, has
// none): what the host says NOW is asked of the host, live, and a kept record is only what the host said at its `time`.
// The same record also keeps, per address, the page last PUBLISHED there (`published`: version, time, the manifest's digest, whether the host went live and when).
// It is written BEFORE anything is sent, so a send that was cut off can be carried on with the same manifest and version; it is dropped with the name (leave,
// move, forget). It holds no value of the profile, only the digest.
//
// LEAVING a name is the same statement with another purpose (keo-host-release), sent to /handles/release; the host's answer must say
// `released` and be newer than the kept record, and then the kept record is removed. A name that was left is dead for good (nobody else is
// ever given it); this identity may claim it again. There is nothing to refresh: a claim of a name this identity already holds only raises
// the sequence number.
//
// MOVING a name to another host is a claim on the new host followed by a statement to the old one (purpose keo-host-move, carrying `to`,
// sent to /handles/move) that makes the old name a signed pointer; see `move`. The old host's answer must say `moved` and name that address.
//
// A HOST THAT DECIDES BY APPROVAL answers a claim 202 { ok, pending, name, address } and holds the request: `claim` resolves { pending: true, address, host, name } and keeps
// NOTHING (no record, no pin); the person asks again once the people who run the host have said yes, and that claim gets the record. `move` stops there and leaves the old
// name as it was. `registration` reads how a host takes in names (open, approval, closed) before a person is asked; the shell uses it so a closed host is said before any prompt.
//
// RUNNING A HOST (`admin`): the people who run a host (keo-server lib/admin.js) act by one signed statement per call, made as a claim is; see the section on it below.
//
// NOT HERE: a screen, one prompt for a list of hosts (a certificate here names one host), the mailbox.
(function (root) {
  'use strict';
  var kd = root.keoDid;
  var enc = new TextEncoder(), dec = new TextDecoder();

  var CLAIM_PURPOSE = 'keo-host-claim', RELEASE_PURPOSE = 'keo-host-release', MOVE_PURPOSE = 'keo-host-move', ATT_PURPOSE = 'handle', HOST_LABEL = 'keo/host/v1';
  var FETCH_MS = 15000, MAX_TEXT = 1024 * 1024, REUSE_MS = 5 * 60 * 1000;
  var ATT_VERSION = 2, SKEW_MS = 2 * 60 * 1000;

  // ---- names and hosts: the rules of keo-server lib/names.js, which a host applies to what it receives. A name or host this file lets
  //      through and the host refuses costs a prompt for nothing. The browser test compares the two on a table of inputs.
  //      ONE DIFFERENCE, on purpose: a host started with --dev may have any name with a port, and any IPv4 address counts as "on this machine".
  //      Here plain http (no TLS) is only ever used for a LOOPBACK name (localhost, *.localhost, 127.x.x.x), so a claim, which carries the
  //      identity's log and a signature, is never sent unencrypted across a network, and a real domain on an odd port is refused instead of
  //      being reached over http.
  var RESERVED = ['www', 'c', 'api', 'mail', 'admin', 'root', 'keo', 'relay', 'turn', 'stun', 'static', 'assets', 'host', 'hosts', 'help', 'support',
    'about', 'login', 'logout', 'register', 'signin', 'signup', 'inbox', 'outbox', 'me', 'new', 'settings', 'status', 'federation',
    'wellknown', 'well-known', 'ns', 'ns1', 'ns2', 'smtp', 'imap', 'ftp', 'cdn', 'files', 'blog', 'dev', 'test', 'null', 'undefined'];
  var NAME_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/, LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  function nameError(name) {
    if (typeof name !== 'string') return 'A name is text.';
    if (!NAME_RE.test(name)) return 'A name is 3 to 32 letters (a-z), digits and hyphens, and starts and ends with a letter or a digit.';
    if (name.indexOf('--') >= 0) return 'A name has no double hyphen.';
    if (RESERVED.indexOf(name) >= 0) return 'That name is kept for the host.';
    return null;
  }
  function canonicalName(text) { return typeof text === 'string' ? text.trim().toLowerCase() : text; }
  function isLocalName(n) { return n === 'localhost' || /\.localhost$/.test(n) || /^\d{1,3}(\.\d{1,3}){3}$/.test(n); }
  function isLoopback(n) { return n === 'localhost' || /\.localhost$/.test(n) || /^127(\.\d{1,3}){3}$/.test(n); }
  // null when `host` may be claimed on: a real host (a public name on the standard port, https) or a loopback one (http).
  function hostError(host) {
    var real = hostErrorOf(host, false);
    if (real === null) return null;
    var m = typeof host === 'string' && /^([a-z0-9.-]+)(?::\d{1,5})?$/.exec(host);
    if (m && isLoopback(m[1]) && hostErrorOf(host, true) === null) return null;
    return real;
  }
  // the host's own rule; dev = the host's --dev, under which a name on this machine (and any name with a port) counts
  function hostErrorOf(host, dev) {
    if (typeof host !== 'string' || host.length === 0 || host.length > 260) return 'A host is a name such as example.org.';
    var m = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(host);
    if (!m) return 'That is not a host name (lower case letters, digits, dots and hyphens).';
    var name = m[1], port = m[2];
    if (name.length > 253) return 'That host name is too long.';
    var labels = name.split('.');
    if (labels.some(function (l) { return !LABEL_RE.test(l); })) return 'That is not a host name.';
    if (port !== undefined && !(+port >= 1 && +port <= 65535 && String(+port) === port)) return 'That port is not valid.';
    if (isLocalName(name)) {
      if (/^\d+(\.\d+){3}$/.test(name) && name.split('.').some(function (o) { return +o > 255; })) return 'That is not a host name.';
      return dev ? null : 'A host on this machine is for testing only.';
    }
    if (labels.length < 2) return 'A host needs a domain, such as example.org.';
    if (/^\d+$/.test(labels[labels.length - 1])) return 'A host is a name, not an address.';
    if (port !== undefined && !dev) return 'A host uses the standard port.';
    return null;
  }
  // The origin a certificate and a statement must name for this host (names.js originOf): https for a real host, http for one on this machine.
  function originOf(host) {
    if (hostErrorOf(host, false) === null) return 'https://' + host;
    if (hostError(host) === null) return 'http://' + host;
    throw new Error('That is not a host.');
  }

  // A refusal because the host now shows another key than the one pinned is named apart (`HostKeyChanged`), so a screen can offer to forget the
  // pin without matching words: the world is handed an error's name and message only, never its other fields.
  // The same refusal says where the way out is, because it can surface in any window that talks to a host, not only on the Host screen.
  var KEY_HINT = ' If you know that the host was reset or lost its key, the Host screen of the Constellations window can make this device forget the old key.';
  function fail(msg, extra) { var e = new Error(extra && extra.keyChanged ? msg + KEY_HINT : msg); e.name = extra && extra.keyChanged ? 'HostKeyChanged' : 'HostError'; if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; }); return e; }

  // ---- the network: one request, a time limit, a size limit, no cookies, no redirect (a host that redirects is not the host that was named)
  async function request(url, init) {
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, FETCH_MS), res, text;
    try {
      res = await fetch(url, Object.assign({ credentials: 'omit', cache: 'no-store', redirect: 'error', signal: ctl.signal }, init));
      text = await res.text();
    } catch (e) {
      throw fail(ctl.signal.aborted ? 'The host did not answer in time.' : 'Could not reach the host (' + (e && e.message ? e.message : 'no answer') + ').', { network: true });
    } finally { clearTimeout(timer); }
    if (text.length > MAX_TEXT) throw fail('The host\'s answer is too large.');
    var body = null;
    try { body = JSON.parse(text); } catch (e) { /* not JSON: judged by the caller */ }
    return { status: res.status, ok: res.ok, body: body };
  }

  // ---- the host's key, as the host publishes it and as this device pins it
  async function hostMessage(purpose, obj) {
    var a = enc.encode(HOST_LABEL), b = enc.encode(purpose), c = enc.encode(kd.canonicalJson(obj));
    var out = new Uint8Array(a.length + 1 + b.length + 1 + c.length);
    out.set(a, 0); out[a.length] = 0; out.set(b, a.length + 1); out[a.length + 1 + b.length] = 0; out.set(c, a.length + b.length + 2);
    return out;
  }
  async function verifyHost(keyZ32, purpose, obj, sig) {
    try {
      var raw = kd.z32decode(keyZ32);
      if (raw.length !== 32 || kd.z32encode(raw) !== keyZ32) return false;
      var key = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
      return await crypto.subtle.verify({ name: 'Ed25519' }, key, kd.unb64u(sig), await hostMessage(purpose, obj));
    } catch (e) { return false; }
  }
  // The key the host publishes for itself, or a sentence why not. Self-signed: it proves the key's holder wrote it, nothing more.
  async function fetchHostKey(host, origin) {
    var r = await request(origin + '/.well-known/keo/host.json');
    var rec = r.body;
    if (!r.ok || !rec || typeof rec !== 'object' || rec.v !== 1 || typeof rec.sig !== 'string' || typeof rec.key !== 'string') throw fail('That is not a keo host (it gave no host record).');
    if (rec.host !== host) throw fail('That host record is for another host.');
    var body = { v: rec.v, host: rec.host, key: rec.key, created: rec.created, handleDomain: rec.handleDomain };
    if (!(await verifyHost(rec.key, 'host-record', body, rec.sig))) throw fail('That host record is not signed by its own key.');
    return rec.key;
  }

  // ---- the sealed record of one identity
  var DB_NAME = 'keo-hostclient', STORE = 'records', dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    var p = new Promise(function (resolve, reject) {
      var q = indexedDB.open(DB_NAME, 1);
      q.onupgradeneeded = function () { q.result.createObjectStore(STORE); };
      q.onsuccess = function () {
        var db = q.result;
        db.onversionchange = function () { db.close(); if (dbPromise === p) dbPromise = null; };
        db.onclose = function () { if (dbPromise === p) dbPromise = null; };
        resolve(db);
      };
      q.onerror = function () { reject(q.error); };
    });
    dbPromise = p;
    p.catch(function () { if (dbPromise === p) dbPromise = null; });
    return p;
  }
  function run(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode), out;
        try { out = fn(t.objectStore(STORE)); } catch (e) { try { t.abort(); } catch (e2) { /* already over */ } return reject(e); }
        t.oncomplete = function () { resolve(typeof out === 'function' ? out() : out); };
        t.onabort = t.onerror = function () { reject(t.error || new Error('The host record could not be written.')); };
      });
    });
  }
  var aadOf = function (did) { return enc.encode('keo-hostclient\n' + did); };
  async function readRecord(s) {
    var rec = await run('readonly', function (st) { var r = st.get(s.did); return function () { return r.result; }; });
    if (!rec) return { v: 1, hosts: {}, names: {} };
    var obj;
    try { obj = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv, additionalData: aadOf(s.did) }, s.key, rec.ct))); }
    catch (e) { throw fail('The kept host records could not be decrypted (wrong identity, or the record was changed).'); }
    if (!obj || obj.v !== 1 || !obj.hosts || !obj.names) throw fail('The kept host records could not be read.');
    return obj;
  }
  async function writeRecord(s, obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: aadOf(s.did) }, s.key, enc.encode(JSON.stringify(obj))));
    await run('readwrite', function (st) { st.put({ iv: iv, ct: ct }, s.did); });
  }
  // Changes to the record run one after another, so two cannot start from the same record and lose one.
  var chain = Promise.resolve();
  function serial(fn) { var p = chain.then(fn); chain = p.catch(function () {}); return p; }

  // What the world may be told about a kept record: no keys, no log.
  function publicView(address, e) {
    var a = e.attestation;
    return { address: address, host: a.host, name: a.name, did: a.did, status: a.status, seq: a.seq, time: a.time, keptAt: e.keptAt };
  }

  // ---- the certificate for a host, kept in memory for the session
  var certs = {}, certWaiting = {};
  async function certificateFor(did, origin, via) {
    var key = did + '|' + origin, have = certs[key];
    if (have && Date.parse(have.exp) - Date.now() > REUSE_MS) return have;
    if (certWaiting[key]) return certWaiting[key];
    var p = root.keoIdentity.hostCertificate({ did: did, origin: origin, via: via }).then(function (c) { certs[key] = c; return c; });
    certWaiting[key] = p;
    var done = function () { if (certWaiting[key] === p) delete certWaiting[key]; };
    p.then(done, done);
    return p;
  }

  function signedIn() {
    var s = root.keoIdentity.sessionWorldKey();
    if (!s) return Promise.reject(fail('Sign in first.'));
    return root.keoIdentity.current().then(function (cur) {
      if (!cur || cur.did !== s.did) throw fail('The session changed.');
      return { did: s.did, key: s.key, label: cur.label };
    });
  }

  // Is what the host answered a good record of THIS statement (a claim, or a leave when o.status is 'released'), signed by the key that is
  // pinned? Throws a sentence when not.
  async function judge(rec, o) {
    var a = rec && rec.attestation, want = o.status || 'active';
    if (!a || typeof a !== 'object' || a.v !== ATT_VERSION || a.type !== 'handle' || typeof rec.sig !== 'string') throw fail('The host\'s answer is not a handle record.');
    if (a.host !== o.host || a.name !== o.name) throw fail('The host\'s record is for another address.');
    if (a.did !== o.did) throw fail('The host\'s record is for another identity.');
    if (a.status !== want) throw fail(want === 'active' ? 'The host\'s record is not an active one.' : want === 'moved' ? 'The host\'s record does not say the name moved.' : 'The host\'s record does not say the name was left.');
    // a place the name moved to is on a moved record only, and it is the place that was asked for
    if (want === 'moved' ? a.to !== o.to : a.to !== undefined) throw fail(want === 'moved' ? 'The host\'s record says the name moved somewhere else than ' + o.to + '.' : 'The host\'s record carries a place the name moved to.');
    if (!Number.isInteger(a.seq) || a.seq < 1) throw fail('The host\'s record has a bad sequence number.');
    if (o.minSeq !== undefined && !(a.seq > o.minSeq)) throw fail('The host\'s record is not newer than the one kept.');
    if (!(await verifyHost(o.hostKey, ATT_PURPOSE, a, rec.sig))) throw fail('The host\'s record is not signed by the key pinned for that host.');
    var t = Date.parse(a.time), now = Date.now();
    if (!(t > 0)) throw fail('The host\'s record has bad dates.');
    if (t > now + SKEW_MS) throw fail('The host\'s record is dated in the future (check the clock).');
    if (a.claim !== kd.b64u(await kd.eventHash(o.hello))) throw fail('The host\'s record rests on a claim other than the one sent.');
    return a;
  }

  // The host's key as it publishes it now, refused when this device pinned a different one for that host. Resolves { key, rec, pinned } (`rec` is
  // the kept record read on the way; `pinned` is the pin or undefined for a host seen for the first time).
  async function checkedHostKey(s, host, origin) {
    var key = await fetchHostKey(host, origin), rec = await readRecord(s), pinned = rec.hosts[host];
    if (pinned && pinned.key !== key) throw fail('This host\'s key is not the one pinned for it: it changed since this device first saw it. Nothing was sent.', { keyChanged: true });
    return { key: key, rec: rec, pinned: pinned };
  }
  // The statement a host is sent for `purpose` (a claim or a release of `name`): { hello, sig, bundle }, the hello signed by the device key, the
  // bundle carrying the identity's log and the certificate that names THIS host.
  // `extra` is more signed fields for the hello (a move says where to: { to }); it cannot replace one of the fixed fields.
  async function statementFor(s, host, origin, purpose, name, via, extra) {
    return statementWith(s, origin, purpose, { name: name }, via, extra);
  }
  // The same statement with the purpose's own fields given whole (`fields`): a claim has a `name`, an event of a constellation has a `type`, a `cx` and a
  // `body`. The fixed fields (v, purpose, aud, nonce, time, did, bundle) are this file's, and neither `fields` nor `extra` may replace one.
  // `carry` is more fields for the BUNDLE (the proof that travels beside the statement and is covered by its hash): the one use is `names`, see carriedName.
  async function statementWith(s, origin, purpose, fields, via, extra, carry) {
    var cert = await certificateFor(s.did, origin, via);
    var proof = await root.keoIdentity.deviceProof();
    if (proof.did !== s.did) throw fail('The session changed.');
    var bundle = { did: s.did, inception: proof.inception, inceptionSigs: proof.sigs, events: proof.events || [], cert: cert };
    if (proof.pqHead !== undefined) bundle.pqHead = proof.pqHead;
    if (carry) Object.keys(carry).forEach(function (k) { if (bundle[k] !== undefined) throw new Error('A signed field cannot be replaced.'); bundle[k] = carry[k]; });
    var hello = { v: 1, purpose: purpose, aud: origin, nonce: kd.b64u(crypto.getRandomValues(new Uint8Array(16))), time: new Date().toISOString(), did: s.did,
      bundle: kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(bundle)))) };
    [fields, extra].forEach(function (more) {
      if (more) Object.keys(more).forEach(function (k) { if (hello[k] !== undefined) throw new Error('A signed field cannot be replaced.'); hello[k] = more[k]; });
    });
    var signed = enc.encode(kd.canonicalJson(hello));
    var sig = await root.keoIdentity.signWithDevice(signed, s.did);
    // an identity with post-quantum keys adds the device's post-quantum signature over the same bytes (null for any other)
    var pq = await root.keoIdentity.devicePq(signed, s.did, 'statement');
    var st = { hello: hello, sig: sig, bundle: bundle };
    if (pq) st.pq = pq;
    return st;
  }
  // Sends a statement; resolves the host's answer when it is { ok: true, record }, else rejects with the host's own words and `e.status`.
  // `copies` go beside the statement (a key change's copies: keo-server takes them from the request, never from the statement).
  async function post(url, st, copies) {
    var body = { msg: { hello: st.hello, sig: st.sig }, bundle: st.bundle };
    if (st.pq) body.msg.pq = st.pq;
    if (copies !== undefined) body.copies = copies;
    var r = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok || !r.body || r.body.ok !== true) throw fail((r.body && typeof r.body.error === 'string' && r.body.error) || ('The host answered ' + r.status + '.'), { status: r.status });
    return r;
  }

  // ---- AN EVENT OF A CONSTELLATION (keo-server lib/clog.js; keo-cxwrite.js decides WHICH event and whether it may be sent: this file only signs, sends and checks)
  // args: { host, name (the constellation's), type: 'genesis' | 'member-join' | 'member-add' | 'member-remove' (keo-cxwrite.js dropLeft: the people who left the parent of a cluster) | 'owner-add' (makeOwner and takeOver) | 'epoch' | 'post' (keo-cxwrite.js post: the body is { kind: 'sealed', sealed }), cx (null for a genesis, else the
  //   constellation's id), body, copies? (a key change's), via? (as for claim: for code in this page only) }.
  // The statement is the one a claim is: signed by this device's key (no prompt), with a certificate that names THIS host (one passkey prompt, none while the
  // session already holds one for it). The host's answer is a receipt for the event, signed by the key pinned for the host; it is checked here (the host's
  // signature, that it is for THIS event and this host, its number, and the constellation's id) before anything is believed. A host that answered with a receipt that
  // does not check out may still have taken the event: the sentence says so. The host is pinned after the first receipt that verifies, as after a claim.
  // Resolves { id (the event's id), seq, cx }. Rejects with the host's own words (`e.status` its HTTP status) or a sentence.
  var EVENT_PURPOSE = 'keo-cx-event', RECEIPT_PURPOSE = 'cx-receipt', EVENT_TYPES = ['genesis', 'member-join', 'member-add', 'member-remove', 'owner-add', 'epoch', 'post', 'room-set', 'room-archive'];

  // The name this person lets the constellation's readers see when they hold no name on the constellation's own host (a name there the host itself gives,
  // keo-cxlog.js fetchNames, so nothing is carried then): ONE record, the newest active one this device keeps (the host's time on it; a re-claim makes a newer
  // one), as { names: [record] } for the statement's bundle, or null. The record is the host's own signed one with the person's claim, so a reader can check it
  // without asking anybody (keo-cxlog.js verifyNameRecord). Never carried: a record over the reader's byte cap (it would be ignored), and nothing on a key change
  // (its request is full of copies). LATER, by the owner's wish: the person PICKS which name is carried; today the newest is used and nothing lets them choose.
  // What this tells the people of the constellation: the name and host the person holds elsewhere (they are shown it). It must stay ONE record.
  async function carriedName(s, host) {
    var cap = root.keoCxLog && root.keoCxLog.MAX_CARRIED_BYTES;
    if (!(cap > 0)) return null;
    var rec = await serial(function () { return readRecord(s); }), best = null, bestAt = -1;
    var keys = Object.keys(rec.names);
    for (var i = 0; i < keys.length; i++) {
      var e = rec.names[keys[i]], a = e && e.attestation;
      if (!a || typeof a !== 'object' || a.status !== 'active') continue;
      if (a.host === host) return null;
      var t = Date.parse(a.time);
      if (!(t > bestAt)) continue;
      var rc = { attestation: e.attestation, sig: e.sig, claim: e.claim };
      if (JSON.stringify(rc).length > cap) continue;
      best = rc; bestAt = t;
    }
    return best ? { names: [best] } : null;
  }
  async function sendEvent(args) {
    var s = await signedIn();
    args = args || {};
    var name = canonicalName(args.name), host = typeof args.host === 'string' ? args.host.trim().toLowerCase() : args.host;
    var e = nameError(name) || hostError(host);
    if (e) throw fail(e);
    if (EVENT_TYPES.indexOf(args.type) < 0) throw fail('That is not a kind of event this device sends.');
    if (args.type === 'genesis' ? args.cx !== null : typeof args.cx !== 'string') throw fail('That event is not for a constellation that exists.');
    if (args.via !== undefined && args.via !== 'inception') throw fail('That kind of certificate is not known.');
    var origin = originOf(host);
    var checked = await checkedHostKey(s, host, origin);      // nothing is sent to a host whose key is not the one pinned
    var carry = args.type === 'epoch' ? null : await carriedName(s, host);
    var st = await statementWith(s, origin, EVENT_PURPOSE, { type: args.type, cx: args.cx, body: args.body }, args.via, undefined, carry);
    var id = kd.b64u(await kd.eventHash(st.hello));
    var r = await post(origin + '/c/' + encodeURIComponent(name) + '/events', st, args.copies);
    var again = ' The host may have taken the event all the same.';
    var rc = r.body.receipt;
    if (!rc || typeof rc !== 'object' || typeof r.body.rsig !== 'string') throw fail('The host\'s answer is not a receipt.' + again);
    if (!root.keoCxLog || !(await root.keoCxLog.verifyHost(checked.key, RECEIPT_PURPOSE, rc, r.body.rsig))) throw fail('The host\'s receipt is not signed by the key pinned for that host.' + again);
    if (rc.v !== 1 || rc.type !== 'receipt' || rc.host !== host || rc.event !== id) throw fail('The host\'s receipt is for another event.' + again);
    if (!Number.isInteger(rc.seq) || rc.seq < 1 || (args.type === 'genesis' ? rc.seq !== 1 : rc.seq < 2)) throw fail('The host\'s receipt has a number that does not fit that event.' + again);
    if (rc.cx !== (args.type === 'genesis' ? id : args.cx) || r.body.cx !== rc.cx) throw fail('The host\'s receipt is for another constellation.' + again);
    if (!(Date.parse(rc.receivedAt) > 0) || Date.parse(rc.receivedAt) > Date.now() + SKEW_MS) throw fail('The host\'s receipt has a bad time (check the clock).' + again);
    if (!checked.pinned) {
      await serial(async function () {
        var cur = await signedIn();
        if (cur.did !== s.did) throw fail('The session changed.');
        var rec = await readRecord(s);
        if (rec.hosts[host] && rec.hosts[host].key !== checked.key) throw fail('This host\'s key is not the one pinned for it: it changed since this device first saw it.', { keyChanged: true });
        if (!rec.hosts[host]) { rec.hosts[host] = { key: checked.key, since: new Date().toISOString() }; await writeRecord(s, rec); }
      });
    }
    return { id: id, seq: rc.seq, cx: rc.cx };
  }

  // args: { name, host, via? }. `via` is for code in this page only (see hostCertificate); the bridge op never passes one.
  // Resolves what publicView gives. Rejects with a sentence; `e.status` is the host's HTTP status when it answered.
  async function claim(args) {
    var s = await signedIn();
    var name = canonicalName(args && args.name), host = typeof (args && args.host) === 'string' ? args.host.trim().toLowerCase() : args && args.host;
    var e = nameError(name) || hostError(host);
    if (e) throw fail(e);
    var origin = originOf(host);
    if (args.via !== undefined && args.via !== 'inception') throw fail('That kind of certificate is not known.');

    // 1. the host's key, and the pin. Nothing is sent to a host whose key is not the one pinned.
    var hostKey = (await checkedHostKey(s, host, origin)).key;

    // 2. the statement
    var st = await statementFor(s, host, origin, CLAIM_PURPOSE, name, args.via);
    var hello = st.hello, sig = st.sig, bundle = st.bundle;

    // 3. the claim
    var r = await post(origin + '/handles', st);

    // 3b. A host that takes new names by approval answers 202 { ok, pending, name, address } and holds the request: there is no record yet, so nothing is judged or
    //     kept, and the host's key is not pinned (nothing signed by it was seen). The person asks again once the admins have said yes (the host then answers with
    //     the record). Only exactly that answer is a pending one; a 202 of any other shape is not believed.
    if (r.status === 202) {
      var pb = r.body;
      if (pb.pending !== true || pb.name !== name || pb.address !== name + '@' + host || pb.record !== undefined) throw fail('The host\'s answer is not a reply to a claim as a keo host gives it. The host may hold the request all the same.');
      return { pending: true, address: name + '@' + host, host: host, name: name };
    }

    // 4. judge the answer, then keep it. A host that answered with something that does not check out has still taken the name on its side.
    var att = await judge(r.body.record, { host: host, name: name, did: s.did, hello: hello, hostKey: hostKey });
    // The claim kept is the one THIS device sent, not whatever the host handed back with its record: the record's claim hash was checked against it.
    var kept = { attestation: att, sig: r.body.record.sig, claim: { msg: { hello: hello, sig: sig }, bundle: bundle }, keptAt: new Date().toISOString() };
    if (st.pq) kept.claim.msg.pq = st.pq;
    return serial(async function () {
      var cur = await signedIn();
      if (cur.did !== s.did) throw fail('The session changed.');
      var rec = await readRecord(s);
      if (!rec.hosts[host]) rec.hosts[host] = { key: hostKey, since: kept.keptAt };
      rec.names[name + '@' + host] = kept;
      await writeRecord(s, rec);
      return publicView(name + '@' + host, kept);
    });
  }

  // LEAVING a name (the person's word for it; the function, the wire purpose and the status keep the older word "release"/"released", to be
  // renamed together with the `moved` ending): args { address } (name@host as `records` lists it, a name this device holds a record of). The
  // host marks the name released, which is a tombstone: the name is dead for good, the host never grants it to a different identity, and
  // this identity may claim it again (a claim after a leave raises the sequence number and makes it active). What this device kept for it
  // is removed once the host's answer has checked out. Costs what a claim costs (one passkey prompt for a certificate for that host, none
  // when this session already holds one).
  // Resolves { address, status: 'released', seq }. A host that answered with something that does not check out has still marked the name
  // on its side: the sentence says so and the kept record stays on this device.
  async function release(args) {
    var s = await signedIn();
    var address = typeof (args && args.address) === 'string' ? args.address.trim().toLowerCase() : '';
    var at = address.indexOf('@'), name = address.slice(0, at), host = address.slice(at + 1);
    if (at < 1 || nameError(name) || hostError(host)) throw fail('That is not a webID (name@host).');
    var held = (await serial(function () { return readRecord(s); })).names[address];
    if (!held) throw fail('This device holds no record of ' + address + '.');
    var origin = originOf(host);
    var hostKey = (await checkedHostKey(s, host, origin)).key;
    var st = await statementFor(s, host, origin, RELEASE_PURPOSE, name);
    var r = await post(origin + '/handles/release', st);
    var att;
    try { att = await judge(r.body.record, { host: host, name: name, did: s.did, hello: st.hello, hostKey: hostKey, status: 'released', minSeq: held.attestation.seq }); }
    catch (e) { throw fail(e.message + ' The host may have marked the name as left all the same; what this device kept for it is left as it was.'); }
    return serial(async function () {
      var cur = await signedIn();
      if (cur.did !== s.did) throw fail('The session changed.');
      var rec = await readRecord(s);
      delete rec.names[address];
      if (rec.published) delete rec.published[address];          // the host drops what was published at a name that is left
      await writeRecord(s, rec);
      return { address: address, status: 'released', seq: att.seq };
    });
  }

  // FORGETTING A HOST: args { host }. Removes what this identity keeps FOR that host and nothing else: the key pinned for it and the records of
  // names held there (each is signed by the pinned key, so none of them can be checked against a different key). No network, no passkey.
  // WHY IT EXISTS: a pin is what stops a host from being swapped for another one, so it is never replaced by a claim or a read. A host that was
  // reset (a new data folder, so a new key) or lost its key is a new host to everybody who pinned the old one (keo-server lib/hostkey.js), and
  // without this the only way out was a new identity. The shell asks the person first and says what it means (shell.js `host.forget`).
  // MUST NOT BE USED to make a refusal go away unseen: after it the next key this host shows is believed, first seen wins again, so the caller is
  // a person's answer to a question, never a retry. It does not leave a name on the host (the host still holds it for this identity), forget a
  // constellation's key, or touch another host. Resolves { host, key: whether a pin was held, names: how many name records went }.
  async function forget(args) {
    var s = await signedIn();
    var host = hostOf(args);
    return serial(async function () {
      var cur = await signedIn();
      if (cur.did !== s.did) throw fail('The session changed.');
      var rec = await readRecord(s), now = heldIn(rec, host);
      if (!now.key && !now.names.length) throw fail('This device holds nothing for ' + host + ': no pinned key and no webID there.');
      delete rec.hosts[host];
      now.names.forEach(function (k) { delete rec.names[k]; if (rec.published) delete rec.published[k]; });
      await writeRecord(s, rec);
      return { host: host, key: now.key, names: now.names.length };
    });
  }
  // What `forget` would remove, without removing it (no network): { host, key, names } as `forget` answers. The shell asks this first, so a person is
  // never asked to confirm forgetting something that is not there.
  async function holdsFor(args) {
    var s = await signedIn();
    var host = hostOf(args);
    var now = heldIn(await serial(function () { return readRecord(s); }), host);
    return { host: host, key: now.key, names: now.names.length };
  }
  function hostOf(args) {
    var host = typeof (args && args.host) === 'string' ? args.host.trim().toLowerCase() : '', bad = hostError(host);
    if (bad) throw fail(bad);
    return host;
  }
  function heldIn(rec, host) {
    return {
      key: Object.prototype.hasOwnProperty.call(rec.hosts, host),
      names: Object.keys(rec.names).filter(function (k) { return k.slice(k.indexOf('@') + 1) === host; })
    };
  }

  // MOVING a name to another host: args { address (name@host as `records` lists it), host (the new host), name? (the name there; the same name when
  // left out) }. The order is what keeps the person safe: (1) both hosts' keys are read first (nothing is sent to a host whose key is not the pinned
  // one, and a host that does not answer is found before anything changes); (2) the name is CLAIMED on the new host (if it refuses, nothing has
  // changed on the old one); (3) the old host is told, in a statement that carries the new address, and marks the name moved (a signed pointer;
  // it never asks the new host, a reader does); (4) the record kept for the old name is removed. If (3) fails the person holds the new name AND
  // the old one is still theirs: the sentence says so, and asking again costs no passkey prompt (the certificates are kept for the session).
  // Costs at most two passkey prompts, one certificate for each host. Resolves { address, to, status: 'moved', seq, moved: <the new record> }.
  async function move(args) {
    var s = await signedIn();
    var address = typeof (args && args.address) === 'string' ? args.address.trim().toLowerCase() : '';
    var at = address.indexOf('@'), oldName = address.slice(0, at), oldHost = address.slice(at + 1);
    if (at < 1 || nameError(oldName) || hostError(oldHost)) throw fail('That is not a webID (name@host).');
    var newHost = typeof (args && args.host) === 'string' ? args.host.trim().toLowerCase() : args && args.host;
    var newName = args && args.name !== undefined && args.name !== '' ? canonicalName(args.name) : oldName;
    var e = nameError(newName) || hostError(newHost);
    if (e) throw fail(e);
    if (newHost === oldHost) throw fail('That is the same host. A name moves to another host.');
    var to = newName + '@' + newHost;
    var held = (await serial(function () { return readRecord(s); })).names[address];
    if (!held) throw fail('This device holds no record of ' + address + '.');
    var oldOrigin = originOf(oldHost), newOrigin = originOf(newHost);
    var oldKey = (await checkedHostKey(s, oldHost, oldOrigin)).key;
    await checkedHostKey(s, newHost, newOrigin);

    var moved = await claim({ name: newName, host: newHost });          // a refusal here leaves everything as it was
    // A new host that waits for its admins has not given the name: the old host must NOT be told the name moved (it would point at a name nobody holds).
    if (moved.pending) throw fail(pendingText(to, newHost) + ' ' + address + ' is as it was.', { name: 'HostPending', pending: true });

    var told = 'You now hold ' + to + ', and ' + address + ' is still yours too. ';
    var st, r, att;
    try {
      st = await statementFor(s, oldHost, oldOrigin, MOVE_PURPOSE, oldName, undefined, { to: to });
      r = await post(oldOrigin + '/handles/move', st);
    } catch (e2) { throw fail(told + 'The old host did not take the move: ' + e2.message, { half: true, status: e2.status }); }
    try { att = await judge(r.body.record, { host: oldHost, name: oldName, did: s.did, hello: st.hello, hostKey: oldKey, status: 'moved', to: to, minSeq: held.attestation.seq }); }
    catch (e3) { throw fail(told + e3.message + ' The old host may have marked the name as moved all the same; what this device kept for it is left as it was.', { half: true }); }
    return serial(async function () {
      var cur = await signedIn();
      if (cur.did !== s.did) throw fail('The session changed.');
      var rec = await readRecord(s);
      delete rec.names[address];
      if (rec.published) delete rec.published[address];          // ... and at one that moved
      await writeRecord(s, rec);
      return { address: address, to: to, status: 'moved', seq: att.seq, moved: moved };
    });
  }

  // The words for a claim that is waiting for the people who run the host, and for a host that is not taking new names. One place, so the shell's question and
  // the answer a person reads say the same thing.
  function pendingText(address, host) {
    return 'Your request for ' + address + ' is waiting. The hosts who run ' + host + ' need to say yes first. We cannot tell you when they have, so please come back later and ask for it again.';
  }
  function closedText(host) { return host + ' is not taking new names at the moment. Please try again another time.'; }

  // The names this identity holds, as the host last said (public data only). No network.
  function records() {
    return signedIn().then(function (s) { return serial(function () { return readRecord(s); }); }).then(function (rec) {
      return Object.keys(rec.names).sort().map(function (k) { return publicView(k, rec.names[k]); });
    });
  }

  // ---- READING A CONSTELLATION (keo-cxlog.js does the checking; this is only the part that needs the network, the pin and the person's session)
  // args: { host, name }. Reads the constellation's whole log from its HOME host (not a mirror), checking every receipt against the key PINNED for that host
  // and every author's statement as keo-cxlog.js says, and resolves { reader, copy(epoch), names(dids) }:
  //   reader   keo-cxlog.js's reader (who is in, the plan, each key change's reason and people, authors' logs: see that file). Plain data; nothing is kept
  //            on disk and nothing is sent to the host but plain GETs (the log is public: no certificate, no statement, no passkey prompt).
  //   copy(n)  fetches THIS identity's copy of key change n with the path that leads it to the root the log holds, and resolves { download } (keo-epoch.js
  //            openEpoch opens it, with reader.epoch(n).body and .sealedTo) or rejects with a sentence (`e.notSealed` when the key change was not made for this
  //            identity: it follows from the one before; `e.notFound` when the host holds no copy).
  //   names(dids)  the name@host the constellation's host has given to those of its people who hold one, each record checked (see below).
  // The host's key is the pinned one; a host seen for the first time is pinned only AFTER at least one of its receipts verified under the key it published, and a
  // different key later is refused with nothing asked of the host. Authors' identity logs go through the log book as `pinFriend` does (kept only for people
  // the person added; a stranger's log is judged as shown, and the book gives no first-seen times, so a removal is dated by its own event). Not for the
  // world: there is no bridge op for it. It reads a constellation as a whole every time (no kept checkpoint), so the cost grows with the log.
  async function readConstellation(args) {
    var s = await signedIn();
    var name = canonicalName(args && args.name), host = typeof (args && args.host) === 'string' ? args.host.trim().toLowerCase() : args && args.host;
    var e = hostError(host);
    if (e) throw fail(e);
    var origin = originOf(host);
    var checked = await checkedHostKey(s, host, origin);
    var res = await root.keoCxLog.read({ host: host, origin: origin, hostKey: checked.key, name: name, get: request, pin: root.keoWiki.pinFriend });
    if (!res.ok) throw fail(res.error, { at: res.at, notFound: !!res.notFound });
    var reader = res.reader;
    if (!checked.pinned && reader.seq >= 1) {
      await serial(async function () {
        var cur = await signedIn();
        if (cur.did !== s.did) throw fail('The session changed.');
        var rec = await readRecord(s);
        // another reading may have pinned the host while this one ran: the first key stays, and a different one is refused
        if (rec.hosts[host] && rec.hosts[host].key !== checked.key) throw fail('This host\'s key is not the one pinned for it: it changed since this device first saw it.', { keyChanged: true });
        if (!rec.hosts[host]) { rec.hosts[host] = { key: checked.key, since: new Date().toISOString() }; await writeRecord(s, rec); }
      });
    }
    return {
      reader: reader,
      copy: async function (epoch) {
        var c = await signedIn();
        if (c.did !== s.did) throw fail('The session changed.');
        var r = await root.keoCxLog.fetchCopy({ origin: origin, name: name, get: request, reader: reader, epoch: epoch, did: s.did });
        if (!r.ok) throw fail(r.error, { notSealed: !!r.notSealed, notFound: !!r.notFound });
        return { download: r.download };
      },
      // names(dids): the name@host each of those people goes by. FIRST what THIS constellation's host says (keo-cxlog.js fetchNames: its records, checked under the pinned
      // key, plain GETs); THEN, for the people it did not name, the record each one CARRIED in their own statements (reader.carried; a person whose name is on another host
      // puts it there, so nobody is asked about them), which is checked under THAT host's key (carriedNames). The constellation's host wins when both name somebody.
      // Resolves { names: { did: 'name@host' }, refused } or rejects with a sentence (`e.notFound` for a host that has no such route) when nobody at all could be named
      // and the constellation's host could not be asked: a failure of the host does not hide a carried name that checked out.
      names: async function (dids) {
        var c = await signedIn();
        if (c.did !== s.did) throw fail('The session changed.');
        var r = await root.keoCxLog.fetchNames({ host: host, origin: origin, hostKey: checked.key, name: name, get: request, dids: dids, pin: root.keoWiki.pinFriend });
        var names = r.ok ? r.names : {}, refused = r.ok ? r.refused : 0;
        var rest = (dids || []).filter(function (d) { return typeof d === 'string' && !Object.prototype.hasOwnProperty.call(names, d); });
        if (rest.length) {
          var more = await carriedNames(s, reader, host, checked.key, rest);
          Object.keys(more.names).forEach(function (d) { names[d] = more.names[d]; });
          refused += more.refused;
        }
        if (!r.ok && !Object.keys(names).length) throw fail(r.error, { notFound: !!r.notFound });
        return { names: names, refused: refused };
      }
    };
  }

  // The carried names (what a member put in the bundle of their own statements, kept by the reader: keo-cxlog.js) of these people, each checked as keo-cxlog.js
  // verifyNameRecord checks any record, under the key of the host that SIGNED it: this constellation's host (`homeKey`, already pinned), a host this device has pinned,
  // or one seen for the first time, whose published key is trusted for that record only after the record verifies under it and is then pinned (as after a claim).
  // A host whose key differs from the pinned one is skipped, its people left without a name. A member's record names the host to ask, so what a member can make this
  // device do is bounded: at most CARRIED_HOSTS other hosts a read, a plain GET of that host's public key file (it learns nothing about this constellation or the person
  // reading beyond the request itself), and a loopback host only when the constellation's own host is one. Each failure leaves that host's people unnamed and the rest alone.
  // -> { names: { did: 'name@host' }, refused (records that did not check or could not be tried) }. Never throws.
  var CARRIED_HOSTS = 8;
  async function carriedNames(s, reader, home, homeKey, dids) {
    var names = {}, refused = 0, byHost = new Map(), cache = new Map();
    var homeLoopback = hostErrorOf(home, false) !== null;
    dids.forEach(function (d) {
      var rec = reader.carried(d), a = rec && rec.attestation, h = a && typeof a.host === 'string' ? a.host : null;
      if (!h || hostError(h) || (h !== home && hostErrorOf(h, false) !== null && !homeLoopback)) { if (rec) refused++; return; }
      if (!byHost.has(h)) byHost.set(h, []);
      byHost.get(h).push([d, rec]);
    });
    var tried = 0;
    for (var entry of byHost) {
      var h = entry[0], list = entry[1];
      if (h !== home && tried >= CARRIED_HOSTS) { refused += list.length; continue; }
      if (h !== home) tried++;
      try {
        var origin = originOf(h), key = h === home ? homeKey : (await checkedHostKey(s, h, origin)).key, ok = 0;
        for (var i = 0; i < list.length; i++) {
          var v = await root.keoCxLog.verifyNameRecord(list[i][1], { host: h, origin: origin, hostKey: key, did: list[i][0], pin: root.keoWiki.pinFriend, cache: cache });
          if (v.ok) { names[list[i][0]] = v.address; ok++; } else refused++;
        }
        if (ok && h !== home) { try { await pinHost(s, h, key); } catch (e) { /* the names stand; the pin is made at the next read */ } }
      } catch (e) {
        refused += list.length;      // only the host's key or origin can throw, and that is before any record of it was tried
      }
    }
    return { names: names, refused: refused };
  }
  // Keeps a host's key as pinned for this device when none is yet (a different key already pinned is never replaced here).
  async function pinHost(s, host, key) {
    await serial(async function () {
      var cur = await signedIn();
      if (cur.did !== s.did) throw fail('The session changed.');
      var rec = await readRecord(s);
      if (rec.hosts[host]) return;
      rec.hosts[host] = { key: key, since: new Date().toISOString() };
      await writeRecord(s, rec);
    });
  }

  // What a host says about one constellation by name, for a person deciding whether to join it: how many people are in, who may join, whether it is
  // private. A plain GET of the host's summary (GET /c/<name>), the same public page the log is read from: no certificate, no statement, no passkey,
  // nothing kept, and the host's key is NOT checked or pinned. The answer is the host's own word and unsigned, so it is for a person to read before a
  // click, never for a decision the shell takes (joining reads and checks the log itself). Signed in only, like every read of a host.
  // args: { host, name } -> { address, host, name, members, join: 'open' | 'invite', sealed, history }, or rejects with a sentence (`notFound` when the host
  // has no constellation of that name).
  async function lookup(args) {
    await signedIn();
    var name = canonicalName(args && args.name), host = typeof (args && args.host) === 'string' ? args.host.trim().toLowerCase() : args && args.host;
    var e = hostError(host) || nameError(name);
    if (e) throw fail(e);
    var r = await request(originOf(host) + '/c/' + encodeURIComponent(name));
    if (r.status === 404) throw fail('There is no such constellation on that host.', { notFound: true });
    var b = r.body, p = b && b.policy;
    if (!r.ok || !b || typeof b !== 'object' || b.ok !== true || b.name !== name || !p || typeof p !== 'object' || (p.join !== 'open' && p.join !== 'invite') ||
        typeof b.members !== 'number' || !(b.members >= 0) || b.members !== Math.floor(b.members) || b.members > 1e9) throw fail('That host did not describe the constellation as a keo host does.');
    return { address: host + '/c/' + name, host: host, name: name, members: b.members, join: p.join, sealed: p.sealed === true, history: p.sealed === true && p.history === true };
  }

  // Searching a host's listing (keo-server GET /listing): the constellations whose owners chose to be found there, by a part of the name. The same kind of read as
  // `lookup`: one plain GET of a public page, no certificate, no statement, no passkey, nothing kept, the host's key not checked or pinned, signed in only. The answer
  // is the host's own word, so it is read strictly (below) and is for a person to look at before a click; a constellation found this way is joined or added
  // through the same steps as one typed in, which read the host's log themselves.
  // args: { host, q (text; at most 64 characters, may be empty = everything listed), after? (the `next` of the page before) }
  //   -> { host, q, entries: [{ address, name, members, join, sealed, history }], next (a name to pass as `after`, or null) }, or rejects with a sentence.
  var SEARCH_MAX = 64, PAGE_MAX = 50, AFTER_RE = /^[a-z0-9-]{0,32}$/;
  async function search(args) {
    await signedIn();
    args = args || {};
    var host = typeof args.host === 'string' ? args.host.trim().toLowerCase() : args.host;
    var q = args.q === undefined || args.q === null ? '' : typeof args.q === 'string' ? args.q.trim().toLowerCase() : null;
    var after = args.after !== undefined && args.after !== null ? args.after : '';
    var e = hostError(host);
    if (e) throw fail(e);
    if (q === null) throw fail('A search is text.');
    if (q.length > SEARCH_MAX) throw fail('That search is too long (at most ' + SEARCH_MAX + ' characters).');
    if (typeof after !== 'string' || !AFTER_RE.test(after)) throw fail('That is not a place in the list.');
    var r = await request(originOf(host) + '/listing?q=' + encodeURIComponent(q) + (after ? '&after=' + encodeURIComponent(after) : ''));
    var b = r.body, bad = fail('That host did not answer a search as a keo host does.');
    if (!r.ok || !b || typeof b !== 'object' || b.ok !== true || b.host !== host || !Array.isArray(b.entries) || b.entries.length > PAGE_MAX) throw bad;
    var out = [], last = after;
    for (var i = 0; i < b.entries.length; i++) {
      var x = b.entries[i];
      // (`members` is checked as a whole number by strict equality with its own floor, which a string, a boolean or a list is never)
      if (!x || typeof x !== 'object' || Object.keys(x).sort().join() !== 'history,join,members,name,sealed' || nameError(x.name) ||
          (x.join !== 'open' && x.join !== 'invite') || typeof x.sealed !== 'boolean' || typeof x.history !== 'boolean' || (x.history && !x.sealed) ||
          !(x.members >= 0) || x.members !== Math.floor(x.members) || x.members > 1e9) throw bad;
      // in name order, after the place asked for, and each one holds what was searched for: a host that sends more than it was asked for is not believed
      if (!(x.name > last) || x.name.indexOf(q) < 0) throw bad;
      last = x.name;
      out.push({ address: host + '/c/' + x.name, name: x.name, members: x.members, join: x.join, sealed: x.sealed, history: x.history });
    }
    var next = b.next;
    if (next !== null && !(typeof next === 'string' && out.length > 0 && next === last)) throw bad;
    return { host: host, q: q, entries: out, next: next };
  }

  // The rooms of a constellation a host is home for (keo-server GET and POST /c/<name>/rooms). Two ways to ask, the same answer:
  //   PLAIN (the default): one GET, no certificate, no statement, no passkey, nothing kept, the host's key not checked: what anybody may see, which is the rooms that are
  //     not private.
  //   SIGNED (`signed: true`): one statement (purpose keo-cx-rooms, field `name`) made as a claim is: this device's key, a certificate that names THIS host (one passkey prompt,
  //     none while the session holds one), sent only to a host whose key is the pinned one. The host then adds the private rooms this identity may see: the ones it is in and, of
  //     the constellation's own, the ones its people may join. A private constellation's rooms are only ever in this answer. Each page is a statement of its own (a statement
  //     is used once).
  // The answer is the host's own word and carries no signature, so it is read strictly (below) and is a LIST FOR A PERSON TO CHOOSE FROM: what a room really is (its settings,
  // its look, its people) is read from the room's own log, which is checked (keo-cxlog.js, keo-cxfeed.js `room`), and a host that lists a room wrongly is found out the moment
  // the person opens it. Nothing in an answer is an identity, an id or a key, and the world is given only this reading.
  // args: { host, name, after? (the `next` of the page before), limit? (1 to 50), signed?, via? (for code in this page only, as for claim) }
  //   -> { address, host, name, signed, entries: [{ address, name, members, join, sealed, history, voice, video, ephemeral }], next (a name to pass as `after`, or null) }, or rejects
  //   with a sentence (`notFound` when the host has no constellation of that name).
  var ROOMS_PURPOSE = 'keo-cx-rooms', ROOM_KEYS = 'ephemeral,history,join,members,name,sealed,video,voice', ROOM_KEYS_ARCHIVED = 'archived,' + ROOM_KEYS;
  async function rooms(args) {
    var s = await signedIn();
    args = args || {};
    var name = canonicalName(args.name), host = typeof args.host === 'string' ? args.host.trim().toLowerCase() : args.host;
    var e = hostError(host) || nameError(name);
    if (e) throw fail(e);
    var after = args.after !== undefined && args.after !== null ? args.after : '';
    if (typeof after !== 'string' || !AFTER_RE.test(after)) throw fail('That is not a place in the list of rooms.');
    var limit = args.limit === undefined || args.limit === null ? PAGE_MAX : args.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX) throw fail('A page of rooms holds between 1 and ' + PAGE_MAX + '.');
    if (args.signed !== undefined && args.signed !== true && args.signed !== false) throw fail('Say whether to ask for the rooms you may see or the ones anybody may.');
    if (args.via !== undefined && args.via !== 'inception') throw fail('That kind of certificate is not known.');
    var origin = originOf(host), url = origin + '/c/' + encodeURIComponent(name) + '/rooms?limit=' + limit + (after ? '&after=' + encodeURIComponent(after) : ''), r;
    if (args.signed === true) {
      await checkedHostKey(s, host, origin);      // nothing is sent to a host whose key is not the one pinned
      var st = await statementWith(s, origin, ROOMS_PURPOSE, { name: name }, args.via);
      try { r = await post(url, st); }
      catch (err) { if (err && err.status === 404) throw fail('There is no such constellation on that host.', { notFound: true }); throw err; }
    } else {
      r = await request(url);
      if (r.status === 404) throw fail('There is no such constellation on that host.', { notFound: true });
    }
    var b = r.body, bad = fail('That host did not answer a request for rooms as a keo host does.');
    if (!r.ok || !b || typeof b !== 'object' || b.ok !== true || b.host !== host || b.name !== name || !Array.isArray(b.entries) || b.entries.length > limit) throw bad;
    var out = [], last = after;
    for (var i = 0; i < b.entries.length; i++) {
      var x = b.entries[i];
      if (!x || typeof x !== 'object' || (Object.keys(x).sort().join() !== ROOM_KEYS && !(args.signed === true && x.archived === true && Object.keys(x).sort().join() === ROOM_KEYS_ARCHIVED)) || nameError(x.name) || x.name === name || (x.join !== 'open' && x.join !== 'invite') ||
          typeof x.sealed !== 'boolean' || typeof x.history !== 'boolean' || typeof x.voice !== 'boolean' || typeof x.video !== 'boolean' || typeof x.ephemeral !== 'boolean' ||
          (x.history && !x.sealed) || (x.video && !x.voice) || !(x.members >= 0) || x.members !== Math.floor(x.members) || x.members > 1e9) throw bad;
      if (!(x.name > last)) throw bad;      // in name order, after the place asked for
      last = x.name;
      var entry = { address: host + '/c/' + x.name, name: x.name, members: x.members, join: x.join, sealed: x.sealed, history: x.history, voice: x.voice, video: x.video, ephemeral: x.ephemeral };
      if (x.archived === true) entry.archived = true;      // only in a signed answer, and only for a room the person manages: the host's own word, checked when the room is opened
      out.push(entry);
    }
    var next = b.next;
    if (next !== null && !(typeof next === 'string' && out.length > 0 && next === last)) throw bad;
    return { address: host + '/c/' + name, host: host, name: name, signed: args.signed === true, entries: out, next: next };
  }

  // ---- WHETHER A CONSTELLATION IS LISTED on its host, and putting it in the host's list or taking it out (keo-server GET /c/<name> says `listed`; POST /c/<name>/listing
  //      takes the owner's statement). `listed` is one plain GET of the public summary, like `lookup`: nothing signed, kept or asked of the person. `setListing` is
  //      a statement made as a claim is (this device's key, a certificate that names THIS host: one passkey prompt, none while the session holds one), sent only to a
  //      host whose key is the one pinned; the host answers { ok, name, listed } with no signature of its own, so the answer is checked against what was asked and
  //      nothing is pinned from it (a constellation's owner has already had the host's signed receipt, which pins it). The host decides who may: an owner only.
  var LISTING_PURPOSE = 'keo-cx-listing';
  async function listed(args) {
    await signedIn();
    var name = canonicalName(args && args.name), host = typeof (args && args.host) === 'string' ? args.host.trim().toLowerCase() : args && args.host;
    var e = hostError(host) || nameError(name);
    if (e) throw fail(e);
    var r = await request(originOf(host) + '/c/' + encodeURIComponent(name));
    if (r.status === 404) throw fail('There is no such constellation on that host.', { notFound: true });
    var b = r.body;
    if (!r.ok || !b || typeof b !== 'object' || b.ok !== true || b.name !== name) throw fail('That host did not describe the constellation as a keo host does.');
    if (typeof b.listed !== 'boolean') throw fail('That host does not say whether it lists constellations.');
    return b.listed;
  }
  // args: { host, name, listed (true or false), via? (for code in this page only, as for claim) } -> { address, listed }
  async function setListing(args) {
    var s = await signedIn();
    args = args || {};
    var name = canonicalName(args.name), host = typeof args.host === 'string' ? args.host.trim().toLowerCase() : args.host;
    var e = nameError(name) || hostError(host);
    if (e) throw fail(e);
    if (args.listed !== true && args.listed !== false) throw fail('Say whether to list it or take it off the list.');
    if (args.via !== undefined && args.via !== 'inception') throw fail('That kind of certificate is not known.');
    var origin = originOf(host);
    await checkedHostKey(s, host, origin);
    var st = await statementWith(s, origin, LISTING_PURPOSE, { name: name, listed: args.listed }, args.via);
    var r = await post(origin + '/c/' + encodeURIComponent(name) + '/listing', st);
    if (r.body.name !== name || r.body.listed !== args.listed) throw fail("The host's answer does not say what was asked. The host may have taken it all the same.");
    return { address: host + '/c/' + name, listed: args.listed };
  }

  // ---- A TICKET TO JOIN A CALL (keo-server POST /c/<name>/call, section 20 of its DESIGN.md; keo-cxcall.js decides WHETHER to ask and what is done with the answer).
  //      One statement made as a claim is (this device's key, a certificate that names THIS host: one passkey prompt, none while the session already holds one), sent only to a
  //      host whose key is the pinned one. The host answers { ok, ticket, relay, expires, name, host } with no signature of its own, so the answer is read strictly: the name and
  //      the host must be the ones asked, the ticket must look like one, and the relay's address must be a web address that is safe to send a ticket to (https, or http on this
  //      machine for a developer). The ticket is opaque here (the relay checks it with a secret it shares with the host) and good for a minute or so; it holds no key.
  //      What it must NOT be used for: anything but handing it to the relay at `relay`. It is not kept.
  var CALL_PURPOSE = 'keo-call-join';
  function relayUrl(text) {
    var u;
    try { u = new URL(text); } catch (e) { return null; }
    if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return null;
    if (u.protocol === 'https:' || (u.protocol === 'http:' && isLoopback(u.hostname))) return u.origin;
    return null;
  }
  // args: { host, name, via? } -> { address, host, name, ticket, relay, expires (ms) }
  async function callTicket(args) {
    var s = await signedIn();
    args = args || {};
    var name = canonicalName(args.name), host = typeof args.host === 'string' ? args.host.trim().toLowerCase() : args.host;
    var e = nameError(name) || hostError(host);
    if (e) throw fail(e);
    if (args.via !== undefined && args.via !== 'inception') throw fail('That kind of certificate is not known.');
    var origin = originOf(host);
    await checkedHostKey(s, host, origin);
    var st = await statementWith(s, origin, CALL_PURPOSE, { name: name }, args.via);
    var r = await post(origin + '/c/' + encodeURIComponent(name) + '/call', st);
    var b = r.body, url = relayUrl(b.relay), until = typeof b.expires === 'string' ? Date.parse(b.expires) : NaN;
    if (b.name !== name || b.host !== host) throw fail("The host's answer is for another constellation.");
    if (typeof b.ticket !== 'string' || !/^k1.[A-Za-z0-9_-]+.[A-Za-z0-9_-]+$/.test(b.ticket) || b.ticket.length > 2000) throw fail("The host's answer holds no ticket this version can use.");
    if (!url) throw fail("The host's call relay is at an address keo will not send a ticket to (it must be a secure web address).");
    if (!(until > Date.now() - SKEW_MS)) throw fail("The host's ticket has already run out (check the clock).");
    return { address: host + '/c/' + name, host: host, name: name, ticket: b.ticket, relay: url, expires: until };
  }

  // ---- HOW A HOST TAKES IN NEW NAMES, and RUNNING A HOST (keo-server lib/admin.js)
  // `registration` is one plain GET of the host's public /registration: no certificate, no statement, no passkey, nothing kept, the host's key not checked. The answer is
  // the host's own word and is for a person to read before a click; the host's rule is applied by the host when a claim arrives, whatever it said here.
  // `admin` is ONE signed statement (purpose keo-host-admin, the fields `op` and the op's own) to POST /admin, made as a claim is: this device's key, a certificate that
  // names THIS host (one passkey prompt, none while the session already holds one), and only to a host whose key is the pinned one. The host decides who may do what
  // (nobody needs a name there to be an admin); the answer carries no signature, so it is read strictly, each op's answer rebuilt field by field and compared with what
  // was asked, and nothing is pinned from it. The target of an op is `target` (an identity) or `name`, never `did`: `did` in a statement is the one who signs.
  // The answers hold other people's identities (public, and an admin needs them to say whom a request is from); never a key, a certificate or a statement.
  var ADMIN_PURPOSE = 'keo-host-admin', POLICIES = ['open', 'approval', 'closed'];
  var CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', CODE_LEN = 20, REQUESTS_MAX = 200, NAMES_MAX = 100, ADMINS_MAX = 20;
  var NAME_STATUSES = ['active', 'released', 'moved'], REQUEST_STATUSES = ['pending', 'approved', 'declined'];
  // A one-time code as the host reads it (admin.js normalizeCode: capitals, dashes and spaces dropped, O read as 0, I and L as 1): the normal form, or null.
  function normalizeCode(s) {
    if (typeof s !== 'string' || s.length > 64) return null;
    var t = s.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    return t.length === CODE_LEN && t.split('').every(function (c) { return CODE_ALPHABET.indexOf(c) >= 0; }) ? t : null;
  }
  var isDid = function (x) { return typeof x === 'string' && x.length <= 200 && !!kd.parseDid(x); };
  var isIso = function (x) { return typeof x === 'string' && x.length <= 40 && Date.parse(x) > 0; };
  var whole = function (n, max) { return typeof n === 'number' && n >= 0 && n === Math.floor(n) && n <= max; };
  var STOPPED_MAX = 100, JOIN_WAYS = ['open', 'invite'], COPY_AFTER_RE = /^[a-z0-9.:-]{1,253}\/[a-z0-9-]{1,32}$/, HOST_RE = /^[a-z0-9.:-]{1,253}$/;
  var ADMIN_OPS = { me: false, claim: true, 'set-policy': true, requests: false, decide: true, names: false, admins: false, 'add-admin': true, 'remove-admin': true,
    constellations: false, unlist: true, relist: true, copies: false, status: false };   // op -> writes?

  // What an op is given, checked the way the host checks it: { fields } (what goes into the statement) or { error } (a sentence). Used by `admin` and by the shell
  // before it puts a question, so nobody is asked about something the host would refuse for its shape.
  function adminInput(op, a) {
    a = a || {};
    if (!Object.prototype.hasOwnProperty.call(ADMIN_OPS, op)) return { error: 'That is not something an admin can ask.' };
    if (op === 'me' || op === 'requests' || op === 'admins' || op === 'status') return { fields: {} };
    if (op === 'claim') {
      var code = normalizeCode(a.code);
      return code ? { fields: { code: code } } : { error: 'That is not a code of the kind a host prints: twenty letters and digits, such as ABCDE-12345-FGHJK-MNPQR.' };
    }
    if (op === 'set-policy') return POLICIES.indexOf(a.policy) >= 0 ? { fields: { policy: a.policy } } : { error: 'Say open, approval or closed.' };
    if (op === 'decide') {
      var name = canonicalName(a.name);
      if (!isDid(a.target) || typeof name !== 'string' || nameError(name) || typeof a.accept !== 'boolean') return { error: 'Say whose request, which name, and accept true or false.' };
      return { fields: { target: a.target, name: name, accept: a.accept } };
    }
    if (op === 'names' || op === 'constellations' || op === 'copies') {
      var f = {};
      // a place in a list: the last name of the page before (for a list of copies, "<home host>/<name>")
      var placeOk = op === 'copies' ? function (x) { return typeof x === 'string' && COPY_AFTER_RE.test(x); } : function (x) { return typeof x === 'string' && /^[a-z0-9-]{1,32}$/.test(x); };
      if (a.after !== undefined && a.after !== null && a.after !== '') { if (!placeOk(a.after)) return { error: 'That is not a place in the list.' }; f.after = a.after; }
      if (a.limit !== undefined && a.limit !== null) { if (!Number.isInteger(a.limit) || a.limit < 1 || a.limit > NAMES_MAX) return { error: 'A page holds 1 to ' + NAMES_MAX + '.' }; f.limit = a.limit; }
      return { fields: f };
    }
    if (op === 'unlist' || op === 'relist') {
      var cx = canonicalName(a.name);
      return typeof cx === 'string' && !nameError(cx) ? { fields: { name: cx } } : { error: typeof cx === 'string' ? nameError(cx) : 'Say which constellation.' };
    }
    // add-admin, remove-admin: one of `target` and `name`
    var has = a.target !== undefined && a.target !== null, hasName = a.name !== undefined && a.name !== null;
    if (has === hasName) return { error: 'Say who: a name there, or an identity, not both.' };
    if (has) return isDid(a.target) ? { fields: { target: a.target } } : { error: 'That is not an identity.' };
    var n = canonicalName(a.name);
    return typeof n === 'string' && !nameError(n) ? { fields: { name: n } } : { error: typeof n === 'string' ? nameError(n) : 'A name is text.' };
  }

  // The host's answer to each op, rebuilt from checked parts (never the host's own object) and compared with what was asked. Each returns the plain data the world gets.
  var ADMIN_OUT = {
    me: function (b, host) {
      var role = b.role;
      if (b.host !== host || typeof b.claimable !== 'boolean' || (role !== null && role !== 'admin' && role !== 'owner')) return null;
      if (role === null ? b.registration !== undefined : POLICIES.indexOf(b.registration) < 0) return null;
      if (role === 'owner' && b.claimable) return null;
      var out = { host: host, role: role, claimable: b.claimable };
      if (role !== null) out.registration = b.registration;
      return out;
    },
    claim: function (b, host) { return b.role === 'owner' ? { host: host, role: 'owner' } : null; },
    'set-policy': function (b, host, f) { return b.registration === f.policy ? { host: host, registration: f.policy } : null; },
    requests: function (b, host) {
      if (POLICIES.indexOf(b.registration) < 0 || !Array.isArray(b.requests) || b.requests.length > REQUESTS_MAX || !whole(b.total, 1e9) || b.total < b.requests.length) return null;
      var rows = [];
      for (var i = 0; i < b.requests.length; i++) {
        var x = b.requests[i];
        if (!x || typeof x !== 'object' || !isDid(x.target) || typeof x.name !== 'string' || nameError(x.name) || REQUEST_STATUSES.indexOf(x.status) < 0 || !isIso(x.time)) return null;
        rows.push({ target: x.target, name: x.name, status: x.status, time: x.time });
      }
      return { host: host, registration: b.registration, total: b.total, requests: rows };
    },
    decide: function (b, host, f) { return b.target === f.target && b.name === f.name && b.status === (f.accept ? 'approved' : 'declined') ? { host: host, target: f.target, name: f.name, status: b.status } : null; },
    names: function (b, host, f) {
      if (!Array.isArray(b.entries) || b.entries.length > (f.limit || NAMES_MAX)) return null;
      var rows = [], last = f.after || '';
      for (var i = 0; i < b.entries.length; i++) {
        var x = b.entries[i];
        // in name order and after the place asked for: a host that sends more than it was asked for is not believed
        if (!x || typeof x !== 'object' || typeof x.name !== 'string' || nameError(x.name) || !(x.name > last) || !isDid(x.target) || NAME_STATUSES.indexOf(x.status) < 0 || !isIso(x.time)) return null;
        last = x.name;
        rows.push({ name: x.name, target: x.target, status: x.status, time: x.time });
      }
      if (b.next !== null && !(typeof b.next === 'string' && rows.length > 0 && b.next === last)) return null;
      return { host: host, entries: rows, next: b.next };
    },
    admins: function (b, host) {
      if (!Array.isArray(b.admins) || b.admins.length > ADMINS_MAX || b.admins.length < 1) return null;
      var rows = [], owners = 0, seen = {};
      for (var i = 0; i < b.admins.length; i++) {
        var x = b.admins[i];
        if (!x || typeof x !== 'object' || !isDid(x.target) || (x.role !== 'admin' && x.role !== 'owner') || !isIso(x.added) || seen[x.target]) return null;
        seen[x.target] = true; if (x.role === 'owner') owners++;
        rows.push({ target: x.target, role: x.role, added: x.added });
      }
      return owners === 1 ? { host: host, admins: rows } : null;
    },
    constellations: function (b, host, f) {
      if (!Array.isArray(b.entries) || b.entries.length > (f.limit || NAMES_MAX) || !whole(b.total, 1e9) || b.total < b.entries.length) return null;
      var rows = [], last = f.after || '';
      for (var i = 0; i < b.entries.length; i++) {
        var x = b.entries[i];
        // in name order and after the place asked for, as the list of names is
        if (!x || typeof x !== 'object' || typeof x.name !== 'string' || nameError(x.name) || !(x.name > last) || !whole(x.members, 1e9) || JOIN_WAYS.indexOf(x.join) < 0) return null;
        if (typeof x.sealed !== 'boolean' || typeof x.history !== 'boolean' || typeof x.listed !== 'boolean' || typeof x.delisted !== 'boolean') return null;
        if (x.listed && x.delisted) return null;       // one an admin took off the list is not on it
        last = x.name;
        rows.push({ name: x.name, members: x.members, join: x.join, sealed: x.sealed, history: x.history, listed: x.listed, delisted: x.delisted });
      }
      if (b.next !== null && !(typeof b.next === 'string' && rows.length > 0 && b.next === last && b.total > rows.length)) return null;
      return { host: host, entries: rows, next: b.next, total: b.total };
    },
    unlist: function (b, host, f) { return b.name === f.name && b.listed === false && b.delisted === true ? { host: host, name: f.name, listed: false, delisted: true } : null; },
    relist: function (b, host, f) { return b.name === f.name && b.delisted === false ? { host: host, name: f.name, delisted: false } : null; },
    copies: function (b, host, f) {
      if (!Array.isArray(b.entries) || !Array.isArray(b.stopped) || b.entries.length > (f.limit || NAMES_MAX) || !whole(b.total, 1e9) || !whole(b.stoppedCount, 1e9) || b.total < b.entries.length) return null;
      // the stopped ones are given on the first page only, all of them up to STOPPED_MAX
      if (f.after ? b.stopped.length !== 0 : b.stopped.length !== Math.min(b.stoppedCount, STOPPED_MAX)) return null;
      var seen = {}, copy = function (x, stopped) {
        if (!x || typeof x !== 'object' || typeof x.host !== 'string' || !HOST_RE.test(x.host) || typeof x.name !== 'string' || nameError(x.name) || !whole(x.seq, 1e9) || !whole(x.members, 1e9) || x.stopped !== stopped) return null;
        var key = x.host + '/' + x.name;
        if (seen[key]) return null;
        seen[key] = true;
        return { host: x.host, name: x.name, seq: x.seq, members: x.members, stopped: stopped };
      };
      var stopped = [], rows = [], i, c;
      for (i = 0; i < b.stopped.length; i++) { c = copy(b.stopped[i], true); if (!c) return null; stopped.push(c); }
      var lh = '', ln = '';
      if (f.after) { lh = f.after.slice(0, f.after.indexOf('/')); ln = f.after.slice(f.after.indexOf('/') + 1); }
      for (i = 0; i < b.entries.length; i++) {
        c = copy(b.entries[i], false);
        // in (host, name) order and after the place asked for
        if (!c || !(c.host > lh || (c.host === lh && c.name > ln))) return null;
        lh = c.host; ln = c.name;
        rows.push(c);
      }
      if (b.next !== null && !(typeof b.next === 'string' && rows.length > 0 && b.next === lh + '/' + ln)) return null;
      return { host: host, entries: rows, stopped: stopped, stoppedCount: b.stoppedCount, total: b.total, next: b.next };
    },
    status: function (b, host) {
      var n = b.names;
      if (POLICIES.indexOf(b.registration) < 0 || !n || typeof n !== 'object' || !whole(n.active, 1e9) || !whole(n.released, 1e9) || !whole(n.moved, 1e9)) return null;
      var keys = ['admins', 'waiting', 'constellations', 'listed', 'copies', 'stopped'];
      for (var i = 0; i < keys.length; i++) if (!whole(b[keys[i]], 1e9)) return null;
      if (b.listed > b.constellations || b.admins < 1 || b.admins > ADMINS_MAX) return null;
      return { host: host, registration: b.registration, names: { active: n.active, released: n.released, moved: n.moved }, admins: b.admins, waiting: b.waiting, constellations: b.constellations, listed: b.listed, copies: b.copies, stopped: b.stopped };
    },
    'add-admin': function (b, host, f) { return (f.target ? b.target === f.target : isDid(b.target)) && (b.role === 'admin' || b.role === 'owner') ? { host: host, target: b.target, role: b.role } : null; },
    'remove-admin': function (b, host, f) { return (f.target ? b.target === f.target : isDid(b.target)) && b.role === null ? { host: host, target: b.target, role: null } : null; }
  };

  async function registration(args) {
    await signedIn();
    var host = typeof (args && args.host) === 'string' ? args.host.trim().toLowerCase() : args && args.host;
    var e = hostError(host);
    if (e) throw fail(e);
    var r = await request(originOf(host) + '/registration');
    var b = r.body;
    if (!r.ok || !b || typeof b !== 'object' || b.ok !== true || b.host !== host || POLICIES.indexOf(b.registration) < 0) throw fail('That host did not say how it takes in new names as a keo host does.');
    return { host: host, registration: b.registration };
  }

  // args: { op, host, ...the op's fields (see adminInput), via? (for code in this page only, as for claim) } -> the op's answer (ADMIN_OUT), or rejects with a sentence
  // (`e.status` is the host's HTTP status when it answered: 403 for somebody who is not an admin, and so on). A WRITE whose answer does not check out may still have been taken.
  async function admin(args) {
    var s = await signedIn();
    args = args || {};
    var op = args.op, host = typeof args.host === 'string' ? args.host.trim().toLowerCase() : args.host;
    if (typeof op !== 'string' || !Object.prototype.hasOwnProperty.call(ADMIN_OPS, op)) throw fail('That is not something an admin can ask.');
    var e = hostError(host);
    if (e) throw fail(e);
    var inp = adminInput(op, args);
    if (inp.error) throw fail(inp.error);
    if (args.via !== undefined && args.via !== 'inception') throw fail('That kind of certificate is not known.');
    var origin = originOf(host);
    await checkedHostKey(s, host, origin);      // nothing is sent to a host whose key is not the one pinned
    var st = await statementWith(s, origin, ADMIN_PURPOSE, Object.assign({ op: op }, inp.fields), args.via);
    var r = await post(origin + '/admin', st);
    var out = r.body && typeof r.body === 'object' ? ADMIN_OUT[op](r.body, host, inp.fields) : null;
    if (!out) throw fail('That host did not answer as a keo host does.' + (ADMIN_OPS[op] ? ' The host may have done it all the same.' : ''));
    return out;
  }

  // ---- PUBLISHING THE PERSON'S PAGE to a host that holds their name (keo-server lib/publish.js; shell/keo-manifest.js decides what a manifest may hold).
  //      `publishPlan` reads what this device keeps (the profile with its who-sees choices, the badges) and the version the host holds now, and builds the manifest: no
  //      question, no passkey, nothing sent but two plain GETs. The shell shows the plan to the person (shell.js `host.publish`). `publish` then sends exactly THAT plan:
  //      ONE signed statement (hello keys exactly v, purpose, aud, nonce, time, did, bundle, name, manifest; this device's key and a certificate that names THIS host:
  //      one passkey prompt, none while the session holds one), then the bytes of the pictures the host does not hold, in chunks of at most 256 KiB under the upload
  //      ticket the host answers with, each at the offset the host says it has reached. The host signs nothing it says, so every answer is read strictly against what
  //      was asked, and when the host says the page is live a second plain GET must show the manifest that was sent (`confirmed`).
  //
  //      THE VERSION (`seq`) and the unfinished send are kept in the sealed record, `published[name@host] = { seq, time, digest, live, at }`: the version of the last
  //      manifest this device sent, its time and digest, and whether the host said it was live. The next version is the larger of that and the host's own, plus one, so
  //      a second device or a restored identity carries on from the host. A send that did not finish is carried on only when the profile is unchanged: the host
  //      resumes only the SAME manifest (the same bytes, its time included), so the same seq and time are used again; a changed profile is a new version and the host
  //      drops what came for the old one.
  //      WHAT IT MUST NOT BE USED FOR: a plan is issued here and only here (the world is given words and counts, never a manifest, a key, a ticket or a statement), and a
  //      plan that this file did not issue is refused. It does not publish the home theme (no who-sees choice exists for it, so the manifest leaves it out).
  var PUBLISH_CHUNK_MAX = 256 * 1024, CHUNK_TRIES = 3, TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/, HEX64 = /^[0-9a-f]{64}$/;
  var issuedPlans = new WeakSet(), publishing = {};
  // What a send in progress has reached, kept in memory only and per address (`published()` hands it to the screen so that a long upload can be shown while the world's
  // own call is still waiting): { step: 'statement' | 'pieces' | 'readback', now: 'picture' | 'banner' | null, pieces, piecesDone, bytes, bytesDone }. Counts and the KIND of the
  // piece being sent, never a hash, a ticket or bytes. Set when `publish` starts and gone when it ends, whatever the end.
  var sending = {};
  function addressOf(args) {
    var address = typeof (args && args.address) === 'string' ? args.address.trim().toLowerCase() : '';
    var at = address.indexOf('@'), name = address.slice(0, at), host = address.slice(at + 1);
    if (at < 1 || nameError(name) || hostError(host)) throw fail('That is not a webID (name@host).');
    return { address: address, name: name, host: host };
  }
  // What a host serves at /@name/manifest now: the host's whole answer, or null when nothing is published there. One plain GET.
  async function servedAt(origin, host, name) {
    var r = await request(origin + '/@' + encodeURIComponent(name) + '/manifest'), b = r.body;
    if (r.status === 404 && b && typeof b === 'object' && b.ok === false) return null;
    if (r.status === 404) throw fail('That host holds no page at ' + name + '.');
    if (r.status === 410) throw fail('The name ' + name + ' is no longer held on that host (it was left or moved), so nothing can be published at it.');
    if (!r.ok || !b || typeof b !== 'object' || b.ok !== true || b.host !== host || b.name !== name || !Number.isSafeInteger(b.seq) || b.seq < 1 ||
      !b.statement || typeof b.statement !== 'object' || !b.statement.msg || !b.statement.msg.hello) throw fail('That host did not say what it serves as a keo host does.');
    return b;
  }
  // The sentence a refusal carries, or null.
  function hostWords(r) { return r && r.body && typeof r.body.error === 'string' && r.body.error ? r.body.error : null; }

  // args: { address (name@host as `records` lists it) } -> a plan (issued here; see above): { address, host, name, did, seq, time, digest, resume (a send left unfinished is
  // carried on), replaces (the version the host serves now, or null), count (items), summary, privateCount, pieceBytes }.
  async function publishPlan(args) {
    var s = await signedIn(), a = addressOf(args), M = root.keoManifest;
    if (!M || !root.keoProfile || !root.keoBadges) throw fail('Publishing is not available in this build.');
    var rec = await serial(function () { return readRecord(s); });
    if (!rec.names[a.address]) throw fail('This device holds no record of ' + a.address + '.');
    var origin = originOf(a.host);
    await checkedHostKey(s, a.host, origin);                     // nothing is read from or sent to a host whose key is not the one pinned
    var served = await servedAt(origin, a.host, a.name);
    var held = rec.published && rec.published[a.address];
    if (held && !(held && Number.isSafeInteger(held.seq) && held.seq >= 1 && typeof held.time === 'string' && typeof held.digest === 'string' && typeof held.live === 'boolean')) held = null;
    var pr = await root.keoProfile.get(), bd = await root.keoBadges.get();
    function make(seq, time) {
      return M.build({ did: s.did, seq: seq, time: time, profile: { payload: pr.payload, visibility: pr.visibility, nameFromWebName: pr.nameFromWebName === true }, badges: bd.badges });
    }
    var servedSeq = served ? served.seq : 0, built = null, resume = false;
    if (held && !held.live && held.seq > servedSeq) {
      var again = make(held.seq, held.time);
      if (M.digest(again.manifest) === held.digest) { built = again; resume = true; }
    }
    if (!built) {
      var next;
      try { next = M.nextSeq(Math.max(held ? held.seq : 0, servedSeq)); } catch (e) { throw fail('The versions of this page have run out.'); }
      built = make(next);
    }
    var m = built.manifest, sum = { fields: [], links: 0, accounts: 0, orbit: false, picture: 0, banner: 0, badges: 0 };
    m.items.forEach(function (it) {
      if (it.kind === 'field') { sum.fields.push(it.id); if (it.id === 'links') sum.links = it.value.length; if (it.id === 'socialAccounts') sum.accounts = it.value.length; }
      else if (it.kind === 'orbit') sum.orbit = true;
      else if (it.kind === 'picture') sum.picture = it.size;
      else if (it.kind === 'banner') sum.banner = it.size;
      else if (it.kind === 'badge') sum.badges++;
    });
    // Items with something in them that are NOT going out (not set to Anyone). `left` also lists every empty field that is not public, which would make a person who
    // wrote three fields be told that eleven stay private.
    var pl = pr.payload || {};
    var filled = function (v) { return typeof v === 'string' ? v.trim().length > 0 : Array.isArray(v) ? v.length > 0 : !!v; };
    var withheld = built.left.filter(function (l) {
      if (l.why === 'empty') return false;
      if (l.kind === 'field') return l.id === 'displayName' && pr.nameFromWebName === true ? false : filled(pl[l.id]);   // the webName shown for want of a written name is not something the person wrote
      if (l.kind === 'picture') return filled(pl.avatarUrl);
      if (l.kind === 'banner') return filled(pl.bannerUrl);
      if (l.kind === 'orbit') return !!pl.orbit && (filled(pl.orbit.status) || filled(pl.orbit.spotlights));
      return l.kind === 'badge';
    }).length;
    var plan = { address: a.address, host: a.host, name: a.name, did: s.did, seq: m.seq, time: m.time, digest: M.digest(m), resume: resume, replaces: served ? served.seq : null,
      count: m.items.length, summary: sum, privateCount: withheld, pieceBytes: sum.picture + sum.banner };
    Object.defineProperty(plan, '_built', { value: built, enumerable: false });
    issuedPlans.add(plan);
    return plan;
  }

  // args: { plan } (one publishPlan issued) -> { address, seq, live: true, same, items, left, sent: { pieces, bytes }, confirmed }. Rejects with the host's own words or a
  // sentence; once the manifest has been taken the sentence also says that what came is kept and a second press carries on.
  async function publish(args) {
    var s = await signedIn(), plan = args && args.plan;
    if (!plan || !issuedPlans.has(plan)) throw fail('That is not a plan this device made.');
    if (plan.did !== s.did) throw fail('The session changed.');
    if (publishing[plan.address]) throw fail('A page is already being sent to ' + plan.address + '.');
    publishing[plan.address] = true;
    sending[plan.address] = { step: 'statement', now: null, pieces: 0, piecesDone: 0, bytes: 0, bytesDone: 0 };
    try { return await sendPlan(s, plan); } finally { delete publishing[plan.address]; delete sending[plan.address]; }
  }

  // What this device keeps about the page at each name it holds, for the webIDs window (no network, no question, no passkey; signed in only):
  //   [{ address, host, name, seq, live, at, confirmed, sending }]   one per name, in address order. `seq` is the version of the last page THIS DEVICE sent there (null when
  //   it never sent one), `live` whether the host said it went live (false: a send was cut short and pressing Publish carries on), `at` when it was sent, `confirmed` whether a second
  //   plain read showed the page that was sent (true or false; null for a record made before this was kept), `sending` the progress of a send going on now (see `sending`) or null.
  // WHAT IT MUST NOT BE USED FOR: saying what a host serves now. Another device may have sent a newer page since; only a read of the host says that.
  async function published() {
    var s = await signedIn(), rec = await serial(function () { return readRecord(s); });
    return Object.keys(rec.names).sort().map(function (address) {
      var e = rec.names[address].attestation, h = rec.published && rec.published[address];
      var ok = h && typeof h === 'object' && Number.isSafeInteger(h.seq) && h.seq >= 1 && typeof h.live === 'boolean' && typeof h.at === 'string';
      var run = sending[address];
      return { address: address, host: e.host, name: e.name, seq: ok ? h.seq : null, live: ok ? h.live : null, at: ok ? h.at : null,
        confirmed: ok && typeof h.confirmed === 'boolean' ? h.confirmed : null, sending: run ? { step: run.step, now: run.now, pieces: run.pieces, piecesDone: run.piecesDone, bytes: run.bytes, bytesDone: run.bytesDone } : null };
    });
  }
  async function sendPlan(s, plan) {
    var host = plan.host, name = plan.name, address = plan.address, origin = originOf(host), M = root.keoManifest, built = plan._built;
    await checkedHostKey(s, host, origin);
    var remember = function (live, confirmed) {
      return serial(async function () {
        var cur = await signedIn();
        if (cur.did !== s.did) throw fail('The session changed.');
        var rec = await readRecord(s);
        if (!rec.names[address]) throw fail('This device holds no record of ' + address + ' any more.');
        rec.published = rec.published || {};
        rec.published[address] = { seq: plan.seq, time: plan.time, digest: plan.digest, live: live, at: new Date().toISOString(), confirmed: confirmed === true };
        await writeRecord(s, rec);
      });
    };
    await remember(false);                                       // before anything is sent: a send that is cut off is carried on from this
    var run = sending[address];
    var st = await statementWith(s, origin, M.PURPOSE, { name: name, manifest: built.manifest });
    var r;
    try { r = await post(origin + '/@' + encodeURIComponent(name) + '/manifest', st); }
    catch (e) { throw e && e.status === 409 ? fail(e.message + ' Press Publish again.', { status: 409 }) : e; }
    var b = r.body, again = ' The host may have taken part of it: what came is kept for a day, and pressing Publish again carries on.';
    // the host's answer, read strictly against what was sent
    var need = b.need, tk = b.upload;
    if (b.ok !== true || typeof b.live !== 'boolean' || b.seq !== plan.seq || !Array.isArray(need) || (b.same !== undefined && b.same !== true)) throw fail('The host did not answer a publication as a keo host does.' + again);
    var named = {}, kindOf = {}; built.manifest.items.forEach(function (it) { if (it.hash) { named[it.hash] = it.size; kindOf[it.hash] = it.kind; } });
    var seenHash = {}, totalNeed = 0;
    need.forEach(function (n) {
      if (!n || typeof n !== 'object' || typeof n.hash !== 'string' || !HEX64.test(n.hash) || named[n.hash] !== n.size || !Number.isSafeInteger(n.received) || n.received < 0 || n.received > n.size || seenHash[n.hash]) throw fail('The host asked for a piece that this page does not hold.' + again);
      seenHash[n.hash] = true; totalNeed += n.size - n.received;
    });
    if (b.live ? need.length !== 0 : need.length === 0) throw fail('The host did not answer a publication as a keo host does.' + again);
    var live = b.live;
    if (run) { run.step = 'pieces'; run.pieces = need.length; run.bytes = totalNeed; }
    if (!b.live) {
      if (!tk || typeof tk !== 'object' || typeof tk.token !== 'string' || !TOKEN_RE.test(tk.token) || !Number.isSafeInteger(tk.chunk) || tk.chunk < 1) throw fail('The host gave no upload ticket as a keo host does.' + again);
      var chunk = Math.min(tk.chunk, PUBLISH_CHUNK_MAX), unanswered = false;
      try {
        for (var i = 0; i < need.length; i++) {
          var nd = need[i], bytes = built.pieces[nd.hash], off = nd.received, tries = 0;
          if (run) run.now = kindOf[nd.hash] || null;
          if (!bytes || bytes.length !== nd.size) throw fail('This device does not hold the bytes of a piece the host asked for.');
          while (off < nd.size) {
            var part = bytes.subarray(off, Math.min(nd.size, off + chunk)), res;
            try {
              res = await request(origin + '/@' + encodeURIComponent(name) + '/pieces/' + nd.hash + '?offset=' + off,
                { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + tk.token }, body: part });
            } catch (e) {
              // no answer: the host may or may not have the bytes; the same offset asked again says where it is (a 409 carries `received`)
              if (e && e.network) unanswered = true;
              if (e && e.network && ++tries < CHUNK_TRIES) continue;
              throw e;
            }
            var pb = res.body;
            if (res.status === 200 && pb && typeof pb === 'object' && pb.ok === true) {
              if (pb.hash !== nd.hash || pb.size !== nd.size || pb.received !== off + part.length) throw fail('The host\'s answer about a piece does not match what was sent.');
              if (run) run.bytesDone += pb.received - off;
              off = pb.received; tries = 0;
              if (pb.live === true) live = true;
              continue;
            }
            // 409 with a place further on: the host already holds those bytes (an answer was lost). A place that is not further on is a refusal.
            if (res.status === 409 && pb && Number.isSafeInteger(pb.received) && pb.received > off && pb.received <= nd.size) { if (run) run.bytesDone += pb.received - off; off = pb.received; tries = 0; continue; }
            throw fail(hostWords(res) || ('The host answered ' + res.status + '.'), { status: res.status });
          }
          if (run) run.piecesDone++;
        }
      } catch (e) {
        // When an answer was lost the host may have taken the last bytes and gone live, so the retry was refused (nothing is waiting any more): a plain read decides.
        var late;
        if (unanswered) { try { late = await servedAt(origin, host, name); } catch (e2) { late = undefined; } }
        if (late && late.seq === plan.seq && kd.canonicalJson(late.statement.msg.hello.manifest) === kd.canonicalJson(built.manifest)) live = true;
        else throw fail(e.message + again, { status: e.status, network: e.network });
      }
      // `live` is still false when the last piece was already whole on the host (a lost answer): the second look below says whether the page went live
    }
    // The host signs nothing it says: a second read must show the manifest that was sent.
    if (run) { run.step = 'readback'; run.now = null; }
    var got;
    try { got = await servedAt(origin, host, name); } catch (e) { got = undefined; }
    var confirmed = false;
    if (got !== undefined) {
      if (got && got.seq > plan.seq) confirmed = false;           // somebody (another device) published a newer one meanwhile
      else if (got && got.seq === plan.seq && kd.canonicalJson(got.statement.msg.hello.manifest) === kd.canonicalJson(built.manifest)) { confirmed = true; live = true; }
      else if (live) throw fail('The host said it published version ' + plan.seq + ', but what it serves now is not that.');
    }
    if (!live) throw fail('The host did not say that the page is live.' + again);
    await remember(true, confirmed);
    return { address: address, seq: plan.seq, live: true, same: b.same === true, items: plan.count, left: plan.privateCount,
      sent: { pieces: need.length, bytes: totalNeed }, confirmed: confirmed };
  }

  // Whether this session already holds a certificate for the host, so that an admin call would not ask the passkey. No network.
  function holdsCertificate(host) {
    var s = root.keoIdentity.sessionWorldKey();
    if (!s || hostError(host) !== null) return false;
    var have = certs[s.did + '|' + originOf(host)];
    return !!have && Date.parse(have.exp) - Date.now() > REUSE_MS;
  }

  root.keoHostClient = {
    claim: claim, release: release, move: move, forget: forget, holdsFor: holdsFor, records: records, readConstellation: readConstellation, sendEvent: sendEvent, lookup: lookup, search: search, listed: listed, setListing: setListing, callTicket: callTicket,
    publishPlan: publishPlan, publish: publish, published: published,
    registration: registration, rooms: rooms, admin: admin, adminInput: adminInput, holdsCertificate: holdsCertificate, pendingText: pendingText, closedText: closedText,
    nameError: nameError, canonicalName: canonicalName, hostError: hostError, originOf: originOf,
    // Removes what this device kept for an identity (it needs no key). Not a way to leave a name: the host still holds it for them.
    purge: function (did) {
      if (typeof did !== 'string' || !did) return Promise.reject(new Error('The host client needs an identity.'));
      return chain.catch(function () {}).then(function () { return run('readwrite', function (st) { st['delete'](did); }); });
    },
    // Called when the session ends: the certificates are for that session's device and are not kept.
    reset: function () { certs = {}; certWaiting = {}; }
  };
})(window);
