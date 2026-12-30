// src/lib/signatureCollection.js
//
// The Studio Photuna Signature Collection: ready-made designs (frame +
// matching slots) from the Maison, Edition and Atelier sets, included with
// every paid plan. Trials do not include it.
//
// Designs from the first collection (v1, ids like sig-52-vows) are no longer
// offered, but operators who applied them keep them: the overlay already sits
// in their frame library.
//
// Access is enforced by Storage, not by this file: the print-quality overlays
// sit in the private "signature-frames" bucket and only accounts on a paid
// plan that has not expired can download them (migration 037). The app check
// below only decides what to show.
//
// When a subscription lapses, designs already applied keep working (the
// overlay was copied into the operator's frame library when it was applied);
// new designs stay locked until they subscribe again.

import { SIGNATURE_DESIGNS } from "../data/signatureCollection.generated";

export { SIGNATURE_DESIGNS };

export const SIGNATURE_BUCKET = "signature-frames";

// Paid plan names, from both the app (monthly/yearly) and the website
// (pro_*). Keep in sync with public.has_signature_access() in migration 037.
export const SIGNATURE_PLANS = ["monthly", "yearly", "pro_monthly", "pro_yearly", "pro"];

export function hasSignatureAccess(gating) {
  return Boolean(gating?.active) && SIGNATURE_PLANS.includes(String(gating?.plan || ""));
}

export const signatureTemplateId = (design) => `sig-${design.key}`;
export const signatureFrameId = (design) => `sig-frame-${design.key}`;

export const isSignatureId = (id) => String(id || "").startsWith("sig-");

export function buildSignatureTemplate(design) {
  const frameId = signatureFrameId(design);
  return {
    id: signatureTemplateId(design),
    // The photo count tells apart same-name designs (Atelier themes come in
    // 3- and 4-photo versions of one size).
    name: `${design.name} · ${design.layout} · ${design.slots.length} ${design.slots.length === 1 ? "photo" : "photos"}`,
    isSignature: true,
    previewMeta: {
      layout: design.layout,
      printMode: "single",
      slots: design.slots.map((s) => ({ ...s })),
      attachedFrameIds: [frameId],
      activeFrameId: frameId,
      thumbnailDataUrl: design.thumbnailDataUrl,
    },
  };
}

export function buildSignatureFrame(design, overlayDataUrl) {
  return {
    id: signatureFrameId(design),
    name: design.name,
    isSignature: true,
    previews: {
      [design.layout]: {
        originalDataUrl: overlayDataUrl,
        fileName: design.storagePath.split("/").pop(),
        updatedAt: new Date().toISOString(),
      },
    },
  };
}

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("read failed"));
    reader.readAsDataURL(blob);
  });

// Downloads the print-quality overlay. Throws an Error whose `code` is
// "not_entitled" when Storage refuses (no paid plan), else "download_failed".
export async function downloadSignatureOverlay(supabase, design) {
  const { data, error } = await supabase.storage.from(SIGNATURE_BUCKET).download(design.storagePath);
  if (error || !data) {
    const status = Number(error?.statusCode ?? error?.status ?? 0);
    const msg = String(error?.message || "");
    const err = new Error(msg || "Download failed");
    // Storage answers 400/403/404 ("Object not found") when RLS hides the file.
    err.code = [400, 401, 403, 404].includes(status) || /not found|unauthori|denied/i.test(msg)
      ? "not_entitled"
      : "download_failed";
    throw err;
  }
  const blob = data.type === "image/png" ? data : new Blob([data], { type: "image/png" });
  return blobToDataUrl(blob);
}
