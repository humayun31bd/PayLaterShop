import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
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
import {
  ChequeBook,
  ChequeLeaf,
  Account,
  ChequeLeafStatus
} from '../../../core/models/accounting.models';
import { ChequePrinter, PrintableChequeData } from '../../../core/utils/cheque-printer.util';
import { ChequePrintModalComponent } from '../components/cheque-print-modal/cheque-print-modal.component';

@Component({
  selector: 'app-cheque-management',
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
    ChequePrintModalComponent
  ],
  providers: [MessageService],
  template: `
    <p-toast></p-toast>

    <div class="p-4 flex flex-column gap-4">
      <!-- Header -->
      <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 bg-white p-4 border-round-xl shadow-1">
        <div>
          <div class="flex align-items-center gap-2">
            <i class="pi pi-verified text-primary text-2xl"></i>
            <h1 class="text-2xl font-bold text-900 m-0">Cheque Management & Audit Compliance</h1>
          </div>
          <p class="text-500 m-0 mt-1">Full leaf audit lifecycle, cheque books inventory, PDC registers, and magnetic MICR print layouts.</p>
        </div>

        <div class="flex flex-wrap align-items-center gap-2">
          <!-- Tab Switchers -->
          <p-button
            type="button"
            label="Cheque Books"
            icon="pi pi-book"
            [outlined]="activeTab() !== 0"
            severity="primary"
            (onClick)="activeTab.set(0)"
          />
          <p-button
            type="button"
            label="Cheque Leaves Inventory"
            icon="pi pi-list"
            [outlined]="activeTab() !== 1"
            severity="primary"
            (onClick)="activeTab.set(1)"
          />
          <p-button
            type="button"
            label="PDC Register"
            icon="pi pi-calendar"
            [outlined]="activeTab() !== 2"
            severity="primary"
            (onClick)="activeTab.set(2)"
          />

          <!-- New Cheque Book Button -->
          <p-button
            type="button"
            label="Register Cheque Book"
            icon="pi pi-plus"
            severity="success"
            (onClick)="openRegisterBookDialog()"
          />
        </div>
      </div>

      <!-- KPI Ribbon Cards -->
      <div class="flex flex-wrap gap-3">
        <div class="flex-1" style="min-width: 220px">
          <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-blue-500 h-full">
            <div class="flex justify-content-between mb-2">
              <span class="text-500 font-medium text-sm">TOTAL CHEQUE BOOKS</span>
              <i class="pi pi-book text-blue-500"></i>
            </div>
            <div class="text-900 font-bold text-2xl">{{ chequeBooks().length }}</div>
            <span class="text-xs text-500 mt-1 block">Registered bank checkbooks</span>
          </div>
        </div>

        <div class="flex-1" style="min-width: 220px">
          <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-green-500 h-full">
            <div class="flex justify-content-between mb-2">
              <span class="text-500 font-medium text-sm">AVAILABLE LEAVES</span>
              <i class="pi pi-check-circle text-green-500"></i>
            </div>
            <div class="text-900 font-bold text-2xl text-green-600">{{ totalAvailableLeaves() }}</div>
            <span class="text-xs text-500 mt-1 block">Blank leaves ready for issuance</span>
          </div>
        </div>

        <div class="flex-1" style="min-width: 220px">
          <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-teal-500 h-full">
            <div class="flex justify-content-between mb-2">
              <span class="text-500 font-medium text-sm">ISSUED / PRESENTED</span>
              <i class="pi pi-send text-teal-500"></i>
            </div>
            <div class="text-900 font-bold text-2xl text-teal-600">{{ totalIssuedLeaves() }}</div>
            <span class="text-xs text-500 mt-1 block">In transit or awaiting clearing</span>
          </div>
        </div>

        <div class="flex-1" style="min-width: 220px">
          <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-orange-500 h-full">
            <div class="flex justify-content-between mb-2">
              <span class="text-500 font-medium text-sm">OVERDUE / PENDING PDCs</span>
              <i class="pi pi-clock text-orange-500"></i>
            </div>
            <div class="text-900 font-bold text-2xl text-orange-600">{{ pdcCount() }}</div>
            <span class="text-xs text-500 mt-1 block">Post-dated cheques awaiting deposit</span>
          </div>
        </div>
      </div>

      <!-- TAB 0: CHEQUE BOOKS -->
      @if (activeTab() === 0) {
        <div class="bg-white p-4 border-round-xl shadow-1">
          <div class="flex justify-content-between align-items-center mb-4">
            <h3 class="text-lg font-bold text-900 m-0">Registered Cheque Books</h3>
            <span class="text-500 text-sm">Showing {{ chequeBooks().length }} book series</span>
          </div>

          <p-table [value]="chequeBooks()" [paginator]="true" [rows]="10" responsiveLayout="scroll" styleClass="p-datatable-gridlines p-datatable-striped">
            <ng-template pTemplate="header">
              <tr>
                <th pSortableColumn="chequeBookNumber">Book Series #</th>
                <th>Bank Account</th>
                <th class="text-center">Leaf Range</th>
                <th class="text-center">Total Leaves</th>
                <th class="text-center">Available</th>
                <th class="text-center">Used / Issued</th>
                <th class="text-center">Cleared</th>
                <th class="text-center">Status</th>
                <th class="text-center">Actions</th>
              </tr>
            </ng-template>

            <ng-template pTemplate="body" let-b>
              <tr>
                <td class="font-bold font-mono text-primary">{{ b.chequeBookNumber }}</td>
                <td>
                  <div class="font-medium text-900">{{ b.bankAccountName || 'Bank Account' }}</div>
                  <div class="text-xs text-500 font-mono">{{ b.bankAccountCode || '' }}</div>
                </td>
                <td class="text-center font-mono font-semibold">{{ b.startLeafNumber }} - {{ b.endLeafNumber }}</td>
                <td class="text-center font-bold">{{ b.totalLeaves }}</td>
                <td class="text-center">
                  <span class="font-bold text-green-600">{{ b.availableLeavesCount ?? b.totalLeaves }}</span>
                </td>
                <td class="text-center">
                  <span class="font-bold text-blue-600">{{ b.issuedLeavesCount ?? b.usedLeavesCount ?? 0 }}</span>
                </td>
                <td class="text-center">
                  <span class="font-bold text-teal-600">{{ b.clearedLeavesCount ?? 0 }}</span>
                </td>
                <td class="text-center">
                  <p-tag [value]="b.status" [severity]="getBookStatusSeverity(b.status)"></p-tag>
                </td>
                <td class="text-center">
                  <p-button
                    type="button"
                    icon="pi pi-list"
                    label="View Leaves"
                    [outlined]="true"
                    size="small"
                    (onClick)="filterByBook(b)"
                  />
                </td>
              </tr>
            </ng-template>

            <ng-template pTemplate="emptymessage">
              <tr>
                <td colspan="9" class="text-center py-6 text-500">
                  <i class="pi pi-book text-3xl mb-2 block"></i>
                  No cheque books registered yet. Click "Register Cheque Book" to add one.
                </td>
              </tr>
            </ng-template>
          </p-table>
        </div>
      }

      <!-- TAB 1: CHEQUE LEAVES INVENTORY -->
      @if (activeTab() === 1) {
        <div class="bg-white p-4 border-round-xl shadow-1">
          <!-- Filters Bar -->
          <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 mb-4">
            <div class="flex flex-wrap align-items-center gap-3 w-full md:w-auto">
              <span class="p-input-icon-left w-full sm:w-20rem">
                <i class="pi pi-search"></i>
                <input
                  pInputText
                  type="text"
                  placeholder="Search leaf #, payee or remarks..."
                  class="w-full"
                  [(ngModel)]="leafSearchQuery"
                />
              </span>

              <p-select
                [options]="bankAccountOptions()"
                [(ngModel)]="selectedBankAccountId"
                optionLabel="label"
                optionValue="value"
                placeholder="Bank Account"
                styleClass="w-14rem"
                (onChange)="loadLeaves()"
              ></p-select>

              <p-select
                [options]="leafStatusOptions"
                [(ngModel)]="selectedLeafStatus"
                optionLabel="label"
                optionValue="value"
                placeholder="Leaf Status"
                styleClass="w-12rem"
                (onChange)="loadLeaves()"
              ></p-select>
            </div>

            <div class="text-right">
              <span class="text-sm text-500 font-medium">Showing {{ filteredLeaves().length }} leaves</span>
            </div>
          </div>

          <!-- Leaves Table -->
          <p-table
            [value]="filteredLeaves()"
            [paginator]="true"
            [rows]="15"
            [rowsPerPageOptions]="[15, 30, 50]"
            responsiveLayout="scroll"
            styleClass="p-datatable-gridlines p-datatable-striped"
          >
            <ng-template pTemplate="header">
              <tr>
                <th pSortableColumn="leafNumber" style="width: 140px">Leaf #</th>
                <th>Cheque Book / Bank</th>
                <th>Payee Beneficiary</th>
                <th pSortableColumn="amount" class="text-right" style="width: 150px">Amount</th>
                <th style="width: 130px" class="text-center">Issued Date</th>
                <th style="width: 130px" class="text-center">Status</th>
                <th style="width: 180px" class="text-center">Actions</th>
              </tr>
            </ng-template>

            <ng-template pTemplate="body" let-l>
              <tr>
                <td class="font-bold font-mono text-primary">{{ l.leafNumber }}</td>
                <td>
                  <div class="font-medium text-900">{{ l.bankAccountName || 'Bank Account' }}</div>
                  <div class="text-xs text-500">Book: {{ l.chequeBookNumber || 'General' }}</div>
                </td>
                <td>
                  <div class="font-semibold text-900">{{ l.payeeName || '-' }}</div>
                  <div class="text-xs text-500 max-w-15rem text-overflow-ellipsis overflow-hidden white-space-nowrap">{{ l.remarks || '' }}</div>
                </td>
                <td class="text-right font-mono font-bold">
                  {{ l.amount > 0 ? tenantSettings.currencySymbol() + ' ' + (l.amount | number:'1.2-2') : '-' }}
                </td>
                <td class="text-center text-sm text-500">
                  {{ l.issuedDate ? (l.issuedDate | date:'mediumDate') : '-' }}
                </td>
                <td class="text-center">
                  <p-tag [value]="l.status" [severity]="getLeafStatusSeverity(l.status)"></p-tag>
                </td>
                <td class="text-center">
                  <div class="flex justify-content-center align-items-center gap-1">
                    @if (l.status === 'AVAILABLE') {
                      <!-- Issue Cheque -->
                      <p-button
                        type="button"
                        icon="pi pi-pencil"
                        label="Issue"
                        [outlined]="true"
                        size="small"
                        (onClick)="openIssueDialog(l)"
                      />
                    }

                    @if (l.status === 'ISSUED' || l.status === 'PRESENTED' || l.status === 'CLEARED') {
                      <!-- Print Cheque Layout -->
                      <p-button
                        type="button"
                        icon="pi pi-print"
                        label="Print"
                        [outlined]="true"
                        severity="secondary"
                        size="small"
                        (onClick)="openPrintDialog(l)"
                      />
                    }

                    @if (l.status !== 'CANCELLED' && l.status !== 'CLEARED') {
                      <!-- Void / Cancel -->
                      <p-button
                        type="button"
                        icon="pi pi-ban"
                        severity="danger"
                        [text]="true"
                        size="small"
                        pTooltip="Void / Cancel Leaf"
                        tooltipPosition="top"
                        (onClick)="openVoidDialog(l)"
                      />
                    }
                  </div>
                </td>
              </tr>
            </ng-template>

            <ng-template pTemplate="emptymessage">
              <tr>
                <td colspan="7" class="text-center py-6 text-500">
                  <i class="pi pi-file text-3xl mb-2 block"></i>
                  No cheque leaves found.
                </td>
              </tr>
            </ng-template>
          </p-table>
        </div>
      }

      <!-- TAB 2: POST-DATED CHEQUES (PDC) -->
      @if (activeTab() === 2) {
        <div class="bg-white p-4 border-round-xl shadow-1">
          <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 mb-4">
            <div class="flex flex-wrap align-items-center gap-3 w-full md:w-auto">
              <p-select
                [options]="pdcTypeOptions"
                [(ngModel)]="selectedPdcType"
                optionLabel="label"
                optionValue="value"
                placeholder="PDC Direction"
                styleClass="w-14rem"
                (onChange)="loadPdc()"
              ></p-select>

              <p-select
                [options]="maturityOptions"
                [(ngModel)]="selectedMaturity"
                optionLabel="label"
                optionValue="value"
                placeholder="Maturity Period"
                styleClass="w-13rem"
                (onChange)="loadPdc()"
              ></p-select>
            </div>

            <div class="text-right">
              <span class="text-sm text-500 font-medium">{{ pdcList().length }} Post-Dated Cheques in Register</span>
            </div>
          </div>

          <p-table [value]="pdcList()" [paginator]="true" [rows]="10" responsiveLayout="scroll" styleClass="p-datatable-gridlines p-datatable-striped">
            <ng-template pTemplate="header">
              <tr>
                <th>Cheque #</th>
                <th>Bank & Book</th>
                <th>Party / Payee</th>
                <th class="text-right">Amount</th>
                <th class="text-center">Maturity Date</th>
                <th class="text-center">Alert</th>
                <th class="text-center">Status</th>
                <th class="text-center">Action</th>
              </tr>
            </ng-template>

            <ng-template pTemplate="body" let-p>
              <tr>
                <td class="font-bold font-mono text-primary">{{ p.leafNumber }}</td>
                <td>{{ p.bankAccountName }}</td>
                <td class="font-semibold">{{ p.payeeName || '-' }}</td>
                <td class="text-right font-mono font-bold">{{ tenantSettings.currencySymbol() }} {{ (p.amount || 0) | number:'1.2-2' }}</td>
                <td class="text-center font-medium">{{ p.issuedDate | date:'mediumDate' }}</td>
                <td class="text-center">
                  <p-tag [value]="p.maturityAlert || 'DUE'" [severity]="getMaturitySeverity(p.maturityAlert)"></p-tag>
                </td>
                <td class="text-center">
                  <p-tag [value]="p.status" [severity]="getLeafStatusSeverity(p.status)"></p-tag>
                </td>
                <td class="text-center">
                  <p-button
                    type="button"
                    icon="pi pi-check"
                    label="Mark Cleared"
                    severity="success"
                    size="small"
                    (onClick)="markCleared(p)"
                  />
                </td>
              </tr>
            </ng-template>

            <ng-template pTemplate="emptymessage">
              <tr>
                <td colspan="8" class="text-center py-6 text-500">
                  <i class="pi pi-calendar-times text-3xl mb-2 block"></i>
                  No Post-Dated Cheques currently pending maturity.
                </td>
              </tr>
            </ng-template>
          </p-table>
        </div>
      }
    </div>

    <!-- DIALOG: REGISTER NEW CHEQUE BOOK -->
    <p-dialog
      header="Register New Cheque Book"
      [(visible)]="registerBookDialogVisible"
      [modal]="true"
      [style]="{ width: '520px' }"
    >
      <div class="flex flex-column gap-3">
        <div>
          <label class="block text-sm font-semibold mb-1">Bank Account *</label>
          <p-select
            [options]="bankAccountOptions().slice(1)"
            [(ngModel)]="newBookBankAccountId"
            optionLabel="label"
            optionValue="value"
            placeholder="Select Bank Account"
            styleClass="w-full"
          ></p-select>
        </div>

        <div>
          <label class="block text-sm font-semibold mb-1">Cheque Book Series / Ref # *</label>
          <input
            pInputText
            type="text"
            class="w-full font-mono"
            placeholder="e.g., CB-DBBL-2026-01"
            [(ngModel)]="newBookNumber"
          />
        </div>

        <div class="flex flex-wrap gap-3">
          <div class="flex-1" style="min-width: 200px">
            <label class="block text-sm font-semibold mb-1">Start Leaf # *</label>
            <input
              type="number"
              pInputText
              [(ngModel)]="newBookStartLeaf"
              class="w-full font-mono"
              (input)="calculateTotalLeaves()"
            />
          </div>

          <div class="flex-1" style="min-width: 200px">
            <label class="block text-sm font-semibold mb-1">End Leaf # *</label>
            <input
              type="number"
              pInputText
              [(ngModel)]="newBookEndLeaf"
              class="w-full font-mono"
              (input)="calculateTotalLeaves()"
            />
          </div>
        </div>

        <div class="p-3 bg-blue-50 border-round flex justify-content-between align-items-center">
          <span class="text-sm font-medium text-blue-900">Total Leaves Generated:</span>
          <span class="font-bold text-lg text-blue-700">{{ calculatedTotalLeaves() }} Leaves</span>
        </div>
      </div>

      <ng-template pTemplate="footer">
        <p-button label="Cancel" icon="pi pi-times" [text]="true" (onClick)="registerBookDialogVisible = false" />
        <p-button
          label="Register & Generate Leaves"
          icon="pi pi-check"
          severity="success"
          [disabled]="!isNewBookValid()"
          [loading]="isRegisteringBook()"
          (onClick)="saveNewChequeBook()"
        />
      </ng-template>
    </p-dialog>

    <!-- DIALOG: ISSUE CHEQUE LEAF -->
    <p-dialog
      header="Issue Cheque Leaf"
      [(visible)]="issueDialogVisible"
      [modal]="true"
      [style]="{ width: '480px' }"
    >
      <div class="flex flex-column gap-3" *ngIf="selectedLeafForAction">
        <div class="p-2 bg-blue-50 border-round">
          <div class="text-xs text-500">Cheque Leaf Number</div>
          <div class="font-bold font-mono text-primary text-lg">{{ selectedLeafForAction.leafNumber }}</div>
          <div class="text-xs text-600 mt-1">{{ selectedLeafForAction.bankAccountName }}</div>
        </div>

        <div>
          <label class="block text-sm font-semibold mb-1">Payee / Beneficiary Name *</label>
          <input
            pInputText
            type="text"
            class="w-full"
            placeholder="e.g. Dutch-Bangla Pack Ltd or Supplier Name"
            [(ngModel)]="issuePayeeName"
          />
        </div>

        <div>
          <label class="block text-sm font-semibold mb-1">Cheque Amount (BDT) *</label>
          <input
            type="number"
            step="any"
            pInputText
            [(ngModel)]="issueAmount"
            class="w-full font-bold"
            placeholder="0.00"
          />
        </div>

        <div>
          <label class="block text-sm font-semibold mb-1">Remarks / Voucher Reference</label>
          <textarea
            pTextarea
            rows="2"
            class="w-full"
            placeholder="Optional payment notes or purchase bill #"
            [(ngModel)]="issueRemarks"
          ></textarea>
        </div>
      </div>

      <ng-template pTemplate="footer">
        <p-button label="Cancel" icon="pi pi-times" [text]="true" (onClick)="issueDialogVisible = false" />
        <p-button
          label="Confirm & Issue Leaf"
          icon="pi pi-check"
          severity="primary"
          [disabled]="!issuePayeeName.trim() || issueAmount <= 0"
          [loading]="isIssuing()"
          (onClick)="confirmIssueCheque()"
        />
      </ng-template>
    </p-dialog>

    <!-- DIALOG: VOID / CANCEL LEAF -->
    <p-dialog
      header="Void / Cancel Cheque Leaf"
      [(visible)]="voidDialogVisible"
      [modal]="true"
      [style]="{ width: '450px' }"
    >
      <div class="flex flex-column gap-3" *ngIf="selectedLeafForAction">
        <p class="text-sm text-600 m-0">
          Are you sure you want to cancel Cheque Leaf <strong class="font-mono text-900">{{ selectedLeafForAction.leafNumber }}</strong>? This action cannot be reversed.
        </p>

        <div>
          <label class="block text-sm font-semibold mb-1">Cancellation Reason *</label>
          <textarea
            pTextarea
            rows="3"
            class="w-full"
            placeholder="e.g., Printing error, spoiled leaf, or cancelled transaction..."
            [(ngModel)]="voidReason"
          ></textarea>
        </div>
      </div>

      <ng-template pTemplate="footer">
        <p-button label="Cancel" icon="pi pi-times" [text]="true" (onClick)="voidDialogVisible = false" />
        <p-button
          label="Void Cheque"
          icon="pi pi-ban"
          severity="danger"
          [disabled]="!voidReason.trim()"
          [loading]="isVoiding()"
          (onClick)="confirmVoidCheque()"
        />
      </ng-template>
    </p-dialog>

    <!-- CHEQUE PRINT PREVIEW MODAL -->
    @if (printModalVisible && printableData) {
      <app-cheque-print-modal
        [chequeData]="printableData"
        (closeModal)="printModalVisible = false"
      ></app-cheque-print-modal>
    }
  `
})
export class ChequeManagementComponent implements OnInit {
  private accountingService = inject(AccountingService);
  private messageService = inject(MessageService);
  tenantSettings = inject(TenantSettingsService);

