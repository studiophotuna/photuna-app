// src/services/settingsSync.js
//
// Syncs booth setups (events, templates, frames, palettes, settings, appearance)
// between this device and Supabase. The procedure and merge rules live in
// settingsSyncCore.js and syncMerge.js; this file connects them to the real store,
// localStorage and Supabase, and tells other devices when something changed.
//
// Other devices are told with a tiny broadcast carrying no data — a frames list
// can exceed a megabyte — and fetch and merge the row themselves.

import { supabase } from './supabase.js';
import { createSettingsSyncCore } from './settingsSyncCore.js';
import { createSyncBlobs } from './syncBlobs.js';

const PUSH_DEBOUNCE_MS = 2000;
const REMOTE_SIGNAL_DELAY_MS = 750;
const META_KEY_PREFIX = 'photuna.syncMeta.v1.';
const OBJECTS_KEY_PREFIX = 'photuna.syncObjects.v1.';

// Identifies this app instance, so it ignores its own "changed" broadcasts.
const deviceId = (typeof crypto !== 'undefined' && crypto.randomUUID)
  ? crypto.randomUUID()
  : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

function getBridge() {
  if (typeof window === 'undefined') return null;
  return window.electron || window.api || null;
}

const metaStore = {
  load(userId) {
    try {
      const raw = localStorage.getItem(META_KEY_PREFIX + userId);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  save(userId, meta) {
    try {
      localStorage.setItem(META_KEY_PREFIX + userId, JSON.stringify(meta));
    } catch (err) {
      console.warn('[settingsSync] could not save sync metadata:', err?.message);
    }
  },
};

// What this device last held for settings/appearance (see settingsSyncCore.js).
const objectStore = {
  load(userId) {
    try {
      const raw = localStorage.getItem(OBJECTS_KEY_PREFIX + userId);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  save(userId, value) {
    try {
      localStorage.setItem(OBJECTS_KEY_PREFIX + userId, JSON.stringify(value));
    } catch (err) {
      console.warn('[settingsSync] could not save settings fingerprint:', err?.message);
    }
  },
};

const storeProxy = new Proxy({}, {
  get(_target, name) {
    const bridge = getBridge();
    const fn = bridge?.[name];
    return typeof fn === 'function' ? fn.bind(bridge) : undefined;
  },
});

// ── Compact cloud row (v0.4.24+) ────────────────────────────────────────────
// The row lives in booth_settings_v2 with big strings (images, LUTs) moved to
// the private sync-blobs bucket; see syncBlobs.js. The first sync of an account
// copies its old booth_settings row across. Older app versions keep using the
// old table and never see a blob reference, so they cannot break; their changes
// reach updated devices once they update too.
const TABLE = 'booth_settings_v2';
const LEGACY_TABLE = 'booth_settings';
const BLOB_BUCKET = 'sync-blobs';
const DATA_COLUMNS = ['events', 'templates', 'frames', 'palettes', 'tones', 'settings', 'appearance', 'sync_meta'];

const pickData = (row) => Object.fromEntries(DATA_COLUMNS.filter((c) => c in (row || {})).map((c) => [c, row[c]]));

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const blobs = createSyncBlobs({
  async upload(path, text) {
    const { error } = await supabase.storage
      .from(BLOB_BUCKET)
      .upload(path, new Blob([text], { type: 'text/plain' }), { contentType: 'text/plain', upsert: false });
    if (!error) return {};
    const exists = String(error.statusCode ?? error.status ?? '') === '409' || /already exists|duplicate/i.test(error.message || '');
    return { error, exists };
  },
  async download(path) {
    const { data, error } = await supabase.storage.from(BLOB_BUCKET).download(path);
    if (error || !data) return { error: error || 'no data' };
    return { text: await data.text() };
  },
  sha256Hex,
  log: (message) => console.log(`[settingsSync] ${message}`),
});

// Hash what this device already holds, so reading the row downloads only images
// added on other devices.
async function rememberLocal(userId) {
  const ctx = { userId };
  const lists = await Promise.all([
    storeProxy.getEvents?.(ctx), storeProxy.getTemplates?.(ctx), storeProxy.getFrames?.(ctx),
    storeProxy.getPalettes?.(ctx), storeProxy.getTones?.(ctx), storeProxy.getAppearance?.(ctx),
  ]);
  await blobs.remember(lists);
}

// First sync after updating: copy the old row into the compact table.
async function seedFromLegacy(userId) {
  const { data: legacy, error } = await supabase.from(LEGACY_TABLE).select('*').eq('user_id', userId).maybeSingle();
  if (error) return { error };
  if (!legacy) return { row: null };
  const slim = await blobs.dehydrate(userId, pickData(legacy));
  const inserted = await supabase
    .from(TABLE)
    .insert({ user_id: userId, ...slim, synced_at: new Date().toISOString() })
    .select('*')
    .single();
  if (inserted.error?.code === '23505') {
    // Another device of this account seeded it first.
    const again = await supabase.from(TABLE).select('*').eq('user_id', userId).maybeSingle();
    return { row: again.data, error: again.error };
  }
  if (inserted.error) return { error: inserted.error };
  console.log('[settingsSync] moved this account to the compact cloud row');
  return { row: inserted.data };
}

const remote = {
  async fetch(userId) {
    try {
      const { data, error } = await supabase.from(TABLE).select('*').eq('user_id', userId).maybeSingle();
      if (error) return { row: null, error };
      let row = data;
      if (!row) {
        const seeded = await seedFromLegacy(userId);
        if (seeded.error) return { row: null, error: seeded.error };
        row = seeded.row;
        if (!row) return { row: null, error: null };
      }
      await rememberLocal(userId);
      const values = await blobs.hydrate(userId, pickData(row));
      return { row: { ...row, ...values }, error: null };
    } catch (err) {
      return { row: null, error: err };
    }
  },
  // Writes only if the row is still the version this device merged against.
  async update(userId, expectedUpdatedAt, values) {
    try {
      const slim = await blobs.dehydrate(userId, values);
      const { data, error } = await supabase
        .from(TABLE)
        .update(slim)
        .eq('user_id', userId)
        .eq('updated_at', expectedUpdatedAt)
        .select('updated_at');
      return { updated: Array.isArray(data) && data.length > 0, error };
    } catch (err) {
      return { updated: false, error: err };
    }
  },
  async insert(userId, values) {
    try {
      const slim = await blobs.dehydrate(userId, values);
      const { error } = await supabase
        .from(TABLE)
        .insert({ user_id: userId, ...slim });
      return { inserted: !error, conflict: error?.code === '23505', error: error?.code === '23505' ? null : error };
    } catch (err) {
      return { inserted: false, conflict: false, error: err };
    }
  },
};

const core = createSettingsSyncCore({
  store: storeProxy,
  remote,
  metaStore,
  objectStore,
  log: (message) => console.log(`[settingsSync] ${message}`),
});

let pendingTimer = null;
let channel = null;
const listeners = new Set();

function notify(changed) {
  if (!changed?.length) return;
  for (const listener of listeners) {
    try {
      listener(changed);
    } catch (err) {
      console.warn('[settingsSync] listener failed:', err?.message);
    }
  }
}

async function runSync(reason) {
  const result = await core.syncNow();
  if (!result.ok) {
    console.warn(`[settingsSync] ${reason} sync failed:`, result.error || 'unknown');
  } else if (result.pushed) {
    signalOtherDevices();
  }
  notify(result.changed);
  return result;
}

function signalOtherDevices() {
  if (!channel) return;
  channel
    .send({ type: 'broadcast', event: 'settings-changed', payload: { deviceId, at: Date.now() } })
    .catch?.(() => {});
}

function subscribe(userId) {
  if (channel) {
    try { channel.unsubscribe(); } catch {}
    channel = null;
  }
  // Private (migration 041): only this account may join or signal on it.
  const ch = supabase.channel(`booth-settings:${userId}`, { config: { private: true, broadcast: { self: true } } });
  channel = ch;
  ch.on('broadcast', { event: 'settings-changed' }, ({ payload }) => {
    if (payload?.deviceId === deviceId) return;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => runSync('remote change'), REMOTE_SIGNAL_DELAY_MS);
  });
  Promise.resolve()
    .then(() => supabase.realtime.setAuth())
    .catch(() => {})
    .then(() => { if (channel === ch) ch.subscribe(); });
}

export function initSettingsSync(userId) {
  const changedUser = core.userId !== (userId ? String(userId) : null);
  core.init(userId);
  if (userId && changedUser) subscribe(String(userId));
}

// Called at startup. Returns the merged lists, which the dashboard uses as a
// fallback when this device has nothing saved yet.
export async function pullSettings() {
  if (!core.userId) return null;
  const result = await runSync('startup');
  return result.items || null;
}

// Called after local saves. The argument is ignored: the store is read directly,
// so a partial patch can never overwrite the other lists.
export function pushSettings(_patch = {}) {
  if (!core.userId) return;
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => runSync('save'), PUSH_DEBOUNCE_MS);
}

export const pushSettingsSlice = (key, value) => pushSettings({ [key]: value });

// Immediate sync — used after deletions so they reach the cloud before a restart.
export async function pushSettingsNow(_patch = {}) {
  if (!core.userId) return;
  clearTimeout(pendingTimer);
  pendingTimer = null;
  await runSync('immediate');
}

// Call when the operator deletes an event, template, frame or palette, before
// persisting the shorter list. Without it the item would come back from other
// devices, which still have it.
export function recordSettingsDeletion(slice, id) {
  core.recordDeletion(slice, id);
}

// Called with the list names ("events", "templates", …) that changed on this
// device because of another device. Returns an unsubscribe function.
export function onSettingsSynced(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
