// Keeps the app clear of the iPad status bar and home indicator.
//
// The page is allowed to run edge to edge (viewport-fit=cover in index.html,
// the black-translucent status bar for Home Screen apps, and contentInset
// "never" in capacitor.config.ts), so on an iPad or a tablet the top of every
// screen sat under the clock and battery. index.css moves the app below the
// status bar using env(safe-area-inset-*) directly. This file only sets the
// "safe-area" class (used to colour the strip behind the status bar) on
// devices that actually report an inset.

import { Capacitor } from "@capacitor/core";

const STATUS_BG = "--app-status-bg";

function measure() {
  if (typeof document === "undefined" || !document.body) return;
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;" +
    "padding-top:var(--safe-top);padding-bottom:var(--safe-bottom);";
  document.body.appendChild(probe);
  const cs = window.getComputedStyle(probe);
  const inset = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  probe.remove();
  document.documentElement.classList.toggle("safe-area", inset > 0);
  return inset;
}

// The iPad app always shows the status bar. If iOS still reports no inset once
// the app has settled, use the standard iPad status bar height rather than let
// screens sit under the clock and battery.
const IPAD_STATUS_BAR = "24px";
function isIosApp() {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
  } catch {
    return false;
  }
}
function fallBackIfNoInset() {
  if (!isIosApp()) return;
  const root = document.documentElement;
  if (measure() > 0) return;
  root.style.setProperty("--safe-top", IPAD_STATUS_BAR);
  measure();
}

export function initSafeArea() {
  if (typeof window === "undefined") return;
  const run = () => window.requestAnimationFrame(measure);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run, { once: true });
  } else {
    run();
  }
  // Inside the iPad app, iOS can report the status bar's size a moment after
  // the page loads, without a resize event, so look again a few times.
  [300, 1000].forEach((ms) => setTimeout(run, ms));
  setTimeout(fallBackIfNoInset, 3000);
  window.addEventListener("resize", run);
  window.addEventListener("orientationchange", () => setTimeout(run, 250));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) run(); });
}

/**
 * Colour behind the status bar, so it matches the screen under it instead of
 * showing a plain band. Returns a function that restores the default.
 */
export function setStatusBarBackground(color) {
  if (typeof document === "undefined" || !color) return () => {};
  const root = document.documentElement;
  root.style.setProperty(STATUS_BG, color);
  return () => {
    if (root.style.getPropertyValue(STATUS_BG) === color) root.style.removeProperty(STATUS_BG);
  };
}
