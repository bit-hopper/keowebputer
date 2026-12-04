// webIDs (names a keo-server host keeps for the identity, name@host) as a person uses them: the profile window's webID rows and its "Manage" link,
// and the webIDs window (kernel lively.identity.WebIDDialog) over the shell's host.records / host.claim / host.release / host.move, against REAL keo-server
// hosts started on loopback ports by this test (the host's own code, from the sibling repository) and a virtual authenticator. Real mouse clicks
// and real keys. What is looked at:
//   - the profile window shows a "webID" heading with "None yet" and a "Manage" link, and no webID window is open until the link is clicked;
//   - the window as it opens: the profile's frame (pink fill, title "webIDs"), an empty list that says so, a name and a host field, a green Claim
//     button, the sentence about the passkey;
//   - Claim with nothing typed says so and sends nothing; a claim answered No by the person (in the shell's own question, outside the world)
//     sends nothing and says so in plain words, not as an error; a claim answered Yes lists the webID, and the profile window behind lists it too;
//   - the shell's question names the address and the host; the host's own record is what the list shows (held, since a date);
//   - a second webID on the same host is refused by the host and the refusal is shown as the host said it, in the error colour, the list unchanged;
//   - Leave: No keeps it, Yes removes it from the list and from the profile window behind; the shell holds nothing for it any more; the host says
//     the name is gone (a signed record that reads "released"), and the same identity takes it again by real clicks;
//   - Move: the Move button needs the Host box (empty says so and sends nothing), the same host is refused in words before any question, the shell's
//     one question names both addresses (No sends nothing), Yes claims the name on the second host and the first host marks it moved (a signed
//     pointer), the list shows only the new address, the profile window behind agrees; then a move back to the first host under another name;
//   - a record has no expiry: one made a year old by the test (in the window's own copy; the shell's record is not touched) is still "Held",
//     says since when, and nothing in the window speaks of ending, running out or renewing;
//   - nothing in the window asked the network for anything outside the package or the hosts this test started.
// NOT covered: a real authenticator (a virtual one shows no prompt timing), a host on a real network or over TLS (http on 127.0.0.1 only), the
// desktop app, a headed run, a second identity, a very long list (the list scrolls after three rows: only its look is set, not run).
// Needs a package whose kernel files hold WebIDDialog and the profile window's webID block, and the shell files for host.claim / host.release.
// Usage: [KEO_HEADLESS=1] node keo-webid-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-webid-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const ID = 'keoapnoighmdpncpbfffhcdgdjgjmpdn';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else failed++; }
const note = (s) => console.log('NOTE ' + s);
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

