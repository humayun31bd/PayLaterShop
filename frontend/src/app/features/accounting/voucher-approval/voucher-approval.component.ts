import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';

import { AccountingService } from '../../../core/services/accounting.service';
import { JournalEntry, VoucherType } from '../../../core/models/accounting.models';
import { VoucherPreviewModalComponent } from '../components/voucher-preview-modal/voucher-preview-modal.component';
import { VoucherPdfPrinter } from '../../../core/utils/voucher-pdf-printer.util';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

@Component({
  selector: 'app-voucher-approval',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonModule,
    TableModule,
    InputTextModule,
    SelectModule,
    TagModule,
    DialogModule,
    TextareaModule,
    ToastModule,
    VoucherPreviewModalComponent
  ],
  providers: [MessageService],
  template: `
    <p-toast></p-toast>

    <div class="p-4 flex flex-column gap-4">
      <!-- Header -->
      <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 bg-white p-4 border-round-xl shadow-1">
        <div>
          <div class="flex align-items-center gap-2">
            <i class="pi pi-check-square text-primary text-2xl"></i>
            <h1 class="text-2xl font-bold text-900 m-0">Voucher Approval Center (Maker-Checker)</h1>
          </div>
          <p class="text-500 m-0 mt-1">Review, authorize, inspect audit diffs, and approve or reject financial vouchers before posting to General Ledger.</p>
        </div>

        <div class="flex align-items-center gap-2">
          <p-button
            type="button"
            icon="pi pi-refresh"
            label="Refresh"
            [loading]="loading()"
            [outlined]="true"
            (onClick)="loadVouchers()"
          />
        </div>
      </div>

      <!-- Metrics Cards -->
      <div class="flex flex-wrap gap-3">
        <div class="flex-1" style="min-width: 240px">
          <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-orange-500 h-full">
            <div class="flex justify-content-between mb-2">
              <span class="text-500 font-medium text-sm">PENDING APPROVAL</span>
              <div class="w-2rem h-2rem border-round bg-orange-50 flex align-items-center justify-content-center">
                <i class="pi pi-clock text-orange-500"></i>
              </div>
            </div>
            <div class="text-900 font-bold text-3xl">{{ pendingCount() }}</div>
            <span class="text-xs text-500 mt-2 block">Vouchers awaiting maker-checker sign-off</span>
          </div>
        </div>

        <div class="flex-1" style="min-width: 240px">
          <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-blue-500 h-full">
            <div class="flex justify-content-between mb-2">
              <span class="text-500 font-medium text-sm">TOTAL PENDING VALUE</span>
              <div class="w-2rem h-2rem border-round bg-blue-50 flex align-items-center justify-content-center">
                <i class="pi pi-money-bill text-blue-500"></i>
              </div>
            </div>
            <div class="text-900 font-bold text-3xl">{{ tenantSettings.currencySymbol() }} {{ pendingAmount() | number:'1.2-2' }}</div>
            <span class="text-xs text-500 mt-2 block">Cumulative value of pending authorizations</span>
          </div>
        </div>

        <div class="flex-1" style="min-width: 240px">
          <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-red-500 h-full">
            <div class="flex justify-content-between mb-2">
              <span class="text-500 font-medium text-sm">HIGH-VALUE VOUCHERS (> {{ tenantSettings.currencySymbol() }}100K)</span>
              <div class="w-2rem h-2rem border-round bg-red-50 flex align-items-center justify-content-center">
                <i class="pi pi-exclamation-triangle text-red-500"></i>
              </div>
            </div>
            <div class="text-900 font-bold text-3xl">{{ highValueCount() }}</div>
            <span class="text-xs text-500 mt-2 block">Requires senior finance executive approval</span>
          </div>
        </div>
      </div>

      <!-- Controls & Filter Bar -->
      <div class="bg-white p-4 border-round-xl shadow-1">
        <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 mb-4">
          <div class="flex flex-wrap align-items-center gap-3 w-full md:w-auto">
            <span class="p-input-icon-left w-full sm:w-20rem">
              <i class="pi pi-search"></i>
              <input
                pInputText
                type="text"
                placeholder="Search voucher #, payee or narration..."
                class="w-full"
                [(ngModel)]="searchQuery"
              />
            </span>

            <p-select
              [options]="typeFilterOptions"
              [(ngModel)]="selectedTypeFilter"
              optionLabel="label"
              optionValue="value"
              placeholder="Voucher Type"
              styleClass="w-11rem"
            ></p-select>

            <p-select
              [options]="statusFilterOptions"
              [(ngModel)]="selectedStatusFilter"
              optionLabel="label"
              optionValue="value"
              placeholder="Status"
              styleClass="w-12rem"
            ></p-select>
          </div>

          <div class="text-right">
            <span class="text-sm text-500 font-medium">Showing {{ filteredVouchers().length }} vouchers</span>
          </div>
        </div>

        <!-- Vouchers Approval Table -->
        <p-table
          [value]="filteredVouchers()"
          [paginator]="true"
          [rows]="10"
          [rowsPerPageOptions]="[10, 20, 50]"
          responsiveLayout="scroll"
          styleClass="p-datatable-gridlines p-datatable-striped"
        >
          <ng-template pTemplate="header">
            <tr>
              <th pSortableColumn="voucherNumber" style="width: 140px">Voucher #</th>
              <th pSortableColumn="voucherType" style="width: 100px">Type</th>
              <th pSortableColumn="voucherDate" style="width: 130px">Date</th>
              <th>Payee / Narration</th>
              <th pSortableColumn="totalAmount" class="text-right" style="width: 150px">Amount</th>
              <th style="width: 120px" class="text-center">Status</th>
              <th style="width: 220px" class="text-center">Actions</th>
            </tr>
          </ng-template>

          <ng-template pTemplate="body" let-v>
            <tr>
              <td class="font-bold text-primary cursor-pointer hover:underline" (click)="openPreview(v)">
                {{ v.voucherNumber || v.entryNumber }}
              </td>
              <td>
                <p-tag [value]="v.voucherType || 'JV'" [severity]="getVoucherTypeSeverity(v.voucherType)"></p-tag>
              </td>
              <td class="text-500 text-sm">
                {{ v.voucherDate || v.entryDate | date:'mediumDate' }}
              </td>
              <td>
                <div class="font-medium text-900">{{ v.payeeName || 'General Journal Entry' }}</div>
                <div class="text-xs text-500 mt-1 max-w-20rem text-overflow-ellipsis overflow-hidden white-space-nowrap">
                  {{ v.narration || v.description || '-' }}
                </div>
              </td>
              <td class="text-right font-mono font-bold" [class.text-red-600]="getVoucherAmount(v) >= 100000">
                {{ tenantSettings.currencySymbol() }} {{ getVoucherAmount(v) | number:'1.2-2' }}
              </td>
              <td class="text-center">
                <p-tag [value]="v.status" [severity]="getStatusSeverity(v.status)"></p-tag>
              </td>
              <td class="text-center">
                <div class="flex justify-content-center align-items-center gap-1">
                  <!-- Inspect / Preview -->
                  <p-button
                    type="button"
                    icon="pi pi-eye"
                    [text]="true"
                    [rounded]="true"
                    severity="secondary"
                    pTooltip="Inspect Voucher"
                    tooltipPosition="top"
                    (onClick)="openPreview(v)"
                  />

                  <!-- Direct Print -->
                  <p-button
                    type="button"
                    icon="pi pi-print"
                    [text]="true"
                    [rounded]="true"
                    severity="secondary"
                    pTooltip="Print Voucher"
                    tooltipPosition="top"
                    (onClick)="printVoucher(v)"
                  />

                  @if (canApprove(v)) {
                    <!-- Approve Button -->
                    <p-button
                      type="button"
                      icon="pi pi-check"
                      label="Approve"
                      severity="success"
                      size="small"
                      pTooltip="Authorize & Post"
                      tooltipPosition="top"
                      [loading]="processingId() === v.id"
                      (onClick)="approveVoucher(v)"
                    />

                    <!-- Reject Button -->
                    <p-button
                      type="button"
                      icon="pi pi-times"
                      severity="danger"
                      [outlined]="true"
                      size="small"
                      pTooltip="Reject with Reason"
                      tooltipPosition="top"
                      (onClick)="openRejectDialog(v)"
                    />
                  }
                </div>
              </td>
            </tr>
          </ng-template>

          <ng-template pTemplate="emptymessage">
            <tr>
              <td colspan="7" class="text-center py-6 text-500">
                <i class="pi pi-inbox text-3xl mb-2 block"></i>
                No vouchers found matching the current filters.
              </td>
            </tr>
          </ng-template>
        </p-table>
      </div>
    </div>

    <!-- Rejection Dialog -->
    <p-dialog
      header="Reject Voucher & Request Revision"
      [(visible)]="rejectDialogVisible"
      [modal]="true"
      [style]="{ width: '480px' }"
    >
      <div class="flex flex-column gap-3">
        <p class="text-sm text-600 m-0">
          Please provide an audit rejection reason explaining why this voucher cannot be approved. The maker will be notified.
        </p>

        <div>
          <label class="block text-sm font-semibold mb-2">Rejection Reason / Auditor Notes *</label>
          <textarea
            pTextarea
            rows="4"
            class="w-full"
            placeholder="e.g., Missing supplier tax invoice, incorrect account mapping, or budget exceeded..."
            [(ngModel)]="rejectionReason"
          ></textarea>
        </div>
      </div>

      <ng-template pTemplate="footer">
        <p-button
          label="Cancel"
          icon="pi pi-times"
          [text]="true"
          (onClick)="rejectDialogVisible = false"
        />
        <p-button
          label="Confirm Rejection"
          icon="pi pi-ban"
          severity="danger"
          [disabled]="!rejectionReason.trim()"
          [loading]="isRejecting()"
          (onClick)="confirmReject()"
        />
      </ng-template>
    </p-dialog>

    <!-- Voucher Preview Modal -->
    @if (previewVisible() && selectedVoucherForPreview()) {
      <app-voucher-preview-modal
        [voucher]="selectedVoucherForPreview()!"
        (closeDialog)="previewVisible.set(false)"
      ></app-voucher-preview-modal>
    }
  `
})
export class VoucherApprovalComponent implements OnInit {
  private accountingService = inject(AccountingService);
  private messageService = inject(MessageService);
  tenantSettings = inject(TenantSettingsService);

