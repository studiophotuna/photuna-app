// Development-only demo: the operator app with a pretend account and example
// events, and the guest booth with a pretend camera (src/dev/demoBooth.js), for
// trying the app when sign-in or the server is unavailable.
//
// Loaded only from `npm start` / `react-scripts start` with `?demo` in the
// address (see index.js). Production builds remove that branch, so this file is
// never part of the installed app. Nothing here talks to the server: account,
// plan and events are made up, and saves stay in memory until the page reloads.
import React, { useState } from "react";
import { HashRouter } from "react-router-dom";
import { AuthCtx } from "../context/AuthContext";
import { LicenseCtx } from "../context/LicenseContext";
import AdminDashboard from "../screens/AdminDashboard";
import PhotoBooth from "../screens/PhotoBooth";
import { installDemoCamera, makeDemoBoothApi } from "./demoBooth";
import supabase from "../services/supabase";
import { DEFAULT_TEMPLATES, DEFAULT_FRAMES } from "../data/defaultTemplates";
import { DEFAULT_GUEST_EXPERIENCE, newSurveyQuestion } from "../utils/guestExperience";

// The server is unavailable by design here: fail its requests straight away
// instead of letting them hang.
const realFetch = window.fetch.bind(window);
window.fetch = (url, opts) => {
  if (!String(url).includes("supabase")) return realFetch(url, opts);
  // ?sigdir=/some/path serves Signature Collection downloads from a local
  // folder, so applying a design can be tried without the server.
  const sig = String(url).match(/\/storage\/v1\/object\/(?:authenticated\/)?signature-frames\/v1\/[^/]+\/([^/?]+)/);
  const sigDir = new URLSearchParams(window.location.search).get("sigdir");
  if (sig && sigDir) return realFetch(`${sigDir}/${sig[1]}`);
  console.warn("[demo] blocked server request:", String(url).replace(/^https?:\/\/[^/]+/, "").slice(0, 120));
  return Promise.reject(new TypeError("Demo mode: no server"));
};

// Live updates (settings sync, remote booth commands) use a realtime
// WebSocket, which the fetch block above does not cover. Every demo visitor
// would otherwise hold one of the project's limited realtime connections.
// The shared client picked up the browser's WebSocket before this file ran,
// so its realtime connection is switched off directly: channels can still be
// created, they just never connect.
supabase.realtime.connect = () => {};
supabase.realtime.disconnect?.();

// Templates with every built-in frame that fits their layout attached, so the
// booth's frame step has frames to swipe through.
const DEMO_TEMPLATES = DEFAULT_TEMPLATES.map((tpl) => ({
  ...tpl,
  previewMeta: {
    ...tpl.previewMeta,
    attachedFrameIds: DEFAULT_FRAMES.filter((f) => f.previews?.[tpl.previewMeta?.layout]).map((f) => f.id),
  },
}));

const now = Date.now();
const day = 86400000;
const iso = (offsetDays) => new Date(now + offsetDays * day).toISOString().slice(0, 10);
const mkSessions = (n, seed) =>
  Array.from({ length: n }, (_, i) => ({
    id: `demo-${seed}-${i}`,
    createdAt: new Date(now - ((i * 7919) % 6) * day - i * 3600000).toISOString(),
    photosCount: 4,
    completed: true,
  }));

