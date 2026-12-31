// LJJ Accounts — cuentas para jugadores no premium de Peaksafio 1.
//
// El launcher registra e inicia sesión aquí; cada inicio de sesión guarda la
// IP desde la que se jugó. El mod del servidor pregunta en /v1/verify si el
// nombre que entra está registrado y si llega desde esa IP.
//
// Rutas (todas responden JSON):
//   POST /v1/check     { username }                  -> { registered }
//   POST /v1/register  { username, email, password } -> { token, username }
//   POST /v1/login     { login, password }           -> { token, username }   (login = nombre o correo)
//   POST /v1/session   { token }                     -> { username }          (renueva la IP)
//   POST /v1/logout    { token }                     -> { ok }
//   GET  /v1/verify?username=&ip=   (Authorization: Bearer SERVER_KEY) -> { registered, allowed, whitelisted, reason }
//   GET  /v1/launcher-config                      -> lo que el launcher muestra (evento, directo, redes, creadores, anuncio, servidor…)
//   POST /v1/report    { username, version, note, system, log } -> { ok, id }
//   POST /v1/head      { token, head }  head = PNG 8×8 en base64 (cara de la skin) o null para quitarla
//   GET  /v1/heads?names=a,b,c          -> { heads: { nombre_en_minusculas: base64 } }
//   POST /v1/capes        { token }            -> { capes: [{ id, name, png }], active }
//   POST /v1/capes/redeem { token, code }      -> { ok, cape }   canjea un código de capa
//   POST /v1/capes/wear   { token, id }        -> { ok }         id null = sin capa
//   POST /v1/capes/link   { token, mcToken }   -> { ok, name }   cuenta premium: la capa sale con su nombre de Minecraft
//   GET  /csl/capes/<nombre>.png               capa puesta de ese jugador (la lee CustomSkinLoader)
//
// Panel de administración (Authorization: Bearer ADMIN_KEY):
//   GET  /admin                              página del panel
//   GET  /v1/admin/accounts?q=&page=         lista y búsqueda
//   POST /v1/admin/accounts/:id/unlock       quita el bloqueo por intentos fallidos
//   POST /v1/admin/accounts/:id/clear-ip     borra la IP guardada (el servidor lo saca hasta que vuelva a abrir el launcher)
//   POST /v1/admin/accounts/:id/logout       cierra todas sus sesiones
//   POST /v1/admin/accounts/:id/password     { password } cambia la contraseña y cierra sus sesiones
//   POST /v1/admin/accounts/:id/delete       borra la cuenta y deja el nombre libre
//   GET  /v1/admin/config  ·  POST /v1/admin/config { config }   configuración del launcher
//   GET  /v1/admin/reports  ·  GET /v1/admin/reports/:id  ·  POST /v1/admin/reports/:id/delete
//   GET  /v1/admin/capes  ·  POST /v1/admin/capes { name, png }  ·  POST /v1/admin/capes/:id/delete
//   POST /v1/admin/capes/:id/codes { hours, uses }  (hours 0 = no vence, uses 0 = sin límite)
//   POST /v1/admin/codes/:code/delete

const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const PBKDF2_ITERATIONS = 100000; // máximo que permite Cloudflare Workers
const SESSION_DAYS = 30;
const MAX_FAILED = 5;
const LOCK_MINUTES = 10;

import { ADMIN_HTML } from './admin.js';

const enc = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
const fail = (message, status = 400) => json({ error: message }, status);

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return toHex(a);
}
async function sha256(text) {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}
async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return toHex(bits);
}
function sameText(a, b) {
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
  if (x.length !== y.length) return false;
  return crypto.subtle.timingSafeEqual ? crypto.subtle.timingSafeEqual(x, y) : x.every((v, i) => v === y[i]);
}

function clientIp(request) {
  return normalizeIp(request.headers.get('CF-Connecting-IP') || '');
}
function normalizeIp(ip) {
  ip = String(ip || '').trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip.toLowerCase();
}

async function readBody(request) {
  try { return await request.json(); } catch { return {}; }
}

async function createSession(env, accountId) {
  const token = randomHex(32);
  const now = Date.now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), accountId, now, now + SESSION_DAYS * 864e5).run();
  return token;
}

async function touchIp(env, accountId, ip) {
  await env.DB.prepare('UPDATE accounts SET last_ip = ?, last_login = ? WHERE id = ?').bind(ip, Date.now(), accountId).run();
}

// ---------- Rutas ----------

async function check(request, env) {
  const { username } = await readBody(request);
  if (!NAME_RE.test(username || '')) return fail('Nombre no válido.');
  const row = await env.DB.prepare('SELECT 1 FROM accounts WHERE username_lower = ?').bind(username.toLowerCase()).first();
  return json({ registered: !!row });
}

