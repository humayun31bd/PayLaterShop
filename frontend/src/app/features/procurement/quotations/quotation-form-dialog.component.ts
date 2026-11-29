import { Component, computed, inject, input, output, signal } from '@angular/core';
import {
  CreateQuotationPayload,
  ProcurementQuotationsService,
  QuotationProductLookup,
  QuotationSupplierLookup,
  extractHttpError,
  formatSupplierCode,
} from '../../../core/services/procurement-quotations.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { toNum } from './quotation-utils';

interface ItemRow {
  uid: number;
  productId: string | null;
  sku: string | null;
  description: string;
  quantity: string;
  unitPrice: string;
  vatRate: number;
}

type PickerMode = 'none' | 'supplier' | 'product-new' | 'product-link';

function isoDate(d: Date): string {
  return d.toISOString().substring(0, 10);
}

@Component({
  selector: 'app-quotation-form-dialog',
  host: { class: 'contents' },
  template: `
    <div class="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/60 p-4">
      <div class="flex max-h-[92vh] w-full max-w-[860px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        role="dialog" aria-modal="true" aria-labelledby="qf-title" [attr.dir]="isArabic() ? 'rtl' : 'ltr'">
        <div class="flex items-center gap-3 border-b border-slate-100 px-6 py-4">
          <div class="rounded-lg bg-blue-50 p-2.5 text-blue-600"><i class="pi pi-file-edit"></i></div>
          <div class="flex-1">
            <h2 id="qf-title" class="m-0 text-lg font-bold">{{ t('New Supplier Quotation (RFQ)', 'إضافة عرض سعر جديد للمورد (RFQ)') }}</h2>
            <p class="m-0 text-xs text-slate-600">{{ t('Pick supplier & inventory products, add pricing & attach quote doc', 'اختيار المورد والمنتجات من المخزون وإرفاق المستند المرجعي') }}</p>
          </div>
          <button type="button" class="rounded-md p-2 hover:bg-slate-100" aria-label="Close" [disabled]="isSubmitting()" (click)="closed.emit()"><i class="pi pi-times"></i></button>
        </div>

        <div class="flex-1 overflow-y-auto p-6">
          @if (notice()) {
            <div class="mb-3 rounded-lg px-3 py-2 text-sm text-white" [class]="noticeError() ? 'bg-red-700' : 'bg-purple-800'">{{ notice() }}</div>
          }

          <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div class="md:col-span-2">
              <div class="mb-2 flex items-center justify-between">
                <span class="text-sm font-bold">{{ t('Quoting Supplier *', 'المورد المسعر *') }}</span>
                <button type="button" class="text-xs font-semibold text-blue-700" (click)="useManualSupplier.set(!useManualSupplier())">
                  {{ useManualSupplier() ? t('Search Directory', 'اختر من الموردين المسجلين') : t('+ Unlisted Supplier', '+ كتابة مورد غير مسجل') }}
                </button>
              </div>
              @if (useManualSupplier()) {
                <label class="sr-only" for="qf-manual">{{ t('Unlisted Supplier Name *', 'اسم المورد غير المسجل *') }}</label>
                <input id="qf-manual" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  [placeholder]="t('e.g. Gulf Trading Supplies', 'مثال: شركة الخليج للتوريدات')"
                  [value]="manualSupplier()" (input)="manualSupplier.set($any($event.target).value)" />
              } @else if (selectedSupplier(); as s) {
                <div class="flex items-center gap-3 rounded-lg border border-green-300 bg-green-50 p-3">
                  <i class="pi pi-check-circle text-green-700"></i>
                  <div class="flex-1">
                    <div class="font-bold">{{ s.name }}</div>
                    <div class="text-xs text-slate-600">{{ code(s.id) }}@if (s.vatNumber) { · VAT {{ s.vatNumber }} }</div>
                  </div>
                  <button type="button" class="text-xs font-semibold text-blue-700" (click)="openPicker('supplier')">{{ t('Change', 'تغيير') }}</button>
                </div>
              } @else {
                <button type="button" class="flex w-full items-center gap-2 rounded-lg border border-dashed border-slate-400 p-3 text-sm text-slate-700 hover:bg-slate-50" (click)="openPicker('supplier')">
                  <i class="pi pi-search"></i> {{ t('Search & select supplier from directory', 'ابحث واختر المورد من الدليل') }}
                </button>
              }
            </div>
            <div>
              <span class="mb-2 block text-sm font-bold">{{ t('Quotation Document', 'مستند عرض السعر') }}</span>
              @if (uploadedFileName()) {
                <div class="rounded-lg border border-purple-300 bg-purple-50 p-3 text-xs">
                  <i class="pi pi-file-pdf text-purple-800"></i> {{ uploadedFileName() }}
                  <button type="button" class="ms-2 text-red-700" aria-label="Remove document" (click)="clearDoc()"><i class="pi pi-times"></i></button>
                </div>
              } @else {
                <button type="button" class="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-purple-400 p-3 text-sm text-purple-800 hover:bg-purple-50" (click)="attachDoc()">
                  <i class="pi pi-paperclip"></i> {{ t('Attach Quote Doc', 'إرفاق المستند') }}
                </button>
              }
            </div>
          </div>

          <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
            <div class="flex flex-col gap-1">
              <label for="qf-no" class="text-xs font-semibold text-slate-700">{{ t('RFQ Number', 'رقم العرض') }}</label>
              <input id="qf-no" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" [value]="rfqNumber()" (input)="rfqNumber.set($any($event.target).value)" />
            </div>
            <div class="flex flex-col gap-1">
              <label for="qf-ref" class="text-xs font-semibold text-slate-700">{{ t('Supplier Ref #', 'الرقم المرجعي للمورد') }}</label>
              <input id="qf-ref" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" [value]="supplierRefNo()" (input)="supplierRefNo.set($any($event.target).value)" />
            </div>
            <div class="flex flex-col gap-1">
              <label for="qf-issue" class="text-xs font-semibold text-slate-700">{{ t('Issue Date', 'تاريخ الإصدار') }}</label>
              <input id="qf-issue" type="date" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" [value]="issueDate()" (change)="issueDate.set($any($event.target).value)" />
            </div>
            <div class="flex flex-col gap-1">
              <label for="qf-valid" class="text-xs font-semibold text-slate-700">{{ t('Valid Until', 'صالح حتى') }}</label>
              <input id="qf-valid" type="date" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" [value]="validUntil()" (change)="validUntil.set($any($event.target).value)" />
            </div>
          </div>

          <div class="mt-5 mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 class="m-0 text-[15px] font-bold">{{ t('Quoted Line Items', 'الأصناف المسعرة') }} ({{ items().length }})</h3>
            <div class="flex gap-2">
              <button type="button" class="rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800" (click)="openPicker('product-new')">
                <i class="pi pi-box"></i> {{ t('Add From Inventory', 'إضافة من المخزون') }}
              </button>
              <button type="button" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold" (click)="addItemRow()">
                <i class="pi pi-plus"></i> {{ t('Add Custom Item', 'إضافة صنف يدوي') }}
              </button>
            </div>
          </div>
          @if (items().length === 0) {
            <div class="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-600">
              {{ t('No items yet. Add items from inventory or create custom lines.', 'لا توجد أصناف بعد. أضف أصنافاً من المخزون أو أصنافاً يدوية.') }}
            </div>
          } @else {
            <div class="overflow-x-auto rounded-lg border border-slate-200">
              <table class="w-full text-sm">
                <thead class="bg-slate-100 text-xs"><tr>
                  <th class="p-2 text-start">{{ t('Description', 'الوصف') }}</th>
                  <th class="w-20 p-2 text-end">{{ t('Qty', 'الكمية') }}</th>
                  <th class="w-28 p-2 text-end">{{ t('Unit Price', 'السعر') }}</th>
                  <th class="w-20 p-2 text-end">{{ t('VAT %', 'الضريبة %') }}</th>
                  <th class="w-28 p-2 text-end">{{ t('Total', 'الإجمالي') }}</th>
                  <th class="w-20 p-2"></th>
                </tr></thead>
                <tbody>
                  @for (it of items(); track it.uid; let i = $index) {
                    <tr class="border-t border-slate-100">
                      <td class="p-2">
                        <input class="w-full rounded border border-slate-300 px-2 py-1" [attr.aria-label]="'Description ' + (i + 1)"
                          [value]="it.description" (input)="patchItem(it.uid, { description: $any($event.target).value })" />
                        @if (it.sku || it.productId) { <div class="mt-0.5 text-[10px] text-slate-500">SKU: {{ it.sku || it.productId }}</div> }
                      </td>
                      <td class="p-2"><input type="number" min="0" class="w-full rounded border border-slate-300 px-2 py-1 text-end" [attr.aria-label]="'Quantity ' + (i + 1)"
                        [value]="it.quantity" (input)="patchItem(it.uid, { quantity: $any($event.target).value })" /></td>
                      <td class="p-2"><input type="number" min="0" step="0.01" class="w-full rounded border border-slate-300 px-2 py-1 text-end" [attr.aria-label]="'Unit price ' + (i + 1)"
                        [value]="it.unitPrice" (input)="patchItem(it.uid, { unitPrice: $any($event.target).value })" /></td>
                      <td class="p-2">
                        <select class="w-full rounded border border-slate-300 px-1 py-1" [attr.aria-label]="'VAT rate ' + (i + 1)"
                          [value]="it.vatRate" (change)="patchItem(it.uid, { vatRate: +$any($event.target).value })">
                          <option [value]="15">15%</option><option [value]="0">0%</option>
                        </select>
                      </td>
                      <td class="p-2 text-end font-semibold">{{ lineTotal(it).toFixed(2) }}</td>
                      <td class="p-2 text-end whitespace-nowrap">
                        <button type="button" class="p-1 text-blue-700" [attr.aria-label]="t('Link to inventory product', 'ربط بمنتج من المخزون')" (click)="openPicker('product-link', it.uid)"><i class="pi pi-link"></i></button>
                        <button type="button" class="p-1 text-red-700" [attr.aria-label]="t('Remove item', 'حذف الصنف')" (click)="removeItem(it.uid)"><i class="pi pi-trash"></i></button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <div class="mt-4 grid grid-cols-1 gap-4 md:grid-cols-5">
            <div class="flex flex-col gap-1 md:col-span-3">
              <label for="qf-remarks" class="text-xs font-semibold text-slate-700">{{ t('Remarks / Terms', 'ملاحظات / شروط') }}</label>
              <textarea id="qf-remarks" rows="3" class="rounded-lg border border-slate-300 px-3 py-2 text-sm" [value]="remarks()" (input)="remarks.set($any($event.target).value)"></textarea>
            </div>
            <div class="rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-sm md:col-span-2">
              <div class="flex justify-between"><span>{{ t('Subtotal:', 'المجموع الفرعي:') }}</span><b>{{ tenantSettings.currencySymbol() }} {{ totals().sub.toFixed(2) }}</b></div>
              <div class="mt-1 flex justify-between"><span>{{ t('VAT:', 'الضريبة:') }}</span><b>{{ tenantSettings.currencySymbol() }} {{ totals().vat.toFixed(2) }}</b></div>
              <div class="mt-2 flex justify-between border-t border-blue-200 pt-2"><b>{{ t('Grand Total:', 'الإجمالي الكلي:') }}</b><b class="text-blue-700">{{ tenantSettings.currencySymbol() }} {{ (totals().sub + totals().vat).toFixed(2) }}</b></div>
            </div>
          </div>
        </div>

        <div class="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3">
          <button type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold" [disabled]="isSubmitting()" (click)="closed.emit()">{{ t('Cancel', 'إلغاء') }}</button>
          <button type="button" class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" [disabled]="isSubmitting()" (click)="submit()">
            @if (isSubmitting()) { <i class="pi pi-spin pi-spinner"></i> } @else { <i class="pi pi-send"></i> }
            {{ t('Submit Quotation', 'تقديم عرض السعر') }}
          </button>
        </div>
      </div>

      @if (picker() !== 'none') {
        <div class="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/40 p-4" (click)="picker.set('none')">
          <div class="flex max-h-[70vh] w-full max-w-[520px] flex-col overflow-hidden rounded-xl bg-white shadow-xl" role="dialog" aria-modal="true"
            [attr.aria-label]="picker() === 'supplier' ? t('Select Supplier', 'اختيار المورد') : t('Select Inventory Product', 'اختيار منتج من المخزون')"
            (click)="$event.stopPropagation()">
            <div class="border-b border-slate-100 p-4">
              <h3 class="m-0 mb-2 text-base font-bold">{{ picker() === 'supplier' ? t('Select Supplier', 'اختيار المورد') : t('Select Inventory Product', 'اختيار منتج من المخزون') }}</h3>
              <input class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" [attr.aria-label]="t('Search', 'بحث')" [placeholder]="t('Search...', 'بحث...')"
                [value]="pickerQuery()" (input)="pickerQuery.set($any($event.target).value)" />
            </div>
            <div class="flex-1 overflow-y-auto">
              @if (picker() === 'supplier') {
                @for (s of filteredSuppliers(); track s.id) {
                  <button type="button" class="block w-full border-b border-slate-100 px-4 py-2.5 text-start hover:bg-blue-50" (click)="pickSupplier(s)">
                    <div class="font-semibold">{{ s.name }}</div>
                    <div class="text-xs text-slate-500">{{ code(s.id) }}@if (s.phone) { · {{ s.phone }} }</div>
                  </button>
                } @empty {
                  <p class="p-4 text-center text-sm text-slate-500">{{ t('No suppliers found', 'لا يوجد موردون') }}</p>
                }
              } @else {
                @if (productsLoading()) {
                  <p class="p-4 text-center text-sm text-slate-500"><i class="pi pi-spin pi-spinner"></i></p>
                }
                @for (p of filteredProducts(); track p.id) {
                  <button type="button" class="flex w-full items-center justify-between border-b border-slate-100 px-4 py-2.5 text-start hover:bg-blue-50" (click)="pickProduct(p)">
                    <span><span class="font-semibold">{{ p.name }}</span><span class="block text-xs text-slate-500">SKU: {{ p.sku || '-' }}</span></span>
                    <span class="text-xs font-bold text-blue-700">{{ tenantSettings.currencySymbol() }} {{ productCost(p).toFixed(2) }}</span>
                  </button>
                } @empty {
                  @if (!productsLoading()) { <p class="p-4 text-center text-sm text-slate-500">{{ t('No products found', 'لا توجد منتجات') }}</p> }
                }
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class QuotationFormDialogComponent {
  private service = inject(ProcurementQuotationsService);
  tenantSettings = inject(TenantSettingsService);

  readonly isArabic = input(false);
  readonly suppliers = input<QuotationSupplierLookup[]>([]);
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly code = formatSupplierCode;
  private uidSeq = 0;

  protected readonly rfqNumber = signal(`RFQ-2026-${1000 + (Date.now() % 8999)}`);
  protected readonly supplierRefNo = signal('');
  protected readonly remarks = signal('');
  protected readonly manualSupplier = signal('');
  protected readonly useManualSupplier = signal(false);
  protected readonly selectedSupplier = signal<QuotationSupplierLookup | null>(null);
  protected readonly uploadedFileName = signal<string | null>(null);
  protected readonly uploadedFileUrl = signal<string | null>(null);
  protected readonly issueDate = signal(isoDate(new Date()));
  protected readonly validUntil = signal(isoDate(new Date(Date.now() + 30 * 86400000)));
  protected readonly isSubmitting = signal(false);
  protected readonly items = signal<ItemRow[]>([]);
  protected readonly notice = signal<string | null>(null);
  protected readonly noticeError = signal(false);

  protected readonly picker = signal<PickerMode>('none');
  protected readonly pickerQuery = signal('');
  private linkTargetUid: number | null = null;
  private readonly products = signal<QuotationProductLookup[]>([]);
  protected readonly productsLoading = signal(false);
  private productsLoaded = false;

  protected readonly filteredSuppliers = computed(() => {
    const q = this.pickerQuery().trim().toLowerCase();
    return this.suppliers().filter(s => !q || s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q));
  });
  protected readonly filteredProducts = computed(() => {
    const q = this.pickerQuery().trim().toLowerCase();
    return this.products().filter(
      p => !q || (p.name ?? '').toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q),
    );
  });

  protected readonly totals = computed(() => {
    let sub = 0;
    let vat = 0;
    for (const it of this.items()) {
      const s = toNum(it.quantity) * toNum(it.unitPrice);
      sub += s;
      vat += s * (it.vatRate / 100);
    }
    return { sub, vat };
  });

  protected t(en: string, ar: string): string {
    return this.isArabic() ? ar : en;
  }

  protected lineTotal(it: ItemRow): number {
    const s = toNum(it.quantity) * toNum(it.unitPrice);
    return s + s * (it.vatRate / 100);
  }

  protected productCost(p: QuotationProductLookup): number {
    const cost = toNum(p.costPrice);
    return cost > 0 ? cost : toNum(p.price);
  }

  private newRow(): ItemRow {
    return { uid: ++this.uidSeq, productId: null, sku: null, description: '', quantity: '1', unitPrice: '0.00', vatRate: 15 };
  }

  protected addItemRow(): void {
    this.items.update(list => [...list, this.newRow()]);
  }

  protected patchItem(uid: number, patch: Partial<ItemRow>): void {
    this.items.update(list => list.map(i => (i.uid === uid ? { ...i, ...patch } : i)));
  }

  protected removeItem(uid: number): void {
    this.items.update(list => list.filter(i => i.uid !== uid));
  }

  protected openPicker(mode: PickerMode, uid?: number): void {
    this.pickerQuery.set('');
    this.linkTargetUid = uid ?? null;
    this.picker.set(mode);
    if (mode !== 'supplier' && !this.productsLoaded) {
      this.productsLoading.set(true);
      this.service.getProducts().subscribe({
        next: list => {
          this.products.set(list ?? []);
          this.productsLoaded = true;
          this.productsLoading.set(false);
        },
        error: () => this.productsLoading.set(false),
      });
    }
  }

  protected pickSupplier(s: QuotationSupplierLookup): void {
    this.selectedSupplier.set(s);
    this.useManualSupplier.set(false);
    this.picker.set('none');
  }

  protected pickProduct(p: QuotationProductLookup): void {
    const cost = this.productCost(p);
    const patch: Partial<ItemRow> = {
      productId: p.id,
      sku: p.sku ?? null,
      description: p.name,
      unitPrice: cost > 0 ? cost.toFixed(2) : String(p.price ?? '0'),
    };
    if (this.picker() === 'product-link' && this.linkTargetUid !== null) {
      this.patchItem(this.linkTargetUid, patch);
    } else {
      this.items.update(list => [...list, { ...this.newRow(), ...patch }]);
    }
    this.picker.set('none');
  }

  protected attachDoc(): void {
    const supName = (this.selectedSupplier()?.name ?? 'Supplier').replace(/\s+/g, '_').toLowerCase();
    const name = `${supName}_quotation_quote_doc.pdf`;
    this.uploadedFileName.set(name);
    this.uploadedFileUrl.set(`https://storage.zatca-erp.com/procurement/docs/${name}`);
    this.noticeError.set(false);
    this.notice.set(this.t(`Attached quotation document: ${name}`, `تم إرفاق المستند المرجعي: ${name}`));
  }

  protected clearDoc(): void {
    this.uploadedFileName.set(null);
    this.uploadedFileUrl.set(null);
  }

  private fail(msg: string): void {
    this.noticeError.set(true);
    this.notice.set(msg);
  }

  protected submit(): void {
    const manual = this.useManualSupplier();
    const supplierName = manual ? this.manualSupplier().trim() : this.selectedSupplier()?.name;
    const supplierId = manual ? 'sup-custom' : this.selectedSupplier()?.id;
    if (manual && !supplierName) {
      this.fail(this.t('Supplier name required', 'اسم المورد مطلوب'));
      return;
    }
    if (!supplierName || !supplierId) {
      this.fail(this.t('Please select a supplier before saving.', 'يرجى تحديد المورد قبل الحفظ'));
      return;
    }
    if (this.items().length === 0) {
      this.fail(this.t('Quotation must contain at least one line item.', 'يجب إضافة صنف واحد على الأقل بعرض السعر'));
      return;
    }

    const payload: CreateQuotationPayload = {
      supplierId,
      supplierName,
      quotationNumber: this.rfqNumber().trim(),
      supplierRefNo: this.supplierRefNo().trim(),
      documentUrl: this.uploadedFileUrl(),
      issueDate: new Date(this.issueDate()).toISOString(),
      validUntil: new Date(this.validUntil()).toISOString(),
      remarks: this.remarks().trim(),
      status: 'SUBMITTED',
      items: this.items().map(i => {
        const qtyN = parseFloat(i.quantity);
        const quantity = Number.isFinite(qtyN) ? qtyN : 1;
        const unitPrice = toNum(i.unitPrice);
        const sub = quantity * unitPrice;
        const vat = sub * (i.vatRate / 100);
        return {
          productId: i.productId,
          sku: i.sku,
          description: i.description.trim() || 'General Item',
          quantity,
          unitPrice,
          vatRate: i.vatRate,
          subtotalAmount: sub,
          vatAmount: vat,
          totalAmount: sub + vat,
        };
      }),
    };

    this.isSubmitting.set(true);
    this.service.createQuotation(payload).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.saved.emit();
      },
      error: err => {
        this.isSubmitting.set(false);
        this.fail(this.t('Failed to save quotation: ', 'حدث خطأ أثناء الحفظ: ') + extractHttpError(err));
      },
    });
  }
}
