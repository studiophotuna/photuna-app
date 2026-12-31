// electron/services/appLog.js
//
// The booth's own log: what the app reported while it ran (warnings, errors,
// camera, printer and payment messages), kept in <userData>/logs/app.log so an
// operator can export it for support. It rotates at maxBytes into app.1.log,
// so it never grows past about twice that.
//
// Nothing secret or personal is written: keys, tokens, passwords, email
// addresses and embedded images are replaced before a line reaches the file
// (redact below). Exports run the same filter again.

const fs = require("fs");
const path = require("path");
const util = require("util");

const MAX_LINE = 4000;

// Field names whose values are never written out.
const SECRET_KEY_RE = /(secret|password|passwd|token|api[-_]?key|private[-_]?key|access[-_]?key|client[-_]?secret|authorization|signing|webhook[-_]?secret|smtp[-_]?pass|credential)/i;

/** Removes secrets, emails and embedded images from text. */
function redact(text) {
  return String(text)
    .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "[embedded file]")
    .replace(/\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{8,}/g, "[key]")
    .replace(/\bsb_(secret|publishable)_[A-Za-z0-9_-]{8,}/g, "[key]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[token]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [token]")
    .replace(/([?&](?:token|key|secret|signature|sig|access_token)=)[^&\s"']+/gi, "$1[redacted]")
    .replace(/("?(?:[A-Za-z_-]*(?:secret|password|passwd|token|apiKey|api_key|privateKey|private_key|accessKey|clientSecret|client_secret|webhookSecret|smtpPass)[A-Za-z_-]*)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,}&]+)/gi, '$1"[redacted]"')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
}

/**
 * A copy of JSON-shaped data with secret fields removed, emails hidden and
 * embedded files and long strings shortened, for diagnostic exports.
 */
function redactValue(value, depth = 0) {
  if (depth > 12) return "[…]";
  if (typeof value === "string") {
    if (/^data:/i.test(value)) return `[embedded file, ${Math.round(value.length / 1024)} KB]`;
    const s = redact(value);
    return s.length > 500 ? `${s.slice(0, 500)}… [${s.length} characters]` : s;
  }
  if (Array.isArray(value)) return value.map((v) => redactValue(v, depth + 1));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY_RE.test(k) && v != null && v !== "" && typeof v !== "boolean"
        ? "[redacted]"
        : redactValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

function formatArgs(args) {
  const text = args
    .map((a) => (typeof a === "string" ? a : util.inspect(a, { depth: 4, breakLength: Infinity, maxStringLength: 600 })))
    .join(" ");
  const clean = redact(text).replace(/\s*\n\s*/g, " ⏎ ");
  return clean.length > MAX_LINE ? `${clean.slice(0, MAX_LINE)}… [cut]` : clean;
}

function createAppLog({ dir, maxBytes = 2 * 1024 * 1024, now = () => new Date() }) {
  const file = path.join(dir, "app.log");
  const rotated = path.join(dir, "app.1.log");
  let buffer = [];
  let timer = null;

  function ensureDir() {
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* exists */ }
  }

  function rotateIfNeeded() {
    try {
      if (fs.statSync(file).size >= maxBytes) {
        try { fs.rmSync(rotated, { force: true }); } catch { /* none */ }
        fs.renameSync(file, rotated);
      }
    } catch { /* no file yet */ }
  }

  function flushSync() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!buffer.length) return;
    const text = buffer.join("");
    buffer = [];
    try {
      ensureDir();
      rotateIfNeeded();
      fs.appendFileSync(file, text, "utf8");
    } catch { /* the log must never break the app */ }
  }

  /** level: "info" | "warn" | "error"; source: "main" | "dashboard" | … */
  function write(level, source, args) {
    const line = `${now().toISOString()} ${String(level).toUpperCase().padEnd(5)} [${source}] ${formatArgs(args)}\n`;
    buffer.push(line);
    if (buffer.length > 200) flushSync();
    else if (!timer) timer = setTimeout(flushSync, 1000);
  }

  /** The last `maxLines` lines across both files, oldest first. */
  function tail(maxLines = 5000) {
    flushSync();
    const lines = [];
    for (const f of [rotated, file]) {
      try { lines.push(...fs.readFileSync(f, "utf8").split("\n").filter(Boolean)); } catch { /* missing */ }
    }
    return lines.slice(-maxLines);
  }

  function clear() {
    buffer = [];
    let removed = 0;
    for (const f of [file, rotated]) {
      try { fs.rmSync(f); removed += 1; } catch { /* missing */ }
    }
    return removed;
  }

  /** Mirrors console output of this process into the log. */
  function captureConsole(source = "main") {
    for (const [method, level] of [["log", "info"], ["info", "info"], ["warn", "warn"], ["error", "error"]]) {
      const original = console[method].bind(console);
      console[method] = (...args) => {
        try { write(level, source, args); } catch { /* ignore */ }
        original(...args);
      };
    }
  }

  return { file, write, tail, clear, flushSync, captureConsole };
}

module.exports = { createAppLog, redact, redactValue };
