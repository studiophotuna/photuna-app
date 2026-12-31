
import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useLayout } from "../utils/useLayout";
import {
  boothTheme, BoothTopBar, BoothTimer, BoothButton, BoothSpinner,
  TYPE, SCREEN_MOTION, panelStyle, withAlpha, logoOnEveryScreen,
} from "../components/booth/boothUi";
import { normalizeToFileUrl } from "../utils/mediaUrl";
import { gatewaySupportsCurrency } from "../lib/gatewayCurrencies";
import OperatorPinPad from "../components/booth/OperatorPinPad";
import { getOperatorPinHash } from "../utils/operatorPin";
import { isPulseAcceptorReady, getCashCredit, onCashCredit, spendCashCredit, markAcceptorWaiting } from "../services/cashAcceptor";
import { registerOperatorAction } from "../services/operatorActions";
import { reportStuckPayment, clearPaymentAlert, STUCK_PAYMENT_MS } from "../services/paymentAlerts";

/* ------------------------------- Helpers ------------------------------- */
function getBridge() {
  if (typeof window === "undefined") return null;
  return window.api ?? window.electron ?? null;
}

function loadGoogleFont(fontName) {
  if (!fontName || typeof document === "undefined") return;
  const id = `google-font-${fontName.replace(/\s+/g, "-").toLowerCase()}`;
  if (document.getElementById(id)) return;

  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${fontName.replace(
    /\s+/g,
    "+"
  )}:wght@300;400;600;700&display=swap`;
  document.head.appendChild(link);
}

/**
 * PaymentScreen (AdminDashboard-aligned)
 *
 * Props:
 * - event (preferred): object from AdminDashboard
 * - eventId (optional): ID to fetch event via window.api.getEvents()
 * - appearance (optional): external appearance override
 * - onCancel, onNext, onSuccess
 * - amountDue (fallback for legacy-only scenarios)
 */
export default function PaymentScreen({
  event = null,
  eventId = null,
  appearance: appearanceProp,
  onCancel = () => { },
  onNext = () => { },
  onBack = () => { },
  onSuccess = null,
  amountDue = 150,
  nextStep = "PHOTO",      // from the guest flow: what comes after paying
  prevStep = "TEMPLATE",   // and what Back returns to
}) {
  // The booth passes null until its global appearance has loaded.
  const appearance = appearanceProp || {};
  const api = getBridge();
  const { isPortrait, isUnsupported } = useLayout();

  /* --------------------- Global fallbacks if no event prop --------------------- */
  const [globalAppearance, setGlobalAppearance] = useState(null);
  const [globalSettings, setGlobalSettings] = useState(null);
  const [loadedEvent, setLoadedEvent] = useState(event ?? null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        if (!api) return;

        // Fetch event by id when not supplied as prop
        if (!event && eventId && api.getEvents) {
          const all = await api.getEvents();
          const found = Array.isArray(all)
            ? all.find((e) => String(e.id) === String(eventId))
            : null;
          if (mounted && found) setLoadedEvent(found);
        }

        // Global appearance/settings fallbacks
        if (api.getAppearance) {
          const a = await api.getAppearance();
          if (mounted) setGlobalAppearance(a ?? null);
        }
        if (api.getSettings) {
          const s = await api.getSettings();
          if (mounted) setGlobalSettings(s ?? null);
        }
      } catch (err) {
        console.warn("PaymentScreen: load fallbacks failed", err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [api, event, eventId]);

  const currentEvent = loadedEvent ?? event ?? null;

  /* ------------------------------- Appearance ------------------------------- */
  const evApp = currentEvent?.appearance ?? {};
  const gApp = globalAppearance ?? {};
  const mergedAppearance = {
    headerFont: evApp.headerFont ?? appearance.headerFont ?? gApp.headerFont ?? "Ramillas",
    generalFont: evApp.generalFont ?? appearance.generalFont ?? gApp.generalFont ?? "Interphases",
    headerFontColor: evApp.headerFontColor ?? appearance.headerFontColor ?? gApp.headerFontColor ?? "#000000",
    generalFontColor: evApp.generalFontColor ?? appearance.generalFontColor ?? gApp.generalFontColor ?? "#000000",
    bgColor: evApp.bgColor ?? appearance.bgColor ?? gApp.bgColor ?? "#ffffff",
    boothName: evApp.boothName ?? appearance.boothName ?? gApp.boothName ?? "",
    boothSlogan: evApp.boothSlogan ?? appearance.boothSlogan ?? gApp.boothSlogan ?? "",
    logoUrl: evApp.logoPath ?? appearance.logoPath ?? gApp.logoPath ?? null,
    logoSize: evApp.logoSize ?? appearance.logoSize ?? gApp.logoSize ?? 100,
    backgroundMediaUrl:
      evApp.backgroundMediaPath ?? appearance.backgroundMediaPath ?? gApp.backgroundMediaPath ?? null,
    buttonBgColor: evApp.buttonBgColor ?? appearance.buttonBgColor ?? gApp.buttonBgColor ?? "#2563eb",
    buttonHoverColor: evApp.buttonHoverColor ?? appearance.buttonHoverColor ?? gApp.buttonHoverColor ?? "#1e40af",
    buttonFont: evApp.buttonFont ?? appearance.buttonFont ?? gApp.buttonFont ?? "Interphases",
    buttonFontColor: evApp.buttonFontColor ?? appearance.buttonFontColor ?? gApp.buttonFontColor ?? "#ffffff",
  };

  const {
    headerFont,
    generalFont,
    headerFontColor,
    generalFontColor,
    bgColor,
    boothName,
    boothSlogan,
    logoUrl: rawLogoUrl,
    logoSize,
    backgroundMediaUrl: rawBackgroundUrl,
    buttonBgColor,
    buttonHoverColor,
    buttonFont,
    buttonFontColor,
  } = mergedAppearance;

  const logoScale = (logoSize ?? 100) / 100;
  // Normalize file/data URLs and load fonts
  const logoUrl = rawLogoUrl ? normalizeToFileUrl(rawLogoUrl) : null;
  const backgroundMediaUrl = rawBackgroundUrl ? normalizeToFileUrl(rawBackgroundUrl) : null;

  useEffect(() => {
    loadGoogleFont(headerFont);
    loadGoogleFont(generalFont);
    loadGoogleFont(buttonFont);
  }, [headerFont, generalFont, buttonFont]);

  /* ------------------------------- Settings ------------------------------- */
  const numberOfShots = currentEvent?.settings?.numberOfShots ?? 1;

  const appMode = currentEvent?.settings?.appMode ?? globalSettings?.appMode ?? "business";
  const business = currentEvent?.settings?.business ?? globalSettings?.business ?? {};
  const paymentEnabled = business?.paymentEnabled ?? (appMode === "business");
  const activeGateway = business?.activeProvider ?? null; // "paymongo" | "stripe" | "xendit" | "paypal" | null

  const gatewayLabel = {
    paymongo: "PayMongo",
    stripe:   "Stripe",
    xendit:   "Xendit",
    paypal:   "PayPal",
  }[activeGateway] ?? activeGateway ?? "";

  const currency = business?.pricing?.currency ?? globalSettings?.business?.pricing?.currency ?? "PHP";

  const gatewayCurrencyMatch = gatewaySupportsCurrency(activeGateway, currency);

  /* ------------------------------- Language ------------------------------- */
  const langRaw = currentEvent?.settings?.language ?? globalSettings?.language ?? "en";
  const isTagalog =
    ["tagalog", "tl", "fil", "filipino"].includes(String(langRaw).toLowerCase());

  const t = {
    titleChoose: isTagalog ? "Piliin ang" : "Choose",
    titlePaymentOption: isTagalog ? "Paraan ng Bayad" : "Payment",
    // Says what really comes next, since operators can move payment in the flow.
    hintProceed: nextStep === "TEMPLATE"
      ? (isTagalog
        ? "Kapag kumpleto na ang bayad, pipili ka ng template at saka kukuha ng mga litrato."
        : "Once your payment is complete, you'll choose your template and then take your photos.")
      : nextStep === "FRAME_FILTER"
        ? (isTagalog
          ? "Kapag kumpleto na ang bayad, pipili ka ng frame at ipi-print na ang iyong mga litrato."
          : "Once your payment is complete, you'll pick a frame and your photos will print.")
        : (isTagalog
          ? "Kapag kumpleto na ang bayad, tutuloy ka sa photo section."
          : "Once your payment is complete, you'll move on to the photo section, where you'll have a set amount of time to capture your photos."),
    nonRefundable: isTagalog
      ? "Ang mga bayad ay hindi na maibabalik. Kapag matagumpay, kumpletuhin ang buong photobooth experience."
      : "Please note that payments are non-refundable. Once your payment is successful, we invite you to enjoy and complete the full photo booth experience.",
    backToTemplates: prevStep === "TEMPLATE"
      ? (isTagalog ? "Bumalik sa Template Screen" : "Back to Template Screen")
      : prevStep === "TEMPLATE_SELECT"
        ? (isTagalog ? "Bumalik sa iyong mga litrato" : "Back to your photos")
        : (isTagalog ? "Bumalik" : "Back"),
    totalAmount: isTagalog ? "Kabuuang halaga" : "Total amount",
    cashTitle: isTagalog ? "Bayad" : "Payment",
    cashInstruction: isTagalog
      ? "Maghulog ng pera sa dispenser. Awtomatikong magpapatuloy kapag umabot sa kinakailangang halaga."
      : "Insert cash into the dispenser. The flow auto-continues once the required amount is reached.",
    back: isTagalog ? "← Balik" : "← Back",
    qrTitle: isTagalog ? "Bayad" : "Payment",
    qrInstruction: isTagalog
      ? "I-scan ang QR code gamit ang banking app para magbayad ng kabuuang halaga."
      : "Scan the QR code with your banking app to pay the total amount.",
    paymentConfirmed: isTagalog ? "Nakumpirma ang bayad" : "Payment confirmed",
    processingCash: isTagalog ? "Pinoproseso ang bayad sa cash..." : "Processing cash payment...",
    recorded: isTagalog ? "Naitala ang bayad" : "Payment recorded",
    completeNotPersisted: isTagalog ? "Kumpleto ang bayad (hindi naitala)" : "Payment complete (not persisted)",
    selectMethod: isTagalog ? "Pumili ng paraan ng bayad upang magpatuloy" : "Select a payment method to continue",
    externalConfirm: isTagalog ? "Kumpirmahin ang bayad" : "Confirm payment received",
    attendantConfirm: isTagalog
      ? "Dapat kumpirmahin ng operator ang bayad bago magsimula ang session."
      : "An operator should confirm the payment before starting the session.",
    tipQR: isTagalog
      ? "Gamitin ang merchant QR ng booth at kumpirmahin kapag natanggap na ang bayad."
      : "Use the booth's merchant QR and confirm only after the payment is received.",
    timeoutReturn: isTagalog ? "Natapos ang oras. Babalik sa main screen..." : "Time expired. Returning to main screen...",
    rentalSkip: isTagalog ? "Walang bayad sa Rental mode. Tutuloy tayo..." : "No payment required in Rental mode. Proceeding...",
    discountLabel: isTagalog ? "Discount code (opsyonal)" : "Discount code (optional)",
    discountApply: isTagalog ? "I-apply" : "Apply",
    discountInvalid: isTagalog ? "Hindi wasto ang discount code" : "Invalid discount code",
    discountApplied: isTagalog ? "Nailapat ang discount" : "Discount applied",
    proceed: isTagalog ? "Magpatuloy" : "Proceed",
    processing: isTagalog ? "Pinoproseso..." : "Processing...",
    amountDueLabel: isTagalog ? "Kabuuang babayaran: " : "Amount Due: ",
  };

  const providers = {
    gateway: !!(activeGateway && paymentEnabled && gatewayCurrencyMatch),
    cash:    !!business?.payment?.providers?.cash,
  };
  const cashMode = business?.payment?.cashMode ?? "manual"; // "manual" | "hardware"
  // Confirming cash is an operator action, so it sits behind the operator PIN.
  const operatorPinHash = getOperatorPinHash(business);
  const [pinPadOpen, setPinPadOpen] = useState(false);
  const noProviders = !providers.gateway && !providers.cash;
  // A gateway is chosen but can't take this event's currency, and there's no
  // cash to fall back on. That's a setup fault: the guest must not get the
  // session free, so the booth stops here instead of skipping payment.
  const setupFault = paymentEnabled && noProviders && !!activeGateway && !gatewayCurrencyMatch;

  // If payment is enabled but nothing was set up at all, auto-skip with a notice
  useEffect(() => {
    if (paymentEnabled && noProviders && !setupFault) {
      setMessage(isTagalog ? "Walang naka-enable na payment provider. Lalaktawan..." : "No payment providers are enabled. Skipping...");
      const tid = setTimeout(() => onNext(), 800);
      return () => clearTimeout(tid);
    }
  }, [paymentEnabled, noProviders, setupFault, onNext, isTagalog]);

  const pricingModel =
    business?.pricing?.model ??
    (currentEvent?.settings?.price != null ? "perSession" : "perSession");
  const pricePerSession = business?.pricing?.pricePerSession ?? null;
  const pricePerPhoto = business?.pricing?.pricePerPhoto ?? null;
  const legacyPrice = currentEvent?.settings?.price ?? null;
  const taxEnabled = business?.pricing?.taxEnabled ?? false;
  const taxRate = business?.pricing?.taxRate ?? 0;
  const discountList = Array.isArray(business?.pricing?.discountCodes)
    ? business.pricing.discountCodes
    : [];

  // Timer: event → global → default (20s)
  const resolvedTimer =
    currentEvent?.settings?.screenTimers?.payment ??
    globalSettings?.screenTimers?.payment ??
    20;

  /* ------------------------------- Currency ------------------------------- */
  const currencySymbol = (cur) => {
    const s = { USD:"$", EUR:"€", GBP:"£", CHF:"Fr", SEK:"kr", NOK:"kr", DKK:"kr", PLN:"zł", CZK:"Kč", HUF:"Ft", RON:"lei", BGN:"лв", TRY:"₺", SGD:"S$", MYR:"RM", THB:"฿", IDR:"Rp", JPY:"¥", KRW:"₩", INR:"₹", HKD:"HK$", TWD:"NT$", CNY:"¥", AUD:"A$", CAD:"C$", NZD:"NZ$" };
    return s[cur] ?? "₱";
  };
  const fmt = (amt) => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
        currencyDisplay: "narrowSymbol",
      }).format(amt);
    } catch {
      return `${currencySymbol(currency)} ${Number(amt).toFixed(2)}`;
    }
  };

  /* ----------------------- Price (subtotal → discount → tax) ----------------------- */
  const [discountCodeInput, setDiscountCodeInput] = useState("");
  const [appliedDiscount, setAppliedDiscount] = useState(null); // {code, percent? , amount?}

  const subtotal = useMemo(() => {
    // prefer business fields; fallback to legacy price or amountDue
    if (pricingModel === "perPhoto") {
      // If you price per print/photo, multiply by numberOfShots by default.
      // Adjust here if you count per-template slots instead.
      const unit =
        (pricePerPhoto != null ? Number(pricePerPhoto) : null) ??
        (legacyPrice != null ? Number(legacyPrice) : Number(amountDue));
      return Math.max(0, unit);
    }
    // perSession
    const unit =
      (pricePerSession != null ? Number(pricePerSession) : null) ??
      (legacyPrice != null ? Number(legacyPrice) : Number(amountDue));
    return Math.max(0, unit);
  }, [pricingModel, pricePerSession, pricePerPhoto, legacyPrice, numberOfShots, amountDue]);

  const discounted = useMemo(() => {
    if (!appliedDiscount) return subtotal;
    const { percent, amount } = appliedDiscount;
    if (percent != null) {
      return Math.max(0, subtotal * (1 - Number(percent) / 100));
    }
    if (amount != null) {
      return Math.max(0, subtotal - Number(amount));
    }
    return subtotal;
  }, [subtotal, appliedDiscount]);

  const total = useMemo(() => {
    if (!taxEnabled) return discounted;
    const rate = Math.max(0, Number(taxRate) || 0);
    return discounted * (1 + rate / 100);
  }, [discounted, taxEnabled, taxRate]);

  /* ------------------------------- Flow/UI state ------------------------------- */
  const [mounted, setMounted] = useState(false);
  const [timeLeft, setTimeLeft] = useState(resolvedTimer);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState(null);

  // QR payment state (PayMongo / Stripe / Xendit / PayPal)
  const [qrDataUrl, setQrDataUrl] = useState(null);
  const [qrLoading, setQrLoading] = useState(() => providers.gateway);
  const [qrError, setQrError] = useState(null);
  const [qrSourceId, setQrSourceId] = useState(null);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const activeQrProvider = useRef(null);

  const paymentSlides = [
    providers.gateway && { key: "gateway-qr", label: `Pay via ${gatewayLabel}`, provider: "gateway" },
    providers.cash    && { key: "cash",        label: "Cash",                    provider: "cash"    },
  ].filter(Boolean);

  const [paymentIndex, setPaymentIndex] = useState(0);

  useEffect(() => {
    if (paymentIndex > paymentSlides.length - 1) {
      setPaymentIndex(0);
    }
  }, [paymentSlides.length, paymentIndex]);

  const activePayment = paymentSlides[paymentIndex]?.key ?? null;
  const isOnlinePaymentSlide = activePayment === "gateway-qr";

  // Start payment session whenever an online-payment slide becomes active
  useEffect(() => {
    if (!isOnlinePaymentSlide || paymentConfirmed) return;
    // Skip if we already have an active session for this exact slide
    if (activeQrProvider.current === activePayment && qrDataUrl && qrSourceId) return;

    let cancelled = false;
    activeQrProvider.current = activePayment;
    setQrLoading(true);
    setQrError(null);
    setQrDataUrl(null);
    setQrSourceId(null);

    (async () => {
      try {
        const bridge = getBridge();
        const currency = business?.pricing?.currency || "PHP";
        const eventId = event?.id || "default";
        const res = await bridge?.startGatewayPayment?.({ amount: total, currency, eventId });
        if (cancelled) return;
        if (res?.ok && res.qrDataUrl) {
          setQrDataUrl(res.qrDataUrl);
          setQrSourceId(res.sessionId ?? res.orderId ?? null);
        } else {
          setQrError(res?.error || "Failed to create payment session");
        }
      } catch (err) {
        if (!cancelled) setQrError(err?.message || "Payment error");
      } finally {
        if (!cancelled) setQrLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [isOnlinePaymentSlide, activePayment, activeGateway, paymentConfirmed, total, qrSourceId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Listen for payment confirmation from main process
  useEffect(() => {
    const bridge = getBridge();
    const unsub = bridge?.onPaymentConfirmed?.((data) => {
      setPaymentConfirmed(true);
      setMessage(isTagalog ? "Bayad natanggap!" : "Payment confirmed!");
      bridge?.recordPayment?.({
        method: data.provider || "qr",
        amount: total,
        currency: business?.pricing?.currency || "PHP",
        paymentId: data.paymentId,
        sourceId: data.sourceId,
        eventId: event?.id || "default",
        confirmedAt: new Date().toISOString(),
      }).catch(() => {});
      setTimeout(() => onNext(), 1500);
    });
    const unsubFail = bridge?.onPaymentFailed?.((data) => {
      setQrError(data?.reason || "Payment failed or expired");
      setQrDataUrl(null);
      setQrSourceId(null);
      activeQrProvider.current = null;
    });
    return () => { unsub?.(); unsubFail?.(); };
  }, [total, onNext]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cancel active payment poll on unmount
  useEffect(() => {
    return () => {
      if (qrSourceId) getBridge()?.cancelPayment?.({ sourceId: qrSourceId, sessionId: qrSourceId });
    };
  }, [qrSourceId]);

  const goToPayment = (index) => {
    if (index < 0 || index >= paymentSlides.length) return;
    if (qrSourceId) {
      getBridge()?.cancelPayment?.({ sourceId: qrSourceId, sessionId: qrSourceId });
      setQrSourceId(null);
      setQrDataUrl(null);
      activeQrProvider.current = null;
    }
    setPaymentIndex(index);
    setMessage(null);
    setQrError(null);
  };

  // Swiping goes through goToPayment, so an open QR session is cancelled
  // instead of being left polling while the guest pays cash.
  const nextPayment = () => {
    if (!paymentSlides.length) return;
    goToPayment((paymentIndex + 1) % paymentSlides.length);
  };

  const prevPayment = () => {
    if (!paymentSlides.length) return;
    goToPayment((paymentIndex - 1 + paymentSlides.length) % paymentSlides.length);
  };

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    setTimeLeft(resolvedTimer);
  }, [resolvedTimer]);

  const onTimeout = () => {
    setMessage(t.timeoutReturn);
    setTimeout(() => onCancel(), 700);
  };

  // Pulse coin/bill acceptor: the booth keeps a running credit
  // (services/cashAcceptor.js); this screen spends it.
  const acceptorActive = activePayment === "cash" && cashMode === "hardware" && isPulseAcceptorReady();
  const [cashCredit, setCashCredit] = useState(() => getCashCredit().credit);
  useEffect(() => onCashCredit(({ credit }) => setCashCredit(credit)), []);
  const acceptorDoneRef = useRef(false);
  useEffect(() => {
    if (!acceptorActive || processing || acceptorDoneRef.current) return;
    // `total` here: `price` is declared further down this component.
    if (total > 0 && cashCredit >= total) {
      acceptorDoneRef.current = true;
      handleCashProceed({ confirmedBy: "acceptor" });
    }
  }, [acceptorActive, cashCredit, total, processing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Timer: only when payment is enabled (business mode)
  useEffect(() => {
    if (!paymentEnabled) return;
    // A guest who has started inserting money is never sent back mid-payment.
    if (acceptorActive && cashCredit > 0) return;
    if (timeLeft <= 0) {
      onTimeout();
      return;
    }
    const interval = setInterval(() => setTimeLeft((prev) => prev - 1), 1000);
    return () => clearInterval(interval);
  }, [timeLeft, paymentEnabled, acceptorActive, cashCredit]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rental or payment disabled → skip
  useEffect(() => {
    if (appMode !== "business" || !paymentEnabled) {
      setMessage(t.rentalSkip);
      const tid = setTimeout(() => onNext(), 600);
      return () => clearTimeout(tid);
    }
  }, [appMode, paymentEnabled, onNext]);

  const price = total;
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const progress = (timeLeft / Math.max(1, resolvedTimer)) * circumference;

  const persistPayment = async (paymentRecord) => {
    try {
      if (window.api?.recordPayment) {
        await window.api.recordPayment(paymentRecord);
        return true;
      }
      if (window.api?.getEvents && window.api?.setEvents) {
        const all = (await window.api.getEvents()) || [];
        const updated = all.map((e) => {
          if (e.id === currentEvent?.id) {
            e.analytics = e.analytics || {};
            e.analytics.sessionsToday = (e.analytics.sessionsToday || 0) + 1;
            e.analytics.revenueToday = (e.analytics.revenueToday || 0) + (paymentRecord.amount ?? 0);
            if (typeof e.analytics.sessionsWeekly === "number") e.analytics.sessionsWeekly += 1;
            if (typeof e.analytics.revenueWeekly === "number") e.analytics.revenueWeekly += paymentRecord.amount ?? 0;
            if (typeof e.analytics.sessionsMonthly === "number") e.analytics.sessionsMonthly += 1;
            if (typeof e.analytics.revenueMonthly === "number") e.analytics.revenueMonthly += paymentRecord.amount ?? 0;
            e.lastPayment = paymentRecord;
          }
          return e;
        });
        await window.api.setEvents(updated);
        return true;
      }
    } catch (err) {
      console.warn("persistPayment failed", err);
    }
    return false;
  };

  const basePaymentRecord = {
    amount: Number(price),
    currency,
    timestamp: Date.now(),
    eventId: currentEvent?.id ?? null,
    pricingModel,
    numberOfShots,
    discount: appliedDiscount ?? undefined,
    tax: taxEnabled ? Number(taxRate) : 0,
  };

  const confirmManualPayment = async (method) => {
    setProcessing(true);
    const paymentRecord = { method, ...basePaymentRecord };
    const persisted = await persistPayment(paymentRecord);
    setProcessing(false);
    setMessage(persisted ? t.recorded : t.completeNotPersisted);
    onSuccess?.(paymentRecord);
    setTimeout(() => onNext(), 600);
  };

  // Acceptor jam: the operator (after the operator password) can mark the
  // payment as paid. Guests never see a button for it.
  const cashCreditRef = useRef(cashCredit);
  cashCreditRef.current = cashCredit;
  useEffect(() => {
    if (!acceptorActive || paymentConfirmed) return undefined;
    return markAcceptorWaiting();
  }, [acceptorActive, paymentConfirmed]);
  useEffect(() => {
    if (!acceptorActive || paymentConfirmed) return undefined;
    return registerOperatorAction({
      id: "payment-mark-paid",
      label: "Mark this payment as paid",
      description: () => `For an acceptor jam. Inserted so far: ${fmt(cashCreditRef.current)} of ${fmt(total)}.`,
      // extra: { confirmedBy: "remote" } when sent from Remote booths.
      run: (extra = {}) => handleCashProceed({ confirmedBy: "operator", reason: "acceptor_jam", ...extra }),
    });
  }, [acceptorActive, paymentConfirmed, total]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stuck payment: part-paid and no new money for 2 minutes. Remote booths
  // shows it (with "Mark as paid"), a webhook fires, and the guest is told how
  // to get help. Cleared when the payment finishes or this screen closes.
  const [paymentStuck, setPaymentStuck] = useState(false);
  useEffect(() => {
    if (!acceptorActive || processing || cashCredit <= 0 || cashCredit >= total) return undefined;
    const t = setTimeout(() => {
      setPaymentStuck(true);
      reportStuckPayment({ scope: "session", amountDue: total, inserted: cashCredit, currency });
    }, STUCK_PAYMENT_MS);
    return () => clearTimeout(t);
  }, [acceptorActive, processing, cashCredit, total, currency]);
  useEffect(() => () => clearPaymentAlert(), []);
  useEffect(() => { if (processing) { setPaymentStuck(false); clearPaymentAlert(); } }, [processing]);
  const supportContact = evApp.contactEmail ?? appearance?.contactEmail ?? gApp.contactEmail ?? "";

  const handleCashProceed = async (extra = {}) => {
    setProcessing(true);
    setMessage(t.processingCash);

    // With a pulse acceptor, record what was inserted and clear the credit,
    // whether the amount was reached or the operator confirmed by hand.
    let acceptor = {};
    if (acceptorActive) {
      const { inserted, overpaid } = spendCashCredit(price);
      acceptor = { acceptor: "pulse", inserted, ...(overpaid > 0 ? { overpaid } : {}) };
    }
    const paymentRecord = { method: "cash", ...basePaymentRecord, ...acceptor, ...extra };

    try {
      if (window.electron?.finalizeCashPayment) {
        await window.electron.finalizeCashPayment({ amount: Number(price), currency });
      }
    } catch (err) {
      console.warn("finalizeCashPayment failed", err);
    }

    const persisted = await persistPayment(paymentRecord);
    setProcessing(false);
    setMessage(persisted ? t.recorded : t.completeNotPersisted);
    onSuccess?.(paymentRecord);
    setTimeout(() => onNext(), 600);
  };

  /* ------------------------------- Buttons ------------------------------- */
  const baseButtonStyle = useMemo(
    () => ({
      backgroundColor: buttonBgColor,
      color: buttonFontColor,
      fontFamily: buttonFont,
      borderRadius: 12,
      transition: "background-color 160ms ease",
      cursor: "pointer",
      border: "none",
    }),
    [buttonBgColor, buttonFontColor, buttonFont]
  );

  const applyHover = (e, hover = true) => {
    try {
      e.currentTarget.style.backgroundColor = hover ? buttonHoverColor : buttonBgColor;
    } catch { }
  };

  /* ------------------------------- Discounts ------------------------------- */
  const [discountMessage, setDiscountMessage] = useState(null);
  const tryApplyDiscount = () => {
    const found = discountList.find(
      (d) =>
        String(d?.code || "").trim().toLowerCase() ===
        String(discountCodeInput).trim().toLowerCase()
    );
    if (!found) {
      setAppliedDiscount(null);
      setDiscountMessage(t.discountInvalid);
      return;
    }
    const normalized = {
      code: found.code,
      percent: found.percent != null ? Number(found.percent) : undefined,
      amount: found.amount != null ? Number(found.amount) : undefined,
    };
    setAppliedDiscount(normalized);
    setDiscountMessage(t.discountApplied);
  };

  const touchStartX = useRef(null);
  const touchStartY = useRef(null);

  const onTouchStartCarousel = (e) => {
    const touch = e.changedTouches[0];
    touchStartX.current = touch.clientX;
    touchStartY.current = touch.clientY;
  };

  const onTouchEndCarousel = (e) => {
    if (touchStartX.current == null || touchStartY.current == null) return;

    const touch = e.changedTouches[0];
    const diffX = touch.clientX - touchStartX.current;
    const diffY = touch.clientY - touchStartY.current;

    // only react to horizontal swipe
    if (Math.abs(diffX) > 50 && Math.abs(diffX) > Math.abs(diffY)) {
      if (diffX > 0) prevPayment();
      else nextPayment();
    }

    touchStartX.current = null;
    touchStartY.current = null;
  };

  const theme = boothTheme({
    bgColor, headerFontColor, generalFontColor, buttonBgColor, buttonHoverColor, buttonFontColor,
    headerFont, generalFont, buttonFont,
  });

  /* ------------------------------- Modal body ------------------------------- */
  const renderUnifiedPaymentPanel = () => {
    const success = "#16a34a";
    const qrSize = isPortrait ? "clamp(220px, 44vw, 380px)" : "clamp(190px, 36vh, 320px)";
    const methodLabel = (item) =>
      item.provider === "gateway"
        ? (isTagalog ? "I-scan para magbayad" : "Scan to pay")
        : (isTagalog ? "Cash" : "Cash");
    const qrSteps = isTagalog
      ? ["Buksan ang iyong banking o e-wallet app", "I-scan ang code at bayaran ang kabuuan", "Kusang magsisimula ang iyong session"]
      : ["Open your banking or e-wallet app", "Scan the code and pay the amount due", "Your session starts by itself"];

    const qrBlock = (
      <div className="flex flex-col items-center text-center">
              <div
                className="flex items-center justify-center"
                style={{
                  width: qrSize,
                  height: qrSize,
                  borderRadius: 20,
                  backgroundColor: "#ffffff",
                  border: `1px solid ${paymentConfirmed ? success : "rgba(0,0,0,0.1)"}`,
                  boxShadow: "0 12px 32px -18px rgba(0,0,0,0.35)",
                }}
              >
                {paymentConfirmed ? (
                  <div className="flex flex-col items-center gap-2">
                    <svg style={{ width: "clamp(44px, 6vh, 72px)", height: "clamp(44px, 6vh, 72px)", color: success }} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                    <span className="font-bold" style={{ color: success, fontSize: "clamp(15px, 1.8vh, 20px)", fontFamily: generalFont }}>{isTagalog ? "Natanggap!" : "Confirmed!"}</span>
                  </div>
                ) : qrLoading ? (
                  <BoothSpinner theme={theme} size={40} color="#9ca3af" />
                ) : qrError ? (
                  <div className="flex flex-col items-center gap-3 px-5">
                    <span className="text-sm font-medium" style={{ color: "#dc2626", fontFamily: generalFont }}>{qrError}</span>
                    <BoothButton
                      theme={theme}
                      variant="secondary"
                      onClick={() => { activeQrProvider.current = null; setQrError(null); }}
                    >
                      {isTagalog ? "Subukang muli" : "Try again"}
                    </BoothButton>
                  </div>
                ) : qrDataUrl ? (
                  <img src={qrDataUrl} alt={isTagalog ? "QR code para magbayad" : "Payment QR code"} style={{ width: "88%", height: "88%", objectFit: "contain" }} />
                ) : (
                  <BoothSpinner theme={theme} size={40} color="#9ca3af" />
                )}
              </div>

              {/* Status: what the booth is doing right now. */}
              <div
                role="status"
                className="mt-4 inline-flex items-center gap-2 px-4 py-2"
                style={{
                  borderRadius: 999,
                  border: `1px solid ${paymentConfirmed ? success : theme.line}`,
                  color: paymentConfirmed ? success : theme.text,
                  fontFamily: generalFont,
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                {paymentConfirmed ? (
                  <>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>
                    {isTagalog ? "Nakumpirma ang bayad" : "Payment confirmed"}
                  </>
                ) : qrLoading || (!qrDataUrl && !qrError) ? (
                  <>
                    <BoothSpinner theme={theme} size={14} />
                    {isTagalog ? "Ginagawa ang QR…" : "Getting your QR code…"}
                  </>
                ) : qrError ? (
                  <span style={{ color: theme.muted }}>{isTagalog ? "Hindi nagawa ang QR" : "QR code not ready"}</span>
                ) : (
                  <>
                    <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ backgroundColor: theme.accent }} />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ backgroundColor: theme.accent }} />
                    </span>
                    {isTagalog ? "Naghihintay ng bayad…" : "Waiting for payment…"}
                  </>
                )}
              </div>

      </div>
    );
    const stepsBlock = (
      <>
              {!paymentConfirmed && (
                <ol className="mt-5 w-full grid gap-2 text-left" style={{ maxWidth: 420, fontFamily: generalFont }}>
                  {qrSteps.map((step, i) => (
                    <li key={step} className="flex items-start gap-3" style={{ ...TYPE.body, color: theme.text }}>
                      <span
                        className="shrink-0 inline-flex items-center justify-center rounded-full"
                        style={{ width: 26, height: 26, marginTop: "max(0px, calc((1lh - 26px) / 2))", fontSize: 13, fontWeight: 700, border: `1px solid ${theme.line}`, color: theme.muted }}
                        aria-hidden="true"
                      >
                        {i + 1}
                      </span>
                      {step}
                    </li>
                  ))}
                </ol>
              )}

              {gatewayLabel && (
                <p className="mt-4" style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted }}>
                  {isTagalog ? `Secure na bayad sa pamamagitan ng ${gatewayLabel}` : `Secure payment by ${gatewayLabel}`}
                </p>
              )}
      </>
    );
    const sideBySide = !isPortrait && activePayment === "gateway-qr";

    return (
      <div className="w-full mx-auto relative z-10" style={{ maxWidth: sideBySide ? 920 : (isPortrait ? 640 : 600), padding: "0 clamp(16px, 3vw, 48px)" }}>
        <div
          className="w-full touch-pan-y"
          onTouchStart={onTouchStartCarousel}
          onTouchEnd={onTouchEndCarousel}
          style={panelStyle(theme, { padding: "clamp(18px, 2.6vh, 32px) clamp(18px, 3vw, 36px)" })}
        >
          {sideBySide ? (
            // Landscape: QR on the right, so the card fits a 768px-tall screen.
            <div className="grid items-center" style={{ gridTemplateColumns: "minmax(0, 1fr) auto", gap: "clamp(24px, 4vw, 56px)" }}>
              <div className="min-w-0 flex flex-col" style={{ alignItems: "flex-start" }}>
          {/* Every method the booth takes, side by side — no hidden slides. */}
          {paymentSlides.length > 1 && (
            <div
              role="tablist"
              aria-label={isTagalog ? "Paraan ng bayad" : "Payment method"}
              className="grid gap-1 p-1 w-full"
              style={{
                gridTemplateColumns: `repeat(${paymentSlides.length}, minmax(0, 1fr))`,
                maxWidth: 440,
                borderRadius: 999,
                border: `1px solid ${theme.line}`,
                marginBottom: "clamp(16px, 2.4vh, 28px)",
              }}
            >
              {paymentSlides.map((item, i) => {
                const active = paymentIndex === i;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => goToPayment(i)}
                    className="touch-manipulation transition-colors"
                    style={{
                      minHeight: 48,
                      borderRadius: 999,
                      fontFamily: buttonFont,
                      fontSize: 15,
                      fontWeight: 600,
                      backgroundColor: active ? theme.selectedBg : "transparent",
                      color: active ? theme.selectedText : theme.text,
                    }}
                  >
                    {methodLabel(item)}
                  </button>
                );
              })}
            </div>
          )}

          {/* The amount, once, for every method. */}
          <div className="flex flex-col items-start text-left" style={{ gap: 4 }}>
            <span style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600 }}>
              {isTagalog ? "Kabuuang babayaran" : "Amount due"}
            </span>
            <span style={{ ...TYPE.display, fontFamily: generalFont, color: theme.text, fontVariantNumeric: "tabular-nums" }}>
              {fmt(price)}
            </span>
            {appliedDiscount?.code && (
              <span style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted }}>
                {isTagalog ? "May discount" : "Discount"} · {appliedDiscount.code}
              </span>
            )}
          </div>

                <div className="w-full" style={{ marginTop: "clamp(12px, 2vh, 20px)" }}>
                  {stepsBlock}
                </div>
              </div>
              {qrBlock}
            </div>
          ) : (
            <>
          {/* Every method the booth takes, side by side — no hidden slides. */}
          {paymentSlides.length > 1 && (
            <div
              role="tablist"
              aria-label={isTagalog ? "Paraan ng bayad" : "Payment method"}
              className="grid gap-1 p-1 mx-auto"
              style={{
                gridTemplateColumns: `repeat(${paymentSlides.length}, minmax(0, 1fr))`,
                maxWidth: 440,
                borderRadius: 999,
                border: `1px solid ${theme.line}`,
                marginBottom: "clamp(16px, 2.4vh, 28px)",
              }}
            >
              {paymentSlides.map((item, i) => {
                const active = paymentIndex === i;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => goToPayment(i)}
                    className="touch-manipulation transition-colors"
                    style={{
                      minHeight: 48,
                      borderRadius: 999,
                      fontFamily: buttonFont,
                      fontSize: 15,
                      fontWeight: 600,
                      backgroundColor: active ? theme.selectedBg : "transparent",
                      color: active ? theme.selectedText : theme.text,
                    }}
                  >
                    {methodLabel(item)}
                  </button>
                );
              })}
            </div>
          )}

          {/* The amount, once, for every method. */}
          <div className="flex flex-col items-center text-center" style={{ gap: 4 }}>
            <span style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600 }}>
              {isTagalog ? "Kabuuang babayaran" : "Amount due"}
            </span>
            <span style={{ ...TYPE.display, fontFamily: generalFont, color: theme.text, fontVariantNumeric: "tabular-nums" }}>
              {fmt(price)}
            </span>
            {appliedDiscount?.code && (
              <span style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted }}>
                {isTagalog ? "May discount" : "Discount"} · {appliedDiscount.code}
              </span>
            )}
          </div>

          <div style={{ height: 1, backgroundColor: theme.line, margin: "clamp(16px, 2.4vh, 28px) 0" }} />

          {activePayment === "gateway-qr" && (
            <div className="flex flex-col items-center text-center">
              {qrBlock}
              {stepsBlock}
            </div>
          )}

          {/* ── Cash, confirmed by the attendant ── */}
          {/* Manual cash. Also used when the event says Hardware but this booth
              has no acceptor set up, so a guest is never left with no way to pay. */}
          {activePayment === "cash" && (cashMode === "manual" || !acceptorActive) && (
            <div className="flex flex-col items-center text-center">
              <p className="max-w-[460px]" style={{ ...TYPE.body, fontFamily: generalFont, color: theme.text }}>
                {isTagalog
                  ? "Ibigay ang bayad sa booth staff."
                  : "Hand the amount due to the booth staff."}
              </p>
              <p className="mt-2 max-w-[460px]" style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted }}>
                {t.attendantConfirm}
              </p>

              <BoothButton
                theme={theme}
                size="lg"
                onClick={() => setPinPadOpen(true)}
                loading={processing}
                style={{ marginTop: "clamp(18px, 2.6vh, 28px)", width: "100%", maxWidth: 420 }}
              >
                {processing ? t.processing : t.externalConfirm}
              </BoothButton>
            </div>
          )}

          {/* ── Cash acceptor ── */}
          {/* Bill/coin acceptor: the machine is the only way to pay, so there is
              no operator button here. */}
          {activePayment === "cash" && cashMode === "hardware" && acceptorActive && (
            <div className="flex flex-col items-center text-center">
              <div className="relative flex h-20 w-20 items-center justify-center">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-30" style={{ backgroundColor: theme.accent }} />
                <span className="relative inline-flex h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: withAlpha(theme.accent, 0.15, theme.surface) }}>
                  <svg className="h-7 w-7" style={{ color: theme.accent }} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 9V7a5 5 0 00-10 0v2M5 9h14l1 12H4L5 9z" />
                  </svg>
                </span>
              </div>
              <p className="mt-4 max-w-[460px]" style={{ ...TYPE.body, fontFamily: generalFont, color: theme.text }}>
                {isTagalog
                  ? "Ilagay ang bayad sa machine. Awtomatikong magpapatuloy kapag kumpleto na."
                  : "Insert cash into the acceptor. The session starts automatically once the full amount is received."}
              </p>

              {acceptorActive ? (
                <div className="mt-4 w-full" style={{ maxWidth: 380 }}>
                  <div className="flex items-baseline justify-between" style={{ fontFamily: generalFont }}>
                    <span style={{ ...TYPE.caption, color: theme.muted, textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 600 }}>
                      {isTagalog ? "Naipasok" : "Inserted"}
                    </span>
                    <span role="status" aria-live="polite" style={{ ...TYPE.title, color: theme.text, fontVariantNumeric: "tabular-nums" }}>
                      {fmt(cashCredit)}
                    </span>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: theme.line }}>
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{ width: `${Math.min(100, price > 0 ? (cashCredit / price) * 100 : 0)}%`, backgroundColor: theme.accent }}
                    />
                  </div>
                  <p className="mt-2 text-sm font-medium" style={{ color: theme.muted, fontFamily: generalFont }}>
                    {cashCredit >= price
                      ? (isTagalog ? "Kumpleto na ang bayad…" : "Paid in full…")
                      : (isTagalog ? `Kulang pa: ${fmt(Math.max(0, price - cashCredit))}` : `${fmt(Math.max(0, price - cashCredit))} to go`)}
                  </p>
                  <p className="mt-1 text-xs" style={{ color: theme.muted, fontFamily: generalFont }}>
                    {isTagalog ? "Walang sukli ang machine." : "The machine does not give change."}
                  </p>
                  {paymentStuck && (
                    <div role="alert" className="mt-4 rounded-xl px-4 py-3 text-left" style={{ border: `1px solid ${theme.line}`, fontFamily: generalFont }}>
                      <p style={{ ...TYPE.body, color: theme.text, fontWeight: 600 }}>
                        {isTagalog ? "May problema ba sa machine?" : "Trouble with the machine?"}
                      </p>
                      <p className="mt-1 text-sm" style={{ color: theme.muted }}>
                        {isTagalog
                          ? `Nasa machine na ang ${fmt(cashCredit)} mo at naabisuhan na ang may-ari ng booth.`
                          : `Your ${fmt(cashCredit)} is recorded and the booth owner has been told.`}
                        {supportContact ? (isTagalog ? ` Maaari ring mag-email sa ${supportContact}.` : ` You can also email ${supportContact}.`) : ""}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <p role="status" className="mt-2 text-sm font-medium" style={{ color: theme.muted, fontFamily: generalFont }}>
                  {isTagalog ? "Naghihintay ng bayad…" : "Waiting for payment…"}
                </p>
              )}

            </div>
          )}
            </>
          )}
        </div>

        {/* Other notices (timeout, skipping, recorded). The QR status above
            already says "confirmed", so that one is not repeated here. */}
        {message && !paymentConfirmed && (
          <div
            role="status"
            className="mt-5 text-center"
            style={{ ...TYPE.body, color: theme.muted, fontFamily: generalFont }}
          >
            {message}
          </div>
        )}
      </div>
    );
  };

  const resetMessages = () => {
    setMessage(null);
    setDiscountMessage(null);
  };

  /* --------------------------------- Render --------------------------------- */
  if (isUnsupported) {
    return (
      <div className="w-full h-screen flex flex-col items-center justify-center text-center gap-6" style={{ backgroundColor: bgColor }}>
        <p style={{ fontFamily: headerFont, color: headerFontColor, fontSize: 'clamp(22px, 3vw, 56px)', fontWeight: 'bold' }}>Display Not Supported</p>
        <p style={{ fontFamily: generalFont, color: generalFontColor, fontSize: 'clamp(14px, 1.8vw, 34px)' }}>Minimum resolution: 1080 × 1920 (Full HD portrait)</p>
      </div>
    );
  }

  return (
    <motion.div
      {...SCREEN_MOTION}
      className="relative w-full h-screen overflow-hidden flex flex-col"
      style={{ backgroundColor: bgColor }}
    >

      {/* Top bar: logo + timer, the same on every booth screen */}
      <BoothTopBar theme={theme} logoSrc={logoUrl} name={boothName} showLogo={logoOnEveryScreen(event)}>
        {paymentEnabled && <BoothTimer theme={theme} seconds={timeLeft} />}
      </BoothTopBar>

      {/* Title + amount due */}
      <div className="shrink-0 relative z-10 flex flex-wrap items-end justify-between" style={{ gap: 16, padding: "0 clamp(16px, 3vw, 48px)" }}>
        <div className="min-w-0">
          <h1 style={{ ...TYPE.display, fontFamily: headerFont, color: headerFontColor }}>
            {t.titleChoose} {isTagalog ? "iyong" : "your"} <span className="italic">{t.titlePaymentOption}</span>
          </h1>
          <p style={{ ...TYPE.body, fontFamily: generalFont, color: theme.muted, marginTop: 8 }}>
            {t.hintProceed}
          </p>
        </div>
      </div>

      {/* Row 2: Payment panel centered */}
      {/* Anchored under the title, not centred: switching methods changes the
          card's height, and centring made the tabs jump under the guest's finger
          (and clipped the top of a tall card on short screens). */}
      <div
        className="flex-1 min-h-0 flex items-start justify-center overflow-y-auto relative z-10"
        style={{ paddingTop: "clamp(16px, 4vh, 56px)", paddingBottom: "clamp(16px, 3vh, 40px)" }}
      >
        {setupFault ? (
          <div role="alert" className="max-w-md text-center" style={{ ...panelStyle(theme), padding: 32, fontFamily: generalFont }}>
            <p style={{ ...TYPE.title, fontFamily: headerFont, color: headerFontColor }}>
              {isTagalog ? "Hindi pa handa ang bayad" : "Payment isn't set up correctly"}
            </p>
            <p className="mt-2 text-sm" style={{ color: theme.text }}>
              {isTagalog ? "Pakitawag ang staff ng booth para matulungan ka." : "Please ask the booth staff for help."}
            </p>
            <p className="mt-3 text-xs" style={{ color: theme.muted }}>
              {gatewayLabel} {isTagalog ? "ay hindi tumatanggap ng" : "can't take payments in"} {String(currency).toUpperCase()}.
            </p>
            <div className="mt-6 flex justify-center">
              <BoothButton theme={theme} variant="secondary" onClick={onBack}>{t.backToTemplates}</BoothButton>
            </div>
          </div>
        ) : noProviders ? (
          <div className="text-center text-sm" style={{ color: theme.muted, fontFamily: generalFont }}>
            {isTagalog ? "Walang naka-enable na payment provider." : "No payment providers are enabled."}
          </div>
        ) : (
          renderUnifiedPaymentPanel()
        )}
      </div>

      <OperatorPinPad
        open={pinPadOpen}
        pinHash={operatorPinHash}
        theme={theme}
        isTagalog={isTagalog}
        title={isTagalog ? "PIN ng operator" : "Operator PIN"}
        onCancel={() => setPinPadOpen(false)}
        onVerified={() => {
          setPinPadOpen(false);
          handleCashProceed();
        }}
      />
    </motion.div>
  );
}
