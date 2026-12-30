// src/components/settings/PrintsLeftSettings.js
//
// Booth setup → Printing: prints left on each photo printer, from the printer
// (DNP, through DNP's status library) or counted by the booth.

import React, { useCallback, useEffect, useState } from "react";
import {
  getPrintsLeft,
  setRollSize,
  chooseDnpLibrary,
  getLowPaperLevel,
  setLowPaperLevel,
  printsLeftAvailable,
} from "../../services/printsLeft";

const INPUT =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
const BTN =
  "h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

// Where operators get DNP's status library themselves, from DNP. We don't
// ship DNP's files: these are DNP's own free tools, and the booth finds the
// library inside them once they are downloaded or installed.
const DNP_SOURCES = [
  {
    models: "DS-RX1 and DS-RX1HS",
    tool: "DS-RX1 Information Tool",
    from: "DNP Europe",
    page: "https://www.dnpphoto.eu/downloads",
    file: "https://dnp-newprod-wp-content.cellar-c2.services.clever-cloud.com/uploads/2025/08/RX1-Information-2.zip",
    how: "Download the zip and unpack it (Downloads or Desktop is fine). The library is CyStat64.dll inside the RX1-Information folder.",
  },
  {
    models: "DS620, DS820, DS40 and DS80",
    tool: "Printer Info",
    from: "DNP",
    page: "https://dnpphoto.com/downloads",
    file: "https://dnpphoto.com/files/downloads/printerinfo_1.2.1.1.zip",
    how: "Download, unzip and run the installer. The library is cspstat.dll in C:\\DNPPIA\\PrinterInfo.",
  },
];

function openLink(url) {
  const api = typeof window !== "undefined" ? (window.electron || window.api) : null;
  if (api?.openExternal) api.openExternal(url);
  else window.open(url, "_blank", "noopener");
}

function noteText(note) {
  if (!note) return null;
  if (note === "hiti_sdk_needed") return "HiTi printers can't be read yet (HiTi's developer kit is needed). The booth counts its prints instead.";
  if (note === "dnp_library_missing") return "DNP's status library wasn't found on this PC. Get it from DNP (see Get DNP's status library), then Refresh. Until then the booth counts prints.";
  if (note === "busy") return "The printer is busy, so it wasn't asked (DNP advises not to while printing). Showing the booth's count.";
  if (note.startsWith("dnp_error")) return "The printer didn't answer. Check it's on and connected by USB. Showing the booth's count.";
  return null;
}

