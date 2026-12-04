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
  if (id === 'mods') renderMods();
}
$$('.nav-item').forEach((b) => b.addEventListener('click', () => showPage(b.dataset.page)));
$$('[data-open]').forEach((b) => b.addEventListener('click', () => api.openFolder(b.dataset.open)));
$$('[data-win]').forEach((b) => b.addEventListener('click', () => api.windowControl(b.dataset.win)));

// ---------- Cuenta ----------
function renderAccount() {
  const acc = state.settings.account || {};
  const ms = acc.type === 'microsoft';
  const input = $('#player-name');
  input.value = acc.name || '';
  input.disabled = ms;
  $('#btn-ms').textContent = ms ? 'Cambiar a sin premium' : 'Entrar con Microsoft';
  $('#side-name').textContent = acc.name || 'Sin nombre';
  $('#side-type').textContent = ms ? 'PREMIUM' : 'NO PREMIUM';
  $('#side-head').src = headUrl(acc.name);
  $('#player-head').src = headUrl(acc.name);
  $('#account-desc').textContent = ms
    ? `Sesión de Microsoft activa como ${acc.name}.`
    : 'Estás usando un nombre sin premium. Sirve para servidores no premium.';
  $('#btn-logout').style.display = ms ? '' : 'none';
  validateName();
}
function validateName() {
  const acc = state.settings.account || {};
  const hint = $('#name-hint');
  if (acc.type === 'microsoft') { hint.textContent = '✓ Cuenta premium'; hint.className = 'hint good'; return true; }
  const v = $('#player-name').value.trim();
  if (!v) { hint.textContent = 'Escribe tu nombre'; hint.className = 'hint'; return false; }
  if (!NAME_RE.test(v)) { hint.textContent = '3 a 16: letras, números o _'; hint.className = 'hint bad'; return false; }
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
    $('#side-head').src = $('#player-head').src = headUrl(name);
  }, 400);
});

$('#btn-ms').addEventListener('click', async () => {
  if (state.settings.account.type === 'microsoft') {
    state.settings = await api.logout();
    renderAccount();
    return;
  }
  try {
    setStatus('Esperando inicio de sesión de Microsoft…', null);
    state.settings = await api.loginMicrosoft();
    renderAccount();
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
  $('#ram-pill').textContent = `${v} GB de RAM asignada`;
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

// ---------- Mods ----------
async function renderMods() {
  const list = $('#mod-list');
  const mods = await api.listMods();
  if (!mods.length) {
    list.innerHTML = '<div class="empty">Todavía no hay mods. Se descargan al darle a Jugar, o puedes copiar los tuyos en la carpeta.</div>';
    return;
  }
  list.innerHTML = '';
  for (const m of mods) {
    const row = document.createElement('div');
    row.className = `mod ${m.enabled ? '' : 'off'}`;
    const name = m.file.replace(/\.jar(\.disabled)?$/, '');
    row.innerHTML = `
      <span class="badge ${m.event ? '' : 'own'}">${m.event ? 'EVENTO' : 'TUYO'}</span>
      <span class="mod-name"></span>
      <span class="mod-size">${fmtSize(m.size)}</span>
      <button class="switch ${m.enabled ? 'on' : ''}" ${m.event ? 'disabled title="Los mods del evento son obligatorios"' : ''}></button>`;
    row.querySelector('.mod-name').textContent = name;
    row.querySelector('.switch').addEventListener('click', async () => {
      await api.toggleMod(m.file);
      renderMods();
    });
    list.appendChild(row);
  }
}

// ---------- Jugar ----------
$('#play-btn').addEventListener('click', async () => {
  if (state.busy) return;
  if (!validateName()) { toast('Primero escribe un nombre válido.', 'error'); $('#player-name').focus(); return; }
  state.busy = true;
  $('#play-btn').disabled = true;
  $('#play-sub').textContent = 'Preparando…';
  try {
    await api.launch();
    $('#play-sub').textContent = 'En juego';
    syncVideo();
  } catch (err) {
    state.busy = false;
    $('#play-btn').disabled = false;
    $('#play-sub').textContent = 'Dedsafio 4';
    setStatus('No se pudo iniciar', null);
    toast(cleanError(err), 'error');
  }
});

api.onStatus((p) => setStatus(p.text, p.percent));
api.onClosed((code) => {
  state.busy = false;
  $('#play-btn').disabled = false;
  $('#play-sub').textContent = 'Dedsafio 4';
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
  renderSettings(info);
  startNews(info.config.news);
  setStatus('Listo para el desafío', null);
})();
