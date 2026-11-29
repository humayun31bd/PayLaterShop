/**
 * Seed 30 NGO employees split zone-wise (15 + 15):
 *   North Zone  = Dhaka Division     > Dhaka Region      > Mirpur Branch, Savar Branch
 *   South Zone  = Chattogram Division > Chattogram Region > Agrabad Branch, Cox's Bazar Branch
 * Each employee gets a department, designation, grade-wise pay scale (from seed:pay-scales), joining date,
 * religion (bonus profile) and bank payment method. Idempotent: employees are keyed by email.
 *
 * Run: npm run seed:employees-zones -- <tenantId | owner email>   (no arg = demo tenant)
 * Requires the 30 pay scales: npm run seed:pay-scales -- <same tenant>
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool } from '../src/lib/db';
import { salaryFromScale } from '../src/lib/hr/pay-service';
import { assignBranch, ensureOrgSchema, saveOrg } from '../src/lib/org/structure';
import { ensureBonusSchema, saveProfiles } from '../src/lib/hr/bonus';

const q = (sql: string, p: unknown[] = []) => pgPool.query(sql, p);

const ZONES = [
  { division: 'Dhaka Division', dcode: 'DHK', region: 'Dhaka Region (North Zone)', rcode: 'NZ', head: 'Zonal Manager, North',
    branches: [{ name: 'Mirpur Branch', address: 'Mirpur-10, Dhaka' }, { name: 'Savar Branch', address: 'Savar Bazar Road, Savar, Dhaka' }] },
  { division: 'Chattogram Division', dcode: 'CTG', region: 'Chattogram Region (South Zone)', rcode: 'SZ', head: 'Zonal Manager, South',
    branches: [{ name: 'Agrabad Branch', address: 'Agrabad C/A, Chattogram' }, { name: "Cox's Bazar Branch", address: "Kolatoli Road, Cox's Bazar" }] },
];

/** Department -> designations used below. */
const DEPTS: Record<string, string[]> = {
  'Management': ['Zonal Manager', 'Branch Manager'],
  'Programs': ['Program Manager', 'Program Officer', 'Field Organizer'],
  'Finance & Accounts': ['Accounts Officer', 'Assistant Accountant'],
  'Human Resources': ['HR Officer'],
  'Microfinance': ['Credit Officer', 'Loan Recovery Officer'],
  'Admin & Logistics': ['Admin Assistant', 'Office Support Staff'],
};

