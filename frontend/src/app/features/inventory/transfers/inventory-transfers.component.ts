import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  AdjustmentType, InventoryAdjustment, InventoryOpsService, InventoryTransfer, OpsProduct
} from '../../../core/services/inventory-ops.service';

export const ADJUSTMENT_REASONS: Array<{ value: string; label: string }> = [
  { value: 'AUDIT_CORRECTION', label: 'Audit Correction' },
  { value: 'DAMAGED', label: 'Damaged Goods' },
  { value: 'EXPIRED', label: 'Expired Goods' },
  { value: 'THEFT', label: 'Shrinkage / Theft' },
  { value: 'OTHER', label: 'Other' }
];

@Component({
  selector: 'app-inventory-transfers',
  imports: [FormsModule, RouterLink],
  template: `
<div class="p-6 space-y-5">
  @if (toast(); as t) {
    <div role="status" class="fixed top-4 right-4 z-50 rounded-lg px-4 py-2 text-white shadow-lg"
         [class.bg-green-700]="t.type === 'success'" [class.bg-red-700]="t.type === 'error'">{{ t.text }}</div>
  }
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <div class="h-11 w-11 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center"><i class="pi pi-arrow-right-arrow-left" aria-hidden="true"></i></div>
      <div>
        <div class="flex items-center gap-2 text-sm">
          <a routerLink="/inventory" class="text-slate-500 hover:underline">Inventory</a><span class="text-slate-400">/</span>
          <h1 class="text-xl font-bold text-slate-800">Inventory Transfers & Adjustments</h1>
        </div>
        <p class="text-xs text-slate-500">تحويلات وتعديلات المخزون</p>
      </div>
    </div>
    <button type="button" class="rounded-lg border px-3 py-2 text-sm hover:bg-slate-50" (click)="loadAll()" aria-label="Refresh"><i class="pi pi-refresh" aria-hidden="true"></i></button>
  </header>

  <div class="flex gap-2 border-b" role="tablist">
    <button type="button" role="tab" class="-mb-px border-b-2 px-4 py-2 text-sm font-semibold" [attr.aria-selected]="tab() === 'transfers'"
            [class]="tab() === 'transfers' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500'" (click)="tab.set('transfers')">
      <i class="pi pi-arrow-right-arrow-left" aria-hidden="true"></i> Multi-Location Transfers</button>
    <button type="button" role="tab" class="-mb-px border-b-2 px-4 py-2 text-sm font-semibold" [attr.aria-selected]="tab() === 'adjustments'"
            [class]="tab() === 'adjustments' ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500'" (click)="tab.set('adjustments')">
      <i class="pi pi-sliders-v" aria-hidden="true"></i> Manager Stock Adjustments</button>
  </div>

  <div class="flex gap-3">
    <label class="sr-only" for="trf-search">Search</label>
    <input id="trf-search" class="flex-1 rounded-lg border px-4 py-2" [ngModel]="search()" (ngModelChange)="search.set($event)"
           [placeholder]="tab() === 'transfers' ? 'Search transfer #, source, or destination...' : 'Search adjustment #, warehouse, or reason...'" />
    @if (tab() === 'transfers') {
      <button type="button" class="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white" (click)="newTransfer()"><i class="pi pi-plus" aria-hidden="true"></i> New Transfer</button>
    } @else {
      <button type="button" class="rounded-lg bg-purple-600 px-4 py-2 font-semibold text-white" (click)="openAdjustment()"><i class="pi pi-wrench" aria-hidden="true"></i> New Adjustment</button>
    }
  </div>

  @if (tab() === 'transfers') {
    @if (loadingTransfers()) {
      <div class="py-16 text-center text-slate-500">Loading transfers...</div>
    } @else if (transfersError()) {
      <div class="rounded-lg bg-red-50 p-4 text-red-700">{{ transfersError() }}</div>
    } @else if (filteredTransfers().length === 0) {
      <div class="py-16 text-center">
        <i class="pi pi-arrow-right-arrow-left text-5xl text-slate-300" aria-hidden="true"></i>
        <p class="mt-3 font-bold">No stock transfers found.</p>
        <button type="button" class="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-white" (click)="newTransfer()">Create First Transfer</button>
      </div>
    } @else {
      <div class="space-y-3">
        @for (t of filteredTransfers(); track t.id) {
          <button type="button" class="block w-full rounded-xl border bg-white p-4 text-left hover:shadow" (click)="selected.set(t)">
            <div class="flex items-center gap-3">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-blue-600"><i class="pi pi-directions" aria-hidden="true"></i></span>
              <span class="font-bold">{{ t.transferNumber }}</span>
              <span class="rounded-full px-2 py-0.5 text-[11px] font-bold" [class]="statusClass(t.status)">{{ statusLabel(t.status) }}</span>
              <span class="ml-auto text-xs text-slate-500">{{ day(t.transferDate) }}</span>
            </div>
            <div class="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm font-semibold">
              <i class="pi pi-shop text-blue-700" aria-hidden="true"></i> {{ t.fromWarehouseName }}
              <i class="pi pi-arrow-right text-slate-400" aria-hidden="true"></i>
              <i class="pi pi-warehouse text-teal-700" aria-hidden="true"></i> {{ t.toWarehouseName }}
            </div>
            @if (t.remarks) { <p class="mt-2 text-xs text-slate-600">{{ t.remarks }}</p> }
            @if (t.items.length) { <p class="mt-2 text-xs text-slate-500">Transferred Items: {{ itemsSummary(t) }}</p> }
          </button>
        }
      </div>
    }
  } @else {
    @if (loadingAdjustments()) {
      <div class="py-16 text-center text-slate-500">Loading adjustments...</div>
    } @else if (adjustmentsError()) {
      <div class="rounded-lg bg-red-50 p-4 text-red-700">{{ adjustmentsError() }}</div>
    } @else if (filteredAdjustments().length === 0) {
      <div class="py-16 text-center text-slate-500">No stock adjustments found.</div>
    } @else {
      <div class="space-y-3">
        @for (a of filteredAdjustments(); track a.id) {
          <div class="rounded-xl border bg-white p-4 shadow-sm">
            <div class="flex items-center gap-3">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-purple-50 text-purple-600"><i class="pi pi-pencil" aria-hidden="true"></i></span>
              <span class="font-bold">{{ a.adjustmentNumber }}</span>
              <span class="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">Reason: {{ a.reason }}</span>
            </div>
            <p class="mt-2 text-sm">Location: {{ a.warehouseName }} | Manager: {{ a.adjustedBy }} | Date: {{ day(a.adjustmentDate) }}</p>
            @if (a.items.length) {
              <p class="mt-1 text-xs text-slate-500">Adjusted Items: {{ adjustmentSummary(a) }}</p>
            }
          </div>
        }
      </div>
    }
  }

  @if (selected(); as t) {
    <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="trf-dlg-title">
      <div class="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl">
        <div class="flex items-center gap-2">
          <i class="pi pi-directions text-blue-600" aria-hidden="true"></i>
          <h2 id="trf-dlg-title" class="flex-1 font-bold">Transfer Details: {{ t.transferNumber }}</h2>
          <span class="rounded-full px-2 py-0.5 text-[11px] font-bold" [class]="statusClass(t.status)">{{ statusLabel(t.status) }}</span>
        </div>
        <div class="mt-4 flex items-center rounded-lg bg-slate-50 p-3">
          <div class="flex-1"><div class="text-[11px] text-slate-500">Origin (From)</div><div class="font-bold">{{ t.fromWarehouseName }}</div></div>
          <i class="pi pi-arrow-right text-slate-400" aria-hidden="true"></i>
          <div class="flex-1 text-right"><div class="text-[11px] text-slate-500">Destination (To)</div><div class="font-bold">{{ t.toWarehouseName }}</div></div>
        </div>
        <p class="mt-3 text-sm">Date: {{ day(t.transferDate) }}</p>
        @if (t.remarks) { <p class="text-sm">Remarks: {{ t.remarks }}</p> }
        <hr class="my-4" />
        <h3 class="mb-2 font-bold">Items Included in Transfer:</h3>
        <div class="max-h-64 space-y-1.5 overflow-auto">
          @for (i of t.items; track $index) {
            <div class="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <i class="pi pi-box" aria-hidden="true"></i><span class="flex-1 font-semibold">{{ i.productName }}</span><span class="font-bold">{{ i.quantity }} units</span>
            </div>
          } @empty { <p class="text-sm text-slate-500">No line items recorded.</p> }
        </div>
        <div class="mt-6 flex justify-end gap-2">
          @if (t.status !== 'COMPLETED') {
            <button type="button" class="rounded-lg bg-green-600 px-4 py-2 font-semibold text-white disabled:opacity-50" [disabled]="busy()" (click)="markCompleted(t)">
              <i class="pi pi-check-circle" aria-hidden="true"></i> Mark as Completed / Received</button>
          }
          <button type="button" class="rounded-lg px-4 py-2 text-slate-600" (click)="selected.set(null)">Close</button>
        </div>
      </div>
    </div>
  }

  @if (adjOpen()) {
    <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="adj-dlg-title">
      <div class="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="adj-dlg-title" class="text-lg font-bold">Record Manager Stock Adjustment</h2>
        <label class="block text-sm">Warehouse / Location *
          <input class="mt-1 w-full rounded-lg border px-3 py-2" list="adj-locs" [ngModel]="adjWarehouse()" (ngModelChange)="adjWarehouse.set($event)" /></label>
        <datalist id="adj-locs">@for (w of warehouseNames(); track w) { <option [value]="w"></option> }</datalist>
        <label class="block text-sm">Adjustment Reason
          <select class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="adjReason()" (ngModelChange)="adjReason.set($event)">
            @for (r of reasons; track r.value) { <option [value]="r.value">{{ r.label }}</option> }
          </select></label>
        <label class="block text-sm">Adjustment Type
          <select class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="adjType()" (ngModelChange)="adjType.set($event)">
            <option value="SUBTRACT">Subtract / Reduce Stock (-)</option>
            <option value="ADD">Add / Increase Stock (+)</option>
          </select></label>
        <div class="flex gap-2">
          <label class="flex-1 text-sm">Product Name / SKU *
            <input class="mt-1 w-full rounded-lg border px-3 py-2" list="adj-products" [ngModel]="adjProduct()" (ngModelChange)="adjProduct.set($event)" /></label>
          <datalist id="adj-products">@for (p of products(); track p.id) { <option [value]="p.name">{{ p.sku || '' }}</option> }</datalist>
          <label class="w-24 text-sm">Qty
            <input type="number" min="0" class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="adjQty()" (ngModelChange)="adjQty.set($event)" /></label>
        </div>
        <label class="block text-sm">Manager Approval Notes
          <input class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="adjRemarks()" (ngModelChange)="adjRemarks.set($event)" /></label>
        <div class="flex justify-end gap-2 pt-3">
          <button type="button" class="rounded-lg px-4 py-2 text-slate-600" (click)="adjOpen.set(false)">Cancel</button>
          <button type="button" class="rounded-lg bg-purple-600 px-4 py-2 font-semibold text-white disabled:opacity-50" [disabled]="busy()" (click)="saveAdjustment()">Save Adjustment</button>
        </div>
      </div>
    </div>
  }
</div>
  `
})
export class InventoryTransfersComponent implements OnInit {
  private api = inject(InventoryOpsService);
  private router = inject(Router);

