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
  #toast { position: fixed; left: 50%; top: 20px; z-index: 40; transform: translateX(-50%); background: #15151a; border: 1px solid var(--line-hi); border-left: 3px solid var(--gold); padding: 11px 16px; border-radius: 6px; opacity: 0; transition: opacity .2s; pointer-events: none; }
  #toast.show { opacity: 1; }
  #toast.error { border-left-color: var(--bad); }
  .tabs { display: flex; gap: 4px; margin-bottom: 18px; border-bottom: 1px solid var(--line); }
  .tabs button { padding: 10px 16px; color: var(--muted); border-bottom: 2px solid transparent; margin-bottom: -1px; font-weight: 600; }
  .tabs button.on { color: var(--text); border-bottom-color: var(--gold); }
  .tab[hidden] { display: none; }
  .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 14px; }
  .sect { padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  .sect h3 { font-size: 15px; }
  .sect .help { color: var(--muted); font-size: 13px; }
  .lbl { font-size: 12px; color: var(--muted); margin-bottom: -4px; }
  textarea, select, input[type=datetime-local], input[type=url] { width: 100%; background: var(--field); border: 1px solid var(--line-hi); border-radius: 6px; padding: 10px 12px; outline: none; font: inherit; color: inherit; }
  textarea { min-height: 110px; resize: vertical; font-family: ui-monospace, Consolas, monospace; font-size: 13px; }
  textarea:focus, select:focus { border-color: var(--gold); }
  .check { display: flex; align-items: center; gap: 8px; }
  input[type=checkbox] { accent-color: var(--gold); width: 16px; height: 16px; }
  .grid2 > div > .lbl { margin-bottom: 6px; }
  .savebar { position: sticky; bottom: 0; display: flex; justify-content: flex-end; align-items: center; gap: 12px; padding: 14px 0; background: linear-gradient(transparent, var(--bg) 40%); }
  .span2 { grid-column: span 2; }
  pre.log { white-space: pre-wrap; word-break: break-all; max-height: 60vh; overflow: auto; background: var(--field); border: 1px solid var(--line); border-radius: 6px; padding: 12px; font-size: 12px; }
  .modal .card.wide { width: 900px; }
  @media (max-width: 700px) { .grid2 { grid-template-columns: 1fr; } .span2 { grid-column: auto; } .stats { grid-template-columns: 1fr; } .top { flex-direction: column; align-items: flex-start; } }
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
    <div><span class="badge">LJJ ACCOUNTS</span><h1>Panel del Dedsafio 4</h1></div>
    <button class="btn" id="exit">Salir del panel</button>
  </div>
  <nav class="tabs">
    <button data-tab="accounts" class="on">Cuentas</button>
    <button data-tab="launcher">Launcher</button>
    <button data-tab="reports">Reportes</button>
  </nav>
  <section class="tab" id="tab-accounts">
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
  </section>

  <section class="tab" id="tab-launcher" hidden>
    <p class="sub" style="margin-bottom:14px">Lo que cambies aquí les llega a todos los launchers en unos 3 minutos (o al instante si le dan a ↻), sin sacar actualización.</p>
    <div class="grid2">
      <div class="card sect">
        <h3>Evento</h3>
        <div class="lbl">Texto del chip (antes de empezar)</div>
        <input type="text" id="c-event-label" maxlength="40" placeholder="INSCRIPCIONES ABIERTAS">
        <div class="lbl">Fecha y hora de inicio (hora de tu computador)</div>
        <input type="datetime-local" id="c-event-start">
        <div class="help">Con fecha, la barra muestra la cuenta regresiva y al llegar a cero cambia a "EN CURSO". Déjala vacía para mostrar solo el texto.</div>
      </div>
      <div class="card sect">
        <h3>Servidor</h3>
        <div class="lbl">IP o dirección del servidor</div>
        <input type="text" id="c-server" maxlength="120" placeholder="play.tuservidor.com o 123.45.67.89:25565">
        <div class="help">El launcher muestra si está encendido, cuántos jugadores hay y el ping, y entra directo ahí al darle a JUGAR.</div>
      </div>
      <div class="card sect">
        <h3>Directo</h3>
        <label class="check"><input type="checkbox" id="c-live-on"> Estamos en vivo ahora</label>
        <div class="lbl">Enlace del directo</div>
        <input type="url" id="c-live-url" placeholder="https://kick.com/...">
        <div class="lbl">Texto del botón</div>
        <input type="text" id="c-live-label" maxlength="24" placeholder="EN VIVO">
      </div>
      <div class="card sect">
        <h3>Anuncio</h3>
        <textarea id="c-ann-text" maxlength="280" style="min-height:70px;font-family:inherit;font-size:14px" placeholder="Ej: El servidor abre hoy a las 6 pm. Actualicen el launcher."></textarea>
        <div class="lbl">Tipo</div>
        <select id="c-ann-level"><option value="info">Normal</option><option value="warn">Aviso (amarillo)</option><option value="hot">Importante (rojo)</option></select>
        <div class="help">Sale arriba en el launcher. Cada jugador puede cerrarlo; si cambias el texto le vuelve a salir. Déjalo vacío para no mostrar nada.</div>
      </div>
      <div class="card sect span2">
        <h3>Redes</h3>
        <div class="grid2">
          <div><div class="lbl">Discord</div><input type="url" id="c-l-discord" placeholder="https://discord.gg/..."></div>
          <div><div class="lbl">YouTube</div><input type="url" id="c-l-youtube" placeholder="https://youtube.com/@..."></div>
          <div><div class="lbl">TikTok</div><input type="url" id="c-l-tiktok" placeholder="https://tiktok.com/@..."></div>
          <div><div class="lbl">Kick</div><input type="url" id="c-l-kick" placeholder="https://kick.com/..."></div>
          <div><div class="lbl">Twitch</div><input type="url" id="c-l-twitch" placeholder="https://twitch.tv/..."></div>
          <div><div class="lbl">Instagram</div><input type="url" id="c-l-instagram" placeholder="https://instagram.com/..."></div>
          <div><div class="lbl">X</div><input type="url" id="c-l-x" placeholder="https://x.com/..."></div>
        </div>
        <div class="help">Solo aparecen los que llenes.</div>
      </div>
      <div class="card sect span2">
        <h3>Creadores</h3>
        <textarea id="c-creators" placeholder="Nombre de Minecraft | Rol o descripción | https://enlace-a-su-canal"></textarea>
        <div class="help">Uno por línea: nombre de Minecraft, rol y enlace separados por |. El rol y el enlace son opcionales. Salen en la pestaña CREADORES con su cabeza de Minecraft.</div>
      </div>
      <div class="card sect span2">
        <h3>Orden de los grupos en JUGADORES</h3>
        <div class="grid2" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div><div class="lbl">Primero</div><select id="c-ord-0"></select></div>
          <div><div class="lbl">Segundo</div><select id="c-ord-1"></select></div>
          <div><div class="lbl">Tercero</div><select id="c-ord-2"></select></div>
        </div>
        <div class="help">Si eliges el mismo grupo dos veces, el que falte se pone al final.</div>
      </div>
      <div class="card sect">
        <h3>Jugadores invitados</h3>
        <textarea id="c-p-inv" placeholder="Nombre de Minecraft | Rol"></textarea>
        <div class="help">Uno por línea: nombre de Minecraft y rol separados por |. El rol es opcional (ej: Constructor, Médico, Líder).</div>
      </div>
      <div class="card sect">
        <h3>Jugadores de paga</h3>
        <textarea id="c-p-paga" placeholder="Nombre de Minecraft | Rol"></textarea>
        <div class="help">Igual que los invitados. Salen en la pestaña JUGADORES del launcher, cada grupo por separado.</div>
      </div>
      <div class="card sect">
        <h3>Nutrias de rol</h3>
        <textarea id="c-n-rol" placeholder="Nombre de Minecraft | Rol"></textarea>
        <div class="help">Salen en el grupo NUTRIAS con la etiqueta Nutria de rol. El rol de al lado es opcional.</div>
      </div>
      <div class="card sect">
        <h3>Nutrias mod</h3>
        <textarea id="c-n-mod" placeholder="Nombre de Minecraft | Rol"></textarea>
        <div class="help">Salen en el grupo NUTRIAS con la etiqueta Nutria mod.</div>
      </div>
      <div class="card sect span2">
        <h3>Créditos del launcher</h3>
        <textarea id="c-credits" placeholder="Nombre | Rol | https://enlace (opcional)"></textarea>
        <div class="help">Quienes hicieron el launcher, uno por línea. Si el nombre es de Minecraft sale con su cabeza. Salen en la pestaña CRÉDITOS.</div>
      </div>
      <div class="card sect">
        <h3>Lista blanca</h3>
        <label class="check"><input type="checkbox" id="c-wl-on"> Solo pueden entrar los de esta lista</label>
        <textarea id="c-wl-names" placeholder="Un nombre por línea"></textarea>
        <div class="help">La revisa el mod del servidor. Sirve para premium y no premium.</div>
      </div>
      <div class="card sect">
        <h3>Organizadores</h3>
        <textarea id="c-admins" placeholder="Un nombre por línea"></textarea>
        <div class="help">A estos jugadores les aparece el engranaje del panel en la barra del launcher. La clave del panel se sigue pidiendo igual.</div>
      </div>
      <div class="card sect span2">
        <h3>Opciones del juego predefinidas</h3>
        <textarea id="c-options" style="min-height:160px" placeholder="lang:es_es&#10;renderDistance:10&#10;guiScale:3"></textarea>
        <div class="help">Formato de options.txt de Minecraft. Se aplica solo la primera vez que alguien abre el juego, así que no les borra lo que ellos cambien después.</div>
      </div>
    </div>
    <div class="savebar"><span class="sub" id="c-status"></span><button class="btn" id="c-reload">Descartar cambios</button><button class="btn gold" id="c-save">GUARDAR</button></div>
  </section>

  <section class="tab" id="tab-reports" hidden>
    <div class="bar"><p class="sub" style="flex:1">Errores que mandaron los jugadores desde el launcher. Se guardan los últimos 300.</p><button class="btn" id="r-reload">Actualizar</button></div>
    <div class="card table-box">
      <table>
        <thead><tr><th>JUGADOR</th><th>QUÉ PASÓ</th><th>VERSIÓN</th><th>CUÁNDO</th><th></th></tr></thead>
        <tbody id="r-rows"></tbody>
      </table>
      <div class="empty" id="r-empty" hidden>No hay reportes. Buena señal.</div>
    </div>
  </section>
</div>

<div class="modal" id="rmodal" hidden>
  <div class="card wide">
    <h2 id="r-title"></h2>
    <p class="sub" id="r-meta"></p>
    <pre class="log" id="r-log"></pre>
    <div class="row"><button class="btn" id="r-copy">Copiar</button><button class="btn danger" id="r-del">Borrar</button><button class="btn gold" id="r-close">Cerrar</button></div>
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

  // ---------- Pestañas ----------
  let tab = 'accounts';
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.tab;
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.tab').forEach((t) => { t.hidden = t.id !== 'tab-' + tab; });
    if (tab === 'launcher') loadConfig();
    if (tab === 'reports') loadReports();
  }));

  // ---------- Launcher ----------
  const LINKS = ['discord', 'youtube', 'tiktok', 'kick', 'twitch', 'instagram', 'x'];
  const lines = (v) => v.split(/\\r?\\n/).map((x) => x.trim()).filter(Boolean);
  function toLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso); const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fillConfig(c) {
    $('c-event-label').value = c.event.label; $('c-event-start').value = toLocalInput(c.event.start);
    $('c-server').value = c.server.address;
    $('c-live-on').checked = c.live.on; $('c-live-url').value = c.live.url; $('c-live-label').value = c.live.label;
    $('c-ann-text').value = c.announcement.text; $('c-ann-level').value = c.announcement.level;
    LINKS.forEach((k) => { $('c-l-' + k).value = c.links[k] || ''; });
    $('c-creators').value = c.creators.map((x) => [x.name, x.role, x.url].filter((v, i) => v || i === 0).join(' | ')).join('\\n');
    const pl = (g) => c.players.filter((x) => x.group === g).map((x) => [x.name, x.role].filter(Boolean).join(' | ')).join('\\n');
    const GROUPS = [['nutria', 'Nutrias'], ['paga', 'Jugadores de paga'], ['invitado', 'Jugadores invitados']];
    [0, 1, 2].forEach((i) => {
      const sel = $('c-ord-' + i); sel.textContent = '';
      GROUPS.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); });
      sel.value = (c.playersOrder || [])[i] || GROUPS[i][0];
    });
    $('c-p-inv').value = pl('invitado'); $('c-p-paga').value = pl('paga');
    const nu = (k) => c.players.filter((x) => x.group === 'nutria' && x.nutria === k).map((x) => [x.name, x.role].filter(Boolean).join(' | ')).join('\\n');
    $('c-n-rol').value = nu('rol'); $('c-n-mod').value = nu('mod');
    $('c-credits').value = c.credits.map((x) => [x.name, x.role, x.url].filter((v, i) => v || i === 0).join(' | ')).join('\\n');
    $('c-wl-on').checked = c.whitelist.enabled; $('c-wl-names').value = c.whitelist.names.join('\\n');
    $('c-admins').value = c.admins.join('\\n');
    $('c-options').value = c.options;
    $('c-status').textContent = '';
  }
  let lastAnn = '';
  async function loadConfig() {
    try { const d = await api('/v1/admin/config'); lastAnn = d.config.announcement.text; fillConfig(d.config); } catch (e) { toast(e.message, true); }
  }
  $('c-reload').addEventListener('click', loadConfig);
  $('c-save').addEventListener('click', async () => {
    const start = $('c-event-start').value;
    const links = {}; LINKS.forEach((k) => { links[k] = $('c-l-' + k).value.trim(); });
    const annText = $('c-ann-text').value.trim();
    const config = {
      event: { label: $('c-event-label').value, start: start ? new Date(start).toISOString() : '' },
      server: { address: $('c-server').value.trim() },
      live: { on: $('c-live-on').checked, url: $('c-live-url').value.trim(), label: $('c-live-label').value },
      announcement: { text: annText, level: $('c-ann-level').value, id: annText ? (annText === lastAnn ? undefined : String(Date.now())) : '' },
      links,
      creators: lines($('c-creators').value).map((l) => { const [name, role, url] = l.split('|').map((x) => (x || '').trim()); return { name, role, url }; }),
      players: [['invitado', 'c-p-inv'], ['paga', 'c-p-paga'], ['nutria', 'c-n-rol', 'rol'], ['nutria', 'c-n-mod', 'mod']].flatMap(([group, id, nutria]) => lines($(id).value).map((l) => { const [name, role] = l.split('|').map((x) => (x || '').trim()); return { name, role, group, nutria }; })),
      playersOrder: [0, 1, 2].map((i) => $('c-ord-' + i).value),
      credits: lines($('c-credits').value).map((l) => { const [name, role, url] = l.split('|').map((x) => (x || '').trim()); return { name, role, url }; }),
      whitelist: { enabled: $('c-wl-on').checked, names: lines($('c-wl-names').value) },
      admins: lines($('c-admins').value),
      options: $('c-options').value,
    };
    try {
      const cur = await api('/v1/admin/config');
      if (config.announcement.id === undefined) config.announcement.id = cur.config.announcement.id || String(Date.now());
      const d = await api('/v1/admin/config', { method: 'POST', body: JSON.stringify({ config }) });
      lastAnn = d.config.announcement.text; fillConfig(d.config);
      const dropped = config.creators.length - d.config.creators.length;
      $('c-status').textContent = 'Guardado.' + (dropped > 0 ? ' Se ignoraron ' + dropped + ' creador(es) con nombre no válido.' : '');
      toast('Guardado. Les llega a los launchers en unos 3 minutos.');
    } catch (e) { toast(e.message, true); }
  });

  // ---------- Reportes ----------
  let openReport = null;
  async function loadReports() {
    try {
      const d = await api('/v1/admin/reports'); now = d.now;
      const rows = $('r-rows'); rows.textContent = '';
      for (const r of d.reports) {
        const tr = document.createElement('tr');
        tr.append(cell(r.username || '—', 'name'), cell(r.note || 'Sin descripción'), cell(r.version || '—', 'mono'), cell(ago(r.created_at), 'when'));
        const td = document.createElement('td'); td.append(btn('Ver', () => showReport(r.id))); tr.append(td); rows.append(tr);
      }
      $('r-empty').hidden = d.reports.length > 0;
    } catch (e) { toast(e.message, true); }
  }
  async function showReport(id) {
    try {
      const { report: r } = await api('/v1/admin/reports/' + id); openReport = r;
      $('r-title').textContent = 'Reporte de ' + (r.username || 'jugador sin nombre');
      $('r-meta').textContent = [r.note || 'Sin descripción', 'Launcher ' + (r.version || '?'), new Date(r.created_at).toLocaleString('es-CO'), 'IP ' + (r.ip || '?')].join(' · ');
      $('r-log').textContent = (r.system ? '== EQUIPO ==\\n' + r.system + '\\n\\n' : '') + '== LOG ==\\n' + (r.log || '(vacío)');
      $('rmodal').hidden = false;
    } catch (e) { toast(e.message, true); }
  }
  $('r-close').addEventListener('click', () => { $('rmodal').hidden = true; });
  $('r-copy').addEventListener('click', () => { navigator.clipboard.writeText($('r-log').textContent).then(() => toast('Copiado.')); });
  $('r-del').addEventListener('click', async () => {
    if (!openReport) return;
    try { await api('/v1/admin/reports/' + openReport.id + '/delete', { method: 'POST', body: '{}' }); $('rmodal').hidden = true; toast('Reporte borrado.'); loadReports(); }
    catch (e) { toast(e.message, true); }
  });
  $('r-reload').addEventListener('click', loadReports);

  if (key) show(); else $('key').focus();
})();
</script>
</body>
</html>`;
