import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';

import { AccountingService } from '../../../core/services/accounting.service';
import { Account, JournalEntry, LedgerBalance, AccountType } from '../../../core/models/accounting.models';

@Component({
  selector: 'app-accounting-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    ButtonModule,
    TableModule,
    InputTextModule,
    SelectModule,
    TagModule,
    ToastModule
  ],
  providers: [MessageService],
  template: `
    <p-toast></p-toast>

    <div class="p-4 flex flex-column gap-4">
      <!-- Header -->
      <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 bg-white p-4 border-round-xl shadow-1">
        <div>
          <div class="flex align-items-center gap-2">
            <i class="pi pi-chart-line text-primary text-2xl"></i>
            <h1 class="text-2xl font-bold text-900 m-0">Accounting Dashboards & Financial Ledger</h1>
          </div>
          <p class="text-500 m-0 mt-1">Real-time financial position, executive KPIs, working capital and General Ledger trial balances.</p>
        </div>

        <div class="flex flex-wrap align-items-center gap-2">
          <!-- Tab Switch Buttons -->
          <p-button
            type="button"
            label="Executive Dashboard"
            icon="pi pi-th-large"
            [outlined]="activeTab() !== 0"
            severity="primary"
            (onClick)="activeTab.set(0)"
          />
          <p-button
            type="button"
            label="General Ledger & Balances"
            icon="pi pi-book"
            [outlined]="activeTab() !== 1"
            severity="primary"
            (onClick)="activeTab.set(1)"
          />
          <p-button
            type="button"
            icon="pi pi-refresh"
            [loading]="loading()"
            [outlined]="true"
            severity="secondary"
            (onClick)="loadData()"
            pTooltip="Refresh data"
          />
        </div>
      </div>

      <!-- TAB 0: EXECUTIVE DASHBOARD (CFO / DG) -->
      @if (activeTab() === 0) {
        <!-- Top Metrics Cards -->
        <div class="flex flex-wrap gap-3">
          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-blue-500 h-full">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">TOTAL ASSETS</span>
                <div class="w-2rem h-2rem border-round bg-blue-50 flex align-items-center justify-content-center">
                  <i class="pi pi-wallet text-blue-500"></i>
                </div>
              </div>
              <div class="text-900 font-bold text-2xl">{{ tenantSettings.currencySymbol() }} {{ totalAssets() | number:'1.2-2' }}</div>
              <span class="text-xs text-500 mt-2 block">All active current & fixed assets</span>
            </div>
          </div>

          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-orange-500 h-full">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">TOTAL LIABILITIES</span>
                <div class="w-2rem h-2rem border-round bg-orange-50 flex align-items-center justify-content-center">
                  <i class="pi pi-credit-card text-orange-500"></i>
                </div>
              </div>
              <div class="text-900 font-bold text-2xl">{{ tenantSettings.currencySymbol() }} {{ totalLiabilities() | number:'1.2-2' }}</div>
              <span class="text-xs text-500 mt-2 block">Trade payables, VAT & TDS due</span>
            </div>
          </div>

          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-teal-500 h-full">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">WORKING CAPITAL</span>
                <div class="w-2rem h-2rem border-round bg-teal-50 flex align-items-center justify-content-center">
                  <i class="pi pi-sliders-h text-teal-500"></i>
                </div>
              </div>
              <div class="text-900 font-bold text-2xl" [class.text-green-600]="netWorkingCapital() >= 0" [class.text-red-500]="netWorkingCapital() < 0">
                {{ tenantSettings.currencySymbol() }} {{ netWorkingCapital() | number:'1.2-2' }}
              </div>
              <span class="text-xs text-500 mt-2 block">Total Assets - Liabilities</span>
            </div>
          </div>

          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-indigo-500 h-full">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">CASH & BANK RESERVES</span>
                <div class="w-2rem h-2rem border-round bg-indigo-50 flex align-items-center justify-content-center">
                  <i class="pi pi-money-bill text-indigo-500"></i>
                </div>
              </div>
              <div class="text-900 font-bold text-2xl">{{ tenantSettings.currencySymbol() }} {{ cashReserves() | number:'1.2-2' }}</div>
              <span class="text-xs text-500 mt-2 block">Liquid cash floats & bank deposits</span>
            </div>
          </div>
        </div>

        <!-- Second Row: Revenue, Expense, Net Profit, Operating Margin -->
        <div class="flex flex-wrap gap-3">
          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-green-500">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">TOTAL REVENUE</span>
                <i class="pi pi-arrow-up-right text-green-500"></i>
              </div>
              <div class="text-900 font-bold text-2xl text-green-700">{{ tenantSettings.currencySymbol() }} {{ totalRevenue() | number:'1.2-2' }}</div>
              <span class="text-xs text-500 mt-1 block">Sales & operational income</span>
            </div>
          </div>

          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-red-500">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">TOTAL EXPENSES</span>
                <i class="pi pi-arrow-down-left text-red-500"></i>
              </div>
              <div class="text-900 font-bold text-2xl text-red-700">{{ tenantSettings.currencySymbol() }} {{ totalExpenses() | number:'1.2-2' }}</div>
              <span class="text-xs text-500 mt-1 block">COGS, administrative & tax overhead</span>
            </div>
          </div>

          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3" [class.border-green-600]="netProfit() >= 0" [class.border-red-600]="netProfit() < 0">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">NET PROFIT</span>
                <i class="pi pi-percentage" [class.text-green-600]="netProfit() >= 0" [class.text-red-600]="netProfit() < 0"></i>
              </div>
              <div class="font-bold text-2xl" [class.text-green-700]="netProfit() >= 0" [class.text-red-600]="netProfit() < 0">
                {{ tenantSettings.currencySymbol() }} {{ netProfit() | number:'1.2-2' }}
              </div>
              <span class="text-xs text-500 mt-1 block">Net earnings for current period</span>
            </div>
          </div>

          <div class="flex-1" style="min-width: 240px">
            <div class="bg-white p-3 border-round-xl shadow-1 border-left-3 border-purple-500">
              <div class="flex justify-content-between mb-2">
                <span class="text-500 font-medium text-sm">OPERATING MARGIN</span>
                <i class="pi pi-chart-pie text-purple-500"></i>
              </div>
              <div class="text-900 font-bold text-2xl">{{ operatingMargin() | number:'1.1-1' }}%</div>
              <span class="text-xs text-500 mt-1 block">Net Profit / Revenue ratio</span>
            </div>
          </div>
        </div>

        <!-- Recent Vouchers & Quick Status Overview -->
        <div class="flex flex-wrap gap-3">
          <div style="flex: 2 1 0%; min-width: 400px">
            <div class="bg-white p-4 border-round-xl shadow-1 h-full">
              <div class="flex justify-content-between align-items-center mb-3">
                <h3 class="text-lg font-bold text-900 m-0">Recent Vouchers & Entries</h3>
                <a routerLink="/accounting/vouchers" class="text-primary text-sm font-semibold hover:underline">View All Vouchers</a>
              </div>
              <p-table [value]="recentVouchers()" [rows]="5" responsiveLayout="scroll" styleClass="p-datatable-sm">
                <ng-template pTemplate="header">
                  <tr>
                    <th>Voucher #</th>
                    <th>Type</th>
                    <th>Date</th>
                    <th>Narration</th>
                    <th class="text-right">Amount</th>
                    <th class="text-center">Status</th>
                  </tr>
                </ng-template>
                <ng-template pTemplate="body" let-v>
                  <tr>
                    <td class="font-bold text-primary">{{ v.voucherNumber || v.entryNumber }}</td>
                    <td><p-tag [value]="v.voucherType || 'JV'" [severity]="getVoucherTypeSeverity(v.voucherType)"></p-tag></td>
                    <td>{{ v.voucherDate || v.entryDate | date:'mediumDate' }}</td>
                    <td class="text-500 text-sm max-w-15rem text-overflow-ellipsis overflow-hidden white-space-nowrap">{{ v.narration || v.description || '-' }}</td>
                    <td class="text-right font-semibold">{{ tenantSettings.currencySymbol() }} {{ v.totalAmount || getVoucherTotal(v) | number:'1.2-2' }}</td>
                    <td class="text-center"><p-tag [value]="v.status" [severity]="getStatusSeverity(v.status)"></p-tag></td>
                  </tr>
                </ng-template>
                <ng-template pTemplate="emptymessage">
                  <tr>
                    <td colspan="6" class="text-center py-4 text-500">No recent vouchers posted yet.</td>
                  </tr>
                </ng-template>
              </p-table>
            </div>
          </div>

          <div style="flex: 1 1 0%; min-width: 280px">
            <div class="bg-white p-4 border-round-xl shadow-1 h-full flex flex-column justify-content-between">
              <div>
                <h3 class="text-lg font-bold text-900 m-0 mb-3">Voucher Activity Summary</h3>
                <div class="flex flex-column gap-3">
                  <div class="flex justify-content-between align-items-center p-2 bg-blue-50 border-round">
                    <span class="text-sm font-medium text-blue-900">Pending Approval</span>
                    <span class="font-bold text-blue-700">{{ pendingApprovalCount() }}</span>
                  </div>
                  <div class="flex justify-content-between align-items-center p-2 bg-green-50 border-round">
                    <span class="text-sm font-medium text-green-900">Posted Vouchers</span>
                    <span class="font-bold text-green-700">{{ postedCount() }}</span>
                  </div>
                  <div class="flex justify-content-between align-items-center p-2 bg-orange-50 border-round">
                    <span class="text-sm font-medium text-orange-900">Draft Vouchers</span>
                    <span class="font-bold text-orange-700">{{ draftCount() }}</span>
                  </div>
                </div>
              </div>

              <div class="mt-4 pt-3 border-top-1 surface-border flex flex-column gap-2">
                <button
                  pButton
                  type="button"
                  class="w-full p-button-outlined"
                  routerLink="/accounting/voucher-approval"
                ><i class="pi pi-check-square mr-2"></i>Maker-Checker Approval Center</button>
                <button
                  pButton
                  type="button"
                  class="w-full p-button-outlined p-button-secondary"
                  routerLink="/accounting/cheques"
                ><i class="pi pi-file mr-2"></i>Cheque Management & PDC</button>
              </div>
            </div>
          </div>
        </div>
      }

      <!-- TAB 1: GENERAL LEDGER & TRIAL BALANCES -->
      @if (activeTab() === 1) {
        <div class="bg-white p-4 border-round-xl shadow-1">
          <!-- Filters & Search Bar -->
          <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 mb-4">
            <div class="flex flex-wrap align-items-center gap-3 w-full md:w-auto">
              <span class="p-input-icon-left w-full sm:w-20rem">
                <i class="pi pi-search"></i>
                <input
                  pInputText
                  type="text"
                  placeholder="Search account code or title..."
                  class="w-full"
                  [(ngModel)]="searchQuery"
                />
              </span>

              <p-select
                [options]="accountTypeOptions"
                [(ngModel)]="selectedAccountType"
                optionLabel="label"
                optionValue="value"
                placeholder="Account Type"
                styleClass="w-12rem"
              ></p-select>
            </div>

            <div class="text-right">
              <span class="text-sm text-500 font-medium">Showing {{ filteredLedger().length }} accounts</span>
            </div>
          </div>

          <!-- Ledger Table -->
          <p-table
            [value]="filteredLedger()"
            [paginator]="true"
            [rows]="15"
            [rowsPerPageOptions]="[15, 30, 50]"
            responsiveLayout="scroll"
            styleClass="p-datatable-gridlines p-datatable-striped"
          >
            <ng-template pTemplate="header">
              <tr>
                <th pSortableColumn="accountCode" style="width: 140px">Code</th>
                <th pSortableColumn="accountName">Account Name</th>
                <th pSortableColumn="accountType" style="width: 140px">Type</th>
                <th class="text-right" style="width: 160px">Opening Balance</th>
                <th pSortableColumn="totalDebit" class="text-right" style="width: 160px">Total Debit (Dr)</th>
                <th pSortableColumn="totalCredit" class="text-right" style="width: 160px">Total Credit (Cr)</th>
                <th pSortableColumn="balance" class="text-right" style="width: 180px">Net Balance</th>
              </tr>
            </ng-template>

            <ng-template pTemplate="body" let-row>
              <tr>
                <td class="font-mono font-bold text-primary">{{ row.accountCode }}</td>
                <td class="font-medium text-900">{{ row.accountName }}</td>
                <td>
                  <p-tag [value]="row.accountType" [severity]="getTypeSeverity(row.accountType)"></p-tag>
                </td>
                <td class="text-right font-mono">{{ tenantSettings.currencySymbol() }} {{ (row.openingBalance || 0) | number:'1.2-2' }}</td>
                <td class="text-right font-mono">{{ tenantSettings.currencySymbol() }} {{ row.totalDebit | number:'1.2-2' }}</td>
                <td class="text-right font-mono">{{ tenantSettings.currencySymbol() }} {{ row.totalCredit | number:'1.2-2' }}</td>
                <td class="text-right font-mono font-bold" [class.text-green-600]="row.balance >= 0" [class.text-red-600]="row.balance < 0">
                  {{ tenantSettings.currencySymbol() }} {{ row.balance | number:'1.2-2' }}
                </td>
              </tr>
            </ng-template>

            <ng-template pTemplate="footer">
              <tr class="bg-blue-50 font-bold">
                <td colspan="3" class="text-right">Trial Balance Totals:</td>
                <td class="text-right font-mono">{{ tenantSettings.currencySymbol() }} {{ totalLedgerOpening() | number:'1.2-2' }}</td>
                <td class="text-right font-mono">{{ tenantSettings.currencySymbol() }} {{ totalLedgerDebit() | number:'1.2-2' }}</td>
                <td class="text-right font-mono">{{ tenantSettings.currencySymbol() }} {{ totalLedgerCredit() | number:'1.2-2' }}</td>
                <td class="text-right font-mono" [class.text-green-700]="isLedgerBalanced()" [class.text-red-700]="!isLedgerBalanced()">
                  {{ isLedgerBalanced() ? 'Balanced (✓)' : 'Out of Balance' }}
                </td>
              </tr>
            </ng-template>

            <ng-template pTemplate="emptymessage">
              <tr>
                <td colspan="7" class="text-center py-6 text-500">
                  <i class="pi pi-folder-open text-3xl mb-2 block"></i>
                  No ledger balances found matching your filter criteria.
                </td>
              </tr>
            </ng-template>
          </p-table>
        </div>
      }
    </div>
  `
})
export class AccountingDashboardComponent implements OnInit {
  private accountingService = inject(AccountingService);
  private route = inject(ActivatedRoute);
  private messageService = inject(MessageService);
  tenantSettings = inject(TenantSettingsService);

