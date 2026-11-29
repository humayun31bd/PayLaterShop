import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

// ---------- Opening stock ----------
export interface OpeningStockEntry {
  openingStockId: string;
  productId: string;
  quantity: number;
  warehouseId: string | null;
  locationBin: string | null;
  openingDate?: string | null;
  createdAt?: string;
  updatedAt?: string;
  productName: string;
  sku?: string | null;
  barcode?: string | null;
  price?: string | number | null;
  costPrice?: string | number | null;
  currentStock?: number | null;
}

export interface OpeningStockPayload {
  productId: string;
  quantity: number;
  warehouseId: string | null;
  locationBin: string | null;
  costPrice: string | null;
  openingDate?: string | null;
}

// ---------- Units ----------
export interface UnitItem {
  id: string;
  tenantId?: string;
  name: string;
  shortName: string;
  baseUnit: boolean;
}

export interface UnitPayload {
  name: string;
  shortName: string;
  baseUnit: boolean;
}

// ---------- Variables ----------
export interface VariationValue {
  id: string;
  templateId: string;
  value: string;
}

export interface VariableTemplate {
  id: string;
  tenantId?: string;
  name: string;
  values: VariationValue[];
}

// ---------- Transfers ----------
export type TransferStatus = 'COMPLETED' | 'IN_TRANSIT' | 'PENDING' | string;

export interface InventoryTransferItem {
  id?: string;
  transferId?: string;
  productId: string | null;
  productName: string;
  quantity: number;
}

export interface InventoryTransfer {
  id: string;
  tenantId: string;
  transferNumber: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  status: TransferStatus;
  transferDate: string;
  remarks: string;
  createdAt: string;
  items: InventoryTransferItem[];
}

export interface CreateTransferPayload {
  transferNumber?: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  status: TransferStatus;
  transferDate: string;
  remarks: string;
  items: Array<{ productId: string; productName: string; quantity: number; unitPrice?: number; sku?: string }>;
}

// ---------- Adjustments ----------
export type AdjustmentType = 'ADD' | 'SUBTRACT';

export interface InventoryAdjustmentItem {
  id?: string;
  adjustmentId?: string;
  productId: string | null;
  productName: string;
  adjustmentType: AdjustmentType | string;
  quantity: number;
}

export interface InventoryAdjustment {
  id: string;
  tenantId: string;
  adjustmentNumber: string;
  warehouseId: string;
  warehouseName: string;
  reason: string;
  status: string;
  adjustedBy: string;
  adjustmentDate: string;
  remarks: string;
  createdAt: string;
  items: InventoryAdjustmentItem[];
}

export interface CreateAdjustmentPayload {
  warehouseId: string;
  warehouseName: string;
  reason: string;
  adjustedBy: string;
  adjustmentDate: string;
  remarks: string;
  items: Array<{ productId?: string | null; productName: string; adjustmentType: AdjustmentType; quantity: number }>;
}

// ---------- Report ----------
export interface InventoryReport {
  summary: {
    totalSkus: number;
    totalStockValue: string;
    lowStockCount: number;
    totalLocations: number;
  };
  products: Array<{
    id: string;
    name: string;
    sku: string;
    category: string;
    stockQuantity: number;
    unitPrice: string;
    totalValuation: string;
    isLowStock: boolean;
  }>;
  locations: Array<{ id: string; name: string; code: string; address: string }>;
  recentMovements: {
    transfers: Array<{ id: string; number: string; from: string; to: string; date: string | null }>;
    adjustments: Array<{ id: string; number: string; location: string; reason: string; date: string | null }>;
    grns: Array<{ id: string; number: string; supplier: string; date: string | null }>;
  };
}

// ---------- Lookups ----------
export interface OpsProduct {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  price: string | number;
  costPrice?: string | number | null;
  stockQuantity: number;
}

export interface OpsLocation {
  id: string;
  name: string;
  location?: string | null;
  code?: string | null;
  city?: string | null;
}

@Injectable({ providedIn: 'root' })
export class InventoryOpsService {
  private http = inject(HttpClient);

