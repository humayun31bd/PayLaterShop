import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { JournalEntry } from '../../../../core/models/accounting.models';
import { VoucherPdfPrinter } from '../../../../core/utils/voucher-pdf-printer.util';
import { TenantSettingsService } from '../../../../core/services/tenant-settings.service';

@Component({
  selector: 'app-voucher-preview-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div class="modal-dialog" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="header-left">
            <span class="type-badge" [ngClass]="'type-' + (voucher.voucherType || 'JV').toLowerCase()">
              {{ voucher.voucherType || 'JV' }}
            </span>
            <h2 class="voucher-num">{{ voucher.voucherNumber || voucher.entryNumber }}</h2>
          </div>
          <div class="header-right">
            <button type="button" class="print-btn" (click)="printVoucher()">
              <i class="pi pi-print"></i>
              <span>Print</span>
            </button>
            <button type="button" class="close-btn" (click)="close()">
              <i class="pi pi-times"></i>
            </button>
          </div>
        </div>

        <div class="printable-voucher-content" id="printable-voucher">
          <!-- Metadata Chips -->
          <div class="metadata-chips">
            <div class="meta-chip">
              <i class="pi pi-calendar"></i>
              <span><strong>Date:</strong> {{ (voucher.voucherDate || voucher.entryDate) | date:'yyyy-MM-dd' }}</span>
            </div>
            <div class="meta-chip">
              <i class="pi pi-calendar-plus"></i>
              <span><strong>Fiscal Year:</strong> {{ voucher.fiscalYear || '2026-2027' }} (P{{ voucher.periodNumber || 4 }})</span>
            </div>
            <div class="meta-chip" [class.chip-posted]="voucher.status === 'POSTED' || voucher.status === 'APPROVED'">
              <i class="pi pi-check-circle"></i>
              <span><strong>Status:</strong> {{ voucher.status }}</span>
            </div>
            @if (voucher.chequeNumber) {
              <div class="meta-chip chip-indigo">
                <i class="pi pi-wallet"></i>
                <span><strong>Cheque:</strong> {{ voucher.chequeNumber }}</span>
              </div>
            }
            @if (voucher.payeeName) {
              <div class="meta-chip">
                <i class="pi pi-user"></i>
                <span><strong>Payee:</strong> {{ voucher.payeeName }}</span>
              </div>
            }
          </div>

          <!-- Narration Card -->
          @if (voucher.description || voucher.narration) {
            <div class="narration-card">
              <div class="narration-label">Narration / Description:</div>
              <div class="narration-body">{{ voucher.description || voucher.narration }}</div>
            </div>
          }

          <!-- Lines Table -->
          <div class="lines-table-container">
            <table class="voucher-table">
              <thead>
                <tr>
                  <th style="width: 120px;">Code</th>
                  <th>Account Name</th>
                  <th>Cost Center (Ref)</th>
                  <th class="text-right" style="width: 140px;">Debit ({{ tenantSettings.currencySymbol() }})</th>
                  <th class="text-right" style="width: 140px;">Credit ({{ tenantSettings.currencySymbol() }})</th>
                </tr>
              </thead>
              <tbody>
                @for (line of voucher.lines; track $index) {
                  <tr>
                    <td class="font-mono">{{ line.accountCode || '-' }}</td>
                    <td class="font-medium">{{ line.accountName || line.description || 'Line Item' }}</td>
                    <td>
                      @if (line.costCenterName) {
                        <div class="cc-badge">
                          <span>{{ line.costCenterCode ? '[' + line.costCenterCode + '] ' : '' }}{{ line.costCenterName }}</span>
                          @if (line.costCenterRef) {
                            <small class="cc-ref">Ref: {{ line.costCenterRef }}</small>
                          }
                        </div>
                      } @else {
                        <span class="text-muted">-</span>
                      }
                    </td>
                    <td class="text-right font-mono">
                      {{ line.debit > 0 ? (line.debit | number:'1.2-2') : '-' }}
                    </td>
                    <td class="text-right font-mono">
                      {{ line.credit > 0 ? (line.credit | number:'1.2-2') : '-' }}
                    </td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr class="total-row">
                  <td colspan="3" class="text-bold">TOTAL</td>
                  <td class="text-right font-mono text-bold">{{ totalDebit | number:'1.2-2' }}</td>
                  <td class="text-right font-mono text-bold">{{ totalCredit | number:'1.2-2' }}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <!-- 4-Tier Signatures Block -->
          <div class="signature-block">
            <div class="sig-box">
              <div class="sig-line"></div>
              <div class="sig-title">Prepared By</div>
            </div>
            <div class="sig-box">
              <div class="sig-line"></div>
              <div class="sig-title">Checked By</div>
            </div>
            <div class="sig-box">
              <div class="sig-line"></div>
              <div class="sig-title">Approved By</div>
            </div>
            <div class="sig-box">
              <div class="sig-line"></div>
              <div class="sig-title">Payee Signature</div>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div class="modal-footer">
          <div class="footer-note">Audited Voucher Document • System Generated</div>
          <button type="button" class="btn-close-modal" (click)="close()">Close Preview</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10000;
      background: rgba(15, 23, 42, 0.6);
      backdrop-filter: blur(3px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }

    .modal-dialog {
      background: #ffffff;
      border-radius: 16px;
      width: 100%;
      max-width: 820px;
      max-height: 88vh;
      display: flex;
      flex-direction: column;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
      overflow: hidden;
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 24px;
      border-bottom: 1px solid #e2e8f0;

      .header-left {
        display: flex;
        align-items: center;
        gap: 12px;

        .type-badge {
          padding: 4px 10px;
          border-radius: 6px;
          font-weight: 800;
          font-size: 13px;
          color: #ffffff;
          background: #4f46e5;

          &.type-pv { background: #ea580c; }
          &.type-rv { background: #059669; }
          &.type-cv { background: #0284c7; }
          &.type-jv { background: #4f46e5; }
        }

        .voucher-num {
          margin: 0;
          font-size: 19px;
          font-weight: 700;
          color: #1e293b;
        }
      }

      .header-right {
        display: flex;
        align-items: center;
        gap: 10px;

        .print-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 14px;
          border-radius: 6px;
          background: #f1f5f9;
          border: 1px solid #cbd5e1;
          color: #334155;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;

          &:hover {
            background: #e2e8f0;
          }
        }

        .close-btn {
          background: none;
          border: none;
          font-size: 16px;
          color: #64748b;
          cursor: pointer;
          padding: 4px;

          &:hover {
            color: #0f172a;
          }
        }
      }
    }

    .printable-voucher-content {
      flex: 1;
      overflow-y: auto;
      padding: 24px;

      .metadata-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        margin-bottom: 18px;

        .meta-chip {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          border-radius: 20px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          font-size: 12.5px;
          color: #475569;

          i {
            color: #64748b;
          }

          &.chip-posted {
            background: #ecfdf5;
            border-color: #a7f3d0;
            color: #047857;
            i { color: #059669; }
          }

          &.chip-indigo {
            background: #eef2ff;
            border-color: #c7d2fe;
            color: #4338ca;
            i { color: #4f46e5; }
          }
        }
      }

      .narration-card {
        padding: 12px 16px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        margin-bottom: 20px;

        .narration-label {
          font-size: 11px;
          font-weight: 700;
          color: #64748b;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          margin-bottom: 4px;
        }

        .narration-body {
          font-size: 13.5px;
          color: #1e293b;
        }
      }

      .lines-table-container {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        overflow: hidden;
        margin-bottom: 30px;

        .voucher-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;

          th {
            background: #f1f5f9;
            padding: 10px 14px;
            text-align: left;
            font-weight: 700;
            color: #475569;
            border-bottom: 1px solid #e2e8f0;
          }

          td {
            padding: 10px 14px;
            border-bottom: 1px solid #f1f5f9;
            color: #334155;
          }

          .total-row {
            background: #f8fafc;
            border-top: 2px solid #cbd5e1;

            td {
              padding: 12px 14px;
              color: #0f172a;
            }
          }

          .text-right { text-align: right; }
          .text-bold { font-weight: 700; }
          .font-mono { font-family: monospace; }
          .font-medium { font-weight: 600; color: #1e293b; }
          .text-muted { color: #94a3b8; }

          .cc-badge {
            display: flex;
            flex-direction: column;
            gap: 2px;
            font-size: 12px;

            .cc-ref {
              font-size: 10.5px;
              color: #2563eb;
              font-weight: 600;
            }
          }
        }
      }

      .signature-block {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 20px;
        margin-top: 20px;
        padding-top: 10px;

        .sig-box {
          text-align: center;

          .sig-line {
            height: 1px;
            background: #cbd5e1;
            margin-bottom: 8px;
          }

          .sig-title {
            font-size: 12px;
            font-weight: 600;
            color: #64748b;
          }
        }
      }
    }

    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 24px;
      border-top: 1px solid #e2e8f0;
      background: #f8fafc;

      .footer-note {
        font-size: 12px;
        color: #64748b;
      }

      .btn-close-modal {
        padding: 7px 16px;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
        color: #334155;
        cursor: pointer;

        &:hover {
          background: #f1f5f9;
        }
      }
    }

    @media print {
      body * {
        visibility: hidden;
      }
      #printable-voucher, #printable-voucher * {
        visibility: visible;
      }
      #printable-voucher {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
      }
    }
  `]
})
export class VoucherPreviewModalComponent {
  tenantSettings = inject(TenantSettingsService);
  @Input({ required: true }) voucher!: JournalEntry;
  @Output() closeDialog = new EventEmitter<void>();

  get totalDebit(): number {
    return (this.voucher?.lines || []).reduce((sum, l) => sum + (l.debit || 0), 0);
  }

  get totalCredit(): number {
    return (this.voucher?.lines || []).reduce((sum, l) => sum + (l.credit || 0), 0);
  }

  printVoucher(): void {
    VoucherPdfPrinter.printVoucher({
      voucherNumber: this.voucher.voucherNumber || this.voucher.entryNumber,
      companyName: this.tenantSettings.tenantName(),
      vatNumber: this.tenantSettings.vatNumber(),
      voucherType: this.voucher.voucherType || 'JV',
      dateStr: (this.voucher.voucherDate || this.voucher.entryDate)?.split('T')[0] || new Date().toISOString().split('T')[0],
      fiscalYear: this.voucher.fiscalYear || '2026-2027',
      periodNumber: this.voucher.periodNumber || 4,
      narration: this.voucher.narration || this.voucher.description,
      totalAmount: Math.max(this.totalDebit, this.totalCredit),
      status: this.voucher.status,
      payeeName: this.voucher.payeeName,
      chequeNumber: this.voucher.chequeNumber,
      lines: (this.voucher.lines || []).map(l => ({
        code: l.accountCode,
        accountName: l.accountName,
        description: l.description,
        debit: l.debit,
        credit: l.credit,
        costCenterName: l.costCenterName,
        costCenterCode: l.costCenterCode,
        costCenterRef: l.costCenterRef
      }))
    });
  }

  close(): void {
    this.closeDialog.emit();
  }
}
