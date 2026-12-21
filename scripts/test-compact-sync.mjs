// End-to-end test of src/services/settingsSync.js (the real adapter, core and
// merge) against a fake Supabase that behaves like the real tables and bucket:
//
//   * an account's old booth_settings row is copied into booth_settings_v2 on
//     the first sync, with images moved to the sync-blobs bucket
//   * the compact row stays small; the old row is never written
//   * a second booth gets the images back exactly, and edits flow both ways
//   * a guest session (session log change) does not upload images again
//
//   node scripts/test-compact-sync.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src", "services");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "compact-sync-"));
const copy = (name, out, edit = (s) => s) =>
  fs.writeFileSync(path.join(dir, out), edit(fs.readFileSync(path.join(src, name), "utf8")));
copy("syncMerge.js", "syncMerge.mjs");
copy("syncBlobs.js", "syncBlobs.mjs");
copy("settingsSyncCore.js", "settingsSyncCore.mjs", (s) => s.replace('from "./syncMerge.js"', 'from "./syncMerge.mjs"'));
fs.writeFileSync(path.join(dir, "supabase.mjs"), "export const supabase = globalThis.__fakeSupabase;\n");
copy("settingsSync.js", "settingsSync.mjs", (s) => s
  .replace("from './supabase.js'", "from './supabase.mjs'")
  .replace("from './settingsSyncCore.js'", "from './settingsSyncCore.mjs'")
  .replace("from './syncBlobs.js'", "from './syncBlobs.mjs'"));

// ── Fake Supabase ────────────────────────────────────────────────────────────
const tables = { booth_settings: new Map(), booth_settings_v2: new Map() };
const bucket = new Map();
const stats = { legacyWrites: 0, v2Writes: 0, uploads: 0, downloads: 0, lastV2Bytes: 0 };
let clock = 1_700_000_000_000;
const stamp = () => new Date((clock += 1000)).toISOString();
const clone = (v) => (v == null ? v : structuredClone(v));

function query(table) {
  const q = { op: "select", filters: [], values: null, returning: false, mode: "many" };
  const api = {
    select() { if (q.op !== "select") q.returning = true; return api; },
    insert(v) { q.op = "insert"; q.values = v; return api; },
    update(v) { q.op = "update"; q.values = v; return api; },
    eq(col, val) { q.filters.push([col, val]); return api; },
    maybeSingle() { q.mode = "maybe"; return api; },
    single() { q.mode = "single"; return api; },
    then(resolve, reject) { return Promise.resolve().then(run).then(resolve, reject); },
  };
  const match = (row) => q.filters.every(([c, v]) => row[c] === v);
  function run() {
    const t = tables[table];
    if (q.op === "insert") {
      if (t.has(q.values.user_id)) return { data: null, error: { code: "23505", message: "duplicate key" } };
      const row = { ...clone(q.values), updated_at: stamp() };
      t.set(row.user_id, row);
      if (table === "booth_settings") stats.legacyWrites += 1; else { stats.v2Writes += 1; stats.lastV2Bytes = JSON.stringify(row).length; }
      return { data: q.mode === "single" ? clone(row) : null, error: null };
    }
    if (q.op === "update") {
      const hits = [...t.values()].filter(match);
      for (const row of hits) {
        Object.assign(row, clone(q.values), { updated_at: stamp() });
        if (table === "booth_settings") stats.legacyWrites += 1; else { stats.v2Writes += 1; stats.lastV2Bytes = JSON.stringify(row).length; }
      }
      return { data: q.returning ? hits.map((r) => ({ updated_at: r.updated_at })) : null, error: null };
    }
    const rows = [...t.values()].filter(match).map(clone);
    if (q.mode === "many") return { data: rows, error: null };
    return { data: rows[0] ?? null, error: null };
  }
  return api;
}

globalThis.__fakeSupabase = {
  from: query,
  storage: {
    from: (name) => {
      assert.equal(name, "sync-blobs");
      return {
        async upload(p, blob) {
          stats.uploads += 1;
          if (bucket.has(p)) return { data: null, error: { statusCode: "409", message: "The resource already exists" } };
          bucket.set(p, await blob.text());
          return { data: { path: p }, error: null };
        },
        async download(p) {
          stats.downloads += 1;
          return bucket.has(p) ? { data: new Blob([bucket.get(p)]), error: null } : { data: null, error: { message: "Object not found" } };
        },
      };
    },
  },
  channel: () => ({ on() { return this; }, subscribe() { return this; }, send: async () => {}, unsubscribe() {} }),
};

// ── Fake booths (local stores) ───────────────────────────────────────────────
// Each booth is its own PC, with its own localStorage.
const makeLocalStorage = () => {
  const mem = new Map();
  return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
};

function boothStore(initial = {}) {
  const data = { events: [], templates: [], frames: [], palettes: [], tones: [], settings: {}, appearance: {}, ...clone(initial) };
  const api = { data };
  for (const k of ["events", "templates", "frames", "palettes", "tones", "settings", "appearance"]) {
    const cap = k[0].toUpperCase() + k.slice(1);
    api[`get${cap}`] = async () => clone(data[k]);
    api[`set${cap}`] = async (v) => { data[k] = clone(v); return { ok: true }; };
  }
  return api;
}

// Each booth gets its own module instance (own cache and core), like a real PC.
async function booth(name, store) {
  const local = makeLocalStorage();
  const mod = await import(pathToFileURL(path.join(dir, "settingsSync.mjs")).href + `?booth=${name}`);
  return {
    store,
    async sync() {
      globalThis.window = { api: store };
      globalThis.localStorage = local;
      mod.initSettingsSync("user-1");
      const items = await mod.pullSettings();
      assert.ok(items, `${name}: sync failed`);
      return items;
    },
  };
}

