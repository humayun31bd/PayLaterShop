import { payHandler } from '@/lib/hr/pay-http';
import { deleteScale, readBody, updateScale } from '@/lib/hr/pay-service';

export const dynamic = 'force-dynamic';

/** Updating a scale re-applies the salary to every employee linked to it. */
export const PUT = payHandler(async (actor, req, p) => updateScale(actor.tenantId, p.id, await readBody(req)), { adminOnly: true });
export const DELETE = payHandler((actor, _req, p) => deleteScale(actor.tenantId, p.id), { adminOnly: true });
