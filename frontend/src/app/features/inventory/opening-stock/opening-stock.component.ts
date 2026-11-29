import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import {
  InventoryOpsService, OpeningStockEntry, OpeningStockPayload, OpsProduct, downloadCsv, parseCsv
} from '../../../core/services/inventory-ops.service';

interface GridRow {
  key: number;
  product: OpsProduct;
  qty: number;
  cost: number;
  warehouse: string;
  rack: string;
  saving: boolean;
  saved: boolean;
}

type SortKey = 'name' | 'sku' | 'warehouse' | 'qty' | 'cost';

const DEFAULT_WAREHOUSES = ['Main Warehouse', 'Central Logistics', 'Branch Warehouse 1', 'Riyadh Depo'];

@Component({
  selector: 'app-opening-stock',
  imports: [FormsModule, RouterLink, DecimalPipe],
  templateUrl: './opening-stock.component.html'
})
export class OpeningStockComponent implements OnInit {
  private api = inject(InventoryOpsService);
  tenantSettings = inject(TenantSettingsService);
  private rowSeq = 0;

  tab = signal<'grid' | 'records'>('grid');
  toast = signal<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  products = signal<OpsProduct[]>([]);
  warehouses = signal<string[]>(DEFAULT_WAREHOUSES);
  entries = signal<OpeningStockEntry[]>([]);
  loadingEntries = signal(false);
  entriesError = signal<string | null>(null);

  // Grid
  rows = signal<GridRow[]>([]);
  defaultWarehouse = signal('Main Warehouse');
  defaultRack = signal('');
  openingDate = signal<string>(new Date().toISOString().slice(0, 10));
  quickSearch = signal('');
  bulkSaving = signal(false);
  confirmClear = signal(false);

  // Multi-select dialog
  pickerOpen = signal(false);
  pickerSearch = signal('');
  pickerSelected = signal<Set<string>>(new Set());
  pickerView = signal<'card' | 'list'>('card');
  pickerFilter = signal<'all' | 'inStock' | 'outOfStock'>('all');

  // Records
  recSearch = signal('');
  recWarehouse = signal('');
  sortKey = signal<SortKey>('name');
  sortAsc = signal(true);
  editing = signal<OpeningStockEntry | null>(null);
  editQty = signal(0);
  editCost = signal('');
  editWarehouse = signal('');
  editBin = signal('');
  deleting = signal<OpeningStockEntry | null>(null);
  busy = signal(false);

