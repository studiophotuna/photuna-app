// src/PhotoBooth/StickerScreen.js
//
// Guests decorate their finished print with stickers from the packs the
// operator added to the event. Shown after frame and tone, when the event's
// Stickers step is on. The screen only collects where each sticker goes; the
// booth draws them onto the print (lib/stickerPacks.js) when the guest is done
// or the timer runs out.
//
// Tap a sticker to add it. Drag to move it, use the corner handle (or two
// fingers) to resize and turn it, and the cross to remove it.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  boothTheme, BoothTopBar, BoothTimer, BoothButton, TYPE, RADIUS, SCREEN_MOTION,
  selectionStyle, logoOnEveryScreen, withAlpha,
} from "../components/booth/boothUi";
import { normalizeToFileUrl } from "../utils/mediaUrl";
import { useLayout } from "../utils/useLayout";
import { loadGoogleFont } from "../utils/fontLoader";
import { DEFAULT_APPEARANCE } from "../utils/appearance";
import { stripCopies } from "../lib/stickerPacks";

const MAX_STICKERS = 24;
const MIN_SIZE = 0.06;
const MAX_SIZE = 1.2;
const DEFAULT_SIZE = 0.32; // of the print's shorter side

const LAYOUT_ASPECT = { "2x6": 1 / 3, "4x6": 2 / 3, "6x2": 3, "6x4": 3 / 2 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angleOf = (dx, dy) => (Math.atan2(dy, dx) * 180) / Math.PI;

export default function StickerScreen({
  event = null,
  appearance = {},
  composedImage,
  layout = "4x6",
  packs = [],
  seconds = 60,
  onNext,
}) {
  const { isPortrait } = useLayout();
  // The event's look over the booth-wide one, as on the other guest screens.
  const look = {
    headerFont: DEFAULT_APPEARANCE.headerFont,
    generalFont: DEFAULT_APPEARANCE.generalFont,
    ...(appearance || {}),
    ...(event?.appearance || {}),
  };
  const theme = boothTheme(look);
  const logoSrc = normalizeToFileUrl(look.logoPath || "");
  const boothName = look.boothName || event?.name || "";
  useEffect(() => {
    [look.headerFont, look.generalFont, look.buttonFont].filter(Boolean).forEach((f) => loadGoogleFont(f));
  }, [look.headerFont, look.generalFont, look.buttonFont]);

  const [packIndex, setPackIndex] = useState(0);
  const [placed, setPlaced] = useState([]); // { id, src, aspect, x, y, size, rotation }
  const [selectedId, setSelectedId] = useState(null);
  const [timeLeft, setTimeLeft] = useState(seconds);
  const [finishing, setFinishing] = useState(false);
  const stageRef = useRef(null);
  const gesture = useRef(null);
  const pointers = useRef(new Map());
  const placedRef = useRef(placed);
  placedRef.current = placed;

  const pack = packs[Math.min(packIndex, packs.length - 1)] || null;
  const printSrc = useMemo(() => normalizeToFileUrl(composedImage) || composedImage, [composedImage]);

  // A 2x6 or 6x2 strip arrives as the whole print sheet with two copies.
  // Guests decorate one strip (the first copy); the booth repeats the stickers
  // on every copy when it draws them.
  const [printSize, setPrintSize] = useState(null);
  useEffect(() => {
    if (!printSrc) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => { if (alive) setPrintSize({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.src = printSrc;
    return () => { alive = false; };
  }, [printSrc]);
  const copies = printSize ? stripCopies(layout, printSize.w, printSize.h) : { cols: 1, rows: 1 };
  const aspect = printSize
    ? (printSize.w / copies.cols) / (printSize.h / copies.rows)
    : LAYOUT_ASPECT[String(layout).toLowerCase()] || 2 / 3;

  const finish = useCallback(async () => {
    if (finishing) return;
    setFinishing(true);
    setSelectedId(null);
    try {
      await onNext?.(placedRef.current.map(({ id, ...p }) => p));
    } finally {
      setFinishing(false);
    }
  }, [finishing, onNext]);

  // The screen timer; when it runs out the stickers placed so far are kept.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    const t = setInterval(() => {
      setTimeLeft((s) => {
        if (s <= 1) {
          clearInterval(t);
          finishRef.current();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const addSticker = (s) => {
    if (finishing || placed.length >= MAX_STICKERS) return;
    const n = placed.length;
    // Each new sticker lands a little off the last one so they don't hide each other.
    const offset = ((n % 5) - 2) * 0.06;
    const item = {
      id: `${s.key}-${Date.now()}-${n}`,
      src: s.src,
      aspect: s.width && s.height ? s.height / s.width : 1,
      x: clamp(0.5 + offset, 0.1, 0.9),
      y: clamp(0.5 + offset * (aspect < 1 ? 0.5 : 1), 0.1, 0.9),
      size: DEFAULT_SIZE,
      rotation: 0,
    };
    setPlaced((list) => [...list, item]);
    setSelectedId(item.id);
  };

  const update = (id, patch) => setPlaced((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const remove = (id) => {
    setPlaced((list) => list.filter((p) => p.id !== id));
    setSelectedId(null);
  };
  const bringToFront = (id) => setPlaced((list) => {
    const i = list.findIndex((p) => p.id === id);
    if (i < 0 || i === list.length - 1) return list;
    return [...list.slice(0, i), ...list.slice(i + 1), list[i]];
  });

  const stageBox = () => stageRef.current?.getBoundingClientRect();

  /* --------------------------------- gestures -------------------------------- */

  const onStickerDown = (e, item) => {
    e.stopPropagation();
    if (finishing) return;
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setSelectedId(item.id);
    bringToFront(item.id);
    startGesture(item);
  };

  // One finger moves the sticker; two fingers resize and turn it.
  const startGesture = (item) => {
    const pts = [...pointers.current.values()];
    if (pts.length >= 2) {
      const [a, b] = pts;
      gesture.current = {
        kind: "pinch", id: item.id, start: { ...item },
        dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
        angle: angleOf(b.x - a.x, b.y - a.y),
      };
    } else {
      const p = pts[0];
      gesture.current = { kind: "move", id: item.id, start: { ...item }, px: p.x, py: p.y };
    }
  };

  const onHandleDown = (e, item) => {
    e.stopPropagation();
    if (finishing) return;
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    const box = stageBox();
    if (!box) return;
    const cx = box.left + item.x * box.width;
    const cy = box.top + item.y * box.height;
    gesture.current = {
      kind: "handle", id: item.id, start: { ...item }, cx, cy,
      dist: Math.hypot(e.clientX - cx, e.clientY - cy) || 1,
      angle: angleOf(e.clientX - cx, e.clientY - cy),
    };
  };

  const onPointerMove = (e) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const box = stageBox();
    if (!g || !box) return;
    if (g.kind === "move") {
      if (pointers.current.size >= 2) {
        const item = placedRef.current.find((p) => p.id === g.id);
        if (item) startGesture(item);
        return;
      }
      update(g.id, {
        x: clamp(g.start.x + (e.clientX - g.px) / box.width, 0, 1),
        y: clamp(g.start.y + (e.clientY - g.py) / box.height, 0, 1),
      });
    } else if (g.kind === "pinch") {
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const [a, b] = pts;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      update(g.id, {
        size: clamp(g.start.size * (dist / g.dist), MIN_SIZE, MAX_SIZE),
        rotation: g.start.rotation + (angleOf(b.x - a.x, b.y - a.y) - g.angle),
      });
    } else if (g.kind === "handle") {
      const dist = Math.hypot(e.clientX - g.cx, e.clientY - g.cy) || 1;
      update(g.id, {
        size: clamp(g.start.size * (dist / g.dist), MIN_SIZE, MAX_SIZE),
        rotation: g.start.rotation + (angleOf(e.clientX - g.cx, e.clientY - g.cy) - g.angle),
      });
    }
  };

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch" && pointers.current.size === 1) {
      const item = placedRef.current.find((p) => p.id === g.id);
      if (item) startGesture(item);
      return;
    }
    if (pointers.current.size === 0) gesture.current = null;
  };

  /* ---------------------------------- layout --------------------------------- */

  // The print preview fills the space it has at the print's own shape.
  const fitStage = useCallback(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const availW = isPortrait ? vw * 0.86 : vw * 0.5;
    const availH = isPortrait ? vh * 0.5 : vh * 0.72;
    const width = Math.min(availW, availH * aspect);
    return { width: Math.round(width), height: Math.round(width / aspect) };
  }, [isPortrait, aspect]);
  const [stageSize, setStageSize] = useState(fitStage);
  useEffect(() => {
    const onResize = () => setStageSize(fitStage());
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fitStage]);
  const short = (box) => Math.min(box.width, box.height);

  const stage = (
    <div
      ref={stageRef}
      className="relative touch-none select-none overflow-hidden"
      style={{
        width: stageSize.width,
        height: stageSize.height,
        flexShrink: 0,
        borderRadius: RADIUS.tile,
        border: `1px solid ${theme.line}`,
        backgroundColor: "#ffffff",
      }}
      onPointerDown={() => setSelectedId(null)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {printSrc && (
        <img
          src={printSrc}
          alt="Your print"
          draggable={false}
          className="pointer-events-none absolute left-0 top-0 max-w-none"
          style={{ width: `${copies.cols * 100}%`, height: `${copies.rows * 100}%` }}
        />
      )}
      {placed.map((p) => {
        const w = p.size * short(stageSize);
        const h = w * p.aspect;
        const selected = p.id === selectedId;
        return (
          <div
            key={p.id}
            onPointerDown={(e) => onStickerDown(e, p)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="absolute"
            style={{
              left: `${p.x * 100}%`,
              top: `${p.y * 100}%`,
              width: w,
              height: h,
              transform: `translate(-50%, -50%) rotate(${p.rotation}deg)`,
              cursor: "grab",
              outline: selected ? `2px dashed ${withAlpha("#ffffff", 0.95)}` : "none",
              boxShadow: selected ? "0 0 0 1px rgba(0,0,0,0.55)" : "none",
              borderRadius: 4,
            }}
          >
            <img src={p.src} alt="" draggable={false} className="pointer-events-none h-full w-full" />
            {selected && (
              <>
                <button
                  type="button"
                  aria-label="Remove sticker"
                  onPointerDown={(e) => { e.stopPropagation(); remove(p.id); }}
                  className="absolute flex items-center justify-center rounded-full"
                  style={{ left: -18, top: -18, width: 36, height: 36, background: "#111", color: "#fff", border: "2px solid #fff" }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
                <span
                  role="button"
                  aria-label="Resize or turn sticker"
                  onPointerDown={(e) => onHandleDown(e, p)}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  className="absolute flex items-center justify-center rounded-full"
                  style={{ right: -18, bottom: -18, width: 36, height: 36, background: theme.accent, color: theme.accentText, border: "2px solid #fff", cursor: "nwse-resize", touchAction: "none" }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" /></svg>
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );

  const tray = (
    <div className="flex min-h-0 w-full flex-col" style={{ maxWidth: isPortrait ? "86vw" : 520 }}>
      <h1 style={{ ...TYPE.title, fontFamily: theme.fonts.header, color: theme.text }}>Add stickers</h1>
      <p className="mt-1" style={{ ...TYPE.caption, fontFamily: theme.fonts.body, color: theme.muted }}>
        Tap a sticker to add it. Drag to move, use the corner to resize and turn.
      </p>

      {packs.length > 1 && (
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Sticker packs">
          {packs.map((p, i) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={i === packIndex}
              onClick={() => setPackIndex(i)}
              className="px-4 py-2"
              style={{ ...selectionStyle(theme, i === packIndex), borderRadius: RADIUS.control, ...TYPE.caption, fontFamily: theme.fonts.body, fontWeight: 600 }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      <div
        className="mt-4 grid min-h-0 flex-1 content-start gap-2 overflow-y-auto pr-1"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${isPortrait ? 76 : 88}px, 1fr))`, maxHeight: isPortrait ? "22vh" : "48vh" }}
      >
        {(pack?.stickers || []).filter((s) => s.src).map((s) => (
          <motion.button
            key={s.key}
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => addSticker(s)}
            disabled={finishing || placed.length >= MAX_STICKERS}
            aria-label={`Add ${s.name}`}
            className="flex aspect-square items-center justify-center p-2 disabled:opacity-40"
            style={{ backgroundColor: theme.surface, border: `1px solid ${theme.line}`, borderRadius: RADIUS.tile }}
          >
            <img src={s.thumb || s.src} alt="" draggable={false} className="max-h-full max-w-full object-contain" />
          </motion.button>
        ))}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <BoothButton theme={theme} variant="ghost" disabled={!placed.length || finishing} onClick={() => { setPlaced((l) => l.slice(0, -1)); setSelectedId(null); }}>
          Undo
        </BoothButton>
        <BoothButton theme={theme} variant="ghost" disabled={!placed.length || finishing} onClick={() => { setPlaced([]); setSelectedId(null); }}>
          Clear all
        </BoothButton>
        <BoothButton theme={theme} size="lg" loading={finishing} onClick={finish} style={{ marginLeft: "auto" }}>
          {finishing ? "Adding…" : placed.length ? "Done" : "Skip"}
        </BoothButton>
      </div>
      {placed.length >= MAX_STICKERS && (
        <p role="status" className="mt-2" style={{ ...TYPE.caption, fontFamily: theme.fonts.body, color: theme.muted }}>
          That's the most stickers for one print.
        </p>
      )}
    </div>
  );

  return (
    <motion.div
      {...SCREEN_MOTION}
      key="stickers"
      className="relative flex h-screen w-full flex-col overflow-hidden"
      style={{ backgroundColor: theme.bg, color: theme.body, paddingTop: "var(--safe-top, 0px)" }}
    >
      <BoothTopBar theme={theme} logoSrc={logoSrc} name={boothName} showLogo={logoOnEveryScreen(event)}>
        <BoothTimer theme={theme} seconds={timeLeft} />
      </BoothTopBar>
      <div
        className={`flex min-h-0 flex-1 items-center justify-center gap-8 px-6 pb-8 ${isPortrait ? "flex-col" : "flex-row"}`}
      >
        {stage}
        {tray}
      </div>
    </motion.div>
  );
}
