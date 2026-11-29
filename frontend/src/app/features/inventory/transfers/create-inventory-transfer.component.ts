import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, of, catchError } from 'rxjs';
import { InventoryOpsService, OpsLocation, OpsProduct, TransferStatus } from '../../../core/services/inventory-ops.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

interface LocationOption { id: string; name: string; type: 'WAREHOUSE' | 'BRANCH'; subtitle: string; }
interface LineItem { product: OpsProduct; quantity: number; unitPrice: number; }

const FALLBACK_LOCATIONS: LocationOption[] = [
  { id: 'WH-MAIN', name: 'Main Central Warehouse (Riyadh)', type: 'WAREHOUSE', subtitle: 'Primary Distribution Depot' },
  { id: 'WH-LOGISTICS', name: 'Jeddah Logistics Hub', type: 'WAREHOUSE', subtitle: 'Regional Transit Warehouse' },
  { id: 'BR-RETAIL-01', name: 'Main Retail Store #1', type: 'BRANCH', subtitle: 'Direct POS Counter' },
  { id: 'BR-RETAIL-02', name: 'Dammam Branch Outlet #2', type: 'BRANCH', subtitle: 'East Province Outlet' }
];

@Component({
  selector: 'app-create-inventory-transfer',
  imports: [FormsModule, RouterLink, DecimalPipe],
  template: `
<div class="p-6 space-y-5">
  @if (toast(); as t) {
    <div role="status" class="fixed top-4 right-4 z-50 rounded-lg px-4 py-2 text-white shadow-lg"
         [class.bg-green-700]="t.type === 'success'" [class.bg-red-700]="t.type === 'error'">{{ t.text }}</div>
  }
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <div class="h-11 w-11 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center"><i class="pi pi-truck" aria-hidden="true"></i></div>
      <div>
        <div class="flex items-center gap-2 text-sm">
          <a routerLink="/inventory/transfer" class="text-slate-500 hover:underline">Transfers</a><span class="text-slate-400">/</span>
          <h1 class="text-xl font-bold text-slate-800">New Stock Transfer</h1>
        </div>
        <p class="text-xs text-slate-500">إنشاء تحويل مخزون بين المستودعات والفروع</p>
      </div>
    </div>
    <div class="flex gap-2">
      <a routerLink="/inventory/transfer" class="rounded-lg border px-4 py-2 text-sm"><i class="pi pi-times" aria-hidden="true"></i> Cancel</a>
      <button type="button" class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" [disabled]="submitting()" (click)="submit()">
        <i class="pi" [class.pi-spinner]="submitting()" [class.pi-spin]="submitting()" [class.pi-check]="!submitting()" aria-hidden="true"></i>
        {{ submitting() ? 'Submitting...' : 'Confirm & Submit Transfer' }}</button>
    </div>
  </header>

  <!-- Route -->
  <section class="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
    <h2 class="mb-4 font-bold"><i class="pi pi-map" aria-hidden="true"></i> Transfer Route</h2>
    <div class="flex flex-col items-stretch gap-3 md:flex-row md:items-end">
      <label class="flex-1 text-sm">Source Location (From) *
        <select class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="sourceId()" (ngModelChange)="sourceId.set($event)">
          @for (l of locations(); track l.id) { <option [value]="l.id">{{ l.type === 'BRANCH' ? '🏬' : '🏭' }} {{ l.name }} ({{ l.subtitle }})</option> }
        </select></label>
      <button type="button" class="self-center rounded-full border p-2 hover:bg-slate-50" (click)="swap()" aria-label="Swap source and destination"><i class="pi pi-arrow-right-arrow-left" aria-hidden="true"></i></button>
      <label class="flex-1 text-sm">Destination Location (To) *
        <select class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="destId()" (ngModelChange)="destId.set($event)">
          @for (l of locations(); track l.id) { <option [value]="l.id">{{ l.type === 'BRANCH' ? '🏬' : '🏭' }} {{ l.name }} ({{ l.subtitle }})</option> }
        </select></label>
    </div>
    @if (sourceId() && sourceId() === destId()) {
      <p class="mt-2 text-sm text-red-600">Source and destination locations cannot be identical!</p>
    }
  </section>

  <!-- Document -->
  <section class="grid gap-4 rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-100 md:grid-cols-3">
    <label class="text-sm">Transfer Document # *
      <input class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="transferNo()" (ngModelChange)="transferNo.set($event)" /></label>
    <label class="text-sm">Transfer Date *
      <input type="date" class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="transferDate()" (ngModelChange)="transferDate.set($event)" /></label>
    <label class="text-sm">Transfer Status *
      <select class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="status()" (ngModelChange)="status.set($event)">
        <option value="COMPLETED">Completed (stock moved)</option>
        <option value="IN_TRANSIT">In Transit</option>
        <option value="PENDING">Pending / Draft</option>
      </select></label>
    <label class="text-sm">Driver / Carrier Name
      <input class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="driver()" (ngModelChange)="driver.set($event)" /></label>
    <label class="text-sm">Vehicle Plate / Waybill #
      <input class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="vehicle()" (ngModelChange)="vehicle.set($event)" /></label>
    <label class="text-sm md:col-span-3">Transfer Notes / Shipping Reason / Remarks
      <textarea rows="2" class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="remarks()" (ngModelChange)="remarks.set($event)"></textarea></label>
  </section>

  <!-- Add items -->
  <section class="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
    <h2 class="mb-3 font-bold"><i class="pi pi-box" aria-hidden="true"></i> Line Items</h2>
    @if (productsError()) { <p class="text-sm text-red-600">Error loading products catalog</p> }
    <div class="flex flex-col gap-2 md:flex-row md:items-end">
      <div class="relative flex-1">
        <label class="text-sm" for="trf-prod-search">Search product by name, SKU, or barcode</label>
        <input id="trf-prod-search" class="mt-1 w-full rounded-lg border px-3 py-2" autocomplete="off"
               [ngModel]="productSearch()" (ngModelChange)="productSearch.set($event); pickedProduct.set(null)" />
        @if (productSearch() && !pickedProduct() && productMatches().length) {
          <ul class="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-white shadow-lg" role="listbox">
            @for (p of productMatches(); track p.id) {
              <li role="option" [attr.aria-selected]="false">
                <button type="button" class="block w-full px-3 py-2 text-left text-sm hover:bg-blue-50" (click)="pick(p)">
                  <span class="font-semibold">{{ p.name }}</span>
                  <span class="text-xs text-slate-500"> SKU: {{ p.sku || 'N/A' }} | In stock: {{ p.stockQuantity }}</span>
                </button>
              </li>
            }
          </ul>
        }
      </div>
      <label class="w-28 text-sm">Quantity
        <input type="number" min="0" step="any" class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="quickQty()" (ngModelChange)="quickQty.set($event)" /></label>
      <button type="button" class="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50" [disabled]="!pickedProduct()" (click)="addPicked()">
        <i class="pi pi-plus" aria-hidden="true"></i> Add to Transfer</button>
    </div>

    <div class="mt-4 overflow-x-auto">
      <table class="w-full text-sm">
        <thead class="bg-slate-50 text-left">
          <tr><th class="p-2">#</th><th class="p-2">Product</th><th class="p-2 text-right">Available</th><th class="p-2 text-right">Quantity</th>
              <th class="p-2 text-right">Unit Cost ({{ tenantSettings.currencySymbol() }})</th><th class="p-2 text-right">Subtotal ({{ tenantSettings.currencySymbol() }})</th><th class="p-2"><span class="sr-only">Actions</span></th></tr>
        </thead>
        <tbody>
          @for (it of items(); track it.product.id; let i = $index) {
            <tr class="border-t">
              <td class="p-2">{{ i + 1 }}</td>
              <td class="p-2"><div class="font-semibold">{{ it.product.name }}</div><div class="text-xs text-slate-500">SKU: {{ it.product.sku || 'N/A' }}</div></td>
              <td class="p-2 text-right" [class.text-red-600]="it.quantity > it.product.stockQuantity">{{ it.product.stockQuantity }}</td>
              <td class="p-2 text-right"><input type="number" min="0" step="any" class="w-24 rounded border px-2 py-1 text-right" [attr.aria-label]="'Quantity for ' + it.product.name"
                     [ngModel]="it.quantity" (ngModelChange)="patchItem(i, { quantity: +$event || 0 })" /></td>
              <td class="p-2 text-right"><input type="number" min="0" step="any" class="w-28 rounded border px-2 py-1 text-right" [attr.aria-label]="'Unit cost for ' + it.product.name"
                     [ngModel]="it.unitPrice" (ngModelChange)="patchItem(i, { unitPrice: +$event || 0 })" /></td>
              <td class="p-2 text-right font-bold">{{ it.quantity * it.unitPrice | number: '1.2-2' }}</td>
              <td class="p-2 text-right"><button type="button" class="text-red-500" (click)="removeItem(i)" [attr.aria-label]="'Remove ' + it.product.name"><i class="pi pi-trash" aria-hidden="true"></i></button></td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="p-6 text-center text-slate-500">No items added yet. Search a product above to add it to this transfer.</td></tr>
          }
        </tbody>
      </table>
    </div>
  </section>

  <!-- Summary -->
  <section class="grid grid-cols-1 gap-3 sm:grid-cols-3">
    <div class="rounded-xl bg-blue-50 p-4"><div class="text-xs text-slate-600">Total Items</div><div class="text-xl font-bold text-blue-700">{{ items().length }}</div></div>
    <div class="rounded-xl bg-teal-50 p-4"><div class="text-xs text-slate-600">Total Units</div><div class="text-xl font-bold text-teal-700">{{ totalUnits() | number: '1.0-2' }}</div></div>
    <div class="rounded-xl bg-green-50 p-4"><div class="text-xs text-slate-600">Est. Total Value</div><div class="text-xl font-bold text-green-700">{{ tenantSettings.currencySymbol() }} {{ totalValue() | number: '1.2-2' }}</div></div>
  </section>
</div>
  `
})
export class CreateInventoryTransferComponent implements OnInit {
  private api = inject(InventoryOpsService);
  private router = inject(Router);
  tenantSettings = inject(TenantSettingsService);

