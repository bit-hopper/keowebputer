// Rebuild the extension into the folder the browser has loaded, then say what is in it. Usage: npm run dev:ext [-- <folder>]
// The folder is research/build-latest (gitignored) unless one is named or $KEO_EXT_DIR is set. The build is the one build.js makes,
// so it takes shell/ and world/ as they are in the working tree and kernel/ as the snapshot holds it; it is never a release.
// Afterwards reload the extension on the browser's extensions page and refresh the tab. The line it prints (built at, kernel commit)
// is how to tell, on the extensions page or in keo-build.json, that the reload took the new build.
// Not for: anything that must be a release (extension/build.js --version), or a folder the build did not make (build.js refuses it).
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || process.env.KEO_EXT_DIR || path.join(ROOT, 'research', 'build-latest'));

const r = spawnSync(process.execPath, [path.join(__dirname, 'build.js'), OUT], { stdio: 'inherit' });
if (r.status !== 0) { console.error('the build failed (exit ' + r.status + '): ' + OUT + ' is not a finished package'); process.exit(r.status || 1); }

const info = JSON.parse(fs.readFileSync(path.join(OUT, 'keo-build.json'), 'utf8'));

// What the package holds that no commit does: the working-tree files of shell/ and world/ go in unchanged, so a dirty tree means this
// build cannot be named by a commit. Only reported; a failing git is said, not read as "clean".
const g = spawnSync('git', ['status', '--short', '--', 'shell', 'world', 'extension', 'kernel'], { cwd: ROOT, encoding: 'utf8' });
let tree;
if (g.status !== 0) tree = 'git status failed, so uncommitted changes are unknown';
else if (g.stdout.trim()) tree = 'UNCOMMITTED changes in the package (' + g.stdout.trim().split('\n').length + ' paths): ' + g.stdout.trim().split('\n').slice(0, 5).map((l) => l.trim()).join(', ');
else tree = 'shell, world, extension and kernel match the last commit';

console.log('\nbuilt ' + info.builtAt + ' | kernel ' + info.kernel.commit.slice(0, 7) + ' | id ' + info.extensionId);
console.log(tree);
console.log('into ' + OUT + '\nnext: reload the extension in the browser, then refresh the tab');
