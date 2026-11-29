import { useEffect, useState } from "react";
import { passwordRuleError, PASSWORD_RULE_HINT } from "../../shared/password-rule.mjs";

// Mandatory sign-in / invite-signup screen shown before the dashboard loads.
// Reuses the existing `.auth-*` styles already in styles.css.
export default function AuthScreen({ initialToken = "", initialResetToken = "", onAuthed }) {
  const [view, setView] = useState(initialResetToken ? "reset" : (initialToken ? "signup" : "signin"));
  const [token] = useState(initialToken);
  const [resetToken] = useState(initialResetToken);
  const [resetValid, setResetValid] = useState(initialResetToken ? null : false);

  // sign-in state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");

  // invite / signup state
  const [invite, setInvite] = useState(null); // { name, email, role } | { error }
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [resetPw, setResetPw] = useState("");
  const [resetPw2, setResetPw2] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`/integrations/odoo/invites/${encodeURIComponent(token)}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (active) setInvite(d.invite ? d.invite : { error: d.error || "This invitation is invalid or has already been used." }); })
      .catch(() => { if (active) setInvite({ error: "Could not load this invitation." }); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!resetToken) return;
    let active = true;
    try { window.history.replaceState({}, "", window.location.pathname); } catch { /* keep the token only in memory */ }
    fetch(`/integrations/odoo/password-reset/${encodeURIComponent(resetToken)}`, { credentials: "include", referrerPolicy: "no-referrer" })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => { if (active) { setResetValid(ok && d.valid === true); if (!ok) setError("This password reset link is invalid or expired."); } })
      .catch(() => { if (active) { setResetValid(false); setError("This password reset link is invalid or expired."); } });
    return () => { active = false; };
  }, [resetToken]);

  async function doSignin(e) {
    e?.preventDefault();
    setError(""); setBusy(true);
    try {
      const r = await fetch("/integrations/odoo/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: email.trim(), password })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.error || "Sign in failed."); setBusy(false); return; }
      onAuthed(d.account);
    } catch {
      setError("Could not reach the server. Please try again."); setBusy(false);
    }
  }

  async function requestReset(e) {
    e?.preventDefault(); setError(""); setBusy(true);
    try {
      await fetch("/integrations/odoo/password-reset/request", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ email: forgotEmail.trim() }) });
      setError("If an account matches that email, a password reset link has been sent.");
    } catch { setError("If an account matches that email, a password reset link has been sent."); }
    setBusy(false);
  }

  async function completeReset(e) {
    e?.preventDefault(); setError("");
    const ruleError = passwordRuleError(resetPw, resetPw2);
    if (ruleError) { setError(ruleError); return; }
    setBusy(true);
    try {
      const r = await fetch("/integrations/odoo/password-reset/complete", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", referrerPolicy: "no-referrer", body: JSON.stringify({ token: resetToken, password: resetPw, confirmation: resetPw2 }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.error || "This password reset link is invalid or expired."); setBusy(false); return; }
      setError("Password reset complete. You can now sign in."); setView("signin"); setResetPw(""); setResetPw2(""); setEmail("");
    } catch { setError("Could not reach the server. Please try again."); }
    setBusy(false);
  }

  async function doSignup(e) {
    e?.preventDefault();
    setError("");
    // 1811 / 1853: the same rule the server applies (shared/password-rule.mjs), and the confirmation is SENT, so the
    // server checks the match itself instead of trusting this form.
    const ruleError = passwordRuleError(pw, pw2);
    if (ruleError) { setError(ruleError); return; }
    setBusy(true);
    try {
      const r = await fetch(`/integrations/odoo/invites/${encodeURIComponent(token)}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password: pw, confirmation: pw2 })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.error || "Could not create your account."); setBusy(false); return; }
      // Auto sign-in with the just-created credentials.
      const sr = await fetch("/integrations/odoo/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: invite.email, password: pw })
      });
      const sd = await sr.json().catch(() => ({}));
      if (!sr.ok) { setError("Account created — please sign in."); setView("signin"); setEmail(invite.email); setBusy(false); return; }
      onAuthed(sd.account);
    } catch {
      setError("Could not reach the server. Please try again."); setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="auth-logo">KOZMAN <b>&amp; Co.</b></span>
          <span className="auth-sub">Audit &amp; Advisory</span>
        </div>

        {view === "reset" ? (
          <form className="auth-body" onSubmit={completeReset}>
            <p className="eyebrow">Password reset</p><h2>Choose a new password</h2>
            {resetValid === null ? <p className="auth-muted">Checking this reset link…</p> : resetValid === false ? <p className="auth-error">{error || "This password reset link is invalid or expired."}</p> : <>
              <p className="auth-muted">Use a strong password with at least 12 characters, upper- and lower-case letters, a number, and a symbol.</p>
              <label className="auth-field">New password<input type="password" autoComplete="new-password" value={resetPw} onChange={(e) => setResetPw(e.target.value)} autoFocus /></label>
              <label className="auth-field">Confirm password<input type="password" autoComplete="new-password" value={resetPw2} onChange={(e) => setResetPw2(e.target.value)} /></label>
              {error && <p className="auth-error">{error}</p>}
              <button type="submit" className="primary-action auth-submit" disabled={busy}>{busy ? "Saving…" : "Reset password"}</button>
            </>}
          </form>
        ) : view === "signup" ? (
          invite && invite.error ? (
            <div className="auth-body">
              <h2>Invitation problem</h2>
              <p className="auth-error">{invite.error}</p>
              <button type="button" className="primary-action auth-submit" onClick={() => { setError(""); setView("signin"); }}>Go to sign in</button>
            </div>
          ) : !invite ? (
            <div className="auth-body"><p className="auth-muted">Loading your invitation…</p></div>
          ) : (
            <form className="auth-body" onSubmit={doSignup}>
              <p className="eyebrow">Welcome aboard</p>
              <h2>Set up your account</h2>
              <p className="auth-muted">You were invited by your team. Confirm your details and choose a password.</p>
              <div className="auth-prefill">
                <div><span>Name</span><strong>{invite.name}</strong></div>
                <div><span>Email</span><strong>{invite.email}</strong></div>
                <div><span>Role</span><strong>{invite.role}</strong></div>
              </div>
              <label className="auth-field">Password<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={PASSWORD_RULE_HINT} /></label>
              <label className="auth-field">Confirm password<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Re-enter password" /></label>
              {error && <p className="auth-error">{error}</p>}
              <button type="submit" className="primary-action auth-submit" disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
            </form>
          )
        ) : view === "forgot" ? (
          <form className="auth-body" onSubmit={requestReset}>
            <p className="eyebrow">Password help</p><h2>Reset your password</h2>
            <p className="auth-muted">Enter your email and, if an account matches, we’ll send a reset link.</p>
            <label className="auth-field">Email<input type="email" autoComplete="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} autoFocus /></label>
            {error && <p className="auth-muted">{error}</p>}
            <button type="submit" className="primary-action auth-submit" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
            <button type="button" className="link-btn" onClick={() => { setError(""); setView("signin"); }}>Back to sign in</button>
          </form>
        ) : (
          <form className="auth-body" onSubmit={doSignin}>
            <p className="eyebrow">Sign in</p>
            <h2>Welcome back</h2>
            <p className="auth-muted">Sign in with your work email and password.</p>
            <label className="auth-field">Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@faroukkozman.net" autoFocus /></label>
            <label className="auth-field">Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" /></label>
            {error && <p className="auth-error">{error}</p>}
            <button type="submit" className="primary-action auth-submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
            <button type="button" className="link-btn" onClick={() => { setError(""); setView("forgot"); }}>Forgot password?</button>
            <p className="auth-muted" style={{ marginTop: 14, fontSize: 12 }}>Access is by invitation. Contact your administrator if you need an account.</p>
          </form>
        )}
      </div>
    </div>
  );
}
