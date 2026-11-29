import { useEffect, useState, useCallback } from "react";
import App from "../App.jsx";
import AuthScreen from "./AuthScreen.jsx";
import PostLoginIntro from "./PostLoginIntro.jsx";

// Gates the whole dashboard behind authentication. Asks the server who is logged
// in (/integrations/odoo/me); if nobody, shows the sign-in screen (or invite
// signup when the URL carries ?invite=TOKEN). App only mounts once authenticated,
// so its data-loading effects never run (and 401) before login.
export default function AuthGate() {
  const [status, setStatus] = useState("loading"); // loading | anon | authed
  const [account, setAccount] = useState(null);
  const [showIntro, setShowIntro] = useState(false);
  const [revealKey, setRevealKey] = useState(0);
  const [inviteToken] = useState(() => {
    try { return new URLSearchParams(window.location.search).get("invite") || ""; } catch { return ""; }
  });
  const [resetToken] = useState(() => {
    try { return new URLSearchParams(window.location.search).get("reset") || ""; } catch { return ""; }
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const r = await fetch("/integrations/odoo/me", { credentials: "include" });
        if (active && r.ok) {
          const d = await r.json();
          if (d.account) { setAccount(d.account); setStatus("authed"); return; }
        }
      } catch {
        /* fall through to unauthenticated */
      }
      if (active) setStatus("anon");
    })();
    return () => { active = false; };
  }, []);

  const handleAuthed = useCallback((acc) => {
    setAccount(acc);
    setStatus("authed");
    setShowIntro(true);
    setRevealKey((k) => k + 1);
    // Strip any invite token from the URL after signup/sign-in.
    if (window.location.search) {
      try { window.history.replaceState({}, "", window.location.pathname); } catch { /* ignore */ }
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try { await fetch("/integrations/odoo/signout", { method: "POST", credentials: "include" }); } catch { /* ignore */ }
    setAccount(null);
    setShowIntro(false);
    setStatus("anon");
  }, []);

  const finishIntro = useCallback(() => setShowIntro(false), []);

  if (status === "loading") {
    return <div className="auth-screen"><div className="auth-card"><div className="auth-body"><p className="auth-muted">Loading…</p></div></div></div>;
  }
  if (status === "anon") {
    return <AuthScreen initialToken={inviteToken} initialResetToken={resetToken} onAuthed={handleAuthed} />;
  }
  return (
    <>
      <App authAccount={account} onLogout={handleLogout} justSignedIn={revealKey > 0} />
      {showIntro && <PostLoginIntro userName={account?.name} onDone={finishIntro} />}
    </>
  );
}
