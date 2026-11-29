import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export type InterestMethod = 'NONE' | 'FLAT' | 'REDUCING';
export type LoanStatus = 'PENDING' | 'APPROVED' | 'DISBURSED' | 'SETTLED' | 'REJECTED' | 'CANCELLED';

export interface LoanType {
  id: string; code: string; name: string; description: string | null;
  interest_method: InterestMethod; interest_rate: number; min_amount: number; max_amount: number;
  max_salary_multiple: number; max_installments: number; min_service_months: number;
  max_emi_percent_of_basic: number; approval_path: string; auto_approve_below: number;
  is_pf_loan: number; pf_max_percent: number; is_active: number;
}

export interface Loan {
  id: string; loan_no: string; employee_id: string; loan_type_id: string; principal: number;
  interest_method: InterestMethod; interest_rate: number; installments: number; emi: number;
  total_interest: number; total_payable: number; paid_amount: number; outstanding: number;
  first_due_date: string; purpose: string | null; status: LoanStatus; current_level: number; source: string;
  applied_by: string | null; applied_at: string; approved_at: string | null; disbursed_at: string | null;
  disbursement_mode: string | null; disbursement_ref: string | null; settled_at: string | null;
  cancelled_at: string | null; cancel_reason: string | null; reject_reason: string | null; reschedule_count: number;
  type_code?: string; type_name?: string; first_name?: string; last_name?: string; department_name?: string;
  pending_role?: string | null; approval_levels?: number;
}

export interface ScheduleLine {
  id?: string; installment_no?: number; installmentNo?: number; due_date?: string; dueDate?: string;
  opening_balance?: number; openingBalance?: number; principal: number; interest: number; amount: number;
  paid_amount?: number; status?: string; version?: number; note?: string | null;
}

export interface Approval { id: string; level: number; role: string; status: string; acted_by: string | null; acted_at: string | null; comment: string | null }
export interface LoanEvent { id: string; event: string; actor: string | null; details: string | null; created_at: string }
export interface Payment { id: string; amount: number; method: string; reference: string | null; payroll_id: string | null; paid_on: string }

export interface LoanDetail {
  loan: Loan; type: LoanType;
  employee: { id: string; first_name: string; last_name: string; email: string | null; department_name: string | null; designation_name: string | null; basic_salary: number | null };
  approvals: Approval[]; schedule: ScheduleLine[]; payments: Payment[]; events: LoanEvent[];
}

export interface Calculation {
  principal: number; method: InterestMethod; annualRate: number; installments: number; emi: number;
  totalInterest: number; totalPayable: number; schedule: ScheduleLine[];
}

export interface Preview {
  eligible: boolean; violations: string[]; openLoanBlocked: boolean; basicSalary: number; serviceMonths: number;
  pfAvailable: number | null; calculation: Calculation;
  loanType: { id: string; code: string; name: string; interestMethod: InterestMethod; interestRate: number; maxInstallments: number };
}

export interface ApplyInput { employeeId: string; loanType: string; amount: number; installments: number; firstDueDate?: string; purpose?: string }

export interface BenefitNotification { id: string; employee_id: string | null; loan_id: string | null; type: string; title: string; message: string; channel: string; email_status: string | null; is_read: number; created_at: string }

export interface ReportColumn { key: string; label: string; type?: 'money' | 'date' | 'text' | 'number' }
export interface Report { key: string; title: string; columns: ReportColumn[]; rows: Record<string, unknown>[]; totals: Record<string, number>; generatedAt: string; sections?: Record<string, unknown> }

export interface UploadResult {
  dryRun: boolean; total: number; ok: number; failed: number;
  byType: Record<string, { rows: number; ok: number; failed: number }>;
  results: { row: number; ok: boolean; loanType?: string; employeeId?: string; loanNo?: string; emi?: number; error?: string }[];
}

export const LOAN_STATUSES: LoanStatus[] = ['PENDING', 'APPROVED', 'DISBURSED', 'SETTLED', 'REJECTED', 'CANCELLED'];
export const APPROVAL_LEVELS = ['LINE_MANAGER', 'HR', 'FINANCE', 'MANAGEMENT', 'PF_TRUSTEE'];
export const REPORT_DEFS = [
  { key: 'approval-schedule', label: 'Loan Approval & Schedule' },
  { key: 'disbursement', label: 'Loan Disbursement' },
  { key: 'employee-status', label: 'Employee-wise Loan Status' },
  { key: 'pf-status', label: 'PF Fund & PF Loan Status' },
];

interface ApiOk<T> { success: boolean; data: T; error?: string }
const unwrap = <T>() => map((r: ApiOk<T>) => r.data);

