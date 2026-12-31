import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, MenuButton, MenuItem, MenuItems, MenuSeparator } from "@headlessui/react";
import PageHero from "../dashboard/PageHero";
import BoothDisplayPreview, { useLivePreviewDisplay } from "./BoothDisplayPreview";
import {
  BTN_PRIMARY, BTN_GHOST, BTN_SM, BTN_SM_PRIMARY, BTN_SM_QUIET, BTN_ICON, INPUT_SM,
  MENU_PANEL, MENU_ITEM, FOCUS_VISIBLE, SECTION_TITLE,
} from "../dashboard/tokens";

// Events: find an event, check it is ready, launch it. A searchable table with
// the selected event's welcome screen and readiness beside it (below 1200px the
// detail opens over the table). Every action calls back into AdminDashboard,
// which owns the data and the behaviour; this file only arranges it.

const pad2 = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const isDayKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const keyToDate = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };

// Latest session day, so events without a date still sort into Upcoming/Past.
function lastSessionKey(ev) {
  let best = null;
  for (const s of ev.sessions ?? []) {
    const t = Date.parse(s?.createdAt);
    if (Number.isFinite(t) && (best == null || t > best)) best = t;
  }
  return best == null ? null : dayKey(new Date(best));
}

// An event with a date is upcoming from that day on. Without one, it is past
// once it has sessions and none of them were today or later.
function timingOf(ev, today) {
  if (isDayKey(ev.date)) return { date: ev.date, upcoming: ev.date >= today };
  const last = lastSessionKey(ev);
  return { date: null, upcoming: !last || last >= today, last };
}

function formatDay(key, long = false) {
  const d = keyToDate(key);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  if (long) return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: sameYear ? undefined : "numeric" });
  // Short form fits the Date column: the weekday this year, the year otherwise.
  return d.toLocaleDateString(undefined, sameYear
    ? { weekday: "short", day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" });
}

const mediaUrl = (v) => (typeof v === "string" ? v : v?.url) || null;
const isVideo = (a, url) => String(a?.backgroundMediaMime || "").startsWith("video") || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url || "");

// The event's own welcome screen in miniature: background, logo, booth name and
// start button, from its saved appearance.
function WelcomePreview({ appearance, compact = false }) {
  const a = appearance || {};
  const bg = a.bgColor || "#ffffff";
  const camera = a.backgroundType === "camera";
  const media = camera ? null : mediaUrl(a.backgroundMediaPath);
  const logo = mediaUrl(a.logoPath);
  const video = media && isVideo(a, media);

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: camera ? "#0f172a" : bg }} aria-hidden="true">
      {media && !video && <img src={media} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
      {media && video && <video src={media} muted playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" />}
      {!compact && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
          {logo && <img src={logo} alt="" className="max-h-[28%] max-w-[45%] object-contain" />}
          {a.boothName && (
            <div className="max-w-full truncate text-sm font-semibold" style={{ color: camera ? "#fff" : (a.headerFontColor || "#111827"), fontFamily: a.headerFont }}>
              {a.boothName}
            </div>
          )}
          {!a.startButtonHidden && (
            <span className="rounded-md px-3 py-1 text-xs font-semibold" style={{ background: a.buttonBgColor || "#2563eb", color: a.buttonFontColor || "#fff", fontFamily: a.buttonFont }}>
              {a.startButtonText || "Tap to Start"}
            </span>
          )}
          {camera && <span className="text-[11px] text-white/70">Live camera background</span>}
        </div>
      )}
    </div>
  );
}

const Dot = ({ tone }) => (
  <span
    className={`h-2 w-2 flex-shrink-0 rounded-full ${tone === "ok" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-slate-300 dark:bg-slate-600"}`}
    aria-hidden="true"
  />
);

const Icon = ({ d, className = "h-4 w-4" }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d={d} />
  </svg>
);
const ICONS = {
  search: "M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  reload: "M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15",
  close: "M6 18L18 6M6 6l12 12",
  plus: "M12 5v14M5 12h14",
};

