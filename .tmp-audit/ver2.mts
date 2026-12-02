import "dotenv/config";
import { Pool } from "pg";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const t = await pool.query("select enum_range(null::\"UnitOfMeasure\") as units");
console.log(JSON.stringify(t.rows));
const c = await pool.query("select column_name from information_schema.columns where table_name='scorecards' order by column_name");
console.log(JSON.stringify(c.rows.map(r=>r.column_name)));
await pool.end();
