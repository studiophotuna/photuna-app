# Studio Photuna

*Ahead of the moment.* Photo booth software for event operators: a Windows desktop
booth (Electron + React), an online guest gallery, a public website, and a set of
Supabase back-end services that tie them together.

Current desktop version: **0.4.20** (see `package.json`). Releases are published to
`studiophotuna/Photuna-download-updates`, not this repo.

---

## The four codebases

| Repo / folder | What it is | Stack |
|---|---|---|
| `photuna-app` (this repo) | The booth app: operator dashboard + guest booth flow | CRA React 19, Electron, Tailwind 3, framer-motion |
| `photuna-app/services/gallery-renderer` | Server-side motion-clip renderer (Fly app `photuna-gallery-renderer`) | Node, FFmpeg |
| `studiophotuna-gallery` (sibling repo) | Guest gallery at `/gallery/[slug]`, event pages, gallery admin | Next.js 16, Tailwind 4 |
| `studiophotuna-website` (sibling repo) | studiophotuna.com: marketing, download, changelog, account, legal, payment return pages | Static HTML built from `content/` + `partials/` |

Shared Supabase project (`elthktbvojsmvhtxxqnz`, ap-northeast-2). Migrations for the
booth live in `supabase/migrations` (001 → 036); website-owned edge functions
(`paymongo-webhook`, `stripe-webhook`, subscription checkout) deploy from the website repo.

---

## Who uses it

- **Operators** run the dashboard: create events, brand them, build print templates,
  configure camera/printer/payments, and launch the booth.
- **Guests** use the booth: a touch-screen flow from welcome to print, then scan a QR
  for their online gallery.
- **Plans:** Free · Trial (14 days) · Monthly · Yearly. Device seats per plan:
  1 · 2 · 3 · 5. Gallery retention: 7 d · 7 d · 180 d · 365 d.

---

## Operator dashboard (`src/screens/AdminDashboard.js`)

One large component behind `AuthGate` → `DeviceLimitGate` → `DashboardSkeleton` (it
hydrates once, then renders). Sign-in and the device-limit screen share `AuthShell`. Left sidebar, collapsible (`photuna.sidebarCollapsed`),
light/dark theme (`photuna.dashboardTheme`, `.dark` scoped to the dashboard wrapper,
overrides in `src/index.css`).

The sidebar is event-first: **Home**, **Events**, then the open event with its
sections nested under its name, then **Booth** (Booth setup, Remote booths), **Business**
(Reports, Billing & gallery), and Help, tour and the account row at the bottom.

| Sidebar item | `activeMain` | Contents |
|---|---|---|
| Home | `home` | Booth readiness (printer, camera, storage, plan), your events, at-a-glance numbers |
| Events | `events` | `EventsWorkspace`: searchable table (Upcoming / Past / All by the optional `ev.date`), detail panel (welcome screen, readiness, Start booth, Open, date), row ⋯ menu (start, duplicate as new event, gallery branding, QR, delete) and the inline New event panel (optionally copy templates/frames/tones from another event) |
| *open event* → section | `dashboard` + `activeSub` | The event workspace, one section per sidebar row, with a sticky bar (Save, Start booth) |
| Booth setup | `settings` | Camera · Printing · Storage · General · Audit & Logs · System |
| Remote booths | `booths` | Every booth on the account: online status, version, Ping / Restart / Push event / Stop |
| Reports | `reports` | Sales and session reports per event, CSV/PDF export, charts |
| Billing & gallery | `subscription` | Plan, receipts (PDF), checkout via PayMongo / PayPal |
| Help center | `helpcenter` | Articles: Getting Started, Template Editor, Payments & payouts; setup guide |
| Account (footer) | `account` | Profile · Security · Devices (seats, rename, release, sign out everywhere) · Business |

**Event sections** (`activeSub`, listed in `EVENT_SECTIONS`): Appearance (logo, backgrounds incl. live
camera, fonts, colours) · Templates (Applied / Library / Samples, opens the Template
Editor) · Frames · Tones (presets, custom, LUTs) · Controls (countdown, shots, retakes,
timers, pricing, payment) · Sharing (QR gallery, email, print) · Analytics (guest
insights, survey results).

**Template Editor** (`src/components/TemplateEditor.js`): DOM-based editor (the `konva` packages are installed but unused) for 4x6,
2x6, 6x4, 6x2 layouts; slots with drag/resize/rotate, snapping, layer order, clone,
fit/fill, frames overlay. All geometry goes through `fitSlot()`.

