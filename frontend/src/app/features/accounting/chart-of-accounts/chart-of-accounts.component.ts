import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AccountingService } from '../../../core/services/accounting.service';
import { Account, AccountType } from '../../../core/models/accounting.models';
import { CoaHelpModalComponent } from '../components/coa-help-modal/coa-help-modal.component';
import { parseSampleCoa } from './sample-coa.data';

@Component({
  selector: 'app-chart-of-accounts',
  standalone: true,
  imports: [CommonModule, FormsModule, CoaHelpModalComponent],
  template: `
    <div class="coa-screen-container">
      <!-- Header Bar -->
      <div class="coa-header">
        <div class="header-left">
          <div class="icon-bubble">
            <i class="pi pi-sitemap"></i>
          </div>
          <div>
            <h1 class="header-title">Chart of Accounts (COA)</h1>
            <p class="header-subtitle">5-Level Financial Classification & General Ledger Master Hierarchy</p>
          </div>
        </div>

        <div class="header-right">
          <button type="button" class="btn-import" (click)="importSampleCoa()" [disabled]="isImporting()">
            <i class="pi pi-download" [class.pi-spin]="isImporting()"></i>
            <span>{{ isImporting() ? 'Importing…' : 'Import Sample COA' }}</span>
          </button>
          <button type="button" class="btn-help" (click)="showHelpModal.set(true)">
            <i class="pi pi-question-circle"></i>
            <span>Training Manual</span>
          </button>
        </div>
      </div>

      <!-- Main Layout: Left Tree & Right Form -->
      <div class="coa-grid">
        <!-- LEFT PANEL: Tree View -->
        <div class="tree-panel-card">
          <div class="tree-toolbar">
            <div class="search-box">
              <i class="pi pi-search"></i>
              <input
                type="text"
                placeholder="Search account code or name..."
                [ngModel]="searchQuery()"
                (ngModelChange)="searchQuery.set($event)"
              />
              @if (searchQuery()) {
                <button type="button" class="btn-clear" (click)="searchQuery.set('')">
                  <i class="pi pi-times"></i>
                </button>
              }
            </div>

            <div class="tree-actions">
              <button
                type="button"
                class="btn-icon"
                (click)="toggleExpandAll(true)"
                title="Expand All"
              >
                <i class="pi pi-angle-double-down"></i>
              </button>
              <button
                type="button"
                class="btn-icon"
                (click)="toggleExpandAll(false)"
                title="Collapse All"
              >
                <i class="pi pi-angle-double-up"></i>
              </button>
            </div>
          </div>

          <!-- Tree View Scrollable -->
          <div class="tree-content">
            @if (isLoading()) {
              <div class="tree-loading">
                <i class="pi pi-spin pi-spinner"></i>
                <span>Loading Accounts...</span>
              </div>
            } @else {
              @for (type of accountTypes; track type) {
                <div class="type-folder">
                  <div
                    class="type-folder-header"
                    [ngClass]="'type-' + type.toLowerCase()"
                    (click)="toggleTypeExpand(type)"
                  >
                    <div class="folder-title">
                      <i class="pi" [ngClass]="isTypeExpanded(type) ? 'pi-folder-open' : 'pi-folder'"></i>
                      <span>{{ type }}</span>
                    </div>

                    <div class="folder-actions" (click)="$event.stopPropagation()">
                      <button
                        type="button"
                        class="btn-add-root"
                        (click)="startCreateRoot(type)"
                        title="Add Root Account"
                      >
                        <i class="pi pi-plus"></i>
                        <span>Add</span>
                      </button>
                    </div>
                  </div>

                  @if (isTypeExpanded(type)) {
                    <div class="folder-children">
                      @for (node of getRootAccountsForType(type); track node.id) {
                        <ng-container
                          *ngTemplateOutlet="accountTreeNode; context: { $implicit: node, depth: 1 }"
                        ></ng-container>
                      }
                      @if (getRootAccountsForType(type).length === 0) {
                        <div class="empty-folder-note">No accounts under {{ type }}</div>
                      }
                    </div>
                  }
                </div>
              }
            }
          </div>
        </div>

        <!-- RIGHT PANEL: Account Form -->
        <div class="form-panel-card">
          @if (isFormOpen()) {
            <div class="account-form-header">
              <div class="form-title-group">
                <div class="type-indicator" [ngClass]="'type-' + formData.type.toLowerCase()">
                  <i class="pi" [ngClass]="getTypeIcon(formData.type)"></i>
                </div>
                <div>
                  <h2 class="form-title">
                    {{ isCreatingNew() ? 'New Sub-Account' : 'Edit Account' }}
                  </h2>
                  <div class="form-subtitle">
                    Level {{ formData.level }} • {{ formData.type }} Account
                  </div>
                </div>
              </div>

              <div class="form-header-actions">
                @if (!isCreatingNew() && selectedAccount() && formData.level < 5) {
                  <button type="button" class="btn-subaccount" (click)="startCreateSubAccount()">
                    <i class="pi pi-plus"></i>
                    <span>Add Sub-Account</span>
                  </button>
                }
              </div>
            </div>

            <!-- Form Body -->
            <form (ngSubmit)="saveAccount()" class="account-form-body">
              <div class="form-row">
                <div class="form-group flex-1">
                  <label>Account Name <span class="required">*</span></label>
                  <input
                    type="text"
                    [(ngModel)]="formData.name"
                    name="accountName"
                    required
                    placeholder="e.g. Petty Cash - Dhanmondi Outlet"
                    class="form-control"
                  />
                </div>

                <div class="form-group" style="width: 220px;">
                  <label>Account Code <span class="required">*</span></label>
                  <input
                    type="text"
                    [(ngModel)]="formData.code"
                    name="accountCode"
                    required
                    class="form-control font-mono"
                  />
                </div>
              </div>

              <div class="form-row">
                <div class="form-group flex-1">
                  <label>Account Type</label>
                  <select
                    [(ngModel)]="formData.type"
                    name="accountType"
                    class="form-control"
                    [disabled]="!isCreatingNew() || !!formData.parentId"
                  >
                    @for (t of accountTypes; track t) {
                      <option [value]="t">{{ t }}</option>
                    }
                  </select>
                </div>

                <div class="form-group flex-1">
                  <label>Account Classification / Subtype</label>
                  <input
                    type="text"
                    [(ngModel)]="formData.accountSubtype"
                    name="accountSubtype"
                    placeholder="e.g. CASH, BANK, INVENTORY, AP, AR"
                    class="form-control"
                  />
                </div>
              </div>

              <!-- Parent Account Info -->
              <div class="parent-info-card">
                <div class="parent-label">Parent Account:</div>
                <div class="parent-value">
                  @if (parentAccount) {
                    <code>[{{ parentAccount.code }}]</code> {{ parentAccount.name }} (Level {{ parentAccount.level }})
                  } @else {
                    <span class="text-muted">Root Account (No Parent)</span>
                  }
                </div>
              </div>

              <!-- Feature Toggles -->
              <div class="toggles-section">
                <h3 class="section-title">Feature & Ledger Routing Toggles</h3>

                <div class="toggles-grid">
                  <label class="toggle-card">
                    <input
                      type="checkbox"
                      [(ngModel)]="formData.isActive"
                      name="isActive"
                    />
                    <div class="toggle-text">
                      <div class="toggle-name">Is Active</div>
                      <div class="toggle-desc">Enables account usage across transactions</div>
                    </div>
                  </label>

                  <label class="toggle-card" [class.disabled-toggle]="formData.level < 5">
                    <input
                      type="checkbox"
                      [(ngModel)]="formData.isTransaction"
                      name="isTransaction"
                      [disabled]="formData.level < 5"
                    />
                    <div class="toggle-text">
                      <div class="toggle-name">Is Transaction (Txn)</div>
                      <div class="toggle-desc">Permits direct GL voucher entries (Level 5 detail only)</div>
                    </div>
                  </label>

                  <label class="toggle-card">
                    <input
                      type="checkbox"
                      [(ngModel)]="formData.isCashNature"
                      name="isCashNature"
                    />
                    <div class="toggle-text">
                      <div class="toggle-name">Is Cash Nature</div>
                      <div class="toggle-desc">Enables Cash Book filtering & daily register reconciliation</div>
                    </div>
                  </label>

                  <label class="toggle-card">
                    <input
                      type="checkbox"
                      [(ngModel)]="formData.isBankNature"
                      name="isBankNature"
                    />
                    <div class="toggle-text">
                      <div class="toggle-name">Is Bank Nature</div>
                      <div class="toggle-desc">Enables Cheque Book management & Bank Reconciliation</div>
                    </div>
                  </label>

                  <label class="toggle-card">
                    <input
                      type="checkbox"
                      [(ngModel)]="formData.hasCostCenter"
                      name="hasCostCenter"
                    />
                    <div class="toggle-text">
                      <div class="toggle-name">Cost Center Required</div>
                      <div class="toggle-desc">Requires mandatory Cost Center / Branch tag on JV postings</div>
                    </div>
                  </label>

                  <label class="toggle-card">
                    <input
                      type="checkbox"
                      [(ngModel)]="formData.isControl"
                      name="isControl"
                    />
                    <div class="toggle-text">
                      <div class="toggle-name">Is Control Account</div>
                      <div class="toggle-desc">Serves as a sub-ledger roll-up parent</div>
                    </div>
                  </label>
                </div>
              </div>

              <!-- Form Buttons -->
              <div class="form-footer">
                @if (!isCreatingNew() && selectedAccount()) {
                  <button
                    type="button"
                    class="btn-delete"
                    (click)="deleteAccount()"
                    [disabled]="isSaving()"
                  >
                    <i class="pi pi-trash"></i>
                    <span>Delete</span>
                  </button>
                }

                <div class="footer-right">
                  <button
                    type="button"
                    class="btn-cancel"
                    (click)="cancelForm()"
                    [disabled]="isSaving()"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class="btn-save"
                    [disabled]="isSaving() || !formData.name"
                  >
                    @if (isSaving()) {
                      <i class="pi pi-spin pi-spinner"></i>
                    } @else {
                      <i class="pi pi-save"></i>
                    }
                    <span>{{ isCreatingNew() ? 'Create Account' : 'Save Changes' }}</span>
                  </button>
                </div>
              </div>
            </form>
          } @else {
            <div class="no-selection-placeholder">
              <i class="pi pi-sitemap"></i>
              <h3>Select an account from the tree</h3>
              <p>Choose an existing account to view or edit its settings, or click "+ Add" to create a new root account.</p>
            </div>
          }
        </div>
      </div>
    </div>

    <!-- Recursive Node Template -->
    <ng-template #accountTreeNode let-account let-depth="depth">
      <div
        class="tree-node-row"
        [class.selected]="selectedAccount()?.id === account.id"
        [style.padding-left.px]="14 + (account.level - 1) * 16"
        (click)="selectAccount(account)"
      >
        <div class="node-arrow" (click)="toggleNodeExpand(account.id, $event)">
          @if (hasChildren(account.id)) {
            <i class="pi" [ngClass]="isNodeExpanded(account.id) ? 'pi-chevron-down' : 'pi-chevron-right'"></i>
          } @else {
            <span class="bullet-dot"></span>
          }
        </div>

        <span class="node-code">{{ account.code }}</span>
        <span class="node-name">{{ account.name }}</span>

        <div class="node-tags">
          @if (account.isTransaction) {
            <span class="badge-txn">Txn</span>
          }
          @if (account.hasCostCenter) {
            <span class="badge-cc">CC</span>
          }
        </div>
      </div>

      @if (hasChildren(account.id) && isNodeExpanded(account.id)) {
        @for (child of getChildren(account.id); track child.id) {
          <ng-container
            *ngTemplateOutlet="accountTreeNode; context: { $implicit: child, depth: depth + 1 }"
          ></ng-container>
        }
      }
    </ng-template>

    <!-- Help Modal Dialog -->
    @if (showHelpModal()) {
      <app-coa-help-modal (closeDialog)="showHelpModal.set(false)"></app-coa-help-modal>
    }
  `,
  styles: [`
    .coa-screen-container {
      display: flex;
      flex-direction: column;
      gap: 20px;
      padding: 24px;
      background: #f8fafc;
      min-height: calc(100vh - 70px);
    }

    .coa-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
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
          color: #4361ee;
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

      .btn-help {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 16px;
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        color: #334155;
        cursor: pointer;
        transition: all 0.2s ease;

        &:hover {
          background: #e2e8f0;
          color: #1e293b;
        }
      }

      .btn-import {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 16px;
        background: #2563eb;
        border: 1px solid #2563eb;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        color: #ffffff;
        cursor: pointer;
        transition: all 0.2s ease;

        &:hover {
          background: #1d4ed8;
          border-color: #1d4ed8;
        }

        &:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
      }
    }

    .coa-grid {
      display: grid;
      grid-template-columns: 460px 1fr;
      gap: 20px;
      align-items: start;
    }

    /* Left Tree Panel */
    .tree-panel-card {
      background: #ffffff;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      height: 750px;

      .tree-toolbar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px;
        border-bottom: 1px solid #e2e8f0;
        background: #fafafa;

        .search-box {
          position: relative;
          flex: 1;
          display: flex;
          align-items: center;

          i.pi-search {
            position: absolute;
            left: 10px;
            color: #94a3b8;
            font-size: 13px;
          }

          input {
            width: 100%;
            padding: 7px 28px 7px 30px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            font-size: 12.5px;
            outline: none;

            &:focus {
              border-color: #4361ee;
            }
          }

          .btn-clear {
            position: absolute;
            right: 8px;
            background: none;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            padding: 2px;
          }
        }

        .tree-actions {
          display: flex;
          gap: 4px;

          .btn-icon {
            padding: 7px 9px;
            background: #ffffff;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            color: #475569;
            cursor: pointer;
            font-size: 12px;

            &:hover {
              background: #f1f5f9;
            }
          }
        }
      }

      .tree-content {
        flex: 1;
        overflow-y: auto;
        padding: 8px;

        .tree-loading {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          padding: 40px;
          color: #64748b;
          font-size: 13px;
        }

        .type-folder {
          margin-bottom: 6px;

          .type-folder-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 8px 12px;
            border-radius: 8px;
            cursor: pointer;
            user-select: none;
            font-size: 13px;
            font-weight: 700;
            transition: background 0.15s ease;

            .folder-title {
              display: flex;
              align-items: center;
              gap: 8px;
            }

            &.type-asset { background: rgba(16, 185, 129, 0.1); color: #059669; }
            &.type-liability { background: rgba(245, 158, 11, 0.1); color: #d97706; }
            &.type-equity { background: rgba(139, 92, 246, 0.1); color: #7c3aed; }
            &.type-revenue { background: rgba(59, 130, 246, 0.1); color: #2563eb; }
            &.type-expense { background: rgba(239, 68, 68, 0.1); color: #dc2626; }

            .btn-add-root {
              display: flex;
              align-items: center;
              gap: 4px;
              padding: 2px 8px;
              background: #ffffff;
              border: 1px solid currentColor;
              border-radius: 4px;
              font-size: 11px;
              font-weight: 600;
              color: inherit;
              cursor: pointer;

              &:hover {
                opacity: 0.8;
              }
            }
          }

          .empty-folder-note {
            padding: 8px 16px;
            font-size: 12px;
            color: #94a3b8;
            font-style: italic;
          }
        }
      }
    }

    /* Tree Node Row */
    .tree-node-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: 6px;
      cursor: pointer;
      user-select: none;
      font-size: 12.5px;
      transition: background 0.15s ease;

      &:hover {
        background: #f1f5f9;
      }

      &.selected {
        background: #e0e7ff;
        color: #3730a3;
        font-weight: 600;

        .node-code {
          color: #3730a3;
        }
      }

      .node-arrow {
        width: 16px;
        height: 16px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        color: #64748b;

        .bullet-dot {
          width: 4px;
          height: 4px;
          border-radius: 50%;
          background: #cbd5e1;
        }
      }

      .node-code {
        font-family: monospace;
        font-size: 11px;
        color: #64748b;
        font-weight: 600;
      }

      .node-name {
        flex: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .node-tags {
        display: flex;
        gap: 4px;

        .badge-txn {
          padding: 1px 5px;
          border-radius: 4px;
          background: #dcfce7;
          color: #15803d;
          font-size: 10px;
          font-weight: 700;
        }

        .badge-cc {
          padding: 1px 5px;
          border-radius: 4px;
          background: #fef3c7;
          color: #b45309;
          font-size: 10px;
          font-weight: 700;
        }
      }
    }

    /* Right Form Panel */
    .form-panel-card {
      background: #ffffff;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      padding: 24px;
      min-height: 750px;

      .account-form-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 18px;
        border-bottom: 1px solid #e2e8f0;
        margin-bottom: 20px;

        .form-title-group {
          display: flex;
          align-items: center;
          gap: 12px;

          .type-indicator {
            width: 42px;
            height: 42px;
            border-radius: 10px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 20px;

            &.type-asset { background: #d1fae5; color: #059669; }
            &.type-liability { background: #fef3c7; color: #d97706; }
            &.type-equity { background: #ede9fe; color: #7c3aed; }
            &.type-revenue { background: #dbeafe; color: #2563eb; }
            &.type-expense { background: #fee2e2; color: #dc2626; }
          }

          .form-title {
            margin: 0;
            font-size: 18px;
            font-weight: 700;
            color: #1e293b;
          }

          .form-subtitle {
            font-size: 12.5px;
            color: #64748b;
          }
        }

        .btn-subaccount {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 7px 14px;
          background: #e0e7ff;
          color: #4338ca;
          border: 1px solid #c7d2fe;
          border-radius: 6px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;

          &:hover {
            background: #c7d2fe;
          }
        }
      }

      .account-form-body {
        display: flex;
        flex-direction: column;
        gap: 16px;

        .form-row {
          display: flex;
          gap: 16px;
        }

        .form-group {
          display: flex;
          flex-direction: column;
          gap: 6px;

          &.flex-1 {
            flex: 1;
          }

          label {
            font-size: 13px;
            font-weight: 600;
            color: #334155;

            .required {
              color: #ef4444;
            }
          }

          .form-control {
            padding: 8px 12px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            font-size: 13.5px;
            outline: none;

            &:focus {
              border-color: #4361ee;
              box-shadow: 0 0 0 2px rgba(67, 97, 238, 0.15);
            }

            &.font-mono {
              font-family: monospace;
              font-weight: 600;
            }
          }
        }

        .parent-info-card {
          padding: 10px 14px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;

          .parent-label {
            font-weight: 700;
            color: #64748b;
          }

          .parent-value {
            color: #1e293b;
            code {
              background: #e2e8f0;
              padding: 1px 5px;
              border-radius: 4px;
              font-family: monospace;
              font-weight: 700;
            }
          }
        }

        .toggles-section {
          margin-top: 10px;

          .section-title {
            margin: 0 0 12px 0;
            font-size: 14px;
            font-weight: 700;
            color: #1e293b;
          }

          .toggles-grid {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 12px;

            .toggle-card {
              display: flex;
              align-items: flex-start;
              gap: 10px;
              padding: 12px;
              border: 1px solid #e2e8f0;
              border-radius: 8px;
              background: #f8fafc;
              cursor: pointer;
              user-select: none;
              transition: all 0.15s ease;

              &:hover {
                border-color: #cbd5e1;
                background: #ffffff;
              }

              &.disabled-toggle {
                opacity: 0.5;
                cursor: not-allowed;
              }

              input[type="checkbox"] {
                margin-top: 3px;
                cursor: pointer;
              }

              .toggle-text {
                .toggle-name {
                  font-size: 13px;
                  font-weight: 600;
                  color: #1e293b;
                  margin-bottom: 2px;
                }

                .toggle-desc {
                  font-size: 11.5px;
                  color: #64748b;
                  line-height: 1.4;
                }
              }
            }
          }
        }

        .form-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-top: 20px;
          border-top: 1px solid #e2e8f0;
          margin-top: 16px;

          .btn-delete {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 8px 16px;
            background: #fee2e2;
            color: #dc2626;
            border: 1px solid #fecaca;
            border-radius: 6px;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;

            &:hover {
              background: #fecaca;
            }
          }

          .footer-right {
            display: flex;
            align-items: center;
            gap: 10px;
            margin-left: auto;

            .btn-cancel {
              padding: 8px 16px;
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

            .btn-save {
              display: flex;
              align-items: center;
              gap: 8px;
              padding: 8px 20px;
              background: #4361ee;
              color: #ffffff;
              border: none;
              border-radius: 6px;
              font-size: 13px;
              font-weight: 600;
              cursor: pointer;

              &:hover {
                background: #3750d0;
              }

              &:disabled {
                opacity: 0.6;
                cursor: not-allowed;
              }
            }
          }
        }
      }

      .no-selection-placeholder {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 80px 40px;
        color: #94a3b8;

        i {
          font-size: 48px;
          margin-bottom: 16px;
          color: #cbd5e1;
        }

        h3 {
          margin: 0 0 6px 0;
          font-size: 17px;
          font-weight: 700;
          color: #334155;
        }

        p {
          margin: 0;
          font-size: 13px;
          max-width: 380px;
          line-height: 1.5;
        }
      }
    }
  `]
})
export class ChartOfAccountsComponent implements OnInit {
  private accountingService = inject(AccountingService);

