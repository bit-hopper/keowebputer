// Shared by the browser tests that make an identity THROUGH THE CREATE WINDOW by real clicks and typing (kernel RegisterDialog and BackupStep on the start page):
// keo-createnotice-ui-test.js (virtual authenticator) and keo-pqdecline-real.js (a real one).
//   rig(chromium, pkgDir, profile, WORK, o) -> one browser on one package, with
//     o.headless     run headless (default false)
//     o.virtual      attach a virtual authenticator with PRF (default true; false leaves the OS to answer, for a real-authenticator run)
//     o.note         optional function (what, n) called in Node when the shell page starts a passkey request: what is 'create' or 'get', n counts that kind since the
//                    last `make` began (the page-side wrapper only counts and calls the real function; it announces nothing itself)
//   and the helpers: make(label, mode, decline), shown, click, question, answerQuestion, landedAs, folderFiles, emptyFolder, nonOverlap, insideScreen, close.
// `make(label, mode, decline)` goes from a fresh start page to the create window's LAST step by real clicks: mode 'skip' (Skip without a backup) or 'folder'. With a virtual
// authenticator, `decline` makes the wrapper turn the SECOND `credentials.get` of that create down (the session certificate's: the first signs the inception). With a real
// authenticator the wrapper never refuses anything: a person turns the prompt down, and `decline` only says that they were asked to.
// The page-side wrapper counts the page's `credentials.get` calls (window.__gets) and `credentials.create` calls (window.__creates), reset by `make` just before Create.
// The folder chooser is a STAND-IN (a native chooser cannot be driven): `showDirectoryPicker` hands out a directory handle of the browser's private file system.
const path = require('path');
const { idOfPackage } = require('./two-origins.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rig(chromium, pkgDir, profile, WORK, o) {
  o = o || {};
  const virtual = o.virtual !== false, headless = !!o.headless;
  const ID = idOfPackage(pkgDir);
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1280, height: 800 }, acceptDownloads: true,
    args: [`--disable-extensions-except=${pkgDir}`, `--load-extension=${pkgDir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  await sleep(2500);
  const page = await ctx.newPage();
  const errors = [], outside = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
  // the start page's Musicpod asks for its player script (tests/keo-landing-test.js documents it); nothing else may leave the package
  page.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob|about):/.test(u) && u !== 'https://www.youtube.com/iframe_api') outside.push(u.slice(0, 120)); });
  let cdp = null, authenticatorId = null;
  if (virtual) {
    cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    authenticatorId = (await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } })).authenticatorId;
  }
  if (o.note) await page.exposeFunction('__keoCredNote', (what, n) => { try { o.note(what, n); } catch (e) { /* a note must never break the run */ } });
  await page.addInitScript((canRefuse) => {
    window.__chooser = { calls: 0, folderName: 'keo-backup' };
    window.showDirectoryPicker = async () => { window.__chooser.calls++; const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle(window.__chooser.folderName, { create: true }); };
    // counts the passkey requests of this page; when armed (and only when `canRefuse`, a virtual authenticator) it turns down the SECOND get after the count was reset
    window.__gets = 0; window.__creates = 0; window.__decline = false; window.__declined = 0;
    if (!navigator.credentials) return;                                      // a frame with no credential API: nothing to count there
    ['get', 'create'].forEach((k) => {
      if (!navigator.credentials[k]) return;
      const real = navigator.credentials[k].bind(navigator.credentials);
      navigator.credentials[k] = function (opts) {
        const n = k === 'get' ? ++window.__gets : ++window.__creates;
        if (window.__keoCredNote) { try { window.__keoCredNote(k, n); } catch (e) { /* none */ } }
        if (k === 'get' && canRefuse && window.__decline && n === 2) { window.__decline = false; window.__declined++; return Promise.reject(new DOMException('turned down by the test', 'NotAllowedError')); }
        return real(opts);
      };
    });
  }, virtual);
  const worldFrame = () => page.frames().find((f) => /world\.html$/.test(f.url()));
  const lib = `
    window.mf = (n) => { let h = null; (function w(m) { if (m.name === n && !h) h = m; (m.submorphs || []).forEach(w); })($world); return h; };
    window.dlg = () => window.mf('IdentityRegisterDialog');
  `;
  async function ensureLib(frame) { await frame.evaluate((l) => { if (!window.mf) (0, eval)(l); }, lib); }
  async function waitFor(frame, fn, what, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 30000)) {
      try { await ensureLib(frame); if (await frame.evaluate(fn)) return true; } catch (e) { /* the frame is being replaced */ }
      await sleep(250);
    }
    throw new Error('timed out waiting for ' + what);
  }
  // A fresh start page with the landing page's "Create a passkey" pressed: the window under test is open. The virtual authenticator holds at most three passkeys, so its
  // credentials are cleared first (a known limit of the stand-in; see dev.md section 11).
  async function fresh() {
    await sleep(1200);
    if (virtual) await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
    await page.goto('about:blank');
    await page.goto(`chrome-extension://${ID}/start.html`);
    // an identity made before is still signed in (the session outlives a reload): end it, which reloads the page and shows the start page
    for (let i = 0; i < 40; i++) { await sleep(400); const f0 = worldFrame(); if (!f0) continue; const st = await f0.evaluate(() => (window.keo && keo.call) ? keo.call('session.current', {}, 10000).then((r) => (r ? 'in' : 'out'), () => 'err') : 'wait').catch(() => 'wait'); if (st === 'in') { await f0.evaluate(() => keo.call('session.signOut', {}, 10000).catch(() => {})).catch(() => {}); await sleep(2500); break; } if (st === 'out') break; }
    let frame = null;
    for (let i = 0; i < 120 && !frame; i++) { await sleep(400); frame = worldFrame(); if (frame) { try { if (!(await frame.locator('.kl-create').count())) frame = null; } catch (e) { frame = null; } } }
    await sleep(2000);
    await frame.locator('.kl-create').click();
    await waitFor(frame, () => !!window.mf('bkChoose') || !!window.mf('labelInput'), 'the create window');
    return frame;
  }
  // what the window shows: every named piece with its box on the page, its words, whether its content is clipped
  const shown = (frame) => frame.evaluate(() => {
    const out = { title: null, pieces: {}, win: null };
    const d = window.dlg(); if (!d) return out;
    out.title = d.getTitle ? d.getTitle() : null;
    const wb = d.renderContext().shapeNode.getBoundingClientRect();
    out.win = { x: wb.left, y: wb.top, w: wb.width, h: wb.height, innerW: window.innerWidth, innerH: window.innerHeight };
    (function w(m) {
      if (m.name && /^(bk|registerBtn|registerCancelBtn|labelInput)/.test(m.name)) {
        const n = m.renderContext().shapeNode, b = n.getBoundingClientRect();
        let ink = null, bg = getComputedStyle(n).backgroundColor;
        if (m.getLabel) { const ln = m.label && m.label.renderContext && m.label.renderContext().shapeNode; if (ln) ink = getComputedStyle(ln.querySelector('*') || ln).color; }
        else { const inner = n.querySelector('div, span'); if (inner) ink = getComputedStyle(inner).color; }
        const inner = n.querySelector('div'), clipH = (inner ? inner.scrollHeight : n.scrollHeight) - n.clientHeight;
        out.pieces[m.name] = { x: b.left, y: b.top, w: b.width, h: b.height, text: m.getLabel && m.getLabel() ? m.getLabel() : (m.textString !== undefined ? m.textString : null), ink, bg, clip: clipH };
      }
      (m.submorphs || []).forEach(w);
    })($world);
    // what the dialog holds of the shell's answer to the create call (the world is told only these fields; read them to show that they arrived through the bridge)
    const id = d._bkId || null;
    out.answer = id ? { certSigned: id.certSigned, signInAgain: id.signInAgain, hasWhy: typeof id.certWhy === 'string', label: id.label, did: id.did } : null;
    return out;
  });
  const center = (p) => [p.x + p.w / 2, p.y + p.h / 2];
  async function click(frame, name) {            // a real mouse click on the middle of the named piece
    let s, p;
    for (let i = 0; i < 25 && !p; i++) { s = await shown(frame); p = s.pieces[name]; if (!p) await sleep(200); }
    if (!p) throw new Error('no piece ' + name);
    const off = await page.locator('#world').boundingBox(), [x, y] = center(p);
    await page.mouse.click(off.x + x, off.y + y);
  }
  const question = () => page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent } : null; });
  async function answerQuestion(yes) {
    let q = null; for (let i = 0; i < 60 && !(q = await question()); i++) await sleep(100);
    if (q) await page.locator('#keo-confirm button.' + (yes ? 'yes' : 'no')).click();
    return q;
  }
  const folderFiles = () => page.evaluate(async (n) => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle(n); } catch (e) { return []; } const out = []; for await (const [name, h] of d.entries()) out.push({ name, text: await (await h.getFile()).text() }); return out; }, 'keo-backup');
  const emptyFolder = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); const names = []; for await (const [n] of d.entries()) names.push(n); for (const n of names) await d.removeEntry(n); });
  const nonOverlap = (s, names) => { const ps = names.map((n) => s.pieces[n]).filter(Boolean); for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) { const a = ps[i], b = ps[j]; if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) return false; } return true; };
  const insideScreen = (s) => s.win.x >= 0 && s.win.y >= 0 && s.win.x + s.win.w <= s.win.innerW && s.win.y + s.win.h <= s.win.innerH;
  const pressPriming = async () => { const f = worldFrame(); const pc = await f.evaluate(() => { let h = null; (function w(m) { if (m.getLabel && m.getLabel() === 'Continue' && !/^bk/.test(m.name || '') && !h) h = m; (m.submorphs || []).forEach(w); })($world); if (!h) return null; const b = h.renderContext().shapeNode.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }); if (pc) { const off = await page.locator('#world').boundingBox(); await page.mouse.click(off.x + pc[0], off.y + pc[1]); } };
  // the world frame is replaced after Continue: wait for the home page of the identity with this label
  async function landedAs(label) {
    for (let i = 0; i < 80; i++) { await sleep(500); const f = worldFrame(); try { if (f && await f.evaluate(() => !!(window.keo && keo.init && keo.init.startup && keo.init.startup.kind === 'homestar')) && (await f.evaluate(() => keo.call('session.current', {}, 10000))).label === label) return true; } catch (e) { /* being replaced */ } }
    return false;
  }
  async function make(label, mode, decline, waitMs) {
    const frame = await fresh();
    if (mode === 'folder') {
      await click(frame, 'bkChoose'); await answerQuestion(true);
      await waitFor(frame, () => { const f = window.mf('bkFieldText'); return f && f.textString === 'keo-backup'; }, 'the folder name in the field');
      await sleep(600);
      await click(frame, 'bkContinue');
    } else {
      await click(frame, 'bkSkip'); await sleep(700);
      await click(frame, 'bkSkipAnyway');
    }
    await sleep(1200);
    await click(frame, 'labelInput'); await sleep(300);
    await page.keyboard.type(label, { delay: 60 }); await sleep(300);
    await page.evaluate((d) => { window.__gets = 0; window.__creates = 0; window.__decline = d; window.__declined = 0; }, !!decline && virtual);
    await click(frame, 'registerBtn'); await sleep(1500);
    await pressPriming();
    await waitFor(frame, () => !!window.mf('bkDoneContinue'), 'the last window', waitMs || 90000);
    await sleep(900);
    const s = await shown(frame);
    const counts = await page.evaluate(() => ({ gets: window.__gets, creates: window.__creates, declined: window.__declined }));
    return { frame, s, counts };
  }
  return { page, ctx, errors, outside, ID, worldFrame, make, shown, click, question, answerQuestion, landedAs, folderFiles, emptyFolder, nonOverlap, insideScreen, close: () => ctx.close() };
}

// The words of the amber box the last window shows when the session was not signed by the passkey (kernel BackupStep.showDone, piece `bkSession`), and the one for a
// skipped backup. They are copied here ON PURPOSE: a test that read them from the kernel would pass whatever the kernel said.
const SESSION_TEXT = 'The last passkey step, which signs this session, did not finish. Your identity is made and you are signed in here, but other webputers and signed cards will not accept this session. Sign out and sign in again before you use your identity with others.';
const NO_BACKUP_TEXT = 'No backup was made. If this browser clears its stored data, this identity is lost for good.';

module.exports = { rig, SESSION_TEXT, NO_BACKUP_TEXT };
