import { leaveHandler } from '@/lib/hr/leave-http';
import { approvalSummaries } from '@/lib/accounting/voucher-workflow';

export const dynamic = 'force-dynamic';

/** GET /api/v1/accounting/voucher-approvals: workflow on/off and per-voucher approval status for list screens. */
export const GET = leaveHandler(actor => approvalSummaries(actor.tenantId));
