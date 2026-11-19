import { readFileSync } from "fs";
import { resolve } from "path";
import { z } from "zod";

/**
 * Minimal .env reader (quote stripping, same behaviour as emailService.getEnvVar).
 * Kept dependency-free so scripts (migrate/import) and the server can both use it.
 * Process env wins over the .env file.
 */
function loadDotEnv(): Record<string, string> {
  try {
    const content = readFileSync(resolve(process.cwd(), ".env"), "utf-8");
    const vars: Record<string, string> = {};
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1).trim();
      }
      vars[key] = val;
    }
    return vars;
  } catch {
    return {};
  }
}

export function getEnvVar(key: string, fallback = ""): string {
  let raw = process.env[key] || loadDotEnv()[key] || fallback;
  if (
    typeof raw === "string" &&
    ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  return raw;
}

const serverEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((v) => /^mysql:\/\//i.test(v), "DATABASE_URL must be a mysql:// URL"),
  DB_NAME: z.string().optional(),
  /** "off" disables the automatic TLS parameter, "verify" requires a trusted certificate. */
  DATABASE_SSL: z.enum(["accept_invalid_certs", "verify", "off"]).default("accept_invalid_certs"),
  CODE_STORAGE_PATH: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Validates the database-related environment. Throws a message that never contains values. */
export function getServerEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse({
    DATABASE_URL: getEnvVar("DATABASE_URL"),
    DB_NAME: getEnvVar("DB_NAME") || undefined,
    DATABASE_SSL: getEnvVar("DATABASE_SSL") || undefined,
    CODE_STORAGE_PATH: getEnvVar("CODE_STORAGE_PATH") || undefined,
  });
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server environment: ${problems}`);
  }
  return parsed.data;
}
