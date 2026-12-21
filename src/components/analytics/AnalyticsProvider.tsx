"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { getCookieConsent, CONSENT_UPDATED_EVENT } from "@/lib/cookies/consent";
import { isAnalyticsExcludedPath } from "@/lib/analytics/excluded-path";
import { bindAdminAnalyticsExclusionListener } from "@/lib/analytics/admin-session-guard";
import { trackPageView } from "@/lib/analytics";

export function AnalyticsProvider() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastView = useRef<string | null>(null);

  useEffect(() => {
    return bindAdminAnalyticsExclusionListener();
  }, []);

  useEffect(() => {
    const fire = () => {
      if (isAnalyticsExcludedPath(pathname)) {
        lastView.current = null;
        return;
      }
      // Consent Mode v2: onay yokken de gtag cookieless ping alır; Meta ayrı gated.
      const search = searchParams?.toString();
      const path = search ? `${pathname}?${search}` : pathname;
      const key = JSON.stringify([path, getCookieConsent()?.analytics === true]);
      if (lastView.current === key) return;
      lastView.current = key;
      trackPageView(path);
    };
    fire();
    window.addEventListener(CONSENT_UPDATED_EVENT, fire);
    return () => window.removeEventListener(CONSENT_UPDATED_EVENT, fire);
  }, [pathname, searchParams]);

  return null;
}
