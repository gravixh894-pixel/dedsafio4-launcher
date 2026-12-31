// Skins: biblioteca local, importación (archivo, enlace o jugador premium)
// y aplicación dentro del juego.
//  - Cuenta Microsoft: la skin se sube a la cuenta con la API de Mojang.
//  - Sin premium: se usa CustomSkinLoader leyendo CustomSkinLoader/LocalSkin.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getJson } = require('./download');

const MAX_BYTES = 512 * 1024;
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

// ---------- Validación ----------
function pngSize(buf) {
  const sig = '89504e470d0a1a0a';
  if (buf.length < 24 || buf.subarray(0, 8).toString('hex') !== sig) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function checkSkin(buf) {
  if (buf.length > MAX_BYTES) throw new Error('La imagen pesa demasiado para ser una skin.');
  const size = pngSize(buf);
  if (!size) throw new Error('El archivo no es un PNG.');
  if (size.width !== 64 || (size.height !== 64 && size.height !== 32)) {
    throw new Error(`Una skin mide 64×64 (o 64×32 en el formato viejo). Esta mide ${size.width}×${size.height}.`);
  }
}

async function fetchPng(url) {
  if (!/^https:\/\//i.test(url)) throw new Error('El enlace debe empezar por https://');
  const res = await fetch(url, { headers: { 'User-Agent': 'Dedsafio4Launcher' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`No se pudo descargar la imagen (HTTP ${res.status}).`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('La imagen pesa demasiado para ser una skin.');
  return Buffer.from(await res.arrayBuffer());
}

// ---------- Biblioteca ----------
class SkinLibrary {
  constructor(dir) {
    this.dir = dir;
    this.index = path.join(dir, 'skins.json');
    fs.mkdirSync(dir, { recursive: true });
  }

  read() {
    try { return JSON.parse(fs.readFileSync(this.index, 'utf8')); } catch { return []; }
  }

  write(list) { fs.writeFileSync(this.index, JSON.stringify(list, null, 2)); }

  file(id) {
    if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('Skin inválida');
    return path.join(this.dir, `${id}.png`);
  }

  list() {
    return this.read()
      .filter((s) => fs.existsSync(this.file(s.id)))
      .map((s) => ({ ...s, data: 'data:image/png;base64,' + fs.readFileSync(this.file(s.id)).toString('base64') }));
  }

  add(buf, name, model = 'classic') {
    checkSkin(buf);
    const id = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
    fs.writeFileSync(this.file(id), buf);
    const list = this.read().filter((s) => s.id !== id);
    list.unshift({ id, name: String(name || 'Skin').slice(0, 40), model: model === 'slim' ? 'slim' : 'classic', added: Date.now() });
    this.write(list.slice(0, 24));
    return id;
  }

  setModel(id, model) {
    const list = this.read();
    const s = list.find((x) => x.id === id);
    if (s) { s.model = model === 'slim' ? 'slim' : 'classic'; this.write(list); }
  }

  remove(id) {
    fs.rmSync(this.file(id), { force: true });
    this.write(this.read().filter((s) => s.id !== id));
  }

  get(id) { return this.read().find((s) => s.id === id) || null; }
}

// ---------- Importar ----------
async function fromUrl(url) {
  return { buf: await fetchPng(url.trim()), name: decodeURIComponent(url.split('/').pop().split('?')[0]).replace(/\.png$/i, '') || 'Skin' };
}

// Copia la skin de un jugador premium usando las APIs públicas de Mojang.
async function fromPlayer(name) {
  name = String(name || '').trim();
  if (!NAME_RE.test(name)) throw new Error('Escribe un nombre de jugador válido.');
  const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`);
  if (res.status === 404 || res.status === 204) throw new Error(`No existe un jugador premium llamado ${name}.`);
  if (!res.ok) throw new Error('Mojang no respondió. Intenta en un rato.');
  const { id, name: realName } = await res.json();
  const profile = await getJson(`https://sessionserver.mojang.com/session/minecraft/profile/${id}`);
  const prop = profile.properties.find((p) => p.name === 'textures');
  const textures = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')).textures;
  if (!textures.SKIN) throw new Error(`${realName} usa la skin por defecto.`);
  const url = textures.SKIN.url.replace(/^http:/, 'https:');
  const model = textures.SKIN.metadata && textures.SKIN.metadata.model === 'slim' ? 'slim' : 'classic';
  return { buf: await fetchPng(url), name: realName, model };
}

// ---------- Aplicar ----------
const CSL_DIR = 'CustomSkinLoader';

// Deja LocalSkin primero en la lista de carga, para que un nombre sin premium
// que coincida con una cuenta real no termine mostrando la skin de esa cuenta.
// Justo después va "LJJ": las capas que los jugadores canjearon en el launcher
// (las sirve LJJ Accounts), así todos ven la capa de todos. CustomSkinLoader
// sigue la lista hasta completar skin y capa (forceLoadAllTextures, que viene
// en true), así que la skin puede salir de LocalSkin o Mojang y la capa de LJJ.
// Sin capeUrl se deja la entrada LJJ que ya hubiera.
function configureSkinLoader(gameDir, capeUrl) {
  const dir = path.join(gameDir, CSL_DIR);
  const file = path.join(dir, 'CustomSkinLoader.json');
  fs.mkdirSync(path.join(dir, 'LocalSkin', 'skins'), { recursive: true });
  let config = {};
  try { config = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { config = {}; }
  const local = {
    name: 'LocalSkin',
    type: 'Legacy',
    checkPNG: false,
    skin: 'LocalSkin/skins/{USERNAME}.png',
    model: 'auto',
    cape: 'LocalSkin/capes/{USERNAME}.png',
    elytra: 'LocalSkin/elytras/{USERNAME}.png',
  };
  const list = config.loadlist || [{ name: 'Mojang', type: 'MojangAPI' }];
  const old = list.find((p) => p.name === LJJ_LOADER);
  const ljjCapes = capeUrl
    ? { name: LJJ_LOADER, type: 'Legacy', checkPNG: false, cape: capeUrl.replace(/\/+$/, '') + '/csl/capes/{USERNAME}.png' }
    : old;
  const rest = list.filter((p) => p.name !== 'LocalSkin' && p.name !== LJJ_LOADER);
  config.loadlist = [local, ...(ljjCapes ? [ljjCapes] : []), ...rest];
  config.enableCape = true;
  config.forceLoadAllTextures = true;
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
}
const LJJ_LOADER = 'LJJ';

function applyOffline(gameDir, playerName, skinFile) {
  if (!NAME_RE.test(playerName || '')) throw new Error('Primero escribe tu nombre en la pestaña Jugar.');
  configureSkinLoader(gameDir);
  fs.copyFileSync(skinFile, path.join(gameDir, CSL_DIR, 'LocalSkin', 'skins', `${playerName}.png`));
}

async function uploadPremium(mcToken, skinFile, model) {
  const form = new FormData();
  form.append('variant', model === 'slim' ? 'slim' : 'classic');
  form.append('file', new Blob([fs.readFileSync(skinFile)], { type: 'image/png' }), 'skin.png');
  const res = await fetch('https://api.minecraftservices.com/minecraft/profile/skins', {
    method: 'POST',
    headers: { Authorization: `Bearer ${mcToken}` },
    body: form,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Mojang rechazó la skin (HTTP ${res.status}). ${text.slice(0, 120)}`);
  }
}

// Cara de la skin (8×8) con la capa del sombrero encima, como PNG.
// Es lo que se sube a LJJ Accounts para que los demás la vean en JUGADORES.
function headPng(skinFile) {
  const { nativeImage } = require('electron');
  const img = nativeImage.createFromPath(skinFile);
  const { width, height } = img.getSize();
  if (width !== 64 || (height !== 64 && height !== 32)) throw new Error('La skin no mide 64×64.');
  const src = img.toBitmap(); // 4 bytes por píxel; el canal 3 es el alfa
  const out = Buffer.alloc(8 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const f = ((8 + y) * width + 8 + x) * 4; // cara
      const h = ((8 + y) * width + 40 + x) * 4; // sombrero
      const o = (y * 8 + x) * 4;
      const a = src[h + 3] / 255;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(src[h + c] * a + src[f + c] * (1 - a));
      out[o + 3] = 255;
    }
  }
  return nativeImage.createFromBitmap(out, { width: 8, height: 8 }).toPNG();
}

module.exports = { SkinLibrary, fromUrl, fromPlayer, applyOffline, uploadPremium, checkSkin, headPng, configureSkinLoader };
