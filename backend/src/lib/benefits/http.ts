import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { LoanError, flushNotificationEmails, type Actor } from './loans';

/** Wraps a benefits API handler: auth, JSON errors, and post-commit email flush. */
export function handler(fn: (actor: Actor, req: NextRequest, params: Record<string, string>) => unknown | Promise<unknown>) {
  return async (req: NextRequest, ctx: { params: Promise<Record<string, string>> | Record<string, string> }) => {
    const session = await verifySession(req);
    if (!session?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const actor: Actor = {
      tenantId: String(session.tenantId),
      userId: (session.userId as string) ?? null,
      email: (session.email as string) ?? null,
      role: (session.role as string) ?? null,
    };
    try {
      const params = (await Promise.resolve(ctx?.params)) ?? {};
      const result = await fn(actor, req, params);
      if (result instanceof Response) return result;
      void flushNotificationEmails().catch((e: unknown) => console.warn('[benefits] flush failed', e));
      return NextResponse.json({ success: true, data: result });
    } catch (e) {
      if (e instanceof LoanError) return NextResponse.json({ success: false, error: e.message, code: e.code }, { status: e.status });
      console.error('[benefits] error', e);
      return NextResponse.json({ success: false, error: 'Unexpected error. Please try again.' }, { status: 500 });
    }
  };
}

export async function body<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') throw new LoanError('Request body must be JSON.');
  return b as T;
}

export const qp = (req: NextRequest, k: string) => req.nextUrl.searchParams.get(k) ?? undefined;
