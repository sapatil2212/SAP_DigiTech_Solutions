/**
 * Guarded `prisma migrate deploy`. Aborts unless the target database is `sapwebsitedatabase`.
 * Only `migrate deploy` is ever run here (never migrate dev / reset / db push).
 * Usage: npm run db:migrate
 */
import { spawnSync } from "child_process";
import { getServerEnv } from "../src/server/config/env";
import { assertAllowedDatabase, withRuntimeParams } from "../src/server/database/dbGuard";

const env = getServerEnv();
const dbName = assertAllowedDatabase(env.DATABASE_URL, env.DB_NAME);
console.log(`[db:migrate] guard passed for database "${dbName}", running prisma migrate deploy`);

const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, DATABASE_URL: withRuntimeParams(env.DATABASE_URL, env.DATABASE_SSL) },
});
process.exit(result.status ?? 1);