  locations = signal<LocationOption[]>(FALLBACK_LOCATIONS);
  products = signal<OpsProduct[]>([]);
  productsError = signal(false);

  sourceId = signal('');
  destId = signal('');
  transferNo = signal(`TRF-${100000 + (Date.now() % 900000)}`);
  transferDate = signal(new Date().toISOString().slice(0, 10));
  status = signal<TransferStatus>('COMPLETED');
  driver = signal('');
  vehicle = signal('');
  remarks = signal('');

  items = signal<LineItem[]>([]);
  productSearch = signal('');
  pickedProduct = signal<OpsProduct | null>(null);
  quickQty = signal<number>(1);
  submitting = signal(false);
  toast = signal<{ text: string; type: 'success' | 'error' } | null>(null);

  productMatches = computed(() => {
    const q = this.productSearch().trim().toLowerCase();
    if (!q) return [];
    return this.products().filter(p =>
      p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q) || (p.barcode ?? '').toLowerCase().includes(q)
    ).slice(0, 30);
  });

  totalUnits = computed(() => this.items().reduce((s, i) => s + i.quantity, 0));
  totalValue = computed(() => this.items().reduce((s, i) => s + i.quantity * i.unitPrice, 0));

  ngOnInit(): void {
    forkJoin({
      w: this.api.getWarehouses().pipe(catchError(() => of([] as OpsLocation[]))),
      b: this.api.getBranches().pipe(catchError(() => of([] as OpsLocation[])))
    }).subscribe(({ w, b }) => {
      const result: LocationOption[] = [];
      for (const x of w) {
        if (!x?.name?.trim()) continue;
        result.push({ id: String(x.id ?? x.name), name: x.name.trim(), type: 'WAREHOUSE', subtitle: x.location?.trim() || 'Storage Warehouse' });
      }
      for (const x of b) {
        if (!x?.name?.trim() || result.some(r => r.name === x.name.trim())) continue;
        result.push({ id: String(x.id ?? x.name), name: x.name.trim(), type: 'BRANCH', subtitle: (x.code ?? x.city ?? '').trim() || 'Retail Branch / POS Outlet' });
      }
      const list = result.length ? result : FALLBACK_LOCATIONS;
      this.locations.set(list);
      this.sourceId.set(list[0]?.id ?? '');
      this.destId.set(list[1]?.id ?? list[0]?.id ?? '');
    });
    this.api.getProducts().subscribe({ next: p => this.products.set(p), error: () => this.productsError.set(true) });
  }

  swap(): void {
    const s = this.sourceId();
    this.sourceId.set(this.destId());
    this.destId.set(s);
  }

  pick(p: OpsProduct): void {
    this.pickedProduct.set(p);
    this.productSearch.set(p.name);
  }

  addPicked(): void {
    const p = this.pickedProduct();
    const qty = Number(this.quickQty()) || 0;
    if (!p || qty <= 0) return;
    const price = parseFloat(String(p.costPrice ?? p.price ?? 0)) || 0;
    this.items.update(list => {
      const idx = list.findIndex(i => i.product.id === p.id);
      if (idx >= 0) return list.map((i, k) => (k === idx ? { ...i, quantity: i.quantity + qty } : i));
      return [...list, { product: p, quantity: qty, unitPrice: price }];
    });
    this.pickedProduct.set(null);
    this.productSearch.set('');
    this.quickQty.set(1);
  }

  patchItem(i: number, patch: Partial<LineItem>): void {
    this.items.update(l => l.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  }

  removeItem(i: number): void { this.items.update(l => l.filter((_, k) => k !== i)); }

  submit(): void {
    const src = this.locations().find(l => l.id === this.sourceId());
    const dst = this.locations().find(l => l.id === this.destId());
    if (!this.transferNo().trim()) { this.showToast('Transfer document # is required', 'error'); return; }
    if (!src) { this.showToast('Please select the source location (From)', 'error'); return; }
    if (!dst) { this.showToast('Please select the destination location (To)', 'error'); return; }
    if (src.id === dst.id) { this.showToast('Source and destination locations cannot be identical!', 'error'); return; }
    const lines = this.items().filter(i => i.quantity > 0);
    if (lines.length === 0) { this.showToast('Please add at least one line item to transfer!', 'error'); return; }

    // Business rule: cannot transfer more than the available stock.
    const overStock = lines.find(i => i.quantity > (i.product.stockQuantity ?? 0));
    if (overStock) {
      this.showToast(`Cannot transfer more than available stock for "${overStock.product.name}" (available: ${overStock.product.stockQuantity ?? 0})`, 'error');
      return;
    }

    const remarks: string[] = [];
    if (this.driver().trim()) remarks.push(`Driver: ${this.driver().trim()}`);
    if (this.vehicle().trim()) remarks.push(`Vehicle/Tracking: ${this.vehicle().trim()}`);
    if (this.remarks().trim()) remarks.push(this.remarks().trim());

    this.submitting.set(true);
    this.api.createTransfer({
      transferNumber: this.transferNo().trim(),
      fromWarehouseId: src.id,
      fromWarehouseName: src.name,
      toWarehouseId: dst.id,
      toWarehouseName: dst.name,
      status: this.status(),
      transferDate: new Date(this.transferDate()).toISOString(),
      remarks: remarks.join(' | '),
      items: lines.map(i => ({ productId: i.product.id, productName: i.product.name, quantity: i.quantity, unitPrice: i.unitPrice, sku: i.product.sku ?? '' }))
    }).subscribe({
      next: () => {
        this.submitting.set(false);
        this.showToast(`Stock transfer #${this.transferNo()} created successfully!`, 'success');
        this.router.navigateByUrl('/inventory/transfer');
      },
      error: (e: { error?: { error?: string } }) => {
        this.submitting.set(false);
        this.showToast(`Failed to create transfer: ${e?.error?.error ?? 'Unknown error'}`, 'error');
      }
    });
  }

  private showToast(text: string, type: 'success' | 'error'): void {
    this.toast.set({ text, type });
    setTimeout(() => { if (this.toast()?.text === text) this.toast.set(null); }, 3500);
  }
}
