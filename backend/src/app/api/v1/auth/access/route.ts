import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { verifySession } from '@/lib/auth/session';
import { resolveAccess } from '@/lib/auth/access';

export const dynamic = 'force-dynamic';

/** GET: menus the signed-in user may see. Read from the DB so admin changes apply on next load. */
export async function GET(req: NextRequest) {
  const session = await verifySession(req);
  if (!session?.userId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const row = (await db.select({ role: users.role, menuAccess: users.menuAccess }).from(users).where(eq(users.id, String(session.userId))))[0];
  const role = row?.role ?? String(session.role ?? '');
  const res = NextResponse.json({ success: true, role, ...resolveAccess(role, row?.menuAccess ?? null) });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
