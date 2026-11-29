import { Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  ProcurementQuotationsService,
  QuotationSupplierLookup,
  SupplierQuotation,
  extractHttpError,
  formatSupplierCode,
} from '../../../core/services/procurement-quotations.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { QuotationDetailsDialogComponent } from './quotation-details-dialog.component';
import { QuotationFormDialogComponent } from './quotation-form-dialog.component';
import { RfqCsvImportDialogComponent } from './rfq-csv-import-dialog.component';
import { isExpired, printQuotation, printRfqRegister, statusClasses, toNum } from './quotation-utils';

type SortKey = 'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC' | 'RFQ_NO';

@Component({
  selector: 'app-quotations',
  imports: [QuotationDetailsDialogComponent, QuotationFormDialogComponent, RfqCsvImportDialogComponent],
  templateUrl: './quotations.component.html',
  styleUrls: ['./quotations.component.scss']
})
export class QuotationsComponent implements OnInit {
  private service = inject(ProcurementQuotationsService);
  tenantSettings = inject(TenantSettingsService);

  protected readonly quotations = signal<SupplierQuotation[]>([]);
  protected readonly suppliers = signal<QuotationSupplierLookup[]>([]);
  protected readonly isLoading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly isArabic = signal(false);
  protected readonly isTableView = signal(false);
  protected readonly searchQuery = signal('');
  protected readonly selectedStatus = signal('ALL');
  protected readonly selectedSupplierId = signal<string | null>(null);
  protected readonly sortBy = signal<SortKey>('DATE_DESC');

  protected readonly detailsFor = signal<SupplierQuotation | null>(null);
  protected readonly showForm = signal(false);
  protected readonly showCsv = signal(false);
  protected readonly openMenuId = signal<string | null>(null);

  protected readonly toast = signal<{ text: string; tone: 'ok' | 'warn' | 'err' } | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly statusClasses = statusClasses;
  protected readonly code = formatSupplierCode;
  protected readonly toNum = toNum;
  private readonly now = Date.now();

  protected readonly statusChips = computed(() => {
    const list = this.quotations();
    const count = (s: string): number => list.filter(q => q.status.toUpperCase() === s).length;
    return [
      { key: 'ALL', label: this.t('All', 'الكل'), count: list.length },
      { key: 'SUBMITTED', label: this.t('Submitted', 'مقدم'), count: count('SUBMITTED') },
      { key: 'ACCEPTED', label: this.t('Accepted', 'مقبول'), count: count('ACCEPTED') },
      { key: 'DRAFT', label: this.t('Draft', 'مسودة'), count: count('DRAFT') },
      { key: 'REJECTED', label: this.t('Rejected', 'مرفوض'), count: count('REJECTED') },
    ];
  });

  protected readonly hasActiveFilters = computed(
    () => this.searchQuery().length > 0 || this.selectedStatus() !== 'ALL' || this.selectedSupplierId() !== null,
  );

