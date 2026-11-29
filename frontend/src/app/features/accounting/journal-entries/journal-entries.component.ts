import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AccountingService } from '../../../core/services/accounting.service';
import {
  JournalEntry,
  JournalEntryLine,
  Account,
  AccountingCostCenter,
  AccountingBranch,
  VoucherType,
  VoucherStatus
} from '../../../core/models/accounting.models';
import { SyncStatusComponent, SyncState } from '../components/sync-status/sync-status.component';
import { VoucherBalanceIndicatorComponent } from '../components/voucher-balance-indicator/voucher-balance-indicator.component';
import { SearchableAccountSelectorComponent } from '../components/searchable-account-selector/searchable-account-selector.component';
import { VouchersHelpModalComponent } from '../components/vouchers-help-modal/vouchers-help-modal.component';
import { VoucherPreviewModalComponent } from '../components/voucher-preview-modal/voucher-preview-modal.component';

@Component({
  selector: 'app-journal-entries',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SyncStatusComponent,
    VoucherBalanceIndicatorComponent,
    SearchableAccountSelectorComponent,
    VouchersHelpModalComponent,
    VoucherPreviewModalComponent
  ],
  template: `
    <div class="journal-screen-container">
      <!-- Header -->
      <div class="screen-header">
        <div class="header-left">
          <div class="icon-bubble">
            <i class="pi pi-receipt"></i>
          </div>
          <div>
            <h1 class="header-title">Journal Entries & Vouchers</h1>
            <p class="header-subtitle">Double-Entry Financial Vouchers, Multi-Branch Allocations & Approvals</p>
          </div>
        </div>

        <div class="header-right">
          <app-sync-status
            [syncState]="syncState()"
            [pendingCount]="pendingCount()"
            (syncPressed)="triggerSync()"
          ></app-sync-status>

          <button type="button" class="btn-help" (click)="showHelpModal.set(true)">
            <i class="pi pi-question-circle"></i>
            <span>Training Manual</span>
          </button>

          <button type="button" class="btn-primary" (click)="openCreateModal()">
            <i class="pi pi-plus"></i>
            <span>Create Voucher</span>
          </button>
        </div>
      </div>

      <!-- Filters & Toolbar -->
      <div class="toolbar-card">
        <div class="type-filter-tabs">
          @for (tab of voucherTabs; track tab.code) {
            <button
              type="button"
              class="tab-btn"
              [class.active]="selectedTypeTab() === tab.code"
              (click)="selectTypeTab(tab.code)"
            >
              <span>{{ tab.label }}</span>
            </button>
          }
        </div>

        <div class="search-filter-group">
          <div class="search-input-box">
            <i class="pi pi-search"></i>
            <input
              type="text"
              placeholder="Search voucher #, payee, or narration..."
              [ngModel]="searchQuery()"
              (ngModelChange)="searchQuery.set($event)"
            />
          </div>

          <select
            class="status-select"
            [ngModel]="selectedStatusFilter()"
            (ngModelChange)="selectedStatusFilter.set($event)"
          >
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="POSTED">Posted</option>
          </select>
        </div>
      </div>

      <!-- Vouchers Table -->
      <div class="table-card">
        @if (isLoading()) {
          <div class="loading-state">
            <i class="pi pi-spin pi-spinner"></i>
            <span>Loading vouchers...</span>
          </div>
        } @else if (filteredEntries().length === 0) {
          <div class="empty-state">
            <i class="pi pi-inbox"></i>
            <h3>No Journal Entries Found</h3>
            <p>Create a new journal voucher or adjust your search filters.</p>
          </div>
        } @else {
          <div class="table-responsive">
            <table class="entries-table">
              <thead>
                <tr>
                  <th style="width: 140px;">Voucher #</th>
                  <th style="width: 80px;">Type</th>
                  <th style="width: 110px;">Date</th>
                  <th>Description / Narration</th>
                  <th class="text-right" style="width: 140px;">Total Amount</th>
                  <th style="width: 110px;">Status</th>
                  <th class="text-center" style="width: 120px;">Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (entry of filteredEntries(); track entry.id) {
                  <tr>
                    <td>
                      <span class="font-mono text-bold">{{ entry.entryNumber || entry.voucherNumber }}</span>
                    </td>
                    <td>
                      <span class="type-tag" [ngClass]="'tag-' + (entry.voucherType || 'JV').toLowerCase()">
                        {{ entry.voucherType || 'JV' }}
                      </span>
                    </td>
                    <td>{{ (entry.entryDate || entry.voucherDate) | date:'yyyy-MM-dd' }}</td>
                    <td>
                      <div class="narration-text">{{ entry.description || entry.narration || '-' }}</div>
                      @if (entry.lines.length) {
                        <small class="lines-count-hint">{{ entry.lines.length }} line items</small>
                      }
                    </td>
                    <td class="text-right font-mono text-bold">
                      ৳ {{ getVoucherTotal(entry) | number:'1.2-2' }}
                    </td>
                    <td>
                      <span class="status-pill" [class.status-posted]="entry.status === 'POSTED' || entry.status === 'APPROVED'">
                        {{ entry.status }}
                      </span>
                    </td>
                    <td class="text-center">
                      <div class="row-actions">
                        <button
                          type="button"
                          class="action-btn"
                          (click)="previewVoucher(entry)"
                          title="Preview Voucher"
                        >
                          <i class="pi pi-eye"></i>
                        </button>
                        @if (entry.status === 'DRAFT') {
                          <button
                            type="button"
                            class="action-btn approve-btn"
                            (click)="approveAndPost(entry)"
                            title="Approve & Post"
                          >
                            <i class="pi pi-check-circle"></i>
                          </button>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>

      <!-- CREATE VOUCHER MODAL / DRAWER -->
      @if (isCreateModalOpen()) {
        <div class="modal-backdrop" (click)="closeCreateModal()">
          <div class="create-voucher-dialog" (click)="$event.stopPropagation()">
            <!-- Dialog Header -->
            <div class="dialog-header">
              <div class="dialog-title-group">
                <i class="pi pi-file-edit text-primary"></i>
                <h2>Create Journal Voucher</h2>
              </div>
              <button type="button" class="btn-close" (click)="closeCreateModal()">
                <i class="pi pi-times"></i>
              </button>
            </div>

            <!-- Dialog Body -->
            <div class="dialog-body">
              <!-- Top Voucher Header Settings -->
              <div class="header-inputs-grid">
                <div class="form-group">
                  <label>Voucher Type <span class="required">*</span></label>
                  <select [(ngModel)]="newVoucher.voucherType" class="form-control">
                    <option value="JV">Journal Voucher (JV)</option>
                    <option value="PV">Payment Voucher (PV)</option>
                    <option value="RV">Receipt Voucher (RV)</option>
                    <option value="CV">Contra Voucher (CV)</option>
                  </select>
                </div>

                <div class="form-group">
                  <label>Voucher Date <span class="required">*</span></label>
                  <input type="date" [(ngModel)]="newVoucher.entryDate" class="form-control" />
                </div>

                <div class="form-group">
                  <label>Branch Tag</label>
                  <select [(ngModel)]="newVoucher.branchId" class="form-control">
                    <option [ngValue]="null">Head Office / General</option>
                    @for (b of branches(); track b.id) {
                      <option [value]="b.id">{{ b.name }}</option>
                    }
                  </select>
                </div>

                <div class="form-group flex-2">
                  <label>Narration / Overall Description <span class="required">*</span></label>
                  <input
                    type="text"
                    [(ngModel)]="newVoucher.description"
                    placeholder="Enter journal description or memo..."
                    class="form-control"
                  />
                </div>
              </div>

              <!-- Lines Table -->
              <div class="lines-editor-card">
                <div class="lines-header">
                  <h3>Double-Entry Line Items (Min. 2 lines)</h3>
                  <button type="button" class="btn-add-line" (click)="addLine()">
                    <i class="pi pi-plus"></i>
                    <span>Add Line Row</span>
                  </button>
                </div>

                <table class="lines-input-table">
                  <thead>
                    <tr>
                      <th style="width: 320px;">Account (Level 5 Detail) <span class="required">*</span></th>
                      <th style="width: 220px;">Cost Center Tag</th>
                      <th>Line Note</th>
                      <th style="width: 140px;">Debit (৳)</th>
                      <th style="width: 140px;">Credit (৳)</th>
                      <th style="width: 50px;"></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (line of newVoucherLines; track $index) {
                      <tr>
                        <td>
                          <app-searchable-account-selector
                            [selectedAccountId]="line.accountId"
                            [accounts]="accounts()"
                            [filterOnlyTransactions]="true"
                            placeholder="Select Level 5 account..."
                            (accountSelected)="onAccountSelectedForLine(line, $event)"
                          ></app-searchable-account-selector>
                        </td>
                        <td>
                          <select
                            [(ngModel)]="line.costCenterId"
                            class="form-control"
                            [class.border-amber]="isCostCenterRequired(line.accountId)"
                          >
                            <option [ngValue]="null">None</option>
                            @for (cc of costCenters(); track cc.id) {
                              <option [value]="cc.id">
                                {{ cc.code ? '[' + cc.code + '] ' : '' }}{{ cc.name }}
                              </option>
                            }
                          </select>
                        </td>
                        <td>
                          <input
                            type="text"
                            [(ngModel)]="line.description"
                            placeholder="Line memo..."
                            class="form-control"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            [(ngModel)]="line.debit"
                            (ngModelChange)="onAmountChange(line, 'debit')"
                            placeholder="0.00"
                            class="form-control font-mono text-right"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            [(ngModel)]="line.credit"
                            (ngModelChange)="onAmountChange(line, 'credit')"
                            placeholder="0.00"
                            class="form-control font-mono text-right"
                          />
                        </td>
                        <td class="text-center">
                          <button
                            type="button"
                            class="btn-remove-line"
                            [disabled]="newVoucherLines.length <= 2"
                            (click)="removeLine($index)"
                            title="Remove Line"
                          >
                            <i class="pi pi-trash"></i>
                          </button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <!-- Live Balance Indicator Widget -->
              <div class="balance-indicator-wrapper">
                <app-voucher-balance-indicator
                  [totalDebit]="calculatedTotalDebit"
                  [totalCredit]="calculatedTotalCredit"
                  [missingAccountMessage]="validationErrorMessage()"
                ></app-voucher-balance-indicator>
              </div>
            </div>

            <!-- Dialog Footer -->
            <div class="dialog-footer">
              <button type="button" class="btn-cancel" (click)="closeCreateModal()">
                Cancel
              </button>

              <div class="footer-actions">
                <button
                  type="button"
                  class="btn-secondary"
                  [disabled]="isSubmitting() || !isFormValid"
                  (click)="submitVoucher('DRAFT')"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  class="btn-primary"
                  [disabled]="isSubmitting() || !isFormValid"
                  (click)="submitVoucher('POSTED')"
                >
                  @if (isSubmitting()) {
                    <i class="pi pi-spin pi-spinner"></i>
                  } @else {
                    <i class="pi pi-check"></i>
                  }
                  <span>Approve & Post</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      }

      <!-- PREVIEW MODAL -->
      @if (selectedPreviewVoucher()) {
        <app-voucher-preview-modal
          [voucher]="selectedPreviewVoucher()!"
          (closeDialog)="selectedPreviewVoucher.set(null)"
        ></app-voucher-preview-modal>
      }

      <!-- HELP MANUAL MODAL -->
      @if (showHelpModal()) {
        <app-vouchers-help-modal
          (closeDialog)="showHelpModal.set(false)"
        ></app-vouchers-help-modal>
      }
    </div>
  `,
  styles: [`
    .journal-screen-container {
      display: flex;
      flex-direction: column;
      gap: 20px;
      padding: 24px;
      background: #f8fafc;
      min-height: calc(100vh - 70px);
    }

    .screen-header {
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
          background: #dbeafe;
          color: #2563eb;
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

      .header-right {
        display: flex;
        align-items: center;
        gap: 12px;

        .btn-help {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 14px;
          background: #f1f5f9;
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
          color: #334155;
          cursor: pointer;

          &:hover {
            background: #e2e8f0;
          }
        }

        .btn-primary {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 18px;
          background: #2563eb;
          border: none;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
          color: #ffffff;
          cursor: pointer;

          &:hover {
            background: #1d4ed8;
          }
        }
      }
    }

    .toolbar-card {
      background: #ffffff;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;

      .type-filter-tabs {
        display: flex;
        gap: 6px;

        .tab-btn {
          padding: 6px 14px;
          border-radius: 6px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          font-size: 13px;
          font-weight: 600;
          color: #64748b;
          cursor: pointer;

          &:hover {
            background: #f1f5f9;
          }

          &.active {
            background: #2563eb;
            color: #ffffff;
            border-color: #2563eb;
          }
        }
      }

      .search-filter-group {
        display: flex;
        align-items: center;
        gap: 12px;

        .search-input-box {
          position: relative;
          display: flex;
          align-items: center;

          i {
            position: absolute;
            left: 10px;
            color: #94a3b8;
            font-size: 13px;
          }

          input {
            width: 280px;
            padding: 7px 12px 7px 30px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            font-size: 13px;
            outline: none;

            &:focus {
              border-color: #2563eb;
            }
          }
        }

        .status-select {
          padding: 7px 12px;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          font-size: 13px;
          color: #334155;
          outline: none;
        }
      }
    }

    .table-card {
      background: #ffffff;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      overflow: hidden;

      .loading-state, .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 60px;
        color: #94a3b8;

        i {
          font-size: 40px;
          margin-bottom: 12px;
        }

        h3 {
          margin: 0 0 6px 0;
          font-size: 16px;
          color: #334155;
        }

        p {
          margin: 0;
          font-size: 13px;
        }
      }

      .table-responsive {
        width: 100%;
        overflow-x: auto;
      }

      .entries-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;

        th {
          background: #f8fafc;
          padding: 12px 16px;
          text-align: left;
          font-weight: 700;
          color: #475569;
          border-bottom: 1px solid #e2e8f0;
        }

        td {
          padding: 12px 16px;
          border-bottom: 1px solid #f1f5f9;
          color: #334155;
        }

        tr:hover td {
          background: #fafafa;
        }

        .font-mono { font-family: monospace; }
        .text-bold { font-weight: 700; color: #1e293b; }
        .text-right { text-align: right; }
        .text-center { text-align: center; }

        .type-tag {
          padding: 2px 7px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.5px;

          &.tag-jv { background: #e0e7ff; color: #3730a3; }
          &.tag-pv { background: #ffedd5; color: #9a3412; }
          &.tag-rv { background: #dcfce7; color: #166534; }
          &.tag-cv { background: #e0f2fe; color: #0369a1; }
        }

        .narration-text {
          font-weight: 500;
          color: #1e293b;
        }

        .lines-count-hint {
          color: #94a3b8;
          font-size: 11px;
        }

        .status-pill {
          display: inline-block;
          padding: 3px 8px;
          border-radius: 12px;
          font-size: 11px;
          font-weight: 700;
          background: #ffedd5;
          color: #c2410c;

          &.status-posted {
            background: #dcfce7;
            color: #15803d;
          }
        }

        .row-actions {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;

          .action-btn {
            background: none;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 5px 8px;
            color: #64748b;
            cursor: pointer;
            font-size: 12px;

            &:hover {
              background: #f1f5f9;
              color: #1e293b;
            }

            &.approve-btn {
              color: #10b981;
              border-color: #a7f3d0;

              &:hover {
                background: #ecfdf5;
              }
            }
          }
        }
      }
    }

    /* Modal / Drawer */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(15, 23, 42, 0.65);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }

    .create-voucher-dialog {
      background: #ffffff;
      border-radius: 16px;
      width: 100%;
      max-width: 1000px;
      max-height: 90vh;
      display: flex;
      flex-direction: column;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
      overflow: hidden;

      .dialog-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 18px 24px;
        border-bottom: 1px solid #e2e8f0;

        .dialog-title-group {
          display: flex;
          align-items: center;
          gap: 10px;

          i {
            font-size: 22px;
            color: #2563eb;
          }

          h2 {
            margin: 0;
            font-size: 18px;
            font-weight: 700;
            color: #1e293b;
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

      .dialog-body {
        flex: 1;
        overflow-y: auto;
        padding: 24px;
        display: flex;
        flex-direction: column;
        gap: 20px;

        .header-inputs-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 16px;

          .form-group {
            display: flex;
            flex-direction: column;
            gap: 6px;
            width: 180px;

            &.flex-2 {
              flex: 1;
              min-width: 260px;
            }

            label {
              font-size: 12.5px;
              font-weight: 600;
              color: #475569;

              .required { color: #ef4444; }
            }

            .form-control {
              padding: 7px 10px;
              border: 1px solid #cbd5e1;
              border-radius: 6px;
              font-size: 13px;
              outline: none;

              &:focus {
                border-color: #2563eb;
              }
            }
          }
        }

        .lines-editor-card {
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          overflow: hidden;

          .lines-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 12px 16px;
            background: #f8fafc;
            border-bottom: 1px solid #e2e8f0;

            h3 {
              margin: 0;
              font-size: 13.5px;
              font-weight: 700;
              color: #1e293b;
            }

            .btn-add-line {
              display: flex;
              align-items: center;
              gap: 6px;
              padding: 5px 12px;
              background: #e0e7ff;
              color: #4338ca;
              border: 1px solid #c7d2fe;
              border-radius: 6px;
              font-size: 12px;
              font-weight: 600;
              cursor: pointer;

              &:hover {
                background: #c7d2fe;
              }
            }
          }

          .lines-input-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12.5px;

            th {
              background: #fafafa;
              padding: 8px 12px;
              text-align: left;
              font-weight: 700;
              color: #475569;
              border-bottom: 1px solid #e2e8f0;
            }

            td {
              padding: 6px 10px;
              border-bottom: 1px solid #f1f5f9;
            }

            .form-control {
              width: 100%;
              padding: 6px 8px;
              border: 1px solid #cbd5e1;
              border-radius: 6px;
              font-size: 12.5px;
              outline: none;

              &:focus {
                border-color: #2563eb;
              }

              &.border-amber {
                border-color: #f59e0b;
                background: #fffbeb;
              }
            }

            .font-mono { font-family: monospace; }
            .text-right { text-align: right; }
            .text-center { text-align: center; }

            .btn-remove-line {
              background: none;
              border: none;
              color: #94a3b8;
              cursor: pointer;
              font-size: 13px;

              &:hover:not(:disabled) {
                color: #ef4444;
              }

              &:disabled {
                opacity: 0.3;
                cursor: not-allowed;
              }
            }
          }
        }

        .balance-indicator-wrapper {
          margin-top: 4px;
        }
      }

      .dialog-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px 24px;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;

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

        .footer-actions {
          display: flex;
          gap: 10px;

          .btn-secondary {
            padding: 8px 16px;
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            font-size: 13px;
            font-weight: 600;
            color: #334155;
            cursor: pointer;

            &:disabled {
              opacity: 0.5;
              cursor: not-allowed;
            }
          }

          .btn-primary {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 8px 18px;
            background: #2563eb;
            color: #ffffff;
            border: none;
            border-radius: 6px;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;

            &:hover {
              background: #1d4ed8;
            }

            &:disabled {
              opacity: 0.5;
              cursor: not-allowed;
            }
          }
        }
      }
    }
  `]
})
export class JournalEntriesComponent implements OnInit {
  private accountingService = inject(AccountingService);
  tenantSettings = inject(TenantSettingsService);