  // Opening stock
  getOpeningStock(): Observable<OpeningStockEntry[]> {
    return this.http.get<OpeningStockEntry[]>('/inventory/opening-stock').pipe(map(r => (Array.isArray(r) ? r : [])));
  }

  saveOpeningStock(items: OpeningStockPayload[]): Observable<unknown[]> {
    return this.http.post<unknown[]>('/inventory/opening-stock', items);
  }

  deleteOpeningStock(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>('/inventory/opening-stock', { params: { id } });
  }

  // Units
  getUnits(): Observable<UnitItem[]> {
    return this.http.get<UnitItem[]>('/inventory/units').pipe(map(r => (Array.isArray(r) ? r : [])));
  }

  createUnit(payload: UnitPayload): Observable<UnitItem> {
    return this.http.post<UnitItem>('/inventory/units', payload);
  }

  updateUnit(id: string, payload: UnitPayload): Observable<UnitItem> {
    return this.http.put<UnitItem>(`/inventory/units/${id}`, payload);
  }

  deleteUnit(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`/inventory/units/${id}`);
  }

  // Variables
  getVariables(): Observable<VariableTemplate[]> {
    return this.http.get<VariableTemplate[]>('/inventory/variables').pipe(map(r => (Array.isArray(r) ? r : [])));
  }

  createVariable(name: string, values: string[]): Observable<VariableTemplate> {
    return this.http.post<VariableTemplate>('/inventory/variables', { name, values });
  }

  updateVariable(id: string, name: string, values: string[]): Observable<VariableTemplate> {
    return this.http.put<VariableTemplate>(`/inventory/variables/${id}`, { name, values });
  }

  deleteVariable(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`/inventory/variables/${id}`);
  }

  // Transfers
  getTransfers(): Observable<InventoryTransfer[]> {
    return this.http
      .get<{ data?: InventoryTransfer[]; transfers?: InventoryTransfer[] }>('/inventory/transfers')
      .pipe(map(r => r?.data ?? r?.transfers ?? []));
  }

  createTransfer(payload: CreateTransferPayload): Observable<InventoryTransfer> {
    return this.http
      .post<{ data: InventoryTransfer }>('/inventory/transfers', payload)
      .pipe(map(r => r.data));
  }

  updateTransferStatus(id: string, status: TransferStatus): Observable<InventoryTransfer> {
    return this.http
      .put<{ data: InventoryTransfer }>(`/inventory/transfers/${id}`, { status })
      .pipe(map(r => r.data));
  }

  // Adjustments
  getAdjustments(): Observable<InventoryAdjustment[]> {
    return this.http
      .get<{ data?: InventoryAdjustment[]; adjustments?: InventoryAdjustment[] }>('/inventory/adjustments')
      .pipe(map(r => r?.data ?? r?.adjustments ?? []));
  }

  createAdjustment(payload: CreateAdjustmentPayload): Observable<InventoryAdjustment> {
    return this.http
      .post<{ data: InventoryAdjustment }>('/inventory/adjustments', payload)
      .pipe(map(r => r.data));
  }

  // Report
  getReport(): Observable<InventoryReport> {
    return this.http.get<{ data: InventoryReport }>('/inventory/report').pipe(map(r => r.data));
  }

  // Lookups
  getProducts(): Observable<OpsProduct[]> {
    return this.http.get<OpsProduct[]>('/inventory/products').pipe(map(r => (Array.isArray(r) ? r : [])));
  }

  getWarehouses(): Observable<OpsLocation[]> {
    return this.http.get<{ warehouses?: OpsLocation[] }>('/warehouses').pipe(map(r => r?.warehouses ?? []));
  }

  getBranches(): Observable<OpsLocation[]> {
    return this.http.get<{ branches?: OpsLocation[] }>('/settings/branches').pipe(map(r => r?.branches ?? []));
  }
}

/** Minimal CSV parser supporting quoted fields. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(f => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f.trim() !== '')) rows.push(row);
  return rows;
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>): void {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
