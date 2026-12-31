// src/services/boothWebhooks.js
//
// Booth webhooks: the booth calls web addresses at chosen moments of a guest
// session, so devices on the venue network (a Raspberry Pi driving lights, a
// Home Assistant automation, a smart plug) can react: lights on when a guest
// starts, off when they finish.
//
// Two ways to call, chosen in Booth setup → Integrations:
//   "perMoment" – each moment has its own address (e.g. /lights/on, /lights/off)
//   "single"    – one address receives every moment, either as
//                 "json":      a POST with a small JSON message, or
//                 "query":     a GET with the event in the address
//                              (?event_type=session_start&param1=…), the
//                              format many booth apps use, so existing light
//                              and trigger scripts work unchanged.
//
// Settings live on this device only (localStorage), never in the synced
// booth settings: an address like http://192.168.1.50 only means something on
// this booth's network, and another booth must not drive these lights.
//
// Calls never slow the guest flow: they run in the background, give up after
// a few seconds and never throw. Guest data (photos, names, emails) is never
// sent.

import { Capacitor, CapacitorHttp } from "@capacitor/core";

const STORAGE_KEY = "photuna.webhooks.v1";
const CHANGE_EVENT = "photuna:webhooks-changed";
const TIMEOUT_MS = 5000;

export const WEBHOOK_MOMENTS = [
  { id: "booth_started", label: "Booth started", description: "The operator starts the booth." },
  { id: "booth_stopped", label: "Booth stopped", description: "The operator leaves the booth for the dashboard." },
  { id: "session_started", label: "Session started", description: "A guest taps Start." },
  { id: "payment_confirmed", label: "Payment confirmed", description: "A QR or cash payment for the session is accepted." },
  { id: "payment_stuck", label: "Payment stuck", description: "Money is in the acceptor but the payment hasn't finished for 2 minutes (a possible jam)." },
  { id: "countdown_started", label: "Countdown started", description: "Each photo's countdown begins." },
  { id: "countdown_tick", label: "Countdown progress", description: "Every second of the countdown, with how far through it is (percent)." },
  { id: "capture_started", label: "Capture started", description: "The booth fires the shot." },
  { id: "photo_taken", label: "Photo taken", description: "Each photo is captured." },
  { id: "processing_started", label: "Processing started", description: "All photos are taken and the print is being prepared." },
  { id: "sharing_screen", label: "Sharing screen", description: "The screen with the print and the gallery QR code appears." },
  { id: "printing_started", label: "Printing", description: "The print is sent to the printer, with the copies and printer name." },
  { id: "gallery_uploaded", label: "Gallery uploaded", description: "The guest's online gallery is ready, with its link." },
  { id: "paper_low", label: "Paper low", description: "Prints left fell to the warning level (Booth setup → Printing), once per roll." },
  { id: "session_finished", label: "Session finished", description: "The guest finishes, or the session times out or is cancelled." },
  { id: "booth_idle", label: "Booth idle", description: "The screen dims after no activity." },
  { id: "booth_awake", label: "Booth awake", description: "Someone touches the screen after it dimmed." },
];

// Our moments under the event names common in photo booth trigger scripts.
// Moments without a common name keep our own name as event_type.
const TRIGGER_EVENT_NAMES = {
  session_started: "session_start",
  countdown_started: "countdown_start",
  countdown_tick: "countdown",
  capture_started: "capture_start",
  photo_taken: "file_download",
  processing_started: "processing_start",
  sharing_screen: "sharing_screen",
  printing_started: "printing",
  gallery_uploaded: "file_upload",
  session_finished: "session_end",
};
// The moments in the common trigger list, for the one-tap preset.
export const TRIGGER_MOMENTS = Object.keys(TRIGGER_EVENT_NAMES);

function queryParams(moment, details = {}) {
  switch (moment) {
    case "session_started": return [details.boothMode ?? "Print"];
    case "countdown_started": return [details.seconds];
    case "countdown_tick": return [details.percent];
    case "photo_taken": return [details.file ?? `photo-${details.shot ?? ""}.jpg`];
    case "printing_started": return [details.file ?? "", details.copies, details.printer];
    case "gallery_uploaded": return [details.file ?? "", details.url, details.type ?? "photo", context.eventName ?? ""];
    default: return [];
  }
}

function queryUrl(base, moment, details) {
  const u = new URL(base);
  u.searchParams.set("event_type", TRIGGER_EVENT_NAMES[moment] ?? moment);
  queryParams(moment, details).forEach((value, i) => {
    if (value !== undefined && value !== null && value !== "") u.searchParams.set(`param${i + 1}`, String(value));
  });
  return u.toString();
}

export const DEFAULT_WEBHOOK_CONFIG = {
  enabled: false,
  mode: "perMoment", // "perMoment" | "single"
  format: "json", // single address only: "json" | "query"
  method: "GET", // per-moment addresses; the single address always POSTs JSON
  singleUrl: "",
  headerName: "",
  headerValue: "",
  moments: Object.fromEntries(WEBHOOK_MOMENTS.map((m) => [m.id, { enabled: false, url: "" }])),
};

function normalize(raw) {
  const cfg = { ...DEFAULT_WEBHOOK_CONFIG, ...(raw && typeof raw === "object" ? raw : {}) };
  const moments = {};
  for (const m of WEBHOOK_MOMENTS) {
    const saved = raw?.moments?.[m.id] || {};
    moments[m.id] = { enabled: !!saved.enabled, url: typeof saved.url === "string" ? saved.url : "" };
  }
  cfg.moments = moments;
  cfg.mode = cfg.mode === "single" ? "single" : "perMoment";
  cfg.format = cfg.format === "query" ? "query" : "json";
  cfg.method = cfg.method === "POST" ? "POST" : "GET";
  return cfg;
}

