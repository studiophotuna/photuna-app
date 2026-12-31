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
import AdminDashboard, { DEFAULT_SCREEN_TIMERS } from "../screens/AdminDashboard";
import lazyWithRetry from "../utils/lazyWithRetry";
import { installDemoCamera, makeDemoBoothApi } from "./demoBooth";
import DemoCashAcceptor, { installDemoCashAcceptor } from "./DemoCashAcceptor";
import { STICKER_PACKS } from "../data/stickerPacks.generated";
import supabase from "../services/supabase";
import { SIGNATURE_DESIGNS, buildSignatureTemplate, buildSignatureFrame, signatureFrames, signatureTemplateId } from "../lib/signatureCollection";
import demoLogo from "./demo-assets/logo-dark.png";
import demoWelcomeBackground from "./demo-assets/welcome-paper.jpg";
import { DEFAULT_GUEST_EXPERIENCE, newSurveyQuestion } from "../utils/guestExperience";

// The server is unavailable by design here: fail its requests straight away
// instead of letting them hang.
const realFetch = window.fetch.bind(window);
window.fetch = (url, opts) => {
  if (!String(url).includes("supabase")) return realFetch(url, opts);
  // ?sigdir=/some/path serves Signature Collection downloads from a local
  // folder, so applying a design can be tried without the server.
  const sig = String(url).match(/\/storage\/v1\/object\/(?:authenticated\/)?signature-frames\/(?:[^/?]+\/)*([^/?]+)/);
  const sigDir = new URLSearchParams(window.location.search).get("sigdir");
  if (sig && sigDir) return realFetch(`${sigDir}/${sig[1]}`);
  // Otherwise the demo's own half-resolution copies (see SIGNATURE_DEMO_URLS).
  if (sig && SIGNATURE_DEMO_URLS[sig[1]]) return realFetch(SIGNATURE_DEMO_URLS[sig[1]]);
  if (sig && STICKER_DEMO_URLS[sig[1]]) return realFetch(STICKER_DEMO_URLS[sig[1]]);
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

// Booth screens pass media paths through normalizeToFileUrl(), which turns a
// relative path into file://. Full http(s) URLs pass through unchanged.
const absoluteUrl = (u) => new URL(u, window.location.href).href;

// The Signature Collection, at half resolution: sharp on screen, not print
// quality, so the public demo does not give the paid files away. Copies live in
// ./signature-demo, written by scripts/generate-signature-collection.js and
// named after each design's key.
const signatureFiles = require.context("./signature-demo", false, /\.png$/);
const SIGNATURE_DEMO_URLS = Object.fromEntries(
  signatureFiles.keys().map((k) => [k.replace("./", ""), absoluteUrl(signatureFiles(k))])
);
// Sticker packs, at demo size (scripts/generate-sticker-packs.js writes them).
// The Corporate event has every pack added and its Stickers step on.
const stickerFiles = require.context("./sticker-demo", false, /\.png$/);
const STICKER_DEMO_URLS = Object.fromEntries(
  stickerFiles.keys().map((k) => [k.replace("./", ""), absoluteUrl(stickerFiles(k))])
);
const DEMO_STICKER_PACKS = STICKER_PACKS
  .map((p) => ({
    key: p.key,
    name: p.name,
    stickers: p.stickers
      .map((s) => ({ key: s.key, name: s.name, width: s.width, height: s.height, src: STICKER_DEMO_URLS[`${s.key}.png`], thumb: s.thumbnailDataUrl }))
      .filter((s) => s.src),
  }))
  .filter((p) => p.stickers.length);

const SIG_TEMPLATES = SIGNATURE_DESIGNS.map(buildSignatureTemplate);
// Every style of every design, tagged with its design so events can pick them.
const SIG_FRAMES = SIGNATURE_DESIGNS
  .flatMap((d) => signatureFrames(d).map((fr) => ({ ...buildSignatureFrame(d, SIGNATURE_DEMO_URLS[fr.storagePath.split("/").pop()], fr), designKey: d.key })))
  .filter((fr) => Object.values(fr.previews)[0]?.originalDataUrl);
const sigTemplates = (keys) => SIG_TEMPLATES.filter((t) => keys.some((k) => t.id === signatureTemplateId({ key: k })));
const sigFrames = (keys) => SIG_FRAMES.filter((fr) => keys.includes(fr.designKey)).map(({ designKey, ...fr }) => fr);
const CORPORATE_DESIGNS = ["edition-onyx", "maison-chrome", "edition-alloy", "edition-noir", "edition-corvus", "atelier-studio-photuna-2x6-4"];
const WEDDING_DESIGNS = ["maison-ecru", "edition-perla", "edition-plume", "edition-fleur"];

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
        // Cash is offered next to the QR, as on a real booth with both set up.
        // ?demo&gateway=stripe&cash=0 reproduces a gateway that can't take PHP.
        business: {
          paymentEnabled: true,
          // Online QR payment by default, with a dummy QR (demoBooth.js). ?gateway= (empty)
          // leaves cash only; ?gateway=stripe&cash=0 reproduces a gateway that can't take PHP.
          activeProvider: new URLSearchParams(window.location.search).get("gateway") ?? "paymongo",
          // Cash goes through an on-screen coin and bill acceptor (DemoCashAcceptor),
          // as on a booth with one installed. ?cashmode=manual shows attendant cash.
          payment: {
            providers: { cash: new URLSearchParams(window.location.search).get("cash") !== "0" },
            cashMode: new URLSearchParams(window.location.search).get("cashmode") === "manual" ? "manual" : "hardware",
          },
          pricing: { model: "perSession", pricePerSession: 150, additionalPrintPrice: 50, currency: "PHP" },
        },
        ...(DEMO_STICKER_PACKS.length ? { guestFlow: { stickers: true } } : {}),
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
      appliedTemplates: sigTemplates(CORPORATE_DESIGNS), appliedFrames: sigFrames(CORPORATE_DESIGNS), stickerPacks: DEMO_STICKER_PACKS },
    { id: "demo-2", name: "Santos–Reyes Wedding", date: iso(-1), created: iso(-20), sessions: mkSessions(42, 1),
      settings: { appMode: "rental" }, appliedTemplates: sigTemplates(WEDDING_DESIGNS), appliedFrames: sigFrames(WEDDING_DESIGNS) },
    { id: "demo-3", name: "Dela Cruz Debut", date: iso(21), created: iso(-5), sessions: [], settings: {}, appliedTemplates: [], appliedFrames: [] },
    { id: "demo-4", name: "BGC Pop-up Market", date: iso(-35), created: iso(-50), sessions: mkSessions(9, 2), settings: {}, appliedTemplates: [], appliedFrames: [] },
  ],
  templates: SIG_TEMPLATES,
  frames: SIG_FRAMES.map(({ designKey, ...fr }) => fr),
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
  logoPath: absoluteUrl(demoLogo),
  backgroundMediaPath: absoluteUrl(demoWelcomeBackground),
  startButtonHidden: false,
  startButtonText: "Tap to Start",
};
// Saving an event from the dashboard stores its countdown and screen timers;
// the demo events were never saved, so the booth fell back to its much
// shorter built-in timers. Give them what a newly saved event gets.
// ?retakes=N turns on the retake review screen (it is off on a new event).
const demoRetakes = Number(new URLSearchParams(window.location.search).get("retakes")) || 0;
const DEMO_TIMING = { countdown: 5, screenTimers: { ...DEFAULT_SCREEN_TIMERS }, ...(demoRetakes > 0 ? { retakeLimit: demoRetakes } : {}) };
store.events = store.events.map((ev) => ({
  appearance: { ...DEMO_APPEARANCE },
  ...ev,
  settings: { ...DEMO_TIMING, ...(ev.settings || {}) },
}));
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
  // Light mode for everyone, whatever the visitor's system setting.
  getAccountPreferences: async () => ({ ok: true, preferences: { theme: "light", desktopNotifications: false, autosave: false } }),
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
// A coin and bill acceptor set up on this pretend booth (DemoCashAcceptor).
installDemoCashAcceptor();

