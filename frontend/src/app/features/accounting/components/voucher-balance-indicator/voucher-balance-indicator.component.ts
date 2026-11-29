import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-voucher-balance-indicator',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="balance-indicator-container"
      [class.state-zero]="isZero"
      [class.state-balanced]="isBalanced"
      [class.state-imbalanced]="!isZero && !isBalanced"
    >
      <div class="indicator-icon">
        <i class="pi" [ngClass]="iconClass"></i>
      </div>

      <div class="indicator-details">
        <div class="indicator-title">
          {{ titleText }}
        </div>
        <div class="indicator-amounts">
          <span>Total Debit: <strong>{{ totalDebit | number:'1.2-2' }}</strong></span>
          <span class="separator">•</span>
          <span>Total Credit: <strong>{{ totalCredit | number:'1.2-2' }}</strong></span>
          @if (!isBalanced && !isZero) {
            <span class="separator">•</span>
            <span class="difference-pill">Δ {{ difference | number:'1.2-2' }}</span>
          }
        </div>
      </div>

      <div class="indicator-badge">
        {{ isBalanced ? 'READY' : 'IMBALANCED' }}
      </div>
    </div>
  `,
  styles: [`
    .balance-indicator-container {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 14px 18px;
      border-radius: 12px;
      border: 1.5px solid #d1d5db;
      background: #f9fafb;
      transition: all 0.25s ease;

      &.state-zero {
        border-color: #cbd5e1;
        background: #f8fafc;
        .indicator-icon i { color: #64748b; }
        .indicator-title { color: #475569; }
        .indicator-badge { background: #94a3b8; }
      }

      &.state-balanced {
        border-color: rgba(16, 185, 129, 0.45);
        background: rgba(16, 185, 129, 0.08);
        .indicator-icon i { color: #10b981; }
        .indicator-title { color: #047857; }
        .indicator-badge { background: #10b981; }
      }

      &.state-imbalanced {
        border-color: rgba(239, 68, 68, 0.45);
        background: rgba(239, 68, 68, 0.08);
        .indicator-icon i { color: #ef4444; }
        .indicator-title { color: #b91c1c; }
        .indicator-badge { background: #ef4444; }
      }

      .indicator-icon i {
        font-size: 26px;
      }

      .indicator-details {
        flex: 1;

        .indicator-title {
          font-size: 14px;
          font-weight: 700;
          margin-bottom: 3px;
        }

        .indicator-amounts {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 13px;
          color: #4b5563;

          .separator {
            color: #9ca3af;
          }

          .difference-pill {
            color: #dc2626;
            font-weight: 700;
            background: rgba(239, 68, 68, 0.15);
            padding: 1px 8px;
            border-radius: 6px;
            font-size: 11px;
          }
        }
      }

      .indicator-badge {
        padding: 5px 12px;
        border-radius: 6px;
        color: #ffffff;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.5px;
      }
    }
  `]
})
export class VoucherBalanceIndicatorComponent {
  @Input() totalDebit = 0;
  @Input() totalCredit = 0;
  @Input() missingAccountMessage?: string | null;

  get difference(): number {
    return Math.abs(this.totalDebit - this.totalCredit);
  }

  get isBalanced(): boolean {
    return this.difference < 0.01 && this.totalDebit > 0;
  }

  get isZero(): boolean {
    return this.totalDebit === 0 && this.totalCredit === 0;
  }

  get iconClass(): string {
    if (this.isZero) return 'pi-info-circle';
    return this.isBalanced ? 'pi-check-circle' : 'pi-exclamation-triangle';
  }

  get titleText(): string {
    if (this.isZero) {
      return 'Double-Entry Invariant: Enter line item amounts';
    }
    if (this.isBalanced) {
      return 'Voucher Balanced (Total Dr == Total Cr)';
    }
    if (this.missingAccountMessage) {
      return this.missingAccountMessage;
    }
    return `Imbalanced Voucher: Difference Δ = ${this.difference.toFixed(2)}`;
  }
}