  totalGridUnits = computed(() => this.rows().reduce((s, r) => s + (Number(r.qty) || 0), 0));
  totalGridValue = computed(() => this.rows().reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.cost) || 0), 0));

  quickMatches = computed(() => {
    const q = this.quickSearch().trim().toLowerCase();
    if (!q) return [];
    return this.products().filter(p => this.matches(p, q)).slice(0, 20);
  });

  pickerFiltered = computed(() => {
    const q = this.pickerSearch().trim().toLowerCase();
    const f = this.pickerFilter();
    return this.products().filter(p => {
      if (q && !this.matches(p, q)) return false;
      if (f === 'inStock' && this.num(p.stockQuantity) <= 0) return false;
      if (f === 'outOfStock' && this.num(p.stockQuantity) > 0) return false;
      return true;
    });
  });

  allFilteredSelected = computed(() => {
    const list = this.pickerFiltered();
    return list.length > 0 && list.every(p => this.pickerSelected().has(p.id));
  });

  filteredEntries = computed(() => {
    const q = this.recSearch().trim().toLowerCase();
    const wh = this.recWarehouse();
    const key = this.sortKey();
    const dir = this.sortAsc() ? 1 : -1;
    return this.entries()
      .filter(e => (!q || e.productName.toLowerCase().includes(q) || (e.sku ?? '').toLowerCase().includes(q) || (e.barcode ?? '').toLowerCase().includes(q))
        && (!wh || e.warehouseId === wh))
      .sort((a, b) => {
        let c = 0;
        switch (key) {
          case 'name': c = a.productName.toLowerCase().localeCompare(b.productName.toLowerCase()); break;
          case 'sku': c = (a.sku ?? '').localeCompare(b.sku ?? ''); break;
          case 'warehouse': c = (a.warehouseId ?? '').localeCompare(b.warehouseId ?? ''); break;
          case 'qty': c = Number(a.quantity) - Number(b.quantity); break;
          case 'cost': c = this.num(a.costPrice) - this.num(b.costPrice); break;
        }
        return c * dir;
      });
  });

  ngOnInit(): void {
    this.api.getProducts().subscribe({ next: p => this.products.set(p), error: () => this.showToast('Failed to load products', 'error') });
    this.api.getWarehouses().subscribe({
      next: ws => {
        const list = [...DEFAULT_WAREHOUSES];
        for (const w of ws) {
          const n = w?.name?.trim();
          if (n && !list.includes(n)) list.push(n);
        }
        this.warehouses.set(list);
      },
      error: () => {}
    });
    this.loadEntries();
  }

  loadEntries(): void {
    this.loadingEntries.set(true);
    this.entriesError.set(null);
    this.api.getOpeningStock().subscribe({
      next: e => { this.entries.set(e); this.loadingEntries.set(false); },
      error: () => { this.entriesError.set('Failed to load opening stock records'); this.loadingEntries.set(false); }
    });
  }

  refreshAll(): void {
    this.loadEntries();
    this.api.getProducts().subscribe({ next: p => this.products.set(p), error: () => {} });
  }

  num(v: unknown): number { const n = parseFloat(String(v ?? '')); return isNaN(n) ? 0 : n; }

  private matches(p: OpsProduct, q: string): boolean {
    return p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q) || (p.barcode ?? '').toLowerCase().includes(q);
  }

  // ---------- Grid ----------
  addProduct(p: OpsProduct, opts: { qty?: number; warehouse?: string | null; rack?: string | null; cost?: number | null } = {}, silent = false): boolean {
    const warehouse = opts.warehouse || this.defaultWarehouse();
    if (this.rows().some(r => r.product.id === p.id && r.warehouse === warehouse)) {
      if (!silent) this.showToast(`${p.name} is already in the grid for this warehouse.`, 'info');
      return false;
    }
    const baseCost = opts.cost != null && opts.cost > 0 ? opts.cost : (this.num(p.costPrice) || this.num(p.price));
    this.rows.update(r => [...r, {
      key: ++this.rowSeq, product: p, qty: opts.qty ?? 0, cost: Number(baseCost.toFixed(2)),
      warehouse, rack: opts.rack ?? this.defaultRack().trim(), saving: false, saved: false
    }]);
    return true;
  }

  quickAdd(p: OpsProduct): void {
    this.addProduct(p);
    this.quickSearch.set('');
  }

  patchRow(key: number, patch: Partial<GridRow>): void {
    this.rows.update(r => r.map(x => (x.key === key ? { ...x, ...patch, saved: patch.saved ?? (patch.saving !== undefined ? x.saved : false) } : x)));
  }

  removeRow(key: number): void { this.rows.update(r => r.filter(x => x.key !== key)); }

  clearAll(): void { this.rows.set([]); this.confirmClear.set(false); }

  applyWarehouseToAll(): void {
    const w = this.defaultWarehouse();
    this.rows.update(r => r.map(x => ({ ...x, warehouse: w, saved: false })));
    this.showToast(`Applied "${w}" to all rows!`, 'info');
  }

  applyRackToAll(): void {
    const rack = this.defaultRack().trim();
    if (!rack) return;
    this.rows.update(r => r.map(x => ({ ...x, rack, saved: false })));
    this.showToast(`Applied Rack "${rack}" to all rows!`, 'info');
  }

  private toPayload(r: GridRow): OpeningStockPayload {
    const qty = Math.trunc(Number(r.qty) || 0);
    const cost = Number(r.cost) || 0;
    return { productId: r.product.id, quantity: qty, warehouseId: this.defaultWarehouse(), locationBin: r.rack.trim() || null, costPrice: cost > 0 ? String(cost) : null, openingDate: this.openingDate() };
  }

  saveRow(r: GridRow): void {
    if (r.saving) return;
    this.patchRow(r.key, { saving: true, saved: false });
    this.api.saveOpeningStock([this.toPayload(r)]).subscribe({
      next: () => {
        this.patchRow(r.key, { saving: false, saved: true });
        this.showToast(`Saved opening stock for ${r.product.name}!`, 'success');
        this.refreshAll();
      },
      error: () => { this.patchRow(r.key, { saving: false, saved: false }); this.showToast('Failed to save row.', 'error'); }
    });
  }

  saveAll(): void {
    const rows = this.rows();
    if (rows.length === 0) { this.showToast('No products in the grid to save.', 'info'); return; }
    this.bulkSaving.set(true);
    this.api.saveOpeningStock(rows.map(r => this.toPayload(r))).subscribe({
      next: () => {
        this.bulkSaving.set(false);
        this.rows.update(l => l.map(x => ({ ...x, saved: true })));
        this.showToast(`Successfully posted all ${rows.length} opening stock entries!`, 'success');
        this.refreshAll();
        this.tab.set('records');
      },
      error: () => { this.bulkSaving.set(false); this.showToast('Failed to save opening stock.', 'error'); }
    });
  }

  // ---------- Multi-select picker ----------
  openPicker(): void {
    this.pickerSearch.set('');
    this.pickerSelected.set(new Set());
    this.pickerView.set('card');
    this.pickerFilter.set('all');
    this.pickerOpen.set(true);
  }

  togglePick(id: string, checked: boolean): void {
    this.pickerSelected.update(s => { const n = new Set(s); if (checked) n.add(id); else n.delete(id); return n; });
  }

  selectAllFiltered(): void {
    this.pickerSelected.update(s => { const n = new Set(s); for (const p of this.pickerFiltered()) n.add(p.id); return n; });
  }

  clearPicked(): void {
    this.pickerSelected.set(new Set());
  }

  toggleSelectAll(): void {
    if (this.allFilteredSelected()) {
      this.pickerSelected.update(s => { const n = new Set(s); for (const p of this.pickerFiltered()) n.delete(p.id); return n; });
    } else {
      this.selectAllFiltered();
    }
  }

  addPicked(): void {
    const ids = this.pickerSelected();
    let added = 0;
    for (const p of this.products()) {
      if (ids.has(p.id) && this.addProduct(p, {}, true)) added++;
    }
    this.pickerOpen.set(false);
    this.showToast(`Added ${added} product(s) to the grid.`, 'success');
  }

  // ---------- CSV ----------
  downloadTemplate(): void {
    downloadCsv('opening_stock_template.csv', [
      ['SKU', 'Quantity', 'Warehouse', 'Location Bin', 'Cost Price'],
      ['SKU1001', 50, 'Main Warehouse', 'Rack A-12', '25.50'],
      ['SKU1002', 100, 'Main Warehouse', 'Rack B-05', '12.00']
    ]);
    this.showToast('CSV Format: SKU, Quantity, Warehouse, Location Bin, Cost Price', 'info');
  }

  importCsv(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    file.text().then(text => {
      const rows = parseCsv(text);
      if (rows.length <= 1) { this.showToast('CSV file is empty or invalid.', 'error'); return; }
      let added = 0;
      for (const row of rows.slice(1)) {
        if (row.length < 2) continue;
        const key = row[0].trim().toLowerCase();
        const p = this.products().find(x => (x.sku && x.sku.toLowerCase() === key) || x.name.toLowerCase() === key);
        if (!p) continue;
        const qty = parseInt(row[1].trim(), 10) || 0;
        const cost = row.length > 4 ? parseFloat(row[4].trim()) : NaN;
        if (this.addProduct(p, {
          qty,
          warehouse: row.length > 2 ? row[2].trim() || null : null,
          rack: row.length > 3 ? row[3].trim() : null,
          cost: isNaN(cost) ? null : cost
        }, true)) added++;
      }
      this.tab.set('grid');
      this.showToast(`Loaded ${added} items into the opening stock grid from CSV!`, 'success');
    }).catch(e => this.showToast(`Error importing CSV: ${e}`, 'error'));
  }

  exportCsv(): void {
    const list = this.filteredEntries();
    const rows: Array<Array<string | number>> = [['Product Name', 'SKU', 'Barcode', 'Warehouse', 'Location Bin', 'Opening Date', 'Quantity', `Cost Price (${this.tenantSettings.currencySymbol()})`, `Total Value (${this.tenantSettings.currencySymbol()})`]];
    for (const e of list) {
      const cost = this.num(e.costPrice);
      rows.push([e.productName, e.sku ?? '', e.barcode ?? '', e.warehouseId ?? 'Main Warehouse', e.locationBin ?? '', e.openingDate || '', e.quantity, cost, Number((cost * e.quantity).toFixed(2))]);
    }
    downloadCsv('opening_stock_records.csv', rows);
    this.showToast(`Exported ${list.length} opening stock records to CSV!`, 'success');
  }

  // ---------- Records ----------
  sortBy(k: SortKey): void {
    if (this.sortKey() === k) this.sortAsc.update(v => !v);
    else { this.sortKey.set(k); this.sortAsc.set(true); }
  }

  sortIndicator(k: SortKey): string { return this.sortKey() === k ? (this.sortAsc() ? '▲' : '▼') : ''; }
  ariaSort(k: SortKey): string { return this.sortKey() === k ? (this.sortAsc() ? 'ascending' : 'descending') : 'none'; }

  openEdit(e: OpeningStockEntry): void {
    this.editing.set(e);
    this.editQty.set(Number(e.quantity) || 0);
    this.editCost.set(e.costPrice != null ? String(e.costPrice) : '0.00');
    this.editWarehouse.set(e.warehouseId ?? 'Main Warehouse');
    this.editBin.set(e.locationBin ?? '');
  }

  saveEdit(): void {
    const e = this.editing();
    if (!e) return;
    this.busy.set(true);
    this.api.saveOpeningStock([{
      productId: e.productId,
      quantity: Math.trunc(Number(this.editQty()) || 0),
      warehouseId: this.editWarehouse().trim() || null,
      locationBin: this.editBin().trim() || null,
      costPrice: String(this.editCost()).trim() || null,
      openingDate: e.openingDate || this.openingDate()
    }]).subscribe({
      next: () => { this.busy.set(false); this.editing.set(null); this.showToast('Opening stock updated!', 'success'); this.refreshAll(); },
      error: () => { this.busy.set(false); this.showToast('Failed to update opening stock.', 'error'); }
    });
  }

  confirmDelete(e: OpeningStockEntry): void {
    this.busy.set(true);
    this.api.deleteOpeningStock(e.openingStockId).subscribe({
      next: () => { this.busy.set(false); this.deleting.set(null); this.showToast('Opening stock record deleted.', 'success'); this.refreshAll(); },
      error: () => { this.busy.set(false); this.showToast('Failed to delete record.', 'error'); }
    });
  }

  showToast(text: string, type: 'success' | 'error' | 'info'): void {
    this.toast.set({ text, type });
    setTimeout(() => { if (this.toast()?.text === text) this.toast.set(null); }, 3500);
  }
}
