// Which currencies each booth payment gateway can charge in. The dashboard,
// the booth's payment screen and the extra-copies popup all read this one
// table, so they can no longer disagree about whether a guest can pay.
//
// Xendit is listed as PHP only: Xendit accounts start on PHP and need
// Xendit's approval for anything else, so offering other currencies would
// let an operator set up a booth that fails at the first guest.
export const GATEWAY_SUPPORTED_CURRENCIES = {
  paymongo: ["PHP"],
  xendit:   ["PHP"],
  stripe:   ["USD", "EUR", "GBP", "CHF", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON", "BGN", "TRY", "SGD", "MYR", "THB", "JPY", "KRW", "INR", "HKD", "TWD", "CNY", "AUD", "CAD", "NZD"],
  paypal:   ["USD", "EUR", "GBP", "CHF", "SEK", "NOK", "DKK", "PLN", "HUF", "CZK", "MYR", "PHP", "SGD", "THB", "TWD", "JPY", "AUD", "CAD", "NZD", "HKD"],
};

export const GATEWAY_NAMES = {
  paymongo: "PayMongo",
  xendit: "Xendit",
  stripe: "Stripe",
  paypal: "PayPal",
};

// Every currency an event can price in, grouped for the picker.
export const CURRENCY_GROUPS = [
  ["Southeast Asia", [["PHP", "Philippine Peso"], ["SGD", "Singapore Dollar"], ["MYR", "Malaysian Ringgit"], ["THB", "Thai Baht"], ["IDR", "Indonesian Rupiah"]]],
  ["East Asia", [["JPY", "Japanese Yen"], ["KRW", "South Korean Won"], ["HKD", "Hong Kong Dollar"], ["TWD", "New Taiwan Dollar"], ["CNY", "Chinese Yuan"]]],
  ["South Asia", [["INR", "Indian Rupee"]]],
  ["Americas", [["USD", "US Dollar"], ["CAD", "Canadian Dollar"]]],
  ["Europe", [["EUR", "Euro"], ["GBP", "British Pound"], ["CHF", "Swiss Franc"], ["SEK", "Swedish Krona"], ["NOK", "Norwegian Krone"], ["DKK", "Danish Krone"], ["PLN", "Polish Zloty"], ["CZK", "Czech Koruna"], ["HUF", "Hungarian Forint"], ["RON", "Romanian Leu"], ["BGN", "Bulgarian Lev"], ["TRY", "Turkish Lira"]]],
  ["Oceania", [["AUD", "Australian Dollar"], ["NZD", "New Zealand Dollar"]]],
];

export const gatewayName = (gateway) => GATEWAY_NAMES[gateway] || gateway || "";

// No gateway (cash only) or a gateway this table doesn't know: no restriction.
export function gatewaySupportsCurrency(gateway, currency) {
  if (!gateway) return true;
  const supported = GATEWAY_SUPPORTED_CURRENCIES[gateway];
  if (!supported) return true;
  return supported.includes(String(currency || "").toUpperCase());
}

// Gateways that can charge in this currency, by display name.
export const gatewaysForCurrency = (currency) =>
  Object.keys(GATEWAY_SUPPORTED_CURRENCIES)
    .filter((g) => gatewaySupportsCurrency(g, currency))
    .map(gatewayName);

/* Why an event cannot take gateway payments as set up, or null when it can.
   Only a paid business event with a gateway chosen can be broken this way. */
export function paymentSetupProblem({ appMode, paymentEnabled, gateway, currency, cash }) {
  if ((appMode ?? "business") !== "business") return null;
  if (paymentEnabled === false) return null;
  // Business with payment on but no way to pay: the payment screen would skip
  // itself and every session would be free. Cash alone (manual or a bill
  // acceptor) is a complete setup; no gateway is needed for it.
  if (!gateway && cash === false) {
    return {
      gateway: null,
      currency: String(currency || "PHP").toUpperCase(),
      message: "This event charges guests but has no way to take payment. Turn on Cash in Events → Session → Payment, or connect a QR gateway in Account → Business.",
    };
  }
  if (!gateway) return null;
  const cur = String(currency || "PHP").toUpperCase();
  if (gatewaySupportsCurrency(gateway, cur)) return null;
  const alternatives = gatewaysForCurrency(cur);
  return {
    gateway,
    currency: cur,
    message:
      `${gatewayName(gateway)} can't take payments in ${cur}. ` +
      (alternatives.length
        ? `Choose ${alternatives.join(" or ")} in Account → Business, or change the event currency in Events → Session → Pricing.`
        : `No gateway takes ${cur}; change the event currency in Events → Session → Pricing.`),
  };
}

// The same check for a stored event, reading its own saved settings.
export function eventPaymentProblem(ev) {
  const s = ev?.settings ?? {};
  return paymentSetupProblem({
    appMode: s.appMode,
    paymentEnabled: s.business?.paymentEnabled,
    gateway: s.business?.activeProvider,
    currency: s.business?.pricing?.currency,
    cash: !!s.business?.payment?.providers?.cash,
  });
}
