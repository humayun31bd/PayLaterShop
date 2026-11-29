import { Component, computed, inject, signal, OnInit } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { CashBookEntry, CashBookService, CashBookSummary } from '../../core/services/cash-book.service';

interface LedgerRow {
  id: string;
  date: string;
  voucherNo: string;
  particulars: string;
  debit: number | null;
  credit: number | null;
  balance: number;
}

/** Port of Flutter CashBookScreen: KPI summary + cash receipts/payments ledger with running balance. */
@Component({
  selector: 'app-cash-book',
  imports: [DatePipe, DecimalPipe, RouterLink, ButtonModule],
  templateUrl: './cash-book.component.html',
  styleUrls: ['./cash-book.component.scss']
})
export class CashBookComponent implements OnInit {
  private api = inject(CashBookService);

  readonly entries = signal<CashBookEntry[]>([]);
  readonly summary = signal<CashBookSummary | null>(null);
  readonly loading = signal(false);
  readonly summaryLoading = signal(false);
  readonly error = signal<string | null>(null);

  /** Ledger sorted by entryDate ascending with running balance (opening = 0), matching Flutter. */
  readonly ledger = computed(() => {
    const sorted = [...this.entries()].sort((a, b) => new Date(a.entryDate).getTime() - new Date(b.entryDate).getTime());
    let balance = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    const rows: LedgerRow[] = sorted.map((e) => {
      const amt = parseFloat(e.amount) || 0;
      const t = (e.type ?? '').toUpperCase();
      const isReceipt = t === 'IN' || t === 'RECEIPT';
      if (isReceipt) {
        balance += amt;
        totalDebit += amt;
      } else {
        balance -= amt;
        totalCredit += amt;
      }
      return {
        id: e.id,
        date: e.entryDate,
        voucherNo: e.referenceId ? e.referenceId : '–',
        particulars: e.description ? e.description : e.category ?? 'Cash Transaction',
        debit: isReceipt ? amt : null,
        credit: isReceipt ? null : amt,
        balance,
      };
    });
    return { rows, totalDebit, totalCredit, closing: balance };
  });

  ngOnInit(): void {
    this.loadSummary();
    this.loadEntries();
  }

  loadEntries(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getEntries().subscribe({
      next: (list) => {
        this.entries.set(list);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.error.set((e as Error)?.message ?? 'Failed to load cash book');
        this.loading.set(false);
      },
    });
  }

  loadSummary(): void {
    this.summaryLoading.set(true);
    this.api.getSummary().subscribe({
      next: (s) => {
        this.summary.set(s);
        this.summaryLoading.set(false);
      },
      error: () => this.summaryLoading.set(false),
    });
  }

  refresh(): void {
    this.loadEntries();
    this.loadSummary();
  }
}
