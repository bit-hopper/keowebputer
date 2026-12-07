// The REAL postcard editor in its LOCAL mode (kernel PostCardEditor.newLocalCard, Post -> LocalIdentity.cxPost -> bridge op cx.post), as a person uses it: the editor
// is opened in the world in its normal window, text is typed with real key presses, the toolbar and the title field are used by real clicks, Post is a real click, and
// the shell's own question is answered by a real click, against a REAL keo-server host on a loopback port (the host's own code, from the sibling repository) and a
// virtual authenticator.
//
// What it shows: the editor of a card written on this device has no attachment, part, math, stamp, back-of-card, Send, Save, location, audience or Quiet control, and
// its title row says the title is sealed and takes 200 characters; typing starts no autosave and raises no error (the old one was "serialize error ... verificationMethod");
// Post with no words is refused in the shell's sentence in the editor's status line before any question; Post with words puts the shell's question (it names the
// constellation, the title and the first words); "No" keeps the editor open with the text as it was, the sentence in the status line, nothing on the host and no passkey
// asked; an edit clears the sentence; "Yes" posts: the host holds one new sealed post by this identity, Node opens it with another member's own key and gets the card the
// editor held (title, words, bold mark), the card is one `cardError` accepts, the callback given to newLocalCard is called with { address, id, seq } and the editor's window
// closes; a second card with a numbered list and a link goes through the same way; the world frame asked no host for anything.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxeditor-local-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The package must hold the kernel's PostCardEditor.js and LocalIdentity.js with the local mode.
// NOT shown: a real authenticator, the lounge's "+ Postcard" button (slice 3), a card pasted from outside (a pasted picture is let into the editor's document and refused only
// at Post; the world's own page policy is what stops its address being fetched, which is not checked here), the editor's preview button, a title of 200 characters.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxeditor-local-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js'), PX = sh('keo-cxpost.js');
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
const errors = [], consoleAll = [];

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
const textOf = (n) => n.type === 'text' ? n.text : (n.content || []).map(textOf).join(' ');
const hasMark = (n, name) => (n.marks || []).some((m) => m.type === name) || (n.content || []).some((c) => hasMark(c, name));
const hasNode = (n, name) => n.type === name || (n.content || []).some((c) => hasNode(c, name));
const hasLink = (n) => (n.marks || []).some((m) => m.type === 'link' && /^https:\/\/example\.org\//.test(m.attrs && m.attrs.href)) || (n.content || []).some(hasLink);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-identity.js', 'keo-cxpost.js', 'keo-cxwrite.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the local editor (newLocalCard, _postLocal) and cxPost', /newLocalCard: function/.test(K('PostCardEditor.js')) && /_postLocal: function/.test(K('PostCardEditor.js')) && /cxPost: function/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'ced-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 950 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [], hostShaped = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => {
    const u = r.url();
    try { const p = new URL(u); if (/^\/(@|c\/|dids\/|nodejs\/)/.test(p.pathname) && !/start\.html/.test(r.frame() ? r.frame().url() : '')) hostShaped.push(r.method() + ' ' + u); } catch (e) { /* not a URL */ }
    if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
    let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
    (own ? outside : worldSide).push(r.method() + ' ' + u);
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    let dialogAnswer = null;
    page.on('dialog', (d) => { const a = dialogAnswer; dialogAnswer = null; if (a === null) d.dismiss(); else d.accept(a); });
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { consoleAll.push(m.type() + ': ' + m.text().slice(0, 300)); if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const readQuestion = () => page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent }));
    const answer = (yes) => page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    const ask = async (yes) => { await waitQuestion(); await answer(yes); };

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Writer' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'ced-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    // the shell refuses to make or join a constellation for somebody with no name on any host: one is claimed on a SECOND host (tests/claim-name.js), so nothing
    // that is counted on the host under test changes
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception');
    const certs = {}; certs[E.did] = await F.cert(E, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const send = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: copies }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
    const readNode = async (name) => { const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error); return rr.reader; };
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json());
    const keyFor = async (name, P, n) => {
      const rr = await readNode(name), e = rr.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => x.indexOf(origin) >= 0 && /^POST /.test(x));

    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    const entriesBefore = (await logOf('ring')).entries.length;

    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');

    // open the local editor in its normal window; resolves when the ProseMirror view exists
    const openEditor = async (address) => {
      const o = await frame.evaluate((a) => new Promise((resolve) => {
        try { if (window.__ed && window.__ed.remove) window.__ed.remove(); } catch (e) { /* already gone */ }
        window.__ed = null; window.__posted = null; window.__postedCalls = 0;
        lively.require('lively.identity.PostCardEditor').toRun(() => {
          try {
            window.__ed = lively.identity.PostCardEditor.newLocalCard(a, { onPosted: (res) => { window.__posted = res; window.__postedCalls++; } });
            let n = 0; const t = setInterval(() => { n++; if (window.__ed.editorView) { clearInterval(t); resolve({ ok: true }); } else if (n > 150) { clearInterval(t); resolve({ ok: false, e: 'no editor view after 15 s' }); } }, 100);
          } catch (e) { resolve({ ok: false, e: String(e && e.stack || e).slice(0, 400) }); }
        });
      }), address);
      if (!o.ok) throw new Error('the local editor did not open: ' + o.e);
      await sleep(600);
      await frame.locator('.ProseMirror').first().click();
      await sleep(200);
    };
    const type = (s) => page.keyboard.type(s);
    const key = (k) => page.keyboard.press(k);
    const btn = async (title) => { await frame.locator('button[title="' + title + '"]').first().click(); await sleep(120); };
    const sel = async (title, value) => { await frame.locator('select[title="' + title + '"]').first().selectOption(value); await sleep(120); };
    const postBtn = () => frame.evaluate(() => { const b = Array.from(window.__ed.renderContext().shapeNode.querySelectorAll('.pce-floating-actions button')).find((x) => /Post/.test(x.textContent)); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const clickPost = async () => { const p = await postBtn(); if (!p) throw new Error('no Post button'); const off = await (await frame.frameElement()).boundingBox(); await page.mouse.click(off.x + p.x, off.y + p.y); };
    const status = () => frame.evaluate(() => { const s = window.__ed._statusEl; return s ? { text: s.textContent, title: s.title, error: s.classList.contains('pce-status-error'), w: s.getBoundingClientRect().width, clipped: s.scrollWidth > s.clientWidth + 1 || s.scrollHeight > s.clientHeight + 1 } : null; });
    const held = () => frame.evaluate(() => ({ doc: window.__ed.editorView.state.doc.toJSON(), title: (window.__ed._title || '').trim() }));
    const editorGone = () => frame.evaluate(() => !window.__ed || !window.__ed.world());

    phase = 'D';
    const n0 = worldSide.length;
    await openEditor(addr('ring'));
    const chrome = await frame.evaluate(() => {
      const sn = window.__ed.renderContext().shapeNode, vis = (n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden'; };
      const titles = Array.from(sn.querySelectorAll('button')).filter(vis).map((b) => b.title), pills = Array.from(sn.querySelectorAll('.pce-pill-btn')).filter(vis).map((b) => b.textContent.trim());
      const row = sn.querySelector('.pce-title-row'), input = row && row.querySelector('input');
      return { titles, pills, rowShown: !!row && vis(row), input: input ? { max: input.maxLength, ph: input.placeholder } : null, rowText: row ? row.innerText : null, win: window.__ed.getWindow && window.__ed.getWindow() ? window.__ed.getWindow().getTitle ? window.__ed.getWindow().getTitle() : 'window' : null, local: window.__ed._localMode === true, backBuilt: !!(window.__ed._backDiv || window.__ed._backBar || sn.querySelector('.pce-floating-actions-left')) };
    });
    note('buttons: ' + JSON.stringify(chrome.titles) + ' pills: ' + JSON.stringify(chrome.pills));
    check('the editor opened in its normal window, in local mode, with the title row shown', chrome.local && !!chrome.win && chrome.rowShown, chrome);
    const GONE = ['Upload attachment', 'Insert part', 'Math inline', 'Math display', 'Add a stamp to the back of the card', 'Back of card (arrange stamps)'];
    check('there is no attachment, part, math, stamp or back-of-card button', GONE.every((t) => chrome.titles.indexOf(t) < 0), chrome.titles);
    check('the back of the card is not built at all (no stamp arranger, no capsule for it)', chrome.backBuilt === false, chrome.backBuilt);
    check('the formatting buttons a card may use are there (bold, link, preview)', ['Bold', 'Italic', 'Insert/remove link', 'Preview (toggle)'].every((t) => chrome.titles.indexOf(t) >= 0), chrome.titles);
    check('the only pill is Post (its text is the icon name "send" and the word): no Send, Save, location, audience or Quiet', chrome.pills.length === 1 && /^sendPost$/.test(chrome.pills[0]), chrome.pills);
    const st0 = await frame.evaluate(() => ({ status: window.__ed._statusEl.textContent, tip: (window.__ed.renderContext().shapeNode.querySelector('.pce-title-row button') || {}).title }));
    check('the status line is empty once the editor is ready (the "Loading…" of the editor\'s script is gone), and the "Use first line" tooltip does not say the title is unencrypted', st0.status === '' && !!st0.tip && !/unencrypted/.test(st0.tip), st0);
    check('the title row takes 200 characters and says the title is sealed, not that it is unencrypted', !!chrome.input && chrome.input.max === 200 && /sealed with the rest of the card/.test(chrome.rowText) && !/Not encrypted|stored in the clear/i.test(chrome.rowText), chrome);
    await page.screenshot({ path: path.join(WORK, 'ced-1-opened.png') });

    phase = 'E';
    await clickPost();
    const empty = await until(async () => { const s = await status(); return s && /\S/.test(s.text) && !/Waiting/.test(s.text) ? s : null; }, 15000);
    check('Post with no words is refused in the shell\'s sentence, in the status line, in the error colour', !!empty && /needs some words/.test(empty.text) && empty.error === true, empty);
    check('no question was put to the person for it, and the editor is still open', !(await questionUp()) && !(await editorGone()));
    check('the status line shows the whole sentence: nothing cut off (its content is not wider than its box) and the full text is also its tooltip', !!empty && empty.clipped === false && empty.title === empty.text, empty);

    // typing: real keys, a real click on Bold, a real click into the title field
    await frame.evaluate(() => window.__ed.editorView.focus());
    await type('Hello ring, '); await btn('Bold'); await type('this is bold'); await btn('Bold'); await type(' and this is not.');
    await frame.locator('.pce-title-row input').first().click();
    await type('Local title');
    await sleep(2800); // longer than the editor's two-second autosave delay
    const typed = await frame.evaluate(() => ({ timer: !!window.__ed._saveTimer, inflight: !!window.__ed._saveInFlight, edited: window.__ed._userHasEdited === true, objId: window.__ed._objId, st: window.__ed._statusEl.textContent }));
    check('typing and a title started no autosave: no timer, nothing in flight, no object made, the status line is empty again', !typed.timer && !typed.inflight && typed.edited && typed.objId === null && typed.st === '', typed);
    const first = await frame.evaluate(() => { const p = window.__ed.renderContext().shapeNode.querySelector('.ProseMirror > :first-child'); return p ? getComputedStyle(p).fontWeight : null; });
    check('the first line is drawn like the others, not as a bold title (the title has its own row)', first === '400', first);
    const cardBefore = await held();
    check('the editor holds what was typed: the words, a bold mark, and the title', textOf(cardBefore.doc).indexOf('Hello ring,') === 0 && hasMark(cardBefore.doc, 'bold') && cardBefore.title === 'Local title', cardBefore);
    check('and it is a card the shell\'s rules accept', PX.cardError({ v: 1, kind: 'postcard', title: cardBefore.title, doc: cardBefore.doc }) === null, PX.cardError({ v: 1, kind: 'postcard', title: cardBefore.title, doc: cardBefore.doc }));

    phase = 'F';
    const post0 = hostPosts().length;
    await clickPost();
    await waitQuestion();
    const q = await readQuestion();
    check('the shell\'s question names the constellation, the title and the first words', /^Post to /.test(q.title) && q.title.indexOf(addr('ring')) >= 0 && /Local title/.test(q.text) && /Hello ring, this is bold and this is not/.test(q.text), q);
    await page.screenshot({ path: path.join(WORK, 'ced-2-question.png') });
    await answer(false);
    const no = await until(async () => { const s = await status(); return s && /\S/.test(s.text) && !/Waiting/.test(s.text) ? s : null; }, 15000);
    note('the sentence after "No": ' + (no && no.text));
    check('"No" puts the shell\'s sentence in the status line, in the error colour', !!no && no.text.length > 5 && no.error === true, no);
    const afterNo = await held();
    check('the editor is still open with the same words and the same title', !(await editorGone()) && JSON.stringify(afterNo) === JSON.stringify(cardBefore), afterNo);
    check('nothing was posted: the callback was not called, the host\'s log has no new entry and no POST reached it', (await frame.evaluate(() => window.__postedCalls)) === 0 && (await logOf('ring')).entries.length === entriesBefore && hostPosts().length === post0, [(await logOf('ring')).entries.length, entriesBefore]);
    await page.screenshot({ path: path.join(WORK, 'ced-3-refused.png') });
    await frame.evaluate(() => window.__ed.editorView.focus());
    await type(' More.');
    const cleared = await status();
    check('an edit takes the old sentence away', !!cleared && cleared.text === '' && cleared.error === false, cleared);

    phase = 'G';
    // the shell does not put a second question for ten seconds after a "No" (keo-confirm.js): the editor shows that sentence and stays as it is
    await clickPost();
    const quick = await until(async () => { const s = await status(); return s && /\S/.test(s.text) && !/Waiting/.test(s.text) ? s : null; }, 15000);
    check('Post again at once after a "No" is answered in the shell\'s words, "declined a moment ago", with no question and the editor still open', !!quick && /declined a moment ago/.test(quick.text) && quick.error === true && !(await questionUp()) && !(await editorGone()), quick);
    await sleep(10500);
    const cardYes = await held();
    check('(the card about to be posted is one the shell\'s rules accept)', PX.cardError({ v: 1, kind: 'postcard', title: cardYes.title, doc: cardYes.doc }) === null);
    await clickPost();
    await ask(true);
    const posted = await until(() => frame.evaluate(() => window.__posted), 30000);
    check('after "Yes" the callback given to newLocalCard is called once with the address, the post\'s id and its number', !!posted && posted.address === addr('ring') && /^[A-Za-z0-9_-]{43}$/.test(posted.id) && typeof posted.seq === 'number' && (await frame.evaluate(() => window.__postedCalls)) === 1, posted);
    check('and the editor\'s window closes', !!(await until(() => editorGone(), 15000)));
    const log1 = await logOf('ring');
    const entry = log1.entries[log1.entries.length - 1];
    check('the host holds one new entry: a post by this identity, with the id the answer gave, sealed for epoch 2', log1.entries.length === entriesBefore + 1 && entry.msg.hello.type === 'post' && entry.msg.hello.did === DID && !!posted && entry.receipt.event === posted.id && entry.msg.hello.body.kind === 'sealed' && entry.msg.hello.body.sealed.epoch === 2, entry && entry.msg.hello);
    let opened = null;
    try { opened = await PX.openPost(entry.msg.hello.body, eKey2, { space: cxOf.ring, author: DID, epoch: 2 }); } catch (e) { opened = { threw: e.code + ' ' + e.message }; }
    check('Node opens it with the key the OTHER member\'s own copy gives and gets the card the editor held: its title, its words and its bold mark', !!opened && !opened.threw && opened.title === cardYes.title && textOf(opened.doc) === textOf(cardYes.doc) && hasMark(opened.doc, 'bold'), opened);
    check('the card Node opened is one `cardError` accepts', !!opened && !opened.threw && PX.cardError(opened) === null);
    check('none of the card\'s words is in what the host holds', JSON.stringify(entry).indexOf('Hello ring') < 0 && JSON.stringify(entry).indexOf('Local title') < 0);

    phase = 'H';
    // a second card, with what the editor writes for a numbered list and for a link (the slice-1 rules), by real clicks
    await openEditor(addr('ring'));
    await type('First item'); await key('Enter'); await type('Second item');
    await key('Control+A'); await sel('List', 'ordered_list');
    await frame.evaluate(() => window.__ed.editorView.focus()); await sleep(100);
    await key('Control+End'); await key('Enter'); await key('Enter'); await type('read this page');
    await key('Shift+Home'); dialogAnswer = 'https://example.org/page?x=1'; await btn('Insert/remove link'); await sleep(300);
    // a paragraph that is only a link, and one that is only a web address: what the editor's link-preview plugin would ask a server about (after its 600 ms delay)
    await frame.evaluate(() => window.__ed.editorView.focus()); await sleep(100);
    await key('End'); await key('Enter'); await type('https://example.org/bare');
    await sleep(1800);
    const cardTwo = await held();
    check('the editor wrote a numbered list, a link and a plain web address (no link-preview card)', hasNode(cardTwo.doc, 'ordered_list') && hasLink(cardTwo.doc) && !hasNode(cardTwo.doc, 'link_preview_card') && /example\.org\/bare/.test(textOf(cardTwo.doc)), cardTwo.doc);
    check('and the shell\'s rules accept it', PX.cardError({ v: 1, kind: 'postcard', title: '', doc: cardTwo.doc }) === null, PX.cardError({ v: 1, kind: 'postcard', title: '', doc: cardTwo.doc }));
    await clickPost();
    await ask(true);
    const posted2 = await until(() => frame.evaluate(() => window.__posted), 30000);
    check('it is posted: the callback is called and the window closes', !!posted2 && !!(await until(() => editorGone(), 15000)), posted2);
    const log2 = await logOf('ring');
    const entry2 = log2.entries[log2.entries.length - 1];
    let opened2 = null;
    try { opened2 = await PX.openPost(entry2.msg.hello.body, eKey2, { space: cxOf.ring, author: DID, epoch: 2 }); } catch (e) { opened2 = { threw: e.code + ' ' + e.message }; }
    check('Node opens it and finds the numbered list and the link', !!opened2 && !opened2.threw && hasNode(opened2.doc, 'ordered_list') && hasLink(opened2.doc) && /First item/.test(textOf(opened2.doc)), opened2);

    phase = 'I';
    const mine = worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x));
    note('world-side requests since the editor was first opened: ' + JSON.stringify(worldSide.slice(n0)));
    check('the world frame asked no host for anything: no request outside the package, and none for a path only a host answers (/@handle, /c/, /dids/, and /nodejs/, where the link preview asks)', mine.length === 0 && hostShaped.length === 0, [mine, hostShaped]);
    check('the page\'s own requests to the host after the editor opened were the two posts only (plus plain GETs of the log and the key file)', hostPosts().length >= 2 && outside.filter((x) => x.indexOf(origin) >= 0).every((x) => /^GET /.test(x) || /\/events$/.test(x)), outside.filter((x) => x.indexOf(origin) >= 0 && !/^GET /.test(x) && !/\/events$/.test(x)));
    const autosave = consoleAll.filter((m) => /serialize error|verificationMethod|status: (Saving|Confirm passkey|…)$/.test(m));
    check('the console shows no autosave activity and no "serialize error" (the old error)', autosave.length === 0, autosave);
    const real = errors.filter((e) => !/youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    check('no page error was raised in the whole run (the world\'s two known messages, about a video player script and geolocation, left out)', real.length === 0, real);
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the run stopped: ' + (e && e.stack || e));
    console.log('console tail: ' + JSON.stringify(consoleAll.slice(-12)));
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closing */ } }
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
