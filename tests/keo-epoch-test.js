// Node test for the group key library (shell/keo-epoch.js): the epoch scheme that seals a private space's key to its members and a body under it.
// No browser, no authenticator, no server. Known answers come from tests/vectors/epoch.json, which tests/make-epoch-vectors.js made with the
// hand-written implementation of the written format (tests/epoch-byhand.js); that implementation is also run both ways against the library. The
// Merkle tree over the copies is checked against RFC 6962's worked example, the published hash and tree vectors (tests/vectors/rfc6962.json) and the
// verification steps of RFC 9162. The log a member's published key comes from is imitated by a `state` holding the key entries (what keo-did.js
// verifyLog returns), as tests/keo-mailkey-test.js shows a real log does; the mail key's own rules are tested there, not here.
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
// A part of the file that stops on an error it did not expect is reported as a failure that names the part, and the rest still runs.
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.message)); process.exitCode = 1; } };
// the value of f, or false when it throws: for a check whose wrong answer may be an error rather than a different value
const safe = async (f) => { try { return await f(); } catch (e) { return false; } };
const throwsCode = async (f) => { try { await f(); return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };
const hex = (b) => Buffer.from(b).toString('hex'), unhex = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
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
  const R = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors', 'rfc6962.json'), 'utf8'));
  const space = V.space;

  // a member as the library sees one: its account secret, its identity, the key entry its (imitated) log publishes
  const mkMember = async (did, raw) => {
    raw = raw || newRawSecret();
    const secret = await secretFrom(raw), entry = await mk.entryFor(secret, 1);
    return { did, raw, secret, entry, recipient: { did, encryption: entry }, ctx: { accountSecretKey: secret, did, state: { encryptionHistory: [entry] } }, seed: hand.mailSeed(raw, 1) };
  };
  // what the library needs to open an epoch for a member: the people it was made for, and (for one of them) the copy with its path
  const sealedToOf = (made) => made.copies.map((c) => c.to);
  const optsFor = async (made, m, extra) => {
    const o = { sealedTo: sealedToOf(made) };
    if (o.sealedTo.indexOf(m.did) >= 0) o.download = await ep.copyFor(made.body, made.copies, m.did);
    return Object.assign(o, extra);
  };
  const openAs = async (made, m, extra) => ep.openEpoch(made.body, m.ctx, await optsFor(made, m, extra));

  // ================================================================ known answers, written by hand (tests/vectors/epoch.json)
  await section('known answers', async () => {
    const P = {};
    for (const n of Object.keys(V.people)) P[n] = await mkMember(V.people[n].did, unhex(V.people[n].accountSecret));
    ok('the fixed people derive the mail keys the vector file was made with (their public keys have the published size)', Object.keys(P).length === 3 && Object.values(P).every((m) => kd.unb64u(m.entry.key).length === 1216));
    ok('ratchet: the library gives the known K(2) from K(1)', hex(await ep.ratchetKey(unhex(V.ratchet.from), V.ratchet.space, V.ratchet.epoch)) === V.ratchet.to);
    ok('ratchet: the hand-written implementation gives it too (it is the one that made the file)', hex(hand.ratchet(unhex(V.ratchet.from), V.ratchet.space, V.ratchet.epoch)) === V.ratchet.to);
    const [E1, E2, E3] = V.epochs;
    for (const e of V.epochs) {
      ok('known epoch "' + e.name + '": the library finds the body well formed and the copies the ones it commits to', ep.epochError(e.body) === null && (await ep.copiesError(e.body, e.copies)) === null, String(ep.epochError(e.body)));
      ok('known epoch "' + e.name + '": the hash of the people it is for is the known one, by the library and the hand-written code', (await ep.membersHash(e.sealedTo)) === e.body.members.hash && hand.membersHash(e.sealedTo) === e.body.members.hash);
      for (const to of e.sealedTo) {
        const who = Object.keys(P).find((n) => P[n].did === to), dl = e.downloads[to];
        ok('known epoch "' + e.name + '": what the library serves ' + who + ' (copy, place and path) is what the hand-written tree made', kd.canonicalJson(await safe(() => ep.copyFor(e.body, e.copies, to))) === kd.canonicalJson(dl));
        const lib = async () => { const r = await ep.openEpoch(e.body, P[who].ctx, { sealedTo: e.sealedTo, download: dl }); return hex(r.key) === e.key && r.how === 'sealed'; };
        ok('known epoch "' + e.name + '": the library opens the copy for ' + who + ' to the known key, from the copy and path alone', await safe(lib));
        ok('known epoch "' + e.name + '": the hand-written implementation opens it to the same key', hex(hand.openDownload(e.body, dl, { seed: P[who].seed })) === e.key);
      }
    }
    ok('known epoch 1 is for A and B, epoch 2 (an add) for C alone, epoch 3 for A and C', E1.sealedTo.join() === [P.A.did, P.B.did].sort().join() && E2.sealedTo.join() === P.C.did && E3.sealedTo.join() === [P.A.did, P.C.did].sort().join());
    ok('known epoch 2: A, who has no copy, follows the add with K(1) and gets the known K(2)', await safe(async () => { const r = await ep.openEpoch(E2.body, P.A.ctx, { sealedTo: E2.sealedTo, previousKey: unhex(E2.previousKey) }); return r.how === 'ratcheted' && hex(r.key) === E2.key; }));
    ok('known epoch 3: the chain opens to the known K(2) under K(3), by the library and by the hand-written implementation', (await safe(async () => hex(await ep.openChain(E3.body, unhex(E3.key))) === E3.previousKey)) && hex(hand.openChain(E3.body, unhex(E3.key))) === E3.previousKey);
    ok('known epoch 3: B, who was taken out, is refused with "not for me"', (await throwsCode(() => ep.openEpoch(E3.body, P.B.ctx, { sealedTo: E3.sealedTo, previousKey: unhex(E3.previousKey) }))) === 'not-for-me');
    ok('known epoch 3: its fresh key is not the ratchet of the key before it (so a removed member holding K(2) cannot work it out)', hex(await ep.ratchetKey(unhex(E3.previousKey), space, 3)) !== E3.key);
    {
      const S = V.sealedBody, key = unhex(S.key);
      ok('known sealed body: the library opens it to the known text', await safe(async () => eq(await ep.openBody(S.body, key, { space: S.space, author: S.author, epoch: S.epoch }), unhex(S.plaintext))));
      ok('known sealed body: the hand-written implementation opens it to the same text', eq(hand.openBody(S.body, key, S.space, S.author), unhex(S.plaintext)));
      ok('known sealed body is well formed', ep.bodyError(S.body) === null);
    }
  });

  // ================================================================ the tree against RFC 6962, RFC 9162 and the published vectors
  await section('the tree against the RFCs', async () => {
    const T = ep._tree, sha = hand.sha256;
    ok('the hash of nothing is the published root of an empty tree (the library has no empty tree; this checks the vector and Node\'s SHA-256)', hex(sha()) === R.single.emptyRoot.want);
    ok('the library\'s leaf hash of nothing is the published one', hex(await T.leaf(new Uint8Array(0))) === R.single.leafOfEmpty.want);
    ok('the library\'s leaf hash of "L123456" is the published one', hex(await T.leaf(Buffer.from(R.single.leafL123456.dataAscii))) === R.single.leafL123456.want);
    ok('the library\'s hash of two children "N123" and "N456" is the published one', hex(await T.node(Buffer.from(R.single.nodeN123N456.leftAscii), Buffer.from(R.single.nodeN123N456.rightAscii))) === R.single.nodeN123N456.want);
    const lh = [];
    for (let i = 0; i < 8; i++) {
      const d = unhex(R.leaves[i].dataHex), h = await T.leaf(d); lh.push(h);
      ok('published leaf ' + i + ': the library, Node\'s own SHA-256 and the hand-written tree all give the published leaf hash', hex(h) === R.leaves[i].leafHash && hex(sha([0], d)) === R.leaves[i].leafHash && hex(hand.leafHashOf(d)) === R.leaves[i].leafHash);
    }
    for (let size = 1; size <= 8; size++) ok('published root of the first ' + size + ' leaves: the library and the hand-written tree give it', (await safe(async () => hex(await T.root(lh.slice(0, size))) === R.rootsBySize[size])) && hex(hand.mth(lh.slice(0, size))) === R.rootsBySize[size]);
    ok('published nodes of the first level and the second level', (await Promise.all([0, 1, 2, 3].map((i) => T.node(lh[2 * i], lh[2 * i + 1])))).every((h, i) => hex(h) === R.nodesLevel1[i]) && (await Promise.all([0, 1].map((i) => T.node(hand.nodeHashOf(lh[4 * i], lh[4 * i + 1]), hand.nodeHashOf(lh[4 * i + 2], lh[4 * i + 3]))))).every((h, i) => hex(h) === R.nodesLevel2[i]));
    {
      // RFC 6962 section 2.1.1's tree of 7 leaves; a..f are the leaf hashes of d0..d5, j that of d6, g = H(a,b), h = H(c,d), i = H(e,f), k = H(g,h), l = H(i,j)
      const L = lh.slice(0, 7), [a, b, c, d, e, f, j] = L, g = await T.node(a, b), h = await T.node(c, d), i = await T.node(e, f), k = await T.node(g, h), l = await T.node(i, j);
      const named = { a, b, c, d, e, f, g, h, i, j, k, l }, nameOf = (x) => Object.keys(named).find((nm) => hex(named[nm]) === hex(x));
      ok('the root of the RFC\'s tree of 7 leaves is H(k,l)', await safe(async () => hex(await T.root(L)) === hex(await T.node(k, l))));
      for (const [m, want] of Object.entries(R.rfc6962Example.paths)) {
        ok('the RFC\'s worked example: the audit path of d' + m + ' is [' + want.join(', ') + '], from the library and from the hand-written tree', (await safe(async () => (await T.path(L, +m)).map(nameOf).join() === want.join())) && hand.auditPath(+m, L).map(nameOf).join() === want.join());
      }
    }
    const b64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
    for (const p of R.inclusionProbes) {
      const r = await safe(() => T.rootFrom(b64(p.leafHash), p.leafIdx, p.treeSize, p.proof.map(b64))), good = !!r && hex(r) === hex(b64(p.root));
      ok('published inclusion probe "' + p.desc + '" ' + (p.wantErr ? 'is refused' : 'verifies') + ' in the library, and by the RFC 9162 steps', good === !p.wantErr && hand.verify9162(b64(p.leafHash), p.leafIdx, p.treeSize, p.proof.map(b64), b64(p.root)) === !p.wantErr);
    }
    let sweep = 0, bad = null;
    const many = Array.from({ length: 41 }, (_, q) => sha([0], [q]));
    for (let size = 1; size <= 41 && !bad; size++) {
      const part = many.slice(0, size), root = await safe(() => T.root(part));
      if (!root || hex(root) !== hex(hand.mth(part))) { bad = 'root ' + size; break; }
      for (let m = 0; m < size && !bad; m++) {
        const p = await safe(() => T.path(part, m)), r1 = p && await safe(() => T.rootFrom(part[m], m, size, p));
        sweep++;
        if (!(p && r1 && hex(r1) === hex(root) && hand.verify9162(part[m], m, size, p, root) && p.length <= Math.ceil(Math.log2(size)) && hex(hand.auditPath(m, part).reduce((x, y) => sha(x, y), new Uint8Array(0))) === hex(p.reduce((x, y) => sha(x, y), new Uint8Array(0))))) bad = size + '/' + m;
      }
    }
    ok('every leaf of every tree of 1 to 41 leaves (' + sweep + ' proofs): the library\'s path equals the hand-written path, verifies by the library and by the RFC 9162 steps, and is no longer than ceil(log2 n)', !bad, bad);
    // NOTE what a tree root does not do: it does not bind the SIZE of the tree (a path of the same shape verifies under a neighbouring size). That is why
    // the library takes the size from the body's signed `members.count`, which the hash of the people also binds, and never from the download.
    ok('a proof for the wrong place, a path too short or too long, a path with a hash altered or a place past the end is refused by both verifiers', await (async () => {
      const part = many.slice(0, 13), root = await T.root(part), p = await T.path(part, 5);
      const both = async (m, n, path) => { const r = await T.rootFrom(part[5], m, n, path); return !(r && hex(r) === hex(root)) && !hand.verify9162(part[5], m, n, path, root); };
      return (await both(4, 13, p)) && (await both(5, 13, p.slice(1))) && (await both(5, 13, p.concat([p[0]]))) && (await both(5, 13, [p[0]].concat(p))) && (await both(5, 13, p.map((x, i) => (i === 1 ? sha(x) : x)))) && (await both(13, 13, p));
    })());
    ok('a place past the end of the tree is refused, and does not pass as a real place (in a tree of two, places 2 and 3 would alias place 1)', await (async () => {
      const two = [sha([0], [1]), sha([0], [2])], root = await T.root(two), p = await T.path(two, 1);
      const r1 = await T.rootFrom(two[1], 1, 2, p);
      return !!r1 && hex(r1) === hex(root) && (await T.rootFrom(two[1], 2, 2, p)) === null && (await T.rootFrom(two[1], 3, 2, p)) === null && !hand.verify9162(two[1], 2, 2, p, root);
    })());
  });

  // ================================================================ the hash of the list of people
  await section('the hash of the list of people', async () => {
    const l = [fakeDid(11), fakeDid(12), fakeDid(13)].sort(), h = await safe(() => ep.membersHash(l));
    ok('the hash of a list of people is the hand-written one', !!h && h === hand.membersHash(l) && hand.unb64u(h).length === 32);
    ok('it is not the hash of the same list without its label', h !== hand.b64u(hand.sha256(Buffer.from(hand.canon(l)))));
    ok('another list, another order and a shorter list give other hashes', (await Promise.all([[l[0], l[1], fakeDid(14)].sort(), l.slice(0, 2)].map((x) => ep.membersHash(x)))).every((x) => x !== h));
    ok('a list out of order is refused', (await throwsCode(() => ep.membersHash(l.slice().reverse()))) === 'input');
    ok('a list that names somebody twice is refused', (await throwsCode(() => ep.membersHash([l[0], l[0], l[1]]))) === 'input');
    ok('an empty list is refused', (await throwsCode(() => ep.membersHash([]))) === 'input');
    ok('a list of somebody who is not an identity is refused', (await throwsCode(() => ep.membersHash(['bob']))) === 'input');
    ok('a list that is not a list is refused', (await throwsCode(() => ep.membersHash('x'))) === 'input');
    ok('a list one longer than the largest group is refused, and one of the largest group is not', (await throwsCode(() => ep.membersHash(Array.from({ length: ep.MAX_SEALS + 1 }, (_, i) => fakeDid(2000 + i)).sort()))) === 'input' && (await safe(() => ep.membersHash(Array.from({ length: ep.MAX_SEALS }, (_, i) => fakeDid(2000 + i)).sort()))) !== false);
  });

  // ================================================================ the library against the hand-written implementation, both ways
  const A = await mkMember(fakeDid(1)), B = await mkMember(fakeDid(2)), C = await mkMember(fakeDid(3)), D = await mkMember(fakeDid(4));
  const sp = 'cx-private-chat';
  const me = (m) => ({ did: m.did, ver: 1, publicKey: kd.unb64u(m.entry.key) });
  await section('the library against the hand-written implementation', async () => {
    ok('makeEpoch takes recipients in any order and lists the copies in order', await safe(async () => { const x = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [B.recipient, A.recipient] }); return x.copies.length === 2 && x.copies[0].to < x.copies[1].to; }));
    const e = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [B.recipient, A.recipient] });
    ok('makeEpoch: a first epoch commits to one copy per person, in order, with no chain, and the body names nobody', e.copies.length === 2 && e.copies[0].to < e.copies[1].to && e.body.chain === undefined && e.key.length === 32 && ep.epochError(e.body) === null && !JSON.stringify(e.body).includes(A.did));
    ok('the body is small: a count, a hash and a root', JSON.stringify(e.body).length < 400, String(JSON.stringify(e.body).length));
    ok('the hand-written implementation opens what the library made, for each person, from the copy and path alone', [A, B].every((m) => eq(hand.openDownload(e.body, hand.download(e.copies, m.did), { seed: m.seed }), e.key)));
    ok('the hand-written tree gives the root the library put in the body, and the same path for each person', hex(hand.mth(e.copies.map(hand.copyLeaf))) === hex(hand.unb64u(e.body.root)) && (await Promise.all(e.copies.map((c) => ep.copyFor(e.body, e.copies, c.to)))).every((d, i) => kd.canonicalJson(d) === kd.canonicalJson(hand.download(e.copies, e.copies[i].to))));
    const byHand = hand.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, key: e.key, members: [me(A), me(B)] });
    ok('an epoch made by the hand-written implementation is well formed, its copies are the ones it commits to, and it opens in the library', ep.epochError(byHand.body) === null && (await ep.copiesError(byHand.body, byHand.copies)) === null && eq((await openAs({ body: byHand.body, copies: byHand.copies }, B)).key, e.key));
    ok('the size of a copy: 1120 bytes of key exchange and 48 of key', hand.unb64u(e.copies[0].kem).length === 1120 && hand.unb64u(e.copies[0].key).length === 48);

    // a second epoch with history, chain made by the library, opened by hand, and one made by hand opened by the library
    const e2 = await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: true, previousKey: e.key, recipients: [A.recipient, B.recipient] });
    ok('makeEpoch with history on carries a chain that the hand-written implementation opens to the key before', e2.body.chain !== undefined && eq(hand.openChain(e2.body, e2.key), e.key));
    const handChain = hand.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: true, key: e2.key, previousKey: e.key, members: [me(A)] });
    ok('a chain made by the hand-written implementation opens in the library', eq(await ep.openChain(handChain.body, e2.key), e.key));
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
    const k1 = (await openAs(e1, A)).key, k1b = (await openAs(e1, B)).key;
    ok('both founders open the same key', eq(k1, e1.key) && eq(k1b, e1.key));
    const old = await ep.sealBody(k1, ctxOf(A, 1), enc.encode('said in epoch one'));
    // C is added: ratchet; only C has a copy
    const e2 = await ep.makeEpoch({ space: sp, epoch: 2, prev: evId('e1'), reason: 'add', history: false, previousKey: k1, recipients: [C.recipient] });
    ok('an add makes a copy for the person added alone', sealedToOf(e2).join() === C.did && e2.body.chain === undefined && e2.copies.length === 1);
    const k2c = (await openAs(e2, C)).key, k2a = await openAs(e2, A, { previousKey: k1 }), k2b = await openAs(e2, B, { previousKey: k1b });
    ok('the new member and the two who were already in all hold the same K(2)', eq(k2c, e2.key) && eq(k2a.key, e2.key) && eq(k2b.key, e2.key) && k2a.how === 'ratcheted' && !eq(k2c, k1));
    ok('without the key before it, a member who was already in is told so, not given a wrong key', (await throwsCode(() => openAs(e2, A))) === 'need-previous');
    ok('history off: the new member cannot read what was said in epoch 1 (the key they hold does not open it)', (await throwsCode(() => ep.openBody(old, k2c, ctxOf(A, 1)))) === 'damaged');
    ok('history off: nothing in the add event opens the key before it', (await throwsCode(() => ep.openChain(e2.body, k2c))) === 'no-chain');
    const posted = await ep.sealBody(k2c, ctxOf(C, 2), enc.encode('hello from C'));
    ok('and a member who was already in reads what the new member said', eq(await ep.openBody(posted, k2a.key, ctxOf(C, 2)), enc.encode('hello from C')));
    // B is removed: fresh key for A and C
    const e3 = await ep.makeEpoch({ space: sp, epoch: 3, prev: evId('e2'), reason: 'remove', history: false, recipients: [A.recipient, C.recipient] });
    ok('a removal makes copies for everybody who remains and not for the one who left', sealedToOf(e3).join() === [A.did, C.did].sort().join());
    ok('the one who left is refused when asking for the new key, even holding the key before it', (await throwsCode(() => openAs(e3, B, { previousKey: k2b.key }))) === 'not-for-me');
    ok('the key a removal makes is not what the one who left could work out from the key they hold', !eq(await ep.ratchetKey(k2b.key, sp, 3), e3.key) && !eq(e3.key, k2b.key));
    const k3 = (await openAs(e3, A)).key;
    ok('what is said after the removal does not open with the key the one who left holds', (await throwsCode(() => ep.openBody(null, k2b.key, ctxOf(A, 3)))) === 'shape' && (await throwsCode(async () => ep.openBody(await ep.sealBody(k3, ctxOf(A, 3), enc.encode('secret')), k2b.key, ctxOf(A, 3)))) === 'damaged');
    ok('a key from the other epoch is reported as the wrong epoch when the caller says which epoch it holds', (await throwsCode(async () => ep.openBody(await ep.sealBody(k3, ctxOf(A, 3), enc.encode('x')), k2b.key, { space: sp, author: A.did, epoch: 2 }))) === 'wrong-epoch');
    // the same person added again later: ratchet from the fresh key, and still cannot read what they missed
    const e4 = await ep.makeEpoch({ space: sp, epoch: 4, prev: evId('e3'), reason: 'add', history: false, previousKey: k3, recipients: [B.recipient] });
    const k4b = (await openAs(e4, B)).key;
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
    const k4 = (await openAs(e4, D)).key, k3 = await ep.openChain(e4.body, k4), k2 = await ep.openChain(e3.body, k3), k1 = await ep.openChain(e2.body, k2);
    ok('a member added later, holding one copy, walks the chain back to every earlier key', eq(k3, e3.key) && eq(k2, e2.key) && eq(k1, e1.key));
    ok('and so reads what was said in the first epoch', eq(await ep.openBody(b1, k1, { space: sp, epoch: 1, author: A.did }), enc.encode('first')));
    ok('the chain does not run forwards: the key before does not give the key after', !eq(await ep.ratchetKey(k1, sp, 2), e3.key) && (await throwsCode(() => ep.openChain(e3.body, k1))) === 'damaged');
    ok('a chain opened with a key that is not the epoch\'s is damaged', (await throwsCode(() => ep.openChain(e4.body, ep.newKey()))) === 'damaged');
    ok('an epoch with no chain says so', (await throwsCode(() => ep.openChain(e1.body, e1.key))) === 'no-chain');
    ok('a chain altered by one bit does not open', (await throwsCode(() => ep.openChain(Object.assign({}, e4.body, { chain: flipb(e4.body.chain, 5) }), k4))) === 'damaged');
  });

  // ================================================================ what a copy is bound to, and what a download is checked against
  await section('what a copy is bound to', async () => {
    const e = await ep.makeEpoch({ space: sp, epoch: 3, prev: evId('x'), reason: 'remove', history: true, previousKey: ep.newKey(), recipients: [A.recipient, B.recipient, C.recipient, D.recipient] });
    const tos = sealedToOf(e);
    const run = (body, m, o) => throwsCode(async () => ep.openEpoch(body, m.ctx, Object.assign({ sealedTo: tos, download: await ep.copyFor(e.body, e.copies, m.did) }, o)));
    ok('the untouched epoch opens for all four', (await Promise.all([A, B, C, D].map((m) => openAs(e, m)))).every((r) => eq(r.key, e.key)));
    for (const [name, f] of [
      ['the reason', (c) => { c.reason = 'rekey'; }], ['the history flag', (c) => { c.history = false; delete c.chain; }], ['the epoch number', (c) => { c.epoch = 4; }],
      ['the epoch it follows', (c) => { c.prev = evId('y'); }], ['the space', (c) => { c.space = 'cx-other'; }],
    ]) {
      const c = clone(e.body); f(c);
      ok('a copy does not open if ' + name + ' is changed after sealing (what it is bound to)', ep.epochError(c) === null && (await run(c, A)) === 'damaged', String(await run(c, A)));
    }
    {
      // the copy is bound to the list of people it was made for: the same copies under a body that names another list (same size) do not open
      // only the LAST person is replaced, by a name that sorts after the rest, so the first person's place, copy and path are exactly as before
      const first = [A, B, C, D].find((m) => m.did === tos[0]), others = tos.slice(0, 3).concat([tos[3].slice(0, -1) + 'z']);
      const forged = Object.assign(clone(e.body), { members: { count: 4, hash: await ep.membersHash(others) } });
      const forgedRun = () => ep.openEpoch(forged, first.ctx, { sealedTo: others, download: dlFirst });
      const dlFirst = await ep.copyFor(e.body, e.copies, first.did);
      ok('the list of the forged body is well formed, in order, and differs from the real one in one name', ep.epochError(forged) === null && others.join() !== tos.join() && others.slice().sort().join() === others.join());
      ok('the same copies under a body that names one other person do not open, though the path still leads to the root (the copy is bound to the whole list)', (await throwsCode(forgedRun)) === 'damaged');
    }
    const outsider = await mkMember(fakeDid(99));
    ok('a person who is not among those listed, in an epoch that is not an add, is "not for me"', (await throwsCode(() => ep.openEpoch(e.body, outsider.ctx, { sealedTo: tos }))) === 'not-for-me');
    ok('no list of people given is an input error', (await throwsCode(async () => ep.openEpoch(e.body, A.ctx, { download: await ep.copyFor(e.body, e.copies, A.did) }))) === 'input');
    ok('a list with somebody missing is "bad members"', (await run(e.body, A, { sealedTo: tos.filter((d) => d !== D.did) })) === 'bad-members');
    ok('a list with somebody else in the place of one is "bad members"', (await run(e.body, A, { sealedTo: tos.map((d) => (d === D.did ? fakeDid(78) : d)).sort() })) === 'bad-members');
    ok('a list in another order is "bad members"', (await run(e.body, A, { sealedTo: tos.slice().reverse() })) === 'bad-members');
    ok('a list that names somebody twice is "bad members"', (await run(e.body, A, { sealedTo: [tos[0], tos[0], tos[1], tos[2]] })) === 'bad-members');
    ok('a list that is not a list is "input"', (await run(e.body, A, { sealedTo: 'x' })) === 'input');
    ok('a person who is listed, with no copy given, is told a copy is needed', (await throwsCode(() => ep.openEpoch(e.body, A.ctx, { sealedTo: tos }))) === 'need-copy');
    const dlOf = (m) => ep.copyFor(e.body, e.copies, m.did);
    const bad = async (name, mut, who) => { const m = who || A, d = clone(await dlOf(m)); mut(d, m); ok(name, (await run(e.body, m, { download: d })) === 'bad-path', String(await run(e.body, m, { download: d }))); };
    await bad('a copy altered in one bit is refused (it no longer leads to the root)', (d) => { d.copy.key = flipb(d.copy.key, 3); });
    await bad('a key-exchange part altered in one bit is refused', (d) => { d.copy.kem = flipb(d.copy.kem, 500); });
    await bad('a path with one hash altered is refused', (d) => { d.path[0] = flipb(d.path[0], 0); });
    await bad('a path one hash short is refused', (d) => { d.path.pop(); });
    await bad('a path one hash long is refused', (d) => { d.path.push(d.path[0]); });
    await bad('a path with an extra hash at the start is refused', (d) => { d.path.unshift(d.path[0]); });
    await bad('a path in the wrong order is refused', (d) => { d.path.reverse(); });
    await bad('a copy given for another place is refused', (d) => { d.index = 3; });
    await bad('a place given as a negative number is refused', (d) => { d.index = -1; });
    ok('somebody else\'s copy with their own path is refused', (await run(e.body, A, { download: await dlOf(B) })) === 'bad-path');
    ok('a copy for this person with another person\'s place and path is refused', (await run(e.body, A, { download: Object.assign({}, await dlOf(B), { copy: (await dlOf(A)).copy }) })) === 'bad-path');
    ok('a dishonest author\'s epoch, whose root is built over a copy for somebody else sitting in this person\'s place, is refused (the path verifies; the copy is not for this person)', await (async () => {
      const at = tos.indexOf(A.did), swapped = clone(e.copies); swapped[at] = clone(swapped[(at + 1) % swapped.length]);
      const leaves = swapped.map(hand.copyLeaf), forged = Object.assign(clone(e.body), { root: hand.b64u(hand.mth(leaves)) });
      const dl = { copy: swapped[at], index: at, path: hand.auditPath(at, leaves).map(hand.b64u) };
      return hand.verify9162(leaves[at], at, swapped.length, dl.path.map(hand.unb64u), hand.unb64u(forged.root)) && (await throwsCode(() => ep.openEpoch(forged, A.ctx, { sealedTo: tos, download: dl }))) === 'bad-path';
    })());
    ok('a root altered in the body is refused', (await run(Object.assign({}, e.body, { root: flipb(e.body.root, 0) }), A)) === 'bad-path');
    ok('a download with a member it should not have is refused', (await run(e.body, A, { download: Object.assign(clone(await dlOf(A)), { extra: 1 }) })) === 'bad-path');
    ok('a download with no path is refused', (await run(e.body, A, { download: { copy: (await dlOf(A)).copy, index: 0 } })) === 'bad-path');
    ok('a version this identity never published is reported as unknown', (await throwsCode(async () => ep.openEpoch(e.body, Object.assign({}, A.ctx, { state: { encryptionHistory: [] } }), await optsFor(e, A)))) === 'unknown-version');
    ok('a device whose account secret is another one finds the published key is not its own', (await throwsCode(async () => ep.openEpoch(e.body, Object.assign({}, A.ctx, { accountSecretKey: await secretFrom(newRawSecret()) }), await optsFor(e, A)))) === 'key-mismatch');
    ok('a copy sealed to a key the person never published (another key under their name) does not open for them', await (async () => {
      const wrong = await mkMember(A.did), made = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [wrong.recipient] });
      return (await throwsCode(async () => openAs(made, A))) === 'damaged';
    })());
    ok('a key-exchange part whose X25519 half is the low-order point is "damaged", not a crash (the path is built for the altered copy)', await (async () => {
      const c = clone(e.copies), at = c.findIndex((x) => x.to === A.did), k = hand.unb64u(c[at].kem); k.fill(0, 1088); c[at].kem = hand.b64u(k);
      // a host that took in these altered copies would hold a root for them; here the root is rebuilt so that only the copy's contents are at fault
      const b2 = Object.assign(clone(e.body), { root: hand.b64u(hand.mth(c.map(hand.copyLeaf))) });
      return (await throwsCode(async () => ep.openEpoch(b2, A.ctx, { sealedTo: tos, download: await ep.copyFor(b2, c, A.did) }))) === 'damaged';
    })());
  });

  // ================================================================ groups whose size is not a power of two (the shape of the tree depends on it)
  await section('odd sizes', async () => {
    for (const n of [1, 3, 5, 6, 7, 9, 13]) {
      const dids = Array.from({ length: n }, (_, i) => fakeDid(3000 + i)), made = await ep.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: false, recipients: dids.map((d) => ({ did: d, encryption: A.entry })) });
      const tos = sealedToOf(made);
      let allOk = true, handOk = true;
      for (let i = 0; i < n; i++) {
        const dl = await ep.copyFor(made.body, made.copies, tos[i]);
        allOk = allOk && dl.index === i && kd.canonicalJson(dl) === kd.canonicalJson(hand.download(made.copies, tos[i]));
        handOk = handOk && hand.verify9162(hand.copyLeaf(dl.copy), dl.index, n, dl.path.map(hand.unb64u), hand.unb64u(made.body.root));
      }
      ok('a group of ' + n + ': every member\'s copy and path equal the hand-written ones and verify by the RFC 9162 steps', allOk && handOk);
      const last = { did: tos[n - 1], ctx: { accountSecretKey: A.secret, did: tos[n - 1], state: { encryptionHistory: [A.entry] } } };
      ok('a group of ' + n + ': the LAST member opens their copy from the copy and its path (the part of the tree that is not full)', await safe(async () => eq((await ep.openEpoch(made.body, last.ctx, { sealedTo: tos, download: await ep.copyFor(made.body, made.copies, last.did) })).key, made.key)));
    }
  });

  // ================================================================ a member with more than one published key version
  await section('a member with more than one key version', async () => {
    const raw = newRawSecret(), secret = await secretFrom(raw), k1 = await mk.entryFor(secret, 1), k2 = await mk.entryFor(secret, 2), did = fakeDid(9);
    const ctx = { accountSecretKey: secret, did, state: { encryptionHistory: [k1, k2] } }, who = { did, ctx };
    for (const entry of [k2, k1]) {
      const made = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did, encryption: entry }] });
      ok('sealed to key version ' + entry.version + ' the copy names that version, opens on the device and by the hand-written implementation', made.copies[0].ver === entry.version && (await safe(async () => eq((await openAs(made, who)).key, made.key))) && eq(hand.openCopy(made.body, made.copies[0], { seed: hand.mailSeed(raw, entry.version) }), made.key));
    }
    const made2 = await ep.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did, encryption: k2 }] });
    ok('a copy naming version 2 does not open if the log published only version 1', (await throwsCode(async () => ep.openEpoch(made2.body, Object.assign({}, ctx, { state: { encryptionHistory: [k1] } }), await optsFor(made2, who)))) === 'unknown-version');
  });

  // ================================================================ sealed bodies: what they are bound to
  await section('sealed bodies', async () => {
    const A_ = A, B_ = B;
    const key = ep.newKey(), cx = { space: sp, epoch: 7, author: A_.did }, msg = enc.encode('a message');
    const sb = await ep.sealBody(key, cx, msg);
    const opens = async (b, k, c) => { try { return eq(await ep.openBody(b, k, c), msg); } catch (e) { return false; } };
    ok('a body opens with the right key, space and author', await opens(sb, key, cx));
    ok('an empty body round-trips', eq(await ep.openBody(await ep.sealBody(key, cx, new Uint8Array(0)), key, cx), new Uint8Array(0)));
    const big = new Uint8Array(crypto_.randomBytes(ep.MAX_BODY_PLAINTEXT));
    ok('the largest allowed body round-trips', eq(await ep.openBody(await ep.sealBody(key, cx, big), key, cx), big));
    ok('one byte more is refused when sealing', (await throwsCode(() => ep.sealBody(key, cx, new Uint8Array(ep.MAX_BODY_PLAINTEXT + 1)))) === 'too-big');
    ok('another key does not open it', !(await opens(sb, ep.newKey(), cx)) && (await throwsCode(() => ep.openBody(sb, ep.newKey(), cx))) === 'damaged');
    ok('lifted into another space it does not open', (await throwsCode(() => ep.openBody(sb, key, Object.assign({}, cx, { space: 'cx-other' })))) === 'damaged');
    ok('put under another author\'s name it does not open', (await throwsCode(() => ep.openBody(sb, key, Object.assign({}, cx, { author: B_.did })))) === 'damaged');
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

  // ================================================================ the shape rules a host checks with no key, and the copies a host receives
  await section('the shape rules', async () => {
    const e = await ep.makeEpoch({ space: sp, epoch: 3, prev: evId('x'), reason: 'remove', history: true, previousKey: ep.newKey(), recipients: [A.recipient, B.recipient, C.recipient] });
    const good = e.body, bad = (name, f) => { const c = clone(good); f(c); ok('an epoch ' + name + ' is refused by the shape check', typeof ep.epochError(c) === 'string', String(ep.epochError(c))); };
    ok('a good epoch passes the shape check, also when the place it is being added at is stated', ep.epochError(good) === null && ep.epochError(good, { space: sp, epoch: 3, prev: evId('x') }) === null);
    ok('held to another space, another number or another predecessor it is refused', typeof ep.epochError(good, { space: 'cx-z' }) === 'string' && typeof ep.epochError(good, { epoch: 4 }) === 'string' && typeof ep.epochError(good, { prev: evId('z') }) === 'string');
    ok('held to a smaller number of people it is refused', typeof ep.epochError(good, { maxSeals: 2 }) === 'string' && ep.epochError(good, { maxSeals: 3 }) === null);
    for (const x of [null, 'x', [], 5]) ok('an epoch that is ' + JSON.stringify(x) + ' is refused', typeof ep.epochError(x) === 'string');
    bad('with an extra member', (c) => { c.x = 1; }); bad('with the list of copies still in it', (c) => { c.seals = []; }); bad('of another version', (c) => { c.v = 2; }); bad('of another suite', (c) => { c.suite = 'x'; });
    bad('with a space that has a space in it', (c) => { c.space = 'a b'; }); bad('with an empty space', (c) => { c.space = ''; }); bad('with a space of 201 characters', (c) => { c.space = 'a'.repeat(201); });
    bad('numbered 0', (c) => { c.epoch = 0; }); bad('numbered with a fraction', (c) => { c.epoch = 3.5; }); bad('numbered as text', (c) => { c.epoch = '3'; }); bad('numbered past the largest', (c) => { c.epoch = 1000000001; });
    bad('with no predecessor after the first', (c) => { c.prev = null; }); bad('with a predecessor that is not an id', (c) => { c.prev = 'abc'; });
    bad('with no reason', (c) => { delete c.reason; }); bad('with a reason that is not known', (c) => { c.reason = 'merge'; }); bad('made by "create" after the first', (c) => { c.reason = 'create'; });
    bad('with a history flag that is not a flag', (c) => { c.history = 'yes'; });
    bad('with history on and no chain', (c) => { delete c.chain; }); bad('with a chain of the wrong size', (c) => { c.chain = hand.b64u(new Uint8Array(47)); });
    bad('with history off and a chain', (c) => { c.history = false; });
    bad('with no list of people', (c) => { delete c.members; }); bad('with a list of people that is not an object', (c) => { c.members = 3; }); bad('with a list of people that has an extra member', (c) => { c.members.x = 1; });
    bad('made for no one', (c) => { c.members.count = 0; }); bad('made for a fraction of a person', (c) => { c.members.count = 1.5; }); bad('made for a number given as text', (c) => { c.members.count = '3'; });
    bad('made for more people than are allowed', (c) => { c.members.count = ep.MAX_SEALS + 1; });
    bad('with a hash of people of the wrong size', (c) => { c.members.hash = hand.b64u(new Uint8Array(31)); }); bad('with a hash of people that is not base64url', (c) => { c.members.hash = '!'.repeat(43); });
    bad('with no root', (c) => { delete c.root; }); bad('with a root of the wrong size', (c) => { c.root = hand.b64u(new Uint8Array(33)); }); bad('with a root that is a number', (c) => { c.root = 5; });
    bad('numbered 1 that names a predecessor', (c) => { c.epoch = 1; c.reason = 'create'; delete c.chain; });
    ok('a first epoch must be a "create"', ep.epochError((() => { const c = clone(good); c.epoch = 1; c.prev = null; c.reason = 'rekey'; delete c.chain; return c; })()) !== null);
    ok('the largest group is ' + ep.MAX_SEALS + ' and a body for that many passes', ep.MAX_SEALS === 300 && ep.epochError(Object.assign(clone(good), { members: { count: 300, hash: good.members.hash } })) === null);
    ok('openEpoch and openChain refuse a body that is not well formed, before looking at any key', (await throwsCode(() => ep.openEpoch(null, A.ctx, { sealedTo: [] }))) === 'shape' && (await throwsCode(() => ep.openEpoch(Object.assign({}, good, { x: 1 }), A.ctx, { sealedTo: sealedToOf(e) }))) === 'shape'
      && (await throwsCode(() => ep.openChain(Object.assign({}, good, { reason: 'merge' }), e.key))) === 'shape');
    // what a host that receives the copies checks
    const ce = async (name, body, copies) => { let r; try { r = await ep.copiesError(body, copies); } catch (err) { r = null; } ok(name + ' (as an answer, not an error)', typeof r === 'string', String(r)); };
    ok('the copies a body commits to pass the check that a host makes on receiving them', (await ep.copiesError(good, e.copies)) === null);
    await ce('copies with one missing are refused', good, e.copies.slice(1));
    await ce('copies with one more than the body names are refused', good, e.copies.concat([clone(e.copies[0])]));
    ok('and the refusal names the number of copies', /number of copies/.test(await ep.copiesError(good, e.copies.slice(1))) && /number of copies/.test(await ep.copiesError(good, e.copies.concat([clone(e.copies[0])]))));
    await ce('copies that are not a list are refused', good, 'x');
    await ce('copies in another order are refused', good, [e.copies[1], e.copies[0], e.copies[2]]);
    await ce('copies with somebody listed twice are refused', good, [e.copies[0], e.copies[0], e.copies[2]]);
    await ce('a copy for somebody else in the place of one is refused', good, e.copies.map((c, i) => (i === 1 ? Object.assign({}, c, { to: fakeDid(31) }) : c)));
    await ce('a copy altered in one bit is refused (it no longer leads to the root)', good, e.copies.map((c, i) => (i === 0 ? Object.assign({}, c, { key: flipb(c.key, 0) }) : c)));
    await ce('a key-exchange part altered in one bit is refused', good, e.copies.map((c, i) => (i === 2 ? Object.assign({}, c, { kem: flipb(c.kem, 9) }) : c)));
    await ce('a copy with a member it should not have is refused', good, e.copies.map((c, i) => (i === 0 ? Object.assign({}, c, { x: 1 }) : c)));
    await ce('a copy of the wrong size is refused', good, e.copies.map((c, i) => (i === 0 ? Object.assign({}, c, { kem: hand.b64u(new Uint8Array(1119)) }) : c)));
    await ce('a copy sealed to a bad key version is refused', good, e.copies.map((c, i) => (i === 0 ? Object.assign({}, c, { ver: 9 }) : c)));
    await ce('copies checked against a root that is not theirs are refused', Object.assign(clone(good), { root: flipb(good.root, 3) }), e.copies);
    await ce('copies checked against a list of people that is not theirs are refused', Object.assign(clone(good), { members: { count: 3, hash: flipb(good.members.hash, 3) } }), e.copies);
    await ce('copies checked against a body that is not well formed are refused', Object.assign(clone(good), { reason: 'merge' }), e.copies);
    ok('the check of copies runs with the X-Wing file missing, and so does the check of a sealed body', await (async () => {
      const src = fs.readFileSync(path.join(__dirname, '..', 'shell', 'keo-epoch.js'), 'utf8'), mod = { exports: {} };
      new Function('require', 'module', 'globalThis', src)((f) => { if (f === './keo-did.js') return kd; throw new Error('not loaded: ' + f); }, mod, globalThis);
      const lone = mod.exports;
      return lone.epochError(good) === null && (await lone.copiesError(good, e.copies)) === null && (await lone.copyFor(good, e.copies, B.did)).copy.to === B.did && lone.bodyError(await ep.sealBody(ep.newKey(), { space: sp, epoch: 1, author: A.did }, new Uint8Array(1))) === null
        && (await throwsCode(() => lone.makeEpoch({ space: sp, epoch: 1, prev: null, reason: 'create', history: false, recipients: [A.recipient] }))) !== null;
    })());
    // the shape of what a member downloads
    const dl = await ep.copyFor(good, e.copies, B.did), dbad = (name, f) => { const d = clone(dl); f(d); ok('a download ' + name + ' is refused by its shape check', typeof ep.downloadError(d) === 'string', String(ep.downloadError(d))); };
    ok('a good download passes its shape check', ep.downloadError(dl) === null);
    dbad('with an extra member', (d) => { d.x = 1; }); dbad('with no path', (d) => { delete d.path; }); dbad('with a negative place', (d) => { d.index = -1; }); dbad('with a place that is a fraction', (d) => { d.index = 1.5; });
    dbad('with a place past the largest group', (d) => { d.index = 300; }); dbad('with a path that is not a list', (d) => { d.path = 'x'; }); dbad('with a path of 17 hashes', (d) => { d.path = Array.from({ length: 17 }, () => d.path[0] || hand.b64u(new Uint8Array(32))); });
    dbad('with a hash of the wrong size in the path', (d) => { d.path = [hand.b64u(new Uint8Array(31))]; }); dbad('with a copy that is not well formed', (d) => { d.copy.kem = 'AAAA'; });
    ok('a download that is not an object is refused', typeof ep.downloadError(null) === 'string' && typeof ep.downloadError('x') === 'string');
    ok('a download is asked for a person the epoch has no copy for: "not for me"; for copies that do not match the body: "shape"', (await throwsCode(() => ep.copyFor(good, e.copies, fakeDid(33)))) === 'not-for-me' && (await throwsCode(() => ep.copyFor(good, e.copies.slice(1), B.did))) === 'shape');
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
    ok('more people than one epoch may hold (' + (ep.MAX_SEALS + 1) + ')', (await mf({ recipients: Array.from({ length: ep.MAX_SEALS + 1 }, (_, i) => ({ did: fakeDid(100 + i), encryption: A.entry })) })) === 'too-many');
  });

  // ================================================================ the largest epoch (measured here, not assumed)
  await section('the largest epoch', async () => {
    const many = Array.from({ length: ep.MAX_SEALS }, (_, i) => ({ did: fakeDid(1000 + i), encryption: A.entry }));
    many[157] = { did: A.did, encryption: A.entry };
    const t0 = Date.now(), e = await ep.makeEpoch({ space: sp, epoch: 9, prev: evId(8), reason: 'rekey', history: true, previousKey: ep.newKey(), recipients: many }), t1 = Date.now();
    const bodySize = Buffer.byteLength(JSON.stringify(e.body)), copiesSize = Buffer.byteLength(JSON.stringify(e.copies));
    ok('an epoch for the most people allowed (' + ep.MAX_SEALS + ') is well formed and its copies are the ones it commits to', ep.epochError(e.body) === null && e.copies.length === ep.MAX_SEALS && e.body.members.count === ep.MAX_SEALS && (await ep.copiesError(e.body, e.copies)) === null);
    const t2 = Date.now(), dl = await ep.copyFor(e.body, e.copies, A.did), t3 = Date.now(), opened = await ep.openEpoch(e.body, A.ctx, { sealedTo: e.copies.map((c) => c.to), download: dl }), t4 = Date.now();
    ok('and the person somewhere in the middle opens their own copy from the copy and its path', eq(opened.key, e.key) && dl.path.length === Math.ceil(Math.log2(ep.MAX_SEALS)));
    console.log('     measured (one machine, Node ' + process.version + ', one run): for ' + ep.MAX_SEALS + ' people the epoch body is ' + bodySize + ' bytes and the copies kept beside it ' + copiesSize + ' bytes (' + (copiesSize / 1024).toFixed(1) + ' KiB); made in ' + (t1 - t0) + ' ms; a copy and its path (' + Buffer.byteLength(JSON.stringify(dl)) + ' bytes) served in ' + (t3 - t2) + ' ms (the whole list checked and the tree built); opened in ' + (t4 - t3) + ' ms');
    ok('the body does not grow with the group', bodySize < 450, String(bodySize));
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
    const o = await optsFor(e, A);
    await ep2.openEpoch(e.body, A.ctx, o);
    ok('after opening an epoch, the seed, the secret key and the shared secret this file held are all zeros again', held.length >= 3 && held.every(([, b]) => b.every((x) => x === 0)), JSON.stringify(held.map(([n, b]) => [n, b.every((x) => x === 0)])));
    held.length = 0;
    await throwsCode(() => ep2.openEpoch(Object.assign({}, e.body, { reason: 'remove' }), A.ctx, o));
    ok('and the same when the copy does not open', held.length >= 3 && held.every(([, b]) => b.every((x) => x === 0)));
    held.length = 0;
    const made = await ep2.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: false, recipients: [A.recipient, B.recipient] });
    ok('after making an epoch, the shared secrets this file held for each copy are zeros again (and the key it returns is not)', held.length === 2 && held.every(([, b]) => b.every((x) => x === 0)) && made.key.some((x) => x !== 0));
    held.length = 0; randoms.length = 0;
    const codeBad = await throwsCode(() => ep2.makeEpoch({ space: sp, epoch: 2, prev: evId(1), reason: 'rekey', history: false, recipients: [A.recipient, { did: B.did, encryption: Object.assign({}, B.entry, { key: kd.b64u(new Uint8Array(1216).fill(255)) }) }] }));
    const k = randoms.find((a) => a.length === 32);
    ok('when making an epoch fails part way, the new key is overwritten and not left behind', codeBad === 'bad-key' && k && k.every((x) => x === 0) && held.every(([, b]) => b.every((x) => x === 0)), String(codeBad));
  });

  console.log('\n' + passed + ' checks passed' + (failed ? ', ' + failed + ' FAILED' : ''));
})().catch((e) => { console.error(e); process.exitCode = 1; });
