// Builds a release for GitHub: dist/ClearStage-<version>.zip and dist/latest.json.
//   node tools/make-release.js "What's new in this version"
// Then make a GitHub release tagged v<version> and attach BOTH files. Every copy of ClearStage
// reads latest.json from the newest release, downloads the zip and updates itself.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'app', 'package.json'), 'utf8')).version;
const dist = path.join(root, 'dist');
const stage = path.join(dist, 'stage', 'ClearStage');
const zipName = 'ClearStage-' + version + '.zip';
const skip = new Set(['node_modules', 'dist', 'docs', '.git']);

fs.rmSync(path.join(dist, 'stage'), { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
const copy = (from, to) => {
  const st = fs.statSync(from);
  if (st.isDirectory()) { fs.mkdirSync(to, { recursive: true }); for (const n of fs.readdirSync(from)) if (!skip.has(n) && !/^install-(log|errors)/.test(n)) copy(path.join(from, n), path.join(to, n)); }
  else fs.copyFileSync(from, to);
};
for (const n of ['app', 'Install ClearStage.bat', 'Uninstall ClearStage.bat', 'How to use ClearStage.md', 'LICENSE']) copy(path.join(root, n), path.join(stage, n));

const zip = path.join(dist, zipName);
fs.rmSync(zip, { force: true });
if (process.platform === 'win32') execFileSync('tar.exe', ['-a', '-c', '-f', zip, 'ClearStage'], { cwd: path.dirname(stage) });
else execFileSync('zip', ['-r', '-X', '-q', zip, 'ClearStage'], { cwd: path.dirname(stage) });
fs.rmSync(path.join(dist, 'stage'), { recursive: true, force: true });

const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
const notes = process.argv.slice(2).join(' ');
fs.writeFileSync(path.join(dist, 'latest.json'), JSON.stringify({ version, zip: zipName, sha256, notes }, null, 2) + '\n');
console.log('Made dist/' + zipName + ' and dist/latest.json (version ' + version + ').');
console.log('Now create a GitHub release tagged v' + version + ' and attach both files.');
