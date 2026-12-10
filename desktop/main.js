/* Shadows CRM - Windows desktop app.
   The app itself is the live Shadows CRM, so every update that ships to the web app
   arrives here on the next open. This shell only adds: its own window with no browser
   chrome, notifications and microphone permission, external links in the default
   browser, and a friendly screen when there is no internet. */
const { app, BrowserWindow, shell, session, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const APP_URL = 'https://yassin-alrashidi.github.io/shadows-crm/';
const ALLOWED = [
  'https://yassin-alrashidi.github.io/',
  'https://tqvkxqivvmdynvofnjsa.supabase.co/',
  'https://fonts.googleapis.com/',
  'https://fonts.gstatic.com/'
];

let win = null;

function statePath() { return path.join(app.getPath('userData'), 'window.json'); }
function loadState() { try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')); } catch (e) { return {}; } }
function saveState() {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
  try { fs.writeFileSync(statePath(), JSON.stringify({ width: b.width, height: b.height, x: b.x, y: b.y, maximized: win.isMaximized() })); } catch (e) {}
}

function buildMenu() {
  const t = (label, click, accel) => ({ label, accelerator: accel, click });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Shadows CRM',
      submenu: [
        t('Reload', () => win && win.reload(), 'CmdOrCtrl+R'),
        t('Back to dashboard', () => win && win.loadURL(APP_URL), 'CmdOrCtrl+Shift+R'),
        { type: 'separator' },
        t('Zoom in', () => win && win.webContents.setZoomLevel(win.webContents.getZoomLevel() + 0.5), 'CmdOrCtrl+Plus'),
        t('Zoom out', () => win && win.webContents.setZoomLevel(win.webContents.getZoomLevel() - 0.5), 'CmdOrCtrl+-'),
        t('Reset zoom', () => win && win.webContents.setZoomLevel(0), 'CmdOrCtrl+0'),
        { type: 'separator' },
        { role: 'quit', label: 'Close' }
      ]
    },
    {
      label: 'View',
      submenu: [
        t('Toggle developer tools', () => win && win.webContents.toggleDevTools(), 'F12')
      ]
    }
  ]));
}

function createWindow() {
  const s = loadState();
  win = new BrowserWindow({
    width: s.width || 1440,
    height: s.height || 900,
    x: s.x, y: s.y,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#0B0B0D',
    title: 'Shadows CRM',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: false,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  if (s.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', saveState);
  win.loadURL(APP_URL);

  /* links that leave the app open in the normal browser, never inside the window */
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (ALLOWED.some(a => url.startsWith(a))) return;
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });

  /* no internet: a calm screen with a retry, not Chrome's error page */
  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    if (!isMainFrame) return;
    if (code === -3) return; // aborted
    win.loadFile(path.join(__dirname, 'offline.html'));
  });
}

app.whenReady().then(() => {
  /* notifications and the microphone (voice notes) have to be allowed by the shell */
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['notifications', 'media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].includes(permission));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission) => {
    return ['notifications', 'media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].includes(permission);
  });
  buildMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
