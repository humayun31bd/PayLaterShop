import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { sql, relations } from 'drizzle-orm';

export const roleEnum = { enum: ['SUPERADMIN', 'TENANT_ADMIN', 'TENANT_USER', 'EMPLOYEE'] };

export const tenants = pgTable('tenants', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  parentTenantId: text('parent_tenant_id').references((): any => tenants.id), // For Agency model (null = root/agency)
  name: text('name').notNull(),
  vatNumber: text('vat_number').notNull(),
  email: text('email').notNull().unique(),
  subdomain: text('subdomain').unique(),
  logoUrl: text('logo_url'),
  status: text('status').default('ACTIVE').notNull(),
  whatsappNumber: text('whatsapp_number'),
  address: text('address'),
  countryCode: text('country_code').default('SA'),
  currencyCode: text('currency_code').default('SAR'),
  currencySymbol: text('currency_symbol').default('SAR'),
  taxRate: doublePrecision('tax_rate').default(15),
  taxType: text('tax_type').default('VAT'),
  timezone: text('timezone').default('Asia/Riyadh'),
  dateFormat: text('date_format').default('YYYY-MM-DD'),
  decimalPlaces: integer('decimal_places').default(2),
  marketingPlan: text('marketing_plan').default('STANDARD'),

  // Multi-Gateway settings
  paymentGateway: text('payment_gateway').default('TAP').notNull(),
  stripeSecretKey: text('stripe_secret_key'),
  tapSecretKey: text('tap_secret_key'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [

  check('status_check', sql`${t.status} IN ('ACTIVE','SUSPENDED','PENDING')`),
  check('gateway_check', sql`${t.paymentGateway} IN ('TAP','STRIPE')`)
]);

export const users = pgTable('users', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').default('TENANT_USER').notNull(),
  // User-wise sidebar access: list of menu routes. NULL = role default (admins/TENANT_USER all, EMPLOYEE self-service only).
  menuAccess: jsonb('menu_access').$type<string[] | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tenantSettings = pgTable('tenant_settings', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull().unique(),
  businessType: text('business_type').default('Retail').notNull(),
  purchaseFlowType: text('purchase_flow_type').default('NORMAL').notNull(),
  productPolicy: jsonb('product_policy').default({}).notNull(),
  receiptSettings: jsonb('receipt_settings').default({}).notNull(),
  smtpSettings: jsonb('smtp_settings').default({}).notNull(),
  packagePlan: text('package_plan').default('free').notNull(),
  maxBranches: integer('max_branches').default(1).notNull(),
  maxUsers: integer('max_users').default(2).notNull(),
  monthlyBillLimit: integer('monthly_bill_limit').default(300).notNull(),
  featureFlags: jsonb('feature_flags').$type<Record<string, boolean>>().default({}).notNull(),
  // Business modules switched on for this tenant (JSON array of ModuleKey). NULL = all modules enabled.
  enabledModules: jsonb('enabled_modules').$type<string[] | { enabled: string[]; known: string[] } | null>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const apiKeys = pgTable('api_keys', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  keyHash: text().notNull().unique(),
  prefix: text().notNull(),
  scopes: jsonb('scopes').$type<string[]>().default(['INVOICE:READ']).notNull(),
  rateLimit: integer('rate_limit').default(500).notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const csidCertificates = pgTable('csid_certificates', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  type: text('type').notNull(),
  complianceRequestId: text('compliance_request_id'),
  binarySecurityToken: text('binary_security_token').notNull(),
  secret: text('secret').notNull(),
  kmsKeyId: text('kms_key_id'),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('type_check', sql`${t.type} IN ('COMPLIANCE','PRODUCTION')`)
]);

export const categories = pgTable('categories', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
});

export const subCategories = pgTable('sub_categories', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  categoryId: text('category_id').references(() => categories.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
});

export const units = pgTable('units', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(), // e.g., 'Kilogram'
  shortName: text('short_name').notNull(), // e.g., 'kg'
  baseUnit: boolean('base_unit').default(true).notNull(),
});
export const variationTemplates = pgTable('variation_templates', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(), // e.g., 'Size', 'Color'
});