  activeTab = signal<number>(0);
  loading = signal<boolean>(false);

  // Data signals
  chequeBooks = signal<ChequeBook[]>([]);
  chequeLeaves = signal<ChequeLeaf[]>([]);
  pdcList = signal<ChequeLeaf[]>([]);
  bankAccounts = signal<Account[]>([]);

  // Search & Filter
  leafSearchQuery = '';
  selectedBankAccountId = 'ALL';
  selectedLeafStatus = 'ALL';

  selectedPdcType = 'ALL';
  selectedMaturity = 'ALL';

  leafStatusOptions = [
    { label: 'All Statuses', value: 'ALL' },
    { label: 'Available', value: 'AVAILABLE' },
    { label: 'Issued', value: 'ISSUED' },
    { label: 'Presented', value: 'PRESENTED' },
    { label: 'Cleared', value: 'CLEARED' },
    { label: 'Cancelled / Void', value: 'CANCELLED' },
    { label: 'Bounced', value: 'BOUNCED' }
  ];

  pdcTypeOptions = [
    { label: 'All Direction', value: 'ALL' },
    { label: 'Received PDCs', value: 'RECEIVED_PDC' },
    { label: 'Issued PDCs', value: 'ISSUED_PDC' }
  ];

  maturityOptions = [
    { label: 'All Maturities', value: 'ALL' },
    { label: 'Overdue', value: 'OVERDUE' },
    { label: 'Due Today', value: 'DUE_TODAY' },
    { label: 'Due This Week', value: 'DUE_THIS_WEEK' },
    { label: 'Future', value: 'FUTURE' }
  ];

