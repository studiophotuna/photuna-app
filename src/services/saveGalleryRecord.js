import { supabase } from './supabase.js';

export async function saveGalleryRecord({
  slug,
  eventId,
  sessionId,
  finalUrl,
  finalVideoUrl = null,
  photoUrls = [],
  // Storage paths for signed-URL refresh
  finalPath = null,
  finalVideoPath = null,
  photoPaths = [],
  urlsExpireAt = null,
}) {
  // Galleries are owner-scoped (migration 040): an insert without
  // owner_user_id = auth.uid() is rejected, so the iPad never got a gallery.
  const { data: { session } = {} } = await supabase.auth.getSession();
  const ownerUserId = session?.user?.id;
  if (!ownerUserId) throw new Error("Sign in to save the gallery.");

  // Same plan-aware retention the Windows booth uses; the database caps it too.
  let expiresAt = null;
  try {
    const { data: expiryTs, error: expiryErr } = await supabase
      .rpc("gallery_default_expires_at", { p_user_id: ownerUserId });
    if (!expiryErr && expiryTs) expiresAt = expiryTs;
  } catch { /* fall back below */ }
  if (!expiresAt) expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const payload = {
    slug,
    event_id: eventId,
    session_id: sessionId,
    owner_user_id: ownerUserId,
    final_url: finalUrl,
    final_video_url: finalVideoUrl,
    photo_urls: Array.isArray(photoUrls) ? photoUrls : [],
    expires_at: expiresAt,
    // Paths allow the server to regenerate signed URLs when they expire
    final_path: finalPath,
    final_video_path: finalVideoPath,
    photo_paths: Array.isArray(photoPaths) ? photoPaths : [],
    urls_expire_at: urlsExpireAt,
  };

  console.log("[saveGalleryRecord] payload:", payload);

  const { data, error } = await supabase
    .from("galleries")
    .upsert(payload, { onConflict: "slug" })
    .select()
    .single();

  if (error) {
    console.error("[saveGalleryRecord] failed:", error);
    throw error;
  }

  console.log("[saveGalleryRecord] saved row:", data);
  return data;
}