async function register(request, env) {
  const body = await readBody(request);
  const username = String(body.username || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!NAME_RE.test(username)) return fail('El nombre debe tener de 3 a 16 caracteres: letras, números o guion bajo.');
  if (!EMAIL_RE.test(email)) return fail('Escribe un correo válido.');
  if (password.length < 8 || password.length > 128) return fail('La contraseña debe tener al menos 8 caracteres.');

  const ip = clientIp(request);
  const since = Date.now() - 864e5;
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM registrations WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (recent && recent.n >= Number(env.MAX_REGISTRATIONS_PER_IP || 5)) {
    return fail('Se crearon demasiadas cuentas desde esta conexión. Intenta mañana.', 429);
  }

  const taken = await env.DB.prepare('SELECT username_lower, email FROM accounts WHERE username_lower = ? OR email = ?')
    .bind(username.toLowerCase(), email).first();
  if (taken) {
    return taken.username_lower === username.toLowerCase()
      ? fail('Ese nombre ya está registrado. Inicia sesión con su contraseña.', 409)
      : fail('Ese correo ya tiene una cuenta.', 409);
  }

  const salt = randomHex(16);
  const hash = await hashPassword(password, salt);
  const now = Date.now();
  const res = await env.DB.prepare(
    'INSERT INTO accounts (username, username_lower, email, pass_hash, pass_salt, last_ip, last_login, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(username, username.toLowerCase(), email, hash, salt, ip, now, now).run();
  await env.DB.prepare('INSERT INTO registrations (ip, at) VALUES (?, ?)').bind(ip, now).run();

  const token = await createSession(env, res.meta.last_row_id);
  return json({ token, username });
}

async function login(request, env) {
  const body = await readBody(request);
  const id = String(body.login || body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!id || !password) return fail('Escribe tu nombre o correo y tu contraseña.');

  const acc = await env.DB.prepare('SELECT * FROM accounts WHERE username_lower = ? OR email = ?').bind(id, id).first();
  // Mismo mensaje si no existe o si la contraseña está mal.
  const wrong = () => fail('Nombre, correo o contraseña incorrectos.', 401);
  if (!acc) return wrong();

  const now = Date.now();
  if (acc.locked_until > now) {
    const min = Math.ceil((acc.locked_until - now) / 60000);
    return fail(`Demasiados intentos fallidos. Espera ${min} minuto${min === 1 ? '' : 's'}.`, 429);
  }

  const hash = await hashPassword(password, acc.pass_salt);
  if (!sameText(hash, acc.pass_hash)) {
    const failed = acc.failed_attempts + 1;
    const lock = failed >= MAX_FAILED ? now + LOCK_MINUTES * 60000 : 0;
    await env.DB.prepare('UPDATE accounts SET failed_attempts = ?, locked_until = ? WHERE id = ?')
      .bind(lock ? 0 : failed, lock, acc.id).run();
    return wrong();
  }

  await env.DB.prepare('UPDATE accounts SET failed_attempts = 0, locked_until = 0 WHERE id = ?').bind(acc.id).run();
  await touchIp(env, acc.id, clientIp(request));
  const token = await createSession(env, acc.id);
  return json({ token, username: acc.username });
}

async function findSession(env, token) {
  if (!/^[a-f0-9]{64}$/.test(token || '')) return null;
  return env.DB.prepare(
    'SELECT s.account_id, s.expires_at, a.username FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?'
  ).bind(await sha256(token)).first();
}

async function session(request, env) {
  const { token } = await readBody(request);
  const s = await findSession(env, token);
  if (!s || s.expires_at < Date.now()) return fail('Tu sesión de LJJ Accounts expiró. Inicia sesión otra vez.', 401);
  await touchIp(env, s.account_id, clientIp(request));
  return json({ username: s.username });
}

async function logout(request, env) {
  const { token } = await readBody(request);
  if (/^[a-f0-9]{64}$/.test(token || '')) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  }
  return json({ ok: true });
}

// ---------- Cabezas de las skins (pestaña JUGADORES del launcher) ----------
// El launcher sube la cara (8×8, con la capa del sombrero) de la skin que el
// jugador se puso, y la pestaña JUGADORES las pide todas juntas.
const HEAD_MAX_BYTES = 2048;
const HEADS_MAX_NAMES = 300;

