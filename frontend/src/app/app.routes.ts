import { Routes } from '@angular/router';
import { MainLayoutComponent } from './layout/main-layout/main-layout.component';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { moduleGuard } from './core/guards/module.guard';
import { flowGuard } from './core/guards/flow.guard';
import { accessGuard } from './core/guards/access.guard';

export const routes: Routes = [
  {
    path: 'auth/login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then(m => m.LoginComponent)
  },
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    canActivateChild: [moduleGuard, accessGuard],
    children: [
      {
        path: '',
        redirectTo: 'dashboard',
        pathMatch: 'full'
      },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then(m => m.DashboardComponent)
      },
      {
        path: 'invoices',
        loadComponent: () =>
          import('./features/invoicing/invoices-list/invoices-list.component').then(
            m => m.InvoicesListComponent
          )
      },
      {
        path: 'purchases',
        loadComponent: () =>
          import('./features/purchases/received-bills/received-bills.component').then(
            m => m.ReceivedBillsComponent
          )
      },
      {
        path: 'purchases/quotations',
        canActivate: [flowGuard],
        data: { minFlow: 'COMPLEX' },
        loadComponent: () =>
          import('./features/procurement/quotations/quotations.component').then(
            m => m.QuotationsComponent
          )
      },
      {
        path: 'purchases/purchase-orders',
        canActivate: [flowGuard],
        data: { minFlow: 'COMPLEX' },
        loadComponent: () =>
          import('./features/procurement/purchase-orders/purchase-orders.component').then(
            m => m.PurchaseOrdersComponent
          )
      },
      {
        path: 'purchases/goods-received',
        canActivate: [flowGuard],
        data: { minFlow: 'COMPLEX' },
        loadComponent: () =>
          import('./features/procurement/goods-received/goods-received.component').then(
            m => m.GoodsReceivedComponent
          )
      },
      {
        path: 'purchases/comparative-statement',
        canActivate: [flowGuard],
        data: { minFlow: 'COMPLEX' },
        loadComponent: () =>
          import('./features/procurement/comparative-statement/comparative-statement.component').then(
            m => m.ComparativeStatementComponent
          )
      },
      {
        path: 'purchases/quality-check',
        canActivate: [flowGuard],
        data: { minFlow: 'COMPLEX' },
        loadComponent: () =>
          import('./features/procurement/quality-check/quality-check.component').then(
            m => m.QualityCheckComponent
          )
      },
      {
        path: 'clients',
        loadComponent: () =>
          import('./features/clients/clients.component').then(m => m.ClientsComponent)
      },
      {
        path: 'suppliers',
        loadComponent: () =>
          import('./features/suppliers/suppliers.component').then(m => m.SuppliersComponent)
      },
      {
        path: 'suppliers/detail/:id',
        loadComponent: () =>
          import('./features/suppliers/supplier-detail/supplier-detail.component').then(
            m => m.SupplierDetailComponent
          )
      },
      {
        path: 'suppliers/returns',
        loadComponent: () =>
          import('./features/suppliers/supplier-returns/supplier-returns.component').then(
            m => m.SupplierReturnsComponent
          )
      },
      {
        path: 'cash-book',
        loadComponent: () =>
          import('./features/cash-book/cash-book.component').then(m => m.CashBookComponent)
      },
      {
        path: 'cash-book/create',
        loadComponent: () =>
          import('./features/cash-book/cash-book-form.component').then(m => m.CashBookFormComponent)
      },
      {
        path: 'inventory',
        loadComponent: () =>
          import('./features/inventory/products-list/products-list.component').then(
            m => m.ProductsListComponent
          )
      },
      {
        path: 'inventory/transfer',
        loadComponent: () =>
          import('./features/inventory/transfers/inventory-transfers.component').then(
            m => m.InventoryTransfersComponent
          )
      },
      {
        path: 'inventory/transfer/create',
        loadComponent: () =>
          import('./features/inventory/transfers/create-inventory-transfer.component').then(
            m => m.CreateInventoryTransferComponent
          )
      },
      {
        path: 'inventory/categories',
        loadComponent: () =>
          import('./features/inventory/categories/categories.component').then(
            m => m.CategoriesComponent
          )
      },
      {
        path: 'categories',
        redirectTo: 'inventory/categories',
        pathMatch: 'full'
      },
      {
        path: 'inventory/sub-categories',
        loadComponent: () =>
          import('./features/inventory/categories/categories.component').then(
            m => m.CategoriesComponent
          ),
        data: { activeTab: 'subcategories' }
      },
      {
        path: 'sub-categories',
        redirectTo: 'inventory/sub-categories',
        pathMatch: 'full'
      },
      {
        path: 'inventory/stock-management',
        loadComponent: () =>
          import('./features/inventory/stock-management/stock-management.component').then(
            m => m.StockManagementComponent
          )
      },
      {
        path: 'inventory/print-labels',
        loadComponent: () =>
          import('./features/inventory/print-labels/print-labels.component').then(
            m => m.PrintLabelsComponent
          )
      },
      {
        path: 'inventory/opening-stock',
        loadComponent: () =>
          import('./features/inventory/opening-stock/opening-stock.component').then(
            m => m.OpeningStockComponent
          )
      },
      {
        path: 'inventory/stock-report',
        loadComponent: () =>
          import('./features/inventory/stock-report/stock-report.component').then(
            m => m.StockReportComponent
          )
      },
      {
        path: 'print-labels',
        redirectTo: 'inventory/print-labels',
        pathMatch: 'full'
      },
      {
        path: 'products',
        redirectTo: 'inventory',
        pathMatch: 'full'
      },
      {
        path: 'analytics',
        redirectTo: 'pos/dashboard',
        pathMatch: 'full'
      },
      {
        path: 'pos',
        redirectTo: 'pos/dashboard',
        pathMatch: 'full'
      },
      {
        path: 'pos/dashboard',
        loadComponent: () =>
          import('./features/pos/pos-dashboard/pos-dashboard.component').then(m => m.PosDashboardComponent)
      },
      {
        path: 'pos/terminal',
        loadComponent: () =>
          import('./features/pos/pos-terminal/pos-terminal.component').then(m => m.PosTerminalComponent)
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/tenant-settings.component').then(m => m.TenantSettingsComponent)
      },
      {
        path: 'settings/:panel',
        loadComponent: () =>
          import('./features/settings/tenant-settings.component').then(m => m.TenantSettingsComponent)
      },
      {
        path: 'accounting',
        redirectTo: 'accounting/coa',
        pathMatch: 'full'
      },
      {
        path: 'accounting/coa',
        loadComponent: () =>
          import('./features/accounting/chart-of-accounts/chart-of-accounts.component').then(
            m => m.ChartOfAccountsComponent
          )
      },
      {
        path: 'accounting/vouchers',
        loadComponent: () =>
          import('./features/accounting/vouchers/vouchers.component').then(
            m => m.VouchersComponent
          )
      },
      {
        path: 'accounting/journal-entries',
        loadComponent: () =>
          import('./features/accounting/journal-entries/journal-entries.component').then(
            m => m.JournalEntriesComponent
          )
      },
      {
        path: 'accounting/settings',
        loadComponent: () =>
          import('./features/accounting/accounting-settings/accounting-settings.component').then(
            m => m.AccountingSettingsComponent
          )
      },
      {
        path: 'hr',
        redirectTo: 'hr/dashboard',
        pathMatch: 'full'
      },
      {
        path: 'hr/dashboard',
        loadComponent: () =>
          import('./features/hr/hr-dashboard/hr-dashboard.component').then(m => m.HrDashboardComponent)
      },
      {
        path: 'hr/employees/new',
        loadComponent: () =>
          import('./features/hr/employees/employee-form.component').then(m => m.EmployeeFormComponent)
      },
      {
        path: 'hr/employees/:id/edit',
        loadComponent: () =>
          import('./features/hr/employees/employee-form.component').then(m => m.EmployeeFormComponent)
      },
      {
        path: 'hr/employees/:id',
        loadComponent: () =>
          import('./features/hr/employees/employee-detail.component').then(m => m.EmployeeDetailComponent)
      },
      {
        path: 'hr/organogram',
        loadComponent: () =>
          import('./features/hr/organogram/organogram.component').then(m => m.OrganogramComponent)
      },
      {
        path: 'hr/employees',
        loadComponent: () =>
          import('./features/hr/employees/employees-list.component').then(m => m.EmployeesListComponent)
      },
      {
        path: 'hr/attendance',
        loadComponent: () =>
          import('./features/hr/attendance/attendance.component').then(m => m.AttendanceComponent)
      },
      {
        path: 'hr/payroll',
        loadComponent: () =>
          import('./features/hr/payroll/payroll.component').then(m => m.PayrollComponent)
      },
      {
        path: 'hr/payroll-policy',
        loadComponent: () =>
          import('./features/hr/payroll-policy/payroll-policy.component').then(m => m.PayrollPolicyComponent)
      },
      {
        path: 'hr/eosb',
        loadComponent: () =>
          import('./features/hr/eosb/hr-eosb.component').then(m => m.HrEosbComponent)
      },
      ...(['statement', 'payslip'] as const).map(view => ({
        path: `hr/salary-${view}`,
        data: { view },
        loadComponent: () => import('./features/hr/salary-statement/salary-statement.component').then(m => m.SalaryStatementComponent)
      })),
      ...(['policy', 'employees', 'generate', 'statements', 'payslip'] as const).map(view => ({
        path: `hr/bonus/${view}`,
        data: { view },
        loadComponent: () => import('./features/hr/bonus/hr-bonus.component').then(m => m.HrBonusComponent)
      })),
      {
        path: 'help',
        loadComponent: () => import('./features/help/help-center.component').then(m => m.HelpCenterComponent)
      },
      {
        path: 'help/:topic',
        loadComponent: () => import('./features/help/help-center.component').then(m => m.HelpCenterComponent)
      },
      {
        path: 'my',
        loadComponent: () =>
          import('./features/ess/ess-portal.component').then(m => m.EssPortalComponent)
      },
      {
        path: 'hr/leaves',
        loadComponent: () =>
          import('./features/hr/leave/leave.component').then(m => m.LeaveComponent)
      },
      {
        path: 'hr/overtime',
        loadComponent: () =>
          import('./features/hr/overtime/overtime.component').then(m => m.OvertimeComponent)
      },
      {
        path: 'hr/loans',
        loadComponent: () =>
          import('./features/hr/loans/loans.component').then(m => m.LoansComponent)
      },
      {
        path: 'customers',
        redirectTo: 'clients',
        pathMatch: 'full'
      },
      // ── Staff Benefit Management (lazy) ───────────────────────────────────
      {
        path: 'benefits',
        loadChildren: () => import('./features/benefits/benefits.routes').then(m => m.BENEFITS_ROUTES)
      },
      // ── Accounting Module Routes ──────────────────────────────────────────
      {
        path: 'reports',
        loadComponent: () =>
          import('./features/reports/reports.component').then(m => m.ReportsComponent)
      },
      {
        path: 'accounting/dashboard',
        loadComponent: () =>
          import('./features/accounting/accounting-dashboard/accounting-dashboard.component').then(
            m => m.AccountingDashboardComponent
          )
      },
      {
        path: 'accounting/coa',
        loadComponent: () =>
          import('./features/accounting/chart-of-accounts/chart-of-accounts.component').then(
            m => m.ChartOfAccountsComponent
          )
      },
      {
        path: 'accounting/vouchers',
        loadComponent: () =>
          import('./features/accounting/vouchers/vouchers.component').then(
            m => m.VouchersComponent
          )
      },
      {
        path: 'accounting/voucher-approval',
        loadComponent: () =>
          import('./features/accounting/voucher-approval/voucher-approval.component').then(
            m => m.VoucherApprovalComponent
          )
      },
      {
        path: 'accounting/ledger',
        loadComponent: () =>
          import('./features/accounting/accounting-dashboard/accounting-dashboard.component').then(
            m => m.AccountingDashboardComponent
          )
      },
      {
        path: 'accounting/cheques',
        loadComponent: () =>
          import('./features/accounting/cheque-management/cheque-management.component').then(
            m => m.ChequeManagementComponent
          )
      },
      {
        path: 'accounting/journal-entries',
        loadComponent: () =>
          import('./features/accounting/journal-entries/journal-entries.component').then(
            m => m.JournalEntriesComponent
          )
      },
      {
        path: 'accounting/settings',
        loadComponent: () =>
          import('./features/accounting/accounting-settings/accounting-settings.component').then(
            m => m.AccountingSettingsComponent
          )
      },
      {
        path: 'accounting/mappings',
        loadComponent: () =>
          import('./features/accounting/account-mapping/account-mapping.component').then(
            m => m.AccountMappingComponent
          )
      },
      {
        path: 'payments',
        loadComponent: () => import('./features/payments/payment-history.component').then(m => m.PaymentHistoryComponent)
      },
      {
        path: 'inventory/units',
        loadComponent: () => import('./features/inventory/units/units.component').then(m => m.UnitsComponent)
      },
      {
        path: 'inventory/report',
        loadComponent: () => import('./features/inventory/inventory-report/inventory-report.component').then(m => m.InventoryReportComponent)
      },
      {
        path: 'inventory/variable-products',
        loadComponent: () => import('./features/inventory/variable-products/variable-products.component').then(m => m.VariableProductsComponent)
      },
      {
        path: '**',
        redirectTo: 'dashboard'
      }
    ]
  },
  {
    path: '**',
    redirectTo: 'dashboard'
  }
];
