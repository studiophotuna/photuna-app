import React from "react";
import {
  buildGuestFlow, sanitizeGuestFlow, FLOW_POSITIONS, FLOW_PRESETS, positionBlocked,
} from "../../utils/guestFlow";
import { SECTION_TITLE, FOCUS_VISIBLE, BTN_SM } from "../dashboard/tokens";

// Event → Guest flow. Every booth screen in the order guests see it, with the
// switches and timers that already exist elsewhere, plus where the movable steps
// go. The list is built by the same function the booth uses (utils/guestFlow).

const STEP_INFO = {
  WELCOME: { label: "Welcome", fixed: true },
  CONSENT: { label: "Consent", timer: null },
  PAYMENT: { label: "Payment", timer: "payment" },
  TEMPLATE: { label: "Choose template", timer: "template", fixed: true },
  STORAGE_CHOICE: { label: "Save destination", timer: null },
  PHOTO: { label: "Camera", fixed: true },
  TEMPLATE_SELECT: { label: "Arrange photos", timer: "photoselect", fixed: true },
  FRAME_FILTER: { label: "Frame, tone and copies", timer: "framefilter", fixed: true },
  STICKERS: { label: "Stickers", timer: "framefilter" },
  PRINT: { label: "Printing and QR", timer: "printing", fixed: true },
  SURVEY: { label: "Survey", timer: null },
  THANK_YOU: { label: "Thank you", timer: "thankyou", fixed: true },
};

const MOVABLE = { PAYMENT: "payment", CONSENT: "consent", STORAGE_CHOICE: "storage", SURVEY: "survey" };

function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 flex-shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${checked ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-600"} ${FOCUS_VISIBLE}`}
    >
      <span className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
    </button>
  );
}

