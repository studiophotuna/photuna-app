import React, {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import {
    CURATED_FONTS,
    DEFAULT_TEXT_LAYER,
    DEFAULT_IMAGE_LAYER,
    isDesignLayer,
    isPhotoSlot,
    loadDesignFont,
    addGoogleFont,
    drawTextLayer,
    textOverflow,
    readDesignImageFile,
    renderDesignOverlay,
} from "../lib/templateDesign";

const DESIGN_FRAME_LIMIT_MSG = "Design mode works with one frame. Turn off design mode to offer more than one.";
const DESIGN_ENABLE_BLOCKED_MSG = "Design mode works with one frame. Untick the extra frames first.";

/** ========= PRINT & UI CONSTANTS (NEW) ========= */
const DEFAULT_SNAP_PX = 20;
const makeId = () => Math.random().toString(36).slice(2, 10);

// Paper specs (inches)
const PAPER_SPECS = {
    "4x6": { wIn: 4, hIn: 6 },
    "2x6": { wIn: 2, hIn: 6 },
    "6x4": { wIn: 6, hIn: 4 },
    "6x2": { wIn: 6, hIn: 2 },

};
// Default print/production conventions
const DEFAULT_DPI = 300;             // print resolution reference
const DEFAULT_SAFE_MM = 2;           // inner safe margin for text/photos
const DEFAULT_TRIM_MM = 0;           // inner trim indicator (no bleed on dye-sub)
const DEFAULT_GRID_STEP_PCT = 0.005; // 0.5% grid lines
const DEFAULT_SNAP_THRESHOLD_PCT = 0.008;
const MAX_THUMBNAIL_SIZE_MB = 5;
const VALID_THUMB_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** Camera aspect presets (unchanged, used for slot lock) */
const CAMERA_ASPECTS = {
    "2x3": 2 / 3,
    "3x2": 3 / 2,
    "1x1": 1,
    "4x6": 4 / 6,
    "6x4": 6 / 4,
    "9x16": 9 / 16,
    "16x9": 16 / 9,
};

// Utilities
const clamp01 = (n) => Math.max(0, Math.min(1, n));
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const toPct = (n) => (n === "" ? "" : Math.round(n * 1000) / 10);
const simpleClone = (obj) => JSON.parse(JSON.stringify(obj));

function nearestWithin(arr, eps) {
    let best = 0, bestAbs = eps + 1;
    for (const v of arr) {
        const a = Math.abs(v);
        if (a < bestAbs && a <= eps) { best = v; bestAbs = a; }
    }
    return best;
}

const handlePosition = {
    nw: { left: 0, top: 0 },
    n: { left: "50%", top: 0 },
    ne: { left: "100%", top: 0 },
    e: { left: "100%", top: "50%" },
    se: { left: "100%", top: "100%" },
    s: { left: "50%", top: "100%" },
    sw: { left: 0, top: "100%" },
    w: { left: 0, top: "50%" },
};

// ========== ICON BUTTON HELPERS ==========
// Editor controls: 32px, quiet until hovered. The document bar's Save is the
// only filled button.
const ED_FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1";
const ED_BTN = `inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 ${ED_FOCUS}`;
const ED_BTN_QUIET = `inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${ED_FOCUS}`;
const ED_SEG = "inline-flex h-8 items-center gap-0.5 rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800";
const edSegItem = (on) => `inline-flex h-full cursor-pointer items-center whitespace-nowrap rounded px-2.5 text-xs font-medium transition-colors ${on
    ? "bg-white text-slate-900 shadow-sm dark:bg-slate-600 dark:text-slate-100"
    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"}`;
const edToggle = (on, compact = false) => `inline-flex ${compact ? "h-6 px-2 text-xs" : "h-8 px-2.5 text-sm"} items-center rounded font-medium transition-colors ${on
    ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
    : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"} ${ED_FOCUS}`;

function EdIconBtn({ onClick, title, children, small = false }) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            aria-label={title}
            className={`inline-flex ${small ? "h-6 w-6" : "h-8 w-8"} items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${ED_FOCUS}`}
        >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {children}
            </svg>
        </button>
    );
}

function EdSection({ title, children, last = false }) {
    return (
        <section className={`space-y-2.5 px-4 py-4 ${last ? "" : "border-b border-slate-200 dark:border-slate-800"}`}>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
            {children}
        </section>
    );
}

