// Node test for where a backup goes (shell/keo-backupdest.js): the chosen folder kept and reported, a copy written and read back, a name that is taken, what is said when
// the folder cannot be written, the download and skip choices, and what `afterCreate` does when it fails. No browser: the disk, the chooser and the download are stand-ins
// (a folder handle made here behaves like the browser's: getFileHandle with and without create, createWritable, getFile, queryPermission, requestPermission). What this
// does NOT show: a real folder chooser, a real handle kept in IndexedDB, a restart (tests/keo-backupdest-wire-test.js has the page).
// Usage: node keo-backupdest-test.js
const path = require('path');
const bd = require(path.join(__dirname, '..', 'shell', 'keo-backupdest.js'));
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const err = (name, msg) => { const e = new Error(msg || name); e.name = name; return e; };

// a folder as the browser gives it. `opts.perm` is what queryPermission says, `opts.request` what requestPermission turns it into, `opts.writeFails` an error the
// writer throws, `opts.gone` makes every lookup say the folder is missing, `opts.corrupt` makes what is read back differ from what was written.
function folder(name, opts) {
  opts = opts || {};
  const files = {}, calls = { writes: 0, aborts: 0, deletes: 0, requests: 0 };
  const h = {
    kind: 'directory', name, files, calls,
    queryPermission: async () => opts.perm || 'granted',
    requestPermission: async () => { calls.requests++; return opts.request || 'denied'; },
    getFileHandle: async (n, o) => {
      if (opts.gone) throw err('NotFoundError');
      if (!files[n]) { if (!(o && o.create)) throw err('NotFoundError'); files[n] = ''; }
      return {
        createWritable: async () => { let buf = ''; return {
          write: async (t) => { calls.writes++; if (opts.writeFails) throw opts.writeFails; buf += t; },
          close: async () => { files[n] = opts.corrupt ? buf + ' ' : buf; },
          abort: async () => { calls.aborts++; delete files[n]; } }; },
        getFile: async () => ({ text: async () => files[n] })
      };
    },
    removeEntry: async () => { calls.deletes++; }
  };
  return h;
}
function make(over) {
  const store = {}, downloads = [];
  const o = Object.assign({
    backend: { get: async (k) => store[k], put: async (k, v) => { store[k] = v; } },
    picker: async () => { throw err('AbortError'); },
    download: async (n, t) => { downloads.push({ name: n, text: t }); }
  }, over || {});
  const api = bd.create(o);
  // afterCreate must never throw: a throw is turned into a value here so that it fails a NAMED check instead of stopping the whole run
  const real = api.afterCreate;
  api.afterCreate = (...a) => real.apply(api, a).then((v) => v, (e) => ({ threw: String((e && e.message) || e) }));
  return { api, store, downloads };
}
const attempt = (p) => Promise.resolve(p).then((v) => v, (e) => ({ threw: String((e && e.message) || e) }));
const FILE = { name: 'keo-identity-ab12cd34-2026-12-16-214803.json', text: '{"a":1}\n', events: 3 };
const exporter = (r) => async (a) => { r.asked = a; return FILE; };

