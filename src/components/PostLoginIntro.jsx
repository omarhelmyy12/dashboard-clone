import { useEffect, useState } from "react";

// Subtle, executive post-sign-in reveal (~750ms) so the workspace lands smoothly
// without a loud or drawn-out splash screen. Skips immediately when reduced motion is preferred.
export default function PostLoginIntro({ userName = "", brandName = "Kozman & Co.", onDone }) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced = typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) {
      onDone?.();
      return;
    }
    const exitTimer = window.setTimeout(() => setExiting(true), 620);
    const doneTimer = window.setTimeout(() => onDone?.(), 960);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onDone]);

  const firstName = String(userName || "").trim().split(/\s+/)[0] || "back";

  return (
    <div
      className={`post-login-intro${exiting ? " is-exiting" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={`Welcome back, ${firstName}`}
    >
      <div className="post-login-intro__glow" aria-hidden="true" />
      <div className="post-login-intro__card">
        <div className="post-login-intro__mark" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 28 28" fill="none">
            <path
              d="M6 5v18M6 14l9-9M10.5 14L20 23M22 5v18"
              stroke="url(#kzIntroGold)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <defs>
              <linearGradient id="kzIntroGold" x1="4" y1="4" x2="24" y2="24" gradientUnits="userSpaceOnUse">
                <stop stopColor="#F1CF9D" />
                <stop offset="0.55" stopColor="#D3AD68" />
                <stop offset="1" stopColor="#9A7838" />
              </linearGradient>
            </defs>
          </svg>
        </div>
        <div className="post-login-intro__text">
          <span className="post-login-intro__eyebrow">{brandName}</span>
          <strong className="post-login-intro__title">Welcome back, {firstName}</strong>
        </div>
        <div className="post-login-intro__bar" aria-hidden="true">
          <span />
        </div>
      </div>
    </div>
  );
}
