import { Component, OnInit, inject, signal, computed, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule, RouterLink, RouterLinkActive, NavigationEnd, Routes } from '@angular/router';
import { filter } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { AuthService } from '../../core/services/auth.service';
import { ModuleService } from '../../core/services/module.service';
import { SettingsHubService } from '../../core/services/settings-hub.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';
import { AccessService } from '../../core/services/access.service';
import { AppThemeService } from '../../core/services/app-theme.service';

export interface SidebarItem {
  label: string;
  labelAr: string;
  icon: string;
  route: string;
  badgeCount?: number;
  isComingSoon?: boolean;
  minFlow?: 'SIMPLE' | 'NORMAL' | 'COMPLEX';
  /** Query params for tabbed screens (e.g. recruitment ?tab=viva). */
  query?: Record<string, string>;
}

export interface SidebarGroup {
  label: string;
  labelAr: string;
  icon: string;
  permissionKey: string;
  children: SidebarItem[];
}

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, RouterLink, RouterLinkActive, ToastModule],
  templateUrl: './main-layout.component.html',
  styleUrls: ['./main-layout.component.scss']
})
export class MainLayoutComponent implements OnInit {
  authService = inject(AuthService);
  private router = inject(Router);
  private messageService = inject(MessageService);
  private moduleService = inject(ModuleService);
  private settingsHub = inject(SettingsHubService);
  private tenantSettings = inject(TenantSettingsService);
  private access = inject(AccessService);
  readonly theme = inject(AppThemeService);

  /** Sidebar groups + items, with disabled business modules hidden (Settings > Modules & Features). */
  private visibleGroups = computed(() =>
    this.menuGroups
      .map(group => ({
        ...group,
        children: group.children.filter(item =>
          this.moduleService.isRouteEnabled(item.route) &&
          this.access.canSee(item.route) &&
          (item.minFlow !== 'COMPLEX' || this.purchaseFlow() === 'COMPLEX')
        )
      }))
      .filter(group => group.children.length > 0)
  );

  private implementedRoutes = new Set<string>();
  private implementedPatterns: RegExp[] = [];

  constructor() {
    this.initImplementedRoutes();
  }

  isCollapsed = signal(false);
  isArabic = signal(false);
  searchQuery = signal('');
  isPosTerminal = signal(false);
  /** Phone / tablet: sidebar is an off-canvas drawer. */
  isMobile = signal(typeof window !== 'undefined' && window.innerWidth < 992);
  mobileNavOpen = signal(false);
  private currentUrl = signal('');
  /** /hr/* screens get the board design (Viva console look). Recruitment and the pre-test exam have their own. */
  isHrRoute = computed(() => {
    const u = this.currentUrl().split('?')[0];
    return /^\/(hr|my)(\/|$)/.test(u) && !/^\/hr\/recruitment(\/|$)/.test(u);
  });
  /** Top-bar breadcrumb from the sidebar menu: group / page. */
  crumb = computed(() => {
    const url = this.currentUrl();
    const [path, qs] = url.split('?');
    const tab = new URLSearchParams(qs || '').get('tab');
    let best: { group: string; page: string; score: number } | null = null;
    for (const g of MainLayoutComponent.MENU) {
      for (const c of g.children) {
        if (path !== c.route && !path.startsWith(c.route + '/')) continue;
        let score = c.route.length;
        if (c.query?.['tab']) { if (c.query['tab'] !== tab) continue; score += 1000; }
        if (!best || score > best.score) best = { group: this.isArabic() ? g.labelAr : g.label, page: this.isArabic() ? c.labelAr : c.label, score };
      }
    }
    return best ? { group: best.group, page: best.page } : null;
  });
  /** Small mono label above each HR page title, e.g. "HUMAN RESOURCE / LEAVE REQUESTS". */
  hrEyebrow = computed(() => {
    const c = this.crumb();
    const label = c ? `${c.group.replace(/\s*\(.*?\)\s*/g, '')} / ${c.page}` : 'Human Resources';
    return `'${label.toUpperCase().replace(/['"\\]/g, '')}'`;
  });
  purchaseFlow = signal<'SIMPLE' | 'NORMAL' | 'COMPLEX'>('NORMAL');

  // Groups that are expanded (default: Main, Sales & POS)
  expandedGroups = signal<Set<string>>(new Set(['Main', 'Sales & POS', 'Human Resource (HRM)']));

  get menuGroups(): SidebarGroup[] { return MainLayoutComponent.MENU; }

