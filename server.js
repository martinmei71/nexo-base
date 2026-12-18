import fs from "node:fs";
import path from "node:path";
import express from "express";
import Database from "better-sqlite3";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import crypto from "node:crypto";
import multer from "multer";

const app = express();

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.resolve("data", "database.sqlite");
const BRANDING_DIR = path.resolve(path.dirname(DB_PATH), "branding");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(BRANDING_DIR, { recursive: true });
let db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

function ensureColumn(table, col, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name);
  if (!cols.includes(col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

function ensureSchema() {
  // Create tables if missing (safe)
  db.exec(`
    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_destino TEXT NOT NULL,
      curier TEXT NOT NULL,
      id_envio TEXT NOT NULL,
      id_retorno TEXT,
      solicitante TEXT NOT NULL,
      tipo TEXT NOT NULL,
      estado TEXT NOT NULL,
      data_solicitude TEXT NOT NULL,
      data_estimada_entrega TEXT,
      orixe TEXT,
      destino TEXT,
      telefono TEXT,
      mail TEXT,
      direccion TEXT,
      empresa TEXT,
      unidades INTEGER DEFAULT 1,
      descricion TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      value TEXT NOT NULL,
      UNIQUE(type, value)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );


CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  disabled INTEGER NOT NULL DEFAULT 0,
  theme TEXT DEFAULT 'auto',
  accent_color TEXT DEFAULT '#8b6cef',
  accent_color_rgb TEXT DEFAULT '139, 108, 239',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
`);

  // Migrations for older DBs (add missing columns safely)
  ensureColumn("shipments", "id_retorno", "id_retorno TEXT");
  ensureColumn("shipments", "orixe", "orixe TEXT");
  ensureColumn("shipments", "destino", "destino TEXT");
  ensureColumn("shipments", "telefono", "telefono TEXT");
  ensureColumn("shipments", "mail", "mail TEXT");
  ensureColumn("shipments", "direccion", "direccion TEXT");
  ensureColumn("shipments", "empresa", "empresa TEXT");
  ensureColumn("shipments", "unidades", "unidades INTEGER DEFAULT 1");
  ensureColumn("shipments", "descricion", "descricion TEXT");
  ensureColumn("shipments", "is_archived", "is_archived INTEGER NOT NULL DEFAULT 0");
  ensureColumn("shipments", "archived_at", "archived_at TEXT");
  ensureColumn("shipments", "created_at", "created_at TEXT NOT NULL DEFAULT (datetime('now'))");
  ensureColumn("shipments", "updated_at", "updated_at TEXT NOT NULL DEFAULT (datetime('now'))");
  ensureColumn("shipments", "cod_recollida", "cod_recollida TEXT");
  ensureColumn("shipments", "has_batteries", "has_batteries INTEGER NOT NULL DEFAULT 0");
  ensureColumn("shipments", "battery_bultos", "battery_bultos INTEGER NOT NULL DEFAULT 0");
  ensureColumn("shipments", "envio_completado", "envio_completado INTEGER NOT NULL DEFAULT 0");
  ensureColumn("shipments", "retorno_completado", "retorno_completado INTEGER NOT NULL DEFAULT 0");
  ensureColumn("shipments", "orixe_empresa", "orixe_empresa TEXT");
  ensureColumn("shipments", "orixe_contacto", "orixe_contacto TEXT");
  ensureColumn("shipments", "orixe_destino", "orixe_destino TEXT");
  ensureColumn("shipments", "orixe_telefono", "orixe_telefono TEXT");
  ensureColumn("shipments", "orixe_mail", "orixe_mail TEXT");
  ensureColumn("shipments", "orixe_direccion", "orixe_direccion TEXT");
  ensureColumn("shipments", "dest_empresa", "dest_empresa TEXT");
  ensureColumn("shipments", "dest_contacto", "dest_contacto TEXT");
  ensureColumn("shipments", "dest_destino", "dest_destino TEXT");
  ensureColumn("shipments", "dest_telefono", "dest_telefono TEXT");
  ensureColumn("shipments", "dest_mail", "dest_mail TEXT");
  ensureColumn("shipments", "dest_direccion", "dest_direccion TEXT");
  ensureColumn("options", "sort_order", "sort_order INTEGER NOT NULL DEFAULT 0");
  ensureColumn("users", "full_name", "full_name TEXT");
  ensureColumn("users", "theme", "theme TEXT DEFAULT 'auto'");
  ensureColumn("users", "accent_color", "accent_color TEXT DEFAULT '#8b6cef'");
  ensureColumn("users", "accent_color_rgb", "accent_color_rgb TEXT DEFAULT '139, 108, 239'");
  ensureColumn("users", "last_seen_announcement_id", "last_seen_announcement_id INTEGER NOT NULL DEFAULT 0");

  // Indexes (safe)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_shipments_archived ON shipments(is_archived);
    CREATE INDEX IF NOT EXISTS idx_shipments_idenvio ON shipments(id_envio);
    CREATE INDEX IF NOT EXISTS idx_shipments_empresa ON shipments(empresa);
    CREATE INDEX IF NOT EXISTS idx_shipments_estado ON shipments(estado);
    CREATE INDEX IF NOT EXISTS idx_shipments_curier ON shipments(curier);
    CREATE INDEX IF NOT EXISTS idx_shipments_tipo ON shipments(tipo);

    CREATE TABLE IF NOT EXISTS shipment_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shipment_id INTEGER NOT NULL,
      author TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(shipment_id) REFERENCES shipments(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_comments_shipment ON shipment_comments(shipment_id);

    CREATE TABLE IF NOT EXISTS shipment_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shipment_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      user TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(shipment_id) REFERENCES shipments(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_history_shipment ON shipment_history(shipment_id);

    CREATE TABLE IF NOT EXISTS geocode_cache (
      query TEXT PRIMARY KEY,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Migración única para actualizar os usuarios co antigo laranxa por defecto ao púrpura Obsidian (#8b6cef)
  const migratedObsidian = db.prepare("SELECT value FROM settings WHERE key='migrated_default_accent_obsidian'").get();
  if (!migratedObsidian) {
    db.prepare("UPDATE users SET accent_color='#8b6cef', accent_color_rgb='139, 108, 239' WHERE accent_color IS NULL OR lower(accent_color) = '#f05a28'").run();
    db.prepare("INSERT INTO settings(key, value) VALUES('migrated_default_accent_obsidian', '1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
  }
}


function ensureAddressBookSchema() {
  // Migra/crea a táboa da libreta sen borrar nada existente
  db.exec(`
    CREATE TABLE IF NOT EXISTS address_book (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      empresa TEXT NOT NULL,
      direccion TEXT NOT NULL,
      telefono TEXT,
      destinatario_habitual TEXT,
      mobil TEXT,
      notas TEXT,
      delegado TEXT,
      poboacion TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_address_empresa ON address_book(empresa);
  `);
  ensureColumn("address_book", "delegado", "delegado TEXT");
  ensureColumn("address_book", "poboacion", "poboacion TEXT");
  db.exec(`
    UPDATE address_book
       SET delegado=destinatario_habitual
     WHERE (delegado IS NULL OR trim(delegado)='')
       AND destinatario_habitual IS NOT NULL AND trim(destinatario_habitual)<>'';
  `);
}



ensureSchema();
try { ensureAddressBookSchema(); } catch (e) { console.error('[addrbook] schema error', e); }

app.use(express.json({ limit: "2mb" }));

// Logs básicos a stdout (install.sh redirixe a logs/app.log)
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on("finish", () => {
    const ms = Date.now() - t0;
    console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`);
  });
  next();
});

// Servir frontend
app.use(express.static(path.resolve("public")));

// Servir cartafol imaxes para acceder a img/ADR_UN3481.png e similares
app.use("/img", express.static(path.resolve("img")));

// Servir arquivos de branding (logo e favicon) con cabeceira segura
app.use("/branding", (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  next();
}, express.static(BRANDING_DIR));

// Previr cache nos requests da API (resolve o problema da configuración que non refresca en tempo real nos navegadores)
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
});

function nowISO() {
  return new Date().toISOString();
}

// --- SSE (Server Sent Events) ---
const clients = new Map(); // clientId -> res

app.get("/api/events", (req, res) => {
  const clientId = req.query.clientId;
  if (!clientId) return res.status(400).json({ error: "Missing clientId" });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  res.write(": connected\n\n");

  clients.set(clientId, res);

  req.on("close", () => {
    clients.delete(clientId);
  });
});

function broadcast(event, data, excludeClientId = null) {
  const payload = `data: ${JSON.stringify({ type: event, ...data })}\n\n`;
  for (const [id, client] of clients) {
    if (id !== excludeClientId) {
      client.write(payload);
    }
  }
}

// Heartbeat to keep connections alive
setInterval(() => {
  broadcast("ping", {}, null);
}, 30000);


/* =========================
   Auth (SQLite sessions)
   - No external deps
   ========================= */

const SESSION_COOKIE = "ht_session";
const SESSION_TTL_DAYS = 30;

function parseCookies(header = "") {
  const out = {};
  header.split(";").forEach(part => {
    const [k, ...v] = part.trim().split("=");
    if (!k) return;
    out[k] = decodeURIComponent(v.join("=") || "");
  });
  return out;
}

function scryptHash(password, saltB64 = null) {
  const salt = saltB64 ? Buffer.from(saltB64, "base64") : crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

function scryptVerify(password, stored) {
  try {
    const [alg, saltB64, keyB64] = String(stored).split("$");
    if (alg !== "scrypt") return false;
    const test = scryptHash(password, saltB64).split("$")[2];
    return crypto.timingSafeEqual(Buffer.from(test, "base64"), Buffer.from(keyB64, "base64"));
  } catch {
    return false;
  }
}

function dbGetUserByUsername(username) {
  return db.prepare("SELECT id, username, full_name, password_hash, role, disabled, created_at, theme, accent_color, accent_color_rgb FROM users WHERE username = ?").get(username);
}

function dbCountUsers() {
  return db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
}

function dbCreateUser({ username, full_name, password, role = "user" }) {
  const created_at = nowISO();
  const password_hash = scryptHash(password);
  const info = db.prepare("INSERT INTO users (username, full_name, password_hash, role, disabled, created_at) VALUES (?, ?, ?, ?, 0, ?)").run(
    username, full_name || null, password_hash, role, created_at
  );
  return info.lastInsertRowid;
}

function dbCreateSession(user_id) {
  const token = crypto.randomBytes(32).toString("hex");
  const created_at = nowISO();
  const expires_at = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    token, user_id, created_at, expires_at
  );
  return { token, expires_at };
}

function dbDeleteSession(token) {
  if (!token) return;
  db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

function getAuthUser(req) {
  const cookies = parseCookies(req.headers.cookie || "");
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const row = db.prepare(`
    SELECT s.token, s.expires_at, u.id AS user_id, u.username, u.full_name, u.role, u.disabled, u.theme, u.accent_color, u.accent_color_rgb
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);

  if (!row) return null;
  if (row.disabled) {
    dbDeleteSession(token);
    return null;
  }
  const expired = Date.parse(row.expires_at) <= Date.now();
  if (expired) {
    dbDeleteSession(token);
    return null;
  }
  return {
    token,
    id: row.user_id,
    username: row.username,
    full_name: row.full_name,
    role: row.role,
    expires_at: row.expires_at,
    theme: row.theme,
    accent_color: row.accent_color,
    accent_color_rgb: row.accent_color_rgb
  };
}

function requireAuth(req, res, next) {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "unauthorized" });
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "unauthorized" });
  if (req.user.role !== "admin") return res.status(403).json({ error: "Non tes permisos para realizar esta acción." });
  next();
}


function displayTipo(tipo) {
  const t = String(tipo || "");
  const low = t.toLowerCase();
  // Só cambiamos a etiqueta visible, mantendo valores e BD intactos
  if (low.includes("envio") && (low.includes("recollida") || low.includes("retorno") || low.includes("volta"))) {
    return "Envio con Retorno";
  }
  return t;
}

function toCSV(rows) {
  // rows: array of objects with same keys
  if (!rows || rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const lines = [];
  lines.push(headers.map(esc).join(","));
  for (const r of rows) {
    lines.push(headers.map(h => esc(r[h])).join(","));
  }
  return lines.join("\n");
}

function parseCSV(text) {
  const out = [];
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };
  const parseLine = (line) => {
    const res = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else {
          cur += ch;
        }
      } else {
        if (ch === '"') { inQ = true; }
        else if (ch === ',') { res.push(cur); cur = ""; }
        else { cur += ch; }
      }
    }
    res.push(cur);
    return res;
  };
  const headers = parseLine(lines[0]).map(h => h.trim());
  for (let i = 1; i < lines.length; i++) {
    const cols = parseLine(lines[i]);
    // pad
    while (cols.length < headers.length) cols.push("");
    const obj = {};
    headers.forEach((h, idx) => obj[h] = (cols[idx] ?? "").trim());
    out.push(obj);
  }
  return { headers, rows: out };
}

function normKey(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function dmyToISO(s) {
  const v = String(s || "").trim();
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return v || null;
  const dd = String(m[1]).padStart(2, "0");
  const mm = String(m[2]).padStart(2, "0");
  let yy = m[3];
  if (yy.length === 2) yy = "20" + yy;
  return `${yy}-${mm}-${dd}`;
}
// Data entrega por defecto: L-X -> día seguinte; Ven/Sáb/Dom -> seguinte Luns
function defaultEntregaISO(base = new Date()) {
  const d = new Date(base);
  d.setHours(12, 0, 0, 0);
  const dow = d.getDay();
  let addDays = 1;
  if (dow === 5) addDays = 3;
  else if (dow === 6) addDays = 2;
  else if (dow === 0) addDays = 1;
  d.setDate(d.getDate() + addDays);
  return d.toISOString().slice(0, 10);
}

function getArchiveStates() {
  const row = db.prepare("SELECT value FROM settings WHERE key='archive_states'").get();
  try {
    return row ? JSON.parse(row.value) : ["Entregado"];
  } catch {
    return ["Entregado"];
  }
}

function maybeArchiveOnStatus(estado) {
  const states = getArchiveStates();
  return states.includes(estado);
}

// ---------- OPTIONS ----------
/* =========================
   Auth API
   ========================= */

app.get("/api/auth/needs-setup", (req, res) => {
  const needsSetup = dbCountUsers() === 0;
  res.json({ needsSetup });
});

app.post("/api/auth/setup", (req, res) => {
  if (dbCountUsers() > 0) return res.status(409).json({ error: "already_initialized" });

  const username = "admin";
  const password = "admin";
  const id = dbCreateUser({ username, password, role: "admin" });
  const sess = dbCreateSession(id);

  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${encodeURIComponent(sess.token)}; Path=/; HttpOnly; SameSite=Lax`);
  res.json({ ok: true, user: { id, username, role: "admin" } });
});

app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: "missing_fields" });

  const u = dbGetUserByUsername(String(username).trim());
  if (!u || u.disabled) return res.status(401).json({ error: "invalid_credentials" });
  if (!scryptVerify(String(password), u.password_hash)) return res.status(401).json({ error: "invalid_credentials" });

  const sess = dbCreateSession(u.id);
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${encodeURIComponent(sess.token)}; Path=/; HttpOnly; SameSite=Lax`);
  res.json({
    ok: true, user: {
      id: u.id,
      username: u.username,
      full_name: u.full_name,
      role: u.role,
      theme: u.theme || 'auto',
      accent_color: u.accent_color || '#8b6cef',
      accent_color_rgb: u.accent_color_rgb || '139, 108, 239'
    }
  });
});

app.post("/api/auth/logout", (req, res) => {
  const cookies = parseCookies(req.headers.cookie || "");
  const token = cookies[SESSION_COOKIE];
  if (token) dbDeleteSession(token);
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  res.json({ ok: true });
});

app.get("/api/auth/me", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "unauthorized" });

  res.json({
    ok: true, user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      theme: user.theme || 'auto',
      accent_color: user.accent_color || '#8b6cef',
      accent_color_rgb: user.accent_color_rgb || '139, 108, 239'
    }
  });
});

