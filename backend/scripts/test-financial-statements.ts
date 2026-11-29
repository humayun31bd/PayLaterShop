/**
 * Financial statements against the real database. A throwaway parent company + child company with
 * branches, an opening balance and a full year of postings; every report must tie out.
 * Run: npm run test:financial-statements
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { NextRequest } from 'next/server';
import { pgPool } from '../src/lib/db';
import { encrypt } from '../src/lib/auth/session';
import { GET as balanceSheetLegacy } from '../src/app/api/v1/reports/balance-sheet/route';
import { GET as cashBookLegacy } from '../src/app/api/v1/reports/detailed-ledger/route';
import { GET as statements } from '../src/app/api/v1/reports/statements/[report]/route';
import { particulars } from '../src/lib/accounting/financial-statements';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };
const q = (sql: string, p: unknown[] = []) => pgPool.query(sql, p);
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

async function call(fn: (r: NextRequest, ctx: any) => Promise<Response>, token: string, path: string, params: Record<string, string> = {}) {
  const res = await fn(new NextRequest(`http://localhost/api/v1/${path}`, { headers: { Authorization: `Bearer ${token}` } }), { params });
  return { status: res.status, body: await res.json() as any };
}

async function main() {
  console.log('--- particulars = voucher description + ledger description');
  check(particulars('Cash sale INV-1', 'Walk-in') === 'Cash sale INV-1 - Walk-in', 'both parts joined');
  check(particulars('Rent', 'Rent') === 'Rent', 'duplicate line text not repeated');
  check(particulars(null, 'Only line') === 'Only line' && particulars('Only voucher', '') === 'Only voucher', 'either part alone');

  const stamp = Date.now();
  const parent = `fs-p-${stamp}`, child = `fs-c-${stamp}`, stranger = `fs-x-${stamp}`;
  const user = randomUUID();
  const fy = randomUUID(), fyChild = randomUUID(), fyStranger = randomUUID();
  const brMain = randomUUID(), brNorth = randomUUID(), brChild = randomUUID(), brStranger = randomUUID();
  const acc: Record<string, string> = {};
  const coa: Array<[string, string, string, string, string, string | null, boolean]> = [
    // key, tenant, code, name, type, subtype, control
    ['g1', parent, '1', 'Assets', 'ASSET', null, true],
    ['g110', parent, '1.10', 'Current Assets', 'ASSET', null, true],
    ['cash', parent, '1.10.01.001.001', 'Cash', 'ASSET', 'CASH', false],
    ['bank', parent, '1.10.01.002.001', 'Bank', 'ASSET', 'BANK', false],
    ['stock', parent, '1.10.03.001.001', 'Inventory', 'ASSET', 'INVENTORY', false],
    ['payable', parent, '2.10.01.001.001', 'Payable', 'LIABILITY', 'PAYABLES', false],
    ['capital', parent, '3.10.01.001.001', 'Capital', 'EQUITY', null, false],
    ['sales', parent, '4.10.01.001.001', 'Sales', 'REVENUE', null, false],
    ['rebate', parent, '4.20.01.001.001', 'Rebate income', 'REVENUE', null, false],
    ['cogs', parent, '5.10.01.001.001', 'Cost of goods sold', 'EXPENSE', null, false],
    ['rent', parent, '5.20.01.001.001', 'Rent', 'EXPENSE', null, false],
    ['c_cash', child, '1.10.01.001.001', 'Child cash', 'ASSET', 'CASH', false],
    ['c_sales', child, '4.10.01.001.001', 'Child sales', 'REVENUE', null, false],
    ['x_cash', stranger, '1.10.01.001.001', 'Stranger cash', 'ASSET', 'CASH', false],
  ];
  try {
    for (const [id, parentId] of [[parent, null], [child, parent], [stranger, null]] as const) {
      await q(`INSERT INTO tenants (id, parent_tenant_id, name, vat_number, email, country_code, currency_symbol) VALUES ($1,$2,$3,$4,$5,'BD','BDT')`,
        [id, parentId, `Co ${id}`, `3${stamp}${id.length}`.slice(0, 15), `${id}@example.com`]);
    }
    await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,'x','TENANT_ADMIN')`, [user, parent, `${parent}-u@example.com`]);
    await q(`INSERT INTO branches (id, tenant_id, name, is_main_branch) VALUES ($1,$2,'Main',true),($3,$2,'North',false),($4,$5,'Child HQ',true),($6,$7,'Stranger HQ',true)`,
      [brMain, parent, brNorth, brChild, child, brStranger, stranger]);
    for (const [id, t] of [[fy, parent], [fyChild, child], [fyStranger, stranger]]) {
      await q(`INSERT INTO financial_years (id, tenant_id, name, from_date, to_date, is_active) VALUES ($1,$2,'FY 2026','2026-01-01T00:00:00Z','2026-12-31T23:59:59Z',true)`, [id, t]);
    }
    for (const [k, t, code, name, type, sub, control] of coa) {
      acc[k] = randomUUID();
      await q(`INSERT INTO accounts (id, tenant_id, code, name, type, account_subtype, level, is_control, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)`,
        [acc[k], t, code, name, type, sub, code.split('.').length, control]);
    }
    // Opening balance for the year: cash 1,000 / capital 1,000.
    await q(`INSERT INTO fiscal_year_opening_balances (id, tenant_id, financial_year_id, account_id, opening_debit, opening_credit) VALUES ($1,$2,$3,$4,1000,0),($5,$2,$3,$6,0,1000)`,
      [randomUUID(), parent, fy, acc.cash, randomUUID(), acc.capital]);

    let n = 0;
    const post = async (t: string, date: string, desc: string, lines: Array<[string, number, number, string | null, string?]>, status = 'POSTED') => {
      const je = randomUUID();
      await q(`INSERT INTO journal_entries (id, tenant_id, entry_number, entry_date, description, status, reference_type) VALUES ($1,$2,$3,$4::timestamptz,$5,$6,'MANUAL')`, [je, t, `JV-${++n}`, date, desc, status]);
      for (const [k, dr, cr, br, ld] of lines) await q(`INSERT INTO journal_entry_lines (id, journal_entry_id, account_id, debit, credit, branch_id, description) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [randomUUID(), je, acc[k], dr, cr, br, ld ?? null]);
    };
    await post(parent, '2026-01-05T10:00:00Z', 'Owner investment', [['bank', 100000, 0, brMain], ['capital', 0, 100000, brMain]]);
    await post(parent, '2026-02-10T10:00:00Z', 'Stock purchase', [['stock', 30000, 0, brMain], ['payable', 0, 30000, brMain]]);
    await post(parent, '2026-03-15T10:00:00Z', 'Cash sale', [['cash', 50000, 0, brNorth, 'Walk-in'], ['sales', 0, 50000, brNorth]]);
    await post(parent, '2026-03-15T11:00:00Z', 'Cost of sale', [['cogs', 20000, 0, brNorth], ['stock', 0, 20000, brNorth]]);
    await post(parent, '2026-04-01T10:00:00Z', 'Rent April', [['rent', 5000, 0, brMain, 'Rent'], ['bank', 0, 5000, brMain, 'Cheque 1001']]);
    await post(parent, '2026-05-01T10:00:00Z', 'Cash to bank', [['bank', 8000, 0, brMain], ['cash', 0, 8000, brMain]]);   // transfer
    await post(parent, '2026-06-01T10:00:00Z', 'Supplier rebate', [['bank', 500, 0, null], ['rebate', 0, 500, null]]);       // no branch
    await post(parent, '2026-04-20T10:00:00Z', 'Draft rent', [['rent', 999, 0, brMain], ['cash', 0, 999, brMain]], 'DRAFT');
    await post(parent, '2026-07-01T10:00:00Z', 'Year end close', [['sales', 50000, 0, null], ['capital', 0, 50000, null]], 'POSTED');
    await q(`UPDATE journal_entries SET reference_type = 'YEAR_END_CLOSE' WHERE tenant_id = $1 AND description = 'Year end close'`, [parent]);
    await post(child, '2026-03-20T10:00:00Z', 'Child sale', [['c_cash', 7000, 0, brChild], ['c_sales', 0, 7000, brChild]]);
    await post(stranger, '2026-03-20T10:00:00Z', 'Stranger sale', [['x_cash', 999999, 0, brStranger], ['x_cash', 0, 999999, brStranger]]);

    const token = await encrypt({ userId: user, tenantId: parent, email: `${parent}-u@example.com`, role: 'TENANT_ADMIN' });
    const base = `financialYearId=${fy}`;
    const rep = (r: string, qs: string) => call(statements, token, `reports/statements/${r}?${base}&${qs}`, { report: r });
    const range = 'mode=RANGE&from=2026-01-01&to=2026-12-31';

    console.log('--- options');
    const opt = (await call(statements, token, 'reports/statements/options', { report: 'options' })).body.data;
    check(opt.financialYears.length === 1 && opt.financialYears[0].startDate === '2026-01-01', 'financial years listed with dates');
    check(opt.companies.length === 2 && opt.companies[0].id === parent && opt.companies[0].own, 'own company first, plus child company only');
    check(opt.branches.length === 3 && !opt.branches.some((b: any) => b.id === brStranger), "branches of own + child companies, not a stranger's");
    check(opt.reports.join(',') === 'cash-book,bank-book,ledger,general-ledger,treeview-ledger,receipts-payments,trial-balance,income-statement,balance-sheet', 'report order');
    check(opt.accounts.every((a: any) => !['g1', 'g110'].some(k => acc[k] === a.id)), 'ledger picker lists posting accounts only');

    console.log('--- validation');
    check((await call(statements, token, `reports/statements/trial-balance?${range}`, { report: 'trial-balance' })).status === 400, 'financial year required first');
    check((await rep('trial-balance', 'mode=RANGE&from=2025-12-01&to=2026-01-31')).status === 400, 'dates outside the financial year rejected');
    check((await rep('trial-balance', 'mode=RANGE&from=2026-05-01&to=2026-04-01')).status === 400, 'from after to rejected');
    check((await rep('trial-balance', `${range}&companyIds=${stranger}`)).status === 403, "another group's company rejected");
    check((await rep('trial-balance', `${range}&branchIds=${brStranger}`)).status === 403, "another company's branch rejected");
    check((await rep('ledger', range)).status === 400, 'ledger needs an account');
    check((await rep('ledger', `${range}&accountId=${acc.g110}`)).status === 400, 'ledger rejects a group account');
    check((await rep('nonsense', range)).status === 404, 'unknown report 404');

    console.log('--- cash book (opening 1,000)');
    const cb = (await rep('cash-book', range)).body.data;
    const cash = cb.accounts.find((a: any) => a.code === '1.10.01.001.001');
    check(cb.accounts.length === 1 && near(cash.opening, 1000), `cash only, opening 1,000 (${cash?.opening})`);
    check(near(cash.debit, 50000) && near(cash.credit, 8000) && near(cash.closing, 43000), `cash 1,000 + 50,000 - 8,000 = 43,000 (${cash.closing})`);
    check(cash.rows.map((r: any) => r.balance).join() === '51000,43000', 'running balance per row');
    check(cash.rows[0].particulars === 'Cash sale - Walk-in' && cash.rows[0].voucherNo.startsWith('JV-'), 'columns: voucher no and particulars (voucher + ledger description)');
    check(Object.keys(cash.rows[0]).join() === 'date,voucherNo,particulars,debit,credit,balance', 'row has exactly Date, Voucher No, Particulars, Debit, Credit, Balance');

    console.log('--- bank book');
    const bank = (await rep('bank-book', range)).body.data.accounts[0];
    check(near(bank.closing, 103500), `bank 100,000 - 5,000 + 8,000 + 500 = 103,500 (${bank.closing})`);
    check(bank.rows.find((r: any) => near(r.credit, 5000)).particulars === 'Rent April - Cheque 1001', 'bank particulars join voucher and line text');

    console.log('--- ledger (single account) and general ledger');
    const led = (await rep('ledger', `${range}&accountId=${acc.rent}`)).body.data;
    check(led.accounts.length === 1 && near(led.accounts[0].closing, 5000) && led.accounts[0].rows.length === 1, 'rent ledger: one posted line, draft excluded');
    const ledEmpty = (await rep('ledger', `mode=RANGE&from=2026-01-01&to=2026-01-31&accountId=${acc.rent}`)).body.data;
    check(ledEmpty.accounts.length === 1 && ledEmpty.accounts[0].rows.length === 0, 'ledger shows the account even without movement');
    const gl = (await rep('general-ledger', range)).body.data;
    const glPick = (await rep('general-ledger', `${range}&accountIds=${acc.rent}`)).body.data;
    check(glPick.accounts.length === 1 && glPick.accounts[0].accountId === acc.rent, 'general ledger filtered to the selected ledger');
    const bankPick = (await rep('bank-book', `${range}&accountIds=${acc.rent}`)).body.data;
    check(bankPick.accounts.length === 0, 'bank book ignores non-bank account selections');
    check(opt.accounts.some((a: any) => a.isBank), 'options flag bank accounts');
    check(near(gl.totals.debit, gl.totals.credit), `general ledger debits = credits (${gl.totals.debit})`);
    check(!gl.accounts.some((a: any) => a.name === 'Child cash'), 'own company only by default');

    console.log('--- treeview ledger');
    const tv = (await rep('treeview-ledger', range)).body.data;
    const assets = tv.roots.find((r: any) => r.code === '1');
    check(assets && near(assets.closing, 1000 + 43000 + 103500 + 10000 - 1000), `assets group rolls up its accounts (${assets?.closing})`);
    check(assets.children[0].code === '1.10', 'children nested under parent by code');
    check(near(tv.totals.closing, 0), `whole tree nets to zero (${tv.totals.closing})`);

    console.log('--- receipts & payments');
    const rp = (await rep('receipts-payments', range)).body.data;
    check(near(rp.opening, 1000), 'opening cash and bank 1,000');
    check(near(rp.totalReceipts, 150500) && near(rp.totalPayments, 5000), `receipts 150,500, payments 5,000 (${rp.totalReceipts} / ${rp.totalPayments})`);
    check(!rp.receipts.some((r: any) => r.name === 'Cash' || r.name === 'Bank'), 'cash to bank transfer is not a receipt');
    check(near(rp.closing, cash.closing + bank.closing), `closing equals cash book + bank book (${rp.closing})`);

    console.log('--- trial balance');
    const tb = (await rep('trial-balance', range)).body.data;
    check(tb.balanced, `balanced (${tb.totals.closingDebit} / ${tb.totals.closingCredit})`);
    check(near(tb.totals.openingDebit, 1000) && near(tb.totals.openingCredit, 1000), 'opening columns from the year opening balance');
    check(tb.rows.some((r: any) => r.isGroup && r.level === 1), 'trial balance shows level-1 group rows (tree)');
    { const leafs = tb.rows.filter((r: any) => !r.isGroup); check(Math.abs(leafs.reduce((s: number, r: any) => s + r.debit, 0) - tb.totals.debit) < 0.01, 'group accounts not double counted in totals'); }

    console.log('--- income statement (year-end close excluded)');
    const is = (await rep('income-statement', range)).body.data;
    check(near(is.sections[0].total, 50000) && near(is.grossProfit, 30000), `revenue 50,000, gross profit 30,000 (${is.grossProfit})`);
    check(near(is.operatingProfit, 25000) && near(is.netProfit, 25500), `operating 25,000, net incl. other income 25,500 (${is.netProfit})`);

    console.log('--- balance sheet');
    const bs = (await rep('balance-sheet', 'mode=AS_ON&to=2026-12-31')).body.data;
    check(bs.balanced && near(bs.difference, 0), `balanced (assets ${bs.assets.total}, L+E ${bs.totalLiabilitiesAndEquity})`);
    check(bs.equity.rows.some((r: any) => r.name.startsWith('Profit') && near(r.amount, is.netProfit)), 'profit for the year equals the income statement');
    const bsMid = (await rep('balance-sheet', 'mode=AS_ON&to=2026-03-15')).body.data;
    check(near(bsMid.assets.total, 1000 + 100000 + 30000 - 20000 + 50000) && bsMid.balanced, `as on 15 March (${bsMid.assets.total})`);

    console.log('--- account level filter (trial balance / income statement / balance sheet)');
    for (const lv of [1, 2, 3, 4, 5]) {
      const t = (await rep('trial-balance', `${range}&level=${lv}`)).body.data;
      check(t.level === lv && t.rows.every((r: any) => r.level <= lv), `TB level ${lv}: no row deeper than ${lv} (${t.rows.length} rows)`);
      check(near(t.totals.debit, tb.totals.debit) && near(t.totals.closingDebit, tb.totals.closingDebit) && t.balanced, `TB level ${lv}: totals unchanged and balanced`);
      const i = (await rep('income-statement', `${range}&level=${lv}`)).body.data;
      check(near(i.netProfit, is.netProfit) && near(i.grossProfit, is.grossProfit), `IS level ${lv}: net ${i.netProfit} unchanged`);
      const b = (await rep('balance-sheet', `mode=AS_ON&to=2026-12-31&level=${lv}`)).body.data;
      check(b.balanced && near(b.assets.total, bs.assets.total) && near(b.totalLiabilitiesAndEquity, bs.totalLiabilitiesAndEquity), `BS level ${lv}: totals unchanged and balanced`);
    }
    { const t1 = (await rep('trial-balance', `${range}&level=1`)).body.data;
      check(t1.rows.length < tb.rows.length && t1.rows.every((r: any) => !r.isGroup), 'TB level 1 collapses to top classes only');
      const b1 = (await rep('balance-sheet', 'mode=AS_ON&to=2026-12-31&level=1')).body.data;
      check(b1.assets.rows.length <= 1 && b1.assets.rows.length < Math.max(2, bs.assets.rows.length + 1), `BS level 1: assets in one line (${b1.assets.rows.length})`);
      const all = (await rep('trial-balance', `${range}&level=0`)).body.data;
      check(all.level === null && all.rows.length === tb.rows.length, 'level 0 / absent = all levels'); }

    console.log('--- period, branch and company filters');
    const q2 = (await rep('cash-book', 'mode=RANGE&from=2026-04-01&to=2026-12-31')).body.data.accounts[0];
    check(near(q2.opening, 51000) && q2.rows.length === 1, `opening rolls forward to 1 April (${q2.opening})`);
    const north = (await rep('income-statement', `${range}&branchIds=${brNorth}`)).body.data;
    check(near(north.netProfit, 30000), `North branch: sale 50,000 - cost 20,000 (${north.netProfit})`);
    const noBranch = (await rep('income-statement', `${range}&branchIds=unassigned`)).body.data;
    check(near(noBranch.netProfit, 500), `"No branch" picks up lines without a branch (${noBranch.netProfit})`);
    const tbBranch = (await rep('trial-balance', `${range}&branchIds=${brMain},${brNorth}`)).body.data;
    check(tbBranch.balanced && near(tbBranch.totals.openingDebit, 0), 'branch trial balance balances and skips company-level opening');
    const both = (await rep('income-statement', `${range}&companyIds=${parent},${child}`)).body.data;
    check(near(both.sections[0].total, 57000), `consolidated revenue 50,000 + 7,000 (${both.sections[0].total})`);
    const childOnly = (await rep('cash-book', `${range}&companyIds=${child}`)).body.data;
    check(childOnly.accounts.length === 1 && childOnly.accounts[0].name === 'Child cash', 'child company alone');
    check(!JSON.stringify(both).includes('Stranger'), "another group's data never appears");

    console.log('--- legacy endpoints still work');
    const legacy = (await call(balanceSheetLegacy, token, 'reports/balance-sheet?asOfDate=2026-12-31')).body.data;
    check(legacy.totalAssets > 0, `legacy balance sheet sums lines (${legacy.totalAssets})`);
    const legacyCash = (await call(cashBookLegacy, token, 'reports/detailed-ledger?cashOnly=1&startDate=2026-01-01&endDate=2026-12-31')).body.data as any[];
    check(legacyCash.every(r => ['Cash', 'Bank'].includes(r.particulars)), 'legacy cash book: cash and bank only');
  } finally {
    const ts = [parent, child, stranger];
    await q(`DELETE FROM journal_entry_lines WHERE journal_entry_id IN (SELECT id FROM journal_entries WHERE tenant_id = ANY($1))`, [ts]);
    await q(`DELETE FROM journal_entries WHERE tenant_id = ANY($1)`, [ts]);
    await q(`DELETE FROM fiscal_year_opening_balances WHERE tenant_id = ANY($1)`, [ts]);
    await q(`DELETE FROM accounts WHERE tenant_id = ANY($1)`, [ts]);
    await q(`DELETE FROM financial_years WHERE tenant_id = ANY($1)`, [ts]);
    await q(`DELETE FROM branches WHERE tenant_id = ANY($1)`, [ts]);
    await q(`DELETE FROM users WHERE tenant_id = ANY($1)`, [ts]);
    await q(`DELETE FROM tenants WHERE id = ANY($1)`, [[child, stranger]]);
    await q(`DELETE FROM tenants WHERE id = $1`, [parent]);
    await pgPool.end();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
