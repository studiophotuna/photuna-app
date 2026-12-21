// src/services/syncBlobs.js
//
// Keeps big strings (frame images, template previews, imported tone LUTs) out of
// the synced settings row.
//
// Before a write, every string of at least BLOB_MIN_LENGTH characters anywhere in
// the row is uploaded once to the operator's own Storage folder, named by its
// SHA-256, and replaced in the row by a short reference. After a read, the
// references are turned back into the exact original strings, so the merge, the
// local store and the booth never see a reference.
//
// Why: every sync reads the whole row and every change rewrites it. With images
// inline an operator's row reaches several MB, and a booth rewrites it after each
// guest session (the session log lives on the event). That used up the
// database's disk IO budget. Stored this way the row stays small, and each image
// is uploaded only once, however often the row is written.
//
// Strings are stored as UTF-8 text, so they come back byte for byte; that keeps
// "is the cloud already up to date?" comparisons exact.
//
// Storage and hashing are passed in, so this file is tested without Supabase
// (scripts/test-sync-blobs.mjs).

export const BLOB_REF_PREFIX = "photuna-blob:v1:";
export const BLOB_MIN_LENGTH = 16 * 1024;

const HASH_RE = /^[0-9a-f]{64}$/;

export function isBlobRef(value) {
  return typeof value === "string"
    && value.startsWith(BLOB_REF_PREFIX)
    && HASH_RE.test(value.slice(BLOB_REF_PREFIX.length));
}

export const blobPath = (userId, hash) => `${userId}/sync-blobs/${hash}.txt`;

// Deep map over JSON-shaped data; returns a new value and never mutates the input.
async function mapStrings(value, fn) {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) out[i] = await mapStrings(value[i], fn);
    return out;
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value)) out[key] = await mapStrings(value[key], fn);
    return out;
  }
  return value;
}

/**
 * @param {object} deps
 * @param {(path: string, text: string) => Promise<{ error?: any, exists?: boolean }>} deps.upload
 *        must report an object that is already there as { exists: true }
 * @param {(path: string) => Promise<{ text?: string, error?: any }>} deps.download
 * @param {(text: string) => Promise<string>} deps.sha256Hex
 */
export function createSyncBlobs({ upload, download, sha256Hex, minLength = BLOB_MIN_LENGTH, log = () => {} }) {
  const textByHash = new Map(); // hash -> original string
  const hashByText = new Map(); // original string -> hash
  const stored = new Set();     // `${userId}/${hash}` known to be in Storage

  async function hashOf(text) {
    let hash = hashByText.get(text);
    if (!hash) {
      hash = await sha256Hex(text);
      hashByText.set(text, hash);
      textByHash.set(hash, text);
    }
    return hash;
  }

  // Learn the big strings this device already has, so reading the row does not
  // download what is already here.
  async function remember(value) {
    await mapStrings(value, async (s) => {
      if (s.length >= minLength) await hashOf(s);
      return s;
    });
  }

  // Row values -> values with big strings replaced by references (uploading any
  // not stored yet). Throws if an upload fails, so nothing is written that other
  // devices could not read back.
  async function dehydrate(userId, value) {
    return mapStrings(value, async (s) => {
      if (s.length < minLength || isBlobRef(s)) return s;
      const hash = await hashOf(s);
      const key = `${userId}/${hash}`;
      if (!stored.has(key)) {
        const res = await upload(blobPath(userId, hash), s);
        if (res?.error && !res?.exists) {
          throw new Error(`upload failed: ${res.error?.message || res.error}`);
        }
        stored.add(key);
        log(`stored ${Math.round(s.length / 1024)} KB as ${hash.slice(0, 12)}`);
      }
      return BLOB_REF_PREFIX + hash;
    });
  }

  // References -> original strings. Throws if one cannot be fetched or does not
  // match its hash, so a partial row never reaches the merge.
  async function hydrate(userId, value) {
    return mapStrings(value, async (s) => {
      if (!isBlobRef(s)) return s;
      const hash = s.slice(BLOB_REF_PREFIX.length);
      const known = textByHash.get(hash);
      if (known !== undefined) return known;
      const res = await download(blobPath(userId, hash));
      if (res?.error || typeof res?.text !== "string") {
        throw new Error(`download failed: ${res?.error?.message || res?.error || "no data"}`);
      }
      const actual = await sha256Hex(res.text);
      if (actual !== hash) throw new Error(`stored data for ${hash.slice(0, 12)} does not match`);
      hashByText.set(res.text, hash);
      textByHash.set(hash, res.text);
      stored.add(`${userId}/${hash}`);
      return res.text;
    });
  }

  return { remember, dehydrate, hydrate };
}
