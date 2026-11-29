import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { OrgError, assignBranch, deleteOrg, listOrg, saveOrg, type OrgKind } from '@/lib/org/structure';

export const dynamic = 'force-dynamic';

const fail = (e: unknown) => {
  if (e instanceof OrgError) return NextResponse.json({ success: false, error: e.message }, { status: e.status });
  console.error('org api', e);
  return NextResponse.json({ success: false, error: 'Request failed.' }, { status: 500 });
};

/** GET -> { divisions, regions, branches (with region/division) } */
export async function GET(req: NextRequest) {
  const s = await verifySession(req);
  if (!s?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try { return NextResponse.json({ success: true, data: await listOrg(String(s.tenantId)) }); } catch (e) { return fail(e); }
}

/**
 * POST { action: 'save', kind: 'division'|'region', id?, name, code?, headName?, address?, divisionId?, isActive? }
 *    | { action: 'delete', kind, id } | { action: 'assignBranch', branchId, regionId|null }
 */
export async function POST(req: NextRequest) {
  const s = await verifySession(req);
  if (!s?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const t = String(s.tenantId);
  try {
    const b = await req.json().catch(() => ({}));
    const kind = String(b.kind || '') as OrgKind;
    switch (b.action) {
      case 'save': return NextResponse.json({ success: true, data: await saveOrg(t, kind, b) });
      case 'delete': await deleteOrg(t, kind, String(b.id || '')); return NextResponse.json({ success: true });
      case 'assignBranch': await assignBranch(t, String(b.branchId || ''), b.regionId ? String(b.regionId) : null); return NextResponse.json({ success: true });
      default: throw new OrgError('Unknown action.');
    }
  } catch (e) { return fail(e); }
}