function EventMenu({ ev, galleryEnabled, onOpen, onStart, onDuplicate, onGalleryBranding, onGalleryQr, onDelete }) {
  const stop = (e) => e.stopPropagation();
  return (
    <div onClick={stop} onDoubleClick={stop} onKeyDown={stop}>
      <Menu as="div" className="relative">
        <MenuButton className={BTN_ICON} aria-label={`Actions for ${ev.name || "Untitled event"}`} title="Actions">
          <Icon d={ICONS.more} className="h-5 w-5" />
        </MenuButton>
        <MenuItems className={`absolute right-0 top-full mt-1 ${MENU_PANEL}`}>
          <MenuItem>
            <button type="button" className={MENU_ITEM} onClick={() => onOpen(ev)}>
              Open workspace <kbd className="font-sans text-xs text-slate-400">Enter</kbd>
            </button>
          </MenuItem>
          <MenuItem>
            <button type="button" className={MENU_ITEM} onClick={() => onStart(ev)}>Start booth</button>
          </MenuItem>
          <MenuItem>
            <button type="button" className={MENU_ITEM} onClick={() => onDuplicate(ev)}>Duplicate as new event</button>
          </MenuItem>
          <MenuSeparator className="my-1 h-px bg-slate-200 dark:bg-slate-700" />
          <MenuItem disabled={!galleryEnabled}>
            <button type="button" className={MENU_ITEM} onClick={() => onGalleryBranding(ev)}>
              <span className="whitespace-nowrap">Gallery branding</span>
              {!galleryEnabled && <span className="whitespace-nowrap text-xs text-slate-400">Gallery plan</span>}
            </button>
          </MenuItem>
          <MenuItem disabled={!galleryEnabled}>
            <button type="button" className={MENU_ITEM} onClick={() => onGalleryQr(ev)}>
              <span className="whitespace-nowrap">Gallery QR code</span>
              {!galleryEnabled && <span className="whitespace-nowrap text-xs text-slate-400">Gallery plan</span>}
            </button>
          </MenuItem>
          <MenuSeparator className="my-1 h-px bg-slate-200 dark:bg-slate-700" />
          <MenuItem>
            <button type="button" className={`${MENU_ITEM} !text-red-600 dark:!text-red-400`} onClick={() => onDelete(ev)}>Delete event…</button>
          </MenuItem>
        </MenuItems>
      </Menu>
    </div>
  );
}