const user = { id: "demo-user", email: "demo@studiophotuna.local", user_metadata: { full_name: "Demo Studio" } };
const auth = {
  user,
  profile: { full_name: "Demo Studio" },
  loading: false,
  login: async () => {}, loginWithGoogle: async () => {}, register: async () => ({}),
  resendConfirmation: async () => {}, sendPasswordReset: async () => {},
  logout: () => { window.location.href = PUBLIC_DEMO ? WEBSITE_DEMO_PAGE : window.location.pathname; },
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

// The public build at studiophotuna.com/live-demo (see src/index.js).
const PUBLIC_DEMO = process.env.REACT_APP_PUBLIC_DEMO === "1";
const WEBSITE_DEMO_PAGE = "https://studiophotuna.com/demo";

// The booth and dashboard are laid out for a computer or tablet screen, so the
// demo is offered there only. iPadOS reports itself as a Mac; touch support
// tells the two apart. Android tablets leave "Mobile" out of their user agent.
function isPhoneDevice() {
  const ua = navigator.userAgent || "";
  const touch = navigator.maxTouchPoints || 0;
  if ((/Macintosh/.test(ua) && touch > 1) || /iPad|Tablet/i.test(ua)) return false;
  if (/iPhone|iPod|Windows Phone|BlackBerry/i.test(ua)) return true;
  if (/Android/i.test(ua)) return /Mobile/i.test(ua);
  const shortSide = Math.min(window.screen?.width || 0, window.screen?.height || 0);
  return touch > 0 && shortSide > 0 && shortSide < 600;
}

function PhoneNotice() {
  const link = { display: "block", padding: "14px 20px", borderRadius: 999, textDecoration: "none", textAlign: "center",
    font: "600 16px system-ui, sans-serif" };
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
      background: "#ffffff", color: "#111827", fontFamily: "system-ui, sans-serif" }}>
      <div style={{ maxWidth: 380, width: "100%" }}>
        <h1 style={{ font: "700 26px/1.25 system-ui, sans-serif", margin: "0 0 12px" }}>The live demo needs a bigger screen</h1>
        <p style={{ font: "400 16px/1.55 system-ui, sans-serif", color: "#374151", margin: "0 0 28px" }}>
          Open this page on a computer, iPad or tablet to try the photo booth and the operator dashboard.
        </p>
        <a href={WEBSITE_DEMO_PAGE} style={{ ...link, background: "#2563eb", color: "#ffffff", marginBottom: 12 }}>Watch the walkthrough</a>
        <a href="https://studiophotuna.com/" style={{ ...link, border: "1px solid #d1d5db", color: "#111827" }}>Back to studiophotuna.com</a>
      </div>
    </main>
  );
}