  readonly voucherTabs = [
    { code: 'ALL', label: 'All Vouchers' },
    { code: 'JV', label: 'Journal (JV)' },
    { code: 'PV', label: 'Payment (PV)' },
    { code: 'RV', label: 'Receipt (RV)' },
    { code: 'CV', label: 'Contra (CV)' }
  ];

  entries = signal<JournalEntry[]>([]);
  accounts = signal<Account[]>([]);
  costCenters = signal<AccountingCostCenter[]>([]);
  branches = signal<AccountingBranch[]>([]);

  isLoading = signal(false);
  isSubmitting = signal(false);
  syncState = signal<SyncState>('synced');
  pendingCount = signal(0);

  selectedTypeTab = signal('ALL');
  selectedStatusFilter = signal('ALL');
  searchQuery = signal('');

  showHelpModal = signal(false);
  isCreateModalOpen = signal(false);
  selectedPreviewVoucher = signal<JournalEntry | null>(null);

  // New Voucher Form
  newVoucher: {
    voucherType: VoucherType;
    entryDate: string;
    branchId: string | null;
    description: string;
  } = this.getEmptyVoucher();

  newVoucherLines: Array<{
    accountId: string;
    costCenterId: string | null;
    description: string;
    debit: number;
    credit: number;
  }> = [];

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    this.isLoading.set(true);
    this.accountingService.getJournalEntries().subscribe({
      next: (entries) => {
        this.entries.set(entries);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Failed to load journal entries', err);
        this.isLoading.set(false);
      }
    });