app.post("/api/auth/change-password", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "unauthorized" });

  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) return res.status(400).json({ error: "missing_fields" });

  const row = db.prepare("SELECT id, password_hash, disabled FROM users WHERE id = ?").get(user.id);
  if (!row || row.disabled) return res.status(401).json({ error: "unauthorized" });

  if (!scryptVerify(String(currentPassword), row.password_hash)) {
    return res.status(401).json({ error: "invalid_credentials" });
  }

  if (String(newPassword).length < 6) return res.status(400).json({ error: "weak_password" });

  const ph = scryptHash(String(newPassword));
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(ph, user.id);

  // Drop all sessions and create a fresh one (safer)
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
  const sess = dbCreateSession(user.id);

  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=${encodeURIComponent(sess.token)}; Path=/; HttpOnly; SameSite=Lax`);
  res.json({ ok: true });
});

app.patch("/api/users/me/preferences", handleUserPreferences);
app.post("/api/users/me/preferences", handleUserPreferences); // Support POST for sendBeacon/keepalive

function handleUserPreferences(req, res) {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "unauthorized" });

  const { theme, accent_color, accent_color_rgb } = req.body || {};

  const stmt = db.prepare(`
    UPDATE users 
    SET theme = COALESCE(?, theme), 
        accent_color = COALESCE(?, accent_color),
        accent_color_rgb = COALESCE(?, accent_color_rgb)
    WHERE id = ?
  `);
  stmt.run(theme || null, accent_color || null, accent_color_rgb || null, user.id);

  res.json({ ok: true });
}

app.patch("/api/users/me/profile", (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: "unauthorized" });
  const fullName = String(req.body?.full_name ?? "").trim();
  if (fullName.length > 100) return res.status(400).json({ error: "Nome demasiado longo" });
  db.prepare("UPDATE users SET full_name = ? WHERE id = ?").run(fullName || null, user.id);
  res.json({ ok: true, full_name: fullName || null });
});

/* Protect all other /api routes */
app.get("/api/branding", (req, res) => {
  res.json(getBranding());
});

app.use("/api", (req, res, next) => {
  const open = [
    "/auth/login",
    "/auth/logout",
    "/auth/me",
    "/auth/setup",
    "/auth/needs-setup"
  ];
  if (open.includes(req.path)) return next();
  return requireAuth(req, res, next);
});

// --- TRACKING ENDPOINT ---
import { parse } from 'node-html-parser';

// Maps our internal `estado` strings to a 4-step numerical state (-1 to 3)
function mapEstadoToStep(estado) {
  const e = String(estado).trim().toLowerCase();
  if (e === "entregado") return { step: 3, statusText: "Entregado" };
  if (e === "en reparto" || e === "solucion de entrega concertada" || e === "solución de entrega concertada" || e === "disponible en punto nacex") return { step: 2, statusText: "En reparto" };
  if (e.includes("tránsito") || e.includes("transito") || e.includes("trnsito") || /tr.*nsito/i.test(e) || e === "enviado") return { step: 1, statusText: "Enviado" };
  if (e === "incidencia") return { step: 1, statusText: "Incidencia", error: true };
  if (e === "tramitado" || e === "aceptado") return { step: 0, statusText: "Aceptado" };
  if (e === "pendiente" || e === "pendente") return { step: -1, statusText: "Pendente" };
  // Fallback map defaults to -1 (grey) if unknown, but preserves the original text
  return { step: -1, statusText: estado || "Descoñecido" };
}

async function getShipmentTracking(sh) {
  const trackId = String(sh.id_envio || "").trim();
  if (!trackId || trackId.toLowerCase().includes("pdt")) return mapEstadoToStep(sh.estado);

  if (String(sh.curier).trim().toUpperCase() === "NACEX") {
    let url;
    if (trackId.includes("/")) {
      const [agency, label] = trackId.split("/");
      url = `https://www.nacex.es/seguimientoDetalle.do?agencia_origen=${encodeURIComponent(agency)}&numero_albaran=${encodeURIComponent(label)}`;
    } else {
      url = `https://www.nacex.es/seguimientoDetalle.do?agencia_origen=&numero_albaran=${encodeURIComponent(trackId)}`;
    }
    try {
      const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36" } });
      if (response.ok) {
        const root = parse(await response.text());
        const stateEl = root.querySelector('#tabla_estado td font');
        if (stateEl?.text.trim()) {
          const raw = stateEl.text.trim();
          const normalized = raw.toLowerCase();
          if (normalized.includes("entregado")) return { step: 3, statusText: "Entregado" };
          if (["en reparto", "solucion de entrega concertada", "solución de entrega concertada", "disponible en punto nacex"].some(value => normalized.includes(value))) return { step: 2, statusText: "En reparto" };
          if (["transito", "tránsito", "trnsito"].some(value => normalized.includes(value)) || /tr.*nsito/i.test(normalized)) return { step: 1, statusText: "Enviado" };
          if (normalized.includes("incidencia")) return { step: 1, statusText: "Incidencia", error: true };
          return { step: 0, statusText: raw };
        }
      }
    } catch (error) {
      console.error("Nacex tracking error:", error);
    }
  }

  const fallback = mapEstadoToStep(sh.estado);
  return trackId && fallback.step < 1 ? { step: 1, statusText: "En tránsito" } : fallback;
}

function saveTrackingStatus(sh, tracking) {
  if (!tracking?.statusText || sh.is_archived) return;
  const prev = String(sh.estado || "").trim();
  const next = String(tracking.statusText).trim();
  if (prev === next) return;

  db.prepare("UPDATE shipments SET estado = ?, updated_at = ? WHERE id = ? AND is_archived = 0")
    .run(next, nowISO(), sh.id);

  addShipmentHistory(sh.id, `Seguimento automático (${sh.curier}): ${next}`, sh.curier || "Sistema");

  broadcast("shipments_changed", { id: sh.id, action: "tracking_updated", estado: next }, null);

  if (next.toLowerCase() === "entregado" && prev.toLowerCase() !== "entregado") {
    broadcast("shipment_delivered", {
      id: sh.id,
      id_envio: sh.id_envio || `#${sh.id}`,
      empresa: sh.empresa || "",
      user_destino: sh.user_destino || "",
      curier: sh.curier || ""
    }, null);
  }
}

app.get("/api/shipments/:id/tracking", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const sh = db.prepare("SELECT id, id_envio, curier, estado, is_archived, empresa, user_destino FROM shipments WHERE id = ?").get(id);
    if (!sh) return res.status(404).json({ error: "not_found" });
    const tracking = sh.is_archived ? mapEstadoToStep(sh.estado) : await getShipmentTracking(sh);
    saveTrackingStatus(sh, tracking);
    res.json(tracking);
  } catch (err) {
    console.error("Tracking error: ", err);
    res.status(500).json({ error: "Internal Error" });
  }
});

// Refresh active shipment statuses once per Spanish calendar day at 09:30.
let dailyTrackingRefreshDay = db.prepare("SELECT value FROM settings WHERE key = 'tracking_refresh_day'").get()?.value || "";
let dailyTrackingRefreshRunning = false;
setInterval(async () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date()).reduce((out, part) => (out[part.type] = part.value, out), {});
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (parts.hour < "09" || (parts.hour === "09" && parts.minute < "30") || dailyTrackingRefreshDay === today || dailyTrackingRefreshRunning) return;
  dailyTrackingRefreshRunning = true;
  try {
    const active = db.prepare("SELECT id, id_envio, curier, estado, is_archived, empresa, user_destino FROM shipments WHERE is_archived = 0 AND estado != 'Entregado'").all();
    for (const shipment of active) {
      try {
        const tracking = await getShipmentTracking(shipment);
        saveTrackingStatus(shipment, tracking);
      } catch (error) {
        console.error(`Daily tracking refresh failed for shipment ${shipment.id}:`, error);
      }
    }
    dailyTrackingRefreshDay = today;
    db.prepare("INSERT INTO settings (key, value) VALUES ('tracking_refresh_day', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(today);
  } finally {
    dailyTrackingRefreshRunning = false;
  }
}, 60_000);

// Periodic automatic NACEX status check every 15 minutes
let periodicNacexRunning = false;
setInterval(async () => {
  if (periodicNacexRunning || dailyTrackingRefreshRunning) return;
  periodicNacexRunning = true;
  try {
    const activeNacex = db.prepare("SELECT id, id_envio, curier, estado, is_archived, empresa, user_destino FROM shipments WHERE is_archived = 0 AND upper(curier) = 'NACEX' AND lower(estado) != 'entregado'").all();
    for (const shipment of activeNacex) {
      const tid = String(shipment.id_envio || "").trim();
      if (!tid || tid.toLowerCase().includes("pdt")) continue;
      try {
        const tracking = await getShipmentTracking(shipment);
        saveTrackingStatus(shipment, tracking);
      } catch {}
      await new Promise((r) => setTimeout(r, 600));
    }
  } finally {
    periodicNacexRunning = false;
  }
}, 15 * 60_000);

