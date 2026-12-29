import crypto from "node:crypto";

// "TOK-" followed by 9 cryptographically random digits
export function generateTokenNumber() {
  return `TOK-${String(crypto.randomInt(0, 1_000_000_000)).padStart(9, "0")}`;
}
