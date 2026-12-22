// The QUANTUM-SAFE KEYS section of the Settings window's Security tab (kernel PqKeysSection inside SettingsDialog, LocalIdentity pqState, pqPublish and pqRotate over the shell's
// pq.state, pq.publish and pq.rotate ops), by REAL clicks against a real built package and a virtual authenticator.
//   A0 the package AS BUILT (the switch is ON since 2026-12-22): a new identity already has both keys; the section is drawn with its Replace button and version 1 on both rows.
//   A  a COPY with the switch OFF: the Security tab draws nothing of it; the ops refuse in words with no question and no passkey asked.
//   B  a COPY with the switches on (and no mail key in a new identity's inception): the section for an identity with neither key: the amber sentence, two "None yet" rows, a
//      green Add quantum-safe keys button, the note; the shell's question (its words, "four times"); a No (amber note, nothing written, no passkey); a Yes (FOUR prompts counted by
//      the authenticator's sign counter, a green sentence, Version 1 on both rows, the button now Replace the keys); Replace (the question names versions 1 and 2, a No, a Yes: three
//      prompts, version 2) up to version 4, where nothing can be pressed; a reload that still shows version 4.
//   C  a COPY where a new identity already has a mail key: the keys alone (three prompts, the question says a signing key only) with the LAST prompt turned down: the keys are
//      published, the note says the session did not get its new certificate and to sign in again.
//   D  the same, all prompts answered (three prompts, "signed in with them already"), then stand-ins for what no real identity can show here: several passkeys, a device that cannot sign
//      with the keys, a state the shell cannot read (red, Try again).
//   Everywhere: every text inside its box, nothing overlapping, the green button with white words, no DID in any word, no request outside the package, no page error.
// The copies are made by the test: it edits PQ_PRODUCE_ENABLED, MAIL_KEY_PUBLISH_ENABLED and MAIL_KEY_IN_INCEPTION in keo-identity.js (each line must be there exactly once) and adds a
// setter (window.__pqSwitch) because a virtual authenticator forgets its passkeys when the browser closes, so one browser must make an identity WITHOUT keys and then turn the switch on.
// NOT shown: a real authenticator, a headed run, a narrow window, a second device, the hosted-account tabs. The three stand-ins in D replace the shell's pqState for a moment.
// Usage: [KEO_HEADLESS=1] node tests/keo-pqsection-ui-test.js <repo root> <package folder, built as it is> <work dir>   (use a FRESH work dir; headed unless KEO_HEADLESS=1)
// The package must hold the kernel change (PqKeysSection.js, SettingsDialog.js, LocalIdentity.js, BackupTab.js) and the shell's pq.* ops.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1100) : '')); }
const note = (s) => console.log('NOTE ' + s);
const errors = [], outside = [];

const FLAGS = {
  pqHook: ['var PQ_PRODUCE_ENABLED = true;', 'var PQ_PRODUCE_ENABLED = false; window.__pqSwitch = function (on) { PQ_PRODUCE_ENABLED = !!on; };'],
  pqOff: ['var PQ_PRODUCE_ENABLED = true;', 'var PQ_PRODUCE_ENABLED = false;'],
  mailPublish: ['var MAIL_KEY_PUBLISH_ENABLED = false;', 'var MAIL_KEY_PUBLISH_ENABLED = true;'],
  mailInception: ['var MAIL_KEY_IN_INCEPTION = true;', 'var MAIL_KEY_IN_INCEPTION = false;']
};
function copyWith(name, flags) {
  const dir = path.join(WORK, name);
  fs.cpSync(EXT, dir, { recursive: true });
  const f = path.join(dir, 'keo-identity.js'); let s = fs.readFileSync(f, 'utf8');
  for (const n of flags) {
    const [from, to] = FLAGS[n];
    if (s.split(from).length !== 2) throw new Error('the line "' + from + '" is not in keo-identity.js exactly once');
    s = s.replace(from, to);
  }
  fs.writeFileSync(f, s);
  return dir;
}

const GREEN = 'rgb(47, 158, 91)', WHITE = 'rgb(255, 255, 255)', AMBER = 'rgb(255, 247, 230)', RED = 'rgb(253, 238, 236)', OKGREEN = 'rgb(237, 247, 241)';

