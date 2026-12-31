// src/components/FrameFilterScreen.jsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { drawTrialWatermark } from "../utils/watermark";
import { motion } from "framer-motion";
import { normalizeToFileUrl } from "../utils/mediaUrl";
import { loadGoogleFont } from "../utils/fontLoader";
import { DEFAULT_APPEARANCE } from "../utils/appearance";
import { useLayout } from "../utils/useLayout";
import { applyLutToPixels, renderLutPreview, resolveCustomSpec } from "../utils/toneSpec";
import { GATEWAY_SUPPORTED_CURRENCIES } from "../lib/gatewayCurrencies";
import { templateDesignOverlay, mergeOverlays } from "../lib/templateDesign";
import { boothTheme, BoothTopBar, BoothTimer, BoothButton, BoothSpinner, TYPE, logoOnEveryScreen } from "../components/booth/boothUi";
import OperatorPinPad from "../components/booth/OperatorPinPad";
import { getOperatorPinHash } from "../utils/operatorPin";
import { isPulseAcceptorReady, getCashCredit, onCashCredit, spendCashCredit, markAcceptorWaiting } from "../services/cashAcceptor";
import { registerOperatorAction } from "../services/operatorActions";
import { reportStuckPayment, clearPaymentAlert, STUCK_PAYMENT_MS } from "../services/paymentAlerts";

/* ---------------------------- Helpers ---------------------------- */
function formatMoney(amount = 0, currency = "PHP") {
  try {
    return new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(amount || 0));
  } catch {
    return `${currency} ${Number(amount || 0).toFixed(2)}`;
  }
}

/* ---------------------------- Tone & Frames ---------------------------- */
const TONE_FILTERS = {
  normal:  "none",
  bw:      "grayscale(1) contrast(1.15)",
  sepia:   "sepia(1) contrast(1.1)",
  vintage: "sepia(0.35) contrast(1.1) saturate(0.75)",
  warm:    "brightness(1.05) hue-rotate(15deg) saturate(1.15)",
  cool:    "brightness(1.02) hue-rotate(-20deg) saturate(1.1) contrast(1.05)",
  vivid:   "brightness(1.1) contrast(1.1) saturate(1.4)",
  party:   "brightness(1.15) contrast(1.15) saturate(1.5)",
  soft:    "brightness(1.25) contrast(0.88) saturate(0.8)",
  dreamy:  "brightness(1.15) contrast(0.9) saturate(0.75) hue-rotate(5deg)",
  drama:   "brightness(0.88) contrast(1.4) saturate(1.15)",
  film:    "contrast(1.1) saturate(0.85) hue-rotate(-5deg)",
};



/* ---- i18n labels (minimal) ---- */
const LOCALES = {
  en: {
    tone: "Tone",
    frame: "Frame",
    quantityTitle: "Print quantity",
    quantityHint: "First print is already paid. Extra copies require additional payment.",
    perCopy: "Per copy",
    extraCopies: "Extra copies",
    addlFee: "Additional fee",
    invoice: "Invoice",
    invoiceHint: "First print is already paid. Pay only for extra copies.",
    paymentMethod: "Payment method",
    cancel: "Cancel",
    payAndContinue: "Pay & Print →",
    continue: "Print →",
    preparing: "Preparing...",
    empty: "Empty",
    frameHint: "Swipe the photo to change the frame",
    prevFrame: "Previous frame",
    nextFrame: "Next frame",
    background: "Background",
    copies: "Copies",
    firstIncluded: "First print included.",
    eachExtra: "each extra copy",
  },
  tl: {
    tone: "Tono",
    frame: "Frame",
    quantityTitle: "Dami ng prints",
    quantityHint: "Bayad na ang unang print. Kailangan ng bayad sa karagdagang kopya.",
    perCopy: "Bawat kopya",
    extraCopies: "Dagdag na kopya",
    addlFee: "Karagdagang bayad",
    invoice: "Resibo",
    invoiceHint: "Bayad na ang unang print. Magbayad lang para sa dagdag na kopya.",
    paymentMethod: "Paraan ng bayad",
    cancel: "Kanselahin",
    payAndContinue: "Magbayad at Magpatuloy →",
    continue: "Magpatuloy →",
    preparing: "Inehanda...",
    empty: "Wala",
    frameHint: "I-swipe ang litrato para palitan ang frame",
    prevFrame: "Nakaraang frame",
    nextFrame: "Susunod na frame",
    background: "Background",
    copies: "Kopya",
    firstIncluded: "Kasama na ang unang print.",
    eachExtra: "bawat dagdag na kopya",
  },
};

// Settings store Filipino as "fil"; these strings are keyed "tl".
const LOCALE_ALIASES = { fil: "tl", filipino: "tl", tagalog: "tl" };
function resolveLocale(code) {
  const key = String(code || "en").toLowerCase();
  return LOCALES[LOCALE_ALIASES[key] ?? key] || LOCALES.en;
}

const TONEEFFECTS = [
  { id: "normal",  label: { en: "Normal",       tl: "Normal" } },
  { id: "vivid",   label: { en: "Vivid",         tl: "Maliwanag" } },
  { id: "soft",    label: { en: "Soft",           tl: "Malambot" } },
  { id: "dreamy",  label: { en: "Dreamy",         tl: "Panaginip" } },
  { id: "warm",    label: { en: "Warm",           tl: "Mainit" } },
  { id: "cool",    label: { en: "Cool",           tl: "Malamig" } },
  { id: "vintage", label: { en: "Vintage",        tl: "Vintage" } },
  { id: "film",    label: { en: "Film",           tl: "Film" } },
  { id: "sepia",   label: { en: "Sepia",          tl: "Sepia" } },
  { id: "bw",      label: { en: "Black & White",  tl: "Itim at Puti" } },
  { id: "drama",   label: { en: "Drama",          tl: "Drama" } },
  { id: "party",   label: { en: "Party Pop",      tl: "Pista" } },
];

const FRAMES = [
  { id: "white", label: { en: "White", tl: "Puti" }, color: "#ffffff", border: "#000000", borderWidth: 2, padding: 12 },
  { id: "black", label: { en: "Black", tl: "Itim" }, color: "#000000", border: "#ffffff", borderWidth: 2, padding: 12 },
  { id: "pink", label: { en: "Pink", tl: "Rosas" }, color: "#ffb6c1", border: "#2b2b2b", borderWidth: 2, padding: 12 },
  { id: "purple", label: { en: "Purple", tl: "Lila" }, color: "#c3a6ff", border: "#2b2b2b", borderWidth: 2, padding: 12 },
  { id: "pastel-pink", label: { en: "Pastel Pink", tl: "Pastel Rosas" }, color: "#ffd6e7", border: "#2b2b2b", borderWidth: 2, padding: 12 },
  { id: "pastel-blue", label: { en: "Pastel Blue", tl: "Pastel Asul" }, color: "#d6f0ff", border: "#2b2b2b", borderWidth: 2, padding: 12 },
  { id: "pastel-green", label: { en: "Pastel Green", tl: "Pastel Berde" }, color: "#d6ffd6", border: "#2b2b2b", borderWidth: 2, padding: 12 },
  { id: "gold", label: { en: "Gold", tl: "Ginto" }, color: "#fff1c6", border: "#bfa14a", borderWidth: 4, padding: 12 },
  { id: "silver", label: { en: "Silver", tl: "Pilak" }, color: "#f0f0f0", border: "#a3a3a3", borderWidth: 4, padding: 12 },
  { id: "bronze", label: { en: "Bronze", tl: "Bronse" }, color: "#f5e1d1", border: "#b36b3c", borderWidth: 4, padding: 12 },
];

const resolvedWidth = 1200;
const resolvedHeight = 1800;


// Same mapping you use in AdminDashboard
function mapFrameNameToStyleId(name = "") {
  const k = String(name || "").trim().toLowerCase();
  if (k === "white") return "white";
  if (k === "black") return "black";
  if (k === "gold") return "gold";
  if (k === "silver") return "silver";
  if (k === "bronze") return "bronze";
  if (k === "pink") return "pink";
  if (k === "purple") return "purple";
  if (k === "pastel pink") return "pastel-pink";
  if (k === "pastel blue") return "pastel-blue";
  if (k === "pastel green") return "pastel-green";
  return null;
}

function mapToneToEffectId(tone) {
  switch (tone?.id) {
    case "pb-blackwhite": return "bw";
    case "pb-vintage":    return "vintage";
    case "pb-warm":       return "warm";
    case "pb-cool":       return "cool";
    case "pb-bright":
    case "pb-vivid":      return "vivid";
    case "pb-party":      return "party";
    case "pb-soft":       return "soft";
    case "pb-dreamy":     return "dreamy";
    case "pb-drama":      return "drama";
    case "pb-film":       return "film";
    case "pb-sepia":      return "sepia";
    case "pb-normal":     return "normal";
  }
  const k = String(tone?.name || "").trim().toLowerCase();
  if (k.includes("black") && k.includes("white")) return "bw";
  if (k.includes("vintage"))  return "vintage";
  if (k.includes("warm"))     return "warm";
  if (k.includes("cool"))     return "cool";
  if (k.includes("sepia"))    return "sepia";
  if (k.includes("vivid") || k.includes("bright")) return "vivid";
  if (k.includes("party"))    return "party";
  if (k.includes("soft"))     return "soft";
  if (k.includes("dreamy"))   return "dreamy";
  if (k.includes("drama"))    return "drama";
  if (k.includes("film"))     return "film";
  return null;
}

// Build safe Sets from snapshots (prefer canonical ids; fallback to name mapping)
function toAppliedFrameStyleSet(ev) {
  const list = Array.isArray(ev?.appliedFrames) ? ev.appliedFrames : [];
  const ids = list
    .map(f => f?.styleId || mapFrameNameToStyleId(f?.name))
    .filter(Boolean);
  return new Set(ids);
}

function toAppliedToneEffectSet(ev) {
  const list = Array.isArray(ev?.appliedTones) ? ev.appliedTones : [];
  const ids = list
    // Operator-made tones carry their own definition; never match them to a
    // preset by name (a custom "Warm Teal" is not the Warm preset).
    .filter(t => !t?.custom)
    .map(t => t?.effectId || mapToneToEffectId(t))
    .filter(Boolean);
  return new Set(ids);
}

async function composeBurstPrintImage({
  template,
  slots,
  width = 1200,
  height = 1800,
}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const loadImage = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  for (let i = 0; i < template.slots.length; i++) {
    const slot = template.slots[i];
    const photo = slots?.[i];

    if (!slot || !photo?.photoUrl) continue;

    const img = await loadImage(photo.photoUrl);

    const x = slot.x * width;
    const y = slot.y * height;
    const w = slot.w * width;
    const h = slot.h * height;

    const burstCount = 3;
    const gap = 6;
    const miniHeight = (h - gap * (burstCount - 1)) / burstCount;

    for (let b = 0; b < burstCount; b++) {
      const offsetY = y + b * (miniHeight + gap);

      ctx.drawImage(
        img,
        0,
        0,
        img.width,
        img.height,
        x,
        offsetY,
        w,
        miniHeight
      );

      ctx.strokeStyle = "#000000";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, offsetY, w, miniHeight);
    }
  }

  return canvas.toDataURL("image/png");
}

/* ------------------------- Frame overlay for motion ------------------------- */

// The motion clip is built by FFmpeg in main, which reads PNG and JPEG but not
// SVG, and main only accepts base64 data URLs. The built-in frames are SVG data
// URLs: the print draws them fine, but every motion clip using one failed and the
// gallery came back with no video. Anything that is not already a base64 raster
// is drawn onto a canvas at the sheet size and handed over as PNG.
const MOTION_OVERLAY_SIZE = {
  "4x6": [1200, 1800],
  "2x6": [600, 1800],
  "6x4": [1800, 1200],
  "6x2": [1800, 600],
};

async function overlayForMotion(src, layout) {
  if (!src) return null;
  const value = String(src);
  if (/^data:image\/(png|jpe?g|webp);base64,/i.test(value)) return value;
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("overlay image did not load"));
      el.src = value;
    });
    const [w, h] = MOTION_OVERLAY_SIZE[String(layout || "").toLowerCase()] ||
      [img.naturalWidth || 1200, img.naturalHeight || 1800];
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/png");
  } catch (err) {
    console.warn("[motion] frame overlay could not be prepared:", err?.message || err);
    return null;
  }
}

/**
 * The motion clip takes one overlay. With a template design (text and images,
 * design mode) the design is laid over the frame first; without one this is
 * exactly overlayForMotion.
 */
async function motionOverlay(frameSrc, designSrc, layout) {
  if (!designSrc) return overlayForMotion(frameSrc, layout);
  const [w, h] = MOTION_OVERLAY_SIZE[String(layout || "").toLowerCase()] || [1200, 1800];
  try {
    return await mergeOverlays(frameSrc, designSrc, w, h);
  } catch (err) {
    console.warn("[motion] design overlay could not be prepared:", err?.message || err);
    return overlayForMotion(frameSrc, layout);
  }
}

