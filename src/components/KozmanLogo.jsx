import { useEffect, useState } from "react";
import "./KozmanLogo.css";

export default function KozmanLogo({ brandName = "Kozman" }) {
  const [imageFailed, setImageFailed] = useState(false);
  const isKozman = /^kozman(?:\s*&\s*co\.?)?$/i.test(String(brandName || "").trim());
  useEffect(() => setImageFailed(false), [brandName]);

  if (!isKozman) {
    return <div className="kozmanLogo kozmanLogo--wordmark" aria-label={`${brandName} dashboard`}><strong>{brandName}</strong><span>Executive workspace</span></div>;
  }

  if (imageFailed) {
    return <div className="kozmanLogo kozmanLogo--wordmark kozmanLogo--fallback" role="img" aria-label="Kozman & Co — Est. 1970"><strong>Kozman &amp; Co.</strong><span>Est. 1970</span></div>;
  }

  const logoUrl = `${import.meta.env.BASE_URL}kozman-logo.png`;
  return (
    <div className="kozmanLogo" data-kozman-logo="image">
      <img src={logoUrl} alt="Kozman & Co — Est. 1970" className="kozmanLogo__image" onError={() => setImageFailed(true)} />
    </div>
  );
}
