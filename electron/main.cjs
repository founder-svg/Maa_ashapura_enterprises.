const { app, BrowserWindow, shell, Menu } = require('electron');
const path = require('path');

const LIVE_URL = 'https://www.maaashapuraentrprises.online/';
const LOCAL_INDEX = path.join(__dirname, '..', 'dist', 'index.html');
const ICON = path.join(__dirname, '..', 'build', 'icon.ico');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'Maa Ashapura Enterprise CRM',
    icon: ICON,
    autoHideMenuBar: true,
    backgroundColor: '#FDF9F0',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  Menu.setApplicationMenu(null);

  // The CRM stores its data in Supabase, so the live site is the primary
  // entry point. Fall back to the bundled build when the network is offline.
  mainWindow.loadURL(LIVE_URL).catch(() => {
    if (mainWindow) mainWindow.loadFile(LOCAL_INDEX);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.MAE_ELECTRON_SMOKE === '1') {
    mainWindow.webContents.on('did-finish-load', () => {
      console.log('ELECTRON_SMOKE loaded:', mainWindow.webContents.getURL());
      console.log('ELECTRON_SMOKE title:', mainWindow.getTitle());
      setTimeout(() => app.quit(), 1500);
    });
  }

  mainWindow.on('closed', () => { mainWindow = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createWindow);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
