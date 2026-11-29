import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { tenants, categories, units, products as baseProducts } from './schema';

// System-level lookup tables (No tenant_id needed)
export const productTypes = pgTable('product_types', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  typeName: text('type_name').notNull().unique(), // 'FMCG', 'ELECTRONICS', 'PHARMACY', 'APPAREL'
});

export const apparelProductTypes = pgTable('apparel_product_types', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  typeName: text('type_name').notNull().unique(), // 'TEXTILE', 'LEATHER', 'FOOTWEAR'
});

export const genders = pgTable('genders', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  genderName: text('gender_name').notNull().unique(), // 'Men', 'Women', 'Unisex'
});

export const ageGroups = pgTable('age_groups', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  ageGroupName: text('age_group_name').notNull().unique(), // 'ADULT', 'CHILD', 'INFANT'
});

export const countriesOfOrigin = pgTable('countries_of_origin', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  countryName: text('country_name').notNull().unique(),
  countryCode: text('country_code').unique(),
});

// Tenant-Level Lookup Tables
export const brands = pgTable('brands', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  brandName: text('brand_name').notNull(),
}, (t) => [
  unique('uq_brand_tenant').on(t.tenantId, t.brandName),
]);

export const taxCategories = pgTable('tax_categories', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  categoryName: text('category_name').notNull(),
  taxRate: doublePrecision('tax_rate').notNull(),
}, (t) => [
  unique('uq_tax_category_tenant').on(t.tenantId, t.categoryName),
]);

export const colors = pgTable('colors', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  colorName: text('color_name').notNull(),
}, (t) => [
  unique('uq_color_tenant').on(t.tenantId, t.colorName),
]);

export const sizes = pgTable('sizes', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  sizeName: text('size_name').notNull(), // 'Small', 'Medium', '42', 'XL'
}, (t) => [
  unique('uq_size_tenant').on(t.tenantId, t.sizeName),
]);

export const strengths = pgTable('strengths', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  strengthValue: text('strength_value').notNull(),
}, (t) => [
  unique('uq_strength_tenant').on(t.tenantId, t.strengthValue),
]);

export const dosageForms = pgTable('dosage_forms', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  formName: text('form_name').notNull(),
}, (t) => [
  unique('uq_dosage_form_tenant').on(t.tenantId, t.formName),
]);

export const manufacturers = pgTable('manufacturers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  manufacturerName: text('manufacturer_name').notNull(),
}, (t) => [
  unique('uq_manufacturer_tenant').on(t.tenantId, t.manufacturerName),
]);

export const marketingAuthHolders = pgTable('marketing_authorization_holders', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  holderName: text('holder_name').notNull(),
}, (t) => [
  unique('uq_mah_tenant').on(t.tenantId, t.holderName),
]);

export const storageConditions = pgTable('storage_conditions', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  conditionName: text('condition_name').notNull(),
}, (t) => [
  unique('uq_storage_cond_tenant').on(t.tenantId, t.conditionName),
]);

