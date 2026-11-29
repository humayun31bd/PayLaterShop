import { accountMappings, accounts } from '@/lib/db/accounting_schema';
import { eq, and, like, or, ilike } from 'drizzle-orm';

/**
 * Resolves the target Account ID for automated General Ledger auto-posting.
 * Priority:
 * 1. User-configured custom mapping in `account_mappings` table.
 * 2. Tenant Chart of Accounts (COA) lookup by fallback code.
 * Never falls back to another tenant's account.
 */
export async function resolveMappedAccountId(
  dbOrTx: any,
  tenantId: string,
  moduleKey: string,   // 'PURCHASE', 'POS', 'TAX', 'INVENTORY'
  mappingKey: string,  // 'AP_VENDORS', 'INVENTORY_ASSET', 'INPUT_VAT', 'OUTPUT_VAT', 'COGS', 'POS_REVENUE'
  fallbackCode: string // e.g. '2.10.01.001.001'
): Promise<string | null> {
  try {
    // 1. Check user-configured account mapping in `account_mappings`
    const userMappings = await dbOrTx
      .select({ accountId: accountMappings.accountId })
      .from(accountMappings)
      .where(
        and(
          eq(accountMappings.tenantId, tenantId),
          eq(accountMappings.moduleKey, moduleKey),
          eq(accountMappings.mappingKey, mappingKey)
        )
      )
      .limit(1);

    if (userMappings.length > 0 && userMappings[0].accountId) {
      return userMappings[0].accountId;
    }

    // 2. Fallback to Chart of Accounts by fallback standard code for this tenant
    const tenantAccounts = await dbOrTx
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.tenantId, tenantId),
          eq(accounts.code, fallbackCode)
        )
      )
      .limit(1);

    if (tenantAccounts.length > 0) {
      return tenantAccounts[0].id;
    }

    return null;
  } catch (err) {
    console.error(`[AccountResolver] Error resolving mapping ${moduleKey}:${mappingKey}:`, err);
    return null;
  }
}

/**
 * Input VAT (recoverable VAT on purchases). Order: mapping TAX/INPUT_VAT, legacy code 2.10.04.001.001,
 * an existing posting account named like "VAT Input" / "Input VAT", else create "VAT Input" next to
 * VAT Output under the tenant's VAT payable group so it nets against output VAT.
 */
export async function ensureInputVatAccountId(dbOrTx: any, tenantId: string): Promise<string | null> {
  const mapped = await resolveMappedAccountId(dbOrTx, tenantId, 'TAX', 'INPUT_VAT', '2.10.04.001.001');
  if (mapped) return mapped;
  const named = await dbOrTx.select({ id: accounts.id }).from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.isControl, false),
      or(eq(accounts.accountSubtype, 'INPUT_VAT'), ilike(accounts.name, '%input vat%'), ilike(accounts.name, '%vat input%'), ilike(accounts.name, '%input tax%'))))
    .limit(1);
  if (named.length) return named[0].id;

  // Parent: the group holding VAT Output, else the Taxes Payable group.
  const output = await dbOrTx.select({ parentId: accounts.parentId, code: accounts.code }).from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.isControl, false), or(ilike(accounts.name, '%vat output%'), ilike(accounts.name, '%output vat%')))).limit(1);
  let parentCode = output.length ? output[0].code.split('.').slice(0, -1).join('.') : '';
  if (!parentCode) {
    const taxes = await dbOrTx.select({ code: accounts.code }).from(accounts)
      .where(and(eq(accounts.tenantId, tenantId), eq(accounts.isControl, true), ilike(accounts.name, '%tax%'), like(accounts.code, '2.%'))).limit(1);
    parentCode = taxes.length ? taxes[0].code : '';
  }
  if (!parentCode) return null;
  const parent = await dbOrTx.select({ id: accounts.id, level: accounts.level }).from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), eq(accounts.code, parentCode))).limit(1);
  if (!parent.length) return null;
  const siblings = await dbOrTx.select({ code: accounts.code }).from(accounts)
    .where(and(eq(accounts.tenantId, tenantId), like(accounts.code, `${parentCode}.%`)));
  const next = siblings.map((s: { code: string }) => s.code.slice(parentCode.length + 1)).filter((s: string) => /^\d+$/.test(s))
    .reduce((m: number, s: string) => Math.max(m, Number(s)), 0) + 1;
  const [created] = await dbOrTx.insert(accounts).values({
    tenantId, code: `${parentCode}.${String(next).padStart(3, '0')}`, name: 'VAT Input', type: 'LIABILITY',
    accountSubtype: 'INPUT_VAT', level: Math.min(5, (parent[0].level ?? 4) + 1), parentId: parent[0].id,
    isControl: false, isTransaction: true,
  }).returning({ id: accounts.id });
  return created?.id ?? null;
}
