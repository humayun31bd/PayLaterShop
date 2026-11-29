import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export type StatementKey = 'cash-book' | 'bank-book' | 'ledger' | 'general-ledger' | 'treeview-ledger' | 'receipts-payments' | 'trial-balance' | 'income-statement' | 'balance-sheet';
export type StatementMode = 'RANGE' | 'AS_ON';
export const UNASSIGNED_BRANCH = 'unassigned';

export interface StatementOptions {
  financialYears: { id: string; name: string; startDate: string; endDate: string; isActive: boolean; isClosed: boolean }[];
  companies: { id: string; name: string; own: boolean }[];
  branches: { id: string; companyId: string; name: string; isMain: boolean }[];
  accounts: { id: string; companyId: string; code: string; name: string; type: string; isBank?: boolean; isCash?: boolean }[];
  reports: StatementKey[];
}

export interface StatementQuery {
  financialYearId: string;
  mode: StatementMode;
  from: string;
  to: string;
  companyIds: string[];
  branchIds: string[];
  accountId?: string;
  accountIds?: string[];
  /** Trial Balance / Income Statement / Balance Sheet: chart level 1-5 to show (0/absent = all). */
  level?: number;
}

export interface StatementScope {
  fy: { id: string; name: string; start: string; end: string };
  mode: StatementMode;
  from: string;
  to: string;
  companies: { id: string; name: string }[];
  branches: { id: string; name: string }[] | 'ALL';
  currency: string;
}

export interface BookRow { date: string; voucherNo: string; particulars: string; debit: number; credit: number; balance: number }
export interface BookAccount { accountId: string; code: string; name: string; opening: number; debit: number; credit: number; closing: number; rows: BookRow[] }
export interface Totals4 { opening: number; debit: number; credit: number; closing: number }
export interface TreeNode { id: string; code: string; name: string; type: string; level: number; isControl: boolean; opening: number; debit: number; credit: number; closing: number; children: TreeNode[] }
export interface AmountRow { code: string; name: string; amount: number }
export interface Section { key: string; label: string; rows: AmountRow[]; total: number }
export interface TbRow { code: string; name: string; type: string; level: number; isGroup: boolean; openingDebit: number; openingCredit: number; debit: number; credit: number; closingDebit: number; closingCredit: number }

interface Head { report: StatementKey; scope: StatementScope; generatedAt: string }
export type BooksReport = Head & { accounts: BookAccount[]; totals: Totals4 };
export type TreeReport = Head & { roots: TreeNode[]; totals: Totals4 };
export type ReceiptsPaymentsReport = Head & { opening: number; receipts: AmountRow[]; totalReceipts: number; payments: AmountRow[]; totalPayments: number; closing: number };
export type TrialBalanceReport = Head & { rows: TbRow[]; totals: Omit<TbRow, 'code' | 'name' | 'type' | 'level' | 'isGroup'>; balanced: boolean };
export type IncomeStatementReport = Head & { sections: Section[]; grossProfit: number; operatingProfit: number; netProfit: number; grossMargin: number };
export type BalanceSheetReport = Head & { assets: Section; liabilities: Section; equity: Section; totalLiabilitiesAndEquity: number; difference: number; balanced: boolean };
export type StatementResult = BooksReport | TreeReport | ReceiptsPaymentsReport | TrialBalanceReport | IncomeStatementReport | BalanceSheetReport;

/** Financial statements: /reports/statements/{report} */
@Injectable({ providedIn: 'root' })
export class StatementsService {
  private http = inject(HttpClient);

  options(): Observable<StatementOptions> {
    return this.http.get<{ data: StatementOptions }>('/reports/statements/options').pipe(map(r => r.data));
  }

  generate<T extends StatementResult = StatementResult>(report: StatementKey, q: StatementQuery): Observable<T> {
    let p = new HttpParams().set('financialYearId', q.financialYearId).set('mode', q.mode).set('to', q.to);
    if (q.mode === 'RANGE') p = p.set('from', q.from);
    if (q.companyIds.length) p = p.set('companyIds', q.companyIds.join(','));
    if (q.branchIds.length) p = p.set('branchIds', q.branchIds.join(','));
    if (q.accountId) p = p.set('accountId', q.accountId);
    if (q.accountIds?.length) p = p.set('accountIds', q.accountIds.join(','));
    if (q.level) p = p.set('level', String(q.level));
    return this.http.get<{ data: T }>(`/reports/statements/${report}`, { params: p }).pipe(map(r => r.data));
  }
}
