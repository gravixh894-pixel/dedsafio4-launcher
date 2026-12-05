// Cliente de LJJ Accounts para el proceso principal del launcher.
//
// Las peticiones salen siempre por IPv4: el servidor de Minecraft compara la
// IP con la que se entra al juego, que casi siempre es IPv4. Si el launcher
// hablara con LJJ Accounts por IPv6, las dos IPs no coincidirían.
const https = require('https');
const http = require('http');
const { safeStorage } = require('electron');

function request(baseUrl, path, body) {
  const url = new URL(path, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/');
  const lib = url.protocol === 'http:' ? http : https;
  const payload = JSON.stringify(body || {});
  return new Promise((resolve, reject) => {
    const req = lib.request(url, {
      method: 'POST',
      family: 4,
      timeout: 15000,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), 'user-agent': 'Dedsafio4Launcher' },
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(data); } catch { /* respuesta no JSON */ }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(parsed);
        else {
          const err = new Error(parsed.error || `LJJ Accounts respondió ${res.statusCode}`);
          err.status = res.statusCode;
          reject(err);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('LJJ Accounts no respondió. Revisa tu internet.')));
    req.on('error', (e) => reject(e.code === 'ENOTFOUND' || e.code === 'ECONNREFUSED'
      ? new Error('No se pudo conectar con LJJ Accounts. Revisa tu internet.') : e));
    req.end(payload);
  });
}

function seal(text) {
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64');
  return 'raw:' + text;
}
function unseal(value) {
  if (!value) return null;
  try {
    if (value.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
    return value.slice(4);
  } catch { return null; }
}

function createAccountsClient(baseUrl) {
  const enabled = !!baseUrl;
  return {
    enabled,
    check: (username) => request(baseUrl, 'v1/check', { username }),
    register: (username, email, password) => request(baseUrl, 'v1/register', { username, email, password }),
    login: (login, password) => request(baseUrl, 'v1/login', { login, password }),
    session: (token) => request(baseUrl, 'v1/session', { token }),
    logout: (token) => request(baseUrl, 'v1/logout', { token }).catch(() => {}),
  };
}

module.exports = { createAccountsClient, seal, unseal };
