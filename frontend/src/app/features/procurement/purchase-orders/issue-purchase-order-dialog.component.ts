import { Component, inject, signal, computed, input, output, effect, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MessageService } from 'primeng/api';
import { HttpClient } from '@angular/common/http';
import { ProcurementService, PurchaseOrder } from '../../../core/services/procurement.service';
import { ProductsService, ProductItem } from '../../../core/services/products.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { dateInputToIso, errMsg, todayIso } from '../procurement-utils';

interface SupplierOption {
  id: string;
  name: string;
}

interface PoLine {
  key: number;
  productId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
}

let lineSeq = 0;

@Component({
  selector: 'app-issue-purchase-order-dialog',
  imports: [FormsModule, DecimalPipe, DialogModule, ButtonModule, InputTextModule, SelectModule],
  styleUrl: '../procurement-shared.scss',
  template: `
    <p-dialog
      header="Issue Purchase Order"
      [visible]="visible()"
      (visibleChange)="visibleChange.emit($event)"
      [modal]="true"
      [style]="{ width: '960px', maxWidth: '96vw' }"
      [draggable]="false"
    >
      <div class="form-grid">
        <div class="field">
          <label for="po-number">PO Number</label>
          <input id="po-number" pInputText [ngModel]="poNumber()" (ngModelChange)="poNumber.set($event)" />
        </div>
        <div class="field">
          <label for="po-supplier">Supplier <span class="req">*</span></label>
          <p-select
            inputId="po-supplier"
            [options]="suppliers()"
            optionLabel="name"
            optionValue="id"
            [filter]="true"
            filterBy="name"
            placeholder="Select supplier"
            [ngModel]="supplierId()"
            (ngModelChange)="supplierId.set($event)"
            appendTo="body"
          />
        </div>
        <div class="field">
          <label for="po-issue">Issue Date</label>
          <input id="po-issue" type="date" class="native-input" [ngModel]="issueDate()" (ngModelChange)="issueDate.set($event)" />
        </div>
        <div class="field">
          <label for="po-delivery">Expected Delivery</label>
          <input id="po-delivery" type="date" class="native-input" [ngModel]="deliveryDate()" (ngModelChange)="deliveryDate.set($event)" />
        </div>
      </div>

      <div class="toolbar">
        <span class="section-title">Line Items</span>
        <p-button icon="pi pi-plus" label="Add Item" size="small" [outlined]="true" (onClick)="addLine()" />
      </div>
      <div style="overflow-x: auto">
        <table class="items-table">
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col">Description</th>
              <th scope="col">Qty</th>
              <th scope="col">Unit Price</th>
              <th scope="col">VAT %</th>
              <th scope="col" class="text-right">Total</th>
              <th scope="col"><span class="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            @for (l of lines(); track l.key; let i = $index) {
              <tr>
                <td style="min-width: 180px">
                  <select class="native-input" [attr.aria-label]="'Product for line ' + (i + 1)" [ngModel]="l.productId ?? ''" (ngModelChange)="pickProduct(l.key, $event)">
                    <option value="">Custom item</option>
                    @for (p of products(); track p.id) {
                      <option [value]="p.id">{{ p.name }}{{ p.sku ? ' (' + p.sku + ')' : '' }}</option>
                    }
                  </select>
                </td>
                <td style="min-width: 200px">
                  <input pInputText [attr.aria-label]="'Description line ' + (i + 1)" [ngModel]="l.description" (ngModelChange)="patch(l.key, { description: $event })" />
                </td>
                <td><input type="number" min="0" class="native-input num-in" [attr.aria-label]="'Quantity line ' + (i + 1)" [ngModel]="l.quantity" (ngModelChange)="patch(l.key, { quantity: +$event || 0 })" /></td>
                <td><input type="number" min="0" step="0.01" class="native-input num-in" [attr.aria-label]="'Unit price line ' + (i + 1)" [ngModel]="l.unitPrice" (ngModelChange)="patch(l.key, { unitPrice: +$event || 0 })" /></td>
                <td>
                  <select class="native-input num-in" [attr.aria-label]="'VAT line ' + (i + 1)" [ngModel]="l.vatRate" (ngModelChange)="patch(l.key, { vatRate: +$event })">
                    <option [ngValue]="15">15%</option>
                    <option [ngValue]="0">0%</option>
                  </select>
                </td>
                <td class="text-right strong">{{ lineTotal(l) | number: '1.2-2' }}</td>
                <td>
                  <p-button icon="pi pi-trash" severity="danger" [text]="true" size="small" ariaLabel="Remove line" (onClick)="removeLine(l.key)" [disabled]="lines().length === 1" />
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <div class="totals">
        <div class="row"><span>Subtotal</span><span>{{ tenantSettings.currencySymbol() }} {{ subtotal() | number: '1.2-2' }}</span></div>
        <div class="row"><span>VAT</span><span>{{ tenantSettings.currencySymbol() }} {{ vat() | number: '1.2-2' }}</span></div>
        <div class="row grand"><span>Total</span><span>{{ tenantSettings.currencySymbol() }} {{ subtotal() + vat() | number: '1.2-2' }}</span></div>
      </div>

      <div class="field" style="margin-top: 1rem">
        <label for="po-notes">Notes / Terms</label>
        <textarea id="po-notes" rows="3" class="native-input" [ngModel]="notes()" (ngModelChange)="notes.set($event)"></textarea>
      </div>

      <ng-template #footer>
        <div class="dialog-footer">
          <p-button label="Cancel" [text]="true" (onClick)="visibleChange.emit(false)" />
          <p-button label="Issue PO" icon="pi pi-send" [loading]="saving()" (onClick)="submit()" />
        </div>
      </ng-template>
    </p-dialog>
  `,
  host: { '[style.display]': '"contents"' },
})
export class IssuePurchaseOrderDialogComponent {
  private procurement = inject(ProcurementService);
  private productsService = inject(ProductsService);
  private http = inject(HttpClient);
  private toast = inject(MessageService);
  tenantSettings = inject(TenantSettingsService);

