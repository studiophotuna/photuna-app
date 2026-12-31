import React, { useEffect, useState } from "react";
import { BoothButton, TYPE, panelStyle } from "./boothUi";
import { OPERATOR_PIN_MAX_LENGTH, verifyOperatorPin } from "../../utils/operatorPin";

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

/**
 * A number pad that asks for the operator PIN before an operator-only action
 * runs. onVerified is called only after the PIN matches the stored hash.
 * With no PIN set for the event, it explains where to set one and never
 * calls onVerified.
 */
export default function OperatorPinPad({
  open,
  pinHash,
  theme,
  title = "Operator PIN",
  isTagalog = false,
  onCancel,
  onVerified,
}) {
  const [digits, setDigits] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!open) {
      setDigits("");
      setError("");
    }
  }, [open]);

  useEffect(() => {
    if (!lockedUntil) return undefined;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [lockedUntil]);

  if (!open) return null;

  const locked = lockedUntil > now;
  const secondsLeft = Math.max(0, Math.ceil((lockedUntil - now) / 1000));

  const press = (d) => {
    if (locked || checking) return;
    setError("");
    setDigits((prev) => (prev.length >= OPERATOR_PIN_MAX_LENGTH ? prev : prev + d));
  };

  const submit = async () => {
    if (locked || checking || !digits) return;
    setChecking(true);
    const ok = await verifyOperatorPin(digits, pinHash);
    setChecking(false);
    setDigits("");
    if (ok) {
      setAttempts(0);
      onVerified?.();
      return;
    }
    const next = attempts + 1;
    if (next >= MAX_ATTEMPTS) {
      setAttempts(0);
      setLockedUntil(Date.now() + LOCKOUT_MS);
      setNow(Date.now());
      setError(isTagalog ? "Masyadong maraming mali. Maghintay sandali." : "Too many wrong tries. Please wait.");
    } else {
      setAttempts(next);
      setError(isTagalog ? "Mali ang PIN." : "Wrong PIN.");
    }
  };

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[200] flex items-center justify-center"
      style={{ backgroundColor: "rgba(0,0,0,0.55)" }}
    >
      <div style={panelStyle(theme, { width: 340, maxWidth: "92vw", padding: 24 })}>
        <div style={{ ...TYPE.title, color: theme.text, textAlign: "center" }}>{title}</div>

        {!pinHash ? (
          <>
            <p className="mt-3 text-center" style={{ ...TYPE.body, color: theme.muted }}>
              {isTagalog
                ? "Walang operator PIN para sa event na ito. Mag-set ng PIN sa dashboard: Payment → Operator PIN."
                : "No operator PIN is set for this event. Set one in the dashboard under Payment → Operator PIN."}
            </p>
            <BoothButton theme={theme} variant="secondary" fullWidth style={{ marginTop: 20 }} onClick={onCancel}>
              {isTagalog ? "Isara" : "Close"}
            </BoothButton>
          </>
        ) : (
          <>
            <div
              className="mt-4 flex justify-center gap-2"
              aria-live="polite"
              style={{ minHeight: 20, color: theme.text, letterSpacing: "0.3em", fontSize: 22 }}
            >
              {digits ? "•".repeat(digits.length) : <span style={{ color: theme.muted, fontSize: 14, letterSpacing: 0 }}>{isTagalog ? "Ilagay ang PIN" : "Enter PIN"}</span>}
            </div>
            <div className="mt-2 text-center text-sm" style={{ minHeight: 20, color: "#dc2626" }}>
              {locked ? `${error || ""} ${secondsLeft}s` : error}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {keys.map((k, i) =>
                k === "" ? (
                  <span key={i} />
                ) : (
                  <BoothButton
                    key={i}
                    theme={theme}
                    variant="secondary"
                    disabled={locked || checking}
                    aria-label={k === "⌫" ? "Delete" : k}
                    onClick={() => (k === "⌫" ? setDigits((p) => p.slice(0, -1)) : press(k))}
                    style={{ height: 56, fontSize: 20 }}
                  >
                    {k}
                  </BoothButton>
                )
              )}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <BoothButton theme={theme} variant="secondary" onClick={onCancel}>
                {isTagalog ? "Kanselahin" : "Cancel"}
              </BoothButton>
              <BoothButton theme={theme} disabled={locked || !digits} loading={checking} onClick={submit}>
                {isTagalog ? "Kumpirmahin" : "Confirm"}
              </BoothButton>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
