import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export const REASONS = ['TERMINATION', 'RESIGNATION', 'RETIREMENT', 'DEATH', 'DISABILITY', 'MISCONDUCT'] as const;
export type Reason = (typeof REASONS)[number];
export interface Slab { fromYears: number; toYears: number | null; monthsPerYear: number }
export interface ScaleStep { reason: Reason; minYears: number; percent: number }
export interface GratuityPolicy {
  id: string; effective_from: string; name: string | null; basis: 'BASIC' | 'GROSS'; slabs: string; separation_scale: string; min_service_years: number;
  max_months: number; partial_year: 'COMPLETED' | 'PRORATA' | 'ROUND_6M'; eligibility_months: number; auto_enroll: number; service_from: 'JOINING' | 'MEMBERSHIP';
  fiscal_year_start_month: number; min_signatures: number; notes: string | null; updated_by: string | null; updated_at: string; synthesized?: boolean;
}
export interface GratuityCalc {
  employeeId: string; asOf: string; reason: Reason; policyFrom: string; basis: string; wage: number; wageOverridden: boolean; serviceStart: string | null;
  serviceYears: number; adjustedDays: number; countedYears: number; months: number; gross: number; cappedAt: number | null; entitlementPercent: number;
  adjustmentsAmount: number; amount: number; eligible: boolean; note: string | null;
}
export interface GratuityMember {
  employee_id: string; employee: string; department: string | null; designation: string | null; employee_status: string; joining: string | null; eligible_from: string | null;
  member_id: string | null; member_no: string | null; join_date: string | null; member_status: string | null; source: string | null; nominee_name: string | null;
  exit_date: string | null; exit_reason: string | null; settlement_amount: number | null; service_years: number; wage: number; accrued: number; on_resignation: number;
  adjustments: number; adjusted_days: number;
}
export interface SyncResult { enrolled: { employeeId: string; memberNo: string; joinDate: string }[]; exitPending: { employeeId: string; memberNo: string }[]; reactivated: string[]; skipped: { employeeId: string; reason: string }[] }
export interface Modification { id: string; employee_id: string; employee: string; kind: string; value: number; effective_date: string; reason: string; previous_amount: number; new_amount: number; is_active: number; reversed_by: string | null; created_by: string; created_at: string }
export interface GStatement {
  id: string; statement_no: string; fiscal_year: number; as_of: string; status: 'DRAFT' | 'APPROVED' | 'PUBLISHED'; members: number; total_accrued: number; total_increase: number;
  approvals: Array<{ trusteeId: string; name: string; role: string; signedAt: string }> | string; published_at: string | null; notified_at: string | null; created_at: string;
}
export interface GLine { id: string; employee_id: string; employee: string; department: string | null; member_no: string; service_years: number; wage: number; accrued: number; vested_resignation: number; adjustments: number; previous_accrued: number; increase: number }
export interface GSignatory { id: string; name: string; designation: string | null; board_role: string; signature: string | null; sign_order: number }
export interface GStatementDetail { statement: GStatement; lines: GLine[]; requiredSignatures: number; trustees: GSignatory[]; notified?: number; signatures?: number }

interface ApiOk<T> { success: boolean; data: T }
const unwrap = <T>() => map((r: ApiOk<T>) => r.data);

/** Gratuity API client (/api/v1/benefits/gratuity/*). */
@Injectable({ providedIn: 'root' })
export class GratuityService {
  private http = inject(HttpClient);
  private base = '/benefits/gratuity';

  policies() { return this.http.get<ApiOk<{ policies: GratuityPolicy[]; current: GratuityPolicy }>>(`${this.base}/policies`).pipe(unwrap()); }
  savePolicy(p: Record<string, unknown>, id?: string): Observable<GratuityPolicy> {
    return (id ? this.http.put<ApiOk<GratuityPolicy>>(`${this.base}/policies/${id}`, p) : this.http.post<ApiOk<GratuityPolicy>>(`${this.base}/policies`, p)).pipe(unwrap());
  }
  deletePolicy(id: string) { return this.http.delete<ApiOk<unknown>>(`${this.base}/policies/${id}`).pipe(unwrap()); }
  calculate(employeeId: string, asOf?: string, reason?: string): Observable<GratuityCalc> {
    let p = new HttpParams().set('employeeId', employeeId);
    if (asOf) p = p.set('asOf', asOf);
    if (reason) p = p.set('reason', reason);
    return this.http.get<ApiOk<GratuityCalc>>(`${this.base}/calculate`, { params: p }).pipe(unwrap());
  }

  members(): Observable<GratuityMember[]> { return this.http.get<ApiOk<GratuityMember[]>>(`${this.base}/members`).pipe(unwrap()); }
  sync(): Observable<SyncResult> { return this.http.post<ApiOk<SyncResult>>(`${this.base}/members`, { action: 'sync' }).pipe(unwrap()); }
  enroll(b: Record<string, unknown>) { return this.http.post<ApiOk<unknown>>(`${this.base}/members`, b).pipe(unwrap()); }
  settle(memberId: string, exitDate: string, reason: string, note?: string) {
    return this.http.post<ApiOk<{ calculation: GratuityCalc }>>(`${this.base}/members/${memberId}`, { action: 'settle', exitDate, reason, note }).pipe(unwrap());
  }

  modifications(employeeId?: string): Observable<Modification[]> {
    const p = employeeId ? new HttpParams().set('employeeId', employeeId) : undefined;
    return this.http.get<ApiOk<Modification[]>>(`${this.base}/modifications`, { params: p }).pipe(unwrap());
  }
  modify(b: Record<string, unknown>) { return this.http.post<ApiOk<{ calculation: GratuityCalc }>>(`${this.base}/modifications`, b).pipe(unwrap()); }
  reverse(id: string, reason: string) { return this.http.post<ApiOk<{ calculation: GratuityCalc }>>(`${this.base}/modifications/${id}`, { action: 'reverse', reason }).pipe(unwrap()); }

  statements(): Observable<GStatement[]> { return this.http.get<ApiOk<GStatement[]>>(`${this.base}/statements`).pipe(unwrap()); }
  statement(id: string): Observable<GStatementDetail> { return this.http.get<ApiOk<GStatementDetail>>(`${this.base}/statements/${id}`).pipe(unwrap()); }
  statementAction<T = GStatementDetail>(b: Record<string, unknown>): Observable<T> { return this.http.post<ApiOk<T>>(`${this.base}/statements`, b).pipe(unwrap()); }
  deleteStatement(id: string) { return this.http.delete<ApiOk<unknown>>(`${this.base}/statements/${id}`).pipe(unwrap()); }
}

export const parseJson = <T>(s: string | null | undefined, d: T): T => { try { const v = JSON.parse(s ?? ''); return Array.isArray(v) ? (v as T) : d; } catch { return d; } };
export const reasonLabel = (r: string) => r.charAt(0) + r.slice(1).toLowerCase();
