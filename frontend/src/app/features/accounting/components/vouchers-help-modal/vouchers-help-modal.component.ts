import { Component, Output, EventEmitter, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TenantSettingsService } from '../../../../core/services/tenant-settings.service';

@Component({
  selector: 'app-vouchers-help-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div class="modal-dialog" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="header-title">
            <i class="pi pi-receipt text-blue"></i>
            <h2>General Ledger Vouchers Training Manual</h2>
          </div>
          <button type="button" class="close-btn" (click)="close()">
            <i class="pi pi-times"></i>
          </button>
        </div>

        <!-- Navigation Tabs -->
        <div class="modal-tabs">
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 0"
            (click)="activeTab.set(0)"
          >
            <i class="pi pi-tags"></i>
            <span>Voucher Types (RV, PV, CV, JV)</span>
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 1"
            (click)="activeTab.set(1)"
          >
            <i class="pi pi-th-large"></i>
            <span>Panels & Controls</span>
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 2"
            (click)="activeTab.set(2)"
          >
            <i class="pi pi-graduation-cap"></i>
            <span>Step-by-Step Examples</span>
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 3"
            (click)="activeTab.set(3)"
          >
            <i class="pi pi-shield"></i>
            <span>Shortcuts & Audit Rules</span>
          </button>
        </div>

        <!-- Tab Content -->
        <div class="tab-content-area">
          <!-- Tab 0: Types -->
          @if (activeTab() === 0) {
            <div class="tab-pane">
              <div class="info-alert">
                <i class="pi pi-gavel"></i>
                <div class="alert-text">
                  <strong>Double-Entry Rules:</strong> PV Header is Credit (Lines Debit); RV Header is Debit (Lines Credit); CV Header is Debit (Lines Credit). Contra Vouchers block selecting the same Cash/Bank account.
                </div>
              </div>

              <div class="table-card">
                <table class="manual-table">
                  <thead>
                    <tr>
                      <th>Voucher Type</th>
                      <th>Description & Usage</th>
                      <th>Default Account Routing</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (t of voucherTypes; track t.code) {
                      <tr>
                        <td>
                          <span class="type-pill">{{ t.type }}</span>
                        </td>
                        <td class="desc-cell">{{ t.desc }}</td>
                        <td><code class="route-spec">{{ t.route }}</code></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }

          <!-- Tab 1: Panels -->
          @if (activeTab() === 1) {
            <div class="tab-pane panels-grid">
              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-sliders-h"></i></div>
                <div class="card-body">
                  <h4>1. Top Voucher Type Selector & Sync Status Panel</h4>
                  <p>Selects active voucher mode (RV, PV, CV, JV). Shows offline/online sync state (SYNCED, PENDING, SYNCING) and unpushed outbox item count.</p>
                </div>
              </div>

              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-file-edit"></i></div>
                <div class="card-body">
                  <h4>2. Voucher Header Form Panel</h4>
                  <p>Displays Auto Voucher #, Date, Fiscal Year, Period #, Cost Center tag, Cheque Leaf Reference (auto-selects next AVAILABLE leaf), Payee Name, and Narration.</p>
                </div>
              </div>

              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-table"></i></div>
                <div class="card-body">
                  <h4>3. Double-Entry Lines & Live Balance Indicator</h4>
                  <p>Selects Level 5 CoA transaction accounts, Branch tags, Debit ({{ tenantSettings.currencySymbol() }}), Credit ({{ tenantSettings.currencySymbol() }}). Live Balance Indicator widget shows BALANCED ({{ tenantSettings.currencySymbol() }}0.00 Diff) or UNBALANCED ({{ tenantSettings.currencySymbol() }}X Diff).</p>
                </div>
              </div>

              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-print"></i></div>
                <div class="card-body">
                  <h4>4. Action Buttons (Preview, Print PDF, Approve)</h4>
                  <p>Click Live Preview (👁️) to inspect formatted voucher. Click Print PDF (🖨️) to export printable tax voucher with 4-tier signature block.</p>
                </div>
              </div>
            </div>
          }

          <!-- Tab 2: Examples -->
          @if (activeTab() === 2) {
            <div class="tab-pane examples-list">
              @for (ex of examples; track ex.title) {
                <div class="example-card">
                  <div class="example-title">
                    <i class="pi pi-check-circle text-blue"></i>
                    <span>{{ ex.title }}</span>
                  </div>
                  <div class="example-steps">{{ ex.steps }}</div>
                </div>
              }
            </div>
          }

          <!-- Tab 3: Shortcuts & Rules -->
          @if (activeTab() === 3) {
            <div class="tab-pane">
              <h4 class="section-heading">Keyboard Shortcuts Reference</h4>
              <div class="table-card mb-4">
                <table class="manual-table">
                  <thead>
                    <tr>
                      <th style="width: 140px;">Shortcut Key</th>
                      <th>Action / Function</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (s of shortcuts; track s.key) {
                      <tr>
                        <td><kbd class="key-tag">{{ s.key }}</kbd></td>
                        <td>{{ s.action }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <h4 class="section-heading">Maker-Checker & Audit Rules</h4>
              <div class="rules-list">
                <div class="rule-item">
                  <i class="pi pi-shield text-blue"></i>
                  <div><strong>Maker-Checker Lifecycle:</strong> Vouchers follow DRAFT (Maker) → CHECKED (Checker) → APPROVED (Approver).</div>
                </div>
                <div class="rule-item">
                  <i class="pi pi-shield text-blue"></i>
                  <div><strong>Signature Block:</strong> PDF export features 4 signatures: Prepared By, Checked By, Approved By, and Payee Signature.</div>
                </div>
                <div class="rule-item">
                  <i class="pi pi-shield text-blue"></i>
                  <div><strong>Auditor Read-Only Portal:</strong> Internal and External Auditors can inspect all vouchers, view line items, and attach audit queries/observations.</div>
                </div>
              </div>
            </div>
          }
        </div>

        <!-- Footer -->
        <div class="modal-footer">
          <span class="compliance-note">
            Intelligent ERP Accounting Standard • Maker-Checker & Outbox Sync Enabled
          </span>
          <button type="button" class="btn-primary" (click)="close()">
            <i class="pi pi-check-circle"></i>
            <span>Got It! Return to Vouchers</span>
          </button>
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
      max-width: 840px;
      height: 680px;
      display: flex;
      flex-direction: column;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
      overflow: hidden;
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 20px 24px;
      border-bottom: 1px solid #e2e8f0;

      .header-title {
        display: flex;
        align-items: center;
        gap: 12px;

        i {
          font-size: 24px;
          color: #2563eb;
        }

        h2 {
          margin: 0;
          font-size: 19px;
          font-weight: 700;
          color: #1e293b;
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

    .modal-tabs {
      display: flex;
      gap: 4px;
      padding: 8px 24px 0 24px;
      border-bottom: 1px solid #e2e8f0;
      background: #f8fafc;

      .tab-btn {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 16px;
        background: none;
        border: none;
        border-bottom: 2px solid transparent;
        font-size: 13px;
        font-weight: 600;
        color: #64748b;
        cursor: pointer;
        transition: all 0.2s ease;

        &:hover {
          color: #2563eb;
        }

        &.active {
          color: #2563eb;
          border-bottom-color: #2563eb;
          background: #ffffff;
          border-radius: 6px 6px 0 0;
        }
      }
    }

    .tab-content-area {
      flex: 1;
      overflow-y: auto;
      padding: 24px;

      .info-alert {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        background: #eff6ff;
        border: 1px solid #bfdbfe;
        border-radius: 8px;
        margin-bottom: 18px;
        color: #1e40af;
        font-size: 13px;

        i {
          font-size: 18px;
        }
      }

      .table-card {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        overflow: hidden;
      }

      .manual-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;

        th {
          background: #f8fafc;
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

        tr:last-child td {
          border-bottom: none;
        }

        .type-pill {
          display: inline-block;
          padding: 3px 8px;
          border-radius: 6px;
          font-size: 11.5px;
          font-weight: 700;
          background: #dbeafe;
          color: #1e40af;
        }

        .route-spec {
          font-family: monospace;
          font-size: 11.5px;
          color: #1e293b;
          font-weight: 600;
        }
      }

      .panels-grid {
        display: flex;
        flex-direction: column;
        gap: 12px;

        .feature-card {
          display: flex;
          gap: 14px;
          padding: 16px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 10px;

          .card-icon {
            width: 36px;
            height: 36px;
            border-radius: 8px;
            background: #dbeafe;
            color: #2563eb;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 18px;
          }

          .card-body {
            flex: 1;

            h4 {
              margin: 0 0 4px 0;
              font-size: 14px;
              font-weight: 700;
              color: #1e293b;
            }

            p {
              margin: 0;
              font-size: 12.5px;
              color: #475569;
              line-height: 1.5;
            }
          }
        }
      }

      .examples-list {
        display: flex;
        flex-direction: column;
        gap: 14px;

        .example-card {
          padding: 16px;
          background: #f8fafc;
          border: 1px solid #dbeafe;
          border-radius: 10px;

          .example-title {
            display: flex;
            align-items: center;
            gap: 8px;
            font-size: 14px;
            font-weight: 700;
            color: #1e40af;
            margin-bottom: 8px;
          }

          .example-steps {
            font-size: 12.5px;
            color: #334155;
            line-height: 1.6;
            white-space: pre-line;
          }
        }
      }

      .section-heading {
        margin: 0 0 10px 0;
        font-size: 15px;
        font-weight: 700;
        color: #1e293b;
      }

      .mb-4 {
        margin-bottom: 20px;
      }

      .key-tag {
        display: inline-block;
        padding: 3px 8px;
        background: #eff6ff;
        border: 1px solid #bfdbfe;
        border-radius: 4px;
        font-family: monospace;
        font-weight: 700;
        font-size: 11.5px;
        color: #1e40af;
      }

      .rules-list {
        display: flex;
        flex-direction: column;
        gap: 10px;

        .rule-item {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          font-size: 13px;
          color: #334155;
          line-height: 1.5;

          i {
            margin-top: 3px;
            font-size: 16px;
            color: #2563eb;
          }
        }
      }
    }

    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 24px;
      border-top: 1px solid #e2e8f0;
      background: #ffffff;

      .compliance-note {
        font-size: 12px;
        color: #64748b;
      }

      .btn-primary {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 9px 18px;
        background: #2563eb;
        color: #ffffff;
        border: none;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.2s ease;

        &:hover {
          background: #1d4ed8;
        }
      }
    }
  `]
})
export class VouchersHelpModalComponent {
  tenantSettings = inject(TenantSettingsService);
  @Output() closeDialog = new EventEmitter<void>();

  activeTab = signal(0);

  readonly voucherTypes = [
    { type: 'Receipt Voucher (RV)', code: 'RV', desc: 'Money received into Cash or Bank (Customer AR collections, retail sales, capital additions).', route: 'Header: Cash/Bank (DEBIT) | Lines: Revenue / Customer AR (CREDIT)' },
    { type: 'Payment Voucher (PV)', code: 'PV', desc: 'Money paid out from Cash or Bank (Vendor payments, expenses, payroll, NBR TDS/VDS deductions).', route: 'Header: Cash/Bank (CREDIT) | Lines: Expense / Vendor AP (DEBIT)' },
    { type: 'Contra Voucher (CV)', code: 'CV', desc: 'Internal transfers between Cash & Bank (Vault deposits, ATM cash withdrawals). Requires Header != Line.', route: 'Header: Cash/Bank (DEBIT - Receiving) | Lines: Cash/Bank (CREDIT - Transferring)' },
    { type: 'Journal Voucher (JV)', code: 'JV', desc: 'Non-cash adjustments & accruals (Depreciation, prepayments, period-end closings).', route: 'Lines: Expense/Asset (DEBIT) | Lines: Acc. Dep / Income (CREDIT)' }
  ];

  readonly examples = [
    {
      title: 'Example 1: Payment Voucher (PV) with NBR Tax (TDS/VDS) Auto-Deduction',
      steps: '1. Click Payment Voucher (PV) tab.\n2. Enter Payee: TechSupply Ltd. Select Cheque: CHQ-007001.\n3. Line 1: Select 5.10.01 IT Equipment → Debit ৳250,000.\n4. Click "Calculate TDS/VDS" (F6). Auto splits into Bank (Credit ৳212,500), TDS Payable (Credit ৳25,000), VDS Payable (Credit ৳12,500).\n5. Live Balance: BALANCED. Click Approve & Post!'
    },
    {
      title: 'Example 2: Receipt Voucher (RV) for Daily POS Counter Collection',
      steps: '1. Click Receipt Voucher (RV) tab.\n2. Narration: Daily Sales Counter Collection - Dhanmondi Outlet.\n3. Line 1: 1.10.01.001 Cash Float → Debit ৳180,000.\n4. Line 2: 4.10.01.001 Sales Revenue → Credit ৳180,000.\n5. Click Approve & Post!'
    },
    {
      title: 'Example 3: Contra Voucher (CV) for Bank Cash Withdrawal',
      steps: '1. Click Contra Voucher (CV) tab.\n2. Select Cheque: CHQ-007002.\n3. Line 1: 1.10.01.001 Cash on Hand → Debit ৳50,000.\n4. Line 2: 1.10.01.002 Bank Operating A/C → Credit ৳50,000.\n5. Click Approve & Post! Cheque Leaf status updates to PRESENTED.'
    }
  ];

  readonly shortcuts = [
    { key: 'F1', action: 'Focus Account Selector in Line Item' },
    { key: 'F2', action: 'Open Cheque Leaf Picker Modal' },
    { key: 'F3', action: 'Add New Line Item Row' },
    { key: 'F4', action: 'Switch Voucher Type Tab (RV → PV → CV → JV)' },
    { key: 'F6', action: 'Auto-Calculate Tax Deduction (TDS/VDS)' },
    { key: 'F7', action: 'Open Live Voucher Preview Modal' },
    { key: 'F8', action: 'Export Print-Ready PDF Voucher Document' },
    { key: 'Ctrl + S / F12', action: 'Save / Approve & Post Voucher' },
    { key: 'Esc', action: 'Close Overlay Modal / Cancel' }
  ];

  close(): void {
    this.closeDialog.emit();
  }
}
