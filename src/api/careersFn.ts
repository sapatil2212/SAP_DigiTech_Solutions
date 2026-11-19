import { createServerFn } from "@tanstack/react-start";
import type { PublicJob } from "../lib/careersSchemas";

export interface PublicJobResult {
  status: "ok" | "closed" | "notfound";
  job?: PublicJob;
  /** Set when the request used a legacy UUID; the client should redirect to this slug. */
  redirectSlug?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Read-only: all writes go through the /api/careers handlers.
export const getPublicJob = createServerFn({ method: "GET" })
  .validator((key: string) => key)
  .handler(async ({ data }): Promise<PublicJobResult> => {
    if (typeof data !== "string" || !data || data.length > 100) return { status: "notfound" };
    const { getJob, getJobBySlug, isJobOpen, toPublicJob } = await import("../server/careersStore");
    const byId = UUID_RE.test(data);
    const job = byId ? getJob(data) : getJobBySlug(data.toLowerCase());
    if (!job || job.status !== "published") return { status: "notfound" };
    return {
      status: isJobOpen(job) ? "ok" : "closed",
      job: toPublicJob(job),
      redirectSlug: byId || data !== job.slug ? job.slug : undefined,
    };
  });
