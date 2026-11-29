import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { DatePipe, DecimalPipe, KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ProcurementQuotationsService,
  ComparativeStatement,
  SupplierQuotation,
} from '../../../core/services/procurement-quotations.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

@Component({
  selector: 'app-comparative-statement',
  imports: [DatePipe, DecimalPipe, KeyValuePipe, FormsModule],
  template: `
    <div class="cs-page">
      <header class="cs-header">
        <div>
          <h1 class="cs-title">Comparative Statement (CS)</h1>
          <p class="cs-subtitle">Supplier quote comparison matrix &amp; award decision</p>
        </div>
        <button type="button" class="btn-primary" (click)="openCreate()">
          <i class="pi pi-plus" aria-hidden="true"></i> Generate CS
        </button>
      </header>

      @if (error()) {
        <div class="alert-error"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>{{ error() }}</div>
      }

      @if (loading()) {
        <div class="state"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Loading comparative statements…</div>
      } @else if (statements().length === 0) {
        <div class="empty">
          <i class="pi pi-chart-bar" aria-hidden="true"></i>
          <h3>No Comparative Statements yet</h3>
          <p>Generate a CS from two or more supplier quotations to compare prices and award the bid.</p>
          <button type="button" class="btn-primary" (click)="openCreate()">Generate First CS</button>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="cs-table">
            <thead>
              <tr>
                <th>CS Number</th>
                <th>Title</th>
                <th>Status</th>
                <th>Winner</th>
                <th>Created</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (s of statements(); track s.id) {
                <tr>
                  <td class="strong">{{ s.csNumber }}</td>
                  <td>{{ s.title }}</td>
                  <td><span class="pill" [class]="'pill-' + (s.status || '').toLowerCase()">{{ s.status }}</span></td>
                  <td>{{ s.winnerSupplierName || '—' }}</td>
                  <td class="muted">{{ s.createdAt | date: 'dd-MMM-yyyy' }}</td>
                  <td><button type="button" class="btn-ghost" (click)="open(s.id)">View</button></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <!-- Details -->
      @if (selected(); as s) {
        <div class="modal-backdrop" (click)="selected.set(null)">
          <div class="modal" (click)="$event.stopPropagation()">
            <div class="modal-head">
              <div>
                <h2>{{ s.csNumber }} — {{ s.title }}</h2>
                <p class="muted">Status: {{ s.status }} · Winner: {{ s.winnerSupplierName || '—' }}</p>
              </div>
              <button type="button" class="btn-ghost" (click)="selected.set(null)"><i class="pi pi-times" aria-hidden="true"></i></button>
            </div>

            @if (s.lineItemMatrix; as m) {
              @if (m.summary; as sm) {
                <p class="muted">Items compared: {{ sm.totalItems }} · Cherry-pick total: {{ tenantSettings.currencySymbol() }} {{ sm.cherryPickTotal | number: '1.2-2' }} · Savings vs highest: {{ tenantSettings.currencySymbol() }} {{ sm.potentialSavingsVsHighest | number: '1.2-2' }}</p>
              }
              <div class="table-wrap mt">
                <table class="cs-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Qty</th>
                      <th class="num">Lowest</th>
                      <th class="num">Highest</th>
                      <th class="num">Variance %</th>
                      <th class="num">Savings</th>
                      <th>Best Supplier</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of m.rows; track r.key) {
                      <tr>
                        <td class="strong">{{ r.productName || r.description }}</td>
                        <td>{{ r.quantity }}</td>
                        <td class="num">{{ r.lowestUnitPrice | number: '1.2-2' }}</td>
                        <td class="num">{{ r.highestUnitPrice | number: '1.2-2' }}</td>
                        <td class="num">{{ r.variancePercent | number: '1.1-1' }}%</td>
                        <td class="num">{{ r.potentialSavings | number: '1.2-2' }}</td>
                        <td>{{ r.lowestSupplierName }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              @if (m.summary?.singleSupplierTotals; as totals) {
                <h3 class="mt">Supplier totals</h3>
                <ul class="totals">
                  @for (e of totals | keyvalue; track e.key) {
                    <li><span>{{ e.value.supplierName }}</span><strong>{{ tenantSettings.currencySymbol() }} {{ e.value.total | number: '1.2-2' }}</strong></li>
                  }
                </ul>
              }
            } @else {
              <p class="muted">No line-item matrix computed for this CS.</p>
            }
          </div>
        </div>
      }

      <!-- Create -->
      @if (createOpen()) {
        <div class="modal-backdrop" (click)="createOpen.set(false)">
          <div class="modal" (click)="$event.stopPropagation()">
            <div class="modal-head">
              <div><h2>Generate Comparative Statement</h2></div>
              <button type="button" class="btn-ghost" (click)="createOpen.set(false)"><i class="pi pi-times" aria-hidden="true"></i></button>
            </div>

            @if (quotationsLoading()) {
              <div class="state"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Loading quotations…</div>
            } @else {
              <label class="field">
                <span>CS Title</span>
                <input type="text" [ngModel]="csTitle()" (ngModelChange)="csTitle.set($event)" placeholder="e.g. Q4 raw material comparison" />
              </label>
              <p class="muted">Select two or more quotations to compare:</p>
              <div class="quot-list">
                @for (q of quotations(); track q.id) {
                  <label class="quot-row">
                    <input type="checkbox" [checked]="selectedQuoteIds().includes(q.id)" (change)="toggleQuote(q.id)" />
                    <span class="strong">{{ q.quotationNumber }}</span>
                    <span>{{ q.supplierName }}</span>
                    <span class="muted">{{ tenantSettings.currencySymbol() }} {{ q.totalAmount | number: '1.2-2' }}</span>
                  </label>
                } @empty {
                  <p class="muted">No quotations available. Create quotations first.</p>
                }
              </div>
              <div class="modal-actions">
                <button type="button" class="btn-ghost" (click)="createOpen.set(false)">Cancel</button>
                <button type="button" class="btn-primary" [disabled]="selectedQuoteIds().length < 2 || creating()" (click)="createCs()">
                  <i class="pi" [class.pi-spin]="creating()" [class.pi-spinner]="creating()" [class.pi-check]="!creating()" aria-hidden="true"></i>
                  {{ creating() ? 'Generating…' : 'Generate CS' }}
                </button>
              </div>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .cs-page { padding: 20px; background: var(--bg-light); min-height: 100%; }
    .cs-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
    .cs-title { font-size: 1.375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
    .cs-subtitle { margin-top: 4px; font-size: 0.8125rem; color: var(--text-secondary); }
    .btn-primary { display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; background: var(--primary); color: #fff; border: 0; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-ghost { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; background: transparent; border: 1px solid var(--border); border-radius: 6px; cursor: pointer; color: #334155; }
    .state, .empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 0; text-align: center; color: var(--text-secondary); }
    .empty h3 { margin: 0; color: var(--text-primary); }
    .alert-error { padding: 10px 14px; background: #fef2f2; border: 1px solid #fecaca; color: #dc2626; border-radius: 8px; margin-bottom: 16px; }
    .table-wrap { background: #fff; border: 1px solid var(--border); border-radius: 12px; overflow-x: auto; }
    .cs-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    .cs-table th { background: #f8fafc; text-align: left; padding: 10px 16px; font-size: 0.75rem; font-weight: 700; color: #475569; white-space: nowrap; }
    .cs-table td { padding: 10px 16px; border-top: 1px solid #f1f5f9; }
    .cs-table .num { text-align: right; }
    .strong { font-weight: 700; color: var(--text-primary); }
    .muted { color: var(--text-secondary); }
    .mt { margin-top: 16px; }
    .pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 0.7rem; font-weight: 700; }
    .pill-approved, .pill-awarded { background: #ecfdf5; color: #059669; }
    .pill-draft { background: #f1f5f9; color: #475569; }
    .pill-pending { background: #fffbeb; color: #b45309; }
    .totals { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .totals li { display: flex; justify-content: space-between; background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; }
    .modal-backdrop { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(15, 23, 42, 0.5); padding: 16px; }
    .modal { width: min(760px, 100%); max-height: 90vh; overflow: auto; background: #fff; border-radius: 14px; padding: 20px; }
    .modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .modal-head h2 { margin: 0; font-size: 1.125rem; color: var(--text-primary); }
    .field { display: block; margin-bottom: 12px; }
    .field span { display: block; font-size: 0.75rem; font-weight: 600; color: #334155; margin-bottom: 4px; }
    .field input { width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; }
    .quot-list { display: flex; flex-direction: column; gap: 6px; max-height: 300px; overflow: auto; margin-bottom: 12px; }
    .quot-row { display: flex; align-items: center; gap: 10px; border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; cursor: pointer; }
    .quot-row input { flex-shrink: 0; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
  `,
})
export class ComparativeStatementComponent implements OnInit {
  private api = inject(ProcurementQuotationsService);
  tenantSettings = inject(TenantSettingsService);

