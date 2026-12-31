// scripts/test-crop-guide.mjs — node scripts/test-crop-guide.mjs
// The camera screen's crop guide must outline what the print composer
// (FrameFilterScreen: height-fit, centred crop) keeps of the frame.
import assert from "node:assert";
import { cropGuideRect, slotPixelAspect } from "../src/utils/cropGuide.js";

let n = 0;
const near = (a, b, msg) => { assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} vs ${b}`); n++; };

// Print pixel aspect: normalized slot coords scaled by the sheet's aspect.
near(slotPixelAspect({ w: 0.455, h: 0.39 }, "4x6"), (0.455 / 0.39) * (4 / 6), "4x6 slot aspect");
near(slotPixelAspect({ w: 0.9, h: 0.2 }, "2x6"), (0.9 / 0.2) * (2 / 6), "2x6 slot aspect");
assert.strictEqual(slotPixelAspect({ w: 0, h: 0.2 }, "4x6"), null); n++;

// Composer reference: what part of the frame lands in the slot.
function composerCrop(frameW, frameH, aspect) {
  const sh = 1000, sw = sh * aspect;
  const drawW = frameW * (sh / frameH);
  const keptW = Math.min(drawW, sw) / (sh / frameH); // in frame pixels
  return { x: (frameW - keptW) / 2, w: keptW };
}

// 16:9 frame on a 4:3 screen, portrait slot (Chrome 4x6).
{
  const aspect = slotPixelAspect({ w: 0.455, h: 0.39 }, "4x6");
  const r = cropGuideRect({ containerW: 1366, containerH: 1024, frameW: 1920, frameH: 1080, slotAspect: aspect });
  const scale = Math.max(1366 / 1920, 1024 / 1080);
  const ref = composerCrop(1920, 1080, aspect);
  near(r.left, (1366 - 1920 * scale) / 2 + ref.x * scale, "left matches composer");
  near(r.width, ref.w * scale, "width matches composer");
  near(r.top, 0, "full height");
  near(r.height, 1024, "full height");
}

// Same, on a 16:9 screen: no side clipping by the preview.
{
  const aspect = 0.75;
  const r = cropGuideRect({ containerW: 1920, containerH: 1080, frameW: 1920, frameH: 1080, slotAspect: aspect });
  near(r.width, 1080 * 0.75, "16:9 width");
  near(r.left, (1920 - 810) / 2, "16:9 centred");
}

// Slot wider than the visible picture: nothing to outline.
assert.strictEqual(cropGuideRect({ containerW: 1366, containerH: 1024, frameW: 1920, frameH: 1080, slotAspect: 1.55 }), null); n++;
// Slot wider than the frame: the composer keeps the whole frame.
assert.strictEqual(cropGuideRect({ containerW: 1920, containerH: 1080, frameW: 1920, frameH: 1080, slotAspect: 3 }), null); n++;

// Portrait screen (1080x1920) with a 16:9 camera and a 6x2 strip slot.
{
  const aspect = slotPixelAspect({ w: 0.3, h: 0.85 }, "6x2"); // ~1.06
  const r = cropGuideRect({ containerW: 1080, containerH: 1920, frameW: 1920, frameH: 1080, slotAspect: aspect });
  // Preview scales the frame to 1920 tall (3413 wide), crop is 1145 frame px wide -> ~2035 on screen,
  // wider than the 1080 screen: whole visible width is kept.
  assert.strictEqual(r, null); n++;
}

// Missing input: no guide.
assert.strictEqual(cropGuideRect({ containerW: 0, containerH: 0, frameW: 1920, frameH: 1080, slotAspect: 1 }), null); n++;
assert.strictEqual(cropGuideRect({ containerW: 1366, containerH: 768, frameW: 0, frameH: 0, slotAspect: 1 }), null); n++;

console.log(`crop guide: ${n} checks passed`);
