import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { CheckboxModule } from 'primeng/checkbox';
import { MessageService } from 'primeng/api';
import { SuppliersService } from '../../../core/services/suppliers.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import {
  GoodsReceivedNote,
  GrnItem,
  SupplierOpsService,
  SupplierReturn,
} from '../../../core/services/supplier-ops.service';
import { Supplier } from '../../../core/models/parties.models';

export interface DebitNoteItemDraft {
  key: number;
  productId: string | null;
  grnNumber: string | null;
  poNumber: string | null;
  description: string;
  quantity: string;
  unitPrice: string;
  reason: string;
}

interface GrnCandidate {
  key: string;
  grn: GoodsReceivedNote;
  item: GrnItem;
  selected: boolean;
  qty: string;
  reason: string;
}

const toNum = (v: string): number => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

export const draftSubtotal = (d: DebitNoteItemDraft): number => toNum(d.quantity) * toNum(d.unitPrice);
export const draftVat = (d: DebitNoteItemDraft, rate = 0.15): number => draftSubtotal(d) * rate;
export const draftTotal = (d: DebitNoteItemDraft, rate = 0.15): number => draftSubtotal(d) + draftVat(d, rate);

/** Port of Flutter CreateDebitNoteDialog (+ GRN item picker + supplier search modal). */
@Component({
  selector: 'app-create-debit-note-dialog',
  imports: [DecimalPipe, FormsModule, DialogModule, ButtonModule, InputTextModule, SelectModule, TextareaModule, CheckboxModule],
  templateUrl: './create-debit-note-dialog.component.html',
  styleUrls: ['./create-debit-note-dialog.component.scss']
})
export class CreateDebitNoteDialogComponent {
  private ops = inject(SupplierOpsService);
  private suppliersApi = inject(SuppliersService);
  tenantSettings = inject(TenantSettingsService);
  private toast = inject(MessageService);

  readonly visible = model(false);
  readonly initialSupplier = input<Supplier | null>(null);
  readonly returnCreated = output<SupplierReturn>();

  readonly suppliers = signal<Supplier[]>([]);
  readonly selectedSupplier = signal<Supplier | null>(null);
  readonly debitNoteNumber = signal('');
  readonly returnNumber = signal('');
  readonly billRef = signal('');
  readonly remarks = signal('');
  readonly overallReason = signal('DEFECTIVE');
  readonly items = signal<DebitNoteItemDraft[]>([]);
  readonly submitting = signal(false);
  private keySeq = 0;
  private returnDate = '';

