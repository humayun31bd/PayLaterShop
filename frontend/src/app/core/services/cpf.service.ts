import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { Report } from './benefits.service';

export interface VestingStep { years: number; percent: number }
export interface PfRule {
  id: string; effective_from: string; eligibility_months: number; auto_enroll: number; contribution_basis: 'BASIC' | 'GROSS';
  employee_rate: number; employer_rate: number; min_employee_rate: number; max_employee_rate: number; employer_matches_voluntary: number;
  max_monthly_contribution: number; profit_method: 'AVERAGE_BALANCE' | 'CLOSING_BALANCE' | 'OPENING_BALANCE'; default_profit_rate: number;
  fiscal_year_start_month: number; vesting: string; forfeiture_to: 'FUND' | 'COMPANY'; withdrawal_max_percent: number; loan_max_percent: number;
  min_signatures: number; notes: string | null; updated_by: string | null; updated_at: string; synthesized?: boolean;
}
export interface GratuityRule { method: 'SAUDI_EOSB' | 'MONTHS_PER_YEAR'; basis: 'BASIC' | 'GROSS'; months_per_year: number; min_service_years: number; max_months: number; partial_year: 'COMPLETED' | 'PRORATA' | 'ROUND_6M' }
export interface Balances { OWN: number; COMPANY: number; PROFIT_OWN: number; PROFIT_COMPANY: number; total: number; loanOutstanding: number; available: number }
export interface PfMember extends Balances {
  employee_id: string; employee: string; department: string | null; designation: string | null; basic_salary: number | null; employee_status: string;
  member_id: string | null; member_no: string | null; join_date: string | null; employee_rate: number | null; member_status: string | null;
  nominee_name: string | null; nominee_relation: string | null; exit_date: string | null; service_years: number; vested_percent: number; vested_amount: number;
}
export interface Trustee {
  id: string; name: string; designation: string | null; board_role: string; employee_id: string | null; email: string | null; phone: string | null;
  signature: string | null; sign_order: number; is_signatory: number; sign_documents: string; valid_from: string | null; valid_to: string | null; is_active: number;
}
export interface Signatory { id: string; name: string; designation: string | null; board_role: string; signature: string | null; sign_order: number }
export interface Declaration {
  id: string; decl_no: string; fiscal_year: number; period_from: string; period_to: string; source: 'CALCULATED' | 'UPLOAD'; method: string | null;
  rate: number; total_profit: number; members: number; status: 'DRAFT' | 'APPROVED' | 'POSTED'; notes: string | null; created_by: string | null;
  created_at: string; approved_at: string | null; posted_at: string | null; notified_at: string | null;
  approvals: Array<{ trusteeId: string; name: string; role: string; signedBy: string; signedAt: string; comment: string | null }> | string;
}
export interface ProfitLine { id: string; employee_id: string; employee: string; department: string | null; member_no: string | null; basis_balance: number; own_ratio: number; profit: number; profit_own: number; profit_company: number; adjusted: number; note: string | null }
export interface DeclarationDetail { declaration: Declaration; lines: ProfitLine[]; requiredSignatures: number; trustees: Signatory[]; notified?: number; signatures?: number }
export interface ProfitUploadResult {
  dryRun: boolean; fiscalYear: number; total: number; ok: number; failed: number; totalProfit: number;
  results: Array<{ row: number; ok: boolean; employee?: string; profit?: number; profitOwn?: number; profitCompany?: number; error?: string }>;
  existingDeclaration?: { decl_no: string; status: string } | null; declaration?: Declaration;
}
export interface Adjustment { id: string; employee_id: string; employee: string; component: string; mode: string; amount: number; previous_value: number; new_value: number; txn_date: string; reason: string; decl_no: string | null; created_by: string; created_at: string }

