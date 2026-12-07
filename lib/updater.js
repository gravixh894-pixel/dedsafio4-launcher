// Actualizaciones del launcher. Los mods se actualizan aparte (lib/mods.js).
// Se publican como Releases de GitHub.
//  - Windows: la versión nueva se descarga sola en segundo plano y se instala
//    cuando el jugador cierra el launcher. Si no quiere esperar, el botón
//    "Reiniciar y actualizar" la instala en el momento.
//  - macOS sin firma de Apple: no puede instalarse sola, así que el botón
//    abre la página de descarga de la versión nueva.
const { app, shell } = require('electron');
// electron-updater se carga recién cuando se busca la primera actualización,
// unos segundos después de abrir, para no frenar el arranque.
let autoUpdater = null;

const canSelfInstall = process.platform !== 'darwin' || process.env.DEDSAFIO_MAC_SIGNED === '1';

function setupUpdater({ send, repo }) {
  let latest = null;
  let ready = false;

  function init() {
    if (autoUpdater) return;
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = canSelfInstall;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = null;

    autoUpdater.on('update-available', (info) => {
      latest = info;
      send('update', { state: canSelfInstall ? 'downloading' : 'available', version: info.version, canSelfInstall, percent: 0 });
    });
    autoUpdater.on('update-not-available', () => send('update', { state: 'none' }));
    autoUpdater.on('download-progress', (p) => send('update', { state: 'downloading', version: latest && latest.version, percent: p.percent }));
    autoUpdater.on('update-downloaded', (info) => {
      ready = true;
      send('update', { state: 'ready', version: info.version });
    });
    autoUpdater.on('error', (err) => send('update', { state: 'error', message: String(err && err.message || err) }));
  }

  async function check() {
    if (!app.isPackaged) return { state: 'dev' };
    init();
    try { await autoUpdater.checkForUpdates(); } catch (err) {
      send('update', { state: 'error', message: err.message });
    }
    return { state: 'checking' };
  }

  async function start() {
    if (!latest) throw new Error('No hay ninguna actualización pendiente.');
    init();
    if (!canSelfInstall) {
      await shell.openExternal(`https://github.com/${repo}/releases/tag/v${latest.version}`);
      return { state: 'opened' };
    }
    if (ready) {
      // Instala en silencio y vuelve a abrir el launcher.
      setImmediate(() => autoUpdater.quitAndInstall(true, true));
      return { state: 'restarting' };
    }
    await autoUpdater.downloadUpdate();
    return { state: 'downloading' };
  }

  return { check, start };
}

module.exports = { setupUpdater };
