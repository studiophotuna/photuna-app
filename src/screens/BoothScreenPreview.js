// src/screens/BoothScreenPreview.js
//
// The booth's real welcome screen, for the dashboard's Live Preview. The
// dashboard loads the app in an iframe sized to a booth display (1080p, 2K,
// 4K, landscape or portrait) with ?boothPreview, scales the iframe down to fit,
// and posts the appearance being edited. Booth screens size themselves from
// the window (vw/vh, portrait detection), so only a window of the real size
// shows what the booth will show.
//
// A live camera background is drawn by the dashboard behind this page (it has
// the booth's camera, including a USB camera's live view); this page is then
// transparent there.
//
// Display only: no session starts, nothing is saved, and taps do nothing.

import React, { useEffect, useState } from "react";
import WelcomeScreen from "../PhotoBooth/WelcomeScreen";

export const BOOTH_PREVIEW_MESSAGE = "photuna:booth-preview";

export default function BoothScreenPreview() {
  const [event, setEvent] = useState(null);

  useEffect(() => {
    // Transparent page, so the dashboard's camera shows through when used.
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";

    const onMessage = (e) => {
      // Only the page that embeds this one.
      if (e.source !== window.parent) return;
      const data = e.data;
      if (!data || data.type !== BOOTH_PREVIEW_MESSAGE || typeof data.appearance !== "object" || !data.appearance) return;
      setEvent({ id: "preview", appearance: data.appearance, settings: {} });
    };
    window.addEventListener("message", onMessage);
    // Ask for the appearance once listening, in case the first post came early.
    window.parent?.postMessage({ type: `${BOOTH_PREVIEW_MESSAGE}:ready` }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (!event) return null;
  return <WelcomeScreen event={event} onNext={() => {}} cameraBackdrop />;
}
