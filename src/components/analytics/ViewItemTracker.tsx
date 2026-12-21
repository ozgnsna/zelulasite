"use client";

import { useEffect, useRef } from "react";
import type { AnalyticsItem } from "@/lib/analytics";
import { trackViewItem } from "@/lib/analytics";

export function ViewItemTracker({ item }: { item: AnalyticsItem }) {
  const lastProduct = useRef<string | null>(null);
  useEffect(() => {
    if (lastProduct.current === item.product_id) return;
    lastProduct.current = item.product_id;
    trackViewItem(item);
  }, [item]);
  return null;
}
