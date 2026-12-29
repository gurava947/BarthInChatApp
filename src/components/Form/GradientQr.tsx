import { useEffect, useState } from "react";
import { t } from "../../i18n";

/** A QR code painted with the INChat gradient, on a white card so every scanner can read it. */
export function GradientQr({ value, label, name }: { value: string; label: string; name?: string }) {
  const [mask, setMask] = useState("");
  useEffect(() => {
    let active = true;
    void import("qrcode").then(({ default: QRCode }) => QRCode.toDataURL(value, { width: 520, margin: 1, errorCorrectionLevel: "H", color: { dark: "#000000ff", light: "#00000000" } }))
      .then((url) => { if (active) setMask(url); }).catch(() => { if (active) setMask(""); });
    return () => { active = false; };
  }, [value]);
  const initials = (name ?? "").trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
  return <div className="gradient-qr" role="img" aria-label={label}>
    {mask ? <span className="gradient-qr-code" style={{ WebkitMaskImage: `url(${mask})`, maskImage: `url(${mask})` }} /> : <span className="gradient-qr-loading">{t("Preparing QR code…")}</span>}
    {mask && <span className="gradient-qr-badge">{initials || "IN"}</span>}
  </div>;
}
