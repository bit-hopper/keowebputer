// Node test for what the Backup tab of the Settings window needs from the shell (shell/keo-backupdest.js list, readCopy, allow, overview, downloadCopy, saveFile, adopt, and
// shell/keo-backup.js namePrefix and parseName): the copies of ONE identity in the chosen folder, newest first, read by their NAMES; one of them read for a download and
// refused for any other file; the browser's OK asked again only on request; the one reading the tab draws; what is noted of a download; the folder a restore keeps.
// No browser: the folder is a stand-in with the same calls as the browser's handle (entries, getFileHandle, getFile, queryPermission, requestPermission). Real identity
// records and real file names come from tests/backup-fixtures.js and keo-backup.js. What this does NOT show: a real folder, a real listing of one, a restart
// (tests/keo-backuptab-wire-test.js has the page).
// Usage: node keo-backuptab-test.js
const path = require('path');
const bd = require(path.join(__dirname, '..', 'shell', 'keo-backupdest.js'));
const bk = require(path.join(__dirname, '..', 'shell', 'keo-backup.js'));
const { makeIdentity } = require('./backup-fixtures.js');
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const err = (name, msg) => { const e = new Error(msg || name); e.name = name; return e; };
const attempt = (p) => Promise.resolve(p).then((v) => v, (e) => ({ threw: e.message, code: e.code }));

// a folder as the browser gives it, holding `files` (name -> text, or { text, size, getFileFails }) and `dirs` (names of sub-folders). opts: perm, request, listFails (an error
// the listing throws), entriesCalls counted.
function folder(name, files, opts) {
  opts = opts || {}; files = files || {};
  const calls = { requests: 0, entries: 0, reads: 0 };
  const rec = (n) => typeof files[n] === 'string' ? { text: files[n], size: files[n].length } : files[n];
  return {
    kind: 'directory', name, files, calls,
    queryPermission: async () => opts.perm || 'granted',
    requestPermission: async () => { calls.requests++; return opts.request || 'denied'; },
    entries: async function* () {
      calls.entries++;
      if (opts.listFails) throw opts.listFails;
      for (const n of Object.keys(files)) yield [n, { kind: 'file', name: n, getFile: async () => { const r = rec(n); if (r.getFileFails) throw r.getFileFails; return { size: r.size, text: async () => r.text }; } }];
      for (const d of (opts.dirs || [])) yield [d, { kind: 'directory', name: d }];
    },
    getFileHandle: async (n) => {
      if (!(n in files)) throw err('NotFoundError');
      return { kind: 'file', getFile: async () => { calls.reads++; const r = rec(n); return { size: r.size, text: async () => r.text }; } };
    }
  };
}
function make(over) {
  const store = {}, downloads = [];
  const o = Object.assign({
    backend: { get: async (k) => store[k], put: async (k, v) => { store[k] = v; } },
    picker: async () => { throw err('AbortError'); },
    download: async (n, t) => { downloads.push({ name: n, text: t }); },
    names: { prefix: bk.namePrefix, parse: bk.parseName }
  }, over || {});
  return { api: bd.create(o), store, downloads };
}
const withFolder = (w, h) => { w.store.folder = { handle: h, name: h.name, at: 'x' }; return w; };

