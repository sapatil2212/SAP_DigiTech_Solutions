import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import type { SalesActor } from "../lib/salesPermissions";

/** Append an audit record. Never throws: auditing must not break the business operation. */
export async function writeAudit(
  actor: SalesActor,
  action: string,
  entity: string,
  entityId: string,
  meta?: Record<string, unknown>,
): Promise<void> {
  try {
    const { prisma } = await import("./database/prisma");
    await prisma.auditLog.create({
      data: {
        id: randomUUID(),
        actorType: actor.kind,
        actorId: actor.id,
        actorLabel: actor.label.slice(0, 254),
        action,
        entity,
        entityId,
        meta: (meta ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  } catch (e) {
    console.error("audit write failed:", e instanceof Error ? e.name : "error");
  }
}