  activeTab = signal<number>(0);
  loading = signal<boolean>(false);

  // Data signals
  ledgerBalances = signal<LedgerBalance[]>([]);
  allVouchers = signal<JournalEntry[]>([]);
  accounts = signal<Account[]>([]);

  // Search & Filter
  searchQuery = '';
  selectedAccountType = 'ALL';

  accountTypeOptions = [
    { label: 'All Account Types', value: 'ALL' },
    { label: 'Assets', value: 'ASSET' },
    { label: 'Liabilities', value: 'LIABILITY' },
    { label: 'Equity', value: 'EQUITY' },
    { label: 'Revenue', value: 'REVENUE' },
    { label: 'Expenses', value: 'EXPENSE' }
  ];

  // Computed KPIs
  totalAssets = computed(() =>
    this.ledgerBalances()
      .filter(b => b.accountType === 'ASSET')
      .reduce((sum, b) => sum + (b.balance > 0 ? b.balance : 0), 0)
  );

  totalLiabilities = computed(() =>
    this.ledgerBalances()
      .filter(b => b.accountType === 'LIABILITY')
      .reduce((sum, b) => sum + (b.balance > 0 ? b.balance : 0), 0)
  );

  netWorkingCapital = computed(() => this.totalAssets() - this.totalLiabilities());

