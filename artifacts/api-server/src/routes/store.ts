import { randomBytes, randomInt, createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import { Router, type IRouter, type Request, type Response } from "express";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, max, or, sql, sum } from "drizzle-orm";
import { clerkClient, getAuth } from "@clerk/express";
import {
  AddCartItemBody as AddCartItemBodySchema,
  GetAdminSupportTicketParams,
  GetAdminSupportTicketResponse,
  GetAdminSettingsResponse,
  ListAdminSupportTicketsResponse,
  ReplyAdminSupportTicketBody,
  ReplyAdminSupportTicketParams,
  ReplyAdminSupportTicketResponse,
  SendAdminEmailTestResponse,
  UpdateAdminSettingsBody,
  CreateAdminProductBody,
  CreateOrderBody,
  CreateSupportTicketBody,
  GetCartQueryParams,
  GetOrderParams,
  GetOrderQueryParams,
  GetProductParams,
  GetSupportTicketParams,
  GetSupportTicketQueryParams,
  ListProductsQueryParams,
  UpdateAdminOrderBody,
  UpdateAdminOrderParams,
  UpdateAdminProductBody,
  UpdateAdminProductParams,
  UpdateCartItemBody,
  UpdateCartItemParams,
  UpdateCartItemQueryParams,
  RemoveCartItemParams,
  RemoveCartItemQueryParams,
  AddSupportMessageBody,
  CreateAdminCategoryBody,
  CreateProductReviewBody,
  CreateProductReviewParams,
  DeleteAdminCategoryParams,
  DeleteAdminProductParams,
  GetAdminAccessStatusResponse,
  GetWishlistQueryParams,
  ListAdminCustomersQueryParams,
  ListAdminCustomersResponse,
  ListAdminCategoriesResponse,
  ListAdminProductsResponse,
  ListAdminReviewsResponse,
  ListProductReviewsParams,
  ListProductReviewsResponse,
  RemoveWishlistItemParams,
  RemoveWishlistItemQueryParams,
  UpdateAdminCategoryBody,
  UpdateAdminCategoryParams,
  UpdateAdminReviewBody,
  VerifyAdminAccessCodeBody,
  VerifyAdminAccessCodeResponse,
  RequestAdminAccessCodeResponse,
  RequestAdminUploadUrlBody,
  RequestAdminUploadUrlResponse,
  AddWishlistItemBody,
  AddWishlistItemResponse,
  GetWishlistResponse,
  RemoveWishlistItemResponse,
  CreateProductReviewResponse,
  CreateAdminCategoryResponse,
  UpdateAdminCategoryResponse,
  UpdateAdminReviewParams,
  UpdateAdminReviewResponse,
  UpdateAdminSupportTicketBody,
  UpdateAdminSupportTicketParams,
  UpdateAdminSupportTicketResponse,
  DeleteAdminProductResponse,
  PublishAdminUploadBody,
  PublishAdminUploadResponse,
  VerifyPaystackPaymentBody,
  VerifyPaystackPaymentResponse,
} from "@workspace/api-zod";
import { escapeEmailHtml, isSendLibertyConfigured, sendLibertyEmail } from "../services/sendliberty.js";
import {
  adminActivityTable,
  adminVerificationChallengesTable,
  adminVerificationSessionsTable,
  cartItemsTable,
  cartsTable,
  categoriesTable,
  faqsTable,
  orderItemsTable,
  ordersTable,
  productsTable,
  storeMembersTable,
  storesTable,
  supportMessagesTable,
  supportTicketsTable,
  productReviewsTable,
  wishlistItemsTable,
} from "@workspace/db";
import { db } from "@workspace/db";
import { ObjectPermission } from "../lib/objectAcl.js";
import { ObjectStorageService } from "../lib/objectStorage.js";

const router: IRouter = Router();
const ACCESS_TOKEN_BYTES = 32;
const ADMIN_ROLES = new Set(["owner", "super_admin", "store_owner", "order_manager", "product_manager", "inventory_manager", "support"]);
const ADMIN_SESSION_COOKIE = "gadget_admin_verified";
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_CODE_TTL_MS = 10 * 60 * 1000;
const ADMIN_CODE_RESEND_MS = 60 * 1000;
const ADMIN_CODE_MAX_ATTEMPTS = 5;
const objectStorage = new ObjectStorageService();

type Store = typeof storesTable.$inferSelect;
type Product = typeof productsTable.$inferSelect;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function makeAccessToken(): string {
  return randomBytes(ACCESS_TOKEN_BYTES).toString("hex");
}

function hashAdminCode(storeId: number, userId: string, code: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is not configured");
  return createHmac("sha256", secret).update(`${storeId}:${userId}:${code}`).digest("hex");
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "your registered email";
  return `${local.slice(0, 1)}${"*".repeat(Math.min(6, Math.max(2, local.length - 1)))}@${domain}`;
}

function isSecureRequest(req: Request): boolean {
  return process.env.NODE_ENV === "production" || req.get("x-forwarded-proto")?.split(",")[0] === "https";
}

function roleCanAccessPath(role: string, path: string): boolean {
  if (["owner", "super_admin", "store_owner"].includes(role)) return true;
  if (path.startsWith("/admin/access")) return true;
  if (path === "/admin/overview") return true;
  if (role === "order_manager") return path.startsWith("/admin/orders") || path.startsWith("/admin/customers");
  if (role === "product_manager") return ["/admin/products", "/admin/categories", "/admin/reviews", "/admin/uploads"].some((prefix) => path.startsWith(prefix));
  if (role === "inventory_manager") return path.startsWith("/admin/products");
  if (role === "support") return path.startsWith("/admin/support");
  return false;
}

function getStoreSlug(req: Request): string {
  const supplied = req.get("x-store-slug")?.trim().toLowerCase();
  const slug = supplied || process.env.DEFAULT_STORE_SLUG || "gadget-store";
  return /^[a-z0-9][a-z0-9-]{1,62}$/.test(slug) ? slug : "";
}

async function resolveStore(req: Request, res: Response): Promise<Store | null> {
  const slug = getStoreSlug(req);
  if (!slug) {
    res.status(400).json({ error: "Invalid store identifier" });
    return null;
  }
  const [store] = await db.select().from(storesTable).where(eq(storesTable.slug, slug)).limit(1);
  if (!store) {
    res.status(404).json({ error: "Store not found" });
    return null;
  }
  return store;
}

async function requireStoreAdminIdentity(
  req: Request,
  res: Response,
  store: Store,
): Promise<{ userId: string; email: string; role: string } | null> {
  if (!process.env.CLERK_SECRET_KEY || !process.env.CLERK_PUBLISHABLE_KEY) {
    res.status(503).json({ error: "Staff sign-in is not set up yet" });
    return null;
  }
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Sign in to continue" });
    return null;
  }

  const user = await clerkClient.users.getUser(userId);
  const primaryAddress = user.emailAddresses.find(
    (entry) => entry.id === user.primaryEmailAddressId,
  );
  const primaryEmail = primaryAddress?.emailAddress.trim().toLowerCase();
  const verified = primaryAddress?.verification?.status === "verified";
  if (!primaryEmail || !verified) {
    res.status(403).json({ error: "A verified account email is required for store access" });
    return null;
  }

  const [member] = await db
    .select()
    .from(storeMembersTable)
    .where(and(
      eq(storeMembersTable.storeId, store.id),
      eq(storeMembersTable.clerkUserId, userId),
      eq(storeMembersTable.active, true),
    ))
    .limit(1);
  if (member && ADMIN_ROLES.has(member.role)) {
    if (member.email.trim().toLowerCase() !== primaryEmail || !roleCanAccessPath(member.role, req.path)) {
      res.status(403).json({ error: "This account does not have permission for this store area" });
      return null;
    }
    return { userId, email: primaryEmail, role: member.role };
  }

  if (store.ownerEmail && primaryEmail === store.ownerEmail.trim().toLowerCase()) {
    return { userId, email: primaryEmail, role: "owner" };
  }

  res.status(403).json({
    error: store.ownerEmail
      ? "This account does not have store administrator access"
      : "Store owner access has not been configured yet",
  });
  return null;
}

async function requireStoreAdmin(
  req: Request,
  res: Response,
  store: Store,
): Promise<string | null> {
  const identity = await requireStoreAdminIdentity(req, res, store);
  if (!identity) return null;
  const rawToken = req.cookies?.[ADMIN_SESSION_COOKIE];
  if (!rawToken || typeof rawToken !== "string" || rawToken.length > 256) {
    res.status(428).json({ error: "Verify your email before entering admin mode" });
    return null;
  }
  const tokenHash = hashToken(rawToken);
  const [session] = await db.select().from(adminVerificationSessionsTable).where(and(
    eq(adminVerificationSessionsTable.storeId, store.id),
    eq(adminVerificationSessionsTable.clerkUserId, identity.userId),
    eq(adminVerificationSessionsTable.tokenHash, tokenHash),
  )).limit(1);
  if (!session || session.expiresAt.getTime() <= Date.now()) {
    if (session) await db.delete(adminVerificationSessionsTable).where(eq(adminVerificationSessionsTable.id, session.id));
    res.status(428).json({ error: "Verify your email before entering admin mode" });
    return null;
  }
  return identity.userId;
}

