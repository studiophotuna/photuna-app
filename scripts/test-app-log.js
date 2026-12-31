// Tests electron/services/appLog.js: redaction, rotation, tail and clear.
//   node scripts/test-app-log.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { createAppLog, redact, redactValue } = require("../electron/services/appLog");

let failed = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  PASS  ${name}`); } catch (err) { failed += 1; console.log(`  FAIL  ${name}\n        ${err.message}`); }
};

test("redacts keys, tokens, emails and images in text", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
  const out = redact(`key sk_live_51Habcdefghijkl and sb_secret_abcdefghij12 auth Bearer abcdefghijklmnop jwt ${jwt} mail guest.name@example.com img data:image/png;base64,iVBORw0KGgoAAAANSUhEUg== url https://x.y/z?token=abc123&a=1 json {"password":"hunter2","apiKey":"k-123"}`);
  for (const leaked of ["sk_live_51H", "sb_secret_abc", "abcdefghijklmnop", jwt, "guest.name@example.com", "iVBORw0KGgo", "abc123", "hunter2", "k-123"]) {
    assert(!out.includes(leaked), `leaked: ${leaked}\n        in: ${out}`);
  }
  assert(out.includes("a=1"), "kept ordinary query values");
});

test("keeps ordinary text", () => {
  const msg = "[printer] DNP DS-RX1 ready, 312 prints left; camera Canon EOS M50 connected";
  assert.strictEqual(redact(msg), msg);
});

test("redactValue drops secret fields and embedded files, keeps the rest", () => {
  const v = redactValue({
    business: { payment: { paymongo: { secretKey: "sk_test_xxxxxxxxxxxx", publicKey: "pk_test_yyyyyyyyyyyy" }, cashMode: "hardware" } },
    smtpPassword: "pw",
    webhooks: [{ url: "https://hooks.example.com/a?token=zzz", secret: "whsec_1" }],
    logo: "data:image/png;base64," + "A".repeat(5000),
    autoRestart: true,
    name: "Reyes Year-End",
  });
  const s = JSON.stringify(v);
  for (const leaked of ["sk_test_x", "pk_test_y", "\"pw\"", "zzz", "whsec_1", "AAAAAAAA"]) assert(!s.includes(leaked), `leaked ${leaked}: ${s}`);
  assert.strictEqual(v.business.payment.cashMode, "hardware");
  assert.strictEqual(v.autoRestart, true);
  assert.strictEqual(v.name, "Reyes Year-End");
});

test("writes, rotates, tails and clears", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "applog-"));
  try {
    const log = createAppLog({ dir, maxBytes: 2000 });
    for (let i = 0; i < 60; i += 1) { log.write("info", "main", [`line ${i} for user a@b.co`]); log.flushSync(); }
    assert(fs.existsSync(path.join(dir, "app.1.log")), "rotated file exists");
    const total = fs.statSync(path.join(dir, "app.log")).size + fs.statSync(path.join(dir, "app.1.log")).size;
    assert(total < 4200, `stays near two files' worth (${total} bytes)`);
    const t = log.tail(5);
    assert.strictEqual(t.length, 5);
    assert(t[4].includes("line 59"), `newest last: ${t[4]}`);
    assert(!t.join("").includes("a@b.co"), "emails never reach the file");
    log.clear();
    assert.strictEqual(log.tail().length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("captureConsole mirrors console output", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "applog-"));
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  try {
    const log = createAppLog({ dir });
    const quiet = () => {};
    console.log = quiet; console.info = quiet; console.warn = quiet; console.error = quiet;
    log.captureConsole("main");
    console.error("[print] failed", { code: 7 });
    const t = log.tail();
    assert(t.some((l) => l.includes("ERROR") && l.includes("[print] failed") && l.includes("code: 7")), t.join("\n"));
  } finally {
    Object.assign(console, saved);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

console.log(failed ? `${failed} test(s) FAILED` : "All app log tests passed.");
process.exit(failed ? 1 : 0);
