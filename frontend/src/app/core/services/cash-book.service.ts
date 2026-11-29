import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export interface CashBookEntry {
  id: string;
  type: string; // 'IN' | 'OUT'
  amount: string;
  category?: string | null;
  description?: string | null;
  referenceId?: string | null;
  entryDate: string;
  createdAt: string;
}

export interface CashBookSummary {
  totalIn: number;
  totalOut: number;
  closingBalance: number;
}

export interface CashBookEntryPayload {
  type: 'IN' | 'OUT';
  amount: string;
  category?: string | null;
  description?: string | null;
  referenceId?: string | null;
  entryDate?: string;
}

@Injectable({ providedIn: 'root' })
export class CashBookService {
  private http = inject(HttpClient);

  getEntries(): Observable<CashBookEntry[]> {
    return this.http.get<CashBookEntry[]>('/cash/book').pipe(
      map((list) => (Array.isArray(list) ? list : []).map((e) => ({ ...e, amount: String(e.amount ?? '0.00') }))),
    );
  }

  createEntry(payload: CashBookEntryPayload): Observable<CashBookEntry> {
    return this.http.post<CashBookEntry>('/cash/book', payload);
  }

  getSummary(): Observable<CashBookSummary> {
    return this.http.get<CashBookSummary>('/cash/summary').pipe(
      map((s) => ({
        totalIn: Number(s?.totalIn ?? 0),
        totalOut: Number(s?.totalOut ?? 0),
        closingBalance: Number(s?.closingBalance ?? 0),
      })),
    );
  }
}
