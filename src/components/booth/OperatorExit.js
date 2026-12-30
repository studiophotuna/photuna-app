// src/components/booth/OperatorExit.js
//
// The operator's way out of the booth, on every platform: press and hold the
// top-left corner of the screen for 3 seconds (or press Esc on a keyboard).
// A dialog then asks for the account password before it opens the dashboard,
// because the dashboard holds payment settings and reports and a guest must
// not get in.
//
// Accounts that sign in with Google have no password, and a booth at an event
// may be offline. In those two cases the operator types the account's email
// address instead: guests do not know it, and it needs no internet.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../services/supabase";
import { useAuth } from "../../context/AuthContext";
import { getOperatorActions } from "../../services/operatorActions";

const HOLD_MS = 3000;
const MAX_TRIES = 5;
const LOCK_MS = 60_000;

function hasPassword(user) {
  const providers = user?.app_metadata?.providers;
  if (Array.isArray(providers)) return providers.includes("email");
  return (user?.app_metadata?.provider ?? "email") === "email";
}

function isNetworkError(err) {
  const msg = String(err?.message || err || "");
  return err?.name === "AuthRetryableFetchError" || /fetch|network|offline|timed? ?out/i.test(msg);
}

export default function OperatorExit({ onExit }) {
  const { user } = useAuth() || {};
  const email = user?.email || "";
  const [open, setOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const [value, setValue] = useState("");
  const [mode, setMode] = useState("password"); // "password" | "email"
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);
  // After the password check: "choose" lists operator actions (e.g. mark a
  // jammed acceptor payment as paid) next to "Leave the booth".
  const [step, setStep] = useState("verify");
  const [choices, setChoices] = useState([]);
  const triesRef = useRef(0);
  const holdTimer = useRef(null);
  const inputRef = useRef(null);

  const openDialog = useCallback(() => {
    setMode(hasPassword(user) && navigator.onLine !== false ? "password" : "email");
    setValue("");
    setError("");
    setStep("verify");
    setOpen(true);
  }, [user]);

  // Esc opens it on a booth with a keyboard (the dashboard's shortcut list
  // already promised "Esc: exit booth mode").
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (open) setOpen(false);
      else openDialog();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openDialog]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open, mode]);

  useEffect(() => () => clearTimeout(holdTimer.current), []);

  const startHold = (e) => {
    e.stopPropagation();
    clearTimeout(holdTimer.current);
    setHolding(true);
    holdTimer.current = setTimeout(() => {
      setHolding(false);
      openDialog();
    }, HOLD_MS);
  };
  const endHold = (e) => {
    e?.stopPropagation?.();
    clearTimeout(holdTimer.current);
    setHolding(false);
  };

  // Password (or email) accepted: offer the actions that apply right now, or
  // leave straight away when there are none.
  const verified = () => {
    triesRef.current = 0;
    const list = getOperatorActions();
    if (list.length) {
      setChoices(list);
      setStep("choose");
      return;
    }
    leave();
  };

  const runAction = async (action) => {
    setOpen(false);
    setStep("verify");
    try { await action.run(); } catch (err) { console.warn("[operator] action failed:", err?.message); }
  };

  const leave = () => {
    // A preloaded camera stream would otherwise keep the camera on.
    try {
      window.__cameraStream?.getTracks?.().forEach((t) => t.stop());
      window.__cameraStream = null;
    } catch {}
    setOpen(false);
    onExit?.();
  };

  const fail = (message) => {
    triesRef.current += 1;
    if (triesRef.current >= MAX_TRIES) {
      triesRef.current = 0;
      setLockedUntil(Date.now() + LOCK_MS);
      setError("Too many tries. Wait a minute, then try again.");
    } else {
      setError(message);
    }
    setValue("");
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (Date.now() < lockedUntil) {
      setError("Too many tries. Wait a minute, then try again.");
      return;
    }
    if (!value) return;

    if (mode === "email") {
      if (email && value.trim().toLowerCase() === email.toLowerCase()) {
        verified();
      } else {
        fail("That is not this account's email address.");
      }
      return;
    }

    setBusy(true);
    setError("");
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email, password: value });
      if (authError) {
        if (isNetworkError(authError)) {
          setMode("email");
          setValue("");
          setError("No internet, so the password can't be checked. Type the account's email address instead.");
        } else {
          fail("Wrong password.");
        }
        return;
      }
      verified();
    } catch (err) {
      if (isNetworkError(err)) {
        setMode("email");
        setValue("");
        setError("No internet, so the password can't be checked. Type the account's email address instead.");
      } else {
        fail(err?.message || "Could not check the password.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Hidden hold area: top-left corner, below an iPad's status bar. */}
      <div
        aria-hidden="true"
        className="fixed left-0 z-[70] touch-none select-none"
        style={{ top: 0, width: 72, height: "calc(72px + var(--safe-top, 0px))", WebkitTouchCallout: "none" }}
        onPointerDown={startHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        {holding && (
          <span
            className="absolute rounded-full border-2 border-white/70 bg-black/30"
            style={{ left: 16, top: "calc(16px + var(--safe-top, 0px))", width: 40, height: 40, animation: `operator-hold ${HOLD_MS}ms linear forwards` }}
          />
        )}
        <style>{"@keyframes operator-hold{from{transform:scale(.4);opacity:.3}to{transform:scale(1);opacity:1}}"}</style>
      </div>

      {open && (
        <div
          className="photuna-ui fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="operator-exit-title"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {step === "choose" ? (
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
              <h2 id="operator-exit-title" className="text-lg font-semibold">Operator options</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Choose what to do. Guests never see these.</p>
              <div className="mt-4 space-y-2">
                {choices.map((action) => {
                  const description = typeof action.description === "function" ? action.description() : action.description;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => runAction(action)}
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-left hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      <span className="block text-sm font-semibold">{action.label}</span>
                      {description && <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{description}</span>}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={leave}
                  className="w-full rounded-xl border border-slate-200 px-4 py-3 text-left hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <span className="block text-sm font-semibold">Leave the booth</span>
                  <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">Stop the booth and open the dashboard.</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => { setOpen(false); setStep("verify"); }}
                className="mt-4 h-11 w-full rounded-lg border border-slate-300 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          ) : (
          <form
            onSubmit={submit}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
          >
            <h2 id="operator-exit-title" className="text-lg font-semibold">Operator</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {mode === "password"
                ? "Enter your account password to continue."
                : "Type this account's email address to continue."}
            </p>

            <label className="mt-4 block text-sm font-medium" htmlFor="operator-exit-input">
              {mode === "password" ? "Password" : "Account email"}
            </label>
            <input
              id="operator-exit-input"
              ref={inputRef}
              type={mode === "password" ? "password" : "email"}
              autoComplete={mode === "password" ? "current-password" : "off"}
              autoCapitalize="none"
              spellCheck={false}
              value={value}
              onChange={(e) => { setValue(e.target.value); setError(""); }}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950"
            />
            {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="h-11 flex-1 rounded-lg border border-slate-300 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !value}
                className="h-11 flex-1 rounded-lg bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy ? "Checking…" : "Continue"}
              </button>
            </div>

          </form>
          )}
        </div>
      )}
    </>
  );
}