(async () => {
  // ================================================================ state and pick
  let w = make();
  ok('state: nothing chosen is { folder: null, lost: null }', JSON.stringify(await w.api.state()) === '{"folder":null,"lost":null}');
  let r = await w.api.pick().then(() => null, (e) => e);
  ok('pick: a cancelled chooser is "No folder was chosen." and keeps nothing', r && r.message === 'No folder was chosen.' && !w.store.folder, r && r.message);
  w = make({ picker: async () => { throw err('SecurityError'); } });
  r = await w.api.pick().then(() => null, (e) => e);
  ok('pick: a chooser the browser refused for want of a click is said in words', r && /asked for a click first/.test(r.message), r && r.message);
  w = make({ picker: async () => { throw err('Whatever', 'boom'); } });
  r = await w.api.pick().then(() => null, (e) => e);
  ok('pick: any other failure is said with its words and nothing is kept', r && /would not let keo use that folder: boom/.test(r.message) && !w.store.folder, r && r.message);
  for (const [label, h] of [['a file handle', { kind: 'file', name: 'x.txt' }], ['no handle', null], ['a nameless folder', { kind: 'directory', name: '' }], ['a name over 255 characters', { kind: 'directory', name: 'x'.repeat(256) }]]) {
    w = make({ picker: async () => h });
    r = await w.api.pick().then(() => null, (e) => e);
    ok('pick: ' + label + ' is not a folder keo can use, nothing kept', r && /not a folder keo can use/.test(r.message) && !w.store.folder, r && r.message);
  }
  const prompt = folder('keo-backup', { perm: 'prompt', request: 'denied' });
  w = make({ picker: async () => prompt });
  r = await w.api.pick().then(() => null, (e) => e);
  ok('pick: a folder the browser will not let keo write to is refused, nothing kept (the OK was asked once)', r && /did not let keo write/.test(r.message) && !w.store.folder && prompt.calls.requests === 1, r && r.message);
  const ask = folder('keo-backup', { perm: 'prompt', request: 'granted' });
  w = make({ picker: async () => ask });
  r = await w.api.pick().then((x) => x, (e) => e);
  ok('pick: a folder that needs the OK and gets it is taken', r && r.folder === 'keo-backup' && w.store.folder && w.store.folder.handle === ask, r);

  const f1 = folder('keo-backup');
  w = make({ picker: async () => f1 });
  r = await w.api.pick();
  ok('pick: a folder is kept, and only its name is given back', JSON.stringify(r) === '{"folder":"keo-backup"}' && w.store.folder.handle === f1 && w.store.folder.name === 'keo-backup');
  ok('state: a kept folder that can be written is named', JSON.stringify(await w.api.state()) === '{"folder":"keo-backup","lost":null}');
  ok('state: the answer holds the name and nothing else (no handle, no path)', Object.keys(await w.api.state()).sort().join() === 'folder,lost');
  const f2 = folder('other');
  await make({ picker: async () => f2 }).api.pick();
  w.store.folder = { handle: folder('keo-backup', { perm: 'prompt' }), name: 'keo-backup', at: 'x' };
  ok('state: a kept folder that needs the OK again is `lost`, not `folder`, and asking does not ask the browser for the OK', JSON.stringify(await w.api.state()) === '{"folder":null,"lost":"keo-backup"}' && w.store.folder.handle.calls.requests === 0);
  w.store.folder = { handle: { kind: 'directory', name: 'keo-backup', queryPermission: async () => { throw err('Boom'); } }, name: 'keo-backup' };
  ok('state: a handle whose permission cannot be read counts as needing the OK', JSON.stringify(await w.api.state()) === '{"folder":null,"lost":"keo-backup"}');
  w.store.folder = { handle: 'not a handle' };
  ok('state: a damaged record is read as a folder that cannot be used, not a crash', (await w.api.state()).folder === null);

  // ================================================================ writeCopy
  w = make({ picker: async () => f1 }); await w.api.pick();
  r = await w.api.writeCopy(FILE);
  ok('writeCopy: the file is written under its name and read back', r.folder === 'keo-backup' && r.name === FILE.name && f1.files[FILE.name] === FILE.text, r);
  r = await attempt(w.api.writeCopy(FILE));
  ok('writeCopy: the same name again takes -2 and the first file stays as it was', r.name === FILE.name.replace(/\.json$/, '-2.json') && f1.files[FILE.name] === FILE.text && Object.keys(f1.files).length === 2, r);
  r = await attempt(w.api.writeCopy(FILE));
  ok('writeCopy: and again -3', r.name === FILE.name.replace(/\.json$/, '-3.json'), r);
  ok('writeCopy: nothing is ever deleted', f1.calls.deletes === 0);
  const full = folder('full'); for (let i = 1; i <= 20; i++) full.files[i === 1 ? FILE.name : FILE.name.replace(/\.json$/, '-' + i + '.json')] = 'x';
  w = make({ picker: async () => full }); await w.api.pick();
  r = await w.api.writeCopy(FILE).then(() => null, (e) => e);
  ok('writeCopy: twenty names taken is refused in words and nothing is overwritten', r && /too many copies/.test(r.message) && full.files[FILE.name] === 'x', r && r.message);

  w = make();
  r = await w.api.writeCopy(FILE).then(() => null, (e) => e);
  ok('writeCopy: no folder chosen is said in words', r && r.message === 'No backup folder is chosen.', r && r.message);
  for (const [label, file] of [['a name with a slash', { name: 'a/b.json', text: 'x' }], ['a name with two dots in a row at the front', { name: '..json', text: 'x' }], ['a name that is not .json', { name: 'keo.txt', text: 'x' }], ['a name that starts with a dot', { name: '.hidden.json', text: 'x' }], ['a name of control characters', { name: 'a\u0000b.json', text: 'x' }], ['no text', { name: 'a.json', text: '' }], ['text that is not text', { name: 'a.json', text: { a: 1 } }], ['text of over four million characters', { name: 'a.json', text: 'x'.repeat(bd.TEXT_MAX + 1) }], ['nothing', null]]) {
    w = make({ picker: async () => folder('f') }); await w.api.pick();
    const before = JSON.stringify(Object.keys(w.store.folder.handle.files));
    r = await w.api.writeCopy(file).then(() => null, (e) => e);
    ok('writeCopy: ' + label + ' is refused before anything is written', r && /could not write: its name or its size/.test(r.message) && JSON.stringify(Object.keys(w.store.folder.handle.files)) === before, r && r.message);
  }
  const needs = folder('keo-backup'); w = make({ picker: async () => needs }); await w.api.pick();
  needs.queryPermission = async () => 'prompt';
  r = await w.api.writeCopy(FILE).then(() => null, (e) => e);
  ok('writeCopy: a folder that needs the OK again is said so, nothing written, the OK not asked for', r && r.message === 'keo needs your OK to write to keo-backup again.' && Object.keys(needs.files).length === 0 && needs.calls.requests === 0, r && r.message);
  const gone = folder('keo-backup'); w = make({ picker: async () => gone }); await w.api.pick();
  gone.getFileHandle = async () => { throw err('NotFoundError'); };
  gone.getFileHandle = async (n, o) => { if (o && o.create) throw err('NotFoundError'); throw err('NotFoundError'); };
  r = await w.api.writeCopy(FILE).then(() => null, (e) => e);
  ok('writeCopy: a folder that is gone is said so in words', r && /could not reach keo-backup \(it may have been moved, renamed or deleted\)/.test(r.message), r && r.message);
  const denied = folder('keo-backup', { writeFails: err('NotAllowedError') }); w = make({ picker: async () => denied }); await w.api.pick();
  r = await w.api.writeCopy(FILE).then(() => null, (e) => e);
  ok('writeCopy: a write the browser refuses says the OK is needed, and the half-written file is let go (aborted, not left)', r && /needs your OK/.test(r.message) && denied.calls.aborts === 1 && !denied.files[FILE.name], r && r.message);
  const odd = folder('keo-backup', { writeFails: err('QuotaExceededError', 'no room left') }); w = make({ picker: async () => odd }); await w.api.pick();
  r = await w.api.writeCopy(FILE).then(() => null, (e) => e);
  ok('writeCopy: any other failure carries its words', r && /could not save the backup in keo-backup: no room left/.test(r.message), r && r.message);
  const bad = folder('keo-backup', { corrupt: true }); w = make({ picker: async () => bad }); await w.api.pick();
  r = await w.api.writeCopy(FILE).then(() => null, (e) => e);
  ok('writeCopy: a file that does not read back as written is NOT reported as saved', r && /not what was written/.test(r.message), r && r.message);

  // ================================================================ afterCreate
  const ex = {};
  w = make({ picker: async () => folder('keo-backup') }); await w.api.pick();
  r = await w.api.afterCreate('did:keo:x', 'folder', exporter(ex));
  ok('afterCreate: folder mode writes the first copy and says where', r.mode === 'folder' && r.saved === true && r.folder === 'keo-backup' && r.name === FILE.name && ex.asked.did === 'did:keo:x', r);
  w = make();
  r = await w.api.afterCreate('did:keo:x', 'download', exporter(ex));
  ok('afterCreate: download mode hands the file to the download and writes no folder', r.mode === 'download' && r.saved === true && r.name === FILE.name && w.downloads.length === 1 && w.downloads[0].text === FILE.text && !w.store.folder, r);
  let asked = false;
  for (const m of ['skip', undefined, 'something', 5, null, 'FOLDER']) {
    w = make({ picker: async () => folder('keo-backup'), download: async () => { asked = true; } }); await w.api.pick();
    r = await w.api.afterCreate('did:keo:x', m, async () => { asked = true; return FILE; });
    ok('afterCreate: mode ' + JSON.stringify(m) + ' saves nothing and does not even make the file', r.mode === 'skip' && r.saved === false && !asked && Object.keys(w.store.folder.handle.files).length === 0, r);
  }
  w = make();
  r = await w.api.afterCreate('did:keo:x', 'folder', exporter(ex));
  ok('afterCreate: folder mode with no folder is a sentence, not a throw', r.saved === false && r.error === 'No backup folder is chosen.', r);
  w = make({ picker: async () => folder('keo-backup') }); await w.api.pick();
  r = await w.api.afterCreate('did:keo:x', 'folder', async () => { throw new Error('Sign in as this identity first.'); });
  ok('afterCreate: a file that cannot be made is a sentence with its words, not a throw', r.saved === false && r.error === 'Sign in as this identity first.', r);
  w = make({ download: async () => { throw new Error('downloads are blocked'); } });
  r = await w.api.afterCreate('did:keo:x', 'download', exporter(ex));
  ok('afterCreate: a download that fails is a sentence', r.saved === false && /downloads are blocked/.test(r.error), r);
  r = await make({ picker: async () => folder('f') }).api.afterCreate('did:keo:x', 'folder', async () => { throw 'plain string'; });
  ok('afterCreate: a thrown string is still a sentence', r.saved === false && r.error === 'plain string', r);
  w = make({ picker: async () => folder('keo-backup') }); await w.api.pick();
  r = await w.api.afterCreate('did:keo:x', 'folder', async () => ({ name: '../x.json', text: 'x' }));
  ok('afterCreate: a file name that is not a plain name is refused, not written', r.saved === false && /could not write/.test(r.error) && Object.keys(w.store.folder.handle.files).length === 0, r);
  r = await w.api.afterCreate('did:keo:x', 'folder', async () => ({ name: 'a.json', text: 'x'.repeat(300) + '\n' + 'y'.repeat(300) + '\r' + 'z\t'.repeat(100) }));
  ok('afterCreate: a very long error is cut to one short line (nothing multi-line reaches a window)', (await make({ picker: async () => folder('f'), download: async () => { throw new Error('a'.repeat(500) + '\nsecond line'); } }).api.afterCreate('d', 'download', exporter(ex))).error.length <= 200);

  // ================================================================ copies owed: afterChange, copyNow, status (a copy when the log grows, and Back up now)
  const DID = 'did:keo:one', COPY = 'copy:' + DID;
  const fileWith = (n, events) => ({ name: 'keo-identity-ab12cd34-2026-12-17-' + String(100000 + n).slice(1) + '.json', text: '{"n":' + n + '}\n', events });
  const exp = (file, log) => async (a) => { if (log) log.push(a); if (file instanceof Error) throw file; return file; };
  const withFolder = async (name, opts) => { const h = folder(name || 'keo-backup', opts); const x = make({ picker: async () => h }); await x.api.pick(); return Object.assign(x, { h }); };
  // a folder that needs the OK again, and gets it when asked (the permission then reads as granted, as the browser's does)
  const lostFolder = (grant) => {
    const h = folder('keo-backup', { perm: 'prompt' }); let granted = false;
    h.queryPermission = async () => (granted ? 'granted' : 'prompt');
    h.requestPermission = async () => { h.calls.requests++; if (grant) granted = true; return grant ? 'granted' : 'denied'; };
    return h;
  };

  // --- afterCreate leaves a note of how long the log was
  w = await withFolder();
  await w.api.afterCreate(DID, 'folder', exp(fileWith(1, 0)));
  ok('afterCreate: a copy in the folder is noted with the length of the log and nothing owed', w.store[COPY] && w.store[COPY].events === 0 && w.store[COPY].owed === false && w.store[COPY].name === fileWith(1, 0).name && typeof w.store[COPY].at === 'string', w.store[COPY]);
  w = await withFolder();
  await w.api.afterCreate(DID, 'folder', exp({ name: FILE.name, text: FILE.text }));
  ok('afterCreate: a file that does not say how long the log is leaves no note (status then says no copy is known)', w.store[COPY] === undefined && (await w.api.status(DID, 0)).owed === true);
  w = make(); await w.api.afterCreate(DID, 'download', exp(fileWith(1, 0)));
  ok('afterCreate: a download is not tracked (keo cannot see where it went)', w.store[COPY] === undefined);

  // --- status
  w = make();
  let st = await w.api.status(DID, 0);
  ok('status: no folder chosen means nothing is tracked and nothing is owed', JSON.stringify(st) === JSON.stringify({ tracked: false, folder: null, lost: null, owed: false, text: null, needsOk: false }), st);
  w = await withFolder();
  st = await w.api.status(DID, 2);
  ok('status: a folder but no copy of THIS identity in it is owed, in words, with no need for the OK', st.tracked && st.owed && st.text === 'Your identity has no backup copy in keo-backup yet.' && !st.needsOk && st.folder === 'keo-backup' && st.lost === null, st);
  await w.api.afterCreate(DID, 'folder', exp(fileWith(1, 2)));
  st = await w.api.status(DID, 2);
  ok('status: after a copy at the same length nothing is owed', st.tracked && !st.owed && st.text === null && !st.needsOk && st.lastEvents === 2 && typeof st.lastCopy === 'string', st);
  st = await w.api.status(DID, 3);
  ok('status: a log longer than at the last copy is owed even if nobody marked it (a growth nobody was told of)', st.owed && st.text === 'Your identity changed after your last backup copy.', st);
  st = await w.api.status(DID, 1);
  ok('status: a log SHORTER than at the last copy is not owed (an older copy of the log, nothing new)', !st.owed, st);
  st = await w.api.status('did:keo:other', 2);
  ok('status: another identity has no copy in the folder (copies are per identity)', st.owed && /no backup copy/.test(st.text));
  st = await w.api.status(DID, undefined);
  ok('status: with no length given only the mark and the missing copy count', !st.owed, st);
  for (const [label, rec] of [['a count that is text', { events: '2', owed: false }], ['a negative count', { events: -1 }], ['a fraction', { events: 1.5 }], ['a string', 'x'], ['an array', [1]], ['no count', { owed: true }]]) {
    w.store[COPY] = rec;
    st = await w.api.status(DID, 2);
    ok('status: a record that is ' + label + ' reads as no record (no copy known), not a crash', st.owed && /no backup copy/.test(st.text), st);
  }
  w.store[COPY] = { events: 2, owed: true, why: 'x'.repeat(500), error: 'e'.repeat(500), at: 'a'.repeat(100), name: 'n'.repeat(400) };
  st = await w.api.status(DID, 2);
  ok('status: a record with very long words is cut to short lines', st.owed && st.text.length < 450 && st.lastCopy.length <= 40, st.text.length);
  ok('status: the answer has exactly these members and no handle', Object.keys(st).sort().join() === 'folder,lastCopy,lastEvents,lost,needsOk,owed,text,tracked');
  const lf = lostFolder(true); w = make(); w.store.folder = { handle: lf, name: 'keo-backup' };
  w.store[COPY] = { events: 2, owed: false };
  st = await w.api.status(DID, 2);
  ok('status: a folder that needs the OK again but owes nothing says nothing is owed, and does not ask the browser', st.tracked && !st.owed && st.lost === 'keo-backup' && st.folder === null && lf.calls.requests === 0, st);
  w.store[COPY] = { events: 2, owed: true, why: 'A device was linked after your last backup copy.', error: null };
  st = await w.api.status(DID, 2);
  ok('status: owed and the browser wants the OK again is said with the OK in words and `needsOk`', st.owed && st.needsOk && st.text === 'A device was linked after your last backup copy. keo needs your OK to write to keo-backup again.', st);
  w = await withFolder(); w.store[COPY] = { events: 2, owed: true, why: 'A device was linked after your last backup copy.', error: 'keo could not reach keo-backup (it may have been moved, renamed or deleted).' };
  st = await w.api.status(DID, 2);
  ok('status: owed after a failed write carries the reason the write failed', st.owed && !st.needsOk && /linked after your last backup copy\. keo could not reach keo-backup/.test(st.text), st);

  // --- afterChange
  w = make(); let log = [];
  r = await w.api.afterChange(DID, 'A device was linked after your last backup copy.', exp(fileWith(2, 1), log));
  ok('afterChange: with no folder chosen nothing is written, nothing is owed and the file is not even made', r.tracked === false && r.saved === false && w.store[COPY] === undefined && log.length === 0, r);
  w = await withFolder(); await w.api.afterCreate(DID, 'folder', exp(fileWith(1, 0)));
  log = [];
  r = await w.api.afterChange(DID, 'A device was linked after your last backup copy.', exp(fileWith(2, 1), log));
  ok('afterChange: a growth writes a new copy beside the old one and notes the new length', r.tracked && r.saved && r.name === fileWith(2, 1).name && w.h.files[fileWith(1, 0).name] !== undefined && w.h.files[fileWith(2, 1).name] === fileWith(2, 1).text && w.store[COPY].events === 1 && w.store[COPY].owed === false && log.length === 1 && log[0].did === DID, [r, w.store[COPY]]);
  ok('afterChange: nothing is deleted and the first copy is as it was', w.h.calls.deletes === 0 && w.h.files[fileWith(1, 0).name] === fileWith(1, 0).text);
  r = await w.api.afterChange(DID, 'again', exp(fileWith(2, 1)));
  ok('afterChange: a copy with a name already in the folder takes -2 (nothing is overwritten)', r.saved && r.name === fileWith(2, 1).name.replace(/\.json$/, '-2.json') && w.h.files[fileWith(2, 1).name] === fileWith(2, 1).text);
  // the mark is made BEFORE the write: it is there while the exporter runs and while the write waits
  w = await withFolder(); await w.api.afterCreate(DID, 'folder', exp(fileWith(1, 0))); let seen = null;
  await w.api.afterChange(DID, 'A device was linked after your last backup copy.', async () => { seen = JSON.parse(JSON.stringify(w.store[COPY])); return fileWith(2, 1); });
  ok('afterChange: a copy is marked owed (with the reason) before anything is written, and the old length is kept meanwhile', seen && seen.owed === true && seen.why === 'A device was linked after your last backup copy.' && seen.events === 0 && seen.error === null, seen);
  ok('afterChange: and the mark is gone once the copy is written', w.store[COPY].owed === false && w.store[COPY].why === null);
  // a failure keeps the mark with the reason and keeps the old length
  w = await withFolder(); await w.api.afterCreate(DID, 'folder', exp(fileWith(1, 2)));
  const goodAt = w.store[COPY].at, goodName = w.store[COPY].name;
  r = await w.api.afterChange(DID, 'A device was linked after your last backup copy.', exp(new Error('Sign in as this identity first.')));
  ok('afterChange: a file that cannot be made leaves a copy owed, with the sentence, and the last good length, time and name', r.tracked && !r.saved && r.error === 'Sign in as this identity first.' && w.store[COPY].owed === true && w.store[COPY].error === 'Sign in as this identity first.' && w.store[COPY].events === 2 && w.store[COPY].at === goodAt && w.store[COPY].name === goodName && w.store[COPY].why === 'A device was linked after your last backup copy.', [r, w.store[COPY]]);
  st = await w.api.status(DID, 1);
  ok('afterChange: and status tells the person, in the reason and the sentence', st.owed && st.text === 'A device was linked after your last backup copy. Sign in as this identity first.', st);
  r = await w.api.afterChange(DID, 'A device was linked after your last backup copy.', exp(fileWith(3, 1)));
  ok('afterChange: a later success clears the owed copy', r.saved && w.store[COPY].owed === false && w.store[COPY].error === null && !(await w.api.status(DID, 1)).owed);
  // a copy that cannot be made now for a reason that stops being true (the page marks it `silent`): the reason is kept, the error is not
  w = await withFolder(); await w.api.afterCreate(DID, 'folder', exp(fileWith(1, 0)));
  const quiet = new Error('Sign in as this identity first.'); quiet.silent = true;
  r = await w.api.afterChange(DID, 'A device was linked after your last backup copy.', exp(quiet));
  st = await w.api.status(DID, 1);
  ok('afterChange: a silent failure still leaves a copy owed and says so to the caller, but keeps no error to show later', !r.saved && r.error === 'Sign in as this identity first.' && w.store[COPY].owed === true && w.store[COPY].error === null && st.owed && st.text === 'A device was linked after your last backup copy.', [r, w.store[COPY], st]);
  const loud = new Error('Sign in as this identity first.'); loud.silent = 'yes';
  await w.api.afterChange(DID, 'x', exp(loud));
  ok('afterChange: only `silent === true` counts as silent', w.store[COPY].error === 'Sign in as this identity first.');
  // the folder wants the OK again
  const lf2 = lostFolder(true); w = make(); w.store.folder = { handle: lf2, name: 'keo-backup' }; w.store[COPY] = { events: 0, at: 'earlier', name: 'old.json', owed: false, why: null, error: null };
  r = await w.api.afterChange(DID, 'A device was linked after your last backup copy.', exp(fileWith(2, 1)));
  ok('afterChange: a folder that needs the OK again is not written to and not asked: a copy is owed with the OK in words', r.tracked && !r.saved && /needs your OK to write to keo-backup again/.test(r.error) && w.store[COPY].owed === true && Object.keys(lf2.files).length === 0 && lf2.calls.requests === 0, [r, w.store[COPY]]);
  st = await w.api.status(DID, 1);
  ok('afterChange: and status asks for the OK (`needsOk`) once, not twice in the sentence', st.owed && st.needsOk && (st.text.match(/needs your OK/g) || []).length === 1, st.text);
  // a missing folder
  w = await withFolder(); w.h.getFileHandle = async () => { throw err('NotFoundError'); };
  r = await w.api.afterChange(DID, 'A device was linked after your last backup copy.', exp(fileWith(2, 1)));
  ok('afterChange: a folder that is gone leaves a copy owed with the words that say so', !r.saved && /could not reach keo-backup/.test(r.error) && w.store[COPY].owed === true && /could not reach/.test(w.store[COPY].error), r);
  // the reason
  for (const [label, why, want] of [['none', undefined, 'Your identity changed after your last backup copy.'], ['empty', '', 'Your identity changed after your last backup copy.'], ['not text', 5, 'Your identity changed after your last backup copy.']]) {
    w = await withFolder();
    await w.api.afterChange(DID, why, exp(new Error('x')));
    ok('afterChange: a reason that is ' + label + ' becomes the plain one', w.store[COPY].why === want, w.store[COPY].why);
  }
  w = await withFolder(); await w.api.afterChange(DID, 'w'.repeat(900), exp(new Error('x')));
  ok('afterChange: a very long reason is cut', w.store[COPY].why.length === 200);
  // never throws
  w = await withFolder();
  const wb = make({ picker: async () => folder('f') }); await wb.api.pick();
  const breaking = bd.create({ backend: { get: async (k) => { if (k === 'folder') return wb.store.folder; throw new Error('disk broke'); }, put: async () => { throw new Error('disk broke'); } }, picker: async () => { throw err('AbortError'); }, download: async () => {} });
  r = await attempt(breaking.afterChange(DID, 'x', exp(fileWith(2, 1))));
  ok('afterChange: a disk that fails when the note is made is a value with the words, never a throw', r && !r.threw && r.saved === false && r.tracked === false && /disk broke/.test(r.error), r);
  r = await attempt(make({ backend: { get: async () => { throw new Error('no storage'); }, put: async () => {} } }).api.afterChange(DID, 'x', exp(fileWith(2, 1))));
  ok('afterChange: a backend that cannot even be read is a value, not a throw', r && !r.threw && r.saved === false, r);
  r = await attempt(w.api.afterChange(DID, 'x', 'not a function'));
  ok('afterChange: an exporter that is not a function is a value, not a throw', r && !r.threw && r.saved === false && w.store[COPY].owed === true, r);

  // --- copyNow (Back up now)
  w = make();
  r = await attempt(w.api.copyNow(DID, exp(fileWith(1, 0)), true));
  ok('copyNow: no folder chosen is said in words and nothing is made', r.threw === 'No backup folder is chosen.' && w.store[COPY] === undefined);
  w = await withFolder(); log = [];
  await w.api.afterCreate(DID, 'folder', exp(fileWith(1, 2)));
  r = await attempt(w.api.copyNow(DID, exp(fileWith(2, 2), log), false));
  ok('copyNow: writes a copy even though nothing changed, and says which', r.folder === 'keo-backup' && r.name === fileWith(2, 2).name && r.events === 2 && w.h.files[r.name] === fileWith(2, 2).text && Object.keys(w.h.files).length === 2, r);
  r = await attempt(w.api.copyNow(DID, exp(fileWith(2, 2)), false));
  ok('copyNow: a second one at the same moment takes -2 and nothing is overwritten', r.name === fileWith(2, 2).name.replace(/\.json$/, '-2.json') && Object.keys(w.h.files).length === 3 && w.h.calls.deletes === 0, r);
  w.store[COPY] = { events: 2, owed: true, why: 'x', error: 'y' };
  await w.api.copyNow(DID, exp(fileWith(4, 3)), false);
  ok('copyNow: a copy made clears what was owed and notes the new length', w.store[COPY].owed === false && w.store[COPY].error === null && w.store[COPY].events === 3);
  r = await attempt(w.api.copyNow(DID, exp(new Error('Sign in as this identity first.')), false));
  ok('copyNow: a file that cannot be made is a thrown sentence, and marks nothing as owed', r.threw === 'Sign in as this identity first.' && w.store[COPY].owed === false);
  // the OK
  const lf3 = lostFolder(true); w = make(); w.store.folder = { handle: lf3, name: 'keo-backup' }; log = [];
  r = await attempt(w.api.copyNow(DID, exp(fileWith(2, 1), log), true));
  ok('copyNow: after the person said yes the browser is asked for the OK once and the copy is written', r.folder === 'keo-backup' && lf3.calls.requests === 1 && lf3.files[fileWith(2, 1).name] === fileWith(2, 1).text && log.length === 1, r);
  const lf4 = lostFolder(false); w = make(); w.store.folder = { handle: lf4, name: 'keo-backup' }; log = [];
  r = await attempt(w.api.copyNow(DID, exp(fileWith(2, 1), log), true));
  ok('copyNow: an OK the browser refuses is said in words, no file is made and none written', /did not let keo write to keo-backup/.test(r.threw) && Object.keys(lf4.files).length === 0 && log.length === 0 && lf4.calls.requests === 1, r);
  const lf5 = lostFolder(true); w = make(); w.store.folder = { handle: lf5, name: 'keo-backup' };
  r = await attempt(w.api.copyNow(DID, exp(fileWith(2, 1)), false));
  ok('copyNow: without the person\'s yes the OK is never asked for (a world cannot ask it)', /needs your OK to write to keo-backup again/.test(r.threw) && lf5.calls.requests === 0 && Object.keys(lf5.files).length === 0, r);
  const lf6 = lostFolder(true); lf6.requestPermission = async () => { lf6.calls.requests++; throw err('SecurityError'); };
  w = make(); w.store.folder = { handle: lf6, name: 'keo-backup' };
  r = await attempt(w.api.copyNow(DID, exp(fileWith(2, 1)), true));
  ok('copyNow: a request for the OK that throws is a sentence', /did not let keo write to keo-backup/.test(r.threw), r);


  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
