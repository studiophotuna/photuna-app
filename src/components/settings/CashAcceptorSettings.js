// src/components/settings/CashAcceptorSettings.js
//
// Booth setup → Integrations: a pulse coin or bill acceptor plugged into this
// booth through a USB board that sends a key press per pulse. Saved on this
// booth only. See src/services/cashAcceptor.js.

import React, { useEffect, useRef, useState } from "react";
import {
  getCashAcceptorConfig,
  saveCashAcceptorConfig,
  isPulseAcceptorReady,
  describePulseKey,
  learnPulseKey,
  listenForPulses,
} from "../../services/cashAcceptor";

const INPUT =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
const BTN =
  "h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

export default function CashAcceptorSettings({ ui, currency = "PHP" }) {
  const { CardHeading, SettingRow, SettingToggle, cardClass } = ui;
  const [cfg, setCfg] = useState(() => getCashAcceptorConfig());
  const [learning, setLearning] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState({ pulses: 0, amount: 0 });
  const stopTestRef = useRef(null);

  const update = (patch) => setCfg((prev) => saveCashAcceptorConfig({ ...prev, ...patch }));

  const learn = async () => {
    setLearning(true);
    const found = await learnPulseKey();
    setLearning(false);
    if (found) update({ key: found.key, code: found.code });
  };

  const stopTest = () => {
    stopTestRef.current?.();
    stopTestRef.current = null;
    setTesting(false);
  };
  const startTest = () => {
    stopTest();
    setTest({ pulses: 0, amount: 0 });
    stopTestRef.current = listenForPulses((value) => {
      setTest((t) => ({ pulses: t.pulses + 1, amount: Math.round((t.amount + value) * 100) / 100 }));
    }, cfg);
    setTesting(true);
  };
  useEffect(() => () => stopTestRef.current?.(), []);
  // A change to the key or value restarts the test with the new settings.
  useEffect(() => { if (testing) startTest(); }, [cfg.key, cfg.code, cfg.valuePerPulse]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = isPulseAcceptorReady(cfg);
  const keyLabel = describePulseKey(cfg);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className={`xl:col-span-2 ${cardClass}`}>
        <CardHeading
          title="Coin and bill acceptor (pulse)"
          description="For vendo-style acceptors connected through a USB pulse board that sends a key press for each pulse. Saved on this booth only."
        />
        <div className="mt-2">
          <SettingRow label="Use a pulse acceptor" description="Then choose Cash → Hardware in an event's Payment settings.">
            <SettingToggle label="Use a pulse acceptor" checked={cfg.enabled} onChange={(v) => update({ enabled: v })} />
          </SettingRow>

          <SettingRow
            label="Pulse key"
            description={learning
              ? "Insert a coin now, or press the key the board sends. Esc cancels."
              : keyLabel
                ? `Each "${keyLabel}" key press counts as one pulse.`
                : "Insert a coin with Learn on, so the booth knows which key the board sends."}
            disabled={!cfg.enabled}
          >
            <div className="flex items-center gap-2">
              {keyLabel && !learning && (
                <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">{keyLabel}</span>
              )}
              <button type="button" className={BTN} onClick={learn} disabled={!cfg.enabled || learning}>
                {learning ? "Listening…" : keyLabel ? "Learn again" : "Learn"}
              </button>
            </div>
          </SettingRow>

          <SettingRow
            label="Value per pulse"
            description="How much money one pulse is worth, as programmed on the acceptor (often 1, so a ₱20 bill sends 20 pulses)."
            htmlFor="acceptor-value"
            disabled={!cfg.enabled}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-400">{currency}</span>
              <input
                id="acceptor-value"
                type="number"
                min="0.01"
                step="0.01"
                value={cfg.valuePerPulse}
                disabled={!cfg.enabled}
                onChange={(e) => update({ valuePerPulse: Number(e.target.value) })}
                className={`${INPUT} w-24`}
              />
            </div>
          </SettingRow>
        </div>

        <div className="mt-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-800 dark:text-slate-200">Test the acceptor</div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Start, then insert coins or bills and check the total matches.</p>
            </div>
            {testing ? (
              <button type="button" className={BTN} onClick={stopTest}>Stop</button>
            ) : (
              <button type="button" className={BTN} onClick={startTest} disabled={!ready}>Start test</button>
            )}
          </div>
          <div className="mt-3 flex items-baseline gap-4" role="status" aria-live="polite">
            <span className="text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {currency} {test.amount.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {test.pulses} {test.pulses === 1 ? "pulse" : "pulses"}{testing ? " · listening" : ""}
            </span>
          </div>
        </div>
      </div>

      <div className={`${cardClass} self-start`}>
        <CardHeading title="How it works" />
        <ul className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <li>The booth counts money from the moment it starts, so cash inserted early still counts.</li>
          <li>Once the amount due is reached, the session (or the extra copies) continues by itself.</li>
          <li>The payment screen's timer pauses once money goes in, so a guest is never sent back mid-payment.</li>
          <li>No change is given. Anything over the price is recorded with the payment.</li>
          <li>Guests pay only through the machine: there is no operator button on screen. If the acceptor jams, hold the top-left corner for 3 seconds (or press Esc), enter your password and choose Mark this payment as paid.</li>
        </ul>
        <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          Serial acceptors (ITL, JCM, MEI, ccTalk) need their own driver and aren&apos;t supported yet.
        </p>
      </div>
    </div>
  );
}