  readonly statements = signal<ComparativeStatement[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly selected = signal<ComparativeStatement | null>(null);
  readonly createOpen = signal(false);

  readonly quotations = signal<SupplierQuotation[]>([]);
  readonly quotationsLoading = signal(false);
  readonly selectedQuoteIds = signal<string[]>([]);
  readonly csTitle = signal('');
  readonly creating = signal(false);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getComparativeStatements().subscribe({
      next: (list) => { this.statements.set(list ?? []); this.loading.set(false); },
      error: (err) => { this.error.set((err as Error)?.message || 'Failed to load comparative statements'); this.loading.set(false); }
    });
  }

  open(id: string): void {
    const existing = this.statements().find(s => s.id === id);
    if (existing) { this.selected.set(existing); return; }
    this.api.getComparativeStatement(id).subscribe({
      next: (s) => this.selected.set(s),
      error: () => this.selected.set(null)
    });
  }

  openCreate(): void {
    this.selectedQuoteIds.set([]);
    this.csTitle.set('');
    this.createOpen.set(true);
    this.quotationsLoading.set(true);
    this.api.getQuotations().subscribe({
      next: (list) => { this.quotations.set(list ?? []); this.quotationsLoading.set(false); },
      error: () => this.quotationsLoading.set(false)
    });
  }

  toggleQuote(id: string): void {
    this.selectedQuoteIds.update(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);
  }

  createCs(): void {
    if (this.selectedQuoteIds().length < 2) return;
    this.creating.set(true);
    this.api.createComparativeStatement({
      title: this.csTitle().trim() || 'Comparative Statement',
      status: 'DRAFT',
      quotationIds: this.selectedQuoteIds(),
      items: [],
      remarks: ''
    }).subscribe({
      next: () => { this.creating.set(false); this.createOpen.set(false); this.load(); },
      error: (err) => { this.creating.set(false); this.error.set((err as Error)?.message || 'Failed to generate CS'); }
    });
  }
}
