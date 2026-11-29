import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, map, of } from 'rxjs';

// ---------- Models (mirror backend /procurement/* and /purchases responses) ----------

export interface PurchaseOrderItem {
  id?: string;
  poId?: string;
  productId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
}

export type PoStatus = 'ISSUED' | 'PARTIAL_RECEIVED' | 'RECEIVED' | 'COMPLETED' | 'CANCELLED' | string;

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  supplierPhone?: string | null;
  supplierEmail?: string | null;
  supplierAddress?: string | null;
  supplierTaxNumber?: string | null;
  csId?: string | null;
  quotationId?: string | null;
  status: PoStatus;
  issueDate: string;
  expectedDeliveryDate?: string | null;
  subtotalAmount: string;
  vatAmount: string;
  totalAmount: string;
  currency: string;
  notes?: string;
  createdAt: string;
  items: PurchaseOrderItem[];
}

export interface CreatePurchaseOrderPayload {
  poNumber?: string;
  supplierId: string;
  supplierName?: string;
  issueDate?: string;
  expectedDeliveryDate?: string | null;
  notes?: string;
  status?: string;
  csId?: string | null;
  quotationId?: string | null;
  items: { productId?: string | null; description: string; quantity: number; unitPrice: number; vatRate: number }[];
}

export interface GrnItem {
  id?: string;
  grnId?: string;
  productId?: string | null;
  description: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unitPrice: number;
}

export type GrnStatus = 'RECEIVED' | 'QC_PENDING' | 'QC_COMPLETED' | 'ACCEPTED' | 'REJECTED' | string;

export interface GoodsReceivedNote {
  id: string;
  tenantId: string;
  grnNumber: string;
  poId?: string | null;
  poNumber?: string | null;
  supplierId: string;
  supplierName: string;
  supplierPhone?: string;
  supplierEmail?: string;
  supplierAddress?: string;
  supplierTaxNumber?: string;
  warehouseId?: string | null;
  receivedDate: string;
  status: GrnStatus;
  deliveryNoteNumber?: string;
  remarks?: string;
  createdAt: string;
  items: GrnItem[];
}

export interface CreateGrnPayload {
  grnNumber?: string;
  poId?: string | null;
  poNumber?: string | null;
  supplierId: string;
  warehouseId?: string | null;
  receivedDate?: string;
  deliveryNoteNumber?: string;
  remarks?: string;
  items: { productId?: string | null; description: string; orderedQuantity: number; receivedQuantity: number; unitPrice: number }[];
}

export interface QcItem {
  id?: string;
  qcId?: string;
  description: string;
  receivedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
  exchangedQuantity: number;
  status: string;
  defectReason?: string;
}

export interface QualityCheckRecord {
  id: string;
  tenantId: string;
  qcNumber: string;
  grnId: string;
  grnNumber: string;
  inspectorName: string;
  checkDate: string;
  overallStatus: 'PASSED' | 'PARTIAL_PASSED' | 'FAILED' | string;
  totalReceived: number;
  totalAccepted: number;
  totalRejected: number;
  totalExchanged: number;
  remarks?: string;
  createdAt: string;
  items: QcItem[];
}

export interface CreateQcPayload {
  qcNumber?: string;
  grnId: string;
  grnNumber?: string;
  inspectorName?: string;
  checkDate?: string;
  remarks?: string;
  items: {
    description: string;
    receivedQuantity: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
    exchangedQuantity: number;
    defectReason?: string;
  }[];
}

export interface PurchaseLineItem {
  id?: string;
  productId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
}

export type PaymentStatus = 'UNPAID' | 'PAID' | 'PARTIAL';

export interface PurchaseInvoice {
  id: string;
  tenantId?: string;
  supplierId: string;
  supplierName?: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate?: string | null;
  subtotalAmount: string;
  totalVatAmount: string;
  totalAmount: string;
  paymentStatus: PaymentStatus | string;
  createdAt: string;
  lineItems: PurchaseLineItem[];
}