export const BOARD_ROLES = ['CHAIRMAN', 'VICE_CHAIRMAN', 'MEMBER_SECRETARY', 'TRUSTEE', 'EMPLOYER_REP', 'EMPLOYEE_REP'];
export const SIGN_DOCS = [
  { key: 'SLIP', label: 'PF slips' }, { key: 'STATEMENT', label: 'PF statements' },
  { key: 'PROFIT', label: 'Profit declarations' }, { key: 'COMBINED', label: 'PF + gratuity slips' },
];
export const GRATUITY_SIGN_DOCS = [
  { key: 'GRATUITY_STATEMENT', label: 'Yearly gratuity statements' }, { key: 'GRATUITY_SETTLEMENT', label: 'Gratuity settlements' },
  { key: 'GRATUITY_POLICY', label: 'Gratuity policy' }, { key: 'COMBINED', label: 'PF + gratuity slips' },
];
export const COMPONENTS = [
  { key: 'OWN', label: 'Own contribution' }, { key: 'COMPANY', label: 'Company contribution' },
  { key: 'PROFIT_OWN', label: 'Profit on own' }, { key: 'PROFIT_COMPANY', label: 'Profit on company' },
];
export const CPF_REPORTS = [
  { key: 'pf-slip', label: 'Employee PF Slip (with Profit)' },
  { key: 'pf-monthly', label: 'Monthly PF Statement' },
  { key: 'pf-yearly', label: 'Yearly PF Statement with Profit' },
  { key: 'pf-gratuity', label: 'PF + Gratuity Combined Slip' },
];

interface ApiOk<T> { success: boolean; data: T }
const unwrap = <T>() => map((r: ApiOk<T>) => r.data);

/** Contributory Provident Fund API client (/api/v1/benefits/cpf/*). */
@Injectable({ providedIn: 'root' })
export class CpfService {
  private http = inject(HttpClient);
  private base = '/benefits/cpf';

  rules(asOf?: string) {
    const p = asOf ? new HttpParams().set('asOf', asOf) : undefined;
    return this.http.get<ApiOk<{ rules: PfRule[]; current: PfRule }>>(`${this.base}/rules`, { params: p }).pipe(unwrap());
  }
  saveRule(r: Record<string, unknown>, id?: string): Observable<PfRule> {
    return (id ? this.http.put<ApiOk<PfRule>>(`${this.base}/rules/${id}`, r) : this.http.post<ApiOk<PfRule>>(`${this.base}/rules`, r)).pipe(unwrap());
  }
  deleteRule(id: string) { return this.http.delete<ApiOk<unknown>>(`${this.base}/rules/${id}`).pipe(unwrap()); }

  gratuity(employeeId?: string, asOf?: string, reason?: string) {
    let p = new HttpParams();
    if (employeeId) p = p.set('employeeId', employeeId);
    if (asOf) p = p.set('asOf', asOf);
    if (reason) p = p.set('reason', reason);
    return this.http.get<ApiOk<{ rule: GratuityRule; calculation?: { amount: number; wage: number; serviceYears: number; countedYears: number } }>>(`${this.base}/gratuity`, { params: p }).pipe(unwrap());
  }
  saveGratuity(r: GratuityRule) { return this.http.put<ApiOk<GratuityRule>>(`${this.base}/gratuity`, r).pipe(unwrap()); }

  members(): Observable<PfMember[]> { return this.http.get<ApiOk<PfMember[]>>(`${this.base}/members`).pipe(unwrap()); }
  enroll(b: Record<string, unknown>) { return this.http.post<ApiOk<unknown>>(`${this.base}/members`, b).pipe(unwrap()); }
  updateMember(id: string, b: Record<string, unknown>) { return this.http.put<ApiOk<unknown>>(`${this.base}/members/${id}`, b).pipe(unwrap()); }
  exitMember(id: string, exitDate: string, reason: string) {
    return this.http.post<ApiOk<{ vestedPercent: number; forfeited: number; payable: number; forfeitedTo: string }>>(`${this.base}/members/${id}`, { action: 'exit', exitDate, reason }).pipe(unwrap());
  }
  postContributions(period: string) {
    return this.http.post<ApiOk<{ period: string; employees: number; enrolled: number; total: number; skipped: { employeeId: string; reason: string }[] }>>(`${this.base}/contributions`, { period }).pipe(unwrap());
  }
  transaction(b: Record<string, unknown>) { return this.http.post<ApiOk<unknown>>(`${this.base}/transactions`, b).pipe(unwrap()); }
  balance(employeeId: string, asOf?: string): Observable<Balances> {
    let p = new HttpParams().set('employeeId', employeeId);
    if (asOf) p = p.set('asOf', asOf);
    return this.http.get<ApiOk<Balances>>(`${this.base}/balance`, { params: p }).pipe(unwrap());
  }

