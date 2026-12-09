// Mantiene al día el servidor del evento en el menú Multijugador de Minecraft
// (archivo servers.dat, formato NBT sin comprimir). Así, cuando un admin cambia
// la IP en el panel, a todos se les actualiza el servidor guardado la próxima
// vez que le den JUGAR. Los demás servidores del jugador no se tocan: se
// guardan byte por byte como estaban.
const fs = require('fs');
const path = require('path');

const T = { END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6, BYTES: 7, STRING: 8, LIST: 9, COMPOUND: 10, INTS: 11, LONGS: 12 };

// ---------- Lectura ----------
function reader(buf) {
  let o = 0;
  const need = (n) => { if (o + n > buf.length) throw new Error('servers.dat incompleto'); };
  const r = {
    u8() { need(1); return buf.readUInt8(o++); },
    i8() { need(1); return buf.readInt8(o++); },
    i16() { need(2); const v = buf.readInt16BE(o); o += 2; return v; },
    u16() { need(2); const v = buf.readUInt16BE(o); o += 2; return v; },
    i32() { need(4); const v = buf.readInt32BE(o); o += 4; return v; },
    raw(n) { need(n); const v = buf.subarray(o, o + n); o += n; return Buffer.from(v); },
    str() { return r.raw(r.u16()); }, // se guarda tal cual (UTF-8 modificado de Java)
    payload(type) {
      switch (type) {
        case T.BYTE: return r.raw(1);
        case T.SHORT: return r.raw(2);
        case T.INT: case T.FLOAT: return r.raw(4);
        case T.LONG: case T.DOUBLE: return r.raw(8);
        case T.BYTES: { const n = r.i32(); return r.raw(Math.max(0, n)); }
        case T.INTS: { const n = r.i32(); return r.raw(Math.max(0, n) * 4); }
        case T.LONGS: { const n = r.i32(); return r.raw(Math.max(0, n) * 8); }
        case T.STRING: return r.str();
        case T.LIST: {
          const of = r.u8();
          const n = r.i32();
          const items = [];
          for (let i = 0; i < n; i++) items.push(r.payload(of));
          return { of, items };
        }
        case T.COMPOUND: {
          const entries = [];
          for (;;) {
            const t = r.u8();
            if (t === T.END) break;
            const name = r.str().toString('utf8');
            entries.push({ type: t, name, value: r.payload(t) });
          }
          return entries;
        }
        default: throw new Error(`Tipo NBT desconocido: ${type}`);
      }
    },
    done: () => o >= buf.length,
  };
  return r;
}

function parse(buf) {
  const r = reader(buf);
  const type = r.u8();
  if (type !== T.COMPOUND) throw new Error('servers.dat no empieza con un compuesto');
  const name = r.str();
  return { name, value: r.payload(T.COMPOUND) };
}

// ---------- Escritura ----------
function serialize(root) {
  const parts = [];
  const u8 = (v) => { const b = Buffer.alloc(1); b.writeUInt8(v); parts.push(b); };
  const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32BE(v); parts.push(b); };
  const str = (b) => { const h = Buffer.alloc(2); h.writeUInt16BE(b.length); parts.push(h, b); };
  const payload = (type, v) => {
    switch (type) {
      case T.BYTE: case T.SHORT: case T.INT: case T.FLOAT: case T.LONG: case T.DOUBLE: parts.push(v); break;
      case T.BYTES: i32(v.length); parts.push(v); break;
      case T.INTS: i32(v.length / 4); parts.push(v); break;
      case T.LONGS: i32(v.length / 8); parts.push(v); break;
      case T.STRING: str(v); break;
      case T.LIST: u8(v.of); i32(v.items.length); for (const it of v.items) payload(v.of, it); break;
      case T.COMPOUND:
        for (const e of v) { u8(e.type); str(Buffer.from(e.name, 'utf8')); payload(e.type, e.value); }
        u8(T.END);
        break;
      default: throw new Error(`Tipo NBT desconocido: ${type}`);
    }
  };
  u8(T.COMPOUND);
  str(root.name);
  payload(T.COMPOUND, root.value);
  return Buffer.concat(parts);
}

// ---------- Servidor del evento ----------
const text = (entries, key) => {
  const e = entries.find((x) => x.name === key && x.type === T.STRING);
  return e ? e.value.toString('utf8') : null;
};

/**
 * Deja en servers.dat un servidor llamado `name` con la IP `address`.
 * Actualiza las entradas con ese nombre o con la IP anterior del evento
 * (`oldAddress`); si no hay ninguna, lo agrega primero en la lista.
 * Devuelve true si cambió algo.
 */
function ensureServer(gameDir, name, address, oldAddress) {
  if (!address) return false;
  const file = path.join(gameDir, 'servers.dat');
  let root;
  if (fs.existsSync(file)) root = parse(fs.readFileSync(file));
  else root = { name: Buffer.alloc(0), value: [] };

  let list = root.value.find((e) => e.name === 'servers' && e.type === T.LIST);
  if (!list) {
    list = { type: T.LIST, name: 'servers', value: { of: T.COMPOUND, items: [] } };
    root.value.push(list);
  }
  if (list.value.items.length === 0) list.value.of = T.COMPOUND;
  if (list.value.of !== T.COMPOUND) throw new Error('servers.dat tiene un formato inesperado');

  let changed = false;
  let found = false;
  for (const entry of list.value.items) {
    const n = text(entry, 'name');
    const ip = text(entry, 'ip');
    if (n === name || (oldAddress && ip === oldAddress) || ip === address) {
      found = true;
      if (ip !== address) {
        const ipTag = entry.find((x) => x.name === 'ip' && x.type === T.STRING);
        if (ipTag) ipTag.value = Buffer.from(address, 'utf8');
        else entry.push({ type: T.STRING, name: 'ip', value: Buffer.from(address, 'utf8') });
        changed = true;
      }
    }
  }
  if (!found) {
    list.value.items.unshift([
      { type: T.STRING, name: 'name', value: Buffer.from(name, 'utf8') },
      { type: T.STRING, name: 'ip', value: Buffer.from(address, 'utf8') },
    ]);
    changed = true;
  }
  if (!changed) return false;

  fs.mkdirSync(gameDir, { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, serialize(root));
  fs.renameSync(tmp, file);
  return true;
}

module.exports = { ensureServer, parse, serialize };
