import { leaveHandler } from '@/lib/hr/leave-http';
import { getSettings, saveSettings } from '@/lib/hr/leave-workflow';

export const dynamic = 'force-dynamic';

/** GET / PUT the tenant's leave approval workflow (Settings > HR > Leave Approval Workflow). */
export const GET = leaveHandler(actor => getSettings(actor.tenantId));
export const PUT = leaveHandler(async (actor, req) => saveSettings(actor, await req.json().catch(() => ({}))));
