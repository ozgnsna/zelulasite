import Link from "next/link";
import { ProductImage } from "@/components/product/ProductImage";
import { formatTry } from "@/lib/money";
import type { Metadata } from "next";
import { ProductCard } from "@/components/ProductCard";
import { loadFavoriteUiContext } from "@/lib/account/favorite-context";
import { getHomeData, getProductPageHrefByName, getHomeCategoryCards, getProducts } from "@/lib/storefront";
import { pickProductCoverImage } from "@/lib/products/cover-image";
import { ViewItemListTracker } from "@/components/analytics/ViewItemListTracker";
import { FadeIn } from "@/components/home/FadeIn";
import { HomeHeroBannerCarousel } from "@/components/home/HomeHeroBannerCarousel";
import { HomeNewsletter } from "@/components/home/HomeNewsletter";
import { HomeCategoryGrid } from "@/components/home/HomeCategoryGrid";
import { HomeWhyZelula } from "@/components/home/HomeWhyZelula";
import { HomeSocialProof } from "@/components/home/HomeSocialProof";
import { HomeProductRail, HomeProductRailItem } from "@/components/home/HomeProductRail";
import { Suspense } from "react";
import {
  HomeInstagramSection,
  HomeInstagramSectionSkeleton,
} from "@/components/home/HomeInstagramSection";
import { absoluteUrl } from "@/lib/seo/site";

const HOME_TITLE = "Zelula Design | Çelik Kolye, Küpe ve Takı";
const HOME_DESCRIPTION =
  "Paslanmaz çelik kolye, küpe, bileklik ve yüzük seçkisi. Zamansız tasarım, premium ama erişilebilir takı — Zelula Design.";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: absoluteUrl("/") },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: absoluteUrl("/"),
    type: "website",
    locale: "tr_TR",
    siteName: "Zelula Design",
    images: [{ url: "/zelula-logo.png", alt: "Zelula Design" }],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: ["/zelula-logo.png"],
  },
};

type HeroBannerDef = {
  id: string;
  imageSrc: string;
  width: number;
  height: number;
  alt: string;
  href: string;
  objectPosition?: string;
  productName?: string;
};

const HERO_BANNER_DEFS: HeroBannerDef[] = [
  {
    id: "yilbasi",
    imageSrc: "/hero-banner-yilbasi.webp",
    width: 2200,
    height: 1257,
    alt: "Zelula — Hoş Geldin 2027; yılbaşı broş ve küpe ürünleri",
    href: "/urunler?q=Yılbaşı",
    objectPosition: "center center",
  },
  {
    id: "saat-koleksiyonu",
    imageSrc: "/hero-banner-saat.webp",
    width: 1024,
    height: 576,
    alt: "Zelula — Saat Koleksiyonu; altın tonlu çelik saatler",
    href: "/kategori/saat",
    objectPosition: "center center",
  },
  {
    id: "erkek-yuzuk",
    imageSrc: "/hero-banner-erkek-yuzuk.webp",
    width: 2200,
    height: 1465,
    alt: "Zelula — Erkek Yüzük Koleksiyonu; paslanmaz çelik maskülen yüzükler",
    href: "/erkek/yuzuk",
    objectPosition: "left center",
  },
  {
    id: "su-yolu-kolye",
    imageSrc: "/hero-banner-su-yolu-kolye.webp",
    width: 2200,
    height: 1257,
    alt: "Zelula — Su Yolu Kolye Koleksiyonu; zirkon taşlı paslanmaz çelik kolye",
    href: "/urunler/lumiere-stream-zirkon-tasl-gumus-renk-celik-su-yolu-koly",
    productName: "Lumière Stream Zirkon Taşlı Gümüş Renk Çelik Su Yolu Kolye",
    objectPosition: "left center",
  },
];

async function buildHeroBanners() {
  const productNames = [...new Set(HERO_BANNER_DEFS.map((b) => b.productName).filter(Boolean))] as string[];
  const hrefByName = new Map<string, string>();
  await Promise.all(
    productNames.map(async (name) => {
      const href = await getProductPageHrefByName(name);
      if (href) hrefByName.set(name, href);
    }),
  );

  return HERO_BANNER_DEFS.map(({ productName, ...banner }) => ({
    ...banner,
    href: productName ? hrefByName.get(productName) ?? banner.href : banner.href,
  }));
}

