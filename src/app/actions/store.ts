"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { getCartItems, reconcileCartCookie, setCartItems } from "@/lib/cart";
import { fetchProductVariants, fetchVariantsForProducts } from "@/lib/products/variants";
import type { CartItem, ProductVariant } from "@/lib/types";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { initializePayment } from "@/lib/payments/provider";
import {
  getMissingQnbCredentialEnvNames,
  getQnbFlowDebugMeta,
  getQnbPaymentConfig,
  isBankReviewMode,
} from "@/lib/payments/qnb-finansbank";
import { isCheckoutHandoffDebugEnabled, isPaymentFlowDebugEnabled, logPayment } from "@/lib/payments/logger";
import { applyGiftCardToOrder, releaseGiftCardHoldsForOrder } from "@/lib/gift-cards/redeem";
import { computeInstagramFollowerDiscount } from "@/lib/promo-instagram";
import { getUserLoyaltyBalance } from "@/lib/loyalty/balance";
import { pickCheckoutReferrer, ZELULA_REFERRAL_COOKIE } from "@/lib/referral/server";
import { LEGAL_CONTRACT_VERSION } from "@/lib/legal/legal-content";
import { buildLegalSnapshot } from "@/lib/legal/legal-snapshot";
import { notifyAdminOrderEventWithResult } from "@/lib/notifications/order-admin";
import { sendCustomerOrderEmail } from "@/lib/notifications/order-customer";
import { getBankTransferDetails } from "@/lib/bank-transfer";
import { completeGiftCardFullyCoveredOrder } from "@/lib/payments/order-status";
import { normalizeEmailInput } from "@/lib/account/email-input";
import { normalizeTurkishFullName } from "@/lib/account/turkish-full-name";
import { isValidTurkishMobileDigits, normalizeTurkishMobileInput } from "@/lib/account/turkish-mobile-phone";
import { computeShippingFeeTry } from "@/lib/free-shipping";

/** ZLL0001… atomik sıra; migration / RPC yoksa eski uzun format. */
async function allocateOrderNumber(admin: ReturnType<typeof createAdminClient>): Promise<string> {
  const { data, error } = await admin.rpc("next_order_public_number");
  if (!error && data != null) {
    const s = typeof data === "string" ? data : String(data);
    if (/^ZLL\d+$/.test(s.trim())) return s.trim();
  }
  return `ZL-${Date.now()}-${randomBytes(4).toString("hex")}`;
}

function clientIpFromHeaders(h: Headers): string {
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 39);
  }
  const real = h.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 39);
  return "127.0.0.1";
}

function resolveSiteUrl(h: Headers): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  const proto = h.get("x-forwarded-proto")?.trim() || "https";
  const host = h.get("x-forwarded-host")?.trim() || h.get("host")?.trim() || "";
  if (!host) return "http://localhost:3000";
  return `${proto}://${host}`.replace(/\/+$/, "");
}

/** Yasal kayıt için: XFF ilk IP, yoksa X-Real-IP, yoksa null. */
function legalIpFromHeaders(h: Headers): string | null {
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const real = h.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 128);
  return null;
}

function safeLegalUserAgent(h: Headers): string | null {
  const raw = h.get("user-agent")?.trim();
  if (!raw) return null;
  const cut = raw.slice(0, 255);
  return cut.length > 0 ? cut : null;
}

const LEGAL_CHECKOUT_ACK_ERROR =
  "Devam etmek için mesafeli satış sözleşmesi, ön bilgilendirme formu ve gizlilik politikasını onaylamalısınız.";

export type AddToCartResult = { ok: true; reused?: boolean } | { ok: false; error: string };

/** Aynı satır = aynı ürün + aynı varyant (varyantsızsa variantId boş). */
function sameCartLine(item: CartItem, productId: string, variantId?: string): boolean {
  return item.productId === productId && (item.variantId ?? "") === (variantId ?? "");
}

