import { leaveHandler } from '@/lib/hr/leave-http';
import { getVoucherSettings, saveVoucherSettings } from '@/lib/accounting/voucher-workflow';

export const dynamic = 'force-dynamic';

/** GET / PUT the tenant's voucher approval workflow (Settings > Accounting > Voucher Approval Workflow). */
export const GET = leaveHandler(actor => getVoucherSettings(actor.tenantId));
export const PUT = leaveHandler(async (actor, req) => saveVoucherSettings(actor, await req.json().catch(() => ({}))));
