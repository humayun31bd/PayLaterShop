import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

// ---------- Quotations (RFQ) ----------

export type QuotationStatus = 'DRAFT' | 'SUBMITTED' | 'ACCEPTED' | 'REJECTED';

export interface SupplierQuotationItem {
  id?: string;
  quotationId?: string;
  productId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
}

export interface SupplierQuotation {
  id: string;
  tenantId: string;
  supplierId: string;
  supplierName: string;
  quotationNumber: string;
  supplierRefNo: string | null;
  documentUrl: string | null;
  issueDate: string;
  validUntil: string | null;
  subtotalAmount: string;
  totalVatAmount: string;
  totalAmount: string;
  status: string;
  remarks: string;
  createdAt: string;
  items: SupplierQuotationItem[];
}

export interface QuotationItemPayload {
  productId?: string | null;
  sku?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  subtotalAmount?: number;
  vatAmount?: number;
  totalAmount?: number;
}

export interface CreateQuotationPayload {
  supplierId: string;
  supplierName?: string;
  quotationNumber?: string;
  supplierRefNo?: string;
  documentUrl?: string | null;
  issueDate?: string;
  validUntil?: string;
  remarks?: string;
  status?: string;
  items: QuotationItemPayload[];
}

export interface UpdateQuotationPayload {
  status?: string;
  remarks?: string;
  validUntil?: string;
  supplierRefNo?: string;
  documentUrl?: string;
}

// ---------- Comparative statements (CS) ----------

export interface CsItem {
  id: string;
  csId: string;
  quotationId: string;
  supplierId: string | null;
  supplierName: string;
  quotationNumber: string;
  quotedAmount: string;
  totalAmount: string;
  deliveryLeadDays: number;
  score: number;
  financialScore: number;
  deliveryScore: number;
  technicalScore: number;
  compositeScore: number;
  rank: number;
  isLowestPrice: boolean;
  isHighestScore: boolean;
  isSelected: boolean;
  isWinningBid: boolean;
}

export interface LineItemBid {
  quotationId: string;
  supplierId: string;
  supplierName: string;
  quotationNumber: string;
  unitPrice: number;
  quantity: number;
  totalAmount: number;
  isLowestPrice: boolean;
}

export interface LineItemMatrixRow {
  key: string;
  productId: string | null;
  productName: string;
  description: string;
  quantity: number;
  lowestUnitPrice: number;
  highestUnitPrice: number;
  lowestSupplierName: string;
  lowestQuotationId: string;
  lowestSupplierId: string;
  variancePercent: number;
  potentialSavings: number;
  supplierBids: Record<string, LineItemBid>;
}

export interface LineItemMatrixSummary {
  totalItems: number;
  cherryPickTotal: number;
  singleSupplierTotals: Record<string, { supplierName: string; total: number }>;
  potentialSavingsVsHighest: number;
  potentialSavingsPercent: number;
}

export interface ComparativeLineItemMatrix {
  rows: LineItemMatrixRow[];
  summary: LineItemMatrixSummary | null;
}

export interface CsPurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  totalAmount: string;
  status: string;
  issueDate: string | number | null;
  createdAt: string;
}

export interface ComparativeStatement {
  id: string;
  csNumber: string;
  title: string;
  status: string;
  winningQuotationId: string | null;
  winnerQuotationId: string | null;
  winnerSupplierId: string | null;
  winnerSupplierName: string | null;
  remarks: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  items: CsItem[];
  lineItemMatrix: ComparativeLineItemMatrix | null;
  purchaseOrders: CsPurchaseOrder[];
}

export interface CreateCsBidInput {
  quotationId: string;
  supplierId: string;
  supplierName: string;
  quotationNumber: string;
  quotedAmount: string;
  deliveryLeadDays: number;
  score: number;
  isSelected: boolean;
}

export interface CreateCsPayload {
  title: string;
  status: string;
  quotationIds: string[];
  items: CreateCsBidInput[];
  remarks: string;
}

