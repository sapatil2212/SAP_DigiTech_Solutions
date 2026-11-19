// Phase 3 smoke test against the built server. Run: npx tsx .agents/tasks/db-migration/phase3-smoke.ts
// Throwaway admin credentials (spawned server env only), temp storage dir, unreachable SMTP host.
// All created rows use the 'e2e-test-' / 'PAY-E2E-' prefix and are deleted by exact id. Never prints secrets.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { prisma, disconnectPrisma } from "../../../src/server/database/prisma";
import {
  seedDefaultPaymentLinks,
  incrementPaidCount,
} from "../../../src/server/modules/payments/paymentLinks.repository";

const PORT = 19000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const storage = mkdtempSync(join(tmpdir(), "sap-p3-"));
const email = `e2e-admin-${randomBytes(3).toString("hex")}@example.test`;
const pass = randomBytes(12).toString("hex");
const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, info = "") => {
  results.push([name, ok, info]);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? " - " + info : ""}`);
};

const pid = `e2e-test-${randomBytes(3).toString("hex")}`;
const linkIds: string[] = [];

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
      const r = await fetch(`${BASE}/api/health`);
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

async function run() {
  await waitReady();
  const defaults = ["briefvault", "primeinbox", "greviewpilot", "bookmytime", "whatsapp-crm", "nexaleadai", "aihospitalerp", "mediadocks"];

  for (const p of ["/api/admin/products", "/api/admin/pricing", "/api/admin/payment-links"]) {
    check(`401 without session ${p}`, (await api(p, {}, false)).status === 401);
  }
  const login = await api("/api/auth/login", jsonInit("POST", { email, password: pass }), false);
  cookie = (login.headers.get("set-cookie") || "").split(";")[0];
  check("login", login.status === 200 && !!cookie, String(login.status));

  // Seeding: startup seed + explicit re-run are idempotent
  const list1 = (await (await api("/api/admin/payment-links")).json()) as any;
  const before = list1.links.length;
  check("admin links list shape", list1.success === true && Array.isArray(list1.links));
  check("default links seeded", defaults.every((d) => list1.links.some((l: any) => l.id === d || l.productId === d)));
  await seedDefaultPaymentLinks();
  await seedDefaultPaymentLinks();
  const list2 = (await (await api("/api/admin/payment-links")).json()) as any;
  check("seed idempotent (count unchanged)", list2.links.length === before, `${before}->${list2.links.length}`);
  const l0 = list2.links[0];
  check(
    "link JSON types",
    typeof l0.amount === "number" && typeof l0.originalPrice === "number" && typeof l0.createdAt === "string" &&
      (l0.expiresAt === null || typeof l0.expiresAt === "number") && typeof l0.totalPaidCount === "number" && typeof l0.active === "boolean",
  );

  // Public reads
  const pub = (await (await api("/api/products", {}, false)).json()) as any;
  check("GET /api/products public", pub.success === true && Array.isArray(pub.customProducts) && typeof pub.pricingOverrides === "object");
  const pr = await api("/api/pricing", {}, false);
  const prj = (await pr.json()) as any;
  check("GET /api/pricing public", pr.status === 200 && prj.success === true && typeof prj.pricingOverrides === "object");

  // Product create
  check("create product missing fields 400", (await api("/api/admin/products", jsonInit("POST", { id: pid }))).status === 400);
  const cr = await api("/api/admin/products", jsonInit("POST", { id: pid, name: `E2E-TEST-Product ${pid}`, heroDesc: "E2E-TEST hero", features: [{ title: "F", desc: "D" }], faqs: [{ q: "q", a: "a" }] }));
  const crj = (await cr.json()) as any;
  check("create product 201", cr.status === 201 && crj.success && crj.product.id === pid && crj.product.isCustom === true);
  check(
    "product JSON shape",
    typeof crj.product.sourceCodeOffer.fixedPrice === "number" && Array.isArray(crj.product.techStack) && crj.product.features[0].title === "F" && typeof crj.product.createdAt === "string",
  );
  const afterCreate = (await (await api("/api/admin/payment-links")).json()) as any;
  const autoLink = afterCreate.links.find((l: any) => l.id === pid);
  check("auto storefront link created", !!autoLink && autoLink.clientName === "Public Storefront" && autoLink.isCustom === false && autoLink.amount === 1999);
  const cr2 = await api("/api/admin/products", jsonInit("POST", { id: pid, name: `E2E-TEST-Product ${pid} v2`, heroDesc: "E2E-TEST hero 2" }));
  check("re-save product (upsert) 201", cr2.status === 201);
  const pub2 = (await (await api("/api/products", {}, false)).json()) as any;
  const mine = pub2.customProducts.filter((p: any) => p.id === pid);
  check("upsert kept one row, updated name", mine.length === 1 && mine[0].name.endsWith("v2"));
  const autoLinks = (await (await api("/api/admin/payment-links")).json()) as any;
  check("auto link not duplicated", autoLinks.links.filter((l: any) => l.id === pid).length === 1);

  // Pricing
  check("pricing missing fields 400", (await api("/api/admin/pricing", jsonInit("POST", { productId: pid }))).status === 400);
  const pu = await api("/api/admin/pricing", jsonInit("POST", { productId: pid, fixedPrice: 2500, originalPrice: 10000 }));
  const puj = (await pu.json()) as any;
  check(
    "pricing update 200, numbers",
    pu.status === 200 && puj.override.fixedPrice === 2500 && puj.override.originalPrice === 10000 && puj.override.discountPercentage === 75 && typeof puj.override.discountPercentage === "number" && puj.pricingOverrides[pid]?.fixedPrice === 2500,
  );
  const pl = (await (await api(`/api/payment-link/${pid}`, {}, false)).json()) as any;
  check("link price synced to override", pl.success && pl.link.amount === 2500 && pl.link.originalPrice === 10000);
  const row = await prisma.paymentLink.findUnique({ where: { id: pid } });
  check("link row price synced in DB", row?.amount === 2500 && row?.originalPrice === 10000);
  const pub3 = (await (await api("/api/products", {}, false)).json()) as any;
  const offer = pub3.customProducts.find((p: any) => p.id === pid)?.sourceCodeOffer;
  check("custom product offer synced", offer?.fixedPrice === 2500 && offer?.discountPercentage === 75 && offer?.licenseName);
  const pricingPub = (await (await api("/api/pricing", {}, false)).json()) as any;
  check("public /api/pricing shows override", pricingPub.pricingOverrides[pid]?.fixedPrice === 2500);

  // Payment links CRUD
  const cl = await api("/api/admin/payment-links", jsonInit("POST", { productId: pid, productName: "E2E-TEST-Link", amount: 777, clientName: "E2E-TEST Client", validityDays: 2 }));
  const clj = (await cl.json()) as any;
  if (clj?.link?.id) linkIds.push(clj.link.id);
  check("create link 201", cl.status === 201 && clj.link.id.startsWith("PAY-E2E-") && clj.link.amount === 777 && clj.link.originalPrice === 2331 && typeof clj.link.expiresAt === "number" && clj.link.isCustom === true && clj.link.url === `/pay/${clj.link.id}`);
  check("create link missing fields 400", (await api("/api/admin/payment-links", jsonInit("POST", { productId: pid }))).status === 400);
  const gl = await api(`/api/payment-link/${clj.link.id}`, {}, false);
  const glj = (await gl.json()) as any;
  check("get link by id (custom price kept)", gl.status === 200 && glj.link.amount === 777 && glj.link.clientName === "E2E-TEST Client");
  const unknown = await api("/api/payment-link/e2e-test-does-not-exist", {}, false);
  check("unknown link id synthesized 200 (unchanged behaviour)", unknown.status === 200);

  // Atomic counter
  await Promise.all([incrementPaidCount(clj.link.id), incrementPaidCount(clj.link.id), incrementPaidCount(clj.link.id)]);
  const cnt = await prisma.paymentLink.findUnique({ where: { id: clj.link.id } });
  check("concurrent increments atomic (3)", cnt?.totalPaidCount === 3, String(cnt?.totalPaidCount));

  // Deletes
  const dl = await api(`/api/admin/payment-links/${clj.link.id}`, { method: "DELETE" });
  check("delete link 200", dl.status === 200 && ((await dl.json()) as any).success === true);
  check("delete link again 404", (await api(`/api/admin/payment-links/${clj.link.id}`, { method: "DELETE" })).status === 404);
  const dov = await api(`/api/admin/pricing/${pid}`, { method: "DELETE" });
  const dovj = (await dov.json()) as any;
  check("delete override 200 success", dov.status === 200 && dovj.success === true && !dovj.pricingOverrides[pid]);
  const dov2 = await api(`/api/admin/pricing/${pid}`, { method: "DELETE" });
  check("delete override again success=false (200)", dov2.status === 200 && ((await dov2.json()) as any).success === false);
  const dp = await api(`/api/admin/products/${pid}`, { method: "DELETE" });
  check("delete product 200", dp.status === 200 && ((await dp.json()) as any).success === true);
  check("delete product again 404", (await api(`/api/admin/products/${pid}`, { method: "DELETE" })).status === 404);

  // SSR pages that load pricing/products
  for (const p of ["/products", "/pay/briefvault"]) {
    const r = await api(p, {}, false);
    check(`SSR ${p} 200`, r.status === 200, String(r.status));
  }
}

async function cleanup() {
  // exact ids only
  await prisma.paymentLink.deleteMany({ where: { id: { in: [pid, ...linkIds] } } });
  await prisma.productPriceOverride.deleteMany({ where: { productId: { in: [pid] } } });
  await prisma.customProduct.deleteMany({ where: { id: { in: [pid] } } });
  const left =
    (await prisma.paymentLink.count({ where: { id: { in: [pid, ...linkIds] } } })) +
    (await prisma.productPriceOverride.count({ where: { productId: pid } })) +
    (await prisma.customProduct.count({ where: { id: pid } }));
  check("cleanup left no test rows", left === 0, String(left));
}

(async () => {
  try {
    await run();
  } catch (e) {
    check("test run completed", false, e instanceof Error ? e.message : "error");
    console.log(serverLog.split("\n").slice(-15).join("\n").replace(/mysql:\/\/\S+/g, "[redacted]"));
  } finally {
    server.kill();
    try {
      await cleanup();
    } catch (e) {
      check("cleanup", false, e instanceof Error ? e.message : "error");
    }
    rmSync(storage, { recursive: true, force: true });
    await disconnectPrisma();
    const failed = results.filter((r) => !r[1]).length;
    console.log(`\n${results.length - failed}/${results.length} PASS`);
    process.exit(failed ? 1 : 0);
  }
})();
