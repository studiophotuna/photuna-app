// Tests src/utils/sessionRevenue.js: what counts as money taken.
//   node scripts/test-session-revenue.mjs
import assert from "assert";
import { pathToFileURL } from "url";
import path from "path";
import fs from "fs";
import os from "os";

// The util is ESM source under src/; load it through a temp .mjs copy.
const src = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "..", "src", "utils", "sessionRevenue.js"), "utf8");
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rev-")), "sessionRevenue.mjs");
fs.writeFileSync(tmp, src);
const { sessionRevenue } = await import(pathToFileURL(tmp).href);

const business = { settings: { appMode: "business", business: { pricing: { pricePerSession: 150 } } } };
const rental = { settings: { appMode: "rental", business: { pricing: { pricePerSession: 150 } } } };
let failed = 0;
const t = (name, got, want) => {
  try { assert.strictEqual(got, want); console.log(`  PASS  ${name}`); }
  catch { failed += 1; console.log(`  FAIL  ${name}: got ${got}, want ${want}`); }
};

t("finished session with recorded revenue", sessionRevenue({ appMode: "business", completed: true, revenue: { totalAmount: 200 } }, business), 200);
t("recorded revenue of 0 stays 0", sessionRevenue({ appMode: "business", completed: true, revenue: { totalAmount: 0 } }, business), 0);
t("walked away before paying", sessionRevenue({ appMode: "business", completed: false, lastStep: "PAYMENT" }, business), 0);
t("walked away at the camera, unpaid", sessionRevenue({ appMode: "business", completed: false, lastStep: "PHOTO" }, business), 0);
t("paid, then left", sessionRevenue({ appMode: "business", completed: false, paidUnfinished: true }, business), 150);
t("paid, left after frame and tone (revenue recorded)", sessionRevenue({ appMode: "business", completed: false, paidUnfinished: true, revenue: { totalAmount: 168 } }, business), 168);
t("rental session", sessionRevenue({ appMode: "rental", completed: true }, rental), 0);
t("old record, finished, business event", sessionRevenue({ completed: true }, business), 150);
t("old record without completed flag", sessionRevenue({}, business), 150);
t("old record, abandoned", sessionRevenue({ completed: false }, business), 0);
t("old record, rental event", sessionRevenue({ completed: true }, rental), 0);
t("legacy price field", sessionRevenue({ completed: true }, { settings: { price: 99 } }), 99);

console.log(failed ? `${failed} test(s) FAILED` : "All session revenue tests passed.");
process.exit(failed ? 1 : 0);
