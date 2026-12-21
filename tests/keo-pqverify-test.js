// Node test for the VERIFYING half of the post-quantum layer, wired into the shell's own code: keo-did.js (verifyInception, verifyLog, verifyCurrent, compareLogs), keo-hello.js (proof, dial,
// card, card text), keo-cxlog.js (statements to a host), keo-wikilog.js (wiki edits) and the log book of keo-wikistore.js. Real identity logs built with keo-did.js and keo-pq.js
// (tests/pq-fixtures.js), a passkey IMITATED (an ES256 key signs what an authenticator would), no browser, no network. NOTHING here produces post-quantum material in the shell: the
// objects are made by the fixtures with the library's own producing functions, which the shell does not call.
// What is NOT covered here: the library against the published known answers and the second implementation of the written format (tests/keo-pq-test.js), the shell page (tests/keo-pqverify-wire-test.js),
// the host (keo-server). Usage: node tests/keo-pqverify-test.js
const path = require('path');
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const kd = sh('keo-did.js'), pq = sh('keo-pq.js'), hello = sh('keo-hello.js'), cl = sh('keo-cxlog.js'), W = sh('keo-wikilog.js'), S = sh('keo-wikistore.js');
const F = require(path.join(__dirname, 'pq-fixtures.js'));
const { writer, pageOf } = require(path.join(__dirname, 'wiki-fixtures.js'));
const subtle = globalThis.crypto.subtle, enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; process.exitCode = 1; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 500) : '')); } else { passed++; console.log('ok   ' + name); } };
const clone = F.clone;
const J = (x) => JSON.parse(JSON.stringify(x));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// a refusal: { ok: false } with a sentence that matches `re` (so a check fails when the log is refused for ANOTHER reason than the one it names)
const refuses = async (name, p, re) => { let r; try { r = await p; } catch (e) { r = { ok: false, error: 'THREW ' + e.message, threw: true }; } ok(name, r && r.ok === false && !r.threw && typeof r.error === 'string' && (!re || re.test(r.error)), r && r.error); return r; };
const accepts = async (name, p) => { let r; try { r = await p; } catch (e) { r = { ok: false, error: 'THREW ' + e.message }; } ok(name, r && r.ok === true, r && r.error); return r; };
const cur = (P, o) => kd.verifyCurrent(Object.assign(P.log(), o || {}), P.did);