  vouchers = signal<JournalEntry[]>([]);
  loading = signal<boolean>(false);
  processingId = signal<string | null>(null);

  // Filters
  searchQuery = '';
  selectedTypeFilter = 'ALL';
  selectedStatusFilter = 'PENDING';

  typeFilterOptions = [
    { label: 'All Types', value: 'ALL' },
    { label: 'Payment (PV)', value: 'PV' },
    { label: 'Receipt (RV)', value: 'RV' },
    { label: 'Contra (CV)', value: 'CV' },
    { label: 'Journal (JV)', value: 'JV' }
  ];

  statusFilterOptions = [
    { label: 'Pending Approval', value: 'PENDING' },
    { label: 'All Statuses', value: 'ALL' },
    { label: 'Approved / Posted', value: 'POSTED' },
    { label: 'Rejected', value: 'REJECTED' },
    { label: 'Draft Only', value: 'DRAFT' }
  ];

  // Preview & Reject states
  previewVisible = signal<boolean>(false);
  selectedVoucherForPreview = signal<JournalEntry | null>(null);

  rejectDialogVisible = false;
  voucherToReject: JournalEntry | null = null;
  rejectionReason = '';
  isRejecting = signal<boolean>(false);

  // Metrics
  pendingCount = computed(() =>
    this.vouchers().filter(v => ['DRAFT', 'SUBMITTED', 'CHECKED', 'PENDING'].includes(v.status.toUpperCase())).length
  );

