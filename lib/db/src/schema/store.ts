import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export type ProductSpecification = { label: string; value: string };

export const storesTable = pgTable("stores", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  currency: text("currency").notNull().default("NGN"),
  supportEmail: text("support_email").notNull().default(""),
  businessPhone: text("business_phone").notNull().default(""),
  businessAddress: text("business_address").notNull().default(""),
  emailFromName: text("email_from_name").notNull().default("Gadget Store"),
  emailFromEmail: text("email_from_email"),
  ownerEmail: text("owner_email"),
  paymentProvider: text("payment_provider").notNull().default("none"),
  deliveryFeeMinor: integer("delivery_fee_minor").notNull().default(500000),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const storeMembersTable = pgTable(
  "store_members",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    clerkUserId: text("clerk_user_id").notNull(),
    email: text("email").notNull(),
    role: text("role").notNull().default("support"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_members_store_user_unique").on(table.storeId, table.clerkUserId),
    index("store_members_user_idx").on(table.clerkUserId),
  ],
);

export const categoriesTable = pgTable(
  "store_categories",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    imageUrl: text("image_url").notNull().default(""),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_categories_store_slug_unique").on(table.storeId, table.slug),
    index("store_categories_store_active_idx").on(table.storeId, table.active, table.sortOrder),
  ],
);

export const productsTable = pgTable(
  "store_products",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    categoryId: integer("category_id").references(() => categoriesTable.id, { onDelete: "set null" }),
    slug: text("slug").notNull(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    brand: text("brand").notNull().default(""),
    description: text("description").notNull().default(""),
    priceMinor: integer("price_minor").notNull(),
    compareAtMinor: integer("compare_at_minor"),
    imageUrl: text("image_url").notNull().default(""),
    images: jsonb("images").$type<string[]>().notNull().default([]),
    condition: text("condition").notNull().default("new"),
    stock: integer("stock").notNull().default(0),
    featured: boolean("featured").notNull().default(false),
    published: boolean("published").notNull().default(true),
    specifications: jsonb("specifications").$type<ProductSpecification[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_products_store_slug_unique").on(table.storeId, table.slug),
    unique("store_products_store_sku_unique").on(table.storeId, table.sku),
    index("store_products_store_published_idx").on(table.storeId, table.published),
    index("store_products_category_idx").on(table.storeId, table.categoryId),
    index("store_products_featured_idx").on(table.storeId, table.featured),
  ],
);

export const cartsTable = pgTable(
  "store_carts",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_carts_store_token_unique").on(table.storeId, table.token),
    index("store_carts_updated_idx").on(table.updatedAt),
  ],
);

export const cartItemsTable = pgTable(
  "store_cart_items",
  {
    id: serial("id").primaryKey(),
    cartId: integer("cart_id").notNull().references(() => cartsTable.id, { onDelete: "cascade" }),
    productId: integer("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_cart_items_cart_product_unique").on(table.cartId, table.productId),
    index("store_cart_items_cart_idx").on(table.cartId),
  ],
);

export const ordersTable = pgTable(
  "store_orders",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    orderNumber: text("order_number").notNull(),
    accessTokenHash: text("access_token_hash").notNull(),
    customerName: text("customer_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    address: text("address").notNull(),
    deliveryNote: text("delivery_note").notNull().default(""),
    status: text("status").notNull().default("pending_payment"),
    paymentStatus: text("payment_status").notNull().default("unavailable"),
    paymentReference: text("payment_reference"),
    currency: text("currency").notNull().default("NGN"),
    emailNotificationStatus: text("email_notification_status").notNull().default("not_configured"),
    subtotalMinor: integer("subtotal_minor").notNull(),
    deliveryMinor: integer("delivery_minor").notNull(),
    totalMinor: integer("total_minor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_orders_store_number_unique").on(table.storeId, table.orderNumber),
    index("store_orders_store_created_idx").on(table.storeId, table.createdAt),
    index("store_orders_store_status_idx").on(table.storeId, table.status),
    index("store_orders_customer_email_idx").on(table.storeId, table.email),
    unique("store_orders_payment_reference_unique").on(table.paymentReference),
  ],
);

export const orderItemsTable = pgTable(
  "store_order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id").notNull().references(() => ordersTable.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => productsTable.id, { onDelete: "set null" }),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    imageUrl: text("image_url").notNull().default(""),
    unitPriceMinor: integer("unit_price_minor").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (table) => [index("store_order_items_order_idx").on(table.orderId)],
);

export const supportTicketsTable = pgTable(
  "store_support_tickets",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    accessTokenHash: text("access_token_hash").notNull(),
    customerName: text("customer_name").notNull(),
    email: text("email").notNull(),
    subject: text("subject").notNull(),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("store_support_tickets_store_updated_idx").on(table.storeId, table.updatedAt),
    index("store_support_tickets_email_idx").on(table.storeId, table.email),
  ],
);

export const supportMessagesTable = pgTable(
  "store_support_messages",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id").notNull().references(() => supportTicketsTable.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    sender: text("sender").notNull().default("customer"),
    emailNotificationStatus: text("email_notification_status").notNull().default("not_configured"),
    readByAdminAt: timestamp("read_by_admin_at", { withTimezone: true }),
    readByCustomerAt: timestamp("read_by_customer_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("store_support_messages_ticket_idx").on(table.ticketId, table.createdAt)],
);

export const wishlistItemsTable = pgTable(
  "store_wishlist_items",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    productId: integer("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_wishlist_token_product_unique").on(table.storeId, table.tokenHash, table.productId),
    index("store_wishlist_token_idx").on(table.storeId, table.tokenHash),
  ],
);

export const productReviewsTable = pgTable(
  "store_product_reviews",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    productId: integer("product_id").notNull().references(() => productsTable.id, { onDelete: "cascade" }),
    customerName: text("customer_name").notNull(),
    email: text("email").notNull(),
    rating: integer("rating").notNull(),
    title: text("title").notNull().default(""),
    body: text("body").notNull(),
    status: text("status").notNull().default("pending"),
    verifiedPurchase: boolean("verified_purchase").notNull().default(false),
    storeReply: text("store_reply"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_product_reviews_email_product_unique").on(table.storeId, table.productId, table.email),
    index("store_product_reviews_product_status_idx").on(table.storeId, table.productId, table.status),
  ],
);

export const adminVerificationChallengesTable = pgTable(
  "store_admin_verification_challenges",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    clerkUserId: text("clerk_user_id").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("store_admin_challenges_store_user_unique").on(table.storeId, table.clerkUserId),
    index("store_admin_challenges_user_created_idx").on(table.storeId, table.clerkUserId, table.createdAt),
  ],
);

export const adminVerificationSessionsTable = pgTable(
  "store_admin_verification_sessions",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    clerkUserId: text("clerk_user_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("store_admin_sessions_user_idx").on(table.storeId, table.clerkUserId),
  ],
);

export const faqsTable = pgTable(
  "store_faqs",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (table) => [index("store_faqs_store_active_idx").on(table.storeId, table.active, table.sortOrder)],
);

export const adminActivityTable = pgTable(
  "store_admin_activity",
  {
    id: serial("id").primaryKey(),
    storeId: integer("store_id").notNull().references(() => storesTable.id, { onDelete: "cascade" }),
    clerkUserId: text("clerk_user_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("store_admin_activity_store_created_idx").on(table.storeId, table.createdAt)],
);
