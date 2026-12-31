# Studio Photuna — Design System

Two surfaces, two jobs, one family resemblance.

| Surface | Mode | Lives in | Who sets the colours |
|---|---|---|---|
| Operator app: sign-in, device gate, dashboard, Template Editor | **Operate**: get a booth configured and running | `AuthGate.js`, `DeviceLimitGate.js`, `AdminDashboard.js`, `TemplateEditor.js` | Photuna (tokens below) |
| Guest booth flow | **Experience**: the event's brand leads, chrome recedes | `src/PhotoBooth/*`, `src/components/booth/boothUi.js` | The event's appearance settings |

Shared idea: **thin borders instead of shadows, one accent, quiet chrome.**
Designed for a Full HD monitor first. Window behaviour is set in effective pixels
(what Windows scaling leaves): nothing may overlap or scroll sideways down to 911×512
(a 1366×768 laptop at 150%).

---

## Structure (sign-in to editor)

```
Sign-in / device limit  →  Home  →  Events  →  open event (Appearance … Preview & sharing)  →  Template Editor
```

### Signed out: `AuthShell` (AuthGate.js, exported)
Split screen. Left 44%: the booth photo in Photuna blue, the logo, one sentence and
three plain facts. Right: the form in a 420px column (540px with `wide`), legal links
at the bottom. Landing, sign-in/create account, "check your inbox" and the device-limit
screen all use it. Below `lg` the photo panel drops and the logo sits above the form.

### Signed in: the shell (AdminDashboard.js)
**Sidebar, 232px (56px rail), event-first.** At 1200 effective px and wider it docks
and can be collapsed to the rail (remembered). Narrower windows always show the rail;
the logo expands it over the page. It never hides behind a ☰ button.

1. Home, Events (with count)
2. **The open event**: its name with a green dot, then its sections nested beneath:
   Appearance · Templates · Frames · Tones · Colors · Session · Guest flow · Analytics · Preview & sharing.
   Session is how a session runs (countdown, shots, retakes, timers, pricing); Guest flow is
   every guest screen in order, with consent, save destination and the survey set up there
   (`EVENT_SECTIONS`). With no event open, a dashed note says how to open one.
3. Booth: Booth setup, Remote booths
4. Business: Reports, Billing & gallery
5. Footer: Help and Tour on one row, then the account row (avatar, name, email, sign-out icon)

Every row is `navItem()` (32px; 28px on screens 820px tall or less, the `short:` variant, with
tighter section gaps, so a 1366×768 laptop shows the whole nav with an event open); the nav
scrolls on its own (`min-h-0 flex-1`), so the footer never covers it. In the rail every row keeps a label for screen readers. Tour targets keep their IDs: `nav-home`, `nav-events`, `nav-settings`,
`nav-reports`, `nav-helpcenter`, `tab-<section>`.

**Page header.** Every top-level page opens with `PageHero`: 24px semibold title,
one-line description, actions on the right, hairline underneath. Inside an event, a
**sticky event bar** replaces it: breadcrumb (Events / event name), the section as the
title, its description, and "Saved 3:42 PM" · Save · Start booth always in reach.
Autosave is an account preference (Settings → General), off by default.

**Page widths.** Home, Events, Reports and the event workspace use the full width
(max 1600px). Booth setup, Billing, Account, Remote booths and Help use 1240px.

### Page patterns
- **Home:** Booth readiness strip (printer, camera, storage, plan; each opens its setup
  page) → Your events (table) beside At a glance (today / 7 days / events + 7-day chart).
- **Events** (`components/events/EventsWorkspace.js`): toolbar (search, Ctrl+F;
  Upcoming / Past / All; sort), a table (Event, Date, Status, Sessions, Gross from
  1440px, ⋯), and the selected event's detail beside it: its welcome screen, Start
  booth / Open, event date, "Ready to run" checklist, figures, gallery links. Below
  1200px the detail opens as a drawer. Rare actions (gallery, duplicate, delete) live in
  the row's ⋯ menu. New event is an inline panel (the tour's live hole needs it inline).
  The optional event date is `ev.date` (YYYY-MM-DD); undated events count as upcoming
  until they have sessions and none today or later.
- **Editor + live preview:** settings left, preview sticky right
  (`xl:grid-cols-[minmax(0,1fr),minmax(340px,420px)]`).
- **Settings with uneven cards:** two-column masonry (`md:columns-2 [&>*]:break-inside-avoid`).
- **Related numbers:** one card, divided strip or `<dl>` sheet, never a box per number.
- **Lists:** a divided list inside one card, not stacked bordered boxes.
- **Tabs:** one style, `tabClass()`: underline, blue when active (Settings, Account).

