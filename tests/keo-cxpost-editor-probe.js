// A PROBE, not a test (it does not end in -test and decides nothing about pass or fail): does what the REAL postcard editor writes pass the rules a card
// in a private constellation must meet (shell/keo-cxpost.js `cardError`)?
//
// The kernel's PostCardEditor is opened in a built keo package, signed in with a virtual authenticator, with nothing reachable on the network. For each
// scenario a NEW editor is opened and a person's actions are done on it: real key presses typed into the editor, real clicks on the toolbar's buttons, the
// toolbar's dropdowns chosen through the page (a dropdown's own popup is not drawn by the driver), the colour inputs set by value and an `input` event (the
// browser's colour picker cannot be driven), the link prompt answered. Then the document the editor holds (`editorView.state.doc.toJSON()`, the same
// call the editor's own preview and its "unchanged" test use) is given to keoCxPost's `cardError` in Node (the repository's file, not the package's copy), and the answer (accepted, or the sentence) is written
// down with the document. The editor is NOT given a card to save: this measures only the document, not a title, not the send.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxpost-editor-probe.js <repo root> <package folder> <work dir>
// Writes <work dir>/editor-probe.json. Use a FRESH work dir for each run. Headed unless KEO_HEADLESS=1.
// KEO_ONLY=<text> runs only the scenarios whose name contains the text and prints each document.
// NOT measured: a real colour picker, a font picked from the browser's own list popup, a paste from outside, drag and drop, the editor's attachment, part,
// math and preview buttons (refused by name by the card rules and not part of this question), more than one run, another browser.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const PX = require(path.join(REPO, 'shell', 'keo-cxpost.js'));
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start as ' + kind);
}