export interface ApproveCsPayload {
  status?: string;
  awardMode: 'SINGLE' | 'SPLIT';
  winningQuotationId?: string | null;
  remarks?: string;
}

// ---------- Lookups ----------

export interface QuotationSupplierLookup {
  id: string;
  name: string;
  vatNumber?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface QuotationProductLookup {
  id: string;
  name: string;
  sku?: string | null;
  price?: string | number | null;
  costPrice?: string | number | null;
}

@Injectable({ providedIn: 'root' })
export class ProcurementQuotationsService {
  private http = inject(HttpClient);

  getQuotations(): Observable<SupplierQuotation[]> {
    return this.http
      .get<{ quotations?: SupplierQuotation[]; data?: SupplierQuotation[] }>('/procurement/quotations')
      .pipe(map(r => r.quotations ?? r.data ?? []));
  }

  getQuotation(id: string): Observable<SupplierQuotation> {
    return this.http
      .get<{ quotation: SupplierQuotation }>(`/procurement/quotations/${id}`)
      .pipe(map(r => r.quotation));
  }

  createQuotation(payload: CreateQuotationPayload): Observable<SupplierQuotation> {
    return this.http
      .post<{ quotation: SupplierQuotation }>('/procurement/quotations', payload)
      .pipe(map(r => r.quotation));
  }

  updateQuotation(id: string, payload: UpdateQuotationPayload): Observable<SupplierQuotation> {
    return this.http
      .put<{ quotation: SupplierQuotation }>(`/procurement/quotations/${id}`, payload)
      .pipe(map(r => r.quotation));
  }

  deleteQuotation(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`/procurement/quotations/${id}`);
  }

  getComparativeStatements(): Observable<ComparativeStatement[]> {
    return this.http
      .get<{ csStatements?: ComparativeStatement[]; data?: ComparativeStatement[] }>('/procurement/cs')
      .pipe(map(r => r.csStatements ?? r.data ?? []));
  }

  getComparativeStatement(id: string): Observable<ComparativeStatement> {
    return this.http
      .get<{ cs: ComparativeStatement }>(`/procurement/cs/${id}`)
      .pipe(map(r => r.cs));
  }

  createComparativeStatement(payload: CreateCsPayload): Observable<ComparativeStatement> {
    return this.http
      .post<{ cs: ComparativeStatement }>('/procurement/cs', payload)
      .pipe(map(r => r.cs));
  }

  approveComparativeStatement(csId: string, payload: ApproveCsPayload): Observable<unknown> {
    return this.http.put<unknown>(`/procurement/cs/${csId}`, { status: 'APPROVED', ...payload });
  }

  getSuppliers(): Observable<QuotationSupplierLookup[]> {
    return this.http.get<QuotationSupplierLookup[]>('/suppliers');
  }

  getProducts(): Observable<QuotationProductLookup[]> {
    return this.http.get<QuotationProductLookup[]>('/inventory/products');
  }
}

/** Mirrors ProcurementDocumentFormatter.formatSupplierCode from the Flutter app. */
export function formatSupplierCode(supplierId: string | null | undefined): string {
  const trimmed = (supplierId ?? '').trim();
  if (!trimmed) return 'SUP-001';
  if (trimmed.toUpperCase().startsWith('SUP-')) return trimmed.toUpperCase();
  if (trimmed.length > 20 && trimmed.includes('-')) return `SUP-${trimmed.split('-')[0].toUpperCase()}`;
  if (trimmed.length <= 12 && !trimmed.includes('-')) return `SUP-${trimmed.toUpperCase()}`;
  return trimmed.startsWith('SUP') ? trimmed.toUpperCase() : `SUP-${trimmed.toUpperCase()}`;
}

export function extractHttpError(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { error?: { error?: string; message?: string } | string; message?: string };
    if (typeof e.error === 'string') return e.error;
    if (e.error?.error) return e.error.error;
    if (e.error?.message) return e.error.message;
    if (e.message) return e.message;
  }
  return String(err);
}
