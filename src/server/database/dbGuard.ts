/**
 * Database-name guard. The MySQL account used by this project also has rights on other
 * applications' databases, so every migrate/import/test entry point must call
 * assertAllowedDatabase() before touching the database.
 */
export const ALLOWED_DATABASE_NAME = "sapwebsitedatabase";

export function getDatabaseNameFromUrl(databaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL");
  }
  return decodeURIComponent(parsed.pathname.replace(/^\/+/, "").split("/")[0] || "");
}

/** Throws unless the URL database (and DB_NAME, when set) is exactly `sapwebsitedatabase`. */
export function assertAllowedDatabase(databaseUrl: string, dbNameEnv?: string): string {
  const name = getDatabaseNameFromUrl(databaseUrl);
  if (name !== ALLOWED_DATABASE_NAME) {
    throw new Error(
      `DB guard: DATABASE_URL targets database "${name || "(none)"}", only "${ALLOWED_DATABASE_NAME}" is allowed. Aborting.`,
    );
  }
  if (dbNameEnv && dbNameEnv !== ALLOWED_DATABASE_NAME) {
    throw new Error(
      `DB guard: DB_NAME is "${dbNameEnv}", only "${ALLOWED_DATABASE_NAME}" is allowed. Aborting.`,
    );
  }
  return name;
}

/**
 * Returns the URL with runtime parameters applied (connection_limit=5 when absent, TLS handling).
 * The result contains credentials: never log it.
 */
export function withRuntimeParams(
  databaseUrl: string,
  ssl: "accept_invalid_certs" | "verify" | "off" = "accept_invalid_certs",
): string {
  const url = new URL(databaseUrl);
  if (!url.searchParams.has("connection_limit")) url.searchParams.set("connection_limit", "5");
  const hasSsl = ["sslaccept", "sslmode", "ssl", "sslcert"].some((k) => url.searchParams.has(k));
  if (!hasSsl) {
    if (ssl === "accept_invalid_certs") url.searchParams.set("sslaccept", "accept_invalid_certs");
    else if (ssl === "verify") url.searchParams.set("sslaccept", "strict");
  }
  return url.toString();
}
