
import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useLayout } from "../utils/useLayout";
import {
  boothTheme, BoothTopBar, BoothTimer, BoothButton, BoothSpinner,
  TYPE, SCREEN_MOTION, panelStyle, withAlpha, logoOnEveryScreen,
} from "../components/booth/boothUi";
import { normalizeToFileUrl } from "../utils/mediaUrl";
import OperatorPinPad from "../components/booth/OperatorPinPad";
import { getOperatorPinHash } from "../utils/operatorPin";
import { gatewaySupportsCurrency } from "../lib/gatewayCurrencies";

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

  const nextPayment = () => {
    if (!paymentSlides.length) return;
    setPaymentIndex((prev) => (prev + 1) % paymentSlides.length);
    setMessage(null);
  };

  const prevPayment = () => {
    if (!paymentSlides.length) return;
    setPaymentIndex((prev) => (prev - 1 + paymentSlides.length) % paymentSlides.length);
    setMessage(null);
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

  // Timer: only when payment is enabled (business mode)
  useEffect(() => {
    if (!paymentEnabled) return;
    if (timeLeft <= 0) {
      onTimeout();
      return;
    }
    const interval = setInterval(() => setTimeLeft((prev) => prev - 1), 1000);
    return () => clearInterval(interval);
  }, [timeLeft, paymentEnabled]);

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

  const handleCashProceed = async () => {
    setProcessing(true);
    setMessage(t.processingCash);

    const paymentRecord = { method: "cash", ...basePaymentRecord };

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
    return (
      <div className="w-full max-w-[980px] mx-auto px-6 md:px-10 relative z-10">
        <div
          className="w-full px-4 py-4 touch-pan-y"
          onTouchStart={onTouchStartCarousel}
          onTouchEnd={onTouchEndCarousel}
        >
          <div className="flex flex-col items-center text-center">

            <div className="w-full max-w-[650px] min-h-[470px] flex items-start justify-center" style={panelStyle(theme)}>

              {/* ── Gateway QR slide ── */}
              {activePayment === "gateway-qr" && (
                <div className="w-full m-4 flex flex-col items-center text-center">
                  <h3
                    style={{ ...TYPE.title, fontFamily: headerFont, color: headerFontColor }}
                  >
                    {isTagalog ? `Bayad gamit ang ${gatewayLabel}` : `Pay using ${gatewayLabel}`}
                  </h3>

                  <p
                    className="mt-3 max-w-[520px]"
                    style={{ fontFamily: generalFont, color: generalFontColor, fontSize: "clamp(12px, 1.6vh, 18px)" }}
                  >
                    {isTagalog
                      ? "I-scan ang QR code gamit ang iyong phone para kumpletuhin ang bayad. Awtomatikong magsisimula ang session."
                      : `Scan the QR code with your phone to complete payment. Your session starts automatically once confirmed.`}
                  </p>

                  <div
                    className="mt-6 rounded-[18px] shadow-inner flex items-center justify-center"
                    style={{ width: "clamp(160px, 22vh, 280px)", height: "clamp(160px, 22vh, 280px)", backgroundColor: "#ffffff", border: "1px solid rgba(0,0,0,0.08)" }}
                  >
                    {paymentConfirmed ? (
                      <div className="flex flex-col items-center gap-2">
                        <svg style={{ width: "clamp(36px, 5vh, 56px)", height: "clamp(36px, 5vh, 56px)" }} className="text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                        <span className="text-green-600 font-bold" style={{ fontSize: "clamp(12px, 1.6vh, 18px)" }}>{isTagalog ? "Natanggap!" : "Confirmed!"}</span>
                      </div>
                    ) : qrLoading ? (
                      <div className="flex flex-col items-center gap-3">
                        <BoothSpinner theme={theme} size={40} />
                        <span className="text-gray-400 text-sm">{isTagalog ? "Ginagawa ang QR..." : "Generating QR..."}</span>
                      </div>
                    ) : qrError ? (
                      <div className="flex flex-col items-center gap-2 px-4">
                        <span className="text-red-500 text-sm font-medium">{qrError}</span>
                        <button
                          type="button"
                          onClick={() => { activeQrProvider.current = null; setQrError(null); }}
                          className="text-xs underline"
                          style={{ color: theme.accent }}
                        >
                          {isTagalog ? "Subukang muli" : "Try again"}
                        </button>
                      </div>
                    ) : qrDataUrl ? (
                      <img src={qrDataUrl} alt="Payment QR" style={{ width: "clamp(140px, 20vh, 260px)", height: "clamp(140px, 20vh, 260px)" }} />
                    ) : (
                      <span className="text-gray-400 text-sm">Initializing...</span>
                    )}
                  </div>

                  {!paymentConfirmed && qrDataUrl && qrSourceId && (
                    <div className="mt-4 flex items-center gap-2 text-sm" style={{ fontFamily: generalFont, color: theme.muted }}>
                      <BoothSpinner theme={theme} size={12} />
                      {isTagalog ? "Naghihintay ng bayad..." : "Waiting for payment..."}
                    </div>
                  )}

                  {/* The one place the amount is shown for QR payment. */}
                  <div className="mt-5 flex flex-col items-center" style={{ gap: 2 }}>
                    <span style={{ ...TYPE.caption, fontFamily: generalFont, color: theme.muted, textTransform: "uppercase", letterSpacing: "0.08em" }}>
                      {t.amountDueLabel}
                    </span>
                    <span style={{ ...TYPE.title, fontFamily: generalFont, color: theme.text, fontVariantNumeric: "tabular-nums" }}>
                      {fmt(price)}
                    </span>
                  </div>
                </div>
              )}

              {activePayment === "cash" && cashMode === "manual" && (
                <div className="w-full m-4 flex flex-col items-center text-center">
                  <h3
                    style={{ ...TYPE.title, fontFamily: headerFont, color: headerFontColor }}
                  >
                    {isTagalog ? "Cash Payment" : "Cash Payment"}
                  </h3>

                  <p
                    className="mt-3 max-w-[520px]"
                    style={{ ...TYPE.body, fontFamily: generalFont, color: theme.muted }}
                  >
                    {isTagalog
                      ? "Tanggapin ang cash at kumpirmahin lamang kapag kumpleto na ang bayad."
                      : "Accept cash and confirm only after the full amount is received."}
                  </p>

                  <div className="mt-6 grid grid-cols-1 gap-4 w-full max-w-[420px]">
                    <div className="text-center">
                      <div className="text-base mb-1" style={{ color: theme.muted }}>
                        {isTagalog ? "To Pay" : "To Pay"}
                      </div>
                      <div
                        style={{ ...TYPE.display, fontFamily: generalFont, color: theme.text }}
                      >
                        {fmt(price)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 text-sm md:text-base" style={{ color: theme.muted, fontFamily: generalFont }}>
                    {t.attendantConfirm}
                  </div>

                  <BoothButton
                    theme={theme}
                    size="lg"
                    onClick={() => setPinPadOpen(true)}
                    loading={processing}
                    style={{ marginTop: 24 }}
                  >
                    {processing ? t.processing : t.externalConfirm}
                  </BoothButton>
                </div>
              )}

              {activePayment === "cash" && cashMode === "hardware" && (
                <div className="w-full m-4 flex flex-col items-center text-center">
                  <h3
                    style={{ ...TYPE.title, fontFamily: headerFont, color: headerFontColor }}
                  >
                    {isTagalog ? "Cash Payment" : "Cash Payment"}
                  </h3>

                  <p
                    className="mt-3 max-w-[520px]"
                    style={{ ...TYPE.body, fontFamily: generalFont, color: theme.muted }}
                  >
                    {isTagalog
                      ? "Ilagay ang bayad sa machine. Awtomatikong magpapatuloy kapag kumpleto na."
                      : "Insert cash into the acceptor. The session starts automatically once the full amount is received."}
                  </p>

                  {/* Pulsing waiting indicator */}
                  <div className="mt-8 flex flex-col items-center gap-3">
                    <div className="relative flex h-20 w-20 items-center justify-center">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-30" style={{ backgroundColor: theme.accent }} />
                      <span className="relative inline-flex h-14 w-14 items-center justify-center rounded-full" style={{ backgroundColor: withAlpha(theme.accent, 0.15, theme.surface) }}>
                        <svg className="h-7 w-7" style={{ color: theme.accent }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                            d="M17 9V7a5 5 0 00-10 0v2M5 9h14l1 12H4L5 9z" />
                        </svg>
                      </span>
                    </div>
                    <p className="text-sm font-medium" style={{ color: theme.muted }}>
                      {isTagalog ? "Naghihintay ng bayad…" : "Waiting for payment…"}
                    </p>
                    <div className="mt-1" style={{ ...TYPE.title, fontFamily: generalFont, color: theme.text }}>
                      {fmt(price)}
                    </div>
                  </div>

                  {/* Operator override — use if hardware glitches */}
                  <button
                    type="button"
                    onClick={() => setPinPadOpen(true)}
                    disabled={processing}
                    className="mt-10 text-xs underline opacity-50 disabled:opacity-30"
                    style={{ color: theme.muted, fontFamily: generalFont }}
                  >
                    {isTagalog ? "Override (operator)" : "Override (operator only)"}
                  </button>
                </div>
              )}

            </div>

            {paymentSlides.length > 1 && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <BoothButton theme={theme} variant="secondary" onClick={prevPayment} aria-label="Previous payment option" style={{ width: 44, height: 44, padding: 0 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
                </BoothButton>

                <div className="flex items-center gap-2">
                  {paymentSlides.map((item, i) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => goToPayment(i)}
                      className={`transition-all duration-300 rounded-full ${paymentIndex === i ? "w-8 h-2.5" : "w-2.5 h-2.5"
                        }`}
                      style={{
                        backgroundColor:
                          paymentIndex === i ? buttonBgColor : theme.line,
                      }}
                    />
                  ))}
                </div>

                <BoothButton theme={theme} variant="secondary" onClick={nextPayment} aria-label="Next payment option" style={{ width: 44, height: 44, padding: 0 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </BoothButton>
              </div>
            )}

            {message && (
              <div
                className="mt-6 text-center text-sm md:text-base"
                style={{ color: generalFontColor, fontFamily: generalFont }}
              >
                {message}
              </div>
            )}
          </div>
        </div>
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
      <div className="flex-1 min-h-0 flex items-center justify-center overflow-y-auto relative z-10" style={{ marginTop: '1vh' }}>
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