**Other dashboard pieces:** `OnboardingTour` (react-joyride), `BoothReadyChecklist`,
`AnalyticsDashboard`, `GuestInsightsPanel`, `CameraSettingsPanel`, `PlanCards`,
`SubscriptionSummary`, `AccountMenu`, update banner/modal in `App.js`.

---

## Guest booth flow (`src/screens/PhotoBooth.js`, `src/PhotoBooth/*`)

```
WELCOME → CONSENT? → TEMPLATE → PAYMENT? → PHOTO → RETAKE? → TEMPLATE_SELECT
        → FRAME/FILTER (frames + tones) → STORAGE CHOICE? → PRINT PREVIEW → SURVEY? → THANK YOU
```

That is the default order. Each event can rearrange it in **Event → Guest flow**
(`src/utils/guestFlow.js`, shared by dashboard and booth): payment before the template,
after it, or after the photos; consent after Welcome or after the template; storage
choice before the camera or after the frame; the survey after printing or beside the QR
while printing. Optional "skip screens with nothing to choose" and a guest progress
marker. Unfinished sessions record `lastStep` (and `paidUnfinished`), shown in Reports.

- **Welcome** — logo, tap to start; background can be colour, image, video or live camera.
- **Consent** — disclaimer and retention promise (number from `galleryRetention.js`).
- **Payment** — cash, GCash QR, card terminals; PayMongo / Stripe / Xendit / PayPal per event.
- **Photo** — countdown, webcam or USB camera (Canon verified; Nikon/Sony beta), burst clips for motion.
- **Frame & filter** — print-accurate frame thumbnails, tone rows (2 rows, sideways scroll).
- **Print preview** — print, gallery upload, QR; offline sessions queue and upload later.
- **Thank you** — QR to gallery, email share sheet with on-screen keyboard.

All guest screens share **`src/components/booth/boothUi.js`**: `boothTheme(appearance)`,
`BoothTopBar`, `BoothTimer`, `BoothChip`, `BoothButton`, `BoothSpinner`, `panelStyle`,
`selectionStyle`, `TYPE`, `RADIUS`, `SCREEN_MOTION`. Colours come only from the event's
appearance; thin borders, no shadows; selected items get a dark fill.

---

## Electron main process (`electron/`)

- `main.js` — window, kiosk/full-screen, auto-update (electron-updater), startup
  registration, IPC: camera, printer, gallery, storage, payments (PayMongo, Stripe,
  Xendit, PayPal, cash), license, outbox, receipts, health.
- `services/cameraCapture.js` + `bin/CanonCameraHelper` — C# helper using official
  Canon EDSDK / Nikon MAID / Sony SDKs; shared live view via `src/services/usbLiveView.js`.
- `services/printerService.js` — printing via a print helper.
- `services/galleryQueue.js` — offline gallery queue with backoff.
- `services/cloudOutbox.js` — consent, survey and email jobs with retries.
- `healthMonitor.js` — disk, memory, session folders, uptime.
- `env.generated.js` — public config baked at build time (no `.env` ships).

Shared with the render service: `shared/motionComposite.js`, `shared/toneFilters.js`.

---

## Back end (Supabase)

Tables of note: `licenses`, `license_devices`, `booths`, `booth_settings` (+ `sync_meta`,
`tones`), `galleries` (video job state machine), `booth_consent_logs`, survey and
`gallery_email_shares`, `subscription_payments`, receipts. Storage bucket
`studiophotuna` is owner-scoped (migration 031).

Edge functions in this repo: `create-paymongo-link`, `paymongo-link-status`,
`paymongo-link-webhook`, `create-paypal-order`, `paypal-order-status`, `paypal-return`,
`redeem-trial`, `send-gallery-email` (Resend). Shared grant logic: `_shared/subscriptionGrant.ts` (`grantOnce`).

---

## Running and building

```bash
npm start            # CRA dev server + Electron against localhost:3000
npm run build        # web build
npm run dist:win     # generate env → build camera helper → CRA build → Windows installer
```

Dev mode proves little about installs: operators test the **installed** build, so bump
the version for every rebuild. After publishing, fix `latest.yml` (dotted filenames),
attach the `.blockmap`, and update the website's download page and changelog.

Tests are standalone Node scripts in `scripts/` (`test-*.js` / `test-*.mjs`).

**Demo mode** (development only): with the dev server running, open
`http://localhost:3000/?demo` in a browser. It signs in a pretend operator with example
events, and Start booth runs the guest booth with a pretend camera and pretend printing,
saving and payment (`src/dev/`). Nothing reaches the server or disk, and production
builds leave it out.

---

## Design system

The look of every surface is documented in [`DESIGN.md`](DESIGN.md): tokens, type,
components, motion and the patterns to avoid. Read it before changing any UI.
