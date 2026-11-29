/**
 * Business module registry: the single source of truth for which UI routes and API prefixes
 * belong to each switchable module. Pure TS (no Node APIs) so it can run in edge middleware.
 *
 * Disabling a module only hides its menus/pages and blocks its HTTP APIs for that tenant.
 * Data, code and server-side postings (e.g. POS checkout creating journal entries) are untouched,
 * so re-enabling a module brings everything back exactly as it was.
 */

export type ModuleKey = 'sales' | 'inventory' | 'procurement' | 'accounting' | 'hr' | 'benefits';

export interface ModuleDefinition {
  key: ModuleKey;
  label: string;
  description: string;
  /** API path segments after /api/v1/ owned by this module. */
  apiPrefixes: string[];
  /** Modules this one works best with (soft dependency, shown as a warning in settings). */
  recommends: ModuleKey[];
}

export const MODULES: ModuleDefinition[] = [
  {
    key: 'sales',
    label: 'Point of Sale & Sales',
    description: 'POS terminal, POS dashboard, tax invoices, customers, counters, kitchen & delivery.',
    apiPrefixes: ['pos', 'invoices', 'clients', 'orders', 'counters', 'analytics'],
    recommends: ['inventory'],
  },
  {
    key: 'inventory',
    label: 'Inventory & Products',
    description: 'Product catalog, categories, stock management & transfers, barcode labels.',
    apiPrefixes: ['inventory'],
    recommends: [],
  },
  {
    key: 'procurement',
    label: 'Procurement & Purchases',
    description: 'Purchase bills, GRN, quotations, supplier directory.',
    apiPrefixes: ['procurement', 'purchases', 'suppliers', 'quotations'],
    recommends: ['inventory'],
  },
  {
    key: 'accounting',
    label: 'Accounts & Finance',
    description: 'Chart of accounts, vouchers, approvals, ledger, cheques, financial reports, cash book.',
    apiPrefixes: ['accounting', 'accounts', 'reports', 'cash'],
    recommends: [],
  },
  {
    key: 'hr',
    label: 'Human Resource (HRIS)',
    description: 'Employees, organogram, attendance, leave, overtime, payroll, loans.',
    apiPrefixes: ['hr'],
    recommends: [],
  },
  {
    key: 'benefits',
    label: 'Staff Benefit Management',
    description: 'Employee loans (apply, approval path, schedules, repayment, PF loans), provident fund and benefit reports.',
    apiPrefixes: ['benefits'],
    recommends: ['hr'],
  },
];

export const MODULE_KEYS: ModuleKey[] = MODULES.map(m => m.key);

/** API paths that stay available even when their parent module is off (shared by core settings). */
const ALWAYS_ALLOWED_API = [/^accounting\/cost-centers(\/|$)/];

/** Modules that existed when module settings were first stored as a plain array. */
const LEGACY_KEYS: ModuleKey[] = ['sales', 'inventory', 'procurement', 'accounting', 'hr'];

/** Stored shape: { enabled: ModuleKey[], known: ModuleKey[] }. Modules not in `known` were added later and default to ON. */
export interface StoredModules { enabled: string[]; known: string[] }

export function toStored(enabled: ModuleKey[]): StoredModules {
  return { enabled, known: [...MODULE_KEYS] };
}

/** Normalise a stored value into the list of enabled modules. Missing/invalid = all enabled. */
export function normalizeEnabledModules(raw: unknown): ModuleKey[] {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return [...MODULE_KEYS]; }
  }
  let enabled: unknown[];
  let known: string[];
  if (Array.isArray(value)) {
    enabled = value;
    known = LEGACY_KEYS;
  } else if (value && typeof value === 'object' && Array.isArray((value as StoredModules).enabled)) {
    enabled = (value as StoredModules).enabled;
    known = Array.isArray((value as StoredModules).known) ? (value as StoredModules).known : LEGACY_KEYS;
  } else {
    return [...MODULE_KEYS];
  }
  return MODULE_KEYS.filter(k => enabled.includes(k) || !known.includes(k));
}

/** Which module owns an API path like /api/v1/hr/employees ? Returns null for core APIs. */
export function moduleForApiPath(pathname: string): ModuleKey | null {
  const m = pathname.match(/^\/api\/v1\/(.+)$/);
  if (!m) return null;
  const rest = m[1];
  if (ALWAYS_ALLOWED_API.some(r => r.test(rest))) return null;
  const first = rest.split('/')[0];
  const owner = MODULES.find(mod => mod.apiPrefixes.includes(first));
  return owner ? owner.key : null;
}
