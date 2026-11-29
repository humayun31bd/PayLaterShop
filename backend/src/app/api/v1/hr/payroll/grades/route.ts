import { payHandler } from '@/lib/hr/pay-http';
import { createGrade, listGrades, readBody } from '@/lib/hr/pay-service';

export const dynamic = 'force-dynamic';

export const GET = payHandler(actor => listGrades(actor.tenantId));
export const POST = payHandler(async (actor, req) => createGrade(actor.tenantId, await readBody(req)), { adminOnly: true });
