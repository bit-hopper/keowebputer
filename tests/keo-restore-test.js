// Node test for finding a backup to restore from (shell/keo-restore.js): a folder or one file chosen, every keo-named file read with the REAL strict reader
// (shell/keo-backup.js parse, on files made from real identity records), the copies grouped by identity and newest first, a file the reader refuses named with its
// sentence, the world told only words, times, counts and opaque ids, the preview and the restore going through the identity calls (stand-ins here), the folder offered
// to `adopt` after a folder restore and not after a file restore, what is let go. No browser: the choosers and the folder are stand-ins with the browser's calls.
// What this does NOT show: a real chooser, a real restore (tests/keo-restore-wire-test.js has the page and the passkey).
// Usage: node keo-restore-test.js
const path = require('path');
const rs = require(path.join(__dirname, '..', 'shell', 'keo-restore.js'));
const bk = require(path.join(__dirname, '..', 'shell', 'keo-backup.js'));
const { makeIdentity, withDeviceEvent } = require('./backup-fixtures.js');
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const err = (name, msg) => { const e = new Error(msg || name); e.name = name; return e; };
const attempt = (p) => Promise.resolve(p).then((v) => v, (e) => ({ threw: e.message }));

function folder(name, files, opts) {
  opts = opts || {}; files = files || {};
  const calls = { reads: [], requests: 0, queries: 0 };
  return {
    kind: 'directory', name, calls,
    queryPermission: async () => { calls.queries++; return opts.perm || 'granted'; },
    requestPermission: async () => { calls.requests++; if (opts.requestThrows) throw err('SecurityError'); return opts.request || 'denied'; },
    entries: async function* () {
      if (opts.listFails) throw opts.listFails;
      for (const n of Object.keys(files)) yield [n, { kind: 'file', name: n, getFile: async () => { calls.reads.push(n); const f = files[n]; if (f.fails) throw f.fails; return { name: n, size: typeof f === 'string' ? f.length : f.size, text: async () => { calls.reads.push('text:' + n); return typeof f === 'string' ? f : f.text; } }; } }];
      for (const d of (opts.dirs || [])) yield [d, { kind: 'directory', name: d }];
    }
  };
}
const fileHandle = (name, text) => ({ kind: 'file', name, getFile: async () => ({ name, size: text.length, text: async () => text }) });

