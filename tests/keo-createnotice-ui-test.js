// The sentence the create window says when the LAST passkey prompt of making an identity with quantum-safe keys was turned down (kernel BackupStep.showDone, drawn in
// the create window RegisterDialog; the shell's answer carries `certSigned: false`), by REAL clicks and typing against a real built package and a virtual authenticator.
// Making such an identity asks the passkey three times (make it, sign the identity, sign the session). When the third is turned down the identity is made and kept and the
// session works on this webputer, but other webputers refuse it until the person signs in again; the window must say so, and must say nothing of the kind otherwise.
// The third prompt is turned down by a wrapper in the shell page that rejects the SECOND `credentials.get` of one create (it counts calls and refuses one, nothing else);
// the authenticator never sees that call.
//   CONTROL      the package as built, the prompt answered, a backup skipped: the last window has the amber "no backup" box and NO session box; the dialog holds
//                certSigned true; the wrapper counted two gets;
//   DECLINED     the third prompt turned down, backup skipped: the identity is made, the last window has TWO amber boxes (no backup, then the session one) with the exact words,
//                nothing clipped, nothing overlapping, inside the screen, Continue green; the dialog holds certSigned false and signInAgain true; Continue opens the page
//                signed in as the new identity;
//   DECLINED+FOLDER  the same with a folder chosen: a green "Backup saved" box above the amber session box;
//   CLASSICAL    a copy of the package with the post-quantum switch OFF (tests/two-origins.js classicalCopy): no third prompt (one get), no session box.
// The window is driven by tests/create-window-rig.js (shared with keo-pqdecline-real.js). The folder chooser is a STAND-IN (a native chooser cannot be driven):
// `showDirectoryPicker` is replaced by a function that hands out a directory handle of the browser's private file system.
// Usage: [KEO_HEADLESS=1] node keo-createnotice-ui-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
// The package must hold the kernel change (BackupStep.js) and a keo-identity.js with the switch ON (`var PQ_PRODUCE_ENABLED = true;`, how the build ships).
// NOT shown: a real authenticator declining (tests/keo-pqcreate-real.js has the declined step), a narrow window, a person reading the words.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { classicalCopy } = require('./two-origins.js');
const { rig: makeRig, SESSION_TEXT, NO_BACKUP_TEXT } = require('./create-window-rig.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1100) : '')); }

const GREEN = 'rgb(47, 158, 91)', WHITE = 'rgb(255, 255, 255)';
const AMBER_BG = 'rgb(255, 247, 230)', AMBER_INK = 'rgb(94, 63, 8)', GOOD_BG = 'rgb(237, 247, 241)';

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const bs = path.join(EXT, 'core', 'lively', 'identity', 'BackupStep.js');
  check('the package holds the kernel change (BackupStep.js names the session box)', fs.existsSync(bs) && /bkSession/.test(fs.readFileSync(bs, 'utf8')));
  check('the package ships with the post-quantum switch ON (a new identity carries keys)', /var PQ_PRODUCE_ENABLED = true;/.test(fs.readFileSync(path.join(EXT, 'keo-identity.js'), 'utf8')));

  // ================================================================ the package as built: control, declined, declined with a folder
  const A = await makeRig(chromium, EXT, 'profile-a', WORK, { headless });
  try {
    // ---------------------------------------------------------------- CONTROL: the third prompt answered
    let r = await A.make('Ada', 'skip', false);
    let s = r.s;
    check('(control) the last window is "Identity created" with the amber "no backup" box', s.title === 'Identity created' && s.pieces.bkResultText && s.pieces.bkResultText.text === NO_BACKUP_TEXT && s.pieces.bkResult.bg === AMBER_BG, [s.title, s.pieces.bkResultText]);
    check('(control) the wrapper saw the two passkey requests of this create and turned none down', r.counts.gets === 2 && r.counts.declined === 0, r.counts);
    check('(control) the shell\'s answer reached the window with certSigned true and no signInAgain', !!s.answer && s.answer.certSigned === true && s.answer.signInAgain === undefined, s.answer);
    check('(control) the window says nothing about the session: no session box', !s.pieces.bkSession && !s.pieces.bkSessionText, Object.keys(s.pieces));
    await A.page.screenshot({ path: path.join(WORK, 'cn-1-control.png') });
    await A.click(r.frame, 'bkDoneContinue');
    check('(control) Continue opens the new identity\'s page', await A.landedAs('Ada'));

    // ---------------------------------------------------------------- DECLINED, no backup
    r = await A.make('Bea', 'skip', true);
    s = r.s;
    check('(declined) the wrapper turned down exactly the second passkey request of this create', r.counts.gets === 2 && r.counts.declined === 1, r.counts);
    check('(declined) the identity was made: the window says "Created Bea (...) on this device."', s.title === 'Identity created' && /^Created Bea \(keo:[A-Za-z0-9_-]{4}…[A-Za-z0-9_-]{4}\) on this device\.$/.test(s.pieces.bkDoneLead.text), [s.title, s.pieces.bkDoneLead && s.pieces.bkDoneLead.text]);
    check('(declined) the shell\'s answer reached the window: certSigned false, signInAgain true, a reason given (the window does not print the reason)', !!s.answer && s.answer.certSigned === false && s.answer.signInAgain === true && s.answer.hasWhy === true, s.answer);
    check('(declined) a session box says the last passkey step did not finish, what that means and what to do, in the exact words', !!s.pieces.bkSessionText && s.pieces.bkSessionText.text === SESSION_TEXT, s.pieces.bkSessionText && s.pieces.bkSessionText.text);
    check('(declined) the session box is amber with the amber ink (a state colour, not pink and not red)', !!s.pieces.bkSession && s.pieces.bkSession.bg === AMBER_BG && s.pieces.bkSessionText.ink === AMBER_INK, [s.pieces.bkSession && s.pieces.bkSession.bg, s.pieces.bkSessionText && s.pieces.bkSessionText.ink]);
    check('(declined) the "no backup" box is still there, above the session box, and Continue is below both', !!s.pieces.bkResult && s.pieces.bkResult.y + s.pieces.bkResult.h <= s.pieces.bkSession.y + 1 && s.pieces.bkSession.y + s.pieces.bkSession.h <= s.pieces.bkDoneContinue.y + 1, ['bkResult', 'bkSession', 'bkDoneContinue'].map((n) => s.pieces[n] && [Math.round(s.pieces[n].y), Math.round(s.pieces[n].h)]));
    check('(declined) no text is clipped, nothing overlaps, the window is inside the screen, Continue is green with white words', ['bkDoneLead', 'bkResultText', 'bkSessionText'].every((n) => s.pieces[n].clip <= 1) && A.nonOverlap(s, ['bkDoneLead', 'bkResult', 'bkSession', 'bkDoneContinue']) && A.insideScreen(s) && s.pieces.bkDoneContinue.bg === GREEN && s.pieces.bkDoneContinue.ink === WHITE, { clips: ['bkDoneLead', 'bkResultText', 'bkSessionText'].map((n) => s.pieces[n].clip), win: s.win, c: s.pieces.bkDoneContinue });
    check('(declined) the session box\'s box fits its words: the box is at least as tall as the text inside it', s.pieces.bkSession.h >= s.pieces.bkSessionText.h, [s.pieces.bkSession.h, s.pieces.bkSessionText.h]);
    await A.page.screenshot({ path: path.join(WORK, 'cn-2-declined-skip.png') });
    await A.click(r.frame, 'bkDoneContinue');
    check('(declined) Continue still opens the new identity\'s page, signed in here as Bea', await A.landedAs('Bea'));

    // ---------------------------------------------------------------- DECLINED, with a folder
    await A.emptyFolder();
    r = await A.make('Cy', 'folder', true);
    s = r.s;
    const files = await A.folderFiles();
    check('(declined, folder) the first copy was saved all the same, in a green box naming the file', files.length === 1 && s.pieces.bkResultText.text === 'Backup saved in keo-backup: ' + files[0].name && s.pieces.bkResult.bg === GOOD_BG, [files.map((f) => f.name), s.pieces.bkResultText && s.pieces.bkResultText.text]);
    check('(declined, folder) the amber session box is under the green box with the same words', !!s.pieces.bkSessionText && s.pieces.bkSessionText.text === SESSION_TEXT && s.pieces.bkSession.y >= s.pieces.bkResult.y + s.pieces.bkResult.h - 1, s.pieces.bkSessionText && s.pieces.bkSessionText.text);
    check('(declined, folder) nothing clipped or overlapping, inside the screen', ['bkDoneLead', 'bkResultText', 'bkSessionText'].every((n) => s.pieces[n].clip <= 1) && A.nonOverlap(s, ['bkDoneLead', 'bkResult', 'bkSession', 'bkDoneContinue']) && A.insideScreen(s), s.win);
    await A.page.screenshot({ path: path.join(WORK, 'cn-3-declined-folder.png') });
    await A.click(r.frame, 'bkDoneContinue');
    check('(declined, folder) Continue opens the page of Cy', await A.landedAs('Cy'));

    const worldChoosers = await A.page.frames().find((f) => /world\.html$/.test(f.url())).evaluate(() => window.__chooser.calls);
    check('the world frame itself never opened the folder chooser', worldChoosers === 0, worldChoosers);
    check('(as built) no request outside the package', A.outside.length === 0, A.outside.slice(0, 5));
    check('(as built) no page error', A.errors.length === 0, A.errors.slice(0, 5));
  } finally { await A.close(); }

  // ================================================================ a copy with the switch OFF: a classical identity has no third prompt and no session box
  const C = classicalCopy(EXT, WORK, 'pkg-classical');
  const B = await makeRig(chromium, C.dir, 'profile-c', WORK, { headless });
  try {
    const r = await B.make('Dee', 'skip', true);       // armed, but a classical create asks the passkey once for signing: the second request never comes
    const s = r.s;
    check('(classical) the identity is made (a copy of the package with the switch off)', s.title === 'Identity created' && /^Created Dee /.test(s.pieces.bkDoneLead.text), s.pieces.bkDoneLead && s.pieces.bkDoneLead.text);
    check('(classical) one passkey request to sign, so the second never came and nothing was turned down', r.counts.gets === 1 && r.counts.declined === 0, r.counts);
    check('(classical) the answer has no certSigned and the window shows no session box', !!s.answer && s.answer.certSigned === undefined && s.answer.signInAgain === undefined && !s.pieces.bkSession, [s.answer, Object.keys(s.pieces)]);
    await B.page.screenshot({ path: path.join(WORK, 'cn-4-classical.png') });
    check('(classical) no request outside the package', B.outside.length === 0, B.outside.slice(0, 5));
    check('(classical) no page error', B.errors.length === 0, B.errors.slice(0, 5));
  } finally { await B.close(); }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
