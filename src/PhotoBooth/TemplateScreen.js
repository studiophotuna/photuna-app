
// src/components/TemplateScreen.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { normalizeToFileUrl } from "../utils/mediaUrl";
import { loadGoogleFont } from "../utils/fontLoader";
import { getBridge } from "../utils/bridge";
import { useLayout } from "../utils/useLayout";
import { boothTheme, BoothTopBar, BoothTimer, TYPE, SCREEN_MOTION, logoOnEveryScreen } from "../components/booth/boothUi";
import useUsbLiveView from "../hooks/useUsbLiveView";
import { isUsbLiveViewSupported } from "../services/usbLiveView";
import { templateDesignOverlay } from "../lib/templateDesign";
import { openCameraStream } from "../utils/camera";

const PORTRAIT_PAGE_SIZE = 4;

/* --------------------------- Responsive SVG icons --------------------------- */
const PhotoStripVertical = () => (
  <svg
    className="w-full max-w-[120px] sm:max-w-[140px] md:max-w-[160px]"
    viewBox="0 0 80 150"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect x="6" y="6" width="68" height="138" rx="8" stroke="#000" strokeWidth="4" fill="#fff" />
    <rect x="16" y="18" width="48" height="30" rx="3" fill="#e5e5e5" />
    <rect x="16" y="56" width="48" height="30" rx="3" fill="#e5e5e5" />
    <rect x="16" y="94" width="48" height="30" rx="3" fill="#e5e5e5" />
  </svg>
);

const PhotoStripHorizontal = () => (
  <svg
    className="w-full max-w-[140px] sm:max-w-[160px] md:max-w-[180px]"
    viewBox="0 0 180 80"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect x="6" y="6" width="168" height="68" rx="8" stroke="#000" strokeWidth="4" fill="#fff" />
    <rect x="18" y="14" width="36" height="52" rx="3" fill="#e5e5e5" />
    <rect x="62" y="14" width="36" height="52" rx="3" fill="#e5e5e5" />
    <rect x="106" y="14" width="36" height="52" rx="3" fill="#e5e5e5" />
  </svg>
);

const PostcardSquare = () => (
  <svg
    className="w-full max-w-[140px] sm:max-w-[160px] md:max-w-[180px]"
    viewBox="0 0 140 120"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect x="6" y="6" width="128" height="108" rx="8" stroke="#000" strokeWidth="4" fill="#fff" />
    <rect x="18" y="18" width="92" height="84" rx="4" fill="#e5e5e5" />
  </svg>
);

const PostcardLandscape = () => (
  <svg
    className="w-full max-w-[160px] sm:max-w-[180px] md:max-w-[200px]"
    viewBox="0 0 160 110"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect x="6" y="6" width="148" height="98" rx="8" stroke="#000" strokeWidth="4" fill="#fff" />
    <rect x="16" y="18" width="120" height="72" rx="4" fill="#e5e5e5" />
  </svg>
);

/**
 * A template as the print it makes: its own photo slots filled with a sample
 * photo, under its first frame, on white paper. Guests see what they will get
 * instead of an abstract thumbnail.
 */
const SAMPLE_PHOTO = `${process.env.PUBLIC_URL || ""}/tone-preview.jpg`;
function TemplateSample({ slots, layout, overlaySrc, designSrc, sizeClass }) {
  const aspect = { "2x6": "2 / 6", "6x4": "6 / 4", "6x2": "6 / 2" }[layout] || "4 / 6";
  return (
    <div
      className={`relative overflow-hidden ${sizeClass}`}
      style={{ aspectRatio: aspect, backgroundColor: "#ffffff", borderRadius: 4, boxShadow: "0 14px 40px rgba(0,0,0,0.22)" }}
    >
      {slots.map((slot, i) => (
        <div
          key={slot.id ?? i}
          className="absolute overflow-hidden"
          style={{
            left: `${(slot.x ?? 0) * 100}%`,
            top: `${(slot.y ?? 0) * 100}%`,
            width: `${(slot.w ?? 0) * 100}%`,
            height: `${(slot.h ?? 0) * 100}%`,
            transform: `rotate(${slot.rotation || 0}deg)`,
            backgroundColor: "#e5e7eb",
          }}
        >
          <img src={SAMPLE_PHOTO} alt="" draggable={false} className="w-full h-full object-cover" />
        </div>
      ))}
      {overlaySrc && (
        <img src={overlaySrc} alt="" draggable={false} className="absolute inset-0 w-full h-full pointer-events-none" style={{ objectFit: "fill" }} />
      )}
      {designSrc && (
        <img src={designSrc} alt="" draggable={false} className="absolute inset-0 w-full h-full pointer-events-none" style={{ objectFit: "fill" }} />
      )}
    </div>
  );
}

