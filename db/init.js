import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const DB_PATH = process.env.DB_PATH || path.resolve("data", "database.sqlite");

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

ensureDir(path.dirname(DB_PATH));

const db = new Database(DB_PATH);

db.pragma("journal_mode = WAL");

function ensureColumn(table, col, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name);
  if (!cols.includes(col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);

    // Migracións para BD antigas (engade columnas que falten)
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

    // Indexes por se faltan
    db.exec(`
CREATE INDEX IF NOT EXISTS idx_shipments_archived ON shipments(is_archived);
CREATE INDEX IF NOT EXISTS idx_shipments_idenvio ON shipments(id_envio);
CREATE INDEX IF NOT EXISTS idx_shipments_empresa ON shipments(empresa);
CREATE INDEX IF NOT EXISTS idx_shipments_estado ON shipments(estado);
CREATE INDEX IF NOT EXISTS idx_shipments_curier ON shipments(curier);
CREATE INDEX IF NOT EXISTS idx_shipments_tipo ON shipments(tipo);
`);
  }
}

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

CREATE INDEX IF NOT EXISTS idx_shipments_archived ON shipments(is_archived);
CREATE INDEX IF NOT EXISTS idx_shipments_idenvio ON shipments(id_envio);
CREATE INDEX IF NOT EXISTS idx_shipments_empresa ON shipments(empresa);
CREATE INDEX IF NOT EXISTS idx_shipments_estado ON shipments(estado);
CREATE INDEX IF NOT EXISTS idx_shipments_curier ON shipments(curier);
CREATE INDEX IF NOT EXISTS idx_shipments_tipo ON shipments(tipo);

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

CREATE TABLE IF NOT EXISTS address_book (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa TEXT,
  direccion TEXT,
  telefono TEXT,
  destinatario_habitual TEXT,
  mobil TEXT,
  notas TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
`);

const insertOpt = db.prepare("INSERT OR IGNORE INTO options(type, value) VALUES(?, ?)");

// Datos iniciais
["SEUR", "MRW", "Correos", "DHL"].forEach(v => insertOpt.run("curier", v));
["Pendiente", "En tránsito", "Incidencia", "Entregado"].forEach(v => insertOpt.run("estado", v));
["Martín", "Administración", "Almacén"].forEach(v => insertOpt.run("solicitante", v));
["Empresa A", "Empresa B"].forEach(v => insertOpt.run("empresa", v));

// Estado(s) que arquivan automaticamente
const defaultArchiveStates = ["Entregado"];
const upsertSetting = db.prepare("INSERT INTO settings(key,value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
upsertSetting.run("archive_states", JSON.stringify(defaultArchiveStates));

db.close();

console.log(`✅ Base de datos inicializada en: ${DB_PATH}`);