export interface CreatePurchasePayload {
  supplierId: string;
  supplierName?: string;
  invoiceNumber: string;
  issueDate?: string;
  dueDate?: string | null;
  subtotalAmount: string | number;
  totalVatAmount: string | number;
  totalAmount: string | number;
  paymentStatus?: PaymentStatus;
  currency?: string;
  exchangeRate?: number;
  lineItems: {
    productId?: string | null;
    description: string;
    quantity: string | number;
    unitPrice: string | number;
    vatRate: string | number;
    subtotalAmount: string | number;
    vatAmount: string | number;
    totalAmount: string | number;
  }[];
}

export type UpdatePurchasePayload = Partial<
  Pick<CreatePurchasePayload, 'supplierId' | 'invoiceNumber' | 'issueDate' | 'dueDate' | 'subtotalAmount' | 'totalVatAmount' | 'totalAmount' | 'paymentStatus'>
>;

export type ProcurementDocType = 'RFQ' | 'CS' | 'PO' | 'GRN' | 'QC' | 'BILL' | 'PB' | 'SR';

interface Envelope<T> {
  success?: boolean;
  data?: T;
  [k: string]: unknown;
}

function unwrapList<T>(res: unknown, altKey: string): T[] {
  if (Array.isArray(res)) return res as T[];
  const env = res as Envelope<T[]> | null;
  const list = env?.data ?? (env?.[altKey] as T[] | undefined);
  return Array.isArray(list) ? list : [];
}

function unwrapOne<T>(res: unknown, altKey?: string): T {
  const env = res as Envelope<T>;
  if (env && typeof env === 'object' && 'data' in env && env.data) return env.data;
  if (altKey && env?.[altKey]) return env[altKey] as T;
  return res as T;
}

@Injectable({ providedIn: 'root' })
export class ProcurementService {
  private http = inject(HttpClient);

  // ---- Purchase Orders ----
  getPurchaseOrders(): Observable<PurchaseOrder[]> {
    return this.http.get<unknown>('/procurement/orders').pipe(map((r) => unwrapList<PurchaseOrder>(r, 'orders')));
  }
  getPurchaseOrder(id: string): Observable<PurchaseOrder> {
    return this.http.get<unknown>(`/procurement/orders/${id}`).pipe(map((r) => unwrapOne<PurchaseOrder>(r, 'po')));
  }
  createPurchaseOrder(payload: CreatePurchaseOrderPayload): Observable<PurchaseOrder> {
    return this.http.post<unknown>('/procurement/orders', payload).pipe(map((r) => unwrapOne<PurchaseOrder>(r)));
  }
  updatePurchaseOrder(
    id: string,
    payload: { status?: string; expectedDeliveryDate?: string | null; notes?: string },
  ): Observable<PurchaseOrder> {
    return this.http.put<unknown>(`/procurement/orders/${id}`, payload).pipe(map((r) => unwrapOne<PurchaseOrder>(r, 'po')));
  }
  deletePurchaseOrder(id: string): Observable<unknown> {
    return this.http.delete(`/procurement/orders/${id}`);
  }

  // ---- Goods Received Notes ----
  getGoodsReceivedNotes(): Observable<GoodsReceivedNote[]> {
    return this.http.get<unknown>('/procurement/grn').pipe(map((r) => unwrapList<GoodsReceivedNote>(r, 'grnList')));
  }
  createGoodsReceivedNote(payload: CreateGrnPayload): Observable<GoodsReceivedNote> {
    return this.http.post<unknown>('/procurement/grn', payload).pipe(map((r) => unwrapOne<GoodsReceivedNote>(r)));
  }
  updateGoodsReceivedNote(
    id: string,
    payload: { status?: string; remarks?: string; deliveryNoteNumber?: string; receivedDate?: string; warehouseId?: string },
  ): Observable<GoodsReceivedNote> {
    return this.http.put<unknown>(`/procurement/grn/${id}`, payload).pipe(map((r) => unwrapOne<GoodsReceivedNote>(r)));
  }
  deleteGoodsReceivedNote(id: string): Observable<unknown> {
    return this.http.delete(`/procurement/grn/${id}`);
  }