  readonly reasons = ADJUSTMENT_REASONS;

  tab = signal<'transfers' | 'adjustments'>('transfers');
  search = signal('');
  transfers = signal<InventoryTransfer[]>([]);
  adjustments = signal<InventoryAdjustment[]>([]);
  products = signal<OpsProduct[]>([]);
  warehouseNames = signal<string[]>([]);
  loadingTransfers = signal(false);
  loadingAdjustments = signal(false);
  transfersError = signal<string | null>(null);
  adjustmentsError = signal<string | null>(null);
  selected = signal<InventoryTransfer | null>(null);
  busy = signal(false);
  toast = signal<{ text: string; type: 'success' | 'error' } | null>(null);

  adjOpen = signal(false);
  adjWarehouse = signal('Main Warehouse');
  adjReason = signal('AUDIT_CORRECTION');
  adjType = signal<AdjustmentType>('SUBTRACT');
  adjProduct = signal('');
  adjQty = signal<number>(2);
  adjRemarks = signal('');

  filteredTransfers = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.transfers().filter(t => !q ||
      `${t.transferNumber} ${t.fromWarehouseName} ${t.toWarehouseName}`.toLowerCase().includes(q));
  });

  filteredAdjustments = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.adjustments().filter(a => !q ||
      `${a.adjustmentNumber} ${a.warehouseName} ${a.reason}`.toLowerCase().includes(q));
  });

  ngOnInit(): void {
    this.loadAll();
    this.api.getProducts().subscribe({ next: p => this.products.set(p), error: () => this.products.set([]) });
    this.api.getWarehouses().subscribe({ next: w => this.warehouseNames.set(w.map(x => x.name)), error: () => {} });
  }

  loadAll(): void {
    this.loadingTransfers.set(true);
    this.transfersError.set(null);
    this.api.getTransfers().subscribe({
      next: l => { this.transfers.set(l); this.loadingTransfers.set(false); },
      error: () => { this.transfersError.set('Error loading transfers'); this.loadingTransfers.set(false); }
    });
    this.loadingAdjustments.set(true);
    this.adjustmentsError.set(null);
    this.api.getAdjustments().subscribe({
      next: l => { this.adjustments.set(l); this.loadingAdjustments.set(false); },
      error: () => { this.adjustmentsError.set('Error loading adjustments'); this.loadingAdjustments.set(false); }
    });
  }

  newTransfer(): void { this.router.navigateByUrl('/inventory/transfer/create'); }

  statusLabel(s: string): string {
    switch ((s || '').toUpperCase()) {
      case 'COMPLETED': return 'Completed';
      case 'IN_TRANSIT': return 'In Transit';
      default: return 'Pending';
    }
  }

  statusClass(s: string): string {
    switch ((s || '').toUpperCase()) {
      case 'COMPLETED': return 'bg-green-100 text-green-800';
      case 'IN_TRANSIT': return 'bg-blue-100 text-blue-800';
      default: return 'bg-amber-100 text-amber-900';
    }
  }

  day(d: string | null | undefined): string { return d ? String(d).split('T')[0] : ''; }

  itemsSummary(t: InventoryTransfer): string {
    return t.items.map(i => `${i.productName} (${i.quantity})`).join(', ');
  }

  adjustmentSummary(a: InventoryAdjustment): string {
    return a.items.map(i => `${i.productName} (${i.adjustmentType === 'ADD' ? '+' : '-'}${i.quantity})`).join(', ');
  }

  markCompleted(t: InventoryTransfer): void {
    this.busy.set(true);
    this.api.updateTransferStatus(t.id, 'COMPLETED').subscribe({
      next: updated => {
        this.busy.set(false);
        this.transfers.update(l => l.map(x => (x.id === t.id ? (updated ?? { ...x, status: 'COMPLETED' }) : x)));
        this.selected.set(null);
        this.showToast('Transfer marked as completed!', 'success');
      },
      error: () => { this.busy.set(false); this.showToast('Failed to update transfer status', 'error'); }
    });
  }

  openAdjustment(): void {
    this.adjWarehouse.set('Main Warehouse');
    this.adjReason.set('AUDIT_CORRECTION');
    this.adjType.set('SUBTRACT');
    this.adjProduct.set('');
    this.adjQty.set(2);
    this.adjRemarks.set('');
    this.adjOpen.set(true);
  }

  saveAdjustment(): void {
    const warehouse = this.adjWarehouse().trim();
    if (!warehouse) { this.showToast('Warehouse / Location is required', 'error'); return; }
    const productName = this.adjProduct().trim() || 'Goods Stock';
    const match = this.products().find(p => p.name.toLowerCase() === productName.toLowerCase()
      || (p.sku ?? '').toLowerCase() === productName.toLowerCase());
    this.busy.set(true);
    this.api.createAdjustment({
      warehouseId: warehouse,
      warehouseName: warehouse,
      reason: this.adjReason(),
      adjustedBy: 'Manager',
      adjustmentDate: new Date().toISOString(),
      remarks: this.adjRemarks().trim(),
      items: [{ productId: match?.id ?? null, productName: match?.name ?? productName, adjustmentType: this.adjType(), quantity: Number(this.adjQty()) || 1 }]
    }).subscribe({
      next: adj => {
        this.busy.set(false);
        this.adjOpen.set(false);
        if (adj) this.adjustments.update(l => [adj, ...l]);
        this.showToast('Stock adjustment recorded successfully!', 'success');
      },
      error: () => { this.busy.set(false); this.showToast('Failed to record adjustment', 'error'); }
    });
  }

  private showToast(text: string, type: 'success' | 'error'): void {
    this.toast.set({ text, type });
    setTimeout(() => { if (this.toast()?.text === text) this.toast.set(null); }, 3500);
  }
}
