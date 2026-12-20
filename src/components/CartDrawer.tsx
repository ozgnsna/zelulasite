"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ProductImage } from "@/components/product/ProductImage";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { addToCart, updateCartItem } from "@/app/actions/store";
import { formatTry } from "@/lib/money";
import { FREE_SHIPPING_THRESHOLD_TRY } from "@/lib/free-shipping";
import { trackAddToCart, trackRemoveFromCart } from "@/lib/analytics";
import { ShoppingBag, Trash2 } from "lucide-react";

type DrawerLine = {
  productId: string;
  slug: string;
  name: string;
  imageUrl: string;
  quantity: number;
  price: number;
};

type DrawerUpsellItem = {
  id: string;
  slug: string;
  name: string;
  price: number;
  imageUrl: string;
  stock: number;
};

const CART_HOLD_SECONDS = 10 * 60;

function CartDrawerLine({
  line,
  onNavigate,
}: {
  line: DrawerLine;
  onNavigate: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const removeLine = () => {
    start(async () => {
      trackRemoveFromCart({
        product_id: line.productId,
        product_name: line.name,
        price: line.price,
        quantity: line.quantity,
      });
      await updateCartItem(line.productId, 0);
      router.refresh();
    });
  };

  return (
    <div className="flex items-start gap-3 rounded-xl border border-stone-200 bg-white p-3">
      <Link
        href={`/urunler/${line.slug}`}
        onClick={onNavigate}
        className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-stone-100"
      >
        <ProductImage src={line.imageUrl} alt={line.name} fill className="object-cover" sizes="80px" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link
          href={`/urunler/${line.slug}`}
          onClick={onNavigate}
          className="line-clamp-2 text-sm font-medium text-stone-900 hover:underline"
        >
          {line.name}
        </Link>
        <p className="mt-0.5 text-xs text-stone-500">{line.quantity} adet</p>
        <button
          type="button"
          disabled={pending}
          onClick={removeLine}
          className="mt-1.5 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-xs font-medium text-stone-600 transition hover:text-rose-700 disabled:opacity-50"
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden />
          {pending ? "Kaldırılıyor…" : "Kaldır"}
        </button>
      </div>
      <p className="shrink-0 pt-0.5 text-xs font-semibold text-stone-900">{formatTry(line.price * line.quantity)}</p>
    </div>
  );
}

export function CartDrawer({
  count,
  lines,
  upsellItems,
}: {
  count: number;
  lines: DrawerLine[];
  upsellItems: DrawerUpsellItem[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const portalReady = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [pendingUpsellId, setPendingUpsellId] = useState<string | null>(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState(CART_HOLD_SECONDS);
  const [, start] = useTransition();
  const subtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  const urgencyText =
    count >= 3 ? "🔥 Bu ürün bugün en çok tercih edilenlerden" : "⏳ Stoklar hızla tükeniyor";
  const ctaText = count % 2 === 0 ? "Şimdi satın al" : "Ödemeye geç";
  const shippingRemaining = Math.max(0, FREE_SHIPPING_THRESHOLD_TRY - subtotal);
  const shippingMessage =
    shippingRemaining > 0
      ? `Sadece ${formatTry(shippingRemaining)} daha ekle → ücretsiz kargo`
      : `${FREE_SHIPPING_THRESHOLD_TRY.toLocaleString("tr-TR")} TL ve üzeri ücretsiz kargo avantajın aktif`;
  const upsellTopTwo = upsellItems.slice(0, 2);
  const timerText = useMemo(() => {
    const minute = Math.floor(holdSecondsLeft / 60)
      .toString()
      .padStart(2, "0");
    const second = (holdSecondsLeft % 60).toString().padStart(2, "0");
    return `${minute}:${second}`;
  }, [holdSecondsLeft]);

  useEffect(() => {
    if (!open || lines.length === 0 || holdSecondsLeft <= 0) return;
    const interval = window.setInterval(() => {
      setHoldSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [open, lines.length, holdSecondsLeft]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const drawerOverlay = open ? (
    <div
      className="fixed inset-0 z-[90] bg-black/30"
      role="dialog"
      aria-modal="true"
      aria-label="Sepetim"
      onClick={() => setOpen(false)}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col border-l border-[#e8dece] bg-[#fffdfb] p-5 shadow-2xl"
      >
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-2xl">Sepetim</h2>
              <button
                type="button"
                className="touch-target rounded-full border border-stone-300 bg-white text-base font-semibold text-stone-700 shadow-sm transition hover:border-stone-500 hover:text-stone-900"
                onClick={() => setOpen(false)}
                aria-label="Sepeti kapat"
              >
                ×
              </button>
            </div>
            <p className="mt-3 rounded-lg border border-[#f1e5cf] bg-[#fff7e8] px-3 py-2 text-xs text-[#6e5130]">
              {urgencyText}
            </p>
            <p className="mt-2 text-xs font-medium text-stone-700">Sepetin {timerText} dk boyunca senin için ayrıldı</p>
            <div className="mt-4 flex-1 space-y-3 overflow-y-auto pb-4">
              {lines.length === 0 ? (
                <p className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
                  Sepetiniz boş.
                </p>
              ) : (
                lines.map((line) => (
                  <CartDrawerLine key={line.productId} line={line} onNavigate={() => setOpen(false)} />
                ))
              )}
              {lines.length > 0 && upsellTopTwo.length > 0 ? (
                <section className="mt-2 rounded-xl border border-[#ede4d7] bg-[#fffcf8] p-2.5">
                  <h3 className="text-sm font-medium text-stone-900">Bunu alanlar şunları da aldı</h3>
                  <ul className="mt-2 space-y-2">
                    {upsellTopTwo.map((item) => (
                      <li key={item.id} className="flex items-center gap-2 rounded-lg border border-stone-200 bg-white p-2">
                        <Link
                          href={`/urunler/${item.slug}`}
                          className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-stone-100"
                        >
                          <ProductImage src={item.imageUrl} alt={item.name} fill className="object-cover" sizes="44px" />
                        </Link>
                        <div className="min-w-0 flex-1">
                          <Link href={`/urunler/${item.slug}`} className="block truncate text-xs font-medium text-stone-900">
                            {item.name}
                          </Link>
                          <p className="text-[11px] text-stone-600">{formatTry(item.price)}</p>
                        </div>
                        <button
                          type="button"
                          disabled={item.stock < 1 || pendingUpsellId === item.id}
                          onClick={() => {
                            setPendingUpsellId(item.id);
                  start(async () => {
                    const res = await addToCart(item.id);
                    if (!res.ok) {
                      setPendingUpsellId(null);
                      if (/ölçü|varyant/i.test(res.error) && item.slug) {
                        toast.message("Ölçü seçimi gerekiyor", {
                          description: "Ürün sayfasında ölçü seçebilirsin.",
                          duration: 2600,
                        });
                        router.push(`/urunler/${item.slug}`);
                        return;
                      }
                      toast.error("Sepete eklenemedi", { description: res.error, duration: 3200 });
                      return;
                    }
                    setPendingUpsellId(null);
                    trackAddToCart({
                      product_id: item.id,
                      product_name: item.name,
                      price: item.price,
                      quantity: 1,
                    });
                    router.refresh();
                  });
                          }}
                          className="shrink-0 rounded-full border border-[#e4d7c4] px-2.5 py-1 text-[10px] font-medium text-stone-800 transition hover:border-[#c6a15b]/55 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {pendingUpsellId === item.id ? "..." : item.stock < 1 ? "Tükendi" : "Ekle"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
            <div className="sticky bottom-0 left-0 right-0 mt-3 border-t border-[#e8dece] bg-[#fffdfb] p-5">
              <p className="mb-2 text-xs text-stone-500">Sepetiniz hazır. Güvenli ödeme ile siparişinizi şimdi tamamlayın.</p>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="text-stone-600">Ara Toplam</span>
                <strong className="text-base text-stone-900">{formatTry(subtotal)}</strong>
              </div>
              <p className="mb-2 text-[11px] font-medium text-stone-700">{shippingMessage}</p>
              <p className="mb-2 text-xs font-semibold text-stone-900">🔒 Güvenli ödeme</p>
              <div className="flex flex-col gap-2">
                <Link
                  href="/sepet"
                  onClick={() => setOpen(false)}
                  className="block rounded-full border border-[#e4d8c8] bg-white py-2.5 text-center text-sm font-medium text-stone-800 transition hover:border-[#c6a15b]/45"
                >
                  Sepeti düzenle
                </Link>
                <Link
                  href="/sepet"
                  onClick={() => setOpen(false)}
                  className="block rounded-full bg-stone-900 px-5 py-3.5 text-center text-sm font-semibold text-white shadow-[0_10px_20px_rgba(25,25,25,0.2)]"
                >
                  {ctaText}
                </Link>
              </div>
            </div>
          </aside>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setHoldSecondsLeft(CART_HOLD_SECONDS);
          setOpen(true);
        }}
        className="relative inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-[#e5dcd0]/90 bg-white/90 px-3 py-2 text-xs font-medium text-stone-800 shadow-sm transition hover:border-stone-300 sm:min-w-0 sm:text-sm"
        aria-label={count > 0 ? `Sepet, ${count} ürün` : "Sepet"}
      >
        <ShoppingBag className="h-4 w-4 shrink-0 text-stone-600" strokeWidth={1.75} aria-hidden />
        <span className="hidden xl:inline">Sepet</span>
        {count > 0 ? (
          <span className="grid min-h-[1.125rem] min-w-[1.125rem] place-content-center rounded-full bg-[#4a4034] px-1 text-[10px] font-semibold text-white sm:min-h-[1.25rem] sm:min-w-[1.25rem] sm:text-[11px]">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </button>

      {portalReady && drawerOverlay ? createPortal(drawerOverlay, document.body) : null}
    </>
  );
}