/* =========================
   STATIC ROUTES / FALLBACK
   ========================= */

/* =========================
   Admin Users API
   ========================= */

app.get("/api/users", requireAdmin, (req, res) => {
  const rows = db.prepare("SELECT id, username, full_name, role, disabled, created_at FROM users ORDER BY username COLLATE NOCASE").all();
  res.json({ ok: true, users: rows });
});

app.post("/api/users", requireAdmin, (req, res) => {
  const { username, full_name, password, role } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: "missing_fields" });
  const uname = String(username).trim();
  const fname = full_name ? String(full_name).trim() : null;
  if (uname.length < 2) return res.status(400).json({ error: "invalid_username" });
  if (String(password).length < 6) return res.status(400).json({ error: "weak_password" });
  const r = (role === "admin") ? "admin" : "user";

  try {
    const id = dbCreateUser({ username: uname, full_name: fname, password: String(password), role: r });
    res.json({ ok: true, user: { id, username: uname, full_name: fname, role: r } });
  } catch (e) {
    return res.status(409).json({ error: "username_exists" });
  }
});

app.patch("/api/users/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: "invalid_id" });

  const { full_name, password, role, disabled } = req.body || {};
  const u = db.prepare("SELECT id, username, role, disabled FROM users WHERE id = ?").get(id);
  if (!u) return res.status(404).json({ error: "not_found" });

  if (typeof role !== "undefined") {
    const r = (role === "admin") ? "admin" : "user";
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(r, id);
  }
  if (typeof disabled !== "undefined") {
    const d = disabled ? 1 : 0;
    db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(d, id);
    if (d) {
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
    }
  }
  if (typeof full_name !== "undefined") {
    db.prepare("UPDATE users SET full_name = ? WHERE id = ?").run(full_name ? String(full_name).trim() : null, id);
  }
  if (password) {
    if (String(password).length < 6) return res.status(400).json({ error: "weak_password" });
    const ph = scryptHash(String(password));
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(ph, id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  }

  const out = db.prepare("SELECT id, username, full_name, role, disabled, created_at FROM users WHERE id = ?").get(id);
  res.json({ ok: true, user: out });
});


app.delete("/api/users/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: "invalid_id" });

  const u = db.prepare("SELECT id, username, role, disabled FROM users WHERE id = ?").get(id);
  if (!u) return res.status(404).json({ error: "not_found" });

  // Non permitir borrar o propio usuario logueado
  if (req.user && Number(req.user.id) === id) {
    return res.status(400).json({ error: "cannot_delete_self" });
  }

  // Impedir borrar o último admin (activo)
  if (u.role === "admin" && !u.disabled) {
    const others = db.prepare("SELECT COUNT(1) AS c FROM users WHERE role = 'admin' AND disabled = 0 AND id <> ?").get(id);
    if (!others || Number(others.c) <= 0) {
      return res.status(400).json({ error: "last_admin" });
    }
  }

  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  db.prepare("DELETE FROM users WHERE id = ?").run(id);
  res.json({ ok: true });
});


app.post("/api/users/:id/reset-password", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: "invalid_id" });

  const u = db.prepare("SELECT id, username, role, disabled FROM users WHERE id = ?").get(id);
  if (!u) return res.status(404).json({ error: "not_found" });

  // Impedir resetear o último admin activo se ese reset implica "bloqueo" por perda de acceso.
  // Aquí permitímolo, pero mantemos a mesma salvagarda que co borrado por consistencia.
  if (u.role === "admin" && !u.disabled) {
    const others = db.prepare("SELECT COUNT(1) AS c FROM users WHERE role = 'admin' AND disabled = 0 AND id <> ?").get(id);
    if (!others || Number(others.c) <= 0) {
      return res.status(400).json({ error: "last_admin" });
    }
  }

  const tempPassword = crypto.randomBytes(9).toString("base64url"); // ~12 chars
  const hash = scryptHash(tempPassword);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, id);
  // Invalidar sesións existentes dese usuario para forzar re-login
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);

  res.json({ ok: true, tempPassword });
});


app.post("/api/geocode/batch", async (req, res) => {
  const rawQueries = Array.isArray(req.body?.queries) ? req.body.queries : [];
  const queries = [...new Set(rawQueries.map((q) => String(q || "").trim()).filter((q) => q.length >= 3))].slice(0, 40);
  const results = {};
  const selectStmt = db.prepare("SELECT lat, lng FROM geocode_cache WHERE query = ?");
  const insertStmt = db.prepare("INSERT INTO geocode_cache (query, lat, lng, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(query) DO UPDATE SET lat=excluded.lat, lng=excluded.lng, updated_at=excluded.updated_at");

  let remoteLookups = 0;
  for (const q of queries) {
    const norm = q.toLowerCase();
    const cached = selectStmt.get(norm);
    if (cached) {
      results[q] = { lat: cached.lat, lng: cached.lng };
      continue;
    }
    if (remoteLookups >= 8) continue;
    remoteLookups++;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
      const r = await fetch(url, {
        headers: { "User-Agent": "NexoEnvios/1.0" },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (r.ok) {
        const arr = await r.json();
        if (Array.isArray(arr) && arr.length > 0) {
          const lat = Number(arr[0].lat);
          const lng = Number(arr[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            insertStmt.run(norm, lat, lng, nowISO());
            results[q] = { lat, lng };
          }
        }
      }
    } catch {}
  }
  res.json({ ok: true, results });
});

app.get("/api/options/:type", (req, res) => {
  const { type } = req.params;
  const rows = db.prepare("SELECT id, value FROM options WHERE type=? ORDER BY sort_order ASC, value COLLATE NOCASE").all(type);
  res.json(rows);
});

app.post("/api/options/:type", requireAdmin, (req, res) => {
  const { type } = req.params;
  const { value } = req.body || {};
  if (!value || !String(value).trim()) return res.status(400).json({ error: "value obrigatorio" });
  try {
    const info = db.prepare("INSERT INTO options(type, value, sort_order) VALUES(?, ?, (SELECT IFNULL(MAX(sort_order), 0) + 1 FROM options WHERE type=?))").run(type, String(value).trim(), type);
    res.json({ id: info.lastInsertRowid, value: String(value).trim() });
  } catch (e) {
    return res.status(400).json({ error: "Non se puido crear (pode estar duplicado)" });
  }
});

app.put("/api/options/:type/:id", requireAdmin, (req, res) => {
  const { type, id } = req.params;
  const { value } = req.body || {};
  if (!value || !String(value).trim()) return res.status(400).json({ error: "value obrigatorio" });
  const info = db.prepare("UPDATE options SET value=? WHERE id=? AND type=?").run(String(value).trim(), id, type);
  if (info.changes === 0) return res.status(404).json({ error: "Non atopado" });
  res.json({ ok: true });
});

app.post("/api/options/:type/reorder", requireAdmin, (req, res) => {
  const { type } = req.params;
  const { order } = req.body || {};
  if (!Array.isArray(order)) return res.status(400).json({ error: "order array required" });

  const updateStmt = db.prepare("UPDATE options SET sort_order=? WHERE id=? AND type=?");
  const tx = db.transaction((ids) => {
    ids.forEach((id, index) => {
      updateStmt.run(index, id, type);
    });
  });

  try {
    tx(order);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erro actualizando a orde" });
  }
});

app.delete("/api/options/:type/:id", requireAdmin, (req, res) => {
  const { type, id } = req.params;
  const info = db.prepare("DELETE FROM options WHERE id=? AND type=?").run(id, type);
  if (info.changes === 0) return res.status(404).json({ error: "Non atopado" });
  res.json({ ok: true });
});

function getSetting(key, fallback = "") {
  const row = db.prepare("SELECT value FROM settings WHERE key=?").get(key);
  return row ? String(row.value || "") : fallback;
}

function setSetting(key, value) {
  db.prepare("INSERT INTO settings(key,value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, String(value ?? ""));
}

function getBranding() {
  const siteName = getSetting("site_name", "").trim() || "Nexo";
  const logoUrl = getSetting("site_logo", "").trim() || null;
  const darkLogoUrl = getSetting("site_logo_dark", "").trim() || null;
  const faviconUrl = getSetting("site_favicon", "").trim() || null;
  const hideSiteName = getSetting("hide_site_name", "0") === "1";
  return { siteName, logoUrl, darkLogoUrl, faviconUrl, hideSiteName };
}

function getCompanySettings() {
  const fallback = {
    name: "Nexo Loxística S.L.",
    address: "Polígono Industrial do Tambre, Vía Pasteur 18",
    city: "15890 Santiago de Compostela",
    phone: "+34 981 000 111",
    email: ""
  };
  let company = fallback;
  try {
    const raw = getSetting("company_info", "");
    if (raw) company = { ...fallback, ...JSON.parse(raw) };
  } catch {}
  const defaultCarrier = getSetting("default_carrier", "NACEX") || "NACEX";
  return { company, defaultCarrier };
}

function addShipmentHistory(shipmentId, action, user) {
  if (!shipmentId || !action) return;
  try {
    db.prepare("INSERT INTO shipment_history (shipment_id, action, user, created_at) VALUES (?, ?, ?, ?)")
      .run(Number(shipmentId), String(action), String(user || "Sistema"), nowISO());
  } catch (e) {
    console.error("[history] insert error", e);
  }
}

function cleanBrandingFiles(prefix) {
  try {
    for (const file of fs.readdirSync(BRANDING_DIR)) {
      if (file.startsWith(prefix)) {
        fs.rmSync(path.join(BRANDING_DIR, file), { force: true });
      }
    }
  } catch {}
}

const uploadDir = path.resolve("uploads");
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir, limits: { fileSize: 1024 * 1024 * 1024 } });
const brandingUpload = multer({ dest: uploadDir, limits: { fileSize: 5 * 1024 * 1024 } });

// ---------- SETTINGS ----------
app.put("/api/branding", requireAdmin, (req, res) => {
  const rawName = String(req.body?.siteName ?? "").trim();
  if (!rawName) return res.status(400).json({ error: "O nome da web é obrigatorio." });
  if (rawName.length > 80) return res.status(400).json({ error: "O nome da web non pode superar os 80 caracteres." });
  setSetting("site_name", rawName);
  if (req.body?.hideSiteName !== undefined) {
    setSetting("hide_site_name", req.body.hideSiteName ? "1" : "0");
  }
  const branding = getBranding();
  broadcast("branding_updated", { branding }, req.headers["x-client-id"]);
  res.json({ ok: true, branding });
});

app.post("/api/branding/logo", requireAdmin, brandingUpload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Non se recibiu ningún arquivo." });
  try {
    const ext = path.extname(req.file.originalname || "").toLowerCase();
    const allowed = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);
    if (!allowed.has(ext)) {
      return res.status(400).json({ error: "Formato non soportado. Usa PNG, JPG, WEBP, GIF ou SVG." });
    }
    cleanBrandingFiles("logo-");
    const filename = `logo-${Date.now()}${ext}`;
    fs.copyFileSync(req.file.path, path.join(BRANDING_DIR, filename));
    setSetting("site_logo", `/branding/${filename}`);
    const branding = getBranding();
    broadcast("branding_updated", { branding }, req.headers["x-client-id"]);
    res.json({ ok: true, branding });
  } catch (e) {
    console.error("[branding] logo upload error", e);
    res.status(500).json({ error: "Erro ao gardar o logo." });
  } finally {
    fs.rm(req.file.path, { force: true }, () => {});
  }
});

app.delete("/api/branding/logo", requireAdmin, (req, res) => {
  cleanBrandingFiles("logo-");
  setSetting("site_logo", "");
  const branding = getBranding();
  broadcast("branding_updated", { branding }, req.headers["x-client-id"]);
  res.json({ ok: true, branding });
});

app.post("/api/branding/logo-dark", requireAdmin, brandingUpload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Non se recibiu ningún arquivo." });
  try {
    const ext = path.extname(req.file.originalname || "").toLowerCase();
    const allowed = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);
    if (!allowed.has(ext)) {
      return res.status(400).json({ error: "Formato non soportado. Usa PNG, JPG, WEBP, GIF ou SVG." });
    }
    cleanBrandingFiles("darklogo-");
    const filename = `darklogo-${Date.now()}${ext}`;
    fs.copyFileSync(req.file.path, path.join(BRANDING_DIR, filename));
    setSetting("site_logo_dark", `/branding/${filename}`);
    const branding = getBranding();
    broadcast("branding_updated", { branding }, req.headers["x-client-id"]);
    res.json({ ok: true, branding });
  } catch (e) {
    console.error("[branding] dark logo upload error", e);
    res.status(500).json({ error: "Erro ao gardar o logo escuro." });
  } finally {
    fs.rm(req.file.path, { force: true }, () => {});
  }
});

