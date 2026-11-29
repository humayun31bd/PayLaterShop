import { Component, Output, EventEmitter, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-coa-help-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div class="modal-dialog" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="header-title">
            <i class="pi pi-sitemap text-indigo"></i>
            <h2>Chart of Accounts (COA) Training Manual</h2>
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
            <i class="pi pi-list-check"></i>
            <span>5-Level Hierarchy</span>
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
            <span>Shortcuts & Rules</span>
          </button>
        </div>

        <!-- Tab Contents -->
        <div class="tab-content-area">
          <!-- Tab 0: 5-Level Hierarchy -->
          @if (activeTab() === 0) {
            <div class="tab-pane">
              <div class="info-alert">
                <i class="pi pi-info-circle"></i>
                <div class="alert-text">
                  <strong>Core Rule:</strong> Only Level 5 Detail accounts with <code>Is Transaction = True</code> receive direct Journal Voucher postings. Levels 1–4 act as reporting roll-up parents.
                </div>
              </div>

              <div class="table-card">
                <table class="manual-table">
                  <thead>
                    <tr>
                      <th>Level</th>
                      <th>Name & Code Format</th>
                      <th>Description & Example</th>
                      <th>Can Post JVs?</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (item of hierarchyLevels; track item.level) {
                      <tr>
                        <td>
                          <span class="level-pill" [class.txn]="item.canPost === 'YES (Txn)'">
                            {{ item.level }}
                          </span>
                        </td>
                        <td>
                          <div class="name-bold">{{ item.name }}</div>
                          <code class="code-spec">{{ item.code }}</code>
                        </td>
                        <td class="desc-cell">{{ item.desc }}</td>
                        <td>
                          <span class="status-badge" [class.allowed]="item.canPost === 'YES (Txn)'">
                            {{ item.canPost }}
                          </span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }

          <!-- Tab 1: Panels & Controls -->
          @if (activeTab() === 1) {
            <div class="tab-pane panels-grid">
              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-folder"></i></div>
                <div class="card-body">
                  <h4>1. Left Panel: Accounts Tree View</h4>
                  <p>Displays all accounts organized under 5 Root Folders: ASSET (Green), LIABILITY (Amber), EQUITY (Purple), REVENUE (Blue), EXPENSE (Red). Shows account depth indentation and transaction status.</p>
                </div>
              </div>

              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-file-edit"></i></div>
                <div class="card-body">
                  <h4>2. Right Panel: Account Details & Edit Form</h4>
                  <p>Displays detailed form: Account Name, Code, Account Type, Parent Account selection, Classification, and Feature Toggles.</p>
                </div>
              </div>

              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-sliders-h"></i></div>
                <div class="card-body">
                  <h4>3. Classification & Feature Toggles</h4>
                  <p><strong>Is Active:</strong> enables usage. <strong>Is Transaction:</strong> allows GL postings. <strong>Is Cash Nature:</strong> enables Cash Book filtering. <strong>Is Bank Nature:</strong> enables Bank Reconciliation. <strong>Cost Center:</strong> enforces CC selection.</p>
                </div>
              </div>

              <div class="feature-card">
                <div class="card-icon"><i class="pi pi-plus-circle"></i></div>
                <div class="card-body">
                  <h4>4. Action Buttons (Add Sub-Account, Save, Delete)</h4>
                  <p>Click "+ Add Account" to create root group accounts. Click "Add Sub-Account" to auto-calculate parent ID and next sequential code.</p>
                </div>
              </div>
            </div>
          }

          <!-- Tab 2: Step-by-Step Examples -->
          @if (activeTab() === 2) {
            <div class="tab-pane examples-list">
              @for (ex of examples; track ex.title) {
                <div class="example-card">
                  <div class="example-title">
                    <i class="pi pi-check-circle text-indigo"></i>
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

              <h4 class="section-heading">Account Safety Rules</h4>
              <div class="rules-list">
                <div class="rule-item">
                  <i class="pi pi-shield text-blue"></i>
                  <div><strong>Code Uniqueness:</strong> Account codes are auto-calculated to maintain mathematical hierarchy and prevent duplicate numbering.</div>
                </div>
                <div class="rule-item">
                  <i class="pi pi-shield text-blue"></i>
                  <div><strong>Parent Matching:</strong> Level N sub-accounts can only be assigned under Level N-1 parent accounts of the same Account Class.</div>
                </div>
                <div class="rule-item">
                  <i class="pi pi-shield text-blue"></i>
                  <div><strong>Delete Protection:</strong> Accounts with existing child accounts or posted journal vouchers cannot be deleted. Deactivate them by unchecking "Is Active".</div>
                </div>
              </div>
            </div>
          }
        </div>

        <!-- Footer -->
        <div class="modal-footer">
          <span class="compliance-note">
            Intelligent ERP Accounting Standard • IFRS / GAAP Compliant
          </span>
          <button type="button" class="btn-primary" (click)="close()">
            <i class="pi pi-check-circle"></i>
            <span>Got It! Return to COA</span>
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
          color: #4361ee;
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
          color: #4361ee;
        }

        &.active {
          color: #4361ee;
          border-bottom-color: #4361ee;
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

        code {
          background: #dbeafe;
          padding: 1px 5px;
          border-radius: 4px;
          font-weight: 700;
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

        .level-pill {
          display: inline-block;
          padding: 3px 8px;
          border-radius: 6px;
          font-size: 11px;
          font-weight: 700;
          background: #e0e7ff;
          color: #3730a3;

          &.txn {
            background: #dcfce7;
            color: #166534;
          }
        }

        .name-bold {
          font-weight: 600;
          color: #0f172a;
        }

        .code-spec {
          font-family: monospace;
          font-size: 11.5px;
          color: #64748b;
        }

        .status-badge {
          display: inline-block;
          padding: 3px 8px;
          border-radius: 12px;
          font-size: 11px;
          font-weight: 700;
          background: #f1f5f9;
          color: #64748b;

          &.allowed {
            background: #dcfce7;
            color: #15803d;
          }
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
            background: #e0e7ff;
            color: #4361ee;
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
          border: 1px solid #e0e7ff;
          border-radius: 10px;

          .example-title {
            display: flex;
            align-items: center;
            gap: 8px;
            font-size: 14px;
            font-weight: 700;
            color: #312e81;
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
            color: #4361ee;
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
        background: #4361ee;
        color: #ffffff;
        border: none;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.2s ease;

        &:hover {
          background: #3750d0;
        }
      }
    }
  `]
})
export class CoaHelpModalComponent {
  @Output() closeDialog = new EventEmitter<void>();

  activeTab = signal(0);

  readonly hierarchyLevels = [
    { level: 'Level 1', name: 'Account Class', code: '1 .. 5', desc: '1 Assets, 2 Liabilities, 3 Equity, 4 Revenue, 5 Expenses.', canPost: 'No' },
    { level: 'Level 2', name: 'Account Group', code: 'X.XX', desc: '1.10 Current Assets, 4.10 Sales Revenue.', canPost: 'No' },
    { level: 'Level 3', name: 'Account Category', code: 'X.XX.XX', desc: '1.10.01 Cash & Bank, 2.10.02 VAT Payable.', canPost: 'No' },
    { level: 'Level 4', name: 'Control Account', code: 'X.XX.XX.XXX', desc: '1.10.01.001 Cash on Hand, 4.10.01.001 In-Store Sales.', canPost: 'No' },
    { level: 'Level 5', name: 'Sub-Account / Detail', code: 'X.XX.XX.XXX.XXX', desc: '1.10.01.001.001 Petty Cash - Dhanmondi Outlet.', canPost: 'YES (Txn)' }
  ];

  readonly examples = [
    {
      title: 'Example 1: Creating Level 5 Petty Cash Account',
      steps: '1. Click ASSET → Current Assets (1.10) → Cash & Bank (1.10.01) → Cash on Hand (1.10.01.001).\n2. Click "Add Sub-Account" at bottom right.\n3. Enter Name: "Petty Cash - Dhanmondi Outlet". Classification: CASH.\n4. Enable "Is Transaction" & "Is Cash Nature". Click Save Account!'
    },
    {
      title: 'Example 2: Creating Level 5 Sales Revenue Account',
      steps: '1. Click REVENUE → Sales Revenue (4.10) → Merchandise Sales (4.10.01) → In-Store Sales (4.10.01.001).\n2. Click "Add Sub-Account". Auto code: 4.10.01.001.001.\n3. Enter Name: "Sales – Beverages".\n4. Enable "Is Transaction". Click Save Account!'
    },
    {
      title: 'Example 3: Creating Operating Bank Account with Cheque Support',
      steps: '1. Click ASSET → Current Assets (1.10) → Cash & Bank (1.10.01) → Bank Accounts (1.10.01.002).\n2. Click "Add Sub-Account". Auto code: 1.10.01.002.001.\n3. Enter Name: "DBBL Operating A/C #11029384". Classification: BANK.\n4. Enable "Is Transaction" & "Is Bank Nature". Click Save Account!'
    }
  ];

  readonly shortcuts = [
    { key: 'F1', action: 'Filter / Search Accounts Tree' },
    { key: 'F2', action: 'Expand All / Collapse All Tree Nodes' },
    { key: 'F3', action: 'Add New Sub-Account under selected parent' },
    { key: 'Ctrl + S / F12', action: 'Save Account Changes' },
    { key: 'Esc', action: 'Cancel Creation / Close Modal' }
  ];

  close(): void {
    this.closeDialog.emit();
  }
}
