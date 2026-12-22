"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { CONSENT_UPDATED_EVENT } from "@/lib/cookies/consent";
import type { AnalyticsItem } from "@/lib/analytics";
import { retryAdsPurchase, trackPurchase } from "@/lib/analytics";

export function PurchaseTracker({
  transactionId,
  value,
  items,
}: {
  transactionId: string;
  value: number;
  items: AnalyticsItem[];
}) {
  useEffect(() => {
    const report = () => trackPurchase({ transaction_id: transactionId, value, items });
    const retryConsent = () => retryAdsPurchase({ transaction_id: transactionId, value });
    report();
    window.addEventListener(CONSENT_UPDATED_EVENT, retryConsent);
    return () => window.removeEventListener(CONSENT_UPDATED_EVENT, retryConsent);
  }, [items, transactionId, value]);
  return null;
}

export function PendingPaytrRefresh() {
  const router = useRouter();
  useEffect(() => {
    // Refresh the server-rendered order only. Never initiate a second payment.
    const timers = [2000, 5000, 10000, 20000, 40000].map((delay) =>
      window.setTimeout(() => router.refresh(), delay),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [router]);
  return null;
}