function safeLike(value: string): string {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

function productResponse(
  product: Product,
  category: { name: string; slug: string } | null,
) {
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    category: category?.name ?? "Uncategorised",
    categorySlug: category?.slug ?? "",
    description: product.description,
    priceMinor: product.priceMinor,
    compareAtMinor: product.compareAtMinor,
    imageUrl: product.imageUrl,
    images: Array.isArray(product.images) && product.images.length
      ? product.images
      : product.imageUrl
        ? [product.imageUrl]
        : [],
    condition: product.condition,
    stock: product.stock,
    featured: product.featured,
    published: product.published,
    specifications: product.specifications ?? [],
  };
}

function normalizeProductImages(images: string[] | undefined, imageUrl: string | undefined): string[] {
  return [...new Set([...(imageUrl ? [imageUrl.trim()] : []), ...(images ?? []).map((url) => url.trim())]
    .filter(Boolean))].slice(0, 50);
}

function isSafeImageUrl(value: string): boolean {
  if (value.startsWith("/api/storage/objects/")) return !value.includes("..");
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isRealEmail(value: string | null | undefined): value is string {
  const email = value?.trim().toLowerCase();
  return Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/@example\.(com|org|net)$/.test(email));
}

function safeReplyTo(value: string | null | undefined): string | undefined {
  return isRealEmail(value) ? value : undefined;
}

async function imageHasValidContent(path: string): Promise<boolean> {
  const file = await objectStorage.getObjectEntityFile(path);
  const [metadata] = await file.getMetadata();
  const size = Number(metadata.size ?? 0);
  const contentType = String(metadata.contentType ?? "").toLowerCase();
  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
  if (size < 1 || size > 10 * 1024 * 1024 || !allowedTypes.has(contentType)) return false;
  const chunks: Buffer[] = [];
  for await (const chunk of file.createReadStream({ start: 0, end: 15 })) {
    chunks.push(Buffer.from(chunk));
  }
  const bytes = Buffer.concat(chunks);
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isWebp = bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  const isAvif = bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp" && /^(avif|avis)$/.test(bytes.toString("ascii", 8, 12));
  return (contentType === "image/jpeg" && isJpeg)
    || (contentType === "image/png" && isPng)
    || (contentType === "image/webp" && isWebp)
    || (contentType === "image/avif" && isAvif);
}

async function findCart(storeId: number, token: string) {
  const hashedToken = hashToken(token);
  let [cart] = await db
    .select()
    .from(cartsTable)
    .where(and(eq(cartsTable.storeId, storeId), eq(cartsTable.token, hashedToken)))
    .limit(1);
  if (!cart) {
    [cart] = await db
      .insert(cartsTable)
      .values({ storeId, token: hashedToken })
      .onConflictDoNothing()
      .returning();
    if (!cart) {
      [cart] = await db
        .select()
        .from(cartsTable)
        .where(and(eq(cartsTable.storeId, storeId), eq(cartsTable.token, hashedToken)))
        .limit(1);
    }
  }
  return cart ?? null;
}

async function cartResponse(storeId: number, token: string) {
  const cart = await findCart(storeId, token);
  if (!cart) return { items: [], subtotalMinor: 0, itemCount: 0 };
  const rows = await db
    .select({
      id: cartItemsTable.id,
      productId: productsTable.id,
      slug: productsTable.slug,
      name: productsTable.name,
      imageUrl: productsTable.imageUrl,
      price: productsTable.priceMinor,
      quantity: cartItemsTable.quantity,
      stock: productsTable.stock,
    })
    .from(cartItemsTable)
    .innerJoin(productsTable, eq(productsTable.id, cartItemsTable.productId))
    .where(and(
      eq(cartItemsTable.cartId, cart.id),
      eq(productsTable.storeId, storeId),
      eq(productsTable.published, true),
    ))
    .orderBy(asc(cartItemsTable.id));
  const items = rows.map((row) => ({
    id: row.id,
    productId: row.productId,
    productSlug: row.slug,
    name: row.name,
    imageUrl: row.imageUrl,
    unitPriceMinor: row.price,
    quantity: row.quantity,
    stock: row.stock,
    lineTotalMinor: row.price * row.quantity,
  }));
  return {
    items,
    subtotalMinor: items.reduce((total, item) => total + item.lineTotalMinor, 0),
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
  };
}

async function wishlistResponse(storeId: number, token: string) {
  const tokenHash = hashToken(token);
  const rows = await db.select({ product: productsTable, category: categoriesTable })
    .from(wishlistItemsTable)
    .innerJoin(productsTable, eq(productsTable.id, wishlistItemsTable.productId))
    .leftJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
    .where(and(
      eq(wishlistItemsTable.storeId, storeId),
      eq(wishlistItemsTable.tokenHash, tokenHash),
      eq(productsTable.storeId, storeId),
      eq(productsTable.published, true),
    ))
    .orderBy(desc(wishlistItemsTable.createdAt));
  return { items: rows.map(({ product, category }) => productResponse(product, category)) };
}

function orderReceipt(
  order: typeof ordersTable.$inferSelect,
  accessToken: string,
  currency: string,
  paymentUrl: string | null = null,
) {
  const paymentMessage = order.paymentStatus === "paid"
    ? "Payment verified successfully."
    : paymentUrl
      ? "Continue to Paystack to complete your payment."
      : order.paymentStatus === "pending"
        ? "Payment setup did not complete. Your order is saved but remains unpaid."
        : `Online payment is not connected for ${currency}. Your order is saved but has not been paid.`;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    accessToken,
    status: order.status,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    paymentMessage,
    paymentUrl,
    emailNotificationStatus: order.emailNotificationStatus as "sent" | "not_configured" | "failed",
    subtotalMinor: order.subtotalMinor,
    deliveryMinor: order.deliveryMinor,
    totalMinor: order.totalMinor,
    createdAt: order.createdAt,
  };
}

function formatCurrencyAmount(amountMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

function adminSettingsResponse(store: Store) {
  return GetAdminSettingsResponse.parse({
    name: store.name,
    description: store.description,
    currency: store.currency,
    deliveryFeeMinor: store.deliveryFeeMinor,
    businessPhone: store.businessPhone,
    businessAddress: store.businessAddress,
    supportEmail: store.supportEmail,
    emailFromName: store.emailFromName,
    emailFromEmail: store.emailFromEmail,
    emailConfigured: isSendLibertyConfigured() && isRealEmail(store.emailFromEmail),
    paymentProvider: store.paymentProvider === "paystack" ? "paystack" : "none",
    paymentConfigured: store.paymentProvider === "paystack" && Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()),
  });
}

function getPaystackReturnUrl(req: Request, orderNumber: string): string | null {
  try {
    const origin = req.get("origin");
    const referer = req.get("referer");
    if (!origin || !referer) return null;
    const originUrl = new URL(origin);
    const refererUrl = new URL(referer);
    const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
    const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const requestHost = forwardedHost || req.get("host");
    const requestProto = forwardedProto || req.protocol;
    if (!requestHost
      || originUrl.origin !== refererUrl.origin
      || originUrl.origin !== `${requestProto}://${requestHost}`
      || !refererUrl.pathname.endsWith("/checkout")) return null;
    const basePath = refererUrl.pathname.slice(0, -"/checkout".length);
    return new URL(`${basePath}/order/${encodeURIComponent(orderNumber)}`, originUrl).toString();
  } catch {
    return null;
  }
}

async function initializePaystackTransaction(input: {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  callbackUrl: string;
}): Promise<string | null> {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret || input.amountMinor <= 0) return null;
  try {
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: input.email,
        amount: input.amountMinor,
        currency: input.currency,
        reference: input.reference,
        callback_url: input.callbackUrl,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const result = await response.json() as {
      status?: boolean;
      data?: { authorization_url?: string; reference?: string };
    };
    if (!response.ok || result.status !== true || result.data?.reference !== input.reference) return null;
    const authorizationUrl = new URL(result.data.authorization_url || "");
    if (authorizationUrl.protocol !== "https:" || authorizationUrl.hostname !== "checkout.paystack.com") return null;
    return authorizationUrl.toString();
  } catch {
    return null;
  }
}

router.get("/store", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  res.json({
    slug: store.slug,
    name: store.name,
    description: store.description,
    currency: store.currency,
    supportEmail: store.supportEmail,
    businessPhone: store.businessPhone,
    businessAddress: store.businessAddress,
    deliveryFeeMinor: store.deliveryFeeMinor,
    paymentEnabled: store.paymentProvider === "paystack" && Boolean(process.env.PAYSTACK_SECRET_KEY?.trim()),
    paymentProvider: store.paymentProvider === "paystack" ? "paystack" : "none",
  });
});

router.get("/categories", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const categories = await db
    .select()
    .from(categoriesTable)
    .where(and(eq(categoriesTable.storeId, store.id), eq(categoriesTable.active, true)))
    .orderBy(asc(categoriesTable.sortOrder), asc(categoriesTable.name));
  res.json(categories.map(({ id, slug, name, description, imageUrl, active, sortOrder }) => ({
    id, slug, name, description, imageUrl, active, sortOrder,
  })));
});

