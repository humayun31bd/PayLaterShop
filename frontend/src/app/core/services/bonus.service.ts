import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export type Religion = 'MUSLIM' | 'HINDU' | 'CHRISTIAN' | 'BUDDHIST' | 'OTHER' | 'NOT_DISCLOSED';
export interface BonusEvent { code: string; name: string; religions: Array<Religion | 'ALL'>; ratePct: number; month: number; active: boolean }
export interface BonusPolicy { basis: 'BASIC' | 'GROSS'; minServiceMonths: number; shortService: 'FULL' | 'PRORATA' | 'NONE'; roundTo: number; events: BonusEvent[] }
export interface BonusEmployee {
  id: string; name: string; branch: string | null; department: string | null; designation: string | null;
  joiningDate: string | null; status: string; basic: number; gross: number; religion: Religion | null; eligibleFlag: boolean;
}
export interface BonusRun {
  id: string; run_no: string; event_code: string; event_name: string; year: number; month: number; payment_date: string;
  rate_pct: number; basis: string; status: 'DRAFT' | 'APPROVED' | 'PAID'; employee_count: number; total_amount: number;
  created_by: string | null; approved_by: string | null; approved_at: string | null; paid_by: string | null; paid_at: string | null;
}
export interface BonusLine {
  id: string; employee_id: string; employee_name: string; branch: string | null; department: string | null; designation: string | null;
  religion: string | null; joining_date: string | null; salary_base: number; rate_pct: number; service_months: number;
  factor: number; amount: number; eligible: number; reason: string | null; payment_method: string | null;
}
export interface BonusStatement {
  year: number;
  runs: Array<{ id: string; event_code: string; event_name: string; month: number; status: string; payment_date: string }>;
  rows: Array<{ employeeId: string; name: string; branch: string | null; department: string | null; designation: string | null; religion: string | null; basic: number; amounts: Record<string, number>; total: number }>;
}

type R<T> = { success: boolean; data: T };

/** Festival bonus: /api/v1/hr/bonus */
@Injectable({ providedIn: 'root' })
export class BonusService {
  private http = inject(HttpClient);
  private get<T>(params: Record<string, string | number>) { return this.http.get<R<T>>('/hr/bonus', { params }).pipe(map(r => r.data)); }
  private post<T>(body: Record<string, unknown>) { return this.http.post<R<T>>('/hr/bonus', body).pipe(map(r => r.data)); }

  policy(): Observable<{ policy: BonusPolicy; defaults: BonusPolicy; religions: Religion[] }> { return this.get({ view: 'policy' }); }
  savePolicy(policy: BonusPolicy) { return this.post<BonusPolicy>({ action: 'savePolicy', policy }); }
  employees() { return this.get<BonusEmployee[]>({ view: 'employees' }); }
  saveProfiles(items: Array<{ employeeId: string; religion: Religion | null; eligible: boolean }>) { return this.post<{ saved: number }>({ action: 'saveProfiles', items }); }
  runs(year?: number) { return this.get<BonusRun[]>(year ? { view: 'runs', year } : { view: 'runs' }); }
  run(id: string) { return this.get<{ run: BonusRun; lines: BonusLine[] }>({ view: 'run', id }); }
  generate(body: { year: number; month: number; eventCode?: string; paymentDate?: string }) { return this.post<{ runIds: string[] }>({ action: 'generate', ...body }); }
  act(action: 'approve' | 'pay' | 'reopen' | 'delete', id: string) { return this.post<unknown>({ action, id }); }
  statement(year: number, employeeId?: string) { return this.get<BonusStatement>(employeeId ? { view: 'statement', year, employeeId } : { view: 'statement', year }); }
}
