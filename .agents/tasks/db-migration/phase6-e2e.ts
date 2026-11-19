// Phase 6 end-to-end test against the BUILT server and the real remote DB.
// Run (after `npm run build`): npx tsx .agents/tasks/db-migration/phase6-e2e.ts
// Admin: throwaway credentials, passed only in the child server's env. Never prints secrets.
// Rows are tagged E2E-TEST- / e2e-test- and deleted by exact id at the end. Files live in a temp dir removed by exact path.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash, createHmac } from "node:crypto";

const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, info = "") => {
  results.push([name, ok, info]);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? " - " + info : ""}`);
};
const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tag = `e2e-test-${randomBytes(3).toString("hex")}`;
const TAG = tag.toUpperCase().replace("E2E-TEST", "E2E-TEST");

const storage = mkdtempSync(join(tmpdir(), "sap-p6-"));
const ids = {
  jobs: [] as string[],
  apps: [] as string[],
  packages: [] as string[],
  sessions: [] as string[],
  links: [] as string[],
  products: [] as string[],
  overrides: [] as string[],
};

let defaultsBeforeN = -1;
const minimalPdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n", "latin1");

async function main() {
  const { prisma } = await import("../../../src/server/database/prisma");
  const { getEnvVar } = await import("../../../src/server/config/env");
  const port = 20000 + Math.floor(Math.random() * 3000);
  const B = `http://127.0.0.1:${port}`;
  const email = `e2e-admin-${randomBytes(3).toString("hex")}@example.test`;
  const pass = randomBytes(12).toString("hex");
  defaultsBeforeN = await prisma.paymentLink.count();
  const child: ChildProcess = spawn(process.execPath, [join(process.cwd(), ".output/server/index.mjs")], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      CODE_STORAGE_PATH: storage,
      SUPER_ADMIN_EMAIL: email,
      SUPER_ADMIN_PASS: pass,
      ADMIN_AUTH_SECRET: randomBytes(24).toString("hex"),
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: "1",
      SMTP_USER: "",
      SMTP_PASS: "",
    } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.resume();
  child.stderr?.resume();
  try {
    let up = false;
    for (let i = 0; i < 80 && !up; i++) {
      try { await fetch(`${B}/api/health`); up = true; } catch { await sleep(500); }
    }
    if (!up) throw new Error("server did not start");
    let cookie = "";
    const api = (path: string, init: RequestInit = {}, auth = true) =>
      fetch(`${B}${path}`, { ...init, headers: { ...(init.headers || {}), ...(auth && cookie ? { cookie } : {}), origin: B } });
    const jsonInit = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    // ---- A. every /api/admin/* and /api/careers/admin/* returns 401 without a session
    const adminRoutes: [string, string][] = [
      ["GET", "/api/admin/products"], ["POST", "/api/admin/products"], ["DELETE", "/api/admin/products/x"],
      ["GET", "/api/admin/pricing"], ["POST", "/api/admin/pricing"], ["DELETE", "/api/admin/pricing/x"],
      ["GET", "/api/admin/sessions"], ["GET", "/api/admin/orders"],
      ["GET", "/api/admin/payment-links"], ["POST", "/api/admin/payment-links"], ["DELETE", "/api/admin/payment-links/x"],
      ["POST", "/api/admin/upload"], ["GET", "/api/admin/files"], ["DELETE", "/api/admin/files/x"],
      ["GET", "/api/careers/admin/jobs"], ["POST", "/api/careers/admin/jobs"], ["GET", "/api/careers/admin/applications"],
      ["GET", "/api/careers/admin/applications/00000000-0000-4000-8000-000000000000/cv"],
    ];
    const bad: string[] = [];
    for (const [m, p] of adminRoutes) {
      const r = await api(p, { method: m }, false);
      if (r.status !== 401) bad.push(`${m} ${p}=${r.status}`);
    }
    check("all admin routes 401 without session", bad.length === 0, bad.join("; "));

    // ---- B. login
    const wrong = await api("/api/auth/login", jsonInit({ email, password: "wrong-pass-e2e" }), false);
    check("login wrong password 401", wrong.status === 401);
    const login = await api("/api/auth/login", jsonInit({ email, password: pass }), false);
    cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    check("admin login 200 + session cookie", login.status === 200 && !!cookie);
    const sess = (await (await api("/api/auth/session")).json()) as any;
    check("session authenticated", sess.authenticated === true);

    // ---- C. careers admin CRUD
    const jobBody = {
      title: `${TAG} QA Engineer ${randomBytes(2).toString("hex")}`, department: "Engineering", location: "Pune", jobType: "Full-time",
      workMode: "Hybrid", experience: "1-3 years", summary: "E2E test job summary text.", description: "E2E test job description text.",
      responsibilities: ["Test things"], requirements: ["Be a test"], skills: ["testing"], benefits: [], openings: 1,
    };
    const cr = await api("/api/careers/admin/jobs", jsonInit(jobBody));
    const crj = (await cr.json()) as any;
    const job = crj.job;
    if (job?.id) ids.jobs.push(job.id);
    check("admin create job 201 (draft, slug)", cr.status === 201 && !!job?.slug && job.status === "draft", job?.slug);
    const pubDraft = await api(`/api/careers/jobs/${job.id}`, {}, false);
    check("draft job not public (404)", pubDraft.status === 404);
    const upd = await api(`/api/careers/admin/jobs/${job.id}`, jsonInit({ ...jobBody, openings: 2 }, "PUT"));
    check("admin update job", upd.status === 200 && ((await upd.json()) as any).job.openings === 2);
    const pub = await api(`/api/careers/admin/jobs/${job.id}/publish`, jsonInit({ published: true }));
    check("admin publish job", pub.status === 200 && ((await pub.json()) as any).job.status === "published");
    const adminList = (await (await api("/api/careers/admin/jobs")).json()) as any;
    check("admin job list has applicantCount", adminList.jobs.some((j: any) => j.id === job.id && j.applicantCount === 0));

    // ---- D. public careers list/detail/apply
    const list = (await (await api("/api/careers/jobs", {}, false)).json()) as any;
    check("public list includes job", list.jobs.some((j: any) => j.id === job.id));
    const d1 = await api(`/api/careers/jobs/${job.slug}`, {}, false);
    const d1j = (await d1.json()) as any;
    check("public detail by slug", d1.status === 200 && d1j.job.id === job.id && d1j.open === true);
    check("public detail by id", (await api(`/api/careers/jobs/${job.id}`, {}, false)).status === 200);
    const form = (jobId: string, file?: File) => {
      const fd = new FormData();
      const f: Record<string, string> = {
        jobId, fullName: `${TAG} Applicant`, email: "e2e-applicant@example.test", phone: "+91 9999999999", currentLocation: "Pune",
        totalExperience: "2", currentCompanyRole: "E2E Co / Tester", noticePeriod: "30 days", expectedCtc: "5 LPA", coverNote: "E2E-TEST cover note",
      };
      for (const [k, v] of Object.entries(f)) fd.set(k, v);
      if (file) fd.set("cv", file);
      return fd;
    };
    const noCv = await api("/api/careers/apply", { method: "POST", body: form(job.id) }, false);
    check("apply without CV 400", noCv.status === 400);
    const badCv = await api("/api/careers/apply", { method: "POST", body: form(job.id, new File([Buffer.from("not a pdf")], "e2e.pdf", { type: "application/pdf" })) }, false);
    check("apply with fake PDF rejected (4xx)", badCv.status >= 400 && badCv.status < 500, String(badCv.status));
    const ap = await api("/api/careers/apply", { method: "POST", body: form(job.id, new File([minimalPdf], "E2E-TEST-cv.pdf", { type: "application/pdf" })) }, false);
    const apj = (await ap.json()) as any;
    if (apj.applicationId) ids.apps.push(apj.applicationId);
    check("apply 201 with applicationId", ap.status === 201 && apj.success === true && !!apj.applicationId);
    const dup = await api("/api/careers/apply", { method: "POST", body: form(job.id, new File([minimalPdf], "E2E-TEST-cv.pdf", { type: "application/pdf" })) }, false);
    check("duplicate application 409", dup.status === 409);
    const row = apj.applicationId ? await prisma.application.findUnique({ where: { id: apj.applicationId } }) : null;
    const cvCol = row ? JSON.stringify(row) : "";
    check("CV stored on disk, DB holds relative name", !!row && readdirSync(join(storage, "careers")).length >= 1 && !cvCol.includes(storage.replace(/\\/g, "\\\\")));

    // ---- E. applicants + CV download
    const apps = (await (await api(`/api/careers/admin/applications?jobId=${job.id}`)).json()) as any;
    check("admin applications list", apps.applications.length === 1 && apps.applications[0].id === apj.applicationId);
    const cv = await api(`/api/careers/admin/applications/${apj.applicationId}/cv`);
    const cvBytes = Buffer.from(await cv.arrayBuffer());
    check("CV download bytes identical", cv.status === 200 && sha(cvBytes) === sha(minimalPdf) && /attachment/.test(cv.headers.get("content-disposition") || ""));
    const st = await api(`/api/careers/admin/applications/${apj.applicationId}`, jsonInit({ status: "shortlisted" }, "PATCH"));
    check("application status PATCH", st.status === 200 && ((await st.json()) as any).application.status === "shortlisted");
    check("application bad status 400", (await api(`/api/careers/admin/applications/${apj.applicationId}`, jsonInit({ status: "bogus" }, "PATCH"))).status === 400);
    const adminCount = (await (await api("/api/careers/admin/jobs")).json()) as any;
    check("applicantCount increments", adminCount.jobs.find((j: any) => j.id === job.id)?.applicantCount === 1);

    // ---- F. products / pricing / payment links CRUD
    const prodId = tag;
    const pc = await api("/api/admin/products", jsonInit({ id: prodId, name: `${TAG} Product`, heroDesc: "E2E hero description", tagline: "t" }));
    const pcj = (await pc.json()) as any;
    if (pcj.product?.id) ids.products.push(pcj.product.id);
    check("create product 201", pc.status === 201 && pcj.product?.id === prodId);
    const pl = (await (await api("/api/products", {}, false)).json()) as any;
    check("public product list includes it", pl.customProducts.some((p: any) => p.id === prodId));
    const pr = await api("/api/admin/pricing", jsonInit({ productId: prodId, fixedPrice: 1234, originalPrice: 5000, discountPercentage: 75 }));
    const prj = (await pr.json()) as any;
    ids.overrides.push(prodId);
    check("pricing override saved", pr.status === 200 && prj.override?.fixedPrice === 1234 && prj.pricingOverrides[prodId]?.fixedPrice === 1234);
    const pubPricing = (await (await api("/api/pricing", {}, false)).json()) as any;
    check("public pricing shows override", pubPricing.pricingOverrides?.[prodId]?.fixedPrice === 1234);
    const lc = await api("/api/admin/payment-links", jsonInit({ productId: prodId, productName: `${TAG} Product`, amount: 321, clientName: `${TAG} Client`, validityDays: 2 }));
    const lcj = (await lc.json()) as any;
    if (lcj.link?.id) ids.links.push(lcj.link.id);
    check("create payment link 201", lc.status === 201 && lcj.link?.amount === 321 && !!lcj.link?.id);
    const ll = (await (await api("/api/admin/payment-links")).json()) as any;
    check("admin links list includes it", ll.links.some((l: any) => l.id === lcj.link.id));
    const pli = await api(`/api/payment-link/${lcj.link.id}`, {}, false);
    check("public payment-link info 200", pli.status === 200 && ((await pli.json()) as any).link.id === lcj.link.id);
    const dl = await api(`/api/admin/payment-links/${lcj.link.id}`, { method: "DELETE" });
    // getLinkById also resolves by productId (original behaviour), so verify via DB + admin list instead of the public 404.
    const llAfter = (await (await api("/api/admin/payment-links")).json()) as any;
    check(
      "delete payment link",
      dl.status === 200 && !llAfter.links.some((l: any) => l.id === lcj.link.id) && (await prisma.paymentLink.count({ where: { id: lcj.link.id } })) === 0,
    );
    const dpr = await api(`/api/admin/pricing/${prodId}`, { method: "DELETE" });
    check("reset pricing override", dpr.status === 200 && !((await dpr.json()) as any).pricingOverrides[prodId]);
    const dpd = await api(`/api/admin/products/${prodId}`, { method: "DELETE" });
    check("delete product", dpd.status === 200);

    // ---- G. upload ZIP, package-info, HEAD + GET streamed
    const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), randomBytes(2 * 1024 * 1024 + 77)]);
    const fd = new FormData();
    fd.set("file", new File([zip], `${TAG}-pkg.zip`, { type: "application/zip" }));
    fd.set("productId", prodId);
    fd.set("productName", `${TAG} Package`);
    fd.set("version", "v0.0.1");
    const upr = await api("/api/admin/upload", { method: "POST", body: fd });
    const upj = (await upr.json()) as any;
    if (upj.package?.token) ids.packages.push(upj.package.token);
    if (upj.initialSessionToken) ids.sessions.push(upj.initialSessionToken);
    check("ZIP upload 200", upr.status === 200 && upj.success === true && !!upj.initialSessionToken);
    const fl = (await (await api("/api/admin/files")).json()) as any;
    check("files list includes package", fl.files.some((f: any) => f.token === upj.package.token));
    check("package file on disk, relative name in DB", existsSync(join(storage, upj.package.storageFileName)) && !/[\\/]/.test(upj.package.storageFileName));
    const info = (await (await api(`/api/package-info/${upj.initialSessionToken}`, {}, false)).json()) as any;
    check("package-info", info.success && info.isExpired === false && info.package.fileName === upj.package.fileName);
    const dlUrl = `/api/download/${upj.initialSessionToken}`;
    const head = await api(dlUrl, { method: "HEAD" }, false);
    check("HEAD: 200, Content-Length matches, no body", head.status === 200 && head.headers.get("content-length") === String(zip.length) && (await head.arrayBuffer()).byteLength === 0);
    const get = await api(dlUrl, {}, false);
    const gotZip = Buffer.from(await get.arrayBuffer());
    check("GET streamed bytes match (SHA-256)", get.status === 200 && sha(gotZip) === sha(zip) && get.headers.get("content-type") === "application/zip");
    const afterSess = await prisma.downloadSession.findUnique({ where: { sessionToken: upj.initialSessionToken } });
    check("download counted exactly once", afterSess?.downloadCount === 1);

    // ---- H. payment/complete + webhook
    const cust = { customerName: `${TAG} Buyer`, customerEmail: "e2e-buyer@example.test", customerPhone: "9999999999", customerAddress: `${TAG} address` };
    const pay = (extra: Record<string, unknown>) => api("/api/payment/complete", jsonInit({ productId: prodId, ...cust, ...extra }), false);
    const sBefore = await prisma.downloadSession.count({ where: { productId: prodId } });
    check("complete: manual_test rejected", (await pay({ paymentId: "manual_test" })).status === 400);
    const fakePay = `pay_E2E${randomBytes(5).toString("hex")}`;
    const rFake = await pay({ paymentId: fakePay });
    check("complete: nonexistent payment rejected (402/502)", rFake.status === 402 || rFake.status === 502, String(rFake.status));
    check("complete: invalid signature rejected 400", (await pay({ paymentId: fakePay, orderId: "order_E2E123456", signature: "deadbeef" })).status === 400);
    const keySecret = getEnvVar("RAZORPAY_KEY_SECRET");
    if (keySecret) {
      // Validly formed HMAC for order|payment, but the payment does not exist at Razorpay -> still rejected.
      const goodSig = createHmac("sha256", keySecret).update(`order_E2E123456|${fakePay}`).digest("hex");
      const rGood = await pay({ paymentId: fakePay, orderId: "order_E2E123456", signature: goodSig });
      check("complete: valid HMAC but unknown payment still rejected (no session)", rGood.status === 402 || rGood.status === 502, String(rGood.status));
    }
    const sAfter = await prisma.downloadSession.count({ where: { productId: prodId } });
    const pRows = await prisma.payment.count({ where: { razorpayPaymentId: fakePay } });
    check("complete: rejections created no payment row, no new session", pRows === 0 && sAfter === sBefore);

    const hook = JSON.stringify({ event: "e2e.noop", payload: {} });
    const w1 = await fetch(`${B}/api/razorpay-webhook`, { method: "POST", body: hook });
    check("webhook unsigned rejected (400/503)", w1.status === 400 || w1.status === 503, String(w1.status));
    const w2 = await fetch(`${B}/api/razorpay-webhook`, { method: "POST", headers: { "x-razorpay-signature": "deadbeef" }, body: hook });
    check("webhook wrong signature rejected", w2.status === 400 || w2.status === 503, String(w2.status));
    const whSecret = getEnvVar("RAZORPAY_WEBHOOK_SECRET") || keySecret;
    if (whSecret) {
      const sig = createHmac("sha256", whSecret).update(hook).digest("hex");
      const w3 = await fetch(`${B}/api/razorpay-webhook`, { method: "POST", headers: { "x-razorpay-signature": sig }, body: hook });
      check("webhook validly signed accepted", w3.status === 200, String(w3.status));
    } else {
      check("webhook validly signed accepted (SKIPPED: no webhook/key secret configured)", true, "skipped");
    }

    // ---- I. frontend SSR
    const page = async (p: string, init: RequestInit = {}) => fetch(`${B}${p}`, { redirect: "manual", ...init });
    for (const p of ["/", "/careers", `/careers/${job.slug}`, "/products", "/admin-login"]) {
      const r = await page(p);
      const t = await r.text();
      check(`SSR ${p} 200`, r.status === 200 && /<html/i.test(t) && t.length > 500, String(r.status));
      if (p === `/careers/${job.slug}`) check("SSR job page contains job title", t.includes(job.title.slice(0, 20)));
    }
    const ar = await page("/admin");
    const loc = ar.headers.get("location") || "";
    check("/admin without session redirects to /admin-login", ar.status >= 300 && ar.status < 400 && loc.includes("/admin-login"), `${ar.status} ${loc.split("?")[0]}`);
    const ar2 = await page("/admin", { headers: { cookie } });
    check("/admin with session 200", ar2.status === 200);

    // ---- J. delete job via API (exact id), cascade effect on application
    const dj = await api(`/api/careers/admin/jobs/${job.id}`, { method: "DELETE" });
    check("admin delete job", dj.status === 200);
    const orphan = await prisma.application.findUnique({ where: { id: apj.applicationId } });
    check("application survives job delete with jobId null", !!orphan && orphan.jobId === null);
    const delPkg = await api(`/api/admin/files/${upj.package.token}`, { method: "DELETE" });
    check("delete package via API", delPkg.status === 200);
    check("package file removed from disk", !existsSync(join(storage, upj.package.storageFileName)));
    void writeFileSync;
  } finally {
    child.kill();
    ids.links.push(tag); // a storefront link is auto-created for the custom product id; remove it by exact id
    // ---- cleanup by exact id
    const log: string[] = [];
    try {
      const { prisma } = await import("../../../src/server/database/prisma");
      if (ids.sessions.length || ids.packages.length) {
        const sessionTokens = [...ids.sessions, ...ids.packages];
        log.push(`sessions:${(await prisma.downloadSession.deleteMany({ where: { sessionToken: { in: sessionTokens } } })).count}`);
      }
      log.push(`packages:${(await prisma.codePackage.deleteMany({ where: { token: { in: ids.packages } } })).count}`);
      log.push(`applications:${(await prisma.application.deleteMany({ where: { id: { in: ids.apps } } })).count}`);
      log.push(`jobs:${(await prisma.job.deleteMany({ where: { id: { in: ids.jobs } } })).count}`);
      log.push(`links:${(await prisma.paymentLink.deleteMany({ where: { id: { in: ids.links } } })).count}`);
      log.push(`products:${(await prisma.customProduct.deleteMany({ where: { id: { in: ids.products } } })).count}`);
      log.push(`overrides:${(await prisma.productPriceOverride.deleteMany({ where: { productId: { in: ids.overrides } } })).count}`);
      const left = {
        jobs: await prisma.job.count({ where: { id: { in: ids.jobs } } }),
        apps: await prisma.application.count({ where: { id: { in: ids.apps } } }),
        pk: await prisma.codePackage.count({ where: { token: { in: ids.packages } } }),
        ses: await prisma.downloadSession.count({ where: { productId: tag } }),
        prod: await prisma.customProduct.count({ where: { id: { in: ids.products } } }),
        ov: await prisma.productPriceOverride.count({ where: { productId: { in: ids.overrides } } }),
        pay: await prisma.payment.count({ where: { razorpayPaymentId: { startsWith: "pay_E2E" } } }),
        link: await prisma.paymentLink.count({ where: { id: { in: ids.links } } }),
      };
      check("cleanup: zero tagged rows left", Object.values(left).every((n) => n === 0), JSON.stringify(left));
      await prisma.$disconnect();
    } catch (e) {
      check("cleanup ran", false, (e as Error).message.slice(0, 120));
    }
    console.log("cleanup deleted:", log.join(" "));
    try {
      const { prisma } = await import("../../../src/server/database/prisma");
      console.log(`payment_links rows before/after: ${defaultsBeforeN}/${await prisma.paymentLink.count()}`);
    } catch { /* ignore */ }
    rmSync(storage, { recursive: true, force: true });
    check("temp storage removed", !existsSync(storage));
  }
  const failed = results.filter((r) => !r[1]);
  console.log(`\n${results.length - failed.length}/${results.length} PASS`);
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => {
  console.error("FATAL", (e as Error).message);
  rmSync(storage, { recursive: true, force: true });
  process.exit(2);
});

