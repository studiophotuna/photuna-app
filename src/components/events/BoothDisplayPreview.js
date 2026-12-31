// src/components/events/BoothDisplayPreview.js
//
// Appearance → Live Preview: the booth's real welcome screen at the size of a
// booth display, scaled down to fit the card. The screen runs in an iframe of
// this app (?boothPreview, see screens/BoothScreenPreview.js) that is exactly
// the display's size, so the booth's own layout rules (vw/vh, portrait mode,
// clamped type sizes) apply as they will on the booth.

import React, { useEffect, useRef, useState } from "react";
import { BOOTH_PREVIEW_MESSAGE } from "../../screens/BoothScreenPreview";

export const PREVIEW_RESOLUTIONS = [
  { value: "1080p", label: "1080p", w: 1920, h: 1080 },
  { value: "2k", label: "2K", w: 2560, h: 1440 },
  { value: "4k", label: "4K", w: 3840, h: 2160 },
];

export const PREVIEW_ORIENTATIONS = [
  { value: "landscape", label: "Landscape" },
  { value: "portrait", label: "Portrait" },
];

const STORE_KEY = "photuna.livePreviewDisplay.v1";

// The display this PC has, as a starting point: physical pixels and the way
// the screen is turned.
function guessDisplay() {
  try {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round((window.screen?.width || 1920) * dpr);
    const h = Math.round((window.screen?.height || 1080) * dpr);
    const long = Math.max(w, h);
    return {
      resolution: long >= 3800 ? "4k" : long >= 2500 ? "2k" : "1080p",
      orientation: h > w ? "portrait" : "landscape",
    };
  } catch {
    return { resolution: "1080p", orientation: "landscape" };
  }
}

/** The chosen preview display, remembered on this PC. */
export function useLivePreviewDisplay() {
  const [display, setDisplay] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (saved && PREVIEW_RESOLUTIONS.some((r) => r.value === saved.resolution)
        && PREVIEW_ORIENTATIONS.some((o) => o.value === saved.orientation)) return saved;
    } catch {}
    return guessDisplay();
  });
  const update = (patch) => setDisplay((prev) => {
    const next = { ...prev, ...patch };
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch {}
    return next;
  });
  return [display, update];
}

export function previewSize(display) {
  const r = PREVIEW_RESOLUTIONS.find((x) => x.value === display.resolution) ?? PREVIEW_RESOLUTIONS[0];
  return display.orientation === "portrait" ? { w: r.h, h: r.w } : { w: r.w, h: r.h };
}

function previewSrc() {
  const url = new URL(window.location.href);
  url.search = "?boothPreview=1";
  url.hash = "";
  return url.toString();
}

/**
 * @param appearance  event.appearance as the booth would read it
 * @param display     { resolution, orientation } from useLivePreviewDisplay
 * @param backdrop    element drawn behind the screen (the live camera), or null
 * @param maxHeight   tallest the preview may be, in px
 */
export default function BoothDisplayPreview({ appearance, display, backdrop = null, maxHeight = 560 }) {
  const { w, h } = previewSize(display);
  const wrapRef = useRef(null);
  const frameRef = useRef(null);
  const [avail, setAvail] = useState(0);
  const [src] = useState(previewSrc);
  // Keep a portrait preview within the window (the card is sticky beside the
  // settings): the page header, the card's own heading and the note below.
  const [winH, setWinH] = useState(() => window.innerHeight || 800);
  useEffect(() => {
    const onResize = () => setWinH(window.innerHeight || 800);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const fitHeight = Math.min(maxHeight, Math.max(240, winH - 330));

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const read = () => setAvail(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fit the display inside the card's width and the height limit.
  const scale = avail > 0 ? Math.min(avail / w, fitHeight / h) : 0;
  const boxW = Math.round(w * scale);
  const boxH = Math.round(h * scale);

  // Send the appearance whenever it changes, and when the frame asks for it.
  const appearanceJson = JSON.stringify(appearance ?? {});
  useEffect(() => {
    const post = () => frameRef.current?.contentWindow?.postMessage(
      { type: BOOTH_PREVIEW_MESSAGE, appearance: JSON.parse(appearanceJson) },
      "*",
    );
    post();
    const onMessage = (e) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      if (e.data?.type === `${BOOTH_PREVIEW_MESSAGE}:ready`) post();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [appearanceJson]);

  return (
    <div ref={wrapRef} className="w-full">
      <div
        className="relative mx-auto overflow-hidden rounded-lg border border-slate-200 bg-black dark:border-slate-700"
        style={{ width: boxW || "100%", height: boxH || 200 }}
      >
        {backdrop && <div className="absolute inset-0">{backdrop}</div>}
        {scale > 0 && (
          <iframe
            ref={frameRef}
            title="Booth welcome screen preview"
            src={src}
            tabIndex={-1}
            aria-hidden="true"
            className="absolute left-0 top-0 border-0 pointer-events-none"
            style={{
              width: w,
              height: h,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              background: "transparent",
              colorScheme: "normal",
            }}
          />
        )}
      </div>
      <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
        {w} × {h}{scale > 0 ? ` · shown at ${Math.max(1, Math.round(scale * 100))}%` : ""}
      </p>
    </div>
  );
}
