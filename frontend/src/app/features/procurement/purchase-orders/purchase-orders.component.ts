import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TooltipModule } from 'primeng/tooltip';
import { ProcurementService, PurchaseOrder, csvCell, downloadTextFile, toNum } from '../../../core/services/procurement.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { DateRangeFilter, errMsg, inDateRange, poStatusTone } from '../procurement-utils';
import { IssuePurchaseOrderDialogComponent } from './issue-purchase-order-dialog.component';
import { PurchaseOrderDetailsDialogComponent, PO_STATUSES, printPurchaseOrder } from './purchase-order-details-dialog.component';
import { ReceiveGoodsDialogComponent } from '../goods-received/receive-goods-dialog.component';

type ViewMode = 'table' | 'cards';

@Component({
  selector: 'app-purchase-orders',
  imports: [
    FormsModule,
    DatePipe,
    DecimalPipe,
    TableModule,
    ButtonModule,
    InputTextModule,
    TooltipModule,
    IssuePurchaseOrderDialogComponent,
    PurchaseOrderDetailsDialogComponent,
    ReceiveGoodsDialogComponent,
  ],
  templateUrl: './purchase-orders.component.html',
  styleUrl: '../procurement-shared.scss',
})
export class PurchaseOrdersComponent implements OnInit {
  private procurement = inject(ProcurementService);
  tenantSettings = inject(TenantSettingsService);

  orders = signal<PurchaseOrder[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);

  search = signal('');
  status = signal('ALL');
  supplier = signal('ALL');
  dateRange = signal<DateRangeFilter>('ALL');
  view = signal<ViewMode>('table');

  issueOpen = signal(false);
  detailsOpen = signal(false);
  receiveOpen = signal(false);
  selected = signal<PurchaseOrder | null>(null);

  readonly statuses = PO_STATUSES;
  readonly dateRanges: { value: DateRangeFilter; label: string }[] = [
    { value: 'ALL', label: 'All Time' },
    { value: 'TODAY', label: 'Today' },
    { value: 'WEEK', label: 'This Week' },
    { value: 'MONTH', label: 'This Month' },
  ];

  supplierNames = computed(() => [...new Set(this.orders().map((o) => o.supplierName))].sort());

  filtered = computed(() => {
    const q = this.search().toLowerCase().trim();
    const st = this.status();
    const sup = this.supplier();
    const dr = this.dateRange();
    return this.orders().filter(
      (po) =>
        (!q ||
          po.poNumber.toLowerCase().includes(q) ||
          po.supplierName.toLowerCase().includes(q) ||
          po.items.some((i) => i.description.toLowerCase().includes(q))) &&
        (st === 'ALL' || po.status.toUpperCase() === st) &&
        (sup === 'ALL' || po.supplierName === sup) &&
        inDateRange(po.issueDate, dr),
    );
  });

  hasFilters = computed(() => !!this.search() || this.status() !== 'ALL' || this.supplier() !== 'ALL' || this.dateRange() !== 'ALL');

  totalCount = computed(() => this.orders().length);
  totalValue = computed(() => this.orders().reduce((s, o) => s + toNum(o.totalAmount), 0));
  issuedCount = computed(() => this.orders().filter((o) => o.status === 'ISSUED').length);
  receivedCount = computed(() => this.orders().filter((o) => o.status === 'RECEIVED' || o.status === 'COMPLETED').length);
  pendingValue = computed(() =>
    this.orders()
      .filter((o) => o.status === 'ISSUED' || o.status === 'PARTIAL_RECEIVED')
      .reduce((s, o) => s + toNum(o.totalAmount), 0),
  );

  tone = poStatusTone;
  num = toNum;

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.procurement.getPurchaseOrders().subscribe({
      next: (list) => {
        this.orders.set(list);
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(errMsg(e));
        this.loading.set(false);
      },
    });
  }

  resetFilters(): void {
    this.search.set('');
    this.status.set('ALL');
    this.supplier.set('ALL');
    this.dateRange.set('ALL');
  }

  openDetails(po: PurchaseOrder): void {
    this.selected.set(po);
    this.detailsOpen.set(true);
  }

  openReceive(po: PurchaseOrder): void {
    this.selected.set(po);
    this.receiveOpen.set(true);
  }

  print(po: PurchaseOrder): void {
    printPurchaseOrder(po);
  }

  canReceive(po: PurchaseOrder): boolean {
    return po.status === 'ISSUED' || po.status === 'PARTIAL_RECEIVED';
  }

  exportCsv(): void {
    const header = ['PO Number', 'Supplier', 'Issue Date', 'Expected Delivery', 'Items', 'Subtotal', 'VAT', 'Total', 'Status'];
    const rows = this.filtered().map((p) =>
      [p.poNumber, p.supplierName, p.issueDate?.slice(0, 10), p.expectedDeliveryDate?.slice(0, 10) ?? '', p.items.length, p.subtotalAmount, p.vatAmount, p.totalAmount, p.status]
        .map(csvCell)
        .join(','),
    );
    downloadTextFile('purchase-orders.csv', [header.join(','), ...rows].join('\n'));
  }
}
