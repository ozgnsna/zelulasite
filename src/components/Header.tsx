import { getDetailedCart } from "@/lib/cart";
import { FREE_SHIPPING_THRESHOLD_TRY } from "@/lib/free-shipping";
import { createClient } from "@/lib/supabase/server";
import { CartDrawer } from "@/components/CartDrawer";
import { getCartUpsellProducts } from "@/lib/storefront";
import { pickProductCoverImageUrl } from "@/lib/products/cover-image";
import { HeaderShell } from "@/components/header/HeaderShell";
import { cookies } from "next/headers";
import { IMPERSONATION_COOKIE, resolveImpersonationState } from "@/lib/admin/impersonation";

/** Logo: `public/zelula-logo-header.svg` — transparent header mark. */

function greetingFirstNameFromProfile(fullName: string | null | undefined): string | null {
  const t = (fullName ?? "").trim();
  if (!t) return null;
  const first = t.split(/\s+/).filter(Boolean)[0];
  return first ?? null;
}

type HeaderModel = {
  isLoggedIn: boolean;
  greetingFirstName: string | null;
  impersonationActive: boolean;
  count: number;
  drawerLines: Array<{
    productId: string;
    slug: string;
    name: string;
    imageUrl: string;
    quantity: number;
    price: number;
  }>;
  drawerUpsellItems: Array<{
    id: string;
    slug: string;
    name: string;
    price: number;
    imageUrl: string;
    stock: number;
  }>;
};

const emptyHeader: HeaderModel = {
  isLoggedIn: false,
  greetingFirstName: null,
  impersonationActive: false,
  count: 0,
  drawerLines: [],
  drawerUpsellItems: [],
};

export async function Header() {
  let model: HeaderModel = emptyHeader;

  try {
    const cookieStore = await cookies();
    const supabase = await createClient();
    const [{ data: { user } }, { lines, subtotal }] = await Promise.all([
      supabase.auth.getUser(),
      getDetailedCart(),
    ]);
    const { sessionActive: impersonationActive } = await resolveImpersonationState(
      cookieStore.get(IMPERSONATION_COOKIE)?.value,
      user?.id,
    );

    let greetingFirstName: string | null = null;
    if (user) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      greetingFirstName = greetingFirstNameFromProfile(profile?.full_name);
    }
    const count = lines.reduce((sum, x) => sum + x.quantity, 0);
    const drawerLines = lines.map((line) => ({
      productId: line.product.id,
      slug: line.product.slug,
      name: line.product.name,
      imageUrl: pickProductCoverImageUrl(line.product.product_images, "https://picsum.photos/id/99/600/600"),
      quantity: line.quantity,
      price: Number(line.product.price),
    }));
    const upsellProducts =
      lines.length === 0
        ? []
        : await getCartUpsellProducts(
            lines.map((line) => ({
              id: line.product.id,
              name: line.product.name,
              categoryName: line.product.category?.name,
              collectionId: line.product.collection?.id ?? null,
              material: line.product.material,
              color: line.product.color,
              price: Number(line.product.price),
            })),
            3,
            lines.some(({ product }) => product.product_kind !== "gift_card")
              ? Math.max(0, FREE_SHIPPING_THRESHOLD_TRY - subtotal) : 0,
          );
    const drawerUpsellItems = upsellProducts.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      price: Number(p.price),
      imageUrl: pickProductCoverImageUrl(p.product_images, "https://picsum.photos/id/90/900/900"),
      stock: p.stock_quantity,
    }));

    model = {
      isLoggedIn: Boolean(user),
      greetingFirstName,
      impersonationActive,
      count,
      drawerLines,
      drawerUpsellItems,
    };
  } catch {
    model = emptyHeader;
  }

  return (
    <header className="overflow-visible bg-white">
      <HeaderShell
        isLoggedIn={model.isLoggedIn}
        greetingFirstName={model.greetingFirstName}
        impersonationActive={model.impersonationActive}
        cartSlot={
          <CartDrawer count={model.count} lines={model.drawerLines} upsellItems={model.drawerUpsellItems} />
        }
      />
    </header>
  );
}