  visible = input(false);
  visibleChange = output<boolean>();
  created = output<PurchaseOrder>();

  suppliers = signal<SupplierOption[]>([]);
  products = signal<ProductItem[]>([]);

  poNumber = signal('');
  supplierId = signal<string | null>(null);
  issueDate = signal(todayIso());
  deliveryDate = signal('');
  notes = signal('');
  lines = signal<PoLine[]>([]);
  saving = signal(false);

  subtotal = computed(() => this.lines().reduce((s, l) => s + l.quantity * l.unitPrice, 0));
  vat = computed(() => this.lines().reduce((s, l) => s + l.quantity * l.unitPrice * (l.vatRate / 100), 0));

  constructor() {
    effect(() => {
      if (this.visible()) untracked(() => this.reset());
    });
  }

  private reset(): void {
    this.poNumber.set('');
    this.supplierId.set(null);
    this.issueDate.set(todayIso());
    this.deliveryDate.set('');
    this.notes.set('');
    this.lines.set([this.newLine()]);
    this.procurement.fetchNextDocumentNumber('PO').subscribe((n) => this.poNumber.set(n));
    if (!this.suppliers().length) {
      this.http.get<unknown>('/suppliers').subscribe({
        next: (r) => {
          const env = r as { data?: SupplierOption[]; suppliers?: SupplierOption[] };
          const list = Array.isArray(r) ? (r as SupplierOption[]) : env.data || env.suppliers || [];
          this.suppliers.set(list.map((s) => ({ id: s.id, name: s.name })));
        },
      });
    }
    if (!this.products().length) {
      this.productsService.getProducts().subscribe({ next: (p) => this.products.set(Array.isArray(p) ? p : []) });
    }
  }

  private newLine(): PoLine {
    return { key: ++lineSeq, productId: null, description: '', quantity: 1, unitPrice: 0, vatRate: 15 };
  }

  addLine(): void {
    this.lines.update((ls) => [...ls, this.newLine()]);
  }

  removeLine(key: number): void {
    this.lines.update((ls) => ls.filter((l) => l.key !== key));
  }

  patch(key: number, p: Partial<PoLine>): void {
    this.lines.update((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  }

  pickProduct(key: number, productId: string): void {
    const prod = this.products().find((p) => p.id === productId);
    if (!prod) {
      this.patch(key, { productId: null });
      return;
    }
    const cost = Number(prod.costPrice ?? prod.price ?? 0) || 0;
    this.patch(key, { productId: prod.id, description: prod.name, unitPrice: cost });
  }

  lineTotal(l: PoLine): number {
    return l.quantity * l.unitPrice * (1 + l.vatRate / 100);
  }

  submit(): void {
    const supplierId = this.supplierId();
    if (!supplierId) {
      this.toast.add({ severity: 'warn', summary: 'Supplier required', detail: 'Please select a supplier.' });
      return;
    }
    const valid = this.lines().filter((l) => l.description.trim() && l.quantity > 0);
    if (!valid.length) {
      this.toast.add({ severity: 'warn', summary: 'Items required', detail: 'Add at least one item with description and quantity.' });
      return;
    }
    const supplierName = this.suppliers().find((s) => s.id === supplierId)?.name ?? 'Supplier';
    this.saving.set(true);
    this.procurement
      .createPurchaseOrder({
        poNumber: this.poNumber().trim() || undefined,
        supplierId,
        supplierName,
        issueDate: dateInputToIso(this.issueDate()) ?? new Date().toISOString(),
        expectedDeliveryDate: dateInputToIso(this.deliveryDate()),
        notes: this.notes().trim(),
        status: 'ISSUED',
        items: valid.map((l) => ({
          productId: l.productId,
          description: l.description.trim(),
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          vatRate: l.vatRate,
        })),
      })
      .subscribe({
        next: (po) => {
          this.saving.set(false);
          this.toast.add({ severity: 'success', summary: 'PO issued', detail: `${po.poNumber} created successfully.` });
          this.created.emit(po);
          this.visibleChange.emit(false);
        },
        error: (e) => {
          this.saving.set(false);
          this.toast.add({ severity: 'error', summary: 'Failed to issue PO', detail: errMsg(e) });
        },
      });
  }
}
