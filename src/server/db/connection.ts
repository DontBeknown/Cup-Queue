import "server-only";

import { Pool } from "pg";

let pool: Pool | undefined;

export function getDatabasePool(): Pool {
  if (pool) {
    return pool;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required");
  }

  pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 5_000,
    max: 3,
    statement_timeout: 3_000,
    query_timeout: 3_000,
  });
  pool.on("error", () => {
    console.error("An idle PostgreSQL connection was lost.");
  });

  return pool;
}
