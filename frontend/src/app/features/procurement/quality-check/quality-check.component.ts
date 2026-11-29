import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ProcurementService,
  QualityCheckRecord,
  GoodsReceivedNote,
} from '../../../core/services/procurement.service';

interface QcLine {
  description: string;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  exchangedQuantity: number;
  defectReason?: string;
}

@Component({
  selector: 'app-quality-check',
  imports: [DatePipe, FormsModule],
  template: `
    <div class="qc-page">
      <header class="qc-header">
        <div>
          <h1 class="qc-title">Quality Check (QC)</h1>
          <p class="qc-subtitle">Inspection of goods received against GRN</p>
        </div>
        <button type="button" class="btn-primary" (click)="openCreate()">
          <i class="pi pi-plus" aria-hidden="true"></i> New QC Check
        </button>
      </header>

      @if (error()) {
        <div class="alert-error"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>{{ error() }}</div>
      }

      @if (loading()) {
        <div class="state"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Loading quality checks…</div>
      } @else if (records().length === 0) {
        <div class="empty">
          <i class="pi pi-check-circle" aria-hidden="true"></i>
          <h3>No Quality Checks yet</h3>
          <p>Record QC inspection for a received GRN.</p>
          <button type="button" class="btn-primary" (click)="openCreate()">New QC Check</button>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="qc-table">
            <thead>
              <tr>
                <th>QC Number</th>
                <th>GRN</th>
                <th>Inspector</th>
                <th>Status</th>
                <th>Accepted / Received</th>
                <th>Date</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (r of records(); track r.id) {
                <tr>
                  <td class="strong">{{ r.qcNumber }}</td>
                  <td>{{ r.grnNumber || r.grnId }}</td>
                  <td>{{ r.inspectorName || '—' }}</td>
                  <td><span class="pill" [class]="'pill-' + (r.overallStatus || '').toLowerCase().replace('_','-')">{{ r.overallStatus }}</span></td>
                  <td>{{ r.totalAccepted }} / {{ r.totalReceived }}</td>
                  <td class="muted">{{ r.checkDate | date: 'dd-MMM-yyyy' }}</td>
                  <td><button type="button" class="btn-ghost" (click)="selected.set(r)">View</button></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (selected(); as r) {
        <div class="modal-backdrop" (click)="selected.set(null)">
          <div class="modal" (click)="$event.stopPropagation()">
            <div class="modal-head">
              <div>
                <h2>{{ r.qcNumber }} — {{ r.grnNumber || r.grnId }}</h2>
                <p class="muted">Inspector: {{ r.inspectorName || '—' }} · Status: {{ r.overallStatus }}</p>
              </div>
              <button type="button" class="btn-ghost" (click)="selected.set(null)"><i class="pi pi-times" aria-hidden="true"></i></button>
            </div>
            <div class="table-wrap">
              <table class="qc-table">
                <thead><tr><th>Item</th><th class="num">Received</th><th class="num">Accepted</th><th class="num">Rejected</th><th class="num">Exchanged</th><th>Reason</th></tr></thead>
                <tbody>
                  @for (i of r.items; track i.id) {
                    <tr>
                      <td class="strong">{{ i.description }}</td>
                      <td class="num">{{ i.receivedQuantity }}</td>
                      <td class="num">{{ i.acceptedQuantity }}</td>
                      <td class="num">{{ i.rejectedQuantity }}</td>
                      <td class="num">{{ i.exchangedQuantity }}</td>
                      <td>{{ i.defectReason || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }

      @if (createOpen()) {
        <div class="modal-backdrop" (click)="createOpen.set(false)">
          <div class="modal" (click)="$event.stopPropagation()">
            <div class="modal-head">
              <div><h2>Record Quality Check</h2></div>
              <button type="button" class="btn-ghost" (click)="createOpen.set(false)"><i class="pi pi-times" aria-hidden="true"></i></button>
            </div>

            @if (grnsLoading()) {
              <div class="state"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Loading GRNs…</div>
            } @else {
              <label class="field">
                <span>Goods Received Note (GRN)</span>
                <select [ngModel]="selectedGrnId()" (ngModelChange)="onGrnChange($event)">
                  <option value="">-- Select GRN --</option>
                  @for (g of grns(); track g.id) {
                    <option [value]="g.id">{{ g.grnNumber }} — {{ g.supplierName }}</option>
                  }
                </select>
              </label>
              <label class="field">
                <span>Inspector Name</span>
                <input type="text" [ngModel]="inspector()" (ngModelChange)="inspector.set($event)" placeholder="e.g. Warehouse QC team" />
              </label>

              @if (lines().length) {
                <div class="table-wrap">
                  <table class="qc-table">
                    <thead><tr><th>Item</th><th class="num">Received</th><th class="num">Accepted</th></tr></thead>
                    <tbody>
                      @for (l of lines(); track $index) {
                        <tr>
                          <td class="strong">{{ l.description }}</td>
                          <td class="num">{{ l.receivedQuantity }}</td>
                          <td class="num"><input type="number" [min]="0" [max]="l.receivedQuantity" class="qty" [ngModel]="l.acceptedQuantity" (ngModelChange)="l.acceptedQuantity = $event; l.rejectedQuantity = l.receivedQuantity - $event" /></td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }

              <div class="modal-actions mt">
                <button type="button" class="btn-ghost" (click)="createOpen.set(false)">Cancel</button>
                <button type="button" class="btn-primary" [disabled]="!selectedGrnId() || submitting()" (click)="submit()">
                  <i class="pi" [class.pi-spin]="submitting()" [class.pi-spinner]="submitting()" [class.pi-check]="!submitting()" aria-hidden="true"></i>
                  {{ submitting() ? 'Saving…' : 'Save QC' }}
                </button>
              </div>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .qc-page { padding: 20px; background: var(--bg-light); min-height: 100%; }
    .qc-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
    .qc-title { font-size: 1.375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
    .qc-subtitle { margin-top: 4px; font-size: 0.8125rem; color: var(--text-secondary); }
    .btn-primary { display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; background: var(--primary); color: #fff; border: 0; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-ghost { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; background: transparent; border: 1px solid var(--border); border-radius: 6px; cursor: pointer; color: #334155; }
    .state, .empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 0; text-align: center; color: var(--text-secondary); }
    .empty h3 { margin: 0; color: var(--text-primary); }
    .alert-error { padding: 10px 14px; background: #fef2f2; border: 1px solid #fecaca; color: #dc2626; border-radius: 8px; margin-bottom: 16px; }
    .table-wrap { background: #fff; border: 1px solid var(--border); border-radius: 12px; overflow-x: auto; }
    .qc-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    .qc-table th { background: #f8fafc; text-align: left; padding: 10px 16px; font-size: 0.75rem; font-weight: 700; color: #475569; white-space: nowrap; }
    .qc-table td { padding: 10px 16px; border-top: 1px solid #f1f5f9; }
    .qc-table .num { text-align: right; }
    .strong { font-weight: 700; color: var(--text-primary); }
    .muted { color: var(--text-secondary); }
    .mt { margin-top: 16px; }
    .pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 0.7rem; font-weight: 700; }
    .pill-passed { background: #ecfdf5; color: #059669; }
    .pill-partial-passed { background: #fffbeb; color: #b45309; }
    .pill-failed { background: #fef2f2; color: #dc2626; }
    .modal-backdrop { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(15, 23, 42, 0.5); padding: 16px; }
    .modal { width: min(760px, 100%); max-height: 90vh; overflow: auto; background: #fff; border-radius: 14px; padding: 20px; }
    .modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .modal-head h2 { margin: 0; font-size: 1.125rem; color: var(--text-primary); }
    .field { display: block; margin-bottom: 12px; }
    .field span { display: block; font-size: 0.75rem; font-weight: 600; color: #334155; margin-bottom: 4px; }
    .field input, .field select { width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; }
    .qty { width: 80px; padding: 4px 6px; border: 1px solid var(--border); border-radius: 6px; text-align: right; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
  `,
})
export class QualityCheckComponent implements OnInit {
  private api = inject(ProcurementService);

