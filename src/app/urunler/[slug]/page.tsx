import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CreditCard, MessageCircle, Sparkles } from "lucide-react";
import { computeShippingFeeTry, FREE_SHIPPING_THRESHOLD_TRY } from "@/lib/free-shipping";
import { AddToCartButton } from "@/components/AddToCartButton";
import { ProductStickyBuyBar } from "@/components/product/ProductStickyBuyBar";
import { ProductReferralShare } from "@/components/referral/ProductReferralShare";
import { ProductGallery } from "@/components/ProductGallery";
import { RelatedProductsCarousel } from "@/components/RelatedProductsCarousel";
import { getProductBySlug } from "@/lib/storefront";
import { fetchRelatedProducts } from "@/lib/storefront/related-products";
import { canAccessAdminPanel } from "@/lib/admin/auth";
import {
  OOS_PDP_BADGE,
  OOS_PDP_CTA_NOTE,
  RELATED_SUBTITLE,
  RELATED_TITLE_IN_STOCK,
  RELATED_TITLE_OOS,
  STOCK_ONE_PDP_BADGE,
} from "@/lib/storefront/unique-piece-copy";
import { formatTry } from "@/lib/money";
import { categoryHref } from "@/lib/categories/taxonomy";
import { erkekCategoryHref, erkekCategoryLabel, isErkekCategorySlug } from "@/lib/products/audience";
import type { Product } from "@/lib/types";
import { ViewItemTracker } from "@/components/analytics/ViewItemTracker";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isProductFavorited } from "@/lib/account/favorites";
import { ensureUserReferralCode } from "@/lib/referral/server";
import { ProductFavoriteButton } from "@/components/ProductFavoriteButton";
import { getSupportWhatsAppHref } from "@/lib/support-contact";
import { TrackedExternalLink } from "@/components/analytics/TrackedExternalLink";
import { ProductPdpShippingCard } from "@/components/product/ProductPdpShippingCard";
import { ProductPdpTraitOptions } from "@/components/product/ProductPdpTraitOptions";
import { ProductVariantProvider } from "@/components/product/ProductVariantContext";
import { ProductSizeSelector } from "@/components/product/ProductSizeSelector";
import { RingSizeGuide } from "@/components/product/RingSizeGuide";
import { buildPdpShippingPromise } from "@/lib/storefront/pdp-shipping";
import { resolvePdpTraitGroups } from "@/lib/storefront/pdp-traits";
import { fetchProductVariants } from "@/lib/products/variants";
import { normalizeProductImages } from "@/lib/products/cover-image";
import {
  buildProductBreadcrumbJsonLd,
  buildProductJsonLd,
  buildProductPageMetadata,
} from "@/lib/seo/product";
import { JsonLd } from "@/components/seo/JsonLd";
import { loadGuestReviewAccess, loadProductReviewSectionData, ProductReviewsSection } from "@/components/reviews/ProductReviewsSection";
import { NecklaceTryOnButton } from "@/components/tryon/NecklaceTryOnButton";
import { isNecklaceTryOnEnabled } from "@/lib/tryon/config";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ yorum?: string; onizleme?: string }>;
};

export const dynamic = "force-dynamic";

const ZODIAC_GALLERY_EXTRAS: { id: string; image_url: string }[] = [
  {
    id: "zodiac-model-1",
    image_url:
      "https://images.pexels.com/photos/10983783/pexels-photo-10983783.jpeg?auto=compress&cs=tinysrgb&w=1200",
  },
  {
    id: "zodiac-detail-1",
    image_url:
      "https://images.pexels.com/photos/1454171/pexels-photo-1454171.jpeg?auto=compress&cs=tinysrgb&w=1200",
  },
];

function isZodiacStoryProduct(slug: string, name: string) {
  const s = slug.toLowerCase();
  const n = name.toLowerCase();
  return s.includes("kova") || s.includes("aquarius") || n.includes("kova") || n.includes("aquarius");
}

