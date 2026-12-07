// Gives the signed-in identity of a test page a name on a host, the way the person does it (the bridge op host.claim and the shell's own question answered by a
// click), because since the shell refuses to make or join a constellation for somebody with no name on any host, every test that makes or joins one needs one.
//
// The name is claimed on a SECOND host (a registrar, started here with the host's own code), never on the host the test is about: a claim asks the
// authenticator once and keeps the certificate for that host, which would change what the tests measure ("the first write to a host asks once", the
// requests the page makes to the host under test). The gate asks only whether the identity holds a name on ANY host, so a different one serves.
// Must not be used to test claiming itself: tests/keo-hostclient-test.js does that.
//
// o = { start (the host's start function), work (a scratch folder), page, frame (the CURRENT world frame), keoCall (frame, op, args), name? }
// Resolves the registrar (the caller closes it, as it closes its other hosts); rejects with a sentence when the claim did not go through.
const path = require('path');
module.exports = async function claimNameElsewhere(o) {
  const R = await o.start({ dataDir: path.join(o.work, 'registrar-' + process.pid + '-' + Date.now()), dev: true, port: 0 });
  try {
    const pending = o.keoCall(o.frame, 'host.claim', { name: o.name || 'tester', host: R.host });
    await o.page.bringToFront();
    await o.page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
    await o.page.click('#keo-confirm button[data-ans="yes"]');
    const r = await pending;
    if (!r.ok) throw new Error('the name was not claimed on the registrar host: ' + r.e);
    return R;
  } catch (e) { try { await R.close(); } catch (e2) { /* nothing to close */ } throw e; }
};
