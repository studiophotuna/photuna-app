// src/utils/cropGuide.js
//
// The crop guide on the camera screen: which part of the camera frame ends up
// in the template's photo slot. It follows the print composer
// (FrameFilterScreen renderFramedAreaToCanvas): the photo is scaled so its
// height fills the slot, then the slot's width is cut from the centre. A slot
// wider than the photo keeps the whole frame. The guest can still zoom and
// move the photo later, so this is the default framing.

const LAYOUT_ASPECT = { "4x6": 4 / 6, "6x4": 6 / 4, "2x6": 2 / 6, "6x2": 6 / 2 };

export function layoutAspect(layout) {
  return LAYOUT_ASPECT[String(layout || "").toLowerCase()] ?? 4 / 6;
}

/** Width / height of a slot in print pixels. Slot coordinates are fractions of
 *  the sheet, so they are scaled by the sheet's own aspect. Rotation is applied
 *  after cropping, so it doesn't change what is cropped. */
export function slotPixelAspect(slot, layout) {
  const w = Number(slot?.w);
  const h = Number(slot?.h);
  if (!(w > 0) || !(h > 0)) return null;
  return (w / h) * layoutAspect(layout);
}

/**
 * Where the crop lands on screen, for a preview drawn with object-fit: cover.
 * Returns { left, top, width, height } in container pixels, clipped to the
 * container, or null when the whole visible picture is used (nothing to show).
 */
export function cropGuideRect({ containerW, containerH, frameW, frameH, slotAspect }) {
  if (!(containerW > 0) || !(containerH > 0) || !(frameW > 0) || !(frameH > 0) || !(slotAspect > 0)) return null;

  // The part of the frame that is printed.
  const cropW = Math.min(frameW, frameH * slotAspect);
  const cropX = (frameW - cropW) / 2;

  // The frame as the preview shows it.
  const scale = Math.max(containerW / frameW, containerH / frameH);
  const offsetX = (containerW - frameW * scale) / 2;
  const offsetY = (containerH - frameH * scale) / 2;

  const left = Math.max(0, offsetX + cropX * scale);
  const right = Math.min(containerW, offsetX + (cropX + cropW) * scale);
  const top = Math.max(0, offsetY);
  const bottom = Math.min(containerH, offsetY + frameH * scale);
  if (right <= left || bottom <= top) return null;

  const rect = { left, top, width: right - left, height: bottom - top };
  // Within a couple of percent of the full view: nothing worth outlining.
  if (rect.width >= containerW * 0.98 && rect.height >= containerH * 0.98) return null;
  return rect;
}