### Guest flow (`components/events/GuestFlowPanel.js`, `utils/guestFlow.js`)
Every booth screen in order, built by `buildGuestFlow`, the same function the booth
(`screens/PhotoBooth.js`) follows. Off steps stay in place, dimmed. Payment, Consent and
Save destination move between fixed positions (never a free list, so an invalid order
can't be saved). Rules: consent before the camera; consent before payment when guests pay
first; payment and storage before printing. Stored as `settings.guestFlow`; events without
it run the original order. Presets set positions and the two options (skip screens with
nothing to choose, guest progress), never the on/off switches.

### Template Editor (TemplateEditor.js)
Design-tool layout:
- **Document bar, 48px:** back to Templates, name, Layout and Print segments (in a
  small menu below 1200px), Undo/Redo, "Also add to <event>", Save (the only filled button).
- **Left, 264/280px:** Layers (top of the list prints on top; eye and lock per row)
  and Frames tabs.
- **Canvas toolbar, 40px:** Photo slot, Duplicate, Clone, Forward, Backward.
- **Inspector, 320/340px:** the selection (X/Y/W/H typed in the ruler unit, rotation,
  aspect; Align for 2+; border, overlay, tone; Delete), or the template (paper,
  output, thumbnail) when nothing is selected.
- **Status bar, 32px:** zoom − % + Fit, paper and output size, Grid / Snap / Rulers,
  Canvas settings and Shortcuts (`?`) popovers.
Below 1200px both side panels open over the canvas from the document bar. The page is
centred; the work area is observed so pointer maths always has the page origin.
Every typed value goes through `fitSlot`, like dragging. The paper stays literal white
(`bg-[#ffffff]`) in dark mode: it represents the print.

---

## Spacing

One rhythm, in 4px steps:

| Where | Value |
|---|---|
| Inside a page card | 16px (`p-4`, the `cardClass` padding) |
| Between cards, in stacks and grids | 16px (`space-y-4`, `gap-4`, `mt-4`) |
| Between headed sections on Home | 24px (`space-y-6`) |
| A tile inside a card (list item, option, question) | 12px (`p-3`) |
| Rows inside a card | 12px vertical (`py-3`), 16px from the card edge (`px-4`) |
| Dialogs and empty states | 24px (`p-6`) |

Cards line up with each other and with the page header's left edge; don't add one-off
padding to make a card feel important — use hierarchy instead.

## Tokens (`components/dashboard/tokens.js`, shared by the dashboard and Events)

| Token | Value | Use |
|---|---|---|
| `ACCENT_COLOR` | `#2563eb` (blue-600) | Primary actions, current selection, links, focus. Nothing decorative. |
| `BODY_BG` | slate-50 / slate-950 | The page |
| `SURFACE_BG` + `SURFACE_BORDER` | white + 1px slate-200 (dark: slate-900 + slate-700) | Cards and panels |
| `SHADOW_SOFT`, `SHADOW_CARD` | empty | Cards use the border alone |
| `CARD_RADIUS` | `rounded-xl` (12px) | Cards. `rounded-lg` for controls |
| `BTN_PRIMARY` / `BTN_SECONDARY` / `BTN_GHOST` | solid blue / blue tint / white + slate border | One primary per view |
| `BTN_SM` / `BTN_SM_PRIMARY` / `BTN_SM_QUIET` / `BTN_ICON` / `INPUT_SM` | 32px | Toolbars, panels, tables |
| `MENU_PANEL` / `MENU_ITEM` | Headless UI `Menu`, rendered in place (no portal, so it keeps the theme) | ⋯ menus; destructive items last, red |
| `FOCUS_VISIBLE` | 2px blue/40 ring, offset | Every custom control |
| `SECTION_TITLE` | 14px semibold slate-900 | Card and group headings |

## Type

- **Hanken Grotesk**, bundled in `src/assets/fonts` (variable, latin + latin-ext) so booth
  PCs work offline. Applied with the `.photuna-ui` class on the operator surfaces only;
  guest booth screens use the event's fonts.
- Scale: page title 24px semibold (`-0.015em`), section 14px semibold, body 14px,
  secondary 12px, never below 11px. Sentence case everywhere; no uppercase micro-labels.
- Figures use `tabular-nums`.

## Colour balance

About 90% neutral, under 10% blue, a few dots of state colour per screen.

- Neutrals carry the page: slate-50 page, white cards, slate-900 figures and headings,
  slate-500 labels.
- Blue means "act here" or "selected". Never figures, never decoration.
- State lives in a dot beside a neutral word (emerald ready, amber needs attention,
  red failed).
- Charts: primary series blue-600, secondary dashed slate-400, horizontal hairline grid,
  no axis lines, no animation. A chart sits in an absolutely sized box so it takes its
  card's width.

## Motion

150–250 ms colour transitions, `active:scale-[0.98]` press. No hover lift, no glow, no
page-load choreography. Booth screens use only `SCREEN_MOTION`. Reduced motion turns
off smooth scrolling.

## Shadows

Only for things that float: modals, toasts, popovers, and the paper in the editor.

---

## Avoid

- Gradient banners, decorative waves/blobs, radial washes, glass surfaces.
- Pill eyebrows above headings; uppercase tracked labels; 10px text.
- Coloured glow shadows, hover lift, a second accent (indigo, violet).
- Stat tiles with coloured icon circles; rainbow or dashed-grid charts.
- Invented numbers in charts when data is missing; show an empty state instead.
- Repeating the same status in several places on one screen.
- A second filled button in a section: section actions are `BTN_SECONDARY`; dialogs keep their own primary.
- Delete as a visible button on every card or row; use the ⋯ menu.
- Portalling floating UI to `<body>`: the theme class lives on the dashboard root.
- Browser-default file inputs (styled once in `index.css` under `.photuna-dash`).

## Booth kit (guest screens)

Use `boothUi.js` for every guest screen: `boothTheme`, `BoothTopBar` (52px logo),
`BoothButton`, `BoothChip`, `BoothTimer`, `panelStyle`, `selectionStyle`, `TYPE`, `RADIUS`,
`SCREEN_MOTION`. No hard-coded colours; everything derives from the event's appearance.
