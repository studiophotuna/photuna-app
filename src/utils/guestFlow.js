// The guest flow: which booth screens a guest sees, and in what order.
//
// Shared by the dashboard (Event → Guest flow) and the booth (PhotoBooth.js), so
// the order an operator sees is the order guests get. Stored per event as
// `settings.guestFlow`. Positions are chosen per movable step rather than as a
// free list, so an invalid order can never be saved: no photo before consent,
// payment always before printing, storage always before printing.
//
// An event without `guestFlow` runs DEFAULT_GUEST_FLOW, which is the order the
// booth has always used.

export const DEFAULT_GUEST_FLOW = {
  payment: "afterTemplate",  // "beforeTemplate" | "afterTemplate" | "afterPhotos"
  consent: "afterWelcome",   // "afterWelcome" | "afterTemplate"
  storage: "afterFrame",     // "beforeCamera" | "afterFrame"
  survey: "afterPrint",      // "duringPrint" | "afterPrint"
  smartSkips: false,         // skip screens that offer no real choice
  showProgress: false,       // "Step 3 of 6" on guest screens
  stickers: false,           // sticker screen after frame and tone (needs a sticker pack on the event)
};

export const FLOW_POSITIONS = {
  payment: [
    { value: "beforeTemplate", label: "Before choosing a template", hint: "Pay to start" },
    { value: "afterTemplate", label: "After choosing a template", hint: "Default" },
    { value: "afterPhotos", label: "After the photos are arranged", hint: "Pay to print" },
  ],
  consent: [
    { value: "afterWelcome", label: "Right after Welcome", hint: "Default" },
    { value: "afterTemplate", label: "After choosing a template", hint: "" },
  ],
  storage: [
    { value: "beforeCamera", label: "Before the camera", hint: "" },
    { value: "afterFrame", label: "After frame and tone", hint: "Default" },
  ],
  survey: [
    { value: "duringPrint", label: "While the photos print", hint: "Beside the QR code" },
    { value: "afterPrint", label: "After printing", hint: "Default" },
  ],
};

const pick = (value, options, fallback) =>
  options.some((o) => o.value === value) ? value : fallback;

/**
 * Cleans a stored flow and applies the ordering rules. Consent must come before
 * payment: a guest who paid and then declined consent would be sent back to
 * Welcome and lose what they paid for. So "pay before the template" keeps
 * consent right after Welcome.
 */
export function sanitizeGuestFlow(input) {
  const f = input && typeof input === "object" ? input : {};
  const out = {
    payment: pick(f.payment, FLOW_POSITIONS.payment, DEFAULT_GUEST_FLOW.payment),
    consent: pick(f.consent, FLOW_POSITIONS.consent, DEFAULT_GUEST_FLOW.consent),
    storage: pick(f.storage, FLOW_POSITIONS.storage, DEFAULT_GUEST_FLOW.storage),
    survey: pick(f.survey, FLOW_POSITIONS.survey, DEFAULT_GUEST_FLOW.survey),
    smartSkips: f.smartSkips === true,
    showProgress: f.showProgress === true,
    stickers: f.stickers === true,
  };
  if (out.payment === "beforeTemplate") out.consent = "afterWelcome";
  return out;
}

/** True when a position is not allowed given the other choices. */
export function positionBlocked(step, value, flow) {
  if (step === "consent" && value === "afterTemplate" && flow.payment === "beforeTemplate") {
    return "Consent comes before payment when guests pay before choosing a template.";
  }
  return null;
}

/**
 * The ordered list of booth screens for one session.
 * `on` says which optional steps are switched on for the event:
 * { consent, payment, storage, survey }.
 * RETAKE and PHOTO_RETAKE are part of the camera step and not listed.
 */
export function buildGuestFlow(flowInput, on = {}) {
  const flow = sanitizeGuestFlow(flowInput);
  const seq = ["WELCOME"];
  const add = (cond, id) => { if (cond) seq.push(id); };

  add(on.consent && flow.consent === "afterWelcome", "CONSENT");
  add(on.payment && flow.payment === "beforeTemplate", "PAYMENT");
  seq.push("TEMPLATE");
  add(on.consent && flow.consent === "afterTemplate", "CONSENT");
  add(on.payment && flow.payment === "afterTemplate", "PAYMENT");
  add(on.storage && flow.storage === "beforeCamera", "STORAGE_CHOICE");
  seq.push("PHOTO", "TEMPLATE_SELECT");
  add(on.payment && flow.payment === "afterPhotos", "PAYMENT");
  seq.push("FRAME_FILTER");
  add(on.stickers && flow.stickers, "STICKERS");
  add(on.storage && flow.storage === "afterFrame", "STORAGE_CHOICE");
  seq.push("PRINT");
  // "While the photos print" shows the survey inside the printing screen, so it
  // is not a screen of its own.
  add(on.survey && flow.survey === "afterPrint", "SURVEY");
  seq.push("THANK_YOU");
  return seq;
}

export const nextInFlow = (seq, step) => {
  const i = seq.indexOf(step);
  return i >= 0 && i < seq.length - 1 ? seq[i + 1] : "THANK_YOU";
};

export const prevInFlow = (seq, step) => {
  const i = seq.indexOf(step);
  return i > 0 ? seq[i - 1] : "WELCOME";
};

// Short names for each screen (progress marker, drop-off report).
export const GUEST_STEP_LABELS = {
  CONSENT: "Consent",
  PAYMENT: "Payment",
  TEMPLATE: "Template",
  STORAGE_CHOICE: "Save",
  PHOTO: "Photos",
  TEMPLATE_SELECT: "Arrange",
  FRAME_FILTER: "Frame",
  STICKERS: "Stickers",
  PRINT: "Print",
  SURVEY: "Survey",
  WELCOME: "Welcome",
  THANK_YOU: "Thank you",
};

// Ready-made flows. Each sets positions and the switches that define it; the
// operator can change anything afterwards.
export const FLOW_PRESETS = [
  {
    id: "classic",
    label: "Classic",
    description: "The standard order: pay after choosing a template.",
    flow: { payment: "afterTemplate", consent: "afterWelcome", storage: "afterFrame" },
  },
  {
    id: "payFirst",
    label: "Pay-first kiosk",
    description: "Guests pay before choosing a template. Good for unattended booths.",
    flow: { payment: "beforeTemplate", consent: "afterWelcome", storage: "afterFrame", smartSkips: true, showProgress: true },
  },
  {
    id: "payToPrint",
    label: "Pay to print",
    description: "Guests take and arrange their photos, then pay to print them.",
    flow: { payment: "afterPhotos", consent: "afterWelcome", storage: "afterFrame", showProgress: true },
  },
  {
    id: "quickParty",
    label: "Quick party",
    description: "Fewest screens: skips any step with nothing to choose.",
    flow: { payment: "afterTemplate", consent: "afterWelcome", storage: "afterFrame", smartSkips: true, showProgress: false },
  },
];
