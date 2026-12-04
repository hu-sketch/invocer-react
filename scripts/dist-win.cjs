/**
 * Build the Windows installer: release/Invoicer-Pro-Setup-<version>.exe
 *   npm run dist:win
 * Works on Windows natively, and on Linux/WSL/macOS without Wine (see build/wine-shim).
 */
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
if (process.platform !== 'win32') {
  process.env.ELECTRON_BUILDER_WINE_TOOLSET_DIR = path.join(root, 'build', 'wine-shim');
}

execSync('npx vite build', { cwd: root, stdio: 'inherit' });

require('electron-builder')
  .build({ targets: require('electron-builder').Platform.WINDOWS.createTarget('nsis', require('electron-builder').Arch.x64) })
  .then((files) => {
    console.log('\nBuilt:');
    for (const f of files.filter(f => f.endsWith('.exe'))) console.log('  ' + path.relative(root, f));
  })
  .catch((e) => { console.error(e); process.exit(1); });
