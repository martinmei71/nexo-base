
import Database from "better-sqlite3";
import path from "node:path";

const DB_PATH = path.resolve("data", "database.sqlite");
const db = new Database(DB_PATH);

const insertOpt = db.prepare("INSERT OR IGNORE INTO options(type, value) VALUES(?, ?)");
const info = insertOpt.run("curier", "NACEX");

console.log(`Inserted NACEX. Changes: ${info.changes}`);
