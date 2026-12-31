const { app, BrowserWindow, ipcMain, shell, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Los datos del jugador (sesión, skins, ajustes) siguen en la carpeta de
// siempre aunque el launcher haya cambiado de nombre.
app.setPath('userData', path.join(app.getPath('appData'), 'Dedsafio 4 Launcher'));

const config = require('./config/launcher.json');
// Lo pesado (Minecraft, Java, cuentas Microsoft) se carga cuando se usa por
// primera vez, no al abrir el launcher.
const ensureJava = (...a) => require('./lib/java').ensureJava(...a);
const ensureFabric = (...a) => require('./lib/fabric').ensureFabric(...a);
const { setupUpdater } = require('./lib/updater');
const loginMicrosoft = (...a) => require('./lib/auth').loginMicrosoft(...a);
const getAuthorization = (...a) => require('./lib/auth').getAuthorization(...a);
const getMinecraftToken = (...a) => require('./lib/auth').getMinecraftToken(...a);
const skins = require('./lib/skins');
const { createAccountsClient, seal: sealLjj, unseal: unsealLjj } = require('./lib/accounts');
const pingServer = (...a) => require('./lib/serverping').pingServer(...a);
const remote = require('./lib/remote');
const checkSystem = (...a) => require('./lib/system').checkSystem(...a);
// Estado de Discord: "Jugando LJJ Client" en el launcher y "Jugando Peaksafio 1" en el juego.
const presence = require('./lib/discord').createPresence({ ...(config.discord || {}), log: (m) => console.log(m) });

const isMac = process.platform === 'darwin';
// Carpeta del juego en AppData (".peaksafio"). Si el jugador todavía tiene la
// vieja (".dedsafio4"), se renombra al abrir el launcher para no volver a bajar
// nada. Si no se puede (por ejemplo, Minecraft abierto), se sigue usando la vieja
// y se intenta otra vez la próxima vez.
function resolveGameDir() {
  const base = app.getPath('appData');
  const target = path.join(base, config.gameFolderName);
  if (fs.existsSync(target)) return target;
  const old = (config.oldGameFolderNames || [])
    .map((n) => path.join(base, n))
    .find((d) => d !== target && fs.existsSync(d));
  if (!old) return target;
  try { fs.renameSync(old, target); return target; }
  catch (err) { console.log(`[Juego] No se pudo renombrar ${old}: ${err.message}`); return old; }
}
const GAME_DIR = resolveGameDir();
// Mods del evento: se descargan aparte (lib/mods.js) a una carpeta propia, que
// es la única que ve Minecraft. La carpeta mods normal del jugador no se usa.
// Va escondida (oculta + de sistema en Windows, oculta en Mac) con un nombre sin
// sentido para que nadie la encuentre en AppData. Solo los organizadores la abren
// desde Ajustes. El launcher igual revisa cada mod al darle a JUGAR.
const MODS_DIR = path.join(GAME_DIR, '.r7k2');
const OLD_MODS_DIRS = [path.join(GAME_DIR, 'mods-evento')];
const MODS_URL = `https://github.com/${config.updateRepo}/releases/download/${config.modsTag || 'mods'}/mods.json`;
// Mods que traían dentro los launchers viejos, o modpack/ al probar con "npm start".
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
  autoJoin: false,
  closeOnLaunch: false,
  width: 1280,
  height: 720,
  fullscreen: false,
  jvmArgs: '',
  skinId: null,
  headSent: null,
};

function loadSettings() {
  let s;
  try { s = { ...defaults, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; }
  catch { return { ...defaults }; }
  // JUGAR abre el menú de Minecraft: se apaga una sola vez la entrada directa
  // que antes venía activada; si el jugador la vuelve a prender, se respeta.
  if (!s.menuFirst) {
    s.autoJoin = false;
    s.menuFirst = true;
    try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2)); } catch { /* sin permiso */ }
  }
  return s;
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
    title: `LJJ Client v${app.getVersion()}`,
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
  win.once('ready-to-show', () => {
    win.show();
    if (process.env.LAUNCHER_TIMING) { console.log(`READY ${Math.round(performance.now())}ms`); setTimeout(() => app.quit(), 300); }
  });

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

