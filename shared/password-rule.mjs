// THE PASSWORD RULE (1811 / 1829 / 1853). One definition, read by the server's one password setter
// (server/account-password.mjs) and by every form that chooses a password (src/components/AuthScreen.jsx and the
// legacy overlay in src/App.jsx), so the form and the server cannot drift apart again: invite completion said
// "at least 6 characters" on both sides while reset completion said 12 with four character classes.
//
// Pure, no crypto: the page imports it too.

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_RULE_MESSAGE = "Password must be at least 12 characters and include upper-case, lower-case, a number, and a symbol.";
export const PASSWORD_MISMATCH_MESSAGE = "Passwords do not match.";
export const PASSWORD_RULE_HINT = "At least 12 characters, with upper- and lower-case letters, a number and a symbol";

// "" when `password` meets the rule and equals `confirmation`; otherwise the message to show. The mismatch is
// named first, as the reset route always has.
export function passwordRuleError(password, confirmation) {
  if (password !== confirmation) return PASSWORD_MISMATCH_MESSAGE;
  const p = String(password);
  if (p.length < PASSWORD_MIN_LENGTH || !/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/[0-9]/.test(p) || !/[^A-Za-z0-9]/.test(p)) {
    return PASSWORD_RULE_MESSAGE;
  }
  return "";
}
