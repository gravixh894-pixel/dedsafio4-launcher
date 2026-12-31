const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const api = window.launcher;

let state = { settings: null, config: null, busy: false };
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

// ---------- Utilidades ----------
function toast(text, kind = '') {
  const t = $('#toast');
  t.textContent = text;
  t.className = `toast show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = 'toast'), kind === 'error' ? 6000 : 3000);
}
function setStatus(text, percent) {
  $('#status-text').textContent = text;
  const bar = $('#progress');
  if (percent == null) { bar.classList.add('idle'); bar.style.width = ''; }
  else { bar.classList.remove('idle'); bar.style.width = `${Math.max(2, Math.min(100, percent))}%`; }
}
function cleanError(err) {
  return String(err && err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
function headUrl(name) {
  return NAME_RE.test(name || '') ? `https://mc-heads.net/avatar/${encodeURIComponent(name)}/64` : DEFAULT_HEAD;
}
// Cabeza por defecto (pixel art propio) para cuando no hay skin o internet.
const DEFAULT_HEAD = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">' +
  '<rect width="8" height="8" fill="#3a2618"/><rect y="0" width="8" height="2" fill="#5a3a22"/>' +
  '<rect x="1" y="3" width="2" height="1" fill="#fff4d6"/><rect x="5" y="3" width="2" height="1" fill="#fff4d6"/>' +
  '<rect x="2" y="3" width="1" height="1" fill="#f0611c"/><rect x="5" y="3" width="1" height="1" fill="#f0611c"/>' +
  '<rect x="2" y="6" width="4" height="1" fill="#1a0a05"/></svg>');
document.querySelectorAll('img.head').forEach((img) => {
  img.addEventListener('error', () => { if (img.src !== DEFAULT_HEAD) img.src = DEFAULT_HEAD; });
});
function fmtSize(b) { return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`; }

// ---------- Navegación ----------
function showPage(id) {
  $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.page === id));
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${id}`));
  document.body.classList.toggle('page-other', id !== 'play');
  if (id === 'skins') openSkins();
}
$$('.nav-item').forEach((b) => b.addEventListener('click', () => showPage(b.dataset.page)));
$$('[data-page-link]').forEach((b) => b.addEventListener('click', () => showPage(b.dataset.pageLink)));
$$('[data-open]').forEach((b) => b.addEventListener('click', () => api.openFolder(b.dataset.open)));
$('#reload-btn').addEventListener('click', () => {
  if (state.busy) { toast('Espera a que termine o se cierre Minecraft para recargar.', 'error'); return; }
  $('#reload-btn').classList.add('spin');
  api.windowControl('reload');
});
$$('[data-win]').forEach((b) => b.addEventListener('click', () => api.windowControl(b.dataset.win)));

// ---------- Cuenta ----------
function renderAccount() {
  const acc = state.settings.account || {};
  const ms = acc.type === 'microsoft';
  const input = $('#player-name');
  const ljjName = ljjLoggedIn() ? state.settings.ljj.username : null;
  input.value = ljjName || acc.name || '';
  input.disabled = ms || !!ljjName;
  $('#btn-ms').textContent = ms ? 'Cambiar a sin premium' : 'Entrar con Microsoft';
  $('#side-name').textContent = ljjName || acc.name || 'Sin nombre';
  $('#side-type').textContent = ms ? 'PREMIUM' : (ljjName ? 'LJJ ACCOUNTS' : 'NO PREMIUM');
  refreshHeads();
  $('#account-desc').textContent = ms
    ? `Sesión de Microsoft activa como ${acc.name}.`
    : 'Estás usando un nombre sin premium. Sirve para servidores no premium.';
  $('#btn-logout').style.display = ms ? '' : 'none';
  renderLjj();
  validateName();
  if (community.cfg) renderAdminBtn();
}
function validateName() {
  const acc = state.settings.account || {};
  const hint = $('#name-hint');
  if (acc.type === 'microsoft') { hint.textContent = '✓ Cuenta premium'; hint.className = 'hint good'; return true; }
  const v = $('#player-name').value.trim();
  if (!v) { hint.textContent = 'Escribe tu nombre'; hint.className = 'hint'; return false; }
  if (!NAME_RE.test(v)) { hint.textContent = '3 a 16: letras, números o _'; hint.className = 'hint bad'; return false; }
  if (ljjLoggedIn()) { hint.textContent = '✓ Cuenta LJJ'; hint.className = 'hint good'; return true; }
  if (ljj.taken[v.toLowerCase()] === true) { hint.textContent = 'Nombre registrado: inicia sesión'; hint.className = 'hint bad'; return true; }
  if (ljj.taken[v.toLowerCase()] === false && ljjEnabled()) { hint.textContent = '✓ Nombre libre'; hint.className = 'hint good'; return true; }
  hint.textContent = '✓ Nombre válido'; hint.className = 'hint good'; return true;
}

let nameTimer;
$('#player-name').addEventListener('input', () => {
  validateName();
  clearTimeout(nameTimer);
  nameTimer = setTimeout(async () => {
    const name = $('#player-name').value.trim();
    state.settings = await api.saveSettings({ account: { type: 'offline', name } });
    $('#side-name').textContent = name || 'Sin nombre';
    refreshHeads();
    checkLjjName(name);
  }, 400);
});

$('#btn-ms').addEventListener('click', async () => {
  if (state.settings.account.type === 'microsoft') {
    state.settings = await api.logout();
    renderAccount();
    updateSkinModeText();
    return;
  }
  try {
    setStatus('Esperando inicio de sesión de Microsoft…', null);
    state.settings = await api.loginMicrosoft();
    renderAccount();
    updateSkinModeText();
    toast(`Bienvenido, ${state.settings.account.name}`);
  } catch (err) {
    toast(`No se pudo iniciar sesión: ${cleanError(err)}`, 'error');
  } finally {
    setStatus('', null);
  }
});
$('#btn-logout').addEventListener('click', async () => {
  state.settings = await api.logout();
  renderAccount();
});

// ---------- LJJ Accounts ----------
// Cuentas para jugar sin premium. Si accountsUrl está vacío en
// config/launcher.json, todo esto queda apagado.
const ljj = { taken: {}, mode: 'login', thenPlay: false };
const ljjEnabled = () => !!(state.config && state.config.accountsUrl);
const ljjLoggedIn = () => !!(state.settings.ljj && state.settings.ljj.loggedIn);

function renderLjj() {
  const offline = (state.settings.account || {}).type !== 'microsoft';
  const show = ljjEnabled() && offline;
  $('#ljj-row').hidden = !show;
  $('#ljj-settings').hidden = !(ljjEnabled() && ljjLoggedIn());
  if (!show) return;
  if (ljjLoggedIn()) {
    $('#ljj-status').textContent = `Sesión iniciada · ${state.settings.ljj.username}`;
    $('#ljj-status').className = 'ljj-status ok';
    $('#ljj-open').hidden = true;
    $('#ljj-settings-text').textContent = `Sesión de LJJ Accounts iniciada como ${state.settings.ljj.username}.`;
  } else {
    $('#ljj-status').textContent = 'Sin sesión';
    $('#ljj-status').className = 'ljj-status';
    $('#ljj-open').hidden = false;
  }
}

