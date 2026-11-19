// Phase 2 smoke test against the built server. Run: npx tsx .agents/tasks/db-migration/phase2-smoke.ts
// Uses throwaway admin credentials (process env of the spawned server only), a temp storage dir,
// an unreachable SMTP host, and 'E2E-TEST-' rows deleted by exact id. Never prints secrets.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { prisma, disconnectPrisma } from "../../../src/server/database/prisma";

const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const storage = mkdtempSync(join(tmpdir(), "sap-p2-"));
const email = `e2e-admin-${randomBytes(3).toString("hex")}@example.test`;
const pass = randomBytes(12).toString("hex");
const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, info = "") => {
  results.push([name, ok, info]);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? " - " + info : ""}`);
};
const jobIds: string[] = [];
const appIds: string[] = [];

const server = spawn(process.execPath, [".output/server/index.mjs"], {
  env: {
    ...process.env,
    PORT: String(PORT),
    NODE_ENV: "production",
    CODE_STORAGE_PATH: storage,
    SUPER_ADMIN_EMAIL: email,
    SUPER_ADMIN_PASS: pass,
    ADMIN_AUTH_SECRET: randomBytes(24).toString("hex"),
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/careers/jobs`);
      if (r.status < 600) return;
    } catch {
      /* not up */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not start");
}

let cookie = "";
const api = (path: string, init: RequestInit = {}, auth = true) =>
  fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), ...(auth && cookie ? { cookie } : {}), origin: BASE },
  });
const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const jobBody = (title: string) => ({
  title,
  department: "Engineering",
  location: "Pune",
  jobType: "Full-time",
  workMode: "Hybrid",
  experience: "2+ years",
  summary: "E2E test job summary text",
  description: "E2E test job description text",
  responsibilities: ["Build things"],
  requirements: ["Know things"],
  skills: ["TS"],
  benefits: [],
  openings: 1,
  deadline: "",
});

function applyForm(jobId: string, mail: string, pdf = true) {
  const fd = new FormData();
  const f: Record<string, string> = {
    jobId,
    fullName: "E2E-TEST Applicant",
    email: mail,
    phone: "+911234567890",
    currentLocation: "Pune",
    totalExperience: "3",
    currentCompanyRole: "E2E-TEST Co / Dev",
    noticePeriod: "30 days",
    expectedCtc: "10 LPA",
  };
  for (const [k, v] of Object.entries(f)) fd.append(k, v);
  if (pdf) fd.append("cv", new File([Buffer.from("%PDF-1.4\n% E2E-TEST\n%%EOF\n")], "e2e-test.pdf", { type: "application/pdf" }));
  return fd;
}

