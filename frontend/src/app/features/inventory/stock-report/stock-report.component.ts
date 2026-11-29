import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import {
  InventoryOpsService,
  OpsProduct,
  OpeningStockEntry,
  InventoryAdjustment,
  InventoryTransfer,
  downloadCsv
} from '../../../core/services/inventory-ops.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

interface StockRow {
  id: string;
  name: string;
  sku: string;
  opening: number;
  inwards: number;
  outwards: number;
  sales: number;
  lostAdjust: number;
  current: number;
  cost: number;
  valuation: number;
}

@Component({
  selector: 'app-stock-report',
  standalone: true,
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="sr-page">
      @if (toast(); as t) {
        <div class="sr-toast" [class.err]="t.type === 'error'">{{ t.text }}</div>
      }

      <header class="sr-header">
        <div>
          <h1>Stock Movement Report</h1>
          <p>Opening + Inwards − Outwards − Sales − Lost/Adjustment = Current Stock</p>
        </div>
        <button type="button" class="sr-export" (click)="exportCsv()" [disabled]="rows().length === 0">
          <i class="pi pi-download"></i> Export CSV
        </button>
      </header>

      <section class="sr-filters">
        <div class="sr-mode">
          <button type="button" [class.active]="mode() === 'range'" (click)="mode.set('range')">Date Range</button>
          <button type="button" [class.active]="mode() === 'asOn'" (click)="mode.set('asOn')">As On Date</button>
        </div>

        @if (mode() === 'range') {
          <label>From
            <input type="date" [ngModel]="fromDate()" (ngModelChange)="fromDate.set($event)" />
          </label>
          <label>To
            <input type="date" [ngModel]="toDate()" (ngModelChange)="toDate.set($event)" />
          </label>
        } @else {
          <label>As On
            <input type="date" [ngModel]="asOnDate()" (ngModelChange)="asOnDate.set($event)" />
          </label>
        }

        <label class="sr-search">
          <span>Search</span>
          <input type="text" [ngModel]="search()" (ngModelChange)="search.set($event)" placeholder="Product / SKU" />
        </label>

        @if (fromDate() || toDate() || asOnDate()) {
          <button type="button" class="sr-clear" (click)="clearFilters()">Clear</button>
        }
      </section>

      <!-- Summary cards -->
      <section class="sr-cards">
        <div class="sr-card"><span>Products</span><strong>{{ rows().length }}</strong></div>
        <div class="sr-card"><span>Opening Units</span><strong>{{ totals().opening | number:'1.0-0' }}</strong></div>
        <div class="sr-card"><span>Inwards</span><strong>{{ totals().inwards | number:'1.0-0' }}</strong></div>
        <div class="sr-card"><span>Outwards + Sales</span><strong>{{ totals().outwards + totals().sales | number:'1.0-0' }}</strong></div>
        <div class="sr-card"><span>Lost / Adjustment</span><strong>{{ totals().lostAdjust | number:'1.0-0' }}</strong></div>
        <div class="sr-card"><span>Current Stock</span><strong>{{ totals().current | number:'1.0-0' }}</strong></div>
        <div class="sr-card accent"><span>Total Valuation</span><strong>{{ tenantSettings.currencySymbol() }} {{ totals().valuation | number:'1.2-2' }}</strong></div>
      </section>

      @if (loading()) {
        <p class="sr-loading"><i class="pi pi-spin pi-spinner"></i> Loading stock data…</p>
      } @else {
        <section class="sr-table-wrap">
          <table class="sr-table">
            <thead>
              <tr>
                <th class="left">Product</th>
                <th class="right">Opening</th>
                <th class="right">Inwards</th>
                <th class="right">Outwards</th>
                <th class="right">Sales</th>
                <th class="right">Lost / Adj</th>
                <th class="right">Current</th>
                <th class="right">Unit Cost</th>
                <th class="right">Valuation</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr>
                  <td class="left">
                    <div class="sr-prod">{{ r.name }}</div>
                    <div class="sr-sku">{{ r.sku || '—' }}</div>
                  </td>
                  <td class="right">{{ r.opening | number:'1.0-0' }}</td>
                  <td class="right pos">{{ r.inwards | number:'1.0-0' }}</td>
                  <td class="right neg">{{ r.outwards | number:'1.0-0' }}</td>
                  <td class="right neg">{{ r.sales | number:'1.0-0' }}</td>
                  <td class="right neg">{{ r.lostAdjust | number:'1.0-0' }}</td>
                  <td class="right strong" [class.low]="r.current <= 0">{{ r.current | number:'1.0-0' }}</td>
                  <td class="right">{{ tenantSettings.currencySymbol() }} {{ r.cost | number:'1.2-2' }}</td>
                  <td class="right strong">{{ tenantSettings.currencySymbol() }} {{ r.valuation | number:'1.2-2' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="9" class="sr-empty">No stock records found for the selected filters.</td></tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <td class="left">Totals</td>
                <td class="right">{{ totals().opening | number:'1.0-0' }}</td>
                <td class="right">{{ totals().inwards | number:'1.0-0' }}</td>
                <td class="right">{{ totals().outwards | number:'1.0-0' }}</td>
                <td class="right">{{ totals().sales | number:'1.0-0' }}</td>
                <td class="right">{{ totals().lostAdjust | number:'1.0-0' }}</td>
                <td class="right">{{ totals().current | number:'1.0-0' }}</td>
                <td class="right"></td>
                <td class="right">{{ tenantSettings.currencySymbol() }} {{ totals().valuation | number:'1.2-2' }}</td>
              </tr>
            </tfoot>
          </table>
        </section>
      }
    </div>
  `,
  styles: `
    .sr-page { padding: 20px; display: flex; flex-direction: column; gap: 16px; }
    .sr-toast { position: fixed; top: 16px; right: 16px; z-index: 50; background: #16a34a; color: #fff; padding: 10px 16px; border-radius: 8px; font-size: 0.85rem; box-shadow: 0 4px 12px rgba(0,0,0,.15); }
    .sr-toast.err { background: #dc2626; }
    .sr-header { display: flex; align-items: center; justify-content: space-between; }
    .sr-header h1 { margin: 0; font-size: 1.25rem; font-weight: 800; color: #0f172a; }
    .sr-header p { margin: 2px 0 0; font-size: 0.8rem; color: #64748b; }
    .sr-export { display: flex; align-items: center; gap: 6px; background: #0f172a; color: #fff; border: none; border-radius: 8px; padding: 8px 14px; font-size: 0.82rem; font-weight: 600; cursor: pointer; }
    .sr-export:disabled { opacity: .5; cursor: not-allowed; }
    .sr-filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; }
    .sr-mode { display: flex; gap: 4px; background: #f1f5f9; border-radius: 8px; padding: 3px; }
    .sr-mode button { border: none; background: transparent; padding: 6px 12px; border-radius: 6px; font-size: 0.78rem; font-weight: 600; color: #475569; cursor: pointer; }
    .sr-mode button.active { background: #fff; color: #0f172a; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
    .sr-filters label { display: flex; flex-direction: column; gap: 3px; font-size: 0.72rem; color: #64748b; }
    .sr-filters input { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; font-size: 0.82rem; }
    .sr-search { flex: 1; min-width: 200px; }
    .sr-clear { border: 1px solid #cbd5e1; background: #fff; border-radius: 6px; padding: 6px 12px; font-size: 0.78rem; cursor: pointer; color: #475569; }
    .sr-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
    .sr-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; }
    .sr-card span { font-size: 0.72rem; color: #64748b; }
    .sr-card strong { font-size: 1.15rem; color: #0f172a; }
    .sr-card.accent { background: #eff6ff; border-color: #bfdbfe; }
    .sr-loading { text-align: center; color: #64748b; padding: 30px; }
    .sr-table-wrap { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; overflow-x: auto; }
    .sr-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
    .sr-table th, .sr-table td { padding: 9px 12px; border-bottom: 1px solid #f1f5f9; }
    .sr-table thead th { background: #f8fafc; font-size: 0.7rem; text-transform: uppercase; letter-spacing: .02em; color: #64748b; position: sticky; top: 0; }
    .sr-table tfoot td { font-weight: 700; background: #f8fafc; border-top: 2px solid #e2e8f0; }
    .left { text-align: left; } .right { text-align: right; }
    .sr-prod { font-weight: 600; color: #0f172a; }
    .sr-sku { font-size: 0.7rem; color: #94a3b8; }
    .pos { color: #16a34a; } .neg { color: #dc2626; } .strong { font-weight: 700; }
    .low { color: #dc2626; }
    .sr-empty { text-align: center; color: #94a3b8; padding: 30px; }
  `
})
export class StockReportComponent implements OnInit {
  private api = inject(InventoryOpsService);
  tenantSettings = inject(TenantSettingsService);

  products = signal<OpsProduct[]>([]);
  opening = signal<OpeningStockEntry[]>([]);
  adjustments = signal<InventoryAdjustment[]>([]);
  transfers = signal<InventoryTransfer[]>([]);
  loading = signal(true);
  toast = signal<{ text: string; type: 'success' | 'error' } | null>(null);

  mode = signal<'range' | 'asOn'>('range');
  fromDate = signal('');
  toDate = signal('');
  asOnDate = signal('');
  search = signal('');

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.getProducts().subscribe({ next: p => this.products.set(p), error: () => this.products.set([]) });
    this.api.getOpeningStock().subscribe({ next: o => this.opening.set(o), error: () => this.opening.set([]) });
    this.api.getAdjustments().subscribe({ next: a => this.adjustments.set(a), error: () => this.adjustments.set([]) });
    this.api.getTransfers().subscribe({
      next: t => { this.transfers.set(t); this.loading.set(false); },
      error: () => { this.transfers.set([]); this.loading.set(false); }
    });
  }

  clearFilters(): void {
    this.fromDate.set('');
    this.toDate.set('');
    this.asOnDate.set('');
  }

  num(v: unknown): number { const n = parseFloat(String(v ?? '')); return isNaN(n) ? 0 : n; }

  /** Whether a movement date falls within the active filter. */
  private inRange(iso: string | null | undefined): boolean {
    if (!iso) return true;
    const d = new Date(iso).getTime();
    if (isNaN(d)) return true;
    if (this.mode() === 'asOn') {
      const asOn = this.asOnDate();
      if (!asOn) return true;
      return d <= new Date(asOn + 'T23:59:59').getTime();
    }
    const from = this.fromDate();
    const to = this.toDate();
    if (from && d < new Date(from + 'T00:00:00').getTime()) return false;
    if (to && d > new Date(to + 'T23:59:59').getTime()) return false;
    return true;
  }

  rows = computed<StockRow[]>(() => {
    const q = this.search().trim().toLowerCase();

    // Opening stock per product (baseline, not date-filtered)
    const openingQty = new Map<string, number>();
    for (const e of this.opening()) {
      openingQty.set(e.productId, (openingQty.get(e.productId) || 0) + this.num(e.quantity));
    }

    // Adjustments per product (ADD = inwards, SUBTRACT = lost/adjustment), date-filtered
    const inwards = new Map<string, number>();
    const lost = new Map<string, number>();
    for (const adj of this.adjustments()) {
      if (!this.inRange(adj.adjustmentDate)) continue;
      for (const it of adj.items) {
        const id = it.productId || '';
        const qty = this.num(it.quantity);
        const isAdd = String(it.adjustmentType).toUpperCase() === 'ADD';
        if (isAdd) inwards.set(id, (inwards.get(id) || 0) + qty);
        else lost.set(id, (lost.get(id) || 0) + qty);
      }
    }

    // Transfers are internal (location A -> B), net-neutral for a company-wide total.
    // Outwards here reflects items dispatched out of a source location within the window.
    const outwards = new Map<string, number>();
    for (const t of this.transfers()) {
      if (!this.inRange(t.transferDate)) continue;
      for (const it of t.items) {
        const id = it.productId || '';
        outwards.set(id, (outwards.get(id) || 0) + this.num(it.quantity));
      }
    }

    const rows: StockRow[] = [];
    for (const p of this.products()) {
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku ?? '').toLowerCase().includes(q)) continue;
      const cost = this.num(p.costPrice) || this.num(p.price);
      const current = this.num(p.stockQuantity);
      const opening = openingQty.get(p.id) || 0;
      const inv = inwards.get(p.id) || 0;
      const out = outwards.get(p.id) || 0;
      const lostA = lost.get(p.id) || 0;
      // Sales = balancing figure reconciling movements to actual current stock (mock).
      const sales = Math.max(0, opening + inv - out - lostA - current);
      rows.push({
        id: p.id,
        name: p.name,
        sku: p.sku || '',
        opening,
        inwards: inv,
        outwards: out,
        sales,
        lostAdjust: lostA,
        current,
        cost,
        valuation: current * cost
      });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  });

  totals = computed(() => {
    const r = this.rows();
    return {
      opening: r.reduce((s, x) => s + x.opening, 0),
      inwards: r.reduce((s, x) => s + x.inwards, 0),
      outwards: r.reduce((s, x) => s + x.outwards, 0),
      sales: r.reduce((s, x) => s + x.sales, 0),
      lostAdjust: r.reduce((s, x) => s + x.lostAdjust, 0),
      current: r.reduce((s, x) => s + x.current, 0),
      valuation: r.reduce((s, x) => s + x.valuation, 0)
    };
  });

  exportCsv(): void {
    const sym = this.tenantSettings.currencySymbol();
    const head = ['Product', 'SKU', 'Opening', 'Inwards', 'Outwards', 'Sales', 'Lost/Adjustment', 'Current Stock', `Unit Cost (${sym})`, `Valuation (${sym})`];
    const body = this.rows().map(r => [
      r.name, r.sku, r.opening, r.inwards, r.outwards, r.sales, r.lostAdjust, r.current,
      r.cost.toFixed(2), r.valuation.toFixed(2)
    ]);
    downloadCsv('stock_movement_report.csv', [head, ...body]);
    this.showToast(`Exported ${this.rows().length} product(s) to CSV.`, 'success');
  }

  showToast(text: string, type: 'success' | 'error'): void {
    this.toast.set({ text, type });
    setTimeout(() => { if (this.toast()?.text === text) this.toast.set(null); }, 3000);
  }
}
