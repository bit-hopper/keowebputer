// Writes tests/vectors/epoch.json: known answers for shell/keo-epoch.js, made by the hand-written implementation in tests/epoch-byhand.js from
// inputs that are fixed in this file (labels hashed into secrets, so nothing here is random and the file can be remade byte for byte).
// tests/keo-epoch-test.js checks the library against the file AND checks that the hand-written implementation still reproduces it, so a change
// to either one alone is caught. Run it again only to change the format on purpose, and say so in the commit.
// Usage: node tests/make-epoch-vectors.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const h = require('./epoch-byhand.js');

const sha = (s, alg) => crypto.createHash(alg || 'sha256').update(s).digest();
const hex = (b) => Buffer.from(b).toString('hex');
const secretOf = (name) => new Uint8Array(sha('keo epoch vector account secret ' + name));
const did = (c, d) => 'did:keo:' + c.repeat(52) + ':' + d.repeat(43);
const people = { A: did('y', 'A'), B: did('b', 'B'), C: did('n', 'C') };
const member = (name) => { const seed = h.mailSeed(secretOf(name), 1); return { did: people[name], ver: 1, seed, publicKey: h.xw.keygen(seed).publicKey }; };
const M = { A: member('A'), B: member('B'), C: member('C') };
const withSeed = (name) => Object.assign({ eseed: new Uint8Array(sha('keo epoch vector encapsulation ' + people[name], 'sha512')) }, M[name]);
const key = (name) => new Uint8Array(sha('keo epoch vector group key ' + name));
const evId = (name) => h.b64u(sha('keo epoch vector event id ' + name));
const space = 'cx-room-1';

const K1 = key('one'), K3 = key('three'), K2 = h.ratchet(K1, space, 2);
const e1 = h.makeEpoch({ space, epoch: 1, prev: null, reason: 'create', history: true, key: K1, members: [withSeed('A'), withSeed('B')] });
const e2 = h.makeEpoch({ space, epoch: 2, prev: evId('epoch 1'), reason: 'add', history: false, key: K2, members: [withSeed('C')] });
const e3 = h.makeEpoch({ space, epoch: 3, prev: evId('epoch 2'), reason: 'remove', history: true, key: K3, previousKey: K2, members: [withSeed('A'), withSeed('C')] });
// what each person sealed to would fetch: their copy and the path (made by the hand-written tree)
const downloads = (e) => Object.fromEntries(e.copies.map((c) => [c.to, h.download(e.copies, c.to)]));
const sealedTo = (e) => e.copies.map((c) => c.to);
const salt = new Uint8Array(sha('keo epoch vector body salt')).slice(0, 16);
const plain = new TextEncoder().encode('Meet at the library at six.');
const body = h.sealBody(K3, space, 3, people.A, plain, salt);

const out = {
  about: 'Known answers for shell/keo-epoch.js, made by tests/epoch-byhand.js from fixed inputs by tests/make-epoch-vectors.js. Not made by the library. The three epochs differ in their history flag only so that both branches have a known answer; a real space keeps the one setting it was made with.',
  space,
  people: Object.fromEntries(Object.keys(M).map((n) => [n, { did: people[n], accountSecret: hex(secretOf(n)), mailKeyVersion: 1 }])),
  ratchet: { from: hex(K1), epoch: 2, space, to: hex(K2) },
  epochs: [
    { name: 'create (history on), for A and B', key: hex(K1), body: e1.body, copies: e1.copies, sealedTo: sealedTo(e1), downloads: downloads(e1) },
    { name: 'add C by ratchet (history off): only C has a copy', key: hex(K2), previousKey: hex(K1), body: e2.body, copies: e2.copies, sealedTo: sealedTo(e2), downloads: downloads(e2) },
    { name: 'remove B (history on): fresh key for A and C, with the chain to the key before', key: hex(K3), previousKey: hex(K2), body: e3.body, copies: e3.copies, sealedTo: sealedTo(e3), downloads: downloads(e3) },
  ],
  sealedBody: { key: hex(K3), space, epoch: 3, author: people.A, plaintext: hex(plain), body },
};
const file = path.join(__dirname, 'vectors', 'epoch.json');
fs.writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
console.log('wrote ' + file + ' (' + fs.statSync(file).size + ' bytes)');