export default function TemplateEditor({
    open,
    onClose,
    accentColor,
    editing,
    initialName = "",
    initialSlots = [],
    initialThumb = null,
    initialLayout = "4x6",     // accepted by AdminDashboard already
    onLayoutChange,            // optional: AdminDashboard listens and updates
    initialPrintMode = "single",  // 'single' | 'dual' (dual = two strips on one sheet)
    onPrintModeChange,
    onSave,
    backgroundUrl,
    frames = [],
    initialAttachedFrameIds = [],     // NEW: multi-attach
    initialActiveFrameId = null,      // NEW: highlighted frame
    currentEventName = null,          // names the event in the "Also add to…" option
    initialDesign = null,             // previewMeta.design: text and image layers (design mode)
}) {
    /** ---------- Core State ---------- */
    const [name, setName] = useState(initialName);
    // Photo slots and design layers (text, images) share one list so they share
    // every gesture: drag, resize, rotate, snap, undo, duplicate and ordering.
    // They are split apart again on save; previewMeta.slots stays photo-only.
    const [slots, setSlots] = useState(() => ensureSlotNumbers(seedSlots(initialSlots, initialDesign)));
    const [selection, setSelection] = useState([]);
    const [thumb, setThumbnail] = useState(initialThumb);
    const [error, setError] = useState("");
    const [layout, setLayout] = useState(initialLayout ?? "4x6");
    const [printMode, setPrintMode] = useState(initialPrintMode ?? "single");
    const [isSaving, setIsSaving] = useState(false);

    // NEW: Multi-frame selection + highlight
    const [attachedFrameIds, setAttachedFrameIds] = useState(
        Array.isArray(initialAttachedFrameIds) ? initialAttachedFrameIds.slice() : []
    );
    const [activeFrameId, setActiveFrameId] = useState(initialActiveFrameId ?? null);

    // Design mode: text and images over the frame. Limited to one frame, because
    // the design is laid out against that frame's artwork.
    const [designEnabled, setDesignEnabled] = useState(!!initialDesign?.enabled);
    const [designFonts, setDesignFonts] = useState(Array.isArray(initialDesign?.fonts) ? initialDesign.fonts : []);
    const [frameNotice, setFrameNotice] = useState("");
    const [designNotice, setDesignNotice] = useState("");
    const designEnabledRef = useRef(designEnabled);
    designEnabledRef.current = designEnabled;
    const imageInputRef = useRef(null);

    // Frame attachments are seeded in the open-transition effect below, together
    // with name/slots/thumb. They must NOT be synced on prop identity: the parent
    // builds initialAttachedFrameIds as a fresh [] literal on every render, so an
    // identity-keyed effect re-fires on any incidental parent re-render and wipes
    // whatever the operator attached, while never resetting on the path that
    // matters (reopening the editor for a different template).

    // Frames that actually have an overlay for this layout
    const framesForLayout = useMemo(
        () => frames.filter(f => f?.previews?.[layout]?.originalDataUrl),
        [frames, layout]
    );

    // If layout changes, drop attachments that don't have this layout; adjust active if needed
    useEffect(() => {
        const hasForLayout = (id) =>
            frames.some(f => f.id === id && f?.previews?.[layout]?.originalDataUrl);
        setAttachedFrameIds(prev => prev.filter(hasForLayout));
        setActiveFrameId(prev => (prev && hasForLayout(prev) ? prev : null));
    }, [layout, frames]);

    // Background priority: active → first attached → fallback prop
    const frameOverlayUrl = useMemo(() => {
        const lookup = (id) =>
            frames.find(f => f.id === id)?.previews?.[layout]?.originalDataUrl;
        return (activeFrameId && lookup(activeFrameId)) ||
               (attachedFrameIds.length && lookup(attachedFrameIds[0])) ||
               null;
    }, [activeFrameId, attachedFrameIds, frames, layout]);

    // Seed editor state from props ONCE per open. Keying this on the prop values
    // themselves is unsafe: initialSlots/initialAttachedFrameIds are fresh array
    // literals from the parent, so their identity changes on every parent render
    // and the reset would fire mid-edit, discarding in-progress work.
    const prevOpenRef = useRef(false);
    useEffect(() => {
        if (open && !prevOpenRef.current) {
            setName(initialName);
            setSlots(ensureSlotNumbers(seedSlots(initialSlots, initialDesign)));
            setDesignEnabled(!!initialDesign?.enabled);
            setDesignFonts(Array.isArray(initialDesign?.fonts) ? initialDesign.fonts : []);
            setFrameNotice("");
            setDesignNotice("");
            setThumbnail(initialThumb);
            setLayout(initialLayout ?? "4x6");
            setPrintMode(initialPrintMode ?? "single");
            setAttachedFrameIds(Array.isArray(initialAttachedFrameIds) ? initialAttachedFrameIds.slice() : []);
            setActiveFrameId(initialActiveFrameId ?? null);
            setSelection([]);
            setError("");
            setApplyToCurrentEvent(false);
            setGuides({ x: [], y: [] });
            setMarquee(null);
            setDragState(null);
            setIsPanning(false);
            setSpacePressed(false);
            historyRef.current = { past: [], future: [] };
        }
        prevOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    // View/UI
    const [showGrid, setShowGrid] = useState(true);
    const [snapEnabled, setSnapEnabled] = useState(true);
    const [snapPx, setSnapPx] = useState(DEFAULT_SNAP_PX);

    // NEW: adjustable grid step (percent in unit space)
    const [gridStepPct, setGridStepPct] = useState(DEFAULT_GRID_STEP_PCT);

    // NEW: print rulers & margins
    const [showRulers, setShowRulers] = useState(true);
    const [rulerUnit, setRulerUnit] = useState("mm");       // "mm" | "in"
    const [safeMm, setSafeMm] = useState(DEFAULT_SAFE_MM);
    const [trimMm, setTrimMm] = useState(DEFAULT_TRIM_MM);

    // NEW: fit-to-canvas + scale readout
    const [fitToCanvas, setFitToCanvas] = useState(true);

    // Grid/snap (keep % based)
    const GRID_SIZE = DEFAULT_GRID_STEP_PCT;            // 2% grid
    const SNAP_THRESHOLD = DEFAULT_SNAP_THRESHOLD_PCT;  // snap tolerance
    const [applyToCurrentEvent, setApplyToCurrentEvent] = useState(false);

    // Panels. Below 1200px the side panels open over the canvas instead of
    // beside it, so a scaled laptop still gets a usable page.
    const [leftTab, setLeftTab] = useState("layers");      // "layers" | "frames"
    const [showShortcuts, setShowShortcuts] = useState(false);
    const [canvasSettingsOpen, setCanvasSettingsOpen] = useState(false);
    const [docMenuOpen, setDocMenuOpen] = useState(false);
    const [wideEditor, setWideEditor] = useState(() =>
        typeof window === "undefined" || !window.matchMedia ? true : window.matchMedia("(min-width: 1200px)").matches
    );
    const [leftOpen, setLeftOpen] = useState(false);
    const [rightOpen, setRightOpen] = useState(false);
    useEffect(() => {
        if (typeof window === "undefined" || !window.matchMedia) return undefined;
        const mq = window.matchMedia("(min-width: 1200px)");
        const onChange = () => { setWideEditor(mq.matches); setLeftOpen(false); setRightOpen(false); };
        mq.addEventListener?.("change", onChange);
        return () => mq.removeEventListener?.("change", onChange);
    }, []);

    /** ---------- Zoom & Pan ---------- */
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });

    const minW = 0.02;
    const minH = 0.02;

    // Canvas refs
    const outerRef = useRef(null);
    const canvasRef = useRef(null);
    const [canvasRect, setCanvasRect] = useState(null);

    // Interaction
    const [isPanning, setIsPanning] = useState(false);
    const [spacePressed, setSpacePressed] = useState(false);
    const [marquee, setMarquee] = useState(null);
    const [dragState, setDragState] = useState(null);

    // Guides
    const [guides, setGuides] = useState({ x: [], y: [] });

    // History
    const historyRef = useRef({ past: [], future: [] });
    const slotsRef = useRef(slots);
    const selectionRef = useRef(selection);
    const commitHistory = (snapshot = slotsRef.current) => {
        historyRef.current.past.push(simpleClone(snapshot));
        historyRef.current.future = [];
    };
    const undo = () => {
        const past = historyRef.current.past;
        if (!past.length) return;
        const prevState = past.pop();
        historyRef.current.future.push(slotsRef.current);
        setSlots(prevState);
    };
    const redo = () => {
        const fut = historyRef.current.future;
        if (!fut.length) return;
        const next = fut.pop();
        historyRef.current.past.push(slotsRef.current);
        setSlots(next);
    };

    /** ---------- Derived ---------- */
    const selectedSlots = useMemo(
        () => selection.map(id => slots.find(s => s.id === id)).filter(Boolean),
        [selection, slots]
    );


    useEffect(() => {
        slotsRef.current = slots;
    }, [slots]);

    // With design mode off, text and images stay in the template (and come back
    // when it is turned on) but are neither shown nor printed.
    const visibleItems = useMemo(
        () => slots.filter(s => designEnabled || isPhotoSlot(s)),
        [slots, designEnabled]
    );
    const photoCount = useMemo(() => slots.filter(isPhotoSlot).length, [slots]);
    useEffect(() => {
        if (designEnabled) return;
        setSelection(prev => prev.filter(id => {
            const item = slotsRef.current.find(x => x.id === id);
            return item && isPhotoSlot(item);
        }));
    }, [designEnabled]);

    useEffect(() => {
        selectionRef.current = selection;
    }, [selection]);

    /** ---------- Helpers: Print Units (NEW) ---------- */
    const spec = PAPER_SPECS[layout] || PAPER_SPECS["4x6"];
    const mmPerW = spec.wIn * 25.4;
    const mmPerH = spec.hIn * 25.4;
    const mmXToUnit = (mm) => clamp01(mm / mmPerW);
    const mmYToUnit = (mm) => clamp01(mm / mmPerH);

    // Safe/trim rectangles in unit space
    const safeUx = mmXToUnit(safeMm);
    const safeUy = mmYToUnit(safeMm);
    const trimUx = mmXToUnit(trimMm);
    const trimUy = mmYToUnit(trimMm);

    /** ---------- Unit transforms ---------- */
    const viewToCanvas = (vx, vy) => {
        if (!canvasRect) return { x: 0, y: 0 };
        const nx = clamp01((vx - pan.x) / (canvasRect.width * zoom));
        const ny = clamp01((vy - pan.y) / (canvasRect.height * zoom));
        return { x: nx, y: ny };
    };
    const pxToNorm = (px) => (!canvasRect ? 0 : px / (canvasRect.width * zoom));
    const normSnapThreshold = () => pxToNorm(snapPx);

    /** ---------- Snap helpers ---------- */
    function snapValue(value, step = gridStepPct) {
        return Math.round(value / step) * step;
    }

    function snapIfClose(value, targets, threshold = SNAP_THRESHOLD) {
        for (let t of targets) {
            if (Math.abs(value - t) < threshold) return t;
        }
        return value;
    }

    /** ---------- Rotation helpers ---------- */
    // Slot coordinates are normalized but NOT isotropic: x is a fraction of the canvas
    // width and y a fraction of its height, and the canvas is almost never square
    // (4x6, 2x6, 6x2...). Rotation happens in real pixels, so every extent has to be
    // converted through the canvas aspect. Without that, a 90 degree slot on a 4x6
    // sheet is stopped about 8% of the height early at the top and bottom — a band of
    // the canvas the slot simply cannot be moved into — while being allowed to hang
    // over the left and right edges.
    //
    // Kept in a ref because the keyboard handler is registered once per open (deps are
    // [open]) and would otherwise keep using whichever layout was active back then.
    const canvasAspectRef = useRef(spec.hIn / spec.wIn);
    canvasAspectRef.current = spec.hIn / spec.wIn;

    const MIN_SLOT_SIZE = 0.01;

    const degToRad = (deg) => (deg * Math.PI) / 180;

    /** Rotation in (-180, 180], the range the properties slider offers. */
    function normalizeRotation(deg) {
        let d = (Number(deg) || 0) % 360;
        if (d > 180) d -= 360;
        if (d <= -180) d += 360;
        return d;
    }

    function rotatedBBoxHalfExtents(w, h, deg) {
        const t = degToRad(deg || 0);
        const c = Math.abs(Math.cos(t));
        const s = Math.abs(Math.sin(t));
        const k = canvasAspectRef.current || 1;
        return { hx: (w * c + h * k * s) / 2, hy: ((w * s) / k + h * c) / 2 };
    }

    /**
     * Keeps a centre inside the canvas. Something too large to fit is centred rather
     * than pinned: clamp(v, lo, hi) collapses to lo whenever lo > hi, which is exactly
     * what made an over-sized rotated slot jump to one spot and then refuse to move.
     */
    function clampCenter(v, half) {
        if (!(half * 2 < 1)) return 0.5;
        return clamp(v, half, 1 - half);
    }

    /**
     * The single place a slot's geometry is made legal: shrink it until its rotated box
     * fits the page, then bring that box inside the page. Every gesture and every field
     * that can change x, y, w, h or rotation goes through this, so none of them can
     * leave a slot stuck, inside-out, or hanging off the sheet.
     */
    function fitSlot(slot) {
        const rotation = normalizeRotation(slot.rotation || 0);
        const cx0 = slot.x + slot.w / 2;
        const cy0 = slot.y + slot.h / 2;
        const { w, h } = clampSizeByRotation(
            Math.max(MIN_SLOT_SIZE, Number(slot.w) || MIN_SLOT_SIZE),
            Math.max(MIN_SLOT_SIZE, Number(slot.h) || MIN_SLOT_SIZE),
            rotation
        );
        const { hx, hy } = rotatedBBoxHalfExtents(w, h, rotation);
        const cx = clampCenter(cx0, hx);
        const cy = clampCenter(cy0, hy);
        return { ...slot, rotation, w, h, x: cx - w / 2, y: cy - h / 2 };
    }
    /**
     * A drag on the page, expressed along the slot's own edges. The page delta is in
     * mixed units (dx a fraction of the width, dy of the height), so it has to be taken
     * into real proportions before it is rotated and back again afterwards — otherwise
     * a rotated slot resizes along the wrong direction and creeps away from the cursor.
     */
    function toLocalAxes(dx, dy, deg) {
        const t = degToRad(deg || 0);
        const c = Math.cos(t);
        const s = Math.sin(t);
        const k = canvasAspectRef.current || 1;
        return { localX: dx * c + dy * k * s, localY: (-dx * s) / k + dy * c };
    }

    /** The inverse of toLocalAxes: a slot-local offset put back onto the page. */
    function localOffsetToPage(lx, ly, deg) {
        const t = degToRad(deg || 0);
        const c = Math.cos(t);
        const s = Math.sin(t);
        const k = canvasAspectRef.current || 1;
        return { px: lx * c - ly * k * s, py: (lx * s) / k + ly * c };
    }
    function clampSizeByRotation(w, h, deg) {
        const { hx, hy } = rotatedBBoxHalfExtents(w, h, deg || 0);
        const maxHalf = 0.5;
        if (hx <= maxHalf && hy <= maxHalf) return { w, h };
        const sx = maxHalf / hx;
        const sy = maxHalf / hy;
        const s = Math.min(sx, sy);
        return { w: w * s, h: h * s };
    }
    function slotEdges(s) {
        const { hx, hy } = rotatedBBoxHalfExtents(s.w, s.h, s.rotation || 0);
        const cx = s.x + s.w / 2;
        const cy = s.y + s.h / 2;
        return { left: cx - hx, right: cx + hx, top: cy - hy, bottom: cy + hy, cx, cy };
    }

    /** ---------- Smart guides ---------- */
    function computeGuidesAndSnapRotated(movingIds, next, snap) {
        if (!snap || movingIds.size === 0) return { next, guides: { x: [], y: [] } };
        const eps = normSnapThreshold();
        const others = next.filter(s => !movingIds.has(s.id) && !s.hidden);

        // Candidates include canvas edges, centers, and safe/trim lines
        const candidatesX = [0, 0.5, 1, safeUx, 1 - safeUx, trimUx, 1 - trimUx];
        const candidatesY = [0, 0.5, 1, safeUy, 1 - safeUy, trimUy, 1 - trimUy];
        for (const s of others) {
            const e = slotEdges(s);
            candidatesX.push(e.left, e.cx, e.right);
            candidatesY.push(e.top, e.cy, e.bottom);
        }

        const lineX = new Set();
        const lineY = new Set();
        const snapValueWithin = (v, cands, collect) => {
            let best = v, bestDist = eps + 1;
            for (const c of cands) {
                const d = Math.abs(c - v);
                if (d < bestDist && d <= eps) { best = c; bestDist = d; }
            }
            if (best !== v) collect.add(best);
            return best;
        };

        const updated = next.map(s => {
            if (!movingIds.has(s.id) || s.locked) return s;
            const e = slotEdges(s);
            const left = snapValueWithin(e.left, candidatesX, lineX);
            const cx = snapValueWithin(e.cx, candidatesX, lineX);
            const right = snapValueWithin(e.right, candidatesX, lineX);
            const top = snapValueWithin(e.top, candidatesY, lineY);
            const cy = snapValueWithin(e.cy, candidatesY, lineY);
            const bottom = snapValueWithin(e.bottom, candidatesY, lineY);

            const dxOpts = [left - e.left, cx - e.cx, right - e.right];
            const dyOpts = [top - e.top, cy - e.cy, bottom - e.bottom];
            const dx = nearestWithin(dxOpts, eps);
            const dy = nearestWithin(dyOpts, eps);

            if (dx !== 0 || dy !== 0) {
                const cxNew = e.cx + dx;
                const cyNew = e.cy + dy;
                const { w, h, rotation } = s;
                const { hx, hy } = rotatedBBoxHalfExtents(w, h, rotation || 0);
                const cxClamped = clampCenter(cxNew, hx);
                const cyClamped = clampCenter(cyNew, hy);
                const x = cxClamped - w / 2;
                const y = cyClamped - h / 2;
                return { ...s, x, y };
            }
            return s;
        });

        return { next: updated, guides: { x: Array.from(lineX), y: Array.from(lineY) } };
    }

    /** ---------- Effects ---------- */
    useLayoutEffect(() => {
        if (!open) return;
        const updateRect = () => {
            if (canvasRef.current) setCanvasRect(canvasRef.current.getBoundingClientRect());
        };
        updateRect();

        let ro;
        if (window.ResizeObserver) {
            ro = new ResizeObserver(updateRect);
            if (canvasRef.current) ro.observe(canvasRef.current);
        } else {
            window.addEventListener("resize", updateRect);
        }
        return () => {
            window.removeEventListener("resize", updateRect);
            if (ro) ro.disconnect();
        };
    }, [open]);

    useEffect(() => {
        if (!open) return;

        const isEditableTarget = (el) => {
            if (!el || !(el instanceof HTMLElement)) return false;
            if (el.isContentEditable) return true;
            const tag = el.tagName;
            if (!tag) return false;
            if (tag === "INPUT" || tag === "TEXTAREA") return true;
            // Also treat selects and contenteditable descendants as editable:
            if (tag === "SELECT") return true;
            // If the element lives inside a contentEditable container:
            const editableAncestor = el.closest("[contenteditable='true']");
            return !!editableAncestor;
        };

        const onKeyDown = (e) => {

            // ⛔️ Do not hijack keys while typing in inputs / textareas / contentEditable
            if (isEditableTarget(e.target)) return;

            if (e.code === "Space") { setSpacePressed(true); e.preventDefault(); }
            if (e.key === "?") setShowShortcuts(v => !v);
            if (e.metaKey || e.ctrlKey) {
                const k = e.key.toLowerCase();
                if (k === "a") { e.preventDefault(); setSelection(slotsRef.current.filter(s => !s.hidden && (designEnabledRef.current || isPhotoSlot(s))).map(s => s.id)); }
                else if (k === "d") { e.preventDefault(); duplicateSelection(); }
                else if (k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
                else if (k === "y") { e.preventDefault(); redo(); }
            }
            if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelection(); }
            if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) && selectionRef.current.length) {
                e.preventDefault();
                const delta = e.shiftKey ? 0.01 : 0.001;
                commitHistory();
                setSlots(prev =>
                    prev.map(s => {
                        if (!selectionRef.current.includes(s.id) || s.locked) return s;
                        // clamp01 only kept the top-left corner on the page, so a slot
                        // could be nudged almost entirely off it — and it ignored
                        // rotation, unlike dragging.
                        if (e.key === "ArrowUp") return fitSlot({ ...s, y: s.y - delta });
                        if (e.key === "ArrowDown") return fitSlot({ ...s, y: s.y + delta });
                        if (e.key === "ArrowLeft") return fitSlot({ ...s, x: s.x - delta });
                        if (e.key === "ArrowRight") return fitSlot({ ...s, x: s.x + delta });
                        return s;
                    })
                );
            }
        };
        const onKeyUp = (e) => {
            // Ignore while typing
            if (isEditableTarget(e.target)) return;
            if (e.code === "Space") setSpacePressed(false);
        };
        window.addEventListener("keydown", onKeyDown);
        window.addEventListener("keyup", onKeyUp);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("keyup", onKeyUp);
        };
    }, [open]);

    /** ---------- Actions ---------- */
    const addSlot = () => {
        const id = makeId();
        const count = slots.filter(isPhotoSlot).length;
        const offset = 0.06 * (count % 6);

        const baseH = 0.20;
        const baseW = (baseH * 16) / 9;

        const newSlot = {
            id,
            x: Math.min(0.85, 0.1 + offset),
            y: Math.min(0.85, 0.1 + Math.floor(count / 6) * 0.06),
            w: baseW,
            h: baseH,
            rotation: 0,
            slotNumber: count + 1,
            // NEW: aesthetics
            borderWidth: 0.005,         // ~0.5% of canvas width
            borderColor: "#9ca3af",
            cornerRadius: 0.01,
            shadow: 0,                  // 0..1 intensity
            aspectLock: null,           // one of CAMERA_ASPECTS keys
            overlayColor: "#000000",        // opacity controls visibility
            overlayBlend: "normal",
            overlayOpacity: 0,          // 0..1
            filter: "none",             // css filter token: 'none'|'bw'|'sepia'|'warm'|'cool'
            fit: "cover",               // cover|contain
        };

        commitHistory();
        setSlots(prev => [...prev, newSlot]);
        setSelection([id]);
    };

    const addDesignLayer = (layer) => {
        commitHistory();
        setSlots(prev => [...prev, layer]);
        setSelection([layer.id]);
    };
    const addText = () => {
        addDesignLayer(fitSlot({ ...DEFAULT_TEXT_LAYER, id: makeId(), x: 0.15, y: 0.45, w: 0.7, h: 0.1, rotation: 0 }));
    };
    // A new image is as large as fits half the page, at its own proportions.
    const addImageFromFile = async (file) => {
        if (!file) return;
        try {
            const { src, width, height } = await readDesignImageFile(file);
            let w = 0.5;
            let h = (w * spec.wIn * (height / width)) / spec.hIn;
            if (h > 0.5) { h = 0.5; w = (h * spec.hIn * (width / height)) / spec.wIn; }
            const label = String(file.name || "").replace(/\.[^.]+$/, "").slice(0, 40) || "Image";
            addDesignLayer(fitSlot({ ...DEFAULT_IMAGE_LAYER, id: makeId(), name: label, src, x: (1 - w) / 2, y: (1 - h) / 2, w, h, rotation: 0 }));
            setError("");
        } catch (e) {
            setError(e?.message || "The image couldn't be added.");
        }
    };
    const replaceImage = async (id, file) => {
        if (!file) return;
        try {
            const { src } = await readDesignImageFile(file);
            commitHistory();
            setSlots(prev => prev.map(x => (x.id === id ? { ...x, src } : x)));
            setError("");
        } catch (e) {
            setError(e?.message || "The image couldn't be replaced.");
        }
    };

    /** Attaching a frame: in design mode a template takes one frame only. */
    const canAttachAnotherFrame = (frameId) =>
        !designEnabled || attachedFrameIds.includes(frameId) || attachedFrameIds.length === 0;
    const toggleDesignMode = () => {
        if (designEnabled) {
            setDesignEnabled(false);
            setDesignNotice("");
            return;
        }
        if (attachedFrameIds.length > 1) {
            setDesignNotice(DESIGN_ENABLE_BLOCKED_MSG);
            return;
        }
        setDesignNotice("");
        setFrameNotice("");
        setDesignEnabled(true);
    };

    // Move the selected slots exactly one position in `dir`.
    //
    // Always walk from the edge the slots are moving TOWARD, so an item that
    // has just been swapped is never visited again in the same pass. Walking
    // forward while swapping forward re-visits the item at its new index and
    // swaps it again, which carried a slot all the way to the end of the array
    // on a single "bring forward" click instead of moving it one step.
    //
    // A selected slot never swaps past another selected slot, so multi-select
    // moves as a block rather than collapsing together.
    function reorder(arr, ids, dir) {
        const set = new Set(ids);
        const res = [...arr];

        if (dir > 0) {
            for (let i = res.length - 2; i >= 0; i--) {
                if (!set.has(res[i].id)) continue;
                if (set.has(res[i + 1].id)) continue;
                [res[i], res[i + 1]] = [res[i + 1], res[i]];
            }
        } else {
            for (let i = 1; i < res.length; i++) {
                if (!set.has(res[i].id)) continue;
                if (set.has(res[i - 1].id)) continue;
                [res[i], res[i - 1]] = [res[i - 1], res[i]];
            }
        }
        return res;
    }
    const deleteSelection = () => {
        if (!selection.length) return;
        commitHistory();
        setSlots(prev => {
            const toDelete = new Set(selection);
            const surviving = prev.filter(s => !toDelete.has(s.id));
            // Also remove clone slots whose source was deleted
            const cleaned = surviving.filter(s => !s.sourceSlotId || !toDelete.has(s.sourceSlotId));
            return ensureSlotNumbers(cleaned);
        });
        setSelection([]);
    };
    const duplicateSelection = () => {
        if (!selection.length) return;
        commitHistory();
        const clones = [];
        for (const id of selection) {
            const s = slots.find(x => x.id === id);
            if (!s) continue;
            clones.push({
                ...fitSlot({ ...s, x: s.x + 0.02, y: s.y + 0.02 }),
                id: makeId(),
                slotNumber: 0,
            });
        }
        setSlots(prev => ensureSlotNumbers([...prev, ...clones]));
        setSelection(clones.map(c => c.id));
    };

    const cloneSelection = () => {
        if (!selection.length) return;
        commitHistory();
        const clones = [];
        for (const id of selection) {
            const s = slots.find(x => x.id === id);
            // A clone shows the same guest photo as its source, so only photo slots clone.
            if (!s || !isPhotoSlot(s)) continue;
            // Point to root source — don't chain clones from clones
            const sourceSlotId = s.sourceSlotId || s.id;
            clones.push({
                ...fitSlot({ ...s, x: s.x + 0.02, y: s.y + 0.02 }),
                id: makeId(),
                sourceSlotId,
            });
        }
        setSlots(prev => ensureSlotNumbers([...prev, ...clones]));
        setSelection(clones.map(c => c.id));
    };
    const bringForward = () => {
        if (!selection.length) return;
        commitHistory();
        setSlots(prev => reorder(prev, selection, +1));
    };
    const sendBackward = () => {
        if (!selection.length) return;
        commitHistory();
        setSlots(prev => reorder(prev, selection, -1));
    };

    const alignSelection = (type) => {
        if (selection.length < 2) return;
        commitHistory();
        setSlots(prev => {
            const sel = prev.filter(s => selection.includes(s.id));
            const minX  = Math.min(...sel.map(s => s.x));
            const minY  = Math.min(...sel.map(s => s.y));
            const maxX  = Math.max(...sel.map(s => s.x + s.w));
            const maxY  = Math.max(...sel.map(s => s.y + s.h));
            const midX  = (minX + maxX) / 2;
            const midY  = (minY + maxY) / 2;
            return prev.map(s => {
                if (!selection.includes(s.id)) return s;
                switch (type) {
                    case "left":   return { ...s, x: minX };
                    case "right":  return { ...s, x: maxX - s.w };
                    case "top":    return { ...s, y: minY };
                    case "bottom": return { ...s, y: maxY - s.h };
                    case "cx":     return { ...s, x: midX - s.w / 2 };
                    case "cy":     return { ...s, y: midY - s.h / 2 };
                    default: return s;
                }
            });
        });
    };

    /** ---------- Pointer helpers & handlers (unchanged flow, improved) ---------- */
    const getPointerNorm = (ev) => {
        if (!canvasRect) return { x: 0, y: 0 };
        const vx = ev.clientX - canvasRect.left;
        const vy = ev.clientY - canvasRect.top;
        return viewToCanvas(vx, vy);
    };

    /**
     * The pointer without viewToCanvas's clamp to the page, for drag deltas only.
     * Clamping the pointer also clamps the delta, and a resize handle starts life on
     * the slot's own edge — so the delta ran out while the edge was still short of the
     * page boundary, and the slot could not be stretched the last stretch of the way.
     * Overshooting is harmless: the slot itself is bounded further down.
     */
    const getPointerNormRaw = (ev) => {
        if (!canvasRect) return { x: 0, y: 0 };
        const vx = ev.clientX - canvasRect.left;
        const vy = ev.clientY - canvasRect.top;
        return {
            x: (vx - pan.x) / (canvasRect.width * zoom),
            y: (vy - pan.y) / (canvasRect.height * zoom),
        };
    };

    const onCanvasPointerDown = (ev) => {
        if (!open) return;
        // Fit-to-canvas disables accidental zoom/pan until space, keeps single-screen clarity
        if (spacePressed) {
            setIsPanning(true);
            ev.currentTarget.setPointerCapture && ev.currentTarget.setPointerCapture(ev.pointerId);
            return;
        }

        // NEW: use closest(...) so clicks on inner children still resolve to the slot or handle
        const targetEl = ev.target instanceof Element ? ev.target : null;
        const handleEl = targetEl ? targetEl.closest('[data-handle="true"]') : null;
        const slotEl = targetEl ? targetEl.closest("[data-slot-id]") : null;
        const isHandle = Boolean(handleEl);
        const slotId = slotEl?.getAttribute("data-slot-id") || undefined;
        const handleType = handleEl?.getAttribute("data-handle-type") || undefined; // "resize" | "rotate"
        const anchor = handleEl?.getAttribute("data-anchor") || undefined;


        if (isHandle && slotId && handleType) {
            ev.currentTarget.setPointerCapture && ev.currentTarget.setPointerCapture(ev.pointerId);
            commitHistory(slotsRef.current);
            setDragState({
                type: handleType,
                slotIds: selection.includes(slotId) ? selection : [slotId],
                anchor,
                startNorm: getPointerNormRaw(ev),
                startSlots: simpleClone(slots),
            });
            return;
        }

        if (slotId) {
            ev.currentTarget.setPointerCapture && ev.currentTarget.setPointerCapture(ev.pointerId);
            commitHistory(slotsRef.current);
            if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
                setSelection(prev => (prev.includes(slotId) ? prev.filter(id => id !== slotId) : [...prev, slotId]));
            } else if (!selection.includes(slotId)) {
                setSelection([slotId]);
            }
            setDragState({
                type: "move",
                slotIds: selection.includes(slotId) ? selection : [slotId],
                startNorm: getPointerNormRaw(ev),
                startSlots: simpleClone(slots),
            });
            return;
        }

        // Empty canvas => marquee select
        ev.currentTarget.setPointerCapture && ev.currentTarget.setPointerCapture(ev.pointerId);
        const start = getPointerNorm(ev);
        setMarquee({ x: start.x, y: start.y, w: 0, h: 0 });
    };

    const onCanvasPointerMove = (ev) => {
        if (!open || !canvasRect) return;

        if (isPanning) {
            setPan(p => ({ x: p.x + ev.movementX, y: p.y + ev.movementY }));
            return;
        }
        if (marquee) {
            const cur = getPointerNorm(ev);
            const x = Math.min(marquee.x, cur.x);
            const y = Math.min(marquee.y, cur.y);
            const w = Math.abs(cur.x - marquee.x);
            const h = Math.abs(cur.y - marquee.y);
            setMarquee({ x, y, w, h });
            return;
        }

        if (dragState) {
            const cur = getPointerNormRaw(ev);
            const dx = cur.x - dragState.startNorm.x;
            const dy = cur.y - dragState.startNorm.y;
            const ids = new Set(dragState.slotIds);

            if (dragState.type === "move") {
                let next = dragState.startSlots.map(s => {
                    if (!ids.has(s.id) || s.locked) return { ...s };
                    let nx = s.x + dx;
                    let ny = s.y + dy;
                    if (snapEnabled) { nx = snapValue(nx); ny = snapValue(ny); }
                    let moved = { ...s, x: nx, y: ny };
                    moved = fitSlot(moved);
                    return moved;
                });
                const res = computeGuidesAndSnapRotated(ids, next, snapEnabled);
                setGuides(res.guides);
                setSlots(res.next);
                return;
            }

            if (dragState.type === "resize" && dragState.anchor) {
                const a = dragState.anchor;
                let next = dragState.startSlots.map(s => {
                    if (!ids.has(s.id) || s.locked) return { ...s };

                    const rot = s.rotation || 0;
                    const { localX, localY } = toLocalAxes(dx, dy, rot);
                    const baseCx = s.x + s.w / 2;
                    const baseCy = s.y + s.h / 2;

                    let left = -s.w / 2;
                    let right = s.w / 2;
                    let top = -s.h / 2;
                    let bottom = s.h / 2;

                    if (a.includes("e")) right += localX;
                    if (a.includes("w")) left += localX;
                    if (a.includes("s")) bottom += localY;
                    if (a.includes("n")) top += localY;

                    if (right - left < minW) {
                        if (a.includes("w") && !a.includes("e")) left = right - minW;
                        else right = left + minW;
                    }
                    if (bottom - top < minH) {
                        if (a.includes("n") && !a.includes("s")) top = bottom - minH;
                        else bottom = top + minH;
                    }

                    let w = right - left;
                    let h = bottom - top;
                    let localCenterX = (left + right) / 2;
                    let localCenterY = (top + bottom) / 2;

                    // Remembered past the block below so grid snapping can respect it.
                    let lockedAspect = null;

                    if (s.aspectLock && CAMERA_ASPECTS[s.aspectLock]) {
                        // physAspect is the physical w/h ratio (e.g. 1 for 1:1 square)
                        // normAspect converts it to normalized canvas units: a 4x6 canvas has
                        // non-isotropic normalized coords, so w_norm/h_norm != physAspect.
                        const physAspect = CAMERA_ASPECTS[s.aspectLock];
                        const normAspect = physAspect * spec.hIn / spec.wIn;
                        lockedAspect = normAspect;
                        const widthFromHeight = h * normAspect;
                        const heightFromWidth = w / normAspect;

                        if ((a.includes("e") || a.includes("w")) && !(a.includes("n") || a.includes("s"))) {
                            h = w / normAspect;
                            if (a.includes("n")) top = bottom - h;
                            else if (a.includes("s")) bottom = top + h;
                            else {
                                top = localCenterY - h / 2;
                                bottom = localCenterY + h / 2;
                            }
                        } else if ((a.includes("n") || a.includes("s")) && !(a.includes("e") || a.includes("w"))) {
                            w = h * normAspect;
                            if (a.includes("w")) left = right - w;
                            else if (a.includes("e")) right = left + w;
                            else {
                                left = localCenterX - w / 2;
                                right = localCenterX + w / 2;
                            }
                        } else {
                            const startNormAspect = s.w / s.h;
                            if (Math.abs((w / h) - startNormAspect) >= Math.abs((heightFromWidth / h) - startNormAspect)) {
                                h = w / normAspect;
                                if (a.includes("n")) top = bottom - h;
                                else bottom = top + h;
                            } else {
                                w = h * normAspect;
                                if (a.includes("w")) left = right - w;
                                else right = left + w;
                            }
                        }
                        w = right - left;
                        h = bottom - top;
                        localCenterX = (left + right) / 2;
                        localCenterY = (top + bottom) / 2;
                    }

                    // Snap the size, then put the *moving* edges back where that size
                    // demands, leaving the handle's opposite edge exactly where it was.
                    // Previously the centre was worked out from the unsnapped size and
                    // w/h were rounded afterwards, so the anchored edge slid by half the
                    // correction on every frame: stretching one corner appeared to drag
                    // the whole slot around instead of just growing it.
                    if (snapEnabled) {
                        w = Math.max(minW, snapValue(w));
                        h = Math.max(minH, snapValue(h));

                        // Rounding each side on its own would quietly break a locked
                        // ratio, so only the side the handle drives is snapped and the
                        // other follows from it.
                        if (lockedAspect) {
                            const heightDrives = (a.includes("n") || a.includes("s"))
                                && !(a.includes("e") || a.includes("w"));
                            if (heightDrives) w = Math.max(minW, h * lockedAspect);
                            else h = Math.max(minH, w / lockedAspect);
                        }

                        if (a.includes("w")) left = right - w;
                        else if (a.includes("e")) right = left + w;
                        else { left = localCenterX - w / 2; right = localCenterX + w / 2; }

                        if (a.includes("n")) top = bottom - h;
                        else if (a.includes("s")) bottom = top + h;
                        else { top = localCenterY - h / 2; bottom = localCenterY + h / 2; }

                        localCenterX = (left + right) / 2;
                        localCenterY = (top + bottom) / 2;
                    }

                    // Stop the stretch exactly at the page boundary, with the opposite
                    // edge still pinned, so a slot can be pulled flush to the right or
                    // bottom. fitSlot alone could not do this: it keeps the size and
                    // re-centres, which would drag the anchored edge inward instead of
                    // simply capping the one being dragged. Axis-aligned only — a
                    // rotated slot's edges are not, so fitSlot handles that case.
                    if (rot === 0) {
                        let pl = baseCx + left;
                        let pr = baseCx + right;
                        let pt = baseCy + top;
                        let pb = baseCy + bottom;

                        if (a.includes("e")) pr = Math.min(pr, 1);
                        if (a.includes("w")) pl = Math.max(pl, 0);
                        if (a.includes("s")) pb = Math.min(pb, 1);
                        if (a.includes("n")) pt = Math.max(pt, 0);

                        let pw = pr - pl;
                        let ph = pb - pt;

                        // Only ever shrink to restore a locked ratio, so it cannot push
                        // the slot back off the page.
                        if (lockedAspect) {
                            if (pw / lockedAspect <= ph) ph = pw / lockedAspect;
                            else pw = ph * lockedAspect;
                        }

                        pw = Math.max(minW, pw);
                        ph = Math.max(minH, ph);

                        if (a.includes("w")) pl = pr - pw;
                        else if (a.includes("e")) pr = pl + pw;
                        else { const c = (pl + pr) / 2; pl = c - pw / 2; pr = c + pw / 2; }

                        if (a.includes("n")) pt = pb - ph;
                        else if (a.includes("s")) pb = pt + ph;
                        else { const c = (pt + pb) / 2; pt = c - ph / 2; pb = c + ph / 2; }

                        return fitSlot({ ...s, x: pl, y: pt, w: pw, h: ph, rotation: 0 });
                    }

                    const { px, py } = localOffsetToPage(localCenterX, localCenterY, rot);
                    const cx = baseCx + px;
                    const cy = baseCy + py;

                    return fitSlot({ ...s, x: cx - w / 2, y: cy - h / 2, w, h, rotation: rot });
                });
                const res = computeGuidesAndSnapRotated(ids, next, snapEnabled);
                setGuides(res.guides);
                setSlots(res.next);
                return;
            }

            if (dragState.type === "rotate") {
                // Follow the pointer around the slot's centre. The previous mapping
                // turned a straight-line drag into degrees, so a small movement could
                // spin the slot most of a turn, the handle never stayed under the
                // cursor, and nothing re-fitted the slot afterwards — which is how a
                // rotated slot ended up larger than the page and then unmovable.
                // Angles are measured in real pixels, hence the aspect on y.
                const cur = getPointerNormRaw(ev);
                const k = canvasAspectRef.current || 1;
                const next = dragState.startSlots.map(s => {
                    if (!ids.has(s.id) || s.locked) return s;
                    const cx = s.x + s.w / 2;
                    const cy = s.y + s.h / 2;
                    const a0 = Math.atan2((dragState.startNorm.y - cy) * k, dragState.startNorm.x - cx);
                    const a1 = Math.atan2((cur.y - cy) * k, cur.x - cx);
                    let deg = (s.rotation || 0) + ((a1 - a0) * 180) / Math.PI;
                    if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
                    return fitSlot({ ...s, rotation: Math.round(deg) });
                });
                setSlots(next);
                return;
            }
        }
    };

    const onCanvasPointerUp = () => {
        if (!open) return;
        setIsPanning(false);
        setGuides({ x: [], y: [] });

        if (marquee) {
            const rect = marquee;
            const box = { x1: rect.x, y1: rect.y, x2: rect.x + rect.w, y2: rect.y + rect.h };
            const ids = visibleItems
                .filter(s => !s.hidden)
                .filter(s =>
                    s.x >= box.x1 && (s.x + s.w) <= box.x2 &&
                    s.y >= box.y1 && (s.y + s.h) <= box.y2
                )
                .map(s => s.id);
            setSelection(ids);
            setMarquee(null);
        }

        if (dragState) {
            setDragState(null);
        }
    };

    const onWheel = (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        if (fitToCanvas) setFitToCanvas(false);
        const factor = Math.exp(-e.deltaY * 0.001);
        const newZoom = clamp(zoom * factor, 0.25, 4);

        if (!canvasRect) return;
        const vx = e.clientX - canvasRect.left;
        const vy = e.clientY - canvasRect.top;
        const before = { x: (vx - pan.x) / zoom, y: (vy - pan.y) / zoom };
        const after = { x: before.x * newZoom + pan.x, y: before.y * newZoom + pan.y };
        const newPan = { x: pan.x - (after.x - vx), y: pan.y - (after.y - vy) };

        setZoom(newZoom);
        setPan(newPan);
    };

    // Measure the work area. In fit mode the page is sized and centred in it; in
    // every mode the page's untransformed origin is recorded, because pointer maths
    // subtracts pan and divides by zoom from there. Observing the element (not just
    // the window) keeps that origin right when the side panels open or close.
    useEffect(() => {
        if (!open) return undefined;

        const measure = () => {
            if (!canvasRef.current || !outerRef.current) return;
            const outer = outerRef.current.getBoundingClientRect();
            const pad = 28;
            const ruler = showRulers ? 24 : 0; // space the rulers take along the top and left
            const margin = 32;                 // the canvas's own m-8 offset

            const layoutSizes = {
                "4x6": { w: 600, h: 900 },
                "2x6": { w: 300, h: 900 },
                "6x4": { w: 900, h: 600 },
                "6x2": { w: 900, h: 300 },
            };

            const { w: baseW, h: baseH } = layoutSizes[layout] || layoutSizes["4x6"];
            if (fitToCanvas) {
                const scaleX = (outer.width - ruler - pad * 2) / baseW;
                const scaleY = (outer.height - ruler - pad * 2) / baseH;
                const s = Math.max(0.1, Math.min(scaleX, scaleY));

                // Centre the page in the space beside the rulers.
                const left = ruler + (outer.width - ruler - baseW * s) / 2;
                const top = ruler + (outer.height - ruler - baseH * s) / 2;
                setZoom(s);
                setPan({ x: left - margin, y: top - margin });
            }
            // Measuring the page element would include the transform; derive the
            // origin from the container instead.
            const el = outerRef.current;
            setCanvasRect({
                left: outer.left + (el.clientLeft || 0) + margin,
                top: outer.top + (el.clientTop || 0) + margin,
                width: baseW,
                height: baseH,
            });
        };

        measure();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
        if (ro && outerRef.current) ro.observe(outerRef.current);
        window.addEventListener("resize", measure);
        return () => {
            if (ro) ro.disconnect();
            window.removeEventListener("resize", measure);
        };
    }, [fitToCanvas, layout, showRulers, open]);

    /** Zoom about the middle of the work area; leaves fit mode. */
    const zoomBy = (factor) => {
        const el = outerRef.current;
        if (!el || !canvasRect) return;
        const r = el.getBoundingClientRect();
        const newZoom = clamp(zoom * factor, 0.25, 4);
        const vx = r.left + r.width / 2 - canvasRect.left;
        const vy = r.top + r.height / 2 - canvasRect.top;
        const before = { x: (vx - pan.x) / zoom, y: (vy - pan.y) / zoom };
        setFitToCanvas(false);
        setZoom(newZoom);
        setPan({ x: vx - before.x * newZoom, y: vy - before.y * newZoom });
    };

    /** ---------- UI ---------- */
    if (!open) return null;

    /** ---------- Render ---------- */
    const saveTemplate = async () => {
        const trimmedName = name.trim();
        if (!trimmedName) { setError("Please enter a template name."); return; }
        if (typeof onSave !== "function") { setError("Save handler missing: onSave is not a function."); return; }
        try {
            setError(""); setIsSaving(true);
            const photoSlots = ensureSlotNumbers(slots).filter(isPhotoSlot).map(validateSlotForSave);
            const layers = slots.filter(isDesignLayer).map(validateLayerForSave);
            let design = null;
            if (designEnabled || layers.length) {
                const width = Math.round(spec.wIn * DEFAULT_DPI);
                const height = Math.round(spec.hIn * DEFAULT_DPI);
                let overlayDataUrl = null;
                if (designEnabled && layers.some(l => !l.hidden)) {
                    try {
                        overlayDataUrl = await renderDesignOverlay(layers, width, height);
                    } catch (e) {
                        if (e?.code === "font_unavailable") {
                            setError(`The font "${e.font}" couldn't be loaded, so the design can't be prepared for printing. Connect to the internet and save again, or choose another font.`);
                            return;
                        }
                        throw e;
                    }
                }
                design = { version: 1, enabled: designEnabled, layers, fonts: designFonts, overlayDataUrl, width, height };
            }
            await Promise.resolve(onSave({
                name: trimmedName,
                previewMeta: { slots: photoSlots, thumbnailDataUrl: thumb || null, layout, printMode, attachedFrameIds, activeFrameId, design },
                applyToCurrentEvent,
            }));
        } catch (saveError) {
            console.error("Template save failed", saveError);
            setError(saveError?.message || "Failed to save template. Please try again.");
        } finally { setIsSaving(false); }
    };

    const hasSel = selection.length > 0;
    // Layout and print mode: inline in the document bar on wide windows, in a
    // small menu on narrow ones so Save never leaves the screen.
    const layoutControls = (
        <>
                {/* Layout */}
                {editing ? (
                    <span className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400" title="The layout can't change once a template is saved">
                        {layout.replace("x", "×")} · locked
                    </span>
                ) : (
                    <div className={ED_SEG} role="radiogroup" aria-label="Paper layout">
                        {["4x6", "2x6", "6x4", "6x2"].map(opt => (
                            <label key={opt} className={edSegItem(layout === opt)}>
                                <input type="radio" name="tplLayout" checked={layout === opt} className="sr-only" onChange={() => {
                                    setLayout(opt); onLayoutChange?.(opt);
                                    if (opt === "2x6" || opt === "6x2") { setPrintMode("single"); onPrintModeChange?.("single"); }
                                }} />
                                {opt.replace("x", "×")}
                            </label>
                        ))}
                    </div>
                )}
                {/* Print mode */}
                {(layout === "4x6" || layout === "6x4") && (
                    <div className={ED_SEG} role="radiogroup" aria-label="Print mode" title={printMode === "dual" ? "Two strips on one sheet, cut down the middle" : undefined}>
                        {[{ value: "single", label: "Single" }, { value: "dual", label: "2-strip" }].map(({ value, label }) => (
                            <label key={value} className={edSegItem(printMode === value)}>
                                <input type="radio" name="printMode" checked={printMode === value} className="sr-only" onChange={() => { setPrintMode(value); onPrintModeChange?.(value); }} />
                                {label}
                            </label>
                        ))}
                    </div>
                )}
        </>
    );
    const pxW = Math.round(spec.wIn * DEFAULT_DPI);
    const pxH = Math.round(spec.hIn * DEFAULT_DPI);
    const layersTopFirst = visibleItems.slice().reverse();
    const slotLabel = (s) => {
        if (s.kind === "text") return s.name || (String(s.text || "").replace(/\s+/g, " ").trim().slice(0, 28) || "Text");
        if (s.kind === "image") return s.name || "Image";
        return s.name || (s.sourceSlotId ? `Slot ${s.slotNumber} · clone` : `Slot ${s.slotNumber}`);
    };
    const pageCssW = canvasRect?.width || (layout === "6x4" || layout === "6x2" ? 900 : layout === "2x6" ? 300 : 600);
    const pageCssH = canvasRect?.height || (layout === "6x4" ? 600 : layout === "6x2" ? 300 : 900);
    const fontOptions = [...CURATED_FONTS, ...designFonts.filter(f => !CURATED_FONTS.includes(f))];
    const addFontToTemplate = async (input) => {
        const res = await addGoogleFont(input);
        if (res.ok) setDesignFonts(prev => (prev.includes(res.name) || CURATED_FONTS.includes(res.name) ? prev : [...prev, res.name]));
        return res;
    };
    const sidePanel = (side, open) => wideEditor
        ? `flex min-h-0 flex-col overflow-y-auto bg-white dark:bg-slate-900 ${side === "left" ? "border-r" : "border-l"} border-slate-200 dark:border-slate-800`
        : `${open ? "flex" : "hidden"} absolute inset-y-0 ${side === "left" ? "left-0 border-r" : "right-0 border-l"} z-40 w-[300px] max-w-[85%] min-h-0 flex-col overflow-y-auto border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900`;

    return (
        <div className="photuna-ui fixed inset-0 z-50 overflow-hidden">
            <div className="flex h-full w-full flex-col overflow-hidden bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
                {/* Document bar */}
                <header className="flex flex-shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900" style={{ height: "calc(3rem + var(--safe-top, 0px))", paddingTop: "var(--safe-top, 0px)" }}>
                    <button type="button" onClick={onClose} className={ED_BTN_QUIET} title="Close the editor without saving">
                        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
                        <span className={wideEditor ? "" : "sr-only"}>Templates</span>
                    </button>
                    <span className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                    <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={editing ? "Template name" : "Name this template"}
                        aria-label="Template name"
                        className="h-8 w-[200px] min-w-[96px] flex-shrink rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-slate-900 outline-none transition placeholder:font-normal placeholder:text-slate-400 hover:border-slate-200 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 dark:text-slate-100 dark:hover:border-slate-700 dark:focus:bg-slate-900 xl:w-[240px]"
                    />

                    {wideEditor ? layoutControls : (
                        <div className="relative">
                            <button type="button" onClick={() => setDocMenuOpen(v => !v)} aria-expanded={docMenuOpen} className={ED_BTN} title="Paper layout and print mode">
                                {layout.replace("x", "×")}{(layout === "4x6" || layout === "6x4") ? ` · ${printMode === "dual" ? "2-strip" : "Single"}` : ""}
                                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
                            </button>
                            {docMenuOpen && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setDocMenuOpen(false)} aria-hidden="true" />
                                    <div className="absolute left-0 top-full z-50 mt-2 flex flex-col items-start gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900" onKeyDown={(e) => { if (e.key === "Escape") setDocMenuOpen(false); }}>
                                        {layoutControls}
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    <span className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                    <EdIconBtn onClick={undo} title="Undo (Ctrl+Z)">
                        <path d="M3.5 6.5A5 5 0 1 1 5 11" /><path d="M3.5 3.5v3h3" />
                    </EdIconBtn>
                    <EdIconBtn onClick={redo} title="Redo (Ctrl+Y)">
                        <path d="M12.5 6.5A5 5 0 1 0 11 11" /><path d="M12.5 3.5v3h-3" />
                    </EdIconBtn>

                    <div className="ml-auto flex items-center gap-2">
                        {!wideEditor && (
                            <>
                                <button type="button" onClick={() => { setLeftOpen(v => !v); setRightOpen(false); }} aria-pressed={leftOpen} className={edToggle(leftOpen)}>Layers</button>
                                <button type="button" onClick={() => { setRightOpen(v => !v); setLeftOpen(false); }} aria-pressed={rightOpen} className={edToggle(rightOpen)}>Properties</button>
                                <span className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                            </>
                        )}
                        {/* Saving always adds the template to the shared library; this also
                            marks it applied to the open event. Hidden when no event is open,
                            where it would silently do nothing. */}
                        {currentEventName && (
                            <label className="flex max-w-[260px] cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300" title={`Also add to ${currentEventName}`}>
                                <input type="checkbox" checked={applyToCurrentEvent} onChange={e => setApplyToCurrentEvent(e.target.checked)} className="h-4 w-4 flex-shrink-0 accent-blue-600" />
                                {wideEditor
                                    ? <span className="truncate">Also add to <span className="font-semibold">{currentEventName}</span></span>
                                    : <span className="whitespace-nowrap">Add to event</span>}
                            </label>
                        )}
                        <button
                            type="button"
                            disabled={isSaving}
                            onClick={saveTemplate}
                            className="inline-flex h-8 items-center justify-center rounded-md px-3.5 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2"
                            style={{ backgroundColor: accentColor }}
                        >
                            {isSaving ? "Saving…" : `${editing ? "Save" : "Create"}${wideEditor ? " template" : ""}`}
                        </button>
                    </div>
                </header>
                {error && (
                    <div className="flex-shrink-0 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>
                )}

                {/* Body */}
                <div className={`relative min-h-0 flex-1 ${wideEditor ? "grid grid-cols-[264px,minmax(0,1fr),320px] 2xl:grid-cols-[280px,minmax(0,1fr),340px]" : "flex"}`}>
                    {!wideEditor && (leftOpen || rightOpen) && (
                        <div className="absolute inset-0 z-30 bg-slate-900/10" onClick={() => { setLeftOpen(false); setRightOpen(false); }} aria-hidden="true" />
                    )}

                    {/* LEFT: Layers and Frames */}
                    <aside className={sidePanel("left", leftOpen)} aria-label="Layers and frames">
                        <div className="flex h-10 flex-shrink-0 items-end gap-4 border-b border-slate-200 px-4 dark:border-slate-800" role="tablist">
                            {[["layers", `Layers`], ["frames", `Frames`]].map(([id, label]) => (
                                <button
                                    key={id}
                                    type="button"
                                    role="tab"
                                    aria-selected={leftTab === id}
                                    onClick={() => setLeftTab(id)}
                                    className={`-mb-px border-b-2 pb-2 text-sm font-medium transition-colors ${leftTab === id ? "border-blue-600 text-slate-900 dark:border-blue-400 dark:text-slate-100" : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"}`}
                                >
                                    {label}
                                    <span className="ml-1.5 text-xs tabular-nums text-slate-400">{id === "layers" ? visibleItems.length : attachedFrameIds.length}</span>
                                </button>
                            ))}
                        </div>

                        {leftTab === "layers" ? (
                            <div className="p-2">
                                {photoCount === 0 && (
                                    <div className="px-2 py-6 text-center">
                                        <p className="text-sm text-slate-500 dark:text-slate-400">No photo slots yet.</p>
                                        <button type="button" onClick={addSlot} className={`${ED_BTN} mt-3`}>Add photo slot</button>
                                    </div>
                                )}
                                <ul className="space-y-px">
                                    {layersTopFirst.map(s => {
                                        const isSel = selection.includes(s.id);
                                        return (
                                            <li
                                                key={s.id}
                                                className={`group flex h-9 cursor-pointer items-center gap-2 rounded-md pl-2 pr-1 text-sm transition-colors ${isSel ? "bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200" : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
                                                onClick={() => setSelection([s.id])}
                                            >
                                                <span className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-[11px] font-semibold tabular-nums ${isSel ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"}`} aria-hidden="true">{s.kind === "text" ? "T" : s.kind === "image" ? <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M2 11l3.5-3.5 3 3L11 8l3 3" /></svg> : s.slotNumber}</span>
                                                <span className={`min-w-0 flex-1 truncate ${s.hidden ? "text-slate-400 line-through dark:text-slate-500" : ""}`}>{slotLabel(s)}</span>
                                                <button
                                                    type="button"
                                                    onClick={e => { e.stopPropagation(); setSlots(prev => prev.map(x => x.id === s.id ? { ...x, hidden: !x.hidden } : x)); }}
                                                    title={s.hidden ? "Show slot" : "Hide slot"}
                                                    aria-label={s.hidden ? `Show ${slotLabel(s)}` : `Hide ${slotLabel(s)}`}
                                                    aria-pressed={!!s.hidden}
                                                    className={`flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-100 ${s.hidden ? "" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`}
                                                >
                                                    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                        {s.hidden
                                                            ? <><path d="M2 2l12 12" /><path d="M6.5 4.2A6.6 6.6 0 0 1 8 4c3.5 0 6 4 6 4a10.8 10.8 0 0 1-1.6 2M4.1 5.4C2.8 6.5 2 8 2 8s2.5 4 6 4c.9 0 1.7-.2 2.4-.6" /></>
                                                            : <><path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4z" /><circle cx="8" cy="8" r="1.8" /></>}
                                                    </svg>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={e => { e.stopPropagation(); setSlots(prev => prev.map(x => x.id === s.id ? { ...x, locked: !x.locked } : x)); }}
                                                    title={s.locked ? "Unlock" : "Lock"}
                                                    aria-label={s.locked ? `Unlock ${slotLabel(s)}` : `Lock ${slotLabel(s)}`}
                                                    aria-pressed={!!s.locked}
                                                    className={`flex h-7 w-7 items-center justify-center rounded hover:bg-white dark:hover:bg-slate-700 ${s.locked ? "text-slate-700 dark:text-slate-200" : "text-slate-400 opacity-0 hover:text-slate-700 focus:opacity-100 group-hover:opacity-100 dark:hover:text-slate-100"}`}
                                                >
                                                    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                        <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" />
                                                        {s.locked ? <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /> : <path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" />}
                                                    </svg>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                                {visibleItems.length > 1 && (
                                    <p className="px-2 pt-3 text-xs text-slate-400 dark:text-slate-500">
                                        Top of the list prints on top.{designEnabled && visibleItems.some(isDesignLayer) ? " Text and images always print above the frame; photo slots below it." : ""}
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div className="p-3">
                                <p className="mb-3 px-1 text-xs text-slate-500 dark:text-slate-400">
                                    {designEnabled
                                        ? "Design mode is on: this template takes one frame, which your text and images sit on."
                                        : "Tick the frames this template offers. Click one to preview it on the page."}
                                </p>
                                {frameNotice && (
                                    <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                                        {frameNotice}
                                    </p>
                                )}
                                {framesForLayout.length === 0 ? (
                                    <div className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                                        No {layout.replace("x", "×")} frames yet. Upload one in the event's Frames section.
                                    </div>
                                ) : (
                                    <ul className="space-y-1.5">
                                        {framesForLayout.map((f) => {
                                            const src = f.previews?.[layout]?.originalDataUrl;
                                            const isAttached = attachedFrameIds.includes(f.id);
                                            const isActive = activeFrameId === f.id;
                                            return (
                                                <li key={f.id}>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            if (!canAttachAnotherFrame(f.id)) { setFrameNotice(DESIGN_FRAME_LIMIT_MSG); return; }
                                                            setFrameNotice("");
                                                            setActiveFrameId(f.id);
                                                            if (!isAttached) setAttachedFrameIds(prev => [...prev, f.id]);
                                                        }}
                                                        className={`flex w-full items-center gap-2.5 rounded-lg border p-2 text-left transition-colors ${isActive ? "border-blue-500 bg-blue-50/60 dark:border-blue-400 dark:bg-blue-500/10" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            className="h-4 w-4 flex-shrink-0 accent-blue-600"
                                                            checked={isAttached}
                                                            onChange={(e) => {
                                                                const checked = e.target.checked;
                                                                if (checked && !canAttachAnotherFrame(f.id)) { setFrameNotice(DESIGN_FRAME_LIMIT_MSG); return; }
                                                                setFrameNotice("");
                                                                setAttachedFrameIds(prev => {
                                                                    if (checked) { if (prev.includes(f.id)) return prev; return [...prev, f.id]; }
                                                                    else { const next = prev.filter(id => id !== f.id); if (activeFrameId === f.id) setActiveFrameId(null); return next; }
                                                                });
                                                            }}
                                                            onClick={e => e.stopPropagation()}
                                                            aria-label={isAttached ? `Detach ${f.name}` : `Attach ${f.name}`}
                                                        />
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-100">{f.name}</span>
                                                            <span className="block text-xs text-slate-500 dark:text-slate-400">{isActive ? "Previewing" : isAttached ? "Attached" : "Not attached"}</span>
                                                        </span>
                                                        <img src={src} alt="" className="h-10 w-14 flex-shrink-0 rounded border border-slate-200 bg-slate-50 object-contain p-0.5 dark:border-slate-700 dark:bg-slate-800" />
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        )}
                    </aside>

                    {/* CENTER: canvas toolbar, then the page with rulers */}
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                        <div className="flex h-10 flex-shrink-0 items-center justify-center gap-1 border-b border-slate-200 bg-white px-2 dark:border-slate-800 dark:bg-slate-900" role="toolbar" aria-label="Slot actions">
                            <button type="button" onClick={addSlot} className={ED_BTN}>
                                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg>
                                Photo slot
                            </button>
                            {designEnabled && (
                                <>
                                    <button type="button" onClick={addText} className={ED_BTN} title="Add text">
                                        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M3.5 4V3h9v1M8 3v10M6 13h4" /></svg>
                                        Text
                                    </button>
                                    <button type="button" onClick={() => imageInputRef.current?.click()} className={ED_BTN} title="Add an image (PNG with transparency works best)">
                                        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M2 11l3.5-3.5 3 3L11 8l3 3" /><circle cx="10.5" cy="6" r="1" /></svg>
                                        Image
                                    </button>
                                    <input
                                        ref={imageInputRef}
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp,image/gif"
                                        className="sr-only"
                                        tabIndex={-1}
                                        aria-hidden="true"
                                        onChange={(e) => { addImageFromFile(e.target.files && e.target.files[0]); e.target.value = ""; }}
                                    />
                                </>
                            )}
                            <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                            <button type="button" onClick={duplicateSelection} disabled={!hasSel} className={ED_BTN_QUIET} title="Duplicate selection (Ctrl+D)">Duplicate</button>
                            <button type="button" onClick={cloneSelection} disabled={!selectedSlots.some(isPhotoSlot)} className={ED_BTN_QUIET} title="Clone: a linked copy that shows the same photo as its source">Clone</button>
                            <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                            <button type="button" onClick={bringForward} disabled={!hasSel} className={ED_BTN_QUIET} title="Bring forward (higher layer)">Forward</button>
                            <button type="button" onClick={sendBackward} disabled={!hasSel} className={ED_BTN_QUIET} title="Send backward (lower layer)">Backward</button>
                        </div>

                        <div
                            className="relative min-h-0 flex-1 overflow-hidden bg-slate-100 dark:bg-slate-950"
                            ref={outerRef}
                            onWheel={onWheel}
                        >
                            {showRulers && <Rulers zoom={zoom} pan={pan} unit={rulerUnit} spec={spec} />}
                            {/* Aspect-ratio canvas */}
                            <div
                                ref={canvasRef}
                                className={
                                    layout === "2x6"
                                        ? "m-8 w-[300px] h-[900px] border border-slate-200 bg-[#ffffff] relative overflow-hidden origin-top-left shadow-[0_2px_12px_rgba(15,23,42,0.10)]"
                                        : layout === "6x4"
                                            ? "m-8 w-[900px] h-[600px] border border-slate-200 bg-[#ffffff] relative overflow-hidden origin-top-left shadow-[0_2px_12px_rgba(15,23,42,0.10)]"
                                            : layout === "6x2"
                                                ? "m-8 w-[900px] h-[300px] border border-slate-200 bg-[#ffffff] relative overflow-hidden origin-top-left shadow-[0_2px_12px_rgba(15,23,42,0.10)]"
                                                : "m-8 w-[600px] h-[900px] border border-slate-200 bg-[#ffffff] relative overflow-hidden origin-top-left shadow-[0_2px_12px_rgba(15,23,42,0.10)]"
                                }
                                style={{
                                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "0 0",
                                    backgroundImage: backgroundUrl ? `url(${backgroundUrl})` : "none",
                                    backgroundSize: "cover",
                                    backgroundPosition: "center",
                                }}
                                onPointerDown={onCanvasPointerDown}
                                onPointerMove={onCanvasPointerMove}
                                onPointerUp={onCanvasPointerUp}
                            >
                                {/* Grid */}
                                {showGrid && <Grid step={gridStepPct} />}

                                {/* Safe & Trim (NEW) */}
                                <CanvasMargins safeUx={safeUx} safeUy={safeUy} trimUx={trimUx} trimUy={trimUy} />

                                {/* Guides */}
                                {guides.x.map((gx, i) => <GuideX key={`gx-${i}`} value={gx} />)}
                                {guides.y.map((gy, i) => <GuideY key={`gy-${i}`} value={gy} />)}

                                {/* Slots */}
                                {slots.map((s, slotIndex) => {
                                    if (s.hidden) return null;
                                    if (isDesignLayer(s) && !designEnabled) return null;
                                    const isSel = selection.includes(s.id);
                                    const isDesign = isDesignLayer(s);
                                    const borderCssPx = `${Math.max(1, Math.round((s.borderWidth || 0) * 100))}px`;
                                    const radiusPct = `${(s.cornerRadius || 0) * 100}%`;
                                    const shadowCss = s.shadow ? `0 2px 10px rgba(0,0,0,${s.shadow})` : "none";
                                    const filterCss = toFilterCss(s.filter);
                                    const bgOverlay = (s.overlayColor && /^#/.test(s.overlayColor)) ? s.overlayColor : "#000000";
                                    const blendMode = s.overlayBlend || "normal";
                                    const overlayOpacity = clamp01(s.overlayOpacity || 0);

                                    return (
                                        // Outer div: overflow:visible so handles extend outside the clip zone.
                                        // Unselected slots take their z-index from their position in the
                                        // array, so "bring forward" / "send backward" is actually visible.
                                        // They previously all shared zIndex 1 and relied on paint order,
                                        // while a selected slot jumped to 20 — which meant the slot being
                                        // reordered always rendered on top and the change could not be seen.
                                        // A selected slot still sits above the frame overlay so its resize
                                        // handles stay usable (see the overlay's z-index below).
                                        <div
                                            key={s.id}
                                            data-slot-id={s.id}
                                            className="group"
                                            style={{
                                                position: "absolute",
                                                left: `${s.x * 100}%`,
                                                top: `${s.y * 100}%`,
                                                width: `${s.w * 100}%`,
                                                height: `${s.h * 100}%`,
                                                transform: `rotate(${s.rotation || 0}deg)`,
                                                transformOrigin: "center",
                                                userSelect: "none",
                                                touchAction: "none",
                                                cursor: "move",
                                                overflow: "visible",
                                                // Photos below the frame (z <= slots.length), design above it,
                                                // the selected item above everything so its handles stay usable.
                                                zIndex: isSel ? slots.length * 2 + 100 : isDesign ? slots.length + 30 + slotIndex : 1 + slotIndex,
                                            }}
                                        >
                                            {isDesign && (
                                                <div style={{ position: "absolute", inset: 0, overflow: s.kind === "image" && s.fit === "cover" ? "hidden" : "visible", pointerEvents: "none" }}>
                                                    {s.kind === "text" ? (
                                                        <DesignTextCanvas layer={s} boxW={s.w * pageCssW} boxH={s.h * pageCssH} pageH={pageCssH} zoom={zoom} />
                                                    ) : s.src ? (
                                                        <img src={s.src} alt="" draggable={false} className="absolute inset-0 h-full w-full"
                                                            style={{ objectFit: s.fit === "fill" ? "fill" : s.fit === "cover" ? "cover" : "contain", opacity: s.opacity ?? 1 }} />
                                                    ) : null}
                                                    {!isSel && <div className="absolute inset-0 rounded-sm outline outline-1 outline-dashed outline-blue-400/0 group-hover:outline-blue-400/70" />}
                                                </div>
                                            )}
                                            {/* Inner div: clips photo/overlay/number to the slot boundary */}
                                            {!isDesign && <div style={{
                                                position: "absolute",
                                                inset: 0,
                                                overflow: "hidden",
                                                borderRadius: radiusPct,
                                                border: `${borderCssPx} solid ${s.borderColor || "rgba(0,0,0,0.15)"}`,
                                                boxShadow: shadowCss,
                                            }}>
                                                <img
                                                    src={`${process.env.PUBLIC_URL}/tone-preview.jpg`}
                                                    alt=""
                                                    draggable={false}
                                                    className="absolute inset-0 w-full h-full pointer-events-none"
                                                    style={{ objectFit: s.fit || "cover", objectPosition: "center", filter: filterCss }}
                                                />
                                                <div
                                                    className="absolute inset-0 pointer-events-none"
                                                    style={{ background: bgOverlay, mixBlendMode: blendMode, opacity: overlayOpacity }}
                                                />
                                                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                                    <span
                                                        className="font-bold text-white leading-none select-none"
                                                        style={{
                                                            fontSize: `${Math.max(14, Math.min(s.w * (canvasRect?.width || 600), s.h * (canvasRect?.height || 900)) * 0.2)}px`,
                                                            textShadow: "0 1px 4px rgba(0,0,0,0.7), 0 0 12px rgba(0,0,0,0.4)",
                                                        }}
                                                    >
                                                        {s.slotNumber}{s.sourceSlotId ? " ↗" : ""}
                                                    </span>
                                                </div>
                                            </div>}

                                            {/* Selection ring + handles — outside the inner clip, visible above frame overlay */}
                                            {isSel && !s.locked && (
                                                <>
                                                    <div style={{
                                                        position: "absolute", inset: 0,
                                                        border: "2px solid #2563eb",
                                                        borderRadius: isDesign ? 0 : radiusPct,
                                                        pointerEvents: "none",
                                                    }} />
                                                    <div className="absolute left-1/2 top-0 bottom-0 w-px bg-blue-500/40 pointer-events-none" />
                                                    <div className="absolute top-1/2 left-0 right-0 h-px bg-blue-500/40 pointer-events-none" />
                                                    <div
                                                        data-handle="true"
                                                        data-handle-type="rotate"
                                                        data-slot-id={s.id}
                                                        className="absolute left-1/2 -top-5 -translate-x-1/2 w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center cursor-grab shadow-sm"
                                                        title="Rotate"
                                                    >
                                                        ↻
                                                    </div>
                                                    {["nw", "n", "ne", "e", "se", "s", "sw", "w"].map(h => (
                                                        <div
                                                            key={h}
                                                            data-handle="true"
                                                            data-handle-type="resize"
                                                            data-anchor={h}
                                                            data-slot-id={s.id}
                                                            className="absolute w-3 h-3 bg-white border border-blue-500 rounded-sm -translate-x-1/2 -translate-y-1/2 cursor-pointer shadow-sm"
                                                            style={handlePosition[h]}
                                                            title={`Resize ${h.toUpperCase()}`}
                                                        />
                                                    ))}
                                                </>
                                            )}
                                        </div>
                                    );
                                })}

                                {/* Frame overlay — on top of non-selected slots, matching print composite
                                    order. Sits above every slot's index-based z-index (1..slots.length)
                                    but below a selected slot, so resize handles remain reachable. */}
                                {frameOverlayUrl && (
                                    <img
                                        src={frameOverlayUrl}
                                        alt=""
                                        draggable={false}
                                        className="absolute inset-0 w-full h-full pointer-events-none"
                                        style={{ objectFit: "fill", zIndex: slots.length + 10 }}
                                    />
                                )}

                                {/* Marquee */}
                                {marquee && (
                                    <div
                                        className="absolute border border-blue-400/70 bg-blue-400/10"
                                        style={{
                                            left: `${marquee.x * 100}%`,
                                            top: `${marquee.y * 100}%`,
                                            width: `${marquee.w * 100}%`,
                                            height: `${marquee.h * 100}%`,
                                        }}
                                    />
                                )}
                            </div>

                            {spacePressed && (
                                <div className="absolute bottom-3 left-8 rounded-full bg-slate-950/80 px-3 py-1.5 text-[11px] font-medium text-white">
                                    Drag to pan
                                </div>
                            )}
                        </div>

                        {/* Status bar: zoom, paper, canvas aids */}
                        <footer className="relative flex h-8 flex-shrink-0 items-center gap-1 border-t border-slate-200 bg-white px-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                            <EdIconBtn small onClick={() => zoomBy(0.8)} title="Zoom out">
                                <path d="M4 8h8" />
                            </EdIconBtn>
                            <span className="w-11 text-center font-medium tabular-nums" aria-live="polite">{Math.round(zoom * 100)}%</span>
                            <EdIconBtn small onClick={() => zoomBy(1.25)} title="Zoom in (or Ctrl + scroll)">
                                <path d="M8 4v8M4 8h8" />
                            </EdIconBtn>
                            <button type="button" onClick={() => setFitToCanvas(true)} aria-pressed={fitToCanvas} className={edToggle(fitToCanvas, true)} title="Fit the whole page in view">Fit</button>
                            <span className="mx-1.5 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                            <span className="hidden truncate tabular-nums text-slate-500 dark:text-slate-400 md:inline">
                                {spec.wIn}″ × {spec.hIn}″ · {DEFAULT_DPI} dpi · {pxW} × {pxH} px
                                {printMode === "dual" && (layout === "4x6" || layout === "6x4") ? " · 2 strips, cut down the middle" : ""}
                            </span>

                            <div className="ml-auto flex items-center gap-0.5">
                                <button type="button" onClick={() => setShowGrid(v => !v)} aria-pressed={showGrid} className={edToggle(showGrid, true)}>Grid</button>
                                <button type="button" onClick={() => setSnapEnabled(v => !v)} aria-pressed={snapEnabled} className={edToggle(snapEnabled, true)}>Snap</button>
                                <button type="button" onClick={() => setShowRulers(v => !v)} aria-pressed={showRulers} className={edToggle(showRulers, true)}>Rulers</button>
                                <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                                <button type="button" onClick={() => { setCanvasSettingsOpen(v => !v); setShowShortcuts(false); }} aria-expanded={canvasSettingsOpen} className={edToggle(canvasSettingsOpen, true)}>
                                    Canvas settings
                                </button>
                                <button type="button" onClick={() => { setShowShortcuts(v => !v); setCanvasSettingsOpen(false); }} aria-expanded={showShortcuts} className={edToggle(showShortcuts, true)} title="Keyboard shortcuts (?)">
                                    ?
                                </button>
                            </div>

                            {(canvasSettingsOpen || showShortcuts) && (
                                <div className="fixed inset-0 z-40" onClick={() => { setCanvasSettingsOpen(false); setShowShortcuts(false); }} aria-hidden="true" />
                            )}
                            {canvasSettingsOpen && (
                                <div
                                    className="absolute bottom-full right-2 z-50 mb-2 w-[300px] space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
                                    role="dialog"
                                    aria-label="Canvas settings"
                                    onKeyDown={(e) => { if (e.key === "Escape") setCanvasSettingsOpen(false); }}
                                >
                                    {[
                                        ["Grid step", gridStepPct, 0.005, 0.10, 0.005, setGridStepPct, `${(gridStepPct * 100).toFixed(1)}%`],
                                        ["Snap distance", snapPx, 0, 20, 1, setSnapPx, `${snapPx} px`],
                                        ["Safe zone", safeMm, 0, 20, 0.5, setSafeMm, `${safeMm} mm`],
                                    ].map(([label, val, min, max, step, set, out]) => (
                                        <label key={label} className="flex items-center gap-3">
                                            <span className="w-24 flex-shrink-0 text-slate-600 dark:text-slate-300">{label}</span>
                                            <input type="range" min={min} max={max} step={step} value={val}
                                                onChange={e => set(Number(e.target.value))}
                                                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-blue-600" />
                                            <span className="w-12 text-right text-xs tabular-nums text-slate-500 dark:text-slate-400">{out}</span>
                                        </label>
                                    ))}
                                    <div className="flex items-center gap-3">
                                        <span className="w-24 flex-shrink-0 text-slate-600 dark:text-slate-300">Units</span>
                                        <div className={ED_SEG} role="radiogroup" aria-label="Ruler and field units">
                                            {[["mm", "Millimetres"], ["in", "Inches"]].map(([u, l]) => (
                                                <label key={u} className={edSegItem(rulerUnit === u)}>
                                                    <input type="radio" name="rulerUnit" className="sr-only" checked={rulerUnit === u} onChange={() => setRulerUnit(u)} />
                                                    {l}
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}
                            {showShortcuts && (
                                <div
                                    className="absolute bottom-full right-2 z-50 mb-2 w-[300px] rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
                                    role="dialog"
                                    aria-label="Keyboard shortcuts"
                                >
                                    <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5">
                                        {[
                                            ["Space + drag", "Pan the page"],
                                            ["Ctrl + scroll", "Zoom"],
                                            ["Arrows", "Nudge; Shift for 10×"],
                                            ["Ctrl + D", "Duplicate"],
                                            ["Ctrl + A", "Select all"],
                                            ["Ctrl + Z / Y", "Undo / redo"],
                                            ["Del", "Delete selection"],
                                            ["Shift + rotate", "Snap to 15°"],
                                            ["Drag empty page", "Select several"],
                                        ].map(([k, v]) => (
                                            <React.Fragment key={k}>
                                                <dt><kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">{k}</kbd></dt>
                                                <dd className="text-slate-600 dark:text-slate-300">{v}</dd>
                                            </React.Fragment>
                                        ))}
                                    </dl>
                                </div>
                            )}
                        </footer>
                    </div>

                    {/* RIGHT: inspector — the selection, or the template when nothing is selected */}
                    <aside className={sidePanel("right", rightOpen)} aria-label="Properties">
                        {hasSel ? (
                            <>
                                <div className="flex h-10 flex-shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
                                    <h2 className="truncate text-sm font-semibold">
                                        {selection.length === 1 && selectedSlots[0] ? slotLabel(selectedSlots[0]) : `${selection.length} items selected`}
                                    </h2>
                                    {selection.length === 1 && selectedSlots[0]?.locked && <span className="text-xs text-slate-500 dark:text-slate-400">Locked</span>}
                                </div>
                                <PropertiesPanel
                                    slots={slots}
                                    selection={selection}
                                    fontOptions={fontOptions}
                                    onAddFont={addFontToTemplate}
                                    onReplaceImage={replaceImage}
                                    unit={rulerUnit}
                                    spec={spec}
                                    onAlign={alignSelection}
                                    onDelete={deleteSelection}
                                    onChange={(patch) => {
                                        commitHistory();
                                        // When aspect lock is set, immediately resize each slot's
                                        // height to match its own width so the ratio takes effect now.
                                        if (patch.aspectLock && CAMERA_ASPECTS[patch.aspectLock]) {
                                            const physAspect = CAMERA_ASPECTS[patch.aspectLock];
                                            // Convert physical w/h ratio to normalized canvas coordinates.
                                            // Canvas is not square (e.g. 4x6"), so normalized units are not isotropic.
                                            const normAspect = physAspect * spec.hIn / spec.wIn;
                                            // fitSlot here too: typing a rotation or a
                                            // size in the panel could otherwise produce
                                            // the same off-page, unmovable slot that
                                            // dragging is protected against.
                                            setSlots(prev => prev.map(s => {
                                                if (!selection.includes(s.id)) return s;
                                                return fitSlot({ ...s, ...patch, h: clamp01(s.w / normAspect) });
                                            }));
                                        } else {
                                            setSlots(prev => prev.map(s => selection.includes(s.id) ? fitSlot({ ...s, ...patch }) : s));
                                        }
                                    }}
                                />
                            </>
                        ) : (
                            <>
                                <div className="flex h-10 flex-shrink-0 items-center border-b border-slate-200 px-4 dark:border-slate-800">
                                    <h2 className="text-sm font-semibold">Template</h2>
                                </div>
                                <section className="border-b border-slate-200 px-4 py-4 dark:border-slate-800">
                                    <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 text-sm">
                                        <dt className="text-slate-500 dark:text-slate-400">Paper</dt>
                                        <dd className="text-right tabular-nums">{spec.wIn}″ × {spec.hIn}″ <span className="text-slate-400">({(spec.wIn * 25.4).toFixed(1)} × {(spec.hIn * 25.4).toFixed(1)} mm)</span></dd>
                                        <dt className="text-slate-500 dark:text-slate-400">Print</dt>
                                        <dd className="text-right">{printMode === "dual" && (layout === "4x6" || layout === "6x4") ? "Two strips per sheet" : "Single"}</dd>
                                        <dt className="text-slate-500 dark:text-slate-400">Output</dt>
                                        <dd className="text-right tabular-nums">{pxW} × {pxH} px at {DEFAULT_DPI} dpi</dd>
                                        <dt className="text-slate-500 dark:text-slate-400">Photo slots</dt>
                                        <dd className="text-right tabular-nums">{photoCount}</dd>
                                        <dt className="text-slate-500 dark:text-slate-400">Frames</dt>
                                        <dd className="text-right tabular-nums">{attachedFrameIds.length} attached</dd>
                                    </dl>
                                    <p className="mt-4 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                        Select a slot on the page, or in Layers, to set its position and style.
                                    </p>
                                </section>
                                <section className="border-b border-slate-200 px-4 py-4 dark:border-slate-800">
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <h3 className="text-sm font-semibold" id="designModeLabel">Design mode</h3>
                                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Add your own text and images on top of the frame.</p>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={designEnabled}
                                            aria-labelledby="designModeLabel"
                                            onClick={toggleDesignMode}
                                            className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${designEnabled ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"} ${ED_FOCUS}`}
                                        >
                                            <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${designEnabled ? "translate-x-5" : "translate-x-0.5"}`} />
                                        </button>
                                    </div>
                                    {designNotice && (
                                        <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{designNotice}</p>
                                    )}
                                    <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                                        {designEnabled
                                            ? "Use Text and Image in the toolbar. This template takes one frame while design mode is on."
                                            : slots.some(isDesignLayer)
                                                ? "Your text and images are kept but don't print while design mode is off."
                                                : "Works with one frame, or none."}
                                    </p>
                                </section>
                                <section className="px-4 py-4">
                                    <h3 className="text-sm font-semibold">Library thumbnail</h3>
                                    <p className="mb-3 mt-0.5 text-xs text-slate-500 dark:text-slate-400">The picture shown for this template in the library.</p>
                                    {thumb ? (
                                        <img
                                            src={thumb}
                                            alt="Template thumbnail"
                                            className={`mx-auto rounded-md border border-slate-200 bg-slate-50 object-contain p-1.5 dark:border-slate-700 dark:bg-slate-800 ${layout === "4x6" || layout === "2x6" ? "h-[200px]" : "w-full max-w-[220px]"}`}
                                        />
                                    ) : (
                                        <div className="flex h-20 items-center justify-center rounded-md border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-700 dark:text-slate-500">
                                            No thumbnail
                                        </div>
                                    )}
                                    <div className="mt-3">
                                        {!thumb ? (
                                            <label className={`${ED_BTN} cursor-pointer`}>
                                                <input type="file" accept="image/*" onChange={(e) => handleThumbFile(e.target.files && e.target.files[0], setThumbnail, setError)} className="sr-only" />
                                                Upload thumbnail
                                            </label>
                                        ) : (
                                            <button type="button" onClick={() => setThumbnail(null)} className={`${ED_BTN} hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400`}>
                                                Remove thumbnail
                                            </button>
                                        )}
                                    </div>
                                    <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Events already using this template are updated when you save.</p>
                                </section>
                            </>
                        )}
                    </aside>
                </div>
            </div>
        </div>
    );
}

/** ---------- Subcomponents ---------- */
function PropertiesPanel({ slots, selection, onChange, unit, spec, onAlign, onDelete, fontOptions = [], onAddFont, onReplaceImage }) {
    const selected = selection.map(id => slots.find(s => s.id === id)).filter(Boolean);
    const allPhoto = selected.every(isPhotoSlot);
    const allText = selected.length > 0 && selected.every(s => s.kind === "text");
    const allImage = selected.length > 0 && selected.every(s => s.kind === "image");

    const mixed = (getter) => {
        const first = getter(selected[0]);
        for (const s of selected) { if (getter(s) !== first) return ""; }
        return first;
    };

    // Position and size are typed in the ruler's unit. Slots store fractions of
    // the page (x and w of its width, y and h of its height), so each axis
    // converts through its own paper dimension.
    const perUnit = unit === "in" ? 1 : 25.4;
    const pageW = spec.wIn * perUnit;
    const pageH = spec.hIn * perUnit;
    const dims = unit === "in" ? { step: 0.05, decimals: 2 } : { step: 0.5, decimals: 1 };
    const inUnits = (v, page) => (v === "" ? "" : v * page);

    const lbl = "w-16 flex-shrink-0 text-xs text-slate-500 dark:text-slate-400";
    const rdout = "w-11 flex-shrink-0 text-right text-xs tabular-nums text-slate-500 dark:text-slate-400";
    const selCls = "h-8 min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200";

    const sliderField = (label, val, onVal, min, max, step, fmt) => (
        <label className="flex items-center gap-2">
            <span className={lbl}>{label}</span>
            <input type="range" min={min} max={max} step={step}
                value={val === "" ? min : val}
                onChange={e => onVal(Number(e.target.value))}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-blue-600" />
            <span className={rdout}>{val === "" ? "—" : fmt(val)}</span>
        </label>
    );

    const selectField = (label, val, onVal, options) => (
        <label className="flex items-center gap-2">
            <span className={lbl}>{label}</span>
            <select value={val ?? ""} onChange={e => onVal(e.target.value || null)} className={selCls}>
                <option value="">—</option>
                {options.map(([key, optLbl]) => <option key={key} value={key}>{optLbl}</option>)}
            </select>
        </label>
    );

    const colorField = (label, val, onVal, fallback = "#9ca3af") => (
        <label className="flex items-center gap-2">
            <span className={lbl}>{label}</span>
            <input type="color" value={val || fallback} onChange={e => onVal(e.target.value)}
                className="h-8 min-w-0 flex-1 cursor-pointer rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800" />
        </label>
    );

    const toggleField = (label, val, onVal, options) => (
        <div className="flex items-center gap-2">
            <span className={lbl}>{label}</span>
            <div className={`${ED_SEG} flex-1`}>
                {options.map(([key, optLbl]) => (
                    <button key={key} type="button" onClick={() => onVal(key)} aria-pressed={val === key}
                        className={`${edSegItem(val === key)} flex-1 justify-center`}>
                        {optLbl}
                    </button>
                ))}
            </div>
        </div>
    );

    const pct = v => `${typeof v === "number" ? v.toFixed(1) : v}%`;
    const dec = v => typeof v === "number" ? v.toFixed(2) : v;

    const alignBtn = (type, title, d) => (
        <EdIconBtn key={type} onClick={() => onAlign(type)} title={title}>{d}</EdIconBtn>
    );

    return (
        <div>
            <EdSection title="Position and size">
                <div className="grid grid-cols-2 gap-2">
                    <NumField label="X" unit={unit} value={inUnits(mixed(s => s.x), pageW)} {...dims} min={0} max={pageW}
                        onCommit={v => onChange({ x: clamp01(v / pageW) })} />
                    <NumField label="Y" unit={unit} value={inUnits(mixed(s => s.y), pageH)} {...dims} min={0} max={pageH}
                        onCommit={v => onChange({ y: clamp01(v / pageH) })} />
                    <NumField label="W" unit={unit} value={inUnits(mixed(s => s.w), pageW)} {...dims} min={0} max={pageW}
                        onCommit={v => onChange({ w: clamp01(v / pageW) })} />
                    <NumField label="H" unit={unit} value={inUnits(mixed(s => s.h), pageH)} {...dims} min={0} max={pageH}
                        onCommit={v => onChange({ h: clamp01(v / pageH) })} />
                    <NumField label="↻" title="Rotation" unit="°" value={mixed(s => s.rotation || 0)} step={1} decimals={0} min={-180} max={180}
                        onCommit={v => onChange({ rotation: v })} />
                    {allPhoto && <select
                        value={mixed(s => s.aspectLock || "") ?? ""}
                        onChange={e => onChange({ aspectLock: e.target.value || null })}
                        aria-label="Aspect ratio"
                        className={selCls}
                    >
                        <option value="">Free ratio</option>
                        <option value="3x2">3 × 2</option>
                        <option value="2x3">2 × 3</option>
                        <option value="1x1">1 × 1</option>
                    </select>}
                </div>
                <p className="text-xs text-slate-400 dark:text-slate-500">Arrow keys in a field step it; Shift for 10×.</p>
            </EdSection>

            {selected.length >= 2 && (
                <EdSection title="Align">
                    <div className="flex items-center gap-0.5">
                        {alignBtn("left", "Align left edges", <><path d="M2 2v12" /><rect x="3.5" y="4" width="5" height="3" rx="0.8" /><rect x="3.5" y="9" width="9" height="3" rx="0.8" /></>)}
                        {alignBtn("cx", "Centre on a vertical axis", <><path d="M8 2v12" /><rect x="4.5" y="4" width="7" height="3" rx="0.8" /><rect x="2.5" y="9" width="11" height="3" rx="0.8" /></>)}
                        {alignBtn("right", "Align right edges", <><path d="M14 2v12" /><rect x="7.5" y="4" width="5" height="3" rx="0.8" /><rect x="3.5" y="9" width="9" height="3" rx="0.8" /></>)}
                        <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
                        {alignBtn("top", "Align top edges", <><path d="M2 2h12" /><rect x="4" y="3.5" width="3" height="5" rx="0.8" /><rect x="9" y="3.5" width="3" height="9" rx="0.8" /></>)}
                        {alignBtn("cy", "Centre on a horizontal axis", <><path d="M2 8h12" /><rect x="4" y="4.5" width="3" height="7" rx="0.8" /><rect x="9" y="2.5" width="3" height="11" rx="0.8" /></>)}
                        {alignBtn("bottom", "Align bottom edges", <><path d="M2 14h12" /><rect x="4" y="7.5" width="3" height="5" rx="0.8" /><rect x="9" y="3.5" width="3" height="9" rx="0.8" /></>)}
                    </div>
                </EdSection>
            )}

            {allText && (
                <TextLayerFields
                    layer={selected[0]}
                    multiple={selected.length > 1}
                    mixed={mixed}
                    onChange={onChange}
                    fontOptions={fontOptions}
                    onAddFont={onAddFont}
                    spec={spec}
                    sliderField={sliderField}
                    colorField={colorField}
                    toggleField={toggleField}
                    selCls={selCls}
                    lbl={lbl}
                />
            )}

            {allImage && (
                <EdSection title="Image">
                    {selected.length === 1 && (
                        <label className={`${ED_BTN} w-full cursor-pointer`}>
                            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only"
                                onChange={(e) => { onReplaceImage?.(selected[0].id, e.target.files && e.target.files[0]); e.target.value = ""; }} />
                            Replace image
                        </label>
                    )}
                    {toggleField("Fit", mixed(s => s.fit || "contain"), v => onChange({ fit: v }),
                        [["contain", "Contain"], ["cover", "Cover"], ["fill", "Stretch"]])}
                    {sliderField("Opacity", mixed(s => s.opacity ?? 1), n => onChange({ opacity: clamp01(n) }), 0, 1, 0.05, dec)}
                </EdSection>
            )}

            {allPhoto && <>
            <EdSection title="Border and shape">
                {sliderField("Border", toPct(mixed(s => s.borderWidth || 0)), n => onChange({ borderWidth: clamp01(n / 100) }), 0, 10, 0.1, pct)}
                {colorField("Colour", mixed(s => s.borderColor || "#9ca3af"), v => onChange({ borderColor: v }), "#9ca3af")}
                {sliderField("Corner", toPct(mixed(s => s.cornerRadius || 0)), n => onChange({ cornerRadius: clamp01(n / 100) }), 0, 20, 0.1, pct)}
                {sliderField("Shadow", mixed(s => s.shadow || 0), n => onChange({ shadow: clamp01(n) }), 0, 1, 0.05, dec)}
            </EdSection>

            <EdSection title="Overlay">
                {colorField("Tint", mixed(s => { const c = s.overlayColor; return (c && /^#/.test(c)) ? c : "#000000"; }), v => onChange({ overlayColor: v }), "#000000")}
                {selectField("Blend", mixed(s => s.overlayBlend || "normal"), v => onChange({ overlayBlend: v }),
                    [["normal", "Normal"], ["multiply", "Multiply"], ["screen", "Screen"], ["overlay", "Overlay"], ["soft-light", "Soft light"], ["hard-light", "Hard light"]])}
                {sliderField("Opacity", mixed(s => s.overlayOpacity || 0), n => onChange({ overlayOpacity: clamp01(n) }), 0, 1, 0.05, dec)}
            </EdSection>

            <EdSection title="Tone and fit">
                {selectField("Tone", mixed(s => s.filter || "normal"), v => onChange({ filter: v }),
                    [["normal", "Normal"], ["bw", "B&W"], ["sepia", "Sepia"], ["vintage", "Vintage"],
                     ["warm", "Warm"], ["cool", "Cool"], ["vivid", "Vivid"], ["party", "Party"],
                     ["soft", "Soft"], ["dreamy", "Dreamy"], ["drama", "Drama"], ["film", "Film"]])}
                {toggleField("Fit", mixed(s => s.fit || "cover"), v => onChange({ fit: v }),
                    [["cover", "Cover"], ["contain", "Contain"]])}
            </EdSection>
            </>}

            <div className="px-4 py-4">
                <button type="button" onClick={onDelete} className={`${ED_BTN} w-full text-red-600 hover:border-red-200 hover:bg-red-50 dark:text-red-400 dark:hover:border-red-900 dark:hover:bg-red-950/40`}>
                    {selected.length > 1 ? `Delete ${selected.length} ${allPhoto ? "slots" : "items"}` : allText ? "Delete text" : allImage ? "Delete image" : "Delete slot"}
                    <kbd className="ml-auto font-sans text-xs text-slate-400">Del</kbd>
                </button>
            </div>
        </div>
    );
}

// A number typed in the field's unit. Commits on Enter or blur, reverts on
// Escape; arrow keys step it. An empty value means the selection disagrees.
function NumField({ label, title, value, unit, step, decimals, min, max, onCommit }) {
    const [draft, setDraft] = useState(null);
    const shown = draft ?? (value === "" || value == null ? "" : Number(value).toFixed(decimals));
    const commit = (text) => {
        setDraft(null);
        const n = parseFloat(String(text).replace(",", "."));
        if (!Number.isFinite(n)) return;
        onCommit(clamp(n, min, max));
    };
    return (
        <label className="flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:focus-within:bg-slate-900" title={title}>
            <span className="w-3 flex-shrink-0 text-xs font-medium text-slate-400" aria-hidden="true">{label}</span>
            <input
                inputMode="decimal"
                aria-label={`${title || label} in ${unit === "°" ? "degrees" : unit === "in" ? "inches" : "millimetres"}`}
                value={shown}
                placeholder={value === "" ? "Mixed" : ""}
                onChange={e => setDraft(e.target.value)}
                onFocus={e => e.target.select()}
                onBlur={e => { if (draft !== null) commit(e.target.value); }}
                onKeyDown={e => {
                    if (e.key === "Enter") { commit(e.currentTarget.value); e.currentTarget.blur(); }
                    else if (e.key === "Escape") { setDraft(null); e.currentTarget.blur(); }
                    else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && value !== "") {
                        e.preventDefault();
                        const d = (e.shiftKey ? step * 10 : step) * (e.key === "ArrowUp" ? 1 : -1);
                        setDraft(null);
                        onCommit(clamp(Number((Number(value) + d).toFixed(decimals)), min, max));
                    }
                }}
                className="w-full min-w-0 bg-transparent text-right text-sm tabular-nums text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
            />
            <span className="w-4 flex-shrink-0 text-xs text-slate-400">{unit}</span>
        </label>
    );
}

// Print rulers along the top and left of the work area. Ticks are drawn for
// the paper's real extent only, from its size, the zoom and the pan, so they
// line up with the page at any zoom. The label step grows as the page shrinks
// so numbers never run into each other.
function Rulers({ zoom, pan, unit, spec }) {
    const CSS_PX_PER_IN = 150; // the canvas is laid out at 150 px per inch
    const margin = 32;         // the canvas's m-8 offset inside the work area
    const pxPerUnit = unit === "mm" ? (CSS_PX_PER_IN * zoom) / 25.4 : CSS_PX_PER_IN * zoom;
    const steps = unit === "mm" ? [1, 2, 5, 10, 20, 25, 50] : [0.125, 0.25, 0.5, 1];
    const step = steps.find((st) => st * pxPerUnit >= 44) ?? steps[steps.length - 1];
    const toUnits = (inches) => (unit === "mm" ? inches * 25.4 : inches);
    const maxX = toUnits(spec.wIn);
    const maxY = toUnits(spec.hIn);
    const x0 = margin + pan.x;
    const y0 = margin + pan.y;

    const ticks = (max) => {
        const out = [];
        for (let v = 0; v <= max + 1e-6; v += step / 2) {
            out.push({ v, major: Math.abs(v / step - Math.round(v / step)) < 1e-6 });
        }
        return out;
    };

    return (
        <>
            <div className="pointer-events-none absolute left-0 right-0 top-0 z-10 h-6 select-none overflow-hidden border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                {ticks(maxX).map(({ v, major }) => (
                    <div key={v} className="absolute bottom-0" style={{ left: x0 + v * pxPerUnit }}>
                        <div className={`w-px ${major ? "h-2.5 bg-slate-400 dark:bg-slate-500" : "h-1.5 bg-slate-300 dark:bg-slate-600"}`} />
                        {major && (
                            <span className="absolute bottom-2.5 left-1 whitespace-nowrap text-[10px] tabular-nums leading-none text-slate-500 dark:text-slate-400">
                                {formatTick(v, unit)}
                            </span>
                        )}
                    </div>
                ))}
            </div>
            <div className="pointer-events-none absolute bottom-0 left-0 top-0 z-10 w-6 select-none overflow-hidden border-r border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                {ticks(maxY).map(({ v, major }) => (
                    <div key={v} className="absolute right-0" style={{ top: y0 + v * pxPerUnit }}>
                        <div className={`h-px ${major ? "w-2.5 bg-slate-400 dark:bg-slate-500" : "w-1.5 bg-slate-300 dark:bg-slate-600"}`} />
                        {major && (
                            <span className="absolute right-0.5 top-0.5 whitespace-nowrap text-[9px] tabular-nums leading-none text-slate-500 dark:text-slate-400">
                                {formatTick(v, unit)}
                            </span>
                        )}
                    </div>
                ))}
            </div>
            {/* The corner where the rulers meet */}
            <div className="pointer-events-none absolute left-0 top-0 z-20 h-6 w-6 border-b border-r border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900" />
        </>
    );
}

function formatTick(v, unit) {
    return unit === "mm" ? Math.round(v) : String(Math.round(v * 100) / 100);
}

function Grid({ step = 0.02 }) {
    // Number of interval lines (excluding the outer border)
    // Clamp to avoid excessive DOM nodes at very fine steps.
    const count = Math.max(1, Math.min(200, Math.floor(1 / step)));

    // We draw lines at i * step for i=1..count-1 (skip 0 and 1 which are canvas edges).
    const positions = Array.from({ length: count - 1 }, (_, i) => (i + 1) * step * 100);

    return (
        <div className="absolute inset-0 pointer-events-none">
            {/* Vertical lines */}
            {positions.map((p, i) => (
                <div
                    key={"v" + i}
                    className="absolute top-0 bottom-0 border-l border-black/5"
                    style={{ left: `${p}%` }}
                />
            ))}
            {/* Horizontal lines */}
            {positions.map((p, i) => (
                <div
                    key={"h" + i}
                    className="absolute left-0 right-0 border-t border-black/5"
                    style={{ top: `${p}%` }}
                />
            ))}
        </div>
    );
}
function CanvasMargins({ safeUx, safeUy, trimUx, trimUy }) {
    // Draw inner rectangles for trim and safe zones
    return (
        <div className="absolute inset-0 pointer-events-none">
            {/* Trim */}
            {trimUx > 0 || trimUy > 0 ? (
                <div
                    className="absolute border border-yellow-400/70"
                    style={{
                        left: `${trimUx * 100}%`,
                        top: `${trimUy * 100}%`,
                        width: `${(1 - trimUx * 2) * 100}%`,
                        height: `${(1 - trimUy * 2) * 100}%`,
                    }}
                />
            ) : null}
            {/* Safe */}
            {safeUx > 0 || safeUy > 0 ? (
                <div
                    className="absolute border border-green-500/70"
                    style={{
                        left: `${safeUx * 100}%`,
                        top: `${safeUy * 100}%`,
                        width: `${(1 - safeUx * 2) * 100}%`,
                        height: `${(1 - safeUy * 2) * 100}%`,
                    }}
                />
            ) : null}
        </div>
    );
}

function GuideX({ value }) {
    return <div className="absolute top-0 bottom-0 border-r border-red-400" style={{ left: `calc(${value * 100}% )` }} />;
}
function GuideY({ value }) {
    return <div className="absolute left-0 right-0 border-b border-red-400" style={{ top: `calc(${value * 100}% )` }} />;
}

/** ---------- Utilities ---------- */
/** The editor's working list: the photo slots, then the design layers above them. */
function seedSlots(slots, design) {
    const photos = (Array.isArray(slots) ? slots : []).filter(isPhotoSlot);
    const layers = Array.isArray(design?.layers) ? design.layers.filter(isDesignLayer) : [];
    return [...photos, ...layers.map(l => ({ ...l }))];
}

/** A design layer as stored: geometry made safe, editor-only fields dropped. */
function validateLayerForSave(layer) {
    // eslint-disable-next-line no-unused-vars
    const { slotNumber, sourceSlotId, ...rest } = layer || {};
    return {
        ...rest,
        x: clamp01(Number.isFinite(layer?.x) ? layer.x : 0),
        y: clamp01(Number.isFinite(layer?.y) ? layer.y : 0),
        w: clamp01(Number.isFinite(layer?.w) ? layer.w : 0.2),
        h: clamp01(Number.isFinite(layer?.h) ? layer.h : 0.1),
        rotation: Number.isFinite(layer?.rotation) ? layer.rotation : 0,
        opacity: clamp01(Number.isFinite(layer?.opacity) ? layer.opacity : 1),
    };
}

/**
 * A text layer drawn with the same code that prepares it for printing, so the
 * editor shows exactly what will print (wrapping, spacing and all).
 */
function DesignTextCanvas({ layer, boxW, boxH, pageH, zoom = 1 }) {
    const ref = useRef(null);
    const [fontTick, setFontTick] = useState(0);
    const [spill, setSpill] = useState({ x: 0, y: 0 });
    useEffect(() => {
        let alive = true;
        loadDesignFont(layer.fontFamily || "Inter").then(() => { if (alive) setFontTick(t => t + 1); });
        return () => { alive = false; };
    }, [layer.fontFamily]);
    useEffect(() => {
        const c = ref.current;
        if (!c) return;
        const ratio = Math.min(4, Math.max(1, (window.devicePixelRatio || 1) * (zoom || 1)));
        const ctx = c.getContext("2d");
        // The canvas reaches past the box by however far the text does, so the
        // editor shows every line the print will carry.
        const over = textOverflow(ctx, layer, boxW, boxH, pageH);
        if (over.x !== spill.x || over.y !== spill.y) setSpill(over);
        c.width = Math.max(1, Math.round((boxW + over.x * 2) * ratio));
        c.height = Math.max(1, Math.round((boxH + over.y * 2) * ratio));
        ctx.setTransform(ratio, 0, 0, ratio, over.x * ratio, over.y * ratio);
        ctx.clearRect(-over.x, -over.y, boxW + over.x * 2, boxH + over.y * 2);
        drawTextLayer(ctx, layer, boxW, boxH, pageH);
    }, [layer, boxW, boxH, pageH, zoom, fontTick, spill.x, spill.y]);
    return (
        <canvas
            ref={ref}
            aria-hidden="true"
            style={{ position: "absolute", left: -spill.x, top: -spill.y, width: boxW + spill.x * 2, height: boxH + spill.y * 2 }}
        />
    );
}

/** Text settings: wording, font (with any Google font), size, style, colour. */
function TextLayerFields({ layer, multiple, mixed, onChange, fontOptions, onAddFont, spec, sliderField, colorField, toggleField, selCls, lbl }) {
    const [adding, setAdding] = useState(false);
    const [fontInput, setFontInput] = useState("");
    const [fontMsg, setFontMsg] = useState("");
    const [busy, setBusy] = useState(false);
    // Size is shown in points: a fraction of the page height, in a 72-pt inch.
    const ptPerRel = spec.hIn * 72;
    const family = mixed(s => s.fontFamily || "Inter");
    const submitFont = async () => {
        setBusy(true);
        setFontMsg("");
        const res = await onAddFont?.(fontInput);
        setBusy(false);
        if (res?.ok) {
            onChange({ fontFamily: res.name });
            setFontInput("");
            setAdding(false);
        } else {
            setFontMsg(res?.reason || "That font couldn't be added.");
        }
    };
    return (
        <EdSection title="Text">
            {!multiple && (
                <textarea
                    value={layer.text ?? ""}
                    onChange={e => onChange({ text: e.target.value })}
                    rows={3}
                    aria-label="Text"
                    className="w-full resize-y rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
            )}
            <label className="flex items-center gap-2">
                <span className={lbl}>Font</span>
                <select
                    value={family || ""}
                    onChange={e => {
                        if (e.target.value === "__add__") { setAdding(true); return; }
                        onChange({ fontFamily: e.target.value });
                    }}
                    className={selCls}
                    style={{ fontFamily: family ? `"${family}", sans-serif` : undefined }}
                >
                    {family === "" && <option value="">Mixed</option>}
                    {fontOptions.map(f => <option key={f} value={f} style={{ fontFamily: `"${f}", sans-serif` }}>{f}</option>)}
                    {family && !fontOptions.includes(family) && <option value={family}>{family}</option>}
                    <option value="__add__">Add a Google font…</option>
                </select>
            </label>
            {adding && (
                <div className="space-y-1.5 rounded-md border border-slate-200 p-2 dark:border-slate-700">
                    <label className="block text-xs text-slate-500 dark:text-slate-400" htmlFor="googleFontName">
                        Any font from fonts.google.com, typed as it appears there.
                    </label>
                    <div className="flex gap-1.5">
                        <input
                            id="googleFontName"
                            value={fontInput}
                            onChange={e => setFontInput(e.target.value)}
                            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); submitFont(); } if (e.key === "Escape") setAdding(false); }}
                            placeholder="e.g. Allura"
                            className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900"
                        />
                        <button type="button" onClick={submitFont} disabled={busy || !fontInput.trim()} className={ED_BTN}>{busy ? "Checking…" : "Add"}</button>
                        <button type="button" onClick={() => { setAdding(false); setFontMsg(""); }} className={ED_BTN_QUIET}>Cancel</button>
                    </div>
                    {fontMsg && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{fontMsg}</p>}
                </div>
            )}
            {sliderField("Size", mixed(s => Math.round((s.fontSizeRel ?? 0.05) * ptPerRel)), n => onChange({ fontSizeRel: n / ptPerRel }), 4, 160, 1, v => `${v} pt`)}
            {toggleField("Weight", mixed(s => (Number(s.fontWeight) >= 600 ? "bold" : "regular")), v => onChange({ fontWeight: v === "bold" ? 700 : 400 }),
                [["regular", "Regular"], ["bold", "Bold"]])}
            {toggleField("Style", mixed(s => (s.italic ? "italic" : "normal")), v => onChange({ italic: v === "italic" }),
                [["normal", "Upright"], ["italic", "Italic"]])}
            {toggleField("Align", mixed(s => s.align || "center"), v => onChange({ align: v }),
                [["left", "Left"], ["center", "Centre"], ["right", "Right"]])}
            {colorField("Colour", mixed(s => s.color || "#111827"), v => onChange({ color: v }), "#111827")}
            {sliderField("Spacing", mixed(s => Math.round((s.letterSpacingRel || 0) * ptPerRel * 10) / 10), n => onChange({ letterSpacingRel: n / ptPerRel }), 0, 20, 0.5, v => `${v} pt`)}
            {sliderField("Lines", mixed(s => s.lineHeight ?? 1.2), n => onChange({ lineHeight: n }), 0.8, 2, 0.05, v => (typeof v === "number" ? v.toFixed(2) : v))}
            {sliderField("Opacity", mixed(s => s.opacity ?? 1), n => onChange({ opacity: clamp01(n) }), 0, 1, 0.05, v => (typeof v === "number" ? v.toFixed(2) : v))}
        </EdSection>
    );
}

function ensureSlotNumbers(slots) {
    // First pass: number primary (non-clone) photo slots sequentially. Design
    // layers (text, images) have no number: they are not filled with photos.
    let count = 0;
    const idToNumber = {};
    const withPrimary = slots.map(s => {
        if (isDesignLayer(s)) return s;
        if (!s.sourceSlotId) {
            count++;
            idToNumber[s.id] = count;
            return { ...s, slotNumber: count };
        }
        return s;
    });
    // Second pass: give clone slots the same slotNumber as their source
    return withPrimary.map(s => {
        if (isDesignLayer(s) || !s.sourceSlotId) return s;
        return { ...s, slotNumber: idToNumber[s.sourceSlotId] ?? 0 };
    });
}

function validateSlotForSave(slot) {
    return {
        ...slot,
        x: clamp01(Number.isFinite(slot?.x) ? slot.x : 0),
        y: clamp01(Number.isFinite(slot?.y) ? slot.y : 0),
        w: clamp01(Number.isFinite(slot?.w) ? slot.w : 0.2),
        h: clamp01(Number.isFinite(slot?.h) ? slot.h : 0.2),
        rotation: Number.isFinite(slot?.rotation) ? slot.rotation : 0,
        borderWidth: clamp01(Number.isFinite(slot?.borderWidth) ? slot.borderWidth : 0.005),
        cornerRadius: clamp01(Number.isFinite(slot?.cornerRadius) ? slot.cornerRadius : 0.01),
        shadow: clamp01(Number.isFinite(slot?.shadow) ? slot.shadow : 0),
        overlayOpacity: clamp01(Number.isFinite(slot?.overlayOpacity) ? slot.overlayOpacity : 0),
    };
}

function handleThumbFile(file, setThumbnail, setError) {
    if (!file) return;

    if (!VALID_THUMB_TYPES.includes(file.type)) {
        setError?.("Unsupported thumbnail file type. Please use PNG, JPG, WEBP, or GIF.");
        return;
    }

    if (file.size > MAX_THUMBNAIL_SIZE_MB * 1024 * 1024) {
        setError?.(`Thumbnail is too large. Maximum size is ${MAX_THUMBNAIL_SIZE_MB}MB.`);
        return;
    }

    const reader = new FileReader();
    reader.onload = () => {
        setError?.("");
        setThumbnail(String(reader.result));
    };
    reader.onerror = () => {
        setError?.("Failed to read thumbnail file. Please try a different image.");
    };
    reader.readAsDataURL(file);
}
function toFilterCss(key) {
    switch (key) {
        case "bw":      return "grayscale(1) contrast(1.15)";
        case "sepia":   return "sepia(1) contrast(1.1)";
        case "vintage": return "sepia(0.35) contrast(1.1) saturate(0.75)";
        case "warm":    return "brightness(1.05) hue-rotate(15deg) saturate(1.15)";
        case "cool":    return "brightness(1.02) hue-rotate(-20deg) saturate(1.1) contrast(1.05)";
        case "vivid":   return "brightness(1.1) contrast(1.1) saturate(1.4)";
        case "party":   return "brightness(1.15) contrast(1.15) saturate(1.5)";
        case "soft":    return "brightness(1.25) contrast(0.88) saturate(0.8)";
        case "dreamy":  return "brightness(1.15) contrast(0.9) saturate(0.75) hue-rotate(5deg)";
        case "drama":   return "brightness(0.88) contrast(1.4) saturate(1.15)";
        case "film":    return "contrast(1.1) saturate(0.85) hue-rotate(-5deg)";
        default:        return "none";
    }
}

/** ---------- Preset generator (unchanged) ---------- */
function applyPreset(c, r) {
    // This function is replaced at call site above
    // but we can keep a local version if needed
}