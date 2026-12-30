// src/services/paymentAlerts.js
//
// A stuck payment: a guest has put money in the bill/coin acceptor but the
// payment hasn't finished (the acceptor may have jammed). The booth records it
// on its own row in `booths` (migration 041: booths.alert), so Remote booths
// shows it with "Mark as paid", and sends a "payment_stuck" webhook so lights
// or a phone alert can call someone. Cleared as soon as the payment ends.

import { supabase } from "./supabase";
import { getRegisteredBoothId } from "./boothRegistry";
import { emitBoothEvent } from "./boothWebhooks";

// No new money for this long while part-paid counts as stuck.
export const STUCK_PAYMENT_MS = 120_000;

let current = null; // the alert this booth has raised, if any

async function writeAlert(alert) {
  const boothId = getRegisteredBoothId();
  if (!boothId) return;
  try {
    await supabase
      .from("booths")
      .update({ alert, alert_at: alert ? new Date().toISOString() : null })
      .eq("id", boothId);
  } catch (err) {
    console.warn("[paymentAlerts] could not update the booth alert:", err?.message);
  }
}

/**
 * scope: "session" | "extra_copies"; amounts in the event currency.
 */
export function reportStuckPayment({ scope, amountDue, inserted, currency }) {
  current = {
    type: "payment_stuck",
    scope,
    amountDue: Number(amountDue) || 0,
    inserted: Number(inserted) || 0,
    currency: currency || "PHP",
    since: new Date().toISOString(),
  };
  writeAlert(current);
  emitBoothEvent("payment_stuck", {
    scope,
    amountDue: current.amountDue,
    inserted: current.inserted,
    currency: current.currency,
  });
}

export function clearPaymentAlert() {
  if (!current) return;
  current = null;
  writeAlert(null);
}

export function getPaymentAlert() {
  return current;
}