// In-memory stores. Reads return the latest write, so edits show up while you click around.
const store = {
  events: [
    { id: "demo-1", name: "Reyes Corporate Year-End", date: iso(7), created: iso(-10), notes: "Ballroom B, 6pm to 11pm",
      // One guest paid, then left at the camera: shows the operator notice.
      sessions: [{ id: "demo-paid-left", createdAt: new Date(now - 2 * 3600000).toISOString(), completed: false, lastStep: "PHOTO", paidUnfinished: true }],
      settings: {
        appMode: "business",
        // Four shots fill the four-slot strip, so "skip screens with nothing to choose" can show.
        numberOfShots: 4,
        countdown: 3,
        // Cash is offered next to the QR, as on a real booth with both set up.
        // ?demo&gateway=stripe&cash=0 reproduces a gateway that can't take PHP.
        business: {
          paymentEnabled: true,
          // Online QR payment by default, with a dummy QR (demoBooth.js). ?gateway= (empty)
          // leaves cash only; ?gateway=stripe&cash=0 reproduces a gateway that can't take PHP.
          activeProvider: new URLSearchParams(window.location.search).get("gateway") ?? "paymongo",
          payment: { providers: { cash: new URLSearchParams(window.location.search).get("cash") !== "0" }, cashMode: "manual" },
          pricing: { model: "perSession", pricePerSession: 150, additionalPrintPrice: 50, currency: "PHP" },
        },
        guestExperience: {
          ...DEFAULT_GUEST_EXPERIENCE,
          survey: {
            ...DEFAULT_GUEST_EXPERIENCE.survey,
            enabled: true,
            questions: [
              { ...newSurveyQuestion("rating"), prompt: "How was your booth experience?" },
              { ...newSurveyQuestion("choice"), prompt: "How did you hear about us?", options: ["Friend", "Social media", "At the venue"] },
            ],
          },
        },
      },
      appliedTemplates: DEMO_TEMPLATES.slice(0, 3), appliedFrames: DEFAULT_FRAMES },
    { id: "demo-2", name: "Santos–Reyes Wedding", date: iso(-1), created: iso(-20), sessions: mkSessions(42, 1),
      settings: { appMode: "rental" }, appliedTemplates: DEMO_TEMPLATES.slice(0, 2), appliedFrames: [] },
    { id: "demo-3", name: "Dela Cruz Debut", date: iso(21), created: iso(-5), sessions: [], settings: {}, appliedTemplates: [], appliedFrames: [] },
    { id: "demo-4", name: "BGC Pop-up Market", date: iso(-35), created: iso(-50), sessions: mkSessions(9, 2), settings: {}, appliedTemplates: [], appliedFrames: [] },
  ],
  templates: DEMO_TEMPLATES,
  frames: DEFAULT_FRAMES,
  tones: [],
  palettes: [],
};
// A real event's look is saved from the dashboard's Appearance page, so it always
// carries the dashboard defaults (white, blue buttons, Inter). Without this the
// booth would fall back to its own built-in dark theme, which no real event shows.
const DEMO_APPEARANCE = {
  _brandingSaved: true,
  boothName: "Studio Photuna",
  boothSlogan: "Ahead of the moment.",
  headerFont: "Inter",
  generalFont: "Inter",
  buttonFont: "Inter",
  headerFontColor: "#111827",
  generalFontColor: "#374151",
  bgColor: "#ffffff",
  buttonBgColor: "#2563eb",
  buttonHoverColor: "#5348ff",
  buttonFontColor: "#ffffff",
  backgroundType: "media",
  logoPath: null,
  backgroundMediaPath: null,
  startButtonHidden: false,
  startButtonText: "Tap to Start",
};
store.events = store.events.map((ev) => ({ appearance: { ...DEMO_APPEARANCE }, ...ev }));
// Reachable from the console so a test can change a running demo booth's event.
window.__demoStore = store;
const ok = (extra = {}) => Promise.resolve({ ok: true, ...extra });

const bridge = window.electron || (window.electron = {});
Object.assign(bridge, {
  getEvents: async () => store.events,
  setEvents: async (v) => { if (Array.isArray(v)) store.events = v; return { ok: true }; },
  getTemplates: async () => store.templates,
  setTemplates: async (v) => { if (Array.isArray(v)) store.templates = v; return { ok: true }; },
  getFrames: async () => store.frames,
  setFrames: async (v) => { if (Array.isArray(v)) store.frames = v; return { ok: true }; },
  getTones: async () => store.tones,
  setTones: async (v) => { if (Array.isArray(v)) store.tones = v; return { ok: true }; },
  getPalettes: async () => store.palettes,
  setPalettes: async (v) => { if (Array.isArray(v)) store.palettes = v; return { ok: true }; },
  getIdentity: async () => ({ username: "Demo Studio", userId: "demo" }),
  getCurrentEventId: async () => null,
  setCurrentEventId: () => ok(),
  getActiveMain: async () => null,
  getMetaFlag: async () => true,
  getAccountPreferences: async () => ({ ok: true, preferences: { theme: "system", desktopNotifications: false, autosave: false } }),
  saveAccountPreferences: () => ok(),
});