router.get("/products", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const parsed = ListProductsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { q, category, sort = "featured", page = 1, pageSize = 12 } = parsed.data;
  const conditions = [eq(productsTable.storeId, store.id), eq(productsTable.published, true)];
  if (category && category !== "all") {
    const [categoryRow] = await db
      .select({ id: categoriesTable.id })
      .from(categoriesTable)
      .where(and(
        eq(categoriesTable.storeId, store.id),
        eq(categoriesTable.slug, category),
        eq(categoriesTable.active, true),
      ))
      .limit(1);
    if (!categoryRow) {
      res.json({ items: [], total: 0, page, pageSize });
      return;
    }
    conditions.push(eq(productsTable.categoryId, categoryRow.id));
  }
  if (q?.trim()) {
    const pattern = safeLike(q.trim().slice(0, 120));
    conditions.push(or(
      ilike(productsTable.name, pattern),
      ilike(productsTable.brand, pattern),
      ilike(productsTable.sku, pattern),
      ilike(productsTable.description, pattern),
    )!);
  }
  const where = and(...conditions)!;
  const orderBy = sort === "newest"
    ? [desc(productsTable.createdAt)]
    : sort === "price-asc"
      ? [asc(productsTable.priceMinor)]
      : sort === "price-desc"
        ? [desc(productsTable.priceMinor)]
        : [desc(productsTable.featured), desc(productsTable.createdAt)];
  const [countRow] = await db.select({ total: count() }).from(productsTable).where(where);
  const rows = await db
    .select({ product: productsTable, category: categoriesTable })
    .from(productsTable)
    .leftJoin(categoriesTable, eq(productsTable.categoryId, categoriesTable.id))
    .where(where)
    .orderBy(...orderBy)
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  res.json({
    items: rows.map(({ product, category: categoryRow }) => productResponse(product, categoryRow)),
    total: countRow?.total ?? 0,
    page,
    pageSize,
  });
});

router.get("/products/:slug", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = GetProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [row] = await db
    .select({ product: productsTable, category: categoriesTable })
    .from(productsTable)
    .leftJoin(categoriesTable, eq(productsTable.categoryId, categoriesTable.id))
    .where(and(
      eq(productsTable.storeId, store.id),
      eq(productsTable.slug, params.data.slug),
      eq(productsTable.published, true),
    ))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  res.json(productResponse(row.product, row.category));
});

router.get("/products/:slug/reviews", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = ListProductReviewsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid product" });
    return;
  }
  const [product] = await db.select({ id: productsTable.id }).from(productsTable).where(and(
    eq(productsTable.storeId, store.id),
    eq(productsTable.slug, params.data.slug),
    eq(productsTable.published, true),
  )).limit(1);
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const reviews = await db.select().from(productReviewsTable).where(and(
    eq(productReviewsTable.storeId, store.id),
    eq(productReviewsTable.productId, product.id),
    eq(productReviewsTable.status, "approved"),
  )).orderBy(desc(productReviewsTable.createdAt)).limit(100);
  const averageRating = reviews.length
    ? Number((reviews.reduce((total, review) => total + review.rating, 0) / reviews.length).toFixed(1))
    : 0;
  res.json(ListProductReviewsResponse.parse({
    averageRating,
    reviewCount: reviews.length,
    items: reviews.map(({ id, customerName, rating, title, body, verifiedPurchase, storeReply, createdAt }) => ({
      id, customerName, rating, title, body, verifiedPurchase, storeReply, createdAt,
    })),
  }));
});

router.post("/products/:slug/reviews", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = CreateProductReviewParams.safeParse(req.params);
  const body = CreateProductReviewBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Check the review details and try again" });
    return;
  }
  const [product] = await db.select({ id: productsTable.id }).from(productsTable).where(and(
    eq(productsTable.storeId, store.id),
    eq(productsTable.slug, params.data.slug),
    eq(productsTable.published, true),
  )).limit(1);
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const email = body.data.email.trim().toLowerCase();
  const [existing] = await db.select({ id: productReviewsTable.id }).from(productReviewsTable).where(and(
    eq(productReviewsTable.storeId, store.id),
    eq(productReviewsTable.productId, product.id),
    eq(productReviewsTable.email, email),
  )).limit(1);
  if (existing) {
    res.status(409).json({ error: "A review from this email is already on file for this product" });
    return;
  }
  const [purchase] = await db.select({ id: ordersTable.id })
    .from(ordersTable)
    .innerJoin(orderItemsTable, eq(orderItemsTable.orderId, ordersTable.id))
    .where(and(
      eq(ordersTable.storeId, store.id),
      eq(ordersTable.email, email),
      eq(ordersTable.paymentStatus, "paid"),
      eq(orderItemsTable.productId, product.id),
    ))
    .limit(1);
  const [review] = await db.insert(productReviewsTable).values({
    storeId: store.id,
    productId: product.id,
    customerName: body.data.customerName.trim(),
    email,
    rating: body.data.rating,
    title: body.data.title.trim(),
    body: body.data.body.trim(),
    status: "pending",
    verifiedPurchase: Boolean(purchase),
  }).returning();
  if (!review) {
    res.status(500).json({ error: "Review could not be saved" });
    return;
  }
  res.status(201).json(CreateProductReviewResponse.parse({
    id: review.id,
    status: "pending",
    verifiedPurchase: review.verifiedPurchase,
  }));
});

router.get("/wishlist", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const query = GetWishlistQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Invalid wishlist" });
    return;
  }
  res.setHeader("Cache-Control", "no-store").json(GetWishlistResponse.parse(
    await wishlistResponse(store.id, query.data.wishlistToken),
  ));
});

router.post("/wishlist/items", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const body = AddWishlistItemBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Invalid wishlist item" });
    return;
  }
  const [product] = await db.select({ id: productsTable.id }).from(productsTable).where(and(
    eq(productsTable.storeId, store.id),
    eq(productsTable.id, body.data.productId),
    eq(productsTable.published, true),
  )).limit(1);
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  await db.insert(wishlistItemsTable).values({
    storeId: store.id,
    tokenHash: hashToken(body.data.wishlistToken),
    productId: product.id,
  }).onConflictDoNothing();
  res.json(AddWishlistItemResponse.parse(await wishlistResponse(store.id, body.data.wishlistToken)));
});

router.delete("/wishlist/items/:productId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = RemoveWishlistItemParams.safeParse(req.params);
  const query = RemoveWishlistItemQueryParams.safeParse(req.query);
  if (!params.success || !query.success) {
    res.status(400).json({ error: "Invalid wishlist item" });
    return;
  }
  await db.delete(wishlistItemsTable).where(and(
    eq(wishlistItemsTable.storeId, store.id),
    eq(wishlistItemsTable.tokenHash, hashToken(query.data.wishlistToken)),
    eq(wishlistItemsTable.productId, params.data.productId),
  ));
  res.json(RemoveWishlistItemResponse.parse(await wishlistResponse(store.id, query.data.wishlistToken)));
});

router.get("/cart", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = GetCartQueryParams.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.json(await cartResponse(store.id, params.data.cartToken));
});

router.post("/cart/items", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const parsed = AddCartItemBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { cartToken, productId, quantity } = parsed.data;
  const [product] = await db.select().from(productsTable).where(and(
    eq(productsTable.storeId, store.id),
    eq(productsTable.id, productId),
    eq(productsTable.published, true),
  )).limit(1);
  if (!product) {
    res.status(404).json({ error: "Product is unavailable" });
    return;
  }
  if (product.stock < 1) {
    res.status(409).json({ error: "This product is out of stock" });
    return;
  }
  const cart = await findCart(store.id, cartToken);
  if (!cart) {
    res.status(500).json({ error: "Could not create the shopping cart" });
    return;
  }
  const [existing] = await db.select().from(cartItemsTable).where(and(
    eq(cartItemsTable.cartId, cart.id),
    eq(cartItemsTable.productId, product.id),
  )).limit(1);
  const nextQuantity = Math.min((existing?.quantity ?? 0) + quantity, product.stock);
  if (existing) {
    await db.update(cartItemsTable)
      .set({ quantity: nextQuantity, updatedAt: new Date() })
      .where(eq(cartItemsTable.id, existing.id));
  } else {
    await db.insert(cartItemsTable).values({
      cartId: cart.id,
      productId: product.id,
      quantity: Math.min(quantity, product.stock),
    });
  }
  await db.update(cartsTable).set({ updatedAt: new Date() }).where(eq(cartsTable.id, cart.id));
  res.json(await cartResponse(store.id, cartToken));
});

router.patch("/cart/items/:itemId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = UpdateCartItemParams.safeParse(req.params);
  const query = UpdateCartItemQueryParams.safeParse(req.query);
  const body = UpdateCartItemBody.safeParse(req.body);
  if (!params.success || !query.success || !body.success) {
    res.status(400).json({ error: "Invalid cart update" });
    return;
  }
  const cart = await findCart(store.id, query.data.cartToken);
  if (!cart) {
    res.status(404).json({ error: "Cart not found" });
    return;
  }
  const [row] = await db
    .select({ item: cartItemsTable, product: productsTable })
    .from(cartItemsTable)
    .innerJoin(productsTable, eq(productsTable.id, cartItemsTable.productId))
    .where(and(
      eq(cartItemsTable.id, params.data.itemId),
      eq(cartItemsTable.cartId, cart.id),
      eq(productsTable.storeId, store.id),
    ))
    .limit(1);
  if (!row) {
    res.status(404).json({ error: "Cart item not found" });
    return;
  }
  if (body.data.quantity > row.product.stock) {
    res.status(409).json({ error: "Requested quantity exceeds available stock" });
    return;
  }
  await db.update(cartItemsTable)
    .set({ quantity: body.data.quantity, updatedAt: new Date() })
    .where(eq(cartItemsTable.id, row.item.id));
  res.json(await cartResponse(store.id, query.data.cartToken));
});

router.delete("/cart/items/:itemId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = RemoveCartItemParams.safeParse(req.params);
  const query = RemoveCartItemQueryParams.safeParse(req.query);
  if (!params.success || !query.success) {
    res.status(400).json({ error: "Invalid cart item" });
    return;
  }
  const cart = await findCart(store.id, query.data.cartToken);
  if (!cart) {
    res.status(404).json({ error: "Cart not found" });
    return;
  }
  await db.delete(cartItemsTable).where(and(
    eq(cartItemsTable.id, params.data.itemId),
    eq(cartItemsTable.cartId, cart.id),
  ));
  res.json(await cartResponse(store.id, query.data.cartToken));
});

