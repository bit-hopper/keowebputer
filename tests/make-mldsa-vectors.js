// Writes tests/vectors/mldsa44-acvp.json: a SMALL subset of NIST's published ML-DSA-44 known-answer vectors (the ACVP server's
// gen-val files, a public work of the US government), so that tests/keo-pq-test.js can check the vendored library (shell/keo-pqsig.js)
// against the standard with nothing downloaded. The subset is chosen by size (the shortest messages) and by kind, so it is small:
//   keyGen: the first five tests, kept as the seed and the SHA-256 of the public and the secret key (the keys are re-made and compared by digest)
//   sigGen: external interface, pure ML-DSA, two deterministic and two with the test's own randomness (`rnd`), complete
//   sigVer: external interface, pure ML-DSA, the shortest message of each kind of failure the file holds and one valid signature, complete
// The FULL files (100 checks for ML-DSA-44) are run by `node tests/keo-pq-test.js --acvp <folder>`.
// Usage: node tests/make-mldsa-vectors.js <folder holding ML-DSA-keyGen-FIPS204, ML-DSA-sigGen-FIPS204 and ML-DSA-sigVer-FIPS204> [<upstream commit sha>]
//   (each of those folders holds the file internalProjection.json, from the usnistgov ACVP-Server repository, path gen-val/json-files/<name>/)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dir = process.argv[2], commit = process.argv[3] || null;
if (!dir) { console.error('usage: node tests/make-mldsa-vectors.js <ACVP folder> [<upstream commit sha>]'); process.exit(1); }
const load = (name) => JSON.parse(fs.readFileSync(path.join(dir, name, 'internalProjection.json'), 'utf8'));
const sha = (hex) => crypto.createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');
const group44 = (j, pure) => j.testGroups.filter((g) => g.parameterSet === 'ML-DSA-44' && (!pure || (g.signatureInterface === 'external' && g.preHash === 'pure')));

const out = { note: 'A subset of the NIST ACVP ML-DSA-44 (FIPS 204) known-answer vectors, made by tests/make-mldsa-vectors.js. Hex strings.', source: 'https://github.com/usnistgov/ACVP-Server/tree/master/gen-val/json-files (ML-DSA-keyGen-FIPS204, ML-DSA-sigGen-FIPS204, ML-DSA-sigVer-FIPS204, internalProjection.json)', upstreamCommit: commit };

out.keyGen = [];
for (const g of group44(load('ML-DSA-keyGen-FIPS204'))) for (const t of g.tests.slice(0, 5)) out.keyGen.push({ tcId: t.tcId, seed: t.seed, pkSha256: sha(t.pk), skSha256: sha(t.sk) });

out.sigGen = [];
{
  const tests = [];
  for (const g of group44(load('ML-DSA-sigGen-FIPS204'), true)) for (const t of g.tests) tests.push({ deterministic: g.deterministic, t });
  for (const det of [true, false]) {
    tests.filter((x) => x.deterministic === det).sort((a, b) => a.t.message.length - b.t.message.length).slice(0, 2)
      .forEach(({ t }) => out.sigGen.push({ tcId: t.tcId, deterministic: det, message: t.message, context: t.context || '', rnd: det ? null : t.rnd, pk: t.pk, sk: t.sk, signature: t.signature }));
  }
}

out.sigVer = [];
{
  const tests = [];
  for (const g of group44(load('ML-DSA-sigVer-FIPS204'), true)) for (const t of g.tests) tests.push(t);
  const bySize = (a, b) => a.message.length - b.message.length;
  const reasons = [...new Set(tests.filter((t) => !t.testPassed).map((t) => t.reason))].sort();
  const picks = [];
  for (const r of reasons) picks.push(tests.filter((t) => !t.testPassed && t.reason === r).sort(bySize)[0]);
  picks.push(...tests.filter((t) => t.testPassed).sort(bySize).slice(0, 1));
  for (const t of picks) out.sigVer.push({ tcId: t.tcId, testPassed: t.testPassed, reason: t.reason || null, message: t.message, context: t.context || '', pk: t.pk, signature: t.signature });
}

const file = path.join(__dirname, 'vectors', 'mldsa44-acvp.json');
fs.writeFileSync(file, JSON.stringify(out) + '\n');
console.log('wrote ' + path.relative(process.cwd(), file) + ' (' + fs.statSync(file).size + ' bytes): keyGen ' + out.keyGen.length + ', sigGen ' + out.sigGen.length + ', sigVer ' + out.sigVer.length);
