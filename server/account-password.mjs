// THE ONE PLACE A PASSWORD IS SET (1811 / 1829 / 1853). Invite completion, reset completion and the bootstrap
// Administrator all go through setAccountPassword(), which applies shared/password-rule.mjs before anything is
// hashed. The hashing function is private to this module and refuses a password that fails the rule even when
// called from inside it, so there is no route to a stored hash that skips the rule: server/index.js cannot import
// the hasher, and the hasher would refuse anyway.
//
// The stored shape is unchanged ("<salt hex>:<scrypt-64 hex>"), so every existing hash still verifies.
import crypto from "node:crypto";
import { passwordRuleError } from "../shared/password-rule.mjs";

function hashPassword(password) {
  if (passwordRuleError(password, password)) throw new Error("Refused to hash a password that does not meet the password rule.");
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

// Sets account.passwordHash when `password` meets the rule and equals `confirmation`. Returns "" on success,
// otherwise the rule's message, with the account left untouched.
export function setAccountPassword(account, password, confirmation) {
  const error = passwordRuleError(password, confirmation);
  if (error) return error;
  account.passwordHash = hashPassword(password);
  return "";
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, hash] = stored.split(":");
  const test = crypto.scryptSync(String(password), salt, 64).toString("hex");
  const a = Buffer.from(hash, "hex"); const b = Buffer.from(test, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
