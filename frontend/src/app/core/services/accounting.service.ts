import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import {
  Account,
  JournalEntry,
  AccountMapping,
  VoucherPolicySettings,
  AccountingCostCenter,
  AccountingBranch,
  LedgerBalance,
  ChequeBook,
  ChequeLeaf,
  ChequeAuditLog
} from '../models/accounting.models';

@Injectable({
  providedIn: 'root'
})
export class AccountingService {
  private http = inject(HttpClient);

  // ── Accounts (COA) ─────────────────────────────────────────────────────────
  getAccounts(): Observable<Account[]> {
    return this.http.get<{ success: boolean; accounts: Account[] }>('/accounting/accounts').pipe(
      map(res => res.accounts || [])
    );
  }

  createAccount(payload: Partial<Account>): Observable<Account> {
    return this.http.post<{ success: boolean; account: Account }>('/accounting/accounts', payload).pipe(
      map(res => res.account)
    );
  }

  updateAccount(id: string, payload: Partial<Account>): Observable<Account> {
    return this.http.put<{ success: boolean; account: Account }>(`/accounting/accounts/${id}`, payload).pipe(
      map(res => res.account)
    );
  }

  deleteAccount(id: string): Observable<{ success: boolean; message?: string }> {
    return this.http.delete<{ success: boolean; message?: string }>(`/accounting/accounts/${id}`);
  }

  // ── Journal Entries / Vouchers ─────────────────────────────────────────────
  getJournalEntries(voucherType?: string): Observable<JournalEntry[]> {
    let params = new HttpParams();
    if (voucherType) {
      params = params.set('voucherType', voucherType);
    }
    return this.http.get<{ success: boolean; journalEntries?: JournalEntry[]; vouchers?: JournalEntry[] }>(
      '/accounting/journal-entries',
      { params }
    ).pipe(
      map(res => (res.journalEntries || res.vouchers || []).map(entry => ({
        ...entry,
        voucherType: entry.voucherType || (entry.entryNumber?.startsWith('PV') ? 'PV' : entry.entryNumber?.startsWith('RV') ? 'RV' : entry.entryNumber?.startsWith('CV') ? 'CV' : 'JV'),
        voucherNumber: entry.voucherNumber || entry.entryNumber,
        lines: (entry.lines || []).map(l => ({
          ...l,
          debit: typeof l.debit === 'string' ? parseFloat(l.debit) || 0 : (l.debit || 0),
          credit: typeof l.credit === 'string' ? parseFloat(l.credit) || 0 : (l.credit || 0)
        }))
      })))
    );
  }

  createJournalEntry(payload: Record<string, unknown>): Observable<JournalEntry> {
    return this.http.post<{ success: boolean; journalEntry?: JournalEntry; voucher?: JournalEntry }>(
      '/accounting/journal-entries',
      payload
    ).pipe(
      map(res => (res.journalEntry || res.voucher)!)
    );
  }

  updateJournalEntryStatus(id: string, status: string): Observable<{ success: boolean }> {
    return this.http.put<{ success: boolean }>(`/accounting/journal-entries/${id}`, { status });
  }

  // ── Account Mappings ───────────────────────────────────────────────────────
  getAccountMappings(): Observable<AccountMapping[]> {
    return this.http.get<{ success: boolean; mappings: AccountMapping[] }>('/accounting/account-mappings').pipe(
      map(res => res.mappings || [])
    );
  }

