// src/services/cashAcceptor.js
//
// Pulse coin and bill acceptors (the common vendo-style units). The acceptor
// sends pulses (₱1 coin = 1 pulse, ₱20 bill = 20 pulses, as programmed on the
// unit), and a small USB board turns each pulse into a key press, so the booth
// sees it as a keyboard. This driver counts those key presses, multiplies by
// the value per pulse, and keeps a running credit that the payment screen (and
// the extra-copies invoice) spend.
//
// Works on Windows and on an iPad or tablet, since both accept a USB keyboard.
// Settings live on this booth only: the acceptor is plugged into this machine.
//
// Credit is counted from the moment the booth starts, not just on the payment
// screen, so money a guest inserts early still counts.

const STORAGE_KEY = "photuna.cashAcceptor.v1";
const CHANGE_EVENT = "photuna:cash-acceptor-changed";

export const DEFAULT_CASH_ACCEPTOR = {
  enabled: false,
  key: "",          // KeyboardEvent.key the board sends, e.g. "c"
  code: "",         // KeyboardEvent.code, e.g. "KeyC" (preferred when known)
  valuePerPulse: 1, // money per pulse, in the event's currency
};

function normalize(raw) {
  const cfg = { ...DEFAULT_CASH_ACCEPTOR, ...(raw && typeof raw === "object" ? raw : {}) };
  cfg.enabled = !!cfg.enabled;
  cfg.key = typeof cfg.key === "string" ? cfg.key : "";
  cfg.code = typeof cfg.code === "string" ? cfg.code : "";
  const v = Number(cfg.valuePerPulse);
  cfg.valuePerPulse = Number.isFinite(v) && v > 0 ? v : 1;
  return cfg;
}

let cached = null;

export function getCashAcceptorConfig() {
  if (cached) return cached;
  try {
    cached = normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
  } catch {
    cached = normalize(null);
  }
  return cached;
}

export function saveCashAcceptorConfig(next) {
  cached = normalize(next);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cached)); } catch {}
  try { window.dispatchEvent(new Event(CHANGE_EVENT)); } catch {}
  return cached;
}

/** A pulse acceptor is set up on this booth and can take payments. */
export function isPulseAcceptorReady(cfg = getCashAcceptorConfig()) {
  return !!(cfg.enabled && (cfg.code || cfg.key) && cfg.valuePerPulse > 0);
}

export function describePulseKey(cfg = getCashAcceptorConfig()) {
  if (cfg.key && cfg.key.length === 1) return cfg.key.toUpperCase();
  return cfg.key || cfg.code || "";
}

function matches(e, cfg) {
  if (e.repeat) return false;
  if (cfg.code) return e.code === cfg.code;
  return !!cfg.key && e.key === cfg.key;
}

/**
 * Low-level: call onPulse(value) for each pulse key press. Returns a function
 * that stops listening. The key press is swallowed so it can't reach the
 * guest screens (or open the operator exit).
 */
export function listenForPulses(onPulse, cfg = getCashAcceptorConfig()) {
  if (!isPulseAcceptorReady(cfg)) return () => {};
  const handler = (e) => {
    if (!matches(e, cfg)) return;
    e.preventDefault();
    e.stopPropagation();
    onPulse(cfg.valuePerPulse);
  };
  window.addEventListener("keydown", handler, true);
  return () => window.removeEventListener("keydown", handler, true);
}

/**
 * Learn the key the board sends: resolves with { key, code } on the next key
 * press (insert a coin, or press the key), or null after the timeout or Esc.
 */
export function learnPulseKey(timeoutMs = 20000) {
  return new Promise((resolve) => {
    const ignore = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"]);
    let timer = null;
    const done = (value) => {
      window.removeEventListener("keydown", handler, true);
      clearTimeout(timer);
      resolve(value);
    };
    const handler = (e) => {
      if (ignore.has(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return done(null);
      done({ key: e.key, code: e.code || "" });
    };
    window.addEventListener("keydown", handler, true);
    timer = setTimeout(() => done(null), timeoutMs);
  });
}

// ── Booth credit ────────────────────────────────────────────────────────────
// One running total for the booth while it is open.

let credit = 0;
let pulses = 0;
const subscribers = new Set();
let stopListening = null;

function notify() {
  for (const fn of subscribers) {
    try { fn({ credit, pulses }); } catch {}
  }
}

/** Start counting for the booth. Returns a function that stops it. */
export function startCashCredit() {
  stopCashCredit();
  credit = 0;
  pulses = 0;
  const cfg = getCashAcceptorConfig();
  if (!isPulseAcceptorReady(cfg)) return () => {};
  stopListening = listenForPulses((value) => {
    credit = Math.round((credit + value) * 100) / 100;
    pulses += 1;
    notify();
  }, cfg);
  notify();
  return stopCashCredit;
}

export function stopCashCredit() {
  stopListening?.();
  stopListening = null;
}

export function getCashCredit() {
  return { credit, pulses };
}

export function onCashCredit(fn) {
  subscribers.add(fn);
  fn({ credit, pulses });
  return () => subscribers.delete(fn);
}

/**
 * Spend the credit for a payment. Any amount over the price is not carried
 * to the next guest (no change is given); it is returned so the payment
 * record can show it.
 */
export function spendCashCredit(amount) {
  const inserted = credit;
  const overpaid = Math.max(0, Math.round((inserted - Number(amount || 0)) * 100) / 100);
  credit = 0;
  pulses = 0;
  notify();
  return { inserted, overpaid };
}

// ── Waiting for cash ─────────────────────────────────────────────────────────
// Screens that take acceptor payments say when they are waiting for money.
// Nothing in the booth needs this; it lets an attached display (and the public
// demo's on-screen acceptor) show itself only while a guest can pay.

let waiting = 0;
const waitingSubscribers = new Set();

/** Mark a screen as waiting for cash. Returns a function that clears it. */
export function markAcceptorWaiting() {
  waiting += 1;
  for (const fn of waitingSubscribers) { try { fn(waiting > 0); } catch {} }
  let cleared = false;
  return () => {
    if (cleared) return;
    cleared = true;
    waiting = Math.max(0, waiting - 1);
    for (const fn of waitingSubscribers) { try { fn(waiting > 0); } catch {} }
  };
}

export function onAcceptorWaiting(fn) {
  waitingSubscribers.add(fn);
  fn(waiting > 0);
  return () => waitingSubscribers.delete(fn);
}