  /** Single source of the sidebar; also used by Settings > Users > Menu Access. */
  static readonly MENU: SidebarGroup[] = [
    {
      label: 'Main',
      labelAr: 'الرئيسية',
      icon: 'pi pi-th-large',
      permissionKey: 'main',
      children: [
        { label: 'Executive Dashboard', labelAr: 'لوحة التحكم التنفيذية', icon: 'pi pi-th-large', route: '/dashboard' },
        { label: 'Analytics & Insights', labelAr: 'التحليلات والرؤى', icon: 'pi pi-chart-pie', route: '/analytics' }
      ]
    },
    {
      label: 'Sales & POS',
      labelAr: 'المبيعات ونقاط البيع',
      icon: 'pi pi-desktop',
      permissionKey: 'sales',
      children: [
        { label: 'POS Register Terminal', labelAr: 'شاشة نقطة البيع (POS)', icon: 'pi pi-desktop', route: '/pos/terminal' },
        { label: 'POS Analytics Dashboard', labelAr: 'تحليلات نقطة البيع', icon: 'pi pi-chart-bar', route: '/pos/dashboard' },
        { label: 'Sales Tax Invoices', labelAr: 'فواتير المبيعات الضريبية', icon: 'pi pi-receipt', route: '/invoices' },
        { label: 'Customer Directory', labelAr: 'دليل العملاء', icon: 'pi pi-users', route: '/clients' }
      ]
    },
    {
      label: 'Inventory & Stock',
      labelAr: 'المخزون والمنتجات',
      icon: 'pi pi-box',
      permissionKey: 'inventory',
      children: [
        { label: 'Products & Master Catalog', labelAr: 'المنتجات والكتالوج الرئيسي', icon: 'pi pi-box', route: '/inventory' },
        { label: 'Stock Management & Transfer', labelAr: 'إدارة المخزون والتحويلات', icon: 'pi pi-building', route: '/inventory/stock-management' },
        { label: 'Opening Stock Entry', labelAr: 'إدخال الرصيد الافتتاحي', icon: 'pi pi-database', route: '/inventory/opening-stock' },
        { label: 'Product Categories', labelAr: 'تصنيفات المنتجات', icon: 'pi pi-tags', route: '/inventory/categories' },
        { label: 'Sub Categories', labelAr: 'الفئات الفرعية', icon: 'pi pi-sitemap', route: '/inventory/sub-categories' },
        { label: 'Print Barcode Labels', labelAr: 'طباعة ملصقات البار كود', icon: 'pi pi-qrcode', route: '/inventory/print-labels' },
        { label: 'Stock Movement Report', labelAr: 'تقرير حركة المخزون', icon: 'pi pi-chart-bar', route: '/inventory/stock-report' },
        { label: 'Inventory Report', labelAr: 'تقرير المخزون', icon: 'pi pi-file-excel', route: '/inventory/report' },
        { label: 'Units of Measure', labelAr: 'وحدات القياس', icon: 'pi pi-sliders-h', route: '/inventory/units' },
        { label: 'Variable Products', labelAr: 'المنتجات المتغيرة', icon: 'pi pi-clone', route: '/inventory/variable-products' }
      ]
    },
    {
      label: 'Procurement & Purchases',
      labelAr: 'المشتريات والتوريد',
      icon: 'pi pi-shopping-cart',
      permissionKey: 'purchasing',
      children: [
        { label: 'Purchase Bills & Invoices', labelAr: 'فواتير المشتريات', icon: 'pi pi-shopping-cart', route: '/purchases' },
        { label: 'Supplier Quotations', labelAr: 'عروض أسعار الموردين', icon: 'pi pi-file-edit', route: '/purchases/quotations', minFlow: 'COMPLEX' },
        { label: 'Purchase Orders', labelAr: 'أوامر الشراء', icon: 'pi pi-clipboard', route: '/purchases/purchase-orders', minFlow: 'COMPLEX' },
        { label: 'Goods Received (GRN)', labelAr: 'إشعارات الاستلام', icon: 'pi pi-inbox', route: '/purchases/goods-received', minFlow: 'COMPLEX' },
        { label: 'Quality Check (QC)', labelAr: 'فحص الجودة', icon: 'pi pi-check-circle', route: '/purchases/quality-check', minFlow: 'COMPLEX' },
        { label: 'Comparative Statement', labelAr: 'بيان المقارنة', icon: 'pi pi-chart-bar', route: '/purchases/comparative-statement', minFlow: 'COMPLEX' },
        { label: 'Supplier Directory', labelAr: 'دليل الموردين', icon: 'pi pi-truck', route: '/suppliers' }
      ]
    },
    {
      label: 'Accounts & Finance',
      labelAr: 'الحسابات والمالية',
      icon: 'pi pi-wallet',
      permissionKey: 'accounting',
      children: [
        { label: 'Accounts Overview', labelAr: 'نظرة عامة على الحسابات', icon: 'pi pi-chart-line', route: '/accounting/dashboard' },
        { label: 'Chart of Accounts (COA)', labelAr: 'شجرة الحسابات (COA)', icon: 'pi pi-sitemap', route: '/accounting/coa' },
        { label: 'Vouchers', labelAr: 'السندات المالية', icon: 'pi pi-ticket', route: '/accounting/vouchers' },
        { label: 'Voucher Approval Center', labelAr: 'اعتماد السندات المالية', icon: 'pi pi-check-square', route: '/accounting/voucher-approval' },
        { label: 'General Ledger Book', labelAr: 'دفتر الأستاذ العام', icon: 'pi pi-book', route: '/accounting/ledger' },
        { label: 'Cheque Book & Leaves', labelAr: 'دفتر وقوائم الشيكات', icon: 'pi pi-file', route: '/accounting/cheques' },
        { label: 'Financial Statements & Reports', labelAr: 'القوائم والتقارير المالية', icon: 'pi pi-file-excel', route: '/reports' },
        { label: 'Payment Gateways', labelAr: 'بوابات الدفع الإلكتروني', icon: 'pi pi-credit-card', route: '/payments' }
      ]
    },
    {
      label: 'Human Resource (HRM)',
      labelAr: 'الموارد البشرية (HRM)',
      icon: 'pi pi-id-card',
      permissionKey: 'hr',
      children: [
        { label: 'HR Overview Dashboard', labelAr: 'لوحة تحكم الموارد البشرية', icon: 'pi pi-briefcase', route: '/hr/dashboard' },
        { label: 'My Self-Service', labelAr: 'الخدمة الذاتية', icon: 'pi pi-user', route: '/my' },
        { label: 'Employee Directory', labelAr: 'دليل الموظفين', icon: 'pi pi-id-card', route: '/hr/employees' },
        { label: 'Daily Attendance & Time logs', labelAr: 'سجل الحضور والانصراف', icon: 'pi pi-clock', route: '/hr/attendance' },
        { label: 'Leave Requests & Approvals', labelAr: 'طلبات الإجازات والموافقات', icon: 'pi pi-calendar-times', route: '/hr/leaves' },
        { label: 'Overtime Register', labelAr: 'سجل العمل الإضافي', icon: 'pi pi-stopwatch', route: '/hr/overtime' },
        { label: 'Payroll Engine & Slips', labelAr: 'مسير الرواتب والمسيرات', icon: 'pi pi-dollar', route: '/hr/payroll' },
        { label: 'Salary Statement', labelAr: 'كشف الرواتب', icon: 'pi pi-table', route: '/hr/salary-statement' },
        { label: 'Salary Payslip', labelAr: 'قسيمة الراتب', icon: 'pi pi-file', route: '/hr/salary-payslip' },
        { label: 'Payroll Policy & Pay Scales', labelAr: 'سلم الرواتب والدرجات', icon: 'pi pi-chart-line', route: '/hr/payroll-policy' },
        { label: 'Loans & Salary Advances', labelAr: 'القروض والسلف المالية', icon: 'pi pi-money-bill', route: '/hr/loans' },
        { label: 'End of Service (EOSB)', labelAr: 'مكافأة نهاية الخدمة (EOSB)', icon: 'pi pi-calculator', route: '/hr/eosb' }
      ]
    },
    {
      label: 'Bonus',
      labelAr: 'المكافآت',
      icon: 'pi pi-gift',
      permissionKey: 'hr',
      children: [
        { label: 'Bonus Policy', labelAr: 'سياسة المكافآت', icon: 'pi pi-sliders-h', route: '/hr/bonus/policy' },
        { label: 'Bonus Eligible Employees', labelAr: 'الموظفون المستحقون للمكافأة', icon: 'pi pi-users', route: '/hr/bonus/employees' },
        { label: 'Generate Bonus (Monthly)', labelAr: 'إنشاء المكافآت الشهرية', icon: 'pi pi-cog', route: '/hr/bonus/generate' },
        { label: 'Bonus Statements', labelAr: 'كشوف المكافآت', icon: 'pi pi-table', route: '/hr/bonus/statements' },
        { label: 'Bonus Payslip', labelAr: 'قسيمة المكافأة', icon: 'pi pi-file', route: '/hr/bonus/payslip' }
      ]
    },
    {
      label: 'Staff Benefit Management',
      labelAr: 'إدارة مزايا الموظفين',
      icon: 'pi pi-gift',
      permissionKey: 'benefits',
      children: [
        { label: 'Benefits Overview', labelAr: 'نظرة عامة على المزايا', icon: 'pi pi-chart-bar', route: '/benefits/dashboard' },
        { label: 'Employee Loans', labelAr: 'قروض الموظفين', icon: 'pi pi-wallet', route: '/benefits/loans' },
        { label: 'Apply for Loan', labelAr: 'طلب قرض', icon: 'pi pi-plus-circle', route: '/benefits/apply' },
        { label: 'Loan Approvals', labelAr: 'اعتماد القروض', icon: 'pi pi-check-square', route: '/benefits/approvals' },
        { label: 'Loan Upload', labelAr: 'رفع القروض', icon: 'pi pi-upload', route: '/benefits/upload' },
        { label: 'Provident Fund (PF)', labelAr: 'صندوق الادخار', icon: 'pi pi-briefcase', route: '/benefits/pf' },
        { label: 'PF Members & Balances', labelAr: 'أعضاء الصندوق والأرصدة', icon: 'pi pi-users', route: '/benefits/pf/members' },
        { label: 'PF Rules & Policy', labelAr: 'قواعد وسياسة الصندوق', icon: 'pi pi-book', route: '/benefits/pf/rules' },
        { label: 'PF Trustee Board', labelAr: 'مجلس أمناء الصندوق', icon: 'pi pi-id-card', route: '/benefits/pf/trustees' },
        { label: 'PF Profit', labelAr: 'أرباح الصندوق', icon: 'pi pi-percentage', route: '/benefits/pf/profit' },
        { label: 'PF Statements & Slips', labelAr: 'كشوف وقسائم الصندوق', icon: 'pi pi-file', route: '/benefits/pf/statements' },
        { label: 'Gratuity Policy', labelAr: 'سياسة مكافأة نهاية الخدمة', icon: 'pi pi-book', route: '/benefits/gratuity/policy' },
        { label: 'Gratuity Members', labelAr: 'أعضاء مكافأة نهاية الخدمة', icon: 'pi pi-users', route: '/benefits/gratuity/members' },
        { label: 'Gratuity Statements', labelAr: 'كشوف مكافأة نهاية الخدمة', icon: 'pi pi-file-check', route: '/benefits/gratuity/statements' },
        { label: 'Gratuity Trustee Board', labelAr: 'مجلس أمناء المكافأة', icon: 'pi pi-id-card', route: '/benefits/gratuity/trustees' },
        { label: 'Loan Policies', labelAr: 'سياسات القروض', icon: 'pi pi-shield', route: '/benefits/policies' },
        { label: 'Benefit Reports', labelAr: 'تقارير المزايا', icon: 'pi pi-file-excel', route: '/benefits/reports' },
        { label: 'Notifications', labelAr: 'الإشعارات', icon: 'pi pi-bell', route: '/benefits/notifications' }
      ]
    },
    {
      label: 'System Administration',
      labelAr: 'إدارة النظام والإعدادات',
      icon: 'pi pi-cog',
      permissionKey: 'settings',
      children: [
        { label: 'Tenant General Settings', labelAr: 'الإعدادات العامة للنظام', icon: 'pi pi-cog', route: '/settings' },
        { label: 'Accounting Settings', labelAr: 'إعدادات المحاسبة والترقيم', icon: 'pi pi-wrench', route: '/accounting/settings' },
        { label: 'Help Center', labelAr: 'مركز المساعدة', icon: 'pi pi-question-circle', route: '/help' }
      ]
    }
  ];

