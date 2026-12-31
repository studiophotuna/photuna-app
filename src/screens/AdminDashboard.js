// src/pages/AdminDashboard.jsx
// NOTE: Kept ALL original logic/handlers. Only adjusted layout & tokens to match the screenshot.
// Look for // UPDATED: comments for changes.

import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import QRCodeSVG from "react-qr-code";
import QRCodeLib from "qrcode";
import { DEFAULT_TEMPLATES, DEFAULT_FRAMES } from "../data/defaultTemplates";
import {
  SIGNATURE_DESIGNS,
  hasSignatureAccess,
  signatureTemplateId,
  signatureFrameId,
  signatureFrames,
  isSignatureId,
  buildSignatureTemplate,
  buildSignatureFrame,
  downloadSignatureOverlay,
} from "../lib/signatureCollection";
import { loadStickerCatalog, downloadStickerPack } from "../lib/stickerPacks";
import { supabase } from "../services/supabase.js";
import { useNavigate } from "react-router-dom";
import { useLicense } from "../context/LicenseContext";
import AccountMenu from "../components/navigation/AccountMenu";
import WebFont from "webfontloader";
import PlanCards from "../components/subscription/PlanCards";
import { useAuth } from "../context/AuthContext";
import * as licensingApi from "../services/licensingApi";
import { getDeviceIdentity, deviceTypeLabel, deviceDisplayName, takesSeat, isNativeApp } from "../platform/deviceIdentity";
import { openCameraStream } from "../utils/camera";
import WebhooksSettings from "../components/settings/WebhooksSettings";
import CashAcceptorSettings from "../components/settings/CashAcceptorSettings";
import PrintsLeftSettings from "../components/settings/PrintsLeftSettings";
import { getPrintsLeft, printerFigure, printsLeftAvailable } from "../services/printsLeft";
import { isPulseAcceptorReady, getCashAcceptorConfig } from "../services/cashAcceptor";
import { buildReceiptHtml, loadLogoDataUrl, formatReceiptMoney, formatReceiptDate } from "../lib/receiptDocument";
import SubscriptionSummary from "../components/subscription/SubscriptionSummary";
import { createPortal } from "react-dom";
import lazyWithRetry, { whenIdle } from "../utils/lazyWithRetry";
import { initSettingsSync, pullSettings, pushSettings, pushSettingsNow, recordSettingsDeletion, onSettingsSynced } from "../services/settingsSync.js";
import useUsbLiveView from "../hooks/useUsbLiveView";
import { isUsbLiveViewSupported, pauseUsbLiveView } from "../services/usbLiveView";
import AnalyticsDashboard from "../components/AnalyticsDashboard";
import DashboardSkeleton, {
  DASHBOARD_THEME_KEY,
  SIDEBAR_COLLAPSED_KEY,
  readSidebarCollapsed,
} from "../components/dashboard/DashboardSkeleton";
import OnboardingTour from "../components/OnboardingTour";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import GuestInsightsPanel from "../components/dashboard/GuestInsightsPanel";
import BoothReadyChecklist from "../components/BoothReadyChecklist";
import { getOperatorPinHash, hashOperatorPin, isValidOperatorPin } from "../utils/operatorPin";
import EventsWorkspace from "../components/events/EventsWorkspace";
import GuestFlowPanel from "../components/events/GuestFlowPanel";
import { sanitizeGuestFlow, GUEST_STEP_LABELS } from "../utils/guestFlow";
import PageHero from "../components/dashboard/PageHero";
import {
  GATEWAY_SUPPORTED_CURRENCIES, CURRENCY_GROUPS, gatewaySupportsCurrency, gatewayName,
  paymentSetupProblem, eventPaymentProblem,
} from "../lib/gatewayCurrencies";
import {
  SHOW_BACKUP_SUBSCRIPTION_GATEWAYS, PADDLE_PRICES, LEGACY_PHP_PRICES,
  PADDLE_CUSTOMER_PORTAL_URL, paddleCheckoutUrl, isPaddleLicense, openInBrowser,
} from "../lib/subscriptionCheckout";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import {
  ACCENT_COLOR, SURFACE_BG, SURFACE_BORDER, FOCUS_VISIBLE, SECTION_TITLE,
  BTN_PRIMARY, BTN_SECONDARY, BTN_GHOST, MENU_PANEL, MENU_ITEM,
} from "../components/dashboard/tokens";
import {
  DEFAULT_GUEST_EXPERIENCE,
  sanitizeGuestExperience,
  newSurveyQuestion,
  SURVEY_QUESTION_TYPES,
  MAX_SURVEY_QUESTIONS,
  MAX_CHOICE_OPTIONS,
  MAX_DISCLAIMER_CHARS,
  askableQuestions,
} from "../utils/guestExperience";
import {
  ADJUSTMENT_LIMITS,
  MAX_CUBE_FILE_BYTES,
  adjustmentsToCss,
  bakeLut,
  decodeLut,
  encodeLut,
  normalizeAdjustments,
  parseCubeLut,
  renderLutPreview,
  toneToCustomSpec,
} from "../utils/toneSpec";

const native =
  typeof window !== "undefined"
    ? window.api || window.electron || null
    : null;

// True when running inside the Capacitor iOS app (iPad). window.Capacitor is
// injected by the Capacitor runtime and is absent in Electron.
// Whether this really is the iOS/Android build. window.Capacitor exists in
// every build that bundles @capacitor/core, so the old test made a Windows
// booth show "AirPrint (iOS)" in place of its own printers.
const isIpadApp = isNativeApp();

// The storage folder is a plain path string. Older iPad builds saved the
// shim's `{ ok: true }` reply here, which crashed the dashboard on every load.
const asStoragePath = (value) => (typeof value === "string" ? value : "");

// A small, sensible starter list — add/remove as you like:
const GOOGLE_FONTS = [
  "Inter",
  "Plus Jakarta Sans",
  "Manrope",
  "Outfit",
  "Space Grotesk",
  "Sora",
  "Urbanist",
  "Roboto",
  "Poppins",
  "Montserrat",
  "Lato",
  "Raleway",
  "Nunito",
  "Rubik",
  "Source Sans 3",
  "Noto Sans",
  "Playfair Display",
  "Cormorant Garamond",
  "Libre Baskerville",
  "Fraunces",
  "Merriweather",
  "Oswald",
  "DM Sans",
  "Lexend",
  "Work Sans",
  "Bebas Neue",
  "Kanit",
  "Fira Sans",
  "Josefin Sans",
  "Abril Fatface",
  "Caveat",
  "Pacifico",
  "Dancing Script",
];

// Load a font family (all common weights so your UI has choices)
function loadGoogleFont(family) {
  if (!family) return;
  WebFont.load({
    google: {
      families: [`${family}:100,200,300,400,500,600,700,800,900`],
    },
  });
}

// A robust fallback stack
const FALLBACK_STACK =
  "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif";

const PAGE_TITLES = {
  home: "Dashboard",
  events: "Events",
  settings: "Settings",
  reports: "Reports",
  account: "Account",
  helpcenter: "Help Center",
  subscription: "Subscription",
  dashboard: "Event Dashboard",
  remotebooth: "Remote Booth",
};

function getStatusTone(value) {
  if (value === true) return "bg-emerald-400";
  if (value === false) return "bg-red-400";
  return "bg-amber-400";
}

function getSettingsSectionMeta(tab) {
  switch (tab) {
    case "camera":
      return {
        title: "Camera Settings",
        description: "Configure your connected camera device and resolution.",
      };
    case "printing":
      return {
        title: "Printer Settings",
        description: "Manage your printer, paper size, quality, and print output behavior.",
      };
    case "storage":
      return {
        title: "Storage Settings",
        description: "Choose where sessions are stored and control cleanup behavior.",
      };
    case "general":
      return {
        title: "General Settings",
        description: "Adjust booth idle behavior, language, and core preferences.",
      };
    case "logs":
      return {
        title: "Audit & Logs",
        description: "Review exported logs and maintenance records for troubleshooting.",
      };
    case "system":
      return {
        title: "System Settings",
        description: "Control startup, recovery, updates, and system maintenance options.",
      };
    default:
      return {
        title: "Settings",
        description: "Configure hardware, storage, printing behavior, recovery options, and overall booth preferences.",
      };
  }
}

/** Theme tokens — aligned with AuthGate design language */
const BODY_BG = "bg-slate-50 dark:bg-slate-950";
const BODY_TEXT = "text-slate-900 dark:text-slate-100";
const MUTED_TEXT = "text-slate-600 dark:text-slate-300";
const SOFT_TEXT = "text-slate-500 dark:text-slate-400";
const CARD_RADIUS = "rounded-xl";
const SMALL_CARD_RADIUS = "rounded-lg";
const INPUT_RADIUS = "rounded-lg";
const TOOLBAR_RADIUS = "rounded-lg";
const CHIP_RADIUS = "rounded-full";
const FOCUS_RING_INDIGO = "focus:ring-2 focus:ring-blue-200";
// The open event's sections. They live in the sidebar under the event's name,
// so an event reads as one place with parts rather than a page with a tab row.
const EVENT_SECTIONS = [
  { id: "branding", label: "Appearance", description: "Logo, background, fonts and the start button guests see first.",
    icon: "M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" },
  { id: "templates", label: "Templates", description: "The print layouts guests choose from at this event.",
    icon: "M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" },
  { id: "frames", label: "Frames", description: "Overlays printed on top of each layout.",
    icon: "M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" },
  { id: "tones", label: "Tones", description: "Colour treatments guests can pick for their photos.",
    icon: "M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" },
  { id: "background color", label: "Colors", description: "Background colours and palettes for the booth screens.",
    icon: "M4 6a2 2 0 012-2h3v16H6a2 2 0 01-2-2V6zm5-2h6v16H9V4zm6 0h3a2 2 0 012 2v12a2 2 0 01-2 2h-3V4z" },
  { id: "controls", label: "Session", description: "Countdown, shots, retakes, timers and how each session runs.",
    icon: "M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" },
  { id: "flow", label: "Guest flow", description: "Every booth screen in the order guests see it, and where payment, consent and saving go.",
    icon: "M4 6h7m-7 6h11m-11 6h16M17 4l3 2-3 2" },
  { id: "analytics", label: "Analytics", description: "Sessions, guest answers and performance for this event.",
    icon: "M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" },
  { id: "sharing", label: "Preview & sharing", description: "Walk through the booth and choose how guests get their photos.",
    icon: "M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" },
];

const NAV_ICONS = {
  home: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
  events: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  settings: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z",
  booths: "M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.14 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0",
  reports: "M16 8v8m-4-5v5m-4-2v2m-2 4h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z",
  billing: "M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z",
  help: "M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  tour: "M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7",
  signout: "M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1",
};

// Underline tabs, the one tab style in the dashboard (Settings, Account).
const tabClass = (active) => `relative -mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${active
  ? "border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400"
  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"}`;

// Cards carry their edge with a border alone; a soft shadow under a 1px border
// was a second elevation saying the same thing. Kept as tokens so the many
// call sites stay unchanged.
const SHADOW_SOFT = "";
const SHADOW_CARD = "";

/* ─── Settings primitives ──────────────────────────────────────────────────
   Shared building blocks so every Settings tab reads the same way: the label
   and its explanation on the left, the control right-aligned. Defined at module
   level so they are not re-created on each render of the dashboard.

   Pick by option count, not by habit:
     SettingToggle    — on/off
     SettingSegmented — 2-4 fixed choices, all visible at once
     a plain <select> — long or dynamic lists (camera devices, printers)
*/

// Page header. Every top-level destination opens with one so the sections read
// as siblings: the title in the brand serif, a one-line description, actions on
// the right. It sits on the page itself rather than in a coloured banner.
// Money and dates are formatted by the same helpers the printed receipt uses,
// so the screen and the document can never disagree.
const formatMoney = formatReceiptMoney;

// Billing lists load over the network. Operators see a sentence they can act
// on rather than "TypeError: Failed to fetch"; the detail stays in the console.
function friendlyLoadError(err, fallback) {
  const msg = String(err?.message || "");
  console.warn("[billing] load failed:", msg || err);
  if (/fetch|network|timeout|timed out|offline|ECONN|ENOTFOUND|Failed to load/i.test(msg)) {
    return `${fallback} This PC can't reach Studio Photuna right now; check the internet connection, then reopen this page.`;
  }
  return fallback;
}

// Card heading with an explanation, so a panel says what it affects instead of
// relying on a bare noun. Matches the Settings cards.
const CardHeading = ({ title, description, badge, children }) => (
  <div className="flex items-start justify-between gap-3">
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</div>
        {badge}
      </div>
      {description && (
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>
      )}
    </div>
    {children && <div className="flex-shrink-0">{children}</div>}
  </div>
);

// A labelled text field. Placeholder-only inputs lose their label the moment
// someone types, so every field carries a real one.
const SettingField = ({ label, value, onChange, placeholder, id, type = "text" }) => (
  <label htmlFor={id} className="block">
    <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
    <input
      id={id}
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} mt-1 w-full px-3 py-2 text-sm text-slate-700 dark:text-slate-200`}
    />
  </label>
);

// Label + description on the left, control on the right.
const SettingRow = ({ label, description, htmlFor, disabled, children }) => (
  <div className={`flex items-center justify-between gap-4 py-3 border-b border-slate-100 dark:border-slate-700 last:border-0 ${disabled ? "opacity-40" : ""}`}>
    <div className="min-w-0">
      <label
        htmlFor={htmlFor}
        className="block text-sm font-medium text-slate-800 dark:text-slate-200"
      >
        {label}
      </label>
      {description && (
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>
      )}
    </div>
    <div className="flex-shrink-0">{children}</div>
  </div>
);

// Stepper for small bounded numbers (shot counts, countdowns, copies). Reads at
// a glance and is tappable on a booth touchscreen, where a bare number input
// means summoning a keyboard for a value between 1 and 10.
const SettingStepper = ({ value, onChange, min = 0, max = 99, step = 1, disabled, suffix, label }) => {
  const n = Number(value) || 0;
  const set = (next) => onChange(Math.min(max, Math.max(min, next)));
  const btn = "flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed";
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <button type="button" className={btn} disabled={disabled || n <= min} onClick={() => set(n - step)} aria-label="Decrease">−</button>
      <div className="min-w-[3.5rem] rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-center">
        <span className="text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">{n}</span>
        {suffix && <span className="ml-1 text-[11px] text-slate-400">{suffix}</span>}
      </div>
      <button type="button" className={btn} disabled={disabled || n >= max} onClick={() => set(n + step)} aria-label="Increase">+</button>
    </div>
  );
};

// Bounded numeric value. Clamping stays with the caller, which owns the range.
const SettingNumber = ({ value, onChange, min, max, step, id, disabled, suffix, prefix, width = "w-24" }) => (
  <div className="flex items-center gap-2">
    {prefix && <span className="text-xs font-semibold text-slate-400">{prefix}</span>}
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} ${width} px-3 py-2 text-sm tabular-nums text-slate-700 dark:text-slate-200 disabled:cursor-not-allowed disabled:opacity-60`}
    />
    {suffix && <span className="text-xs text-slate-400">{suffix}</span>}
  </div>
);

// Binary on/off.
const SettingToggle = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={!!checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 ${
      checked ? "bg-blue-600" : "bg-slate-200 dark:bg-slate-600"
    }`}
  >
    <span
      className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
        checked ? "translate-x-5" : "translate-x-0.5"
      }`}
    />
  </button>
);

// 2-4 fixed choices. Every option stays visible — no hidden state.
const SettingSegmented = ({ value, onChange, options, label, disabled }) => (
  <div role="group" aria-label={label} className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 gap-1">
    {options.map((opt) => {
      const active = value === opt.value;
      return (
        <button
          key={opt.value}
          type="button"
          aria-pressed={active}
          // An individual option can be unavailable (e.g. Business mode before a
          // payment provider exists) without disabling the whole control.
          disabled={disabled || opt.disabled}
          title={opt.disabledHint && opt.disabled ? opt.disabledHint : undefined}
          onClick={() => onChange(opt.value)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
            active
              ? "bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-sm"
              : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
          }`}
        >
          {opt.short ?? opt.label}
        </button>
      );
    })}
  </div>
);

// Long or dynamic lists, where a segmented control cannot fit.
const SettingSelect = ({ value, onChange, children, id, disabled }) => (
  <select
    id={id}
    value={value}
    disabled={disabled}
    onChange={(e) => onChange(e.target.value)}
    className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} min-w-[12rem] max-w-[16rem] px-3 py-2 text-sm text-slate-700 dark:text-slate-200 disabled:opacity-40`}
  >
    {children}
  </select>
);

// Read-only derived value, shown so it is visible but clearly not editable.
const SettingReadout = ({ children }) => (
  <span className="text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-300">{children}</span>
);

// The template editor is its own chunk (it is the largest single screen); it is
// fetched in idle time once the dashboard has loaded.
const TemplateEditor = lazyWithRetry(() => import("../components/TemplateEditor"));

export const DEFAULT_SCREEN_TIMERS = {
  template: 60,
  payment: 90,
  retake: 30,
  photoselect: 60,
  framefilter: 90,
  printing: 30,
  thankyou: 15,
};

// Operator-facing names and explanations for the timer keys above. Without
// these the settings screen shows the raw keys — "framefilter", "photoselect" —
// which mean nothing to whoever is running the booth.
const SCREEN_TIMER_LABELS = {
  template:    { label: "Template selection", hint: "Choosing a layout" },
  payment:     { label: "Payment",            hint: "Completing payment" },
  retake:      { label: "Retake prompt",      hint: "Deciding whether to reshoot" },
  photoselect: { label: "Photo selection",    hint: "Picking which shots to keep" },
  framefilter: { label: "Frames & tones",     hint: "Choosing a frame and tone" },
  printing:    { label: "Printing",           hint: "While prints are produced" },
  thankyou:    { label: "Thank you",          hint: "Closing screen" },
};

const CUSTOM_PAPER_SIZE_OPTIONS = [
  { value: "2x6", label: "Photo 2 × 6", source: "app", widthIn: 2, heightIn: 6 },
  { value: "4x6", label: "Photo 4 × 6", source: "app", widthIn: 4, heightIn: 6 },
  { value: "4x4", label: "Photo 4 × 4 Square", source: "app", widthIn: 4, heightIn: 4 },
  { value: "6x4", label: "Photo 6 × 4", source: "app", widthIn: 6, heightIn: 4 },
  { value: "6x2", label: "Photo 6 × 2", source: "app", widthIn: 6, heightIn: 2 },
];

function normalizePaperName(value = "") {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[×x]/g, "x");
}

function extractPrinterPaperOptions(caps) {
  const raw =
    caps?.paperSizes ||
    caps?.papers ||
    caps?.mediaOptions ||
    caps?.media ||
    [];

  const printerItems = Array.isArray(raw)
    ? raw.map((item) => {
      if (typeof item === "string") {
        return {
          value: item,
          label: item,
          source: "printer",
        };
      }

      const name =
        item?.name ||
        item?.label ||
        item?.paperName ||
        item?.media ||
        "Unknown";

      return {
        value: name,
        label: name,
        source: "printer",
        width: item?.width ?? item?.w ?? null,
        height: item?.height ?? item?.h ?? null,
        raw: item,
      };
    })
    : [];

  const map = new Map();

  [...printerItems, ...CUSTOM_PAPER_SIZE_OPTIONS].forEach((item) => {
    const key = normalizePaperName(item.value);
    if (!map.has(key)) map.set(key, item);
  });

  return Array.from(map.values());
}

const CUSTOM_ORIENTATION_OPTIONS = [
  { value: "portrait", label: "Portrait" },
  { value: "landscape", label: "Landscape" },
];

// safe unique id
function makeId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

function notify(showToast, message) {
  showToast?.(message);
}


// Payment gateway default method selections — module-level so useState initializers can reference them
const DEFAULT_PAYMONGO_PROVIDERS = { gcash: true, maya: false, grabpay: false, card: false };
const DEFAULT_STRIPE_PROVIDERS   = { card: false, applePay: false, googlePay: false, link: false, sepa: false, ideal: false };
const DEFAULT_XENDIT_PROVIDERS   = { card: false, ovo: false, dana: false, gopay: false, linkaja: false, shopeepay: false, qris: false, va_bca: false, va_bni: false, va_bri: false, va_mandiri: false, alfamart: false, indomaret: false };
const DEFAULT_PAYPAL_PROVIDERS   = { wallet: false, payLater: false, venmo: false, card: false };

export default function AdminDashboard({ onLogout, onStartPhotobooth, jumpToUpdate, onJumpToUpdateHandled, jumpToBilling, onJumpToBillingHandled, holdOnboardingTour = false }) {

  const { user, profile, loading: authLoading, logout } = useAuth();

  const identity = useMemo(() => ({
    username:
      profile?.full_name ||
      user?.user_metadata?.full_name ||
      user?.email ||
      null,
    userId: user?.id || null,
  }), [profile?.full_name, user?.user_metadata?.full_name, user?.email, user?.id]);

  // Suppress Supabase Auth navigator.locks "stolen lock" noise (non-critical SDK warning)
  useEffect(() => {
    const handler = (event) => {
      if (event?.message?.includes?.("was released because another request stole it")) {
        event.preventDefault?.();
        event.stopImmediatePropagation?.();
        console.debug("[Supabase Auth] Lock contention suppressed — safe to ignore.");
        return true;
      }
    };
    window.addEventListener("error", handler);
    window.addEventListener("unhandledrejection", (event) => {
      const msg = event?.reason?.message || String(event?.reason || "");
      if (msg.includes("was released because another request stole it")) {
        event.preventDefault?.();
        console.debug("[Supabase Auth] Lock contention suppressed — safe to ignore.");
      }
    });
    return () => window.removeEventListener("error", handler);
  }, []);

  // --- state  --------------------
  const ready = !!identity.userId;
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => (hydrated ? whenIdle(() => TemplateEditor.preload()) : undefined), [hydrated]);

  const [reportEventId, setReportEventId] = useState("all");
  const [reportRange, setReportRange] = useState("all"); // "today" | "7d" | "30d" | "all"

  const [booths, setBooths] = useState([]);
  const [boothsLoading, setBoothsLoading] = useState(false);

  /** Primary nav */
  const [activeMain, setActiveMain] = useState("home"); // "events" | "dashboard" | "account"
  const [activeSettingsTab, setActiveSettingsTab] = useState("camera");
  const [activeSub, setActiveSub] = useState("branding"); // dashboard sub-tabs
  const [helpArticle, setHelpArticle] = useState(null);
  const [setupGuideOpen, setSetupGuideOpen] = useState(false);
  const [runTour, setRunTour] = useState(false);

  // Show onboarding tour on first login
  useEffect(() => {
    if (!native) return;
    native?.getMetaFlag?.({ key: "onboarding-tour-v1" })
      .then((seen) => { if (!seen) setRunTour(true); })
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Navigate to Settings → System when App.js banner triggers an update jump
  useEffect(() => {
    if (!jumpToUpdate) return;
    setActiveMain("settings");
    setActiveSettingsTab("system");
    onJumpToUpdateHandled?.();
  }, [jumpToUpdate]); // eslint-disable-line react-hooks/exhaustive-deps

  // Navigate to Billing & Gallery when App.js trial modal triggers a billing
  // jump. Billing is now its own top-level page rather than an Account tab.
  useEffect(() => {
    if (!jumpToBilling) return;
    setActiveMain("subscription");
    onJumpToBillingHandled?.();
  }, [jumpToBilling]); // eslint-disable-line react-hooks/exhaustive-deps
  const navigate = useNavigate();
  const { license, gating, loading: licenseLoading, refreshLicense: ctxRefreshLicense, deviceSeat, refreshDeviceSeat } = useLicense();
  const [accountTab, setAccountTab] = useState("profile");
  // Devices — license_devices has been written on every sign-in since v1 but was
  // never readable anywhere, so an operator had no way to see (or release) the
  // machines signed into their account.
  const [accountDevices, setAccountDevices] = useState([]);
  // Payment receipts (subscription_payments). One list for payments made in the
  // app and on the website alike.
  const [receipts, setReceipts] = useState([]);
  const [receiptsLoading, setReceiptsLoading] = useState(false);
  const [receiptsError, setReceiptsError] = useState("");
  const [openReceipt, setOpenReceipt] = useState(null);
  const [receiptBusy, setReceiptBusy] = useState("");

  // The printed receipt is its own document (src/lib/receiptDocument.js), not
  // this dialog: printing the dialog produced blank pages, and a receipt an
  // operator may hand to a bookkeeper should look like a document.
  const buildOpenReceiptHtml = async () => {
    const logoDataUrl = await loadLogoDataUrl();
    return buildReceiptHtml({
      receipt: openReceipt,
      billedTo: accountForm?.email || user?.email || "",
      billedName: accountForm?.company?.trim() || accountForm?.displayName?.trim() || "",
      logoDataUrl,
    });
  };

  const saveReceiptPdf = async () => {
    setReceiptBusy("pdf");
    try {
      const html = await buildOpenReceiptHtml();
      const fileName = `Photuna-Receipt-${openReceipt.receipt_number}.pdf`;
      const res = await window.system?.saveReceiptPdf?.(html, fileName);
      if (res?.ok) {
        showToast?.(`Saved to ${res.path}`);
        window.system?.revealFile?.(res.path);
      } else {
        showToast?.(res?.error || "Could not save the PDF");
      }
    } catch (err) {
      showToast?.(err?.message || "Could not save the PDF");
    } finally {
      setReceiptBusy("");
    }
  };

  const printReceipt = async () => {
    setReceiptBusy("print");
    try {
      const html = await buildOpenReceiptHtml();
      const res = await window.system?.printReceipt?.(html);
      if (res && res.ok === false && res.error && res.error !== "cancelled") {
        showToast?.(res.error);
      }
    } catch (err) {
      showToast?.(err?.message || "Could not print the receipt");
    } finally {
      setReceiptBusy("");
    }
  };
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState("");
  const [thisFingerprint, setThisFingerprint] = useState(null);
  // Inline rename on the Devices tab.
  const [renamingFp, setRenamingFp] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameSaving, setRenameSaving] = useState(false);
  const [detachingFp, setDetachingFp] = useState(null);
  const [signingOutEverywhere, setSigningOutEverywhere] = useState(false);
  const [healthSnapshot, setHealthSnapshot] = useState(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [accountForm, setAccountForm] = useState({
    displayName: profile?.full_name || user?.user_metadata?.full_name || user?.email || "",
    email: profile?.email || user?.email || "",
    phone: profile?.phone || "",
    company: profile?.company || "",
    role: profile?.role || "Administrator",
    badgePhoto: profile?.avatar_url || "",
  });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  // Account-level only. Booth-level values were removed rather than mirrored
  // here: `language` and `soundEnabled` are booth settings owned by Settings
  // and read by the booth from event/booth settings; `autoLaunch` duplicated
  // Settings → System's launch-on-startup but was never applied to the OS
  // (startup:set does that); `emailNotifications` had no UI and no consumer.
  const [accountPreferences, setAccountPreferences] = useState({
    theme: "system",
    desktopNotifications: true,
    autosave: false,
  });
  // Prevents the theme effect from applying OS dark mode before the real
  // stored preference is loaded (race: setCurrentUser is fire-and-forget,
  // so getAccountPreferences may read users.null.preferences on first boot).
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const [profileSaving, setProfileSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [trialLoading, setTrialLoading] = useState(false);
  const [libraryReloading, setLibraryReloading] = useState(false);
  const [galleryQrModal, setGalleryQrModal] = useState(null); // { ev, loading, sessions, error }
  const [sampleFormatFilter, setSampleFormatFilter] = useState("all");
  const [signatureCollectionFilter, setSignatureCollectionFilter] = useState("all"); // Maison / Edition / Atelier
  const [signatureBusyKey, setSignatureBusyKey] = useState(null); // design key while its overlay downloads
  const [stickerBusyKey, setStickerBusyKey] = useState(null); // sticker pack key while it downloads
  const [stickerCatalog, setStickerCatalog] = useState([]); // loaded when Guest flow opens
  const [billingCycle, setBillingCycle] = useState("yearly"); // "monthly" | "yearly"
  // Legacy alias so shared UI references still compile
  const accountSaving = profileSaving || passwordSaving || prefsSaving;

  // PayMongo
  const [paymongoConfigured, setPaymongoConfigured] = useState(false);
  const [paymongoTestMode, setPaymongoTestMode] = useState(false);
  const [paymongoPublicKey, setPaymongoPublicKey] = useState("");
  const [paymongoSaving, setPaymongoSaving] = useState(false);
  const [paymongoKeyInputs, setPaymongoKeyInputs] = useState({ publicKey: "", secretKey: "" });
  // Multi-provider payment gateway state
  const [activeProvider, setActiveProvider] = useState(null); // null | "paymongo" | "stripe" | "xendit" | "paypal"
  const [stripeProviders, setStripeProviders] = useState({ ...DEFAULT_STRIPE_PROVIDERS });
  const [xenditProviders, setXenditProviders] = useState({ ...DEFAULT_XENDIT_PROVIDERS });
  const [paypalProviders, setPaypalProviders] = useState({ ...DEFAULT_PAYPAL_PROVIDERS });
  // Stripe connection
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [stripeTestMode, setStripeTestMode] = useState(false);
  const [stripeKeyDisplay, setStripeKeyDisplay] = useState("");
  const [stripeSaving, setStripeSaving] = useState(false);
  const [stripeKeyInputs, setStripeKeyInputs] = useState({ publishableKey: "", secretKey: "" });
  // Xendit connection
  const [xenditConfigured, setXenditConfigured] = useState(false);
  const [xenditTestMode, setXenditTestMode] = useState(false);
  const [xenditKeyDisplay, setXenditKeyDisplay] = useState("");
  const [xenditSaving, setXenditSaving] = useState(false);
  const [xenditKeyInput, setXenditKeyInput] = useState("");
  // PayPal connection
  const [paypalConfigured, setPaypalConfigured] = useState(false);
  const [paypalSandboxMode, setPaypalSandboxMode] = useState(false);
  const [paypalClientIdDisplay, setPaypalClientIdDisplay] = useState("");
  const [paypalSaving, setPaypalSaving] = useState(false);
  const [paypalKeyInputs, setPaypalKeyInputs] = useState({ clientId: "", clientSecret: "" });

  /** State: events, templates, palettes */
  const [events, setEvents] = useState([]);
  const [currentEvent, setCurrentEvent] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [frames, setFrames] = useState([]);
  const [tones, setTones] = useState([]);
  const [palettes, setPalettes] = useState([]);

  // === BG COLOR STATE ===========================
  const [isNewBgColorOpen, setIsNewBgColorOpen] = useState(false);
  const [newBgHex, setNewBgHex] = useState("#ffffff");
  const [newBgName, setNewBgName] = useState("");

  const getEffectiveStoragePath = () => asStoragePath(storagePath).trim();

  const PRINT_LAYOUTS = [
    { value: "4x6", label: "4 × 6 Portrait" },
    { value: "6x4", label: "6 × 4 Landscape" },
    { value: "2x6", label: "2 × 6 Strip" },
    { value: "6x2", label: "6 × 2 Strip" },
  ];

  const PRINT_QUALITY_OPTIONS = [
    { value: "draft", label: "Draft" },
    { value: "standard", label: "Standard" },
    { value: "high", label: "High" },
  ];

  const PRINT_COLOR_OPTIONS = [
    { value: "color", label: "Color" },
    { value: "grayscale", label: "Grayscale" },
  ];

  const PRINT_ORIENTATION_OPTIONS = [
    { value: "auto", label: "Auto" },
    { value: "portrait", label: "Portrait" },
    { value: "landscape", label: "Landscape" },
  ];
  const [availablePrinterOptions, setAvailablePrinterOptions] = useState(null);

  const CAMERA_RESOLUTION_OPTIONS = [
    // `short` is used by segmented controls, where the full label will not fit.
    { value: "720p", short: "720p", label: "1280 × 720 (HD)", width: 1280, height: 720 },
    { value: "1080p", short: "1080p", label: "1920 × 1080 (Full HD)", width: 1920, height: 1080 },
    { value: "1440p", short: "1440p", label: "2560 × 1440 (QHD)", width: 2560, height: 1440 },
    { value: "4k", short: "4K", label: "3840 × 2160 (4K)", width: 3840, height: 2160 },
  ];

  const CAMERA_FACING_OPTIONS = [
    // Only user/environment are meaningful. The spec also defines left/right
    // for side-mounted cameras, which no real hardware implements — they could
    // only ever fail the constraint, so they are not offered.
    { value: "user", short: "Front", label: "Front / User" },
    { value: "environment", short: "Rear", label: "Rear / Environment" },
  ];

  const getResolutionMeta = (value) =>
    CAMERA_RESOLUTION_OPTIONS.find((r) => r.value === value) ||
    CAMERA_RESOLUTION_OPTIONS.find((r) => r.value === "1080p");

  // The active bg color to attach to frames when a frame is applied
  const [selectedBgColorId, setSelectedBgColorId] = useState(null);

  // === BG color picker per-frame (popover) =======================
  const [frameColorPickerOpenId, setFrameColorPickerOpenId] = useState(null);

  /** Return array of hex colors from a palette-like record (robust to mixed shapes) */
  function extractHexes(p) {
    if (!p) return [];
    if (Array.isArray(p.colors)) return p.colors.filter(Boolean);
    const single =
      p.value || p.hex || p.color || (typeof p === "string" ? p : null);
    return single ? [single] : [];
  }

  /** Pretty name for palette/color */
  function paletteName(p) {
    return p?.name || (extractHexes(p)[0] ?? "Color");
  }

  const loadAccountCenterData = React.useCallback(async () => {
    if (!user?.id) return;

    try {
      const [meRes, prefRes] = await Promise.all([
        typeof licensingApi.me === "function"
          ? licensingApi.me().catch(() => null)
          : Promise.resolve(null),
        window.electron?.getAccountPreferences?.().catch(() => null),
      ]);

      const resolvedProfile = meRes?.profile || profile || null;
      const resolvedUser = meRes?.user || user;

      setAccountForm((prev) => ({
        ...prev,
        displayName:
          resolvedProfile?.full_name ||
          resolvedUser?.user_metadata?.full_name ||
          resolvedUser?.email ||
          "",
        email: resolvedProfile?.email || resolvedUser?.email || "",
        phone: resolvedProfile?.phone || "",
        role: resolvedProfile?.role || "Administrator",
        company: resolvedProfile?.company || "",
        badgePhoto: resolvedProfile?.avatar_url || "",
      }));

      if (prefRes?.ok && prefRes.preferences) {
        setAccountPreferences((prev) => ({
          ...prev,
          ...prefRes.preferences,
        }));
        // soundEnabled is deliberately NOT applied from account preferences.
        // It is a booth setting owned by Settings → Camera and read by the
        // booth from event/booth settings; pulling it from a second store here
        // let a stale account value silently override the real one.
      }
    } catch (err) {
      console.error("Failed to load account center:", err);
    } finally {
      setPrefsLoaded(true);
    }
  }, [profile, user]);

  // Apply theme to the dashboard root div (not <html>) so dark: variants
  // are scoped to AdminDashboard and never leak into booth screens.
  // Guard with prefsLoaded: on first boot setCurrentUser is fire-and-forget,
  // so getAccountPreferences may return the default "system" before the real
  // stored pref is read. Without the guard, the OS dark-mode state is applied
  // immediately and overrides the user's saved "light" (or other) preference.
  React.useEffect(() => {
    if (!prefsLoaded) return;
    // Remembered so the loading skeleton can match the theme before preferences load.
    try { localStorage.setItem(DASHBOARD_THEME_KEY, accountPreferences.theme || "system"); } catch { }
    // The dashboard root only exists once loading has finished (the skeleton
    // is shown until then), so this re-runs when hydrated flips.
    const root = dashboardRef.current;
    if (!root) return;
    const applyTheme = (isDark) => root.classList.toggle("dark", isDark);
    const theme = accountPreferences.theme;
    if (theme === "dark") {
      applyTheme(true);
      return () => root.classList.remove("dark");
    } else if (theme === "light") {
      applyTheme(false);
      return () => root.classList.remove("dark");
    } else {
      // system — follow OS preference
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      applyTheme(mq.matches);
      const handler = (e) => applyTheme(e.matches);
      mq.addEventListener("change", handler);
      return () => {
        mq.removeEventListener("change", handler);
        root.classList.remove("dark");
      };
    }
  }, [accountPreferences.theme, prefsLoaded, hydrated]);

  /** Appearance */
  const [headerFont, setHeaderFont] = useState("Inter");
  const [generalFont, setGeneralFont] = useState("Inter");
  const [headerFontColor, setHeaderFontColor] = useState("#111827");
  const [generalFontColor, setGeneralFontColor] = useState("#374151");
  const [bgColor, setBgColor] = useState("#ffffff");
  const [logoPath, setLogoPath] = useState(null); // {url, name, previewUrl?}
  const [logoSize, setLogoSize] = useState(100); // 40–200 %
  const [backgroundMediaPath, setBackgroundMediaPath] = useState(null); // {url, name, previewUrl?}
  const [backgroundType, setBackgroundType] = useState("media"); // "media" | "camera"
  const [boothName, setBoothName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [boothSlogan, setBoothSlogan] = useState("");

  /** Button theming */
  const [buttonBgColor, setButtonBgColor] = useState(ACCENT_COLOR);
  const [buttonHoverColor, setButtonHoverColor] = useState("#5348ff");
  const [buttonFont, setbuttonFont] = useState("Inter");
  const [buttonFontColor, setButtonFontColor] = useState("#ffffff");

  // NEW: Start button options
  const [startButtonHidden, setStartButtonHidden] = useState(false);
  const [startButtonText, setStartButtonText] = useState("Tap to Start");

  /** Session settings */
  const [countdown, setCountdown] = useState(5);
  const [screenTimers, setScreenTimers] = useState(DEFAULT_SCREEN_TIMERS);
  const [timersEnabled, setTimersEnabled] = useState(false);
  const [consentEnabled, setConsentEnabled] = useState(true);
  const [guestFlow, setGuestFlow] = useState(() => sanitizeGuestFlow());
  // Disclaimer, survey and email sharing; see src/utils/guestExperience.js.
  const [guestExperience, setGuestExperience] = useState(() => sanitizeGuestExperience(DEFAULT_GUEST_EXPERIENCE));
  const updateGuestExperience = (section, patch) =>
    setGuestExperience((prev) => ({ ...prev, [section]: { ...prev[section], ...patch } }));
  const updateSurveyQuestions = (fn) =>
    setGuestExperience((prev) => ({ ...prev, survey: { ...prev.survey, questions: fn(prev.survey.questions) } }));
  const [storageChoiceEnabled, setStorageChoiceEnabled] = useState(false);
  const [galleryOptionDisabled, setGalleryOptionDisabled] = useState(false);
  const [operatorStorageEnabled, setOperatorStorageEnabled] = useState(false);
  const [cloudGoogleStatus, setCloudGoogleStatus] = useState({ connected: false, email: null, loading: false });
  const [cloudDropboxStatus, setCloudDropboxStatus] = useState({ connected: false, email: null, loading: false });
  const [operatorStorageLabel, setOperatorStorageLabel] = useState("Our Storage");
  const [operatorStorageUrl, setOperatorStorageUrl] = useState("");
  const [operatorStorageApiKey, setOperatorStorageApiKey] = useState("");
  const [numberOfShots, setNumberOfShots] = useState(3);
  const [retakeLimit, setRetakeLimit] = useState(0);

  /** Features */
  const [flashEnabled, setFlashEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [language, setLanguage] = useState("en");
  const [price, setPrice] = useState(0); // legacy/global default

  /** Booth identity */
  const [boothIdentityName, setBoothIdentityName] = useState("");
  const [boothLocation, setBoothLocation] = useState("");
  const [operatorName, setOperatorName] = useState("");

  // --- Map Admin names/ids to FrameFilterScreen constants ---
  function mapFrameNameToStyleId(name = "") {
    const k = String(name).trim().toLowerCase();
    if (k === "white") return "white";
    if (k === "black") return "black";
    if (k === "gold") return "gold";
    if (k === "silver") return "silver";
    if (k === "bronze") return "bronze";
    if (k === "pink") return "pink";
    if (k === "purple") return "purple";
    if (k === "pastel pink") return "pastel-pink";
    if (k === "pastel blue") return "pastel-blue";
    if (k === "pastel green") return "pastel-green";
    return null; // unknown graphic frame name -> no color style gate
  }

  function mapToneToEffectId(tone) {
    switch (tone?.id) {
      case "pb-blackwhite": return "bw";
      case "pb-vintage":    return "vintage";
      case "pb-warm":       return "warm";
      case "pb-cool":       return "cool";
      case "pb-bright":
      case "pb-vivid":      return "vivid";
      case "pb-party":      return "party";
      case "pb-soft":       return "soft";
      case "pb-dreamy":     return "dreamy";
      case "pb-drama":      return "drama";
      case "pb-film":       return "film";
      case "pb-sepia":      return "sepia";
      case "pb-normal":     return "normal";
      default: {
        const k = String(tone?.name || "").trim().toLowerCase();
        if (k.includes("black") && k.includes("white")) return "bw";
        if (k.includes("vintage"))  return "vintage";
        if (k.includes("warm"))     return "warm";
        if (k.includes("cool"))     return "cool";
        if (k.includes("sepia"))    return "sepia";
        if (k.includes("vivid") || k.includes("bright")) return "vivid";
        if (k.includes("party"))    return "party";
        if (k.includes("soft"))     return "soft";
        if (k.includes("dreamy"))   return "dreamy";
        if (k.includes("drama"))    return "drama";
        if (k.includes("film"))     return "film";
        return null;
      }
    }
  }

  // === SIDEBAR RESPONSIVE STATE ==============================
  // At 1200 effective px and wider the sidebar docks at 232px and can be
  // collapsed to a 56px rail (remembered). Narrower windows (a 1366 laptop at
  // 125% scaling is 1093px) always show the rail; expanding it opens the full
  // sidebar over the page instead of pushing the content.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? "1" : "0"); } catch { }
  }, [sidebarCollapsed]);
  const [wideWindow, setWideWindow] = useState(() =>
    typeof window === "undefined" || !window.matchMedia ? true : window.matchMedia("(min-width: 1200px)").matches
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia("(min-width: 1200px)");
    const onChange = () => { setWideWindow(mq.matches); setSidebarOpen(false); };
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  const navCollapsed = wideWindow ? sidebarCollapsed : !sidebarOpen;
  const sidebarOverlay = !wideWindow && sidebarOpen;
  const toggleSidebar = () => (wideWindow ? setSidebarCollapsed((c) => !c) : setSidebarOpen((o) => !o));
  const navLabel = navCollapsed ? "hidden" : "";
  // One sidebar row. `nested` rows sit under the open event's name.
  const navItem = ({ id, rawId = false, label, icon, active, onClick, badge = null, nested = false }) => (
    <button
      key={id}
      id={rawId ? id : `nav-${id}`}
      type="button"
      title={navCollapsed ? label : undefined}
      aria-label={navCollapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={`group flex h-8 w-full items-center gap-3 rounded-md text-sm transition-colors ${navCollapsed ? "justify-center px-0" : nested ? "pl-5 pr-3" : "px-3"} ${active
        ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
        : "font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      } ${FOCUS_VISIBLE}`}
    >
      <svg className={`h-[18px] w-[18px] flex-shrink-0 ${active ? "text-blue-600 dark:text-blue-400" : "text-slate-400 group-hover:text-slate-500"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d={icon} />
      </svg>
      <span className={`min-w-0 flex-1 truncate text-left ${navLabel}`}>{label}</span>
      {badge != null && !navCollapsed && (
        <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-medium tabular-nums text-slate-500 dark:bg-slate-800 dark:text-slate-400">{badge}</span>
      )}
    </button>
  );
  const dashboardRef = React.useRef(null);

  // === CAMERA STATE ==========================================
  // (was lower in the file; move it up to the other useState blocks)
  const [cameraList, setCameraList] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [mirrorCamera, setMirrorCamera] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraStatusText, setCameraStatusText] = useState("Not checked");
  const [cameraOnline, setCameraOnline] = useState(false);
  const [cameraCapabilities, setCameraCapabilities] = useState(null);

  // What the selected camera can actually deliver. getCameraCapabilities already
  // returns the track's real capabilities and settings — this reads them instead
  // of discarding them, so a resolution the hardware cannot reach is shown as
  // unavailable rather than silently downgraded at capture time.
  //
  // width/height come back as {min,max}. A camera reporting no max is treated as
  // unconstrained rather than incapable — better to allow a choice that may work
  // than to block one that would.
  const cameraMaxWidth = cameraCapabilities?.capabilities?.width?.max ?? null;
  const cameraMaxHeight = cameraCapabilities?.capabilities?.height?.max ?? null;

  const isResolutionSupported = (opt) => {
    if (cameraMaxWidth == null || cameraMaxHeight == null) return true;
    return opt.width <= cameraMaxWidth && opt.height <= cameraMaxHeight;
  };

  // Dimensions the camera actually opened at, when we have measured them.
  const actualCameraWidth = cameraCapabilities?.settings?.width ?? null;
  const actualCameraHeight = cameraCapabilities?.settings?.height ?? null;
  const [cameraError, setCameraError] = useState("");

  // Where booth photos come from: "webcam" (default) or "usb", a camera connected
  // by USB through the camera helper (beta). The USB option is only offered when
  // this build can drive a camera (the helper and a camera SDK are present).
  const [cameraSource, setCameraSource] = useState("webcam");
  const [usbCamera, setUsbCamera] = useState({ checked: false, available: false, connected: false });
  const [usbCameraSettings, setUsbCameraSettings] = useState(null);
  const [usbCameraBusy, setUsbCameraBusy] = useState(false);
  const [usbCameraMessage, setUsbCameraMessage] = useState("");

  // ── Booth-ready checklist ───────────────────────────────────────────────
  // Shown on Home to operators whose account is under 30 days old, until they
  // hide it. Older accounts never see it: they set their booth up long ago, and
  // a checklist they already finished is noise.
  const BOOTH_READY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  const boothReadyKey = user?.id ? `photuna.boothReady.hidden.${user.id}` : null;
  const [boothReadyHidden, setBoothReadyHidden] = useState(false);
  const [hasWebcam, setHasWebcam] = useState(false);

  useEffect(() => {
    if (!boothReadyKey) return;
    try { setBoothReadyHidden(localStorage.getItem(boothReadyKey) === "1"); } catch { setBoothReadyHidden(false); }
  }, [boothReadyKey]);

  // A built-in or plugged-in webcam already makes the booth work, so it counts
  // as "camera ready" without the operator having to visit Settings.
  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices?.enumerateDevices?.()
      .then((devices) => { if (!cancelled) setHasWebcam(devices.some((d) => d.kind === "videoinput")); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const hideBoothReady = () => {
    setBoothReadyHidden(true);
    try { if (boothReadyKey) localStorage.setItem(boothReadyKey, "1"); } catch { /* still hidden for this session */ }
  };
  // Exposure the operator chose; saved with the booth settings and applied again
  // whenever the camera connects (see electron/services/cameraCapture.js).
  const [usbCameraExposure, setUsbCameraExposure] = useState({});
  const [usbShotSummary, setUsbShotSummary] = useState(null);
  const [usbTestShot, setUsbTestShot] = useState({ busy: false, dataUrl: null, info: "", error: "" });
  const usbCameraApi = typeof window !== "undefined" ? (window.api ?? window.electron)?.camera : null;

  // Branding's "Live Camera" preview shows the USB camera's live view when it is the
  // photo source, and the webcam otherwise or if that live view is unavailable.
  const brandingUsbPreviewRef = useRef(null);
  const brandingUsbPreviewEnabled = activeMain === "dashboard" && activeSub === "branding"
    && backgroundType === "camera" && cameraSource === "usb" && isUsbLiveViewSupported();
  const brandingUsbLive = useUsbLiveView(brandingUsbPreviewEnabled, brandingUsbPreviewRef);
  const showBrandingUsbPreview = brandingUsbPreviewEnabled && !brandingUsbLive.failed;

  // Shown while the camera is not connected, for the brands this build supports.
  const USB_CAMERA_SETUP_TIPS = [
    { brand: "nikon", text: "Nikon: turn the camera on, and close NX Tether, Camera Control Pro and Nikon Transfer — the camera works with one app at a time." },
    { brand: "sony", text: "Sony: on the camera turn PC Remote on and set the USB connection to PC Remote, and close Imaging Edge. Some models also need Sony's USB driver on this PC." },
    { brand: "canon", text: "Canon: close EOS Utility and EOS Webcam Utility." },
  ];

  const USB_CAMERA_SETTING_ROWS = [
    { key: "iso", label: "ISO", description: "Lower is cleaner; raise it in dim venues." },
    { key: "shutterSpeed", label: "Shutter speed", description: "Keep at 1/125 or faster so moving guests stay sharp." },
    { key: "aperture", label: "Aperture", description: "Higher f-numbers keep groups in focus." },
    { key: "whiteBalance", label: "White balance", description: "Match the venue lighting." },
  ];

  const usbCameraErrorText = (error) => {
    switch (error?.code) {
      case "NO_CAMERA":
        return "No camera found. Check the USB cable, turn the camera on, and close the camera maker's own apps (they cannot share the camera).";
      case "CAMERA_IN_USE":
        return "The camera is being used by another app. Close the camera maker's apps (such as NX Tether or EOS Utility), then press Connect.";
      case "LIVE_VIEW_UNAVAILABLE":
        return "The camera's live view could not start, so guests will see the webcam preview instead.";
      case "IMAGE_NOT_JPEG":
        return "The camera is saving RAW only. Set its image quality to JPEG or RAW + JPEG.";
      case "SDK_NOT_INSTALLED":
        return error?.message || "USB camera support for this camera is not included in this version. The booth will use the webcam.";
      case "HELPER_NOT_FOUND":
        return "USB camera support for this camera is not included in this version. The booth will use the webcam.";
      case "TIMEOUT":
      case "HELPER_EXITED":
      case "HELPER_UNSTABLE":
        return "The camera stopped responding. Turn it off and on, reconnect the cable, then try again.";
      default:
        return error?.message || "The camera could not be reached.";
    }
  };

  const refreshUsbCamera = useCallback(async ({ connect = false } = {}) => {
    if (!usbCameraApi) {
      setUsbCamera({ checked: true, available: false, connected: false });
      return;
    }
    setUsbCameraBusy(true);
    setUsbCameraMessage("");
    try {
      if (connect) {
        const connected = await usbCameraApi.connect();
        if (!connected?.ok) setUsbCameraMessage(usbCameraErrorText(connected?.error));
      }
      const status = await usbCameraApi.status();
      setUsbCamera({ checked: true, ...status });
      const shots = await usbCameraApi.recentShots?.();
      setUsbShotSummary(shots?.ok ? shots : null);
      if (status?.connected) {
        const settings = await usbCameraApi.getSettings();
        setUsbCameraSettings(settings?.ok ? settings.result : null);
      } else {
        setUsbCameraSettings(null);
      }
    } catch (err) {
      setUsbCameraMessage(err?.message || "The camera could not be reached.");
    } finally {
      setUsbCameraBusy(false);
    }
  }, [usbCameraApi]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeUsbCameraSetting = async (key, value) => {
    if (!usbCameraApi) return;
    setUsbCameraMessage("");
    const result = await usbCameraApi.setSetting(key, value);
    if (result?.ok) {
      setUsbCameraSettings(result.result);
      setUsbCameraExposure((prev) => ({ ...(prev || {}), [key]: value }));
    } else {
      setUsbCameraMessage(usbCameraErrorText(result?.error));
    }
  };

  const takeUsbTestShot = async () => {
    if (!usbCameraApi?.testShot) return;
    setUsbTestShot({ busy: true, dataUrl: null, info: "", error: "" });
    // A live preview elsewhere must not pull frames while the camera takes the photo.
    const resumeLiveView = pauseUsbLiveView();
    const result = await usbCameraApi.testShot()
      .catch((err) => ({ ok: false, error: { code: "IPC_FAILED", message: err?.message } }))
      .finally(() => resumeLiveView());
    if (result?.ok) {
      const size = result.fullWidth ? `${result.fullWidth} × ${result.fullHeight}` : `${result.width} × ${result.height}`;
      const took = result.elapsedMs != null ? ` · taken in ${(result.elapsedMs / 1000).toFixed(1)} s` : "";
      setUsbTestShot({ busy: false, dataUrl: result.dataUrl, info: `${size}${took}`, error: "" });
    } else {
      setUsbTestShot({ busy: false, dataUrl: null, info: "", error: usbCameraErrorText(result?.error) });
    }
    refreshUsbCamera();
  };

  // === PRINTER STATE ==========================================
  const [printers, setPrinters] = useState([]);
  const [selectedPrinter, setSelectedPrinter] = useState("");
  const [paperSize, setPaperSize] = useState("4x6");
  const [printCopies, setPrintCopies] = useState(1);
  const [printColorMode, setPrintColorMode] = useState("color");
  const [printQuality, setPrintQuality] = useState("high");
  const [printOrientation, setPrintOrientation] = useState("landscape");
  const [printDuplexMode, setPrintDuplexMode] = useState("simplex");
  const [printDpi, setPrintDpi] = useState(300);

  const [printerOnline, setPrinterOnline] = useState(false);
  const [printerLoading, setPrinterLoading] = useState(false);
  const [printerStatusText, setPrinterStatusText] = useState("Not checked");
  const [printerCapabilities, setPrinterCapabilities] = useState(null);
  const [printerError, setPrinterError] = useState("");

  const [printerSystemLayout, setPrinterSystemLayout] = useState("Unknown");
  const [printerSystemOrientation, setPrinterSystemOrientation] = useState("Unknown");
  const [usePrinterDefaults, setUsePrinterDefaults] = useState(false);

  // -------------------- States --------------------
  const [cameraResolution, setCameraResolution] = useState("1080p");
  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(true);
  const [paperSizeOptions, setPaperSizeOptions] = useState(CUSTOM_PAPER_SIZE_OPTIONS);

  // frame settings

  const handleThumb25Upload = async ({ frameId, file }) => {
    const err = validateImage(file);
    if (err) {
      notify(showToast, err);
      return;
    }

    try {
      const dataUrl = await fileToDataUrl(file);
      const thumb25DataUrl = await to25x25(dataUrl);

      const updatedFrames = frames.map((fr) => {
        if (fr.id !== frameId) return fr;
        return {
          ...fr,
          thumbnail25: {
            thumb25DataUrl,
            fileName: file.name,
            updatedAt: new Date().toISOString()
          },
          // If other parts of the app still read `previewMeta.thumbnailDataUrl`,
          // optionally mirror it here, otherwise omit previewMeta entirely.
          // previewMeta: { thumbnailDataUrl: thumb25DataUrl }
        };
      });

      await persistAll({ nextFrames: updatedFrames });
      notify(showToast, "25×25 thumbnail updated.");
    } catch (e) {
      console.error(e);
      notify(showToast, "Failed to create 25×25 thumbnail.");
    }
  };


  const handleLayoutUpload = async ({ frameId, layout, file }) => {
    const err = validateImage(file);
    if (err) {
      notify(showToast, err);
      return;
    }

    try {
      const originalDataUrl = await fileToDataUrl(file);

      const nextFrames = frames.map((fr) => {
        if (fr.id !== frameId) return fr;

        return {
          ...fr,
          previews: {
            ...(fr.previews || {}),
            [layout]: {
              ...(fr.previews?.[layout] || {}),
              originalDataUrl,
              fileName: file.name,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });

      await persistAll({ nextFrames });
      notify(showToast, `Uploaded ${layout.toUpperCase()} layout.`);
    } catch (e) {
      console.error(e);
      notify(showToast, "Failed to process layout image.");
    }
  };

  // Remove a specific layout preview from a frame
  async function handleLayoutRemove({ frameId, layout }) {
    try {
      const next = frames.map((f) => {
        if (f.id !== frameId) return f;
        const nextPreviews = { ...(f.previews || {}) };
        delete nextPreviews[layout];
        return { ...f, previews: nextPreviews };
      });

      await persistAll({ nextFrames: next });
      notify(showToast, `Removed ${layout.toUpperCase()} overlay from frame`);
    } catch (err) {
      console.error("handleLayoutRemove failed:", err);
      notify(showToast, "Failed to remove overlay. Please try again.");
    }
  }

  // file -> DataURL
  const fileToDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  // Create a 25x25 square thumbnail (center-cropped)
  const to25x25 = (dataUrl) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const size = 25;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");

        const sw = img.naturalWidth;
        const sh = img.naturalHeight;
        const side = Math.min(sw, sh);
        const sx = (sw - side) / 2;
        const sy = (sh - side) / 2;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = reject;
      img.src = dataUrl;
    });

  // Add near the other helpers (e.g., under validateImage)
  function suggestLayoutFromWH(w, h) {
    const targets = [
      { id: "4x6", ratio: 2 / 3 }, // portrait
      { id: "2x6", ratio: 1 / 3 }, // portrait strip
      { id: "6x4", ratio: 3 / 2 }, // landscape
      { id: "6x2", ratio: 3 / 1 }, // landscape strip
    ];
    const r = w / h;
    let best = targets[0], diff = Infinity;
    for (const t of targets) {
      const d = Math.abs(r - t.ratio);
      if (d < diff) { best = t; diff = d; }
    }
    return best.id; // "4x6" | "2x6" | "6x4" | "6x2"
  }

  async function readImageWH(file) {
    const dataUrl = await fileToDataUrl(file); // you already have this helper
    const img = new Image();
    img.crossOrigin = "anonymous";
    return await new Promise((resolve, reject) => {
      img.onload = () => resolve({ dataUrl, w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  const validateImage = (file) => {
    if (!file) return "No file selected.";
    const okTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!okTypes.includes(file.type)) return "Unsupported file type.";
    const maxMB = 5;
    if (file.size > maxMB * 1024 * 1024) return `File too large (max ${maxMB}MB).`;
    return null;
  };

  /** Modes */
  const DEFAULT_APP_MODE = "rental";
  const DEFAULT_RENTAL = {
    timerEnabled: false,
    timerHours: 2,
    sessionLimitEnabled: false,
    sessionLimit: 100,
    offlineModeEnabled: false,
    autoSaveTarget: "local", // "local" | "usb" | "cloud"
    endSessionSummaryEnabled: true,
  };
  const DEFAULT_BUSINESS = {
    activeProvider: null, // "paymongo" | "stripe" | "xendit" | "paypal"
    paymentEnabled: true,
    payment: {
      providers: { gcash: true, maya: false, grabpay: false, card: false, cash: true },
      stripeProviders: { ...DEFAULT_STRIPE_PROVIDERS },
      xenditProviders: { ...DEFAULT_XENDIT_PROVIDERS },
      paypalProviders: { ...DEFAULT_PAYPAL_PROVIDERS },
      cashMode: "manual", // "manual" | "hardware"
      operatorPinHash: "", // salted SHA-256 of the operator PIN; see utils/operatorPin
      gcashStaticQrDataUrl: "",
    },
    pricing: {
      model: "perSession", // "perSession" | "perPhoto"
      pricePerSession: 0,
      additionalPrintPrice: 0,
      extraCopiesEnabled: true, // guests may add paid extra copies on the frames screen
      currency: "PHP",
      taxEnabled: false,
      taxRate: 0,
    },
  };

  const DEFAULT_APPEARANCE = {
    headerFont: "Inter",
    generalFont: "Inter",
    headerFontColor: "#111827",
    generalFontColor: "#374151",
    bgColor: "#ffffff",
    logoPath: null,
    backgroundMediaPath: null,
    backgroundType: "media",
    boothName: "",
    boothSlogan: "",
    contactEmail: "",
    buttonBgColor: ACCENT_COLOR,
    buttonHoverColor: "#5348ff",
    buttonFont: "Inter",
    buttonFontColor: "#ffffff",
    startButtonHidden: false,
    startButtonText: "Tap to Start",
  };

  const normalizeCameraList = (list) => {
    if (!Array.isArray(list)) return [];
    return list
      .filter(Boolean)
      .map((d, index) => ({
        id: d.id || d.deviceId || `camera-${index}`,
        label: d.label || d.name || `Camera ${index + 1}`,
        kind: d.kind || "videoinput",
        facingMode: d.facingMode || null,
      }));
  };

  const refreshCameras = async () => {
    setCameraLoading(true);
    setCameraError("");

    if (!native) {
      setCameraList([]);
      setSelectedCameraId("");
      setCameraOnline(false);
      setCameraStatusText("Camera access requires the Photuna desktop app");
      setCameraError("Cameras can only be accessed from the Photuna desktop app. Open the app on your booth computer to configure the camera.");
      setCameraLoading(false);
      return;
    }

    try {
      const devices = (await native?.listCameras?.()) ?? [];
      const normalized = normalizeCameraList(devices);

      setCameraList(normalized);

      if (!normalized.length) {
        setSelectedCameraId("");
        setCameraOnline(false);
        setCameraStatusText("No cameras detected");
        showToast("No cameras found");
        return;
      }

      const saved = (() => {
        try {
          return JSON.parse(localStorage.getItem("boothSettings") || "{}");
        } catch {
          return {};
        }
      })();

      const currentStillExists = normalized.some((d) => d.id === selectedCameraId);
      const savedCameraId = saved.selectedCameraId ?? "";
      const savedStillExists = normalized.some((d) => d.id === savedCameraId);

      let nextCameraId = "";

      if (currentStillExists) {
        nextCameraId = selectedCameraId;
      } else if (savedStillExists) {
        nextCameraId = savedCameraId;
      } else {
        nextCameraId = normalized[0]?.id ?? "";
      }

      if (nextCameraId !== selectedCameraId) {
        setSelectedCameraId(nextCameraId);
      }

      if (currentStillExists) {
        setCameraStatusText("Camera list refreshed");
      } else if (savedStillExists) {
        setCameraStatusText("Restored saved camera");
      } else {
        setCameraStatusText("Camera changed to first available device");
      }

      setCameraOnline(true);
    } catch (e) {
      console.warn("listCameras failed", e);
      setCameraList([]);
      setSelectedCameraId("");
      setCameraOnline(false);
      setCameraStatusText("Unable to load cameras");
      setCameraError(e?.message || "Unable to load cameras from the native bridge."); // FIX 3: surface native bridge failure inline in settings UI.
      showToast("Failed to load cameras");
    } finally {
      setCameraLoading(false);
    }
  };

  const loadCameraCapabilities = async (cameraId, size) => {
    if (!cameraId) {
      setCameraCapabilities(null);
      setCameraOnline(false);
      setCameraStatusText("No camera selected");
      return;
    }

    try {
      const caps = await native?.getCameraCapabilities?.(cameraId, size);

      if (caps) {
        setCameraCapabilities(caps);
        setCameraOnline(true);
        setCameraStatusText("Camera ready");
        return;
      }

      setCameraCapabilities(null);
      setCameraOnline(true);
      setCameraStatusText("Camera selected");
    } catch (err) {
      console.warn("getCameraCapabilities failed", err);
      setCameraCapabilities(null);
      setCameraOnline(false);
      setCameraStatusText("Unable to read camera capabilities");
    }
  };

  useEffect(() => {
    setAccountForm((prev) => ({
      ...prev,
      displayName:
        prev.displayName ||
        profile?.full_name ||
        user?.user_metadata?.full_name ||
        user?.email ||
        "",
      email: prev.email || profile?.email || user?.email || "",
      phone: prev.phone || profile?.phone || "",
      company: prev.company || profile?.company || "",
      role: prev.role || profile?.role || "Administrator",
      badgePhoto: prev.badgePhoto || profile?.avatar_url || "",
    }));
  }, [
    profile?.full_name,
    profile?.email,
    profile?.phone,
    profile?.company,
    profile?.role,
    profile?.avatar_url,
    user?.email,
    user?.user_metadata?.full_name,
  ]);

  useEffect(() => {
    if (!window.electron?.onUpdaterStatus) return;

    const STICKY_STATES = new Set(["downloaded", "ready"]);

    const unsubscribe = window.electron.onUpdaterStatus((payload) => {
      const incoming = payload.status || "idle";

      setUpdateState((prev) => {
        if (STICKY_STATES.has(prev)) return prev;
        if (STICKY_STATES.has(incoming)) return "downloaded";
        return incoming;
      });

      if (STICKY_STATES.has(incoming)) {
        setUpdateStatusText(payload.message || "Update downloaded. Ready to install.");
      } else {
        setUpdateStatusText(payload.message || "Updater status changed");
      }

      if (incoming === "downloading") {
        setUpdatePercent(Math.round(payload.percent || 0));
      }
    });

    return unsubscribe;
  }, []);

  const checkForUpdates = async () => {
    if (updateStateRef.current === "downloaded") return;
    setUpdateState("checking");
    setUpdateStatusText("Checking for updates...");
    try {
      const result = await window.electron.invoke("app:check-updates");
      if (updateStateRef.current === "downloaded") return;
      if (!result?.ok) {
        setUpdateState("idle");
        setUpdateStatusText(result?.error || "Failed to check for updates");
        showToast?.(result?.error || "Update check failed");
        return;
      }
      if (result.hasUpdate) {
        if (updateStateRef.current !== "downloaded") setUpdateState("available");
        setUpdateStatusText(`Update ${result.version} available`);
        showToast?.(`Update ${result.version} is available`);
      } else {
        if (updateStateRef.current !== "downloaded") setUpdateState("idle");
        setUpdateStatusText(`You're on the latest version (${result.version})`);
        showToast?.("No updates available");
      }
    } catch (err) {
      if (updateStateRef.current !== "downloaded") setUpdateState("idle");
      setUpdateStatusText(err?.message || "Update check failed");
      showToast?.("Update check failed");
    }
  };

  const downloadUpdate = async () => {
    setUpdateState((prev) => prev === "downloaded" ? prev : "downloading");
    setUpdateStatusText("Downloading update...");
    setUpdatePercent(0);
    try {
      const result = await window.electron.invoke("app:download-update");
      if (!result?.ok) {
        setUpdateState((prev) => prev === "downloaded" ? prev : "available");
        setUpdateStatusText(result?.error || "Download failed");
        showToast?.(result?.error || "Download failed");
      }
    } catch (err) {
      setUpdateState((prev) => prev === "downloaded" ? prev : "available");
      setUpdateStatusText("Download failed");
    }
  };

  const installUpdate = async () => {
    setUpdateStatusText("Installing update and restarting...");
    const result = await window.electron.invoke("app:install-update");
    if (!result?.ok) {
      setUpdateStatusText(result?.error || "Install failed");
    }
  };

  const clearCache = async () => {
    try {
      const result = await safeInvoke("app:clear-cache");

      if (!result) {
        setCacheStatusText("Cache clearing is unavailable");
        showToast("Cache clearing is unavailable");
        return;
      }

      if (result.ok === false) {
        setCacheStatusText(result.error || "Failed to clear cache");
        showToast(result.error || "Failed to clear cache");
        return;
      }

      setCacheStatusText(result.message || "Cache cleared");
      showToast(result.message || "Cache cleared");
    } catch (err) {
      console.error("clearCache failed", err);
      setCacheStatusText("Failed to clear cache");
      showToast("Failed to clear cache");
    }
  };

  const deleteStoredPhotos = async () => {
    const targetPath = getEffectiveStoragePath();

    if (!targetPath) {
      setStorageStatusText("No storage folder selected");
      showToast("Select a storage folder first");
      return;
    }

    const confirmed = window.confirm?.(
      `Delete all stored photos in:
${targetPath}

This cannot be undone.`
    );

    if (confirmed === false) return;

    setStorageLoading(true);

    try {
      const attempts = [
        () => safeInvoke("storage:delete-all", targetPath),
        () => safeInvoke("storage:delete-all", { path: targetPath }),
        () =>
          safeInvoke("storage:cleanup", {
            path: targetPath,
            autoDeleteDays: 0,
            deleteAll: true,
          }),
        () => native?.deleteStoredPhotos?.({ path: targetPath, userId: identity?.userId }),
        () => native?.deleteStoredPhotos?.(targetPath),
      ];

      let result = null;

      for (const attempt of attempts) {
        try {
          result = await attempt();
          if (result) break;
        } catch (err) {
          console.warn("deleteStoredPhotos attempt failed", err);
        }
      }

      if (!result) {
        setStorageStatusText("Delete stored photos is unavailable");
        showToast("Delete stored photos is unavailable");
        return;
      }

      if (result.ok === false) {
        setStorageStatusText(result.error || "Failed to delete stored photos");
        showToast(result.error || "Failed to delete stored photos");
        return;
      }

      setStorageStatusText(result.message || "Stored photos deleted");
      showToast(result.message || "Stored photos deleted");
      await loadStorageInfo(targetPath);
    } catch (err) {
      console.error("deleteStoredPhotos failed", err);
      setStorageStatusText("Failed to delete stored photos");
      showToast("Failed to delete stored photos");
    } finally {
      setStorageLoading(false);
    }
  };

  const openHelpArticle = (articleKey) => {
    const articles = {
      docs: {
        title: "Help Center",
        sections: [
          "Use Getting Started for first-time setup, Template Editor for layout adjustments, and Payments when the booth is running in business mode.",
          "To make changes that affect the live booth flow, open an event first and save the event after updating its dashboard tabs.",
          "For hardware-related issues, use the Settings area to refresh devices, run checks, and save the final configuration.",
        ],
      },
      gettingStarted: {
        title: "Getting Started",
        sections: [
          "1. Create or open an event from the Events page.",
          "2. Go to Dashboard > Branding to set booth name, logo, welcome text, and background media.",
          "3. Open Dashboard > Controls to configure countdown, number of shots, retakes, timers, and sharing behavior.",
          "4. Go to Settings to select the camera, printer, storage path, and general booth behavior, then click Save settings.",
          "5. Run a test session before going live so you can confirm camera, template, printer, and storage output are all working together.",
        ],
      },
      templateEditor: {
        title: "Template Editor",
        sections: [
          "Open an event first, then go to Dashboard > Templates.",
          "Create or edit a template to drag, resize, rotate, and align photo slots for each print layout.",
          "Save the template, apply it to the event, and run a preview or test print to verify slot positions before production use.",
        ],
      },
      payments: {
        title: "Payments",
        sections: [
          "Payment options are configured per event when the booth is using Business mode.",
          "Open an event, go to Session, switch the mode to Business, then turn on Enable payment and pick the methods your provider offers.",
          "Set the session price and any additional print price, then save the event so the payment flow uses the updated values.",
        ],
      },
    };

    setHelpArticle(articles[articleKey] || articles.docs);
  };

  const openAllDocs = () => {
    openHelpArticle("docs");
  };

  const openGettingStartedGuide = () => {
    openHelpArticle("gettingStarted");
  };

  const openTemplateEditorGuide = () => {
    if (currentEvent) {
      setActiveMain("dashboard");
      setActiveSub("templates");
      showToast(`Opened Templates for ${currentEvent.name || "current event"}`);
      return;
    }

    openHelpArticle("templateEditor");
    showToast("Create or open an event to use the template editor");
  };

  const openPaymentsGuide = () => {
    if (currentEvent) {
      setActiveMain("dashboard");
      setActiveSub("analytics");
      showToast(`Opened Analytics for ${currentEvent.name || "current event"}`);
      return;
    }

    openHelpArticle("payments");
    showToast("Create or open an event to configure payments");
  };

  const [confirmResetSettings, setConfirmResetSettings] = useState(false);
  const resetSettingsToDefault = async () => {
    setSelectedCameraId(cameraList[0]?.id || "");
    setCameraResolution("1080p");
    setMirrorCamera(false);
    setFlashEnabled(true);
    setSoundEnabled(true);

    const defaultPrinter = printers.find((p) => p.isDefault) || printers[0] || null;
    setSelectedPrinter(defaultPrinter?.name || "");
    setPaperSize("4x6");
    setPrintCopies(1);
    setPrintColorMode("color");
    setPrintQuality("high");
    setPrintOrientation("landscape");

    setStoragePath("");
    setAutoDeleteDays(14);

    setDimWhenIdle(true);
    setIdleTimeout(60);

    setLaunchOnStartup(true);
    setAutoRestart(true);

    setLanguage("en");
    setAutoUpdateEnabled(true);

    setBoothIdentityName("");
    setBoothLocation("");
    setOperatorName("");

    setPrinterOnline(false);
    setPrinterStatusText("Not checked");
    setPrinterCapabilities(null);
    setUsePrinterDefaults(false);
    setPrintDuplexMode("simplex");
    setPrintDpi(300);
    setPrinterSystemLayout("Unknown");
    setPrinterSystemOrientation("Unknown");

    await saveSettings();
    showToast("Settings reset to default");
  };

  // Subscriptions are sold through Paddle in USD. An operator still on a plan
  // bought through the local gateways sees the peso price they actually paid.
  const paidThroughBackupGateway = Boolean(license?.paymentProvider)
    && !isPaddleLicense(license)
    && ["monthly", "yearly", "pro_monthly", "pro_yearly", "pro"].includes(license?.plan);
  const prices = paidThroughBackupGateway ? LEGACY_PHP_PRICES : PADDLE_PRICES;
  // What the plan cards sell: Paddle, unless the backup gateways are switched on.
  const salePrices = SHOW_BACKUP_SUBSCRIPTION_GATEWAYS ? LEGACY_PHP_PRICES : PADDLE_PRICES;

  const [appMode, setAppMode] = useState(DEFAULT_APP_MODE);
  // Rental
  const [rentalTimerEnabled, setRentalTimerEnabled] = useState(DEFAULT_RENTAL.timerEnabled);
  const [rentalTimerHours, setRentalTimerHours] = useState(DEFAULT_RENTAL.timerHours);
  const [rentalSessionLimitEnabled, setRentalSessionLimitEnabled] = useState(DEFAULT_RENTAL.sessionLimitEnabled);
  const [rentalSessionLimit, setRentalSessionLimit] = useState(DEFAULT_RENTAL.sessionLimit);
  const [offlineModeEnabled, setOfflineModeEnabled] = useState(DEFAULT_RENTAL.offlineModeEnabled);
  const [autoSaveTarget, setAutoSaveTarget] = useState(DEFAULT_RENTAL.autoSaveTarget);
  const [endSessionSummaryEnabled, setEndSessionSummaryEnabled] = useState(DEFAULT_RENTAL.endSessionSummaryEnabled);
  // Business
  const [paymentEnabled, setPaymentEnabled] = useState(DEFAULT_BUSINESS.paymentEnabled);
  const [paymentProviders, setPaymentProviders] = useState({ ...DEFAULT_BUSINESS.payment.providers });
  const [cashMode, setCashMode] = useState("manual"); // "manual" | "hardware"
  const [operatorPinHash, setOperatorPinHash] = useState("");
  const [operatorPinDraft, setOperatorPinDraft] = useState("");
  const [operatorPinError, setOperatorPinError] = useState("");
  const [cashHardwareDetected, setCashHardwareDetected] = useState(false);
  // Prints left on the selected printer, for the home Booth readiness card.
  const [homePrintsLeft, setHomePrintsLeft] = useState(null);
  useEffect(() => {
    if (!printsLeftAvailable()) return undefined;
    let cancelled = false;
    getPrintsLeft().then((res) => { if (!cancelled) setHomePrintsLeft(printerFigure(res, selectedPrinter)); });
    return () => { cancelled = true; };
  }, [selectedPrinter, activeMain]);
  // A pulse coin/bill acceptor set up on this booth (Booth setup → Integrations).
  // Only that driver counts money today; serial-port detection alone can't.
  const [pulseAcceptorReady, setPulseAcceptorReady] = useState(() => isPulseAcceptorReady());
  const [pulseAcceptorValue, setPulseAcceptorValue] = useState(() => getCashAcceptorConfig().valuePerPulse);
  useEffect(() => {
    const refresh = () => {
      setPulseAcceptorReady(isPulseAcceptorReady());
      setPulseAcceptorValue(getCashAcceptorConfig().valuePerPulse);
    };
    window.addEventListener("photuna:cash-acceptor-changed", refresh);
    return () => window.removeEventListener("photuna:cash-acceptor-changed", refresh);
  }, []);
  const [cashHardwareDetecting, setCashHardwareDetecting] = useState(false);
  const [cashHardwareDevices, setCashHardwareDevices] = useState([]);
  const [gcashStaticQrDataUrl, setGcashStaticQrDataUrl] = useState("");
  const [pricingModel, setPricingModel] = useState(DEFAULT_BUSINESS.pricing.model);
  const [pricePerSession, setPricePerSession] = useState(DEFAULT_BUSINESS.pricing.pricePerSession);
  const [additionalPrintPrice, setAdditionalPrintPrice] = useState(DEFAULT_BUSINESS.pricing.additionalPrintPrice);
  const [extraCopiesEnabled, setExtraCopiesEnabled] = useState(DEFAULT_BUSINESS.pricing.extraCopiesEnabled);
  const [currency, setCurrency] = useState(DEFAULT_BUSINESS.pricing.currency);
  const [taxEnabled, setTaxEnabled] = useState(DEFAULT_BUSINESS.pricing.taxEnabled);
  const [taxRate, setTaxRate] = useState(DEFAULT_BUSINESS.pricing.taxRate);
  const [msg, setMsg] = useState("");

  /** New event state */
  const [newEventName, setNewEventName] = useState("");
  const [newEventNotes, setNewEventNotes] = useState("");
  const [newEventDate, setNewEventDate] = useState(""); // optional, YYYY-MM-DD
  const [newEventSignal, setNewEventSignal] = useState(0); // Home asks Events for the form
  // Off = start blank. When on, copyDesignFromEventId names the event whose
  // applied templates, frames and tones are copied into the new event. Only
  // the applied selections are copied — the template/frame libraries stay
  // global and the source event is never modified.
  const [copyDesignEnabled, setCopyDesignEnabled] = useState(false);
  const [copyDesignFromEventId, setCopyDesignFromEventId] = useState("");

  const getTemplateSlotCount = (tpl) =>
    tpl.previewMeta?.slots?.length ?? 0;

  // "applied" shows only what this event uses; "all" shows the shared library.
  // Defaults to "applied" so a new event reads as empty instead of listing the
  // whole library, which is shared across every event.
  const [templateViewMode, setTemplateViewMode] = useState("applied");
  const [frameViewMode, setFrameViewMode] = useState("applied");

  // Reset to "applied" only when a DIFFERENT event is opened — keyed on the id,
  // not on currentEvent. Applying a template or frame replaces the currentEvent
  // object, so keying this on the object snapped the tab back to "applied" after
  // every apply and forced the operator to re-open Library for each one.
  useEffect(() => {
    setTemplateViewMode("applied");
    setFrameViewMode("applied");
  }, [currentEvent?.id]);

  /** Template editor state */
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [isFrameModalOpen, setIsFrameModalOpen] = useState(false);
  const [isToneModalOpen, setIsToneModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [editingFrame, setEditingFrame] = useState(null);
  const [editingTone, setEditingTone] = useState(null);
  const [templateName, setTemplateName] = useState("");
  const [templateSlotsState, setTemplateSlotsState] = useState([]); // [{id,slotNumber,x,y,w,h,rotation}]
  const [templateError, setTemplateError] = useState("");
  const [thumbnailUploadPreview, setThumbnailUploadPreview] = useState(null);
  const [addTemplateToScreen, setAddTemplateToScreen] = useState(false);

  // State for new frame modal
  const [isNewFrameOpen, setIsNewFrameOpen] = useState(false);
  const [newFrameName, setNewFrameName] = useState("");

  // Add in top-level state (Frames section scope is OK; keep near isNewFrameOpen)
  const [isCreateFrameOpen, setIsCreateFrameOpen] = useState(false);
  const [createFrameName, setCreateFrameName] = useState("");
  const [createDraft, setCreateDraft] = useState({
    file: null, dataUrl: null, w: 0, h: 0, layout: "4x6", error: ""
  });

  // At the top of your component:
  const [editingFrameId, setEditingFrameId] = useState(null);
  const [editingName, setEditingName] = useState("");

  // Photo-lab strip profile management (DNP + HiTi)
  const [cutScanning, setCutScanning] = useState(false);
  const [cutPrinters, setCutPrinters] = useState([]);
  const [cutAllPrinters, setCutAllPrinters] = useState([]);
  const [cutScanError, setCutScanError] = useState("");
  const [cutScanned, setCutScanned] = useState(false);
  const [cutCreating, setCutCreating] = useState(null); // printerName being created
  const [cutModeApplied, setCutModeApplied] = useState({}); // { [printerName]: true } when SetPrinter succeeded
  const [cutNeedsSave, setCutNeedsSave] = useState({}); // { [printerName]: true } when DS-RX1 Printing Preferences not yet saved

  // helper: choose proper frame preview given layout
  const getFramePreviewForLayout = (frame, layout) =>
    frame?.previews?.[layout]?.originalDataUrl ??
    frame?.previews?.["4x6"]?.originalDataUrl ?? // fallback
    null;

  // Helper for IDs
  const persistFrames = async (nextFrames) => {
    setFrames(nextFrames);
    try {
      await native?.setFrames?.(nextFrames, ctx);
    } catch { }
    return nextFrames;
  };

  const persistEvents = async (nextEvents) => {
    setEvents(nextEvents);
    syncCurrentEventFromEvents(nextEvents);

    if (currentEvent?.id && !nextEvents.some((e) => e.id === currentEvent.id)) {
      setActiveMain("events");
    }

    try {
      await native?.setEvents?.(nextEvents, ctx);
    } catch { }
    return nextEvents;
  };

  const syncCurrentEventFromEvents = React.useCallback((nextEvents) => {
    if (!currentEvent?.id) return;
    const freshCurrent = nextEvents.find((e) => e.id === currentEvent.id) || null;
    setCurrentEvent(freshCurrent ? JSON.parse(JSON.stringify(freshCurrent)) : null);
  }, [currentEvent?.id]);

  const persistTemplates = async (nextTemplates) => {
    setTemplates(nextTemplates);
    try {
      await native?.setTemplates?.(nextTemplates, ctx);
    } catch { }
    return nextTemplates;
  };

  const persistPalettes = async (nextPalettes) => {
    setPalettes(nextPalettes);
    try {
      await native?.setPalettes?.(nextPalettes, ctx);
    } catch { }
    return nextPalettes;
  };

  const persistAll = async ({
    nextEvents = null,
    nextTemplates = null,
    nextFrames = null,
    nextPalettes = null,
  } = {}) => {
    if (nextTemplates) {
      setTemplates(nextTemplates);
      try { await native?.setTemplates?.(nextTemplates, ctx); } catch { }
    }

    if (nextFrames) {
      setFrames(nextFrames);
      try { await native?.setFrames?.(nextFrames, ctx); } catch { }
    }

    if (nextPalettes) {
      setPalettes(nextPalettes);
      try { await native?.setPalettes?.(nextPalettes, ctx); } catch { }
    }

    if (nextEvents) {
      setEvents(nextEvents);
      syncCurrentEventFromEvents(nextEvents);
      try { await native?.setEvents?.(nextEvents, ctx); } catch { }
    }

    // Debounced push to Supabase booth_settings table
    pushSettings({
      ...(nextEvents && { events: nextEvents }),
      ...(nextTemplates && { templates: nextTemplates }),
      ...(nextFrames && { frames: nextFrames }),
      ...(nextPalettes && { palettes: nextPalettes }),
    });
  };


  // ── Sticker packs (paid plans) ────────────────────────────────────────────
  // Adding a pack downloads its stickers onto the event, so a booth has them
  // offline; packs already added keep working after a subscription lapses.
  useEffect(() => {
    if (activeSub !== "flow" || stickerCatalog.length) return undefined;
    let alive = true;
    loadStickerCatalog().then((packs) => { if (alive) setStickerCatalog(packs); }).catch(() => {});
    return () => { alive = false; };
  }, [activeSub, stickerCatalog.length]);

  const handleAddStickerPack = async (pack) => {
    if (!currentEvent || stickerBusyKey) return;
    if (!hasSignatureAccess(gating)) {
      showToast("Sticker packs are included with Pro. Subscribe to add new packs.");
      return;
    }
    setStickerBusyKey(pack.key);
    try {
      let downloaded;
      try {
        downloaded = await downloadStickerPack(supabase, pack);
      } catch (err) {
        showToast(
          err?.code === "not_entitled"
            ? "This sticker pack isn't available yet. Try again in a few minutes."
            : "Couldn't download this sticker pack. Check your internet connection and try again."
        );
        return;
      }
      const evCopy = JSON.parse(JSON.stringify(currentEvent));
      evCopy.stickerPacks = [...(evCopy.stickerPacks ?? []).filter((p) => p?.key !== pack.key), downloaded];
      await persistAll({ nextEvents: events.map((e) => (e.id === evCopy.id ? evCopy : e)) });
      showToast(guestFlow.stickers
        ? `"${pack.name}" added to ${currentEvent.name}`
        : `"${pack.name}" added. Switch on Stickers above and save the event to show it to guests.`);
    } finally {
      setStickerBusyKey(null);
    }
  };

  const handleRemoveStickerPack = async (packKey) => {
    if (!currentEvent || stickerBusyKey) return;
    const evCopy = JSON.parse(JSON.stringify(currentEvent));
    evCopy.stickerPacks = (evCopy.stickerPacks ?? []).filter((p) => p?.key !== packKey);
    await persistAll({ nextEvents: events.map((e) => (e.id === evCopy.id ? evCopy : e)) });
  };

  // ── Photo-lab printer cut-mode scan handler ───────────────────────────────
  const handleCutScan = async () => {
    setCutScanning(true);
    setCutScanError("");
    setCutScanned(false);
    try {
      const res = await safeInvoke("printer:dnpScan");
      if (res?.ok) {
        setCutPrinters(res.printers ?? []);
        setCutAllPrinters(res.allPrinters ?? []);
      } else {
        setCutScanError(res?.error ?? "Scan failed — ensure you are running on Windows.");
        setCutPrinters([]);
        setCutAllPrinters([]);
      }
    } catch (err) {
      setCutScanError(err?.message ?? "Unknown error during scan.");
      setCutPrinters([]);
      setCutAllPrinters([]);
    } finally {
      setCutScanning(false);
      setCutScanned(true);
    }
  };

  const handleCreateStripProfile = async (printerName) => {
    setCutCreating(printerName);
    try {
      const res = await (window.api?.createStripProfile
        ? window.api.createStripProfile(printerName)
        : safeInvoke("printer:createStripProfile", printerName));
      if (res?.ok) {
        if (res.cutModeApplied) {
          setCutModeApplied((prev) => ({ ...prev, [printerName]: true }));
        }
        if (res.needsManualSetup) {
          setCutNeedsSave((prev) => ({ ...prev, [printerName]: true }));
        }
        // Re-scan to reflect the new profile
        const scanRes = await safeInvoke("printer:dnpScan");
        if (scanRes?.ok) {
          setCutPrinters(scanRes.printers ?? []);
          setCutAllPrinters(scanRes.allPrinters ?? []);
        }
      } else {
        setCutScanError(res?.error ?? "Failed to create STRIP profile.");
      }
    } catch (err) {
      setCutScanError(err?.message ?? "Unknown error creating STRIP profile.");
    } finally {
      setCutCreating(null);
    }
  };

  const handleSaveStripDevmode = async (printerName, stripProfileName) => {
    try {
      const res = await (window.api?.saveStripDevmode
        ? window.api.saveStripDevmode(stripProfileName, printerName)
        : safeInvoke("printer:saveStripDevmode", { stripProfileName, printerKey: printerName }));
      if (res?.ok) {
        setCutModeApplied((prev) => ({ ...prev, [printerName]: true }));
        setCutNeedsSave((prev) => { const n = { ...prev }; delete n[printerName]; return n; });
      } else if (res?.error === "no_user_devmode") {
        alert("The Printing Preferences window should still be open.\nSet 2inch cut to Enable and click OK, then try again.");
      } else {
        alert("Could not save the setting. Make sure you clicked OK in the Printing Preferences window first.");
      }
    } catch (err) {
      alert("Error saving setting: " + err.message);
    }
  };

  const handleSetCutMode = async (printerName, propertyName, value) => {
    try {
      const res = await safeInvoke("printer:setCutMode", { printerName, propertyName, value });
      if (res?.ok) {
        showToast("Cut mode updated — restart the print spooler if the change doesn't take effect immediately.");
        await handleCutScan(); // refresh
      } else {
        showToast(`Failed to set cut mode: ${res?.error ?? "unknown error"}`);
      }
    } catch (err) {
      showToast(`Error: ${err?.message}`);
    }
  };

  // ── Sample layout handlers ────────────────────────────────────────────────
  const handleAddSampleTemplate = async (tpl) => {
    if (templates.some(t => t.id === tpl.id)) {
      showToast(`"${tpl.name}" is already in your library`);
      return;
    }
    if (Number.isFinite(templateLimit) && templateLimit > 0 && countedTemplateCount >= templateLimit) {
      showToast(`Template limit reached (${templateLimit}). Upgrade your plan for more templates.`);
      return;
    }
    const nextTemplates = [tpl, ...templates];
    setTemplates(nextTemplates);
    await persistAll({ nextTemplates });
    showToast(`"${tpl.name}" added to your library`);
  };

  const handleApplySampleTemplate = async (tpl) => {
    if (!currentEvent) return;
    let nextTemplates = templates;
    if (!templates.some(t => t.id === tpl.id)) {
      if (Number.isFinite(templateLimit) && templateLimit > 0 && countedTemplateCount >= templateLimit) {
        showToast(`Template limit reached (${templateLimit}). Upgrade your plan for more templates.`);
        return;
      }
      nextTemplates = [tpl, ...templates];
      setTemplates(nextTemplates);
      await persistAll({ nextTemplates });
    }
    if (currentEvent?.appliedTemplates?.some(t => t.id === tpl.id)) {
      showToast(`"${tpl.name}" is already applied to ${currentEvent.name}`);
      return;
    }
    const evCopy = JSON.parse(JSON.stringify(currentEvent));
    evCopy.appliedTemplates = evCopy.appliedTemplates ?? [];
    evCopy.appliedTemplates.push({ id: tpl.id, name: tpl.name, previewMeta: tpl.previewMeta ?? null });
    const updatedEvents = events.map(e => e.id === evCopy.id ? evCopy : e);
    setEvents(updatedEvents);
    setCurrentEvent(evCopy);
    native?.setEvents?.(updatedEvents, ctx).catch(() => {});
    const templateSlotCount = tpl.previewMeta?.slots?.length ?? 0;
    if (templateSlotCount > numberOfShots) {
      setNumberOfShots(templateSlotCount);
      showToast(`"${tpl.name}" applied — shots per session updated to ${templateSlotCount} to match template slots`);
    } else {
      showToast(`"${tpl.name}" applied to ${currentEvent.name}`);
    }
  };

  // ── Signature Collection (paid plans) ─────────────────────────────────────
  // A design the operator already has in their library stays usable after a
  // subscription lapses; downloading a new one needs an active paid plan, and
  // Storage refuses the download otherwise.
  const signatureAccess = hasSignatureAccess(gating);

  // A design can come in several styles (same layout, another look). One
  // Apply downloads every style and attaches them all to the template, the
  // original as the active frame, so guests can pick between them.
  const signatureFrameInLibrary = (design, frameId) =>
    frames.find((f) => f.id === frameId && f.previews?.[design.layout]?.originalDataUrl) ?? null;

  const handleApplySignatureDesign = async (design) => {
    if (!currentEvent || signatureBusyKey) return;
    const tplId = signatureTemplateId(design);
    const designFrames = signatureFrames(design);
    const frameIds = designFrames.map(signatureFrameId);
    const appliedTpl = currentEvent?.appliedTemplates?.find((t) => t.id === tplId) ?? null;
    const appliedHasAll = !!appliedTpl && frameIds.every((id) => appliedTpl.previewMeta?.attachedFrameIds?.includes(id));
    if (appliedHasAll) {
      showToast(`"${design.name}" is already applied to ${currentEvent.name}`);
      return;
    }

    // No template-limit check: signature designs don't count toward it.
    const existingTpl = templates.find((t) => t.id === tplId) ?? null;

    const missing = designFrames.filter((fr) => !signatureFrameInLibrary(design, signatureFrameId(fr)));
    if (missing.length && !signatureAccess) {
      showToast("The Signature Collection is included with Pro. Subscribe to add new designs.");
      return;
    }

    setSignatureBusyKey(design.key);
    try {
      const downloaded = [];
      for (const fr of missing) {
        try {
          const overlay = await downloadSignatureOverlay(supabase, fr);
          downloaded.push(buildSignatureFrame(design, overlay, fr));
        } catch (err) {
          showToast(
            err?.code !== "not_entitled"
              ? "Couldn't download this design. Check your internet connection and try again."
              : signatureAccess
                ? "This design isn't available yet. Try again in a few minutes."
                : "Couldn't download this design. Your plan may have just changed — refresh your subscription and try again."
          );
          return;
        }
      }

      // Keep any edits the operator made to the template; just make sure it
      // carries every style of the design.
      const tpl = existingTpl
        ? {
            ...existingTpl,
            previewMeta: {
              ...(existingTpl.previewMeta ?? {}),
              attachedFrameIds: [...new Set([...(existingTpl.previewMeta?.attachedFrameIds ?? []), ...frameIds])],
              activeFrameId: existingTpl.previewMeta?.activeFrameId ?? frameIds[0],
            },
          }
        : buildSignatureTemplate(design);
      const replaced = new Map(downloaded.map((f) => [f.id, f]));
      const nextFrames = [
        ...downloaded.filter((f) => !frames.some((x) => x.id === f.id)),
        ...frames.map((f) => replaced.get(f.id) ?? f),
      ];
      const nextTemplates = existingTpl ? templates.map((t) => (t.id === tplId ? tpl : t)) : [tpl, ...templates];

      const evCopy = JSON.parse(JSON.stringify(currentEvent));
      evCopy.appliedTemplates = evCopy.appliedTemplates ?? [];
      const entry = { id: tpl.id, name: tpl.name, previewMeta: tpl.previewMeta ?? null };
      if (appliedTpl) evCopy.appliedTemplates = evCopy.appliedTemplates.map((t) => (t.id === tplId ? { ...t, ...entry } : t));
      else evCopy.appliedTemplates.push(entry);
      const nextEvents = events.map((e) => (e.id === evCopy.id ? evCopy : e));

      await persistAll({ nextTemplates, nextFrames, nextEvents });

      const styles = frameIds.length > 1 ? ` with ${frameIds.length} styles` : "";
      const slotCount = tpl.previewMeta?.slots?.length ?? 0;
      if (appliedTpl) {
        showToast(`Added the new styles of "${design.name}"`);
      } else if (slotCount > numberOfShots) {
        setNumberOfShots(slotCount);
        showToast(`"${design.name}" applied${styles} — shots per session updated to ${slotCount} to match its openings`);
      } else {
        showToast(`"${design.name}" applied${styles} to ${currentEvent.name}`);
      }
    } finally {
      setSignatureBusyKey(null);
    }
  };


  const toggleTemplateOnEvent = async (tpl) => {
    if (!currentEvent) return;

    const evCopy = JSON.parse(JSON.stringify(currentEvent));
    evCopy.appliedTemplates = evCopy.appliedTemplates ?? [];

    const alreadyApplied = evCopy.appliedTemplates.some((t) => t.id === tpl.id);

    if (alreadyApplied) {
      evCopy.appliedTemplates = evCopy.appliedTemplates.filter((t) => t.id !== tpl.id);
    } else {
      evCopy.appliedTemplates.push({
        id: tpl.id,
        name: tpl.name,
        previewMeta: tpl.previewMeta ?? null,
      });
    }

    const nextEvents = events.map((e) => (e.id === evCopy.id ? evCopy : e));
    await persistAll({ nextEvents });

    if (!alreadyApplied) {
      const templateSlotCount = tpl.previewMeta?.slots?.length ?? 0;
      if (templateSlotCount > numberOfShots) {
        setNumberOfShots(templateSlotCount);
        showToast(`Applied "${tpl.name}" — shots per session updated to ${templateSlotCount} to match template slots`);
        return;
      }
    }
    showToast(
      alreadyApplied
        ? `Removed "${tpl.name}" from ${evCopy.name}`
        : `Applied "${tpl.name}" to ${evCopy.name}`
    );
  };

  // Preset tones — built-in, merged with user-created tones via allTones below.
  // hue values follow CSS hue-rotate convention (degrees; + = warmer shift, - = cooler shift).
  const presetTones = [
    { id: "pb-normal",     name: "Normal",       previewMeta: { brightness: 1.0,  contrast: 1.0,  saturation: 1.0,  hue:   0 } },
    { id: "pb-bright",     name: "Vivid",         previewMeta: { brightness: 1.1,  contrast: 1.1,  saturation: 1.4,  hue:   0 } },
    { id: "pb-soft",       name: "Soft",          previewMeta: { brightness: 1.25, contrast: 0.88, saturation: 0.8,  hue:   0 } },
    { id: "pb-dreamy",     name: "Dreamy",        previewMeta: { brightness: 1.15, contrast: 0.9,  saturation: 0.75, hue:   5 } },
    { id: "pb-warm",       name: "Warm",          previewMeta: { brightness: 1.05, contrast: 1.0,  saturation: 1.15, hue:  15 } },
    { id: "pb-cool",       name: "Cool",          previewMeta: { brightness: 1.02, contrast: 1.05, saturation: 1.1,  hue: -20 } },
    { id: "pb-vintage",    name: "Vintage",       previewMeta: { brightness: 0.9,  contrast: 1.1,  saturation: 0.75, hue:  15 } },
    { id: "pb-film",       name: "Film",          previewMeta: { brightness: 1.0,  contrast: 1.1,  saturation: 0.85, hue:  -5 } },
    { id: "pb-sepia",      name: "Sepia",         previewMeta: { brightness: 1.0,  contrast: 1.1,  saturation: 1.0,  hue:   0 } },
    { id: "pb-blackwhite", name: "Black & White", previewMeta: { brightness: 1.0,  contrast: 1.2,  saturation: 0,    hue:   0 } },
    { id: "pb-drama",      name: "Drama",         previewMeta: { brightness: 0.88, contrast: 1.4,  saturation: 1.15, hue:   0 } },
    { id: "pb-party",      name: "Party Pop",     previewMeta: { brightness: 1.15, contrast: 1.15, saturation: 1.5,  hue:   0 } },
  ];

  const safeInvoke = async (channel, ...args) => {
    try {
      if (window.electron?.invoke) {
        return await window.electron.invoke(channel, ...args);
      }
      if (window.api?.invoke) {
        return await window.api.invoke(channel, ...args);
      }
      return null;
    } catch (err) {
      console.warn(`IPC call failed: ${channel}`, err);
      return null;
    }
  };

  const normalizePrinterList = (list) => {
    if (!Array.isArray(list)) return [];
    return list
      .filter(Boolean)
      .map((p) => ({
        name: p.name || p.displayName || "Unknown printer",
        displayName: p.displayName || p.name || "Unknown printer",
        isDefault: !!p.isDefault,
        status: p.status ?? null,
        options: p.options || {},
      }));
  };

  const clamp = (value, min, max, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  // Merge preset tones with custom tones in your component
  const allTones = [...presetTones, ...tones];
  const presetToneIds = new Set(presetTones.map((t) => t.id));

  /* ---- Custom tones: slider adjustments and imported LUTs ---- */
  // Applied custom tones are copied onto the event (appliedTones[].custom), so an
  // event synced to another booth PC renders them without this tone library.
  const MAX_LUT_TONES_PER_EVENT = 8;
  const TONE_SAMPLE_SRC = `${process.env.PUBLIC_URL}/tone-preview.jpg`;
  const [toneEditor, setToneEditor] = useState(null); // { id?, kind, name, adjustments?, strength?, lut? }
  const [toneImportError, setToneImportError] = useState("");
  const [lutPreviews, setLutPreviews] = useState({}); // tone id -> { key, url }
  const lutFileInputRef = useRef(null);

  // A LUT cannot be shown with a CSS filter, so its card renders the sample photo through it.
  useEffect(() => {
    const wanted = [
      ...tones.filter((t) => t?.kind === "lut" && t.lut?.data),
      ...(toneEditor?.kind === "lut" && toneEditor.lut?.data ? [{ ...toneEditor, id: "__editor__" }] : []),
    ];
    let cancelled = false;
    const timer = setTimeout(async () => {
      for (const tone of wanted) {
        const strength = tone.strength ?? 1;
        const key = `${strength}|${tone.lut.data.length}|${tone.lut.data.slice(0, 32)}`;
        if (lutPreviews[tone.id]?.key === key) continue;
        const lut = decodeLut(tone.lut);
        if (!lut) continue;
        try {
          const url = await renderLutPreview(TONE_SAMPLE_SRC, lut, strength, 480);
          if (cancelled) return;
          setLutPreviews((prev) => ({ ...prev, [tone.id]: { key, url } }));
        } catch (err) {
          console.warn("[tones] LUT preview failed", err?.message || err);
        }
      }
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tones, toneEditor]);

  const handleLutFile = async (file) => {
    setToneImportError("");
    if (!file) return;
    if (!/\.cube$/i.test(file.name)) {
      setToneImportError("Choose a .cube LUT file.");
      return;
    }
    if (file.size > MAX_CUBE_FILE_BYTES) {
      setToneImportError("That LUT file is larger than 20 MB.");
      return;
    }
    try {
      const parsed = parseCubeLut(await file.text());
      setToneEditor({
        kind: "lut",
        name: (parsed.title || file.name.replace(/\.cube$/i, "")).slice(0, 40),
        strength: 1,
        lut: encodeLut(bakeLut(parsed)),
      });
    } catch (err) {
      setToneImportError(err?.message || "This LUT could not be read.");
    }
  };

  const openToneEditor = (tone) => {
    setToneImportError("");
    setToneEditor({
      id: tone.id,
      kind: tone.kind,
      name: tone.name || "",
      adjustments: normalizeAdjustments(tone.adjustments),
      strength: tone.strength ?? 1,
      lut: tone.lut,
    });
  };

  const persistToneEvents = (updatedEvents) => {
    setEvents(updatedEvents);
    setCurrentEvent((cur) => (cur ? updatedEvents.find((e) => e.id === cur.id) ?? cur : cur));
    native?.setEvents?.(updatedEvents, ctx).catch?.(() => {});
  };

  const saveToneEditor = () => {
    if (!toneEditor) return;
    const kind = toneEditor.kind === "lut" ? "lut" : "adjust";
    const id = toneEditor.id || `${kind === "lut" ? "lut" : "tone"}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const name = toneEditor.name.trim().slice(0, 40) || (kind === "lut" ? "Imported LUT" : "Custom tone");
    const tone = kind === "lut"
      ? { id, name, kind, lut: toneEditor.lut, strength: Math.min(1, Math.max(0, Number(toneEditor.strength ?? 1))) }
      : { id, name, kind, adjustments: normalizeAdjustments(toneEditor.adjustments) };

    setTones((prev) => (prev.some((t) => t.id === id) ? prev.map((t) => (t.id === id ? tone : t)) : [...prev, tone]));

    if (toneEditor.id) {
      // Refresh the copy every event carries of this tone.
      const custom = toneToCustomSpec(tone);
      persistToneEvents(events.map((ev) => ({
        ...ev,
        appliedTones: (ev.appliedTones ?? []).map((t) => (t.id === id ? { ...t, name, custom } : t)),
      })));
    }
    if (lutPreviews.__editor__) setLutPreviews((prev) => ({ ...prev, [id]: prev.__editor__ }));
    setToneEditor(null);
    showToast(toneEditor.id ? `Updated "${name}"` : `Added "${name}" — apply it to events below`);
  };

  const deleteCustomTone = (tone) => {
    if (!window.confirm(`Delete "${tone.name}"? It is also removed from every event that uses it.`)) return;
    // Recorded first, or other devices would sync the tone straight back.
    recordSettingsDeletion("tones", tone.id);
    setTones((prev) => prev.filter((t) => t.id !== tone.id));
    persistToneEvents(events.map((ev) => ({
      ...ev,
      appliedTones: (ev.appliedTones ?? []).filter((t) => t.id !== tone.id),
    })));
    showToast(`Deleted "${tone.name}"`);
  };

  // CSS filter strings that match FrameFilterScreen's TONE_FILTERS — used to
  // render live tone previews in the dashboard without importing from that file.
  const TONE_FILTER_CSS = {
    normal:  "none",
    bw:      "grayscale(1) contrast(1.15)",
    sepia:   "sepia(1) contrast(1.1)",
    vintage: "sepia(0.35) contrast(1.1) saturate(0.75)",
    warm:    "brightness(1.05) hue-rotate(15deg) saturate(1.15)",
    cool:    "brightness(1.02) hue-rotate(-20deg) saturate(1.1) contrast(1.05)",
    vivid:   "brightness(1.1) contrast(1.1) saturate(1.4)",
    party:   "brightness(1.15) contrast(1.15) saturate(1.5)",
    soft:    "brightness(1.25) contrast(0.88) saturate(0.8)",
    dreamy:  "brightness(1.15) contrast(0.9) saturate(0.75) hue-rotate(5deg)",
    drama:   "brightness(0.88) contrast(1.4) saturate(1.15)",
    film:    "contrast(1.1) saturate(0.85) hue-rotate(-5deg)",
  };

  // Derive a CSS filter string from a tone's previewMeta for custom (user-created) tones.
  function previewMetaToFilter(meta) {
    if (!meta) return "none";
    const parts = [];
    if (meta.saturation === 0) { parts.push("grayscale(1)"); }
    if ((meta.brightness ?? 1) !== 1) parts.push(`brightness(${meta.brightness})`);
    if ((meta.contrast   ?? 1) !== 1) parts.push(`contrast(${meta.contrast})`);
    if (meta.saturation > 0 && (meta.saturation ?? 1) !== 1) parts.push(`saturate(${meta.saturation})`);
    if ((meta.hue ?? 0) !== 0) parts.push(`hue-rotate(${meta.hue}deg)`);
    return parts.length ? parts.join(" ") : "none";
  }

  // Built-in background colors — shown at the top of the palette list, not deletable.
  const presetPalettes = [
    { id: "preset-white",     name: "White",      colors: ["#FFFFFF"] },
    { id: "preset-ivory",     name: "Ivory",      colors: ["#FAF5EC"] },
    { id: "preset-cream",     name: "Cream",      colors: ["#FFF0E0"] },
    { id: "preset-blush",     name: "Blush",      colors: ["#FFD6E7"] },
    { id: "preset-peach",     name: "Peach",      colors: ["#FFD6C0"] },
    { id: "preset-rose",      name: "Rose",       colors: ["#F5C2C7"] },
    { id: "preset-lavender",  name: "Lavender",   colors: ["#E8DCF5"] },
    { id: "preset-mint",      name: "Mint",       colors: ["#D4F5E9"] },
    { id: "preset-sky",       name: "Sky Blue",   colors: ["#D4EDFF"] },
    { id: "preset-champagne", name: "Champagne",  colors: ["#F5E6C4"] },
    { id: "preset-sage",      name: "Sage",       colors: ["#D4E8D4"] },
    { id: "preset-black",     name: "Black",      colors: ["#1A1A1A"] },
  ];
  const allPalettes = [...presetPalettes, ...(palettes ?? [])];

  const ctx = useMemo(() => ({ userId: identity.userId }), [identity.userId]);

  useEffect(() => {
    if (authLoading) return;

    if (!identity?.userId) {
      setEvents([]);
      setCurrentEvent(null);
      setHydrated(false);
      setAccountForm({
        displayName: "",
        email: "",
        phone: "",
        company: "",
        role: "Administrator",
        badgePhoto: "",
      });
      return;
    }

    // The first load is part of the boot (below); this keeps the account data
    // fresh when the profile changes afterwards.
    if (!hydrated) return;
    loadAccountCenterData();
  }, [authLoading, identity?.userId, loadAccountCenterData, hydrated]);

  const handleSaveFrame = async (frame) => {
    const existingIndex = frames.findIndex((f) => f.id === frame.id);

    const nextFrames =
      existingIndex !== -1
        ? frames.map((f) => (f.id === frame.id ? frame : f))
        : [...frames, frame];

    await persistAll({ nextFrames });

    return frame;
  };

  const handleCreateFrame = async (name) => {
    const trimmed = (name ?? "").trim();
    if (!trimmed) { notify(showToast, "Frame name is required."); return; }

    const exists = frames.some((f) => (f.name ?? "").trim().toLowerCase() === trimmed.toLowerCase());
    if (exists) { notify(showToast, "A frame with that name already exists."); return; }

    const newFrame = { id: makeId(), name: trimmed, previews: {} };
    const nextFrames = [newFrame, ...frames];
    await persistAll({ nextFrames });
    notify(showToast, `Created frame "${trimmed}".`);
  };

  const handleCreateFrameWithUpload = async ({ name, file, layout }) => {
    const trimmed = (name ?? "").trim();
    if (!trimmed) { notify(showToast, "Frame name is required."); return; }
    const err = validateImage(file); // existing helper
    if (err) { notify(showToast, err); return; }

    // Read image to get a stable DataURL
    const { dataUrl } = await readImageWH(file);

    // Build frame with a single layout populated
    const newFrame = {
      id: makeId(),   // you have this helper
      name: trimmed,
      previews: {
        [layout]: {
          originalDataUrl: dataUrl,
          fileName: file.name,
          updatedAt: new Date().toISOString(),
        },
      },
    };

    const nextFrames = [newFrame, ...frames];
    await persistAll({ nextFrames });
    notify(showToast, `Created frame "${trimmed}"`);
    return newFrame;
  };

  const handleDeleteFrame = async (frameId) => {
    // Optional confirm
    const ok = window.confirm?.("Delete this frame? This cannot be undone.");
    if (ok === false) return;

    const nextFrames = frames.filter((f) => f.id !== frameId);

    // Remove from appliedFrames in ALL events (including currentEvent)
    const updatedEvents = events.map((ev) => {
      const applied = (ev.appliedFrames || []).filter((af) => af.id !== frameId);
      return { ...ev, appliedFrames: applied };
    });

    await persistAll({
      nextFrames,
      nextEvents: updatedEvents
    });
    pushSettingsNow({ frames: nextFrames, events: updatedEvents });

    notify(showToast, "Frame deleted.");
  };

  const handleRenameFrame = async ({ frameId, newName }) => {
    const trimmed = (newName || "").trim();
    if (!trimmed) {
      notify(showToast, "Name cannot be empty.");
      return;
    }

    const nextFrames = frames.map((f) =>
      f.id === frameId ? { ...f, name: trimmed } : f
    );

    // Sync the name in appliedFrames snapshots across ALL events
    const updatedEvents = events.map((ev) => {
      const applied = (ev.appliedFrames || []).map((af) =>
        af.id === frameId ? { ...af, name: trimmed } : af
      );
      return { ...ev, appliedFrames: applied };
    });

    await persistAll({
      nextFrames,
      nextEvents: updatedEvents
    });

    setEditingFrameId(null);
    setEditingName("");
    notify(showToast, `Renamed frame to "${trimmed}".`);
  };

  /** Grid & snap */
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapPercent, setSnapPercent] = useState(1);
  const [showGrid, setShowGrid] = useState(true);

  /** Selection */
  const [selectionIds, setSelectionIds] = useState([]);
  const [aspectLock, setAspectLock] = useState(false);
  const [presetAspect, setPresetAspect] = useState(null);

  const [templateLayout, setTemplateLayout] = useState("4x6"); // "4x6" | "2x6"
  const [templatePrintMode, setTemplatePrintMode] = useState("single"); // "single" | "dual"

  /** Delete confirmation */
  const [deleteTarget, setDeleteTarget] = useState(null);

  /** Autosave & toast */
  // Autosave is an account preference (Settings → General). lastSavedAt feeds
  // the "Saved" status in the event bar. justSavedRef stops a save from
  // re-triggering autosave: saving replaces currentEvent, which autosave watches.
  const autosaveEnabled = accountPreferences.autosave === true;
  const autosaveTimer = useRef(null);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const justSavedRef = useRef(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  /** Settings */
  /* ================= Settings State ================= */

  /* -------- Printer -------- */

  const refreshPrinters = async () => {
    setPrinterLoading(true);
    setPrinterError("");

    // On iPad (Capacitor/iOS) there is no API to enumerate printers.
    // iOS presents its own AirPrint picker at print time. Inject a synthetic
    // entry so the dropdown doesn't show "No printers found".
    if (isIpadApp) {
      setPrinters([{ name: "AirPrint", displayName: "AirPrint (iOS)", isDefault: true, status: null, options: {} }]);
      setSelectedPrinter((prev) => prev || "AirPrint");
      setPrinterOnline(true);
      setPrinterStatusText("AirPrint ready — printer selected when you print");
      setPrinterLoading(false);
      return;
    }

    // In a browser (no Electron bridge) printer enumeration is not possible —
    // browsers have no API to list OS print queues. Show a clear message instead
    // of silently returning an empty list.
    if (!native) {
      setPrinters([]);
      setSelectedPrinter("");
      setPrinterOnline(false);
      setPrinterStatusText("Printer access requires the Photuna desktop app");
      setPrinterError("Printers can only be managed from the Photuna desktop app. Open the app on your booth computer to configure printing.");
      setPrinterLoading(false);
      return;
    }

    try {
      let found = [];

      if (typeof native?.getPrinters === "function") {
        found = await native.getPrinters();
      } else {
        found = await safeInvoke("printer:list");
      }

      const normalized = normalizePrinterList(found);
      setPrinters(normalized);

      if (!normalized.length) {
        setSelectedPrinter("");
        setPrinterOnline(false);
        setPrinterStatusText("No printers detected");
        showToast("No printers found");
        return;
      }

      const saved = (() => {
        try {
          return JSON.parse(localStorage.getItem("boothSettings") || "{}");
        } catch {
          return {};
        }
      })();

      const currentStillExists = normalized.some((p) => p.name === selectedPrinter);
      const savedPrinter = saved.selectedPrinter ?? "";
      const savedStillExists = normalized.some((p) => p.name === savedPrinter);

      let nextPrinter = "";

      if (currentStillExists) {
        nextPrinter = selectedPrinter;
      } else if (savedStillExists) {
        nextPrinter = savedPrinter;
      } else {
        nextPrinter = (normalized.find((p) => p.isDefault) || normalized[0])?.name || "";
      }

      if (nextPrinter !== selectedPrinter) {
        setSelectedPrinter(nextPrinter);
      }

      setPrinterOnline(true);
      setPrinterStatusText("Printer list refreshed");
    } catch (err) {
      console.error("refreshPrinters failed", err);
      setPrinters([]);
      setSelectedPrinter("");
      setPrinterOnline(false);
      setPrinterStatusText("Unable to load printers");
      setPrinterError(err?.message || "Unable to load printers from the native bridge."); // FIX 3: surface native bridge failure inline in settings UI.
      showToast("Failed to load printers");
    } finally {
      setPrinterLoading(false);
    }
  };

  const inferOrientationFromPaper = (paper) => {
    const value = String(paper || "").toLowerCase();

    if (value.includes("6x4")) return "Landscape";
    if (value.includes("4x6")) return "Portrait";
    if (value.includes("6x2")) return "Landscape";
    if (value.includes("2x6")) return "Portrait";

    return "Unknown";
  };

  const normalizeSystemPrinterSettings = (caps) => {
    const rawOrientation =
      caps?.orientation ||
      caps?.options?.orientation ||
      caps?.options?.printerOrientation ||
      "";

    const rawPaper =
      caps?.defaultPaperSize ||
      caps?.paperSize ||
      caps?.options?.paperSize ||
      caps?.options?.media ||
      caps?.options?.defaultMedia ||
      caps?.options?.pageSize ||
      "";

    const orientation =
      ["portrait", "landscape"].includes(String(rawOrientation).toLowerCase())
        ? String(rawOrientation).charAt(0).toUpperCase() +
        String(rawOrientation).slice(1).toLowerCase()
        : inferOrientationFromPaper(rawPaper);

    return {
      layout: rawPaper || "System default",
      orientation,
    };
  };

  const loadPrinterCapabilities = async (printerName) => {
    if (!printerName) {
      setPrinterCapabilities(null);
      setPrinterSystemLayout("Unknown");
      setPrinterSystemOrientation("Unknown");
      setPaperSizeOptions(CUSTOM_PAPER_SIZE_OPTIONS);
      return;
    }

    try {
      const caps = await safeInvoke("printer:get-capabilities", printerName);
      setPrinterCapabilities(caps || null);

      const normalized = normalizeSystemPrinterSettings(caps || {});
      setPrinterSystemLayout(normalized.layout);
      setPrinterSystemOrientation(normalized.orientation);

      const nextPaperOptions = extractPrinterPaperOptions(caps || {});
      setPaperSizeOptions(nextPaperOptions);

      const hasCurrentPaper = nextPaperOptions.some(
        (opt) => normalizePaperName(opt.value) === normalizePaperName(paperSize)
      );

      if (!hasCurrentPaper && nextPaperOptions.length) {
        setPaperSize(nextPaperOptions[0].value);
      }
    } catch (err) {
      console.warn("loadPrinterCapabilities failed", err);
      setPrinterCapabilities(null);
      setPrinterSystemLayout("Unknown");
      setPrinterSystemOrientation("Unknown");
      setPaperSizeOptions(CUSTOM_PAPER_SIZE_OPTIONS);
    }
  };

  const checkPrinterHealth = async ({ silent = false } = {}) => {
    if (!selectedPrinter) {
      setPrinterOnline(false);
      setPrinterStatusText("No printer selected");
      if (!silent) showToast("Select a printer first");
      return;
    }

    setPrinterLoading(true);

    try {
      const status = await safeInvoke("printer:status", selectedPrinter);
      const online = !!status?.online;

      setPrinterOnline(online);
      setPrinterStatusText(
        status?.message ||
        status?.status ||
        (online ? "Printer is online" : "Printer is offline")
      );

      if (!status) {
        setPrinterStatusText("Printer status unavailable");
      }
    } catch (err) {
      console.error("checkPrinterHealth failed", err);
      setPrinterOnline(false);
      setPrinterStatusText("Printer status check failed");
      if (!silent) showToast("Failed to check printer status");
    } finally {
      setPrinterLoading(false);
    }
  };

  const testPrint = async () => {
    if (!selectedPrinter) {
      showToast("Select a printer first");
      return;
    }

    try {
      const result = await safeInvoke("printer:test", {
        printer: selectedPrinter,
        layout: "4x6", // safe booth layout for test output
        paperSize,
        colorMode: printColorMode,
        quality: printQuality,
        orientation: printOrientation,
        copies: printCopies,
        duplexMode: printDuplexMode,
        dpi: printDpi,
        usePrinterDefaults,
      });

      if (result?.ok === false) {
        showToast(result.error || "Test print failed");
        return;
      }

      showToast("Test print sent");
    } catch (err) {
      console.error("testPrint failed", err);
      showToast("Test print failed");
    }
  };

  /* -------- Storage -------- */
  const [storagePath, setStoragePath] = useState("");
  const [autoDeleteDays, setAutoDeleteDays] = useState(14);
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageStatusText, setStorageStatusText] = useState("No storage folder selected");
  const [storageInfo, setStorageInfo] = useState(null);

  const loadStorageInfo = async (pathOverride = storagePath) => {
    if (!pathOverride) {
      setStorageInfo(null);
      setStorageStatusText("No storage folder selected");
      return;
    }

    try {
      const info = await safeInvoke("storage:info", pathOverride);

      if (!info) {
        setStorageInfo(null);
        setStorageStatusText("Storage inspection unavailable");
        return;
      }

      if (info.ok === false) {
        setStorageInfo(null);
        setStorageStatusText(info.error || "Unable to validate storage folder");
        return;
      }

      setStorageInfo(info);
      setStorageStatusText(info.message || "Storage folder checked");
    } catch (err) {
      console.error("loadStorageInfo failed", err);
      setStorageInfo(null);
      setStorageStatusText("Unable to validate storage folder");
    }
  };

  const selectStoragePath = async () => {
    setStorageLoading(true);
    try {
      const path = await window.electron.invoke("storage:select");
      if (typeof path !== "string" || !path) return;

      setStoragePath(path);
      await loadStorageInfo(path);

      const nextSettings = sanitizeSettings({
        selectedCameraId,
        mirrorCamera,
        cameraResolution,
        cameraWidth,
        cameraHeight,
        facingMode,
        shareCameraModel,
        cameraSource,
        usbCameraExposure,
        selectedPrinter,
        paperSize,
        printCopies,
        printColorMode,
        printQuality,
        printOrientation,
        printDuplexMode,
        printDpi,
        usePrinterDefaults,
        storagePath: path,
        autoDeleteDays,
        dimWhenIdle,
        idleTimeout,
        launchOnStartup,
        autoRestart,
        autoUpdateEnabled,
        countdown,
        retakeLimit,
        screenTimers,
        numberOfShots,
        flashEnabled,
        soundEnabled,
        language,
        price,
        appMode,
        timersEnabled,
        consentEnabled,
        guestFlow,
        guestExperience,
        storageChoiceEnabled,
        galleryOptionDisabled,
        operatorStorageEnabled,
        operatorStorageLabel,
        operatorStorageUrl,
        operatorStorageApiKey,
        rental: {
          timerEnabled: rentalTimerEnabled,
          timerHours: rentalTimerHours,
          sessionLimitEnabled: rentalSessionLimitEnabled,
          sessionLimit: rentalSessionLimit,
          offlineModeEnabled,
          autoSaveTarget,
          endSessionSummaryEnabled,
        },
        business: {
          activeProvider,
          paymentEnabled,
          payment: { providers: { ...paymentProviders }, stripeProviders: { ...stripeProviders }, xenditProviders: { ...xenditProviders }, paypalProviders: { ...paypalProviders }, cashMode, operatorPinHash, gcashStaticQrDataUrl },
          pricing: {
            model: pricingModel,
            pricePerSession,
            additionalPrintPrice,
            extraCopiesEnabled,
            currency,
            taxEnabled,
            taxRate,
          },
        },
      });

      localStorage.setItem("boothSettings", JSON.stringify(nextSettings));
      await native?.setSettings?.(nextSettings);

      showToast("Storage folder updated");
    } catch (err) {
      console.error("selectStoragePath failed", err);
      setStorageStatusText("Failed to choose storage folder");
      showToast("Failed to choose folder");
    } finally {
      setStorageLoading(false);
    }
  };

  const runStorageCleanup = async () => {
    try {
      const result = await safeInvoke("storage:cleanup", {
        path: storagePath,
        autoDeleteDays,
      });

      if (!result) {
        showToast("Storage cleanup is unavailable");
        return;
      }

      if (result.ok === false) {
        showToast(result.error || "Cleanup failed");
        return;
      }

      showToast(result.message || "Storage cleanup completed");
      await loadStorageInfo();
    } catch (err) {
      console.error("runStorageCleanup failed", err);
      showToast("Cleanup failed");
    }
  };

  /* -------- General / Idle -------- */
  const [dimWhenIdle, setDimWhenIdle] = useState(true);
  const [idleTimeout, setIdleTimeout] = useState(60);
  const [cameraWidth, setCameraWidth] = useState(1920);
  const [cameraHeight, setCameraHeight] = useState(1080);
  const [facingMode, setFacingMode] = useState("user");

  const handleIdleTimeoutChange = (value) => {
    setIdleTimeout(clamp(value, 5, 3600, 60));
  };

  const generalStatusText = !dimWhenIdle
    ? "Idle dimming is disabled"
    : `Screen dims after ${idleTimeout} seconds of inactivity`;

  /* -------- Audit & Logs -------- */
  const [logsLoading, setLogsLoading] = useState(false);
  const [lastExportedLogPath, setLastExportedLogPath] = useState("");
  const [logsStatusText, setLogsStatusText] = useState("Ready to export logs");

  const exportLogs = async () => {
    setLogsLoading(true);

    try {
      const logPath = await window.electron.invoke("log:export");

      if (!logPath) {
        setLogsStatusText("Log export cancelled");
        return;
      }

      setLastExportedLogPath(logPath);
      setLogsStatusText("Logs exported successfully");
      showToast(`Logs exported: ${logPath}`);
    } catch (err) {
      console.error("exportLogs failed", err);
      setLogsStatusText("Log export failed");
      showToast("Failed to export logs");
    } finally {
      setLogsLoading(false);
    }
  };

  const clearLogs = async () => {
    try {
      const result = await safeInvoke("log:clear");
      if (result?.ok === false) {
        showToast(result.error || "Failed to clear logs");
        return;
      }

      setLogsStatusText("Logs cleared");
      showToast("Logs cleared");
    } catch (err) {
      console.error("clearLogs failed", err);
      showToast("Failed to clear logs");
    }
  };

  /* -------- Startup & Recovery -------- */
  const [systemLoading, setSystemLoading] = useState(false);
  const [updateStatusText, setUpdateStatusText] = useState("No update check yet");
  const [updateState, setUpdateState] = useState("idle");
  const updateStateRef = useRef("idle");
  useEffect(() => { updateStateRef.current = updateState; }, [updateState]);
  const [updatePercent, setUpdatePercent] = useState(0);
  const [cacheStatusText, setCacheStatusText] = useState("Cache status unknown");
  const [launchOnStartup, setLaunchOnStartup] = useState(true);

  // The operating system is the source of truth for this toggle, so read it
  // back rather than trusting saved settings. Re-run whenever Settings is
  // opened so the state shown is current, not whatever it was at launch.
  const syncLaunchOnStartup = useCallback(async () => {
    try {
      const result = await window.electron?.invoke?.("startup:get");
      if (typeof result?.enabled === "boolean") {
        setLaunchOnStartup(result.enabled);
      }
    } catch (err) {
      console.error("startup:get failed", err);
    }
  }, []);

  useEffect(() => { syncLaunchOnStartup(); }, [syncLaunchOnStartup]);

  useEffect(() => {
    if (activeMain === "settings") syncLaunchOnStartup();
  }, [activeMain, activeSettingsTab, syncLaunchOnStartup]);

  const toggleLaunchOnStartup = async (enabled) => {
    try {
      setLaunchOnStartup(enabled);
      const result = await window.electron.invoke("startup:set", enabled);

      if (result?.ok === false) {
        setLaunchOnStartup(!enabled);
        showToast(result.error || "Failed to update startup setting");
      }
    } catch (err) {
      console.error("toggleLaunchOnStartup failed", err);
      setLaunchOnStartup(!enabled);
      showToast("Failed to update startup setting");
    }
  };

  const [autoRestart, setAutoRestart] = useState(true);

  // Photuna supports far more camera models than can be tested in house, so
  // booths report which model they used and whether it actually worked. Only the
  // camera's make and model leave the booth — never a guest, event or photo.
  const [shareCameraModel, setShareCameraModel] = useState(true);

  /* -------- Save Settings -------- */
  // Machine-level settings describe THIS booth (its camera, printer, storage,
  // system prefs) so they are mirrored onto every event — PhotoBooth reads
  // them from event.settings. Everything not listed here is event-level
  // (flow, pricing, business, rental) and must only touch the current event,
  // otherwise saving settings once flattens every event to look identical.
  const MACHINE_LEVEL_SETTING_KEYS = [
    // Camera
    "selectedCameraId", "mirrorCamera", "cameraResolution",
    "cameraWidth", "cameraHeight", "facingMode", "cameraSource", "usbCameraExposure",
    "shareCameraModel",
    // Printing
    "selectedPrinter", "paperSize", "printCopies", "printColorMode",
    "printQuality", "printOrientation", "printDuplexMode", "printDpi",
    "usePrinterDefaults",
    // Storage
    "storagePath", "autoDeleteDays",
    // General
    "dimWhenIdle", "idleTimeout",
    // System
    "launchOnStartup", "autoRestart", "autoUpdateEnabled",
    // Booth identity
    "boothIdentityName", "boothLocation", "operatorName",
  ];

  const saveSettings = async () => {
    const rawSettings = {
      // CAMERA
      selectedCameraId,
      mirrorCamera,
      cameraResolution,
      cameraWidth,
      cameraHeight,
      facingMode,
      cameraSource,
      usbCameraExposure,
      shareCameraModel,

      // CAPTURE
      flashEnabled,
      soundEnabled,

      // PRINTING
      selectedPrinter,
      paperSize,
      printCopies: clamp(printCopies, 1, 20, 1),
      printColorMode,
      printQuality,
      printOrientation,
      printDuplexMode,
      printDpi,
      usePrinterDefaults,

      // STORAGE
      storagePath,
      autoDeleteDays,

      // GENERAL
      dimWhenIdle,
      idleTimeout,

      // SYSTEM
      launchOnStartup,
      autoRestart,
      autoUpdateEnabled,

      // BOOTH IDENTITY
      boothIdentityName,
      boothLocation,
      operatorName,

      // EXISTING BOOTH FLOW SETTINGS
      countdown,
      retakeLimit,
      screenTimers,
      numberOfShots,
      language,
      price,
      appMode,
      timersEnabled,
      consentEnabled,
      guestFlow,
      guestExperience,
      rental: {
        timerEnabled: rentalTimerEnabled,
        timerHours: rentalTimerHours,
        sessionLimitEnabled: rentalSessionLimitEnabled,
        sessionLimit: rentalSessionLimit,
        offlineModeEnabled,
        autoSaveTarget,
        endSessionSummaryEnabled,
      },
      business: {
        activeProvider,
        paymentEnabled,
        payment: { providers: { ...paymentProviders }, stripeProviders: { ...stripeProviders }, xenditProviders: { ...xenditProviders }, paypalProviders: { ...paypalProviders } },
        pricing: {
          model: pricingModel,
          pricePerSession,
          additionalPrintPrice,
          extraCopiesEnabled,
          currency,
          taxEnabled,
          taxRate,
        },
      },
    };

    const settings = sanitizeSettings(rawSettings);

    localStorage.setItem("boothSettings", JSON.stringify(settings));
    await native?.setSettings?.(settings);

    pushSettings({ settings });

    // Re-apply sanitized values to state so UI immediately reflects clamped values
    setPrintCopies(settings.printCopies);
    setPrintDpi(settings.printDpi);
    setCountdown(settings.countdown);
    setRetakeLimit(settings.retakeLimit);
    setNumberOfShots(settings.numberOfShots);
    setIdleTimeout(settings.idleTimeout);
    setAutoDeleteDays(settings.autoDeleteDays);
    setBoothIdentityName(settings.boothIdentityName ?? "");
    setBoothLocation(settings.boothLocation ?? "");
    setOperatorName(settings.operatorName ?? "");

    // Appearance & Alerts renders inside Settings, so the main Save owns it too
    // rather than the panel carrying its own Save button. It persists to a
    // different store (account preferences), hence the separate call.
    try { await window.electron?.saveAccountPreferences?.(accountPreferences); } catch {}

    notify(showToast, "Settings saved");

    // Mirror machine-level settings onto every event so PhotoBooth (which reads
    // event.settings) picks up this booth's camera/printer/storage config.
    // Event-level settings are applied ONLY to the current event.
    if (events.length > 0) {
      const machineSettings = {};
      for (const key of MACHINE_LEVEL_SETTING_KEYS) {
        if (key in settings) machineSettings[key] = settings[key];
      }

      const updatedEvents = events.map((e) => {
        const merged = { ...(e.settings ?? {}), ...machineSettings };
        // The event being edited also receives the event-level settings
        return e.id === currentEvent?.id
          ? { ...e, settings: { ...merged, ...settings } }
          : { ...e, settings: merged };
      });
      await persistEvents(updatedEvents);

      if (currentEvent) {
        setCurrentEvent((prev) => prev ? { ...prev, settings: { ...(prev.settings ?? {}), ...settings } } : prev);
      }
    }
  };

  useEffect(() => {
    if (activeMain === "settings" && activeSettingsTab === "printing") {
      refreshPrinters();
    }
  }, [activeMain, activeSettingsTab]);

  useEffect(() => {
    if (selectedPrinter) {
      loadPrinterCapabilities(selectedPrinter);
      checkPrinterHealth({ silent: true });
    } else {
      setPrinterCapabilities(null);
      setPrinterOnline(false);
      setPrinterStatusText("No printer selected");
    }
  }, [selectedPrinter]);

  const loadSettingsFromStorage = useCallback(async () => {
    try {
      let s = null;

      if (native?.getSettings && identity?.userId) {
        const result = await native.getSettings({ userId: identity.userId });
        if (result && Object.keys(result).length > 0) {
          s = result;
        }
      }

      if (!s) {
        const saved = localStorage.getItem("boothSettings");
        if (!saved) return;
        s = JSON.parse(saved);
      }

      if (!s || Object.keys(s).length === 0) return;

      // CAMERA
      setSelectedCameraId(s.selectedCameraId ?? "");
      setMirrorCamera(s.mirrorCamera ?? false);
      setCameraResolution(s.cameraResolution ?? "1080p");
      setCameraWidth(s.cameraWidth ?? 1920);
      setCameraHeight(s.cameraHeight ?? 1080);
      setFacingMode(s.facingMode ?? "user");
      setCameraSource(s.cameraSource === "usb" ? "usb" : "webcam");
      setUsbCameraExposure(s.usbCameraExposure && typeof s.usbCameraExposure === "object" ? s.usbCameraExposure : {});
      setShareCameraModel(s.shareCameraModel !== false);

      // CAPTURE
      setFlashEnabled(s.flashEnabled ?? true);
      setSoundEnabled(s.soundEnabled ?? true);

      // PRINTING
      setSelectedPrinter(s.selectedPrinter ?? "");
      setPaperSize(s.paperSize ?? "4x6");
      setPrintCopies(s.printCopies ?? 1);
      setPrintColorMode(s.printColorMode ?? "color");
      setPrintQuality(s.printQuality ?? "high");
      setPrintOrientation(s.printOrientation ?? "landscape");
      setPrintDuplexMode(s.printDuplexMode ?? "simplex");
      setPrintDpi(s.printDpi ?? 300);
      setUsePrinterDefaults(s.usePrinterDefaults ?? false);

      // STORAGE
      setStoragePath(asStoragePath(s.storagePath));
      setAutoDeleteDays(s.autoDeleteDays ?? 14);

      // GENERAL
      setDimWhenIdle(s.dimWhenIdle ?? true);
      setIdleTimeout(s.idleTimeout ?? 60);
      setLanguage(s.language ?? "en");

      // BOOTH IDENTITY
      setBoothIdentityName(s.boothIdentityName ?? "");
      setBoothLocation(s.boothLocation ?? "");
      setOperatorName(s.operatorName ?? "");

      // SYSTEM
      // launchOnStartup is deliberately NOT restored from saved settings — the
      // operating system is the source of truth and syncLaunchOnStartup() owns
      // it. Restoring a stale saved value here made the toggle read "Enabled"
      // while Windows had no startup entry at all.
      setAutoRestart(s.autoRestart ?? true);
      setAutoUpdateEnabled(s.autoUpdateEnabled ?? true);

      // FLOW
      setCountdown(s.countdown ?? 5);
      setRetakeLimit(s.retakeLimit ?? 0);
      setScreenTimers(s.screenTimers ?? DEFAULT_SCREEN_TIMERS);
      setNumberOfShots(s.numberOfShots ?? 3);
      setPrice(s.price ?? 0);
      setAppMode(s.appMode ?? DEFAULT_APP_MODE);
      setTimersEnabled(s.timersEnabled ?? false);
      setConsentEnabled(s.consentEnabled ?? true);
      setGuestFlow(sanitizeGuestFlow(s.guestFlow));
      setGuestExperience(sanitizeGuestExperience(s.guestExperience));
      setStorageChoiceEnabled(s.storageChoiceEnabled ?? false);
      setGalleryOptionDisabled(s.galleryOptionDisabled ?? false);
      setOperatorStorageEnabled(s.operatorStorageEnabled ?? false);
      setOperatorStorageLabel(s.operatorStorageLabel ?? "Our Storage");
      setOperatorStorageUrl(s.operatorStorageUrl ?? "");
      setOperatorStorageApiKey(s.operatorStorageApiKey ?? "");

      // RENTAL
      setRentalTimerEnabled(s.rental?.timerEnabled ?? DEFAULT_RENTAL.timerEnabled);
      setRentalTimerHours(s.rental?.timerHours ?? DEFAULT_RENTAL.timerHours);
      setRentalSessionLimitEnabled(s.rental?.sessionLimitEnabled ?? DEFAULT_RENTAL.sessionLimitEnabled);
      setRentalSessionLimit(s.rental?.sessionLimit ?? DEFAULT_RENTAL.sessionLimit);
      setOfflineModeEnabled(s.rental?.offlineModeEnabled ?? DEFAULT_RENTAL.offlineModeEnabled);
      setAutoSaveTarget(s.rental?.autoSaveTarget ?? DEFAULT_RENTAL.autoSaveTarget);
      setEndSessionSummaryEnabled(s.rental?.endSessionSummaryEnabled ?? DEFAULT_RENTAL.endSessionSummaryEnabled);

      // BUSINESS
      setPaymentEnabled(s.business?.paymentEnabled ?? DEFAULT_BUSINESS.paymentEnabled);
      setActiveProvider(s.business?.activeProvider ?? null);
      setPaymentProviders(s.business?.payment?.providers ?? { ...DEFAULT_BUSINESS.payment.providers });
      setStripeProviders(s.business?.payment?.stripeProviders ?? { ...DEFAULT_STRIPE_PROVIDERS });
      setXenditProviders(s.business?.payment?.xenditProviders ?? { ...DEFAULT_XENDIT_PROVIDERS });
      setPaypalProviders(s.business?.payment?.paypalProviders ?? { ...DEFAULT_PAYPAL_PROVIDERS });
      setCashMode(s.business?.payment?.cashMode ?? "manual");
      setOperatorPinHash(getOperatorPinHash(s.business));
      setGcashStaticQrDataUrl(s.business?.payment?.gcashStaticQrDataUrl ?? "");
      setPricingModel(s.business?.pricing?.model ?? DEFAULT_BUSINESS.pricing.model);
      setPricePerSession(s.business?.pricing?.pricePerSession ?? DEFAULT_BUSINESS.pricing.pricePerSession);
      setAdditionalPrintPrice(s.business?.pricing?.additionalPrintPrice ?? DEFAULT_BUSINESS.pricing.additionalPrintPrice);
      setExtraCopiesEnabled(s.business?.pricing?.extraCopiesEnabled ?? DEFAULT_BUSINESS.pricing.extraCopiesEnabled);
      setCurrency(s.business?.pricing?.currency ?? DEFAULT_BUSINESS.pricing.currency);
      setTaxEnabled(s.business?.pricing?.taxEnabled ?? DEFAULT_BUSINESS.pricing.taxEnabled);
      setTaxRate(s.business?.pricing?.taxRate ?? DEFAULT_BUSINESS.pricing.taxRate);
    } catch (err) {
      console.error("Failed to restore settings", err);
    }
  }, [identity?.userId, native]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      // Probe hardware status quietly on startup so dashboard tiles
      // reflect the real state without requiring a visit to Settings.

      // Camera — skip entirely when running in a browser with no Electron bridge
      if (native) {
        try {
          const devices = (await native?.listCameras?.()) ?? [];
          if (!cancelled) {
            const normalized = normalizeCameraList(devices);
            setCameraList(normalized);
            if (normalized.length) {
              setCameraOnline(true);
              setCameraStatusText(`${normalized.length} camera${normalized.length > 1 ? "s" : ""} detected`);
            } else {
              setCameraOnline(false);
              setCameraStatusText("No cameras detected");
            }
          }
        } catch { if (!cancelled) { setCameraOnline(false); setCameraStatusText("Camera check failed"); } }
      }

      // Read saved settings once for printer + storage probes
      let saved = null;
      try {
        if (native?.getSettings && identity?.userId) {
          saved = await native.getSettings({ userId: identity.userId });
        }
        if (!saved) {
          try { saved = JSON.parse(localStorage.getItem("boothSettings") || "{}"); } catch {}
        }
      } catch {}

      // Printer
      try {
        const savedPrinter = saved?.selectedPrinter;
        if (savedPrinter && !cancelled) {
          const status = await safeInvoke("printer:status", savedPrinter);
          if (!cancelled) {
            const online = !!status?.online;
            setPrinterOnline(online);
            setPrinterStatusText(status?.message || (online ? "Printer is online" : "Printer is offline"));
          }
        }
      } catch { if (!cancelled) { setPrinterOnline(false); setPrinterStatusText("Printer check failed"); } }

      // Storage
      try {
        const savedStoragePath = asStoragePath(saved?.storagePath);
        if (savedStoragePath && !cancelled) {
          await loadStorageInfo(savedStoragePath);
        }
      } catch { /* silent */ }
    })();

    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activeMain === "settings" && activeSettingsTab === "camera") {
      refreshCameras();
    }
  }, [activeMain, activeSettingsTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const rawPlan = license?.plan ?? gating?.plan ?? null;
  const plan = rawPlan === "pro_yearly" ? "yearly"
    : rawPlan === "pro_monthly" ? "monthly"
    : rawPlan === "pro" ? "monthly"
    : rawPlan;
  const planDisplayName = plan === "yearly" ? "Pro Yearly"
    : plan === "monthly" ? "Pro Monthly"
    : plan === "trial" ? "Trial"
    : "Free";
  const ent = license?.entitlements ?? {};
  const expiresAt = license?.expiresAt ?? 0;
  const eventLimit = Number(gating?.maxEvents || ent?.maxEvents || 1);
  const templateLimit = Number(gating?.templates || ent?.templates || 3);
  // Signature Collection designs are an included perk, so they never use up
  // the plan's template allowance.
  const countedTemplateCount = templates.filter((t) => !isSignatureId(t?.id)).length;
  const galleryAddonEnabled = Boolean(gating?.galleryEnabled || gating?.galleryAddon || ent?.galleryEnabled || ent?.galleryAddon);
  const settingsToSave = sanitizeSettings({
    selectedCameraId,
    mirrorCamera,
    cameraResolution,
    cameraWidth,
    cameraHeight,
    facingMode,
    shareCameraModel,
    selectedPrinter,
    paperSize,
    printCopies,
    printColorMode,
    printQuality,
    printOrientation,
    printDuplexMode,
    printDpi,
    usePrinterDefaults,
    storagePath,
    autoDeleteDays,
    dimWhenIdle,
    idleTimeout,
    launchOnStartup,
    autoRestart,
    autoUpdateEnabled,
    countdown,
    retakeLimit,
    screenTimers,
    numberOfShots,
    flashEnabled,
    soundEnabled,
    language,
    price,
    appMode,
    timersEnabled,
    consentEnabled,
    guestFlow,
    guestExperience,
    storageChoiceEnabled,
    galleryOptionDisabled,
    operatorStorageEnabled,
    operatorStorageLabel,
    operatorStorageUrl,
    operatorStorageApiKey,
    rental: {
      timerEnabled: rentalTimerEnabled,
      timerHours: rentalTimerHours,
      sessionLimitEnabled: rentalSessionLimitEnabled,
      sessionLimit: rentalSessionLimit,
      offlineModeEnabled,
      autoSaveTarget,
      endSessionSummaryEnabled,
    },
    business: {
      activeProvider,
      paymentEnabled,
      payment: { providers: { ...paymentProviders }, stripeProviders: { ...stripeProviders }, xenditProviders: { ...xenditProviders }, paypalProviders: { ...paypalProviders }, cashMode, operatorPinHash, gcashStaticQrDataUrl },
      pricing: {
        model: pricingModel,
        pricePerSession,
        additionalPrintPrice,
        extraCopiesEnabled,
        currency,
        taxEnabled,
        taxRate,
      },
    },
  });

  // Define trial eligibility:
  // Eligible only if not on paid plan and not redeemed/expired
  const hasPaidPlan = plan === "monthly" || plan === "yearly";
  // Billing opens on the current plan and history; the plan comparison is for
  // choosing, so a paid account sees it only after "Change plan".
  const [showPlanOptions, setShowPlanOptions] = useState(false);
  const alreadyRedeemedOrExpired =
    Boolean(license?.trialRedeemed) || Boolean(license?.trialExpired);
  const trialEligible = !hasPaidPlan && !alreadyRedeemedOrExpired;
  // Payment gateway availability
  const anyProviderConfigured = paymongoConfigured || stripeConfigured || xenditConfigured || paypalConfigured;
  // The open event's gateway and currency, as currently edited.
  const sessionPaymentProblem = paymentSetupProblem({ appMode, paymentEnabled, gateway: activeProvider, currency, cash: !!paymentProviders?.cash });
  // While a gateway is chosen, the currency picker offers only what it can take.
  const currencyLockedTo = appMode === "business" && paymentEnabled && activeProvider ? activeProvider : null;

  const activeProviderIsTest =
    (activeProvider === "paymongo" && paymongoTestMode) ||
    (activeProvider === "xendit" && xenditTestMode) ||
    (activeProvider === "paypal" && paypalSandboxMode);

  async function fallbackRedeemTrial() {
    if (typeof licensingApi.redeemTrial === "function") return licensingApi.redeemTrial();
    throw new Error("redeemTrial is not available.");
  }

  async function fallbackLicenseStatus() {
    if (typeof licensingApi.licenseStatus === "function") return licensingApi.licenseStatus();
    throw new Error("licenseStatus is not available.");
  }

  // 1) Extract your existing initial fetch into a function
  const loadPersisted = React.useCallback(async (userId) => {
    if (!native || !userId) return;
    const ctx = { userId };

    // No early paint from the local file: the dashboard stays on its skeleton
    // until the sync below has finished, so it renders once, with current data.
    // Sync from Supabase — captures the return value so we can use it as a
    // fallback below without making a second round-trip.
    initSettingsSync(userId);
    let sbData = null;
    try { sbData = await pullSettings(); } catch { }

    try {
      const [
        persistedEvents, appearance, settings,
        persistedTemplates, persistedFrames, persistedTones, persistedPalettes,
        currentEventId, currentSubTab, persistedActiveMain
      ] = await Promise.all([
        native.getEvents?.(ctx),   // re-read — pullSettings may have written new events
        native.getAppearance?.(ctx),
        native.getSettings?.(ctx),
        native.getTemplates?.(ctx),
        native.getFrames?.(ctx),
        native.getTones?.(ctx),
        native.getPalettes?.(ctx),
        native.getCurrentEventId?.(),
        native.getCurrentSubTab?.(),
        native.getActiveMain?.(),
      ]);

      // Prefer the freshly-read local file; if it is still empty (first login on
      // this machine), use the Supabase data already fetched by pullSettings.
      let resolvedEvents = Array.isArray(persistedEvents) ? persistedEvents : [];
      if (resolvedEvents.length === 0 && Array.isArray(sbData?.events) && sbData.events.length > 0) {
        resolvedEvents = sbData.events;
        native?.setEvents?.(resolvedEvents, ctx).catch(() => {});
      }
      // Only update if we have events, or the fast path also found nothing
      // (avoids overwriting the fast-path state with an empty array).
      if (resolvedEvents.length > 0) setEvents(resolvedEvents);

      // Appearance
      if (appearance) {
        setLogoSize(appearance.logoSize ?? 100);
        setLogoPath(appearance.logoPath ? { url: appearance.logoPath, name: "logo", previewUrl: appearance.logoPath } : null);
        setBackgroundMediaPath(
          appearance.backgroundMediaPath
            ? {
              url: appearance.backgroundMediaPath,
              name: appearance.backgroundMediaName ?? "background",
              previewUrl: appearance.backgroundMediaPath,
              mime: appearance.backgroundMediaMime ?? "",
            }
            : null
        );
        setBackgroundType(appearance.backgroundType ?? "media");
        setBoothName(appearance.boothName ?? "");
        setBoothSlogan(appearance.boothSlogan ?? "");
        setContactEmail(appearance.contactEmail ?? "");
        setHeaderFont(appearance.headerFont ?? "Inter");
        setGeneralFont(appearance.generalFont ?? "Inter");
        setHeaderFontColor(appearance.headerFontColor ?? "#111827");
        setGeneralFontColor(appearance.generalFontColor ?? "#374151");
        setBgColor(appearance.bgColor ?? "#ffffff");
        setButtonBgColor(appearance.buttonBgColor ?? ACCENT_COLOR);
        setButtonHoverColor(appearance.buttonHoverColor ?? "#5348ff");
        setbuttonFont(appearance.buttonFont ?? "Inter");
        setButtonFontColor(appearance.buttonFontColor ?? "#ffffff");
        setStartButtonHidden(!!appearance.startButtonHidden);
        setStartButtonText(appearance.startButtonText ?? "Tap to Start");
        setSelectedBgColorId(appearance.selectedBgColorId ?? null);
      }

      // Settings
      if (settings) {
        // Camera
        setSelectedCameraId(settings.selectedCameraId ?? "");
        setMirrorCamera(settings.mirrorCamera ?? false);
        setCameraResolution(settings.cameraResolution ?? "1080p");
        setCameraWidth(settings.cameraWidth ?? 1920);
        setCameraHeight(settings.cameraHeight ?? 1080);
        setFacingMode(settings.facingMode ?? "user");
        setCameraSource(settings.cameraSource === "usb" ? "usb" : "webcam");
        setUsbCameraExposure(settings.usbCameraExposure && typeof settings.usbCameraExposure === "object" ? settings.usbCameraExposure : {});
        setShareCameraModel(settings.shareCameraModel !== false);

        // Capture
        setFlashEnabled(settings.flashEnabled ?? true);
        setSoundEnabled(settings.soundEnabled ?? true);

        // Printing
        setSelectedPrinter(settings.selectedPrinter ?? "");
        setPaperSize(settings.paperSize ?? "4x6");
        setPrintCopies(settings.printCopies ?? 1);
        setPrintColorMode(settings.printColorMode ?? "color");
        setPrintQuality(settings.printQuality ?? "high");
        setPrintOrientation(settings.printOrientation ?? "landscape");
        setPrintDuplexMode(settings.printDuplexMode ?? "simplex");
        setPrintDpi(settings.printDpi ?? 300);
        setUsePrinterDefaults(settings.usePrinterDefaults ?? false);

        // Storage
        setStoragePath(asStoragePath(settings.storagePath));
        setAutoDeleteDays(settings.autoDeleteDays ?? 14);

        // General
        setDimWhenIdle(settings.dimWhenIdle ?? true);
        setIdleTimeout(settings.idleTimeout ?? 60);
        setLanguage(settings.language ?? "en");

        // Booth identity
        setBoothIdentityName(settings.boothIdentityName ?? "");
        setBoothLocation(settings.boothLocation ?? "");
        setOperatorName(settings.operatorName ?? "");

        // System
        // launchOnStartup intentionally omitted — see syncLaunchOnStartup().
        // The OS state is authoritative; a saved value here would overwrite it.
        setAutoRestart(settings.autoRestart ?? true);
        setAutoUpdateEnabled(settings.autoUpdateEnabled ?? true);

        // Flow
        setCountdown(settings.countdown ?? 5);
        setRetakeLimit(settings.retakeLimit ?? 0);
        setScreenTimers(settings.screenTimers ?? DEFAULT_SCREEN_TIMERS);
        setNumberOfShots(settings.numberOfShots ?? 3);
        setPrice(settings.price ?? 0);
        setAppMode(settings.appMode ?? DEFAULT_APP_MODE);
        setTimersEnabled(settings.timersEnabled ?? false);
        setConsentEnabled(settings.consentEnabled ?? true);
        setGuestFlow(sanitizeGuestFlow(settings.guestFlow));
        setGuestExperience(sanitizeGuestExperience(settings.guestExperience));
        setStorageChoiceEnabled(settings.storageChoiceEnabled ?? false);
        setGalleryOptionDisabled(settings.galleryOptionDisabled ?? false);
        setOperatorStorageEnabled(settings.operatorStorageEnabled ?? false);
        setOperatorStorageLabel(settings.operatorStorageLabel ?? "Our Storage");
        setOperatorStorageUrl(settings.operatorStorageUrl ?? "");
        setOperatorStorageApiKey(settings.operatorStorageApiKey ?? "");

        // Rental
        const rental = settings.rental ?? {};
        setRentalTimerEnabled(rental.timerEnabled ?? DEFAULT_RENTAL.timerEnabled);
        setRentalTimerHours(rental.timerHours ?? DEFAULT_RENTAL.timerHours);
        setRentalSessionLimitEnabled(rental.sessionLimitEnabled ?? DEFAULT_RENTAL.sessionLimitEnabled);
        setRentalSessionLimit(rental.sessionLimit ?? DEFAULT_RENTAL.sessionLimit);
        setOfflineModeEnabled(rental.offlineModeEnabled ?? DEFAULT_RENTAL.offlineModeEnabled);
        setAutoSaveTarget(rental.autoSaveTarget ?? DEFAULT_RENTAL.autoSaveTarget);
        setEndSessionSummaryEnabled(rental.endSessionSummaryEnabled ?? DEFAULT_RENTAL.endSessionSummaryEnabled);

        // Business
        const business = settings.business ?? {};
        setPaymentEnabled(business.paymentEnabled ?? DEFAULT_BUSINESS.paymentEnabled);
        setActiveProvider(business.activeProvider ?? null);
        setPaymentProviders(business.payment?.providers ?? { ...DEFAULT_BUSINESS.payment.providers });
        setStripeProviders(business.payment?.stripeProviders ?? { ...DEFAULT_STRIPE_PROVIDERS });
        setXenditProviders(business.payment?.xenditProviders ?? { ...DEFAULT_XENDIT_PROVIDERS });
        setPaypalProviders(business.payment?.paypalProviders ?? { ...DEFAULT_PAYPAL_PROVIDERS });
        setCashMode(business.payment?.cashMode ?? "manual");
        setOperatorPinHash(getOperatorPinHash(business));
        const pricing = business.pricing ?? DEFAULT_BUSINESS.pricing;
        setPricingModel(pricing.model ?? DEFAULT_BUSINESS.pricing.model);
        setPricePerSession(pricing.pricePerSession ?? DEFAULT_BUSINESS.pricing.pricePerSession);
        setAdditionalPrintPrice(pricing.additionalPrintPrice ?? DEFAULT_BUSINESS.pricing.additionalPrintPrice);
        setExtraCopiesEnabled(pricing.extraCopiesEnabled ?? DEFAULT_BUSINESS.pricing.extraCopiesEnabled);
        setCurrency(pricing.currency ?? DEFAULT_BUSINESS.pricing.currency);
        setTaxEnabled(pricing.taxEnabled ?? DEFAULT_BUSINESS.pricing.taxEnabled);
        setTaxRate(pricing.taxRate ?? DEFAULT_BUSINESS.pricing.taxRate);
      }

      // Templates / Frames / Tones / Palettes
      // Start with what's in the local store
      let resolvedTemplates = Array.isArray(persistedTemplates) ? [...persistedTemplates] : [];
      let resolvedFrames = Array.isArray(persistedFrames) ? [...persistedFrames] : [];

      // Recover any templates/frames that are referenced by events but missing from the
      // library (can happen after Supabase overwrites before the local-wins fix was applied).
      // Sources: (1) previewMeta snapshot stored in the event, (2) DEFAULT_TEMPLATES/FRAMES by id.
      if (Array.isArray(persistedEvents)) {
        const localTplIds = new Set(resolvedTemplates.map((t) => String(t.id)));
        const localFrmIds = new Set(resolvedFrames.map((f) => String(f.id)));
        const defaultTplById = new Map(DEFAULT_TEMPLATES.map((t) => [String(t.id), t]));
        const defaultFrmById = new Map(DEFAULT_FRAMES.map((f) => [String(f.id), f]));
        const recovered = [];
        const recoveredFrames = [];

        for (const ev of persistedEvents) {
          for (const at of (ev.appliedTemplates ?? [])) {
            if (localTplIds.has(String(at.id))) continue;
            if (at.previewMeta) {
              // Preferred: restore from the event's own previewMeta snapshot
              recovered.push({ id: at.id, name: at.name, previewMeta: at.previewMeta, isDefault: String(at.id).startsWith('default-') });
            } else if (defaultTplById.has(String(at.id))) {
              // Fallback: restore from the built-in defaults (for default- prefixed templates)
              recovered.push(defaultTplById.get(String(at.id)));
            }
            localTplIds.add(String(at.id));
          }
          for (const af of (ev.appliedFrames ?? [])) {
            if (localFrmIds.has(String(af.id))) continue;
            if (defaultFrmById.has(String(af.id))) {
              // Frame SVG data isn't stored in events — restore from built-in defaults
              recoveredFrames.push(defaultFrmById.get(String(af.id)));
            }
            localFrmIds.add(String(af.id));
          }
        }

        if (recovered.length > 0) {
          resolvedTemplates = [...resolvedTemplates, ...recovered];
          // Persist the recovered templates so they survive next reload
          native?.setTemplates?.(resolvedTemplates, ctx).catch?.(() => {});
        }
        if (recoveredFrames.length > 0) {
          resolvedFrames = [...resolvedFrames, ...recoveredFrames];
          native?.setFrames?.(resolvedFrames, ctx).catch?.(() => {});
        }
      }

      setTemplates(resolvedTemplates);
      setFrames(resolvedFrames);
      if (Array.isArray(persistedTones)) setTones(persistedTones);
      if (Array.isArray(persistedPalettes)) setPalettes(persistedPalettes);

      // A reload always closes the open event and lands on Home. Restoring the
      // last event and tab meant a reload dropped the operator back into
      // whatever screen they were on, with an event still open; starting from
      // a known state is both predictable and the reliable way back to Home.
      // currentEventId / currentSubTab / activeMain are still persisted for the
      // booth, they are just not used to restore the dashboard here.
      setCurrentEvent(null);
      setActiveMain("home");
      setActiveSub("branding");
      // hydrated is set by the boot effect once this and the account data have
      // both finished.
    } catch (err) {
      console.error('loadPersisted error', err);
    }
  }, [native]);

  // Lightweight reload for templates and frames only — no full hydration cycle.
  const reloadLibrary = React.useCallback(async () => {
    if (!native || !identity?.userId) return;
    const ctx = { userId: identity.userId };
    setLibraryReloading(true);
    try {
      const [fetchedTemplates, fetchedFrames] = await Promise.all([
        native.getTemplates?.(ctx),
        native.getFrames?.(ctx),
      ]);
      if (Array.isArray(fetchedTemplates) && fetchedTemplates.length > 0) setTemplates(fetchedTemplates);
      if (Array.isArray(fetchedFrames) && fetchedFrames.length > 0) setFrames(fetchedFrames);
    } catch (err) {
      console.warn('[reloadLibrary] failed:', err);
    } finally {
      setLibraryReloading(false);
    }
  }, [native, identity?.userId]);

  /** Canvas refs (Templates editor) */
  const canvasRef = useRef(null);
  const pointerState = useRef({ mode: null, slotId: null, start: null, orig: null, handle: null });
  const rotatingRef = useRef(null);
  const avatarInputRef = useRef(null);

  const asSelectValue = (v) => (typeof v === 'string' ? v : v ?? '');

  /** Card classes */
  // UPDATED: composed tokens to be consistent with screenshot style
  const cardClass = `${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} p-4 mt-4 ${SHADOW_SOFT}`;
  const smallCardClass = `${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-3 ${SHADOW_SOFT}`;

  /** Light helpers */
  const showToast = (message, ms = 1600) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ms);
  };

  // This is the function the editor expects:

  // Save from TemplateEditor (persists multi-frame selection + optional apply)
  const handleSaveTemplatePayload = async (payload) => {
    if (!editingTemplate && Number.isFinite(templateLimit) && templateLimit > 0 && countedTemplateCount >= templateLimit) {
      showToast(`Template limit reached for your current plan (${templateLimit}).`);
      return;
    }

    const pm = payload?.previewMeta ?? {};
    const nextPreviewMeta = {
      ...pm,
      attachedFrameIds: Array.isArray(pm.attachedFrameIds) ? pm.attachedFrameIds : [],
      activeFrameId: pm.activeFrameId ?? null,
    };

    let nextTemplates = templates;
    let templateRef = null;

    if (editingTemplate) {
      templateRef = {
        id: editingTemplate.id,
        name: payload.name,
        previewMeta: nextPreviewMeta,
      };

      nextTemplates = templates.map((t) =>
        t.id === editingTemplate.id
          ? { ...t, name: payload.name, previewMeta: nextPreviewMeta }
          : t
      );
    } else {
      const newTemplate = {
        id: crypto.randomUUID(),
        name: payload.name,
        previewMeta: nextPreviewMeta,
      };

      templateRef = {
        id: newTemplate.id,
        name: newTemplate.name,
        previewMeta: nextPreviewMeta,
      };

      nextTemplates = [...templates, newTemplate];
    }

    let nextEvents = null;

    // Events keep their own copy of each applied template, and the booth reads
    // that copy. Saving an edit refreshes it in every event already using the
    // template, so slot changes and designs reach the booth without re-applying.
    if (editingTemplate && templateRef) {
      let changed = false;
      const refreshed = events.map((e) => {
        if (!e.appliedTemplates?.some((t) => t.id === templateRef.id)) return e;
        changed = true;
        return {
          ...e,
          appliedTemplates: e.appliedTemplates.map((t) =>
            t.id === templateRef.id ? { ...t, name: templateRef.name, previewMeta: templateRef.previewMeta } : t
          ),
        };
      });
      if (changed) nextEvents = refreshed;
    }

    if (payload.applyToCurrentEvent && currentEvent && templateRef) {
      const base = nextEvents ?? events;
      const ev = JSON.parse(JSON.stringify(base.find((e) => e.id === currentEvent.id) ?? currentEvent));
      ev.appliedTemplates = ev.appliedTemplates ?? [];

      if (!ev.appliedTemplates.find((x) => x.id === templateRef.id)) {
        ev.appliedTemplates.push(templateRef);
      }

      nextEvents = base.map((e) => (e.id === ev.id ? ev : e));
    }

    await persistAll({
      nextTemplates,
      nextEvents,
    });

    if (payload.applyToCurrentEvent && currentEvent) {
      showToast?.("Template applied to current event");
    }

    setIsTemplateModalOpen(false);
    setEditingTemplate(null);
  };

  // ⬇️ Replace handleCanvasBackgroundPointerDown with:
  const handleCanvasBackgroundPointerDown = React.useCallback(
    (ev) => {
      const target = ev.target;
      const isInsideSlot = !!(target && target.closest && target.closest('[data-is-slot="true"]'));
      if (!isInsideSlot) {
        setSelectionIds([]);
        // Clear any active pointer interaction
        pointerState.current = { mode: null, slotId: null, start: null, orig: null, handle: null };
        try {
          ev.target?.releasePointerCapture?.(ev.pointerId);
        } catch { }
      }
    },
    [setSelectionIds]
  );

  const updateAccountField = (key, value) => {
    setAccountForm((prev) => ({ ...prev, [key]: value }));
  };

  const updatePasswordField = (key, value) => {
    setPasswordForm((prev) => ({ ...prev, [key]: value }));
  };

  const updateAccountPreference = (key, value) => {
    setAccountPreferences((prev) => ({ ...prev, [key]: value }));
  };

  const chooseBadgePhoto = () => {
    avatarInputRef.current?.click();
  };

  const handleAvatarFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset so the same file can be re-selected if needed
    e.target.value = "";

    setProfileSaving(true);
    try {
      // Upload through the embedded server (service role) so storage policies
      // and profile update both use admin credentials — no RLS surprises.
      const result = await licensingApi.uploadAvatar(file);
      const publicUrl = result?.avatar_url;
      // Append cache-buster so the browser reloads the new image
      const bustedUrl = publicUrl ? `${publicUrl}?t=${Date.now()}` : publicUrl;
      setAccountForm((prev) => ({ ...prev, badgePhoto: bustedUrl }));
      showToast?.("Badge photo updated");
    } catch (err) {
      console.error(err);
      showToast?.(err?.message || "Failed to save badge photo");
    } finally {
      setProfileSaving(false);
    }
  };

  const saveAccountProfile = async () => {
    if (!user?.id) return;
    setProfileSaving(true);

    try {
      const patch = {
        full_name: accountForm.displayName?.trim() || "",
        email: accountForm.email?.trim() || "",
        phone: accountForm.phone?.trim() || "",
        company: accountForm.company?.trim() || "",
      };
      // Only include avatar_url when we actually have one; sending "" would wipe
      // any previously uploaded photo stored in the profiles row.
      if (accountForm.badgePhoto) patch.avatar_url = accountForm.badgePhoto;

      // Use the embedded API server (service role) — avoids anon-client RLS issues.
      const result = await licensingApi.updateUserProfile(patch);
      const data = result?.profile || null;

      setAccountForm((prev) => ({
        ...prev,
        displayName: data?.full_name || patch.full_name || prev.displayName,
        email: data?.email || patch.email || prev.email,
        phone: data?.phone || patch.phone || prev.phone,
        company: data?.company || patch.company || prev.company,
        badgePhoto: data?.avatar_url || patch.avatar_url || prev.badgePhoto,
      }));

      showToast?.("Profile saved");
    } catch (err) {
      console.error(err);
      showToast?.(err?.message || "Failed to save profile");
    } finally {
      setProfileSaving(false);
    }
  };

  const changePassword = async () => {
    if (!passwordForm.currentPassword) {
      showToast?.("Enter your current password");
      return;
    }
    if (!passwordForm.newPassword || !passwordForm.confirmPassword) {
      showToast?.("Complete the new password fields");
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      showToast?.("New password and confirm password do not match");
      return;
    }
    if (passwordForm.newPassword.length < 8) {
      showToast?.("New password must be at least 8 characters");
      return;
    }

    setPasswordSaving(true);
    try {
      // The embedded server verifies currentPassword via Supabase signInWithPassword
      // before calling the admin API to change it — current password is never skipped.
      await Promise.race([
        licensingApi.changePassword(passwordForm.currentPassword, passwordForm.newPassword),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Request timed out. Check your connection.")), 20000)
        ),
      ]);

      setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      showToast?.("Password changed");
    } catch (e) {
      console.error(e);
      showToast?.(e?.message || "Failed to change password");
    } finally {
      setPasswordSaving(false);
    }
  };

  // Every booth heartbeat (once a minute each) arrives as a realtime change.
  // Reloads keep the list on screen: "Loading booths…" only shows before the
  // first answer, and back-to-back changes are folded into one fetch.
  const boothsLoadedRef = useRef(false);
  const boothsReloadTimer = useRef(null);
  const loadBooths = useCallback(async () => {
    if (!user?.id) return;
    if (!boothsLoadedRef.current) setBoothsLoading(true);
    try {
      // Only load booths seen in the last 30 days — anything older is stale debris
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      const { data, error } = await supabase
        .from('booths')
        .select('*')
        .eq('user_id', user.id)
        .gte('last_seen_at', cutoff)
        .order('last_seen_at', { ascending: false });

      if (!error) {
        boothsLoadedRef.current = true;
        // Heartbeat is every 60 s. If last_seen_at is >2 min old the booth
        // has stopped sending heartbeats (crash / force-quit) — treat as offline.
        const STALE_MS = 2 * 60 * 1000;
        const now = Date.now();
        setBooths(
          (data || []).map((b) => ({
            ...b,
            is_online: b.is_online && b.last_seen_at
              ? now - new Date(b.last_seen_at).getTime() < STALE_MS
              : false,
          }))
        );
      }
    } catch (err) {
      console.error('loadBooths failed:', err);
    } finally {
      setBoothsLoading(false);
    }
  }, [user?.id]);

  const scheduleBoothsReload = useCallback(() => {
    clearTimeout(boothsReloadTimer.current);
    boothsReloadTimer.current = setTimeout(() => loadBooths(), 800);
  }, [loadBooths]);
  useEffect(() => () => clearTimeout(boothsReloadTimer.current), []);

  // Optimistic: the row goes at once and comes back if the server refuses.
  // Supabase reports a refusal as { error } rather than throwing, which the
  // old version ignored, so a failed delete used to look like it worked.
  const deleteBooth = useCallback(async (boothId) => {
    let removed = null;
    setBooths(prev => {
      removed = prev.find(b => b.id === boothId) || null;
      return prev.filter(b => b.id !== boothId);
    });
    try {
      const { error } = await supabase.from('booths').delete().eq('id', boothId).eq('user_id', user.id);
      if (error) throw new Error(error.message);
    } catch (err) {
      console.error('deleteBooth failed:', err);
      if (removed) {
        setBooths(prev => (prev.some(b => b.id === boothId) ? prev : [...prev, removed]
          .sort((a, b) => new Date(b.last_seen_at || 0) - new Date(a.last_seen_at || 0))));
      }
      showToast?.("Could not remove that booth. Try again.");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Subscribe to real-time booth status changes
  useEffect(() => {
    if (!user?.id) return;

    loadBooths();

    // Private (migration 041): the topic carries the user id and only that
    // account may join it.
    const channel = supabase
      .channel(`booths-status:${user.id}`, { config: { private: true } })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'booths', filter: `user_id=eq.${user.id}` },
        () => scheduleBoothsReload()  // reload whenever any booth row changes
      );
    let closed = false;
    Promise.resolve()
      .then(() => supabase.realtime.setAuth())
      .catch(() => {})
      .then(() => { if (!closed) channel.subscribe(); });

    return () => { closed = true; channel.unsubscribe(); };
  }, [user?.id, loadBooths, scheduleBoothsReload]);

  // Send a command and wait for the booth to acknowledge it
  const sendCommandToBooth = async (boothId, action, payload = {}) => {
    const labels = {
      ping:               'Pinging booth…',
      'restart-booth':    'Restarting booth…',
      'stop-booth':       'Stopping booth…',
      'update-event':     'Pushing event…',
      'mark-paid':        'Marking the payment as paid…',
    };
    const successLabels = {
      ping:               'Booth is online and responding',
      'restart-booth':    'Booth is restarting',
      'stop-booth':       'Booth closed',
      'update-event':     'Event pushed to booth',
      'mark-paid':        'Payment marked as paid — the guest can continue',
    };

    showToast(labels[action] ?? `Sending "${action}"…`);

    try {
      const { sendCommandAndWaitForAck } = await import('../services/remoteControl');
      const result = await sendCommandAndWaitForAck(boothId, action, payload);

      if (action === 'stop-booth') {
        // Fire-and-forget — app closes before it can ACK, so any result is fine
        showToast(successLabels['stop-booth']);
        setTimeout(() => loadBooths(), 4000);
      } else if (result?.timedOut) {
        showToast('Booth did not respond — it may be offline or busy');
      } else if (result?.ok && result?.payload?.payload?.ok === false) {
        // The booth answered but couldn't do it (e.g. the payment already ended).
        showToast(result.payload.payload.error || `"${action}" could not be done`);
        if (action === 'mark-paid') setTimeout(() => loadBooths(), 1500);
      } else if (result?.ok) {
        if (action === 'mark-paid') setTimeout(() => loadBooths(), 1500);
        showToast(successLabels[action] ?? `"${action}" confirmed`);
      } else {
        showToast(result?.error ?? `Failed: "${action}"`);
      }
    } catch (err) {
      console.error('sendCommandToBooth failed:', err);
      showToast(`Failed to send "${action}"`);
    }
  };

  const saveAccountPreferences = async () => {
    setPrefsSaving(true);
    try {
      const res = await window.electron?.saveAccountPreferences?.(accountPreferences);
      if (res?.ok) {
        showToast?.("Preferences saved");
        // Fire a confirmation notification so the operator can verify desktop
        // notifications are working at OS level.
        if (accountPreferences.desktopNotifications &&
            typeof Notification !== "undefined" &&
            Notification.permission === "granted") {
          new Notification("Studio Photuna", {
            body: "Desktop notifications are enabled for this account.",
            silent: true,
          });
        }
      } else {
        showToast?.(res?.error || "Failed to save preferences");
      }
    } catch (err) {
      console.error(err);
      showToast?.("Failed to save preferences");
    } finally {
      setPrefsSaving(false);
    }
  };

  const profileImage =
    accountForm?.badgePhoto ||
    user?.user_metadata?.avatar_url ||
    user?.photoURL ||
    user?.avatar ||
    "";

  const sidebarDisplayName =
    accountForm?.displayName?.trim() ||
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.email ||
    identity?.username ||
    "User";

  const sidebarEmail =
    accountForm?.email?.trim() ||
    user?.email ||
    "Admin account";

  const sidebarInitial = sidebarDisplayName.charAt(0).toUpperCase();

  /* ── Devices ────────────────────────────────────────────────────────────
     Reads license_devices, which register_device() writes each time the app
     loads on a Windows PC or tablet. RLS scopes the select to the signed-in
     user, so no service key is involved. The seat count itself comes from
     LicenseContext (deviceSeat), so the Account hero, Billing meter and this
     tab always agree. */
  const loadAccountDevices = useCallback(async () => {
    setDevicesLoading(true);
    setDevicesError("");
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) throw new Error("Not signed in");
      // "*" rather than a column list, so the tab still loads against a
      // database that has not gained the identity columns yet.
      const { data, error } = await supabase
        .from("license_devices")
        .select("*")
        .eq("user_id", authUser.id)
        .order("last_seen_at", { ascending: false });
      if (error) throw new Error(error.message);
      setAccountDevices(data || []);
      refreshDeviceSeat?.();
    } catch (err) {
      setDevicesError(friendlyLoadError(err, "Could not load devices."));
      setAccountDevices([]);
    } finally {
      setDevicesLoading(false);
    }
  }, [refreshDeviceSeat]);

  const loadReceipts = useCallback(async () => {
    setReceiptsLoading(true);
    setReceiptsError("");
    try {
      setReceipts(await licensingApi.listPaymentReceipts());
    } catch (err) {
      setReceiptsError(friendlyLoadError(err, "Could not load your receipts."));
      setReceipts([]);
    } finally {
      setReceiptsLoading(false);
    }
  }, []);

  useEffect(() => {
    const onBilling = activeMain === "subscription" || (activeMain === "account" && accountTab === "billing");
    if (!onBilling) return;
    loadReceipts();
    // license?.plan changes the moment a payment is applied, which is exactly
    // when a new receipt exists to show.
  }, [activeMain, accountTab, license?.plan, loadReceipts]);

  useEffect(() => {
    if (accountTab !== "devices") return;
    loadAccountDevices();
    // This device's seat id, so its row can be labelled. null on a phone or
    // browser, which takes no seat and has no row.
    getDeviceIdentity()
      .then((identity) => setThisFingerprint(identity?.deviceId || null))
      .catch(() => setThisFingerprint(null));
  }, [accountTab, loadAccountDevices]);

  const releaseDevice = async (fingerprint) => {
    setDetachingFp(fingerprint);
    try {
      await licensingApi.detachDevice(fingerprint);
      setAccountDevices((prev) => prev.filter((d) => d.fingerprint !== fingerprint));
      refreshDeviceSeat?.();
      showToast?.(fingerprint === thisFingerprint
        ? "Released — this device takes a seat again next time it opens, if one is free"
        : "Released — that seat is free");
    } catch (err) {
      showToast?.(err?.message || "Could not release that device");
    } finally {
      setDetachingFp(null);
    }
  };

  // Inline rename. Saving an empty name clears the label, so the row falls
  // back to the device's own name (its Windows computer name, or "iPad").
  const startRenameDevice = (row) => {
    setRenamingFp(row.fingerprint);
    setRenameDraft(row.custom_name || "");
  };
  const cancelRenameDevice = () => {
    setRenamingFp(null);
    setRenameDraft("");
  };
  const saveRenameDevice = async (fingerprint) => {
    const next = renameDraft.trim().slice(0, 40);
    // Optimistic: the new name shows at once; the old one comes back if the
    // server refuses. A label is cosmetic, unlike releasing a seat, which
    // still waits for the server.
    const previous = accountDevices.find((d) => d.fingerprint === fingerprint)?.custom_name ?? null;
    const setName = (value) => setAccountDevices((prev) => prev.map((d) => (d.fingerprint === fingerprint ? { ...d, custom_name: value } : d)));
    setName(next || null);
    setRenamingFp(null);
    setRenameDraft("");
    setRenameSaving(true);
    try {
      const ok = await licensingApi.renameDevice(fingerprint, next);
      if (!ok) throw new Error("That device is no longer on this account");
      showToast?.(next ? `Renamed to “${next}”` : "Name reset");
    } catch (err) {
      setName(previous);
      showToast?.(err?.message || "Could not rename that device");
    } finally {
      setRenameSaving(false);
    }
  };

  const signOutEverywhere = async () => {
    if (!window.confirm("Sign out of every device, including this one? You will need to sign in again on each booth.")) return;
    setSigningOutEverywhere(true);
    try {
      // scope:'global' revokes every refresh token on the account. AuthContext's
      // normal sign-out uses scope:'local', which only ends this session.
      const { error } = await supabase.auth.signOut({ scope: "global" });
      if (error) throw new Error(error.message);
      showToast?.("Signed out everywhere");
    } catch (err) {
      showToast?.(err?.message || "Could not sign out everywhere");
      setSigningOutEverywhere(false);
    }
  };

  const formatDeviceTime = (iso) => {
    if (!iso) return "—";
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return "—";
    const mins = Math.round((Date.now() - then) / 60000);
    if (mins < 2) return "Just now";
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} hr ago`;
    const days = Math.round(hrs / 24);
    if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
    return new Date(iso).toLocaleDateString();
  };

  // Machine-level health monitoring. Rendered from Settings → System;
  // it reports on this booth PC, not on the account.
  const renderSystemHealth = () => {
        const loadHealth = async () => {
          setHealthLoading(true);
          try {
            const snap = await window.electron?.getHealthStatus?.();
            if (snap) setHealthSnapshot(snap);
          } catch {}
          finally { setHealthLoading(false); }
        };

        const snap = healthSnapshot;

        const Chip = ({ ok, label }) => (
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${ok ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"}`}>{label}</span>
        );

        const Row = ({ label, value, warn }) => (
          <div className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
            <span className="text-xs text-slate-500">{label}</span>
            <span className={`text-xs font-semibold ${warn ? "text-amber-600" : "text-slate-800"}`}>{value}</span>
          </div>
        );

        const fmtUptime = (sec) => {
          if (!sec && sec !== 0) return "—";
          const h = Math.floor(sec / 3600);
          const m = Math.floor((sec % 3600) / 60);
          return h > 0 ? `${h}h ${m}m` : `${m}m`;
        };

        return (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">

            {/* Run check button */}
            <div className="sm:col-span-2 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">System Health</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {snap?.ts ? `Last checked ${new Date(snap.ts).toLocaleTimeString()}` : "Not yet checked this session"}
                </p>
              </div>
              <button
                type="button"
                onClick={loadHealth}
                disabled={healthLoading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60 transition"
              >
                {healthLoading ? "Checking…" : "Run Check"}
              </button>
            </div>

            {!snap && !healthLoading && (
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-400">
                Click Run Check to inspect system health.
              </div>
            )}

            {snap && (
              <>
                {/* Memory */}
                <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-5`}>
                  <div className="flex items-center justify-between mb-3">
                    <h5 className="text-xs font-medium text-slate-700">Memory</h5>
                    <Chip ok={!snap.memory?.warn} label={snap.memory?.warn ? "High" : "OK"} />
                  </div>
                  <Row label="Heap used" value={snap.memory?.heapMB != null ? `${snap.memory.heapMB} MB` : "—"} warn={snap.memory?.heapMB > 800} />
                  <Row label="RSS" value={snap.memory?.rssMB != null ? `${snap.memory.rssMB} MB` : "—"} warn={snap.memory?.rssMB > 1500} />
                  <p className="mt-2 text-[10px] text-slate-400">Warn if heap &gt;800 MB or RSS &gt;1 500 MB — may indicate a memory leak</p>
                </div>

                {/* Disk */}
                <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-5`}>
                  <div className="flex items-center justify-between mb-3">
                    <h5 className="text-xs font-medium text-slate-700">Disk</h5>
                    <Chip ok={!snap.disk?.warn} label={snap.disk?.error ? "N/A" : snap.disk?.warn ? "Low" : "OK"} />
                  </div>
                  <Row label="Free space" value={snap.disk?.freeGB != null ? `${snap.disk.freeGB} GB` : "—"} warn={snap.disk?.warn} />
                  <Row label="Total" value={snap.disk?.totalGB != null ? `${snap.disk.totalGB} GB` : "—"} />
                  <p className="mt-2 text-[10px] text-slate-400">Warn if &lt;1 GB free — photo sessions consume ~5–20 MB each</p>
                </div>

                {/* Sessions */}
                <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-5`}>
                  <div className="flex items-center justify-between mb-3">
                    <h5 className="text-xs font-medium text-slate-700">Sessions</h5>
                    <Chip ok={!snap.sessions?.warn} label={snap.sessions?.warn ? "High" : "OK"} />
                  </div>
                  <Row label="Saved sessions" value={snap.sessions?.count != null ? snap.sessions.count.toLocaleString() : "—"} warn={snap.sessions?.warn} />
                  <p className="mt-2 text-[10px] text-slate-400">Warn if &gt;1 000 folders — consider archiving old sessions to free disk space</p>
                </div>

                {/* Uptime & errors */}
                <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-5`}>
                  <div className="flex items-center justify-between mb-3">
                    <h5 className="text-xs font-medium text-slate-700">Process</h5>
                    <Chip ok={snap.errors?.total === 0} label={snap.errors?.total > 0 ? `${snap.errors.total} error${snap.errors.total !== 1 ? "s" : ""}` : "No errors"} />
                  </div>
                  <Row label="App uptime" value={fmtUptime(snap.uptime?.appSeconds)} />
                  <Row label="OS uptime" value={fmtUptime(snap.uptime?.osSeconds)} />
                  <Row label="Unhandled errors" value={snap.errors?.total ?? 0} warn={snap.errors?.total > 0} />
                  <p className="mt-2 text-[10px] text-slate-400">Error details saved to AppData/logs/errors.log</p>
                </div>

                {/* Overall */}
                <div className="sm:col-span-2">
                  <div className={`rounded-xl border p-4 text-sm font-medium ${snap.ok ? "border-green-200 bg-green-50 text-green-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
                    {snap.ok
                      ? "System is healthy — no warnings detected."
                      : "One or more warnings detected. Review the cards above and address them before a long unattended run."}
                  </div>
                </div>
              </>
            )}
          </div>
        );
  };

  // Dashboard appearance + alert preferences. Rendered from
  // Settings → General. Account-scoped values, but they are settings,
  // so they belong with the other settings rather than under Account.
  const renderAppearanceAlerts = () => (
        // Spans the full width of the Settings grid and splits into two cards,
        // so it sits with its neighbours instead of stacking full-bleed.
        <div className="xl:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* ── Notifications & Behavior ── */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
            <div className="mb-5">
              <h4 className={`text-sm font-bold ${BODY_TEXT}`}>Notifications and saving</h4>
              <p className={`mt-1 text-xs ${SOFT_TEXT}`}>Control how the dashboard behaves for this account.</p>
            </div>

            <div className="space-y-1">
              {/* Booth-level controls do NOT belong here. "Enable sounds" was
                  removed: the booth reads soundEnabled from event/booth settings
                  (PhotoScreen.js), never from account preferences, so this copy
                  wrote to a second store and only reached the booth via a
                  sync-back. The working control lives in Settings → Camera. */}
              {[
                { key: "desktopNotifications", label: "Desktop notifications", desc: "Show system notifications for important alerts" },
                { key: "autosave", label: "Autosave events", desc: "Save an event a moment after each change, instead of pressing Save" },
              ].map(({ key, label, desc }) => {
                const checked = Boolean(accountPreferences[key]);
                return (
                  <label key={key} className={`flex items-center justify-between gap-4 rounded-xl p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors`}>
                    <div>
                      <div className={`text-sm font-medium ${BODY_TEXT}`}>{label}</div>
                      <div className={`text-xs ${SOFT_TEXT} mt-0.5`}>{desc}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() => {
                        const next = !accountPreferences[key];
                        setAccountPreferences((p) => ({ ...p, [key]: next }));
                        // desktopNotifications: request OS permission when turned on
                        if (key === "desktopNotifications" && next) {
                          if (typeof Notification !== "undefined" && Notification.permission === "default") {
                            Notification.requestPermission();
                          }
                        }
                      }}
                      className={`relative flex-shrink-0 h-6 w-11 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 ${checked ? "bg-blue-600" : "bg-slate-200 dark:bg-slate-600"}`}
                    >
                      <span className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
                    </button>
                  </label>
                );
              })}
            </div>

          </div>

          {/* ── Appearance & Language ── */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
            <div className="mb-5">
              <h4 className={`text-sm font-bold ${BODY_TEXT}`}>Appearance</h4>
              <p className={`mt-1 text-xs ${SOFT_TEXT}`}>Theme controls the dashboard UI. Language applies to booth screens shown to guests.</p>
            </div>

            <div className="space-y-5">
              {/* Theme */}
              <div className="space-y-1.5">
                <label className={SECTION_TITLE}>Theme</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: "system", label: "System", icon: "M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" },
                    { value: "light",  label: "Light",  icon: "M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" },
                    { value: "dark",   label: "Dark",   icon: "M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" },
                  ].map(({ value, label, icon }) => {
                    const active = accountPreferences.theme === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setAccountPreferences((p) => ({ ...p, theme: value }))}
                        className={`flex flex-col items-center gap-1.5 rounded-xl border py-3 text-xs font-semibold transition-all ${
                          active
                            ? "border-blue-400 bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 shadow-sm"
                            : "border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-500"
                        }`}
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={icon} />
                        </svg>
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* The Booth Language pointer that used to sit here is gone: this
                  panel now renders inside Settings → General, where the real
                  Language control is a few rows further down. */}
            </div>

          </div>
        </div>
  );

  // `billingOnly` renders just the Billing & Gallery section as its own
  // top-level page (reached from the left navigator) without Account Central's
  // tab bar. Billing is a destination in its own right, not a sub-tab.
  // Built-in sample layouts. Shown inside the Templates tab under its
  // "Samples" view rather than as a separate destination — it is a source
  // you add from, not a property of the event.
  const renderSampleTemplates = () => (
                    <div className={cardClass}>
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="text-sm font-semibold text-slate-800">Sample Layouts</div>
                          <p className="mt-1 text-xs text-gray-500">
                            Ready-made templates and frames. Pick what you want — nothing is added unless you choose it.
                            Applied layouts only affect <strong>{currentEvent.name}</strong>.
                          </p>
                        </div>
                        {/* Print size filter — applies to both lists below */}
                        <div className="flex flex-shrink-0 items-center gap-1" role="group" aria-label="Print size">
                          {["all", "4x6", "2x6", "6x4", "6x2"].map((fmt) => (
                            <button
                              key={fmt}
                              type="button"
                              aria-pressed={sampleFormatFilter === fmt}
                              onClick={() => setSampleFormatFilter(fmt)}
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                                sampleFormatFilter === fmt
                                  ? "bg-blue-600 text-white"
                                  : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                              }`}
                            >
                              {fmt === "all" ? "All" : fmt}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Signature Collection — paid plans only. Locked cards still
                          show the design so operators can see what Pro includes. */}
                      <div className="mt-6">
                        <div className="flex items-start justify-between gap-4 mb-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <div className="text-[11px] font-semibold text-slate-500">Signature Collection</div>
                              <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white">Pro</span>
                            </div>
                            <p className="mt-1 text-xs text-gray-500">
                              {signatureAccess
                                ? `${SIGNATURE_DESIGNS.length} finished designs, ready to print. Apply one and its frame and photo openings come together. Print a test sheet before an event to check paper margins and cutting.`
                                : gating?.plan === "trial"
                                  ? `${SIGNATURE_DESIGNS.length} finished designs, included with Pro. The free trial doesn't include them.`
                                  : `${SIGNATURE_DESIGNS.length} finished designs, included with Pro.`}
                            </p>
                          </div>
                          {!signatureAccess && (
                            <button
                              type="button"
                              onClick={() => setActiveMain("subscription")}
                              className="flex-shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 transition"
                            >
                              See Pro plans
                            </button>
                          )}
                        </div>
                        {/* Collection filter; counts follow the print size filter above. */}
                        {(() => {
                          const bySize = SIGNATURE_DESIGNS.filter((d) => sampleFormatFilter === "all" || d.layout === sampleFormatFilter);
                          const collections = [...new Set(SIGNATURE_DESIGNS.map((d) => d.collection))];
                          return (
                            <div className="mb-3 flex flex-wrap items-center gap-1" role="group" aria-label="Collection">
                              {["all", ...collections].map((c) => {
                                const count = c === "all" ? bySize.length : bySize.filter((d) => d.collection === c).length;
                                const on = signatureCollectionFilter === c;
                                return (
                                  <button
                                    key={c}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => setSignatureCollectionFilter(c)}
                                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                                      on ? "bg-slate-900 text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                                    }`}
                                  >
                                    {c === "all" ? "All collections" : c} <span className={on ? "text-white/60" : "text-gray-400"}>{count}</span>
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })()}
                        {!SIGNATURE_DESIGNS.some((d) => (sampleFormatFilter === "all" || d.layout === sampleFormatFilter) && (signatureCollectionFilter === "all" || d.collection === signatureCollectionFilter)) && (
                          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                            No {signatureCollectionFilter} designs in {sampleFormatFilter}. Pick another print size or collection.
                          </p>
                        )}
                        <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 snap-x snap-mandatory scroll-smooth">
                          {SIGNATURE_DESIGNS.filter((d) => (sampleFormatFilter === "all" || d.layout === sampleFormatFilter) && (signatureCollectionFilter === "all" || d.collection === signatureCollectionFilter)).map((design) => {
                            const tplId = signatureTemplateId(design);
                            const styleIds = signatureFrames(design).map(signatureFrameId);
                            const appliedEntry = currentEvent?.appliedTemplates?.find((t) => t.id === tplId) ?? null;
                            const alreadyApplied = !!appliedEntry && styleIds.every((id) => appliedEntry.previewMeta?.attachedFrameIds?.includes(id));
                            const newStyles = appliedEntry && !alreadyApplied
                              ? styleIds.filter((id) => !appliedEntry.previewMeta?.attachedFrameIds?.includes(id)).length
                              : 0;
                            const owned = styleIds.every((id) => signatureFrameInLibrary(design, id));
                            const locked = !signatureAccess && !owned;
                            const busy = signatureBusyKey === design.key;
                            return (
                              <div key={design.key} className="w-44 flex-shrink-0 snap-start rounded-xl border border-slate-200 bg-white p-3 flex flex-col gap-2">
                                <div className="relative h-36 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-50 flex items-center justify-center">
                                  <img src={design.thumbnailDataUrl} alt={`${design.name} ${design.layout}`} className={`h-full w-full object-contain ${locked ? "opacity-70" : ""}`} loading="lazy" />
                                  {locked && (
                                    <span className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/95 text-slate-700 shadow-sm" title="Included with Pro">
                                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" strokeWidth={2} /><path strokeLinecap="round" strokeWidth={2} d="M8 11V8a4 4 0 118 0v3" /></svg>
                                    </span>
                                  )}
                                </div>
                                <div>
                                  <div className="text-xs font-semibold text-slate-800 truncate">{design.name}</div>
                                  <div className="text-[10px] text-slate-400 truncate">{design.occasion} · {design.slots.length} {design.slots.length === 1 ? "photo" : "photos"} · {design.layout}{styleIds.length > 1 ? ` · ${styleIds.length} styles` : ""}</div>
                                </div>
                                <div className="mt-auto">
                                  {alreadyApplied ? (
                                    <span className="inline-flex w-full items-center gap-1 justify-center rounded-lg bg-emerald-50 px-2 py-1.5 text-[10px] font-semibold text-emerald-700">
                                      <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                                      Applied
                                    </span>
                                  ) : locked ? (
                                    <button type="button" onClick={() => setActiveMain("subscription")} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 transition">
                                      Included with Pro
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={!!signatureBusyKey}
                                      onClick={() => handleApplySignatureDesign(design)}
                                      className="w-full rounded-lg bg-blue-600 px-2 py-1.5 text-[10px] font-semibold text-white hover:bg-blue-700 transition disabled:opacity-60"
                                    >
                                      {busy ? "Downloading…" : newStyles ? `Add ${newStyles} new ${newStyles === 1 ? "style" : "styles"}` : "Apply"}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Sample templates */}
                      <div className="mt-6">
                        <div className="flex items-center justify-between mb-3">
                          <div className="text-[11px] font-semibold text-slate-500">Basic layouts</div>
                        </div>
                        <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 snap-x snap-mandatory scroll-smooth">
                          {DEFAULT_TEMPLATES.filter((tpl) => {
                            if (sampleFormatFilter === "all") return true;
                            return (tpl.previewMeta?.layout ?? "4x6") === sampleFormatFilter;
                          }).map((tpl) => {
                            const inLibrary = templates.some(t => t.id === tpl.id);
                            const alreadyApplied = currentEvent?.appliedTemplates?.some(t => t.id === tpl.id) ?? false;
                            const layout = tpl.previewMeta?.layout ?? "4x6";
                            const thumbSrc = tpl.previewMeta?.thumbnailDataUrl;
                            return (
                              <div key={tpl.id} className="w-44 flex-shrink-0 snap-start rounded-xl border border-slate-200 bg-white p-3 flex flex-col gap-2">
                                {thumbSrc ? (
                                  <div className="h-36 w-full overflow-hidden rounded-lg border border-slate-100 bg-slate-50 flex items-center justify-center">
                                    <img src={thumbSrc} alt={tpl.name} className="h-full w-full object-contain" loading="lazy" />
                                  </div>
                                ) : (
                                  <div className="h-36 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-center text-[10px] text-slate-400">No preview</div>
                                )}
                                <div>
                                  <div className="text-xs font-semibold text-slate-800 truncate">{tpl.name}</div>
                                  <div className="text-[10px] text-slate-400">{(tpl.previewMeta?.slots?.length ?? 0)} slots · {layout}</div>
                                </div>
                                <div className="mt-auto flex flex-col gap-1.5">
                                  {alreadyApplied ? (
                                    <span className="inline-flex items-center gap-1 justify-center rounded-lg bg-emerald-50 px-2 py-1.5 text-[10px] font-semibold text-emerald-700">
                                      <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                                      Applied
                                    </span>
                                  ) : (
                                    <button type="button" onClick={() => handleApplySampleTemplate(tpl)} className="w-full rounded-lg bg-blue-600 px-2 py-1.5 text-[10px] font-semibold text-white hover:bg-blue-700 transition">
                                      Apply
                                    </button>
                                  )}
                                  {!inLibrary && !alreadyApplied && (
                                    <button type="button" onClick={() => handleAddSampleTemplate(tpl)} className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 transition">
                                      Save to library
                                    </button>
                                  )}
                                  {inLibrary && !alreadyApplied && (
                                    <span className="text-center text-[10px] text-slate-400">In library</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                    </div>
  );

  // Extracted from the trial card so the rebuilt plan section can reuse it.
  const handleStartTrialClick = async () => {
    setTrialLoading(true);
    try {
      await licensingApi.redeemTrial();
      await ctxRefreshLicense();
      showToast?.("Trial started");
    } catch (e) {
      console.error("trial failed:", e);
      showToast?.(`Trial failed: ${e?.message ?? "unknown error"}`);
    } finally {
      setTrialLoading(false);
    }
  };

  const renderAccountBilling = ({ billingOnly = false } = {}) => (
    <div className="space-y-6">
      {billingOnly && (
        <PageHero
          title="Billing & Gallery"
          description="Your plan, payment history, and the gallery add-on."
        />
      )}

      {!billingOnly && (
        <PageHero
          title="Account"
          description="Your profile, sign-in security, booth devices and business details."
        />
      )}

      {/* Account identity. Hidden on the standalone Billing page — that
          is its own destination, not part of the account panel. */}
      {!billingOnly && (
      <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} p-6`}>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-5">
            {/* Avatar */}
            <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
              {accountForm.badgePhoto ? (
                <img src={accountForm.badgePhoto} alt="Avatar" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-2xl font-semibold text-slate-400">
                  {(user?.user_metadata?.full_name || user?.email || "U").charAt(0).toUpperCase()}
                </div>
              )}
            </div>
            <div>
              <h2 className="text-lg font-semibold leading-tight text-slate-900 dark:text-slate-100">
                {user?.user_metadata?.full_name || user?.email || "Your account"}
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Manage your profile, security, subscription, and preferences.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${(license?.active || gating?.allow) ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30" : trialEligible ? "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>
              {(license?.active || gating?.allow) ? "Licensed" : trialEligible ? "Trial available" : "No active plan"}
            </span>
            {(license?.active || gating?.allow) && (
              <a
                href={`mailto:support@studiophotuna.com?subject=${encodeURIComponent(`Billing Inquiry — ${plan === "yearly" ? "Yearly" : plan === "monthly" ? "Monthly" : "Pro"} Plan`)}&body=${encodeURIComponent(`Hi Studio Photuna,\n\nI need help with my current subscription.\n\nAccount: ${user?.email ?? ""}\nPlan: ${plan ?? "active"}\n\nDetails:\n`)}`}
                className={BTN_PRIMARY}
              >
                Manage billing
              </a>
            )}
            <button
              onClick={async () => {
                try { await refreshLicense(); showToast?.("License refreshed"); }
                catch (e) { showToast?.("Failed to refresh"); }
              }}
              className={BTN_GHOST}
            >
              Refresh status
            </button>
          </div>
        </div>

        {/* Plan facts */}
        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-200 pt-5 dark:border-slate-700 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Plan", value: licenseLoading && !plan ? "…" : planDisplayName },
            { label: "Status", value: (license?.active || gating?.allow) ? "Active" : "Inactive" },
            { label: "Events", value: `${events.length} / ${eventLimit === Infinity ? "∞" : eventLimit}` },
            { label: "Templates", value: `${templateLimit === Infinity ? "∞" : templateLimit} max` },
            { label: "Gallery", value: galleryAddonEnabled ? "Enabled" : "Off" },
            { label: "Devices", value: deviceSeat?.limit ? `${deviceSeat.used} / ${deviceSeat.limit}` : "—" },
          ].map(({ label, value }) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
              <dd className="mt-1 truncate text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      )}

      {/* ===== ACCOUNT NAV TABS ===== */}
      {!billingOnly && (
      <div className="flex overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {[
          ["profile", "Profile"],
          ["security", "Security"],
          ["devices", "Devices"],
          ["business", "Business"],
          // Appearance & Alerts moved to Settings → General and System Health to
          // Settings → System: both configure the app/machine, not the account.
          // Billing is now a top-level destination in the left navigator.
          // What remains here is identity, security and business configuration.
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setAccountTab(key)}
            className={tabClass(accountTab === key)}
          >
            {label}
          </button>
        ))}
      </div>
      )}

      {/* ===== PROFILE TAB ===== */}
      {!billingOnly && accountTab === "profile" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px,minmax(0,1fr)]">
          {/* Left — avatar card */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
            <div className="flex flex-col items-center text-center">
              <div className="h-28 w-28 overflow-hidden rounded-xl border-2 border-slate-200 bg-slate-100 shadow-inner">
                {accountForm.badgePhoto ? (
                  <img src={accountForm.badgePhoto} alt="Badge" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-4xl font-bold text-slate-300">
                    {(user?.user_metadata?.full_name || user?.email || "U").charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <h4 className="mt-4 text-sm font-bold text-slate-900">
                {accountForm.displayName || user?.user_metadata?.full_name || "Your Name"}
              </h4>
              <p className="mt-0.5 text-xs text-slate-500">{accountForm.role || "Operator"}</p>
              <p className="mt-0.5 text-xs text-slate-400">{accountForm.email || user?.email || ""}</p>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={handleAvatarFileChange}
              />
              <button
                type="button"
                onClick={chooseBadgePhoto}
                disabled={profileSaving}
                className="mt-5 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {profileSaving ? "Uploading…" : "Update photo"}
              </button>
            </div>

            {/* Quick info */}
            <div className="mt-6 space-y-3 border-t border-slate-100 pt-5">
              {[
                { label: "Company", value: accountForm.company || "—" },
                { label: "Phone", value: accountForm.phone || "—" },
                { label: "Plan", value: planDisplayName },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 font-medium">{label}</span>
                  <span className="text-slate-700 font-semibold">{value}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right — edit form */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
            <div className="mb-5">
              <h4 className="text-sm font-bold text-slate-900">Edit Profile</h4>
              <p className="mt-1 text-xs text-slate-500">Update your display name, contact info, and team details.</p>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500">Display Name</label>
                <input
                  type="text"
                  value={accountForm.displayName}
                  onChange={(e) => updateAccountField("displayName", e.target.value)}
                  placeholder="Your full name"
                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500">Email</label>
                <input
                  type="email"
                  value={accountForm.email}
                  onChange={(e) => updateAccountField("email", e.target.value)}
                  placeholder="you@example.com"
                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500">Phone</label>
                <input
                  type="tel"
                  value={accountForm.phone}
                  onChange={(e) => updateAccountField("phone", e.target.value)}
                  placeholder="+63 9XX XXX XXXX"
                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500">Role</label>
                <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm text-slate-500`}>
                  {accountForm.role || "Administrator"}
                </div>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="text-[11px] font-semibold text-slate-500">Company / Team</label>
                <input
                  type="text"
                  value={accountForm.company}
                  onChange={(e) => updateAccountField("company", e.target.value)}
                  placeholder="Your business name"
                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={saveAccountProfile}
                disabled={profileSaving}
                className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {profileSaving ? "Saving..." : "Save profile"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== SECURITY TAB ===== */}
      {!billingOnly && accountTab === "security" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Change password */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
            <div className="mb-5">
              <h4 className="text-sm font-bold text-slate-900">Change Password</h4>
              <p className="mt-1 text-xs text-slate-500">Keep your account secure by updating your credentials regularly.</p>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500">Current Password</label>
                <input
                  type="password"
                  value={passwordForm.currentPassword}
                  onChange={(e) => updatePasswordField("currentPassword", e.target.value)}
                  placeholder="Enter current password"
                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500">New Password</label>
                <input
                  type="password"
                  value={passwordForm.newPassword}
                  onChange={(e) => updatePasswordField("newPassword", e.target.value)}
                  placeholder="At least 8 characters"
                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500">Confirm New Password</label>
                <input
                  type="password"
                  value={passwordForm.confirmPassword}
                  onChange={(e) => updatePasswordField("confirmPassword", e.target.value)}
                  placeholder="Re-enter new password"
                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-4 py-2.5 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={changePassword}
                disabled={passwordSaving}
                className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {passwordSaving ? "Updating..." : "Change password"}
              </button>
            </div>
          </div>

          {/* Security overview */}
          <div className="space-y-5">
            <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
              <h4 className="text-sm font-bold text-slate-900 mb-4">Account Security</h4>
              <div className="space-y-4">
                {[
                  { label: "Email verified", status: user?.email_confirmed_at ? true : false, detail: user?.email || "—" },
                  { label: "Password set", status: true, detail: "Change it using the form on the left" },
                  { label: "Two-factor auth", status: false, detail: "Not yet available" },
                  {
                    label: "Signed-in devices",
                    status: true,
                    detail: "Review and release machines in the Devices tab",
                    action: () => setAccountTab("devices"),
                  },
                ].map(({ label, status, detail, action }) => (
                  <div
                    key={label}
                    onClick={action}
                    role={action ? "button" : undefined}
                    tabIndex={action ? 0 : undefined}
                    onKeyDown={action ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); action(); } } : undefined}
                    className={`flex items-center gap-3 rounded-xl border border-slate-100 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 p-3.5 ${action ? "cursor-pointer transition hover:bg-slate-100 dark:hover:bg-slate-800" : ""}`}
                  >
                    <div className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${status ? "bg-emerald-100" : "bg-slate-100"}`}>
                      {status ? (
                        <svg className="h-4 w-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                      ) : (
                        <svg className="h-4 w-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01" /></svg>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-800">{label}</div>
                      <div className="text-xs text-slate-500 truncate">{detail}</div>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${status ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"}`}>
                      {action ? "Review" : status ? "Active" : "Pending"}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
              <h4 className="text-sm font-bold text-slate-900 mb-3">Security Tips</h4>
              <div className="space-y-3">
                {[
                  "Use at least 8 characters with a mix of letters, numbers, and symbols.",
                  "Avoid reusing passwords from other services or sharing them across operators.",
                  "Change credentials immediately when booth access is shared with new team members.",
                ].map((tip, i) => (
                  <div key={i} className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
                    <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-blue-50 text-[10px] font-bold text-blue-600 mt-px">{i + 1}</span>
                    <span>{tip}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== BILLING TAB ===== */}
      {/* Shown as its own page from the left navigator (billingOnly), or via the
          Account tab bar for anyone arriving the old way. */}
      {(billingOnly || accountTab === "billing") && (
        <>
          {/* Current subscription summary */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
            <SubscriptionSummary
              license={license}
              gating={gating}
              prices={prices}
              usage={{ events: events.length, templates: templates.length, devices: deviceSeat?.used, deviceLimit: deviceSeat?.limit }}
            />
          </div>

          {/* ===== Billing history ===== */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
            <CardHeading
              title="Billing history"
              description="Every payment on this account, from the app and from studiophotuna.com. Open one for a receipt you can print or save."
            >
              <button
                type="button"
                onClick={loadReceipts}
                disabled={receiptsLoading}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {receiptsLoading ? "Refreshing…" : "Refresh"}
              </button>
            </CardHeading>

            {receiptsError && (
              <p className="mt-4 rounded-lg border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">{receiptsError}</p>
            )}

            {receiptsLoading && receipts.length === 0 && (
              <div className="mt-4 space-y-2">
                {[0, 1].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />)}
              </div>
            )}

            {!receiptsLoading && !receiptsError && receipts.length === 0 && (
              <p className="mt-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-4 py-6 text-center text-sm text-slate-400 dark:text-slate-500">
                No payments yet. Receipts appear here as soon as a payment clears.
              </p>
            )}

            {receipts.length > 0 && (
              <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                {receipts.map((r) => (
                  <button
                    key={r.receipt_number}
                    type="button"
                    onClick={() => setOpenReceipt(r)}
                    className="flex w-full items-center gap-3 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 14l2 2 4-4m5 4a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h12a2 2 0 012 2z" /></svg>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">{r.description || "Photuna subscription"}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatReceiptDate(r.paid_at)} · {r.method || r.provider} · {r.receipt_number}
                      </span>
                    </span>
                    <span className="flex-shrink-0 text-right">
                      <span className="block text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{formatMoney(r.amount_centavos, r.currency)}</span>
                      <span className="block text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">Paid</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {hasPaidPlan && !showPlanOptions ? (
            <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">Change plan</div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Compare monthly and yearly billing, or switch cycle.</div>
              </div>
              <button type="button" onClick={() => setShowPlanOptions(true)} className={`${BTN_GHOST} flex-shrink-0`}>Change plan</button>
            </div>
          ) : (
          <>
          {/* ===== Plan — mirrors the studiophotuna.com pricing layout ===== */}
          <div id="plan-section" className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-6`}>
            <div className="text-center">
              <CardHeading title="Your Plan" description="Try it free for 14 days, then pick the billing cycle that suits how often you shoot." />
            </div>

            {/* Billing cycle toggle */}
            <div className="mt-5 flex justify-center">
              <div className="inline-flex rounded-full bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => setBillingCycle("monthly")}
                  className={`rounded-full px-6 py-2 text-sm font-bold transition-all ${billingCycle === "monthly" ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-sm" : "text-slate-500 dark:text-slate-400"}`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle("yearly")}
                  className={`rounded-full px-6 py-2 text-sm font-bold transition-all ${billingCycle === "yearly" ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-sm" : "text-slate-500 dark:text-slate-400"}`}
                >
                  Yearly <span className="text-blue-600">Save 47%</span>
                </button>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Trial card */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 flex flex-col">
                <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100">14-day free trial</h4>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-4xl font-black text-slate-900 dark:text-slate-100">Free</span>
                  <span className="text-sm text-slate-400 dark:text-slate-500">no card required</span>
                </div>
                <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Run real events on your own hardware before you pay anything.</p>
                <div className="mt-5 space-y-2.5 flex-1">
                  {[
                    ["3 events and 5 templates", true],
                    ["Full operator workspace, nothing locked", true],
                    ["Your DSLR and printer, connected", true],
                    ["Prints and downloads carry a watermark", false],
                  ].map(([text, ok]) => (
                    <div key={text} className="flex items-start gap-2.5">
                      {ok ? (
                        <svg className="h-4 w-4 flex-shrink-0 mt-0.5 text-blue-600" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                      ) : (
                        <svg className="h-4 w-4 flex-shrink-0 mt-0.5 text-slate-300 dark:text-slate-600" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" /></svg>
                      )}
                      <span className={`text-sm ${ok ? "text-slate-700 dark:text-slate-300" : "text-slate-400 dark:text-slate-500"}`}>{text}</span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!trialEligible || trialLoading}
                  onClick={handleStartTrialClick}
                  className={`mt-6 w-full rounded-xl border py-3 text-sm font-bold transition-all ${trialEligible && !trialLoading ? "border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800" : "border-slate-200 dark:border-slate-700 text-slate-300 dark:text-slate-600 cursor-not-allowed"}`}
                >
                  {trialLoading ? "Starting trial…" : trialEligible ? "Start free trial" : "Trial unavailable"}
                </button>
              </div>

              {/* Pro card */}
              <div className="relative overflow-hidden rounded-2xl bg-slate-900 dark:bg-slate-950 p-6 flex flex-col text-white">
                <span className="absolute right-0 top-0 rounded-bl-2xl bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white">
                  {billingCycle === "yearly" ? "Best value" : "Flexible"}
                </span>
                <h4 className="text-lg font-bold">Studio Photuna Pro</h4>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="text-5xl font-black tracking-tight">
                    {salePrices[billingCycle].headline}
                  </span>
                  <span className="text-lg text-white/70">/mo</span>
                  {billingCycle === "yearly" && (
                    <span className="text-lg text-white/40 line-through">{salePrices.monthly.headline}</span>
                  )}
                </div>
                <p className="mt-3 text-sm text-white/70">
                  {salePrices[billingCycle].note}
                </p>
                <div className="mt-5 space-y-2.5 flex-1">
                  {[
                    billingCycle === "yearly" ? "50 events per billing cycle" : "20 events per billing cycle",
                    billingCycle === "yearly" ? "100 custom templates" : "30 custom templates",
                    // Mirrors device_limit_for_plan() in migration 021.
                    billingCycle === "yearly" ? "Use on up to 5 booth devices" : "Use on up to 3 booth devices",
                    "No watermark on prints or downloads",
                    billingCycle === "yearly" ? "Priority support" : "Standard support",
                    billingCycle === "yearly" ? "Galleries kept for 12 months" : "Galleries kept for 6 months",
                  ].map((text) => (
                    <div key={text} className="flex items-start gap-2.5">
                      <svg className="h-4 w-4 flex-shrink-0 mt-0.5 text-blue-400" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                      <span className="text-sm text-white/90">{text}</span>
                    </div>
                  ))}
                </div>

                {hasPaidPlan ? (
                  <div className="mt-6">
                    <div className="w-full rounded-xl bg-white/20 py-3 text-center text-sm font-bold text-white/80 cursor-default">
                      Current plan — Active
                    </div>
                    {isPaddleLicense(license) ? (
                      <button
                        type="button"
                        onClick={() => openInBrowser(PADDLE_CUSTOMER_PORTAL_URL)}
                        className="mt-2 w-full text-center text-[11px] text-white/70 underline transition hover:text-white"
                      >
                        Manage or cancel in the Paddle customer portal
                      </button>
                    ) : (
                      <p className="mt-2 text-center text-[11px] text-white/50">
                        To change or cancel, email{" "}
                        <a href="mailto:support@studiophotuna.com" className="underline text-white/70">support@studiophotuna.com</a>
                      </p>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => (SHOW_BACKUP_SUBSCRIPTION_GATEWAYS
                      ? openPayMongoPayment("subscription", billingCycle)
                      : openPaddleCheckout(billingCycle))}
                    className="mt-6 w-full rounded-xl bg-white py-3.5 text-sm font-bold text-slate-900 transition-colors hover:bg-slate-100 active:scale-[0.98]"
                  >
                    {SHOW_BACKUP_SUBSCRIPTION_GATEWAYS
                      ? (billingCycle === "yearly" ? "Choose Yearly" : "Choose Monthly")
                      : (billingCycle === "yearly" ? "Subscribe yearly with Paddle" : "Subscribe monthly with Paddle")}
                  </button>
                )}

                <div className="mt-3 flex items-center justify-center gap-4 text-[11px] text-white/50">
                  <span>Cancel any time</span>
                  <span>Secure checkout</span>
                </div>

                {/* Matches the website. The discount field lives inside the
                    PayMongo modal, so this opens the same checkout the CTA
                    does — it exists to make the discount discoverable. */}
                {!hasPaidPlan && SHOW_BACKUP_SUBSCRIPTION_GATEWAYS && (
                  <button
                    type="button"
                    onClick={() => openPayMongoPayment("subscription", billingCycle)}
                    className="mt-2 text-center text-[11px] text-white/70 underline transition hover:text-white"
                  >
                    Have a discount code?
                  </button>
                )}
              </div>
            </div>

            <p className="mt-5 text-center text-[11px] text-slate-400 dark:text-slate-500">
              {SHOW_BACKUP_SUBSCRIPTION_GATEWAYS
                ? "Prices in PHP. Paying starts a fresh billing period — any time left on your trial or current cycle isn't carried over."
                : "Prices in US dollars. Checkout opens on studiophotuna.com and is handled by Paddle; the plan renews automatically until you cancel. Any time left on your trial isn't carried over."}
            </p>
          </div>

          {/* Trust signals */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} grid grid-cols-1 divide-y divide-slate-100 dark:divide-slate-800 md:grid-cols-3 md:divide-x md:divide-y-0`}>
            {[
              { title: "Secure billing", desc: SHOW_BACKUP_SUBSCRIPTION_GATEWAYS
                ? "Payments processed securely via PayMongo. Your plan activates automatically once payment is confirmed."
                : "Payments processed securely by Paddle. Your plan activates automatically once payment is confirmed.", icon: "M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" },
              { title: "Flexible changes", desc: SHOW_BACKUP_SUBSCRIPTION_GATEWAYS
                ? "Upgrade, downgrade, or cancel anytime based on booth usage and event demand."
                : "Cancel any time from the Paddle customer portal. You keep Pro until the end of the period you paid for.", icon: "M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" },
              { title: "Trial friendly", desc: "Start with a 14-day trial when eligible. Switch to a paid plan whenever you're ready.", icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" },
            ].map(({ title, desc, icon }) => (
              <div key={title} className="p-5">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <svg className="h-4 w-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={icon} /></svg>
                  <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</div>
                </div>
                <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
          </>
          )}

          {/* ── Gallery ─────────────────────────────────────────────────────
              Gallery is no longer sold as competing tiers. Retention comes with
              the plan, so this section's job is to show what the current plan
              already includes and to make the next plan up the obvious step.
              Plus and Business are retired; a single optional upgrade replaces
              them once custom domain / analytics ship. */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-6`}>
            <CardHeading
              title="Gallery"
              description="Guests scan a QR code to open their photos and video. Included with every plan."
            />

            {(() => {
              const cycle = plan === "yearly" ? "yearly"
                : plan === "monthly" ? "monthly"
                : "trial";
              const retention =
                cycle === "yearly" ? { label: "12 months", months: 12 }
                : cycle === "monthly" ? { label: "6 months", months: 6 }
                : { label: "7 days", months: 0 };
              const nextUp =
                cycle === "trial" ? { name: "any paid plan", gain: "6 months" }
                : cycle === "monthly" ? { name: "Yearly", gain: "12 months" }
                : null;

              return (
                <>
                  {/* What this plan includes today */}
                  <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 p-5 lg:col-span-2">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-500">
                            Your galleries are kept for
                          </div>
                          <div className="mt-1 text-3xl font-black text-slate-900 dark:text-slate-100">
                            {retention.label}
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {cycle === "trial"
                              ? "Trial galleries expire after a week. Any paid plan extends this."
                              : "Measured from the moment each gallery is created."}
                          </p>
                        </div>
                        <span className="flex-shrink-0 rounded-full bg-blue-50 dark:bg-blue-500/10 px-3 py-1 text-[11px] font-bold text-blue-700 dark:text-blue-400">
                          Included
                        </span>
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {[
                          "Photo and video archive",
                          "QR code sharing",
                          "Event link and embed",
                          "Custom event colours",
                        ].map((f) => (
                          <div key={f} className="flex items-center gap-2">
                            <svg className="h-4 w-4 flex-shrink-0 text-blue-600" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                            <span className="text-sm text-slate-700 dark:text-slate-300">{f}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* The step up — this is what should sell the plan */}
                    {nextUp ? (
                      <div className="rounded-2xl border-2 border-blue-500 bg-white dark:bg-slate-900 p-5 flex flex-col">
                        <div className="text-[11px] font-medium text-blue-600">
                          Keep them longer
                        </div>
                        <div className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
                          {nextUp.gain} on {nextUp.name}
                        </div>
                        <p className="mt-2 flex-1 text-xs text-slate-500 dark:text-slate-400">
                          Guests come back for their photos long after the event. Longer
                          retention means fewer &ldquo;can you resend it?&rdquo; messages.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setBillingCycle(cycle === "monthly" ? "yearly" : "yearly");
                            setShowPlanOptions(true);
                            requestAnimationFrame(() => document.getElementById("plan-section")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                          }}
                          className="mt-4 w-full rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white transition hover:bg-blue-500 active:scale-[0.98]"
                        >
                          See {nextUp.name === "Yearly" ? "Yearly" : "plans"}
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 p-5 flex flex-col justify-center text-center">
                        <div className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                          Longest retention active
                        </div>
                        <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-400/80">
                          Yearly includes the maximum 12&nbsp;months.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Coming next — stated as roadmap, not sold */}
                  <div className="mt-5 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-5">
                    <div className="flex items-center gap-2">
                      <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Coming to Gallery</div>
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
                        In development
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      These are not available yet and are not charged for. They are listed so
                      you know where the gallery is going.
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {[
                        ["View analytics", "See how many guests opened and downloaded"],
                        ["Custom domain", "Serve galleries from your own web address"],
                        ["Your branding only", "Remove Photuna branding from the gallery"],
                      ].map(([t, d]) => (
                        <div key={t} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{d}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              );
            })()}
          </div>

        </>
      )}

      {/* ===== DEVICES TAB =====
          Account-scoped on purpose: this is the list of machines signed into the
          account, which travels with the login. Booth naming, health and remote
          control stay in Remote Booth, which is about the machines themselves. */}
      {!billingOnly && accountTab === "devices" && (() => {
        const DAY = 86400000;
        const freshness = (iso) => {
          const t = iso ? new Date(iso).getTime() : NaN;
          if (Number.isNaN(t)) return { label: "Unknown", dot: "bg-slate-300 dark:bg-slate-600", tone: "text-slate-400 dark:text-slate-500" };
          const age = Date.now() - t;
          if (age < DAY) return { label: "Active today", dot: "bg-emerald-500", tone: "text-emerald-600 dark:text-emerald-400" };
          if (age < 30 * DAY) return { label: "Recently used", dot: "bg-blue-400", tone: "text-blue-600 dark:text-blue-400" };
          return { label: "Idle", dot: "bg-amber-400", tone: "text-amber-600 dark:text-amber-400" };
        };
        // Glyph per device type, so a roster of five devices is scannable by
        // shape rather than by reading near-identical words.
        const glyphFor = (row) => {
          const type = String(row?.device_type || "").toLowerCase();
          const plat = String(row?.platform || "").toLowerCase();
          if (type === "ipad" || type === "android_tablet" || plat.includes("ios") || plat.includes("android")) {
            return "M7 3h10a2 2 0 012 2v14a2 2 0 01-2 2H7a2 2 0 01-2-2V5a2 2 0 012-2zm4 15h2";
          }
          if (type === "mac" || plat.includes("mac") || plat.includes("darwin")) {
            return "M9.75 17L9 20l-1 1h8l-1-1-.75-3M4 5h16a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1z";
          }
          return "M4 6l7-1v6H4V6zm0 7h7v6l-7-1v-5zm9-8.2L20 4v7h-7V4.8zM13 13h7v7l-7-1v-6z";
        };
        const activeToday = accountDevices.filter((d) => {
          const t = d.last_seen_at ? new Date(d.last_seen_at).getTime() : NaN;
          return !Number.isNaN(t) && Date.now() - t < DAY;
        }).length;

        // The list is the truth for "used" on this screen; the context count
        // can trail it by one right after a release. Old rows that have not
        // checked in since the update are listed but take no seat.
        const used = accountDevices.filter(takesSeat).length;
        const staleCount = accountDevices.length - used;
        const seatNumber = new Map();
        accountDevices.filter(takesSeat).forEach((row, i) => seatNumber.set(row.fingerprint, i + 1));
        const limit = deviceSeat?.limit ?? null;
        const full = limit != null && used >= limit;
        const thisIsListed = Boolean(thisFingerprint) && accountDevices.some((d) => d.fingerprint === thisFingerprint);

        return (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr),300px]">
          {/* ── Roster ──────────────────────────────────────────────────── */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-6 sm:p-7`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className={SECTION_TITLE}>Access</div>
                <h3 className="mt-1.5 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Booth devices</h3>
                <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  Every computer and tablet using this account. Each one takes a seat. Name them so you can tell your booths apart,
                  and release any you've sold, reformatted or retired.
                </p>
              </div>
              <button
                type="button"
                onClick={loadAccountDevices}
                disabled={devicesLoading}
                className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <svg className={`h-3.5 w-3.5 ${devicesLoading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                {devicesLoading ? "Refreshing" : "Refresh"}
              </button>
            </div>

            {devicesError && (
              <div className="mt-6 rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300">
                {devicesError}
              </div>
            )}

            {devicesLoading && accountDevices.length === 0 && (
              <div className="mt-6 space-y-2.5">
                {[0, 1].map((i) => (
                  <div key={i} className="h-[86px] animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
                ))}
              </div>
            )}

            {!devicesError && !devicesLoading && accountDevices.length === 0 && (
              <div className="mt-6 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 px-5 py-10 text-center">
                <p className="text-sm text-slate-400 dark:text-slate-500">
                  No devices yet. A Windows PC or tablet is added the first time it opens the app while signed in.
                </p>
              </div>
            )}

            {accountDevices.length > 0 && (
              <div className="mt-6 space-y-2.5">
                {accountDevices.map((d) => {
                  const isThis = d.fingerprint === thisFingerprint;
                  const counted = takesSeat(d);
                  const f = freshness(d.last_seen_at);
                  const renaming = renamingFp === d.fingerprint;
                  const ownName = d.device_name && d.device_name.trim();
                  return (
                    <div
                      key={d.fingerprint}
                      className={`group flex flex-col gap-3 rounded-2xl border p-4 transition-all sm:flex-row sm:items-center sm:gap-4 ${
                        isThis
                          ? "border-blue-300 dark:border-blue-500/50 bg-blue-50/50 dark:bg-blue-500/10"
                          : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600 hover:shadow-slate-200/50 dark:hover:shadow-black/20"
                      }`}
                    >
                      <span className={`relative flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl ${
                        isThis ? "bg-blue-600 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500"
                      }`}>
                        <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={glyphFor(d)} />
                        </svg>
                        {/* Seat number, so "device 2 of 3" can be matched to a row. */}
                        {counted && (
                          <span className={`absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ring-2 ${
                            isThis ? "bg-white text-blue-700 ring-blue-50 dark:ring-slate-900" : "bg-slate-700 dark:bg-slate-600 text-white ring-white dark:ring-slate-900"
                          }`}>
                            {seatNumber.get(d.fingerprint)}
                          </span>
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        {renaming ? (
                          <form
                            className="flex flex-wrap items-center gap-2"
                            onSubmit={(e) => { e.preventDefault(); saveRenameDevice(d.fingerprint); }}
                          >
                            <input
                              autoFocus
                              type="text"
                              value={renameDraft}
                              maxLength={40}
                              placeholder={ownName || deviceTypeLabel(d.device_type, d.platform)}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Escape") cancelRenameDevice(); }}
                              aria-label="Device name"
                              className="w-full max-w-[16rem] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-500/20"
                            />
                            <button type="submit" disabled={renameSaving} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                              {renameSaving ? "Saving…" : "Save"}
                            </button>
                            <button type="button" onClick={cancelRenameDevice} className="rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200">
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{deviceDisplayName(d)}</span>
                            <button
                              type="button"
                              onClick={() => startRenameDevice(d)}
                              title="Rename this device"
                              aria-label={`Rename ${deviceDisplayName(d)}`}
                              className="rounded-md p-1 text-slate-300 dark:text-slate-600 transition hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-300"
                            >
                              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536M9 11l6.232-6.232a2.5 2.5 0 113.536 3.536L12.536 14.536 9 15.5 9.964 12z" /></svg>
                            </button>
                            {isThis && (
                              <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white">This device</span>
                            )}
                          </div>
                        )}

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-medium text-slate-600 dark:text-slate-300">{deviceTypeLabel(d.device_type, d.platform)}</span>
                          {d.custom_name && ownName && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="text-slate-500 dark:text-slate-400">{ownName}</span>
                            </>
                          )}
                          {d.app_version && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">v{d.app_version}</span>
                            </>
                          )}
                          {!counted && (
                            <span
                              title="Recorded by an older version of the app. It takes a seat once it opens the updated app, and is cleared after 90 days unused."
                              className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400"
                            >
                              Not updated yet · no seat
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${f.tone}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${f.dot}`} />
                            {f.label}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">last used {formatDeviceTime(d.last_seen_at)}</span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500">added {formatDeviceTime(d.created_at)}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => releaseDevice(d.fingerprint)}
                        disabled={detachingFp === d.fingerprint || renaming}
                        className="flex-shrink-0 self-start rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:hover:border-red-500/40 dark:hover:bg-red-500/10 dark:hover:text-red-400 disabled:opacity-50 sm:self-auto"
                      >
                        {detachingFp === d.fingerprint ? "Releasing…" : "Release"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="mt-5 text-xs leading-relaxed text-slate-400 dark:text-slate-500">
              Releasing a device frees its seat. It keeps working until it next opens the app, then needs a free seat to get back in.
              To end sessions right away, use Sign out everywhere. Devices unused for 90 days are released automatically.
              Phones and browsers used for Remote Booth never take a seat.
            </p>
          </div>

          {/* ── Standing summary ────────────────────────────────────────── */}
          <aside className="xl:sticky xl:top-6 xl:self-start space-y-4">
            <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-5`}>
              <div className={SECTION_TITLE}>Device seats</div>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-4xl font-bold leading-none tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                  {used}
                </span>
                <span className="text-sm font-medium tabular-nums text-slate-400 dark:text-slate-500">
                  {limit != null ? `of ${limit} in use` : "in use"}
                </span>
              </div>
              {limit != null && (
                <>
                  <div className="mt-3 flex gap-1" aria-hidden="true">
                    {/* One segment per seat: a count of 5 reads faster as five
                        blocks than as a percentage bar. */}
                    {Array.from({ length: Math.max(limit, used) }).map((_, i) => (
                      <span
                        key={i}
                        className={`h-2 flex-1 rounded-full ${
                          i < used ? (i >= limit ? "bg-red-500" : full ? "bg-amber-500" : "bg-blue-600") : "bg-slate-100 dark:bg-slate-800"
                        }`}
                      />
                    ))}
                  </div>
                  <p className={`mt-2 text-xs ${full ? "font-semibold text-amber-700 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"}`}>
                    {used > limit
                      ? `${used - limit} over your plan. Every device here keeps working, but a new one can't join until you're below ${limit}.`
                      : full
                        ? "All seats taken. A new device can't sign in until you release one."
                        : `${limit - used} free, so there's room for another booth device.`}
                  </p>
                </>
              )}

              <div className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-800/60 px-4 py-3.5">
                <div className={SECTION_TITLE}>Active today</div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span className="text-2xl font-bold leading-none tabular-nums tracking-tight text-slate-900 dark:text-slate-100">{activeToday}</span>
                </div>
              </div>

              <dl className="mt-4 space-y-2.5">
                {[
                  ["This device", thisIsListed ? "Using a seat" : thisFingerprint ? "Not registered yet" : "Doesn't use a seat"],
                  ["Your plan allows", limit != null ? `${limit} ${limit === 1 ? "device" : "devices"}` : "—"],
                  ...(staleCount > 0 ? [["Waiting for update", `${staleCount} (no seat)`]] : []),
                  ["Unused devices released", "After 90 days"],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3">
                    <dt className="text-xs text-slate-500 dark:text-slate-400">{k}</dt>
                    <dd className="text-xs font-bold text-slate-800 dark:text-slate-200 text-right">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Ending sessions is a different action from releasing a seat, so
                it stays visually separate rather than sitting in the list. */}
            <div className="overflow-hidden rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10">
              <div className="p-5">
                <div className="flex items-center gap-2">
                  <svg className="h-4 w-4 flex-shrink-0 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg>
                  <div className="text-sm font-bold text-amber-900 dark:text-amber-200">Sign out everywhere</div>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-amber-700 dark:text-amber-300/80">
                  Ends every session on the account, including this one. Use it if a booth device is lost or stolen, or after sharing credentials with someone who no longer needs access.
                </p>
                <button
                  type="button"
                  onClick={signOutEverywhere}
                  disabled={signingOutEverywhere}
                  className="mt-4 w-full rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-amber-700 active:translate-y-0 disabled:translate-y-0 disabled:opacity-60 dark:shadow-none"
                >
                  {signingOutEverywhere ? "Signing out…" : "Sign out everywhere"}
                </button>
              </div>
            </div>
          </aside>
        </div>
        );
      })()}

      {/* ===== BUSINESS TAB =====
          Taking payment is a sequence — pick a gateway, hand over keys, switch
          it on for an event — and none of it works until all three are done, so
          the page is built as a stepper whose discs read real state rather than
          three cards that happen to be numbered. Each provider carries its own
          brand colour on its mark and selected state; four identical grey tiles
          gave no reason to look at any particular one. */}
      {!billingOnly && accountTab === "business" && (() => {
        const PROVIDERS = [
          {
            key: "paymongo",
            name: "PayMongo",
            mark: "PM",
            brand: "#12B8A6",
            region: "Philippines",
            methods: ["GCash", "Maya", "GrabPay", "Cards"],
            configured: paymongoConfigured,
            testMode: paymongoTestMode,
            testLabel: "Test mode",
            docsLabel: "Open PayMongo dashboard",
            docsUrl: "https://dashboard.paymongo.com/developers",
            where: "Developers → API keys. Start with test keys and swap them for live ones before your first paid event.",
            summaryLabel: "Public key",
            summaryValue: paymongoPublicKey,
            saving: paymongoSaving,
            saveLabel: "Validate & connect",
            savingLabel: "Validating…",
            fields: [
              { key: "publicKey", label: "Public key", type: "text", placeholder: "pk_test_… or pk_live_…" },
              { key: "secretKey", label: "Secret key", type: "password", placeholder: "sk_test_… or sk_live_…" },
            ],
            inputs: paymongoKeyInputs,
            setInputs: setPaymongoKeyInputs,
            canSave: Boolean(paymongoKeyInputs.publicKey && paymongoKeyInputs.secretKey),
            onSave: async () => {
              setPaymongoSaving(true);
              try {
                const res = await window.electron?.savePayMongoKeys?.(paymongoKeyInputs);
                if (res?.ok) {
                  setPaymongoConfigured(true);
                  setPaymongoTestMode(res.testMode);
                  setPaymongoPublicKey(paymongoKeyInputs.publicKey.slice(0, 12) + "...");
                  setPaymongoKeyInputs({ publicKey: "", secretKey: "" });
                  showToast?.("PayMongo keys validated and saved");
                } else showToast?.(res?.error || "Failed to validate keys");
              } catch (err) { showToast?.(err?.message || "Failed to save keys"); }
              finally { setPaymongoSaving(false); }
            },
            onDisconnect: async () => {
              const res = await window.electron?.clearPayMongoKeys?.();
              if (res?.ok) {
                setPaymongoConfigured(false); setPaymongoTestMode(false);
                setPaymongoPublicKey(""); setPaymongoKeyInputs({ publicKey: "", secretKey: "" });
                showToast?.("PayMongo keys removed");
              }
            },
          },
          {
            key: "stripe",
            name: "Stripe",
            mark: "S",
            brand: "#635BFF",
            region: "Global",
            methods: ["Cards", "Apple Pay", "Google Pay", "Link"],
            configured: stripeConfigured,
            testMode: stripeTestMode,
            testLabel: "Test mode",
            docsLabel: "Open Stripe dashboard",
            docsUrl: "https://dashboard.stripe.com/apikeys",
            where: "Developers → API keys. The secret key is only shown once, so copy it before closing the page.",
            summaryLabel: "Publishable key",
            summaryValue: stripeKeyDisplay,
            saving: stripeSaving,
            saveLabel: "Validate & connect",
            savingLabel: "Validating…",
            fields: [
              { key: "publishableKey", label: "Publishable key", type: "text", placeholder: "pk_test_… or pk_live_…" },
              { key: "secretKey", label: "Secret key", type: "password", placeholder: "sk_test_… or sk_live_…" },
            ],
            inputs: stripeKeyInputs,
            setInputs: setStripeKeyInputs,
            canSave: Boolean(stripeKeyInputs.publishableKey && stripeKeyInputs.secretKey),
            onSave: async () => {
              setStripeSaving(true);
              try {
                const res = await window.electron?.saveStripeKeys?.(stripeKeyInputs);
                if (res?.ok) {
                  setStripeConfigured(true);
                  setStripeTestMode(res.testMode);
                  setStripeKeyDisplay(stripeKeyInputs.publishableKey.slice(0, 14) + "...");
                  setStripeKeyInputs({ publishableKey: "", secretKey: "" });
                  showToast?.("Stripe keys validated and saved");
                } else showToast?.(res?.error || "Failed to validate keys");
              } catch (err) { showToast?.(err?.message || "Failed to save keys"); }
              finally { setStripeSaving(false); }
            },
            onDisconnect: async () => {
              const res = await window.electron?.clearStripeKeys?.();
              if (res?.ok) {
                setStripeConfigured(false); setStripeTestMode(false);
                setStripeKeyDisplay(""); setStripeKeyInputs({ publishableKey: "", secretKey: "" });
                showToast?.("Stripe keys removed");
              }
            },
          },
          {
            key: "xendit",
            name: "Xendit",
            mark: "X",
            brand: "#4A56E2",
            region: "Indonesia & Philippines",
            methods: ["Cards", "OVO", "DANA", "GoPay", "QRIS", "Virtual Accounts"],
            configured: xenditConfigured,
            testMode: xenditTestMode,
            testLabel: "Test mode",
            docsLabel: "Open Xendit dashboard",
            docsUrl: "https://dashboard.xendit.co/settings/developers#api-keys",
            where: "Settings → API keys. Create a secret key with write access to invoices.",
            summaryLabel: "API key",
            summaryValue: xenditKeyDisplay,
            saving: xenditSaving,
            saveLabel: "Connect Xendit",
            savingLabel: "Saving…",
            fields: [
              {
                key: "apiKey",
                label: "Secret API key",
                type: "password",
                placeholder: "xnd_development_… or xnd_production_…",
                hint: "Keys starting with xnd_development run in test mode.",
              },
            ],
            // Xendit keeps a bare string in state; the descriptor speaks objects,
            // so it is adapted here rather than changing the state shape.
            inputs: { apiKey: xenditKeyInput },
            setInputs: (updater) => {
              const next = typeof updater === "function" ? updater({ apiKey: xenditKeyInput }) : updater;
              setXenditKeyInput(next.apiKey ?? "");
            },
            canSave: Boolean(xenditKeyInput),
            onSave: async () => {
              setXenditSaving(true);
              try {
                const res = await window.electron?.saveXenditKeys?.({ apiKey: xenditKeyInput });
                if (res && !res.ok) { showToast?.(res.error || "Failed to save key"); return; }
                setXenditConfigured(true);
                setXenditTestMode(res?.testMode ?? xenditKeyInput.startsWith("xnd_development"));
                setXenditKeyDisplay(xenditKeyInput.slice(0, 16) + "...");
                setXenditKeyInput("");
                showToast?.("Xendit key saved");
              } catch (err) { showToast?.(err?.message || "Failed to save key"); }
              finally { setXenditSaving(false); }
            },
            onDisconnect: async () => {
              await window.electron?.clearXenditKeys?.().catch(() => {});
              setXenditConfigured(false); setXenditTestMode(false);
              setXenditKeyDisplay(""); setXenditKeyInput("");
              showToast?.("Xendit key removed");
            },
          },
          {
            key: "paypal",
            name: "PayPal",
            mark: "PP",
            brand: "#0070BA",
            region: "200+ countries",
            methods: ["PayPal Wallet", "Pay Later", "Venmo", "Cards"],
            configured: paypalConfigured,
            testMode: paypalSandboxMode,
            testLabel: "Sandbox",
            docsLabel: "Open PayPal developer",
            docsUrl: "https://developer.paypal.com/dashboard/applications",
            where: "Apps & Credentials. Create a REST app, then copy its client ID and secret.",
            summaryLabel: "Client ID",
            summaryValue: paypalClientIdDisplay,
            saving: paypalSaving,
            saveLabel: "Connect PayPal",
            savingLabel: "Saving…",
            fields: [
              { key: "clientId", label: "Client ID", type: "text", placeholder: "Sandbox or Live client ID" },
              { key: "clientSecret", label: "Client secret", type: "password", placeholder: "Sandbox or Live client secret" },
            ],
            inputs: paypalKeyInputs,
            setInputs: setPaypalKeyInputs,
            canSave: Boolean(paypalKeyInputs.clientId && paypalKeyInputs.clientSecret),
            // PayPal cannot infer its environment from the key, so it is asked.
            extra: (
              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-700 dark:text-slate-300">Sandbox mode</div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Take test payments without charging a real card.</p>
                </div>
                <SettingToggle checked={paypalSandboxMode} onChange={setPaypalSandboxMode} label="Sandbox mode" />
              </div>
            ),
            onSave: async () => {
              setPaypalSaving(true);
              try {
                const res = await window.electron?.savePaypalKeys?.({ ...paypalKeyInputs, sandboxMode: paypalSandboxMode });
                if (res && !res.ok) { showToast?.(res.error || "Failed to save credentials"); return; }
                setPaypalConfigured(true);
                setPaypalSandboxMode(res?.sandboxMode ?? paypalSandboxMode);
                setPaypalClientIdDisplay(paypalKeyInputs.clientId.slice(0, 14) + "...");
                setPaypalKeyInputs({ clientId: "", clientSecret: "" });
                showToast?.("PayPal credentials saved");
              } catch (err) { showToast?.(err?.message || "Failed to save credentials"); }
              finally { setPaypalSaving(false); }
            },
            onDisconnect: async () => {
              await window.electron?.clearPaypalKeys?.().catch(() => {});
              setPaypalConfigured(false); setPaypalSandboxMode(false);
              setPaypalClientIdDisplay(""); setPaypalKeyInputs({ clientId: "", clientSecret: "" });
              showToast?.("PayPal credentials removed");
            },
          },
        ];

        const selected = PROVIDERS.find((p) => p.key === activeProvider) || null;
        const paidEvents = events.filter((e) => e.settings?.business?.paymentEnabled);
        // Paid events whose currency the chosen gateway can't take. The open
        // event is judged on its live edits, the rest on what they saved.
        const currencyProblems = events
          .map((e) => ({ ev: e, problem: currentEvent?.id === e.id ? sessionPaymentProblem : eventPaymentProblem(e) }))
          .filter((x) => x.problem);

        /* Selecting a gateway is an account decision, but it has always been
           stored inside the open event's settings.business. Writing it to every
           event keeps the existing per-event reads working untouched while
           making the choice behave the way this tab presents it — and it fixes
           the case where nothing persisted at all because no event was open. */
        const chooseProvider = (key) => {
          const newProvider = activeProvider === key ? null : key;
          setActiveProvider(newProvider);
          if (!events.length) return;
          const updatedEvents = events.map((e) => ({
            ...e,
            settings: {
              ...(e.settings ?? {}),
              business: { ...(e.settings?.business ?? {}), activeProvider: newProvider },
            },
          }));
          setEvents(updatedEvents);
          if (currentEvent) {
            setCurrentEvent(updatedEvents.find((e) => e.id === currentEvent.id) ?? currentEvent);
          }
          native?.setEvents?.(updatedEvents, ctx)?.catch?.(() => {});
        };

        // The discs report whether the step is actually done, so the rail is a
        // progress reading rather than three decorative numbers.
        const stepDone = [
          Boolean(activeProvider),
          Boolean(selected?.configured),
          paidEvents.length > 0,
        ];
        const liveReady = stepDone.every(Boolean) && !(selected?.testMode) && currencyProblems.length === 0;

        /* A plain function, deliberately not a component: declaring a component
           inside render gives it a new type every pass, which would remount the
           credential inputs and drop focus on each keystroke. */
        const step = (i, title, hint, body) => (
          <div className="relative pl-12 pb-8 last:pb-0">
            {/* Connector: stops at the last disc instead of trailing off. */}
            {i < 2 && (
              <span
                aria-hidden="true"
                className={`absolute left-[15px] top-9 bottom-1 w-px ${stepDone[i] ? "bg-blue-300 dark:bg-blue-500/50" : "bg-slate-200 dark:bg-slate-700"}`}
              />
            )}
            <span
              aria-hidden="true"
              className={`absolute left-0 top-1 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                stepDone[i]
                  ? "bg-blue-600 text-white"
                  : "border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500"
              }`}
            >
              {stepDone[i] ? (
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
              ) : i + 1}
            </span>
            <div className="pt-0.5">
              <h4 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">{title}</h4>
              <p className="mt-1 text-sm leading-relaxed text-slate-500 dark:text-slate-400">{hint}</p>
              <div className="mt-4">{body}</div>
            </div>
          </div>
        );

        return (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr),300px]">
          {/* ── The work, as a sequence ─────────────────────────────────── */}
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-6 sm:p-7`}>
            <div className={SECTION_TITLE}>Payments</div>
            <h3 className="mt-1.5 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Take payment at the booth</h3>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              Three things have to be true before a guest can be charged. Each one is ticked off below as you complete it.
            </p>

            {currencyProblems.length > 0 && (
              <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                <p className="font-semibold">
                  {currencyProblems.length === 1 ? "1 paid event" : `${currencyProblems.length} paid events`} can&apos;t take payments as set up
                </p>
                <ul className="mt-1.5 space-y-0.5 text-xs">
                  {currencyProblems.slice(0, 5).map(({ ev, problem }) => (
                    <li key={ev.id}><b className="font-semibold">{ev.name || "Untitled event"}</b>: {gatewayName(problem.gateway)} can&apos;t take {problem.currency}.</li>
                  ))}
                </ul>
                <p className="mt-2 text-xs leading-relaxed">
                  Choose a gateway below that takes that currency, or change the currency in Events → Session → Pricing. These events can&apos;t start the booth until then.
                </p>
              </div>
            )}

            <div className="mt-7">
              {/* ── 1 · Provider ── */}
              {step(
                0,
                "Choose a gateway",
                "One at a time, for the whole account. Gateways that cannot take the open event's currency (set in Events → Session → Pricing) are unavailable.",
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {PROVIDERS.map((p) => {
                    const isActive = activeProvider === p.key;
                    const supportedCurrencies = GATEWAY_SUPPORTED_CURRENCIES[p.key];
                    const currencyMatch = !supportedCurrencies || supportedCurrencies.includes(String(currency).toUpperCase());
                    const isDisabled = !currencyMatch && !isActive;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        disabled={isDisabled}
                        aria-pressed={isActive}
                        onClick={() => { if (!isDisabled) chooseProvider(p.key); }}
                        // The selected ring takes the provider's own colour, so
                        // the choice is legible at a glance across the grid.
                        style={isActive ? { borderColor: p.brand, boxShadow: `0 0 0 3px ${p.brand}1f` } : undefined}
                        className={`group relative overflow-hidden rounded-2xl border p-4 text-left transition-all duration-200 ${
                          isDisabled
                            ? "cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/30 opacity-60"
                            : isActive
                              ? "bg-white dark:bg-slate-800"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600 hover:shadow-slate-200/60 dark:hover:shadow-black/20"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-sm font-black tracking-tight text-white"
                            style={{ backgroundColor: p.brand }}
                          >
                            {p.mark}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{p.name}</span>
                              {p.configured && (
                                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500" title="Credentials stored">
                                  <svg className="h-2.5 w-2.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={4} d="M5 13l4 4L19 7" /></svg>
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">{p.region}</p>
                          </div>
                          <span
                            className={`mt-1 h-4 w-4 flex-shrink-0 rounded-full border-2 transition-all ${isActive ? "border-transparent" : "border-slate-300 dark:border-slate-600"}`}
                            style={isActive ? { backgroundColor: p.brand } : undefined}
                          >
                            {isActive && <span className="block h-full w-full scale-[0.4] rounded-full bg-white" />}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-1">
                          {p.methods.map((m) => (
                            <span key={m} className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">{m}</span>
                          ))}
                        </div>

                        {!currencyMatch && (
                          <p className="mt-2.5 text-[10px] leading-snug text-red-500 dark:text-red-400">
                            {p.key === "xendit"
                              ? `Xendit accounts default to PHP. Switch the event currency to PHP in Events → Session → Pricing, or ask Xendit to enable ${currency}.`
                              : `Cannot settle in ${currency}. Supports ${(GATEWAY_SUPPORTED_CURRENCIES[p.key] ?? []).join(", ")}.`}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* ── 2 · Credentials ── */}
              {step(
                1,
                selected ? `Connect ${selected.name}` : "Connect your account",
                selected ? selected.where : "Pick a gateway above and its credential fields appear here.",
                !selected ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 px-5 py-8 text-center">
                    <p className="text-sm text-slate-400 dark:text-slate-500">Waiting on a gateway.</p>
                  </div>
                ) : selected.configured ? (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                    <div className="h-1" style={{ backgroundColor: selected.brand }} />
                    <div className="flex flex-col gap-4 bg-white dark:bg-slate-900 p-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className={SECTION_TITLE}>{selected.summaryLabel}</div>
                        <div className="mt-1 font-mono text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {selected.summaryValue || "stored"}
                        </div>
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <svg className="h-3.5 w-3.5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                          Encrypted on this machine — never uploaded to Photuna.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={selected.onDisconnect}
                        className="flex-shrink-0 self-start rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-red-600 dark:text-red-400 transition hover:border-red-200 hover:bg-red-50 dark:hover:border-red-500/40 dark:hover:bg-red-500/10 sm:self-auto"
                      >
                        Disconnect
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                    {/* A hairline in the gateway's colour ties the form to the
                        tile that opened it. */}
                    <div className="h-1" style={{ backgroundColor: selected.brand }} />
                    <div className="space-y-4 bg-slate-50/70 dark:bg-slate-800/40 p-5">
                      {selected.fields.map((f) => (
                        <div key={f.key}>
                          <label htmlFor={`gw-${selected.key}-${f.key}`} className={SECTION_TITLE}>{f.label}</label>
                          <div className="relative mt-1.5">
                            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-300 dark:text-slate-600">
                              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" /></svg>
                            </span>
                            <input
                              id={`gw-${selected.key}-${f.key}`}
                              type={f.type}
                              autoComplete="off"
                              spellCheck={false}
                              value={selected.inputs[f.key] ?? ""}
                              placeholder={f.placeholder}
                              onChange={(e) => {
                                const v = e.target.value;
                                selected.setInputs((prev) => ({ ...prev, [f.key]: v }));
                              }}
                              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-3 pl-10 pr-3.5 font-mono text-sm text-slate-800 dark:text-slate-200 outline-none transition placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-500/20"
                            />
                          </div>
                          {f.hint && <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500">{f.hint}</p>}
                        </div>
                      ))}
                      {selected.extra}
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          disabled={selected.saving || !selected.canSave}
                          onClick={selected.onSave}
                          className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 active:translate-y-0 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none dark:shadow-none"
                        >
                          {selected.saving ? selected.savingLabel : selected.saveLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => window.system?.openExternal?.(selected.docsUrl)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 underline-offset-4 transition hover:text-slate-800 dark:hover:text-slate-200 hover:underline"
                        >
                          {selected.docsLabel}
                          <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                        </button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
                        Keys are encrypted on this machine only. Each booth PC needs its own copy.
                      </p>
                    </div>
                  </div>
                )
              )}

              {/* ── 3 · Per-event switch ── */}
              {step(
                2,
                "Switch it on for an event",
                "A connected gateway charges nobody by itself. Price and payment methods are set per event.",
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5">
                  <ol className="space-y-3">
                    {[
                      ["Open the event", "then go to Session"],
                      ["Switch Mode to Business", "the option unlocks once step 2 is done"],
                      ["Turn on Enable payment", "then pick methods and set your price"],
                    ].map(([what, where], i) => (
                      <li key={what} className="flex items-baseline gap-3">
                        <span className="w-4 flex-shrink-0 text-right text-xs font-bold tabular-nums text-slate-300 dark:text-slate-600">{i + 1}</span>
                        <span className="text-sm text-slate-700 dark:text-slate-300">
                          {what}
                          <span className="text-slate-400 dark:text-slate-500"> — {where}</span>
                        </span>
                      </li>
                    ))}
                  </ol>

                  {paidEvents.length > 0 && (
                    <div className="mt-5 border-t border-slate-100 dark:border-slate-800 pt-4">
                      <div className={SECTION_TITLE}>Charging guests</div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {paidEvents.slice(0, 8).map((e) => (
                          <span key={e.id} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {e.name}
                          </span>
                        ))}
                        {paidEvents.length > 8 && (
                          <span className="px-1 py-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">+{paidEvents.length - 8} more</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── Standing summary ────────────────────────────────────────── */}
          <aside className="xl:sticky xl:top-6 xl:self-start space-y-4">
            <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} overflow-hidden`}>
              <div className="h-1.5" style={{ backgroundColor: selected ? selected.brand : "#cbd5e1" }} />
              <div className="p-5">
                <div className={SECTION_TITLE}>Status</div>
                <div className="mt-2 flex items-center gap-3">
                  {selected ? (
                    <span
                      className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl text-xs font-black text-white"
                      style={{ backgroundColor: selected.brand }}
                    >
                      {selected.mark}
                    </span>
                  ) : (
                    <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-300 dark:text-slate-600">
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100 truncate">
                      {selected ? selected.name : "No gateway"}
                    </div>
                    <div className={`text-xs font-semibold ${
                      !selected ? "text-slate-400 dark:text-slate-500"
                        : currencyProblems.length > 0 ? "text-red-600 dark:text-red-400"
                        : !selected.configured ? "text-amber-600 dark:text-amber-400"
                        : selected.testMode ? "text-amber-600 dark:text-amber-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}>
                      {!selected ? "Not selected"
                        : currencyProblems.length > 0 ? "Currency not supported"
                        : !selected.configured ? "Keys needed"
                        : selected.testMode ? selected.testLabel
                        : "Live"}
                    </div>
                  </div>
                </div>

                {/* The number the operator actually cares about, at a size that
                    says so. */}
                <div className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-800/60 px-4 py-3.5">
                  <div className={SECTION_TITLE}>Events charging</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tabular-nums leading-none tracking-tight text-slate-900 dark:text-slate-100">
                      {paidEvents.length}
                    </span>
                    <span className="text-sm font-medium tabular-nums text-slate-400 dark:text-slate-500">/ {events.length}</span>
                  </div>
                </div>

                <dl className="mt-4 space-y-2.5">
                  {[
                    ["Currency", String(currency || "—").toUpperCase()],
                    ["Connected gateways", `${PROVIDERS.filter((p) => p.configured).length} of ${PROVIDERS.length}`],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3">
                      <dt className="text-xs text-slate-500 dark:text-slate-400">{k}</dt>
                      <dd className="text-xs font-bold tabular-nums text-slate-800 dark:text-slate-200">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>

            {/* One honest line about what is still missing, rather than a
                banner repeated on every card. */}
            {!liveReady && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-4">
                <div className="flex items-start gap-2.5">
                  <svg className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" /></svg>
                  <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                    {!stepDone[0]
                      ? "Pick a gateway to start taking payments."
                      : !stepDone[1]
                        ? `${selected.name} is selected but has no keys yet — guests cannot be charged.`
                        : selected?.testMode
                          ? `${selected.name} is in ${selected.testLabel.toLowerCase()}. Swap in live keys before your next paid event.`
                          : "Keys are stored, but no event has payment turned on yet."}
                  </p>
                </div>
              </div>
            )}

            {liveReady && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-4">
                <div className="flex items-start gap-2.5">
                  <svg className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-500" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                  <p className="text-xs leading-relaxed text-emerald-800 dark:text-emerald-300">
                    Ready to take live payments through {selected.name}.
                  </p>
                </div>
              </div>
            )}
          </aside>
        </div>
        );
      })()}

      {/* ===== PREFERENCES TAB ===== */}


      {/* ===== SYSTEM HEALTH TAB ===== */}

      {/* ===== RECEIPT ===== */}
      {openReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 receipt-no-print" onClick={() => setOpenReceipt(null)}>
          <div
            id="receipt-print-area"
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_32px_80px_rgba(0,0,0,0.15)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-slate-100 px-6 py-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Payment receipt</div>
                  <div className="mt-1 text-lg font-bold text-slate-900">Studio Photuna</div>
                  <div className="text-xs text-slate-500">studiophotuna.com</div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenReceipt(null)}
                  className="receipt-no-print flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition hover:bg-slate-50 hover:text-slate-600"
                  aria-label="Close receipt"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            </div>

            <div className="px-6 py-5">
              <div className="text-3xl font-black tabular-nums text-slate-900">{formatMoney(openReceipt.amount_centavos, openReceipt.currency)}</div>
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Paid
              </div>

              <dl className="mt-5 divide-y divide-slate-100 text-sm">
                {[
                  ["Receipt no.", openReceipt.receipt_number],
                  ["Date paid", formatReceiptDate(openReceipt.paid_at, true)],
                  ["Description", openReceipt.description || "Photuna subscription"],
                  ["Covers", openReceipt.period_end ? `${formatReceiptDate(openReceipt.period_start)} – ${formatReceiptDate(openReceipt.period_end)}` : "—"],
                  ["Paid with", openReceipt.method || openReceipt.provider],
                  ["Billed to", accountForm?.email || user?.email || "—"],
                  ["Reference", openReceipt.reference],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-4 py-2.5">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="max-w-[62%] break-words text-right font-semibold text-slate-800">{v}</dd>
                  </div>
                ))}
              </dl>

              {/* An operator may hand this to a bookkeeper, so it must not be
                  mistaken for a BIR Official Receipt. */}
              <p className="mt-4 text-[11px] leading-relaxed text-slate-400">
                This is a payment receipt for your records. It is not a BIR Official Receipt.
                Questions? support@studiophotuna.com
              </p>
            </div>

            <div className="receipt-no-print flex flex-wrap gap-2 border-t border-slate-100 px-6 py-4">
              <button
                type="button"
                onClick={saveReceiptPdf}
                disabled={Boolean(receiptBusy)}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
              >
                {receiptBusy === "pdf" ? "Saving…" : "Save as PDF"}
              </button>
              <button
                type="button"
                onClick={printReceipt}
                disabled={Boolean(receiptBusy)}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                {receiptBusy === "print" ? "Opening…" : "Print"}
              </button>
              <button
                type="button"
                onClick={() => setOpenReceipt(null)}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== PADDLE CHECKOUT (finishes in the browser) ===== */}
      {paddleCheckout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={closePaddleCheckout}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="paddle-checkout-title"
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_32px_80px_rgba(0,0,0,0.15)] dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div>
                <h3 id="paddle-checkout-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {paymongoStatus === "confirmed" ? "You're on Pro" : "Finish checkout in your browser"}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Studio Photuna Pro {paddleCheckout.cycle === "yearly" ? "Yearly" : "Monthly"} ·{" "}
                  {paddleCheckout.cycle === "yearly" ? `${PADDLE_PRICES.yearly.annual} / year` : `${PADDLE_PRICES.monthly.headline} / month`}
                </p>
              </div>
              <button type="button" onClick={closePaddleCheckout} aria-label="Close" className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            {paymongoStatus === "confirmed" ? (
              <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-500/15">
                  <svg className="h-7 w-7 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300">Payment confirmed and your plan is active. Paddle emails the receipt; it also appears under Billing history.</p>
                <button type="button" onClick={closePaddleCheckout} className={BTN_PRIMARY}>Done</button>
              </div>
            ) : (
              <div className="space-y-5 px-6 py-5">
                <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
                  {[
                    <>Sign in on studiophotuna.com as <b className="font-semibold text-slate-900 dark:text-slate-100">{user?.email || "this account"}</b>. Use the same account as this app, or the plan lands on a different one.</>,
                    <>Choose <b className="font-semibold text-slate-900 dark:text-slate-100">{paddleCheckout.cycle === "yearly" ? "Yearly" : "Monthly"}</b> and press the Paddle button. Pay by card or any method Paddle offers.</>,
                    <>Come back here. Pro switches on by itself once Paddle confirms the payment, usually within a minute.</>,
                  ].map((step, i) => (
                    <li key={i} className="flex gap-3">
                      <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">{i + 1}</span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>

                <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300" role="status">
                  <span className="h-2 w-2 flex-shrink-0 animate-pulse rounded-full bg-blue-500" />
                  Waiting for Paddle to confirm the payment…
                </div>

                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => openInBrowser(paddleCheckoutUrl(paddleCheckout.cycle))} className={BTN_GHOST}>
                    Open checkout again
                  </button>
                  <button type="button" onClick={() => runPaymentCheck({ manual: true })} disabled={checkingPayment} className={BTN_PRIMARY}>
                    {checkingPayment ? "Checking…" : "I've paid — check now"}
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
                  Closing this window doesn&apos;t cancel anything. If you&apos;ve paid, Pro activates on its own; please don&apos;t pay twice.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== PAYMONGO PAYMENT MODAL ===== */}
      {/* Backup gateway: only reachable while SHOW_BACKUP_SUBSCRIPTION_GATEWAYS is on. */}
      {showPaymongoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4" onClick={closePaymongoModal}>
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-[0_32px_80px_rgba(0,0,0,0.15)] overflow-hidden" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Pay via {checkoutGateway === "paypal" ? "PayPal" : "PayMongo"}</h3>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                  <span>
                    {paymongoPlanType === "gallery"
                      ? `Gallery ${paymongoPlan.charAt(0).toUpperCase() + paymongoPlan.slice(1)}`
                      : `Pro ${paymongoPlan.charAt(0).toUpperCase() + paymongoPlan.slice(1)}`}
                    {" — "}
                  </span>
                  {discountResult?.valid ? (
                    <>
                      <span className="line-through text-slate-400">
                        ₱{PAYMONGO_PHP_AMOUNTS[paymongoPlan]?.toLocaleString("en-PH") ?? ""}
                        {paymongoPlanType === "gallery" ? "/mo" : ""}
                      </span>
                      <span className="font-bold text-emerald-600">
                        ₱{discountResult.discountedAmountPhp?.toLocaleString("en-PH")}
                        {paymongoPlanType === "gallery" ? "/mo" : ""}
                      </span>
                    </>
                  ) : (
                    <span>
                      ₱{PAYMONGO_PHP_AMOUNTS[paymongoPlan]?.toLocaleString("en-PH") ?? ""}
                      {paymongoPlanType === "gallery" ? "/mo" : ""}
                    </span>
                  )}
                </p>
              </div>
              <button type="button" onClick={closePaymongoModal} className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-600 transition">
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            {/* Body */}
            <div className="flex flex-col items-center gap-5 p-8">

              {/* Code entry + proceed step */}
              {paymongoStatus === "idle" && (
                <div className="w-full space-y-4">
                  {/* Gateway picker. Two options, both visible — the choice
                      changes which currency rails the payment takes, so it is
                      not something to hide behind a dropdown. */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-500">Pay with</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { key: "paymongo", name: "PayMongo", sub: "GCash · Maya · Cards", brand: "#12B8A6", mark: "PM" },
                        { key: "paypal", name: "PayPal", sub: "PayPal balance · Cards", brand: "#0070BA", mark: "PP" },
                      ].map((g) => {
                        const active = checkoutGateway === g.key;
                        return (
                          <button
                            key={g.key}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setCheckoutGateway(g.key)}
                            style={active ? { borderColor: g.brand, boxShadow: `0 0 0 3px ${g.brand}1f` } : undefined}
                            className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-all ${
                              active ? "bg-white" : "border-slate-200 bg-white hover:border-slate-300"
                            }`}
                          >
                            <span
                              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-[10px] font-black text-white"
                              style={{ backgroundColor: g.brand }}
                            >
                              {g.mark}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs font-bold text-slate-900">{g.name}</span>
                              <span className="block truncate text-[10px] text-slate-400">{g.sub}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Price display */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
                    {discountResult?.valid ? (
                      <>
                        <p className="text-sm text-slate-400 line-through">₱{PAYMONGO_PHP_AMOUNTS[paymongoPlan]?.toLocaleString("en-PH")}</p>
                        <p className="text-3xl font-black text-slate-900">₱{discountResult.discountedAmountPhp?.toLocaleString("en-PH")}</p>
                        <p className="mt-1 text-xs font-semibold text-emerald-600">You save ₱{discountResult.savingsPhp?.toLocaleString("en-PH")}</p>
                      </>
                    ) : (
                      <p className="text-3xl font-black text-slate-900">₱{PAYMONGO_PHP_AMOUNTS[paymongoPlan]?.toLocaleString("en-PH")}</p>
                    )}
                  </div>

                  {/* Discount code input */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-500">Discount code (optional)</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={discountCode}
                        onChange={(e) => { setDiscountCode(e.target.value.toUpperCase()); setDiscountResult(null); }}
                        placeholder="Enter code"
                        className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 placeholder:font-sans placeholder:normal-case focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                      <button
                        type="button"
                        disabled={!discountCode.trim() || discountApplying}
                        onClick={async () => {
                          if (!discountCode.trim()) return;
                          setDiscountApplying(true);
                          try {
                            const result = await licensingApi.validateDiscountCode(discountCode.trim(), paymongoPlan);
                            setDiscountResult(result);
                            if (!result.valid) showToast?.(result.error || "Invalid discount code");
                          } catch (err) {
                            showToast?.(err?.message || "Failed to validate code");
                          } finally {
                            setDiscountApplying(false);
                          }
                        }}
                        className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {discountApplying ? "…" : "Apply"}
                      </button>
                    </div>
                    {discountResult?.valid && (
                      <p className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-emerald-600">
                        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                        Code applied
                      </p>
                    )}
                    {discountResult && !discountResult.valid && (
                      <p className="mt-1.5 text-xs font-semibold text-red-500">{discountResult.error}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={proceedToCheckout}
                    className="w-full rounded-lg bg-blue-600 py-3 text-sm font-bold text-white shadow-md transition-all hover:bg-blue-500 active:scale-[0.98]"
                  >
                    {discountResult?.valid
                      ? `Proceed — ₱${discountResult.discountedAmountPhp?.toLocaleString("en-PH")}`
                      : "Proceed to Payment"}
                  </button>
                </div>
              )}

              {/* Loading state */}
              {paymongoStatus === "loading" && (
                <div className="flex flex-col items-center gap-3 py-6">
                  <div className="h-10 w-10 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />
                  <p className="text-sm text-slate-500">{checkoutGateway === "paypal" ? "Opening PayPal checkout…" : "Generating payment link…"}</p>
                </div>
              )}

              {/* Error state */}
              {paymongoStatus === "error" && (
                <div className="flex flex-col items-center gap-3 py-4 text-center">
                  <svg className="h-10 w-10 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" /></svg>
                  <p className="text-sm font-semibold text-red-600">{paymongoError}</p>
                  <button type="button" onClick={() => setPaymongoStatus("idle")} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-500">Try again</button>
                </div>
              )}

              {/* Confirmed */}
              {paymongoStatus === "confirmed" && (
                <div className="flex flex-col items-center gap-3 py-6 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
                    <svg className="h-8 w-8 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                  </div>
                  <p className="text-base font-bold text-slate-900">Payment Confirmed!</p>
                  <p className="text-sm text-slate-500">Your plan is being activated…</p>
                </div>
              )}

              {/* QR + polling */}
              {(paymongoStatus === "polling") && (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                    <QRCodeSVG value={paymongoCheckoutUrl || ' '} size={208} />
                  </div>

                  <div className="text-center space-y-1">
                    <p className="text-xs text-slate-500">
                      {checkoutGateway === "paypal"
                        ? "Finish in the browser tab that opened, or scan to pay on your phone"
                        : "Scan with any QR payment app"}
                    </p>
                    {paymongoCheckoutUrl && (
                      <p className="mt-1 break-all text-[10px] text-slate-400" title="The PayMongo link this QR points to">
                        {paymongoCheckoutUrl}
                      </p>
                    )}
                    <div className="flex items-center justify-center gap-1.5 text-xs text-blue-500">
                      <div className="h-2 w-2 animate-pulse rounded-full bg-blue-500" />
                      Waiting for payment…
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => { window.system?.openExternal?.(paymongoCheckoutUrl) ?? window.open(paymongoCheckoutUrl, "_blank", "noopener,noreferrer"); }}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                      Open in browser
                    </button>
                    <button
                      type="button"
                      onClick={() => runPaymentCheck({ manual: true })}
                      disabled={checkingPayment}
                      className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                    >
                      {checkingPayment ? "Checking…" : "I've paid — check now"}
                    </button>
                  </div>
                  <p className="text-center text-[11px] text-slate-400">
                    Paid already? Your plan is activated the moment payment clears, even if this window is closed.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const openEventsLibrary = () => {
    setActiveMain("events");
  };

  const createNewEventFromHome = () => {
    setCurrentEvent(null);
    setActiveMain("events");
    setNewEventSignal((n) => n + 1);
  };
  const openEventEditor = (eventToOpen) => {
    if (!eventToOpen) {
      showToast?.("No event selected");
      return;
    }

    setCurrentEvent(eventToOpen);
    setActiveSub("branding");
    setActiveMain("dashboard");
  };

  const openLatestEventFromHome = () => {
    if (!events.length) {
      showToast?.("No saved events yet");
      setActiveMain("events");
      return;
    }

    openEventEditor(events[0]);
  };

  const accountCreatedMs = user?.created_at ? Date.parse(user.created_at) : NaN;
  const showBoothReady = hydrated && !boothReadyHidden
    && Number.isFinite(accountCreatedMs) && Date.now() - accountCreatedMs < BOOTH_READY_WINDOW_MS;
  const boothReadyStatus = {
    installed: true, // they are looking at the app
    account: Boolean(user),
    event: events.length > 0,
    camera: Boolean(usbCamera.connected || hasWebcam),
    photo: events.some((ev) => (ev.sessions?.length ?? 0) > 0),
  };
  const boothReadyActions = {
    event: { label: "Create event", hint: "Name it after your next booking. You can change everything later.", onClick: createNewEventFromHome },
    camera: {
      label: "Set up camera",
      hint: "Plug in a webcam, or connect a Canon, Nikon or Sony camera by USB.",
      onClick: () => { setActiveSettingsTab("camera"); setActiveMain("settings"); },
    },
    photo: {
      label: events.length ? "Open event" : "Create event first",
      hint: "Open your event and press Start booth to take a test photo.",
      onClick: events.length ? openLatestEventFromHome : createNewEventFromHome,
    },
  };

  const renderHomeDashboard = () => {
    // Sessions per day over the last week, for the activity chart.
    const activityDays = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const label = d.toLocaleDateString("en", { month: "short", day: "numeric" });
      const count = events.reduce((sum, ev) =>
        sum + (ev.sessions ?? []).filter((sess) => {
          try { return new Date(sess.createdAt).toDateString() === d.toDateString(); } catch { return false; }
        }).length, 0);
      activityDays.push({ date: label, sessions: count });
    }
    const weekSessions = activityDays.reduce((n, d) => n + d.sessions, 0);
    const storageOk = !!getEffectiveStoragePath();
    const planOk = !!(license?.active || gating?.allow);
    const openSettingsTab = (tab) => { setActiveSettingsTab(tab); setActiveMain("settings"); };

    // Everything the booth needs before guests arrive, in one strip. Each item
    // opens the place where it is set up.
    const printsLeftHint = typeof homePrintsLeft?.remaining === "number"
      ? `${homePrintsLeft.remaining} prints left${homePrintsLeft.source === "counted" ? " (counted)" : ""}`
      : null;
    const readiness = [
      { label: "Printer", ok: printerOnline, value: printerOnline ? "Online" : "Offline", hint: printerOnline ? (printsLeftHint || selectedPrinter || "Ready to print") : (printerStatusText || "No printer selected"), onClick: () => openSettingsTab("printing") },
      { label: "Camera", ok: cameraOnline, value: cameraOnline ? "Ready" : "Not detected", hint: cameraOnline ? "Capturing at the set resolution" : "Connect a webcam or USB camera", onClick: () => openSettingsTab("camera") },
      { label: "Storage", ok: storageOk, value: storageOk ? "Configured" : "Not set", hint: storageOk ? "Sessions are saved on this PC" : "Choose where sessions are saved", onClick: () => openSettingsTab("storage") },
      { label: "Plan", ok: planOk, value: licenseLoading && !plan ? "…" : planDisplayName, hint: planOk ? "Active" : "Choose a plan to remove limits", onClick: () => setActiveMain("subscription") },
    ];

    return (
      <div className="space-y-8">
        {showBoothReady && (
          <BoothReadyChecklist status={boothReadyStatus} actions={boothReadyActions} onDismiss={hideBoothReady} />
        )}

        {/* Guests who paid and then left before finishing (last 14 days) */}
        {(() => {
          const since = Date.now() - 14 * 86400000;
          const hits = events.flatMap((ev) => (ev.sessions ?? [])
            .filter((sess) => sess?.paidUnfinished && Date.parse(sess.createdAt) >= since)
            .map(() => ev.name || "Untitled event"));
          if (hits.length === 0) return null;
          const names = Array.from(new Set(hits));
          return (
            <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 dark:border-amber-500/30 dark:bg-amber-500/10 sm:flex-row sm:items-center sm:justify-between" role="status">
              <div>
                <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  {hits.length === 1 ? "A guest paid but didn't finish" : `${hits.length} guests paid but didn't finish`}
                </div>
                <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-300">
                  In the last 14 days at {names.slice(0, 2).join(" and ")}{names.length > 2 ? ` and ${names.length - 2} more` : ""}. Check whether a refund or a free session is due.
                </p>
              </div>
              <button type="button" onClick={() => setActiveMain("reports")} className={`${BTN_GHOST} flex-shrink-0`}>See in Reports</button>
            </div>
          );
        })()}

        <PageHero
          title={boothIdentityName ? `Welcome back, ${boothIdentityName}` : "Welcome back"}
          description={`${boothLocation ? `${boothLocation} · ` : ""}${events.length} event${events.length !== 1 ? "s" : ""} · ${templates.length} template${templates.length !== 1 ? "s" : ""} in your library`}
        >
          <button type="button" onClick={openLatestEventFromHome} className={BTN_GHOST}>
            Resume latest
          </button>
          <button type="button" onClick={createNewEventFromHome} className={BTN_PRIMARY}>
            New event
          </button>
        </PageHero>

        {/* Booth readiness */}
        <section aria-labelledby="home-ready">
          <h2 id="home-ready" className={`${SECTION_TITLE} mb-3`}>Booth readiness</h2>
          <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} grid grid-cols-2 overflow-hidden xl:grid-cols-4`}>
            {readiness.map(({ label, ok, value, hint, onClick }, i) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                className={`group flex flex-col items-start p-5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${i > 0 ? "border-slate-100 dark:border-slate-800 xl:border-l" : ""} ${i % 2 === 1 ? "border-l xl:border-l" : ""} ${i > 1 ? "border-t xl:border-t-0" : ""} ${FOCUS_VISIBLE}`}
              >
                <span className="flex w-full items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                  {label}
                  <span className="text-slate-300 transition-colors group-hover:text-slate-500 dark:text-slate-600" aria-hidden="true">
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                  </span>
                </span>
                <span className="mt-2 flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
                  <span className={`h-2 w-2 flex-shrink-0 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
                  {value}
                </span>
                <span className="mt-1 w-full truncate text-xs text-slate-500 dark:text-slate-400">{hint}</span>
              </button>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr),400px]">
          {/* Events */}
          <section aria-labelledby="home-events" className="min-w-0">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="home-events" className={SECTION_TITLE}>Your events</h2>
              <button onClick={openEventsLibrary} className="text-sm font-medium text-blue-600 transition-colors hover:text-blue-700 dark:text-blue-400">
                All events
              </button>
            </div>
            <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} overflow-hidden`}>
              {events.length > 0 && (
                <div className="grid grid-cols-[minmax(0,1fr),120px,100px,32px] items-center gap-4 border-b border-slate-100 px-5 py-2.5 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <span>Event</span>
                  <span>Date</span>
                  <span className="text-right">Sessions</span>
                  <span />
                </div>
              )}
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {events.slice(0, 6).map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => openEventEditor(ev)}
                    className={`group grid w-full grid-cols-[minmax(0,1fr),120px,100px,32px] items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${FOCUS_VISIBLE}`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {currentEvent?.id === ev.id && <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-emerald-500" aria-label="Open" />}
                      <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{ev.name || "Untitled event"}</span>
                    </span>
                    <span className="text-sm tabular-nums text-slate-500 dark:text-slate-400">{ev.date || ev.created || "—"}</span>
                    <span className="text-right text-sm tabular-nums text-slate-700 dark:text-slate-300">{ev.sessions?.length ?? 0}</span>
                    <svg className="h-4 w-4 justify-self-end text-slate-300 transition-colors group-hover:text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                ))}
              </div>
              {hydrated && events.length === 0 && (
                <div className="px-6 py-12 text-center">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">No events yet</div>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">An event holds the branding, templates and session settings for one booking.</p>
                  <button onClick={createNewEventFromHome} className={`${BTN_PRIMARY} mt-4`}>
                    Create your first event
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* At a glance */}
          <section aria-labelledby="home-glance" className="min-w-0">
            <h2 id="home-glance" className={`${SECTION_TITLE} mb-3`}>At a glance</h2>
            <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} overflow-hidden p-5`}>
              <dl className="grid grid-cols-3 gap-4">
                {[
                  { label: "Today", value: sessionsToday },
                  { label: "Last 7 days", value: weekSessions },
                  { label: "Events", value: events.length },
                ].map(({ label, value }) => (
                  <div key={label}>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.01em] text-slate-900 dark:text-slate-100">{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="mb-2 text-xs text-slate-500 dark:text-slate-400">Sessions per day</div>
                {/* Absolutely sized so the chart takes the card's width, never its own. */}
                <div className="relative h-36">
                  <div className="absolute inset-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activityDays} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="rgba(148,163,184,0.18)" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} allowDecimals={false} width={36} />
                      <Tooltip cursor={{ stroke: "#cbd5e1" }} contentStyle={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "8px", boxShadow: "0 4px 12px rgba(15,23,42,0.08)", fontSize: 12, color: "#0f172a" }} />
                      <Line type="monotone" dataKey="sessions" stroke="#2563eb" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  };

  const getDashboardSectionMeta = () => {
    switch (activeSub) {
      case "branding":
        return {
          title: "Branding",
          description: "Update booth identity, logo, welcome presentation, fonts, and start button styling.",
        };
      case "templates":
        return {
          title: "Templates",
          description: "Create and manage print layouts, slot positioning, and template assignments.",
        };
      case "frames":
        return {
          title: "Frames",
          description: "Manage frame overlays, supported layouts, and frame assignments.",
        };
      case "tones":
        return {
          title: "Tones",
          description: "Control preset and custom tone treatments used during booth flow.",
        };
      case "background color":
        return {
          title: "Background Color",
          description: "Manage event background colors and visual palette options.",
        };
      case "controls":
        return {
          title: "Controls",
          description: "Configure countdown, number of shots, timers, retakes, and booth flow behavior.",
        };
      case "sharing":
        return {
          title: "Sharing",
          description: "Set sharing methods, delivery flow, and guest output behavior.",
        };
      case "analytics":
        return {
          title: "Analytics",
          description: "View and analyze booth performance, usage statistics, and user engagement.",
        };
      default:
        return {
          title: "Dashboard",
          description: "Manage the active event workspace.",
        };
    }
  };

  const Section = ({ title, children, defaultOpen = true }) => {
    const [open, setOpen] = React.useState(defaultOpen);

    return (
      <div className="mt-6">
        <button
          onClick={() => setOpen(!open)}
          className={`w-full flex items-center justify-between ${SECTION_TITLE} mb-2`}
        >
          <span>{title}</span>
          <span className="text-slate-400 text-xs">{open ? "−" : "+"}</span>
        </button>

        {open && children}
      </div>
    );
  };

  // Camera useEffect

  useEffect(() => {
    const meta = getResolutionMeta(cameraResolution);
    setCameraWidth(meta.width);
    setCameraHeight(meta.height);
  }, [cameraResolution]);

  useEffect(() => {
    if (activeMain === "settings" && activeSettingsTab === "camera") {
      refreshCameras();
    }
  }, [activeMain, activeSettingsTab]);

  useEffect(() => {
    if (activeMain === "settings" && activeSettingsTab === "camera") {
      refreshUsbCamera();
    }
  }, [activeMain, activeSettingsTab, refreshUsbCamera]);

  // Re-probe when the camera OR the requested size changes, so "Output size"
  // reports what that camera returns for that request rather than a stale
  // reading from a different resolution.
  useEffect(() => {
    if (selectedCameraId) {
      loadCameraCapabilities(selectedCameraId, { width: cameraWidth, height: cameraHeight });
    } else {
      setCameraCapabilities(null);
      setCameraOnline(false);
      setCameraStatusText("No camera selected");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCameraId, cameraWidth, cameraHeight]);

  // Storage useEffect

  useEffect(() => {
    if (storagePath) {
      loadStorageInfo(storagePath);
    } else {
      setStorageInfo(null);
      setStorageStatusText("No storage folder selected");
    }
  }, [storagePath]);

  // 3) Load everything once per signed-in user, then show the dashboard.
  // The skeleton stays up until the cloud sync, the local data and the account
  // preferences have all loaded, so the dashboard appears once and up to date,
  // instead of painting local data first and repainting after the sync.
  const bootedUserRef = React.useRef(null);
  useEffect(() => {
    if (authLoading) return;

    if (identity.userId) {
      if (bootedUserRef.current === identity.userId) return;
      const userId = identity.userId;
      bootedUserRef.current = userId;
      setHydrated(false);
      Promise.allSettled([loadPersisted(userId), loadAccountCenterData()]).finally(() => {
        if (bootedUserRef.current === userId) setHydrated(true);
      });
      return;
    }

    bootedUserRef.current = null;
    setEvents([]);
    setCurrentEvent(null);
  }, [authLoading, identity.userId, loadPersisted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load cloud storage connection status once on mount
  React.useEffect(() => {
    const api = native;
    if (!api) return;
    api.cloudGoogleDrive?.status?.().then((s) => setCloudGoogleStatus((p) => ({ ...p, ...s }))).catch(() => {});
    api.cloudDropbox?.status?.().then((s) => setCloudDropboxStatus((p) => ({ ...p, ...s }))).catch(() => {});
  }, [native]);

  // Auto-refresh license and events when the window regains focus (throttled to 30 s).
  // This keeps plan details and event counts up to date after admin changes without
  // requiring a full page reload.
  const lastFocusRefresh = useRef(0);
  useEffect(() => {
    if (!identity?.userId || !ready) return;

    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusRefresh.current < 30000) return;
      lastFocusRefresh.current = now;
      ctxRefreshLicense().catch(() => {});
      if (native?.getEvents) {
        native.getEvents({ userId: identity.userId })
          .then((evs) => { if (Array.isArray(evs) && evs.length) setEvents(evs); })
          .catch(() => {});
      }
    };

    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [identity?.userId, ready, native, ctxRefreshLicense]);

  // Periodic license refresh every 5 minutes so plan changes from Supabase
  // appear without requiring a manual page reload.
  useEffect(() => {
    if (!identity?.userId) return;
    const id = setInterval(() => ctxRefreshLicense().catch(() => {}), 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [identity?.userId, ctxRefreshLicense]);

  function sanitizeSettings(input = {}) {
    const {
      countdown,
      retakeLimit,
      screenTimers,
      numberOfShots,
      flashEnabled,
      soundEnabled,
      language,
      price,
      appMode,
      timersEnabled,
      consentEnabled,
      guestFlow,
      guestExperience,
      storageChoiceEnabled,
      galleryOptionDisabled,
      operatorStorageEnabled,
      operatorStorageLabel,
      operatorStorageUrl,
      operatorStorageApiKey,
      rental,
      business,
      selectedCameraId,
      mirrorCamera,
      cameraResolution,
      cameraWidth,
      cameraHeight,
      facingMode,
      selectedPrinter,
      paperSize,
      printCopies,
      printColorMode,
      printQuality,
      printOrientation,
      printDuplexMode,
      printDpi,
      storagePath,
      autoDeleteDays,
      dimWhenIdle,
      idleTimeout,
      launchOnStartup,
      autoRestart,
      boothIdentityName,
      boothLocation,
      operatorName,
      autoUpdateEnabled,
      cameraSource,
      usbCameraExposure,
      shareCameraModel,
    } = input;

    const clampNum = (n, min, max, fallback = 0) => {
      const v = Number(n);
      if (!Number.isFinite(v)) return fallback;
      return Math.max(min, Math.min(max, v));
    };

    const activeGateway = business?.activeProvider ?? null;
    const safeBusinessProviders = {
      gcash: !!business?.payment?.providers?.gcash,
      maya: !!business?.payment?.providers?.maya,
      grabpay: !!business?.payment?.providers?.grabpay,
      // Map gateway-specific "card" flags to the unified providers.card that PaymentScreen reads.
      card: !!(
        business?.payment?.providers?.card ||
        business?.payment?.providers?.stripe ||
        (activeGateway === 'stripe' && business?.payment?.stripeProviders?.card) ||
        (activeGateway === 'xendit' && business?.payment?.xenditProviders?.card) ||
        (activeGateway === 'paypal' && business?.payment?.paypalProviders?.card)
      ),
      cash: business?.payment?.providers?.cash ?? true,
    };

    const safeTimers =
      timersEnabled && screenTimers
        ? Object.fromEntries(
          Object.entries(screenTimers).map(([k, v]) => [
            k,
            clampNum(v, 0, 600, DEFAULT_SCREEN_TIMERS[k] ?? 0),
          ])
        )
        : DEFAULT_SCREEN_TIMERS;

    return {
      countdown: clampNum(countdown, 1, 30, 5),
      retakeLimit: clampNum(retakeLimit, 0, 20, 0),
      screenTimers: safeTimers,
      numberOfShots: clampNum(numberOfShots, 1, 10, 3),

      flashEnabled: flashEnabled ?? true,
      soundEnabled: soundEnabled ?? true,
      language: ["en", "fil"].includes(language) ? language : "en",
      price: clampNum(price, 0, 999999, 0),
      appMode: appMode ?? DEFAULT_APP_MODE,
      timersEnabled: timersEnabled ?? false,
      consentEnabled: consentEnabled ?? true,
      guestFlow: sanitizeGuestFlow(guestFlow),
      guestExperience: sanitizeGuestExperience(guestExperience),
      storageChoiceEnabled: storageChoiceEnabled ?? false,
      galleryOptionDisabled: galleryOptionDisabled ?? false,
      operatorStorageEnabled: operatorStorageEnabled ?? false,
      operatorStorageLabel: typeof operatorStorageLabel === "string" ? operatorStorageLabel.trim().slice(0, 60) || "Our Storage" : "Our Storage",
      operatorStorageUrl: typeof operatorStorageUrl === "string" ? operatorStorageUrl.trim().slice(0, 500) : "",
      operatorStorageApiKey: typeof operatorStorageApiKey === "string" ? operatorStorageApiKey.trim().slice(0, 200) : "",

      selectedCameraId: selectedCameraId ?? "",
      mirrorCamera: mirrorCamera ?? false,
      cameraResolution: ["720p", "1080p", "1440p", "4k"].includes(cameraResolution)
        ? cameraResolution
        : "1080p",
      cameraWidth: clampNum(cameraWidth, 320, 7680, 1920),
      cameraHeight: clampNum(cameraHeight, 240, 4320, 1080),
      facingMode: ["user", "environment", "left", "right"].includes(facingMode)
        ? facingMode
        : "user",
      cameraSource: cameraSource === "usb" ? "usb" : "webcam",
      usbCameraExposure: Object.fromEntries(
        ["iso", "shutterSpeed", "aperture", "whiteBalance"]
          .filter((k) => typeof usbCameraExposure?.[k] === "string" && usbCameraExposure[k].length <= 40)
          .map((k) => [k, usbCameraExposure[k]])
      ),
      // Opt-out, so anything other than an explicit false means yes.
      shareCameraModel: shareCameraModel !== false,

      selectedPrinter: selectedPrinter ?? "",
      paperSize:
        typeof paperSize === "string" && paperSize.trim()
          ? paperSize.trim()
          : "4x6",
      printCopies: clampNum(printCopies, 1, 20, 1),
      printColorMode: ["color", "grayscale"].includes(printColorMode)
        ? printColorMode
        : "color",
      printQuality: ["draft", "standard", "high"].includes(printQuality)
        ? printQuality
        : "high",
      printOrientation: ["auto", "portrait", "landscape"].includes(printOrientation)
        ? printOrientation
        : "landscape",
      printDuplexMode: ["simplex", "shortEdge", "longEdge"].includes(printDuplexMode)
        ? printDuplexMode
        : "simplex",
      printDpi: clampNum(printDpi, 72, 1200, 300),
      usePrinterDefaults: input.usePrinterDefaults ?? false,

      storagePath: asStoragePath(storagePath),
      autoDeleteDays: clampNum(autoDeleteDays, 0, 3650, 14),

      dimWhenIdle: dimWhenIdle ?? true,
      idleTimeout: clampNum(idleTimeout, 5, 3600, 60),

      launchOnStartup: launchOnStartup ?? true,
      autoRestart: autoRestart ?? true,
      autoUpdateEnabled: autoUpdateEnabled ?? true,

      boothIdentityName: typeof boothIdentityName === 'string' ? boothIdentityName.trim().slice(0, 100) : '',
      boothLocation: typeof boothLocation === 'string' ? boothLocation.trim().slice(0, 200) : '',
      operatorName: typeof operatorName === 'string' ? operatorName.trim().slice(0, 100) : '',

      rental: {
        timerEnabled: !!rental?.timerEnabled,
        timerHours: clampNum(
          rental?.timerHours,
          0,
          24,
          DEFAULT_RENTAL.timerHours
        ),
        sessionLimitEnabled: !!rental?.sessionLimitEnabled,
        sessionLimit: clampNum(
          rental?.sessionLimit,
          0,
          10000,
          DEFAULT_RENTAL.sessionLimit
        ),
        offlineModeEnabled: !!rental?.offlineModeEnabled,
        autoSaveTarget: ["local", "usb", "cloud"].includes(rental?.autoSaveTarget)
          ? rental.autoSaveTarget
          : "local",
        endSessionSummaryEnabled: !!rental?.endSessionSummaryEnabled,
      },

      business: {
        activeProvider: typeof business?.activeProvider === 'string' ? business.activeProvider : null,
        paymentEnabled: business?.paymentEnabled ?? true,
        payment: {
          providers: safeBusinessProviders,
          stripeProviders: typeof business?.payment?.stripeProviders === 'object' && business.payment.stripeProviders !== null
            ? { ...DEFAULT_STRIPE_PROVIDERS, ...business.payment.stripeProviders }
            : { ...DEFAULT_STRIPE_PROVIDERS },
          xenditProviders: typeof business?.payment?.xenditProviders === 'object' && business.payment.xenditProviders !== null
            ? { ...DEFAULT_XENDIT_PROVIDERS, ...business.payment.xenditProviders }
            : { ...DEFAULT_XENDIT_PROVIDERS },
          paypalProviders: typeof business?.payment?.paypalProviders === 'object' && business.payment.paypalProviders !== null
            ? { ...DEFAULT_PAYPAL_PROVIDERS, ...business.payment.paypalProviders }
            : { ...DEFAULT_PAYPAL_PROVIDERS },
          // "hardware" is what the Cash mode control saves. This list used to say
          // 'auto', so Hardware was silently saved as Manual. An old 'auto'
          // still means Hardware.
          cashMode: business?.payment?.cashMode === 'hardware' || business?.payment?.cashMode === 'auto' ? 'hardware' : 'manual',
          operatorPinHash: getOperatorPinHash(business),
          gcashStaticQrDataUrl: typeof business?.payment?.gcashStaticQrDataUrl === 'string' ? business.payment.gcashStaticQrDataUrl : null,
        },
        pricing: {
          model:
            business?.pricing?.model === "perPhoto" ? "perPhoto" : "perSession",
          pricePerSession: clampNum(
            business?.pricing?.pricePerSession,
            0,
            999999,
            0
          ),
          additionalPrintPrice: clampNum(
            business?.pricing?.additionalPrintPrice,
            0,
            999999,
            0
          ),
          extraCopiesEnabled: business?.pricing?.extraCopiesEnabled !== false,
          currency: ["PHP","USD","EUR","GBP","CHF","SEK","NOK","DKK","PLN","CZK","HUF","RON","BGN","TRY","SGD","MYR","THB","IDR","JPY","KRW","INR","HKD","TWD","CNY","AUD","CAD","NZD"].includes(business?.pricing?.currency)
            ? business.pricing.currency
            : "PHP",
          taxEnabled: !!business?.pricing?.taxEnabled,
          taxRate: clampNum(business?.pricing?.taxRate, 0, 100, 0),
        },
      },
    };
  }

  useEffect(() => {
    let mounted = true;

    (async () => {
      if (!selectedPrinter || !native?.invoke) return;

      try {
        const caps = await window.electron.invoke(
          "printer:get-capabilities",
          selectedPrinter
        );

        if (!mounted) return;

        setAvailablePrinterOptions(caps || null);

        const nextPaperOptions = extractPrinterPaperOptions(caps);
        setPaperSizeOptions(nextPaperOptions);

        const hasCurrentPaper = nextPaperOptions.some(
          (p) => normalizePaperName(p.value) === normalizePaperName(paperSize)
        );

        if (!hasCurrentPaper && nextPaperOptions.length) {
          setPaperSize(nextPaperOptions[0].value);
        }
      } catch (err) {
        console.warn("Failed to load printer capabilities", err);
        if (mounted) {
          setAvailablePrinterOptions(null);
          setPaperSizeOptions(CUSTOM_PAPER_SIZE_OPTIONS);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [selectedPrinter]);

  // ---------- Analytics helpers ----------

  const fmtAmt = (n = 0, cur = "PHP") => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: cur,
        currencyDisplay: "narrowSymbol",
      }).format(Number(n));
    } catch {
      return `${cur} ${Number(n).toFixed(2)}`;
    }
  };

  // Assumptions:
  // ev.sessions = [{ createdAt, photosCount }]
  // ev.settings.business.pricing.pricePerSession

  const allSessions = events.flatMap(ev => ev.sessions ?? []);

  const isToday = (d) => {
    const x = new Date(d);
    const t = new Date();
    return (
      x.getDate() === t.getDate() &&
      x.getMonth() === t.getMonth() &&
      x.getFullYear() === t.getFullYear()
    );
  };

  const sessionsToday = events.reduce((sum, ev) =>
    sum + (ev.sessions ?? []).filter(s => isToday(s.createdAt)).length
  , 0);

  const grossToday = events.reduce((sum, ev) =>
    sum + (ev.sessions ?? [])
      .filter(s => isToday(s.createdAt))
      .reduce((s, sess) => s + getSessionRevenue(sess, ev), 0)
  , 0);

  const totalGross = events.reduce((sum, ev) =>
    sum + (ev.sessions ?? []).reduce((s, sess) => s + getSessionRevenue(sess, ev), 0)
  , 0);

  const totalPhotos = events.reduce(
    (sum, ev) =>
      sum + (ev.sessions ?? []).reduce((s, sess) => s + (sess.photosCount ?? 0), 0),
    0
  );

  // ---- Mini chart: sessions per hour (today) ----
  const sessionsPerHour = Array.from({ length: 24 }, (_, h) => {
    return events.reduce((sum, ev) => {
      return (
        sum +
        (ev.sessions ?? []).filter((s) => {
          const d = new Date(s.createdAt);
          return isToday(d) && d.getHours() === h;
        }).length
      );
    }, 0);
  });

  const maxHourValue = Math.max(...sessionsPerHour, 1);

  // Events in the report, each carrying only the sessions inside the chosen
  // date range, so every figure, table and the CSV below follow the range.
  const reportRangeStart = (() => {
    if (reportRange === "all") return null;
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    if (reportRange === "7d") d.setDate(d.getDate() - 6);
    if (reportRange === "30d") d.setDate(d.getDate() - 29);
    return d.getTime();
  })();
  const reportEvents = (reportEventId === "all"
    ? events
    : events.filter(ev => ev.id === reportEventId))
    .map(ev => reportRangeStart == null ? ev : {
      ...ev,
      sessions: (ev.sessions ?? []).filter(sess => {
        const t = Date.parse(sess?.createdAt);
        return Number.isFinite(t) && t >= reportRangeStart;
      }),
    })
    .filter(ev => reportRangeStart == null || reportEventId !== "all" || ev.sessions.length > 0);

  const reportCurrency =
    reportEvents[0]?.settings?.business?.pricing?.currency ?? "PHP";

  const reportSessions = reportEvents.flatMap(
    ev => ev.sessions ?? []
  );

  const reportGross = reportEvents.reduce((sum, ev) =>
    sum + (ev.sessions ?? []).reduce((s, sess) => s + getSessionRevenue(sess, ev), 0)
  , 0);

  const reportPhotos = reportEvents.reduce(
    (sum, ev) =>
      sum +
      (ev.sessions ?? []).reduce(
        (s, sess) => s + (sess.photosCount ?? 0),
        0
      ),
    0
  );

  const reportConversionRate =
    reportSessions.length > 0
      ? Math.round(
        (reportSessions.filter(s => s.completed !== false).length /
          reportSessions.length) * 100
      )
      : 0;

  const reportSessionsPerHour = Array.from({ length: 24 }, (_, h) =>
    reportEvents.reduce((sum, ev) => {
      return (
        sum +
        (ev.sessions ?? []).filter(s => {
          const d = new Date(s.createdAt);
          return d.getHours() === h;
        }).length
      );
    }, 0)
  );

  const reportMaxHour = Math.max(...reportSessionsPerHour, 1);

  const peakHour =
    reportSessionsPerHour.indexOf(reportMaxHour);

  // ---- Extended analytics helpers (dashboard analytics tab) ----

  const isThisWeek = (ts) => {
    try {
      const d = new Date(ts);
      const now = new Date();
      const startOfWeek = new Date(now);
      startOfWeek.setDate(now.getDate() - now.getDay());
      startOfWeek.setHours(0, 0, 0, 0);
      return d >= startOfWeek && d <= now;
    } catch { return false; }
  };

  const isThisMonth = (ts) => {
    try {
      const d = new Date(ts);
      const now = new Date();
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    } catch { return false; }
  };

  const isThisYear = (ts) => {
    try {
      return new Date(ts).getFullYear() === new Date().getFullYear();
    } catch { return false; }
  };

  function getEvPrice(ev) {
    return ev?.settings?.business?.pricing?.pricePerSession ?? ev?.settings?.price ?? 0;
  }

  // Returns actual revenue recorded in a session record.
  // Business sessions written by the new recordSession carry sess.revenue.totalAmount.
  // Rental sessions never have revenue — return 0.
  // Older sessions without the revenue field fall back to the event's configured price.
  function getSessionRevenue(sess, ev) {
    if (sess?.appMode === "rental") return 0;
    if (typeof sess?.revenue?.totalAmount === "number") return sess.revenue.totalAmount;
    // Legacy session (no appMode field): use event price only for business events
    const evMode = ev?.settings?.appMode ?? "business";
    if (evMode === "rental") return 0;
    return getEvPrice(ev);
  }

  function getSessionTax(sess) {
    return sess?.revenue?.taxAmount ?? 0;
  }

  function getSessionAdditionalPrints(sess) {
    return sess?.revenue?.additionalPrints ?? 0;
  }

  function getSessionAdditionalFee(sess) {
    return sess?.revenue?.additionalFee ?? 0;
  }

  function isSameLocalDay(ts) {
    try {
      const d = new Date(ts);
      const now = new Date();
      return (
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
      );
    } catch { return false; }
  }

  // Per-event computed stats for the analytics tab
  const evSessions = currentEvent?.sessions ?? [];
  const evLog = currentEvent?.analytics?.sessionLog ?? [];
  const evIsRental = (currentEvent?.settings?.appMode ?? "business") === "rental";
  const evCurrency = currentEvent?.settings?.business?.pricing?.currency ?? "PHP";

  const evDaySessions = evSessions.filter(s => isSameLocalDay(s.createdAt));
  const evWeekSessions = evSessions.filter(s => isThisWeek(s.createdAt));
  const evMonthSessions = evSessions.filter(s => isThisMonth(s.createdAt));
  const evYtdSessions = evSessions.filter(s => isThisYear(s.createdAt));
  const evDayCount = evDaySessions.length;
  const evWeekCount = evWeekSessions.length;
  const evMonthCount = evMonthSessions.length;
  const evYtdCount = evYtdSessions.length;
  const evTotalCount = evSessions.length;

  const sumRevenue = (arr) => arr.reduce((s, sess) => s + getSessionRevenue(sess, currentEvent), 0);
  const evDayRevenue = evIsRental ? 0 : sumRevenue(evDaySessions);
  const evWeekRevenue = evIsRental ? 0 : sumRevenue(evWeekSessions);
  const evMonthRevenue = evIsRental ? 0 : sumRevenue(evMonthSessions);
  const evYtdRevenue = evIsRental ? 0 : sumRevenue(evYtdSessions);
  const evTotalRevenue = evIsRental ? 0 : sumRevenue(evSessions);

  const evTotalPhotos = evSessions.reduce((s, sess) => s + (sess.photosCount ?? 0), 0);
  const evAvgRevPerSession = (!evIsRental && evTotalCount > 0) ? evTotalRevenue / evTotalCount : 0;
  const evAvgPhotosPerSession = evTotalCount > 0 ? (evTotalPhotos / evTotalCount).toFixed(1) : "0.0";

  // Additional prints analytics (business only)
  const evTotalAdditionalPrints = evIsRental ? 0 : evSessions.reduce((s, sess) => s + getSessionAdditionalPrints(sess), 0);
  const evAdditionalPrintRevenue = evIsRental ? 0 : evSessions.reduce((s, sess) => s + getSessionAdditionalFee(sess), 0);
  const evTotalTaxCollected = evIsRental ? 0 : evSessions.reduce((s, sess) => s + getSessionTax(sess), 0);

  // Average session duration
  const evSessionsWithDuration = evSessions.filter(s => typeof s.durationSec === "number" && s.durationSec > 0);
  const evAvgDurationSec = evSessionsWithDuration.length > 0
    ? Math.round(evSessionsWithDuration.reduce((s, sess) => s + sess.durationSec, 0) / evSessionsWithDuration.length)
    : null;

  // Payment provider breakdown (business only)
  const evProviderBreakdown = evIsRental ? {} : evSessions.reduce((acc, sess) => {
    const prov = sess?.revenue?.paymentProvider ?? "unknown";
    acc[prov] = (acc[prov] || 0) + 1;
    return acc;
  }, {});

  // Tone/filter usage
  const evToneUsage = evSessions.reduce((acc, sess) => {
    if (sess.tone) acc[sess.tone] = (acc[sess.tone] || 0) + 1;
    return acc;
  }, {});

  // Frame style usage
  const evFrameUsage = evSessions.reduce((acc, sess) => {
    if (sess.frameStyle) acc[sess.frameStyle] = (acc[sess.frameStyle] || 0) + 1;
    return acc;
  }, {});

  // Offline vs online sessions
  const evOfflineCount = evSessions.filter(s => !!s.offlineMode).length;
  const evOnlineCount = evTotalCount - evOfflineCount;

  const evCompletedCount = evSessions.filter(s => s.completed !== false).length;
  const evAbandonedCount = evTotalCount - evCompletedCount;
  const evTotalAttempted = evTotalCount;
  const evCompletionRate = evTotalAttempted > 0
    ? Math.round((evCompletedCount / evTotalAttempted) * 100)
    : 100;

  // Sessions per hour today (scoped to currentEvent)
  const evHourlyData = Array.from({ length: 24 }, (_, h) =>
    evSessions.filter(s => {
      const d = new Date(s.createdAt);
      return isSameLocalDay(s.createdAt) && d.getHours() === h;
    }).length
  );
  const evMaxHourly = Math.max(...evHourlyData, 1);

  // Sessions per day this week (Sun–Sat)
  const _nowAn = new Date();
  const _startOfWeekAn = new Date(_nowAn);
  _startOfWeekAn.setDate(_nowAn.getDate() - _nowAn.getDay());
  _startOfWeekAn.setHours(0, 0, 0, 0);
  const EV_DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const evWeeklyData = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(_startOfWeekAn);
    day.setDate(_startOfWeekAn.getDate() + i);
    return evSessions.filter(s => {
      const sd = new Date(s.createdAt);
      return sd.getFullYear() === day.getFullYear() &&
        sd.getMonth() === day.getMonth() &&
        sd.getDate() === day.getDate();
    }).length;
  });
  const evMaxWeekly = Math.max(...evWeeklyData, 1);

  // Sessions per day — last 30 days
  const evLast30Data = Array.from({ length: 30 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - (29 - i));
    day.setHours(0, 0, 0, 0);
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    return evSessions.filter(s => {
      const sd = new Date(s.createdAt);
      return sd >= day && sd < next;
    }).length;
  });
  const evMax30 = Math.max(...evLast30Data, 1);

  // Template usage
  const evTplUsage = currentEvent?.analytics?.templateUsage ?? {};
  const evTplEntries = Object.entries(evTplUsage).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const evMaxTpl = evTplEntries.length ? evTplEntries[0][1] : 1;

  // ---- Enhanced Report Analytics (for the Reports tab) ----

  // Daily sessions trend — last 30 days (report-scoped)
  const reportDailyTrend = useMemo(() => {
    return Array.from({ length: 30 }, (_, i) => {
      const day = new Date();
      day.setDate(day.getDate() - (29 - i));
      day.setHours(0, 0, 0, 0);
      const next = new Date(day);
      next.setDate(next.getDate() + 1);
      const sessions = reportSessions.filter(s => {
        try { const sd = new Date(s.createdAt); return sd >= day && sd < next; }
        catch { return false; }
      }).length;
      const revenue = reportEvents.reduce((sum, ev) =>
        sum + (ev.sessions ?? [])
          .filter(s => { try { const sd = new Date(s.createdAt); return sd >= day && sd < next; } catch { return false; } })
          .reduce((s, sess) => s + getSessionRevenue(sess, ev), 0)
      , 0);
      return {
        date: day.toLocaleDateString("en", { month: "short", day: "numeric" }),
        sessions,
        revenue,
      };
    });
  }, [reportSessions, reportEvents]);

  // Weekly sessions trend — last 12 weeks (report-scoped)
  const reportWeeklyTrend = useMemo(() => {
    return Array.from({ length: 12 }, (_, i) => {
      const weekEnd = new Date();
      weekEnd.setDate(weekEnd.getDate() - (11 - i) * 7);
      weekEnd.setHours(23, 59, 59, 999);
      const weekStart = new Date(weekEnd);
      weekStart.setDate(weekStart.getDate() - 6);
      weekStart.setHours(0, 0, 0, 0);
      const count = reportSessions.filter(s => {
        try { const sd = new Date(s.createdAt); return sd >= weekStart && sd <= weekEnd; }
        catch { return false; }
      }).length;
      return {
        week: `W${weekStart.toLocaleDateString("en", { month: "numeric", day: "numeric" })}`,
        sessions: count,
      };
    });
  }, [reportSessions]);

  // Per-event breakdown for the report table
  const reportEventBreakdown = useMemo(() => {
    return reportEvents.map(ev => {
      const s = ev.sessions ?? [];
      const evMode = ev.settings?.appMode ?? "business";
      const isRental = evMode === "rental";
      const completed = s.filter(sess => sess.completed !== false).length;
      const photos = s.reduce((sum, sess) => sum + (sess.photosCount ?? 0), 0);
      const revenue = isRental ? 0 : s.reduce((sum, sess) => sum + getSessionRevenue(sess, ev), 0);
      const taxCollected = isRental ? 0 : s.reduce((sum, sess) => sum + getSessionTax(sess), 0);
      const additionalPrints = isRental ? 0 : s.reduce((sum, sess) => sum + getSessionAdditionalPrints(sess), 0);
      const additionalFeeTotal = isRental ? 0 : s.reduce((sum, sess) => sum + getSessionAdditionalFee(sess), 0);
      const avgDurationSec = (() => {
        const ds = s.filter(sess => typeof sess.durationSec === "number" && sess.durationSec > 0);
        return ds.length ? Math.round(ds.reduce((a, b) => a + b.durationSec, 0) / ds.length) : null;
      })();
      return {
        id: ev.id,
        name: ev.name || "Untitled",
        date: ev.date || ev.created || "—",
        mode: evMode,
        currency: ev.settings?.business?.pricing?.currency ?? "PHP",
        sessions: s.length,
        completed,
        abandoned: s.length - completed,
        photos,
        revenue,
        taxCollected,
        additionalPrints,
        additionalFeeTotal,
        rate: s.length > 0 ? Math.round((completed / s.length) * 100) : 0,
        avgPhotos: s.length > 0 ? (photos / s.length).toFixed(1) : "0.0",
        avgDurationMin: avgDurationSec != null ? (avgDurationSec / 60).toFixed(1) : "—",
      };
    }).sort((a, b) => b.sessions - a.sessions);
  }, [reportEvents]);

  // Revenue by day-of-week (report-scoped)
  const reportDayOfWeekData = useMemo(() => {
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const counts = Array(7).fill(0);
    reportSessions.forEach(s => {
      try { counts[new Date(s.createdAt).getDay()]++; } catch { }
    });
    return days.map((d, i) => ({ day: d, sessions: counts[i] }));
  }, [reportSessions]);

  // Report time-range computed values
  const reportSessionsToday = reportSessions.filter(s => {
    try { return isToday(s.createdAt); } catch { return false; }
  }).length;

  const reportSessionsThisWeek = reportSessions.filter(s => {
    try { return isThisWeek(s.createdAt); } catch { return false; }
  }).length;

  const reportSessionsThisMonth = reportSessions.filter(s => {
    try { return isThisMonth(s.createdAt); } catch { return false; }
  }).length;

  const reportRevenueToday = reportEvents.reduce((sum, ev) =>
    sum + (ev.sessions ?? [])
      .filter(s => { try { return isToday(s.createdAt); } catch { return false; } })
      .reduce((s, sess) => s + getSessionRevenue(sess, ev), 0)
  , 0);

  const reportRevenueThisWeek = reportEvents.reduce((sum, ev) =>
    sum + (ev.sessions ?? [])
      .filter(s => { try { return isThisWeek(s.createdAt); } catch { return false; } })
      .reduce((s, sess) => s + getSessionRevenue(sess, ev), 0)
  , 0);

  const reportRevenueThisMonth = reportEvents.reduce((sum, ev) =>
    sum + (ev.sessions ?? [])
      .filter(s => { try { return isThisMonth(s.createdAt); } catch { return false; } })
      .reduce((s, sess) => s + getSessionRevenue(sess, ev), 0)
  , 0);

  // Additional print and tax analytics for reports
  const reportTotalAdditionalPrints = reportSessions.reduce((s, sess) => s + getSessionAdditionalPrints(sess), 0);
  const reportTotalAdditionalFee = reportSessions.reduce((s, sess) => s + getSessionAdditionalFee(sess), 0);
  const reportTotalTaxCollected = reportSessions.reduce((s, sess) => s + getSessionTax(sess), 0);

  // Sessions by mode
  const reportRentalSessions = reportSessions.filter(s => s?.appMode === "rental").length;
  const reportBusinessSessions = reportSessions.filter(s => s?.appMode === "business" || !s?.appMode).length;

  // Average session duration (minutes)
  const reportSessionsWithDuration = reportSessions.filter(s => typeof s.durationSec === "number" && s.durationSec > 0);
  const reportAvgDurationMin = reportSessionsWithDuration.length > 0
    ? (reportSessionsWithDuration.reduce((s, sess) => s + sess.durationSec, 0) / reportSessionsWithDuration.length / 60).toFixed(1)
    : null;

  // Payment provider breakdown (business sessions only)
  const reportProviderBreakdown = reportSessions.reduce((acc, sess) => {
    if (sess?.appMode === "rental") return acc;
    const prov = sess?.revenue?.paymentProvider;
    if (prov) acc[prov] = (acc[prov] || 0) + 1;
    return acc;
  }, {});

  // Tone/filter usage across report
  const reportToneUsage = reportSessions.reduce((acc, sess) => {
    if (sess.tone) acc[sess.tone] = (acc[sess.tone] || 0) + 1;
    return acc;
  }, {});

  // Offline vs online count
  const reportOfflineCount = reportSessions.filter(s => !!s.offlineMode).length;

  const reportAvgSessionsPerEvent = reportEvents.length > 0
    ? Math.round(reportSessions.length / reportEvents.length)
    : 0;

  const reportAvgPhotosPerSession = reportSessions.length > 0
    ? (reportPhotos / reportSessions.length).toFixed(1)
    : "0.0";

  const reportTotalCompleted = reportSessions.filter(s => s.completed !== false).length;

  // Template usage across all report events
  const reportTemplateUsage = useMemo(() => {
    const usage = {};
    reportEvents.forEach(ev => {
      const tplUse = ev.analytics?.templateUsage ?? {};
      Object.entries(tplUse).forEach(([name, count]) => {
        usage[name] = (usage[name] || 0) + count;
      });
    });
    return Object.entries(usage).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [reportEvents]);
  const reportMaxTplUsage = reportTemplateUsage.length ? reportTemplateUsage[0][1] : 1;

  // Export helpers for Reports
  const exportReportCSV = () => {
    const header = "Event,Date,Mode,Sessions,Completed,Abandoned,Photos,Revenue,Tax Collected,Additional Prints,Add-On Revenue,Completion Rate,Avg Photos/Session,Avg Duration (min)";
    const rows = reportEventBreakdown.map(ev =>
      `"${ev.name}","${ev.date}","${ev.mode}",${ev.sessions},${ev.completed},${ev.abandoned},${ev.photos},${ev.revenue},${ev.taxCollected},${ev.additionalPrints},${ev.additionalFeeTotal},${ev.rate}%,${ev.avgPhotos},${ev.avgDurationMin}`
    );

    // Report-level summary row
    const summary = `"TOTAL","","",${reportSessions.length},${reportTotalCompleted},${reportSessions.length - reportTotalCompleted},${reportPhotos},${reportGross},${reportTotalTaxCollected},${reportTotalAdditionalPrints},${reportTotalAdditionalFee},${reportConversionRate}%,${reportAvgPhotosPerSession},${reportAvgDurationMin ?? "—"}`;

    // Rental vs business breakdown
    const modeRows = [
      ``,
      `"Mode Breakdown"`,
      `"Rental Sessions",${reportRentalSessions}`,
      `"Business Sessions",${reportBusinessSessions}`,
    ];

    // Tone usage
    const toneRows = Object.entries(reportToneUsage).length > 0
      ? [``, `"Tone Usage"`, ...Object.entries(reportToneUsage).sort((a,b) => b[1]-a[1]).map(([t,c]) => `"${t}",${c}`)]
      : [];

    // Provider breakdown
    const provRows = Object.entries(reportProviderBreakdown).length > 0
      ? [``, `"Payment Provider Breakdown"`, ...Object.entries(reportProviderBreakdown).sort((a,b) => b[1]-a[1]).map(([p,c]) => `"${p}",${c}`)]
      : [];

    const csv = [header, ...rows, summary, ...modeRows, ...toneRows, ...provRows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `photuna-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Report exported as CSV");
  };

  // --- Event save/create/delete ---
  const saveCurrentEvent = (opts) => {
    const silent = opts?.silent === true;
    if (!currentEvent) {
      if (!silent) showToast('No event loaded');
      return;
    }

    const settingsToSave = {
      _settingsSaved: true,
      ...sanitizeSettings({
        selectedCameraId,
        mirrorCamera,
        cameraResolution,
        cameraWidth,
        cameraHeight,
        facingMode,
        shareCameraModel,
        countdown,
        retakeLimit,
        screenTimers,
        numberOfShots,
        flashEnabled,
        soundEnabled,
        language,
        price,
        appMode,
        timersEnabled,
        consentEnabled,
        guestFlow,
        guestExperience,
        storageChoiceEnabled,
        galleryOptionDisabled,
        operatorStorageEnabled,
        operatorStorageLabel,
        operatorStorageUrl,
        operatorStorageApiKey,
        rental: {
          timerEnabled: rentalTimerEnabled,
          timerHours: rentalTimerHours,
          sessionLimitEnabled: rentalSessionLimitEnabled,
          sessionLimit: rentalSessionLimit,
          offlineModeEnabled,
          autoSaveTarget,
          endSessionSummaryEnabled,
        },
        business: {
          activeProvider,
          paymentEnabled,
          payment: { providers: { ...paymentProviders }, stripeProviders: { ...stripeProviders }, xenditProviders: { ...xenditProviders }, paypalProviders: { ...paypalProviders }, cashMode, operatorPinHash, gcashStaticQrDataUrl },
          pricing: {
            model: pricingModel,
            pricePerSession,
            additionalPrintPrice,
            extraCopiesEnabled,
            currency,
            taxEnabled,
            taxRate,
          },
        },
      }),
    };

    const updatedEvent = {
      ...currentEvent,
      appearance: {
        _brandingSaved: true,
        headerFont,
        generalFont,
        headerFontColor,
        generalFontColor,
        bgColor,
        logoPath: logoPath?.url ?? null,
        logoSize,
        backgroundMediaPath: backgroundMediaPath?.url ?? null,
        backgroundMediaName: backgroundMediaPath?.name ?? null,
        backgroundMediaMime: backgroundMediaPath?.mime ?? null,
        backgroundType,
        boothName,
        boothSlogan,
        contactEmail,
        buttonBgColor,
        buttonHoverColor,
        buttonFont,
        buttonFontColor,
        startButtonHidden,
        startButtonText,
      },
      settings: settingsToSave,
      appliedTemplates: currentEvent.appliedTemplates ?? [],
      appliedFrames: currentEvent.appliedFrames ?? [],
      appliedTones: currentEvent.appliedTones ?? [],
      analytics: currentEvent.analytics ?? {},
      notes: currentEvent.notes ?? '',
    };

    const updated = events.map((e) => (e.id === currentEvent.id ? updatedEvent : e));
    setEvents(updated);
    setCurrentEvent(updatedEvent);
    native?.setEvents?.(updated, ctx).catch?.(() => { });
    justSavedRef.current = true;
    setLastSavedAt(new Date());
    if (!silent) showToast('Event saved');
  };

  // Another device changed events, templates, frames or palettes and the sync has
  // already saved them locally: show them. Settings and appearance are not
  // reloaded here — they keep this device's values (see settingsSyncCore.js).
  useEffect(() => {
    if (!native || !ready || !hydrated) return undefined;
    return onSettingsSynced(async (changed) => {
      try {
        if (changed.includes("events")) {
          const next = await native.getEvents?.(ctx);
          if (Array.isArray(next)) setEvents(next);
        }
        if (changed.includes("templates")) {
          const next = await native.getTemplates?.(ctx);
          if (Array.isArray(next)) setTemplates(next);
        }
        if (changed.includes("frames")) {
          const next = await native.getFrames?.(ctx);
          if (Array.isArray(next)) setFrames(next);
        }
        if (changed.includes("palettes")) {
          const next = await native.getPalettes?.(ctx);
          if (Array.isArray(next)) setPalettes(next);
        }
        if (changed.includes("tones")) {
          const next = await native.getTones?.(ctx);
          if (Array.isArray(next)) setTones(next);
        }
      } catch (err) {
        console.warn("[AdminDashboard] reload after sync failed:", err?.message);
      }
    });
  }, [native, ready, hydrated, ctx]);

  // Persist state (electron-store + Supabase)
  useEffect(() => {
    if (!native?.setEvents || !ready || !hydrated) return;
    native.setEvents(events, ctx).catch?.(() => { });
    pushSettings({ events });
  }, [events, native, ready, ctx]);
  useEffect(() => {
    if (!native?.setTemplates || !ready || !hydrated) return;
    native?.setTemplates(templates, ctx).catch?.(() => { });
    pushSettings({ templates });
  }, [templates, native, ready, ctx]);
  useEffect(() => {
    if (!native?.setFrames || !ready || !hydrated) return;
    native?.setFrames(frames, ctx).catch?.(() => { });
    pushSettings({ frames });
  }, [frames, native, ready, ctx]);
  useEffect(() => {
    if (!native?.setTones || !ready || !hydrated) return;
    native?.setTones(tones, ctx).catch?.(() => { });
    // The tone library syncs across devices, like frames and palettes.
    pushSettings({ tones });
  }, [tones, native, ready, ctx]);
  useEffect(() => {
    if (!native?.setPalettes || !ready || !hydrated) return;
    native?.setPalettes(palettes, ctx).catch?.(() => { });
    pushSettings({ palettes });
  }, [palettes, native, ready, ctx]);
  useEffect(() => {
    if (!native?.setAppearance || !ready || !hydrated) return;
    const appearance = {
      headerFont,
      generalFont,
      headerFontColor,
      generalFontColor,
      bgColor,
      logoPath: logoPath?.url ?? null,
      logoSize,
      backgroundMediaPath: backgroundMediaPath?.url ?? null,
      backgroundMediaName: backgroundMediaPath?.name ?? null,
      backgroundMediaMime: backgroundMediaPath?.mime ?? null,
      backgroundType,
      boothName,
      boothSlogan,
      contactEmail,
      buttonBgColor,
      buttonHoverColor,
      buttonFont,
      buttonFontColor,
      startButtonHidden,
      startButtonText,
      selectedBgColorId,
    };
    native.setAppearance(appearance, ctx).catch?.(() => { });
    // Sync to Supabase (debounced)
    pushSettings({ appearance });
  }, [
    headerFont,
    generalFont,
    headerFontColor,
    generalFontColor,
    bgColor,
    buttonBgColor,
    buttonHoverColor,
    buttonFont,
    buttonFontColor,
    startButtonHidden,
    startButtonText,
    logoPath,
    logoSize,
    backgroundMediaPath,
    boothName,
    boothSlogan,
    contactEmail,
    native,
    ready,
    ctx,
  ]);

  // Auto-sync booth branding to gallery_event_branding so the gallery reflects
  // any appearance changes the operator makes without needing the manual admin page.
  const _galleryBrandingTimer = React.useRef(null);
  useEffect(() => {
    if (!currentEvent?.id || !identity?.userId || !hydrated || !ready) return;
    if (_galleryBrandingTimer.current) clearTimeout(_galleryBrandingTimer.current);
    _galleryBrandingTimer.current = setTimeout(async () => {
      try {
        await supabase.from('gallery_event_branding').upsert({
          event_id: currentEvent.id,
          owner_user_id: identity.userId,
          accent_color: buttonBgColor || null,
          bg_color: bgColor || null,
          text_color: headerFontColor || null,
          secondary_text_color: generalFontColor || null,
          event_name: boothName || null,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'event_id' });
      } catch {}
    }, 2500);
    return () => { if (_galleryBrandingTimer.current) clearTimeout(_galleryBrandingTimer.current); };
  }, [buttonBgColor, bgColor, headerFontColor, generalFontColor, boothName, currentEvent?.id, identity?.userId, hydrated, ready]);

  useEffect(() => {
    if (!native?.setSettings || !ready || !hydrated) return;

    const settingsToSave = sanitizeSettings({
      selectedCameraId,
      mirrorCamera,
      cameraResolution,
      cameraWidth,
      cameraHeight,
      facingMode,
      shareCameraModel,
      // Without these, sanitizeSettings fills in "webcam" and this auto-save undoes
      // the operator choosing the USB camera.
      cameraSource,
      usbCameraExposure,
      selectedPrinter,
      paperSize,
      printCopies,
      printColorMode,
      printQuality,
      printOrientation,
      printDuplexMode,
      printDpi,
      usePrinterDefaults,
      storagePath,
      autoDeleteDays,
      dimWhenIdle,
      idleTimeout,
      launchOnStartup,
      autoRestart,
      autoUpdateEnabled,
      boothIdentityName,
      boothLocation,
      operatorName,
      countdown,
      retakeLimit,
      screenTimers,
      numberOfShots,
      flashEnabled,
      soundEnabled,
      language,
      price,
      appMode,
      timersEnabled,
      consentEnabled,
      guestFlow,
      guestExperience,
      storageChoiceEnabled,
      galleryOptionDisabled,
      operatorStorageEnabled,
      operatorStorageLabel,
      operatorStorageUrl,
      operatorStorageApiKey,
      rental: {
        timerEnabled: rentalTimerEnabled,
        timerHours: rentalTimerHours,
        sessionLimitEnabled: rentalSessionLimitEnabled,
        sessionLimit: rentalSessionLimit,
        offlineModeEnabled,
        autoSaveTarget,
        endSessionSummaryEnabled,
      },
      business: {
        activeProvider,
        paymentEnabled,
        payment: { providers: { ...paymentProviders }, stripeProviders: { ...stripeProviders }, xenditProviders: { ...xenditProviders }, paypalProviders: { ...paypalProviders }, cashMode, operatorPinHash, gcashStaticQrDataUrl },
        pricing: {
          model: pricingModel,
          pricePerSession,
          additionalPrintPrice,
          extraCopiesEnabled,
          currency,
          taxEnabled,
          taxRate,
        },
      },
    });

    try { localStorage.setItem("boothSettings", JSON.stringify(settingsToSave)); } catch {}
    native
      .setSettings(settingsToSave, ctx)
      .catch?.(() => { });
  }, [
    selectedCameraId,
    mirrorCamera,
    cameraResolution,
    cameraWidth,
    cameraHeight,
    facingMode,
    cameraSource,
    usbCameraExposure,
    selectedPrinter,
    paperSize,
    printCopies,
    printColorMode,
    printQuality,
    printOrientation,
    printDuplexMode,
    printDpi,
    usePrinterDefaults,
    storagePath,
    autoDeleteDays,
    dimWhenIdle,
    idleTimeout,
    launchOnStartup,
    autoRestart,
    autoUpdateEnabled,
    boothIdentityName,
    boothLocation,
    operatorName,
    countdown,
    retakeLimit,
    screenTimers,
    numberOfShots,
    flashEnabled,
    soundEnabled,
    language,
    price,
    appMode,
    timersEnabled,
    consentEnabled,
    guestFlow,
    guestExperience,
    storageChoiceEnabled,
    galleryOptionDisabled,
    operatorStorageEnabled,
    operatorStorageLabel,
    operatorStorageUrl,
    operatorStorageApiKey,
    rentalTimerEnabled,
    rentalTimerHours,
    rentalSessionLimitEnabled,
    rentalSessionLimit,
    offlineModeEnabled,
    autoSaveTarget,
    endSessionSummaryEnabled,
    activeProvider,
    paymentEnabled,
    paymentProviders,
    stripeProviders,
    xenditProviders,
    paypalProviders,
    cashMode,
    operatorPinHash,
    gcashStaticQrDataUrl,
    pricingModel,
    pricePerSession,
    additionalPrintPrice,
    extraCopiesEnabled,
    currency,
    taxEnabled,
    taxRate,
    native,
    ready,
    ctx,
  ]);

  useEffect(() => {
    if (!native?.setCurrentEventId || !hydrated) return;
    // Never write null. The booth reads this id as a fallback when it is not
    // handed an event directly (FrameFilterScreen, PrintPreviewScreen), and a
    // dashboard reload now closes the open event — without this guard that
    // reload would clear the id out from under a running booth. Start Booth
    // always sets it explicitly, so it stays correct.
    if (!currentEvent?.id) return;
    native.setCurrentEventId(currentEvent.id).catch?.(() => { });
  }, [currentEvent, native]);
  useEffect(() => {
    if (!native?.setCurrentSubTab) return;
    native?.setCurrentSubTab(activeSub).catch?.(() => { });
  }, [activeSub, native]);
  useEffect(() => {
    if (!native?.setActiveMain || !hydrated) return;
    native.setActiveMain(activeMain).catch?.(() => { });
  }, [activeMain, native, hydrated]);

  useEffect(() => {
    // Load event-level settings (flow, mode, business, rental) straight from the
    // event. createEvent seeds a new event with proper defaults, so this is
    // correct for both cases: a saved event shows its own values, a new one
    // shows the defaults. Do NOT fall back to the global settings here —
    // saveSettings writes the global FROM the current form, so the global is
    // whatever the last-opened event had, and using it re-creates the exact
    // duplication this is meant to prevent.
    // Machine-level settings (camera, printer, storage) are not touched below;
    // they stay global by design.
    if (!currentEvent) return;
    const s = currentEvent.settings ?? {};
    setCountdown(s.countdown ?? 5);
    setRetakeLimit(s.retakeLimit ?? 0);
    setScreenTimers(s.screenTimers ?? DEFAULT_SCREEN_TIMERS);
    setNumberOfShots(s.numberOfShots ?? 3);
    setTimersEnabled(s.timersEnabled ?? false);
    setConsentEnabled(s.consentEnabled ?? true);
    setGuestFlow(sanitizeGuestFlow(s.guestFlow));
    setGuestExperience(sanitizeGuestExperience(s.guestExperience));
    setStorageChoiceEnabled(s.storageChoiceEnabled ?? false);
    setGalleryOptionDisabled(s.galleryOptionDisabled ?? false);
    setOperatorStorageEnabled(s.operatorStorageEnabled ?? false);
    setOperatorStorageLabel(s.operatorStorageLabel ?? "Our Storage");
    setOperatorStorageUrl(s.operatorStorageUrl ?? "");
    setOperatorStorageApiKey(s.operatorStorageApiKey ?? "");
    setFlashEnabled(s.flashEnabled ?? true);
    setSoundEnabled(s.soundEnabled ?? true);
    setLanguage(s.language ?? 'en');
    setPrice(s.price ?? 0);
    setAppMode(s.appMode ?? DEFAULT_APP_MODE);
    const rental = s.rental ?? {};
    setRentalTimerEnabled(rental.timerEnabled ?? DEFAULT_RENTAL.timerEnabled);
    setRentalTimerHours(rental.timerHours ?? DEFAULT_RENTAL.timerHours);
    setRentalSessionLimitEnabled(rental.sessionLimitEnabled ?? DEFAULT_RENTAL.sessionLimitEnabled);
    setRentalSessionLimit(rental.sessionLimit ?? DEFAULT_RENTAL.sessionLimit);
    setOfflineModeEnabled(rental.offlineModeEnabled ?? DEFAULT_RENTAL.offlineModeEnabled);
    setAutoSaveTarget(rental.autoSaveTarget ?? DEFAULT_RENTAL.autoSaveTarget);
    setEndSessionSummaryEnabled(rental.endSessionSummaryEnabled ?? DEFAULT_RENTAL.endSessionSummaryEnabled);
    const business = s.business ?? {};
    setPaymentEnabled(business.paymentEnabled ?? DEFAULT_BUSINESS.paymentEnabled);
    setActiveProvider(business.activeProvider ?? DEFAULT_BUSINESS.activeProvider);
    setPaymentProviders(business.payment?.providers ?? { ...DEFAULT_BUSINESS.payment.providers });
    setStripeProviders(business.payment?.stripeProviders ?? { ...DEFAULT_STRIPE_PROVIDERS });
    setXenditProviders(business.payment?.xenditProviders ?? { ...DEFAULT_XENDIT_PROVIDERS });
    setPaypalProviders(business.payment?.paypalProviders ?? { ...DEFAULT_PAYPAL_PROVIDERS });
    setCashMode(business.payment?.cashMode ?? 'manual');
    setOperatorPinHash(getOperatorPinHash(business));
    const pricing = business.pricing ?? {};
    setPricingModel(pricing.model ?? DEFAULT_BUSINESS.pricing.model);
    setPricePerSession(pricing.pricePerSession ?? DEFAULT_BUSINESS.pricing.pricePerSession);
    setAdditionalPrintPrice(pricing.additionalPrintPrice ?? DEFAULT_BUSINESS.pricing.additionalPrintPrice);
    setExtraCopiesEnabled(pricing.extraCopiesEnabled ?? DEFAULT_BUSINESS.pricing.extraCopiesEnabled);
    setCurrency(pricing.currency ?? DEFAULT_BUSINESS.pricing.currency);
    setTaxEnabled(pricing.taxEnabled ?? DEFAULT_BUSINESS.pricing.taxEnabled);
    setTaxRate(pricing.taxRate ?? DEFAULT_BUSINESS.pricing.taxRate);
  }, [currentEvent]);

  useEffect(() => {
    // Load branding straight from the event, same reasoning as the settings
    // effect above: createEvent seeds new events with DEFAULT_APPEARANCE, so a
    // new event shows defaults and a saved event shows its own branding.
    // Falling back to the global appearance would re-introduce the leak, since
    // the global is written from the current form by the branding save.
    if (!currentEvent) return;
    const ap = currentEvent.appearance ?? {};
    setHeaderFont(ap.headerFont || 'Inter');
    setGeneralFont(ap.generalFont || 'Inter');
    setbuttonFont(ap.buttonFont || 'Inter');
    setHeaderFontColor(ap.headerFontColor || '#111827');
    setGeneralFontColor(ap.generalFontColor || '#374151');
    setBgColor(ap.bgColor || '#ffffff');
    setButtonBgColor(ap.buttonBgColor || ACCENT_COLOR);
    setButtonHoverColor(ap.buttonHoverColor || '#5348ff');
    setButtonFontColor(ap.buttonFontColor || '#ffffff');
    setBoothName(ap.boothName ?? '');
    setBoothSlogan(ap.boothSlogan ?? '');
    setContactEmail(ap.contactEmail ?? '');
    setBackgroundType(ap.backgroundType || 'media');
    setStartButtonText(ap.startButtonText || 'Tap to Start');
    setStartButtonHidden(ap.startButtonHidden ?? false);
    setLogoSize(ap.logoSize ?? 100);
    setLogoPath(ap.logoPath
      ? { url: ap.logoPath, name: 'logo', previewUrl: ap.logoPath }
      : null);
    setBackgroundMediaPath(ap.backgroundMediaPath
      ? { url: ap.backgroundMediaPath, name: ap.backgroundMediaName ?? 'background', previewUrl: ap.backgroundMediaPath, mime: ap.backgroundMediaMime ?? '' }
      : null);
  }, [currentEvent]);

  useEffect(() => {
    loadGoogleFont(headerFont);
    loadGoogleFont(generalFont);
    loadGoogleFont(buttonFont);
  }, [headerFont, generalFont, buttonFont]);


  // === CAMERA LOAD (ADD) ============================================
  // Try to fetch from Electron; if not available, provide a safe fallback.
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const cams = (await native?.listCameras?.()) || [];
        if (mounted) {
          setCameraList(Array.isArray(cams) ? normalizeCameraList(cams) : []);
        }
      } catch (e) {
        console.warn("listCameras not available; using fallback");
        if (mounted) {
          setCameraList([{ id: "default", label: "Default camera", kind: "videoinput" }]);
        }
      }
    })();
    return () => { mounted = false; };
  }, [native]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const list = await native?.listPrinters?.();
        if (mounted && Array.isArray(list)) {
          setPrinters(normalizePrinterList(list));
        }
      } catch (err) {
        console.warn("listPrinters not available; using fallback");
        if (mounted) {
          setPrinters([{ name: "Virtual Printer", displayName: "Virtual Printer", isDefault: true, options: {} }]);
        }
      }
    })();
    return () => { mounted = false; };
  }, [native]);

  useEffect(() => {
    if (activeMain !== "account" || !identity?.userId) return;

    let cancelled = false;

    (async () => {
      try {
        const [meRes, prefRes] = await Promise.all([
          typeof licensingApi.me === "function" ? licensingApi.me().catch(() => null) : Promise.resolve(null),
          window.electron?.getAccountPreferences?.().catch(() => null),
        ]);

        if (!cancelled) {
          const resolvedProfile = meRes?.profile || profile || null;
          const resolvedUser = meRes?.user || user;

          setAccountForm((prev) => ({
            ...prev,
            displayName:
              resolvedProfile?.full_name ||
              resolvedUser?.user_metadata?.full_name ||
              resolvedUser?.email ||
              "",
            email: resolvedProfile?.email || resolvedUser?.email || "",
            phone: resolvedProfile?.phone || "",
            role: resolvedProfile?.role || "Administrator",
            company: resolvedProfile?.company || "",
            badgePhoto: resolvedProfile?.avatar_url || "",
          }));
        }

        if (!cancelled && prefRes?.ok && prefRes.preferences) {
          setAccountPreferences((prev) => ({ ...prev, ...prefRes.preferences }));
        }

        if (!cancelled) {
          const [pmStatus, stripeStatus, xenditStatus, paypalStatus] = await Promise.all([
            window.electron?.getPayMongoStatus?.().catch(() => null),
            window.electron?.getStripeStatus?.().catch(() => null),
            window.electron?.getXenditStatus?.().catch(() => null),
            window.electron?.getPaypalStatus?.().catch(() => null),
          ]);
          if (pmStatus?.ok) {
            setPaymongoConfigured(pmStatus.configured);
            setPaymongoTestMode(pmStatus.testMode);
            setPaymongoPublicKey(pmStatus.publicKey || "");
          }
          if (stripeStatus?.ok) {
            setStripeConfigured(stripeStatus.configured);
            setStripeTestMode(stripeStatus.testMode);
            if (stripeStatus.publishableKeyPreview) setStripeKeyDisplay(stripeStatus.publishableKeyPreview);
          }
          if (xenditStatus?.ok) {
            setXenditConfigured(xenditStatus.configured);
            setXenditTestMode(xenditStatus.testMode);
            if (xenditStatus.apiKeyPreview) setXenditKeyDisplay(xenditStatus.apiKeyPreview);
          }
          if (paypalStatus?.ok) {
            setPaypalConfigured(paypalStatus.configured);
            setPaypalSandboxMode(paypalStatus.sandboxMode);
            if (paypalStatus.clientIdPreview) setPaypalClientIdDisplay(paypalStatus.clientIdPreview);
          }
        }
      } catch (err) {
        console.error("Failed to load account center:", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeMain, identity?.userId, profile, user]);

  // Load all payment gateway statuses at startup so Business mode reflects real state.
  useEffect(() => {
    if (!identity?.userId) return;
    let cancelled = false;
    Promise.all([
      window.electron?.getPayMongoStatus?.().catch(() => null),
      window.electron?.getStripeStatus?.().catch(() => null),
      window.electron?.getXenditStatus?.().catch(() => null),
      window.electron?.getPaypalStatus?.().catch(() => null),
    ]).then(([pmStatus, stripeStatus, xenditStatus, paypalStatus]) => {
      if (cancelled) return;
      if (pmStatus?.ok) {
        setPaymongoConfigured(pmStatus.configured);
        setPaymongoTestMode(pmStatus.testMode);
        setPaymongoPublicKey(pmStatus.publicKey || "");
      }
      if (stripeStatus?.ok) {
        setStripeConfigured(stripeStatus.configured);
        setStripeTestMode(stripeStatus.testMode);
        if (stripeStatus.publishableKeyPreview) setStripeKeyDisplay(stripeStatus.publishableKeyPreview);
      }
      if (xenditStatus?.ok) {
        setXenditConfigured(xenditStatus.configured);
        setXenditTestMode(xenditStatus.testMode);
        if (xenditStatus.apiKeyPreview) setXenditKeyDisplay(xenditStatus.apiKeyPreview);
      }
      if (paypalStatus?.ok) {
        setPaypalConfigured(paypalStatus.configured);
        setPaypalSandboxMode(paypalStatus.sandboxMode);
        if (paypalStatus.clientIdPreview) setPaypalClientIdDisplay(paypalStatus.clientIdPreview);
      }
    });
    return () => { cancelled = true; };
  }, [identity?.userId]);


  const handleGcashQrUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setGcashStaticQrDataUrl(ev.target.result ?? "");
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleDetectCashHardware = async () => {
    setCashHardwareDetecting(true);
    try {
      const res = await window.api?.invoke?.("cash:detectHardware");
      const detected = res?.detected ?? false;
      const devices = res?.devices ?? [];
      setCashHardwareDetected(detected);
      setCashHardwareDevices(devices);
      if (!detected) setCashMode("manual");
    } catch {
      setCashHardwareDetected(false);
      setCashHardwareDevices([]);
      setCashMode("manual");
    } finally {
      setCashHardwareDetecting(false);
    }
  };

  // Autosave
  useEffect(() => {
    if (!autosaveEnabled || !currentEvent) return;
    if (justSavedRef.current) { justSavedRef.current = false; return; }
    if (typeof document !== 'undefined' && document.hidden) return;

    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    // Use a slightly longer debounce
    autosaveTimer.current = setTimeout(() => {
      try {
        saveCurrentEvent({ silent: true });
      } catch (e) {
        console.error('Autosave failed', e);
        showToast('Autosave failed');
      }
    }, 1600);

    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    autosaveEnabled,
    currentEvent,
    headerFont,
    generalFont,
    headerFontColor,
    generalFontColor,
    bgColor,
    countdown,
    retakeLimit,
    screenTimers,
    numberOfShots,
    flashEnabled,
    soundEnabled,
    language,
    price,
    timersEnabled,
    consentEnabled,
    guestFlow,
    guestExperience,
    storageChoiceEnabled,
    galleryOptionDisabled,
    operatorStorageEnabled,
    operatorStorageLabel,
    operatorStorageUrl,
    operatorStorageApiKey,
    logoPath,
    backgroundMediaPath,
    boothName,
    boothSlogan,
    contactEmail,
    buttonBgColor,
    buttonHoverColor,
    buttonFont,
    buttonFontColor,
    startButtonHidden,
    startButtonText,
    appMode,
    rentalTimerEnabled,
    rentalTimerHours,
    rentalSessionLimitEnabled,
    rentalSessionLimit,
    offlineModeEnabled,
    autoSaveTarget,
    endSessionSummaryEnabled,
    paymentEnabled,
    paymentProviders,
    pricingModel,
    pricePerSession,
    additionalPrintPrice,
    extraCopiesEnabled,
    currency,
    taxEnabled,
    taxRate,
  ]);

  // -- Utilities for events --
  const completedSessionsToday = (ev) => {
    const log = ev?.analytics?.sessionLog ?? [];
    if (Array.isArray(log) && log.length) {
      return log.filter((s) => s?.status === "completed" && isSameLocalDay(s?.ts)).length;
    }
    return ev?.analytics?.sessionsToday ?? 0;
  };

  const createEvent = (e) => {
    e.preventDefault();
    if (!newEventName.trim()) {
      showToast("Please enter an event name");
      return;
    }
    if (Number.isFinite(eventLimit) && eventLimit > 0 && events.length >= eventLimit) {
      showToast(`Event limit reached for your current plan (${eventLimit}).`);
      return;
    }
    const nextId = makeId();

    const appearanceClone = JSON.parse(JSON.stringify(DEFAULT_APPEARANCE));  // fresh defaults
    const settingsClone = JSON.parse(JSON.stringify({
      countdown: 5,
      retakeLimit: 0,
      screenTimers: DEFAULT_SCREEN_TIMERS,
      numberOfShots: 3,
      flashEnabled: true,
      soundEnabled: true,
      language: "en",
      price: 0,
      appMode: DEFAULT_APP_MODE,
      timersEnabled: false,
      rental: { ...DEFAULT_RENTAL },
      business: { ...DEFAULT_BUSINESS },
    }));

    // Optionally seed the applied design from an existing event. Deep-cloned so
    // the source event can never be mutated through the new event's arrays.
    const copySource = (copyDesignEnabled && copyDesignFromEventId)
      ? events.find((e) => String(e.id) === String(copyDesignFromEventId))
      : null;
    const clonedApplied = copySource
      ? JSON.parse(JSON.stringify({
          appliedTemplates: copySource.appliedTemplates ?? [],
          appliedFrames: copySource.appliedFrames ?? [],
          appliedTones: copySource.appliedTones ?? [],
        }))
      : { appliedTemplates: [], appliedFrames: [], appliedTones: [] };

    const newEv = {
      id: nextId,
      name: newEventName.trim(),
      created: new Date().toLocaleDateString(),
      ...(newEventDate ? { date: newEventDate } : {}),
      appearance: appearanceClone,
      appliedTemplates: clonedApplied.appliedTemplates,
      appliedFrames: clonedApplied.appliedFrames,
      appliedTones: clonedApplied.appliedTones,
      settings: settingsClone,
      analytics: {
        sessionsToday: 0,
        sessionsWeekly: 0,
        sessionsMonthly: 0,
        revenueToday: 0,
        revenueWeekly: 0,
        revenueMonthly: 0,
        templateUsage: {},
      },
      notes: newEventNotes,
    };
    const updated = [newEv, ...events];
    setEvents(updated);
    native?.setEvents?.(updated, { userId: identity.userId }).catch?.(() => { });
    setNewEventName("");
    setNewEventNotes("");
    setNewEventDate("");
    setCopyDesignEnabled(false);
    setCopyDesignFromEventId("");
    showToast(
      copySource
        ? `Event created — design copied from "${copySource.name || 'Untitled event'}"`
        : "Event created"
    );
  };

  // Events page actions. Moved here verbatim from the old per-row buttons so the
  // Events workspace (components/events) only arranges them.
  const startBoothForEvent = async (ev) => {
    try {
      const evCopy = JSON.parse(JSON.stringify(ev));

      const hasTemplates = Array.isArray(evCopy.appliedTemplates) && evCopy.appliedTemplates.length > 0;
      if (!hasTemplates) {
        showToast?.("This event has no templates. Create and apply at least one template first.");
        setCurrentEvent(evCopy);
        setActiveMain("dashboard");
        setActiveSub("templates");
        return;
      }

      // The open event takes every current setting, unsaved edits included.
      // Any other event takes only this booth's camera, printer and storage
      // setup: the dashboard's state belongs to the open event, and copying
      // its pricing, consent or guest flow onto another event was wrong.
      const isOpenEvent = currentEvent?.id === evCopy.id;
      const boothOnly = Object.fromEntries(
        MACHINE_LEVEL_SETTING_KEYS.filter((k) => k in settingsToSave).map((k) => [k, settingsToSave[k]])
      );
      const mergedEvent = {
        ...evCopy,
        settings: { ...(evCopy.settings || {}), ...(isOpenEvent ? settingsToSave : boothOnly) },
      };
      // A gateway that can't charge in the event's currency would leave
      // guests unable to pay, so the booth doesn't start until it's fixed.
      const paymentProblem = eventPaymentProblem(mergedEvent);
      if (paymentProblem) {
        showToast?.(`Can't start the booth: ${paymentProblem.message}`);
        setCurrentEvent(evCopy);
        setActiveMain("dashboard");
        setActiveSub("controls");
        return;
      }
      const updatedEvents = events.map((item) =>
        item.id === mergedEvent.id ? mergedEvent : item
      );
      setCurrentEvent(mergedEvent);
      setEvents(updatedEvents);
      await native?.setEvents?.(updatedEvents, ctx);
      await native?.setCurrentEventId?.(mergedEvent.id);
      if (typeof onStartPhotobooth === "function") {
        onStartPhotobooth(mergedEvent);
      } else {
        setActiveMain("dashboard");
      }
    } catch (e) {
      console.error("Start Photo booth failed:", e);
    }
  };

  const openGalleryBranding = async (ev) => {
    if (!galleryAddonEnabled) return;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData?.session;
      if (!session?.access_token) {
        showToast?.("Please sign in to open Gallery Branding");
        return;
      }
      // Look up the existing event-level gallery slug
      const { data: galleryRow } = await supabase
        .from("galleries")
        .select("slug")
        .eq("event_id", ev.id)
        .is("session_id", null)
        .maybeSingle();
      const base = "https://gallery.studiophotuna.com/admin";
      const path = galleryRow?.slug
        ? `${base}/gallery/${galleryRow.slug}`
        : `${base}/event/${ev.id}`;
      // Append auth tokens in the hash so the gallery site auto-logs in
      const hash = `access_token=${session.access_token}&refresh_token=${session.refresh_token}&token_type=bearer&expires_in=${session.expires_in ?? 3600}`;
      window.system?.openExternal?.(`${path}#${hash}`);
    } catch (err) {
      showToast?.(err?.message || "Could not open gallery branding");
    }
  };

  const openGalleryQr = async (ev) => {
    if (!galleryAddonEnabled) return;
    setGalleryQrModal({ ev, loading: true, eventQr: null, error: null });
    try {
      const tier = gating?.galleryTier || (gating?.galleryAddon ? 'plus' : 'free');
      const res = await licensingApi.getEventGallerySessions(ev.id);
      const eventQrEntry = (res?.sessions ?? []).find(s => !s.sessionId) || null;
      if (eventQrEntry) {
        setGalleryQrModal({ ev, loading: false, eventQr: eventQrEntry, error: null });
      } else {
        const createRes = await licensingApi.createEventGalleryQr(ev.id, tier);
        if (createRes?.ok) {
          setGalleryQrModal({ ev, loading: false, eventQr: { slug: createRes.slug, qrUrl: createRes.qrUrl, expiresAt: createRes.expiresAt }, error: null });
        } else {
          setGalleryQrModal({ ev, loading: false, eventQr: null, error: createRes?.error || "Failed to create gallery" });
        }
      }
    } catch (err) {
      setGalleryQrModal({ ev, loading: false, eventQr: null, error: err?.message || "Failed to load gallery" });
    }
  };

  const reloadEvents = async () => {
    if (!identity?.userId) return;
    try {
      const evs = await native?.getEvents?.({ userId: identity.userId });
      if (Array.isArray(evs) && evs.length > 0) setEvents(evs);
    } catch { /* silent */ }
  };

  // The optional event date (YYYY-MM-DD) that sorts Events into Upcoming/Past.
  // The open event is updated too, so its next save keeps the date.
  const setEventDate = (ev, date) => {
    const apply = (item) => {
      const next = { ...item };
      if (date) next.date = date; else delete next.date;
      return next;
    };
    const updated = events.map((item) => (item.id === ev.id ? apply(item) : item));
    setEvents(updated);
    setCurrentEvent((cur) => (cur && cur.id === ev.id ? apply(cur) : cur));
    native?.setEvents?.(updated, ctx).catch?.(() => { });
  };

  const PAYMENT_PROVIDER_LABELS = { paymongo: "PayMongo", stripe: "Stripe", xendit: "Xendit", paypal: "PayPal" };
  // Same figures the old event rows showed; the open event reads live state.
  const describeEvent = (ev) => {
    const isActive = currentEvent?.id === ev.id;
    const business = isActive
      ? { activeProvider, paymentEnabled }
      : (ev.settings?.business ?? {});
    const payOn = business.paymentEnabled ?? true;
    return {
      mode: (isActive ? appMode : ev.settings?.appMode) ?? DEFAULT_APP_MODE,
      price: Number(isActive
        ? pricePerSession
        : (ev.settings?.business?.pricing?.pricePerSession ?? ev.settings?.price ?? 0)) || 0,
      currency: isActive ? currency : (ev.settings?.business?.pricing?.currency ?? "PHP"),
      shots: isActive ? numberOfShots : (ev.settings?.numberOfShots ?? "—"),
      today: completedSessionsToday(ev),
      total: ev.sessions?.length ?? 0,
      paymentLabel: payOn ? (PAYMENT_PROVIDER_LABELS[business.activeProvider] || "Enabled") : null,
    };
  };

  async function handleLogoutClick() {
    try {
      if (native) {
        await native?.setEvents?.(events, ctx);
        await native?.setTemplates?.(templates, ctx);
        await native?.setFrames?.(frames, ctx);
        await native?.setTones?.(tones, ctx);
        await native?.setPalettes?.(palettes, ctx);
        await native?.setAppearance?.({
          logoPath: logoPath?.url ?? null,
          logoSize,
          backgroundMediaPath: backgroundMediaPath?.url ?? null,
          backgroundMediaName: backgroundMediaPath?.name ?? null,
          backgroundMediaMime: backgroundMediaPath?.mime ?? null,
          backgroundType,
          boothName,
          boothSlogan,
          contactEmail,
          headerFont,
          generalFont,
          headerFontColor,
          generalFontColor,
          bgColor,
          buttonBgColor,
          buttonHoverColor,
          buttonFont,
          buttonFontColor,
          startButtonHidden,
          startButtonText,
        }, ctx);

        await native?.setSettings?.({
          cameraSource,
          usbCameraExposure,
          countdown,
          retakeLimit,
          screenTimers,
          numberOfShots,
          flashEnabled,
          soundEnabled,
          language,
          price,
          appMode,
          rental: {
            timerEnabled: rentalTimerEnabled,
            timerHours: rentalTimerHours,
            sessionLimitEnabled: rentalSessionLimitEnabled,
            sessionLimit: rentalSessionLimit,
            offlineModeEnabled,
            autoSaveTarget,
            endSessionSummaryEnabled,
          },
          business: {
            activeProvider,
            paymentEnabled,
            payment: { providers: { ...paymentProviders }, stripeProviders: { ...stripeProviders }, xenditProviders: { ...xenditProviders }, paypalProviders: { ...paypalProviders }, cashMode, operatorPinHash, gcashStaticQrDataUrl },
            pricing: {
              model: pricingModel,
              pricePerSession,
              additionalPrintPrice,
              extraCopiesEnabled,
              currency,
              taxEnabled,
              taxRate,
            },
          },
        }, ctx);

        await native?.setCurrentEventId?.(currentEvent?.id ?? null);
        await native?.setCurrentSubTab?.(activeSub);
      }
    } catch (err) {
      console.error("persist before logout failed", err);
    } finally {
      // Sign out of Supabase — this sets user = null in AuthContext,
      // which causes App.js to re-render <AuthGate /> automatically.
      // Do NOT call navigate() here: the component will unmount as part
      // of the re-render, and navigating on an unmounting component throws.
      try {
        if (typeof logout === "function") {
          await logout();
        } else {
          await supabase.auth.signOut();
        }
      } catch (err) {
        console.error("logout() failed", err);
      }

      // Notify parent (App.js). The onLogout prop must NOT call logout()
      // again — logout() has already run above.
      onLogout?.();
    }
  }

  const refreshLicense = useCallback(async () => {
    await ctxRefreshLicense().catch((err) =>
      console.error("ctxRefreshLicense failed", err)
    );
  }, [ctxRefreshLicense]);

  const toNumber = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };

  // ---------------------------
  // PAYMONGO PAYMENT FLOW
  // ---------------------------
  const PAYMONGO_PHP_AMOUNTS = { monthly: 1800, yearly: 11400 };
  const [showPaymongoModal, setShowPaymongoModal] = useState(false);
  // Which gateway the checkout runs through. PayMongo has always been the only
  // option; PayPal is the second, and both land on the same activation path.
  const [checkoutGateway, setCheckoutGateway] = useState("paymongo");
  const [discountCode, setDiscountCode] = useState("");
  const [discountResult, setDiscountResult] = useState(null); // { valid, discountedAmountPhp, savingsPhp, ... }
  const [discountApplying, setDiscountApplying] = useState(false);
  const [paymongoCheckoutUrl, setPaymongoCheckoutUrl] = useState("");
  const [paymongoLinkId, setPaymongoLinkId] = useState("");
  const [paymongoPlanType, setPaymongoPlanType] = useState("subscription");
  const [paymongoPlan, setPaymongoPlan] = useState("monthly");
  const [paymongoStatus, setPaymongoStatus] = useState("idle"); // idle | loading | polling | confirmed | error
  const [paymongoError, setPaymongoError] = useState("");
  const paymongoTimerRef = useRef(null);

  const stopPaymongoPoll = () => {
    if (paymongoTimerRef.current) {
      clearInterval(paymongoTimerRef.current);
      paymongoTimerRef.current = null;
    }
  };

  // How to ask the gateway whether this checkout has been paid. Held in a ref
  // so the timer, the window regaining focus, the manual button and closing
  // the dialog all ask the same question.
  const paymentCheckRef = useRef(null);
  const [checkingPayment, setCheckingPayment] = useState(false);

  const runPaymentCheck = async ({ manual = false } = {}) => {
    const check = paymentCheckRef.current;
    if (!check) return false;
    if (manual) setCheckingPayment(true);
    try {
      const status = await check();
      if (status?.paid) {
        stopPaymongoPoll();
        paymentCheckRef.current = null;
        setPaymongoStatus("confirmed");
        showToast?.("Payment confirmed! Activating your plan...");
        await refreshLicense();
        return true;
      }
      return false;
    } catch (_) {
      return false; // transient: the timer will ask again
    } finally {
      if (manual) setCheckingPayment(false);
    }
  };

  const startPaymentPolling = (check, everyMs = 3000) => {
    stopPaymongoPoll();
    paymentCheckRef.current = check;
    paymongoTimerRef.current = setInterval(() => { runPaymentCheck(); }, everyMs);
  };

  // Coming back from the payment page is the strongest signal there is that
  // something changed, and it does not depend on a timer having survived. The
  // app used to rely on the interval alone, which Chromium had frozen while
  // the browser sat in front of it: the payment completed and the dialog was
  // still saying "Waiting for payment".
  useEffect(() => {
    if (paymongoStatus !== "polling") return;
    const recheck = () => { if (!document.hidden) runPaymentCheck(); };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
    // runPaymentCheck closes over refs and setters only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymongoStatus]);

  const [stripeCheckoutLoading, setStripeCheckoutLoading] = useState(false);

  const openStripeCheckout = async (planType, plan) => {
    setStripeCheckoutLoading(true);
    try {
      let res;
      if (planType === "gallery") {
        res = await licensingApi.createGalleryAddonSession();
      } else {
        res = await licensingApi.createStripeCheckoutSession(plan);
      }
      if (!res?.url) throw new Error("No checkout URL returned");
      window.system?.openExternal?.(res.url) ?? window.open(res.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      showToast?.(`Failed to open checkout: ${err?.message || "Please try again."}`);
    } finally {
      setStripeCheckoutLoading(false);
    }
  };

  const openPayMongoPayment = (planType, plan) => {
    stopPaymongoPoll();
    setPaymongoPlanType(planType);
    setPaymongoPlan(plan);
    setPaymongoStatus("idle");
    setPaymongoError("");
    setPaymongoLinkId("");
    setPaymongoCheckoutUrl("");
    setDiscountCode("");
    setDiscountResult(null);
    setShowPaymongoModal(true);
  };

  // ---------------------------
  // PADDLE SUBSCRIPTION CHECKOUT
  // ---------------------------
  // Paddle's checkout only runs on studiophotuna.com, so the operator finishes
  // it in their browser, signed in with this same account. The app then
  // watches its own licenses row until the paddle-live webhook activates the
  // plan; it never grants anything itself.
  const [paddleCheckout, setPaddleCheckout] = useState(null); // { cycle } while the dialog is open

  const openPaddleCheckout = (cycle) => {
    stopPaymongoPoll();
    setPaddleCheckout({ cycle });
    setPaymongoStatus("polling");
    openInBrowser(paddleCheckoutUrl(cycle));
    startPaymentPolling(() => licensingApi.getPaddleSubscriptionStatus(), 5000);
  };

  const closePaddleCheckout = () => {
    const check = paymentCheckRef.current;
    stopPaymongoPoll();
    paymentCheckRef.current = null;
    if (check) {
      check()
        .then((status) => {
          if (status?.paid) {
            showToast?.("Payment confirmed! Activating your plan...");
            refreshLicense?.();
          }
        })
        .catch(() => {});
    }
    setPaddleCheckout(null);
    setPaymongoStatus("idle");
  };

  const proceedToPayPalPayment = async () => {
    const planType = paymongoPlanType;
    const plan = paymongoPlan;
    const code = discountResult?.valid ? discountCode : undefined;
    setPaymongoStatus("loading");
    try {
      const res = await licensingApi.createPayPalOrder(planType, plan, code);
      setPaymongoCheckoutUrl(res.approveUrl);
      setPaymongoStatus("polling");
      // PayPal's approval page is a full checkout, so send the payer straight
      // there rather than making them find the button behind the QR.
      window.system?.openExternal?.(res.approveUrl) ?? window.open(res.approveUrl, "_blank", "noopener,noreferrer");
      // The plan is not passed: paypal-order-status reads it back from the
      // order itself, so this call cannot ask for a plan it did not buy.
      startPaymentPolling(() => licensingApi.getPayPalOrderStatus(res.orderId));
    } catch (err) {
      setPaymongoStatus("error");
      setPaymongoError(
        err?.message === "paypal_not_configured"
          ? "PayPal is not set up on this Photuna account yet. Use PayMongo, or contact support."
          : err?.message || "Failed to start PayPal checkout. Check your internet connection."
      );
    }
  };

  const proceedToCheckout = () =>
    checkoutGateway === "paypal" ? proceedToPayPalPayment() : proceedToPayMongoPayment();

  const proceedToPayMongoPayment = async () => {
    const planType = paymongoPlanType;
    const plan = paymongoPlan;
    const code = discountResult?.valid ? discountCode : undefined;
    setPaymongoStatus("loading");
    try {
      const res = await licensingApi.createPayMongoLink(planType, plan, code);
      setPaymongoLinkId(res.linkId);
      setPaymongoCheckoutUrl(res.checkoutUrl);
      setPaymongoStatus("polling");
      startPaymentPolling(() => licensingApi.getPayMongoLinkStatus(res.linkId));
    } catch (err) {
      setPaymongoStatus("error");
      setPaymongoError(err?.message || "Failed to create payment link. Check your internet connection.");
    }
  };

  const closePaymongoModal = () => {
    // A payment can land between the last check and this click, so ask once
    // more on the way out rather than losing a plan that was paid for.
    const check = paymentCheckRef.current;
    stopPaymongoPoll();
    paymentCheckRef.current = null;
    if (check) {
      check()
        .then((status) => {
          if (status?.paid) {
            showToast?.("Payment confirmed! Activating your plan...");
            refreshLicense?.();
          }
        })
        .catch(() => {});
    }
    setShowPaymongoModal(false);
    setPaymongoStatus("idle");
    setDiscountCode("");
    setDiscountResult(null);
  };


  // Gallery plan state

  // The gallery tier highlight was removed with the Plus/Business tiers;
  // retention now follows the subscription plan itself.

  // ---------------------------
  // TEMPLATE EDITOR FUNCTIONS
  // ---------------------------
  function ensureSlotNumbers(slots) {
    // Return a NEW array and resequence slotNumber starting at 1
    return slots.map((s, i) => ({ ...s, slotNumber: i + 1 }));
  }
  const snapValue = (v) => {
    if (!snapEnabled) return v;
    const step = snapPercent / 100;
    return Math.round(v / step) * step;
  };

  // Grid rendering
  const renderGrid = (cols = 24, rows = 36) => {
    if (!showGrid) return null;
    const lines = [];
    for (let i = 1; i < cols; i++) {
      lines.push(
        <div
          key={`vc${i}`}
          style={{
            position: "absolute",
            left: `${(i / cols) * 100}%`,
            top: 0,
            bottom: 0,
            width: 1,
            background: "rgba(0,0,0,0.06)",
          }}
        />
      );
    }
    for (let j = 1; j < rows; j++) {
      lines.push(
        <div
          key={`hr${j}`}
          style={{
            position: "absolute",
            top: `${(j / rows) * 100}%`,
            left: 0,
            right: 0,
            height: 1,
            background: "rgba(0,0,0,0.06)",
          }}
        />
      );
    }
    return lines;
  };

  // Preset generator (fills area with slots on grid)
  const applyPreset = (cols, rows) => {
    const padding = 0.04;
    const gridW = 1 - padding * 2;
    const gridH = 1 - padding * 2;
    const cellW = gridW / cols;
    const cellH = gridH / rows;
    const slots = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const id = makeId();
        const w = Math.max(0.05, Math.min(1, cellW * 0.9));
        const h = Math.max(0.05, Math.min(1, cellH * 0.9));
        const x = padding + c * cellW + (cellW - w) / 2;
        const y = padding + r * cellH + (cellH - h) / 2;
        slots.push({
          id,
          x: snapValue(x),
          y: snapValue(y),
          w: snapValue(w),
          h: snapValue(h),
          rotation: 0,
        });
      }
    }
    setTemplateSlotsState(ensureSlotNumbers(slots));
    setSelectionIds(slots.map((s) => s.id));
    showToast(`Applied ${cols}×${rows} preset`);
  };

  // Align / distribute tools (operate on selection or all)
  const alignSlots = (action) => {
    const targetIds = selectionIds.length ? selectionIds : templateSlotsState.map((s) => s.id);
    if (!targetIds.length) return;
    const slotsMap = Object.fromEntries(templateSlotsState.map((s) => [s.id, s]));
    const targets = targetIds.map((id) => slotsMap[id]).filter(Boolean);
    if (!targets.length) return;
    const applyTo = (fn) => {
      setTemplateSlotsState((prev) => prev.map((s) => (targetIds.includes(s.id) ? fn(s) : s)));
    };
    if (["left", "centerX", "right"].includes(action)) {
      let refX = 0;
      if (action === "centerX") {
        const minX = Math.min(...targets.map((t) => t.x ?? 0));
        const maxX = Math.max(...targets.map((t) => (t.x ?? 0) + (t.w ?? 0)));
        refX = (minX + maxX) / 2;
      }
      if (action === "right") {
        const maxX = Math.max(...targets.map((t) => (t.x ?? 0) + (t.w ?? 0)));
        refX = maxX;
      }
      applyTo((s) => {
        const w = s.w ?? 0.25;
        let x;
        if (action === "left") x = 0;
        if (action === "centerX") x = Math.max(0, Math.min(1 - w, refX - w / 2));
        if (action === "right") x = Math.max(0, Math.min(1 - w, 1 - w));
        return { ...s, x: snapValue(x) };
      });
      return;
    }
    if (["top", "centerY", "bottom"].includes(action)) {
      let refY = 0;
      if (action === "centerY") {
        const minY = Math.min(...targets.map((t) => t.y ?? 0));
        const maxY = Math.max(...targets.map((t) => (t.y ?? 0) + (t.h ?? 0)));
        refY = (minY + maxY) / 2;
      }
      if (action === "bottom") {
        const maxY = Math.max(...targets.map((t) => (t.y ?? 0) + (t.h ?? 0)));
        refY = maxY;
      }
      applyTo((s) => {
        const h = s.h ?? 0.25;
        let y;
        if (action === "top") y = 0;
        if (action === "centerY") y = Math.max(0, Math.min(1 - h, refY - h / 2));
        if (action === "bottom") y = Math.max(0, Math.min(1 - h, 1 - h));
        return { ...s, y: snapValue(y) };
      });
      return;
    }
    if (action === "distributeX") {
      const sorted = targets.slice().sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
      const n = sorted.length;
      const updatedPositions = {};
      sorted.forEach((s, i) => {
        const w = s.w ?? 0.25;
        const denom = Math.max(1, n - 1);
        const x = Math.max(0, Math.min(1 - w, (i / denom) * (1 - w)));
        updatedPositions[s.id] = snapValue(x);
      });
      setTemplateSlotsState((prev) =>
        prev.map((s) => (updatedPositions[s.id] !== undefined ? { ...s, x: updatedPositions[s.id] } : s))
      );
      return;
    }
    if (action === "distributeY") {
      const sorted = targets.slice().sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
      const n = sorted.length;
      const updatedPositions = {};
      sorted.forEach((s, i) => {
        const h = s.h ?? 0.25;
        const y = Math.max(0, Math.min(1 - h, (i / (n - 1 || 1)) * (1 - h)));
        updatedPositions[s.id] = snapValue(y);
      });
      setTemplateSlotsState((prev) =>
        prev.map((s) => (updatedPositions[s.id] !== undefined ? { ...s, y: updatedPositions[s.id] } : s))
      );
      return;
    }
  };

  // Pointer (drag/resize)
  const toPixels = (norm, size) => Math.round(norm * size);
  const toNorm = (px, size) => Math.max(0, Math.min(1, px / size));

  const onCanvasPointerDown = (ev, slotId, handle = null) => {
    ev.preventDefault();

    // Capture on the actual element that receives the event (the slot).
    const targetEl = ev.currentTarget; // the slot div
    if (targetEl?.setPointerCapture) {
      try { targetEl.setPointerCapture(ev.pointerId); } catch { }
    }

    // Get the rect from the canvas container (the div with ref={canvasRef})
    // Fall back to the target element's rect if, for some reason, the ref is not set.
    const container = canvasRef.current ?? targetEl;
    if (!container) return; // should not happen, but keeps us safe

    const rect = container.getBoundingClientRect();
    const startX = ev.clientX - rect.left;
    const startY = ev.clientY - rect.top;

    const slot = templateSlotsState.find((s) => s.id === slotId);
    if (!slot) return;

    pointerState.current = {
      mode: handle ? "resize" : "move",
      slotId,
      start: { x: startX, y: startY, rect },
      orig: { ...slot },
      handle,
    };
  };

  const onCanvasPointerMove = (ev) => {
    const state = pointerState.current;
    if (!state || !state.mode) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const curX = ev.clientX - rect.left;
    const curY = ev.clientY - rect.top;
    const dx = curX - state.start.x;
    const dy = curY - state.start.y;
    const canvasW = rect.width;
    const canvasH = rect.height;
    if (state.mode === "move") {
      const orig = state.orig;
      const newX = snapValue(toNorm(toPixels(orig.x, canvasW) + dx, canvasW));
      const newY = snapValue(toNorm(toPixels(orig.y, canvasH) + dy, canvasH));
      setTemplateSlotsState((s) =>
        s.map((slot) =>
          slot.id === state.slotId
            ? {
              ...slot,
              x: Math.max(0, Math.min(1 - (orig.w ?? 0.05), newX)),
              y: Math.max(0, Math.min(1 - (orig.h ?? 0.05), newY)),
            }
            : slot
        )
      );
    } else if (state.mode === "resize") {
      const orig = state.orig;
      const handle = state.handle;
      let newW = orig.w;
      let newH = orig.h;
      let newX = orig.x;
      let newY = orig.y;
      const deltaW = dx / canvasW;
      const deltaH = dy / canvasH;
      if (handle.includes("e")) {
        newW = Math.max(0.05, Math.min(1 - orig.x, (orig.w ?? 0.25) + deltaW));
      }
      if (handle.includes("w")) {
        const pxLeft = toPixels(orig.x, canvasW) + dx;
        const normLeft = toNorm(pxLeft, canvasW);
        const right = orig.x + orig.w;
        newX = Math.max(0, Math.min(right - 0.05, normLeft));
        newW = Math.max(0.05, Math.min(1 - newX, right - newX));
      }
      if (handle.includes("s")) {
        newH = Math.max(0.05, Math.min(1 - orig.y, (orig.h ?? 0.25) + deltaH));
      }
      if (handle.includes("n")) {
        const pxTop = toPixels(orig.y, canvasH) + dy;
        const normTop = toNorm(pxTop, canvasH);
        const bottom = orig.y + orig.h;
        newY = Math.max(0, Math.min(bottom - 0.05, normTop));
        newH = Math.max(0.05, Math.min(1 - newY, bottom - newY));
      }
      setTemplateSlotsState((s) =>
        s.map((slot) =>
          slot.id === state.slotId
            ? {
              ...slot,
              x: snapValue(newX),
              y: snapValue(newY),
              w: snapValue(newW),
              h: snapValue(newH),
            }
            : slot
        )
      );
    }
  };
  const onCanvasPointerUp = (ev) => {
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch { }
    }
    pointerState.current = { mode: null, slotId: null, start: null, orig: null, handle: null };
  };

  // Delete slot
  const deleteSlot = (e, slotId) => {
    setTemplateSlotsState((prev) =>
      prev.filter((s) => s.id !== slotId)
    );
    setSelectionIds((prev) =>
      prev.filter((id) => id !== slotId)
    );
  };

  // Duplicate slot
  const duplicateSlot = (e, slotId) => {
    const slotToCopy = templateSlotsState.find((s) => s.id === slotId);
    if (!slotToCopy) return;
    const newId = makeId();
    const offset = 0.02; // offset to avoid exact overlap
    const newSlot = {
      ...slotToCopy,
      id: newId,
      x: Math.min(slotToCopy.x + offset, 0.85),
      y: Math.min(slotToCopy.y + offset, 0.85),
      slotNumber: templateSlotsState.length + 1,
    };
    setTemplateSlotsState((prev) => [...prev, newSlot]);
    setSelectionIds([newId]);
  };

  // Rotation
  const startRotate = (e, slotId) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const slot = templateSlotsState.find((s) => s.id === slotId);
    if (!slot) return;

    const centerX = rect.left + (slot.x + slot.w / 2) * rect.width;
    const centerY = rect.top + (slot.y + slot.h / 2) * rect.height;
    const startAngle = (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI;

    rotatingRef.current = { id: slotId, startAngle, startRotation: slot.rotation ?? 0, centerX, centerY };

    const onMove = (ev) => {
      const r = rotatingRef.current;
      if (!r) return;
      const angle = (Math.atan2(ev.clientY - r.centerY, ev.clientX - r.centerX) * 180) / Math.PI;
      const delta = angle - r.startAngle;
      const newRot = Math.round(((r.startRotation + delta) % 360 + 360) % 360);
      setTemplateSlotsState((s) => s.map((slot) => (slot.id === r.id ? { ...slot, rotation: newRot } : slot)));
    };

    const onUp = () => {
      rotatingRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove, { once: false });
    window.addEventListener('pointerup', onUp, { once: true });
  };

  const onRotateMove = (e) => {
    const r = rotatingRef.current;
    if (!r) return;
    const angle = (Math.atan2(e.clientY - r.centerY, e.clientX - r.centerX) * 180) / Math.PI;
    const delta = angle - r.startAngle;
    const newRot = Math.round(((r.startRotation + delta) % 360 + 360) % 360);
    setTemplateSlotsState((s) => s.map((slot) => (slot.id === r.id ? { ...slot, rotation: newRot } : slot)));
  };
  const endRotate = () => {
    rotatingRef.current = null;
    window.removeEventListener("pointermove", onRotateMove);
    window.removeEventListener("pointerup", endRotate);
  };

  // Copy slot helper
  function copySlotByIdWithId(slots, sourceId, newId) {
    const src = slots.find((s) => s.id === sourceId);
    if (!src) return slots.slice();
    // Slightly offset so the user can see the new copy
    const OFFSET = 0.02; // 2% of the canvas
    const newX = Math.min(src.x + OFFSET, Math.max(0, 1 - src.w));
    const newY = Math.min(src.y + OFFSET, Math.max(0, 1 - src.h));
    const copy = {
      ...src,
      id: newId,
      x: newX,
      y: newY,
      // Give it the next logical slotNumber at the end
      slotNumber: (slots.length || 0) + 1,
    };
    // Return a NEW array with the copy appended
    return [...slots, copy];
  }

  // REPLACE: generateTemplateThumbnail(slots, size=370)
  // WITH: layout-aware version
  const generateTemplateThumbnail = (slots, size = 370, layout = "4x6") => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");

      // bg
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(0, 0, size, size);

      // aspect ratios per layout
      const LAYOUT_ASPECT = {
        "4x6": [2, 3], // portrait (4x6 printed portrait)
        "2x6": [1, 3], // portrait strip
        "6x4": [3, 2], // landscape postcard
        "6x2": [3, 1], // landscape strip
        "4x4": [1, 1], // square
      };
      const [ratioW, ratioH] = LAYOUT_ASPECT[layout] ?? LAYOUT_ASPECT["4x6"];

      // fit inside square canvas with ~80% coverage
      const maxH = size * 0.80;
      const maxW = size * 0.80;
      let targetW = maxW;
      let targetH = (targetW * ratioH) / ratioW;

      if (targetH > maxH) {
        targetH = maxH;
        targetW = (targetH * ratioW) / ratioH;
      }

      const x0 = (size - targetW) / 2;
      const y0 = (size - targetH) / 2;

      // frame border
      ctx.strokeStyle = "#e5e7eb";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0, y0, targetW, targetH);

      // draw slots
      slots.forEach((s) => {
        const x = x0 + (s.x ?? 0) * targetW;
        const y = y0 + (s.y ?? 0) * targetH;
        const w = (s.w ?? 0.2) * targetW;
        const h = (s.h ?? 0.2) * targetH;
        ctx.save();
        const cx = x + w / 2;
        const cy = y + h / 2;
        ctx.translate(cx, cy);
        ctx.rotate(((s.rotation ?? 0) * Math.PI) / 180);
        ctx.translate(-cx, -cy);
        ctx.fillStyle = "rgba(0,0,0,0.06)";
        ctx.strokeStyle = "#9ca3af";
        ctx.lineWidth = 1;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      });

      return canvas.toDataURL("image/jpeg", 0.85);
    } catch (err) {
      console.error("generateTemplateThumbnail error", err);
      return null;
    }
  };

  const handleThumbnailFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setThumbnailUploadPreview(ev.target.result);
    };
    reader.readAsDataURL(file);
  };

  // ⬇️ Replace your persistThumbnail with this
  const persistThumbnail = async (dataUrl, templateId) => {
    // If native API is not available, just return the data URL (in-memory).
    if (!native?.saveTemplateThumbnail) {
      return { savedPath: null, dataUrl, fileUrl: null };
    }
    try {
      const filename = `template-thumb-${templateId ?? Date.now()}.jpg`;
      const res = await native.saveTemplateThumbnail(dataUrl, filename, identity.userId);
      const savedPath = res?.savedPath ?? res?.filePath ?? null;
      const fileUrl = res?.fileUrl ?? null;
      return { savedPath, dataUrl, fileUrl };
    } catch (err) {
      console.error('saveTemplateThumbnail failed', err);
      return { savedPath: null, dataUrl, fileUrl: null };
    }
  };

  const saveTemplate = async () => {
    if (!templateName.trim()) {
      setTemplateError("Template name required");
      return;
    }
    if (!editingTemplate && Number.isFinite(templateLimit) && templateLimit > 0 && countedTemplateCount >= templateLimit) {
      setTemplateError(`Template limit reached for your current plan (${templateLimit}).`);
      return;
    }

    const slots = templateSlotsState.map((s) => ({
      id: s.id,
      slotNumber: s.slotNumber,
      x: Math.max(0, Math.min(1 - (s.w ?? 0.05), s.x ?? 0)),
      y: Math.max(0, Math.min(1 - (s.h ?? 0.05), s.y ?? 0)),
      w: Math.max(0.05, Math.min(1, s.w ?? 0.25)),
      h: Math.max(0.05, Math.min(1, s.h ?? 0.25)),
      rotation: s.rotation ?? 0,
    }));

    let localThumb = thumbnailUploadPreview;
    if (!localThumb) {
      localThumb = generateTemplateThumbnail(slots, 370, templateLayout);
      setThumbnailUploadPreview(localThumb);
    }

    let savedPath = null;
    if (localThumb) {
      const res = await persistThumbnail(localThumb, editingTemplate?.id ?? makeId());
      savedPath = res.savedPath ?? null;
    }

    const previewMeta = {
      layout: templateLayout,
      thumbnailPath: savedPath ?? null,
      thumbnailDataUrl: localThumb ?? null,
      slots: JSON.parse(JSON.stringify(slots)),
    };

    let nextTemplates = templates;
    let templateRef = null;

    if (editingTemplate) {
      templateRef = {
        id: editingTemplate.id,
        name: templateName.trim(),
        previewMeta,
      };

      nextTemplates = templates.map((t) =>
        t.id === editingTemplate.id
          ? { ...t, name: templateName.trim(), slots: slots.length, previewMeta }
          : t
      );

      showToast("Template updated");
    } else {
      const newTpl = {
        id: makeId(),
        name: templateName.trim(),
        slots: slots.length,
        previewMeta,
      };

      templateRef = {
        id: newTpl.id,
        name: newTpl.name,
        previewMeta: newTpl.previewMeta,
      };

      nextTemplates = [newTpl, ...templates];
      showToast("Template created");
    }

    let nextEvents = null;

    if (addTemplateToScreen && currentEvent && templateRef) {
      const ev = JSON.parse(JSON.stringify(currentEvent));
      ev.appliedTemplates = ev.appliedTemplates ?? [];

      if (!ev.appliedTemplates.find((x) => x.id === templateRef.id)) {
        ev.appliedTemplates.push(templateRef);
      }

      nextEvents = events.map((e) => (e.id === ev.id ? ev : e));
    }

    await persistAll({
      nextTemplates,
      nextEvents,
    });

    if (addTemplateToScreen && currentEvent) {
      showToast("Template applied to current event");
    }

    setIsTemplateModalOpen(false);
    setThumbnailUploadPreview(null);
    setSelectionIds([]);
    setAddTemplateToScreen(false);
  };

  // ---------------------------
  // Stripe-like layout & rendering
  // ---------------------------

  // UPDATED: Build a left sidebar + top bar shell to resemble the screenshot.
  // Live Preview & Template Editor blocks are untouched in behavior—only re-positioned.

  // One loading state until everything above has loaded.
  if (!hydrated) return <DashboardSkeleton />;

  return (
    <div ref={dashboardRef} className="photuna-dash photuna-ui">
    <div className={`${BODY_BG} ${BODY_TEXT} h-screen overflow-hidden antialiased`} >
      {/* ===== Shell: Sidebar + Main ===== */}
      <div className="flex h-screen bg-slate-50 dark:bg-slate-950">
        {/* Backdrop while the narrow-window sidebar is open over the page */}
        {sidebarOverlay && (
          <div className="fixed inset-0 z-30 bg-slate-900/20" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
        )}

        {/* --- Left Sidebar ---
            Event-first: Home and Events, then the open event with its parts,
            then the booth machine, then the business, then help and account.
            The outer box holds the space in the layout; the aside can widen
            over the page on narrow windows without moving the content. */}
        <div className={`relative h-screen flex-shrink-0 transition-[width] duration-200 ease-out ${wideWindow && !sidebarCollapsed ? "w-[232px]" : "w-14"}`}>
        <aside className={`absolute inset-y-0 left-0 flex flex-col border-r border-slate-200 bg-white transition-[width] duration-200 ease-out dark:border-slate-800 dark:bg-slate-900 ${navCollapsed ? "w-14" : "w-[232px]"} ${sidebarOverlay ? "z-40 shadow-xl" : "z-10"}`}>
          {/* Brand */}
          <div
            className={`flex flex-shrink-0 items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 ${navCollapsed ? "justify-center px-0" : "px-4"}`}
            // The sidebar runs under an iPad's status bar; the logo row starts below it.
            style={{ height: "calc(4rem + var(--safe-top, 0px))", paddingTop: "var(--safe-top, 0px)" }}
          >
            {navCollapsed ? (
              <button
                type="button"
                onClick={toggleSidebar}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                aria-expanded="false"
                className={`flex h-11 w-11 items-center justify-center rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 ${FOCUS_VISIBLE}`}
              >
                {/* The app icon is a coloured tile, so dark mode swaps to the light tile instead of inverting it. */}
                <img src={process.env.PUBLIC_URL + "/logo512.png"} alt="" className="h-9 w-9 dark:hidden" />
                <img src={process.env.PUBLIC_URL + "/icon-light-512.png"} alt="" className="hidden h-9 w-9 dark:block" />
              </button>
            ) : (
              <>
                <img src={process.env.PUBLIC_URL + "/logo512.png"} alt="" className="h-9 w-9 flex-shrink-0 dark:hidden" />
                <img src={process.env.PUBLIC_URL + "/icon-light-512.png"} alt="" className="hidden h-9 w-9 flex-shrink-0 dark:block" />
              </>
            )}
            <img
              src={process.env.PUBLIC_URL + "/logo-dark.png"}
              alt="Studio Photuna"
              className={`h-8 w-auto min-w-0 dark:brightness-0 dark:invert ${navLabel}`}
            />
            {!navCollapsed && (
              <button
                type="button"
                onClick={toggleSidebar}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                aria-expanded="true"
                className={`ml-auto flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 ${FOCUS_VISIBLE}`}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M11 19l-7-7 7-7M18 19l-7-7 7-7" />
                </svg>
              </button>
            )}
          </div>

          {/* Navigation — choosing an item also closes the overlay sidebar */}
          <nav className={`min-h-0 flex-1 overflow-y-auto py-3 ${navCollapsed ? "px-2" : "px-3"}`} onClick={() => setSidebarOpen(false)} aria-label="Main">
            <div className="space-y-0.5">
              {navItem({ id: "home", label: "Home", icon: NAV_ICONS.home, active: activeMain === "home", onClick: () => setActiveMain("home") })}
              {navItem({ id: "events", label: "Events", icon: NAV_ICONS.events, active: activeMain === "events", onClick: () => setActiveMain("events"), badge: events.length || null })}
            </div>

            {/* The open event and its parts (the rail has nothing to show without one) */}
            {(currentEvent || !navCollapsed) && (
            <div className={navCollapsed ? "mt-2 border-t border-slate-200 pt-2 dark:border-slate-800" : "mt-5"}>
              {currentEvent ? (
                <>
                  <div className={`mb-1 flex h-6 items-center gap-2 px-3 ${navLabel}`}>
                    <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100" title={currentEvent.name || "Untitled event"}>
                      {currentEvent.name || "Untitled event"}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {EVENT_SECTIONS.map((sec) =>
                      navItem({
                        id: `tab-${sec.id.replace(/\s+/g, "-")}`,
                        rawId: true,
                        label: navCollapsed ? `${currentEvent.name || "Event"}: ${sec.label}` : sec.label,
                        icon: sec.icon,
                        active: activeMain === "dashboard" && activeSub === sec.id,
                        onClick: () => { setActiveMain("dashboard"); setActiveSub(sec.id); },
                        nested: true,
                      })
                    )}
                  </div>
                </>
              ) : (
                <div className={`mx-1 rounded-lg border border-dashed border-slate-200 px-3 py-3 dark:border-slate-700 ${navLabel}`}>
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">No event open</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Open one from Events to edit its look, templates and session.</p>
                </div>
              )}
            </div>
            )}

            <div className={navCollapsed ? "mt-2 border-t border-slate-200 pt-2 dark:border-slate-800" : "mt-5"}>
              <div className={`mb-1 flex h-6 items-center px-3 text-xs font-medium text-slate-400 dark:text-slate-500 ${navLabel}`}>Booth</div>
              <div className="space-y-0.5">
                {navItem({ id: "settings", label: "Booth setup", icon: NAV_ICONS.settings, active: activeMain === "settings", onClick: () => setActiveMain("settings") })}
                {navItem({ id: "booths", label: "Remote booths", icon: NAV_ICONS.booths, active: activeMain === "booths", onClick: () => setActiveMain("booths") })}
              </div>
            </div>

            <div className={navCollapsed ? "mt-2 border-t border-slate-200 pt-2 dark:border-slate-800" : "mt-5"}>
              <div className={`mb-1 flex h-6 items-center px-3 text-xs font-medium text-slate-400 dark:text-slate-500 ${navLabel}`}>Business</div>
              <div className="space-y-0.5">
                {navItem({ id: "reports", label: "Reports", icon: NAV_ICONS.reports, active: activeMain === "reports", onClick: () => setActiveMain("reports") })}
                {navItem({ id: "subscription", label: "Billing & gallery", icon: NAV_ICONS.billing, active: activeMain === "subscription", onClick: () => setActiveMain("subscription") })}
              </div>
            </div>
          </nav>

          {/* Footer: help, then who is signed in */}
          <div className={`flex-shrink-0 border-t border-slate-200 py-2 dark:border-slate-800 ${navCollapsed ? "px-2" : "px-3"}`}>
            <div className="space-y-0.5" onClick={() => setSidebarOpen(false)}>
              {navItem({ id: "helpcenter", label: "Help center", icon: NAV_ICONS.help, active: activeMain === "helpcenter", onClick: () => setActiveMain("helpcenter") })}
              {navItem({ id: "tour", label: "Take a tour", icon: NAV_ICONS.tour, active: false, onClick: () => setRunTour(true) })}
            </div>
            <div className={`mt-2 flex items-center gap-1 border-t border-slate-200 pt-2 dark:border-slate-800 ${navCollapsed ? "flex-col" : ""}`}>
              <button
                type="button"
                onClick={() => { setActiveMain("account"); setSidebarOpen(false); }}
                title={navCollapsed ? sidebarDisplayName : "Account"}
                aria-label={navCollapsed ? `Account: ${sidebarDisplayName}` : undefined}
                className={`group flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-1.5 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 ${activeMain === "account" ? "bg-slate-100 dark:bg-slate-800" : ""} ${navCollapsed ? "w-full justify-center px-0" : "px-2"} ${FOCUS_VISIBLE}`}
              >
                <span className="h-7 w-7 flex-shrink-0 overflow-hidden rounded-full bg-slate-200">
                  {profileImage ? (
                    <img src={profileImage} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-xs font-semibold text-white" style={{ background: ACCENT_COLOR }}>
                      {sidebarInitial}
                    </span>
                  )}
                </span>
                <span className={`min-w-0 ${navLabel}`}>
                  <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">{sidebarDisplayName}</span>
                  <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{sidebarEmail}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={handleLogoutClick}
                title="Sign out"
                aria-label="Sign out"
                className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400 ${FOCUS_VISIBLE}`}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d={NAV_ICONS.signout} />
                </svg>
              </button>
            </div>
          </div>
        </aside>
        </div>

        {/* --- Main Content --- */}
        <div className="min-h-0 min-w-0 flex-1 bg-transparent">
          <main className="h-full min-h-0 overflow-y-auto">
                        {/* Forms and reading pages get a measured width; lists, reports and the
                event workspace use the whole screen. */}
            <div className={`mx-auto w-full ${["account", "subscription", "helpcenter", "booths", "settings"].includes(activeMain) ? "max-w-[1240px]" : "max-w-[1600px]"} px-6 pt-6 pb-10 xl:px-8 2xl:px-10`} style={{ paddingTop: "calc(1.5rem + var(--safe-top, 0px))" }}>

              {activeMain === "home" && renderHomeDashboard()}

              {activeMain === "dashboard" && !currentEvent && (
                <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} min-h-[360px] flex items-center justify-center p-10 text-center`}>
                  <div className="max-w-md">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-400">
                      <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 21H5a2 2 0 01-2-2V7a2 2 0 012-2h4l2-2h8a2 2 0 012 2v14a2 2 0 01-2 2z" />
                      </svg>
                    </div>
                    <h3 className="text-base font-semibold text-gray-900">No event selected</h3>
                    <p className="mt-2 text-sm text-gray-500">Go to Events to open or create one.</p>
                    <button
                      type="button"
                      onClick={() => setActiveMain("events")}
                      className="mt-4 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 active:scale-[0.98]"
                    >
                      Go to Events
                    </button>
                  </div>
                </div>
              )}

              {/* Event bar: where you are, and Save / Start always in reach */}
              {activeMain === "dashboard" && currentEvent && (() => {
                const section = EVENT_SECTIONS.find((x) => x.id === activeSub) || EVENT_SECTIONS[0];
                const nTemplates = Array.isArray(currentEvent?.appliedTemplates) ? currentEvent.appliedTemplates.length : 0;
                const nFrames = Array.isArray(currentEvent?.appliedFrames) ? currentEvent.appliedFrames.length : 0;
                const mode = currentEvent?.settings?.appMode ?? appMode ?? DEFAULT_APP_MODE;
                return (
                  <div
                    className="sticky top-0 z-20 -mx-6 -mt-6 mb-6 border-b border-slate-200 bg-slate-50 px-6 pb-4 pt-5 dark:border-slate-800 dark:bg-slate-950 xl:-mx-8 xl:px-8 2xl:-mx-10 2xl:px-10"
                    // Starts at the very top so it also covers an iPad's status bar
                    // when stuck; its text sits below the status bar.
                    style={{ marginTop: "calc(-1.5rem - var(--safe-top, 0px))", paddingTop: "calc(1.25rem + var(--safe-top, 0px))" }}
                  >
                    <div className="flex flex-wrap items-end justify-between gap-4">
                      <div className="min-w-0">
                        <nav className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400" aria-label="Breadcrumb">
                          <button
                            type="button"
                            onClick={() => { setCurrentEvent(null); setActiveMain("events"); }}
                            className="transition-colors hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            Events
                          </button>
                          <span aria-hidden="true">/</span>
                          <span className="max-w-[360px] truncate font-medium text-slate-700 dark:text-slate-300">{currentEvent?.name || "Untitled event"}</span>
                        </nav>
                        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.015em] text-slate-900 dark:text-slate-100">{section.label}</h1>
                        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                          {section.description}
                        </p>
                      </div>
                      <div className="flex flex-shrink-0 flex-wrap items-center gap-3">
                        <span className="hidden text-xs text-slate-500 dark:text-slate-400 2xl:inline">
                          <span className="capitalize">{mode}</span>
                          {" · "}{nTemplates} template{nTemplates !== 1 ? "s" : ""}
                          {" · "}{nFrames} frame{nFrames !== 1 ? "s" : ""}
                          {" · "}{currentEvent?.settings?.numberOfShots ?? numberOfShots ?? "—"} shots
                        </span>
                        <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400" role="status" aria-live="polite">
                          {lastSavedAt
                            ? `${autosaveEnabled ? "Autosaved" : "Saved"} ${lastSavedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                            : autosaveEnabled ? "Autosave on" : "Not saved this session"}
                        </span>
                        <button type="button" onClick={saveCurrentEvent} className={BTN_GHOST}>
                          Save
                        </button>
                        <button
                          id="btn-start-booth"
                          type="button"
                          onClick={async () => {
                            try {
                              const evCopy = JSON.parse(JSON.stringify(currentEvent));

                              const hasTemplates = Array.isArray(evCopy.appliedTemplates) && evCopy.appliedTemplates.length > 0;
                              if (!hasTemplates) {
                                showToast?.("This event has no templates. Create and apply at least one template before starting the booth.");
                                setActiveSub("templates");
                                return;
                              }

                              const mergedEvent = {
                                ...evCopy,
                                settings: { ...(evCopy.settings || {}), ...settingsToSave },
                              };

                              const paymentProblem = paymentSetupProblem({
                                appMode: mergedEvent.settings?.appMode,
                                paymentEnabled: mergedEvent.settings?.business?.paymentEnabled,
                                gateway: mergedEvent.settings?.business?.activeProvider,
                                currency: mergedEvent.settings?.business?.pricing?.currency,
                                cash: !!mergedEvent.settings?.business?.payment?.providers?.cash,
                              });
                              if (paymentProblem) {
                                showToast?.(`Can't start the booth: ${paymentProblem.message}`);
                                setActiveSub("controls");
                                return;
                              }
                              const updatedEvents = events.map((item) =>
                                item.id === mergedEvent.id ? mergedEvent : item
                              );
                              setCurrentEvent(mergedEvent);
                              setEvents(updatedEvents);
                              await native?.setEvents?.(updatedEvents, ctx);
                              await native?.setCurrentEventId?.(mergedEvent.id);
                              if (typeof onStartPhotobooth === "function") {
                                onStartPhotobooth(mergedEvent);
                              }
                            } catch (e) {
                              console.error("Start Photo booth failed:", e);
                            }
                          }}
                          className={BTN_PRIMARY}
                        >
                          <svg className="mr-1.5 h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M8 5v14l11-7z" />
                          </svg>
                          Start booth
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* ===== CONTENT AREA ===== */}

              {/* Account & Billing */}
              {activeMain === "account" && renderAccountBilling()}

              {activeMain === "subscription" && renderAccountBilling({ billingOnly: true })}

              {activeMain === "booths" && (
                <div className="space-y-4">
                  <PageHero
                    title="Remote Booths"
                    description="Monitor and control connected booth devices."
                  />

                  {boothsLoading ? (
                    <div className="px-1 text-sm text-slate-500 dark:text-slate-400">Loading booths…</div>
                  ) : booths.length === 0 ? (
                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} px-8 py-16 text-center`}>
                      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d={NAV_ICONS.booths} />
                        </svg>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">No booths registered yet</div>
                      <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">Start your booth app to register it automatically. Each booth then shows here with its status, version and remote controls.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {booths.map(booth => (
                        <div key={booth.id} className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-5`}>
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="font-semibold text-slate-900">{booth.name}</div>
                              <div className="text-xs text-slate-500 mt-0.5">{booth.platform} · v{booth.app_version}</div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <div className={`w-2 h-2 rounded-full ${booth.is_online ? 'bg-emerald-400' : 'bg-slate-300'}`} />
                              <span className={`text-xs font-medium ${booth.is_online ? 'text-emerald-600' : 'text-slate-400'}`}>
                                {booth.is_online ? 'Online' : 'Offline'}
                              </span>
                            </div>
                          </div>

                          <div className="text-xs text-slate-400 mt-2">
                            Last seen: {booth.last_seen_at
                              ? new Date(booth.last_seen_at).toLocaleString()
                              : 'Never'}
                          </div>

                          {/* Prints left on the booth's printer (booths.media, migration 041) */}
                          {typeof booth.media?.remaining === 'number' && (
                            <div className="text-xs text-slate-500 mt-1">
                              Prints left: <span className="font-semibold text-slate-700 dark:text-slate-200">{booth.media.remaining}</span>
                              {booth.media.initial ? ` of ${booth.media.initial}` : ''}
                              {booth.media.printer ? ` · ${booth.media.printer}` : ''}
                              {booth.media.source === 'counted' ? ' (counted)' : ''}
                            </div>
                          )}

                          {/* Stuck acceptor payment (booths.alert, migration 041) */}
                          {booth.alert?.type === 'payment_stuck' && (
                            <div role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-500/30 dark:bg-amber-500/10">
                              <div className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                                Payment stuck{booth.alert.scope === 'extra_copies' ? ' (extra copies)' : ''}
                              </div>
                              <p className="mt-0.5 text-xs text-amber-800/80 dark:text-amber-200/80">
                                {booth.alert.currency} {Number(booth.alert.inserted || 0).toFixed(2)} of {booth.alert.currency} {Number(booth.alert.amountDue || 0).toFixed(2)} inserted
                                {booth.alert.since ? ` · since ${new Date(booth.alert.since).toLocaleTimeString()}` : ''}. The acceptor may have jammed.
                              </p>
                              {booth.is_online && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm(`Mark this payment on "${booth.name}" as paid? The guest continues without inserting the rest.`)) {
                                      sendCommandToBooth(booth.id, 'mark-paid', { scope: booth.alert.scope });
                                    }
                                  }}
                                  className="mt-2 inline-flex items-center justify-center rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-700"
                                >
                                  Mark as paid
                                </button>
                              )}
                            </div>
                          )}

                          {booth.is_online ? (
                            <div className="flex flex-wrap gap-2 mt-4">
                              <button
                                onClick={() => sendCommandToBooth(booth.id, 'ping')}
                                className={BTN_GHOST}
                                title="Check if the booth is alive and receiving commands"
                              >
                                Ping
                              </button>
                              <button
                                onClick={() => sendCommandToBooth(booth.id, 'restart-booth')}
                                className={BTN_GHOST}
                                title="Restart the booth app on that computer"
                              >
                                Restart
                              </button>
                              <button
                                onClick={() => sendCommandToBooth(booth.id, 'update-event', { event: currentEvent })}
                                disabled={!currentEvent}
                                className={BTN_SECONDARY}
                                title="Push the event you currently have open to this booth"
                              >
                                Push current event
                              </button>
                              <button
                                onClick={() => {
                                  if (window.confirm(`Stop "${booth.name}"? This will close the booth app on that computer.`)) {
                                    sendCommandToBooth(booth.id, 'stop-booth');
                                  }
                                }}
                                className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 shadow-sm transition hover:bg-red-100 active:scale-[0.97]"
                                title="Close the booth app on that computer"
                              >
                                Stop booth
                              </button>
                            </div>
                          ) : (
                            <div className="mt-4">
                              <button
                                onClick={() => {
                                  if (window.confirm(`Remove "${booth.name}" from your booth list?`)) {
                                    deleteBooth(booth.id);
                                  }
                                }}
                                className="text-xs text-red-500 hover:text-red-700 font-medium transition-colors"
                              >
                                Remove offline booth
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeMain === "reports" && (
                <div className="space-y-5">

                  {/* ===== Header ===== */}
                  <PageHero
                    title="Reports"
                    description="Session activity, revenue, and performance metrics."
                  >
                    <select
                      value={reportEventId}
                      onChange={(e) => setReportEventId(e.target.value)}
                      aria-label="Event"
                      className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none transition hover:border-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <option value="all">All events</option>
                      {events.map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.name}</option>
                      ))}
                    </select>
                    <div className="inline-flex h-10 rounded-lg border border-slate-300 bg-white p-0.5 dark:border-slate-600 dark:bg-slate-800" role="radiogroup" aria-label="Date range">
                      {[["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["all", "All time"]].map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={reportRange === id}
                          onClick={() => setReportRange(id)}
                          className={`rounded-md px-3 text-sm transition-colors ${FOCUS_VISIBLE} ${reportRange === id
                            ? "bg-slate-100 font-semibold text-slate-900 dark:bg-slate-700 dark:text-slate-100"
                            : "font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button onClick={exportReportCSV} className={`${BTN_GHOST} h-10 py-0`}>
                      Export CSV
                    </button>
                  </PageHero>

                  {/* ===== Periods: one strip, read left to right ===== */}
                  <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} grid grid-cols-2 lg:grid-cols-4 divide-slate-100 dark:divide-slate-800 lg:divide-x`}>
                    {[
                      { label: "Today", sessions: reportSessionsToday, revenue: reportRevenueToday },
                      { label: "This week", sessions: reportSessionsThisWeek, revenue: reportRevenueThisWeek },
                      { label: "This month", sessions: reportSessionsThisMonth, revenue: reportRevenueThisMonth },
                      { label: { today: "Today (range)", "7d": "Last 7 days", "30d": "Last 30 days" }[reportRange] || "All time", sessions: reportSessions.length, revenue: reportGross },
                    ].map(({ label, sessions, revenue }) => (
                      <div key={label} className="p-5">
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
                        <div className="mt-2 flex items-baseline gap-1.5">
                          <span className="text-2xl font-semibold tabular-nums tracking-[-0.01em] text-slate-900 dark:text-slate-100">{sessions}</span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">sessions</span>
                        </div>
                        <div className="mt-1 text-sm font-medium tabular-nums text-slate-700 dark:text-slate-300">
                          {fmtAmt(revenue, reportCurrency)} <span className="font-normal text-slate-500 dark:text-slate-400">revenue</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* ===== Session details: one sheet instead of nine boxes ===== */}
                  <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} p-5`}>
                    <div className={SECTION_TITLE}>Session details</div>
                    <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 xl:grid-cols-5">
                      {[
                        { label: "Total photos", value: reportPhotos.toLocaleString() },
                        { label: "Completion rate", value: `${reportConversionRate}%`, tone: reportConversionRate >= 80 ? "bg-emerald-500" : reportConversionRate >= 50 ? "bg-amber-500" : "bg-red-500" },
                        { label: "Avg sessions / event", value: reportAvgSessionsPerEvent },
                        { label: "Avg photos / session", value: reportAvgPhotosPerSession },
                        { label: "Peak hour", value: `${peakHour}:00` },
                        { label: "Rental sessions", value: reportRentalSessions, sub: "no revenue" },
                        { label: "Business sessions", value: reportBusinessSessions, sub: "with payment" },
                        { label: "Offline sessions", value: reportOfflineCount, sub: "saved locally" },
                        { label: "Avg duration", value: reportAvgDurationMin != null ? `${reportAvgDurationMin} min` : "—", sub: "per session" },
                      ].map(({ label, value, sub, tone }) => (
                        <div key={label} className="min-w-0">
                          <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                          <dd className="mt-1 flex items-center gap-2 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {tone && <span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden="true" />}
                            {value}
                          </dd>
                          {sub && <dd className="text-xs text-slate-400 dark:text-slate-500">{sub}</dd>}
                        </div>
                      ))}
                    </dl>
                  </div>

                  {/* Revenue detail row (non-zero values only) */}
                  {(reportTotalAdditionalPrints > 0 || reportTotalTaxCollected > 0 || reportTotalAdditionalFee > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[
                        { label: "Additional prints sold", value: reportTotalAdditionalPrints.toString(), sub: "extra prints" },
                        { label: "Add-on revenue", value: fmtAmt(reportTotalAdditionalFee, reportCurrency), sub: "from extra prints" },
                        { label: "Tax collected", value: fmtAmt(reportTotalTaxCollected, reportCurrency), sub: "total tax" },
                      ].map(({ label, value, sub }) => (
                        <div key={label} className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
                          <div className="mt-1.5 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">{value}</div>
                          <div className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{sub}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Tone usage + Provider breakdown */}
                  {(Object.keys(reportToneUsage).length > 0 || Object.keys(reportProviderBreakdown).length > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {Object.keys(reportToneUsage).length > 0 && (
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-slate-800 mb-3">Tone / Filter Usage</div>
                          <div className="space-y-2">
                            {Object.entries(reportToneUsage).sort((a,b) => b[1]-a[1]).slice(0,6).map(([tone, count]) => {
                              const maxVal = Math.max(...Object.values(reportToneUsage));
                              return (
                                <div key={tone}>
                                  <div className="flex items-center justify-between text-xs mb-0.5">
                                    <span className="text-slate-700 capitalize font-medium">{tone}</span>
                                    <span className="text-slate-500 tabular-nums">{count}×</span>
                                  </div>
                                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                                    <div className="h-full bg-blue-500 rounded-full" style={{ width: `${(count/maxVal)*100}%` }} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {Object.keys(reportProviderBreakdown).length > 0 && (
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-slate-800 mb-3">Payment Provider Breakdown</div>
                          <div className="space-y-2">
                            {Object.entries(reportProviderBreakdown).sort((a,b) => b[1]-a[1]).map(([prov, count]) => {
                              const maxVal = Math.max(...Object.values(reportProviderBreakdown));
                              return (
                                <div key={prov}>
                                  <div className="flex items-center justify-between text-xs mb-0.5">
                                    <span className="text-slate-700 capitalize font-medium">{prov}</span>
                                    <span className="text-slate-500 tabular-nums">{count} sessions</span>
                                  </div>
                                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                                    <div className="h-full bg-blue-500 rounded-full" style={{ width: `${(count/maxVal)*100}%` }} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ===== Where guests stop: abandoned sessions by the last step reached ===== */}
                  {(() => {
                    const abandoned = reportSessions.filter((x) => x?.completed === false);
                    const withStep = abandoned.filter((x) => x?.lastStep);
                    const counts = {};
                    withStep.forEach((x) => {
                      const k = ["RETAKE", "PHOTO_RETAKE"].includes(x.lastStep) ? "PHOTO" : x.lastStep;
                      counts[k] = (counts[k] || 0) + 1;
                    });
                    const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
                    const paidUnfinished = abandoned.filter((x) => x?.paidUnfinished).length;
                    const max = rows.length ? rows[0][1] : 1;
                    return (
                      <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} p-5`}>
                        <div className={SECTION_TITLE}>Where guests stop</div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {abandoned.length} of {reportSessions.length} sessions in this view were not finished.
                          {abandoned.length > withStep.length && (abandoned.length - withStep.length === 1
                            ? " 1 was recorded before this report existed, so its step is unknown."
                            : ` ${abandoned.length - withStep.length} were recorded before this report existed, so their step is unknown.`)}
                        </p>
                        {paidUnfinished > 0 && (
                          <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                            {paidUnfinished === 1 ? "1 guest" : `${paidUnfinished} guests`} paid but didn't finish their session. Check whether a refund or a free session is due.
                          </p>
                        )}
                        {rows.length === 0 ? (
                          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">No unfinished sessions with a recorded step yet.</p>
                        ) : (
                          <ul className="mt-4 space-y-2.5">
                            {rows.map(([step, n]) => (
                              <li key={step} className="grid grid-cols-[140px,minmax(0,1fr),40px] items-center gap-3 text-sm">
                                <span className="truncate text-slate-700 dark:text-slate-300">{GUEST_STEP_LABELS[step] || step}</span>
                                <span className="h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                                  <span className="block h-2 rounded-full bg-blue-600" style={{ width: `${Math.max(4, (n / max) * 100)}%` }} />
                                </span>
                                <span className="text-right tabular-nums text-slate-700 dark:text-slate-300">{n}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })()}

                  {/* ===== 30-Day Trend — Sessions & Revenue LineChart ===== */}
                  <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-5`}>
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-800">30-Day Trend</div>
                        <div className="text-xs text-slate-400 mt-0.5">Daily sessions and revenue</div>
                      </div>
                    </div>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={reportDailyTrend} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                          <CartesianGrid vertical={false} stroke="rgba(148,163,184,0.18)" />
                          <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} interval={4} />
                          <YAxis yAxisId="sessions" tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} />
                          <YAxis yAxisId="revenue" orientation="right" tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} tickFormatter={(v) => fmtAmt(v, reportCurrency)} />
                          <Tooltip
                            contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", boxShadow: "0 4px 12px rgba(0,0,0,0.08)", fontSize: 13 }}
                            formatter={(value, name) => [name === "revenue" ? fmtAmt(value, reportCurrency) : value, name === "revenue" ? "Revenue" : "Sessions"]}
                          />
                          <Legend verticalAlign="top" height={30} iconType="circle" wrapperStyle={{ fontSize: 12, color: "#64748b" }} />
                          <Line yAxisId="sessions" type="monotone" dataKey="sessions" stroke="#2563eb" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: "#2563eb", strokeWidth: 0 }} name="Sessions" />
                          <Line yAxisId="revenue" type="monotone" dataKey="revenue" stroke="#94a3b8" strokeWidth={1.5} dot={false} strokeDasharray="4 3" activeDot={{ r: 4, fill: "#94a3b8", strokeWidth: 0 }} name="Revenue" />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* ===== Two-column: Sessions per Hour + Day of Week ===== */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

                    {/* Sessions per hour BarChart */}
                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-5`}>
                      <div className="text-sm font-semibold text-slate-800 mb-1">Sessions by Hour</div>
                      <div className="text-xs text-slate-400 mb-4">Distribution across 24 hours</div>
                      <div className="h-48">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={reportSessionsPerHour.map((v, i) => ({ hour: `${i}`, sessions: v }))} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                            <XAxis dataKey="hour" tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} interval={2} />
                            <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={false} allowDecimals={false} />
                            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 13 }} formatter={(v) => [v, "Sessions"]} labelFormatter={(h) => `${h}:00`} />
                            <Bar dataKey="sessions" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={20} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Day-of-week BarChart */}
                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-5`}>
                      <div className="text-sm font-semibold text-slate-800 mb-1">Sessions by Day of Week</div>
                      <div className="text-xs text-slate-400 mb-4">Which days are busiest</div>
                      <div className="h-48">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={reportDayOfWeekData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                            <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
                            <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} allowDecimals={false} />
                            <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 13 }} formatter={(v) => [v, "Sessions"]} />
                            <Bar dataKey="sessions" fill="#8b5cf6" radius={[4, 4, 0, 0]} maxBarSize={36} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  {/* ===== 12-Week Trend BarChart ===== */}
                  <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-5`}>
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-800">Weekly Trend</div>
                        <div className="text-xs text-slate-400 mt-0.5">Sessions per week — last 12 weeks</div>
                      </div>
                    </div>
                    <div className="h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={reportWeeklyTrend} margin={{ top: 0, right: 10, left: -20, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                          <XAxis dataKey="week" tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
                          <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} allowDecimals={false} />
                          <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 13 }} formatter={(v) => [v, "Sessions"]} />
                          <Bar dataKey="sessions" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={28} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* ===== Template Usage ===== */}
                  {reportTemplateUsage.length > 0 && (
                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-5`}>
                      <div className="text-sm font-semibold text-slate-800 mb-1">Top Templates</div>
                      <div className="text-xs text-slate-400 mb-4">Most-used templates across selected events, all time (not limited by the date range)</div>
                      <div className="space-y-2.5">
                        {reportTemplateUsage.map(([name, count], i) => (
                          <div key={name} className="flex items-center gap-3">
                            <div className="w-5 text-xs text-slate-400 text-right font-medium">{i + 1}</div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-sm text-slate-700 font-medium truncate">{name}</span>
                                <span className="text-xs text-slate-500 font-medium tabular-nums ml-2">{count} uses</span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all duration-500"
                                  style={{
                                    width: `${(count / reportMaxTplUsage) * 100}%`,
                                    background: `linear-gradient(90deg, #2563eb, #3b82f6)`,
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ===== Event Breakdown Table ===== */}
                  {reportEventBreakdown.length > 0 && (
                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} overflow-hidden`}>
                      <div className="px-5 py-4 border-b border-slate-100">
                        <div className="text-sm font-semibold text-slate-800">Event Breakdown</div>
                        <div className="text-xs text-slate-400 mt-0.5">Per-event performance metrics</div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="bg-slate-50/80">
                              <th className="text-left px-5 py-3 text-[11px] font-semibold text-slate-500">Event</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Mode</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Sessions</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Completed</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Photos</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Revenue</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Tax</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Extra Prints</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Rate</th>
                              <th className="text-right px-4 py-3 text-[11px] font-semibold text-slate-500">Avg Photos</th>
                              <th className="text-right px-5 py-3 text-[11px] font-semibold text-slate-500">Avg Duration</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {reportEventBreakdown.map((ev) => (
                              <tr key={ev.id} className="hover:bg-slate-50/60 transition-colors">
                                <td className="px-5 py-3">
                                  <div className="font-medium text-slate-800 truncate max-w-[160px]">{ev.name}</div>
                                  <div className="text-[11px] text-slate-400 mt-0.5">{ev.date}</div>
                                </td>
                                <td className="text-right px-4 py-3">
                                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${ev.mode === "rental" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700"}`}>
                                    {ev.mode}
                                  </span>
                                </td>
                                <td className="text-right px-4 py-3 font-medium tabular-nums text-slate-700">{ev.sessions}</td>
                                <td className="text-right px-4 py-3 tabular-nums text-slate-600">{ev.completed}</td>
                                <td className="text-right px-4 py-3 tabular-nums text-slate-600">{ev.photos.toLocaleString()}</td>
                                <td className="text-right px-4 py-3 font-medium tabular-nums text-blue-600">{ev.mode === "rental" ? <span className="text-slate-400">—</span> : fmtAmt(ev.revenue, ev.currency)}</td>
                                <td className="text-right px-4 py-3 tabular-nums text-slate-500">{ev.mode === "rental" ? <span className="text-slate-300">—</span> : ev.taxCollected > 0 ? fmtAmt(ev.taxCollected, ev.currency) : <span className="text-slate-300">—</span>}</td>
                                <td className="text-right px-4 py-3 tabular-nums text-slate-500">{ev.mode === "rental" ? <span className="text-slate-300">—</span> : ev.additionalPrints > 0 ? ev.additionalPrints : <span className="text-slate-300">—</span>}</td>
                                <td className="text-right px-4 py-3">
                                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${ev.rate >= 80 ? "bg-emerald-50 text-emerald-700" :
                                      ev.rate >= 50 ? "bg-amber-50 text-amber-700" :
                                        "bg-red-50 text-red-600"
                                    }`}>
                                    {ev.rate}%
                                  </span>
                                </td>
                                <td className="text-right px-4 py-3 tabular-nums text-slate-600">{ev.avgPhotos}</td>
                                <td className="text-right px-5 py-3 tabular-nums text-slate-500">{ev.avgDurationMin}</td>
                              </tr>
                            ))}
                          </tbody>
                          {reportEventBreakdown.length > 1 && (
                            <tfoot>
                              <tr className="bg-slate-50/80 border-t border-slate-200">
                                <td className="px-5 py-3 font-semibold text-slate-700">Total</td>
                                <td className="px-4 py-3" />
                                <td className="text-right px-4 py-3 font-semibold tabular-nums text-slate-800">{reportSessions.length}</td>
                                <td className="text-right px-4 py-3 font-semibold tabular-nums text-slate-700">{reportTotalCompleted}</td>
                                <td className="text-right px-4 py-3 font-semibold tabular-nums text-slate-700">{reportPhotos.toLocaleString()}</td>
                                <td className="text-right px-4 py-3 font-semibold tabular-nums text-blue-600">{fmtAmt(reportGross, reportCurrency)}</td>
                                <td className="text-right px-4 py-3 font-semibold tabular-nums text-slate-600">{reportTotalTaxCollected > 0 ? fmtAmt(reportTotalTaxCollected, reportCurrency) : "—"}</td>
                                <td className="text-right px-4 py-3 font-semibold tabular-nums text-slate-600">{reportTotalAdditionalPrints > 0 ? reportTotalAdditionalPrints : "—"}</td>
                                <td className="text-right px-4 py-3">
                                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${reportConversionRate >= 80 ? "bg-emerald-50 text-emerald-700" :
                                      reportConversionRate >= 50 ? "bg-amber-50 text-amber-700" :
                                        "bg-red-50 text-red-600"
                                    }`}>
                                    {reportConversionRate}%
                                  </span>
                                </td>
                                <td className="text-right px-4 py-3 font-semibold tabular-nums text-slate-700">{reportAvgPhotosPerSession}</td>
                                <td className="text-right px-5 py-3 font-semibold tabular-nums text-slate-600">{reportAvgDurationMin != null ? `${reportAvgDurationMin} min` : "—"}</td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    </div>
                  )}

                </div>
              )}

              {activeMain === "settings" && (
                <div className="space-y-5">
                  {/* ================= Header ================= */}
                  {/* Same blue hero as the other top-level sections. The actions
                      stay in the header so Save is reachable from any tab. */}
                  <PageHero
                    title="Booth Settings"
                    description="Camera, printing, storage and system setup for this booth."
                  >
                    <button
                      type="button"
                      onClick={saveSettings}
                      className={BTN_PRIMARY}
                    >
                      Save settings
                    </button>
                  </PageHero>

                  {/* ================= Quick status ================= */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                      <div className={SECTION_TITLE}>
                        Camera
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
                        <span className={`h-2 w-2 rounded-full ${cameraOnline ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
                        {cameraOnline ? "Ready" : "Needs attention"}
                      </div>
                      <div className="mt-1 text-xs text-gray-500">
                        {cameraStatusText || "Camera status unknown"}
                      </div>
                    </div>

                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                      <div className={SECTION_TITLE}>
                        Printer
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
                        <span className={`h-2 w-2 rounded-full ${printerOnline ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
                        {printerOnline ? "Ready" : "Needs attention"}
                      </div>
                      <div className="mt-1 text-xs text-gray-500">
                        {printerStatusText || "Printer status unknown"}
                      </div>
                    </div>

                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                      <div className={SECTION_TITLE}>
                        Storage
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
                        <span className={`h-2 w-2 rounded-full ${getEffectiveStoragePath() ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
                        {getEffectiveStoragePath() ? "Configured" : "Missing"}
                      </div>
                      <div className="mt-1 text-xs text-gray-500">
                        {storageStatusText || "No storage folder selected"}
                      </div>
                    </div>

                    <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                      <div className={SECTION_TITLE}>
                        Updates
                      </div>
                      <div className="mt-2 text-lg font-semibold text-gray-900">
                        {updateState === "downloading"
                          ? `${updatePercent}%`
                          : updateState === "ready"
                            ? "Ready"
                            : updateState === "checking"
                              ? "Checking"
                              : "Idle"}
                      </div>
                      <div className="mt-1 text-xs text-gray-500">
                        {updateStatusText || "No update check yet"}
                      </div>
                    </div>
                  </div>

                  {/* ================= Settings Tabs ================= */}
                  <div className="overflow-x-auto">
                    <div className="flex min-w-max border-b border-slate-200 dark:border-slate-800">
                      {[
                        { id: "camera", label: "Camera" },
                        { id: "printing", label: "Printing" },
                        { id: "storage", label: "Storage" },
                        { id: "integrations", label: "Integrations" },
                        { id: "general", label: "General" },
                        { id: "logs", label: "Audit & Logs" },
                        { id: "system", label: "System" },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveSettingsTab(tab.id)}
                          className={tabClass(activeSettingsTab === tab.id)}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* ================= Active tab content ================= */}
                  <div className="space-y-4">
                    {activeSettingsTab === "camera" && (
                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        <div className={`xl:col-span-2 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-slate-100">
                                <span>Camera setup</span>
                                <span className={`inline-block h-2.5 w-2.5 rounded-full ${cameraOnline ? "bg-green-500" : "bg-red-500"}`} />
                              </div>
                              <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                                Select the active camera and configure capture behavior.
                              </div>
                            </div>

                            <button
                              onClick={refreshCameras}
                              disabled={cameraLoading}
                              className={`${BTN_GHOST} text-sm px-4 py-2`}
                            >
                              {cameraLoading ? (<>
                                <svg className="mr-2 inline h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                                </svg>
                                Refreshing...
                              </>) : "Refresh cameras"}
                            </button>
                          </div>

                          {cameraError && (
                            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                              {cameraError}
                            </div>
                          )}

                          <div className="mt-2">
                            {(usbCamera.available || cameraSource === "usb") && (
                              <SettingRow
                                label="Photo source"
                                description="USB camera (beta) takes full-resolution photos from a camera connected by USB and shows guests its live view. A webcam, if connected, is only a backup."
                              >
                                <SettingSegmented
                                  label="Photo source"
                                  value={cameraSource}
                                  onChange={setCameraSource}
                                  options={[
                                    { value: "webcam", short: "Webcam", label: "Webcam" },
                                    { value: "usb", short: "USB camera (beta)", label: "USB camera (beta)" },
                                  ]}
                                />
                              </SettingRow>
                            )}

                            {(usbCamera.available || cameraSource === "usb") && (
                              <SettingRow
                                label="Help improve camera support"
                                description="Sends us the make and model of the camera you connect, and whether it took a photo and showed live view. It tells us which cameras are proven to work. No photos, guests or event details are ever included."
                              >
                                <SettingToggle
                                  label="Help improve camera support"
                                  checked={shareCameraModel}
                                  onChange={setShareCameraModel}
                                />
                              </SettingRow>
                            )}

                            {cameraSource === "usb" && (
                              <div className="my-3 rounded-lg border border-gray-200 dark:border-slate-700 p-3">
                                <div className="flex items-center justify-between gap-3">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-slate-100">
                                      <span className={`inline-block h-2.5 w-2.5 rounded-full ${usbCamera.connected ? "bg-green-500" : "bg-red-500"}`} />
                                      <span className="truncate">
                                        {usbCamera.connected ? (usbCamera.model || "Camera connected") : "USB camera not connected"}
                                      </span>
                                    </div>
                                    <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                                      {usbCamera.connected
                                        ? (usbCamera.batteryPercent != null ? `Battery ${usbCamera.batteryPercent}%` : "Ready")
                                        : "Connect the camera by USB, turn it on, then press Connect."}
                                    </div>
                                  </div>
                                  <button
                                    onClick={() => refreshUsbCamera({ connect: true })}
                                    disabled={usbCameraBusy || !usbCamera.available}
                                    className={`${BTN_GHOST} text-sm px-4 py-2 shrink-0`}
                                  >
                                    {usbCameraBusy ? "Checking..." : usbCamera.connected ? "Reconnect" : "Connect"}
                                  </button>
                                </div>

                                {usbCamera.connected && usbCamera.batteryPercent != null && usbCamera.batteryPercent <= 20 && (
                                  <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                                    Camera battery is low ({usbCamera.batteryPercent}%). Charge it or connect USB power before the event.
                                  </div>
                                )}

                                {usbCamera.available && !usbCamera.connected && (
                                  <ul className="mt-3 list-disc pl-5 space-y-1 text-xs text-gray-500 dark:text-slate-400">
                                    {USB_CAMERA_SETUP_TIPS
                                      .filter((tip) => String(usbCamera.backend || "").includes(tip.brand))
                                      .map((tip) => (
                                        <li key={tip.brand}>{tip.text}</li>
                                      ))}
                                  </ul>
                                )}

                                {usbCamera.checked && !usbCamera.available && (
                                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                    USB camera support is not included in this version, so the booth will use the webcam.
                                  </div>
                                )}

                                {usbCameraMessage && (
                                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                    {usbCameraMessage}
                                  </div>
                                )}

                                {usbCamera.connected && usbCameraSettings && (
                                  <div className="mt-2">
                                    {USB_CAMERA_SETTING_ROWS.map(({ key, label, description }) => {
                                      const setting = usbCameraSettings[key];
                                      if (!setting?.allowed?.length) return null;
                                      return (
                                        <SettingRow key={key} label={label} description={description} htmlFor={`set-usb-camera-${key}`}>
                                          <SettingSelect
                                            id={`set-usb-camera-${key}`}
                                            value={setting.current}
                                            onChange={(value) => changeUsbCameraSetting(key, value)}
                                          >
                                            {setting.allowed.map((value) => (
                                              <option key={value} value={value}>{value}</option>
                                            ))}
                                          </SettingSelect>
                                        </SettingRow>
                                      );
                                    })}
                                    {/* Every setting offering only its current value means the camera
                                        is in an automatic mode and picks exposure itself. */}
                                    {Object.values(usbCameraSettings).length > 0 &&
                                      Object.values(usbCameraSettings).every((setting) => (setting?.allowed?.length ?? 0) <= 1) && (
                                      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                        The camera is choosing these itself, so they can&apos;t be changed from here. Set its mode dial to M (manual) — or Av / Tv to change only aperture or shutter speed — then press Reconnect.
                                      </div>
                                    )}
                                    <div className="text-xs text-gray-500 dark:text-slate-400 mt-2">
                                      Applied to the camera straight away. Save settings to keep them — they are set again whenever the camera connects.
                                    </div>
                                  </div>
                                )}

                                {usbCamera.connected && (
                                  <div className="mt-4 border-t border-gray-100 dark:border-slate-700 pt-3">
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="min-w-0">
                                        <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Test photo</div>
                                        <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                                          Takes a real photo to check focus and exposure. It is not added to any event.
                                        </div>
                                      </div>
                                      <button
                                        onClick={takeUsbTestShot}
                                        disabled={usbTestShot.busy || usbCameraBusy}
                                        className={`${BTN_GHOST} text-sm px-4 py-2 shrink-0`}
                                      >
                                        {usbTestShot.busy ? "Taking photo..." : "Take test photo"}
                                      </button>
                                    </div>
                                    {usbTestShot.error && (
                                      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                        {usbTestShot.error}
                                      </div>
                                    )}
                                    {usbTestShot.dataUrl && (
                                      <div className="mt-3">
                                        <img
                                          src={usbTestShot.dataUrl}
                                          alt="Test photo from the USB camera"
                                          className="w-full max-h-72 object-contain rounded-lg bg-black"
                                        />
                                        <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">{usbTestShot.info}</div>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {usbShotSummary?.total > 0 && (
                                  <div className="mt-4 border-t border-gray-100 dark:border-slate-700 pt-3 text-xs text-gray-600 dark:text-slate-400">
                                    <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Recent booth photos</div>
                                    <div className="mt-1">
                                      Last {usbShotSummary.total}: {usbShotSummary.fromCamera} from the camera
                                      {usbShotSummary.fromLiveView > 0 && ` · ${usbShotSummary.fromLiveView} from its live view`}
                                      {usbShotSummary.fromWebcam > 0 && ` · ${usbShotSummary.fromWebcam} from the webcam`}
                                    </div>
                                    {usbShotSummary.fromCamera < usbShotSummary.total && usbShotSummary.lastFailure && (
                                      <div className="mt-1 text-amber-700 dark:text-amber-400">
                                        Last missed shot
                                        {usbShotSummary.lastFailure.at ? ` (${new Date(usbShotSummary.lastFailure.at).toLocaleString()})` : ""}
                                        : {usbCameraErrorText(usbShotSummary.lastFailure)}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Device list is dynamic and names are long — stays a select. */}
                            <SettingRow
                              label={cameraSource === "usb" ? "Backup webcam" : "Camera device"}
                              description={cameraSource === "usb"
                                ? "Optional. Used only when the USB camera's live view or a shot is unavailable."
                                : "Which connected camera the booth captures from."}
                              htmlFor="set-camera-device"
                            >
                              <SettingSelect
                                id="set-camera-device"
                                value={asSelectValue(selectedCameraId)}
                                onChange={setSelectedCameraId}
                              >
                                {!cameraList.length && <option value="">{native ? "No cameras found" : "Open desktop app to access cameras"}</option>}
                                {cameraList.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label || c.id}
                                  </option>
                                ))}
                              </SettingSelect>
                            </SettingRow>

                            {cameraSource !== "usb" && (<>
                            <SettingRow
                              label="Resolution"
                              description={
                                cameraMaxWidth
                                  ? `This camera tops out at ${cameraMaxWidth} × ${cameraMaxHeight}. Higher options are greyed out.`
                                  : "Higher resolutions look better but capture more slowly."
                              }
                              htmlFor="set-camera-resolution"
                            >
                              {CAMERA_RESOLUTION_OPTIONS.length <= 4 ? (
                                <SettingSegmented
                                  label="Resolution"
                                  value={cameraResolution}
                                  onChange={setCameraResolution}
                                  // A resolution the hardware cannot reach is marked
                                  // unavailable here rather than silently downgraded
                                  // by getUserMedia at capture time.
                                  options={CAMERA_RESOLUTION_OPTIONS.map((opt) =>
                                    isResolutionSupported(opt)
                                      ? opt
                                      : { ...opt, disabled: true, disabledHint: `This camera cannot capture ${opt.short}` }
                                  )}
                                />
                              ) : (
                                <SettingSelect
                                  id="set-camera-resolution"
                                  value={cameraResolution}
                                  onChange={setCameraResolution}
                                >
                                  {CAMERA_RESOLUTION_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                  ))}
                                </SettingSelect>
                              )}
                            </SettingRow>

                            <SettingRow
                              label="Facing mode"
                              description="Only used when no camera device is selected above."
                              htmlFor="set-camera-facing"
                            >
                              {CAMERA_FACING_OPTIONS.length <= 4 ? (
                                <SettingSegmented
                                  label="Facing mode"
                                  value={facingMode}
                                  onChange={setFacingMode}
                                  options={CAMERA_FACING_OPTIONS}
                                />
                              ) : (
                                <SettingSelect
                                  id="set-camera-facing"
                                  value={facingMode}
                                  onChange={setFacingMode}
                                >
                                  {CAMERA_FACING_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                  ))}
                                </SettingSelect>
                              )}
                            </SettingRow>

                            {/* Requested vs measured. getUserMedia treats width and
                                height as `ideal`, so a camera that cannot manage the
                                chosen size returns the nearest it can with no error —
                                showing only the request would keep claiming a
                                resolution the hardware never delivered. */}
                            <SettingRow
                              label="Output size"
                              description={
                                actualCameraWidth && (actualCameraWidth !== cameraWidth || actualCameraHeight !== cameraHeight)
                                  ? `Requested ${cameraWidth} × ${cameraHeight} — the camera opened at a different size.`
                                  : "What the camera will actually capture at."
                              }
                            >
                              {actualCameraWidth ? (
                                <div className="flex items-center gap-2">
                                  <SettingReadout>{actualCameraWidth} × {actualCameraHeight}</SettingReadout>
                                  {(actualCameraWidth !== cameraWidth || actualCameraHeight !== cameraHeight) && (
                                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
                                      Downgraded
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <SettingReadout>{cameraWidth} × {cameraHeight}</SettingReadout>
                              )}
                            </SettingRow>

                            </>)}

                            <SettingRow
                              label="Mirror camera preview"
                              description={cameraSource === "usb"
                                ? "Mirrors the live preview guests see. USB camera photos are never mirrored."
                                : "Shows guests a mirrored image, which feels more natural."}
                            >
                              <SettingToggle
                                label="Mirror camera preview"
                                checked={mirrorCamera}
                                onChange={setMirrorCamera}
                              />
                            </SettingRow>

                            <SettingRow
                              label="Enable flash"
                              description="Brightens the screen at the moment of capture."
                            >
                              <SettingToggle
                                label="Enable flash"
                                checked={flashEnabled}
                                onChange={setFlashEnabled}
                              />
                            </SettingRow>

                            <SettingRow
                              label="Play sound before capture"
                              description="Audible countdown cue so guests know when to pose."
                            >
                              <SettingToggle
                                label="Play sound before capture"
                                checked={soundEnabled}
                                onChange={setSoundEnabled}
                              />
                            </SettingRow>
                          </div>
                        </div>

                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-slate-100">
                            <span>Camera status</span>
                            <span className={`inline-block h-2.5 w-2.5 rounded-full ${cameraOnline ? "bg-green-500" : "bg-red-500"}`} />
                          </div>
                          <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                            Current active device and capture preferences.
                          </div>

                          <div className="mt-4 space-y-3">
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-gray-500 dark:text-slate-400">Connection</span>
                              <span className={cameraOnline ? "text-green-600 font-medium" : "text-red-600 font-medium"}>
                                {cameraOnline ? "Ready" : "Unavailable"}
                              </span>
                            </div>

                            <div className="text-xs text-gray-500 dark:text-slate-400">
                              {cameraStatusText}
                            </div>

                            <div className="pt-2 border-t border-gray-100 space-y-2 text-xs text-gray-600 dark:text-slate-400">
                              <div className="flex justify-between gap-3">
                                <span>Selected camera</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right truncate">
                                  {cameraList.find((c) => c.id === selectedCameraId)?.label || selectedCameraId || "—"}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Resolution preset</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right">
                                  {cameraResolution || "—"}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Facing mode</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right capitalize">
                                  {facingMode || "—"}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Output size</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right">
                                  {cameraWidth} × {cameraHeight}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Mirror</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right">
                                  {mirrorCamera ? "Enabled" : "Disabled"}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Detected cameras</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right">
                                  {cameraList.length}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {activeSettingsTab === "printing" && (
                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        <div className={`xl:col-span-2 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-slate-100">
                                <span>Printer setup</span>
                                <span className={`inline-block h-2.5 w-2.5 rounded-full ${printerOnline ? "bg-green-500" : "bg-red-500"}`} />
                              </div>
                              <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                                Configure the printer, paper size, output quality, and print behavior.
                              </div>
                            </div>

                            <button
                              onClick={refreshPrinters}
                              disabled={printerLoading}
                              className={`${BTN_GHOST} text-sm px-4 py-2`}
                            >
                              {printerLoading ? (<>
                                <svg className="mr-2 inline h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                                </svg>
                                Refreshing...
                              </>) : "Refresh printers"}
                            </button>
                          </div>

                          {printerError && (
                            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                              {printerError}
                            </div>
                          )}

                          {isIpadApp && (
                            <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-700">
                              Printing on iPad uses AirPrint. Your printer must be on the same Wi-Fi network. The iOS printer picker appears automatically when a session finishes.
                            </div>
                          )}

                          <div className="mt-2">
                            {/* Printer list is dynamic — stays a select. */}
                            <SettingRow label="Printer" description="Which installed printer receives booth prints." htmlFor="set-printer">
                              <SettingSelect id="set-printer" value={selectedPrinter} onChange={setSelectedPrinter}>
                                {!printers.length && <option value="">{native ? "No printers found" : "Open desktop app to manage printers"}</option>}
                                {printers.map((p) => (
                                  <option key={p.name} value={p.name}>{p.displayName || p.name}</option>
                                ))}
                              </SettingSelect>
                            </SettingRow>

                            <SettingRow label="Use printer system defaults" description="Let the printer driver decide. Turning this on disables the options below.">
                              <SettingToggle label="Use printer system defaults" checked={usePrinterDefaults} onChange={setUsePrinterDefaults} />
                            </SettingRow>

                            <SettingRow label="Paper size" description={usePrinterDefaults ? (printerSystemLayout || "Using the printer's system default.") : "Media size prints are laid out for."} htmlFor="set-paper" disabled={usePrinterDefaults}>
                              <SettingSelect id="set-paper" value={usePrinterDefaults ? "" : paperSize} disabled={usePrinterDefaults} onChange={setPaperSize}>
                                {usePrinterDefaults ? (
                                  <option value="">{printerSystemLayout || "System default"}</option>
                                ) : (
                                  paperSizeOptions.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}{opt.source === "app" ? " (Custom)" : ""}</option>
                                  ))
                                )}
                              </SettingSelect>
                            </SettingRow>

                            <SettingRow label="Orientation" description="Portrait suits strips; landscape suits wide prints." htmlFor="set-orientation" disabled={usePrinterDefaults}>
                              {PRINT_ORIENTATION_OPTIONS.length <= 4 ? (
                                <SettingSegmented label="Orientation" value={printOrientation} onChange={setPrintOrientation} options={PRINT_ORIENTATION_OPTIONS} disabled={usePrinterDefaults} />
                              ) : (
                                <SettingSelect id="set-orientation" value={printOrientation} disabled={usePrinterDefaults} onChange={setPrintOrientation}>
                                  {PRINT_ORIENTATION_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>{opt.label}</option>))}
                                </SettingSelect>
                              )}
                            </SettingRow>

                            <SettingRow label="Copies" description="Prints produced per session." htmlFor="set-copies" disabled={usePrinterDefaults}>
                              <SettingNumber id="set-copies" min={1} max={20} value={printCopies} disabled={usePrinterDefaults} onChange={(v) => setPrintCopies(clamp(v, 1, 20, 1))} />
                            </SettingRow>

                            <SettingRow label="Color mode" description="Grayscale saves ribbon on monochrome layouts." htmlFor="set-color" disabled={usePrinterDefaults}>
                              {PRINT_COLOR_OPTIONS.length <= 4 ? (
                                <SettingSegmented label="Color mode" value={printColorMode} onChange={setPrintColorMode} options={PRINT_COLOR_OPTIONS} disabled={usePrinterDefaults} />
                              ) : (
                                <SettingSelect id="set-color" value={printColorMode} disabled={usePrinterDefaults} onChange={setPrintColorMode}>
                                  {PRINT_COLOR_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>{opt.label}</option>))}
                                </SettingSelect>
                              )}
                            </SettingRow>

                            <SettingRow label="Print quality" description="Higher quality prints more slowly." htmlFor="set-quality" disabled={usePrinterDefaults}>
                              {PRINT_QUALITY_OPTIONS.length <= 4 ? (
                                <SettingSegmented label="Print quality" value={printQuality} onChange={setPrintQuality} options={PRINT_QUALITY_OPTIONS} disabled={usePrinterDefaults} />
                              ) : (
                                <SettingSelect id="set-quality" value={printQuality} disabled={usePrinterDefaults} onChange={setPrintQuality}>
                                  {PRINT_QUALITY_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>{opt.label}</option>))}
                                </SettingSelect>
                              )}
                            </SettingRow>

                            <SettingRow label="Print DPI" description="Dots per inch sent to the printer. 300 suits most dye-sub media." htmlFor="set-dpi" disabled={usePrinterDefaults}>
                              <SettingNumber id="set-dpi" min={72} max={1200} value={printDpi} disabled={usePrinterDefaults} onChange={(v) => setPrintDpi(clamp(v, 72, 1200, 300))} suffix="dpi" />
                            </SettingRow>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center gap-3">
                            <button
                              onClick={checkPrinterHealth}
                              disabled={!selectedPrinter || printerLoading}
                              className={`${BTN_GHOST} text-sm px-4 py-2`}
                            >
                              Check status
                            </button>
                            <button
                              onClick={testPrint}
                              disabled={!selectedPrinter}
                              className={`${BTN_PRIMARY} text-sm px-4 py-2`}
                            >
                              Test print
                            </button>
                          </div>
                        </div>

                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-slate-100">
                            <span>Printer status</span>
                            <span className={`inline-block h-2.5 w-2.5 rounded-full ${printerOnline ? "bg-green-500" : "bg-red-500"}`} />
                          </div>
                          <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                            Quick health summary for the selected printer.
                          </div>

                          <div className="mt-4 space-y-3">
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-gray-500 dark:text-slate-400">Connection</span>
                              <span className={printerOnline ? "text-green-600 font-medium" : "text-red-600 font-medium"}>
                                {printerOnline ? "Online" : "Offline"}
                              </span>
                            </div>

                            <div className="text-xs text-gray-500 dark:text-slate-400">
                              {printerStatusText}
                            </div>

                            <div className="pt-2 border-t border-gray-100 space-y-2 text-xs text-gray-600 dark:text-slate-400">
                              <div className="flex justify-between gap-3">
                                <span>Selected printer</span>
                                <span className="text-gray-900 dark:text-slate-100 truncate text-right">
                                  {selectedPrinter || "—"}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Driver orientation</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right">
                                  {printerCapabilities?.orientation || "—"}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Current layout</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right">
                                  {paperSize || "—"}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Color</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right capitalize">
                                  {printColorMode}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Quality</span>
                                <span className="text-gray-900 dark:text-slate-100 text-right capitalize">
                                  {printQuality}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Auto-Cut Detection — DNP + HiTi */}
                        <div className={`xl:col-span-3 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-medium text-gray-900 dark:text-slate-100">Auto-Cut Detection</span>
                                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">DNP · HiTi</span>
                              </div>
                              <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                                Scans your Windows print queue for DNP and HiTi photo printers and reads their current cut-mode settings.
                                For 2×6 strip output, auto-cut must be enabled in the printer driver.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={handleCutScan}
                              disabled={cutScanning}
                              className={`${BTN_PRIMARY} flex-shrink-0 text-xs px-4 py-2`}
                            >
                              {cutScanning ? "Scanning…" : "Scan Printers"}
                            </button>
                          </div>

                          {cutScanError && (
                            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                              {cutScanError}
                            </div>
                          )}

                          {cutScanned && !cutScanError && cutPrinters.length === 0 && (
                            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 space-y-2">
                              <p className="font-semibold">No supported printer detected.</p>
                              <p>Checks for DNP and HiTi by name and model (DS620, DS820, DS-RX1, DS40, DS80, DP-S, P520L, P720L, etc.).</p>
                              {cutAllPrinters.length > 0 && (
                                <div className="mt-2 pt-2 border-t border-amber-200">
                                  <p className="font-semibold text-amber-800 mb-1">Printers found in Windows ({cutAllPrinters.length}):</p>
                                  <ul className="space-y-0.5">
                                    {cutAllPrinters.map((p, i) => (
                                      <li key={i} className="text-amber-900 font-medium">{p.name}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {cutAllPrinters.length === 0 && (
                                <p>No printers found in Windows at all — check that the driver is installed.</p>
                              )}
                            </div>
                          )}

                          {cutPrinters.length > 0 && (
                            <div className="mt-4 space-y-3">
                              {cutPrinters.map((printer) => (
                                <div key={printer.name} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 p-4">
                                  <div className="flex items-center justify-between gap-3 flex-wrap">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <p className="text-sm font-semibold text-slate-900">{printer.name}</p>
                                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${printer.brand === "HiTi" ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"}`}>{printer.brand}</span>
                                      </div>
                                      {printer.driver && <p className="text-xs text-slate-400 mt-0.5 truncate">{printer.driver}</p>}
                                    </div>
                                    {printer.hasStripProfile ? (
                                      <div className="flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700 flex-shrink-0">
                                        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                                        {printer.stripProfileName} · Ready
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={cutCreating === printer.name}
                                        onClick={() => handleCreateStripProfile(printer.name)}
                                        className="flex-shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition disabled:opacity-50"
                                      >
                                        {cutCreating === printer.name ? "Creating…" : "Create STRIP profile"}
                                      </button>
                                    )}
                                  </div>

                                  {printer.hasStripProfile ? (
                                    <div className="mt-3 space-y-2">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                          <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                                          Strip routing active
                                        </span>
                                        {cutModeApplied[printer.name] ? (
                                          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-700">
                                            <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                                            2inch cut: Enable
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-medium text-amber-700">
                                            <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                            2inch cut: setup needed
                                          </span>
                                        )}
                                      </div>
                                      {cutNeedsSave[printer.name] && !cutModeApplied[printer.name] && (
                                        <div className="mt-2 rounded-lg border border-orange-200 bg-orange-50 p-3 space-y-2">
                                          <p className="text-xs font-semibold text-orange-800">One-time setup — Printing Preferences has opened</p>
                                          <ol className="text-xs text-orange-700 list-decimal list-inside space-y-1">
                                            <li>In the window that opened, find <strong>2inch cut</strong> and set it to <strong>Enable</strong></li>
                                            <li>Click <strong>OK</strong> to save</li>
                                            <li>Click the button below — Photuna will remember this for all future STRIP profiles</li>
                                          </ol>
                                          <div className="flex gap-2 pt-1">
                                            <button
                                              onClick={() => handleSaveStripDevmode(printer.name, printer.stripProfileName)}
                                              className="inline-flex items-center gap-1.5 rounded-md bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-700"
                                            >
                                              <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                                              I set 2inch cut — Save Setting
                                            </button>
                                            <button
                                              onClick={() => window.api?.openPrinterPrefs
                                                ? window.api.openPrinterPrefs(printer.stripProfileName)
                                                : safeInvoke("printer:openPrinterPrefs", { printerName: printer.stripProfileName })}
                                              className="inline-flex items-center gap-1.5 rounded-md border border-orange-300 px-3 py-1.5 text-xs font-medium text-orange-700 hover:bg-orange-100"
                                            >
                                              Reopen Printing Preferences
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                      {!cutNeedsSave[printer.name] && !cutModeApplied[printer.name] && (
                                        <p className="text-xs text-slate-500 mt-1">
                                          Delete <strong>{printer.stripProfileName}</strong> from Windows Printers and recreate it here to apply 2inch cut automatically.
                                        </p>
                                      )}
                                    </div>
                                  ) : (
                                    <p className="mt-2 text-xs text-slate-500">
                                      No STRIP profile yet. Click <strong>Create STRIP profile</strong> — Photuna will add <strong>{printer.stripProfileName}</strong> to Windows and automatically configure 2inch cut.
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {activeSettingsTab === "printing" && (
                      <PrintsLeftSettings ui={{ CardHeading, cardClass }} />
                    )}

                    {activeSettingsTab === "storage" && (
                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        <div className={`xl:col-span-2 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Storage setup</div>
                              <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                                {isIpadApp
                                  ? "On iPad, photos are kept inside the app. There is no folder to choose."
                                  : "Choose where photos are stored and manage automatic cleanup."}
                              </div>
                            </div>

                            {!isIpadApp && (
                              <button
                                onClick={selectStoragePath}
                                className={`${BTN_PRIMARY} text-sm px-4 py-2`}
                              >
                                Choose folder
                              </button>
                            )}
                          </div>

                          <div className="mt-2">
                            <SettingRow label="Storage path" description={storagePath || "No folder selected yet."}>
                              <SettingReadout>{storagePath ? "Set" : "—"}</SettingReadout>
                            </SettingRow>

                            <SettingRow label="Auto cleanup" description="Delete captured sessions older than this. Frees disk space between events." htmlFor="set-cleanup">
                              <SettingSegmented
                                label="Auto cleanup"
                                value={autoDeleteDays}
                                onChange={(v) => setAutoDeleteDays(Number(v))}
                                options={[
                                  { value: 0, short: "Never", label: "Never" },
                                  { value: 7, short: "7d", label: "7 days" },
                                  { value: 14, short: "14d", label: "14 days" },
                                  { value: 30, short: "30d", label: "30 days" },
                                  { value: 60, short: "60d", label: "60 days" },
                                ]}
                              />
                            </SettingRow>

                            <SettingRow label="Run cleanup now" description="Applies the rule above immediately.">
                              <button
                                onClick={typeof runStorageCleanup === "function" ? runStorageCleanup : undefined}
                                disabled={typeof runStorageCleanup !== "function" || !storagePath}
                                className={`${BTN_GHOST} text-sm px-4 py-2`}
                              >
                                Run cleanup
                              </button>
                            </SettingRow>
                          </div>
                        </div>

                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Storage status</div>
                          <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                            Summary of the current save location and cleanup behavior.
                          </div>

                          <div className="mt-4 space-y-3">
                            <div className="flex justify-between gap-3 text-sm">
                              <span className="text-gray-500 dark:text-slate-400">Save location</span>
                              <span className="text-gray-900 dark:text-slate-100 text-right truncate">
                                {storagePath || "Not configured"}
                              </span>
                            </div>

                            <div className="pt-2 border-t border-gray-100 space-y-2 text-xs text-gray-600 dark:text-slate-400">
                              <div className="flex justify-between gap-3">
                                <span>Auto cleanup</span>
                                <span className="text-gray-900 dark:text-slate-100">
                                  {Number(autoDeleteDays) === 0 ? "Disabled" : `${autoDeleteDays} days`}
                                </span>
                              </div>

                              <div className="flex justify-between gap-3">
                                <span>Folder selected</span>
                                <span className="text-gray-900 dark:text-slate-100">
                                  {storagePath ? "Yes" : "No"}
                                </span>
                              </div>

                              {typeof storageStatusText !== "undefined" && (
                                <div className="pt-2 border-t border-gray-100">
                                  <div className="text-xs text-gray-500 dark:text-slate-400">{storageStatusText}</div>
                                </div>
                              )}

                              {typeof storageInfo !== "undefined" && storageInfo && (
                                <div className="space-y-2 pt-2 border-t border-gray-100">
                                  {"writable" in storageInfo && (
                                    <div className="flex justify-between gap-3">
                                      <span>Writable</span>
                                      <span className="text-gray-900 dark:text-slate-100">
                                        {storageInfo.writable ? "Yes" : "No"}
                                      </span>
                                    </div>
                                  )}

                                  {"freeSpace" in storageInfo && (
                                    <div className="flex justify-between gap-3">
                                      <span>Free space</span>
                                      <span className="text-gray-900 dark:text-slate-100">{storageInfo.freeSpace}</span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                    )}

                    {activeSettingsTab === "integrations" && (
                      <>
                        <WebhooksSettings ui={{ CardHeading, SettingRow, SettingToggle, SettingSegmented, cardClass }} />
                        <CashAcceptorSettings ui={{ CardHeading, SettingRow, SettingToggle, cardClass }} currency={currency} />
                      </>
                    )}

                    {activeSettingsTab === "general" && (
                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        {/* Theme + dashboard alerts. Moved here from Account
                            Central: they configure the app, not the account. */}
                        {renderAppearanceAlerts()}

                        {/* Booth Identity */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Booth identity</div>
                          <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                            Name and location information displayed on receipts and sessions.
                          </div>

                          <div className="mt-4 grid grid-cols-1 gap-3">
                            <label className="block text-xs text-gray-700 dark:text-slate-300">
                              Booth name
                              <input
                                type="text"
                                value={boothIdentityName}
                                onChange={(e) => setBoothIdentityName(e.target.value)}
                                placeholder="e.g. Wedding Photo Booth #1"
                                maxLength={100}
                                className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} px-3 py-2 mt-1 w-full`}
                              />
                            </label>

                            <label className="block text-xs text-gray-700 dark:text-slate-300">
                              Operator name
                              <input
                                type="text"
                                value={operatorName}
                                onChange={(e) => setOperatorName(e.target.value)}
                                placeholder="e.g. Santos Photography"
                                maxLength={100}
                                className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} px-3 py-2 mt-1 w-full`}
                              />
                            </label>

                            <label className="block text-xs text-gray-700 dark:text-slate-300">
                              Location / venue
                              <input
                                type="text"
                                value={boothLocation}
                                onChange={(e) => setBoothLocation(e.target.value)}
                                placeholder="e.g. Grand Ballroom, Hilton Manila"
                                maxLength={200}
                                className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} px-3 py-2 mt-1 w-full`}
                              />
                            </label>
                          </div>
                        </div>

                        {/* Note: Session behavior (countdown, shots, retakes) is configured per-event in Dashboard > Controls */}

                        {/* Idle & display */}
                        <div className={`xl:col-span-2 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Idle & display</div>
                          <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                            Configure screen dimming and kiosk display behavior.
                          </div>

                          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                            <SettingRow label="Dim screen when idle" description="Saves the display between guests.">
                              <SettingToggle label="Dim screen when idle" checked={dimWhenIdle} onChange={setDimWhenIdle} />
                            </SettingRow>

                            <SettingRow label="Idle timeout" description="How long with no activity before the screen dims." htmlFor="set-idle" disabled={!dimWhenIdle}>
                              <SettingNumber id="set-idle" min={5} max={3600} value={idleTimeout} disabled={!dimWhenIdle} onChange={(v) => setIdleTimeout(Number(v) || 60)} suffix="sec" />
                            </SettingRow>

                            <label className="block text-xs text-gray-700 dark:text-slate-300">
                              Language
                              <select
                                value={language}
                                onChange={(e) => setLanguage(e.target.value)}
                                className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} px-3 py-2 mt-1 w-full`}
                              >
                                <option value="en">English</option>
                                <option value="fil">Filipino</option>
                              </select>
                            </label>

                          </div>
                        </div>

                        {/* Summary panel */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Current configuration</div>
                          <div className="mt-3 grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2 text-xs text-gray-600 dark:text-slate-400">
                            <div className="flex justify-between gap-2 md:col-span-1">
                              <span className="text-gray-500 dark:text-slate-400">Booth name</span>
                              <span className="text-gray-900 dark:text-slate-100 truncate">{boothIdentityName || "—"}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Operator</span>
                              <span className="text-gray-900 dark:text-slate-100 truncate">{operatorName || "—"}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Location</span>
                              <span className="text-gray-900 dark:text-slate-100 truncate">{boothLocation || "—"}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Countdown</span>
                              <span className="text-gray-900 dark:text-slate-100">{countdown}s</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Shots</span>
                              <span className="text-gray-900 dark:text-slate-100">{numberOfShots}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Retakes</span>
                              <span className="text-gray-900 dark:text-slate-100">{retakeLimit === 0 ? "Unlimited" : retakeLimit}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Consent screen</span>
                              <span className="text-gray-900 dark:text-slate-100">{consentEnabled ? "On" : "Off"}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Storage choice</span>
                              <span className="text-gray-900 dark:text-slate-100">{storageChoiceEnabled ? "Guest selects" : "Auto (gallery)"}</span>
                            </div>
                            {operatorStorageEnabled && (
                              <div className="flex justify-between gap-2">
                                <span className="text-gray-500 dark:text-slate-400">Operator storage</span>
                                <span className="text-gray-900 dark:text-slate-100 truncate max-w-[120px]">{operatorStorageLabel || "Configured"}</span>
                              </div>
                            )}
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Idle dimming</span>
                              <span className="text-gray-900 dark:text-slate-100">{dimWhenIdle ? `${idleTimeout}s` : "Off"}</span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-gray-500 dark:text-slate-400">Language</span>
                              <span className="text-gray-900 dark:text-slate-100">{language === "fil" ? "Filipino" : "English"}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {activeSettingsTab === "logs" && (
                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        <div className={`xl:col-span-2 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div>
                            <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Audit & logs</div>
                            <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                              Export diagnostic logs for troubleshooting and maintenance.
                            </div>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center gap-3">
                            <button
                              onClick={exportLogs}
                              className={`${BTN_PRIMARY} text-sm px-4 py-2`}
                            >
                              Export audit logs
                            </button>
                            <button
                              onClick={typeof clearLogs === "function" ? clearLogs : undefined}
                              disabled={typeof clearLogs !== "function"}
                              className={`${BTN_GHOST} text-sm px-4 py-2`}
                            >
                              Clear logs
                            </button>
                          </div>
                        </div>

                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="text-sm font-medium text-gray-900 dark:text-slate-100">Log status</div>
                          <div className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                            Recent export and maintenance activity.
                          </div>

                          <div className="mt-4 space-y-3">
                            {typeof logsStatusText !== "undefined" && (
                              <div className="text-xs text-gray-500 dark:text-slate-400">
                                {logsStatusText}
                              </div>
                            )}

                            <div className="pt-2 border-t border-gray-100 space-y-2 text-xs text-gray-600 dark:text-slate-400">
                              <div className="flex justify-between gap-3">
                                <span>Export available</span>
                                <span className="text-gray-900 dark:text-slate-100">Yes</span>
                              </div>

                              {typeof lastExportedLogPath !== "undefined" && (
                                <div className="flex justify-between gap-3">
                                  <span>Last exported file</span>
                                  <span className="text-gray-900 dark:text-slate-100 text-right truncate">
                                    {lastExportedLogPath || "None yet"}
                                  </span>
                                </div>
                              )}

                              {typeof logsLoading !== "undefined" && (
                                <div className="flex justify-between gap-3">
                                  <span>Status</span>
                                  <span className="text-gray-900 dark:text-slate-100">
                                    {logsLoading ? "Working..." : "Idle"}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {activeSettingsTab === "system" && (
                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        <div className={`xl:col-span-2 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div>
                            <div className="text-sm font-medium text-gray-900">Startup & recovery</div>
                            <div className="text-xs text-gray-500 mt-1">
                              Control launch behavior, automatic recovery, and maintenance tools.
                            </div>
                          </div>

                          <div className="mt-2">
                            <SettingRow label="Launch on system startup" description="Brings the booth back up on its own after a restart or power cut.">
                              <SettingToggle label="Launch on system startup" checked={launchOnStartup} onChange={toggleLaunchOnStartup} />
                            </SettingRow>

                            <SettingRow label="Auto-restart on crash" description="Relaunches automatically if the app stops responding.">
                              <SettingToggle label="Auto-restart on crash" checked={autoRestart} onChange={setAutoRestart} />
                            </SettingRow>

                            {typeof autoUpdateEnabled !== "undefined" && typeof setAutoUpdateEnabled === "function" && (
                              <SettingRow label="Enable automatic updates" description="Downloads new versions in the background and installs them on quit.">
                                <SettingToggle
                                  label="Enable automatic updates"
                                  checked={autoUpdateEnabled}
                                  onChange={(next) => { setAutoUpdateEnabled(next); safeInvoke("app:setAutoUpdate", next); }}
                                />
                              </SettingRow>
                            )}

                            <div className="flex flex-wrap items-center gap-3 pt-2">
                              <button
                                onClick={checkForUpdates}
                                disabled={updateState === "checking" || updateState === "downloading"}
                                className={`${BTN_GHOST} text-sm px-4 py-2`}
                              >
                                {updateState === "checking" ? "Checking..." : "Check for updates"}
                              </button>
                              {updateState === "available" && (
                                <button
                                  onClick={downloadUpdate}
                                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 transition"
                                >
                                  Download update
                                </button>
                              )}
                              {updateState === "downloading" && (
                                <span className="text-sm text-blue-600 font-medium">Downloading {updatePercent}%</span>
                              )}
                              {(updateState === "ready" || updateState === "downloaded") && (
                                <button
                                  onClick={installUpdate}
                                  className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 transition"
                                >
                                  Install & restart
                                </button>
                              )}
                              <button
                                onClick={clearCache}
                                className={`${BTN_GHOST} text-sm px-4 py-2`}
                              >
                                Clear cache
                              </button>
                            </div>
                          </div>
                        </div>
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-4`}>
                          <div className="text-sm font-medium text-gray-900">System status</div>
                          <div className="text-xs text-gray-500 mt-1">
                            Current startup, recovery, and maintenance preferences.
                          </div>

                          <div className="mt-4 space-y-3">
                            <div className="flex justify-between gap-3 text-sm">
                              <span className="text-gray-500">Launch on startup</span>
                              <span className="text-gray-900">
                                {launchOnStartup ? "Enabled" : "Disabled"}
                              </span>
                            </div>

                            <div className="flex justify-between gap-3 text-sm">
                              <span className="text-gray-500">Auto-restart</span>
                              <span className="text-gray-900">
                                {autoRestart ? "Enabled" : "Disabled"}
                              </span>
                            </div>

                            <div className="pt-2 border-t border-gray-100 space-y-2 text-xs text-gray-600">
                              {typeof autoUpdateEnabled !== "undefined" && (
                                <div className="flex justify-between gap-3">
                                  <span>Auto update</span>
                                  <span className="text-gray-900">
                                    {autoUpdateEnabled ? "Enabled" : "Disabled"}
                                  </span>
                                </div>
                              )}

                              {typeof updateStatusText !== "undefined" && (
                                <div className="pt-2 border-t border-gray-100">
                                  <div className="text-xs text-gray-500">{updateStatusText}</div>
                                </div>
                              )}

                              {typeof cacheStatusText !== "undefined" && (
                                <div className="text-xs text-gray-500">{cacheStatusText}</div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Full width at the bottom: health is a live readout,
                            not a setting, so it follows the controls above. */}
                        <div className="xl:col-span-3">
                          {renderSystemHealth()}
                        </div>

                        {/* Rare and destructive, so it lives last and asks first. */}
                        <div className={`xl:col-span-3 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
                          <div>
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Reset booth settings</div>
                            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              {confirmResetSettings
                                ? "This clears the storage folder, booth name and location, and returns camera, printing and system options to their defaults. It saves straight away."
                                : "Return camera, printing, storage and system options to their defaults. Events, templates and sessions are not touched."}
                            </div>
                          </div>
                          {confirmResetSettings ? (
                            <div className="flex flex-shrink-0 items-center gap-2">
                              <button type="button" onClick={() => setConfirmResetSettings(false)} className={BTN_GHOST}>Cancel</button>
                              <button
                                type="button"
                                onClick={async () => { setConfirmResetSettings(false); await resetSettingsToDefault(); }}
                                className={`inline-flex items-center justify-center rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700 ${FOCUS_VISIBLE}`}
                              >
                                Reset and save
                              </button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => setConfirmResetSettings(true)} className={`${BTN_GHOST} flex-shrink-0 text-red-600 dark:text-red-400`}>
                              Reset defaults…
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeMain === "helpcenter" && (
                <div className="space-y-6">
                  <PageHero
                    title="Help Center"
                    description="Setup walkthroughs, fixes for the problems that stop a booth, and what to check before an event."
                  />

                  {/* Step-by-step Setup Guide — collapsible */}
                  <div className={cardClass}>
                    <button
                      type="button"
                      onClick={() => setSetupGuideOpen((v) => !v)}
                      className="w-full flex items-center justify-between text-left"
                    >
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Setup Guide for New Operators</h3>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Follow these steps in order to get your photobooth ready for its first event.</p>
                      </div>
                      <svg className={`w-5 h-5 text-slate-400 dark:text-slate-500 transition-transform ${setupGuideOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>

                    {setupGuideOpen && <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-0">
                      {[
                        {
                          step: 1,
                          title: "Configure your camera",
                          where: "Settings > Camera",
                          instructions: [
                            "Click the Camera tab in Settings.",
                            "Select your camera device from the dropdown (DSLR, webcam, or USB capture card).",
                            "Choose a resolution (1080p recommended for most printers).",
                            "Enable 'Mirror camera' if you want a selfie-style preview.",
                            "Click 'Save settings' at the bottom of the page.",
                          ],
                          action: () => { setActiveMain("settings"); setActiveSettingsTab("camera"); },
                        },
                        {
                          step: 2,
                          title: "Set up your printer",
                          where: "Settings > Printing",
                          instructions: [
                            "Go to the Printing tab in Settings.",
                            "Make sure your printer driver is installed and the printer is turned on.",
                            "Select the printer from the dropdown list.",
                            "Set paper size (4x6 is standard for photo booths).",
                            "Click 'Test print' to verify alignment before going live.",
                            "Click 'Save settings'.",
                          ],
                          action: () => { setActiveMain("settings"); setActiveSettingsTab("printing"); },
                        },
                        {
                          step: 3,
                          title: "Choose a storage folder",
                          where: "Settings > Storage",
                          instructions: [
                            "Go to the Storage tab in Settings.",
                            "Click 'Choose folder' and select where photos will be saved.",
                            "Set auto-cleanup days (e.g., 14 days) to avoid filling your disk.",
                            "Click 'Save settings'.",
                          ],
                          action: () => { setActiveMain("settings"); setActiveSettingsTab("storage"); },
                        },
                        {
                          step: 4,
                          title: "Create your first event",
                          where: "Events page",
                          instructions: [
                            "Go to the Events page from the sidebar.",
                            "Click 'New Event' and enter the event name, date, and location.",
                            "The event will be created with default settings that you can customize.",
                          ],
                          action: () => { setActiveMain("events"); },
                        },
                        {
                          step: 5,
                          title: "Set up branding",
                          where: "Dashboard > Branding",
                          instructions: [
                            "Open your event, then go to the Dashboard > Branding tab.",
                            "Upload your logo or set a booth name and tagline.",
                            "Add a background image, video, or select 'Live Camera' for a mirror effect.",
                            "Customize colors, fonts, and button styles to match your brand.",
                            "Check the Live Preview beside the settings to see how it looks.",
                          ],
                          action: currentEvent ? () => { setActiveMain("dashboard"); setActiveSub("branding"); } : null,
                        },
                        {
                          step: 6,
                          title: "Create a template",
                          where: "Dashboard > Templates",
                          instructions: [
                            "Open your event, then go to Dashboard > Templates.",
                            "Click 'New Template' to open the editor.",
                            "Drag and resize photo slots on the 4x6 canvas.",
                            "Save the template and apply it to your event.",
                          ],
                          action: currentEvent ? () => { setActiveMain("dashboard"); setActiveSub("templates"); } : null,
                        },
                        {
                          step: 7,
                          title: "Configure session controls",
                          where: "Dashboard > Controls",
                          instructions: [
                            "Open your event, then go to Dashboard > Controls.",
                            "Set countdown timer, number of shots per session, and retake limits.",
                            "Choose 'Rental' mode (free use) or 'Business' mode (paid per session).",
                            "For rental events, optionally set a rental timer and session usage limit.",
                          ],
                          action: currentEvent ? () => { setActiveMain("dashboard"); setActiveSub("controls"); } : null,
                        },
                        {
                          step: 8,
                          title: "Run a test session",
                          where: "Events page > Start Booth",
                          instructions: [
                            "Go to the Events page and select your event.",
                            "Click 'Start Booth' to launch the photobooth flow.",
                            "Walk through the full flow: welcome > template > photo > print.",
                            "Verify that photos capture correctly, print looks good, and the booth returns to welcome.",
                            "Press Esc to exit booth mode and return to the admin dashboard.",
                          ],
                          action: null,
                        },
                      ].map(({ step, title, where, instructions, action }) => (
                        <div key={step} className="flex gap-4 py-4 border-b border-slate-100 dark:border-slate-700 last:border-0">
                          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center text-sm font-bold">
                            {step}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</span>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">{where}</span>
                            </div>
                            <ol className="mt-2 space-y-1">
                              {instructions.map((inst, i) => (
                                <li key={i} className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed flex gap-2">
                                  <span className="text-slate-300 flex-shrink-0">{i + 1}.</span>
                                  <span>{inst}</span>
                                </li>
                              ))}
                            </ol>
                            {action && (
                              <button
                                type="button"
                                onClick={action}
                                className="mt-2 text-xs font-semibold text-blue-600 hover:underline"
                              >
                                Go to {where} &rarr;
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>}
                  </div>

                  {/* Quick Start Guides */}
                  <div className={cardClass}>
                    <div className="flex items-center justify-between mb-5">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Quick Start Guides</h3>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Step-by-step walkthroughs for common tasks.</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {[
                        {
                          icon: "M13 10V3L4 14h7v7l9-11h-7z",
                          title: "Getting Started",
                          desc: "Create your first event, set up branding, configure camera and printer, and run a test session.",
                          action: openGettingStartedGuide,
                          actionLabel: "Read guide",
                          color: "text-blue-600",
                          bg: "bg-blue-50",
                        },
                        {
                          icon: "M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm0 8a1 1 0 011-1h6a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1v-2zm8 0a1 1 0 011-1h6a1 1 0 011 1v2a1 1 0 01-1 1h-6a1 1 0 01-1-1v-2z",
                          title: "Template Editor",
                          desc: "Drag, resize, rotate, and align photo slots on the print canvas to create custom layouts.",
                          action: openTemplateEditorGuide,
                          actionLabel: "Open editor",
                          color: "text-blue-600",
                          bg: "bg-blue-50",
                        },
                        {
                          icon: "M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z",
                          title: "Payments & payouts",
                          desc: "Enable payment collection per event, choose the methods and cash mode, and set session pricing.",
                          action: openPaymentsGuide,
                          actionLabel: "Configure",
                          color: "text-emerald-600",
                          bg: "bg-emerald-50",
                        },
                      ].map(({ icon, title, desc, action, actionLabel, color, bg }) => (
                        <div key={title} className={`${smallCardClass} flex flex-col justify-between`}>
                          <div>
                            <div className="flex items-center gap-2.5 mb-2">
                              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                                <svg className="w-4 h-4 text-slate-600 dark:text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={icon} />
                                </svg>
                              </div>
                              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{desc}</p>
                          </div>
                          <button
                            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline underline-offset-2"
                            onClick={action}
                          >
                            {actionLabel} <span aria-hidden="true">&rarr;</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Common Tasks */}
                  <div className={cardClass}>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">Common Tasks</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {[
                        { q: "How do I set up my camera?", a: "Go to Settings > Camera, select your device, choose resolution, and click Save settings." },
                        { q: "How do I connect a printer?", a: "Go to Settings > Printing, select a printer from the list, set paper size and quality, then Save settings." },
                        { q: "Where are photos stored?", a: "Go to Settings > Storage, choose a folder, and set auto-cleanup days. Photos are saved per event and session." },
                        { q: "How do I change the booth background?", a: "Open an event > Dashboard > Branding > Background Media. Upload an image/video or select Live Camera." },
                        { q: "How do I upgrade my plan?", a: "Open Billing & Gallery from the left navigator, choose a plan, and complete payment with your configured provider. Your plan activates after verification." },
                        { q: "How does idle dimming work?", a: "Go to Settings > General, enable idle dimming, and set the timeout. The booth screen dims after inactivity." },
                      ].map(({ q, a }) => (
                        <div key={q} className="rounded-lg border border-slate-100 dark:border-slate-700 bg-slate-50/60 p-3">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{q}</div>
                          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{a}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Keyboard Shortcuts & Tips */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className={cardClass}>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">Keyboard Shortcuts</h3>
                      <div className="space-y-2">
                        {[
                          { keys: "Ctrl + R", desc: "Refresh the app" },
                          { keys: "Ctrl + Shift + I", desc: "Open developer tools" },
                          { keys: "Esc", desc: "Leave the booth (asks for your password) / close dialogs" },
                          { keys: "Hold top-left 3 s", desc: "Leave the booth on a touch screen (asks for your password)" },
                          { keys: "Space", desc: "Trigger shutter during session" },
                        ].map(({ keys, desc }) => (
                          <div key={keys} className="flex items-center justify-between text-xs">
                            <span className="text-slate-500 dark:text-slate-400">{desc}</span>
                            <kbd className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-400">{keys}</kbd>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className={cardClass}>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">Tips</h3>
                      <div className="space-y-2.5">
                        {[
                          "Always save settings before starting a booth session.",
                          "Run a test print to verify layout and alignment before events.",
                          "Use the yearly plan to save PHP 10,200 compared to monthly billing.",
                          "Set auto-cleanup to avoid running out of disk space during events.",
                          "Use the live camera background for an engaging welcome screen.",
                        ].map((tip) => (
                          <div key={tip} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                            <svg className="w-3.5 h-3.5 flex-shrink-0 text-blue-400 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>{tip}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* ── Troubleshooting ──────────────────────────────────────
                      Ordered by what stops a booth soonest, not by feature area.
                      An operator opening this is usually mid-event with guests
                      waiting, so each entry leads with the fix. */}
                  <div className={cardClass}>
                    <CardHeading
                      title="If something stops working"
                      description="The checks that resolve most problems, in the order worth trying."
                    />
                    <div className="mt-4 space-y-3">
                      {[
                        {
                          problem: "The booth won't start",
                          cause: "The event has no template applied.",
                          fix: "Open the event → Templates → Library, and apply at least one. A booth cannot run without a layout to compose into, so this is blocked deliberately.",
                        },
                        {
                          problem: "No camera / black preview",
                          cause: "The saved camera is not the one connected, or Windows has not granted access.",
                          fix: "Settings → Camera. If the list shows generic names like “Camera 1” instead of your device's real name, Windows has not granted camera permission yet — allow it, then reselect the device. Also check the cable is in the same USB port it was set up on.",
                        },
                        {
                          problem: "Photos look lower quality than the resolution set",
                          cause: "The camera cannot reach the resolution requested.",
                          fix: "Settings → Camera shows the measured Output size with a Downgraded flag when the camera returns something smaller than asked for. Resolutions the camera cannot reach are greyed out once it is selected.",
                        },
                        {
                          problem: "Nothing prints, no error shown",
                          cause: "Wrong printer selected, or paper/ribbon out.",
                          fix: "Settings → Printing → Test print. If that works and the booth still does not print, the event may be set to a delivery that skips printing — check Session → Photo Storage.",
                        },
                        {
                          problem: "Prints come out the wrong size",
                          cause: "Paper size is overriding what the media actually is.",
                          fix: "Settings → Printing, turn on Use printer system defaults. The driver usually knows the loaded media better than a manual choice does.",
                        },
                        {
                          problem: "Guests cannot open their gallery",
                          cause: "The booth was offline when the session finished.",
                          fix: "Capture and printing work offline, but gallery upload does not. Reconnect and the pending sessions upload; the QR keeps working once they do.",
                        },
                        {
                          problem: "The booth did not come back after a restart",
                          cause: "Launch on startup is off, or the booth was closed deliberately.",
                          fix: "Settings → System → Launch on startup. The switch reads the real Windows setting, so if it shows off, it is off. A booth stopped from the Remote Booth panel will not auto-resume by design.",
                        },
                        {
                          problem: "“This device can't be added yet”",
                          cause: "Every device seat on your plan is taken — Free 1, Trial 2, Monthly 3, Yearly 5. Computers and tablets each take one.",
                          fix: "Release a device you no longer use, right on that screen or in Account Center → Devices, and this one takes the seat immediately. Devices already registered are never locked out, only new ones. Phones and browsers used for Remote Booth don't count.",
                        },
                        {
                          problem: "Running out of disk space mid-event",
                          cause: "Session folders accumulating from past events.",
                          fix: "Settings → Storage → Run cleanup. Anything already uploaded to a gallery is safe to clear locally. Set Auto cleanup so this does not recur.",
                        },
                      ].map(({ problem, cause, fix }) => (
                        <details
                          key={problem}
                          className="group rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3"
                        >
                          <summary className="flex cursor-pointer items-center justify-between gap-3 list-none">
                            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">{problem}</span>
                            <svg className="h-4 w-4 flex-shrink-0 text-slate-400 dark:text-slate-500 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                            </svg>
                          </summary>
                          <div className="mt-2.5 border-t border-slate-100 dark:border-slate-700 pt-2.5">
                            <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">Usually</p>
                            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{cause}</p>
                            <p className="mt-2.5 text-xs font-semibold text-blue-600 dark:text-blue-400">Fix</p>
                            <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">{fix}</p>
                          </div>
                        </details>
                      ))}
                    </div>
                  </div>

                  {/* ── Before every event ───────────────────────────────────── */}
                  <div className={cardClass}>
                    <CardHeading
                      title="Before every event"
                      description="Five minutes here prevents the problems above."
                    />
                    <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                      {[
                        ["On the machine", [
                          "Settings → System shows booth health green",
                          "Launch on startup and Auto-restart both on",
                          "Windows Update paused; sleep and screensaver off",
                          "Enough free space for the day — roughly 30 sessions per GB",
                        ]],
                        ["In the app", [
                          "At least one template applied to the event",
                          "Camera shows Ready, with the expected Output size",
                          "A successful test print on the loaded media",
                          "Storage path set, and Auto cleanup configured",
                        ]],
                      ].map(([heading, items]) => (
                        <div key={heading} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 p-4">
                          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{heading}</div>
                          <ul className="mt-2.5 space-y-2">
                            {items.map((item) => (
                              <li key={item} className="flex items-start gap-2">
                                <svg className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-600 dark:text-blue-400" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                                <span className="text-sm text-slate-700 dark:text-slate-300">{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* ── Running a booth remotely ─────────────────────────────── */}
                  <div className={cardClass}>
                    <CardHeading
                      title="Controlling a booth remotely"
                      description="What each button in Remote Booth actually does. Use a second device — a phone or laptop signed into the same account."
                    />
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        ["Ping", "Confirms the booth is awake and reachable. It replies, and the toast tells you it responded. Use this before assuming a booth is offline."],
                        ["Push current event", "Sends the event you have open to that booth, so it picks up template, branding and session changes without anyone walking over to it."],
                        ["Restart booth", "Relaunches the app. The booth reopens to the same event, so this is safe to use between guests."],
                        ["Stop booth", "Closes the app entirely and clears the resume flag, so it will not reopen on its own. Use at the end of the night, not mid-event."],
                      ].map(([name, what]) => (
                        <div key={name} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
                          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">{name}</div>
                          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{what}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Support Contact */}
                  <div className="rounded-xl border border-blue-100 dark:border-blue-500/25 bg-blue-50/60 dark:bg-blue-500/10 p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-sm font-semibold text-blue-900 dark:text-blue-200">Still stuck?</div>
                      <p className="mt-0.5 text-xs text-blue-700 dark:text-blue-300/80">
                        Tell us the booth name and roughly when it happened — Settings → Audit &amp; Logs can export the log to attach.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.system?.openExternal?.("mailto:support@studiophotuna.com")}
                      className="flex-shrink-0 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                    >
                      Contact support
                    </button>
                  </div>
                </div>
              )}

              {helpArticle && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
                  <div className={`w-full max-w-2xl ${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_CARD} p-5`}>
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h4 className="text-base font-semibold text-gray-900">
                          {helpArticle.title}
                        </h4>
                        <p className="mt-1 text-xs text-gray-500">
                          In-app guide
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setHelpArticle(null)}
                        className="rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50"
                      >
                        Close
                      </button>
                    </div>

                    <div className="mt-4 space-y-3">
                      {(helpArticle.sections || []).map((section, index) => (
                        <p key={`${helpArticle.title}-${index}`} className="text-sm leading-relaxed text-gray-700">
                          {section}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* EVENTS */}
              {activeMain === "events" && (
                <EventsWorkspace
                  events={events}
                  ready={ready}
                  wide={wideWindow}
                  currentEventId={currentEvent?.id ?? null}
                  describe={describeEvent}
                  fmtAmt={fmtAmt}
                  galleryEnabled={galleryAddonEnabled}
                  createForm={{
                    name: newEventName, setName: setNewEventName,
                    notes: newEventNotes, setNotes: setNewEventNotes,
                    date: newEventDate, setDate: setNewEventDate,
                    copyEnabled: copyDesignEnabled, copyFromId: copyDesignFromEventId,
                    setCopyFrom: (id) => { setCopyDesignEnabled(!!id); setCopyDesignFromEventId(id || ""); },
                  }}
                  onCreate={createEvent}
                  forceCreateOpen={runTour}
                  createSignal={newEventSignal}
                  onOpen={(ev) => {
                    setCurrentEvent(JSON.parse(JSON.stringify(ev)));
                    setActiveMain("dashboard");
                    setActiveSub("branding");
                  }}
                  onStart={startBoothForEvent}
                  onDelete={(ev) => setDeleteTarget({ type: "event", id: ev.id, name: ev.name })}
                  onGalleryBranding={openGalleryBranding}
                  onGalleryQr={openGalleryQr}
                  onReload={reloadEvents}
                  onSetDate={setEventDate}
                />
              )}

              {/* ===== DASHBOARD CONTENT AREA ===== */}
              {activeMain === "dashboard" && currentEvent && (
                <div>
                  {/* ==== APPEARANCE (unchanged behavior, only visual polish) ==== */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "branding" && (
                    // Settings on the left, the preview pinned beside them so every
                    // change is visible without scrolling back down.
                    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr),minmax(340px,420px)] gap-5 mt-1 items-start">
                    <div className="grid grid-cols-1 2xl:grid-cols-2 gap-x-4 content-start">

                      {/* Logo */}
                      <div className={cardClass}>
                        <CardHeading title="Logo" description="Shown on the welcome, consent and thank-you screens, and in the top bar of the screens in between." />
                        <div className="mt-1">
                          <SettingRow
                            label="Show logo on every screen"
                            description="Turn off for a cleaner look: the logo then appears only on the welcome and thank-you screens."
                          >
                            <SettingToggle
                              label="Show logo on every screen"
                              checked={guestExperience.branding?.logoOnEveryScreen !== false}
                              onChange={(v) => updateGuestExperience("branding", { logoOnEveryScreen: v })}
                            />
                          </SettingRow>
                        </div>

                        <div className="mt-3">
                          {logoPath ? (
                            <div className="flex items-center gap-4">
                              <img
                                src={logoPath.previewUrl ?? logoPath.url}
                                alt="Logo preview"
                                className="w-40 h-24 object-contain rounded-md border bg-white dark:bg-slate-900"
                              />

                              <button
                                onClick={() => {
                                  setLogoPath(null);
                                  showToast("Logo removed");
                                }}
                                className={BTN_GHOST}
                              >
                                Remove
                              </button>
                            </div>
                          ) : (
                            <input
                              type="file"
                              accept="image/*"
                              className="text-xs text-gray-700 dark:text-slate-300 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border file:border-gray-300 file:bg-white dark:bg-slate-900 hover:file:bg-gray-50 dark:bg-slate-800 cursor-pointer"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                if (!file.type.startsWith('image/')) {
                                  showToast('Please select an image file.');
                                  return;
                                }
                                if (file.size > 20 * 1024 * 1024) { // 20 MB
                                  showToast('Image exceeds 20MB. Please upload a smaller file.');
                                  return;
                                }

                                const tempUrl = URL.createObjectURL(file);
                                setLogoPath({ url: tempUrl, name: file.name, previewUrl: tempUrl });
                                try {
                                  const res = (await native?.saveAppearanceLogoFromFile?.(file, currentEvent.id, identity.userId)) ?? {};
                                  // appUrl uses the registered app:// protocol (works in production where file:// is blocked by webSecurity)
                                  const localUrl = res?.appUrl || res?.fileUrl || null;
                                  // Upload to Supabase Storage for cross-device HTTPS access
                                  let httpsUrl = localUrl?.startsWith('https://') ? localUrl : null;
                                  if (!httpsUrl) {
                                    try {
                                      const uid = identity?.userId ?? 'anon';
                                      const ext = (file.name || '').split('.').pop() || 'png';
                                      const storagePath = `${uid}/appearance/logo.${ext}`;
                                      await supabase.storage.from('studiophotuna').upload(storagePath, file, { contentType: file.type || 'image/png', upsert: true });
                                      const { data: _logoSign } = await supabase.storage.from('studiophotuna').createSignedUrl(storagePath, 365 * 24 * 60 * 60);
                                      httpsUrl = _logoSign?.signedUrl ?? null;
                                    } catch (_) {}
                                  }
                                  // savedUrl is what gets persisted; previewUrl is local rendering
                                  const savedUrl = httpsUrl ?? localUrl;
                                  if (!savedUrl) { showToast('Failed to upload logo'); return; }
                                  setLogoPath({ url: savedUrl, name: file.name, previewUrl: localUrl ?? savedUrl });
                                  showToast('Logo saved');
                                } catch (err) {
                                  console.error(err);
                                  showToast('Failed to save logo');
                                } finally {
                                  URL.revokeObjectURL(tempUrl);
                                }
                              }}
                            />
                          )}
                        </div>

                        {logoPath && (
                          <div className="mt-4">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs text-slate-600 font-medium">Logo Size</span>
                              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{logoSize}%</span>
                            </div>
                            <input
                              type="range"
                              min={40}
                              max={200}
                              step={5}
                              value={logoSize}
                              onChange={(e) => setLogoSize(Number(e.target.value))}
                              className="w-full accent-blue-600"
                            />
                            <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                              <span>40%</span><span>100%</span><span>200%</span>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Background */}
                      <div className={cardClass}>
                        <CardHeading title="Background Media" description="Image or video behind the booth screens." />

                        <div className="mt-3 flex items-center gap-2">
                          {["media", "camera"].map((type) => (
                            <button
                              key={type}
                              type="button"
                              onClick={() => setBackgroundType(type)}
                              className={`rounded-full px-4 py-1.5 text-xs font-semibold capitalize transition ${
                                backgroundType === type
                                  ? "bg-slate-900 text-white"
                                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                              }`}
                            >
                              {type === "media" ? "Image / Video" : "Live Camera"}
                            </button>
                          ))}
                        </div>

                        {backgroundType === "camera" ? (
                          <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-700">
                            <p className="font-semibold">Live camera feed as background</p>
                            <p className="mt-1 text-blue-600">The booth welcome screen will display a mirrored live camera preview behind the branding overlay. The camera selected in Settings will be used.</p>
                          </div>
                        ) : (
                        <div className="mt-3">
                          {backgroundMediaPath ? (
                            <div className="flex items-center gap-4">
                              {/* Render images (jpg, png, webp, gif) as <img>, else <video> */}
                              {(() => {
                                const src = backgroundMediaPath.previewUrl ?? backgroundMediaPath.url;
                                const name = backgroundMediaPath.name?.toLowerCase() ?? '';
                                const isImageExt = /\.(gif|jpe?g|png|webp|bmp|tiff?)$/.test(name);
                                // Fallback to MIME when available
                                const isImageMime =
                                  backgroundMediaPath.mime?.startsWith('image/') ??
                                  name.endsWith('.gif'); // legacy fallback

                                const isImage = isImageExt || isImageMime;

                                return isImage ? (
                                  <img
                                    src={src}
                                    className="w-40 h-24 object-cover rounded-md border"
                                    alt="Background Image"
                                  />
                                ) : (
                                  <video
                                    src={src}
                                    className="w-40 h-24 object-cover rounded-md border"
                                    autoPlay
                                    muted
                                    loop
                                    playsInline
                                  />
                                );
                              })()}

                              <button
                                onClick={() => {
                                  setBackgroundMediaPath(null);
                                  showToast('Background removed');
                                }}
                                className={BTN_GHOST}
                              >
                                Remove
                              </button>
                            </div>
                          ) : (
                            <input
                              type="file"
                              // Allow videos AND images (jpg, png, webp, gif, etc.)
                              accept="video/*,image/*"
                              className="text-xs text-gray-700 dark:text-slate-300 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border file:border-gray-300 file:bg-white dark:bg-slate-900 hover:file:bg-gray-50 dark:bg-slate-800 cursor-pointer"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;

                                const type = file.type || '';
                                const isVideo = type.startsWith('video/');
                                const isImage = type.startsWith('image/'); // includes gif, jpg, png, webp, etc.

                                if (!isVideo && !isImage) {
                                  showToast('Please select a video or image file.');
                                  return;
                                }

                                // 100MB limit (you can split limits if you want stricter images, e.g., 25MB)
                                if (file.size > 100 * 1024 * 1024) {
                                  showToast('File exceeds 100MB. Please upload a smaller file.');
                                  return;
                                }

                                // Optional: reject SVGs if you don't want vector uploads
                                if (type === 'image/svg+xml') {
                                  showToast('SVGs are not supported. Please upload a raster image like JPG/PNG/WEBP/GIF.');
                                  return;
                                }

                                const objectUrl = URL.createObjectURL(file);

                                // Optimistic preview
                                setBackgroundMediaPath({
                                  url: objectUrl,
                                  name: file.name,
                                  previewUrl: objectUrl,
                                  mime: file.type,
                                });

                                try {
                                  const res =
                                    (await native?.saveAppearanceBackgroundFromFile?.(
                                      file,
                                      currentEvent.id,
                                      identity.userId
                                    )) ?? {};

                                  const localUrl = res?.appUrl || res?.fileUrl || null;
                                  // Upload images to Supabase Storage for cross-device (iPad) HTTPS access
                                  let httpsUrl = localUrl?.startsWith('https://') ? localUrl : null;
                                  if (!httpsUrl && file.type?.startsWith('image/')) {
                                    try {
                                      const uid = identity?.userId ?? 'anon';
                                      const ext = (file.name || '').split('.').pop() || 'png';
                                      const storagePath = `${uid}/appearance/background.${ext}`;
                                      await supabase.storage.from('studiophotuna').upload(storagePath, file, { contentType: file.type, upsert: true });
                                      const { data: _bgSign } = await supabase.storage.from('studiophotuna').createSignedUrl(storagePath, 365 * 24 * 60 * 60);
                                      httpsUrl = _bgSign?.signedUrl ?? null;
                                    } catch (_) {}
                                  }
                                  const savedUrl = httpsUrl ?? localUrl;
                                  if (!savedUrl) { showToast('Failed to upload background'); return; }

                                  setBackgroundMediaPath({
                                    url: savedUrl,
                                    path: res.savedPath,
                                    name: file.name,
                                    previewUrl: localUrl ?? savedUrl,
                                    mime: file.type,
                                  });

                                  showToast('Background saved');
                                } catch (err) {
                                  console.error(err);
                                  showToast('Failed to save background');
                                } finally {
                                  URL.revokeObjectURL(objectUrl);
                                }
                              }}
                            />
                          )}
                        </div>
                        )}
                      </div>

                      {/* Identity: Colors · Texts · Fonts */}
                      <div className={cardClass}>
                        <CardHeading title="Identity" description="Booth name, slogan and the colours guests see." />

                        <div className="grid grid-cols-3 gap-3 mt-3">
                          {[
                            ["Header", headerFontColor, setHeaderFontColor],
                            ["Body", generalFontColor, setGeneralFontColor],
                            ["Background", bgColor, setBgColor],
                          ].map(([label, value, setter]) => (
                            <label key={label} className="text-xs text-gray-700 dark:text-slate-300">
                              {label}
                              <input type="color" value={value} onChange={(e) => setter(e.target.value)} className="block mt-1 w-full h-7 rounded cursor-pointer" />
                            </label>
                          ))}
                        </div>

                        <div className="mt-3 border-t border-slate-100 dark:border-slate-700 pt-3 grid grid-cols-1 gap-3">
                          <SettingField
                            id="booth-name"
                            label="Booth name"
                            value={boothName}
                            onChange={setBoothName}
                            placeholder="e.g. Studio Photuna"
                          />
                          <SettingField
                            id="booth-slogan"
                            label="Booth slogan"
                            value={boothSlogan}
                            onChange={setBoothSlogan}
                            placeholder="Shown under the booth name"
                          />
                          <SettingField
                            id="booth-email"
                            type="email"
                            label="Support email"
                            value={contactEmail}
                            onChange={setContactEmail}
                            placeholder="Shown on the consent screen"
                          />
                        </div>

                        <div className="mt-3 border-t border-slate-100 dark:border-slate-700 pt-3 grid grid-cols-2 gap-3">
                          {[
                            ["Header font", headerFont, setHeaderFont],
                            ["Body font", generalFont, setGeneralFont],
                          ].map(([label, value, setter]) => (
                            <label key={label} className="text-xs font-medium text-slate-600">
                              {label}
                              <select value={value} onChange={(e) => setter(e.target.value)} className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} px-2 py-1.5 mt-1 w-full text-sm`}>
                                {GOOGLE_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                              </select>
                            </label>
                          ))}
                        </div>
                      </div>

                      {/* Start Button */}
                      <div className={cardClass}>
                        <CardHeading title="Start Button" description="The button guests tap to begin a session." />

                        <div className="mt-2">
                          <SettingRow label="Hide button on welcome screen" description="Guests tap anywhere to begin instead.">
                            <SettingToggle label="Hide start button" checked={startButtonHidden} onChange={setStartButtonHidden} />
                          </SettingRow>

                          <SettingRow label="Button label" description="The words on the button." htmlFor="start-btn-label" disabled={startButtonHidden}>
                            <input
                              id="start-btn-label"
                              value={startButtonText}
                              onChange={(e) => setStartButtonText(e.target.value)}
                              placeholder="Tap to Start"
                              disabled={startButtonHidden}
                              className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-56 px-3 py-2 text-sm text-slate-700 dark:text-slate-200 disabled:opacity-40`}
                            />
                          </SettingRow>

                          <SettingRow label="Font" description="Typeface used for the button label." htmlFor="start-btn-font" disabled={startButtonHidden}>
                            <SettingSelect id="start-btn-font" value={buttonFont} disabled={startButtonHidden} onChange={setbuttonFont}>
                              {GOOGLE_FONTS.map((f) => (<option key={f} value={f}>{f}</option>))}
                            </SettingSelect>
                          </SettingRow>

                          <SettingRow label="Colours" description="Background, hover and text colour for the button." disabled={startButtonHidden}>
                            <div className="flex items-center gap-3">
                              {[
                                ["Fill", buttonBgColor, setButtonBgColor],
                                ["Hover", buttonHoverColor, setButtonHoverColor],
                                ["Text", buttonFontColor, setButtonFontColor],
                              ].map(([label, value, setter]) => (
                                <label key={label} className="flex flex-col items-center gap-1">
                                  <input
                                    type="color"
                                    value={value}
                                    onChange={(e) => setter(e.target.value)}
                                    disabled={startButtonHidden}
                                    className="h-8 w-10 cursor-pointer rounded disabled:opacity-40"
                                  />
                                  <span className="text-[10px] text-slate-400">{label}</span>
                                </label>
                              ))}
                            </div>
                          </SettingRow>
                        </div>
                      </div>

                    </div>

                      {/* Live Preview */}
                      <div className={`${cardClass} xl:sticky xl:top-4`}>
                        <CardHeading title="Live Preview" description="The welcome screen with these settings. Updates as you edit." />
                        <div
                          className="relative mt-3 aspect-video w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center text-center"
                          style={{
                            backgroundColor: bgColor,
                            '--btn-bg': buttonBgColor,
                            '--btn-hover': buttonHoverColor,
                            '--btn-font': `'${buttonFont}', ${FALLBACK_STACK}`,
                            '--btn-color': buttonFontColor,
                          }}
                        >
                          {backgroundType === "camera" ? (
                            <div className="absolute inset-0">
                              {showBrandingUsbPreview ? (
                                <canvas
                                  ref={brandingUsbPreviewRef}
                                  className="w-full h-full object-cover -scale-x-100"
                                  aria-hidden="true"
                                />
                              ) : (
                              <video
                                ref={(el) => {
                                  if (!el) return;
                                  if (el.srcObject) return;
                                  (async () => {
                                    try {
                                      const stream = await openCameraStream(
                                        selectedCameraId ? { deviceId: { exact: selectedCameraId } } : true
                                      );
                                      if (el) el.srcObject = stream;
                                    } catch (e) { console.warn("Preview camera failed:", e?.message); }
                                  })();
                                }}
                                autoPlay muted playsInline
                                className="w-full h-full object-cover -scale-x-100"
                              />
                              )}
                              <div className="absolute inset-0 bg-black/30" />
                            </div>
                          ) : backgroundMediaPath ? (
                            <div className="absolute inset-0">
                              {(() => {
                                const src = backgroundMediaPath.previewUrl ?? backgroundMediaPath.url;
                                const name = backgroundMediaPath.name?.toLowerCase() ?? '';
                                const mime = backgroundMediaPath.mime ?? '';
                                const isImageMime = mime.startsWith('image/');
                                const isImageExt = /\.(gif|jpe?g|png|webp|bmp|tiff?)$/.test(name);
                                const isSvg = mime === 'image/svg+xml' || name.endsWith('.svg');
                                const isImage = (isImageMime || isImageExt) && !isSvg;

                                return isImage ? (
                                  <img
                                    src={src}
                                    className="w-full h-full object-cover"
                                    alt=""
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <video
                                    src={src}
                                    className="w-full h-full object-cover"
                                    autoPlay
                                    muted
                                    loop
                                    playsInline
                                  />
                                );
                              })()}
                            </div>
                          ) : null}

                          <div className="relative z-10 flex flex-col items-center gap-1">
                            {logoPath ? (
                              <img
                                src={logoPath.previewUrl ?? logoPath.url}
                                className="object-contain"
                                style={{ height: `${Math.round(80 * logoSize / 100)}px`, maxWidth: '100%' }}
                                alt="Logo"
                              />
                            ) : (
                              <>
                                <div
                                  className="text-xl font-semibold"
                                  style={{
                                    color: headerFontColor,
                                    fontFamily: `'${headerFont}', ${FALLBACK_STACK}`,
                                  }}
                                >
                                  {boothName}
                                </div>
                                <div
                                  className="text-sm"
                                  style={{
                                    color: generalFontColor,
                                    fontFamily: `'${generalFont}', ${FALLBACK_STACK}`,
                                  }}
                                >
                                  {boothSlogan}
                                </div>
                              </>
                            )}
                            {!startButtonHidden && (
                              <button
                                className="mt-4 px-8 py-3 text-base font-semibold rounded-full shadow-md transition-colors bg-[var(--btn-bg)] hover:bg-[var(--btn-hover)] text-[var(--btn-color)]"
                                style={{ fontFamily: 'var(--btn-font)' }}
                              >
                                {startButtonText || "Tap to Start"}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}


                  {/* ==== TEMPLATES — FULL EDITOR (unchanged behavior, reflowed into shell) ==== */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "templates" && (
                    <div className={cardClass}>
                      {/* Header */}
                      <div className="flex items-center justify-between">
                        <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Templates</div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={reloadLibrary}
                            disabled={libraryReloading}
                            title="Reload templates and frames"
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:bg-slate-800 hover:text-slate-700 transition disabled:opacity-40"
                          >
                            <svg className={`w-3.5 h-3.5 ${libraryReloading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                          </button>
                          <button
                            onClick={() => {
                              setEditingTemplate(null);
                              setTemplateName("");
                              setTemplateSlotsState([]);
                              setThumbnailUploadPreview(null);
                              setTemplateError("");
                              setSelectionIds([]);
                              setTemplateLayout("4x6"); // default
                              setTemplatePrintMode("single"); // default
                              setIsTemplateModalOpen(true);
                            }}
                            className={BTN_SECONDARY}
                          >
                            New Template
                          </button>
                        </div>
                      </div>

                      {/* Applied / Library filter — the template library is shared by
                          every event, so without this a brand-new event with nothing
                          applied still listed the whole library. */}
                      {(() => {
                        const appliedCount = currentEvent?.appliedTemplates?.length ?? 0;
                        return (
                          <div className="mt-3 flex items-center gap-1.5">
                            {[
                              { key: "applied", label: `Applied to this event · ${appliedCount}` },
                              { key: "all", label: `Library · ${templates.length}` },
                              { key: "samples", label: "Samples" },
                            ].map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setTemplateViewMode(opt.key)}
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${templateViewMode === opt.key
                                  ? "bg-blue-600 text-white"
                                  : "bg-gray-100 text-gray-500 dark:text-slate-400 hover:bg-gray-200"
                                  }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        );
                      })()}

                      {/* Empty state when nothing is applied yet */}
                      {hydrated && templateViewMode === "applied" &&
                        (currentEvent?.appliedTemplates?.length ?? 0) === 0 && (
                          <div className="mt-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center">
                            <div className="text-sm font-medium text-gray-600 dark:text-slate-400">
                              No templates applied to {currentEvent.name || "this event"} yet
                            </div>
                            <p className="mt-1 text-xs text-gray-400 dark:text-slate-500">
                              Switch to Library to apply one, or create a new template.
                            </p>
                            <button
                              type="button"
                              onClick={() => setTemplateViewMode("all")}
                              className="mt-4 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 dark:bg-slate-800 active:scale-[0.98]"
                            >
                              Browse library
                            </button>
                          </div>
                        )}

                      {/* Built-in sample layouts, folded in from what used to be
                          its own Samples tab. */}
                      {templateViewMode === "samples" && (
                        <div className="mt-4">{renderSampleTemplates()}</div>
                      )}

                      {/* Template List */}
                      {templateViewMode !== "samples" && (
                      <div className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {!hydrated ? Array.from({ length: 6 }).map((_, index) => (
                          <div key={`template-skeleton-${index}`} className="animate-pulse bg-slate-100 rounded-lg h-20 w-full" />
                        )) : templates.filter((tpl) => (
                          templateViewMode === "all" ||
                          (currentEvent?.appliedTemplates?.some((at) => at.id === tpl.id) ?? false)
                        )).map((tpl) => {
                          const layout = tpl.previewMeta?.layout ?? "4x6";
                          const aspectMap = {
                            "4x6": "aspect-[4/6]",
                            "2x6": "aspect-[2/6]",
                            "6x4": "aspect-[6/4]",
                            "6x2": "aspect-[6/2]",
                          };
                          const aspectClass = aspectMap[layout] ?? aspectMap["4x6"];
                          const thumbSrc =
                            tpl.previewMeta?.thumbnailDataUrl ?? tpl.previewMeta?.thumbnailPath;
                          const isTall = layout === "4x6" || layout === "2x6";
                          const alreadyApplied =
                            currentEvent?.appliedTemplates?.some((t) => t.id === tpl.id) ?? false;

                          return (
                            <div
                              key={tpl.id}
                              className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex flex-col gap-3"
                            >
                              <div>
                                <div className="flex items-center gap-2">
                                  <div className="text-sm font-medium truncate">{tpl.name}</div>
                                  {tpl.isDefault && (
                                    <span className="flex-shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">Default</span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex items-center flex-wrap gap-1 text-xs text-gray-500 dark:text-slate-400">
                                  <span>{getTemplateSlotCount(tpl)} slots</span>
                                  {tpl.previewMeta?.layout && (
                                    <span className="text-slate-400 dark:text-slate-500">· {tpl.previewMeta.layout.replace("x", "×")}</span>
                                  )}
                                  {(tpl.previewMeta?.layout === "4x6" || tpl.previewMeta?.layout === "6x4") && (
                                    tpl.previewMeta?.printMode === "dual"
                                      ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">2-Strip</span>
                                      : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">Single</span>
                                  )}
                                  {(tpl.previewMeta?.layout === "2x6" || tpl.previewMeta?.layout === "6x2") && (
                                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-600">Strip</span>
                                  )}
                                </div>
                              </div>

                              {thumbSrc ? (
                                <div className={`${isTall ? "" : "h-56"}`}>
                                  <div
                                    className={`flex justify-center ${aspectClass} ${isTall ? "h-56" : "w-56"
                                      } mx-auto border overflow-hidden`}
                                  >
                                    {/* Let the container control aspect; image fills without distortion */}
                                    <img
                                      src={thumbSrc}
                                      alt={`${tpl.name} thumbnail`}
                                      className="w-full h-full object-contain"
                                      loading="lazy"
                                    />
                                  </div>
                                </div>
                              ) : (
                                <div
                                  className={`${aspectClass} ${isTall ? "h-56" : "w-56"
                                    } mx-auto flex items-center justify-center text-xs text-gray-400 dark:text-slate-500 border rounded-md`}
                                >
                                  No preview
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-2 pt-2">
                                <button
                                  onClick={() => {
                                    setEditingTemplate(tpl);
                                    setTemplateName(tpl.name);
                                    setTemplateLayout(tpl.previewMeta?.layout ?? "4x6");
                                    setTemplatePrintMode(tpl.previewMeta?.printMode ?? "single");

                                    const slots = (tpl.previewMeta?.slots ?? []).map((s) => ({
                                      ...JSON.parse(JSON.stringify(s)),
                                      rotation: s.rotation ?? 0,
                                    }));
                                    setTemplateSlotsState(ensureSlotNumbers(slots));

                                    setThumbnailUploadPreview(
                                      tpl.previewMeta?.thumbnailDataUrl ??
                                      tpl.previewMeta?.thumbnailPath ??
                                      null
                                    );

                                    setTemplateError("");
                                    setSelectionIds([]);
                                    setIsTemplateModalOpen(true);
                                  }}
                                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:bg-slate-800 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  Edit
                                </button>

                                {/* Delete is rare and destructive: one step away, in the card's menu. */}
                                <Menu as="div" className="relative">
                                  <MenuButton className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 ${FOCUS_VISIBLE}`} aria-label={`More actions for ${tpl.name}`} title="More actions">
                                    <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
                                  </MenuButton>
                                  <MenuItems className={`absolute left-0 top-full mt-1 ${MENU_PANEL}`}>
                                    <MenuItem>
                                      <button type="button" className={`${MENU_ITEM} !text-red-600 dark:!text-red-400`} onClick={() => setDeleteTarget({ type: "template", id: tpl.id, name: tpl.name })}>
                                        Delete template…
                                      </button>
                                    </MenuItem>
                                  </MenuItems>
                                </Menu>

                                <label className="ml-auto text-xs inline-flex items-center gap-2 text-gray-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={alreadyApplied}
                                    onChange={(e) => {
                                      const evCopy = JSON.parse(JSON.stringify(currentEvent));
                                      evCopy.appliedTemplates = evCopy.appliedTemplates ?? [];

                                      if (alreadyApplied) {
                                        // Remove the template
                                        evCopy.appliedTemplates = evCopy.appliedTemplates.filter(
                                          (t) => t.id !== tpl.id
                                        );
                                        showToast(`Removed "${tpl.name}" from ${evCopy.name}`);
                                      } else {
                                        // Add the template
                                        evCopy.appliedTemplates.push({
                                          id: tpl.id,
                                          name: tpl.name,
                                          previewMeta: tpl.previewMeta ?? null,
                                        });
                                        showToast(`Applied "${tpl.name}" to ${evCopy.name}`);
                                      }

                                      const updatedEvents = events.map((e) =>
                                        e.id === evCopy.id ? evCopy : e
                                      );

                                      setEvents(updatedEvents);
                                      setCurrentEvent(evCopy);
                                      native?.setEvents?.(updatedEvents, ctx).catch(() => { });
                                    }}
                                  />
                                  {alreadyApplied ? "Applied" : "Apply to event"}
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      )}

                      {/* Empty state — only shown when hydrated but nothing loaded */}
                      {hydrated && templates.length === 0 && (
                        <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 py-10 text-center">
                          <svg className="w-8 h-8 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
                          </svg>
                          <div className="text-sm font-medium text-slate-500 dark:text-slate-400">No templates loaded</div>
                          <button
                            onClick={reloadLibrary}
                            disabled={libraryReloading}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:bg-slate-800 transition disabled:opacity-40"
                          >
                            <svg className={`w-3 h-3 ${libraryReloading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                            {libraryReloading ? "Reloading…" : "Reload templates"}
                          </button>
                        </div>
                      )}

                      {/* ================= MODAL ================= */}
                      {(() => {
                        // Compute editing template props once for the modal (multi-frame)
                        const layout = editingTemplate?.previewMeta?.layout ?? templateLayout;
                        const initialAttachedFrameIds = Array.isArray(editingTemplate?.previewMeta?.attachedFrameIds)
                          ? editingTemplate.previewMeta.attachedFrameIds
                          : [];
                        const initialActiveFrameId = editingTemplate?.previewMeta?.activeFrameId ?? null;
                        const lookupOverlay = (id) =>
                          frames.find(f => f.id === id)?.previews?.[layout]?.originalDataUrl ?? null;
                        const backgroundFromAttached =
                          (initialActiveFrameId && lookupOverlay(initialActiveFrameId)) ||
                          (initialAttachedFrameIds.length && lookupOverlay(initialAttachedFrameIds[0])) ||
                          null;
                        // Rendered into the dashboard root rather than inside
                        // <main>: iPad WebKit clips a position:fixed layer to
                        // the scrolling element it sits in, which left the
                        // editor's left side hidden behind the sidebar. The
                        // dashboard root still carries the dark theme class.
                        const editorNode = (
                          <div className="relative z-[60]">
                            <React.Suspense fallback={isTemplateModalOpen ? <div className="photuna-ui fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950" aria-busy="true" /> : null}>
                            <TemplateEditor
                              open={isTemplateModalOpen}
                              onClose={() => {
                                setIsTemplateModalOpen(false);
                                setEditingTemplate(null);
                              }}
                              accentColor={ACCENT_COLOR}
                              editing={!!editingTemplate}
                              initialName={editingTemplate?.name ?? ""}
                              initialSlots={editingTemplate?.previewMeta?.slots ?? []}
                              initialThumb={
                                editingTemplate?.previewMeta?.thumbnailDataUrl ??
                                editingTemplate?.previewMeta?.thumbnailPath ??
                                null
                              }
                              initialLayout={layout}
                              onLayoutChange={(next) => setTemplateLayout(next)}
                              initialPrintMode={editingTemplate?.previewMeta?.printMode ?? templatePrintMode}
                              onPrintModeChange={(next) => setTemplatePrintMode(next)}
                              frames={frames}
                              initialAttachedFrameIds={initialAttachedFrameIds}
                              initialActiveFrameId={initialActiveFrameId}
                              initialDesign={editingTemplate?.previewMeta?.design ?? null}
                              backgroundUrl={backgroundFromAttached}
                              currentEventName={currentEvent?.name || null}
                              onSave={handleSaveTemplatePayload}
                            />
                            </React.Suspense>
                          </div>
                        );
                        return dashboardRef.current ? createPortal(editorNode, dashboardRef.current) : editorNode;
                      })()}
                    </div>
                  )}

                  {/* Frames */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "frames" && (
                    <div className={cardClass}>
                      {/* Header */}
                      <div className="flex items-center justify-between">
                        <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Frames</div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={reloadLibrary}
                            disabled={libraryReloading}
                            title="Reload templates and frames"
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:bg-slate-800 hover:text-slate-700 transition disabled:opacity-40"
                          >
                            <svg className={`w-3.5 h-3.5 ${libraryReloading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                          </button>
                          <button
                            onClick={() => {
                              setIsCreateFrameOpen(true);
                              setCreateFrameName("");
                              setCreateDraft({ file: null, dataUrl: null, w: 0, h: 0, layout: "4x6", error: "" });
                            }}
                            className={BTN_SECONDARY}
                          >
                            Upload Frame
                          </button>
                        </div>
                      </div>

                      {/* Applied / Library filter — the frame library is shared by every
                          event, same as templates. */}
                      {(() => {
                        const appliedCount = currentEvent?.appliedFrames?.length ?? 0;
                        return (
                          <div className="mt-3 flex items-center gap-1.5">
                            {[
                              { key: "applied", label: `Applied to this event · ${appliedCount}` },
                              { key: "all", label: `Library · ${frames.length}` },
                            ].map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setFrameViewMode(opt.key)}
                                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${frameViewMode === opt.key
                                  ? "bg-blue-600 text-white"
                                  : "bg-gray-100 text-gray-500 dark:text-slate-400 hover:bg-gray-200"
                                  }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        );
                      })()}

                      {hydrated && frameViewMode === "applied" &&
                        (currentEvent?.appliedFrames?.length ?? 0) === 0 && (
                          <div className="mt-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center">
                            <div className="text-sm font-medium text-gray-600 dark:text-slate-400">
                              No frames applied to {currentEvent.name || "this event"} yet
                            </div>
                            <p className="mt-1 text-xs text-gray-400 dark:text-slate-500">
                              Switch to Library to apply one, or upload a new frame.
                            </p>
                            <button
                              type="button"
                              onClick={() => setFrameViewMode("all")}
                              className="mt-4 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 dark:bg-slate-800 active:scale-[0.98]"
                            >
                              Browse library
                            </button>
                          </div>
                        )}

                      <div className="mt-4 grid grid-cols-2 md:grid-cols-2 xl:grid-cols-4 gap-2">
                        {!hydrated ? Array.from({ length: 8 }).map((_, index) => (
                          <div key={`frame-skeleton-${index}`} className="animate-pulse bg-slate-100 rounded-lg h-20 w-full" />
                        )) : frames.filter((frame) => (
                          frameViewMode === "all" ||
                          (currentEvent?.appliedFrames?.some((af) => af.id === frame.id) ?? false)
                        )).map((frame) => {
                          const applied = currentEvent.appliedFrames?.some((f) => f.id === frame.id);
                          const appliedEntry = (currentEvent.appliedFrames ?? []).find(f => f.id === frame.id);
                          const appliedBgColors = currentEvent.appliedBgColors ?? [];
                          const hasAnyEventBgColors = appliedBgColors.length > 0;
                          const appliedF2 = !!(appliedEntry?.useBgColor && (appliedEntry?.palette?.colors?.length ?? 0) > 0);

                          // Pick the first available layout for the thumbnail & aspect label
                          const order = ["4x6", "2x6", "6x4", "6x2"];
                          const firstKey = order.find(k => frame.previews?.[k]?.originalDataUrl) ?? null;
                          const aspectLabel = firstKey ?? "—";
                          const thumbSrc = firstKey ? frame.previews[firstKey].originalDataUrl : null;

                          return (
                            <div key={frame.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex flex-col gap-3">
                              {/* Title: "<aspect> - <frame name>" */}
                              <div className="flex items-center gap-2">
                                <div className="text-sm font-medium truncate">{aspectLabel} - {frame.name}</div>
                                {frame.isDefault && (
                                  <span className="flex-shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">Default</span>
                                )}
                              </div>

                              {/* Single thumbnail */}
                              {thumbSrc ? (
                                <img
                                  src={thumbSrc}
                                  className="w-[260px] h-[200px] mx-auto rounded bg-white dark:bg-slate-900 object-contain border"
                                  alt={`${aspectLabel} overlay`}
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <div className="w-[260px] h-[200px] mx-auto rounded border bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-xs text-gray-500 dark:text-slate-400">
                                  No image
                                </div>
                              )}

                              {/* Actions: Delete + Apply + Use event BG colors */}
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => setDeleteTarget({ type: "frame", id: frame.id, name: frame.name })}
                                  className="inline-flex items-center justify-center rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-100 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  Delete
                                </button>

                                <label className="text-xs inline-flex items-center gap-2 text-gray-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={appliedF2}
                                    onChange={() => {
                                      const evCopy = JSON.parse(JSON.stringify(currentEvent));
                                      evCopy.appliedFrames = Array.isArray(evCopy.appliedFrames) ? evCopy.appliedFrames : [];

                                      // gather all event BG hexes (may be empty)
                                      const allEventHexes = (currentEvent.appliedBgColors ?? [])
                                        .flatMap(c => c?.colors ?? [])
                                        .filter(Boolean);

                                      if (applied) {
                                        // Frame is already applied → just toggle useBgColor
                                        evCopy.appliedFrames = evCopy.appliedFrames.map(f => {
                                          if (f.id !== frame.id) return f;
                                          if (appliedF2) {
                                            // was ON → turn OFF
                                            return { ...f, useBgColor: false, palette: null, selectedColor: null };
                                          } else {
                                            // was OFF → turn ON (attach all event colors if any)
                                            return {
                                              ...f,
                                              useBgColor: true,
                                              palette: allEventHexes.length > 0
                                                ? { id: 'event-all-bg', name: 'Event BG Colors', colors: allEventHexes }
                                                : null,
                                              selectedColor: null,
                                            };
                                          }
                                        });

                                        const updatedEvents = events.map(e => (e.id === evCopy.id ? evCopy : e));
                                        setEvents(updatedEvents);
                                        setCurrentEvent(evCopy);
                                        native?.setEvents?.(updatedEvents, ctx).catch(() => { });
                                        showToast && showToast(appliedF2
                                          ? `Removed event BG colors from "${frame.name}"`
                                          : (allEventHexes.length
                                            ? `All event BG colors attached to "${frame.name}"`
                                            : `No BG colors are applied to the event yet.`)
                                        );
                                      } else {
                                        // Frame is NOT applied yet → apply it now and set useBgColor
                                        const newEntry = {
                                          id: frame.id,
                                          name: frame.name,
                                          useBgColor: true,
                                          palette: allEventHexes.length > 0
                                            ? { id: 'event-all-bg', name: 'Event BG Colors', colors: allEventHexes }
                                            : null,
                                          selectedColor: null,
                                        };
                                        evCopy.appliedFrames.push(newEntry);

                                        const updatedEvents = events.map(e => (e.id === evCopy.id ? evCopy : e));
                                        setEvents(updatedEvents);
                                        setCurrentEvent(evCopy);
                                        native?.setEvents?.(updatedEvents, ctx).catch(() => { });

                                        showToast && showToast(
                                          allEventHexes.length
                                            ? `Applied "${frame.name}" and attached all event BG colors`
                                            : `Applied "${frame.name}". (No event BG colors found to attach.)`
                                        );
                                      }
                                    }}
                                  />
                                  Use event BG colors
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Empty state — only shown when hydrated but nothing loaded */}
                      {hydrated && frames.length === 0 && (
                        <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 py-10 text-center">
                          <svg className="w-8 h-8 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <div className="text-sm font-medium text-slate-500 dark:text-slate-400">No frames loaded</div>
                          <button
                            onClick={reloadLibrary}
                            disabled={libraryReloading}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:bg-slate-800 transition disabled:opacity-40"
                          >
                            <svg className={`w-3 h-3 ${libraryReloading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                            {libraryReloading ? "Reloading…" : "Reload frames"}
                          </button>
                        </div>
                      )}

                      {/* New Frame Modal */}
                      {isCreateFrameOpen && (
                        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center px-4">
                          <div className={`${cardClass} p-6 w-full max-w-md`}>
                            <div className="text-base font-semibold text-slate-800 dark:text-slate-200 mb-4">Upload Frame</div>

                            <label className="text-xs text-gray-700 dark:text-slate-300 block mb-2">
                              Frame name
                              <input
                                type="text"
                                value={createFrameName}
                                onChange={(e) => setCreateFrameName(e.target.value)}
                                className="mt-1 w-full border rounded px-3 py-2 text-sm"
                                placeholder="e.g., Gold Floral"
                              />
                            </label>

                            <label className="block text-xs text-gray-700 dark:text-slate-300">
                              Image file (PNG/JPG/WEBP)
                              <input
                                type="file"
                                accept="image/*"
                                className="mt-1 block w-full text-xs file:mr-3 file:py-1 file:px-2 file:rounded file:border file:bg-gray-100 file:text-gray-700 dark:text-slate-300"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  const err = validateImage(file);
                                  if (err) { setCreateDraft(d => ({ ...d, file: null, dataUrl: null, error: err })); return; }
                                  try {
                                    const { dataUrl, w, h } = await readImageWH(file);
                                    const suggested = suggestLayoutFromWH(w, h);
                                    setCreateDraft({ file, dataUrl, w, h, layout: suggested, error: "" });
                                  } catch {
                                    setCreateDraft(d => ({ ...d, file: null, dataUrl: null, error: "Failed to read image." }));
                                  }
                                }}
                              />
                            </label>

                            {createDraft.dataUrl && (
                              <div className="mt-3">
                                <div className="text-xs text-gray-600 dark:text-slate-400">Detected size: {createDraft.w}×{createDraft.h}</div>
                                <div className="mt-2">
                                  <img src={createDraft.dataUrl} alt="overlay preview" className="w-full max-h-56 object-contain border rounded" />
                                </div>

                                <label className="block mt-3 text-xs text-gray-700 dark:text-slate-300">
                                  Layout
                                  <select
                                    value={createDraft.layout}
                                    onChange={(e) => setCreateDraft(d => ({ ...d, layout: e.target.value }))}
                                    className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} px-3 py-2 mt-1 w-full`}
                                  >
                                    <option value="4x6">4×6 (portrait)</option>
                                    <option value="2x6">2×6 (portrait strip)</option>
                                    <option value="6x4">6×4 (landscape)</option>
                                    <option value="6x2">6×2 (landscape strip)</option>
                                  </select>
                                </label>
                              </div>
                            )}

                            {createDraft.error && (
                              <div className="mt-3 text-xs text-red-600">{createDraft.error}</div>
                            )}

                            <div className="flex justify-end gap-2 mt-4">
                              <button
                                onClick={() => {
                                  setIsCreateFrameOpen(false);
                                  setCreateFrameName("");
                                  setCreateDraft({ file: null, dataUrl: null, w: 0, h: 0, layout: "4x6", error: "" });
                                }}
                                className={BTN_GHOST}
                              >
                                Cancel
                              </button>
                              <button
                                disabled={!createFrameName.trim() || !createDraft.file}
                                onClick={async () => {
                                  await handleCreateFrameWithUpload({
                                    name: createFrameName,
                                    file: createDraft.file,
                                    layout: createDraft.layout,
                                  });
                                  setIsCreateFrameOpen(false);
                                  setCreateFrameName("");
                                  setCreateDraft({ file: null, dataUrl: null, w: 0, h: 0, layout: "4x6", error: "" });
                                }}
                                className={BTN_PRIMARY}
                              >
                                Create
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Sample Layouts */}

                  {/* Tones */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "tones" && (
                    <div className={cardClass}>
                      <div className="flex items-center justify-between">
                        <CardHeading
                          title="Tones"
                          description="Tap a tone to offer it at this event. Create your own with sliders, or import a LUT (.cube) from Lightroom, Photoshop or DaVinci Resolve."
                        />
                        <div className="flex flex-shrink-0 gap-2">
                          <button
                            type="button"
                            className={BTN_SECONDARY}
                            onClick={() => {
                              setToneImportError("");
                              setToneEditor({ kind: "adjust", name: "", adjustments: normalizeAdjustments({}) });
                            }}
                          >
                            Create tone
                          </button>
                          <button type="button" className={BTN_SECONDARY} onClick={() => lutFileInputRef.current?.click()}>
                            Import LUT
                          </button>
                          <input
                            ref={lutFileInputRef}
                            type="file"
                            accept=".cube"
                            className="hidden"
                            onChange={(e) => {
                              handleLutFile(e.target.files?.[0]);
                              e.target.value = "";
                            }}
                          />
                        </div>
                      </div>
                      {toneImportError && (
                        <p className="mt-3 rounded-lg bg-red-50 dark:bg-red-900/30 px-3 py-2 text-xs text-red-700 dark:text-red-200">{toneImportError}</p>
                      )}

                      <div className="mt-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                        {allTones.map((tone) => {
                          const applied = currentEvent.appliedTones?.some((t) => t.id === tone.id);
                          // Custom tones are never matched to a preset by name.
                          const isCustomTone = !presetToneIds.has(tone.id) && (tone.kind === "lut" || tone.kind === "adjust");
                          const effectId = isCustomTone ? null : mapToneToEffectId(tone);
                          const filterCss = tone.kind === "adjust"
                            ? adjustmentsToCss(tone.adjustments)
                            : tone.kind === "lut"
                              ? "none"
                              : TONE_FILTER_CSS[effectId] ?? previewMetaToFilter(tone.previewMeta);
                          const previewSrc = tone.kind === "lut"
                            ? lutPreviews[tone.id]?.url || TONE_SAMPLE_SRC
                            : TONE_SAMPLE_SRC;

                          const toggleTone = () => {
                            const evCopy = JSON.parse(JSON.stringify(currentEvent));
                            evCopy.appliedTones = evCopy.appliedTones ?? [];
                            if (applied) {
                              evCopy.appliedTones = evCopy.appliedTones.filter((t) => t.id !== tone.id);
                              showToast(`Removed "${tone.name}" from ${evCopy.name}`);
                            } else {
                              const custom = isCustomTone ? toneToCustomSpec(tone) : null;
                              if (custom?.kind === "lut" &&
                                evCopy.appliedTones.filter((t) => t.custom?.kind === "lut").length >= MAX_LUT_TONES_PER_EVENT) {
                                showToast(`An event can offer up to ${MAX_LUT_TONES_PER_EVENT} LUT tones`);
                                return;
                              }
                              evCopy.appliedTones.push(custom
                                ? { id: tone.id, name: tone.name, effectId: null, custom }
                                : { id: tone.id, name: tone.name, effectId });
                              showToast(`Applied "${tone.name}" to ${evCopy.name}`);
                            }
                            const updatedEvents = events.map((e) => e.id === evCopy.id ? evCopy : e);
                            setEvents(updatedEvents);
                            setCurrentEvent(evCopy);
                            native?.setEvents?.(updatedEvents, ctx).catch(() => {});
                          };

                          return (
                            <div key={tone.id} className="relative">
                            <button
                              type="button"
                              onClick={toggleTone}
                              className={`relative w-full rounded-xl overflow-hidden border-2 text-left transition-all active:scale-[0.97] ${
                                applied
                                  ? "border-blue-500"
                                  : "border-slate-200 dark:border-slate-700 hover:border-slate-300"
                              }`}
                            >
                              {/* 1:1 preview — sample photo with tone filter applied */}
                              <div className="w-full aspect-square overflow-hidden">
                                <img
                                  src={previewSrc}
                                  alt={tone.name}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover object-center"
                                  style={{ filter: filterCss }}
                                  draggable={false}
                                />
                              </div>
                              {/* Name + applied badge */}
                              <div className="px-3 py-2 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{tone.name}</span>
                                {applied && (
                                  <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                    <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                    </svg>
                                    On
                                  </span>
                                )}
                              </div>
                            </button>
                            {isCustomTone && (
                              <>
                                <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
                                  {tone.kind === "lut" ? "LUT" : "Custom"}
                                </span>
                                <div className="absolute right-2 top-2 flex gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openToneEditor(tone)}
                                    className="rounded-md bg-white/90 dark:bg-slate-900/90 px-2 py-1 text-[10px] font-semibold text-slate-700 dark:text-slate-200 shadow"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteCustomTone(tone)}
                                    className="rounded-md bg-white/90 dark:bg-slate-900/90 px-2 py-1 text-[10px] font-semibold text-red-600 shadow"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </>
                            )}
                            </div>
                          );
                        })}
                      </div>

                      {toneEditor && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
                          <div className={`${SURFACE_BG} ${CARD_RADIUS} max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 shadow-xl`}>
                            <CardHeading
                              title={toneEditor.kind === "lut"
                                ? (toneEditor.id ? "Edit LUT tone" : "Import LUT")
                                : (toneEditor.id ? "Edit tone" : "Create tone")}
                              description={toneEditor.kind === "lut"
                                ? "Stored at 33 points per axis and applied to prints, the on-screen preview and the gallery photo."
                                : "Adjust the sample photo until it looks right. The same values are applied to prints."}
                            />
                            <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
                              <div className="aspect-square overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
                                <img
                                  src={toneEditor.kind === "lut" ? lutPreviews.__editor__?.url || TONE_SAMPLE_SRC : TONE_SAMPLE_SRC}
                                  alt="Tone preview"
                                  className="h-full w-full object-cover"
                                  style={{ filter: toneEditor.kind === "adjust" ? adjustmentsToCss(toneEditor.adjustments) : "none" }}
                                  draggable={false}
                                />
                              </div>
                              <div className="space-y-4">
                                <SettingField
                                  id="tone-name"
                                  label="Name guests see"
                                  value={toneEditor.name}
                                  placeholder={toneEditor.kind === "lut" ? "Imported LUT" : "Custom tone"}
                                  onChange={(v) => setToneEditor((t) => ({ ...t, name: v.slice(0, 40) }))}
                                />
                                {toneEditor.kind === "adjust" ? (
                                  [
                                    ["brightness", "Brightness", (v) => `${Math.round(v * 100)}%`],
                                    ["contrast", "Contrast", (v) => `${Math.round(v * 100)}%`],
                                    ["saturation", "Saturation", (v) => `${Math.round(v * 100)}%`],
                                    ["hue", "Hue shift", (v) => `${v > 0 ? "+" : ""}${v}°`],
                                    ["sepia", "Warmth (sepia)", (v) => `${Math.round(v * 100)}%`],
                                  ].map(([key, label, format]) => {
                                    const lim = ADJUSTMENT_LIMITS[key];
                                    const value = toneEditor.adjustments?.[key] ?? lim.neutral;
                                    return (
                                      <label key={key} className="block">
                                        <span className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                                          <span>{label}</span>
                                          <span className="tabular-nums">{format(value)}</span>
                                        </span>
                                        <input
                                          type="range"
                                          min={lim.min}
                                          max={lim.max}
                                          step={lim.step}
                                          value={value}
                                          onChange={(e) => {
                                            const next = Number(e.target.value);
                                            setToneEditor((t) => ({ ...t, adjustments: { ...t.adjustments, [key]: next } }));
                                          }}
                                          className="mt-1 w-full accent-blue-600"
                                        />
                                      </label>
                                    );
                                  })
                                ) : (
                                  <label className="block">
                                    <span className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                                      <span>Strength</span>
                                      <span className="tabular-nums">{Math.round((toneEditor.strength ?? 1) * 100)}%</span>
                                    </span>
                                    <input
                                      type="range"
                                      min={0}
                                      max={1}
                                      step={0.05}
                                      value={toneEditor.strength ?? 1}
                                      onChange={(e) => {
                                        const next = Number(e.target.value);
                                        setToneEditor((t) => ({ ...t, strength: next }));
                                      }}
                                      className="mt-1 w-full accent-blue-600"
                                    />
                                  </label>
                                )}
                                {toneEditor.kind === "adjust" && (
                                  <button
                                    type="button"
                                    className="text-xs font-semibold text-blue-600 hover:underline"
                                    onClick={() => setToneEditor((t) => ({ ...t, adjustments: normalizeAdjustments({}) }))}
                                  >
                                    Reset sliders
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="mt-5 flex justify-end gap-2">
                              <button type="button" className={BTN_SECONDARY} onClick={() => setToneEditor(null)}>Cancel</button>
                              <button type="button" className={BTN_PRIMARY} onClick={saveToneEditor}>Save tone</button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Background Color */}

                  {activeMain === "dashboard" && currentEvent && activeSub === "background color" && (
                    <div className={cardClass}>
                      <div className="flex items-center justify-between">
                        <CardHeading title="Background Colors" description="Palettes you can attach to a frame on the Frames tab." />
                        <button
                          onClick={() => setIsNewBgColorOpen(true)}
                          className={BTN_SECONDARY}
                        >
                          Add Color
                        </button>
                      </div>

                      <div className="mt-4 grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-4">
                        {allPalettes.map((p) => {
                          const colors = extractHexes(p);
                          if (!colors.length) return null;
                          const primary = colors[0];
                          const applied =
                            currentEvent.appliedBgColors?.some((c) => c.id === p.id) ?? false;
                          const isActiveForFrames = selectedBgColorId === p.id;

                          return (
                            <div key={p.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex flex-col gap-3">
                              <div>{paletteName(p)}</div>
                              {/* Swatch/Gradient */}
                              <div
                                className="w-full h-16 rounded border"
                                style={{
                                  background:
                                    colors.length > 1
                                      ? `linear-gradient(90deg, ${colors.join(", ")})`
                                      : primary,
                                }}
                                title={paletteName(p)}
                              />
                              <div className="text-xs text-gray-600 dark:text-slate-400 truncate">{colors.join(", ")}</div>

                              <div className="flex items-center gap-2 mt-2">
                                {/* Apply to event background */}
                                <label className="text-xs inline-flex items-center gap-2 text-gray-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={applied}
                                    onChange={() => {
                                      const evCopy = JSON.parse(JSON.stringify(currentEvent));
                                      evCopy.appliedBgColors = evCopy.appliedBgColors ?? [];

                                      if (applied) {
                                        evCopy.appliedBgColors = evCopy.appliedBgColors.filter(
                                          (c) => c.id !== p.id
                                        );
                                        showToast?.(`Removed background color from ${evCopy.name}`);
                                      } else {
                                        evCopy.appliedBgColors.push({
                                          id: p.id,
                                          name: paletteName(p),
                                          colors, // array
                                        });
                                        showToast?.(`Applied background color to ${evCopy.name}`);
                                      }

                                      const updatedEvents = events.map((e) =>
                                        e.id === evCopy.id ? evCopy : e
                                      );
                                      setEvents(updatedEvents);
                                      setCurrentEvent(evCopy);
                                      native?.setEvents?.(updatedEvents, ctx).catch(() => { });
                                    }}
                                  />
                                  {applied ? "Applied" : "Apply to event"}
                                </label>
                              </div>

                              {/* Delete colour — in a menu, and not offered for built-in presets */}
                              {!p.id?.startsWith("preset-") && (
                                <div className="mt-2 flex justify-end">
                                  <Menu as="div" className="relative">
                                    <MenuButton className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 ${FOCUS_VISIBLE}`} aria-label={`More actions for ${paletteName(p)}`} title="More actions">
                                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
                                    </MenuButton>
                                    <MenuItems className={`absolute right-0 top-full mt-1 ${MENU_PANEL}`}>
                                      <MenuItem>
                                        <button
                                          type="button"
                                          className={`${MENU_ITEM} !text-red-600 dark:!text-red-400`}
                                          onClick={() => setDeleteTarget({ type: "bgColor", id: p.id, name: paletteName(p) })}
                                        >
                                          Delete colour…
                                        </button>
                                      </MenuItem>
                                    </MenuItems>
                                  </Menu>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Add Color Modal */}
                      {isNewBgColorOpen && (
                        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center px-4">
                          <div className={`${cardClass} p-6 w-full max-w-md`}>
                            <div className="text-base font-semibold text-slate-800 dark:text-slate-200 mb-4">Add Background Color</div>

                            <label className="text-xs text-gray-700 dark:text-slate-300 block mb-2">
                              Name (optional)
                              <input
                                type="text"
                                value={newBgName}
                                onChange={(e) => setNewBgName(e.target.value)}
                                className="mt-1 w-full border rounded px-3 py-2 text-sm"
                                placeholder="e.g., Brand Blue"
                              />
                            </label>

                            <label className="text-xs text-gray-700 dark:text-slate-300 block">
                              Color
                              <div className="mt-2 flex items-center gap-3">
                                <input
                                  type="color"
                                  value={newBgHex}
                                  onChange={(e) => setNewBgHex(e.target.value)}
                                  className="w-14 h-10 rounded"
                                />
                                <input
                                  type="text"
                                  value={newBgHex}
                                  onChange={(e) => setNewBgHex(e.target.value)}
                                  className="border rounded px-2 py-1 text-sm w-28"
                                  placeholder="#000000"
                                />
                              </div>
                            </label>

                            <div className="flex justify-end gap-2 mt-4">
                              <button
                                onClick={() => {
                                  setIsNewBgColorOpen(false);
                                  setNewBgHex("#ffffff");
                                  setNewBgName("");
                                }}
                                className={BTN_GHOST}
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => {
                                  const entry = {
                                    id: makeId(),
                                    name: newBgName?.trim() || newBgHex.toUpperCase(),
                                    colors: [newBgHex], // single color palette
                                  };
                                  const next = [entry, ...(palettes ?? [])];
                                  setPalettes(next);
                                  native?.setPalettes?.(next, ctx).catch(() => { });
                                  setIsNewBgColorOpen(false);
                                  setNewBgHex("#ffffff");
                                  setNewBgName("");
                                  showToast?.("Background color added");
                                }}
                                className={BTN_PRIMARY}
                              >
                                Add
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* SETTINGS & ANALYTICS (unchanged behavior; minor visual polish) */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "controls" && (
                    // Most-used first. Two columns that flow like a masonry so a
                    // short card never sits beside a tall one with empty space.
                    <div className="md:columns-2 md:gap-4 [&>*]:break-inside-avoid [&>*]:mt-0 [&>*]:mb-4">
                      {/* Session basics */}
                      <div className={cardClass}>
                        <CardHeading title="Session Settings" description="How a single guest session runs." />
                        <div className="mt-2">
                          <SettingRow label="Countdown" description="Seconds counted down before each shot.">
                            <SettingStepper label="Countdown" value={countdown} onChange={setCountdown} min={1} max={30} suffix="sec" />
                          </SettingRow>

                          <SettingRow label="Shots per session" description="How many photos each guest session captures.">
                            <SettingStepper label="Shots per session" value={numberOfShots} onChange={setNumberOfShots} min={1} max={12} />
                          </SettingRow>

                          {/* Retake limit lived under Pricing, which is not what it
                              is — it governs the session, so it sits with it. */}
                          <SettingRow label="Retake limit" description="How many times a guest may reshoot. 0 means no retakes.">
                            <SettingStepper label="Retake limit" value={retakeLimit} onChange={setRetakeLimit} min={0} max={10} />
                          </SettingRow>

                          <SettingRow label="Enable custom screen timers" description="Override how long each booth screen stays up.">
                            <SettingToggle label="Enable custom screen timers" checked={timersEnabled} onChange={setTimersEnabled} />
                          </SettingRow>
                        </div>
                          <div className="mt-3">
                          <div className="mt-2 flex items-center gap-2">
                            <button
                              onClick={() => {
                                setScreenTimers({ ...screenTimers });
                                setTimersEnabled(true);
                                showToast("Using current timers for this event");
                              }}
                              className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:bg-slate-800 active:scale-[0.98]"
                            >
                              Use timers
                            </button>
                            <button
                              onClick={() => {
                                setScreenTimers({ ...DEFAULT_SCREEN_TIMERS });
                                setTimersEnabled(true);
                                showToast("Reset to default timers");
                              }}
                              className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:bg-slate-800 active:scale-[0.98]"
                            >
                              Reset
                            </button>
                          </div>
                        </div>
                        <div className="mt-2">
                          {Object.keys(screenTimers).map((k) => {
                            const meta = SCREEN_TIMER_LABELS[k] ?? { label: k, hint: "" };
                            return (
                              <SettingRow
                                key={k}
                                label={meta.label}
                                description={meta.hint}
                                disabled={!timersEnabled}
                              >
                                <SettingStepper
                                  label={meta.label}
                                  value={screenTimers[k]}
                                  min={5}
                                  max={300}
                                  step={5}
                                  suffix="sec"
                                  disabled={!timersEnabled}
                                  onChange={(v) => setScreenTimers((prev) => ({ ...prev, [k]: v }))}
                                />
                              </SettingRow>
                            );
                          })}
                        </div>
                        <p className="text-xs text-gray-600 dark:text-slate-400 mt-2">
                          When enabled, these timer values are saved into the current event; otherwise
                          global defaults apply.
                        </p>
                      </div>

                      {/* Mode */}
                      <div className={cardClass}>
                        <CardHeading title="Mode" description="Whether this event charges guests or runs as a paid rental." />
                        <div className="mt-2">
                          <SettingRow
                            label="Session mode"
                            description={anyProviderConfigured
                              ? "Rental skips payment entirely; Business collects payment before the session."
                              : "Rental skips payment entirely; Business collects payment before the session. Without a QR gateway, Business takes cash (by hand or with a bill acceptor)."}
                          >
                            <div className="flex items-center gap-2">
                              {anyProviderConfigured && activeProviderIsTest && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">Test Mode</span>
                              )}
                              <SettingSegmented
                                label="Session mode"
                                value={appMode}
                                onChange={setAppMode}
                                options={[
                                  { value: "rental", short: "Rental", label: "Rental" },
                                  {
                                    value: "business",
                                    short: "Business",
                                    label: "Business",
                                  },
                                ]}
                              />
                            </div>
                          </SettingRow>
                        </div>

                        {/* Guest consent */}
                      </div>

                      {/* Rental options */}
                      {appMode === "rental" && (
                        <>
                          <div className={cardClass}>
                            <CardHeading title="Rental timer" description="Close the booth automatically after a set time." />
                            <div className="mt-2">
                              <SettingRow label="Enable auto-close timer" description="The app closes this many hours after the session starts.">
                                <SettingToggle label="Enable auto-close timer" checked={rentalTimerEnabled} onChange={setRentalTimerEnabled} />
                              </SettingRow>
                              <SettingRow label="Close after" disabled={!rentalTimerEnabled}>
                                <SettingStepper label="Close after" value={rentalTimerHours} min={1} max={72} suffix="hrs" disabled={!rentalTimerEnabled} onChange={setRentalTimerHours} />
                              </SettingRow>
                            </div>

                            <div className="mt-5">
                              <CardHeading title="Session usage limit" description="Cap how many sessions this rental allows." />
                            </div>
                            <div className="mt-2">
                              <SettingRow label="Limit total sessions" description="The booth stops accepting new guests once the cap is reached.">
                                <SettingToggle label="Limit total sessions" checked={rentalSessionLimitEnabled} onChange={setRentalSessionLimitEnabled} />
                              </SettingRow>
                              <SettingRow label="Maximum sessions" disabled={!rentalSessionLimitEnabled}>
                                <SettingStepper label="Maximum sessions" value={rentalSessionLimit} min={1} max={999} step={5} disabled={!rentalSessionLimitEnabled} onChange={setRentalSessionLimit} />
                              </SettingRow>
                            </div>


                            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700">
                              <CardHeading title="Offline &amp; saving" description="How sessions are stored when the booth has no connection." />
                              {!storagePath && (
                                <p className="mt-1 text-xs text-amber-600">
                                  A storage path must be configured in Settings → Storage before offline mode can be enabled.
                                </p>
                              )}
                              <div className="mt-2 grid grid-cols-2 gap-2">
                                <label className={`inline-flex items-center gap-2 text-sm ${!storagePath ? "opacity-40 cursor-not-allowed" : ""}`}>
                                  <input
                                    type="checkbox"
                                    checked={offlineModeEnabled}
                                    disabled={!storagePath}
                                    onChange={(e) => setOfflineModeEnabled(e.target.checked)}
                                  />
                                  Offline mode
                                </label>
                                <label className={`text-xs text-gray-700 dark:text-slate-300 ${!offlineModeEnabled ? "opacity-40" : ""}`}>
                                  Auto-save target
                                  <select
                                    value={autoSaveTarget}
                                    disabled={!offlineModeEnabled}
                                    onChange={(e) => setAutoSaveTarget(e.target.value)}
                                    className={`${SURFACE_BG} ${SURFACE_BORDER} w-full ${INPUT_RADIUS} px-3 py-2 text-sm outline-none mt-1`}
                                  >
                                    <option value="local">Local storage</option>
                                    <option value="usb">USB drive</option>
                                  </select>
                                </label>
                                <label className="inline-flex items-center gap-2 text-sm col-span-2">
                                  <input
                                    type="checkbox"
                                    checked={endSessionSummaryEnabled}
                                    onChange={(e) => setEndSessionSummaryEnabled(e.target.checked)}
                                  />
                                  Show end-of-session summary
                                </label>
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      {/* Business options */}
                      {activeMain === "dashboard" && currentEvent && appMode === "business" && (
                        <>
                          <div className={cardClass}>
                            <CardHeading title="Payment" description="Which methods guests can pay with at the booth." />
                            <div className="mt-2">
                              <SettingRow label="Enable payment" description="Guests pay before their session starts.">
                                <SettingToggle label="Enable payment" checked={paymentEnabled} onChange={setPaymentEnabled} />
                              </SettingRow>
                              {/* Active gateway info */}
                              {!activeProvider ? (
                                <p className={`mt-2 text-xs ${paymentProviders?.cash ? "text-slate-500 dark:text-slate-400" : "text-amber-600"}`}>
                                  {anyProviderConfigured
                                    ? "A QR gateway is connected but not active. To offer QR payment too, go to Account → Business and choose it."
                                    : paymentProviders?.cash
                                      ? "Cash only. To offer QR payment too, connect a gateway in Account → Business."
                                      : "No QR gateway connected. Turn on Cash below to take cash, or connect a gateway in Account → Business."}
                                </p>
                              ) : (
                                <div className="mt-2 flex items-center gap-2">
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Via:</span>
                                  <span className="text-[11px] font-semibold text-slate-700 capitalize">{activeProvider}</span>
                                  {activeProviderIsTest && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">Test Mode</span>}
                                </div>
                              )}

                              <SettingRow label="Cash" description="Accept cash payments at the booth." disabled={!paymentEnabled}>
                                <SettingToggle
                                  label="Cash"
                                  checked={!!paymentProviders.cash}
                                  onChange={(v) => setPaymentProviders((prev) => ({ ...prev, cash: v }))}
                                />
                              </SettingRow>

                              {paymentEnabled && paymentProviders.cash && (
                                <div className="ml-1 border-l-2 border-slate-200 dark:border-slate-700 pl-3">
                                  <SettingRow
                                    label="Cash mode"
                                    description={pulseAcceptorReady
                                      ? `Pulse acceptor on this booth: ${currency} ${pulseAcceptorValue} per pulse. Hardware counts the money and continues by itself.`
                                      : cashHardwareDetected
                                        ? (cashHardwareDevices.length > 0 ? cashHardwareDevices.join(", ") : "Acceptor detected.")
                                        : "Manual: the operator confirms cash. For a pulse coin or bill acceptor, set it up in Booth setup → Integrations."}
                                  >
                                    <div className="flex items-center gap-2">
                                      <SettingSegmented
                                        label="Cash mode"
                                        value={cashMode}
                                        onChange={setCashMode}
                                        options={[
                                          { value: "manual", short: "Manual", label: "Manual" },
                                          {
                                            value: "hardware",
                                            short: "Hardware",
                                            label: "Hardware",
                                            disabled: !pulseAcceptorReady,
                                            disabledHint: "Set up a pulse acceptor in Booth setup → Integrations first",
                                          },
                                        ]}
                                      />
                                      <button
                                        type="button"
                                        disabled={cashHardwareDetecting}
                                        onClick={handleDetectCashHardware}
                                        className="text-[11px] text-blue-600 underline disabled:opacity-50"
                                      >
                                        {cashHardwareDetecting ? "Scanning…" : "Scan"}
                                      </button>
                                    </div>
                                  </SettingRow>
                                  <SettingRow
                                    label="Operator PIN"
                                    description={operatorPinHash
                                      ? "Staff enter this PIN at the booth to confirm cash. Guests can't confirm without it."
                                      : "Required to accept cash. Without a PIN, the booth can't confirm a cash payment."}
                                  >
                                    <div className="flex flex-col items-end gap-1">
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="password"
                                          inputMode="numeric"
                                          autoComplete="new-password"
                                          aria-label="Operator PIN"
                                          placeholder={operatorPinHash ? "New PIN" : "4–8 digits"}
                                          value={operatorPinDraft}
                                          maxLength={8}
                                          onChange={(e) => {
                                            setOperatorPinError("");
                                            setOperatorPinDraft(e.target.value.replace(/\D/g, "").slice(0, 8));
                                          }}
                                          className="w-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-sm"
                                        />
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            if (!isValidOperatorPin(operatorPinDraft)) {
                                              setOperatorPinError("Use 4 to 8 digits.");
                                              return;
                                            }
                                            try {
                                              setOperatorPinHash(await hashOperatorPin(operatorPinDraft));
                                              setOperatorPinDraft("");
                                              showToast("Operator PIN set for this event");
                                            } catch (err) {
                                              setOperatorPinError(err?.message || "Couldn't set the PIN.");
                                            }
                                          }}
                                          className="text-[11px] text-blue-600 underline"
                                        >
                                          {operatorPinHash ? "Change" : "Set PIN"}
                                        </button>
                                        {operatorPinHash && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setOperatorPinHash("");
                                              showToast("Operator PIN removed");
                                            }}
                                            className="text-[11px] text-slate-500 underline"
                                          >
                                            Remove
                                          </button>
                                        )}
                                      </div>
                                      {operatorPinError && <span className="text-[11px] text-red-600">{operatorPinError}</span>}
                                      {!operatorPinHash && !operatorPinError && (
                                        <span className="text-[11px] text-amber-600">No PIN set</span>
                                      )}
                                    </div>
                                  </SettingRow>
                                </div>
                              )}
                            </div>


                            <div className="mt-5">
                              <CardHeading title="Pricing" description="What guests pay for a session and for extra prints." />
                            </div>
                            <div className="mt-2">
                              <SettingRow
                                label="Currency"
                                description={currencyLockedTo
                                  ? `The prices below are in this currency. Only currencies ${gatewayName(currencyLockedTo)} can take are available.`
                                  : "The prices below are in this currency. With cash only, any currency works."}
                                htmlFor="price-currency"
                              >
                                <select
                                  id="price-currency"
                                  value={currency}
                                  onChange={(e) => setCurrency(e.target.value)}
                                  className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-72 px-3 py-2 text-sm`}
                                >
                                  {CURRENCY_GROUPS.map(([group, list]) => (
                                    <optgroup key={group} label={group}>
                                      {list.map(([code, name]) => {
                                        const usable = gatewaySupportsCurrency(currencyLockedTo, code);
                                        return (
                                          <option key={code} value={code} disabled={!usable && code !== currency}>
                                            {code} — {name}{usable ? "" : ` (not with ${gatewayName(currencyLockedTo)})`}
                                          </option>
                                        );
                                      })}
                                    </optgroup>
                                  ))}
                                </select>
                              </SettingRow>
                              {sessionPaymentProblem && (
                                <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                                  <svg className="mt-px h-4 w-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" /></svg>
                                  <span>{sessionPaymentProblem.message} Until then the booth won&apos;t start.</span>
                                </div>
                              )}
                              <SettingRow label="Price per session" description="Charged once per guest session." htmlFor="price-session">
                                <SettingNumber id="price-session" prefix={currency} min={0} step="0.01" width="w-28" value={pricePerSession} onChange={(v) => setPricePerSession(Number(v))} />
                              </SettingRow>

                              <SettingRow label="Allow extra copies" description="Guests can add paid copies on the frames screen. Off: every guest gets one print.">
                                <SettingToggle label="Allow extra copies" checked={extraCopiesEnabled} onChange={setExtraCopiesEnabled} />
                              </SettingRow>

                              <SettingRow label="Additional print price" description="Charged per extra copy beyond the included print." htmlFor="price-print" disabled={!extraCopiesEnabled}>
                                <SettingNumber id="price-print" prefix={currency} min={0} step="0.01" width="w-28" value={additionalPrintPrice} disabled={!extraCopiesEnabled} onChange={(v) => setAdditionalPrintPrice(Number(v))} />
                              </SettingRow>

                              <SettingRow label="Apply tax" description="Adds tax on top of the prices above.">
                                <SettingToggle label="Apply tax" checked={taxEnabled} onChange={setTaxEnabled} />
                              </SettingRow>

                              <SettingRow label="Tax rate" description="Percentage added at checkout." htmlFor="tax-rate" disabled={!taxEnabled}>
                                <SettingNumber id="tax-rate" suffix="%" min={0} step="0.01" value={taxRate} disabled={!taxEnabled} onChange={(v) => setTaxRate(Number(v))} />
                              </SettingRow>
                            </div>
                          </div>
                        </>
                      )}

                      <div className={cardClass}>
                        <CardHeading title="Guest Flow" description="What guests see before they start shooting." />
                        <div className="mt-1">
                          <SettingRow
                            label="Show consent screen before each session"
                            description="When off, guests go straight from welcome to template selection. Turn off only for private or pre-consented events."
                          >
                            <SettingToggle label="Show consent screen" checked={consentEnabled} onChange={setConsentEnabled} />
                          </SettingRow>
                          <SettingRow
                            label="Add your own disclaimer"
                            description="Your terms on the consent screen: venue rules, how photos are used, liability. The exact wording each guest agreed to is saved with their consent."
                            disabled={!consentEnabled}
                          >
                            <SettingToggle
                              label="Add your own disclaimer"
                              checked={guestExperience.disclaimer.enabled}
                              onChange={(v) => updateGuestExperience("disclaimer", { enabled: v })}
                            />
                          </SettingRow>
                        </div>

                        {consentEnabled && guestExperience.disclaimer.enabled && (
                          <div className="mt-2 space-y-3">
                            <SettingField
                              id="disclaimer-title"
                              label="Heading"
                              value={guestExperience.disclaimer.title}
                              placeholder="Terms of participation"
                              onChange={(v) => updateGuestExperience("disclaimer", { title: v })}
                            />
                            <label htmlFor="disclaimer-text" className="block">
                              <span className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                                <span>Disclaimer text</span>
                                <span className="tabular-nums text-slate-400">
                                  {guestExperience.disclaimer.text.length} / {MAX_DISCLAIMER_CHARS}
                                </span>
                              </span>
                              <textarea
                                id="disclaimer-text"
                                rows={6}
                                maxLength={MAX_DISCLAIMER_CHARS}
                                value={guestExperience.disclaimer.text}
                                placeholder="By using this booth, you agree that…"
                                onChange={(e) => updateGuestExperience("disclaimer", { text: e.target.value })}
                                className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} mt-1 w-full px-3 py-2 text-sm text-slate-700 dark:text-slate-200`}
                              />
                            </label>
                            <SettingRow
                              label="Guests must tick a box to agree"
                              description="The Allow button stays disabled until they tick it."
                            >
                              <SettingToggle
                                label="Guests must tick a box to agree"
                                checked={guestExperience.disclaimer.requireAgreement}
                                onChange={(v) => updateGuestExperience("disclaimer", { requireAgreement: v })}
                              />
                            </SettingRow>
                            {guestExperience.disclaimer.requireAgreement && (
                              <SettingField
                                id="disclaimer-agreement"
                                label="Tick-box wording"
                                value={guestExperience.disclaimer.agreementLabel}
                                placeholder="I have read and agree to the terms above."
                                onChange={(v) => updateGuestExperience("disclaimer", { agreementLabel: v })}
                              />
                            )}
                          </div>
                        )}
                      </div>

                      <div className={cardClass}>
                        <CardHeading
                          title="Guest survey"
                          description={`An optional screen after printing, with up to ${MAX_SURVEY_QUESTIONS} questions. Guests can skip it, and it moves on by itself after 30 seconds. Answers appear under Analytics.`}
                        />
                        <div className="mt-1">
                          <SettingRow label="Ask guests a short survey" description="Answers are saved on this PC first, so they are kept even without internet.">
                            <SettingToggle
                              label="Ask guests a short survey"
                              checked={guestExperience.survey.enabled}
                              onChange={(v) => updateGuestExperience("survey", { enabled: v })}
                            />
                          </SettingRow>
                        </div>

                        {guestExperience.survey.enabled && (
                          <div className="mt-2 space-y-3">
                            <SettingField
                              id="survey-title"
                              label="Survey heading"
                              value={guestExperience.survey.title}
                              placeholder="How was your experience?"
                              onChange={(v) => updateGuestExperience("survey", { title: v })}
                            />

                            {guestExperience.survey.questions.map((q, index, list) => (
                              <div key={q.id} className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Question {index + 1}</span>
                                  <select
                                    aria-label={`Question ${index + 1} type`}
                                    value={q.type}
                                    onChange={(e) => {
                                      const type = e.target.value;
                                      updateSurveyQuestions((qs) => qs.map((x) => (x.id === q.id
                                        ? { ...x, type, options: type === "choice" ? (x.options.length ? x.options : ["", ""]) : [] }
                                        : x)));
                                    }}
                                    className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} px-2 py-1 text-xs text-slate-700 dark:text-slate-200`}
                                  >
                                    {SURVEY_QUESTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                                  </select>
                                  <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                                    <input
                                      type="checkbox"
                                      checked={q.required}
                                      onChange={(e) => updateSurveyQuestions((qs) => qs.map((x) => (x.id === q.id ? { ...x, required: e.target.checked } : x)))}
                                    />
                                    Required
                                  </label>
                                  <div className="ml-auto flex gap-1">
                                    <button
                                      type="button"
                                      aria-label="Move up"
                                      disabled={index === 0}
                                      onClick={() => updateSurveyQuestions((qs) => {
                                        const next = [...qs];
                                        [next[index - 1], next[index]] = [next[index], next[index - 1]];
                                        return next;
                                      })}
                                      className="rounded-md border border-slate-200 dark:border-slate-600 px-2 py-0.5 text-xs text-slate-600 dark:text-slate-300 disabled:opacity-30"
                                    >
                                      ↑
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Move down"
                                      disabled={index === list.length - 1}
                                      onClick={() => updateSurveyQuestions((qs) => {
                                        const next = [...qs];
                                        [next[index + 1], next[index]] = [next[index], next[index + 1]];
                                        return next;
                                      })}
                                      className="rounded-md border border-slate-200 dark:border-slate-600 px-2 py-0.5 text-xs text-slate-600 dark:text-slate-300 disabled:opacity-30"
                                    >
                                      ↓
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => updateSurveyQuestions((qs) => qs.filter((x) => x.id !== q.id))}
                                      className="rounded-md border border-red-200 dark:border-red-800 px-2 py-0.5 text-xs text-red-600"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </div>
                                <SettingField
                                  id={`survey-${q.id}-prompt`}
                                  label="Question"
                                  value={q.prompt}
                                  placeholder={q.type === "rating" ? "How would you rate the booth?" : q.type === "choice" ? "How did you hear about us?" : "Anything we could do better?"}
                                  onChange={(v) => updateSurveyQuestions((qs) => qs.map((x) => (x.id === q.id ? { ...x, prompt: v.slice(0, 160) } : x)))}
                                />
                                {q.type === "choice" && (
                                  <div className="space-y-1.5">
                                    <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">Answers guests can pick (at least 2)</span>
                                    {q.options.map((option, oi) => (
                                      <div key={oi} className="flex gap-2">
                                        <input
                                          type="text"
                                          value={option}
                                          maxLength={60}
                                          placeholder={`Answer ${oi + 1}`}
                                          onChange={(e) => updateSurveyQuestions((qs) => qs.map((x) => (x.id === q.id
                                            ? { ...x, options: x.options.map((o, j) => (j === oi ? e.target.value : o)) }
                                            : x)))}
                                          className={`${SURFACE_BG} ${SURFACE_BORDER} ${INPUT_RADIUS} w-full px-3 py-1.5 text-sm text-slate-700 dark:text-slate-200`}
                                        />
                                        <button
                                          type="button"
                                          aria-label={`Remove answer ${oi + 1}`}
                                          disabled={q.options.length <= 2}
                                          onClick={() => updateSurveyQuestions((qs) => qs.map((x) => (x.id === q.id
                                            ? { ...x, options: x.options.filter((_, j) => j !== oi) }
                                            : x)))}
                                          className="rounded-md px-2 text-sm text-slate-400 hover:text-red-600 disabled:opacity-30"
                                        >
                                          ×
                                        </button>
                                      </div>
                                    ))}
                                    {q.options.length < MAX_CHOICE_OPTIONS && (
                                      <button
                                        type="button"
                                        onClick={() => updateSurveyQuestions((qs) => qs.map((x) => (x.id === q.id ? { ...x, options: [...x.options, ""] } : x)))}
                                        className="text-xs font-semibold text-blue-600 hover:underline"
                                      >
                                        + Add answer
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            ))}

                            {guestExperience.survey.questions.length < MAX_SURVEY_QUESTIONS ? (
                              <button
                                type="button"
                                className={BTN_SECONDARY}
                                onClick={() => updateSurveyQuestions((qs) => [...qs, newSurveyQuestion("rating")])}
                              >
                                Add question
                              </button>
                            ) : (
                              <p className="text-xs text-slate-500 dark:text-slate-400">{MAX_SURVEY_QUESTIONS} questions is the most a guest will answer at a booth.</p>
                            )}
                            {guestExperience.survey.questions.length === 0 && (
                              <p className="text-xs text-amber-600">Add at least one question, or guests will not see the survey.</p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className={cardClass}>
                        <CardHeading title="Photo Storage" description="Where guests can send their photos after the session." />
                        <div className="mt-1">
                          <SettingRow
                            label="Let guests choose where to save their photos"
                            description="Adds a choice screen after composition: studio gallery, your own storage, or print only."
                          >
                            <SettingToggle label="Let guests choose storage" checked={storageChoiceEnabled} onChange={setStorageChoiceEnabled} />
                          </SettingRow>

                          {storageChoiceEnabled && (
                            <div className="ml-5 border-l border-slate-100 dark:border-slate-700 pl-4">
                              <SettingRow
                                label="Hide QR gallery option from guests"
                                description="Removes the studio QR gallery from the choice screen."
                              >
                                <SettingToggle label="Hide QR gallery option" checked={galleryOptionDisabled} onChange={setGalleryOptionDisabled} />
                              </SettingRow>
                            </div>
                          )}
                        </div>
                        {/* Quick Connect: Google Drive & Dropbox */}
                        <div className="mt-4">
                          <div className="text-xs font-semibold text-slate-700 mb-2">Quick Connect</div>
                          <div className="flex flex-col gap-2">

                            {/* Google Drive */}
                            {cloudGoogleStatus.connected ? (
                              <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-3 py-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <svg viewBox="0 0 87.3 78" className="w-4 h-4 shrink-0" xmlns="http://www.w3.org/2000/svg"><path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/><path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47"/><path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335"/><path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/><path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/><path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/></svg>
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-green-800">Google Drive connected</div>
                                    <div className="text-[11px] text-green-700 truncate">{cloudGoogleStatus.email}</div>
                                  </div>
                                </div>
                                <button
                                  onClick={async () => {
                                    await native?.cloudGoogleDrive?.disconnect?.();
                                    setCloudGoogleStatus({ connected: false, email: null, loading: false });
                                  }}
                                  className="shrink-0 text-[11px] text-red-500 hover:text-red-700 font-medium ml-2"
                                >Disconnect</button>
                              </div>
                            ) : (
                              <button
                                disabled={cloudGoogleStatus.loading}
                                onClick={async () => {
                                  setCloudGoogleStatus((p) => ({ ...p, loading: true }));
                                  const res = await native?.cloudGoogleDrive?.connect?.();
                                  if (res?.ok) setCloudGoogleStatus({ connected: true, email: res.email, loading: false });
                                  else { alert(res?.error || "Google Drive connection failed."); setCloudGoogleStatus((p) => ({ ...p, loading: false })); }
                                }}
                                className="flex items-center gap-2.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:bg-slate-800 transition disabled:opacity-50"
                              >
                                <svg viewBox="0 0 87.3 78" className="w-4 h-4 shrink-0" xmlns="http://www.w3.org/2000/svg"><path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/><path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47"/><path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335"/><path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/><path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/><path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/></svg>
                                {cloudGoogleStatus.loading ? "Connecting…" : "Connect Google Drive"}
                              </button>
                            )}

                            {/* Dropbox */}
                            {cloudDropboxStatus.connected ? (
                              <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-3 py-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <svg viewBox="0 0 40 36" className="w-4 h-4 shrink-0" xmlns="http://www.w3.org/2000/svg"><path d="M10 0L0 6.5l10 6.5 10-6.5zM30 0L20 6.5l10 6.5 10-6.5zM0 19.5L10 26l10-6.5L10 13zM30 13l-10 6.5L30 26l10-6.5zM10 28.3L20 34.8l10-6.5-10-6.5z" fill="#0061FE"/></svg>
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-blue-800">Dropbox connected</div>
                                    <div className="text-[11px] text-blue-700 truncate">{cloudDropboxStatus.email}</div>
                                  </div>
                                </div>
                                <button
                                  onClick={async () => {
                                    await native?.cloudDropbox?.disconnect?.();
                                    setCloudDropboxStatus({ connected: false, email: null, loading: false });
                                  }}
                                  className="shrink-0 text-[11px] text-red-500 hover:text-red-700 font-medium ml-2"
                                >Disconnect</button>
                              </div>
                            ) : (
                              <button
                                disabled={cloudDropboxStatus.loading}
                                onClick={async () => {
                                  setCloudDropboxStatus((p) => ({ ...p, loading: true }));
                                  const res = await native?.cloudDropbox?.connect?.();
                                  if (res?.ok) setCloudDropboxStatus({ connected: true, email: res.email, loading: false });
                                  else { alert(res?.error || "Dropbox connection failed."); setCloudDropboxStatus((p) => ({ ...p, loading: false })); }
                                }}
                                className="flex items-center gap-2.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:bg-slate-800 transition disabled:opacity-50"
                              >
                                <svg viewBox="0 0 40 36" className="w-4 h-4 shrink-0" xmlns="http://www.w3.org/2000/svg"><path d="M10 0L0 6.5l10 6.5 10-6.5zM30 0L20 6.5l10 6.5 10-6.5zM0 19.5L10 26l10-6.5L10 13zM30 13l-10 6.5L30 26l10-6.5zM10 28.3L20 34.8l10-6.5-10-6.5z" fill="#0061FE"/></svg>
                                {cloudDropboxStatus.loading ? "Connecting…" : "Connect Dropbox"}
                              </button>
                            )}
                          </div>
                          {(cloudGoogleStatus.connected || cloudDropboxStatus.connected) && (
                            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">Photos save to <strong>Photuna Photos / {`<event name>`}</strong> in your connected account after each session.</p>
                          )}
                        </div>

                        <div className="mt-4 border-t border-slate-100 dark:border-slate-700 pt-4">
                          <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={operatorStorageEnabled}
                              onChange={(e) => setOperatorStorageEnabled(e.target.checked)}
                            />
                            Send via webhook (advanced)
                          </label>
                          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                            For custom servers, Make, or Zapier — photos sent via multipart POST.
                          </p>
                        </div>
                        {operatorStorageEnabled && (
                          <div className="mt-3 grid grid-cols-1 gap-3">
                            <label className="text-xs text-gray-700 dark:text-slate-300">
                              Label shown to guests
                              <input
                                type="text"
                                value={operatorStorageLabel}
                                onChange={(e) => setOperatorStorageLabel(e.target.value)}
                                placeholder="Our Gallery"
                                maxLength={60}
                                className={`${SURFACE_BG} ${SURFACE_BORDER} w-full ${INPUT_RADIUS} px-3 py-2 text-sm outline-none mt-1`}
                              />
                            </label>
                            <label className="text-xs text-gray-700 dark:text-slate-300">
                              Webhook URL (HTTPS)
                              <input
                                type="url"
                                value={operatorStorageUrl}
                                onChange={(e) => setOperatorStorageUrl(e.target.value)}
                                placeholder="https://your-server.com/photobooth-upload"
                                className={`${SURFACE_BG} ${SURFACE_BORDER} w-full ${INPUT_RADIUS} px-3 py-2 text-sm outline-none mt-1`}
                              />
                            </label>
                            <label className="text-xs text-gray-700 dark:text-slate-300">
                              API Key / Bearer token (optional)
                              <input
                                type="password"
                                value={operatorStorageApiKey}
                                onChange={(e) => setOperatorStorageApiKey(e.target.value)}
                                placeholder="sk-..."
                                className={`${SURFACE_BG} ${SURFACE_BORDER} w-full ${INPUT_RADIUS} px-3 py-2 text-sm outline-none mt-1`}
                              />
                              <span className="text-[10px] text-gray-400 dark:text-slate-500">Sent as Authorization: Bearer &lt;key&gt;</span>
                            </label>
                          </div>
                        )}

                        {/* Session settings */}
                      </div>


                    </div>
                  )}

                  {/* Guest flow: the booth screens in order, and where the movable ones go */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "flow" && (
                    <GuestFlowPanel
                      flow={guestFlow}
                      setFlow={setGuestFlow}
                      appMode={appMode}
                      payment={{
                        enabled: paymentEnabled,
                        setEnabled: setPaymentEnabled,
                        summary: `${PAYMENT_PROVIDER_LABELS[activeProvider] || "No online payment method set"} · ${fmtAmt(pricePerSession, currency)} per session`,
                      }}
                      consent={{ enabled: consentEnabled, setEnabled: setConsentEnabled }}
                      storage={{ enabled: storageChoiceEnabled, setEnabled: setStorageChoiceEnabled }}
                      survey={{
                        enabled: guestExperience.survey.enabled,
                        setEnabled: (v) => updateGuestExperience("survey", { enabled: v }),
                        questionCount: askableQuestions({ ...guestExperience, survey: { ...guestExperience.survey, enabled: true } }).length,
                      }}
                      camera={{ shots: numberOfShots, countdown, retakes: retakeLimit }}
                      templatesCount={currentEvent?.appliedTemplates?.length ?? 0}
                      timers={{ enabled: timersEnabled, values: screenTimers, defaults: DEFAULT_SCREEN_TIMERS }}
                      stickers={stickerCatalog.length ? {
                        available: stickerCatalog,
                        added: (currentEvent?.stickerPacks ?? []).map((p) => p?.key).filter(Boolean),
                        access: hasSignatureAccess(gating),
                        busyKey: stickerBusyKey,
                        onAdd: handleAddStickerPack,
                        onRemove: handleRemoveStickerPack,
                      } : null}
                      onOpenSection={(id) => setActiveSub(id)}
                    />
                  )}

                  {/* Sharing & Delivery */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "sharing" && (
                    <div className="space-y-4">

                      {/* Sharing Methods */}
                      <div className={cardClass}>
                        <div className="flex items-center justify-between">
                          <div>
                            <CardHeading title="Sharing Methods" description="How guests receive their photos and videos after each session." />
                          </div>
                        </div>
                        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">

                          {/* QR Code — powered by the online gallery, included with every plan */}
                          <div className={`flex items-start gap-3 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-3.5 transition ${galleryAddonEnabled ? "ring-1 ring-blue-200 border-blue-200" : ""}`}>
                            <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${galleryAddonEnabled ? "bg-blue-100 text-blue-600" : "bg-slate-100 text-slate-400 dark:text-slate-500"}`}>
                              <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 4a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1V4zm2 1v2h2V5H5zm-2 8a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1v-4zm2 1v2h2v-2H5zm8-10a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V4zm2 1v2h2V5h-2z" /></svg>
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between">
                                <CardHeading title="QR Code" description="Guests scan this to open their gallery." />
                                {galleryAddonEnabled ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-600">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Active
                                  </span>
                                ) : (
                                  <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">Needs an active plan</span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {galleryAddonEnabled
                                  ? "Guests scan a QR code on the final screen to view and download their photos and videos from their online gallery."
                                  : "The online gallery comes with every plan. Once your plan is active, the booth shows the gallery QR on the final screen automatically."}
                              </div>
                              {!galleryAddonEnabled && (
                                <button
                                  type="button"
                                  // Was setAccountTab("gallery") — no such tab has
                                  // ever existed, so this landed on a blank page.
                                  onClick={() => setActiveMain("subscription")}
                                  className="mt-2 text-xs font-bold text-blue-600 hover:text-blue-500"
                                >
                                  Go to Billing →
                                </button>
                              )}
                            </div>
                          </div>

                          {/* AirDrop — macOS only, planned */}
                          <div className={`flex items-start gap-3 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-3.5 opacity-80`}>
                            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:text-slate-500">
                              <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.858 15.355-5.858 21.213 0" /></svg>
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between">
                                <div className="text-sm font-semibold text-slate-600">AirDrop</div>
                                <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-500">Mac only</span>
                              </div>
                              <div className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">AirDrop delivery is limited to macOS booths and isn't available yet. It's disabled for now.</div>
                            </div>
                            <label className="relative inline-flex items-center cursor-not-allowed" title="Mac only — coming soon">
                              <input type="checkbox" className="sr-only peer" checked={false} disabled readOnly />
                              <div className="w-9 h-5 bg-slate-200 rounded-full opacity-60 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white dark:bg-slate-900 after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4" />
                            </label>
                          </div>

                          {/* Email — the guest types their address on the print screen */}
                          <div className={`flex items-start gap-3 ${SURFACE_BG} ${SURFACE_BORDER} ${SMALL_CARD_RADIUS} p-3.5 transition ${guestExperience.emailShare.enabled && galleryAddonEnabled ? "ring-1 ring-blue-200 border-blue-200" : ""}`}>
                            <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${guestExperience.emailShare.enabled && galleryAddonEnabled ? "bg-blue-100 text-blue-600" : "bg-slate-100 text-slate-400 dark:text-slate-500"}`}>
                              <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Email</div>
                                {!galleryAddonEnabled && (
                                  <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-600">Needs gallery</span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Adds &ldquo;Email me my photos&rdquo; beside the QR code, so guests can get their gallery link by email. Without internet, addresses wait on this booth PC, are sent when it reconnects, and are then deleted from the PC.
                              </div>
                            </div>
                            <SettingToggle
                              label="Email sharing"
                              checked={guestExperience.emailShare.enabled}
                              onChange={(v) => updateGuestExperience("emailShare", { enabled: v })}
                            />
                          </div>

                        </div>
                        <div className="mt-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                          QR and email sharing use your online gallery (included with every plan). AirDrop is in development and will be enabled automatically when ready.
                        </div>
                      </div>

                      {/* Delivery Flow */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className={cardClass}>
                          <div className="flex items-center gap-2">
                            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Delivery Screen</div>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">The wording on the last screen, where guests scan for their photos. Leave a field blank to use the built-in text, which follows the booth language.</div>
                          <div className="mt-4 space-y-3">
                            <label className="block text-xs text-gray-700 dark:text-slate-300">
                              Screen title
                              <input
                                type="text"
                                value={currentEvent?.sharing?.screenTitle ?? ""}
                                onChange={(e) => {
                                  const updated = { ...currentEvent, sharing: { ...(currentEvent.sharing || {}), screenTitle: e.target.value } };
                                  setCurrentEvent(updated);
                                }}
                                placeholder="We are now printing…"
                                className={`${SURFACE_BG} ${SURFACE_BORDER} w-full ${INPUT_RADIUS} px-3 py-2 text-sm outline-none mt-1 focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition`}
                              />
                            </label>
                            <label className="block text-xs text-gray-700 dark:text-slate-300">
                              Screen message
                              <textarea
                                value={currentEvent?.sharing?.screenMessage ?? ""}
                                onChange={(e) => {
                                  const updated = { ...currentEvent, sharing: { ...(currentEvent.sharing || {}), screenMessage: e.target.value } };
                                  setCurrentEvent(updated);
                                }}
                                placeholder="Thank you for choosing Studio Photuna. Scan the QR code to download your photos and clips."
                                rows={2}
                                className={`${SURFACE_BG} ${SURFACE_BORDER} w-full ${INPUT_RADIUS} px-3 py-2 text-sm outline-none mt-1 focus:border-blue-300 focus:ring-2 focus:ring-blue-100 transition resize-none`}
                              />
                            </label>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              How long this screen stays up is the <span className="font-medium text-slate-700 dark:text-slate-300">Printing</span> timer in{" "}
                              <button type="button" onClick={() => setActiveSub("controls")} className="font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400">Session → Screen timers</button>.
                            </p>
                          </div>
                        </div>

                        <div className={cardClass}>
                          <div className="flex items-center gap-2">
                            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">Guest Output</div>
                            <span title="Planned: the booth does not apply these yet." className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">Planned</span>
                          </div>
                          <div id="guest-output-note" className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">What guests receive in their online gallery. Not applied yet: today guests get the same full-quality PNG as the print, plus the motion clip when the event records one. Only the trial watermark is ever added.</div>
                          <fieldset disabled className="mt-2 opacity-60" aria-describedby="guest-output-note">
                            <SettingRow label="Output format" description="JPEG keeps files small; PNG keeps every pixel.">
                              <SettingSegmented
                                label="Output format"
                                value={currentEvent?.sharing?.outputFormat ?? "jpg"}
                                onChange={(v) => setCurrentEvent({ ...currentEvent, sharing: { ...(currentEvent.sharing || {}), outputFormat: v } })}
                                options={[
                                  { value: "jpg", short: "JPEG", label: "JPEG (smaller file size)" },
                                  { value: "png", short: "PNG", label: "PNG (lossless quality)" },
                                ]}
                              />
                            </SettingRow>

                            <SettingRow label="Image quality" description="Lower quality delivers faster over patchy event wifi.">
                              <SettingSegmented
                                label="Image quality"
                                value={currentEvent?.sharing?.imageQuality ?? "high"}
                                onChange={(v) => setCurrentEvent({ ...currentEvent, sharing: { ...(currentEvent.sharing || {}), imageQuality: v } })}
                                options={[
                                  { value: "original", short: "Original", label: "Original (full resolution)" },
                                  { value: "high", short: "High", label: "High (optimized)" },
                                  { value: "medium", short: "Medium", label: "Medium (web-friendly)" },
                                ]}
                              />
                            </SettingRow>

                            <SettingRow label="Include video in delivery" description="Sends the motion clip alongside the photos.">
                              <SettingToggle label="Include video in delivery" checked={currentEvent?.sharing?.includeVideo ?? true} onChange={(v) => setCurrentEvent({ ...currentEvent, sharing: { ...(currentEvent.sharing || {}), includeVideo: v } })} />
                            </SettingRow>

                            <SettingRow label="Add watermark to shared photos" description="Applies to shared copies only, not to prints.">
                              <SettingToggle label="Add watermark" checked={currentEvent?.sharing?.watermark ?? false} onChange={(v) => setCurrentEvent({ ...currentEvent, sharing: { ...(currentEvent.sharing || {}), watermark: v } })} />
                            </SettingRow>
                          </fieldset>
                        </div>
                      </div>

                    </div>
                  )}

                  {/* Analytics */}
                  {activeMain === "dashboard" && currentEvent && activeSub === "analytics" && (
                    <div className="space-y-5">

                      <GuestInsightsPanel
                        eventId={currentEvent.id}
                        eventName={currentEvent.name}
                        cardClass={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}
                      />

                      {/* ── KPI Overview ── */}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {[
                          { label: "Today", count: evDayCount, revenue: evDayRevenue },
                          { label: "This Week", count: evWeekCount, revenue: evWeekRevenue },
                          { label: "This Month", count: evMonthCount, revenue: evMonthRevenue },
                          { label: "Year to Date", count: evYtdCount, revenue: evYtdRevenue },
                        ].map(({ label, count, revenue }) => (
                          <div key={label} className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                            <div className="text-xs font-medium text-gray-500 dark:text-slate-400 mb-2">{label}</div>
                            <div className="text-2xl font-bold text-gray-900 dark:text-slate-100 tabular-nums leading-none">{count}</div>
                            <div className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5 mb-3">sessions</div>
                            <div className="h-px bg-slate-100 mb-3" />
                            <div className="text-base font-semibold text-blue-600 tabular-nums leading-none">{fmtAmt(revenue, evCurrency)}</div>
                            <div className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5">revenue</div>
                          </div>
                        ))}
                      </div>

                      {/* ── Row 3: Charts ── */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

                        {/* Hourly — today */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-gray-800">Sessions / Hour</div>
                          <div className="text-xs text-gray-400 dark:text-slate-500 mb-3">Today</div>
                          <div className="h-24 flex items-end gap-px">
                            {evHourlyData.map((v, i) => (
                              <div
                                key={i}
                                className="flex-1 rounded-sm bg-blue-500/70 hover:bg-blue-600 transition-colors"
                                style={{ height: `${(v / evMaxHourly) * 100}%`, minHeight: v > 0 ? 3 : 1 }}
                                title={`${v} session${v !== 1 ? "s" : ""} at ${i}:00`}
                              />
                            ))}
                          </div>
                          <div className="flex justify-between text-[10px] text-gray-400 dark:text-slate-500 mt-1.5">
                            <span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span>
                          </div>
                        </div>

                        {/* Daily — this week */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-gray-800">Sessions / Day</div>
                          <div className="text-xs text-gray-400 dark:text-slate-500 mb-3">This week</div>
                          <div className="h-24 flex items-end gap-1">
                            {evWeeklyData.map((v, i) => (
                              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                                <div className="w-full flex flex-col justify-end" style={{ height: 72 }}>
                                  <div
                                    className={`w-full rounded-sm transition-colors ${i === _nowAn.getDay() ? "bg-blue-600" : "bg-blue-300/70"}`}
                                    style={{ height: `${(v / evMaxWeekly) * 100}%`, minHeight: v > 0 ? 3 : 1 }}
                                    title={`${EV_DAY_LABELS[i]}: ${v} session${v !== 1 ? "s" : ""}`}
                                  />
                                </div>
                                <div className={`text-[10px] ${i === _nowAn.getDay() ? "text-blue-600 font-semibold" : "text-gray-400 dark:text-slate-500"}`}>
                                  {EV_DAY_LABELS[i]}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Daily — last 30 days */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-gray-800">Sessions / Day</div>
                          <div className="text-xs text-gray-400 dark:text-slate-500 mb-3">Last 30 days</div>
                          <div className="h-24 flex items-end gap-px">
                            {evLast30Data.map((v, i) => (
                              <div
                                key={i}
                                className="flex-1 rounded-sm bg-emerald-500/70 hover:bg-emerald-600 transition-colors"
                                style={{ height: `${(v / evMax30) * 100}%`, minHeight: v > 0 ? 3 : 1 }}
                                title={`${29 - i} day${29 - i !== 1 ? "s" : ""} ago: ${v} session${v !== 1 ? "s" : ""}`}
                              />
                            ))}
                          </div>
                          <div className="flex justify-between text-[10px] text-gray-400 dark:text-slate-500 mt-1.5">
                            <span>−30d</span><span>−15d</span><span>Today</span>
                          </div>
                        </div>
                      </div>

                      {/* ── Row 4: Performance + Template usage ── */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                        {/* All-time performance */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-gray-800 mb-3">All-Time Performance</div>
                          <div className="grid grid-cols-2 gap-3">
                            {[
                              { label: "Total Sessions", value: evTotalCount },
                              { label: "Total Revenue", value: fmtAmt(evTotalRevenue, evCurrency) },
                              { label: "Total Photos Taken", value: evTotalPhotos },
                              { label: "Avg Rev / Session", value: fmtAmt(evAvgRevPerSession, evCurrency) },
                              { label: "Avg Photos / Session", value: evAvgPhotosPerSession },
                              { label: "Completion Rate", value: `${evCompletionRate}%` },
                            ].map(({ label, value }) => (
                              <div key={label} className={smallCardClass}>
                                <div className="text-[11px] text-gray-500 dark:text-slate-400 leading-tight">{label}</div>
                                <div className="mt-1 text-lg font-bold text-gray-900 dark:text-slate-100 tabular-nums">{value}</div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Template usage */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-gray-800 mb-3">Top Templates Used</div>
                          {evTplEntries.length === 0 ? (
                            <div className="flex flex-col items-center justify-center h-32 text-gray-400 dark:text-slate-500 text-xs gap-2">
                              <svg className="w-8 h-8 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z" />
                              </svg>
                              No template usage data yet
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              {evTplEntries.map(([name, count]) => (
                                <div key={name}>
                                  <div className="flex items-center justify-between text-xs mb-1">
                                    <span className="text-gray-700 dark:text-slate-300 font-medium truncate max-w-[75%]">{name}</span>
                                    <span className="text-gray-500 dark:text-slate-400 tabular-nums ml-2">{count}×</span>
                                  </div>
                                  <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                                    <div
                                      className="h-full bg-blue-500 rounded-full transition-all"
                                      style={{ width: `${(count / evMaxTpl) * 100}%` }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* ── Row 5: Session Quality ── */}
                      <div>
                        <div className={`${SECTION_TITLE} mb-2`}>Session Quality</div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                          {[
                            { label: "Completed", value: evCompletedCount, sub: "sessions" },
                            { label: "Abandoned", value: evAbandonedCount, sub: "sessions" },
                            { label: "Completion Rate", value: `${evCompletionRate}%`, sub: "of all sessions" },
                            { label: "Avg Duration", value: evAvgDurationSec != null ? `${(evAvgDurationSec / 60).toFixed(1)} min` : "—", sub: "per session" },
                          ].map(({ label, value, sub }) => (
                            <div key={label} className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                              <div className="text-xs font-medium text-gray-500 dark:text-slate-400">{label}</div>
                              <div className="mt-2 text-2xl font-bold text-gray-900 dark:text-slate-100 tabular-nums">{value}</div>
                              <div className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5">{sub}</div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* ── Row 6: Connectivity split ── */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-gray-800 mb-3">Online vs Offline</div>
                          <div className="grid grid-cols-2 gap-3">
                            {[
                              { label: "Online Sessions", value: evOnlineCount, color: "text-emerald-600" },
                              { label: "Offline Sessions", value: evOfflineCount, color: "text-amber-600" },
                            ].map(({ label, value, color }) => (
                              <div key={label} className={smallCardClass}>
                                <div className="text-[11px] text-gray-500 dark:text-slate-400 leading-tight">{label}</div>
                                <div className={`mt-1 text-2xl font-bold tabular-nums ${color}`}>{value}</div>
                              </div>
                            ))}
                          </div>
                          {evTotalCount > 0 && (
                            <div className="mt-3 h-2 w-full rounded-full bg-gray-100 overflow-hidden">
                              <div
                                className="h-full bg-emerald-500 rounded-full transition-all"
                                style={{ width: `${Math.round((evOnlineCount / evTotalCount) * 100)}%` }}
                              />
                            </div>
                          )}
                        </div>

                        {/* Tone/Filter usage */}
                        <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                          <div className="text-sm font-semibold text-gray-800 mb-3">Tone / Filter Usage</div>
                          {Object.keys(evToneUsage).length === 0 ? (
                            <div className="text-xs text-gray-400 dark:text-slate-500 flex items-center justify-center h-16">No tone data yet</div>
                          ) : (
                            <div className="space-y-2">
                              {Object.entries(evToneUsage).sort((a,b) => b[1]-a[1]).slice(0,5).map(([tone, count]) => {
                                const maxTone = Math.max(...Object.values(evToneUsage));
                                return (
                                  <div key={tone}>
                                    <div className="flex items-center justify-between text-xs mb-0.5">
                                      <span className="text-gray-700 dark:text-slate-300 capitalize font-medium">{tone}</span>
                                      <span className="text-gray-500 dark:text-slate-400 tabular-nums">{count}×</span>
                                    </div>
                                    <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                                      <div className="h-full bg-blue-500 rounded-full" style={{ width: `${(count/maxTone)*100}%` }} />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* ── Row 7: Frame usage ── */}
                      <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                        <div className="text-sm font-semibold text-gray-800 mb-3">Frame Style Usage</div>
                        {Object.keys(evFrameUsage).length === 0 ? (
                          <div className="text-xs text-gray-400 dark:text-slate-500 flex items-center justify-center h-16">No frame data yet</div>
                        ) : (
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            {Object.entries(evFrameUsage).sort((a,b) => b[1]-a[1]).map(([frame, count]) => (
                              <div key={frame} className={smallCardClass}>
                                <div className="text-[11px] text-gray-500 dark:text-slate-400 capitalize">{frame}</div>
                                <div className="mt-1 text-xl font-bold text-gray-900 dark:text-slate-100 tabular-nums">{count}×</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* ── Row 8: Business revenue details (business mode only) ── */}
                      {!evIsRental && (
                        <div>
                          <div className={`${SECTION_TITLE} mb-2`}>Revenue Details</div>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            {[
                              { label: "Additional Prints", value: evTotalAdditionalPrints, sub: "total prints sold" },
                              { label: "Add-on revenue", value: fmtAmt(evAdditionalPrintRevenue, evCurrency), sub: "from extra prints" },
                              { label: "Tax collected", value: fmtAmt(evTotalTaxCollected, evCurrency), sub: "total tax" },
                              { label: "Avg Rev / Session", value: fmtAmt(evAvgRevPerSession, evCurrency), sub: "across all sessions" },
                            ].map(({ label, value, sub }) => (
                              <div key={label} className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                                <div className="text-xs font-medium text-gray-500 dark:text-slate-400">{label}</div>
                                <div className="mt-2 text-2xl font-bold text-blue-600 tabular-nums">{value}</div>
                                <div className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5">{sub}</div>
                              </div>
                            ))}
                          </div>

                          {/* Payment provider breakdown */}
                          {Object.keys(evProviderBreakdown).length > 0 && (
                            <div className={`mt-3 ${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} ${SHADOW_SOFT} p-4`}>
                              <div className="text-sm font-semibold text-gray-800 mb-3">Payment Provider Breakdown</div>
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                {Object.entries(evProviderBreakdown).sort((a,b) => b[1]-a[1]).map(([provider, count]) => (
                                  <div key={provider} className={smallCardClass}>
                                    <div className="text-[11px] text-gray-500 dark:text-slate-400 capitalize">{provider}</div>
                                    <div className="mt-1 text-xl font-bold text-gray-900 dark:text-slate-100 tabular-nums">{count} sessions</div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* User Analytics Dashboard */}
                      <div className="mt-8 border-t pt-8">
                        <div className={`${SECTION_TITLE} mb-4`}>Account Analytics</div>
                        <AnalyticsDashboard userId={identity.userId} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* QR Gallery modal */}
            {galleryQrModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
                  {/* Header */}
                  <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                    <div>
                      <div className="text-sm font-semibold text-gray-900 dark:text-slate-100">QR Gallery</div>
                      <div className="text-xs text-gray-400 dark:text-slate-500 mt-0.5 truncate max-w-xs">
                        {galleryQrModal.ev?.name || "Event"}
                      </div>
                    </div>
                    <button
                      onClick={() => setGalleryQrModal(null)}
                      className="rounded-full p-1.5 text-gray-400 dark:text-slate-500 hover:bg-gray-100 hover:text-gray-600 dark:text-slate-400 transition"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>

                  {/* Body */}
                  <div className="flex-1 overflow-y-auto px-5 py-5">
                    {galleryQrModal.loading && (
                      <div className="flex flex-col items-center justify-center py-12 gap-3 text-gray-400 dark:text-slate-500">
                        <svg className="w-6 h-6 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 12a8 8 0 018-8v8H4z" />
                        </svg>
                        <span className="text-xs">Setting up gallery…</span>
                      </div>
                    )}

                    {!galleryQrModal.loading && galleryQrModal.error && (
                      <div className="rounded-lg bg-red-50 border border-red-100 px-4 py-3 text-xs text-red-600">
                        {galleryQrModal.error}
                      </div>
                    )}

                    {!galleryQrModal.loading && galleryQrModal.eventQr && (
                      <div className="flex flex-col items-center gap-5">
                        {/* QR code */}
                        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-gray-100 shadow-sm">
                          <QRCodeSVG value={galleryQrModal.eventQr.qrUrl} size={160} />
                        </div>

                        {/* URL + actions */}
                        <div className="w-full rounded-xl border border-gray-100 bg-gray-50 dark:bg-slate-800 px-4 py-3 space-y-3">
                          <div className="text-xs font-medium text-gray-800 break-all leading-relaxed text-center">
                            {galleryQrModal.eventQr.qrUrl}
                          </div>
                          {galleryQrModal.eventQr.expiresAt && (
                            <div className="text-[10px] text-gray-400 dark:text-slate-500 text-center">
                              Expires {new Date(galleryQrModal.eventQr.expiresAt).toLocaleDateString()}
                            </div>
                          )}
                          <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                            <button
                              onClick={() => { navigator.clipboard?.writeText(galleryQrModal.eventQr.qrUrl); showToast?.("Gallery link copied!"); }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 transition"
                            >
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                              Copy link
                            </button>
                            <button
                              onClick={async () => {
                                try {
                                  const dataUrl = await QRCodeLib.toDataURL(galleryQrModal.eventQr.qrUrl, { width: 512, margin: 2 });
                                  const a = document.createElement("a");
                                  a.href = dataUrl;
                                  a.download = `gallery-qr-${galleryQrModal.eventQr.slug || "event"}.png`;
                                  a.click();
                                } catch { showToast?.("Failed to download QR"); }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-50 dark:bg-slate-800 transition"
                            >
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                              Download QR
                            </button>
                            <button
                              onClick={() => { window.system?.openExternal?.(galleryQrModal.eventQr.qrUrl); }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-50 dark:bg-slate-800 transition"
                            >
                              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                              Open
                            </button>
                          </div>
                        </div>

                        <div className="text-[10px] text-gray-400 dark:text-slate-500 text-center">
                          Share this QR with your guests — all session photos from this event will appear here.
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-end">
                    <button
                      onClick={() => setGalleryQrModal(null)}
                      className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-1.5 text-xs font-semibold text-gray-600 dark:text-slate-400 hover:bg-gray-50 dark:bg-slate-800 transition"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Delete confirmation modal */}
            {deleteTarget && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
                <div className={`${SURFACE_BG} ${SURFACE_BORDER} ${CARD_RADIUS} shadow-xl p-6 w-full max-w-sm`}>
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0 w-9 h-9 rounded-full bg-red-50 flex items-center justify-center">
                      <svg className="w-4 h-4 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">Delete {deleteTarget.type}?</div>
                      <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 leading-relaxed">
                        <span className="font-medium text-gray-700 dark:text-slate-300">{deleteTarget.name}</span> will be permanently removed. This cannot be undone.
                      </p>
                    </div>
                  </div>
                  <div className="mt-5 flex items-center justify-end gap-3">
                    <button
                      onClick={() => setDeleteTarget(null)}
                      className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 dark:bg-slate-800"
                    >
                      Cancel
                    </button>

                    <button
                      onClick={async () => {
                        if (!deleteTarget) return;

                        try {
                          if (deleteTarget.type === "event") {
                            // Record it first, or other devices still holding the event bring it back.
                            recordSettingsDeletion("events", deleteTarget.id);
                            const nextEvents = events.filter((e) => e.id !== deleteTarget.id);
                            await persistEvents(nextEvents);
                            // Push immediately so Supabase reflects the deletion before any
                            // restart. Without this the debounced push can be lost on exit,
                            // and the next pullSettings re-adds the event as "only in
                            // Supabase" — making the deleted event reappear.
                            pushSettingsNow({ events: nextEvents });

                            if (currentEvent?.id === deleteTarget.id) {
                              setCurrentEvent(null);
                              setActiveMain("events");
                            }

                            // Delete all Supabase storage objects and gallery rows for this event.
                            // Fire-and-forget — don't block the UI on a network call.
                            native?.cleanupEventStorage?.(deleteTarget.id)
                              ?.catch((err) => console.warn("[AdminDashboard] event storage cleanup failed:", err));

                            showToast("Event deleted");
                          }

                          else if (deleteTarget.type === "template") {
                            recordSettingsDeletion("templates", deleteTarget.id);
                            const nextTemplates = templates.filter((t) => t.id !== deleteTarget.id);

                            const nextEvents = events.map((ev) => {
                              const copy = JSON.parse(JSON.stringify(ev));
                              copy.appliedTemplates = (copy.appliedTemplates ?? []).filter(
                                (at) => at.id !== deleteTarget.id
                              );
                              return copy;
                            });

                            await persistTemplates(nextTemplates);
                            await persistEvents(nextEvents);
                            // Push immediately so Supabase reflects the deletion before any
                            // page refresh — prevents pullSettings from re-adding the item.
                            pushSettingsNow({ templates: nextTemplates, events: nextEvents });

                            showToast("Template deleted and removed from events");
                          }

                          else if (deleteTarget.type === "frame") {
                            recordSettingsDeletion("frames", deleteTarget.id);
                            const nextFrames = frames.filter((f) => f.id !== deleteTarget.id);

                            const nextEvents = events.map((ev) => {
                              const copy = JSON.parse(JSON.stringify(ev));
                              copy.appliedFrames = (copy.appliedFrames ?? []).filter(
                                (af) => af.id !== deleteTarget.id
                              );
                              return copy;
                            });

                            await persistFrames(nextFrames);
                            await persistEvents(nextEvents);
                            pushSettingsNow({ frames: nextFrames, events: nextEvents });

                            showToast("Frame deleted and removed from events");
                          }

                          else if (deleteTarget.type === "bgColor") {
                            recordSettingsDeletion("palettes", deleteTarget.id);
                            const nextPalettes = (palettes ?? []).filter((p) => p.id !== deleteTarget.id);

                            const nextEvents = (events ?? []).map((ev) => {
                              const copy = JSON.parse(JSON.stringify(ev));
                              const before = copy.appliedBgColors ?? [];

                              copy.appliedBgColors = before.filter((c) => c.id !== deleteTarget.id);

                              if (before.length > 0 && copy.appliedBgColors.length === 0) {
                                copy.appliedFrames = (copy.appliedFrames ?? []).map((f) => {
                                  if (!f.useBgColor) return f;
                                  return {
                                    ...f,
                                    useBgColor: false,
                                    palette: null,
                                    selectedColor: null,
                                  };
                                });
                              }

                              return copy;
                            });

                            await persistPalettes(nextPalettes);
                            await persistEvents(nextEvents);

                            if (selectedBgColorId === deleteTarget.id) {
                              setSelectedBgColorId(null);
                              try {
                                await native?.setAppearance?.(
                                  {
                                    headerFont,
                                    generalFont,
                                    headerFontColor,
                                    generalFontColor,
                                    bgColor,
                                    logoPath: logoPath?.url ?? null,
                                    logoSize,
                                    backgroundMediaPath: backgroundMediaPath?.url ?? null,
                                    backgroundMediaName: backgroundMediaPath?.name ?? null,
                                    backgroundMediaMime: backgroundMediaPath?.mime ?? null,
                                    backgroundType,
                                    boothName,
                                    boothSlogan,
                                    buttonBgColor,
                                    buttonHoverColor,
                                    buttonFont,
                                    buttonFontColor,
                                    startButtonHidden,
                                    startButtonText,
                                    selectedBgColorId: null,
                                  },
                                  ctx
                                );
                              } catch { }
                            }

                            showToast("Background color deleted");
                          }
                        } finally {
                          setDeleteTarget(null);
                        }
                      }}
                      className="inline-flex items-center justify-center rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Toast */}
            {toast && (
              <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-2 rounded-full bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-[0_8px_30px_rgba(15,23,42,0.25)]">
                <svg className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
                {toast}
              </div>
            )}

            <OnboardingTour
              run={runTour && !holdOnboardingTour}
              eventsCount={events.length}
              currentSection={activeMain}
              onNavigate={setActiveMain}
              onFinish={() => {
                setRunTour(false);
                native?.setMetaFlag?.({ key: "onboarding-tour-v1", value: true }).catch(() => {});
              }}
            />
          </main>
        </div>
      </div>
    </div>
    </div>
  );
}