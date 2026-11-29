/**
 * Company org structure for multi-office organisations (NGOs etc.):
 *   Division (e.g. Dhaka Division) -> Region (e.g. Dhaka North) -> Branch (existing branches table).
 * Branch -> region link lives in org_branch_regions so the core branches table is untouched.
 */
import { randomUUID } from 'crypto';
import { rawDb, pgPool } from '@/lib/db';

export class OrgError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

let ready: Promise<void> | null = null;
export function ensureOrgSchema() {
  if (!ready) ready = pgPool.query(`
    CREATE TABLE IF NOT EXISTS org_divisions (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, code TEXT, name TEXT NOT NULL, head_name TEXT, address TEXT,
      is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_org_divisions_name ON org_divisions (tenant_id, lower(name));
    CREATE TABLE IF NOT EXISTS org_regions (
      id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, division_id TEXT NOT NULL, code TEXT, name TEXT NOT NULL, head_name TEXT, address TEXT,
      is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_org_regions_name ON org_regions (tenant_id, division_id, lower(name));
    CREATE TABLE IF NOT EXISTS org_branch_regions (
      tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, region_id TEXT NOT NULL, PRIMARY KEY (tenant_id, branch_id));
  `).then(() => undefined).catch(e => { ready = null; throw e; });
  return ready;
}

const db = () => rawDb;
const now = () => new Date().toISOString();
const str = (v: unknown, max = 120) => (v == null ? '' : String(v).trim().slice(0, max));

export type OrgKind = 'division' | 'region';
const TABLE: Record<OrgKind, string> = { division: 'org_divisions', region: 'org_regions' };

export async function listOrg(tenantId: string) {
  await ensureOrgSchema();
  const divisions = await db().prepare(`SELECT d.*, (SELECT COUNT(*) FROM org_regions r WHERE r.division_id = d.id) AS region_count
    FROM org_divisions d WHERE d.tenant_id = ? ORDER BY d.name`).all(tenantId);
  const regions = await db().prepare(`SELECT r.*, d.name AS division_name,
      (SELECT COUNT(*) FROM org_branch_regions b WHERE b.region_id = r.id) AS branch_count
    FROM org_regions r JOIN org_divisions d ON d.id = r.division_id WHERE r.tenant_id = ? ORDER BY d.name, r.name`).all(tenantId);
  const branches = await db().prepare(`SELECT b.id, b.name, b.address, b.is_main_branch, m.region_id, r.name AS region_name, d.id AS division_id, d.name AS division_name
    FROM branches b LEFT JOIN org_branch_regions m ON m.tenant_id = b.tenant_id AND m.branch_id = b.id
    LEFT JOIN org_regions r ON r.id = m.region_id LEFT JOIN org_divisions d ON d.id = r.division_id
    WHERE b.tenant_id = ? ORDER BY d.name NULLS LAST, r.name NULLS LAST, b.name`).all(tenantId);
  return { divisions, regions, branches };
}

export async function saveOrg(tenantId: string, kind: OrgKind, body: Record<string, unknown>) {
  await ensureOrgSchema();
  if (!TABLE[kind]) throw new OrgError('Unknown type.');
  const name = str(body.name, 100);
  if (!name) throw new OrgError(`${kind === 'division' ? 'Division' : 'Region'} name is required.`);
  const id = str(body.id, 60);
  let divisionId: string | null = null;
  if (kind === 'region') {
    divisionId = str(body.divisionId, 60);
    const d = divisionId && await db().prepare('SELECT id FROM org_divisions WHERE tenant_id = ? AND id = ?').get(tenantId, divisionId);
    if (!d) throw new OrgError('Select a division.');
  }
  const dup = await db().prepare(`SELECT id FROM ${TABLE[kind]} WHERE tenant_id = ? AND lower(name) = lower(?) ${kind === 'region' ? 'AND division_id = ?' : ''} AND id <> ?`)
    .get(...(kind === 'region' ? [tenantId, name, divisionId, id] : [tenantId, name, id]));
  if (dup) throw new OrgError(`"${name}" already exists${kind === 'region' ? ' in this division' : ''}.`, 409);
  const v = { code: str(body.code, 20) || null, name, head: str(body.headName, 100) || null, address: str(body.address, 250) || null, active: body.isActive === false ? 0 : 1 };
  if (id) {
    const res = kind === 'region'
      ? await db().prepare(`UPDATE org_regions SET division_id=?, code=?, name=?, head_name=?, address=?, is_active=?, updated_at=? WHERE tenant_id=? AND id=?`)
          .run(divisionId, v.code, v.name, v.head, v.address, v.active, now(), tenantId, id)
      : await db().prepare(`UPDATE org_divisions SET code=?, name=?, head_name=?, address=?, is_active=?, updated_at=? WHERE tenant_id=? AND id=?`)
          .run(v.code, v.name, v.head, v.address, v.active, now(), tenantId, id);
    if (!res.changes) throw new OrgError('Not found.', 404);
    return { id };
  }
  const nid = randomUUID();
  if (kind === 'region') {
    await db().prepare(`INSERT INTO org_regions (id, tenant_id, division_id, code, name, head_name, address, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(nid, tenantId, divisionId, v.code, v.name, v.head, v.address, v.active, now(), now());
  } else {
    await db().prepare(`INSERT INTO org_divisions (id, tenant_id, code, name, head_name, address, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(nid, tenantId, v.code, v.name, v.head, v.address, v.active, now(), now());
  }
  return { id: nid };
}

export async function deleteOrg(tenantId: string, kind: OrgKind, id: string) {
  await ensureOrgSchema();
  if (kind === 'division') {
    const r = await db().prepare('SELECT COUNT(*) n FROM org_regions WHERE tenant_id = ? AND division_id = ?').get(tenantId, id) as { n: number };
    if (Number(r.n) > 0) throw new OrgError(`This division has ${r.n} region(s). Move or delete them first.`, 409);
  } else if (kind === 'region') {
    const b = await db().prepare('SELECT COUNT(*) n FROM org_branch_regions WHERE tenant_id = ? AND region_id = ?').get(tenantId, id) as { n: number };
    if (Number(b.n) > 0) throw new OrgError(`This region has ${b.n} branch(es). Reassign them first.`, 409);
  } else throw new OrgError('Unknown type.');
  const res = await db().prepare(`DELETE FROM ${TABLE[kind]} WHERE tenant_id = ? AND id = ?`).run(tenantId, id);
  if (!res.changes) throw new OrgError('Not found.', 404);
}

/** Assign a branch to a region (regionId empty = unassign). */
export async function assignBranch(tenantId: string, branchId: string, regionId: string | null) {
  await ensureOrgSchema();
  const b = await db().prepare('SELECT id FROM branches WHERE tenant_id = ? AND id = ?').get(tenantId, branchId);
  if (!b) throw new OrgError('Branch not found.', 404);
  if (!regionId) { await db().prepare('DELETE FROM org_branch_regions WHERE tenant_id = ? AND branch_id = ?').run(tenantId, branchId); return; }
  const r = await db().prepare('SELECT id FROM org_regions WHERE tenant_id = ? AND id = ?').get(tenantId, regionId);
  if (!r) throw new OrgError('Region not found.', 404);
  await db().prepare(`INSERT INTO org_branch_regions (tenant_id, branch_id, region_id) VALUES (?,?,?)
    ON CONFLICT (tenant_id, branch_id) DO UPDATE SET region_id = EXCLUDED.region_id`).run(tenantId, branchId, regionId);
}
