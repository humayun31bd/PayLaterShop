import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import {
  BonusError, DEFAULT_POLICY, RELIGIONS, annualStatement, changeRunStatus, deleteRun, generateRuns,
  getPolicy, getRun, listRuns, loadEmployees, savePolicy, saveProfiles,
} from '@/lib/hr/bonus';

export const dynamic = 'force-dynamic';

const fail = (e: unknown) => {
  if (e instanceof BonusError) return NextResponse.json({ success: false, error: e.message }, { status: e.status });
  console.error('bonus api', e);
  return NextResponse.json({ success: false, error: 'Bonus request failed.' }, { status: 500 });
};

/**
 * GET ?view=policy | employees | runs[&year] | run&id | statement&year[&employeeId]
 */
export async function GET(req: NextRequest) {
  const s = await verifySession(req);
  if (!s?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const t = String(s.tenantId);
  const q = req.nextUrl.searchParams;
  try {
    switch (q.get('view') || 'runs') {
      case 'policy': return NextResponse.json({ success: true, data: { policy: await getPolicy(t), defaults: DEFAULT_POLICY, religions: RELIGIONS } });
      case 'employees': return NextResponse.json({ success: true, data: await loadEmployees(t) });
      case 'run': return NextResponse.json({ success: true, data: await getRun(t, String(q.get('id') || '')) });
      case 'statement': return NextResponse.json({ success: true, data: await annualStatement(t, Number(q.get('year')) || new Date().getFullYear(), q.get('employeeId') || undefined) });
      default: return NextResponse.json({ success: true, data: await listRuns(t, Number(q.get('year')) || undefined) });
    }
  } catch (e) { return fail(e); }
}

/**
 * POST { action: 'savePolicy', policy } | { action: 'saveProfiles', items: [{employeeId, religion, eligible, remarks}] }
 *    | { action: 'generate', year, month, eventCode?, paymentDate? } | { action: 'approve'|'pay'|'reopen'|'delete', id }
 */
export async function POST(req: NextRequest) {
  const s = await verifySession(req);
  if (!s?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const t = String(s.tenantId);
  const by = String(s.email ?? s.userId ?? 'user');
  try {
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case 'savePolicy': return NextResponse.json({ success: true, data: await savePolicy(t, b.policy, by) });
      case 'saveProfiles': return NextResponse.json({ success: true, data: { saved: await saveProfiles(t, b.items) } });
      case 'generate': {
        const ids = await generateRuns(t, b, by);
        return NextResponse.json({ success: true, data: { runIds: ids } });
      }
      case 'approve': case 'pay': case 'reopen':
        return NextResponse.json({ success: true, data: await changeRunStatus(t, String(b.id || ''), b.action, by) });
      case 'delete': await deleteRun(t, String(b.id || '')); return NextResponse.json({ success: true });
      default: throw new BonusError('Unknown action.');
    }
  } catch (e) { return fail(e); }
}