  filteredGroups = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const isAr = this.isArabic();

    if (!q) {
      return this.visibleGroups();
    }

    return this.visibleGroups().map(group => {
      const groupMatches = (isAr ? group.labelAr : group.label).toLowerCase().includes(q) ||
        group.label.toLowerCase().includes(q);

      const matchingChildren = group.children.filter(item =>
        item.label.toLowerCase().includes(q) ||
        item.labelAr.toLowerCase().includes(q)
      );

      if (groupMatches) {
        return group; // return whole group if title matched
      }

      return {
        ...group,
        children: matchingChildren
      };
    }).filter(group => group.children.length > 0);
  });

  ngOnInit() {
    this.moduleService.load().subscribe();
    this.access.menuRoutes = MainLayoutComponent.MENU.flatMap(g => g.children.map(c => c.route));
    this.access.load().subscribe();
    this.tenantSettings.load().subscribe();
    this.loadPurchaseFlow();
    this.initImplementedRoutes();
    this.syncMobileCollapse();
    this.currentUrl.set(this.router.url);
    this.syncPosMode(this.router.url);
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(event => {
        this.currentUrl.set(event.urlAfterRedirects);
        this.mobileNavOpen.set(false);
        this.syncPosMode(event.urlAfterRedirects);
        this.loadPurchaseFlow();
      });
  }

  private loadPurchaseFlow(): void {
    this.settingsHub.getPurchaseFlow().subscribe({
      next: res => this.purchaseFlow.set((res.purchaseFlowType as 'SIMPLE' | 'NORMAL' | 'COMPLEX') || 'NORMAL'),
      error: () => {}
    });
  }

  private initImplementedRoutes(): void {
    this.implementedRoutes.clear();
    this.implementedPatterns = [];

    const collect = (routes: Routes, parent = '') => {
      for (const r of routes) {
        if (r.path === '**') continue;

        const segment = r.path ?? '';
        let full = parent;
        if (segment) {
          full = parent ? `${parent}/${segment}` : `/${segment}`;
        } else if (!parent) {
          full = '';
        }

        const clean = full ? full.replace(/\/+/g, '/') : '/';

        // Check if route has an actual component, lazy loader, or valid non-fallback redirect
        if (r.component || r.loadComponent || r.loadChildren || (r.redirectTo && r.redirectTo !== 'dashboard')) {
          if (clean && clean !== '/') {
            if (clean.includes(':')) {
              // Convert parameterized routes like /settings/:panel to regex ^/settings/[^/]+$
              const regexStr = '^' + clean.replace(/:[a-zA-Z0-9_]+/g, '[^/]+') + '$';
              this.implementedPatterns.push(new RegExp(regexStr));
            } else {
              this.implementedRoutes.add(clean);
            }
          }
        }

        if (r.loadChildren && clean && clean !== '/') {
          // Lazy feature areas (loadChildren) own every route below their prefix.
          this.implementedPatterns.push(new RegExp('^' + clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(/.*)?$'));
        }
        if (r.children && Array.isArray(r.children)) {
          collect(r.children, clean === '/' ? '' : clean);
        }
      }
    };

    collect(this.router.config);
  }

  isImplemented(item: SidebarItem): boolean {
    if (item.isComingSoon) return false;
    if (!item.route) return false;
    const cleanRoute = item.route.split('?')[0].replace(/\/$/, '');
    if (this.implementedRoutes.has(cleanRoute)) {
      return true;
    }
    return this.implementedPatterns.some(pattern => pattern.test(cleanRoute));
  }

  onNavItemClick(event: MouseEvent, item: SidebarItem): void {
    if (!this.isImplemented(item)) {
      event.preventDefault();
      event.stopPropagation();

      const title = this.isArabic() ? 'ميزة قادمة قريباً' : 'Feature Coming Soon';
      const featureName = this.isArabic() ? item.labelAr : item.label;
      const detail = this.isArabic()
        ? `ميزة "${featureName}" قيد التطوير وستتوفر في التحديث القادم بإذن الله!`
        : `"${featureName}" is under active development and will be available in the next update!`;

      this.messageService.add({
        severity: 'info',
        summary: title,
        detail: detail,
        life: 4500,
        icon: 'pi pi-sparkles'
      });
    }
  }

  private syncPosMode(url: string): void {
    const onPos = url.includes('/pos/terminal');
    this.isPosTerminal.set(onPos);
    if (onPos && !this.isMobile()) this.isCollapsed.set(true);
  }

  toggleGroup(label: string) {
    this.expandedGroups.update(set => {
      const next = new Set(set);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  }

  isGroupExpanded(label: string): boolean {
    if (this.searchQuery().trim()) return true; // auto-expand on search
    return this.expandedGroups().has(label);
  }

  toggleSidebar() {
    // On phones the collapse button closes the drawer instead of shrinking it to an icon rail.
    if (this.isMobile()) { this.mobileNavOpen.set(false); return; }
    this.isCollapsed.update(v => !v);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void { if (this.mobileNavOpen()) this.mobileNavOpen.set(false); }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.syncMobileCollapse();
  }

  private syncMobileCollapse(): void {
    if (typeof window === 'undefined') return;
    const mobile = window.innerWidth < 992;
    this.isMobile.set(mobile);
    // Drawer shows the full menu (labels + search); desktop keeps the user's collapse choice.
    if (mobile) this.isCollapsed.set(false);
    else this.mobileNavOpen.set(false);
  }

  toggleLanguage() {
    this.isArabic.update(v => !v);
  }

  logout() {
    this.authService.logout();
  }
}
