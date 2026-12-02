import { useEffect, useState } from "react";
import { COOKIE_CONSENT_EVENT, cookieConsentGiven, setCookieConsent, type CookieConsent } from "./cookies";
import { applyAnalyticsConsent, captureEvent } from "./telemetry";
import "./cookie-banner.css";

const DEFAULT_COOKIE_POLICY_HREF = "https://generaltranslation.com/legal/cookie-policy";

export function CookieSettingsDialog({
  onClose,
  cookiePolicyHref = DEFAULT_COOKIE_POLICY_HREF,
}: {
  onClose: () => void;
  cookiePolicyHref?: string;
}) {
  const [consentValue, setConsentValue] = useState<CookieConsent | undefined>(undefined);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [essentialOpen, setEssentialOpen] = useState(false);

  useEffect(() => {
    setConsentValue(cookieConsentGiven());
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSave = () => {
    const resolved: CookieConsent = consentValue ?? "no";
    if (resolved !== cookieConsentGiven()) {
      captureEvent("cookie_consent_selected", {
        consent: resolved,
        source: "settings_dialog",
      });
    }
    setCookieConsent(resolved);
    applyAnalyticsConsent(resolved);
    onClose();
  };

  return (
    <div
      className="cookie-dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="fink-cookie-settings-title"
        aria-describedby="fink-cookie-settings-description"
        className="cookie-dialog"
      >
        <h2 id="fink-cookie-settings-title">Cookie Settings</h2>
        <p id="fink-cookie-settings-description" className="cookie-dialog-description">
          We use cookies to improve your browsing experience and to understand how you use our website. See our{" "}
          <a href={cookiePolicyHref} target="_blank" rel="noreferrer" onClick={onClose}>
            Cookie Policy
          </a>{" "}
          for more information.
        </p>

        <div className="cookie-dialog-sections">
          <div>
            <div className="cookie-section-row">
              <button
                type="button"
                className="cookie-collapse-trigger"
                aria-expanded={trackingOpen}
                onClick={() => setTrackingOpen((open) => !open)}
              >
                <span>Analytics Cookies</span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={`cookie-collapse-chevron${trackingOpen ? " open" : ""}`}
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                role="switch"
                className="cookie-switch"
                aria-checked={consentValue === "yes"}
                aria-label="Toggle analytics cookies"
                onClick={() => setConsentValue((prev) => (prev === "yes" ? "no" : "yes"))}
              >
                <span className="cookie-switch-thumb" />
              </button>
            </div>
            {trackingOpen && (
              <p className="cookie-section-body">
                These cookies help us understand how you use our website. We use this data to improve our services and enhance your experience.
              </p>
            )}
          </div>

          <div>
            <div className="cookie-section-row">
              <button
                type="button"
                className="cookie-collapse-trigger"
                aria-expanded={essentialOpen}
                onClick={() => setEssentialOpen((open) => !open)}
              >
                <span>Essential Cookies</span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={`cookie-collapse-chevron${essentialOpen ? " open" : ""}`}
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                role="switch"
                className="cookie-switch"
                aria-checked={true}
                disabled={true}
                aria-label="Essential cookies always enabled"
              >
                <span className="cookie-switch-thumb" />
              </button>
            </div>
            {essentialOpen && (
              <p className="cookie-section-body">
                These cookies are necessary for the website to function properly. They enable core functionality such as GitHub sign-in sessions and preferences. These cookies cannot be disabled.
              </p>
            )}
          </div>
        </div>

        <div className="cookie-dialog-footer">
          <button type="button" className="cookie-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="cookie-btn cookie-btn-primary" onClick={handleSave}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

export function CookieBanner() {
  const [mounted, setMounted] = useState(false);
  const [consentGiven, setConsentGiven] = useState<CookieConsent | "undecided">("undecided");
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    const existing = cookieConsentGiven() ?? "undecided";
    setConsentGiven(existing);
    setMounted(true);
    if (existing === "undecided") {
      captureEvent("cookie_banner_shown");
    }

    const onConsentChange = (event: Event) => {
      const detail = (event as CustomEvent<CookieConsent>).detail;
      if (detail === "yes" || detail === "no") setConsentGiven(detail);
    };
    window.addEventListener(COOKIE_CONSENT_EVENT, onConsentChange);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, onConsentChange);
  }, []);

  const handleAccept = () => {
    captureEvent("cookie_consent_selected", { consent: "yes", source: "banner" });
    setCookieConsent("yes");
    setConsentGiven("yes");
    applyAnalyticsConsent("yes");
  };

  const handleDecline = () => {
    captureEvent("cookie_consent_selected", { consent: "no", source: "banner" });
    setCookieConsent("no");
    setConsentGiven("no");
    applyAnalyticsConsent("no");
  };

  if (!mounted || consentGiven !== "undecided") return null;

  return (
    <>
      {!showSettings && (
        <div role="region" aria-label="Cookie consent" className="cookie-banner">
          <div className="cookie-banner-title">We value your privacy</div>
          <p className="cookie-banner-text">
            Fink uses analytics cookies to understand how you use our site. Please accept cookies to help us improve your experience.
          </p>
          <div className="cookie-banner-actions">
            <div className="cookie-banner-primary-group">
              <button type="button" className="cookie-btn cookie-btn-primary" onClick={handleAccept}>
                Accept
              </button>
              <button type="button" className="cookie-btn" onClick={handleDecline}>
                Reject all
              </button>
            </div>
            <button type="button" className="cookie-btn" onClick={() => setShowSettings(true)}>
              Customize
            </button>
          </div>
        </div>
      )}
      {showSettings && (
        <CookieSettingsDialog
          onClose={() => {
            setShowSettings(false);
            setConsentGiven(cookieConsentGiven() ?? "undecided");
          }}
        />
      )}
    </>
  );
}