  protected readonly filtered = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const status = this.selectedStatus();
    const supplierId = this.selectedSupplierId();
    const list = this.quotations().filter(q => {
      const matchQuery =
        !query ||
        q.quotationNumber.toLowerCase().includes(query) ||
        (q.supplierRefNo ?? '').toLowerCase().includes(query) ||
        (q.supplierName ?? '').toLowerCase().includes(query) ||
        q.supplierId.toLowerCase().includes(query) ||
        (q.remarks ?? '').toLowerCase().includes(query) ||
        q.items.some(i => (i.description ?? '').toLowerCase().includes(query));
      const matchStatus = status === 'ALL' || q.status.toUpperCase() === status;
      const matchSupplier = supplierId === null || q.supplierId === supplierId;
      return matchQuery && matchStatus && matchSupplier;
    });
    const date = (q: SupplierQuotation): number => new Date(q.issueDate).getTime();
    switch (this.sortBy()) {
      case 'DATE_ASC':
        return list.sort((a, b) => date(a) - date(b));
      case 'AMOUNT_DESC':
        return list.sort((a, b) => toNum(b.totalAmount) - toNum(a.totalAmount));
      case 'AMOUNT_ASC':
        return list.sort((a, b) => toNum(a.totalAmount) - toNum(b.totalAmount));
      case 'RFQ_NO':
        return list.sort((a, b) => a.quotationNumber.localeCompare(b.quotationNumber));
      default:
        return list.sort((a, b) => date(b) - date(a));
    }
  });

  ngOnInit(): void {
    this.loadSuppliers();
    this.loadQuotations();
  }

  protected t(en: string, ar: string): string {
    return this.isArabic() ? ar : en;
  }

  protected loadQuotations(): void {
    this.isLoading.set(true);
    this.loadError.set(null);
    this.service.getQuotations().subscribe({
      next: list => {
        this.quotations.set(list);
        this.isLoading.set(false);
      },
      error: err => {
        this.loadError.set(extractHttpError(err));
        this.isLoading.set(false);
      },
    });
  }

  private loadSuppliers(): void {
    this.service.getSuppliers().subscribe({ next: list => this.suppliers.set(list ?? []) });
  }

  protected expired(q: SupplierQuotation): boolean {
    return isExpired(q, this.now);
  }

  protected onSupplierFilter(value: string): void {
    this.selectedSupplierId.set(value === 'ALL' ? null : value);
  }

  protected onSort(value: string): void {
    this.sortBy.set(value as SortKey);
  }

  protected resetFilters(): void {
    this.searchQuery.set('');
    this.selectedStatus.set('ALL');
    this.selectedSupplierId.set(null);
  }

  protected showToast(text: string, tone: 'ok' | 'warn' | 'err' = 'ok'): void {
    this.toast.set({ text, tone });
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), 3500);
  }

  protected copyNumber(q: SupplierQuotation, ev: Event): void {
    ev.stopPropagation();
    void navigator.clipboard?.writeText(q.quotationNumber).catch(() => undefined);
    this.showToast(`${q.quotationNumber} copied!`);
  }

  protected openDetails(q: SupplierQuotation): void {
    this.openMenuId.set(null);
    this.detailsFor.set(q);
  }

  protected print(q: SupplierQuotation, ev?: Event): void {
    ev?.stopPropagation();
    this.openMenuId.set(null);
    printQuotation(q, this.tenantSettings.currencySymbol());
  }

  protected toggleMenu(id: string, ev: Event): void {
    ev.stopPropagation();
    this.openMenuId.update(cur => (cur === id ? null : id));
  }

  protected printRegister(): void {
    const list = this.filtered();
    if (list.length === 0) {
      this.showToast(this.t('No records available to print', 'لا توجد سجلات لطباعتها'), 'warn');
      return;
    }
    printRfqRegister(
      list,
      this.t('Supplier Quotations (RFQ) Registry Report', 'تقرير سجل طلبات وعروض أسعار الموردين (RFQs)'),
      this.tenantSettings.currencySymbol(),
    );
  }

  protected onQuotationUpdated(updated: SupplierQuotation): void {
    this.quotations.update(list => list.map(q => (q.id === updated.id ? updated : q)));
  }

  protected onSaved(): void {
    this.showForm.set(false);
    this.loadQuotations();
    this.showToast(
      this.t('Supplier quotation & reference document submitted successfully!', 'تم تقديم عرض سعر المورد والمستند بنجاح!'),
    );
  }

  protected onImported(res: { created: number; rows: number }): void {
    this.showCsv.set(false);
    this.loadQuotations();
    this.loadSuppliers();
    this.showToast(
      this.t(
        `Successfully imported ${res.created} RFQ(s) with ${res.rows} item(s)!`,
        `تم استيراد ${res.created} عرض سعر مورد بنجاح (${res.rows} صنف)!`,
      ),
    );
  }
}