/** Two-up strip preview: supports vertical (2x6) and horizontal (6x2) */
function TwoUpStrip({
  src,
  alt = "strip",
  orientation = "2x6",          // ✅ real default; do NOT use "2x6" || "6x2"
  size = 300,                    // main dimension in px (height for 2x6, width for 6x2)
  rotatePrimary = 0,
  rotateDuplicate = 30,          // rotation in degrees for the slanted copy (15 looks nice for 6x2)
  className = "",
}) {
  const key = String(orientation).toLowerCase();
  const isVertical = key === "2x6"; // true for 2x6, false for 6x2

  // Container uses height for vertical, width for horizontal
  const containerStyle = isVertical
    ? { height: `${size}px`, width: "100%" }
    : { width: `${size}px`, height: "100%" };

  // Shared base classes for the images
  // Thin edge, no heavy shadow (booth premium style).
  const baseImg = "border border-black/10";

  return (
    <div className={`relative w-full h-[350px] pointer-events-none ${className}`}>
      <div className="relative" style={containerStyle}>
        {/* Primary strip (centered) */}
        <img
          src={src}
          alt={alt}
          className={`${baseImg} ${isVertical ? "h-[350px]" : "w-[350px]"} ${isVertical ? "absolute left-1/2 -translate-x-1/2" : "absolute left-1/2 top-1/2 -translate-x-1/2"
            }`}
          style={{
            transformOrigin: "left center",
          }}
        />

        {/* Duplicate strip (slanted) */}
        <img
          src={src}
          alt={`${alt} (duplicate)`}
          className={`${baseImg} ${isVertical ? "h-[350px]" : "w-[350px]"} ${isVertical ? "" : "absolute bottom-1/2"}`}
          style={{
            transform: `rotate(${isVertical ? rotateDuplicate : 30}deg)`,
          }}
        />
      </div>
    </div>
  );
}

/* ------------------------------ Helpers & defaults ------------------------------ */

const DEFAULT_PLACEHOLDERS = [
  { id: "photoVertical", name: "Photo Strips", icon: <PhotoStripVertical /> },
  { id: "photoHorizontal", name: "Photo Strips Horizontal", icon: <PhotoStripHorizontal /> },
  { id: "postcardSquare", name: "Postcards", icon: <PostcardSquare /> },
  { id: "postcardLandscape", name: "Postcards Landscape", icon: <PostcardLandscape /> },
];

const DEFAULT_APPEARANCE = {
  boothName: "Studio Photuna",
  boothSlogan: "Ahead of the moment.",
  headerFont: "Ramillas",
  generalFont: "Interphases",
  headerFontColor: "#111827",
  generalFontColor: "#374151",
  bgColor: "#ffffff",
  logoPath: null,
  backgroundMediaPath: null,
  backgroundType: "media",
  buttonBgColor: "#2563eb",
  buttonHoverColor: "#1e40af",
  buttonFont: "Interphases",
  buttonFontColor: "#ffffff",
};

const DEFAULT_TIMERS = {
  template: 50,
};

/* ------------------------------ Minimal i18n ------------------------------ */
const LOCALES = {
  en: {
    choose: "Choose",
    your: "your",
    template: "Template",
    descBusiness: "Tap a design. You'll pay next, then take your photos.",
    descRental: "Tap a design to start taking photos.",
    secondsSuffix: "s",
    photo: "photo",
    photos: "photos",
  },
  tl: {
    choose: "Pumili",
    your: "ng iyong",
    template: "Template",
    descBusiness: "Mag-tap ng disenyo. Magbabayad ka muna, saka kukuha ng litrato.",
    descRental: "Mag-tap ng disenyo para magsimulang kumuha ng litrato.",
    secondsSuffix: "seg",
    photo: "litrato",
    photos: "litrato",
  },
};
// Settings store Filipino as "fil"; these strings are keyed "tl".
const LOCALE_ALIASES = { fil: "tl", filipino: "tl", tagalog: "tl" };
function resolveLocale(code) {
  const key = String(code || "en").toLowerCase();
  return LOCALES[LOCALE_ALIASES[key] ?? key] || LOCALES.en;
}