function EventDetail({ ev, info, today, galleryEnabled, fmtAmt, onOpen, onStart, onSetDate, onGalleryBranding, onGalleryQr, onClose }) {
  const [previewDisplay] = useLivePreviewDisplay();
  const nTemplates = ev.appliedTemplates?.length ?? 0;
  const nFrames = ev.appliedFrames?.length ?? 0;
  const nTones = ev.appliedTones?.length ?? 0;
  const timing = timingOf(ev, today);
  const business = info.mode === "business";
  const gross = info.price > 0 ? fmtAmt(info.total * info.price, info.currency) : "—";

  const checks = [
    { label: "Templates", value: nTemplates || "None", tone: nTemplates ? "ok" : "warn", hint: nTemplates ? null : "Apply one to start the booth" },
    { label: "Frames", value: nFrames || "None", tone: nFrames ? "ok" : "none" },
    // With none turned on, the booth offers every built-in tone.
    { label: "Tones", value: nTones || "All built-in", tone: nTones ? "ok" : "none" },
    business
      ? { label: "Payment", value: info.paymentLabel || "Off", tone: info.paymentLabel ? "ok" : "warn", hint: info.paymentLabel ? null : "Guests won't be charged" }
      : { label: "Mode", value: "Rental, no payment", tone: "ok" },
    { label: "Shots per session", value: info.shots ?? "—", tone: info.shots == null || info.shots === "—" ? "none" : "ok" },
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      {/* The booth's real welcome screen, at the display size chosen on
          Appearance → Live Preview. */}
      <div className="relative border-b border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40">
        <BoothDisplayPreview
          display={previewDisplay}
          appearance={ev.appearance || {}}
          maxHeight={220}
          backdrop={ev.appearance?.backgroundType === "camera" ? (
            <div className="flex h-full w-full items-end justify-center bg-slate-800 pb-2 text-[11px] text-white/70">Live camera background</div>
          ) : null}
        />
        {onClose && (
          <button type="button" onClick={onClose} className={`absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-md bg-white/90 text-slate-600 shadow-sm hover:bg-white ${FOCUS_VISIBLE}`} aria-label="Close details">
            <Icon d={ICONS.close} />
          </button>
        )}
      </div>

      <div className="space-y-4 p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{ev.name || "Untitled event"}</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {timing.date ? formatDay(timing.date, true) : "No date set"}
            {" · "}<span className="capitalize">{info.mode}</span>
            {business && info.price > 0 && <> · {fmtAmt(info.price, info.currency)} per session</>}
          </p>
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={() => onStart(ev)} className={`${BTN_PRIMARY} flex-1`}>
            <svg className="mr-1.5 h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            Start booth
          </button>
          <button type="button" onClick={() => onOpen(ev)} data-tour="open-editor" className={BTN_GHOST}>
            Open
          </button>
        </div>

        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="text-slate-600 dark:text-slate-300">Event date</span>
          <input
            type="date"
            value={timing.date || ""}
            onChange={(e) => onSetDate(ev, e.target.value)}
            className={`${INPUT_SM} w-[160px] tabular-nums`}
          />
        </label>

        <div>
          <h3 className={`${SECTION_TITLE} mb-2`}>Ready to run</h3>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
            {checks.map(({ label, value, tone, hint }) => (
              <li key={label} className="flex items-center gap-2.5 px-3 py-2 text-sm">
                <Dot tone={tone} />
                <span className="min-w-0 flex-1">
                  <span className="text-slate-700 dark:text-slate-300">{label}</span>
                  {hint && <span className="block text-xs text-amber-700 dark:text-amber-400">{hint}</span>}
                </span>
                <span className="font-medium tabular-nums text-slate-900 dark:text-slate-100">{value}</span>
              </li>
            ))}
          </ul>
        </div>

        <dl className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          {[["Today", info.today], ["Sessions", info.total], ["Gross", gross]].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-slate-500 dark:text-slate-400">{k}</dt>
              <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{v}</dd>
            </div>
          ))}
        </dl>

        {ev.notes && (
          <p className="whitespace-pre-line border-t border-slate-100 pt-4 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300">{ev.notes}</p>
        )}

        <div className="flex items-center gap-1 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
          <span className="mr-auto text-xs text-slate-500 dark:text-slate-400">Online gallery</span>
          <button type="button" disabled={!galleryEnabled} onClick={() => onGalleryBranding(ev)} className={BTN_SM_QUIET} title={galleryEnabled ? "Customize gallery branding for this event" : "Gallery subscription required"}>Branding</button>
          <button type="button" disabled={!galleryEnabled} onClick={() => onGalleryQr(ev)} className={BTN_SM_QUIET} title={galleryEnabled ? "View QR gallery for this event" : "Gallery subscription required"}>QR code</button>
        </div>
      </div>
    </div>
  );
}

