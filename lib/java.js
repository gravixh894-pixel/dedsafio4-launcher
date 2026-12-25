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
  const ext = os === 'windows' ? 'zip' : 'tar.gz';
  const archive = path.join(runtimeDir, `java21.${ext}`);

  // Varias fuentes del mismo Java 21 (Eclipse Temurin). Primero una versión fija
  // en GitHub, que es lo más estable; si falla, la API de Adoptium.
  // (El 24/12/2026 la API de Adoptium respondió 403 a algunos jugadores.)
  const pinned = { tag: 'jdk-21.0.5%2B11', file: '21.0.5_11' };
  const sources = [
    `https://github.com/adoptium/temurin21-binaries/releases/download/${pinned.tag}/OpenJDK21U-jre_${arch}_${os}_hotspot_${pinned.file}.${ext}`,
    `https://api.adoptium.net/v3/binary/latest/21/ga/${os}/${arch}/jre/hotspot/normal/eclipse`,
    `https://api.adoptium.net/v3/binary/version/jdk-21.0.5%2B11/${os}/${arch}/jre/hotspot/normal/eclipse`,
  ];

  let lastErr;
  let ok = false;
  for (const url of sources) {
    for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
      try {
        report({ stage: 'java', text: 'Descargando Java 21…', percent: 0 });
        await downloadFile(url, archive, (got, total) => {
          if (total) report({ stage: 'java', text: 'Descargando Java 21…', percent: (got / total) * 100 });
        });
        ok = true;
      } catch (err) {
        lastErr = err;
        try { fs.rmSync(archive + '.part', { force: true }); } catch {}
      }
    }
    if (ok) break;
  }
  if (!ok) throw new Error(`No se pudo descargar Java 21. Revisa tu internet o antivirus y vuelve a intentar. (${lastErr && lastErr.message})`);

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
