import { Component, inject, signal, input, output, effect, untracked } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { MessageService, ConfirmationService } from 'primeng/api';
import { ProcurementService, PurchaseOrder, escapeHtml, printHtmlDocument, toNum } from '../../../core/services/procurement.service';
import { errMsg, poStatusTone } from '../procurement-utils';

export const PO_STATUSES = ['ISSUED', 'PARTIAL_RECEIVED', 'RECEIVED', 'COMPLETED', 'CANCELLED'];

export function printPurchaseOrder(po: PurchaseOrder): void {
  const rows = po.items
    .map(
      (i, idx) =>
        `<tr><td>${idx + 1}</td><td>${escapeHtml(i.description)}</td><td class="r">${i.quantity}</td><td class="r">${toNum(i.unitPrice).toFixed(2)}</td><td class="r">${i.vatRate}%</td><td class="r">${toNum(i.totalAmount).toFixed(2)}</td></tr>`,
    )
    .join('');
  printHtmlDocument(
    po.poNumber,
    `<h1>PURCHASE ORDER</h1><div class="muted">${escapeHtml(po.poNumber)} &middot; Status: ${escapeHtml(po.status)}</div>
    <div style="display:flex;flex-wrap:wrap;gap:1rem"><div><strong>Supplier</strong><br>${escapeHtml(po.supplierName)}<br>${escapeHtml(po.supplierAddress ?? '')}<br>${escapeHtml(po.supplierPhone ?? '')} ${escapeHtml(po.supplierEmail ?? '')}<br>VAT: ${escapeHtml(po.supplierTaxNumber ?? '-')}</div>
    <div><strong>Issue Date:</strong> ${new Date(po.issueDate).toLocaleDateString()}<br><strong>Expected Delivery:</strong> ${po.expectedDeliveryDate ? new Date(po.expectedDeliveryDate).toLocaleDateString() : '-'}<br><strong>Currency:</strong> ${escapeHtml(po.currency)}</div></div>
    <table><thead><tr><th>#</th><th>Description</th><th class="r">Qty</th><th class="r">Unit Price</th><th class="r">VAT</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="tot"><tr><td>Subtotal</td><td class="r">${toNum(po.subtotalAmount).toFixed(2)}</td></tr><tr><td>VAT</td><td class="r">${toNum(po.vatAmount).toFixed(2)}</td></tr><tr><td><strong>Total</strong></td><td class="r"><strong>${escapeHtml(po.currency)} ${toNum(po.totalAmount).toFixed(2)}</strong></td></tr></table>
    ${po.notes ? `<p><strong>Notes:</strong> ${escapeHtml(po.notes)}</p>` : ''}`,
  );
}