function BackToWebsite() {
  return (
    <a
      href={WEBSITE_DEMO_PAGE}
      style={{ position: "fixed", right: 12, bottom: 44, zIndex: 9999, padding: "6px 12px", borderRadius: 999,
        background: "#2563eb", color: "#fff", font: "600 12px system-ui, sans-serif", textDecoration: "none" }}
    >
      ← Back to studiophotuna.com
    </a>
  );
}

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

// The booth is its own chunk, as in the real app.
const PhotoBooth = lazyWithRetry(() => import("../screens/PhotoBooth"));

export default function DemoMode() {
  // The event the booth is running, or null for the dashboard.
  const [boothEvent, setBoothEvent] = useState(null);
  const [phone] = useState(isPhoneDevice);
  // The demo never renders App.js, so it lifts the startup animation itself.
  React.useEffect(() => {
    try { window.__photunaStartup?.ready(phone); } catch { }
    const t = setTimeout(() => PhotoBooth.preload(), 3000);
    return () => clearTimeout(t);
  }, [phone]);
  if (phone) return <PhoneNotice />;
  return (
    <AuthCtx.Provider value={auth}>
      <LicenseCtx.Provider value={license}>
        {boothEvent ? (
          <React.Suspense fallback={<div className="fixed inset-0 bg-black" />}>
            <PhotoBooth frames={store.frames} initialEvent={boothEvent} onShortcut={() => {}} onExit={() => setBoothEvent(null)} />
            <ExitBoothButton onExit={() => setBoothEvent(null)} />
            <DemoCashAcceptor />
          </React.Suspense>
        ) : (
          <HashRouter>
            <AdminDashboard onLogout={auth.logout} onStartPhotobooth={(ev) => setBoothEvent(ev)} />
          </HashRouter>
        )}
        <DemoBanner />
        {PUBLIC_DEMO && !boothEvent && <BackToWebsite />}
      </LicenseCtx.Provider>
    </AuthCtx.Provider>
  );
}
