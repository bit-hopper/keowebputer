// The group keys (epoch keys, keo-epoch.js) THIS device has opened or worked out, kept sealed on this device under the signed-in identity, so a
// key that took a passkey approval to open is not asked for again. Runs in the extension's own page. NOT behind the bridge: a key never goes to the
// world, and nothing here has an op in shell.js. The code that seals and opens posts (the shell, later) calls it directly.
//
//   IndexedDB `keo-epochkeys`, one object store `records`: key "<DID>\n<space>" -> { iv, ct } (AES-GCM under the session's world key, with the
//   identity and the group as additional data, so a record cannot be moved to another identity or another group). The plaintext is
//   { v: 1, space, keys: { "<epoch>": <32 bytes, base64url> }, updated }. Readable without the session key: the identity's DID, the group's id,
//   the size of the record and so roughly how many keys it holds. The keys themselves are inside the encryption.
//
// This is a CACHE of what the device could get again: a key is either one of a copy sealed to the person's mail key (opened with a passkey
// approval) or, after an 'add', the one-way step from the key before it. Losing the store costs approvals, not messages, and a new device of the
// same person fills its own store from the same copies. Nothing here makes, opens or checks a key; keo-epoch.js does that and the CALLER hands
// the result in. The store only refuses what could not be a key (not 32 bytes), what contradicts a key it already holds (a second, different
// key for the same epoch of the same group), and a reach across a change that is not an add.
//
// `reach` is the one place a key is WORKED OUT here, and it only goes forward through 'add' epochs. A removal or an admin's rekey makes a fresh
// key that nobody can work out from the key before: that is what keeps a removed member out, so `reach` must refuse to step over one, and it
// does, naming the epoch whose copy has to be opened instead.
//
// Keys come out as plain Uint8Arrays that the CALLER must overwrite when finished with them (the same rule as keo-epoch.js). The decrypted record
// text this file parses cannot be overwritten (it is a string); that is a limit of the engine, not something this file can remove.
//
// Pure logic in `create` (tested in Node with the in-memory backend, tests/keo-epochkeys-test.js); the page's own wiring (the disk and the
// session) is at the end and runs only in the browser.
(function (root) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var enc = new TextEncoder(), dec = new TextDecoder();

  var DIDRE = /^did:keo:[^\s]{1,190}$/, SPACE_RE = /^[A-Za-z0-9._:~-]{1,200}$/;
  var KEY_BYTES = 32, MAX_EPOCH = 1000000000;
  // How many epochs one group may have a key kept for, and how many groups one identity keeps keys for. A key change is a signed event made on
  // purpose, so neither is reached in ordinary use; the limit keeps a record small enough to be sealed again at every change.
  var MAX_KEYS = 2000, MAX_SPACES = 500;

  function fail(code, msg, extra) { var e = new Error(msg); e.name = 'EpochKeyError'; e.code = code; if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; }); return e; }
  function b64u(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(s) {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
    var t = s.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '=';
    var bin; try { bin = atob(t); } catch (e) { return null; }
    var out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return b64u(out) === s ? out : null;
  }
  function wipe() { for (var i = 0; i < arguments.length; i++) if (arguments[i] && arguments[i].fill) arguments[i].fill(0); }
  function same(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
  function isEpoch(n) { return typeof n === 'number' && n % 1 === 0 && n >= 1 && n <= MAX_EPOCH; }
  function isKey(k) { return k instanceof Uint8Array && k.length === KEY_BYTES; }
  function checkSpace(space) { if (typeof space !== 'string' || !SPACE_RE.test(space)) throw fail('input', 'That is not a valid group.'); }
  function checkEpoch(epoch) { if (!isEpoch(epoch)) throw fail('input', 'That is not a valid epoch number.'); }

  function memoryBackend() {
    var m = {};
    return {
      get: function (k) { return Promise.resolve(m[k]); },
      put: function (k, rec) { m[k] = { iv: rec.iv, ct: rec.ct }; return Promise.resolve(); },
      del: function (k) { delete m[k]; return Promise.resolve(); },
      keys: function (prefix) { return Promise.resolve(Object.keys(m).filter(function (k) { return k.indexOf(prefix) === 0; })); },
      all: function () { return m; }
    };
  }

  // o: { backend, key (a CryptoKey for AES-GCM), did, ratchet?, now? }. `ratchet(previousKey, space, epoch)` resolves K(epoch) from K(epoch - 1)
  // and defaults to keo-epoch.js's own (the one-way step); it is a parameter only so a test can hand a different one. Changes run one after
  // another, so two cannot start from the same record and lose one.
  function create(o) {
    var backend = o.backend, key = o.key, did = o.did, now = o.now || function () { return new Date().toISOString(); };
    if (!backend || !key || !DIDRE.test(String(did))) throw fail('input', 'A group key store needs a backend, a key and an identity.');
    var ratchet = o.ratchet || function (prev, space, epoch) {
      var ep = node ? require('./keo-epoch.js') : root.keoEpoch;
      if (!ep) throw fail('input', 'The group key library is not loaded.');
      return ep.ratchetKey(prev, space, epoch);
    };
    var chain = Promise.resolve();
    function serial(fn) { var p = chain.then(fn); chain = p.catch(function () {}); return p; }
    var prefix = did + '\n';
    function slot(space) { return prefix + space; }
    function aad(space) { return enc.encode('keo-epochkeys\n' + did + '\n' + space); }

    async function seal(space, obj) {
      var iv = crypto.getRandomValues(new Uint8Array(12));
      var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: aad(space) }, key, enc.encode(JSON.stringify(obj))));
      return { iv: iv, ct: ct };
    }
    // The record of one group as { epoch (number) -> base64url key }, or null when none is kept. Read back through the same checks a write goes
    // through: a record this file would not have written is refused, never used.
    async function read(space) {
      var rec = await backend.get(slot(space));
      if (!rec) return null;
      var obj;
      try { obj = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv, additionalData: aad(space) }, key, rec.ct))); }
      catch (e) { throw fail('unreadable', 'The group keys kept on this device could not be opened (wrong identity, or the record was changed).'); }
      if (!obj || obj.v !== 1 || obj.space !== space || typeof obj.updated !== 'string' || !obj.keys || typeof obj.keys !== 'object' || Array.isArray(obj.keys)) throw fail('unreadable', 'The group keys kept on this device could not be read.');
      var names = Object.keys(obj.keys), out = {};
      if (names.length > MAX_KEYS) throw fail('unreadable', 'The group keys kept on this device could not be read.');
      for (var i = 0; i < names.length; i++) {
        var n = Number(names[i]), k = unb64u(obj.keys[names[i]]);
        if (String(n) !== names[i] || !isEpoch(n) || !k || k.length !== KEY_BYTES) throw fail('unreadable', 'The group keys kept on this device could not be read.');
        out[n] = obj.keys[names[i]]; wipe(k);
      }
      return out;
    }
    async function write(space, keys) {
      var asText = {}; Object.keys(keys).forEach(function (n) { asText[n] = keys[n]; });
      await backend.put(slot(space), await seal(space, { v: 1, space: space, keys: asText, updated: now() }));
    }
    function epochsOf(keys) { return Object.keys(keys).map(Number).sort(function (a, b) { return a - b; }); }

    // Keeps K(epoch) of a group. Saying the same key again is fine and changes nothing; a DIFFERENT key for an epoch already held is refused (a
    // key does not change after the fact: one of the two is wrong and the store cannot tell which, so it keeps the one it has and says so).
    // The key is copied: the caller still owns the bytes it handed in.
    function put(space, epoch, keyBytes) {
      return serial(async function () {
        checkSpace(space); checkEpoch(epoch);
        if (!isKey(keyBytes)) throw fail('input', 'A group key is 32 bytes.');
        var keys = (await read(space)) || {}, mine = b64u(keyBytes);
        if (keys[epoch] !== undefined) {
          if (keys[epoch] === mine) return false;
          throw fail('conflict', 'This device already holds a different key for that change of the group.', { epoch: epoch });
        }
        if (Object.keys(keys).length >= MAX_KEYS) throw fail('full', 'This device already holds as many keys for this group as it will keep.');
        if (!Object.keys(keys).length && (await backend.keys(prefix)).length >= MAX_SPACES) throw fail('full', 'This device already keeps keys for as many groups as it will.');
        keys[epoch] = mine;
        await write(space, keys);
        return true;
      });
    }
    // K(epoch) as a fresh Uint8Array for the caller to overwrite, or null when this device does not hold it.
    function get(space, epoch) {
      return serial(async function () {
        checkSpace(space); checkEpoch(epoch);
        var keys = await read(space);
        return keys && keys[epoch] !== undefined ? unb64u(keys[epoch]) : null;
      });
    }
    // The newest key held: { epoch, key } or null.
    function head(space) {
      return serial(async function () {
        checkSpace(space);
        var keys = await read(space);
        if (!keys) return null;
        var e = epochsOf(keys); if (!e.length) return null;
        var top = e[e.length - 1];
        return { epoch: top, key: unb64u(keys[top]) };
      });
    }
    // The epochs a key is held for, oldest first.
    function epochs(space) { return serial(async function () { checkSpace(space); var keys = await read(space); return keys ? epochsOf(keys) : []; }); }
    // The groups this identity holds keys for.
    function spaces() {
      return serial(async function () { return (await backend.keys(prefix)).map(function (k) { return k.slice(prefix.length); }).sort(); });
    }

    // K(epoch), worked out from the nearest key held BELOW it by stepping through the epochs between, and kept. `reasons` says why each epoch
    // after the one held was made: an object { epoch: 'add' | 'remove' | 'rekey' | 'create' } or a function (epoch) => reason. A step is taken
    // only over an 'add'; anything else (or a reason not given) stops the walk, because a fresh key cannot be worked out and a guess about it
    // must never become a key. Resolves to a Uint8Array for the caller to overwrite. Throws 'no-start' (no key held below that epoch),
    // 'not-reachable' (with `at`, the first epoch that is not an add: its copy has to be opened) or 'full'. A key already held for `epoch` is
    // returned as it is. A walk that has no key held between its start and its end cannot meet a different key on the way.
    function reach(space, epoch, reasons) {
      return serial(async function () {
        checkSpace(space); checkEpoch(epoch);
        var keys = await read(space) || {};
        if (keys[epoch] !== undefined) return unb64u(keys[epoch]);
        var from = null;
        epochsOf(keys).forEach(function (n) { if (n < epoch) from = n; });
        if (from === null) throw fail('no-start', 'This device holds no key of this group from before that change, so it has to open its copy.');
        var why = typeof reasons === 'function' ? reasons : function (n) { return reasons ? reasons[n] : undefined; };
        for (var n = from + 1; n <= epoch; n++) {
          if (why(n) !== 'add') throw fail('not-reachable', 'The key of that change of the group cannot be worked out from an earlier one: this device has to open its copy.', { at: n });
        }
        var cur = unb64u(keys[from]), learned = {};
        try {
          for (var e = from + 1; e <= epoch; e++) {
            var next = await ratchet(cur, space, e); wipe(cur); cur = next;
            learned[e] = b64u(cur);
          }
          if (Object.keys(keys).length + Object.keys(learned).length > MAX_KEYS) throw fail('full', 'This device already holds as many keys for this group as it will keep.');
          Object.keys(learned).forEach(function (e) { keys[e] = learned[e]; });
          await write(space, keys);
          return cur;
        } catch (err) { wipe(cur); throw err; }
      });
    }

    // Drops what is kept for one group (the person left it and does not want the keys kept), or for all when no group is named.
    function forget(space) {
      return serial(async function () {
        if (space === undefined) { var all = await backend.keys(prefix); for (var i = 0; i < all.length; i++) await backend.del(all[i]); return; }
        checkSpace(space); await backend.del(slot(space));
      });
    }
    return { put: put, get: get, head: head, epochs: epochs, spaces: spaces, reach: reach, forget: forget };
  }

  var api = { create: create, memoryBackend: memoryBackend, LIMITS: { keys: MAX_KEYS, spaces: MAX_SPACES } };
  if (node) { module.exports = api; return; }
  root.keoEpochKeysStore = api;

  // ---- the page's own wiring: the disk, and whose keys they are --------------------------------------------------------------
  var DB_NAME = 'keo-epochkeys', STORE = 'records', dbPromise = null;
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
        t.onabort = t.onerror = function () { reject(t.error || new Error('The group keys could not be written.')); };
      });
    });
  }
  // Every key of one identity's records: "<DID>\n" up to the next character after the newline.
  function range(prefix) { return IDBKeyRange.bound(prefix, prefix + '￿'); }
  var diskBackend = {
    get: function (k) { return run('readonly', function (st) { var r = st.get(k); return function () { return r.result; }; }); },
    put: function (k, rec) { return run('readwrite', function (st) { st.put({ iv: rec.iv, ct: rec.ct }, k); }); },
    del: function (k) { return run('readwrite', function (st) { st['delete'](k); }); },
    keys: function (prefix) { return run('readonly', function (st) { var r = st.getAllKeys(range(prefix)); return function () { return r.result; }; }); }
  };
  // The store of the signed-in identity, made for each call: it holds nothing between calls, so a session that ended leaves nothing behind.
  function session() {
    var s = root.keoIdentity && root.keoIdentity.sessionWorldKey();
    if (!s) throw new Error('Sign in to keep group keys.');
    return s;
  }
  // Serial across calls too: two calls in flight each build their own store object, so the order of writes is kept here.
  var wire = Promise.resolve();
  function inOrder(fn) {
    var p = wire.then(function () {
      var s = session();
      return root.keoIdentity.current().then(function (cur) {
        if (!cur || cur.did !== s.did) throw new Error('The session changed.');
        return fn(create({ backend: diskBackend, key: s.key, did: s.did }));
      });
    });
    wire = p.catch(function () {});
    return p;
  }
  root.keoEpochKeys = {
    put: function (space, epoch, keyBytes) { return inOrder(function (st) { return st.put(space, epoch, keyBytes); }); },
    get: function (space, epoch) { return inOrder(function (st) { return st.get(space, epoch); }); },
    head: function (space) { return inOrder(function (st) { return st.head(space); }); },
    epochs: function (space) { return inOrder(function (st) { return st.epochs(space); }); },
    spaces: function () { return inOrder(function (st) { return st.spaces(); }); },
    reach: function (space, epoch, reasons) { return inOrder(function (st) { return st.reach(space, epoch, reasons); }); },
    forget: function (space) { return inOrder(function (st) { return st.forget(space); }); },
    // Removes every group key of an identity from this device. Needs no key.
    purge: function (did) {
      if (typeof did !== 'string' || !did) return Promise.reject(new Error('The group key store needs an identity.'));
      return wire.catch(function () {}).then(function () { return run('readwrite', function (st) { st['delete'](range(did + '\n')); }); });
    },
    reset: function () { /* nothing is held between calls */ }
  };
})(typeof window !== 'undefined' ? window : globalThis);