router.post("/orders", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { cartToken, customerName, email, phone, address, deliveryNote = "" } = parsed.data;
  const cart = await findCart(store.id, cartToken);
  if (!cart) {
    res.status(400).json({ error: "Your cart is empty" });
    return;
  }

  const accessToken = makeAccessToken();
  const orderNumber = `GS-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
  const callbackUrl = store.paymentProvider === "paystack"
    ? getPaystackReturnUrl(req, orderNumber)
    : null;
  const paymentReference = store.paymentProvider === "paystack"
    && process.env.PAYSTACK_SECRET_KEY?.trim()
    && callbackUrl
    ? `GS-${randomBytes(18).toString("hex").toUpperCase()}`
    : null;
  const created = await db.transaction(async (tx) => {
    const rows = await tx
      .select({ item: cartItemsTable, product: productsTable })
      .from(cartItemsTable)
      .innerJoin(productsTable, eq(productsTable.id, cartItemsTable.productId))
      .where(and(
        eq(cartItemsTable.cartId, cart.id),
        eq(productsTable.storeId, store.id),
        eq(productsTable.published, true),
      ))
      .for("update");
    if (rows.length === 0) throw new Error("Your cart is empty");
    for (const { item, product } of rows) {
      if (product.stock < item.quantity) {
        throw new Error(`${product.name} no longer has enough stock`);
      }
    }
    const subtotalMinor = rows.reduce((sumValue, { item, product }) => sumValue + product.priceMinor * item.quantity, 0);
    const [order] = await tx.insert(ordersTable).values({
      storeId: store.id,
      orderNumber,
      accessTokenHash: hashToken(accessToken),
      customerName: customerName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      address: address.trim(),
      deliveryNote: deliveryNote.trim(),
      status: "pending_payment",
      paymentStatus: paymentReference ? "pending" : "unavailable",
      paymentReference,
      currency: store.currency,
      subtotalMinor,
      deliveryMinor: store.deliveryFeeMinor,
      totalMinor: subtotalMinor + store.deliveryFeeMinor,
    }).returning();
    if (!order) throw new Error("Could not create order");
    await tx.insert(orderItemsTable).values(rows.map(({ item, product }) => ({
      orderId: order.id,
      productId: product.id,
      sku: product.sku,
      name: product.name,
      imageUrl: product.imageUrl,
      unitPriceMinor: product.priceMinor,
      quantity: item.quantity,
    })));
    await tx.delete(cartItemsTable).where(eq(cartItemsTable.cartId, cart.id));
    return order;
  });
  let orderForReceipt = created;
  let paymentUrl: string | null = null;
  if (paymentReference && callbackUrl) {
    paymentUrl = await initializePaystackTransaction({
      email: created.email,
      amountMinor: created.totalMinor,
      currency: created.currency,
      reference: paymentReference,
      callbackUrl,
    });
    if (!paymentUrl) {
      req.log.warn({ orderNumber: created.orderNumber }, "Paystack checkout could not be initialized");
      const [updated] = await db.update(ordersTable)
        .set({ paymentStatus: "unavailable", paymentReference: null, updatedAt: new Date() })
        .where(eq(ordersTable.id, created.id))
        .returning();
      if (updated) orderForReceipt = updated;
    }
  }
  const formattedTotal = formatCurrencyAmount(created.totalMinor, created.currency);
  const emailStatus = await sendLibertyEmail({
    fromName: store.emailFromName,
    fromEmail: store.emailFromEmail,
    to: created.email,
    replyTo: safeReplyTo(store.supportEmail),
    subject: `Order ${created.orderNumber} received`,
    text: paymentUrl
      ? `Hello ${created.customerName}, order ${created.orderNumber} was received. Total: ${formattedTotal}. Complete payment securely at ${paymentUrl}`
      : `Hello ${created.customerName}, your order request ${created.orderNumber} was received. Total: ${formattedTotal}. Payment has not been taken; the store will contact you about next steps.`,
    html: paymentUrl
      ? `<p>Hello ${escapeEmailHtml(created.customerName)},</p><p>Your order <strong>${escapeEmailHtml(created.orderNumber)}</strong> was received. Total: <strong>${escapeEmailHtml(formattedTotal)}</strong>.</p><p><a href="${escapeEmailHtml(paymentUrl)}">Complete payment securely with Paystack</a></p>`
      : `<p>Hello ${escapeEmailHtml(created.customerName)},</p><p>Your order request <strong>${escapeEmailHtml(created.orderNumber)}</strong> was received.</p><p>Total: <strong>${escapeEmailHtml(formattedTotal)}</strong>.</p><p>Payment has not been taken. The store will contact you about next steps.</p>`,
  });
  await db.update(ordersTable)
    .set({ emailNotificationStatus: emailStatus, updatedAt: new Date() })
    .where(eq(ordersTable.id, created.id));
  orderForReceipt = { ...orderForReceipt, emailNotificationStatus: emailStatus };
  res.status(201).setHeader("Cache-Control", "no-store")
    .json(orderReceipt(orderForReceipt, accessToken, created.currency, paymentUrl));
});

router.get("/orders/:orderNumber", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = GetOrderParams.safeParse(req.params);
  const query = GetOrderQueryParams.safeParse(req.query);
  if (!params.success || !query.success) {
    res.status(400).json({ error: "Invalid order tracking request" });
    return;
  }
  const [order] = await db.select().from(ordersTable).where(and(
    eq(ordersTable.storeId, store.id),
    eq(ordersTable.orderNumber, params.data.orderNumber),
    eq(ordersTable.accessTokenHash, hashToken(query.data.accessToken)),
  )).limit(1);
  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.json(orderReceipt(order, query.data.accessToken, order.currency));
});

router.post("/payments/paystack/verify", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const body = VerifyPaystackPaymentBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Invalid payment reference" });
    return;
  }
  if (store.paymentProvider !== "paystack" || !process.env.PAYSTACK_SECRET_KEY?.trim()) {
    res.status(409).json({ error: "Paystack is not enabled for this store" });
    return;
  }
  const [order] = await db.select().from(ordersTable).where(and(
    eq(ordersTable.storeId, store.id),
    eq(ordersTable.paymentReference, body.data.reference),
  )).limit(1);
  if (!order) {
    res.status(404).json({ error: "Payment reference not found" });
    return;
  }
  if (order.paymentStatus === "paid") {
    res.setHeader("Cache-Control", "no-store");
    res.json(VerifyPaystackPaymentResponse.parse({
      paid: true,
      orderNumber: order.orderNumber,
      message: "Payment was already verified.",
    }));
    return;
  }
  try {
    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(body.data.reference)}`,
      {
        headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY.trim()}` },
        signal: AbortSignal.timeout(12_000),
      },
    );
    const result = await response.json() as {
      status?: boolean;
      data?: {
        status?: string;
        reference?: string;
        amount?: number;
        currency?: string;
      };
    };
    const transaction = result.data;
    if (!response.ok || result.status !== true || !transaction) {
      req.log.warn({ orderNumber: order.orderNumber, statusCode: response.status }, "Paystack verification request failed");
      res.status(502).json({ error: "Payment verification is temporarily unavailable" });
      return;
    }
    const matchesOrder = transaction.status === "success"
      && transaction.reference === order.paymentReference
      && transaction.amount === order.totalMinor
      && transaction.currency?.toUpperCase() === order.currency.toUpperCase();
    if (!matchesOrder) {
      res.setHeader("Cache-Control", "no-store");
      res.json(VerifyPaystackPaymentResponse.parse({
        paid: false,
        orderNumber: order.orderNumber,
        message: "Payment is not yet confirmed.",
      }));
      return;
    }
    const [updated] = await db.update(ordersTable)
      .set({
        paymentStatus: "paid",
        status: order.status === "pending_payment" ? "confirmed" : order.status,
        updatedAt: new Date(),
      })
      .where(and(
        eq(ordersTable.id, order.id),
        eq(ordersTable.storeId, store.id),
        eq(ordersTable.paymentReference, body.data.reference),
      ))
      .returning();
    if (!updated) {
      res.status(409).json({ error: "Order payment state changed; refresh order tracking" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json(VerifyPaystackPaymentResponse.parse({
      paid: true,
      orderNumber: updated.orderNumber,
      message: "Payment verified successfully.",
    }));
  } catch (error) {
    req.log.warn({ err: error, orderNumber: order.orderNumber }, "Paystack verification failed");
    res.status(502).json({ error: "Payment verification is temporarily unavailable" });
  }
});

router.get("/faqs", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const rows = await db.select().from(faqsTable).where(and(
    eq(faqsTable.storeId, store.id),
    eq(faqsTable.active, true),
  )).orderBy(asc(faqsTable.sortOrder), asc(faqsTable.id));
  res.json(rows.map(({ id, question, answer }) => ({ id, question, answer })));
});

router.post("/support/tickets", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const parsed = CreateSupportTicketBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const accessToken = makeAccessToken();
  const [ticket] = await db.insert(supportTicketsTable).values({
    storeId: store.id,
    accessTokenHash: hashToken(accessToken),
    customerName: parsed.data.customerName.trim(),
    email: parsed.data.email.trim().toLowerCase(),
    subject: parsed.data.subject.trim(),
  }).returning();
  if (!ticket) {
    res.status(500).json({ error: "Could not create support conversation" });
    return;
  }
  const [initialMessage] = await db.insert(supportMessagesTable).values({
    ticketId: ticket.id,
    body: parsed.data.message.trim(),
    sender: "customer",
    readByCustomerAt: new Date(),
  }).returning();
  if (initialMessage) {
    const messageText = parsed.data.message.trim();
    const emailStatus = isRealEmail(store.supportEmail) ? await sendLibertyEmail({
      fromName: store.emailFromName,
      fromEmail: store.emailFromEmail,
      to: store.supportEmail,
      replyTo: parsed.data.email.trim().toLowerCase(),
      subject: `New support request: ${ticket.subject}`,
      text: `${ticket.customerName} sent a new support request.\n\n${messageText}`,
      html: `<p>${escapeEmailHtml(ticket.customerName)} sent a new support request.</p><p><strong>${escapeEmailHtml(ticket.subject)}</strong></p><p>${escapeEmailHtml(messageText).replace(/\r?\n/g, "<br>")}</p>`,
    }) : "not_configured";
    await db.update(supportMessagesTable)
      .set({ emailNotificationStatus: emailStatus })
      .where(eq(supportMessagesTable.id, initialMessage.id));
  }
  res.status(201).setHeader("Cache-Control", "no-store").json({
    id: ticket.id,
    accessToken,
    subject: ticket.subject,
    status: ticket.status,
    unreadCount: 0,
  });
});

router.get("/support/tickets/:ticketId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = GetSupportTicketParams.safeParse(req.params);
  const query = GetSupportTicketQueryParams.safeParse(req.query);
  if (!params.success || !query.success) {
    res.status(400).json({ error: "Invalid support request" });
    return;
  }
  const [ticket] = await db.select().from(supportTicketsTable).where(and(
    eq(supportTicketsTable.id, params.data.ticketId),
    eq(supportTicketsTable.storeId, store.id),
    eq(supportTicketsTable.accessTokenHash, hashToken(query.data.accessToken)),
  )).limit(1);
  if (!ticket) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const [unreadBeforeRead] = await db.select({ total: count() }).from(supportMessagesTable).where(and(
    eq(supportMessagesTable.ticketId, ticket.id),
    eq(supportMessagesTable.sender, "support"),
    isNull(supportMessagesTable.readByCustomerAt),
  ));
  await db.update(supportMessagesTable).set({ readByCustomerAt: new Date() }).where(and(
    eq(supportMessagesTable.ticketId, ticket.id),
    eq(supportMessagesTable.sender, "support"),
    isNull(supportMessagesTable.readByCustomerAt),
  ));
  const messages = await db.select().from(supportMessagesTable)
    .where(eq(supportMessagesTable.ticketId, ticket.id))
    .orderBy(asc(supportMessagesTable.createdAt));
  res.setHeader("Cache-Control", "no-store").json({
    id: ticket.id,
    subject: ticket.subject,
    status: ticket.status,
    unreadCount: Number(unreadBeforeRead?.total ?? 0),
    createdAt: ticket.createdAt,
    messages: messages.map(({ id, body, sender, createdAt }) => ({
      id, body, sender, createdAt,
    })),
  });
});

router.post("/support/tickets/:ticketId/messages", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const params = GetSupportTicketParams.safeParse(req.params);
  const body = AddSupportMessageBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid support message" });
    return;
  }
  const [ticket] = await db.select().from(supportTicketsTable).where(and(
    eq(supportTicketsTable.id, params.data.ticketId),
    eq(supportTicketsTable.storeId, store.id),
    eq(supportTicketsTable.accessTokenHash, hashToken(body.data.accessToken)),
  )).limit(1);
  if (!ticket) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const [customerMessage] = await db.insert(supportMessagesTable).values({
    ticketId: ticket.id,
    body: body.data.message.trim(),
    sender: "customer",
    readByCustomerAt: new Date(),
  }).returning();
  if (customerMessage) {
    const messageText = body.data.message.trim();
    const emailStatus = isRealEmail(store.supportEmail) ? await sendLibertyEmail({
      fromName: store.emailFromName,
      fromEmail: store.emailFromEmail,
      to: store.supportEmail,
      replyTo: ticket.email,
      subject: `Customer replied: ${ticket.subject}`,
      text: `${ticket.customerName} replied to support ticket #${ticket.id}.\n\n${messageText}`,
      html: `<p>${escapeEmailHtml(ticket.customerName)} replied to support ticket <strong>#${ticket.id}</strong>.</p><p>${escapeEmailHtml(messageText).replace(/\r?\n/g, "<br>")}</p>`,
    }) : "not_configured";
    await db.update(supportMessagesTable)
      .set({ emailNotificationStatus: emailStatus })
      .where(eq(supportMessagesTable.id, customerMessage.id));
  }
  await db.update(supportTicketsTable)
    .set({ status: "open", updatedAt: new Date() })
    .where(eq(supportTicketsTable.id, ticket.id));
  const messages = await db.select().from(supportMessagesTable)
    .where(eq(supportMessagesTable.ticketId, ticket.id))
    .orderBy(asc(supportMessagesTable.createdAt));
  res.status(201).setHeader("Cache-Control", "no-store").json({
    id: ticket.id,
    subject: ticket.subject,
    status: "open",
    unreadCount: 0,
    createdAt: ticket.createdAt,
    messages: messages.map(({ id, body: messageBody, sender, createdAt }) => ({
      id, body: messageBody, sender, createdAt,
    })),
  });
});

