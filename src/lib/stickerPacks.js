// src/lib/stickerPacks.js
//
// Studio Photuna sticker packs: transparent PNG stickers guests place on their
// finished print. Included with paid plans, like the Signature Collection, and
// served from the same private bucket (under stickers/), so the same Storage
// rule decides who can download them (migration 037).
//
// An operator adds a pack to an event from Guest flow. The stickers are then
// downloaded onto the event (event.stickerPacks) so a booth has them offline;
// big images in a synced event become separate stored files (syncBlobs.js), so
// the settings row stays small. A pack already added keeps working after a
// subscription lapses; adding a new one needs a paid plan.

import { downloadSignatureOverlay } from "./signatureCollection";

// The pack catalogue (with its previews) is about 2 MB, so it loads only when
// the operator opens Guest flow, not with the dashboard or the booth.
export const loadStickerCatalog = () =>
  import("../data/stickerPacks.generated").then((m) => m.STICKER_PACKS || []);

/** Downloads every sticker of a pack. Throws like downloadSignatureOverlay. */
export async function downloadStickerPack(supabase, pack) {
  const stickers = [];
  for (const s of pack.stickers) {
    const src = await downloadSignatureOverlay(supabase, s);
    stickers.push({ key: s.key, name: s.name, width: s.width, height: s.height, src, thumb: s.thumbnailDataUrl || null });
  }
  return { key: pack.key, name: pack.name, stickers, addedAt: new Date().toISOString() };
}

/** The packs on an event that have stickers to show. */
export function eventStickerPacks(event) {
  const packs = Array.isArray(event?.stickerPacks) ? event.stickerPacks : [];
  return packs.filter((p) => Array.isArray(p?.stickers) && p.stickers.some((s) => s?.src));
}

// Same sizes the motion clips use for their frame overlay.
const MOTION_OVERLAY_SIZE = {
  "4x6": [1200, 1800],
  "2x6": [600, 1800],
  "6x4": [1800, 1200],
  "6x2": [1800, 600],
};

export function motionOverlaySize(layout) {
  return MOTION_OVERLAY_SIZE[String(layout || "").toLowerCase()] || [1200, 1800];
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
}

/**
 * A placed sticker, in coordinates that work at any resolution:
 *   x, y      centre, as a fraction of the canvas width and height
 *   size      sticker width, as a fraction of the canvas's shorter side
 *   rotation  degrees, clockwise
 *   aspect    sticker height / width
 */
export function drawStickers(ctx, placed, width, height, images) {
  const short = Math.min(width, height);
  for (const p of placed) {
    const img = images.get(p.src);
    if (!img) continue;
    const w = p.size * short;
    const h = w * (p.aspect || img.naturalHeight / img.naturalWidth || 1);
    ctx.save();
    ctx.translate(p.x * width, p.y * height);
    ctx.rotate(((p.rotation || 0) * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

async function loadAll(placed) {
  const images = new Map();
  for (const src of new Set(placed.map((p) => p.src))) {
    try { images.set(src, await loadImage(src)); } catch { /* skip a sticker that won't load */ }
  }
  return images;
}

/**
 * How many copies of the strip a finished image holds. A 2x6 or 6x2 strip is
 * printed two to a 4x6 sheet, so its finished image is the whole sheet: two
 * strips side by side (2x6) or one above the other (6x2). Guests decorate one
 * strip and every copy gets the stickers.
 */
export function stripCopies(layout, width, height) {
  const l = String(layout || "").toLowerCase();
  const a = width / height;
  if (l === "2x6" && a > 0.5) return { cols: Math.max(1, Math.round(a * 3)), rows: 1 };
  if (l === "6x2" && a < 2) return { cols: 1, rows: Math.max(1, Math.round(3 / a)) };
  return { cols: 1, rows: 1 };
}

/** The finished print with the stickers on top of every copy, at its own size. */
export async function composeWithStickers(baseSrc, placed, layout) {
  const base = await loadImage(baseSrc);
  const canvas = document.createElement("canvas");
  canvas.width = base.naturalWidth;
  canvas.height = base.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0);
  const images = await loadAll(placed);
  const { cols, rows } = stripCopies(layout, canvas.width, canvas.height);
  const w = canvas.width / cols;
  const h = canvas.height / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(c * w, r * h, w, h);
      ctx.clip();
      ctx.translate(c * w, r * h);
      drawStickers(ctx, placed, w, h, images);
      ctx.restore();
    }
  }
  return canvas.toDataURL("image/png");
}

/**
 * The motion clips' overlay (frame and template design) with the stickers
 * added, so clips match the print. frameOverlaySrc may be null.
 */
export async function overlayWithStickers(frameOverlaySrc, placed, layout) {
  const [w, h] = motionOverlaySize(layout);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (frameOverlaySrc) {
    try { ctx.drawImage(await loadImage(frameOverlaySrc), 0, 0, w, h); } catch { /* overlay missing */ }
  }
  drawStickers(ctx, placed, w, h, await loadAll(placed));
  return canvas.toDataURL("image/png");
}