(async () => {
  const hardStop = setTimeout(() => { console.error('HARD STOP: the probe ran over eight minutes'); process.exit(3); }, 480000);
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'ed-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 950 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  const report = { startedAt: new Date().toISOString(), package: path.basename(EXT), mode: headless ? 'headless (new mode, channel chromium)' : 'headed', browser: ctx.browser() ? ctx.browser().version() : null, scenarios: [], requests: [], errors: [] };
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => report.errors.push('PAGEERROR ' + e.message.slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|Failed to load resource/.test(m.text())) report.errors.push('console: ' + m.text().slice(0, 300)); });
    ctx.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob|about|chrome):/.test(u)) report.requests.push(r.method() + ' ' + u.slice(0, 200)); });
    let dialogAnswer = null;
    page.on('dialog', (d) => { const a = dialogAnswer; dialogAnswer = null; if (a === null) d.dismiss(); else d.accept(a); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Probe' }).then((x) => ({ ok: true, did: x.did }), (e) => ({ ok: false, e: String(e && e.message || e) })));
    if (!made.ok) throw new Error('no identity: ' + made.e);
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => { /* the frame is replaced while this answers */ });
    frame = await waitForWorld(page, 'homestar');
    report.startup = await frame.evaluate(() => JSON.stringify(window.keo.init.startup).slice(0, 200));

    // open a new editor in the world (a previous one is removed first); resolves when the ProseMirror view exists
    const openEditor = async () => {
      const r = await frame.evaluate(() => new Promise((resolve) => {
        try { if (window.__ed && window.__ed.remove) window.__ed.remove(); } catch (e) { /* already gone */ }
        window.__ed = null;
        lively.require('lively.identity.PostCardEditor').toRun(() => {
          try {
            window.__ed = lively.identity.PostCardEditor.newCard('Probe', {});
            let n = 0; const t = setInterval(() => { n++; if (window.__ed.editorView) { clearInterval(t); resolve({ ok: true }); } else if (n > 150) { clearInterval(t); resolve({ ok: false, e: 'no editor view after 15 s' }); } }, 100);
          } catch (e) { resolve({ ok: false, e: String(e && e.stack || e).slice(0, 400) }); }
        });
      }));
      if (!r.ok) throw new Error('editor did not open: ' + r.e);
      await sleep(600);
      await frame.locator('.ProseMirror').first().click();
      await sleep(200);
    };
    const docJson = () => frame.evaluate(() => window.__ed.editorView.state.doc.toJSON());
    const type = (s) => page.keyboard.type(s);
    const key = (k) => page.keyboard.press(k);
    const all = () => key('Control+A');
    const btn = async (title) => { await frame.locator('button[title="' + title + '"]').first().click(); await sleep(120); };
    const sel = async (title, value) => { await frame.locator('select[title="' + title + '"]').first().selectOption(value); await sleep(120); };
    const colour = async (title, value) => { await frame.locator('input[title="' + title + '"]').first().evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, value); await sleep(120); };
    const refocus = async () => { await frame.evaluate(() => window.__ed.editorView.focus()); await sleep(100); };

    // [name, steps, what a card of this is expected to be, from reading the schema and the rules (written BEFORE the run)]
    const S = [
      ['plain two paragraphs', async () => { await type('Hello there'); await key('Enter'); await type('Second paragraph'); }],
      ['hard break (Shift+Enter)', async () => { await type('one'); await key('Shift+Enter'); await type('two'); }],
      ['bold italic underline', async () => { await type('Some words here'); await all(); await btn('Bold'); await btn('Italic'); await btn('Underline'); }],
      ['strikethrough', async () => { await type('struck'); await all(); await btn('Strikethrough'); }],
      ['superscript', async () => { await type('x2'); await all(); await btn('Superscript'); }],
      ['subscript', async () => { await type('h2o'); await all(); await btn('Subscript'); }],
      ['inline code', async () => { await type('a = 1'); await all(); await btn('Inline code'); }],
      ['heading 1 (Styles)', async () => { await type('A heading'); await sel('Styles', '1'); await refocus(); await key('End'); await key('Enter'); await type('then text'); }],
      ['heading 3 (Styles)', async () => { await type('Smaller heading'); await sel('Styles', '3'); }],
      ['bullet list', async () => { await type('one'); await key('Enter'); await type('two'); await all(); await sel('List', 'bullet_list'); }],
      ['numbered list', async () => { await type('one'); await key('Enter'); await type('two'); await all(); await sel('List', 'ordered_list'); }],
      ['numbered list, caret in one plain paragraph (nothing selected)', async () => { await type('one'); await sel('List', 'ordered_list'); }],
      ['numbered list under a heading, caret in the paragraph only', async () => { await type('A heading'); await sel('Styles', '1'); await refocus(); await key('End'); await key('Enter'); await type('item'); await sel('List', 'ordered_list'); }],
      ['checklist', async () => { await type('one'); await key('Enter'); await type('two'); await all(); await sel('List', 'check_list'); }],
      ['nested bullets (Tab)', async () => { await type('one'); await all(); await sel('List', 'bullet_list'); await refocus(); await key('End'); await key('Enter'); await key('Tab'); await type('inside'); }],
      ['blockquote', async () => { await type('quoted'); await btn('Blockquote'); }],
      ['code block', async () => { await type('let x = 1;'); await btn('Code block'); }],
      ['align centre', async () => { await type('centred'); await btn('Align center'); }],
      ['align right', async () => { await type('right'); await btn('Align right'); }],
      ['justify', async () => { await type('justified'); await btn('Justify'); }],
      ['line height 1.5', async () => { await type('spaced'); await sel('Line height', '1.5'); }],
      ['indent twice', async () => { await type('indented'); await btn('Indent'); await btn('Indent'); }],
      ['link', async () => { await type('a link here'); await all(); dialogAnswer = 'https://example.org/a?b=c'; await btn('Insert/remove link'); await sleep(300); }],
      ['link, mail address', async () => { await type('mail me'); await all(); dialogAnswer = 'mailto:someone@example.org'; await btn('Insert/remove link'); await sleep(300); }],
      ['text colour', async () => { await type('coloured'); await all(); await colour('Text color', '#cc0000'); }],
      ['highlight colour', async () => { await type('highlighted'); await all(); await colour('Highlight color', '#ffff00'); }],
      ['font Serif', async () => { await type('serif'); await all(); await sel('Font family', 'serif'); }],
      ['font Georgia', async () => { await type('georgia'); await all(); await sel('Font family', 'Georgia, serif'); }],
      ['font Comic', async () => { await type('comic'); await all(); await sel('Font family', '"Comic Sans MS", cursive'); }],
      ['a vendored font (first one the list holds that is not generic)', async () => {
        const v = await frame.locator('select[title="Font family"]').first().evaluate((s) => { const o = Array.from(s.options).find((x) => /^'/.test(x.value)); return o ? o.value : null; });
        report.vendoredFontValue = v;
        await type('vendored'); await all(); if (v) await sel('Font family', v);
      }],
      ['font size 24', async () => { await type('big'); await all(); const i = frame.locator('.pce-size-input').first(); await i.fill('24'); await i.press('Enter'); await sleep(150); }],
      ['font size with the plus button', async () => { await type('bigger'); await all(); await btn('Increase font size'); }],
      ['a web address typed as plain text', async () => { await type('see https://example.org/page for more '); await sleep(1500); }],
      ['unicode (accent, CJK, emoji)', async () => { await type('héllo 你好 😀 tab\there'); }],
      ['nothing typed', async () => { /* an empty editor */ }],
      ['a realistic card', async () => {
        await type('Weekend plans'); await sel('Styles', '2'); await refocus(); await key('End'); await key('Enter');
        await type('We meet at '); await btn('Bold'); await type('noon'); await btn('Bold'); await type(' by the lake.'); await key('Enter');
        await type('Bring food'); await key('Enter'); await type('Bring a blanket'); await key('Shift+ArrowUp'); await key('Shift+ArrowUp'); await sel('List', 'bullet_list');
      }],
    ];

    // KEO_ONLY=<text>: run only the scenarios whose name contains the text (case-insensitive); the whole list when it is not set
    const only = (process.env.KEO_ONLY || '').toLowerCase();
    for (let i = 0; i < S.length; i++) {
      const [name, steps] = S[i];
      if (only && name.toLowerCase().indexOf(only) < 0) continue;
      const entry = { name };
      try {
        await openEditor();
        await steps();
        await sleep(250);
        const doc = await docJson();
        entry.doc = doc;
        const sentence = PX.cardError({ v: 1, kind: 'postcard', title: '', doc });
        entry.accepted = !sentence;
        if (sentence) entry.sentence = sentence;
        // the same document, with the attributes that are only the editor's defaults written out by the editor taken away, to see what the REST of the document says
      } catch (e) { entry.threw = String(e && e.message || e).slice(0, 300); }
      report.scenarios.push(entry);
      console.log((entry.threw ? 'THREW   ' : entry.accepted ? 'ACCEPT  ' : 'REFUSED ') + name + (entry.sentence ? '  -> ' + entry.sentence : '') + (entry.threw ? '  -> ' + entry.threw : ''));
      if (only && entry.doc) console.log('   doc: ' + JSON.stringify(entry.doc));
      if (i === 0 || i === 20) { try { await page.screenshot({ path: path.join(WORK, 'editor-' + String(i).padStart(2, '0') + '.png') }); } catch (e) { /* page may be gone */ } }
    }
    report.counts = { scenarios: report.scenarios.length, accepted: report.scenarios.filter((s) => s.accepted).length, refused: report.scenarios.filter((s) => s.accepted === false).length, threw: report.scenarios.filter((s) => s.threw).length };
    console.log('\nSUMMARY ' + JSON.stringify(report.counts));
    console.log('REQUESTS OUTSIDE THE PACKAGE: ' + (report.requests.length ? '\n  ' + Array.from(new Set(report.requests)).join('\n  ') : 'none'));
    console.log('ERRORS: ' + (report.errors.length ? '\n  ' + Array.from(new Set(report.errors)).slice(0, 12).join('\n  ') : 'none'));
  } catch (e) {
    report.fatal = String(e && e.stack || e).slice(0, 800);
    console.error('FATAL ' + report.fatal);
  } finally {
    fs.writeFileSync(path.join(WORK, 'editor-probe.json'), JSON.stringify(report, null, 1));
    clearTimeout(hardStop);
    await ctx.close().catch(() => { /* already closed */ });
  }
})();