async function holidaySelection() {
  // Retire the 2027 campaign at midnight in Istanbul after New Year's Day.
  if (Date.now() >= Date.parse("2027-01-02T00:00:00+03:00")) return [];
  const { products } = await getProducts({ q: "Yılbaşı", includeOutOfStock: false, page: 1, pageSize: 24 });
  const available = products.flatMap(p => {
    const image = pickProductCoverImage(p.product_images);
    return image.url && Number(p.price) > 0 ? [{ p, image }] : [];
  });
  const picks: typeof available = [];
  for (const category of ["kupe", "bros", "kupe", "bros"]) {
    const index = available.findIndex(({ p }) => p.category?.slug === category || p.slug.endsWith("-" + category));
    if (index >= 0) picks.push(...available.splice(index, 1));
  }
  return [...picks, ...available].slice(0, 4);
}

export default async function HomePage() {
  const [{ bestSellers, newArrivals }, { isSignedIn, favoriteIds }, heroBanners, categoryCards, holiday] =
    await Promise.all([getHomeData(), loadFavoriteUiContext(), buildHeroBanners(), getHomeCategoryCards(), holidaySelection()]);

  const newArrivalItems = newArrivals.map((p) => ({
    product_id: p.id,
    product_name: p.name,
    price: Number(p.price),
    quantity: 1,
    category: p.category?.name,
    collection: p.collection?.name ?? null,
  }));
  const bestSellerItems = bestSellers.map((p) => ({
    product_id: p.id,
    product_name: p.name,
    price: Number(p.price),
    quantity: 1,
    category: p.category?.name,
    collection: p.collection?.name ?? null,
  }));

  const newSlice = newArrivals.slice(0, 8);
  const kombinSlice = bestSellers.slice(0, 8);
  const categoryGridItems = categoryCards.map((card) => ({
    label: card.label,
    href: card.href,
    image: card.image,
  }));

  return (
    <main className="bg-[#faf8f5] pb-20">
      <h1 className="sr-only">Zelula Design — çelik kolye, küpe ve takı</h1>
      <ViewItemListTracker listName="Homepage New Arrivals" listId="home_new_arrivals" items={newArrivalItems} />
      <ViewItemListTracker listName="Homepage Best Sellers" listId="home_best_sellers" items={bestSellerItems} />

      <HomeHeroBannerCarousel banners={holiday.length ? heroBanners : heroBanners.filter(b => b.id !== "yilbasi")} />

      {holiday.length > 0 && (
        <section aria-labelledby="holiday-title" className="container-premium py-5 sm:py-8">
          <div className="rounded-3xl bg-[linear-gradient(120deg,#102f2b,#153e35_55%,#0d2825)] p-4 text-[#fffaf0] sm:p-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.25em] text-[#f5d6ab]">✦ 2027 ✦</p>
                <h2 id="holiday-title" className="mt-1 font-serif text-2xl sm:text-4xl">Yılbaşı seçkisi</h2>
              </div>
              <Link href="/urunler?q=Yılbaşı" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#fff7ea] px-4 text-sm font-medium text-[#16382f] hover:bg-white">
                Tümünü gör <span aria-hidden>→</span>
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4 sm:gap-5">
              {holiday.map(({ p, image }) => (
                <Link key={p.id} href={`/urunler/${p.slug}`} className="group min-w-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4">
                  <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-white">
                    <ProductImage src={image.url} derivativeWidths={image.derivativeWidths} alt="" fill
                      sizes="(max-width: 639px) 42vw, (max-width: 1280px) 22vw, 280px"
                      className="object-contain motion-safe:transition-transform motion-safe:group-hover:scale-105" />
                  </div>
                  <p className="mt-2 line-clamp-2 min-h-10 text-sm leading-5 group-hover:underline">{p.name}</p>
                  <p className="mt-1 text-sm font-semibold text-[#f5d6ab]">{formatTry(Number(p.price))}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
      {categoryGridItems.length > 0 && (
        <nav aria-label="Kategorilere hızlı erişim" className="container-premium flex flex-wrap justify-center gap-2 py-4">
          {categoryGridItems.map(({ label, href }) => (
            <Link key={href} href={href} className="inline-flex min-h-11 items-center rounded-full border border-[#d9cbb8] bg-white px-4 text-sm text-stone-800 hover:border-stone-600">
              {label}
            </Link>
          ))}
        </nav>
      )}

      <FadeIn delay={0.02}>
        <section className="border-t border-[#ebe6df] bg-[#fffdfb] py-10 sm:py-16">
          <div className="container-premium">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.32em] text-stone-600">Yeni</p>
                <h2 className="mt-2 font-serif text-2xl font-light tracking-tight text-stone-900 sm:text-3xl">
                  Yeni gelenler
                </h2>
              </div>
              <Link
                href="/urunler?sirala=newest"
                className="inline-flex min-h-11 items-center text-[11px] font-medium uppercase tracking-[0.2em] text-stone-600 underline-offset-4 transition hover:text-stone-800 hover:underline"
              >
                Tümünü gör
              </Link>
            </div>
            <HomeProductRail className="mt-6 sm:mt-10">
              {newSlice.map((p) => (
                <HomeProductRailItem key={p.id}>
                  <ProductCard
                    id={p.id}
                    slug={p.slug}
                    name={p.name}
                    imageUrl={pickProductCoverImage(p.product_images, "https://picsum.photos/id/99/900/900").url}
                    derivativeWidths={pickProductCoverImage(p.product_images, "https://picsum.photos/id/99/900/900").derivativeWidths}
                    price={Number(p.price)}
                    compareAtPrice={p.compare_at_price ? Number(p.compare_at_price) : null}
                    category={p.category?.name}
                    collection={p.collection?.name ?? null}
                    imageForward
                    imageEmphasis="high"
                    conversionOverlay
                    badges={{ bestseller: Boolean(p.featured), new: true }}
                    isSignedIn={isSignedIn}
                    initialFavorited={favoriteIds.has(p.id)}
                  />
                </HomeProductRailItem>
              ))}
            </HomeProductRail>
          </div>
        </section>
      </FadeIn>

      <FadeIn delay={0.03}>
        <section className="container-premium py-14 sm:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-[11px] font-medium uppercase tracking-[0.32em] text-stone-600">Alışverişe başla</p>
            <h2 className="mt-3 font-serif text-2xl font-light tracking-tight text-stone-900 sm:text-3xl">
              Kategoriler
            </h2>
            <p className="mt-2 text-sm font-light text-stone-600">İhtiyacın olan parçayı tek dokunuşla seç.</p>
          </div>
          <div className="mt-10">
            <HomeCategoryGrid items={categoryGridItems} />
          </div>
        </section>
      </FadeIn>

      <FadeIn delay={0.05}>
        <section className="container-premium py-14 sm:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-[11px] font-medium uppercase tracking-[0.32em] text-stone-600">Stil</p>
            <h2 className="mt-3 font-serif text-2xl font-light tracking-tight text-stone-900 sm:text-3xl">
              Kombinini tamamla
            </h2>
            <p className="mt-2 text-sm font-light text-stone-600">Günlük ve özel anlara uyumlu seçkiler.</p>
          </div>
          <HomeProductRail className="mt-6 sm:mt-10">
            {kombinSlice.map((p) => (
              <HomeProductRailItem key={p.id}>
                <div className="h-full transition-[transform,box-shadow] duration-200 ease-out motion-safe:hover:scale-[1.02] motion-safe:hover:shadow-[0_20px_48px_rgba(55,48,40,0.12)]">
                  <ProductCard
                    id={p.id}
                    slug={p.slug}
                    name={p.name}
                    imageUrl={pickProductCoverImage(p.product_images, "https://picsum.photos/id/90/900/900").url}
                    derivativeWidths={pickProductCoverImage(p.product_images, "https://picsum.photos/id/90/900/900").derivativeWidths}
                    price={Number(p.price)}
                    compareAtPrice={p.compare_at_price ? Number(p.compare_at_price) : null}
                    category={p.category?.name}
                    collection={p.collection?.name ?? null}
                    imageForward
                    imageEmphasis="high"
                    conversionOverlay
                    badges={{ bestseller: Boolean(p.featured), new: p.new_arrival }}
                    className="h-full border-[#e8e2d9] shadow-[0_12px_36px_rgba(55,48,40,0.08)]"
                    isSignedIn={isSignedIn}
                    initialFavorited={favoriteIds.has(p.id)}
                  />
                </div>
              </HomeProductRailItem>
            ))}
          </HomeProductRail>
        </section>
      </FadeIn>

      <HomeWhyZelula />

      <FadeIn delay={0.02}>
        <HomeSocialProof />
      </FadeIn>

      <Suspense fallback={<HomeInstagramSectionSkeleton />}>
        <HomeInstagramSection />
      </Suspense>

      <FadeIn delay={0.05}>
        <HomeNewsletter />
      </FadeIn>
    </main>
  );
}
