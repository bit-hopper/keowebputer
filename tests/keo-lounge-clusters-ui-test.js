// The CLUSTERS panel of the lounge (kernel ConstellationLounge, local mode: the grid of a constellation's rooms, "Cluster" being the owner's word for a room), read on this
// device through the shell's cx.rooms and cx.room, by REAL clicks, against REAL keo-server hosts started on loopback ports by this test (the host's own code, from the sibling
// repository) and a virtual authenticator. The lounge itself is tests/keo-lounge-public-ui-test.js and tests/keo-lounge-ui-test.js; the shell's side of the two ops is
// tests/keo-cxrooms-wire-test.js and tests/keo-cxroomwrite-wire-test.js.
//
// What it shows: the package holds the code; opening the lounge of a public constellation with five clusters draws the Clusters title and a card for each (the first one
// pinned, as read from its own log), each with its name, people, how it is joined, the glyphs for what it has (video, voice, chat only, chat not kept), its title and line once
// read, a long title cut with an ellipsis and not overflowing the card; the sentence that rooms are not available is gone; the opening asked the host only plain GETs, no
// question, no passkey, the world frame nothing; "Show my private clusters" is offered. A real click on a card opens a read-only page about the cluster (words from its own log
// and the host's list), a real click on "All clusters" comes back; a cluster joined by invitation says so. A narrow window uses the short wording on the button and nothing
// is wider than the panel. A constellation with 55 clusters shows fifty, reads the title of only the first twelve, and "Show more" adds the other five; a cluster beyond
// the twelve shows its title once opened. A private constellation the page made (with a private cluster whose title the page sealed): a plain read gives nothing and the
// panel says why; the button asks the host as oneself and the private cluster comes, with its lock, its title opened with the key this device holds. On a host the page holds no
// certificate for, the button puts the shell's question: a "No" shows the shell's sentence under the header and changes nothing, a "Yes" gives the list with the note that the
// private ones are shown as well and no button. The owner's activity line follows the people count with a "· " in front. JOINING (phase F2): a person not in the constellation
// the cluster belongs to sees the sentence to join that first and no Join button; once in it, a green Join; a "No" to the shell's question shows its not-confirmed sentence and
// sends no event; a "Yes" (after the shell's ten seconds) gives "You are in this cluster." with one POST to the cluster's events, and the card then says two people. In a fresh page
// the same cluster still says the person is in it (that comes from the shell's read, not from the Join pressed in the same page), and an invitation-only cluster says to ask an
// owner or an admin, with no Join, whether or not the person is in plaza. A double press on Join asks the shell once (the label reads "Joining…" meanwhile, no sentence about
// another question); on the studio card the owner's line begins to the right of the people count on the same row; a cluster read that is answered after its page was closed (the
// call held in the world frame by a counting wrapper, taken off again) asks nothing more. No page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-clusters-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out once, after a "No".
// NOT shown: a real authenticator, a real network or TLS, a headed run, a cluster entered (voice, video and chat are a later slice), a join the host refuses, a cluster made from the lounge
// (no button yet), a private cluster that is not on the person's list (its title is then not read), the keyboard on a card, a list of more than two pages.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-clusters-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
const errors = [];
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start as ' + kind);
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 15000)) return v; await sleep(250); } }
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
const LONG_TITLE = 'A very long title for a cluster that goes on and on and on and on and on and on';
const GLYPHS = ['lock', 'videocam', 'headset', 'chat', 'auto_delete', 'push_pin'];

// a rectangle in page coordinates of the first node a selector finds in the world frame (scrolled into view first)
async function rectOfSel(frame, sel) {
  const r = await frame.evaluate((s) => { const n = document.querySelector(s); if (!n) return null; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, sel);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
// the rectangle of the first visible Text morph with exactly this text
async function rectOfText(frame, text) {
  const r = await frame.evaluate((t) => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === t && m.renderContext) { const b = m.renderContext().shapeNode.getBoundingClientRect(); if (b.width > 0 && b.height > 0) hit = m; } (m.submorphs || []).forEach(walk); })($world); if (!hit) return null; const n = hit.renderContext().shapeNode; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, text);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
// the rectangle of a visible Button morph with this label
async function rectOfButton(frame, label, inside) {
  const r = await frame.evaluate(([l, ins]) => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Button && m.label && m.label.textString === l && m.renderContext().shapeNode.getBoundingClientRect().width > 0 && (!ins || m.renderContext().shapeNode.closest(ins))) hit = m; (m.submorphs || []).forEach(walk); })($world); if (!hit) return null; const n = hit.renderContext().shapeNode; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, [label, inside || null]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
