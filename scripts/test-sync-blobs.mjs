// Tests src/services/syncBlobs.js against a fake Storage.
//
//   node scripts/test-sync-blobs.mjs

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-blobs-"));
fs.copyFileSync(path.join(here, "..", "src", "services", "syncBlobs.js"), path.join(dir, "syncBlobs.mjs"));
const { createSyncBlobs, isBlobRef, BLOB_MIN_LENGTH, blobPath } = await import(pathToFileURL(path.join(dir, "syncBlobs.mjs")).href);

const sha256Hex = async (t) => crypto.createHash("sha256").update(t, "utf8").digest("hex");

function fakeStorage() {
  const files = new Map();
  const stats = { uploads: 0, downloads: 0 };
  let failUploads = false;
  let failDownloads = false;
  return {
    files, stats,
    set failUploads(v) { failUploads = v; },
    set failDownloads(v) { failDownloads = v; },
    upload: async (p, text) => {
      stats.uploads += 1;
      if (failUploads) return { error: new Error("offline") };
      if (files.has(p)) return { error: { statusCode: "409", message: "The resource already exists" }, exists: true };
      files.set(p, text);
      return {};
    },
    download: async (p) => {
      stats.downloads += 1;
      if (failDownloads) return { error: new Error("offline") };
      return files.has(p) ? { text: files.get(p) } : { error: new Error("Object not found") };
    },
  };
}

const big = (seed) => `data:image/png;base64,${Buffer.alloc(BLOB_MIN_LENGTH, seed).toString("base64")}`;
const svg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent("<svg>" + "é".repeat(BLOB_MIN_LENGTH) + "</svg>")}`;
const row = () => ({
  frames: [{ id: "f1", name: "Ocean", previews: { "6x4": { originalDataUrl: big("a"), fileName: "o.png" } } },
           { id: "f2", previews: { "4x6": { originalDataUrl: svg } } }],
  templates: [{ id: "t1", previewMeta: { thumbnailDataUrl: big("a"), slots: [{ x: 0.1 }] } }],
  events: [{ id: "e1", name: "Party", appliedTemplates: [{ id: "t1", previewMeta: { thumbnailDataUrl: big("b") } }] }],
  tones: null,
  settings: { small: "keep me" },
});

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (err) { results.push({ name, ok: false, error: err.message }); }
}

await check("round trip restores the exact row", async () => {
  const s = fakeStorage();
  const a = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  const slim = await a.dehydrate("u1", row());
  assert.ok(isBlobRef(slim.frames[0].previews["6x4"].originalDataUrl));
  assert.equal(slim.settings.small, "keep me");
  assert.equal(slim.frames[0].previews["6x4"].fileName, "o.png");
  assert.ok(JSON.stringify(slim).length < 2000, "row should be small");
  const b = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  assert.deepEqual(await b.hydrate("u1", slim), row());
});

await check("identical strings are stored once, and only once per device", async () => {
  const s = fakeStorage();
  const a = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  await a.dehydrate("u1", row());
  assert.equal(s.files.size, 3); // big("a") twice, svg, big("b")
  const before = s.stats.uploads;
  await a.dehydrate("u1", row());
  assert.equal(s.stats.uploads, before, "a second write must not upload again");
});

await check("files go in the account's own folder", async () => {
  const s = fakeStorage();
  const a = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  await a.dehydrate("user-42", row());
  for (const p of s.files.keys()) assert.ok(p.startsWith("user-42/sync-blobs/") && p.endsWith(".txt"), p);
  assert.equal(blobPath("u", "abc"), "u/sync-blobs/abc.txt");
});

await check("another device that already uploaded counts as stored", async () => {
  const s = fakeStorage();
  await createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex }).dehydrate("u1", row());
  const slim = await createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex }).dehydrate("u1", row());
  assert.ok(isBlobRef(slim.events[0].appliedTemplates[0].previewMeta.thumbnailDataUrl));
});

await check("what this device already has is not downloaded", async () => {
  const s = fakeStorage();
  const a = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  const slim = await a.dehydrate("u1", row());
  const b = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  await b.remember(row());
  s.stats.downloads = 0;
  await b.hydrate("u1", slim);
  assert.equal(s.stats.downloads, 0);
});

await check("a failed upload throws instead of writing a row others can't read", async () => {
  const s = fakeStorage();
  s.failUploads = true;
  const a = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  await assert.rejects(() => a.dehydrate("u1", row()), /upload failed/);
});

await check("a failed download throws instead of merging a reference", async () => {
  const s = fakeStorage();
  const slim = await createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex }).dehydrate("u1", row());
  s.failDownloads = true;
  await assert.rejects(() => createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex }).hydrate("u1", slim), /download failed/);
});

await check("tampered stored data is rejected", async () => {
  const s = fakeStorage();
  const slim = await createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex }).dehydrate("u1", row());
  const [first] = s.files.keys();
  s.files.set(first, "not the original");
  await assert.rejects(() => createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex }).hydrate("u1", slim), /does not match/);
});

await check("small strings, numbers and nulls pass through; input is not mutated", async () => {
  const s = fakeStorage();
  const a = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  const input = row();
  const copy = structuredClone(input);
  await a.dehydrate("u1", input);
  assert.deepEqual(input, copy);
  assert.deepEqual(await a.dehydrate("u1", { n: 1, z: null, b: true, s: "x" }), { n: 1, z: null, b: true, s: "x" });
});

await check("a string that only looks like a reference is left alone", async () => {
  const s = fakeStorage();
  const a = createSyncBlobs({ upload: s.upload, download: s.download, sha256Hex });
  assert.equal(isBlobRef("photuna-blob:v1:nothex"), false);
  assert.deepEqual(await a.hydrate("u1", { x: "photuna-blob:v1:nothex" }), { x: "photuna-blob:v1:nothex" });
});

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `\n      ${r.error}`}`);
  if (!r.ok) failed += 1;
}
console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} passed`);
process.exit(failed ? 1 : 0);
