
// src/components/TemplateSelectionScreen.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { normalizeToFileUrl } from "../utils/mediaUrl";
import { loadGoogleFont } from "../utils/fontLoader";
import { useLayout } from "../utils/useLayout";
import { boothTheme, BoothTopBar, BoothTimer, BoothButton, RADIUS, TYPE, logoOnEveryScreen } from "../components/booth/boothUi";
import { templateDesignOverlay } from "../lib/templateDesign";

/* ---------------------------- Helpers ---------------------------- */
/** Parse capture filename meta: capture_<index>-of-<total>_<timestamp>.jpg */
function parseCaptureMeta(url) {
  const m = String(url).match(/capture_(\d+)-of-(\d+)_([0-9]+)\.(jpg|jpeg|png|webp)$/i);
  return m ? { url, index: +m[1], total: +m[2], timestamp: +m[3] } : null;
}

/* Simple i18n for this screen */
const STRINGS = {
  en: {
    by: "by",
    brandDefaultName: "Studio Photuna",
    brandDefaultSlogan: "Ahead of the moment.",
    instructions1:
      "Select photos on the left. The first selection fills the first slot, and so on.",
    instructions2:
      "When the countdown reaches zero, any unfilled slots will be automatically assigned random photos from your selections.",
    photosCount: "Photos",
    back: "Back",
    next: "Next →",
    slotLabel: (n) => `Slot ${n}`,
    slotBadge: (n) => `#${n}`,
    secondsSuffix: "s",
    pickTitle: "Pick your photos",
    pickHint: "Tap them in the order you want them printed. Tap a photo on the print to take it out.",
    placedHint: "Placed in the order you took them. Tap Next, or Clear to choose again.",
    chosen: (n, m) => `${n} of ${m}`,
    clear: "Clear",
    remove: "Remove photo from slot",
    photo: "Photo",
  },
  tl: {
    by: "gawa ng",
    brandDefaultName: "Studio Photuna",
    brandDefaultSlogan: "Mas nauna sa sandali.",
    instructions1:
      "Pumili ng mga larawan sa kaliwa. Ang unang pili ay mapupunta sa unang puwesto, at iba pa.",
    instructions2:
      "Kapag umabot sa zero ang countdown, ang mga bakanteng puwesto ay awtomatikong mapupunan ng mga larawang napili.",
    photosCount: "Mga Larawan",
    back: "Bumalik",
    next: "Susunod →",
    slotLabel: (n) => `Puwesto ${n}`,
    slotBadge: (n) => `#${n}`,
    secondsSuffix: "seg",
    pickTitle: "Piliin ang iyong mga litrato",
    pickHint: "I-tap ayon sa pagkakasunod na gusto mong ma-print. I-tap ang litrato sa print para alisin ito.",
    placedHint: "Nakaayos ayon sa pagkakakuha. I-tap ang Susunod, o Burahin para pumili ulit.",
    chosen: (n, m) => `${n} sa ${m}`,
    clear: "Burahin",
    remove: "Alisin ang litrato sa puwesto",
    photo: "Litrato",
  },
};

const resolveStrings = (code) => {
  const k = String(code ?? 'en').toLowerCase();
  return (k === "tl" || k === "tagalog" || k === "fil" || k === "filipino")
    ? STRINGS.tl
    : STRINGS.en;
};

/* Resolves the thumbnail URL from wherever AdminDashboard stored it */
const resolveThumbnailSrc = (tpl) => {
  const raw =
    tpl?.previewMeta?.thumbnailDataUrl ??
    tpl?.previewMeta?.thumbnailPath ??
    tpl?.thumbnail ??
    null;
  return raw ? normalizeToFileUrl(raw) : null;
};