// Últimas líneas del juego, para los reportes de error.
const gameLog = [];
function send(channel, payload) {
  if (channel === 'log') {
    gameLog.push(...String(payload).trimEnd().split('\n'));
    if (gameLog.length > 1500) gameLog.splice(0, gameLog.length - 1500);
  }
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

// ---------- Config remota (se edita desde el panel admin) ----------
const REMOTE_CACHE = path.join(app.getPath('userData'), 'remote-config.json');
let remoteConfig = null;
function readRemoteCache() {
  try { return JSON.parse(fs.readFileSync(REMOTE_CACHE, 'utf8')); } catch { return null; }
}
async function fetchRemoteConfig() {
  if (!config.accountsUrl) return null;
  try {
    remoteConfig = await remote.call(config.accountsUrl, 'v1/launcher-config');
    fs.writeFileSync(REMOTE_CACHE, JSON.stringify(remoteConfig));
  } catch {
    remoteConfig = remoteConfig || readRemoteCache(); // sin internet: lo último que se vio
  }
  return remoteConfig;
}
// La IP del panel manda; si está vacía se usa la de config/launcher.json.
const serverAddress = () => (remoteConfig && remoteConfig.server && remoteConfig.server.address) || config.serverAddress || '';

ipcMain.handle('remote:config', async () => {
  const cfg = await fetchRemoteConfig();
  return { config: cfg, serverAddress: serverAddress() };
});

ipcMain.handle('server:ping', async () => {
  const address = serverAddress();
  if (!address) return { configured: false };
  try { return { configured: true, address, ...(await pingServer(address)) }; }
  catch (err) { return { configured: true, address, online: false, error: err.message }; }
});

ipcMain.handle('open:external', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url)) return shell.openExternal(url);
});

ipcMain.handle('admin:open', () => {
  if (config.accountsUrl) return shell.openExternal(config.accountsUrl.replace(/\/+$/, '') + '/admin');
});

ipcMain.handle('system:check', () => checkSystem());

// Borra lo descargado de Minecraft y Fabric (no toca mundos, capturas ni
// ajustes). Al darle a JUGAR se vuelve a descargar limpio.
ipcMain.handle('game:repair', async () => {
  if (running) throw new Error('Cierra Minecraft antes de reparar.');
  const targets = ['versions', 'libraries', path.join('assets', 'indexes'), 'natives', '.sin-mods'];
  for (const t of targets) {
    fs.rmSync(path.join(GAME_DIR, t), { recursive: true, force: true, maxRetries: 3 });
  }
  // Obliga a revisar de nuevo cada mod (sin volver a bajar los que están bien).
  fs.rmSync(path.join(MODS_DIR, require('./lib/mods').CACHE), { force: true });
  return true;
});

