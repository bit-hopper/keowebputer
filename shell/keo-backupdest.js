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
//   - what is remembered per identity (key `copy:<did>`, plain, not sealed: a count and a flag, nothing of the identity): how many events its log held when the last copy
//     went to the folder, and whether a copy is OWED. A copy is made when the log grows (`afterChange`, called by the page's own code, never by a timer) and when the
//     person presses Back up now (`copyNow`). A copy that could not be written leaves `owed` set with the reason, and `status` says so until one is written: a copy
//     owed is never dropped silently. A copy made by download is not tracked (keo cannot see where it went), so nothing is ever owed for it.
//   - nothing here deletes a copy, and nothing here writes on a clock.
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

    // What is kept per identity. `did` is only ever a key here (the page's own DIDs); a record that is not of this shape reads as no record.
    function copyKey(did) { return 'copy:' + String(did); }
    function cleanCopy(r) {
      if (!r || typeof r !== 'object') return null;
      var n = r.events;
      if (n !== Math.floor(n) || n < 0 || n > 1e9) return null;   // a count that is not a whole number (text, a fraction, nothing) is never equal to its floor
      return { events: n, at: typeof r.at === 'string' ? r.at.slice(0, 40) : null, name: typeof r.name === 'string' ? r.name.slice(0, 160) : null,
        owed: r.owed === true, why: typeof r.why === 'string' ? r.why.slice(0, 200) : null, error: typeof r.error === 'string' ? r.error.slice(0, 200) : null };
    }
    async function copyOf(did) { try { return cleanCopy(await backend.get(copyKey(did))); } catch (e) { return null; } }
    function eventsOf(file) { return typeof file.events === 'number' ? file.events : null; }

    // The folder took a copy: remember how long the log was, and that nothing is owed.
    async function noted(did, file, r) {
      var n = eventsOf(file);
      if (n === null) return;
      await backend.put(copyKey(did), { events: n, at: new Date().toISOString(), name: r.name, owed: false, why: null, error: null });
    }

    // exporter({ did }) -> { text, name, events }; mode: 'folder', 'download' or anything else (nothing is saved).
    async function afterCreate(did, mode, exporter) {
      mode = mode === 'folder' || mode === 'download' ? mode : 'skip';
      if (mode === 'skip') return { mode: 'skip', saved: false };
      try {
        var file = await exporter({ did: did });
        if (mode === 'download') { await download(file.name, file.text); return { mode: 'download', saved: true, name: file.name }; }
        var r = await writeCopy({ name: file.name, text: file.text });
        try { await noted(did, file, r); } catch (e) { /* the copy is written; only the note of it is missing, and status then says no copy is known */ }
        return { mode: 'folder', saved: true, folder: r.folder, name: r.name };
      } catch (e) {
        return { mode: mode, saved: false, error: sentence(e) };
      }
    }

    // The identity's log has just grown (`why` is the page's own sentence, e.g. 'A device was linked after your last copy.'). When a folder is chosen: mark a copy as owed
    // FIRST (so nothing is lost if the write never finishes), then try to write it; success clears the mark, a failure keeps it with the reason. With no folder chosen
    // there is nowhere to write and nothing is owed. Never throws.
    async function afterChange(did, why, exporter) {
      try {
        var st = await state();
        if (!st.folder && !st.lost) return { tracked: false, saved: false };
        var before = await copyOf(did);
        var base = { events: before ? before.events : 0, at: before ? before.at : null, name: before ? before.name : null };
        var reason = typeof why === 'string' && why ? why.slice(0, 200) : 'Your identity changed after your last backup copy.';
        await backend.put(copyKey(did), Object.assign({}, base, { owed: true, why: reason, error: null }));
        try {
          var file = await exporter({ did: did });
          var r = await writeCopy({ name: file.name, text: file.text });
          await noted(did, file, r);
          return { tracked: true, saved: true, folder: r.folder, name: r.name };
        } catch (e) {
          var msg = sentence(e);
          // `silent`: the page's own words that the copy could not be made NOW for a reason that will not be true later (nobody signed in): the reason stays, the error is not kept
          try { await backend.put(copyKey(did), Object.assign({}, base, { owed: true, why: reason, error: e && e.silent === true ? null : msg })); } catch (e2) { /* the mark made above stays */ }
          return { tracked: true, saved: false, error: msg };
        }
      } catch (e) {
        return { tracked: false, saved: false, error: sentence(e) };
      }
    }

    // Back up now, asked for by the person (the page puts its own question first; `allow` says the person has just said yes to it, which is the click the browser wants
    // before it lets a folder be written again). Writes a copy even if nothing changed. Throws a sentence; nothing is marked as owed by a failure here.
    async function copyNow(did, exporter, allow) {
      var rec = await held();
      if (!rec) throw new Error('No backup folder is chosen.');
      if (allow && !(await writable(rec.handle))) {
        var ok = false;
        try { ok = typeof rec.handle.requestPermission === 'function' && (await rec.handle.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { ok = false; }
        if (!ok) throw new Error('The browser did not let keo write to ' + (plainName(rec.handle) || 'the folder') + '. Choose the folder again.');
      }
      var file = await exporter({ did: did });
      var r = await writeCopy({ name: file.name, text: file.text });
      try { await noted(did, file, r); } catch (e) { /* see afterCreate */ }
      return { folder: r.folder, name: r.name, events: eventsOf(file) };
    }

    // What the person is told about this identity's copies, for the notice and the Backup window. `events` is how many events the log holds now.
    // { tracked, folder, lost, owed, text, needsOk }: `tracked` false when no folder is chosen (nothing to be owed). `owed` is true when a copy was marked owed, when
    // the log is longer than it was at the last copy (a growth nobody was told of), or when this identity has no copy in the folder at all.
    async function status(did, events) {
      var st = await state();
      if (!st.folder && !st.lost) return { tracked: false, folder: null, lost: null, owed: false, text: null, needsOk: false };
      var name = st.folder || st.lost, rec = await copyOf(did), why = null;
      if (!rec) why = 'Your identity has no backup copy in ' + name + ' yet.';
      else if (rec.owed) why = rec.why || 'Your identity changed after your last backup copy.';
      else if (typeof events === 'number' && events > rec.events) why = 'Your identity changed after your last backup copy.';
      var text = why;
      if (why && st.lost) text = why + ' keo needs your OK to write to ' + name + ' again.';
      else if (why && rec && rec.error) text = why + ' ' + rec.error;
      return { tracked: true, folder: st.folder, lost: st.lost, owed: !!why, text: text, needsOk: !!(why && st.lost), lastCopy: rec ? rec.at : null, lastEvents: rec ? rec.events : null };
    }

    return { state: state, pick: pick, writeCopy: writeCopy, afterCreate: afterCreate, afterChange: afterChange, copyNow: copyNow, status: status };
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
