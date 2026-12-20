// AvmaDrive desktop shell. Serves the existing web app from app://avma/ (stable origin, so IndexedDB data persists)
// and grants the file-system permission so folders stay connected without re-confirming every session.
const { app, BrowserWindow, protocol, net, session, shell, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..', 'web');
const ORIGIN = 'app://avma';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }
]);

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600,
    backgroundColor: '#0f172a', autoHideMenuBar: true,
    icon: path.join(ROOT, 'assets', 'icons', 'icon-512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  win.maximize();
  win.loadURL(ORIGIN + '/index.html');
  // External links (e.g. map credits) open in the default browser, not inside the app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  // app://avma/<path> -> file inside the app folder (no path escape)
  protocol.handle('app', (req) => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/' || p === '') p = '/index.html';
    const full = path.normalize(path.join(ROOT, p));
    if (!full.startsWith(ROOT + path.sep)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(full).toString());
  });

  // Persistent folder access: allow the File System Access permission for our own origin
  const allowed = new Set(['fileSystem', 'clipboard-sanitized-write', 'fullscreen', 'media', 'persistent-storage', 'unlimited-storage']);
  const ses = session.defaultSession;
  ses.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && (origin || '').startsWith(ORIGIN));
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(allowed.has(permission) && wc.getURL().startsWith(ORIGIN)));

  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
