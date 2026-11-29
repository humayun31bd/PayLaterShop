import { Component, computed, inject, input, output, signal } from '@angular/core';
import {
  CreateQuotationPayload,
  ProcurementQuotationsService,
  QuotationSupplierLookup,
  extractHttpError,
} from '../../../core/services/procurement-quotations.service';
import { firstValueFrom } from 'rxjs';

interface ParsedRfqRow {
  supplier: string;
  rfqNumber: string;
  refNo: string;
  itemDescription: string;
  quantity: number;
  unitPrice: number;
  validUntil: string;
  remarks: string;
  isValid: boolean;
  error: string | null;
}

const SAMPLE_CSV =
  'Supplier,RFQ Number,Ref No,Item Description,Quantity,Unit Price,Valid Until,Remarks\n' +
  'Al-Marai Dairy,RFQ-2026-001,REF-ALM-101,Fresh Milk 1L,100,5.50,2026-11-30,Chilled delivery required\n' +
  'Al-Marai Dairy,RFQ-2026-001,REF-ALM-101,Greek Yogurt 500g,50,8.25,2026-11-30,Batch freshness guarantee\n' +
  'Saudia Foods,RFQ-2026-002,SF-992,Tomato Paste Cans,200,3.10,2026-12-15,Carton packaging';

/** RFC4180-ish CSV parser (handles quoted fields, escaped quotes, CRLF). */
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
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

