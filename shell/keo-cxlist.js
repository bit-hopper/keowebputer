// The list of private groups (constellations) this identity is in, and the host each one lives on, kept sealed on THIS device under the signed-in
// identity. Runs in the extension's own page. NOT behind the bridge: nothing in shell.js has an op for it, and the world never reads it.
//
// Why it exists. The sign-in step that opens a person's pending group keys (keo-cxopen.js, called from keo-identity.js) has to know WHAT to read, and
// nothing else on a device records which groups a person belongs to: the host's own records (keo-hostclient.js) list the names the person has claimed,
// not the groups they are in. So the device keeps its own small list, filled when the person creates a group, joins one or accepts an invitation (the
// screens that do that call `add`; none exists yet, so today only tests fill it). It is not proof of membership: it only says where to look. What the
// log of that group then says (checked by keo-cxlog.js) decides whether the person is in and what keys are theirs.
//
//   IndexedDB `keo-cxlist`, one object store `records`: key "<DID>" -> { iv, ct } (AES-GCM under the session's world key, with the identity as
//   additional data, so a record cannot be moved to another identity). The plaintext is { v: 1, groups: [{ host, name, added }], updated }.
//   Readable without the session key: the identity's DID and the size of the record, so roughly how many groups. Which groups is inside the encryption.
//
// A group that is not here is simply not looked at: losing the list costs a person nothing but their keys not being opened at the next sign-in, and
// the keys already held stay (keo-epochkeys.js). A new device of the same person starts with an empty list.
//
// Pure logic in `create` (tested in Node with the in-memory backend, tests/keo-cxlist-test.js); the page's own wiring (the disk and the session) is at the
// end and runs only in the browser.
(function (root) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var enc = new TextEncoder(), dec = new TextDecoder();
  var DIDRE = /^did:keo:[^\s]{1,190}$/;
  // A person is in a handful of groups; the cap keeps the record small enough to seal again at every change and bounds the reads one sign-in makes.
  var MAX_GROUPS = 200;

  function fail(code, msg) { var e = new Error(msg); e.name = 'CxListError'; e.code = code; return e; }
  function memoryBackend() {
    var m = {};
    return {
      get: function (k) { return Promise.resolve(m[k]); },
      put: function (k, rec) { m[k] = { iv: rec.iv, ct: rec.ct }; return Promise.resolve(); },
      del: function (k) { delete m[k]; return Promise.resolve(); },
      all: function () { return m; }
    };
  }
  // The host's rule for a name and the shell's rule for a host are in keo-hostclient.js and keo-cxstate.js; in the page they are handed in, in Node the
  // reducer's name rule and a plain host shape stand in. `validate({ host, name })` -> null, or a sentence.
  function defaultValidate(g) {
    var cs = node ? require('./keo-cxstate.js') : root.keoCxState;
    var why = cs && cs.nameError(g.name);
    if (why) return why;
    if (typeof g.host !== 'string' || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(g.host) || g.host.length > 260) return 'That is not a host name.';
    return null;
  }
  function clean(g) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
    var host = typeof g.host === 'string' ? g.host.trim().toLowerCase() : g.host, name = typeof g.name === 'string' ? g.name.trim().toLowerCase() : g.name;
    return { host: host, name: name };
  }

  // o: { backend, key (a CryptoKey for AES-GCM), did, validate?, now? }. Changes run one after another, so two cannot start from the same record and lose one.
  function create(o) {
    var backend = o.backend, key = o.key, did = o.did, now = o.now || function () { return new Date().toISOString(); };
    var validate = o.validate || defaultValidate;
    if (!backend || !key || !DIDRE.test(String(did))) throw fail('input', 'A list of groups needs a backend, a key and an identity.');
    var chain = Promise.resolve();
    function serial(fn) { var p = chain.then(fn); chain = p.catch(function () {}); return p; }
    var aad = enc.encode('keo-cxlist\n' + did);

    async function read() {
      var rec = await backend.get(did);
      if (!rec) return [];
      var obj;
      try { obj = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv, additionalData: aad }, key, rec.ct))); }
      catch (e) { throw fail('unreadable', 'The list of groups kept on this device could not be opened (wrong identity, or the record was changed).'); }
      if (!obj || obj.v !== 1 || typeof obj.updated !== 'string' || !Array.isArray(obj.groups) || obj.groups.length > MAX_GROUPS) throw fail('unreadable', 'The list of groups kept on this device could not be read.');
      var seen = {};
      return obj.groups.map(function (g) {
        var c = clean(g);
        if (!c || typeof g.added !== 'string' || validate(c) || seen[c.host + '\n' + c.name]) throw fail('unreadable', 'The list of groups kept on this device could not be read.');
        seen[c.host + '\n' + c.name] = true;
        return { host: c.host, name: c.name, added: g.added };
      });
    }
    async function write(groups) {
      var iv = crypto.getRandomValues(new Uint8Array(12));
      var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: aad }, key, enc.encode(JSON.stringify({ v: 1, groups: groups, updated: now() }))));
      await backend.put(did, { iv: iv, ct: ct });
    }

    // Puts a group on the list. Resolves true when it was added, false when it was there already (nothing changes). A host or name that could never be
    // one is refused in the validator's words.
    function add(g) {
      return serial(async function () {
        var c = clean(g), why = c && validate(c);
        if (!c) throw fail('input', 'That is not a group.');
        if (why) throw fail('input', why);
        var groups = await read();
        if (groups.some(function (x) { return x.host === c.host && x.name === c.name; })) return false;
        if (groups.length >= MAX_GROUPS) throw fail('full', 'This device already keeps as many groups as it will.');
        groups.push({ host: c.host, name: c.name, added: now() });
        await write(groups);
        return true;
      });
    }
    // Takes a group off the list (the person left it, or does not want its keys opened). Resolves true when it was there. Keys already held stay.
    function remove(g) {
      return serial(async function () {
        var c = clean(g);
        if (!c) throw fail('input', 'That is not a group.');
        var groups = await read(), left = groups.filter(function (x) { return !(x.host === c.host && x.name === c.name); });
        if (left.length === groups.length) return false;
        if (left.length) await write(left); else await backend.del(did);
        return true;
      });
    }
    // The groups, oldest first, as plain data.
    function list() { return serial(read); }
    return { add: add, remove: remove, list: list };
  }

  var api = { create: create, memoryBackend: memoryBackend, LIMITS: { groups: MAX_GROUPS } };
  if (node) { module.exports = api; return; }
  root.keoCxListStore = api;

  // ---- the page's own wiring: the disk, and whose list it is ------------------------------------------------------------------
  var DB_NAME = 'keo-cxlist', STORE = 'records', dbPromise = null;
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
        t.onabort = t.onerror = function () { reject(t.error || new Error('The list of groups could not be written.')); };
      });
    });
  }
  var diskBackend = {
    get: function (k) { return run('readonly', function (st) { var r = st.get(k); return function () { return r.result; }; }); },
    put: function (k, rec) { return run('readwrite', function (st) { st.put({ iv: rec.iv, ct: rec.ct }, k); }); },
    del: function (k) { return run('readwrite', function (st) { st['delete'](k); }); }
  };
  // What the page knows about hosts and names, handed to the store: a host the shell would refuse to reach is not put on the list.
  function pageValidate(g) {
    var hc = root.keoHostClient;
    if (!hc) return defaultValidate(g);
    return hc.nameError(g.name) || hc.hostError(g.host);
  }
  function session() {
    var s = root.keoIdentity && root.keoIdentity.sessionWorldKey();
    if (!s) throw new Error('Sign in to keep a list of groups.');
    return s;
  }
  // Serial across calls too: two calls in flight each build their own store object, so the order of writes is kept here.
  var wire = Promise.resolve();
  function inOrder(fn) {
    var p = wire.then(function () {
      var s = session();
      return root.keoIdentity.current().then(function (cur) {
        if (!cur || cur.did !== s.did) throw new Error('The session changed.');
        return fn(create({ backend: diskBackend, key: s.key, did: s.did, validate: pageValidate }));
      });
    });
    wire = p.catch(function () {});
    return p;
  }
  root.keoCxList = {
    add: function (g) { return inOrder(function (st) { return st.add(g); }); },
    remove: function (g) { return inOrder(function (st) { return st.remove(g); }); },
    list: function () { return inOrder(function (st) { return st.list(); }); },
    // Removes the list of an identity from this device. Needs no key.
    purge: function (did) {
      if (typeof did !== 'string' || !did) return Promise.reject(new Error('The list of groups needs an identity.'));
      return wire.catch(function () {}).then(function () { return run('readwrite', function (st) { st['delete'](did); }); });
    },
    reset: function () { /* nothing is held between calls */ }
  };
})(typeof window !== 'undefined' ? window : globalThis);
