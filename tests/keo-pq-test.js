// Node test for the post-quantum signature layer: the vendored ML-DSA-44 library (shell/keo-pqsig.js) against NIST's published known answers,
// and the keo layer on top of it (shell/keo-pq.js): the key derivation, what is signed, the signature objects, state.pq, the `set-pq` event and
// the head attestation. No browser, no authenticator, no network. The hand-written second implementation of the written format is
// tests/pq-byhand.js; the known answers made by it are tests/vectors/pq.json; the subset of NIST's vectors is tests/vectors/mldsa44-acvp.json.
// Usage: node tests/keo-pq-test.js [--acvp <folder of the full ACVP files>]
//   --acvp runs every ML-DSA-44 test of the three full files (ML-DSA-keyGen-FIPS204, ML-DSA-sigGen-FIPS204, ML-DSA-sigVer-FIPS204, each with
//   internalProjection.json inside) instead of only the committed subset; get them from the usnistgov ACVP-Server repository (gen-val/json-files) into a NEW folder.
// NOT wired: nothing in the shell calls the library yet, and a check below says so, so that wiring it is a change of this test on purpose.
const path = require('path');
const fs = require('fs');
const crypto_ = require('crypto');
const kd = require(path.join(__dirname, '..', 'shell', 'keo-did.js'));
const lib = require(path.join(__dirname, '..', 'shell', 'keo-pqsig.js'));
const pq = require(path.join(__dirname, '..', 'shell', 'keo-pq.js'));
const by = require(path.join(__dirname, 'pq-byhand.js'));
const subtle = globalThis.crypto.subtle;
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra ? ' ' + extra : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const hex = (b) => Buffer.from(b).toString('hex'), unhex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
const eqb = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const throwsCode = async (f) => { try { await f(); return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };
const clone = (o) => JSON.parse(JSON.stringify(o));
// change one character in the middle of a base64url string (still canonical, still the same length)
const tweak = (s) => { const i = Math.floor(s.length / 2); return s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1); };
// A second spelling of the SAME bytes: the last base64url character carries padding bits when the length is not a multiple of 3, so flipping the lowest bit
// of that character changes the text and not the decoded bytes. Returns null when there are no padding bits (the test then fails on its own check).
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const respell = (s, nbytes) => { const pad = (nbytes % 3 === 0) ? 0 : (nbytes % 3 === 1 ? 4 : 2); if (!pad) return null; const v = B64.indexOf(s[s.length - 1]); return s.slice(0, -1) + B64[v ^ 1]; };
const argv = process.argv.slice(2), acvpDir = argv.indexOf('--acvp') >= 0 ? argv[argv.indexOf('--acvp') + 1] : null;

