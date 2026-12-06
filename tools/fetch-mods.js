// Descarga a modpack/ la última versión para Fabric de cada mod de Modrinth
// listado en modpack/modrinth.json, junto con los mods que esos necesitan
// (dependencias obligatorias). Los mods propios (como Meteors) se copian a
// mano en modpack/.
//
// En la lista sirve el nombre corto de la dirección de Modrinth
// (modrinth.com/mod/<nombre>) o el código del proyecto (ej. h1E7sQNL).
//
// Uso: npm run mods
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'modpack');
const config = require(path.join(ROOT, 'config', 'launcher.json'));
// .replace quita el BOM que a veces agrega Windows al guardar el archivo.
const list = JSON.parse(fs.readFileSync(path.join(DIR, 'modrinth.json'), 'utf8').replace(/^\uFEFF/, ''));
const HEADERS = { 'User-Agent': 'LJJStudios/dedsafio4-launcher' };

async function getJson(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`Modrinth respondió ${res.status}`);
  return res.json();
}

async function main() {
  const mc = config.minecraftVersion;
  const q = `game_versions=${encodeURIComponent(JSON.stringify([mc]))}&loaders=${encodeURIComponent(JSON.stringify(['fabric']))}`;
  const queue = list.mods.map((m) => ({ ref: String(m).trim(), from: null }));
  const done = new Set(); // ids de proyecto ya resueltos
  const kept = new Set(); // archivos que deben quedar en modpack/
  let failed = false;

  while (queue.length) {
    const { ref, from } = queue.shift();
    let project;
    try { project = await getJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(ref)}`); }
    catch (err) {
      console.error(`✗ ${ref}: no existe en Modrinth. Usa el nombre de la dirección (modrinth.com/mod/<nombre>), en minúsculas y con guiones.`);
      failed = true; continue;
    }
    if (done.has(project.id)) continue;
    done.add(project.id);

    const versions = await getJson(`https://api.modrinth.com/v2/project/${project.id}/version?${q}`);
    const version = versions.find((v) => v.version_type === 'release') || versions[0];
    const file = version && (version.files.find((f) => f.primary) || version.files[0]);
    if (!file) { console.error(`✗ ${project.title} (${project.slug}): no tiene versión para Fabric ${mc}`); failed = true; continue; }

    // Borra versiones viejas del mismo mod que haya bajado este script.
    const marker = `${project.slug}--`;
    const dest = path.join(DIR, marker + file.filename);
    kept.add(path.basename(dest));
    for (const old of fs.readdirSync(DIR)) {
      if (old.startsWith(marker) && old !== path.basename(dest)) fs.rmSync(path.join(DIR, old));
    }
    const note = from ? `  (lo necesita ${from})` : '';
    if (fs.existsSync(dest)) console.log(`= ${project.slug} ${version.version_number} (ya estaba)${note}`);
    else {
      const jar = await fetch(file.url, { headers: HEADERS });
      fs.writeFileSync(dest, Buffer.from(await jar.arrayBuffer()));
      console.log(`✓ ${project.slug} ${version.version_number}${note}`);
    }

    for (const dep of version.dependencies || []) {
      if (dep.dependency_type === 'required' && dep.project_id && !done.has(dep.project_id)) {
        queue.push({ ref: dep.project_id, from: project.title });
      }
    }
  }

  // Quita mods descargados antes que ya no están en la lista.
  for (const f of fs.readdirSync(DIR)) {
    if (/^[a-z0-9_-]+--.+\.jar$/i.test(f) && !kept.has(f)) {
      fs.rmSync(path.join(DIR, f));
      console.log(`- ${f} (ya no está en la lista)`);
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exit(1); });
