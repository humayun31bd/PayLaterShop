import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AccountingService } from '../../../core/services/accounting.service';
import {
  JournalEntry,
  Account,
  AccountingCostCenter,
  AccountingBranch,
  VoucherType
} from '../../../core/models/accounting.models';
import { SyncStatusComponent, SyncState } from '../components/sync-status/sync-status.component';
import { VoucherBalanceIndicatorComponent } from '../components/voucher-balance-indicator/voucher-balance-indicator.component';
import { SearchableAccountSelectorComponent } from '../components/searchable-account-selector/searchable-account-selector.component';
import { VouchersHelpModalComponent } from '../components/vouchers-help-modal/vouchers-help-modal.component';
import { VoucherPreviewModalComponent } from '../components/voucher-preview-modal/voucher-preview-modal.component';
import { ChequePrintModalComponent } from '../components/cheque-print-modal/cheque-print-modal.component';
import { VoucherPdfPrinter } from '../../../core/utils/voucher-pdf-printer.util';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { PrintableChequeData } from '../../../core/utils/cheque-printer.util';

@Component({
  selector: 'app-vouchers',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    SyncStatusComponent,
    VoucherBalanceIndicatorComponent,
    SearchableAccountSelectorComponent,
    VouchersHelpModalComponent,
    VoucherPreviewModalComponent,
    ChequePrintModalComponent
  ],
  template: `
    <div class="vouchers-layout">
      <!-- Left Collapsible Sidebar -->
      <aside class="voucher-sidebar" [class.collapsed]="!isSidebarExpanded()">
        <div class="sidebar-header">
          @if (isSidebarExpanded()) {
            <div class="sidebar-title">
              <div class="title-icon"><i class="pi pi-wallet"></i></div>
              <span>VOUCHERS</span>
            </div>
          }
          <button
            type="button"
            class="btn-toggle-sidebar"
            (click)="isSidebarExpanded.set(!isSidebarExpanded())"
            [title]="isSidebarExpanded() ? 'Collapse Sidebar' : 'Expand Sidebar'"
          >
            <i class="pi" [ngClass]="isSidebarExpanded() ? 'pi-angle-left' : 'pi-angle-right'"></i>
          </button>
        </div>

        <div class="sidebar-menu">
          @for (type of voucherTypes; track type.id) {
            <button
              type="button"
              class="sidebar-item"
              [class.active]="selectedVoucherType() === type.id"
              [ngClass]="'theme-' + type.color"
              (click)="selectedVoucherType.set(type.id)"
              [title]="type.tooltip"
            >
              <div class="item-icon">
                <i class="pi" [ngClass]="type.icon"></i>
              </div>
              @if (isSidebarExpanded()) {
                <div class="item-text">
                  <div class="item-title">{{ type.title }}</div>
                  <div class="item-code">{{ type.code }}</div>
                </div>
              }
            </button>
          }
        </div>

        <div class="sidebar-footer">
          @if (isSidebarExpanded()) {
            <div class="tooltip-hint">
              <i class="pi pi-info-circle"></i>
              <span>Hover types for usage guide</span>
            </div>
          }
        </div>
      </aside>

      <!-- Main Content Area -->
      <main class="vouchers-main">
        <!-- Top Screen Header -->
        <header class="vouchers-header">
          <div class="header-left">
            <h1 class="header-title">General Ledger Vouchers</h1>
            <p class="header-subtitle">
              Specialized Receipt (RV), Payment (PV), Contra (CV) & Journal (JV) Postings
            </p>
          </div>

          <div class="header-right">
            <app-sync-status
              [syncState]="syncState()"
              [pendingCount]="pendingCount()"
              (syncPressed)="handleManualSync()"
            ></app-sync-status>

            <button type="button" class="btn-help" (click)="showHelpModal.set(true)">
              <i class="pi pi-question-circle"></i>
              <span>Training Manual</span>
            </button>
          </div>
        </header>

        <!-- TOP PANEL: Voucher Entry Form -->
        <section class="voucher-form-card">
          <div class="card-header">
            <div class="type-badge-large" [ngClass]="'badge-' + currentTypeConfig.color">
              <i class="pi" [ngClass]="currentTypeConfig.icon"></i>
              <span>New {{ currentTypeConfig.title }} ({{ currentTypeConfig.code }})</span>
            </div>
            <div class="routing-explanation">
              {{ currentTypeConfig.tooltip }}
            </div>
          </div>

          <form (ngSubmit)="submitVoucher()" class="form-body">
            <!-- Header Row: Description, Date, Cash/Bank Header (for RV, PV, CV) -->
            <div class="form-header-grid">
              <div class="form-group flex-2">
                <label>Description / Particulars <span class="required">*</span></label>
                <input
                  type="text"
                  [(ngModel)]="formData.description"
                  name="description"
                  required
                  placeholder="e.g. Daily cash collection / Supplier payment"
                  class="form-control"
                />
              </div>

              <div class="form-group" style="width: 170px;">
                <label>Voucher Date <span class="required">*</span></label>
                <input
                  type="date"
                  [(ngModel)]="formData.date"
                  name="voucherDate"
                  required
                  class="form-control"
                />
              </div>

              <div class="form-group" style="width: 180px;">
                <label>Branch Tag</label>
                <select [(ngModel)]="formData.branchId" name="branchId" class="form-control">
                  <option [ngValue]="null">Main Branch</option>
                  @for (b of branches(); track b.id) {
                    <option [value]="b.id">{{ b.name }}</option>
                  }
                </select>
              </div>

              @if (currentTypeConfig.id === 'PAYMENT_VOUCHER') {
                <div class="form-group flex-1">
                  <label>Payee / Beneficiary</label>
                  <input
                    type="text"
                    [(ngModel)]="formData.payeeName"
                    name="payeeName"
                    placeholder="e.g. Al-Marai Supplies Ltd"
                    class="form-control"
                  />
                </div>
              }
            </div>

            <!-- Cash/Bank Header Account (for RV, PV, CV) -->
            @if (currentTypeConfig.id !== 'JOURNAL_VOUCHER') {
              <div class="cash-bank-header-box">
                <div class="header-box-label">
                  <i class="pi pi-building-columns"></i>
                  <span>
                    Select Header Cash / Bank Account ({{ (currentTypeConfig.id === 'RECEIPT_VOUCHER' || currentTypeConfig.id === 'CONTRA_VOUCHER') ? 'DEBIT' : 'CREDIT' }}):
                  </span>
                </div>
                <div class="header-box-selector">
                  <app-searchable-account-selector
                    [selectedAccountId]="formData.cashBankAccountId"
                    [accounts]="cashBankAccounts()"
                    [filterOnlyTransactions]="true"
                    placeholder="Search Cash / Bank account..."
                    (accountSelected)="formData.cashBankAccountId = $event ? $event.id : null"
                  ></app-searchable-account-selector>
                </div>
              </div>
            }

            <!-- Lines Table -->
            <div class="lines-section">
              <div class="lines-toolbar">
                <h3 class="lines-title">
                  {{ currentTypeConfig.id === 'JOURNAL_VOUCHER' ? 'Double-Entry Lines' : 'Detail Lines' }}
                </h3>
                <button type="button" class="btn-add-line" (click)="addLine()">
                  <i class="pi pi-plus"></i>
                  <span>Add Line</span>
                </button>
              </div>

              @if (formLines.length === 0) {
                <div class="lines-empty">
                  <p>Click "+ Add Line" to add voucher details.</p>
                </div>
              } @else {
                <div class="lines-table-wrapper">
                  <table class="lines-table">
                    <thead>
                      <tr>
                        <th style="width: 340px;">Account <span class="required">*</span></th>
                        <th style="width: 220px;">Cost Center Tag</th>
                        <th>Particulars / Note</th>
                        <th style="width: 150px;" class="text-right">
                          {{ currentTypeConfig.id === 'JOURNAL_VOUCHER' ? 'Debit ({{ tenantSettings.currencySymbol() }})' : 'Amount ({{ tenantSettings.currencySymbol() }})' }}
                        </th>
                        @if (currentTypeConfig.id === 'JOURNAL_VOUCHER') {
                          <th style="width: 150px;" class="text-right">Credit ({{ tenantSettings.currencySymbol() }})</th>
                        }
                        <th style="width: 44px;"></th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (line of formLines; track $index) {
                        <tr>
                          <td>
                            <app-searchable-account-selector
                              [selectedAccountId]="line.accountId"
                              [accounts]="allowedLineAccounts()"
                              [filterOnlyTransactions]="true"
                              placeholder="Select account..."
                              (accountSelected)="line.accountId = $event ? $event.id : null"
                            ></app-searchable-account-selector>
                          </td>
                          <td>
                            <select
                              [(ngModel)]="line.costCenterId"
                              name="cc_{{$index}}"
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
                              name="desc_{{$index}}"
                              placeholder="Line particulars..."
                              class="form-control"
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              [(ngModel)]="line.amount"
                              name="amt_{{$index}}"
                              placeholder="0.00"
                              class="form-control font-mono text-right"
                            />
                          </td>
                          @if (currentTypeConfig.id === 'JOURNAL_VOUCHER') {
                            <td>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                [(ngModel)]="line.credit"
                                name="cr_{{$index}}"
                                placeholder="0.00"
                                class="form-control font-mono text-right"
                              />
                            </td>
                          }
                          <td class="text-center">
                            <button
                              type="button"
                              class="btn-remove-line"
                              (click)="removeLine($index)"
                              title="Delete Row"
                            >
                              <i class="pi pi-trash"></i>
                            </button>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </div>

            <!-- Auto-Calculated Header Entry Banner (RV, PV, CV) -->
            @if (currentTypeConfig.id !== 'JOURNAL_VOUCHER' && formLines.length > 0) {
              <div class="auto-calc-banner">
                <i class="pi pi-calculator"></i>
                <div class="calc-text">
                  <strong>Auto-Calculated Header Entry ({{ (currentTypeConfig.id === 'RECEIPT_VOUCHER' || currentTypeConfig.id === 'CONTRA_VOUCHER') ? 'DEBIT' : 'CREDIT' }}):</strong>
                  <span>Header Account Amount: {{ tenantSettings.currencySymbol() }} {{ totalLineAmount | number:'1.2-2' }} BDT (Auto-equals sum of {{ formLines.length }} line items)</span>
                </div>
                <div class="calc-badge">
                  ∑ Lines = {{ tenantSettings.currencySymbol() }} {{ totalLineAmount | number:'1.2-2' }}
                </div>
              </div>
            }

            <!-- Balance Indicator Widget -->
            <div class="balance-indicator-row">
              <app-voucher-balance-indicator
                [totalDebit]="computedTotalDebit"
                [totalCredit]="computedTotalCredit"
                [missingAccountMessage]="validationMessage()"
              ></app-voucher-balance-indicator>
            </div>

            <!-- Form Actions -->
            <div class="form-footer-actions">
              <button
                type="button"
                class="btn-secondary"
                (click)="resetForm()"
                [disabled]="isSubmitting()"
              >
                Reset Form
              </button>

              <button
                type="submit"
                class="btn-primary"
                [disabled]="isSubmitting() || !isFormValid"
              >
                @if (isSubmitting()) {
                  <i class="pi pi-spin pi-spinner"></i>
                } @else {
                  <i class="pi pi-check"></i>
                }
                <span>POST VOUCHER</span>
              </button>
            </div>
          </form>
        </section>

        <!-- BOTTOM PANEL: Recent Posted Vouchers Table -->
        <section class="recent-vouchers-card">
          <div class="recent-header">
            <div class="title-with-badge">
              <h2 class="recent-title">Recent Posted Vouchers</h2>
              <span class="live-feed-badge">
                <i class="pi pi-database"></i>
                <span>Live DB Feed</span>
              </span>
            </div>

            <button
              type="button"
              class="btn-refresh"
              (click)="loadVouchers()"
              title="Refresh DB Feed"
            >
              <i class="pi pi-refresh"></i>
            </button>
          </div>

          <!-- Type Filter Chips -->
          <div class="filter-chips-row">
            <button
              type="button"
              class="chip-btn"
              [class.active]="tableFilterType() === 'ALL'"
              (click)="tableFilterType.set('ALL')"
            >
              All Types
            </button>
            <button
              type="button"
              class="chip-btn chip-green"
              [class.active]="tableFilterType() === 'RECEIPT_VOUCHER'"
              (click)="tableFilterType.set('RECEIPT_VOUCHER')"
            >
              Receipt Vouchers (RV)
            </button>
            <button
              type="button"
              class="chip-btn chip-red"
              [class.active]="tableFilterType() === 'PAYMENT_VOUCHER'"
              (click)="tableFilterType.set('PAYMENT_VOUCHER')"
            >
              Payment Vouchers (PV)
            </button>
            <button
              type="button"
              class="chip-btn chip-purple"
              [class.active]="tableFilterType() === 'CONTRA_VOUCHER'"
              (click)="tableFilterType.set('CONTRA_VOUCHER')"
            >
              Contra Vouchers (CV)
            </button>
            <button
              type="button"
              class="chip-btn chip-amber"
              [class.active]="tableFilterType() === 'JOURNAL_VOUCHER'"
              (click)="tableFilterType.set('JOURNAL_VOUCHER')"
            >
              Journal Vouchers (JV)
            </button>
          </div>

          <!-- Vouchers Data Table -->
          @if (isLoading()) {
            <div class="table-loading">
              <i class="pi pi-spin pi-spinner"></i>
              <span>Loading vouchers...</span>
            </div>
          } @else if (filteredVouchers().length === 0) {
            <div class="table-empty">
              <i class="pi pi-inbox"></i>
              <h4>No vouchers found</h4>
              <p>Create a new voucher above to see live records.</p>
            </div>
          } @else {
            <div class="table-responsive">
              <table class="recent-table">
                <thead>
                  <tr>
                    <th style="width: 140px;">Voucher No</th>
                    <th style="width: 100px;">Type</th>
                    <th style="width: 110px;">Date</th>
                    <th>Payee / Particulars</th>
                    <th class="text-right" style="width: 140px;">Total ({{ tenantSettings.currencySymbol() }})</th>
                    <th style="width: 100px;">Status</th>
                    <th class="text-center" style="width: 140px;">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (v of filteredVouchers(); track v.id) {
                    <tr>
                      <td class="font-mono text-bold">{{ v.voucherNumber || v.entryNumber }}</td>
                      <td>
                        <span class="type-pill" [ngClass]="'pill-' + (v.voucherType || 'JV').toLowerCase()">
                          {{ (v.voucherType || 'JV') }}
                        </span>
                      </td>
                      <td>{{ (v.voucherDate || v.entryDate) | date:'yyyy-MM-dd' }}</td>
                      <td class="text-medium">{{ v.payeeName || v.description || v.narration || '-' }}</td>
                      <td class="text-right font-mono text-bold">৳ {{ getVoucherTotal(v) | number:'1.2-2' }}</td>
                      <td>
                        <span class="status-badge" [class.badge-posted]="v.status === 'POSTED' || v.status === 'APPROVED'">
                          {{ v.status }}
                        </span>
                      </td>
                      <td class="text-center">
                        <div class="row-actions">
                          <button
                            type="button"
                            class="btn-action"
                            (click)="previewVoucher(v)"
                            title="Interactive Preview"
                          >
                            <i class="pi pi-eye"></i>
                          </button>
                          <button
                            type="button"
                            class="btn-action text-indigo"
                            (click)="printVoucherPdf(v)"
                            title="Print PDF Document"
                          >
                            <i class="pi pi-print"></i>
                          </button>
                          @if (v.voucherType === 'PV') {
                            <button
                              type="button"
                              class="btn-action text-emerald"
                              (click)="printChequeLeaf(v)"
                              title="Print Bank Cheque Leaf"
                            >
                              <i class="pi pi-credit-card"></i>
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
        </section>
      </main>

      <!-- PREVIEW MODAL -->
      @if (selectedPreviewVoucher()) {
        <app-voucher-preview-modal
          [voucher]="selectedPreviewVoucher()!"
          (closeDialog)="selectedPreviewVoucher.set(null)"
        ></app-voucher-preview-modal>
      }

      <!-- CHEQUE PRINT MODAL -->
      @if (activeChequeData()) {
        <app-cheque-print-modal
          [chequeData]="activeChequeData()!"
          (closeDialog)="activeChequeData.set(null)"
        ></app-cheque-print-modal>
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
    .vouchers-layout {
      display: flex;
      min-height: calc(100vh - 70px);
      background: #f8fafc;
    }

    /* Left Collapsible Sidebar */
    .voucher-sidebar {
      width: 250px;
      background: #ffffff;
      border-right: 1px solid #e2e8f0;
      display: flex;
      flex-direction: column;
      transition: width 0.25s ease;
      flex-shrink: 0;

      &.collapsed {
        width: 72px;

        .sidebar-header {
          justify-content: center;
        }

        .sidebar-item {
          justify-content: center;
          padding: 10px;
        }
      }

      .sidebar-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px;
        border-bottom: 1px solid #e2e8f0;

        .sidebar-title {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 13px;
          font-weight: 800;
          color: #1e293b;
          letter-spacing: 0.5px;

          .title-icon {
            width: 28px;
            height: 28px;
            border-radius: 6px;
            background: #dbeafe;
            color: #2563eb;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 14px;
          }
        }

        .btn-toggle-sidebar {
          background: none;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 4px 6px;
          color: #64748b;
          cursor: pointer;

          &:hover {
            background: #f1f5f9;
            color: #1e293b;
          }
        }
      }

      .sidebar-menu {
        padding: 12px 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;

        .sidebar-item {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 14px;
          border-radius: 8px;
          border: 1px solid transparent;
          background: none;
          cursor: pointer;
          text-align: left;
          transition: all 0.2s ease;

          .item-icon {
            width: 32px;
            height: 32px;
            border-radius: 6px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 16px;
          }

          .item-text {
            flex: 1;
            overflow: hidden;

            .item-title {
              font-size: 13px;
              font-weight: 700;
              white-space: nowrap;
            }

            .item-code {
              font-size: 11px;
              color: #64748b;
              font-weight: 600;
            }
          }

          &.theme-green {
            .item-icon { background: #dcfce7; color: #166534; }
            &:hover { background: #f0fdf4; }
            &.active { background: #dcfce7; border-color: #86efac; color: #166534; }
          }

          &.theme-red {
            .item-icon { background: #fee2e2; color: #991b1b; }
            &:hover { background: #fef2f2; }
            &.active { background: #fee2e2; border-color: #fca5a5; color: #991b1b; }
          }

          &.theme-purple {
            .item-icon { background: #f3e8ff; color: #6b21a8; }
            &:hover { background: #faf5ff; }
            &.active { background: #f3e8ff; border-color: #d8b4fe; color: #6b21a8; }
          }

          &.theme-amber {
            .item-icon { background: #fef3c7; color: #92400e; }
            &:hover { background: #fffbeb; }
            &.active { background: #fef3c7; border-color: #fcd34d; color: #92400e; }
          }
        }
      }

      .sidebar-footer {
        margin-top: auto;
        padding: 12px;
        border-top: 1px solid #e2e8f0;

        .tooltip-hint {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11.5px;
          color: #64748b;
        }
      }
    }

    /* Main Area */
    .vouchers-main {
      flex: 1;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 24px;
      overflow-y: auto;
    }

    .vouchers-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #ffffff;
      padding: 16px 24px;
      border-radius: 14px;
      border: 1px solid #e2e8f0;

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
      }
    }

    /* Voucher Form Card */
    .voucher-form-card {
      background: #ffffff;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      padding: 24px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);

      .card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 18px;
        border-bottom: 1px solid #e2e8f0;
        margin-bottom: 20px;

        .type-badge-large {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 6px 14px;
          border-radius: 8px;
          font-size: 15px;
          font-weight: 800;

          &.badge-green { background: #dcfce7; color: #166534; }
          &.badge-red { background: #fee2e2; color: #991b1b; }
          &.badge-purple { background: #f3e8ff; color: #6b21a8; }
          &.badge-amber { background: #fef3c7; color: #92400e; }
        }

        .routing-explanation {
          font-size: 12.5px;
          color: #64748b;
          max-width: 500px;
          text-align: right;
        }
      }

      .form-body {
        display: flex;
        flex-direction: column;
        gap: 18px;

        .form-header-grid {
          display: flex;
          gap: 14px;
          flex-wrap: wrap;

          .form-group {
            display: flex;
            flex-direction: column;
            gap: 6px;

            &.flex-1 { flex: 1; }
            &.flex-2 { flex: 2; min-width: 250px; }

            label {
              font-size: 12.5px;
              font-weight: 600;
              color: #475569;

              .required { color: #ef4444; }
            }

            .form-control {
              padding: 8px 12px;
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

        .cash-bank-header-box {
          background: #eff6ff;
          border: 1px solid #bfdbfe;
          border-radius: 10px;
          padding: 12px 16px;
          display: flex;
          align-items: center;
          gap: 16px;

          .header-box-label {
            display: flex;
            align-items: center;
            gap: 8px;
            font-size: 13px;
            font-weight: 700;
            color: #1e40af;
            white-space: nowrap;
          }

          .header-box-selector {
            flex: 1;
          }
        }

        .lines-section {
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          overflow: hidden;

          .lines-toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 12px 16px;
            background: #f8fafc;
            border-bottom: 1px solid #e2e8f0;

            .lines-title {
              margin: 0;
              font-size: 14px;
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

          .lines-empty {
            padding: 30px;
            text-align: center;
            color: #94a3b8;
            font-size: 13px;
          }

          .lines-table-wrapper {
            overflow-x: auto;
          }

          .lines-table {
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

              &:hover {
                color: #ef4444;
              }
            }
          }
        }

        .auto-calc-banner {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 16px;
          background: #eff6ff;
          border: 1px solid #bfdbfe;
          border-radius: 8px;

          i {
            font-size: 20px;
            color: #2563eb;
          }

          .calc-text {
            flex: 1;
            font-size: 12.5px;
            color: #1e40af;

            strong {
              display: block;
              margin-bottom: 2px;
            }
          }

          .calc-badge {
            padding: 4px 10px;
            border-radius: 6px;
            background: #2563eb;
            color: #ffffff;
            font-weight: 700;
            font-size: 12px;
          }
        }

        .balance-indicator-row {
          margin-top: 4px;
        }

        .form-footer-actions {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-top: 16px;
          border-top: 1px solid #e2e8f0;

          .btn-secondary {
            padding: 8px 18px;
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

          .btn-primary {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 9px 24px;
            background: #2563eb;
            color: #ffffff;
            border: none;
            border-radius: 6px;
            font-size: 13.5px;
            font-weight: 700;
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

    /* Recent Vouchers Section */
    .recent-vouchers-card {
      background: #ffffff;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      padding: 24px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);

      .recent-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 14px;

        .title-with-badge {
          display: flex;
          align-items: center;
          gap: 12px;

          .recent-title {
            margin: 0;
            font-size: 18px;
            font-weight: 700;
            color: #1e293b;
          }

          .live-feed-badge {
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 3px 8px;
            border-radius: 12px;
            background: #dcfce7;
            color: #166534;
            font-size: 11px;
            font-weight: 700;
          }
        }

        .btn-refresh {
          background: none;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 6px 10px;
          color: #2563eb;
          cursor: pointer;

          &:hover {
            background: #eff6ff;
          }
        }
      }

      .filter-chips-row {
        display: flex;
        gap: 8px;
        margin-bottom: 18px;
        overflow-x: auto;
        padding-bottom: 4px;

        .chip-btn {
          padding: 6px 14px;
          border-radius: 20px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          font-size: 12.5px;
          font-weight: 600;
          color: #64748b;
          cursor: pointer;
          white-space: nowrap;

          &:hover {
            background: #f1f5f9;
          }

          &.active {
            background: #2563eb;
            color: #ffffff;
            border-color: #2563eb;
          }

          &.chip-green.active { background: #059669; border-color: #059669; }
          &.chip-red.active { background: #dc2626; border-color: #dc2626; }
          &.chip-purple.active { background: #7c3aed; border-color: #7c3aed; }
          &.chip-amber.active { background: #d97706; border-color: #d97706; }
        }
      }

      .table-loading, .table-empty {
        text-align: center;
        padding: 50px 20px;
        color: #94a3b8;

        i {
          font-size: 36px;
          margin-bottom: 8px;
        }

        h4 {
          margin: 0 0 4px 0;
          font-size: 15px;
          color: #334155;
        }

        p {
          margin: 0;
          font-size: 12.5px;
        }
      }

      .table-responsive {
        overflow-x: auto;
      }

      .recent-table {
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

        tr:hover td {
          background: #fafafa;
        }

        .font-mono { font-family: monospace; }
        .text-bold { font-weight: 700; color: #1e293b; }
        .text-medium { font-weight: 500; }
        .text-right { text-align: right; }
        .text-center { text-align: center; }

        .type-pill {
          padding: 2px 7px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 800;

          &.pill-rv { background: #dcfce7; color: #166534; }
          &.pill-pv { background: #fee2e2; color: #991b1b; }
          &.pill-cv { background: #f3e8ff; color: #6b21a8; }
          &.pill-jv { background: #fef3c7; color: #92400e; }
        }

        .status-badge {
          display: inline-block;
          padding: 2px 7px;
          border-radius: 12px;
          font-size: 10.5px;
          font-weight: 700;
          background: #ffedd5;
          color: #c2410c;

          &.badge-posted {
            background: #dcfce7;
            color: #15803d;
          }
        }

        .row-actions {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;

          .btn-action {
            background: none;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 5px 8px;
            color: #64748b;
            cursor: pointer;
            font-size: 12px;

            &:hover {
              background: #f1f5f9;
            }

            &.text-indigo { color: #4338ca; }
            &.text-emerald { color: #059669; }
          }
        }
      }
    }
  `]
})
export class VouchersComponent implements OnInit {
  private accountingService = inject(AccountingService);
  tenantSettings = inject(TenantSettingsService);