  // ---- Quality Checks ----
  getQualityChecks(): Observable<QualityCheckRecord[]> {
    return this.http.get<unknown>('/procurement/qc').pipe(map((r) => unwrapList<QualityCheckRecord>(r, 'qcList')));
  }
  createQualityCheck(payload: CreateQcPayload): Observable<QualityCheckRecord> {
    return this.http.post<unknown>('/procurement/qc', payload).pipe(map((r) => unwrapOne<QualityCheckRecord>(r)));
  }

  // ---- Purchase invoices / requisitions (/purchases) ----
  getPurchases(): Observable<PurchaseInvoice[]> {
    return this.http.get<unknown>('/purchases').pipe(map((r) => unwrapList<PurchaseInvoice>(r, 'purchases')));
  }
  getPurchase(id: string): Observable<PurchaseInvoice> {
    return this.http.get<unknown>(`/purchases/${id}`).pipe(map((r) => unwrapOne<PurchaseInvoice>(r)));
  }
  createPurchase(payload: CreatePurchasePayload): Observable<PurchaseInvoice> {
    return this.http.post<unknown>('/purchases', payload).pipe(map((r) => unwrapOne<PurchaseInvoice>(r)));
  }
  updatePurchase(id: string, payload: UpdatePurchasePayload): Observable<PurchaseInvoice> {
    return this.http.put<unknown>(`/purchases/${id}`, payload).pipe(map((r) => unwrapOne<PurchaseInvoice>(r)));
  }
  deletePurchase(id: string): Observable<unknown> {
    return this.http.delete(`/purchases/${id}`);
  }

  // ---- Document sequences ----
  /** Peek (or reserve) the next document number. Falls back to a local pattern on failure. */
  fetchNextDocumentNumber(type: ProcurementDocType, reserve = false): Observable<string> {
    const params = new HttpParams().set('type', type).set('reserve', String(reserve));
    return this.http.get<{ documentNumber?: string; data?: { documentNumber?: string } }>('/procurement/sequences', { params }).pipe(
      map((r) => r.documentNumber || r.data?.documentNumber || fallbackDocNumber(type)),
      catchError(() => of(fallbackDocNumber(type))),
    );
  }
}

export function fallbackDocNumber(type: string): string {
  const d = new Date();
  const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${type}-${ds}-${String(Math.floor(Math.random() * 999999)).padStart(6, '0')}`;
}

// ---------- Shared helpers for procurement screens ----------

/** Minimal RFC4180-ish CSV parser (handles quoted fields, commas and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

export function toNum(v: unknown, def = 0): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : def;
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Opens a print window with a simple branded document layout. */
export function printHtmlDocument(title: string, bodyHtml: string): void {
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) return;
  w.document.write(`<!doctype html><html><head><title>${escapeHtml(title)}</title><style>
    body{font-family:Inter,Arial,sans-serif;color:#0f172a;padding:32px;font-size:12px}
    h1{font-size:20px;margin:0 0 4px} .muted{color:#64748b}
    table{width:100%;border-collapse:collapse;margin-top:16px} th,td{border:1px solid #e2e8f0;padding:6px 8px;text-align:left}
    th{background:#f1f5f9} .r{text-align:right} .grid{display:flex;gap:32px;margin-top:16px} .grid>div{flex:1}
    .tot{margin-top:12px;width:280px;margin-left:auto} .tot td{border:none}
  </style></head><body>${bodyHtml}<script>window.onload=()=>{window.print();}</script></body></html>`);
  w.document.close();
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
