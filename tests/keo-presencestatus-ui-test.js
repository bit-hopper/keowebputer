// The STATUS PICKER of the pink presence panel (kernel AmbientPresencePanel: the avatar click, the four statuses, the duration flyout, the status line and the badge dot),
// in a real built package with a virtual authenticator, by REAL clicks and mouse moves. One browser, no host. It exists because two faults were found by reading and two probes
// (2026-12-23) and were then to be fixed only after being measured here:
//   1. After a reload with an explicit status stored the status line and the badge dot were BLANK: the panel's onLoad calls `_loadStatus`, which paints through `NS._panel`, and
//      `open()` sets `NS._panel` only after `createMorph()` has returned, so the paint is skipped; and since the status is marked explicit the panel's own `update()` leaves the
//      badge alone. The same path runs when the person signs out and in again (`close()` then `open()`).
//   2. The duration flyout of Idle, Do Not Disturb and Invisible is 180 px tall and starts at its row, but the picker sits just above a panel that is 12 px from the window's bottom
//      edge, so the flyout of the lower rows ran off the bottom: its last choices could not be clicked.
// What it shows: the status line and the dot after a first sign-in (Online, green); a status picked by real clicks (Do Not Disturb, Forever) painted at once; the same painted
// after a reload and after the panel is closed and opened again, for an explicit Do Not Disturb, an explicit Online, a timed status and one that has expired meanwhile; the flyout
// of each of the three rows at three window heights lying wholly inside the window, beside its row and left of the picker; the last choice of the lowest row reachable by a real
// click.
// NOT shown: a headed run, a real authenticator, a window under about 240 px high (by the code's arithmetic the picker, 164 px tall and standing above the panel, then runs off the TOP;
// not a fault of this slice and not measured; likewise the flyout's top clamp only matters below about 204 px), the picker when
// a call is on (the panel is then taller), the status of a signed-in identity on a host (the panel asks the host; there is none here), several tabs.
// Usage: [KEO_HEADLESS=1] node tests/keo-presencestatus-ui-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir; needs the kernel's
// AmbientPresencePanel.js of the change in the package)
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const errors = [];

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
async function rectOf(frame, pick) {
  const r = await frame.evaluate((src) => { const m = (new Function('return (' + src + ')'))()(); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, pick);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const centre = (r, what) => { if (!r) throw new Error('nothing there: ' + (what || '?')); return [r.x + r.w / 2, r.y + r.h / 2]; };

// what the panel shows: the model string AND the text really in the DOM, the dot's colour as the browser computes it, and the colours it ought to have, normalised by the browser
const readPanel = (frame) => frame.evaluate(() => {
  const NS = lively.identity.AmbientPresencePanel, p = NS._panel;
  if (!p || !p.world()) return { panel: false };
  const css = (c) => { const e = document.createElement('div'); e.style.backgroundColor = c.toString(); document.body.appendChild(e); const v = getComputedStyle(e).backgroundColor; e.remove(); return v; };
  const dot = p._badgeDot, dn = dot && dot.renderContext().shapeNode, cs = dn && getComputedStyle(dn);
  const sn = p._statusMorph.renderContext().shapeNode;
  return {
    panel: true, model: p._statusMorph.textString, dom: (sn.textContent || '').trim(),
    dot: !!dot, dotShown: !!dn && dn.getClientRects().length > 0 && cs.visibility !== 'hidden' && cs.opacity !== '0', dotFill: cs ? cs.backgroundColor : null,
    want: { online: css(NS.STATUS_ONLINE), idle: css(NS.STATUS_IDLE), dnd: css(NS.STATUS_DND), invisible: css(NS.STATUS_INVISIBLE) },
    status: NS._status, explicit: NS._explicitStatusSet, stored: NS._readPresenceState(),
  };
});
const dumpPanel = (s) => s.panel ? { model: s.model, dom: s.dom, dot: s.dot, dotShown: s.dotShown, dotFill: s.dotFill, status: s.status, explicit: s.explicit, stored: { status: s.stored.status, explicit: s.stored.statusExplicit } } : s;
const WORDS = { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', invisible: 'Invisible' };
function shows(s, status) { return s.panel && s.dom === WORDS[status] && s.model === WORDS[status] && s.dotShown && s.dotFill === s.want[status]; }

const avatar = '() => lively.identity.AmbientPresencePanel._panel._statusHitArea';
const popover = '() => $world.submorphs.filter((m) => m.name === "StatusPopover")[0]';
const rowOf = (i) => '() => { const b = $world.submorphs.filter((m) => m.name === "StatusPopover")[0]; return b && b.submorphs[' + i + ']; }';
const flyout = '() => $world.submorphs.filter((m) => m.name === "StatusDurationPopover")[0]';
const choiceOf = (i) => '() => { const b = $world.submorphs.filter((m) => m.name === "StatusDurationPopover")[0]; return b && b.submorphs[' + i + ']; }';
const ROW = { online: 0, idle: 1, dnd: 2, invisible: 3 };
const readMenu = (frame) => frame.evaluate(() => {
  const NS = lively.identity.AmbientPresencePanel;
  const rc = (m) => { if (!m) return null; const b = m.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const pop = $world.submorphs.filter((m) => m.name === 'StatusPopover')[0], fly = $world.submorphs.filter((m) => m.name === 'StatusDurationPopover')[0];
  return { vw: window.innerWidth, vh: window.innerHeight, scrollY: window.pageYOffset, pop: rc(pop), fly: rc(fly), flyFor: NS._durationStatus, rows: pop ? pop.submorphs.map(rc) : [], choices: fly ? fly.submorphs.map(rc) : [], panel: rc(NS._panel) };
});

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  const panelSrc = fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', 'AmbientPresencePanel.js'), 'utf8');
  check('the package holds the panel file with the status picker', /_openDurationSubmenu/.test(panelSrc) && /_loadStatus/.test(panelSrc));

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'ps-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--disable-gpu'] }, headless ? { channel: 'chromium' } : {}));
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ } if (own) outside.push(r.method() + ' ' + u); });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page);
    const reload = async () => { await page.reload(); await sleep(2500); frame = await waitForWorld(page); for (let i = 0; i < 40; i++) { if ((await readPanel(frame).catch(() => ({ panel: false }))).panel) break; await sleep(250); } await sleep(600); };
    const setViewportHeight = async (h) => { await page.setViewportSize({ width: 1200, height: h }); for (let i = 0; i < 30; i++) { await sleep(200); const m = await readMenu(frame).catch(() => null); if (m && m.panel && Math.abs(m.panel.b - (m.vh - 12)) <= 1.5) break; } await sleep(200); };
    const openMenu = async () => {
      const m0 = await readMenu(frame); if (m0.pop) return;
      const [x, y] = centre(await rectOf(frame, avatar), 'avatar'); await page.mouse.move(x, y); await page.mouse.click(x, y);
      for (let i = 0; i < 20; i++) { await sleep(150); if ((await readMenu(frame)).pop) return; }
    };
    const hoverRow = async (status) => {
      const [x, y] = centre(await rectOf(frame, rowOf(ROW[status])), 'row ' + status);
      await page.mouse.move(x - 30, y - 2, { steps: 3 }); await page.mouse.move(x, y, { steps: 3 });
      for (let i = 0; i < 20; i++) { await sleep(150); const m = await readMenu(frame); if (m.fly && m.flyFor === status) return m; }
      return readMenu(frame);
    };
    // From the hovered row straight left into the flyout, then along it to the choice: a diagonal path from a row to its flyout can cross the next row, whose hover then opens
    // ITS flyout (a real person's mouse does this too, but it is not what is being measured here). Says whether the choice's middle is on the flyout at all (it is not when it is
    // below the window's edge).
    const toChoice = async (status, i) => {
      const fo = await frame.frameElement(), off = await fo.boundingBox();
      const row = await rectOf(frame, rowOf(ROW[status])), ch = await rectOf(frame, choiceOf(i)), fl = await rectOf(frame, flyout);
      const [rx, ry] = centre(row, 'row'), [cx2, cy2] = centre(ch, 'choice');
      const onFlyout = await frame.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); const f = $world.submorphs.filter((q) => q.name === 'StatusDurationPopover')[0]; return !!(el && f && f.renderContext().shapeNode.contains(el)); }, [cx2 - off.x, cy2 - off.y]);
      if (ry > fl.y && ry < fl.y + fl.h) await page.mouse.move(fl.x + fl.w / 2, ry, { steps: 6 });
      await page.mouse.move(cx2, cy2, { steps: 4 });
      return { x: cx2, y: cy2, onFlyout };
    };
    const closeMenu = async () => { await page.keyboard.press('Escape'); for (let i = 0; i < 10; i++) { await sleep(120); const m = await readMenu(frame); if (!m.pop && !m.fly) return; } };

    // ---- setup: an identity, signed in, in a world with the presence panel ------------------------------------------------------------------------
    phase = 'B';
    let r = await keoCall(frame, 'identity.create', { label: 'Reader', backup: 'skip' });
    check('(setup) an identity is made', r.ok, r);
    await reload();
    let s = await readPanel(frame);
    check('(setup) after a reload the person is signed in and the presence panel is up', s.panel === true, s);
    errors.length = 0; outside.length = 0;

    // ---- C. nothing stored: the default -----------------------------------------------------------------------------------------------------------
    phase = 'C';
    check('the panel has no stored status on a first sign-in', !s.stored || !s.stored.status, s.stored);
    check('a first sign-in shows Online in the status line and a green badge dot', shows(s, 'online'), dumpPanel(s));

    // ---- D. a status picked by real clicks --------------------------------------------------------------------------------------------------------
    phase = 'D';
    await openMenu();
    let m = await readMenu(frame);
    check('a real click on the avatar opens the picker with its four rows', !!m.pop && m.rows.length === 4, { pop: m.pop, rows: m.rows.length });
    m = await hoverRow('dnd');
    check('hovering Do Not Disturb opens its flyout of six choices', !!m.fly && m.flyFor === 'dnd' && m.choices.length === 6, { flyFor: m.flyFor, n: m.choices.length });
    let pt = await toChoice('dnd', 5);
    check('the middle of Forever (Do Not Disturb) is on the flyout', pt.onFlyout, pt);
    await page.mouse.click(pt.x, pt.y); await sleep(500);
    s = await readPanel(frame);
    check('a real click on Forever paints Do Not Disturb at once (line and red dot)', shows(s, 'dnd'), dumpPanel(s));
    check('the picked status is kept as an explicit one with no expiry', s.stored.status === 'dnd' && s.stored.statusExplicit === true && !s.stored.statusExpiresAt, s.stored);
    check('the picker is gone after the pick', !(await readMenu(frame)).pop);

    // ---- E. fault 1: the stored status after a reload, and after the panel is closed and opened -----------------------------------------------------
    phase = 'E';
    await reload();
    s = await readPanel(frame);
    check('after a reload the status line says Do Not Disturb (in the DOM, not only the model)', s.panel && s.dom === 'Do Not Disturb', dumpPanel(s));
    check('after a reload the badge dot is shown and red', s.panel && s.dotShown && s.dotFill === s.want.dnd, dumpPanel(s));
    check('after a reload the namespace holds the stored status as an explicit one', s.status === 'dnd' && s.explicit === true, dumpPanel(s));
    check('after a reload the stored copy is untouched', s.stored.status === 'dnd' && s.stored.statusExplicit === true, s.stored);
    if (process.env.KEO_SHOTS) await page.screenshot({ path: path.join(process.env.KEO_SHOTS, 'ps-reload-dnd.png'), clip: { x: 780, y: 700, width: 420, height: 100 } });

    // the same path as signing out and in: close() forgets the namespace's status, open() makes a new panel that loads it again
    s = await frame.evaluate(() => { const NS = lively.identity.AmbientPresencePanel; NS.close(); return { closed: !NS._panel, status: NS._status, explicit: NS._explicitStatusSet }; });
    check('(setup) close() drops the panel and forgets the status held in memory, as a sign-out does', s.closed && s.status === null && s.explicit === false, s);
    await frame.evaluate(() => lively.identity.AmbientPresencePanel.open()); await sleep(800);
    s = await readPanel(frame);
    check('a panel opened again (sign-in) shows Do Not Disturb with a red dot', s.panel && s.dom === 'Do Not Disturb' && s.dotShown && s.dotFill === s.want.dnd, dumpPanel(s));

    // an explicit Online (a person who picked Online on purpose)
    await frame.evaluate(() => lively.identity.AmbientPresencePanel._saveStatusLocal('online', null, true));
    await reload();
    s = await readPanel(frame);
    check('an explicit Online stored: after a reload the line says Online and the dot is green', shows(s, 'online'), dumpPanel(s));

    // a timed status that is still running (15 minutes, written the way the picker writes it)
    await frame.evaluate(() => lively.identity.AmbientPresencePanel._saveStatusLocal('invisible', new Date(Date.now() + 15 * 60 * 1000).toISOString(), true));
    await reload();
    s = await readPanel(frame);
    check('a timed Invisible still running: after a reload the line says Invisible and the dot is grey', shows(s, 'invisible'), dumpPanel(s));
    check('...and the timer that ends it is armed', await frame.evaluate(() => !!lively.identity.AmbientPresencePanel._statusRevertTimer));

    // idle, explicit
    await frame.evaluate(() => lively.identity.AmbientPresencePanel._saveStatusLocal('idle', null, true));
    await reload();
    s = await readPanel(frame);
    check('an explicit Idle stored: after a reload the line says Idle and the dot is amber', shows(s, 'idle'), dumpPanel(s));

    // a stored status that ran out while the browser was shut
    await frame.evaluate(() => lively.identity.AmbientPresencePanel._saveStatusLocal('dnd', new Date(Date.now() - 60 * 1000).toISOString(), true));
    await reload();
    s = await readPanel(frame);
    check('a stored status that has expired: after a reload the line says Online and the dot is green', shows(s, 'online'), dumpPanel(s));

    // ---- F. fault 2: the duration flyout inside the window --------------------------------------------------------------------------------------
    phase = 'F';
    await frame.evaluate(() => lively.identity.AmbientPresencePanel._saveStatusLocal('online', null, false));
    await reload();
    const heights = [800, 600, 1000];
    for (const h of heights) {
      await setViewportHeight(h);
      await openMenu();
      for (const status of ['idle', 'dnd', 'invisible']) {
        m = await hoverRow(status);
        const tag = status + ' at ' + h + ' px high';
        if (!m.fly || m.flyFor !== status) { check('the flyout of ' + tag + ' is open', false, { flyFor: m.flyFor, pop: m.pop }); continue; }
        const row = m.rows[ROW[status]], f = m.fly;
        check('the flyout of ' + tag + ' keeps its size (160 x 180)', Math.abs(f.w - 160) <= 1 && Math.abs(f.h - 180) <= 1, { w: f.w, h: f.h });
        check('the flyout of ' + tag + ' lies wholly inside the window', f.y >= -0.5 && f.b <= m.vh + 0.5 && f.x >= -0.5 && f.r <= m.vw + 0.5, { fly: f, vh: m.vh, vw: m.vw });
        check('the flyout of ' + tag + ' is beside its row (they share part of their height)', f.y < row.b && f.b > row.y, { fly: f, row });
        check('the flyout of ' + tag + ' is left of the picker and does not cover it', f.r <= m.pop.x + 0.5, { fly: f, pop: m.pop });
        check('every choice of ' + tag + ' is inside the window', m.choices.length === 6 && m.choices.every((c) => c.y >= -0.5 && c.b <= m.vh + 0.5), m.choices.map((c) => [Math.round(c.y), Math.round(c.b)]));
        if (process.env.KEO_SHOTS && status === 'invisible' && h === 800) await page.screenshot({ path: path.join(process.env.KEO_SHOTS, 'ps-flyout-invisible-800.png'), clip: { x: 600, y: 450, width: 600, height: 350 } });
      }
      await closeMenu();
    }

    // the last choice of the lowest row, by a real click, at the height the owner measured
    phase = 'G';
    await setViewportHeight(800);
    await openMenu();
    m = await hoverRow('invisible');
    check('(setup) the Invisible flyout is open at 800 px', !!m.fly && m.flyFor === 'invisible', m);
    if (m.fly) {
      pt = await toChoice('invisible', 5);
      check('the middle of Forever (Invisible) is on the flyout, not below the window\'s edge', pt.onFlyout, pt);
      if (pt.onFlyout) { await page.mouse.click(pt.x, pt.y); await sleep(500); }
      s = await readPanel(frame);
      check('a real click on the last choice of Invisible at 800 px paints Invisible (line and grey dot)', shows(s, 'invisible'), dumpPanel(s));
      check('...and keeps it with no expiry', s.stored.status === 'invisible' && s.stored.statusExplicit === true && !s.stored.statusExpiresAt, s.stored);
    }
    await closeMenu();

    phase = 'H';
    check('no request outside the package', outside.length === 0, outside.slice(0, 5));
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the run stopped: ' + (e && e.stack || e));
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (errors.length) console.log('page errors:\n' + errors.slice(0, 10).join('\n'));
  process.exit(failed ? 1 : 0);
})();
