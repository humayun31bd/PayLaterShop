/**
 * Divisions / Regions CRUD + branch assignment against the real DB (demo tenant, throwaway rows).
 * Run: npm run test:org
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import { OrgError, assignBranch, deleteOrg, listOrg, saveOrg } from '../src/lib/org/structure';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const status = async (p: Promise<unknown>) => { try { await p; return 0; } catch (e) { return e instanceof OrgError ? e.status : -1; } };

async function main() {
  const t = (await pgPool.query(`SELECT tenant_id FROM users WHERE email = 'owner@demo-client.com'`)).rows[0].tenant_id as string;
  const tag = `T${Date.now()}`;
  const br = randomUUID();
  const ids: { d?: string; d2?: string; r?: string } = {};
  try {
    await pgPool.query(`INSERT INTO branches (id, tenant_id, name) VALUES ($1,$2,$3)`, [br, t, `${tag} Mirpur Branch`]);
    ids.d = (await saveOrg(t, 'division', { name: `${tag} Dhaka Division`, code: 'DHK', headName: 'Divisional Manager' })).id;
    check(ids.d, 'division created');
    check((await status(saveOrg(t, 'division', { name: `${tag} dhaka division` }))) === 409, 'duplicate division name rejected (case-insensitive)');
    check((await status(saveOrg(t, 'division', { name: '' }))) === 400, 'empty name rejected');
    check((await status(saveOrg(t, 'region', { name: `${tag} North` }))) === 400, 'region without division rejected');
    ids.r = (await saveOrg(t, 'region', { name: `${tag} Dhaka North`, divisionId: ids.d, code: 'DN' })).id;
    check(ids.r, 'region created under division');
    await saveOrg(t, 'region', { id: ids.r, name: `${tag} Dhaka North Zone`, divisionId: ids.d });
    await assignBranch(t, br, ids.r);
    let o = await listOrg(t) as any;
    const b = o.branches.find((x: any) => x.id === br);
    check(b?.region_name === `${tag} Dhaka North Zone` && b?.division_name === `${tag} Dhaka Division`, 'branch shows region + division after rename');
    check(o.divisions.find((x: any) => x.id === ids.d)?.region_count == 1, 'division region count = 1');
    check((await status(deleteOrg(t, 'division', ids.d!))) === 409, 'division with regions cannot be deleted');
    check((await status(deleteOrg(t, 'region', ids.r!))) === 409, 'region with branches cannot be deleted');
    ids.d2 = (await saveOrg(t, 'division', { name: `${tag} Chattogram Division` })).id;
    await saveOrg(t, 'region', { id: ids.r, name: `${tag} Dhaka North Zone`, divisionId: ids.d2 });
    o = await listOrg(t);
    check(o.branches.find((x: any) => x.id === br)?.division_name === `${tag} Chattogram Division`, 'moving region moves its branches to the new division');
    await assignBranch(t, br, null);
    await deleteOrg(t, 'region', ids.r!); ids.r = undefined;
    await deleteOrg(t, 'division', ids.d!); ids.d = undefined;
    check(true, 'unassign + delete region + delete division');
  } finally {
    await pgPool.query(`DELETE FROM org_branch_regions WHERE branch_id = $1`, [br]);
    if (ids.r) await pgPool.query(`DELETE FROM org_regions WHERE id = $1`, [ids.r]);
    await pgPool.query(`DELETE FROM org_divisions WHERE id = ANY($1)`, [[ids.d, ids.d2].filter(Boolean)]);
    await pgPool.query(`DELETE FROM branches WHERE id = $1`, [br]);
  }
}

main().catch(e => { console.error(e); failures++; }).finally(async () => {
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  await pgPool.end(); process.exit(failures ? 1 : 0);
});
