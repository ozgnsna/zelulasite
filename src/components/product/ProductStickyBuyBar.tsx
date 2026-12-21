"use client";

import { useSyncExternalStore } from "react";
import { AddToCartButton } from "@/components/AddToCartButton";
import { useOptionalVariantSelection, VARIANT_SELECTOR_ANCHOR_ID } from "@/components/product/ProductVariantContext";
import { CONSENT_UPDATED_EVENT, getCookieConsent } from "@/lib/cookies/consent";
import { formatTry } from "@/lib/money";
import { OOS_PDP_BADGE } from "@/lib/storefront/unique-piece-copy";

function subscribeConsent(onStoreChange: () => void) {
  window.addEventListener(CONSENT_UPDATED_EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(CONSENT_UPDATED_EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

type ProductStickyBuyBarProps = {
  productId: string;
  productName: string;
  productSlug: string;
  price: number;
  stock: number;
  category?: string | null;
  collection?: string | null;
  isOutOfStock: boolean;
  isStockOne: boolean;
  isLowStockBand: boolean;
  stockQty: number;
};

/** Mobil PDP yapışkan sepet — çerez onayı gelmeden gizlenir. */
export function ProductStickyBuyBar({
  productId,
  productName,
  productSlug,
  price,
  stock,
  category,
  collection,
  isOutOfStock,
  isStockOne,
  isLowStockBand,
  stockQty,
}: ProductStickyBuyBarProps) {
  const consent = useSyncExternalStore(subscribeConsent, getCookieConsent, () => null);
  const selection = useOptionalVariantSelection();
  const chooseSize = selection?.requiresVariant && !selection.selectedVariantId &&
    selection.variants.some(v => v.stock_quantity > 0);
  if (consent === null) return null;

  return (
    <div className="fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[80] mx-auto w-[calc(100%-1rem)] max-w-md rounded-2xl border border-brand-gold/25 bg-[#fffdfb]/95 p-3 shadow-[0_12px_32px_rgba(45,37,33,0.14)] backdrop-blur-md md:hidden">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 break-words">
          <p className="text-xs text-stone-500">Ürün fiyatı</p>
          <p className="text-lg font-semibold text-brand-gold">{formatTry(price)}</p>
          <p className="text-[11px] text-stone-600" aria-live="polite">
            {selection?.selectedVariant
              ? `Ölçü: ${selection.selectedVariant.label}`
              : isOutOfStock || (selection?.requiresVariant && !chooseSize)
              ? OOS_PDP_BADGE
              : isStockOne
                ? "Son 1 adet"
                : isLowStockBand
                  ? `Son ${stockQty} ürün`
                  : "Stokta var"}
          </p>
        </div>
        <div className="w-1/2 min-w-[8rem] shrink-0">
          {chooseSize ? (
            <button
              type="button"
              aria-controls={VARIANT_SELECTOR_ANCHOR_ID}
              className="min-h-12 w-full rounded-full bg-[#e8c98b] px-3 text-sm font-semibold text-[#2f271f]"
              onClick={() => {
                const selector = document.getElementById(VARIANT_SELECTOR_ANCHOR_ID);
                selector?.scrollIntoView({ block: "center" });
                selector?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
              }}
            >
              Ölçü seç
            </button>
          ) : (
          <AddToCartButton
            productId={productId}
            productName={productName}
            price={price}
            category={category ?? undefined}
            collection={collection ?? null}
            stock={stock}
            tone="luxury"
            label="Şimdi satın al"
            secondaryLabel="Sepete Ekle"
            redirectAfterAdd="/sepet"
            productSlug={productSlug}
            className="[&>div]:!flex-col [&_button]:!min-h-11 [&_button]:!px-2 [&_button]:!py-2 [&_button]:!text-xs"
          />
          )}
        </div>
      </div>
    </div>
  );
}