(async () => {
  const dsa = lib.mldsa44;
  const A = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'mldsa44-acvp.json'), 'utf8'));
  const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'pq.json'), 'utf8'));
  const secretBytes = unhex(V.secretHex);
  const secret = await subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const ALG = 'ml-dsa-44';

  // ================================================================ the library copy against NIST's known answers
  ok('the file exposes exactly one member, mldsa44', Object.keys(lib).join() === 'mldsa44');
  ok('the library reports the ML-DSA-44 sizes: seed 32, public key 1312, signature 2420', dsa.lengths.seed === 32 && dsa.lengths.publicKey === 1312 && dsa.lengths.signature === 2420, JSON.stringify(dsa.lengths));
  {
    const text = fs.readFileSync(path.join(__dirname, '..', 'shell', 'keo-pqsig.js'), 'utf8');
    const head = text.slice(0, text.indexOf('(()=>') > 0 ? text.indexOf('(()=>') : 6000);
    ok('the file names the three packages and versions it was built from', /@noble\/curves 2\.4\.0, @noble\/hashes 2\.4\.0, @noble\/post-quantum 0\.7\.1/.test(text.slice(0, 600)));
    ok('the file carries the licence text of each of the three packages', (text.match(/Permission is hereby granted, free of charge/g) || []).length >= 3 && /---- @noble\/curves ----/.test(head) && /---- @noble\/hashes ----/.test(head) && /---- @noble\/post-quantum ----/.test(head));
  }
  const runKeyGen = (list, full) => list.forEach((t) => {
    const k = dsa.keygen(unhex(t.seed));
    if (full) ok('ACVP keyGen ' + t.tcId + ': the public and the secret key are the known ones', eqb(k.publicKey, unhex(t.pk)) && eqb(k.secretKey, unhex(t.sk)));
    else ok('ACVP keyGen ' + t.tcId + ': the public and the secret key have the known digests', by.sha(k.publicKey).toString('hex') === t.pkSha256 && by.sha(k.secretKey).toString('hex') === t.skSha256);
  });
  const runSigGen = (list) => list.forEach((t) => {
    const ctx = unhex(t.context || ''), msg = unhex(t.message);
    const sig = dsa.sign(msg, unhex(t.sk), { context: ctx, extraEntropy: t.deterministic ? false : unhex(t.rnd) });
    ok('ACVP sigGen ' + t.tcId + (t.deterministic ? ' (deterministic)' : ' (with the test\'s randomness)') + ': the signature is the known one', eqb(sig, unhex(t.signature)));
    ok('ACVP sigGen ' + t.tcId + ': the known signature verifies', dsa.verify(unhex(t.signature), msg, unhex(t.pk), { context: ctx }) === true);
  });
  const runSigVer = (list) => list.forEach((t) => {
    let r; try { r = dsa.verify(unhex(t.signature), unhex(t.message), unhex(t.pk), { context: unhex(t.context || '') }); } catch (e) { r = 'threw'; }
    ok('ACVP sigVer ' + t.tcId + ': ' + (t.testPassed ? 'a valid signature verifies' : 'refused: ' + t.reason), r === t.testPassed, String(r));
  });
  if (!acvpDir) {
    runKeyGen(A.keyGen, false); runSigGen(A.sigGen); runSigVer(A.sigVer);
    ok('the committed subset holds a valid signature and every kind of bad one the file has (message, commitment, hint, z)', A.sigVer.some((t) => t.testPassed) && ['modified message', 'modified signature - commitment', 'modified signature - hint', 'modified signature - z'].every((r) => A.sigVer.some((t) => t.reason === r)));
  } else {
    const load = (name) => JSON.parse(fs.readFileSync(path.join(acvpDir, name, 'internalProjection.json'), 'utf8'));
    const g44 = (j) => j.testGroups.filter((g) => g.parameterSet === 'ML-DSA-44');
    const pure = (g) => g.signatureInterface === 'external' && g.preHash === 'pure';
    let n = 0;
    for (const g of g44(load('ML-DSA-keyGen-FIPS204'))) for (const t of g.tests) { const k = dsa.keygen(unhex(t.seed)); ok('full ACVP keyGen ' + t.tcId, eqb(k.publicKey, unhex(t.pk)) && eqb(k.secretKey, unhex(t.sk))); n++; }
    for (const g of g44(load('ML-DSA-sigGen-FIPS204')).filter(pure)) for (const t of g.tests) {
      const ctx = unhex(t.context || ''), sig = dsa.sign(unhex(t.message), unhex(t.sk), { context: ctx, extraEntropy: g.deterministic ? false : unhex(t.rnd) });
      ok('full ACVP sigGen group ' + g.tgId + ' test ' + t.tcId, eqb(sig, unhex(t.signature)) && dsa.verify(unhex(t.signature), unhex(t.message), unhex(t.pk), { context: ctx })); n++;
    }
    for (const g of g44(load('ML-DSA-sigVer-FIPS204')).filter(pure)) for (const t of g.tests) {
      let r; try { r = dsa.verify(unhex(t.signature), unhex(t.message), unhex(t.pk), { context: unhex(t.context || '') }); } catch (e) { r = 'threw'; }
      ok('full ACVP sigVer group ' + g.tgId + ' test ' + t.tcId + ' (' + (t.reason || 'valid') + ')', r === t.testPassed); n++;
    }
    ok('the full run covered keyGen 25, sigGen 60 (30 groups x 2 checks) and sigVer 15 (as the files were when this was written)', n === 25 + 30 + 15, 'tests run: ' + n);
  }
  {
    const seed = new Uint8Array(32).fill(7), k = dsa.keygen(seed), k2 = dsa.keygen(seed);
    ok('the same seed gives the same key pair, a different seed another', eqb(k.publicKey, k2.publicKey) && eqb(k.secretKey, k2.secretKey) && !eqb(k.publicKey, dsa.keygen(new Uint8Array(32).fill(8)).publicKey));
    const m = new Uint8Array([1, 2, 3]), s1 = dsa.sign(m, k.secretKey), s2 = dsa.sign(m, k.secretKey);
    ok('two signatures of one message differ (hedged) and both verify', !eqb(s1, s2) && dsa.verify(s1, m, k.publicKey) && dsa.verify(s2, m, k.publicKey));
    ok('a signature does not verify for another message or another key', !dsa.verify(s1, new Uint8Array([1, 2, 4]), k.publicKey) && !dsa.verify(s1, m, dsa.keygen(new Uint8Array(32).fill(8)).publicKey));
  }

  // ================================================================ the derivation of the keys from the account secret
  for (const a of V.authority) {
    const seed = await pq.authoritySeed(secret, a.version), kp = await pq.pairFromSeed(seed);
    ok('authority key version ' + a.version + ': the seed is the known HMAC output', hex(seed) === a.seedHex);
    ok('authority key version ' + a.version + ': the public key is the known one (digest and bytes)', hex(by.sha(kp.publicKey)) === a.pkSha256 && kd.b64u(kp.publicKey) === a.pk);
    ok('authority key version ' + a.version + ': what the second implementation derives is the same key pair', eqb(by.keypair(by.authoritySeed(Buffer.from(secretBytes), a.version)).pk, kp.publicKey));
  }
  ok('authority keys of two versions differ', V.authority[0].pk !== V.authority[1].pk && V.authority[0].seedHex !== V.authority[1].seedHex);
  for (const d of V.device) {
    const seed = await pq.deviceSeed(secret, d.version, d.id), kp = await pq.pairFromSeed(seed);
    ok('device ' + d.id.slice(0, 6) + ': the seed is the known HMAC output', hex(seed) === d.seedHex);
    ok('device ' + d.id.slice(0, 6) + ': the public key has the known digest and the commitment is the known one', hex(by.sha(kp.publicKey)) === d.pkSha256 && (await pq.commitment(kp.publicKey)) === d.commitment && by.commitment(kp.publicKey) === d.commitment);
  }
  ok('two devices of one identity get different keys', V.device[0].seedHex !== V.device[1].seedHex && V.device[0].commitment !== V.device[1].commitment);
  {
    const other = await subtle.importKey('raw', new Uint8Array(32).fill(9), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    ok('another account secret gives another authority key and another device key', hex(await pq.authoritySeed(other, 1)) !== V.authority[0].seedHex && hex(await pq.deviceSeed(other, 1, V.device[0].id)) !== V.device[0].seedHex);
    ok('the authority seed and a device seed are never the same, even for a device id that spells the label', hex(await pq.deviceSeed(secret, 1, 'x')) !== V.authority[0].seedHex && hex(await pq.deviceSeed(secret, 1, 'keo/pq-authority/v1')) !== V.authority[0].seedHex);
    ok('a device id that is a prefix of another gives a different key', hex(await pq.deviceSeed(secret, 1, 'ab')) !== hex(await pq.deviceSeed(secret, 1, 'abc')));
    ok('version 1 and version 11 of a label cannot be confused (versions 5 and up are refused anyway)', pq.VERSIONS_MAX === 4);
    for (const v of [0, 5, -1, 1.5, '1', null, undefined, NaN]) ok('authority seed refuses version ' + String(v), (await throwsCode(() => pq.authoritySeed(secret, v))) === 'version');
    for (const v of [0, 5, 2.5]) ok('device seed refuses version ' + String(v), (await throwsCode(() => pq.deviceSeed(secret, v, 'abc'))) === 'version');
    for (const id of ['', 'a b', 'a\u0001b', 'a\u0000b', 'é', 'x'.repeat(129), 5, null, undefined]) ok('device seed refuses the id ' + JSON.stringify(id), (await throwsCode(() => pq.deviceSeed(secret, 1, id))) === 'device');
    ok('device seed takes an id of 128 characters', (await throwsCode(() => pq.deviceSeed(secret, 1, 'x'.repeat(128)))) === null);
  }

  // ================================================================ what is signed
  for (const m of V.messages) {
    ok('the message for purpose ' + m.purpose + ' is the known bytes (the module and the second implementation agree)', hex(pq.message(m.purpose, unhex(m.bodyHex))) === m.messageHex && hex(by.msg(m.purpose, unhex(m.bodyHex))) === m.messageHex);
    if (m.signature) {
      const a1 = await pq.authorityKeyPair(secret, 1);
      ok('the known ' + m.purpose + ' signature verifies in the module', pq.verifyBytes(m.purpose, unhex(m.bodyHex), kd.unb64u(m.signature), a1.publicKey));
      ok('the known ' + m.purpose + ' signature is refused for any other purpose', pq.PURPOSES.filter((p) => p !== m.purpose).every((p) => !pq.verifyBytes(p, unhex(m.bodyHex), kd.unb64u(m.signature), a1.publicKey)));
      pq.wipe(a1.seed, a1.secretKey);
    }
  }
  ok('the purposes are exactly the seven the note names', pq.PURPOSES.join() === 'inception,set-pq,log-head,session,statement,wiki,release');
  ok('an unknown purpose cannot be signed for', (await throwsCode(() => pq.message('anything', new Uint8Array(1)))) === 'purpose');
  ok('a body that is not bytes cannot be signed', (await throwsCode(() => pq.message('statement', 'text'))) === 'body' && (await throwsCode(() => pq.message('statement', [1, 2]))) === 'body');
  {
    const a1 = await pq.authorityKeyPair(secret, 1), body = new Uint8Array([5, 6, 7, 8]);
    const sig = pq.signBytes('statement', body, a1.secretKey);
    ok('a signature made by the module is 2420 bytes and verifies in the module', sig.length === 2420 && pq.verifyBytes('statement', body, sig, a1.publicKey));
    ok('a signature made by the module verifies in the second implementation', by.verify('statement', Buffer.from(body), Buffer.from(sig), Buffer.from(a1.publicKey)));
    const theirs = by.sign('statement', Buffer.from(body), Buffer.from(a1.secretKey), false);
    ok('a signature made by the second implementation verifies in the module', pq.verifyBytes('statement', body, new Uint8Array(theirs), a1.publicKey));
    ok('the empty body is signed and verified like any other', pq.verifyBytes('wiki', new Uint8Array(0), pq.signBytes('wiki', new Uint8Array(0), a1.secretKey), a1.publicKey));
    const bad = Uint8Array.from(sig); bad[1000] ^= 1;
    ok('a signature with one bit flipped is refused', !pq.verifyBytes('statement', body, bad, a1.publicKey));
    ok('a signature of another body, another purpose or another key is refused', !pq.verifyBytes('statement', new Uint8Array([5, 6, 7, 9]), sig, a1.publicKey) && !pq.verifyBytes('wiki', body, sig, a1.publicKey) && !pq.verifyBytes('statement', body, sig, (await pq.authorityKeyPair(secret, 2)).publicKey));
    ok('a wrong-sized signature or key is a plain false, not a throw', pq.verifyBytes('statement', body, sig.slice(1), a1.publicKey) === false && pq.verifyBytes('statement', body, sig, a1.publicKey.slice(1)) === false && pq.verifyBytes('statement', body, 'x', a1.publicKey) === false && pq.verifyBytes('nope', body, sig, a1.publicKey) === false && pq.verifyBytes('statement', 'x', sig, a1.publicKey) === false);
    pq.wipe(a1.seed, a1.secretKey);
    ok('wipe overwrites what it is given and tolerates what is not a buffer', hex(a1.seed) === '00'.repeat(32) && hex(a1.secretKey.slice(0, 8)) === '00'.repeat(8) && (() => { try { pq.wipe(null, undefined, 5, 'x'); return true; } catch (e) { return false; } })());
  }

  // ================================================================ the signature objects
  const a1 = await pq.authorityKeyPair(secret, 1), a2 = await pq.authorityKeyPair(secret, 2);
  const idA = V.device[0].id, idB = V.device[1].id;
  const dA = await pq.deviceKeyPair(secret, 1, idA), dB = await pq.deviceKeyPair(secret, 1, idB);
  const E1 = { alg: ALG, version: 1 };
  {
    const body = by.sha('object body');
    const o = pq.authoritySig('session', body, a1, 1);
    ok('an authority signature has exactly alg, version and sig, and checks', Object.keys(o).sort().join() === 'alg,sig,version' && o.alg === ALG && o.version === 1 && pq.authoritySigError(o, 'session', body, E1, a1.publicKey) === null);
    ok('the second implementation\'s authority signature object checks in the module', pq.authoritySigError(by.sigObj('session', body, { sk: a1.secretKey }, 1, false), 'session', body, E1, a1.publicKey) === null);
    ok('the module\'s authority signature object checks in the second implementation', by.verify('session', body, kd.unb64u(o.sig), Buffer.from(a1.publicKey)));
    const refuse = (label, obj, purpose, expect, key) => ok('authority signature: ' + label + ' is refused', typeof pq.authoritySigError(obj, purpose || 'session', body, expect || E1, key || a1.publicKey) === 'string');
    refuse('another algorithm', Object.assign(clone(o), { alg: 'ml-dsa-65' }));
    refuse('an algorithm that is not named', (() => { const c = clone(o); delete c.alg; return c; })());
    refuse('a version the state does not name', Object.assign(clone(o), { version: 2 }));
    refuse('a version the state does name but the message bumps', o, 'session', { alg: ALG, version: 2 });
    refuse('a state that names another algorithm', o, 'session', { alg: 'falcon-512', version: 1 });
    ok('authority signature: no state to compare with is refused', typeof pq.authoritySigError(o, 'session', body, null, a1.publicKey) === 'string');
    refuse('an extra member', Object.assign(clone(o), { key: 'x' }));
    refuse('a missing signature', (() => { const c = clone(o); delete c.sig; return c; })());
    refuse('a signature of the wrong length', Object.assign(clone(o), { sig: o.sig.slice(4) }));
    refuse('a signature that is not base64url', Object.assign(clone(o), { sig: o.sig.slice(0, -4) + '+/==' }));
    refuse('a signature with padding', Object.assign(clone(o), { sig: o.sig + '=' }));
    { const alt = respell(o.sig, 2420); ok('authority signature: the respelled signature decodes to the same bytes (the check below is about the spelling only)', alt !== o.sig && eqb(kd.unb64u(alt), kd.unb64u(o.sig)));
      refuse('a second spelling of the same signature bytes (not canonical)', Object.assign(clone(o), { sig: alt })); }
    refuse('a signature that is a list', [o.alg, o.version, o.sig]);
    refuse('null', null);
    refuse('a bad signature', Object.assign(clone(o), { sig: tweak(o.sig) }));
    refuse('another purpose', o, 'statement');
    refuse('another key', o, 'session', E1, a2.publicKey);
    ok('the wrong-signature sentence says "does not verify" and the wrong-version one says what is wrong', pq.authoritySigError(Object.assign(clone(o), { sig: tweak(o.sig) }), 'session', body, E1, a1.publicKey) === 'does not verify' && /key version/.test(pq.authoritySigError(Object.assign(clone(o), { version: 2 }), 'session', body, E1, a1.publicKey)));
    ok('a version above the cap is refused as a version', typeof pq.authoritySigError(Object.assign(clone(o), { version: 5 }), 'session', body, { alg: ALG, version: 5 }, a1.publicKey) === 'string');
    ok('a signature object cannot be made for a version that does not exist', (await throwsCode(() => pq.authoritySig('session', body, a1, 9))) === 'version');
  }
  {
    const body = unhex(V.deviceStatement.bodyHex), c = V.device[0].commitment, o = V.deviceStatement.sig;
    ok('the known device signature (made by the second implementation) checks in the module', (await pq.deviceSigError(o, 'statement', body, E1, c)) === null);
    const mine = pq.deviceSig('statement', body, dA, 1);
    ok('a device signature has exactly alg, version, sig and key, and checks against the log\'s commitment', Object.keys(mine).sort().join() === 'alg,key,sig,version' && (await pq.deviceSigError(mine, 'statement', body, E1, c)) === null);
    const refuse = async (label, obj, commit, purpose, expect) => ok('device signature: ' + label + ' is refused', typeof (await pq.deviceSigError(obj, purpose || 'statement', body, expect || E1, commit === undefined ? c : commit)) === 'string');
    await refuse('another device\'s commitment', mine, V.device[1].commitment);
    await refuse('no commitment', mine, undefined === 1 ? 0 : null);
    await refuse('a commitment that is not one', mine, 'AAAA');
    await refuse('a key that is another device\'s (its own signature)', pq.deviceSig('statement', body, dB, 1));
    await refuse('a key swapped in for a signature made by another', Object.assign(clone(mine), { key: kd.b64u(dB.publicKey) }));
    await refuse('a key of the wrong size', Object.assign(clone(mine), { key: mine.key.slice(8) }));
    await refuse('no key', (() => { const x = clone(mine); delete x.key; return x; })());
    await refuse('an extra member', Object.assign(clone(mine), { extra: 1 }));
    await refuse('another algorithm', Object.assign(clone(mine), { alg: 'ml-dsa-87' }));
    await refuse('another version', Object.assign(clone(mine), { version: 2 }));
    await refuse('a bad signature', Object.assign(clone(mine), { sig: tweak(mine.sig) }));
    await refuse('another purpose', mine, c, 'wiki');
    ok('device signature: a missing commitment is named as the fault', /no commitment/.test(await pq.deviceSigError(mine, 'statement', body, E1, null)) && /no commitment/.test(await pq.deviceSigError(mine, 'statement', body, E1, 'AAAA')));
    ok('a device signature of another body is refused', typeof (await pq.deviceSigError(mine, 'statement', new Uint8Array([1]), E1, c)) === 'string');
  }

  // ================================================================ state.pq and the devices' commitments
  const st1 = { v: 1, alg: ALG, version: 1, key: kd.b64u(a1.publicKey) };
  ok('a state.pq of the right shape is accepted', pq.stateError(st1) === null);
  for (const [label, s] of [['another algorithm', { ...st1, alg: 'ml-dsa-65' }], ['an unknown version of the format', { ...st1, v: 2 }], ['a bad key version', { ...st1, version: 0 }], ['a key version above the cap', { ...st1, version: 5 }],
    ['a key of the wrong size', { ...st1, key: st1.key.slice(10) }], ['an extra member', { ...st1, x: 1 }], ['a missing member', { v: 1, alg: ALG, version: 1 }], ['a key that is not base64url', { ...st1, key: '!' + st1.key.slice(1) }], ['null', null], ['a list', []]])
    ok('state.pq with ' + label + ' is refused', typeof pq.stateError(s) === 'string');
  { const alt = respell(V.device[0].commitment, 32); ok('a second spelling of the same commitment bytes is refused as not canonical', alt !== V.device[0].commitment && eqb(kd.unb64u(alt), kd.unb64u(V.device[0].commitment)) && typeof pq.commitmentError(alt) === 'string');
    const k = respell(st1.key, 1312); ok('a second spelling of the same state key bytes is refused as not canonical', k !== st1.key && eqb(kd.unb64u(k), kd.unb64u(st1.key)) && typeof pq.stateError({ ...st1, key: k }) === 'string'); }
  ok('a commitment of the right form is accepted, others are refused', pq.commitmentError(V.device[0].commitment) === null && ['', 'A', V.device[0].commitment + 'A', V.device[0].commitment.slice(1), 5, null, V.device[0].commitment.slice(0, 42) + '+'].every((c) => typeof pq.commitmentError(c) === 'string'));
  ok('with no state.pq a device entry needs nothing (an identity that never published keys reads as before)', pq.deviceEntryError({ id: 'x' }, null) === null && pq.deviceEntryError({ id: 'x', pq: 'whatever' }, null) === null);
  ok('with a state.pq a device entry needs a valid commitment', pq.deviceEntryError({ id: 'x', pq: V.device[0].commitment }, st1) === null && typeof pq.deviceEntryError({ id: 'x' }, st1) === 'string' && typeof pq.deviceEntryError({ id: 'x', pq: 'AA' }, st1) === 'string' && typeof pq.deviceEntryError(null, st1) === 'string');

  // ================================================================ the set-pq event
  const S = V.scenario, devs = [{ id: idB, publicKey: dB.publicKey }, { id: idA, publicKey: dA.publicKey }];     // given out of order on purpose
  const entry1 = await pq.setPqEntry(a1.publicKey, 1, devs);
  ok('the entry the module makes is the one the second implementation made (devices sorted by id, commitments of their keys)', kd.canonicalJson(entry1) === by.canon(S.setPq1.event.set));
  const ev1 = await pq.setPqEvent(S.inception, entry1, S.setPq1.event.time);
  ok('the event the module makes is the same as the second implementation\'s, byte for byte in canonical form, and H(e) agrees with keo-did.js', kd.canonicalJson(ev1) === by.canon(S.setPq1.event) && hex(await kd.eventHash(ev1)) === S.setPq1.hashHex && hex(await kd.eventHash(S.setPq2.event)) === S.setPq2.hashHex);
  ok('keo-did.js and the second implementation hash a nested event with non-ASCII text and an undefined member the same way', (() => { const e = { z: 1, a: { y: [3, { q: 'é€', w: undefined }], b: null }, sigs: 'left out' }; return kd.canonicalJson({ z: e.z, a: e.a }) === by.canon({ z: e.z, a: e.a }); })() && hex(await kd.eventHash({ z: 1, a: { y: [3, { q: 'é€', w: undefined }], b: null }, sigs: 'x' })) === hex(by.eventHash({ z: 1, a: { y: [3, { q: 'é€', w: undefined }], b: null }, sigs: 'x' })));
  const ctx0 = { pq: null, deviceIds: [idA, idB] };
  ok('the known version 1 set is accepted', pq.setPqError(S.setPq1.event.set, ctx0) === null);
  const set = (f, c) => { const s = clone(S.setPq1.event.set); f(s); return pq.setPqError(s, c || ctx0); };
  const refuseSet = (label, f, c) => ok('set-pq: ' + label + ' is refused', typeof set(f, c) === 'string');
  refuseSet('another algorithm', (s) => { s.alg = 'ml-dsa-65'; });
  refuseSet('an unknown version of the format', (s) => { s.v = 2; });
  refuseSet('a first key at version 2', (s) => { s.version = 2; });
  refuseSet('version 0', (s) => { s.version = 0; });
  refuseSet('a key of the wrong size', (s) => { s.key = s.key.slice(5); });
  refuseSet('an extra member', (s) => { s.extra = 1; });
  refuseSet('no devices list', (s) => { delete s.devices; });
  refuseSet('devices that is not a list', (s) => { s.devices = {}; });
  refuseSet('a device missing from the list', (s) => { s.devices = s.devices.slice(0, 1); });
  refuseSet('a device the identity does not have', (s) => { s.devices.push({ id: 'zzz', pq: s.devices[0].pq }); });
  refuseSet('the same device twice', (s) => { s.devices = [s.devices[0], s.devices[0]]; });
  refuseSet('devices out of order', (s) => { s.devices.reverse(); });
  ok('set-pq: the sentence for devices out of order says so (and not only that the list differs)', /order/.test(set((s) => { s.devices.reverse(); })));
  refuseSet('a device with an extra member', (s) => { s.devices[0].extra = 1; });
  refuseSet('a device with no commitment', (s) => { delete s.devices[0].pq; });
  refuseSet('a device with a commitment that is not one', (s) => { s.devices[0].pq = 'AAAA'; });
  refuseSet('a device whose id is not text', (s) => { s.devices[0].id = 7; });
  ok('set-pq: a null or a list is refused', typeof pq.setPqError(null, ctx0) === 'string' && typeof pq.setPqError([], ctx0) === 'string');
  ok('set-pq: no context means "no devices and no earlier key", so a set with devices is refused', typeof pq.setPqError(S.setPq1.event.set, null) === 'string');
  ok('set-pq: a set with no devices is accepted for an identity with none', pq.setPqError({ ...S.setPq1.event.set, devices: [] }, { pq: null, deviceIds: [] }) === null);
  ok('the known version 2 set is accepted after version 1, refused as a first key, and refused for a version that does not follow', pq.setPqError(S.setPq2.event.set, { pq: st1, deviceIds: [idA, idB] }) === null && typeof pq.setPqError(S.setPq2.event.set, ctx0) === 'string' && typeof pq.setPqError(S.setPq2.event.set, { pq: { ...st1, version: 2 }, deviceIds: [idA, idB] }) === 'string');
  ok('a version above the cap is refused even when it follows', typeof pq.setPqError({ ...S.setPq1.event.set, version: 5 }, { pq: { ...st1, version: 4 }, deviceIds: [idA, idB] }) === 'string');
  {
    const applied = pq.applySetPq(S.setPq1.event.set);
    ok('applying a set gives the new state.pq and the commitment of each device', kd.canonicalJson(applied.pq) === kd.canonicalJson(st1) && applied.commitments[idA] === V.device[0].commitment && applied.commitments[idB] === V.device[1].commitment && pq.stateError(applied.pq) === null);
  }
  // the proofs
  const h1 = await kd.eventHash(S.setPq1.event), h2 = await kd.eventHash(S.setPq2.event);
  ok('the known version 1 proof (second implementation) is accepted by the module', pq.setPqSigsError(S.setPq1.event, h1, S.setPq1.sigs, null) === null);
  ok('the known version 2 proofs (new key and the key it replaces) are accepted', pq.setPqSigsError(S.setPq2.event, h2, S.setPq2.sigs, st1) === null);
  {
    const mine1 = pq.setPqSigs(h1, a1, 1), mine2 = pq.setPqSigs(h2, a2, 2, a1, 1);
    ok('the module\'s own proofs are accepted, version 1 with one signature and version 2 with two', Object.keys(mine1).join() === 'pq' && Object.keys(mine2).sort().join() === 'pq,prevPq' && pq.setPqSigsError(S.setPq1.event, h1, mine1, null) === null && pq.setPqSigsError(S.setPq2.event, h2, mine2, st1) === null);
    ok('a version 2 proof needs the previous key to be handed over', (await throwsCode(() => pq.setPqSigs(h2, a2, 2))) === 'prev');
    const withAuth = { ...clone(S.setPq1.sigs), authority: [{ keyId: 'k' }] };
    ok('the passkey signatures beside the proofs are not this file\'s concern and are left alone', pq.setPqSigsError(S.setPq1.event, h1, withAuth, null) === null);
    const refuse = (label, ev, h, sigs, prev) => { let r; try { r = pq.setPqSigsError(ev, h, sigs, prev); } catch (e) { r = 'THREW ' + e.message; } ok('set-pq proofs: ' + label + ' is refused with a sentence and no throw', typeof r === 'string' && !/^THREW/.test(r), r); };
    refuse('no proofs', S.setPq1.event, h1, undefined, null);
    refuse('a proof list that is a list', S.setPq1.event, h1, [], null);
    refuse('no possession proof', S.setPq1.event, h1, {}, null);
    refuse('a proof by another key (the previous key signing its own successor)', S.setPq2.event, h2, { pq: pq.authoritySig('set-pq', h2, a1, 2), prevPq: pq.authoritySig('set-pq', h2, a1, 1) }, st1);
    refuse('a proof over another event', S.setPq1.event, h2, S.setPq1.sigs, null);
    refuse('a proof for another purpose', S.setPq1.event, h1, { pq: pq.authoritySig('statement', h1, a1, 1) }, null);
    refuse('a version 1 event carrying a previous-key proof', S.setPq1.event, h1, { pq: S.setPq1.sigs.pq, prevPq: S.setPq1.sigs.pq }, null);
    refuse('a version 2 event with no previous-key proof', S.setPq2.event, h2, { pq: S.setPq2.sigs.pq }, st1);
    refuse('a version 2 event whose previous-key proof is by the new key', S.setPq2.event, h2, { pq: S.setPq2.sigs.pq, prevPq: pq.authoritySig('set-pq', h2, a2, 1) }, st1);
    refuse('a version 2 event replacing a key the identity does not have', S.setPq2.event, h2, S.setPq2.sigs, null);
    refuse('a version 2 event whose previous proof names another version', S.setPq2.event, h2, { pq: S.setPq2.sigs.pq, prevPq: { ...S.setPq2.sigs.prevPq, version: 2 } }, st1);
    refuse('a proof that names another algorithm', S.setPq1.event, h1, { pq: { ...S.setPq1.sigs.pq, alg: 'ml-dsa-65' } }, null);
    refuse('a proof with a bit changed', S.setPq1.event, h1, { pq: { ...S.setPq1.sigs.pq, sig: tweak(S.setPq1.sigs.pq.sig) } }, null);
    refuse('an event with no set', { ...S.setPq1.event, set: undefined }, h1, S.setPq1.sigs, null);
    refuse('an unknown member among the proofs', S.setPq1.event, h1, { pq: S.setPq1.sigs.pq, zzz: 1 }, null);
    ok('the module\'s proof for an event does not stand for the same event with another key in it', typeof pq.setPqSigsError({ ...S.setPq1.event, set: { ...S.setPq1.event.set, key: kd.b64u(a2.publicKey) } }, h1, S.setPq1.sigs, null) === 'string');
  }

  // ================================================================ the head attestation
  const logAt = (n, head) => { const events = []; if (n >= 1) events.push({ event: S.setPq1.event, sigs: S.setPq1.sigs }); if (n >= 2) events.push({ event: S.setPq2.event, sigs: S.setPq2.sigs }); const l = { inception: S.inception, sigs: {}, events }; if (head !== undefined) l.pqHead = head; return l; };
  const st2 = { v: 1, alg: ALG, version: 2, key: kd.b64u(a2.publicKey) };
  ok('a log with no post-quantum state asks for nothing, with or without an attestation', (await pq.verifyHead(logAt(0), S.did, null)) === null && (await pq.verifyHead(logAt(1, S.head1), S.did, null)) === null);
  ok('the known attestations (second implementation) are accepted at the inception, after version 1 and after version 2', (await pq.verifyHead(logAt(0, S.head0), S.did, st1)) === null && (await pq.verifyHead(logAt(1, S.head1), S.did, st1)) === null && (await pq.verifyHead(logAt(2, S.head2), S.did, st2)) === null);
  {
    const mine = pq.makeHead(S.did, 1, await kd.eventHash(S.setPq1.event), a1, 1);
    ok('an attestation the module makes has exactly the six members and is accepted', Object.keys(mine).sort().join() === 'alg,head,seq,sig,v,version' && (await pq.verifyHead(logAt(1, mine), S.did, st1)) === null);
    ok('the module\'s attestation verifies over the bytes the second implementation builds', by.verify('log-head', by.headBody(S.did, 1, await kd.eventHash(S.setPq1.event)), kd.unb64u(mine.sig), Buffer.from(a1.publicKey)));
    ok('the body of an attestation is the DID, a zero byte, the sequence number in decimal, a zero byte and the head hash', hex(pq.headBody(S.did, 12, new Uint8Array(32).fill(1))) === hex(Buffer.concat([Buffer.from(S.did), Buffer.from([0]), Buffer.from('12'), Buffer.from([0]), Buffer.alloc(32, 1)])));
  }
  const refuseHead = async (label, log, st) => { const r = await pq.verifyHead(log, S.did, st || st1); ok('head attestation: ' + label + ' is refused', typeof r === 'string', String(r)); return r; };
  await refuseHead('no attestation on a log that needs one', logAt(1));
  await refuseHead('an attestation that is not an object', logAt(1, 'x'));
  await refuseHead('a list in its place', logAt(1, []));
  await refuseHead('an attestation of the inception on a log with an event (a forged extension: valid passkey signatures, no new attestation)', logAt(1, S.head0));
  await refuseHead('an attestation of an earlier head on a longer log', logAt(2, S.head1), st2);
  await refuseHead('an attestation of a later head on a shorter log', logAt(0, S.head1));
  ok('head attestation: the same attestation under another DID (another identity\'s log) is refused', typeof (await pq.verifyHead(logAt(1, S.head1), 'did:keo:' + 'z'.repeat(52) + ':' + S.did.slice(-43), st1)) === 'string');
  await refuseHead('the right seq with the wrong head hash', logAt(1, { ...S.head1, head: S.head0.head }));
  await refuseHead('the right head with the wrong seq', logAt(1, { ...S.head1, seq: 2 }));
  await refuseHead('a seq that is text', logAt(1, { ...S.head1, seq: '1' }));
  await refuseHead('another algorithm', logAt(1, { ...S.head1, alg: 'ml-dsa-65' }));
  await refuseHead('another version than the state names', logAt(1, { ...S.head1, version: 2 }));
  await refuseHead('an attestation of version 1 against a state at version 2', logAt(2, S.head2), st1);
  await refuseHead('a state that names another algorithm', logAt(1, S.head1), { ...st1, alg: 'falcon-512' });
  await refuseHead('a state that is malformed', logAt(1, S.head1), { ...st1, key: 'AAAA' });
  ok('head attestation: a malformed state is named as the fault, not reported as a bad signature', /post-quantum state/.test(await pq.verifyHead(logAt(1, S.head1), S.did, { ...st1, key: 'AAAA' })));
  ok('head attestation: a signature of the wrong size is named as the fault, not reported as a bad signature', /size/.test(await pq.verifyHead(logAt(1, { ...S.head1, sig: S.head1.sig.slice(8) }), S.did, st1)));
  await refuseHead('an unknown format version', logAt(1, { ...S.head1, v: 2 }));
  await refuseHead('an extra member', logAt(1, { ...S.head1, extra: 1 }));
  await refuseHead('a missing member', logAt(1, (() => { const c = clone(S.head1); delete c.sig; return c; })()));
  await refuseHead('a signature with a bit changed', logAt(1, { ...S.head1, sig: tweak(S.head1.sig) }));
  await refuseHead('a signature of the wrong size', logAt(1, { ...S.head1, sig: S.head1.sig.slice(8) }));
  await refuseHead('a signature made by another key (the attestation of a forger with a different account secret)', logAt(1, pq.makeHead(S.did, 1, await kd.eventHash(S.setPq1.event), await pq.authorityKeyPair(await subtle.importKey('raw', new Uint8Array(32).fill(3), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), 1), 1)));
  await refuseHead('a log that is not an object', null);
  await refuseHead('a log whose last event is not an object', { inception: S.inception, events: [null], pqHead: S.head1 });
  await refuseHead('a log with no inception and no events', { events: [], pqHead: S.head0 });
  ok('an attestation does not carry over to a log with one more event whose passkey signatures a forger could supply', typeof (await pq.verifyHead({ ...logAt(1, S.head1), events: [...logAt(1).events, { event: { v: 1, type: 'add-device', seq: 2, prev: kd.b64u(await kd.eventHash(S.setPq1.event)), time: '2026-12-20T11:00:00.000Z', add: { device: { id: 'evil' } } }, sigs: { authority: [] } }] }, S.did, st1)) === 'string');
  ok('the sentence says what is missing, in words, with no internal names', /attested/.test(await pq.verifyHead(logAt(1), S.did, st1)) && !/undefined|\[object/.test(await pq.verifyHead(logAt(1), S.did, st1)));

  // ================================================================ what is wired: only the VERIFYING half (tests/keo-pqverify-test.js covers it); nothing in the shell PRODUCES post-quantum material
  {
    const root = path.join(__dirname, '..');
    const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
    ok('WIRED (verifying only): keo-did.js knows the `set-pq` event and finds the layer through its lazy lookup', /EVENT_TYPES = \['add-authority', 'add-device', 'remove-authority', 'remove-device', 'set-encryption-key', 'set-pq'\]/.test(read('shell/keo-did.js')) && /function pqLib\(\)/.test(read('shell/keo-did.js')));
    ok('WIRED: the build ships keo-pqsig.js and keo-pq.js and the start page loads them after keo-did.js', /'keo-did\.js', 'keo-pqsig\.js', 'keo-pq\.js'/.test(read('extension/build.js')) && read('shell/start.html').indexOf('keo-pq.js') > read('shell/start.html').indexOf('keo-pqsig.js') && read('shell/start.html').indexOf('keo-pqsig.js') > read('shell/start.html').indexOf('keo-did.js'));
    // the producing functions are the library's own; since the producing slice (2026-12-20) ONE file of the shell calls them, keo-identity.js, and what makes NEW material
    // there (a new identity's keys, `set-pq`) sits behind a constant that ships off. The places that send a signed message call keo-identity.js devicePq, never the library.
    const producers = ['authorityKeyPair', 'deviceKeyPair', 'authoritySig', 'deviceSig', 'setPqEntry', 'setPqEvent', 'setPqSigs', 'makeHead', 'makeCertPq', 'commitment'];
    const callers = fs.readdirSync(path.join(root, 'shell')).filter((f) => f.endsWith('.js') && f !== 'keo-pq.js' && f !== 'keo-pqsig.js').filter((f) => producers.some((n) => new RegExp('\\b(?:keoPq|pq|P|PL|lib)\\.' + n + '\\b').test(read('shell/' + f))));
    ok('PRODUCING: exactly one file of the shell calls a producing function of the layer, keo-identity.js (' + (callers.join(', ') || 'none found') + ')', callers.length === 1 && callers[0] === 'keo-identity.js');
    const idjs = read('shell/keo-identity.js');
    ok('PRODUCING IS ON (owner\'s say, 2026-12-22): the switch is true in the shipped file, once, and no other line assigns it', (idjs.match(/var PQ_PRODUCE_ENABLED = true;/g) || []).length === 1 && (idjs.match(/PQ_PRODUCE_ENABLED = /g) || []).length === 1);
    ok('PRODUCING IS GUARDED BY THE SWITCH: a new identity gets keys only under the switch, and publishing and rotating `set-pq` are refused first thing without it (both go through changePq)', /if \(PQ_PRODUCE_ENABLED\) \{ pqAuth = await window\.keoPq\.authorityKeyPair/.test(idjs) && /async function changePq\(args, rotating, shared\) \{\s*if \(!PQ_PRODUCE_ENABLED\) throw/.test(idjs) && /async function publishPq\(args\) \{ return changePq\(args, false, null\); \}/.test(idjs) && /async function rotatePq\(args\) \{ return changePq\(args, true, null\); \}/.test(idjs));
  }

  pq.wipe(a1.seed, a1.secretKey, a2.seed, a2.secretKey, dA.seed, dA.secretKey, dB.seed, dB.secretKey);
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (acvpDir ? ' (full ACVP files)' : ' (committed vector subset)'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('test crashed', e); process.exit(2); });