async function ensureHeadsTable(env) {
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS heads (username_lower TEXT PRIMARY KEY, username TEXT NOT NULL, png TEXT NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
}

function validHead(b64) {
  if (typeof b64 !== 'string' || b64.length > Math.ceil(HEAD_MAX_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return false;
  let bin;
  try { bin = atob(b64); } catch { return false; }
  const b = (i) => bin.charCodeAt(i);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bin.length < 33 || sig.some((v, i) => b(i) !== v)) return false;
  if (bin.slice(12, 16) !== 'IHDR') return false;
  const u32 = (i) => ((b(i) << 24) | (b(i + 1) << 16) | (b(i + 2) << 8) | b(i + 3)) >>> 0;
  return u32(16) === 8 && u32(20) === 8;
}

async function putHead(request, env) {
  const { token, head } = await readBody(request);
  const s = await findSession(env, token);
  if (!s || s.expires_at < Date.now()) return fail('Tu sesión de LJJ Accounts expiró. Inicia sesión otra vez.', 401);
  await ensureHeadsTable(env);
  if (head === null || head === undefined || head === '') {
    await env.DB.prepare('DELETE FROM heads WHERE username_lower = ?').bind(s.username.toLowerCase()).run();
    return json({ ok: true, removed: true });
  }
  if (!validHead(head)) return fail('La cabeza de la skin no es válida.');
  await env.DB.prepare(
    'INSERT INTO heads (username_lower, username, png, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(username_lower) DO UPDATE SET username = excluded.username, png = excluded.png, updated_at = excluded.updated_at'
  ).bind(s.username.toLowerCase(), s.username, head, Date.now()).run();
  return json({ ok: true });
}

async function getHeads(env, url) {
  const names = [...new Set((url.searchParams.get('names') || '').split(',')
    .map((n) => n.trim().toLowerCase()).filter((n) => NAME_RE.test(n)))].slice(0, HEADS_MAX_NAMES);
  const heads = {};
  if (names.length) {
    try {
      // D1 acepta hasta 100 valores por consulta.
      for (let i = 0; i < names.length; i += 100) {
        const part = names.slice(i, i + 100);
        const rows = await env.DB.prepare(
          `SELECT username_lower, png FROM heads WHERE username_lower IN (${part.map(() => '?').join(',')})`
        ).bind(...part).all();
        for (const r of rows.results) heads[r.username_lower] = r.png;
      }
    } catch (err) {
      // Si la tabla todavía no existe (nadie ha subido una skin), no hay cabezas.
      if (!/no such table/i.test(String(err && err.message))) throw err;
    }
  }
  return new Response(JSON.stringify({ heads }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120' },
  });
}

// ---------- Capas con código ----------
// El organizador sube capas en el panel y genera códigos (con vencimiento y
// cupos). Cada jugador canjea el código en el launcher y elige qué capa ponerse.
// CustomSkinLoader pide /csl/capes/<nombre>.png, así todos ven la capa en el juego.
const CAPE_MAX_BYTES = 1024 * 1024;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

async function ensureCapeTables(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS capes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, png TEXT NOT NULL, created_at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS cape_codes (code TEXT PRIMARY KEY, cape_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, max_uses INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS cape_owners (username_lower TEXT NOT NULL, cape_id INTEGER NOT NULL, code TEXT, claimed_at INTEGER NOT NULL, PRIMARY KEY (username_lower, cape_id))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS cape_active (username_lower TEXT PRIMARY KEY, cape_id INTEGER NOT NULL)'),
    // Cuentas premium: nombre de Minecraft (comprobado con Mojang) -> cuenta de LJJ.
    env.DB.prepare('CREATE TABLE IF NOT EXISTS cape_names (mc_lower TEXT PRIMARY KEY, mc_name TEXT NOT NULL, mc_uuid TEXT, username_lower TEXT NOT NULL, updated_at INTEGER NOT NULL)'),
  ]);
}

// Lo que escribe el jugador: sin espacios ni guiones y en mayúsculas.
const codeKey = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32);
const showCode = (k) => (/^LJJ[A-Z0-9]{8}$/.test(k) ? `LJJ-${k.slice(3, 7)}-${k.slice(7)}` : k);
function newCode() {
  const b = new Uint8Array(8); crypto.getRandomValues(b);
  return 'LJJ' + [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}

function validCape(b64) {
  if (typeof b64 !== 'string' || b64.length > Math.ceil(CAPE_MAX_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return 'La capa tiene que pesar menos de 1 MB.';
  let bin;
  try { bin = atob(b64); } catch { return 'La imagen está dañada.'; }
  const b = (i) => bin.charCodeAt(i);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bin.length < 33 || sig.some((v, i) => b(i) !== v) || bin.slice(12, 16) !== 'IHDR') return 'La capa tiene que ser un archivo PNG.';
  const u32 = (i) => ((b(i) << 24) | (b(i + 1) << 16) | (b(i + 2) << 8) | b(i + 3)) >>> 0;
  const w = u32(16), h = u32(20);
  // Cualquier tamaño con la forma de una capa (el doble de ancho que de alto), o la de OptiFine.
  // El panel convierte cualquier otra imagen a esta forma antes de subirla.
  const normal = w === h * 2 && w >= 22 && w <= 2048;
  const optifine = w * 22 === h * 46 && w <= 2024;
  return normal || optifine ? null : `La capa mide ${w}×${h}; tiene que ser el doble de ancha que de alta.`;
}

async function sessionUser(env, token) {
  const s = await findSession(env, token);
  if (!s || s.expires_at < Date.now()) return null;
  return s.username;
}

async function myCapes(request, env) {
  const { token } = await readBody(request);
  const user = await sessionUser(env, token);
  if (!user) return fail('Tu sesión de LJJ Accounts expiró. Inicia sesión otra vez.', 401);
  await ensureCapeTables(env);
  const lower = user.toLowerCase();
  const rows = await env.DB.prepare('SELECT c.id, c.name, c.png FROM cape_owners o JOIN capes c ON c.id = o.cape_id WHERE o.username_lower = ? ORDER BY o.claimed_at').bind(lower).all();
  const act = await env.DB.prepare('SELECT cape_id FROM cape_active WHERE username_lower = ?').bind(lower).first();
  const active = act && rows.results.some((r) => r.id === act.cape_id) ? act.cape_id : null;
  return json({ capes: rows.results, active });
}

async function redeemCape(request, env) {
  const { token, code } = await readBody(request);
  const user = await sessionUser(env, token);
  if (!user) return fail('Tu sesión de LJJ Accounts expiró. Inicia sesión otra vez.', 401);
  await ensureCapeTables(env);
  const key = codeKey(code);
  const now = Date.now();
  const row = key && await env.DB.prepare('SELECT k.code, k.cape_id, k.expires_at, k.max_uses, k.uses, c.name, c.png FROM cape_codes k JOIN capes c ON c.id = k.cape_id WHERE k.code = ?').bind(key).first();
  if (!row) return fail('Ese código no existe. Revisa que esté bien escrito.', 404);
  const lower = user.toLowerCase();
  const owned = await env.DB.prepare('SELECT 1 AS x FROM cape_owners WHERE username_lower = ? AND cape_id = ?').bind(lower, row.cape_id).first();
  if (owned) return fail(`Ya tienes la capa "${row.name}".`, 409);
  if (row.expires_at && row.expires_at <= now) return fail('Ese código ya venció.', 410);
  // Suma el uso solo si todavía quedan cupos (así dos canjes a la vez no pasan del límite).
  const res = await env.DB.prepare('UPDATE cape_codes SET uses = uses + 1 WHERE code = ? AND (max_uses = 0 OR uses < max_uses) AND (expires_at = 0 OR expires_at > ?)').bind(key, now).run();
  if (!res.meta || !res.meta.changes) return fail('Ese código ya no tiene cupos: lo reclamaron todos.', 410);
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO cape_owners (username_lower, cape_id, code, claimed_at) VALUES (?, ?, ?, ?)').bind(lower, row.cape_id, key, now),
    env.DB.prepare('INSERT INTO cape_active (username_lower, cape_id) VALUES (?, ?) ON CONFLICT(username_lower) DO UPDATE SET cape_id = excluded.cape_id').bind(lower, row.cape_id),
  ]);
  return json({ ok: true, cape: { id: row.cape_id, name: row.name, png: row.png } });
}

