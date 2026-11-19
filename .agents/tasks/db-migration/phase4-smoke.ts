// Phase 4 smoke test. Run: npx tsx .agents/tasks/db-migration/phase4-smoke.ts  (after npm run build)
// Part A: built server (real cwd/.env, throwaway admin creds, temp storage): upload, files, sessions,
//         package-info, streamed GET/HEAD download, payment/complete rejection paths.
// Part B: built server started from a temp cwd without Razorpay env: fail-closed checks + webhook.
// Part C: in-process payment service with an injected Razorpay fetcher (remote DB, temp storage).
// All rows use the 'e2e-test-' product prefix / PAY-E2E ids and are deleted by exact id. Never prints secrets.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from "node:fs";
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

const storage = mkdtempSync(join(tmpdir(), "sap-p4-"));
const storage2 = mkdtempSync(join(tmpdir(), "sap-p4b-"));
const cwd2 = mkdtempSync(join(tmpdir(), "sap-p4c-"));
process.env.CODE_STORAGE_PATH = storage;

const prodId = `e2e-test-${randomBytes(3).toString("hex")}`;
const packageTokens: string[] = [];
const sessionTokens: string[] = [];
const paymentIds: string[] = [];
const linkIds: string[] = [];

function startServer(port: number, env: Record<string, string>, cwd?: string): ChildProcess {
  const child = spawn(process.execPath, [join(process.cwd(), ".output/server/index.mjs")], {
    cwd,
    env: { ...(cwd ? {} : process.env), ...env, PORT: String(port), NODE_ENV: "production" } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.resume();
  child.stderr?.resume();
  return child;
}
async function waitReady(base: string) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.status < 600) return;
    } catch {
      /* not up */
    }
    await sleep(500);
  }
  throw new Error("server did not start");
}

