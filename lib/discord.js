// Estado de Discord ("Jugando LJJ Client" / "Jugando Peaksafio 1").
//
// Habla directo con la app de Discord por su conexión local (IPC), sin
// paquetes extra. Cada "Jugando X" es una aplicación del Developer Portal de
// Discord: el nombre de la aplicación es lo que sale después de "Jugando".
//   - discord.launcherClientId: la aplicación "LJJ Client" (launcher abierto).
//   - discord.gameClientId: la aplicación "Peaksafio 1" (con el juego abierto).
// Si un id está vacío, o Discord no está abierto, no pasa nada.

const net = require('net');
const path = require('path');

function pipePath(i) {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp';
  return path.join(base.replace(/\/$/, ''), `discord-ipc-${i}`);
}

function frame(op, data) {
  const json = Buffer.from(JSON.stringify(data), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

function connect(clientId) {
  return new Promise((resolve, reject) => {
    let i = 0;
    const tryNext = () => {
      if (i > 9) return reject(new Error('Discord no está abierto'));
      const sock = net.createConnection(pipePath(i++));
      const fail = () => { sock.destroy(); tryNext(); };
      sock.once('error', fail);
      sock.once('connect', () => {
        sock.removeListener('error', fail);
        sock.write(frame(0, { v: 1, client_id: clientId }));
        let buf = Buffer.alloc(0);
        const onData = (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          if (buf.length < 8) return;
          const len = buf.readInt32LE(4);
          if (buf.length < 8 + len) return;
          sock.removeListener('data', onData);
          let msg = {};
          try { msg = JSON.parse(buf.slice(8, 8 + len).toString('utf8')); } catch {}
          if (msg.evt === 'READY') resolve(sock);
          else { sock.destroy(); reject(new Error((msg.data && msg.data.message) || 'Discord rechazó la conexión')); }
        };
        sock.on('data', onData);
        sock.on('error', () => {});
      });
    };
    tryNext();
  });
}

function createPresence({ launcherClientId, gameClientId, log = () => {} }) {
  let sock = null;
  let sockId = null;
  let wanted = null; // { clientId, activity }
  let busy = false;
  let retry = null;

  async function apply() {
    if (busy) return;
    busy = true;
    try {
      while (wanted) {
        const target = wanted;
        if (!target.clientId) { if (sock) { sock.destroy(); sock = null; sockId = null; } break; }
        if (!sock || sockId !== target.clientId) {
          if (sock) sock.destroy();
          sock = null;
          const s = await connect(target.clientId);
          sock = s;
          sockId = target.clientId;
          s.on('close', () => { if (sock === s) { sock = null; sockId = null; schedule(); } });
        }
        sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: target.activity }, nonce: `${Date.now()}-${Math.random()}` }));
        if (wanted === target) break;
      }
    } catch (e) {
      log(`[discord] ${e.message}`);
      sock = null; sockId = null;
      schedule();
    } finally {
      busy = false;
    }
  }

  // Si Discord no estaba abierto, se vuelve a intentar cada 20 s.
  function schedule() {
    if (retry) return;
    retry = setTimeout(() => { retry = null; apply(); }, 20000);
  }

  return {
    launcher() {
      wanted = {
        clientId: launcherClientId,
        activity: {
          details: 'En el launcher',
          state: 'Preparándose para Peaksafio 1',
          timestamps: { start: Date.now() },
          assets: { large_image: 'logo', large_text: 'LJJ Client' },
        },
      };
      apply();
    },
    game() {
      wanted = {
        clientId: gameClientId || launcherClientId,
        activity: {
          details: 'Jugando el evento',
          state: 'LJJ Studios · Temporada 1',
          timestamps: { start: Date.now() },
          assets: { large_image: 'logo', large_text: 'Peaksafio 1', small_image: 'ljj', small_text: 'LJJ Client' },
        },
      };
      apply();
    },
    stop() {
      wanted = null;
      if (retry) { clearTimeout(retry); retry = null; }
      if (sock) { try { sock.destroy(); } catch {} sock = null; }
    },
  };
}

module.exports = { createPresence };
