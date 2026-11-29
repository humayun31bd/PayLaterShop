import { Component, computed, inject, signal, OnInit } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { SupplierOpsService, SupplierReturn } from '../../../core/services/supplier-ops.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { CreateDebitNoteDialogComponent } from './create-debit-note-dialog.component';

const daysAgo = (d: number): string => new Date(Date.now() - d * 86400000).toISOString();

/** Sample data shown only when the backend is unreachable (mirrors the Flutter fallback). */
const SAMPLE_RETURNS: SupplierReturn[] = [
  {
    id: 'ret-101', tenantId: '', returnNumber: 'PRN-2026-0041', debitNoteNumber: 'DN-2026-0041', supplierId: 'sup-01',
    supplierName: 'Al-Marai Dairy & Foodstuffs Co.', originalBillId: 'bill-889', billNumber: 'BILL-2026-9912',
    returnDate: daysAgo(3), reason: 'DEFECTIVE', subtotalAmount: 1800, vatAmount: 270, totalAmount: 2070,
    status: 'APPROVED', refundStatus: 'PENDING', remarks: 'Returned 12 crates of expired yogurt cartons during inbound QC check',
    createdAt: daysAgo(3),
    items: [
      { id: 'item-1', itemDescription: 'Al-Marai Fresh Milk 2L (Batch #9921)', unitPrice: 15, quantity: 80, vatRate: 15, vatAmount: 180, totalAmount: 1380, reason: 'SHORT_EXPIRY' },
      { id: 'item-2', itemDescription: 'Greek Yogurt Plain 500g', unitPrice: 10, quantity: 60, vatRate: 15, vatAmount: 90, totalAmount: 690, reason: 'PACKAGING_DAMAGED' },
    ],
  },
  {
    id: 'ret-102', tenantId: '', returnNumber: 'PRN-2026-0038', debitNoteNumber: 'DN-2026-0038', supplierId: 'sup-02',
    supplierName: 'Saudi Electronics & Industrial Automation', originalBillId: 'bill-772', billNumber: 'BILL-2026-4401',
    returnDate: daysAgo(8), reason: 'DAMAGED_GOODS', subtotalAmount: 4500, vatAmount: 675, totalAmount: 5175,
    status: 'REFUNDED', refundStatus: 'CREDITED_TO_ACCOUNT', remarks: 'Defective barcode scanner sensors replaced under warranty terms',
    createdAt: daysAgo(8),
    items: [
      { id: 'item-3', itemDescription: 'Zebra Handheld Laser Scanner 2D', unitPrice: 1500, quantity: 3, vatRate: 15, vatAmount: 675, totalAmount: 5175, reason: 'DEFECTIVE_BOARD' },
    ],
  },
  {
    id: 'ret-103', tenantId: '', returnNumber: 'PRN-2026-0029', debitNoteNumber: 'DN-2026-0029', supplierId: 'sup-03',
    supplierName: 'Global Logistics & Freight Co.', originalBillId: 'bill-610', billNumber: 'BILL-2026-3310',
    returnDate: daysAgo(15), reason: 'WRONG_ITEM', subtotalAmount: 3200, vatAmount: 480, totalAmount: 3680,
    status: 'DRAFT', refundStatus: 'PENDING', remarks: 'Incorrect pallets dispatched to Dammam warehouse branch',
    createdAt: daysAgo(15),
    items: [
      { id: 'item-4', itemDescription: 'Heavy Duty Wooden Pallets 120x100cm', unitPrice: 80, quantity: 40, vatRate: 15, vatAmount: 480, totalAmount: 3680, reason: 'SPECIFICATION_MISMATCH' },
    ],
  },
];

/** Port of Flutter SupplierReturnsScreen: KPIs, search/filter, table/card views, ZATCA debit note view, create dialog. */
@Component({
  selector: 'app-supplier-returns',
  imports: [DecimalPipe, FormsModule, ButtonModule, InputTextModule, SelectModule, DialogModule, TooltipModule, CreateDebitNoteDialogComponent],
  templateUrl: './supplier-returns.component.html',
  styleUrls: ['./supplier-returns.component.scss']
})
export class SupplierReturnsComponent implements OnInit {
  private ops = inject(SupplierOpsService);
  private toast = inject(MessageService);
  tenantSettings = inject(TenantSettingsService);

  readonly returns = signal<SupplierReturn[]>([]);
  readonly loading = signal(false);
  readonly usingSample = signal(false);
  readonly search = signal('');
  readonly statusFilter = signal('ALL');
  readonly reasonFilter = signal('ALL');
  readonly cardView = signal(false);
  readonly createOpen = signal(false);
  readonly viewing = signal<SupplierReturn | null>(null);

  readonly statusOptions = [
    { label: 'All Statuses', value: 'ALL' },
    { label: 'Approved', value: 'APPROVED' },
    { label: 'Refunded', value: 'REFUNDED' },
    { label: 'Draft', value: 'DRAFT' },
  ];
  readonly reasonOptions = [
    { label: 'All Reasons', value: 'ALL' },
    { label: 'Defective Goods', value: 'DEFECTIVE' },
    { label: 'Damaged Goods', value: 'DAMAGED_GOODS' },
    { label: 'Wrong Item', value: 'WRONG_ITEM' },
  ];

  readonly filtered = computed(() => {
    const q = this.search().toLowerCase().trim();
    const st = this.statusFilter();
    const rs = this.reasonFilter();
    return this.returns().filter((r) => {
      const matchesSearch =
        !q ||
        r.returnNumber.toLowerCase().includes(q) ||
        r.debitNoteNumber.toLowerCase().includes(q) ||
        r.supplierName.toLowerCase().includes(q) ||
        (r.billNumber ?? '').toLowerCase().includes(q);
      return matchesSearch && (st === 'ALL' || r.status === st) && (rs === 'ALL' || r.reason === rs);
    });
  });

  readonly totalReturnValue = computed(() => this.returns().reduce((s, r) => s + r.totalAmount, 0));
  readonly approvedCount = computed(() => this.returns().filter((r) => r.status === 'APPROVED' || r.status === 'REFUNDED').length);
  readonly pendingRefundCount = computed(() => this.returns().filter((r) => r.refundStatus === 'PENDING').length);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.ops.getSupplierReturns().subscribe({
      next: (list) => {
        this.returns.set(list);
        this.usingSample.set(false);
        this.loading.set(false);
      },
      error: () => {
        // Fallback to sample data if the backend is unavailable (same as Flutter).
        this.returns.set(SAMPLE_RETURNS);
        this.usingSample.set(true);
        this.loading.set(false);
      },
    });
  }

  onCreated(r: SupplierReturn): void {
    this.returns.update((list) => [r, ...list]);
  }

  dateOnly(v: string): string {
    return v && v.length >= 10 ? v.substring(0, 10) : v;
  }

  humanize(v: string): string {
    return v.replaceAll('_', ' ');
  }

  statusClass(status: string): string {
    switch (status) {
      case 'APPROVED':
        return 'status-approved';
      case 'REFUNDED':
        return 'status-refunded';
      case 'DRAFT':
        return 'status-draft';
      default:
        return '';
    }
  }

  printDebitNote(): void {
    this.toast.add({ severity: 'info', summary: 'Debit Note', detail: 'Debit Note sent to PDF printer' });
    setTimeout(() => window.print(), 50);
  }
}