/** Per zone: 15 staff -> [first, last, department, designation, grade, step, religion, joining date]. */
type Row = [string, string, string, string, string, number, string, string];
const NORTH: Row[] = [
  ['Md. Rafiqul', 'Islam', 'Management', 'Zonal Manager', 'G-03', 2, 'MUSLIM', '2014-02-01'],
  ['Nasrin', 'Akter', 'Management', 'Branch Manager', 'G-05', 1, 'MUSLIM', '2017-07-15'],
  ['Subrata', 'Das', 'Management', 'Branch Manager', 'G-05', 3, 'HINDU', '2015-03-10'],
  ['Farzana', 'Rahman', 'Programs', 'Program Manager', 'G-04', 1, 'MUSLIM', '2018-01-02'],
  ['Kamrul', 'Hasan', 'Programs', 'Program Officer', 'G-07', 2, 'MUSLIM', '2020-09-01'],
  ['Joseph', 'Gomes', 'Programs', 'Program Officer', 'G-07', 1, 'CHRISTIAN', '2022-04-17'],
  ['Shirin', 'Sultana', 'Programs', 'Field Organizer', 'G-09', 2, 'MUSLIM', '2021-11-20'],
  ['Mithun', 'Saha', 'Finance & Accounts', 'Accounts Officer', 'G-07', 3, 'HINDU', '2016-06-05'],
  ['Tania', 'Begum', 'Finance & Accounts', 'Assistant Accountant', 'G-08', 1, 'MUSLIM', '2023-02-12'],
  ['Arif', 'Hossain', 'Human Resources', 'HR Officer', 'G-07', 1, 'MUSLIM', '2019-08-25'],
  ['Abdul', 'Karim', 'Microfinance', 'Credit Officer', 'G-08', 2, 'MUSLIM', '2019-05-01'],
  ['Rina', 'Chakma', 'Microfinance', 'Credit Officer', 'G-08', 1, 'BUDDHIST', '2024-10-01'],
  ['Shahidul', 'Alam', 'Microfinance', 'Loan Recovery Officer', 'G-09', 1, 'MUSLIM', '2025-07-14'],
  ['Mousumi', 'Khatun', 'Admin & Logistics', 'Admin Assistant', 'G-09', 3, 'MUSLIM', '2013-12-01'],
  ['Babul', 'Mia', 'Admin & Logistics', 'Office Support Staff', 'G-10', 2, 'MUSLIM', '2018-03-18'],
];
const SOUTH: Row[] = [
  ['Mohammad', 'Jashim Uddin', 'Management', 'Zonal Manager', 'G-03', 1, 'MUSLIM', '2015-09-01'],
  ['Sumon', 'Barua', 'Management', 'Branch Manager', 'G-05', 2, 'BUDDHIST', '2016-01-10'],
  ['Rokeya', 'Parvin', 'Management', 'Branch Manager', 'G-05', 1, 'MUSLIM', '2019-04-01'],
  ['Tapan', 'Dey', 'Programs', 'Program Manager', 'G-04', 2, 'HINDU', '2014-11-11'],
  ['Sharmin', 'Nahar', 'Programs', 'Program Officer', 'G-07', 1, 'MUSLIM', '2021-02-01'],
  ['Mizanur', 'Rahman', 'Programs', 'Program Officer', 'G-07', 3, 'MUSLIM', '2015-05-20'],
  ['Maria', "D'Costa", 'Programs', 'Field Organizer', 'G-09', 1, 'CHRISTIAN', '2023-08-01'],
  ['Hasina', 'Akter', 'Finance & Accounts', 'Accounts Officer', 'G-07', 2, 'MUSLIM', '2018-10-07'],
  ['Pradip', 'Nath', 'Finance & Accounts', 'Assistant Accountant', 'G-08', 2, 'HINDU', '2020-01-15'],
  ['Nusrat', 'Jahan', 'Human Resources', 'HR Officer', 'G-07', 1, 'MUSLIM', '2022-06-01'],
  ['Jamal', 'Uddin', 'Microfinance', 'Credit Officer', 'G-08', 3, 'MUSLIM', '2014-07-01'],
  ['Kohinoor', 'Begum', 'Microfinance', 'Credit Officer', 'G-08', 1, 'MUSLIM', '2025-09-01'],
  ['Ripon', 'Sarkar', 'Microfinance', 'Loan Recovery Officer', 'G-09', 2, 'HINDU', '2020-12-01'],
  ['Selina', 'Khatun', 'Admin & Logistics', 'Admin Assistant', 'G-09', 1, 'MUSLIM', '2024-03-03'],
  ['Alamgir', 'Hossain', 'Admin & Logistics', 'Office Support Staff', 'G-10', 1, 'MUSLIM', '2017-02-20'],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');

async function resolveTenant(arg: string) {
  if (arg.includes('@')) return (await q(`SELECT tenant_id id FROM users WHERE lower(email)=lower($1)`, [arg])).rows[0]?.id;
  if (arg) return (await q(`SELECT id FROM tenants WHERE id=$1`, [arg])).rows[0]?.id;
  return (await q(`SELECT tenant_id id FROM users WHERE email='owner@demo-client.com'`)).rows[0]?.id;
}

async function upsertBranch(t: string, name: string, address: string) {
  const ex = (await q(`SELECT id FROM branches WHERE tenant_id=$1 AND lower(name)=lower($2)`, [t, name])).rows[0];
  if (ex) return ex.id as string;
  const id = randomUUID();
  await q(`INSERT INTO branches (id, tenant_id, name, address) VALUES ($1,$2,$3,$4)`, [id, t, name, address]);
  return id;
}

async function upsertOrg(t: string, kind: 'division' | 'region', name: string, extra: Record<string, unknown>) {
  const table = kind === 'division' ? 'org_divisions' : 'org_regions';
  const ex = (await q(`SELECT id FROM ${table} WHERE tenant_id=$1 AND lower(name)=lower($2)`, [t, name])).rows[0];
  return (await saveOrg(t, kind, { ...extra, name, id: ex?.id })).id;
}

async function upsertDept(t: string, name: string) {
  const ex = (await q(`SELECT id FROM departments WHERE tenant_id=$1 AND lower(name)=lower($2)`, [t, name])).rows[0];
  if (ex) return ex.id as string;
  const id = randomUUID();
  await q(`INSERT INTO departments (id, tenant_id, name) VALUES ($1,$2,$3)`, [id, t, name]);
  return id;
}

async function upsertDesig(t: string, deptId: string, name: string) {
  const ex = (await q(`SELECT id FROM designations WHERE tenant_id=$1 AND department_id=$2 AND lower(name)=lower($3)`, [t, deptId, name])).rows[0];
  if (ex) return ex.id as string;
  const id = randomUUID();
  await q(`INSERT INTO designations (id, tenant_id, department_id, name) VALUES ($1,$2,$3,$4)`, [id, t, deptId, name]);
  return id;
}

async function main() {
  const t = await resolveTenant(process.argv[2] ?? '');
  if (!t) throw new Error(`Tenant not found: ${process.argv[2] ?? 'demo'}`);
  await ensureOrgSchema(); await ensureBonusSchema();
  const scaleCount = Number((await q(`SELECT COUNT(*) n FROM pay_scales WHERE tenant_id=$1 AND scale_name ~ '^G-[0-9]{2} Step [1-3]$'`, [t])).rows[0].n);
  if (scaleCount < 30) throw new Error(`Run seed:pay-scales for this tenant first (found ${scaleCount}/30 scales).`);

  const domain = slug(String((await q(`SELECT name FROM tenants WHERE id=$1`, [t])).rows[0].name)).split('.').slice(0, 2).join('') || 'ngo';
  const deptIds: Record<string, string> = {}, desigIds: Record<string, string> = {};
  for (const [d, list] of Object.entries(DEPTS)) {
    deptIds[d] = await upsertDept(t, d);
    for (const g of list) desigIds[`${d}|${g}`] = await upsertDesig(t, deptIds[d], g);
  }

  let created = 0, updated = 0;
  const profiles: Array<{ employeeId: string; religion: string; eligible: boolean }> = [];
  const managers: Record<string, string> = {};
  for (const [zi, z] of ZONES.entries()) {
    const divId = await upsertOrg(t, 'division', z.division, { code: z.dcode, headName: z.head });
    const regId = await upsertOrg(t, 'region', z.region, { code: z.rcode, divisionId: divId, headName: z.head });
    const branchIds: string[] = [];
    for (const b of z.branches) { const id = await upsertBranch(t, b.name, b.address); await assignBranch(t, id, regId); branchIds.push(id); }

    const rows = zi === 0 ? NORTH : SOUTH;
    for (const [i, [first, last, dept, desig, grade, step, religion, joining]] of rows.entries()) {
      // Zonal manager sits in the first branch; everyone else alternates between the zone's two branches.
      const branchId = i === 0 ? branchIds[0] : branchIds[i % 2];
      const email = `${slug(first + ' ' + last)}.${z.rcode.toLowerCase()}@${domain}.org`;
      const scale = (await q(`SELECT id FROM pay_scales WHERE tenant_id=$1 AND scale_name=$2`, [t, `${grade} Step ${step}`])).rows[0];
      const pay = await salaryFromScale(t, scale.id, { allowInactive: true });
      const vals = {
        branch_id: branchId, department_id: deptIds[dept], designation_id: desigIds[`${dept}|${desig}`],
        first_name: first, last_name: last, email, phone: `+8801${String(700000000 + zi * 1000 + i * 37).slice(0, 9)}`,
        department_name: dept, designation_name: desig, joining_date: joining,
        basic_salary: pay!.basicSalary, pay_grade: pay!.payGrade, pay_scale: pay!.payScale, pay_scale_id: pay!.payScaleId,
        housing_allowance: pay!.housingAllowance, transport_allowance: pay!.transportAllowance, other_allowance: pay!.otherAllowance,
        payment_method: 'BANK', status: 'ACTIVE', working_hours: '09:00-17:00', off_day: 'Friday',
        address: z.branches[branchIds.indexOf(branchId)].address,
        manager_id: i === 0 ? null : managers[z.rcode] ?? null,
        manager_name: i === 0 ? null : `${rows[0][0]} ${rows[0][1]}`,
      };
      const ex = (await q(`SELECT id FROM employees WHERE tenant_id=$1 AND lower(email)=lower($2)`, [t, email])).rows[0];
      const cols = Object.keys(vals);
      let id: string;
      if (ex) {
        id = ex.id;
        await q(`UPDATE employees SET ${cols.map((c, k) => `${c}=$${k + 3}`).join(', ')}, updated_at=now() WHERE tenant_id=$1 AND id=$2`, [t, id, ...Object.values(vals)]);
        updated++;
      } else {
        id = randomUUID();
        await q(`INSERT INTO employees (id, tenant_id, ${cols.join(', ')}) VALUES ($1, $2, ${cols.map((_, k) => `$${k + 3}`).join(', ')})`, [id, t, ...Object.values(vals)]);
        created++;
      }
      if (i === 0) managers[z.rcode] = id;
      profiles.push({ employeeId: id, religion, eligible: true });
    }
    // Back-fill manager id for staff created before the zonal manager id was known (first run).
    await q(`UPDATE employees SET manager_id=$3 WHERE tenant_id=$1 AND email LIKE $2 AND id<>$3`, [t, `%.${z.rcode.toLowerCase()}@${domain}.org`, managers[z.rcode]]);
  }
  await saveProfiles(t, profiles);

  const summary = (await q(`SELECT d.name division, r.name region, b.name branch, COUNT(e.id)::int staff, COALESCE(SUM(e.basic_salary),0)::int basic
    FROM employees e JOIN branches b ON b.id=e.branch_id JOIN org_branch_regions m ON m.branch_id=b.id AND m.tenant_id=e.tenant_id
    JOIN org_regions r ON r.id=m.region_id JOIN org_divisions d ON d.id=r.division_id
    WHERE e.tenant_id=$1 AND e.email LIKE $2 GROUP BY 1,2,3 ORDER BY 1,3`, [t, `%@${domain}.org`])).rows;
  console.log(`tenant ${t}: ${created} employees created, ${updated} updated`);
  for (const s of summary) console.log(`  ${s.division} > ${s.region} > ${s.branch}: ${s.staff} staff, basic ${s.basic}`);
}

main().then(() => pgPool.end()).catch(async e => { console.error(e.message ?? e); await pgPool.end(); process.exit(1); });
