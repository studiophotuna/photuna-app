// src/dev/DemoCashAcceptor.js
//
// The public demo's stand-in for a coin and bill acceptor. A real acceptor
// sends one pulse per peso and a small USB board turns each pulse into a key
// press (services/cashAcceptor.js). This panel sends the same key presses, so
// the booth's real acceptor code counts them: nothing in the payment screens is
// faked. It only shows while a screen is waiting for cash.

import React, { useEffect, useRef, useState } from "react";
import { onAcceptorWaiting, saveCashAcceptorConfig } from "../services/cashAcceptor";

// The key the demo's "board" sends, and the value of each pulse.
export const DEMO_PULSE = { key: "F24", code: "F24", valuePerPulse: 1 };

export function installDemoCashAcceptor() {
  saveCashAcceptorConfig({ enabled: true, ...DEMO_PULSE });
}

const BILLS = [
  { value: 20, color: "#e8893a" },
  { value: 50, color: "#c2414b" },
  { value: 100, color: "#7c5ab8" },
  { value: 500, color: "#d9b43a" },
];
const COINS = [1, 5, 10];

// Pulses arrive about as fast as a real unit counts a bill: roughly a second
// each, whatever the denomination.
function sendPulses(count, onDone) {
  const perTick = Math.max(1, Math.ceil(count / 40));
  let left = count;
  const timer = setInterval(() => {
    const n = Math.min(perTick, left);
    for (let i = 0; i < n; i += 1) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: DEMO_PULSE.key, code: DEMO_PULSE.code, bubbles: true }));
    }
    left -= n;
    if (left <= 0) {
      clearInterval(timer);
      onDone?.();
    }
  }, 25);
  return () => clearInterval(timer);
}

export default function DemoCashAcceptor() {
  const [waiting, setWaiting] = useState(false);
  const [feeding, setFeeding] = useState(null); // value being counted
  const stopRef = useRef(null);

  useEffect(() => onAcceptorWaiting(setWaiting), []);
  useEffect(() => () => stopRef.current?.(), []);
  useEffect(() => {
    if (!waiting) {
      stopRef.current?.();
      setFeeding(null);
    }
  }, [waiting]);

  if (!waiting) return null;

  const insert = (value) => {
    if (feeding) return;
    setFeeding(value);
    stopRef.current = sendPulses(Math.round(value / DEMO_PULSE.valuePerPulse), () => setFeeding(null));
  };

  return (
    <aside
      aria-label="Cash acceptor (demo)"
      className="fixed z-[2147482000] select-none"
      style={{ right: 20, bottom: 64, width: 248 }}
    >
      <div
        className="rounded-2xl p-3 text-white"
        style={{
          background: "linear-gradient(180deg, #2b2f36 0%, #1b1e23 100%)",
          border: "1px solid rgba(255,255,255,0.12)",
          boxShadow: "0 18px 40px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.08)",
        }}
      >
        <div className="flex items-center justify-between px-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/60">Bill &amp; coin acceptor</span>
          <span className="flex items-center gap-1.5 text-[10px] text-white/60">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: feeding ? "#facc15" : "#22c55e", boxShadow: `0 0 8px ${feeding ? "#facc15" : "#22c55e"}` }}
            />
            {feeding ? "Counting" : "Ready"}
          </span>
        </div>

        {/* The bill slot, with the bill being drawn in */}
        <div className="relative mt-2 h-9 overflow-hidden rounded-lg" style={{ background: "#0d0f12", border: "1px solid rgba(255,255,255,0.1)" }}>
          <div className="absolute inset-x-6 top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ background: "#000", boxShadow: "inset 0 1px 2px rgba(0,0,0,0.9)" }} />
          {feeding && feeding >= 20 && (
            <div
              key={feeding}
              className="absolute left-1/2 top-0 h-full w-24 -translate-x-1/2 rounded-sm"
              style={{
                background: BILLS.find((b) => b.value === feeding)?.color,
                animation: "demoBillIn 1s ease-in forwards",
                opacity: 0.9,
              }}
            />
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          {BILLS.map((b) => (
            <button
              key={b.value}
              type="button"
              disabled={!!feeding}
              onClick={() => insert(b.value)}
              className="flex h-10 items-center justify-center rounded-md text-sm font-bold text-white transition active:scale-95 disabled:opacity-50"
              style={{ background: b.color, boxShadow: "inset 0 0 0 2px rgba(255,255,255,0.25)" }}
            >
              ₱{b.value}
            </button>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          {COINS.map((c) => (
            <button
              key={c}
              type="button"
              disabled={!!feeding}
              onClick={() => insert(c)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold text-slate-800 transition active:scale-95 disabled:opacity-50"
              style={{ background: "radial-gradient(circle at 35% 30%, #f8fafc, #9ca3af)", boxShadow: "inset 0 -2px 0 rgba(0,0,0,0.25)" }}
            >
              ₱{c}
            </button>
          ))}
          <span className="text-[10px] leading-tight text-white/50">Coins</span>
        </div>
        <p className="mt-3 px-1 text-[10px] leading-snug text-white/50">
          Demo: tap a bill or coin to insert it. On a real booth the acceptor sends these pulses itself.
        </p>
      </div>
      <style>{"@keyframes demoBillIn { from { transform: translate(-50%, 0); } to { transform: translate(-50%, -110%); opacity: 0.2; } }"}</style>
    </aside>
  );
}
