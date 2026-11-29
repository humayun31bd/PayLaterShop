import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { LeaveWorkflowError, type LeaveActor } from './leave-workflow';
import { flushNotificationEmails } from '@/lib/benefits/loans';

/** Wraps a leave-workflow API handler: auth, JSON errors, post-commit email flush. */
export function leaveHandler(fn: (actor: LeaveActor, req: NextRequest, params: Record<string, string>) => unknown | Promise<unknown>) {
  return async (req: NextRequest, ctx: { params: Promise<Record<string, string>> | Record<string, string> }) => {
    const session = await verifySession(req);
    if (!session?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const actor: LeaveActor = {
      tenantId: String(session.tenantId),
      userId: (session.userId as string) ?? null,
      email: (session.email as string) ?? null,
      role: (session.role as string) ?? null,
    };
    try {
      const params = (await Promise.resolve(ctx?.params)) ?? {};
      const data = await fn(actor, req, params);
      void flushNotificationEmails().catch((e: unknown) => console.warn('[leave] email flush failed', e));
      return NextResponse.json({ success: true, data });
    } catch (e) {
      if (e instanceof LeaveWorkflowError) return NextResponse.json({ success: false, error: e.message }, { status: e.status });
      console.error('[leave-workflow] error', e);
      return NextResponse.json({ success: false, error: 'Unexpected error. Please try again.' }, { status: 500 });
    }
  };
}
