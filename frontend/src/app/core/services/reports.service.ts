import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export interface FinancialYearOption {
  id: string;
  yearName: string;
  startDate: string;
  endDate: string;
}

export interface VatInvoiceRow {
  invoiceNumber: string;
  date: string;
  buyerName: string;
  buyerVat: string;
  subtotal: number;
  vatAmount: number;
  totalAmount: number;
  status: string;
}
export interface VatReport {
  summary: { totalSales: number; totalVat: number; netRevenue: number };
  invoices: VatInvoiceRow[];
  error?: string;
}

export interface ProfitLoss {
  totalSales: number;
  totalReturns: number;
  netSales: number;
  costOfGoodsSold?: number;
  grossProfit?: number;
  grossProfitMargin?: number;
  totalExpenses: number;
  operatingProfit?: number;
  totalOtherIncome?: number;
  totalOtherExpense?: number;
  netProfit: number;
  currency?: string;
}

export interface CustomerBalance {
  customerName: string | null;
  customerVat: string | null;
  totalInvoiced: number | string;
  totalUnpaid: number | string;
}

export interface LedgerAccount {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  totalDebit: number;
  totalCredit: number;
  balance: number;
}

export interface DetailedLedgerRow {
  tranDate: string | null;
  particulars: string | null;
  voucherNo: string | null;
  description: string | null;
  debit: number;
  credit: number;
  balance: number;
}

export interface TrialBalanceLine {
  code: string;
  name: string;
  type: string;
  level?: number;
  openingDebit?: number;
  openingCredit?: number;
  transactionDebit?: number;
  transactionCredit?: number;
  closingDebit?: number;
  closingCredit?: number;
  debit: number;
  credit: number;
}
export interface TrialBalance {
  lines: TrialBalanceLine[];
  totalDebit: number;
  totalCredit: number;
}

export interface BsLine {
  code: string;
  name: string;
  balance: number;
}
export interface BalanceSheet {
  assets: BsLine[];
  liabilities: BsLine[];
  equity: BsLine[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  isBalanced: boolean;
}

function range(startDate?: string | null, endDate?: string | null): HttpParams {
  let p = new HttpParams();
  if (startDate) p = p.set('startDate', startDate);
  if (endDate) p = p.set('endDate', endDate);
  return p;
}

/** Financial reports: /reports/*, /accounting/ledger, /accounting/financial-years. */
@Injectable({ providedIn: 'root' })
export class ReportsService {
  private http = inject(HttpClient);

  financialYears(): Observable<FinancialYearOption[]> {
    return this.http
      .get<{ financialYears?: FinancialYearOption[] }>('/accounting/financial-years')
      .pipe(map((r) => r.financialYears ?? []));
  }

  vat(startDate?: string | null, endDate?: string | null): Observable<VatReport> {
    return this.http.get<Partial<VatReport>>('/reports/vat', { params: range(startDate, endDate) }).pipe(
      map((r) => ({
        summary: r.summary ?? { totalSales: 0, totalVat: 0, netRevenue: 0 },
        invoices: r.invoices ?? [],
        error: r.error,
      })),
    );
  }

  profitLoss(startDate?: string | null, endDate?: string | null): Observable<ProfitLoss> {
    return this.http
      .get<{ data: ProfitLoss }>('/reports/profit-loss', { params: range(startDate, endDate) })
      .pipe(map((r) => r.data));
  }

  customerBalances(): Observable<CustomerBalance[]> {
    return this.http.get<{ data?: CustomerBalance[] }>('/reports/customer-balances').pipe(map((r) => r.data ?? []));
  }

  ledger(): Observable<LedgerAccount[]> {
    return this.http.get<{ ledger?: LedgerAccount[] }>('/accounting/ledger').pipe(map((r) => r.ledger ?? []));
  }

  detailedLedger(opts: { accountId?: string; cashOnly?: boolean; startDate?: string | null; endDate?: string | null } = {}): Observable<DetailedLedgerRow[]> {
    let params = range(opts.startDate, opts.endDate);
    if (opts.accountId) params = params.set('accountId', opts.accountId);
    if (opts.cashOnly) params = params.set('cashOnly', '1');
    return this.http
      .get<{ data?: DetailedLedgerRow[] }>('/reports/detailed-ledger', { params })
      .pipe(map((r) => r.data ?? []));
  }

  trialBalance(startDate?: string | null, endDate?: string | null): Observable<TrialBalance> {
    return this.http
      .get<{ data?: Partial<TrialBalance> }>('/reports/trial-balance', { params: range(startDate, endDate) })
      .pipe(map((r) => ({ lines: r.data?.lines ?? [], totalDebit: r.data?.totalDebit ?? 0, totalCredit: r.data?.totalCredit ?? 0 })));
  }

  balanceSheet(asOfDate?: string | null): Observable<BalanceSheet> {
    const params = asOfDate ? new HttpParams().set('asOfDate', asOfDate) : undefined;
    return this.http.get<{ data: BalanceSheet }>('/reports/balance-sheet', { params }).pipe(map((r) => r.data));
  }
}
