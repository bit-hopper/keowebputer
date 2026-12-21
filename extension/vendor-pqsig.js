// Builds shell/keo-pqsig.js: one plain script that holds the ML-DSA-44 signature scheme (FIPS 204) from the
// npm package @noble/post-quantum and the two small libraries it is built on (@noble/curves, @noble/hashes), so the shell can make and check
// post-quantum signatures with no module system, no npm package at build time and no network. Same method as vendor-mlkem.js, which makes the X-Wing copy. Run by hand when the copy is to be refreshed; the build itself
// (build.js) only copies the file this produced, so a package build needs none of this.
// Usage: node extension/vendor-pqsig.js --pq <folder of the @noble/post-quantum npm package> --esbuild <folder of the esbuild npm package>
// The package's own node_modules (or a parent's) must hold @noble/curves and @noble/hashes, which is how npm lays it out. Nothing is installed or
// changed in either folder: they are only read. Which packages and versions went in is read from the bundler's own list of inputs and each
// package.json, and written into the file's first lines together with their licence texts (all three are MIT licensed: the notice must travel).
// If the esbuild package's own binary is not the one for this machine, set ESBUILD_BINARY_PATH to a binary whose hash was checked.
//
// What goes in is ONE thing: the `ml_dsa44` object (keygen, getPublicKey, sign, verify, lengths), exposed as keoPqsig.mldsa44.
// Nothing else of the package is exported, and the bundler leaves out what nothing reaches.
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
function opt(name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; }
const pqDir = opt('--pq') && path.resolve(opt('--pq')), esbuildDir = opt('--esbuild') && path.resolve(opt('--esbuild'));
if (!pqDir || !esbuildDir) { console.error('usage: node extension/vendor-pqsig.js --pq <@noble/post-quantum package folder> --esbuild <esbuild package folder>'); process.exit(1); }

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const esbuild = require(esbuildDir);
const esbuildVersion = readJson(path.join(esbuildDir, 'package.json')).version;

const entry = path.join(pqDir, 'ml-dsa.js').replace(/\\/g, '/');
const result = esbuild.buildSync({
  stdin: { contents: 'import { ml_dsa44 } from ' + JSON.stringify(entry) + '; export const mldsa44 = ml_dsa44;', resolveDir: pqDir, sourcefile: 'keo-pqsig-entry.js' },
  bundle: true, minify: true, format: 'iife', globalName: 'keoPqsig', platform: 'browser', target: 'es2020', legalComments: 'none', write: false, metafile: true,
  footer: { js: 'if (typeof module === "object" && module.exports) module.exports = keoPqsig;' }
});
if (result.errors.length) { console.error(result.errors); process.exit(1); }

// the packages that actually went in, found by walking up from each input file to its package.json
const pkgs = {};
for (const f of Object.keys(result.metafile.inputs)) {
  if (f === 'keo-pqsig-entry.js') continue;
  let d = path.dirname(path.resolve(f.startsWith('<') ? pqDir : f));
  if (!path.isAbsolute(f)) d = path.dirname(path.resolve(process.cwd(), f));
  for (; ; d = path.dirname(d)) {
    const pj = path.join(d, 'package.json');
    if (fs.existsSync(pj)) { const j = readJson(pj); if (j.name) { pkgs[j.name] = { dir: d, version: j.version }; break; } }
    if (path.dirname(d) === d) throw new Error('no package.json above ' + f);
  }
}
const names = Object.keys(pkgs).sort();
if (!names.includes('@noble/post-quantum') || !names.includes('@noble/hashes') || !names.includes('@noble/curves')) throw new Error('unexpected set of packages in the bundle: ' + names.join(', '));
const licence = (dir) => fs.readFileSync(path.join(dir, fs.existsSync(path.join(dir, 'LICENSE')) ? 'LICENSE' : 'LICENSE.md'), 'utf8').trim();
const banner = '/*! keo-pqsig.js: a built copy of the ML-DSA-44 signature scheme (FIPS 204) from ' + names.map((n) => n + ' ' + pkgs[n].version).join(', ') + '.\n' +
  ' * The code is theirs, unchanged apart from being bundled into one script and cut down to what the one export reaches.\n' +
  ' * Made by extension/vendor-pqsig.js with esbuild ' + esbuildVersion + ' (iife, minified, global keoPqsig with one member, mldsa44; a require() of this file returns the same object).\n' +
  ' * NOT independently audited upstream (their own README says so), and plain JavaScript: no promise of constant-time execution. See shell/THIRD-PARTY-NOTICES.md.\n' +
  ' * Licence texts follow.\n' +
  names.map((n) => ' *\n * ---- ' + n + ' ----\n' + licence(pkgs[n].dir).split('\n').map((l) => ' * ' + l).join('\n')).join('\n') + '\n */';
const text = banner + '\n' + result.outputFiles[0].text;
const out = path.join(__dirname, '..', 'shell', 'keo-pqsig.js');
fs.writeFileSync(out, text);
console.log('wrote ' + path.relative(process.cwd(), out) + ' (' + Buffer.byteLength(text) + ' bytes): ' + names.map((n) => n + ' ' + pkgs[n].version).join(', ') + ', esbuild ' + esbuildVersion);
