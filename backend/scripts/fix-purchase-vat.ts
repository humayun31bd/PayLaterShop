/**
 * Repair auto-posted PURCHASE journal entries that were saved without their Input VAT line
 * (debit = subtotal, credit = total). Adds the missing debit to the tenant's Input VAT account
 * (creating "VAT Input" under the VAT payable group if needed). Idempotent; dry run by default.
 * Run: npm run fix:purchase-vat            (dry run, prints what would change)
 *      npm run fix:purchase-vat -- --apply (writes)
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { pgPool, db } from '../src/lib/db';
import { ensureInputVatAccountId } from '../src/lib/accounting/account_resolver';
import { journalEntryLines } from '../src/lib/db/accounting_schema';

const apply = process.argv.includes('--apply');

async function main() {
  const q = (t: string, v: unknown[] = []) => pgPool.query(t, v);
  const bad = (await q(`
    SELECT j.id, j.tenant_id, j.entry_number, j.description, SUM(l.debit) d, SUM(l.credit) c
      FROM journal_entries j JOIN journal_entry_lines l ON l.journal_entry_id = j.id
     WHERE j.reference_type = 'PURCHASE'
     GROUP BY j.id HAVING ABS(SUM(l.debit) - SUM(l.credit)) > 0.005`)).rows as Array<{ id: string; tenant_id: string; entry_number: string; description: string; d: number; c: number }>;
  console.log(`${bad.length} unbalanced purchase entr${bad.length === 1 ? 'y' : 'ies'}${apply ? '' : ' (dry run)'}`);
  let fixed = 0;
  for (const e of bad) {
    const gap = Math.round((Number(e.c) - Number(e.d)) * 100) / 100;
    if (gap <= 0) { console.log(`SKIP ${e.entry_number}: debit exceeds credit by ${-gap}, not a missing-VAT case`); continue; }
    const hasVat = (await q(`SELECT 1 FROM journal_entry_lines WHERE journal_entry_id = $1 AND description ILIKE 'Input VAT%'`, [e.id])).rowCount;
    if (hasVat) { console.log(`SKIP ${e.entry_number}: already has an Input VAT line`); continue; }
    if (!apply) { console.log(`WOULD ADD ${e.entry_number} (${e.tenant_id}): Input VAT debit ${gap}`); continue; }
    await db.transaction(async tx => {
      const vatId = await ensureInputVatAccountId(tx, e.tenant_id);
      if (!vatId) throw new Error(`No VAT payable group for tenant ${e.tenant_id}; set the TAX/INPUT_VAT mapping first.`);
      const inv = e.description?.replace(/^Purchase Invoice\s*/i, '') ?? '';
      await tx.insert(journalEntryLines).values({ id: randomUUID(), journalEntryId: e.id, accountId: vatId, debit: gap, credit: 0, description: `Input VAT for ${inv}` });
    });
    fixed++;
    console.log(`FIXED ${e.entry_number}: Input VAT debit ${gap}`);
  }
  const left = (await q(`SELECT COUNT(*)::int n FROM (SELECT j.id FROM journal_entries j JOIN journal_entry_lines l ON l.journal_entry_id = j.id WHERE j.reference_type = 'PURCHASE' GROUP BY j.id HAVING ABS(SUM(l.debit) - SUM(l.credit)) > 0.005) x`)).rows[0].n;
  console.log(`${apply ? `fixed ${fixed}, ` : ''}unbalanced purchase entries remaining: ${left}`);
  await pgPool.end();
}

main().catch(async e => { console.error(e); await pgPool.end().catch(() => undefined); process.exit(1); });