  readonly records = signal<QualityCheckRecord[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly selected = signal<QualityCheckRecord | null>(null);
  readonly createOpen = signal(false);

  readonly grns = signal<GoodsReceivedNote[]>([]);
  readonly grnsLoading = signal(false);
  readonly selectedGrnId = signal('');
  readonly inspector = signal('');
  readonly lines = signal<QcLine[]>([]);
  readonly submitting = signal(false);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getQualityChecks().subscribe({
      next: (list) => { this.records.set(list ?? []); this.loading.set(false); },
      error: (err) => { this.error.set((err as Error)?.message || 'Failed to load quality checks'); this.loading.set(false); }
    });
  }

  openCreate(): void {
    this.selectedGrnId.set('');
    this.inspector.set('');
    this.lines.set([]);
    this.createOpen.set(true);
    this.grnsLoading.set(true);
    this.api.getGoodsReceivedNotes().subscribe({
      next: (list) => { this.grns.set(list ?? []); this.grnsLoading.set(false); },
      error: () => this.grnsLoading.set(false)
    });
  }

  onGrnChange(id: string): void {
    this.selectedGrnId.set(id);
    const grn = this.grns().find(g => g.id === id);
    if (grn) {
      this.lines.set(grn.items.map(i => ({
        description: i.description,
        receivedQuantity: i.receivedQuantity,
        acceptedQuantity: i.receivedQuantity,
        rejectedQuantity: 0,
        exchangedQuantity: 0
      })));
    } else {
      this.lines.set([]);
    }
  }

  submit(): void {
    const grn = this.grns().find(g => g.id === this.selectedGrnId());
    if (!grn) return;
    const items = this.lines();

    this.submitting.set(true);
    this.api.createQualityCheck({
      grnId: grn.id,
      grnNumber: grn.grnNumber,
      inspectorName: this.inspector().trim(),
      checkDate: new Date().toISOString(),
      remarks: '',
      items: items.map(i => ({
        description: i.description,
        receivedQuantity: i.receivedQuantity,
        acceptedQuantity: i.acceptedQuantity,
        rejectedQuantity: i.rejectedQuantity,
        exchangedQuantity: i.exchangedQuantity,
        defectReason: i.defectReason
      }))
    }).subscribe({
      next: () => { this.submitting.set(false); this.createOpen.set(false); this.load(); },
      error: (err) => { this.submitting.set(false); this.error.set((err as Error)?.message || 'Failed to save QC'); }
    });
  }
}
