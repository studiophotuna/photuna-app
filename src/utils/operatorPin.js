// Operator PIN for booth actions a guest must not be able to take, such as
// confirming that cash was received.
//
// Only a salted SHA-256 hash of the PIN is stored in event settings, because
// those settings are synced to the cloud and kept on every booth. A 4-8 digit
// PIN is not strong secret material on its own; the hash keeps it out of plain
// sight, and the pad below slows guessing with a lockout.

const PREFIX = "sha256:v1:";
const SALT = "photuna-operator-pin:v1:";

export const OPERATOR_PIN_MIN_LENGTH = 4;
export const OPERATOR_PIN_MAX_LENGTH = 8;

export function isValidOperatorPin(pin) {
  return /^\d{4,8}$/.test(String(pin ?? ""));
}

export async function hashOperatorPin(pin) {
  if (!isValidOperatorPin(pin)) throw new Error("PIN must be 4 to 8 digits.");
  // `crypto` is the Web Crypto global in the booth window, iPad and Node 18+.
  const subtle = typeof crypto !== "undefined" ? crypto.subtle : undefined;
  if (!subtle) throw new Error("Secure hashing is not available on this device.");
  const data = new TextEncoder().encode(`${SALT}${pin}`);
  const digest = await subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${PREFIX}${hex}`;
}

/** The stored hash for an event's business settings, or "" when none is set. */
export function getOperatorPinHash(business) {
  const hash = business?.payment?.operatorPinHash;
  return typeof hash === "string" && hash.startsWith(PREFIX) ? hash : "";
}

/** Fails closed: no stored hash, a malformed PIN or a hashing error all return false. */
export async function verifyOperatorPin(pin, storedHash) {
  if (!storedHash || !isValidOperatorPin(pin)) return false;
  try {
    return (await hashOperatorPin(pin)) === storedHash;
  } catch {
    return false;
  }
}