/* ---------------------------- Compose Print Image ---------------------------- */

async function composePrintImage({
  layout = "4x6",
  dpi = 300,
  frame,
  tone,     // "normal" | "bw" | etc. (id used with TONE_FILTERS)
  toneSpec = null, // operator-made tone { css, lut, strength } from utils/toneSpec; overrides tone
  slots,
  photos,
  watermark = false,
  designOverlay = null, // template design (design mode): drawn over the frame
}) {
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  // Apply tone to an image on an offscreen canvas

  function applyTone(offCtx, w, h, toneFilter) {
    if (!toneFilter || toneFilter === "none") return;

    const imageData = offCtx.getImageData(0, 0, w, h);
    const data = imageData.data;

    // Parse supported filters from the CSS-like string
    const toBW = /\bgrayscale\(\s*1\s*\)/.test(toneFilter);

    const brightnessMatch = toneFilter.match(/brightness\(\s*([^)]+)\s*\)/);
    const brightnessFactor = brightnessMatch ? parseFloat(brightnessMatch[1]) : 1;

    const contrastMatch = toneFilter.match(/contrast\(\s*([^)]+)\s*\)/);
    const contrastFactor = contrastMatch ? parseFloat(contrastMatch[1]) : 1;

    const sepiaMatch = toneFilter.match(/sepia\(\s*([^)]+)\s*\)/);
    const sepiaAmount = sepiaMatch ? Math.min(Math.max(parseFloat(sepiaMatch[1]), 0), 1) : 0;

    const hueMatch = toneFilter.match(/hue-rotate\(\s*([^)]+)\s*deg\s*\)/);
    const hueRotateDeg = hueMatch ? parseFloat(hueMatch[1]) : 0;

    const satMatch = toneFilter.match(/saturate\(\s*([^)]+)\s*\)/);
    const saturateFactor = satMatch ? parseFloat(satMatch[1]) : 1;

    // Helpers: RGB <-> HSL
    function rgbToHsl(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      let h = 0, s = 0; const l = (max + min) / 2;

      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
          case r: h = (g - b) / d + (g < b ? 6 : 0); break;
          case g: h = (b - r) / d + 2; break;
          case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
      }
      return [h, s, l];
    }
    function hslToRgb(h, s, l) {
      let r, g, b;
      if (s === 0) {
        r = g = b = l; // achromatic
      } else {
        const hue2rgb = (p, q, t) => {
          if (t < 0) t += 1;
          if (t > 1) t -= 1;
          if (t < 1 / 6) return p + (q - p) * 6 * t;
          if (t < 1 / 2) return q;
          if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
          return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1 / 3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1 / 3);
      }
      return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
    }

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i], g = data[i + 1], b = data[i + 2];

      // Grayscale
      if (toBW) {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        r = g = b = gray;
      }

      // Sepia (blend with amount)
      if (sepiaAmount > 0) {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b;
        const sg = 0.349 * r + 0.686 * g + 0.168 * b;
        const sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r = r * (1 - sepiaAmount) + sr * sepiaAmount;
        g = g * (1 - sepiaAmount) + sg * sepiaAmount;
        b = b * (1 - sepiaAmount) + sb * sepiaAmount;
      }

      // Hue-rotate + Saturate via HSL
      if (hueRotateDeg !== 0 || saturateFactor !== 1) {
        let [h, s, l] = rgbToHsl(r, g, b);
        if (hueRotateDeg !== 0) {
          h = (h + (hueRotateDeg / 360)) % 1;
          if (h < 0) h += 1;
        }
        if (saturateFactor !== 1) {
          s = Math.min(Math.max(s * saturateFactor, 0), 1);
        }
        [r, g, b] = hslToRgb(h, s, l);
      }

      // Brightness (applied before contrast, matching CSS filter order)
      if (brightnessFactor !== 1) {
        r *= brightnessFactor;
        g *= brightnessFactor;
        b *= brightnessFactor;
      }

      // Contrast
      if (contrastFactor !== 1) {
        r = 128 + (r - 128) * contrastFactor;
        g = 128 + (g - 128) * contrastFactor;
        b = 128 + (b - 128) * contrastFactor;
      }

      // Clamp
      data[i] = Math.max(0, Math.min(255, r));
      data[i + 1] = Math.max(0, Math.min(255, g));
      data[i + 2] = Math.max(0, Math.min(255, b));
    }

    offCtx.putImageData(imageData, 0, 0);
  }

  function heightFitScale(containerH, imageH) {
    if (!containerH || !imageH) return 1;
    return containerH / imageH;
  }

  function clampOffsetsPx(offsetX, offsetY, imgW, imgH, boxW, boxH, finalScale) {
    const dispW = imgW * finalScale;
    const dispH = imgH * finalScale;

    const maxX = Math.max(0, (dispW - boxW) / 2);
    const maxY = Math.max(0, (dispH - boxH) / 2);

    return {
      x: Math.min(Math.max(offsetX, -maxX), maxX),
      y: Math.min(Math.max(offsetY, -maxY), maxY),
    };
  }

  const toneFilter = toneSpec ? (toneSpec.css || "none") : (TONE_FILTERS[tone] || "none");

  // Sizes in pixels at given dpi
  const SHEET_4x6 = { w: 4 * dpi, h: 6 * dpi };  // 1200 x 1800
  const SHEET_6x4 = { w: 6 * dpi, h: 4 * dpi };  // 1800 x 1200
  const STRIP_2x6 = { w: 2 * dpi, h: 6 * dpi };  // 600  x 1800
  const STRIP_6x2 = { w: 6 * dpi, h: 2 * dpi };  // 1800 x 600

  // Render a single "print area" (frame + slots) to a canvas of given size
  async function renderFramedAreaToCanvas(areaW, areaH) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = areaW;
    canvas.height = areaH;

    // ✅ Detect overlay presence (from activeFrame.overlay) across all supported layouts
    const hasOverlay = !!(
      frame?.overlay?.["4x6"] ||
      frame?.overlay?.["2x6"] ||
      frame?.overlay?.["6x4"] ||
      frame?.overlay?.["6x2"]
    );

    // Background: prefer picked single color if provided; else respect Admin bg-color intent.
    // Never use a gradient here (single color only).
    const selected =
      frame?.pickedBgHex ||
      frame?.selectedColor ||
      (Array.isArray(frame?.bgHexes) ? frame.bgHexes[0] : null);

    const motionLikeBg =
      selected ||
      frame?.color ||
      "#ffffff";

    ctx.fillStyle = motionLikeBg;
    ctx.fillRect(0, 0, areaW, areaH);

    // Border only when not overlaying
    if ((frame.borderWidth || 0) > 0 && !hasOverlay) {
      ctx.strokeStyle = frame.border || "#000000";
      ctx.lineWidth = frame.borderWidth;
      ctx.strokeRect(0, 0, areaW, areaH);
    }

    // Inner padded area
    const pad = 0;
    const innerX = 0;
    const innerY = 0;
    const innerW = areaW;
    const innerH = areaH;

    for (const slot of slots || []) {
      // Clone slots share a photo with their source; use source's photo, slot's own position
      const photoSource = slot?.sourceSlotId
        ? ((slots || []).find(s => s.id === slot.sourceSlotId) ?? slot)
        : slot;

      const src =
        photoSource?.photoUrl ??
        (() => {
          const i = Number(photoSource?.photoIndex);
          return Number.isFinite(i) && i >= 0 && i < photos.length
            ? photos[i]
            : null;
        })();

      if (!src) continue;

      const img = await loadImage(src);

      // Slot rect in INNER area
      const sx = innerX + (slot.x ?? 0) * innerW;
      const sy = innerY + (slot.y ?? 0) * innerH;
      const sw = (slot.w ?? 0.25) * innerW;
      const sh = (slot.h ?? 0.25) * innerH;

      const rot = ((slot.rotation ?? 0) * Math.PI) / 180;
      const cx = sx + sw / 2;
      const cy = sy + sh / 2;

      // Match final-motion exactly:
      // 1) height-fit first
      // 2) apply user zoom
      // 3) place on working canvas with raw offsets (NO clamp)
      // 4) crop centered slot window
      // 5) rotate cropped slot tile and place on sheet
      const baseScale = sh / img.naturalHeight;
      const userScale = Math.max(1, Number(slot?.transform?.scale ?? 1));
      const finalScale = baseScale * userScale;

      const rawOffsetX = Number(slot?.transform?.offsetX ?? 0);
      const rawOffsetY = Number(slot?.transform?.offsetY ?? 0);

      const drawW = Math.round(img.naturalWidth * finalScale);
      const drawH = Math.round(img.naturalHeight * finalScale);

      // Build scaled/tone-applied source first
      const scaled = document.createElement("canvas");
      scaled.width = Math.max(1, drawW);
      scaled.height = Math.max(1, drawH);
      const sctx = scaled.getContext("2d");
      sctx.drawImage(img, 0, 0, scaled.width, scaled.height);
      applyTone(sctx, scaled.width, scaled.height, toneFilter);
      if (toneSpec?.lut) {
        const pixels = sctx.getImageData(0, 0, scaled.width, scaled.height);
        applyLutToPixels(pixels.data, toneSpec.lut, toneSpec.strength);
        sctx.putImageData(pixels, 0, 0);
      }

      // Match ffmpeg pad=max(iw,w):max(ih,h)
      const padW = Math.max(drawW, Math.round(sw));
      const padH = Math.max(drawH, Math.round(sh));

      // Match ffmpeg pad x/y:
      const placeX = Math.max(0, (padW - drawW) / 2 + rawOffsetX);
      const placeY = Math.max(0, (padH - drawH) / 2 + rawOffsetY);

      const placed = document.createElement("canvas");
      placed.width = Math.max(1, Math.round(padW));
      placed.height = Math.max(1, Math.round(padH));
      const pctx = placed.getContext("2d");

      // transparent working canvas
      pctx.clearRect(0, 0, placed.width, placed.height);
      pctx.drawImage(scaled, placeX, placeY);

      // Match ffmpeg crop centered back to slot size
      const cropX = Math.max(0, (placed.width - sw) / 2);
      const cropY = Math.max(0, (placed.height - sh) / 2);

      const slotTile = document.createElement("canvas");
      slotTile.width = Math.max(1, Math.round(sw));
      slotTile.height = Math.max(1, Math.round(sh));
      const tctx = slotTile.getContext("2d");
      tctx.clearRect(0, 0, slotTile.width, slotTile.height);
      tctx.drawImage(
        placed,
        cropX, cropY, sw, sh,
        0, 0, sw, sh
      );

      // Now rotate the already-cropped slot tile, same stage order as motion
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.drawImage(slotTile, -sw / 2, -sh / 2, sw, sh);
      ctx.restore();
    }

    // ✅ TOP OVERLAY — draw after all slots, before returning canvas
    if (hasOverlay) {
      const layoutKey = String(layout).toLowerCase();
      const ovSrc =
        frame?.overlay?.[layoutKey] ||
        // sensible fallbacks when a specific overlay is missing
        (layoutKey === "2x6" ? frame?.overlay?.["4x6"] : null) ||
        (layoutKey === "6x2" ? frame?.overlay?.["6x4"] : null) ||
        frame?.overlay?.["4x6"] ||
        frame?.overlay?.["2x6"] ||
        frame?.overlay?.["6x4"] ||
        frame?.overlay?.["6x2"];

      if (ovSrc) {
        const ovImg = await loadImage(ovSrc);
        // Stretch to full area; switch to contain/cover math if desired
        ctx.drawImage(ovImg, 0, 0, areaW, areaH);
      }
    }

    // Template design (text and images) above the frame. Drawn per strip, so a
    // 2x6 or 6x2 strip doubled onto its sheet carries it on both copies.
    if (designOverlay) {
      const designImg = await loadImage(designOverlay);
      ctx.drawImage(designImg, 0, 0, areaW, areaH);
    }

    if (watermark) {
      drawTrialWatermark(ctx, areaW, areaH);
    }

    return canvas;
  }


  const layoutKey = String(layout).toLowerCase();

  if (layoutKey === "2x6") {
    // Build one 2x6 strip and place two on a 4x6 sheet from top-left
    const stripCanvas = await renderFramedAreaToCanvas(STRIP_2x6.w, STRIP_2x6.h);

    const final = document.createElement("canvas");
    final.width = SHEET_4x6.w;
    final.height = SHEET_4x6.h;
    const fctx = final.getContext("2d");

    const sheetBg = frame?.pickedBgHex || frame?.selectedColor || frame?.color || "#ffffff";
    fctx.fillStyle = sheetBg;
    fctx.fillRect(0, 0, final.width, final.height);

    const leftX = 0;
    const rightX = STRIP_2x6.w;
    const topY = 0;

    fctx.drawImage(stripCanvas, leftX, topY);
    fctx.drawImage(stripCanvas, rightX, topY);

    fctx.strokeStyle = "rgba(0,0,0,0.15)";
    fctx.lineWidth = 2;
    const midX = STRIP_2x6.w;
    fctx.beginPath();
    fctx.moveTo(midX, 0);
    fctx.lineTo(midX, STRIP_2x6.h);
    fctx.stroke();

    if (watermark) {
      drawTrialWatermark(fctx, final.width, final.height);
    }

    return final.toDataURL("image/png");
  }

  if (layoutKey === "6x2") {
    // Build one 6x2 strip and place two on a 6x4 sheet from top-left
    const stripCanvas = await renderFramedAreaToCanvas(STRIP_6x2.w, STRIP_6x2.h);

    const final = document.createElement("canvas");
    final.width = SHEET_6x4.w;
    final.height = SHEET_6x4.h;
    const fctx = final.getContext("2d");

    const sheetBg = frame?.pickedBgHex || frame?.selectedColor || frame?.color || "#ffffff";
    fctx.fillStyle = sheetBg;
    fctx.fillRect(0, 0, final.width, final.height);

    const leftX = 0;
    const topY = 0;
    const bottomY = STRIP_6x2.h;

    fctx.drawImage(stripCanvas, leftX, topY);
    fctx.drawImage(stripCanvas, leftX, bottomY);

    fctx.strokeStyle = "rgba(0,0,0,0.15)";
    fctx.lineWidth = 2;
    const midY = STRIP_6x2.h;
    fctx.beginPath();
    fctx.moveTo(0, midY);
    fctx.lineTo(STRIP_6x2.w, midY);
    fctx.stroke();

    if (watermark) {
      drawTrialWatermark(fctx, final.width, final.height);
    }

    return final.toDataURL("image/png");
  }

  if (layoutKey === "6x4") {
    // Render a single 6x4 postcard
    const sheetCanvas = await renderFramedAreaToCanvas(SHEET_6x4.w, SHEET_6x4.h);
    return sheetCanvas.toDataURL("image/png");
  }

  // Default 4x6 postcard
  const sheetCanvas = await renderFramedAreaToCanvas(SHEET_4x6.w, SHEET_4x6.h);
  return sheetCanvas.toDataURL("image/png");
}