  cashReserves = computed(() =>
    this.ledgerBalances()
      .filter(b => b.accountType === 'ASSET' && (b.accountCode.startsWith('1.10.01') || b.accountCode.startsWith('1.10.02') || b.accountName.toLowerCase().includes('cash') || b.accountName.toLowerCase().includes('bank')))
      .reduce((sum, b) => sum + (b.balance > 0 ? b.balance : 0), 0)
  );

  totalRevenue = computed(() =>
    this.ledgerBalances()
      .filter(b => b.accountType === 'REVENUE')
      .reduce((sum, b) => sum + (b.balance > 0 ? b.balance : 0), 0)
  );

  totalExpenses = computed(() =>
    this.ledgerBalances()
      .filter(b => b.accountType === 'EXPENSE')
      .reduce((sum, b) => sum + (b.balance > 0 ? b.balance : 0), 0)
  );

  netProfit = computed(() => this.totalRevenue() - this.totalExpenses());

  operatingMargin = computed(() => {
    const rev = this.totalRevenue();
    return rev > 0 ? (this.netProfit() / rev) * 100 : 0;
  });

  // Voucher counts
  pendingApprovalCount = computed(() =>
    this.allVouchers().filter(v => ['DRAFT', 'SUBMITTED', 'CHECKED'].includes(v.status.toUpperCase())).length
  );

