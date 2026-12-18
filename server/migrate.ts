import { readFile } from "node:fs/promises";
import { configure, pool } from "./db.ts";
configure();
try {
  await pool.query(
    await readFile(
      new URL("../migrations/001_rooms.sql", import.meta.url),
      "utf8",
    ),
  );
  console.log("Room schema ready");
} finally {
  await pool.end();
}