export default function PrintsLeftSettings({ ui }) {
  const { CardHeading, cardClass } = ui;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [rolls, setRolls] = useState({});
  const [level, setLevel] = useState(() => getLowPaperLevel());
  const [message, setMessage] = useState("");

  const load = useCallback(async (force) => {
    setLoading(true);
    const res = await getPrintsLeft({ force });
    setData(res);
    setLoading(false);
  }, []);
  useEffect(() => { load(false); }, [load]);

  if (!printsLeftAvailable()) {
    return (
      <div className={cardClass}>
        <CardHeading title="Prints left" description="Shown on the Windows booth app, which is connected to the printer." />
      </div>
    );
  }

  const saveRoll = async (name) => {
    const res = await setRollSize(name, rolls[name]);
    setMessage(res?.ok ? `Roll set for ${name}.` : res?.error || "Couldn't save the roll size.");
    if (res?.ok) { setRolls((r) => ({ ...r, [name]: "" })); load(false); }
  };

  const choose = async () => {
    const res = await chooseDnpLibrary();
    if (res?.ok) { setMessage("DNP's status library is set."); load(true); }
    else if (res?.error) setMessage(res.error);
  };

  const printers = data?.printers || [];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className={`xl:col-span-2 ${cardClass}`}>
        <CardHeading
          title="Prints left"
          description="Read from DNP printers through DNP's status library; other printers are counted by the booth from the roll you load."
        >
          <button type="button" className={BTN} onClick={() => load(true)} disabled={loading}>
            {loading ? "Checking…" : "Refresh"}
          </button>
        </CardHeading>

        {printers.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            {loading ? "Checking printers…" : "No DNP or HiTi printer found. Connect the printer and install its driver, then Refresh."}
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-700">
            {printers.map((p) => {
              const low = typeof p.remaining === "number" && p.remaining <= level;
              const pct = typeof p.remaining === "number" && p.initial ? Math.min(100, Math.round((p.remaining / p.initial) * 100)) : null;
              return (
                <li key={p.name} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800 dark:text-slate-200">{p.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>{p.brand}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
                          {p.source === "printer" ? "From the printer" : p.source === "counted" ? "Counted by the booth" : "Unknown"}
                        </span>
                        {p.statusText && <span>{p.statusText}</span>}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`text-2xl font-semibold tabular-nums ${low ? "text-amber-600" : "text-slate-900 dark:text-slate-100"}`}>
                        {typeof p.remaining === "number" ? p.remaining : "—"}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {p.initial ? `of ${p.initial}` : "prints left"}{low ? " · low" : ""}
                      </div>
                    </div>
                  </div>
                  {pct !== null && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className={`h-full rounded-full ${low ? "bg-amber-500" : "bg-blue-600"}`} style={{ width: `${pct}%` }} />
                    </div>
                  )}
                  {noteText(p.note) && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{noteText(p.note)}</p>}
                  {p.source !== "printer" && (
                    <div className="mt-2 flex items-center gap-2">
                      <label className="text-xs text-slate-600 dark:text-slate-300" htmlFor={`roll-${p.name}`}>New roll loaded, prints:</label>
                      <input
                        id={`roll-${p.name}`}
                        type="number"
                        min="0"
                        step="1"
                        placeholder={p.brand === "HiTi" ? "e.g. 500" : "e.g. 700"}
                        value={rolls[p.name] ?? ""}
                        onChange={(e) => setRolls((r) => ({ ...r, [p.name]: e.target.value }))}
                        className={`${INPUT} w-28`}
                      />
                      <button type="button" className={BTN} onClick={() => saveRoll(p.name)} disabled={!rolls[p.name]}>Set</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {message && <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-300">{message}</p>}
      </div>

      <div className={`${cardClass} self-start`}>
        <CardHeading title="Low paper warning" />
        <div className="mt-2 flex items-center gap-2">
          <label htmlFor="paper-low" className="text-sm text-slate-700 dark:text-slate-200">Warn at</label>
          <input
            id="paper-low"
            type="number"
            min="1"
            value={level}
            onChange={(e) => setLevel(setLowPaperLevel(e.target.value))}
            className={`${INPUT} w-24`}
          />
          <span className="text-sm text-slate-500 dark:text-slate-400">prints left</span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          The figure turns amber, and the Paper low webhook fires once per roll (Booth setup → Integrations).
        </p>
        <div className="mt-4 text-xs font-medium text-slate-700 dark:text-slate-200">DNP status library</div>
        <p className="mt-1 break-all text-xs text-slate-500 dark:text-slate-400">
          {data?.libraries?.length
            ? `Found: ${data.libraries.map((l) => `${l.file} (${l.bits}-bit)`).join("; ")}`
            : "Not found on this PC yet."}
        </p>

        <div className="mt-4 text-xs font-medium text-slate-700 dark:text-slate-200">Get DNP&apos;s status library</div>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          To read prints left from a DNP printer, download DNP&apos;s free tool for your model from DNP. The booth finds the library by itself; press Refresh afterwards.
        </p>
        <ul className="mt-2 space-y-3">
          {DNP_SOURCES.map((src) => (
            <li key={src.tool} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{src.models}</div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{src.tool}, from {src.from}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{src.how}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={BTN} onClick={() => openLink(src.file)}>Download</button>
                <button type="button" className={BTN} onClick={() => openLink(src.page)}>DNP&apos;s download page</button>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Saved it somewhere else? Point the booth at it:
        </p>
        <button type="button" className={`${BTN} mt-2`} onClick={choose}>Choose the library…</button>
      </div>
    </div>
  );
}
