import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { tenants, invoices } from './schema';

export const ORDER_STATUS = {
  WFC: 'WFC',   // Waiting For Confirmation
  OUP: 'OUP',   // Order Under Process (In Kitchen)
  RTS: 'RTS',   // Ready to Serve (Dine-in)
  RFT: 'RFT',   // Ready for Takeaway
  RFD: 'RFD',   // Ready for Delivery
  OOW: 'OOW',   // Order on the Way (Assigned to driver / Dispatched)
  TA: 'TA',     // Takeaway Completed
  Srvd: 'Srvd', // Served (Dine-in)
  Dlvd: 'Dlvd', // Delivered
  CANCELLED: 'CANCELLED',
} as const;

export type OrderStatusCode = keyof typeof ORDER_STATUS;

export const ORDER_STATUS_DETAILS: Record<OrderStatusCode, { label: string; arabicLabel: string; color: string }> = {
  WFC: { label: 'Waiting For Confirmation', arabicLabel: 'في انتظار التأكيد', color: '#F59E0B' },
  OUP: { label: 'Order Under Process', arabicLabel: 'قيد التحضير بالمطبخ', color: '#3B82F6' },
  RTS: { label: 'Ready to Serve', arabicLabel: 'جاهز للتقديم', color: '#10B981' },
  RFT: { label: 'Ready for Takeaway', arabicLabel: 'جاهز للاستلام', color: '#10B981' },
  RFD: { label: 'Ready for Delivery', arabicLabel: 'جاهز للتوصيل', color: '#10B981' },
  OOW: { label: 'Order on the Way', arabicLabel: 'الطلب في الطريق', color: '#8B5CF6' },
  TA: { label: 'Takeaway Completed', arabicLabel: 'تم الاستلام سفري', color: '#059669' },
  Srvd: { label: 'Served', arabicLabel: 'تم التقديم محلي', color: '#059669' },
  Dlvd: { label: 'Delivered', arabicLabel: 'تم التوصيل', color: '#059669' },
  CANCELLED: { label: 'Cancelled', arabicLabel: 'ملغي', color: '#EF4444' },
};

export const ORDER_TYPES = ['dine_in', 'take_away', 'delivery', 'third_party_delivery'] as const;
export type OrderType = typeof ORDER_TYPES[number];

export const ORDER_CHANNELS = ['pos', 'online', 'third_party'] as const;
export type OrderChannel = typeof ORDER_CHANNELS[number];

export const THIRD_PARTY_AGGREGATORS = [
  'Jahez',
  'HungerStation',
  'Marsool',
  'ToYou',
  'Ninja',
  'Careem',
  'Custom'
] as const;

// 1. Delivery Drivers Fleet
export const deliveryDrivers = pgTable('delivery_drivers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  vehicleType: text('vehicle_type').default('bike').notNull(), // 'bike', 'car', 'van'
  vehiclePlate: text('vehicle_plate'),
  isActive: boolean('is_active').default(true).notNull(),
  isAvailable: boolean('is_available').default(true).notNull(),
  currentLatitude: doublePrecision('current_latitude'),
  currentLongitude: doublePrecision('current_longitude'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Delivery & POS Orders Management
export const deliveryOrders = pgTable('delivery_orders', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  orderNumber: text('order_number').notNull().unique(),
  invoiceId: text('invoice_id').references(() => invoices.id),
  orderType: text('order_type').notNull().default('take_away'), // 'dine_in', 'take_away', 'delivery', 'third_party_delivery'
  channel: text('channel').notNull().default('pos'), // 'pos', 'online', 'third_party'
  status: text('status').notNull().default(ORDER_STATUS.WFC),
  aggregator: text('aggregator'), // 'Jahez', 'HungerStation', etc.
  aggregatorReference: text('aggregator_reference'),
  customerName: text('customer_name'),
  customerPhone: text('customer_phone'),
  deliveryAddress: text('delivery_address'),
  deliveryLatitude: doublePrecision('delivery_latitude'),
  deliveryLongitude: doublePrecision('delivery_longitude'),
  tableNumber: text('table_number'),
  driverId: text('driver_id').references(() => deliveryDrivers.id),
  driverName: text('driver_name'),
  driverPhone: text('driver_phone'),
  vehicleInfo: text('vehicle_info'),
  deliveryFee: doublePrecision('delivery_fee').default(0).notNull(),
  subtotal: doublePrecision('subtotal').default(0).notNull(),
  taxAmount: doublePrecision('tax_amount').default(0).notNull(),
  discountAmount: doublePrecision('discount_amount').default(0).notNull(),
  totalAmount: doublePrecision('total_amount').default(0).notNull(),
  items: jsonb('items').notNull(), // Line items snapshot
  note: text('note'),
  estimatedTimeMinutes: integer('estimated_time_minutes').default(30).notNull(),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  cookingStartedAt: timestamp('cooking_started_at', { withTimezone: true }),
  readyAt: timestamp('ready_at', { withTimezone: true }),
  dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelReason: text('cancel_reason'),
  cancelledBy: text('cancelled_by'), // 'server', 'customer', 'admin'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 3. Order Status Audit Logs
export const orderStatusLogs = pgTable('order_status_logs', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull().references(() => tenants.id),
  orderId: text('order_id').notNull().references(() => deliveryOrders.id),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  changedBy: text('changed_by'),
  actorRole: text('actor_role').default('cashier').notNull(), // 'cashier', 'kitchen', 'driver', 'admin', 'customer'
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
