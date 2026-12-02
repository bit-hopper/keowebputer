// Node test for the group key library (shell/keo-epoch.js): the epoch scheme that seals a private space's key to its members and a body under it.
// No browser, no authenticator, no server. Known answers come from tests/vectors/epoch.json, which tests/make-epoch-vectors.js made with the
// hand-written implementation of the written format (tests/epoch-byhand.js); that implementation is also run both ways against the library.
// The log a member's published key comes from is imitated by a `state` holding the key entries (what keo-did.js verifyLog returns), as
// tests/keo-mailkey-test.js shows a real log does; the mail key's own rules are tested there, not here.
// Usage: node keo-epoch-test.js
const path = require('path');
const fs = require('fs');
const crypto_ = require('crypto');
const kd = require(path.join(__dirname, '..', 'shell', 'keo-did.js'));
const mk = require(path.join(__dirname, '..', 'shell', 'keo-mailkey.js'));
const pq = require(path.join(__dirname, '..', 'shell', 'keo-mlkem.js'));
const ep = require(path.join(__dirname, '..', 'shell', 'keo-epoch.js'));
const hand = require('./epoch-byhand.js');
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra ? ' ' + extra : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const hex = (b) => Buffer.from(b).toString('hex'), unhex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
// A part of the file that stops on an error it did not expect is reported as a failure that names the part, and the rest still runs.
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.message)); process.exitCode = 1; } };
// the value of f, or false when it throws: for a check whose wrong answer may be an error rather than a different value
const safe = async (f) => { try { return await f(); } catch (e) { return false; } };
const throwsCode = async (f) => { try { await f(); return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
const eq = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const secretFrom = (raw) => subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const newRawSecret = () => crypto.getRandomValues(new Uint8Array(32));
const Z = 'ybndrfg8ejkmcpqxot1uwisza345h769';
const fakeDid = (i) => 'did:keo:' + Array.from({ length: 52 }, (_, k) => Z[(i * 7 + k * 3) % 32]).join('') + ':' + String(i).padStart(43, 'A');
const evId = (n) => hand.b64u(crypto_.createHash('sha256').update('event ' + n).digest());
const flipb = (s, i) => hand.b64u(((u) => { u[i] ^= 1; return u; })(Uint8Array.from(hand.unb64u(s))));

(async () => {
  const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'epoch.json'), 'utf8'));
  const space = V.space;

  // a member as the library sees one: its account secret, its identity, the key entry its (imitated) log publishes
  const mkMember = async (did, raw) => {
    raw = raw || newRawSecret();
    const secret = await secretFrom(raw), entry = await mk.entryFor(secret, 1);
    return { did, raw, secret, entry, recipient: { did, encryption: entry }, ctx: { accountSecretKey: secret, did, state: { encryptionHistory: [entry] } }, seed: hand.mailSeed(raw, 1) };
  };

  // ================================================================ known answers, written by hand (tests/vectors/epoch.json)
  await section('known answers', async () => {
  const P = {};
  for (const n of Object.keys(V.people)) P[n] = await mkMember(V.people[n].did, unhex(V.people[n].accountSecret));
  ok('the fixed people derive the mail keys the vector file was made with (their public keys have the published size)', Object.keys(P).length === 3 && Object.values(P).every((m) => kd.unb64u(m.entry.key).length === 1216));
  ok('ratchet: the library gives the known K(2) from K(1)', hex(await ep.ratchetKey(unhex(V.ratchet.from), V.ratchet.space, V.ratchet.epoch)) === V.ratchet.to);
  ok('ratchet: the hand-written implementation gives it too (it is the one that made the file)', hex(hand.ratchet(unhex(V.ratchet.from), V.ratchet.space, V.ratchet.epoch)) === V.ratchet.to);
  const [E1, E2, E3] = V.epochs;
  for (const e of V.epochs) {
    ok('known epoch "' + e.name + '": the library finds it well formed', ep.epochError(e.body) === null, String(ep.epochError(e.body)));
    const libOpens = async (who, body) => { try { const r = await ep.openEpoch(body, P[who].ctx); return hex(r.key) === e.key && r.how === 'sealed'; } catch (err) { return false; } };
    for (const s of e.body.seals) {
      const who = Object.keys(P).find((n) => P[n].did === s.to);
      ok('known epoch "' + e.name + '": the library opens the copy for ' + who + ' to the known key', await libOpens(who, e.body));
      ok('known epoch "' + e.name + '": the hand-written implementation opens it to the same key', hex(hand.openEpoch(e.body, { did: s.to, seed: P[who].seed })) === e.key);
    }
  }
  ok('known epoch 1 is sealed to A and B, epoch 2 (an add) to C alone, epoch 3 to A and C', ep.sealedTo(E1.body).join() === [P.A.did, P.B.did].sort().join() && ep.sealedTo(E2.body).join() === P.C.did && ep.sealedTo(E3.body).join() === [P.A.did, P.C.did].sort().join());
  ok('known epoch 2: A, who is not sealed to, follows the add with K(1) and gets the known K(2)', await safe(async () => { const r = await ep.openEpoch(E2.body, P.A.ctx, { previousKey: unhex(E2.previousKey) }); return r.how === 'ratcheted' && hex(r.key) === E2.key; }));
  ok('known epoch 3: the chain opens to the known K(2) under K(3), by the library and by the hand-written implementation', (await safe(async () => hex(await ep.openChain(E3.body, unhex(E3.key))) === E3.previousKey)) && hex(hand.openChain(E3.body, unhex(E3.key))) === E3.previousKey);
  ok('known epoch 3: B, who was taken out, is refused with "not for me"', (await throwsCode(() => ep.openEpoch(E3.body, P.B.ctx, { previousKey: unhex(E3.previousKey) }))) === 'not-for-me');
  ok('known epoch 3: its fresh key is not the ratchet of the key before it (so a removed member holding K(2) cannot work it out)', hex(await ep.ratchetKey(unhex(E3.previousKey), space, 3)) !== E3.key);
  {
    const S = V.sealedBody, key = unhex(S.key);
    ok('known sealed body: the library opens it to the known text', await safe(async () => eq(await ep.openBody(S.body, key, { space: S.space, author: S.author, epoch: S.epoch }), unhex(S.plaintext))));
    ok('known sealed body: the hand-written implementation opens it to the same text', eq(hand.openBody(S.body, key, S.space, S.author), unhex(S.plaintext)));
    ok('known sealed body is well formed', ep.bodyError(S.body) === null);
  }
  });

  // ================================================================ the library against the hand-written implementation, both ways
  const A = await mkMember(fakeDid(1)), B = await mkMember(fakeDid(2)), C = await mkMember(fakeDid(3)), D = await mkMember(fakeDid(4));
  const sp = 'cx-private-chat';
  await section('the library against the hand-written implementation', async () => {
    const e = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [B.recipient, A.recipient] });
    ok('makeEpoch: a first epoch holds one seal per person, in order, and no chain', e.body.seals.length === 2 && e.body.seals[0].to < e.body.seals[1].to && e.body.chain === undefined && e.key.length === 32 && ep.epochError(e.body) === null);
    ok('makeEpoch: the hand-written implementation opens what the library made, for each person', [A, B].every((m) => eq(hand.openEpoch(e.body, { did: m.did, seed: m.seed }), e.key)));
    const byHand = hand.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, key: e.key, members: [{ did: A.did, ver: 1, publicKey: kd.unb64u(A.entry.key) }, { did: B.did, ver: 1, publicKey: kd.unb64u(B.entry.key) }] });
    ok('an epoch made by the hand-written implementation is well formed and opens in the library', ep.epochError(byHand) === null && eq((await ep.openEpoch(byHand, B.ctx)).key, e.key));
    ok('the size of a seal: 1120 bytes of key exchange and 48 of key', hand.unb64u(e.body.seals[0].kem).length === 1120 && hand.unb64u(e.body.seals[0].key).length === 48);

    // a second epoch with history, chain made by the library, opened by hand, and one made by hand opened by the library
    const e2 = await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: true, previousKey: e.key, recipients: [A.recipient, B.recipient] });
    ok('makeEpoch with history on carries a chain that the hand-written implementation opens to the key before', e2.body.chain !== undefined && eq(hand.openChain(e2.body, e2.key), e.key));
    const handChain = hand.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: true, key: e2.key, previousKey: e.key, members: [{ did: A.did, ver: 1, publicKey: kd.unb64u(A.entry.key) }] });
    ok('a chain made by the hand-written implementation opens in the library', eq(await ep.openChain(handChain, e2.key), e.key));
    ok('the ratchet agrees between the two implementations on a random key', await (async () => { const k = ep.newKey(); return eq(await ep.ratchetKey(k, sp, 5), hand.ratchet(k, sp, 5)); })());
    // bodies
    const text = enc.encode('See you at six. Bring the folder.');
    const sb = await ep.sealBody(e2.key, { space: sp, epoch: 2, author: A.did }, text);
    ok('a sealed body has the five members and the key exchange part is absent (the key is the epoch key, not a new exchange)', Object.keys(sb).sort().join() === 'ct,epoch,salt,suite,v' && ep.bodyError(sb) === null);
    ok('the hand-written implementation opens a body the library sealed', eq(hand.openBody(sb, e2.key, sp, A.did), text));
    const hb = hand.sealBody(e2.key, sp, 2, B.did, text, crypto.getRandomValues(new Uint8Array(16)));
    ok('the library opens a body the hand-written implementation sealed', eq(await ep.openBody(hb, e2.key, { space: sp, author: B.did }), text));
    ok('the outside of a sealed body holds no piece of the text, in any common encoding', (() => { const j = JSON.stringify(sb); return !j.includes('folder') && !j.includes(Buffer.from('folder').toString('base64')) && !j.includes(hand.b64u(enc.encode('folder'))) && !j.includes(hex(enc.encode('folder'))); })());
    ok('the same text sealed twice looks different on the outside (a fresh salt each time)', (await ep.sealBody(e2.key, { space: sp, epoch: 2, author: A.did }, text)).salt !== sb.salt);
    ok('the ciphertext is the text plus the 16-byte tag', hand.unb64u(sb.ct).length === text.length + 16);
  });

  // ================================================================ the life of a space with history OFF (the private default)
  await section('the life of a space with history off', async () => {
    const ctxOf = (m, epoch) => ({ space: sp, epoch, author: m.did });
    const e1 = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [A.recipient, B.recipient] });
    const k1 = (await ep.openEpoch(e1.body, A.ctx)).key, k1b = (await ep.openEpoch(e1.body, B.ctx)).key;
    ok('both founders open the same key', eq(k1, e1.key) && eq(k1b, e1.key));
    const old = await ep.sealBody(k1, ctxOf(A, 1), enc.encode('said in epoch one'));
    // C is added: ratchet; only C is sealed to
    const e2 = await ep.makeEpoch({ space: sp, epoch: 2, prev: evId('e1'), reason: 'add', history: false, previousKey: k1, recipients: [C.recipient] });
    ok('an add seals to the person added alone', ep.sealedTo(e2.body).join() === C.did && e2.body.chain === undefined);
    const k2c = (await ep.openEpoch(e2.body, C.ctx)).key, k2a = await ep.openEpoch(e2.body, A.ctx, { previousKey: k1 }), k2b = await ep.openEpoch(e2.body, B.ctx, { previousKey: k1b });
    ok('the new member and the two who were already in all hold the same K(2)', eq(k2c, e2.key) && eq(k2a.key, e2.key) && eq(k2b.key, e2.key) && k2a.how === 'ratcheted' && !eq(k2c, k1));
    ok('without the key before it, a member who was already in is told so, not given a wrong key', (await throwsCode(() => ep.openEpoch(e2.body, A.ctx))) === 'need-previous');
    ok('history off: the new member cannot read what was said in epoch 1 (the key they hold does not open it)', (await throwsCode(() => ep.openBody(old, k2c, ctxOf(A, 1)))) === 'damaged');
    ok('history off: nothing in the add event opens the key before it', (await throwsCode(() => ep.openChain(e2.body, k2c))) === 'no-chain');
    const posted = await ep.sealBody(k2c, ctxOf(C, 2), enc.encode('hello from C'));
    ok('and a member who was already in reads what the new member said', eq(await ep.openBody(posted, k2a.key, ctxOf(C, 2)), enc.encode('hello from C')));
    // B is removed: fresh key for A and C
    const e3 = await ep.makeEpoch({ space: sp, epoch: 3, prev: evId('e2'), reason: 'remove', history: false, recipients: [A.recipient, C.recipient] });
    ok('a removal seals to everybody who remains and not to the one who left', ep.sealedTo(e3.body).join() === [A.did, C.did].sort().join());
    ok('the one who left is refused when asking for the new key, even holding the key before it', (await throwsCode(() => ep.openEpoch(e3.body, B.ctx, { previousKey: k2b.key }))) === 'not-for-me');
    ok('the key a removal makes is not what the one who left could work out from the key they hold', !eq(await ep.ratchetKey(k2b.key, sp, 3), e3.key) && !eq(e3.key, k2b.key));
    const k3 = (await ep.openEpoch(e3.body, A.ctx)).key;
    ok('what is said after the removal does not open with the key the one who left holds', (await throwsCode(() => ep.openBody(null, k2b.key, ctxOf(A, 3)))) === 'shape' && (await throwsCode(async () => ep.openBody(await ep.sealBody(k3, ctxOf(A, 3), enc.encode('secret')), k2b.key, ctxOf(A, 3)))) === 'damaged');
    ok('a key from the other epoch is reported as the wrong epoch when the caller says which epoch it holds', (await throwsCode(async () => ep.openBody(await ep.sealBody(k3, ctxOf(A, 3), enc.encode('x')), k2b.key, { space: sp, author: A.did, epoch: 2 }))) === 'wrong-epoch');
    // the same person added again later: ratchet from the fresh key, and still cannot read what they missed
    const e4 = await ep.makeEpoch({ space: sp, epoch: 4, prev: evId('e3'), reason: 'add', history: false, previousKey: k3, recipients: [B.recipient] });
    const k4b = (await ep.openEpoch(e4.body, B.ctx)).key;
    ok('a person who was removed and is added again gets the new key and still cannot open what was sealed while they were out', eq(k4b, e4.key) && (await throwsCode(async () => ep.openBody(await ep.sealBody(k3, ctxOf(A, 3), enc.encode('missed')), k4b, ctxOf(A, 3)))) === 'damaged');
  });

  // ================================================================ history ON: one key opens everything before it
  await section('history on', async () => {
    const e1 = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: true, recipients: [A.recipient] });
    ok('a first epoch has no chain even with history on', e1.body.chain === undefined && ep.epochError(e1.body) === null);
    const b1 = await ep.sealBody(e1.key, { space: sp, epoch: 1, author: A.did }, enc.encode('first'));
    const e2 = await ep.makeEpoch({ space: sp, epoch: 2, prev: evId('h1'), reason: 'add', history: true, previousKey: e1.key, recipients: [B.recipient] });
    const e3 = await ep.makeEpoch({ space: sp, epoch: 3, prev: evId('h2'), reason: 'remove', history: true, previousKey: e2.key, recipients: [A.recipient] });
    const e4 = await ep.makeEpoch({ space: sp, epoch: 4, prev: evId('h3'), reason: 'add', history: true, previousKey: e3.key, recipients: [D.recipient] });
    ok('with history on, every epoch after the first carries a chain', e2.body.chain && e3.body.chain && e4.body.chain);
    // D joins at epoch 4 and holds only K(4); walks back
    const k4 = (await ep.openEpoch(e4.body, D.ctx)).key, k3 = await ep.openChain(e4.body, k4), k2 = await ep.openChain(e3.body, k3), k1 = await ep.openChain(e2.body, k2);
    ok('a member added later, holding one sealed key, walks the chain back to every earlier key', eq(k3, e3.key) && eq(k2, e2.key) && eq(k1, e1.key));
    ok('and so reads what was said in the first epoch', eq(await ep.openBody(b1, k1, { space: sp, epoch: 1, author: A.did }), enc.encode('first')));
    ok('the chain does not run forwards: the key before does not give the key after', !eq(await ep.ratchetKey(k1, sp, 2), e3.key) && (await throwsCode(() => ep.openChain(e3.body, k1))) === 'damaged');
    ok('a chain opened with a key that is not the epoch\'s is damaged', (await throwsCode(() => ep.openChain(e4.body, ep.newKey()))) === 'damaged');
    ok('an epoch with no chain says so', (await throwsCode(() => ep.openChain(e1.body, e1.key))) === 'no-chain');
    ok('a chain altered by one bit does not open', (await throwsCode(() => ep.openChain(Object.assign({}, e4.body, { chain: flipb(e4.body.chain, 5) }), k4))) === 'damaged');
  });

  // ================================================================ what a seal is bound to
  await section('what a seal is bound to', async () => {
    const e = await ep.makeEpoch({ space: sp, epoch: 3, prev: evId('x'), reason: 'remove', history: true, previousKey: ep.newKey(), recipients: [A.recipient, B.recipient] });
    const opens = async (b, who) => { try { return eq((await ep.openEpoch(b, (who || A).ctx)).key, e.key); } catch (err) { return false; } };
    const code = (b, who) => throwsCode(() => ep.openEpoch(b, (who || A).ctx));
    ok('the untouched epoch opens for both', (await opens(e.body)) && (await opens(e.body, B)));
    for (const [name, f] of [
      ['the reason', (c) => { c.reason = 'rekey'; }], ['the history flag', (c) => { c.history = false; delete c.chain; }], ['the epoch number', (c) => { c.epoch = 4; }],
      ['the epoch it follows', (c) => { c.prev = evId('y'); }], ['the space', (c) => { c.space = 'cx-other'; }],
    ]) {
      const c = clone(e.body); f(c);
      ok('a seal does not open if ' + name + ' is changed after sealing (what it is bound to)', ep.epochError(c) === null && (await code(c)) === 'damaged', String(await code(c)));
    }
    { const c = clone(e.body); c.seals[0].key = flipb(c.seals[0].key, 2); ok('a sealed key altered by one bit is damaged', (await code(c)) === 'damaged'); }
    { const c = clone(e.body); c.seals[0].kem = flipb(c.seals[0].kem, 500); ok('a key-exchange part altered by one bit is damaged', (await code(c)) === 'damaged'); }
    {
      // what A's seal holds put in B's place (the list stays well formed and in order): B's own key does not open it
      const c = clone(e.body), a = c.seals.find((s) => s.to === A.did), b = c.seals.find((s) => s.to === B.did);
      b.kem = a.kem; b.key = a.key;
      ok('another person\'s sealed key put in somebody\'s place is still a well formed epoch, and does not open for them', ep.epochError(c) === null && (await code(c, B)) === 'damaged', String(await code(c, B)));
    }
    ok('an epoch for a person it was not sealed to is "not for me"', (await code(e.body, C)) === 'not-for-me');
    ok('a version this identity never published is reported as unknown', (await throwsCode(() => ep.openEpoch(e.body, Object.assign({}, A.ctx, { state: { encryptionHistory: [] } })))) === 'unknown-version');
    ok('a device whose account secret is another one finds the published key is not its own', (await throwsCode(async () => ep.openEpoch(e.body, Object.assign({}, A.ctx, { accountSecretKey: await secretFrom(newRawSecret()) })))) === 'key-mismatch');
    ok('a seal sealed to a key the person never published (another key under their name) does not open for them', await (async () => {
      const wrong = await mkMember(A.did), made = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [wrong.recipient] });
      return (await throwsCode(() => ep.openEpoch(made.body, A.ctx))) === 'damaged';
    })());
    ok('a key-exchange part whose X25519 half is the low-order point is "damaged", not a crash', await (async () => { const c = clone(e.body), k = hand.unb64u(c.seals.find((s) => s.to === A.did).kem); k.fill(0, 1088); c.seals.find((s) => s.to === A.did).kem = hand.b64u(k); return (await code(c)) === 'damaged'; })());
  });

  // ================================================================ a member with more than one published key version
  await section('a member with more than one key version', async () => {
    const raw = newRawSecret(), secret = await secretFrom(raw), k1 = await mk.entryFor(secret, 1), k2 = await mk.entryFor(secret, 2), did = fakeDid(9);
    const ctx = { accountSecretKey: secret, did, state: { encryptionHistory: [k1, k2] } };
    for (const entry of [k2, k1]) {
      const made = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did, encryption: entry }] });
      ok('sealed to key version ' + entry.version + ' the seal names that version, opens on the device and by the hand-written implementation', made.body.seals[0].ver === entry.version && (await safe(async () => eq((await ep.openEpoch(made.body, ctx)).key, made.key))) && eq(hand.openEpoch(made.body, { did, seed: hand.mailSeed(raw, entry.version) }), made.key));
    }
    const made2 = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did, encryption: k2 }] });
    ok('a seal naming version 2 does not open if the log published only version 1', (await throwsCode(() => ep.openEpoch(made2.body, Object.assign({}, ctx, { state: { encryptionHistory: [k1] } })))) === 'unknown-version');
  });

  // ================================================================ sealed bodies: what they are bound to
  await section('sealed bodies', async () => {
    const key = ep.newKey(), cx = { space: sp, epoch: 7, author: A.did }, msg = enc.encode('a message');
    const sb = await ep.sealBody(key, cx, msg);
    const opens = async (b, k, c) => { try { return eq(await ep.openBody(b, k, c), msg); } catch (e) { return false; } };
    ok('a body opens with the right key, space and author', await opens(sb, key, cx));
    ok('an empty body round-trips', eq(await ep.openBody(await ep.sealBody(key, cx, new Uint8Array(0)), key, cx), new Uint8Array(0)));
    const big = new Uint8Array(crypto_.randomBytes(ep.MAX_BODY_PLAINTEXT));
    ok('the largest allowed body round-trips', eq(await ep.openBody(await ep.sealBody(key, cx, big), key, cx), big));
    ok('one byte more is refused when sealing', (await throwsCode(() => ep.sealBody(key, cx, new Uint8Array(ep.MAX_BODY_PLAINTEXT + 1)))) === 'too-big');
    ok('another key does not open it', !(await opens(sb, ep.newKey(), cx)) && (await throwsCode(() => ep.openBody(sb, ep.newKey(), cx))) === 'damaged');
    ok('lifted into another space it does not open', (await throwsCode(() => ep.openBody(sb, key, Object.assign({}, cx, { space: 'cx-other' })))) === 'damaged');
    ok('put under another author\'s name it does not open', (await throwsCode(() => ep.openBody(sb, key, Object.assign({}, cx, { author: B.did })))) === 'damaged');
    ok('claimed for another epoch it does not open (the epoch is in the key schedule and the data it protects)', (await throwsCode(() => ep.openBody(Object.assign({}, sb, { epoch: 8 }), key, { space: cx.space, author: cx.author }))) === 'damaged');
    ok('a changed salt does not open', (await throwsCode(() => ep.openBody(Object.assign({}, sb, { salt: flipb(sb.salt, 0) }), key, cx))) === 'damaged');
    ok('a ciphertext altered by one bit does not open', (await throwsCode(() => ep.openBody(Object.assign({}, sb, { ct: flipb(sb.ct, 1) }), key, cx))) === 'damaged');
    ok('the tag altered by one bit does not open', (await throwsCode(() => ep.openBody(Object.assign({}, sb, { ct: flipb(sb.ct, hand.unb64u(sb.ct).length - 1) }), key, cx))) === 'damaged');
    ok('if the caller says which epoch its key is for, a body of another epoch is "wrong epoch"', (await throwsCode(() => ep.openBody(sb, key, Object.assign({}, cx, { epoch: 6 })))) === 'wrong-epoch');
    for (const [name, mut] of [
      ['an extra member', (b) => Object.assign({}, b, { x: 1 })], ['no salt', (b) => ({ v: b.v, suite: b.suite, epoch: b.epoch, ct: b.ct })], ['a version it does not know', (b) => Object.assign({}, b, { v: 2 })],
      ['another suite', (b) => Object.assign({}, b, { suite: 'other' })], ['epoch 0', (b) => Object.assign({}, b, { epoch: 0 })], ['a fractional epoch', (b) => Object.assign({}, b, { epoch: 1.5 })],
      ['a short salt', (b) => Object.assign({}, b, { salt: hand.b64u(new Uint8Array(15)) })], ['contents shorter than a tag', (b) => Object.assign({}, b, { ct: hand.b64u(new Uint8Array(15)) })],
      ['contents that are not base64url', (b) => Object.assign({}, b, { ct: 'a b' })], ['contents in standard base64', (b) => Object.assign({}, b, { ct: Buffer.from(hand.unb64u(b.ct)).toString('base64') + '=' })],
      ['contents over the limit', (b) => Object.assign({}, b, { ct: hand.b64u(new Uint8Array(ep.MAX_BODY_PLAINTEXT + 17)) })],
    ]) ok('a body with ' + name + ' is refused as not a sealed body', (await throwsCode(() => ep.openBody(mut(sb), key, cx))) === 'shape' && typeof ep.bodyError(mut(sb)) === 'string');
    ok('null, a string and a list are refused as not a sealed body', (await throwsCode(() => ep.openBody(null, key, cx))) === 'shape' && (await throwsCode(() => ep.openBody('x', key, cx))) === 'shape' && (await throwsCode(() => ep.openBody([], key, cx))) === 'shape');
    ok('a body spelled another way (stray bits in the last character) is refused though it decodes to the same bytes', await (async () => {
      const b = await ep.sealBody(key, cx, msg.slice(0, 6));       // 6 + 16 = 22 bytes, not a multiple of 3: the last character has spare bits
      const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', last = b.ct.slice(-1);
      const alt = Object.assign({}, b, { ct: b.ct.slice(0, -1) + L[L.indexOf(last) ^ 1] });
      return alt.ct !== b.ct && Buffer.from(hand.unb64u(alt.ct)).equals(Buffer.from(hand.unb64u(b.ct))) && (await throwsCode(() => ep.openBody(alt, key, cx))) === 'shape';
    })());
    ok('sealing with a key of the wrong size, text instead of bytes, a bad space, an epoch of 0 or a bad author is refused', (await throwsCode(() => ep.sealBody(new Uint8Array(31), cx, msg))) === 'input' && (await throwsCode(() => ep.sealBody(key, cx, 'text'))) === 'input'
      && (await throwsCode(() => ep.sealBody(key, Object.assign({}, cx, { space: 'a b' }), msg))) === 'input' && (await throwsCode(() => ep.sealBody(key, Object.assign({}, cx, { epoch: 0 }), msg))) === 'input' && (await throwsCode(() => ep.sealBody(key, Object.assign({}, cx, { author: 'bob' }), msg))) === 'input');
  });

  // ================================================================ the shape rules a host checks with no key
  await section('the shape rules', async () => {
    const e = await ep.makeEpoch({ space: sp, epoch: 3, prev: evId('x'), reason: 'remove', history: true, previousKey: ep.newKey(), recipients: [A.recipient, B.recipient, C.recipient] });
    const good = e.body, bad = (name, f) => { const c = clone(good); f(c); ok('an epoch ' + name + ' is refused by the shape check', typeof ep.epochError(c) === 'string', String(ep.epochError(c))); };
    ok('a good epoch passes the shape check, also when the place it is being added at is stated', ep.epochError(good) === null && ep.epochError(good, { space: sp, epoch: 3, prev: evId('x') }) === null);
    ok('held to another space, another number or another predecessor it is refused', typeof ep.epochError(good, { space: 'cx-z' }) === 'string' && typeof ep.epochError(good, { epoch: 4 }) === 'string' && typeof ep.epochError(good, { prev: evId('z') }) === 'string');
    ok('held to a smaller limit on the number of seals it is refused', typeof ep.epochError(good, { maxSeals: 2 }) === 'string' && ep.epochError(good, { maxSeals: 3 }) === null);
    for (const x of [null, 'x', [], 5]) ok('an epoch that is ' + JSON.stringify(x) + ' is refused', typeof ep.epochError(x) === 'string');
    bad('with an extra member', (c) => { c.x = 1; }); bad('of another version', (c) => { c.v = 2; }); bad('of another suite', (c) => { c.suite = 'x'; });
    bad('with a space that has a space in it', (c) => { c.space = 'a b'; }); bad('with an empty space', (c) => { c.space = ''; }); bad('with a space of 201 characters', (c) => { c.space = 'a'.repeat(201); });
    bad('numbered 0', (c) => { c.epoch = 0; }); bad('numbered with a fraction', (c) => { c.epoch = 3.5; }); bad('numbered as text', (c) => { c.epoch = '3'; }); bad('numbered past the largest', (c) => { c.epoch = 1000000001; });
    bad('with no predecessor after the first', (c) => { c.prev = null; }); bad('with a predecessor that is not an id', (c) => { c.prev = 'abc'; });
    bad('with no reason', (c) => { delete c.reason; }); bad('with a reason that is not known', (c) => { c.reason = 'merge'; }); bad('made by "create" after the first', (c) => { c.reason = 'create'; });
    bad('with a history flag that is not a flag', (c) => { c.history = 'yes'; });
    bad('with history on and no chain', (c) => { delete c.chain; }); bad('with a chain of the wrong size', (c) => { c.chain = hand.b64u(new Uint8Array(47)); });
    bad('with history off and a chain', (c) => { c.history = false; });
    bad('with no seals', (c) => { c.seals = []; }); bad('with seals that are not a list', (c) => { c.seals = {}; });
    bad('with a seal that has an extra member', (c) => { c.seals[0].x = 1; }); bad('with a seal missing a member', (c) => { delete c.seals[0].kem; });
    bad('sealed to someone who is not an identity', (c) => { c.seals[0].to = 'bob'; });
    bad('sealed to key version 0', (c) => { c.seals[0].ver = 0; }); bad('sealed to a key version past the maximum', (c) => { c.seals[0].ver = kd.ENCRYPTION_VERSIONS_MAX + 1; });
    bad('with a key-exchange part one byte short', (c) => { c.seals[0].kem = hand.b64u(hand.unb64u(c.seals[0].kem).slice(1)); });
    bad('with a sealed key one byte long', (c) => { c.seals[0].key = hand.b64u(Uint8Array.from([...hand.unb64u(c.seals[0].key), 0])); });
    bad('with the same person sealed to twice', (c) => { c.seals[1] = clone(c.seals[0]); });
    bad('with the seals out of order', (c) => { c.seals.reverse(); });
    bad('numbered 1 that names a predecessor', (c) => { c.epoch = 1; c.reason = 'create'; delete c.chain; });
    ok('openEpoch and openChain refuse a body that is not well formed, before looking at any key', (await throwsCode(() => ep.openEpoch(null, A.ctx))) === 'shape' && (await throwsCode(() => ep.openEpoch(Object.assign({}, good, { x: 1 }), A.ctx))) === 'shape'
      && (await throwsCode(() => ep.openChain(Object.assign({}, good, { reason: 'merge' }), e.key))) === 'shape');
    bad('with a first reason of "add" at number 1', (c) => { c.epoch = 1; c.prev = null; c.reason = 'add'; delete c.chain; });
    ok('a first epoch must be a "create"', ep.epochError((() => { const c = clone(good); c.epoch = 1; c.prev = null; c.reason = 'rekey'; delete c.chain; return c; })()) !== null);
    ok('sealedTo refuses a body that is not well formed', (await throwsCode(async () => ep.sealedTo(Object.assign({}, good, { reason: 'merge' })))) === 'shape');
    ok('the shape check needs no key library: it runs with the X-Wing file missing', await (async () => {
      const src = fs.readFileSync(path.join(__dirname, '..', 'shell', 'keo-epoch.js'), 'utf8'), mod = { exports: {} };
      new Function('require', 'module', 'globalThis', src)((f) => { if (f === './keo-did.js') return kd; throw new Error('not loaded: ' + f); }, mod, globalThis);
      return mod.exports.epochError(good) === null && mod.exports.bodyError(await ep.sealBody(ep.newKey(), { space: sp, epoch: 1, author: A.did }, new Uint8Array(1))) === null && (await throwsCode(() => mod.exports.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [A.recipient] }))) !== null;
    })());
  });

  // ================================================================ what makeEpoch refuses to make
  await section('what makeEpoch refuses to make', async () => {
    const mf = (o) => throwsCode(() => ep.makeEpoch(Object.assign({ space: sp, epoch: 2, prev: evId(1), reason: 'remove', history: false, recipients: [A.recipient] }, o)));
    ok('makeEpoch: a good request is accepted', (await mf({})) === null);
    ok('no one to give the key to', (await mf({ recipients: [] })) === 'recipients' && (await mf({ recipients: undefined })) === 'recipients');
    ok('somebody listed twice', (await mf({ recipients: [A.recipient, A.recipient] })) === 'recipients');
    ok('somebody who is not an identity', (await mf({ recipients: [{ did: 'bob', encryption: A.entry }] })) === 'recipients');
    ok('a person with no published key is named in the error and reported as "no key" (so the caller can say so in plain words)', await (async () => { try { await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'remove', history: false, recipients: [A.recipient, { did: B.did, encryption: undefined }] }); return false; } catch (e) { return e.code === 'no-key' && e.did === B.did; } })());
    ok('a key entry of the wrong size is "bad key" and names the person', await (async () => { try { await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'remove', history: false, recipients: [{ did: B.did, encryption: Object.assign({}, B.entry, { key: 'AAAA' }) }] }); return false; } catch (e) { return e.code === 'bad-key' && e.did === B.did; } })());
    ok('a key of the right size that is not a key is "bad key" and names the person', await (async () => { try { await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'remove', history: false, recipients: [A.recipient, { did: B.did, encryption: Object.assign({}, B.entry, { key: kd.b64u(new Uint8Array(1216).fill(255)) }) }] }); return false; } catch (e) { return e.code === 'bad-key' && e.did === B.did; } })());
    for (const [name, entry] of [['another scheme', Object.assign({}, B.entry, { alg: 'x25519' })], ['version 0', Object.assign({}, B.entry, { version: 0 })], ['a version past the maximum', Object.assign({}, B.entry, { version: kd.ENCRYPTION_VERSIONS_MAX + 1 })], ['an extra member', Object.assign({}, B.entry, { note: 'x' })]]) {
      ok('a key entry with ' + name + ' is "bad key" and names the person', await (async () => { try { await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'remove', history: false, recipients: [{ did: B.did, encryption: entry }] }); return false; } catch (e) { return e.code === 'bad-key' && e.did === B.did; } })());
    }
    ok('a creation that is not epoch 1, and epoch 1 that is not a creation', (await mf({ reason: 'create' })) === 'input' && (await mf({ epoch: 1, prev: null, reason: 'rekey' })) === 'input');
    ok('a creation given a key before it', (await mf({ epoch: 1, prev: null, reason: 'create', previousKey: ep.newKey() })) === 'input');
    ok('an add with no key before it', (await mf({ reason: 'add' })) === 'input' && (await mf({ reason: 'add', previousKey: new Uint8Array(31) })) === 'input');
    ok('a removal with history on and no key before it', (await mf({ history: true })) === 'input' && (await mf({ history: true, previousKey: ep.newKey() })) === null);
    ok('a bad predecessor, a missing one, a bad space, a bad epoch, a bad reason and a history that is not a flag', (await mf({ prev: 'abc' })) === 'input' && (await mf({ prev: null })) === 'input' && (await mf({ epoch: 1, prev: evId(1), reason: 'create' })) === 'input'
      && (await mf({ space: 'a b' })) === 'input' && (await mf({ epoch: 0 })) === 'input' && (await mf({ reason: 'merge' })) === 'input' && (await mf({ history: undefined })) === 'input' && (await throwsCode(() => ep.makeEpoch(null))) === 'input');
    ok('more people than one epoch may hold', (await mf({ recipients: Array.from({ length: ep.MAX_SEALS + 1 }, (_, i) => ({ did: fakeDid(100 + i), encryption: A.entry })) })) === 'too-many');
  });

  // ================================================================ the largest epoch event (measured here, not assumed)
  await section('the largest epoch event', async () => {
    const many = Array.from({ length: ep.MAX_SEALS }, (_, i) => ({ did: fakeDid(1000 + i), encryption: A.entry }));
    many[57] = { did: A.did, encryption: A.entry };
    const t0 = Date.now(), e = await ep.makeEpoch({ space: sp, epoch: 9, prev: evId(8), reason: 'rekey', history: true, previousKey: ep.newKey(), recipients: many }), t1 = Date.now();
    const size = Buffer.byteLength(JSON.stringify(e.body));
    ok('an epoch for the most people allowed (' + ep.MAX_SEALS + ') is well formed', ep.epochError(e.body) === null && e.body.seals.length === ep.MAX_SEALS);
    const t2 = Date.now(), opened = await ep.openEpoch(e.body, A.ctx), t3 = Date.now();
    ok('and the person somewhere in the middle opens their own copy', eq(opened.key, e.key));
    console.log('     measured (one machine, Node ' + process.version + ', one run): an epoch event sealed to ' + ep.MAX_SEALS + ' people is ' + size + ' bytes of JSON (' + (size / 1024).toFixed(1) + ' KiB; the host\'s request limit is 512 KiB); made in ' + (t1 - t0) + ' ms, one copy opened in ' + (t3 - t2) + ' ms');
    ok('it fits within the 512 KiB the host takes in one request, with room for the signed statement around it', size < 512 * 1024 / 2, String(size));
  });

  // ================================================================ secrets are overwritten when the work is done
  await section('secrets are overwritten', async () => {
    // A second copy of keo-epoch.js is loaded with a library and a random source that record every buffer that held a secret, so the test can
    // look at them afterwards. This shows the buffers THIS file holds are cleared; it says nothing of copies the engine made.
    const real = pq.xwing, held = [], randoms = [];
    const recording = { xwing: { lengths: real.lengths,
      keygen: (seed) => { const r = real.keygen(seed); held.push(['seed', seed], ['secret key', r.secretKey]); return r; },
      encapsulate: (pk, e) => { const r = real.encapsulate(pk, e); held.push(['shared secret (sealing)', r.sharedSecret]); return r; },
      decapsulate: (c, k) => { const r = real.decapsulate(c, k); held.push(['shared secret (opening)', r]); return r; } } };
    const wrappedCrypto = { subtle: globalThis.crypto.subtle, getRandomValues: (a) => { const r = globalThis.crypto.getRandomValues(a); randoms.push(a); return r; } };
    const src = fs.readFileSync(path.join(__dirname, '..', 'shell', 'keo-epoch.js'), 'utf8'), mod = { exports: {} };
    new Function('require', 'module', 'globalThis', 'crypto', src)((f) => (f === './keo-did.js' ? kd : recording), mod, { crypto: wrappedCrypto }, wrappedCrypto);
    const ep2 = mod.exports;
    const e = await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: false, recipients: [A.recipient, B.recipient] });
    await ep2.openEpoch(e.body, A.ctx);
    ok('after opening an epoch, the seed, the secret key and the shared secret this file held are all zeros again', held.length >= 3 && held.every(([, b]) => b.every((x) => x === 0)), JSON.stringify(held.map(([n, b]) => [n, b.every((x) => x === 0)])));
    held.length = 0;
    await throwsCode(() => ep2.openEpoch(Object.assign({}, e.body, { reason: 'remove' }), A.ctx));
    ok('and the same when the copy does not open', held.length >= 3 && held.every(([, b]) => b.every((x) => x === 0)));
    held.length = 0;
    const made = await ep2.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: false, recipients: [A.recipient, B.recipient] });
    ok('after making an epoch, the shared secrets this file held for each seal are zeros again (and the key it returns is not)', held.length === 2 && held.every(([, b]) => b.every((x) => x === 0)) && made.key.some((x) => x !== 0));
    held.length = 0; randoms.length = 0;
    const codeBad = await throwsCode(() => ep2.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: false, recipients: [A.recipient, { did: B.did, encryption: Object.assign({}, B.entry, { key: kd.b64u(new Uint8Array(1216).fill(255)) }) }] }));
    const k = randoms.find((a) => a.length === 32);
    ok('when making an epoch fails part way, the new key is overwritten and not left behind', codeBad === 'bad-key' && k && k.every((x) => x === 0) && held.every(([, b]) => b.every((x) => x === 0)), String(codeBad));
  });

  console.log('\n' + passed + ' checks passed' + (failed ? ', ' + failed + ' FAILED' : ''));
})().catch((e) => { console.error(e); process.exitCode = 1; });
