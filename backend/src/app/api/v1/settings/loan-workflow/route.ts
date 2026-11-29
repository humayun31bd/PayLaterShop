import { leaveHandler } from '@/lib/hr/leave-http';
import { getLoanSettings, saveLoanSettings } from '@/lib/hr/loan-workflow';

export const dynamic = 'force-dynamic';

/** GET / PUT the tenant's loan approval workflow (Settings > HR > Loan Approval Workflow). */
export const GET = leaveHandler(actor => getLoanSettings(actor.tenantId));
export const PUT = leaveHandler(async (actor, req) => saveLoanSettings(actor, await req.json().catch(() => ({}))));
