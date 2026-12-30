// electron/printerMedia.js
//
// "Prints left" for the booth's photo printers.
//
// 1. Read from the printer (DNP): DNP's own status library (CyStat64.dll for
//    the DS-RX1/RX1HS, CspStat.dll for the DS40/80/620/820, shipped with DNP's
//    Status App and Printer Info). It is called through a PowerShell bridge in
//    the DLL's own bitness (64-bit DLL → 64-bit PowerShell, 32-bit DLL → the
//    SysWOW64 one), so no extra helper program has to ship. As DNP advises, it
//    is only asked while the printer is idle: a status call during printing
//    can block it.
// 2. Counted by the booth: for printers we can't read (HiTi until its SDK is
//    available, or a DNP without the library), the operator enters the prints
//    on a new roll and every print the booth sends is subtracted.
//
// DNP's figures include a reserve the printer keeps back; DNP's Printer Info
// shows 50 fewer than the raw counter (a full 700-print roll reads 750), so
// the same 50 is taken off here.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const DNP_RESERVE = 50;
const CACHE_MS = 60_000;
const GRACE_AFTER_PRINT_MS = 20_000;
const DNP_NAME_RE = /DNP|DS620|DS820|DS-?RX1|DS40|DS80|DP-?DS|QW410|IDW|Imagingcomm|Citizen.*CY/i;
const HITI_NAME_RE = /HiTi|Hi-Ti|P5[1-9]\dS?|P7[2-5]\dL|P910L/i;

// DNP status codes (group bits | detail bits), as documented in community code
// built on DNP's status library.
const DNP_STATUS = {
  0x00010001: "Ready",
  0x00010002: "Printing",
  0x00010004: "Paused",
  0x00010008: "Paper end",
  0x00010010: "Ribbon end",
  0x00010020: "Cooling the head",
  0x00010040: "Cooling the motor",
  0x00020001: "Cover open",
  0x00020002: "Paper jam",
  0x00020004: "Ribbon error",
  0x00020008: "Paper error",
  0x00020010: "Data error",
  0x00020020: "Scrap box full or missing",
  0x00080001: "System error",
};

function describeDnpStatus(code) {
  if (typeof code !== "number" || code < 0) return null;
  if (DNP_STATUS[code]) return DNP_STATUS[code];
  if (code & 0x00040000) return "Hardware error";
  if (code & 0x00080000) return "System error";
  if (code & 0x00020000) return "Needs attention";
  if (code & 0x00010000) return "Ready";
  return null;
}

function dllBitness(file) {
  try {
    const fd = fs.openSync(file, "r");
    const head = Buffer.alloc(4096);
    fs.readSync(fd, head, 0, head.length, 0);
    fs.closeSync(fd);
    const pe = head.readUInt32LE(0x3c);
    const machine = head.readUInt16LE(pe + 4);
    if (machine === 0x8664) return 64;
    if (machine === 0x14c) return 32;
  } catch {}
  return null;
}

function findFiles(roots, names, depth) {
  const found = [];
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  const walk = (dir, level) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isFile() && wanted.has(e.name.toLowerCase())) found.push(full);
      else if (e.isDirectory() && level < depth) walk(full, level + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return found;
}

