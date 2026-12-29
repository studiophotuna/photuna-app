// Design mode for templates: text and images placed on the page, above the
// frame. Shared by the template editor (which draws and edits the layers) and
// the booth (which prints them).
//
// How it prints. When the template is saved, every design layer is drawn into
// one transparent PNG at print resolution (previewMeta.design.overlayDataUrl).
// The booth lays that image over the frame. Fonts are therefore never needed at
// the event, so an offline booth prints exactly what the editor showed, and the
// strip doubling, motion clips and online gallery all pick it up the same way
// they pick up the frame.
//
// Layer geometry is the editor's: x, y, w, h are fractions of the page (x and w
// of its width, y and h of its height) and rotation is in degrees about the
// layer's centre, in real pixels. Text size is a fraction of the page height so
// it scales with whatever resolution it is drawn at.

// Fonts offered without asking: a script, serifs, sans and display faces that
// suit weddings, birthdays and corporate events. Operators can add any other
// Google font by name (see addGoogleFont); those are stored on the template.
export const CURATED_FONTS = [
  "Inter",
  "Montserrat",
  "Poppins",
  "Playfair Display",
  "Cormorant Garamond",
  "Lora",
  "Great Vibes",
  "Dancing Script",
  "Pacifico",
  "Bebas Neue",
];

export const DESIGN_MAX_IMAGE_EDGE = 2000;

export const isDesignLayer = (s) => s?.kind === "text" || s?.kind === "image";
export const isPhotoSlot = (s) => !isDesignLayer(s);

/** The design overlay a booth should print for a template, or null. */
export function templateDesignOverlay(template) {
  const design = template?.previewMeta?.design;
  return design?.enabled && typeof design.overlayDataUrl === "string" && design.overlayDataUrl
    ? design.overlayDataUrl
    : null;
}

/* ------------------------------------------------------------------ */
/* Fonts                                                              */
/* ------------------------------------------------------------------ */

const fontCssUrl = (family, weight) =>
  `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}${weight ? `:wght@${weight}` : ""}&display=swap`;

/** Tidies what an operator typed: trims and collapses spaces. Case is kept. */
export function normalizeFontName(input) {
  return String(input || "").trim().replace(/\s+/g, " ").slice(0, 60);
}

function injectStylesheet(id, href) {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
}

const fontPromises = new Map();

/**
 * Makes a Google font usable for drawing. Loads the regular face, and the bold
 * face where the family has one (single-weight families are drawn with a
 * synthesized bold, as browsers do). Resolves true once the regular face is
 * ready, false if it could not be loaded.
 */
export function loadDesignFont(family) {
  const name = normalizeFontName(family);
  if (!name || typeof document === "undefined") return Promise.resolve(false);
  if (fontPromises.has(name)) return fontPromises.get(name);
  const slug = name.replace(/\s+/g, "-").toLowerCase();
  injectStylesheet(`design-font-${slug}`, fontCssUrl(name));
  injectStylesheet(`design-font-${slug}-700`, fontCssUrl(name, 700));
  const p = (async () => {
    try {
      await Promise.all([
        document.fonts.load(`400 40px "${name}"`),
        document.fonts.load(`700 40px "${name}"`).catch(() => null),
        document.fonts.load(`italic 400 40px "${name}"`).catch(() => null),
      ]);
      return document.fonts.check(`400 40px "${name}"`);
    } catch {
      return false;
    }
  })();
  fontPromises.set(name, p);
  // A failed load may succeed later (back online), so it is not cached.
  p.then((ok) => { if (!ok) fontPromises.delete(name); });
  return p;
}

/**
 * Checks a font name against Google Fonts before it is offered. Returns
 * { ok: true, name } or { ok: false, reason } with a message for the operator.
 */
