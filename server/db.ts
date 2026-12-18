import pg from "pg";
export const pool = new pg.Pool({ max: 4, connectionTimeoutMillis: 8000 });
export function configure() {
  if (!process.env.DATABASE_URL)
    throw Error("Online rooms require DATABASE_URL");
  pool.options.connectionString = process.env.DATABASE_URL;
}