async function checkLjjName(name) {
  if (!ljjEnabled() || ljjLoggedIn() || !NAME_RE.test(name || '')) return;
  try {
    const r = await api.ljjCheck(name);
    ljj.taken[name.toLowerCase()] = !!r.registered;
    validateName();
  } catch { /* sin conexión: se revisa al jugar */ }
}

function setLjjMode(mode) {
  ljj.mode = mode;
  $$('#ljj-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === mode));
  $$('#ljj-form .form-field[data-only]').forEach((f) => { f.hidden = f.dataset.only !== mode; });
  $('#ljj-title').textContent = mode === 'login' ? 'Inicia sesión' : 'Crea tu cuenta';
  $('#ljj-submit').textContent = mode === 'login' ? 'ENTRAR' : 'CREAR CUENTA';
  $('#ljj-pass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('#ljj-error').textContent = '';
}

function openLjj(mode, { thenPlay = false, message = '' } = {}) {
  const name = $('#player-name').value.trim();
  ljj.thenPlay = thenPlay;
  setLjjMode(mode);
  $('#ljj-name').value = name;
  $('#ljj-login').value = (state.settings.ljj && state.settings.ljj.username) || name;
  $('#ljj-pass').value = '';
  $('#ljj-pass2').value = '';
  $('#ljj-sub').textContent = message || (mode === 'login'
    ? 'Escribe la contraseña de tu cuenta LJJ.'
    : 'Elige tu nombre de jugador. Nadie más podrá usarlo en el servidor.');
  $('#ljj-modal').hidden = false;
  const first = mode === 'login'
    ? ($('#ljj-login').value ? $('#ljj-pass') : $('#ljj-login'))
    : ($('#ljj-name').value ? $('#ljj-email') : $('#ljj-name'));
  setTimeout(() => first.focus(), 50);
}
function closeLjj() { $('#ljj-modal').hidden = true; ljj.thenPlay = false; }

$$('#ljj-tabs button').forEach((b) => b.addEventListener('click', () => setLjjMode(b.dataset.tab)));
$('#ljj-close').addEventListener('click', closeLjj);
$('#ljj-modal').addEventListener('click', (e) => { if (e.target.id === 'ljj-modal') closeLjj(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#ljj-modal').hidden) closeLjj(); });
$('#ljj-open').addEventListener('click', () => {
  const name = $('#player-name').value.trim().toLowerCase();
  openLjj(ljj.taken[name] === false ? 'register' : 'login');
});
['ljj-name', 'ljj-login', 'ljj-email', 'ljj-pass', 'ljj-pass2'].forEach((id) =>
  $('#' + id).addEventListener('input', () => { $('#ljj-error').textContent = ''; }));

$('#ljj-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = (m) => { $('#ljj-error').textContent = m; };
  const pass = $('#ljj-pass').value;
  let data;
  if (ljj.mode === 'register') {
    const username = $('#ljj-name').value.trim();
    const email = $('#ljj-email').value.trim();
    if (!NAME_RE.test(username)) return err('El nombre debe tener de 3 a 16 caracteres: letras, números o guion bajo.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err('Escribe un correo válido.');
    if (pass.length < 8) return err('La contraseña debe tener al menos 8 caracteres.');
    if (pass !== $('#ljj-pass2').value) return err('Las contraseñas no coinciden.');
    data = { username, email, password: pass };
  } else {
    const login = $('#ljj-login').value.trim();
    if (!login) return err('Escribe tu nombre de jugador o tu correo.');
    if (!pass) return err('Escribe tu contraseña.');
    data = { login, password: pass };
  }
  const btn = $('#ljj-submit');
  btn.disabled = true;
  try {
    state.settings = ljj.mode === 'register' ? await api.ljjRegister(data) : await api.ljjLogin(data);
    const play = ljj.thenPlay;
    closeLjj();
    renderAccount();
    if (skinsOpen()) loadCapes();
    toast(`Listo, ${state.settings.ljj.username}. Tu cuenta LJJ está activa.`);
    if (play) $('#play-btn').click();
  } catch (e2) {
    const msg = cleanError(e2);
    err(msg);
    if (/ya está registrado/.test(msg)) { setLjjMode('login'); $('#ljj-login').value = data.username; $('#ljj-error').textContent = msg; }
  } finally {
    btn.disabled = false;
  }
});

$('#ljj-logout').addEventListener('click', async () => {
  state.settings = await api.ljjLogout();
  renderAccount();
  if (skinsOpen()) loadCapes();
  toast('Cerraste sesión de LJJ Accounts.');
});

// ---------- Ajustes ----------
function renderSettings(info) {
  const s = state.settings;
  const ram = $('#ram');
  ram.max = Math.max(4, info.totalRamGb - 1);
  ram.value = s.ramGb;
  updateRam(s.ramGb, info.totalRamGb);
  $('#res-w').value = s.width;
  $('#res-h').value = s.height;
  $('#fullscreen').checked = s.fullscreen;
  $('#autojoin').checked = s.autoJoin;
  $('#autojoin').disabled = !(state.serverAddress || state.config.serverAddress);
  $('#close-on-launch').checked = s.closeOnLaunch;
  $('#jvm-args').value = s.jvmArgs;
  $('#game-dir').textContent = info.gameDir;
}
function updateRam(v, total) {
  $('#ram-value').textContent = `${v} GB`;
  $('#ram-pill').textContent = `${v} GB RAM`;
  $('#ram-help').textContent = `Tu equipo tiene ${total} gigas de RAM. Con 6 a 8 gigas el modpack corre bien; deja al menos 2 libres para el sistema.`;
}
const save = (patch) => api.saveSettings(patch).then((s) => (state.settings = s));
$('#ram').addEventListener('input', (e) => updateRam(e.target.value, state.totalRam));
$('#ram').addEventListener('change', (e) => save({ ramGb: Number(e.target.value) }));
$('#res-w').addEventListener('change', (e) => save({ width: Number(e.target.value) || 1280 }));
$('#res-h').addEventListener('change', (e) => save({ height: Number(e.target.value) || 720 }));
$('#fullscreen').addEventListener('change', (e) => save({ fullscreen: e.target.checked }));
$('#autojoin').addEventListener('change', (e) => save({ autoJoin: e.target.checked }));
$('#close-on-launch').addEventListener('change', (e) => save({ closeOnLaunch: e.target.checked }));
$('#jvm-args').addEventListener('change', (e) => save({ jvmArgs: e.target.value.trim() }));

// ---------- Skins ----------
const DEFAULT_SKIN = '../assets/default-skin.png';
const skinState = { list: [], current: null, selected: null, model: 'classic', viewer: null };
const capeState = { list: [], active: null, busy: false };

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
// Recorta la cara (y la capa del sombrero) de una skin.
async function headFromSkin(src) {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
  ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
  return c.toDataURL();
}
async function refreshHeads() {
  const acc = state.settings.account || {};
  const ljjName = acc.type !== 'microsoft' && ljjLoggedIn() ? state.settings.ljj.username : null;
  let src = headUrl(ljjName || acc.name);
  const worn = skinState.list.find((x) => x.id === state.settings.skinId);
  if (acc.type !== 'microsoft' && worn) src = await headFromSkin(worn.data);
  $('#side-head').src = src;
  $('#player-head').src = src;
}

function ensureViewer() {
  if (skinState.viewer || skinState.viewerFailed || !window.skinview3d) return;
  try {
  const v = new skinview3d.SkinViewer({ canvas: $('#skin-viewer'), width: 280, height: 340, preserveDrawingBuffer: true });
  v.fov = 55;
  v.zoom = 0.82;
  v.animation = new skinview3d.WalkingAnimation();
  v.animation.speed = 0.6;
  v.autoRotate = true;
  v.autoRotateSpeed = 0.6;
  v.controls.enableZoom = false;
  skinState.viewer = v;
  } catch (err) {
    // Sin WebGL: se muestra la skin plana en vez del modelo 3D.
    skinState.viewerFailed = true;
    console.error('Visor 3D no disponible', err);
  }
}
async function drawFlat(src) {
  const c = $('#skin-viewer');
  const img = await loadImage(src);
  const ctx = c.getContext('2d');
  if (!ctx) return;
  c.width = 280; c.height = 340;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, 280, 340);
  const k = 10, x0 = 140 - 4 * k, y0 = 10;
  ctx.drawImage(img, 8, 8, 8, 8, x0, y0, 8 * k, 8 * k);          // cabeza
  ctx.drawImage(img, 20, 20, 8, 12, x0, y0 + 8 * k, 8 * k, 12 * k); // torso
  ctx.drawImage(img, 44, 20, 4, 12, x0 - 4 * k, y0 + 8 * k, 4 * k, 12 * k); // brazo
  ctx.drawImage(img, 44, 20, 4, 12, x0 + 8 * k, y0 + 8 * k, 4 * k, 12 * k);
  ctx.drawImage(img, 4, 20, 4, 12, x0, y0 + 20 * k, 4 * k, 12 * k);  // piernas
  ctx.drawImage(img, 4, 20, 4, 12, x0 + 4 * k, y0 + 20 * k, 4 * k, 12 * k);
}
function showInViewer(src, model, name) {
  $('#viewer-name').textContent = name;
  ensureViewer();
  if (skinState.viewer) { skinState.viewer.loadSkin(src, { model: model === 'slim' ? 'slim' : 'default' }); showCapeInViewer(); }
  else drawFlat(src);
}
function setModel(model) {
  skinState.model = model;
  $$('#model-toggle button').forEach((b) => b.classList.toggle('on', b.dataset.model === model));
  const sel = skinState.list.find((x) => x.id === skinState.selected);
  showInViewer(sel ? sel.data : DEFAULT_SKIN, model, sel ? sel.name : 'Skin por defecto');
}
function selectSkin(id) {
  skinState.selected = id;
  const sel = skinState.list.find((x) => x.id === id);
  $('#apply-skin').disabled = !sel;
  $$('.skin-tile').forEach((t) => t.classList.toggle('sel', t.dataset.id === id));
  if (sel) { skinState.model = sel.model; setModel(sel.model); }
  else setModel('classic');
}
async function renderSkinGrid() {
  const grid = $('#skin-grid');
  grid.innerHTML = '';
  if (!skinState.list.length) {
    grid.innerHTML = '<div class="grid-empty">Aquí aparecerán las skins que subas.</div>';
    return;
  }
  for (const sk of skinState.list) {
    const tile = document.createElement('button');
    tile.className = 'skin-tile';
    tile.dataset.id = sk.id;
    if (sk.id === state.settings.skinId) tile.classList.add('worn');
    if (sk.id === skinState.selected) tile.classList.add('sel');
    tile.innerHTML = '<img alt="" /><span></span><span class="skin-del" title="Quitar de la lista">✕</span>';
    tile.querySelector('span').textContent = sk.name;
    headFromSkin(sk.data).then((src) => (tile.querySelector('img').src = src));
    tile.addEventListener('click', async (e) => {
      if (e.target.classList.contains('skin-del')) {
        await api.deleteSkin(sk.id);
        if (skinState.selected === sk.id) skinState.selected = null;
        await loadSkins();
        return;
      }
      selectSkin(sk.id);
    });
    grid.appendChild(tile);
  }
}
async function loadSkins() {
  const { skins, current } = await api.listSkins();
  skinState.list = skins;
  state.settings.skinId = current;
  await renderSkinGrid();
  selectSkin(skinState.selected || current || (skins[0] && skins[0].id) || null);
  refreshHeads();
}
function updateSkinModeText() {
  const ms = (state.settings.account || {}).type === 'microsoft';
  $('#skin-mode-text').textContent = ms
    ? 'Con tu cuenta de Microsoft la skin se sube a tu perfil y la ven todos, en cualquier servidor.'
    : 'Sin premium la skin se pone con tu nombre de jugador. El launcher instala el soporte de skins al darle a Jugar.';
}
// El visor 3D (three.js, ~480 KB) se carga la primera vez que se abre Skins,
// no al arrancar el launcher.
function loadSkinview() {
  if (window.skinview3d) return Promise.resolve();
  if (!skinState.loadingViewer) {
    skinState.loadingViewer = new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = 'vendor/skinview3d.bundle.js';
      sc.onload = resolve;
      sc.onerror = () => { skinState.viewerFailed = true; resolve(); };
      document.body.appendChild(sc);
    });
  }
  return skinState.loadingViewer;
}
async function openSkins() {
  updateSkinModeText();
  await loadSkinview();
  await loadSkins();
  loadCapes();
}

// ---------- Capas ----------
// Se desbloquean con códigos de los organizadores y se guardan en LJJ Accounts,
// así la capa puesta la ven todos en el juego (CustomSkinLoader la pide por nombre).
const capeSrc = (c) => `data:image/png;base64,${c.png}`;
// La cara de adelante de la capa: (1,1), 10×16 en una capa de 64×32.
async function drawCapeFace(canvas, src) {
  const img = await loadImage(src);
  const k = img.width / (img.width % 46 === 0 && img.width / 46 === img.height / 22 ? 46 : 64);
  // Capas HD (dibujos o fotos): se dibujan suaves y con su detalle; las de 64×32, en píxeles.
  const hd = k >= 2, f = hd ? Math.min(k, 8) : 1;
  canvas.width = Math.round(10 * f); canvas.height = Math.round(16 * f);
  canvas.style.imageRendering = hd ? 'auto' : 'pixelated';
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = hd;
  ctx.drawImage(img, 1 * k, 1 * k, 10 * k, 16 * k, 0, 0, canvas.width, canvas.height);
}
function showCapeInViewer() {
  const c = capeState.list.find((x) => x.id === capeState.active);
  if (!skinState.viewer) return;
  try { skinState.viewer.loadCape(c ? capeSrc(c) : null); } catch (err) { console.error(err); }
}
function renderCapes() {
  const grid = $('#cape-grid');
  grid.innerHTML = '';
  const tile = (id, name, draw) => {
    const b = document.createElement('button');
    b.className = 'skin-tile cape-tile';
    if (id === capeState.active) b.classList.add('worn', 'sel');
    b.innerHTML = '<span></span>';
    b.querySelector('span').textContent = name;
    draw(b);
    b.addEventListener('click', () => wearCape(id));
    grid.appendChild(b);
  };
  tile(null, 'Sin capa', (b) => { const d = document.createElement('div'); d.className = 'cape-none'; d.textContent = '✕'; b.prepend(d); });
  for (const c of capeState.list) {
    tile(c.id, c.name, (b) => { const cv = document.createElement('canvas'); b.prepend(cv); drawCapeFace(cv, capeSrc(c)).catch(() => {}); });
  }
  showCapeInViewer();
}
async function loadCapes() {
  const on = ljjEnabled() && ljjLoggedIn();
  $('#capes-card').hidden = !ljjEnabled();
  $('#cape-code').disabled = $('#cape-redeem').disabled = !on;
  $('#cape-login').hidden = on || !ljjEnabled();
  const ms = (state.settings.account || {}).type === 'microsoft';
  $('#capes-note').textContent = !on
    ? 'Inicia sesión con LJJ Accounts para canjear capas (también con cuenta premium).'
    : 'Canjea un código de capa de LJJ Studios. La capa que te pongas la ven todos dentro del juego.';
  if (!on) { capeState.list = []; capeState.active = null; $('#cape-grid').innerHTML = ''; showCapeInViewer(); return; }
  try {
    const { capes = [], active = null, mcName = null, linkError = null } = await api.listCapes();
    capeState.list = capes; capeState.active = active;
    if (ms && mcName) $('#capes-note').textContent = `Canjea un código de capa de LJJ Studios. En el juego la capa sale con tu cuenta premium (${mcName}) y la ven todos.`;
    if (ms && linkError) $('#capes-note').textContent = `No se pudo enlazar tu cuenta premium con las capas: ${linkError}`;
    renderCapes();
  } catch (err) {
    $('#cape-grid').innerHTML = '<div class="grid-empty"></div>';
    $('#cape-grid .grid-empty').textContent = `No se pudieron cargar tus capas: ${cleanError(err)}`;
  }
}
async function wearCape(id) {
  if (capeState.busy || id === capeState.active) return;
  capeState.busy = true;
  try {
    await api.wearCape(id);
    capeState.active = id;
    renderCapes();
    toast(id == null ? 'Te quitaste la capa.' : 'Capa puesta. Se ve en el juego la próxima vez que entres.');
  } catch (err) {
    toast(cleanError(err), 'error');
  } finally { capeState.busy = false; }
}
async function redeemCape() {
  const input = $('#cape-code');
  const code = input.value.trim();
  if (!code) { input.focus(); return; }
  $('#cape-redeem').disabled = true;
  try {
    const { cape } = await api.redeemCape(code);
    input.value = '';
    await loadCapes();
    toast(`¡Desbloqueaste la capa "${cape.name}"! Ya te la pusimos.`);
  } catch (err) {
    toast(cleanError(err), 'error');
  } finally { $('#cape-redeem').disabled = false; }
}
$('#cape-redeem').addEventListener('click', redeemCape);
// Los premium no ven el botón de LJJ en la pantalla de Jugar: inician sesión desde aquí.
$('#cape-login').addEventListener('click', () => openLjj('login', {
  message: 'Inicia sesión con tu cuenta LJJ para canjear capas. Si no tienes, créala en "Crear cuenta".',
}));
const skinsOpen = () => $('#page-skins').classList.contains('active');
$('#cape-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') redeemCape(); });

