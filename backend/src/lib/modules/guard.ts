/**
 * Edge-safe module access check used by src/middleware.ts.
 * Verifies the caller's JWT (same secret/logic as lib/auth/session.ts), then asks the
 * settings API which modules the tenant has enabled. Results are cached briefly per tenant.
 */
import { jwtVerify } from 'jose';
import type { NextRequest } from 'next/server';
import { moduleForApiPath, MODULE_KEYS, type ModuleKey } from './registry';

const secret = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');
const TTL_MS = 10_000;
const cache = new Map<string, { at: number; enabled: ModuleKey[] }>();

async function tenantFromRequest(req: NextRequest): Promise<string | null> {
  const headerTenant = req.headers.get('x-tenant-id');
  const auth = req.headers.get('authorization')?.match(/^bearer\s+(.+)$/i)?.[1]?.trim();
  for (const token of [auth, req.cookies.get('session')?.value]) {
    if (!token) continue;
    try {
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
      return (payload.tenantId as string) || headerTenant || null;
    } catch { /* try next */ }
  }
  return null;
}

export function invalidateModuleCache(tenantId?: string) {
  if (tenantId) cache.delete(tenantId);
  else cache.clear();
}

/**
 * Returns the disabled module key if this API request must be blocked, otherwise null.
 * Fails open (allows) on any lookup error so a settings outage never takes down the ERP.
 */
export async function blockedModuleFor(req: NextRequest): Promise<ModuleKey | null> {
  const mod = moduleForApiPath(req.nextUrl.pathname);
  if (!mod) return null;

  const tenantId = await tenantFromRequest(req);
  if (!tenantId) return null; // unauthenticated: let the route's own auth respond

  let entry = cache.get(tenantId);
  if (!entry || Date.now() - entry.at > TTL_MS) {
    try {
      const url = new URL('/api/v1/settings/modules', req.nextUrl.origin);
      const headers: Record<string, string> = { 'x-module-check': '1', 'x-tenant-id': tenantId };
      const auth = req.headers.get('authorization');
      if (auth) headers.authorization = auth;
      const cookie = req.headers.get('cookie');
      if (cookie) headers.cookie = cookie;
      const res = await fetch(url, { headers, cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      // The API already resolved defaults; use its list as-is (do not re-apply legacy-array rules).
      const list: unknown[] = Array.isArray(data?.enabledModules) ? data.enabledModules : MODULE_KEYS;
      entry = { at: Date.now(), enabled: MODULE_KEYS.filter(k => list.includes(k)) };
      cache.set(tenantId, entry);
    } catch {
      return null;
    }
  }
  return entry.enabled.includes(mod) ? null : mod;
}