  pendingAmount = computed(() =>
    this.vouchers()
      .filter(v => ['DRAFT', 'SUBMITTED', 'CHECKED', 'PENDING'].includes(v.status.toUpperCase()))
      .reduce((sum, v) => sum + this.getVoucherAmount(v), 0)
  );

  highValueCount = computed(() =>
    this.vouchers().filter(v => ['DRAFT', 'SUBMITTED', 'CHECKED', 'PENDING'].includes(v.status.toUpperCase()) && this.getVoucherAmount(v) >= 100000).length
  );

  filteredVouchers = computed(() => {
    const q = this.searchQuery.trim().toLowerCase();
    const type = this.selectedTypeFilter;
    const status = this.selectedStatusFilter;

    return this.vouchers().filter(v => {
      // Query filter
      const no = (v.voucherNumber || v.entryNumber || '').toLowerCase();
      const payee = (v.payeeName || '').toLowerCase();
      const narr = (v.narration || v.description || '').toLowerCase();
      const matchesQ = !q || no.includes(q) || payee.includes(q) || narr.includes(q);

      // Type filter
      const matchesType = type === 'ALL' || (v.voucherType || 'JV') === type;

      // Status filter
      let matchesStatus = true;
      const s = (v.status || '').toUpperCase();
      if (status === 'PENDING') {
        matchesStatus = ['DRAFT', 'SUBMITTED', 'CHECKED', 'PENDING'].includes(s);
      } else if (status !== 'ALL') {
        matchesStatus = s === status;
      }

      return matchesQ && matchesType && matchesStatus;
    });
  });

