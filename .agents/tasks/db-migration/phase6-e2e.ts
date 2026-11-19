// Phase 6 end-to-end test against the BUILT server and the real remote DB.
// Run (after `npm run build`): npx tsx .agents/tasks/db-migration/phase6-e2e.ts
// Admin: throwaway credentials, passed only in the child server's env. Never prints secrets.
// Rows are tagged E2E-TEST- / e2e-test- and deleted by exact id at the end. Files live in a temp dir removed by exact path.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";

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
  orders: [] as string[],
  payments: [] as string[],
};

// Loopback Razorpay mock (Orders + Payments APIs). The server under test is pointed at it with
// RAZORPAY_API_BASE; no real Razorpay call and no real payment is ever made.
const mock = {
  orders: [] as { body: any; auth: string }[],
  payments: new Map<string, Record<string, unknown>>(),
};
const mockServer = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const send = (code: number, obj: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    const url = req.url || "";
    if (req.method === "POST" && url === "/orders") {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      mock.orders.push({ body, auth: String(req.headers.authorization || "") });
      return send(200, { id: `order_E2E${randomBytes(6).toString("hex")}`, amount: body.amount, currency: body.currency, receipt: body.receipt, status: "created" });
    }
    const m = /^\/payments\/([^/?]+)/.exec(url);
    if (req.method === "GET" && m) {
      const pay = mock.payments.get(decodeURIComponent(m[1]));
      return pay ? send(200, pay) : send(404, { error: { description: "not found" } });
    }
    send(404, {});
  });
});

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
  await new Promise<void>((r) => mockServer.listen(0, "127.0.0.1", () => r()));
  const mockPort = (mockServer.address() as { port: number }).port;
  const child: ChildProcess = spawn(process.execPath, [join(process.cwd(), ".output/server/index.mjs")], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      RAZORPAY_API_BASE: `http://127.0.0.1:${mockPort}`,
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

    // ---- H. payment order + payment/complete (Razorpay is mocked on loopback; no real payment is made)
    const keySecret = getEnvVar("RAZORPAY_KEY_SECRET");
    const keyId = getEnvVar("RAZORPAY_KEY_ID");
    const sign = (orderId: string, payId: string) => createHmac("sha256", keySecret).update(`${orderId}|${payId}`).digest("hex");
    const rid = () => randomBytes(5).toString("hex");
    const mkLink = async (suffix: string, amount: number) => {
      const r = await api("/api/admin/payment-links", jsonInit({ productId: `${tag}${suffix}`, productName: `${TAG} Pay${suffix}`, amount, clientName: `${TAG} Client`, validityDays: 2 }));
      const j = (await r.json()) as any;
      if (j.link?.id) ids.links.push(j.link.id);
      return j.link as { id: string; productId: string; amount: number };
    };
    const linkA = await mkLink("-a", 777);
    const linkB = await mkLink("-b", 777); // same amount, different product: the reuse attack
    check("H: test links created", !!linkA?.id && !!linkB?.id && linkA.id !== linkB.id);
    const cust = { customerName: `${TAG} Buyer`, customerEmail: "e2e-buyer@example.test", customerPhone: "9999999999", customerAddress: `${TAG} address` };
    const complete = (extra: Record<string, unknown>) => api("/api/payment/complete", jsonInit({ ...cust, ...extra }), false);
    const newOrder = async (link: { id: string }, extra: Record<string, unknown> = {}) => {
      const r = await api("/api/payment/order", jsonInit({ linkId: link.id, ...extra }), false);
      const j = (await r.json()) as any;
      return { status: r.status, j };
    };
    const capture = (payId: string, orderId: string, over: Record<string, unknown> = {}) =>
      mock.payments.set(payId, { id: payId, status: "captured", amount: 77700, currency: "INR", order_id: orderId, ...over });
    const payRows = (payId: string) => prisma.payment.count({ where: { razorpayPaymentId: payId } });
    const sBefore = await prisma.downloadSession.count({ where: { productId: { in: [linkA.productId, linkB.productId] } } });

    // order creation: server price wins over a client-supplied amount
    const oA = await newOrder(linkA, { amount: 1, amountPaise: 100 });
    if (oA.j.orderId) ids.orders.push(oA.j.orderId);
    check("order: 200, amount = server price in paise (client amount ignored)", oA.status === 200 && oA.j.amount === 77700 && oA.j.currency === "INR" && /^order_/.test(oA.j.orderId), `${oA.status} ${oA.j.amount}`);
    check("order: keyId is the public key id and no secret is returned", oA.j.keyId === keyId && !JSON.stringify(oA.j).includes(keySecret));
    const reqA = mock.orders[mock.orders.length - 1];
    check("order: Razorpay request = server amount, INR, receipt <= 40, notes {link_id, product_id}, basic auth",
      reqA?.body.amount === 77700 && reqA.body.currency === "INR" && String(reqA.body.receipt).length <= 40 && reqA.body.notes?.link_id === linkA.id && reqA.body.notes?.product_id === linkA.productId && /^Basic /.test(reqA.auth),
      JSON.stringify({ r: String(reqA?.body.receipt).length }));
    const rowA = await prisma.paymentOrder.findUnique({ where: { razorpayOrderId: oA.j.orderId } });
    check("order: persisted created/INR/amountPaise/link/product", rowA?.status === "created" && rowA.amountPaise === 77700 && rowA.currency === "INR" && rowA.linkId === linkA.id && rowA.productId === linkA.productId && rowA.paidAt === null && rowA.razorpayPaymentId === null);
    const oB = await newOrder(linkB);
    if (oB.j.orderId) ids.orders.push(oB.j.orderId);
    check("order: second link order 200", oB.status === 200 && oB.j.amount === 77700);
    const oBad = await api("/api/payment/order", jsonInit({ linkId: 123 }), false);
    check("order: invalid input 400", oBad.status === 400);
    const oBadJson = await api("/api/payment/order", { method: "POST", headers: { "content-type": "application/json" }, body: "{nope" }, false);
    check("order: malformed JSON 400", oBadJson.status === 400);

    // complete: mandatory orderId + signature
    const pMiss = `pay_E2E${rid()}`;
    capture(pMiss, oA.j.orderId);
    const rNoSig = await complete({ paymentId: pMiss, orderId: oA.j.orderId, linkId: linkA.id });
    const rNoOrd = await complete({ paymentId: pMiss, signature: sign(oA.j.orderId, pMiss), linkId: linkA.id });
    const rNeither = await complete({ paymentId: pMiss, linkId: linkA.id });
    check("complete: missing signature / orderId / both rejected 400", rNoSig.status === 400 && rNoOrd.status === 400 && rNeither.status === 400, `${rNoSig.status}/${rNoOrd.status}/${rNeither.status}`);
    check("complete: missing-field message is clear", /order id and payment signature are required/i.test(((await rNoSig.json()) as any).error || ""));
    check("complete: manual_test rejected", (await complete({ paymentId: "manual_test", orderId: oA.j.orderId, signature: "x" })).status === 400);
    const rBadSig = await complete({ paymentId: pMiss, orderId: oA.j.orderId, signature: "deadbeef", linkId: linkA.id });
    check("complete: bad signature rejected 400", rBadSig.status === 400);
    const rWrongSecret = await complete({ paymentId: pMiss, orderId: oA.j.orderId, signature: createHmac("sha256", "not-the-secret").update(`${oA.j.orderId}|${pMiss}`).digest("hex"), linkId: linkA.id });
    check("complete: HMAC with wrong secret rejected 400", rWrongSecret.status === 400);

    // order never created by the server
    const fakeOrd = `order_E2E${rid()}`;
    const pUnk = `pay_E2E${rid()}`;
    capture(pUnk, fakeOrd);
    const rUnk = await complete({ paymentId: pUnk, orderId: fakeOrd, signature: sign(fakeOrd, pUnk), linkId: linkA.id });
    check("complete: validly signed but unknown order rejected 400", rUnk.status === 400);

    // order for link B cannot fulfil link A (same amount, same captured payment)
    const pX = `pay_E2E${rid()}`;
    capture(pX, oB.j.orderId);
    const rCross = await complete({ paymentId: pX, orderId: oB.j.orderId, signature: sign(oB.j.orderId, pX), linkId: linkA.id });
    check("complete: order of another link/product rejected (400)", rCross.status === 400, String(rCross.status));
    const rCross2 = await complete({ paymentId: pX, orderId: oB.j.orderId, signature: sign(oB.j.orderId, pX), productId: linkA.productId });
    check("complete: order of another product (productId only) rejected", rCross2.status === 400 || rCross2.status === 404, String(rCross2.status));
    check("complete: rejected cross-product attempt left order B unused", (await prisma.paymentOrder.findUnique({ where: { razorpayOrderId: oB.j.orderId } }))?.status === "created");

    // Razorpay-side checks
    const pOrd = `pay_E2E${rid()}`;
    capture(pOrd, `order_E2E${rid()}`); // payment belongs to a different order
    check("complete: payment.order_id differs from signed order rejected 400", (await complete({ paymentId: pOrd, orderId: oA.j.orderId, signature: sign(oA.j.orderId, pOrd), linkId: linkA.id })).status === 400);
    const pAmt = `pay_E2E${rid()}`;
    capture(pAmt, oA.j.orderId, { amount: 100 });
    check("complete: amount mismatch rejected 402", (await complete({ paymentId: pAmt, orderId: oA.j.orderId, signature: sign(oA.j.orderId, pAmt), linkId: linkA.id })).status === 402);
    const pCur = `pay_E2E${rid()}`;
    capture(pCur, oA.j.orderId, { currency: "USD" });
    check("complete: currency mismatch rejected 402", (await complete({ paymentId: pCur, orderId: oA.j.orderId, signature: sign(oA.j.orderId, pCur), linkId: linkA.id })).status === 402);
    const pCre = `pay_E2E${rid()}`;
    capture(pCre, oA.j.orderId, { status: "created" });
    check("complete: not captured rejected 402", (await complete({ paymentId: pCre, orderId: oA.j.orderId, signature: sign(oA.j.orderId, pCre), linkId: linkA.id })).status === 402);
    const pNf = `pay_E2E${rid()}`;
    check("complete: payment unknown to Razorpay rejected 402", (await complete({ paymentId: pNf, orderId: oA.j.orderId, signature: sign(oA.j.orderId, pNf), linkId: linkA.id })).status === 402);
    const sMid = await prisma.downloadSession.count({ where: { productId: { in: [linkA.productId, linkB.productId] } } });
    const rowsMid = (await Promise.all([pMiss, pUnk, pX, pOrd, pAmt, pCur, pCre, pNf].map(payRows))).reduce((a, b) => a + b, 0);
    check("complete: all rejections created no payment row and no session", rowsMid === 0 && sMid === sBefore);
    check("complete: order A still unused after rejections", (await prisma.paymentOrder.findUnique({ where: { razorpayOrderId: oA.j.orderId } }))?.status === "created");

    // success path
    const linkBefore = await prisma.paymentLink.findUnique({ where: { id: linkA.id } });
    const pOk = `pay_E2E${rid()}`;
    capture(pOk, oA.j.orderId);
    const okBody = { paymentId: pOk, orderId: oA.j.orderId, signature: sign(oA.j.orderId, pOk), linkId: linkA.id, productId: linkA.productId };
    const rOk = await complete(okBody);
    const okJ = (await rOk.json()) as any;
    if (okJ.token) ids.sessions.push(okJ.token);
    check("complete: correctly signed + captured payment succeeds (200, contract keys)", rOk.status === 200 && okJ.success === true && !!okJ.token && !!okJ.portalUrl && !!okJ.downloadUrl && typeof okJ.expiresAt === "number", `${rOk.status} ${Object.keys(okJ).join(",")}`);
    const oAfter = await prisma.paymentOrder.findUnique({ where: { razorpayOrderId: oA.j.orderId } });
    const payRow = await prisma.payment.findUnique({ where: { razorpayPaymentId: pOk } });
    const sesRow = okJ.token ? await prisma.downloadSession.findUnique({ where: { sessionToken: okJ.token } }) : null;
    const linkAfter = await prisma.paymentLink.findUnique({ where: { id: linkA.id } });
    if (sesRow?.packageToken) ids.packages.push(sesRow.packageToken);
    check("complete: order marked paid with payment id + paidAt", oAfter?.status === "paid" && oAfter.razorpayPaymentId === pOk && !!oAfter.paidAt);
    check("complete: payment row (order id, amount 777, session) and session row created", payRow?.orderId === oA.j.orderId && payRow.amount === 777 && payRow.sessionToken === okJ.token && sesRow?.paymentId === pOk && sesRow.amount === 777);
    check("complete: link totalPaidCount incremented once", (linkAfter?.totalPaidCount ?? -1) === (linkBefore?.totalPaidCount ?? -2) + 1);
    // replay / idempotency
    const rRep = await complete(okBody);
    const repJ = (await rRep.json()) as any;
    check("complete: replay (same payment, same email) returns the same session", rRep.status === 200 && repJ.token === okJ.token);
    check("complete: replay did not increment the counter", (await prisma.paymentLink.findUnique({ where: { id: linkA.id } }))?.totalPaidCount === linkAfter?.totalPaidCount);
    const rRepOther = await complete({ ...okBody, customerEmail: "someone-else@example.test" });
    check("complete: replay with a different email 409", rRepOther.status === 409);
    // reused order with a new payment id
    const pReuse = `pay_E2E${rid()}`;
    capture(pReuse, oA.j.orderId);
    const rReuse = await complete({ ...okBody, paymentId: pReuse, signature: sign(oA.j.orderId, pReuse) });
    check("complete: already-used order rejected 409 with a second payment id", rReuse.status === 409 && (await payRows(pReuse)) === 0, String(rReuse.status));

    // concurrent completes on one order: exactly one wins
    const oC = await newOrder(linkB);
    if (oC.j.orderId) ids.orders.push(oC.j.orderId);
    const pC1 = `pay_E2E${rid()}`;
    const pC2 = `pay_E2E${rid()}`;
    capture(pC1, oC.j.orderId);
    capture(pC2, oC.j.orderId);
    const race = await Promise.all(
      [pC1, pC2].map((pid) => complete({ paymentId: pid, orderId: oC.j.orderId, signature: sign(oC.j.orderId, pid), linkId: linkB.id, productId: linkB.productId })),
    );
    const raceJ = await Promise.all(race.map((r) => r.json() as Promise<any>));
    for (const j of raceJ) if (j.token) ids.sessions.push(j.token);
    const wins = race.filter((r) => r.status === 200).length;
    const cRows = (await payRows(pC1)) + (await payRows(pC2));
    check("complete: concurrent completes on one order -> one 200, one 409, one payment row", wins === 1 && race.filter((r) => r.status === 409).length === 1 && cRows === 1, race.map((r) => r.status).join("/"));
    for (const j of raceJ) {
      if (!j.token) continue;
      const s = await prisma.downloadSession.findUnique({ where: { sessionToken: j.token } });
      if (s?.packageToken) ids.packages.push(s.packageToken);
    }
    ids.payments.push(pOk, pC1, pC2);

    // per-IP throttle (own forwarded-for bucket)
    const throttled: number[] = [];
    for (let i = 0; i < 25; i++) {
      const r = await fetch(`${B}/api/payment/order`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.77" }, body: JSON.stringify({ linkId: 1 }) });
      throttled.push(r.status);
    }
    check("order: per-IP rate limit returns 429 after 20 requests", throttled.slice(0, 20).every((s) => s === 400) && throttled.slice(20).every((s) => s === 429), throttled.slice(18, 22).join(","));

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
    mockServer.close();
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
      log.push(`payments:${(await prisma.payment.deleteMany({ where: { razorpayPaymentId: { in: ids.payments } } })).count}`);
      log.push(`orders:${(await prisma.paymentOrder.deleteMany({ where: { razorpayOrderId: { in: ids.orders } } })).count}`);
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
        ord: await prisma.paymentOrder.count({ where: { razorpayOrderId: { in: ids.orders } } }),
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

