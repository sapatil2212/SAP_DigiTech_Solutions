import { PrismaClient } from "@prisma/client";
import { getServerEnv } from "../config/env";
import { assertAllowedDatabase, withRuntimeParams } from "./dbGuard";

declare global {
  // eslint-disable-next-line no-var
  var __sapPrisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var __sapPrismaShutdownHooked: boolean | undefined;
}

function createClient(): PrismaClient {
  const env = getServerEnv();
  assertAllowedDatabase(env.DATABASE_URL, env.DB_NAME);
  return new PrismaClient({
    datasources: { db: { url: withRuntimeParams(env.DATABASE_URL, env.DATABASE_SSL) } },
    log: ["error"],
  });
}

/** Single PrismaClient per process (kept on globalThis to survive dev HMR). Created on first use. */
function getClient(): PrismaClient {
  if (!globalThis.__sapPrisma) {
    globalThis.__sapPrisma = createClient();
    if (!globalThis.__sapPrismaShutdownHooked) {
      globalThis.__sapPrismaShutdownHooked = true;
      const shutdown = () => {
        void globalThis.__sapPrisma?.$disconnect().catch(() => undefined);
      };
      process.once("SIGTERM", shutdown);
      process.once("SIGINT", shutdown);
      process.once("beforeExit", shutdown);
    }
  }
  return globalThis.__sapPrisma;
}

/** Lazy proxy so importing this module never connects or reads env until a query runs. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getClient() as unknown as Record<string | symbol, unknown>;
    const value = client[prop];
    return typeof value === "function" ? (value as Function).bind(client) : value;
  },
});

export async function disconnectPrisma(): Promise<void> {
  if (globalThis.__sapPrisma) {
    await globalThis.__sapPrisma.$disconnect();
    globalThis.__sapPrisma = undefined;
  }
}
