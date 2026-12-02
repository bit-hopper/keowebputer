// Claiming and giving back a webID on a keo-server host that is reached over HTTPS under a made-up domain name, in real (not --dev) mode.
// Usage: [KEO_HEADLESS=1] [KEO_REAL=1] node tests/keo-hostclient-https-test.js <repo root> <package folder> <work dir> <keo-server folder>
// WHAT THIS IS: a real keo-server started WITHOUT --dev under the name keo-test.example (so its rate limits, its address guard and its rule that
// a claim must name an https origin are on), behind a small TLS proxy this script runs on 127.0.0.1:443 (the host speaks plain http and expects
// such a proxy), with a throwaway certificate this script makes with openssl. The browser it launches maps keo-test.example to 127.0.0.1 and
// trusts that ONE key (by its hash), so the shell's own requests really are https requests to a name, on the standard port, that a TLS
// handshake must pass.
// WHAT THIS IS NOT: a real domain, a real certificate authority, DNS, a real network, or a host anyone else can reach. The browser is told to
// trust the test's key, which a person's browser would not. The part of "a real https host" that stays unchecked is exactly that.
// Parts:
//   A  the shell's rules for this host name (https origin, the standard port only); the host really is in real mode
//   B  a claim over https: every request the shell page makes goes to https://keo-test.example, none to plain http or to the backend's own
//      port; the host's record is accepted by the host's own verifier; the certificate names the https origin
//   C  giving it back over https
//   D  the CONTROL: a second browser that does not trust the test's key. The same claim fails at the connection, in words, and the host never
//      sees a request. (Without this part a pass could mean the proxy was not in the way at all.)
// KEO_REAL=1: a REAL authenticator instead of a virtual one (headed; a person approves the OS prompts, announced before they start: up to 4:
// create = 2, the claim = 1, the give-back = 1 or none if the session's certificate is reused). Without it a virtual authenticator answers.
// Port 443 on 127.0.0.1 must be free; if it is not, the script says so and stops.
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const cp = require('child_process');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-hostclient-https-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const handles = require(path.join(SERVER, 'lib', 'handles.js'));
const ID = idOfPackage(EXT);
const real = process.env.KEO_REAL === '1';
const headless = !real && !!process.env.KEO_HEADLESS;
const NAME = 'keo-test.example';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 800) : '')); }
const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForGate(page) {
  for (let i = 0; i < 200; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(1500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
// a call inside the shell page that never throws into the test
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e), status: e && e.status, network: !!(e && e.network), name: e && e.name }; }
}, [fn.toString(), arg]);
const limited = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' did not finish in ' + ms / 1000 + ' s (a prompt not answered?)')), ms))]);