export async function addGoogleFont(input) {
  const name = normalizeFontName(input);
  if (!name) return { ok: false, reason: "Type the name of a Google font, for example Great Vibes." };
  if (!/^[A-Za-z0-9 ]+$/.test(name)) return { ok: false, reason: "Font names use letters, numbers and spaces only." };
  let res;
  try {
    res = await fetch(fontCssUrl(name));
  } catch {
    return { ok: false, reason: "Couldn't reach Google Fonts. Check the internet connection and try again." };
  }
  if (!res.ok) {
    return { ok: false, reason: `Google Fonts has no font called "${name}". Check the spelling and capitals, as shown on fonts.google.com.` };
  }
  const ready = await loadDesignFont(name);
  if (!ready) return { ok: false, reason: `"${name}" was found but didn't load. Try again in a moment.` };
  return { ok: true, name };
}

/* ------------------------------------------------------------------ */
/* Drawing                                                            */
/* ------------------------------------------------------------------ */

export const DEFAULT_TEXT_LAYER = {
  kind: "text",
  text: "Your text",
  fontFamily: "Playfair Display",
  fontSizeRel: 0.05,
  fontWeight: 700,
  italic: false,
  color: "#111827",
  align: "center",
  lineHeight: 1.2,
  letterSpacingRel: 0,
  opacity: 1,
};

export const DEFAULT_IMAGE_LAYER = {
  kind: "image",
  fit: "contain",
  opacity: 1,
};

const fontString = (layer, px) =>
  `${layer.italic ? "italic " : ""}${Number(layer.fontWeight) >= 600 ? 700 : 400} ${px}px "${layer.fontFamily || "Inter"}", sans-serif`;

/** Breaks text into lines that fit `maxWidth`, keeping the author's own line breaks. */
function wrapLines(ctx, text, maxWidth) {
  const out = [];
  for (const para of String(text ?? "").split("\n")) {
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let line = "";
    for (const word of words) {
      const candidate = line + word;
      if (line && ctx.measureText(candidate.trimEnd()).width > maxWidth) {
        out.push(line.trimEnd());
        line = word.trimStart();
        // A single word wider than the box is broken by character.
        while (ctx.measureText(line).width > maxWidth && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxWidth) cut--;
          out.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        line = candidate;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

/**
 * Draws a text layer into a box of boxW × boxH pixels whose top-left is the
 * context's origin. pageH is the page height in the same pixels, for the size.
 */
export function drawTextLayer(ctx, layer, boxW, boxH, pageH) {
  const px = Math.max(1, (Number(layer.fontSizeRel) || DEFAULT_TEXT_LAYER.fontSizeRel) * pageH);
  ctx.save();
  ctx.font = fontString(layer, px);
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${(Number(layer.letterSpacingRel) || 0) * pageH}px`;
  ctx.fillStyle = layer.color || "#111827";
  ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity ?? 1));
  ctx.textBaseline = "middle";
  const align = layer.align === "left" || layer.align === "right" ? layer.align : "center";
  ctx.textAlign = align;
  const lines = wrapLines(ctx, layer.text, boxW);
  const lh = px * (Number(layer.lineHeight) || DEFAULT_TEXT_LAYER.lineHeight);
  const blockH = lh * lines.length;
  const x = align === "left" ? 0 : align === "right" ? boxW : boxW / 2;
  let y = (boxH - blockH) / 2 + lh / 2;
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += lh;
  }
  ctx.restore();
}

/**
 * How far a text layer's drawing reaches beyond its box, in pixels: wrapped text
 * taller than the box spills above and below it (it is centred), and script
 * fonts swing past the sides. The print never clips text to its box, so the
 * editor draws this extra margin too.
 */
export function textOverflow(ctx, layer, boxW, boxH, pageH) {
  const px = Math.max(1, (Number(layer.fontSizeRel) || DEFAULT_TEXT_LAYER.fontSizeRel) * pageH);
  ctx.save();
  ctx.font = fontString(layer, px);
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${(Number(layer.letterSpacingRel) || 0) * pageH}px`;
  const lines = wrapLines(ctx, layer.text, boxW);
  ctx.restore();
  const blockH = px * (Number(layer.lineHeight) || DEFAULT_TEXT_LAYER.lineHeight) * lines.length;
  return { x: Math.ceil(px * 0.6), y: Math.ceil(Math.max(0, (blockH - boxH) / 2) + px * 0.6) };
}

/** Where an image of iw × ih lands in a box, for the layer's fit. */
export function fitImageRect(iw, ih, boxW, boxH, fit) {
  if (fit === "fill" || !iw || !ih) return { x: 0, y: 0, w: boxW, h: boxH };
  const scale = fit === "cover" ? Math.max(boxW / iw, boxH / ih) : Math.min(boxW / iw, boxH / ih);
  const w = iw * scale;
  const h = ih * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

export function drawImageLayer(ctx, layer, img, boxW, boxH) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity ?? 1));
  if (layer.fit === "cover") {
    ctx.beginPath();
    ctx.rect(0, 0, boxW, boxH);
    ctx.clip();
  }
  const r = fitImageRect(img.naturalWidth || img.width, img.naturalHeight || img.height, boxW, boxH, layer.fit);
  ctx.drawImage(img, r.x, r.y, r.w, r.h);
  ctx.restore();
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image did not load"));
    img.src = src;
  });
}

