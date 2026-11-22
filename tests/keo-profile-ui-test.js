// The identity's own PROFILE on this device (kernel lively.identity.ProfileCard in its local mode over shell/keo-profile.js), used the way a
// person would: opened from the Identity menu, Edit, real clicks and real keys in its fields, a picture chosen through the browser's own file
// chooser and cropped, Save. What is looked at:
//   - before anyone is signed in the profile cannot be asked for; the Identity menu holds "My profile ..." and it opens the window;
//   - the window as it opens: the webName as the name, a short DID instead of a handle, "This device", a "Joined" date, and none of what a host
//     answers for (Friends, Enable encryption, a Domain Handle tab) ; it asks for nothing outside the package and no address fails;
//   - Edit, a name, pronouns and a bio typed, Save: the view shows them and the shell holds them; the home page behind shows the name;
//   - a picture and a banner: chosen with a real file chooser, cropped, kept as small jpeg data (nothing uploaded), shown, removable;
//   - the three signs stepped with real clicks, a website typed in the Accounts tab, and a wallet address that is not one refused;
//   - a reload, and a sign-out then a sign-in: all of it is still there; nothing readable is on the disk (with a control);
//   - what a hostile world could ask for through the bridge (a field that is not one, a script address, an svg picture, a name too long) is
//     refused with a sentence and leaves the profile as it was;
//   - removing the identity removes its profile and leaves another identity's record alone.
// The shell's checks are in tests/keo-profile-test.js (no browser). NOT covered: another person's profile (none can be held yet), the home
// page's cards that still ask a host, a real authenticator, the desktop app, a headed run.
// Needs a package whose kernel files hold the local mode of ProfileCard and the shell files for profile.get and profile.set.
// Usage: [KEO_HEADLESS=1] node keo-profile-ui-test.js <repo root> <package folder> <work dir>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const ID = 'keoapnoighmdpncpbfffhcdgdjgjmpdn';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else failed++; }
const note = (s) => console.log('NOTE ' + s);
const errors = [];
let phase = '0 start';
const headless = !!process.env.KEO_HEADLESS;
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);

