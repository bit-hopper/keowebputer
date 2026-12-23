// WHO SEES EACH PROFILE FIELD, in the profile window on this device (kernel lively.identity.ProfileCard local mode, LocalIdentity profileGet /
// profileSet over the shell's profile.get and profile.set), used the way a person would: Edit, real clicks on the small button each field
// has, Save. What is looked at:
//   - every field has one button on its label row, they all say "Only me", and they do not lie over a field, a counter or the window's edge;
//   - a real click goes to the next choice (Only me, Anyone, Friends, Orbit, Only me), the colour is pink for anything but "Only me";
//   - the three signs go together; a choice made on one tab is still there after another tab and back; Cancel keeps none of it;
//   - Save sends the choices with the fields (the call is watched, only counted) and the shell holds them; the window opened again shows them;
//   - a reload, and a sign-out then a sign-in, keep them;
//   - what a hostile world could ask for through the bridge (a field that is not one, a choice that is not one) is refused and changes nothing;
//   - a shell that answers no choices (an older one) gets a window with no buttons and a save that sends none;
//   - nothing is asked of the network beyond the package; no page error.
// The shell's own rules are in tests/keo-profile-test.js (no browser). NOT covered: the choices doing anything outside this device (nothing
// reads them but the manifest, which nothing sends yet), a real authenticator, a headed run, a narrow window.
// Needs a package whose kernel files hold the local mode of ProfileCard with the who-sees buttons.
// Usage: [KEO_HEADLESS=1] node keo-profile-who-ui-test.js <repo root> <package folder> <work dir>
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
async function waitForWorld(page, kind) {
  let frame = null;
  for (let i = 0; i < 200; i++) {
    frame = worldFrame(page);
    if (frame) { try { if (await frame.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) break; } catch (e) { /* loading */ } }
    frame = null; await sleep(300);
  }
  if (!frame) throw new Error('the world did not start as ' + kind);
  await sleep(2500);
  return frame;
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 12000)) return v; await sleep(250); } }
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, [pick.toString(), arg]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
const WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "ProfileCardWindow"); return ws[ws.length - 1] || null; })()';
const winRect = (frame, str) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); if (!w) return null; let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === s.str && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })(w); return hit; }, { win: WIN, str });
const winPart = (frame, name) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); return w && w.targetMorph && w.targetMorph.get(s.name); }, { win: WIN, name });
const readWin = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })(w.targetMorph || w);
  return { texts, editMode: !!w._editMode, hasEnvelope: !!w._envelope, who: w._editWho ? JSON.parse(JSON.stringify(w._editWho)) : null };
}, WIN);
const cardReady = (frame) => until(async () => { const r = await readWin(frame); return r && r.hasEnvelope && !r.editMode && r.texts.indexOf('Edit') >= 0 ? r : null; }, 30000);
const editReady = (frame) => until(async () => { const r = await readWin(frame); return r && r.editMode && r.texts.indexOf('Save') >= 0 ? r : null; }, 15000);
const typeInto = async (page, frame, name, text) => { await click(page, await winPart(frame, name), 'field ' + name); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); if (text) await page.keyboard.type(text, { delay: 10 }); };
// the who-sees buttons of the form now drawn: their fields, words, colour and where they are (page coordinates), and the boxes they must not lie over
const pills = async (frame) => {
  const off = await (await frame.frameElement()).boundingBox();
  const r = await frame.evaluate((src) => {
    const w = (new Function('return ' + src))(); if (!w) return null;
    const pane = w.targetMorph, pb = pane.renderContext().shapeNode.getBoundingClientRect();
    const box = (m) => { const b = m.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
    const out = { pills: [], others: [], pane: { x: pb.x, y: pb.y, w: pb.width, h: pb.height } };
    (function walk(m) {
      if (m._whoFields) {
        const lab = m.label && m.label.renderContext().shapeNode;
        out.pills.push({ fields: m._whoFields.slice(), text: (m.label && m.label.textString || '').trim(), color: lab ? getComputedStyle(lab).color : null, title: m.renderContext().morphNode.title, rect: box(m) });
        return;
      }
      const shown = m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0;
      // the boxes that carry words or are typed into, other than the long label rows (a label box is as wide as its row by design)
      if (shown && typeof m.textString === 'string' && (m.allowInput || /^\d+ \/ \d+$/.test(m.textString.trim()))) out.others.push({ name: m.name || m.textString.trim().slice(0, 20), rect: box(m) });
      if (shown && m.constructor && /Button/.test(String(m.constructor.type || m.constructor.name || '')) && !m._whoFields) out.others.push({ name: 'button ' + ((m.label && m.label.textString) || '').trim(), rect: box(m) });
      (m.submorphs || []).forEach(walk);
    })(pane);
    return out;
  }, WIN);
  if (!r) return null;
  const shift = (b) => ({ x: b.x + off.x, y: b.y + off.y, w: b.w, h: b.h });
  r.pills.forEach((p) => { p.rect = shift(p.rect); }); r.others.forEach((o) => { o.rect = shift(o.rect); }); r.pane = shift(r.pane);
  return r;
};
const overlap = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const pillFor = (ps, field) => ps && ps.pills.find((p) => p.fields.indexOf(field) >= 0);
const pressPill = async (page, frame, field) => { const ps = await pills(frame); const p = pillFor(ps, field); if (!p) throw new Error('no who-sees button for ' + field + ': ' + JSON.stringify(ps && ps.pills.map((x) => x.fields))); await click(page, p.rect, 'who ' + field); await sleep(250); return pillFor(await pills(frame), field); };
const tab = async (page, frame, name) => { await click(page, await winRect(frame, name), 'tab ' + name); await until(async () => { const ps = await pills(frame); return ps && ps.pills.length ? ps : null; }, 8000); await sleep(300); };
const PINK = 'rgb(204, 0, 87)';

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const profile = path.join(WORK, 'profile-who-' + process.pid);
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless, viewport: { width: 1280, height: 1000 } ,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT));
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    const outside = (from) => requests.slice(from).filter((u) => !/^(chrome-extension|blob|data|about):/.test(u) && !/youtube\.com/.test(u));
    const dialogTypes = [];
    // the browser's own "Leave site?" question on a reload is not the window's: only an alert, a confirm or a prompt is a fault here
    page.on('dialog', (d) => { dialogTypes.push(d.type()); if (d.type() !== 'beforeunload') errors.push('DIALOG ' + d.type() + ' ' + d.message().slice(0, 120)); d.accept().catch(() => {}); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });

    phase = '1 sign in, open the window, Edit';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
    const did = made.did;
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    let r = await keoCall(frame, 'profile.get');
    check('the shell answers a choice for every field, all private, before anything is saved', r.ok && r.r.visibility && Object.keys(r.r.visibility).length === 12 && Object.values(r.r.visibility).every((v) => v === 'private'), r);
    const netFrom = requests.length;
    await frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === 'Identity')[1].find((i) => i[0] === 'My profile ...')[1](); });
    await cardReady(frame);
    // watch (count and keep, change nothing) what the window sends the shell for a save
    const spy = () => frame.evaluate(() => { window.__sets = []; const o = window.keo.call; window.keo.call = function (op, a) { if (op === 'profile.set') window.__sets.push(JSON.parse(JSON.stringify(a))); return o.apply(this, arguments); }; });
    await spy();
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    let e = await editReady(frame);
    check('Edit brings the form, and the window holds the shell\'s choices (all private)', !!e && !!e.who && Object.keys(e.who).length === 12 && Object.values(e.who).every((v) => v === 'private'), e && e.who);
    check('a line under the tabs says what the small buttons are', !!e && e.texts.indexOf('The small button on each field says who can see it. Press it to change.') >= 0, e && e.texts);

    phase = '2 the buttons of the Profile tab';
    let ps = await pills(frame);
    const want = { profile: ['displayName', 'pronouns', 'bio', 'avatarUrl', 'bannerUrl', 'sunSign'], accounts: ['links', 'socialAccounts', 'ethAddress'], orbit: ['orbit'] };
    check('the Profile tab has one button for each of name, pronouns, bio, picture, banner and the signs', !!ps && want.profile.every((f) => !!pillFor(ps, f)) && ps.pills.length === 6, ps && ps.pills.map((p) => p.fields));
    check('the three signs share one button', !!ps && pillFor(ps, 'sunSign') === pillFor(ps, 'moonSign') && pillFor(ps, 'sunSign') === pillFor(ps, 'risingSign') && pillFor(ps, 'sunSign').fields.length === 3, ps && ps.pills.map((p) => p.fields));
    check('every button says "Only me", in grey, with a tooltip saying so', !!ps && ps.pills.every((p) => p.text === 'Only me' && p.color !== PINK && /Who sees this: Only me/.test(p.title)), ps && ps.pills.map((p) => [p.text, p.color, p.title]));
    const ovl = [];
    if (ps) ps.pills.forEach((p) => { ps.others.forEach((o) => { if (overlap(p.rect, o.rect)) ovl.push(p.fields[0] + ' over ' + o.name); }); ps.pills.forEach((q) => { if (q !== p && overlap(p.rect, q.rect)) ovl.push(p.fields[0] + ' over ' + q.fields[0]); }); });
    check('no button lies over a field, a counter, another button or a tab', ovl.length === 0, ovl);
    check('every button lies inside the window', !!ps && ps.pills.every((p) => p.rect.x >= ps.pane.x && p.rect.x + p.rect.w <= ps.pane.x + ps.pane.w && p.rect.y >= ps.pane.y && p.rect.y + p.rect.h <= ps.pane.y + ps.pane.h), ps && ps.pills.map((p) => [p.fields[0], p.rect]));
    await page.screenshot({ path: path.join(WORK, 'who-1-profile-tab.png') });

    phase = '3 pressing a button';
    let p = await pressPill(page, frame, 'displayName');
    check('one press: "Anyone", in pink, tooltip follows', p.text === 'Anyone' && p.color === PINK && /Who sees this: Anyone/.test(p.title), p);
    check('the window holds it', (await readWin(frame)).who.displayName === 'anyone');
    p = await pressPill(page, frame, 'displayName'); const t2 = p.text;
    p = await pressPill(page, frame, 'displayName'); const t3 = p.text;
    check('then "Friends", then "Orbit"', t2 === 'Friends' && t3 === 'Orbit', [t2, t3]);
    p = await pressPill(page, frame, 'displayName');
    check('a fourth press is back to "Only me", in grey', p.text === 'Only me' && p.color !== PINK && (await readWin(frame)).who.displayName === 'private', p);
    check('the other buttons were not touched by those presses', (await pills(frame)).pills.filter((x) => x.fields[0] !== 'displayName').every((x) => x.text === 'Only me'));
    await pressPill(page, frame, 'displayName');                                      // Anyone
    await pressPill(page, frame, 'bio');                                              // Anyone
    p = await pressPill(page, frame, 'sunSign'); p = await pressPill(page, frame, 'sunSign');   // Friends, for all three
    check('a press on the signs button changes all three signs', p.text === 'Friends' && (() => { return true; })() && (await readWin(frame)).who.sunSign === 'friends' && (await readWin(frame)).who.moonSign === 'friends' && (await readWin(frame)).who.risingSign === 'friends', await readWin(frame));
    await pressPill(page, frame, 'pronouns');                                         // Anyone, not saved: for Cancel below
    await typeInto(page, frame, 'pcDisplayName', 'Maya Rivera');
    await typeInto(page, frame, 'pcBio', 'Maps, bikes and long trains.');
    ps = await pills(frame);
    check('typing in the fields leaves the buttons as they were', pillFor(ps, 'displayName').text === 'Anyone' && pillFor(ps, 'bio').text === 'Anyone' && pillFor(ps, 'sunSign').text === 'Friends');

    phase = '4 other tabs, and back';
    await tab(page, frame, 'Accounts');
    ps = await pills(frame);
    check('the Accounts tab has one button for each of the websites, the accounts and the wallet address, all "Only me"', !!ps && ps.pills.length === 3 && want.accounts.every((f) => !!pillFor(ps, f)) && ps.pills.every((x) => x.text === 'Only me'), ps && ps.pills.map((x) => [x.fields[0], x.text]));
    const ovl2 = [];
    if (ps) ps.pills.forEach((q) => { ps.others.forEach((o) => { if (overlap(q.rect, o.rect)) ovl2.push(q.fields[0] + ' over ' + o.name); }); });
    check('and none lies over a field or a button', ovl2.length === 0 && ps.pills.every((x) => x.rect.x + x.rect.w <= ps.pane.x + ps.pane.w), ovl2);
    await page.screenshot({ path: path.join(WORK, 'who-2-accounts-tab.png') });
    await pressPill(page, frame, 'links');                                            // Anyone
    await pressPill(page, frame, 'ethAddress'); await pressPill(page, frame, 'ethAddress'); await pressPill(page, frame, 'ethAddress'); // Orbit
    await tab(page, frame, 'Orbit');
    ps = await pills(frame);
    check('the Orbit tab has one button, for the orbit as a whole, with a line saying what it covers', !!ps && ps.pills.length === 1 && ps.pills[0].fields[0] === 'orbit' && (await readWin(frame)).texts.indexOf('Who sees your orbit (status and spotlights)') >= 0, ps && ps.pills.map((x) => x.fields));
    check('it does not lie over a tab or a chip', !!ps && ps.others.every((o) => !overlap(ps.pills[0].rect, o.rect)), ps && ps.others.map((o) => o.name));
    await page.screenshot({ path: path.join(WORK, 'who-3-orbit-tab.png') });
    p = await pressPill(page, frame, 'orbit'); p = await pressPill(page, frame, 'orbit'); p = await pressPill(page, frame, 'orbit'); // Orbit
    check('the orbit button can be set to "Orbit"', p.text === 'Orbit', p);
    await tab(page, frame, 'Profile');
    ps = await pills(frame);
    check('back on the Profile tab the choices made there are still shown, and the typed words are in the fields', pillFor(ps, 'displayName').text === 'Anyone' && pillFor(ps, 'bio').text === 'Anyone' && pillFor(ps, 'sunSign').text === 'Friends' && pillFor(ps, 'pronouns').text === 'Anyone' && pillFor(ps, 'avatarUrl').text === 'Only me', ps && ps.pills.map((x) => [x.fields[0], x.text]));
    const w1 = await readWin(frame);
    check('the window holds all of them', w1.who.ethAddress === 'orbit' && w1.who.links === 'anyone' && w1.who.orbit === 'orbit' && w1.who.socialAccounts === 'private', w1.who);

    phase = '5 Cancel keeps none of it';
    const sets0 = await frame.evaluate(() => window.__sets.length);
    await click(page, await winRect(frame, 'Cancel'), 'Cancel');
    await cardReady(frame);
    r = await keoCall(frame, 'profile.get');
    check('Cancel: the shell still holds every field private and nothing was sent', r.ok && Object.values(r.r.visibility).every((v) => v === 'private') && r.r.stored === false && (await frame.evaluate(() => window.__sets.length)) === sets0, r);

    phase = '6 Save sends the choices with the fields';
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    e = await editReady(frame);
    check('Edit again starts from what the shell holds (all private), not from the cancelled presses', !!e && Object.values(e.who).every((v) => v === 'private'), e && e.who);
    await pressPill(page, frame, 'displayName');                  // Anyone
    await pressPill(page, frame, 'bio');                          // Anyone
    await pressPill(page, frame, 'sunSign'); await pressPill(page, frame, 'sunSign'); // Friends
    await typeInto(page, frame, 'pcDisplayName', 'Maya Rivera');
    await typeInto(page, frame, 'pcBio', 'Maps, bikes and long trains.');
    await tab(page, frame, 'Accounts'); await pressPill(page, frame, 'links');
    await tab(page, frame, 'Orbit'); await pressPill(page, frame, 'orbit'); await pressPill(page, frame, 'orbit'); await pressPill(page, frame, 'orbit'); // Orbit
    await click(page, await winRect(frame, 'Save'), 'Save');
    await cardReady(frame);
    const sent = await frame.evaluate(() => window.__sets.slice());
    const last = sent[sent.length - 1];
    check('Save made exactly one profile.set, with the fields and the choices for all twelve fields', sent.length === sets0 + 1 && !!last && !!last.who && Object.keys(last.who).length === 12 && last.payload.displayName === 'Maya Rivera', sent);
    check('the choices sent are the ones made', !!last && last.who.displayName === 'anyone' && last.who.bio === 'anyone' && last.who.sunSign === 'friends' && last.who.moonSign === 'friends' && last.who.risingSign === 'friends' && last.who.links === 'anyone' && last.who.orbit === 'orbit' && last.who.pronouns === 'private' && last.who.ethAddress === 'private', last && last.who);
    r = await keoCall(frame, 'profile.get');
    const held = r.ok && r.r.visibility;
    check('the shell holds them', !!held && held.displayName === 'anyone' && held.bio === 'anyone' && held.sunSign === 'friends' && held.moonSign === 'friends' && held.risingSign === 'friends' && held.links === 'anyone' && held.orbit === 'orbit' && held.pronouns === 'private' && held.avatarUrl === 'private' && held.ethAddress === 'private' && held.socialAccounts === 'private', held);
    check('and the fields', r.ok && r.r.payload.displayName === 'Maya Rivera' && r.r.payload.bio === 'Maps, bikes and long trains.', r.ok && r.r.payload.displayName);
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    await editReady(frame);
    ps = await pills(frame);
    check('the window opened again shows them', pillFor(ps, 'displayName').text === 'Anyone' && pillFor(ps, 'bio').text === 'Anyone' && pillFor(ps, 'sunSign').text === 'Friends' && pillFor(ps, 'pronouns').text === 'Only me' && pillFor(ps, 'displayName').color === PINK && pillFor(ps, 'pronouns').color !== PINK, ps && ps.pills.map((x) => [x.fields[0], x.text]));
    // a save that changes only one choice leaves the others, and keeps what was typed
    p = await pressPill(page, frame, 'pronouns');          // Anyone
    await click(page, await winRect(frame, 'Save'), 'Save');
    await cardReady(frame);
    r = await keoCall(frame, 'profile.get');
    check('a second save with one more choice keeps all the earlier ones', r.ok && r.r.visibility.pronouns === 'anyone' && r.r.visibility.displayName === 'anyone' && r.r.visibility.sunSign === 'friends' && r.r.visibility.orbit === 'orbit', r.ok && r.r.visibility);
    check('a save that did not change a field leaves it as it was', r.ok && r.r.payload.displayName === 'Maya Rivera' && r.r.payload.bio === 'Maps, bikes and long trains.');

    phase = '7 a reload, and a sign-out and sign-in';
    await page.reload();
    frame = await waitForWorld(page, 'homestar');
    r = await keoCall(frame, 'profile.get');
    check('after a reload the shell still holds the choices', r.ok && r.r.visibility.displayName === 'anyone' && r.r.visibility.sunSign === 'friends' && r.r.visibility.orbit === 'orbit', r.ok && r.r.visibility);
    await page.evaluate(() => window.keoIdentity.signOut());
    await page.evaluate((d) => window.keoIdentity.signIn({ did: d }), did);
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    r = await keoCall(frame, 'profile.get');
    check('after a sign-out and a sign-in too', r.ok && r.r.visibility.displayName === 'anyone' && r.r.visibility.pronouns === 'anyone' && r.r.visibility.avatarUrl === 'private', r.ok && r.r.visibility);

    phase = '8 a hostile world';
    const refusals = [['a field that is not one', { rogue: 'anyone' }], ['a choice that is not one', { bio: 'public' }], ['the choices as a list', ['bio']], ['a choice that is not text', { bio: 1 }]];
    for (const [name, who] of refusals) {
      const before = (await keoCall(frame, 'profile.get')).r;
      const x = await keoCall(frame, 'profile.set', { payload: { bio: 'changed by a hostile world' }, who });
      const after = (await keoCall(frame, 'profile.get')).r;
      check('refused: ' + name + ', with a sentence, and nothing was saved', x.ok === false && typeof x.e === 'string' && x.e.length > 10 && after.payload.bio === before.payload.bio && JSON.stringify(after.visibility) === JSON.stringify(before.visibility) && after.updated === before.updated, x);
    }
    const noWho = await keoCall(frame, 'profile.set', { payload: { bio: 'plain save' } });
    const kept = (await keoCall(frame, 'profile.get')).r;
    check('a save that sends no choices (what an older window does) leaves every choice as it was', noWho.ok && kept.visibility.displayName === 'anyone' && kept.visibility.orbit === 'orbit' && kept.payload.bio === 'plain save', noWho);

    phase = '9 a shell that answers no choices';
    await spy();                                        // the world was started again by the sign-in: its wrapper is gone
    await frame.evaluate(() => { const li = lively.identity.localIdentity; window.__envOld = li.profileEnvelope; li.profileEnvelope = function (thenDo) { return window.__envOld.call(li, function (err, env) { if (env && env.record) delete env.record.visibility; thenDo(err, env); }); }; });
    await frame.evaluate(() => { const e2 = $world.get('IdentityMenuBarEntry'); e2.morphMenuItems().find((i) => i[0] === 'Identity')[1].find((i) => i[0] === 'My profile ...')[1](); });
    await cardReady(frame);
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    e = await editReady(frame);
    ps = await pills(frame);
    check('the form has no who-sees buttons and no line about them', !!ps && ps.pills.length === 0 && !!e && e.texts.indexOf('The small button on each field says who can see it. Press it to change.') < 0 && e.who === null, ps && ps.pills.length);
    const n0 = await frame.evaluate(() => window.__sets.length);
    await click(page, await winRect(frame, 'Save'), 'Save');
    await cardReady(frame);
    const sent2 = await frame.evaluate((n) => window.__sets.slice(n), n0);
    check('and its Save sends the fields with no choices', sent2.length === 1 && !('who' in sent2[0]), sent2);
    r = await keoCall(frame, 'profile.get');
    check('the choices held by the shell are untouched by it', r.ok && r.r.visibility.displayName === 'anyone' && r.r.visibility.orbit === 'orbit', r.ok && r.r.visibility);

    phase = '10 nothing left the package';
    check('nothing was asked of the network beyond the package', outside(netFrom).length === 0, outside(netFrom));
    check('no page error, no console error and no alert box (dialogs seen: ' + (dialogTypes.join(',') || 'none') + ')', errors.length === 0, errors);
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log(failed ? 'FAILED ' + failed + ' of ' + (passed + failed) : 'ALL ' + passed + ' PASSED (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FATAL in phase ' + phase + ': ' + (e && e.stack || e)); process.exit(2); });