async function run() {
  await waitReady();
  const title = `E2E-TEST-Engineer-${randomBytes(3).toString("hex")}`;

  check("admin jobs 401 without session", (await api("/api/careers/admin/jobs", {}, false)).status === 401);
  const login = await api("/api/auth/login", jsonInit("POST", { email, password: pass }), false);
  const sc = login.headers.get("set-cookie") || "";
  cookie = sc.split(";")[0];
  check("login", login.status === 200 && !!cookie, String(login.status));

  const c1 = await api("/api/careers/admin/jobs", jsonInit("POST", jobBody(title)));
  const j1 = (await c1.json()).job;
  jobIds.push(j1?.id);
  check("create job 201 + shape", c1.status === 201 && j1.status === "draft" && j1.slug.startsWith("e2e-test-engineer"), j1?.slug);
  const c2 = await api("/api/careers/admin/jobs", jsonInit("POST", jobBody(title)));
  const j2 = (await c2.json()).job;
  jobIds.push(j2?.id);
  check("same-title job gets unique slug", c2.status === 201 && j2.slug !== j1.slug && j2.slug.startsWith(j1.slug + "-"), j2?.slug);

  // concurrent creates with the same title must all get distinct slugs (P2002 retry)
  const many = await Promise.all(
    [1, 2, 3].map(() => api("/api/careers/admin/jobs", jsonInit("POST", jobBody(title))).then((r) => r.json())),
  );
  for (const m of many) jobIds.push(m.job?.id);
  const slugs = new Set([j1.slug, j2.slug, ...many.map((m) => m.job?.slug)]);
  check("concurrent creates all unique slugs", slugs.size === 5 && many.every((m) => m.job?.id), [...slugs].join(","));

  check("draft not public by slug", (await api(`/api/careers/jobs/${j1.slug}`, {}, false)).status === 404);
  const pub = await api(`/api/careers/admin/jobs/${j1.id}/publish`, jsonInit("POST", { published: true }));
  const pj = (await pub.json()).job;
  check("publish", pub.status === 200 && pj.status === "published" && !!pj.publishedAt);
  const put = await api(`/api/careers/admin/jobs/${j1.id}`, jsonInit("PUT", { ...jobBody(title + " v2") }));
  const pu = (await put.json()).job;
  check("update keeps slug of published job", put.status === 200 && pu.slug === j1.slug && pu.title.endsWith("v2"));

  const list = await (await api("/api/careers/jobs", {}, false)).json();
  check("public list contains job", list.jobs.some((j: any) => j.id === j1.id && !("status" in j)));
  const bySlug = await api(`/api/careers/jobs/${j1.slug}`, {}, false);
  const bs = await bySlug.json();
  check("public by slug", bySlug.status === 200 && bs.open === true && bs.job.id === j1.id);
  const byId = await api(`/api/careers/jobs/${j1.id}`, {}, false);
  check("public by id", byId.status === 200);

  const adminList = await (await api("/api/careers/admin/jobs")).json();
  const mine = adminList.jobs.find((j: any) => j.id === j1.id);
  check("admin list has applicantCount", mine && mine.applicantCount === 0);

  const mail = `e2e-${randomBytes(3).toString("hex")}@example.test`;
  const a1 = await api("/api/careers/apply", { method: "POST", body: applyForm(j1.id, mail) }, false);
  const ab = await a1.json();
  check("apply 201", a1.status === 201 && ab.success && !!ab.applicationId, String(a1.status));
  if (ab.applicationId) appIds.push(ab.applicationId);
  const a2 = await api("/api/careers/apply", { method: "POST", body: applyForm(j1.id, mail) }, false);
  check("duplicate apply 409", a2.status === 409, String(a2.status));
  const cvFiles = existsSync(join(storage, "careers", "cvs")) ? readdirSync(join(storage, "careers", "cvs")) : [];
  check("duplicate left only one CV on disk (compensation)", cvFiles.length === 1, String(cvFiles.length));
  const a3 = await api("/api/careers/apply", { method: "POST", body: applyForm(j1.id, mail, false) }, false);
  check("apply without CV 400", a3.status === 400);

  const apps = await (await api(`/api/careers/admin/applications?jobId=${j1.id}`)).json();
  const app = apps.applications.find((a: any) => a.id === ab.applicationId);
  check("applications list shape", !!app && app.cv.storedName.endsWith(".pdf") && app.jobDeleted === false && app.status === "new" && app.jobId === j1.id);
  const patch = await api(`/api/careers/admin/applications/${ab.applicationId}`, jsonInit("PATCH", { status: "reviewing" }));
  check("patch status", patch.status === 200 && (await patch.json()).application.status === "reviewing");
  const filtered = await (await api(`/api/careers/admin/applications?status=reviewing&jobId=${j1.id}`)).json();
  check("status filter", filtered.applications.length === 1);
  const cv = await api(`/api/careers/admin/applications/${ab.applicationId}/cv`);
  const cvBuf = Buffer.from(await cv.arrayBuffer());
  check("cv download bytes", cv.status === 200 && cvBuf.toString("latin1").startsWith("%PDF") && cv.headers.get("content-type") === "application/pdf");
  const counted = (await (await api("/api/careers/admin/jobs")).json()).jobs.find((j: any) => j.id === j1.id);
  check("applicantCount 1", counted.applicantCount === 1);

  const del = await api(`/api/careers/admin/jobs/${j1.id}`, { method: "DELETE" });
  check("delete job", del.status === 200);
  const delAgain = await api(`/api/careers/admin/jobs/${j1.id}`, { method: "DELETE" });
  check("delete missing job 404", delAgain.status === 404);
  const orphan = await (await api("/api/careers/admin/applications?jobId=deleted")).json();
  const o = orphan.applications.find((a: any) => a.id === ab.applicationId);
  check("applicant survives job delete (jobDeleted)", !!o && o.jobDeleted === true && o.jobTitle.includes("E2E-TEST"));
  check("cv still downloadable after job delete", (await api(`/api/careers/admin/applications/${ab.applicationId}/cv`)).status === 200);
  check("apply to deleted job 409", (await api("/api/careers/apply", { method: "POST", body: applyForm(j1.id, "x" + mail) }, false)).status === 409);

  for (const p of ["/", "/careers", `/careers/${j2.slug}`]) {
    const r = await api(p, {}, false);
    check(`SSR ${p}`, r.status === 200 || (p.startsWith("/careers/") && r.status === 200), String(r.status));
  }
}

async function cleanup() {
  const ids = jobIds.filter(Boolean);
  for (const id of appIds) await prisma.application.delete({ where: { id } }).catch(() => undefined);
  // exact ids only
  for (const id of ids) await prisma.job.delete({ where: { id } }).catch(() => undefined);
  const leftJobs = await prisma.job.count({ where: { id: { in: ids } } });
  const leftApps = await prisma.application.count({ where: { id: { in: appIds } } });
  check("cleanup removed all test rows", leftJobs === 0 && leftApps === 0);
}

try {
  await run();
} catch (e) {
  check("script error", false, (e as Error).message);
  console.log(serverLog.split("\n").slice(-15).join("\n"));
} finally {
  server.kill();
  await cleanup().catch((e) => check("cleanup error", false, (e as Error).message));
  await disconnectPrisma();
  rmSync(storage, { recursive: true, force: true });
  const failed = results.filter((r) => !r[1]);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}