export const variationValues = pgTable('variation_values', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  templateId: text('template_id').references(() => variationTemplates.id, { onDelete: 'cascade' }).notNull(),
  value: text('value').notNull(), // e.g., 'Small', 'Medium', 'Red'
});

export const products = pgTable('products', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  isCategoryWiseStock: boolean('is_category_wise_stock').default(false),
  categoryId: text('category_id').references(() => categories.id),
  isProductWiseStock: boolean('is_product_wise_stock').default(false),
  isParentProduct: boolean('is_parent_product').default(false),
  parentProductId: text('parent_product_id').references((): any => products.id, { onDelete: 'cascade' }),
  
  // Common Fields
  sku: text('sku'),
  name: text('name').notNull(),
  productName: text('product_name'),
  description: text('description'),
  brandId: text('brand_id'),
  barcode: text('barcode'),
  productTypeId: text('product_type_id'),
  imageUrls: jsonb('image_urls').default([]).notNull(),
  
  unitId: text('unit_id'),
  unitCode: text('unit_code').default('PCE').notNull(),
  isPacketOfPieces: boolean('is_packet_of_pieces').default(false),
  packetSize: integer('packet_size').default(1),
  isWeightBased: boolean('is_weight_based').default(false),
  weight: doublePrecision('weight').default(1),
  
  costPrice: doublePrecision('cost_price'),
  marginPercentage: doublePrecision('margin_percentage').default(20),
  price: doublePrecision('price').notNull(),
  baseSellingPrice: doublePrecision('base_selling_price'),
  retailPrice: doublePrecision('retail_price').default(1),
  distributorPrice: doublePrecision('distributor_price').default(1),
  specialPrice: doublePrecision('special_price').default(1),
  discountAmount: doublePrecision('discount_amount').default(0).notNull(),
  discountedPrice: doublePrecision('discounted_price'),
  taxCategoryId: text('tax_category_id'),
  stockQuantity: integer('stock_quantity').default(0).notNull(),
  stockInHand: integer('stock_in_hand').default(0),
  minStockLevel: integer('min_stock_level').default(5).notNull(),
  minOrderQty: integer('min_order_qty').default(0),
  isWholesaler: boolean('is_wholesaler').default(false),
  isDistributor: boolean('is_distributor').default(false),
  isPharmacy: boolean('is_pharmacy').default(false),

  // Electronics / Mobile
  isElectronics: boolean('is_electronics').default(false),
  isModelNumber: boolean('is_model_number').default(false),
  modelNumber: text('model_number'),
  isColorApplicable: boolean('is_color_applicable').default(false),
  colorId: text('color_id'),
  isStorageCapacityApplicable: boolean('is_storage_capacity_applicable').default(false),
  storageCapacity: text('storage_capacity'),
  storageCapacityId: text('storage_capacity_id'),
  isRamApplicable: boolean('is_ram_applicable').default(false),
  ram: text('ram'),
  ramId: text('ram_id'),
  isWarrantyApplicable: boolean('is_warranty_applicable').default(false),
  warrantyMonths: integer('warranty_months').default(0),
  warrantyPeriodsDays: integer('warrenty_periods_days').default(0),
  warrantyProviderId: text('warranty_provider_id'),
  isImeiRequired: boolean('is_imei_required').default(false),
  requiresSerialTracking: boolean('requires_serial_tracking').default(false),

  // Color & Size Variants
  isColorVariant: boolean('is_color_variant').default(false),
  colorVariantId: text('color_variant_id'),
  isSizeVariant: boolean('is_size_variant').default(false),
  sizeVariantId: text('size_variant_id'),
  sizeVariantIds: jsonb('size_variant_ids').default([]).notNull(),

  // Pharmacy
  isMedicine: boolean('is_medicine').default(false),
  isGenericNameApplicable: boolean('is_generic_name_applicable').default(false),
  genericName: text('generic_name'),
  isActiveIngredientApplicable: boolean('is_active_ingredient_applicable').default(false),
  activeIngredient: text('active_ingredient'),
  isStrengthApplicable: boolean('is_strength_applicable').default(false),
  strengthId: text('strength_id'),
  isDosageFormApplicable: boolean('is_dosage_form_applicable').default(false),
  dosageFormId: text('dosage_form_id'),
  isManufacturerApplicable: boolean('is_manufacturer_applicable').default(false),
  manufacturerId: text('manufacturer_id'),
  isMarketingAuthHolderApplicable: boolean('is_marketing_auth_holder_applicable').default(false),
  marketingAuthHolderId: text('marketing_auth_holder_id'),
  isPrescriptionRequired: boolean('is_prescription_required').default(false),
  controlledSubstanceSchedule: text('controlled_substance_schedule'),
  storageConditionId: text('storage_condition_id'),
  requiresBatchTracking: boolean('requires_batch_tracking').default(false),

  // Apparel
  isApparel: boolean('is_apparel').default(false),
  apparelProductTypeId: text('apparel_product_type_id'),
  fiberComposition: text('fiber_composition'),
  genderId: text('gender_id'),
  ageGroupId: text('age_group_id'),
  sizeId: text('size_id'),
  isUnderwear: boolean('is_underwear').default(false),
  isTaxExempt: boolean('is_tax_exempt').default(false),
  isDiscountable: boolean('is_discountable').default(true),
  isExcizable: boolean('is_excizable').default(false),

  // Loyalty & Display Flags
  isPointsApplicable: boolean('is_points_applicable').default(false),
  pointsPerProduct: integer('points_perproduct').default(0),
  isProductDisplayPosApp: boolean('is_product_display_pos_app').default(true),
  isProductDisplayWebsiteApp: boolean('is_product_display_website_app').default(false),
  isProductDisplayRackLabel: boolean('is_product_display_rack_label').default(false),
  isProductDisplayTag: boolean('is_product_display_tag').default(false),
  isProductDisplayPriceTag: boolean('is_product_display_price_tag').default(false),
  isProductDisplayHangingTag: boolean('is_product_display_hanging_tag').default(false),
  isProductDisplayElectronicScale: boolean('is_product_display_electronic_scale').default(false),
  isProductDisplayWeighingScale: boolean('is_product_display_weighing_scale').default(false),

  // E-commerce & Delivery Flags
  isVerifiedByBuyer: boolean('is_verified_by_buyer').default(false),
  isVerifiedBySupplier: boolean('is_verified_by_supplier').default(false),
  isOffers: boolean('is_offers').default(false),
  returnDays: integer('return_days').default(7),
  exchangeDays: integer('exchange_days').default(30),
  promisedDeliveryDays: integer('promised_delivery_days').default(2),
  isPaymentAvailableCod: boolean('is_payment_available_cod').default(true),
  isAcceleratedCheckoutAvailable: boolean('is_accelerated_checkout_available').default(false),
  isSubscriptionAvailable: boolean('is_subscription_available').default(false),

  isActive: boolean('is_active').default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_tenant_product_barcode').on(t.tenantId, t.barcode),
  check('price_check', sql`${t.price} >= 0`),
  check('stock_check', sql`${t.stockQuantity} >= 0`),
]);

