import "./disableWebLocks";
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { initSafeArea } from './utils/safeArea';

import AppRouter from "./AppRouter";
import { AuthProvider } from "./context/AuthContext";
import { LicenseProvider } from "./context/LicenseContext";
import { capacitorShim } from './platform/capacitorShim';

// Attach verifier globally for LicenseContext
import * as licenseVerifier from './lib/licenseVerifier';

// Keep the app clear of the iPad status bar and home indicator.
initSafeArea();
window.licenseVerifier = licenseVerifier;

// public/index.html installs a mutable placeholder `{}` on window.electron
// before any bundle runs (only in non-Electron contexts). Object.assign
// populates that same object so module-level code that captured
// `const native = window.electron` gains all shim methods — no re-render needed.
// On Electron, window.electron is a contextBridge proxy without _capacitorPlaceholder,
// so this block is skipped and the real preload API is used unchanged.
if (typeof window !== 'undefined' && window.electron?._capacitorPlaceholder) {
  Object.assign(window.electron, capacitorShim);
  delete window.electron._capacitorPlaceholder;
}


// Register service worker for PWA/iPad — skipped in Electron (file://), dev,
// and the public demo (it lives in a folder of the website, not at its root)
if (
  'serviceWorker' in navigator &&
  process.env.NODE_ENV === 'production' &&
  process.env.REACT_APP_PUBLIC_DEMO !== '1' &&
  window.location.protocol !== 'file:'
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {});
  });
}

// The dashboard's Live Preview: the real welcome screen in an iframe sized to
// a booth display. Nothing else of the app (sign-in, sync, demo data) loads.
const isBoothPreview = new URLSearchParams(window.location.search).has("boothPreview");

// Demo with example data. In development, open the dev server with ?demo.
// The public demo (npm run build:demo, hosted at studiophotuna.com/live-demo)
// is built with REACT_APP_PUBLIC_DEMO=1 and always opens it. Every other build
// has neither, so this branch and the demo file are removed from it.
if (isBoothPreview) {
  const BoothScreenPreview = require("./screens/BoothScreenPreview").default;
  ReactDOM.createRoot(document.getElementById("root")).render(<BoothScreenPreview />);
} else if (process.env.REACT_APP_PUBLIC_DEMO === "1" ||
    (process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).has("demo"))) {
  const DemoMode = require("./dev/DemoMode").default;
  ReactDOM.createRoot(document.getElementById("root")).render(<DemoMode />);
} else
ReactDOM.createRoot(document.getElementById("root")).render(
  <AuthProvider>
    <LicenseProvider>
      <AppRouter />
    </LicenseProvider>
  </AuthProvider>
);

