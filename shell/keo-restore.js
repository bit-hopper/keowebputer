// Finding an identity backup to restore from: a folder or one file the person chooses, read with the strict reader (keo-backup.js parse), the copies it holds listed by
// identity, and one of them previewed and restored. Runs in the extension's own page. The world gets words, times and counts and OPAQUE ids, never a file's text, a
// path, a handle or an identity's DID: the texts stay in this page, under the ids, until the person restores one, goes back, or the window is closed.
//
// What it does, and what it does not.
//   - `pick('folder')` asks the browser for its folder chooser, and `pick('file')` for its file chooser (each must follow a click THIS page saw: shell.js puts its own question
//     first). The folder is read for files whose NAMES are keo's (keo-backup.js parseName); every one is read and run through the reader. A file whose name is keo's but
//     that the reader refuses is NAMED with the reader's sentence (`refused`); a file whose name is not keo's is left out without being opened. At most CANDIDATES_MAX files
//     are read. Nothing is written and no passkey is asked by this step.
//   - copies are grouped by the identity they belong to (the DID inside the file), each group's copies newest first, the groups ordered by their newest copy.
//   - `preview(id)`: what keoIdentity.backupPreview says of the file (name, dates, number of changes, the eight words to compare (a list), and a `problem` sentence when the restore would
//     be refused for a reason known from the file and this device alone), without the DID.
//   - `run(id)`: keoIdentity.importBackup on that text (ONE passkey prompt there). When it succeeds and the copy came from a FOLDER, the folder is offered to
//     backupDest.adopt, which keeps it as the backup folder only when none is held yet. The texts are let go after a success. A failure keeps them so the person can go back.
//   - nothing here deletes or writes a file in the folder (the writing is adopt's, later, by the usual copy code).
//
// Not shown by anything here: a real folder or file chooser, a folder of thousands of files (the scan is bounded, not timed), anything about other browsers.
//
// The logic is in `create`, with the choosers, the reader and the identity calls handed in, and is tested in Node (tests/keo-restore-test.js). The page's wiring is at the end.
(function (root) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var NAME_MAX = 255, SCAN_MAX = 5000, CANDIDATES_MAX = 100, TEXT_MAX = 1048576, GROUPS_MAX = 20;

  function sentence(e) { return String((e && e.message) || e || 'unknown error').replace(/\s+/g, ' ').slice(0, 300); }
  function plainName(h) { return h && typeof h.name === 'string' && h.name.length > 0 && h.name.length <= NAME_MAX ? h.name : null; }

  // o: { dirPicker() -> a directory handle, filePicker() -> a file handle, names: { parse(name) }, parse(text) -> { backup, did }, preview(text), importer(text),
  //      adopt(handle, did, { events, at, name }) -> folder name | null }
  function create(o) {
    var held = null;       // { folder: name | null, handle, items: { id: { text, did, name, label, madeAt, events, bytes } } }
    var serial = 0;

    function chooserError(e, what) {
      if (e && e.name === 'AbortError') return new Error('Nothing was chosen.');
      if (e && e.name === 'SecurityError') return new Error('The browser asked for a click first. Press the button again.');
      return new Error('The browser would not let keo use that ' + what + ': ' + sentence(e));
    }

    // From the texts read to what the world is told. `items` is what is kept, `entries` what each file made of itself.
    function shape(source, folder, file, handle, entries, refused, more) {
      held = { folder: folder, handle: handle, items: {} };
      var byDid = {}, order = [];
      entries.forEach(function (en) {
        var id = 'c' + (++serial);
        held.items[id] = { text: en.text, did: en.did, name: en.name, label: en.label, madeAt: en.madeAt, events: en.events, bytes: en.bytes, pq: en.pq === true };
        if (!byDid[en.did]) { byDid[en.did] = { label: en.label, copies: [] }; order.push(en.did); }
        byDid[en.did].copies.push({ id: id, madeAt: en.madeAt, events: en.events, bytes: en.bytes, name: en.name });
      });
      var groups = order.map(function (d) {
        var g = byDid[d];
        g.copies.sort(function (a, b) { return a.madeAt < b.madeAt ? 1 : a.madeAt > b.madeAt ? -1 : 0; });
        return g;
      }).sort(function (a, b) { return a.copies[0].madeAt < b.copies[0].madeAt ? 1 : a.copies[0].madeAt > b.copies[0].madeAt ? -1 : 0; });
      var capped = groups.length > GROUPS_MAX;
      groups = groups.slice(0, GROUPS_MAX);
      // an id of a group that was cut is no longer offered, so it is no longer kept
      var offered = {};
      groups.forEach(function (g) { g.copies.forEach(function (c) { offered[c.id] = true; }); });
      Object.keys(held.items).forEach(function (id) { if (!offered[id]) delete held.items[id]; });
      return { source: source, folder: folder, file: file, groups: groups, refused: refused, more: !!(more || capped) };
    }

    async function readOne(file, name, entries, refused) {
      if (typeof file.size === 'number' && file.size > TEXT_MAX) { refused.push({ name: name, error: 'That file is too big to be a keo identity backup.' }); return; }
      var text;
      try { text = await file.text(); } catch (e) { refused.push({ name: name, error: 'keo could not read that file: ' + sentence(e) }); return; }
      try {
        var p = await o.parse(text), b = p.backup;
        entries.push({ text: text, did: p.did, name: name, label: b.label, madeAt: b.madeAt, events: b.events.length, bytes: text.length, pq: b.v === 2 });
      } catch (e) { refused.push({ name: name, error: sentence(e) }); }
    }

    async function pick(source) {
      if (source !== 'folder' && source !== 'file') throw new Error('Choose a folder or a file.');
      held = null;
      var entries = [], refused = [];
      if (source === 'file') {
        var fh;
        try { fh = await o.filePicker(); } catch (e) { throw chooserError(e, 'file'); }
        if (!fh || fh.kind !== 'file' || typeof fh.getFile !== 'function') throw new Error('That is not a file keo can use.');
        var file = await fh.getFile(), fname = plainName(file) || plainName(fh) || 'the file';
        await readOne(file, fname, entries, refused);
        if (!entries.length) throw new Error(fname + ': ' + (refused[0] ? refused[0].error : 'That file is not a keo identity backup.'));
        return shape('file', null, fname, null, entries, [], false);
      }
      var h;
      try { h = await o.dirPicker(); } catch (e) { throw chooserError(e, 'folder'); }
      if (!h || h.kind !== 'directory' || !plainName(h)) throw new Error('That is not a folder keo can use.');
      // the OK to WRITE is asked for here, once, so that the folder can be kept as the backup folder afterwards (adopt); a refusal only means it will not be kept
      try { if (typeof h.queryPermission === 'function' && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted' && typeof h.requestPermission === 'function') await h.requestPermission({ mode: 'readwrite' }); } catch (e) { /* reading still works */ }
      var seen = 0, cand = 0, more = false;
      try {
        for await (var ent of h.entries()) {
          if (++seen > SCAN_MAX) { more = true; break; }
          var nm = ent[0];
          if (!ent[1] || ent[1].kind !== 'file' || !o.names.parse(nm)) continue;
          if (++cand > CANDIDATES_MAX) { more = true; break; }
          var f;
          try { f = await ent[1].getFile(); } catch (e) { refused.push({ name: nm, error: 'keo could not read that file: ' + sentence(e) }); continue; }
          await readOne(f, nm, entries, refused);
        }
      } catch (e) {
        if (e && e.name === 'NotAllowedError') throw new Error('The browser did not let keo look in ' + plainName(h) + '.');
        throw new Error('keo could not read ' + plainName(h) + ': ' + sentence(e));
      }
      return shape('folder', plainName(h), null, h, entries, refused.slice(0, 20), more);
    }

    function item(id) {
      var it = held && typeof id === 'string' && Object.prototype.hasOwnProperty.call(held.items, id) ? held.items[id] : null;
      if (!it) throw new Error('That backup is no longer in front of keo. Go back and choose it again.');
      return it;
    }

    // What the window shows before anything is asked of the passkey.
    async function preview(id) {
      var it = item(id), p = await o.preview(it.text);
      return { label: p.label, createdAt: p.createdAt, madeAt: p.madeAt, events: p.events, alreadyHere: !!p.alreadyHere, problem: typeof p.problem === 'string' ? p.problem : null,
        words: Array.isArray(p.words) && p.words.length === 8 && p.words.every(function (x) { return typeof x === 'string' && x.length <= 20; }) ? p.words.slice() : null, folder: held.folder || null };
    }
    // What the shell's question names (from this page's own reading of the file, never from the world).
    // `pq`: the file is that of an identity with post-quantum keys (a restore then asks the passkey twice); the shell's question says so, the world is never told
    function describe(id) { var it = item(id); return { label: it.label, madeAt: it.madeAt, events: it.events, pq: it.pq === true, folder: held.folder || null }; }

    async function run(id) {
      var it = item(id), from = held, r = await o.importer(it.text), adopted = null;
      if (from && from.handle) adopted = await o.adopt(from.handle, it.did, { events: it.events, at: it.madeAt, name: it.name });
      held = null;
      return { label: r.label || it.label, events: typeof r.events === 'number' ? r.events : null, folder: from ? from.folder || null : null, adopted: adopted };
    }

    function forget() { held = null; return true; }

    return { pick: pick, preview: preview, describe: describe, run: run, forget: forget };
  }

  var api = { create: create, TEXT_MAX: TEXT_MAX };
  if (node) { module.exports = api; return; }
  root.keoRestoreMake = api;

  // ---- the page's own wiring ---------------------------------------------------------------------------------------------------------------------------
  root.keoRestore = create({
    dirPicker: function () {
      if (typeof root.showDirectoryPicker !== 'function') return Promise.reject(new Error('This browser cannot let keo look in a folder.'));
      return root.showDirectoryPicker({ id: 'keo-backup', mode: 'readwrite' });
    },
    filePicker: function () {
      if (typeof root.showOpenFilePicker !== 'function') return Promise.reject(new Error('This browser cannot let keo open a file you choose.'));
      return root.showOpenFilePicker({ id: 'keo-restore-file', multiple: false, types: [{ description: 'keo identity backup', accept: { 'application/json': ['.json'] } }] }).then(function (a) { return a[0]; });
    },
    names: { parse: function (n) { return root.keoBackup.parseName(n); } },
    parse: function (t) { return root.keoBackup.parse(t); },
    preview: function (t) { return root.keoIdentity.backupPreview({ text: t }); },
    importer: function (t) { return root.keoIdentity.importBackup({ text: t }); },
    adopt: function (h, did, info) { return root.keoBackupDest.adopt(h, did, info); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