router.get("/admin/support", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const tickets = await db.select().from(supportTicketsTable)
    .where(eq(supportTicketsTable.storeId, store.id))
    .orderBy(desc(supportTicketsTable.updatedAt))
    .limit(100);
  const ticketIds = tickets.map((ticket) => ticket.id);
  const unreadRows = ticketIds.length
    ? await db.select({ ticketId: supportMessagesTable.ticketId, total: count() })
      .from(supportMessagesTable)
      .where(and(
        inArray(supportMessagesTable.ticketId, ticketIds),
        eq(supportMessagesTable.sender, "customer"),
        isNull(supportMessagesTable.readByAdminAt),
      ))
      .groupBy(supportMessagesTable.ticketId)
    : [];
  const unreadByTicket = new Map(unreadRows.map((row) => [row.ticketId, row.total]));
  res.json(ListAdminSupportTicketsResponse.parse(tickets.map((ticket) => ({
    id: ticket.id,
    subject: ticket.subject,
    customerName: ticket.customerName,
    email: ticket.email,
    status: ticket.status,
    unreadCount: unreadByTicket.get(ticket.id) ?? 0,
    createdAt: ticket.createdAt,
  }))));
});

router.get("/admin/access", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const identity = await requireStoreAdminIdentity(req, res, store);
  if (!identity) return;
  const rawToken = req.cookies?.[ADMIN_SESSION_COOKIE];
  const [session] = typeof rawToken === "string"
    ? await db.select().from(adminVerificationSessionsTable).where(and(
      eq(adminVerificationSessionsTable.storeId, store.id),
      eq(adminVerificationSessionsTable.clerkUserId, identity.userId),
      eq(adminVerificationSessionsTable.tokenHash, hashToken(rawToken)),
    )).limit(1)
    : [];
  const activeSession = session && session.expiresAt.getTime() > Date.now() ? session : null;
  if (session && !activeSession) {
    await db.delete(adminVerificationSessionsTable).where(eq(adminVerificationSessionsTable.id, session.id));
  }
  res.setHeader("Cache-Control", "no-store").json(GetAdminAccessStatusResponse.parse({
    verified: Boolean(activeSession),
    emailMasked: maskEmail(identity.email),
    expiresAt: activeSession?.expiresAt ?? null,
  }));
});

