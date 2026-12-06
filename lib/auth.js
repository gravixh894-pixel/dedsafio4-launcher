// Cuentas: Microsoft (premium, vía msmc) o nombre sin premium (offline,
// sirve para servidores con online-mode=false).
const { safeStorage } = require('electron');
// msmc y minecraft-launcher-core pesan; se cargan solo al iniciar sesión o jugar.
const Auth = function (...args) { return new (require('msmc').Auth)(...args); };
const Authenticator = { getAuth: (...a) => require('minecraft-launcher-core').Authenticator.getAuth(...a) };

const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

function seal(text) {
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64');
  return 'raw:' + text;
}
function unseal(value) {
  if (!value) return null;
  if (value.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
  return value.slice(4);
}

async function loginMicrosoft() {
  const auth = new Auth('select_account');
  const xbox = await auth.launch('electron', { width: 520, height: 680, resizable: false, title: 'Iniciar sesión con Microsoft' });
  const mc = await xbox.getMinecraft();
  return {
    type: 'microsoft',
    name: mc.profile.name,
    uuid: mc.profile.id,
    refresh: seal(xbox.save()),
  };
}

async function getAuthorization(account) {
  if (account.type === 'microsoft') {
    const auth = new Auth('select_account');
    const xbox = await auth.refresh(unseal(account.refresh));
    const mc = await xbox.getMinecraft();
    return { user: mc.mclc(), refreshed: { ...account, name: mc.profile.name, refresh: seal(xbox.save()) } };
  }
  if (!NAME_RE.test(account.name || '')) {
    throw new Error('El nombre debe tener de 3 a 16 caracteres: letras, números o guion bajo.');
  }
  return { user: await Authenticator.getAuth(account.name), refreshed: account };
}

// Token de Minecraft para llamadas a la API de Mojang (subir skins).
async function getMinecraftToken(account) {
  if (account.type !== 'microsoft') throw new Error('Esto requiere una cuenta de Microsoft.');
  const auth = new Auth('select_account');
  const xbox = await auth.refresh(unseal(account.refresh));
  const mc = await xbox.getMinecraft();
  return { token: mc.mcToken, refreshed: { ...account, name: mc.profile.name, refresh: seal(xbox.save()) } };
}

module.exports = { loginMicrosoft, getAuthorization, getMinecraftToken, NAME_RE };