    this.accountingService.getAccounts().subscribe({
      next: (accs) => this.accounts.set(accs),
      error: (err) => console.error('Failed to load accounts', err)
    });

    this.accountingService.getCostCenters().subscribe({
      next: (ccs) => this.costCenters.set(ccs),
      error: (err) => console.error('Failed to load cost centers', err)
    });

    this.accountingService.getBranches().subscribe({
      next: (brs) => this.branches.set(brs),
      error: (err) => console.error('Failed to load branches', err)
    });
  }

  filteredEntries = computed(() => {
    let list = this.entries();

    // Type filter tab
    const typeTab = this.selectedTypeTab();
    if (typeTab !== 'ALL') {
      list = list.filter(e => e.voucherType === typeTab);
    }

    // Status filter
    const status = this.selectedStatusFilter();
    if (status !== 'ALL') {
      list = list.filter(e => e.status === status);
    }

    // Search query
    const q = this.searchQuery().trim().toLowerCase();
    if (!q) return list;

    return list.filter(e =>
      (e.entryNumber && e.entryNumber.toLowerCase().includes(q)) ||
      (e.voucherNumber && e.voucherNumber.toLowerCase().includes(q)) ||
      (e.description && e.description.toLowerCase().includes(q)) ||
      (e.narration && e.narration.toLowerCase().includes(q)) ||
      (e.payeeName && e.payeeName.toLowerCase().includes(q))
    );
  });

  selectTypeTab(code: string): void {
    this.selectedTypeTab.set(code);
  }

  getVoucherTotal(entry: JournalEntry): number {
    if (entry.totalAmount && entry.totalAmount > 0) return entry.totalAmount;
    return (entry.lines || []).reduce((sum, l) => sum + (l.debit || 0), 0);
  }

  triggerSync(): void {
    this.syncState.set('syncing');
    setTimeout(() => {
      this.loadData();
      this.syncState.set('synced');
      this.pendingCount.set(0);
    }, 1200);
  }

  approveAndPost(entry: JournalEntry): void {
    if (!confirm(`Are you sure you want to approve and post voucher ${entry.entryNumber || entry.voucherNumber}?`)) {
      return;
    }

    this.accountingService.updateJournalEntryStatus(entry.id, 'POSTED').subscribe({
      next: () => {
        this.loadData();
      },
      error: (err) => {
        alert(`Failed to approve: ${err?.error?.message || err.message}`);
      }
    });
  }

  previewVoucher(entry: JournalEntry): void {
    this.selectedPreviewVoucher.set(entry);
  }

  // ── Create Voucher Logic ──────────────────────────────────────────────────
  openCreateModal(): void {
    this.newVoucher = this.getEmptyVoucher();
    this.newVoucherLines = [
      { accountId: '', costCenterId: null, description: '', debit: 0, credit: 0 },
      { accountId: '', costCenterId: null, description: '', debit: 0, credit: 0 }
    ];
    this.isCreateModalOpen.set(true);
  }

  closeCreateModal(): void {
    this.isCreateModalOpen.set(false);
  }

  addLine(): void {
    this.newVoucherLines.push({
      accountId: '',
      costCenterId: null,
      description: '',
      debit: 0,
      credit: 0
    });
  }

  removeLine(index: number): void {
    if (this.newVoucherLines.length > 2) {
      this.newVoucherLines.splice(index, 1);
    }
  }

  onAccountSelectedForLine(line: { accountId: string; costCenterId: string | null }, account: Account | null): void {
    line.accountId = account ? account.id : '';
  }

  isCostCenterRequired(accountId: string): boolean {
    if (!accountId) return false;
    const acc = this.accounts().find(a => a.id === accountId);
    return !!acc?.hasCostCenter;
  }

  onAmountChange(line: { debit: number; credit: number }, field: 'debit' | 'credit'): void {
    if (field === 'debit' && line.debit > 0) {
      line.credit = 0;
    } else if (field === 'credit' && line.credit > 0) {
      line.debit = 0;
    }
  }

  get calculatedTotalDebit(): number {
    return this.newVoucherLines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0);
  }

  get calculatedTotalCredit(): number {
    return this.newVoucherLines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
  }

  validationErrorMessage = computed(() => {
    // 1. Missing account
    const hasEmptyAccount = this.newVoucherLines.some(l => !l.accountId);
    if (hasEmptyAccount) {
      return 'Please select a valid account for every line item.';
    }

    // 2. Cost center required check
    for (let i = 0; i < this.newVoucherLines.length; i++) {
      const l = this.newVoucherLines[i];
      if (this.isCostCenterRequired(l.accountId) && !l.costCenterId) {
        const acc = this.accounts().find(a => a.id === l.accountId);
        return `Line #${i + 1} (${acc?.name || 'Account'}) requires a Cost Center reference.`;
      }
    }

    return null;
  });

  get isFormValid(): boolean {
    const dr = this.calculatedTotalDebit;
    const cr = this.calculatedTotalCredit;
    const isBalanced = dr > 0 && Math.abs(dr - cr) < 0.01;
    const hasDescription = !!this.newVoucher.description?.trim();
    const hasValidAccounts = this.newVoucherLines.every(l => !!l.accountId);
    const noMissingCostCenter = !this.newVoucherLines.some(l => this.isCostCenterRequired(l.accountId) && !l.costCenterId);

    return isBalanced && hasDescription && hasValidAccounts && noMissingCostCenter;
  }

  submitVoucher(targetStatus: VoucherStatus): void {
    if (!this.isFormValid) return;

    this.isSubmitting.set(true);

    const payload = {
      voucherType: this.newVoucher.voucherType,
      entryDate: this.newVoucher.entryDate,
      branchId: this.newVoucher.branchId || null,
      description: this.newVoucher.description,
      status: targetStatus,
      lines: this.newVoucherLines.map(l => ({
        accountId: l.accountId,
        costCenterId: l.costCenterId || null,
        description: l.description || null,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0
      }))
    };

    this.accountingService.createJournalEntry(payload).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.closeCreateModal();
        this.loadData();
      },
      error: (err) => {
        console.error('Failed to create voucher', err);
        alert(`Error creating voucher: ${err?.error?.message || err.message}`);
        this.isSubmitting.set(false);
      }
    });
  }

  private getEmptyVoucher(): {
    voucherType: VoucherType;
    entryDate: string;
    branchId: string | null;
    description: string;
  } {
    return {
      voucherType: 'JV',
      entryDate: new Date().toISOString().split('T')[0],
      branchId: null,
      description: ''
    };
  }
}