export async function addToCart(productId: string, variantId?: string, intent?: "buy-now"): Promise<AddToCartResult> {
  try {
  await reconcileCartCookie();
  const cart = await getCartItems();
  const admin = createAdminClient();
  const { data: p, error } = await admin
    .from("products")
    .select("id,stock_quantity,is_active,product_kind")
    .eq("id", productId)
    .maybeSingle();
  if (error || !p || !p.is_active) {
    revalidatePath("/sepet");
    revalidatePath("/");
    return { ok: false, error: "Ürün bulunamadı veya satışta değil." };
  }
  if (p.product_kind === "gift_card") {
    revalidatePath("/sepet");
    revalidatePath("/");
    return { ok: false, error: "Hediye kartı için lütfen hediye kartı sayfasını kullanın." };
  }

  const variants = await fetchProductVariants(admin, productId);
  let chosenVariantId: string | undefined;
  let variantLabel: string | undefined;
  let stock: number;
  if (variants.length > 0) {
    if (!variantId) {
      revalidatePath("/sepet");
      revalidatePath("/");
      return { ok: false, error: "Lütfen önce bir ölçü/varyant seçin." };
    }
    const variant = variants.find((v) => v.id === variantId);
    if (!variant) {
      revalidatePath("/sepet");
      revalidatePath("/");
      return { ok: false, error: "Seçilen ölçü artık mevcut değil. Lütfen tekrar seçin." };
    }
    chosenVariantId = variant.id;
    variantLabel = variant.label;
    stock = variant.stock_quantity;
  } else {
    stock = Math.max(0, Math.floor(Number(p.stock_quantity ?? 0)));
  }

  if (stock < 1) {
    revalidatePath("/sepet");
    revalidatePath("/");
    return { ok: false, error: "Bu ürün için stok bulunmuyor." };
  }
  const existing = cart.find((i) => sameCartLine(i, productId, chosenVariantId));
  const currentQty = existing?.quantity ?? 0;
  if (intent === "buy-now" && currentQty > 0 && currentQty <= stock) {
    return { ok: true, reused: true };
  }
  if (currentQty + 1 > stock) {
    revalidatePath("/sepet");
    revalidatePath("/");
    return { ok: false, error: "Stoktan fazla adet sepete eklenemez." };
  }
  if (existing) {
    existing.quantity += 1;
    existing.variantLabel = variantLabel;
  } else {
    cart.push({ productId, quantity: 1, variantId: chosenVariantId, variantLabel });
  }
  await setCartItems(cart);
  revalidatePath("/sepet");
  revalidatePath("/");
  return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sepete eklenemedi.";
    return { ok: false, error: message };
  }
}

export async function updateCartItem(productId: string, quantity: number, variantId?: string) {
  await reconcileCartCookie();
  const cart = await getCartItems();
  const supabase = await createClient();
  let stock = 0;
  if (variantId) {
    const variants = await fetchProductVariants(supabase, productId);
    const variant = variants.find((v) => v.id === variantId);
    stock = variant ? variant.stock_quantity : 0;
  } else {
    const { data: p } = await supabase
      .from("products")
      .select("stock_quantity,is_active")
      .eq("id", productId)
      .maybeSingle();
    stock = p && p.is_active ? Math.max(0, Math.floor(Number(p.stock_quantity ?? 0))) : 0;
  }
  const desiredRaw = Number(quantity);
  const desired = Number.isFinite(desiredRaw) ? Math.trunc(desiredRaw) : 0;
  const capped = desired <= 0 ? 0 : Math.min(Math.max(1, desired), stock);
  const next = cart
    .map((i) => (sameCartLine(i, productId, variantId) ? { ...i, quantity: capped } : i))
    .filter((i) => i.quantity > 0);
  await setCartItems(next);
  revalidatePath("/sepet");
  revalidatePath("/");
}

export async function clearCart() {
  await setCartItems([]);
  revalidatePath("/sepet");
}

function trimOptionalText(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (!t) return undefined;
  return t.slice(0, maxLen);
}

function digitsOnly(v: unknown, maxLen: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/\D/g, "").slice(0, maxLen);
}

type CheckoutInvoiceType = "individual" | "sole" | "company";

function resolveOrderInvoiceFields(data: {
  invoice_type: CheckoutInvoiceType;
  invoice_full_name?: string;
  invoice_tc_identity_no?: string;
  invoice_company_name?: string;
  invoice_tax_no?: string;
  invoice_tax_office?: string;
}) {
  if (data.invoice_type === "sole") {
    return {
      invoice_type: "sole" as const,
      invoice_full_name: data.invoice_full_name ?? null,
      invoice_tc_identity_no: data.invoice_tc_identity_no ?? null,
      invoice_company_name: null,
      invoice_tax_no: null,
      invoice_tax_office: data.invoice_tax_office ?? null,
    };
  }
  if (data.invoice_type === "company") {
    return {
      invoice_type: "company" as const,
      invoice_full_name: null,
      invoice_tc_identity_no: null,
      invoice_company_name: data.invoice_company_name ?? null,
      invoice_tax_no: data.invoice_tax_no ?? null,
      invoice_tax_office: data.invoice_tax_office ?? null,
    };
  }
  const tc = (data.invoice_tc_identity_no ?? "").trim();
  return {
    invoice_type: "individual" as const,
    invoice_full_name: data.invoice_full_name ?? null,
    invoice_tc_identity_no: tc.length === 11 ? tc : "11111111111",
    invoice_company_name: null,
    invoice_tax_no: null,
    invoice_tax_office: null,
  };
}

