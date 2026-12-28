-- Base de datos de LJJ Accounts (Cloudflare D1)

CREATE TABLE IF NOT EXISTS accounts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  username        TEXT    NOT NULL,
  username_lower  TEXT    NOT NULL UNIQUE,
  email           TEXT    NOT NULL UNIQUE,
  pass_hash       TEXT    NOT NULL,
  pass_salt       TEXT    NOT NULL,
  last_ip         TEXT,
  last_login      INTEGER,
  created_at      INTEGER NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT    PRIMARY KEY,
  account_id  INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);

-- Para limitar cuántas cuentas se crean desde una misma IP.
CREATE TABLE IF NOT EXISTS registrations (
  ip  TEXT    NOT NULL,
  at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS registrations_ip ON registrations(ip, at);

-- Configuración del launcher que se edita desde el panel (una fila: key = 'launcher').
CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Reportes de error que mandan los jugadores desde el launcher.
CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT,
  version     TEXT,
  note        TEXT,
  system      TEXT,
  log         TEXT,
  ip          TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_ip ON reports(ip, created_at);

-- Cara de la skin (PNG 8×8 en base64) que cada jugador se puso en el launcher.
-- La pestaña JUGADORES las muestra. El servicio también la crea solo si falta.
CREATE TABLE IF NOT EXISTS heads (
  username_lower TEXT PRIMARY KEY,
  username       TEXT NOT NULL,
  png            TEXT NOT NULL,
  updated_at     INTEGER NOT NULL
);
