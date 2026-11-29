import { Component, inject, signal, computed, input, output, effect, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MessageService } from 'primeng/api';
import { ProcurementService, PurchaseOrder, GoodsReceivedNote } from '../../../core/services/procurement.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { dateInputToIso, errMsg, todayIso } from '../procurement-utils';

interface SupplierOption {
  id: string;
  name: string;
}

interface GrnLine {
  key: number;
  productId: string | null;
  description: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unitPrice: number;
}

let seq = 0;

export const WAREHOUSES = ['Central Warehouse', 'Main Store - Riyadh', 'Jeddah Logistics Hub', 'Dammam Depot', 'Raw Materials Storage'];

@Component({
  selector: 'app-receive-goods-dialog',
  imports: [FormsModule, DecimalPipe, DialogModule, ButtonModule, InputTextModule, SelectModule],
  styleUrl: '../procurement-shared.scss',
  host: { '[style.display]': '"contents"' },
  template: `
    <p-dialog
      header="Receive Goods (GRN)"
      [visible]="visible()"
      (visibleChange)="visibleChange.emit($event)"
      [modal]="true"
      [style]="{ width: '980px', maxWidth: '96vw' }"
      [draggable]="false"
    >
      <div class="filters" style="display: flex; gap: 0.5rem; margin-bottom: 1rem" role="radiogroup" aria-label="Receipt source">
        <button type="button" class="chip" [class.active]="fromPo()" role="radio" [attr.aria-checked]="fromPo()" (click)="setMode(true)">Against Purchase Order</button>
        <button type="button" class="chip" [class.active]="!fromPo()" role="radio" [attr.aria-checked]="!fromPo()" (click)="setMode(false)">Direct Receipt</button>
      </div>

      <div class="form-grid">
        <div class="field">
          <label for="grn-number">GRN Number</label>
          <input id="grn-number" pInputText [ngModel]="grnNumber()" (ngModelChange)="grnNumber.set($event)" />
        </div>
        @if (fromPo()) {
          <div class="field">
            <label for="grn-po">Purchase Order <span class="req">*</span></label>
            <p-select
              inputId="grn-po"
              [options]="openOrders()"
              optionLabel="label"
              optionValue="id"
              [filter]="true"
              filterBy="label"
              placeholder="Select PO"
              [ngModel]="selectedPoId()"
              (ngModelChange)="selectPo($event)"
              appendTo="body"
            />
          </div>
        } @else {
          <div class="field">
            <label for="grn-supplier">Supplier <span class="req">*</span></label>
            <p-select
              inputId="grn-supplier"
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
        }
        <div class="field">
          <label for="grn-wh">Warehouse</label>
          <select id="grn-wh" class="native-input" [ngModel]="warehouse()" (ngModelChange)="warehouse.set($event)">
            @for (w of warehouses; track w) {
              <option [value]="w">{{ w }}</option>
            }
          </select>
        </div>
        <div class="field">
          <label for="grn-date">Received Date</label>
          <input id="grn-date" type="date" class="native-input" [ngModel]="receivedDate()" (ngModelChange)="receivedDate.set($event)" />
        </div>
        <div class="field">
          <label for="grn-dn">Delivery Note #</label>
          <input id="grn-dn" pInputText [ngModel]="deliveryNote()" (ngModelChange)="deliveryNote.set($event)" />
        </div>
      </div>

      <div class="toolbar">
        <span class="section-title">Received Items</span>
        <div class="filters">
          @if (fromPo() && lines().length) {
            <p-button label="Receive All in Full" icon="pi pi-check-square" size="small" [text]="true" (onClick)="receiveAll()" />
          }
          <p-button icon="pi pi-plus" label="Add Item" size="small" [outlined]="true" (onClick)="addLine()" />
        </div>
      </div>
      <div style="overflow-x: auto">
        <table class="items-table">
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col">Ordered</th>
              <th scope="col">Received</th>
              <th scope="col">Unit Price</th>
              <th scope="col" class="text-right">Value</th>
              <th scope="col"><span class="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            @for (l of lines(); track l.key; let i = $index) {
              <tr>
                <td style="min-width: 220px"><input pInputText [attr.aria-label]="'Description line ' + (i + 1)" [ngModel]="l.description" (ngModelChange)="patch(l.key, { description: $event })" /></td>
                <td><input type="number" min="0" class="native-input num-in" [attr.aria-label]="'Ordered qty line ' + (i + 1)" [ngModel]="l.orderedQuantity" (ngModelChange)="patch(l.key, { orderedQuantity: +$event || 0 })" /></td>
                <td>
                  <input type="number" min="0" class="native-input num-in" [attr.aria-label]="'Received qty line ' + (i + 1)" [ngModel]="l.receivedQuantity" (ngModelChange)="patch(l.key, { receivedQuantity: +$event || 0 })" />
                  @if (l.orderedQuantity > 0 && l.receivedQuantity > l.orderedQuantity) {
                    <div class="muted" style="color: #b45309">Over-receipt</div>
                  }
                </td>
                <td><input type="number" min="0" step="0.01" class="native-input num-in" [attr.aria-label]="'Unit price line ' + (i + 1)" [ngModel]="l.unitPrice" (ngModelChange)="patch(l.key, { unitPrice: +$event || 0 })" /></td>
                <td class="text-right strong">{{ l.receivedQuantity * l.unitPrice | number: '1.2-2' }}</td>
                <td><p-button icon="pi pi-trash" severity="danger" [text]="true" size="small" ariaLabel="Remove line" (onClick)="removeLine(l.key)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="text-center muted">{{ fromPo() ? 'Select a purchase order to load its items.' : 'Add items received.' }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <div class="totals">
        <div class="row"><span>Total Ordered</span><span>{{ totalOrdered() }}</span></div>
        <div class="row"><span>Total Received</span><span>{{ totalReceived() }}</span></div>
        <div class="row grand"><span>Est. Value</span><span>{{ tenantSettings.currencySymbol() }} {{ totalValue() | number: '1.2-2' }}</span></div>
      </div>

      <div class="field" style="margin-top: 1rem">
        <label for="grn-remarks">Remarks</label>
        <textarea id="grn-remarks" rows="2" class="native-input" [ngModel]="remarks()" (ngModelChange)="remarks.set($event)"></textarea>
      </div>

      <ng-template #footer>
        <div class="dialog-footer">
          <p-button label="Cancel" [text]="true" (onClick)="visibleChange.emit(false)" />
          <p-button label="Record GRN" icon="pi pi-box" [loading]="saving()" (onClick)="submit()" />
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class ReceiveGoodsDialogComponent {
  private procurement = inject(ProcurementService);
  private http = inject(HttpClient);
  private toast = inject(MessageService);
  tenantSettings = inject(TenantSettingsService);

  visible = input(false);
  /** Optional PO to preselect (e.g. opened from Purchase Orders screen). */
  initialPo = input<PurchaseOrder | null>(null);
  visibleChange = output<boolean>();
  created = output<GoodsReceivedNote>();

  readonly warehouses = WAREHOUSES;
  orders = signal<PurchaseOrder[]>([]);
  suppliers = signal<SupplierOption[]>([]);

  fromPo = signal(true);
  grnNumber = signal('');
  selectedPoId = signal<string | null>(null);
  supplierId = signal<string | null>(null);
  warehouse = signal(WAREHOUSES[0]);
  receivedDate = signal(todayIso());
  deliveryNote = signal('');
  remarks = signal('');
  lines = signal<GrnLine[]>([]);
  saving = signal(false);

  openOrders = computed(() =>
    this.orders()
      .filter((o) => !['CANCELLED', 'COMPLETED'].includes((o.status || '').toUpperCase()) || o.id === this.selectedPoId())
      .map((o) => ({ id: o.id, label: `${o.poNumber} - ${o.supplierName} (${o.status})` })),
  );
  totalOrdered = computed(() => this.lines().reduce((s, l) => s + l.orderedQuantity, 0));
  totalReceived = computed(() => this.lines().reduce((s, l) => s + l.receivedQuantity, 0));
  totalValue = computed(() => this.lines().reduce((s, l) => s + l.receivedQuantity * l.unitPrice, 0));

  constructor() {
    effect(() => {
      if (this.visible()) {
        const po = this.initialPo();
        untracked(() => this.reset(po));
      }
    });
  }

  private reset(po: PurchaseOrder | null): void {
    this.fromPo.set(true);
    this.grnNumber.set('');
    this.selectedPoId.set(null);
    this.supplierId.set(null);
    this.warehouse.set(WAREHOUSES[0]);
    this.receivedDate.set(todayIso());
    this.deliveryNote.set('');
    this.remarks.set('');
    this.lines.set([]);
    this.procurement.fetchNextDocumentNumber('GRN').subscribe((n) => this.grnNumber.set(n));
    this.procurement.getPurchaseOrders().subscribe({
      next: (list) => {
        this.orders.set(list);
        if (po) this.selectPo(po.id);
      },
    });
    if (po) {
      this.orders.update((l) => (l.some((o) => o.id === po.id) ? l : [po, ...l]));
      this.selectPo(po.id);
    }
    if (!this.suppliers().length) {
      this.http.get<unknown>('/suppliers').subscribe({
        next: (r) => {
          const env = r as { data?: SupplierOption[]; suppliers?: SupplierOption[] };
          const list = Array.isArray(r) ? (r as SupplierOption[]) : env.data || env.suppliers || [];
          this.suppliers.set(list.map((s) => ({ id: s.id, name: s.name })));
        },
      });
    }
  }

  setMode(fromPo: boolean): void {
    this.fromPo.set(fromPo);
    this.selectedPoId.set(null);
    this.lines.set(fromPo ? [] : [this.blank()]);
  }

  selectPo(id: string): void {
    this.selectedPoId.set(id);
    const po = this.orders().find((o) => o.id === id);
    if (!po) return;
    this.supplierId.set(po.supplierId);
    this.lines.set(
      po.items.map((i) => ({
        key: ++seq,
        productId: i.productId ?? null,
        description: i.description,
        orderedQuantity: Number(i.quantity) || 0,
        receivedQuantity: Number(i.quantity) || 0,
        unitPrice: Number(i.unitPrice) || 0,
      })),
    );
  }

  private blank(): GrnLine {
    return { key: ++seq, productId: null, description: '', orderedQuantity: 0, receivedQuantity: 1, unitPrice: 0 };
  }

  addLine(): void {
    this.lines.update((l) => [...l, this.blank()]);
  }
  removeLine(key: number): void {
    this.lines.update((l) => l.filter((x) => x.key !== key));
  }
  patch(key: number, p: Partial<GrnLine>): void {
    this.lines.update((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  }
  receiveAll(): void {
    this.lines.update((l) => l.map((x) => ({ ...x, receivedQuantity: x.orderedQuantity })));
  }

  submit(): void {
    const po = this.fromPo() ? this.orders().find((o) => o.id === this.selectedPoId()) : undefined;
    if (this.fromPo() && !po) {
      this.toast.add({ severity: 'warn', summary: 'PO required', detail: 'Select a purchase order.' });
      return;
    }
    const supplierId = po?.supplierId ?? this.supplierId();
    if (!supplierId) {
      this.toast.add({ severity: 'warn', summary: 'Supplier required', detail: 'Select a supplier.' });
      return;
    }
    const items = this.lines().filter((l) => l.receivedQuantity > 0);
    if (!items.length) {
      this.toast.add({ severity: 'warn', summary: 'No items', detail: 'Enter received quantity for at least one item.' });
      return;
    }
    this.saving.set(true);
    this.procurement
      .createGoodsReceivedNote({
        grnNumber: this.grnNumber().trim() || undefined,
        poId: po?.id ?? null,
        poNumber: po?.poNumber ?? null,
        supplierId,
        warehouseId: this.warehouse(),
        receivedDate: dateInputToIso(this.receivedDate()) ?? new Date().toISOString(),
        deliveryNoteNumber: this.deliveryNote().trim(),
        remarks: this.remarks().trim(),
        items: items.map((l) => ({
          productId: l.productId,
          description: l.description.trim() || 'Goods Item',
          orderedQuantity: l.orderedQuantity,
          receivedQuantity: l.receivedQuantity,
          unitPrice: l.unitPrice,
        })),
      })
      .subscribe({
        next: (g) => {
          this.saving.set(false);
          this.toast.add({ severity: 'success', summary: 'GRN recorded', detail: `${g.grnNumber} saved.` });
          this.created.emit(g);
          this.visibleChange.emit(false);
        },
        error: (e) => {
          this.saving.set(false);
          this.toast.add({ severity: 'error', summary: 'Failed to record GRN', detail: errMsg(e) });
        },
      });
  }
}
