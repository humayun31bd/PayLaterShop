import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

/** Employee Self-Service: always the signed-in employee's own data (/api/v1/ess/...). */
export interface EssProfile {
  id: string; firstName: string; lastName: string; email: string | null; phone: string | null; address: string | null;
  fatherName: string | null; motherName: string | null; profilePicture: string | null;
  departmentName: string | null; designationName: string | null; managerName: string | null;
  joiningDate: string | null; status: string; payGrade: string | null; payScale: string | null;
  nationalId: string | null; passportNumber: string | null; paymentMethod: string | null; workingHours: string | null; offDay: string | null;
}
export interface EssLeave { id: string; leaveType: string; startDate: string; endDate: string; durationDays: number; status: string; reason: string; appliedOn: string | null }
export interface EssLeaveType { type: string; label: string; quota: number | null }
export interface EssBalance { type: string; label: string; entitled: number | null; used: number; pending: number; available: number | null; note: string | null }
export interface EssPayslipRow { id: string; month: number; year: number; net_salary: number; basic_salary: number; allowances: number; deductions: number; status: string; payment_date: unknown }
export interface EssNotification { id: string; type: string; title: string; message: string; is_read: number | boolean; created_at: unknown }
export interface EssLoanType { id: string; code: string; name: string; description: string | null; interestRate: number; minAmount: number; maxAmount: number | null; maxInstallments: number; minServiceMonths: number }

type Env<T> = { success: boolean; data: T };
export interface EssSlipLine { code: string; name: string; division: string; region: string; branch: string; department: string; grade: string; designation: string; joinDate: string | null; workingDays: number; presentDays: number; absentDays: number; earnings: Record<string, number>; deductions: Record<string, number>; gross: number; totalDeductions: number; net: number }
export interface EssSalarySlip { year: number; month: number; daysInMonth: number; company: string; columns: { earnings: Array<{ key: string; label: string }>; deductions: Array<{ key: string; label: string }> }; line: EssSlipLine | null }

@Injectable({ providedIn: 'root' })
export class EssService {
  private http = inject(HttpClient);
  private base = '/ess';
  private get<T>(p: string, params?: HttpParams): Observable<T> { return this.http.get<Env<T>>(`${this.base}/${p}`, { params }).pipe(map(r => r.data)); }

  me() { return this.get<EssProfile>('me'); }
  updateMe(patch: Partial<EssProfile>) { return this.http.put<Env<EssProfile>>(`${this.base}/me`, patch).pipe(map(r => r.data)); }
  leaves() { return this.get<{ leaves: EssLeave[]; types: EssLeaveType[] }>('leaves'); }
  balances(year?: number) { return this.get<{ year: number; presentDays: number; balances: EssBalance[] }>('leave-balances', year ? new HttpParams().set('year', year) : undefined); }
  applyLeave(b: { leaveType: string; startDate: string; endDate: string; reason?: string; halfDay?: boolean }) { return this.http.post<Env<EssLeave>>(`${this.base}/leaves`, b).pipe(map(r => r.data)); }
  withdrawLeave(id: string) { return this.http.delete<Env<unknown>>(`${this.base}/leaves/${id}`); }
  payslips() { return this.get<EssPayslipRow[]>('payslips'); }
  salarySlip(year: number, month: number) { return this.get<EssSalarySlip>('salary-slip', new HttpParams().set('year', year).set('month', month)); }
  payslip(id: string) { return this.get<{ payslip: Record<string, unknown>; employee: EssProfile; company: string }>(`payslips/${id}`); }
  loans() { return this.get<Array<Record<string, unknown>>>('loans'); }
  loanTypes() { return this.get<EssLoanType[]>('loan-types'); }
  previewLoan(b: { loanType: string; amount: number; installments: number }) { return this.http.post<Env<{ eligible: boolean; violations: string[]; calc: Record<string, unknown> }>>(`${this.base}/loans/calculate`, b).pipe(map(r => r.data)); }
  applyLoan(b: { loanType: string; amount: number; installments: number; purpose?: string }) { return this.http.post<Env<unknown>>(`${this.base}/loans`, b).pipe(map(r => r.data)); }
  notifications() { return this.get<EssNotification[]>('notifications'); }
  markAllRead() { return this.http.post<Env<{ updated: number }>>(`${this.base}/notifications`, { ids: 'ALL' }); }
  benefits() { return this.get<EssBenefits>('benefits'); }
}

export interface EssPfBalances { OWN: number; COMPANY: number; PROFIT_OWN: number; PROFIT_COMPANY: number; total: number; loanOutstanding: number; available: number }
export interface EssBenefits {
  providentFund: { member: { member_no: string; join_date: string; status: string; nominee_name: string | null; nominee_relation: string | null }; balances: EssPfBalances | null } | null;
  gratuity: { member: { member_no: string; join_date: string; status: string }; estimate: { asOf: string; basis: string; wage: number; serviceYears: number; countedYears: number; months: number; gross: number; entitlementPercent: number; amount: number; eligible: boolean; note: string | null } | null } | null;
}
