import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AccountingService } from '../../../core/services/accounting.service';
import {
  Account,
  AccountMapping,
  VoucherPolicySettings,
  SYSTEM_MAPPING_DEFINITIONS,
  SystemMappingDefinition
} from '../../../core/models/accounting.models';
import { SearchableAccountSelectorComponent } from '../components/searchable-account-selector/searchable-account-selector.component';
import { VoucherNumberHelper } from '../../../core/utils/voucher-number.util';
import { LeaveWorkflowPanelComponent } from '../../settings/leave-workflow-panel.component';
import { FinancialYearsPanelComponent } from '../../settings/financial-years-panel.component';

@Component({
  selector: 'app-accounting-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, SearchableAccountSelectorComponent, LeaveWorkflowPanelComponent, FinancialYearsPanelComponent],
  template: `
    <div class="settings-screen-container">
      <!-- Screen Header -->
      <div class="screen-header">
        <div class="header-left">
          <div class="icon-bubble">
            <i class="pi pi-cog"></i>
          </div>
          <div>
            <h1 class="header-title">Accounting Settings</h1>
            <p class="header-subtitle">Voucher Numbering Formulas, Approval Workflows & System Account Linkages</p>
          </div>
        </div>
      </div>

      <!-- Main Tab Bar -->
      <div class="settings-tabs-card">
        <div class="nav-tabs">
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 0"
            (click)="activeTab.set(0)"
          >
            <i class="pi pi-hashtag"></i>
            <span>Voucher Numbering & Policy</span>
          </button>
          <button
            type="button"
            class="tab-btn"
            [class.active]="activeTab() === 1"
            (click)="activeTab.set(1)"
          >
            <i class="pi pi-share-alt"></i>
            <span>Account Mappings (Linkage)</span>
          </button>
          <button type="button" class="tab-btn" [class.active]="activeTab() === 2" (click)="activeTab.set(2)">
            <i class="pi pi-check-square"></i>
            <span>Voucher Approval Workflow</span>
          </button>
          <button type="button" class="tab-btn" [class.active]="activeTab() === 3" (click)="activeTab.set(3)">
            <i class="pi pi-calendar"></i>
            <span>Financial Year & Period Lock</span>
          </button>
        </div>

        @if (activeTab() === 2) {
          <div class="tab-pane"><app-leave-workflow-panel [kind]="'voucher'"></app-leave-workflow-panel></div>
        }
        @if (activeTab() === 3) {
          <div class="tab-pane"><app-financial-years-panel></app-financial-years-panel></div>
        }

        <!-- TAB 0: Voucher Policy -->
        @if (activeTab() === 0) {
          <div class="tab-pane">
            <div class="pane-header">
              <h3>Voucher Sequence Formulas & Auto-Numbering</h3>
              <p>Configure automated voucher numbering series, prefixes, and financial period reset rules.</p>
            </div>

            <!-- Live Preview Card -->
            <div class="preview-banner">
              <div class="preview-icon"><i class="pi pi-eye"></i></div>
              <div class="preview-content">
                <span class="preview-label">Live Generated Voucher # Format:</span>
                <span class="preview-code">{{ livePreviewNumber }}</span>
              </div>
            </div>

            <form (ngSubmit)="savePolicy()" class="settings-form">
              <div class="form-section">
                <h4 class="section-title">Voucher Prefix Codes</h4>
                <div class="form-grid-4">
                  <div class="form-group">
                    <label>Payment Voucher (PV)</label>
                    <input type="text" [(ngModel)]="policyData.pvCode" name="pvCode" class="form-control font-mono" />
                  </div>
                  <div class="form-group">
                    <label>Receipt Voucher (RV)</label>
                    <input type="text" [(ngModel)]="policyData.rvCode" name="rvCode" class="form-control font-mono" />
                  </div>
                  <div class="form-group">
                    <label>Contra Voucher (CV)</label>
                    <input type="text" [(ngModel)]="policyData.cvCode" name="cvCode" class="form-control font-mono" />
                  </div>
                  <div class="form-group">
                    <label>Journal Voucher (JV)</label>
                    <input type="text" [(ngModel)]="policyData.jvCode" name="jvCode" class="form-control font-mono" />
                  </div>
                </div>
              </div>

              <div class="form-section">
                <h4 class="section-title">Numbering Format & Sequence</h4>
                <div class="form-grid-3">
                  <div class="form-group">
                    <label>Numbering Formula</label>
                    <input
                      type="text"
                      [(ngModel)]="policyData.numberingFormula"
                      name="numberingFormula"
                      placeholder="{TYPE}-{YYYY}-{MM}-{DD}-{SEQ}"
                      class="form-control font-mono"
                    />
                    <small class="hint">Tokens: &#123;TYPE&#125;, &#123;YYYY&#125;, &#123;MM&#125;, &#123;DD&#125;, &#123;SEQ&#125;</small>
                  </div>

                  <div class="form-group">
                    <label>Sequence Reset Period</label>
                    <select [(ngModel)]="policyData.resetPeriod" name="resetPeriod" class="form-control">
                      <option value="YEARLY">Yearly (Resets on Fiscal Year)</option>
                      <option value="QUARTERLY">Quarterly</option>
                      <option value="MONTHLY">Monthly</option>
                      <option value="NEVER">Never (Continuous increment)</option>
                    </select>
                  </div>

                  <div class="form-group">
                    <label>Sequence Padding (Digits)</label>
                    <input
                      type="number"
                      min="3"
                      max="10"
                      [(ngModel)]="policyData.seqPadding"
                      name="seqPadding"
                      class="form-control"
                    />
                  </div>
                </div>
              </div>

              <div class="form-section">
                <h4 class="section-title">Approval & Posting Policies</h4>
                <div class="toggles-list">
                  <label class="toggle-row">
                    <input
                      type="checkbox"
                      [(ngModel)]="policyData.requireCashierApproval"
                      name="requireCashierApproval"
                    />
                    <div class="toggle-text">
                      <div class="toggle-title">Require Cashier Closing Reconciliation</div>
                      <div class="toggle-sub">Requires cashier settlement before posting daily counter collections.</div>
                    </div>
                  </label>

                  <label class="toggle-row">
                    <input
                      type="checkbox"
                      [(ngModel)]="policyData.directPostSystemVouchers"
                      name="directPostSystemVouchers"
                    />
                    <div class="toggle-text">
                      <div class="toggle-title">Direct-Post System Vouchers</div>
                      <div class="toggle-sub">Auto-post invoices, POS sales, and inventory adjustments to GL immediately.</div>
                    </div>
                  </label>

                  <div class="form-group" style="max-width: 400px; margin-top: 8px;">
                    <label>POS Voucher Control Mode</label>
                    <select [(ngModel)]="policyData.posVoucherControl" name="posVoucherControl" class="form-control">
                      <option value="ACCOUNTANT_APPROVAL">Accountant Review & Approval Required</option>
                      <option value="DIRECT_POST">Direct Post upon Register Closing</option>
                    </select>
                  </div>
                </div>
              </div>

              <div class="form-actions">
                <button type="submit" class="btn-save" [disabled]="isSaving()">
                  @if (isSaving()) {
                    <i class="pi pi-spin pi-spinner"></i>
                  } @else {
                    <i class="pi pi-save"></i>
                  }
                  <span>Save Policy Settings</span>
                </button>
              </div>
            </form>
          </div>
        }

        <!-- TAB 1: Account Mappings -->
        @if (activeTab() === 1) {
          <div class="tab-pane">
            <div class="pane-header-with-actions">
              <div>
                <h3>System Account Mappings</h3>
                <p>Link automated transactions (POS sales, AP vendor bills, VAT/Tax deductions) to Chart of Accounts.</p>
              </div>

              <div class="actions-group">
                <button
                  type="button"
                  class="btn-autodetect"
                  (click)="autoDetectDefaults()"
                  [disabled]="isSaving()"
                >
                  <i class="pi pi-bolt"></i>
                  <span>Auto-Detect Defaults</span>
                </button>

                <button
                  type="button"
                  class="btn-save"
                  (click)="saveMappings()"
                  [disabled]="isSaving()"
                >
                  @if (isSaving()) {
                    <i class="pi pi-spin pi-spinner"></i>
                  } @else {
                    <i class="pi pi-save"></i>
                  }
                  <span>Save Account Mappings</span>
                </button>
              </div>
            </div>

            <!-- Module Sub-Tabs -->
            <div class="module-tabs">
              @for (mod of moduleTabs; track mod.key) {
                <button
                  type="button"
                  class="mod-tab-btn"
                  [class.active]="selectedModuleKey() === mod.key"
                  (click)="selectedModuleKey.set(mod.key)"
                >
                  <i class="pi" [ngClass]="mod.icon"></i>
                  <span>{{ mod.label }}</span>
                </button>
              }
            </div>

            <!-- Mappings List for active module -->
            <div class="mappings-cards-grid">
              @for (def of currentModuleDefinitions(); track def.mappingKey) {
                <div class="mapping-card">
                  <div class="mapping-meta">
                    <div class="meta-header">
                      <h4 class="mapping-title">{{ def.label }}</h4>
                      <span class="required-type-pill" [ngClass]="'type-' + def.requiredType.toLowerCase()">
                        Required: {{ def.requiredType }}
                      </span>
                    </div>
                    <p class="mapping-desc">{{ def.description }}</p>
                    <div class="code-hint">Default hint: <code>{{ def.defaultCodeHint }}</code></div>
                  </div>

                  <div class="mapping-selector">
                    <label>Assigned COA Account:</label>
                    <app-searchable-account-selector
                      [selectedAccountId]="selectedMappings[def.mappingKey]"
                      [accounts]="getAccountsForDefinition(def)"
                      [filterOnlyTransactions]="true"
                      placeholder="Select matching transaction account..."
                      (accountSelected)="onMappingAccountSelected(def.mappingKey, $event)"
                    ></app-searchable-account-selector>
                  </div>
                </div>
              }
            </div>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .settings-screen-container {
      display: flex;
      flex-direction: column;
      gap: 20px;
      padding: 24px;
      background: #f8fafc;
      min-height: calc(100vh - 70px);
    }

    .screen-header {
      background: #ffffff;
      padding: 16px 24px;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);

      .header-left {
        display: flex;
        align-items: center;
        gap: 14px;

        .icon-bubble {
          width: 44px;
          height: 44px;
          border-radius: 10px;
          background: #e0e7ff;
          color: #4338ca;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 22px;
        }

        .header-title {
          margin: 0;
          font-size: 20px;
          font-weight: 800;
          color: #1e293b;
        }

        .header-subtitle {
          margin: 2px 0 0 0;
          font-size: 13px;
          color: #64748b;
        }
      }
    }

    .settings-tabs-card {
      background: #ffffff;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      overflow: hidden;

      .nav-tabs {
        display: flex;
        background: #f8fafc;
        border-bottom: 1px solid #e2e8f0;
        padding: 6px 20px 0 20px;
        gap: 4px;

        .tab-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 12px 18px;
          background: none;
          border: none;
          border-bottom: 2px solid transparent;
          font-size: 13.5px;
          font-weight: 600;
          color: #64748b;
          cursor: pointer;
          transition: all 0.2s ease;

          &:hover {
            color: #4338ca;
          }

          &.active {
            color: #4338ca;
            border-bottom-color: #4338ca;
            background: #ffffff;
            border-radius: 8px 8px 0 0;
          }
        }
      }

      .tab-pane {
        padding: 24px;

        .pane-header {
          margin-bottom: 20px;
          h3 { margin: 0 0 4px 0; font-size: 16px; font-weight: 700; color: #1e293b; }
          p { margin: 0; font-size: 13px; color: #64748b; }
        }

        .pane-header-with-actions {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 20px;

          h3 { margin: 0 0 4px 0; font-size: 16px; font-weight: 700; color: #1e293b; }
          p { margin: 0; font-size: 13px; color: #64748b; }

          .actions-group {
            display: flex;
            gap: 10px;
          }
        }
      }
    }

    .preview-banner {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 14px 18px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-radius: 10px;
      margin-bottom: 24px;

      .preview-icon {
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

      .preview-content {
        display: flex;
        align-items: center;
        gap: 12px;

        .preview-label {
          font-size: 13px;
          font-weight: 600;
          color: #1e40af;
        }

        .preview-code {
          font-family: monospace;
          font-size: 16px;
          font-weight: 800;
          color: #1e3a8a;
          background: #ffffff;
          padding: 2px 10px;
          border-radius: 6px;
          border: 1px solid #93c5fd;
        }
      }
    }

    .settings-form {
      display: flex;
      flex-direction: column;
      gap: 24px;

      .form-section {
        border-top: 1px solid #f1f5f9;
        padding-top: 18px;

        &:first-child {
          border-top: none;
          padding-top: 0;
        }

        .section-title {
          margin: 0 0 14px 0;
          font-size: 14px;
          font-weight: 700;
          color: #1e293b;
        }

        .form-grid-4 {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 16px;
        }

        .form-grid-3 {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 16px;
        }

        .form-group {
          display: flex;
          flex-direction: column;
          gap: 6px;

          label {
            font-size: 12.5px;
            font-weight: 600;
            color: #475569;
          }

          .form-control {
            padding: 8px 12px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            font-size: 13px;
            outline: none;

            &:focus {
              border-color: #4338ca;
            }

            &.font-mono {
              font-family: monospace;
              font-weight: 600;
            }
          }

          .hint {
            font-size: 11px;
            color: #94a3b8;
          }
        }

        .toggles-list {
          display: flex;
          flex-direction: column;
          gap: 12px;

          .toggle-row {
            display: flex;
            align-items: flex-start;
            gap: 10px;
            cursor: pointer;
            user-select: none;

            input[type="checkbox"] {
              margin-top: 3px;
            }

            .toggle-text {
              .toggle-title {
                font-size: 13px;
                font-weight: 600;
                color: #1e293b;
              }

              .toggle-sub {
                font-size: 12px;
                color: #64748b;
              }
            }
          }
        }
      }

      .form-actions {
        padding-top: 16px;
        border-top: 1px solid #e2e8f0;
      }
    }

    .btn-save {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 9px 20px;
      background: #4338ca;
      color: #ffffff;
      border: none;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;

      &:hover {
        background: #3730a3;
      }

      &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    }

    .btn-autodetect {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 9px 16px;
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #fde68a;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;

      &:hover {
        background: #fde68a;
      }
    }

    /* Module Sub-Tabs */
    .module-tabs {
      display: flex;
      gap: 8px;
      margin-bottom: 20px;

      .mod-tab-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 7px 14px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
        color: #475569;
        cursor: pointer;

        &:hover {
          background: #f1f5f9;
        }

        &.active {
          background: #e0e7ff;
          color: #4338ca;
          border-color: #c7d2fe;
        }
      }
    }

    .mappings-cards-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 16px;

      .mapping-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 14px;

        .mapping-meta {
          .meta-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 6px;

            .mapping-title {
              margin: 0;
              font-size: 14px;
              font-weight: 700;
              color: #1e293b;
            }

            .required-type-pill {
              padding: 2px 8px;
              border-radius: 12px;
              font-size: 11px;
              font-weight: 700;

              &.type-asset { background: #d1fae5; color: #047857; }
              &.type-liability { background: #fef3c7; color: #b45309; }
              &.type-revenue { background: #dbeafe; color: #1e40af; }
              &.type-expense { background: #fee2e2; color: #b91c1c; }
            }
          }

          .mapping-desc {
            margin: 0 0 6px 0;
            font-size: 12px;
            color: #64748b;
            line-height: 1.4;
          }

          .code-hint {
            font-size: 11.5px;
            color: #94a3b8;

            code {
              font-family: monospace;
              font-weight: 700;
              color: #475569;
            }
          }
        }

        .mapping-selector {
          display: flex;
          flex-direction: column;
          gap: 6px;

          label {
            font-size: 12px;
            font-weight: 600;
            color: #334155;
          }
        }
      }
    }
  `]
})
export class AccountingSettingsComponent implements OnInit {
  private accountingService = inject(AccountingService);

