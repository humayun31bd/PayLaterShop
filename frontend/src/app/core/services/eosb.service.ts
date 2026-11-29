import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export type EosbWageBasis = 'BASIC' | 'FULL_WAGE';

export interface EosbReasonOption { code: string; label: string }

export interface EosbCountryRules {
  country: string;
  countryName: string;
  law: string;
  defaultWageBasis: EosbWageBasis;
  nationalsExcluded: boolean;
  reasons: EosbReasonOption[];
  summary: string;
}

export interface EosbRulesResponse {
  country: string;
  supported: boolean;
  supportedCountries: string[];
  rules: EosbCountryRules | null;
  unpaidLeaveDays?: number;
}

export interface EosbResult {
  employeeId: string;
  employeeName: string;
  joiningDate: string;
  endDate: string;
  reason: string;
  reasonLabel: string;
  country: string;
  countryName: string;
  law: string;
  wageBasis: EosbWageBasis;
  basicSalary: number;
  allowances: number;
  unpaidLeaveDays: number;
  wage: number;
  dailyWage: number;
  yearsOfService: number;
  serviceDays: number;
  countedYears: number;
  lines: { label: string; amount: number }[];
  fullAward: number;
  entitlementFraction: number;
  entitlementRule: string;
  payableAward: number;
  notes: string[];
}

/** End of Service Benefits under the tenant's operating-country labour law: /api/v1/hr/eosb */
@Injectable({ providedIn: 'root' })
export class EosbService {
  private http = inject(HttpClient);

  rules(): Observable<EosbRulesResponse> {
    return this.http.get<{ success: boolean; data: EosbRulesResponse }>('/hr/eosb').pipe(map(r => r.data));
  }

  /** Approved Unpaid leave days between joining and the last working day. */
  unpaidLeaveDays(employeeId: string, endDate: string): Observable<number> {
    return this.http.get<{ success: boolean; data: EosbRulesResponse }>('/hr/eosb', { params: { employeeId, endDate } })
      .pipe(map(r => r.data.unpaidLeaveDays ?? 0));
  }

  calculate(body: { employeeId: string; endDate: string; reason: string; wageBasis: EosbWageBasis; unpaidLeaveDays: number; isNational: boolean }): Observable<EosbResult> {
    return this.http.post<{ success: boolean; data: EosbResult }>('/hr/eosb', body).pipe(map(r => r.data));
  }
}
