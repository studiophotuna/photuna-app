
// src/App.js
import React, { useEffect, useState, useRef, useCallback } from "react";
import DashboardSkeleton from "./components/dashboard/DashboardSkeleton";
import AuthGate from "./components/AuthGate"; // from earlier step
import DeviceLimitGate from "./components/DeviceLimitGate";
import { useAuth } from "./context/AuthContext";
import { useLicense } from "./context/LicenseContext";
import * as licensingApi from "./services/licensingApi";
import { registerBooth, unregisterBooth } from './services/boothRegistry';
import { sendRemoteAck, subscribeToRemoteCommands } from './services/remoteControl';
import { getOperatorActions } from './services/operatorActions';
import { supabase } from './services/supabase';
import lazyWithRetry, { whenIdle } from './utils/lazyWithRetry';

// The dashboard and the booth are separate chunks: sign-in loads neither, and
// the booth's screens and animation library stay out of the dashboard's load.
// Both are fetched while the app is idle (see the preload effect below), so
// switching is instant and the PWA has them cached before going offline.
const AdminDashboard = lazyWithRetry(() => import("./screens/AdminDashboard"));
const PhotoBooth = lazyWithRetry(() => import("./screens/PhotoBooth"));

const native = () => window.electron || window.api || null;

// ─── Soft announcement banner (dismissible) ──────────────────────────────────
function UpdateBanner({ version, onUpdateNow, onDismiss }) {
  return (
    <div className="fixed top-0 left-0 right-0 z-[9998] flex items-center justify-between gap-3 bg-blue-600 px-4 py-2.5 shadow-lg" style={{ paddingTop: "calc(0.625rem + var(--safe-top, 0px))" }}>
      <div className="flex items-center gap-2.5 min-w-0">
        <svg className="h-4 w-4 flex-shrink-0 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
        </svg>
        <span className="text-sm font-medium text-white truncate">
          {version ? `Photuna ${version} is available` : "A new update is available"}
        </span>
      </div>
      <div className="flex items-center gap-3 flex-shrink-0">
        <button
          type="button"
          onClick={onUpdateNow}
          className="rounded-md bg-white/20 hover:bg-white/30 active:bg-white/40 px-3 py-1 text-xs font-bold text-white transition"
        >
          Update now
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="text-white/70 hover:text-white transition"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ─── Forced update modal (no dismiss, no "Later") ────────────────────────────
function UpdateModal({ status, version, percent, onInstall }) {
  const isDownloading = status === "downloading";
  const isReady       = status === "downloaded";

  if (!isDownloading && !isReady) return null;

  return (
    // Pointer-events cover the whole screen so the UI behind is unreachable
    <div className="fixed inset-0 z-[9999] flex items-end justify-center sm:items-center p-4 bg-slate-900/60 backdrop-blur-sm pointer-events-auto">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white shadow-[0_32px_80px_rgba(0,0,0,0.25)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-blue-50">
            <svg className="h-5 w-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d={isReady ? "M5 13l4 4L19 7" : "M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"} />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {isReady ? "Update ready to install" : "Downloading required update…"}
            </p>
            {version && <p className="text-xs text-slate-500">Version {version}</p>}
          </div>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {isDownloading && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                <span>Downloading…</span>
                <span>{Math.round(percent ?? 0)}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all duration-300"
                  style={{ width: `${Math.round(percent ?? 0)}%` }}
                />
              </div>
              <p className="text-xs text-slate-400">A required update is downloading. Please do not close the app.</p>
            </div>
          )}

          {isReady && (
            <p className="text-sm text-slate-600">
              The update has finished downloading. Restart now to apply it — the app will reopen automatically.
            </p>
          )}

          {/* Single action — no "Later" */}
          {isReady && (
            <button
              type="button"
              onClick={onInstall}
              className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition active:scale-[0.98]"
            >
              Restart &amp; Install
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Free-trial benefits modal ───────────────────────────────────────────────
function TrialBenefitsModal({ onStartTrial, onDismiss, loading }) {
  const BENEFITS = [
    "Full photobooth kiosk experience — capture, select, print",
    "Template & frame editor with 10 built-in layouts",
    "Up to 3 events and 5 templates to test your setup",
    "Custom booth branding — name, logo, fonts, colors",
    "Frame & filter overlays during the booth session",
    "Session analytics and sharing dashboard",
  ];
  return (
    <div className="fixed inset-0 z-[9000] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl overflow-hidden bg-white shadow-[0_32px_80px_rgba(0,0,0,0.22)]">
        {/* Header */}
        <div className="border-b border-slate-100 px-6 pt-6 pb-5">
          <h2 className="text-2xl font-semibold leading-tight tracking-[-0.015em] text-slate-900">Try Photuna Pro free<br/>for 14 days</h2>
          <p className="mt-1.5 text-sm text-slate-500">No credit card required. No commitment.</p>
        </div>
        {/* Benefits */}
        <div className="px-6 py-5">
          <p className="text-sm font-semibold text-slate-900 mb-3">What you get</p>
          <ul className="space-y-2.5">
            {BENEFITS.map((b) => (
              <li key={b} className="flex items-start gap-2.5">
                <svg className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-sm text-slate-700 leading-snug">{b}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[11px] text-slate-400 leading-snug">
            Trial prints include a small watermark. Upgrade to Pro any time for clean, unbranded output.
          </p>
        </div>
        {/* Actions */}
        <div className="px-6 pb-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onStartTrial}
            disabled={loading}
            className="w-full rounded-lg bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.98] transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? "Starting trial…" : "Start Free Trial"}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="w-full text-center text-sm text-slate-400 hover:text-slate-600 transition py-1"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const { user, logout, loading: authLoading } = useAuth();
  const unsubRef = useRef(null);
  const boothIdRef = useRef(null);
  const { gating, license, loading: licenseLoading, refreshLicense, deviceLimit } = useLicense();
  const [mode, setMode] = useState("admin"); // "admin" | "photobooth"
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [frames, setFrames] = useState([]);
  const [jumpToUpdate, setJumpToUpdate] = useState(false);
  const [jumpToBilling, setJumpToBilling] = useState(false);
  const [showTrialModal, setShowTrialModal] = useState(false);
  const [trialStarting, setTrialStarting] = useState(false);

  // ── Forced update state (no dismiss) ────────────────────────────────────
  const [updateStatus, setUpdateStatus]   = useState("idle");
  const [updateVersion, setUpdateVersion] = useState("");
  const [updatePercent, setUpdatePercent] = useState(0);

  useEffect(() => {
    const api = window.api || window.electron;
    if (!api?.onUpdaterStatus) return;

    const unsub = api.onUpdaterStatus((payload) => {
      const incoming = payload?.status || "idle";

      if (incoming === "available") {
        // Show announcement banner — let the user choose to download.
        setUpdateStatus("available");
        if (payload?.version) setUpdateVersion(payload.version);
        return;
      }

      // "downloaded" is sticky — never revert to a lesser state
      setUpdateStatus((prev) => (prev === "downloaded" && incoming !== "downloaded") ? prev : incoming);
      if (payload?.version) setUpdateVersion(payload.version);
      if (incoming === "downloading") setUpdatePercent(Math.round(payload?.percent ?? 0));
    });

    return unsub;
  }, []);

  const handleUpdateInstall = useCallback(async () => {
    if (updateStatus === "downloaded") {
      await (window.api || window.electron)?.invoke?.("app:install-update");
    }
  }, [updateStatus]);

  // Load frames when the authenticated user ID is available.
  // Using user?.id as the dep (not []) ensures this re-runs after
  // setCurrentUser syncs to the electron store — on first boot the
  // fire-and-forget setCurrentUser IPC races with the initial [] run,
  // causing getFrames to read from users.null.frames (empty).
  useEffect(() => {
    if (!user?.id) return;
    (async () => {
      try {
        const loadedFrames = (await window.api?.getFrames?.()) ?? [];
        setFrames(Array.isArray(loadedFrames) ? loadedFrames : []);
      } catch (err) {
        console.warn("No frames API or failed to load frames", err);
      }
    })();
  }, [user?.id]);

  // The onboarding tour waits for the trial offer: while the license is still
  // loading (the offer may be about to appear) and while the offer is showing.
  // Both used to start on their own and the tour's spotlight sat on top of the
  // offer. Once the offer is answered or dismissed, the tour takes its turn.
  // trialOfferDue mirrors the effect below, so there is no render between the
  // license arriving and the modal opening in which the tour could slip in.
  let trialPromptSeen = false;
  try { trialPromptSeen = Boolean(user?.id && sessionStorage.getItem(`trial_prompt_seen_${user.id}`)); } catch { /* ignore */ }
  const trialOfferDue = Boolean(
    user?.id && license && !trialPromptSeen && !gating.active
    && (!gating.plan || gating.plan === 'free')
    && !license.trialRedeemed && !license.trialExpired
  );
  const holdOnboardingTour = authLoading || licenseLoading || showTrialModal || trialOfferDue;

  // Show trial modal once per session for free-plan users who haven't redeemed yet
  useEffect(() => {
    // Wait until both auth and license have fully resolved AND a license object exists.
    // Without the `!license` guard, `trialRedeemed` reads as undefined (falsy) when the
    // license object hasn't arrived yet even though licenseLoading is already false.
    if (licenseLoading || authLoading || !user?.id || !license) return;
    const dismissed = sessionStorage.getItem(`trial_prompt_seen_${user.id}`);
    if (dismissed) return;
    // gating.active is true for both trial and paid plans — covers all non-free states
    if (gating.active) return;
    const isFreePlan = !gating.plan || gating.plan === 'free';
    const trialNotUsed = !license.trialRedeemed && !license.trialExpired;
    if (isFreePlan && trialNotUsed) setShowTrialModal(true);
  }, [licenseLoading, authLoading, user?.id, license, gating.active, gating.plan]);

  useEffect(() => {
    if (!user?.id) return;

    let boothId = null;

    (async () => {
      // Get device fingerprint from Electron
      const fp = await window.system?.getFingerprint?.();
      const fingerprint = fp?.fingerprint ?? null;

      // Pull booth name from saved settings so it matches what the operator set
      let savedBoothName = 'My Booth';
      try {
        const raw = localStorage.getItem('boothSettings');
        const s = raw ? JSON.parse(raw) : {};
        savedBoothName = s.boothIdentityName || s.boothName || 'My Booth';
      } catch {}

      // Register booth in Supabase
      const booth = await registerBooth({
        userId: user.id,
        boothName: savedBoothName,
        fingerprint,
        platform: navigator.platform || navigator.userAgent,
        // Injected from package.json version by the build script. The literal
        // fallback only applies to an unconfigured dev run — never hardcode a
        // release number here, it silently misreports the booth's version.
        appVersion: process.env.REACT_APP_VERSION || 'dev',
      });

      if (!booth) return;
      boothId = booth.id;
      boothIdRef.current = booth.id;

      // Subscribe to remote commands for this booth
      unsubRef.current = subscribeToRemoteCommands(boothId, handleRemoteCommand);

      // Restore kiosk mode if the booth was running an event before a crash/reboot.
      // Gated on a one-shot main-process flag so this only fires on a genuine
      // app restart — an operator's Ctrl+R reload must still land on admin.
      try {
        const { shouldResume } = (await native()?.invoke?.('app:should-auto-resume-kiosk')) || {};
        if (shouldResume) {
          const raw = localStorage.getItem('photuna_kiosk_event');
          if (raw) {
            const savedEvent = JSON.parse(raw);
            if (savedEvent?.id) {
              setSelectedEvent(savedEvent);
              setMode("photobooth");
            }
          }
        }
      } catch {}
    })();

    return () => {
      unsubRef.current?.();
      boothIdRef.current = null;
      unregisterBooth();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Upload guest galleries that were queued while the booth had no internet,
  // then the guest records waiting on them (consent, survey answers, emailed
  // gallery links — an email can only go out once its gallery exists).
  // Lives here because App stays mounted in both admin and booth mode, and the
  // renderer is the only side that can refresh the operator's session token.
  useEffect(() => {
    if (!user?.id) return;
    const api = window.api || window.electron;
    if (!api?.retryQueuedGalleries) return;

    let cancelled = false;
    const run = async (wake = false) => {
      try {
        const { data } = await supabase.auth.getSession();
        const accessToken = data?.session?.access_token;
        if (!accessToken || cancelled) return;
        await api.retryQueuedGalleries({ accessToken, wake });
      } catch (err) {
        console.warn("[gallery-queue] retry failed", err?.message || err);
      }
      try {
        const { data } = await supabase.auth.getSession();
        const accessToken = data?.session?.access_token;
        if (!accessToken || cancelled) return;
        await api.flushOutbox?.({ accessToken, wake });
      } catch (err) {
        console.warn("[guest-outbox] flush failed", err?.message || err);
      }
    };

    const startTimer = setTimeout(() => run(), 15_000);
    const interval = setInterval(() => run(), 120_000);
    const onOnline = () => run(true);
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      clearInterval(interval);
      window.removeEventListener("online", onOnline);
    };
  }, [user?.id]);

  // Called by AdminDashboard when user chooses to start photobooth for an event
  const handleStartPhotobooth = async (eventObj) => {
    if (!eventObj) return;
    if (!gating.allow) {
      alert(
        `Your license is restricted (${gating.reason}). Please redeem the free trial or upgrade to continue.`
      );
      return;
    }

    const hasTemplates = Array.isArray(eventObj.appliedTemplates) && eventObj.appliedTemplates.length > 0;
    if (!hasTemplates) {
      alert("This event has no templates. Please create and apply at least one template before starting the booth.");
      return;
    }

    try {
      const config = (await native()?.getEventData?.(eventObj.id)) ?? {};
      const ev = { ...eventObj, config };
      setSelectedEvent(ev);
      setMode("photobooth");
      try { localStorage.setItem('photuna_kiosk_event', JSON.stringify(ev)); } catch {}
      native()?.invoke?.('app:kiosk-save', { eventId: eventObj.id, eventName: eventObj.name }).catch(() => {});
    } catch (err) {
      console.error("Failed to load event config", err);
      setSelectedEvent(eventObj);
      setMode("photobooth");
      try { localStorage.setItem('photuna_kiosk_event', JSON.stringify(eventObj)); } catch {}
      native()?.invoke?.('app:kiosk-save', { eventId: eventObj.id, eventName: eventObj.name }).catch(() => {});
    }
  };

  const handleExitPhotobooth = (updatedEvent) => {
    setSelectedEvent(null);
    setMode("admin");
    try { localStorage.removeItem('photuna_kiosk_event'); } catch {}
    native()?.invoke?.('app:kiosk-clear').catch(() => {});
  };

  const handleBannerUpdateNow = useCallback(async () => {
    setJumpToUpdate(true);

    // Mark "downloading" BEFORE awaiting. app:download-update resolves only
    // once the download has fully finished, by which point update-downloaded
    // has already set "downloaded" — setting the state after the await
    // overwrote that and stranded the banner at "Downloading 0%" with no way
    // to reach Install (handleUpdateInstall requires status "downloaded").
    // Never downgrade a state that is already "downloaded".
    setUpdateStatus((prev) => (prev === "downloaded" ? prev : "downloading"));
    setUpdatePercent(0);

    // Promise.resolve(...) so a missing invoke short-circuits to undefined
    // instead of throwing on .catch of undefined.
    const result = await Promise.resolve(
      (window.api || window.electron)?.invoke?.("app:download-update")
    ).catch(() => null);

    // Only fall back on an explicit failure; on success the update-downloaded
    // event owns the transition to "downloaded".
    if (result && result.ok === false) {
      setUpdateStatus((prev) => (prev === "downloaded" ? prev : "available"));
    }
  }, []);

  // Block render until auth AND the initial license fetch have resolved.
  // We only gate on the FIRST load — licenseLoading goes true again on every
  // manual refresh (e.g. AdminDashboard calling refreshLicense after billing),
  // so gating on licenseLoading directly creates an infinite unmount/remount loop.
  const licenseEverLoaded = React.useRef(false);
  if (!licenseLoading) licenseEverLoaded.current = true;

  // Lift the animated startup screen (public/index.html) once the first real
  // screen is decided. On the dashboard the intro finishes and the logo hands
  // off to the sidebar over the matching skeleton; sign-in, the device-limit
  // screen and a resumed booth just dissolve.
  const startupReady = !authLoading && (!user || licenseEverLoaded.current);

  // Once signed in, fetch both screen chunks in idle time.
  React.useEffect(() => {
    if (!user?.id) return undefined;
    return whenIdle(() => {
      AdminDashboard.preload();
      PhotoBooth.preload();
    });
  }, [user?.id]);
  React.useEffect(() => {
    if (!startupReady) return;
    const toDashboard = !!user && !deviceLimit && mode === "admin";
    try { window.__photunaStartup?.ready(!toDashboard); } catch { }
  // Only the first decision matters; ready() ignores later calls.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupReady]);

  // The same skeleton the dashboard shows while it loads, so sign-in to a ready
  // dashboard is one continuous loading state rather than a spinner and then
  // a second loading screen.
  if (authLoading || (user && !licenseEverLoaded.current)) {
    return <DashboardSkeleton />;
  }

  // Not logged in? Show Auth Gate (login/register + trial/upgrade)
  if (!user) {
    return <AuthGate />;
  }

  // Every device seat on the account is taken and this device is not one of
  // them. Placed ahead of every mode, so kiosk auto-resume cannot carry a
  // refused machine straight into the booth.
  if (deviceLimit) {
    return <DeviceLimitGate />;
  }

  async function handleRemoteCommand(message = {}) {
    const { action } = message;
    const payload = message.payload || {};

    switch (action) {
      case 'update-template':
        // Apply a new template pushed from admin dashboard
        console.log('Remote: update template', payload.templateId);
        // dispatch to your state or call native?.setTemplates?.(...)
        break;

      case 'update-event':
        // Admin pushed updated event settings
        console.log('Remote: update event', payload.event);
        if (payload.event?.id) {
          const currentEvents = (await window.api?.getEvents?.({ userId: user.id })) || [];
          const exists = currentEvents.some((event) => event.id === payload.event.id);
          const nextEvents = exists
            ? currentEvents.map((event) => event.id === payload.event.id ? payload.event : event)
            : [...currentEvents, payload.event];

          await window.api?.setEvents?.(nextEvents, { userId: user.id });
          await window.api?.setCurrentEventId?.(payload.event.id);
          setSelectedEvent((current) =>
            current?.id === payload.event.id ? payload.event : current
          );
          await sendRemoteAck(boothIdRef.current, action, { ok: true, eventId: payload.event.id });
        }
        break;

      case 'restart-booth':
        await sendRemoteAck(boothIdRef.current, action, { ok: true });
        // Short delay so the ACK is sent before the process exits
        setTimeout(() => native()?.invoke?.('app:restart'), 500);
        break;

      case 'stop-booth':
        try { localStorage.removeItem('photuna_kiosk_event'); } catch {}
        await native()?.invoke?.('app:kiosk-clear').catch(() => {});
        await sendRemoteAck(boothIdRef.current, action, { ok: true });
        setTimeout(() => native()?.invoke?.('app:quit'), 500);
        break;

      case 'lock-booth':
        console.log('Remote: booth locked');
        break;

      case 'ping':
        await sendRemoteAck(boothIdRef.current, action, { ok: true });
        break;

      // Remote booths → "Mark as paid" for a stuck acceptor payment, for
      // booths with no operator onsite. Only runs when the booth is actually
      // waiting on an acceptor payment; the channel is private to the owner
      // (migration 041).
      case 'mark-paid': {
        const wanted = payload.scope === 'extra_copies' ? 'extra-copies-mark-paid' : 'payment-mark-paid';
        const actions = getOperatorActions();
        const actionToRun = actions.find((a) => a.id === wanted)
          || actions.find((a) => a.id === 'payment-mark-paid' || a.id === 'extra-copies-mark-paid');
        if (!actionToRun) {
          await sendRemoteAck(boothIdRef.current, action, { ok: false, error: 'No payment is waiting on this booth' });
          break;
        }
        try {
          await actionToRun.run({ confirmedBy: 'remote' });
          await sendRemoteAck(boothIdRef.current, action, { ok: true, marked: actionToRun.id });
        } catch (err) {
          await sendRemoteAck(boothIdRef.current, action, { ok: false, error: err?.message || 'Could not mark as paid' });
        }
        break;
      }

      default:
        console.warn('Unknown remote command:', action);
    }
  }

  return (
    <div className="w-full h-screen">

      {/* Free trial benefits modal — shown once per session for eligible free-plan users */}
      {mode === "admin" && showTrialModal && (
        <TrialBenefitsModal
          loading={trialStarting}
          onDismiss={() => {
            sessionStorage.setItem(`trial_prompt_seen_${user?.id}`, "1");
            setShowTrialModal(false);
          }}
          onStartTrial={async () => {
            setTrialStarting(true);
            try {
              await licensingApi.redeemTrial();
              await refreshLicense();
              sessionStorage.setItem(`trial_prompt_seen_${user?.id}`, "1");
              setShowTrialModal(false);
            } catch (e) {
              console.error("Trial start failed", e);
              // Fall back to billing tab so they can try again
              sessionStorage.setItem(`trial_prompt_seen_${user?.id}`, "1");
              setShowTrialModal(false);
              setJumpToBilling(true);
            } finally {
              setTrialStarting(false);
            }
          }}
        />
      )}

      {/* Soft announcement banner — shown in admin mode when update is available */}
      {mode === "admin" && updateStatus === "available" && (
        <UpdateBanner
          version={updateVersion}
          onUpdateNow={handleBannerUpdateNow}
          onDismiss={() => setUpdateStatus("dismissed")}
        />
      )}

      {/* Forced update modal — takes over during download / install */}
      {mode === "admin" && (
        <UpdateModal
          status={updateStatus}
          version={updateVersion}
          percent={updatePercent}
          onInstall={handleUpdateInstall}
        />
      )}

      <React.Suspense fallback={mode === "photobooth" && selectedEvent ? <div className="fixed inset-0 bg-black" /> : <DashboardSkeleton />}>
      {mode === "photobooth" && selectedEvent ? (
        <PhotoBooth
          frames={frames}
          onShortcut={() => { }}
          initialEvent={selectedEvent}
          onExit={(updatedEvent) => {
            handleExitPhotobooth(updatedEvent);
          }}
        />
      ) : (
        <AdminDashboard
          onLogout={() => {
            // logout() is already called inside AdminDashboard's handleLogoutClick.
            // Setting user = null there causes App to re-render <AuthGate /> here.
            // Nothing extra needed.
          }}
          onStartPhotobooth={handleStartPhotobooth}
          jumpToUpdate={jumpToUpdate}
          onJumpToUpdateHandled={() => setJumpToUpdate(false)}
          jumpToBilling={jumpToBilling}
          onJumpToBillingHandled={() => setJumpToBilling(false)}
          holdOnboardingTour={holdOnboardingTour}
        />
      )}
      </React.Suspense>
    </div>
  );
}