/* ---------------------------- Main Component ---------------------------- */
export default function FrameFilterScreen({
  eventId,
  sessionId = "default",
  countdownStart = 45,
  templateSelection,
  photos: photosProp,
  watermark = false,
  galleryEnabled = false,
  onNext,
  event = null,
  // False when another screen (stickers, save destination) comes before
  // printing, so the button says Next instead of promising a print.
  printsNext = true,
}) {
  const api = typeof window !== "undefined" ? window.electron ?? window.api ?? null : null;
  const { isPortrait, isUnsupported } = useLayout();

  const [timeLeft, setTimeLeft] = useState(countdownStart);
  // Event resolution
  const [currentEvent, setCurrentEvent] = useState(event ?? null);
  const [globalAppearance, setGlobalAppearance] = useState(null);
  const [globalSettings, setGlobalSettings] = useState(null);

  // Global frames (uploaded in Admin)
  const [allFrames, setAllFrames] = useState([]);
  const [framesLoading, setFramesLoading] = useState(true);
  const [framesLoadError, setFramesLoadError] = useState(false);
  // Frames change by swiping the print; the direction drives the slide-in.
  const swipeRef = useRef(null);
  const [frameDir, setFrameDir] = useState(0);

  const loadFrames = useCallback(async () => {
    if (!api?.getFrames) { setFramesLoading(false); return; }
    setFramesLoading(true);
    setFramesLoadError(false);
    try {
      const list = await api.getFrames();
      setAllFrames(Array.isArray(list) ? list : []);
    } catch (e) {
      console.warn("getFrames failed:", e);
      setFramesLoadError(true);
    } finally {
      setFramesLoading(false);
    }
  }, [api]);

  useEffect(() => { loadFrames(); }, [loadFrames]);

  // Robust normalizedLayout: allow 4x6, 2x6, 6x4, 6x2 
  const normalizedLayout = useMemo(() => {
    const raw =
      templateSelection?.previewMeta?.layout ??
      templateSelection?.layout ??
      "4x6";

    const key = String(raw).toLowerCase();
    return ["4x6", "2x6", "6x4", "6x2"].includes(key) ? key : "4x6";
  }, [templateSelection?.previewMeta?.layout, templateSelection?.layout]);

  // Fix initial template state: make slots safe
  const [template, setTemplate] = useState(() => ({
    id: templateSelection?.id ?? "",
    name: templateSelection?.name ?? "",
    slots: templateSelection?.slots ?? [],
    layout:
      templateSelection?.previewMeta?.layout ??
      templateSelection?.layout ??
      "4x6",
  }));

  const resolvedLayoutConfig = useMemo(() => {
    const rawSlots =
      (Array.isArray(template?.slots) && template.slots.length > 0
        ? template.slots
        : templateSelection?.slots) || [];

    const slotVideoMap = rawSlots.map((slot, finalIndex) => {
      // Clone slots inherit their source slot's photo index
      if (slot?.sourceSlotId) {
        const src = rawSlots.find(s => s.id === slot.sourceSlotId);
        if (src) {
          return Number.isInteger(src?.photoIndex) ? src.photoIndex :
            Number.isInteger(src?.sourceIndex) ? src.sourceIndex :
              Number.isInteger(src?.slotIndex) ? src.slotIndex :
                finalIndex;
        }
      }
      const mapped =
        Number.isInteger(slot?.photoIndex) ? slot.photoIndex :
          Number.isInteger(slot?.sourceIndex) ? slot.sourceIndex :
            Number.isInteger(slot?.slotIndex) ? slot.slotIndex :
              finalIndex;

      return mapped;
    });

    return {
      layoutKey: normalizedLayout,
      width: resolvedWidth,
      height: resolvedHeight,
      slots: rawSlots,
      slotVideoMap,
    };
  }, [normalizedLayout, templateSelection?.slots, template?.slots]);


  const templateAttachedIds = useMemo(() => {
    const ids = templateSelection?.previewMeta?.attachedFrameIds;
    return Array.isArray(ids) ? new Set(ids) : new Set();
  }, [templateSelection]);

  const templateActiveFrameId = templateSelection?.previewMeta?.activeFrameId ?? null;

  const framesForTemplate = useMemo(() => {
    if (!templateAttachedIds.size) return [];
    const layoutKey = normalizedLayout;

    // Build a quick lookup of per-event applied frame settings
    const eventAppliedMap = new Map(
      (currentEvent?.appliedFrames ?? []).map(af => [String(af.id), af])
    );

    return allFrames

      .filter(f => templateAttachedIds.has(f.id))
      .map(f => {

        const ev = eventAppliedMap.get(String(f.id)) ?? null;
        // Prefer per-event settings when present; fallback to global frame (rare)
        const useBgColor = !!(ev?.useBgColor && (
          (Array.isArray(ev?.palette?.colors) && ev.palette.colors.length > 0) ||
          !!ev?.selectedColor
        ));
        const palette = ev?.palette ?? f?.palette ?? null;
        const selectedColor = ev?.selectedColor ?? f?.selectedColor ?? null;
        const bgHexes = selectedColor
          ? [selectedColor]
          : (Array.isArray(palette?.colors) ? palette.colors.filter(Boolean) : []);

        return {
          id: f.id,
          kind: "custom-overlay",
          label: { en: f.name ?? "Frame", tl: f.name ?? "Frame" },
          styleId: null,
          overlay: {
            "4x6": f?.previews?.["4x6"]?.originalDataUrl ?? null,
            "2x6": f?.previews?.["2x6"]?.originalDataUrl ?? null,
            "6x4": f?.previews?.["6x4"]?.originalDataUrl ?? null,
            "6x2": f?.previews?.["6x2"]?.originalDataUrl ?? null
          },
          useBgColor,
          palette,
          selectedColor,
          bgHexes,
        };
      })

      .filter(entry => !!entry.overlay?.[layoutKey]);
  }, [allFrames, currentEvent, templateAttachedIds, normalizedLayout]);

  const customFramesToShow = useMemo(() => {
    const list = Array.isArray(currentEvent?.appliedFrames) ? currentEvent.appliedFrames : [];

    return list.map((af) => {
      const styleId = af?.styleId || mapFrameNameToStyleId(af?.name);

      const overlay4x6 = af?.previews?.["4x6"]?.originalDataUrl || null;
      const overlay2x6 = af?.previews?.["2x6"]?.originalDataUrl || null;
      const overlay6x4 = af?.previews?.["6x4"]?.originalDataUrl || null;
      const overlay6x2 = af?.previews?.["6x2"]?.originalDataUrl || null;

      const hasOverlay = !!(overlay4x6 || overlay2x6 || overlay6x4 || overlay6x2);

      const paletteHexes = af?.selectedColor
        ? [af.selectedColor]
        : Array.isArray(af?.palette?.colors)
          ? af.palette.colors.filter(Boolean)
          : [];

      return {
        id: hasOverlay ? `overlay-${af.id}` : (styleId ? styleId : `name-${af.id}`),
        kind: hasOverlay ? "custom-overlay" : (styleId ? "style" : "name-only"),
        label: { en: af?.name || "Frame", tl: af?.name || "Frame" },
        styleId,
        overlay: { "4x6": overlay4x6, "2x6": overlay2x6, "6x4": overlay6x4, "6x2": overlay6x2 },
        useBgColor: !!(af?.useBgColor && paletteHexes.length),
        palette: af?.palette ?? null,
        selectedColor: af?.selectedColor ?? null,
        bgHexes: paletteHexes,
      };
    });
  }, [currentEvent]);

  const saveComposedOutput = async (composedDataUrl) => {
    if (!api?.saveFinalPng) {
      return { ok: true, fileUrl: null, savedPath: null };
    }

    const result = await api.saveFinalPng({
      imageData: composedDataUrl,
      eventId,
      sessionId: sessionId || "default",
      filename: `final_composed_${Date.now()}.png`,
    });

    if (!result?.ok) {
      throw new Error(result?.error || "Failed to save final output");
    }

    return result;
  };

  // And keep the useEffect as you had it (already safe)
  useEffect(() => {
    setTemplate(
      templateSelection
        ? {
          id: templateSelection.id ?? "",
          name: templateSelection.name ?? "",
          slots: templateSelection?.slots ?? [],
          layout:
            templateSelection?.previewMeta?.layout ??
            templateSelection?.layout ??
            "4x6",
        }
        : { id: "", slots: [], layout: "4x6" }
    );
  }, [templateSelection]);

  // IDs applied in AdminDashboard → Event
  const appliedFrameIds = useMemo(() => {
    return new Set(currentEvent?.appliedFrames?.map(f => f.id) ?? []);
  }, [currentEvent]);

  const appliedToneIds = useMemo(() => {
    return new Set(currentEvent?.appliedTones?.map(t => t.id) ?? []);
  }, [currentEvent]);

  // ---------- Allowed sets & filtered lists ----------
  const appliedFrameStyleIds = useMemo(
    () => toAppliedFrameStyleSet(currentEvent),
    [currentEvent]
  );
  const appliedToneEffectIds = useMemo(
    () => toAppliedToneEffectSet(currentEvent),
    [currentEvent]
  );

  const styleFramesSubset = useMemo(() => {
    if (!currentEvent) return FRAMES;
    if (appliedFrameStyleIds.size === 0) return FRAMES;
    const filtered = FRAMES.filter(f => appliedFrameStyleIds.has(f.id));
    return filtered.length ? filtered : FRAMES;
  }, [currentEvent, appliedFrameStyleIds]);

  const framesToShow = useMemo(() => {
    // Show ONLY frames attached to the selected template.
    // If none are attached, return [] and the UI will render a warning.
    return framesForTemplate;
  }, [framesForTemplate]);

  // Load photos
  const [photos, setPhotos] = useState([]);

  // UI state
  const [tone, setTone] = useState("normal"); // "normal" | "bw"
  const [frameId, setFrameId] = useState(templateActiveFrameId ?? null);

  useEffect(() => {
    if (!templateActiveFrameId) return;
    if (framesToShow.some(f => f.id === templateActiveFrameId)) {
      setFrameId(templateActiveFrameId);
    }
  }, [templateActiveFrameId, framesToShow]);

  useEffect(() => {
    if (framesToShow.length === 0) return;
    if (!framesToShow.some(f => f.id === frameId)) {
      setFrameId(framesToShow[0].id);
    }
  }, [framesToShow, frameId]);

  const [pickedBgHex, setPickedBgHex] = useState(null);

  // Print quantity: ONLY for business + perPhoto. Otherwise forced to 1 and hidden.
  const [quantity, setQuantity] = useState(1);

  const [isPreparing, setIsPreparing] = useState(false);
  const [isComposing, setIsComposing] = useState(false);
  const [error, setError] = useState("");

  // Pop-up invoice/payment state
  const [popupOpen, setPopupOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState(null); // "cash" | "gateway"
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  // Pop-up QR state (mirrors PaymentScreen gateway flow)
  const [popupQrDataUrl, setPopupQrDataUrl] = useState(null);
  const [popupQrLoading, setPopupQrLoading] = useState(false);
  const [popupQrError, setPopupQrError] = useState(null);
  const [popupQrSourceId, setPopupQrSourceId] = useState(null);
  const [popupPaymentConfirmed, setPopupPaymentConfirmed] = useState(false);
  const popupQrActiveRef = useRef(false);

  // ---------- Event resolution ----------
  const [resolvedEventId, setResolvedEventId] = useState(eventId);

  // If parent didn’t pass an event, read the persisted currentEventId
  useEffect(() => {
    (async () => {
      if (event || !api?.getCurrentEventId) return;
      try {
        const id = await api.getCurrentEventId();
        if (id) setResolvedEventId(id);
      } catch (e) {
        console.warn("getCurrentEventId failed:", e);
      }
    })();
  }, [api, event]);

  // Load the event using resolvedEventId (or use the provided event prop)
  useEffect(() => {
    (async () => {
      if (event) { setCurrentEvent(event); return; }
      if (!api?.getEvents) return;
      try {
        const evts = await api.getEvents();
        const found = Array.isArray(evts)
          ? (evts.find(e => e?.id === resolvedEventId) || evts[0])
          : null;
        setCurrentEvent(found || null);
      } catch (err) {
        console.warn("Failed to load events:", err);
        setCurrentEvent(null);
      }
    })();
  }, [api, event, resolvedEventId]);

  // Operator-made tones (slider adjustments or imported LUTs) applied to this
  // event. Each carries its definition, so it renders on any booth PC.
  const customToneOptions = useMemo(() => {
    const list = Array.isArray(currentEvent?.appliedTones) ? currentEvent.appliedTones : [];
    return list
      .filter(t => t?.custom && t?.id)
      .map(t => ({
        id: `custom:${t.id}`,
        label: { en: t.name || "Custom", tl: t.name || "Custom" },
        spec: resolveCustomSpec(t.custom),
        stored: t.custom,
      }))
      .filter(t => t.spec);
  }, [currentEvent]);

  const toneEffectsToShow = useMemo(() => {
    // With nothing applied the booth offers every preset, as before. Applying
    // only custom tones offers just those.
    let presets = TONEEFFECTS;
    if (currentEvent && appliedToneEffectIds.size > 0) {
      const filtered = TONEEFFECTS.filter(t => appliedToneEffectIds.has(t.id));
      presets = filtered.length ? filtered : TONEEFFECTS;
    } else if (customToneOptions.length > 0) {
      presets = [];
    }
    return [...presets, ...customToneOptions];
  }, [currentEvent, appliedToneEffectIds, customToneOptions]);

  const activeCustomTone = useMemo(
    () => customToneOptions.find(t => t.id === tone) || null,
    [customToneOptions, tone]
  );

  // Keep selected tone valid as filters change
  useEffect(() => {
    if (toneEffectsToShow.length && !toneEffectsToShow.some(t => t.id === tone)) {
      setTone(toneEffectsToShow[0].id);
    }
  }, [toneEffectsToShow, tone]);

  // Keep selections valid as lists change (you already have similar guards)
  useEffect(() => {
    if (framesToShow.length && !framesToShow.some(f => f.id === frameId)) {
      setFrameId(framesToShow[0].id);
    }
  }, [framesToShow, frameId]);

  // Text and images the operator added to this template (design mode), as one
  // transparent image prepared when the template was saved. Null otherwise.
  const designOverlay = useMemo(() => templateDesignOverlay(templateSelection), [templateSelection]);

  const activeFrame = useMemo(() => {
    // If nothing is attached/selected, return null to represent "no frame".
    const entry = framesToShow.find(f => f.id === frameId);
    if (!entry) return null;
    if (entry.kind === "style") {
      const base = FRAMES.find(f => f.id === entry.styleId) ?? FRAMES[0];
      return { ...base, overlay: null, kind: "style", useBgColor: false, bgHexes: null, selectedColor: null };
    }
    const base = FRAMES.find(f => f.id === entry.styleId) ?? FRAMES[0];
    return {
      ...base,
      id: entry.id,
      label: entry.label,
      overlay: entry.overlay,
      kind: entry.kind,
      useBgColor: !!entry.useBgColor,
      bgHexes: Array.isArray(entry.bgHexes) ? entry.bgHexes : null,
      selectedColor: entry.selectedColor ?? null,
    };
  }, [frameId, framesToShow]);

  const toneFilter = useMemo(
    () => (activeCustomTone ? activeCustomTone.spec.css : (TONE_FILTERS[tone] ?? TONE_FILTERS.normal)),
    [tone, activeCustomTone]
  );

  // The tone as main needs it to tone the guest's clips like the print
  // (shared/toneFilters.js): the filter string, plus the stored LUT if any.
  const outputToneSpec = useMemo(() => ({
    css: toneFilter,
    lut: activeCustomTone?.stored?.kind === "lut" ? activeCustomTone.stored.lut : null,
    strength: activeCustomTone?.spec?.strength ?? 1,
  }), [toneFilter, activeCustomTone]);

  // Ensure selected frame is within allowed list; else default to first allowed
  useEffect(() => {
    if (framesToShow.length && !framesToShow.some(f => f.id === frameId)) {
      setFrameId(framesToShow[0].id);
    }
  }, [framesToShow, frameId]);


  useEffect(() => {
    const first = activeFrame?.selectedColor ?? activeFrame?.bgHexes?.[0] ?? null;
    setPickedBgHex(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFrame?.id]);


  // Derived per-language dictionary
  const langCode =
    currentEvent?.settings?.language ??
    globalSettings?.language ??
    "en";
  const t = resolveLocale(langCode);

  const hasAutoProceededRef = useRef(false);
  const isAutoProceedingRef = useRef(false);
  const pendingComposedRef = useRef(null);
  const pendingComposedBurstRef = useRef(null);

  useEffect(() => {
    (async () => {
      if (!api) return;
      try {
        const [a, s] = await Promise.all([
          api.getAppearance?.(),
          api.getSettings?.(),
        ]);
        if (a) setGlobalAppearance(a);
        if (s) setGlobalSettings(s);
      } catch (err) {
        console.warn("Failed to load appearance/settings:", err);
      }
    })();
  }, [api]);

  // After currentEvent resolves, ensure selections are valid
  useEffect(() => {
    if (!currentEvent) return;
    if (framesToShow.length && !framesToShow.some(f => f.id === frameId)) {
      setFrameId(framesToShow[0].id);
    }
    if (toneEffectsToShow.length && !toneEffectsToShow.some(t => t.id === tone)) {
      setTone(toneEffectsToShow[0].id);
    }
  }, [currentEvent, framesToShow, toneEffectsToShow]);


  /* ------------------------------------------------------------------ */
  /* Appearance resolution                                               */
  /* ------------------------------------------------------------------ */
  const appearance = useMemo(() => {
    const evApp = currentEvent?.appearance || {};
    const gApp = globalAppearance || {};
    const merged = { ...DEFAULT_APPEARANCE, ...gApp, ...evApp };

    return {
      ...merged,
      logoPath: merged.logoPath ? normalizeToFileUrl(merged.logoPath) : null,
      backgroundMediaPath: merged.backgroundMediaPath
        ? normalizeToFileUrl(merged.backgroundMediaPath)
        : null,
    };
  }, [currentEvent, globalAppearance]);

  const {
    boothName,
    tagline,
    headerFont,
    generalFont,
    headerFontColor,
    generalFontColor,
    bgColor,
    logoPath,
    logoSize,
    backgroundMediaPath,
    buttonBgColor, buttonHoverColor, buttonFontColor, buttonFont,
  } = appearance;
  const logoScale = (logoSize ?? 100) / 100;


  // Load fonts like AdminDashboard
  useEffect(() => {
    loadGoogleFont(headerFont);
    loadGoogleFont(generalFont);
    loadGoogleFont(buttonFont);
  }, [headerFont, generalFont, buttonFont]);


  /* ------------------------------------------------------------------ */
  /* Pricing rules (per your requirements)                               */
  /* - Allow extra copies ONLY when: Business + perPhoto                 */
  /* - First print already paid                                          */
  /* - Additional fee = (quantity - 1) * unitPrice                       */
  /* - If NOT allowed, hide quantity and force quantity=1                */
  /* ------------------------------------------------------------------ */
  const appMode = useMemo(() => {
    const ev = currentEvent?.settings?.appMode;
    const g = globalSettings?.appMode;
    return ev ?? g ?? "rental";
  }, [currentEvent, globalSettings]);

  const pricingModel = useMemo(() => {
    const ev = currentEvent?.settings?.business?.pricing?.model;
    const g = globalSettings?.business?.pricing?.model;
    return ev ?? g ?? "perSession";
  }, [currentEvent, globalSettings]);

  const business = useMemo(() => {
    return currentEvent?.settings?.business ?? globalSettings?.business ?? {};
  }, [currentEvent, globalSettings]);

  const paymentEnabled = useMemo(() => {
    return business?.paymentEnabled ?? (appMode === "business");
  }, [business, appMode]);

  const activeGateway = useMemo(() => business?.activeProvider ?? null, [business]);

  const gatewayLabel = useMemo(() => {
    return { paymongo: "PayMongo", stripe: "Stripe", xendit: "Xendit", paypal: "PayPal" }[activeGateway] ?? activeGateway ?? "QR Payment";
  }, [activeGateway]);

  const currency = useMemo(() => {
    const ev = currentEvent?.settings?.business?.pricing?.currency;
    const g = globalSettings?.business?.pricing?.currency;
    return (ev ?? g ?? "PHP");
  }, [currentEvent, globalSettings]);

  const hasCashProvider = useMemo(() => Boolean(business?.payment?.providers?.cash), [business]);
  // Confirming cash for extra copies is an operator action, behind the operator PIN.
  const operatorPinHash = getOperatorPinHash(business);
  const [pinPadOpen, setPinPadOpen] = useState(false);
  // Pulse coin/bill acceptor on this booth, for cash extra copies.
  const popupAcceptorActive = (business?.payment?.cashMode === "hardware") && isPulseAcceptorReady();
  const [acceptorCredit, setAcceptorCredit] = useState(() => getCashCredit().credit);
  useEffect(() => onCashCredit(({ credit }) => setAcceptorCredit(credit)), []);
  const popupAcceptorDoneRef = useRef(false);
  const gatewayConfigured = useMemo(() => Boolean(activeGateway && paymentEnabled), [activeGateway, paymentEnabled]);
  const gatewayCurrencyMatch = useMemo(() => {
    if (!activeGateway) return true;
    const supported = GATEWAY_SUPPORTED_CURRENCIES[activeGateway];
    if (!supported) return true; // unknown gateway — don't restrict
    return supported.includes(String(currency).toUpperCase());
  }, [activeGateway, currency]);
  const hasGatewayProvider = useMemo(() => gatewayConfigured && gatewayCurrencyMatch, [gatewayConfigured, gatewayCurrencyMatch]);

  // Allow extra copies ONLY when Business + payment enabled + perSession
  // The operator can turn extra copies off per event (Session → Pricing →
  // Allow extra copies). Events saved before that switch existed keep them on.
  const extraCopiesSwitch = useMemo(() => {
    const ev = currentEvent?.settings?.business?.pricing?.extraCopiesEnabled;
    const g = globalSettings?.business?.pricing?.extraCopiesEnabled;
    return (ev ?? g ?? true) !== false;
  }, [currentEvent, globalSettings]);

  const allowExtraCopies = useMemo(() => {
    return appMode === "business" && paymentEnabled && pricingModel === "perSession" && extraCopiesSwitch;
  }, [appMode, paymentEnabled, pricingModel, extraCopiesSwitch]);

  // The "unit price" for extra copies in perSession mode.
  // IMPORTANT CHANGE (fix additional fee):
  // Use pricePerPhoto directly (not multiplied by slots) to represent "per print/copy".

  const unitPrice = useMemo(() => {
    const ev = currentEvent?.settings?.business?.pricing?.additionalPrintPrice;
    const g = globalSettings?.business?.pricing?.additionalPrintPrice;
    return Number(ev ?? g ?? 0);
  }, [currentEvent, globalSettings]);

  const taxEnabled = useMemo(() => {
    const ev = currentEvent?.settings?.business?.pricing?.taxEnabled;
    const g = globalSettings?.business?.pricing?.taxEnabled;
    return !!(ev ?? g ?? false);
  }, [currentEvent, globalSettings]);

  const taxRate = useMemo(() => {
    const ev = currentEvent?.settings?.business?.pricing?.taxRate;
    const g = globalSettings?.business?.pricing?.taxRate;
    return Number(ev ?? g ?? 0);
  }, [currentEvent, globalSettings]);

  const baseSessionPrice = useMemo(() => {
    const ev = currentEvent?.settings?.business?.pricing?.pricePerSession;
    const g = globalSettings?.business?.pricing?.pricePerSession;
    return Number(ev ?? g ?? currentEvent?.settings?.price ?? 0);
  }, [currentEvent, globalSettings]);

  // When extra copies are not allowed, force quantity = 1
  useEffect(() => {
    if (!allowExtraCopies) {
      setQuantity(1);
      setPopupOpen(false);
      setPaymentMethod(null);
      pendingComposedRef.current = null;
    }
  }, [allowExtraCopies]);


  // Also clear when main inputs change
  useEffect(() => {
    pendingComposedRef.current = null;
  }, [template, tone, frameId, photos]);

  // A LUT cannot be previewed with a CSS filter, so the preview shows a small
  // copy of each photo with the LUT applied. Rendered once per tone and photo.
  const lutPreviewsRef = useRef({});
  const [, setLutPreviewVersion] = useState(0);

  useEffect(() => {
    const lut = activeCustomTone?.spec?.lut;
    if (!lut) return undefined;
    let cancelled = false;
    const sources = Array.from(new Set([
      ...(photos || []),
      ...((template?.slots || []).map(s => s?.photoUrl)),
    ].filter(Boolean)));

    (async () => {
      for (const src of sources) {
        const key = `${activeCustomTone.id}|${src}`;
        if (lutPreviewsRef.current[key]) continue;
        try {
          const url = await renderLutPreview(src, lut, activeCustomTone.spec.strength);
          if (cancelled) return;
          lutPreviewsRef.current[key] = url;
          setLutPreviewVersion(v => v + 1);
        } catch (err) {
          console.warn("LUT preview failed:", err?.message || err);
        }
      }
    })();

    return () => { cancelled = true; };
  }, [activeCustomTone, photos, template]);

  const previewSrcFor = (src) =>
    (activeCustomTone?.spec?.lut && src && lutPreviewsRef.current[`${activeCustomTone.id}|${src}`]) || src;

  const additionalFee = useMemo(() => {
    if (!allowExtraCopies) return 0;
    return Math.max(0, (quantity - 1) * unitPrice);
  }, [allowExtraCopies, quantity, unitPrice]);

  /* ------------------------------------------------------------------ */
  /* Photos load                                                        */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    (async () => {
      try {
        if (Array.isArray(photosProp) && photosProp.length > 0) {
          setPhotos([...photosProp].map(normalizeToFileUrl));
          return;
        }

        const imgs = await api?.getCapturedPhotos?.(resolvedEventId);

        // 🔧 FIX: ensure oldest → newest
        const ordered = (imgs || []).slice().reverse();

        setPhotos(ordered.map(normalizeToFileUrl));
      } catch (err) {
        console.error("Failed to load photos:", err);
        setPhotos([]);
      }
    })();
  }, [api, resolvedEventId, photosProp]);

  /* ------------------------------------------------------------------ */
  /* Countdown                                                          */
  /* Requirement: when timer hits 0, proceed to next step automatically */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    if (timeLeft <= 0) return;
    const id = setInterval(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearInterval(id);
  }, [timeLeft]);

  // AUTO-PROCEED FIX — prevent firing until composition is done
  useEffect(() => {
    if (timeLeft !== 0) return;

    // If still composing or preparing, WAIT
    if (isComposing || isPreparing) {
      hasAutoProceededRef.current = true;
      return;
    }

    if (hasAutoProceededRef.current) return;
    if (isAutoProceedingRef.current) return;

    isAutoProceedingRef.current = true;
    handlePrimaryAction(true);
  }, [timeLeft, isComposing, isPreparing]);

  const decQty = () => setQuantity((q) => Math.max(1, q - 1));
  const incQty = () => setQuantity((q) => Math.min(10, q + 1));


  /* ------------------------------------------------------------------ */
  /* Popup helpers                                                       */
  /* ------------------------------------------------------------------ */

  // Auto-select method when only one provider is available
  useEffect(() => {
    if (!popupOpen) return;
    if (hasCashProvider && !hasGatewayProvider) setPaymentMethod("cash");
    else if (!hasCashProvider && hasGatewayProvider) setPaymentMethod("gateway");
  }, [popupOpen, hasCashProvider, hasGatewayProvider]);

  // Start gateway QR when gateway method is selected
  useEffect(() => {
    if (!popupOpen || paymentMethod !== "gateway" || popupPaymentConfirmed) return;
    if (popupQrActiveRef.current && popupQrDataUrl && popupQrSourceId) return;

    let cancelled = false;
    popupQrActiveRef.current = true;
    setPopupQrLoading(true);
    setPopupQrError(null);
    setPopupQrDataUrl(null);
    setPopupQrSourceId(null);

    (async () => {
      try {
        const res = await api?.startGatewayPayment?.({ amount: additionalFee, currency, eventId: resolvedEventId });
        if (cancelled) return;
        if (res?.ok && res.qrDataUrl) {
          setPopupQrDataUrl(res.qrDataUrl);
          setPopupQrSourceId(res.sessionId ?? res.orderId ?? null);
        } else {
          setPopupQrError(res?.error || "Failed to create payment session");
        }
      } catch (err) {
        if (!cancelled) setPopupQrError(err?.message || "Payment error");
      } finally {
        if (!cancelled) setPopupQrLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [popupOpen, paymentMethod, popupPaymentConfirmed, additionalFee, currency, resolvedEventId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Listen for gateway payment confirmation while popup is open
  useEffect(() => {
    if (!popupOpen) return;
    const unsub = api?.onPaymentConfirmed?.((data) => {
      setPopupPaymentConfirmed(true);
      api?.recordPayment?.({
        method: "gateway",
        amount: additionalFee,
        currency,
        paymentId: data.paymentId,
        sourceId: data.sourceId,
        eventId: resolvedEventId,
        confirmedAt: new Date().toISOString(),
      }).catch?.(() => {});
      setTimeout(() => confirmAndProceedFromPopup("gateway"), 1200);
    });
    const unsubFail = api?.onPaymentFailed?.((data) => {
      setPopupQrError(data?.reason || "Payment failed or expired");
      setPopupQrDataUrl(null);
      setPopupQrSourceId(null);
      popupQrActiveRef.current = false;
    });
    return () => { unsub?.(); unsubFail?.(); };
  }, [popupOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cancel active QR session on unmount
  useEffect(() => {
    return () => {
      if (popupQrSourceId) api?.cancelPayment?.({ sourceId: popupQrSourceId, sessionId: popupQrSourceId });
    };
  }, [popupQrSourceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const closePopup = () => {
    if (popupQrSourceId) api?.cancelPayment?.({ sourceId: popupQrSourceId, sessionId: popupQrSourceId });
    setPopupQrDataUrl(null);
    setPopupQrSourceId(null);
    setPopupQrLoading(false);
    setPopupQrError(null);
    setPopupPaymentConfirmed(false);
    popupQrActiveRef.current = false;
    setPopupOpen(false);
    setPaymentMethod(null);
    setError("");
    isAutoProceedingRef.current = false;
  };

  const selectPopupMethod = (method) => {
    if (paymentMethod === "gateway" && popupQrSourceId) {
      api?.cancelPayment?.({ sourceId: popupQrSourceId, sessionId: popupQrSourceId });
      setPopupQrDataUrl(null);
      setPopupQrSourceId(null);
      popupQrActiveRef.current = false;
    }
    setPaymentMethod(method);
    setPopupQrError(null);
  };

  /* ------------------------------------------------------------------ */
  /* Compose image and proceed                                           */
  /* - If extra copies enabled and quantity > 1 => popup invoice + pay   */
  /* - Else go straight to onNext                                        */
  /* ------------------------------------------------------------------ */
  const handlePrimaryAction = async (isAuto = false) => {
    setError("");

    if (!template?.slots?.length || photos.length === 0) {
      setError("No photos available to print.");
      isAutoProceedingRef.current = false;
      return;
    }

    if (isComposing) return;
    setIsComposing(true);
    setIsPreparing(true);

    let composed;
    let composedBurst;
    let savedFinal = null;

    try {
      const resolvedDpi = Number(globalSettings?.printDpi || globalSettings?.dpi || 300);

      composed = await composePrintImage({
        layout: normalizedLayout,
        dpi: resolvedDpi,
        frame: activeFrame
          ? { ...activeFrame, pickedBgHex }
          : { color: "#ffffff", padding: 0, borderWidth: 0, overlay: null, kind: "none" },
        tone,
        toneSpec: activeCustomTone?.spec ?? null,
        slots: template.slots,
        photos,
        watermark,
        designOverlay,
      });

      composedBurst = await composeBurstPrintImage({
        template: {
          ...template,
          slots: resolvedLayoutConfig.slots,
        },
        slots: resolvedLayoutConfig.slots,
        width: resolvedLayoutConfig.width,
        height: resolvedLayoutConfig.height,
      });

      savedFinal = await saveComposedOutput(composed);

      if (isAuto) {
        const qr = galleryEnabled ? await api?.getDownloadQr?.(eventId) : null;

        hasAutoProceededRef.current = true;
        isAutoProceedingRef.current = false;

        {
          const taxAmount = taxEnabled && appMode === "business"
            ? Math.round(baseSessionPrice * (taxRate / 100) * 100) / 100
            : 0;
          onNext?.({
            composedImage: composed,
            composedBurstImage: composedBurst,
            composedImagePath: savedFinal?.savedPath ?? null,
            composedImageUrl: savedFinal?.fileUrl ?? null,
            sessionId: sessionId || "default",
            layout: normalizedLayout,
            printMode: templateSelection?.previewMeta?.printMode ?? "single",
            layoutConfig: resolvedLayoutConfig,
            slotVideoMap: resolvedLayoutConfig.slotVideoMap,
            motionBackgroundColor:
              activeFrame?.useBgColor
                ? (pickedBgHex || activeFrame?.selectedColor || activeFrame?.bgHexes?.[0] || "#ffffff")
                : (activeFrame?.color || "#ffffff"),
            frameOverlayDataUrl: await motionOverlay(activeFrame?.overlay?.[normalizedLayout], designOverlay, normalizedLayout),
            qrImage: qr,
            quantity: 1,
            pricing: {
              currency,
              appMode,
              pricingModel,
              baseAmount: baseSessionPrice,
              unitPrice,
              additionalPrints: 0,
              additionalFee: 0,
              taxEnabled,
              taxRate,
              taxAmount,
              totalAmount: baseSessionPrice + taxAmount,
              firstPrintAlreadyPaid: true,
              autoSkippedExtras: true,
            },
            tone,
            frameId,
            selectedToneEffectId: tone,
            toneSpec: outputToneSpec,
            selectedFrameStyleId: activeFrame?.id ?? null, // null when the template has no frames
            auto: true,
          });
        }
        return;
      }

      if (allowExtraCopies && quantity > 1 && additionalFee > 0) {
        pendingComposedRef.current = composed;
        pendingComposedBurstRef.current = composedBurst;
        setPopupOpen(true);
        setPaymentMethod(null);
        isAutoProceedingRef.current = false;
        return;
      }

      const qr = galleryEnabled ? await api?.getDownloadQr?.(eventId) : null;

      hasAutoProceededRef.current = true;
      isAutoProceedingRef.current = false;

      {
        const taxAmount = taxEnabled && appMode === "business"
          ? Math.round(baseSessionPrice * (taxRate / 100) * 100) / 100
          : 0;
        onNext?.({
          composedImage: composed,
          composedBurstImage: composedBurst,
          composedImagePath: savedFinal?.savedPath ?? null,
          composedImageUrl: savedFinal?.fileUrl ?? null,
          sessionId: sessionId || "default",
          layout: normalizedLayout,
          printMode: templateSelection?.previewMeta?.printMode ?? "single",
          layoutConfig: resolvedLayoutConfig,
          slotVideoMap: resolvedLayoutConfig.slotVideoMap,
          motionBackgroundColor:
            activeFrame?.useBgColor
              ? (pickedBgHex || activeFrame?.selectedColor || activeFrame?.bgHexes?.[0] || "#ffffff")
              : (activeFrame?.color || "#ffffff"),
          frameOverlayDataUrl: await motionOverlay(activeFrame?.overlay?.[normalizedLayout], designOverlay, normalizedLayout),
          qrImage: qr,
          quantity: 1,
          pricing: {
            currency,
            appMode,
            pricingModel,
            baseAmount: baseSessionPrice,
            unitPrice,
            additionalPrints: 0,
            additionalFee: 0,
            taxEnabled,
            taxRate,
            taxAmount,
            totalAmount: baseSessionPrice + taxAmount,
            firstPrintAlreadyPaid: true,
          },
          tone,
          frameId,
          selectedToneEffectId: tone,
          toneSpec: outputToneSpec,
          selectedFrameStyleId: activeFrame?.id ?? null, // null when the template has no frames
          auto: isAuto,
        });
      }
    } catch (err) {
      console.error(err);
      setError("Unable to prepare print. Please try again.");
      isAutoProceedingRef.current = false;
    } finally {
      setIsComposing(false);
      setIsPreparing(false);
    }

    pendingComposedRef.current = composed;
    pendingComposedBurstRef.current = composedBurst;
  };

  /* ------------------------------------------------------------------ */
  /* Pop-up payment confirm (simple)                                     */
  /* - First print already paid                                          */
  /* - Charge only additionalFee                                         */
  /* - If host API exists -> chargeAdditionalPayment({amount})           */
  /* - Else simulate success                                             */
  /* ------------------------------------------------------------------ */
  const confirmAndProceedFromPopup = async (forcedMethod, recordExtra = {}) => {
    setError("");

    if (!allowExtraCopies || additionalFee <= 0) {
      closePopup();
      return;
    }

    // A gateway that can't take this currency is a setup fault, not "no
    // payment": without cash there is no way to pay, so nothing prints free.
    if (gatewayConfigured && !gatewayCurrencyMatch && !hasCashProvider) {
      setError("Payment isn't set up correctly for extra copies. Please ask the booth staff.");
      return;
    }

    const resolvedMethod = forcedMethod ?? paymentMethod;

    if (!resolvedMethod && (hasCashProvider || hasGatewayProvider)) {
      setError("Please select a payment method.");
      return;
    }

    setIsProcessingPayment(true);
    try {
      const composed = pendingComposedRef.current;
      const composedBurst = pendingComposedBurstRef.current;

      if (!composed) {
        setError("Missing composed image. Please try again.");
        return;
      }

      // Gateway payments are already confirmed by the payment system. Cash is
      // confirmed by the operator (or reached on the acceptor) and recorded,
      // the same as session cash. This used to call chargeAdditionalPayment,
      // which no platform implements and which never returned "success", so
      // every cash extra copy failed with "Payment failed".
      if (resolvedMethod === "cash") {
        let acceptor = {};
        if (popupAcceptorActive) {
          const { inserted, overpaid } = spendCashCredit(additionalFee);
          acceptor = { acceptor: "pulse", inserted, ...(overpaid > 0 ? { overpaid } : {}) };
        }
        try {
          await (window.api ?? window.electron)?.recordPayment?.({
            method: "cash",
            kind: "extra_copies",
            amount: Number(additionalFee),
            currency,
            copies: Math.max(0, quantity - 1),
            eventId: eventId ?? null,
            sessionId: sessionId || null,
            timestamp: Date.now(),
            ...acceptor,
            ...recordExtra,
          });
        } catch (err) {
          console.warn("[extra copies] could not record the cash payment:", err?.message);
        }
      } else if (resolvedMethod !== "gateway") {
        await new Promise((r) => setTimeout(r, 700));
      }

      const qr = galleryEnabled ? await api?.getDownloadQr?.(eventId) : null;

      closePopup();

      {
        const taxAmount = taxEnabled && appMode === "business"
          ? Math.round(baseSessionPrice * (taxRate / 100) * 100) / 100
          : 0;
        onNext?.({
          composedImage: composed,
          composedBurstImage: composedBurst,
          composedImagePath: null,
          composedImageUrl: null,
          sessionId: sessionId || "default",
          layout: normalizedLayout,
          printMode: templateSelection?.previewMeta?.printMode ?? "single",
          layoutConfig: resolvedLayoutConfig,
          slotVideoMap: resolvedLayoutConfig.slotVideoMap,
          motionBackgroundColor:
            activeFrame?.useBgColor
              ? (pickedBgHex || activeFrame?.selectedColor || activeFrame?.bgHexes?.[0] || "#ffffff")
              : (activeFrame?.color || "#ffffff"),
          frameOverlayDataUrl: await motionOverlay(activeFrame?.overlay?.[normalizedLayout], designOverlay, normalizedLayout),
          qrImage: qr,
          quantity,
          pricing: {
            currency,
            appMode,
            pricingModel,
            baseAmount: baseSessionPrice,
            unitPrice,
            additionalPrints: quantity - 1,
            additionalFee,
            taxEnabled,
            taxRate,
            taxAmount,
            totalAmount: baseSessionPrice + additionalFee + taxAmount,
            firstPrintAlreadyPaid: true,
          },
          payment: {
            method: resolvedMethod,
            amount: additionalFee,
          },
          tone,
          frameId,
          selectedToneEffectId: tone,
          toneSpec: outputToneSpec,
          selectedFrameStyleId: activeFrame?.id,
        });
      }

      hasAutoProceededRef.current = true;
      isAutoProceedingRef.current = false;
    } catch (err) {
      console.error(err);
      setError("Payment processing error. Please try again.");
    } finally {
      setIsProcessingPayment(false);
    }
  };

  // Acceptor jam on extra copies: the operator can mark them as paid from the
  // operator options (operator password). Guests never see a button.
  const acceptorCreditRef = useRef(acceptorCredit);
  acceptorCreditRef.current = acceptorCredit;
  // Extra copies paid by cash: the acceptor is waiting while the popup is open.
  useEffect(() => {
    if (!popupOpen || !popupAcceptorActive || paymentMethod !== "cash") return undefined;
    return markAcceptorWaiting();
  }, [popupOpen, popupAcceptorActive, paymentMethod]);
  useEffect(() => {
    if (!popupOpen || !popupAcceptorActive) return undefined;
    return registerOperatorAction({
      id: "extra-copies-mark-paid",
      label: "Mark extra copies as paid",
      description: () => `For an acceptor jam. Inserted so far: ${formatMoney(acceptorCreditRef.current, currency)} of ${formatMoney(additionalFee, currency)}.`,
      // extra: { confirmedBy: "remote" } when sent from Remote booths.
      run: (extra = {}) => {
        popupAcceptorDoneRef.current = true;
        if (paymentMethod !== "cash") setPaymentMethod("cash");
        return confirmAndProceedFromPopup("cash", { confirmedBy: "operator", reason: "acceptor_jam", ...extra });
      },
    });
  }, [popupOpen, popupAcceptorActive, additionalFee, currency, paymentMethod]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stuck extra-copies payment: part-paid, no new money for 2 minutes.
  useEffect(() => {
    if (!popupOpen || !popupAcceptorActive || isProcessingPayment) return undefined;
    if (acceptorCredit <= 0 || acceptorCredit >= additionalFee) return undefined;
    const t = setTimeout(() => {
      reportStuckPayment({ scope: "extra_copies", amountDue: additionalFee, inserted: acceptorCredit, currency });
    }, STUCK_PAYMENT_MS);
    return () => clearTimeout(t);
  }, [popupOpen, popupAcceptorActive, isProcessingPayment, acceptorCredit, additionalFee, currency]);
  useEffect(() => {
    if (!popupOpen || isProcessingPayment) clearPaymentAlert();
  }, [popupOpen, isProcessingPayment]);

  // Pulse acceptor: money going in picks Cash, and reaching the fee confirms
  // and prints, as on the payment screen.
  useEffect(() => {
    if (!popupOpen) { popupAcceptorDoneRef.current = false; return; }
    if (!popupAcceptorActive || isProcessingPayment || popupAcceptorDoneRef.current) return;
    if (acceptorCredit > 0 && !paymentMethod && hasCashProvider) {
      selectPopupMethod("cash");
      return;
    }
    if (paymentMethod === "cash" && additionalFee > 0 && acceptorCredit >= additionalFee) {
      popupAcceptorDoneRef.current = true;
      confirmAndProceedFromPopup("cash");
    }
  }, [popupOpen, popupAcceptorActive, paymentMethod, acceptorCredit, additionalFee, isProcessingPayment]); // eslint-disable-line react-hooks/exhaustive-deps

  const isGif = !!backgroundMediaPath && backgroundMediaPath.toLowerCase().endsWith(".gif");

  const theme = boothTheme({
    bgColor, headerFontColor, generalFontColor, buttonBgColor, buttonHoverColor, buttonFontColor,
    headerFont, generalFont, buttonFont,
  });

  if (isUnsupported) {
    return (
      <div className="w-full h-screen flex flex-col items-center justify-center text-center gap-6" style={{ backgroundColor: bgColor }}>
        <p style={{ fontFamily: headerFont, color: headerFontColor, fontSize: 'clamp(22px, 3vw, 56px)', fontWeight: 'bold' }}>Display Not Supported</p>
        <p style={{ fontFamily: generalFont, color: generalFontColor, fontSize: 'clamp(14px, 1.8vw, 34px)' }}>Minimum resolution: 1080 × 1920 (Full HD portrait)</p>
      </div>
    );
  }

  return (
    <div
      className={`w-full h-screen overflow-hidden flex flex-col ${isPortrait ? "" : "p-3"}`}
      style={{
        backgroundColor: bgColor,
        fontFamily: generalFont,
        color: generalFontColor,
      }}
    >

      {/* ── Header: logo + timer — always in flow so scroll never overlaps ── */}
      <BoothTopBar theme={theme} logoSrc={logoPath} name={boothName} showLogo={logoOnEveryScreen(currentEvent ?? event)}>
        <BoothTimer theme={theme} seconds={timeLeft} />
      </BoothTopBar>

      {/* ── Body: the print is the stage; tones, copies and Print beside it ── */}
      {(() => {
        const isTl = /^(tl|fil|tagalog)/i.test(String(langCode || ""));
        const frameName = (f) => (f?.label ? (f.label[isTl ? "tl" : "en"] ?? f.label.en ?? t.frame) : t.frame);
        const frameIndex = Math.max(0, framesToShow.findIndex((f) => f.id === frameId));
        const canSwitchFrames = framesToShow.length > 1;
        const goFrame = (dir) => {
          if (!canSwitchFrames) return;
          const n = framesToShow.length;
          setFrameDir(dir);
          setFrameId(framesToShow[(frameIndex + dir + n) % n].id);
        };
        // A sideways swipe on the print changes the frame; a tap does nothing.
        const onStageDown = (e) => { swipeRef.current = { x: e.clientX, y: e.clientY }; };
        const onStageUp = (e) => {
          const start = swipeRef.current;
          swipeRef.current = null;
          if (!start) return;
          const dx = e.clientX - start.x;
          const dy = e.clientY - start.y;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) goFrame(dx < 0 ? 1 : -1);
        };

        // The guest's own photo for the tone swatches (the first slot's shot).
        const swatchPhoto = (() => {
          const s = template?.slots?.find((sl) => !sl.sourceSlotId) ?? template?.slots?.[0];
          const i = Number(s?.photoIndex);
          return s?.photoUrl ?? (Number.isFinite(i) ? photos[i] : photos[0]) ?? null;
        })();
        const swatchFilter = (opt) => (opt?.spec?.css ?? TONE_FILTERS[opt.id] ?? "none");

        const layoutKey = normalizedLayout; // "4x6" | "2x6" | "6x4" | "6x2"
        const aspectStyle = {
          aspectRatio: layoutKey === "2x6" ? "2 / 6" : layoutKey === "6x4" ? "6 / 4" : layoutKey === "6x2" ? "6 / 2" : "4 / 6",
        };
        const isStrip = layoutKey === "2x6" || layoutKey === "6x2";
        const tall = layoutKey === "4x6" || layoutKey === "2x6";
        // Sized to the stage: tall prints by height, wide prints by width.
        const boxClass = isPortrait
          ? (tall ? "h-[42vh] w-auto" : "w-[74vw]")
          : (tall ? "h-[64vh] w-auto" : layoutKey === "6x2" ? "w-[44vw]" : "w-[46vw]");

        // Canvas renderer (slots → preview)
        const Canvas = (
          <div className="relative w-full h-full">
            {template.slots.map((slot) => {
              // Clone slots show the same photo as their source slot
              const photoSource = slot?.sourceSlotId
                ? (template.slots.find(s => s.id === slot.sourceSlotId) ?? slot)
                : slot;
              const photoIndex = Number(photoSource?.photoIndex);
              // Prefer photoUrl (set by TemplateSelectionScreen) so the preview
              // always works even if the photos[] array is out of sync with the index.
              const src = photoSource?.photoUrl
                ?? (Number.isFinite(photoIndex) ? photos[photoIndex] : null);
              return (
                <div
                  key={slot.id}
                  className="absolute overflow-hidden"
                  style={{
                    left: `${slot.x * 100}%`,
                    top: `${slot.y * 100}%`,
                    width: `${slot.w * 100}%`,
                    height: `${slot.h * 100}%`,
                    transform: `rotate(${slot.rotation || 0}deg)`,
                  }}
                >
                  {src ? (
                    <img
                      src={previewSrcFor(src)}
                      className="w-full h-full object-cover"
                      alt=""
                      draggable={false}
                      style={{ filter: toneFilter }}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-gray-300">
                      <PreviewTile src={src} filter={toneFilter} transform={slot?.transform} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );

        // Overlay img for the active frame
        const OverlayImg = (() => {
          if (!activeFrame || activeFrame.kind !== "custom-overlay") return null;
          const ovSrc =
            activeFrame.overlay?.[layoutKey] ||
            (layoutKey === "2x6" ? activeFrame.overlay?.["4x6"] : null) ||
            (layoutKey === "6x2" ? activeFrame.overlay?.["6x4"] : null) ||
            activeFrame.overlay?.["4x6"] ||
            activeFrame.overlay?.["2x6"] ||
            activeFrame.overlay?.["6x4"] ||
            activeFrame.overlay?.["6x2"];
          return ovSrc ? (
            <img
              src={ovSrc}
              alt=""
              draggable={false}
              className="absolute inset-0 w-full h-full object-content pointer-events-none"
              style={{ zIndex: 5 }}
            />
          ) : null;
        })();

        // Preview background from activeFrame + the user's pick (single color, no gradient)
        const previewBg = (() => {
          if (activeFrame?.useBgColor) {
            const single = pickedBgHex || activeFrame?.selectedColor || activeFrame?.bgHexes?.[0];
            if (single) return { backgroundColor: single };
          }
          return { backgroundColor: activeFrame?.color || "#ffffff" };
        })();

        const sheet = (key) => (
          <div
            key={key}
            className={`relative ${boxClass}`}
            style={{ ...aspectStyle, ...previewBg, boxShadow: "0 18px 50px rgba(0,0,0,0.28)", borderRadius: 4, overflow: "hidden" }}
          >
            {Canvas}
            {OverlayImg}
            {designOverlay && (
              <img src={designOverlay} alt="" draggable={false} className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 6, objectFit: "fill" }} />
            )}
          </div>
        );
        // Strips print two to a sheet: tall strips side by side, wide ones stacked.
        const print = !isStrip ? sheet("a") : (
          <div className={`flex ${layoutKey === "2x6" ? "flex-row" : "flex-col"} items-center justify-center gap-4`}>
            {sheet("a")}{sheet("b")}
          </div>
        );

        const arrow = (dir) => (
          <button
            type="button"
            onClick={() => goFrame(dir)}
            aria-label={dir < 0 ? t.prevFrame : t.nextFrame}
            className="shrink-0 flex items-center justify-center rounded-full transition-transform active:scale-95"
            style={{ width: "clamp(52px, 5vw, 76px)", height: "clamp(52px, 5vw, 76px)", backgroundColor: theme.surface, border: `1px solid ${theme.line}`, color: theme.text }}
          >
            <svg viewBox="0 0 24 24" className="w-1/2 h-1/2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
            </svg>
          </button>
        );

        return (
          <div className={`flex-1 min-h-0 ${isPortrait ? "flex flex-col" : "grid grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)] gap-2"}`}>
            {/* Stage: the print, with frames changed by swipe or the arrows */}
            <section
              className="min-h-0 min-w-0 flex flex-col"
              // Portrait: the print takes whatever the panel below leaves, so the
              // tone names and Print button are never clipped.
              style={isPortrait ? { flex: 1, minHeight: 0 } : undefined}
              aria-label={t.frame}
            >
              <div
                className="flex-1 min-h-0 flex items-center justify-center gap-[3vw] select-none"
                style={{ touchAction: "pan-y" }}
                onPointerDown={onStageDown}
                onPointerUp={onStageUp}
                onPointerCancel={() => { swipeRef.current = null; }}
              >
                {canSwitchFrames && arrow(-1)}
                <motion.div
                  key={`${frameId}`}
                  initial={{ opacity: 0.35, x: frameDir * 28 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                  className="min-h-0 flex items-center justify-center"
                >
                  {print}
                </motion.div>
                {canSwitchFrames && arrow(1)}
              </div>

              {/* Which frame, and how many there are */}
              <div className="shrink-0 flex flex-col items-center gap-2 pt-3 pb-2" style={{ minHeight: 64 }}>
                {framesLoading ? (
                  <span style={{ ...TYPE.caption, color: theme.muted }}>Loading frames…</span>
                ) : framesLoadError ? (
                  <button type="button" onClick={loadFrames} style={{ ...TYPE.caption, color: theme.text, textDecoration: "underline" }}>
                    Frames didn't load. Tap to try again.
                  </button>
                ) : framesToShow.length > 0 ? (
                  <>
                    <div style={{ ...TYPE.body, fontFamily: headerFont, color: headerFontColor, fontWeight: 700 }}>
                      {frameName(framesToShow[frameIndex])}
                    </div>
                    {canSwitchFrames && (
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5" role="tablist" aria-label={t.frame}>
                          {framesToShow.map((f, i) => (
                            <button
                              key={f.id}
                              type="button"
                              role="tab"
                              aria-selected={i === frameIndex}
                              aria-label={frameName(f)}
                              onClick={() => { setFrameDir(i > frameIndex ? 1 : -1); setFrameId(f.id); }}
                              className="rounded-full transition-all"
                              style={{ height: 8, width: i === frameIndex ? 24 : 8, backgroundColor: i === frameIndex ? theme.accent : theme.line }}
                            />
                          ))}
                        </div>
                        <span style={{ ...TYPE.caption, color: theme.muted }}>{t.frameHint}</span>
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            </section>

            {/* Panel: tone swatches, background colour, copies, Print */}
            <section
              className="min-h-0 min-w-0 flex flex-col"
              style={isPortrait ? { flexShrink: 0 } : { borderLeft: `1px solid ${theme.line}` }}
            >
              <div className={`flex-1 min-h-0 ${isPortrait ? "px-[4vw] pt-2" : "overflow-y-auto light-scroll px-7 pt-2"}`}>
                <h2 className="mb-3" style={{ ...TYPE.title, fontFamily: headerFont, color: headerFontColor }}>{t.tone}</h2>
                <div
                  className={isPortrait ? "flex gap-3 overflow-x-auto" : "grid grid-cols-3 gap-x-3 gap-y-4"}
                  // The selected ring is drawn 5px outside each tile (3px outline +
                  // 2px offset). Pad the row by that much, and pull it back out by
                  // the same amount, so the ring is not cut off at the edges.
                  style={isPortrait
                    ? { scrollbarWidth: "none", scrollSnapType: "x proximity", padding: "6px 6px 8px", margin: "0 -6px", scrollPaddingLeft: 6 }
                    : { padding: "6px 6px 16px", margin: "0 -6px" }}
                  role="radiogroup"
                  aria-label={t.tone}
                >
                  {toneEffectsToShow.map((opt) => {
                    const isActive = tone === opt.id;
                    const label = opt.label?.[isTl ? "tl" : "en"] ?? opt.label?.en ?? opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        onClick={() => setTone(opt.id)}
                        className="flex flex-col items-center gap-1.5 text-center"
                        style={{ scrollSnapAlign: "start", width: isPortrait ? "clamp(84px, 20vw, 140px)" : undefined, flexShrink: 0, fontFamily: buttonFont }}
                      >
                        <span
                          className="relative block w-full overflow-hidden"
                          style={{
                            aspectRatio: "1 / 1",
                            borderRadius: 16,
                            outline: `3px solid ${isActive ? theme.accent : "transparent"}`,
                            outlineOffset: 2,
                            border: `1px solid ${theme.line}`,
                            backgroundColor: theme.surface,
                          }}
                        >
                          {swatchPhoto && (
                            <img src={swatchPhoto} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" style={{ filter: swatchFilter(opt) }} />
                          )}
                          {isActive && (
                            <span
                              className="absolute flex items-center justify-center rounded-full font-bold"
                              style={{ right: 6, bottom: 6, width: 24, height: 24, fontSize: 13, backgroundColor: theme.accent, color: theme.accentText }}
                              aria-hidden="true"
                            >
                              ✓
                            </span>
                          )}
                        </span>
                        <span
                          className="w-full truncate"
                          style={{ ...TYPE.caption, fontWeight: isActive ? 700 : 500, color: isActive ? theme.text : theme.muted }}
                        >
                          {label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Background colour for frames that use one */}
                {activeFrame?.useBgColor && Array.isArray(activeFrame?.bgHexes) && activeFrame.bgHexes.length > 0 && (
                  <div className="mt-2 mb-4">
                    <h3 className="mb-2" style={{ ...TYPE.body, fontWeight: 700, color: headerFontColor }}>{t.background}</h3>
                    <div className="flex flex-wrap gap-3">
                      {activeFrame.bgHexes.map((hex) => {
                        const isActive = pickedBgHex === hex;
                        return (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setPickedBgHex(hex)}
                            aria-label={hex}
                            aria-pressed={isActive}
                            className="rounded-full transition-transform"
                            style={{ width: 48, height: 48, backgroundColor: hex, border: `1px solid ${theme.line}`, outline: `3px solid ${isActive ? theme.accent : "transparent"}`, outlineOffset: 2 }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Copies and Print, always in reach */}
              <div className={`shrink-0 ${isPortrait ? "px-[4vw] pb-[2vh] pt-3" : "px-7 pb-5 pt-4"}`} style={{ borderTop: `1px solid ${theme.line}` }}>
                {allowExtraCopies && (
                  <div className="mb-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div style={{ ...TYPE.body, fontWeight: 700, color: headerFontColor }}>{t.copies}</div>
                      <div style={{ ...TYPE.caption, color: theme.muted }}>
                        {t.firstIncluded} {formatMoney(unitPrice, currency)} {t.eachExtra}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 rounded-full p-1" style={{ border: `1px solid ${theme.line}`, backgroundColor: theme.surface }}>
                      <button type="button" onClick={decQty} aria-label="−" disabled={quantity <= 1}
                        className="flex items-center justify-center rounded-full font-bold disabled:opacity-30"
                        style={{ width: 48, height: 48, fontSize: 22, color: theme.text }}>−</button>
                      <span className="text-center font-bold tabular-nums" style={{ minWidth: 36, fontSize: 22, color: theme.text }} aria-live="polite">{quantity}</span>
                      <button type="button" onClick={incQty} aria-label="+" disabled={quantity >= 10}
                        className="flex items-center justify-center rounded-full font-bold disabled:opacity-30"
                        style={{ width: 48, height: 48, fontSize: 22, color: theme.text }}>+</button>
                    </div>
                  </div>
                )}
                <BoothButton
                  theme={theme}
                  size="lg"
                  fullWidth
                  loading={isPreparing}
                  onClick={() => handlePrimaryAction(false)}
                >
                  <span>
                    {isPreparing
                      ? "Preparing…"
                      : allowExtraCopies && quantity > 1 && additionalFee > 0
                        ? (printsNext ? `Pay (${formatMoney(additionalFee, currency)}) to Print` : `Pay (${formatMoney(additionalFee, currency)}) and continue`)
                        : printsNext ? "Print" : "Next"}
                  </span>
                  {!isPreparing && <span aria-hidden="true">→</span>}
                </BoothButton>
                {error && <div className="mt-2 text-sm" style={{ color: "#f87171" }}>{error}</div>}
              </div>
            </section>
          </div>
        );
      })()}

      {/* ---------------- Extra copies invoice + payment popup ---------------- */}
      {popupOpen && (() => {
        const tl = /^(tl|fil|tagalog)/i.test(String(langCode || ""));
        const success = "#16a34a";
        const extraCount = Math.max(0, quantity - 1);
        const showTabs = hasCashProvider && gatewayConfigured;
        const sideBySidePopup = !isPortrait && Boolean(paymentMethod);
        const tabs = [
          { key: "gateway", label: tl ? "I-scan para magbayad" : "Scan to pay", enabled: gatewayCurrencyMatch },
          { key: "cash", label: "Cash", enabled: true },
        ];
        const row = (label, value, strong = false) => (
          <div className="flex items-baseline justify-between gap-4" style={{ fontSize: 15 }}>
            <span style={{ color: strong ? theme.text : theme.muted, fontWeight: strong ? 600 : 400 }}>{label}</span>
            <span style={{ color: theme.text, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{value}</span>
          </div>
        );
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ backgroundColor: "rgba(0,0,0,0.55)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)" }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="extra-copies-title"
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="w-full overflow-y-auto"
              style={{
                maxWidth: sideBySidePopup ? 920 : 560,
                maxHeight: "92vh",
                backgroundColor: theme.light ? "#ffffff" : "#111111",
                color: theme.text,
                fontFamily: generalFont,
                borderRadius: 24,
                border: `1px solid ${theme.line}`,
                boxShadow: "0 30px 80px -30px rgba(0,0,0,0.5)",
                padding: "clamp(20px, 3vh, 32px)",
              }}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 id="extra-copies-title" style={{ ...TYPE.title, fontFamily: headerFont, color: theme.text }}>
                    {tl ? "Bayad sa dagdag na kopya" : "Pay for extra copies"}
                  </h2>
                  <p style={{ ...TYPE.caption, color: theme.muted, marginTop: 6 }}>{t.invoiceHint}</p>
                </div>
                <button
                  type="button"
                  onClick={closePopup}
                  aria-label={tl ? "Isara" : "Close"}
                  className="shrink-0 inline-flex items-center justify-center rounded-full touch-manipulation"
                  style={{ width: 44, height: 44, border: `1px solid ${theme.line}`, color: theme.text }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>

              {/* Landscape: invoice on the left, payment on the right, so it fits a 768px screen. */}
              <div
                className={sideBySidePopup ? "grid items-start" : ""}
                style={sideBySidePopup ? { gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", columnGap: 28 } : undefined}
              >
                <div className="min-w-0">
              {/* Invoice */}
              <div className="mt-5 space-y-2.5" style={{ padding: "16px 18px", borderRadius: 16, border: `1px solid ${theme.line}`, backgroundColor: theme.surface }}>
                {row(tl ? "Mga kopyang ipi-print" : "Copies to print", quantity)}
                {row(tl ? "Unang print" : "First print", tl ? "Bayad na" : "Included")}
                {row(
                  tl ? `Dagdag na kopya (${extraCount} × ${formatMoney(unitPrice, currency)})` : `Extra copies (${extraCount} × ${formatMoney(unitPrice, currency)})`,
                  formatMoney(additionalFee, currency)
                )}
                <div style={{ height: 1, backgroundColor: theme.line, margin: "6px 0 4px" }} />
                <div className="flex items-baseline justify-between gap-4">
                  <span style={{ ...TYPE.caption, color: theme.muted, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600 }}>
                    {tl ? "Kabuuang babayaran" : "Amount due"}
                  </span>
                  <span style={{ ...TYPE.title, color: theme.text, fontVariantNumeric: "tabular-nums" }}>{formatMoney(additionalFee, currency)}</span>
                </div>
              </div>

              {/* Method choice — shown when both are available (gateway may be disabled by currency) */}
              {showTabs && (
                <div
                  role="tablist"
                  aria-label={tl ? "Paraan ng bayad" : "Payment method"}
                  className="mt-5 grid grid-cols-2 gap-1 p-1"
                  style={{ borderRadius: 999, border: `1px solid ${theme.line}` }}
                >
                  {tabs.map((tab) => {
                    const active = tab.enabled && paymentMethod === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        disabled={!tab.enabled}
                        onClick={() => tab.enabled && selectPopupMethod(tab.key)}
                        title={!tab.enabled ? `${gatewayLabel} does not support ${currency}` : undefined}
                        className="touch-manipulation transition-colors disabled:cursor-not-allowed"
                        style={{
                          minHeight: 48,
                          borderRadius: 999,
                          fontFamily: buttonFont,
                          fontSize: 15,
                          fontWeight: 600,
                          opacity: tab.enabled ? 1 : 0.45,
                          backgroundColor: active ? theme.selectedBg : "transparent",
                          color: active ? theme.selectedText : theme.text,
                        }}
                      >
                        {tab.label}
                        {!tab.enabled && <span className="block text-xs font-normal">{tl ? "Hindi suportado ang currency" : "Currency not supported"}</span>}
                      </button>
                    );
                  })}
                </div>
              )}

                </div>
                <div className="min-w-0">
              {showTabs && !paymentMethod && (
                <p className="mt-3 text-center" style={{ ...TYPE.caption, color: theme.muted }}>
                  {tl ? "Piliin kung paano ka magbabayad." : "Choose how you would like to pay."}
                </p>
              )}

              {/* Gateway: QR */}
              {paymentMethod === "gateway" && (
                <div className="mt-5 flex flex-col items-center text-center">
                  <div
                    className="flex items-center justify-center"
                    style={{
                      width: "clamp(200px, 30vh, 260px)",
                      height: "clamp(200px, 30vh, 260px)",
                      borderRadius: 20,
                      backgroundColor: "#ffffff",
                      border: `1px solid ${popupPaymentConfirmed ? success : "rgba(0,0,0,0.1)"}`,
                      boxShadow: "0 12px 32px -18px rgba(0,0,0,0.35)",
                    }}
                  >
                    {popupPaymentConfirmed ? (
                      <div className="flex flex-col items-center gap-2">
                        <svg style={{ width: 56, height: 56, color: success }} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                        <span className="font-bold" style={{ color: success, fontSize: 16 }}>{tl ? "Natanggap!" : "Confirmed!"}</span>
                      </div>
                    ) : popupQrError ? (
                      <div className="flex flex-col items-center gap-3 px-5">
                        <span className="text-sm font-medium" style={{ color: "#dc2626" }}>{popupQrError}</span>
                        <BoothButton
                          theme={theme}
                          variant="secondary"
                          onClick={() => { popupQrActiveRef.current = false; setPopupQrError(null); setPopupQrDataUrl(null); }}
                        >
                          {tl ? "Subukang muli" : "Try again"}
                        </BoothButton>
                      </div>
                    ) : popupQrDataUrl && !popupQrLoading ? (
                      <img src={popupQrDataUrl} alt={tl ? "QR code para magbayad" : "Payment QR code"} style={{ width: "88%", height: "88%", objectFit: "contain" }} />
                    ) : (
                      <BoothSpinner theme={theme} size={40} color="#9ca3af" />
                    )}
                  </div>

                  <div
                    role="status"
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2"
                    style={{
                      borderRadius: 999,
                      border: `1px solid ${popupPaymentConfirmed ? success : theme.line}`,
                      color: popupPaymentConfirmed ? success : theme.text,
                      fontSize: 14,
                      fontWeight: 600,
                    }}
                  >
                    {popupPaymentConfirmed ? (
                      <>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>
                        {tl ? "Nakumpirma — ipi-print na" : "Payment confirmed — printing"}
                      </>
                    ) : popupQrError ? (
                      <span style={{ color: theme.muted }}>{tl ? "Hindi nagawa ang QR" : "QR code not ready"}</span>
                    ) : popupQrDataUrl && popupQrSourceId ? (
                      <>
                        <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ backgroundColor: theme.accent }} />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ backgroundColor: theme.accent }} />
                        </span>
                        {tl ? "Naghihintay ng bayad…" : "Waiting for payment…"}
                      </>
                    ) : (
                      <>
                        <BoothSpinner theme={theme} size={14} />
                        {tl ? "Ginagawa ang QR…" : "Getting your QR code…"}
                      </>
                    )}
                  </div>

                  {!popupPaymentConfirmed && (
                    <p className="mt-3" style={{ ...TYPE.caption, color: theme.muted }}>
                      {tl
                        ? "I-scan gamit ang iyong banking o e-wallet app. Kusang magpi-print kapag nakumpirma."
                        : "Scan with your banking or e-wallet app. Printing starts by itself once confirmed."}
                    </p>
                  )}
                </div>
              )}

              {/* Cash: operator confirms */}
              {paymentMethod === "cash" && (
                <div className="mt-5 flex flex-col items-center text-center">
                  {popupAcceptorActive ? (
                    <div className="w-full">
                      <p style={{ ...TYPE.body, color: theme.text }}>
                        {tl ? "Ilagay ang bayad sa machine. Kusang magpi-print kapag kumpleto na." : "Insert cash into the acceptor. Printing starts by itself once the full amount is in."}
                      </p>
                      <div className="mt-3 flex items-baseline justify-between">
                        <span style={{ ...TYPE.caption, color: theme.muted, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600 }}>
                          {tl ? "Naipasok" : "Inserted"}
                        </span>
                        <span role="status" aria-live="polite" style={{ ...TYPE.title, color: theme.text, fontVariantNumeric: "tabular-nums" }}>
                          {formatMoney(acceptorCredit, currency)}
                        </span>
                      </div>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: theme.line }}>
                        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.min(100, additionalFee > 0 ? (acceptorCredit / additionalFee) * 100 : 0)}%`, backgroundColor: theme.accent }} />
                      </div>
                      <p className="mt-1" style={{ ...TYPE.caption, color: theme.muted }}>
                        {tl ? "Walang sukli ang machine." : "The machine does not give change."}
                      </p>
                    </div>
                  ) : (
                    <>
                      <p style={{ ...TYPE.body, color: theme.text }}>
                        {tl ? "Ibigay ang bayad sa booth staff." : "Hand the amount due to the booth staff."}
                      </p>
                      <p className="mt-1" style={{ ...TYPE.caption, color: theme.muted }}>
                        {tl ? "Dapat kumpirmahin ng operator ang bayad bago mag-print." : "An operator should confirm the payment before printing."}
                      </p>
                    </>
                  )}
                  {/* With a bill/coin acceptor the machine is the only way to pay:
                      no operator confirm button. */}
                  {popupAcceptorActive ? (
                    isProcessingPayment && (
                      <p role="status" className="mt-3" style={{ ...TYPE.caption, color: theme.muted }}>
                        {tl ? "Pinoproseso…" : "Processing…"}
                      </p>
                    )
                  ) : (
                    <BoothButton
                      theme={theme}
                      fullWidth
                      loading={isProcessingPayment}
                      onClick={() => setPinPadOpen(true)}
                      style={{ marginTop: 18 }}
                    >
                      {isProcessingPayment
                        ? (tl ? "Pinoproseso…" : "Processing…")
                        : (tl ? "Kumpirmahin ang bayad at i-print" : "Confirm payment and print")}
                    </BoothButton>
                  )}
                </div>
              )}

              {/* Gateway set up for a currency it can't take, and no cash */}
              {!hasCashProvider && gatewayConfigured && !gatewayCurrencyMatch && (
                <div className="mt-5 flex flex-col items-center gap-3 text-center" role="alert">
                  <p className="text-sm" style={{ color: theme.text }}>Extra copies can&apos;t be paid for right now. Please ask the booth staff for help.</p>
                  <p className="text-xs" style={{ color: theme.muted }}>{gatewayLabel} can&apos;t take payments in {currency}.</p>
                  <BoothButton theme={theme} variant="secondary" fullWidth onClick={closePopup}>{tl ? "Isara" : "Close"}</BoothButton>
                </div>
              )}

              {/* No provider configured fallback */}
              {!hasCashProvider && !hasGatewayProvider && !(gatewayConfigured && !gatewayCurrencyMatch) && (
                <div className="mt-5 flex flex-col items-center gap-3">
                  <p className="text-sm" style={{ color: theme.muted }}>No payment providers are configured. You can proceed directly.</p>
                  <BoothButton theme={theme} fullWidth loading={isProcessingPayment} onClick={() => confirmAndProceedFromPopup()}>
                    {isProcessingPayment ? "Processing…" : printsNext ? "Print →" : "Next →"}
                  </BoothButton>
                </div>
              )}

                </div>
              </div>

              {error && <div role="alert" className="mt-4 text-sm text-center" style={{ color: "#dc2626" }}>{error}</div>}

              {/* Going back keeps the guest's choices; only the extra copies are dropped. */}
              <button
                type="button"
                onClick={closePopup}
                className="mt-5 w-full text-center underline-offset-4 hover:underline touch-manipulation"
                style={{ ...TYPE.caption, color: theme.muted, minHeight: 44 }}
              >
                {tl ? "Bumalik at baguhin ang dami ng kopya" : "Go back and change the number of copies"}
              </button>
            </motion.div>
          </div>
        );
      })()}

      <OperatorPinPad
        open={pinPadOpen}
        pinHash={operatorPinHash}
        theme={theme}
        isTagalog={/^(tl|fil|tagalog)/i.test(String(langCode || ""))}
        title="Operator PIN"
        onCancel={() => setPinPadOpen(false)}
        onVerified={() => {
          setPinPadOpen(false);
          confirmAndProceedFromPopup("cash");
        }}
      />
    </div >
  );
}

/* ---------- Unified PreviewTile (matches SlotEditor) ---------- */
function PreviewTile({ src, filter, transform }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);

  const userScale = transform?.scale ?? 1;
  const rawOffsetX = transform?.offsetX ?? 0;
  const rawOffsetY = transform?.offsetY ?? 0;

  const [box, setBox] = useState({ w: 0, h: 0 });
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: r.width, h: r.height });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    if (!imgRef.current) return;
    const onload = () =>
      setImgSize({ w: imgRef.current.naturalWidth, h: imgRef.current.naturalHeight });
    if (imgRef.current.complete) onload();
    else imgRef.current.addEventListener("load", onload);
    return () => imgRef.current?.removeEventListener?.("load", onload);
  }, [src]);

  function computeHeightFitScale(imgW, imgH, boxW, boxH) {
    if (!imgH || !boxH) return 1;
    return boxH / imgH;
  }

  function clampOffsetsPx(offsetX, offsetY, imgW, imgH, boxW, boxH, finalScale) {
    if (!imgW || !imgH || !boxW || !boxH) return { x: offsetX, y: offsetY };

    const dispW = imgW * finalScale;
    const dispH = imgH * finalScale;

    const maxX = Math.max(0, (dispW - boxW) / 2);
    const maxY = Math.max(0, (dispH - boxH) / 2);

    return {
      x: Math.min(Math.max(offsetX, -maxX), maxX),
      y: Math.min(Math.max(offsetY, -maxY), maxY),
    };
  }

  const baseScale = computeHeightFitScale(imgSize.w, imgSize.h, box.w, box.h);
  const finalScale = baseScale * userScale;

  const { x: renderX, y: renderY } = clampOffsetsPx(
    rawOffsetX,
    rawOffsetY,
    imgSize.w,
    imgSize.h,
    box.w,
    box.h,
    finalScale
  );

  return (
    <div ref={containerRef} className="relative w-full h-full bg-black overflow-hidden">
      {!src && (
        <div className="absolute inset-0 flex items-center justify-center text-xs opacity-40">
          Empty
        </div>
      )}

      {src && (
        <img
          ref={imgRef}
          src={src}
          alt=""
          className="absolute top-1/2 left-1/2 pointer-events-none select-none max-w-none max-h-none"
          style={{
            width: imgSize.w,
            height: imgSize.h,
            transform: `
              translate(-50%, -50%)
              translate(${renderX}px, ${renderY}px)
              scale(${finalScale})
            `,
            transformOrigin: "center center",
            filter,
          }}
        />
      )}
    </div>
  );
}