export const productUnits = pgTable('product_units', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  unitCode: text('unit_code').notNull(), // e.g., 'CT' (Carton)
  conversionFactor: doublePrecision('conversion_factor').notNull(), // How many base units in this unit (e.g., 12.0000)
  barcode: text('barcode'), // Optional specific barcode for this unit (e.g., scanning a carton)
  price: doublePrecision('price'), // Optional specific price for this unit (overrides base price * factor)
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_tenant_product_unit_barcode').on(t.tenantId, t.barcode),
  check('conversion_factor_check', sql`${t.conversionFactor} > 0`),
  check('unit_price_check', sql`${t.price} IS NULL OR ${t.price} >= 0`)
]);

export const branches = pgTable('branches', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  address: text('address'),
  isMainBranch: boolean('is_main_branch').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const warehouses = pgTable('warehouses', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  branchId: text('branch_id').references(() => branches.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  location: text('location'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const counters = pgTable('counters', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  branchId: text('branch_id').references(() => branches.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(), // e.g. "Counter 1", "Main Register"
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const counterSessions = pgTable('counter_sessions', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  counterId: text('counter_id').references(() => counters.id, { onDelete: 'cascade' }).notNull(),
  userId: text('user_id').references(() => users.id).notNull(), // The cashier opening the session
  openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  openingBalance: doublePrecision('opening_balance').default(0).notNull(),
  closingBalance: doublePrecision('closing_balance'), // calculated when closed
  cashSales: doublePrecision('cash_sales').default(0), // updated iteratively or at close
  transferAmount: doublePrecision('transfer_amount').default(0), // amount taken out/dropped
  status: text('status').default('OPEN').notNull(), // OPEN, CLOSED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('session_status_check', sql`${t.status} IN ('OPEN','CLOSED')`)
]);

export const branchInventory = pgTable('branch_inventory', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  branchId: text('branch_id').references(() => branches.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  stockQuantity: integer('stock_quantity').default(0).notNull(),
  minStockLevel: integer('min_stock_level').default(5).notNull(),
  shelfLocation: text('shelf_location'), // e.g., 'Aisle 3, Shelf B'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_tenant_branch_product').on(t.tenantId, t.branchId, t.productId),
  check('branch_stock_check', sql`${t.stockQuantity} >= 0`),
]);

export const clients = pgTable('clients', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  vatNumber: text(),
  address: text('address'),
  email: text('email'),
  phoneNumber: text('phone_number'),
  country: text('country'),
  state: text('state'),
  city: text('city'),
  customerType: text('customer_type').default('newCustomer'),
  funds: doublePrecision('funds').default(0),
  dues: doublePrecision('dues').default(0),
  permitCredit: boolean('permit_credit').default(false).notNull(),
  creditLimit: doublePrecision('credit_limit').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_tenant_client_name').on(t.tenantId, t.name),

]);

export const suppliers = pgTable('suppliers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  vatNumber: text(),
  crNumber: text('cr_number'),
  address: text('address'),
  email: text('email'),
  phoneNumber: text('phone_number'),
  bankDetails: text('bank_details'),
  category: text('category').default('MERCHANDISE'),
  supplierTier: text('supplier_tier').default('TIER_2_STANDARD'),
  paymentTerms: text('payment_terms').default('NET_30'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_tenant_supplier_name').on(t.tenantId, t.name)
]);

export const purchaseInvoices = pgTable('purchase_invoices', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  supplierId: text('supplier_id').references(() => suppliers.id).notNull(),
  invoiceNumber: text('invoice_number').notNull(),
  issueDate: timestamp('issue_date', { withTimezone: true }).notNull(),
  dueDate: timestamp('due_date', { withTimezone: true }),
  subtotalAmount: doublePrecision('subtotal_amount').notNull(),
  totalVatAmount: doublePrecision('total_vat_amount').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  paymentStatus: text('payment_status').default('UNPAID').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('purchase_payment_status_check', sql`${t.paymentStatus} IN ('UNPAID','PAID','PARTIAL')`)
]);

export const purchaseInvoiceLineItems = pgTable('purchase_invoice_line_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  purchaseInvoiceId: text('purchase_invoice_id').references(() => purchaseInvoices.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id').references(() => products.id),
  description: text('description').notNull(),
  quantity: doublePrecision('quantity').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
  vatRate: doublePrecision('vat_rate').default(15).notNull(),
  subtotalAmount: doublePrecision('subtotal_amount').notNull(),
  vatAmount: doublePrecision('vat_amount').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
});

export const supplierQuotations = pgTable('supplier_quotations', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  supplierId: text('supplier_id').references(() => suppliers.id).notNull(),
  quotationNumber: text('quotation_number').notNull(),
  issueDate: timestamp('issue_date', { withTimezone: true }).notNull(),
  validUntil: timestamp('valid_until', { withTimezone: true }),
  subtotalAmount: doublePrecision('subtotal_amount').notNull(),
  totalVatAmount: doublePrecision('total_vat_amount').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  supplierRefNo: text('supplier_ref_no'),
  documentUrl: text('document_url'),
  status: text('status').default('SUBMITTED').notNull(),
  remarks: text('remarks'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const supplierQuotationItems = pgTable('supplier_quotation_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  quotationId: text('quotation_id').references(() => supplierQuotations.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id').references(() => products.id),
  description: text('description').notNull(),
  quantity: doublePrecision('quantity').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
  vatRate: doublePrecision('vat_rate').default(15).notNull(),
  subtotalAmount: doublePrecision('subtotal_amount').notNull(),
  vatAmount: doublePrecision('vat_amount').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
});

export const quotationComparativeStatements = pgTable('quotation_comparative_statements', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  csNumber: text('cs_number').notNull(),
  title: text('title').notNull(),
  status: text('status').default('PENDING').notNull(),
  winningQuotationId: text('winning_quotation_id').references(() => supplierQuotations.id),
  remarks: text('remarks'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const csItems = pgTable('cs_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  csId: text('cs_id').references(() => quotationComparativeStatements.id, { onDelete: 'cascade' }).notNull(),
  quotationId: text('quotation_id').references(() => supplierQuotations.id).notNull(),
  isWinningBid: boolean('is_winning_bid').default(false).notNull(),
  score: doublePrecision('score').default(0),
  financialScore: doublePrecision('financial_score').default(0),
  deliveryScore: doublePrecision('delivery_score').default(0),
  technicalScore: doublePrecision('technical_score').default(80),
  compositeScore: doublePrecision('composite_score').default(0),
  deliveryLeadDays: integer('delivery_lead_days').default(7),
  rank: integer('rank').default(1),
  isLowestPrice: boolean('is_lowest_price').default(false),
  isHighestScore: boolean('is_highest_score').default(false),
});

export const cashBookEntries = pgTable('cash_book_entries', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  type: text('type').notNull(),
  amount: doublePrecision('amount').notNull(),
  category: text('category'),
  description: text('description'),
  referenceId: text('reference_id'),
  entryDate: timestamp('entry_date', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('cash_book_type_check', sql`${t.type} IN ('IN','OUT')`)
]);

export const invoices = pgTable('invoices', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id).notNull(),
  clientId: text('client_id').references(() => clients.id),
  counterId: text('counter_id').references(() => counters.id),
  branchId: text('branch_id').references(() => branches.id),
  costCenterId: text('cost_center_id'), // Will be linked conceptually since cost centers are in accounting_schema
  originalInvoiceId: text('original_invoice_id'),
  invoiceNumber: text('invoice_number').notNull(),
  invoiceType: text('invoice_type').notNull(),
  invoiceTypeCode: text().default('388').notNull(),

  sellerName: text('seller_name').notNull(),
  sellerVat: text().notNull(),
  sellerAddress: text('seller_address').notNull(),

  buyerName: text('buyer_name'),
  buyerVat: text(),
  buyerAddress: text('buyer_address'),

  subtotalAmount: doublePrecision('subtotal_amount').notNull(),
  totalVatAmount: doublePrecision('total_vat_amount').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
  currencyCode: text().default('SAR').notNull(),

  issueDatetime: timestamp('issue_datetime', { withTimezone: true }).notNull(),
  invoiceHash: text(),
  previousHash: text(),
  ublXmlS3Key: text('ubl_xml_s3_key'),
  pdfS3Key: text('pdf_s3_key'),
  qrCodeBase64: text('qr_code_base64'),

  zatcaStatus: text('zatca_status').default('PENDING').notNull(),
  zatcaWarnings: jsonb('zatca_warnings'),
  zatcaErrors: jsonb('zatca_errors'),
  zatcaClearedAt: timestamp('zatca_cleared_at', { withTimezone: true }),

  whatsappStatus: text('whatsapp_status').default('PENDING').notNull(),

  paymentStatus: text('payment_status').default('UNPAID').notNull(),
  paymentGateway: text('payment_gateway'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  deliveryType: text('delivery_type').default('take_away'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_tenant_invoice_number').on(t.tenantId, t.invoiceNumber),
  check('invoice_type_check', sql`${t.invoiceType} IN ('STANDARD','SIMPLIFIED')`),
  check('invoice_type_code_check', sql`${t.invoiceTypeCode} IN ('388','381','383')`),

  check('zatca_status_check', sql`${t.zatcaStatus} IN ('PENDING','CLEARED','REPORTED','FAILED','QUEUED')`),
  check('whatsapp_status_check', sql`${t.whatsappStatus} IN ('PENDING','QUEUED','SENT','DELIVERED','READ','FAILED')`),
  check('payment_status_check', sql`${t.paymentStatus} IN ('UNPAID','PAID','REFUNDED','PARTIAL')`)
]);

export const invoiceLineItems = pgTable('invoice_line_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  invoiceId: text('invoice_id').references(() => invoices.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id').references(() => products.id),
  lineNumber: integer('line_number').notNull(),
  description: text('description').notNull(),
  quantity: doublePrecision('quantity').notNull(),
  unitCode: text('unit_code').default('PCE').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
  discountAmount: doublePrecision('discount_amount').default(0).notNull(),
  taxPercent: doublePrecision('tax_percent').default(15).notNull(),
  taxAmount: doublePrecision('tax_amount').notNull(),
  lineTotal: doublePrecision('line_total').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('quantity_check', sql`${t.quantity} > 0`),
  check('unit_price_check', sql`${t.unitPrice} >= 0`)
]);

