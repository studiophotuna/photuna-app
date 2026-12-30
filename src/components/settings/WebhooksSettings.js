// src/components/settings/WebhooksSettings.js
//
// Booth setup → Integrations: the operator chooses which booth moments call
// which web addresses (lights on a Raspberry Pi, Home Assistant, a smart
// plug). Saved on this booth only. See src/services/boothWebhooks.js.

import React, { useMemo, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  WEBHOOK_MOMENTS,
  TRIGGER_MOMENTS,
  getWebhookConfig,
  saveWebhookConfig,
  testWebhook,
  isValidWebhookUrl,
} from "../../services/boothWebhooks";

const INPUT =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";

function ResultChip({ result }) {
  if (!result) return null;
  if (result.pending) return <span className="text-[11px] text-slate-400">Sending…</span>;
  return result.ok ? (
    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
      Answered{result.status ? ` ${result.status}` : ""}{typeof result.ms === "number" ? ` · ${result.ms} ms` : ""}
    </span>
  ) : (
    <span className="text-[11px] font-medium text-red-600 dark:text-red-400" role="alert">
      {result.error || (result.status ? `Answered ${result.status}` : "No answer")}
    </span>
  );
}

export default function WebhooksSettings({ ui }) {
  const { CardHeading, SettingRow, SettingToggle, SettingSegmented, cardClass } = ui;
  const [cfg, setCfg] = useState(() => getWebhookConfig());
  const [results, setResults] = useState({});

  const update = (patch) => setCfg((prev) => saveWebhookConfig({ ...prev, ...patch }));
  const updateMoment = (id, patch) =>
    setCfg((prev) => saveWebhookConfig({ ...prev, moments: { ...prev.moments, [id]: { ...prev.moments[id], ...patch } } }));

  const runTest = async (id) => {
    setResults((r) => ({ ...r, [id]: { pending: true } }));
    const result = await testWebhook(cfg, id);
    setResults((r) => ({ ...r, [id]: result }));
  };

  // A browser page served over https can't call plain http:// addresses.
  const browserOnly = useMemo(() => {
    const electron = typeof navigator !== "undefined" && /Electron/i.test(navigator.userAgent || "");
    let nativeApp = false;
    try { nativeApp = Capacitor.isNativePlatform(); } catch {}
    return !electron && !nativeApp;
  }, []);

  const single = cfg.mode === "single";
  const queryFormat = single && cfg.format === "query";
  const tickTriggerEvents = () =>
    setCfg((prev) =>
      saveWebhookConfig({
        ...prev,
        moments: Object.fromEntries(
          WEBHOOK_MOMENTS.map((m) => [m.id, { ...prev.moments[m.id], enabled: TRIGGER_MOMENTS.includes(m.id) }])
        ),
      })
    );
  const enabledCount = WEBHOOK_MOMENTS.filter((m) => cfg.moments[m.id]?.enabled).length;
  const exampleMessage = JSON.stringify(
    {
      moment: "session_started",
      time: "2026-12-30T14:05:12.000Z",
      eventId: "…",
      eventName: "Santos-Reyes Wedding",
      sessionId: "…",
      source: "studio-photuna",
    },
    null,
    2
  );

  const exampleQuery = [
    "?event_type=session_start&param1=Print",
    "?event_type=countdown_start&param1=5",
    "?event_type=countdown&param1=20",
    "?event_type=capture_start",
    "?event_type=printing&param1=print.jpg&param2=1&param3=DS-RX1",
    "?event_type=file_upload&param1=final.png&param2=https://gallery…&param3=photo&param4=Event",
    "?event_type=session_end",
  ].join("\n");

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className={`xl:col-span-2 ${cardClass}`}>
        <CardHeading
          title="Booth webhooks"
          description="Call web addresses at moments in a guest session, so lights, a Raspberry Pi or Home Assistant can react. Saved on this booth only."
        />

        <div className="mt-2">
          <SettingRow label="Send webhooks" description="Turn off to stop every call without losing your addresses.">
            <SettingToggle label="Send webhooks" checked={cfg.enabled} onChange={(v) => update({ enabled: v })} />
          </SettingRow>

          <SettingRow
            label="How to call"
            description={single
              ? "One address receives every chosen moment."
              : "Each moment calls its own address, e.g. /lights/on and /lights/off."}
          >
            <SettingSegmented
              label="How to call"
              value={cfg.mode}
              onChange={(v) => update({ mode: v })}
              options={[
                { value: "perMoment", short: "Address per moment", label: "Address per moment" },
                { value: "single", short: "One address", label: "One address" },
              ]}
            />
          </SettingRow>

          {single ? (
            <div className="py-3 border-b border-slate-100 dark:border-slate-700">
              <label htmlFor="webhook-single-url" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                Address
              </label>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {queryFormat
                  ? "Receives a GET for each moment ticked below, with the event in the address."
                  : "Receives a POST with a JSON message for each moment ticked below."}
              </p>
              <input
                id="webhook-single-url"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="http://192.168.1.50:5000/booth"
                value={cfg.singleUrl}
                onChange={(e) => update({ singleUrl: e.target.value })}
                className={`${INPUT} mt-2`}
              />
              {cfg.singleUrl && !isValidWebhookUrl(cfg.singleUrl) && (
                <p className="mt-1 text-xs text-amber-600">Use a full address starting with http:// or https://</p>
              )}
              <div className="mt-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-800 dark:text-slate-200">Format</div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Event-type query sends ?event_type=…&amp;param1=…, the format many photo booth apps use, so existing light and trigger scripts work unchanged.
                  </p>
                </div>
                <SettingSegmented
                  label="Format"
                  value={cfg.format}
                  onChange={(v) => update({ format: v })}
                  options={[
                    { value: "json", short: "JSON (POST)", label: "JSON (POST)" },
                    { value: "query", short: "Event-type query (GET)", label: "Event-type query (GET)" },
                  ]}
                />
              </div>
            </div>
          ) : (
            <SettingRow label="Request type" description="GET simply opens the address. POST also sends the JSON message.">
              <SettingSegmented
                label="Request type"
                value={cfg.method}
                onChange={(v) => update({ method: v })}
                options={[
                  { value: "GET", short: "GET", label: "GET" },
                  { value: "POST", short: "POST (JSON)", label: "POST (JSON)" },
                ]}
              />
            </SettingRow>
          )}

          <div className="py-3">
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">Extra header (optional)</div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">For an address that needs a token, e.g. Authorization: Bearer …</p>
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
              <input
                aria-label="Header name"
                placeholder="Header name"
                autoCapitalize="none"
                spellCheck={false}
                value={cfg.headerName}
                onChange={(e) => update({ headerName: e.target.value.replace(/[^A-Za-z0-9-]/g, "") })}
                className={INPUT}
              />
              <input
                aria-label="Header value"
                placeholder="Value"
                autoCapitalize="none"
                spellCheck={false}
                value={cfg.headerValue}
                onChange={(e) => update({ headerValue: e.target.value })}
                className={INPUT}
              />
            </div>
          </div>
        </div>

        <div className="mt-4">
          <CardHeading
            title="Moments"
            description={`Tick the moments that should call ${single ? "the address" : "an address"}. ${enabledCount} of ${WEBHOOK_MOMENTS.length} on.`}
          >
            <button
              type="button"
              onClick={tickTriggerEvents}
              className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Tick the standard trigger events
            </button>
          </CardHeading>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-700">
            {WEBHOOK_MOMENTS.map((m) => {
              const entry = cfg.moments[m.id] || {};
              const urlId = `webhook-url-${m.id}`;
              return (
                <li key={m.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800 dark:text-slate-200">{m.label}</div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{m.description}</p>
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => runTest(m.id)}
                        disabled={single ? !isValidWebhookUrl(cfg.singleUrl) : !isValidWebhookUrl(entry.url)}
                        className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Test
                      </button>
                      <SettingToggle label={m.label} checked={!!entry.enabled} onChange={(v) => updateMoment(m.id, { enabled: v })} />
                    </div>
                  </div>
                  {!single && (
                    <div className="relative mt-2">
                      {/* relative: keeps this hidden label inside the row. Without it the
                          label was placed against the page and made the whole page
                          scroll as well as the settings panel (two scrollbars). */}
                      <label htmlFor={urlId} className="sr-only">{m.label} address</label>
                      <input
                        id={urlId}
                        type="url"
                        inputMode="url"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder={m.id === "session_started" ? "http://192.168.1.50/lights/on" : m.id === "session_finished" ? "http://192.168.1.50/lights/off" : "http://…"}
                        value={entry.url}
                        onChange={(e) => updateMoment(m.id, { url: e.target.value })}
                        className={INPUT}
                      />
                      {entry.url && !isValidWebhookUrl(entry.url) && (
                        <p className="mt-1 text-xs text-amber-600">Use a full address starting with http:// or https://</p>
                      )}
                    </div>
                  )}
                  <div className="mt-1"><ResultChip result={results[m.id]} /></div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className={`${cardClass} self-start`}>
        <CardHeading title="How it works" />
        <ul className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <li>Calls happen in the background and give up after 5 seconds, so guests never wait on them.</li>
          <li>No photos, names or emails are sent: only the moment, the time, the event and a session ID.</li>
          <li>Settings stay on this booth. Another booth, even on the same account, keeps its own.</li>
          <li>Use Test to check that your device answers before an event.</li>
        </ul>
        {browserOnly && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            In a web browser, only https:// addresses work. For a device on your local network (http://), run the booth in the Windows or iPad app.
          </p>
        )}
        <div className="mt-4 text-xs font-medium text-slate-700 dark:text-slate-200">{queryFormat ? "Example calls" : "Example JSON message"}</div>
        <pre className="mt-1 overflow-x-auto rounded-lg bg-slate-100 p-3 text-[11px] leading-relaxed text-slate-700 dark:bg-slate-800 dark:text-slate-200">{queryFormat ? exampleQuery : exampleMessage}</pre>
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Countdown and photo moments add details such as the shot number. Session finished adds whether it completed or was cancelled.
        </p>
      </div>
    </div>
  );
}