  readonly voucherTypes = [
    {
      id: 'RECEIPT_VOUCHER',
      code: 'RV',
      title: 'Receipt Voucher',
      icon: 'pi-arrow-down-left',
      color: 'green',
      tooltip: 'Customer collection & cash/bank inflows (Header Debit, Lines Credit)'
    },
    {
      id: 'PAYMENT_VOUCHER',
      code: 'PV',
      title: 'Payment Voucher',
      icon: 'pi-arrow-up-right',
      color: 'red',
      tooltip: 'Vendor payments & cash/bank outflows (Header Credit, Lines Debit)'
    },
    {
      id: 'CONTRA_VOUCHER',
      code: 'CV',
      title: 'Contra Voucher',
      icon: 'pi-arrows-h',
      color: 'purple',
      tooltip: 'Internal transfers between Cash & Bank accounts'
    },
    {
      id: 'JOURNAL_VOUCHER',
      code: 'JV',
      title: 'Journal Voucher',
      icon: 'pi-book',
      color: 'amber',
      tooltip: 'Non-cash adjustments, depreciation & multi-line accruals'
    }
  ];

  isSidebarExpanded = signal(true);
  selectedVoucherType = signal('RECEIPT_VOUCHER');
  tableFilterType = signal('ALL');

  syncState = signal<SyncState>('synced');
  pendingCount = signal(0);
  isLoading = signal(false);
  isSubmitting = signal(false);
  showHelpModal = signal(false);