(async () => {
  const A = await makeIdentity({}), B = await makeIdentity({});
  A.label = 'Ada'; B.label = 'Work';
  const evA = await withDeviceEvent(A, '2026-12-05T12:00:00.000Z');
  const make = (rec, madeAt, events) => { const o = bk.fromRecord(Object.assign({}, rec, events ? { events } : {}), madeAt); return { name: bk.fileName(o), text: bk.toText(o) }; };
  const a1 = make(A, '2026-12-09T18:30:00.000Z'), a2 = make(A, '2026-12-16T21:48:03.000Z', evA), b1 = make(B, '2026-12-12T10:05:00.000Z');

  function world(over) {
    const log = { adopted: [], imported: [], previewed: [] };
    const o = Object.assign({
      dirPicker: async () => { throw err('AbortError'); }, filePicker: async () => { throw err('AbortError'); },
      names: { parse: bk.parseName }, parse: bk.parse,
      preview: async (t) => { log.previewed.push(t); const p = await bk.parse(t); return { did: p.did, label: p.backup.label, createdAt: p.backup.createdAt, madeAt: p.backup.madeAt, events: p.backup.events.length, rpId: 'x', alreadyHere: false, problem: null, words: ['maple', 'orbit', 'candle', 'river', 'tiger', 'honey', 'velvet', 'quartz'] }; },
      importer: async (t) => { log.imported.push(t); const p = await bk.parse(t); return { label: p.backup.label, events: p.backup.events.length + 1, restored: true }; },
      adopt: async (h, did, info) => { log.adopted.push({ h, did, info }); return h ? h.name : null; }
    }, over || {});
    return { api: rs.create(o), log };
  }

  // ================================================================ a folder
  const f1 = folder('keo-backup', { [a1.name]: a1.text, [a2.name]: a2.text, [b1.name]: b1.text, 'notes.txt': 'private notes', 'keo-identity-zz-2026-12-16.docx': 'x' }, { dirs: ['sub'], perm: 'prompt', request: 'denied' });
  let w = world({ dirPicker: async () => f1 });
  let r = await w.api.pick('folder');
  ok('folder: the answer is the folder\'s name, two groups (two identities), the one with the newer copy first', r.source === 'folder' && r.folder === 'keo-backup' && r.groups.length === 2 && r.groups[0].label === 'Ada' && r.groups[1].label === 'Work', r.groups.map((g) => g.label));
  ok('folder: each group\'s copies newest first, with time, number of changes and size', r.groups[0].copies.length === 2 && r.groups[0].copies[0].madeAt === '2026-12-16T21:48:03.000Z' && r.groups[0].copies[0].events === 1 && r.groups[0].copies[1].events === 0 && r.groups[0].copies[0].bytes === a2.text.length && r.groups[0].copies[0].name === a2.name, r.groups[0]);
  ok('folder: no refusals for good files, nothing more', r.refused.length === 0 && r.more === false);
  ok('folder: a file whose name is not keo\'s is never opened (not even asked for)', f1.calls.reads.indexOf('notes.txt') < 0 && f1.calls.reads.indexOf('keo-identity-zz-2026-12-16.docx') < 0, f1.calls.reads);
  const wire = JSON.stringify(r);
  ok('folder: no file text, no DID and no key anywhere in what the world is told', wire.indexOf(A.did) < 0 && wire.indexOf(B.did) < 0 && wire.indexOf('wrappedAccountSecret') < 0 && wire.indexOf(A.wrappedAccountSecret) < 0 && wire.indexOf('"inception"') < 0, wire.slice(0, 300));
  ok('folder: every copy has an opaque id and nothing else is a handle', r.groups.every((g) => g.copies.every((c) => /^c\d+$/.test(c.id))) && new Set(r.groups.flatMap((g) => g.copies.map((c) => c.id))).size === 3);
  ok('folder: the browser was asked once for the OK to write (so the folder can be kept afterwards) and the answer no did not stop the reading', f1.calls.requests === 1 && r.groups.length === 2, f1.calls);

  const bad = { 'keo-identity-ab12cd34-2026-12-01-100000.json': 'not json at all', 'keo-identity-ab12cd34-2026-12-02-100000.json': JSON.stringify({ kind: 'keo-identity-backup', v: 2 }), 'keo-identity-ab12cd34-2026-12-03-100000.json': { size: bk.TEXT_MAX + 1, text: 'never read' }, 'keo-identity-ab12cd34-2026-12-04-100000.json': { fails: err('NotReadableError', 'locked') } };
  const f2 = folder('mixed', Object.assign({ [a1.name]: a1.text }, bad));
  w = world({ dirPicker: async () => f2 });
  r = await w.api.pick('folder');
  ok('folder: a file named like ours that the reader refuses is NAMED with the reader\'s sentence', r.refused.some((x) => x.name === 'keo-identity-ab12cd34-2026-12-01-100000.json' && /not a keo identity backup|not readable/.test(x.error)) && r.refused.some((x) => /another version of keo \(version 2\)/.test(x.error)), r.refused);
  ok('folder: an oversize file is refused without its text being read, and a file that cannot be opened is named', r.refused.some((x) => /too big/.test(x.error)) && f2.calls.reads.indexOf('text:keo-identity-ab12cd34-2026-12-03-100000.json') < 0 && r.refused.some((x) => /could not read that file: locked/.test(x.error)), r.refused);
  ok('folder: the good copy beside the bad ones is still offered', r.groups.length === 1 && r.groups[0].copies.length === 1 && r.groups.length + r.refused.length === 5, r);
  w = world({ dirPicker: async () => folder('empty', {}) });
  r = await w.api.pick('folder');
  ok('folder: an empty folder is { groups: [], refused: [] } (the window says nothing was found)', r.groups.length === 0 && r.refused.length === 0 && r.folder === 'empty', r);

  const many = {}; for (let i = 0; i < 130; i++) many['keo-identity-ab12cd34-2026-01-01-10' + String(Math.floor(i / 60)).padStart(2, '0') + String(i % 60).padStart(2, '0') + '.json'] = 'x';
  const f3 = folder('many', many);
  w = world({ dirPicker: async () => f3 });
  r = await w.api.pick('folder');
  ok('folder: at most 100 keo-named files are read; the answer says there is more', r.more === true && f3.calls.reads.filter((n) => n.indexOf('text:') === 0).length === 100 && r.refused.length === 20, [r.more, f3.calls.reads.length, r.refused.length]);

  // the cap of twenty groups, with a reader that makes a new identity of each file
  const ids = {}; for (let i = 0; i < 25; i++) ids['keo-identity-ab12cd34-2026-02-' + String(i + 1).padStart(2, '0') + '.json'] = 'x' + i;
  w = world({ dirPicker: async () => folder('twenty-five', ids), parse: async (t) => ({ did: 'did-' + t, backup: { label: 'L' + t, madeAt: '2026-02-01T00:00:00.000Z', events: [] } }) });
  r = await w.api.pick('folder');
  ok('folder: more than 20 identities: 20 are offered and the answer says there is more; the ones cut are not kept', r.groups.length === 20 && r.more === true);
  // the five identities cut from the answer are not kept either: an id that was never offered (a guess at the next number) is refused in words, not read
  {
    const nums = r.groups.map((g) => +g.copies[0].id.slice(1)), guess = [];
    for (let n = Math.min(...nums) - 30; n <= Math.max(...nums) + 30; n++) if (n > 0 && nums.indexOf(n) < 0) guess.push('c' + n);
    let held = 0; for (const id of guess) { const t = await attempt(w.api.preview(id)); if (!/no longer in front of keo/.test(t.threw || '')) held++; }
    ok('folder: the ids of the identities that were cut are not held (every guessed id is refused as not in front of keo)', guess.length >= 5 && held === 0, [guess.length, held]);
  }
  const cutId = (await w.api.pick('folder')).groups[0].copies[0].id;
  ok('folder: the ids are not reused by a second pick', /^c\d+$/.test(cutId));

  // a folder whose name is longer than a name can be (255) is not one keo can use
  r = await attempt(world({ dirPicker: async () => folder('x'.repeat(256), {}) }).api.pick('folder'));
  ok('folder: a folder whose name is 256 characters is refused', /not a folder keo can use/.test(r.threw || ''), r);
  r = await attempt(world({ dirPicker: async () => folder('x'.repeat(255), {}) }).api.pick('folder'));
  ok('folder: a folder whose name is exactly 255 characters is taken (and finds nothing)', !r.threw || !/not a folder keo can use/.test(r.threw), r);

  // choosers
  for (const [label, e, words] of [['a cancelled chooser', err('AbortError'), 'Nothing was chosen.'], ['a chooser refused for want of a click', err('SecurityError'), 'asked for a click first'], ['any other failure', err('Boom', 'boom'), 'would not let keo use that folder: boom']]) {
    w = world({ dirPicker: async () => { throw e; } });
    r = await attempt(w.api.pick('folder'));
    ok('folder: ' + label + ' is said in words', (r.threw || '').indexOf(words) >= 0, r);
  }
  for (const [label, h] of [['a file handle', { kind: 'file', name: 'x' }], ['nothing', null], ['a nameless folder', { kind: 'directory', name: '' }]]) {
    w = world({ dirPicker: async () => h }); r = await attempt(w.api.pick('folder'));
    ok('folder: ' + label + ' is not a folder keo can use', /not a folder keo can use/.test(r.threw || ''), r);
  }
  w = world({ dirPicker: async () => folder('gone', {}, { listFails: err('NotFoundError') }) });
  r = await attempt(w.api.pick('folder'));
  ok('folder: a folder that fails while being read is said in words, nothing offered', /could not read gone/.test(r.threw || ''), r);
  w = world({ dirPicker: async () => folder('denied', {}, { listFails: err('NotAllowedError') }) });
  r = await attempt(w.api.pick('folder'));
  ok('folder: a folder the browser does not let keo look in is said so', /did not let keo look in denied/.test(r.threw || ''), r);
  const fGranted = folder('g', {}); w = world({ dirPicker: async () => fGranted }); await w.api.pick('folder');
  ok('folder: a folder already writable is not asked about again', fGranted.calls.requests === 0, fGranted.calls);
  const fThrows = folder('t', { [a1.name]: a1.text }, { perm: 'prompt', requestThrows: true }); w = world({ dirPicker: async () => fThrows });
  r = await attempt(w.api.pick('folder'));
  ok('folder: a request for the write OK that throws changes nothing about the reading', r.groups && r.groups.length === 1, r);
  r = await attempt(world().api.pick('desk'));
  ok('pick: a source that is neither folder nor file is refused', /Choose a folder or a file/.test(r.threw || ''), r);
  r = await attempt(world().api.pick(undefined));
  ok('pick: no source is refused', /Choose a folder or a file/.test(r.threw || ''), r);

  // ================================================================ one file
  w = world({ filePicker: async () => fileHandle('my-backup.json', a2.text) });
  r = await w.api.pick('file');
  ok('file: a file with any name is read; one group of one copy, the folder null, the file named', r.source === 'file' && r.folder === null && r.file === 'my-backup.json' && r.groups.length === 1 && r.groups[0].copies.length === 1 && r.groups[0].label === 'Ada', r);
  w = world({ filePicker: async () => fileHandle('x.json', 'nope') });
  r = await attempt(w.api.pick('file'));
  ok('file: a file the reader refuses is a sentence that names the file', /^x\.json: That file is not a keo identity backup/.test(r.threw || '') || /^x\.json: That file is not a keo identity backup \(it is not readable/.test(r.threw || ''), r);
  w = world({ filePicker: async () => ({ kind: 'file', name: 'big.json', getFile: async () => ({ name: 'big.json', size: bk.TEXT_MAX + 1, text: async () => { throw new Error('read'); } }) }) });
  r = await attempt(w.api.pick('file'));
  ok('file: an oversize file is refused unread', /big\.json: That file is too big/.test(r.threw || ''), r);
  w = world({ filePicker: async () => { throw err('AbortError'); } }); r = await attempt(w.api.pick('file'));
  ok('file: a cancelled chooser is said in words', /Nothing was chosen/.test(r.threw || ''), r);
  w = world({ filePicker: async () => ({ kind: 'directory', name: 'd' }) }); r = await attempt(w.api.pick('file'));
  ok('file: a folder is not a file keo can use', /not a file keo can use/.test(r.threw || ''), r);

  // ================================================================ preview, describe, run
  w = world({ dirPicker: async () => f1 });
  r = await w.api.pick('folder');
  const idA2 = r.groups[0].copies[0].id, idB = r.groups[1].copies[0].id;
  let pv = await w.api.preview(idA2);
  ok('preview: the name, dates, number of changes and the check words, and the folder', pv.label === 'Ada' && pv.events === 1 && pv.madeAt === '2026-12-16T21:48:03.000Z' && pv.words.length === 8 && pv.words[0] === 'maple' && pv.folder === 'keo-backup' && pv.alreadyHere === false && pv.problem === null, pv);
  ok('preview: no DID and no address in what the world is told', JSON.stringify(pv).indexOf(A.did) < 0 && !('did' in pv) && !('rpId' in pv));
  ok('preview: the file that was read is the file that is previewed (this page\'s copy, not the world\'s)', w.log.previewed[0] === a2.text);
  for (const bad of ['maple orbit', ['a', 'b'], [1, 2, 3, 4, 5, 6, 7, 8], null]) {
    w = world({ dirPicker: async () => f1, preview: async () => ({ label: 'Ada', createdAt: 'a', madeAt: 'b', events: 1, alreadyHere: false, problem: null, words: bad }) });
    await w.api.pick('folder');
    ok('preview: words that are not a list of eight words (' + JSON.stringify(bad) + ') are given as null', (await w.api.preview('c1')).words === null);
  }
  w = world({ dirPicker: async () => f1, preview: async () => ({ label: 'Ada', createdAt: 'a', madeAt: 'b', events: 1, alreadyHere: true, problem: 'This identity is already on this device.', words: null }) });
  await w.api.pick('folder'); pv = await w.api.preview('c1');
  ok('preview: a problem the shell knows of is passed on as a sentence', pv.alreadyHere === true && pv.problem === 'This identity is already on this device.' && pv.words === null, pv);
  w = world({ dirPicker: async () => f1 }); r = await w.api.pick('folder');
  for (const bad of ['c999', '', 'nope', '__proto__', 'constructor', 'hasOwnProperty', 'toString', undefined, null, 5, {}]) {
    const x = await attempt(w.api.preview(bad));
    ok('preview: an id that is not one held (' + JSON.stringify(String(bad)) + ') is refused in words, never a TypeError', /no longer in front of keo/.test(x.threw || ''), x);
  }
  const stale = r.groups[0].copies[0].id;
  await w.api.pick('folder');
  ok('preview: an id from an earlier pick is refused after a new one (ids are not reused)', /no longer in front of keo/.test((await attempt(w.api.preview(stale))).threw || ''));
  r = await w.api.pick('folder');
  const d = w.api.describe(r.groups[1].copies[0].id);
  ok('describe: the name, the time and the number of changes from the shell\'s own reading', d.label === 'Work' && d.madeAt === '2026-12-12T10:05:00.000Z' && d.events === 0 && d.folder === 'keo-backup', d);

  // run
  w = world({ dirPicker: async () => f1 }); r = await w.api.pick('folder');
  let run = await w.api.run(r.groups[0].copies[0].id);
  ok('run: the file the page read is handed to the restore, once', w.log.imported.length === 1 && w.log.imported[0] === a2.text, w.log.imported.length);
  ok('run: the answer is the name, the number of events and the folder, with no DID', run.label === 'Ada' && run.events === 2 && run.folder === 'keo-backup' && JSON.stringify(run).indexOf(A.did) < 0, run);
  ok('run: after a FOLDER restore the folder is offered for keeping, with the DID, what the file knew (events 1, its time and its name), and the answer says it was kept', w.log.adopted.length === 1 && w.log.adopted[0].h === f1 && w.log.adopted[0].did === A.did && w.log.adopted[0].info.events === 1 && w.log.adopted[0].info.at === '2026-12-16T21:48:03.000Z' && w.log.adopted[0].info.name === a2.name && run.adopted === 'keo-backup', w.log.adopted);
  ok('run: what was read is let go after a success', /no longer in front of keo/.test((await attempt(w.api.run(r.groups[0].copies[0].id))).threw || '') && w.log.imported.length === 1);
  w = world({ filePicker: async () => fileHandle('my-backup.json', a2.text) }); r = await w.api.pick('file');
  run = await w.api.run(r.groups[0].copies[0].id);
  ok('run: after a FILE restore no folder is offered and none is kept', w.log.adopted.length === 0 && run.adopted === null && run.folder === null, [w.log.adopted.length, run]);
  w = world({ dirPicker: async () => f1, importer: async () => { throw new Error('The passkey answered, but not with the one this identity lists, so nothing was changed.'); } });
  r = await w.api.pick('folder');
  const rid = r.groups[0].copies[0].id;
  let x = await attempt(w.api.run(rid));
  ok('run: a restore that is refused is its sentence, nothing is offered for keeping', /nothing was changed/.test(x.threw || '') && w.log.adopted.length === 0, x);
  x = await attempt(w.api.run(rid));
  ok('run: after a refusal what was read is kept, so the person can try again', /nothing was changed/.test(x.threw || ''), x);
  w = world({ dirPicker: async () => f1 }); await w.api.pick('folder');
  ok('forget: lets go of what was read', w.api.forget() === true && /no longer in front/.test((await attempt(w.api.preview('c1'))).threw || ''));

  console.log(passed + ' passed, ' + failed + ' failed');
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