@Component({
  selector: 'app-rfq-csv-import-dialog',
  host: { class: 'contents' },
  template: `
    <div class="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/60 p-4" (click)="closeIfIdle()">
      <div class="flex max-h-[90vh] w-full max-w-[860px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        role="dialog" aria-modal="true" aria-labelledby="csv-title" (click)="$event.stopPropagation()" [attr.dir]="isArabic() ? 'rtl' : 'ltr'">
        <div class="flex items-center gap-3 bg-blue-50 px-6 py-4">
          <div class="rounded-lg bg-blue-600 p-2.5 text-white"><i class="pi pi-upload"></i></div>
          <div class="flex-1">
            <h2 id="csv-title" class="m-0 text-[17px] font-bold">{{ t('Import Supplier Quotations (CSV)', 'استيراد عروض أسعار الموردين (CSV Import)') }}</h2>
            <p class="m-0 text-xs text-slate-700">{{ t('Upload a CSV file or paste content to import RFQs and line items in bulk', 'قم برفع ملف CSV أو لصق محتواه لاستيراد عروض الأسعار والأصناف دفعة واحدة') }}</p>
          </div>
          <button type="button" class="rounded-md p-2 hover:bg-slate-100" aria-label="Close" (click)="closeIfIdle()"><i class="pi pi-times"></i></button>
        </div>

        <div class="flex-1 overflow-y-auto p-6">
          @if (notice()) {
            <div class="mb-3 rounded-lg px-3 py-2 text-sm text-white" [class]="noticeError() ? 'bg-red-700' : 'bg-indigo-800'">{{ notice() }}</div>
          }
          <div class="flex flex-wrap gap-3">
            <label class="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white" [class.opacity-60]="isImporting()">
              <i class="pi pi-folder-open"></i> {{ t('Upload CSV File', 'اختيار ملف CSV من الجهاز') }}
              <input type="file" accept=".csv,text/csv" class="sr-only" [disabled]="isImporting()" (change)="onFile($event)" />
            </label>
            <button type="button" class="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold" (click)="loadSample()">
              <i class="pi pi-copy"></i> {{ t('Load Sample Template', 'تحميل / نسخ نموذج تجريبي') }}
            </button>
          </div>

          <label for="csv-paste" class="mt-4 mb-1.5 block text-sm font-bold">{{ t('Or paste CSV text directly below:', 'أو قم بلصق بيانات CSV هنا:') }}</label>
          <textarea id="csv-paste" rows="4" class="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
            placeholder="Supplier,RFQ Number,Ref No,Item Description,Quantity,Unit Price,Valid Until,Remarks..."
            [value]="rawCsv()" (input)="onPaste($any($event.target).value)"></textarea>
          @if (parseError()) {
            <p class="mt-2 text-xs font-bold text-red-700">{{ parseError() }}</p>
          }

          @if (rows().length > 0) {
            <div class="mt-5 mb-2 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <h3 class="m-0 text-[15px] font-bold">{{ t('Parsed Records Preview', 'معاينة البيانات المستخرجة') }}</h3>
                <span class="rounded-md border border-green-300 bg-green-50 px-2 py-0.5 text-[11px] font-bold text-green-800">{{ validCount() }} {{ t('Valid', 'صالح') }}</span>
                @if (invalidCount() > 0) {
                  <span class="rounded-md border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-800">{{ invalidCount() }} {{ t('Errors', 'تحذير / أخطاء') }}</span>
                }
              </div>
              <span class="text-xs text-slate-600">{{ t('Total Rows: ', 'إجمالي الصفوف: ') }}{{ rows().length }}</span>
            </div>
            <div class="overflow-x-auto rounded-lg border border-slate-300">
              <table class="w-full text-xs">
                <thead class="bg-slate-100"><tr>
                  <th class="p-2 text-start">{{ t('Status', 'الحالة') }}</th>
                  <th class="p-2 text-start">{{ t('Supplier', 'المورد') }}</th>
                  <th class="p-2 text-start">{{ t('RFQ #', 'رقم RFQ') }}</th>
                  <th class="p-2 text-start">{{ t('Ref #', 'الرقم المرجعي') }}</th>
                  <th class="p-2 text-start">{{ t('Item Description', 'الصنف') }}</th>
                  <th class="p-2 text-end">{{ t('Qty', 'الكمية') }}</th>
                  <th class="p-2 text-end">{{ t('Unit Price', 'سعر الوحدة') }}</th>
                  <th class="p-2 text-start">{{ t('Valid Until', 'صالح حتى') }}</th>
                </tr></thead>
                <tbody>
                  @for (r of rows(); track $index) {
                    <tr class="border-t border-slate-100" [class.bg-red-50]="!r.isValid">
                      <td class="p-2">
                        @if (r.isValid) { <i class="pi pi-check-circle text-green-700" aria-label="valid"></i> }
                        @else { <span class="font-semibold text-red-700"><i class="pi pi-exclamation-circle"></i> {{ r.error }}</span> }
                      </td>
                      <td class="p-2 font-semibold">{{ r.supplier || '-' }}</td>
                      <td class="p-2">{{ r.rfqNumber || t('(auto)', '(تلقائي)') }}</td>
                      <td class="p-2">{{ r.refNo || '-' }}</td>
                      <td class="p-2">{{ r.itemDescription }}</td>
                      <td class="p-2 text-end">{{ r.quantity }}</td>
                      <td class="p-2 text-end">{{ r.unitPrice.toFixed(2) }}</td>
                      <td class="p-2">{{ r.validUntil || '-' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>

        <div class="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3">
          <button type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold" [disabled]="isImporting()" (click)="closed.emit()">{{ t('Cancel', 'إلغاء') }}</button>
          <button type="button" class="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            [disabled]="isImporting() || validCount() === 0" (click)="executeImport()">
            @if (isImporting()) { <i class="pi pi-spin pi-spinner"></i> } @else { <i class="pi pi-cloud-upload"></i> }
            {{ t('Import', 'استيراد') }} {{ validCount() }} {{ t('Rows', 'صف') }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class RfqCsvImportDialogComponent {
  private service = inject(ProcurementQuotationsService);

  readonly isArabic = input(false);
  readonly suppliers = input<QuotationSupplierLookup[]>([]);
  readonly closed = output<void>();
  readonly imported = output<{ created: number; rows: number }>();

  protected readonly rawCsv = signal('');
  protected readonly rows = signal<ParsedRfqRow[]>([]);
  protected readonly parseError = signal<string | null>(null);
  protected readonly isImporting = signal(false);
  protected readonly notice = signal<string | null>(null);
  protected readonly noticeError = signal(false);

  protected readonly validCount = computed(() => this.rows().filter(r => r.isValid).length);
  protected readonly invalidCount = computed(() => this.rows().length - this.validCount());

  protected t(en: string, ar: string): string {
    return this.isArabic() ? ar : en;
  }

  protected closeIfIdle(): void {
    if (!this.isImporting()) this.closed.emit();
  }

  protected onPaste(value: string): void {
    this.rawCsv.set(value);
    this.parse(value);
  }

  protected loadSample(): void {
    void navigator.clipboard?.writeText(SAMPLE_CSV).catch(() => undefined);
    this.rawCsv.set(SAMPLE_CSV);
    this.parse(SAMPLE_CSV);
    this.noticeError.set(false);
    this.notice.set(this.t('Sample CSV copied & loaded into preview!', 'تم نسخ ولصق نموذج CSV النموذجي للمعاينة'));
  }

  protected onFile(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    if (!file) return;
    file
      .text()
      .then(text => {
        this.rawCsv.set(text);
        this.parse(text);
      })
      .catch(e => {
        this.noticeError.set(true);
        this.notice.set(this.t('Error reading file: ', 'فشل فتح الملف: ') + String(e));
      })
      .finally(() => (inputEl.value = ''));
  }

  private parse(raw: string): void {
    if (!raw.trim()) {
      this.rows.set([]);
      this.parseError.set(null);
      return;
    }
    try {
      const all = parseCsv(raw);
      if (all.length <= 1) {
        this.rows.set([]);
        this.parseError.set(this.t('CSV has no data rows', 'الملف لا يحتوي على صفوف بيانات'));
        return;
      }
      const list: ParsedRfqRow[] = [];
      for (const row of all.slice(1)) {
        if (row.length === 0 || (row.length === 1 && row[0].trim() === '')) continue;
        const cell = (i: number): string => (row.length > i ? row[i].trim() : '');
        const supplier = cell(0);
        const qtyN = parseFloat(cell(4));
        const priceN = parseFloat(cell(5));
        const quantity = row.length > 4 && Number.isFinite(qtyN) ? qtyN : 1;
        const unitPrice = row.length > 5 && Number.isFinite(priceN) ? priceN : 0;
        let error: string | null = null;
        if (!supplier) error = this.t('Supplier is missing', 'اسم المورد مفقود');
        else if (unitPrice <= 0) error = this.t('Unit price must be > 0', 'السعر يجب أن يكون أكبر من صفر');
        list.push({
          supplier,
          rfqNumber: cell(1),
          refNo: cell(2),
          itemDescription: row.length > 3 ? cell(3) : 'Quoted Item',
          quantity,
          unitPrice,
          validUntil: cell(6),
          remarks: cell(7),
          isValid: error === null,
          error,
        });
      }
      this.rows.set(list);
      this.parseError.set(list.length === 0 ? this.t('No valid rows found', 'لا توجد صفوف صالحة') : null);
    } catch (e) {
      this.rows.set([]);
      this.parseError.set(this.t('CSV Parse Error: ', 'خطأ في تحليل CSV: ') + String(e));
    }
  }

  protected async executeImport(): Promise<void> {
    const valid = this.rows().filter(r => r.isValid);
    if (valid.length === 0) return;
    this.isImporting.set(true);
    this.notice.set(null);
    try {
      const grouped = new Map<string, ParsedRfqRow[]>();
      for (const r of valid) {
        const key = `${r.supplier.toLowerCase()}:::${r.rfqNumber.toLowerCase()}`;
        const g = grouped.get(key) ?? [];
        g.push(r);
        grouped.set(key, g);
      }
      let created = 0;
      for (const group of grouped.values()) {
        const first = group[0];
        const matched = this.suppliers().find(
          s => s.name.trim().toLowerCase() === first.supplier.trim().toLowerCase(),
        );
        const payload: CreateQuotationPayload = {
          supplierId: matched?.id ?? 'sup-custom',
          supplierName: first.supplier,
          remarks: first.remarks || 'Imported via bulk CSV',
          items: group.map(i => ({
            description: i.itemDescription,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            vatRate: 15,
          })),
        };
        if (first.rfqNumber) payload.quotationNumber = first.rfqNumber;
        if (first.refNo) payload.supplierRefNo = first.refNo;
        if (first.validUntil) payload.validUntil = first.validUntil;
        await firstValueFrom(this.service.createQuotation(payload));
        created++;
      }
      this.imported.emit({ created, rows: valid.length });
    } catch (e) {
      this.noticeError.set(true);
      this.notice.set(this.t('Import error: ', 'خطأ أثناء الاستيراد: ') + extractHttpError(e));
    } finally {
      this.isImporting.set(false);
    }
  }
}
