const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Client } = require('minecraft-launcher-core');

const config = require('./config/launcher.json');
const { ensureJava } = require('./lib/java');
const { ensureFabric } = require('./lib/fabric');
const { syncModpack, listMods, toggleMod } = require('./lib/modpack');
const { loginMicrosoft, getAuthorization } = require('./lib/auth');

const isMac = process.platform === 'darwin';
const GAME_DIR = path.join(app.getPath('appData'), config.gameFolderName);
const MODS_DIR = path.join(GAME_DIR, 'mods');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');

let win = null;
let running = false;

// ---------- Ajustes ----------
const totalRamGb = Math.floor(os.totalmem() / 1024 ** 3);
const defaults = {
  ramGb: Math.min(config.defaultRamGb, Math.max(2, totalRamGb - 2)),
  account: { type: 'offline', name: '' },
  autoJoin: true,
  closeOnLaunch: false,
  width: 1280,
  height: 720,
  fullscreen: false,
  jvmArgs: '',
};

function loadSettings() {
  try { return { ...defaults, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; }
  catch { return { ...defaults }; }
}
function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}
function publicSettings(s) {
  // El token de Microsoft nunca sale del proceso principal.
  const { refresh, ...account } = s.account || {};
  return { ...s, account };
}

// ---------- Ventana ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1240,
    height: 780,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#0d0907',
    title: `${config.name} Launcher`,
    icon: path.join(__dirname, 'build', 'icon.png'),
    frame: isMac,
    titleBarStyle: isMac ? 'hiddenInset' : undefined,
    trafficLightPosition: { x: 16, y: 16 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Modo de captura para revisar el diseño: LAUNCHER_SNAPSHOT=archivo.png npm start
  if (process.env.LAUNCHER_SNAPSHOT) {
    win.webContents.once('did-finish-load', async () => {
      if (process.env.LAUNCHER_PAGE) {
        await win.webContents.executeJavaScript(`document.querySelector('[data-page="${process.env.LAUNCHER_PAGE}"]').click()`);
      }
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.LAUNCHER_SNAPSHOT, img.toPNG());
        app.quit();
      }, 2500);
    });
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
const report = (p) => send('status', p);

// ---------- IPC ----------
ipcMain.handle('app:info', () => ({
  config,
  platform: process.platform,
  version: app.getVersion(),
  gameDir: GAME_DIR,
  totalRamGb,
  settings: publicSettings(loadSettings()),
}));

ipcMain.handle('settings:save', (_e, patch) => {
  const current = loadSettings();
  const safe = { ...patch };
  if (safe.account) {
    // Desde la interfaz solo se puede fijar el nombre sin premium.
    safe.account = safe.account.type === 'offline'
      ? { type: 'offline', name: String(safe.account.name || '').slice(0, 16) }
      : current.account;
  }
  return publicSettings(saveSettings(safe));
});

ipcMain.handle('auth:microsoft', async () => {
  const account = await loginMicrosoft();
  return publicSettings(saveSettings({ account }));
});

ipcMain.handle('auth:logout', () => publicSettings(saveSettings({ account: { type: 'offline', name: '' } })));

ipcMain.handle('mods:list', () => listMods(MODS_DIR));
ipcMain.handle('mods:toggle', (_e, file) => {
  if (path.basename(file) !== file) throw new Error('Nombre de archivo inválido');
  toggleMod(MODS_DIR, file);
  return listMods(MODS_DIR);
});

ipcMain.handle('open:folder', (_e, which) => {
  const target = { game: GAME_DIR, mods: MODS_DIR, screenshots: path.join(GAME_DIR, 'screenshots'), logs: path.join(GAME_DIR, 'logs') }[which];
  if (!target) return;
  fs.mkdirSync(target, { recursive: true });
  return shell.openPath(target);
});

ipcMain.on('window:control', (_e, action) => {
  if (!win) return;
  if (action === 'minimize') win.minimize();
  if (action === 'maximize') (win.isMaximized() ? win.unmaximize() : win.maximize());
  if (action === 'close') win.close();
});

ipcMain.handle('game:launch', async () => {
  if (running) throw new Error('El juego ya está abierto.');
  running = true;
  try {
    const settings = loadSettings();
    fs.mkdirSync(GAME_DIR, { recursive: true });

    report({ stage: 'auth', text: 'Verificando cuenta…', percent: 0 });
    const { user, refreshed } = await getAuthorization(settings.account);
    saveSettings({ account: refreshed });

    const javaPath = await ensureJava(path.join(GAME_DIR, 'runtime'), report);
    const custom = await ensureFabric(GAME_DIR, config.minecraftVersion, config.fabricLoader, report);
    await syncModpack(config.modpackManifestUrl, MODS_DIR, report);

    const launcher = new Client();
    const opts = {
      root: GAME_DIR,
      javaPath,
      authorization: user,
      version: { number: config.minecraftVersion, type: 'release', custom },
      memory: { max: `${settings.ramGb}G`, min: '1G' },
      window: settings.fullscreen ? { fullscreen: true } : { width: settings.width, height: settings.height },
      customArgs: settings.jvmArgs ? settings.jvmArgs.split(/\s+/).filter(Boolean) : [],
      overrides: { maxSockets: 8 },
    };
    if (settings.autoJoin && config.serverAddress) {
      opts.quickPlay = { type: 'multiplayer', identifier: config.serverAddress };
    }

    launcher.on('progress', (e) => {
      const label = { assets: 'Descargando recursos', natives: 'Preparando nativos', classes: 'Descargando librerías' }[e.type] || 'Descargando';
      report({ stage: 'minecraft', text: `${label}…`, percent: e.total ? (e.task / e.total) * 100 : 0 });
    });
    launcher.on('debug', (m) => send('log', m));
    launcher.on('data', (m) => {
      send('log', m);
      if (/Setting user:|Backend library|LWJGL/.test(m)) report({ stage: 'running', text: '¡Dedsafio en marcha!', percent: 100 });
    });
    launcher.on('close', (code) => {
      running = false;
      send('game:closed', code);
      if (win && !win.isDestroyed()) { win.show(); win.focus(); }
    });

    report({ stage: 'minecraft', text: `Verificando Minecraft ${config.minecraftVersion}…`, percent: 0 });
    const proc = await launcher.launch(opts);
    if (!proc) throw new Error('Minecraft no pudo iniciar. Revisa el registro.');
    report({ stage: 'running', text: 'Abriendo Minecraft…', percent: 100 });
    if (settings.closeOnLaunch) win.hide();
    return true;
  } catch (err) {
    running = false;
    throw err;
  }
});

// ---------- Ciclo de vida ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('window-all-closed', () => { if (!isMac || !running) app.quit(); });
}
