// A NAMED check, shared by the headed browser tests that make an identity with the shell's own create and then rely on the session it ends with
// (keo-intro, keo-popup-status, keo-p2p, keo-card, keo-peer-dialog; keo-gate, keo-identity and keo-cardsync have the same check written inline).
// Why: counting prompts cannot tell a session certificate the passkey signed from one it did not. An identity with quantum-safe keys is refused by a peer, a card check
// and a host on the inception's own certificate ("the delegation is one that no passkey signed"), so a create that stops short (a certificate signed without its
// post-quantum half, a third prompt that never ran, a card with no post-quantum signature) used to show up in these tests only as a connection that did not form or a
// crash much later. This check says it at the place it happens, by name, with what was found.
//   checkSession(check, label, page)   `check` is the test's own check(name, ok, detail); `page` is the shell page of the device that just made the identity.
// With keys: the certificate carries no `via`, has cert.pq and the passkey's assertion, and a card made at once (with the device's post-quantum signature, the way the
// shell's own card is) verifies. Without keys: the certificate is the inception's own, and the card verifies.
async function sessionFacts(page) {
  return page.evaluate(async () => {
    const keys = !!(await window.keoIdentity.pqState()).hasKeys;
    const proof = await window.keoIdentity.deviceProof(), c = proof.cert;
    const h = window.keoHello.cardBuild(proof, { helpers: [{ kind: 'ws', host: '203.0.113.9', port: 47431 }], seq: 1 });
    const bytes = window.keoHello.signedBytes(h);
    const sig = await window.keoIdentity.signWithDevice(bytes, proof.did);
    const pq = await window.keoIdentity.devicePq(bytes, proof.did, 'statement');
    const card = pq ? { hello: h, sig, pq } : { hello: h, sig };
    const v = await window.keoHello.verifyCard(card, { did: proof.did, audience: location.origin });
    return { keys, via: c.via === undefined ? null : c.via, hasPq: !!c.pq, hasAssertion: !!c.assertion, cardPq: !!pq, cardOk: !!v && v.ok === true, cardWhy: v && v.error };
  });
}
async function checkSession(check, label, page) {
  let f;
  try { f = await sessionFacts(page); } catch (e) { check('setup: ' + label + '\'s first session can be read and a card made from it', false, String(e && e.message || e).slice(0, 300)); return null; }
  const good = f.keys ? (f.via === null && f.hasPq && f.hasAssertion && f.cardPq) : f.via === 'inception';
  check('setup: ' + label + '\'s first session ' + (f.keys ? 'was signed by the passkey (cert.pq inside, the passkey\'s assertion, not an inception certificate)' : 'is the inception\'s own certificate (no quantum-safe keys)') + ', and a card made at once verifies',
    good && f.cardOk === true, f);
  return f;
}
module.exports = { checkSession, sessionFacts };
