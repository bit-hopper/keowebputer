// The shell's hold on the local wiki store (keo-wikistore.js): WHERE its sealed records are kept (IndexedDB `keo-wiki`) and WHICH SESSION
// owns it. The checking and the sealing are keo-wikistore.js's; this file only gives it a disk and a lifetime. Runs in the extension's own
// page. The world reaches pages only through the bridge ops of shell.js (wiki.list, wiki.search, wiki.read, wiki.open, wiki.edit, wiki.close,
// wiki.delete, wiki.export, wiki.here), which call pages() below (keo-wikipages.js) or exportPage(); the store itself, the log book and the
// signing stay out of its reach, and every edit goes through the store's checks.
//
//   IndexedDB `keo-wiki`, one object store `records`: key `<DID> NUL <kind> NUL <id>` -> { iv, ct } (the sealed record of keo-wikistore.js).
//   The key is the only thing readable without the session key besides the sizes and the order of writes: the identity's DID (as in the
//   contacts book and the message history), the kind of record, and a hash id. Page names, authors, other identities' logs and every
//   edit's content are inside the encryption. The DID is in the key because the store's ids are hashes of a page's name, which two
//   identities on one device would share: without it the second would write over the first.
//
// LIFETIME. store() gives the store of the signed-in identity (made on first use, the same object until the session ends). When the
// session ends for any reason (sign-out, expiry, removal) reset() closes the store: what it was doing finishes, nothing more starts, and
// nothing about the identity stays in memory for the next one to sign in. purge(did) deletes every record of an identity, with no key
// (a removed identity's key is gone), and first waits for the closed store to finish so that a write already under way cannot bring
// records back after they were deleted.
//
// WHO MAY WRITE A PAGE is not decided here, and nothing here can say it: the store reads it out of the history it holds (a page's owner is
// in the page's id, and the owner's signed changes of the writer list are events in the page's history, keo-wikilog.js). There is no
// setting a caller could use to grant a right the owner did not sign.
(function () {
  'use strict';
  var DB_NAME = 'keo-wiki', STORE = 'records', SEP = '\u0000', MAXCH = '￿';
  var KINDS = { page: 1, version: 1, pending: 1, log: 1, meta: 1 };
  var dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    var p = new Promise(function (resolve, reject) {
      var q = indexedDB.open(DB_NAME, 1);
      q.onupgradeneeded = function () { q.result.createObjectStore(STORE); };
      q.onsuccess = function () {
        var db = q.result;
        // Another page of this origin that wants to upgrade or delete the database must not wait for this one: close, and open again next time.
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
  // Runs fn on the object store inside one transaction; what fn returns is passed through, and a function it returns is called when the
  // transaction has completed (a request's result is only there then).
  function run(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode), out;
        try { out = fn(t.objectStore(STORE)); } catch (e) { try { t.abort(); } catch (e2) { /* already over */ } return reject(e); }
        t.oncomplete = function () { resolve(typeof out === 'function' ? out() : out); };
        t.onabort = t.onerror = function () { reject(t.error || new Error('The wiki store could not be written.')); };
      });
    });
  }
  function prefix(did) {
    if (typeof did !== 'string' || !did || did.indexOf(SEP) >= 0) throw new Error('The wiki store needs an identity.');
    return did + SEP;
  }
  function keyOf(did, kind, id) {
    if (!KINDS[kind]) throw new Error('The wiki store has no record kind ' + kind + '.');
    if (typeof id !== 'string' || !id) throw new Error('The wiki store needs a record id.');
    return prefix(did) + kind + SEP + id;
  }

  // The backend keo-wikistore.js asks for ({ get, put, del, ids }, all async), over one identity's part of the database.
  function backend(did) {
    prefix(did);
    return {
      get: function (kind, id) { var k = keyOf(did, kind, id); return run('readonly', function (st) { var r = st.get(k); return function () { return r.result; }; }); },
      put: function (kind, id, rec) { var k = keyOf(did, kind, id); return run('readwrite', function (st) { st.put({ iv: rec.iv, ct: rec.ct }, k); }); },
      del: function (kind, id) { var k = keyOf(did, kind, id); return run('readwrite', function (st) { st['delete'](k); }); },
      ids: function (kind) {
        var p = keyOf(did, kind, 'x').slice(0, -1);       // `<DID> NUL <kind> NUL`
        return run('readonly', function (st) { var r = st.getAllKeys(IDBKeyRange.bound(p, p + MAXCH)); return function () { return r.result.map(function (k) { return k.slice(p.length); }); }; });
      }
    };
  }

  var cur = null;                 // { did, key, store } for the signed-in identity
  var draining = Promise.resolve();

  function store() {
    var s = window.keoIdentity && window.keoIdentity.sessionWorldKey();
    if (!s) throw new Error('Sign in to use wiki pages.');
    if (cur && (cur.did !== s.did || cur.key !== s.key)) reset();
    if (!cur) {
      cur = { did: s.did, key: s.key, store: window.keoWikiStore.create({ backend: backend(s.did), key: s.key, did: s.did }), pages: null };
    }
    return cur.store;
  }
  // What the signed-in identity gives the page operations: its public proof (the log and the device key's id) and a signature by the device
  // key. Neither is reachable by the world: only the operations built on them are, and they sign events they built themselves.
  function deviceIdOf(jwk) {
    var kd = window.keoDid;
    return kd.sha256(new TextEncoder().encode(kd.canonicalJson({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }))).then(kd.b64u);
  }
  // The signed-in identity's own log as the log book takes it: the post-quantum attestation of the log's end goes with it when the identity has one.
  function ownLogOf(p) {
    var log = { inception: p.inception, sigs: p.sigs, events: p.events };
    if (p.pqHead !== undefined) log.pqHead = p.pqHead;
    return log;
  }
  var identityForPages = {
    proof: function () {
      return window.keoIdentity.deviceProof().then(function (p) {
        return deviceIdOf(p.cert.devicePubKeyJwk).then(function (id) { return { did: p.did, deviceId: id, log: ownLogOf(p) }; });
      });
    },
    sign: function (bytes, did) { return window.keoIdentity.signWithDevice(bytes, did); },
    // the device's post-quantum signature for a wiki edit (null for an identity with no such keys)
    signPq: function (bytes, did) { return window.keoIdentity.devicePq(bytes, did, 'wiki'); }
  };
  // The page operations of the signed-in identity (keo-wikipages.js: list, open, edit, close), made on first use and gone with the session.
  // Throws when nobody is signed in.
  function pages() {
    var s = store();
    if (!cur.pages) cur.pages = window.keoWikiPages.create({ store: s, identity: identityForPages });
    return cur.pages;
  }
  // A page saved as a file on the computer: the page operations make the file (keo-wikipages.js exportFile, from the stored page: Markdown or a
  // standalone web page), and it is handed to the browser's download HERE, because this page may download and the world's frame (sandboxed
  // without that right) may not. The bytes never go to the world: it is told the file's name and size. The save dialog or the downloads folder
  // is the browser's, so this cannot say where the copy went. a: { id, format: 'markdown' | 'html' }.
  function exportPage(a) {
    return Promise.resolve().then(function () { return pages().exportFile({ id: a.id, format: a.format }); }).then(function (f) {
      var url = URL.createObjectURL(new Blob([f.bytes], { type: f.type })), el = document.createElement('a');
      el.href = url; el.download = f.name; el.rel = 'noopener'; el.style.display = 'none';
      document.body.appendChild(el); el.click(); el.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10 * 60 * 1000);      // the browser reads the Blob while it downloads
      return { name: f.name, size: f.bytes.length };
    });
  }
  // The world frame is being replaced: the editing sessions its editors held are given up. Starts nothing (no store is made for it).
  function closePages() { if (cur && cur.pages) cur.pages.closeAll(); }
  // The session ended: nothing of the identity stays in memory, and the store starts nothing more.
  function reset() {
    var c = cur;
    cur = null;
    if (c && c.pages) c.pages.reset();
    if (c) draining = Promise.all([draining, c.store.close().catch(function () {})]).then(function () {});
    return draining;
  }
  // THE LOG BOOK AS THE CONNECTION CODE USES IT (keo-hello.js `pin`): the longest verified identity log this device has seen for each
  // identity, kept in the store (keo-wikistore.js offerLog), so that a proof, a dial request or a card that shows an OLDER log of an
  // identity is refused: a device that was removed from an identity cannot connect by showing the log from before its removal.
  // pin(did, log) offers the log a verifier has just checked and answers what the book made of it ({ status }: new, same, extended, shorter,
  // fork). The signed-in identity's OWN log is offered first, so that it sits in the book beside the others (an edit by one of this
  // identity's own devices is checked against it) and a log shown for this very identity is compared with it. Throws when nobody is signed
  // in, which a verifier takes as "could not be checked": nothing is accepted for want of a book.
  // Not for the world: nothing here is behind a bridge op.
  function pin(did, log) {
    var s = store();
    return window.keoIdentity.deviceProof().then(function (p) {
      return s.offerLog(p.did, ownLogOf(p));
    }).then(function () { return s.offerLog(did, log); });
  }
  // The same for what ANYONE can send (a dial request on the local network, a card pasted as text): a log is kept only for an identity
  // the person has added as a friend. For any other identity the answer is "new" and nothing is kept, so a stranger cannot fill the book
  // with identities they made (the callers turn a stranger away anyway, for not being a friend). A connection the person made themselves
  // uses pin, so that the first connection to someone already pins their log.
  function pinFriend(did, log) {
    return window.keoContacts.ensure().then(function () {
      return window.keoContacts.isAdded(did) ? pin(did, log) : { status: 'new', kept: false };
    });
  }
  // Removes every record of an identity from this device. Needs no key.
  function purge(did) {
    var p = prefix(did);
    if (cur && cur.did === did) reset();
    return draining.then(function () { return run('readwrite', function (st) { st['delete'](IDBKeyRange.bound(p, p + MAXCH)); }); });
  }

  window.keoWiki = { store: store, pages: pages, exportPage: exportPage, closePages: closePages, reset: reset, purge: purge, backend: backend, pin: pin, pinFriend: pinFriend };
})();