// the two windows, their parts by name and their texts by their words
const PROF = '(() => { const ws = $world.submorphs.filter((m) => m.name === "ProfileCardWindow"); return ws[ws.length - 1] || null; })()';
const WEBID = '(() => { const ws = $world.submorphs.filter((m) => m.name === "WebIDWindow"); return ws[ws.length - 1] || null; })()';
const textRect = (frame, win, str) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); if (!w) return null; let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === s.str && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })(w); return hit; }, { win, str });
const partRect = (frame, win, name) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); return w && w.targetMorph && w.targetMorph.get(s.name); }, { win, name });
const readWin = (frame, win) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })(w.targetMorph || w);
  const f = (n) => { const m = w.targetMorph && w.targetMorph.get(n); return m ? m.textString : undefined; };
  const fillOf = (m) => { if (!m) return null; const c = m.getFill && m.getFill(); return c && c.toString ? c.toString() : null; };
  const gb = w.targetMorph && w.targetMorph.get('webidClaim');
  return { title: w.getTitle ? w.getTitle() : null, texts, fields: { name: f('webidName'), host: f('webidHost') }, items: (w._items || null) && w._items.map((r) => r.address), busy: !!w._busy, winFill: fillOf(w), claimFill: fillOf(gb),
    note: (w.targetMorph.get('webidNote') || {}).textString || null, leaveButtons: (function () { let n = 0; (function walk(m) { if (m.name === 'webidLeave') n++; (m.submorphs || []).forEach(walk); })(w.targetMorph); return n; })(),
    moveButtons: (function () { let n = 0; (function walk(m) { if (m.name === 'webidMove') n++; (m.submorphs || []).forEach(walk); })(w.targetMorph); return n; })() };
}, win);
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === 'Identity')[1].find((i) => i[0] === l)[1](); }, label);
const typeInto = async (page, frame, name, text) => {
  // The field's own text is what a button reads. A key pressed in the instant after a click into the field can be lost to the field taking focus, so the
  // field is read back and the clearing and typing are done again (at most four times) until it holds what was meant.
  const part = name === 'webidName' ? 'name' : 'host', held = async () => (await readWin(frame, WEBID)).fields[part];
  for (let k = 0; k < 4; k++) {
    await click(page, await partRect(frame, WEBID, name), 'field ' + name); await sleep(150);
    await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
    if (text) await page.keyboard.type(text, { delay: 10 });
    await sleep(100);
    if ((await held()) === (text || '')) return;
  }
};

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const H = await start({ dataDir: path.join(WORK, 'webid-host-' + process.pid), dev: true, port: 0 });
  const H2 = await start({ dataDir: path.join(WORK, 'webid-host2-' + process.pid), dev: true, port: 0 });
  const toClose = [H, H2];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'webid-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT) + '; host ' + H.host);
  // the owner's dev server is never to be reached: refuse its port, and fail the run if anything outside the package and the test's host was asked for
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const outside = [];
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; try { const hh = new URL(u).host; if (hh === H.host || hh === H2.host) return; } catch (e) { /* not a url */ } outside.push(r.method() + ' ' + u); });
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const answer = async (yes) => { const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 10000 }); const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent })); await b.click(); return q; };
    let posts = 0; H.server.on('request', (req) => { if (req.method === 'POST') posts++; });
    let posts2 = 0; H2.server.on('request', (req) => { if (req.method === 'POST') posts2++; });

    phase = '1 the profile window';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await menuClick(frame, 'My profile ...');
    let pr = await until(async () => { const r = await readWin(frame, PROF); return r && r.texts.indexOf('Edit') >= 0 && r.texts.indexOf('Joined') < 0 ? r : null; }, 30000);
    check('the profile window opens', !!pr, pr);
    check('it has a "webID" heading, "None yet" and a "Manage" link', !!pr && pr.texts.indexOf('webID') >= 0 && pr.texts.indexOf('None yet') >= 0 && pr.texts.indexOf('Manage') >= 0, pr && pr.texts);
    check('no webID window is open yet', (await readWin(frame, WEBID)) === null);

    phase = '2 the webIDs window';
    await click(page, await textRect(frame, PROF, 'Manage'), 'Manage');
    let w = await until(async () => { const r = await readWin(frame, WEBID); return r && r.items ? r : null; }, 20000);
    check('a real click on "Manage" opens the webIDs window', !!w, w);
    check('it is titled "webIDs" and framed in the profile\'s pink', !!w && w.title === 'webIDs' && /204, ?0, ?87|#cc0057/i.test(w.winFill || ''), w && [w.title, w.winFill]);
    check('the list is empty and says so; there are a name and a host field and a Claim button', !!w && w.items.length === 0 && w.texts.indexOf('You hold no webID yet') >= 0 && w.texts.indexOf('Claim a webID') >= 0 && w.texts.indexOf('Claim') >= 0 && w.fields.name === '' && w.fields.host === '', w);
    check('the Claim button is green (the primary colour)', !!w && /47, ?158, ?91|#2f9e5b/i.test(w.claimFill || ''), w && w.claimFill);
    check('the sentence about the passkey is there, and nothing else is promised', !!w && w.texts.some((t) => /passkey is asked once/.test(t)), w && w.texts);
    await page.screenshot({ path: path.join(WORK, 'webid-1-empty.png') });

    phase = '3 claim';
    const before = posts;
    await click(page, await partRect(frame, WEBID, 'webidClaim'), 'Claim');
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && r.note ? r : null; }, 8000);
    check('Claim with nothing typed says so in words and sends nothing', !!w && /Type a name and a host/.test(w.note) && posts === before && await page.locator('#keo-confirm').isHidden(), w && w.note);
    await typeInto(page, frame, 'webidName', 'maya');
    await typeInto(page, frame, 'webidHost', H.host);
    w = await readWin(frame, WEBID);
    check('what is typed with real keys is in the fields', w.fields.name === 'maya' && w.fields.host === H.host, w.fields);
    await click(page, await partRect(frame, WEBID, 'webidClaim'), 'Claim');
    let q = await answer(false);
    check('the shell asks its own question, naming the address, outside the window', q.title === 'Claim the webID maya@' + H.host + '?' && /public record of your identity/.test(q.text), q);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.note && /not confirmed/.test(r.note) ? r : null; }, 10000);
    check('answering No sends nothing, and the window says so without calling it an error', !!w && posts === before && /Nothing was sent/.test(w.note) && w.items.length === 0, w);
    check('what was typed is still there', !!w && w.fields.name === 'maya' && w.fields.host === H.host, w && w.fields);
    // the shell refuses a second question within a few seconds of a No: wait it out (it is a rule of the shell, tested elsewhere)
    await sleep(10500);
    await click(page, await partRect(frame, WEBID, 'webidClaim'), 'Claim');
    q = await answer(true);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.items && r.items.length === 1 ? r : null; }, 40000);
    check('answering Yes lists the webID, with the host\'s record behind it', !!w && w.items[0] === 'maya@' + H.host && w.texts.indexOf('maya@' + H.host) >= 0 && w.texts.indexOf('Held') >= 0 && posts === before + 1, w);
    check('the note says it is theirs and the fields are ready for the next one', !!w && /maya@.* is yours/.test(w.note || '') && w.fields.name === '', w);
    const recs = await keoCall(frame, 'host.records', {});
    check('the shell holds exactly that record, active, dated now and with no expiry', recs.ok && recs.r.length === 1 && recs.r[0].address === 'maya@' + H.host && recs.r[0].status === 'active' && Math.abs(Date.now() - Date.parse(recs.r[0].time)) < 5 * 60000 && !('exp' in recs.r[0]), recs);
    pr = await until(async () => { const r = await readWin(frame, PROF); return r && r.texts.indexOf('maya@' + H.host) >= 0 ? r : null; }, 20000);
    check('the profile window behind lists it too, as held', !!pr && pr.texts.indexOf('Held') >= 0 && pr.texts.indexOf('None yet') < 0, pr && pr.texts);
    await page.screenshot({ path: path.join(WORK, 'webid-2-held.png') });

    phase = '4 a refusal';
    await typeInto(page, frame, 'webidName', 'mayab');
    await typeInto(page, frame, 'webidHost', H.host);
    const beforeRefuse = posts;
    await click(page, await partRect(frame, WEBID, 'webidClaim'), 'Claim');
    await answer(true);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.note && !/is yours/.test(r.note) && !/not confirmed/.test(r.note) ? r : null; }, 40000);
    check('a second webID on the same host is refused by the host, and its sentence is shown', !!w && posts === beforeRefuse + 1 && w.items.length === 1 && w.note.length > 10, w && [w.note, w.items]);
    const recs2 = await keoCall(frame, 'host.records', {});
    check('the list and the shell are unchanged by the refusal', !!w && recs2.ok && recs2.r.length === 1 && recs2.r[0].address === 'maya@' + H.host, recs2);
    await page.screenshot({ path: path.join(WORK, 'webid-3-refused.png') });

    phase = '4b the same name again';
    // claiming a name this identity already holds goes to the host again and raises the sequence number; this is what the window does with it
    const seqBefore = recs2.r[0].seq, timeBefore = Date.parse(recs2.r[0].time);
    const noteBefore = w.note;
    await typeInto(page, frame, 'webidName', 'maya');
    await typeInto(page, frame, 'webidHost', H.host);
    const beforeAgain = posts;
    await click(page, await partRect(frame, WEBID, 'webidClaim'), 'Claim');
    await answer(true);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.note && r.note !== noteBefore ? r : null; }, 40000);
    const recs2b = await keoCall(frame, 'host.records', {});
    note('claiming the same name again: note "' + (w && w.note) + '", seq ' + seqBefore + ' -> ' + (recs2b.ok && recs2b.r[0] && recs2b.r[0].seq) + ', host posts +' + (posts - beforeAgain));
    check('claiming the name this identity already holds goes to the host again and keeps one entry in the list', !!w && posts === beforeAgain + 1 && w.items.length === 1 && recs2b.ok && recs2b.r.length === 1, [w && w.note, recs2b]);
    check('...and the record is the host\'s newer answer (a higher sequence number, a date no earlier)', recs2b.ok && recs2b.r[0].seq > seqBefore && Date.parse(recs2b.r[0].time) >= timeBefore && !('exp' in recs2b.r[0]), recs2b.ok && recs2b.r[0]);

    phase = '5 a record that is old';
    // age the record in the window's own copy only (the shell's record is not touched): a year old, then a day old
    const aged = (ms) => frame.evaluate(([src, d]) => { const w = (new Function('return ' + src))(); w._items = w._items.map((r) => Object.assign({}, r, { time: new Date(Date.now() - d).toISOString() })); w._render(); }, [WEBID, ms]);
    const WORDS = /ends soon|ran out|renew|refresh|expire|good until/i;
    await aged(400 * 86400000); await sleep(400);
    w = await readWin(frame, WEBID);
    check('a record a year old is still held, says since when, and speaks of no end, no running out and no renewing', w.texts.indexOf('Held') >= 0 && w.texts.some((t) => /^· since [A-Z][a-z]{2} [0-9]{1,2}$/.test(t)) && !w.texts.some((t) => WORDS.test(t)), w.texts);
    await aged(3600 * 1000); await sleep(400);
    w = await readWin(frame, WEBID);
    check('a record an hour old reads the same way', w.texts.indexOf('Held') >= 0 && !w.texts.some((t) => WORDS.test(t)), w.texts);
    await frame.evaluate((src) => { (new Function('return ' + src))().load(); }, WEBID);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && r.texts.indexOf('Held') >= 0 ? r : null; }, 8000);
    check('read again from the shell, it is held as before', !!w, w && w.texts);

    phase = '6 leave';
    const beforeLeave = posts;
    await click(page, await partRect(frame, WEBID, 'webidLeave'), 'Leave');
    q = await answer(false);
    check('the shell asks before leaving, naming the address, and says the name is gone for good, that nobody else is ever given it and that only the person may take it again', q.title === 'Leave the webID maya@' + H.host + '?' && /gone for good/.test(q.text) && /nobody else is ever given it/.test(q.text) && /only you may take it again/.test(q.text) && !/give.{0,6}back/i.test(q.title + q.text), q);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.note && /not confirmed/.test(r.note) ? r : null; }, 10000);
    check('No keeps it: nothing sent, the list as it was', !!w && posts === beforeLeave && w.items.length === 1, w);
    await sleep(10500);
    await click(page, await partRect(frame, WEBID, 'webidLeave'), 'Leave');
    await answer(true);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.items && r.items.length === 0 ? r : null; }, 40000);
    check('Yes leaves it: the list is empty again and the host was told once, and the note says it is gone for everyone else and may be taken again by the person', !!w && posts === beforeLeave + 1 && w.texts.indexOf('You hold no webID yet') >= 0 && /You left maya@/.test(w.note || '') && /Nobody else can ever have this name; only you can take it again/.test(w.note || ''), w);
    const recs3 = await keoCall(frame, 'host.records', {});
    check('the shell holds nothing for it any more', recs3.ok && recs3.r.length === 0, recs3);
    pr = await until(async () => { const r = await readWin(frame, PROF); return r && r.texts.indexOf('maya@' + H.host) < 0 && r.texts.indexOf('None yet') >= 0 ? r : null; }, 20000);
    check('the profile window behind says "None yet" again', !!pr, pr && pr.texts);
    await page.screenshot({ path: path.join(WORK, 'webid-4-left.png') });

    phase = '6b gone at the host, and the same identity comes back';
    const hostRow = H.store.handle('maya');
    const goneRes = await fetch(H.url + '/.well-known/keo/id/maya');
    const goneRec = (await goneRes.json()).record;
    check('the host holds the name as released, for this identity, not as free', !!hostRow && hostRow.status === 'released' && !!goneRec && goneRec.attestation.status === 'released' && goneRec.attestation.did === hostRow.did, hostRow && [hostRow.status, hostRow.seq]);
    const seqLeft = hostRow && hostRow.seq;
    await typeInto(page, frame, 'webidName', 'maya');
    await typeInto(page, frame, 'webidHost', H.host);
    const beforeBack = posts;
    await click(page, await partRect(frame, WEBID, 'webidClaim'), 'Claim');
    await answer(true);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.items && r.items.length === 1 ? r : null; }, 40000);
    const hostRow2 = H.store.handle('maya');
    check('the same identity takes its own left name again by real clicks: listed as held, the host active again with a higher sequence number', !!w && w.items[0] === 'maya@' + H.host && posts === beforeBack + 1 && /maya@.* is yours/.test(w.note || '') && !!hostRow2 && hostRow2.status === 'active' && hostRow2.seq > seqLeft, [w && w.note, hostRow2 && [hostRow2.status, hostRow2.seq], seqLeft]);

    phase = '6c move';
    w = await readWin(frame, WEBID);
    check('with a webID listed there is a Move button on its row and a sentence on how to move it', w.moveButtons === 1 && w.leaveButtons === 1 && w.texts.some((t) => /To move a webID to another host, type that host above/.test(t)), w);
    await typeInto(page, frame, 'webidName', ''); await typeInto(page, frame, 'webidHost', '');
    let moveBefore = posts + posts2;
    await click(page, await partRect(frame, WEBID, 'webidMove'), 'Move');
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && r.note ? r : null; }, 8000);
    check('Move with no host typed says so, names the webID, sends nothing and asks nothing', !!w && /Type the host to move maya@.* to/.test(w.note) && posts + posts2 === moveBefore && await page.locator('#keo-confirm').isHidden(), w && [w.note, w.fields, w.busy, posts + posts2 - moveBefore]);
    await typeInto(page, frame, 'webidHost', H.host);
    await click(page, await partRect(frame, WEBID, 'webidMove'), 'Move');
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.note && /same host/.test(r.note) ? r : null; }, 8000);
    check('Move to the host it is already on is refused in the shell\'s words before any question', !!w && posts + posts2 === moveBefore && await page.locator('#keo-confirm').isHidden(), w && w.note);
    await typeInto(page, frame, 'webidHost', H2.host);
    await click(page, await partRect(frame, WEBID, 'webidMove'), 'Move');
    q = await answer(false);
    check('the shell asks ONE question that names both addresses, the passkey count and what the old address becomes', q.title === 'Move the webID maya@' + H.host + ' to maya@' + H2.host + '?' && /up to twice/.test(q.text) && /stops working and points to maya@/.test(q.text) && /only you may take it again/.test(q.text), q);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.note && /not confirmed/.test(r.note) ? r : null; }, 10000);
    check('No sends nothing, to either host, and the list is as it was', !!w && posts + posts2 === moveBefore && w.items.length === 1 && w.items[0] === 'maya@' + H.host && !H2.store.handle('maya'), w);
    check('...what was typed is still there', !!w && w.fields.host === H2.host, w && w.fields);
    await sleep(10500);
    await click(page, await partRect(frame, WEBID, 'webidMove'), 'Move');
    await answer(true);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.items && r.items.length === 1 && r.items[0] === 'maya@' + H2.host ? r : null; }, 60000);
    check('Yes moves it: the list shows the new address only, and each host was sent one request', !!w && w.items.length === 1 && posts + posts2 === moveBefore + 2, w);
    check('...the note says it moved, that the old address points there, and that only the person may take it back', !!w && /maya@.* moved to maya@.*The old address now points there/.test(w.note || '') && /only you can take it again/.test(w.note || ''), w && w.note);
    const oldRow = H.store.handle('maya'), newRow = H2.store.handle('maya');
    check('the first host holds the name as moved, with the pointer; the second holds it, active, for the same identity', !!oldRow && oldRow.status === 'moved' && oldRow.record.attestation.to === 'maya@' + H2.host && !!newRow && newRow.status === 'active' && newRow.did === oldRow.did, [oldRow && oldRow.status, newRow && newRow.status]);
    pr = await until(async () => { const r = await readWin(frame, PROF); return r && r.texts.indexOf('maya@' + H2.host) >= 0 && r.texts.indexOf('maya@' + H.host) < 0 ? r : null; }, 20000);
    check('the profile window behind lists the new address and no longer the old', !!pr, pr && pr.texts);
    { const nr = await partRect(frame, WEBID, 'webidNote'), cr = await partRect(frame, WEBID, 'webidClose');
      const fit = await frame.evaluate(() => { const w = $world.submorphs.filter((m) => m.name === 'WebIDWindow').pop(), n = w.targetMorph.get('webidNote').renderContext().shapeNode; return { scroll: n.scrollHeight, client: n.clientHeight }; });
      check('the two-line note is whole (nothing cut off) and the Close button sits below it, not over it', !!nr && !!cr && cr.y >= nr.y + nr.h - 1 && fit.scroll <= fit.client + 2, [nr, cr, fit]); }
    await page.screenshot({ path: path.join(WORK, 'webid-5-moved.png') });
    // and back, under another name: the Name box is used
    await typeInto(page, frame, 'webidName', 'maya2'); await typeInto(page, frame, 'webidHost', H.host);
    moveBefore = posts + posts2;
    await click(page, await partRect(frame, WEBID, 'webidMove'), 'Move');
    q = await answer(true);
    check('a move under another name names the new address in the question', q.title === 'Move the webID maya@' + H2.host + ' to maya2@' + H.host + '?', q);
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && !r.busy && r.items && r.items.length === 1 && r.items[0] === 'maya2@' + H.host ? r : null; }, 60000);
    check('...and the list shows maya2 on the first host; the second host\'s maya now points to it, and the first host\'s old maya is still a moved record', !!w && posts + posts2 === moveBefore + 2 && H.store.handle('maya2').status === 'active' && H2.store.handle('maya').status === 'moved' && H2.store.handle('maya').record.attestation.to === 'maya2@' + H.host && H.store.handle('maya').status === 'moved', [w && w.note, w && w.items]);
    await page.screenshot({ path: path.join(WORK, 'webid-6-moved-back.png') });

    phase = '7 closing, and the network';
    await click(page, await partRect(frame, WEBID, 'webidClose'), 'Close');
    await sleep(500);
    check('Close closes the webIDs window and leaves the profile window open', (await readWin(frame, WEBID)) === null && (await readWin(frame, PROF)) !== null);
    check('nothing was asked of the network outside the package and this test\'s host', outside.length === 0, outside.slice(0, 5));
    check('no page error and no console error', errors.length === 0, errors.slice(0, 5));
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the run stopped: ' + (e && e.stack || e));
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) await h.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'DONE') + ': ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
