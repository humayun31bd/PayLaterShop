import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { tenantSettings, auditLogs } from '@/lib/db/schema';
import { verifySession } from '@/lib/auth/session';
import { MODULES, MODULE_KEYS, normalizeEnabledModules, toStored, type ModuleKey } from '@/lib/modules/registry';

export const dynamic = 'force-dynamic';

const ADMIN_ROLES = new Set(['SUPERADMIN', 'TENANT_ADMIN']);

function payload(tenantId: string, enabled: ModuleKey[]) {
  return {
    success: true,
    tenantId,
    enabledModules: enabled,
    modules: MODULES.map(m => ({
      key: m.key,
      label: m.label,
      description: m.description,
      recommends: m.recommends,
      enabled: enabled.includes(m.key),
    })),
  };
}

/** GET: enabled modules for the signed-in tenant. Used by the ERP shell and the API middleware. */
export async function GET(req: NextRequest) {
  const session = await verifySession(req);
  const tenantId = session?.tenantId as string | undefined;
  if (!tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  const row = await (await db
    .select({ enabledModules: tenantSettings.enabledModules })
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId)))[0];

  const res = NextResponse.json(payload(tenantId, normalizeEnabledModules(row?.enabledModules ?? null)));
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/** PUT { enabledModules: ModuleKey[] }: tenant admins switch modules on/off. Data is never deleted. */
export async function PUT(req: NextRequest) {
  const session = await verifySession(req);
  const tenantId = session?.tenantId as string | undefined;
  if (!tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  if (!ADMIN_ROLES.has(String(session?.role))) {
    return NextResponse.json({ success: false, error: 'Only tenant administrators can change modules.' }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const requested = body?.enabledModules;
  if (!Array.isArray(requested) || requested.some(k => typeof k !== 'string')) {
    return NextResponse.json({ success: false, error: 'enabledModules must be an array of module keys.' }, { status: 400 });
  }
  const unknown = requested.filter(k => !MODULE_KEYS.includes(k as ModuleKey));
  if (unknown.length) {
    return NextResponse.json({ success: false, error: `Unknown module(s): ${unknown.join(', ')}` }, { status: 400 });
  }
  const enabled = MODULE_KEYS.filter(k => requested.includes(k));
  if (enabled.length === 0) {
    return NextResponse.json({ success: false, error: 'At least one module must stay enabled.' }, { status: 400 });
  }

  const existing = await (await db.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)))[0];
  const before = normalizeEnabledModules(existing?.enabledModules ?? null);

  if (existing) {
    await db
      .update(tenantSettings)
      .set({ enabledModules: toStored(enabled), updatedAt: new Date() })
      .where(eq(tenantSettings.tenantId, tenantId));
  } else {
    await db.insert(tenantSettings).values({ tenantId, enabledModules: toStored(enabled) });
  }

  try {
    await db.insert(auditLogs).values({
      tenantId,
      actorType: 'TENANT',
      action: 'UPDATE_ENABLED_MODULES',
      resourceType: 'TENANT_SETTINGS',
      resourceId: tenantId,
      metadata: { before, after: enabled, by: session?.email ?? session?.userId ?? null },
    });
  } catch (e) {
    console.warn('[modules] audit log failed', e);
  }

  return NextResponse.json(payload(tenantId, enabled));
}