@Component({
  selector: 'app-purchase-order-details-dialog',
  imports: [FormsModule, DatePipe, DecimalPipe, DialogModule, ButtonModule],
  styleUrl: '../procurement-shared.scss',
  host: { '[style.display]': '"contents"' },
  template: `
    <p-dialog
      [header]="'Purchase Order ' + (po()?.poNumber ?? '')"
      [visible]="visible()"
      (visibleChange)="visibleChange.emit($event)"
      [modal]="true"
      [style]="{ width: '900px', maxWidth: '96vw' }"
      [draggable]="false"
    >
      @if (current(); as p) {
        <div class="toolbar">
          <span class="badge" [class]="'badge ' + tone(p.status)">{{ p.status }}</span>
          <div class="filters">
            <label for="po-status-change" class="muted">Update status</label>
            <select id="po-status-change" class="native-input" [ngModel]="p.status" (ngModelChange)="updateStatus($event)" [disabled]="busy()">
              @for (s of statuses; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </div>
        </div>

        <div class="detail-grid">
          <div><span class="k">Supplier</span><span class="v">{{ p.supplierName }}</span></div>
          <div><span class="k">Supplier VAT</span><span class="v">{{ p.supplierTaxNumber || '-' }}</span></div>
          <div><span class="k">Contact</span><span class="v">{{ p.supplierPhone || '-' }} {{ p.supplierEmail || '' }}</span></div>
          <div><span class="k">Address</span><span class="v">{{ p.supplierAddress || '-' }}</span></div>
          <div><span class="k">Issue Date</span><span class="v">{{ p.issueDate | date: 'mediumDate' }}</span></div>
          <div><span class="k">Expected Delivery</span><span class="v">{{ p.expectedDeliveryDate ? (p.expectedDeliveryDate | date: 'mediumDate') : '-' }}</span></div>
          <div><span class="k">Comparative Statement</span><span class="v mono">{{ p.csId || '-' }}</span></div>
          <div><span class="k">Quotation</span><span class="v mono">{{ p.quotationId || '-' }}</span></div>
        </div>

        <div style="overflow-x: auto">
          <table class="items-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Description</th>
                <th scope="col" class="text-right">Qty</th>
                <th scope="col" class="text-right">Unit Price</th>
                <th scope="col" class="text-right">VAT %</th>
                <th scope="col" class="text-right">VAT</th>
                <th scope="col" class="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              @for (i of p.items; track $index) {
                <tr>
                  <td>{{ $index + 1 }}</td>
                  <td>
                    {{ i.description }}
                    @if (i.productId) {
                      <div class="muted">SKU: {{ i.productId }}</div>
                    }
                  </td>
                  <td class="text-right">{{ i.quantity }}</td>
                  <td class="text-right">{{ i.unitPrice | number: '1.2-2' }}</td>
                  <td class="text-right">{{ i.vatRate }}%</td>
                  <td class="text-right">{{ i.vatAmount | number: '1.2-2' }}</td>
                  <td class="text-right strong">{{ i.totalAmount | number: '1.2-2' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="7" class="text-center muted">No line items</td></tr>
              }
            </tbody>
          </table>
        </div>
        <div class="totals">
          <div class="row"><span>Subtotal</span><span>{{ p.currency }} {{ +p.subtotalAmount | number: '1.2-2' }}</span></div>
          <div class="row"><span>VAT</span><span>{{ p.currency }} {{ +p.vatAmount | number: '1.2-2' }}</span></div>
          <div class="row grand"><span>Total</span><span>{{ p.currency }} {{ +p.totalAmount | number: '1.2-2' }}</span></div>
        </div>

        <div class="field" style="margin-top: 1rem">
          <label for="po-notes-edit">Notes</label>
          <textarea id="po-notes-edit" rows="2" class="native-input" [ngModel]="notes()" (ngModelChange)="notes.set($event)"></textarea>
        </div>
      }

      <ng-template #footer>
        <div class="dialog-footer">
          <p-button label="Delete" icon="pi pi-trash" severity="danger" [text]="true" (onClick)="remove()" [disabled]="busy()" />
          <p-button label="Print" icon="pi pi-print" [outlined]="true" (onClick)="print()" />
          <p-button label="Save Notes" icon="pi pi-save" [outlined]="true" (onClick)="saveNotes()" [loading]="busy()" />
          <p-button label="Close" (onClick)="visibleChange.emit(false)" />
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class PurchaseOrderDetailsDialogComponent {
  private procurement = inject(ProcurementService);
  private toast = inject(MessageService);
  private confirm = inject(ConfirmationService);

  po = input<PurchaseOrder | null>(null);
  visible = input(false);
  visibleChange = output<boolean>();
  changed = output<void>();

  readonly statuses = PO_STATUSES;
  current = signal<PurchaseOrder | null>(null);
  notes = signal('');
  busy = signal(false);

  constructor() {
    effect(() => {
      const p = this.po();
      const v = this.visible();
      untracked(() => {
        this.current.set(p);
        this.notes.set(p?.notes ?? '');
        if (p && v) {
          // refresh with supplier contact details from GET /procurement/orders/:id
          this.procurement.getPurchaseOrder(p.id).subscribe({ next: (full) => this.current.set(full), error: () => undefined });
        }
      });
    });
  }

  tone = poStatusTone;

  updateStatus(status: string): void {
    const p = this.current();
    if (!p || status === p.status) return;
    this.busy.set(true);
    this.procurement.updatePurchaseOrder(p.id, { status }).subscribe({
      next: (u) => {
        this.busy.set(false);
        this.current.set(u);
        this.toast.add({ severity: 'success', summary: 'Status updated', detail: `${u.poNumber} is now ${u.status}` });
        this.changed.emit();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.add({ severity: 'error', summary: 'Update failed', detail: errMsg(e) });
      },
    });
  }

  saveNotes(): void {
    const p = this.current();
    if (!p) return;
    this.busy.set(true);
    this.procurement.updatePurchaseOrder(p.id, { notes: this.notes() }).subscribe({
      next: (u) => {
        this.busy.set(false);
        this.current.set(u);
        this.toast.add({ severity: 'success', summary: 'Saved', detail: 'Notes updated' });
        this.changed.emit();
      },
      error: (e) => {
        this.busy.set(false);
        this.toast.add({ severity: 'error', summary: 'Save failed', detail: errMsg(e) });
      },
    });
  }

  print(): void {
    const p = this.current();
    if (p) printPurchaseOrder(p);
  }

  remove(): void {
    const p = this.current();
    if (!p) return;
    this.confirm.confirm({
      header: 'Delete Purchase Order',
      message: `Delete ${p.poNumber}? This cannot be undone.`,
      icon: 'pi pi-exclamation-triangle',
      acceptButtonStyleClass: 'p-button-danger',
      accept: () => {
        this.procurement.deletePurchaseOrder(p.id).subscribe({
          next: () => {
            this.toast.add({ severity: 'success', summary: 'Deleted', detail: `${p.poNumber} deleted` });
            this.changed.emit();
            this.visibleChange.emit(false);
          },
          error: (e) => this.toast.add({ severity: 'error', summary: 'Delete failed', detail: errMsg(e) }),
        });
      },
    });
  }
}