const checkoutSchema = z
  .object({
  customer_name: z
    .string()
    .min(2, "Lütfen ad soyad bilgisi girin.")
    .transform((s) => normalizeTurkishFullName(s)),
  email: z.preprocess(
    (v) => normalizeEmailInput(typeof v === "string" ? v : ""),
    z.string().email("Geçerli bir e-posta adresi girin."),
  ),
  phone: z
    .string()
    .transform((s) => normalizeTurkishMobileInput(s))
    .refine((d) => isValidTurkishMobileDigits(d), "Geçerli bir telefon numarası gir"),
  address_line: z.string().min(5, "Lütfen açık adresinizi yazın.").max(500),
  city: z.string().min(2, "İl bilgisi gerekli."),
  district: z.string().min(2, "İlçe bilgisi gerekli."),
  postal_code: z.string().min(4, "Posta kodu en az 4 karakter olmalı."),
  delivery_note: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().slice(0, 300) : ""),
    z.string().max(300),
  ),
  promo_code: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().slice(0, 64) : ""),
    z.string().max(64),
  ),
  payment_method: z.enum(["card", "bank_transfer"]).default("card"),
  invoice_type: z.preprocess((v) => {
    const s = String(v ?? "individual").trim().toLowerCase();
    if (s === "sole" || s === "company") return s;
    return "individual";
  }, z.enum(["individual", "sole", "company"])),
  invoice_full_name: z.preprocess(
    (v) => {
      const t = trimOptionalText(v, 200);
      return t ? normalizeTurkishFullName(t) : undefined;
    },
    z.string().min(2).max(200).optional(),
  ),
  invoice_tc_identity_no: z.preprocess(
    (v) => {
      const d = digitsOnly(v, 11);
      return d || undefined;
    },
    z.string().optional(),
  ),
  invoice_company_name: z.preprocess(
    (v) => trimOptionalText(v, 200),
    z.string().min(2).max(200).optional(),
  ),
  invoice_tax_no: z.preprocess(
    (v) => {
      const d = digitsOnly(v, 10);
      return d || undefined;
    },
    z.string().optional(),
  ),
  invoice_tax_office: z.preprocess(
    (v) => trimOptionalText(v, 120),
    z.string().min(2).max(120).optional(),
  ),
})
  .superRefine((data, ctx) => {
    if (data.invoice_type === "sole") {
      if (!data.invoice_full_name) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Şahıs şirketi için ad soyad gerekli.",
          path: ["invoice_full_name"],
        });
      }
      if (!/^\d{11}$/.test(data.invoice_tc_identity_no ?? "")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Lütfen geçerli bir T.C. kimlik numarası giriniz.",
          path: ["invoice_tc_identity_no"],
        });
      }
      if (!data.invoice_tax_office) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Vergi dairesi gerekli.",
          path: ["invoice_tax_office"],
        });
      }
    }
    if (data.invoice_type === "company") {
      if (!data.invoice_company_name) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Şirket ünvanı gerekli.",
          path: ["invoice_company_name"],
        });
      }
      if (!/^\d{10}$/.test(data.invoice_tax_no ?? "")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Lütfen geçerli bir vergi numarası giriniz.",
          path: ["invoice_tax_no"],
        });
      }
      if (!data.invoice_tax_office) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Vergi dairesi gerekli.",
          path: ["invoice_tax_office"],
        });
      }
    }
  });

export async function previewPromoDiscount(subtotal: number, rawCode: string) {
  return computeInstagramFollowerDiscount(subtotal, rawCode);
}