function readTail(file, max) {
  try {
    const stat = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    const len = Math.min(stat.size, max);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, stat.size - len);
    fs.closeSync(fd);
    return buf.toString('utf8');
  } catch { return ''; }
}
async function buildReport(note) {
  const sys = await checkSystem();
  const s = loadSettings();
  const crashDir = path.join(GAME_DIR, 'crash-reports');
  let crash = '';
  try {
    const last = fs.readdirSync(crashDir).filter((f) => f.endsWith('.txt'))
      .map((f) => ({ f, t: fs.statSync(path.join(crashDir, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
    if (last && Date.now() - last.t < 6 * 3600e3) crash = readTail(path.join(crashDir, last.f), 40000);
  } catch { /* sin crash reports */ }
  const system = [
    `Sistema: ${sys.os}`, `CPU: ${sys.cpu}`, `Gráfica: ${sys.gpu}`,
    `RAM: ${sys.ramGb} GB (libre ${sys.freeGb} GB) · asignada al juego ${s.ramGb} GB`,
    `Ventana: ${s.fullscreen ? 'pantalla completa' : `${s.width}x${s.height}`} · Cuenta: ${(s.account || {}).type}`,
  ].join('\n');
  const log = [
    crash && '== CRASH REPORT ==\n' + crash,
    '== LATEST.LOG ==\n' + (readTail(path.join(GAME_DIR, 'logs', 'latest.log'), 50000) || '(vacío)'),
    '== LAUNCHER ==\n' + gameLog.slice(-400).join('\n'),
  ].filter(Boolean).join('\n\n')
    // Nunca mandar tokens de la cuenta en un reporte
    .replace(/(--(?:accessToken|clientId|xuid|uuid)\s+)\S+/g, '$1[oculto]')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '[token oculto]');
  const username = (s.ljj && s.ljj.username) || (s.account || {}).name || '';
  return { username, version: app.getVersion(), note: String(note || '').slice(0, 1000), system, log };
}

ipcMain.handle('report:send', async (_e, note) => {
  if (!config.accountsUrl) throw new Error('Los reportes no están configurados en este launcher.');
  const r = await remote.call(config.accountsUrl, 'v1/report', { method: 'POST', body: await buildReport(note), timeout: 20000 });
  return r.id;
});
ipcMain.handle('report:copy', async (_e, note) => {
  const r = await buildReport(note);
  clipboard.writeText(`Reporte Peaksafio 1 · ${r.username} · launcher ${r.version}\n${r.note}\n\n${r.system}\n\n${r.log}`);
  return true;
});

// Opciones del juego que pone el organizador desde el panel. Solo se escriben
// si el jugador nunca ha abierto el juego (no existe options.txt).
// Deja `servidor=<address>` en config/custommenu.properties (el resto del
// archivo queda igual). El mod lo lee al abrir el juego.
// BadOptimizations guarda el color del cielo y la luz y los recalcula cada
// tantos ticks; con los cambios de cielo de Peaksafio eso hace parpadear el
// cielo. Se apagan solo esas cachés (el resto de sus optimizaciones sigue).
const BADOPT_OFF = ['enable_sky_color_caching', 'enable_sky_angle_caching', 'enable_lightmap_caching'];
function fixBadOptimizations() {
  const file = path.join(GAME_DIR, 'config', 'badoptimizations.txt');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { /* aún no existe */ }
  let changed = false;
  for (const key of BADOPT_OFF) {
    const line = `${key}: false`;
    const i = lines.findIndex((l) => new RegExp(`^\\s*${key}\\s*[:=]`).test(l));
    if (i >= 0) { if (lines[i].trim() !== line) { lines[i] = line; changed = true; } }
    else { while (lines.length && lines[lines.length - 1] === '') lines.pop(); lines.push(line); changed = true; }
  }
  if (!changed) return;
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n');
  send('log', '[Cielo] BadOptimizations: cachés del cielo apagadas');
}

function setCustomMenuServer(address) {
  const file = path.join(GAME_DIR, 'config', 'custommenu.properties');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { /* aún no existe */ }
  const line = `servidor=${address.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}`;
  const i = lines.findIndex((l) => /^\s*servidor\s*[=:\s]/.test(l));
  if (i >= 0) {
    if (lines[i] === line) return;
    lines[i] = line;
  } else {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push(line);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n');
  send('log', `[Menú] JUGAR → ${address}`);
}

function applyPresetOptions() {
  const text = remoteConfig && remoteConfig.options;
  const file = path.join(GAME_DIR, 'options.txt');
  if (!text || fs.existsSync(file)) return;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[A-Za-z0-9_.]+:.*/.test(l));
  if (lines.length) fs.writeFileSync(file, lines.join('\n') + '\n');
}

// Archivos que pone el organizador (carpeta defaults/: config de mods y
// resourcepacks). Se copian a cada jugador si le faltan. Al subir este número
// se vuelven a aplicar una vez a todos, aunque ya los tengan.
const CONFIG_DEFAULTS_VERSION = 3;
// Resource packs de defaults/resourcepacks que se activan solos.
const FORCED_PACKS = ['Peaksafio.zip'];
function applyDefaultConfigs() {
  const src = path.join(__dirname, 'defaults');
  if (!fs.existsSync(src)) return;
  const marker = path.join(GAME_DIR, 'config', '.peaksafio-defaults');
  let applied = 0;
  try { applied = Number(fs.readFileSync(marker, 'utf8')) || 0; } catch { /* primera vez */ }
  const force = applied < CONFIG_DEFAULTS_VERSION;
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(src, rel))) {
      const r = path.join(rel, name);
      if (fs.statSync(path.join(src, r)).isDirectory()) { walk(r); continue; }
      const out = path.join(GAME_DIR, r);
      // Los resource packs se actualizan siempre; la config solo si falta o en un cambio de versión.
      const isPack = r.startsWith('resourcepacks');
      if (!force && !isPack && fs.existsSync(out)) continue;
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, fs.readFileSync(path.join(src, r)));
    }
  };
  walk('');
  if (force) {
    enablePacks();
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, String(CONFIG_DEFAULTS_VERSION));
  }
}
// Activa los resource packs del evento en options.txt (arriba de todo).
function enablePacks() {
  const file = path.join(GAME_DIR, 'options.txt');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/); } catch { /* aún no existe */ }
  const i = lines.findIndex((l) => l.startsWith('resourcePacks:'));
  let packs = ['vanilla', 'fabric'];
  if (i >= 0) { try { packs = JSON.parse(lines[i].slice('resourcePacks:'.length)); } catch { /* formato raro */ } }
  for (const p of FORCED_PACKS) {
    const id = `file/${p}`;
    packs = packs.filter((x) => x !== id);
    packs.push(id);
  }
  const line = `resourcePacks:${JSON.stringify(packs)}`;
  if (i >= 0) lines[i] = line; else lines.unshift(line);
  fs.writeFileSync(file, lines.filter((l, n) => l || n < lines.length - 1).join('\n') + '\n');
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
  if (s.skinId === id) {
    saveSettings({ skinId: null });
    syncHead().catch(() => {});
  }
  return true;
});