module.exports = function registerPrinterMedia({ safeHandle, store, app, getPrinters, dialog, BrowserWindow }) {
  let printingUntil = 0;
  let cache = null;
  let cacheAt = 0;
  let dllCache = null;

  const counters = () => store.get("printerMediaCounters") || {};
  const saveCounters = (next) => store.set("printerMediaCounters", next);

  /** Called by print-photo after each successful print. */
  function notePrinted(printerName, copies = 1) {
    printingUntil = Date.now() + GRACE_AFTER_PRINT_MS;
    cacheAt = 0;
    if (!printerName) return;
    // Strip prints go through the "<printer>-STRIP" profile: same roll.
    printerName = String(printerName).replace(/-STRIP$/i, "");
    const all = counters();
    const c = all[printerName];
    if (c && typeof c.remaining === "number") {
      all[printerName] = { ...c, remaining: Math.max(0, c.remaining - Math.max(1, Number(copies) || 1)), updatedAt: new Date().toISOString() };
      saveCounters(all);
    }
  }
  function notePrinting() { printingUntil = Date.now() + 10 * 60_000; }

  // DNP's library: the operator's choice first, then what ships with the app,
  // then DNP's own tools if they are installed.
  function findDnpDlls() {
    if (dllCache) return dllCache;
    const chosen = store.get("dnpStatusDllPath");
    const roots = [];
    if (process.resourcesPath) roots.push(path.join(process.resourcesPath, "vendor", "dnp"));
    roots.push(path.join(__dirname, "vendor", "dnp"));
    // DNP's installers use Program Files or C:\ (Printer Info: C:\DNPPIA);
    // the RX1 tool is a zip operators usually unpack in Downloads or Desktop.
    const home = os.homedir();
    const programDirs = [
      process.env["ProgramFiles"], process.env["ProgramFiles(x86)"], "C:\\",
      path.join(home, "Downloads"), path.join(home, "Desktop"), path.join(home, "Documents"),
    ].filter(Boolean);
    for (const base of programDirs) {
      let entries = [];
      try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch {}
      for (const e of entries) {
        if (e.isDirectory() && /dnp|printer ?info|rx1|dai nippon|information/i.test(e.name)) roots.push(path.join(base, e.name));
      }
    }
    const files = findFiles(roots, ["CyStat64.dll", "CyStat.dll", "CspStat.dll"], 3);
    if (chosen && fs.existsSync(chosen)) files.unshift(chosen);
    dllCache = [...new Set(files)].map((file) => ({ file, bits: dllBitness(file) })).filter((d) => d.bits);
    return dllCache;
  }

  function pickDll(printerName, dlls) {
    const rx1 = /RX1/i.test(printerName);
    const byName = (re) => dlls.find((d) => re.test(path.basename(d.file)));
    return (rx1 ? byName(/^CyStat64/i) || byName(/^CyStat/i) : byName(/^CspStat/i)) || dlls[0] || null;
  }

  function runDnpBridge(dll, printerNames) {
    return new Promise((resolve) => {
      const psExe = dll.bits === 32
        ? path.join(process.env.SystemRoot || "C:\\Windows", "SysWOW64", "WindowsPowerShell", "v1.0", "powershell.exe")
        : path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const dllPath = dll.file.replace(/\\/g, "\\\\");
      const names = JSON.stringify(printerNames).replace(/'/g, "''");
      const script = `
$ErrorActionPreference = 'Stop'
$src = @"
using System;
using System.Runtime.InteropServices;
public static class PhotunaDnp {
  [DllImport("${dllPath}", CharSet = CharSet.Unicode, CallingConvention = CallingConvention.StdCall)] public static extern int PortInitialize(string port);
  [DllImport("${dllPath}", CallingConvention = CallingConvention.StdCall)] public static extern int GetMediaCounter(int port);
  [DllImport("${dllPath}", CallingConvention = CallingConvention.StdCall)] public static extern int GetMediaCounter_R(int port);
  [DllImport("${dllPath}", CallingConvention = CallingConvention.StdCall)] public static extern int GetInitialMediaCount(int port);
  [DllImport("${dllPath}", CallingConvention = CallingConvention.StdCall)] public static extern int GetStatus(int port);
}
"@
Add-Type -TypeDefinition $src
$names = '${names}' | ConvertFrom-Json
$printers = @(Get-CimInstance Win32_Printer)
$jobs = @(Get-CimInstance Win32_PrintJob)
$out = @()
foreach ($n in $names) {
  $row = [ordered]@{ name = $n; port = $null; remaining = $null; initial = $null; status = $null; busy = $false; error = $null }
  try {
    $wp = $printers | Where-Object { $_.Name -eq $n } | Select-Object -First 1
    $portName = if ($wp) { ($wp.PortName -split ',')[0].Trim() } else { $null }
    $queued = @($jobs | Where-Object { $_.Name -like "$n,*" }).Count
    if ($queued -gt 0) { $row.busy = $true; $out += [pscustomobject]$row; continue }
    $p = -1
    if ($portName) { try { $p = [PhotunaDnp]::PortInitialize($portName) } catch { $p = -1 } }
    if ($p -lt 0) { foreach ($i in 0..7) { try { if ([PhotunaDnp]::GetMediaCounter($i) -ge 0) { $p = $i; break } } catch {} } }
    if ($p -lt 0) { $row.error = 'not_found'; $out += [pscustomobject]$row; continue }
    $row.port = $p
    $rem = [PhotunaDnp]::GetMediaCounter($p)
    if ($rem -lt 0) { try { $rem = [PhotunaDnp]::GetMediaCounter_R($p) } catch {} }
    $row.remaining = $rem
    try { $row.initial = [PhotunaDnp]::GetInitialMediaCount($p) } catch {}
    try { $row.status = [PhotunaDnp]::GetStatus($p) } catch {}
  } catch { $row.error = $_.Exception.Message }
  $out += [pscustomobject]$row
}
ConvertTo-Json -InputObject @($out) -Compress
`;
      execFile(psExe, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        { timeout: 20_000, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) return resolve({ ok: false, error: (stderr || err.message || "").trim().slice(0, 300) });
          try {
            const parsed = JSON.parse(String(stdout).trim() || "[]");
            resolve({ ok: true, rows: Array.isArray(parsed) ? parsed : [parsed] });
          } catch (e) {
            resolve({ ok: false, error: `Unreadable answer: ${String(stdout).slice(0, 200)}` });
          }
        });
    });
  }

  async function readMedia({ force = false } = {}, sender) {
    if (!force && cache && Date.now() - cacheAt < CACHE_MS) return cache;
    if (process.platform !== "win32") return { ok: true, printers: [], reason: "windows_only" };

    const list = await getPrinters(sender).catch(() => []);
    const photo = list
      .filter((p) => !/-STRIP$/i.test(p.name || ""))
      .map((p) => {
        const text = `${p.name} ${p.description || ""}`;
        return { name: p.name, brand: DNP_NAME_RE.test(text) ? "DNP" : HITI_NAME_RE.test(text) ? "HiTi" : null };
      })
      .filter((p) => p.brand);

    const saved = counters();
    const dlls = findDnpDlls();
    const results = [];
    const idle = Date.now() > printingUntil;

    // Group the DNP printers by the library that reads them.
    const dnp = photo.filter((p) => p.brand === "DNP");
    const groups = new Map();
    for (const p of dnp) {
      const dll = pickDll(p.name, dlls);
      if (!dll) continue;
      if (!groups.has(dll.file)) groups.set(dll.file, { dll, names: [] });
      groups.get(dll.file).names.push(p.name);
    }
    const read = new Map();
    if (idle) {
      for (const { dll, names } of groups.values()) {
        const res = await runDnpBridge(dll, names);
        if (res.ok) for (const r of res.rows) read.set(r.name, { ...r, library: path.basename(dll.file) });
        else for (const n of names) read.set(n, { name: n, error: res.error, library: path.basename(dll.file) });
      }
    }

    for (const p of photo) {
      const counter = saved[p.name] || null;
      const r = read.get(p.name);
      const fromPrinter = r && typeof r.remaining === "number" && r.remaining >= 0;
      if (fromPrinter) {
        const remaining = Math.max(0, r.remaining - DNP_RESERVE);
        const initial = typeof r.initial === "number" && r.initial > 0 ? Math.max(0, r.initial - DNP_RESERVE) : null;
        // Keep the booth's own count in step, so it is right if the library goes away.
        saved[p.name] = { initial: initial ?? counter?.initial ?? null, remaining, updatedAt: new Date().toISOString(), source: "printer" };
        results.push({
          name: p.name, brand: p.brand, source: "printer", remaining, initial,
          status: r.status ?? null, statusText: describeDnpStatus(r.status), library: r.library,
        });
      } else {
        results.push({
          name: p.name, brand: p.brand,
          source: counter && typeof counter.remaining === "number" ? "counted" : "unknown",
          remaining: counter?.remaining ?? null,
          initial: counter?.initial ?? null,
          updatedAt: counter?.updatedAt ?? null,
          // Why the printer itself wasn't read, for the settings screen.
          note: p.brand === "HiTi"
            ? "hiti_sdk_needed"
            : !dlls.length ? "dnp_library_missing"
              : !idle || r?.busy ? "busy"
                : r?.error ? `dnp_error: ${r.error}` : "dnp_not_read",
        });
      }
    }
    saveCounters(saved);
    cache = { ok: true, printers: results, libraries: dlls.map((d) => ({ file: d.file, bits: d.bits })), readAt: new Date().toISOString() };
    cacheAt = Date.now();
    return cache;
  }

  safeHandle("printer:media", async (event, opts = {}) => readMedia(opts, event.sender));

  // A new roll: the operator enters how many prints it holds.
  safeHandle("printer:media-set-roll", async (_e, { printer, prints } = {}) => {
    const n = Math.round(Number(prints));
    if (!printer || !Number.isFinite(n) || n < 0 || n > 100000) return { ok: false, error: "Enter the number of prints on the roll" };
    const all = counters();
    all[printer] = { initial: n, remaining: n, updatedAt: new Date().toISOString(), source: "counted" };
    saveCounters(all);
    cacheAt = 0;
    return { ok: true };
  });

  // Point the booth at DNP's status library if it isn't found by itself.
  safeHandle("printer:media-choose-library", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const res = await dialog.showOpenDialog(win, {
      title: "Choose DNP's status library (CyStat64.dll or CspStat.dll)",
      properties: ["openFile"],
      filters: [{ name: "DNP status library", extensions: ["dll"] }],
    });
    if (res.canceled || !res.filePaths?.[0]) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    if (!/^(CyStat64|CyStat|CspStat)\.dll$/i.test(path.basename(file))) return { ok: false, error: "That isn't DNP's status library (CyStat64.dll, CyStat.dll or CspStat.dll)." };
    if (!dllBitness(file)) return { ok: false, error: "That file isn't a Windows library." };
    store.set("dnpStatusDllPath", file);
    dllCache = null;
    cacheAt = 0;
    return { ok: true, file };
  });

  return { notePrinted, notePrinting };
};
