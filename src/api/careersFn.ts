import { createServerFn } from "@tanstack/react-start";
import type { PublicJob } from "../lib/careersSchemas";

export interface PublicJobResult {
  status: "ok" | "closed" | "notfound";
  job?: PublicJob;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Read-only: all writes go through the /api/careers handlers.
export const getPublicJob = createServerFn({ method: "GET" })
  .validator((id: string) => id)
  .handler(async ({ data }): Promise<PublicJobResult> => {
    if (typeof data !== "string" || !UUID_RE.test(data)) return { status: "notfound" };
    const { getJob, isJobOpen, toPublicJob } = await import("../server/careersStore");
    const job = getJob(data);
    if (!job || job.status !== "published") return { status: "notfound" };
    return { status: isJobOpen(job) ? "ok" : "closed", job: toPublicJob(job) };
  });
