// src/utils/sessionRevenue.js
//
// Money actually taken in one booth session, for Home, Reports, the report
// CSV and event Analytics. Tested by scripts/test-session-revenue.mjs.

export function eventSessionPrice(ev) {
  return ev?.settings?.business?.pricing?.pricePerSession ?? ev?.settings?.price ?? 0;
}

// - Rental sessions: none.
// - Sessions that reached frame and tone carry revenue.totalAmount.
// - A guest who paid and then left (paidUnfinished) paid the session price.
// - Any other session recorded by a current booth (it has appMode) was
//   abandoned before paying: nothing taken. Counting the event price here
//   used to inflate revenue with every walk-away.
// - Very old records (no appMode) fall back to the event price when finished.
export function sessionRevenue(sess, ev) {
  if (sess?.appMode === "rental") return 0;
  if (typeof sess?.revenue?.totalAmount === "number") return sess.revenue.totalAmount;
  const evMode = ev?.settings?.appMode ?? "business";
  if (evMode === "rental") return 0;
  if (sess?.paidUnfinished) return eventSessionPrice(ev);
  if (sess?.appMode) return 0;
  return sess?.completed === false ? 0 : eventSessionPrice(ev);
}
