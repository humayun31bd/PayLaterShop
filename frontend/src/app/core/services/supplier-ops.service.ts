import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { Supplier } from '../models/parties.models';

export interface SupplierAgingSummary {
  totalPayable: number;
  current0to30: number;
  days31to60: number;
  days61to90: number;
  days90Plus: number;
  totalBillsCount?: number;
}

export interface SupplierAgingBill {
  id: string;
  billNumber: string | null;
  issueDate: string | null;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  status: string | null;
  overdueDays: number;
}

export interface SupplierAgingResponse {
  success?: boolean;
  supplier: Supplier | null;
  agingSummary: SupplierAgingSummary;
  bills: SupplierAgingBill[];
}

export interface SupplierReturnItem {
  id: string;
  productId?: string | null;
  itemDescription: string;
  unitPrice: number;
  quantity: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  reason?: string | null;
}

export interface SupplierReturn {
  id: string;
  tenantId: string;
  returnNumber: string;
  debitNoteNumber: string;
  supplierId: string;
  supplierName: string;
  originalBillId?: string | null;
  billNumber?: string | null;
  returnDate: string;
  reason: string;
  subtotalAmount: number;
  vatAmount: number;
  totalAmount: number;
  status: string;
  refundStatus: string;
  remarks?: string | null;
  items: SupplierReturnItem[];
  createdAt: string;
}

export interface GrnItem {
  id: string;
  grnId: string;
  productId: string | null;
  description: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unitPrice: number;
}

export interface GoodsReceivedNote {
  id: string;
  grnNumber: string;
  poId: string | null;
  poNumber: string | null;
  supplierId: string;
  supplierName: string;
  receivedDate: string;
  status: string;
  items: GrnItem[];
}

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
};

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

export function parseSupplierReturn(json: Raw): SupplierReturn {
  const items = Array.isArray(json['items']) ? (json['items'] as Raw[]) : [];
  return {
    id: str(json['id']) ?? '',
    tenantId: str(json['tenantId']) ?? '',
    returnNumber: str(json['returnNumber']) ?? '',
    debitNoteNumber: str(json['debitNoteNumber']) ?? '',
    supplierId: str(json['supplierId']) ?? '',
    supplierName: str(json['supplierName']) ?? 'Supplier',
    originalBillId: str(json['originalBillId']),
    billNumber: str(json['billNumber']),
    returnDate: str(json['returnDate']) ?? '',
    reason: str(json['reason']) ?? 'DEFECTIVE',
    subtotalAmount: num(json['subtotalAmount']),
    vatAmount: num(json['vatAmount']),
    totalAmount: num(json['totalAmount']),
    status: str(json['status']) ?? 'DRAFT',
    refundStatus: str(json['refundStatus']) ?? 'PENDING',
    remarks: str(json['remarks']),
    createdAt: str(json['createdAt']) ?? '',
    items: items.map((i) => ({
      id: str(i['id']) ?? '',
      productId: str(i['productId']),
      itemDescription: str(i['itemDescription']) ?? 'Returned Item',
      unitPrice: num(i['unitPrice']),
      quantity: num(i['quantity'], 1),
      vatRate: num(i['vatRate'], 15),
      vatAmount: num(i['vatAmount']),
      totalAmount: num(i['totalAmount']),
      reason: str(i['reason']),
    })),
  };
}

/** Supplier detail (AP aging), purchase returns / debit notes and GRN lookup. */
@Injectable({ providedIn: 'root' })
export class SupplierOpsService {
  private http = inject(HttpClient);

  getSupplierAging(id: string): Observable<SupplierAgingResponse> {
    return this.http.get<Raw>(`/suppliers/${id}/aging`).pipe(
      map((r) => {
        const s = (r['agingSummary'] ?? {}) as Raw;
        const bills = Array.isArray(r['bills']) ? (r['bills'] as Raw[]) : [];
        return {
          success: r['success'] as boolean | undefined,
          supplier: (r['supplier'] as Supplier) ?? null,
          agingSummary: {
            totalPayable: num(s['totalPayable']),
            current0to30: num(s['current0to30']),
            days31to60: num(s['days31to60']),
            days61to90: num(s['days61to90']),
            days90Plus: num(s['days90Plus']),
            totalBillsCount: num(s['totalBillsCount']),
          },
          bills: bills.map((b) => ({
            id: str(b['id']) ?? '',
            billNumber: str(b['billNumber']),
            issueDate: str(b['issueDate']),
            dueDate: str(b['dueDate']),
            totalAmount: num(b['totalAmount']),
            paidAmount: num(b['paidAmount']),
            balanceAmount: num(b['balanceAmount']),
            status: str(b['status']),
            overdueDays: Math.trunc(num(b['overdueDays'])),
          })),
        };
      }),
    );
  }

  getSupplierReturns(): Observable<SupplierReturn[]> {
    return this.http.get<Raw>('/procurement/returns').pipe(
      map((r) => {
        const data = (r?.['data'] ?? r?.['returns'] ?? []) as Raw[];
        return Array.isArray(data) ? data.map(parseSupplierReturn) : [];
      }),
    );
  }

  createSupplierReturn(body: Partial<SupplierReturn>): Observable<SupplierReturn | null> {
    return this.http.post<Raw>('/procurement/returns', body).pipe(
      map((r) => {
        const d = (r?.['data'] ?? r?.['return']) as Raw | undefined;
        return d ? parseSupplierReturn(d) : null;
      }),
    );
  }

  getGoodsReceivedNotes(): Observable<GoodsReceivedNote[]> {
    return this.http.get<Raw>('/procurement/grn').pipe(
      map((r) => {
        const data = (r?.['data'] ?? r?.['grnList'] ?? []) as Raw[];
        if (!Array.isArray(data)) return [];
        return data.map((g) => ({
          id: str(g['id']) ?? '',
          grnNumber: str(g['grnNumber']) ?? '',
          poId: str(g['poId']),
          poNumber: str(g['poNumber']),
          supplierId: str(g['supplierId']) ?? '',
          supplierName: str(g['supplierName']) ?? '',
          receivedDate: str(g['receivedDate']) ?? '',
          status: str(g['status']) ?? '',
          items: (Array.isArray(g['items']) ? (g['items'] as Raw[]) : []).map((i) => ({
            id: str(i['id']) ?? '',
            grnId: str(i['grnId']) ?? '',
            productId: str(i['productId']),
            description: str(i['description']) ?? '',
            orderedQuantity: num(i['orderedQuantity']),
            receivedQuantity: num(i['receivedQuantity']),
            unitPrice: num(i['unitPrice']),
          })),
        }));
      }),
    );
  }
}
