import { payHandler } from '@/lib/hr/pay-http';
import { deleteGrade, readBody, updateGrade } from '@/lib/hr/pay-service';

export const dynamic = 'force-dynamic';

export const PUT = payHandler(async (actor, req, p) => updateGrade(actor.tenantId, p.id, await readBody(req)), { adminOnly: true });
export const DELETE = payHandler((actor, _req, p) => deleteGrade(actor.tenantId, p.id), { adminOnly: true });