async function wearCape(request, env) {
  const { token, id } = await readBody(request);
  const user = await sessionUser(env, token);
  if (!user) return fail('Tu sesión de LJJ Accounts expiró. Inicia sesión otra vez.', 401);
  await ensureCapeTables(env);
  const lower = user.toLowerCase();
  if (id === null || id === undefined || id === '') {
    await env.DB.prepare('DELETE FROM cape_active WHERE username_lower = ?').bind(lower).run();
    return json({ ok: true });
  }
  const owned = await env.DB.prepare('SELECT 1 AS x FROM cape_owners WHERE username_lower = ? AND cape_id = ?').bind(lower, Number(id)).first();
  if (!owned) return fail('No tienes esa capa.', 403);
  await env.DB.prepare('INSERT INTO cape_active (username_lower, cape_id) VALUES (?, ?) ON CONFLICT(username_lower) DO UPDATE SET cape_id = excluded.cape_id').bind(lower, Number(id)).run();
  return json({ ok: true });
}

// Cuenta premium (Microsoft): el launcher manda el token de Minecraft del
// jugador; se pregunta a Mojang de quién es, así nadie puede ponerle su capa
// a otro nombre. Desde ahí la capa de esta cuenta de LJJ sale con ese nombre.
async function linkCapeName(request, env) {
  const { token, mcToken } = await readBody(request);
  const user = await sessionUser(env, token);
  if (!user) return fail('Tu sesión de LJJ Accounts expiró. Inicia sesión otra vez.', 401);
  if (typeof mcToken !== 'string' || mcToken.length < 20 || mcToken.length > 4096) return fail('Falta la sesión de Minecraft.');
  const r = await fetch('https://api.minecraftservices.com/minecraft/profile', { headers: { authorization: `Bearer ${mcToken}` } });
  if (!r.ok) return fail('No se pudo comprobar tu cuenta de Minecraft. Vuelve a iniciar sesión con Microsoft.', 401);
  const prof = await r.json().catch(() => ({}));
  if (!prof || typeof prof.name !== 'string' || !NAME_RE.test(prof.name)) return fail('Tu cuenta de Microsoft no tiene un perfil de Minecraft.', 400);
  await ensureCapeTables(env);
  const lower = user.toLowerCase();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM cape_names WHERE username_lower = ? AND mc_lower <> ?').bind(lower, prof.name.toLowerCase()),
    env.DB.prepare('INSERT INTO cape_names (mc_lower, mc_name, mc_uuid, username_lower, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(mc_lower) DO UPDATE SET mc_name = excluded.mc_name, mc_uuid = excluded.mc_uuid, username_lower = excluded.username_lower, updated_at = excluded.updated_at')
      .bind(prof.name.toLowerCase(), prof.name, String(prof.id || ''), lower, Date.now()),
  ]);
  return json({ ok: true, name: prof.name });
}