app.delete("/api/branding/logo-dark", requireAdmin, (req, res) => {
  cleanBrandingFiles("darklogo-");
  setSetting("site_logo_dark", "");
  const branding = getBranding();
  broadcast("branding_updated", { branding }, req.headers["x-client-id"]);
  res.json({ ok: true, branding });
});

app.post("/api/branding/favicon", requireAdmin, brandingUpload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Non se recibiu ningún arquivo." });
  try {
    const ext = path.extname(req.file.originalname || "").toLowerCase();
    const allowed = new Set([".ico", ".png", ".svg", ".jpg", ".jpeg", ".webp"]);
    if (!allowed.has(ext)) {
      return res.status(400).json({ error: "Formato non soportado. Usa ICO, PNG, SVG, JPG ou WEBP." });
    }
    cleanBrandingFiles("favicon-");
    const filename = `favicon-${Date.now()}${ext}`;
    fs.copyFileSync(req.file.path, path.join(BRANDING_DIR, filename));
    setSetting("site_favicon", `/branding/${filename}`);
    const branding = getBranding();
    broadcast("branding_updated", { branding }, req.headers["x-client-id"]);
    res.json({ ok: true, branding });
  } catch (e) {
    console.error("[branding] favicon upload error", e);
    res.status(500).json({ error: "Erro ao gardar o favicon." });
  } finally {
    fs.rm(req.file.path, { force: true }, () => {});
  }
});

app.delete("/api/branding/favicon", requireAdmin, (req, res) => {
  cleanBrandingFiles("favicon-");
  setSetting("site_favicon", "");
  const branding = getBranding();
  broadcast("branding_updated", { branding }, req.headers["x-client-id"]);
  res.json({ ok: true, branding });
});

app.get("/api/settings/maps", (req, res) => {
  res.json({ googleMapsApiKey: getSetting("google_maps_api_key", "").trim() });
});

app.put("/api/settings/maps", requireAdmin, (req, res) => {
  const key = String(req.body?.googleMapsApiKey ?? "").trim();
  setSetting("google_maps_api_key", key);
  res.json({ ok: true, googleMapsApiKey: key });
});

app.get("/api/settings/company", (req, res) => {
  res.json(getCompanySettings());
});

app.put("/api/settings/company", requireAdmin, (req, res) => {
  const { company, defaultCarrier } = req.body || {};
  if (company && typeof company === "object") {
    const clean = {
      name: String(company.name || "").trim(),
      address: String(company.address || "").trim(),
      city: String(company.city || "").trim(),
      phone: String(company.phone || "").trim(),
      email: String(company.email || "").trim()
    };
    setSetting("company_info", JSON.stringify(clean));
  }
  if (defaultCarrier !== undefined) {
    setSetting("default_carrier", String(defaultCarrier || "NACEX").trim());
  }
  res.json({ ok: true, ...getCompanySettings() });
});

function getLoginAnnouncement() {
  try {
    const raw = getSetting("login_announcement", "");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.id || (!parsed.title && !parsed.body)) return null;
    return parsed;
  } catch {
    return null;
  }
}

app.get("/api/announcements/pending", (req, res) => {
  const ann = getLoginAnnouncement();
  if (!ann) return res.json({ ok: true, announcement: null });
  const uRow = db.prepare("SELECT COALESCE(last_seen_announcement_id, 0) AS seen FROM users WHERE id = ?").get(req.user.id);
  const seen = Number(uRow?.seen || 0);
  if (Number(ann.id) > seen) {
    return res.json({ ok: true, announcement: ann });
  }
  res.json({ ok: true, announcement: null });
});

app.get("/api/announcements/latest", (req, res) => {
  res.json({ ok: true, announcement: getLoginAnnouncement() });
});

app.post("/api/announcements/ack", (req, res) => {
  const id = Number(req.body?.id || 0);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "id inválido" });
  db.prepare("UPDATE users SET last_seen_announcement_id = MAX(COALESCE(last_seen_announcement_id, 0), ?) WHERE id = ?")
    .run(id, req.user.id);
  res.json({ ok: true });
});

app.get("/api/admin/announcement", requireAdmin, (req, res) => {
  res.json({ ok: true, announcement: getLoginAnnouncement() });
});

app.post("/api/admin/announcement", requireAdmin, (req, res) => {
  const title = String(req.body?.title || "").trim();
  const body = String(req.body?.body || "").trim();
  if (!title || !body) {
    return res.status(400).json({ error: "Título e corpo en Markdown son obrigatorios." });
  }
  if (title.length > 200) {
    return res.status(400).json({ error: "O título é demasiado longo (máx. 200 caracteres)." });
  }
  const ann = {
    id: Date.now(),
    title,
    body,
    publishedAt: nowISO(),
    publishedBy: req.user?.full_name || req.user?.username || "Admin"
  };
  setSetting("login_announcement", JSON.stringify(ann));
  broadcast("new_announcement", { announcement: ann }, req.headers["x-client-id"] || null);
  res.json({ ok: true, announcement: ann });
});

app.delete("/api/admin/announcement", requireAdmin, (req, res) => {
  db.prepare("DELETE FROM settings WHERE key = 'login_announcement'").run();
  res.json({ ok: true });
});

app.get("/api/settings/archive_states", (req, res) => {
  res.json({ archive_states: getArchiveStates() });
});