function CreateEventPanel({ events, form, ready, onCreate, onCancel, canCancel }) {
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  const copyId = form.copyEnabled ? String(form.copyFromId || "") : "";

  return (
    <section id="create-event-section" className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900" aria-labelledby="create-event-title">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 id="create-event-title" className={SECTION_TITLE}>New event</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Name it now; set up the look and session after.</p>
        </div>
      </div>

      <form onSubmit={onCreate} className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr),160px,minmax(0,1fr)]">
        <label className="block text-sm md:col-span-2 xl:col-span-1">
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Event name</span>
          <input
            ref={inputRef}
            id="create-event-input"
            value={form.name}
            onChange={(e) => form.setName(e.target.value)}
            placeholder="e.g. Maria & John Wedding Booth"
            className={`${INPUT_SM} w-full`}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Date <span className="font-normal text-slate-400">optional</span></span>
          <input type="date" value={form.date} onChange={(e) => form.setDate(e.target.value)} className={`${INPUT_SM} w-full tabular-nums`} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Notes <span className="font-normal text-slate-400">optional</span></span>
          <input value={form.notes} onChange={(e) => form.setNotes(e.target.value)} placeholder="Venue, hours, contact" className={`${INPUT_SM} w-full`} />
        </label>

        <div className="flex flex-wrap items-center gap-1.5 md:col-span-2 xl:col-span-3">
          <span className="mr-1 text-xs text-slate-500 dark:text-slate-400">Suggestions</span>
          {["Birthday Booth", "Wedding Booth", "Corporate Booth", "Debut Booth", "School Event"].map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => form.setName(name)}
              className={`rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 ${FOCUS_VISIBLE}`}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 dark:border-slate-800 md:col-span-2 md:flex-row md:items-end md:justify-between xl:col-span-3">
          {events.length > 0 ? (
            <label className="block text-sm md:w-[360px]">
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Start from</span>
              <select value={copyId} onChange={(e) => form.setCopyFrom(e.target.value)} className={`${INPUT_SM} w-full`}>
                <option value="">Blank event</option>
                <optgroup label="Copy templates & frames from">
                  {events.map((ev) => (
                    <option key={ev.id} value={String(ev.id)}>
                      {ev.name || "Untitled event"} · {ev.appliedTemplates?.length ?? 0} templates, {ev.appliedFrames?.length ?? 0} frames
                    </option>
                  ))}
                </optgroup>
              </select>
              <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Copies templates, frames and tones. Branding and settings always start fresh.</span>
            </label>
          ) : <span />}
          <div className="flex items-center justify-end gap-2">
            {canCancel && <button type="button" onClick={onCancel} className={BTN_SM_QUIET}>Cancel</button>}
            <button type="submit" disabled={!ready || !form.name.trim()} className={BTN_SM_PRIMARY}>Create event</button>
          </div>
        </div>
      </form>
    </section>
  );
}

