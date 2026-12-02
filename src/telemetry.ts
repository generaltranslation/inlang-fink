import { cookieConsentGiven, type CookieConsent } from "./cookies";

// General Translation's "Cloud" PostHog project (shared with generaltranslation.com and inlang.com).
// Never sends message text, keys, file names or raw GitHub logins (logins and repos are hashed,
// and URL query parameters like ?repo=...&project=... are stripped before sending).
//
// Custom app events follow PostHog's category:object_action naming:
// - app:session_start            Fink opens (active users, retention)
// - project:project_view         a project finishes loading (project, team and catalog size)
// - changes:commit_create        a push to GitHub succeeds
// - cloud:interest_button_click  interest in something not built yet (machine translation)
const TOKEN = "phc_rH1nuPeAuDviJYOBl36xX5g5o6j41VMK8xp12bChT2i";
/** Production only; previews and local builds stay out of the data unless forced via localStorage. */
const PRODUCTION = ["fink.inlang.com"];
declare const __APP_VERSION__: string;

export type TelemetryEvent =
  | { event: "app:session_start"; properties: { is_signed_in: boolean } }
  | { event: "project:project_view"; properties: { project_id: string; message_count: number; language_count: number; collaborator_count?: number } }
  | { event: "changes:commit_create"; properties: { message_count: number; language_count: number } }
  | { event: "cloud:interest_button_click"; properties: { topic: "machine_translation"; step: "open" | "form" } };

type PostHogClient = typeof import("posthog-js").default;

let enabled = false;
let initPromise: Promise<PostHogClient | null> | null = null;
let client: PostHogClient | null = null;
let appliedConsent: CookieConsent | undefined;
const pendingEvents: Array<{ event: string; properties?: Record<string, unknown> }> = [];
let pendingConsent: CookieConsent | null = null;
let pendingIdentify: { hasValue: boolean; login: string | undefined } = { hasValue: false, login: undefined };

function handleGtLinkClick(event: MouseEvent) {
  if (event.type === "auxclick" && event.button !== 1) return;
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>("a[href]");
  if (!link || !/(^|\.)generaltranslation\.com$/.test(link.hostname)) return;

  captureEvent("gt_link_clicked", { href: link.href });
}

function applyConsentToClient(posthog: PostHogClient, consent: CookieConsent) {
  appliedConsent = consent;
  posthog.set_config({
    persistence: consent === "yes" ? "cookie" : "memory",
  });
  if (consent === "yes") {
    posthog.startSessionRecording();
  } else {
    posthog.stopSessionRecording();
  }
}

function syncConsentFromCookie() {
  const latest = cookieConsentGiven();
  if (!latest || latest === appliedConsent) return;
  applyAnalyticsConsent(latest);
}

function handleVisibilityChange() {
  if (document.visibilityState === "visible") {
    syncConsentFromCookie();
  }
}

export function initTelemetry(): Promise<PostHogClient | null> {
  if (initPromise) return initPromise;
  if (typeof window === "undefined") return Promise.resolve(null);

  let forced = false;
  try { forced = localStorage.getItem("fink:telemetry") === "on"; } catch { /* storage unavailable */ }
  enabled = PRODUCTION.includes(window.location.hostname) || forced;
  if (!enabled) return Promise.resolve(null);

  initPromise = (async () => {
    const { default: posthog } = await import("posthog-js");
    const initialConsent = pendingConsent ?? cookieConsentGiven();
    const consented = initialConsent === "yes";
    const appVersion = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";

    posthog.init(TOKEN, {
      // Through Fink's Worker (worker/index.ts), so ad blockers don't drop events.
      api_host: "/ingest",
      ui_host: "https://us.posthog.com",
      capture_pageview: "history_change",
      capture_pageleave: true,
      persistence: consented ? "cookie" : "memory",
      person_profiles: "always",
      autocapture: false,
      disable_session_recording: !consented,
      // Set explicitly rather than relying on the SDK default.
      session_recording: { maskAllInputs: true },
      before_send: (event) => {
        if (!event) return null;
        event.properties = { ...event.properties, app: "fink", app_version: appVersion };
        return withoutUrlDetails(event);
      },
      // In forced local/test mode, send immediately and allow automated browser UAs.
      ...(forced ? { request_batching: false, opt_out_useragent_filter: true } : {}),
    });

    posthog.register({ app: "fink", app_version: appVersion });
    client = posthog;
    appliedConsent = initialConsent;

    if (pendingConsent) {
      applyConsentToClient(posthog, pendingConsent);
      pendingConsent = null;
    }

    if (pendingIdentify.hasValue) {
      const login = pendingIdentify.login;
      pendingIdentify = { hasValue: false, login: undefined };
      await applyIdentify(posthog, login);
    }

    for (const queued of pendingEvents.splice(0)) {
      posthog.capture(queued.event, queued.properties);
    }

    document.addEventListener("click", handleGtLinkClick, { capture: true });
    document.addEventListener("auxclick", handleGtLinkClick, { capture: true });
    window.addEventListener("focus", syncConsentFromCookie);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return posthog;
  })();

  return initPromise;
}

/** Fink's URLs name the repository (?repo=…&project=…): keep only origin and path in every URL property. */
export function withoutUrlDetails<T extends { properties?: Record<string, unknown>; $set?: Record<string, unknown>; $set_once?: Record<string, unknown> } | null>(event: T): T {
  for (const bag of [event?.properties, event?.$set, event?.$set_once])
    for (const [key, value] of Object.entries(bag ?? {}))
      if (typeof value === "string" && /^https?:\/\//.test(value)) {
        try { const url = new URL(value); bag![key] = url.origin + url.pathname; } catch { delete bag![key]; }
      }
  return event;
}

/** Whether events are sent (production, or forced locally); skip work that only telemetry needs otherwise. */
export const telemetryEnabled = () => enabled;

export function captureEvent(event: string, properties?: Record<string, unknown>) {
  if (!enabled) return;
  if (client) {
    client.capture(event, properties);
    return;
  }
  pendingEvents.push({ event, properties });
}

export function capture<T extends TelemetryEvent>(event: T["event"], properties: T["properties"]) {
  captureEvent(event, properties);
}

export function applyAnalyticsConsent(consent: CookieConsent) {
  if (!enabled) return;
  if (client) {
    applyConsentToClient(client, consent);
    return;
  }
  pendingConsent = consent;
}

/** A stable, non-reversible ID for content that must not leave the browser (logins, repositories). */
export async function hashId(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`inlang:${value.toLowerCase()}`));
  return Array.from(new Uint8Array(digest).slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function applyIdentify(posthog: PostHogClient, login: string | undefined) {
  if (login) posthog.identify(await hashId(`github:${login}`));
  else if (posthog.get_property("$user_state") === "identified") posthog.reset();
}

/** Signed-in users count once across devices; signed-out users stay anonymous. */
export async function identify(login: string | undefined) {
  if (!enabled) return;
  if (client) {
    await applyIdentify(client, login);
    return;
  }
  pendingIdentify = { hasValue: true, login };
}

/** Reset module state (for unit tests). */
export function __resetTelemetryForTest() {
  if (typeof document !== "undefined") {
    document.removeEventListener("click", handleGtLinkClick, { capture: true });
    document.removeEventListener("auxclick", handleGtLinkClick, { capture: true });
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  }
  if (typeof window !== "undefined") {
    window.removeEventListener("focus", syncConsentFromCookie);
  }
  enabled = false;
  initPromise = null;
  client = null;
  appliedConsent = undefined;
  pendingEvents.length = 0;
  pendingConsent = null;
  pendingIdentify = { hasValue: false, login: undefined };
}
