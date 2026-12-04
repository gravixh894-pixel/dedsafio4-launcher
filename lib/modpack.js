// Sincroniza los mods del evento desde un manifiesto JSON publicado en
// internet (ver modpack.example.json). Solo toca los mods que él mismo
// instaló; los mods que el jugador ponga a mano no se borran.
const fs = require('fs');
const path = require('path');
const { getJson, downloadFile, sha1File } = require('./download');

const MANAGED = '.dedsafio-managed.json';

function readManaged(modsDir) {
  try { return JSON.parse(fs.readFileSync(path.join(modsDir, MANAGED), 'utf8')); }
  catch { return { version: null, files: [] }; }
}

async function syncModpack(manifestUrl, modsDir, report) {
  fs.mkdirSync(modsDir, { recursive: true });
  if (!manifestUrl) return { skipped: true };

  report({ stage: 'mods', text: 'Consultando mods del evento…', percent: 0 });
  let manifest;
  try {
    manifest = await getJson(manifestUrl);
  } catch {
    report({ stage: 'mods', text: 'Sin conexión al canal de mods, se usan los actuales', percent: 100 });
    return { offline: true };
  }

  const managed = readManaged(modsDir);
  const wanted = new Set(manifest.mods.map((m) => m.file));

  for (const old of managed.files) {
    if (!wanted.has(old)) fs.rmSync(path.join(modsDir, old), { force: true });
  }

  let done = 0;
  for (const mod of manifest.mods) {
    const dest = path.join(modsDir, mod.file);
    let ok = fs.existsSync(dest);
    if (ok && mod.sha1) ok = (await sha1File(dest)) === mod.sha1.toLowerCase();
    if (!ok) {
      report({ stage: 'mods', text: `Descargando ${mod.name || mod.file}…`, percent: (done / manifest.mods.length) * 100 });
      await downloadFile(mod.url, dest);
      if (mod.sha1 && (await sha1File(dest)) !== mod.sha1.toLowerCase()) {
        fs.rmSync(dest, { force: true });
        throw new Error(`El archivo ${mod.file} llegó dañado. Intenta de nuevo.`);
      }
    }
    done++;
  }

  fs.writeFileSync(path.join(modsDir, MANAGED), JSON.stringify({ version: manifest.version, files: [...wanted] }, null, 2));
  report({ stage: 'mods', text: `Mods al día (${manifest.version || 'sin versión'})`, percent: 100 });
  return { version: manifest.version, count: manifest.mods.length };
}

module.exports = { syncModpack };