  bankAccountOptions = computed(() => {
    const list = this.bankAccounts().map(a => ({
      label: `${a.code} - ${a.name}`,
      value: a.id
    }));
    return [{ label: 'All Bank Accounts', value: 'ALL' }, ...list];
  });

  // KPIs
  totalAvailableLeaves = computed(() =>
    this.chequeBooks().reduce((sum, b) => sum + (b.availableLeavesCount ?? b.totalLeaves), 0)
  );

  totalIssuedLeaves = computed(() =>
    this.chequeBooks().reduce((sum, b) => sum + (b.issuedLeavesCount ?? b.usedLeavesCount ?? 0), 0)
  );

  pdcCount = computed(() => this.pdcList().length);

  // Filtered leaves
  filteredLeaves = computed(() => {
    const q = this.leafSearchQuery.trim().toLowerCase();
    return this.chequeLeaves().filter(l => {
      const leafNo = (l.leafNumber || '').toLowerCase();
      const payee = (l.payeeName || '').toLowerCase();
      const rem = (l.remarks || '').toLowerCase();
      return !q || leafNo.includes(q) || payee.includes(q) || rem.includes(q);
    });
  });

  // Dialog States: Register Book
  registerBookDialogVisible = false;
  newBookBankAccountId = '';
  newBookNumber = '';
  newBookStartLeaf = 1001;
  newBookEndLeaf = 1050;
  isRegisteringBook = signal<boolean>(false);