router.post("/admin/access/request-code", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const identity = await requireStoreAdminIdentity(req, res, store);
  if (!identity) return;
  const secret = process.env.SESSION_SECRET;
  const fromEmail = store.emailFromEmail || store.ownerEmail;
  if (!secret || !isSendLibertyConfigured() || !isRealEmail(fromEmail)) {
    res.status(503).json({ error: "Admin email verification is not configured for this store" });
    return;
  }
  const [previous] = await db.select().from(adminVerificationChallengesTable).where(and(
    eq(adminVerificationChallengesTable.storeId, store.id),
    eq(adminVerificationChallengesTable.clerkUserId, identity.userId),
  )).limit(1);
  const now = new Date();
  if (previous && now.getTime() - previous.createdAt.getTime() < ADMIN_CODE_RESEND_MS) {
    res.status(429).json({ error: "Wait before requesting another verification code" });
    return;
  }

  const code = String(randomInt(100000, 1000000));
  const expiresAt = new Date(now.getTime() + ADMIN_CODE_TTL_MS);
  const status = await sendLibertyEmail({
    fromName: store.emailFromName,
    fromEmail,
    to: identity.email,
    replyTo: safeReplyTo(store.supportEmail),
    subject: `${store.name} admin verification code`,
    text: `Your admin verification code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
    html: `<p>Your admin verification code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>It expires in 10 minutes. If you did not request this, you can ignore this email.</p>`,
  });
  if (status !== "sent") {
    res.status(503).json({ error: "The verification email could not be sent. Check the Send Liberty sender setup." });
    return;
  }

  const codeHash = hashAdminCode(store.id, identity.userId, code);
  await db.insert(adminVerificationChallengesTable).values({
    storeId: store.id,
    clerkUserId: identity.userId,
    codeHash,
    attempts: 0,
    expiresAt,
    createdAt: now,
  }).onConflictDoUpdate({
    target: [adminVerificationChallengesTable.storeId, adminVerificationChallengesTable.clerkUserId],
    set: { codeHash, attempts: 0, expiresAt, createdAt: now },
  });
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: identity.userId,
    action: "admin_verification_code_sent",
    entityType: "admin_session",
  });
  res.setHeader("Cache-Control", "no-store").json(RequestAdminAccessCodeResponse.parse({
    emailMasked: maskEmail(identity.email),
    expiresAt,
    resendAfter: new Date(now.getTime() + ADMIN_CODE_RESEND_MS),
  }));
});

router.post("/admin/access/verify-code", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const identity = await requireStoreAdminIdentity(req, res, store);
  if (!identity) return;
  const body = VerifyAdminAccessCodeBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Enter the six-digit verification code" });
    return;
  }
  const [challenge] = await db.select().from(adminVerificationChallengesTable).where(and(
    eq(adminVerificationChallengesTable.storeId, store.id),
    eq(adminVerificationChallengesTable.clerkUserId, identity.userId),
  )).limit(1);
  if (!challenge || challenge.expiresAt.getTime() <= Date.now()) {
    if (challenge) await db.delete(adminVerificationChallengesTable).where(eq(adminVerificationChallengesTable.id, challenge.id));
    res.status(400).json({ error: "That code has expired. Request a new one." });
    return;
  }
  if (challenge.attempts >= ADMIN_CODE_MAX_ATTEMPTS) {
    await db.delete(adminVerificationChallengesTable).where(eq(adminVerificationChallengesTable.id, challenge.id));
    res.status(429).json({ error: "Too many attempts. Request a new verification code." });
    return;
  }
  const expected = Buffer.from(challenge.codeHash, "hex");
  const supplied = Buffer.from(hashAdminCode(store.id, identity.userId, body.data.code), "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    const attempts = challenge.attempts + 1;
    await db.update(adminVerificationChallengesTable)
      .set({ attempts })
      .where(eq(adminVerificationChallengesTable.id, challenge.id));
    res.status(attempts >= ADMIN_CODE_MAX_ATTEMPTS ? 429 : 400).json({
      error: attempts >= ADMIN_CODE_MAX_ATTEMPTS
        ? "Too many attempts. Request a new verification code."
        : "That verification code is incorrect.",
    });
    return;
  }

  await db.delete(adminVerificationChallengesTable).where(eq(adminVerificationChallengesTable.id, challenge.id));
  await db.delete(adminVerificationSessionsTable).where(and(
    eq(adminVerificationSessionsTable.storeId, store.id),
    eq(adminVerificationSessionsTable.clerkUserId, identity.userId),
  ));
  const sessionToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_MS);
  await db.insert(adminVerificationSessionsTable).values({
    storeId: store.id,
    clerkUserId: identity.userId,
    tokenHash: hashToken(sessionToken),
    expiresAt,
  });
  res.cookie(ADMIN_SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/api/admin",
    expires: expiresAt,
  });
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: identity.userId,
    action: "admin_login_verified",
    entityType: "admin_session",
  });
  res.setHeader("Cache-Control", "no-store").json(VerifyAdminAccessCodeResponse.parse({
    verified: true,
    emailMasked: maskEmail(identity.email),
    expiresAt,
  }));
});

router.delete("/admin/access", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const identity = await requireStoreAdminIdentity(req, res, store);
  if (!identity) return;
  const rawToken = req.cookies?.[ADMIN_SESSION_COOKIE];
  if (typeof rawToken === "string") {
    await db.delete(adminVerificationSessionsTable).where(and(
      eq(adminVerificationSessionsTable.storeId, store.id),
      eq(adminVerificationSessionsTable.clerkUserId, identity.userId),
      eq(adminVerificationSessionsTable.tokenHash, hashToken(rawToken)),
    ));
  }
  await db.delete(adminVerificationChallengesTable).where(and(
    eq(adminVerificationChallengesTable.storeId, store.id),
    eq(adminVerificationChallengesTable.clerkUserId, identity.userId),
  ));
  res.clearCookie(ADMIN_SESSION_COOKIE, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/api/admin",
  });
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: identity.userId,
    action: "admin_logout",
    entityType: "admin_session",
  });
  res.json(GetAdminAccessStatusResponse.parse({
    verified: false,
    emailMasked: maskEmail(identity.email),
    expiresAt: null,
  }));
});

router.post("/admin/uploads/request-url", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const body = RequestAdminUploadUrlBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "Choose an image under 10 MB in JPEG, PNG, WebP, or AVIF format" });
    return;
  }
  try {
    const uploadURL = await objectStorage.getObjectEntityUploadURL();
    const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
    res.json(RequestAdminUploadUrlResponse.parse({ uploadURL, objectPath }));
  } catch (error) {
    req.log.error({ err: error }, "Could not create product image upload URL");
    res.status(500).json({ error: "Image upload is unavailable right now" });
  }
});

router.post("/admin/uploads/publish", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const body = PublishAdminUploadBody.safeParse(req.body);
  const objectPath = body.success ? body.data.objectPath : "";
  if (!body.success || !/^\/objects\/uploads\/[a-zA-Z0-9-]+$/.test(objectPath)) {
    res.status(400).json({ error: "Invalid uploaded image path" });
    return;
  }
  try {
    if (!(await imageHasValidContent(objectPath))) {
      res.status(400).json({ error: "The uploaded file is not a valid image under 10 MB" });
      return;
    }
    await objectStorage.trySetObjectEntityAclPolicy(objectPath, { owner: adminId, visibility: "public" });
    const imageUrl = `/api/storage/objects/${objectPath.slice("/objects/".length)}`;
    await db.insert(adminActivityTable).values({
      storeId: store.id,
      clerkUserId: adminId,
      action: "product_image_published",
      entityType: "product_image",
    });
    res.json(PublishAdminUploadResponse.parse({ imageUrl }));
  } catch (error) {
    req.log.error({ err: error }, "Could not publish uploaded product image");
    res.status(400).json({ error: "The uploaded image could not be verified" });
  }
});

router.get("/storage/objects/*path", async (req, res): Promise<void> => {
  const raw = req.params.path;
  const wildcardPath = Array.isArray(raw) ? raw.join("/") : raw;
  try {
    const objectFile = await objectStorage.getObjectEntityFile(`/objects/${wildcardPath}`);
    const allowed = await objectStorage.canAccessObjectEntity({
      objectFile,
      requestedPermission: ObjectPermission.READ,
    });
    if (!allowed) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    const response = await objectStorage.downloadObject(objectFile, 86400);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (response.body) {
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    req.log.warn({ err: error }, "Product image could not be served");
    res.status(404).json({ error: "Image not found" });
  }
});

router.get("/admin/settings", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  res.setHeader("Cache-Control", "no-store").json(adminSettingsResponse(store));
});

router.patch("/admin/settings", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const body = UpdateAdminSettingsBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const [updated] = await db.update(storesTable)
    .set({
      name: body.data.name.trim(),
      description: body.data.description.trim(),
      currency: body.data.currency,
      deliveryFeeMinor: body.data.deliveryFeeMinor,
      businessPhone: body.data.businessPhone.trim(),
      businessAddress: body.data.businessAddress.trim(),
      supportEmail: body.data.supportEmail.trim().toLowerCase(),
      emailFromName: body.data.emailFromName.trim(),
      emailFromEmail: body.data.emailFromEmail?.trim().toLowerCase() ?? null,
      paymentProvider: body.data.paymentProvider,
      updatedAt: new Date(),
    })
    .where(eq(storesTable.id, store.id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Store not found" });
    return;
  }
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: adminId,
    action: "update_store_settings",
    entityType: "store_settings",
    entityId: store.id,
  });
  res.setHeader("Cache-Control", "no-store").json(adminSettingsResponse(updated));
});

router.post("/admin/settings/email/test", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const user = await clerkClient.users.getUser(adminId);
  const recipient = user.emailAddresses.find(
    (entry) => entry.id === user.primaryEmailAddressId,
  )?.emailAddress;
  if (!recipient) {
    res.status(400).json({ error: "Your account needs a verified email address to receive a test message" });
    return;
  }
  const status = await sendLibertyEmail({
    fromName: store.emailFromName,
    fromEmail: store.emailFromEmail,
    to: recipient,
    replyTo: safeReplyTo(store.supportEmail),
    subject: `${store.name} email delivery test`,
    text: `This test message confirms that ${store.name} can send transactional email through Send Liberty.`,
    html: `<p>This test message confirms that <strong>${escapeEmailHtml(store.name)}</strong> can send transactional email through Send Liberty.</p>`,
  });
  const result = SendAdminEmailTestResponse.parse({
    status,
    message: status === "sent"
      ? "Test email accepted by Send Liberty."
      : status === "not_configured"
        ? "Set the Send Liberty API key in Replit Secrets and save a verified sender address first."
        : "Send Liberty did not accept the test email. Check the provider account and sender address.",
  });
  if (status !== "sent") {
    res.status(503).json(result);
    return;
  }
  res.json(result);
});

router.get("/admin/categories", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const categories = await db.select().from(categoriesTable)
    .where(eq(categoriesTable.storeId, store.id))
    .orderBy(asc(categoriesTable.sortOrder), asc(categoriesTable.name));
  res.json(ListAdminCategoriesResponse.parse(categories.map(({ id, slug, name, description, imageUrl, active, sortOrder }) => ({
    id, slug, name, description, imageUrl, active, sortOrder,
  }))));
});

router.post("/admin/categories", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const body = CreateAdminCategoryBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const [category] = await db.insert(categoriesTable).values({
    storeId: store.id,
    ...body.data,
    slug: body.data.slug.trim().toLowerCase(),
    name: body.data.name.trim(),
    description: body.data.description.trim(),
    imageUrl: body.data.imageUrl.trim(),
  }).onConflictDoNothing().returning();
  if (!category) {
    res.status(409).json({ error: "A category with that address already exists" });
    return;
  }
  await db.insert(adminActivityTable).values({
    storeId: store.id, clerkUserId: adminId, action: "category_created",
    entityType: "category", entityId: category.id,
  });
  res.status(201).json(CreateAdminCategoryResponse.parse({
    id: category.id, slug: category.slug, name: category.name,
    description: category.description, imageUrl: category.imageUrl,
    active: category.active, sortOrder: category.sortOrder,
  }));
});

router.patch("/admin/categories/:categoryId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = UpdateAdminCategoryParams.safeParse(req.params);
  const body = UpdateAdminCategoryBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(body.data ?? {}).length === 0) {
    res.status(400).json({ error: "Invalid category update" });
    return;
  }
  const [category] = await db.update(categoriesTable).set({
    ...body.data,
    name: body.data.name?.trim(),
    description: body.data.description?.trim(),
    imageUrl: body.data.imageUrl?.trim(),
  }).where(and(
    eq(categoriesTable.storeId, store.id),
    eq(categoriesTable.id, params.data.categoryId),
  )).returning();
  if (!category) {
    res.status(404).json({ error: "Category not found" });
    return;
  }
  await db.insert(adminActivityTable).values({
    storeId: store.id, clerkUserId: adminId, action: "category_updated",
    entityType: "category", entityId: category.id,
  });
  res.json(UpdateAdminCategoryResponse.parse({
    id: category.id, slug: category.slug, name: category.name,
    description: category.description, imageUrl: category.imageUrl,
    active: category.active, sortOrder: category.sortOrder,
  }));
});

router.delete("/admin/categories/:categoryId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = DeleteAdminCategoryParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid category" });
    return;
  }
  const [category] = await db.delete(categoriesTable).where(and(
    eq(categoriesTable.storeId, store.id),
    eq(categoriesTable.id, params.data.categoryId),
  )).returning();
  if (!category) {
    res.status(404).json({ error: "Category not found" });
    return;
  }
  await db.insert(adminActivityTable).values({
    storeId: store.id, clerkUserId: adminId, action: "category_deleted",
    entityType: "category", entityId: category.id,
  });
  res.sendStatus(204);
});

router.get("/admin/reviews", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const reviews = await db.select({ review: productReviewsTable, productName: productsTable.name })
    .from(productReviewsTable)
    .innerJoin(productsTable, eq(productsTable.id, productReviewsTable.productId))
    .where(eq(productReviewsTable.storeId, store.id))
    .orderBy(asc(productReviewsTable.status), desc(productReviewsTable.createdAt))
    .limit(300);
  res.json(ListAdminReviewsResponse.parse(reviews.map(({ review, productName }) => ({
    id: review.id,
    customerName: review.customerName,
    rating: review.rating,
    title: review.title,
    body: review.body,
    verifiedPurchase: review.verifiedPurchase,
    storeReply: review.storeReply,
    createdAt: review.createdAt,
    productId: review.productId,
    productName,
    email: review.email,
    status: review.status,
  }))));
});

router.patch("/admin/reviews/:reviewId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = UpdateAdminReviewParams.safeParse(req.params);
  const body = UpdateAdminReviewBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(body.data ?? {}).length === 0) {
    res.status(400).json({ error: "Invalid review update" });
    return;
  }
  const [review] = await db.update(productReviewsTable).set({
    ...(body.data.status ? { status: body.data.status } : {}),
    ...(body.data.storeReply !== undefined ? { storeReply: body.data.storeReply?.trim() || null } : {}),
    updatedAt: new Date(),
  }).where(and(
    eq(productReviewsTable.storeId, store.id),
    eq(productReviewsTable.id, params.data.reviewId),
  )).returning();
  if (!review) {
    res.status(404).json({ error: "Review not found" });
    return;
  }
  const [product] = await db.select({ name: productsTable.name }).from(productsTable)
    .where(and(eq(productsTable.storeId, store.id), eq(productsTable.id, review.productId))).limit(1);
  await db.insert(adminActivityTable).values({
    storeId: store.id, clerkUserId: adminId, action: `review_${review.status}`,
    entityType: "product_review", entityId: review.id,
  });
  res.json(UpdateAdminReviewResponse.parse({
    id: review.id,
    customerName: review.customerName,
    rating: review.rating,
    title: review.title,
    body: review.body,
    verifiedPurchase: review.verifiedPurchase,
    storeReply: review.storeReply,
    createdAt: review.createdAt,
    productId: review.productId,
    productName: product?.name ?? "Product",
    email: review.email,
    status: review.status,
  }));
});

router.get("/admin/customers", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const query = ListAdminCustomersQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Invalid customer search" });
    return;
  }
  const conditions = [eq(ordersTable.storeId, store.id)];
  if (query.data.q?.trim()) {
    const pattern = safeLike(query.data.q.trim().slice(0, 120));
    conditions.push(or(
      ilike(ordersTable.customerName, pattern),
      ilike(ordersTable.email, pattern),
    )!);
  }
  const rows = await db.select({
    customerName: ordersTable.customerName,
    email: ordersTable.email,
    orderCount: count(),
    totalSpentMinor: sql<number>`coalesce(sum(case when ${ordersTable.paymentStatus} = 'paid' and ${ordersTable.currency} = ${store.currency} then ${ordersTable.totalMinor} else 0 end), 0)`,
    lastOrderAt: max(ordersTable.createdAt),
  }).from(ordersTable)
    .where(and(...conditions))
    .groupBy(ordersTable.customerName, ordersTable.email)
    .orderBy(desc(max(ordersTable.createdAt)))
    .limit(300);
  res.json(ListAdminCustomersResponse.parse(rows.map((row) => ({
    ...row,
    orderCount: Number(row.orderCount),
    totalSpentMinor: Number(row.totalSpentMinor ?? 0),
    currency: store.currency,
    lastOrderAt: row.lastOrderAt ?? null,
  }))));
});

router.get("/admin/support/:ticketId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = GetAdminSupportTicketParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [ticket] = await db.select().from(supportTicketsTable).where(and(
    eq(supportTicketsTable.id, params.data.ticketId),
    eq(supportTicketsTable.storeId, store.id),
  )).limit(1);
  if (!ticket) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  await db.update(supportMessagesTable).set({ readByAdminAt: new Date() }).where(and(
    eq(supportMessagesTable.ticketId, ticket.id),
    eq(supportMessagesTable.sender, "customer"),
    isNull(supportMessagesTable.readByAdminAt),
  ));
  const messages = await db.select().from(supportMessagesTable)
    .where(eq(supportMessagesTable.ticketId, ticket.id))
    .orderBy(asc(supportMessagesTable.createdAt));
  res.setHeader("Cache-Control", "no-store").json(GetAdminSupportTicketResponse.parse({
    id: ticket.id,
    subject: ticket.subject,
    customerName: ticket.customerName,
    email: ticket.email,
    status: ticket.status,
    unreadCount: 0,
    createdAt: ticket.createdAt,
    messages: messages.map(({ id, body, sender, createdAt, emailNotificationStatus }) => ({
      id, body, sender, createdAt, emailNotificationStatus,
    })),
  }));
});

router.patch("/admin/support/:ticketId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = UpdateAdminSupportTicketParams.safeParse(req.params);
  const body = UpdateAdminSupportTicketBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid support ticket update" });
    return;
  }
  const [ticket] = await db.update(supportTicketsTable).set({
    status: body.data.status,
    updatedAt: new Date(),
  }).where(and(
    eq(supportTicketsTable.storeId, store.id),
    eq(supportTicketsTable.id, params.data.ticketId),
  )).returning();
  if (!ticket) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const messages = await db.select().from(supportMessagesTable)
    .where(eq(supportMessagesTable.ticketId, ticket.id))
    .orderBy(asc(supportMessagesTable.createdAt));
  const unreadCount = messages.filter((message) => message.sender === "customer" && !message.readByAdminAt).length;
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: adminId,
    action: `support_status:${ticket.status}`,
    entityType: "support_ticket",
    entityId: ticket.id,
  });
  res.json(UpdateAdminSupportTicketResponse.parse({
    id: ticket.id,
    subject: ticket.subject,
    customerName: ticket.customerName,
    email: ticket.email,
    status: ticket.status,
    unreadCount,
    createdAt: ticket.createdAt,
    messages: messages.map(({ id, body: messageBody, sender, createdAt, emailNotificationStatus }) => ({
      id, body: messageBody, sender, createdAt, emailNotificationStatus,
    })),
  }));
});

router.post("/admin/support/:ticketId/messages", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = ReplyAdminSupportTicketParams.safeParse(req.params);
  const body = ReplyAdminSupportTicketBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid support reply" });
    return;
  }
  const [ticket] = await db.select().from(supportTicketsTable).where(and(
    eq(supportTicketsTable.id, params.data.ticketId),
    eq(supportTicketsTable.storeId, store.id),
  )).limit(1);
  if (!ticket) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const [staffMessage] = await db.insert(supportMessagesTable).values({
    ticketId: ticket.id,
    body: body.data.message.trim(),
    sender: "support",
    readByAdminAt: new Date(),
  }).returning();
  if (staffMessage) {
    const messageText = body.data.message.trim();
    const emailStatus = await sendLibertyEmail({
      fromName: store.emailFromName,
      fromEmail: store.emailFromEmail,
      to: ticket.email,
      replyTo: safeReplyTo(store.supportEmail),
      subject: `Reply from ${store.name}: ${ticket.subject}`,
      text: `Hello ${ticket.customerName}, the store replied to your support request.\n\n${messageText}`,
      html: `<p>Hello ${escapeEmailHtml(ticket.customerName)},</p><p>The store replied to your support request <strong>${escapeEmailHtml(ticket.subject)}</strong>:</p><p>${escapeEmailHtml(messageText).replace(/\r?\n/g, "<br>")}</p>`,
    });
    await db.update(supportMessagesTable)
      .set({ emailNotificationStatus: emailStatus })
      .where(eq(supportMessagesTable.id, staffMessage.id));
  }
  await db.update(supportTicketsTable)
    .set({ status: "in_progress", updatedAt: new Date() })
    .where(eq(supportTicketsTable.id, ticket.id));
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: adminId,
    action: "support_reply",
    entityType: "support_ticket",
    entityId: ticket.id,
  });
  const messages = await db.select().from(supportMessagesTable)
    .where(eq(supportMessagesTable.ticketId, ticket.id))
    .orderBy(asc(supportMessagesTable.createdAt));
  res.status(201).setHeader("Cache-Control", "no-store").json(ReplyAdminSupportTicketResponse.parse({
    id: ticket.id,
    subject: ticket.subject,
    customerName: ticket.customerName,
    email: ticket.email,
    status: "in_progress",
    unreadCount: 0,
    createdAt: ticket.createdAt,
    messages: messages.map(({ id, body: messageBody, sender, createdAt, emailNotificationStatus }) => ({
      id, body: messageBody, sender, createdAt, emailNotificationStatus,
    })),
  }));
});

router.get("/admin/overview", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const [revenueByCurrency, [ordersToday], [pendingOrders], [productCount], [lowStock], recent] = await Promise.all([
    db.select({ currency: ordersTable.currency, total: sum(ordersTable.totalMinor) })
      .from(ordersTable)
      .where(and(
        eq(ordersTable.storeId, store.id),
        eq(ordersTable.paymentStatus, "paid"),
      ))
      .groupBy(ordersTable.currency),
    db.select({ total: count() }).from(ordersTable).where(and(
      eq(ordersTable.storeId, store.id),
      gte(ordersTable.createdAt, dayStart),
    )),
    db.select({ total: count() }).from(ordersTable).where(and(
      eq(ordersTable.storeId, store.id),
      eq(ordersTable.status, "pending_payment"),
    )),
    db.select({ total: count() }).from(productsTable).where(eq(productsTable.storeId, store.id)),
    db.select({ total: count() }).from(productsTable).where(and(
      eq(productsTable.storeId, store.id),
      eq(productsTable.published, true),
      lt(productsTable.stock, 5),
    )),
    db.select().from(ordersTable).where(eq(ordersTable.storeId, store.id))
      .orderBy(desc(ordersTable.createdAt)).limit(5),
  ]);
  const revenue = revenueByCurrency.find((row) => row.currency === store.currency);
  res.json({
    revenueMinor: Number(revenue?.total ?? 0),
    revenueCurrency: store.currency,
    revenueByCurrency: revenueByCurrency.map((row) => ({
      currency: row.currency,
      revenueMinor: Number(row.total ?? 0),
    })),
    ordersToday: ordersToday?.total ?? 0,
    pendingOrders: pendingOrders?.total ?? 0,
    products: productCount?.total ?? 0,
    lowStock: lowStock?.total ?? 0,
    recentOrders: recent.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      email: order.email,
      status: order.status,
      paymentStatus: order.paymentStatus,
      currency: order.currency,
      totalMinor: order.totalMinor,
      createdAt: order.createdAt,
    })),
  });
});

router.get("/admin/orders", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const orders = await db.select().from(ordersTable)
    .where(eq(ordersTable.storeId, store.id))
    .orderBy(desc(ordersTable.createdAt))
    .limit(100);
  res.json(orders.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    email: order.email,
    status: order.status,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    totalMinor: order.totalMinor,
    createdAt: order.createdAt,
  })));
});

router.patch("/admin/orders/:orderId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = UpdateAdminOrderParams.safeParse(req.params);
  const body = UpdateAdminOrderBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid order update" });
    return;
  }
  const [existing] = await db.select().from(ordersTable).where(and(
    eq(ordersTable.id, params.data.orderId),
    eq(ordersTable.storeId, store.id),
  )).limit(1);
  if (!existing) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  if (existing.status === "cancelled" && body.data.status !== "cancelled") {
    res.status(409).json({ error: "A cancelled order cannot be reopened" });
    return;
  }
  if (body.data.status !== "cancelled" && existing.paymentStatus !== "paid") {
    res.status(409).json({ error: "Order fulfilment is blocked until a payment provider is connected and payment is verified" });
    return;
  }
  const [order] = await db.update(ordersTable)
    .set({ status: body.data.status, updatedAt: new Date() })
    .where(and(eq(ordersTable.id, params.data.orderId), eq(ordersTable.storeId, store.id)))
    .returning();
  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: adminId,
    action: `order_status:${body.data.status}`,
    entityType: "order",
    entityId: order.id,
  });
  res.json({
    id: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    email: order.email,
    status: order.status,
    paymentStatus: order.paymentStatus,
    currency: order.currency,
    totalMinor: order.totalMinor,
    createdAt: order.createdAt,
  });
});

router.get("/admin/products", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const rows = await db.select({ product: productsTable, category: categoriesTable })
    .from(productsTable)
    .leftJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
    .where(eq(productsTable.storeId, store.id))
    .orderBy(desc(productsTable.createdAt))
    .limit(200);
  res.json(ListAdminProductsResponse.parse(rows.map(({ product, category }) => productResponse(product, category))));
});

router.post("/admin/products", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const body = CreateAdminProductBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const images = normalizeProductImages(body.data.images, body.data.imageUrl);
  if (images.some((url) => !isSafeImageUrl(url)) || (body.data.published && images.length === 0)) {
    res.status(400).json({ error: "Published products need at least one uploaded image using HTTPS or store image storage" });
    return;
  }
  const [category] = await db.select().from(categoriesTable).where(and(
    eq(categoriesTable.storeId, store.id),
    eq(categoriesTable.slug, body.data.categorySlug),
  )).limit(1);
  if (!category) {
    res.status(400).json({ error: "Choose a category from this store" });
    return;
  }
  const [product] = await db.insert(productsTable).values({
    storeId: store.id,
    categoryId: category.id,
    slug: body.data.slug,
    sku: `${body.data.brand}-${body.data.slug}`.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 64),
    name: body.data.name,
    brand: body.data.brand,
    description: body.data.description,
    priceMinor: body.data.priceMinor,
    compareAtMinor: body.data.compareAtMinor,
    imageUrl: images[0] ?? "",
    images,
    condition: body.data.condition,
    stock: body.data.stock,
    featured: body.data.featured,
    published: body.data.published,
    specifications: body.data.specifications,
  }).returning();
  if (!product) {
    res.status(500).json({ error: "Could not create product" });
    return;
  }
  await db.insert(adminActivityTable).values({
    storeId: store.id, clerkUserId: adminId, action: "product_created",
    entityType: "product", entityId: product.id,
  });
  res.status(201).json(productResponse(product, category));
});

router.patch("/admin/products/:productId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = UpdateAdminProductParams.safeParse(req.params);
  const body = UpdateAdminProductBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(body.data ?? {}).length === 0) {
    res.status(400).json({ error: "Invalid product update" });
    return;
  }
  const [existing] = await db.select().from(productsTable).where(and(
    eq(productsTable.storeId, store.id),
    eq(productsTable.id, params.data.productId),
  )).limit(1);
  if (!existing) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const images = normalizeProductImages(body.data.images ?? existing.images, body.data.imageUrl ?? existing.imageUrl);
  if (images.some((url) => !isSafeImageUrl(url)) || ((body.data.published ?? existing.published) && images.length === 0)) {
    res.status(400).json({ error: "Published products need at least one uploaded image using HTTPS or store image storage" });
    return;
  }
  const [product] = await db.update(productsTable)
    .set({
      ...body.data,
      images,
      imageUrl: images[0] ?? "",
      updatedAt: new Date(),
    })
    .where(and(
      eq(productsTable.storeId, store.id),
      eq(productsTable.id, params.data.productId),
    ))
    .returning();
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const [category] = product.categoryId
    ? await db.select().from(categoriesTable).where(and(
      eq(categoriesTable.storeId, store.id),
      eq(categoriesTable.id, product.categoryId),
    )).limit(1)
    : [];
  await db.insert(adminActivityTable).values({
    storeId: store.id, clerkUserId: adminId, action: "product_updated",
    entityType: "product", entityId: product.id,
  });
  res.json(productResponse(product, category ?? null));
});

router.delete("/admin/products/:productId", async (req, res): Promise<void> => {
  const store = await resolveStore(req, res);
  if (!store) return;
  const adminId = await requireStoreAdmin(req, res, store);
  if (!adminId) return;
  const params = DeleteAdminProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Invalid product" });
    return;
  }
  const [product] = await db.delete(productsTable).where(and(
    eq(productsTable.storeId, store.id),
    eq(productsTable.id, params.data.productId),
  )).returning();
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  await db.insert(adminActivityTable).values({
    storeId: store.id,
    clerkUserId: adminId,
    action: "product_deleted",
    entityType: "product",
    entityId: product.id,
  });
  res.sendStatus(204);
});

export default router;