  // supplier modal
  readonly supplierModalOpen = signal(false);
  readonly supplierSearch = signal('');
  readonly filteredSuppliers = computed(() => {
    const q = this.supplierSearch().toLowerCase().trim();
    return this.suppliers().filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        (s.vatNumber ?? '').toLowerCase().includes(q) ||
        (s.phoneNumber ?? '').toLowerCase().includes(q) ||
        (s.category ?? '').toLowerCase().includes(q),
    );
  });

  // GRN picker
  readonly grnPickerOpen = signal(false);
  readonly grnLoading = signal(false);
  readonly grnError = signal<string | null>(null);
  readonly candidates = signal<GrnCandidate[]>([]);
  readonly grnSearch = signal('');
  readonly grnFilter = signal('ALL');
  readonly uniqueGrnNumbers = computed(() => [...new Set(this.candidates().map((c) => c.grn.grnNumber))]);
  readonly grnFilterOptions = computed(() => [
    { label: 'All GRNs', value: 'ALL' },
    ...this.uniqueGrnNumbers().map((g) => ({ label: g, value: g })),
  ]);
  readonly filteredCandidates = computed(() => {
    const q = this.grnSearch().trim().toLowerCase();
    const f = this.grnFilter();
    return this.candidates().filter((c) => {
      const matchSearch =
        !q ||
        c.item.description.toLowerCase().includes(q) ||
        c.grn.grnNumber.toLowerCase().includes(q) ||
        (c.grn.poNumber ?? '').toLowerCase().includes(q);
      return matchSearch && (f === 'ALL' || c.grn.grnNumber === f);
    });
  });
  readonly selectedCandidateCount = computed(() => this.candidates().filter((c) => c.selected).length);

  readonly supplierOptions = computed(() => [
    { label: '-- Select Supplier --', value: null as string | null },
    ...this.suppliers().map((s) => ({ label: s.name, value: s.id as string | null })),
  ]);

  readonly reasonOptions = [
    { value: 'DEFECTIVE', label: 'Defective Product' },
    { value: 'DAMAGED_GOODS', label: 'Damaged Goods' },
    { value: 'WRONG_ITEM', label: 'Wrong Item Delivered' },
    { value: 'OVER_DELIVERY', label: 'Over Delivery' },
    { value: 'PRICE_DIFFERENCE', label: 'Pricing Discrepancy' },
    { value: 'QUALITY_REJECT', label: 'QC Inspection Rejected' },
  ];
  readonly lineReasonOptions = [
    { value: 'DEFECTIVE', label: 'Defective' },
    { value: 'DAMAGED_GOODS', label: 'Damaged' },
    { value: 'WRONG_ITEM', label: 'Wrong Item' },
    { value: 'OVER_DELIVERY', label: 'Over Qty' },
  ];

  readonly grossSubtotal = computed(() => this.items().reduce((s, i) => s + draftSubtotal(i), 0));
  readonly totalVat = computed(() => this.items().reduce((s, i) => s + draftVat(i, this.tenantSettings.taxRate() / 100), 0));
  readonly grandTotal = computed(() => this.items().reduce((s, i) => s + draftTotal(i, this.tenantSettings.taxRate() / 100), 0));

  readonly subtotalOf = draftSubtotal;
  vatOf(d: DebitNoteItemDraft): number { return draftVat(d, this.tenantSettings.taxRate() / 100); }
  totalOf(d: DebitNoteItemDraft): number { return draftTotal(d, this.tenantSettings.taxRate() / 100); }

  /** Called by p-dialog (onShow): reset form, generate numbers, load suppliers. */
  onShow(): void {
    const ts = Date.now().toString().substring(7);
    this.debitNoteNumber.set(`DN-2026-${ts}`);
    this.returnNumber.set(`PRN-2026-${ts}`);
    this.billRef.set('');
    this.remarks.set('');
    this.overallReason.set('DEFECTIVE');
    this.items.set([]);
    this.returnDate = new Date().toISOString();
    this.selectedSupplier.set(this.initialSupplier());
    this.suppliersApi.getSuppliers().subscribe({
      next: (list) => this.suppliers.set(list ?? []),
      error: () => this.suppliers.set([]),
    });
  }

  close(): void {
    if (!this.submitting()) this.visible.set(false);
  }

  // --- supplier selection ---
  selectSupplierById(id: string | null): void {
    const s = this.suppliers().find((x) => x.id === id) ?? null;
    this.selectedSupplier.set(s);
    if (this.items().length) this.items.set([]);
  }

  openSupplierModal(): void {
    this.supplierSearch.set('');
    this.supplierModalOpen.set(true);
  }

  pickSupplier(s: Supplier): void {
    if (s.id !== this.selectedSupplier()?.id) {
      this.selectedSupplier.set(s);
      if (this.items().length) this.items.set([]);
    }
    this.supplierModalOpen.set(false);
  }

  // --- items ---
  setOverallReason(r: string): void {
    this.overallReason.set(r);
    this.items.update((list) => list.map((i) => ({ ...i, reason: r })));
  }

  addManualItem(): void {
    this.items.update((list) => [
      ...list,
      {
        key: ++this.keySeq,
        productId: null,
        grnNumber: null,
        poNumber: null,
        description: 'Manual Return Item',
        quantity: '1',
        unitPrice: '100',
        reason: this.overallReason(),
      },
    ]);
  }

  updateItem(key: number, patch: Partial<DebitNoteItemDraft>): void {
    this.items.update((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  removeItem(key: number): void {
    this.items.update((list) => list.filter((i) => i.key !== key));
  }

  // --- GRN picker ---
  openGrnPicker(): void {
    const supplier = this.selectedSupplier();
    if (!supplier) {
      this.toast.add({
        severity: 'warn',
        summary: 'Supplier required',
        detail: 'Please select a supplier first to load their Goods Received Notes (GRNs)',
      });
      return;
    }
    this.grnSearch.set('');
    this.grnFilter.set('ALL');
    this.candidates.set([]);
    this.grnError.set(null);
    this.grnLoading.set(true);
    this.grnPickerOpen.set(true);
    this.ops.getGoodsReceivedNotes().subscribe({
      next: (grns) => {
        const list: GrnCandidate[] = [];
        for (const grn of grns.filter((g) => g.supplierId === supplier.id)) {
          for (const item of grn.items) {
            list.push({ key: `${grn.id}:${item.id}`, grn, item, selected: true, qty: String(item.receivedQuantity), reason: 'DEFECTIVE' });
          }
        }
        this.candidates.set(list);
        this.grnLoading.set(false);
      },
      error: (e: unknown) => {
        this.grnError.set((e as Error)?.message ?? 'Failed to load GRNs');
        this.grnLoading.set(false);
      },
    });
  }

  updateCandidate(key: string, patch: Partial<GrnCandidate>): void {
    this.candidates.update((list) => list.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  }

  setAllCandidates(selected: boolean): void {
    this.candidates.update((list) => list.map((c) => ({ ...c, selected })));
  }

  importSelected(): void {
    const selected = this.candidates().filter((c) => c.selected);
    if (!selected.length) {
      this.toast.add({ severity: 'warn', summary: 'Nothing selected', detail: 'Please select at least one item' });
      return;
    }
    const drafts: DebitNoteItemDraft[] = selected.map((c) => {
      const q = parseFloat(c.qty);
      const qty = Number.isFinite(q) && q > 0 ? q : c.item.receivedQuantity;
      return {
        key: ++this.keySeq,
        productId: c.item.productId,
        grnNumber: c.grn.grnNumber,
        poNumber: c.grn.poNumber,
        description: `${c.item.description} (GRN: ${c.grn.grnNumber})`,
        quantity: String(qty),
        unitPrice: String(c.item.unitPrice),
        reason: c.reason,
      };
    });
    this.items.update((list) => [...list, ...drafts]);
    if (!this.billRef() && drafts[0]?.grnNumber) this.billRef.set(drafts[0].grnNumber);
    this.grnPickerOpen.set(false);
  }

  // --- submit ---
  submit(): void {
    const supplier = this.selectedSupplier();
    if (!supplier) {
      this.toast.add({ severity: 'error', summary: 'Validation', detail: 'Please select a supplier' });
      return;
    }
    const items = this.items();
    if (!items.length) {
      this.toast.add({ severity: 'error', summary: 'Validation', detail: 'Please add at least one line item from GRN or manually' });
      return;
    }
    const bad = items.find((i) => toNum(i.quantity) <= 0);
    if (bad) {
      this.toast.add({
        severity: 'error',
        summary: 'Validation',
        detail: `Return quantity must be greater than zero for: ${bad.description}`,
      });
      return;
    }

    this.submitting.set(true);
    const now = new Date();
    const returnId = `ret-${now.getTime()}`;
    const payload: SupplierReturn = {
      id: returnId,
      tenantId: '',
      returnNumber: this.returnNumber().trim(),
      debitNoteNumber: this.debitNoteNumber().trim(),
      supplierId: supplier.id,
      supplierName: supplier.name,
      billNumber: this.billRef().trim() || null,
      returnDate: this.returnDate || now.toISOString(),
      reason: this.overallReason(),
      subtotalAmount: this.grossSubtotal(),
      vatAmount: this.totalVat(),
      totalAmount: this.grandTotal(),
      status: 'APPROVED',
      refundStatus: 'PENDING',
      remarks: this.remarks().trim(),
      createdAt: now.toISOString(),
      items: items.map((d, idx) => ({
        id: `item-${returnId}-${idx}`,
        productId: d.productId,
        itemDescription: d.description.trim(),
        unitPrice: toNum(d.unitPrice),
        quantity: toNum(d.quantity),
        vatRate: this.tenantSettings.taxRate(),
        vatAmount: draftVat(d, this.tenantSettings.taxRate() / 100),
        totalAmount: draftTotal(d, this.tenantSettings.taxRate() / 100),
        reason: d.reason,
      })),
    };

    this.ops.createSupplierReturn(payload).subscribe({
      next: (created) => {
        const result = created ?? payload;
        this.returnCreated.emit(result);
        this.submitting.set(false);
        this.visible.set(false);
        this.toast.add({
          severity: 'success',
          summary: 'Debit Note',
          detail: `Debit Note issued and approved successfully (${result.debitNoteNumber})`,
        });
      },
      error: (e: unknown) => {
        this.submitting.set(false);
        const msg = (e as { error?: { error?: string } })?.error?.error ?? (e as Error)?.message ?? 'Unknown error';
        this.toast.add({ severity: 'error', summary: 'Error', detail: `Failed to save debit note: ${msg}` });
      },
    });
  }
}
