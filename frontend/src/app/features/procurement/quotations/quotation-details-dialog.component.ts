import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import {
  ProcurementQuotationsService,
  SupplierQuotation,
  extractHttpError,
  formatSupplierCode,
} from '../../../core/services/procurement-quotations.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { isExpired, printQuotation, statusClasses, toNum } from './quotation-utils';

@Component({
  selector: 'app-quotation-details-dialog',
  host: { class: 'contents' },
  styles: `
    .qd-overlay {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(15, 23, 42, 0.6);
      padding: 16px;
    }
    .qd-dialog {
      display: flex;
      flex-direction: column;
      max-height: 90vh;
      width: 100%;
      max-width: 820px;
      overflow: hidden;
      border-radius: 16px;
      background: #fff;
      box-shadow: 0 25px 50px rgba(0, 0, 0, 0.25);
    }
    .qd-header {
      display: flex;
      align-items: center;
      gap: 12px;
      background: #eff6ff;
      padding: 16px 24px;
    }
    .qd-header-icon {
      border-radius: 8px;
      background: var(--primary);
      padding: 10px;
      color: #fff;
      flex-shrink: 0;
    }
    .qd-header-main { flex: 1; min-width: 0; }
    .qd-title-row { display: flex; align-items: center; gap: 12px; }
    .qd-title { margin: 0; font-size: 1.125rem; font-weight: 700; color: var(--text-primary); }
    .qd-subtitle { margin: 0; font-size: 0.875rem; color: var(--text-secondary); }
    .qd-status-select { border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; font-size: 0.875rem; background: #fff; }
    .qd-close { border: 0; background: transparent; padding: 8px; border-radius: 6px; cursor: pointer; color: #334155; }
    .qd-close:hover { background: #e2e8f0; }
    .qd-body { flex: 1; overflow-y: auto; padding: 24px; }
    .qd-message { margin-bottom: 12px; border-radius: 8px; padding: 8px 12px; font-size: 0.875rem; color: #fff; }
    .qd-message.ok { background: #15803d; }
    .qd-message.err { background: #b91c1c; }
    .qd-grid { display: grid; grid-template-columns: 1fr; gap: 16px; }
    @media (min-width: 768px) { .qd-grid { grid-template-columns: 1fr 1fr; } }
    .qd-card { border-radius: 12px; border: 1px solid var(--border); background: #f8fafc; padding: 16px; }
    .qd-card-title { margin: 0 0 8px; border-bottom: 1px solid var(--border); padding-bottom: 8px; font-size: 0.875rem; font-weight: 700; color: var(--primary); }
    .qd-supplier-name { font-size: 15px; font-weight: 700; color: var(--text-primary); }
    .qd-supplier-code { font-size: 0.75rem; color: var(--text-secondary); }
    .qd-ref-badge { margin-top: 8px; display: inline-block; border-radius: 6px; border: 1px solid #bfdbfe; background: #eff6ff; padding: 2px 8px; font-size: 11px; font-weight: 700; color: #1e3a8a; }
    .qd-doc-link { margin-top: 8px; display: block; font-size: 0.75rem; color: var(--primary); text-decoration: underline; }
    .qd-row { display: flex; justify-content: space-between; gap: 8px; }
    .qd-label { color: var(--text-secondary); }
    .qd-section-head { display: flex; align-items: center; justify-content: space-between; margin: 20px 0 8px; }
    .qd-section-title { margin: 0; font-size: 15px; font-weight: 700; color: var(--text-primary); }
    .qd-table-wrap { overflow-x: auto; border-radius: 8px; border: 1px solid var(--border); }
    .qd-table { width: 100%; font-size: 0.875rem; border-collapse: collapse; }
    .qd-table th { background: #f1f5f9; text-align: start; padding: 8px; font-size: 0.75rem; font-weight: 700; color: #334155; }
    .qd-table td { padding: 8px; border-top: 1px solid #f1f5f9; }
    .qd-table .num { text-align: end; }
    .qd-item-desc { font-weight: 600; }
    .qd-sku { font-size: 11px; color: var(--text-secondary); }
    .qd-total-card { border-radius: 12px; border: 1px solid #bfdbfe; background: #eff6ff; padding: 16px; font-size: 0.875rem; }
    .qd-total-row { display: flex; justify-content: space-between; }
    .qd-total-grand { display: flex; justify-content: space-between; margin-top: 8px; border-top: 1px solid #bfdbfe; padding-top: 8px; font-weight: 700; }
    .qd-remark-card { border-radius: 12px; border: 1px solid var(--border); background: #f8fafc; padding: 16px; }
    .qd-remark-title { margin: 0 0 8px; font-size: 0.875rem; font-weight: 700; }
    .qd-remark-text { margin: 0; font-size: 0.75rem; color: #334155; }
    .qd-empty-items { border-radius: 8px; border: 1px solid var(--border); background: #f8fafc; padding: 20px; text-align: center; font-size: 0.875rem; color: var(--text-secondary); }
    .qd-footer { display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid #f1f5f9; background: #f8fafc; padding: 12px 24px; }
    .qd-btn-outline { border: 1px solid var(--border); background: #fff; border-radius: 8px; padding: 8px 16px; font-size: 0.875rem; font-weight: 600; color: #334155; cursor: pointer; }
    .qd-btn-primary { border: 0; background: var(--primary); color: #fff; border-radius: 8px; padding: 8px 16px; font-size: 0.875rem; font-weight: 600; cursor: pointer; }
    .items-badge { background: #eff6ff; color: #1e40af; border-radius: 999px; padding: 2px 8px; font-weight: 700; }
    .expired { font-weight: 700; color: #b91c1c; }
  `,
  template: `
    <div class="qd-overlay" (click)="closed.emit()">
      <div class="qd-dialog" role="dialog" aria-modal="true" [attr.aria-label]="q().quotationNumber"
        (click)="$event.stopPropagation()" [attr.dir]="isArabic() ? 'rtl' : 'ltr'">
        <div class="qd-header">
          <div class="qd-header-icon"><i class="pi pi-receipt"></i></div>
          <div class="qd-header-main">
            <div class="qd-title-row">
              <h2 class="qd-title">{{ q().quotationNumber }}</h2>
              <span [class]="statusClasses(q().status)">{{ q().status.toUpperCase() }}</span>
            </div>
            <p class="qd-subtitle">{{ t('Supplier Quotation Details (RFQ)', 'تفاصيل عرض سعر المورد (RFQ)') }}</p>
          </div>
          <label class="sr-only" for="qd-status">{{ t('Change Status', 'تغيير الحالة') }}</label>
          <select id="qd-status" class="qd-status-select" [disabled]="isUpdating()"
            [value]="q().status.toUpperCase()" (change)="updateStatus($any($event.target).value)">
            <option value="DRAFT">{{ t('Draft', 'مسودة') }}</option>
            <option value="SUBMITTED">{{ t('Submitted', 'مقدم') }}</option>
            <option value="ACCEPTED">{{ t('Accepted', 'مقبول') }}</option>
            <option value="REJECTED">{{ t('Rejected', 'مرفوض') }}</option>
          </select>
          @if (isUpdating()) { <i class="pi pi-spin pi-spinner text-blue-600"></i> }
          <button type="button" class="qd-close" aria-label="Close" (click)="closed.emit()"><i class="pi pi-times"></i></button>
        </div>

        <div class="qd-body">
          @if (message()) {
            <div class="qd-message" [class.err]="messageError()" [class.ok]="!messageError()">{{ message() }}</div>
          }
          <div class="qd-grid">
            <div class="qd-card">
              <h3 class="qd-card-title"><i class="pi pi-building"></i> {{ t('Supplier Information', 'بيانات المورد') }}</h3>
              <div class="qd-supplier-name">{{ q().supplierName || code(q().supplierId) }}</div>
              <div class="qd-supplier-code">{{ t('Supplier Code', 'كود المورد') }}: {{ code(q().supplierId) }}</div>
              @if (q().supplierRefNo) {
                <span class="qd-ref-badge">Ref #: {{ q().supplierRefNo }}</span>
              }
              @if (q().documentUrl) {
                <a class="qd-doc-link" [href]="q().documentUrl" target="_blank" rel="noopener">{{ t('Attached document', 'المستند المرفق') }}</a>
              }
            </div>
            <div class="qd-card">
              <h3 class="qd-card-title"><i class="pi pi-info-circle"></i> {{ t('Dates & Specs', 'بيانات التواريخ') }}</h3>
              <div class="qd-row"><span class="qd-label">{{ t('Issue Date:', 'تاريخ الإصدار:') }}</span><b>{{ q().issueDate.substring(0, 10) }}</b></div>
              <div class="qd-row" style="margin-top: 4px;"><span class="qd-label">{{ t('Valid Until:', 'صالح حتى:') }}</span>
                <b [class.expired]="expired()">{{ q().validUntil ? q().validUntil!.substring(0, 10) : t('Open', 'غير محدد') }}</b></div>
              <div class="qd-row" style="margin-top: 4px;"><span class="qd-label">{{ t('Currency:', 'العملة:') }}</span><b>{{ tenantSettings.currencySymbol() }}</b></div>
            </div>
          </div>

          <div class="qd-section-head">
            <h3 class="qd-section-title">{{ t('Quoted Line Items', 'الأصناف المسعرة') }}</h3>
            <span class="items-badge">{{ q().items.length }} {{ t('Items', 'أصناف') }}</span>
          </div>
          @if (q().items.length === 0) {
            <div class="qd-empty-items">
              {{ t('No item breakdown (Direct lump-sum quotation)', 'لا توجد أصناف تفصيلية (تسعير إجمالي مباشر)') }}
            </div>
          } @else {
            <div class="qd-table-wrap">
              <table class="qd-table">
                <thead><tr>
                  <th>{{ t('Item Description', 'الصنف') }}</th>
                  <th class="num">{{ t('Qty', 'الكمية') }}</th>
                  <th class="num">{{ t('Unit Price', 'السعر') }} ({{ tenantSettings.currencySymbol() }})</th>
                  <th class="num">{{ t('Total', 'الإجمالي') }} ({{ tenantSettings.currencySymbol() }})</th>
                </tr></thead>
                <tbody>
                  @for (it of q().items; track $index) {
                    <tr>
                      <td><div class="qd-item-desc">{{ it.description }}</div>
                        @if (it.productId) { <div class="qd-sku">SKU: {{ it.productId }}</div> }</td>
                      <td class="num">{{ it.quantity }}</td>
                      <td class="num">{{ it.unitPrice.toFixed(2) }}</td>
                      <td class="num" style="font-weight: 700;">{{ it.totalAmount.toFixed(2) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <div class="qd-grid" style="margin-top: 20px;">
            <div class="qd-remark-card" style="grid-column: 1 / -1;">
              <h4 class="qd-remark-title">{{ t('Remarks & Supplier Notes', 'ملاحظات وشروط المورد') }}</h4>
              <p class="qd-remark-text">{{ q().remarks || t('No additional remarks provided.', 'لا توجد ملاحظات إضافية مسجلة.') }}</p>
            </div>
            <div class="qd-total-card" style="grid-column: 1 / -1;">
              <div class="qd-total-row"><span class="qd-label">{{ t('Subtotal:', 'المجموع الفرعي:') }}</span><b>{{ tenantSettings.currencySymbol() }} {{ totals().sub.toFixed(2) }}</b></div>
              <div class="qd-total-row" style="margin-top: 4px;"><span class="qd-label">{{ t('VAT', 'ضريبة القيمة المضافة') }} ({{ tenantSettings.taxRate() }}%):</span><b>{{ tenantSettings.currencySymbol() }} {{ totals().vat.toFixed(2) }}</b></div>
              <div class="qd-total-grand"><b>{{ t('Total Amount:', 'الإجمالي الكلي:') }}</b><b style="color: var(--primary);">{{ tenantSettings.currencySymbol() }} {{ totals().total.toFixed(2) }}</b></div>
            </div>
          </div>
        </div>

        <div class="qd-footer">
          <button type="button" class="qd-btn-outline" (click)="print()"><i class="pi pi-print"></i> {{ t('Print PDF', 'طباعة PDF') }}</button>
          <button type="button" class="qd-btn-primary" (click)="closed.emit()">{{ t('Close', 'إغلاق') }}</button>
        </div>
      </div>
    </div>
  `,
})
export class QuotationDetailsDialogComponent {
  private service = inject(ProcurementQuotationsService);
  tenantSettings = inject(TenantSettingsService);

