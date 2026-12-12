// Builds shell/keo-callclient.js and shell/keo-callworker.js: the call relay's browser client (keo-server's sfu/client/keo-sfu-client.mjs with the media library it
// uses) and the worker that seals and opens the frames of a call (sfu/client/keo-frame-worker.mjs), each as ONE plain script, so the shell page can load them
// under its script policy ('self' only) with no module system, no npm package at build time and no network. Run by hand when the copy is to be refreshed; the build
// (build.js) only copies the two files, so a package build needs none of this.
// Usage: node extension/vendor-call.js --sfu <the keo-server sfu folder> [--esbuild <folder of the esbuild npm package>]
// Nothing in the sfu folder is changed: it is only read (its node_modules holds the media library and esbuild). The versions and the licence text of every library that
// ended up in the client are read from the packages themselves (esbuild's own list of what it included) and written into the first lines of the file.
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
function opt(name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; }
const sfu = opt('--sfu') && path.resolve(opt('--sfu'));
if (!sfu) { console.error('usage: node extension/vendor-call.js --sfu <keo-server sfu folder> [--esbuild <esbuild package folder>]'); process.exit(1); }
const esbuildDir = path.resolve(opt('--esbuild') || path.join(sfu, 'node_modules', 'esbuild'));
const esbuild = require(esbuildDir);
const version = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
const esbuildVersion = version(esbuildDir);

const readText = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const SHELL = path.join(__dirname, '..', 'shell');

// The packages esbuild really put in the bundle (from its metafile), with their licence texts.
function libraries(metafile) {
  const found = new Map();
  for (const input of Object.keys(metafile.inputs)) {
    const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input.replace(/\\/g, '/'));
    if (!m) continue;
    const dir = path.join(sfu, input.replace(/\\/g, '/').slice(0, input.replace(/\\/g, '/').indexOf('node_modules/' + m[1]) + ('node_modules/' + m[1]).length));
    if (!found.has(m[1])) found.set(m[1], dir);
  }
  return [...found].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([name, dir]) => {
    const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
    return { name, version: pj.version, license: pj.license, text: file ? readText(file).trim() : null };
  });
}
const star = (t) => t.split('\n').map((l) => ' * ' + l).join('\n').replace(/\*\//g, '* /');

function make(entry, out, globalName, what, wanted) {
  const r = esbuild.buildSync({
    stdin: { contents: entry, resolveDir: path.join(sfu, 'client'), sourcefile: 'keo-call-entry.js' },
    bundle: true, minify: true, format: 'iife', globalName: globalName || undefined, platform: 'browser', target: 'es2022', legalComments: 'none', metafile: true, write: false,
    absWorkingDir: sfu
  });
  const libs = libraries(r.metafile);
  const banner = '/*! ' + path.basename(out) + ': ' + what + '\n' +
    ' * Made by extension/vendor-call.js with esbuild ' + esbuildVersion + ' (iife, minified' + (globalName ? ', global ' + globalName : '') + ') from the keo-server sfu/client files named in the entry.\n' +
    ' * Libraries inside, with their licence texts; shell/THIRD-PARTY-NOTICES.md describes the file.\n *\n' +
    (libs.length ? libs.map((l) => ' * ---- ' + l.name + ' ' + l.version + ' (' + l.license + ') ----\n' + (l.text ? star(l.text) : ' * (no licence file in the package)') + '\n').join(' *\n') : ' * (none: only keo-server code)\n') + ' */\n';
  const text = banner + r.outputFiles[0].text;
  for (const w of wanted || []) if (!libs.some((l) => l.name === w)) throw new Error(out + ' does not hold ' + w + ': the bundle is not what was expected.');
  fs.writeFileSync(out, text);
  console.log(path.basename(out) + ': ' + text.length + ' bytes, libraries: ' + (libs.map((l) => l.name + ' ' + l.version + ' ' + l.license).join(', ') || 'none'));
}

make("export { joinCall, RelayError } from './keo-sfu-client.mjs';", path.join(SHELL, 'keo-callclient.js'), 'keoRelayClient',
  'the call relay\'s browser client (keo-server sfu/client/keo-sfu-client.mjs, keo-lastn.mjs) with the media library mediasoup-client.', ['mediasoup-client']);
make("import './keo-frame-worker.mjs';", path.join(SHELL, 'keo-callworker.js'), null,
  'the worker that seals and opens the frames of a call (keo-server sfu/client/keo-frame-worker.mjs, keo-frame-crypto.mjs). No library inside.', []);
