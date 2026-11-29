import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { journalEntries, journalEntryLines, accounts } from "@/lib/db/accounting_schema";
import { eq, and, lte } from "drizzle-orm";
import { verifySession } from "@/lib/auth/session";

export async function GET(req: NextRequest) {
  try {
    const session = await verifySession(req);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const tenantId = session.tenantId as string;
    const searchParams = req.nextUrl.searchParams;
    const asOfDateStr = searchParams.get('asOfDate'); // Balance sheet is "as of" a date, not a range.
    
    // Default to today if no date provided; an as-of date covers the whole day.
    const asOfDate = asOfDateStr ? new Date(asOfDateStr) : new Date();
    if (isNaN(asOfDate.getTime())) return NextResponse.json({ error: 'Invalid asOfDate' }, { status: 400 });
    if (asOfDateStr && /^\d{4}-\d{2}-\d{2}$/.test(asOfDateStr)) asOfDate.setUTCHours(23, 59, 59, 999);

    const lines = await db.select({
      accountId: accounts.id,
      accountCode: accounts.code,
      accountName: accounts.name,
      accountType: accounts.type,
      debit: journalEntryLines.debit,
      credit: journalEntryLines.credit,
    })
    .from(journalEntryLines)
    .innerJoin(journalEntries, eq(journalEntryLines.journalEntryId, journalEntries.id))
    .innerJoin(accounts, eq(journalEntryLines.accountId, accounts.id))
    .where(
      and(
        eq(journalEntries.tenantId, tenantId),
        eq(journalEntries.status, 'POSTED'),
        lte(journalEntries.entryDate, asOfDate),
      )
    );

    let totalAssets = 0;
    let totalLiabilities = 0;
    let totalEquity = 0;

    const assets: any[] = [];
    const liabilities: any[] = [];
    const equity: any[] = [];

    const accountTotals: Record<string, { code: string, name: string, type: string, debit: number, credit: number }> = {};

    lines.forEach(line => {
      if (!accountTotals[line.accountId]) {
        accountTotals[line.accountId] = { code: line.accountCode, name: line.accountName, type: line.accountType, debit: 0, credit: 0 };
      }
      accountTotals[line.accountId].debit += Number(line.debit) || 0;
      accountTotals[line.accountId].credit += Number(line.credit) || 0;
    });

    const round = (n: number) => Math.round(n * 100) / 100;
    Object.values(accountTotals).forEach(acc => {
      if (acc.type === 'ASSET') {
        const net = round(acc.debit - acc.credit);
        totalAssets += net;
        assets.push({ code: acc.code, name: acc.name, balance: net });
      } else if (acc.type === 'LIABILITY') {
        const net = round(acc.credit - acc.debit);
        totalLiabilities += net;
        liabilities.push({ code: acc.code, name: acc.name, balance: net });
      } else if (acc.type === 'EQUITY') {
        const net = round(acc.credit - acc.debit);
        totalEquity += net;
        equity.push({ code: acc.code, name: acc.name, balance: net });
      }
    });

    // Calculate current period Net Income to roll into Retained Earnings
    let netIncome = 0;
    Object.values(accountTotals).forEach(acc => {
      if (acc.type === 'REVENUE') {
        netIncome += (acc.credit - acc.debit);
      } else if (acc.type === 'EXPENSE') {
        netIncome -= (acc.debit - acc.credit);
      }
    });
    
    // Add net income to equity totals
    netIncome = round(netIncome);
    totalEquity += netIncome;
    equity.push({ code: 'RETAINED_EARNINGS', name: 'Current Period Net Income', balance: netIncome });
    totalAssets = round(totalAssets); totalLiabilities = round(totalLiabilities); totalEquity = round(totalEquity);

    return NextResponse.json({
      success: true,
      data: {
        assets: assets.sort((a, b) => a.code.localeCompare(b.code)),
        liabilities: liabilities.sort((a, b) => a.code.localeCompare(b.code)),
        equity: equity.sort((a, b) => a.code.localeCompare(b.code)),
        totalAssets,
        totalLiabilities,
        totalEquity,
        isBalanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01 // Accounting equation: Assets = Liabilities + Equity
      }
    });
  } catch (error: any) {
    console.error("GET Balance Sheet Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