export async function createCheckout(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const entries = Object.fromEntries(formData.entries());
  const ackDistance = entries.accept_distance_sales === "on";
  const ackPre = entries.accept_pre_contract_info === "on";
  const ackKvkk = entries.kvkk_consent === "on";
  if (!ackDistance || !ackPre || !ackKvkk) {
    return { ok: false, error: LEGAL_CHECKOUT_ACK_ERROR };
  }

  const emailFromForm = normalizeEmailInput(String(entries.email ?? ""));
  const emailFromAccount = normalizeEmailInput(String(user?.email ?? ""));
  if (!emailFromForm && emailFromAccount) {
    entries.email = emailFromAccount;
  }

  const parsed = checkoutSchema.safeParse(entries);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Form bilgileri eksik." };
  }

  await reconcileCartCookie();
  const cart = await getCartItems();
  if (cart.length === 0) return { ok: false, error: "Sepetiniz boş. Lütfen ürün ekleyin." };
  const ids = cart.map((x) => x.productId);
  const admin = createAdminClient();
  const { data: productRows, error: productsError } = await admin
    .from("products")
    .select("id,name,price,is_active,stock_quantity,product_kind")
    .in("id", ids);
  if (productsError || !productRows) {
    return { ok: false, error: "Ürün bilgileri alınamadı. Sayfayı yenileyip tekrar deneyin." };
  }
  const productById = new Map(productRows.map((r) => [r.id, r]));
  const variantsByProduct = await fetchVariantsForProducts(admin, ids);
  const chosenVariantByLine = new Map<CartItem, ProductVariant>();

  for (const line of cart) {
    const p = productById.get(line.productId);
    if (!p) {
      return {
        ok: false,
        error: "Sepetinizde artık bulunmayan ürünler var. Sepeti güncelleyip tekrar deneyin.",
      };
    }
    if (!p.is_active) {
      return {
        ok: false,
        error: "Sepetinizde satışa kapalı ürünler var. Sepet sayfasından kaldırıp tekrar deneyin.",
      };
    }
    if (p.product_kind === "gift_card") {
      if (!line.giftCard?.recipientEmail) {
        return {
          ok: false,
          error: "Hediye kartı alıcı e-postası eksik. Lütfen hediye kartı sayfasından tekrar ekleyin.",
        };
      }
      if (line.quantity > 1) {
        return {
          ok: false,
          error: "Hediye kartı satırlarında adet 1 olmalıdır.",
        };
      }
      continue;
    }
    const productVariants = variantsByProduct.get(line.productId) ?? [];
    if (productVariants.length > 0) {
      const variant = line.variantId ? productVariants.find((v) => v.id === line.variantId) : undefined;
      if (!variant) {
        return {
          ok: false,
          error: "Sepetinizdeki bir ürünün ölçüsü artık geçerli değil. Ürün sayfasından tekrar seçin.",
        };
      }
      if (variant.stock_quantity < line.quantity) {
        return {
          ok: false,
          error: "Bir veya daha fazla ölçü için stok yetersiz. Miktarları güncelleyip tekrar deneyin.",
        };
      }
      chosenVariantByLine.set(line, variant);
      continue;
    }
    const available = Math.max(0, Math.floor(Number(p.stock_quantity ?? 0)));
    if (available < line.quantity) {
      return {
        ok: false,
        error: "Bir veya daha fazla ürün için stok yetersiz. Miktarları güncelleyip tekrar deneyin.",
      };
    }
  }

  let subtotal = 0;
  const orderItems = cart.map((line) => {
    const p = productById.get(line.productId)!;
    subtotal += Number(p.price) * line.quantity;
    const unit = Number(Number(p.price).toFixed(2));
    const lineTotal = Number((Number(p.price) * line.quantity).toFixed(2));
    const variant = chosenVariantByLine.get(line);
    return {
      product_id: p.id,
      quantity: line.quantity,
      unit_price: unit,
      total_price: lineTotal,
      variant_id: variant?.id ?? null,
      variant_label: variant?.label ?? null,
      gift_card_meta: line.giftCard
        ? {
            denominationId: line.giftCard.denominationId,
            recipientEmail: line.giftCard.recipientEmail,
            recipientName: line.giftCard.recipientName ?? null,
            personalMessage: line.giftCard.personalMessage ?? null,
          }
        : null,
    };
  });
  const cookieStore = await cookies();
  const referralCode = cookieStore.get(ZELULA_REFERRAL_COOKIE)?.value ?? null;

  const hasPhysicalItems = cart.some((line) => {
    const p = productById.get(line.productId);
    return p?.product_kind !== "gift_card";
  });
  const shipping = computeShippingFeeTry(subtotal, { hasPhysicalItems });
  const useLoyaltyRedeem = String(formData.get("loyalty_redeem") ?? "") === "on";
  let loyaltyRedeemPoints = 0;
  let loyaltyDiscount = 0;
  if (useLoyaltyRedeem) {
    if (!user?.id) {
      return { ok: false, error: "Zelula Puan kullanmak için giriş yapmalısın." };
    }
    const balance = await getUserLoyaltyBalance(admin, user.id);
    if (balance <= 0) {
      return { ok: false, error: "Kullanılabilir Zelula Puanın yetersiz." };
    }
    const loyaltyDiscountByPoints = balance * 0.5;
    const loyaltyDiscountByCartRule = subtotal * 0.5;
    loyaltyDiscount = Math.max(0, Math.min(subtotal, loyaltyDiscountByPoints, loyaltyDiscountByCartRule));
    if (loyaltyDiscount <= 0) {
      return { ok: false, error: "Bu sepet için Zelula Puan indirimi uygulanamıyor." };
    }
    loyaltyRedeemPoints = Math.min(balance, Math.ceil(loyaltyDiscount * 2));
  }

  const promoRaw = parsed.data.promo_code;
  let promoDiscount = 0;
  let promoLabel: string | null = null;
  const promoBaseSubtotal = Math.max(0, subtotal - loyaltyDiscount);
  if (promoRaw) {
    const d = computeInstagramFollowerDiscount(promoBaseSubtotal, promoRaw);
    if (!d.ok) {
      return { ok: false, error: d.error };
    }
    promoDiscount = d.discountAmount;
    promoLabel = d.label;
  }

  const discountAmount = promoDiscount + loyaltyDiscount;
  const discountLabel = [promoLabel, loyaltyDiscount > 0 ? "Zelula Puan" : null].filter(Boolean).join(" · ") || null;
  const total = Math.max(0, subtotal + shipping - discountAmount);
  const orderNumber = await allocateOrderNumber(admin);
  const referralAttribution = await pickCheckoutReferrer({
    admin,
    buyerUserId: user?.id ?? null,
    referralCode,
  });

  const requestHeaders = await headers();
  const legalAcceptedAt = new Date().toISOString();
  const legalSnapshot = buildLegalSnapshot(legalAcceptedAt);
  const legalContractHash = createHash("sha256").update(JSON.stringify(legalSnapshot)).digest("hex");
  const legalIp = legalIpFromHeaders(requestHeaders);
  const legalUserAgent = safeLegalUserAgent(requestHeaders);
  const paymentMethod = parsed.data.payment_method;
  const isBankTransfer = paymentMethod === "bank_transfer";
  const isMissingColumnError = (message: string) => {
    const msgLower = message.toLowerCase();
    return (
      (/column/i.test(message) && /does not exist|undefined column/i.test(message)) ||
      /could not find.*column/i.test(msgLower) ||
      /schema cache/i.test(msgLower)
    );
  };
  const baseOrderInsert = {
    user_id: user?.id ?? null,
    order_number: orderNumber,
    customer_name: parsed.data.customer_name,
    email: parsed.data.email,
    phone: parsed.data.phone,
    subtotal: Number(subtotal.toFixed(2)),
    discount_amount: Number(discountAmount.toFixed(2)),
    discount_label: discountLabel,
    total: Number(total.toFixed(2)),
    currency: "TRY",
    payment_status: "pending",
    order_status: "pending",
    payment_provider: isBankTransfer ? "bank_transfer" : "paytr",
    shipping_address_json: {
      address_line: parsed.data.address_line,
      city: parsed.data.city,
      district: parsed.data.district,
      postal_code: parsed.data.postal_code,
      delivery_note: parsed.data.delivery_note || null,
    },
    ...resolveOrderInvoiceFields(parsed.data),
  };
  const extendedOrderInsert = {
    ...baseOrderInsert,
    loyalty_redeem_points: loyaltyRedeemPoints,
    referrer_user_id: referralAttribution.referrerUserId,
    referral_code: referralAttribution.referralCode,
    accept_distance_sales: true,
    accept_pre_contract_info: true,
    kvkk_consent: true,
    kvkk_consent_at: legalAcceptedAt,
    marketing_consent:
      entries.marketing_consent === "on" || entries.marketing_consent === "true",
    legal_accepted_at: legalAcceptedAt,
    legal_contract_version: LEGAL_CONTRACT_VERSION,
    legal_contract_snapshot: legalSnapshot,
    legal_contract_hash: legalContractHash,
    legal_ip: legalIp,
    legal_user_agent: legalUserAgent,
  };
  const slimOrderInsert = {
    user_id: user?.id ?? null,
    order_number: orderNumber,
    customer_name: parsed.data.customer_name,
    email: parsed.data.email,
    phone: parsed.data.phone,
    total: Number(total.toFixed(2)),
    payment_status: "pending",
    order_status: "pending",
    payment_provider: isBankTransfer ? "bank_transfer" : "paytr",
  };

  let { data: order, error } = await admin
    .from("orders")
    .insert(extendedOrderInsert)
    .select("*")
    .single();

  if (error) {
    if (isMissingColumnError(error.message ?? "")) {
      const retry = await admin.from("orders").insert(baseOrderInsert).select("*").single();
      order = retry.data ?? null;
      error = retry.error;
      if (error && isMissingColumnError(error.message ?? "")) {
        const retrySlim = await admin.from("orders").insert(slimOrderInsert).select("*").single();
        order = retrySlim.data ?? null;
        error = retrySlim.error;
      }
    }
  }

  // TODO(emails): Sipariş onayı e-postası eklendiğinde `legal_contract_snapshot` PDF ekine dönüştürülebilir.

  if (error || !order) {
    const msg = error?.message ?? "";
    const code = error?.code ?? "";
    logPayment("error", "Order creation failed before payment init.", {
      code,
      message: msg,
      details: error?.details,
      hint: error?.hint,
    });
    const msgLower = msg.toLowerCase();
    const isMissingColumn = isMissingColumnError(msg);
    const isUniqueViolation = code === "23505" || /duplicate key|unique constraint/i.test(msg);
    const isRlsOrPrivilege =
      code === "42501" ||
      /row-level security|violates row-level security|permission denied/i.test(msgLower);
    const isForeignKey =
      code === "23503" || /foreign key constraint|violates foreign key/i.test(msgLower);
    if (process.env.NODE_ENV === "development" && msg) {
      return { ok: false, error: `Sipariş oluşturulamadı (geliştirme): ${msg}` };
    }
    if (isMissingColumn) {
      return {
        ok: false,
        error:
          "Veritabanı şeması güncel değil (sipariş sütunları eksik). Supabase’de migration’ların uygulandığından emin olun veya destek ile iletişime geçin.",
      };
    }
    if (isRlsOrPrivilege) {
      return {
        ok: false,
        error:
          "Sipariş kaydı sunucu izniyle oluşturulamadı. Barındırma ortamında SUPABASE_SERVICE_ROLE_KEY değerinin doğru (anon key değil, service_role) tanımlandığını kontrol edin.",
      };
    }
    if (isForeignKey) {
      return {
        ok: false,
        error: "Sipariş ilişkili kayıtlarla eşleşmedi. Oturumu kapatıp tekrar deneyin veya destekle iletişime geçin.",
      };
    }
    if (isUniqueViolation) {
      return { ok: false, error: "Geçici bir çakışma oluştu. Lütfen tekrar deneyin." };
    }
    return { ok: false, error: "Siparişiniz oluşturulamadı. Lütfen birkaç saniye sonra tekrar deneyin." };
  }

  const saveAddressToProfile = String(formData.get("save_address") ?? "") === "on";
  if (user?.id && saveAddressToProfile) {
    const { count } = await supabase
      .from("customer_saved_addresses")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);
    const isFirstAddr = (count ?? 0) === 0;
    await supabase.from("customer_saved_addresses").insert({
      user_id: user.id,
      label: "Kayıtlı adres",
      recipient_name: parsed.data.customer_name,
      phone: parsed.data.phone,
      address_line: parsed.data.address_line,
      city: parsed.data.city,
      district: parsed.data.district,
      postal_code: parsed.data.postal_code,
      is_default: isFirstAddr,
    });
  }

  const orderItemsPayload = orderItems.map((i) => ({ ...i!, order_id: order.id }));
  const itemsInsert = await admin.from("order_items").insert(orderItemsPayload);
  if (itemsInsert.error && isMissingColumnError(itemsInsert.error.message ?? "")) {
    const slimItems = orderItemsPayload.map(
      ({ gift_card_meta: _g, variant_id: _vid, variant_label: _vl, ...rest }) => rest,
    );
    await admin.from("order_items").insert(slimItems);
  }

  const giftCardCode = String(formData.get("gift_card_code") ?? "").trim();
  let paymentTotal = Number(order.total ?? total);
  if (giftCardCode) {
    const giftResult = await applyGiftCardToOrder(admin, giftCardCode, order.id);
    if (!giftResult.ok) {
      await releaseGiftCardHoldsForOrder(admin, order.id);
      return { ok: false, error: giftResult.error };
    }
    const { data: refreshedOrder } = await admin
      .from("orders")
      .select("total,gift_card_redeem_amount")
      .eq("id", order.id)
      .maybeSingle();
    if (refreshedOrder) {
      paymentTotal = Number(refreshedOrder.total ?? paymentTotal);
      order.total = refreshedOrder.total;
    }
  }

  const siteUrl = resolveSiteUrl(requestHeaders);

  /** Hediye kartı kalan tutarı sıfırladıysa PayTR / havale gerekmez. */
  if (paymentTotal <= 0) {
    const paid = await completeGiftCardFullyCoveredOrder(order.id);
    if (!paid.ok) {
      logPayment("error", "Gift-card-only checkout completion failed.", {
        orderId: order.id,
        reason: paid.reason,
      });
      return {
        ok: false,
        error: "Sipariş hediye kartı ile tamamlanamadı. Lütfen tekrar deneyin veya destek ile iletişime geçin.",
      };
    }
    await setCartItems([]);
    revalidatePath("/sepet");
    const successPath = `/odeme/basarili?oid=${order.id}`;
    return {
      ok: true,
      url: `${siteUrl}${successPath}`,
      fallbackUrl: successPath,
      orderId: order.id,
      orderNumber: order.order_number,
      paymentMethod: "card" as const,
    };
  }

  if (isBankTransfer) {
    const notifyResult = await notifyAdminOrderEventWithResult({
      event: "order_created_bank_transfer",
      orderId: order.id,
      orderNumber: order.order_number,
      customerName: order.customer_name,
      customerEmail: order.email,
      customerPhone: order.phone,
      total: paymentTotal,
      currency: String(order.currency ?? "TRY"),
      paymentStatus: String(order.payment_status ?? "pending"),
      paymentProvider: String(order.payment_provider ?? "bank_transfer"),
      items: cart.map((line) => {
        const p = productById.get(line.productId);
        return {
          name: String(p?.name ?? "Urun"),
          quantity: line.quantity,
          totalPrice: Number((Number(p?.price ?? 0) * line.quantity).toFixed(2)),
        };
      }),
      adminOrderUrl: `${siteUrl}/admin/orders/${order.id}`,
    });

    await admin.from("payment_logs").insert({
      order_id: order.id,
      provider: "bank_transfer",
      event_type: "init",
      status: "awaiting_transfer",
      request_payload: {
        ...Object.fromEntries(Object.entries(parsed.data).filter(([key]) => key !== "promo_code")),
        payment_method: "bank_transfer",
      },
      response_payload: { note: "manual_bank_transfer_flow" },
      callback_payload: null,
      callback_hash: null,
      reference: order.order_number,
      verification_status: "pending",
      verification_error: null,
      processed_at: new Date().toISOString(),
    });
    await admin.from("payment_logs").insert({
      order_id: order.id,
      provider: "internal_notify",
      event_type: "admin_notify",
      status: notifyResult.email.ok || notifyResult.whatsapp.ok ? "sent_partial_or_full" : "failed",
      response_payload: notifyResult,
      callback_payload: null,
      callback_hash: null,
      reference: order.order_number,
      verification_status:
        notifyResult.email.ok || notifyResult.whatsapp.ok ? "passed" : "failed",
      verification_error:
        notifyResult.email.error ||
        notifyResult.whatsapp.error ||
        notifyResult.email.skippedReason ||
        notifyResult.whatsapp.skippedReason ||
        null,
      processed_at: new Date().toISOString(),
    });

    const bankDetails = getBankTransferDetails();
    const bankCustomerAddress = [
      parsed.data.address_line,
      parsed.data.district,
      parsed.data.city,
      parsed.data.postal_code,
    ]
      .map((p) => String(p ?? "").trim())
      .filter(Boolean)
      .join(", ");
    const customerResult = await sendCustomerOrderEmail({
      kind: "bank_transfer",
      orderNumber: order.order_number,
      customerName: order.customer_name,
      customerEmail: order.email,
      total: paymentTotal,
      currency: String(order.currency ?? "TRY"),
      items: cart.map((line) => {
        const p = productById.get(line.productId);
        return {
          name: String(p?.name ?? "Ürün"),
          quantity: line.quantity,
          totalPrice: Number((Number(p?.price ?? 0) * line.quantity).toFixed(2)),
        };
      }),
      shippingAddress: bankCustomerAddress || null,
      bank: bankDetails.configured
        ? {
            bankName: bankDetails.bankName,
            accountHolder: bankDetails.accountHolder,
            ibanDisplay: bankDetails.ibanDisplay,
          }
        : null,
      orderUrl: `${siteUrl}/siparis/${order.id}/basarili?pm=bank_transfer`,
    });
    await admin.from("payment_logs").insert({
      order_id: order.id,
      provider: "internal_customer_notify",
      event_type: "customer_notify",
      status: customerResult.ok ? "sent" : customerResult.attempted ? "failed" : "skipped",
      response_payload: customerResult,
      callback_payload: null,
      callback_hash: null,
      reference: order.order_number,
      verification_status: customerResult.ok ? "passed" : "failed",
      verification_error: customerResult.error || customerResult.skippedReason || null,
      processed_at: new Date().toISOString(),
    });
    // Bank transfer siparişi kaydedildikten sonra sepet temizlenir.
    await setCartItems([]);
    revalidatePath("/sepet");
    const bankSuccessPath = `/siparis/${order.id}/basarili?pm=bank_transfer`;
    return {
      ok: true,
      url: `${siteUrl}${bankSuccessPath}`,
      fallbackUrl: bankSuccessPath,
      orderId: order.id,
      orderNumber: order.order_number,
      paymentMethod: "bank_transfer" as const,
    };
  }

  const clientIp = clientIpFromHeaders(requestHeaders);
  const shippingAddressLine = [
    parsed.data.address_line,
    [parsed.data.district, parsed.data.city].filter(Boolean).join(" / "),
    parsed.data.postal_code,
  ]
    .filter(Boolean)
    .join(" — ")
    .slice(0, 400);

  const cardOkUrl = `${siteUrl}/odeme/basarili`;
  const cardFailUrl = `${siteUrl}/odeme/basarisiz`;

  const payment = await initializePayment({
    orderId: order.id,
    orderNumber: order.order_number,
    amount: paymentTotal,
    currency: "TRY",
    customer: {
      name: parsed.data.customer_name,
      email: parsed.data.email,
      phone: parsed.data.phone,
    },
    successUrl: cardOkUrl,
    failUrl: cardFailUrl,
    callbackUrl: `${siteUrl}/api/payments/paytr-callback`,
    clientIp,
    shippingAddressLine,
  });

  const checkoutLogPayload = Object.fromEntries(
    Object.entries(parsed.data).filter(([key]) => key !== "promo_code"),
  );

  await admin.from("payment_logs").insert({
    order_id: order.id,
    provider: "paytr",
    event_type: "init",
    status: payment.ok ? "initialized" : "failed",
    request_payload: checkoutLogPayload,
    response_payload: payment,
    callback_payload: null,
    callback_hash: null,
    reference: payment.reference ?? null,
    verification_status: payment.ok ? "passed" : "failed",
    verification_error: payment.ok ? null : payment.error ?? null,
    processed_at: new Date().toISOString(),
  });

  if (!payment.ok || !payment.redirectUrl) {
    const payErr = (payment.error ?? "").trim();
    const bankReview = isBankReviewMode();
    const siteBase = siteUrl.replace(/\/+$/, "");

    logPayment("info", "createCheckout payment init diag", {
      BANK_REVIEW_MODE_value: process.env.BANK_REVIEW_MODE ?? null,
      isBankReviewMode_result: bankReview,
      missingQnbKeys: getMissingQnbCredentialEnvNames(),
      selectedPaymentMode: parsed.data.payment_method,
      paymentOk: payment.ok,
      paymentErrorCode: payment.errorCode,
      hasRedirectUrl: Boolean(payment.redirectUrl),
      orderId: order.id,
    });

    if (payment.errorCode === "CONFIG_MISSING" && bankReview && siteBase && order.id) {
      const redirectTrimmed = `${siteBase}/odeme/qnb-baslat/${order.id}`;
      logPayment("info", "createCheckout: bank review recovery (CONFIG_MISSING → qnb-baslat).", {
        returnedRedirectUrl: redirectTrimmed,
        orderId: order.id,
      });
      if (isCheckoutHandoffDebugEnabled()) {
        logPayment("info", "Checkout handoff (kart, sunucu, bank review recovery).", {
          paymentMethod: parsed.data.payment_method,
          paymentProvider: "qnb_finansbank",
          orderId: order.id,
          orderNumber: order.order_number,
          redirectUrl: redirectTrimmed,
          initRaw: payment.raw,
          ...getQnbFlowDebugMeta(),
        });
      }
      if (isPaymentFlowDebugEnabled()) {
        logPayment("info", "Checkout → ödeme yönlendirmesi (bank review recovery).", {
          paymentProvider: "qnb_finansbank",
          orderId: order.id,
          orderNumber: order.order_number,
          ...getQnbFlowDebugMeta(),
          redirectUrl: redirectTrimmed,
          initRaw: payment.raw,
        });
      }
      return {
        ok: true,
        url: redirectTrimmed,
        orderId: order.id,
        orderNumber: order.order_number,
        fallbackUrl: `/odeme/qnb-baslat/${order.id}`,
        paymentMethod: "card" as const,
        ...(isPaymentFlowDebugEnabled()
          ? {
              payFlowDebugSnapshot: {
                ...getQnbFlowDebugMeta(),
                redirectUrl: redirectTrimmed,
                bankReviewRecovery: true,
              },
            }
          : {}),
      };
    }

    logPayment("warn", "Payment initialization returned failure.", {
      orderId: order.id,
      error: payment.error,
      errorCode: payment.errorCode,
      raw: payment.raw,
    });
    if (payment.errorCode === "CONFIG_MISSING" && payErr) {
      return { ok: false, error: payErr };
    }
    if (process.env.NODE_ENV === "development" && payErr) {
      return { ok: false, error: `Ödeme başlatılamadı (geliştirme): ${payErr}` };
    }
    if (payErr && payErr.length < 220 && !/[<>]/.test(payErr)) {
      return { ok: false, error: `Ödeme adımı başlatılamadı: ${payErr}` };
    }
    return { ok: false, error: "Ödeme adımı başlatılamadı. Lütfen tekrar deneyin veya destekle iletişime geçin." };
  }

  const redirectTrimmed = payment.redirectUrl.trim();
  const cardHandoffOk = redirectTrimmed.includes("/odeme/paytr-baslat/");
  if (!cardHandoffOk) {
    logPayment("error", "Checkout: kart için redirectUrl beklenen rota değil (bypass / yanlış yapılandırma).", {
      orderId: order.id,
      orderNumber: order.order_number,
      redirectUrl: redirectTrimmed,
      initRaw: payment.raw,
      ...getQnbFlowDebugMeta(),
      ...getQnbPaymentConfig(),
    });
    return {
      ok: false,
      error:
        "Ödeme yönlendirmesi beklenmeyen bir adrese işaret ediyor. Barındırma ortamındaki ödeme yapılandırmasını kontrol edin veya destek ile iletişime geçin.",
    };
  }

  if (isCheckoutHandoffDebugEnabled()) {
    logPayment("info", "Checkout handoff (kart, sunucu).", {
      paymentMethod: parsed.data.payment_method,
      paymentProvider: "qnb_finansbank",
      orderId: order.id,
      orderNumber: order.order_number,
      redirectUrl: redirectTrimmed,
      initRaw: payment.raw,
      ...getQnbFlowDebugMeta(),
    });
  }
  if (isPaymentFlowDebugEnabled()) {
    logPayment("info", "Checkout → ödeme yönlendirmesi.", {
      paymentProvider: "qnb_finansbank",
      orderId: order.id,
      orderNumber: order.order_number,
      ...getQnbFlowDebugMeta(),
      redirectUrl: redirectTrimmed,
      initRaw: payment.raw,
    });
  }
  return {
    ok: true,
    url: redirectTrimmed,
    orderId: order.id,
    orderNumber: order.order_number,
    fallbackUrl: `/odeme/paytr-baslat/${order.id}`,
    paymentMethod: "card" as const,
    ...(isPaymentFlowDebugEnabled()
      ? { payFlowDebugSnapshot: { ...getQnbFlowDebugMeta(), redirectUrl: redirectTrimmed } }
      : {}),
  };
}