app.put("/api/settings/archive_states", requireAdmin, (req, res) => {
  const { archive_states } = req.body || {};
  if (!Array.isArray(archive_states)) return res.status(400).json({ error: "archive_states debe ser unha lista" });
  const cleaned = archive_states.map(s => String(s)).filter(Boolean);
  db.prepare("INSERT INTO settings(key,value) VALUES('archive_states', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(cleaned));
  res.json({ ok: true, archive_states: cleaned });
});

app.get('/api/settings/email_template', (req, res) => {
  const row = db.prepare("SELECT value FROM settings WHERE key='email_template'").get();
  res.json({ template: row ? String(row.value || '') : '' });
});

app.put('/api/settings/email_template', requireAdmin, (req, res) => {
  const { template } = req.body || {};
  const val = (template === undefined || template === null) ? '' : String(template);
  db.prepare("INSERT INTO settings(key,value) VALUES('email_template', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(val);
  res.json({ ok: true });
});



// API unificada: unha única plantilla de correo (con compatibilidade cara atrás)
app.get('/api/settings/email_templates', (req, res) => {
  const getVal = (k) => {
    const r = db.prepare("SELECT value FROM settings WHERE key=?").get(k);
    return r ? String(r.value || '') : '';
  };
  const unified = getVal('email_template_default') || getVal('email_template') || '';
  res.json({
    template: unified,
    templates: {
      default: unified
    }
  });
});

app.put('/api/settings/email_templates', requireAdmin, (req, res) => {
  const { templates, template } = req.body || {};
  const t = (templates && typeof templates === 'object') ? templates : {};
  const norm = (v) => (v === undefined || v === null) ? '' : String(v);
  const up = db.prepare("INSERT INTO settings(key,value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");

  const def = norm(template !== undefined ? template : t.default);
  up.run('email_template_default', def);
  up.run('email_template', def);

  // Limpamos as antigas variantes por tipo para manter unha única plantilla
  up.run('email_template_envio', '');
  up.run('email_template_recollida', '');
  up.run('email_template_envio_con_recollida', '');

  res.json({ ok: true });
});

app.get('/api/settings/tracking', requireAdmin, (req, res) => {
  const row = db.prepare("SELECT value FROM settings WHERE key='17track_key'").get();
  res.json({ trackKey: row ? String(row.value || '') : '' });
});

app.put('/api/settings/tracking', requireAdmin, (req, res) => {
  const { trackKey } = req.body || {};
  const val = (trackKey === undefined || trackKey === null) ? '' : String(trackKey).trim();
  db.prepare("INSERT INTO settings(key,value) VALUES('17track_key', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(val);
  res.json({ ok: true });
});

// ---------- SHIPMENTS ----------
function buildFilters(q) {
  const where = [];
  const params = {};

  // IDs explícitos (para exportación/accións sobre selección)
  if (q.ids) {
    const ids = String(q.ids)
      .split(',')
      .map(s => Number(String(s).trim()))
      .filter(n => Number.isFinite(n) && n > 0);
    if (ids.length) {
      where.push(`id IN (${ids.map((_, i) => `@id_${i}`).join(',')})`);
      ids.forEach((n, i) => { params[`id_${i}`] = n; });
    }
  }

  if (q.archived !== undefined) {
    where.push("is_archived = @archived");
    params.archived = Number(q.archived) ? 1 : 0;
  }

  const search = (q.search || "").trim();
  if (search) {
    where.push(`(
      id_envio LIKE @s OR
      IFNULL(empresa,'') LIKE @s OR
      IFNULL(user_destino,'') LIKE @s OR
      IFNULL(destino,'') LIKE @s OR
      IFNULL(curier,'') LIKE @s OR
      IFNULL(tipo,'') LIKE @s OR
      IFNULL(direccion,'') LIKE @s OR
      IFNULL(telefono,'') LIKE @s OR
      IFNULL(id_retorno,'') LIKE @s OR
      IFNULL(cod_recollida,'') LIKE @s OR
      IFNULL(solicitante,'') LIKE @s OR
      IFNULL(descricion,'') LIKE @s
    )`);
    params.s = `%${search}%`;
  }

  const addEq = (key, col) => {
    const v = (q[key] || "").trim();
    if (v) {
      where.push(`${col} = @${key}`);
      params[key] = v;
    }
  };

  addEq("empresa", "empresa");
  addEq("user_destino", "user_destino");
  addEq("estado", "estado");
  addEq("curier", "curier");
  addEq("tipo", "tipo");

  // Rango de datas (YYYY-MM-DD) sobre data_solicitude
  const df = (q.date_from || "").toString().trim();
  const dt = (q.date_to || "").toString().trim();
  if (df) {
    where.push("date(data_solicitude) >= date(@date_from)");
    params.date_from = df;
  }
  if (dt) {
    where.push("date(data_solicitude) <= date(@date_to)");
    params.date_to = dt;
  }

  return { where: where.length ? "WHERE " + where.join(" AND ") : "", params };
}

app.get("/api/shipments", (req, res) => {
  const { where, params } = buildFilters(req.query);
  const rows = db.prepare(`
    SELECT id, user_destino, curier, id_envio, id_retorno, solicitante, tipo, estado,
           data_solicitude, data_estimada_entrega, orixe, destino, telefono, mail,
           direccion, empresa, unidades, descricion, is_archived, archived_at,
           created_at, updated_at, cod_recollida, has_batteries, battery_bultos,
           envio_completado, retorno_completado,
           orixe_empresa, orixe_contacto, orixe_destino, orixe_telefono, orixe_mail, orixe_direccion,
           dest_empresa, dest_contacto, dest_destino, dest_telefono, dest_mail, dest_direccion,
           (SELECT COUNT(*) FROM shipment_comments c WHERE c.shipment_id = shipments.id) AS comment_count
    FROM shipments
    ${where}
    ORDER BY datetime(updated_at) DESC, id DESC
  `).all(params);
  res.json(rows);
});

app.get("/api/shipments/:id", (req, res) => {
  const row = db.prepare("SELECT * FROM shipments WHERE id=?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Non atopado" });
  res.json(row);
});

function validateShipment(body, isUpdate = false) {
  const required = ["user_destino", "curier", "solicitante", "tipo", "estado", "empresa"];
  const missing = [];
  for (const k of required) {
    const v = body?.[k];
    if (!isUpdate && (v === undefined || v === null || String(v).trim() === "")) missing.push(k);
    if (isUpdate && v !== undefined && String(v).trim() === "") missing.push(k);
  }
  return missing;
}

app.post("/api/shipments", (req, res) => {
  const b = req.body || {};
  if (!b.solicitante || !String(b.solicitante).trim()) {
    b.solicitante = (req.user?.full_name && req.user.full_name.trim())
      ? req.user.full_name.trim()
      : (req.user?.username || "Sistema");
  }
  const missing = validateShipment(b, false);
  if (missing.length) return res.status(400).json({ error: "Faltan campos clave", missing });
  const dataSolic = new Date().toISOString().slice(0, 10);
  const entrega = (b.data_estimada_entrega ?? "").toString().trim();
  const entregaFinal = entrega ? entrega : defaultEntregaISO(new Date());
  const stmt = db.prepare(`
    INSERT INTO shipments (
      user_destino, curier, id_envio, id_retorno, solicitante, tipo, estado,
      data_solicitude, data_estimada_entrega, orixe, destino, telefono, mail,
      direccion, empresa, unidades, descricion, is_archived, archived_at, updated_at, cod_recollida, has_batteries, battery_bultos,
      orixe_empresa, orixe_contacto, orixe_destino, orixe_telefono, orixe_mail, orixe_direccion,
      dest_empresa, dest_contacto, dest_destino, dest_telefono, dest_mail, dest_direccion
    ) VALUES (
      @user_destino, @curier, @id_envio, @id_retorno, @solicitante, @tipo, @estado,
      @data_solicitude, @data_estimada_entrega, @orixe, @destino, @telefono, @mail,
      @direccion, @empresa, @unidades, @descricion, @is_archived, @archived_at, @updated_at, @cod_recollida, @has_batteries, @battery_bultos,
      @orixe_empresa, @orixe_contacto, @orixe_destino, @orixe_telefono, @orixe_mail, @orixe_direccion,
      @dest_empresa, @dest_contacto, @dest_destino, @dest_telefono, @dest_mail, @dest_direccion
    )
  `);

  const shouldArchive = maybeArchiveOnStatus(String(b.estado));
  const info = stmt.run({
    user_destino: String(b.user_destino).trim(),
    curier: String(b.curier).trim(),
    id_envio: (b.id_envio ?? "").toString().trim() || "Pdt. Expedición",
    id_retorno: (b.id_retorno ?? "").toString().trim() || null,
    solicitante: String(b.solicitante).trim(),
    tipo: String(b.tipo).trim(),
    estado: String(b.estado).trim(),
    data_solicitude: dataSolic,
    data_estimada_entrega: entregaFinal || null,
    orixe: (b.orixe ?? "").toString().trim() || null,
    destino: (b.destino ?? "").toString().trim() || null,
    telefono: (b.telefono ?? "").toString().trim() || null,
    mail: (b.mail ?? "").toString().trim() || null,
    direccion: (b.direccion ?? "").toString().trim() || null,
    empresa: String(b.empresa).trim(),
    unidades: Number.isFinite(Number(b.unidades)) ? Number(b.unidades) : 1,
    descricion: (b.descricion ?? "").toString().trim() || null,
    is_archived: shouldArchive ? 1 : 0,
    archived_at: shouldArchive ? nowISO() : null,
    updated_at: nowISO(),
    cod_recollida: (b.cod_recollida ?? "").toString().trim() || null,
    has_batteries: (b.has_batteries !== undefined) ? (b.has_batteries ? 1 : 0) : 0,
    battery_bultos: (b.battery_bultos !== undefined) ? (Number(b.battery_bultos) || 0) : 0,
    orixe_empresa: (b.orixe_empresa ?? "").toString().trim() || null,
    orixe_contacto: (b.orixe_contacto ?? "").toString().trim() || null,
    orixe_destino: (b.orixe_destino ?? "").toString().trim() || null,
    orixe_telefono: (b.orixe_telefono ?? "").toString().trim() || null,
    orixe_mail: (b.orixe_mail ?? "").toString().trim() || null,
    orixe_direccion: (b.orixe_direccion ?? "").toString().trim() || null,
    dest_empresa: (b.dest_empresa ?? "").toString().trim() || null,
    dest_contacto: (b.dest_contacto ?? "").toString().trim() || null,
    dest_destino: (b.dest_destino ?? "").toString().trim() || null,
    dest_telefono: (b.dest_telefono ?? "").toString().trim() || null,
    dest_mail: (b.dest_mail ?? "").toString().trim() || null,
    dest_direccion: (b.dest_direccion ?? "").toString().trim() || null
  });

  const actor = req.user?.full_name || req.user?.username || String(b.solicitante || "Sistema").trim();
  addShipmentHistory(info.lastInsertRowid, `Envío rexistrado (${displayTipo(b.tipo)})`, actor);

  // Broadcast to others
  const clientId = req.headers["x-client-id"];
  broadcast("new_shipment", {
    id: info.lastInsertRowid,
    solicitante: actor,
    tipo: displayTipo(b.tipo),
    empresa: String(b.empresa || "").trim(),
    orixe_empresa: (b.orixe_empresa ?? "").toString().trim(),
    orixe_contacto: (b.orixe_contacto ?? "").toString().trim(),
    user_destino: String(b.user_destino || "").trim(),
    id_envio: (b.id_envio ?? "").toString().trim()
  }, clientId);

  res.json({ id: info.lastInsertRowid, archived: shouldArchive });
});

app.put("/api/shipments/:id", (req, res) => {
  const id = req.params.id;
  const existing = db.prepare("SELECT * FROM shipments WHERE id=?").get(id);
  if (!existing) return res.status(404).json({ error: "Non atopado" });

  const missing = validateShipment(req.body, true);
  if (missing.length) return res.status(400).json({ error: "Campos inválidos", missing });

  const b = req.body || {};
  const newEstado = (b.estado !== undefined) ? String(b.estado).trim() : existing.estado;
  const shouldArchive = maybeArchiveOnStatus(newEstado);

  const merged = {
    ...existing,
    ...b,
    user_destino: (b.user_destino !== undefined) ? String(b.user_destino).trim() : existing.user_destino,
    curier: (b.curier !== undefined) ? String(b.curier).trim() : existing.curier,
    id_envio: (b.id_envio !== undefined) ? (String(b.id_envio).trim() || "Pdt. Expedición") : existing.id_envio,
    id_retorno: (b.id_retorno !== undefined) ? ((b.id_retorno ?? "").toString().trim() || null) : existing.id_retorno,
    solicitante: (b.solicitante !== undefined) ? String(b.solicitante).trim() : existing.solicitante,
    tipo: (b.tipo !== undefined) ? String(b.tipo).trim() : existing.tipo,
    estado: newEstado,
    data_estimada_entrega: (b.data_estimada_entrega !== undefined) ? ((b.data_estimada_entrega ?? "").toString().trim() || null) : existing.data_estimada_entrega,
    orixe: (b.orixe !== undefined) ? ((b.orixe ?? "").toString().trim() || null) : existing.orixe,
    destino: (b.destino !== undefined) ? ((b.destino ?? "").toString().trim() || null) : existing.destino,
    telefono: (b.telefono !== undefined) ? ((b.telefono ?? "").toString().trim() || null) : existing.telefono,
    mail: (b.mail !== undefined) ? ((b.mail ?? "").toString().trim() || null) : existing.mail,
    direccion: (b.direccion !== undefined) ? ((b.direccion ?? "").toString().trim() || null) : existing.direccion,
    empresa: (b.empresa !== undefined) ? String(b.empresa).trim() : existing.empresa,
    unidades: (b.unidades !== undefined) ? (Number.isFinite(Number(b.unidades)) ? Number(b.unidades) : existing.unidades) : existing.unidades,
    descricion: (b.descricion !== undefined) ? ((b.descricion ?? "").toString().trim() || null) : existing.descricion,
    cod_recollida: (b.cod_recollida !== undefined) ? ((b.cod_recollida ?? "").toString().trim() || null) : existing.cod_recollida,
    is_archived: shouldArchive ? 1 : (existing.is_archived || 0),
    archived_at: shouldArchive ? nowISO() : existing.archived_at,
    has_batteries: (b.has_batteries !== undefined) ? (b.has_batteries ? 1 : 0) : existing.has_batteries,
    battery_bultos: (b.battery_bultos !== undefined) ? (Number(b.battery_bultos) || 0) : existing.battery_bultos,
    orixe_empresa: (b.orixe_empresa !== undefined) ? ((b.orixe_empresa ?? "").toString().trim() || null) : existing.orixe_empresa,
    orixe_contacto: (b.orixe_contacto !== undefined) ? ((b.orixe_contacto ?? "").toString().trim() || null) : existing.orixe_contacto,
    orixe_destino: (b.orixe_destino !== undefined) ? ((b.orixe_destino ?? "").toString().trim() || null) : existing.orixe_destino,
    orixe_telefono: (b.orixe_telefono !== undefined) ? ((b.orixe_telefono ?? "").toString().trim() || null) : existing.orixe_telefono,
    orixe_mail: (b.orixe_mail !== undefined) ? ((b.orixe_mail ?? "").toString().trim() || null) : existing.orixe_mail,
    orixe_direccion: (b.orixe_direccion !== undefined) ? ((b.orixe_direccion ?? "").toString().trim() || null) : existing.orixe_direccion,
    dest_empresa: (b.dest_empresa !== undefined) ? ((b.dest_empresa ?? "").toString().trim() || null) : existing.dest_empresa,
    dest_contacto: (b.dest_contacto !== undefined) ? ((b.dest_contacto ?? "").toString().trim() || null) : existing.dest_contacto,
    dest_destino: (b.dest_destino !== undefined) ? ((b.dest_destino ?? "").toString().trim() || null) : existing.dest_destino,
    dest_telefono: (b.dest_telefono !== undefined) ? ((b.dest_telefono ?? "").toString().trim() || null) : existing.dest_telefono,
    dest_mail: (b.dest_mail !== undefined) ? ((b.dest_mail ?? "").toString().trim() || null) : existing.dest_mail,
    dest_direccion: (b.dest_direccion !== undefined) ? ((b.dest_direccion ?? "").toString().trim() || null) : existing.dest_direccion,
    updated_at: nowISO()
  };

  const stmt = db.prepare(`
    UPDATE shipments SET
      user_destino=@user_destino,
      curier=@curier,
      id_envio=@id_envio,
      id_retorno=@id_retorno,
      solicitante=@solicitante,
      tipo=@tipo,
      estado=@estado,
      data_estimada_entrega=@data_estimada_entrega,
      orixe=@orixe,
      destino=@destino,
      telefono=@telefono,
      mail=@mail,
      direccion=@direccion,
      empresa=@empresa,
      unidades=@unidades,
      descricion=@descricion,
      cod_recollida=@cod_recollida,
      has_batteries=@has_batteries,
      battery_bultos=@battery_bultos,
      is_archived=@is_archived,
      archived_at=@archived_at,
      orixe_empresa=@orixe_empresa,
      orixe_contacto=@orixe_contacto,
      orixe_destino=@orixe_destino,
      orixe_telefono=@orixe_telefono,
      orixe_mail=@orixe_mail,
      orixe_direccion=@orixe_direccion,
      dest_empresa=@dest_empresa,
      dest_contacto=@dest_contacto,
      dest_destino=@dest_destino,
      dest_telefono=@dest_telefono,
      dest_mail=@dest_mail,
      dest_direccion=@dest_direccion,
      updated_at=@updated_at
    WHERE id=@id
  `);
  stmt.run({ ...merged, id });

  const actor = req.user?.full_name || req.user?.username || "Sistema";
  if (existing.estado !== newEstado) {
    addShipmentHistory(id, `Estado cambiado a ${newEstado}`, actor);
  } else {
    addShipmentHistory(id, `Datos do envío actualizados (${newEstado})`, actor);
  }

  // Se o estado é de arquivo, arquiva; senón mantén como estaba (o usuario pode restaurar manualmente)
  broadcast("shipments_changed", {
    id: Number(id),
    action: "updated",
    actor,
    estado: newEstado,
    archived: shouldArchive
  }, req.headers["x-client-id"]);
  res.json({ ok: true, archived: shouldArchive });
});

app.post("/api/shipments/:id/archive", (req, res) => {
  const id = req.params.id;
  const info = db.prepare("UPDATE shipments SET is_archived=1, archived_at=?, updated_at=? WHERE id=?")
    .run(nowISO(), nowISO(), id);
  if (info.changes === 0) return res.status(404).json({ error: "Non atopado" });
  const actor = req.user?.full_name || req.user?.username || "Sistema";
  addShipmentHistory(id, "Envío completado e arquivado", actor);
  broadcast("shipments_changed", { id: Number(id), action: "archived", actor }, req.headers["x-client-id"]);
  res.json({ ok: true });
});

app.post("/api/shipments/:id/complete-step", (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare("SELECT * FROM shipments WHERE id=?").get(id);
  if (!existing) return res.status(404).json({ error: "Non atopado" });

  const step = String(req.body?.step || "").toLowerCase();
  if (step !== "envio" && step !== "retorno") {
    return res.status(400).json({ error: "step debe ser 'envio' ou 'retorno'" });
  }

  let envioDone = Number(existing.envio_completado) ? 1 : 0;
  let retornoDone = Number(existing.retorno_completado) ? 1 : 0;
  if (step === "envio") envioDone = 1;
  if (step === "retorno") retornoDone = 1;

  const bothDone = envioDone === 1 && retornoDone === 1;
  const now = nowISO();
  const nextEstado = bothDone ? "Entregado" : existing.estado;

  db.prepare(`
    UPDATE shipments
       SET envio_completado = ?,
           retorno_completado = ?,
           estado = ?,
           is_archived = ?,
           archived_at = ?,
           updated_at = ?
     WHERE id = ?
  `).run(envioDone, retornoDone, nextEstado, bothDone ? 1 : 0, bothDone ? now : null, now, id);

  const actor = req.user?.full_name || req.user?.username || "Sistema";
  if (bothDone) {
    addShipmentHistory(id, `${step === "envio" ? "Envío" : "Retorno"} completado (ambos completados e arquivado)`, actor);
  } else {
    addShipmentHistory(id, `${step === "envio" ? "Envío" : "Retorno"} marcado como completado`, actor);
  }

  broadcast("shipments_changed", {
    id,
    action: "complete_step",
    step,
    envio_completado: envioDone,
    retorno_completado: retornoDone,
    archived: bothDone,
    actor
  }, req.headers["x-client-id"]);

  res.json({ ok: true, envio_completado: envioDone, retorno_completado: retornoDone, archived: bothDone });
});

app.post("/api/shipments/:id/restore", (req, res) => {
  const id = req.params.id;
  const info = db.prepare("UPDATE shipments SET is_archived=0, archived_at=NULL, envio_completado=0, retorno_completado=0, updated_at=? WHERE id=?")
    .run(nowISO(), id);
  if (info.changes === 0) return res.status(404).json({ error: "Non atopado" });
  const actor = req.user?.full_name || req.user?.username || "Sistema";
  addShipmentHistory(id, "Envío restaurado desde o Arquivo a Activos", actor);
  broadcast("shipments_changed", { id: Number(id), action: "restored", actor }, req.headers["x-client-id"]);
  res.json({ ok: true });
});

app.get("/api/shipments/:id/activity", (req, res) => {
  const id = Number(req.params.id);
  const exists = db.prepare("SELECT id FROM shipments WHERE id=?").get(id);
  if (!exists) return res.status(404).json({ error: "Non atopado" });
  const comments = db.prepare("SELECT id, shipment_id, author, text, created_at FROM shipment_comments WHERE shipment_id=? ORDER BY id ASC").all(id);
  const history = db.prepare("SELECT id, shipment_id, action, user, created_at FROM shipment_history WHERE shipment_id=? ORDER BY id ASC").all(id);
  res.json({ ok: true, comments, history });
});

app.post("/api/shipments/:id/comments", (req, res) => {
  const id = Number(req.params.id);
  const exists = db.prepare("SELECT id FROM shipments WHERE id=?").get(id);
  if (!exists) return res.status(404).json({ error: "Non atopado" });
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "O comentario non pode estar baleiro." });
  const author = req.user?.full_name || req.user?.username || "Usuario";
  const created_at = nowISO();
  const info = db.prepare("INSERT INTO shipment_comments (shipment_id, author, text, created_at) VALUES (?, ?, ?, ?)").run(id, author, text, created_at);
  const comment = { id: info.lastInsertRowid, shipment_id: id, author, text, created_at };
  broadcast("shipment_activity", { shipmentId: id }, req.headers["x-client-id"]);
  res.json({ ok: true, comment });
});

