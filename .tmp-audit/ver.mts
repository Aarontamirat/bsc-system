import "dotenv/config";
import { Pool } from "pg";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const r = await pool.query("select version()");
console.log(String(r.rows[0].version));
const t = await pool.query("select enum_range(null::\"UnitOfMeasure\") as units");
console.log(JSON.stringify(t.rows));
await pool.end();