// The guest booth: a pretend camera and pretend printing, saving and payment.
const boothApi = makeDemoBoothApi(store);
window.api = boothApi;
// Booth functions replace the browser's iPad stand-ins (which upload to the
// server). Both sides read the same in-memory store. The dashboard keeps its
// "no event open" answer for the current event.
boothApi.__keys.filter((k) => k !== "getCurrentEventId").forEach((k) => { bridge[k] = boothApi[k]; });
installDemoCamera();

const user = { id: "demo-user", email: "demo@studiophotuna.local", user_metadata: { full_name: "Demo Studio" } };
const auth = {
  user,
  profile: { full_name: "Demo Studio" },
  loading: false,
  login: async () => {}, loginWithGoogle: async () => {}, register: async () => ({}),
  resendConfirmation: async () => {}, sendPasswordReset: async () => {},
  logout: () => { window.location.href = window.location.pathname; },
};
// ?demo&plan=trial|monthly|yearly&provider=paddle previews each Billing state.
const demoQuery = new URLSearchParams(window.location.search);
const demoPlan = ["trial", "monthly", "yearly"].includes(demoQuery.get("plan")) ? demoQuery.get("plan") : "yearly";
const license = {
  license: {
    active: true, plan: demoPlan, state: "active",
    expiresAt: new Date(Date.now() + 200 * 86400000).toISOString(),
    paymentProvider: demoQuery.get("provider") || null, autoRenews: demoQuery.get("provider") === "paddle",
  },
  signedLicense: null, publicKey: null,
  gating: { allow: true, active: true, plan: demoPlan, galleryEnabled: true },
  loading: false,
  refreshLicense: async () => {}, deviceLimit: 5, deviceSeat: { used: 1, limit: 5 }, refreshDeviceSeat: async () => {},
};

function DemoBanner() {
  return (
    <div
      role="status"
      style={{ position: "fixed", right: 12, bottom: 12, zIndex: 9999, padding: "6px 12px", borderRadius: 999,
        background: "#0f172a", color: "#fff", font: "500 12px system-ui, sans-serif", opacity: 0.85, pointerEvents: "none" }}
    >
      Demo mode · example data · changes are not saved
    </div>
  );
}

function ExitBoothButton({ onExit }) {
  return (
    <button
      type="button"
      onClick={onExit}
      style={{ position: "fixed", left: 12, bottom: 12, zIndex: 9999, padding: "8px 14px", borderRadius: 999, border: 0,
        background: "rgba(15,23,42,0.85)", color: "#fff", font: "600 13px system-ui, sans-serif", cursor: "pointer" }}
    >
      ← Exit booth
    </button>
  );
}

export default function DemoMode() {
  // The event the booth is running, or null for the dashboard.
  const [boothEvent, setBoothEvent] = useState(null);
  return (
    <AuthCtx.Provider value={auth}>
      <LicenseCtx.Provider value={license}>
        {boothEvent ? (
          <>
            <PhotoBooth frames={store.frames} initialEvent={boothEvent} onShortcut={() => {}} onExit={() => setBoothEvent(null)} />
            <ExitBoothButton onExit={() => setBoothEvent(null)} />
          </>
        ) : (
          <HashRouter>
            <AdminDashboard onLogout={auth.logout} onStartPhotobooth={(ev) => setBoothEvent(ev)} />
          </HashRouter>
        )}
        <DemoBanner />
      </LicenseCtx.Provider>
    </AuthCtx.Provider>
  );
}