export default function GuestFlowPanel({
  flow: flowInput,
  setFlow,
  appMode,
  payment,            // { enabled, setEnabled, summary }
  consent,            // { enabled, setEnabled }
  storage,            // { enabled, setEnabled }
  survey,             // { enabled, setEnabled, questionCount }
  camera,             // { shots, countdown, retakes }
  templatesCount,
  timers,             // { enabled, values, defaults }
  stickers = null,    // { available, added, access, busyKey, onAdd, onRemove }; null hides stickers
  onOpenSection,      // (sectionId) => void
  onStartBooth,       // () => void: Start booth, to try the flow for real
  autosave = false,   // the event saves itself; changes reach the booth without pressing Save
  children = null,    // step settings (consent, save destination, survey), under the list
}) {
  const flow = sanitizeGuestFlow(flowInput);
  const business = appMode === "business";

  const on = {
    consent: consent.enabled,
    payment: business && payment.enabled,
    storage: storage.enabled,
    survey: survey.enabled && survey.questionCount > 0,
    stickers: !!stickers && stickers.added.length > 0,
  };
  // Sticker packs exist once they've been generated; until then the step is not listed.
  const stickersOffered = !!stickers && stickers.available.length > 0;
  // Positions for every step (as if all were on), then mark the ones that are off.
  const order = buildGuestFlow({ ...flow, stickers: true }, { consent: true, payment: true, storage: true, survey: true, stickers: stickersOffered });
  // A survey shown beside the QR is part of the printing screen: list it there.
  const surveyInline = flow.survey === "duringPrint";
  if (surveyInline) order.splice(order.indexOf("PRINT") + 1, 0, "SURVEY");
  const live = buildGuestFlow(flow, on);
  const guestSteps = live.filter((s) => s !== "WELCOME" && s !== "THANK_YOU");

  const update = (patch) => setFlow(sanitizeGuestFlow({ ...flow, ...patch }));
  const timerFor = (key) => {
    if (!key) return null;
    const v = timers.enabled ? timers.values?.[key] : timers.defaults?.[key];
    return Number.isFinite(Number(v)) ? `${v} s` : null;
  };

  const rowDetail = (id) => {
    switch (id) {
      case "WELCOME": return "Tap to start";
      case "CONSENT": return "Privacy and gallery agreement. Declining returns to Welcome.";
      case "PAYMENT": return business ? (payment.summary || "Set up a payment method in Session") : "Business mode only. This event is in rental mode.";
      case "TEMPLATE":
        return flow.smartSkips && templatesCount === 1
          ? "Skipped: the event has one template, chosen automatically"
          : `${templatesCount} template${templatesCount === 1 ? "" : "s"} to choose from`;
      case "STORAGE_CHOICE": return "Google Drive, Dropbox or print only";
      case "PHOTO": return `${camera.shots} shot${camera.shots === 1 ? "" : "s"}, ${camera.countdown} s countdown${camera.retakes > 0 ? `, up to ${camera.retakes} retake${camera.retakes === 1 ? "" : "s"}` : ""}`;
      case "TEMPLATE_SELECT": return flow.smartSkips ? "Skipped when the shots exactly fill the template" : "Guests place their shots in the template";
      case "FRAME_FILTER": return "Frame, tone and paid extra copies";
      case "STICKERS":
        return stickers.added.length
          ? `Guests decorate their print · ${stickers.added.length} pack${stickers.added.length === 1 ? "" : "s"} added`
          : "Add a sticker pack below to use this step";
      case "PRINT": return "Prints, then shows the gallery QR";
      case "SURVEY":
        if (survey.questionCount === 0) return "Add questions in Guest survey below to use this step";
        return `${survey.questionCount} question${survey.questionCount === 1 ? "" : "s"}${surveyInline ? ", beside the QR code while the photos print" : ""}`;
      case "THANK_YOU": return "Then back to Welcome";
      default: return "";
    }
  };

  const toggleFor = (id) => {
    if (id === "CONSENT") return <Switch label="Show consent screen" checked={consent.enabled} onChange={consent.setEnabled} />;
    if (id === "PAYMENT") return <Switch label="Take payment" checked={business && payment.enabled} onChange={payment.setEnabled} disabled={!business} />;
    if (id === "STORAGE_CHOICE") return <Switch label="Let guests choose where to save" checked={storage.enabled} onChange={storage.setEnabled} />;
    if (id === "SURVEY") return <Switch label="Ask the survey" checked={on.survey} onChange={survey.setEnabled} disabled={survey.questionCount === 0} />;
    if (id === "STICKERS") return <Switch label="Let guests add stickers" checked={flow.stickers && on.stickers} onChange={(v) => update({ stickers: v })} disabled={!on.stickers} />;
    return null;
  };

  const activePreset = FLOW_PRESETS.find((p) =>
    Object.entries({ smartSkips: false, showProgress: false, ...p.flow }).every(([k, v]) => flow[k] === v)
  );

  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr),380px]">
      {/* The flow, in order, with the steps' own settings under it */}
      <div className="min-w-0 space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900" aria-labelledby="flow-title">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 dark:border-slate-700">
          <div>
            <h2 id="flow-title" className={SECTION_TITLE}>What guests see, in order</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {guestSteps.length} step{guestSteps.length === 1 ? "" : "s"} between Welcome and Thank you. Dimmed steps are switched off.
            </p>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Timers: {timers.enabled ? "custom" : "default"}{" "}
            <button type="button" onClick={() => onOpenSection("controls")} className="font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400">change</button>
          </span>
        </div>
        <ol className="divide-y divide-slate-100 dark:divide-slate-800">
          {order.map((id) => {
            const info = STEP_INFO[id];
            const inline = id === "SURVEY" && surveyInline;
            const live_ = inline ? on.survey : live.includes(id);
            const n = inline ? "↳" : live_ ? live.indexOf(id) + 1 : null;
            const moved = MOVABLE[id] && flow[MOVABLE[id]] !== sanitizeGuestFlow()[MOVABLE[id]];
            const skipped = flow.smartSkips && ((id === "TEMPLATE" && templatesCount === 1));
            return (
              <li key={id} className={`flex items-center gap-4 px-4 py-3 ${moved ? "bg-blue-50/60 dark:bg-blue-500/10" : ""}`}>
                <span className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${live_ ? (skipped ? "border border-dashed border-slate-300 text-slate-400 dark:border-slate-600" : "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900") : "border border-slate-200 text-slate-300 dark:border-slate-700 dark:text-slate-600"}`}>
                  {live_ ? n : "–"}
                </span>
                <span className={`min-w-0 flex-1 ${live_ ? "" : "opacity-50"}`}>
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {info.label}
                    {moved && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">Moved</span>}
                  </span>
                  <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{rowDetail(id)}</span>
                </span>
                {info.timer && live_ && <span className="hidden flex-shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-400 sm:inline">{timerFor(info.timer)}</span>}
                <span className="flex w-9 flex-shrink-0 justify-end">{toggleFor(id)}</span>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
          <span>{autosave ? "Changes save by themselves and apply the next time the booth starts." : "Changes apply to the booth after you save the event."}</span>
          {onStartBooth && <button type="button" onClick={onStartBooth} className={BTN_SM}>Try the booth</button>}
        </div>
      </section>
      {children}
      {stickersOffered && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900" aria-labelledby="sticker-packs-title">
          <div className="flex items-center gap-2">
            <h2 id="sticker-packs-title" className={SECTION_TITLE}>Sticker packs</h2>
            <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-slate-100 dark:text-slate-900">Pro</span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stickers.access
              ? "Add packs for guests to choose from. They're saved with this event, so the booth has them offline."
              : "Sticker packs are included with Pro. Packs already added to this event keep working."}
          </p>
          <ul className="mt-3 space-y-2">
            {stickers.available.map((p) => {
              const added = stickers.added.includes(p.key);
              const busy = stickers.busyKey === p.key;
              return (
                <li key={p.key} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2.5 dark:border-slate-700">
                  <span className="flex flex-shrink-0 -space-x-2" aria-hidden="true">
                    {p.stickers.slice(0, 3).map((s) => (
                      <img key={s.key} src={s.thumbnailDataUrl} alt="" className="h-9 w-9 rounded-md border border-slate-200 bg-slate-50 object-contain p-0.5 dark:border-slate-700 dark:bg-slate-800" />
                    ))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">{p.name}</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">{p.stickers.length} sticker{p.stickers.length === 1 ? "" : "s"}</span>
                  </span>
                  {added ? (
                    <button type="button" onClick={() => stickers.onRemove(p.key)} disabled={!!stickers.busyKey} className={BTN_SM}>Remove</button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => stickers.onAdd(p)}
                      disabled={!stickers.access || !!stickers.busyKey}
                      className={`rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 ${FOCUS_VISIBLE}`}
                    >
                      {busy ? "Downloading…" : "Add"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      </div>

      {/* Arrangement */}
      <aside className="space-y-4 xl:sticky xl:top-36" aria-label="Arrange the flow">
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <h2 className={SECTION_TITLE}>Start from a preset</h2>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            {FLOW_PRESETS.map((p) => {
              const active = activePreset?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFlow(sanitizeGuestFlow({ smartSkips: false, showProgress: false, survey: flow.survey, stickers: flow.stickers, ...p.flow }))}
                  className={`rounded-lg border p-3 text-left transition-colors ${active ? "border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-500/10" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"} ${FOCUS_VISIBLE}`}
                >
                  <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">{p.label}</span>
                  <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{p.description}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Presets set the order and the options below. They never switch payment, consent or the survey on or off.</p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <h2 className={SECTION_TITLE}>Move steps</h2>
          <div className="mt-3 space-y-5">
            {[
              ["payment", "Payment", business && payment.enabled, business ? "Payment is switched off for this event." : "Payment is only taken in business mode."],
              ["consent", "Consent", consent.enabled, "Consent is switched off for this event."],
              ["storage", "Save destination", storage.enabled, "Save destination is switched off for this event."],
              ["survey", "Survey", on.survey, survey.questionCount === 0 ? "Add questions in Guest survey below first." : "The survey is switched off for this event."],
            ].map(([key, label, enabled, offNote]) => (
              <fieldset key={key} disabled={!enabled}>
                <legend className="text-sm font-medium text-slate-900 dark:text-slate-100">{label}</legend>
                {!enabled && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{offNote}</p>}
                <div className={`mt-2 space-y-1 ${enabled ? "" : "opacity-50"}`}>
                  {FLOW_POSITIONS[key].map((opt) => {
                    const blocked = positionBlocked(key, opt.value, flow);
                    const checked = flow[key] === opt.value;
                    return (
                      <label key={opt.value} className={`flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm ${blocked ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"}`} title={blocked || undefined}>
                        <input
                          type="radio"
                          name={`flow-${key}`}
                          className="mt-1 h-4 w-4 accent-blue-600"
                          checked={checked}
                          disabled={!!blocked}
                          onChange={() => update({ [key]: opt.value })}
                        />
                        <span>
                          <span className="text-slate-800 dark:text-slate-200">{opt.label}</span>
                          {opt.hint && <span className="ml-1.5 text-xs text-slate-400">{opt.hint}</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
          {flow.payment === "beforeTemplate" && on.payment && (
            <p className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              Guests pay before choosing a template. If a paid guest's template timer runs out, the booth picks the first template and carries on, so the paid session isn't lost.
            </p>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <h2 className={SECTION_TITLE}>Faster sessions</h2>
          <div className="mt-3 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm text-slate-800 dark:text-slate-200">Skip screens with nothing to choose</div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">One template: it's chosen automatically. Shots that exactly fill the template: they're placed in shooting order.</p>
              </div>
              <Switch label="Skip screens with nothing to choose" checked={flow.smartSkips} onChange={(v) => update({ smartSkips: v })} />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm text-slate-800 dark:text-slate-200">Show guests their progress</div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">A small "Step 2 of {guestSteps.length}" marker at the bottom of each screen.</p>
              </div>
              <Switch label="Show guests their progress" checked={flow.showProgress} onChange={(v) => update({ showProgress: v })} />
            </div>
          </div>
        </section>
      </aside>
    </div>
  );
}