  readonly accountTypes: AccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];

  accounts = signal<Account[]>([]);
  isLoading = signal(false);
  isSaving = signal(false);
  isImporting = signal(false);
  searchQuery = signal('');
  showHelpModal = signal(false);

  selectedAccount = signal<Account | null>(null);
  isCreatingNew = signal(false);
  isFormOpen = signal(false);

  expandedTypeFolders = signal<Set<string>>(new Set(this.accountTypes));
  expandedNodeIds = signal<Set<string>>(new Set());

  // Form State
  formData: {
    id: string;
    code: string;
    name: string;
    type: AccountType;
    level: number;
    parentId?: string | null;
    accountSubtype?: string;
    isActive: boolean;
    isTransaction: boolean;
    isCashNature: boolean;
    isBankNature: boolean;
    hasCostCenter: boolean;
    isControl: boolean;
  } = this.getEmptyFormState();

  ngOnInit(): void {
    this.loadAccounts();
  }

  loadAccounts(): void {
    this.isLoading.set(true);
    this.accountingService.getAccounts().subscribe({
      next: (data) => {
        this.accounts.set(data);
        this.isLoading.set(false);
        // If an account is currently selected, refresh reference
        const current = this.selectedAccount();
        if (current) {
          const fresh = data.find(a => a.id === current.id);
          if (fresh) {
            this.selectedAccount.set(fresh);
          }
        }
      },
      error: (err) => {
        console.error('Failed to load accounts', err);
        this.isLoading.set(false);
      }
    });
  }

  get parentAccount(): Account | null {
    if (!this.formData.parentId) return null;
    return this.accounts().find(a => a.id === this.formData.parentId) || null;
  }

  // ── Tree Helpers ─────────────────────────────────────────────────────────
  getRootAccountsForType(type: AccountType): Account[] {
    const q = this.searchQuery().trim().toLowerCase();
    const typeAccounts = this.accounts().filter(a => a.type === type && (!a.parentId || a.level === 1));

    if (!q) return typeAccounts;

    // Filter by search query
    return this.accounts().filter(a =>
      a.type === type &&
      (!a.parentId || a.level === 1) &&
      (a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q) || this.hasMatchingChild(a.id, q))
    );
  }

  getChildren(parentId: string): Account[] {
    const q = this.searchQuery().trim().toLowerCase();
    const directChildren = this.accounts().filter(a => a.parentId === parentId);
    if (!q) return directChildren;

    return directChildren.filter(a =>
      a.name.toLowerCase().includes(q) ||
      a.code.toLowerCase().includes(q) ||
      this.hasMatchingChild(a.id, q)
    );
  }

  hasChildren(accountId: string): boolean {
    return this.accounts().some(a => a.parentId === accountId);
  }

  private hasMatchingChild(parentId: string, query: string): boolean {
    const children = this.accounts().filter(a => a.parentId === parentId);
    return children.some(c =>
      c.name.toLowerCase().includes(query) ||
      c.code.toLowerCase().includes(query) ||
      this.hasMatchingChild(c.id, query)
    );
  }

  isTypeExpanded(type: string): boolean {
    return this.expandedTypeFolders().has(type);
  }

  toggleTypeExpand(type: string): void {
    const set = new Set(this.expandedTypeFolders());
    if (set.has(type)) {
      set.delete(type);
    } else {
      set.add(type);
    }
    this.expandedTypeFolders.set(set);
  }

  isNodeExpanded(nodeId: string): boolean {
    return this.expandedNodeIds().has(nodeId);
  }

  toggleNodeExpand(nodeId: string, event: MouseEvent): void {
    event.stopPropagation();
    const set = new Set(this.expandedNodeIds());
    if (set.has(nodeId)) {
      set.delete(nodeId);
    } else {
      set.add(nodeId);
    }
    this.expandedNodeIds.set(set);
  }

  toggleExpandAll(expand: boolean): void {
    if (expand) {
      this.expandedTypeFolders.set(new Set(this.accountTypes));
      const allParentIds = new Set(
        this.accounts()
          .filter(a => this.hasChildren(a.id))
          .map(a => a.id)
      );
      this.expandedNodeIds.set(allParentIds);
    } else {
      this.expandedTypeFolders.set(new Set());
      this.expandedNodeIds.set(new Set());
    }
  }

  // ── Selection & Actions ──────────────────────────────────────────────────
  selectAccount(account: Account): void {
    this.selectedAccount.set(account);
    this.isCreatingNew.set(false);
    this.isFormOpen.set(true);
    this.formData = {
      id: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      level: account.level,
      parentId: account.parentId,
      accountSubtype: account.accountSubtype || '',
      isActive: account.isActive,
      isTransaction: account.isTransaction,
      isCashNature: account.isCashNature,
      isBankNature: account.isBankNature,
      hasCostCenter: account.hasCostCenter,
      isControl: account.isControl
    };
  }

  startCreateRoot(type: AccountType): void {
    this.selectedAccount.set(null);
    this.isCreatingNew.set(true);
    this.isFormOpen.set(true);

    const rootCount = this.accounts().filter(a => a.type === type && (!a.parentId || a.level === 1)).length;
    let nextCode = '1';
    switch (type) {
      case 'ASSET': nextCode = `${rootCount + 1}`; break;
      case 'LIABILITY': nextCode = `${rootCount + 2}`; break;
      case 'EQUITY': nextCode = `${rootCount + 3}`; break;
      case 'REVENUE': nextCode = `${rootCount + 4}`; break;
      case 'EXPENSE': nextCode = `${rootCount + 5}`; break;
    }

    this.formData = {
      ...this.getEmptyFormState(),
      type,
      level: 1,
      code: nextCode,
      parentId: null
    };
  }

  startCreateSubAccount(): void {
    const parent = this.selectedAccount();
    if (!parent) return;

    const newLevel = Math.min(parent.level + 1, 5);
    const nextCode = this.generateNextSequentialCode(parent.code, newLevel, parent.id);

    this.isCreatingNew.set(true);
    this.formData = {
      ...this.getEmptyFormState(),
      type: parent.type,
      level: newLevel,
      parentId: parent.id,
      code: nextCode,
      isTransaction: newLevel === 5 // Level 5 detail defaults to transaction
    };
  }

  generateNextSequentialCode(parentCode: string, newLevel: number, parentId: string): string {
    const siblings = this.accounts().filter(a => a.parentId === parentId);
    let maxVal = 0;

    for (const sib of siblings) {
      const parts = sib.code.split('.');
      if (parts.length > 0) {
        const last = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(last) && last > maxVal) {
          maxVal = last;
        }
      }
    }

    const nextVal = maxVal + 1;
    if (newLevel === 2) {
      return `${parentCode}.${nextVal.toString().padStart(2, '0')}`;
    } else if (newLevel === 3) {
      return `${parentCode}.${nextVal.toString().padStart(2, '0')}`;
    } else {
      return `${parentCode}.${nextVal.toString().padStart(3, '0')}`;
    }
  }

  saveAccount(): void {
    if (!this.formData.name) { alert('Account name is required'); return; }
    if (!this.formData.code) { alert('Account code is required'); return; }

    this.isSaving.set(true);
    const payload = {
      code: this.formData.code,
      name: this.formData.name,
      type: this.formData.type,
      level: this.formData.level,
      parentId: this.formData.parentId || null,
      accountSubtype: this.formData.accountSubtype || null,
      isActive: this.formData.isActive,
      isTransaction: this.formData.isTransaction,
      isCashNature: this.formData.isCashNature,
      isBankNature: this.formData.isBankNature,
      hasCostCenter: this.formData.hasCostCenter,
      isControl: this.formData.isControl
    };

    if (this.isCreatingNew()) {
      this.accountingService.createAccount(payload).subscribe({
        next: (created) => {
          this.isSaving.set(false);
          this.loadAccounts();
          this.selectAccount(created);
        },
        error: (err) => {
          console.error('Failed to create account', err);
          alert(`Error creating account: ${err?.error?.message || err.message}`);
          this.isSaving.set(false);
        }
      });
    } else {
      this.accountingService.updateAccount(this.formData.id, payload).subscribe({
        next: (updated) => {
          this.isSaving.set(false);
          this.loadAccounts();
          this.selectAccount(updated);
        },
        error: (err) => {
          console.error('Failed to update account', err);
          alert(`Error updating account: ${err?.error?.message || err.message}`);
          this.isSaving.set(false);
        }
      });
    }
  }

  importSampleCoa(): void {
    const sample = parseSampleCoa();
    const existingCount = this.accounts().length;
    const proceed = confirm(
      existingCount
        ? `Import the sample chart of accounts? This will add ${sample.length} sample accounts alongside your ${existingCount} existing accounts.`
        : `Import the sample chart of accounts? This will create the full ${sample.length} sample accounts (5-level COA).`
    );
    if (!proceed) return;

    this.isImporting.set(true);
    const idByCode = new Map<string, string>();

    const createNext = (index: number) => {
      if (index >= sample.length) {
        this.isImporting.set(false);
        this.loadAccounts();
        return;
      }

      const a = sample[index];
      const name = a.name;
      const payload = {
        code: a.code,
        name,
        type: a.type,
        level: a.level,
        parentId: a.parentCode ? (idByCode.get(a.parentCode) ?? null) : null,
        accountSubtype: null,
        isActive: true,
        isTransaction: a.isLeaf,
        isCashNature: /cash/i.test(name),
        isBankNature: /bank/i.test(name),
        hasCostCenter: false,
        isControl: !a.isLeaf
      };

      this.accountingService.createAccount(payload).subscribe({
        next: (created) => {
          idByCode.set(a.code, created.id);
          createNext(index + 1);
        },
        error: (err) => {
          console.error('Import failed on account', a.code, err);
          this.isImporting.set(false);
          alert(`Import failed on account ${a.code}: ${err?.error?.message || err.message}`);
        }
      });
    };

    createNext(0);
  }

  deleteAccount(): void {
    const acc = this.selectedAccount();
    if (!acc) return;

    if (this.hasChildren(acc.id)) {
      alert('Cannot delete account with existing child sub-accounts! Deactivate it instead.');
      return;
    }

    if (!confirm(`Are you sure you want to delete [${acc.code}] ${acc.name}? This action cannot be undone.`)) {
      return;
    }

    this.isSaving.set(true);
    this.accountingService.deleteAccount(acc.id).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.cancelForm();
        this.loadAccounts();
      },
      error: (err) => {
        console.error('Failed to delete account', err);
        alert(`Error deleting account: ${err?.error?.message || err.message}`);
        this.isSaving.set(false);
      }
    });
  }

  cancelForm(): void {
    this.isFormOpen.set(false);
    this.selectedAccount.set(null);
    this.formData = this.getEmptyFormState();
  }

  getTypeIcon(type: AccountType): string {
    switch (type) {
      case 'ASSET': return 'pi-wallet';
      case 'LIABILITY': return 'pi-credit-card';
      case 'EQUITY': return 'pi-chart-pie';
      case 'REVENUE': return 'pi-chart-line';
      case 'EXPENSE': return 'pi-shopping-cart';
      default: return 'pi-book';
    }
  }

  private getEmptyFormState() {
    return {
      id: '',
      code: '',
      name: '',
      type: 'ASSET' as AccountType,
      level: 1,
      parentId: null as string | null,
      accountSubtype: '',
      isActive: true,
      isTransaction: false,
      isCashNature: false,
      isBankNature: false,
      hasCostCenter: false,
      isControl: false
    };
  }
}
