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
//   - `list`, `readCopy`, `overview`, `allow` (the Backup tab of the Settings window): the copies of ONE identity in the chosen folder, newest first (by the time in the
//     file's NAME; no file is opened to list), one of them read to be handed to the browser's downloads, and the one reading the tab draws (`overview`: the folder,
//     the last copy, how many there are, whether one is owed, whether the browser wants the OK again, whether the folder cannot be reached). `allow` asks the browser for
//     the OK to use the folder again; like `pick` it must follow a click this page itself saw. A file is listed by its name only: the reader (keo-backup.js parse) is what
//     decides whether it is a backup, and the list does not call it.
//   - `downloadCopy` and `saveFile`: a file already in the folder, or a fresh one, handed to the browser's downloads. keo cannot see where a download goes, so only the
//     time of the last one is kept (key `dl:<did>`).
//   - `adopt`: after a RESTORE (keo-restore.js), when no folder is held yet, the folder the backup was read from becomes the backup folder, and what its newest copy knew
//     is noted, so the notice says a copy is owed once the restored identity's log is longer than that copy.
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

  // o: { backend: { get(key), put(key, value) }, picker() -> a directory handle, download(name, text), names: { prefix(did), parse(name) } (keo-backup.js; only `list` and
  // `readCopy` need it) }
  function create(o) {
    var backend = o.backend, picker = o.picker, download = o.download, names = o.names;
    var LIST_MAX = 200, SCAN_MAX = 5000;
    function coded(code, msg) { var e = new Error(msg); e.code = code; return e; }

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

    // The copies of this identity in the chosen folder, newest first: { folder, count, more, copies: [{ name, at, dayOnly, bytes }] } (at most LIST_MAX copies are given, `count`
    // is how many there are; `more` says the folder held more entries than were looked at). Throws an Error with a `code`: 'none' (no folder chosen), 'needsOk' (the browser
    // wants the OK again) or 'gone' (the folder cannot be reached), and a sentence.
    async function list(did) {
      if (!names) throw new Error('The backup names are not available.');
      var rec = await held();
      if (!rec) throw coded('none', 'No backup folder is chosen.');
      var folder = plainName(rec.handle) || plainName(rec) || 'the folder';
      if (!(await writable(rec.handle))) throw coded('needsOk', 'keo needs your OK to use ' + folder + ' again.');
      var prefix = names.prefix(did), found = [], seen = 0, more = false;
      try {
        for await (var ent of rec.handle.entries()) {
          if (++seen > SCAN_MAX) { more = true; break; }
          var nm = ent[0], pn = ent[1] && ent[1].kind === 'file' ? names.parse(nm) : null;
          if (!pn || nm.indexOf(prefix) !== 0) continue;
          var size = null;
          try { size = (await ent[1].getFile()).size; } catch (e) { size = null; }
          found.push({ name: nm, at: pn.at, dayOnly: pn.dayOnly, n: pn.n, bytes: typeof size === 'number' ? size : null });
        }
      } catch (e) {
        if (e && e.name === 'NotAllowedError') throw coded('needsOk', 'keo needs your OK to use ' + folder + ' again.');
        throw coded('gone', 'keo could not reach ' + folder + ' (it may have been moved, renamed or deleted).');
      }
      found.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : b.n - a.n; });
      return { folder: folder, count: found.length, more: more, copies: found.slice(0, LIST_MAX).map(function (c) { return { name: c.name, at: c.at, dayOnly: c.dayOnly, bytes: c.bytes }; }) };
    }

    // Whether `name` is the kind of name keo gives THIS identity's copies. A name is only a name: the shell checks it before it puts a question to the person, so that a
    // world asking for another file gets a refusal and not a question about it.
    function ownName(did, name) {
      return !!names && typeof name === 'string' && validName(name) && !!names.parse(name) && name.indexOf(names.prefix(did)) === 0;
    }

    // One of this identity's copies, read from the folder: { folder, name, text }. Only a name that is one of THIS identity's (keo's own names, the identity's own start) is
    // read, so a world that asks for another file by name gets nothing.
    async function readCopy(did, name) {
      if (!names) throw new Error('The backup names are not available.');
      if (!ownName(did, name)) throw new Error('That is not one of this identity\'s backup copies.');
      var rec = await held();
      if (!rec) throw new Error('No backup folder is chosen.');
      var folder = plainName(rec.handle) || plainName(rec) || 'the folder';
      if (!(await writable(rec.handle))) throw new Error('keo needs your OK to use ' + folder + ' again.');
      var file;
      try { file = await (await rec.handle.getFileHandle(name)).getFile(); }
      catch (e) {
        if (e && e.name === 'NotFoundError') throw new Error('That copy is not in ' + folder + ' any more.');
        throw new Error('keo could not read that copy in ' + folder + ': ' + sentence(e));
      }
      if (typeof file.size === 'number' && file.size > TEXT_MAX) throw new Error('That file is too big to be a backup copy.');
      var text = await file.text();
      if (typeof text !== 'string' || !text || text.length > TEXT_MAX) throw new Error('That file is empty or too big to be a backup copy.');
      return { folder: folder, name: name, text: text };
    }

    // The browser's OK to use the folder again (after a restart). It needs a click this page saw (the page puts its own question first). Resolves to `state()`.
    async function allow() {
      var rec = await held();
      if (!rec) throw new Error('No backup folder is chosen.');
      if (!(await writable(rec.handle))) {
        var ok = false;
        try { ok = typeof rec.handle.requestPermission === 'function' && (await rec.handle.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { ok = false; }
        if (!ok) throw new Error('The browser did not let keo use ' + (plainName(rec.handle) || 'the folder') + '. Choose the folder again.');
      }
      return state();
    }

    // The time of the last download of a backup file (plain, not sealed: a time and a name, nothing of the identity).
    async function downloadOf(did) {
      try { var r = await backend.get('dl:' + String(did)); return r && typeof r.at === 'string' ? { at: r.at.slice(0, 40), name: typeof r.name === 'string' ? r.name.slice(0, 160) : null } : null; } catch (e) { return null; }
    }
    async function noteDownload(did, name) { try { await backend.put('dl:' + String(did), { at: new Date().toISOString(), name: name }); } catch (e) { /* only the note of it is missing */ } }

    // A copy already in the folder, to the browser's downloads: exactly the bytes keo saved.
    async function downloadCopy(did, name) {
      var c = await readCopy(did, name);
      await download(c.name, c.text);
      await noteDownload(did, c.name);
      return { name: c.name, folder: c.folder };
    }
    // A fresh file, made now, to the browser's downloads (no folder is needed). exporter({ did }) -> { text, name }.
    async function saveFile(did, exporter) {
      var file = await exporter({ did: did });
      await download(file.name, file.text);
      await noteDownload(did, file.name);
      return { name: file.name };
    }

    // exporter({ did }) -> { text, name, events }; mode: 'folder', 'download' or anything else (nothing is saved).
    async function afterCreate(did, mode, exporter) {
      mode = mode === 'folder' || mode === 'download' ? mode : 'skip';
      if (mode === 'skip') return { mode: 'skip', saved: false };
      try {
        var file = await exporter({ did: did });
        if (mode === 'download') { await download(file.name, file.text); await noteDownload(did, file.name); return { mode: 'download', saved: true, name: file.name }; }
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

    // What the Backup tab draws. kind: 'none' (no folder is chosen), 'needsOk' (a folder chosen earlier needs the OK again: the list is not read), 'unreachable' (the folder
    // cannot be reached), 'owed' (a copy is owed) or 'ok'. Plain words and counts only: a folder NAME, times, file names of this identity's copies and their sizes.
    async function overview(did, events) {
      var st = await state(), dl = await downloadOf(did);
      var out = { kind: 'none', folder: null, lastCopy: null, count: 0, more: false, copies: [], text: null, downloadedAt: dl ? dl.at : null };
      if (!st.folder && !st.lost) return out;
      var stat = await status(did, events);
      out.folder = st.folder || st.lost; out.lastCopy = stat.lastCopy || null; out.text = stat.text || null;
      if (st.lost) { out.kind = 'needsOk'; return out; }
      var l;
      try { l = await list(did); }
      catch (e) {
        if (e && e.code === 'needsOk') { out.kind = 'needsOk'; return out; }
        out.kind = 'unreachable'; out.text = sentence(e) + (stat.owed && stat.text ? ' ' + stat.text : '');
        return out;
      }
      out.count = l.count; out.more = l.more; out.copies = l.copies;
      if (l.copies.length) out.lastCopy = l.copies[0].at;
      out.kind = stat.owed ? 'owed' : 'ok';
      return out;
    }

    // After a restore: when no folder is held yet, `handle` (the folder the backup was read from) becomes the backup folder, and the restored identity's copy record says
    // what the file it came from knew. Resolves to the folder's name, or null when nothing was changed (a folder is already held, or this one cannot be written). Never throws.
    async function adopt(handle, did, info) {
      try {
        if (await held()) return null;
        if (!handle || handle.kind !== 'directory' || !plainName(handle) || !(await writable(handle))) return null;
        var n = info && info.events;
        if (n !== Math.floor(n) || n < 0 || n > 1e9) return null;
        await backend.put('folder', { handle: handle, name: plainName(handle), at: new Date().toISOString() });
        await backend.put(copyKey(did), { events: n, at: typeof info.at === 'string' ? info.at.slice(0, 40) : null, name: typeof info.name === 'string' ? info.name.slice(0, 160) : null, owed: false, why: null, error: null });
        return plainName(handle);
      } catch (e) { return null; }
    }

    return { state: state, pick: pick, writeCopy: writeCopy, afterCreate: afterCreate, afterChange: afterChange, copyNow: copyNow, status: status,
      list: list, readCopy: readCopy, ownName: ownName, allow: allow, overview: overview, downloadCopy: downloadCopy, saveFile: saveFile, adopt: adopt };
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
    names: { prefix: function (did) { return root.keoBackup.namePrefix(did); }, parse: function (n) { return root.keoBackup.parseName(n); } },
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
