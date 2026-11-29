// UID 1738 — production-build render fixture.
//
// Renders the REAL KozmanLogo component (not a copy) under the brand strings production actually
// supplies, so the failing state can be observed in a built artifact rather than argued from source.
//
// companyBrand() returns the raw Odoo company name unless it matches /benchmark/i, so "KOZMAN & CO"
// is what the sidebar receives in production. In dev no company data loads and companyBrand(undefined)
// returns the literal "Kozman" fallback -- the exact string the old check required, which is why the
// broken branch looks healthy to anyone who only runs it locally.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import KozmanLogo from "../../src/components/KozmanLogo.jsx";

const CASES = [
  { id: "prod-upper", brand: "KOZMAN & CO", expect: "image", why: "the real Odoo company name in production" },
  { id: "prod-dotted", brand: "Kozman & Co.", expect: "image", why: "the same name as commonly stored" },
  { id: "dev-fallback", brand: "Kozman", expect: "image", why: "companyBrand(undefined) fallback -- what dev sees" },
  { id: "other-brand", brand: "Benchmark", expect: "wordmark", why: "a genuinely different brand keeps the wordmark" },
];

createRoot(document.getElementById("root")).render(
  <StrictMode>
    {CASES.map((c) => (
      <div key={c.id} data-case={c.id} data-brand={c.brand} data-expect={c.expect} style={{ padding: 12 }}>
        <KozmanLogo brandName={c.brand} />
      </div>
    ))}
  </StrictMode>
);
