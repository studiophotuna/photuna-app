// src/services/printsLeft.js
//
// Prints left on the booth's photo printers (Windows): read from DNP printers
// through DNP's status library, or counted by the booth (electron/
// printerMedia.js). This file is the renderer side: fetching, the low-paper
// level, and the "Paper low" webhook.

import { emitBoothEvent } from "./boothWebhooks";
import { supabase } from "./supabase";
import { getRegisteredBoothId } from "./boothRegistry";

// Remote booths shows prints left (booths.media, migration 041).
async function reportMediaToCloud(p) {
  const boothId = getRegisteredBoothId();
  if (!boothId || !p) return;
  try {
    await supabase.from("booths").update({
      media: { printer: p.name, remaining: p.remaining, initial: p.initial ?? null, source: p.source, at: new Date().toISOString() },
    }).eq("id", boothId);
  } catch {}
}

const LOW_KEY = "photuna.paperLow.v1";
const WARNED_KEY = "photuna.paperLowWarned.v1";

function bridge() {
  return typeof window !== "undefined" ? (window.electron || window.api || null) : null;
}

export function printsLeftAvailable() {
  return typeof navigator !== "undefined" && /Electron/i.test(navigator.userAgent || "") && !!bridge()?.invoke;
}

export async function getPrintsLeft({ force = false } = {}) {
  if (!printsLeftAvailable()) return { ok: false, reason: "windows_only", printers: [] };
  try {
    return (await bridge().invoke("printer:media", { force })) || { ok: false, printers: [] };
  } catch (err) {
    return { ok: false, error: err?.message, printers: [] };
  }
}

export async function setRollSize(printer, prints) {
  return bridge()?.invoke?.("printer:media-set-roll", { printer, prints });
}

export async function chooseDnpLibrary() {
  return bridge()?.invoke?.("printer:media-choose-library");
}

export function getLowPaperLevel() {
  const n = Number(localStorage.getItem(LOW_KEY));
  return Number.isFinite(n) && n > 0 ? n : 50;
}

export function setLowPaperLevel(n) {
  const v = Math.max(1, Math.round(Number(n) || 50));
  localStorage.setItem(LOW_KEY, String(v));
  return v;
}

/** The figure for the booth's selected printer, if known. */
export function printerFigure(result, printerName) {
  const list = result?.printers || [];
  const base = String(printerName || "").replace(/-STRIP$/i, "");
  return list.find((p) => p.name === base) || (list.length === 1 ? list[0] : null);
}

/**
 * After a print: if the printer is at or below the low level, send the
 * "Paper low" webhook once per roll.
 */
export async function checkPaperLowAfterPrint(printerName) {
  if (!printsLeftAvailable()) return;
  const result = await getPrintsLeft();
  const p = printerFigure(result, printerName);
  if (!p || typeof p.remaining !== "number") return;
  reportMediaToCloud(p);
  const level = getLowPaperLevel();
  let warned = {};
  try { warned = JSON.parse(localStorage.getItem(WARNED_KEY) || "{}"); } catch {}
  const rollKey = `${p.name}:${p.initial ?? ""}`;
  if (p.remaining > level) {
    if (warned[rollKey]) { delete warned[rollKey]; localStorage.setItem(WARNED_KEY, JSON.stringify(warned)); }
    return;
  }
  if (warned[rollKey]) return;
  warned[rollKey] = Date.now();
  localStorage.setItem(WARNED_KEY, JSON.stringify(warned));
  emitBoothEvent("paper_low", { printer: p.name, remaining: p.remaining, source: p.source });
}
