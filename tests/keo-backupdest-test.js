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
const FILE = { name: 'keo-identity-ab12cd34-2026-12-16-214803.json', text: '{"a":1}\n' };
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

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