const by2 = (P, n) => ((P && P.cards) || []).find((c) => c.name === n);
// the visible texts of the whole lounge
const readLounge2 = (frame) => frame.evaluate(() => { const out = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext) { const b = m.renderContext().shapeNode.getBoundingClientRect(); if (b.width > 0 && b.height > 0) out.push(m.textString.trim()); } (m.submorphs || []).forEach(walk); })($world); return out; });
// what the panel shows: its cards (name, lines, glyphs, geometry) in the order of the page, the detail page if open, the texts of the panel, the buttons' wording
const readPanel = (frame) => frame.evaluate((GL) => {
  const panel = Array.from(document.querySelectorAll('.lounge-listing-panel')).find((p) => /Clusters|All clusters/.test(p.innerText));
  if (!panel) return null;
  const pr = panel.getBoundingClientRect();
  const lines = (n) => n.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  const cards = Array.from(panel.querySelectorAll('.lounge-cluster-card')).map((n) => {
    const b = n.getBoundingClientRect(), ls = lines(n);
    // a one-line text that is cut shows an ellipsis: its inner div is wider scrolled than shown
    const cut = Array.from(n.querySelectorAll('div')).some((d) => d.scrollWidth > d.clientWidth + 1 && getComputedStyle(d).textOverflow === 'ellipsis');
    return { name: n.getAttribute('data-cluster'), lines: ls, glyphs: ls.filter((x) => GL.indexOf(x) >= 0), words: ls.filter((x) => GL.indexOf(x) < 0), x: b.x, y: b.y, w: b.width, h: b.height, cut,
      overflow: n.scrollWidth > n.clientWidth + 1, shadow: getComputedStyle(n).boxShadow };
  });
  const det = panel.querySelector('.lounge-cluster-detail');
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext) { const b = m.renderContext().shapeNode.getBoundingClientRect(); if (b.width > 0 && b.height > 0 && b.right > pr.left && b.left < pr.right && b.bottom > pr.top && b.top < pr.bottom) texts.push(m.textString.trim()); } (m.submorphs || []).forEach(walk); })($world);
  const ask = Array.from(panel.querySelectorAll('div')).find((d) => d.style.boxShadow && /inset/.test(d.style.boxShadow) && d.innerText.trim());
  return { panel: { x: pr.x, y: pr.y, w: pr.width, h: pr.height, scrollTop: panel.scrollTop }, cards, detail: det ? lines(det) : null, texts, askRing: ask ? ask.style.boxShadow : null,
    askRect: ask ? (() => { const b = ask.getBoundingClientRect(); return { x: b.x, w: b.width, right: b.right }; })() : null, text: panel.innerText };
}, GLYPHS);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-identity.js', 'keo-boot.js', 'keo-cxfeed.js', 'keo-hostclient.js', 'keo-cxview.js']) {
    const src = f === 'keo-boot.js' ? path.join(REPO, 'world', f) : path.join(REPO, 'shell', f);
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(src)));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the Clusters panel and the two reads of the shell', /_renderLocalClusters/.test(K('ConstellationLounge.js')) && /cxRooms/.test(K('LocalIdentity.js')) && /cxRoom\b/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lcl-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  const outside = [], worldSide = [], hostShaped = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => {
    const u = r.url();
    try { const p = new URL(u); if (/^\/(@|c\/|dids\/)/.test(p.pathname) && !/start\.html/.test(r.frame() ? r.frame().url() : '')) hostShaped.push(r.method() + ' ' + u); } catch (e) { /* not a URL */ }
    if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
    let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
    (own ? outside : worldSide).push(r.method() + ' ' + u);
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|Permissions policy|youtube/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const ask = async (yes) => {
      await waitQuestion();
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did), made);

    phase = 'C';
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    const O = await F.makePerson('inception');
    // a host with its own people-from-Node: send(name, type, body) makes an event as O
    async function mkHost(tag) {
      const Hh = await start({ dataDir: path.join(WORK, 'lcl-' + tag + '-' + process.pid), dev: true, port: 0 }); toClose.push(Hh);
      const origin = 'http://' + Hh.host, cert = await F.cert(O, { aud: origin, now: Date.now() - 5 * 60000 }), cxOf = {};
      const send = async (name, type, body) => {
        const st = await F.statement(O, cert, { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
        const id = await F.helloHash(st.msg.hello);
        if (type === 'genesis') cxOf[name] = id;
        const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
        const j = await res.json().catch(() => null);
        if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
        return id;
      };
      const room = async (parent, name, flags, join, look) => { await send(name, 'genesis', { name, host: Hh.host, policy: { join }, parent, room: flags }); if (look) await send(name, 'room-set', Object.assign({}, flags, look)); };
      return { H: Hh, origin, send, room, addr: (n) => Hh.host + '/c/' + n };
    }
    const A = await mkHost('a');
    await A.send('plaza', 'genesis', { name: 'plaza', host: A.H.host, policy: { join: 'open' } });
    await A.send('plaza', 'post', { kind: 'card', card: card('Welcome to the plaza, everybody.', { title: 'Welcome' }) });
    await A.room('plaza', 'studio', { voice: true, video: true }, 'open', { title: 'Open studio', activity: 'Sketching, anyone welcome', pinned: true });
    await A.room('plaza', 'chatter', { ephemeral: true }, 'open', { title: 'Late night chatter', activity: 'Gone by morning' });
    await A.room('plaza', 'listening', { voice: true }, 'invite', { title: 'Listening room' });
    await A.room('plaza', 'wordy', {}, 'open', { title: LONG_TITLE, activity: 'What is going on here, said at length' });
    await A.room('plaza', 'writers', {}, 'open');
    await A.send('metro', 'genesis', { name: 'metro', host: A.H.host, policy: { join: 'open' } });
    await A.send('metro', 'post', { kind: 'card', card: card('Many clusters here.', { title: 'Metro' }) });
    const NN = (i) => 'r' + String(i).padStart(2, '0');
    for (let i = 1; i <= 55; i++) await A.room('metro', NN(i), {}, 'open', { title: 'Title ' + NN(i) });
    const sum = async (h, name) => { const rr = await fetch(h.origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    check('(setup) the host holds plaza with five clusters and metro with 55', (await sum(A, 'plaza')) && (await sum(A, 'studio')) && (await sum(A, 'r55')) && (await sum(A, 'metro')).members === 1);
    const B = await mkHost('b');
    await B.send('agora', 'genesis', { name: 'agora', host: B.H.host, policy: { join: 'open' } });
    await B.send('agora', 'post', { kind: 'card', card: card('The agora.', { title: 'Agora' }) });
    await B.room('agora', 'forum', { voice: true }, 'open', { title: 'The forum' });
    await B.room('agora', 'stoa', {}, 'open');

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    // the page's own private constellation, with a private cluster whose title the page seals
    await sleep(500);
    let p1 = keoCall(frame, 'cx.create', { name: 'vault', host: A.H.host, join: 'invite', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes the private constellation vault', r.ok && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: A.addr('vault'), name: 'vault-chat', join: 'invite', ephemeral: true, history: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private cluster vault-chat', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.roomset', { address: A.addr('vault-chat'), ephemeral: true, look: { title: 'Hush hush', activity: 'Quiet' } }); await ask(true); r = await p1;
    check('(setup) the page seals a title and a line for it', r.ok, r);
    const listed = await keoCall(frame, 'cx.list', {});
    const onList = listed.ok ? (listed.r.items || listed.r.rows || listed.r).map((g) => g.address || (g.host + '/c/' + g.name)) : [];
    note('the page\'s list holds: ' + JSON.stringify(onList));

    // ---------------------------------------------------------------- the lounge of plaza
    phase = 'E';
    const n0 = outside.length, w0 = worldSide.length, q0 = await questionUp();
    let go = await keoCall(frame, 'world.go', { kind: 'lounge', address: A.addr('plaza') });
    check('the world moves to the lounge of plaza', go.ok, go);
    frame = await waitForWorld(page, 'lounge');
    let P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 5 && x.cards.every((c) => c.lines.length >= 3) && x.cards.some((c) => /Open studio/.test(c.lines.join('|'))) && x.cards.some((c) => /Late night chatter/.test(c.lines.join('|'))) ? x : null; }, 40000);
    if (!P) { P = await readPanel(frame); note('panel: ' + JSON.stringify(P).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'lcl-fail-1.png') }); }
    const by = (n) => ((P && P.cards) || []).find((c) => c.name === n) || {};
    check('the panel is titled Clusters and the old sentence that rooms are not available is gone', !!P && /Clusters/.test(P.text) && !/Rooms are not available/.test(P.text), P && P.text);
    check('five cards, the pinned one first, the others in the host\'s order', !!P && eq(P.cards.map((c) => c.name), ['studio', 'chatter', 'listening', 'wordy', 'writers']), P && P.cards.map((c) => c.name));
    check('studio: its name, its title, "1 person" with the owner\'s line after it and a dot in front, "Anyone can join", video and voice glyphs and the pin', eq(by('studio').words, ['studio', 'Open studio', '1 person', '· Sketching, anyone welcome', 'Anyone can join']) && eq(by('studio').glyphs.slice().sort(), ['headset', 'push_pin', 'videocam']), by('studio'));
    check('chatter: chat and "chat not kept" glyphs, its title and line', eq(by('chatter').glyphs.slice().sort(), ['auto_delete', 'chat']) && eq(by('chatter').words, ['chatter', 'Late night chatter', '1 person', '· Gone by morning', 'Anyone can join']), by('chatter'));
    // geometry of the row: the owner's line starts after the end of "1 person" and on the same row (a text of the same card is found by its words)
    const studioRow = await frame.evaluate(() => { const card = document.querySelector('.lounge-cluster-card[data-cluster=studio]'); const out = {}; if (!card) return out; const w = document.createTreeWalker(card, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = n.textContent.trim(); if (!t) continue; const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width > 0) out[t] = { x: b.x, y: b.y, w: b.width, h: b.height }; } return out; });
    const rowP = studioRow['1 person'], rowA = studioRow['· Sketching, anyone welcome'];
    check('on the studio card the owner\'s line begins to the right of where "1 person" ends, on the same row', !!rowP && !!rowA && rowA.x >= rowP.x + rowP.w - 1 && Math.abs((rowA.y + rowA.h / 2) - (rowP.y + rowP.h / 2)) < 6, [rowP, rowA]);
    check('listening: only voice, "By invitation", its title and no line', eq(by('listening').glyphs, ['headset']) && eq(by('listening').words, ['listening', 'Listening room', '1 person', 'By invitation']), by('listening'));
    check('writers: only chat, no title and no line (nobody set a look)', eq(by('writers').glyphs, ['chat']) && eq(by('writers').words, ['writers', '1 person', 'Anyone can join']), by('writers'));
    check('a long title is cut with an ellipsis, and no card is wider inside than its own box', by('wordy').cut === true && P.cards.every((c) => c.overflow === false), P && P.cards.map((c) => [c.name, c.cut, c.overflow]));
    const rows = {}; (P ? P.cards : []).forEach((c) => { (rows[Math.round(c.y)] = rows[Math.round(c.y)] || []).push(c); });
    check('cards sharing a row are equally tall and none overlaps another or leaves the panel sideways', !!P && Object.values(rows).every((row) => row.every((c) => Math.abs(c.h - row[0].h) < 1)) &&
      P.cards.every((a, i) => P.cards.every((b, j) => i === j || a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5)) && P.cards.every((c) => c.x >= P.panel.x - 0.5 && c.x + c.w <= P.panel.x + P.panel.w + 0.5), P && [P.panel, P.cards.map((c) => [c.name, c.x, c.y, c.w, c.h])]);
    check('"Show my private clusters" is offered, with its ring', !!P && /Show my private clusters/.test(P.text) && !!P.askRing && /inset/.test(P.askRing), P && [P.askRing]);
    check('the Members panel lists people (a heading "Members — N") and no longer says it does not list them', !!P && (await frame.evaluate(() => /Members \u2014 \d+/.test(document.body.innerText) && !/does not list them yet/.test(document.body.innerText))));
    check('opening asked the host only plain GETs (the clusters\' own logs and the list), no POST, no question, and the world frame asked nobody', outside.slice(n0).every((x) => /^GET /.test(x)) && outside.slice(n0).some((x) => /\/c\/plaza\/rooms/.test(x)) && !(await questionUp()) && !q0 && worldSide.slice(w0).filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [outside.slice(n0), worldSide.slice(w0), hostShaped]);
    await page.screenshot({ path: path.join(WORK, 'lcl-1-plaza.png') });

    // a real click on a card opens its page
    const cardRect = await rectOfSel(frame, '.lounge-cluster-card[data-cluster=studio]');
    await click(page, cardRect, 'the studio card');
    P = await until(async () => { const x = await readPanel(frame); return x && x.detail && /Open studio/.test(x.detail.join('|')) && /Voice on/.test(x.detail.join('|')) ? x : null; }, 20000);
    if (!P) { P = await readPanel(frame); note('panel: ' + JSON.stringify(P).slice(0, 1500)); }
    const D = (P && P.detail || []).join('|');
    check('a real click on the studio card replaces the grid with its page: title, "c/studio · a cluster of c/plaza", its line', !!P && P.cards.length === 0 && /^Open studio\|c\/studio · a cluster of c\/plaza\|Sketching, anyone welcome\|/.test(D), P && P.detail);
    check('the page says in words: 1 person, anyone in c/plaza may join, not private, voice on, video on, chat kept, and that video is not here yet (voice is on, chat has its own button)', /People\|1 person\|Who can join\|Anyone in c\/plaza\|Private\|No\./.test(D) && /What it has\|Voice on, video on, chat kept/.test(D) && /Video is not available on this screen yet\./.test(D), D);
    await page.screenshot({ path: path.join(WORK, 'lcl-2-detail.png') });
    const back = await rectOfSel(frame, '[data-cluster-back]');
    await click(page, back, 'All clusters');
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 5 && !x.detail ? x : null; }, 15000);
    check('a real click on "All clusters" brings the grid back, five cards', !!P, P && P.detail);
    await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=listening]'), 'the listening card');
    P = await until(async () => { const x = await readPanel(frame); return x && x.detail && /Listening room/.test(x.detail.join('|')) && /What it has/.test(x.detail.join('|')) ? x : null; }, 20000);
    const D2 = (P && P.detail || []).join('|');
    check('a cluster joined by invitation says only people an owner or an admin adds, voice on, video off, chat kept', /Who can join\|Only people an owner or an admin adds/.test(D2) && /Voice on, video off, chat kept/.test(D2), D2);
    // by invitation, and the person is not in plaza: the invitation sentence comes first (it is the more useful thing to say), with no Join button
    const D2words = await frame.evaluate(() => { const n = document.querySelector('.lounge-cluster-detail'); return n ? n.innerText : ''; });
    check('for a person who is not in plaza, an invitation-only cluster says to ask an owner or an admin (not to join plaza first) and has no Join button', /This cluster is joined by invitation: ask an owner or an admin to add you\./.test(D2words) && !/To join this cluster, first join/.test(D2words) && !(await rectOfButton(frame, 'Join', '.lounge-cluster-detail')), D2words);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 5 ? x : null; }, 15000);

    // a narrow window
    phase = 'F';
    await page.setViewportSize({ width: 700, height: 800 });
    // the cards are laid out again a moment after the window changes (the lounge waits out a resize drag), so wait for them to be inside the narrow panel
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 5 && x.panel.w < 330 && x.cards.every((c) => c.x + c.w <= x.panel.x + x.panel.w + 0.5) ? x : null; }, 20000);
    if (!P) { P = await readPanel(frame); note('narrow panel: ' + JSON.stringify(P && P.panel)); }
    await page.screenshot({ path: path.join(WORK, 'lcl-3-narrow.png') });
    check('in a narrow window the button uses the short wording and fits the panel', !!P && /Private clusters/.test(P.text) && !/Show my private clusters/.test(P.text) && !!P.askRect && P.askRect.right <= P.panel.x + P.panel.w + 0.5, P && [P.panel, P.askRect]);
    check('and every card is inside the panel, one column', !!P && P.cards.every((c) => c.x >= P.panel.x - 0.5 && c.x + c.w <= P.panel.x + P.panel.w + 0.5) && new Set(P.cards.map((c) => Math.round(c.x))).size === 1, P && P.cards.map((c) => [c.name, c.x, c.w]));
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(2000);

    // ---------------------------------------------------------------- joining a cluster: only from inside its parent
    phase = 'F2';
    const openCard = async (name) => { await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=' + name + ']'), 'the ' + name + ' card'); return until(async () => { const x = await readPanel(frame); return x && x.detail && /What it has/.test(x.detail.join('|')) ? x : null; }, 20000); };
    const back2 = async () => { await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters'); await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 5 && !x.detail ? x : null; }, 15000); };
    const aPosts = () => outside.filter((x) => /^POST /.test(x) && x.includes(A.origin) && /\/c\/studio\/events/.test(x));
    P = await openCard('studio');
    const pageWords = () => frame.evaluate(() => { const n = document.querySelector('.lounge-cluster-detail'); return n ? n.innerText : ''; });
    await until(async () => /To join this cluster, first join c\/plaza\./.test(await pageWords()), 15000);
    check('a visitor who is not in plaza is told to join plaza first, and there is no Join button', /To join this cluster, first join c\/plaza\./.test(await pageWords()) && !(await rectOfButton(frame, 'Join', '.lounge-cluster-detail')), await pageWords());
    await back2();
    await click(page, await rectOfButton(frame, 'Join'), 'Join c/plaza');
    const qj = await ask(true);
    check('the shell\'s question for joining plaza is answered "Yes" in the panel in the middle', /Join the constellation/.test(qj.title) && qj.title.indexOf('plaza') >= 0, qj);
    await until(async () => (await readLounge2(frame)).some((t) => /^You are a member, so you can post\./.test(t)), 30000);
    P = await openCard('studio');
    const jb = await until(() => rectOfButton(frame, 'Join', '.lounge-cluster-detail'), 20000);
    check('now that the person is in plaza, the cluster\'s page offers a green Join button', !!jb && !/To join this cluster, first join/.test(await pageWords()), await pageWords());
    await page.screenshot({ path: path.join(WORK, 'lcl-3b-join.png') });
    // a DOUBLE press (the second one lands before the shell's question is up; once it is up, the shell's panel covers the page and nothing can be pressed): the second does nothing,
    // so the shell is asked once, no sentence says another question is waiting, and the button says it is joining while the question is open
    await page.mouse.click(jb.x + jb.w / 2, jb.y + jb.h / 2, { clickCount: 2 });
    const joiningBtn = await until(() => rectOfButton(frame, 'Joining…', '.lounge-cluster-detail'), 15000);
    check('while the shell\'s question is open the button reads "Joining…" and the plain "Join" is gone', !!joiningBtn && !(await rectOfButton(frame, 'Join', '.lounge-cluster-detail')), await pageWords());
    await sleep(1500);
    check('after a double press the button still reads "Joining…", no sentence says another question is waiting, and the question is up', !!(await rectOfButton(frame, 'Joining…', '.lounge-cluster-detail')) && !/Another question|waiting for an answer/.test(await pageWords()) && (await questionUp()), await pageWords());
    const qc = await ask(false);
    check('pressing it puts the shell\'s question, naming the cluster; a "No" says so under the button and sends nothing', /Join the constellation/.test(qc.title) && qc.title.indexOf('studio') >= 0, qc);
    await until(async () => /not confirmed/.test(await pageWords()), 20000);
    check('the shell\'s sentence is under the button, the button is still there, and no event was sent to the cluster', /not confirmed/.test(await pageWords()) && !!(await rectOfButton(frame, 'Join', '.lounge-cluster-detail')) && aPosts().length === 0, [await pageWords(), aPosts()]);
    await sleep(10500);
    await click(page, await rectOfButton(frame, 'Join', '.lounge-cluster-detail'), 'Join the cluster');
    await ask(true);
    await until(async () => /You are in this cluster\./.test(await pageWords()), 30000);
    check('a "Yes" joins: one event for the cluster, its page says "You are in this cluster." and the button and the sentence of the "No" are gone', /You are in this cluster\./.test(await pageWords()) && aPosts().length === 1 && !(await rectOfButton(frame, 'Join', '.lounge-cluster-detail')) && !/not confirmed/.test(await pageWords()), [await pageWords(), aPosts()]);
    await back2();
    P = await until(async () => { const x = await readPanel(frame); const c = x && x.cards.find((k) => k.name === 'studio'); return c && c.words.indexOf('2 people') >= 0 ? x : null; }, 20000);
    check('and the card now says "2 people"', !!P, by2(await readPanel(frame), 'studio'));
    await page.screenshot({ path: path.join(WORK, 'lcl-3c-joined.png') });

    // a fresh page: what this person already is comes from the shell's read, not from the Join pressed a moment ago in this page
    go = await keoCall(frame, 'world.go', { kind: 'lounge', address: A.addr('plaza') });
    frame = await waitForWorld(page, 'lounge');
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 5 && !x.detail ? x : null; }, 60000);
    check('(fresh page) the lounge of plaza is read again and its five cards are drawn', !!P, P && P.cards.length);
    await openCard('studio');
    await until(async () => /You are in this cluster\./.test(await pageWords()), 20000);
    check('a cluster the person joined earlier, opened in a fresh page, says "You are in this cluster." and offers no Join button', /You are in this cluster\./.test(await pageWords()) && !(await rectOfButton(frame, 'Join', '.lounge-cluster-detail')), await pageWords());
    await back2();
    // by invitation, and the person IS in plaza: still no Join, only the sentence about who adds people
    await openCard('listening');
    await until(async () => /This cluster is joined by invitation/.test(await pageWords()), 20000);
    check('an invitation-only cluster, for a person who is in plaza, says to ask an owner or an admin and offers no Join button', /This cluster is joined by invitation: ask an owner or an admin to add you\./.test(await pageWords()) && !(await rectOfButton(frame, 'Join', '.lounge-cluster-detail')), await pageWords());
    await back2();

    // a cluster read that is answered AFTER its page was closed is dropped: nothing more is asked for it (no read of whether the person is in it) and the grid is left as it was.
    // The call to the shell is held in the world frame (a counting wrapper on the two calls, taken off again after) so the answer comes late on purpose.
    await frame.evaluate(() => { const li = lively.identity.localIdentity; window.__held = []; window.__feedCalls = 0; window.__orig = { room: li.cxRoom, feed: li.cxFeed };
      li.cxRoom = function (a, cb) { const self = this; window.__held.push(function () { return window.__orig.room.call(self, a, cb); }); };
      li.cxFeed = function () { window.__feedCalls++; return window.__orig.feed.apply(this, arguments); }; });
    await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=chatter]'), 'the chatter card');
    await until(async () => !!(await rectOfSel(frame, '[data-cluster-back]')), 10000);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 5 && !x.detail ? x : null; }, 15000);
    const held = await frame.evaluate(() => { const h = window.__held.splice(0); h.forEach((f) => f()); return h.length; });
    await sleep(3000);
    const lateFeeds = await frame.evaluate(() => window.__feedCalls);
    P = await readPanel(frame);
    await frame.evaluate(() => { const li = lively.identity.localIdentity; li.cxRoom = window.__orig.room; li.cxFeed = window.__orig.feed; });
    check('a cluster read answered after its page was closed asks nothing more and leaves the grid as it was', held === 1 && lateFeeds === 0 && !!P && P.cards.length === 5 && !P.detail, [held, lateFeeds, P && P.cards.length, P && P.detail]);

    // ---------------------------------------------------------------- metro: two pages, and only twelve titles read
    phase = 'G';
    const m0 = outside.length;
    go = await keoCall(frame, 'world.go', { kind: 'lounge', address: A.addr('metro') });
    frame = await waitForWorld(page, 'lounge');
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 50 && x.cards.some((c) => c.name === 'r12' && /Title r12/.test(c.lines.join('|'))) ? x : null; }, 60000);
    if (!P) { P = await readPanel(frame); note('metro panel: ' + (P && P.cards.length)); }
    await sleep(2500);       // the reads of the first twelve have all been answered by now; any further read would show here
    P = await readPanel(frame);
    const readRooms = () => new Set(outside.slice(m0).map((x) => (/\/c\/(r\d\d)\//.exec(x) || [])[1]).filter(Boolean));
    check('a constellation with 55 clusters shows fifty cards on its first page, in the host\'s order', !!P && P.cards.length === 50 && P.cards[0].name === 'r01' && P.cards[49].name === 'r50', P && [P.cards.length]);
    check('only the first twelve clusters had their own log read for a title; the thirteenth shows none', readRooms().size === 12 && P.cards.slice(0, 12).every((c) => c.words.indexOf('Title ' + c.name) >= 0) && P.cards.slice(12).every((c) => !c.words.some((w) => /^Title /.test(w))), [readRooms().size, P && P.cards.slice(10, 14).map((c) => c.words)]);
    const more = await rectOfText(frame, 'Show more');
    check('there is a "Show more" button under the fifty', !!more);
    await click(page, more, 'Show more');
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 55 ? x : null; }, 30000);
    check('a real click on it adds the other five (r51 to r55) and the button goes', !!P && P.cards[54].name === 'r55' && !(await rectOfText(frame, 'Show more')), P && P.cards.length);
    check('the five new cards have no title read yet (the cap is on the first twelve)', !!P && P.cards.slice(50).every((c) => !c.words.some((w) => /^Title /.test(w))) && readRooms().size === 12, P && P.cards.slice(50).map((c) => c.words));
    await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=r55]'), 'the r55 card');
    P = await until(async () => { const x = await readPanel(frame); return x && x.detail && /Title r55/.test(x.detail.join('|')) ? x : null; }, 20000);
    check('opening r55 reads it, and its page shows the title the card did not have', !!P && readRooms().has('r55') && readRooms().size === 13, P && P.detail);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await page.screenshot({ path: path.join(WORK, 'lcl-4-metro.png') });
    check('every request of the shell to the host so far was a GET, other than the events of the page itself acting (vault, its cluster, joining plaza and studio)', outside.every((x) => !/^POST /.test(x) || !x.includes(A.origin) || /\/c\/(vault|vault-chat|plaza|studio)\/events/.test(x)), outside.filter((x) => /^POST /.test(x)));

    // ---------------------------------------------------------------- vault: private, the page's own
    phase = 'H';
    const v0 = outside.length;
    go = await keoCall(frame, 'world.go', { kind: 'lounge', address: A.addr('vault') });
    check('the world moves to the lounge of vault', go.ok, go);
    frame = await waitForWorld(page, 'lounge');
    P = await until(async () => { const x = await readPanel(frame); return x && /listed only to the people in them/.test(x.text) ? x : null; }, 40000);
    if (!P) { P = await readPanel(frame); note('vault panel: ' + JSON.stringify(P && P.text)); await page.screenshot({ path: path.join(WORK, 'lcl-fail-2.png') }); }
    check('a plain read of a private constellation gives nothing, and the panel says why and offers the button', !!P && P.cards.length === 0 && /Press Show my private clusters to ask the host/.test(P.text) && /Show my private clusters/.test(P.text), P && P.text);
    check('and it did not say "No clusters yet." as though there were none', !!P && !/No clusters yet/.test(P.text), P && P.text);
    const askBtn = await rectOfText(frame, 'Show my private clusters');
    const before = outside.length;
    await click(page, askBtn, 'Show my private clusters');
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 1 ? x : null; }, 40000);
    if (!P) { P = await readPanel(frame); note('vault panel after: ' + JSON.stringify(P && P.text)); await page.screenshot({ path: path.join(WORK, 'lcl-fail-3.png') }); }
    check('pressing it asks the host as oneself (one signed POST), with no question, as the page already holds a certificate for that host', outside.slice(before).filter((x) => /^POST /.test(x) && /\/c\/vault\/rooms/.test(x)).length === 1 && !(await questionUp()), outside.slice(before));
    check('the private cluster comes: a lock and "chat not kept" glyphs, "By invitation", and the note that private ones are shown too, and the button is gone', !!P && P.cards.length === 1 && P.cards[0].name === 'vault-chat' && P.cards[0].glyphs.indexOf('lock') >= 0 && P.cards[0].glyphs.indexOf('auto_delete') >= 0 && /By invitation/.test(P.cards[0].words.join('|')) &&
      /Showing the private clusters you may see as well/.test(P.text) && !/Show my private clusters/.test(P.text), P && [P.cards, P.text]);
    // the title is read from the cluster's own log AFTER the list is drawn (the panel is drawn again as each answer comes), so the card is waited for with its title, not read at the
    // moment the list showed it
    P = (await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 1 && x.cards[0].words.indexOf('Hush hush') >= 0 ? x : null; }, 20000)) || await readPanel(frame);
    if (!P || P.cards.length !== 1 || P.cards[0].words.indexOf('Hush hush') < 0) note('vault-chat card after waiting: ' + JSON.stringify(P && P.cards) + '; cx.room says ' + JSON.stringify(await keoCall(frame, 'cx.room', { address: A.addr('vault-chat') }).catch((e) => String(e))).slice(0, 1200));
    check('its title and line, sealed with the room\'s key, are opened with the key this device holds', !!P && P.cards.length === 1 && P.cards[0].words.indexOf('Hush hush') >= 0 && P.cards[0].words.indexOf('· Quiet') >= 0, P && P.cards[0]);
    await page.screenshot({ path: path.join(WORK, 'lcl-5-vault.png') });
    await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=vault-chat]'), 'the vault-chat card');
    P = await until(async () => { const x = await readPanel(frame); return x && x.detail && /What it has/.test(x.detail.join('|')) ? x : null; }, 20000);
    const D3 = (P && P.detail || []).join('|');
    check('its page says it is private (sealed with a key only its members hold), voice off, video off, chat not kept, and the title the key opened', /Private\|Yes\. Its title and notes are sealed with a key only its members hold\./.test(D3) && /Voice off, video off, chat not kept/.test(D3) && /^Hush hush\|/.test(D3), D3);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 1 && !x.detail ? x : null; }, 15000);

    // ---------------------------------------------------------------- agora: a host the page holds no certificate for, so the button asks first
    phase = 'I';
    go = await keoCall(frame, 'world.go', { kind: 'lounge', address: B.addr('agora') });
    frame = await waitForWorld(page, 'lounge');
    P = await until(async () => { const x = await readPanel(frame); return x && x.cards.length === 2 && x.cards.some((c) => c.words.indexOf('The forum') >= 0) ? x : null; }, 40000);
    check('agora lists its two clusters from a plain read, forum with its title', !!P && eq(P.cards.map((c) => c.name), ['forum', 'stoa']), P && P.cards.map((c) => c.name));
    const bPosts = () => outside.filter((x) => /^POST /.test(x) && x.includes(B.origin));
    await click(page, await rectOfText(frame, 'Show my private clusters'), 'Show my private clusters');
    const q1 = await ask(false);
    check('the shell\'s question names the constellation and says it asks the host in the person\'s name which clusters they may see', /Look at the rooms of .*agora\?/.test(q1.title) && /which rooms of the constellation agora you may see/.test(q1.text), q1);
    P = await until(async () => { const x = await readPanel(frame); return x && /Not done: it was not confirmed\./.test(x.text) ? x : null; }, 20000);
    check('a "No" shows the shell\'s sentence under the header, keeps the two cards and the button, and sends nothing', !!P && P.cards.length === 2 && /Show my private clusters/.test(P.text) && bPosts().length === 0, P && [P.text, bPosts()]);
    await page.screenshot({ path: path.join(WORK, 'lcl-6-no.png') });
    await sleep(10500);        // the shell does not ask again for ten seconds after a "No"
    await click(page, await rectOfText(frame, 'Show my private clusters'), 'Show my private clusters');
    const q2 = await ask(true);
    check('after the ten seconds the question comes again, and a "Yes" is answered', /Look at the rooms of/.test(q2.title), q2);
    P = await until(async () => { const x = await readPanel(frame); return x && /Showing the private clusters you may see as well/.test(x.text) ? x : null; }, 40000);
    check('then the list says the private ones are shown as well, still two cards, the sentence of the "No" gone and no button', !!P && P.cards.length === 2 && !/Not done/.test(P.text) && !/Show my private clusters/.test(P.text), P && P.text);
    check('exactly one signed POST was made to that host for it', bPosts().filter((x) => /\/c\/agora\/rooms/.test(x)).length === 1, bPosts());
    await page.screenshot({ path: path.join(WORK, 'lcl-7-yes.png') });

    phase = 'J';
    const worldErrors = errors.filter((e) => !/youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    check('no page error was raised', worldErrors.length === 0, worldErrors);
    check('the world frame never asked a host for anything', worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [worldSide, hostShaped]);
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) { try { await (h.close ? h.close() : h.stop && h.stop()); } catch (e) { /* closing */ } }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('TEST CRASHED ' + (e && e.stack || e)); process.exit(1); });
