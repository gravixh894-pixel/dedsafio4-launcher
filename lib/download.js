const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Dedsafio4Launcher' } });
  if (!res.ok) throw new Error(`No se pudo leer ${url} (HTTP ${res.status})`);
  return res.json();
}

// Descarga un archivo mostrando progreso. Escribe primero en .part para no
// dejar archivos a medias si se corta la conexión.
async function downloadFile(url, dest, onProgress) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': 'Dedsafio4Launcher' } });
  if (!res.ok || !res.body) throw new Error(`Descarga fallida: ${url} (HTTP ${res.status})`);

  const total = Number(res.headers.get('content-length')) || 0;
  let received = 0;
  const tmp = dest + '.part';
  const body = Readable.fromWeb(res.body);
  body.on('data', (chunk) => {
    received += chunk.length;
    if (onProgress) onProgress(received, total);
  });
  await pipeline(body, fs.createWriteStream(tmp));
  fs.renameSync(tmp, dest);
  return dest;
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    fs.createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });
}

module.exports = { getJson, downloadFile, sha1File };