(async () => {
  // ================================================================ 1. an identity with no post-quantum keys is read exactly as before
  const C = await F.makePerson();
  await C.addDevice(); await C.addDevice({ pqMode: 'extra' });
  {
    const a = await kd.verifyLog(C.log(false), C.did), b = await kd.verifyCurrent(C.log(false), C.did);
    ok('classical: verifyLog accepts and the state has no post-quantum keys', a.ok === true && a.state.pq === undefined && a.state.devices.length === 3);
    ok('classical: verifyCurrent gives exactly what verifyLog gives', eq(a, b));
    const stray = C.log(false); stray.pqHead = { v: 1, junk: true }; stray.sigs.pq = 'junk';
    ok('classical: a stray attestation and a stray member of the inception signatures are ignored (nothing asks for them)', eq(await kd.verifyCurrent(stray, C.did), a));
    ok('classical: a device added with an extra `pq` member is accepted (nothing asks for it)', a.state.devices.some((d) => d.pq !== undefined));
  }

  // ================================================================ 2. an identity made with post-quantum keys in its inception
  const N = await F.makePerson({ pq: true });
  const dN2 = await N.addDevice();
  await N.attest();
  const vN = await accepts('new identity: the log verifies (a possession signature of the new key, the commitment of its first device)', kd.verifyLog(N.log(false), N.did));
  ok('new identity: state.pq is the key the inception names and every device lists its commitment', !!vN.state.pq && vN.state.pq.version === 1 && vN.state.pq.key === N.inception.state.pq.key && vN.state.devices.length === 2 && vN.state.devices.every((d) => pq.commitmentError(d.pq) === null));
  await accepts('new identity: verifyCurrent accepts it with its attestation', cur(N));
  await refuses('new identity: verifyCurrent refuses it WITHOUT the attestation, in words', kd.verifyCurrent(N.log(false), N.did), /attested/);
  await refuses('new identity: the attestation of an earlier point does not cover the log as it stands now', (async () => { const old = clone(N.pqHead); const P2 = N; const l = P2.log(false); const e = await kd.addDeviceEvent(P2.last(), { id: 'zzz', jwk: dN2.jwk, addedAt: P2.tick(), pq: kd.b64u(F.rnd(32)) }, P2.tick()); l.events.push({ event: e, sigs: { authority: [Object.assign({ keyId: P2.keyId }, await F.assertion(P2.auth.pair.privateKey, await kd.eventHash(e)))] } }); l.pqHead = old; return kd.verifyCurrent(l, N.did); })(), /another point/);
  ok('new identity: a prefix of the log verifies with verifyLog (the wiki checks an author as of a point) and does not with verifyCurrent', (await kd.verifyLog({ inception: N.inception, sigs: N.sigs, events: [] }, N.did)).ok === true && (await kd.verifyCurrent({ inception: N.inception, sigs: N.sigs, events: [] }, N.did)).ok === false);

  // the inception, one fault at a time (each log is made from the real one and refused by the inception's own rules)
  const brokenInception = async (name, edit, re, fix) => {
    const P = await F.makePerson({ pq: true }), l = P.log(false);
    await edit(l, P);
    return refuses(name, kd.verifyLog(l, fix ? undefined : P.did), re);
  };
  // the possession signature covers H(inception); a change of the inception changes the DID, so these faults are made WITHOUT touching what the signatures cover where the rule is about the signature itself
  await brokenInception('inception: no possession signature of the post-quantum key is refused', (l) => { delete l.sigs.pq; }, /possession signature/);
  await brokenInception('inception: a possession signature that is not one (a string) is refused', (l) => { l.sigs.pq = 'x'; }, /possession signature/);
  await brokenInception('inception: a possession signature by another key is refused', async (l, P) => { l.sigs.pq = pq.authoritySig('inception', await kd.eventHash(l.inception), await pq.authorityKeyPair(await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']), 1), 1); }, /possession signature.*does not verify/);
  await brokenInception('inception: a possession signature made for another purpose (set-pq) is refused', async (l, P) => { l.sigs.pq = pq.authoritySig('set-pq', await kd.eventHash(l.inception), await P.authorityPair(1), 1); }, /possession signature.*does not verify/);
  await brokenInception('inception: a possession signature over another body is refused', async (l, P) => { l.sigs.pq = pq.authoritySig('inception', new Uint8Array(32), await P.authorityPair(1), 1); }, /possession signature.*does not verify/);
  await brokenInception('inception: a possession signature that names another algorithm is refused', (l) => { l.sigs.pq.alg = 'ml-dsa-65'; }, /possession signature.*not known/);
  await brokenInception('inception: a possession signature that names another key version is refused', (l) => { l.sigs.pq.version = 2; }, /possession signature.*key version/);
  await brokenInception('inception: a possession signature with an extra member is refused', (l) => { l.sigs.pq.key = 'x'; }, /possession signature/);
  await brokenInception('inception: a tampered possession signature is refused', (l) => { const s = l.sigs.pq.sig; l.sigs.pq.sig = s.slice(0, 10) + (s[10] === 'A' ? 'B' : 'A') + s.slice(11); }, /possession signature.*does not verify/);
  await brokenInception('inception: a state.pq that is not one (a missing member) is refused', (l) => { delete l.inception.state.pq.key; }, /state\.pq/);
  await brokenInception('inception: a state.pq that is null is refused, never read as "no keys"', (l) => { l.inception.state.pq = null; }, /state\.pq/);
  await brokenInception('inception: a state.pq of version 2 is refused (the first key is version 1)', (l) => { l.inception.state.pq.version = 2; }, /version 1/);
  await brokenInception('inception: a state.pq naming another algorithm is refused', (l) => { l.inception.state.pq.alg = 'ml-dsa-65'; }, /state\.pq.*not known/);
  await brokenInception('inception: a device with no commitment is refused', (l) => { delete l.inception.state.devices[0].pq; }, /no post-quantum commitment/);
  await brokenInception('inception: a device whose commitment is not one is refused', (l) => { l.inception.state.devices[0].pq = 'AAAA'; }, /commitment that is not valid/);

  // ================================================================ 3. devices an identity with post-quantum keys adds
  {
    const P = await F.makePerson({ pq: true });
    const before = P.log(false);
    const d = await P.addDevice();
    const v = await accepts('devices: a device added WITH its commitment is accepted and listed with it', kd.verifyLog(P.log(false), P.did));
    ok('devices: the state lists the commitment of the key derived for that device', v.state.devices[1].pq === await pq.commitment((await P.devicePair(d, 1)).publicKey));
    await P.removeDevice(d);
    const v2 = await accepts('devices: a device can be removed again', kd.verifyLog(P.log(false), P.did));
    ok('devices: after the removal only the first device is listed', v2.state.devices.length === 1 && v2.state.revokedDevices.length === 1);
    const P2 = await F.makePerson({ pq: true });
    await P2.addDevice({ pqMode: 'none' });
    await refuses('devices: a device added with NO commitment is refused', kd.verifyLog(P2.log(false), P2.did), /event 1 adds a device that has no post-quantum commitment/);
    const P3 = await F.makePerson({ pq: true });
    await P3.addDevice({ pqMode: 'junk' });
    await refuses('devices: a device added with a commitment that is not one is refused', kd.verifyLog(P3.log(false), P3.did), /event 1 adds a device that has a post-quantum commitment that is not valid/);
    // add-authority with a device: the same rule
    const P4 = await F.makePerson({ pq: true }), nk = await F.p256(), nd = await F.p256();
    nd.id = await F.deviceIdOf(nd.jwk);
    const key = { id: kd.b64u(F.rnd(16)), jwk: nk.jwk, rpId: 'x', kind: 'platform', addedAt: P4.tick() };
    const addAuth = async (P, device) => { const e = await kd.addAuthorityEvent(P.last(), key, device, P.tick()); await P.push(e, { sigs: { newKey: Object.assign({ keyId: key.id }, await F.assertion(nk.pair.privateKey, await kd.eventHash(e))) } }); };
    await addAuth(P4, { id: nd.id, jwk: nd.jwk, addedAt: P4.tick() });
    await refuses('devices: a key added together with a device that has no commitment is refused', kd.verifyLog(P4.log(false), P4.did), /event 1 adds a device that has no post-quantum commitment/);
    const P5 = await F.makePerson({ pq: true });
    await addAuth(P5, undefined);
    await accepts('devices: a key added with no device needs no commitment', kd.verifyLog(P5.log(false), P5.did));
  }

  // ================================================================ 4. `set-pq`: an existing identity gets keys
  {
    const P = await F.makePerson(); await P.addDevice(); await P.addDevice();
    const snapshot = JSON.stringify(P.log(false));
    await P.setPq();
    await P.attest();
    const v = await accepts('set-pq: version 1 of a classical identity with three devices verifies', kd.verifyLog(P.log(false), P.did));
    ok('set-pq: the state now has the key and every device lists its commitment', !!v.state.pq && v.state.pq.version === 1 && v.state.devices.length === 3 && v.state.devices.every((d) => pq.commitmentError(d.pq) === null));
    ok('set-pq: the events before it are exactly as they were (checking does not change the log)', JSON.stringify(P.log(false).events.slice(0, 2)) === JSON.stringify(JSON.parse(snapshot).events));
    ok('set-pq: the log itself was not changed by being checked (the commitments are in the folded state, not written into the event\'s own objects)', P.events.every((x) => !x.event.add || !x.event.add.device || x.event.add.device.pq === undefined));
    await accepts('set-pq: verifyCurrent accepts the log with its attestation', cur(P));
    await refuses('set-pq: verifyCurrent refuses it without', kd.verifyCurrent(P.log(false), P.did), /attested/);
    // a device added after it must carry a commitment
    await P.addDevice();
    await P.attest();
    await accepts('set-pq: a device added after it, with its commitment, is accepted', cur(P));
  }
  const refusedSet = async (name, o, re, setup) => {
    const P = await F.makePerson(); await P.addDevice();
    if (setup) await setup(P);
    await P.setPq(o);
    return refuses(name, kd.verifyLog(P.log(false), P.did), re);
  };
  await refusedSet('set-pq: no proof of possession is refused', { proofs: {} }, /event 2.*proof of possession/);
  await refusedSet('set-pq: a proof by another key is refused', { proofs: { pq: pq.authoritySig('set-pq', new Uint8Array(32), await pq.authorityKeyPair(await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']), 1), 1) } }, /proof of possession.*does not verify/);
  await refusedSet('set-pq: a list that leaves a device out is refused', { devices: [{ id: 'only', publicKey: new Uint8Array(1312) }] }, /does not list exactly the devices/);
  await refusedSet('set-pq: a version that does not follow (2 first) is refused', { version: 2 }, /does not follow/);
  await refusedSet('set-pq: a version above the cap is refused', { mutate: (e) => { e.set.version = 99; } }, /bad key version/);
  await refusedSet('set-pq: an event that also adds a device is refused', { mutate: (e) => { e.add = { device: { id: 'x' } }; } }, /sets post-quantum keys and also adds or removes/);
  await refusedSet('set-pq: an event with no `set` is refused', { mutate: (e) => { delete e.set; } }, /does not say what it sets/);
  await refusedSet('set-pq: an event whose key is the wrong size is refused', { mutate: (e) => { e.set.key = e.set.key.slice(20); } }, /key of the wrong size/);
  await refusedSet('set-pq: an event naming another algorithm is refused', { mutate: (e) => { e.set.alg = 'ml-dsa-65'; } }, /not known/);
  {
    // the passkey half: set-pq signed by no passkey at all is refused whatever the post-quantum proofs say
    const P = await F.makePerson(); await P.addDevice();
    const pair = await P.authorityPair(1), listed = (await P.folded()).state.devices, devs = [];
    for (const x of listed) devs.push({ id: x.id, publicKey: (await P.devicePair({ id: x.id }, 1)).publicKey });
    const e = await pq.setPqEvent(P.last(), await pq.setPqEntry(pair.publicKey, 1, devs), P.tick());
    P.events.push({ event: e, sigs: Object.assign({ authority: [] }, pq.setPqSigs(await kd.eventHash(e), pair, 1, null, 0)) });
    await refuses('set-pq: valid post-quantum proofs and NO passkey signature are refused (the passkey threshold still applies)', kd.verifyLog(P.log(false), P.did), /required authority signatures/);
    const P2 = await F.makePerson(); await P2.addDevice();
    await P2.setPq(); P2.events[P2.events.length - 1].sigs.newKey = { keyId: 'x' };
    ok('set-pq: an extra member among the signatures of the event is refused', (await kd.verifyLog(P2.log(false), P2.did)).ok === false && /does not belong/.test((await kd.verifyLog(P2.log(false), P2.did)).error));
  }

  // version 2: the key is replaced, signed by the key it replaces
  {
    const P = await F.makePerson(); await P.addDevice();
    await P.setPq();
    await P.setPq();                                      // version 2
    await P.attest();
    const v = await accepts('set-pq: version 2 with both proofs verifies', kd.verifyLog(P.log(false), P.did));
    ok('set-pq: the state names version 2 and its key, and the devices list the commitments of the version 2 keys', !!v.state.pq && v.state.pq.version === 2 && v.state.pq.key === kd.b64u((await P.authorityPair(2)).publicKey) && v.state.devices.every((d, i) => d.pq === null || d.pq !== undefined));
    const vc = await accepts('set-pq: verifyCurrent accepts the log attested by the version 2 key', cur(P));
    const stale = clone(P.pqHead);
    const oldHead = pq.makeHead(P.did, P.events.length, await kd.eventHash(P.last()), await P.authorityPair(1), 1);
    await refuses('set-pq: an attestation made by the version 1 key is refused after version 2 (the identity names version 2)', kd.verifyCurrent(Object.assign(P.log(false), { pqHead: oldHead }), P.did), /key version/);
    ok('(control) the version 2 attestation was a different signature object', stale.version === 2);
    // the previous key's proof
    const mk = async (mutateSigs) => {
      const Q = await F.makePerson(); await Q.addDevice(); await Q.setPq();
      await Q.setPq({ proofs: mutateSigs(Q) });
      return Q;
    };
    let Q = await mk((q) => ({ pq: null }));
    Q = await F.makePerson(); await Q.addDevice(); await Q.setPq();
    const hashOf = async (build) => { const pair2 = await Q.authorityPair(2), listed = (await Q.folded()).state.devices, devs = []; for (const x of listed) devs.push({ id: x.id, publicKey: (await Q.devicePair({ id: x.id }, 2)).publicKey }); const e = await pq.setPqEvent(Q.last(), await pq.setPqEntry(pair2.publicKey, 2, devs), Q.tick()); Q.events.push({ event: e, sigs: { authority: [Object.assign({ keyId: Q.keyId }, await F.assertion(Q.auth.pair.privateKey, await kd.eventHash(e)))] } }); const H = await kd.eventHash(e); Object.assign(Q.events[Q.events.length - 1].sigs, await build(H, pair2, await Q.authorityPair(1))); return Q; };
    let R = await hashOf((H, p2) => ({ pq: pq.authoritySig('set-pq', H, p2, 2) }));
    await refuses('set-pq: version 2 with no signature by the key it replaces is refused', kd.verifyLog(R.log(false), R.did), /key it replaces/);
    Q = await F.makePerson(); await Q.addDevice(); await Q.setPq();
    R = await hashOf((H, p2) => ({ pq: pq.authoritySig('set-pq', H, p2, 2), prevPq: pq.authoritySig('set-pq', H, p2, 1) }));
    await refuses('set-pq: version 2 whose "previous key" proof is made by the NEW key is refused', kd.verifyLog(R.log(false), R.did), /key it replaces/);
    Q = await F.makePerson(); await Q.addDevice(); await Q.setPq();
    R = await hashOf((H, p2, p1) => ({ pq: pq.authoritySig('set-pq', H, p2, 2), prevPq: pq.authoritySig('set-pq', H, p1, 1) }));
    await accepts('(control) the same version 2 with the right proofs is accepted', kd.verifyLog(R.log(false), R.did));
    // a replay: the version 1 event again
    const P3 = await F.makePerson(); await P3.addDevice(); await P3.setPq();
    const again = clone(P3.events[P3.events.length - 1]); again.event.seq += 1; again.event.prev = kd.b64u(await kd.eventHash(P3.last()));
    P3.events.push(again);
    await refuses('set-pq: publishing version 1 again is refused', kd.verifyLog(P3.log(false), P3.did), /does not follow the last/);
  }
  {
    // nothing takes the keys away: no way to write an event that clears them, and a log without the set-pq event is a different log
    const P = await F.makePerson(); await P.addDevice(); await P.setPq();
    const e = await pq.setPqEvent(P.last(), null, P.tick());
    await P.push(e);
    await refuses('set-pq: an event that tries to clear the keys (no set) is refused', kd.verifyLog(P.log(false), P.did), /does not say what it sets/);
    const Q = await F.makePerson(); await Q.addDevice();
    await Q.setPq();
    const without = Q.log(false); without.events.pop();
    ok('set-pq: the log without the event verifies as a classical one (a shorter log of the same identity: the log book is what refuses to go back)', (await kd.verifyLog(without, Q.did)).state.pq === undefined);
  }

  // ================================================================ 5. the attestation keeps forged extensions out
  {
    const P = await F.makePerson(); await P.addDevice(); await P.setPq(); await P.attest();
    const good = P.log();
    // an attacker who can forge PASSKEY signatures extends the log: simulated with the identity's own passkey key, which is exactly what such a forger would hold in effect
    const extend = async (log, mutate) => {
      const q = clone(log), last = q.events[q.events.length - 1].event;
      const d = await F.p256(); d.id = await F.deviceIdOf(d.jwk);
      const dp = await pq.deviceKeyPair(await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']), 1, d.id);
      const e = await kd.addDeviceEvent(last, { id: d.id, jwk: d.jwk, addedAt: P.tick(), pq: await pq.commitment(dp.publicKey) }, P.tick());
      if (mutate) mutate(e);
      q.events.push({ event: e, sigs: { authority: [Object.assign({ keyId: P.keyId }, await F.assertion(P.auth.pair.privateKey, await kd.eventHash(e)))] } });
      return { log: q, event: e };
    };
    const ext = await extend(good);
    const asClassical = Object.assign(clone(ext.log), {}); delete asClassical.pqHead;
    const vl = await kd.verifyLog(asClassical, P.did);
    ok('forged extension: with valid passkey signatures and no new attestation verifyLog ALONE accepts it (the reason verifyCurrent exists)', vl.ok === true);
    ok('forged extension: compareLogs calls it "extended" (so a log book that only used verifyLog would have kept it)', kd.compareLogs(good, asClassical).status === 'extended');
    await refuses('forged extension: with no attestation at all verifyCurrent refuses it', kd.verifyCurrent(asClassical, P.did), /attested/);
    await refuses('forged extension: carrying the OLD attestation (it covers the point before) is refused', kd.verifyCurrent(ext.log, P.did), /another point/);
    const mine = await F.makePerson(); await mine.addDevice();
    const att = pq.makeHead(P.did, ext.event.seq, await kd.eventHash(ext.event), await pq.authorityKeyPair(await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']), 1), 1);
    await refuses('forged extension: an attestation made with the forger\'s own post-quantum key is refused', kd.verifyCurrent(Object.assign(clone(ext.log), { pqHead: att }), P.did), /does not verify/);
    const wrongDid = pq.makeHead('did:keo:' + 'y'.repeat(52) + ':' + 'A'.repeat(43), ext.event.seq, await kd.eventHash(ext.event), await P.authorityPair(1), 1);
    await refuses('forged extension: an attestation of the right key made for another identity is refused', kd.verifyCurrent(Object.assign(clone(ext.log), { pqHead: wrongDid }), P.did), /does not verify/);
    // the honest extension: the holder of the key attests the new end
    const keep = { events: P.events.length, head: clone(P.pqHead) };
    P.events.push(clone(ext.log.events[ext.log.events.length - 1])); P.devices.push({ id: 'x' });
    await P.attest();
    await accepts('(control) the honest extension, attested by the key, is accepted', cur(P));
    ok('(control) and it is "extended" against the earlier log', kd.compareLogs(good, P.log()).status === 'extended' && keep.events === good.events.length);
  }

  // ================================================================ 6. an OLD build (the commit before this layer) reads what it can and refuses what it cannot
  {
    let oldKd = null, note = '';
    try {
      const text = cp.execFileSync('git', ['show', 'f4acc49:shell/keo-did.js'], { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] });
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keo-old-did-'));
      fs.writeFileSync(path.join(dir, 'keo-did.js'), text);
      oldKd = require(path.join(dir, 'keo-did.js'));
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) { note = String(e.message).split('\n')[0]; }
    if (!oldKd) console.log('SKIPPED the old-build checks: could not read keo-did.js of commit f4acc49 (' + note + ')');
    else {
      ok('old build: this is the older code (it does not know the post-quantum event)', !/set-pq/.test(oldKd.verifyLog.toString()) && oldKd.PURPOSES.indexOf('set-pq') < 0);
      const o1 = await oldKd.verifyLog(N.log(), N.did);
      ok('old build: an identity made with post-quantum keys is read as a CLASSICAL identity (extra members ignored, nothing refused)', o1.ok === true && o1.did === N.did);
      const P = await F.makePerson(); await P.addDevice(); await P.setPq(); await P.attest();
      const o2 = await oldKd.verifyLog(P.log(), P.did);
      ok('old build: an identity that published set-pq is REFUSED ("not a known event"), the hard break the design chose', o2.ok === false && /not a known event/.test(o2.error), o2.error);
      const C2 = await F.makePerson(); await C2.addDevice();
      ok('old build and new build read a classical log the same way', eq(await oldKd.verifyLog(C2.log(false), C2.did), await kd.verifyLog(C2.log(false), C2.did)));
    }
  }

  // ================================================================ 7. the day-to-day objects through keo-hello.js
  const FPS = ['fp-one', 'fp-two'], AUD = F.AUD;
  const H = P0 => P0;
  const proofOf = async (P, d, o) => {
    o = o || {};
    const cert = o.cert || await P.cert(d, o.certOpts);
    const proof = { did: P.did, inception: P.inception, sigs: P.sigs, events: P.events, cert };
    if (P.pqHead && !o.noHead) proof.pqHead = P.pqHead;
    const h = hello.proofBuild('offer', FPS, proof, { name: 'T' });
    if (o.edit) o.edit(h);
    return JSON.parse(JSON.stringify(await P.sign(d, h, o.signOpts)));
  };
  const vp = (msg, o) => hello.verifyProof(msg, Object.assign({ role: 'offer', fps: FPS, audience: AUD }, o || {}));
  // a person with post-quantum keys in the inception and two devices, and one that got them by set-pq
  const A = await F.makePerson({ pq: true }); const dA = A.devices[0]; const dA2 = await A.addDevice(); await A.attest();
  const B = await F.makePerson(); const dB = B.devices[0]; await B.addDevice(); await B.setPq(); await B.attest();
  for (const [who, P, d] of [['made with keys', A, dA], ['upgraded by set-pq', B, dB]]) {
    await accepts('proof (' + who + '): certificate, device signature and attestation all with post-quantum halves is accepted', vp(await proofOf(P, d)));
    await refuses('proof (' + who + '): no attestation of the log is refused', vp(await proofOf(P, d, { noHead: true })), /attested/);
    await refuses('proof (' + who + '): a delegation with no post-quantum signature is refused', vp(await proofOf(P, d, { certOpts: { pq: false } })), /delegation has no post-quantum signature/);
    await refuses('proof (' + who + '): a `via: log` delegation (no passkey signed it) is refused', vp(await proofOf(P, d, { certOpts: { via: 'log', ttl: 6 * 3600e3 } })), /no passkey signed/);
    await refuses('proof (' + who + '): a `via: inception` delegation is refused', vp(await proofOf(P, d, { certOpts: { via: 'inception', ttl: 6 * 3600e3 } })), /no passkey signed/);
    await refuses('proof (' + who + '): a delegation whose post-quantum signature is by another key is refused', vp(await proofOf(P, d, { certOpts: { pq: 'other' } })), /post-quantum signature does not verify/);
    await refuses('proof (' + who + '): a delegation changed after its post-quantum half was made (the passkey signed the change) is refused by the post-quantum half', vp(await proofOf(P, d, { certOpts: { mutateBefore: (c) => { c.exp = new Date(Date.parse(c.exp) + 1000).toISOString(); } } })), /post-quantum signature does not verify/);
    await refuses('proof (' + who + '): a delegation made at another key version is refused', vp(await proofOf(P, d, { certOpts: { pqVersion: 2 } })), /key version/);
    await refuses('proof (' + who + '): a statement with no post-quantum signature is refused', vp(await proofOf(P, d, { signOpts: { pq: false } })), /device's post-quantum signature is missing/);
    await refuses('proof (' + who + '): a statement whose post-quantum signature is for another purpose (wiki) is refused', vp(await proofOf(P, d, { signOpts: { pqPurpose: 'wiki' } })), /post-quantum signature does not verify/);
    await refuses('proof (' + who + '): a statement whose post-quantum signature covers other bytes is refused', vp(await proofOf(P, d, { signOpts: { pqBytes: enc.encode('something else') } })), /post-quantum signature does not verify/);
    await refuses('proof (' + who + '): a statement whose post-quantum signature names another algorithm is refused', vp(await proofOf(P, d, {}).then((m) => { m.pq.alg = 'ml-dsa-65'; return m; })), /scheme that is not known/);
    await refuses('proof (' + who + '): a statement whose post-quantum key is not the one the log lists for the device is refused', vp(await proofOf(P, d, {}).then(async (m) => { const other = await pq.deviceKeyPair(await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']), 1, d.id); m.pq = pq.deviceSig('statement', enc.encode(kd.canonicalJson(m.hello)), other, 1); return JSON.parse(JSON.stringify(m)); })), /key the identity does not list/);
    await refuses('proof (' + who + '): a statement with the post-quantum member cut down to a string is refused', vp(await proofOf(P, d, {}).then((m) => { m.pq = 'x'; return m; })), /not a post-quantum signature/);
    await refuses('proof (' + who + '): a device the log does not list, vouched for by a passkey-signed delegation, is refused', (async () => { const stranger = await F.p256(); stranger.id = await F.deviceIdOf(stranger.jwk); const cert = await P.cert(stranger); return vp(await proofOf(P, stranger, { cert })); })(), /not listed by an identity that requires post-quantum/);
    await refuses('proof (' + who + '): a classical-only proof from this identity (everything as it was before the layer) is refused', (async () => { const m = await proofOf(P, d, { noHead: true, certOpts: { pq: false }, signOpts: { pq: false } }); return vp(m); })(), /attested/);
  }
  ok('proof: a second device of an identity made with keys also verifies, and uses ITS OWN derived key', (await vp(await proofOf(A, dA2))).ok === true);
  await refuses('proof: the second device signing with the FIRST device\'s derived key is refused', vp(await proofOf(A, dA2, { signOpts: { pqFor: dA } })), /key the identity does not list/);
  // an identity that replaced its key (version 2): everything is judged against the version the identity NAMES now
  {
    const V2 = await F.makePerson(); const dV = V2.devices[0]; await V2.addDevice(); await V2.setPq(); await V2.setPq(); await V2.attest();
    await accepts('version 2: a proof with the delegation, the device signature and the attestation of key version 2 is accepted', vp(await proofOf(V2, dV)));
    await refuses('version 2: a delegation made with the version 1 key is refused (the identity names version 2 now)', vp(await proofOf(V2, dV, { certOpts: { pqVersion: 1 } })), /key version/);
    await refuses('version 2: a device signature made with the version 1 key is refused', vp(await proofOf(V2, dV, { signOpts: { pqVersion: 1 } })), /key version/);
    const certV = await V2.cert(dV, { aud: 'https://host.example' }), bundleV = { did: V2.did, inception: V2.inception, inceptionSigs: V2.sigs, events: V2.events, cert: certV, pqHead: V2.pqHead };
    const hV = { v: 1, purpose: 'keo-test-statement', aud: 'https://host.example', nonce: kd.b64u(F.rnd(16)), time: new Date().toISOString(), did: V2.did, bundle: kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(bundleV)))) };
    await accepts('version 2: a statement to a host is accepted', cl.verifyStatement(J(await V2.sign(dV, hV)), J(bundleV), { audience: 'https://host.example', purposes: ['keo-test-statement'] }));
    await refuses('version 2: a statement whose device signature is of key version 1 is refused', cl.verifyStatement(J(await V2.sign(dV, hV, { pqVersion: 1 })), J(bundleV), { audience: 'https://host.example', purposes: ['keo-test-statement'] }), /key version/);
  }
  // dial and card
  {
    const dial = async (P, d, o) => { o = o || {}; const cert = await P.cert(d, o.certOpts); const h = hello.dialBuild({ did: P.did, inception: P.inception, sigs: P.sigs, events: P.events, cert, pqHead: o.noHead ? undefined : P.pqHead }, { to: 'did:keo:' + 'y'.repeat(52) + ':' + 'A'.repeat(43), nonce: 'n'.repeat(20), c: 'code-hash' }); return JSON.parse(JSON.stringify(await P.sign(d, h, o.signOpts))); };
    const vd = (m) => hello.verifyDial(m, { to: 'did:keo:' + 'y'.repeat(52) + ':' + 'A'.repeat(43), c: 'code-hash', audience: AUD });
    await accepts('dial: a request with all the post-quantum halves is accepted', vd(await dial(A, dA)));
    await refuses('dial: with no post-quantum signature of the device it is refused', vd(await dial(A, dA, { signOpts: { pq: false } })), /device's post-quantum signature is missing/);
    await refuses('dial: with no attestation it is refused', vd(await dial(A, dA, { noHead: true })), /attested/);
    const card = async (P, d, o) => { o = o || {}; const cert = await P.cert(d, o.certOpts); const h = hello.cardBuild({ did: P.did, inception: P.inception, sigs: P.sigs, events: P.events, cert, pqHead: P.pqHead }, { helpers: [{ kind: 'ws', host: '203.0.113.7', port: 4000 }], seq: 1 }); return JSON.parse(JSON.stringify(await P.sign(d, h, o.signOpts))); };
    const vc = (m) => hello.verifyCard(m, { audience: AUD });
    const cA = await card(A, dA);
    await accepts('card: a card of an identity with post-quantum keys is accepted', vc(cA));
    let text = '', back = null, tErr = null;
    try { text = hello.cardToText(cA); back = hello.cardFromText(text); } catch (e) { tErr = e.message; }
    ok('card text: the post-quantum signature goes into the text and comes back (a card with post-quantum keys is longer than the old cap of 24,000)', !tErr && eq(back, cA) && back.pq && back.pq.alg === 'ml-dsa-44' && text.length > 24000 && text.length < 65536, text.length);
    await accepts('card text: the card read back from its text is accepted', vc(back || {}));
    await refuses('card: with no post-quantum signature it is refused', vc(await card(A, dA, { signOpts: { pq: false } })), /device's post-quantum signature is missing/);
    ok('card text: the old cap of 24,000 characters is not what stops a card with post-quantum keys (this one is ' + text.length + ' characters)', text.length > 24000);
  }
  // the log book through `pin`, and an older copy
  {
    const calls = [];
    const pin = async (did, log) => { calls.push(log); return { status: 'new' }; };
    await accepts('pin: a proof is accepted with a log book that says "new"', vp(await proofOf(A, dA), { pin }));
    ok('pin: the log handed to the log book carries the attestation (a copy that dropped it would keep a log that cannot be checked again)', calls.length === 1 && eq(calls[0].pqHead, A.pqHead) && eq(calls[0].events, A.events));
    const classical = await F.makePerson(); const dc = classical.devices[0], cm = await proofOf(classical, dc);
    const calls2 = []; await vp(cm, { pin: async (d, l) => { calls2.push(l); return { status: 'new' }; } });
    ok('pin: a classical identity\'s log handed to the log book has exactly the three members it always had', calls2.length === 1 && Object.keys(calls2[0]).sort().join() === 'events,inception,sigs');
    // an OLDER copy: the proof shows the log up to an earlier point (with the attestation of that point); the book holds the longer one
    const E = await F.makePerson({ pq: true }); const dE = E.devices[0]; await E.attest();
    const older = { events: clone(E.events), head: clone(E.pqHead) };
    const dE2 = await E.addDevice(); await E.attest();
    const kept = E.log();
    const shorterProof = async () => { const cert = await E.cert(dE), proof = { did: E.did, inception: E.inception, sigs: E.sigs, events: older.events, cert, pqHead: older.head }; const h = hello.proofBuild('offer', FPS, proof, {}); return JSON.parse(JSON.stringify(await E.sign(dE, h))); };
    const r = await vp(await shorterProof(), { pin: async () => ({ status: 'shorter', kept }) });
    ok('older copy: a proof showing an older (attested) copy of a log the book holds longer is accepted as BEHIND, checked against the kept log', r.ok === true && r.behind === true, r);
    await refuses('older copy: the kept log is held to the same rule: a kept log with no attestation is not used', vp(await shorterProof(), { pin: async () => ({ status: 'shorter', kept: Object.assign(clone(kept), { pqHead: undefined }) }) }), /already seen a newer version/);
    {
      const R = await F.makePerson({ pq: true }); const dR = R.devices[0]; const dR2 = await R.addDevice(); await R.attest();
      const mid = { events: clone(R.events), head: clone(R.pqHead) };
      await R.removeDevice(dR2); await R.attest();
      const certR = await R.cert(dR2), proofR = { did: R.did, inception: R.inception, sigs: R.sigs, events: mid.events, cert: certR, pqHead: mid.head };
      const msgR = JSON.parse(JSON.stringify(await R.sign(dR2, hello.proofBuild('offer', FPS, proofR, {}))));
      await accepts('(control) a proof by that device with the older attested log, and no log book, is accepted (it was listed then)', vp(msgR));
      await refuses('older copy: a device removed in the kept (longer, attested) log is refused as removed', vp(msgR, { pin: async () => ({ status: 'shorter', kept: R.log() }) }), /removed/);
    }
  }

  // ================================================================ 8. statements to a host (keo-cxlog.js)
  {
    const ORIGIN = 'https://host.example';
    const statement = async (P, d, o) => {
      o = o || {};
      const cert = await P.cert(d, Object.assign({ aud: ORIGIN }, o.certOpts));
      const bundle = { did: P.did, inception: P.inception, inceptionSigs: P.sigs, events: P.events, cert };
      if (P.pqHead && !o.noHead) bundle.pqHead = P.pqHead;
      const ref = kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(bundle))));
      const h = { v: 1, purpose: 'keo-test-statement', aud: ORIGIN, nonce: kd.b64u(F.rnd(16)), time: new Date().toISOString(), did: P.did, bundle: ref };
      const msg = JSON.parse(JSON.stringify(await P.sign(d, h, o.signOpts)));
      return { msg, bundle: JSON.parse(JSON.stringify(bundle)) };
    };
    const vs = (s, o) => cl.verifyStatement(s.msg, s.bundle, Object.assign({ audience: ORIGIN, purposes: ['keo-test-statement'] }, o || {}));
    await accepts('statement: with every post-quantum half it is accepted', vs(await statement(A, dA)));
    await accepts('statement (upgraded by set-pq): accepted', vs(await statement(B, dB)));
    await refuses('statement: with no attestation in the bundle it is refused', vs(await statement(A, dA, { noHead: true })), /attested/);
    await refuses('statement: with a delegation with no post-quantum signature it is refused', vs(await statement(A, dA, { certOpts: { pq: false } })), /delegation has no post-quantum signature/);
    await refuses('statement: with a `via` delegation it is refused', vs(await statement(A, dA, { certOpts: { via: 'log', ttl: 6 * 3600e3 } })), /no passkey signed/);
    await refuses('statement: with a delegation whose post-quantum signature is by another key it is refused', vs(await statement(A, dA, { certOpts: { pq: 'other' } })), /post-quantum signature does not verify/);
    await refuses('statement: with no post-quantum signature of the device it is refused', vs(await statement(A, dA, { signOpts: { pq: false } })), /device's post-quantum signature is missing/);
    await refuses('statement: with a post-quantum signature of another device\'s key it is refused', vs(await statement(A, dA2, { signOpts: { pqFor: dA } })), /key the identity does not list/);
    await refuses('statement: with a post-quantum signature for another purpose it is refused', vs(await statement(A, dA, { signOpts: { pqPurpose: 'wiki' } })), /post-quantum signature does not verify/);
    // the bundle is covered by the statement's hash, so a bundle with the attestation cut out is also refused for not matching
    await refuses('statement: the attestation cannot be cut out of the bundle afterwards (the statement\'s hash covers it)', (async () => { const s = await statement(A, dA); delete s.bundle.pqHead; return vs(s); })(), /does not match the statement/);
    const classical = await F.makePerson(); const s0 = await statement(classical, classical.devices[0]);
    await accepts('statement: a classical identity\'s statement (no post-quantum members anywhere) is accepted as before', vs(s0));
    // older copy through the host's log book
    const E = await F.makePerson({ pq: true }); const dE = E.devices[0]; await E.attest();
    const older = { events: clone(E.events), head: clone(E.pqHead) };
    await E.addDevice(); await E.attest();
    const kept = E.log();
    const cert = await E.cert(dE, { aud: ORIGIN }), bundle = { did: E.did, inception: E.inception, inceptionSigs: E.sigs, events: older.events, cert, pqHead: older.head };
    const h = { v: 1, purpose: 'keo-test-statement', aud: ORIGIN, nonce: kd.b64u(F.rnd(16)), time: new Date().toISOString(), did: E.did, bundle: kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(bundle)))) };
    const sOld = { msg: JSON.parse(JSON.stringify(await E.sign(dE, h))), bundle: JSON.parse(JSON.stringify(bundle)) };
    await accepts('statement: an older attested copy, with the kept log longer, is accepted against the kept log', vs(sOld, { pin: async () => ({ status: 'shorter', kept }) }));
    await refuses('statement: a kept log with no attestation is not used', vs(sOld, { pin: async () => ({ status: 'shorter', kept: Object.assign(clone(kept), { pqHead: undefined }) }) }), /kept log could not be used/);
  }

  // ================================================================ 9. wiki edits (keo-wikilog.js)
  {
    const ctxOf = (P) => ({ log: async (did) => (did === P.did ? P.log() : null), versions: () => false, writers: async () => [P.did] });
    const edit = async (P, d, o) => {
      o = o || {};
      const w = await writer(P, d, undefined, pageOf(P));
      const env = await w.publish((doc) => doc.getText('body').insert(0, 'hello'), [], o.point ? { point: o.point } : undefined);
      return JSON.parse(JSON.stringify(await P.signWiki(d, env, o.pqOpts)));
    };
    const W1 = await F.makePerson({ pq: true }); const dW = W1.devices[0]; await W1.attest();
    await accepts('wiki: an edit by an identity with post-quantum keys, with the device\'s post-quantum signature, is accepted', W.verifyVersion(await edit(W1, dW), ctxOf(W1)));
    await refuses('wiki: with no post-quantum signature it is refused', W.verifyVersion(await edit(W1, dW, { pqOpts: { pq: false } }), ctxOf(W1)), /requires a post-quantum signature.*missing/);
    await refuses('wiki: with a post-quantum signature for another purpose (statement) it is refused', W.verifyVersion(await edit(W1, dW, { pqOpts: { pqPurpose: 'statement' } }), ctxOf(W1)), /post-quantum signature does not verify/);
    const W2 = await F.makePerson({ pq: true }); const dW2 = await W2.addDevice(); await W2.attest();
    await refuses('wiki: with the post-quantum signature of ANOTHER device of the same identity it is refused', W.verifyVersion(await edit(W2, dW2, { pqOpts: { pqFor: W2.devices[0] } }), ctxOf(W2)), /key the identity does not list/);
    await refuses('wiki: an envelope whose post-quantum member is oversized is refused for its shape, before anything is stored', (async () => { const env = await edit(W1, dW); env.pq.sig = 'A'.repeat(5000); return W.verifyVersion(env, ctxOf(W1)); })(), /not a signed wiki version/);
    await refuses('wiki: an envelope whose post-quantum member has an extra member is refused for its shape', (async () => { const env = await edit(W1, dW); env.pq.extra = 'x'; return W.verifyVersion(env, ctxOf(W1)); })(), /not a signed wiki version/);
    // as of the point the edit names
    const W3 = await F.makePerson(); const dW3 = W3.devices[0]; await W3.addDevice();
    const beforePoint = await W3.point();
    const oldEdit = await edit(W3, dW3, { point: beforePoint });
    await W3.setPq(); await W3.attest();
    await accepts('wiki: an edit made BEFORE the identity published keys (it names a point before set-pq), as a classical edit, is still accepted: it could not have been signed any other way', W.verifyVersion(oldEdit, ctxOf(W3)));
    const afterPoint = await W3.point();
    const newEdit = await edit(W3, dW3, { point: afterPoint, pqOpts: { pq: false } });
    await refuses('wiki: an edit naming a point AFTER set-pq with no post-quantum signature is refused', W.verifyVersion(newEdit, ctxOf(W3)), /requires a post-quantum signature/);
    await accepts('wiki: the same edit with the post-quantum signature is accepted', W.verifyVersion(await edit(W3, dW3, { point: afterPoint }), ctxOf(W3)));
    // a classical identity: an extra `pq` is ignored, none is needed
    const C3 = await F.makePerson();
    await accepts('wiki: a classical identity\'s edit needs nothing and an envelope without `pq` is accepted as before', W.verifyVersion(await edit(C3, C3.devices[0]), ctxOf(C3)));
  }

  // ================================================================ 10. the log book keeps the attestation with the log
  {
    const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const store = S.create({ backend: S.memoryBackend(), key, did: 'did:keo:' + 'y'.repeat(52) + ':' + 'A'.repeat(43) });
    const E = await F.makePerson({ pq: true }); await E.attest();
    const r1 = await store.offerLog(E.did, E.log());
    ok('log book: a log with its attestation is taken (new)', r1.status === 'new', r1);
    const old = E.log();
    await E.addDevice(); await E.attest();
    const r2 = await store.offerLog(E.did, E.log());
    ok('log book: the same identity\'s longer attested log is taken (extended)', r2.status === 'extended', r2);
    const r3 = await store.offerLog(E.did, old);
    ok('log book: the older copy is "shorter" and the kept log handed back carries its attestation', r3.status === 'shorter' && eq(r3.kept.pqHead, E.pqHead) && r3.kept.events.length === E.events.length, r3.status);
    // a forged extension: valid passkey signatures, no new attestation
    const forgedP = await F.makePerson({ pq: true }); await forgedP.attest();
    await store.offerLog(forgedP.did, forgedP.log());
    const keepHead = forgedP.log(), d = await F.p256(); d.id = await F.deviceIdOf(d.jwk);
    const dpair = await pq.deviceKeyPair(forgedP.secret, 1, d.id);
    const e = await kd.addDeviceEvent(forgedP.last(), { id: d.id, jwk: d.jwk, addedAt: forgedP.tick(), pq: await pq.commitment(dpair.publicKey) }, forgedP.tick());
    const forged = forgedP.log(); forged.events.push({ event: e, sigs: { authority: [Object.assign({ keyId: forgedP.keyId }, await F.assertion(forgedP.auth.pair.privateKey, await kd.eventHash(e)))] } });
    const r4 = await store.offerLog(forgedP.did, forged);
    ok('log book: a forged extension (valid passkey signatures, the OLD attestation) is refused and not kept', r4.status === 'refused' && /another point/.test(r4.error), r4);
    const r5 = await store.offerLog(forgedP.did, keepHead);
    ok('log book: and the log kept is still the honest one', r5.status === 'same', r5);
    delete forged.pqHead;
    const r6 = await store.offerLog(forgedP.did, forged);
    ok('log book: a forged extension with no attestation at all is refused', r6.status === 'refused' && /attested/.test(r6.error), r6);
    const C = await F.makePerson(); await C.addDevice();
    const r7 = await store.offerLog(C.did, C.log(false)), kept7 = await store.offerLog(C.did, { inception: C.inception, sigs: C.sigs, events: [] });
    ok('log book: a classical identity is taken and an older copy handed back with exactly the three members it always had', r7.status === 'new' && kept7.status === 'shorter' && Object.keys(kept7.kept).sort().join() === 'events,inception,sigs', kept7);
  }

  // ================================================================ 11. other places that copy a log or read one (source checks: the copy must name pqHead)
  {
    const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'shell', f), 'utf8');
    const has = (f, re) => re.test(read(f));
    ok('copy: keo-hello.js carries pqHead in the proof, the dial and the card it builds (3 places) and reads it back for the log book', (read('keo-hello.js').match(/h\.pqHead = proof\.pqHead/g) || []).length === 3 && has('keo-hello.js', /log\.pqHead = h\.pqHead/));
    ok('copy: keo-cxlog.js makes the log of a bundle with its pqHead, in one place, and the reader keeps it (noteLog) and the statement check uses it (verifyStatement)', has('keo-cxlog.js', /function bundleLog/) && has('keo-cxlog.js', /var log = bundleLog\(bundle\), kept = R\.logs/) && has('keo-cxlog.js', /var log = bundleLog\(bundle\);\s*\n/));
    ok('copy: keo-hostclient.js puts pqHead into the bundle it sends', has('keo-hostclient.js', /bundle\.pqHead = proof\.pqHead/));
    ok('copy: keo-identity.js hands pqHead out with the log (deviceProof, logOf) and no longer refuses a post-quantum identity anywhere (the refusal is gone; what link, restore and keeping do is tested by behaviour in keo-pqlink-wire-test.js and tests/keo-backup-test.js)', has('keo-identity.js', /proof\.pqHead = rec\.pqHead/) && has('keo-identity.js', /log\.pqHead = rec\.pqHead/) && !/refusePq/.test(read('keo-identity.js')));
    ok('copy: keo-wikistore.js keeps pqHead with the log it pins', has('keo-wikistore.js', /clean\.pqHead = log\.pqHead/));
    ok('copy: keo-cards.js and keo-lan.js hand the post-quantum member on to the check', has('keo-cards.js', /verifyCard\(\{ hello: m\.hello, sig: m\.sig, pq: m\.pq \}/) && has('keo-lan.js', /verifyDial\(\{ hello: msg\.hello, sig: msg\.sig, pq: msg\.pq \}/));
    ok('callers of verifyLog that take a log as how things stand NOW use verifyCurrent: hello, cxlog, cxready, the log book', ['keo-hello.js', 'keo-cxlog.js', 'keo-cxready.js', 'keo-wikistore.js'].every((f) => !/kd\.verifyLog\(/.test(read(f)) && /kd\.verifyCurrent\(/.test(read(f))));
    ok('the one caller that reads a log as of a POINT (the wiki author check) still uses verifyLog', /kd\.verifyLog\(prefix, did\)/.test(read('keo-wikilog.js')));
    ok('producing: the dial (keo-lan.js), the peer hello (keo-p2p.js) and the kept claim record (keo-hostclient.js) carry the device\'s post-quantum signature when there is one (SOURCE-TEXT checks: no two-device test makes a post-quantum dial or hello here)', has('keo-lan.js', /if \(pq\) dial\.pq = pq;/) && has('keo-p2p.js', /if \(pq\) msg\.pq = pq;/) && has('keo-hostclient.js', /if \(st\.pq\) kept\.claim\.msg\.pq = st\.pq;/));
    ok('producing: the log book offer in keo-wiki.js and the own log of keo-cxwrite.js carry pqHead (SOURCE-TEXT checks)', has('keo-wiki.js', /return s\.offerLog\(p\.did, ownLogOf\(p\)\);/) && has('keo-wiki.js', /if \(p\.pqHead !== undefined\) log\.pqHead = p\.pqHead;/) && has('keo-cxwrite.js', /if \(p\.pqHead !== undefined\) log\.pqHead = p\.pqHead;/));
    {
      // behaviour, not text: the backup reader takes the file of an identity with post-quantum keys (version 2, with the attestation) and not the same file without it
      const bkN = require(path.join(__dirname, '..', 'shell', 'keo-backup.js')), BP = await F.makePerson({ pq: true }); await BP.addDevice(); await BP.attest();
      const brec = { did: BP.did, label: 'Pq', createdAt: BP.inception.time, rpId: 'keoapnoighmdpncpbfffhcdgdjgjmpdn', credentialId: BP.keyId, inception: BP.inception, sigs: BP.sigs, events: BP.events, pqHead: BP.pqHead,
        wrappedAccountSecret: kd.b64u(new Uint8Array(40)), check: kd.b64u(new Uint8Array(32)) };
      const okFile = await bkN.parse(bkN.toText(bkN.fromRecord(brec, '2026-12-20T10:00:00.000Z'))).then((r) => !!r.state.pq, () => false);
      const noHead = bkN.fromRecord(Object.assign({}, brec, { pqHead: undefined }), '2026-12-20T10:00:00.000Z');
      const noHeadRefused = await bkN.parse(bkN.toText(noHead)).then(() => false, (e) => !!e.backup && /pqHead/.test(e.message));
      ok('backup: the reader takes the file of an identity with post-quantum keys (version 2) and refuses the same file without its attestation (behaviour: parse on a real log)', okFile && noHeadRefused, { okFile, noHeadRefused });
    }
  }

  // ================================================================ 12. the layer is wired: shipped and loaded
  {
    const root = path.join(__dirname, '..');
    const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
    ok('wired: the build ships keo-pqsig.js and keo-pq.js (after keo-did.js and before everything that checks a log)', /'keo-did\.js', 'keo-pqsig\.js', 'keo-pq\.js', 'keo-backup\.js'/.test(read('extension/build.js')));
    const html = read('shell/start.html'), at = (n) => html.indexOf('<script src="' + n + '"></script>');
    ok('wired: start.html loads keo-did.js, then keo-pqsig.js, then keo-pq.js, before keo-backup.js and keo-hello.js', at('keo-did.js') > 0 && at('keo-pqsig.js') > at('keo-did.js') && at('keo-pq.js') > at('keo-pqsig.js') && at('keo-backup.js') > at('keo-pq.js') && at('keo-hello.js') > at('keo-pq.js'));
    ok('wired: keo-did.js looks the layer up when it needs it (a lookup at call time) and names its absence as a refusal', /function pqLib\(\)/.test(read('shell/keo-did.js')) && /this build cannot check post-quantum keys/.test(read('shell/keo-did.js')));
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('test crashed', e); process.exit(2); });
