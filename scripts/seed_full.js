
import Database from "better-sqlite3";
import path from "node:path";

// Allow override via env var, default to local relative path
const DB_PATH = process.env.DB_PATH || path.resolve("data", "database.sqlite");
console.log(`Seeding database at: ${DB_PATH}`);

const db = new Database(DB_PATH);

const insertOpt = db.prepare("INSERT OR IGNORE INTO options(type, value) VALUES(?, ?)");

const data = {
    curier: ["NACEX", "MRW", "DHL", "UPS", "Correos", "Seur"],
    estado: ["Pendente", "Enviado", "Entregado", "Incidencia", "Retorno", "Cancelado"],
    empresa: ["A Minha Empresa", "Cliente Exemplo S.L."],
    solicitante: ["Usuario Admin", "Almace", "Produccion"]
};

const tx = db.transaction(() => {
    let count = 0;
    for (const [type, values] of Object.entries(data)) {
        for (const val of values) {
            const info = insertOpt.run(type, val);
            count += info.changes;
        }
    }
    return count;
});

const changes = tx();
console.log(`Seeding complete. Inserted ${changes} new options.`);
