// Página del panel de administración de LJJ Accounts (se sirve en /admin).
// Todo lo que viene de la base de datos se pinta con textContent, nunca como HTML.
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>LJJ Accounts · Panel</title>
<style>
  :root { --bg:#08080b; --panel:#101015; --field:#0a0a0e; --line:rgba(255,255,255,.08); --line-hi:rgba(255,255,255,.16);
          --text:#f2eee8; --muted:#9e9891; --dim:#6b6762; --gold:#f0b452; --gold-soft:rgba(240,180,82,.13);
          --ok:#7fd48a; --bad:#ff8a73; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--text); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; min-height: 100vh; }
  button, input { font: inherit; color: inherit; }
  button { cursor: pointer; background: none; border: 0; }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 28px 24px 60px; }
  .badge { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: 1.5px; padding: 3px 8px; background: var(--gold-soft); color: var(--gold); border: 1px solid rgba(240,180,82,.35); border-radius: 3px; }
  h1 { font-size: 26px; font-weight: 700; margin-top: 8px; }
  .sub { color: var(--muted); font-size: 14px; }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
  input[type=text], input[type=password], input[type=search] { width: 100%; background: var(--field); border: 1px solid var(--line-hi); border-radius: 6px; padding: 10px 12px; outline: none; }
  input:focus { border-color: var(--gold); }
  .btn { padding: 9px 14px; border: 1px solid var(--line-hi); border-radius: 6px; background: #17171d; font-size: 14px; white-space: nowrap; }
  .btn:hover { border-color: var(--gold); }
  .btn.gold { background: linear-gradient(180deg,#ffe2a6,#f3bd5e 55%,#e0a043); color: #1d1408; border-color: #ffeec7; font-weight: 700; }
  .btn.danger { color: var(--bad); }
  .btn.danger:hover { border-color: var(--bad); }
  .btn:disabled { opacity: .5; cursor: default; }
  #login { max-width: 380px; margin: 14vh auto 0; padding: 26px; display: flex; flex-direction: column; gap: 14px; }
  .err { color: var(--bad); font-size: 13px; min-height: 18px; }
  #app[hidden], #login[hidden], .modal[hidden] { display: none; }
  .top { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 22px; }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 12px; margin-bottom: 18px; }
  .stat { padding: 14px 16px; }
  .stat .n { font-size: 26px; font-weight: 700; }
  .stat .l { color: var(--muted); font-size: 13px; }
  .bar { display: flex; gap: 10px; margin-bottom: 12px; }
  .table-box { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th { text-align: left; font-weight: 600; color: var(--muted); font-size: 12px; letter-spacing: .5px; padding: 12px 14px; border-bottom: 1px solid var(--line); white-space: nowrap; }
  td { padding: 11px 14px; border-bottom: 1px solid var(--line); vertical-align: middle; }
  tr:last-child td { border-bottom: 0; }
  td.name { font-weight: 600; }
  td.mono { font-family: ui-monospace, Consolas, monospace; font-size: 13px; color: #d8d2ca; }
  td.when { color: var(--muted); white-space: nowrap; }
  .pill { display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 10px; white-space: nowrap; }
  .pill.ok { background: rgba(127,212,138,.12); color: var(--ok); }
  .pill.bad { background: rgba(255,138,115,.12); color: var(--bad); }
  .pill.idle { background: rgba(255,255,255,.06); color: var(--muted); }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; }
  .actions .btn { padding: 5px 9px; font-size: 13px; }
  .empty { padding: 40px; text-align: center; color: var(--muted); }
  .pager { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; color: var(--muted); font-size: 13px; }
  .modal { position: fixed; inset: 0; background: rgba(0,0,0,.7); display: flex; align-items: center; justify-content: center; z-index: 10; padding: 20px; }
  .modal .card { width: 420px; max-width: 100%; padding: 22px; display: flex; flex-direction: column; gap: 12px; }
  .modal h2 { font-size: 20px; }
  .row { display: flex; gap: 10px; justify-content: flex-end; margin-top: 4px; }
  #toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); background: #15151a; border: 1px solid var(--line-hi); border-left: 3px solid var(--gold); padding: 11px 16px; border-radius: 6px; opacity: 0; transition: opacity .2s; pointer-events: none; }
  #toast.show { opacity: 1; }
  #toast.error { border-left-color: var(--bad); }
  @media (max-width: 700px) { .stats { grid-template-columns: 1fr; } .top { flex-direction: column; align-items: flex-start; } }
</style>
</head>
<body>

<form id="login" class="card" autocomplete="off">
  <div><span class="badge">LJJ ACCOUNTS</span><h1>Panel</h1><p class="sub">Escribe la clave de administrador.</p></div>
  <label for="key" class="sub">Clave de administrador</label>
  <input id="key" type="password" autocomplete="current-password">
  <div class="err" id="login-err" role="alert"></div>
  <button class="btn gold" type="submit">ENTRAR</button>
</form>

<div id="app" class="wrap" hidden>
  <div class="top">
    <div><span class="badge">LJJ ACCOUNTS</span><h1>Cuentas del Dedsafio 4</h1></div>
    <button class="btn" id="exit">Salir del panel</button>
  </div>
  <div class="stats">
    <div class="card stat"><div class="n" id="s-total">0</div><div class="l">Cuentas</div></div>
    <div class="card stat"><div class="n" id="s-active">0</div><div class="l">Jugaron en los últimos 7 días</div></div>
    <div class="card stat"><div class="n" id="s-locked">0</div><div class="l">Bloqueadas por intentos fallidos</div></div>
  </div>
  <div class="bar">
    <input id="q" type="search" placeholder="Buscar por nombre, correo o IP" spellcheck="false">
    <button class="btn" id="reload">Actualizar</button>
  </div>
  <div class="card table-box">
    <table>
      <thead><tr><th>JUGADOR</th><th>CORREO</th><th>ÚLTIMA IP</th><th>ÚLTIMO INGRESO</th><th>CREADA</th><th>ESTADO</th><th>ACCIONES</th></tr></thead>
      <tbody id="rows"></tbody>
    </table>
    <div class="empty" id="empty" hidden>No hay cuentas que coincidan.</div>
  </div>
  <div class="pager">
    <span id="count"></span>
    <span><button class="btn" id="prev">Anterior</button> <button class="btn" id="next">Siguiente</button></span>
  </div>
</div>

<div class="modal" id="modal" hidden>
  <form class="card" id="modal-form" autocomplete="off">
    <h2 id="m-title"></h2>
    <p class="sub" id="m-text"></p>
    <input id="m-input" type="text" hidden>
    <div class="err" id="m-err" role="alert"></div>
    <div class="row"><button type="button" class="btn" id="m-cancel">Cancelar</button><button type="submit" class="btn gold" id="m-ok">Confirmar</button></div>
  </form>
</div>

<div id="toast"></div>

<script>
(() => {
  const $ = (id) => document.getElementById(id);
  let key = sessionStorage.getItem('ljj-admin') || '';
  let page = 1, pages = 1, searchTimer = null, now = Date.now();

  function toast(text, error) {
    const t = $('toast'); t.textContent = text; t.className = 'show' + (error ? ' error' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, 3500);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { 'Authorization': 'Bearer ' + key, 'content-type': 'application/json' } });
    let body = {}; try { body = await res.json(); } catch {}
    if (res.status === 401) { logout(body.error || 'Clave incorrecta.'); throw new Error(body.error || 'Clave incorrecta.'); }
    if (!res.ok) throw new Error(body.error || ('Error ' + res.status));
    return body;
  }

  function ago(ms) {
    if (!ms) return '—';
    const d = now - ms, m = Math.round(d / 60000);
    if (m < 1) return 'ahora';
    if (m < 60) return 'hace ' + m + ' min';
    const h = Math.round(m / 60); if (h < 24) return 'hace ' + h + ' h';
    const days = Math.round(h / 24); if (days < 31) return 'hace ' + days + ' d';
    return new Date(ms).toLocaleDateString('es-CO');
  }

  function cell(text, cls) { const td = document.createElement('td'); if (cls) td.className = cls; td.textContent = text; return td; }
  function btn(label, onClick, cls) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (cls ? ' ' + cls : ''); b.textContent = label; b.addEventListener('click', onClick); return b; }

  async function load() {
    try {
      const q = $('q').value.trim();
      const data = await api('/v1/admin/accounts?page=' + page + (q ? '&q=' + encodeURIComponent(q) : ''));
      now = data.now; pages = data.pages; page = data.page;
      $('s-total').textContent = data.stats.total; $('s-active').textContent = data.stats.active; $('s-locked').textContent = data.stats.locked;
      const rows = $('rows'); rows.textContent = '';
      for (const a of data.accounts) {
        const tr = document.createElement('tr');
        tr.append(cell(a.username, 'name'), cell(a.email), cell(a.last_ip || '—', 'mono'), cell(ago(a.last_login), 'when'), cell(ago(a.created_at), 'when'));
        const st = document.createElement('td'); const pill = document.createElement('span');
        const locked = a.locked_until > now;
        pill.className = 'pill ' + (locked ? 'bad' : a.sessions > 0 ? 'ok' : 'idle');
        pill.textContent = locked ? 'Bloqueada' : a.sessions > 0 ? 'Activa' : 'Sin sesión';
        st.append(pill); tr.append(st);
        const act = document.createElement('td'); const box = document.createElement('div'); box.className = 'actions';
        if (locked) box.append(btn('Desbloquear', () => run(a, 'unlock', 'Cuenta desbloqueada.')));
        box.append(
          btn('Quitar IP', () => confirmAction(a, 'clear-ip', 'Quitar IP de ' + a.username, 'El servidor no lo dejará entrar hasta que vuelva a abrir el launcher. Úsalo si alguien más está entrando con su nombre.', 'IP borrada.')),
          btn('Cerrar sesiones', () => confirmAction(a, 'logout', 'Cerrar sesiones de ' + a.username, 'Tendrá que volver a escribir su contraseña en el launcher.', 'Sesiones cerradas.')),
          btn('Contraseña', () => passwordAction(a)),
          btn('Borrar', () => deleteAction(a), 'danger'),
        );
        act.append(box); tr.append(act); rows.append(tr);
      }
      $('empty').hidden = data.accounts.length > 0;
      $('count').textContent = data.total + ' cuenta' + (data.total === 1 ? '' : 's') + ' · página ' + page + ' de ' + pages;
      $('prev').disabled = page <= 1; $('next').disabled = page >= pages;
    } catch (e) { if (key) toast(e.message, true); }
  }

  async function run(a, action, done, body) {
    try {
      await api('/v1/admin/accounts/' + a.id + '/' + action, { method: 'POST', body: JSON.stringify(body || {}) });
      toast(done); load(); return true;
    } catch (e) { toast(e.message, true); return false; }
  }

  let modalSubmit = null;
  function openModal({ title, text, input, placeholder, ok, danger, onSubmit }) {
    $('m-title').textContent = title; $('m-text').textContent = text; $('m-err').textContent = '';
    const i = $('m-input'); i.hidden = !input; i.value = ''; i.type = input === 'password' ? 'password' : 'text'; i.placeholder = placeholder || '';
    $('m-ok').textContent = ok || 'Confirmar'; $('m-ok').className = 'btn ' + (danger ? 'danger' : 'gold');
    modalSubmit = onSubmit; $('modal').hidden = false; setTimeout(() => (input ? i : $('m-ok')).focus(), 30);
  }
  function closeModal() { $('modal').hidden = true; modalSubmit = null; }
  $('m-cancel').addEventListener('click', closeModal);
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modal').hidden) closeModal(); });
  $('m-input').addEventListener('input', () => { $('m-err').textContent = ''; });
  $('modal-form').addEventListener('submit', async (e) => {
    e.preventDefault(); if (!modalSubmit) return;
    const msg = await modalSubmit($('m-input').value);
    if (msg) $('m-err').textContent = msg; else closeModal();
  });

  function confirmAction(a, action, title, text, done) {
    openModal({ title, text, onSubmit: async () => (await run(a, action, done)) ? null : 'No se pudo completar.' });
  }
  function passwordAction(a) {
    openModal({ title: 'Nueva contraseña para ' + a.username, text: 'Pásale la contraseña nueva al jugador. Se le cerrarán las sesiones y tendrá que entrar con esta.', input: 'text', placeholder: 'Mínimo 8 caracteres', ok: 'Cambiar',
      onSubmit: async (v) => { if (v.length < 8) return 'Debe tener al menos 8 caracteres.'; return (await run(a, 'password', 'Contraseña cambiada.', { password: v })) ? null : 'No se pudo cambiar.'; } });
  }
  function deleteAction(a) {
    openModal({ title: 'Borrar la cuenta ' + a.username, text: 'Se borra para siempre y el nombre queda libre para cualquiera. Escribe ' + a.username + ' para confirmar.', input: 'text', placeholder: a.username, ok: 'Borrar cuenta', danger: true,
      onSubmit: async (v) => { if (v.trim().toLowerCase() !== a.username.toLowerCase()) return 'El nombre no coincide.'; return (await run(a, 'delete', 'Cuenta borrada.')) ? null : 'No se pudo borrar.'; } });
  }

  function logout(message) {
    key = ''; sessionStorage.removeItem('ljj-admin');
    $('app').hidden = true; $('login').hidden = false; $('login-err').textContent = message || ''; $('key').focus();
  }
  $('exit').addEventListener('click', () => logout(''));
  $('login').addEventListener('submit', async (e) => {
    e.preventDefault(); key = $('key').value.trim(); if (!key) return;
    try { await api('/v1/admin/accounts?page=1'); sessionStorage.setItem('ljj-admin', key); $('key').value = ''; show(); }
    catch (err) { $('login-err').textContent = err.message; }
  });
  function show() { $('login').hidden = true; $('app').hidden = false; page = 1; load(); }

  $('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { page = 1; load(); }, 300); });
  $('reload').addEventListener('click', load);
  $('prev').addEventListener('click', () => { if (page > 1) { page--; load(); } });
  $('next').addEventListener('click', () => { if (page < pages) { page++; load(); } });

  if (key) show(); else $('key').focus();
})();
</script>
</body>
</html>`;