// The Unified Products Table
export const unifiedProducts = pgTable('unified_products', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  isCategoryWiseStock: boolean('is_category_wise_stock').default(false),
  categoryId: text('category_id').references(() => categories.id), 
  isProductWiseStock: boolean('is_product_wise_stock').default(false),
  isParentProduct: boolean('is_parent_product').default(false),
  parentProductId: text('parent_product_id').references((): AnyPgColumn => unifiedProducts.id, { onDelete: 'cascade' }),
  
  // Common Fields
  sku: text('sku').notNull(),
  productName: text('product_name').notNull(),
  name: text('name'),
  description: text('description'),
  brandId: text('brand_id').references(() => brands.id),
  barcode: text('barcode'),
  productTypeId: text('product_type_id').references(() => productTypes.id),
  imageUrls: jsonb('image_urls').default([]).notNull(),
  
  unitId: text('unit_id').references(() => units.id), 
  isPacketOfPieces: boolean('is_packet_of_pieces').default(false),
  packetSize: integer('packet_size').default(1),
  isWeightBased: boolean('is_weight_based').default(false),
  weight: doublePrecision('weight').default(1),
  packSize: text('pack_size'),
  
  costPrice: doublePrecision('cost_price').default(0),
  marginPercentage: doublePrecision('margin_percentage').default(20),
  baseSellingPrice: doublePrecision('base_selling_price').notNull(),
  price: doublePrecision('price'),
  retailPrice: doublePrecision('retail_price').default(1),
  distributorPrice: doublePrecision('distributor_price').default(1),
  specialPrice: doublePrecision('special_price').default(1),
  discountedPrice: doublePrecision('discounted_price'),
  taxCategoryId: text('tax_category_id').references(() => taxCategories.id),
  stockInHand: integer('stock_in_hand').default(0),
  stockQuantity: integer('stock_quantity').default(0),
  minOrderQty: integer('min_order_qty').default(0),
  minStockLevel: integer('min_stock_level').default(5),
  isWholesaler: boolean('is_wholesaler').default(false),
  isDistributor: boolean('is_distributor').default(false),
  isPharmacy: boolean('is_pharmacy').default(false),
  
  // Dimensions & Weight
  weightKg: doublePrecision('weight_kg'),
  lengthCm: doublePrecision('length_cm'),
  widthCm: doublePrecision('width_cm'),
  heightCm: doublePrecision('height_cm'),

  // Electronics / Mobile
  isElectronics: boolean('is_electronics').default(false),
  isModelNumber: boolean('is_model_number').default(false),
  modelNumber: text('model_number'),
  isColorApplicable: boolean('is_color_applicable').default(false),
  colorId: text('color_id').references(() => colors.id),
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
  strengthId: text('strength_id').references(() => strengths.id),
  isDosageFormApplicable: boolean('is_dosage_form_applicable').default(false),
  dosageFormId: text('dosage_form_id').references(() => dosageForms.id),
  isManufacturerApplicable: boolean('is_manufacturer_applicable').default(false),
  manufacturerId: text('manufacturer_id').references(() => manufacturers.id),
  isMarketingAuthHolderApplicable: boolean('is_marketing_auth_holder_applicable').default(false),
  marketingAuthHolderId: text('marketing_auth_holder_id').references(() => marketingAuthHolders.id),
  isPrescriptionRequired: boolean('is_prescription_required').default(false),
  controlledSubstanceSchedule: text('controlled_substance_schedule'),
  storageConditionId: text('storage_condition_id').references(() => storageConditions.id),
  requiresBatchTracking: boolean('requires_batch_tracking').default(false),

  // Apparel
  isApparel: boolean('is_apparel').default(false),
  apparelProductTypeId: text('apparel_product_type_id').references(() => apparelProductTypes.id),
  fiberComposition: text('fiber_composition'),
  genderId: text('gender_id').references(() => genders.id),
  ageGroupId: text('age_group_id').references(() => ageGroups.id),
  sizeId: text('size_id').references(() => sizes.id),
  isUnderwear: boolean('is_underwear').default(false),
  isTaxExempt: boolean('is_tax_exempt').default(false),
  isDiscountable: boolean('is_discountable').default(true),
  isExcizable: boolean('is_excizable').default(false),

  // Points & Display Flags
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

  // E-commerce, Verification & Delivery Flags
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
  unique('uq_unified_product_sku').on(t.tenantId, t.sku),
]);

export const productCompliances = pgTable('product_compliances', {
  productId: text('product_id').primaryKey().references(() => unifiedProducts.id, { onDelete: 'cascade' }),
  hsCode: text('hs_code'),
  countryOfOriginId: text('country_of_origin_id').references(() => countriesOfOrigin.id),
  complianceData: jsonb('compliance_data').default('{}').notNull(),
  complianceStatus: text('compliance_status').default('PENDING'),
  lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }).defaultNow(),
});

// Modifiers (Extra features like 'Extra Cheese', 'Sauces')
export const modifierGroups = pgTable('modifier_groups', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(), // 'Toppings', 'Sauces'
  isRequired: boolean('is_required').default(false),
  minSelections: integer('min_selections').default(0),
  maxSelections: integer('max_selections'),
});

export const productModifiers = pgTable('product_modifiers', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  groupId: text('group_id').references(() => modifierGroups.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(), // 'Extra Cheese'
  priceAdjustment: doublePrecision('price_adjustment').default(0),
});

export const unifiedProductModifierGroups = pgTable('unified_product_modifier_groups', {
  productId: text('product_id').references(() => unifiedProducts.id, { onDelete: 'cascade' }).notNull(),
  groupId: text('group_id').references(() => modifierGroups.id, { onDelete: 'cascade' }).notNull(),
}, (t) => [
  unique('uq_product_modifier_group').on(t.productId, t.groupId),
]);

// Product Bundles (Combos / Kits)
export const productBundleItems = pgTable('product_bundle_items', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  bundleProductId: text('bundle_product_id').references(() => unifiedProducts.id, { onDelete: 'cascade' }).notNull(), // The combo pack
  componentProductId: text('component_product_id').references(() => unifiedProducts.id, { onDelete: 'cascade' }).notNull(), // The individual item
  quantity: doublePrecision('quantity').notNull(),
});

