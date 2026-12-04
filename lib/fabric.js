// Instala el perfil de Fabric Loader para la versión de Minecraft del evento.
// MCLC descarga el resto (cliente vanilla, librerías, assets) al lanzar.
const fs = require('fs');
const path = require('path');
const { getJson } = require('./download');

const META = 'https://meta.fabricmc.net/v2';

async function resolveLoader(mcVersion, wanted) {
  if (wanted && wanted !== 'latest') return wanted;
  const list = await getJson(`${META}/versions/loader/${mcVersion}`);
  const stable = list.find((v) => v.loader.stable) || list[0];
  if (!stable) throw new Error(`Fabric no tiene loader para ${mcVersion}`);
  return stable.loader.version;
}

function installedProfile(root, mcVersion) {
  const versionsDir = path.join(root, 'versions');
  if (!fs.existsSync(versionsDir)) return null;
  const found = fs.readdirSync(versionsDir)
    .filter((d) => d.startsWith('fabric-loader-') && d.endsWith(`-${mcVersion}`))
    .filter((d) => fs.existsSync(path.join(versionsDir, d, `${d}.json`)));
  return found.sort().pop() || null;
}

async function ensureFabric(root, mcVersion, wanted, report) {
  report({ stage: 'fabric', text: 'Preparando Fabric…', percent: 0 });
  let loader;
  try {
    loader = await resolveLoader(mcVersion, wanted);
  } catch (err) {
    // Sin internet: si ya hay un perfil instalado, se usa ese.
    const offline = installedProfile(root, mcVersion);
    if (offline) return offline;
    throw err;
  }

  const id = `fabric-loader-${loader}-${mcVersion}`;
  const file = path.join(root, 'versions', id, `${id}.json`);
  if (!fs.existsSync(file)) {
    const profile = await getJson(`${META}/versions/loader/${mcVersion}/${loader}/profile/json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(profile, null, 2));
  }
  report({ stage: 'fabric', text: `Fabric ${loader} listo`, percent: 100 });
  return id;
}

module.exports = { ensureFabric };