// ---------- Borrado individual ----------
app.delete("/api/shipments/:id", requireAdmin, (req, res) => {
  const id = req.params.id;
  try {
    const info = db.prepare("DELETE FROM shipments WHERE id=?").run(id);
    if (info.changes === 0) return res.status(404).json({ error: "Non atopado" });
    broadcast("shipments_changed", { id: Number(id), action: "deleted" }, req.headers["x-client-id"]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erro ao eliminar" });
  }
});

async function syncSingleNacexRow(sh) {
  if (!sh || String(sh.curier || "").toUpperCase() !== "NACEX" || !sh.id_envio) {
    return { updated: false, state: sh?.estado || "" };
  }
  const trackId = String(sh.id_envio || "").trim();
  if (!trackId || trackId.toLowerCase().includes("pdt")) {
    return { updated: false, state: sh.estado };
  }
  const tracking = await getShipmentTracking(sh);
  if (!tracking?.statusText) return { updated: false, state: sh.estado };

  const prev = String(sh.estado || "").trim();
  const next = String(tracking.statusText).trim();
  if (next && next !== prev) {
    db.prepare("UPDATE shipments SET estado = ?, updated_at = ? WHERE id = ?").run(next, nowISO(), sh.id);
    addShipmentHistory(sh.id, `Sincronización NACEX: ${next}`, "NACEX");
    broadcast("shipments_changed", { id: sh.id, action: "tracking_updated", estado: next }, null);
    if (next.toLowerCase() === "entregado" && prev.toLowerCase() !== "entregado") {
      broadcast("shipment_delivered", {
        id: sh.id,
        id_envio: sh.id_envio || `#${sh.id}`,
        empresa: sh.empresa || "",
        user_destino: sh.user_destino || "",
        curier: sh.curier || "NACEX"
      }, null);
    }
    return { updated: true, oldState: prev, newState: next };
  }
  return { updated: false, state: sh.estado };
}

// ---------- SINCRONIZACIÓN NACEX ----------
app.get("/api/shipments/:id/sync-nacex", async (req, res) => {
  try {
    const sh = db.prepare("SELECT * FROM shipments WHERE id = ?").get(req.params.id);
    if (!sh) return res.status(404).json({ error: "Shipment not found" });
    if (String(sh.curier || "").toUpperCase() !== "NACEX" || !sh.id_envio) {
      return res.json({ ok: false, msg: "Not a Nacex shipment" });
    }
    const result = await syncSingleNacexRow(sh);
    return res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ error: String(e.message) });
  }
});

let isNacexBgSyncRunning = false;
async function syncAllActiveNacex() {
  if (isNacexBgSyncRunning) return 0;
  isNacexBgSyncRunning = true;
  let count = 0;
  try {
    const activeNacex = db.prepare("SELECT * FROM shipments WHERE upper(curier) = 'NACEX' AND lower(estado) != 'entregado' AND is_archived = 0").all();
    for (const sh of activeNacex) {
      try {
        const resSync = await syncSingleNacexRow(sh);
        if (resSync.updated) count++;
      } catch {}
      await new Promise((r) => setTimeout(r, 400));
    }
  } finally {
    isNacexBgSyncRunning = false;
  }
  return count;
}

app.get("/api/shipments/sync-all-nacex", async (req, res) => {
  try {
    const updatedCount = await syncAllActiveNacex();
    res.json({ ok: true, updatedCount });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Sincronización periódica en segundo plano cada 5 minutos para notificar entregas de NACEX sen ter que recargar
setInterval(() => {
  syncAllActiveNacex().catch(() => {});
}, 5 * 60 * 1000);

// ---------- Borrado múltiple ----------
// Elimina definitivamente rexistros.
app.post("/api/shipments/bulk-delete", requireAdmin, (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: "IDs inválidos" });
  // Normaliza e filtra
  const norm = [...new Set(ids.map(x => Number(x)).filter(n => Number.isFinite(n) && n > 0))];
  if (norm.length === 0) return res.status(400).json({ error: "IDs inválidos" });

  const del = db.prepare("DELETE FROM shipments WHERE id=?");
  const get = db.prepare("SELECT id FROM shipments WHERE id=?");

  let deleted = 0;
  let skipped = 0;
  const tx = db.transaction((arr) => {
    for (const id of arr) {
      const row = get.get(id);
      if (!row) { skipped++; continue; }
      const info = del.run(id);
      if (info.changes) deleted++; else skipped++;
    }
  });

  try {
    tx(norm);
    if (deleted > 0) broadcast("shipments_changed", { ids: norm, action: "bulk_deleted" }, req.headers["x-client-id"]);
    res.json({ ok: true, deleted, skipped });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erro ao eliminar" });
  }
});

// ---------- EXPORT (Excel compatible) ----------
// Devolve un .xls (HTML) que Excel abre sen dependencias extra.

// Exportación a CSV (recomendado)
app.get("/api/shipments/export/csv", (req, res) => {
  const { where, params } = buildFilters(req.query);
  const rows = db.prepare(`
    SELECT id, id_envio, id_retorno, empresa, user_destino, estado, curier, tipo,
           data_solicitude, data_estimada_entrega, direccion, telefono, mail,
           solicitante, orixe, destino, unidades, is_archived, archived_at,
           created_at, updated_at
    FROM shipments
    ${where}
    ORDER BY datetime(updated_at) DESC, id DESC
    LIMIT 10000
  `).all(params);

  const outRows = rows.map(r => ({
    "Expedición": `${r.id_envio || ""}${r.id_retorno ? " " + r.id_retorno : ""}`.trim(),
    "ID Envio": r.id_envio || "",
    "Expedición de Retorno": r.id_retorno || "",
    "Cod. Recollida": r.cod_recollida || "",
    "Empresa": r.empresa || "",
    "Usuario destino": r.user_destino || "",
    "Destino": r.destino || "",
    "Estado": r.estado || "",
    "Curier": r.curier || "",
    "Tipo": displayTipo(r.tipo || ""),
    "Data solicitude": r.data_solicitude || "",
    "Data estimada entrega": r.data_estimada_entrega || "",
    "Telefono": r.telefono || "",
    "Mail": r.mail || "",
    "Direccion": r.direccion || "",
    "Solicitante": r.solicitante || "",
    "Orixe": r.orixe || "",
    "Unidades": r.unidades ?? "",
    "Archivado": r.is_archived ? "1" : "0",
    "Archivado en": r.archived_at || "",
    "Creado en": r.created_at || "",
    "Actualizado en": r.updated_at || ""
  }));

  const csv = toCSV(outRows);
  const slug = getBranding().siteName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "nexo";
  const fname = `${slug}-export-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${fname}"`);
  res.send(csv);
});

