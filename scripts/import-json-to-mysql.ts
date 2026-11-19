/**
 * JSON -> MySQL import (placeholder until Phase 5). Currently only runs the database-name guard.
 * Dry-run is the default; `--apply` will be required to write once the importer is implemented.
 */
import { getServerEnv } from "../src/server/config/env";
import { assertAllowedDatabase } from "../src/server/database/dbGuard";

const apply = process.argv.includes("--apply");
const env = getServerEnv();
const dbName = assertAllowedDatabase(env.DATABASE_URL, env.DB_NAME);
console.log(`[db:import] guard passed for database "${dbName}"`);
if (apply) {
  console.error("[db:import] importer is not implemented yet (Phase 5). Refusing to --apply.");
  process.exit(1);
}
console.log("[db:import] dry-run: importer not implemented yet (Phase 5), nothing read or written.");
