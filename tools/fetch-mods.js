// Resuelve la última versión para Fabric de cada mod de Modrinth listado en
// modpack/modrinth.json, junto con los mods que esos necesitan (dependencias
// obligatorias). Los mods propios (como Meteors) se copian a mano en modpack/.
//
// En la lista sirve el nombre corto de la dirección de Modrinth
// (modrinth.com/mod/<nombre>) o el código del proyecto (ej. h1E7sQNL).
//
// Versiones fijas: en "versions" de modrinth.json se puede fijar la versión
// de cualquier mod (también de los que entran solos como dependencia), con el
// nombre del archivo o el número de versión. Un mod fijado NO se actualiza
// solo: para actualizarlo, cambia o borra su línea en "versions".
//
// Uso:
//   npm run mods           Descarga los mods a modpack/ (para probar en tu PC
//                          con "npm start").
//   npm run mods:manifest  Lo usa GitHub: arma dist-mods/ con mods.json (la
//                          lista que lee el launcher) y tus mods propios, para
//                          subirlos al release "mods". No descarga los de
//                          Modrinth: el launcher los baja directo de Modrinth.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'modpack');
const OUT = path.join(ROOT, 'dist-mods');
const config = require(path.join(ROOT, 'config', 'launcher.json'));
// .replace quita el BOM que a veces agrega Windows al guardar el archivo.
const list = JSON.parse(fs.readFileSync(path.join(DIR, 'modrinth.json'), 'utf8').replace(/^﻿/, ''));
const HEADERS = { 'User-Agent': 'LJJStudios/dedsafio4-launcher' };
const MANIFEST = process.argv.includes('--manifest');
const MODRINTH_FILE = /^[a-z0-9_-]+--.+\.jar$/i;

async function getJson(url) {
  let res;
  try { res = await fetch(url, { headers: HEADERS }); }
  catch (err) { throw new Error(`No se pudo conectar con Modrinth (${(err.cause && err.cause.code) || err.message})`); }
  if (res.status === 404) { const e = new Error('no existe'); e.notFound = true; throw e; }
  if (!res.ok) throw new Error(`Modrinth respondió ${res.status}`);
  return res.json();
}

// Devuelve [{ slug, version, file }] con todos los mods y sus dependencias.
async function resolve() {
  const mc = config.minecraftVersion;
  const pins = list.versions || {};
  const q = `game_versions=${encodeURIComponent(JSON.stringify([mc]))}&loaders=${encodeURIComponent(JSON.stringify(['fabric']))}`;
  const queue = list.mods.map((m) => ({ ref: String(m).trim(), from: null }));
  const done = new Set(); // ids de proyecto ya resueltos
  const out = [];
  let failed = false;

  while (queue.length) {
    const { ref, from } = queue.shift();
    let project;
    try { project = await getJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(ref)}`); }
    catch (err) {
      if (!err.notFound) throw err;
      console.error(`✗ ${ref}: no existe en Modrinth. Usa el nombre de la dirección (modrinth.com/mod/<nombre>), en minúsculas y con guiones.`);
      failed = true; continue;
    }
    if (done.has(project.id)) continue;
    done.add(project.id);

    const versions = await getJson(`https://api.modrinth.com/v2/project/${project.id}/version?${q}`);
    const pin = pins[project.slug] || pins[project.id];
    let version, file;
    if (pin) {
      version = versions.find((v) => v.version_number === pin || v.files.some((f) => f.filename === pin));
      if (!version) {
        console.error(`✗ ${project.title} (${project.slug}): no encontré la versión fijada "${pin}" para Fabric ${mc}`);
        failed = true; continue;
      }
      file = version.files.find((f) => f.filename === pin) || version.files.find((f) => f.primary) || version.files[0];
    } else {
      version = versions.find((v) => v.version_type === 'release') || versions[0];
      file = version && (version.files.find((f) => f.primary) || version.files[0]);
    }
    if (!file) { console.error(`✗ ${project.title} (${project.slug}): no tiene versión para Fabric ${mc}`); failed = true; continue; }

    out.push({ slug: project.slug, version: version.version_number + (pin ? ' (fija)' : ''), file, from });
    for (const dep of version.dependencies || []) {
      if (dep.dependency_type === 'required' && dep.project_id && !done.has(dep.project_id)) {
        queue.push({ ref: dep.project_id, from: project.title });
      }
    }
  }
  return { mods: out, failed };
}

