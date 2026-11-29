import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChequePrinter, PrintableChequeData } from '../../../../core/utils/cheque-printer.util';
import { NumberToWordsConverter } from '../../../../core/utils/number-to-words.util';

@Component({
  selector: 'app-cheque-print-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div class="modal-dialog" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="header-title">
            <i class="pi pi-credit-card text-emerald"></i>
            <h2>Cheque Leaf Print Layout</h2>
          </div>
          <div class="header-actions">
            <button type="button" class="btn-print" (click)="printCheque()">
              <i class="pi pi-print"></i>
              <span>Print Cheque</span>
            </button>
            <button type="button" class="btn-close" (click)="close()">
              <i class="pi pi-times"></i>
            </button>
          </div>
        </div>

        <!-- Cheque Preview Sheet (210mm x 90mm aspect ratio) -->
        <div class="cheque-preview-container">
          <div class="cheque-leaf">
            <!-- A/C Payee Stamp -->
            @if (chequeData.isAcPayeeOnly !== false) {
              <div class="ac-payee-stamp">A/C PAYEE ONLY</div>
            }

            <!-- Spaced Date Box -->
            <div class="cheque-date">{{ formattedDate }}</div>

            <!-- Payee Name -->
            <div class="cheque-payee">
              <span class="field-label">Pay to the order of:</span>
              <span class="payee-name">{{ chequeData.payeeName || 'Beneficiary' }}</span>
            </div>

            <!-- Amount in Words -->
            <div class="cheque-words">
              {{ amountInWords }}
            </div>

            <!-- Amount in Figures -->
            <div class="cheque-amount-box">
              ** {{ chequeData.amount | number:'1.2-2' }} **
            </div>

            <!-- Footer Details -->
            <div class="cheque-footer">
              <span>Cheque #{{ chequeData.chequeNumber }}</span>
              <span class="divider">|</span>
              <span>{{ chequeData.bankAccountName || 'Bank Operating Account' }}</span>
            </div>
          </div>
        </div>

        <!-- Dialog Footer -->
        <div class="modal-footer">
          <span class="note">Standard Bank Cheque Dimensions: 210mm × 90mm</span>
          <button type="button" class="btn-cancel" (click)="close()">Close</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10000;
      background: rgba(15, 23, 42, 0.65);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }

    .modal-dialog {
      background: #ffffff;
      border-radius: 16px;
      width: 100%;
      max-width: 860px;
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

      .header-title {
        display: flex;
        align-items: center;
        gap: 10px;

        i {
          font-size: 22px;
          color: #059669;
        }

        h2 {
          margin: 0;
          font-size: 18px;
          font-weight: 700;
          color: #1e293b;
        }
      }

      .header-actions {
        display: flex;
        align-items: center;
        gap: 10px;

        .btn-print {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 14px;
          background: #059669;
          color: #ffffff;
          border: none;
          border-radius: 6px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;

          &:hover {
            background: #047857;
          }
        }

        .btn-close {
          background: none;
          border: none;
          font-size: 16px;
          color: #64748b;
          cursor: pointer;

          &:hover {
            color: #0f172a;
          }
        }
      }
    }

    .cheque-preview-container {
      padding: 30px;
      background: #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: center;

      .cheque-leaf {
        width: 720px;
        height: 310px;
        background: #fcfdfa;
        border: 2px solid #cbd5e1;
        border-radius: 6px;
        position: relative;
        padding: 20px 30px;
        box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
        box-sizing: border-box;

        .ac-payee-stamp {
          position: absolute;
          left: 30px;
          top: 20px;
          border: 1.5px solid #000;
          padding: 3px 8px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.5px;
        }

        .cheque-date {
          position: absolute;
          right: 30px;
          top: 22px;
          font-family: monospace;
          font-size: 16px;
          font-weight: 800;
          letter-spacing: 4px;
          background: #ffffff;
          padding: 2px 8px;
          border: 1px solid #cbd5e1;
          border-radius: 4px;
        }

        .cheque-payee {
          position: absolute;
          left: 40px;
          top: 90px;
          display: flex;
          align-items: baseline;
          gap: 10px;

          .field-label {
            font-size: 11px;
            color: #64748b;
            font-weight: 600;
          }

          .payee-name {
            font-size: 17px;
            font-weight: 800;
            color: #0f172a;
            border-bottom: 1px dashed #94a3b8;
            min-width: 380px;
            padding-bottom: 2px;
          }
        }

        .cheque-words {
          position: absolute;
          left: 40px;
          top: 145px;
          width: 440px;
          font-size: 13.5px;
          font-weight: 800;
          color: #1e3a8a;
          line-height: 1.5;
          border-bottom: 1px dashed #94a3b8;
          padding-bottom: 2px;
        }

        .cheque-amount-box {
          position: absolute;
          right: 30px;
          top: 145px;
          font-family: monospace;
          font-size: 18px;
          font-weight: 800;
          color: #0f172a;
          background: #ffffff;
          border: 1.5px solid #0f172a;
          padding: 6px 14px;
          border-radius: 4px;
        }

        .cheque-footer {
          position: absolute;
          left: 40px;
          bottom: 20px;
          font-size: 11px;
          color: #64748b;
          display: flex;
          align-items: center;
          gap: 8px;

          .divider {
            color: #cbd5e1;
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
      background: #ffffff;

      .note {
        font-size: 12px;
        color: #64748b;
      }

      .btn-cancel {
        padding: 7px 16px;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
        color: #475569;
        cursor: pointer;

        &:hover {
          background: #f1f5f9;
        }
      }
    }
  `]
})
export class ChequePrintModalComponent {
  @Input({ required: true }) chequeData!: PrintableChequeData;
  @Output() closeDialog = new EventEmitter<void>();

  get formattedDate(): string {
    const d = this.chequeData.dateStr ? new Date(this.chequeData.dateStr) : new Date();
    const dd = d.getDate().toString().padStart(2, '0');
    const mm = (d.getMonth() + 1).toString().padStart(2, '0');
    const yyyy = d.getFullYear().toString();
    return `${dd}   ${mm}   ${yyyy}`;
  }

  get amountInWords(): string {
    return NumberToWordsConverter.amountToWordsCheque(
      this.chequeData.amount,
      this.chequeData.currency || 'Saudi Riyals',
      this.chequeData.subUnit || 'Halalas'
    );
  }

  printCheque(): void {
    ChequePrinter.printCheque(this.chequeData);
  }

  close(): void {
    this.closeDialog.emit();
  }
}