// A real picture to choose: a 600 x 400 png made here (a gradient), so the cropper has something to crop
function makePng(w, h) {
  const crcTable = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = (x * 255 / w) | 0; raw[o + 1] = (y * 255 / h) | 0; raw[o + 2] = 160; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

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
// where a morph or DOM node found by `pick` is, in page coordinates (the world sits in an iframe)
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, [pick.toString(), arg]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
// the profile window, its parts by name and its texts by their words
const WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "ProfileCardWindow"); return ws[ws.length - 1] || null; })()';
const winRect = (frame, str) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); if (!w) return null; let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === s.str && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })(w); return hit; }, { win: WIN, str });
const winPart = (frame, name) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); return w && w.targetMorph && w.targetMorph.get(s.name); }, { win: WIN, name });
const readWin = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })(w.targetMorph || w);
  const imgs = []; (function walk(m) { if (m.getImageURL && typeof m.getImageURL === 'function') { try { imgs.push(String(m.getImageURL()).slice(0, 40)); } catch (e) { /* none */ } } (m.submorphs || []).forEach(walk); })(w.targetMorph || w);
  const inp = (n) => { const m = w.targetMorph && w.targetMorph.get(n); return m ? m.textString : undefined; };
  return { title: w.getTitle ? w.getTitle() : null, texts, imgs, editMode: !!w._editMode, local: !!w._local, owner: !!w._isOwner, hasEnvelope: !!w._envelope,
    fields: { name: inp('pcDisplayName'), pronouns: inp('pcPronouns'), bio: inp('pcBio'), site0: inp('pcWebsite0'), eth: inp('pcEthAddress'), sun: inp('pcSunSign'), moon: inp('pcMoonSign'), rising: inp('pcRisingSign') } };
}, WIN);
const cardReady = (frame) => until(async () => { const r = await readWin(frame); return r && r.hasEnvelope && !r.editMode && r.texts.indexOf('Edit') >= 0 ? r : null; }, 30000);
const editReady = (frame) => until(async () => { const r = await readWin(frame); return r && r.editMode && r.texts.indexOf('Save') >= 0 ? r : null; }, 15000);
// type into one of the edit fields: a real click, select what is there, real keys
const typeInto = async (page, frame, name, text) => { await click(page, await winPart(frame, name), 'field ' + name); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); if (text) await page.keyboard.type(text, { delay: 10 }); };
const getProfile = (frame) => keoCall(frame, 'profile.get');
// what the home page shows (every visible text outside the profile window)
const homeTexts = (frame) => frame.evaluate(() => { const out = []; (function walk(m) { if (m.name === 'ProfileCardWindow') return; if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) out.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world); return out; });
const menuEntries = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); const id = e.morphMenuItems().find((i) => i[0] === 'Identity'); return id ? id[1].map((i) => i[0]) : null; });

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const profile = path.join(WORK, 'profile-profile-' + process.pid);
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless, viewport: { width: 1280, height: 1000 }, acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT));
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const requests = [], failedReq = [];
    page.on('request', (r) => requests.push(r.url()));
    page.on('requestfailed', (r) => failedReq.push(r.url().replace(/^chrome-extension:\/\/[a-p]+\//, '<pkg>/').slice(0, 120) + ' ' + ((r.failure() || {}).errorText || '')));
    const outside = (from) => requests.slice(from).filter((u) => !/^(chrome-extension|blob|data|about):/.test(u) && !/youtube\.com/.test(u));
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });

    phase = '1 nobody signed in';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    let r = await keoCall(frame, 'profile.get');
    check('with nobody signed in the profile cannot be read', r.ok === false && /Sign in/.test(r.e), r);
    r = await keoCall(frame, 'profile.set', { payload: { bio: 'x' } });
    check('and cannot be written', r.ok === false && /Sign in/.test(r.e), r);
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
    const did = made.did;
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    r = await getProfile(frame);
    check('signed in, nothing is stored yet: the webName is the name and every other field is empty', r.ok && r.r.payload.displayName === 'Maya' && r.r.stored === false && r.r.payload.bio === '' && r.r.payload.avatarUrl === null && r.r.payload.links.length === 0, r);
    check('the answer says when the identity was made (what "Joined" shows)', r.ok && typeof r.r.joined === 'string' && !isNaN(Date.parse(r.r.joined)), r);

    phase = '2 the window opens';
    const ents = await menuEntries(frame);
    check('the Identity menu holds "My profile ..." right after the DID lines and before "Change webName ..."', !!ents && ents.indexOf('My profile ...') === ents.indexOf('Copy DID') + 1 && ents.indexOf('Change webName ...') === ents.indexOf('My profile ...') + 1, ents);
    const netFrom = requests.length, failFrom = failedReq.length;
    await frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === 'Identity')[1].find((i) => i[0] === 'My profile ...')[1](); });
    let c = await cardReady(frame);
    check('the menu entry opens the profile window, in its local mode, as the owner', !!c && c.local && c.owner, c);
    check('its title is "Profile" (a local identity has no handle to put in it)', !!c && c.title === 'Profile', c && c.title);
    check('it shows the webName as the name, and the DID short instead of a handle', !!c && c.texts.indexOf('Maya') >= 0 && c.texts.some((t) => /^keo:[A-Za-z0-9_-]{4}…[A-Za-z0-9_-]{4}$/.test(t)) && !c.texts.some((t) => /^@/.test(t)), c && c.texts);
    check('it names this device, and "Joined" has a date', !!c && c.texts.indexOf('This device') >= 0 && c.texts.some((t) => /^Joined [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(t)), c && c.texts);
    check('it shows nothing a host answers for: no Friends, no encryption line or button', !!c && !c.texts.some((t) => /^(Friends|Send friend request|Enable encryption|Can receive encrypted postcards|Hasn't set up encryption yet)$/.test(t)), c && c.texts);
    check('it asked for nothing outside the package and no address failed', outside(netFrom).length === 0 && failedReq.slice(failFrom).length === 0, { outside: outside(netFrom), failed: failedReq.slice(failFrom) });

    phase = '3 Edit: a name, pronouns, a bio';
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    let e = await editReady(frame);
    check('Edit brings the form with the name already filled in (the webName)', !!e && e.fields.name === 'Maya' && e.fields.pronouns === '' && e.fields.bio === '', e);
    check('the tabs are Profile, Orbit and Accounts: no Domain Handle (a host verifies those)', !!e && ['Profile', 'Orbit', 'Accounts'].every((t) => e.texts.indexOf(t) >= 0) && e.texts.indexOf('Domain Handle') < 0, e && e.texts);
    await typeInto(page, frame, 'pcDisplayName', 'Maya Rivera');
    await typeInto(page, frame, 'pcPronouns', 'she/her');
    await typeInto(page, frame, 'pcBio', 'Maps, bikes and long trains.');
    e = await readWin(frame);
    check('what was typed is in the three fields', e.fields.name === 'Maya Rivera' && e.fields.pronouns === 'she/her' && e.fields.bio === 'Maps, bikes and long trains.', e.fields);
    await click(page, await winRect(frame, 'Save'), 'Save');
    c = await cardReady(frame);
    check('Save brings the view back with the name, pronouns and bio', !!c && c.texts.indexOf('Maya Rivera') >= 0 && c.texts.indexOf('she/her') >= 0 && c.texts.indexOf('Maps, bikes and long trains.') >= 0, c && c.texts);
    r = await getProfile(frame);
    check('the shell holds them, as stored', r.ok && r.r.stored === true && r.r.payload.displayName === 'Maya Rivera' && r.r.payload.pronouns === 'she/her' && r.r.payload.bio === 'Maps, bikes and long trains.', r);
    check('and the card asked for nothing outside the package while it was edited and saved', outside(netFrom).length === 0 && failedReq.slice(failFrom).length === 0, { outside: outside(netFrom), failed: failedReq.slice(failFrom) });

    phase = '4 a picture and a banner';
    const png = makePng(600, 400);
    const choose = async (which) => {
      await click(page, await winRect(frame, 'Edit'), 'Edit');
      await editReady(frame);
      const labelNow = await readWin(frame);
      const idx = which === 'avatar' ? 0 : 1;
      const rects = await frame.evaluate((src) => { const w = (new Function('return ' + src))(); const out = []; (function walk(m) { if (typeof m.textString === 'string' && /^(Choose|Change)$/.test(m.textString.trim()) && m.renderContext().shapeNode.getBoundingClientRect().width > 0) { const b = m.renderContext().shapeNode.getBoundingClientRect(); out.push({ x: b.x, y: b.y, w: b.width, h: b.height, t: m.textString.trim() }); } (m.submorphs || []).forEach(walk); })(w.targetMorph); return out; }, WIN);
      const off = await (await frame.frameElement()).boundingBox();
      if (rects.length < 2) throw new Error('the picture buttons are not there: ' + JSON.stringify({ rects, texts: labelNow.texts }));
      const b = rects[idx];
      const chooser = page.waitForEvent('filechooser', { timeout: 10000 });
      await page.mouse.click(off.x + b.x + b.w / 2, off.y + b.y + b.h / 2);
      const fc = await chooser;
      await fc.setFiles({ name: which + '.png', mimeType: 'image/png', buffer: png });
      const crop = await until(() => rectOf(frame, () => Array.from(document.querySelectorAll('button')).find((x) => /^Crop/.test(x.textContent))), 10000);
      if (!crop) throw new Error('the cropper did not come up');
      return crop;
    };
    let crop = await choose('avatar');
    check('the cropper\'s button says "Crop", not "Upload" (nothing leaves the device)', !!crop && (await frame.evaluate(() => Array.from(document.querySelectorAll('button')).map((x) => x.textContent).filter((t) => /Crop|Upload/.test(t)))).join() === 'Crop', await frame.evaluate(() => Array.from(document.querySelectorAll('button')).map((x) => x.textContent)));
    await click(page, crop, 'Crop');
    e = await until(async () => { const x = await readWin(frame); return x && x.editMode && x.texts.indexOf('A picture is set.') >= 0 ? x : null; }, 10000);
    check('after cropping, the form says a picture is set and offers Change and Remove', !!e && e.texts.indexOf('Change') >= 0 && e.texts.indexOf('Remove') >= 0, e && e.texts);
    check('the name, pronouns and bio typed before are still in the form (the form was drawn again, not lost)', !!e && e.fields.name === 'Maya Rivera' && e.fields.bio === 'Maps, bikes and long trains.', e && e.fields);
    await click(page, await winRect(frame, 'Save'), 'Save');
    c = await cardReady(frame);
    r = await getProfile(frame);
    const av = r.ok && r.r.payload.avatarUrl;
    check('Save keeps the picture in the profile as small jpeg data, not an address', typeof av === 'string' && /^data:image\/jpeg;base64,/.test(av) && av.length > 500 && av.length < 300000, av && av.slice(0, 40) + ' len ' + (av && av.length));
    check('the view draws that picture as the avatar', !!c && c.imgs.some((u) => /^data:image\/jpeg/.test(u)), c && c.imgs);
    crop = await choose('banner');
    await click(page, crop, 'Crop');
    await until(async () => { const x = await readWin(frame); return x && x.editMode && x.texts.filter((t) => t === 'A picture is set.').length >= 2 ? x : null; }, 10000);
    await click(page, await winRect(frame, 'Save'), 'Save');
    await cardReady(frame);
    r = await getProfile(frame);
    const bn = r.ok && r.r.payload.bannerUrl;
    check('a banner chosen the same way is kept too, wide and small', typeof bn === 'string' && /^data:image\/jpeg;base64,/.test(bn) && bn.length < 400000, bn && bn.length);
    check('picking both left the name and bio alone', r.ok && r.r.payload.displayName === 'Maya Rivera' && r.r.payload.bio === 'Maps, bikes and long trains.', r.ok && r.r.payload);

    // Remove the avatar by a real click
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    await editReady(frame);
    const rm = await frame.evaluate((src) => { const w = (new Function('return ' + src))(); const out = []; (function walk(m) { if (typeof m.textString === 'string' && m.textString.trim() === 'Remove' && m.renderContext().shapeNode.getBoundingClientRect().width > 0) { const b = m.renderContext().shapeNode.getBoundingClientRect(); out.push({ x: b.x, y: b.y, w: b.width, h: b.height }); } (m.submorphs || []).forEach(walk); })(w.targetMorph); return out; }, WIN);
    const off2 = await (await frame.frameElement()).boundingBox();
    await page.mouse.click(off2.x + rm[0].x + rm[0].w / 2, off2.y + rm[0].y + rm[0].h / 2);
    e = await until(async () => { const x = await readWin(frame); return x && x.editMode && x.texts.filter((t) => t === 'No picture yet.').length === 1 ? x : null; }, 10000);
    check('Remove on the avatar row says "No picture yet." and leaves the banner row alone', !!e && e.texts.filter((t) => t === 'A picture is set.').length === 1, e && e.texts);
    await click(page, await winRect(frame, 'Save'), 'Save');
    await cardReady(frame);
    r = await getProfile(frame);
    check('after Save the avatar is gone from the profile and the banner is still there', r.ok && r.r.payload.avatarUrl === null && /^data:image\/jpeg/.test(r.r.payload.bannerUrl), r.ok && { a: r.r.payload.avatarUrl, b: String(r.r.payload.bannerUrl).slice(0, 20) });

    phase = '5 signs, a website, a wallet';
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    await editReady(frame);
    const chevN = (dir, n) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); const hits = []; (function walk(m) { if (typeof m.textString === 'string' && m.textString.trim() === s.dir && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hits.push(m); (m.submorphs || []).forEach(walk); })(w.targetMorph); return hits[s.n]; }, { win: WIN, dir, n });
    await click(page, await chevN('chevron_right', 0), 'Sun next');
    await click(page, await chevN('chevron_left', 1), 'Moon previous');
    e = await readWin(frame);
    check('a click on Sun\'s next arrow steps "Not set" to Aries and one on Moon\'s previous arrow steps it back round to Pisces', /Aries/.test(e.fields.sun) && /Pisces/.test(e.fields.moon) && /Not set|—/.test(e.fields.rising || 'Not set'), e.fields);
    await click(page, await winRect(frame, 'Save'), 'Save');
    c = await cardReady(frame);
    r = await getProfile(frame);
    check('Save keeps the signs and the view shows them', r.ok && r.r.payload.sunSign === 'Aries' && r.r.payload.moonSign === 'Pisces' && r.r.payload.risingSign === '' && !!c && c.texts.some((t) => /Aries/.test(t)) && c.texts.some((t) => /Pisces/.test(t)), { p: r.ok && r.r.payload, texts: c && c.texts });

    await click(page, await winRect(frame, 'Edit'), 'Edit');
    await editReady(frame);
    await click(page, await winRect(frame, 'Accounts'), 'the Accounts tab');
    await until(async () => (await winPart(frame, 'pcWebsite0')), 10000);
    await typeInto(page, frame, 'pcWebsite0', 'example.org/me');
    await click(page, await winRect(frame, 'Save'), 'Save');
    c = await cardReady(frame);
    r = await getProfile(frame);
    check('a website typed without a scheme is kept as an https address, labelled by its host and path', r.ok && r.r.payload.links.length === 1 && r.r.payload.links[0].url === 'https://example.org/me' && r.r.payload.links[0].label === 'example.org/me', r.ok && r.r.payload.links);
    check('the view lists the website', !!c && c.texts.some((t) => /example\.org\/me/.test(t)), c && c.texts);

    await click(page, await winRect(frame, 'Edit'), 'Edit');
    await editReady(frame);
    await click(page, await winRect(frame, 'Accounts'), 'the Accounts tab');
    await until(async () => (await winPart(frame, 'pcEthAddress')), 10000);
    const before = (await getProfile(frame)).r;
    await typeInto(page, frame, 'pcEthAddress', 'not-an-address');
    const dlg0 = dialogs.length;
    await click(page, await winRect(frame, 'Save'), 'Save');
    await sleep(1500);
    e = await readWin(frame);
    const after = (await getProfile(frame)).r;
    check('a wallet address that is not 0x and forty hex digits is not saved: the form stays and the profile is as it was', !!e && e.editMode === true && after.updated === before.updated && after.payload.ethAddress === '', { editMode: e && e.editMode, before: before.updated, after: after.updated });
    check('and the window says why, in its own words (the message reaches the console of the world, where the test reads it)', errors.some((x) => /ETH address must be a 42-character/.test(x)), errors);
    note('the browser showed ' + (dialogs.length - dlg0) + ' dialog(s) for it' + (dialogs.length > dlg0 ? ': ' + dialogs[dlg0] : ''));
    await click(page, await winRect(frame, 'Cancel'), 'Cancel');
    await cardReady(frame);

    // A save the SHELL refuses (the window does not limit the name's length; the shell does): the person is told, the form stays, nothing is kept
    await click(page, await winRect(frame, 'Edit'), 'Edit');
    await editReady(frame);
    const before2 = (await getProfile(frame)).r;
    await typeInto(page, frame, 'pcDisplayName', 'N'.repeat(70));
    await click(page, await winRect(frame, 'Save'), 'Save');
    await sleep(1500);
    e = await readWin(frame);
    const after2 = (await getProfile(frame)).r;
    check('a name the shell refuses (70 characters): the form stays, the person is told in the shell\'s words, nothing is kept', !!e && e.editMode === true && errors.some((x) => /Save failed: The name is too long/.test(x)) && after2.updated === before2.updated && after2.payload.displayName === 'Maya Rivera', { editMode: e && e.editMode, told: errors.filter((x) => /Save failed/.test(x)), before: before2.updated, after: after2.updated });
    await click(page, await winRect(frame, 'Cancel'), 'Cancel');
    c = await cardReady(frame);
    check('Cancel brings the view back with the name that was kept', !!c && c.texts.indexOf('Maya Rivera') >= 0, c && c.texts);

    phase = '6 reload, sign-out, sign-in';
    await page.reload();
    frame = await waitForWorld(page, 'homestar');
    r = await getProfile(frame);
    check('after a reload the profile is all there', r.ok && r.r.payload.displayName === 'Maya Rivera' && r.r.payload.sunSign === 'Aries' && r.r.payload.links.length === 1 && /^data:image/.test(r.r.payload.bannerUrl), r.ok && r.r.payload);
    const hp2 = await until(async () => { const x = await homeTexts(frame); return x.indexOf('Maya Rivera') >= 0 ? x : null; }, 15000);
    check('and the home page comes up with the saved name, bio, signs and website (the webName stays in the menu bar only)', !!hp2 && hp2.some((x) => /Maps, bikes and long trains/.test(x)) && hp2.some((x) => /Aries/.test(x)) && hp2.some((x) => /↗ example\.org\/me/.test(x)) && hp2.some((x) => /she\/her/.test(x)), hp2 || (await homeTexts(frame)));
    const banner = await frame.evaluate(() => Array.from(document.querySelectorAll('*')).some((n) => /data:image\/jpeg;base64/.test(n.style && n.style.background || '')));
    check('and its banner is the picture that was saved (a data picture drawn by the page, no address)', banner === true, banner);
    await frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === 'Identity')[1].find((i) => i[0] === 'My profile ...')[1](); });
    c = await cardReady(frame);
    check('the window opens on the saved profile', !!c && c.texts.indexOf('Maya Rivera') >= 0 && c.texts.indexOf('she/her') >= 0, c && c.texts);
    await page.evaluate(() => window.keoIdentity.signOut());
    r = await page.evaluate(() => window.keoProfile.get().then((x) => ({ ok: true, x }), (e) => ({ ok: false, e: e.message })));
    check('after sign-out the profile cannot be read', r.ok === false && /Sign in/.test(r.e), r);
    await page.evaluate((d) => window.keoIdentity.signIn({ did: d }), did);
    r = await page.evaluate(() => window.keoProfile.get().then((x) => ({ ok: true, x }), (e) => ({ ok: false, e: e.message })));
    check('after signing in again it is all there', r.ok && r.x.payload.displayName === 'Maya Rivera' && r.x.payload.bio === 'Maps, bikes and long trains.', r);

    phase = '7 what a hostile world could ask for';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    const base = (await getProfile(frame)).r;
    const bad = [['a field that is not one', { isAdmin: true }, /"isAdmin"/], ['a script address as a link', { links: [{ url: 'javascript:alert(1)' }] }, /http/],
      ['an svg picture', { avatarUrl: 'data:image/svg+xml;base64,QUJD' }, /jpeg, png or webp/], ['a picture on the web', { bannerUrl: 'https://example.com/a.jpg' }, /jpeg, png or webp/],
      ['a name of 65 characters', { displayName: 'x'.repeat(65) }, /too long/], ['a sign that is not one', { sunSign: 'Ophiuchus' }, /twelve signs/], ['a bio with a control character', { bio: 'a\u0001' }, /character/]];
    for (const [what, p, re] of bad) {
      const x = await keoCall(frame, 'profile.set', { payload: Object.assign({ bio: 'changed in the same call' }, p) });
      check('refused with a sentence: ' + what, x.ok === false && re.test(x.e), x);
    }
    const kept = (await getProfile(frame)).r;
    check('and none of those left a trace (the bio in the same calls was not kept either)', JSON.stringify(kept.payload) === JSON.stringify(base.payload) && kept.updated === base.updated, { base: base.updated, kept: kept.updated });
    r = await keoCall(frame, 'profile.set', {});
    check('a save with no payload is refused', r.ok === false, r);

    phase = '8 on disk';
    await page.evaluate(() => {
      window.__scan = (words) => new Promise((res, rej) => {
        const q = indexedDB.open('keo-profile');
        q.onerror = () => rej(q.error);
        q.onsuccess = () => {
          const db = q.result, t = db.transaction('records', 'readonly'), s = t.objectStore('records'), k = s.getAllKeys(), v = s.getAll();
          t.oncomplete = () => {
            let hay = k.result.join('\n'); v.result.forEach((x) => { hay += '\n' + Array.from(new Uint8Array(x.ct)).map((b) => String.fromCharCode(b)).join(''); });
            db.close(); res({ records: k.result.length, found: words.filter((w) => hay.indexOf(w) >= 0), bytes: hay.length });
          };
        };
      });
    });
    const scan = await page.evaluate(() => window.__scan(['Rivera', 'Maps, bikes', 'example.org', 'Aries', 'data:image', 'she/her']));
    check('the record is on disk and none of the profile can be read in it (name, bio, website, sign, pronouns, picture)', scan.records === 1 && scan.found.length === 0 && scan.bytes > 1000, scan);
    const ctl = await page.evaluate((d) => window.__scan([d]), did);
    check('(control) the same scan finds the one thing that is meant to be readable, the identity in the key', ctl.found.length === 1 && ctl.found[0] === did, ctl);

    phase = '9 removing the identity';
    await page.evaluate(() => new Promise((res, rej) => { const q = indexedDB.open('keo-profile'); q.onerror = () => rej(q.error); q.onsuccess = () => { const db = q.result, t = db.transaction('records', 'readwrite'); t.objectStore('records').put({ iv: new Uint8Array(12), ct: new Uint8Array([1, 2, 3]) }, 'did:keo:decoy-two'); t.oncomplete = () => { db.close(); res(); }; }; }));
    await page.bringToFront();
    const pend = keoCall(frame, 'identity.remove', { did }).catch(() => ({}));
    await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 15000 });
    await page.click('#keo-confirm button[data-ans="yes"]');
    let left = null;
    for (let i = 0; i < 80 && !(left && left.ids === 0); i++) {
      await sleep(500);
      left = await page.evaluate(async () => { const ids = (await window.keoIdentity.list()).length; const keys = await new Promise((res, rej) => { const q = indexedDB.open('keo-profile'); q.onerror = () => rej(q.error); q.onsuccess = () => { const db = q.result, t = db.transaction('records', 'readonly'), k = t.objectStore('records').getAllKeys(); t.oncomplete = () => { db.close(); res(k.result); }; }; }); return { ids, keys }; }).catch(() => null);
    }
    check('removing the identity removed its profile and left the other identity\'s record alone', !!left && left.ids === 0 && left.keys.length === 1 && left.keys[0] === 'did:keo:decoy-two', left);
    await Promise.race([pend, sleep(1000)]);

    const unload = errors.filter((x) => /Blocked attempt to show a 'beforeunload' confirmation/.test(x));
    if (unload.length) note('the browser blocked ' + unload.length + ' "Leave site?" prompt(s) while the test itself navigated');
    const mine = errors.filter((x) => !/youtube\.com|Geolocation access|ETH address must be a 42-character|Save failed: The name is too long/.test(x) && !unload.includes(x));
    check('no page error and no console error in any step', mine.length === 0, mine.slice(0, 5));
  } catch (err) {
    console.log('FATAL [' + phase + '] ' + (err && err.stack || err)); failed++;
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED ' + failed + ', passed ' + passed : 'ALL ' + passed + ' PASSED') + ' (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