// Mods propios: los .jar de modpack/ que no bajó este script.
function ownJars() {
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.jar') && !MODRINTH_FILE.test(f));
}

function sha1(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
}

async function download(resolved) {
  const kept = new Set();
  for (const { slug, version, file, from } of resolved) {
    const marker = `${slug}--`;
    const name = marker + file.filename;
    const dest = path.join(DIR, name);
    kept.add(name);
    // Borra versiones viejas del mismo mod que haya bajado este script.
    for (const old of fs.readdirSync(DIR)) {
      if (old.startsWith(marker) && old !== name) fs.rmSync(path.join(DIR, old));
    }
    const note = from ? `  (lo necesita ${from})` : '';
    if (fs.existsSync(dest)) { console.log(`= ${slug} ${version} (ya estaba)${note}`); continue; }
    const jar = await fetch(file.url, { headers: HEADERS });
    fs.writeFileSync(dest, Buffer.from(await jar.arrayBuffer()));
    console.log(`✓ ${slug} ${version}${note}`);
  }
  // Quita mods descargados antes que ya no están en la lista.
  for (const f of fs.readdirSync(DIR)) {
    if (MODRINTH_FILE.test(f) && !kept.has(f)) {
      fs.rmSync(path.join(DIR, f));
      console.log(`- ${f} (ya no está en la lista)`);
    }
  }
}

// Mods grandes (más de 100 MB, GitHub no los deja en el código): se suben a
// mano al release "mods" y se anotan en modpack/grandes.json. GitHub los baja a
// dist-big/ antes de correr este script.
const BIG_DIR = path.join(ROOT, 'dist-big');
function bigJars() {
  const file = path.join(DIR, 'grandes.json');
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  return (data.mods || []).map((m) => String(m).trim()).filter(Boolean);
}

function manifest(resolved) {
  const tag = config.modsTag || 'mods';
  const base = `https://github.com/${config.updateRepo}/releases/download/${tag}/`;
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const mods = resolved.map(({ slug, version, file }) => {
    console.log(`✓ ${slug} ${version}`);
    return { file: `${slug}--${file.filename}`.replace(/[^\w.+-]/g, '_'), url: file.url, sha1: file.hashes.sha1, size: file.size };
  });
  for (const name of ownJars()) {
    // GitHub cambia por "." los caracteres raros del nombre de un archivo subido.
    const asset = name.replace(/[^\w.+-]/g, '.');
    fs.copyFileSync(path.join(DIR, name), path.join(OUT, asset));
    const size = fs.statSync(path.join(DIR, name)).size;
    console.log(`✓ ${asset} (mod propio, ${(size / 1024 ** 2).toFixed(1)} MB)`);
    mods.push({ file: asset, url: base + encodeURIComponent(asset), sha1: sha1(path.join(DIR, name)), size });
  }

  for (const name of bigJars()) {
    const file = path.join(BIG_DIR, name);
    if (!fs.existsSync(file)) {
      throw new Error(`${name} está en grandes.json pero no está subido al release "${tag}". Súbelo primero.`);
    }
    const size = fs.statSync(file).size;
    console.log(`✓ ${name} (mod grande, desde el release, ${(size / 1024 ** 2).toFixed(1)} MB)`);
    mods.push({ file: name, url: base + encodeURIComponent(name), sha1: sha1(file), size });
  }

  const names = new Set();
  for (const m of mods) {
    if (names.has(m.file)) throw new Error(`Mod repetido: ${m.file}. ¿Pusiste a mano un .jar que ya está en modrinth.json?`);
    names.add(m.file);
  }
  const data = { minecraftVersion: config.minecraftVersion, generated: new Date().toISOString(), mods };
  fs.writeFileSync(path.join(OUT, 'mods.json'), JSON.stringify(data, null, 2));
  console.log(`\nLista lista: ${mods.length} mods → dist-mods/mods.json`);
}

async function main() {
  const { mods, failed } = await resolve();
  if (failed) { process.exitCode = 1; if (MANIFEST) return; }
  if (MANIFEST) manifest(mods);
  else await download(mods);
}

main().catch((err) => { console.error(err); process.exit(1); });