export default function EventsWorkspace({
  events,
  ready,
  wide,
  currentEventId,
  describe,
  fmtAmt,
  galleryEnabled,
  createForm,
  onCreate,
  forceCreateOpen = false,
  createSignal = 0,
  onOpen,
  onStart,
  onDelete,
  onGalleryBranding,
  onGalleryQr,
  onReload,
  onSetDate,
}) {
  const today = dayKey(new Date());
  const searchRef = useRef(null);
  const rowRefs = useRef({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(() => (events.some((ev) => timingOf(ev, today).upcoming) ? "upcoming" : "all"));
  const [sort, setSort] = useState("date");
  const [selectedId, setSelectedId] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const showCreate = createOpen || forceCreateOpen || events.length === 0;

  // Home's "New event" button asks for the form.
  useEffect(() => { if (createSignal) setCreateOpen(true); }, [createSignal]);

  // A new event is added to the front of the list: close the form and show it.
  const countRef = useRef(events.length);
  useEffect(() => {
    if (events.length > countRef.current && events[0]) {
      setCreateOpen(false);
      setQuery("");
      setFilter("all");
      setSelectedId(events[0].id);
    }
    countRef.current = events.length;
  }, [events]);

  // Ctrl+F searches the list.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const counts = useMemo(() => {
    let upcoming = 0;
    for (const ev of events) if (timingOf(ev, today).upcoming) upcoming += 1;
    return { upcoming, past: events.length - upcoming, all: events.length };
  }, [events, today]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = events
      .map((ev, index) => ({ ev, index, timing: timingOf(ev, today), info: describe(ev) }))
      .filter(({ timing }) => (filter === "all" || (filter === "upcoming") === timing.upcoming))
      .filter(({ ev }) => !q || `${ev.name || ""} ${ev.notes || ""}`.toLowerCase().includes(q));
    const asc = filter === "upcoming";
    const dateOf = (r) => r.timing.date || r.timing.last || null;
    list.sort((a, b) => {
      if (sort === "name") return (a.ev.name || "").localeCompare(b.ev.name || "");
      if (sort === "sessions") return b.info.total - a.info.total;
      const da = dateOf(a);
      const db = dateOf(b);
      if (da && db && da !== db) return asc ? (da < db ? -1 : 1) : (da < db ? 1 : -1);
      if (da && !db) return -1;
      if (!da && db) return 1;
      return a.index - b.index;
    });
    return list;
  }, [events, query, filter, sort, today, describe]);

  // Wide windows always show a selection; narrow ones only when asked.
  const selected = rows.find((r) => r.ev.id === selectedId) || (wide ? rows[0] : null);
  useEffect(() => { if (wide) setDrawerOpen(false); }, [wide]);

  const select = (ev, openDrawer = true) => {
    setSelectedId(ev.id);
    if (!wide && openDrawer) setDrawerOpen(true);
  };

  const duplicate = (ev) => {
    createForm.setName(`${ev.name || "Untitled event"} (copy)`);
    createForm.setDate("");
    createForm.setNotes(ev.notes || "");
    createForm.setCopyFrom(String(ev.id));
    setDrawerOpen(false);
    setCreateOpen(true);
  };

  const onRowKey = (e, i) => {
    const r = rows[i];
    if (e.key === "Enter") { e.preventDefault(); onOpen(r.ev); }
    else if (e.key === " ") { e.preventDefault(); select(r.ev); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = rows[i + (e.key === "ArrowDown" ? 1 : -1)];
      if (next) { setSelectedId(next.ev.id); rowRefs.current[next.ev.id]?.focus(); }
    }
  };

  const menuProps = { galleryEnabled, onOpen, onStart, onDuplicate: duplicate, onGalleryBranding, onGalleryQr, onDelete };
  const detailProps = { today, galleryEnabled, fmtAmt, onOpen, onStart, onSetDate, onGalleryBranding, onGalleryQr };
  const filters = [["upcoming", "Upcoming"], ["past", "Past"], ["all", "All"]];

  return (
    <div className="space-y-4">
      <PageHero title="Events" description="Each event holds the branding, templates and session settings for one booking.">
        {!showCreate && (
          <button type="button" onClick={() => setCreateOpen(true)} className={BTN_PRIMARY}>
            <Icon d={ICONS.plus} className="-ml-1 mr-1.5 h-4 w-4" />
            New event
          </button>
        )}
      </PageHero>

      {showCreate && (
        <CreateEventPanel
          events={events}
          form={createForm}
          ready={ready}
          onCreate={onCreate}
          onCancel={() => setCreateOpen(false)}
          canCancel={events.length > 0 && !forceCreateOpen}
        />
      )}

      {events.length > 0 && (
        <div className={`grid items-start gap-4 ${wide ? "grid-cols-[minmax(0,1fr),360px]" : "grid-cols-1"}`}>
          <div id="event-library" className="min-w-0">
            {/* Toolbar */}
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <label className="relative block min-w-[180px] max-w-[280px] flex-1">
                <span className="sr-only">Search events</span>
                <Icon d={ICONS.search} className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search events"
                  className={`${INPUT_SM} w-full pl-8 pr-14`}
                />
                <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-slate-200 px-1 font-sans text-[11px] text-slate-400 dark:border-slate-700">Ctrl F</kbd>
              </label>

              <div className="inline-flex h-8 rounded-md border border-slate-300 bg-white p-0.5 dark:border-slate-600 dark:bg-slate-900" role="radiogroup" aria-label="Show">
                {filters.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={filter === id}
                    onClick={() => setFilter(id)}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 text-sm transition-colors ${FOCUS_VISIBLE} ${filter === id
                      ? "bg-slate-100 font-semibold text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                      : "font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"}`}
                  >
                    {label}
                    <span className="text-xs tabular-nums text-slate-400">{counts[id]}</span>
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
                Sort
                <select value={sort} onChange={(e) => setSort(e.target.value)} className={`${INPUT_SM} pr-7`}>
                  <option value="date">Date</option>
                  <option value="name">Name</option>
                  <option value="sessions">Sessions</option>
                </select>
              </label>

              <button type="button" onClick={onReload} className={`${BTN_ICON} ml-auto`} title="Reload events" aria-label="Reload events">
                <Icon d={ICONS.reload} />
              </button>
            </div>

            {/* Table */}
            <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
              <table className="w-full table-fixed text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    <th scope="col" className="py-2.5 pl-4 pr-3 font-medium">Event</th>
                    <th scope="col" className="w-[120px] px-3 py-2.5 font-medium">Date</th>
                    <th scope="col" className="hidden w-[152px] px-3 py-2.5 font-medium md:table-cell">Status</th>
                    <th scope="col" className="w-[84px] px-3 py-2.5 text-right font-medium">Sessions</th>
                    <th scope="col" className="hidden w-[116px] px-3 py-2.5 text-right font-medium min-[1440px]:table-cell">Gross</th>
                    <th scope="col" className="w-[48px] py-2.5 pr-2"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map(({ ev, timing, info }, i) => {
                    const isSel = selected?.ev.id === ev.id;
                    const isOpen = currentEventId === ev.id;
                    const nTemplates = ev.appliedTemplates?.length ?? 0;
                    return (
                      <tr
                        key={ev.id}
                        ref={(el) => { rowRefs.current[ev.id] = el; }}
                        tabIndex={0}
                        aria-current={isSel ? "true" : undefined}
                        onClick={() => select(ev)}
                        onDoubleClick={() => onOpen(ev)}
                        onKeyDown={(e) => onRowKey(e, i)}
                        className={`group h-14 cursor-default outline-none transition-colors focus-visible:bg-blue-50/60 dark:focus-visible:bg-blue-500/10 ${isSel ? "bg-blue-50 dark:bg-blue-500/10" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}
                      >
                        <td className="py-2 pl-4 pr-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="h-8 w-12 flex-shrink-0 overflow-hidden rounded border border-slate-200 dark:border-slate-700">
                              <WelcomePreview appearance={ev.appearance} compact />
                            </span>
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5">
                                {isOpen && <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-emerald-500" title="Open in the workspace" />}
                                <span className="truncate font-medium text-slate-900 dark:text-slate-100">{ev.name || "Untitled event"}</span>
                              </span>
                              <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                                <span className="capitalize">{info.mode}</span> · {nTemplates} template{nTemplates !== 1 ? "s" : ""}
                              </span>
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-600 dark:text-slate-300">
                          {timing.date ? formatDay(timing.date) : <span className="text-slate-400">No date</span>}
                        </td>
                        <td className="hidden px-3 py-2 md:table-cell">
                          <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300">
                            <Dot tone={nTemplates ? "ok" : "warn"} />
                            {nTemplates ? "Ready" : "Needs a template"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">{info.total}</td>
                        <td className="hidden px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300 min-[1440px]:table-cell">
                          {info.price > 0 ? fmtAmt(info.total * info.price, info.currency) : "—"}
                        </td>
                        <td className="py-2 pr-2 text-right">
                          <EventMenu ev={ev} {...menuProps} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length === 0 && (
                <div className="px-6 py-12 text-center">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {query ? `No events match "${query}"` : filter === "upcoming" ? "No upcoming events" : "No past events"}
                  </div>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {query ? "Try another name, or search all events." : "Events with a date from today on, or not used yet, count as upcoming."}
                  </p>
                  <button type="button" onClick={() => { setQuery(""); setFilter("all"); }} className={`${BTN_SM} mt-4`}>Show all events</button>
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Double-click or press Enter to open an event. {rows.length} of {events.length} shown.
            </p>
          </div>

          {/* Detail: beside the table when there is room */}
          {wide && selected && (
            <aside className="sticky top-6" aria-label="Event details">
              <EventDetail ev={selected.ev} info={selected.info} {...detailProps} />
            </aside>
          )}
        </div>
      )}

      {/* Detail: over the table on narrow windows. Portalled to the dashboard
          root (which carries the theme) so page spacing can't offset it. */}
      {!wide && drawerOpen && selected && createPortal(
        <>
          <div className="fixed inset-0 z-30 bg-slate-900/20" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <aside
            className="fixed inset-y-0 right-0 z-40 w-[min(380px,100%)] overflow-y-auto border-l border-slate-200 bg-slate-50 p-4 shadow-xl dark:border-slate-700 dark:bg-slate-950"
            aria-label="Event details"
            onKeyDown={(e) => { if (e.key === "Escape") setDrawerOpen(false); }}
          >
            <EventDetail ev={selected.ev} info={selected.info} {...detailProps} onClose={() => setDrawerOpen(false)} />
          </aside>
        </>,
        document.querySelector(".photuna-dash") || document.body
      )}
    </div>
  );
}
