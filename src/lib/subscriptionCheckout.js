// How an operator buys or renews Studio Photuna Pro.
//
// Paddle is the only subscription checkout shown. It runs on
// studiophotuna.com, where Paddle has approved the domain and where the
// paddle-live edge function accepts requests, so the app sends the operator to
// that page in their browser and then watches the licenses row until Paddle's
// webhook activates the plan.
//
// PayMongo and PayPal are kept, not removed: their dialog, discount codes and
// edge functions are still wired in AdminDashboard. Set the switch below to
// true to bring them back as a fallback, mirroring the website's backup-only
// blocks in scripts/build-pages.js.
export const SHOW_BACKUP_SUBSCRIPTION_GATEWAYS = false;

const SITE = "https://www.studiophotuna.com";

// The website's pricing section reads ?billing= to preselect the cycle.
export const paddleCheckoutUrl = (cycle) =>
  `${SITE}/?billing=${cycle === "monthly" ? "monthly" : "yearly"}#pricing`;

// Cancel, change card and download Paddle invoices.
export const PADDLE_CUSTOMER_PORTAL_URL =
  "https://customer-portal.paddle.com/cpl_01mab7ecrhx0wn0n2y5645pc1v";

// Matches the live Paddle prices (pri_… ids in the website's paddle-live
// function) and the website's pricing card.
export const PADDLE_PRICES = {
  currency: "USD",
  symbol: "US$",
  monthly: { display: "US$30 / mo", amount: 30, headline: "US$30", note: "US$30 billed monthly. Renews automatically until you cancel." },
  yearly: {
    display: "US$15.83 / mo", amount: 15.83, headline: "US$15.83",
    annualAmount: 190, annual: "US$190", monthlyEquivalent: "US$15.83/mo",
    note: "US$190 billed yearly. Renews automatically until you cancel.",
  },
};

// What operators who paid through the local gateways were charged. Shown only
// on their own current plan, so the price they see is the one they paid.
export const LEGACY_PHP_PRICES = {
  currency: "PHP",
  symbol: "₱",
  monthly: { display: "₱1,800 / mo", amount: 1800, headline: "₱1,800", note: "Billed monthly. Cancel any time." },
  yearly: {
    display: "₱950 / mo", amount: 950, headline: "₱950",
    annualAmount: 11400, annual: "₱11,400", monthlyEquivalent: "₱950/mo",
    note: "₱11,400 billed yearly — ₱10,200 less than paying month to month.",
  },
};

export const isPaddleLicense = (license) => license?.paymentProvider === "paddle";

export function openInBrowser(url) {
  if (window.system?.openExternal) window.system.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}
