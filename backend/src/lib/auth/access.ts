/**
 * User-wise menu access.
 * - SUPERADMIN / TENANT_ADMIN: always everything.
 * - EMPLOYEE: only what the admin granted in users.menu_access (default: My Self-Service only).
 * - Other roles: everything unless the admin set a list in users.menu_access.
 */
export const ADMIN_ROLES = new Set(['SUPERADMIN', 'TENANT_ADMIN']);
export const EMPLOYEE_ROLE = 'EMPLOYEE';
export const EMPLOYEE_DEFAULT_ROUTES = ['/my'];

export function resolveAccess(role: string, menuAccess: unknown): { all: boolean; routes: string[] } {
  if (ADMIN_ROLES.has(role)) return { all: true, routes: [] };
  const list = Array.isArray(menuAccess) ? menuAccess.filter((r): r is string => typeof r === 'string') : null;
  if (role === EMPLOYEE_ROLE) return { all: false, routes: list ?? EMPLOYEE_DEFAULT_ROUTES };
  return list ? { all: false, routes: list } : { all: true, routes: [] };
}

export function cleanRoutes(input: unknown): string[] | null {
  if (input === null) return null;
  if (!Array.isArray(input)) throw new Error('menuAccess must be an array of routes or null');
  return [...new Set(input.filter((r): r is string => typeof r === 'string' && r.startsWith('/') && r.length < 200))];
}