export const invoicePayments = pgTable('invoice_payments', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  invoiceId: text('invoice_id').references(() => invoices.id, { onDelete: 'cascade' }).notNull(),
  paymentMethod: text('payment_method').notNull(), // CASH, CARD, BANK, CREDIT
  amount: doublePrecision('amount').notNull(),
  referenceNumber: text('reference_number'), // For card authorization, check number, etc.
  paymentDate: timestamp('payment_date', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('payment_method_check', sql`${t.paymentMethod} IN ('CASH','CARD','BANK','CREDIT')`),
  check('amount_check', sql`${t.amount} >= 0`)
]);

export const whatsappMessages = pgTable('whatsapp_messages', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  invoiceId: text('invoice_id').references(() => invoices.id).notNull(),
  tenantId: text('tenant_id').references(() => tenants.id).notNull(),
  waMessageId: text('wa_message_id').unique(),
  phoneNumber: text('phone_number').notNull(),
  templateName: text('template_name').notNull(),
  payload: jsonb('payload').notNull(),
  status: text('status').default('QUEUED').notNull(),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  readAt: timestamp('read_at', { withTimezone: true }),
  failedAt: timestamp('failed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('status_check', sql`${t.status} IN ('QUEUED','SENT','DELIVERED','READ','FAILED')`)
]);

