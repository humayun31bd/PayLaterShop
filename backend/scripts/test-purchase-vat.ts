/**
 * Purchase auto-posting stays balanced (Input VAT line always present or VAT capitalised).
 * Builds a throwaway tenant chart that has VAT Output but no Input VAT (the case that broke
 * the BD demo tenant), posts a purchase through the real API route, and checks the entry.
 * Run: npm run test:purchase-vat
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { pgPool } from '../src/lib/db';
import { POST as createPurchase } from '../src/app/api/v1/purchases/route';
import { ensureInputVatAccountId } from '../src/lib/accounting/account_resolver';
import { db } from '../src/lib/db';

let failures = 0;
const check = (ok: unknown, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };

async function main() {
  const q = (t: string, v: unknown[] = []) => pgPool.query(t, v);
  const tenant = randomUUID(), user = randomUUID(), tag = 'pvat-' + Date.now();
  const acc = async (code: string, name: string, type: string, level: number, control: boolean, parent: string | null) => {
    const id = randomUUID();
    await q(`INSERT INTO accounts (id, tenant_id, code, name, type, level, parent_id, is_control, is_transaction) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [id, tenant, code, name, type, level, parent, control, !control]);
    return id;
  };
  try {
    await q(`INSERT INTO tenants (id, name, subdomain, vat_number, email) VALUES ($1,$2,$3,'300000000000003',$4)`, [tenant, `VAT test ${tag}`, tag, `${tag}@example.com`]);
    await q(`INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES ($1,$2,$3,'x','TENANT_ADMIN')`, [user, tenant, `${tag}@example.com`]);
    const L2 = await acc('2', 'Liabilities', 'LIABILITY', 1, true, null);
    const L210 = await acc('2.10', 'Current Liabilities', 'LIABILITY', 2, true, L2);
    const L21001 = await acc('2.10.01', 'Payables', 'LIABILITY', 3, true, L210);
    const L2100101 = await acc('2.10.01.001', 'Trade Payables', 'LIABILITY', 4, true, L21001);
    await acc('2.10.01.001.001', 'Payable - General Suppliers', 'LIABILITY', 5, false, L2100101);
    const L21003 = await acc('2.10.03', 'Taxes Payable', 'LIABILITY', 3, true, L210);
    const L2100301 = await acc('2.10.03.001', 'Sales Tax / VAT Payable', 'LIABILITY', 4, true, L21003);
    await acc('2.10.03.001.001', 'VAT Output', 'LIABILITY', 5, false, L2100301);
    const A1 = await acc('1', 'Assets', 'ASSET', 1, true, null);
    const A110 = await acc('1.10', 'Current Assets', 'ASSET', 2, true, A1);
    const A11003 = await acc('1.10.03', 'Inventory', 'ASSET', 3, true, A110);
    const A1100301 = await acc('1.10.03.001', 'Stock', 'ASSET', 4, true, A11003);
    await acc('1.10.03.001.001', 'Inventory - General', 'ASSET', 5, false, A1100301);

    // No global fallback: another tenant's 2.10.04.001.001 must never be used.
    const foreign = (await q(`SELECT tenant_id FROM accounts WHERE code = '2.10.04.001.001' AND tenant_id <> $1 LIMIT 1`, [tenant])).rows[0];
    const vatId = await db.transaction(tx => ensureInputVatAccountId(tx, tenant));
    const vat = (await q(`SELECT tenant_id, code, name, parent_id, level, is_control FROM accounts WHERE id = $1`, [vatId])).rows[0];
    check(vat && vat.tenant_id === tenant, `Input VAT account belongs to this tenant${foreign ? ' (ignores other tenants)' : ''}`);
    check(vat?.name === 'VAT Input' && vat.code === '2.10.03.001.002' && vat.parent_id === L2100301 && vat.level === 5 && !vat.is_control, `created "VAT Input" ${vat?.code} next to VAT Output`);
    const again = await db.transaction(tx => ensureInputVatAccountId(tx, tenant));
    check(again === vatId, 'second call reuses the same account (no duplicates)');

    const secret = process.env.SESSION_SECRET || process.env.JWT_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod';
    const token = await new SignJWT({ userId: user, tenantId: tenant, email: `${tag}@example.com`, role: 'TENANT_ADMIN' })
      .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('10m').sign(new TextEncoder().encode(secret));
    const supplier = randomUUID();
    await q(`INSERT INTO suppliers (id, tenant_id, name) VALUES ($1,$2,'Test Supplier')`, [supplier, tenant]);
    const body = { supplierId: supplier, invoiceNumber: `${tag}-1`, issueDate: '2026-06-01', subtotalAmount: 100, totalVatAmount: 15, totalAmount: 115,
      lineItems: [{ description: 'Widget', quantity: 1, unitPrice: 100, vatRate: 15, subtotalAmount: 100, vatAmount: 15, totalAmount: 115 }] };
    const res = await createPurchase(new NextRequest('http://localhost/api/v1/purchases', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, cookie: `session=${token}` }, body: JSON.stringify(body) }));
    const out = await res.json().catch(() => ({}));
    check(res.status < 300, `purchase created (HTTP ${res.status}${out?.error ? ': ' + out.error : ''})`);
    const lines = (await q(`SELECT a.name, l.debit, l.credit FROM journal_entries j JOIN journal_entry_lines l ON l.journal_entry_id = j.id JOIN accounts a ON a.id = l.account_id WHERE j.tenant_id = $1 AND j.reference_type = 'PURCHASE'`, [tenant])).rows;
    const d = lines.reduce((s, l) => s + Number(l.debit), 0), c = lines.reduce((s, l) => s + Number(l.credit), 0);
    check(lines.length === 3 && Math.abs(d - c) < 0.005, `purchase entry balanced: debit ${d} = credit ${c} (${lines.length} lines)`);
    check(lines.some(l => l.name === 'VAT Input' && Number(l.debit) === 15), 'Input VAT 15 debited to VAT Input');
    check(lines.some(l => l.name === 'Inventory - General' && Number(l.debit) === 100), 'inventory debited with the net 100');
  } finally {
    await q(`DELETE FROM journal_entry_lines WHERE journal_entry_id IN (SELECT id FROM journal_entries WHERE tenant_id = $1)`, [tenant]).catch(() => undefined);
    await q(`DELETE FROM users WHERE tenant_id = $1`, [tenant]).catch(() => undefined);
    await q(`DELETE FROM tenants WHERE id = $1`, [tenant]).catch(e => console.warn('cleanup:', e.message));
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  await pgPool.end();
  process.exit(failures ? 1 : 0);
}

main().catch(async e => { console.error(e); await pgPool.end().catch(() => undefined); process.exit(1); });