/** Staff Benefit Management API client (/api/v1/benefits/*). */
@Injectable({ providedIn: 'root' })
export class BenefitsService {
  private http = inject(HttpClient);
  private base = '/benefits';

  loanTypes(): Observable<LoanType[]> { return this.http.get<ApiOk<LoanType[]>>(`${this.base}/loan-types`).pipe(unwrap()); }
  saveLoanType(t: Partial<Omit<LoanType, 'approval_path'>> & { approval_path: string[] | string }, id?: string): Observable<LoanType> {
    return (id ? this.http.put<ApiOk<LoanType>>(`${this.base}/loan-types/${id}`, t) : this.http.post<ApiOk<LoanType>>(`${this.base}/loan-types`, t)).pipe(unwrap());
  }

  loans(f: { status?: string; employeeId?: string; loanType?: string; q?: string } = {}): Observable<Loan[]> {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(f)) if (v && v !== 'ALL') p = p.set(k, v);
    return this.http.get<ApiOk<Loan[]>>(`${this.base}/loans`, { params: p }).pipe(unwrap());
  }
  loan(id: string): Observable<LoanDetail> { return this.http.get<ApiOk<LoanDetail>>(`${this.base}/loans/${id}`).pipe(unwrap()); }
  preview(input: ApplyInput): Observable<Preview> { return this.http.post<ApiOk<Preview>>(`${this.base}/loans/calculate`, input).pipe(unwrap()); }
  apply(input: ApplyInput): Observable<Loan> { return this.http.post<ApiOk<Loan>>(`${this.base}/loans`, input).pipe(unwrap()); }
  action<T = Loan>(id: string, action: string, body: Record<string, unknown> = {}): Observable<T> {
    return this.http.post<ApiOk<T>>(`${this.base}/loans/${id}/actions`, { action, ...body }).pipe(unwrap());
  }
  bulkApprove(loanIds: string[], comment?: string) {
    return this.http.post<ApiOk<{ approved: number; failed: number; results: { loanId: string; loanNo?: string; ok: boolean; status?: string; error?: string }[] }>>(`${this.base}/loans/bulk-approve`, { loanIds, comment }).pipe(unwrap());
  }
  upload(csv: string, dryRun: boolean): Observable<UploadResult> { return this.http.post<ApiOk<UploadResult>>(`${this.base}/loans/upload`, { csv, dryRun }).pipe(unwrap()); }

  notifications(f: { unread?: boolean; loanId?: string; employeeId?: string } = {}): Observable<BenefitNotification[]> {
    let p = new HttpParams();
    if (f.unread) p = p.set('unread', '1');
    if (f.loanId) p = p.set('loanId', f.loanId);
    if (f.employeeId) p = p.set('employeeId', f.employeeId);
    return this.http.get<ApiOk<BenefitNotification[]>>(`${this.base}/notifications`, { params: p }).pipe(unwrap());
  }
  markRead(ids: string[] | 'ALL') { return this.http.post<ApiOk<{ updated: number }>>(`${this.base}/notifications`, { ids }).pipe(unwrap()); }

  pf(employeeId?: string) {
    const p = employeeId ? new HttpParams().set('employeeId', employeeId) : undefined;
    return this.http.get<ApiOk<{ settings: Record<string, number>; employeeId?: string; balance?: number }>>(`${this.base}/pf`, { params: p }).pipe(unwrap());
  }
  savePf(s: Record<string, unknown>) { return this.http.put<ApiOk<Record<string, number>>>(`${this.base}/pf`, s).pipe(unwrap()); }
  pfPost(body: Record<string, unknown>) { return this.http.post<ApiOk<Record<string, unknown>>>(`${this.base}/pf`, body).pipe(unwrap()); }

  report(key: string, f: Record<string, string | undefined> = {}): Observable<Report> {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(f)) if (v && v !== 'ALL') p = p.set(k, v);
    return this.http.get<ApiOk<Report>>(`${this.base}/reports/${key}`, { params: p }).pipe(unwrap());
  }
  reportCsv(key: string, f: Record<string, string | undefined> = {}): Observable<Blob> {
    let p = new HttpParams().set('format', 'csv');
    for (const [k, v] of Object.entries(f)) if (v && v !== 'ALL') p = p.set(k, v);
    return this.http.get(`${this.base}/reports/${key}`, { params: p, responseType: 'blob' });
  }
}

/** Extract a readable message from an HttpErrorResponse. */
export function apiError(err: unknown, fallback = 'Something went wrong.'): string {
  const e = err as { error?: { error?: string }; message?: string };
  return e?.error?.error || e?.message || fallback;
}
