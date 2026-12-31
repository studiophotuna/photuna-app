// Uploads the Signature Collection overlays to the private "signature-frames"
// bucket (migration 037), then checks through the real Storage API who can
// download them:
//
//   paid plan, active ........ allowed
//   trial .................... refused
//   paid plan, expired ....... refused
//   not signed in ............ refused
//
// It creates throwaway accounts for the checks and deletes them afterwards.
//
//   $env:SUPABASE_SECRET_KEY = "<sb_secret_ key>"
//   node scripts/upload-signature-collection.js "C:\path\to\Photuna"
//
// The folder is the one scripts/generate-signature-collection.js read. Each
// design's storagePath and sourceFile come from the generated data file, so
// run the generator first.
//
// Sticker packs instead:
//   node scripts/upload-signature-collection.js --stickers "C:\path\to\Stickers"
//
// Add --check-only to skip the upload. The secret key is read from the
// environment only and never printed or stored.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL = "https://elthktbvojsmvhtxxqnz.supabase.co";
const BUCKET = "signature-frames";
const SECRET = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const DATA_FILE = path.join(__dirname, "..", "src", "data", "signatureCollection.generated.js");

function readDesigns() {
  const text = fs.readFileSync(DATA_FILE, "utf8");
  const designs = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
  if (!designs.length) throw new Error("No designs in the generated data file.");
  return designs;
}

function readAnonKey() {
  for (const file of [".env", path.join("electron", "env.generated.js")]) {
    try {
      const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
      const match = text.match(/REACT_APP_SUPABASE_ANON_KEY["']?\s*[:=]\s*["']?([A-Za-z0-9._\-]+)/);
      if (match) return match[1];
    } catch {
      // try the next file
    }
  }
  return null;
}

async function upload(admin, srcDir) {
  const designs = readDesigns();
  // Every style of every design (the first frame is the design's own file).
  const files = designs.flatMap((d) => (Array.isArray(d.frames) && d.frames.length ? d.frames : [d]));
  for (const fr of files) {
    const body = fs.readFileSync(path.join(srcDir, fr.sourceFile));
    const { error } = await admin.storage.from(BUCKET).upload(fr.storagePath, body, { contentType: "image/png", upsert: true });
    if (error) throw new Error(`upload ${fr.storagePath}: ${error.message}`);
    console.log(`  uploaded ${fr.storagePath} (${Math.round(body.length / 1024)} KB)`);
  }
  console.log(`Uploaded ${files.length} frames for ${designs.length} designs.`);
}

// Sticker packs (scripts/generate-sticker-packs.js) live in the same bucket
// under stickers/, so the same paid-plan rule covers them.
async function uploadStickers(admin, stickerDir) {
  const text = fs.readFileSync(path.join(__dirname, "..", "src", "data", "stickerPacks.generated.js"), "utf8");
  const packs = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
  const stickers = packs.flatMap((p) => p.stickers);
  if (!stickers.length) throw new Error("No sticker packs in the generated data file. Run generate-sticker-packs.js first.");
  for (const s of stickers) {
    const body = fs.readFileSync(path.join(stickerDir, s.sourceFile));
    const { error } = await admin.storage.from(BUCKET).upload(s.storagePath, body, { contentType: "image/png", upsert: true });
    if (error) throw new Error(`upload ${s.storagePath}: ${error.message}`);
    console.log(`  uploaded ${s.storagePath} (${Math.round(body.length / 1024)} KB)`);
  }
  console.log(`Uploaded ${stickers.length} stickers in ${packs.length} packs.`);
}

async function makeUser(admin, anonKey, label, license) {
  const email = `sigcheck-${label}-${crypto.randomBytes(4).toString("hex")}@example.invalid`;
  const password = crypto.randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`create ${label}: ${error.message}`);
  const id = data.user.id;
  if (license) {
    const { error: lerr } = await admin.from("licenses").upsert({ user_id: id, ...license }, { onConflict: "user_id" });
    if (lerr) throw new Error(`license ${label}: ${lerr.message}`);
  }
  const client = createClient(SUPABASE_URL, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: serr } = await client.auth.signInWithPassword({ email, password });
  if (serr) throw new Error(`sign in ${label}: ${serr.message}`);
  return { id, client };
}

async function canDownload(client) {
  const { data, error } = await client.storage.from(BUCKET).download(readDesigns()[0].storagePath);
  return !error && data && data.size > 0;
}

async function check(admin, anonKey) {
  const day = 24 * 60 * 60 * 1000;
  const future = new Date(Date.now() + 30 * day).toISOString();
  const past = new Date(Date.now() - day).toISOString();
  const users = [];
  let failed = 0;
  try {
    const cases = [
      ["paid", { plan: "pro_yearly", state: "active", current_period_end: future }, true],
      ["legacy", { plan: "monthly", state: "active", current_period_end: future }, true],
      ["trial", { plan: "trial", state: "active", current_period_end: future }, false],
      ["expired", { plan: "pro_monthly", state: "active", current_period_end: past }, false],
      ["free", null, false],
    ];
    for (const [label, license, expected] of cases) {
      const u = await makeUser(admin, anonKey, label, license);
      users.push(u);
      const got = await canDownload(u.client);
      const ok = got === expected;
      if (!ok) failed += 1;
      console.log(`  ${ok ? "PASS" : "FAIL"}  ${label.padEnd(8)} ${got ? "can download" : "refused"} (expected ${expected ? "allowed" : "refused"})`);
    }
    const anon = createClient(SUPABASE_URL, anonKey, { auth: { persistSession: false } });
    const anonGot = await canDownload(anon);
    if (anonGot) failed += 1;
    console.log(`  ${anonGot ? "FAIL" : "PASS"}  ${"anon".padEnd(8)} ${anonGot ? "can download" : "refused"} (expected refused)`);

    const paidUpload = await users[0].client.storage.from(BUCKET)
      .upload(`v2/zz-test-${Date.now()}.png`, Buffer.from("x"), { contentType: "image/png" });
    if (!paidUpload.error) {
      failed += 1;
      await admin.storage.from(BUCKET).remove([paidUpload.data.path]);
    }
    console.log(`  ${paidUpload.error ? "PASS" : "FAIL"}  paid user cannot upload into the bucket`);
  } finally {
    for (const u of users) await admin.auth.admin.deleteUser(u.id).catch(() => {});
    console.log(`Removed ${users.length} test accounts.`);
  }
  return failed;
}

(async () => {
  if (!SECRET) throw new Error("Set $env:SUPABASE_SECRET_KEY first.");
  const anonKey = readAnonKey();
  if (!anonKey) throw new Error("Couldn't find the public anon key in .env.");
  const admin = createClient(SUPABASE_URL, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

  const checkOnly = process.argv.includes("--check-only");
  const stickerFlag = process.argv.indexOf("--stickers");
  if (stickerFlag > 0) {
    const stickerDir = process.argv[stickerFlag + 1];
    if (!stickerDir) throw new Error("Pass the sticker packs folder after --stickers.");
    await uploadStickers(admin, stickerDir);
  } else if (!checkOnly) {
    const srcDir = process.argv.slice(2).find((a) => !a.startsWith("--"));
    if (!srcDir) throw new Error("Pass the collection source folder path.");
    await upload(admin, srcDir);
  }
  console.log("Checking access…");
  const failed = await check(admin, anonKey);
  console.log(failed ? `${failed} check(s) FAILED` : "All access checks passed.");
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
