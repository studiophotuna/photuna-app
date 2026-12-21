// Development-only stand-ins that let the guest booth run in a browser for the
// demo (src/dev/DemoMode.js): a pretend camera and the desktop functions the
// booth screens call (printing, saving, galleries, payments). Never bundled into
// the installed app; see index.js.

const ok = (extra = {}) => Promise.resolve({ ok: true, ...extra });

/**
 * A pretend webcam: a canvas that plays the sample booth photo with a slow
 * drift and a running clock, so each shot looks different. Replaces the
 * browser's camera for the whole page while the demo is open.
 */
export function installDemoCamera() {
  const md = navigator.mediaDevices;
  if (!md || md.__photunaDemo) return;

  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext("2d");
  const img = new Image();
  img.src = `${process.env.PUBLIC_URL || ""}/tone-preview.jpg`;
  const start = performance.now();

  const draw = () => {
    const t = (performance.now() - start) / 1000;
    ctx.fillStyle = "#1f2937";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (img.complete && img.naturalWidth) {
      // Cover the frame, with a gentle zoom and pan.
      const zoom = 1.08 + 0.04 * Math.sin(t / 3);
      const scale = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight) * zoom;
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      const x = (canvas.width - w) / 2 + 30 * Math.sin(t / 4);
      const y = (canvas.height - h) / 2 + 20 * Math.cos(t / 5);
      ctx.drawImage(img, x, y, w, h);
    }
    ctx.fillStyle = "rgba(15,23,42,0.6)";
    ctx.fillRect(24, canvas.height - 64, 300, 40);
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 20px system-ui, sans-serif";
    ctx.fillText(`Demo camera · ${new Date().toLocaleTimeString()}`, 38, canvas.height - 37);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);

  const stream = canvas.captureStream(30);
  const track = stream.getVideoTracks()[0];
  // Camera screens read the track's settings to size their capture.
  const realGetSettings = track.getSettings?.bind(track);
  track.getSettings = () => ({ ...(realGetSettings?.() || {}), width: canvas.width, height: canvas.height, deviceId: "demo-camera" });

  md.getUserMedia = async () => new MediaStream([track.clone()]);
  md.enumerateDevices = async () => [
    { deviceId: "demo-camera", kind: "videoinput", label: "Demo camera", groupId: "demo", toJSON() { return this; } },
  ];
  md.__photunaDemo = true;
}

/**
 * The desktop bridge the booth screens expect on window.api. Known calls get
 * believable answers; anything else resolves to { ok: true } (or, for event
 * subscriptions, returns an unsubscribe function) so the booth keeps going.
 */
export function makeDemoBoothApi(store) {
  let progressListeners = [];
  const known = {
    getEvents: async () => store.events,
    setEvents: async (v) => { if (Array.isArray(v)) store.events = v; return { ok: true }; },
    getTemplates: async () => store.templates,
    getFrames: async () => store.frames,
    getSettings: async () => ({}),
    setSettings: () => ok(),
    getAppearance: async () => ({}),
    getEventData: async () => ({}),
    getCurrentEventId: async () => store.events[0]?.id ?? null,
    getActiveTemplate: async () => null,
    getCapturedPhotos: async () => [],
    getPrinters: async () => [{ name: "Demo printer", displayName: "Demo printer", isDefault: true }],
    previewStartServer: () => ok(),
    previewCreateSession: async () => ({ ok: true, sessionId: `demo-${Date.now()}`, token: "demo", url: null }),
    previewSaveStill: () => ok(),
    previewSaveSlotClip: () => ok(),
    saveTemplateSelection: () => ok(),
    saveFinalPng: async () => ({ ok: true, fileUrl: null, savedPath: null }),
    savePrintCopy: () => ok(),
    printPhoto: async () => {
      // Pretend to print over three seconds.
      [0.3, 0.7, 1].forEach((p, i) => setTimeout(() => progressListeners.forEach((cb) => cb(p)), 1000 * (i + 1)));
      return { ok: true };
    },
    onPrintProgress: (cb) => {
      progressListeners.push(cb);
      return () => { progressListeners = progressListeners.filter((x) => x !== cb); };
    },
    createOnlineGallery: async () => ({ ok: true, qrUrl: "https://example.com/studio-photuna-demo-gallery" }),
    getDownloadQr: async () => null,
    recordPayment: () => ok(),
    finalizeCashPayment: () => ok(),
    chargeAdditionalPayment: () => ok(),
    startGatewayPayment: async () => ({ ok: false, error: "Online payments aren't available in demo mode. Use cash." }),
    cancelPayment: () => ok(),
    enqueueOutbox: () => ok(),
    flushOutbox: () => ok(),
    getOutboxStatus: async () => ({ ok: true, pending: 0 }),
    invoke: () => ok(),
  };
  // Booth screens differ in which bridge they read first (window.api or
  // window.electron); the demo puts these on both.
  Object.defineProperty(known, "__keys", { value: Object.keys(known), enumerable: false });
  return new Proxy(known, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key !== "string" || key === "then") return undefined;
      // Subscriptions (onSomething) hand back an unsubscribe function.
      if (/^on[A-Z]/.test(key)) return () => () => {};
      if (/^off[A-Z]/.test(key)) return () => {};
      return () => ok();
    },
  });
}
