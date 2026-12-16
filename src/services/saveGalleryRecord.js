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
  // Gallery rows are owner-scoped (migrations 025 and 037), so the row must
  // name the signed-in operator or the insert is refused.
  const { data: authData } = await supabase.auth.getUser();
  const ownerUserId = authData?.user?.id ?? null;
  if (!ownerUserId) throw new Error("Sign in again to save this gallery.");

  const payload = {
    slug,
    owner_user_id: ownerUserId,
    event_id: eventId,
    session_id: sessionId,
    final_url: finalUrl,
    final_video_url: finalVideoUrl,
    photo_urls: Array.isArray(photoUrls) ? photoUrls : [],
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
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
