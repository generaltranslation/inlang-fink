import { cookieConsentGiven, setCookieConsent, type CookieConsent } from "./cookies";
import { applyAnalyticsConsent, captureEvent, initTelemetry } from "./telemetry";

const COOKIE_POLICY_HREF = "https://generaltranslation.com/legal/cookie-policy";
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function mountStaticCookieUi() {
  let bannerEl: HTMLDivElement | null = null;
  let dialogBackdropEl: HTMLDivElement | null = null;
  let previouslyFocused: HTMLElement | null = null;

  const removeBanner = () => {
    bannerEl?.remove();
    bannerEl = null;
  };

  const closeDialog = () => {
    dialogBackdropEl?.remove();
    dialogBackdropEl = null;
    window.removeEventListener("keydown", onKeyDown);
    if (previouslyFocused && previouslyFocused.isConnected) {
      previouslyFocused.focus();
    }
    previouslyFocused = null;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key !== "Tab" || !dialogBackdropEl) return;
    const dialog = dialogBackdropEl.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    if (focusables.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey) {
      if (document.activeElement === first || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  };

  const openDialog = (onClosed?: () => void) => {
    if (dialogBackdropEl) return;
    previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let consentValue: CookieConsent | undefined = cookieConsentGiven();

    const backdrop = document.createElement("div");
    backdrop.className = "cookie-dialog-backdrop";
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) {
        closeDialog();
        onClosed?.();
      }
    });

    const dialog = document.createElement("div");
    dialog.className = "cookie-dialog";
    dialog.tabIndex = -1;
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "fink-cookie-settings-title");
    dialog.setAttribute("aria-describedby", "fink-cookie-settings-description");

    dialog.innerHTML = `
      <h2 id="fink-cookie-settings-title">Cookie Settings</h2>
      <p id="fink-cookie-settings-description" class="cookie-dialog-description">
        We use cookies to improve your browsing experience and to understand how you use our website. See our
        <a href="${COOKIE_POLICY_HREF}" target="_blank" rel="noreferrer">Cookie Policy</a> for more information.
      </p>
      <div class="cookie-dialog-sections">
        <div>
          <div class="cookie-section-row">
            <button type="button" class="cookie-collapse-trigger" data-toggle="tracking" aria-expanded="false">
              <span>Analytics Cookies</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="cookie-collapse-chevron"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <button type="button" role="switch" class="cookie-switch" data-analytics-switch aria-checked="${consentValue === "yes" ? "true" : "false"}" aria-label="Toggle analytics cookies">
              <span class="cookie-switch-thumb"></span>
            </button>
          </div>
          <p class="cookie-section-body" data-panel="tracking" hidden>
            These cookies help us understand how you use our website. We use this data to improve our services and enhance your experience.
          </p>
        </div>
        <div>
          <div class="cookie-section-row">
            <button type="button" class="cookie-collapse-trigger" data-toggle="essential" aria-expanded="false">
              <span>Essential Cookies</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="cookie-collapse-chevron"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <button type="button" role="switch" class="cookie-switch" aria-checked="true" disabled aria-label="Essential cookies always enabled">
              <span class="cookie-switch-thumb"></span>
            </button>
          </div>
          <p class="cookie-section-body" data-panel="essential" hidden>
            These cookies are necessary for the website to function properly. They enable core functionality such as GitHub sign-in sessions and preferences. These cookies cannot be disabled.
          </p>
        </div>
      </div>
      <div class="cookie-dialog-footer">
        <button type="button" class="cookie-btn" data-action="cancel">Cancel</button>
        <button type="button" class="cookie-btn cookie-btn-primary" data-action="save">Save</button>
      </div>
    `;

    dialog.querySelectorAll<HTMLButtonElement>("[data-toggle]").forEach((trigger) => {
      trigger.addEventListener("click", () => {
        const key = trigger.dataset.toggle;
        const panel = dialog.querySelector<HTMLElement>(`[data-panel="${key}"]`);
        const chevron = trigger.querySelector(".cookie-collapse-chevron");
        if (!panel) return;
        const nextOpen = panel.hidden;
        panel.hidden = !nextOpen;
        trigger.setAttribute("aria-expanded", String(nextOpen));
        chevron?.classList.toggle("open", nextOpen);
      });
    });

    const analyticsSwitch = dialog.querySelector<HTMLButtonElement>("[data-analytics-switch]");
    analyticsSwitch?.addEventListener("click", () => {
      consentValue = consentValue === "yes" ? "no" : "yes";
      analyticsSwitch.setAttribute("aria-checked", String(consentValue === "yes"));
    });

    dialog.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.addEventListener("click", () => {
      closeDialog();
      onClosed?.();
    });

    dialog.querySelector<HTMLButtonElement>('[data-action="save"]')?.addEventListener("click", () => {
      const resolved: CookieConsent = consentValue ?? "no";
      if (resolved !== cookieConsentGiven()) {
        captureEvent("cookie_consent_selected", { consent: resolved, source: "settings_dialog" });
      }
      setCookieConsent(resolved);
      applyAnalyticsConsent(resolved);
      removeBanner();
      closeDialog();
      onClosed?.();
    });

    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);
    dialogBackdropEl = backdrop;
    const firstFocusable = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    (firstFocusable ?? dialog).focus();
    window.addEventListener("keydown", onKeyDown);
  };

  const renderBanner = () => {
    if (bannerEl || cookieConsentGiven() !== undefined) return;
    const banner = document.createElement("div");
    banner.className = "cookie-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Cookie consent");
    banner.innerHTML = `
      <div class="cookie-banner-title">We value your privacy</div>
      <p class="cookie-banner-text">Fink uses analytics cookies to understand how you use our site. Please accept cookies to help us improve your experience.</p>
      <div class="cookie-banner-actions">
        <div class="cookie-banner-primary-group">
          <button type="button" class="cookie-btn cookie-btn-primary" data-action="accept">Accept</button>
          <button type="button" class="cookie-btn" data-action="decline">Reject all</button>
        </div>
        <button type="button" class="cookie-btn" data-action="customize">Customize</button>
      </div>
    `;

    banner.querySelector<HTMLButtonElement>('[data-action="accept"]')?.addEventListener("click", () => {
      captureEvent("cookie_consent_selected", { consent: "yes", source: "banner" });
      setCookieConsent("yes");
      applyAnalyticsConsent("yes");
      removeBanner();
    });

    banner.querySelector<HTMLButtonElement>('[data-action="decline"]')?.addEventListener("click", () => {
      captureEvent("cookie_consent_selected", { consent: "no", source: "banner" });
      setCookieConsent("no");
      applyAnalyticsConsent("no");
      removeBanner();
    });

    banner.querySelector<HTMLButtonElement>('[data-action="customize"]')?.addEventListener("click", () => {
      removeBanner();
      openDialog(() => {
        if (cookieConsentGiven() === undefined) renderBanner();
      });
    });

    document.body.appendChild(banner);
    bannerEl = banner;
  };

  if (cookieConsentGiven() === undefined) {
    captureEvent("cookie_banner_shown");
    renderBanner();
  }

  const syncBanner = () => {
    if (cookieConsentGiven() !== undefined) removeBanner();
  };
  window.addEventListener("focus", syncBanner);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncBanner();
  });

  document.querySelectorAll<HTMLElement>("[data-cookie-settings]").forEach((trigger) => {
    trigger.addEventListener("click", () => openDialog());
  });
}

void initTelemetry().catch((error) => console.error("Analytics failed to load", error));

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountStaticCookieUi, { once: true });
} else {
  mountStaticCookieUi();
}