// ---------- Cabezas en JUGADORES ----------
// Sin premium, la skin solo existe en el PC del jugador. Para que los demás vean
// su cabeza en la pestaña JUGADORES, se sube la cara (8×8) a LJJ Accounts.
// headSent guarda qué se subió ("usuario|skin|fecha"), para no repetirlo.
async function syncHead() {
  if (!ljj.enabled) return;
  const s = loadSettings();
  const token = s.ljj && unsealLjj(s.ljj.token);
  if (!token || s.account.type === 'microsoft') return;
  const entry = s.skinId && library.get(s.skinId);
  let mark = null, head = null;
  if (entry) {
    const file = library.file(s.skinId);
    mark = `${s.ljj.username.toLowerCase()}|${s.skinId}|${fs.statSync(file).mtimeMs}`;
    if (mark === s.headSent) return;
    head = skins.headPng(file).toString('base64');
  } else if (!s.headSent) {
    return;
  }
  await remote.call(config.accountsUrl, 'v1/head', { method: 'POST', body: { token, head } });
  saveSettings({ headSent: mark });
  headCache.delete(s.ljj.username.toLowerCase());
}

// ---------- Capas ----------
// Se desbloquean con códigos que generan los organizadores en el panel.
// Necesitan sesión de LJJ Accounts: la capa sale en el juego con ese nombre.
function ljjToken() {
  const s = loadSettings();
  const token = s.ljj && unsealLjj(s.ljj.token);
  if (!ljj.enabled || !config.accountsUrl) throw new Error('Las capas no están disponibles en este launcher.');
  if (!token) throw new Error('Inicia sesión con LJJ Accounts para tener capas.');
  return token;
}
// Con cuenta Microsoft la capa sale con el nombre de Minecraft: se le pide a
// LJJ Accounts que lo enlace (lo comprueba con Mojang). Una vez por sesión del launcher.
let capeLinked = null; // nombre de Minecraft ya enlazado
async function linkPremiumCape() {
  const s = loadSettings();
  if (s.account.type !== 'microsoft') return null;
  if (capeLinked && capeLinked.toLowerCase() === String(s.account.name || '').toLowerCase()) return capeLinked;
  const { token: mcToken, refreshed } = await getMinecraftToken(s.account);
  saveSettings({ account: refreshed });
  const r = await remote.call(config.accountsUrl, 'v1/capes/link', { method: 'POST', body: { token: ljjToken(), mcToken } });
  capeLinked = r.name;
  return capeLinked;
}
ipcMain.handle('capes:list', async () => {
  const token = ljjToken();
  let mcName = null, linkError = null;
  try { mcName = await linkPremiumCape(); } catch (err) { linkError = err.message; }
  // Las capas HD pesan: se deja pasar una respuesta más grande que la normal.
  const res = await remote.call(config.accountsUrl, 'v1/capes', { method: 'POST', body: { token }, timeout: 20000, maxChars: 40e6 });
  return { ...res, mcName, linkError };
});
ipcMain.handle('capes:redeem', async (_e, code) => {
  const c = String(code || '').trim().slice(0, 40);
  if (!c) throw new Error('Escribe el código.');
  return remote.call(config.accountsUrl, 'v1/capes/redeem', { method: 'POST', body: { token: ljjToken(), code: c } });
});
ipcMain.handle('capes:wear', async (_e, id) => remote.call(config.accountsUrl, 'v1/capes/wear', { method: 'POST', body: { token: ljjToken(), id: id == null ? null : Number(id) } }));

