// Mods del evento descargados aparte del launcher.
//
// GitHub publica una lista (mods.json) en el release "mods". Antes de abrir
// Minecraft, el launcher compara esa lista con lo que el jugador ya tiene y
// baja solo lo que falta o cambió. Así, cambiar un mod no obliga a nadie a
// reinstalar el launcher.
const fs = require('fs');
const path = require('path');
const { getJson, downloadFile, sha1File } = require('./download');

const CACHE = '.hashes.json';
const SAFE_NAME = /^[\w.+-]+\.jar$/i;
const PARALLEL = 3;

function readCache(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, CACHE), 'utf8')); } catch { return {}; }
}

// ¿El archivo ya está y es el correcto? Para no leer 150 MB en cada arranque,
// recuerda el hash de cada archivo mientras no cambie su tamaño ni su fecha.
async function isUpToDate(dir, mod, cache) {
  const file = path.join(dir, mod.file);
  let stat;
  try { stat = fs.statSync(file); } catch { return false; }
  if (stat.size !== mod.size) return false;
  const c = cache[mod.file];
  if (c && c.size === stat.size && c.mtimeMs === stat.mtimeMs) return c.sha1 === mod.sha1;
  const sha1 = await sha1File(file);
  cache[mod.file] = { size: stat.size, mtimeMs: stat.mtimeMs, sha1 };
  return sha1 === mod.sha1;
}

async function syncMods({ url, dir, onProgress = () => {}, log = () => {} }) {
  fs.mkdirSync(dir, { recursive: true });
  onProgress('Buscando mods nuevos…', 0);
  const manifest = await getJson(url);
  const mods = (manifest && Array.isArray(manifest.mods)) ? manifest.mods : null;
  if (!mods || !mods.length) throw new Error('La lista de mods está vacía o dañada.');
  for (const m of mods) {
    if (!SAFE_NAME.test(m.file || '') || !/^https:\/\//.test(m.url || '') || !/^[0-9a-f]{40}$/i.test(m.sha1 || '')) {
      throw new Error(`Mod con datos inválidos en la lista: ${m.file}`);
    }
  }

  // 1. Qué falta o cambió
  const cache = readCache(dir);
  const pending = [];
  for (const m of mods) {
    if (!(await isUpToDate(dir, m, cache))) pending.push(m);
  }

  // 2. Borra lo que ya no está en la lista (y descargas cortadas)
  const wanted = new Set(mods.map((m) => m.file));
  for (const f of fs.readdirSync(dir)) {
    if ((f.endsWith('.jar') && !wanted.has(f)) || f.endsWith('.part')) {
      fs.rmSync(path.join(dir, f), { force: true });
      delete cache[f];
      log(`[Mods] Quitado: ${f}`);
    }
  }

  // 3. Descarga solo lo pendiente
  if (pending.length) {
    const totalBytes = pending.reduce((n, m) => n + (m.size || 0), 0) || 1;
    const mb = (b) => (b / 1024 ** 2).toFixed(0);
    let doneBytes = 0;
    const live = new Map();
    const tick = () => {
      const now = doneBytes + [...live.values()].reduce((a, b) => a + b, 0);
      onProgress(`Descargando mods (${mb(now)} de ${mb(totalBytes)} MB)…`, Math.min(100, (now / totalBytes) * 100));
    };
    const queue = [...pending];
    const worker = async () => {
      while (queue.length) {
        const m = queue.shift();
        const dest = path.join(dir, m.file);
        live.set(m.file, 0);
        await downloadFile(m.url, dest, (got) => { live.set(m.file, got); tick(); });
        const sha1 = await sha1File(dest);
        if (sha1 !== m.sha1.toLowerCase()) {
          fs.rmSync(dest, { force: true });
          throw new Error(`${m.file} llegó dañado. Vuelve a darle a JUGAR.`);
        }
        const stat = fs.statSync(dest);
        cache[m.file] = { size: stat.size, mtimeMs: stat.mtimeMs, sha1 };
        live.delete(m.file);
        doneBytes += m.size || 0;
        log(`[Mods] Descargado: ${m.file}`);
        tick();
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(PARALLEL, pending.length) }, worker));
    } finally {
      for (const f of Object.keys(cache)) if (!wanted.has(f)) delete cache[f];
      fs.writeFileSync(path.join(dir, CACHE), JSON.stringify(cache));
    }
  } else {
    fs.writeFileSync(path.join(dir, CACHE), JSON.stringify(cache));
  }

  onProgress('Mods al día.', 100);
  return { downloaded: pending.length, total: mods.length };
}

function hasJars(dir) {
  try { return fs.readdirSync(dir).some((f) => f.endsWith('.jar')); } catch { return false; }
}

module.exports = { syncMods, hasJars, CACHE };
