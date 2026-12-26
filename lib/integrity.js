// Revisa que los .jar de Minecraft (librerías y cliente) no estén cortados.
// Un jar a medias (descarga interrumpida, antivirus) hace que Fabric falle con
// "ZipException: zip END header not found". Los rotos se borran y
// minecraft-launcher-core los vuelve a bajar al lanzar.
const fs = require('fs');
const path = require('path');

// Todo zip válido termina con el registro "fin de directorio" (PK\x05\x06)
// dentro de los últimos 65 557 bytes.
function jarOk(file) {
  let fd;
  try {
    const { size } = fs.statSync(file);
    if (size < 22) return false;
    const len = Math.min(size, 65557);
    const buf = Buffer.alloc(len);
    fd = fs.openSync(file, 'r');
    fs.readSync(fd, buf, 0, len, size - len);
    for (let i = len - 22; i >= 0; i--) {
      if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}

function walkJars(dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkJars(p, out);
    else if (e.name.endsWith('.jar')) out.push(p);
  }
  return out;
}

// Devuelve la lista de jars rotos que se borraron.
function removeBrokenJars(gameDir) {
  const broken = [];
  for (const sub of ['libraries', 'versions']) {
    for (const jar of walkJars(path.join(gameDir, sub))) {
      if (jarOk(jar)) continue;
      try { fs.rmSync(jar, { force: true }); broken.push(jar); } catch {}
    }
  }
  return broken;
}

module.exports = { removeBrokenJars, jarOk };