const headCache = new Map(); // nombre en minúsculas -> { png, at }
const HEAD_CACHE_MS = 15 * 60 * 1000;
ipcMain.handle('heads:get', async (_e, names) => {
  if (!config.accountsUrl || !Array.isArray(names)) return {};
  const list = [...new Set(names.map((n) => String(n).toLowerCase()).filter((n) => /^[a-z0-9_]{3,16}$/.test(n)))].slice(0, 300);
  const now = Date.now();
  const missing = list.filter((n) => !(headCache.get(n) && now - headCache.get(n).at < HEAD_CACHE_MS));
  if (missing.length) {
    try {
      const { heads = {} } = await remote.call(config.accountsUrl, `v1/heads?names=${missing.join(',')}`);
      for (const n of missing) headCache.set(n, { png: heads[n] || null, at: now });
    } catch { /* sin internet: quedan las de mc-heads */ }
  }
  const out = {};
  for (const n of list) { const c = headCache.get(n); if (c && c.png) out[n] = c.png; }
  return out;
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
  syncHead().catch((err) => send('log', `[Skins] No se pudo subir la cabeza: ${err.message}`));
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

// Mueve la carpeta vieja (mods-evento) a la escondida para no volver a bajar
// nada, y la marca como oculta. Si algo falla, se sigue igual.
function hideModsDir() {
  try {
    if (!fs.existsSync(MODS_DIR)) {
      const old = OLD_MODS_DIRS.find((d) => fs.existsSync(d));
      if (old) fs.renameSync(old, MODS_DIR);
    }
    // La vieja solo se borra si la escondida ya existe (si el cambio de nombre
    // falló, por ejemplo con el Explorador abierto dentro, se reintenta luego).
    if (fs.existsSync(MODS_DIR)) {
      for (const d of OLD_MODS_DIRS) if (fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
    }
  } catch (err) { send('log', `[Mods] No se pudo mover la carpeta vieja: ${err.message}`); return; }
  fs.mkdirSync(MODS_DIR, { recursive: true });
  const { execFile } = require('child_process');
  const quiet = () => {};
  if (process.platform === 'win32') execFile('attrib', ['+h', '+s', MODS_DIR], { windowsHide: true }, quiet);
  else if (isMac) execFile('chflags', ['hidden', MODS_DIR], quiet);
}

// Solo un organizador con sesión de LJJ Accounts válida puede abrir la carpeta de mods.
async function isOrganizer() {
  const s = loadSettings();
  const token = s.ljj && unsealLjj(s.ljj.token);
  if (!ljj.enabled || !token) return false;
  const cfg = remoteConfig || (await fetchRemoteConfig()) || {};
  const admins = (cfg.admins || []).map((n) => String(n).toLowerCase());
  try {
    const res = await ljj.session(token);
    return admins.includes(String(res.username || '').toLowerCase());
  } catch { return false; }
}

ipcMain.handle('open:mods', async () => {
  if (!(await isOrganizer())) throw new Error('Solo los organizadores pueden abrir la carpeta de mods.');
  hideModsDir();
  return shell.openPath(MODS_DIR);
});

// Deja al día los mods del evento y devuelve la carpeta que debe usar Fabric.
async function prepareMods() {
  hideModsDir();
  const { syncMods, hasJars } = require('./lib/mods');
  // Probando en tu PC con "npm start": usa modpack/ tal cual.
  if (!app.isPackaged && hasJars(MODPACK_DIR)) return MODPACK_DIR;
  try {
    const r = await syncMods({
      url: MODS_URL,
      dir: MODS_DIR,
      onProgress: (text, percent) => report({ stage: 'mods', text, percent }),
      log: (m) => send('log', m),
    });
    send('log', `[Mods] ${r.total} mods al día (${r.downloaded} descargados).`);
    return MODS_DIR;
  } catch (err) {
    send('log', `[Mods] ${err.message}`);
    // Sin internet: se juega con los mods que ya tenía.
    if (hasJars(MODS_DIR)) {
      report({ stage: 'mods', text: 'No se pudieron revisar los mods; usando los que ya tienes.', percent: 100 });
      return MODS_DIR;
    }
    if (hasJars(MODPACK_DIR)) return MODPACK_DIR;
    throw new Error(`No se pudieron descargar los mods del evento. Revisa tu internet y vuelve a darle a JUGAR. (${err.message})`);
  }
}

ipcMain.handle('game:launch', async () => {
  if (running) throw new Error('El juego ya está abierto.');
  running = true;
  try {
    fs.mkdirSync(GAME_DIR, { recursive: true });

    report({ stage: 'auth', text: 'Verificando cuenta…', percent: 0 });
    const settings = await ensureLjjSession(loadSettings());
    const { user, refreshed } = await getAuthorization(settings.account);
    saveSettings({ account: refreshed });

    await fetchRemoteConfig();
    try { applyPresetOptions(); } catch (err) { send('log', `[Opciones] ${err.message}`); }
    try { applyDefaultConfigs(); } catch (err) { send('log', `[Config] ${err.message}`); }
    try { fixBadOptimizations(); } catch (err) { send('log', `[Cielo] ${err.message}`); }

    // La IP que pusieron los admins en el panel también queda guardada en el
    // menú Multijugador (servers.dat), así a todos se les actualiza.
    const address = serverAddress();
    if (address) {
      try {
        const prev = settings.lastServerAddress;
        if (require('./lib/servers').ensureServer(GAME_DIR, config.name, address, prev)) {
          send('log', `[Servidores] ${config.name} → ${address}`);
        }
        if (prev !== address) saveSettings({ lastServerAddress: address });
      } catch (err) {
        send('log', `[Servidores] ${err.message}`);
      }
    }

    // El botón JUGAR del menú de Peaksafio (mod Custom Menu) entra a la IP de
    // config/custommenu.properties: se deja la del panel, para todos.
    if (address) {
      try { setCustomMenuServer(address); } catch (err) { send('log', `[Menú] ${err.message}`); }
    }

    const javaPath = await ensureJava(path.join(GAME_DIR, 'runtime'), report);
    const custom = await ensureFabric(GAME_DIR, config.minecraftVersion, config.fabricLoader, report);

    // Capas de LJJ Accounts para todos los jugadores (CustomSkinLoader las pide por nombre).
    try { skins.configureSkinLoader(GAME_DIR, config.accountsUrl || null); } catch (err) { send('log', `[Capas] ${err.message}`); }
    if (settings.account.type === 'microsoft' && settings.ljj && settings.ljj.token) {
      linkPremiumCape().catch((err) => send('log', `[Capas] No se pudo enlazar la cuenta premium: ${err.message}`));
    }

    // Skin sin premium: se copia con el nombre actual (CustomSkinLoader viene en el modpack).
    if (settings.account.type !== 'microsoft' && settings.skinId && library.get(settings.skinId)) {
      try {
        skins.applyOffline(GAME_DIR, settings.account.name, library.file(settings.skinId));
      } catch (err) {
        send('log', `[Skins] ${err.message}`);
      }
    }
    syncHead().catch((err) => send('log', `[Skins] No se pudo subir la cabeza: ${err.message}`));

    const modsFolder = await prepareMods();

    // Jars de Minecraft cortados (descarga interrumpida): se borran para que se bajen de nuevo.
    try {
      const broken = require('./lib/integrity').removeBrokenJars(GAME_DIR);
      if (broken.length) send('log', `[Reparar] ${broken.length} archivo(s) dañado(s) se vuelven a descargar: ${broken.map((f) => path.basename(f)).join(', ')}`);
    } catch (err) { send('log', `[Reparar] ${err.message}`); }

    const { Client } = require('minecraft-launcher-core');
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
    if (settings.autoJoin && serverAddress()) {
      opts.quickPlay = { type: 'multiplayer', identifier: serverAddress() };
    }

    launcher.on('progress', (e) => {
      const label = { assets: 'Descargando recursos', natives: 'Preparando nativos', classes: 'Descargando librerías' }[e.type] || 'Descargando';
      report({ stage: 'minecraft', text: `${label}…`, percent: e.total ? (e.task / e.total) * 100 : 0 });
    });
    launcher.on('debug', (m) => send('log', m));
    launcher.on('data', (m) => {
      send('log', m);
      if (/Setting user:|Backend library|LWJGL/.test(m)) report({ stage: 'running', text: '¡Peaksafio en marcha!', percent: 100 });
    });
    launcher.on('close', (code) => {
      running = false;
      presence.launcher();
      send('game:closed', code);
      if (win && !win.isDestroyed()) { win.show(); win.focus(); }
    });

    report({ stage: 'minecraft', text: `Verificando Minecraft ${config.minecraftVersion}…`, percent: 0 });
    const proc = await launcher.launch(opts);
    if (!proc) throw new Error('Minecraft no pudo iniciar. Revisa el registro.');
    report({ stage: 'running', text: 'Abriendo Minecraft…', percent: 100 });
    presence.game();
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
    presence.launcher();
    // Esconde la carpeta de mods apenas abre el launcher, sin esperar a JUGAR.
    const keepHidden = () => { try { hideModsDir(); } catch (err) { console.log(`[Mods] ${err.message}`); } };
    setTimeout(keepHidden, 1500);
    // Y la vuelve a esconder cada minuto mientras el launcher esté abierto,
    // por si alguien le quita lo oculto a mano.
    setInterval(keepHidden, 60 * 1000);
    win.webContents.once('did-finish-load', () => setTimeout(() => updater.check(), 2500));
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on('window-all-closed', () => { if (!isMac || !running) app.quit(); });
  app.on('before-quit', () => presence.stop());
}
