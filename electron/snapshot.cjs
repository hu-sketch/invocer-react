/**
 * QA snapshot mode (only active when INVOICER_SNAPSHOT_DIR is set).
 * Renders pages in a hidden window and saves PNGs, then quits:
 *
 *   INVOICER_DATA_DIR=<scratch dir>  INVOICER_SNAPSHOT_DIR=<out dir>
 *   INVOICER_SNAPSHOT_LOGIN=user:password   (optional – capture signed-in pages)
 *   INVOICER_SNAPSHOT_ROUTES=/login,/app,...  (optional)
 */
const { BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULT_ROUTES = ['/login'];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function waitForIdle(win, timeoutMs = 8000) {
  const start = Date.now();
  // Wait until no spinners remain (data loaded) and fonts are ready.
  while (Date.now() - start < timeoutMs) {
    const busy = await win.webContents.executeJavaScript(
      "document.readyState !== 'complete' || !!document.querySelector('.spinner, .lp-spinner')", true);
    if (!busy) break;
    await sleep(150);
  }
  await win.webContents.executeJavaScript('document.fonts ? document.fonts.ready.then(() => true) : true', true);
  await sleep(500);
}

async function runSnapshots(baseUrl) {
  const outDir = process.env.INVOICER_SNAPSHOT_DIR;
  fs.mkdirSync(outDir, { recursive: true });
  const routes = (process.env.INVOICER_SNAPSHOT_ROUTES || '').split(',').map(s => s.trim()).filter(Boolean);
  const theme = process.env.INVOICER_SNAPSHOT_THEME || 'light';

  const win = new BrowserWindow({
    width: 1440, height: 900, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const log = [];
  win.webContents.on('console-message', (e) => {
    if (e.level === 'warning' || e.level === 'error') log.push(`[console ${e.level}] ${e.message}`);
  });

  await win.loadURL(`${baseUrl}/login`);
  await win.webContents.executeJavaScript(`localStorage.setItem('theme', ${JSON.stringify(theme)}); true`);

  const login = process.env.INVOICER_SNAPSHOT_LOGIN;
  if (login) {
    const [username, password] = login.split(':');
    const ok = await win.webContents.executeJavaScript(`
      fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(${JSON.stringify({ username, password })}) })
        .then(r => r.json()).then(d => { if (d.token) localStorage.setItem('invoicer_token', d.token); return !!d.token; })`, true);
    log.push(`login ${username}: ${ok}`);
  }

  for (const route of routes.length ? routes : DEFAULT_ROUTES) {
    await win.loadURL(baseUrl + route);
    await waitForIdle(win);
    // Capture the full scrollable page height (capped) instead of just the viewport.
    const h = await win.webContents.executeJavaScript('Math.min(document.documentElement.scrollHeight, 2600)', true);
    win.setContentSize(1440, Math.max(900, h));
    await sleep(400);
    const img = await win.webContents.capturePage();
    const name = (route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root') + '.png';
    fs.writeFileSync(path.join(outDir, name), img.toPNG());
    win.setContentSize(1440, 900);
    log.push(`captured ${route} -> ${name}`);
  }
  fs.writeFileSync(path.join(outDir, 'snapshot-log.txt'), log.join('\n') + '\n');
  win.destroy();
}

module.exports = { runSnapshots };