export const webhookEvents = pgTable('webhook_events', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id),
  source: text('source').notNull(),
  eventType: text('event_type').notNull(),
  referenceId: text('reference_id'),
  payload: jsonb('payload').notNull(),
  isProcessed: boolean('is_processed').default(false).notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
  errorMessage: text('error_message'),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('source_check', sql`${t.source} IN ('META','MOYASAR','PAYTABS','ZATCA')`)
]);

export const billingCredits = pgTable('billing_credits', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id).notNull(),
  transactionType: text('transaction_type').notNull(),
  amount: doublePrecision('amount').notNull(),
  balanceAfter: doublePrecision('balance_after').notNull(),
  description: text('description'),
  invoiceId: text('invoice_id').references(() => invoices.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('transaction_type_check', sql`${t.transactionType} IN ('TOPUP','DEDUCT','REFUND')`)
]);

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id),
  actorType: text('actor_type').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type'),
  resourceId: text('resource_id'),
  metadata: jsonb('metadata'),
  ipAddress: text('ip_address'), // Using varchar for INET representation
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('actor_type_check', sql`${t.actorType} IN ('TENANT','ADMIN','SYSTEM')`)
]);

export const loginAttempts = pgTable('login_attempts', {
  id: text('id').$defaultFn(() => crypto.randomUUID()).primaryKey(),
  email: text('email').notNull().unique(),
  attempts: integer('attempts').default(0).notNull(),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- SaaS Tables ---

export const packages = pgTable('packages', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text('name').notNull(),
  type: text('type').notNull(), // AGENCY or END_USER
  price: doublePrecision('price').notNull(),
  billingCycle: text('billing_cycle').default('MONTHLY').notNull(),
  features: jsonb('features').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('type_check', sql`${t.type} IN ('AGENCY','END_USER')`),
  check('billing_cycle_check', sql`${t.billingCycle} IN ('MONTHLY','YEARLY')`)
]);

export const subscriptions = pgTable('subscriptions', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  packageId: text('package_id').references(() => packages.id).notNull(),
  status: text('status').default('ACTIVE').notNull(),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull(),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('status_check', sql`${t.status} IN ('ACTIVE','CANCELED','PAST_DUE','TRIAL')`)
]);

