import "server-only";

import type { PoolClient } from "pg";
import { getDatabasePool } from "./connection.ts";

export async function inTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
) {
  const client = await getDatabasePool().connect();
  let shouldDiscardClient = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      shouldDiscardClient = true;
    }
    throw error;
  } finally {
    client.release(shouldDiscardClient);
  }
}
