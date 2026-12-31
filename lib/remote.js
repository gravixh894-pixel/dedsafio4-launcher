// Pequeño cliente HTTP para hablar con el servicio de LJJ (config del launcher
// y reportes). Sale por IPv4 igual que LJJ Accounts.
const https = require('https');
const http = require('http');

function call(baseUrl, path, { method = 'GET', body, timeout = 10000, maxChars = 2e6 } = {}) {
  const url = new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/');
  const lib = url.protocol === 'http:' ? http : https;
  const payload = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = lib.request(url, {
      method, family: 4, timeout,
      headers: {
        'user-agent': 'Dedsafio4Launcher',
        ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; if (data.length > maxChars) req.destroy(new Error('Respuesta demasiado grande')); });
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(data); } catch { /* no JSON */ }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(parsed);
        else reject(new Error(parsed.error || `El servicio respondió ${res.statusCode}`));
      });
    });
    req.on('timeout', () => req.destroy(new Error('Sin respuesta. Revisa tu internet.')));
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

module.exports = { call };