// One browser: a package, a profile, a virtual authenticator, a way to look at the Settings window and to click in it.
async function launch(dir, profile) {
  const ID = idOfPackage(dir);
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  await sleep(2500);
  const page = await ctx.newPage();
  // a stand-in for the browser's folder chooser: it hands out the browser's private file system (a native chooser cannot be driven)
  await page.addInitScript(() => { window.showDirectoryPicker = async () => { const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('keo-backup', { create: true }); }; });
  page.on('pageerror', (e) => errors.push('[' + phase + '] PAGEERROR ' + e.message.slice(0, 200)));
  page.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob|about):/.test(u) && u !== 'https://www.youtube.com/iframe_api') outside.push('[' + phase + '] ' + u.slice(0, 120)); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
  const worldFrame = () => page.frames().find((f) => /world\.html$/.test(f.url()));
  async function open(hash) {
    await sleep(1500);
    await page.goto('about:blank');
    await page.goto(`chrome-extension://${ID}/start.html${hash === undefined ? '#guest' : hash}`);
    let frame = null;
    for (let i = 0; i < 120 && !frame; i++) { await sleep(300); frame = worldFrame(); if (frame) { try { if (!(await frame.evaluate(() => !!(window.keo && window.keo.call)))) frame = null; } catch (e) { frame = null; } } }
    for (let i = 0; i < 100 && !(await page.evaluate(() => !!(window.keoIdentity && window.keoPq && window.keoConfirm)).catch(() => false)); i++) await sleep(200);
    return frame;
  }
  const call = (op, args) => worldFrame().evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
  const question = () => page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent, yes: r.querySelector('.yes').textContent, no: r.querySelector('.no').textContent, safe: r.querySelector('.yes').classList.contains('safe') } : null; });
  async function answerQuestion(yes) {
    let q = null; for (let i = 0; i < 80 && !(q = await question()); i++) await sleep(100);
    if (q) await page.locator('#keo-confirm button.' + (yes ? 'yes' : 'no')).click();
    return q;
  }
  const lib = `
    window.mf = (n) => { let h = null; (function w(m) { if (m.name === n && !h) h = m; (m.submorphs || []).forEach(w); })($world); return h; };
    window.dlg = () => window.mf('SettingsDialog');
  `;
  async function ensureLib(f) { await f.evaluate((l) => { if (!window.mf) (0, eval)(l); }, lib); }
  const shown = async () => { const f = worldFrame(); await ensureLib(f); return f.evaluate(() => {
    const out = { title: null, pieces: {}, win: null, words: [], pills: [], tab: null, rows: [] };
    const d = window.dlg(); if (!d) return out;
    out.tab = d._tab; out.title = d.getTitle ? d.getTitle() : null;
    const wb = d.renderContext().shapeNode.getBoundingClientRect();
    out.win = { x: wb.left, y: wb.top, w: wb.width, h: wb.height, innerW: window.innerWidth, innerH: window.innerHeight };
    const pane = d.get('settingsContent').renderContext().shapeNode.getBoundingClientRect();
    out.pane = { x: pane.left, y: pane.top, w: pane.width, h: pane.height };
    (function w(m) {
      const isBtn = !!(m.getLabel && m.label);
      if (m.name && /^pq/.test(m.name) && !out.pieces[m.name]) {
        const n = m.renderContext().shapeNode, b = n.getBoundingClientRect();
        let ink = null, bg = getComputedStyle(n).backgroundColor;
        if (isBtn) { const ln = m.label.renderContext && m.label.renderContext().shapeNode; if (ln) ink = getComputedStyle(ln.querySelector('*') || ln).color; }
        const inner = n.querySelector('div'), clipH = (inner ? inner.scrollHeight : n.scrollHeight) - n.clientHeight;
        out.pieces[m.name] = { x: b.left, y: b.top, w: b.width, h: b.height, text: isBtn ? m.getLabel() : (m.textString !== undefined ? m.textString : null), ink, bg, button: isBtn, active: m.isActive, clip: clipH };
      }
      if (isBtn && /^(Account|Backup|Privacy|Feeds|Security|Connected|Delete)$/.test(m.getLabel())) {
        const n = m.renderContext().shapeNode, b = n.getBoundingClientRect(), ln = m.label.renderContext().shapeNode;
        out.pills.push({ text: m.getLabel(), x: b.left, y: b.top, w: b.width, h: b.height, textW: ln.scrollWidth, boxW: ln.clientWidth, bg: getComputedStyle(n).backgroundColor });
      }
      if (m.textString) out.words.push(m.textString);
      if (isBtn && m.getLabel()) out.words.push(m.getLabel());
      (m.submorphs || []).forEach(w);
    })(d);
    return out;
  }); };
  async function until(pred, what, ms) { const t0 = Date.now(); let s; while (Date.now() - t0 < (ms || 20000)) { try { s = await shown(); if (pred(s)) return s; } catch (e) { /* a redraw */ } await sleep(250); } throw new Error('timed out waiting for ' + what + ' (tab ' + (s && s.tab) + ', pieces ' + Object.keys((s && s.pieces) || {}).join(',') + ')'); }
  const center = (p) => [p.x + p.w / 2, p.y + p.h / 2];
  async function clickAt(p) { const off = await page.locator('#world').boundingBox(), [x, y] = center(p); await page.mouse.click(off.x + x, off.y + y); }
  // the content pane scrolls: bring the piece into view before a real click on it
  async function click(name) {
    let p; for (let i = 0; i < 25 && !p; i++) { p = (await shown()).pieces[name]; if (!p) await sleep(200); }
    if (!p) throw new Error('no piece ' + name);
    await worldFrame().evaluate((n) => { const m = window.mf(n); m.renderContext().shapeNode.scrollIntoView({ block: 'center' }); }, name);
    await sleep(150);
    await clickAt((await shown()).pieces[name]);
  }
  async function clickPill(word) { const s = await shown(); const p = s.pills.find((x) => x.text === word); if (!p) throw new Error('no pill ' + word); await clickAt(p); }
  async function openSettings() {
    const gear = await worldFrame().evaluate(() => { const b = lively.identity.AmbientPresencePanel._panel._gearBtn.renderContext().shapeNode.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
    await clickAt(gear);
    await until((x) => x.title === 'Settings' && x.pills.length >= 6, 'the Settings window');
  }
  async function toSecurity() { await clickPill('Security'); return until((x) => x.tab === 'security', 'the Security tab'); }
  async function reenter() { await clickPill('Account'); await until((x) => x.tab === 'account', 'the Account tab'); return toSecurity(); }
  async function waitPanel() { for (let i = 0; i < 100 && !(await worldFrame().evaluate(() => !!(window.lively && lively.identity && lively.identity.AmbientPresencePanel && lively.identity.AmbientPresencePanel._panel)).catch(() => false)); i++) await sleep(300); await sleep(2500); }
  const bgOf = (name) => worldFrame().evaluate((n) => { const m = window.mf(n); return m ? getComputedStyle(m.renderContext().shapeNode).backgroundColor : null; }, name);
  const shot = async (name) => { try { await page.screenshot({ path: path.join(WORK, 'pq-' + name + '.png') }); } catch (e) { /* a picture is a help, not a check */ } };
  const pqState = () => page.evaluate(() => window.keoIdentity.pqState());
  async function ask(op, args, yes) { const p = call(op, args); const q = await answerQuestion(yes); return { q, a: await p }; }
  const folderFiles = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle('keo-backup'); } catch (e) { return null; } const o = []; for await (const [n, h] of d.entries()) o.push({ name: n, text: await (await h.getFile()).text() }); return o; });
  const dropFolder = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); await root.removeEntry('keo-backup', { recursive: true }); });
  return { ID, ctx, page, cdp, signCount, worldFrame, open, call, question, answerQuestion, ask, folderFiles, dropFolder, shown, until, click, clickPill, clickAt, openSettings, toSecurity, reenter, waitPanel, bgOf, shot, pqState };
}