/* ---------------------- Main selection screen --------------------- */
export default function TemplateSelectionScreen({
  event = null,
  eventId = "default",
  countdownStart = 40, // fallback if no event timer
  numberOfShots = 1,   // fallback if no event setting
  photos: photosProp,  // optional: pass session photos
  template: templateProp, // IMPORTANT: pass selectedTemplate with saved slots
  autoArrange = false,    // guest flow "skip screens with nothing to choose"
  onNext,
  onCancel,
}) {
  // Appearance + Settings from AdminDashboard
  const [appearance, setAppearance] = useState({
    boothName: "",
    boothSlogan: "",
    logoPath: null,
    headerFont: "Inter",
    generalFont: "Inter",
    buttonFont: "Interphases",
    headerFontColor: "#111827",
    generalFontColor: "#374151",
    bgColor: "#ffffff",
    buttonBgColor: "#2563eb",
    buttonHoverColor: "#1e40af",
    buttonFontColor: "#ffffff",
  });
  const [settings, setSettings] = useState(null);

  // Effective screen strings based on language
  const T = resolveStrings(settings?.language ?? "en");

  // Effective timers & shots

  const effectiveCountdownStart =
    settings?.screenTimers?.photoselect ??
    settings?.screenTimers?.templateselection ?? // legacy/old builds
    countdownStart;

  const effectiveNumberOfShots = settings?.numberOfShots ?? numberOfShots;

  const [timeLeft, setTimeLeft] = useState(effectiveCountdownStart);
  const [photos, setPhotos] = useState([]);
  const [selectedIndices, setSelectedIndices] = useState([]);
  const hasAutoAdvancedRef = useRef(false);

  // Normalize slots from previewMeta if slots is missing or is just a count
  const normalizedSlots = useMemo(() => {
    if (Array.isArray(templateProp?.slots) && templateProp.slots.length > 0) {
      // Already an array of slot objects
      return templateProp.slots;
    }
    // AdminDashboard saved slots live under previewMeta.slots
    return Array.isArray(templateProp?.previewMeta?.slots)
      ? templateProp.previewMeta.slots
      : [];
  }, [templateProp]);

  // NEW: read layout ("4x6","2x6","6x4","6x2") from previewMeta or fall back to 4x6
  const normalizedLayout = useMemo(() => {
    const raw = templateProp?.previewMeta?.layout ?? templateProp?.layout ?? "4x6";
    const key = String(raw).toLowerCase();
    return ["4x6", "2x6", "6x4", "6x2"].includes(key) ? key : "4x6";
  }, [templateProp]);

  const [template, setTemplate] = useState(() => ({
    id: templateProp?.id ?? "",
    name: templateProp?.name ?? "",
    slots: normalizedSlots,
    layout: normalizedLayout,
    thumbnailSrc: resolveThumbnailSrc(templateProp),
  }));

  // Clone slots share a photo with their source — only count primary slots for user assignment
  const primarySlots = useMemo(
    () => (template.slots || []).filter(s => !s.sourceSlotId),
    [template.slots]
  );
  const totalSlots = primarySlots.length;

  /* ---------------- Load template ---------------- */
  useEffect(() => {
    if (templateProp) {
      setTemplate({
        id: templateProp.id ?? "",
        name: templateProp.name ?? "",
        slots: normalizedSlots,
        layout: normalizedLayout,
        thumbnailSrc: resolveThumbnailSrc(templateProp),
      });
      return;
    }

    (async () => {
      try {
        const t = await window.electron.getActiveTemplate(eventId);
        const slotsFromPreview = Array.isArray(t?.previewMeta?.slots)
          ? t.previewMeta.slots
          : [];
        setTemplate({
          id: t?.id ?? "",
          name: t?.name ?? "",
          slots: slotsFromPreview,
          layout: t?.previewMeta?.layout ?? "4x6",
          thumbnailSrc: resolveThumbnailSrc(t),
        });
      } catch (err) {
        console.error("Failed to load template:", err);
        setTemplate({ id: "", name: "", slots: [], layout: "4x6", thumbnailSrc: null });
      }
    })();
  }, [eventId, templateProp]);

  /* ---------------- Load appearance + settings from AdminDashboard ---------------- */
  useEffect(() => {
    (async () => {
      try {
        // Prefer event-scoped values; fall back to global if eventId not supported
        const [app, sett] = await Promise.all([
          window.electron?.getAppearance?.(eventId) ??
          window.electron?.getAppearance?.(),
          window.electron?.getSettings?.(eventId) ??
          window.electron?.getSettings?.(),
        ]);

        if (app) {
          const nextApp = {
            boothName: app.boothName ?? appearance.boothName,
            boothSlogan: app.boothSlogan ?? appearance.boothSlogan,
            logoPath: app.logoPath ?? null,
            headerFont: app.headerFont ?? appearance.headerFont,
            generalFont: app.generalFont ?? appearance.generalFont,
            buttonFont: app.buttonFont ?? appearance.buttonFont,
            headerFontColor: app.headerFontColor ?? appearance.headerFontColor,
            generalFontColor: app.generalFontColor ?? appearance.generalFontColor,
            bgColor: app.bgColor ?? appearance.bgColor,
            buttonBgColor: app.buttonBgColor ?? appearance.buttonBgColor,
            buttonHoverColor: app.buttonHoverColor ?? appearance.buttonHoverColor,
            buttonFontColor: app.buttonFontColor ?? appearance.buttonFontColor,
          };
          setAppearance(nextApp);
          // Load fonts the same way AdminDashboard does
          loadGoogleFont(nextApp.headerFont);
          loadGoogleFont(nextApp.generalFont);
          loadGoogleFont(nextApp.buttonFont);
        }

        if (sett) {
          setSettings(sett);
          // Reset countdown to effective source
          const nextCountdown =
            sett?.screenTimers?.templateselection ?? countdownStart;
          setTimeLeft(nextCountdown);
        }
      } catch (err) {
        console.warn("Failed to load appearance/settings:", err);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  /* ---------------- Load photos: prop first, else latest session ---------------- */
  useEffect(() => {
    (async () => {
      try {
        // Always take at least as many photos as there are template slots.
        const shots = Math.max(effectiveNumberOfShots, totalSlots);
        if (Array.isArray(photosProp) && photosProp.length > 0) {
          // Don't slice — photosProp is already the curated session capture.
          setPhotos(photosProp.map(normalizeToFileUrl));
          return;
        }
        const imgs = await window.electron.getCapturedPhotos(eventId);
        const normalized = (imgs || []).map(normalizeToFileUrl);

        const parsed = normalized.map(parseCaptureMeta).filter(Boolean);

        if (parsed.length > 0) {
          parsed.sort((a, b) => b.timestamp - a.timestamp);
          const latestBatch = parsed.slice(0, shots).map((p) => p.url);
          setPhotos(latestBatch);
        } else {
          // fallback if filenames do not match expected pattern
          setPhotos(normalized.slice(-shots));
        }
      } catch (err) {
        console.error("Failed to load photos:", err);
        setPhotos([]);
      }
    })();
  }, [eventId, effectiveNumberOfShots, totalSlots, photosProp]);

  /* ---------------- Countdown ---------------- */
  useEffect(() => {
    if (timeLeft <= 0) return;
    const id = setInterval(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearInterval(id);
  }, [timeLeft]);

  /* ---------------- Selection logic ---------------- */
  const toggleSelection = (index) => {
    setSelectedIndices((prev) => {
      if (prev.includes(index)) return prev.filter((i) => i !== index);
      if (prev.length >= totalSlots) return prev;
      return [...prev, index];
    });
  };

  const slotAssignments = useMemo(() => {
    const map = {};
    // Map primary slots to selected photo indices sequentially
    primarySlots.forEach((slot, i) => {
      map[slot.id] = selectedIndices[i] ?? null;
    });
    // Clone slots inherit their source slot's assigned photo
    (template.slots || []).forEach(slot => {
      if (slot.sourceSlotId) {
        map[slot.id] = map[slot.sourceSlotId] ?? null;
      }
    });
    return map;
  }, [template.slots, primarySlots, selectedIndices]);

  /* ---------------- Frame and design over the slots ---------------- */
  // The template's active frame and its design layer, drawn over the photos as
  // the print composer does (FrameFilterScreen), so guests see the print they
  // chose while placing photos. Preview only: nothing here changes the print.
  const [frameOverlaySrc, setFrameOverlaySrc] = useState(null);
  useEffect(() => {
    let alive = true;
    const meta = templateProp?.previewMeta ?? {};
    const attached = Array.isArray(meta.attachedFrameIds) ? meta.attachedFrameIds : [];
    const api = typeof window !== "undefined" ? (window.electron ?? window.api) : null;
    setFrameOverlaySrc(null);
    if (!attached.length || !api?.getFrames) return undefined;
    (async () => {
      try {
        const list = await api.getFrames();
        const frames = (Array.isArray(list) ? list : []).filter((f) => attached.includes(f.id));
        const key = normalizedLayout;
        const ov = (f) => f?.previews?.[key]?.originalDataUrl ?? null;
        const chosen = frames.find((f) => f.id === meta.activeFrameId && ov(f)) ?? frames.find((f) => ov(f));
        if (alive) setFrameOverlaySrc(chosen ? ov(chosen) : null);
      } catch {
        if (alive) setFrameOverlaySrc(null);
      }
    })();
    return () => { alive = false; };
  }, [templateProp, normalizedLayout]);
  const designOverlaySrc = useMemo(() => templateDesignOverlay(templateProp), [templateProp]);

  /* ---------------- Save selection ---------------- */
  const onSave = async () => {
    if (hasAutoAdvancedRef.current) return;
    hasAutoAdvancedRef.current = true;

    const payload = {
      eventId,
      templateId: template.id,
      layout: template.layout,
      slots: (template.slots || []).map((slot) => {
        const idx = slotAssignments[slot.id];
        const url = Number.isFinite(idx) ? photos[idx] ?? null : null;
        return {
          slotId: slot.id,
          slotNumber: slot.slotNumber,
          photoIndex: idx,       // keep for backward compatibility
          photoUrl: url,         // NEW: absolute identity of the selected image
        };
      }),

      // Optional: include language/mode for downstream screens if needed
      language: settings?.language ?? "en",
      appMode: settings?.appMode ?? "rental",
    };
    try {
      await window.electron.saveTemplateSelection(payload);
    } catch (err) {
      console.error("Failed to save template selection:", err);
    }
    onNext?.(payload);
  };

  /* ---------------- Auto-fill + auto-advance ---------------- */
  useEffect(() => {
    if (timeLeft !== 0) return;
    if (selectedIndices.length >= totalSlots) return;

    const remaining = Math.max(0, totalSlots - selectedIndices.length);
    const available = photos.map((_, i) => i).filter((i) => !selectedIndices.includes(i));
    const shuffled = [...available].sort(() => Math.random() - 0.5);
    const autoFill = shuffled.slice(0, remaining);

    setSelectedIndices((prev) => [...prev, ...autoFill]);
  }, [timeLeft, totalSlots, photos, selectedIndices]);

  // Stable content key so a new array reference from the parent doesn't trigger a reset
  const photoKey = useMemo(
    () => (photosProp || []).filter(Boolean).join('|'),
    [photosProp]
  );

  // Reset selections when a new session starts (compare by content, not reference)
  useEffect(() => {
    setSelectedIndices([]);
    hasAutoAdvancedRef.current = false;
    prefilledRef.current = false;
    setTimeLeft(effectiveCountdownStart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, photoKey, templateProp?.id, effectiveCountdownStart]);

  useEffect(() => {
    if (timeLeft !== 0) return;
    if (hasAutoAdvancedRef.current) return;
    if (selectedIndices.length >= totalSlots && totalSlots > 0) {
      onSave();
    }
  }, [timeLeft, selectedIndices, totalSlots]);

  // Nothing to choose when the shots exactly fill the template: place them in
  // shooting order and continue through the same save a guest would trigger.
  // Declared after the reset effect above so that reset cannot undo it.
  const autoArrangeReady = autoArrange && totalSlots > 0 && photos.length === totalSlots;

  // Without the skip, still start with the shots placed in shooting order when
  // they exactly fill the template: guests only tap Next, or Clear to choose.
  // Once per session, so Clear really clears.
  const prefilledRef = useRef(false);
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (autoArrange || prefilledRef.current || totalSlots === 0 || photos.length !== totalSlots) return;
    prefilledRef.current = true;
    setSelectedIndices(photos.map((_, i) => i));
    setPrefilled(true);
  }, [autoArrange, totalSlots, photos]);
  useEffect(() => {
    if (prefilled && selectedIndices.length < totalSlots) setPrefilled(false);
  }, [prefilled, selectedIndices, totalSlots]);
  useEffect(() => {
    if (!autoArrangeReady || hasAutoAdvancedRef.current) return;
    if (selectedIndices.length === 0) {
      setSelectedIndices(photos.map((_, i) => i));
    } else if (selectedIndices.length === totalSlots) {
      onSave();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoArrangeReady, selectedIndices, totalSlots]);

  /* ---------------- Circular countdown ring ---------------- */
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const progress = (timeLeft / effectiveCountdownStart) * circumference;

  /* ---------------- Derived styles ---------------- */
  const brandName = appearance.boothName || T.brandDefaultName;
  const brandSlogan = appearance.boothSlogan || T.brandDefaultSlogan;
  const brandColor = appearance.headerFontColor || "#111827";
  const bodyColor = appearance.generalFontColor || "#374151";
  const primaryColor = appearance.buttonBgColor || "#ec4899"; // pink fallback
  const uiFont = appearance.generalFont || "Inter";
  const headerFont = appearance.headerFont || "Inter";
  const buttonFont = appearance.buttonFont || "Interphases";
  const logoPath = appearance.logoPath || null;
  const logoScale = (appearance.logoSize ?? 100) / 100;
  const buttonFontColor = appearance.buttonFontColor || "#000000";
  const buttonHoverColor = appearance.buttonHoverColor || "gray";

  const theme = boothTheme({
    bgColor: appearance.bgColor || "#ffffff",
    headerFontColor: brandColor,
    generalFontColor: bodyColor,
    buttonBgColor: primaryColor,
    buttonHoverColor: appearance.buttonHoverColor,
    buttonFontColor: appearance.buttonFontColor,
    headerFont,
    generalFont: uiFont,
    buttonFont,
  });


  const { isPortrait, isUnsupported } = useLayout();

  /* ---------------- Render ---------------- */
  if (isUnsupported) {
    return (
      <div className="w-full h-screen flex flex-col items-center justify-center text-center gap-6" style={{ backgroundColor: appearance.bgColor }}>
        <p style={{ fontFamily: headerFont, color: brandColor, fontSize: 'clamp(22px, 3vw, 56px)', fontWeight: 'bold' }}>Display Not Supported</p>
        <p style={{ fontFamily: uiFont, color: bodyColor, fontSize: 'clamp(14px, 1.8vw, 34px)' }}>Minimum resolution: 1080 × 1920 (Full HD portrait)</p>
      </div>
    );
  }

  return (
    <div
      className={`w-full h-screen overflow-hidden flex flex-col ${isPortrait ? "" : "p-3"}`}
      style={{ backgroundColor: appearance.bgColor || "#ffffff", color: bodyColor, fontFamily: uiFont }}
    >

      {/* Top bar: logo + timer, the same on every booth screen */}
      <BoothTopBar theme={theme} logoSrc={logoPath} name={brandName} showLogo={logoOnEveryScreen(event)}>
        <BoothTimer theme={theme} seconds={timeLeft} />
      </BoothTopBar>

      {/* ── Body: the print fills in on the left; photos to pick on the right ── */}
      {(() => {
        const layoutKey = normalizedLayout;
        const isStrip = layoutKey === "2x6" || layoutKey === "6x2";
        const tall = layoutKey === "4x6" || layoutKey === "2x6";
        const aspectStyle = {
          aspectRatio:
            layoutKey === "2x6" ? "2 / 6" :
            layoutKey === "6x4" ? "6 / 4" :
            layoutKey === "6x2" ? "6 / 2" :
            "4 / 6",
        };
        const boxClass = isPortrait
          ? (tall ? "h-[40vh] w-auto" : "w-[74vw]")
          : (tall ? "h-[66vh] w-auto" : layoutKey === "6x2" ? "w-[44vw]" : "w-[46vw]");
        const full = selectedIndices.length >= totalSlots && totalSlots > 0;

        // Tapping a filled slot gives its photo back.
        const Canvas = (
          <div className="relative w-full h-full bg-white">
            {template.slots.length === 0 && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center bg-gray-50">
                <div className="text-sm text-gray-500 font-medium">Template preview</div>
                <div className="text-xs text-gray-400">No slot layout saved</div>
              </div>
            )}
            {template.slots.map((slot, idx) => {
              const photoIndex = slotAssignments[slot.id];
              const src = Number.isFinite(photoIndex) ? photos[photoIndex] : null;
              const slotNum = slot.slotNumber ?? idx + 1;
              const removable = src && !slot.sourceSlotId;
              return (
                <div
                  key={slot.id ?? idx}
                  className="absolute overflow-hidden"
                  role={removable ? "button" : undefined}
                  aria-label={removable ? `${T.remove} ${slotNum}` : undefined}
                  onClick={removable ? () => toggleSelection(photoIndex) : undefined}
                  style={{
                    left: `${slot.x * 100}%`,
                    top: `${slot.y * 100}%`,
                    width: `${slot.w * 100}%`,
                    height: `${slot.h * 100}%`,
                    transform: `rotate(${slot.rotation || 0}deg)`,
                    transformOrigin: "center",
                    cursor: removable ? "pointer" : "default",
                  }}
                >
                  {src ? (
                    <img src={src} className="w-full h-full object-cover" alt="" draggable={false} />
                  ) : (
                    // The preview is white paper, so empty slots use neutral paper tones.
                    <div className="w-full h-full flex items-center justify-center" style={{ backgroundColor: "rgba(0,0,0,0.05)", border: "1px dashed rgba(0,0,0,0.25)" }}>
                      <span className="font-bold" style={{ color: "rgba(0,0,0,0.45)", fontSize: "clamp(14px, 1.6vw, 26px)" }}>{slotNum}</span>
                    </div>
                  )}
                </div>
              );
            })}
            {frameOverlaySrc && (
              <img src={frameOverlaySrc} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 w-full h-full pointer-events-none" />
            )}
            {designOverlaySrc && (
              <img src={designOverlaySrc} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 w-full h-full pointer-events-none" />
            )}
          </div>
        );
        const sheet = (key) => (
          <div
            key={key}
            className={`relative overflow-hidden ${boxClass}`}
            style={{ ...aspectStyle, borderRadius: 4, boxShadow: "0 18px 50px rgba(0,0,0,0.22)" }}
          >
            {Canvas}
          </div>
        );
        // Strips print two to a sheet: tall strips side by side, wide ones stacked.
        const print = !isStrip ? sheet("a") : (
          <div className={`flex ${layoutKey === "2x6" ? "flex-row" : "flex-col"} items-center justify-center gap-4`}>
            {sheet("a")}{sheet("b")}
          </div>
        );

        return (
          <div className={`flex-1 min-h-0 ${isPortrait ? "flex flex-col" : "grid grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)] gap-2"}`}>
            {/* Stage */}
            <section className="min-h-0 min-w-0 flex items-center justify-center" style={isPortrait ? { height: "46vh" } : undefined}>
              {print}
            </section>

            {/* Panel */}
            <section className="min-h-0 min-w-0 flex flex-col" style={isPortrait ? { flex: 1 } : { borderLeft: `1px solid ${theme.line}` }}>
              <div className={`shrink-0 ${isPortrait ? "px-[4vw] pt-2" : "px-7 pt-2"}`}>
                <h2 style={{ ...TYPE.title, fontFamily: headerFont, color: brandColor }}>{T.pickTitle}</h2>
                <p className="mt-1" style={{ ...TYPE.caption, color: theme.muted }}>{prefilled ? T.placedHint : T.pickHint}</p>
                <div className="mt-3 flex items-center gap-3" aria-live="polite">
                  <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: theme.line }}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${totalSlots ? (selectedIndices.length / totalSlots) * 100 : 0}%`, backgroundColor: theme.accent }}
                    />
                  </div>
                  <span className="tabular-nums" style={{ ...TYPE.caption, fontWeight: 700, color: theme.text }}>
                    {T.chosen(selectedIndices.length, totalSlots)}
                  </span>
                </div>
              </div>

              <div className={`flex-1 min-h-0 overflow-y-auto light-scroll ${isPortrait ? "px-[4vw] pt-3" : "px-7 pt-4"}`}>
                {/* Portrait: up to four shots sit in one row, so none is left
                    alone on a second row behind the Next bar. */}
                <div className={`grid ${isPortrait && photos.length <= 4 ? "grid-cols-4" : "grid-cols-3"} gap-3 pb-3`}>
                  {photos.map((src, i) => {
                    const selected = selectedIndices.includes(i);
                    const order = selected ? selectedIndices.indexOf(i) + 1 : null;
                    const dimmed = full && !selected;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => toggleSelection(i)}
                        aria-pressed={selected}
                        aria-label={`${T.photo} ${i + 1}`}
                        className="relative overflow-hidden transition active:scale-95"
                        style={{
                          aspectRatio: "4 / 3",
                          borderRadius: RADIUS.tile,
                          outline: `3px solid ${selected ? theme.accent : "transparent"}`,
                          outlineOffset: 2,
                          border: `1px solid ${theme.line}`,
                          opacity: dimmed ? 0.45 : 1,
                        }}
                      >
                        <img src={src} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" />
                        {selected && (
                          <span
                            className="absolute flex items-center justify-center rounded-full font-bold"
                            style={{ top: 8, left: 8, width: 30, height: 30, fontSize: 15, backgroundColor: theme.accent, color: theme.accentText, fontFamily: buttonFont }}
                          >
                            {order}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={`shrink-0 flex items-center gap-3 ${isPortrait ? "px-[4vw] pb-[2vh] pt-3" : "px-7 pb-5 pt-4"}`} style={{ borderTop: `1px solid ${theme.line}` }}>
                {selectedIndices.length > 0 && (
                  <BoothButton theme={theme} variant="ghost" size="lg" onClick={() => setSelectedIndices([])}>
                    {T.clear}
                  </BoothButton>
                )}
                {onCancel && (
                  <BoothButton theme={theme} variant="secondary" size="lg" onClick={onCancel}>
                    {T.back}
                  </BoothButton>
                )}
                <div className="flex-1">
                  <BoothButton
                    theme={theme}
                    size="lg"
                    fullWidth
                    onClick={onSave}
                    disabled={selectedIndices.length < totalSlots || selectedIndices.length === 0}
                  >
                    {T.next}
                  </BoothButton>
                </div>
              </div>
            </section>
          </div>
        );
      })()}

    </div>
  );
}