export const invoicesRelations = relations(invoices, ({ many }) => ({
  payments: many(invoicePayments),
}));

export const invoicePaymentsRelations = relations(invoicePayments, ({ one }) => ({
  invoice: one(invoices, {
    fields: [invoicePayments.invoiceId],
    references: [invoices.id],
  }),
}));

export const productsRelations = relations(products, ({ many }) => ({
  units: many(productUnits),
}));

export const productUnitsRelations = relations(productUnits, ({ one }) => ({
  product: one(products, {
    fields: [productUnits.productId],
    references: [products.id],
  }),
}));

export const tenantTranslations = pgTable('tenant_translations', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  key: text('key').notNull(),
  enValue: text('en_value').notNull(),
  arValue: text('ar_value').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('tenant_key_idx').on(t.tenantId, t.key)
]);

export const purchaseOrders = pgTable('purchase_orders', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  poNumber: text('po_number').notNull(),
  supplierId: text('supplier_id').notNull(),
  supplierName: text('supplier_name'),
  csId: text('cs_id'),
  quotationId: text('quotation_id'),
  status: text('status').default('ISSUED').notNull(),
  issueDate: text('issue_date').notNull(),
  expectedDeliveryDate: text('expected_delivery_date'),
  subtotalAmount: doublePrecision('subtotal_amount').default(0).notNull(),
  vatAmount: doublePrecision('vat_amount').default(0).notNull(),
  totalAmount: doublePrecision('total_amount').default(0).notNull(),
  currency: text('currency').default('SAR').notNull(),
  notes: text('notes'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const purchaseOrderItems = pgTable('purchase_order_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  poId: text('po_id').references(() => purchaseOrders.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id'),
  description: text('description').notNull(),
  quantity: doublePrecision('quantity').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
  vatRate: doublePrecision('vat_rate').default(15).notNull(),
  subtotalAmount: doublePrecision('subtotal_amount').notNull(),
  vatAmount: doublePrecision('vat_amount').notNull(),
  totalAmount: doublePrecision('total_amount').notNull(),
});

