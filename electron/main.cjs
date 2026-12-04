/**
 * Invoicer Pro – desktop shell (Electron).
 *
 * Starts the embedded Express API + built React app on a local port, then
 * shows it in an app window. Data lives in the user's AppData folder:
 *   %APPDATA%\Invoicer Pro\invocer.db      (+ backups\ with a daily copy)
 * so it survives app upgrades and reinstalls. The subscription (free trial,
 * vouchers) is stored inside that database: see backend/license.js.
 *
 * Other devices on the same network (phones, other PCs) can use the app in a
 * browser at http://<this-pc-ip>:<port> — see Help → Connect other devices.
 */
const { app, BrowserWindow, Menu, dialog, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const APP_NAME = 'Invoicer Pro';
const PREFERRED_PORT = 3001;
const MAX_PORT_TRIES = 10;

app.setName(APP_NAME);
// Optional override (portable installs, QA): keep data in a specific folder.
if (process.env.INVOICER_DATA_DIR) app.setPath('userData', path.resolve(process.env.INVOICER_DATA_DIR));
if (process.platform === 'win32') app.setAppUserModelId('in.invoicerpro.desktop');

// Only one copy of the app may run (both would fight over the same database).
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let server = null;
let db = null;
let license = null;
let port = null;

const dataDir = () => app.getPath('userData');
const dbPath = () => path.join(dataDir(), 'invocer.db');
const localUrl = () => `http://127.0.0.1:${port}`;

/** IPv4 addresses other devices on the LAN can use. */
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
    }
  }
  return out;
}

async function startServer() {
  fs.mkdirSync(dataDir(), { recursive: true });
  process.env.DB_PATH = dbPath();
  process.env.INVOICER_SETUP_WIZARD = '1'; // first launch shows "create your business" instead of a default password
  process.env.INVOICER_APP_MODE = 'desktop'; // no marketing landing page inside the app
  const { start } = require('../backend/server.js');

  let lastErr;
  for (let i = 0; i < MAX_PORT_TRIES; i++) {
    try {
      // 0.0.0.0 so phones / other PCs on the shop network can connect.
      const r = await start({ port: PREFERRED_PORT + i, host: '0.0.0.0' });
      server = r.server; db = r.db; license = r.license; port = r.port;
      return;
    } catch (e) {
      lastErr = e;
      if (e.code !== 'EADDRINUSE') throw e;
    }
  }
  throw lastErr;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    title: APP_NAME,
    backgroundColor: '#f5f8fc',
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  // Desktop users go straight to sign-in (the marketing landing page is for the web).
  mainWindow.loadURL(`${localUrl()}/login`);

  // Links that leave the app open in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(localUrl())) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(localUrl())) { e.preventDefault(); shell.openExternal(url); }
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

function showConnectDialog() {
  const ips = lanAddresses();
  const urls = ips.map(ip => `http://${ip}:${port}`);
  const detail = urls.length
    ? `On a phone, tablet or another computer connected to the same Wi-Fi/network, open a browser and go to:\n\n${urls.join('\n')}\n\n` +
      'Keep this app running on this PC while others are using it. If Windows asks about the firewall the first time, allow access on Private networks.'
    : 'This computer is not connected to a network right now. Connect it to your shop Wi-Fi/LAN to let other devices use Invoicer Pro.';
  const buttons = urls.length ? ['Copy address', 'Close'] : ['Close'];
  dialog.showMessageBox(mainWindow, { type: 'info', title: 'Connect other devices', message: 'Use Invoicer Pro on other devices', detail, buttons })
    .then(({ response }) => { if (urls.length && response === 0) clipboard.writeText(urls[0]); });
}

/** Show a page of the app (asks for sign-in first if nobody is signed in). */
function openInApp(route) {
  if (!mainWindow) createWindow();
  else mainWindow.loadURL(localUrl() + route);
}

/** Plan + App ID for the About box, so a shop can read them out when calling the seller. */
function planSummary() {
  const s = license?.status();
  if (!s || s.state === 'setup') return 'Plan: starts when the business is set up';
  const until = new Date(s.expires_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const plan = s.locked ? (s.paid ? 'Subscription ended' : 'Free trial ended')
    : s.state === 'trial' ? `Free trial until ${until}`
    : `${s.plan_label} plan, valid until ${until}`;
  return `Plan: ${plan}\nApp ID: ${s.app_id}`;
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open data folder', click: () => shell.openPath(dataDir()) },
        {
          label: 'Save a backup copy…',
          click: async () => {
            const stamp = new Date().toISOString().slice(0, 10);
            const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
              title: 'Save backup', defaultPath: path.join(app.getPath('documents'), `invoicer-backup-${stamp}.db`),
              filters: [{ name: 'Invoicer Pro backup', extensions: ['db'] }],
            });
            if (canceled || !filePath) return;
            try {
              fs.writeFileSync(filePath, db.exportBytes());
              dialog.showMessageBox(mainWindow, { type: 'info', message: 'Backup saved', detail: filePath });
            } catch (e) {
              dialog.showErrorBox('Backup failed', e.message);
            }
          },
        },
        { label: 'Restore from a backup…', click: () => openInApp('/app/admin/settings') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit', label: 'Exit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Connect other devices (phones, PCs)…', click: showConnectDialog },
        { label: 'Open in web browser', click: () => shell.openExternal(`${localUrl()}/login`) },
        { label: 'Subscription and vouchers…', click: () => openInApp('/app/admin/subscription') },
        { type: 'separator' },
        {
          label: `About ${APP_NAME}`,
          click: () => dialog.showMessageBox(mainWindow, {
            type: 'info', title: `About ${APP_NAME}`, message: `${APP_NAME} ${app.getVersion()}`,
            detail: `Billing, inventory and administration for your business.\n\n${planSummary()}\n\nData folder:\n${dataDir()}`,
          }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  try {
    await startServer();
  } catch (e) {
    dialog.showErrorBox(`${APP_NAME} could not start`,
      `${e.message}\n\nIf another copy of Invoicer Pro is running, close it and try again.\nData folder: ${dataDir()}`);
    app.quit();
    return;
  }
  if (process.env.INVOICER_SNAPSHOT_DIR) {
    try { await require('./snapshot.cjs').runSnapshots(localUrl()); }
    catch (e) { console.error('Snapshot failed:', e); }
    app.quit();
    return;
  }
  buildMenu();
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

// Make sure every change is on disk before the process exits.
app.on('before-quit', () => {
  try { db?.saveNow(); } catch (e) { console.error('Final save failed:', e); }
  try { server?.close(); } catch { /* ignore */ }
});

app.on('window-all-closed', () => app.quit());