  postedCount = computed(() =>
    this.allVouchers().filter(v => v.status.toUpperCase() === 'POSTED').length
  );

  draftCount = computed(() =>
    this.allVouchers().filter(v => v.status.toUpperCase() === 'DRAFT').length
  );

  recentVouchers = computed(() => this.allVouchers().slice(0, 5));

  // Ledger Table Filters
  filteredLedger = computed(() => {
    const query = this.searchQuery.trim().toLowerCase();
    const type = this.selectedAccountType;

    return this.ledgerBalances().filter(b => {
      const matchesQuery = !query || b.accountCode.toLowerCase().includes(query) || b.accountName.toLowerCase().includes(query);
      const matchesType = type === 'ALL' || b.accountType === type;
      return matchesQuery && matchesType;
    });
  });

  totalLedgerDebit = computed(() =>
    this.filteredLedger().reduce((sum, b) => sum + (b.totalDebit || 0), 0)
  );

  totalLedgerCredit = computed(() =>
    this.filteredLedger().reduce((sum, b) => sum + (b.totalCredit || 0), 0)
  );

  totalLedgerOpening = computed(() =>
    this.filteredLedger().reduce((sum, b) => sum + (b.openingBalance || 0), 0)
  );

  isLedgerBalanced = computed(() =>
    Math.abs(this.totalLedgerDebit() - this.totalLedgerCredit()) < 0.01
  );

