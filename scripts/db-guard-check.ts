/** Self-check for the database-name guard (no database connection). Usage: npm run db:guard-check */
import { assertAllowedDatabase, withRuntimeParams } from "../src/server/database/dbGuard";

let failed = 0;
function expectThrow(label: string, fn: () => unknown) {
  try {
    fn();
    console.error(`FAIL ${label}: did not throw`);
    failed++;
  } catch {
    console.log(`PASS ${label}`);
  }
}
function expectOk(label: string, fn: () => unknown) {
  try {
    fn();
    console.log(`PASS ${label}`);
  } catch (e) {
    console.error(`FAIL ${label}: ${(e as Error).message}`);
    failed++;
  }
}

expectOk("allowed db", () => assertAllowedDatabase("mysql://u:p@h:3306/sapwebsitedatabase", "sapwebsitedatabase"));
expectThrow("other db", () => assertAllowedDatabase("mysql://u:p@h:3306/bookmytime"));
expectThrow("no db", () => assertAllowedDatabase("mysql://u:p@h:3306/"));
expectThrow("DB_NAME mismatch", () => assertAllowedDatabase("mysql://u:p@h:3306/sapwebsitedatabase", "bookmytime"));
expectThrow("prefix trick", () => assertAllowedDatabase("mysql://u:p@h:3306/sapwebsitedatabase_x"));
expectOk("connection_limit appended", () => {
  if (!withRuntimeParams("mysql://u:p@h:3306/sapwebsitedatabase").includes("connection_limit=5")) throw new Error("missing");
});
process.exit(failed ? 1 : 0);
