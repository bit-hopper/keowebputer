// Where a person's identity backup goes: a folder on their own disk that they choose, kept as a browser folder handle in THIS page's storage. Runs in the extension's
// own page. The world never sees the handle or a path: the ops in shell.js give it a folder NAME (what the browser lets a page know), and the shell does every write.
//
// What it does, and what it does not.
//   - `pick`: asks the browser to show its folder chooser (it must be called from a real click in THIS page: shell.js puts its own question to the person first and calls
//     this only after a click on that question's button) and keeps the handle in IndexedDB `keo-backupdest`. The handle is not secret and is not sealed: it only says
//     where to write. It is not per identity: the folder belongs to this browser profile.
//   - `state`: the folder's name if it can be written now, else the name of one chosen earlier that needs the person's OK again (`lost`). It never asks for the OK
//     itself: a permission question needs a click, and this piece has no screen that asks it (a later piece, the Backup window, will).
//   - `writeCopy`: writes one file into the folder and reads it back to check it. It never overwrites: a name that is taken gets -2, -3 ... before the `.json`. It never
//     deletes anything.
//   - `afterCreate`: what happens when an identity has just been made: the first copy goes to the folder, or is handed to the browser's downloads, or nothing, as the
//     person chose. It never throws: a failure is a sentence in the answer, because the identity already exists by then.
// What a copy holds is keo-backup.js's business (keo-identity.js exportBackup makes the text); this file only puts text somewhere.
//
// Not shown by anything here: that a real folder chooser works from a click that came from the world frame (the shell asks first, so the click is its own), whether a
// chosen folder stays writable after a browser restart without a click (`state` reports what the browser says when asked), or anything about other browsers.
//
// The logic is in `create`, with the disk, the chooser and the download handed in, and is tested in Node (tests/keo-backupdest-test.js). The page's own wiring is at the end.
(function (root) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var NAME_MAX = 255, TAKEN_MAX = 20, TEXT_MAX = 4 * 1024 * 1024;

  function sentence(e) { return String((e && e.message) || e || 'unknown error').replace(/\s+/g, ' ').slice(0, 200); }
  function plainName(h) { return h && typeof h.name === 'string' && h.name.length > 0 && h.name.length <= NAME_MAX ? h.name : null; }
  function validName(n) { return typeof n === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.json$/.test(n); }

  // o: { backend: { get(key), put(key, value) }, picker() -> a directory handle, download(name, text), }
  function create(o) {
    var backend = o.backend, picker = o.picker, download = o.download;

    async function held() {
      var rec = await backend.get('folder');
      return rec && rec.handle && typeof rec.handle === 'object' ? rec : null;
    }
    async function writable(handle) {
      if (!handle || typeof handle.queryPermission !== 'function') return false;
      try { return (await handle.queryPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { return false; }
    }

    // { folder: <name> | null, lost: <name> | null }: `folder` only when a copy can be written now.
    async function state() {
      var rec = await held();
      if (!rec) return { folder: null, lost: null };
      var name = plainName(rec.handle) || plainName(rec) || 'a folder';
      return (await writable(rec.handle)) ? { folder: name, lost: null } : { folder: null, lost: name };
    }

    async function pick() {
      var h;
      try { h = await picker(); }
      catch (e) {
        if (e && e.name === 'AbortError') throw new Error('No folder was chosen.');
        if (e && e.name === 'SecurityError') throw new Error('The browser asked for a click first. Press the button again.');
        throw new Error('The browser would not let keo use that folder: ' + sentence(e));
      }
      if (!h || h.kind !== 'directory' || !plainName(h)) throw new Error('That is not a folder keo can use.');
      if (!(await writable(h))) {
        var asked = false;
        try { asked = typeof h.requestPermission === 'function' && (await h.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { asked = false; }
        if (!asked) throw new Error('The browser did not let keo write to that folder. Choose another one.');
      }
      await backend.put('folder', { handle: h, name: plainName(h), at: new Date().toISOString() });
      return { folder: plainName(h) };
    }

    // The name that is free in the folder: the one asked for, else -2, -3 ... before the extension.
    async function freeName(dir, name) {
      for (var i = 1; i <= TAKEN_MAX; i++) {
        var n = i === 1 ? name : name.replace(/\.json$/, '-' + i + '.json');
        try { await dir.getFileHandle(n); }
        catch (e) { if (e && e.name === 'NotFoundError') return n; throw e; }
      }
      throw new Error('There are too many copies with that name in the folder.');
    }

    // Writes `text` as `name` in the chosen folder and reads it back. Resolves to { folder, name } (the name actually used) or throws a sentence.
    async function writeCopy(file) {
      if (!file || !validName(file.name) || typeof file.text !== 'string' || !file.text || file.text.length > TEXT_MAX) throw new Error('keo made a backup it could not write: its name or its size is not usable.');
      var rec = await held();
      if (!rec) throw new Error('No backup folder is chosen.');
      var folder = plainName(rec.handle) || plainName(rec) || 'the folder';
      if (!(await writable(rec.handle))) throw new Error('keo needs your OK to write to ' + folder + ' again.');
      var used;
      try {
        used = await freeName(rec.handle, file.name);
        var fh = await rec.handle.getFileHandle(used, { create: true });
        var w = await fh.createWritable();
        try { await w.write(file.text); } catch (e) { try { await w.abort(); } catch (e2) { /* the write already failed */ } throw e; }
        await w.close();
        var back = await (await fh.getFile()).text();
        if (back !== file.text) throw new Error('what was read back from the file is not what was written');
      } catch (e) {
        if (e && e.name === 'NotFoundError') throw new Error('keo could not reach ' + folder + ' (it may have been moved, renamed or deleted).');
        if (e && e.name === 'NotAllowedError') throw new Error('keo needs your OK to write to ' + folder + ' again.');
        throw new Error('keo could not save the backup in ' + folder + ': ' + sentence(e));
      }
      return { folder: folder, name: used };
    }

    // exporter({ did }) -> { text, name }; mode: 'folder', 'download' or anything else (nothing is saved).
    async function afterCreate(did, mode, exporter) {
      mode = mode === 'folder' || mode === 'download' ? mode : 'skip';
      if (mode === 'skip') return { mode: 'skip', saved: false };
      try {
        var file = await exporter({ did: did });
        if (mode === 'download') { await download(file.name, file.text); return { mode: 'download', saved: true, name: file.name }; }
        var r = await writeCopy({ name: file.name, text: file.text });
        return { mode: 'folder', saved: true, folder: r.folder, name: r.name };
      } catch (e) {
        return { mode: mode, saved: false, error: sentence(e) };
      }
    }

    return { state: state, pick: pick, writeCopy: writeCopy, afterCreate: afterCreate };
  }

  var api = { create: create, TEXT_MAX: TEXT_MAX };
  if (node) { module.exports = api; return; }
  root.keoBackupDestMake = api;

  // ---- the page's own wiring: the disk (IndexedDB), the browser's folder chooser and its downloads --------------------------------------------------------
  var DB = 'keo-backupdest', STORE = 'kv';
  function open() {
    return new Promise(function (resolve, reject) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(STORE); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
        t.oncomplete = function () { db.close(); resolve(req && req.result); };
        t.onerror = t.onabort = function () { db.close(); reject(t.error || new Error('the folder record could not be kept')); };
      });
    });
  }
  var backend = {
    get: function (k) { return tx('readonly', function (s) { return s.get(k); }); },
    put: function (k, v) { return tx('readwrite', function (s) { return s.put(v, k); }); }
  };
  root.keoBackupDest = create({
    backend: backend,
    picker: function () {
      if (typeof root.showDirectoryPicker !== 'function') return Promise.reject(new Error('This browser cannot let keo keep a backup in a folder.'));
      return root.showDirectoryPicker({ id: 'keo-backup', mode: 'readwrite' });
    },
    download: function (name, text) {
      var url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      return Promise.resolve();
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