  activeTab = signal(0);
  isSaving = signal(false);

  // Policy Settings
  policyData: VoucherPolicySettings = {
    requireCashierApproval: true,
    posVoucherControl: 'ACCOUNTANT_APPROVAL',
    directPostSystemVouchers: true,
    pvCode: 'PV',
    rvCode: 'RV',
    cvCode: 'CV',
    jvCode: 'JV',
    numberingFormula: '{TYPE}-{YYYY}-{MM}-{DD}-{SEQ}',
    resetPeriod: 'YEARLY',
    seqPadding: 6
  };

  // Mappings
  readonly moduleTabs = [
    { key: 'POS', label: 'POS & Sales', icon: 'pi-shopping-cart' },
    { key: 'PURCHASE', label: 'Purchasing & AP', icon: 'pi-truck' },
    { key: 'TAX', label: 'Tax & NBR VAT', icon: 'pi-gavel' },
    { key: 'INVENTORY', label: 'Inventory & Assets', icon: 'pi-box' }
  ];

  selectedModuleKey = signal<string>('POS');
  accounts = signal<Account[]>([]);
  selectedMappings: Record<string, string> = {}; // mappingKey -> accountId

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    this.accountingService.getVoucherPolicy().subscribe({
      next: (policy) => {
        if (policy) {
          this.policyData = { ...this.policyData, ...policy };
        }
      },
      error: (err) => console.error('Failed to load voucher policy', err)
    });

