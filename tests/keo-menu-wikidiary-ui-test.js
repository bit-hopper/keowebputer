// The "Wiki" and "Diary" entries of the menu bar's Identity dropdown (kernel lively.identity.MenuBarEntry openWiki and openDiary), with a
// local identity signed in. What is looked at:
//   - nobody signed in: the dropdown holds neither entry;
//   - signed in: both are in the TOP level of the dropdown, right after "My files" and in the order Wiki, Diary, and not in the Identity submenu;
//   - Diary does what Create > Template > Diary in My worlds does: ONE My worlds window opens on the form "New Diary world" with its Name box;
//     the window's first list of worlds arrives AFTER the form is drawn (the shell's answer is held for 1.5 s here, only delayed and counted)
//     and must not draw over it; Back leads to "Choose a template"; asking again while the window is open leaves one window and shows the form
//     again; a name typed and Create pressed make a world from the Diary template (the Diary card is in the new world; the shell lists the
//     world with the template "diary");
//   - Wiki goes to the person's wiki index (a world of its own, start kind wikiindex) and does NOT raise the new-page dialog.
// The entries are called as the menu would call them (the item's own function), not by a click on the drawn dropdown; the Create form is
// used by real clicks and real keys. NOT covered: a real authenticator, a headed run, a person's eyes, a narrow window, the desktop app, the
// dropdown drawn and clicked, an identity that is not local.
// Needs a package whose kernel holds openWiki and openDiary in MenuBarEntry.
// Usage: [KEO_HEADLESS=1] node keo-menu-wikidiary-ui-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const ID = 'keoapnoighmdpncpbfffhcdgdjgjmpdn';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else failed++; }
const errors = [];
let phase = '0 start';
const headless = !!process.env.KEO_HEADLESS;
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 15000)) return v; await sleep(250); } }
// the world frame once its start kind is `kind` (the frame is replaced by every move, so it is looked for again each time)
async function waitForWorld(page, kind) {
  const f = await until(async () => { const fr = worldFrame(page); return fr && (await fr.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) ? fr : null; }, 60000);
  if (!f) throw new Error('the world did not start as ' + kind);
  await sleep(2500);
  return f;
}
const menuItems = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); return e.morphMenuItems().map((i) => i[0]); });
const identityItems = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); const id = e.morphMenuItems().find((i) => i[0] === 'Identity'); return id ? id[1].map((i) => i[0]) : null; });
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === l)[1](); }, label);
// My worlds windows, and the texts drawn in the first of them
const windows = (frame) => frame.evaluate(() => $world.submorphs.filter((m) => m.name === 'WorldsBrowser').length);
const winTexts = (frame) => frame.evaluate(() => {
  const w = $world.submorphs.filter((m) => m.name === 'WorldsBrowser')[0]; if (!w) return null;
  const out = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) out.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })(w);
  return out;
});
// where a named part of the My worlds window is, in page coordinates (the world sits in an iframe)
async function partRect(page, frame, name) {
  const r = await frame.evaluate((n) => { const w = $world.submorphs.filter((m) => m.name === 'WorldsBrowser')[0]; const m = w && w.get(n); if (!m) return null; const b = m.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, name);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const profile = path.join(WORK, 'menu-wikidiary-' + process.pid);
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT));
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });

    phase = '1 nobody signed in';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    // the gate has no menu bar, so an entry is made from its spec only to read the items it would offer (it is not put in the world)
    let items = await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.MenuBarEntry').toRun(() => res(lively.BuildSpec('lively.identity.MenuBarEntry').createMorph().morphMenuItems().map((i) => i[0])))));
    check('nobody signed in: the dropdown holds neither Wiki nor Diary (and does offer signing in)', items.indexOf('Wiki') < 0 && items.indexOf('Diary') < 0 && items.indexOf('sign in') >= 0, items);

    phase = '2 signed in, the dropdown';
    await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    items = await menuItems(frame);
    const sub = await identityItems(frame);
    const at = items.indexOf('My files');
    check('signed in: Wiki and Diary are in the top level, right after My files, in that order', at >= 0 && items[at + 1] === 'Wiki' && items[at + 2] === 'Diary', items);
    check('and the entry after them is Messages: postcards are reached from the homestar\'s card, so there is no Postcards entry', items[at + 3] === 'Messages' && items.indexOf('Postcards') < 0, items);
    check('neither is in the Identity submenu, and nor is Postcards', Array.isArray(sub) && sub.indexOf('Wiki') < 0 && sub.indexOf('Diary') < 0 && sub.indexOf('Postcards') < 0 && sub.indexOf('My profile ...') >= 0, sub);

    phase = '3 Diary';
    // The shell's list of worlds is answered 1.5 s late (only delayed and counted), so the window's first list arrives after the form is drawn.
    await frame.evaluate(() => {
      const li = lively.identity.localIdentity, orig = li.worldList; window.__listCalls = 0; window.__listAnswered = 0; window.__origWorldList = orig;
      li.worldList = function (cb) { window.__listCalls++; return orig.call(li, function () { const a = arguments; setTimeout(() => { window.__listAnswered++; cb.apply(null, a); }, 1500); }); };
    });
    // control: a freshly opened My worlds window DOES draw its list when the delayed answer arrives (so the guard that kept the list off the
    // form below is not a list that never comes); the window is closed again before Diary is asked for
    await menuClick(frame, 'My worlds');
    const listShown = await until(async () => frame.evaluate(() => { const w = $world.submorphs.filter((m) => m.name === 'WorldsBrowser')[0]; return !!(w && w.get('worldsList')); }), 8000);
    check('control: a fresh My worlds window draws its list once the delayed answer comes', !!listShown && (await windows(frame)) === 1, await winTexts(frame));
    await frame.evaluate(() => { $world.submorphs.filter((m) => m.name === 'WorldsBrowser').forEach((m) => m.remove()); window.__listAnswered = 0; window.__listCalls = 0; });
    await menuClick(frame, 'Diary');
    const form = await until(async () => { const t = await winTexts(frame); return t && t.indexOf('New Diary world') >= 0 ? t : null; }, 15000);
    check('Diary opens My worlds on the form "New Diary world", with its Name box', !!form && form.indexOf('Name') >= 0 && !!(await partRect(page, frame, 'createNameInput')), form);
    check('there is one My worlds window', (await windows(frame)) === 1, await windows(frame));
    const answered = await until(async () => (await frame.evaluate(() => window.__listAnswered)) >= 1, 8000);
    await sleep(600);
    const after = await winTexts(frame);
    check('the first list of worlds was asked for and answered after the form was drawn (the delay worked)', !!answered && (await frame.evaluate(() => window.__listCalls)) >= 1, await frame.evaluate(() => [window.__listCalls, window.__listAnswered]));
    check('and it did not draw over the form: the form is still there and no list is', after && after.indexOf('New Diary world') >= 0 && after.indexOf('Create') >= 0 && !(await frame.evaluate(() => { const w = $world.submorphs.filter((m) => m.name === 'WorldsBrowser')[0]; return !!(w && w.get('worldsList')); })), after);
    await frame.evaluate(() => { lively.identity.localIdentity.worldList = window.__origWorldList; });

    await menuClick(frame, 'Diary');
    const form2 = await until(async () => { const t = await winTexts(frame); return t && t.indexOf('New Diary world') >= 0 ? t : null; }, 8000);
    check('asking for Diary while the window is open leaves one window and shows the form again', !!form2 && (await windows(frame)) === 1, await windows(frame));

    // Back goes to the template list, as from the picker
    let r = await partRect(page, frame, 'createNameInput');
    const backAt = await frame.evaluate(() => { const w = $world.submorphs.filter((m) => m.name === 'WorldsBrowser')[0]; let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === '← Back') { const b = m.renderContext().shapeNode.getBoundingClientRect(); hit = { x: b.x, y: b.y, w: b.width, h: b.height }; } (m.submorphs || []).forEach(walk); })(w); return hit; });
    const off = await (await frame.frameElement()).boundingBox();
    await page.mouse.click(off.x + backAt.x + backAt.w / 2, off.y + backAt.y + backAt.h / 2);
    const tpl = await until(async () => { const t = await winTexts(frame); return t && t.indexOf('Choose a template') >= 0 ? t : null; }, 8000);
    check('Back leads to the template list ("Choose a template", Diary among the rows)', !!tpl && tpl.indexOf('Diary') >= 0, tpl);

    // and the form makes a Diary world, by real clicks and keys
    await menuClick(frame, 'Diary');
    await until(async () => !!(await partRect(page, frame, 'createNameInput')), 8000);
    r = await partRect(page, frame, 'createNameInput');
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
    await page.keyboard.type('Dear diary', { delay: 25 });
    const btn = await partRect(page, frame, 'createSubmitBtn');
    await page.mouse.click(btn.x + btn.w / 2, btn.y + btn.h / 2);
    const diaryFrame = await until(async () => { const f = worldFrame(page); return f && (await f.evaluate(() => !!(window.$world && $world.get && $world.get('Diary') && window.keo && keo.init && keo.init.startup && keo.init.startup.kind !== 'homestar'))) ? f : null; }, 60000);
    check('Create makes a world from the Diary template: the Diary card is in the new world', !!diaryFrame);
    if (diaryFrame) {
      await sleep(2500);
      const list = await keoCall(diaryFrame, 'world.list');
      const mine = list.ok && (list.r.worlds || list.r).find ? (list.r.worlds || list.r).find((w) => w.name === 'Dear diary') : null;
      check('and the shell lists the world "Dear diary" with the template diary', !!mine && mine.template === 'diary', list);
      frame = diaryFrame;
    }

    phase = '4 Wiki';
    if (diaryFrame) {
      const before = requests.length;
      await menuClick(frame, 'Wiki');
      const wiki = await waitForWorld(page, 'wikiindex').catch(() => null);
      check('Wiki goes to the wiki index (a world of its own, start kind wikiindex)', !!wiki);
      if (wiki) {
        await sleep(1500);
        const dlg = await wiki.evaluate(() => { const d = $world.newWikiPageDialog; return !!(d && d.world && d.world()); });
        check('and does not raise the new-page dialog', dlg === false, dlg);
        const idx = await wiki.evaluate(() => !!(lively.identity.WikiIndex && lively.identity.WikiIndex.current));
        check('the index is running', idx);
        const out = requests.slice(before).filter((u) => !/^(chrome-extension|blob|data|about):/.test(u) && !/youtube\.com/.test(u));
        check('nothing was asked of the network outside the package', out.length === 0, out);
      }
    }
    check('no page error', errors.length === 0, errors);
  } catch (e) {
    check('the run finished', false, String(e && e.stack || e));
  }
  await ctx.close();
  console.log(`\n${failed ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed} failed (${headless ? 'headless' : 'headed'})`);
  process.exit(failed ? 1 : 0);
})();