async function importSkin(req, button) {
  if (button) button.disabled = true;
  try {
    const id = await api.importSkin({ ...req, model: req.model });
    if (!id) return;
    skinState.selected = id;
    await loadSkins();
    toast('Skin agregada. Revísala y dale a "Ponerme esta skin".');
  } catch (err) {
    toast(cleanError(err), 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

$('#dropzone').addEventListener('click', () => importSkin({ source: 'file' }));
['dragenter', 'dragover'].forEach((ev) => $('#dropzone').addEventListener(ev, (e) => { e.preventDefault(); $('#dropzone').classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => $('#dropzone').addEventListener(ev, () => $('#dropzone').classList.remove('over')));
$('#dropzone').addEventListener('drop', async (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (!/\.png$/i.test(file.name)) { toast('La skin debe ser un archivo PNG.', 'error'); return; }
  importSkin({ source: 'bytes', name: file.name, data: new Uint8Array(await file.arrayBuffer()) });
});
// Evita que soltar un archivo fuera de la zona abra la imagen en la ventana.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

$('#skin-url-btn').addEventListener('click', () => {
  const v = $('#skin-url').value.trim();
  if (!v) return;
  importSkin({ source: 'url', value: v }, $('#skin-url-btn')).then(() => ($('#skin-url').value = ''));
});
$('#skin-player-btn').addEventListener('click', () => {
  const v = $('#skin-player').value.trim();
  if (!v) return;
  importSkin({ source: 'player', value: v }, $('#skin-player-btn')).then(() => ($('#skin-player').value = ''));
});
$('#skin-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#skin-url-btn').click(); });
$('#skin-player').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#skin-player-btn').click(); });
$$('#model-toggle button').forEach((b) => b.addEventListener('click', () => setModel(b.dataset.model)));

$('#apply-skin').addEventListener('click', async () => {
  const id = skinState.selected;
  if (!id) return;
  const btn = $('#apply-skin');
  btn.disabled = true;
  btn.textContent = 'Aplicando…';
  try {
    const res = await api.applySkin(id, skinState.model);
    toast(res.mode === 'premium'
      ? 'Listo, tu skin ya está en tu cuenta de Microsoft.'
      : 'Listo. La verás puesta la próxima vez que entres al juego.');
    await loadSkins();
  } catch (err) {
    toast(cleanError(err), 'error');
  } finally {
    btn.textContent = 'Ponerme esta skin';
    btn.disabled = !skinState.selected;
  }
});

// ---------- Jugar ----------
$('#play-btn').addEventListener('click', async () => {
  if (state.busy) return;
  if (upd.playMode === 'downloading') { toast('Se está descargando la versión nueva. En cuanto termine podrás actualizar y jugar.'); return; }
  if (upd.playMode === 'ready' || upd.playMode === 'manual') {
    try {
      const r = await api.startUpdate();
      if (r && r.state === 'restarting') { $('#play-label').textContent = 'REINICIANDO…'; setStatus('Instalando la actualización…', 100); }
      if (r && r.state === 'opened') { toast('Se abrió la página de descarga. Instala la versión nueva encima de esta.'); playMode(null); }
    } catch (err) { toast(cleanError(err), 'error'); }
    return;
  }
  if (!validateName()) { toast('Primero escribe un nombre válido.', 'error'); $('#player-name').focus(); return; }
  const offline = (state.settings.account || {}).type !== 'microsoft';
  if (ljjEnabled() && offline && !ljjLoggedIn()) {
    const name = $('#player-name').value.trim();
    if (ljj.taken[name.toLowerCase()] === undefined) await checkLjjName(name);
    const taken = ljj.taken[name.toLowerCase()];
    openLjj(taken === false ? 'register' : 'login', {
      thenPlay: true,
      message: taken ? `El nombre ${name} ya tiene dueño. Si es tuyo, escribe su contraseña.` : '',
    });
    return;
  }
  state.busy = true;
  $('#play-btn').disabled = true;
  $('#play-label').textContent = 'PREPARANDO…';
  try {
    await api.launch();
    $('#play-label').textContent = 'EN JUEGO';
    syncVideo();
  } catch (err) {
    state.busy = false;
    $('#play-btn').disabled = false;
    $('#play-label').textContent = 'JUGAR';
    setStatus('No se pudo iniciar', null);
    const msg = cleanError(err);
    if (msg.startsWith('[LJJ] ')) {
      state.settings = await api.info().then((i) => i.settings);
      renderAccount();
      openLjj('login', { thenPlay: true, message: msg.slice(6) });
    } else {
      toast(msg, 'error');
    }
  }
});

api.onStatus((p) => setStatus(p.text, p.percent));
api.onClosed((code) => {
  state.busy = false;
  $('#play-btn').disabled = false;
  $('#play-label').textContent = 'JUGAR';
  if (upd.playMode) playMode(upd.playMode);
  syncVideo();
  setStatus(code === 0 ? 'Partida terminada.' : `Minecraft se cerró con código ${code}. Mira el registro en Ajustes.`, null);
  if (code !== 0 && code !== null) {
    openReport(`Minecraft se cerró de golpe (código ${code}). Si nos mandas el reporte, vemos qué pasó.`);
  }
});
const logLines = [];
api.onLog((m) => {
  logLines.push(...String(m).trimEnd().split('\n'));
  if (logLines.length > 400) logLines.splice(0, logLines.length - 400);
  const log = $('#log');
  log.textContent = logLines.join('\n');
  log.scrollTop = log.scrollHeight;
});

// ---------- Actualizaciones ----------
// En Windows la versión nueva se baja sola y se instala al cerrar el launcher;
// el botón solo sirve para instalarla ya. En Mac abre la página de descarga.
const upd = { info: null, clicked: false, readyShown: false };
// ---------- Actualización en el botón JUGAR ----------
// Mientras haya una versión nueva, el botón grande la muestra: primero el
// progreso de descarga y luego ACTUALIZAR, que reinicia el launcher ya
// actualizado. Así todos juegan con los mismos mods.
const PLAY_ICON = $('#play-btn .play-icon').innerHTML;
const UPDATE_ICON = '<path d="M8 1v9m0 0L4.5 6.5M8 10l3.5-3.5M2 12v3h12v-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
function playMode(mode, percent) {
  upd.playMode = mode;
  if (state.busy) return; // en juego no se toca el botón
  const btn = $('#play-btn');
  const icon = btn.querySelector('.play-icon');
  btn.classList.toggle('is-update', !!mode);
  btn.classList.toggle('is-downloading', mode === 'downloading');
  btn.style.setProperty('--dl', `${Math.max(0, Math.min(100, percent || 0))}%`);
  icon.setAttribute('viewBox', mode ? '0 0 16 16' : '0 0 16 18');
  icon.innerHTML = mode ? UPDATE_ICON : PLAY_ICON;
  btn.disabled = false;
  $('#play-label').textContent = mode === 'downloading' ? `ACTUALIZANDO ${Math.floor(percent || 0)}%`
    : mode ? 'ACTUALIZAR' : 'JUGAR';
}

function renderUpdate(u) {
  if (u.state === 'downloading') playMode('downloading', u.percent);
  else if (u.state === 'ready') playMode('ready');
  else if (u.state === 'available' && u.canSelfInstall === false) playMode('manual');
  else if (u.state === 'error' && upd.playMode === 'downloading') playMode(null);
  const btn = $('#update-btn');
  const label = $('#update-label');
  if (u.version) upd.info = u;
  if (u.state === 'available') {
    btn.hidden = false;
    btn.disabled = false;
    label.textContent = `DESCARGAR v${u.version}`;
    toast(`Hay una versión nueva del launcher (v${u.version}).`);
  } else if (u.state === 'downloading') {
    btn.hidden = false;
    btn.disabled = true;
    label.textContent = `DESCARGANDO v${u.version || ''} · ${Math.floor(u.percent || 0)}%`;
  } else if (u.state === 'ready') {
    btn.hidden = false;
    btn.disabled = false;
    label.textContent = 'REINICIAR Y ACTUALIZAR';
    if (!upd.readyShown) {
      upd.readyShown = true;
      toast(`La versión ${u.version} se instalará sola cuando cierres el launcher.`);
    }
  } else if (u.state === 'error' && upd.clicked) {
    btn.disabled = false;
    if (upd.info) label.textContent = `REINTENTAR v${upd.info.version}`;
    toast(`No se pudo actualizar: ${u.message}`, 'error');
  }
}
api.onUpdate(renderUpdate);
$('#update-btn').addEventListener('click', async () => {
  upd.clicked = true;
  if (state.busy) { toast('Cierra Minecraft antes de reiniciar el launcher.', 'error'); return; }
  try {
    const r = await api.startUpdate();
    if (r && r.state === 'opened') toast('Se abrió la página de descarga. Instala la versión nueva encima de la actual.');
    if (r && r.state === 'restarting') { $('#update-label').textContent = 'REINICIANDO…'; setStatus('Instalando la actualización…', 100); }
  } catch (err) {
    toast(cleanError(err), 'error');
  }
});

// ---------- Noticias ----------
function startNews(items) {
  if (!items || !items.length) return;
  let i = 0;
  const show = () => {
    const n = items[i++ % items.length];
    $('#news').innerHTML = `<span class="fade"><span class="news-tag"></span></span><span class="fade news-text"></span>`;
    $('#news .news-tag').textContent = n.tag;
    $('#news .news-text').textContent = n.text;
  };
  show();
  if (items.length > 1) setInterval(show, 7000);
}

// ---------- Comunidad: config que llega del panel admin ----------
// Fecha del evento, directo, redes, creadores, anuncio, IP del servidor y
// organizadores. Se vuelve a pedir cada minuto.
const community = { cfg: null, countdown: 0 };
const LINK_NAMES = { discord: 'Discord', youtube: 'YouTube', tiktok: 'TikTok', kick: 'Kick', twitch: 'Twitch', instagram: 'Instagram', x: 'X' };

async function loadCommunity() {
  try {
    const r = await api.remoteConfig();
    state.serverAddress = r.serverAddress;
    $('#autojoin').disabled = !r.serverAddress;
    if (r.config) { community.cfg = r.config; renderCommunity(); }
  } catch { /* sin conexión */ }
  pingServer();
}

function renderCommunity() {
  const c = community.cfg;
  // Evento
  renderCountdown();
  clearInterval(community.countdown);
  if (c.event && c.event.start) community.countdown = setInterval(renderCountdown, 1000);
  // Directo
  const live = c.live || {};
  $('#live-btn').hidden = !(live.on && live.url);
  $('#live-label').textContent = live.label || 'EN VIVO';
  // Redes
  const links = Object.entries(c.links || {}).filter(([, url]) => url);
  // Solo el botón de redes (sin botón aparte de Discord); Discord queda dentro del menú si está configurado.
  $('#socials').hidden = !links.length;
  $('#social-more').hidden = !links.length;
  const menu = $('#social-menu');
  menu.textContent = '';
  for (const [k, url] of links) {
    const b = document.createElement('button');
    b.textContent = LINK_NAMES[k] || k;
    b.addEventListener('click', () => { menu.hidden = true; api.openExternal(url); });
    menu.appendChild(b);
  }
  // Creadores
  renderCreators(c.creators || []);
  // Jugadores y créditos
  renderPlayers(c.players || []);
  renderCredits(c.credits || []);
  applySkinHeads();
  // Anuncio
  renderAnnouncement(c.announcement || {});
  // Organizadores
  renderAdminBtn();
  syncInfobar();
}
// Ya no hay franja: servidor y cuenta regresiva viven en la pantalla de Jugar.
function syncInfobar() {
  window.dispatchEvent(new Event('resize'));
}

function fmtCountdown(ms) {
  const t = Math.floor(ms / 1000), d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const p = (n) => String(n).padStart(2, '0');
  return (d ? `${d}d ` : '') + `${p(h)}:${p(m)}:${p(sec)}`;
}
function renderCountdown() {
  const c = community.cfg;
  const ev = (c && c.event) || {};
  const chip = $('#event-chip');
  chip.hidden = !(ev.label || ev.start);
  if (chip.hidden) return;
  const start = ev.start ? Date.parse(ev.start) : 0;
  if (start && start > Date.now()) {
    chip.classList.remove('live');
    $('#event-label').textContent = 'EMPIEZA EN';
    $('#event-time').textContent = fmtCountdown(start - Date.now());
    chip.title = `${ev.label} · ${new Date(start).toLocaleString('es-CO', { dateStyle: 'full', timeStyle: 'short' })}`;
  } else if (start) {
    chip.classList.add('live');
    $('#event-label').textContent = 'PEAKSAFIO 1';
    $('#event-time').textContent = 'EN CURSO';
    chip.title = '';
    clearInterval(community.countdown);
  } else {
    chip.classList.remove('live');
    $('#event-label').textContent = ev.label;
    $('#event-time').textContent = '';
  }
}

function renderCreators(list) {
  $('#nav-creators').hidden = !list.length;
  const grid = $('#creator-grid');
  grid.textContent = '';
  for (const cr of list) {
    const card = document.createElement('button');
    card.className = 'creator' + (cr.url ? '' : ' nolink');
    const img = document.createElement('img');
    img.alt = '';
    img.src = headUrl(cr.name);
    img.dataset.headName = cr.name;
    img.addEventListener('error', () => { img.src = DEFAULT_HEAD; });
    const box = document.createElement('div');
    const name = document.createElement('div'); name.className = 'creator-name'; name.textContent = cr.name;
    box.appendChild(name);
    const meta = document.createElement('div'); meta.className = 'pills';
    if (cr.platform && PLATFORM_NAMES[cr.platform]) {
      const p = document.createElement('span');
      p.className = `platform-pill pf-${cr.platform}`;
      p.innerHTML = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M4.2 4.2a5.4 5.4 0 0 0 0 7.6l1-1a4 4 0 0 1 0-5.6zm7.6 0-1 1a4 4 0 0 1 0 5.6l1 1a5.4 5.4 0 0 0 0-7.6z"/></svg>';
      // Si en assets/platforms/ está el logo oficial de la plataforma (ej. kick.png),
      // se usa ese en vez del ícono genérico.
      const logo = new Image();
      logo.className = 'platform-logo';
      logo.alt = '';
      logo.onload = () => { p.querySelector('svg')?.replaceWith(logo); };
      logo.src = `../assets/platforms/${cr.platform}.png`;
      p.append(PLATFORM_NAMES[cr.platform]);
      meta.appendChild(p);
    }
    if (cr.role) meta.appendChild(rolePill(cr.role));
    if (meta.children.length) box.appendChild(meta);
    if (cr.url) {
      const go = document.createElement('div'); go.className = 'creator-go'; go.textContent = 'VER SU CANAL →'; box.appendChild(go);
      card.addEventListener('click', () => api.openExternal(cr.url));
    }
    card.append(img, box);
    grid.appendChild(card);
  }
}

const MC_NAME = /^[A-Za-z0-9_]{3,16}$/;
const PLATFORM_NAMES = { kick: 'KICK', youtube: 'YOUTUBE', tiktok: 'TIKTOK', twitch: 'TWITCH' };

// Etiqueta de rol con el color e ícono que se elijan en el panel.
function rolePill(role, extraClass = '') {
  const r = document.createElement('span');
  r.className = 'role-pill' + (extraClass ? ' ' + extraClass : '');
  const style = ((community.cfg && community.cfg.roleStyles) || []).find((x) => x.role.toLowerCase() === role.trim().toLowerCase());
  if (style) {
    if (style.icon && window.ROLE_ICONS && ROLE_ICONS[style.icon]) {
      r.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 16 16" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${ROLE_ICONS[style.icon]}"/></svg>`);
    }
    if (style.color) {
      r.classList.add('styled');
      r.style.color = style.color;
      r.style.borderColor = style.color + '99';
      r.style.background = style.color + '1f';
    }
  }
  r.append(role.toUpperCase());
  return r;
}
function personCard(name, role, url, tag = '') {
  const card = document.createElement(url ? 'button' : 'div');
  card.className = 'creator' + (url ? '' : ' nolink');
  const img = document.createElement('img');
  img.alt = '';
  img.src = MC_NAME.test(name) ? headUrl(name) : DEFAULT_HEAD;
  if (MC_NAME.test(name)) img.dataset.headName = name;
  img.addEventListener('error', () => { img.src = DEFAULT_HEAD; });
  const box = document.createElement('div');
  const n = document.createElement('div'); n.className = 'creator-name'; n.textContent = name;
  box.appendChild(n);
  const pills = document.createElement('div'); pills.className = 'pills';
  if (tag) { const t = document.createElement('span'); t.className = 'role-pill tag-pill'; t.textContent = tag.toUpperCase(); pills.appendChild(t); }
  if (role) pills.appendChild(rolePill(role));
  if (pills.children.length) box.appendChild(pills);
  if (url) card.addEventListener('click', () => api.openExternal(url));
  card.append(img, box);
  return card;
}

// Los que no tienen premium suben la cara de la skin que se pusieron en el
// launcher a LJJ Accounts; esas reemplazan a las de mc-heads (que salen por nombre).
async function applySkinHeads() {
  const imgs = [...document.querySelectorAll('img[data-head-name]')];
  if (!imgs.length || !api.getHeads) return;
  let heads = {};
  try { heads = await api.getHeads(imgs.map((i) => i.dataset.headName)); } catch { return; }
  for (const img of imgs) {
    const png = heads[img.dataset.headName.toLowerCase()];
    if (png && img.isConnected) img.src = `data:image/png;base64,${png}`;
  }
}

function renderPlayers(list) {
  $('#nav-players').hidden = !list.length;
  const order = (community.cfg && community.cfg.playersOrder) || ['nutria', 'paga', 'invitado'];
  const page = $('#page-players');
  for (const g of order) {
    const el = $(`#group-${g}`);
    if (el) page.appendChild(el); // los reacomoda en el orden del panel
  }
  for (const g of ['paga', 'nutria', 'invitado']) {
    const items = list.filter((p) => p.group === g)
      .sort((a, b) => {
        if (g !== 'nutria') return 0;
        const first = (community.cfg && community.cfg.nutriasFirst) || 'rol';
        return (a.nutria !== first) - (b.nutria !== first);
      });
    $(`#group-${g}`).hidden = !items.length;
    $(`#count-${g}`).textContent = items.length ? `· ${items.length}` : '';
    const grid = $(`#grid-${g}`);
    grid.textContent = '';
    for (const p of items) {
      const tag = g === 'nutria' ? (p.nutria === 'mod' ? 'Nutria mod' : 'Nutria de rol') : '';
      const card = personCard(p.name, p.role, '', tag);
      if (g === 'nutria') card.classList.add(p.nutria === 'mod' ? 'nutria-mod' : 'nutria-rol');
      grid.appendChild(card);
    }
  }
}

function renderCredits(list) {
  $('#nav-credits').hidden = !list.length;
  const box = $('#credits-list');
  box.textContent = '';
  for (const c of list) {
    const row = document.createElement(c.url ? 'button' : 'div');
    row.className = 'credit';
    const img = document.createElement('img');
    img.alt = '';
    if (MC_NAME.test(c.name) && !/studio/i.test(c.name)) {
      img.src = headUrl(c.name);
      img.dataset.headName = c.name;
      img.addEventListener('error', () => { img.src = DEFAULT_HEAD; });
    } else {
      img.src = '../assets/studio-logo.png';
      img.className = 'studio';
    }
    const name = document.createElement('div'); name.className = 'credit-name'; name.textContent = c.name;
    const role = document.createElement('div'); role.className = 'credit-role'; role.textContent = (c.role || '').toUpperCase();
    row.append(img, name, role);
    if (c.url) row.addEventListener('click', () => api.openExternal(c.url));
    box.appendChild(row);
  }
}

function renderAnnouncement(a) {
  const box = $('#announce');
  let dismissed = '';
  try { dismissed = localStorage.getItem('announce-dismissed') || ''; } catch { /* sin almacenamiento */ }
  box.hidden = !a.text || dismissed === a.id;
  if (box.hidden) return;
  box.className = 'announce ' + (a.level || 'info');
  $('#announce-tag').textContent = a.level === 'hot' ? 'IMPORTANTE' : a.level === 'warn' ? 'ATENCIÓN' : 'AVISO';
  $('#announce-text').textContent = a.text;
  box.dataset.id = a.id;
}
$('#announce-x').addEventListener('click', () => {
  try { localStorage.setItem('announce-dismissed', $('#announce').dataset.id || ''); } catch { /* nada */ }
  $('#announce').hidden = true;
});

function renderAdminBtn() {
  const admins = ((community.cfg && community.cfg.admins) || []).map((n) => n.toLowerCase());
  const acc = state.settings.account || {};
  const me = [acc.name, state.settings.ljj && state.settings.ljj.username].filter(Boolean).map((n) => n.toLowerCase());
  const organizer = ljjEnabled() && me.some((n) => admins.includes(n));
  $('#admin-btn').hidden = !organizer;
  // El launcher vuelve a comprobar la sesión antes de abrirla; esto solo esconde el botón.
  $('#open-mods').hidden = !organizer;
}
$('#open-mods').addEventListener('click', async () => {
  try { await api.openModsFolder(); }
  catch (err) { toast(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
});

async function pingServer() {
  const pill = $('#server-pill');
  try {
    const r = await api.pingServer();
    if (!r.configured) { pill.hidden = true; syncInfobar(); return; }
    pill.hidden = false;
    pill.classList.toggle('on', !!r.online);
    pill.classList.toggle('off', !r.online);
    pill.classList.remove('starting');
    if (r.online) {
      $('#server-text').innerHTML = '';
      const t = document.createElement('span'); t.textContent = `EN LÍNEA ${r.players}/${r.max}`;
      const ms = document.createElement('span'); ms.className = 'ms'; ms.textContent = ` · ${r.ping} MS`;
      $('#server-text').append(t, ms);
      pill.title = `${r.address}${r.motd ? ' · ' + r.motd : ''}${r.version ? ' · ' + r.version : ''}`;
    } else {
      $('#server-text').textContent = r.state === 'starting' ? 'SERVIDOR INICIANDO' : 'SERVIDOR APAGADO';
      pill.classList.toggle('starting', r.state === 'starting');
      pill.title = `${r.address} · ${r.motd || r.error || 'No responde'}`;
    }
    syncInfobar();
  } catch { pill.hidden = true; syncInfobar(); }
}
$('#server-pill').addEventListener('click', () => { $('#server-text').textContent = 'REVISANDO…'; pingServer(); });

$('#live-btn').addEventListener('click', () => { const l = community.cfg && community.cfg.live; if (l && l.url) api.openExternal(l.url); });
$('#social-more').addEventListener('click', (e) => { e.stopPropagation(); $('#social-menu').hidden = !$('#social-menu').hidden; });
document.addEventListener('click', (e) => { if (!e.target.closest('.socials')) $('#social-menu').hidden = true; });
$('#admin-btn').addEventListener('click', () => api.openAdmin());

// ---------- Si algo falla ----------
$('#btn-repair').addEventListener('click', async () => {
  if (state.busy) { toast('Cierra Minecraft antes de reparar.', 'error'); return; }
  const btn = $('#btn-repair');
  btn.disabled = true; btn.textContent = 'Reparando…';
  try {
    await api.repair();
    toast('Listo. Al darle a JUGAR se descarga todo de nuevo.');
    setStatus('Instalación reparada. Dale a JUGAR para volver a descargar.', null);
  } catch (err) { toast(cleanError(err), 'error'); }
  finally { btn.disabled = false; btn.textContent = 'Reparar instalación'; }
});

$('#btn-syscheck').addEventListener('click', async () => {
  const btn = $('#btn-syscheck');
  btn.disabled = true;
  try {
    const r = await api.checkSystem();
    const box = $('#sys-result');
    box.hidden = false;
    box.className = 'sys-result ' + (r.level === 'good' ? '' : r.level);
    box.textContent = '';
    const title = document.createElement('strong');
    title.textContent = r.level === 'good' ? 'Tu equipo está listo' : r.level === 'ok' ? 'Tu equipo sirve, con algunos ajustes' : 'Tu equipo va a sufrir un poco';
    const specs = document.createElement('div'); specs.className = 'sys-specs';
    specs.textContent = `${r.os} · ${r.cpu} · ${r.gpu} · ${r.ramGb} GB de RAM (${r.freeGb} libres ahora)`;
    const ul = document.createElement('ul');
    for (const t of r.tips) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
    box.append(title, specs, ul);
  } catch (err) { toast(cleanError(err), 'error'); }
  finally { btn.disabled = false; }
});

function openReport(message) {
  $('#report-sub').textContent = message || 'Se manda el registro del juego y los datos de tu equipo a LJJ Studios para ver qué pasó.';
  $('#report-error').textContent = '';
  $('#report-note').value = '';
  $('#report-send').hidden = !ljjEnabled();
  $('#report-modal').hidden = false;
  setTimeout(() => $('#report-note').focus(), 50);
}
$('#btn-report').addEventListener('click', () => openReport());
$('#report-close').addEventListener('click', () => { $('#report-modal').hidden = true; });
$('#report-modal').addEventListener('click', (e) => { if (e.target.id === 'report-modal') $('#report-modal').hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#report-modal').hidden = true; });
$('#report-send').addEventListener('click', async () => {
  const btn = $('#report-send');
  btn.disabled = true; btn.textContent = 'ENVIANDO…';
  try {
    const id = await api.sendReport($('#report-note').value.trim());
    $('#report-modal').hidden = true;
    toast(`Reporte #${id} enviado. Gracias, lo revisamos.`);
  } catch (err) { $('#report-error').textContent = cleanError(err); }
  finally { btn.disabled = false; btn.textContent = 'ENVIAR REPORTE'; }
});
$('#report-copy').addEventListener('click', async () => {
  try { await api.copyReport($('#report-note').value.trim()); toast('Reporte copiado. Pégalo en Discord o por mensaje.'); }
  catch (err) { $('#report-error').textContent = cleanError(err); }
});

// ---------- Fondo animado ----------
// Partículas de luz que suben despacio, como el polvo dorado de la imagen.
// Todo se pausa mientras se juega o si la ventana está oculta.
const scene = { parts: [], running: false, raf: 0 };
function startMotes() {
  const c = $('#motes');
  if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = c.getContext('2d');
  const fit = () => { c.width = c.clientWidth; c.height = c.clientHeight; };
  window.addEventListener('resize', fit);
  fit();
  const spawn = (anywhere) => {
    const w = c.width, h = c.height;
    // más partículas hacia la derecha, donde está el sol
    const x = Math.pow(Math.random(), 0.6) * w;
    return {
      x, y: anywhere ? Math.random() * h : h + 10,
      s: Math.random() < 0.75 ? 2 : 3 + Math.round(Math.random()),
      vy: 0.15 + Math.random() * 0.35, vx: (Math.random() - 0.4) * 0.25,
      a: 0, max: 0.35 + Math.random() * 0.5, t: Math.random() * 6,
      warm: Math.random() < 0.6,
    };
  };
  for (let i = 0; i < 45; i++) scene.parts.push(spawn(true));
  const tick = () => {
    if (!scene.running) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (scene.parts.length < 60 && Math.random() < 0.3) scene.parts.push(spawn(false));
    scene.parts = scene.parts.filter((p) => p.y > -12);
    for (const p of scene.parts) {
      p.t += 0.02; p.y -= p.vy; p.x += p.vx + Math.sin(p.t) * 0.15;
      p.a = Math.min(p.max, p.a + 0.01) * (0.75 + 0.25 * Math.sin(p.t * 2));
      ctx.globalAlpha = p.a;
      ctx.fillStyle = p.warm ? '#ffe6a8' : '#ffffff';
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
    }
    ctx.globalAlpha = 1;
    scene.raf = requestAnimationFrame(tick);
  };
  scene.tick = tick;
  syncScene();
}
function syncScene() {
  const paused = document.hidden || state.busy;
  document.body.classList.toggle('scene-paused', paused);
  if (paused) { scene.running = false; cancelAnimationFrame(scene.raf); }
  else if (!scene.running && scene.tick) { scene.running = true; scene.raf = requestAnimationFrame(scene.tick); }
}
const syncVideo = syncScene;
document.addEventListener('visibilitychange', syncScene);

// ---------- Inicio ----------
(async function init() {
  const info = await api.info();
  state.config = info.config;
  state.settings = info.settings;
  state.totalRam = info.totalRamGb;
  if (info.platform === 'darwin') document.body.classList.add('mac');
  $('#app-version').textContent = `LJJ / v${info.version}`;
  $('#about-version').textContent = `v${info.version}`;
  const ver = `${info.config.minecraftVersion} · Fabric`;
  $('#install-meta').textContent = ver;
  $('#mini-version').textContent = ver;
  renderAccount();
  checkLjjName($('#player-name').value.trim());
  if (ljjEnabled() && ljjLoggedIn()) {
    api.ljjRefresh().then((fresh) => {
      const lost = !(fresh.ljj && fresh.ljj.loggedIn);
      state.settings = fresh;
      renderAccount();
      if (lost) toast('Tu sesión de LJJ Accounts ya no es válida. Inicia sesión otra vez para jugar.', 'error');
    }).catch(() => {});
  }
  renderSettings(info);
  api.listSkins().then(({ skins }) => { skinState.list = skins; refreshHeads(); });
  if ($('#news')) startNews(info.config.news);
  startMotes();
  loadCommunity();
  // Cada 3 minutos, y nunca mientras se juega: con 200 jugadores esto mantiene
  // el servicio muy por debajo del límite gratis de Cloudflare.
  setInterval(() => { if (!document.hidden && !state.busy) loadCommunity(); }, 180000);
  setStatus('', null);
})();