  updateAccountMappings(mappings: { moduleKey: string; mappingKey: string; accountId: string }[]): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>('/accounting/account-mappings', { mappings });
  }

  // ── Voucher Policy & Numbering ─────────────────────────────────────────────
  getVoucherPolicy(): Observable<VoucherPolicySettings | null> {
    return this.http.get<{ success: boolean; policy?: VoucherPolicySettings }>('/accounting/voucher-policy').pipe(
      map(res => res.policy || null)
    );
  }

  updateVoucherPolicy(payload: Partial<VoucherPolicySettings>): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>('/accounting/voucher-policy', payload);
  }

  // ── General Ledger & Trial Balances ───────────────────────────────────────
  getLedgerBalances(accountId?: string): Observable<LedgerBalance[]> {
    let params = new HttpParams();
    if (accountId) {
      params = params.set('accountId', accountId);
    }
    return this.http.get<{ success: boolean; ledger?: LedgerBalance[]; balances?: LedgerBalance[] }>(
      '/accounting/ledger',
      { params }
    ).pipe(
      map(res => (res.ledger || res.balances || []).map(b => ({
        ...b,
        totalDebit: typeof b.totalDebit === 'string' ? parseFloat(b.totalDebit) || 0 : (b.totalDebit || 0),
        totalCredit: typeof b.totalCredit === 'string' ? parseFloat(b.totalCredit) || 0 : (b.totalCredit || 0),
        balance: typeof b.balance === 'string' ? parseFloat(b.balance) || 0 : (b.balance || 0)
      })))
    );
  }

  // ── Cheque Management & Compliance ─────────────────────────────────────────
  getChequeBooks(bankAccountId?: string): Observable<ChequeBook[]> {
    let params = new HttpParams();
    if (bankAccountId) {
      params = params.set('bankAccountId', bankAccountId);
    }
    return this.http.get<{ success: boolean; chequeBooks: ChequeBook[] }>(
      '/accounts/cheque-books',
      { params }
    ).pipe(
      map(res => res.chequeBooks || [])
    );
  }

  createChequeBook(payload: {
    bankAccountId: string;
    chequeBookNumber: string;
    startLeafNumber: number;
    endLeafNumber: number;
    totalLeaves: number;
  }): Observable<ChequeBook> {
    return this.http.post<{ success: boolean; chequeBook: ChequeBook }>(
      '/accounts/cheque-books',
      payload
    ).pipe(
      map(res => res.chequeBook)
    );
  }

  getChequeLeaves(filter?: { bankAccountId?: string; status?: string }): Observable<ChequeLeaf[]> {
    let params = new HttpParams();
    if (filter?.bankAccountId) {
      params = params.set('bankAccountId', filter.bankAccountId);
    }
    if (filter?.status && filter.status !== 'ALL') {
      params = params.set('status', filter.status);
    }
    return this.http.get<{ success: boolean; chequeLeaves: ChequeLeaf[] }>(
      '/accounts/cheque-leaves',
      { params }
    ).pipe(
      map(res => (res.chequeLeaves || []).map(leaf => ({
        ...leaf,
        amount: typeof leaf.amount === 'string' ? parseFloat(leaf.amount) || 0 : (leaf.amount || 0)
      })))
    );
  }

  issueChequeLeaf(payload: {
    leafId: string;
    payeeName: string;
    amount: number;
    voucherId?: string;
    remarks?: string;
  }): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>('/accounts/cheque-leaves/issue', payload);
  }

  voidChequeLeaf(leafId: string, remarks?: string): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>('/accounts/cheque-leaves/void', { leafId, remarks });
  }

  getChequeAuditLogs(leafId?: string): Observable<ChequeAuditLog[]> {
    let params = new HttpParams();
    if (leafId) {
      params = params.set('leafId', leafId);
    }
    return this.http.get<{ success: boolean; auditLogs: ChequeAuditLog[] }>(
      '/accounts/cheque-leaves/audit',
      { params }
    ).pipe(
      map(res => res.auditLogs || [])
    );
  }

  getPdcList(filter?: { bankAccountId?: string; pdcType?: string; status?: string; maturity?: string }): Observable<ChequeLeaf[]> {
    let params = new HttpParams();
    if (filter?.bankAccountId) params = params.set('bankAccountId', filter.bankAccountId);
    if (filter?.pdcType && filter.pdcType !== 'ALL') params = params.set('pdcType', filter.pdcType);
    if (filter?.status && filter.status !== 'ALL') params = params.set('status', filter.status);
    if (filter?.maturity && filter.maturity !== 'ALL') params = params.set('maturity', filter.maturity);

    return this.http.get<{ success: boolean; pdcs?: ChequeLeaf[]; chequeLeaves?: ChequeLeaf[] }>(
      '/accounts/pdc',
      { params }
    ).pipe(
      map(res => (res.pdcs || res.chequeLeaves || []).map(leaf => ({
        ...leaf,
        amount: typeof leaf.amount === 'string' ? parseFloat(leaf.amount) || 0 : (leaf.amount || 0)
      })))
    );
  }

  // ── Cost Centers & Branches ────────────────────────────────────────────────
  getCostCenters(): Observable<AccountingCostCenter[]> {
    return this.http.get<{ success: boolean; costCenters: AccountingCostCenter[] }>('/accounting/cost-centers').pipe(
      map(res => (res.costCenters || []).map(cc => ({
        ...cc,
        monthlyBudget: typeof cc.monthlyBudget === 'string' ? parseFloat(cc.monthlyBudget) || 0 : (cc.monthlyBudget || 0),
        isActive: cc.isActive !== false
      })))
    );
  }

  getBranches(): Observable<AccountingBranch[]> {
    return this.http.get<{ success: boolean; branches: AccountingBranch[] }>('/settings/branches').pipe(
      map(res => res.branches || [])
    );
  }
}
