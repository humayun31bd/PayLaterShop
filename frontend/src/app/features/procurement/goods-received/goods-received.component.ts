import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ProcurementService, GoodsReceivedNote } from '../../../core/services/procurement.service';
import { ReceiveGoodsDialogComponent } from '../goods-received/receive-goods-dialog.component';

@Component({
  selector: 'app-goods-received',
  imports: [DatePipe, DecimalPipe, ReceiveGoodsDialogComponent],
  template: `
    <div class="grn-page">
      <header class="grn-header">
        <div>
          <h1 class="grn-title">Goods Received Notes (GRN)</h1>
          <p class="grn-subtitle">Receiving &amp; inspection of goods into stock</p>
        </div>
        <button type="button" class="btn-primary" (click)="createOpen.set(true)">
          <i class="pi pi-plus" aria-hidden="true"></i> Receive Goods
        </button>
      </header>

      @if (error()) {
        <div class="alert-error"><i class="pi pi-exclamation-circle" aria-hidden="true"></i>{{ error() }}</div>
      }

      @if (loading()) {
        <div class="state"><i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Loading GRNs…</div>
      } @else if (grns().length === 0) {
        <div class="empty">
          <i class="pi pi-inbox" aria-hidden="true"></i>
          <h3>No Goods Received Notes yet</h3>
          <p>Record goods received against a purchase order or as a direct receipt.</p>
          <button type="button" class="btn-primary" (click)="createOpen.set(true)">Receive Goods</button>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="grn-table">
            <thead>
              <tr>
                <th>GRN Number</th>
                <th>Supplier</th>
                <th>PO Ref</th>
                <th>Received</th>
                <th>Status</th>
                <th>Items</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (g of grns(); track g.id) {
                <tr>
                  <td class="strong">{{ g.grnNumber }}</td>
                  <td>{{ g.supplierName }}</td>
                  <td class="muted">{{ g.poNumber || '—' }}</td>
                  <td>{{ g.receivedDate | date: 'dd-MMM-yyyy' }}</td>
                  <td><span class="pill">{{ g.status }}</span></td>
                  <td>{{ g.items?.length || 0 }}</td>
                  <td><button type="button" class="btn-ghost" (click)="selected.set(g)">View</button></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (selected(); as g) {
        <div class="modal-backdrop" (click)="selected.set(null)">
          <div class="modal" (click)="$event.stopPropagation()">
            <div class="modal-head">
              <div>
                <h2>{{ g.grnNumber }}</h2>
                <p class="muted">{{ g.supplierName }} · {{ g.receivedDate | date: 'dd-MMM-yyyy' }} · Status: {{ g.status }}</p>
              </div>
              <button type="button" class="btn-ghost" (click)="selected.set(null)"><i class="pi pi-times" aria-hidden="true"></i></button>
            </div>
            <div class="table-wrap">
              <table class="grn-table">
                <thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">Received</th><th class="num">Unit Price</th><th class="num">Value</th></tr></thead>
                <tbody>
                  @for (i of g.items; track i.id) {
                    <tr>
                      <td class="strong">{{ i.description }}</td>
                      <td class="num">{{ i.orderedQuantity }}</td>
                      <td class="num">{{ i.receivedQuantity }}</td>
                      <td class="num">{{ i.unitPrice | number: '1.2-2' }}</td>
                      <td class="num">{{ i.receivedQuantity * i.unitPrice | number: '1.2-2' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }
    </div>

    <app-receive-goods-dialog [(visible)]="createOpen" (created)="onCreated()" />
  `,
  styles: `
    .grn-page { padding: 20px; background: var(--bg-light); min-height: 100%; }
    .grn-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
    .grn-title { font-size: 1.375rem; font-weight: 700; color: var(--text-primary); margin: 0; }
    .grn-subtitle { margin-top: 4px; font-size: 0.8125rem; color: var(--text-secondary); }
    .btn-primary { display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; background: var(--primary); color: #fff; border: 0; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .btn-ghost { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; background: transparent; border: 1px solid var(--border); border-radius: 6px; cursor: pointer; color: #334155; }
    .state, .empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 0; text-align: center; color: var(--text-secondary); }
    .empty h3 { margin: 0; color: var(--text-primary); }
    .alert-error { padding: 10px 14px; background: #fef2f2; border: 1px solid #fecaca; color: #dc2626; border-radius: 8px; margin-bottom: 16px; }
    .table-wrap { background: #fff; border: 1px solid var(--border); border-radius: 12px; overflow-x: auto; }
    .grn-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    .grn-table th { background: #f8fafc; text-align: left; padding: 10px 16px; font-size: 0.75rem; font-weight: 700; color: #475569; white-space: nowrap; }
    .grn-table td { padding: 10px 16px; border-top: 1px solid #f1f5f9; }
    .grn-table .num { text-align: right; }
    .strong { font-weight: 700; color: var(--text-primary); }
    .muted { color: var(--text-secondary); }
    .pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 0.7rem; font-weight: 700; background: #f1f5f9; color: #475569; }
    .modal-backdrop { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(15, 23, 42, 0.5); padding: 16px; }
    .modal { width: min(760px, 100%); max-height: 90vh; overflow: auto; background: #fff; border-radius: 14px; padding: 20px; }
    .modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .modal-head h2 { margin: 0; font-size: 1.125rem; color: var(--text-primary); }
  `,
})
export class GoodsReceivedComponent implements OnInit {
  private api = inject(ProcurementService);

  readonly grns = signal<GoodsReceivedNote[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly selected = signal<GoodsReceivedNote | null>(null);
  readonly createOpen = signal(false);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getGoodsReceivedNotes().subscribe({
      next: (list) => { this.grns.set(list ?? []); this.loading.set(false); },
      error: (err) => { this.error.set((err as Error)?.message || 'Failed to load GRNs'); this.loading.set(false); }
    });
  }

  onCreated(): void {
    this.createOpen.set(false);
    this.load();
  }
}