let cached = null;

export function getWebhookConfig() {
  if (cached) return cached;
  try {
    cached = normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
  } catch {
    cached = normalize(null);
  }
  return cached;
}

export function saveWebhookConfig(next) {
  cached = normalize(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
  } catch { /* storage full or blocked: keep the in-memory copy */ }
  try { window.dispatchEvent(new Event(CHANGE_EVENT)); } catch {}
  return cached;
}

export function onWebhookConfigChange(handler) {
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

export function isValidWebhookUrl(url) {
  try {
    const u = new URL(String(url || "").trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// What the booth is doing right now, added to every message.
let context = { eventId: null, eventName: null, sessionId: null };
export function setWebhookContext(next) {
  context = { ...context, ...next };
}

function buildMessage(moment, details) {
  return {
    moment,
    time: new Date().toISOString(),
    eventId: context.eventId ?? null,
    eventName: context.eventName ?? null,
    sessionId: context.sessionId ?? null,
    ...(details && Object.keys(details).length ? { details } : {}),
    source: "studio-photuna",
  };
}

function isElectron() {
  return typeof navigator !== "undefined" && /Electron/i.test(navigator.userAgent || "");
}

function isNativeApp() {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
}

// One HTTP request, through whatever this device allows:
//  - Windows (Electron): the main process sends it, so any address on the
//    local network works, http included, with no browser restrictions.
//  - iPad app: the native HTTP client, for the same reason.
//  - A browser: fetch, which only reaches https:// addresses from the https
//    web app (browsers block plain http from a secure page).
async function sendRequest({ url, method, headers, body }) {
  const started = Date.now();
  try {
    if (isElectron() && window.electron?.invoke) {
      const res = await window.electron.invoke("webhook:send", { url, method, headers, body, timeoutMs: TIMEOUT_MS });
      return { ...(res || { ok: false, error: "No answer from the app" }), ms: Date.now() - started };
    }
    if (isNativeApp()) {
      const res = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: body,
        connectTimeout: TIMEOUT_MS,
        readTimeout: TIMEOUT_MS,
      });
      return { ok: res.status >= 200 && res.status < 300, status: res.status, ms: Date.now() - started };
    }
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: method === "GET" ? undefined : JSON.stringify(body),
        signal: ctrl?.signal,
      });
      return { ok: res.ok, status: res.status, ms: Date.now() - started };
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    const aborted = err?.name === "AbortError";
    let error = aborted ? "No answer within 5 seconds" : err?.message || "Request failed";
    if (!isElectron() && !isNativeApp() && /^http:/i.test(url) && typeof window !== "undefined" && window.location.protocol === "https:") {
      error = "A browser can't call a plain http:// address from this secure page. Use the Windows or iPad app, or an https:// address.";
    }
    return { ok: false, error, ms: Date.now() - started };
  }
}

function requestFor(cfg, moment, details) {
  const headers = {};
  if (cfg.headerName && cfg.headerValue) headers[cfg.headerName.trim()] = cfg.headerValue;
  const message = buildMessage(moment, details);

  if (cfg.mode === "single") {
    if (!isValidWebhookUrl(cfg.singleUrl)) return null;
    if (cfg.format === "query") {
      return { url: queryUrl(cfg.singleUrl.trim(), moment, details), method: "GET", headers, body: undefined };
    }
    return {
      url: cfg.singleUrl.trim(),
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: message,
    };
  }

  const entry = cfg.moments[moment];
  if (!entry?.enabled || !isValidWebhookUrl(entry.url)) return null;
  if (cfg.method === "POST") {
    return { url: entry.url.trim(), method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: message };
  }
  return { url: entry.url.trim(), method: "GET", headers, body: undefined };
}

const lastResults = {};
export function getLastWebhookResults() {
  return { ...lastResults };
}

/**
 * Tell the configured address(es) that a moment happened. Fire and forget:
 * resolves to the result, never throws, never blocks the guest flow.
 */
export function emitBoothEvent(moment, details) {
  const cfg = getWebhookConfig();
  if (!cfg.enabled) return Promise.resolve(null);
  if (cfg.mode === "single" && cfg.moments[moment] && !cfg.moments[moment].enabled) {
    return Promise.resolve(null);
  }
  const req = requestFor(cfg, moment, details);
  if (!req) return Promise.resolve(null);
  return sendRequest(req)
    .then((result) => {
      lastResults[moment] = { ...result, at: new Date().toISOString() };
      if (!result.ok) console.warn(`[webhooks] ${moment} → ${req.url}:`, result.error || result.status);
      return result;
    })
    .catch(() => null);
}

/** For the Test buttons: send one moment now, with the settings being edited. */
export function testWebhook(cfg, moment) {
  const normalized = normalize(cfg);
  const testCfg = normalized.mode === "single"
    ? normalized
    : { ...normalized, moments: { ...normalized.moments, [moment]: { ...normalized.moments[moment], enabled: true } } };
  const req = requestFor(testCfg, moment, { test: true });
  if (!req) return Promise.resolve({ ok: false, error: "Enter a full address starting with http:// or https://" });
  return sendRequest(req);
}
