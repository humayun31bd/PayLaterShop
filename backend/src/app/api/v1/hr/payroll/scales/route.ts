import { payHandler } from '@/lib/hr/pay-http';
import { createScale, listScales, readBody } from '@/lib/hr/pay-service';

export const dynamic = 'force-dynamic';

/** Pay scales with their allowance/deduction components and computed breakdown. */
export const GET = payHandler(actor => listScales(actor.tenantId));
export const POST = payHandler(async (actor, req) => createScale(actor.tenantId, await readBody(req)), { adminOnly: true });
