// src/utils/lazyWithRetry.js
//
// React.lazy with two additions:
//   - preload(): start fetching the chunk early (while the app is idle), so the
//     screen opens instantly and the chunk is in the PWA cache before the
//     booth ever goes offline.
//   - one automatic reload when a chunk cannot be fetched. After an update the
//     old page may ask for a chunk name that no longer exists; a reload picks
//     up the new build. A session flag stops it from reloading in a loop.

import React from "react";

const RELOAD_FLAG = "photuna.chunkReloaded";

function isChunkError(err) {
  const text = `${err?.name || ""} ${err?.message || ""}`;
  return /ChunkLoadError|Loading chunk|Loading CSS chunk|dynamically imported module|Importing a module script failed/i.test(text);
}

export default function lazyWithRetry(factory) {
  let pending = null;
  const load = () => {
    if (!pending) {
      pending = factory().then(
        (mod) => {
          try { sessionStorage.removeItem(RELOAD_FLAG); } catch { }
          return mod;
        },
        (err) => {
          pending = null; // let a later attempt try again
          let reloaded = false;
          try { reloaded = sessionStorage.getItem(RELOAD_FLAG) === "1"; } catch { }
          if (isChunkError(err) && !reloaded) {
            try { sessionStorage.setItem(RELOAD_FLAG, "1"); } catch { }
            window.location.reload();
            return new Promise(() => { }); // the page is going away
          }
          throw err;
        }
      );
    }
    return pending;
  };
  const Component = React.lazy(load);
  Component.preload = () => load().catch(() => { });
  return Component;
}

// Run work when the browser is idle (falls back to a timeout where
// requestIdleCallback is missing, as on older iPadOS WebKit).
export function whenIdle(fn, timeout = 4000) {
  if (typeof window === "undefined") return () => { };
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(fn, { timeout });
    return () => window.cancelIdleCallback?.(id);
  }
  const id = setTimeout(fn, 1500);
  return () => clearTimeout(id);
}