export const goodsReceivedNotes = pgTable('goods_received_notes', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  grnNumber: text('grn_number').notNull(),
  poId: text('po_id').references(() => purchaseOrders.id),
  poNumber: text('po_number'),
  supplierId: text('supplier_id').notNull(),
  warehouseId: text('warehouse_id'),
  receivedDate: text('received_date').notNull(),
  status: text('status').default('RECEIVED').notNull(),
  deliveryNoteNumber: text('delivery_note_number'),
  remarks: text('remarks'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const grnItems = pgTable('grn_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  grnId: text('grn_id').references(() => goodsReceivedNotes.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id'),
  description: text('description').notNull(),
  orderedQuantity: doublePrecision('ordered_quantity').notNull(),
  receivedQuantity: doublePrecision('received_quantity').notNull(),
  unitPrice: doublePrecision('unit_price').notNull(),
});

export const qualityCheckRecords = pgTable('quality_check_records', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  qcNumber: text('qc_number').notNull(),
  grnId: text('grn_id').references(() => goodsReceivedNotes.id).notNull(),
  grnNumber: text('grn_number'),
  inspectorName: text('inspector_name'),
  checkDate: text('check_date').notNull(),
  overallStatus: text('overall_status').default('PASSED').notNull(),
  totalReceived: doublePrecision('total_received').default(0).notNull(),
  totalAccepted: doublePrecision('total_accepted').default(0).notNull(),
  totalRejected: doublePrecision('total_rejected').default(0).notNull(),
  totalExchanged: doublePrecision('total_exchanged').default(0).notNull(),
  remarks: text('remarks'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const qcItems = pgTable('qc_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  qcId: text('qc_id').references(() => qualityCheckRecords.id, { onDelete: 'cascade' }).notNull(),
  description: text('description').notNull(),
  receivedQuantity: doublePrecision('received_quantity').notNull(),
  acceptedQuantity: doublePrecision('accepted_quantity').notNull(),
  rejectedQuantity: doublePrecision('rejected_quantity').notNull(),
  exchangedQuantity: doublePrecision('exchanged_quantity').notNull(),
  status: text('status').default('PASSED').notNull(),
  defectReason: text('defect_reason'),
});

export const supplierBills = pgTable('supplier_bills', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  billNumber: text('bill_number').notNull(),
  supplierId: text('supplier_id').notNull(),
  supplierName: text('supplier_name'),
  poId: text('po_id'),
  grnId: text('grn_id'),
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date'),
  subtotalAmount: doublePrecision('subtotal_amount').default(0).notNull(),
  discountAmount: doublePrecision('discount_amount').default(0).notNull(),
  vatAmount: doublePrecision('vat_amount').default(0).notNull(),
  totalAmount: doublePrecision('total_amount').default(0).notNull(),
  paidAmount: doublePrecision('paid_amount').default(0).notNull(),
  paymentStatus: text('payment_status').default('UNPAID').notNull(),
  referenceDocUrl: text('reference_doc_url'),
  referenceDocName: text('reference_doc_name'),
  remarks: text('remarks'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const inventoryTransfers = pgTable('inventory_transfers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  transferNumber: text('transfer_number').notNull(),
  fromWarehouseId: text('from_warehouse_id').notNull(),
  fromWarehouseName: text('from_warehouse_name'),
  toWarehouseId: text('to_warehouse_id').notNull(),
  toWarehouseName: text('to_warehouse_name'),
  status: text('status').default('COMPLETED').notNull(),
  transferDate: text('transfer_date').notNull(),
  remarks: text('remarks'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const inventoryTransferItems = pgTable('inventory_transfer_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  transferId: text('transfer_id').references(() => inventoryTransfers.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id'),
  productName: text('product_name').notNull(),
  quantity: doublePrecision('quantity').notNull(),
});

export const inventoryAdjustments = pgTable('inventory_adjustments', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  adjustmentNumber: text('adjustment_number').notNull(),
  warehouseId: text('warehouse_id').notNull(),
  warehouseName: text('warehouse_name'),
  reason: text('reason').notNull(),
  status: text('status').default('APPROVED').notNull(),
  adjustedBy: text('adjusted_by'),
  adjustmentDate: text('adjustment_date').notNull(),
  remarks: text('remarks'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const inventoryAdjustmentItems = pgTable('inventory_adjustment_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  adjustmentId: text('adjustment_id').references(() => inventoryAdjustments.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id'),
  productName: text('product_name').notNull(),
  adjustmentType: text('adjustment_type').notNull(),
  quantity: doublePrecision('quantity').notNull(),
});

export const supplierReturns = pgTable('supplier_returns', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  returnNumber: text('return_number').notNull(),
  debitNoteNumber: text('debit_note_number'),
  supplierId: text('supplier_id').notNull(),
  supplierName: text('supplier_name'),
  originalBillId: text('original_bill_id'),
  billNumber: text('bill_number'),
  returnDate: text('return_date').notNull(),
  reason: text('reason').default('DEFECTIVE').notNull(),
  subtotalAmount: doublePrecision('subtotal_amount').default(0).notNull(),
  vatAmount: doublePrecision('vat_amount').default(0).notNull(),
  totalAmount: doublePrecision('total_amount').default(0).notNull(),
  status: text('status').default('DRAFT').notNull(),
  refundStatus: text('refund_status').default('PENDING').notNull(),
  remarks: text('remarks'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const supplierReturnItems = pgTable('supplier_return_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  returnId: text('return_id').references(() => supplierReturns.id, { onDelete: 'cascade' }).notNull(),
  productId: text('product_id'),
  itemDescription: text('item_description').notNull(),
  unitPrice: doublePrecision('unit_price').default(0).notNull(),
  quantity: doublePrecision('quantity').default(1).notNull(),
  vatRate: doublePrecision('vat_rate').default(15.0).notNull(),
  vatAmount: doublePrecision('vat_amount').default(0).notNull(),
  totalAmount: doublePrecision('total_amount').default(0).notNull(),
  reason: text('reason'),
});

export * from './hr_schema';
export * from './accounting_schema';
// Per-tenant running counters for document numbers (was created at runtime under SQLite).
export const documentSequences = pgTable('document_sequences', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  documentType: text('document_type').notNull(),
  datePrefix: text('date_prefix').notNull(),
  currentSequence: integer('current_sequence').default(0).notNull(),
  updatedAt: text('updated_at').default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (t) => [
  unique('uq_document_sequences').on(t.tenantId, t.documentType, t.datePrefix),
]);
