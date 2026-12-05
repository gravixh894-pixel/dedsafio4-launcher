const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Client } = require('minecraft-launcher-core');

const config = require('./config/launcher.json');
const { ensureJava } = require('./lib/java');
const { ensureFabric } = require('./lib/fabric');
const { setupUpdater } = require('./lib/updater');
const { loginMicrosoft, getAuthorization, getMinecraftToken } = require('./lib/auth');
const skins = require('./lib/skins');
const { createAccountsClient, seal: sealLjj, unseal: unsealLjj } = require('./lib/accounts');

const isMac = process.platform === 'darwin';
const GAME_DIR = path.join(app.getPath('appData'), config.gameFolderName);
// Mods del evento: viajan dentro del launcher y son la única carpeta de mods
// que ve Minecraft. La carpeta mods normal del jugador no se usa.
const MODPACK_DIR = app.isPackaged ? path.join(process.resourcesPath, 'modpack') : path.join(__dirname, 'modpack');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
const library = new skins.SkinLibrary(path.join(app.getPath('userData'), 'skins'));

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
  skinId: null,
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
  // Los tokens (Microsoft y LJJ Accounts) nunca salen del proceso principal.
  const { refresh, ...account } = s.account || {};
  const ljj = s.ljj && s.ljj.username ? { username: s.ljj.username, loggedIn: !!s.ljj.token } : null;
  return { ...s, account, ljj };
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
    trafficLightPosition: { x: 18, y: 21 },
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
      if (process.env.LAUNCHER_JS) {
        // Solo para pruebas: ejecuta un script en la interfaz antes de la captura.
        await new Promise((r) => setTimeout(r, 1500));
        await win.webContents.executeJavaScript(process.env.LAUNCHER_JS).catch((e) => console.log('JS error', e));
      }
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
  delete safe.ljj;
  if (safe.account) {
    // Desde la interfaz solo se puede fijar el nombre sin premium. Con una
    // sesión de LJJ Accounts el nombre queda atado a esa cuenta.
    const ljjName = current.ljj && current.ljj.token ? current.ljj.username : null;
    safe.account = safe.account.type === 'offline'
      ? { type: 'offline', name: ljjName || String(safe.account.name || '').slice(0, 16) }
      : current.account;
  }
  return publicSettings(saveSettings(safe));
});

ipcMain.handle('auth:microsoft', async () => {
  const account = await loginMicrosoft();
  return publicSettings(saveSettings({ account }));
});

ipcMain.handle('auth:logout', () => publicSettings(saveSettings({ account: { type: 'offline', name: '' } })));

// ---------- LJJ Accounts ----------
const ljj = createAccountsClient(config.accountsUrl);
const LJJ_REQUIRED = '[LJJ] ';

function saveLjjSession(result) {
  return publicSettings(saveSettings({
    ljj: { username: result.username, token: sealLjj(result.token) },
    account: { type: 'offline', name: result.username },
  }));
}

ipcMain.handle('ljj:check', async (_e, username) => {
  if (!ljj.enabled) return { registered: false, disabled: true };
  return ljj.check(String(username || ''));
});
ipcMain.handle('ljj:register', async (_e, { username, email, password }) => saveLjjSession(
  await ljj.register(String(username || '').trim(), String(email || '').trim(), String(password || ''))
));
ipcMain.handle('ljj:login', async (_e, { login, password }) => saveLjjSession(
  await ljj.login(String(login || '').trim(), String(password || ''))
));
// Al abrir el launcher: comprueba que la sesión guardada siga valiendo (la
// cuenta pudo borrarse o cerrarse desde el panel) y de paso renueva la IP.
ipcMain.handle('ljj:refresh', async () => {
  const s = loadSettings();
  const token = s.ljj && unsealLjj(s.ljj.token);
  if (!ljj.enabled || !token) return publicSettings(s);
  try {
    const res = await ljj.session(token);
    const patch = { ljj: { username: res.username, token: s.ljj.token } };
    if (s.account.type !== 'microsoft') patch.account = { type: 'offline', name: res.username };
    return publicSettings(saveSettings(patch));
  } catch (err) {
    if (err.status === 401) return publicSettings(saveSettings({ ljj: { username: s.ljj.username, token: null } }));
    return publicSettings(s); // sin internet: se deja como estaba
  }
});
ipcMain.handle('ljj:logout', async () => {
  const s = loadSettings();
  const token = s.ljj && unsealLjj(s.ljj.token);
  if (token) await ljj.logout(token);
  return publicSettings(saveSettings({ ljj: null }));
});

// Antes de jugar sin premium: hace falta una sesión de LJJ Accounts, y se
// renueva para que quede guardada la IP actual del jugador.
async function ensureLjjSession(settings) {
  if (!ljj.enabled || settings.account.type === 'microsoft') return settings;
  const token = settings.ljj && unsealLjj(settings.ljj.token);
  if (!token) throw new Error(LJJ_REQUIRED + 'Inicia sesión en LJJ Accounts para jugar.');
  try {
    const res = await ljj.session(token);
    return saveSettings({ ljj: { username: res.username, token: settings.ljj.token }, account: { type: 'offline', name: res.username } });
  } catch (err) {
    if (err.status === 401) {
      saveSettings({ ljj: { username: settings.ljj.username, token: null } });
      throw new Error(LJJ_REQUIRED + err.message);
    }
    throw err;
  }
}

