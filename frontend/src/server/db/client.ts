import { createDatabaseConnector } from "@aws-amplifygen3/db-js";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/** La conexión o una transacción abierta. */
export type Db = Pick<NodePgDatabase, "execute" | "select" | "insert" | "update" | "delete">;

// Se conserva entre recargas en desarrollo para no abrir un pool nuevo cada vez.
const store = globalThis as unknown as { swimDb?: Promise<NodePgDatabase> };

async function connect(): Promise<NodePgDatabase> {
  const pool = new Pool(await createDatabaseConnector().pgConfig());
  // Una conexión inactiva que se corta (la base duerme) no debe tumbar el proceso.
  pool.on("error", (err) => console.error("Conexión inactiva cerrada:", err.message));
  return drizzle({ client: pool });
}

/**
 * Base de datos con el rol dueño de las tablas: RLS no se aplica aquí.
 * Toda consulta debe filtrar por club.
 */
export function getDb(): Promise<NodePgDatabase> {
  store.swimDb ??= connect().catch((err) => {
    store.swimDb = undefined;
    throw err;
  });
  return store.swimDb;
}