function splitDescriptionParagraphs(text: string): string[] {
  return text
    .trim()
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

async function resolveStorefrontProduct(slug: string, wantsPreview: boolean) {
  if (!wantsPreview) return getProductBySlug(slug);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const includeInactive = canAccessAdminPanel(user?.email);
  return getProductBySlug(slug, { includeInactive });
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const wantsPreview = String(sp.onizleme ?? "").trim() === "1";
  const product = await resolveStorefrontProduct(slug, wantsPreview);
  if (!product) notFound();
  const yorum = String(sp.yorum ?? "").trim();
  const meta = buildProductPageMetadata(product);
  if (!yorum || yorum === "1") return meta;
  return {
    ...meta,
    robots: { index: false, follow: false },
    alternates: { canonical: meta.alternates?.canonical },
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const yorumParam = String(sp.yorum ?? "").trim();
  const inviteToken = yorumParam && yorumParam !== "1" ? yorumParam : "";
  const highlightReviewForm = yorumParam === "1" || Boolean(inviteToken);
  const wantsPreview = String(sp.onizleme ?? "").trim() === "1";
  const product = await resolveStorefrontProduct(slug, wantsPreview);
  if (!product) notFound();
  const isInactivePreview = wantsPreview && product.is_active === false;

  const galleryExtras =
    isZodiacStoryProduct(slug, product.name) ? ZODIAC_GALLERY_EXTRAS : [];
  const galleryImages = normalizeProductImages(product.product_images);
  const storyParagraphs = splitDescriptionParagraphs(product.full_description ?? "").map((paragraph) =>
    product.slug === "erkek-316l-kararmaz-celik-jubilee-model-gumus-renk-bileklik"
      ? paragraph.replace("Ürün adındaki form dili, koleksiyon içinde kendine özgü bir yer tutar.", "")
      : paragraph
  ).filter(Boolean);
  const compareAt = product.compare_at_price ? Number(product.compare_at_price) : null;
  const priceNum = Number(product.price);
  const hasRealDiscount = Boolean(compareAt && compareAt > priceNum);
  const discountAmount = hasRealDiscount ? Math.round((compareAt ?? 0) - priceNum) : 0;
  const stockQty = Number(product.stock_quantity ?? 0);
  const categorySlug = product.category?.slug ?? product.categorySlug ?? null;
  const erkekLeaf =
    product.target_audience === "erkek" && categorySlug && isErkekCategorySlug(categorySlug)
      ? categorySlug
      : null;
  const materialLabel = product.material?.trim() ?? "";
  const isOutOfStock = stockQty < 1;
  const physical = product.product_kind !== "gift_card";
  const singleShipping = computeShippingFeeTry(priceNum, { hasPhysicalItems: physical });
  const isStockOne = stockQty === 1;
  const isLowStockBand = stockQty >= 2 && stockQty <= 3;
  const supportMessage = "Merhaba, Zelula’daki bir ürün hakkında bilgi almak istiyorum ✨";
  const whatsappSupportHref = getSupportWhatsAppHref(supportMessage);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const admin = createAdminClient();
  const [favorited, referralCode, traitGroups, shippingPromise, variants, reviewSection, guestAccess, relatedProducts] =
    await Promise.all([
      user?.id ? isProductFavorited(supabase, user.id, product.id) : Promise.resolve(false),
      user?.id ? ensureUserReferralCode(admin, user.id) : Promise.resolve(null),
      resolvePdpTraitGroups(product, admin),
      Promise.resolve(buildPdpShippingPromise()),
      fetchProductVariants(supabase, product.id),
      loadProductReviewSectionData(supabase, { id: product.id, slug: product.slug, name: product.name }, user?.id, {
        highlightForm: highlightReviewForm,
      }),
      inviteToken ? loadGuestReviewAccess(admin, product.id, inviteToken) : Promise.resolve(null),
      fetchRelatedProducts(supabase, {
        id: product.id,
        price: priceNum,
        category_id: product.category_id ?? null,
        collection_id: product.collection_id ?? null,
        target_audience: product.target_audience ?? null,
      }),
    ]);

  const relatedBlock = (
    <RelatedProductsBlock
      items={relatedProducts}
      outOfStock={isOutOfStock}
      categorySlug={product.category?.slug ?? product.categorySlug ?? null}
      categoryName={product.category?.name ?? null}
    />
  );
  return (
    <main className="container-premium pb-44 pt-5 sm:pt-10 md:pb-16">
      {isInactivePreview ? (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span className="font-semibold">Admin önizleme:</span> Bu ürün vitrinde pasif. Ziyaretçiler bu sayfayı görmez.
        </div>
      ) : null}
      <JsonLd
        data={[
          buildProductJsonLd({
            ...product,
            categoryName: product.category?.name ?? null,
            reviewSummary: reviewSection.summary,
          }),
          buildProductBreadcrumbJsonLd({
            ...product,
            categorySlug: product.category?.slug ?? product.categorySlug ?? null,
            categoryName: product.category?.name ?? null,
            targetAudience: product.target_audience ?? null,
          }),
        ]}
      />
     <ProductVariantProvider variants={variants}>
      <ViewItemTracker
        item={{
          product_id: product.id,
          product_name: product.name,
          price: priceNum,
          quantity: 1,
          category: product.category?.name,
          collection: product.collection?.name ?? null,
        }}
      />
      <nav className="text-sm text-stone-600">
        {erkekLeaf ? (
          <>
            <Link href="/erkek" className="transition hover:text-brand-gold-a11y">
              Erkek
            </Link>
            <span className="mx-2 text-stone-500">/</span>
            <Link href={erkekCategoryHref(erkekLeaf)} className="transition hover:text-brand-gold-a11y">
              Erkek {erkekCategoryLabel(erkekLeaf)}
            </Link>
          </>
        ) : (
          <Link href="/urunler" className="transition hover:text-brand-gold-a11y">
            Ürünler
          </Link>
        )}
        <span className="mx-2 text-stone-500">/</span>
        <span className="text-stone-800">{product.name}</span>
      </nav>

      <div className="pdp-page-enter mt-7 grid gap-7 lg:mt-8 lg:grid-cols-[0.95fr_1.15fr] lg:items-start lg:gap-9">
        <section className="mx-auto w-full max-w-[540px] lg:col-start-1 lg:max-w-[450px]">
          <ProductGallery
            images={galleryImages}
            extraImages={galleryExtras}
            fallback="https://picsum.photos/id/15/1200/1200"
            alt={product.name}
          />
        </section>

        <section className="lg:col-start-2 lg:row-start-1 lg:sticky lg:top-24 lg:pt-0.5">
          {(product.featured || product.new_arrival) && (
            <div className="flex flex-wrap items-center gap-2.5">
              {product.featured ? (
                <span
                  className="pdp-badge-in rounded-full border-2 border-brand-gold/60 bg-gradient-to-r from-stone-900 to-stone-800 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#fdf6e9] shadow-[0_6px_16px_rgba(201,168,106,0.26)]"
                  style={{ animationDelay: "0ms" }}
                >
                  Çok Satan
                </span>
              ) : null}
              {product.new_arrival ? (
                <span
                  className="pdp-badge-in rounded-full border-2 border-brand-gold/55 bg-brand-rose/90 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-stone-800 shadow-[0_6px_16px_rgba(201,168,106,0.14)]"
                  style={{ animationDelay: "70ms" }}
                >
                  Yeni
                </span>
              ) : null}
            </div>
          )}

          <div
            className={`flex flex-wrap items-start justify-between gap-3 ${product.featured || product.new_arrival ? "mt-3" : ""}`}
          >
            <h1 className="min-w-0 flex-1 font-serif text-4xl font-light leading-[1.08] tracking-tight text-stone-900 sm:text-5xl">
              {product.name}
            </h1>
            <ProductFavoriteButton
              key={`fav-pdp-${product.id}-${favorited ? "1" : "0"}`}
              variant="inline"
              productId={product.id}
              productSlug={slug}
              initialFavorited={favorited}
              isSignedIn={Boolean(user)}
            />
          </div>

          {product.slug === "erkek-316l-kararmaz-celik-jubilee-model-gumus-renk-bileklik" && (
            <p className="mt-3 text-sm leading-relaxed text-stone-700">
              Jubilee’nin iç içe geçen baklaları, gümüş renkli 316L çeliğe hareket katıyor.
              Tek başına kullanabilir ya da çelik saatinin yanında aynı tonda sade bir yüzükle tamamlayabilirsin.
            </p>
          )}
          {isZodiacStoryProduct(slug, product.name) ? (
            <aside className="mt-8 max-w-xl border-l-[3px] border-brand-gold/60 bg-[#faf8f5]/90 px-5 py-5 sm:px-6 sm:py-5">
              <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-stone-500">Seçilmiş parça</p>
              <p className="mt-3 flex items-start gap-2.5 font-serif text-lg font-light leading-[1.55] text-stone-800 sm:text-xl">
                <Sparkles className="mt-1 size-4 shrink-0 text-brand-gold-a11y sm:size-[1.05rem]" strokeWidth={1.5} aria-hidden />
                Kova burcunun özgür ve vizyoner ruhunu taşıyan bu parça, sıradan bir aksesuardan fazlası: her bakışta
                hatırlanacak duygusal bir bağ kurar. Kendinize veya hayatınızdaki o eşsiz Kovaya, zarafeti ve anlamı
                bir arada sunar.
              </p>
            </aside>
          ) : null}

          {traitGroups.length > 0 ? (
            <div className="mt-4 block w-full">
              <ProductPdpTraitOptions groups={traitGroups} />
            </div>
          ) : null}

          <section className="pdp-reveal-cta mt-6 max-w-none space-y-4 rounded-2xl border border-[#ebe6df] bg-white p-5 shadow-[0_8px_28px_rgba(62,52,38,0.08)] sm:space-y-5 sm:p-6">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-end gap-2.5">
                {hasRealDiscount ? (
                  <span className="text-sm text-stone-500 line-through sm:text-base">{formatTry(compareAt ?? 0)}</span>
                ) : null}
                <p className="text-[2.85rem] font-bold leading-none tracking-tight text-[#7d5f35] sm:text-[3.35rem]">
                  {formatTry(priceNum)}
                </p>
              </div>
              {hasRealDiscount ? (
                <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                  {formatTry(discountAmount)} indirim
                </span>
              ) : null}
              {physical && !isOutOfStock && (
                singleShipping === 0 ? (
                  <p className="text-sm font-medium text-emerald-800">Ücretsiz kargo</p>
                ) : (
                  <div className="space-y-1 text-sm text-stone-700">
                    <p>Kargo {formatTry(singleShipping)} · <strong>Tek ürünle toplam {formatTry(priceNum + singleShipping)}</strong></p>
                    <p className="text-xs text-emerald-800">{formatTry(FREE_SHIPPING_THRESHOLD_TRY)} ve üzeri siparişlerde kargo ücretsiz</p>
                  </div>
                )
              )}
            </div>

            {variants.length > 0 ? <ProductSizeSelector title="Ölçü" /> : null}
            {erkekLeaf === "yuzuk" && variants.some(v => ["10", "11"].includes(String(v.label).trim())) && (
              <RingSizeGuide supportHref={getSupportWhatsAppHref(
                `Merhaba, ${product.name} için yüzük ölçüsü konusunda yardım alabilir miyim?`
              )} />
            )}

            <AddToCartButton
              productId={product.id}
              productName={product.name}
              price={priceNum}
              category={product.category?.name}
              collection={product.collection?.name ?? null}
              stock={product.stock_quantity}
              tone="luxury"
              label="Şimdi satın al"
              secondaryLabel="Sepete Ekle"
              redirectAfterAdd="/sepet"
              productSlug={product.slug}
              className="[&_button]:w-full [&_button]:py-4 [&_button]:text-sm [&_button]:font-bold [&_button]:transition [&_button]:duration-150 [&_button]:ease-in-out [&_button:hover]:scale-[1.01] [&_button:hover]:shadow-[0_14px_28px_rgba(30,24,18,0.24)]"
            />

            {isOutOfStock ? (
              <p className="text-[12px] leading-relaxed text-stone-600">
                {OOS_PDP_CTA_NOTE}{" "}
                <a
                  href="#benzer-urunler"
                  className="font-semibold text-[#8a734f] underline-offset-2 hover:underline"
                >
                  Benzer parçalara git
                </a>
              </p>
            ) : null}

            {isNecklaceTryOnEnabled(product.sku, product.slug) ? (
              <NecklaceTryOnButton
                productName={product.name}
                // TODO: products.try_on_image_url (Supabase)
                necklaceImageUrl={`/tryon/${product.sku}.png`}
              />
            ) : null}

            {!isOutOfStock && (
              <p className="flex items-center gap-2 text-xs text-stone-700">
                <CreditCard className="size-4 shrink-0 text-[#87683a]" aria-hidden />
                Kart veya havale / EFT ile ödeme
              </p>
            )}
            {physical && !isOutOfStock && <ProductPdpShippingCard promise={shippingPromise} />}

            {stockQty > 0 ? (
              <p
                className={`inline-flex w-fit rounded-full px-3 py-1 text-[12px] font-medium ${
                  isStockOne || isLowStockBand
                    ? "border border-amber-200 bg-amber-50 text-amber-800"
                    : "border border-emerald-200 bg-emerald-50 text-emerald-800"
                }`}
              >
                {isStockOne
                  ? STOCK_ONE_PDP_BADGE
                  : isLowStockBand
                    ? `Son ${stockQty} ürün`
                    : "Stokta var"}
              </p>
            ) : (
              <p className="inline-flex w-fit rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-[12px] font-medium text-stone-700">
                {OOS_PDP_BADGE}
              </p>
            )}

            <div className="space-y-2">
              <p className="text-[12px] font-medium text-stone-700">Sorunuz mu var?</p>
              <div className="flex flex-wrap items-center gap-2">
                <TrackedExternalLink
                  href={whatsappSupportHref}
                  eventType="whatsapp_click"
                  location="pdp_support"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ccb9] bg-[#fdfbf8] px-3 py-1.5 text-[11px] font-medium text-stone-800 transition hover:border-[#c6a15b]/60 hover:bg-[#f9f1e4] hover:shadow-[0_8px_18px_rgba(198,161,91,0.18)]"
                >
                  <MessageCircle className="size-3.5 shrink-0 text-[#b8945f]" strokeWidth={1.6} aria-hidden />
                  WhatsApp destek
                </TrackedExternalLink>
                <Link
                  href="/sepet"
                  className="inline-flex items-center rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[11px] font-medium text-stone-700 transition hover:bg-stone-50"
                >
                  Sepeti görüntüle
                </Link>
              </div>
            </div>

            <ProductReferralShare referralCode={referralCode} />
          </section>

        </section>

        <section className="space-y-7 border-t border-brand-gold/20 pt-7 lg:col-start-1 lg:mt-1 sm:space-y-8 sm:pt-8">
          <section>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-brand-gold">
              Bu parça neden özel?
            </h2>
            <div className="mt-5 space-y-4 text-[15px] leading-[1.75] text-stone-700">
              {storyParagraphs.length > 0 ? (
                storyParagraphs.map((para, i) => (
                  <p key={i} className="whitespace-pre-line">
                    {para}
                  </p>
                ))
              ) : (
                <p className="text-stone-600">Ürün detayları yakında eklenecek.</p>
              )}
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            {materialLabel ? (
              <div className="rounded-2xl border border-brand-gold/20 bg-[#fffdfb] p-6 shadow-[0_10px_26px_rgba(70,53,38,0.06)] transition hover:shadow-[0_14px_30px_rgba(70,53,38,0.1)]">
                <h3 className="text-sm font-bold uppercase tracking-[0.16em] text-brand-gold">Materyal</h3>
                <p className="mt-3 text-sm leading-relaxed text-stone-700">
                  <span className="font-medium text-stone-900">{materialLabel}</span> — günlük kullanımda dayanıklılık
                  ve parlaklık için seçildi.
                </p>
              </div>
            ) : null}
            <div className="rounded-2xl border border-brand-gold/20 bg-[#fffdfb] p-6 shadow-[0_10px_26px_rgba(70,53,38,0.06)] transition hover:shadow-[0_14px_30px_rgba(70,53,38,0.1)]">
              <h3 className="text-sm font-bold uppercase tracking-[0.16em] text-brand-gold">Bakım</h3>
              <p className="mt-3 text-sm leading-relaxed text-stone-700">
                Parfüm ve agresif kimyasallardan uzak tutun; yumuşak kuru bezle silerek saklayın. İlk günkü ışıltı
                uzun süre korunur.
              </p>
            </div>
          </section>
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#e6dccf] bg-[#faf7f3] p-6 transition hover:shadow-[0_12px_24px_rgba(70,53,38,0.08)]">
              <h3 className="text-sm font-semibold text-stone-900">Kargo</h3>
              <p className="mt-3 text-sm leading-relaxed text-stone-600">
                Siparişler cumartesi ve pazar hariç 1 iş günü içinde DHL Kargo&apos;ya teslim edilir. Gönderimler
                yalnızca Türkiye içindedir.
              </p>
            </div>
            <div className="rounded-2xl border border-[#e6dccf] bg-[#faf7f3] p-6 transition hover:shadow-[0_12px_24px_rgba(70,53,38,0.08)]">
              <h3 className="text-sm font-semibold text-stone-900">İade</h3>
              <p className="mt-3 text-sm leading-relaxed text-stone-600">
                Teslimattan itibaren 14 gün içinde gerekçe göstermeden iade. Anlaşmalı kargoyla iade ücretsiz.
              </p>
            </div>
          </section>
        </section>
      </div>

      <div className="mt-12 border-t border-brand-gold/20 pt-10">
        {isOutOfStock ? relatedBlock : null}
        <div className={isOutOfStock ? "mt-12" : undefined}>
          <ProductReviewsSection
            productName={product.name}
            productId={product.id}
            productSlug={product.slug}
            reviews={reviewSection.reviews}
            summary={reviewSection.summary}
            userReview={reviewSection.userReview}
            canReview={reviewSection.canReview}
            isLoggedIn={Boolean(user?.id)}
            highlightForm={reviewSection.highlightForm || Boolean(inviteToken && guestAccess?.state !== "invalid")}
            loginNext={reviewSection.loginNext}
            guestAccess={guestAccess}
          />
        </div>
      </div>

      {!isOutOfStock ? relatedBlock : null}

      <ProductStickyBuyBar
        productId={product.id}
        productName={product.name}
        productSlug={product.slug}
        price={priceNum}
        stock={product.stock_quantity}
        category={product.category?.name}
        collection={product.collection?.name ?? null}
        isOutOfStock={isOutOfStock}
        isStockOne={isStockOne}
        isLowStockBand={isLowStockBand}
        stockQty={stockQty}
      />
     </ProductVariantProvider>
    </main>
  );
}

function RelatedProductsBlock({
  items,
  outOfStock,
  categorySlug,
  categoryName,
}: {
  items: Product[];
  outOfStock: boolean;
  categorySlug: string | null;
  categoryName: string | null;
}) {
  if (items.length === 0) {
    const href = categorySlug ? categoryHref(categorySlug) : "/urunler";
    const label = categoryName ? `${categoryName} koleksiyonuna göz at` : "Tüm ürünlere göz at";
    return (
      <section id="benzer-urunler" className="mt-16 scroll-mt-28 border-t border-brand-gold/15 pt-12">
        <h2 className="section-title font-light text-stone-900">
          {outOfStock ? RELATED_TITLE_OOS : RELATED_TITLE_IN_STOCK}
        </h2>
        <p className="mt-2 text-sm font-light text-stone-600">
          Bu parçaya yakın öneri bulunamadı.
        </p>
        <Link
          href={href}
          className="mt-4 inline-flex text-sm font-semibold text-[#8a734f] underline-offset-2 hover:underline"
        >
          {label} →
        </Link>
      </section>
    );
  }

  return (
    <RelatedProductsCarousel
      items={items}
      title={outOfStock ? RELATED_TITLE_OOS : RELATED_TITLE_IN_STOCK}
      subtitle={RELATED_SUBTITLE}
    />
  );
}
