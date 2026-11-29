import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { InventoryOpsService, InventoryReport } from '../../../core/services/inventory-ops.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

@Component({
  selector: 'app-inventory-report',
  imports: [FormsModule, RouterLink],
  template: `
<div class="p-6 space-y-6">
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <div class="h-11 w-11 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center"><i class="pi pi-chart-bar" aria-hidden="true"></i></div>
      <div>
        <div class="flex items-center gap-2 text-sm">
          <a routerLink="/inventory" class="text-slate-500 hover:underline">Inventory</a><span class="text-slate-400">/</span>
          <h1 class="text-xl font-bold text-slate-800">Inventory Stock & Audit Report</h1>
        </div>
        <p class="text-xs text-slate-500">تقرير تقييم وجرد المخزون</p>
      </div>
    </div>
    <button type="button" class="rounded-lg border px-3 py-2 text-sm hover:bg-slate-50" (click)="load()" aria-label="Refresh"><i class="pi pi-refresh" aria-hidden="true"></i></button>
  </header>

  @if (loading()) {
    <div class="py-16 text-center text-slate-500">Loading inventory report...</div>
  } @else if (error()) {
    <div class="rounded-lg bg-red-50 p-4 text-red-700">{{ error() }} <button type="button" class="underline" (click)="load()">Retry</button></div>
  } @else if (report(); as r) {
    <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
        <div class="flex justify-between text-xs text-slate-500">Total Active SKUs <i class="pi pi-box text-blue-600" aria-hidden="true"></i></div>
        <div class="mt-3 text-xl font-bold text-blue-700">{{ r.summary.totalSkus }}</div>
      </div>
      <div class="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
        <div class="flex justify-between text-xs text-slate-500">Stock Valuation ({{ tenantSettings.currencySymbol() }}) <i class="pi pi-wallet text-green-700" aria-hidden="true"></i></div>
        <div class="mt-3 text-xl font-bold text-green-700">{{ tenantSettings.currencySymbol() }} {{ r.summary.totalStockValue }}</div>
      </div>
      <div class="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
        <div class="flex justify-between text-xs text-slate-500">Low Stock Alerts <i class="pi pi-exclamation-triangle text-red-700" aria-hidden="true"></i></div>
        <div class="mt-3 text-xl font-bold text-red-700">{{ r.summary.lowStockCount }}</div>
      </div>
      <div class="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
        <div class="flex justify-between text-xs text-slate-500">Warehouses / Outlets <i class="pi pi-building text-purple-700" aria-hidden="true"></i></div>
        <div class="mt-3 text-xl font-bold text-purple-700">{{ r.summary.totalLocations }}</div>
      </div>
    </section>

    <section>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-bold">Stock Valuation & Inventory Balances</h2>
        <label class="sr-only" for="rep-search">Filter products</label>
        <input id="rep-search" class="w-80 rounded-lg border px-3 py-2 text-sm" placeholder="Filter by product, SKU, or category..."
               [ngModel]="search()" (ngModelChange)="search.set($event)" />
      </div>
      <div class="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-100">
        <table class="w-full text-sm">
          <thead class="bg-slate-100 text-left">
            <tr>
              <th class="p-3">Product Name</th><th class="p-3">SKU</th><th class="p-3">Category</th>
              <th class="p-3 text-right">On-Hand Stock</th><th class="p-3 text-right">Unit Cost ({{ tenantSettings.currencySymbol() }})</th><th class="p-3 text-right">Total Valuation ({{ tenantSettings.currencySymbol() }})</th>
            </tr>
          </thead>
          <tbody>
            @for (p of filteredProducts(); track p.id) {
              <tr class="border-t" [class.bg-red-50]="p.isLowStock">
                <td class="p-3 font-semibold">{{ p.name }}
                  @if (p.isLowStock) { <span class="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">LOW STOCK</span> }
                </td>
                <td class="p-3">{{ p.sku || 'N/A' }}</td>
                <td class="p-3">{{ p.category || 'General' }}</td>
                <td class="p-3 text-right font-bold">{{ p.stockQuantity }}</td>
                <td class="p-3 text-right">{{ tenantSettings.currencySymbol() }} {{ p.unitPrice }}</td>
                <td class="p-3 text-right font-bold text-blue-700">{{ tenantSettings.currencySymbol() }} {{ p.totalValuation }}</td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="p-4 text-slate-500">No products matched search criteria.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </section>

    <section>
      <h2 class="mb-3 text-lg font-bold">Stock Audit & Movement Logs</h2>
      <div class="grid gap-4 lg:grid-cols-3">
        <div class="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
          <h3 class="mb-2 border-b pb-2 font-bold"><i class="pi pi-arrow-right-arrow-left text-blue-600" aria-hidden="true"></i> Location Transfers Log</h3>
          @for (t of r.recentMovements.transfers; track t.id) {
            <div class="flex justify-between py-1.5 text-sm"><span class="font-medium">{{ t.number }} ({{ t.from }} ➔ {{ t.to }})</span><span class="text-xs text-slate-500">{{ day(t.date) }}</span></div>
          } @empty { <p class="text-sm text-slate-500">No recent stock transfers.</p> }
        </div>
        <div class="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
          <h3 class="mb-2 border-b pb-2 font-bold"><i class="pi pi-sliders-v text-purple-600" aria-hidden="true"></i> Stock Adjustments Log</h3>
          @for (a of r.recentMovements.adjustments; track a.id) {
            <div class="flex justify-between py-1.5 text-sm"><span class="font-medium">{{ a.number }} | {{ a.location }} ({{ a.reason }})</span><span class="text-xs text-slate-500">{{ day(a.date) }}</span></div>
          } @empty { <p class="text-sm text-slate-500">No recent stock adjustments.</p> }
        </div>
        <div class="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
          <h3 class="mb-2 border-b pb-2 font-bold"><i class="pi pi-inbox text-green-600" aria-hidden="true"></i> Goods Received (GRN) Log</h3>
          @for (g of r.recentMovements.grns; track g.id) {
            <div class="flex justify-between py-1.5 text-sm"><span class="font-medium">{{ g.number }}</span><span class="text-xs text-slate-500">{{ day(g.date) }}</span></div>
          } @empty { <p class="text-sm text-slate-500">No recent goods received notes.</p> }
        </div>
      </div>
    </section>
  }
</div>
  `
})
export class InventoryReportComponent implements OnInit {
  private api = inject(InventoryOpsService);
  tenantSettings = inject(TenantSettingsService);

  report = signal<InventoryReport | null>(null);
  loading = signal(false);
  error = signal<string | null>(null);
  search = signal('');

  filteredProducts = computed(() => {
    const q = this.search().trim().toLowerCase();
    const list = this.report()?.products ?? [];
    return list.filter(p => !q || `${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(q));
  });

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getReport().subscribe({
      next: r => { this.report.set(r); this.loading.set(false); },
      error: () => { this.error.set('Error loading inventory report'); this.loading.set(false); }
    });
  }

  day(d: string | null | undefined): string {
    return d ? String(d).split('T')[0] : '';
  }
}
