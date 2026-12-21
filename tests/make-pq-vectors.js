// Writes tests/vectors/pq.json: known answers for the post-quantum signature layer (shell/keo-pq.js), made by the SECOND, hand-written
// implementation of its written format (tests/pq-byhand.js), from a fixed account secret. Everything is deterministic: signatures are made with no
// extra randomness, so rerunning this gives the same file. tests/keo-pq-test.js opens every object with shell/keo-pq.js.
// Usage: node tests/make-pq-vectors.js
const fs = require('fs');
const path = require('path');
const h = require('./pq-byhand.js');

const hex = (b) => Buffer.from(b).toString('hex');
const secret = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
const out = { note: 'Known answers for shell/keo-pq.js, made by tests/pq-byhand.js from the account secret below. Deterministic; see tests/make-pq-vectors.js.', secretHex: hex(secret) };

const a1 = h.keypair(h.authoritySeed(secret, 1)), a2 = h.keypair(h.authoritySeed(secret, 2));
out.authority = [1, 2].map((v) => { const s = h.authoritySeed(secret, v), k = v === 1 ? a1 : a2; return { version: v, seedHex: hex(s), pkSha256: hex(h.sha(k.pk)), pk: h.b64(k.pk) }; });

const idA = h.b64(h.sha('device a')), idB = h.b64(h.sha('device b'));
const dA = h.keypair(h.deviceSeed(secret, 1, idA)), dB = h.keypair(h.deviceSeed(secret, 1, idB));
out.device = [[idA, dA], [idB, dB]].map(([id, k]) => ({ id, version: 1, seedHex: hex(h.deviceSeed(secret, 1, id)), pkSha256: hex(h.sha(k.pk)), commitment: h.commitment(k.pk) }));

// the exact bytes that are signed, for every purpose, and one signature each for two of them
out.messages = [];
for (const purpose of ['inception', 'set-pq', 'log-head', 'session', 'statement', 'wiki', 'release']) {
  const body = h.sha('body of ' + purpose);
  const m = { purpose, bodyHex: hex(body), messageHex: hex(h.msg(purpose, body)) };
  if (purpose === 'statement' || purpose === 'wiki') m.signature = h.b64(h.sign(purpose, body, a1.sk, true));
  out.messages.push(m);
}

// a small identity: a stand-in inception (the format does not look inside it), a set-pq at version 1, one at version 2, and head attestations
const did = 'did:keo:' + 'y'.repeat(52) + ':' + h.b64(h.sha('inception'));
const inception = { v: 1, type: 'inception', seq: 0, time: '2026-12-20T10:00:00.000Z', state: { note: 'stand-in' } };
const ev1 = h.setEvent(inception, h.setEntry(a1.pk, 1, [{ id: idA, pk: dA.pk }, { id: idB, pk: dB.pk }]), '2026-12-20T10:01:00.000Z');
const sigs1 = h.setSigs(ev1, a1, 1, null, null, true);
const ev2 = h.setEvent(ev1, h.setEntry(a2.pk, 2, [{ id: idA, pk: dA.pk }, { id: idB, pk: dB.pk }]), '2026-12-20T10:02:00.000Z');
const sigs2 = h.setSigs(ev2, a2, 2, a1, 1, true);
out.scenario = {
  did, inception,
  setPq1: { event: ev1, sigs: sigs1, hashHex: hex(h.eventHash(ev1)) },
  setPq2: { event: ev2, sigs: sigs2, hashHex: hex(h.eventHash(ev2)) },
  head0: h.headObj(did, 0, h.eventHash(inception), a1, 1, true),
  head1: h.headObj(did, 1, h.eventHash(ev1), a1, 1, true),
  head2: h.headObj(did, 2, h.eventHash(ev2), a2, 2, true)
};
// a device signature (statement) by device A
{
  const body = h.sha('a statement');
  out.deviceStatement = { bodyHex: hex(body), sig: h.deviceSigObj('statement', body, dA, 1, true) };
}

const file = path.join(__dirname, 'vectors', 'pq.json');
fs.writeFileSync(file, JSON.stringify(out) + '\n');
console.log('wrote ' + path.relative(process.cwd(), file) + ' (' + fs.statSync(file).size + ' bytes)');
