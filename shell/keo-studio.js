// What the postcard Studio keeps on THIS device: the card somebody is making, and the photos and stickers of their own they added to it, encrypted under their identity. Runs in the
// extension's own page; the sandboxed world reaches it only through the bridge ops studio.* in shell.js, which take plain data and bytes and never see the key.
//
//   IndexedDB `keo-studio`, one object store `records`: key <DID>/draft or <DID>/pic/<id> -> { iv, ct } (AES-GCM; the record's own key is the additional data, so a record cannot be
//   moved to another identity or put in another's place). What is readable without the session key: the DID, how many pictures there are, how large each record is. Nothing else.
//
// The draft is ONE card, unfinished, in the Studio's own units (percent, times, degrees), and is written over as it changes. Its shape is checked here, but not whether it could be sent:
// an unfinished card has no recipient yet, and that is keo-postcard.js's `make` to judge when it is sent. Arrays lie in the order they are drawn, the last one on top.
// A picture is checked to be a picture and nothing besides (keo-picture.js), which also means that nothing a camera wrote into the file (the place, the time) can be kept here.
// A PHOTO is the person's picture made smaller but not yet cut to a frame: the same photo may go into another frame later. A STICKER is as it will travel.
//
// Taking a picture away takes it out of the person's tray. If it is on the card, it stays on the card until it is taken off there, and is deleted when it is.
//
// The stamps a person has are, for now, the four they start with, worked out from their DID each time and not stored. Others come on cards from other people, which cannot arrive yet.
//
// Not for: cards that were sent or received, and nothing here talks to a host.
//
// Pure logic in `create` (tested in Node with the in-memory backend, tests/keo-studio-test.js); the page's own wiring (the disk and the session) is at the end and runs only in the browser.
(function (root) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var card = node ? require('./keo-postcard.js') : root.keoPostcard, pic = node ? require('./keo-picture.js') : root.keoPicture;
  var enc = new TextEncoder(), dec = new TextDecoder();

  var DIDRE = /^did:keo:[^\s\/]{1,190}$/, IDRE = /^[a-z0-9]{12}$/;
  var KEEP = { photo: 12, sticker: 12 };                            // how many of each a person can have in their tray
  var PHOTO_BYTES = 1500000, PHOTO_EDGE = 2400;                      // a photo made smaller: still sharp when it fills the front alone (1200 points wide, whatever its shape)

  // What a Studio's screen needs to know to offer only what can be kept and sent: the card format's own limits, and the ones above.
  function limits() { return Object.assign({}, card.LIMITS, { keepPhotos: KEEP.photo, keepStickers: KEEP.sticker, photoBytes: PHOTO_BYTES, photoKept: PHOTO_EDGE }); }

  function fail(msg) { var e = new Error(msg); e.name = 'StudioError'; return e; }

  // ---- the draft ------------------------------------------------------------------------------------------------------------------------------------
  function plain(v) { if (v === null || typeof v !== 'object' || Array.isArray(v)) throw fail('That is not a card the Studio can keep.'); return v; }
  function only(o, keys) {
    plain(o);
    if (Object.keys(o).length !== keys.length || !keys.every(function (k) { return Object.prototype.hasOwnProperty.call(o, k); })) throw fail('That is not a card the Studio can keep.');
    return o;
  }
  function str(v, max) { if (typeof v !== 'string' || v.length > max) throw fail('Something written on the card is too long to keep.'); return v; }
  function oneOf(v, list) { if (list.indexOf(v) < 0) throw fail('The card has something on it this keo does not know.'); return v; }
  function num(v, lo, hi) { if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw fail('Something on the card has no place on it.'); return v; }
  function items(v, least, most) { if (!Array.isArray(v) || v.length < least || v.length > most) throw fail('The card has too many or too few things on it.'); return v; }
  // { own: <picture id> } or { art: <a built-in one> }, at the start of a photo or a sticker
  function what(v, builtIn) {
    if ('own' in v) { if (typeof v.own !== 'string' || !IDRE.test(v.own)) throw fail('The card names a picture that is not one.'); return { own: v.own }; }
    return { art: oneOf(v.art, builtIn) };
  }
  // -> the draft as it is kept, a fresh object with nothing else in it, or throws.
  function cleanDraft(raw) {
    var L = card.LIMITS;
    only(raw, ['v', 'to', 'title', 'message', 'town', 'place', 'theme', 'frame', 'layout', 'gutter', 'photos', 'stickers', 'stamp', 'city', 'ink']);
    if (raw.v !== 1) throw fail('This card was made with another version of keo.');
    only(raw.to, ['name', 'webid']);
    var out = { v: 1, to: { name: str(raw.to.name, L.name), webid: str(raw.to.webid, 300) }, title: str(raw.title, L.title), message: str(raw.message, L.message), town: str(raw.town, L.town) };
    if (raw.place !== null && !(typeof raw.place === 'string' && /^[23456789CFGHJMPQRVWX]{6}00\+$/.test(raw.place))) throw fail('That is not a location a card can have.');
    out.place = raw.place;
    out.theme = oneOf(raw.theme, card.THEMES); out.frame = oneOf(raw.frame, card.FRAMES); out.layout = oneOf(raw.layout, card.LAYOUTS); out.gutter = oneOf(raw.gutter, card.GUTTERS);
    var n = card.framesIn(out.layout);
    out.photos = items(raw.photos, n || 1, n || L.scrapbook).map(function (p) {
      only(p, ['own' in plain(p) ? 'own' : 'art', 'caption', 'x', 'y', 'width', 'scale', 'rotation', 'print']);
      var o = what(p, card.PATTERNS);
      o.caption = str(p.caption, L.caption); o.x = num(p.x, 0, 100); o.y = num(p.y, 0, 100); o.width = num(p.width, 10, 100);
      o.scale = num(p.scale, 0.3, 3); o.rotation = num(p.rotation, -180, 180); o.print = oneOf(p.print, card.PRINTS);
      return o;
    });
    out.stickers = items(raw.stickers, 0, L.stickers).map(function (s) {
      only(s, ['own' in plain(s) ? 'own' : 'art', 'x', 'y', 'scale', 'rotation']);
      var o = what(s, card.STICKERS);
      o.x = num(s.x, 0, 100); o.y = num(s.y, 0, 100); o.scale = num(s.scale, 0.3, 3); o.rotation = num(s.rotation, -180, 180);
      return o;
    });
    out.stamp = oneOf(raw.stamp, card.STAMPS.map(function (s) { return s.id; }));
    out.city = str(raw.city, L.city); out.ink = oneOf(raw.ink, card.INKS);
    return out;
  }
  function picturesOn(draft) {
    var on = Object.create(null);
    if (draft) draft.photos.concat(draft.stickers).forEach(function (t) { if (t.own) on[t.own] = true; });
    return on;
  }

  // ---- a picture of the person's own ------------------------------------------------------------------------------------------------------------------
  function readPicture(role, bytes) {
    if (role !== 'photo' && role !== 'sticker') throw fail('A picture is added as a photo or as a sticker.');
    var r, max = role === 'photo' ? PHOTO_BYTES : card.LIMITS.stickerBytes, edge = role === 'photo' ? PHOTO_EDGE : card.LIMITS.stickerEdge;
    try { r = pic.read(bytes); } catch (e) { throw fail(e && e.name === 'PictureError' ? e.message : 'That is not a picture.'); }
    if (role === 'sticker' && r.mime === 'image/jpeg') throw fail('A sticker of your own has to be a webp or a png.');
    if (bytes.length > max || r.w > edge || r.h > edge) throw fail('That picture is too large to keep.');
    return r;
  }
  // head (an object) and bytes as one run of bytes to encrypt: the head's length in two bytes, the head as JSON, the bytes
  function pack(head, bytes) {
    var h = enc.encode(JSON.stringify(head)), u = new Uint8Array(2 + h.length + bytes.length);
    u[0] = h.length >> 8; u[1] = h.length & 255; u.set(h, 2); u.set(bytes, 2 + h.length);
    return u;
  }
  function unpack(u) {
    var n = (u[0] << 8) | u[1];
    return { head: JSON.parse(dec.decode(u.subarray(2, 2 + n))), bytes: u.slice(2 + n) };
  }

  function memoryBackend() {
    var m = new Map();
    return {
      all: function (prefix) { var out = []; m.forEach(function (rec, k) { if (k.indexOf(prefix) === 0) out.push({ k: k, rec: rec }); }); return Promise.resolve(out); },
      get: function (k) { return Promise.resolve(m.get(k)); },
      put: function (k, rec) { m.set(k, rec); return Promise.resolve(); },
      del: function (k) { m.delete(k); return Promise.resolve(); },
      raw: m
    };
  }

  // One identity's Studio. backend: where the records lie (above); key: the session's AES-GCM key; now(): a number that grows, for the order of the tray.
  function create(o) {
    var backend = o.backend, key = o.key, did = o.did, now = o.now || Date.now;
    if (!backend || !key || !DIDRE.test(String(did))) throw fail('The Studio needs a place to keep things, a key and an identity.');
    var DRAFT = did + '/draft', PIC = did + '/pic/';
    var chain = Promise.resolve();
    function serial(fn) { var p = chain.then(fn); chain = p.catch(function () {}); return p; }

    async function seal(at, bytes) {
      var iv = crypto.getRandomValues(new Uint8Array(12));
      return backend.put(at, { iv: iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: enc.encode('keo-studio\n' + at) }, key, bytes)) });
    }
    async function unseal(at, rec) {
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv, additionalData: enc.encode('keo-studio\n' + at) }, key, rec.ct));
    }
    // -> { draft: the draft or null, lost: whether there is one that cannot be read }
    async function readDraft() {
      var rec = await backend.get(DRAFT);
      if (!rec) return { draft: null, lost: false };
      try { return { draft: cleanDraft(JSON.parse(dec.decode(await unseal(DRAFT, rec)))), lost: false }; } catch (e) { return { draft: null, lost: true }; }
    }
    async function readPictures() {
      var out = [], lost = 0, recs = await backend.all(PIC);
      for (var i = 0; i < recs.length; i++) {
        try {
          var u = unpack(await unseal(recs[i].k, recs[i].rec)), h = u.head;
          out.push({ id: recs[i].k.slice(PIC.length), role: h.role, tray: h.tray, at: h.at, mime: h.mime, w: h.w, h: h.h, bytes: u.bytes });
        } catch (e) { lost++; }
      }
      out.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
      return { list: out, lost: lost };
    }
    function putPicture(p) { return seal(PIC + p.id, pack({ role: p.role, tray: p.tray, at: p.at, mime: p.mime, w: p.w, h: p.h }, p.bytes)); }
    // Deletes the pictures that are in no tray and not on `draft`.
    async function sweep(draft) {
      var on = picturesOn(draft), all = (await readPictures()).list;
      for (var i = 0; i < all.length; i++) if (!all[i].tray && !on[all[i].id]) await backend.del(PIC + all[i].id);
    }

    return {
      // Everything a Studio needs to open. `note` is a sentence when something that was kept cannot be read any more, else ''.
      open: function () {
        return serial(async function () {
          var d = await readDraft(), p = await readPictures();
          return {
            draft: d.draft, stamps: card.starterStamps(did), limits: limits(),
            pictures: p.list.map(function (x) { return { id: x.id, role: x.role, tray: x.tray, mime: x.mime, w: x.w, h: x.h, bytes: x.bytes }; }),
            note: d.lost ? 'The card you were making could not be opened, so this is a new one.' : p.lost ? 'A picture you had added could not be opened.' : ''
          };
        });
      },
      // The ids of the stamps the person has, in the album's order, and nothing else the Studio holds. For a screen that only draws them (the homestar's Gallery): `open` would carry every
      // photo and sticker of the person's across the bridge for it. Not for deciding what a card may carry: the card format and `cleanDraft` do that.
      stamps: function () {
        return serial(async function () { return card.starterStamps(did); });
      },
      // Keeps the card as it is now; null forgets it. Resolves true.
      save: function (draft) {
        return serial(async function () {
          if (draft === null) { await backend.del(DRAFT); await sweep(null); return true; }
          var next = cleanDraft(draft), before = picturesOn((await readDraft()).draft), on = picturesOn(next);
          await seal(DRAFT, enc.encode(JSON.stringify(next)));
          if (Object.keys(before).some(function (id) { return !on[id]; })) await sweep(next);
          return true;
        });
      },
      // Adds a picture to the person's tray of photos or of stickers. -> { id, role, tray, mime, w, h }
      add: function (role, bytes) {
        return serial(async function () {
          var r = readPicture(role, bytes), had = (await readPictures()).list.filter(function (p) { return p.role === role && p.tray; });
          if (had.length >= KEEP[role]) throw fail('You can keep ' + KEEP[role] + ' ' + role + 's of your own. Take one away to add another.');
          var id = Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return (b % 36).toString(36); }).join('');
          var last = had.length ? had[had.length - 1].at : 0;
          await putPicture({ id: id, role: role, tray: true, at: Math.max(now(), last + 1), mime: r.mime, w: r.w, h: r.h, bytes: bytes });
          return { id: id, role: role, tray: true, mime: r.mime, w: r.w, h: r.h };
        });
      },
      // Takes a picture out of the tray. -> whether the card still holds it
      remove: function (id) {
        return serial(async function () {
          if (typeof id !== 'string' || !IDRE.test(id)) throw fail('That is not one of your pictures.');
          var p = (await readPictures()).list.filter(function (x) { return x.id === id; })[0];
          if (!p) return false;
          if (!picturesOn((await readDraft()).draft)[id]) { await backend.del(PIC + id); return false; }
          p.tray = false;
          await putPicture(p);
          return true;
        });
      }
    };
  }

  var api = { create: create, memoryBackend: memoryBackend, cleanDraft: cleanDraft, KEEP: KEEP, PHOTO_BYTES: PHOTO_BYTES, PHOTO_EDGE: PHOTO_EDGE };
  if (node) { module.exports = api; return; }
  root.keoStudioStore = api;

  // ---- the page's own wiring: the disk, and whose Studio it is ------------------------------------------------------------------------------------------
  var DB_NAME = 'keo-studio', STORE = 'records', dbPromise = null;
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
        t.onabort = t.onerror = function () { reject(t.error || new Error('The Studio could not write to this device.')); };
      });
    });
  }
  function under(prefix) { return IDBKeyRange.bound(prefix, prefix + '\uffff'); }
  var diskBackend = {
    all: function (prefix) {
      return run('readonly', function (st) {
        var ks = st.getAllKeys(under(prefix)), vs = st.getAll(under(prefix));
        return function () { return ks.result.map(function (k, i) { return { k: k, rec: vs.result[i] }; }); };
      });
    },
    get: function (k) { return run('readonly', function (st) { var r = st.get(k); return function () { return r.result; }; }); },
    put: function (k, rec) { return run('readwrite', function (st) { st.put({ iv: rec.iv, ct: rec.ct }, k); }); },
    del: function (k) { return run('readwrite', function (st) { st['delete'](k); }); }
  };
  // The Studio of the signed-in identity, made for each call: it holds nothing between calls, so a session that ended leaves nothing behind.
  function withStore(fn) {
    return Promise.resolve().then(function () {
      var s = root.keoIdentity && root.keoIdentity.sessionWorldKey();
      if (!s) throw new Error('Sign in to use the Studio.');
      return root.keoIdentity.current().then(function (cur) {
        if (!cur || cur.did !== s.did) throw new Error('The session changed.');
        return fn(create({ backend: diskBackend, key: s.key, did: s.did }));
      });
    });
  }
  // Serial across calls too: two calls in flight each build their own store object, so the order of writes is kept here.
  var wire = Promise.resolve();
  function inOrder(fn) { var p = wire.then(function () { return withStore(fn); }); wire = p.catch(function () {}); return p; }
  root.keoStudio = {
    open: function () { return inOrder(function (st) { return st.open(); }); },
    stamps: function () { return inOrder(function (st) { return st.stamps(); }); },
    save: function (draft) { return inOrder(function (st) { return st.save(draft); }); },
    add: function (role, bytes) { return inOrder(function (st) { return st.add(role, bytes); }); },
    remove: function (id) { return inOrder(function (st) { return st.remove(id); }); },
    // Removes what an identity kept here from this device. Needs no key.
    purge: function (did) {
      if (typeof did !== 'string' || !did) return Promise.reject(new Error('The Studio needs an identity.'));
      return wire.catch(function () {}).then(function () { return run('readwrite', function (st) { st['delete'](under(did + '/')); }); });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
