"use client";

import { getAnnouncementMonthTheme } from "@/lib/announcement/month-theme";
import { FREE_SHIPPING_THRESHOLD_TRY } from "@/lib/free-shipping";
import { getBayramAnnouncementMessages, isBayramShippingPause } from "@/lib/storefront/bayram-shipping-notice";
import {
  formatShippingCountdownBanner,
  getShippingCountdownState,
  SHIPPING_BANNER_SSR_NEUTRAL,
} from "@/lib/storefront/pdp-shipping";
import { useEffect, useState, useSyncExternalStore } from "react";

const TICK_MS = 60_000;

function subscribeClientMounted() {
  return () => {};
}

function useClientMounted() {
  return useSyncExternalStore(subscribeClientMounted, () => true, () => false);
}

function subscribeReducedMotion(onStoreChange: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onStoreChange);
  return () => mq.removeEventListener("change", onStoreChange);
}

function getReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function buildTickerMessages(liveShipping: boolean) {
  const threshold = FREE_SHIPPING_THRESHOLD_TRY.toLocaleString("tr-TR");
  const freeShippingLine = `${threshold} TL ve üzeri ücretsiz kargo`;

  if (isBayramShippingPause()) {
    return getBayramAnnouncementMessages(freeShippingLine);
  }

  const shippingLine = liveShipping
    ? formatShippingCountdownBanner(getShippingCountdownState())
    : SHIPPING_BANNER_SSR_NEUTRAL;

  return [freeShippingLine, shippingLine, "Güvenli ödeme · Kolay iade", "Türkiye geneli teslimat"];
}

export function AnnouncementBar() {
  const [tick, setTick] = useState(0);
  const liveShipping = useClientMounted();
  const reduceMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  // `tick` re-renders on an interval so countdown / month theme stay fresh.
  void tick;
  const messages = buildTickerMessages(liveShipping);
  const monthTheme = getAnnouncementMonthTheme();
  const loop = reduceMotion ? messages : [...messages, ...messages];

  return (
    <div
      className="relative z-[51] -mt-[env(safe-area-inset-top)] flex w-full min-w-0 min-h-[calc(2.25rem+env(safe-area-inset-top))] items-end overflow-x-hidden overflow-y-hidden pt-[env(safe-area-inset-top)] shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] transition-[background,color] duration-700 sm:min-h-[calc(2.5rem+env(safe-area-inset-top))]"
      style={{ background: monthTheme.background }}
      aria-label="Duyurular"
    >
      <div
        className={
          reduceMotion
            ? "zl-announcement-static flex h-9 w-full flex-nowrap items-center justify-center gap-0 overflow-x-auto px-2 [scrollbar-width:none] sm:h-10 [&::-webkit-scrollbar]:hidden"
            : "zl-announcement-marquee flex h-9 w-max flex-nowrap items-center sm:h-10"
        }
      >
        {loop.map((text, index) => (
          <span
            key={`${text}-${index}`}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap px-5 text-[11px] font-medium tracking-wide transition-colors duration-700 sm:px-6 sm:text-xs"
            style={{ color: monthTheme.text }}
          >
            <span style={{ color: monthTheme.accent }} aria-hidden>
              ●
            </span>
            {text}
          </span>
        ))}
      </div>
    </div>
  );
}
