// src/utils/camera.js
export async function initCamera(videoRef) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: 1920, height: 1080 },
    audio: false,
  });
  if (videoRef.current) videoRef.current.srcObject = stream;
  return stream;
}

export function capturePhoto(videoRef, canvasRef, frameUrl = null) {
  const video = videoRef.current;
  const canvas = canvasRef.current;
  const ctx = canvas.getContext("2d");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  if (frameUrl) {
    const img = new Image();
    img.src = frameUrl;
    img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  return canvas.toDataURL("image/png");
}

export function stopCamera(stream) {
  stream.getTracks().forEach((track) => track.stop());
}

/**
 * Opens the booth camera, falling back instead of failing.
 *
 * The chosen camera's id can belong to another device: machine settings are
 * mirrored onto every event and synced, so an iPad or tablet often receives a
 * Windows webcam id. Browsers also give a camera a new id per site. Asking for
 * that id with `exact` then fails and the guest sees no camera at all. So the
 * chosen camera is tried first, then the requested facing camera, then any
 * camera. A refused permission is not retried: only the user can change it.
 */
export async function openCameraStream(video, { facingMode = "user" } = {}) {
  const md = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
  if (!md?.getUserMedia) {
    const err = new Error("This device cannot open a camera here.");
    err.name = "NotSupportedError";
    throw err;
  }
  const size = {};
  if (video && typeof video === "object") {
    if (video.width) size.width = video.width;
    if (video.height) size.height = video.height;
  }
  const attempts = [video ?? true];
  // Windows booths keep their behaviour: their camera id is their own, so a
  // failure means it is unplugged, and quietly switching to another webcam
  // would be worse than the retry message.
  const isElectron = typeof navigator !== "undefined" && /Electron/i.test(navigator.userAgent || "");
  if (!isElectron) {
    if (video && typeof video === "object" && video.deviceId) attempts.push({ facingMode, ...size });
    attempts.push({ facingMode });
    attempts.push(true);
  }

  let lastErr = null;
  for (const constraints of attempts) {
    try {
      return await md.getUserMedia({ video: constraints, audio: false });
    } catch (err) {
      lastErr = err;
      if (err?.name === "NotAllowedError" || err?.name === "SecurityError") break;
    }
  }
  throw lastErr;
}
