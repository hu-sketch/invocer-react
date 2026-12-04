/**
 * Put the latest build into the copy of Invoicer Pro that is ALREADY INSTALLED on this
 * Windows PC, without running the installer.
 *
 *   npm run dist:win                    # build (release/win-unpacked + the installer)
 *   npm run update:this-pc              # update the installed app with that build
 *   npm run update:this-pc -- --undo    # go back to what the installer put there
 *
 * Why this exists: Windows 11 "Smart App Control" can block an installer that is not
 * code-signed, and it has no "Run anyway" button. A copy that is already installed keeps
 * working, because Windows goes on trusting program files it has approved once. Two
 * builds made with the same Electron version differ in exactly one file that matters:
 * resources/app.asar (our own code, which Windows does not treat as a program). So this
 * script replaces that one file and leaves the trusted program files alone.
 *
 * It is a convenience for the developer's own PC until the installer is signed. It is
 * not how customers should be updated: see "If Windows blocks the installer" in README.
 *
 * Safety copies it makes:
 *   <program folder>\resources\app.asar.original   what the installer put there (kept)
 *   <program folder>\resources\app.asar.previous   what was there before this run
 *   <data folder>\backups\before-update-<time>.db  the data, before the new version opens it
 *
 * Options:  --undo   --dir "<program folder>"   --data "<data folder>"
 * Works from WSL and from Windows.
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const PRODUCT = pkg.build?.productName || 'Invoicer Pro';
const EXE = `${PRODUCT}.exe`;
const BUILD = path.join(root, 'release', 'win-unpacked');
const KEEP_DB_COPIES = 5;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

const isWindows = process.platform === 'win32';
const SYSTEM32 = isWindows ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32') : '/mnt/c/Windows/System32';
const isWsl = !isWindows && fs.existsSync(path.join(SYSTEM32, 'cmd.exe'));

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

/** A path (Windows style like C:\..., or already local) as this Node process can open it. */
function toLocal(anyPath) {
  if (isWindows || anyPath.startsWith('/')) return anyPath;
  try { return execFileSync('wslpath', ['-u', anyPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return fail(`Could not understand the folder "${anyPath}".`); }
}
/** A path as the user sees it in Windows Explorer. */
function toShown(localPath) {
  if (isWindows) return localPath;
  try { return execFileSync('wslpath', ['-w', localPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return localPath; }
}
/** A Windows folder variable such as LOCALAPPDATA. */
function windowsFolder(name) {
  if (isWindows) return process.env[name];
  const out = execFileSync(path.join(SYSTEM32, 'cmd.exe'), ['/d', '/c', `echo %${name}%`], { cwd: SYSTEM32, encoding: 'utf8' }).trim();
  if (!out || out.includes('%')) fail(`Could not ask Windows for %${name}%. Pass the folder yourself with --dir / --data.`);
  return toLocal(out);
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Version of the app inside an app.asar ("?" if it cannot be read). */
function versionOf(asarFile) {
  try {
    const asar = require('@electron/asar');
    asar.uncacheAll(); // the file at this path may just have been replaced
    return JSON.parse(asar.extractFile(asarFile, 'package.json').toString('utf8')).version || '?';
  } catch { return '?'; }
}

function appIsRunning() {
  try {
    const out = execFileSync(path.join(SYSTEM32, 'tasklist.exe'), ['/FI', `IMAGENAME eq ${EXE}`, '/NH'], { cwd: SYSTEM32, encoding: 'utf8' });
    return out.toLowerCase().includes(EXE.toLowerCase());
  } catch { return false; } // cannot tell: the file copy below fails cleanly if the app has the file open
}

/** Every file of a build except our own code and the main program (which only differs by its version number). */
function programFiles(dir) {
  const out = [];
  (function walk(rel) {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const next = path.join(rel, entry.name);
      if (entry.isDirectory()) walk(next);
      else out.push(next.split(path.sep).join('/'));
    }
  })('');
  return out.filter(f => f !== EXE && f !== 'resources/app.asar').sort();
}

/** Replace a file in one step where possible, so a failure never leaves half a file behind. */
function replaceFile(from, to) {
  const temp = `${to}.new`;
  fs.copyFileSync(from, temp);
  try {
    fs.renameSync(temp, to);
  } catch (e) {
    try { fs.unlinkSync(temp); } catch { /* ignore */ }
    throw e;
  }
}

const stamp = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

// ── Find the installed app ───────────────────────────────────────────────────
if (!isWindows && !isWsl) fail('This command updates the Windows desktop app, so it has to run on the Windows PC (from WSL or from Windows).');

const programDir = option('--dir') ? toLocal(option('--dir')) : path.join(windowsFolder('LOCALAPPDATA'), 'Programs', PRODUCT);
const dataDir = option('--data') ? toLocal(option('--data')) : path.join(windowsFolder('APPDATA'), PRODUCT);
const installed = path.join(programDir, 'resources', 'app.asar');
const original = `${installed}.original`;
const previous = `${installed}.previous`;

if (!fs.existsSync(path.join(programDir, EXE)) || !fs.existsSync(installed)) {
  fail(`${PRODUCT} is not installed in ${toShown(programDir)}.\n` +
    'This command can only update a copy that an installer has already put on this PC.\n' +
    'If it is installed somewhere else, add:  --dir "<that folder>"');
}
if (appIsRunning()) fail(`${PRODUCT} is open. Close it (File → Exit) and run this again.`);

// ── Undo ─────────────────────────────────────────────────────────────────────
if (flag('--undo')) {
  if (!fs.existsSync(original)) fail('Nothing to undo: this copy has not been updated with this command.');
  const from = versionOf(installed);
  replaceFile(original, installed);
  console.log(`\n${PRODUCT} on this PC: ${from} → ${versionOf(installed)} (as the installer left it).`);
  console.log('Your data was not changed by this. Copies taken before each update are in:');
  console.log(`  ${toShown(path.join(dataDir, 'backups'))}\n`);
  process.exit(0);
}

// ── Update ───────────────────────────────────────────────────────────────────
const fresh = path.join(BUILD, 'resources', 'app.asar');
if (!fs.existsSync(fresh)) fail('There is no build yet. Run  npm run dist:win  first.');

// Only our own code may differ. If the program files changed too (for example a newer
// Electron), they would need Windows' approval again, which only an installer can get.
const different = programFiles(BUILD).filter((f) => {
  const there = path.join(programDir, f);
  return !fs.existsSync(there) || fs.statSync(there).size !== fs.statSync(path.join(BUILD, f)).size
    || sha256(there) !== sha256(path.join(BUILD, f));
});
if (different.length) {
  fail(`This build cannot be put in by replacing the app code alone: ${different.length} program file(s) differ from the installed copy\n` +
    `(for example ${different.slice(0, 3).join(', ')}). That happens when Electron was upgraded.\n` +
    'It needs the installer, which means a signed installer on a PC with Smart App Control.');
}

const from = versionOf(installed);
const to = versionOf(fresh);
if (sha256(installed) === sha256(fresh)) {
  console.log(`\n${PRODUCT} on this PC already runs this build (${to}). Nothing to do.\n`);
  process.exit(0);
}

// Safety copies first.
if (!fs.existsSync(original)) fs.copyFileSync(installed, original);
fs.copyFileSync(installed, previous);
let dataCopy = null;
const database = path.join(dataDir, 'invocer.db');
if (fs.existsSync(database)) {
  const backups = path.join(dataDir, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  dataCopy = path.join(backups, `before-update-${stamp(new Date())}.db`);
  fs.copyFileSync(database, dataCopy);
  const old = fs.readdirSync(backups).filter(n => n.startsWith('before-update-') && n.endsWith('.db')).sort().reverse().slice(KEEP_DB_COPIES);
  for (const name of old) { try { fs.unlinkSync(path.join(backups, name)); } catch { /* ignore */ } }
}

try {
  replaceFile(fresh, installed);
} catch (e) {
  fail(`Could not replace the app code (${e.code || e.message}). Is ${PRODUCT} still open? Nothing was changed.`);
}
if (sha256(installed) !== sha256(fresh)) {
  replaceFile(previous, installed);
  fail('The copy did not arrive intact, so the previous version was put back. Please try again.');
}

console.log(`\n${PRODUCT} on this PC: ${from} → ${to}`);
console.log(`  program folder   ${toShown(programDir)}`);
console.log(`  installer's copy ${toShown(original)}`);
if (dataCopy) console.log(`  data before this ${toShown(dataCopy)}`);
console.log(`\nOpen ${PRODUCT} from the Start menu or the desktop as usual.`);
console.log('Windows "Installed apps" keeps showing the version the installer put there; Help → About shows the real one.');
console.log('To go back:  npm run update:this-pc -- --undo\n');