  readonly quotation = input.required<SupplierQuotation>();
  readonly isArabic = input(false);
  readonly closed = output<void>();
  readonly updated = output<SupplierQuotation>();

  protected readonly q = linkedSignal<SupplierQuotation>(() => this.quotation());
  protected readonly isUpdating = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly messageError = signal(false);
  protected readonly statusClasses = statusClasses;
  protected readonly code = formatSupplierCode;
  private readonly now = Date.now();

  protected readonly expired = computed(() => isExpired(this.q(), this.now));
  protected readonly totals = computed(() => {
    const q = this.q();
    const total = toNum(q.totalAmount);
    const sub = q.items.length > 0 ? q.items.reduce((a, i) => a + i.quantity * i.unitPrice, 0) : total / (1 + this.tenantSettings.taxRate() / 100);
    const vat = total > sub ? total - sub : total * (this.tenantSettings.taxRate() / 100);
    return { sub, vat, total };
  });

  protected t(en: string, ar: string): string {
    return this.isArabic() ? ar : en;
  }

  protected print(): void {
    printQuotation(this.q(), this.tenantSettings.currencySymbol());
  }

  protected updateStatus(status: string): void {
    this.isUpdating.set(true);
    this.service.updateQuotation(this.q().id, { status }).subscribe({
      next: updated => {
        this.q.set(updated);
        this.updated.emit(updated);
        this.isUpdating.set(false);
        this.messageError.set(false);
        this.message.set(this.t(`RFQ status updated to ${status}`, 'تم تحديث حالة عرض السعر بنجاح'));
      },
      error: err => {
        this.isUpdating.set(false);
        this.messageError.set(true);
        this.message.set(this.t('Failed to update status: ', 'فشل التحديث: ') + extractHttpError(err));
      },
    });
  }
}