  accounts = signal<Account[]>([]);
  costCenters = signal<AccountingCostCenter[]>([]);
  branches = signal<AccountingBranch[]>([]);
  vouchers = signal<JournalEntry[]>([]);

  selectedPreviewVoucher = signal<JournalEntry | null>(null);
  activeChequeData = signal<PrintableChequeData | null>(null);

  // Form State
  formData = {
    description: '',
    date: new Date().toISOString().split('T')[0],
    branchId: null as string | null,
    payeeName: '',
    cashBankAccountId: null as string | null
  };

  formLines: Array<{
    accountId: string | null;
    costCenterId: string | null;
    description: string;
    amount: number;
    credit: number;
  }> = [];

  ngOnInit(): void {
    this.loadData();
    this.resetForm();
  }

  loadData(): void {
    this.loadVouchers();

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

  loadVouchers(): void {
    this.isLoading.set(true);
    this.accountingService.getJournalEntries().subscribe({
      next: (data) => {
        this.vouchers.set(data);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Failed to load vouchers', err);
        this.isLoading.set(false);
      }
    });
  }

  get currentTypeConfig() {
    return this.voucherTypes.find(t => t.id === this.selectedVoucherType()) || this.voucherTypes[0];
  }

  cashBankAccounts = computed(() => {
    return this.accounts().filter(a =>
      a.isTransaction && (a.isCashNature || a.isBankNature || a.accountSubtype === 'CASH' || a.accountSubtype === 'BANK')
    );
  });

  allowedLineAccounts = computed(() => {
    const type = this.selectedVoucherType();
    const all = this.accounts().filter(a => a.isTransaction);
    const isCashBank = (a: Account) => a.isCashNature || a.isBankNature || a.accountSubtype === 'CASH' || a.accountSubtype === 'BANK';

    if (type === 'RECEIPT_VOUCHER') {
      // Line credit accounts: Revenue, AR (exclude cash/bank and expenses)
      return all.filter(a => !isCashBank(a) && a.type !== 'EXPENSE');
    }
    if (type === 'PAYMENT_VOUCHER') {
      // Line debit accounts: Expense, AP (exclude cash/bank and revenues)
      return all.filter(a => !isCashBank(a) && a.type !== 'REVENUE');
    }
    if (type === 'CONTRA_VOUCHER') {
      // Contra: ONLY Cash/Bank accounts, but CANNOT be the same as Header account!
      const headerId = this.formData.cashBankAccountId;
      return all.filter(a => isCashBank(a) && a.id !== headerId);
    }

    return all;
  });

  filteredVouchers = computed(() => {
    const list = this.vouchers();
    const filter = this.tableFilterType();

    if (filter === 'ALL') return list;

    let targetCode = 'JV';
    if (filter === 'RECEIPT_VOUCHER') targetCode = 'RV';
    else if (filter === 'PAYMENT_VOUCHER') targetCode = 'PV';
    else if (filter === 'CONTRA_VOUCHER') targetCode = 'CV';

    return list.filter(v => v.voucherType === targetCode);
  });

  get totalLineAmount(): number {
    return this.formLines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
  }

  get computedTotalDebit(): number {
    const type = this.selectedVoucherType();
    if (type === 'JOURNAL_VOUCHER') {
      return this.formLines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
    }
    if (type === 'RECEIPT_VOUCHER' || type === 'CONTRA_VOUCHER') {
      return this.formData.cashBankAccountId ? this.totalLineAmount : 0;
    }
    return this.totalLineAmount;
  }

  get computedTotalCredit(): number {
    const type = this.selectedVoucherType();
    if (type === 'JOURNAL_VOUCHER') {
      return this.formLines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
    }
    if (type === 'RECEIPT_VOUCHER' || type === 'CONTRA_VOUCHER') {
      return this.totalLineAmount;
    }
    return this.formData.cashBankAccountId ? this.totalLineAmount : 0;
  }

  validationMessage = computed(() => {
    const type = this.selectedVoucherType();
    if (type !== 'JOURNAL_VOUCHER' && !this.formData.cashBankAccountId && this.formLines.length > 0) {
      return 'Imbalanced: Select a Header Cash/Bank Account to balance equation.';
    }

    if (this.formLines.length > 0 && this.formLines.some(l => !l.accountId)) {
      return 'Please select an account for all detail lines.';
    }

    for (let i = 0; i < this.formLines.length; i++) {
      const line = this.formLines[i];
      if (this.isCostCenterRequired(line.accountId) && !line.costCenterId) {
        const acc = this.accounts().find(a => a.id === line.accountId);
        return `Line #${i + 1} (${acc?.name || 'Account'}) requires a Cost Center reference.`;
      }
    }

    return null;
  });

  get isFormValid(): boolean {
    const type = this.selectedVoucherType();
    if (this.formLines.length === 0) return false;
    if (!this.formData.description.trim()) return false;

    if (type !== 'JOURNAL_VOUCHER') {
      if (!this.formData.cashBankAccountId) return false;
      if (this.totalLineAmount <= 0) return false;
      if (this.formLines.some(l => !l.accountId || (Number(l.amount) || 0) <= 0)) return false;
    } else {
      const dr = this.computedTotalDebit;
      const cr = this.computedTotalCredit;
      if (dr <= 0 || Math.abs(dr - cr) > 0.01) return false;
      if (this.formLines.length < 2) return false;
      if (this.formLines.some(l => !l.accountId)) return false;
    }

    // Cost Center check
    const missingCC = this.formLines.some(l => this.isCostCenterRequired(l.accountId) && !l.costCenterId);
    return !missingCC;
  }

  isCostCenterRequired(accountId: string | null): boolean {
    if (!accountId) return false;
    const acc = this.accounts().find(a => a.id === accountId);
    return !!acc?.hasCostCenter;
  }

  addLine(): void {
    this.formLines.push({
      accountId: null,
      costCenterId: null,
      description: '',
      amount: 0,
      credit: 0
    });
  }

  removeLine(index: number): void {
    this.formLines.splice(index, 1);
  }

  resetForm(): void {
    this.formData = {
      description: '',
      date: new Date().toISOString().split('T')[0],
      branchId: null,
      payeeName: '',
      cashBankAccountId: this.cashBankAccounts().length > 0 ? this.cashBankAccounts()[0].id : null
    };
    this.formLines = [
      { accountId: null, costCenterId: null, description: '', amount: 0, credit: 0 }
    ];
  }

  submitVoucher(): void {
    if (!this.isFormValid) return;

    this.isSubmitting.set(true);

    const type = this.selectedVoucherType();
    const isJournal = type === 'JOURNAL_VOUCHER';
    const isHeaderDebit = type === 'RECEIPT_VOUCHER' || type === 'CONTRA_VOUCHER';

    let targetCode: VoucherType = 'JV';
    if (type === 'RECEIPT_VOUCHER') targetCode = 'RV';
    else if (type === 'PAYMENT_VOUCHER') targetCode = 'PV';
    else if (type === 'CONTRA_VOUCHER') targetCode = 'CV';

    const submitLines: Array<{
      accountId: string;
      costCenterId?: string | null;
      description?: string | null;
      debit: number;
      credit: number;
    }> = [];

    if (!isJournal) {
      const total = this.totalLineAmount;
      // Header Cash/Bank line
      submitLines.push({
        accountId: this.formData.cashBankAccountId!,
        debit: isHeaderDebit ? total : 0,
        credit: isHeaderDebit ? 0 : total,
        description: this.formData.description
      });

      // Detail lines
      for (const l of this.formLines) {
        submitLines.push({
          accountId: l.accountId!,
          costCenterId: l.costCenterId || null,
          description: l.description || null,
          debit: isHeaderDebit ? 0 : Number(l.amount),
          credit: isHeaderDebit ? Number(l.amount) : 0
        });
      }
    } else {
      for (const l of this.formLines) {
        submitLines.push({
          accountId: l.accountId!,
          costCenterId: l.costCenterId || null,
          description: l.description || null,
          debit: Number(l.amount) || 0,
          credit: Number(l.credit) || 0
        });
      }
    }

    const payload = {
      voucherType: targetCode,
      entryDate: this.formData.date,
      branchId: this.formData.branchId,
      description: this.formData.description,
      payeeName: this.formData.payeeName || null,
      status: 'POSTED',
      lines: submitLines
    };

    this.accountingService.createJournalEntry(payload).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.pendingCount.set(this.pendingCount() + 1);
        this.syncState.set('offlinePending');
        this.resetForm();
        this.loadVouchers();
        alert('Voucher posted successfully to General Ledger!');
      },
      error: (err) => {
        console.error('Failed to post voucher', err);
        alert(`Error posting voucher: ${err?.error?.message || err.message}`);
        this.isSubmitting.set(false);
      }
    });
  }

  handleManualSync(): void {
    this.syncState.set('syncing');
    setTimeout(() => {
      this.loadVouchers();
      this.syncState.set('synced');
      this.pendingCount.set(0);
    }, 1200);
  }

  getVoucherTotal(v: JournalEntry): number {
    if (v.totalAmount && v.totalAmount > 0) return v.totalAmount;
    return (v.lines || []).reduce((sum, l) => sum + (l.debit || 0), 0);
  }

  previewVoucher(v: JournalEntry): void {
    this.selectedPreviewVoucher.set(v);
  }

  printVoucherPdf(v: JournalEntry): void {
    VoucherPdfPrinter.printVoucher({
      voucherNumber: v.voucherNumber || v.entryNumber,
      companyName: this.tenantSettings.tenantName(),
      vatNumber: this.tenantSettings.vatNumber(),
      voucherType: v.voucherType || 'JV',
      dateStr: (v.voucherDate || v.entryDate)?.split('T')[0] || new Date().toISOString().split('T')[0],
      fiscalYear: v.fiscalYear || '2026-2027',
      periodNumber: v.periodNumber || 4,
      narration: v.narration || v.description,
      totalAmount: this.getVoucherTotal(v),
      status: v.status,
      payeeName: v.payeeName,
      chequeNumber: v.chequeNumber,
      lines: v.lines.map(l => ({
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

  printChequeLeaf(v: JournalEntry): void {
    this.activeChequeData.set({
      chequeNumber: v.chequeNumber || '007001',
      bankAccountName: 'DBBL Corporate Operating Account',
      payeeName: v.payeeName || 'Beneficiary Vendor',
      amount: this.getVoucherTotal(v),
      dateStr: (v.voucherDate || v.entryDate)?.split('T')[0],
      isAcPayeeOnly: true
    });
  }
}