// Serial Number Tracking
export const serialNumberTracking = pgTable('serial_number_tracking', {
  serialId: text('serial_id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  productId: text('product_id').references(() => unifiedProducts.id, { onDelete: 'cascade' }).notNull(),
  serialNumber: text('serial_number').notNull(),
  supplierId: text('supplier_id'),
  shipmentId: text('shipment_id'),
  invoiceId: text('invoice_id'),
  returnId: text('return_id'),
  warehouseId: text('warehouse_id'),
  locationBin: text('location_bin'),
  status: text('status').default('IN_STOCK').notNull(),
  soldAt: timestamp('sold_at', { withTimezone: true }),
  salesOrderId: text('sales_order_id'),
  customerId: text('customer_id'),
  warrantyExpiry: timestamp('warranty_expiry', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const serialTransactions = pgTable('serial_transactions', {
  transactionId: text('transaction_id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  serialId: text('serial_id').references(() => serialNumberTracking.serialId, { onDelete: 'cascade' }).notNull(),
  transactionType: text('transaction_type').notNull(),
  documentType: text('document_type').notNull(),
  documentId: text('document_id').notNull(),
  fromLocation: text('from_location'),
  toLocation: text('to_location'),
  performedBy: text('performed_by'),
  transactionAt: timestamp('transaction_at', { withTimezone: true }).defaultNow().notNull(),
});

// Batch Number Tracking
export const batchNumberTracking = pgTable('batch_number_tracking', {
  batchId: text('batch_id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  productId: text('product_id').references(() => unifiedProducts.id, { onDelete: 'cascade' }).notNull(),
  batchNumber: text('batch_number').notNull(),
  receivedQuantity: integer('received_quantity').notNull(),
  remainingQuantity: integer('remaining_quantity').notNull(),
  manufacturingDate: timestamp('manufacturing_date', { withTimezone: true }),
  expiryDate: timestamp('expiry_date', { withTimezone: true }),
  purchaseId: text('purchase_id'),
  supplierId: text('supplier_id'),
  warehouseId: text('warehouse_id'),
  locationBin: text('location_bin'),
  isExpired: boolean('is_expired').default(false).notNull(),
  status: text('status').default('ACTIVE').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_product_batch_number').on(t.productId, t.batchNumber),
]);

export const batchTransactions = pgTable('batch_transactions', {
  transactionId: text('transaction_id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  batchId: text('batch_id').references(() => batchNumberTracking.batchId, { onDelete: 'cascade' }).notNull(),
  transactionType: text('transaction_type').notNull(),
  documentType: text('document_type').notNull(),
  documentId: text('document_id').notNull(),
  quantity: integer('quantity').notNull(),
  fromLocation: text('from_location'),
  toLocation: text('to_location'),
  performedBy: text('performed_by'),
  transactionAt: timestamp('transaction_at', { withTimezone: true }).defaultNow().notNull(),
});

export const batchWiseStock = pgTable('batch_wise_stock', {
  productId: text('product_id').references(() => unifiedProducts.id, { onDelete: 'cascade' }).notNull(),
  batchId: text('batch_id').references(() => batchNumberTracking.batchId, { onDelete: 'cascade' }).notNull(),
  quantity: integer('quantity').notNull(),
});

export const subscriptionTracking = pgTable('subscription_tracking', {
  subscriptionId: text('subscription_id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  subscriptionTrackingId: text('subscription_tracking_id').notNull(),
  planName: text('plan_name').notNull(),
  planDescription: text('plan_description').notNull(),
  planPrice: doublePrecision('plan_price').notNull(),
  planInterval: text('plan_interval').notNull(),
  planIntervalCount: integer('plan_interval_count').notNull(),
  planStatus: text('plan_status').default('ACTIVE').notNull(),
  planCreatedAt: timestamp('plan_created_at', { withTimezone: true }).defaultNow().notNull(),
  planUpdatedAt: timestamp('plan_updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Legacy Aliases
export const productBatches = batchNumberTracking;
export const serialNumbers = serialNumberTracking;

// Product Variant Images (Color & Size specific)
export const productImages = pgTable('product_images', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  productId: text('product_id').references(() => unifiedProducts.id, { onDelete: 'cascade' }).notNull(),
  colorId: text('color_id').references(() => colors.id),
  sizeId: text('size_id').references(() => sizes.id),
  imageUrl: text('image_url').notNull(),
  isPrimary: boolean('is_primary').default(false),
  displayOrder: integer('display_order').default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const products = baseProducts;

// Product Opening Stock
export const openingStock = pgTable('opening_stock', {
  openingStockId: text('opening_stock_id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  productId: text('product_id').references(() => baseProducts.id, { onDelete: 'cascade' }).notNull(),
  quantity: integer('quantity').notNull(),
  warehouseId: text('warehouse_id'),
  locationBin: text('location_bin'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_product_opening_stock').on(t.productId, t.warehouseId),
]);

// Product Variant Opening Stock
export const productVariantOpeningStock = pgTable('product_variant_opening_stock', {
  variantOpeningStockId: text('variant_opening_stock_id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').notNull(),
  productVariantId: text('product_variant_id').notNull(),
  quantity: integer('quantity').notNull(),
  warehouseId: text('warehouse_id'),
  locationBin: text('location_bin'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('uq_product_variant_opening_stock').on(t.productVariantId, t.warehouseId),
]);

