// Minecraft 1.21.1 necesita Java 21. El launcher descarga su propio Java
// (Eclipse Temurin JRE) dentro de la carpeta del juego, así el jugador no
// tiene que instalar nada.
const fs = require('fs');
const path = require('path');
const extractZip = (...a) => require('extract-zip')(...a);
const tar = { x: (...a) => require('tar').x(...a), extract: (...a) => require('tar').extract(...a) };
const { downloadFile } = require('./download');

function platformInfo() {
  const os = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform];
  const arch = { x64: 'x64', arm64: 'aarch64' }[process.arch];
  if (!os || !arch) throw new Error(`Sistema no soportado: ${process.platform}/${process.arch}`);
  return { os, arch };
}

function findJavaBinary(dir) {
  const name = process.platform === 'win32' ? 'javaw.exe' : 'java';
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = path.join(current, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.name === name && path.basename(current) === 'bin') return full;
    }
  }
  return null;
}

async function ensureJava(runtimeDir, report) {
  const target = path.join(runtimeDir, 'java21');
  const existing = findJavaBinary(target);
  if (existing) return existing;

  const { os, arch } = platformInfo();
  const url = `https://api.adoptium.net/v3/binary/latest/21/ga/${os}/${arch}/jre/hotspot/normal/eclipse`;
  const archive = path.join(runtimeDir, os === 'windows' ? 'java21.zip' : 'java21.tar.gz');

  report({ stage: 'java', text: 'Descargando Java 21…', percent: 0 });
  await downloadFile(url, archive, (got, total) => {
    if (total) report({ stage: 'java', text: 'Descargando Java 21…', percent: (got / total) * 100 });
  });

  report({ stage: 'java', text: 'Instalando Java 21…', percent: 100 });
  fs.mkdirSync(target, { recursive: true });
  if (archive.endsWith('.zip')) await extractZip(archive, { dir: target });
  else await tar.x({ file: archive, cwd: target });
  fs.rmSync(archive, { force: true });

  const bin = findJavaBinary(target);
  if (!bin) throw new Error('Java se descargó pero no se encontró el ejecutable.');
  if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
  return bin;
}

module.exports = { ensureJava };
