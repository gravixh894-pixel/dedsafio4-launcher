// Pregunta a un servidor de Minecraft si está encendido, cuántos jugadores
// tiene y cuánto tarda en responder (el mismo "ping" de la lista de servidores).
const net = require('net');
const dns = require('dns').promises;

function varint(n) {
  const out = [];
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return Buffer.from(out);
}
function readVarint(buf, offset) {
  let n = 0, shift = 0, b;
  do {
    if (offset >= buf.length) return null;
    b = buf[offset++];
    n |= (b & 0x7f) << shift;
    shift += 7;
    if (shift > 35) throw new Error('VarInt inválido');
  } while (b & 0x80);
  return { value: n, offset };
}
function packet(id, payload) {
  const body = Buffer.concat([varint(id), payload]);
  return Buffer.concat([varint(body.length), body]);
}
function mcString(s) { const b = Buffer.from(s, 'utf8'); return Buffer.concat([varint(b.length), b]); }

function parseAddress(address) {
  let host = String(address || '').trim(), port = null;
  const v6 = host.match(/^\[(.+)\](?::(\d+))?$/);
  if (v6) { host = v6[1]; port = v6[2] ? Number(v6[2]) : null; }
  else if ((host.match(/:/g) || []).length === 1) { const [h, p] = host.split(':'); host = h; port = Number(p) || null; }
  return { host, port };
}

async function resolve(address) {
  const { host, port } = parseAddress(address);
  if (port || net.isIP(host)) return { host, port: port || 25565 };
  try {
    const [srv] = await dns.resolveSrv(`_minecraft._tcp.${host}`);
    if (srv) return { host: srv.name, port: srv.port };
  } catch { /* sin registro SRV */ }
  return { host, port: 25565 };
}

function cleanMotd(d) {
  if (typeof d === 'string') return d.replace(/§./g, '');
  if (!d || typeof d !== 'object') return '';
  return [d.text || '', ...(d.extra || []).map(cleanMotd)].join('').replace(/§./g, '');
}

async function pingServer(address, timeoutMs = 5000) {
  const { host, port } = await resolve(address);
  return new Promise((resolvePing, reject) => {
    const sock = net.createConnection({ host, port });
    let buf = Buffer.alloc(0), status = null, sentAt = 0, done = false;
    const finish = (err, val) => { if (done) return; done = true; sock.destroy(); err ? reject(err) : resolvePing(val); };
    sock.setTimeout(timeoutMs, () => finish(new Error('El servidor no respondió.')));
    sock.on('error', (e) => finish(new Error(e.code === 'ECONNREFUSED' ? 'Servidor apagado.' : e.code === 'ENOTFOUND' ? 'Dirección no encontrada.' : e.message)));
    sock.on('connect', () => {
      const hs = Buffer.concat([varint(767), mcString(host), Buffer.from([port >> 8, port & 0xff]), varint(1)]);
      sock.write(Buffer.concat([packet(0x00, hs), packet(0x00, Buffer.alloc(0))]));
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        while (true) {
          const len = readVarint(buf, 0);
          if (!len || buf.length < len.offset + len.value) return;
          const body = buf.subarray(len.offset, len.offset + len.value);
          buf = buf.subarray(len.offset + len.value);
          const id = readVarint(body, 0);
          if (id.value === 0x00 && !status) {
            const sl = readVarint(body, id.offset);
            status = JSON.parse(body.subarray(sl.offset, sl.offset + sl.value).toString('utf8'));
            sentAt = Date.now();
            const t = Buffer.alloc(8); t.writeBigInt64BE(BigInt(sentAt));
            sock.write(packet(0x01, t));
          } else if (id.value === 0x01 && status) {
            const players = status.players || {};
            const ver = status.version || {};
            const text = `${ver.name || ''} ${cleanMotd(status.description)}`;
            // Hostings como Aternos dejan un "portero" que responde aunque el
            // servidor esté apagado: versión con protocolo -1 o que dice
            // Offline, y 0 jugadores de máximo.
            const asleep = (ver.protocol != null && ver.protocol < 0) || !players.max
              || /offline|apagad|sleep|dormid|hibernat/i.test(text);
            const starting = /starting|iniciando|loading|cargando|queue|cola|preparing|preparando|waiting|esperando/i.test(text);
            if (asleep || starting) {
              return finish(null, { online: false, state: starting ? 'starting' : 'asleep', motd: cleanMotd(status.description).trim(), ping: 0 });
            }
            finish(null, {
              online: true,
              players: players.online || 0,
              max: players.max || 0,
              ping: Date.now() - sentAt,
              version: (status.version && status.version.name) || '',
              motd: cleanMotd(status.description).trim(),
            });
          }
        }
      } catch (e) { finish(new Error('Respuesta rara del servidor.')); }
    });
  });
}

module.exports = { pingServer };
