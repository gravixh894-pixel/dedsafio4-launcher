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

// Un Java sirve si, junto a bin/, tiene lib/jvm.cfg y lib/modules (lo que
// faltaba cuando salía "could not open ...\\lib\\jvm.cfg").
function isComplete(bin) {
  const home = path.dirname(path.dirname(bin));
  return ['jvm.cfg', 'modules'].every((f) => fs.existsSync(path.join(home, 'lib', f)));
}

// Borra sin fallar: si Windows lo tiene bloqueado (EPERM/EBUSY), se deja ahí.
function tryRemove(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} }

// Carpetas de Java del launcher dentro de runtime/: "java21" y, si esa quedó
// bloqueada alguna vez, "java21-<número>". La de nombre "java21" va primero.
function javaDirs(runtimeDir) {
  let names = [];
  try { names = fs.readdirSync(runtimeDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch {}
  return names
    .filter((n) => n === 'java21' || /^java21-(tmp-)?\d+$/.test(n))
    .sort((a, b) => (a === 'java21' ? -1 : b === 'java21' ? 1 : b.localeCompare(a)))
    .map((n) => path.join(runtimeDir, n));
}

async function ensureJava(runtimeDir, report) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  // 1) Si ya hay un Java completo, se usa.
  for (const dir of javaDirs(runtimeDir)) {
    const bin = findJavaBinary(dir);
    if (bin && isComplete(bin)) return bin;
  }
  // 2) Los que estén a medias se intentan borrar. Si Windows no deja (EPERM,
  //    algún javaw.exe abierto, el antivirus), no pasa nada: se instala al lado.
  for (const dir of javaDirs(runtimeDir)) tryRemove(dir);
  for (const n of (() => { try { return fs.readdirSync(runtimeDir); } catch { return []; } })()) {
    if (n === 'java21.tmp' || /^java21(-\d+)?\.(zip|tar\.gz)(\.part)?$/.test(n)) tryRemove(path.join(runtimeDir, n));
  }

  const { os, arch } = platformInfo();
  const ext = os === 'windows' ? 'zip' : 'tar.gz';
  const stamp = Date.now();
  const archive = path.join(runtimeDir, `java21-${stamp}.${ext}`);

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
        tryRemove(archive + '.part');
      }
    }
    if (ok) break;
  }
  if (!ok) throw new Error(`No se pudo descargar Java 21. Revisa tu internet o antivirus y vuelve a intentar. (${lastErr && lastErr.message})`);

  report({ stage: 'java', text: 'Instalando Java 21…', percent: 100 });
  // Se descomprime en una carpeta temporal nueva y se renombra al final, así
  // nunca queda un Java a medias. Si "java21" sigue bloqueada, se usa otro nombre.
  const tmp = path.join(runtimeDir, `java21-tmp-${stamp}`);
  fs.mkdirSync(tmp, { recursive: true });
  if (archive.endsWith('.zip')) await extractZip(archive, { dir: tmp });
  else await tar.x({ file: archive, cwd: tmp });
  tryRemove(archive);

  let target = path.join(runtimeDir, 'java21');
  if (fs.existsSync(target)) target = path.join(runtimeDir, `java21-${stamp}`);
  try { fs.renameSync(tmp, target); } catch { target = tmp; }

  const bin = findJavaBinary(target);
  if (!bin || !isComplete(bin)) {
    tryRemove(target);
    throw new Error('Java 21 se descargó incompleto (puede ser el antivirus). Vuelve a darle a JUGAR.');
  }
  if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
  return bin;
}

module.exports = { ensureJava };