let lastOverlap = null;
function nonOverlap(s, ns) {
  lastOverlap = null;
  ns = ns.filter((n) => !s.pieces[n + 'Text']);        // a tone box holds its own text
  for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { const A = s.pieces[ns[i]], B = s.pieces[ns[j]]; if (A && B && A.x < B.x + B.w - 1 && B.x < A.x + A.w - 1 && A.y < B.y + B.h - 1 && B.y < A.y + A.h - 1) { lastOverlap = [ns[i], ns[j]]; return false; } }
  return true;
}
const insideScreen = (s) => s.win.x >= 0 && s.win.y >= 0 && s.win.x + s.win.w <= s.win.innerW && s.win.y + s.win.h <= s.win.innerH;
const textsOf = (s) => Object.keys(s.pieces).filter((n) => !s.pieces[n].button);
const noneClipped = (s) => textsOf(s).every((n) => s.pieces[n].clip <= 1);
const insidePane = (s) => Object.keys(s.pieces).every((n) => s.pieces[n].x >= s.pane.x - 1 && s.pieces[n].x + s.pieces[n].w <= s.pane.x + s.pane.w + 1);
const noDid = (s, did) => !s.words.some((w) => (did && String(w).indexOf(did) >= 0) || /keo:[A-Za-z0-9_-]{20,}/.test(String(w)) || /did:keo:/.test(String(w)));
const secLooks = (s, did) => nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s) && insidePane(s) && noDid(s, did);

