// Descarga a modpack/ la última versión para Fabric de cada mod de Modrinth
// listado en modpack/modrinth.json. Los mods propios (como Meteors) se copian
// a mano en modpack/.
//
// Uso: npm run mods
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'modpack');
const config = require(path.join(ROOT, 'config', 'launcher.json'));
const list = JSON.parse(fs.readFileSync(path.join(DIR, 'modrinth.json'), 'utf8'));

async function main() {
  const mc = config.minecraftVersion;
  const q = `game_versions=${encodeURIComponent(JSON.stringify([mc]))}&loaders=${encodeURIComponent(JSON.stringify(['fabric']))}`;
  for (const slug of list.mods) {
    const res = await fetch(`https://api.modrinth.com/v2/project/${slug}/version?${q}`, { headers: { 'User-Agent': 'LJJStudios/dedsafio4-launcher' } });
    if (!res.ok) { console.error(`✗ ${slug}: Modrinth respondió ${res.status}`); process.exitCode = 1; continue; }
    const versions = await res.json();
    const version = versions.find((v) => v.version_type === 'release') || versions[0];
    const file = version && (version.files.find((f) => f.primary) || version.files[0]);
    if (!file) { console.error(`✗ ${slug}: no hay versión para Fabric ${mc}`); process.exitCode = 1; continue; }

    // Borra versiones viejas del mismo mod que haya bajado este script.
    const marker = `${slug}--`;
    for (const old of fs.readdirSync(DIR)) {
      if (old.startsWith(marker) && old !== marker + file.filename) fs.rmSync(path.join(DIR, old));
    }
    const dest = path.join(DIR, marker + file.filename);
    if (fs.existsSync(dest)) { console.log(`= ${slug} ${version.version_number} (ya estaba)`); continue; }
    const jar = await fetch(file.url);
    fs.writeFileSync(dest, Buffer.from(await jar.arrayBuffer()));
    console.log(`✓ ${slug} ${version.version_number}`);
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