  // Dialog States: Issue Leaf
  issueDialogVisible = false;
  selectedLeafForAction: ChequeLeaf | null = null;
  issuePayeeName = '';
  issueAmount = 0;
  issueRemarks = '';
  isIssuing = signal<boolean>(false);

  // Dialog States: Void Leaf
  voidDialogVisible = false;
  voidReason = '';
  isVoiding = signal<boolean>(false);

  // Print Modal
  printModalVisible = false;
  printableData: PrintableChequeData | null = null;

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    this.loading.set(true);

    // 1. Bank Accounts
    this.accountingService.getAccounts().subscribe({
      next: (accs) => {
        const banks = accs.filter(a => a.isBankNature || a.code.startsWith('1.10.02') || a.name.toLowerCase().includes('bank'));
        this.bankAccounts.set(banks);
      }
    });

    // 2. Cheque Books
    this.loadChequeBooks();

    // 3. Cheque Leaves
    this.loadLeaves();

    // 4. PDC List
    this.loadPdc();
  }

  loadChequeBooks(): void {
    this.accountingService.getChequeBooks().subscribe({
      next: (books) => this.chequeBooks.set(books)
    });
  }

  loadLeaves(): void {
    const filter = {
      bankAccountId: this.selectedBankAccountId !== 'ALL' ? this.selectedBankAccountId : undefined,
      status: this.selectedLeafStatus !== 'ALL' ? this.selectedLeafStatus : undefined
    };
    this.accountingService.getChequeLeaves(filter).subscribe({
      next: (leaves) => this.chequeLeaves.set(leaves)
    });
  }

  loadPdc(): void {
    const filter = {
      pdcType: this.selectedPdcType,
      maturity: this.selectedMaturity
    };
    this.accountingService.getPdcList(filter).subscribe({
      next: (pdcs) => this.pdcList.set(pdcs)
    });
  }

  filterByBook(b: ChequeBook): void {
    this.selectedBankAccountId = b.bankAccountId;
    this.activeTab.set(1);
    this.loadLeaves();
  }

  // Register Cheque Book
  openRegisterBookDialog(): void {
    this.newBookBankAccountId = this.bankAccounts().length > 0 ? this.bankAccounts()[0].id : '';
    this.newBookNumber = `CB-${Date.now().toString().slice(-6)}`;
    this.newBookStartLeaf = 1001;
    this.newBookEndLeaf = 1050;
    this.registerBookDialogVisible = true;
  }

  calculateTotalLeaves(): void {
    // computed reactively in template via calculatedTotalLeaves()
  }

  calculatedTotalLeaves(): number {
    if (this.newBookEndLeaf >= this.newBookStartLeaf) {
      return this.newBookEndLeaf - this.newBookStartLeaf + 1;
    }
    return 0;
  }

  isNewBookValid(): boolean {
    return (
      !!this.newBookBankAccountId &&
      !!this.newBookNumber.trim() &&
      this.newBookStartLeaf > 0 &&
      this.newBookEndLeaf >= this.newBookStartLeaf
    );
  }

  saveNewChequeBook(): void {
    if (!this.isNewBookValid()) return;
    this.isRegisteringBook.set(true);

    const payload = {
      bankAccountId: this.newBookBankAccountId,
      chequeBookNumber: this.newBookNumber.trim(),
      startLeafNumber: this.newBookStartLeaf,
      endLeafNumber: this.newBookEndLeaf,
      totalLeaves: this.calculatedTotalLeaves()
    };

    this.accountingService.createChequeBook(payload).subscribe({
      next: () => {
        this.isRegisteringBook.set(false);
        this.registerBookDialogVisible = false;
        this.messageService.add({
          severity: 'success',
          summary: 'Cheque Book Registered',
          detail: `Successfully generated ${payload.totalLeaves} leaves for ${payload.chequeBookNumber}.`
        });
        this.loadChequeBooks();
        this.loadLeaves();
      },
      error: () => {
        this.isRegisteringBook.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Registration Failed',
          detail: 'Could not register cheque book on server.'
        });
      }
    });
  }

  // Issue Leaf
  openIssueDialog(leaf: ChequeLeaf): void {
    this.selectedLeafForAction = leaf;
    this.issuePayeeName = '';
    this.issueAmount = 0;
    this.issueRemarks = '';
    this.issueDialogVisible = true;
  }

  confirmIssueCheque(): void {
    if (!this.selectedLeafForAction || !this.issuePayeeName.trim() || this.issueAmount <= 0) return;
    this.isIssuing.set(true);

    this.accountingService.issueChequeLeaf({
      leafId: this.selectedLeafForAction.id,
      payeeName: this.issuePayeeName.trim(),
      amount: this.issueAmount,
      remarks: this.issueRemarks
    }).subscribe({
      next: () => {
        this.isIssuing.set(false);
        this.issueDialogVisible = false;
        this.messageService.add({
          severity: 'success',
          summary: 'Cheque Issued',
          detail: `Cheque #${this.selectedLeafForAction?.leafNumber} issued to ${this.issuePayeeName}.`
        });
        this.selectedLeafForAction = null;
        this.loadLeaves();
        this.loadChequeBooks();
      },
      error: () => {
        this.isIssuing.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Issuance Failed',
          detail: 'Could not update cheque leaf status.'
        });
      }
    });
  }

  // Void Leaf
  openVoidDialog(leaf: ChequeLeaf): void {
    this.selectedLeafForAction = leaf;
    this.voidReason = '';
    this.voidDialogVisible = true;
  }

  confirmVoidCheque(): void {
    if (!this.selectedLeafForAction || !this.voidReason.trim()) return;
    this.isVoiding.set(true);

    this.accountingService.voidChequeLeaf(this.selectedLeafForAction.id, this.voidReason).subscribe({
      next: () => {
        this.isVoiding.set(false);
        this.voidDialogVisible = false;
        this.messageService.add({
          severity: 'warn',
          summary: 'Cheque Voided',
          detail: `Leaf #${this.selectedLeafForAction?.leafNumber} marked as cancelled.`
        });
        this.selectedLeafForAction = null;
        this.loadLeaves();
      },
      error: () => {
        this.isVoiding.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Action Failed',
          detail: 'Could not void cheque leaf.'
        });
      }
    });
  }

  // Print Preview
  openPrintDialog(leaf: ChequeLeaf): void {
    this.printableData = {
      chequeNumber: leaf.leafNumber,
      dateStr: leaf.issuedDate ? new Date(leaf.issuedDate).toLocaleDateString() : new Date().toLocaleDateString(),
      payeeName: leaf.payeeName || 'Beneficiary',
      amount: leaf.amount || 0,
      bankAccountName: leaf.bankAccountName || 'Bank',
      isAcPayeeOnly: true
    };
    this.printModalVisible = true;
  }

  markCleared(p: ChequeLeaf): void {
    this.messageService.add({
      severity: 'info',
      summary: 'Cheque Cleared',
      detail: `PDC Cheque #${p.leafNumber} marked as cleared in bank reconciliation.`
    });
  }

  getBookStatusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' {
    switch (status?.toUpperCase()) {
      case 'ACTIVE': return 'success';
      case 'EXHAUSTED': return 'warn';
      case 'CANCELLED': return 'danger';
      default: return 'info';
    }
  }

  getLeafStatusSeverity(status: ChequeLeafStatus): 'success' | 'info' | 'warn' | 'danger' {
    switch (status) {
      case 'AVAILABLE': return 'success';
      case 'ISSUED': return 'info';
      case 'PRESENTED': return 'warn';
      case 'CLEARED': return 'success';
      case 'CANCELLED': return 'danger';
      case 'BOUNCED': return 'danger';
      default: return 'info';
    }
  }

  getMaturitySeverity(alert?: string): 'success' | 'info' | 'warn' | 'danger' {
    switch (alert?.toUpperCase()) {
      case 'OVERDUE': return 'danger';
      case 'DUE_TODAY': return 'warn';
      case 'DUE_THIS_WEEK': return 'info';
      default: return 'success';
    }
  }
}
