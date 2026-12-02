import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { COOKIE_CONSENT_NAME, cookieConsentGiven, isInlangDomain } from "../src/cookies";
import { __resetTelemetryForTest, applyAnalyticsConsent, capture, initTelemetry, withoutUrlDetails } from "../src/telemetry";

const posthogMock = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  register: vi.fn(),
  set_config: vi.fn(),
  startSessionRecording: vi.fn(),
  stopSessionRecording: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  get_property: vi.fn(),
}));

vi.mock("posthog-js", () => ({ default: posthogMock }));

function stubBrowser(hostname: string, cookie = "") {
  const docListeners = new Map<string, Set<EventListener>>();
  const winListeners = new Map<string, Set<EventListener>>();
  const doc = {
    cookie,
    visibilityState: "visible",
    addEventListener: (type: string, fn: EventListener) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      docListeners.get(type)?.delete(fn);
    },
  };
  const win = {
    location: { hostname, protocol: "https:" },
    dispatchEvent: (event: Event) => {
      for (const fn of winListeners.get(event.type) ?? []) fn(event);
      return true;
    },
    addEventListener: (type: string, fn: EventListener) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      winListeners.get(type)?.delete(fn);
    },
  };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("localStorage", { getItem: () => null });
  return { doc, win };
}

describe("fink telemetry and shared .inlang.com cookies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetTelemetryForTest();
  });

  afterEach(() => {
    __resetTelemetryForTest();
    vi.unstubAllGlobals();
  });

  test("parses cookie_consent cleanly and scopes shared domain to .inlang.com", () => {
    expect(cookieConsentGiven("")).toBeUndefined();
    expect(cookieConsentGiven("other_cookie_consent=yes")).toBeUndefined();
    expect(cookieConsentGiven(`a=1; ${COOKIE_CONSENT_NAME}=yes; b=2`)).toBe("yes");
    expect(cookieConsentGiven(`${COOKIE_CONSENT_NAME}=no`)).toBe("no");
    expect(isInlangDomain("fink.inlang.com")).toBe(true);
    expect(isInlangDomain("inlang.com")).toBe(true);
    expect(isInlangDomain("localhost")).toBe(false);
    expect(isInlangDomain("not-inlang.com")).toBe(false);
  });

  test("strips repository query strings from URL properties", () => {
    const cleaned = withoutUrlDetails({
      properties: {
        $current_url: "https://fink.inlang.com/?repo=owner/private&project=project.inlang",
        $referrer: "https://inlang.com/m/tdozzpar/app-inlang-fink?utm=1",
        app: "fink",
      },
    });
    expect(cleaned?.properties).toEqual({
      $current_url: "https://fink.inlang.com/",
      $referrer: "https://inlang.com/m/tdozzpar/app-inlang-fink",
      app: "fink",
    });
  });

  test("initializes PostHog on fink.inlang.com in memory mode without consent and switches on consent", async () => {
    stubBrowser("fink.inlang.com", "");
    await initTelemetry();

    expect(posthogMock.init).toHaveBeenCalledWith(
      "phc_rH1nuPeAuDviJYOBl36xX5g5o6j41VMK8xp12bChT2i",
      expect.objectContaining({
        api_host: "/ingest",
        ui_host: "https://us.posthog.com",
        capture_pageview: "history_change",
        capture_pageleave: true,
        persistence: "memory",
        person_profiles: "always",
        autocapture: false,
        disable_session_recording: true,
        session_recording: { maskAllInputs: true },
        before_send: expect.any(Function),
      }),
    );

    const beforeSend = posthogMock.init.mock.calls[0][1].before_send as (event: { properties?: Record<string, unknown> }) => { properties?: Record<string, unknown> };
    const sanitized = beforeSend({ properties: { $current_url: "https://fink.inlang.com/?repo=owner/private&project=project.inlang" } });
    expect(sanitized.properties).toMatchObject({
      $current_url: "https://fink.inlang.com/",
      app: "fink",
    });
    expect(typeof sanitized.properties?.app_version).toBe("string");

    applyAnalyticsConsent("yes");
    expect(posthogMock.set_config).toHaveBeenCalledWith({ persistence: "cookie" });
    expect(posthogMock.startSessionRecording).toHaveBeenCalledTimes(1);

    applyAnalyticsConsent("no");
    expect(posthogMock.set_config).toHaveBeenCalledWith({ persistence: "memory" });
    expect(posthogMock.stopSessionRecording).toHaveBeenCalledTimes(1);
  });

  test("re-reads shared cookie consent when the tab regains focus", async () => {
    const { doc, win } = stubBrowser("fink.inlang.com", `${COOKIE_CONSENT_NAME}=yes`);
    await initTelemetry();

    doc.cookie = `${COOKIE_CONSENT_NAME}=no`;
    win.dispatchEvent(new Event("focus"));

    expect(posthogMock.set_config).toHaveBeenCalledWith({ persistence: "memory" });
    expect(posthogMock.stopSessionRecording).toHaveBeenCalledTimes(1);
  });

  test("initializes with cookie persistence and session recording when shared .inlang.com consent is yes", async () => {
    stubBrowser("fink.inlang.com", `${COOKIE_CONSENT_NAME}=yes`);
    await initTelemetry();

    expect(posthogMock.init).toHaveBeenCalledWith(
      "phc_rH1nuPeAuDviJYOBl36xX5g5o6j41VMK8xp12bChT2i",
      expect.objectContaining({
        persistence: "cookie",
        disable_session_recording: false,
      }),
    );

    capture("app:session_start", { is_signed_in: true });
    expect(posthogMock.capture).toHaveBeenCalledWith("app:session_start", { is_signed_in: true });
  });

  test("does not initialize on non-production hostnames without forced flag", async () => {
    stubBrowser("localhost", "");
    await initTelemetry();
    expect(posthogMock.init).not.toHaveBeenCalled();
  });
});