// ---------- Skins ----------
ipcMain.handle('skins:list', () => ({ skins: library.list(), current: loadSettings().skinId }));

ipcMain.handle('skins:import', async (_e, req) => {
  let buf, name, model = 'classic';
  if (req.source === 'file') {
    const pick = await dialog.showOpenDialog(win, {
      title: 'Elige tu skin',
      filters: [{ name: 'Skin de Minecraft', extensions: ['png'] }],
      properties: ['openFile'],
    });
    if (pick.canceled || !pick.filePaths[0]) return null;
    buf = fs.readFileSync(pick.filePaths[0]);
    name = path.basename(pick.filePaths[0], path.extname(pick.filePaths[0]));
  } else if (req.source === 'bytes') {
    buf = Buffer.from(req.data);
    name = String(req.name || 'Skin').replace(/\.png$/i, '');
  } else if (req.source === 'url') {
    ({ buf, name } = await skins.fromUrl(String(req.value || '')));
  } else if (req.source === 'player') {
    ({ buf, name, model } = await skins.fromPlayer(req.value));
  } else {
    throw new Error('Origen desconocido');
  }
  return library.add(buf, name, req.model || model);
});

ipcMain.handle('skins:delete', (_e, id) => {
  library.remove(id);
  const s = loadSettings();
  if (s.skinId === id) saveSettings({ skinId: null });
  return true;
});

ipcMain.handle('skins:apply', async (_e, { id, model }) => {
  const entry = library.get(id);
  if (!entry) throw new Error('Esa skin ya no está en la biblioteca.');
  library.setModel(id, model);
  const settings = saveSettings({ skinId: id });
  const file = library.file(id);
  if (settings.account.type === 'microsoft') {
    const { token, refreshed } = await getMinecraftToken(settings.account);
    saveSettings({ account: refreshed });
    await skins.uploadPremium(token, file, model);
    return { mode: 'premium' };
  }
  skins.applyOffline(GAME_DIR, settings.account.name, file);
  return { mode: 'offline' };
});

ipcMain.handle('open:folder', (_e, which) => {
  const target = { game: GAME_DIR, screenshots: path.join(GAME_DIR, 'screenshots'), logs: path.join(GAME_DIR, 'logs') }[which];
  if (!target) return;
  fs.mkdirSync(target, { recursive: true });
  return shell.openPath(target);
});

ipcMain.on('window:control', (_e, action) => {
  if (!win) return;
  if (action === 'minimize') win.minimize();
  if (action === 'maximize') (win.isMaximized() ? win.unmaximize() : win.maximize());
  if (action === 'close') win.close();
  if (action === 'reload') {
    // Recarga la interfaz y vuelve a buscar actualizaciones.
    win.webContents.once('did-finish-load', () => setTimeout(() => updater.check(), 1500));
    win.webContents.reload();
  }
});

ipcMain.handle('game:launch', async () => {
  if (running) throw new Error('El juego ya está abierto.');
  running = true;
  try {
    fs.mkdirSync(GAME_DIR, { recursive: true });

    report({ stage: 'auth', text: 'Verificando cuenta…', percent: 0 });
    const settings = await ensureLjjSession(loadSettings());
    const { user, refreshed } = await getAuthorization(settings.account);
    saveSettings({ account: refreshed });

    const javaPath = await ensureJava(path.join(GAME_DIR, 'runtime'), report);
    const custom = await ensureFabric(GAME_DIR, config.minecraftVersion, config.fabricLoader, report);

    // Skin sin premium: se copia con el nombre actual (CustomSkinLoader viene en el modpack).
    if (settings.account.type !== 'microsoft' && settings.skinId && library.get(settings.skinId)) {
      try {
        skins.applyOffline(GAME_DIR, settings.account.name, library.file(settings.skinId));
      } catch (err) {
        send('log', `[Skins] ${err.message}`);
      }
    }

    // Si el launcher viene sin mods, Fabric apunta a una carpeta vacía propia,
    // así tampoco se cargan mods puestos a mano en la carpeta normal.
    let modsFolder = MODPACK_DIR;
    const hasMods = fs.existsSync(MODPACK_DIR) && fs.readdirSync(MODPACK_DIR).some((f) => f.endsWith('.jar'));
    if (!hasMods) {
      modsFolder = path.join(GAME_DIR, '.sin-mods');
      fs.mkdirSync(modsFolder, { recursive: true });
    }

    const launcher = new Client();
    const opts = {
      root: GAME_DIR,
      javaPath,
      authorization: user,
      version: { number: config.minecraftVersion, type: 'release', custom },
      memory: { max: `${settings.ramGb}G`, min: '1G' },
      window: settings.fullscreen ? { fullscreen: true } : { width: settings.width, height: settings.height },
      customArgs: [
        `-Dfabric.modsFolder=${modsFolder}`,
        ...(settings.jvmArgs ? settings.jvmArgs.split(/\s+/).filter(Boolean) : []),
      ],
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

// ---------- Actualizaciones ----------
const updater = setupUpdater({ send, repo: config.updateRepo });
ipcMain.handle('update:start', () => updater.start());
ipcMain.handle('update:check', () => updater.check());

// ---------- Ciclo de vida ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(() => {
    createWindow();
    win.webContents.once('did-finish-load', () => setTimeout(() => updater.check(), 2500));
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('window-all-closed', () => { if (!isMac || !running) app.quit(); });
}
