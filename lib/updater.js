// Actualizaciones del launcher (y de los mods, que viajan dentro de él).
// Se publican como Releases de GitHub. El launcher revisa al abrirse y, si
// hay versión nueva, muestra el botón Actualizar.
//  - Windows: descarga e instala sola y reinicia el launcher.
//  - macOS sin firma de Apple: no puede instalarse sola, así que el botón
//    abre la página de descarga de la versión nueva.
const { app, shell } = require('electron');
const { autoUpdater } = require('electron-updater');

const canSelfInstall = process.platform !== 'darwin' || process.env.DEDSAFIO_MAC_SIGNED === '1';

function setupUpdater({ send, repo }) {
  let latest = null;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  autoUpdater.on('update-available', (info) => {
    latest = info;
    send('update', { state: 'available', version: info.version, canSelfInstall });
  });
  autoUpdater.on('update-not-available', () => send('update', { state: 'none' }));
  autoUpdater.on('download-progress', (p) => send('update', { state: 'downloading', percent: p.percent }));
  autoUpdater.on('update-downloaded', () => {
    send('update', { state: 'ready' });
    // Pequeña pausa para que el jugador vea el mensaje antes de reiniciar.
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 1200);
  });
  autoUpdater.on('error', (err) => send('update', { state: 'error', message: String(err && err.message || err) }));

  async function check() {
    if (!app.isPackaged) return { state: 'dev' };
    try { await autoUpdater.checkForUpdates(); } catch (err) {
      send('update', { state: 'error', message: err.message });
    }
    return { state: 'checking' };
  }

  async function start() {
    if (!latest) throw new Error('No hay ninguna actualización pendiente.');
    if (!canSelfInstall) {
      await shell.openExternal(`https://github.com/${repo}/releases/tag/v${latest.version}`);
      return { state: 'opened' };
    }
    await autoUpdater.downloadUpdate();
    return { state: 'downloading' };
  }

  return { check, start };
}

module.exports = { setupUpdater };
