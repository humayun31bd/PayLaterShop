import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { PayStructureError } from './pay-structure';

export interface PayActor { tenantId: string; role: string | null }

/** Auth + JSON error envelope for pay grade / scale routes. Mutations need an admin. */
export function payHandler(
  fn: (actor: PayActor, req: NextRequest, params: Record<string, string>) => unknown | Promise<unknown>,
  opts: { adminOnly?: boolean } = {}
) {
  return async (req: NextRequest, ctx: { params: Promise<Record<string, string>> | Record<string, string> }) => {
    const session = await verifySession(req);
    if (!session?.tenantId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const actor: PayActor = { tenantId: String(session.tenantId), role: (session.role as string) ?? null };
    if (opts.adminOnly && !['TENANT_ADMIN', 'SUPERADMIN'].includes(String(actor.role))) {
      return NextResponse.json({ error: 'Only an administrator can change pay grades and scales.' }, { status: 403 });
    }
    try {
      const params = (await Promise.resolve(ctx?.params)) ?? {};
      const data = await fn(actor, req, params);
      return data instanceof Response ? data : NextResponse.json(data);
    } catch (e) {
      if (e instanceof PayStructureError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error('[pay-structure] error', e);
      return NextResponse.json({ error: 'Unexpected error. Please try again.' }, { status: 500 });
    }
  };
}

export const num = (v: unknown, d = 0) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : d;
};