    this.accountingService.getAccounts().subscribe({
      next: (accs) => this.accounts.set(accs),
      error: (err) => console.error('Failed to load accounts', err)
    });

    this.accountingService.getAccountMappings().subscribe({
      next: (mappings) => {
        for (const m of mappings) {
          this.selectedMappings[m.mappingKey] = m.accountId;
        }
      },
      error: (err) => console.error('Failed to load mappings', err)
    });
  }

  get livePreviewNumber(): string {
    return VoucherNumberHelper.formatPreview({
      formula: this.policyData.numberingFormula,
      typeCode: this.policyData.pvCode || 'PV',
      seqPadding: this.policyData.seqPadding || 6,
      sequence: 1
    });
  }

  savePolicy(): void {
    this.isSaving.set(true);
    this.accountingService.updateVoucherPolicy(this.policyData).subscribe({
      next: () => {
        this.isSaving.set(false);
        alert('Voucher numbering and policy settings saved successfully!');
      },
      error: (err) => {
        console.error('Failed to save policy', err);
        alert(`Error saving policy: ${err?.error?.message || err.message}`);
        this.isSaving.set(false);
      }
    });
  }

  currentModuleDefinitions = computed(() => {
    const modKey = this.selectedModuleKey();
    return SYSTEM_MAPPING_DEFINITIONS.filter(def => def.moduleKey === modKey);
  });

  getAccountsForDefinition(def: SystemMappingDefinition): Account[] {
    return this.accounts().filter(a => a.type === def.requiredType);
  }

  onMappingAccountSelected(mappingKey: string, account: Account | null): void {
    if (account) {
      this.selectedMappings[mappingKey] = account.id;
    } else {
      delete this.selectedMappings[mappingKey];
    }
  }

  autoDetectDefaults(): void {
    const accs = this.accounts();
    let detectedCount = 0;

    for (const def of SYSTEM_MAPPING_DEFINITIONS) {
      let match = accs.find(a => a.isTransaction && a.code.startsWith(def.defaultCodeHint));
      if (!match) {
        match = accs.find(a => a.isTransaction && a.type === def.requiredType);
      }
      if (match) {
        this.selectedMappings[def.mappingKey] = match.id;
        detectedCount++;
      }
    }

    alert(`Auto-detected best Chart of Accounts (COA) defaults for ${detectedCount} system mappings!`);
  }

  saveMappings(): void {
    this.isSaving.set(true);
    const mappingsPayload = SYSTEM_MAPPING_DEFINITIONS
      .filter(def => !!this.selectedMappings[def.mappingKey])
      .map(def => ({
        moduleKey: def.moduleKey,
        mappingKey: def.mappingKey,
        accountId: this.selectedMappings[def.mappingKey]
      }));

    this.accountingService.updateAccountMappings(mappingsPayload).subscribe({
      next: () => {
        this.isSaving.set(false);
        alert('Account linkages and automated mapping rules saved successfully!');
      },
      error: (err) => {
        console.error('Failed to save account mappings', err);
        alert(`Error saving mappings: ${err?.error?.message || err.message}`);
        this.isSaving.set(false);
      }
    });
  }
}
