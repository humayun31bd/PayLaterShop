import { Routes } from '@angular/router';

export const BENEFITS_ROUTES: Routes = [
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'dashboard', loadComponent: () => import('./benefits-dashboard.component').then(m => m.BenefitsDashboardComponent), title: 'Staff Benefits' },
  { path: 'loans', loadComponent: () => import('./loans-list.component').then(m => m.LoansListComponent), title: 'Employee Loans' },
  { path: 'apply', loadComponent: () => import('./loan-apply.component').then(m => m.LoanApplyComponent), title: 'Apply for Loan' },
  { path: 'loans/:id', loadComponent: () => import('./loan-detail.component').then(m => m.LoanDetailComponent), title: 'Loan Detail' },
  { path: 'approvals', loadComponent: () => import('./loan-approvals.component').then(m => m.LoanApprovalsComponent), title: 'Loan Approvals' },
  { path: 'upload', loadComponent: () => import('./loan-upload.component').then(m => m.LoanUploadComponent), title: 'Loan Upload' },
  { path: 'policies', loadComponent: () => import('./loan-policies.component').then(m => m.LoanPoliciesComponent), title: 'Loan Policies' },
  { path: 'pf', loadComponent: () => import('./pf.component').then(m => m.PfComponent), title: 'Provident Fund' },
  { path: 'pf/members', loadComponent: () => import('./pf-members.component').then(m => m.PfMembersComponent), title: 'PF Members & Balances' },
  { path: 'pf/rules', loadComponent: () => import('./pf-rules.component').then(m => m.PfRulesComponent), title: 'PF Rules & Policy' },
  { path: 'pf/trustees', loadComponent: () => import('./pf-trustees.component').then(m => m.PfTrusteesComponent), title: 'PF Trustee Board' },
  { path: 'pf/profit', loadComponent: () => import('./pf-profit.component').then(m => m.PfProfitComponent), title: 'PF Profit' },
  { path: 'pf/statements', loadComponent: () => import('./pf-statements.component').then(m => m.PfStatementsComponent), title: 'PF Statements' },
  { path: 'gratuity/policy', loadComponent: () => import('./gratuity-policy.component').then(m => m.GratuityPolicyComponent), title: 'Gratuity Policy' },
  { path: 'gratuity/members', loadComponent: () => import('./gratuity-members.component').then(m => m.GratuityMembersComponent), title: 'Gratuity Members' },
  { path: 'gratuity/statements', loadComponent: () => import('./gratuity-statements.component').then(m => m.GratuityStatementsComponent), title: 'Gratuity Statements' },
  { path: 'gratuity/trustees', loadComponent: () => import('./pf-trustees.component').then(m => m.PfTrusteesComponent), data: { fund: 'GRATUITY' }, title: 'Gratuity Trustee Board' },
  { path: 'reports', loadComponent: () => import('./benefit-reports.component').then(m => m.BenefitReportsComponent), title: 'Benefit Reports' },
  { path: 'notifications', loadComponent: () => import('./benefit-notifications.component').then(m => m.BenefitNotificationsComponent), title: 'Benefit Notifications' },
];
