import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { tenants } from "./schema";

export const heldCarts = pgTable("held_carts", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  cashierId: text("cashier_id"), // The user who held the cart
  customerName: text("customer_name"),
  customerData: jsonb("customer_data"),
  discount: doublePrecision("discount").default(0),
  deliveryType: text("delivery_type").default('take_away'),
  note: text("note"),
  totalAmount: doublePrecision("total_amount").notNull(),
  items: jsonb("items").notNull(), // Storing items as JSONB for simplicity since it's temporary
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cashDrawerTransactions = pgTable("cash_drawer_transactions", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull().references(() => tenants.id),
  cashierId: text("cashier_id"), 
  type: text("type").notNull(), // 'PAY_IN' or 'PAY_OUT'
  amount: doublePrecision("amount").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