async function capeImage(env, name) {
  const notFound = () => new Response('', { status: 404, headers: { 'cache-control': 'public, max-age=60' } });
  if (!NAME_RE.test(name)) return notFound();
  let row;
  try {
    const lower = name.toLowerCase();
    const link = await env.DB.prepare('SELECT username_lower FROM cape_names WHERE mc_lower = ?').bind(lower).first();
    row = await env.DB.prepare('SELECT c.png FROM cape_active a JOIN capes c ON c.id = a.cape_id JOIN cape_owners o ON o.username_lower = a.username_lower AND o.cape_id = a.cape_id WHERE a.username_lower = ?').bind(link ? link.username_lower : lower).first();
  } catch (err) {
    if (/no such table/i.test(String(err && err.message))) return notFound();
    throw err;
  }
  if (!row) return notFound();
  const bin = atob(row.png); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=60' } });
}

async function adminCapes(request, env, url) {
  await ensureCapeTables(env);
  const now = Date.now();
  if (request.method === 'GET' && url.pathname === '/v1/admin/capes') {
    const capes = (await env.DB.prepare('SELECT c.id, c.name, c.png, c.created_at, (SELECT COUNT(*) FROM cape_owners o WHERE o.cape_id = c.id) AS owners FROM capes c ORDER BY c.id DESC').all()).results;
    const codes = (await env.DB.prepare('SELECT code, cape_id, expires_at, max_uses, uses, created_at FROM cape_codes ORDER BY created_at DESC').all()).results;
    for (const c of capes) c.codes = codes.filter((k) => k.cape_id === c.id).map((k) => ({ ...k, code: showCode(k.code), key: k.code }));
    return json({ capes, now });
  }
  if (request.method === 'POST' && url.pathname === '/v1/admin/capes') {
    const { name, png } = await readBody(request);
    const n = str(name, 40);
    if (!n) return fail('Ponle un nombre a la capa.');
    const bad = validCape(png);
    if (bad) return fail(bad);
    const res = await env.DB.prepare('INSERT INTO capes (name, png, created_at) VALUES (?, ?, ?)').bind(n, png, now).run();
    return json({ ok: true, id: res.meta.last_row_id });
  }
  let m = url.pathname.match(/^\/v1\/admin\/capes\/(\d+)\/delete$/);
  if (request.method === 'POST' && m) {
    const id = Number(m[1]);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM cape_active WHERE cape_id = ?').bind(id),
      env.DB.prepare('DELETE FROM cape_owners WHERE cape_id = ?').bind(id),
      env.DB.prepare('DELETE FROM cape_codes WHERE cape_id = ?').bind(id),
      env.DB.prepare('DELETE FROM capes WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }
  m = url.pathname.match(/^\/v1\/admin\/capes\/(\d+)\/codes$/);
  if (request.method === 'POST' && m) {
    const id = Number(m[1]);
    if (!(await env.DB.prepare('SELECT 1 AS x FROM capes WHERE id = ?').bind(id).first())) return fail('Esa capa ya no existe.', 404);
    const { hours, uses } = await readBody(request);
    const h = Number(hours), u = Number(uses);
    if (!Number.isFinite(h) || h < 0 || h > 24 * 3650) return fail('La duración no es válida.');
    if (!Number.isInteger(u) || u < 0 || u > 100000) return fail('La cantidad de personas no es válida.');
    const expires = h ? now + Math.round(h * 3600e3) : 0;
    let code;
    for (let i = 0; i < 5 && !code; i++) {
      const c = newCode();
      const r = await env.DB.prepare('INSERT OR IGNORE INTO cape_codes (code, cape_id, expires_at, max_uses, uses, created_at) VALUES (?, ?, ?, ?, 0, ?)').bind(c, id, expires, u, now).run();
      if (r.meta && r.meta.changes) code = c;
    }
    if (!code) return fail('No se pudo generar el código. Intenta otra vez.', 500);
    return json({ ok: true, code: showCode(code), expires_at: expires, max_uses: u });
  }
  m = url.pathname.match(/^\/v1\/admin\/codes\/([A-Za-z0-9-]+)\/delete$/);
  if (request.method === 'POST' && m) {
    await env.DB.prepare('DELETE FROM cape_codes WHERE code = ?').bind(codeKey(m[1])).run();
    return json({ ok: true });
  }
  return fail('Ruta no encontrada.', 404);
}

async function verify(request, env, url) {
  const auth = request.headers.get('Authorization') || '';
  if (!env.SERVER_KEY || !sameText(auth, `Bearer ${env.SERVER_KEY}`)) return fail('No autorizado.', 401);

  const username = url.searchParams.get('username') || '';
  const ip = normalizeIp(url.searchParams.get('ip'));
  if (!NAME_RE.test(username) || !ip) return fail('Faltan datos.');

  const cfg = await getConfig(env);
  const wl = cfg.whitelist || {};
  const whitelisted = !wl.enabled || (wl.names || []).some((n) => n.toLowerCase() === username.toLowerCase());

  const acc = await env.DB.prepare('SELECT last_ip, last_login FROM accounts WHERE username_lower = ?').bind(username.toLowerCase()).first();
  if (!acc) return json({ registered: false, allowed: true, whitelisted, reason: whitelisted ? 'not_registered' : 'not_whitelisted' });

  const maxAge = Number(env.IP_MAX_AGE_HOURS || 720) * 3600e3;
  if (!acc.last_ip || acc.last_ip !== ip) return json({ registered: true, allowed: false, whitelisted, reason: 'ip_mismatch' });
  if (!acc.last_login || Date.now() - acc.last_login > maxAge) return json({ registered: true, allowed: false, whitelisted, reason: 'expired' });
  return json({ registered: true, allowed: true, whitelisted, reason: whitelisted ? 'ok' : 'not_whitelisted' });
}

// ---------- Configuración del launcher ----------
// Se guarda como un JSON en la tabla settings. sanitizeConfig limpia todo lo
// que llega del panel para que el launcher nunca reciba datos raros.

const PLATFORMS = ['kick', 'youtube', 'tiktok', 'twitch'];
const ROLE_ICON_NAMES = ['corona', 'espada', 'escudo', 'corazon', 'estrella', 'pico', 'llama', 'calavera', 'rayo', 'hoja', 'gema', 'ojo', 'cruz', 'martillo'];

const DEFAULT_CONFIG = {
  event: { label: 'INSCRIPCIONES ABIERTAS', start: '' },
  live: { on: false, url: '', label: 'EN VIVO' },
  links: { discord: '', youtube: '', tiktok: '', kick: '', twitch: '', instagram: '', x: '' },
  creators: [],
  roleStyles: [],
  players: [],
  playersOrder: ['nutria', 'paga', 'invitado'],
  nutriasFirst: 'rol',
  credits: [],
  announcement: { id: '', text: '', level: 'info' },
  server: { address: '' },
  admins: [],
  whitelist: { enabled: false, names: [] },
  options: '',
};

const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const httpUrl = (v) => { const u = str(v, 400); return /^https:\/\/[^\s]+$/i.test(u) ? u : ''; };
const names = (list, max) => [...new Set((Array.isArray(list) ? list : String(list || '').split(/[\s,]+/))
  .map((n) => str(n, 16)).filter((n) => NAME_RE.test(n)))].slice(0, max);

function sanitizeConfig(c) {
  c = c && typeof c === 'object' ? c : {};
  const e = c.event || {}, l = c.live || {}, k = c.links || {}, a = c.announcement || {}, w = c.whitelist || {};
  const start = str(e.start, 40);
  const links = {};
  for (const key of Object.keys(DEFAULT_CONFIG.links)) links[key] = httpUrl(k[key]);
  return {
    event: { label: str(e.label, 40) || DEFAULT_CONFIG.event.label, start: start && !isNaN(Date.parse(start)) ? new Date(start).toISOString() : '' },
    live: { on: !!l.on, url: httpUrl(l.url), label: str(l.label, 24) || 'EN VIVO' },
    links,
    creators: (Array.isArray(c.creators) ? c.creators : []).slice(0, 60).map((x) => {
      const url = httpUrl(x && x.url);
      let platform = PLATFORMS.includes(x && x.platform) ? x.platform : '';
      if (!platform && url) platform = PLATFORMS.find((p) => url.toLowerCase().includes(p === 'youtube' ? 'youtu' : p)) || '';
      return { name: str(x && x.name, 16), role: str(x && x.role, 40), url, platform };
    }).filter((x) => NAME_RE.test(x.name)),
    roleStyles: (Array.isArray(c.roleStyles) ? c.roleStyles : []).slice(0, 60).map((x) => ({
      role: str(x && x.role, 40),
      color: /^#[0-9a-f]{6}$/i.test((x && x.color) || '') ? x.color.toLowerCase() : '',
      icon: ROLE_ICON_NAMES.includes(x && x.icon) ? x.icon : '',
    })).filter((x) => x.role && (x.color || x.icon)),
    players: (Array.isArray(c.players) ? c.players : []).slice(0, 400).map((x) => ({
      name: str(x && x.name, 16), role: str(x && x.role, 40),
      group: ['paga', 'nutria'].includes(x && x.group) ? x.group : 'invitado',
      ...((x && x.group) === 'nutria' ? { nutria: x.nutria === 'mod' ? 'mod' : 'rol' } : {}),
    })).filter((x) => NAME_RE.test(x.name)),
    playersOrder: (() => {
      const all = ['nutria', 'paga', 'invitado'];
      const o = [...new Set((Array.isArray(c.playersOrder) ? c.playersOrder : []).filter((g) => all.includes(g)))];
      return [...o, ...all.filter((g) => !o.includes(g))];
    })(),
    nutriasFirst: c.nutriasFirst === 'mod' ? 'mod' : 'rol',
    credits: (Array.isArray(c.credits) ? c.credits : []).slice(0, 60).map((x) => ({
      name: str(x && x.name, 32), role: str(x && x.role, 60), url: httpUrl(x && x.url),
    })).filter((x) => x.name),
    announcement: { id: str(a.id, 40), text: str(a.text, 280), level: ['info', 'warn', 'hot'].includes(a.level) ? a.level : 'info' },
    server: { address: str((c.server || {}).address, 120).replace(/[^A-Za-z0-9.:\-\[\]]/g, '') },
    admins: names(c.admins, 20),
    whitelist: { enabled: !!w.enabled, names: names(w.names, 2000) },
    options: str(c.options, 20000),
  };
}

async function getConfig(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'launcher'").first();
  if (!row) return sanitizeConfig(DEFAULT_CONFIG);
  try { return sanitizeConfig(JSON.parse(row.value)); } catch { return sanitizeConfig(DEFAULT_CONFIG); }
}

async function launcherConfig(request, env) {
  const cfg = await getConfig(env);
  delete cfg.whitelist; // la lista blanca solo la ve el servidor
  return new Response(JSON.stringify(cfg), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=30' },
  });
}

async function report(request, env) {
  const ip = clientIp(request);
  const hour = Date.now() - 3600e3;
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE ip = ? AND created_at > ?').bind(ip, hour).first();
  if (recent && recent.n >= 5) return fail('Ya mandaste varios reportes. Espera un rato.', 429);
  const b = await readBody(request);
  const res = await env.DB.prepare('INSERT INTO reports (username, version, note, system, log, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(str(b.username, 16), str(b.version, 20), str(b.note, 1000), str(b.system, 2000), String(b.log || '').slice(-120000), ip, Date.now()).run();
  // Se guardan los últimos 300.
  await env.DB.prepare('DELETE FROM reports WHERE id NOT IN (SELECT id FROM reports ORDER BY id DESC LIMIT 300)').run();
  return json({ ok: true, id: res.meta.last_row_id });
}

// ---------- Panel de administración ----------

function adminAuthorized(request, env) {
  const auth = request.headers.get('Authorization') || '';
  return !!env.ADMIN_KEY && sameText(auth, `Bearer ${env.ADMIN_KEY}`);
}

const PAGE_SIZE = 50;

async function adminList(request, env, url) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const where = q ? 'WHERE username_lower LIKE ?1 OR email LIKE ?1 OR last_ip LIKE ?1' : '';
  const binds = q ? [like] : [];
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM accounts ${where}`).bind(...binds).first();
  const rows = await env.DB.prepare(
    `SELECT id, username, email, last_ip, last_login, created_at, failed_attempts, locked_until,
            (SELECT COUNT(*) FROM sessions s WHERE s.account_id = accounts.id AND s.expires_at > ?${q ? 2 : 1}) AS sessions
     FROM accounts ${where} ORDER BY created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`
  ).bind(...binds, Date.now()).all();
  const week = Date.now() - 7 * 864e5;
  const stats = await env.DB.prepare(
    'SELECT COUNT(*) AS total, SUM(CASE WHEN last_login > ? THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN locked_until > ? THEN 1 ELSE 0 END) AS locked FROM accounts'
  ).bind(week, Date.now()).first();
  return json({
    accounts: rows.results,
    total: total.n,
    page,
    pages: Math.max(1, Math.ceil(total.n / PAGE_SIZE)),
    stats: { total: stats.total || 0, active: stats.active || 0, locked: stats.locked || 0 },
    now: Date.now(),
  });
}

async function adminAction(request, env, id, action) {
  const acc = await env.DB.prepare('SELECT id, username FROM accounts WHERE id = ?').bind(id).first();
  if (!acc) return fail('Esa cuenta ya no existe.', 404);
  if (action === 'unlock') {
    await env.DB.prepare('UPDATE accounts SET failed_attempts = 0, locked_until = 0 WHERE id = ?').bind(id).run();
  } else if (action === 'clear-ip') {
    await env.DB.prepare('UPDATE accounts SET last_ip = NULL WHERE id = ?').bind(id).run();
  } else if (action === 'logout') {
    await env.DB.prepare('DELETE FROM sessions WHERE account_id = ?').bind(id).run();
  } else if (action === 'password') {
    const { password } = await readBody(request);
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return fail('La contraseña nueva debe tener al menos 8 caracteres.');
    }
    const salt = randomHex(16);
    await env.DB.prepare('UPDATE accounts SET pass_hash = ?, pass_salt = ?, failed_attempts = 0, locked_until = 0 WHERE id = ?')
      .bind(await hashPassword(password, salt), salt, id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE account_id = ?').bind(id).run();
  } else if (action === 'delete') {
    await env.DB.prepare('DELETE FROM sessions WHERE account_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(id).run();
  } else {
    return fail('Acción desconocida.', 404);
  }
  return json({ ok: true, username: acc.username });
}

async function admin(request, env, url) {
  if (!env.ADMIN_KEY) return fail('El panel está apagado: falta guardar ADMIN_KEY.', 503);
  if (!adminAuthorized(request, env)) return fail('Clave de administrador incorrecta.', 401);
  if (request.method === 'GET' && url.pathname === '/v1/admin/accounts') return adminList(request, env, url);
  if (url.pathname === '/v1/admin/config') {
    if (request.method === 'GET') return json({ config: await getConfig(env) });
    if (request.method === 'POST') {
      const { config } = await readBody(request);
      const clean = sanitizeConfig(config);
      await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('launcher', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
        .bind(JSON.stringify(clean), Date.now()).run();
      return json({ ok: true, config: clean });
    }
  }
  if (request.method === 'GET' && url.pathname === '/v1/admin/reports') {
    const rows = await env.DB.prepare('SELECT id, username, version, note, ip, created_at, length(log) AS size FROM reports ORDER BY id DESC LIMIT 100').all();
    return json({ reports: rows.results, now: Date.now() });
  }
  const r = url.pathname.match(/^\/v1\/admin\/reports\/(\d+)(\/delete)?$/);
  if (r && request.method === 'GET' && !r[2]) {
    const row = await env.DB.prepare('SELECT * FROM reports WHERE id = ?').bind(Number(r[1])).first();
    return row ? json({ report: row }) : fail('Ese reporte ya no existe.', 404);
  }
  if (r && request.method === 'POST' && r[2]) {
    await env.DB.prepare('DELETE FROM reports WHERE id = ?').bind(Number(r[1])).run();
    return json({ ok: true });
  }
  if (url.pathname.startsWith('/v1/admin/capes') || url.pathname.startsWith('/v1/admin/codes/')) return adminCapes(request, env, url);
  const m = url.pathname.match(/^\/v1\/admin\/accounts\/(\d+)\/([a-z-]+)$/);
  if (request.method === 'POST' && m) return adminAction(request, env, Number(m[1]), m[2]);
  return fail('Ruta no encontrada.', 404);
}

function adminPage() {
  return new Response(ADMIN_HTML, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname.replace(/\/+$/, '') || '/'}`;
    try {
      switch (route) {
        case 'GET /': return json({ service: 'LJJ Accounts', ok: true });
        case 'POST /v1/check': return await check(request, env);
        case 'POST /v1/register': return await register(request, env);
        case 'POST /v1/login': return await login(request, env);
        case 'POST /v1/session': return await session(request, env);
        case 'POST /v1/logout': return await logout(request, env);
        case 'GET /v1/verify': return await verify(request, env, url);
        case 'GET /admin': return adminPage();
        case 'GET /v1/launcher-config': return await launcherConfig(request, env);
        case 'POST /v1/report': return await report(request, env);
        case 'POST /v1/head': return await putHead(request, env);
        case 'GET /v1/heads': return await getHeads(env, url);
        case 'POST /v1/capes': return await myCapes(request, env);
        case 'POST /v1/capes/redeem': return await redeemCape(request, env);
        case 'POST /v1/capes/wear': return await wearCape(request, env);
        case 'POST /v1/capes/link': return await linkCapeName(request, env);
        default:
          if (request.method === 'GET' && url.pathname.startsWith('/csl/capes/')) {
            return await capeImage(env, decodeURIComponent(url.pathname.slice('/csl/capes/'.length)).replace(/\.png$/i, ''));
          }
          if (url.pathname.startsWith('/v1/admin/')) return await admin(request, env, url);
          return fail('Ruta no encontrada.', 404);
      }
    } catch (err) {
      console.error(err);
      return fail('Error interno de LJJ Accounts.', 500);
    }
  },
};