/**
 * Draws every visible design layer, in order, onto a transparent page of
 * width × height pixels and returns it as a PNG data URL. Throws an Error with
 * `code: "font_unavailable"` and `font` if a font used by the design could not
 * be loaded, because printing with a stand-in font would not match the editor.
 */
export async function renderDesignOverlay(layers, width, height) {
  const visible = (layers || []).filter((l) => isDesignLayer(l) && !l.hidden);
  const fonts = [...new Set(visible.filter((l) => l.kind === "text").map((l) => l.fontFamily || "Inter"))];
  for (const f of fonts) {
    if (!(await loadDesignFont(f))) {
      const err = new Error(`The font "${f}" couldn't be loaded.`);
      err.code = "font_unavailable";
      err.font = f;
      throw err;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext("2d");
  for (const l of visible) {
    const bw = l.w * width;
    const bh = l.h * height;
    ctx.save();
    ctx.translate((l.x + l.w / 2) * width, (l.y + l.h / 2) * height);
    ctx.rotate(((Number(l.rotation) || 0) * Math.PI) / 180);
    ctx.translate(-bw / 2, -bh / 2);
    if (l.kind === "text") {
      drawTextLayer(ctx, l, bw, bh, height);
    } else if (l.src) {
      try {
        drawImageLayer(ctx, l, await loadImage(l.src), bw, bh);
      } catch {
        /* a broken image leaves its box empty */
      }
    }
    ctx.restore();
  }
  return canvas.toDataURL("image/png");
}

/**
 * Reads an image file for an image layer, scaled down so its long edge is at
 * most DESIGN_MAX_IMAGE_EDGE. PNG and WebP keep transparency; photos become JPEG.
 * Resolves { src, width, height }.
 */
export function readDesignImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
      reject(new Error("Use a PNG, JPG, WEBP or GIF image."));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error("That image is over 15 MB. Use a smaller one."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The image couldn't be read."));
    reader.onload = async () => {
      try {
        const img = await loadImage(String(reader.result));
        const iw = img.naturalWidth;
        const ih = img.naturalHeight;
        const scale = Math.min(1, DESIGN_MAX_IMAGE_EDGE / Math.max(iw, ih));
        const w = Math.max(1, Math.round(iw * scale));
        const h = Math.max(1, Math.round(ih * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        const keepAlpha = /png|webp|gif/i.test(file.type);
        resolve({ src: canvas.toDataURL(keepAlpha ? "image/png" : "image/jpeg", 0.9), width: w, height: h });
      } catch (e) {
        reject(new Error("The image couldn't be read."));
      }
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Lays a design over a frame overlay into one image, for the motion clip, which
 * takes a single overlay. Either may be missing. Resolves a PNG data URL or null.
 */
export async function mergeOverlays(frameSrc, designSrc, width, height) {
  if (!designSrc) return null;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext("2d");
  if (frameSrc) {
    try { ctx.drawImage(await loadImage(frameSrc), 0, 0, canvas.width, canvas.height); } catch { /* frame missing */ }
  }
  ctx.drawImage(await loadImage(designSrc), 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