async function main() {
  const { prisma, disconnectPrisma } = await import("../../../src/server/database/prisma");
  const { getEnvVar } = await import("../../../src/server/config/env");
  const port1 = 19000 + Math.floor(Math.random() * 500);
  const port2 = port1 + 500;
  const B1 = `http://127.0.0.1:${port1}`;
  const B2 = `http://127.0.0.1:${port2}`;
  const email = `e2e-admin-${randomBytes(3).toString("hex")}@example.test`;
  const pass = randomBytes(12).toString("hex");
  const s1 = startServer(port1, {
    CODE_STORAGE_PATH: storage,
    SUPER_ADMIN_EMAIL: email,
    SUPER_ADMIN_PASS: pass,
    ADMIN_AUTH_SECRET: randomBytes(24).toString("hex"),
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "1",
  });
  const webhookSecret = randomBytes(16).toString("hex");
  let s2: ChildProcess | undefined;
  try {
    await waitReady(B1);
    let cookie = "";
    const api = (path: string, init: RequestInit = {}, auth = true) =>
      fetch(`${B1}${path}`, { ...init, headers: { ...(init.headers || {}), ...(auth && cookie ? { cookie } : {}), origin: B1 } });
    const jsonInit = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    // ---- Part A
    for (const p of ["/api/admin/files", "/api/admin/sessions", "/api/admin/orders"]) {
      check(`A401 ${p}`, (await api(p, {}, false)).status === 401);
    }
    check("A401 upload", (await api("/api/admin/upload", { method: "POST" }, false)).status === 401);
    const login = await api("/api/auth/login", jsonInit({ email, password: pass }), false);
    cookie = (login.headers.get("set-cookie") || "").split(";")[0];
    check("login", login.status === 200 && !!cookie);

    const payload = randomBytes(5 * 1024 * 1024 + 123);
    const fd = new FormData();
    fd.set("file", new File([payload], "E2E test\"pkg.zip", { type: "application/zip" }));
    fd.set("productId", prodId);
    fd.set("productName", `E2E-TEST-${prodId}`);
    fd.set("version", "v9.9.9");
    const up = await api("/api/admin/upload", { method: "POST", body: fd });
    const upj = (await up.json()) as any;
    check("upload 200 + shape", up.status === 200 && upj.success === true && typeof upj.initialSessionToken === "string" && typeof upj.package?.token === "string");
    const pkg = upj.package;
    packageTokens.push(pkg.token);
    sessionTokens.push(upj.initialSessionToken);
    check(
      "package JSON shape",
      pkg.fileSizeBytes === payload.length && typeof pkg.fileSizeFormatted === "string" && pkg.downloadUrl === `/api/download/${pkg.token}` &&
        pkg.customerPageUrl === `/download/${pkg.token}` && typeof pkg.uploadedAt === "string" && pkg.downloadCount === 0,
    );
    check("storageFileName relative, no separators", !/[\\/]/.test(pkg.storageFileName) && existsSync(join(storage, pkg.storageFileName)), pkg.storageFileName);
    const dbPkg = await prisma.codePackage.findUnique({ where: { token: pkg.token } });
    check("DB row stores relative name only", !!dbPkg && dbPkg.storageFileName === pkg.storageFileName && !/[\\/]/.test(dbPkg.storageFileName));

    // traversal attempt through productId / file name
    const fd2 = new FormData();
    fd2.set("file", new File([Buffer.from("x")], "..\\..\\evil.zip"));
    fd2.set("productId", `../../e2e-test-trav-${randomBytes(2).toString("hex")}`);
    fd2.set("productName", "E2E-TEST-traversal");
    const up2 = await api("/api/admin/upload", { method: "POST", body: fd2 });
    const up2j = (await up2.json()) as any;
    if (up2j.package?.token) packageTokens.push(up2j.package.token);
    if (up2j.initialSessionToken) sessionTokens.push(up2j.initialSessionToken);
    check("traversal upload stays inside storage", up2.status === 200 && !/[\\/]/.test(up2j.package?.storageFileName || "/") && readdirSync(storage).includes(up2j.package.storageFileName));

    const files = (await (await api("/api/admin/files")).json()) as any;
    check("files list includes upload", files.success && files.files.some((f: any) => f.token === pkg.token));
    const sess = (await (await api("/api/admin/sessions")).json()) as any;
    const s0 = sess.sessions.find((s: any) => s.sessionToken === upj.initialSessionToken);
    check("sessions list shape", !!s0 && typeof s0.expiresAt === "number" && typeof s0.createdAt === "string" && s0.customerName === "Admin User" && s0.downloadCount === 0);

    const info = (await (await api(`/api/package-info/${upj.initialSessionToken}`, {}, false)).json()) as any;
    check("package-info", info.success && info.isExpired === false && info.package.fileName === pkg.fileName && info.package.downloadUrl === `/api/download/${upj.initialSessionToken}`);
    const mi = await api(`/api/package-info/${pkg.token}`, {}, false);
    const mij = (await mi.json()) as any;
    check("package-info with master token provisions session", mi.status === 200 && mij.package.sessionToken === pkg.token);
    sessionTokens.push(pkg.token);
    check("package-info unknown 404", (await api(`/api/package-info/${"0".repeat(32)}`, {}, false)).status === 404);

    const dl = `/api/download/${upj.initialSessionToken}`;
    const head = await api(dl, { method: "HEAD" }, false);
    const headBody = await head.arrayBuffer();
    check(
      "HEAD headers, no body",
      head.status === 200 && head.headers.get("content-length") === String(payload.length) && head.headers.get("content-type") === "application/zip" &&
        /^attachment; filename="/.test(head.headers.get("content-disposition") || "") && headBody.byteLength === 0,
    );
    check("Content-Disposition has no raw quote/newline", !/filename="[^"]*"[^;]*"/.test(head.headers.get("content-disposition") || "") && !/[\r\n]/.test(head.headers.get("content-disposition") || ""));
    const afterHead = await prisma.downloadSession.findUnique({ where: { sessionToken: upj.initialSessionToken } });
    check("HEAD does not count a download", afterHead?.downloadCount === 0);
    const get = await api(dl, {}, false);
    const got = Buffer.from(await get.arrayBuffer());
    check("GET streams identical bytes", get.status === 200 && got.length === payload.length && sha(got) === sha(payload) && get.headers.get("content-length") === String(payload.length));
    // 3 concurrent downloads
    const conc = await Promise.all([0, 1, 2].map(async () => { const r = await api(dl, {}, false); await r.arrayBuffer(); return r.status; }));
    const afterGets = await prisma.downloadSession.findUnique({ where: { sessionToken: upj.initialSessionToken } });
    const afterPkg = await prisma.codePackage.findUnique({ where: { token: pkg.token } });
    check("atomic download counts (4 GETs)", afterGets?.downloadCount === 4 && afterPkg?.downloadCount === 4, `${afterGets?.downloadCount}/${afterPkg?.downloadCount} statuses=${conc.join(",")}`);
    check("download unknown token 404", (await api(`/api/download/${"1".repeat(32)}`, {}, false)).status === 404);
    // expire the session (exact id) and expect 410
    await prisma.downloadSession.update({ where: { sessionToken: upj.initialSessionToken }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const exp = await api(dl, {}, false);
    check("expired session 410", exp.status === 410 && exp.headers.get("x-download-expired") === "true");

    // payment/complete rejection paths
    const cust = { customerName: "E2E-TEST Buyer", customerEmail: "e2e-buyer@example.test", customerPhone: "9999999999", customerAddress: "E2E-TEST address" };
    const pay = (extra: Record<string, unknown>) => api("/api/payment/complete", jsonInit({ productId: prodId, ...cust, ...extra }), false);
    const sessionsBefore = await prisma.downloadSession.count({ where: { productId: prodId } });
    check("complete: missing customer fields 400", (await api("/api/payment/complete", jsonInit({ paymentId: "pay_ABCDEF123456" }), false)).status === 400);
    check("complete: no paymentId (old manual_test) 400", (await pay({})).status === 400);
    check("complete: manual_test 400", (await pay({ paymentId: "manual_test" })).status === 400);
    const fakePay = `pay_E2E${randomBytes(5).toString("hex")}`;
    const rFake = await pay({ paymentId: fakePay });
    check("complete: nonexistent payment rejected (402, or 502 if Razorpay unreachable)", rFake.status === 402 || rFake.status === 502, String(rFake.status));
    const rSig = await pay({ paymentId: fakePay, orderId: "order_E2E123456", signature: "deadbeef" });
    check("complete: bad signature 400", rSig.status === 400);
    const rSig2 = await pay({ paymentId: fakePay, signature: "deadbeef" });
    check("complete: signature without order 400", rSig2.status === 400);
    const sessionsAfter = await prisma.downloadSession.count({ where: { productId: prodId } });
    const payRows = await prisma.payment.count({ where: { razorpayPaymentId: fakePay } });
    check("complete: rejected requests created no session/payment", sessionsAfter === sessionsBefore && payRows === 0);

    // ---- Part B: no Razorpay env, production, temp cwd (no .env there)
    s2 = startServer(
      port2,
      {
        DATABASE_URL: getEnvVar("DATABASE_URL"),
        CODE_STORAGE_PATH: storage2,
        SUPER_ADMIN_EMAIL: email,
        SUPER_ADMIN_PASS: pass,
        ADMIN_AUTH_SECRET: randomBytes(24).toString("hex"),
        PATH: process.env.PATH || "",
      },
      cwd2,
    );
    await waitReady(B2);
    const r503 = await fetch(`${B2}/api/payment/complete`, { method: "POST", headers: { "content-type": "application/json", origin: B2 }, body: JSON.stringify({ paymentId: "pay_ABCDEF123456", productId: prodId, ...cust }) });
    check("complete: fails closed (503) without Razorpay keys", r503.status === 503);
    const hookBody = JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: "pay_E2E" } } } });
    const w503 = await fetch(`${B2}/api/razorpay-webhook`, { method: "POST", body: hookBody });
    check("webhook: no secret in production -> 503", w503.status === 503);
    s2.kill();
    s2 = startServer(
      port2,
      { DATABASE_URL: getEnvVar("DATABASE_URL"), CODE_STORAGE_PATH: storage2, RAZORPAY_WEBHOOK_SECRET: webhookSecret, PATH: process.env.PATH || "" },
      cwd2,
    );
    await waitReady(B2);
    const wUnsigned = await fetch(`${B2}/api/razorpay-webhook`, { method: "POST", body: hookBody });
    check("webhook: unsigned rejected (400)", wUnsigned.status === 400);
    const wBad = await fetch(`${B2}/api/razorpay-webhook`, { method: "POST", body: hookBody, headers: { "x-razorpay-signature": "0".repeat(64) } });
    check("webhook: wrong signature rejected (400)", wBad.status === 400);
    const sig = createHmac("sha256", webhookSecret).update(hookBody).digest("hex");
    const wOk = await fetch(`${B2}/api/razorpay-webhook`, { method: "POST", body: hookBody, headers: { "x-razorpay-signature": sig } });
    check("webhook: valid signature accepted (200)", wOk.status === 200);
    // server 1 (real .env, has webhook secret): unsigned rejected
    const w1 = await fetch(`${B1}/api/razorpay-webhook`, { method: "POST", body: hookBody });
    check("webhook (configured server): unsigned rejected", w1.status === 400);

    // ---- Part C: payment service, injected Razorpay fetcher
    const { createLink } = await import("../../../src/server/modules/payments/paymentLinks.repository");
    const { completePayment } = await import("../../../src/server/modules/payments/payments.service");
    const link = await createLink({ productId: prodId, productName: `E2E-TEST-${prodId}`, amount: 1999, notes: "E2E-TEST" });
    linkIds.push(link.id);
    const mkPay = (id: string, over: Record<string, unknown> = {}) => async () => ({
      id, status: "captured", amount: 199900, currency: "INR", order_id: null, notes: { link_id: link.id }, ...over,
    });
    const base = { productId: prodId, productName: `E2E-TEST-${prodId}`, linkId: link.id, ...cust };
    const newId = () => {
      const id = `pay_E2E${randomBytes(5).toString("hex")}`;
      paymentIds.push(id);
      return id;
    };
    const wrongAmt = newId();
    const r1 = await completePayment({ ...base, paymentId: wrongAmt }, mkPay(wrongAmt, { amount: 100 }) as any);
    check("svc: amount mismatch rejected 402", !r1.ok && r1.status === 402);
    const notCaptured = newId();
    const r2 = await completePayment({ ...base, paymentId: notCaptured }, mkPay(notCaptured, { status: "created" }) as any);
    check("svc: unpaid status rejected 402", !r2.ok && r2.status === 402);
    const wrongCur = newId();
    const r2b = await completePayment({ ...base, paymentId: wrongCur }, mkPay(wrongCur, { currency: "USD" }) as any);
    check("svc: wrong currency rejected 402", !r2b.ok && r2b.status === 402);
    const wrongLink = newId();
    const r2c = await completePayment({ ...base, paymentId: wrongLink }, mkPay(wrongLink, { notes: { link_id: "PAY-OTHER" } }) as any);
    check("svc: payment for another link rejected 402", !r2c.ok && r2c.status === 402);
    const mismatchId = newId();
    const r2d = await completePayment({ ...base, paymentId: mismatchId }, (async () => ({ id: "pay_SOMEOTHER12345", status: "captured", amount: 199900, currency: "INR" })) as any);
    check("svc: fetched id mismatch rejected 402", !r2d.ok && r2d.status === 402);
    const gone = newId();
    const r2e = await completePayment({ ...base, paymentId: gone }, (async () => null) as any);
    check("svc: unknown payment (null) rejected 402", !r2e.ok && r2e.status === 402);
    const boom = newId();
    const r2f = await completePayment({ ...base, paymentId: boom }, (async () => { throw new Error("net"); }) as any);
    check("svc: provider failure 502", !r2f.ok && r2f.status === 502);
    const noneBefore = await prisma.payment.count({ where: { razorpayPaymentId: { in: [wrongAmt, notCaptured, wrongCur, wrongLink, mismatchId, gone, boom] } } });
    check("svc: rejections wrote no payment rows", noneBefore === 0);

    const good = newId();
    const ok1 = await completePayment({ ...base, paymentId: good }, mkPay(good) as any);
    check("svc: valid payment creates session", ok1.ok && ok1.replay === false && ok1.session.paymentId === good && ok1.session.amount === 1999);
    if (ok1.ok) sessionTokens.push(ok1.session.sessionToken);
    const pRow = await prisma.payment.findUnique({ where: { razorpayPaymentId: good } });
    const linkRow1 = await prisma.paymentLink.findUnique({ where: { id: link.id } });
    check("svc: payment row + counter incremented once", !!pRow && pRow.amount === 1999 && pRow.status === "captured" && linkRow1?.totalPaidCount === 1, `${linkRow1?.totalPaidCount}`);
    const pkgForProd = await prisma.codePackage.findMany({ where: { productId: prodId } });
    for (const p of pkgForProd) if (!packageTokens.includes(p.token)) packageTokens.push(p.token);
    const ok2 = await completePayment({ ...base, paymentId: good }, (async () => { throw new Error("must not call provider on replay"); }) as any);
    check("svc: replay returns same session, no recount", ok2.ok && ok2.replay === true && ok1.ok && ok2.session.sessionToken === ok1.session.sessionToken && (await prisma.paymentLink.findUnique({ where: { id: link.id } }))?.totalPaidCount === 1);
    const ok3 = await completePayment({ ...base, customerEmail: "other@example.test", paymentId: good }, mkPay(good) as any);
    check("svc: replay with another email rejected 409", !ok3.ok && ok3.status === 409);

    const race = newId();
    const raceRes = await Promise.all([0, 1, 2].map(() => completePayment({ ...base, paymentId: race }, mkPay(race) as any)));
    const raceSessions = await prisma.downloadSession.findMany({ where: { paymentId: race }, select: { sessionToken: true } });
    for (const s of raceSessions) sessionTokens.push(s.sessionToken);
    const tokensSeen = new Set(raceRes.map((r) => (r.ok ? r.session.sessionToken : "x")));
    check("svc: concurrent same payment -> one session, one payment row", raceRes.every((r) => r.ok) && raceSessions.length === 1 && tokensSeen.size === 1);
    check("svc: concurrent -> counter incremented once more only", (await prisma.paymentLink.findUnique({ where: { id: link.id } }))?.totalPaidCount === 2);

    // HMAC branch (secret read from env, never printed)
    const secret = getEnvVar("RAZORPAY_KEY_SECRET");
    const hm = newId();
    const orderId = `order_E2E${randomBytes(4).toString("hex")}`;
    const badHm = await completePayment({ ...base, paymentId: hm, orderId, signature: "00".repeat(32) }, mkPay(hm, { order_id: orderId }) as any);
    check("svc: bad HMAC rejected 400", !badHm.ok && badHm.status === 400);
    const goodSig = createHmac("sha256", secret).update(`${orderId}|${hm}`).digest("hex");
    const goodHm = await completePayment({ ...base, paymentId: hm, orderId, signature: goodSig }, mkPay(hm, { order_id: orderId }) as any);
    check("svc: valid HMAC + payment accepted", goodHm.ok === true);
    if (goodHm.ok) sessionTokens.push(goodHm.session.sessionToken);

    // downloading the fulfilled session through the real server
    if (ok1.ok) {
      const d = await fetch(`${B1}/api/download/${ok1.session.sessionToken}`);
      const buf = Buffer.from(await d.arrayBuffer());
      check("fulfilled session downloads the latest package bytes", d.status === 200 && sha(buf) === sha(payload));
    }
    // delete by exact token removes the file and cascades sessions
    const delTok = up2j.package?.token as string;
    const delRes = await api(`/api/admin/files/${delTok}`, { method: "DELETE" });
    const delj = (await delRes.json()) as any;
    check("delete package 200, file removed", delRes.status === 200 && delj.success === true && !readdirSync(storage).includes(up2j.package.storageFileName));
    check("delete unknown package 404", (await api(`/api/admin/files/${"2".repeat(32)}`, { method: "DELETE" })).status === 404);

    // ---- source checks
    const apiSrc = readFileSync("src/server/storageApi.ts", "utf-8");
    check("no readFileSync in download path", !/readFileSync/.test(apiSrc));
  } finally {
    s2?.kill();
    s1.kill();
    // cleanup by exact ids
    const { prisma: p2, disconnectPrisma: dc } = await import("../../../src/server/database/prisma");
    if (paymentIds.length) await p2.payment.deleteMany({ where: { razorpayPaymentId: { in: paymentIds } } });
    if (sessionTokens.length) await p2.downloadSession.deleteMany({ where: { sessionToken: { in: sessionTokens } } });
    if (packageTokens.length) await p2.codePackage.deleteMany({ where: { token: { in: packageTokens } } });
    if (linkIds.length) await p2.paymentLink.deleteMany({ where: { id: { in: linkIds } } });
    const left =
      (await p2.codePackage.count({ where: { token: { in: packageTokens } } })) +
      (await p2.downloadSession.count({ where: { productId: prodId } })) +
      (await p2.payment.count({ where: { razorpayPaymentId: { in: paymentIds } } })) +
      (await p2.paymentLink.count({ where: { id: { in: linkIds } } }));
    check("cleanup left 0 test rows", left === 0, String(left));
    await dc();
    for (const d of [storage, storage2, cwd2]) rmSync(d, { recursive: true, force: true });
  }
  const failed = results.filter((r) => !r[1]);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch((e) => {
  console.error("smoke crashed:", e instanceof Error ? e.message : e);
  process.exit(2);
});