(async () => {
  const rec = await makeIdentity(), other = await makeIdentity();
  const nameAt = (r, iso) => bk.fileName(bk.fromRecord(r, iso));
  const A1 = nameAt(rec, '2026-12-14T09:12:05.000Z'), A2 = nameAt(rec, '2026-12-16T21:48:03.000Z'), A3 = nameAt(rec, '2026-12-09T18:30:00.000Z');
  const A2b = A2.replace('.json', '-2.json'), DAYONLY = A2.replace(/-\d{6}\.json$/, '.json');
  const O1 = nameAt(other, '2026-12-16T22:00:00.000Z');

  // ================================================================ the names
  ok('namePrefix: the start of every name fileName makes for this identity, and not another identity\'s', A1.indexOf(bk.namePrefix(rec.did)) === 0 && A2.indexOf(bk.namePrefix(rec.did)) === 0 && O1.indexOf(bk.namePrefix(rec.did)) !== 0 && O1.indexOf(bk.namePrefix(other.did)) === 0, [A1, O1]);
  const pn = bk.parseName(A2);
  ok('parseName: the time in a name is read back as the UTC time the file was made', pn && pn.at === '2026-12-16T21:48:03.000Z' && pn.dayOnly === false && pn.n === 1 && pn.who.length === 8, pn);
  ok('parseName: a taken name\'s -2 is a number, the time is the same', bk.parseName(A2b) && bk.parseName(A2b).n === 2 && bk.parseName(A2b).at === pn.at);
  ok('parseName: a name with a day and no time (the first names) is read as that day, said to be day only', bk.parseName(DAYONLY) && bk.parseName(DAYONLY).dayOnly === true && bk.parseName(DAYONLY).at === '2026-12-16T00:00:00.000Z', bk.parseName(DAYONLY));
  for (const bad of ['notes.json', 'keo-identity-.json', 'keo-identity-ab12cd34-2026-13-16-214803.json', 'keo-identity-ab12cd34-2026-12-16-256000.json', 'keo-identity-ab12cd34-2026-12-16-214803.txt', '../' + A1, A1 + 'x', 'KEO-identity-ab12cd34-2026-12-16-214803.json', 'keo-identity-ab12cd34-2026-02-30-214803.json', '', null, undefined, 5, 'x'.repeat(300) + '.json'])
    ok('parseName: ' + JSON.stringify(String(bad).slice(0, 50)) + ' is not one of ours', bk.parseName(bad) === null, bk.parseName(bad));

  // ================================================================ list
  let w = make();
  let r = await attempt(w.api.list(rec.did));
  ok('list: no folder chosen is the code `none`', r.code === 'none' && /No backup folder/.test(r.threw), r);
  const prompt = folder('keo-backup', { [A1]: 'x' }, { perm: 'prompt', request: 'granted' });
  w = withFolder(make(), prompt);
  r = await attempt(w.api.list(rec.did));
  ok('list: a folder that needs the OK again is the code `needsOk`, the folder is not read and the OK is not asked for', r.code === 'needsOk' && prompt.calls.entries === 0 && prompt.calls.requests === 0, r);

  const files = { [A1]: 'a'.repeat(5000), [A2]: 'b'.repeat(6200), [A3]: 'c'.repeat(2100), [A2b]: 'd'.repeat(6300), [O1]: 'other identity', 'notes.json': 'hello', 'keo-identity-zzzz-not-a-name.json': 'x', [DAYONLY]: 'e'.repeat(10) };
  const f1 = folder('keo-backup', files, { dirs: [A1.replace('.json', '-9.json'), 'subfolder'] });
  w = withFolder(make(), f1);
  r = await w.api.list(rec.did);
  ok('list: only this identity\'s copies (not another\'s, not a note, not a folder named like a copy)', r.copies.map((c) => c.name).sort().join() === [A1, A2, A3, A2b, DAYONLY].sort().join(), r.copies.map((c) => c.name));
  ok('list: newest first by the time in the name, a taken name\'s -2 before the first, a day-only name at the start of its day', r.copies.map((c) => c.name).join() === [A2b, A2, DAYONLY, A1, A3].join(), r.copies.map((c) => c.name));
  ok('list: the count, the size of each copy and its time', r.count === 5 && r.folder === 'keo-backup' && r.more === false && r.copies.find((c) => c.name === A2).bytes === 6200 && r.copies.find((c) => c.name === A2).at === '2026-12-16T21:48:03.000Z', r);
  ok('list: nothing but names, times and sizes (no handle, no text)', r.copies.every((c) => Object.keys(c).sort().join() === 'at,bytes,dayOnly,name') && JSON.stringify(r).indexOf('aaaa') < 0);
  ok('list: no file was opened to list (the name is enough; only its size was read)', f1.calls.reads === 0);

  w = withFolder(make(), folder('keo-backup', { [A1]: { text: 'x', size: 1, getFileFails: err('Boom') }, [A2]: 'yy' }));
  r = await w.api.list(rec.did);
  ok('list: a file whose size cannot be read is still listed, with no size', r.count === 2 && r.copies.find((c) => c.name === A1).bytes === null && r.copies.find((c) => c.name === A2).bytes === 2, r);
  w = withFolder(make(), folder('keo-backup', {}, { listFails: err('NotFoundError') }));
  r = await attempt(w.api.list(rec.did));
  ok('list: a folder that cannot be reached is the code `gone`, in words', r.code === 'gone' && /could not reach keo-backup \(it may have been moved, renamed or deleted\)/.test(r.threw), r);
  w = withFolder(make(), folder('keo-backup', {}, { listFails: err('NotAllowedError') }));
  r = await attempt(w.api.list(rec.did));
  ok('list: a permission lost while reading is `needsOk`', r.code === 'needsOk', r);
  const many = {}; for (let i = 0; i < 250; i++) many[nameAt(rec, new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString())] = 'x';
  w = withFolder(make(), folder('big', many));
  r = await w.api.list(rec.did);
  ok('list: 250 copies: the count says 250, 200 are given, the newest first', r.count === 250 && r.copies.length === 200 && r.copies[0].at > r.copies[199].at && r.copies[0].at === '2026-01-01T00:04:09.000Z', [r.count, r.copies.length, r.copies[0] && r.copies[0].at]);
  const noise = { [A1]: 'x' }; for (let i = 0; i < 5100; i++) noise['n' + i + '.txt'] = '';
  w = withFolder(make(), folder('noisy', noise));
  r = await w.api.list(rec.did);
  ok('list: a folder with more than 5000 entries is looked at to a bound and says there is more', r.more === true, r.more);
  w = withFolder(make({ names: undefined }), folder('keo-backup', files));
  r = await attempt(w.api.list(rec.did));
  ok('list: without the name helper it refuses in words instead of throwing a TypeError', /not available/.test(r.threw || ''), r);

  // ================================================================ readCopy
  const f2 = folder('keo-backup', { [A1]: '{"one":1}\n', [A2]: '{"two":2}\n', [O1]: 'OTHER-IDENTITY', 'notes.json': 'private notes', [A3]: 'z'.repeat(bd.TEXT_MAX + 5) });
  w = withFolder(make(), f2);
  r = await w.api.readCopy(rec.did, A2);
  ok('readCopy: exactly the bytes in the file, with the folder and the name', r.text === '{"two":2}\n' && r.name === A2 && r.folder === 'keo-backup', r);
  for (const [label, n] of [['another identity\'s copy', O1], ['a file whose name is not keo\'s', 'notes.json'], ['a path', '../' + A1], ['a path inside', 'sub/' + A1], ['a name with a null byte', A1 + '\0'], ['a name that starts like this identity\'s but is not a copy\'s', A1.replace(/\.json$/, '') + '-notes.json'], ['nothing', ''], ['a number', 5], ['an object', {}]]) {
    const before = f2.calls.reads;
    r = await attempt(w.api.readCopy(rec.did, n));
    ok('readCopy: ' + label + ' is refused in words and nothing is read', /not one of this identity's backup copies/.test(r.threw || '') && f2.calls.reads === before, r);
  }
  r = await attempt(w.api.readCopy(rec.did, A2b));
  ok('readCopy: a name that is this identity\'s but is not in the folder (taken away since the list) is said so', /is not in keo-backup any more/.test(r.threw || ''), r);
  r = await attempt(w.api.readCopy(rec.did, A3));
  ok('readCopy: a file over the size limit is refused by its SIZE, before its text is read (not by the text\'s length afterwards)', /^That file is too big to be a backup copy\.$/.test(r.threw || ''), r);
  w = withFolder(make(), folder('keo-backup', { [A1]: 'x' }, { perm: 'prompt' }));
  r = await attempt(w.api.readCopy(rec.did, A1));
  ok('readCopy: a folder that needs the OK is refused in words', /needs your OK to use keo-backup again/.test(r.threw || ''), r);
  r = await attempt(make().api.readCopy(rec.did, A1));
  ok('readCopy: no folder is said so', /No backup folder/.test(r.threw || ''), r);
  w = withFolder(make(), folder('keo-backup', { [A1]: '' }));
  r = await attempt(w.api.readCopy(rec.did, A1));
  ok('readCopy: an empty file is refused', /empty or too big/.test(r.threw || ''), r);

  w = make();
  ok('ownName: this identity\'s own kind of name is yes; another identity\'s, a note, a path, an empty name, a number and an object are no', w.api.ownName(rec.did, A1) === true && w.api.ownName(rec.did, O1) === false && w.api.ownName(rec.did, 'notes.json') === false && w.api.ownName(rec.did, '../' + A1) === false && w.api.ownName(rec.did, '') === false && w.api.ownName(rec.did, 5) === false && w.api.ownName(rec.did, {}) === false);
  ok('ownName: without the name helper it is no, not a throw', make({ names: undefined }).api.ownName(rec.did, A1) === false);

  // ================================================================ allow
  r = await attempt(make().api.allow());
  ok('allow: no folder is said so', /No backup folder/.test(r.threw || ''), r);
  const fOk = folder('keo-backup', {});
  w = withFolder(make(), fOk); r = await w.api.allow();
  ok('allow: a folder that is already usable is not asked about again', r.folder === 'keo-backup' && fOk.calls.requests === 0, [r, fOk.calls]);
  const fNeed = folder('keo-backup', {}, { perm: 'prompt', request: 'granted' });
  w = withFolder(make(), fNeed);
  r = await attempt(w.api.allow());
  ok('allow: a folder that needs the OK asks the browser once; here it says no more than yes (the stand-in\'s query still says prompt), so the state is still `lost`', fNeed.calls.requests === 1 && r.lost === 'keo-backup' && r.folder === null, [r, fNeed.calls]);
  const fDeny = folder('keo-backup', {}, { perm: 'prompt', request: 'denied' });
  w = withFolder(make(), fDeny); r = await attempt(w.api.allow());
  ok('allow: a refusal is a sentence that says to choose the folder again', /did not let keo use keo-backup\. Choose the folder again/.test(r.threw || '') && fDeny.calls.requests === 1, r);
  const fThrow = folder('keo-backup', {}, { perm: 'prompt' }); fThrow.requestPermission = async () => { throw err('SecurityError'); };
  w = withFolder(make(), fThrow); r = await attempt(w.api.allow());
  ok('allow: a request the browser throws on is the same sentence', /did not let keo use/.test(r.threw || ''), r);
  // a folder whose permission turns to granted once asked
  let granted = false; const fFlip = folder('keo-backup', {}); fFlip.queryPermission = async () => granted ? 'granted' : 'prompt'; fFlip.requestPermission = async () => { granted = true; return 'granted'; };
  w = withFolder(make(), fFlip); r = await w.api.allow();
  ok('allow: after the browser says yes the folder is usable', r.folder === 'keo-backup' && r.lost === null, r);

  // ================================================================ overview
  w = make(); r = await w.api.overview(rec.did, 3);
  ok('overview: no folder is kind `none` with nothing else', r.kind === 'none' && r.folder === null && r.count === 0 && r.copies.length === 0 && r.text === null && r.downloadedAt === null, r);
  const fNeed2 = folder('keo-backup', { [A2]: 'x' }, { perm: 'prompt' });
  w = withFolder(make(), fNeed2); w.store['copy:' + rec.did] = { events: 3, at: '2026-12-16T21:48:03.000Z', name: A2, owed: false };
  r = await w.api.overview(rec.did, 3);
  ok('overview: a folder that needs the OK is kind `needsOk`, names the folder, the last copy is the one the shell noted, and the folder is not listed', r.kind === 'needsOk' && r.folder === 'keo-backup' && r.lastCopy === '2026-12-16T21:48:03.000Z' && fNeed2.calls.entries === 0 && r.copies.length === 0, r);
  const f3 = folder('keo-backup', { [A1]: 'a'.repeat(100), [A2]: 'b'.repeat(200), [O1]: 'other' });
  w = withFolder(make(), f3); w.store['copy:' + rec.did] = { events: 3, at: '2026-12-10T10:00:00.000Z', name: A2, owed: false };      // the shell's own note is OLDER than the newest file: the list decides
  r = await w.api.overview(rec.did, 3);
  ok('overview: all well is kind `ok`, with the count, the last copy from the newest FILE and the copies', r.kind === 'ok' && r.count === 2 && r.lastCopy === '2026-12-16T21:48:03.000Z' && r.copies[0].name === A2 && r.text === null, r);
  r = await w.api.overview(rec.did, 4);
  ok('overview: the log longer than at the last copy is kind `owed`, in the shell\'s words', r.kind === 'owed' && r.text === 'Your identity changed after your last backup copy.' && r.count === 2, r);
  w.store['copy:' + rec.did] = { events: 3, at: 'x', name: A2, owed: true, why: 'A device was linked after your last backup copy.', error: 'keo could not save the backup in keo-backup: Disk full' };
  r = await w.api.overview(rec.did, 3);
  ok('overview: a copy that is owed with a reason and a failure says both', r.kind === 'owed' && /A device was linked after your last backup copy\. keo could not save the backup in keo-backup: Disk full/.test(r.text), r);
  const fGone = folder('keo-backup', {}, { listFails: err('NotFoundError') });
  w = withFolder(make(), fGone); w.store['copy:' + rec.did] = { events: 3, at: '2026-12-14T09:12:05.000Z', name: A1, owed: true, why: 'A device was linked after your last backup copy.', error: null };
  r = await w.api.overview(rec.did, 4);
  ok('overview: a folder that cannot be reached is kind `unreachable`, with the reason and what is owed, and the last copy is the one the shell noted', r.kind === 'unreachable' && /could not reach keo-backup/.test(r.text) && /A device was linked/.test(r.text) && r.lastCopy === '2026-12-14T09:12:05.000Z', r);
  w = withFolder(make(), folder('keo-backup', {}, { listFails: err('NotAllowedError') }));
  r = await w.api.overview(rec.did, 0);
  ok('overview: a permission lost between the check and the listing is `needsOk`', r.kind === 'needsOk', r);
  w = withFolder(make(), f3);
  r = await w.api.overview(rec.did, 3);
  ok('overview: an identity with no note of any copy in a folder that holds copies is `owed` (the notice\'s own rule), and the copies are still listed', r.kind === 'owed' && /no backup copy in keo-backup yet/.test(r.text) && r.count === 2, r);
  const keys = Object.keys(r).sort().join();
  ok('overview: exactly these members (no handle, no did, no path)', keys === 'copies,count,downloadedAt,folder,kind,lastCopy,more,text', keys);

  // ================================================================ downloads
  w = withFolder(make(), folder('keo-backup', { [A2]: '{"two":2}\n' }));
  r = await w.api.downloadCopy(rec.did, A2);
  ok('downloadCopy: hands the browser exactly the file\'s bytes under its own name', w.downloads.length === 1 && w.downloads[0].name === A2 && w.downloads[0].text === '{"two":2}\n' && r.name === A2 && r.folder === 'keo-backup', [w.downloads, r]);
  const dl = await w.api.overview(rec.did, 0);
  ok('downloadCopy: the time of the download is noted and shown', typeof dl.downloadedAt === 'string' && !isNaN(Date.parse(dl.downloadedAt)));
  w = withFolder(make(), folder('keo-backup', { [O1]: 'x' }));
  r = await attempt(w.api.downloadCopy(rec.did, O1));
  ok('downloadCopy: another identity\'s copy is refused and nothing is handed over', /not one of this identity's/.test(r.threw || '') && w.downloads.length === 0, r);
  w = make();
  r = await w.api.saveFile(rec.did, async (a) => ({ name: A2, text: 'FRESH ' + a.did.length }));
  ok('saveFile: a fresh file goes to the downloads with no folder at all, and the time is noted', w.downloads.length === 1 && w.downloads[0].name === A2 && /^FRESH/.test(w.downloads[0].text) && r.name === A2 && !!(await w.api.overview(rec.did, 0)).downloadedAt, [w.downloads, r]);
  r = await attempt(make().api.saveFile(rec.did, async () => { throw new Error('boom'); }));
  ok('saveFile: a failing exporter is a sentence and nothing is noted', r.threw === 'boom');
  w = make({ download: async () => { throw new Error('the browser refused'); } });
  r = await attempt(w.api.saveFile(rec.did, async () => ({ name: A2, text: 'x' })));
  ok('saveFile: a download that fails notes nothing', r.threw === 'the browser refused' && !w.store['dl:' + rec.did], r);
  w = make(); const c0 = await w.api.afterCreate(rec.did, 'download', async () => ({ name: A2, text: 'x', events: 0 }));
  ok('afterCreate: a download made when the identity was made is noted too, so the tab can say when', c0.saved === true && !!(await w.api.overview(rec.did, 0)).downloadedAt, c0);

  // ================================================================ adopt
  const fAd = folder('restored-from', { [A2]: 'x' });
  w = make(); r = await w.api.adopt(fAd, rec.did, { events: 4, at: '2026-12-16T21:48:03.000Z', name: A2 });
  ok('adopt: with no folder held, the folder becomes the backup folder and the identity\'s copy record says what its newest file knew', r === 'restored-from' && w.store.folder.handle === fAd && !!w.store['copy:' + rec.did] && w.store['copy:' + rec.did].events === 4 && w.store['copy:' + rec.did].owed === false && w.store['copy:' + rec.did].name === A2, [r, w.store]);
  ok('adopt: the notice then says a copy is owed once the restored log is longer (events 5 against 4)', (await w.api.status(rec.did, 5)).owed === true && (await w.api.status(rec.did, 4)).owed === false);
  const mine = folder('mine', {}); w = withFolder(make(), mine);
  r = await w.api.adopt(fAd, rec.did, { events: 4, at: 'x', name: A2 });
  ok('adopt: a folder already held is NEVER replaced and no record is made', r === null && w.store.folder.handle === mine && !w.store['copy:' + rec.did], r);
  w = make(); r = await w.api.adopt(folder('ro', {}, { perm: 'prompt' }), rec.did, { events: 4, at: 'x', name: A2 });
  ok('adopt: a folder the browser has not let keo write to is not kept', r === null && !w.store.folder, r);
  for (const [label, info] of [['a fraction', { events: 1.5 }], ['text', { events: '4' }], ['a negative', { events: -1 }], ['nothing', null]]) {
    w = make(); r = await w.api.adopt(fAd, rec.did, info);
    ok('adopt: ' + label + ' as the number of events keeps nothing', r === null && !w.store.folder, r);
  }
  for (const [label, h] of [['a file', { kind: 'file', name: 'x' }], ['no handle', null], ['a nameless folder', { kind: 'directory', name: '' }]]) {
    w = make(); r = await w.api.adopt(h, rec.did, { events: 1 });
    ok('adopt: ' + label + ' keeps nothing', r === null && !w.store.folder, r);
  }
  w = make({ backend: { get: async () => undefined, put: async () => { throw new Error('disk'); } } });
  r = await w.api.adopt(fAd, rec.did, { events: 1 });
  ok('adopt: a store that fails is null, never a throw', r === null, r);

  console.log(passed + ' passed, ' + failed + ' failed');
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