const img = (seed, kb = 300) => `data:image/png;base64,${Buffer.alloc(kb * 768, seed).toString("base64")}`;
const ocean = img("o");
const vows = img("v");
const legacyRow = {
  user_id: "user-1",
  events: [{ id: "e1", name: "Reyes Year-End", appliedTemplates: [{ id: "t1", previewMeta: { thumbnailDataUrl: img("t", 40) } }], analytics: { sessionLog: [] } }],
  templates: [{ id: "t1", name: "Ocean · 6x4", previewMeta: { layout: "6x4", thumbnailDataUrl: img("t", 40), attachedFrameIds: ["f1"] } }],
  frames: [{ id: "f1", name: "Ocean", previews: { "6x4": { originalDataUrl: ocean } } }],
  palettes: [], tones: null, settings: { language: "en" }, appearance: { title: "Studio" }, sync_meta: null,
};
tables.booth_settings.set("user-1", { ...clone(legacyRow), updated_at: stamp() });
const legacyBytes = JSON.stringify(legacyRow).length;

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (err) { results.push({ name, ok: false, error: err.stack || err.message }); }
}

// Booth A was set up before the update: it has the same data locally.
const A = await booth("A", boothStore({
  events: legacyRow.events, templates: legacyRow.templates, frames: legacyRow.frames,
  settings: legacyRow.settings, appearance: legacyRow.appearance,
}));
const B = await booth("B", boothStore());

await check("first sync copies the old row into a compact one", async () => {
  await A.sync();
  const row = tables.booth_settings_v2.get("user-1");
  assert.ok(row, "no compact row");
  const bytes = JSON.stringify(row).length;
  assert.ok(bytes < 3000, `compact row is ${bytes} bytes`);
  assert.ok(legacyBytes > 300_000, `legacy row is ${legacyBytes} bytes`);
  assert.match(row.frames[0].previews["6x4"].originalDataUrl, /^photuna-blob:v1:[0-9a-f]{64}$/);
  assert.equal(stats.legacyWrites, 0, "the old row must never be written");
  assert.equal(A.store.data.frames[0].previews["6x4"].originalDataUrl, ocean, "booth A keeps the real image");
});

await check("a new booth gets every image back exactly", async () => {
  await B.sync();
  assert.equal(B.store.data.frames[0].previews["6x4"].originalDataUrl, ocean);
  assert.equal(B.store.data.templates[0].previewMeta.thumbnailDataUrl, legacyRow.templates[0].previewMeta.thumbnailDataUrl);
  assert.deepEqual(B.store.data.settings, { language: "en" });
});

await check("a frame added on B reaches A, uploaded once", async () => {
  B.store.data.frames = [{ id: "f2", name: "Vows", previews: { "2x6": { originalDataUrl: vows } } }, ...B.store.data.frames];
  const up = stats.uploads;
  await B.sync();
  assert.equal(stats.uploads - up, 1, "only the new image is uploaded");
  await A.sync();
  assert.equal(A.store.data.frames.find((f) => f.id === "f2")?.previews["2x6"].originalDataUrl, vows);
});

await check("a guest session writes a small row and uploads nothing", async () => {
  const up = stats.uploads;
  const down = stats.downloads;
  A.store.data.events = A.store.data.events.map((e) => ({ ...e, analytics: { sessionLog: [{ at: 1, amount: 50 }] } }));
  await A.sync();
  assert.equal(stats.uploads, up);
  assert.equal(stats.downloads, down);
  assert.ok(stats.lastV2Bytes < 3000, `row written was ${stats.lastV2Bytes} bytes`);
  await B.sync();
  assert.equal(B.store.data.events[0].analytics.sessionLog.length, 1);
});

await check("nothing changed means no write", async () => {
  const w = stats.v2Writes;
  await A.sync();
  await B.sync();
  assert.equal(stats.v2Writes, w);
});

await check("booths with different settings stop rewriting each other", async () => {
  A.store.data.settings = { language: "en", selectedCameraId: "cam-A" };
  B.store.data.settings = { language: "en", selectedCameraId: "cam-B" };
  await A.sync();
  await B.sync();
  await A.sync();
  const w = stats.v2Writes;
  for (let i = 0; i < 3; i += 1) { await A.sync(); await B.sync(); }
  assert.equal(stats.v2Writes, w, `idle syncs wrote ${stats.v2Writes - w} times`);
  assert.equal(A.store.data.settings.selectedCameraId, "cam-A", "each booth keeps its own camera");
  assert.equal(B.store.data.settings.selectedCameraId, "cam-B");
});

await check("a settings change on one booth is still uploaded", async () => {
  A.store.data.settings = { language: "tl", selectedCameraId: "cam-A" };
  await A.sync();
  assert.equal(tables.booth_settings_v2.get("user-1").settings.language, "tl");
});

await check("the old row is untouched for older app versions", async () => {
  assert.equal(stats.legacyWrites, 0);
  assert.equal(tables.booth_settings.get("user-1").frames[0].previews["6x4"].originalDataUrl, ocean);
});

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.ok ? "" : `\n      ${r.error}`}`);
  if (!r.ok) failed += 1;
}
console.log(`\nlegacy row ${Math.round(legacyBytes / 1024)} KB -> compact row ${(JSON.stringify(tables.booth_settings_v2.get("user-1") || {}).length / 1024).toFixed(1)} KB; ${stats.uploads} uploads, ${stats.downloads} downloads`);
console.log(failed ? `${failed} failed` : `All ${results.length} passed`);
process.exit(failed ? 1 : 0);