// Compatibilidade: endpoint antigo .xls (HTML) segue existindo
app.get("/api/shipments/export/xls", (req, res) => {
  const { where, params } = buildFilters(req.query);
  // Máis límite para exportación; se queres TODO, aumenta este número.
  const rows = db.prepare(`
    SELECT id, id_envio, empresa, user_destino, estado, curier, tipo,
           data_solicitude, data_estimada_entrega, direccion, telefono, mail,
           solicitante, orixe, destino, unidades, is_archived, archived_at,
           created_at, updated_at
    FROM shipments
    ${where}
    ORDER BY datetime(updated_at) DESC, id DESC
    LIMIT 10000
  `).all(params);

  const fmtDMY = (s) => {
    if (!s) return "";
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s);
  };

  const esc = (v) => (v ?? "").toString()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;");

  const header = [
    "ID", "Expedición", "Empresa", "Usuario destino", "Estado", "Curier", "Tipo",
    "Data solicitude", "Data entrega", "Dirección", "Teléfono", "Mail",
    "Solicitante", "Orixe", "Destino", "Bultos", "Cod. Recollida", "Arquivado", "Data arquivo",
    "Creado", "Actualizado"
  ];

  const bodyRows = rows.map(r => [
    r.id,
    r.id_envio,
    r.empresa,
    r.user_destino,
    r.estado,
    r.curier,
    r.tipo,
    fmtDMY(r.data_solicitude),
    fmtDMY(r.data_estimada_entrega),
    r.direccion,
    r.telefono,
    r.mail,
    r.solicitante,
    r.orixe,
    r.destino,
    r.destino,
    r.unidades,
    r.cod_recollida,
    r.is_archived ? "SI" : "NON",
    r.archived_at,
    r.created_at,
    r.updated_at
  ]);

  const table = `
    <table border="1">
      <thead><tr>${header.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>
        ${bodyRows.map(cells => `<tr>${cells.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("\n")}
      </tbody>
    </table>
  `;

  const brandTitle = getBranding().siteName;
  const html = `<!doctype html>
  <html><head><meta charset="utf-8"></head><body>
  <h2>${esc(brandTitle)} - Exportación</h2>
  ${table}
  </body></html>`;

  res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=nexo-historicos.xls");
  res.send(html);
});
// Importación CSV a Históricos (inserta como arquivados). Non modifica etiquetas nin PDF.
app.post("/api/shipments/import/csv", (req, res) => {
  try {
    const csvText = req.body?.csv;
    if (!csvText || typeof csvText !== "string") {
      return res.status(400).json({ ok: false, error: "CSV baleiro" });
    }

    const parsed = parseCSV(csvText);
    if (!parsed.headers || parsed.headers.length === 0) {
      return res.status(400).json({ ok: false, error: "CSV sen cabeceiras" });
    }

    const hmap = new Map();
    parsed.headers.forEach(h => hmap.set(normKey(h), h));

    const hasLegacy = hmap.has("id envio") || hmap.has("id envio ") || hmap.has("id envio") || hmap.has("id envio");
    const hasExport = hmap.has("id envio") && (hmap.has("usuario destino") || hmap.has("usuario destino"));

    const pick = (row, key) => {
      const k = normKey(key);
      // exact
      for (const [nk, orig] of hmap.entries()) {
        if (nk === k) return row[orig];
      }
      return "";
    };

    let inserted = 0;
    let skipped = 0;

    const insertStmt = db.prepare(`
      INSERT INTO shipments (
        user_destino, curier, id_envio, id_retorno, solicitante, tipo, estado,
        data_solicitude, data_estimada_entrega, orixe, destino, telefono, mail,
        direccion, empresa, unidades, is_archived, archived_at, created_at, updated_at, cod_recollida
      ) VALUES (
        @user_destino, @curier, @id_envio, @id_retorno, @solicitante, @tipo, @estado,
        @data_solicitude, @data_estimada_entrega, @orixe, @destino, @telefono, @mail,
        @direccion, @empresa, @unidades, 1, @archived_at, @created_at, @updated_at, @cod_recollida
      )
    `);

    const existsStmt = db.prepare(`
      SELECT id FROM shipments
      WHERE id_envio = ? AND IFNULL(id_retorno,'') = IFNULL(?, '')
      LIMIT 1
    `);

    const now = nowISO();

    for (const row of parsed.rows) {
      // ignora filas baleiras
      const idEnvio = pick(row, "ID Envio") || pick(row, "id_envio") || pick(row, "ID Envio ") || pick(row, "ID Envio");
      const idRetorno = pick(row, "Expedición de Retorno") || pick(row, "Expedicion de Retorno") || pick(row, "ID Retorno") || pick(row, "id_retorno");

      let id_envio = String(idEnvio || "").trim();
      let id_retorno = String(idRetorno || "").trim();

      // Se vén só "Expedición" / "ID Seguimento", tentamos separar: "<envio> <retorno>"
      if (!id_envio) {
        const seg = pick(row, "Expedición") || pick(row, "Expedicion") || pick(row, "ID Seguimento");
        if (seg) {
          const parts = String(seg).trim().split(/\s+/);
          id_envio = parts[0] || "";
          id_retorno = parts.slice(1).join(" ") || "";
        }
      }

      if (!id_envio) continue;

      // evitar duplicados
      const ex = existsStmt.get(id_envio, id_retorno || null);
      if (ex) { skipped++; continue; }

      const legacyTipo = pick(row, "Tipo") || "";
      let tipo = String(legacyTipo || "").trim();
      // Normalización mínima para compatibilidade
      const low = tipo.toLowerCase();
      if (low.includes("volta") || low.includes("retorno")) tipo = "Envio con recollida";
      // (o valor almacenado mantense, a etiqueta visible xa se transforma no frontend/PDF)

      const dataSol = pick(row, "Data da solicitude") || pick(row, "Data solicitude") || pick(row, "data_solicitude");
      const dataEst = pick(row, "Data estimada de entrega") || pick(row, "Data estimada entrega") || pick(row, "data_estimada_entrega");

      const unidadesRaw = pick(row, "Nº") || pick(row, "Unidades") || pick(row, "unidades");
      const unidades = Number(unidadesRaw) || 1;

      const dir = pick(row, "Direccion") || pick(row, "direcion") || pick(row, "direccion") || "";
      const desc = pick(row, "Descripcion") || pick(row, "descricion") || "";

      const payload = {
        user_destino: (pick(row, "Usuario Destino") || pick(row, "Usuario destino") || pick(row, "user_destino") || "").trim() || "—",
        curier: (pick(row, "Curier") || pick(row, "curier") || "").trim() || "—",
        id_envio,
        id_retorno: id_retorno || null,
        solicitante: (pick(row, "Solicitante") || pick(row, "solicitante") || "—").trim() || "—",
        tipo: tipo || "Envio",
        estado: (pick(row, "Estado") || pick(row, "estado") || "Pendiente").trim() || "Pendiente",
        data_solicitude: dmyToISO(dataSol) || now.slice(0, 10),
        data_estimada_entrega: dmyToISO(dataEst) || null,
        orixe: (pick(row, "Orixe") || pick(row, "orixe") || "").trim() || null,
        destino: (pick(row, "Destino") || pick(row, "destino") || "").trim() || null,
        telefono: (pick(row, "Telefono") || pick(row, "telefono") || "").trim() || null,
        mail: (pick(row, "Mail") || pick(row, "mail") || "").trim() || null,
        direccion: (dir + (desc ? `\nNotas: ${desc}` : "")).trim() || null,
        empresa: (pick(row, "Empresa") || pick(row, "empresa") || "").trim() || null,
        unidades,
        archived_at: now,
        created_at: now,
        updated_at: now,
        cod_recollida: (pick(row, "Cod. Recollida") || pick(row, "cod_recollida") || "").trim() || null
      };

      insertStmt.run(payload);
      inserted++;
    }

    if (inserted > 0) broadcast("shipments_changed", { action: "imported", inserted }, req.headers["x-client-id"]);
    res.json({ ok: true, inserted, skipped });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: String(err?.message || err) });
  }
});


// ---------- LABELS (PDF) ----------
async function renderLabelToPDF(doc, shipment, idx) {
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const cols = 2;
  const cellW = pageW / cols;
  const cellH = pageH;
  const x = (idx % cols) * cellW;
  const y = 0;
  const pad = 34;
  const accent = "#f15b2a";
  const ink = "#171a1c";
  const muted = "#697176";

  doc.save();
  const fmtDMY = (s) => {
    if (!s) return "";
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s);
  };
  const contentW = cellW - pad * 2;
  doc.rect(x, y, cellW, cellH).fill("#fbfbf9");
  doc.fillColor("#d8dddc");
  for (let py = y + 12; py < cellH - 8; py += 18) {
    for (let px = x + 10; px < x + cellW - 8; px += 18) doc.circle(px, py, 0.45).fill();
  }
  doc.rect(x, y, cellW, 7).fill(accent);
  if (idx % cols === 1) doc.moveTo(x, y + 12).lineTo(x, cellH - 12).dash(4, { space: 4 }).strokeColor("#aeb5b7").stroke().undash();
  const brandName = getBranding().siteName;
  const co = getCompanySettings().company || {};
  const isRecollida = String(shipment.tipo || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim() === "recollida";
  const lblEmpresa = isRecollida ? (shipment.dest_empresa || co.name || shipment.empresa) : shipment.empresa;
  const lblDestino = isRecollida ? (shipment.dest_destino || co.city || shipment.destino) : shipment.destino;
  const lblPhone = isRecollida ? (shipment.dest_telefono || co.phone || shipment.telefono) : shipment.telefono;
  const lblDireccion = isRecollida ? (shipment.dest_direccion || co.address || shipment.direccion) : shipment.direccion;
  const lblRecipient = isRecollida ? (shipment.dest_contacto || shipment.user_destino || co.name || "Recepción") : (shipment.user_destino || "—");
  const recOriginSummary = [shipment.orixe_empresa, shipment.orixe_contacto, shipment.orixe_direccion, shipment.orixe_destino, shipment.orixe_telefono].filter(Boolean).join(" · ") || shipment.orixe;

  doc.fillColor(ink).font("Helvetica-Bold").fontSize(18).text(brandName, x + pad, y + 29);
  doc.font("Helvetica-Bold").fontSize(10).fillColor(ink)
    .rect(x + cellW - pad - 110, y + 26, 110, 25).fill(accent);
  const batteryBadge = shipment.has_batteries ? " · LITIO" : "";
  doc.fillColor(ink).text(`${shipment.unidades || 1} ${Number(shipment.unidades) === 1 ? "BULTO" : "BULTOS"}${batteryBadge}`, x + cellW - pad - 106, y + 34, { width: 102, align: "center" });

  let cy = y + 94;
  const qrSize = 76;
  const qrX = x + cellW - pad - qrSize;
  doc.fillColor(ink).font("Helvetica-Bold").fontSize(24)
    .text(lblRecipient, x + pad, cy, { width: contentW - qrSize - 16, height: 64, ellipsis: true });
  cy += 78;
  doc.fillColor(muted).font("Helvetica-Bold").fontSize(8).text("EXPEDICIÓN", x + pad, cy);
  cy += 13;
  doc.fillColor(ink).font("Courier-Bold").fontSize(19)
    .text(shipment.id_envio || "PDT. EXPEDICIÓN", x + pad, cy, { width: contentW, height: 28, ellipsis: true });
  cy += 38;
  doc.moveTo(x + pad, cy).lineTo(x + cellW - pad, cy).lineWidth(2).strokeColor(accent).stroke();
  cy += 24;

  const drawInfoBox = (label, value, bx, by, bw, bh) => {
    doc.rect(bx, by, bw, bh).fillAndStroke("#fbfbf9", "#cbd0d1");
    doc.rect(bx, by, 3, bh).fill("#aeb5b7");
    doc.fillColor(muted).font("Helvetica-Bold").fontSize(7.5).text(label, bx + 10, by + 8, { width: bw - 18 });
    doc.fillColor(ink).font("Helvetica-Bold").fontSize(11.5)
      .text(String(value || "—"), bx + 10, by + 22, { width: bw - 18, height: bh - 26, ellipsis: true });
  };
  const gap = 9;
  const colW = (contentW - gap) / 2;
  let boxY = cy;
  drawInfoBox("EMPRESA", lblEmpresa, x + pad, boxY, colW, 52);
  drawInfoBox("DESTINO", lblDestino, x + pad + colW + gap, boxY, colW, 52);
  boxY += 60;
  drawInfoBox("TELÉFONO", lblPhone, x + pad, boxY, colW, 52);
  drawInfoBox("CURIER · TIPO", [shipment.curier, displayTipo(shipment.tipo)].filter(Boolean).join(" · "), x + pad + colW + gap, boxY, colW, 52);
  boxY += 60;
  if (isRecollida && recOriginSummary) {
    drawInfoBox("ORIXE (RECOLLIDA)", recOriginSummary, x + pad, boxY, contentW, 44);
    boxY += 51;
    drawInfoBox("DIRECCIÓN DESTINO", lblDireccion, x + pad, boxY, contentW, 44);
    boxY += 51;
  } else {
    drawInfoBox("DIRECCIÓN", lblDireccion, x + pad, boxY, contentW, 56);
    boxY += 64;
  }
  if (shipment.cod_recollida) {
    drawInfoBox("CÓDIGO DE RECOLLIDA", shipment.cod_recollida, x + pad, boxY, contentW, 40);
    boxY += 47;
  }
  if (shipment.descricion) {
    drawInfoBox("OBSERVACIÓNS", shipment.descricion, x + pad, boxY, contentW, 40);
  }

  const footerY = cellH - 64;
  doc.moveTo(x + pad, footerY - 14).lineTo(x + cellW - pad, footerY - 14).lineWidth(0.7).strokeColor("#cbd0d1").stroke();
  doc.fillColor(muted).font("Helvetica-Bold").fontSize(8).text("DATA DE SOLICITUDE", x + pad, footerY);
  doc.fillColor(ink).font("Helvetica-Bold").fontSize(15).text(fmtDMY(shipment.data_solicitude), x + pad, footerY + 13);
  doc.fillColor(muted).font("Helvetica").fontSize(9).text(brandName, x + pad, footerY + 34);

  // QR linking to the shipment detail, retained for quick lookup.
  const url = `${HOST === "0.0.0.0" ? "http://127.0.0.1" : `http://${HOST}`}:${PORT}/#detalle=${shipment.id}`;
  const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 140 });
  const b64 = qrDataUrl.split(",")[1];
  const img = Buffer.from(b64, "base64");
  doc.image(img, qrX, y + 88, { fit: [qrSize, qrSize] });
  doc.fillColor(muted).font("Helvetica-Bold").fontSize(7).text("ESCANEAR", qrX, y + 168, { width: qrSize, align: "center" });
  doc.restore();
}