async function makeIdentity(S, label) {
  await S.open();
  const r = await S.call('identity.create', { label: label });
  if (!r.ok) throw new Error('identity.create failed: ' + r.e);
  await S.open('');                       // a reload: the session outlives it, so the identity is signed in
  await S.waitPanel();
  return r.r.did;
}

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const kf = (f) => path.join(EXT, 'core', 'lively', 'identity', f);
  check('the package holds PqKeysSection.js and the dialog, the window code and the shell\'s pq ops that use it', fs.existsSync(kf('PqKeysSection.js')) && /PqKeysSection/.test(fs.readFileSync(kf('SettingsDialog.js'), 'utf8')) && /pqPublish/.test(fs.readFileSync(kf('LocalIdentity.js'), 'utf8')) && /'pq\.publish'/.test(fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8')));
  const dirA = copyWith('pkgA', ['pqOff']);
  const dirB = copyWith('pkgB', ['pqHook', 'mailPublish', 'mailInception']);
  const dirC = copyWith('pkgC', ['pqHook', 'mailPublish']);
  const dirD = copyWith('pkgD', ['pqHook', 'mailPublish']);

  // ================================================================== A0: the package as built (the switch on)
  phase = 'A0';
  {
    const S = await launch(EXT, 'prof-A0');
    try {
      await makeIdentity(S, 'Ada');
      const st = await S.call('pq.state');
      note('A0: pq.state of a new identity in the package as built: ' + JSON.stringify(st).slice(0, 300));
      check('pq.state of a new identity in the package as built: shown, has keys, this device can sign', st.ok && st.r.show === true && st.r.hasKeys === true && st.r.thisDeviceCanSign === true && st.r.version === 1, st);
      await S.openSettings();
      await S.toSecurity();
      await sleep(2500);
      const s = await S.shown();
      check('the Security tab draws the Quantum-safe keys section for it', s.tab === 'security' && s.words.some((w) => /Quantum-safe|quantum-safe/.test(w)), s.words.slice(0, 20));
      await S.shot('A0-security');
    } finally { await S.ctx.close(); }
  }

  // ================================================================== A: the switch off (a copy)
  phase = 'A';
  {
    const S = await launch(dirA, 'prof-A');
    try {
      const did = await makeIdentity(S, 'Ada');
      note('A: copy with the switch off, ' + dirA);
      const st = await S.call('pq.state');
      check('pq.state says the switch is off: nothing to show, nothing to press', st.ok && st.r.show === false && st.r.act === null && st.r.prompts === 0 && st.r.hasKeys === false, st);
      check('pq.state gives words, versions and yes or no only (no DID, key or event)', st.ok && Object.keys(st.r).sort().join() === 'act,allUsed,hasKeys,mailVersion,prompts,severalPasskeys,show,thisDeviceCanSign,version' && !/did:keo|keo:[A-Za-z0-9_-]{20,}/.test(JSON.stringify(st.r)), st);
      const before = await S.signCount();
      const pub = S.call('pq.publish');
      await sleep(1500);
      const q0 = await S.question();
      const pubR = await pub;
      check('pq.publish is refused in words with NO question and no passkey asked', !pubR.ok && /not switched on/.test(pubR.e) && !q0 && (await S.signCount()) === before, [pubR, q0]);
      const rot = await S.call('pq.rotate');
      check('pq.rotate is refused in words too', !rot.ok && /not switched on/.test(rot.e), rot);
      await S.openSettings();
      let s = await S.toSecurity();
      await sleep(2500);
      s = await S.shown();
      check('the Security tab is the Security tab (the "Stay unlocked" part is untouched) and the section is not drawn at all', s.tab === 'security' && s.words.some((w) => /Stay unlocked/.test(w)) && !s.words.some((w) => /Quantum-safe|quantum-safe/.test(w)) && Object.keys(s.pieces).length === 0, [s.words.slice(0, 12), Object.keys(s.pieces)]);
      await S.shot('A-security');
    } finally { await S.ctx.close(); }
  }

  // ================================================================== B: neither key yet, then both, then replacing
  phase = 'B';
  {
    const S = await launch(dirB, 'prof-B');
    try {
      const did = await makeIdentity(S, 'Ada');
      let ps = await S.pqState();
      check('(setup) the identity has no keys of either kind', ps.hasKeys === false && ps.switchedOn === false, ps);
      check('(setup) the copy\'s setter is there', await S.page.evaluate(() => typeof window.__pqSwitch === 'function'));
      await S.page.evaluate(() => window.__pqSwitch(true));
      const st = await S.call('pq.state');
      check('pq.state: shown, no keys, the act is "publishBoth", four prompts', st.ok && st.r.show === true && st.r.hasKeys === false && st.r.mailVersion === null && st.r.act === 'publishBoth' && st.r.prompts === 4, st);

      // a backup folder and one copy first: the publication must then write ANOTHER copy at once, and that copy must hold the keys
      let bk = await S.ask('backup.pick', {}, true);
      check('(setup) the backup folder is chosen', bk.a.ok && bk.a.r.folder === 'keo-backup', bk.a);
      bk = await S.ask('backup.now', {}, true);
      const f0 = await S.folderFiles();
      check('(setup) a first copy is saved (an identity with no keys: a version 1 file)', bk.a.ok && f0.length === 1 && JSON.parse(f0[0].text).v === 1, { bk: bk.a, files: f0.map((f) => [f.name, f.text.slice(0, 60)]) });
      await S.openSettings();
      let s = await S.toSecurity();
      s = await S.until((x) => !!x.pieces.pqPublish, 'the section');
      check('the section: the amber sentence about no keys, two "None yet" rows', s.pieces.pqToneText.text === 'Your identity has no quantum-safe keys. Today\'s signatures and keys could be broken by a future quantum computer.' && (await S.bgOf('pqTone')) === AMBER && s.pieces.pqSigning.text === 'None yet' && s.pieces.pqMail.text === 'None yet', [s.pieces.pqToneText, s.pieces.pqSigning, s.pieces.pqMail]);
      check('the button is green with white words and reads "Add quantum-safe keys …"', s.pieces.pqPublish.text === 'Add quantum-safe keys …' && s.pieces.pqPublish.bg === GREEN && s.pieces.pqPublish.ink === WHITE, s.pieces.pqPublish);
      check('the note says what it does, four times, that older versions refuse the identity and that nothing takes it back', /Adds one entry to your identity's history and publishes a signing key and a mail key\./.test(s.pieces.pqHowPublish.text) && /four times/.test(s.pieces.pqHowPublish.text) && /Older versions of keo do not know these keys and will refuse your identity afterwards\. Nothing takes this back\.$/.test(s.pieces.pqHowPublish.text), s.pieces.pqHowPublish.text);
      // the section sits in the Security tab beside the tab's own text: the same sizes for the same kinds of words
      const fonts = await S.worldFrame().evaluate(() => {
        const px = (txt) => { let r = null; (function w(m) { if (m.textString === txt && !r) { const n = m.renderContext().shapeNode; r = parseFloat(getComputedStyle(n.querySelector('*') && n.querySelector('*').children.length === 0 && n.querySelector('*').textContent === txt ? n.querySelector('*') : n).fontSize); } (m.submorphs || []).forEach(w); })(window.dlg()); return r; };
        return { own: px('Stay unlocked'), mine: px('Quantum-safe keys'), ownRow: px('Off'), mineRow: px('None yet'), ownLbl: px('Status'), mineLbl: px('Signing keys') };
      });
      check('the section label, the row words and the row labels are the same size as the Security tab\'s own ("Stay unlocked", "Off", "Status")', fonts.own > 0 && fonts.own === fonts.mine && fonts.ownRow === fonts.mineRow && fonts.ownLbl === fonts.mineLbl, fonts);
      check('no Replace button while there are no keys; the other tabs are still seven pills', !s.pieces.pqRotate && s.pills.map((p) => p.text).join() === 'Account,Backup,Privacy,Feeds,Security,Connected,Delete', s.pills.map((p) => p.text));
      check('the section looks right: nothing overlaps, in the window, texts not clipped, no DID', secLooks(s, did), { ov: lastOverlap, pane: s.pane, win: s.win, clipped: textsOf(s).filter((n) => s.pieces[n].clip > 1) });
      await S.shot('B1-none');

      // a No
      const c0 = await S.signCount();
      await S.click('pqPublish');
      for (let i = 0; i < 60 && !(await S.question()); i++) await sleep(100);
      s = await S.shown();
      check('while the shell\'s question is open the section says it is waiting and the button is faded and takes no press', s.pieces.pqPublish.active === false && s.pieces.pqPublish.bg !== GREEN && /^Waiting for you/.test((s.pieces.pqBusy || {}).text || ''), [s.pieces.pqPublish, s.pieces.pqBusy]);
      let q = await S.answerQuestion(false);
      check('the question: its title, "Your webputer asked for this.", a signing key and a mail key, cannot be undone, "four times", a red yes (not "safe")', q && q.title === 'Add quantum-safe keys to your identity?' && /^Your webputer asked for this\. keo will publish a signing key and a mail key for your identity, which cannot be undone\./.test(q.text) && /Versions of keo that do not know these keys will refuse your identity from then on\./.test(q.text) && /Your passkey is asked for four times\. If you did not just press Add quantum-safe keys, press Cancel\.$/.test(q.text) && q.yes === 'Add the keys' && q.no === 'Cancel' && q.safe === false, q);
      s = await S.until((x) => !!x.pieces.pqNoteText && x.pieces.pqPublish && x.pieces.pqPublish.active !== false, 'the note after a No');
      check('a No is information: amber, the shell\'s sentence; nothing was written and no passkey was asked', s.pieces.pqNoteText.text === 'Nothing was added: it was not confirmed.' && (await S.bgOf('pqNote')) === AMBER && (await S.signCount()) === c0 && (await S.pqState()).hasKeys === false, [s.pieces.pqNoteText.text, await S.bgOf('pqNote'), (await S.signCount()) - c0]);
      check('after the No the button is green again and the rows still say None yet', s.pieces.pqPublish.bg === GREEN && s.pieces.pqSigning.text === 'None yet', s.pieces.pqPublish);
      await S.shot('B2-no');

      // a Yes (the shell refuses a second question for ten seconds after a No)
      await sleep(10500);
      const c1 = await S.signCount();
      await S.click('pqPublish');
      q = await S.answerQuestion(true);
      check('(the Yes) the same question is put again', q && q.title === 'Add quantum-safe keys to your identity?', q);
      s = await S.until((x) => !!x.pieces.pqRotate, 'the Replace button after the Yes', 90000);
      const prompts = (await S.signCount()) - c1;
      // the log grows twice (the mail key, then the keys) and each growth writes a copy; which of the two copies already holds the keys depends on timing (a copy
      // made after the second event holds both), so the check is only: more copies than the one made before, at least one a version 2 file with the attestation, and
      // no version 2 file without it
      const kept = () => S.folderFiles().then((fs2) => (fs2 || []).map((f) => ({ name: f.name, v: JSON.parse(f.text) })));
      let files = null; for (let i = 0; i < 80 && !((files = await kept()).some((f) => f.v.v === 2)); i++) await sleep(250);
      const keyed = files.filter((f) => f.v.v === 2);
      check('the publication wrote new backup copies in the folder at once, and the copy that holds the keys is a version 2 file carrying the log\'s attestation (the file of an identity with keys)', files.length >= 2 && keyed.length >= 1 && keyed.every((f) => typeof f.v.pqHead === 'object' && f.v.pqHead !== null) && files.some((f) => f.v.v === 1), files.map((f) => [f.name.slice(-12), f.v.v, typeof f.v.pqHead]));
      note('MEASURED (one run, virtual authenticator): publishing both keys moved the sign counter by ' + prompts + ' (planned: four prompts)');
      check('the publication asked for the passkey FOUR times', prompts === 4, prompts);
      check('the tone is now the green "Your identity has quantum-safe keys." and both rows say Version 1', s.pieces.pqToneText.text === 'Your identity has quantum-safe keys.' && (await S.bgOf('pqTone')) === OKGREEN && s.pieces.pqSigning.text === 'Version 1' && s.pieces.pqMail.text === 'Version 1', [s.pieces.pqToneText.text, s.pieces.pqSigning.text, s.pieces.pqMail.text]);
      check('the green note says it was added and that the session is signed in with them already', s.pieces.pqNoteText.text === 'Added. You are signed in with them already.' && (await S.bgOf('pqNote')) === OKGREEN, s.pieces.pqNoteText.text);
      check('the green Add button is gone; "Replace the keys …" is a plain grey button; the note is about replacing', !s.pieces.pqPublish && s.pieces.pqRotate.text === 'Replace the keys …' && s.pieces.pqRotate.bg !== GREEN && /^Replace them if you think version 1 has been copied\. You are asked for your passkey three times\./.test(s.pieces.pqHowRotate.text), [s.pieces.pqRotate, s.pieces.pqHowRotate && s.pieces.pqHowRotate.text]);
      ps = await S.pqState();
      check('the shell agrees: keys at version 1, this device can sign, nothing to publish, a replacement possible', ps.hasKeys && ps.version === 1 && ps.thisDeviceCanSign === true && ps.canPublish === false && ps.canRotate === true && ps.severalPasskeys === false && ps.allUsed === false, ps);
      check('after the act: nothing overlaps, in the window, texts not clipped, no DID', secLooks(s, did), { ov: lastOverlap, clipped: textsOf(s).filter((n) => s.pieces[n].clip > 1) });
      await S.shot('B3-published');

      // replacing: a No, then a Yes
      const c2 = await S.signCount();
      await S.click('pqRotate');
      q = await S.answerQuestion(false);
      check('Replace: the question names version 2, retiring version 1, that the other devices keep signing with version 1, "three times"; a red yes', q && q.title === 'Replace your quantum-safe keys?' && /^Your webputer asked for this\. keo will make version 2 of your signing keys, which retires version 1 and cannot be undone\. Your other devices keep signing with version 1 until you sign in on each of them, and others will refuse what they sign until then\. Your passkey is asked for three times\. If you did not just press Replace the keys, press Cancel\.$/.test(q.text) && q.yes === 'Replace the keys' && q.safe === false, q);
      s = await S.until((x) => !!x.pieces.pqNoteText && x.pieces.pqRotate && x.pieces.pqRotate.active !== false, 'the note after a No');
      check('a No to Replace: amber "Nothing was replaced: it was not confirmed.", still version 1, no passkey', s.pieces.pqNoteText.text === 'Nothing was replaced: it was not confirmed.' && (await S.bgOf('pqNote')) === AMBER && s.pieces.pqSigning.text === 'Version 1' && (await S.signCount()) === c2, [s.pieces.pqNoteText.text, s.pieces.pqSigning.text]);
      await sleep(10500);
      for (let target = 2; target <= 4; target++) {
        const cc = await S.signCount();
        await S.click('pqRotate');
        q = await S.answerQuestion(true);
        check('(the Yes) the question is put for version ' + target, q && q.title === 'Replace your quantum-safe keys?' && q.text.indexOf('version ' + target + ' of your signing keys, which retires version ' + (target - 1)) >= 0, q && q.text);
        s = await S.until((x) => x.pieces.pqSigning && x.pieces.pqSigning.text === 'Version ' + target && x.pieces.pqNoteText && /^Replaced/.test(x.pieces.pqNoteText.text), 'version ' + target, 90000);
        const pr = (await S.signCount()) - cc;
        check('replacing to version ' + target + ' asked for the passkey THREE times', pr === 3, pr);
        check('version ' + target + ': the green note says "Replaced: version ' + target + ' is in use. You are signed in with it already."; the mail key row is unchanged', s.pieces.pqNoteText.text === 'Replaced: version ' + target + ' is in use. You are signed in with it already.' && s.pieces.pqMail.text === 'Version 1', [s.pieces.pqNoteText.text, s.pieces.pqMail.text]);
        if (target === 2) await S.shot('B4-rotated');
        if (target === 2) {
          // coming back to the tab: what the last press said belongs to that visit (the note is showing now)
          check('(before leaving) the green note of the replacement is showing', !!s.pieces.pqNoteText, Object.keys(s.pieces));
          await S.reenter();
          s = await S.until((x) => !!x.pieces.pqSigning && x.pieces.pqSigning.text === 'Version 2', 'the section after leaving and coming back');
          await sleep(600);
          s = await S.shown();
          check('leaving the Security tab and coming back clears the note of the last press (and still says version 2)', !s.pieces.pqNoteText && s.pieces.pqSigning.text === 'Version 2', Object.keys(s.pieces));
        }
      }
      check('at version 4 nothing can be pressed: no button, and the note says there is no newer version', !s.pieces.pqRotate && !s.pieces.pqPublish && s.pieces.pqAllUsed && s.pieces.pqAllUsed.text === 'There is no newer version to replace them with.', Object.keys(s.pieces));
      ps = await S.pqState();
      check('the shell agrees: version 4, allUsed, no replacement possible', ps.version === 4 && ps.allUsed === true && ps.canRotate === false, ps);
      const c3 = await S.signCount();
      const rot = await S.call('pq.rotate');
      await sleep(500);
      check('pq.rotate at version 4 is refused in words with no question and no passkey', !rot.ok && /no newer version/.test(rot.e) && !(await S.question()) && (await S.signCount()) === c3, rot);
      const again = await S.call('pq.publish');
      check('pq.publish with keys present is refused in words', !again.ok && /already has quantum-safe keys/.test(again.e), again);
      await S.shot('B5-all-used');
      check('(layout) at version 4 nothing overlaps, texts not clipped, no DID', secLooks(s, did), { ov: lastOverlap });

      // a reload: the section reads the kept log again
      await S.open('');
      await S.waitPanel();
      // the copy's switch is a variable the test turned on: a reload puts it back to off, so the section would (rightly) be hidden until it is turned on again
      await S.page.evaluate(() => window.__pqSwitch(true));
      await S.openSettings();
      await S.toSecurity();
      s = await S.until((x) => !!x.pieces.pqSigning, 'the section after a reload');
      check('after a reload the section still says version 4, in green, and no note of the earlier presses', s.pieces.pqSigning.text === 'Version 4' && s.pieces.pqToneText.text === 'Your identity has quantum-safe keys.' && !s.pieces.pqNoteText, [s.pieces.pqSigning.text, s.pieces.pqToneText.text]);
      // coming back to the tab: what the last press said belongs to that visit
      await S.reenter();
      s = await S.until((x) => !!x.pieces.pqSigning, 'the section again');
      check('leaving the tab and coming back shows no old note', !s.pieces.pqNoteText, Object.keys(s.pieces));
    } finally { await S.ctx.close(); }
  }

  // ================================================================== C: the keys alone, the LAST prompt turned down
  phase = 'C';
  {
    const S = await launch(dirC, 'prof-C');
    try {
      const did = await makeIdentity(S, 'Bea');
      await S.page.evaluate(() => window.__pqSwitch(true));
      const st = await S.call('pq.state');
      check('pq.state: the identity already has a mail key (version 1), so the act is "publish", three prompts', st.ok && st.r.show && st.r.mailVersion === 1 && st.r.act === 'publish' && st.r.prompts === 3 && st.r.hasKeys === false, st);
      await S.openSettings();
      await S.toSecurity();
      let s = await S.until((x) => !!x.pieces.pqPublish, 'the section');
      check('the Mail key row says Version 1 and the note says a signing key only, three times', s.pieces.pqMail.text === 'Version 1' && s.pieces.pqSigning.text === 'None yet' && /^Adds one entry to your identity's history and publishes a signing key\. You are asked for your passkey three times\./.test(s.pieces.pqHowPublish.text), [s.pieces.pqMail.text, s.pieces.pqHowPublish.text]);
      // a backup folder that is then taken away: the copy the publication owes cannot be written and the notice must give the RIGHT reason
      let bk = await S.ask('backup.pick', {}, true);
      bk = await S.ask('backup.now', {}, true);
      check('(setup) a backup folder and a first copy', bk.a.ok && (await S.folderFiles()).length === 1, bk.a);
      await S.dropFolder();
      // turn the third prompt down: the page's own get() is wrapped for this act only
      await S.page.evaluate(() => {
        if (!window.__realGet) { window.__realGet = navigator.credentials.get.bind(navigator.credentials); navigator.credentials.get = function (o) { window.__gets = (window.__gets || 0) + 1; if (window.__failAt && window.__gets === window.__failAt) return Promise.reject(new DOMException('turned down by the test', 'NotAllowedError')); return window.__realGet(o); }; }
        window.__gets = 0; window.__failAt = 3;
      });
      const c0 = await S.signCount();
      await S.click('pqPublish');
      const q = await S.answerQuestion(true);
      check('the question says a signing key only and "three times"', q && /publish a signing key for your identity, which cannot be undone\./.test(q.text) && !/mail key/.test(q.text) && /asked for three times\./.test(q.text), q && q.text);
      s = await S.until((x) => x.pieces.pqNoteText && /did not get its new certificate/.test(x.pieces.pqNoteText.text), 'the note about the certificate', 60000).catch(async () => S.shown());   // a fault shows up as a named failure below, not as a stall
      const nt0 = (s.pieces.pqNoteText || {}).text || '';
      check('the keys ARE published (Version 1 on the signing row, a Replace button) and the note is amber: the session did not get its new certificate, sign in again', (s.pieces.pqSigning || {}).text === 'Version 1' && !!s.pieces.pqRotate && (await S.bgOf('pqNote')) === AMBER && /^The keys were added, but this session did not get its new certificate/.test(nt0) && /Sign out and sign in again before you use your identity with others\.$/.test(nt0), [(s.pieces.pqSigning || {}).text, nt0]);
      check('only two prompts were answered (the third was turned down by the test)', (await S.signCount()) - c0 === 2, (await S.signCount()) - c0);
      check('the amber note fits: nothing overlaps, texts not clipped', secLooks(s, did), { ov: lastOverlap, clipped: textsOf(s).filter((n) => s.pieces[n].clip > 1) });
      await S.shot('C1-sign-in-again');
      const nt = await S.call('backup.notice');
      check('the backup notice says a copy is owed and gives the true reason: the quantum-safe keys changed (not "a device was linked")', nt.ok && nt.r.show === true && /Your quantum-safe keys changed after your last backup copy\./.test(nt.r.text || '') && !/device was linked/.test(nt.r.text || ''), nt);
      await S.page.evaluate(() => { window.__failAt = 0; });
    } finally { await S.ctx.close(); }
  }

  // ================================================================== D: the keys alone, all answered; then stand-ins
  phase = 'D';
  {
    const S = await launch(dirD, 'prof-D');
    try {
      const did = await makeIdentity(S, 'Cy');
      await S.page.evaluate(() => window.__pqSwitch(true));
      await S.openSettings();
      await S.toSecurity();
      let s = await S.until((x) => !!x.pieces.pqPublish, 'the section');
      const c0 = await S.signCount();
      await S.click('pqPublish');
      await S.answerQuestion(true);
      s = await S.until((x) => x.pieces.pqNoteText && /^Added\./.test(x.pieces.pqNoteText.text), 'the green note', 90000);
      const pr = (await S.signCount()) - c0;
      note('MEASURED (one run, virtual authenticator): publishing the signing keys alone moved the sign counter by ' + pr + ' (planned: three prompts)');
      check('publishing the signing keys alone asked for the passkey THREE times', pr === 3, pr);
      check('the green note, Version 1 and the mail key still version 1', s.pieces.pqNoteText.text === 'Added. You are signed in with them already.' && s.pieces.pqSigning.text === 'Version 1' && s.pieces.pqMail.text === 'Version 1', [s.pieces.pqNoteText.text, s.pieces.pqSigning.text]);

      // stand-ins: the shell's pqState is replaced for a moment (the section's own code is what is tested here)
      const stand = (patch) => S.page.evaluate((p) => { if (!window.__realPq) window.__realPq = window.keoIdentity.pqState; window.keoIdentity.pqState = () => window.__realPq().then((r) => Object.assign({}, r, p)); }, patch);
      const unstand = () => S.page.evaluate(() => { if (window.__realPq) window.keoIdentity.pqState = window.__realPq; });
      await stand({ thisDeviceCanSign: false });
      await S.reenter();
      s = await S.until((x) => !!x.pieces.pqToneText && /cannot sign with them/.test(x.pieces.pqToneText.text), 'the section with a device that cannot sign');
      check('STAND-IN: keys present but this device cannot sign: amber "Your identity has quantum-safe keys, but this device cannot sign with them."', s.pieces.pqToneText.text === 'Your identity has quantum-safe keys, but this device cannot sign with them.' && (await S.bgOf('pqTone')) === AMBER, s.pieces.pqToneText.text);
      await unstand();
      await stand({ hasKeys: false, canPublish: false, canRotate: false, severalPasskeys: true, version: null });
      await S.reenter();
      s = await S.until((x) => !!x.pieces.pqToneText && /more than one passkey/.test(x.pieces.pqToneText.text), 'the section for several passkeys');
      check('STAND-IN: an identity that needs several passkeys: amber sentence, NO button, no note about pressing', s.pieces.pqToneText.text === 'This identity needs more than one passkey to approve a change, and keo cannot add quantum-safe keys to one yet.' && !s.pieces.pqPublish && !s.pieces.pqRotate && !s.pieces.pqHowPublish, [s.pieces.pqToneText.text, Object.keys(s.pieces)]);
      check('STAND-IN (several passkeys): layout', secLooks(s, did), { ov: lastOverlap });
      await S.shot('D1-several-passkeys');
      await unstand();
      await S.page.evaluate(() => { window.__realPq = window.__realPq || window.keoIdentity.pqState; window.keoIdentity.pqState = () => Promise.reject(new Error('The log could not be read just now.')); });
      await S.reenter();
      s = await S.until((x) => !!x.pieces.pqRetry, 'the red box and Try again');
      check('STAND-IN: a state the shell cannot read: a red box with the shell\'s words and a Try again button; no Add or Replace button', /^Could not read the state of your keys\. The log could not be read just now\.$/.test(s.pieces.pqToneText.text) && (await S.bgOf('pqTone')) === RED && s.pieces.pqRetry.text === 'Try again' && !s.pieces.pqPublish && !s.pieces.pqRotate, [s.pieces.pqToneText.text, Object.keys(s.pieces)]);
      await S.shot('D2-error');
      await unstand();
      await S.click('pqRetry');
      s = await S.until((x) => !!x.pieces.pqSigning, 'the section after Try again');
      check('Try again reads the state again: the section is back with Version 1', s.pieces.pqSigning.text === 'Version 1' && !s.pieces.pqRetry, [s.pieces.pqSigning.text, Object.keys(s.pieces)]);
    } finally { await S.ctx.close(); }
  }

  phase = 'end';
  check('no page error', errors.length === 0, errors.slice(0, 6));
  check('no request left the package', outside.length === 0, outside.slice(0, 6));
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('CRASH [' + phase + '] ' + (e && e.stack || e)); console.log('\n' + passed + ' passed, ' + failed + ' failed before the crash'); process.exit(2); });
