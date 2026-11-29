import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { salaryStatement } from '@/lib/hr/salary-statement';

export const dynamic = 'force-dynamic';

/** GET ?year&month[&divisionId&regionId&branchId&employeeId] -> salary statement grouped Division > Region > Branch */
export async function GET(req: NextRequest) {
  const s = await verifySession(req);
  if (!s?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const now = new Date();
  try {
    const data = await salaryStatement(String(s.tenantId), {
      year: Number(q.get('year')) || now.getFullYear(),
      month: Number(q.get('month')) || now.getMonth() + 1,
      divisionId: q.get('divisionId') || undefined,
      regionId: q.get('regionId') || undefined,
      branchId: q.get('branchId') || undefined,
      employeeId: q.get('employeeId') || undefined,
    });
    return NextResponse.json({ success: true, data });
  } catch (e) {
    console.error('salary statement', e);
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : 'Failed.' }, { status: 400 });
  }
}