// ---------------- Address Book (Libreta de direccións) ----------------
app.get("/api/addressbook", (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const sort = String(req.query.sort || "empresa");
  const dir = (String(req.query.dir || "asc").toLowerCase() === "desc") ? "DESC" : "ASC";
  const allowed = new Set(["empresa", "direccion", "telefono", "mobil", "delegado", "poboacion", "notas", "created_at", "updated_at", "id"]);
  const sortCol = allowed.has(sort) ? sort : "empresa";

  let sql = `SELECT * FROM address_book`;
  const params = {};
  if (q) {
    sql += ` WHERE lower(empresa) LIKE @q OR lower(direccion) LIKE @q OR lower(ifnull(telefono,'')) LIKE @q
             OR lower(ifnull(mobil,'')) LIKE @q
             OR lower(ifnull(delegado,'')) LIKE @q OR lower(ifnull(poboacion,'')) LIKE @q OR lower(ifnull(notas,'')) LIKE @q`;
    params.q = `%${q}%`;
  }
  sql += ` ORDER BY ${sortCol} ${dir}`;
  const rows = db.prepare(sql).all(params);
  res.json({ ok: true, rows });
});

app.get("/api/addressbook/export/csv", (req, res) => {
  const rows = db.prepare(`
    SELECT empresa AS "Empresa", direccion AS "Dirección", telefono AS "Teléfono",
           mobil AS "Móbil",
           delegado AS "Delegado", poboacion AS "Poboación", notas AS "Notas"
    FROM address_book ORDER BY empresa COLLATE NOCASE, poboacion COLLATE NOCASE
  `).all();
  const headers = ["Empresa", "Dirección", "Teléfono", "Móbil", "Delegado", "Poboación", "Notas"];
  const csv = "\uFEFF" + (rows.length ? toCSV(rows) : headers.join(","));
  const filename = `libreta-direccions-${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csv);
});

app.post("/api/addressbook/import/csv", (req, res) => {
  const csvText = req.body?.csv;
  if (!csvText || typeof csvText !== "string") return res.status(400).json({ error: "O ficheiro CSV está baleiro." });
  const parsed = parseCSV(csvText);
  if (!parsed.headers.length) return res.status(400).json({ error: "O ficheiro CSV non contén cabeceiras." });
  const key = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const headerMap = new Map(parsed.headers.map((header, index) => [key(header), index]));
  const get = (row, aliases) => {
    for (const alias of aliases) {
      const index = headerMap.get(key(alias));
      const cell = index === undefined ? undefined : row[parsed.headers[index]];
      if (cell !== undefined) return String(cell).trim();
    }
    return "";
  };
  const rows = parsed.rows.map(row => ({
    empresa: get(row, ["Empresa", "Delegación/Empresa", "Delegacion/Empresa", "Delegación", "Delegacion"]),
    direccion: get(row, ["Dirección", "Direccion", "Enderezo"]),
    telefono: get(row, ["Teléfono", "Telefono", "Tel"]),
    mobil: get(row, ["Móbil", "Mobil", "Móvil", "Movil"]),
    delegado: get(row, ["Delegado", "Delegada", "Responsable"]) || get(row, ["Destinatario habitual", "Destinatario", "Contacto"]),
    poboacion: get(row, ["Poboación", "Poboacion", "Población", "Poblacion", "Localidade", "Cidade"]),
    notas: get(row, ["Notas", "Observacións", "Observaciones"])
  }));
  const insert = db.prepare(`
    INSERT INTO address_book (empresa, direccion, telefono, mobil, delegado, poboacion, notas, created_at, updated_at)
    VALUES (@empresa, @direccion, @telefono, @mobil, @delegado, @poboacion, @notas, datetime('now'), datetime('now'))
  `);
  const tx = db.transaction(items => {
    let inserted = 0, skipped = 0;
    for (const row of items) {
      if (!row.empresa || !row.direccion) { skipped++; continue; }
      insert.run({ ...row,
        telefono: row.telefono || null,
        mobil: row.mobil || null,
        delegado: row.delegado || null,
        poboacion: row.poboacion || null,
        notas: row.notas || null
      });
      inserted++;
    }
    return { inserted, skipped };
  });
  try {
    const result = tx(rows);
    if (!result.inserted) return res.status(400).json({ error: "Non hai filas válidas: revisa as columnas Empresa e Dirección." });
    res.json({ ok: true, ...result });
  } catch (error) {
    console.error("[addressbook] CSV import failed", error);
    res.status(500).json({ error: "Non se puido importar o CSV." });
  }
});

app.get("/api/addressbook/:id", (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare("SELECT * FROM address_book WHERE id=?").get(id);
  if (!row) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
  res.json({ ok: true, row });
});

app.post("/api/addressbook", (req, res) => {
  const b = req.body || {};
  const empresa = String(b.empresa || "").trim();
  const direccion = String(b.direccion || "").trim();
  if (!empresa || !direccion) return res.status(400).json({ ok: false, error: "MISSING_FIELDS" });

  const stmt = db.prepare(`
    INSERT INTO address_book (empresa, direccion, telefono, mobil, delegado, poboacion, notas, created_at, updated_at)
    VALUES (@empresa, @direccion, @telefono, @mobil, @delegado, @poboacion, @notas, datetime('now'), datetime('now'))
  `);
  const info = stmt.run({
    empresa,
    direccion,
    telefono: (b.telefono ?? null),
    mobil: (b.mobil ?? null),
    delegado: (b.delegado ?? b.destinatario_habitual ?? null),
    poboacion: (b.poboacion ?? null),
    notas: (b.notas ?? null)
  });
  const row = db.prepare("SELECT * FROM address_book WHERE id=?").get(info.lastInsertRowid);
  res.json({ ok: true, row });
});

app.put("/api/addressbook/:id", (req, res) => {
  const id = Number(req.params.id);
  const exists = db.prepare("SELECT id FROM address_book WHERE id=?").get(id);
  if (!exists) return res.status(404).json({ ok: false, error: "NOT_FOUND" });

  const b = req.body || {};
  const empresa = String(b.empresa || "").trim();
  const direccion = String(b.direccion || "").trim();
  if (!empresa || !direccion) return res.status(400).json({ ok: false, error: "MISSING_FIELDS" });

  db.prepare(`
    UPDATE address_book
       SET empresa=@empresa,
           direccion=@direccion,
           telefono=@telefono,
           destinatario_habitual=NULL,
           mobil=@mobil,
           delegado=@delegado,
           poboacion=@poboacion,
           notas=@notas,
           updated_at=datetime('now')
     WHERE id=@id
  `).run({
    id,
    empresa,
    direccion,
    telefono: (b.telefono ?? null),
    mobil: (b.mobil ?? null),
    delegado: (b.delegado ?? b.destinatario_habitual ?? null),
    poboacion: (b.poboacion ?? null),
    notas: (b.notas ?? null)
  });

  const row = db.prepare("SELECT * FROM address_book WHERE id=?").get(id);
  res.json({ ok: true, row });
});

app.delete("/api/addressbook/:id", (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare("DELETE FROM address_book WHERE id=?").run(id);
  res.json({ ok: true, deleted: info.changes });
});

app.post("/api/addressbook/import", (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const insert = db.prepare(`
    INSERT INTO address_book (empresa, direccion, telefono, mobil, delegado, poboacion, notas, created_at, updated_at)
    VALUES (@empresa, @direccion, @telefono, @mobil, @delegado, @poboacion, @notas, datetime('now'), datetime('now'))
  `);

  const tx = db.transaction((arr) => {
    let count = 0;
    for (const r of arr) {
      const empresa = String(r.empresa || "").trim();
      const direccion = String(r.direccion || "").trim();
      if (!empresa || !direccion) continue;
      insert.run({
        empresa,
        direccion,
        telefono: (r.telefono ?? null),
        mobil: (r.mobil ?? null),
        delegado: (r.delegado ?? r.destinatario_habitual ?? null),
        poboacion: (r.poboacion ?? null),
        notas: (r.notas ?? null)
      });
      count++;
    }
    return count;
  });

  const inserted = tx(rows);
  res.json({ ok: true, inserted });
});
app.post("/api/labels/draft/pdf", async (req, res) => {
  try {
    const sh = req.body?.shipment || {};
    // Normalizar campos mínimos
    const row = {
      id: null,
      empresa: sh.empresa || "",
      direccion: sh.direccion || "",
      user_destino: sh.user_destino || "",
      telefono: sh.telefono || "",
      mail: sh.mail || "",
      tipo: sh.tipo || "",
      curier: sh.curier || "",
      id_envio: (sh.id_envio ?? "").toString(),
      id_retorno: sh.id_retorno || "",
      data_solicitude: sh.data_solicitude || new Date().toISOString().slice(0, 10),
      unidades: Number.isFinite(Number(sh.unidades)) ? Number(sh.unidades) : 1,
      descricion: sh.descricion || "",
      estado: sh.estado || "",
      solicitante: sh.solicitante || "",
      orixe: sh.orixe || "",
      destino: sh.destino || "",
      data_estimada_entrega: sh.data_estimada_entrega || ""
    };

    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0 });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "inline; filename=etiqueta-borrador.pdf");
    doc.pipe(res);

    await renderLabelToPDF(doc, row, 0);

    doc.end();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erro xerando PDF borrador" });
  }
});

app.post("/api/labels/pdf", async (req, res) => {
  try {
    const ids = (req.body?.ids || []).map(Number).filter(n => Number.isFinite(n));
    if (!ids.length) return res.status(400).json({ error: "ids obrigatorio" });

    const placeholders = ids.map(() => "?").join(",");
    const rows = db.prepare(`SELECT * FROM shipments WHERE id IN (${placeholders})`).all(...ids);

    if (!rows.length) return res.status(404).json({ error: "Non se atoparon envíos" });

    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0 });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "inline; filename=etiquetas.pdf");
    doc.pipe(res);

    // A4 apaisado: dúas etiquetas, cada unha ocupa media folla.
    const perPage = 2;
    for (let i = 0; i < rows.length; i++) {
      if (i > 0 && i % perPage === 0) doc.addPage();
      await renderLabelToPDF(doc, rows[i], i % perPage);
    }

    doc.end();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Erro xerando PDF" });
  }
});

// --- BACKUP & RESTORE ---
app.get("/api/backup", requireAdmin, (req, res) => {
  const file = path.resolve(DB_PATH);
  const snapshot = `${file}.${crypto.randomUUID()}.backup`;
  db.backup(snapshot).then(() => {
    res.download(snapshot, `backup_${new Date().toISOString().slice(0, 10)}.db`, (err) => {
      fs.rm(snapshot, { force: true }, () => {});
      if (err && !res.headersSent) res.status(500).json({ error: "Non se puido descargar a copia." });
    });
  }).catch((err) => {
    console.error("[backup] error creating snapshot", err);
    res.status(500).json({ error: "Non se puido crear a copia de seguridade." });
  });
});

app.post("/api/backup/restore", requireAdmin, upload.single("backup"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  const targetPath = path.resolve(DB_PATH);
  let validationDb;

  try {
    // Refuse invalid or incomplete files before touching the active database.
    validationDb = new Database(req.file.path, { readonly: true, fileMustExist: true });
    const integrity = validationDb.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error("O arquivo non é unha base de datos SQLite íntegra.");
    validationDb.close();
    validationDb = null;

    db.pragma("wal_checkpoint(TRUNCATE)");
    db.close();
    fs.copyFileSync(req.file.path, targetPath);
    // Sidecars belong to the previous database and must not be replayed on the restored file.
    fs.rmSync(`${targetPath}-wal`, { force: true });
    fs.rmSync(`${targetPath}-shm`, { force: true });
    db = new Database(targetPath);
    db.pragma("journal_mode = WAL");
    ensureSchema();
    ensureAddressBookSchema();
    res.json({ success: true });
  } catch (e) {
    try { validationDb?.close(); } catch {}
    // If replacement failed after closing, restore service availability from the current path.
    if (!db.open) {
      try {
        db = new Database(targetPath);
        db.pragma("journal_mode = WAL");
      } catch (reopenError) {
        console.error("[backup] failed to reopen database", reopenError);
      }
    }
    console.error("[backup] restore failed", e);
    res.status(500).json({ error: "Restore failed: " + e.message });
  } finally {
    fs.rm(req.file.path, { force: true }, () => {});
  }
});

// fallback: serve index
app.get("*", (req, res) => {
  res.sendFile(path.resolve("public", "index.html"));
});

app.listen(PORT, HOST, () => {
  console.log(`✅ ${getBranding().siteName} activo en http://${HOST}:${PORT}`);
  console.log(`DB: ${DB_PATH}`);
});
