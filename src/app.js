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
    setStatus('Listo para el desafío', null);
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
  $('#autojoin').disabled = !state.config.serverAddress;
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
  if (skinState.viewer) skinState.viewer.loadSkin(src, { model: model === 'slim' ? 'slim' : 'default' });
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
function openSkins() {
  updateSkinModeText();
  loadSkins();
}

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
  syncVideo();
  setStatus(code === 0 ? 'Partida terminada. ¿Otra ronda?' : `Minecraft se cerró con código ${code}. Mira el registro en Ajustes.`, null);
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
function renderUpdate(u) {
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

// ---------- Video de fondo ----------
// Se pausa mientras se juega o si la ventana está oculta, para no gastar GPU.
const video = document.getElementById('bg-video');
function syncVideo() {
  if (!video) return;
  if (document.hidden || state.busy) video.pause();
  else video.play().catch(() => {});
}
document.addEventListener('visibilitychange', syncVideo);

// ---------- Inicio ----------
(async function init() {
  const info = await api.info();
  state.config = info.config;
  state.settings = info.settings;
  state.totalRam = info.totalRamGb;
  if (info.platform === 'darwin') document.body.classList.add('mac');
  $('#app-version').textContent = `LJJ / v${info.version}`;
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
  startNews(info.config.news);
  setStatus('Listo para el desafío', null);
})();
