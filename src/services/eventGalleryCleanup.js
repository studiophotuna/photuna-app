// src/services/eventGalleryCleanup.js
//
// Deleting an event takes its guest galleries offline: expire_event_galleries()
// (migration 043) expires them, guests lose access at once, and the render
// service's hourly cleanup deletes the files through the Storage API, the same
// path normal expiry takes. Runs with the operator's own sign-in, so it works
// on Windows, the web app and iPad alike (no server key needed).
//
// If the call fails (offline, signed out, or the database update not run yet)
// the event id is kept on this device and tried again later, so a delete is
// never silently forgotten.

import { supabase } from "./supabase";

const PENDING_KEY = "photuna.pendingEventGalleryCleanup.v1";
const MAX_PENDING = 200;

function readPending() {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]");
    return Array.isArray(list) ? list.filter((id) => typeof id === "string" && id) : [];
  } catch {
    return [];
  }
}

function writePending(list) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify([...new Set(list)].slice(-MAX_PENDING)));
  } catch {}
}

async function expireNow(eventId) {
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (!session) return { ok: false, reason: "signed_out" };
  const { data, error } = await supabase.rpc("expire_event_galleries", { p_event_id: eventId });
  if (error) return { ok: false, reason: error.message || "failed" };
  return { ok: true, expired: Number(data) || 0 };
}

/** Take a deleted event's galleries offline (or queue it). Never throws. */
export async function expireEventGalleries(eventId) {
  if (!eventId) return { ok: false, reason: "no_event_id" };
  try {
    const res = await expireNow(eventId);
    if (res.ok) {
      writePending(readPending().filter((id) => id !== eventId));
      return res;
    }
    writePending([...readPending(), eventId]);
    return { ...res, queued: true };
  } catch (err) {
    writePending([...readPending(), eventId]);
    return { ok: false, reason: err?.message || "failed", queued: true };
  }
}

/** Retry deletes that could not reach the server before. Never throws. */
export async function retryPendingEventGalleryCleanups() {
  const pending = readPending();
  if (!pending.length) return { retried: 0, done: 0 };
  let done = 0;
  const left = [];
  for (const id of pending) {
    try {
      const res = await expireNow(id);
      if (res.ok) done += 1;
      else left.push(id);
    } catch {
      left.push(id);
    }
  }
  writePending(left);
  return { retried: pending.length, done };
}