  ngOnInit(): void {
    this.loadVouchers();
  }

  loadVouchers(): void {
    this.loading.set(true);
    this.accountingService.getJournalEntries().subscribe({
      next: (entries) => {
        this.vouchers.set(entries);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to fetch vouchers.'
        });
      }
    });
  }

  getVoucherAmount(v: JournalEntry): number {
    if (v.totalAmount) return v.totalAmount;
    if (v.lines && v.lines.length > 0) {
      return v.lines.reduce((sum, l) => sum + (l.debit || 0), 0);
    }
    return 0;
  }

  canApprove(v: JournalEntry): boolean {
    const s = (v.status || '').toUpperCase();
    return ['DRAFT', 'SUBMITTED', 'CHECKED', 'PENDING'].includes(s);
  }

  approveVoucher(v: JournalEntry): void {
    this.processingId.set(v.id);

    this.accountingService.updateJournalEntryStatus(v.id, 'POSTED').subscribe({
      next: () => {
        this.processingId.set(null);
        this.messageService.add({
          severity: 'success',
          summary: 'Voucher Approved',
          detail: `Voucher ${v.voucherNumber || v.entryNumber} has been authorized and posted to General Ledger.`
        });
        this.loadVouchers();
      },
      error: () => {
        this.processingId.set(null);
        this.messageService.add({
          severity: 'error',
          summary: 'Approval Failed',
          detail: 'Could not post voucher. Check server logs.'
        });
      }
    });
  }

  openRejectDialog(v: JournalEntry): void {
    this.voucherToReject = v;
    this.rejectionReason = '';
    this.rejectDialogVisible = true;
  }

  confirmReject(): void {
    if (!this.voucherToReject) return;
    this.isRejecting.set(true);

    this.accountingService.updateJournalEntryStatus(this.voucherToReject.id, 'REJECTED').subscribe({
      next: () => {
        this.isRejecting.set(false);
        this.rejectDialogVisible = false;
        this.messageService.add({
          severity: 'warn',
          summary: 'Voucher Rejected',
          detail: `Voucher ${this.voucherToReject?.voucherNumber} rejected and sent back to maker.`
        });
        this.voucherToReject = null;
        this.loadVouchers();
      },
      error: () => {
        this.isRejecting.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to update voucher status.'
        });
      }
    });
  }

  openPreview(v: JournalEntry): void {
    this.selectedVoucherForPreview.set(v);
    this.previewVisible.set(true);
  }

  printVoucher(v: JournalEntry): void {
    VoucherPdfPrinter.printVoucher({
      voucherNumber: v.voucherNumber || v.entryNumber,
      companyName: this.tenantSettings.tenantName(),
      vatNumber: this.tenantSettings.vatNumber(),
      voucherType: (v.voucherType as VoucherType) || 'JV',
      dateStr: v.voucherDate || v.entryDate,
      payeeName: v.payeeName || undefined,
      chequeNumber: v.chequeNumber || undefined,
      narration: v.narration || v.description,
      status: v.status,
      lines: (v.lines || []).map(l => ({
        code: l.accountCode || '',
        accountName: l.accountName || '',
        debit: l.debit || 0,
        credit: l.credit || 0,
        description: l.description,
        costCenterName: l.costCenterName
      }))
    });
  }

  getVoucherTypeSeverity(type?: string): 'success' | 'info' | 'warn' | 'danger' {
    switch (type) {
      case 'PV': return 'danger';
      case 'RV': return 'success';
      case 'CV': return 'warn';
      default: return 'info';
    }
  }

  getStatusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' {
    switch (status?.toUpperCase()) {
      case 'POSTED': return 'success';
      case 'APPROVED': return 'info';
      case 'DRAFT': return 'warn';
      case 'REJECTED': return 'danger';
      default: return 'info';
    }
  }
}