  ngOnInit(): void {
    // If route has tab query param or initial state
    const queryTab = this.route.snapshot.queryParamMap.get('tab');
    if (queryTab === 'ledger' || queryTab === '1') {
      this.activeTab.set(1);
    }

    this.loadData();
  }

  loadData(): void {
    this.loading.set(true);

    this.accountingService.getAccounts().subscribe({
      next: (accs) => this.accounts.set(accs),
      error: () => {}
    });

    this.accountingService.getLedgerBalances().subscribe({
      next: (ledger) => {
        this.ledgerBalances.set(ledger);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Ledger Load Error',
          detail: 'Failed to fetch ledger balances from server.'
        });
      }
    });

    this.accountingService.getJournalEntries().subscribe({
      next: (entries) => this.allVouchers.set(entries),
      error: () => {}
    });
  }

  getVoucherTotal(v: JournalEntry): number {
    if (v.totalAmount) return v.totalAmount;
    if (v.lines && v.lines.length > 0) {
      return v.lines.reduce((sum, l) => sum + (l.debit || 0), 0);
    }
    return 0;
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

  getTypeSeverity(type: AccountType): 'success' | 'info' | 'warn' | 'danger' {
    switch (type) {
      case 'ASSET': return 'info';
      case 'LIABILITY': return 'warn';
      case 'EQUITY': return 'info';
      case 'REVENUE': return 'success';
      case 'EXPENSE': return 'danger';
      default: return 'info';
    }
  }
}