function withCacheBust(url, version) {
  if (!url) return url;
  // Data URLs don’t need cache busting
  if (typeof url === "string" && url.startsWith("data:")) return url;

  try {
    // Ensure we have a proper URL (works for file:// and http(s)://)
    const u = new URL(url);
    u.searchParams.set("v", String(version ?? Date.now()));
    return u.toString();
  } catch {
    // Fallback for raw file paths that slipped past normalizeToFileUrl
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}v=${version ?? Date.now()}`;
  }
}

/* -------------------------------- Component -------------------------------- */
export default function TemplateScreen({
  templates = [],
  event = null,
  eventId = null,
  eventConfig = null,
  onSelect = () => { },
  onApplyTemplate = null,
  onCancel = () => { },
  defaultTimer = DEFAULT_TIMERS.template,
  cameraStreamRef = null,
  paymentNext = null, // from the guest flow: is payment the step after this one?
  frames = [],        // the event's frames, to show each template under its own
}) {
  const api = getBridge();
  const { isPortrait, isUnsupported } = useLayout();

  /* ---------- Load global fallbacks when no event prop is passed ---------- */
  const [globalAppearance, setGlobalAppearance] = useState(null);
  const [globalSettings, setGlobalSettings] = useState(null);
  const [loadedEvent, setLoadedEvent] = useState(event ?? null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [itemsPerView, setItemsPerView] = useState(4);

  // Photo source "usb": keep the USB camera's live view running while the guest picks
  // a template, so the photo screen's preview appears at once.
  const usbCameraSelected = isUsbLiveViewSupported()
    && (globalSettings?.cameraSource ?? event?.settings?.cameraSource) === "usb";
  useUsbLiveView(usbCameraSelected, null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        if (!api) return;
        // Load event by id if not provided
        if (!event && eventId && api.getEvents) {
          const all = await api.getEvents();
          const found = Array.isArray(all)
            ? all.find((e) => String(e.id) === String(eventId))
            : null;
          if (mounted && found) setLoadedEvent(found);
        }
        // Global appearance/settings as fallback
        if (api.getAppearance) {
          const a = await api.getAppearance();
          if (mounted) setGlobalAppearance(a ?? null);
        }
        if (api.getSettings) {
          const s = await api.getSettings();
          if (mounted) setGlobalSettings(s ?? null);
        }
      } catch (err) {
        console.warn("TemplateScreen: load fallbacks failed", err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [api, event, eventId]);

  useEffect(() => {
    let mounted = true;

    const preloadCamera = async () => {
      try {
        if (cameraStreamRef?.current ?? window.__cameraStream) return;
        // The USB camera's live view is the preview; the photo screen opens the webcam
        // itself only if that live view is unavailable.
        if (event?.settings?.cameraSource === "usb" && isUsbLiveViewSupported()) return;

        const deviceId = event?.settings?.selectedCameraId;
        const videoConstraints = deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { width: { ideal: 1920 }, height: { ideal: 1080 } };

        const stream = await openCameraStream(videoConstraints, { facingMode: event?.settings?.facingMode ?? "user" });

        if (!mounted) return;

        if (cameraStreamRef) cameraStreamRef.current = stream;
        window.__cameraStream = stream;
      } catch (err) {
        console.warn("Camera preload failed:", err);
      }
    };

    preloadCamera();

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const updateItemsPerView = () => {
      const width = window.innerWidth;

      if (isPortrait) setItemsPerView(PORTRAIT_PAGE_SIZE); // one 2×2 page
      else if (width >= 1280) setItemsPerView(4); // desktop
      else if (width >= 768) setItemsPerView(2);
      else setItemsPerView(1);
    };

    updateItemsPerView();
    window.addEventListener("resize", updateItemsPerView);

    return () => window.removeEventListener("resize", updateItemsPerView);
  }, [isPortrait]);

  const currentEvent = loadedEvent ?? event ?? null;

  /* ------------------------------ Resolve appearance ------------------------------ */
  const cfg = currentEvent?.config ?? eventConfig ?? {};
  const appearance = useMemo(() => {
    const evApp = currentEvent?.appearance ?? {};
    const gApp = globalAppearance ?? {};
    const merged = { ...DEFAULT_APPEARANCE, ...gApp, ...evApp };
    return {
      ...merged,
      logoPath: merged.logoPath ? normalizeToFileUrl(merged.logoPath) : null,
      backgroundMediaPath: merged.backgroundMediaPath
        ? normalizeToFileUrl(merged.backgroundMediaPath)
        : null,
      // Blank names fall back like missing ones, as on the other booth screens.
      boothName: evApp.boothName || gApp.boothName || cfg?.eventName || "Studio Photuna",
    };
  }, [currentEvent, globalAppearance, cfg?.eventName]);

  const {
    logoPath,
    backgroundMediaPath,
    boothSlogan,
    boothName,
    headerFont,
    generalFont,
    headerFontColor,
    generalFontColor,
    bgColor,
    buttonBgColor,
    buttonHoverColor,
    buttonFontColor,
    buttonFont,
  } = appearance;

  /* ------------------------------ Fonts ------------------------------ */
  useEffect(() => {
    loadGoogleFont(headerFont);
    loadGoogleFont(generalFont);
    loadGoogleFont(buttonFont);
  }, [headerFont, generalFont, buttonFont]);

  /* ------------------------------ Language / copy ------------------------------ */
  const langCode =
    currentEvent?.settings?.language ??
    globalSettings?.language ??
    "en";
  const t = resolveLocale(langCode);

  /* ------------------------------ App mode / payment copy ------------------------------ */
  const appMode =
    currentEvent?.settings?.appMode ?? globalSettings?.appMode ?? "rental";
  const paymentEnabled =
    currentEvent?.settings?.business?.paymentEnabled ??
    globalSettings?.business?.paymentEnabled ??
    false;

  const description =
    (paymentNext ?? (appMode === "business" && paymentEnabled)) ? t.descBusiness : t.descRental;

  /* ------------------------------ Templates ------------------------------ */
  const normalizeTemplate = (tpl) => {
    if (!tpl) return null;
    const id =
      tpl.id ??
      tpl.templateId ??
      `${tpl.name ?? "tpl"}-${Math.random().toString(36).slice(2, 6)}`;
    const name = tpl.name ?? tpl.title ?? "Template";
    const thumbRaw =
      tpl.previewMeta?.thumbnailDataUrl ??
      tpl.previewMeta?.thumbnailPath ??
      tpl.thumbnail ??
      null;

    const layout = tpl.previewMeta?.layout ?? tpl.layout ?? null;
    const version =
      tpl.previewMeta?.updatedAt ??
      tpl.previewMeta?.thumbnailVersion ??
      null; // (Patch B will provide updatedAt)

    const thumb = thumbRaw ? normalizeToFileUrl(thumbRaw) : null;
    const thumbSrc = thumb ? withCacheBust(thumb, version) : null;
    const isTwoBySix = String(layout).toLowerCase() === "2x6";

    let icon;
    if (thumb) {
      // For 2×6, show two copies with the lower one slanted.
      icon = isTwoBySix ? (
        <TwoUpStrip src={thumb} alt={name} />
      ) : (
        <img
          src={thumb}
          alt={name}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      );
    } else {
      // No thumbnail: choose a default icon based on layout
      const layoutKey = String(layout || "").toLowerCase();

      if (layoutKey === "2x6") {
        // Two-up vertical strips for 2×6 (without real thumbnail)
        icon = (
          <div className="relative pointer-events-none h-full w-full">
            <div className="absolute left-1/2 -translate-x-1/2 h-[350px] mx-auto">
              <PhotoStripVertical />
            </div>
            <div className="h-[350px] mx-auto rotate-[30deg] shadow-lg border">
              <PhotoStripVertical />
            </div>
          </div>
        );
      } else if (layoutKey === "6x2") {
        // Horizontal strip placeholder for 6×2
        icon = <PhotoStripHorizontal />;
      } else if (layoutKey === "6x4") {
        // Landscape postcard placeholder for 6×4
        icon = <PostcardLandscape />;
      } else {
        // Default to postcard (portrait-ish) for 4×6 or unknown
        icon = <PostcardSquare />;
      }
    }
    // Its photo slots and first frame, for the drawn sample.
    const slots = Array.isArray(tpl.previewMeta?.slots) ? tpl.previewMeta.slots : [];
    const frameIds = [tpl.previewMeta?.activeFrameId, ...(tpl.previewMeta?.attachedFrameIds ?? [])].filter(Boolean);
    const layoutKey = String(layout || "4x6").toLowerCase();
    const overlaySrc = frameIds
      .map((fid) => frames.find((f) => f?.id === fid)?.previews?.[layoutKey]?.originalDataUrl)
      .find(Boolean) || null;
    const photoCount = slots.filter((sl) => !sl.sourceSlotId).length;
    const designSrc = templateDesignOverlay(tpl);
    return { id, name, layout, thumbSrc, icon, slots, overlaySrc, designSrc, photoCount };
  };

  const finalTemplates =
    Array.isArray(currentEvent?.appliedTemplates) && currentEvent.appliedTemplates.length > 0
      ? currentEvent.appliedTemplates.map(normalizeTemplate).filter(Boolean)
      : Array.isArray(templates) && templates.length > 0
        ? templates.map(normalizeTemplate).filter(Boolean)
        : DEFAULT_PLACEHOLDERS;

  /* ------------------------------ Timers ------------------------------ */
  const resolvedTimer =
    currentEvent?.settings?.screenTimers?.template ??
    globalSettings?.screenTimers?.template ??
    defaultTimer;

  const totalTime = Math.max(1, Number(resolvedTimer) || DEFAULT_TIMERS.template);
  const [mounted, setMounted] = useState(false);
  const [timeLeft, setTimeLeft] = useState(totalTime);

  useEffect(() => setTimeLeft(totalTime), [totalTime]);

  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const progress = (timeLeft / totalTime) * circumference;

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (timeLeft <= 0) {
      setTimeout(() => onCancel(), 700);
      return;
    }
    const interval = setInterval(() => setTimeLeft((prev) => prev - 1), 1000);
    return () => clearInterval(interval);
  }, [timeLeft, onCancel]);

  const carouselRef = useRef(null);

  const totalPages = Math.max(1, Math.ceil(finalTemplates.length / itemsPerView));

  // Portrait shows the templates as whole 2×2 pages that always fit the screen.
  const portraitPages = useMemo(() => {
    const pages = [];
    for (let i = 0; i < finalTemplates.length; i += PORTRAIT_PAGE_SIZE) {
      pages.push(finalTemplates.slice(i, i + PORTRAIT_PAGE_SIZE));
    }
    return pages;
  }, [finalTemplates]);

  const getPageStartPositions = () => {
    const el = carouselRef.current;
    if (!el) return [];

    // Portrait scrolls vertically through whole pages; landscape scrolls sideways.
    if (isPortrait) {
      return Array.from(el.querySelectorAll("[data-template-page]")).map((page) => page.offsetTop);
    }

    const cards = Array.from(el.querySelectorAll("[data-template-card]"));
    if (!cards.length) return [];

    const starts = [];
    for (let i = 0; i < cards.length; i += itemsPerView) {
      starts.push(cards[i].offsetLeft);
    }

    return starts;
  };

  const updateCarouselButtons = () => {
    const el = carouselRef.current;
    if (!el) return;

    const pageStarts = getPageStartPositions();
    if (!pageStarts.length) {
      setActiveIndex(0);
      return;
    }

    const currentScroll = isPortrait ? el.scrollTop : el.scrollLeft;

    let closestIndex = 0;
    let closestDistance = Infinity;

    pageStarts.forEach((start, index) => {
      const distance = Math.abs(currentScroll - start);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });

    setActiveIndex(Math.min(closestIndex, pageStarts.length - 1));
  };

  const scrollToIndex = (index) => {
    const el = carouselRef.current;
    if (!el) return;

    const pageStarts = getPageStartPositions();
    if (!pageStarts.length) return;

    const safeIndex = Math.max(0, Math.min(index, pageStarts.length - 1));

    setActiveIndex(safeIndex);

    el.scrollTo({
      [isPortrait ? "top" : "left"]: pageStarts[safeIndex],
      behavior: "smooth",
    });
  };

  useEffect(() => {
    const el = carouselRef.current;
    if (!el) return;

    const clampActiveIndex = () => {
      setActiveIndex((prev) => Math.min(prev, totalPages - 1));
    };

    clampActiveIndex();

    const handleScroll = () => {
      updateCarouselButtons();
    };

    const handleResize = () => {
      clampActiveIndex();

      requestAnimationFrame(() => {
        updateCarouselButtons();
      });
    };

    requestAnimationFrame(() => {
      updateCarouselButtons();
    });

    el.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleResize);

    return () => {
      el.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleResize);
    };
  }, [finalTemplates.length, itemsPerView, totalPages, isPortrait]); // eslint-disable-line react-hooks/exhaustive-deps


  /* ------------------------------ Background media ------------------------------ */
  const isGif =
    !!backgroundMediaPath && backgroundMediaPath.toLowerCase().endsWith(".gif");

  const theme = boothTheme({
    bgColor, headerFontColor, generalFontColor, buttonBgColor, buttonHoverColor, buttonFontColor,
    headerFont, generalFont,
  });

  if (isUnsupported) {
    return (
      <div className="w-full h-screen flex flex-col items-center justify-center text-center gap-6" style={{ backgroundColor: bgColor }}>
        <p style={{ fontFamily: headerFont, color: headerFontColor, fontSize: 'clamp(22px, 3vw, 56px)', fontWeight: 'bold' }}>Display Not Supported</p>
        <p style={{ fontFamily: generalFont, color: generalFontColor, fontSize: 'clamp(14px, 1.8vw, 34px)' }}>Minimum resolution: 1080 × 1920 (Full HD portrait)</p>
      </div>
    );
  }

  const renderTemplateCard = (tpl) => (
    <button
      key={tpl.id}
      data-template-card
      onClick={() => {
        onSelect(tpl);
        if (typeof onApplyTemplate === "function") onApplyTemplate(tpl);
      }}
      className={`${isPortrait ? "w-full h-full min-h-0 p-2 justify-center" : "flex-shrink-0 snap-start w-[26vw] min-w-[240px] max-w-[460px] p-3"} flex flex-col items-center group touch-manipulation rounded-xl focus:outline-none focus-visible:ring-4`}
      style={{ backgroundColor: "transparent" }}
    >
      <div
        className={`flex justify-center w-full ${isPortrait
          // Tall designs fill the cell; wide ones sit with their label, centred.
          ? (["6x4", "6x2"].includes(String(tpl.layout).toLowerCase()) ? "items-center" : "flex-1 min-h-0 items-end")
          : "h-[52vh] items-center"} transition-transform duration-200 group-active:scale-[0.97]`}
      >
        {tpl.slots.length > 0 ? (
          <TemplateSample
            slots={tpl.slots}
            layout={String(tpl.layout || "4x6").toLowerCase()}
            overlaySrc={tpl.overlaySrc}
            designSrc={tpl.designSrc}
            sizeClass={["6x4", "6x2"].includes(String(tpl.layout).toLowerCase()) ? "w-[92%]" : "h-[92%]"}
          />
        ) : (
          // No slots saved with the template: its uploaded thumbnail, or a layout icon.
          <div className={`pointer-events-none flex items-center justify-center ${["6x4", "6x2"].includes(String(tpl.layout).toLowerCase()) ? "w-[92%]" : "h-[92%]"}`}>
            {tpl.thumbSrc ? (
              <img
                src={tpl.thumbSrc}
                alt={tpl.name}
                className="max-w-full max-h-full object-contain"
                style={{ border: `1px solid ${theme.line}`, borderRadius: 6 }}
              />
            ) : (
              <div className="w-full h-full">{tpl.icon}</div>
            )}
          </div>
        )}
      </div>

      <div
        className="text-center transition-opacity group-hover:opacity-100"
        style={{
          ...TYPE.body,
          fontWeight: 600,
          marginTop: "clamp(10px, 1.6vh, 18px)",
          fontFamily: generalFont,
          color: theme.text,
          opacity: 0.9,
        }}
      >
        {tpl.name}
      </div>
      {/* Names often already say it ("Chrome · 4x6 · 4 photos"). */}
      {tpl.photoCount > 0 && !/\d+\s*(photos?|shots?|litrato)/i.test(tpl.name) && (
        <div style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted, marginTop: 2 }}>
          {tpl.photoCount} {tpl.photoCount === 1 ? t.photo : t.photos}
        </div>
      )}
    </button>
  );

  return (
    <motion.div
      {...SCREEN_MOTION}
      className="relative w-full h-screen overflow-hidden flex flex-col"
      style={{ backgroundColor: bgColor }}
    >
      {/* Top bar: logo + timer, the same on every booth screen */}
      <BoothTopBar theme={theme} logoSrc={logoPath} name={boothName} showLogo={logoOnEveryScreen(event)}>
        <BoothTimer theme={theme} seconds={timeLeft} />
      </BoothTopBar>

      {/* Title + description */}
      <div className="shrink-0 relative z-10" style={{ padding: "0 clamp(16px, 3vw, 48px)" }}>
        <h1 style={{ ...TYPE.display, fontFamily: headerFont, color: headerFontColor }}>
          {t.choose} {t.your} <span className="italic">{t.template}</span>
        </h1>
        {description && (
          <p style={{ ...TYPE.body, fontFamily: generalFont, color: theme.muted, marginTop: 8 }}>
            {description}
          </p>
        )}
      </div>

      {/* Row 2: Description + carousel + nav dots */}
      <div className="flex-1 min-h-0 flex flex-col w-full relative z-10 overflow-hidden" style={{ marginTop: '1vh' }}>
        <motion.div
          className="relative flex-1 min-h-0 flex flex-col w-full"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2, duration: 0.5 }}
        >

          {/* Carousel */}
          <div
            ref={carouselRef}
            className={`template-carousel flex-1 min-h-0 ${isPortrait ? "overflow-y-auto overflow-x-hidden snap-y snap-mandatory" : "flex items-center overflow-x-auto overflow-y-hidden snap-x snap-mandatory"} [scrollbar-width:none] [-ms-overflow-style:none]`}
            style={{ WebkitOverflowScrolling: "touch", scrollBehavior: "smooth", ...(isPortrait ? { padding: '0 4vw' } : {
              paddingTop: '1rem',
              paddingBottom: '1rem',
              // Cards line up with the title above: its inset less the card's own 12px padding.
              paddingInline: 'calc(clamp(16px, 3vw, 48px) - 12px)',
              scrollPaddingInline: 'calc(clamp(16px, 3vw, 48px) - 12px)',
            }) }}
          >
            <div
              className={isPortrait ? "flex flex-col h-full" : "flex gap-6 sm:gap-8 lg:gap-10 items-center"}
              style={isPortrait ? undefined : { margin: '0 auto' }}
            >
              {isPortrait
                ? portraitPages.map((page, pageIndex) => (
                    <div
                      key={pageIndex}
                      data-template-page
                      className="grid grid-cols-2 gap-4 sm:gap-6 snap-start"
                      style={{
                        flex: "0 0 100%",
                        minHeight: 0,
                        // A short last page keeps half-height cards, centred, so
                        // it does not leave the lower half of the screen empty.
                        gridTemplateRows: page.length > 2 ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 50%)",
                        alignContent: page.length > 2 ? "stretch" : "center",
                      }}
                    >
                      {page.map(renderTemplateCard)}
                    </div>
                  ))
                : finalTemplates.map(renderTemplateCard)}
            </div>
          </div>

          <div className="shrink-0 flex justify-center" style={{ paddingTop: '0.5vh', paddingBottom: '0.5vh' }}>
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-full"
              style={{
                backgroundColor: "transparent",
              }}
            >
              {Array.from({ length: totalPages }).map((_, i) => {
                const isActive = activeIndex === i;

                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => scrollToIndex(i)}
                    aria-label={`Go to page ${i + 1}`}
                    className="touch-manipulation rounded-full transition-all duration-300 ease-out"
                    style={{
                      width: isActive ? 28 : 10,
                      height: 10,
                      backgroundColor: isActive ? buttonBgColor : theme.line,
                      WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    <span className="sr-only">{`Page ${i + 1}`}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <style>{`
            .template-carousel::-webkit-scrollbar {
              display: none;
            }
          `}</style>
        </motion.div>
      </div>

    </motion.div>
  );
}