// the throwaway certificate, and the hash of its public key (what the browser is told to trust)
function makeCert(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  const run = (cmd, args, input) => cp.spawnSync(cmd, args, { encoding: 'buffer', input, env: Object.assign({}, process.env, { MSYS_NO_PATHCONV: '1' }) });
  let r = run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=' + NAME, '-addext', 'subjectAltName=DNS:' + NAME]);
  if (r.status !== 0) throw new Error('openssl could not make the certificate: ' + String(r.stderr || r.error));
  const pub = run('openssl', ['x509', '-in', cert, '-pubkey', '-noout']);
  const der = run('openssl', ['pkey', '-pubin', '-outform', 'der'], pub.stdout);
  if (pub.status !== 0 || der.status !== 0) throw new Error('openssl could not read the key: ' + String(pub.stderr || der.stderr));
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), spki: require('crypto').createHash('sha256').update(der.stdout).digest('base64') };
}
// the TLS proxy: terminates TLS on 127.0.0.1:443 and forwards to the host's plain http port, naming the client in X-Forwarded-For (the host is
// started with --trust-proxy semantics: its rate limits key on that address)
function proxyTo(port, tls, log) {
  const srv = https.createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
    log.push(req.method + ' ' + req.url);
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: Object.assign({}, req.headers, { 'x-forwarded-for': req.socket.remoteAddress }) }, (ur) => { res.writeHead(ur.statusCode, ur.headers); ur.pipe(res); });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  return new Promise((res, rej) => { srv.once('error', rej); srv.listen(443, '127.0.0.1', () => res(srv)); });
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const tls = makeCert(path.join(WORK, 'https-tls-' + process.pid));
  const H = await start({ dataDir: path.join(WORK, 'https-host-' + process.pid), host: NAME, dev: false, trustProxy: true, port: 0 });
  const seen = []; let hostPosts = 0; H.server.on('request', (req) => { if (req.method === 'POST') hostPosts++; });
  let proxy;
  try { proxy = await proxyTo(H.port, tls, seen); }
  catch (e) { await H.close().catch(() => {}); console.log('FATAL cannot listen on 127.0.0.1:443: ' + e.message + ' (is something else using the port?)'); process.exit(2); }
  say('MODE ' + (real ? 'REAL authenticator, headed' : (headless ? 'virtual authenticator, headless' : 'virtual authenticator, headed')) + '; host ' + H.host + ' (' + H.origin + ') in real mode, backend on port ' + H.port + ', TLS proxy on 127.0.0.1:443');
  const launch = (tag, trust) => chromium.launchPersistentContext(path.join(WORK, 'https-profile-' + tag + '-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP ' + NAME + ' 127.0.0.1'].concat(trust ? ['--ignore-certificate-errors-spki-list=' + tls.spki] : []) }, headless ? { channel: 'chromium' } : {}));
  const errors = [];
  async function session(ctx) {
    await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
    const out = []; ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* none */ } if (own) out.push(r.method() + ' ' + u); });
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    if (!real) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable', { enableUI: false });
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    }
    await page.goto(`chrome-extension://${ID}/start.html`);
    await waitForGate(page);
    await page.bringToFront();
    return { page, out };
  }
  async function signIn(page, label) {
    if (real) { say('>>> PROMPT 1 and 2 next: creating the passkey, then signing the new identity with it. Approve both.'); }
    const made = await limited(inPage(page, (l) => window.keoIdentity.create({ label: l }).then((x) => ({ did: x.did })), label), 150000, 'create');
    if (!made.ok) throw new Error('create failed: ' + made.name + ': ' + made.e);
    return made.r.did;
  }
  const ctx = await launch('a', true);
  let ctx2 = null;
  try {
    const { page, out } = await session(ctx);
    phase = 'A rules';
    const rules = await inPage(page, () => ({ hostErr: window.keoHostClient.hostError('keo-test.example'), origin: window.keoHostClient.originOf('keo-test.example'), portErr: window.keoHostClient.hostError('keo-test.example:8443'), portOrigin: (() => { try { return window.keoHostClient.originOf('keo-test.example:8443'); } catch (e) { return 'THROWS'; } })() }));
    check('the shell accepts the name, builds an https origin for it, and refuses the same name on another port (a real host uses the standard port)', rules.ok && rules.r.hostErr === null && rules.r.origin === 'https://' + NAME && !!rules.r.portErr && rules.r.portOrigin === 'THROWS', rules);
    check('the host is in real mode: it answers for the name and its origin is https', H.host === NAME && H.origin === 'https://' + NAME, [H.host, H.origin]);

    phase = 'B claim over https';
    const DID = await signIn(page, 'Https host test');
    if (real) say('>>> PROMPT 3 next: the claim. Your passkey vouches for this device to ' + NAME + '. Approve it.');
    out.length = 0; seen.length = 0; const postsBefore = hostPosts;
    const c = await limited(inPage(page, (a) => window.keoHostClient.claim(a), { name: 'httpsname', host: NAME }), 150000, 'the claim');
    check('the claim over https succeeds: a record for httpsname@' + NAME + ', active, for this DID', c.ok && c.r.address === 'httpsname@' + NAME && c.r.did === DID && c.r.status === 'active', c);
    check('every request the shell page made went to https://' + NAME + ' (none to plain http, none straight to the backend\'s port)', out.length > 0 && out.every((x) => new RegExp('^(GET|POST|OPTIONS) https://' + NAME.replace(/\./g, '\\.') + '/').test(x)), out);
    check('the TLS proxy carried those requests, and the host counted one claim', seen.length > 0 && hostPosts === postsBefore + 1, { seen: seen.slice(0, 6), posts: hostPosts - postsBefore });
    const pub = await (await fetch(H.url + '/.well-known/keo/id/httpsname')).json();
    const hv = pub.ok ? await handles.verifyRecord(pub.record, { host: NAME, name: 'httpsname', hostKeyZ32: H.hostKey.publicZ32, now: Date.now() }) : { ok: false, error: 'no record published' };
    check('the host\'s own verifier accepts the record, for this DID', hv.ok && hv.did === DID && hv.status === 'active', hv);
    const cert = pub.ok && pub.record.claim.bundle.cert;
    check('the certificate the host received names the https origin of the host, and not the extension\'s own origin', !!cert && cert.aud === 'https://' + NAME, cert && cert.aud);

    phase = 'C give back over https';
    if (real) say('>>> The give-back may or may not spend a prompt (the session\'s certificate may be reused). Approve one if it appears.');
    out.length = 0;
    const g = await limited(inPage(page, (a) => window.keoHostClient.release(a), { address: 'httpsname@' + NAME }), 150000, 'the give-back');
    check('giving the name back over https succeeds', g.ok && g.r.status === 'released', g);
    check('...over https only, and the host no longer holds it for this DID', out.length > 0 && out.every((x) => new RegExp('^(GET|POST|OPTIONS) https://' + NAME.replace(/\./g, '\\.') + '/').test(x)) && (!H.store.handle('httpsname') || H.store.handle('httpsname').status === 'released'), { out, stored: H.store.handle('httpsname') });
    await ctx.close().catch(() => {});

    phase = 'D control: a browser that does not trust the key';
    ctx2 = await launch('b', false);
    const s2 = await session(ctx2);
    if (real) say('>>> The control makes a second identity: PROMPT 1 and 2 again. Approve both. No claim prompt should follow, because the connection fails first.');
    await signIn(s2.page, 'Https control');
    const before2 = hostPosts, seen2 = seen.length;
    const c2 = await limited(inPage(s2.page, (a) => window.keoHostClient.claim(a), { name: 'untrusted', host: NAME }), 150000, 'the control claim');
    say('NOTE what the control claim said: ' + JSON.stringify({ e: c2.e, name: c2.name, network: c2.network }));
    check('without trusting the test\'s key the same claim FAILS, in words, as a connection failure', !c2.ok && c2.network === true && /reach|connect|network/i.test(c2.e), c2);
    check('...and the host saw no request at all from it, and kept nothing', hostPosts === before2 && !H.store.handle('untrusted') && seen.length === seen2, { posts: hostPosts - before2, seenMore: seen.length - seen2 });
    check('no page error in either browser', errors.length === 0, errors.slice(0, 4));
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the run stopped: ' + (e && e.stack || e));
  } finally {
    await ctx.close().catch(() => {}); if (ctx2) await ctx2.close().catch(() => {});
    await new Promise((r) => proxy.close(() => r())); await H.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'DONE') + ': ' + passed + ' passed, ' + failed + ' failed (' + (real ? 'REAL authenticator' : 'virtual authenticator') + (headless ? ', headless' : ', headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
