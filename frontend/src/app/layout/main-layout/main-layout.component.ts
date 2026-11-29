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
  /** true = Bangla UI (field name kept from the original Arabic toggle). Persisted per browser. */
  isArabic = signal(typeof localStorage !== 'undefined' && localStorage.getItem('pls_lang') === 'bn');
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
      labelAr: 'প্রধান',
      icon: 'pi pi-th-large',
      permissionKey: 'main',
      children: [
        { label: 'Executive Dashboard', labelAr: 'ড্যাশবোর্ড', icon: 'pi pi-th-large', route: '/dashboard' },
        { label: 'Analytics & Insights', labelAr: 'বিশ্লেষণ ও অন্তর্দৃষ্টি', icon: 'pi pi-chart-pie', route: '/analytics' }
      ]
    },
    {
      label: 'Sales & POS',
      labelAr: 'বিক্রয় ও POS',
      icon: 'pi pi-desktop',
      permissionKey: 'sales',
      children: [
        { label: 'POS Register Terminal', labelAr: 'POS বিক্রয় টার্মিনাল', icon: 'pi pi-desktop', route: '/pos/terminal' },
        { label: 'POS Analytics Dashboard', labelAr: 'POS বিশ্লেষণ', icon: 'pi pi-chart-bar', route: '/pos/dashboard' },
        { label: 'Sales Tax Invoices', labelAr: 'বিক্রয় ভ্যাট ইনভয়েস', icon: 'pi pi-receipt', route: '/invoices' },
        { label: 'Customer Directory', labelAr: 'গ্রাহক তালিকা', icon: 'pi pi-users', route: '/clients' }
      ]
    },
    {
      label: 'Inventory & Stock',
      labelAr: 'ইনভেন্টরি ও স্টক',
      icon: 'pi pi-box',
      permissionKey: 'inventory',
      children: [
        { label: 'Products & Master Catalog', labelAr: 'পণ্য ও ক্যাটালগ', icon: 'pi pi-box', route: '/inventory' },
        { label: 'Stock Management & Transfer', labelAr: 'স্টক ব্যবস্থাপনা ও স্থানান্তর', icon: 'pi pi-building', route: '/inventory/stock-management' },
        { label: 'Opening Stock Entry', labelAr: 'প্রারম্ভিক স্টক এন্ট্রি', icon: 'pi pi-database', route: '/inventory/opening-stock' },
        { label: 'Product Categories', labelAr: 'পণ্যের ক্যাটাগরি', icon: 'pi pi-tags', route: '/inventory/categories' },
        { label: 'Sub Categories', labelAr: 'সাব ক্যাটাগরি', icon: 'pi pi-sitemap', route: '/inventory/sub-categories' },
        { label: 'Print Barcode Labels', labelAr: 'বারকোড লেবেল প্রিন্ট', icon: 'pi pi-qrcode', route: '/inventory/print-labels' },
        { label: 'Stock Movement Report', labelAr: 'স্টক চলাচল রিপোর্ট', icon: 'pi pi-chart-bar', route: '/inventory/stock-report' },
        { label: 'Inventory Report', labelAr: 'ইনভেন্টরি রিপোর্ট', icon: 'pi pi-file-excel', route: '/inventory/report' },
        { label: 'Units of Measure', labelAr: 'পরিমাপের একক', icon: 'pi pi-sliders-h', route: '/inventory/units' },
        { label: 'Variable Products', labelAr: 'ভেরিয়েবল পণ্য', icon: 'pi pi-clone', route: '/inventory/variable-products' }
      ]
    },
    {
      label: 'Procurement & Purchases',
      labelAr: 'ক্রয় ও সংগ্রহ',
      icon: 'pi pi-shopping-cart',
      permissionKey: 'purchasing',
      children: [
        { label: 'Purchase Bills & Invoices', labelAr: 'ক্রয় বিল ও ইনভয়েস', icon: 'pi pi-shopping-cart', route: '/purchases' },
        { label: 'Supplier Quotations', labelAr: 'সরবরাহকারীর কোটেশন', icon: 'pi pi-file-edit', route: '/purchases/quotations', minFlow: 'COMPLEX' },
        { label: 'Purchase Orders', labelAr: 'ক্রয় আদেশ', icon: 'pi pi-clipboard', route: '/purchases/purchase-orders', minFlow: 'COMPLEX' },
        { label: 'Goods Received (GRN)', labelAr: 'পণ্য গ্রহণ (GRN)', icon: 'pi pi-inbox', route: '/purchases/goods-received', minFlow: 'COMPLEX' },
        { label: 'Quality Check (QC)', labelAr: 'মান যাচাই (QC)', icon: 'pi pi-check-circle', route: '/purchases/quality-check', minFlow: 'COMPLEX' },
        { label: 'Comparative Statement', labelAr: 'তুলনামূলক বিবরণী', icon: 'pi pi-chart-bar', route: '/purchases/comparative-statement', minFlow: 'COMPLEX' },
        { label: 'Supplier Directory', labelAr: 'সরবরাহকারী তালিকা', icon: 'pi pi-truck', route: '/suppliers' }
      ]
    },
    {
      label: 'Accounts & Finance',
      labelAr: 'হিসাব ও অর্থ',
      icon: 'pi pi-wallet',
      permissionKey: 'accounting',
      children: [
        { label: 'Accounts Overview', labelAr: 'হিসাব সংক্ষেপ', icon: 'pi pi-chart-line', route: '/accounting/dashboard' },
        { label: 'Chart of Accounts (COA)', labelAr: 'হিসাবের তালিকা (COA)', icon: 'pi pi-sitemap', route: '/accounting/coa' },
        { label: 'Vouchers', labelAr: 'ভাউচার', icon: 'pi pi-ticket', route: '/accounting/vouchers' },
        { label: 'Voucher Approval Center', labelAr: 'ভাউচার অনুমোদন', icon: 'pi pi-check-square', route: '/accounting/voucher-approval' },
        { label: 'General Ledger Book', labelAr: 'সাধারণ খতিয়ান', icon: 'pi pi-book', route: '/accounting/ledger' },
        { label: 'Cheque Book & Leaves', labelAr: 'চেক বই ও পাতা', icon: 'pi pi-file', route: '/accounting/cheques' },
        { label: 'Financial Statements & Reports', labelAr: 'আর্থিক বিবরণী ও রিপোর্ট', icon: 'pi pi-file-excel', route: '/reports' },
        { label: 'Payment Gateways', labelAr: 'পেমেন্ট গেটওয়ে', icon: 'pi pi-credit-card', route: '/payments' }
      ]
    },
    {
      label: 'Human Resource (HRM)',
      labelAr: 'মানবসম্পদ (HRM)',
      icon: 'pi pi-id-card',
      permissionKey: 'hr',
      children: [
        { label: 'HR Overview Dashboard', labelAr: 'মানবসম্পদ ড্যাশবোর্ড', icon: 'pi pi-briefcase', route: '/hr/dashboard' },
        { label: 'My Self-Service', labelAr: 'আমার সেলফ-সার্ভিস', icon: 'pi pi-user', route: '/my' },
        { label: 'Employee Directory', labelAr: 'কর্মচারী তালিকা', icon: 'pi pi-id-card', route: '/hr/employees' },
        { label: 'Daily Attendance & Time logs', labelAr: 'দৈনিক হাজিরা', icon: 'pi pi-clock', route: '/hr/attendance' },
        { label: 'Leave Requests & Approvals', labelAr: 'ছুটির আবেদন ও অনুমোদন', icon: 'pi pi-calendar-times', route: '/hr/leaves' },
        { label: 'Overtime Register', labelAr: 'ওভারটাইম রেজিস্টার', icon: 'pi pi-stopwatch', route: '/hr/overtime' },
        { label: 'Payroll Engine & Slips', labelAr: 'বেতন প্রক্রিয়া ও স্লিপ', icon: 'pi pi-dollar', route: '/hr/payroll' },
        { label: 'Salary Statement', labelAr: 'বেতন বিবরণী', icon: 'pi pi-table', route: '/hr/salary-statement' },
        { label: 'Salary Payslip', labelAr: 'বেতন স্লিপ', icon: 'pi pi-file', route: '/hr/salary-payslip' },
        { label: 'Payroll Policy & Pay Scales', labelAr: 'বেতন নীতি ও স্কেল', icon: 'pi pi-chart-line', route: '/hr/payroll-policy' },
        { label: 'Loans & Salary Advances', labelAr: 'ঋণ ও অগ্রিম বেতন', icon: 'pi pi-money-bill', route: '/hr/loans' },
        { label: 'End of Service (EOSB)', labelAr: 'চাকরি শেষের সুবিধা (EOSB)', icon: 'pi pi-calculator', route: '/hr/eosb' }
      ]
    },
    {
      label: 'Bonus',
      labelAr: 'বোনাস',
      icon: 'pi pi-gift',
      permissionKey: 'hr',
      children: [
        { label: 'Bonus Policy', labelAr: 'বোনাস নীতি', icon: 'pi pi-sliders-h', route: '/hr/bonus/policy' },
        { label: 'Bonus Eligible Employees', labelAr: 'বোনাসযোগ্য কর্মচারী', icon: 'pi pi-users', route: '/hr/bonus/employees' },
        { label: 'Generate Bonus (Monthly)', labelAr: 'বোনাস তৈরি (মাসিক)', icon: 'pi pi-cog', route: '/hr/bonus/generate' },
        { label: 'Bonus Statements', labelAr: 'বোনাস বিবরণী', icon: 'pi pi-table', route: '/hr/bonus/statements' },
        { label: 'Bonus Payslip', labelAr: 'বোনাস স্লিপ', icon: 'pi pi-file', route: '/hr/bonus/payslip' }
      ]
    },
    {
      label: 'Staff Benefit Management',
      labelAr: 'কর্মী সুবিধা ব্যবস্থাপনা',
      icon: 'pi pi-gift',
      permissionKey: 'benefits',
      children: [
        { label: 'Benefits Overview', labelAr: 'সুবিধা সংক্ষেপ', icon: 'pi pi-chart-bar', route: '/benefits/dashboard' },
        { label: 'Employee Loans', labelAr: 'কর্মচারী ঋণ', icon: 'pi pi-wallet', route: '/benefits/loans' },
        { label: 'Apply for Loan', labelAr: 'ঋণের আবেদন', icon: 'pi pi-plus-circle', route: '/benefits/apply' },
        { label: 'Loan Approvals', labelAr: 'ঋণ অনুমোদন', icon: 'pi pi-check-square', route: '/benefits/approvals' },
        { label: 'Loan Upload', labelAr: 'ঋণ আপলোড', icon: 'pi pi-upload', route: '/benefits/upload' },
        { label: 'Provident Fund (PF)', labelAr: 'প্রভিডেন্ট ফান্ড (PF)', icon: 'pi pi-briefcase', route: '/benefits/pf' },
        { label: 'PF Members & Balances', labelAr: 'PF সদস্য ও ব্যালেন্স', icon: 'pi pi-users', route: '/benefits/pf/members' },
        { label: 'PF Rules & Policy', labelAr: 'PF নিয়ম ও নীতি', icon: 'pi pi-book', route: '/benefits/pf/rules' },
        { label: 'PF Trustee Board', labelAr: 'PF ট্রাস্টি বোর্ড', icon: 'pi pi-id-card', route: '/benefits/pf/trustees' },
        { label: 'PF Profit', labelAr: 'PF মুনাফা', icon: 'pi pi-percentage', route: '/benefits/pf/profit' },
        { label: 'PF Statements & Slips', labelAr: 'PF বিবরণী ও স্লিপ', icon: 'pi pi-file', route: '/benefits/pf/statements' },
        { label: 'Gratuity Policy', labelAr: 'গ্র্যাচুইটি নীতি', icon: 'pi pi-book', route: '/benefits/gratuity/policy' },
        { label: 'Gratuity Members', labelAr: 'গ্র্যাচুইটি সদস্য', icon: 'pi pi-users', route: '/benefits/gratuity/members' },
        { label: 'Gratuity Statements', labelAr: 'গ্র্যাচুইটি বিবরণী', icon: 'pi pi-file-check', route: '/benefits/gratuity/statements' },
        { label: 'Gratuity Trustee Board', labelAr: 'গ্র্যাচুইটি ট্রাস্টি বোর্ড', icon: 'pi pi-id-card', route: '/benefits/gratuity/trustees' },
        { label: 'Loan Policies', labelAr: 'ঋণ নীতি', icon: 'pi pi-shield', route: '/benefits/policies' },
        { label: 'Benefit Reports', labelAr: 'সুবিধা রিপোর্ট', icon: 'pi pi-file-excel', route: '/benefits/reports' },
        { label: 'Notifications', labelAr: 'নোটিফিকেশন', icon: 'pi pi-bell', route: '/benefits/notifications' }
      ]
    },
    {
      label: 'System Administration',
      labelAr: 'সিস্টেম প্রশাসন',
      icon: 'pi pi-cog',
      permissionKey: 'settings',
      children: [
        { label: 'Tenant General Settings', labelAr: 'সাধারণ সেটিংস', icon: 'pi pi-cog', route: '/settings' },
        { label: 'Accounting Settings', labelAr: 'হিসাব সেটিংস', icon: 'pi pi-wrench', route: '/accounting/settings' },
        { label: 'Help Center', labelAr: 'সহায়তা কেন্দ্র', icon: 'pi pi-question-circle', route: '/help' }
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

      const title = this.isArabic() ? 'শীঘ্রই আসছে' : 'Feature Coming Soon';
      const featureName = this.isArabic() ? item.labelAr : item.label;
      const detail = this.isArabic()
        ? `"${featureName}" ফিচারটি তৈরি হচ্ছে, পরবর্তী আপডেটে পাওয়া যাবে।`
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
    const lang = this.isArabic() ? 'bn' : 'en';
    if (typeof localStorage !== 'undefined') localStorage.setItem('pls_lang', lang);
    if (typeof document !== 'undefined') document.documentElement.lang = lang;
  }

  logout() {
    this.authService.logout();
  }
}