  trustees(fund: 'PF' | 'GRATUITY' = 'PF'): Observable<Trustee[]> {
    if (fund === 'GRATUITY') return this.http.get<ApiOk<{ trustees: Trustee[] }>>(`/benefits/gratuity/trustees`).pipe(unwrap(), map(r => r.trustees));
    return this.http.get<ApiOk<Trustee[]>>(`${this.base}/trustees`).pipe(unwrap());
  }
  signatories(doc: string, asOf?: string): Observable<Signatory[]> {
    let p = new HttpParams().set('doc', doc);
    if (asOf) p = p.set('asOf', asOf);
    return this.http.get<ApiOk<Signatory[]>>(`${this.base}/trustees`, { params: p }).pipe(unwrap());
  }
  saveTrustee(t: Record<string, unknown>, id?: string, fund: 'PF' | 'GRATUITY' = 'PF'): Observable<Trustee> {
    const base = fund === 'GRATUITY' ? '/benefits/gratuity/trustees' : `${this.base}/trustees`;
    return (id ? this.http.put<ApiOk<Trustee>>(`${base}/${id}`, t) : this.http.post<ApiOk<Trustee>>(base, t)).pipe(unwrap());
  }
  deleteTrustee(id: string, fund: 'PF' | 'GRATUITY' = 'PF') {
    const base = fund === 'GRATUITY' ? '/benefits/gratuity/trustees' : `${this.base}/trustees`;
    return this.http.delete<ApiOk<{ deleted: boolean; deactivated?: boolean; reason?: string }>>(`${base}/${id}`).pipe(unwrap());
  }

  declarations() { return this.http.get<ApiOk<{ declarations: Declaration[] }>>(`${this.base}/profit`).pipe(unwrap()); }
  declaration(id: string): Observable<DeclarationDetail> { return this.http.get<ApiOk<DeclarationDetail>>(`${this.base}/profit/${id}`).pipe(unwrap()); }
  profitAction<T = DeclarationDetail>(b: Record<string, unknown>): Observable<T> { return this.http.post<ApiOk<T>>(`${this.base}/profit`, b).pipe(unwrap()); }
  deleteDeclaration(id: string) { return this.http.delete<ApiOk<unknown>>(`${this.base}/profit/${id}`).pipe(unwrap()); }

  adjustments(employeeId?: string): Observable<Adjustment[]> {
    const p = employeeId ? new HttpParams().set('employeeId', employeeId) : undefined;
    return this.http.get<ApiOk<Adjustment[]>>(`${this.base}/adjustments`, { params: p }).pipe(unwrap());
  }
  adjust(b: Record<string, unknown>) { return this.http.post<ApiOk<{ balances: Balances }>>(`${this.base}/adjustments`, b).pipe(unwrap()); }

  report(key: string, f: Record<string, string | undefined> = {}): Observable<Report> {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(f)) if (v) p = p.set(k, v);
    return this.http.get<ApiOk<Report>>(`/benefits/reports/${key}`, { params: p }).pipe(unwrap());
  }
}

export function vestingOf(r: PfRule | null): VestingStep[] {
  try { return r ? (JSON.parse(r.vesting) as VestingStep[]) : []; } catch { return []; }
}
