import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ALL_MODULES, MODULE_PRESETS, ModuleKey, ModuleService } from '../../core/services/module.service';

interface ModuleCard {
  key: ModuleKey;
  label: string;
  description: string;
  icon: string;
  recommends: ModuleKey[];
}

const ICONS: Record<ModuleKey, string> = {
  sales: 'pi pi-desktop',
  inventory: 'pi pi-box',
  procurement: 'pi pi-shopping-cart',
  accounting: 'pi pi-wallet',
  hr: 'pi pi-id-card',
  benefits: 'pi pi-gift',
};

/** Fallback copy used if the API has not returned module metadata yet. */
const FALLBACK: Record<ModuleKey, { label: string; description: string; recommends: ModuleKey[] }> = {
  sales: { label: 'Point of Sale & Sales', description: 'POS terminal, POS dashboard, tax invoices, customers, counters, kitchen & delivery.', recommends: ['inventory'] },
  inventory: { label: 'Inventory & Products', description: 'Product catalog, categories, stock management & transfers, barcode labels.', recommends: [] },
  procurement: { label: 'Procurement & Purchases', description: 'Purchase bills, GRN, quotations, supplier directory.', recommends: ['inventory'] },
  accounting: { label: 'Accounts & Finance', description: 'Chart of accounts, vouchers, approvals, ledger, cheques, financial reports, cash book.', recommends: [] },
  hr: { label: 'Human Resource (HRIS)', description: 'Employees, organogram, attendance, leave, overtime, payroll, loans.', recommends: [] },
  benefits: { label: 'Staff Benefit Management', description: 'Employee loans (apply, approval path, schedules, repayment, PF loans), provident fund and benefit reports.', recommends: ['hr'] },
};

@Component({
  selector: 'app-modules-panel',
  templateUrl: './modules-panel.component.html',
  styleUrls: ['./settings-panel.scss'],
})
export class ModulesPanelComponent implements OnInit {
  private moduleService = inject(ModuleService);
  private auth = inject(AuthService);
  private router = inject(Router);

  readonly presets = MODULE_PRESETS;
  readonly isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));

  isLoading = signal(true);
  isSaving = signal(false);
  bannerError = signal<string | null>(null);
  bannerSuccess = signal<string | null>(null);

  /** Draft selection; only applied when the admin presses Save. */
  draft = signal<Set<ModuleKey>>(new Set(ALL_MODULES));

  cards = computed<ModuleCard[]>(() => {
    const fromApi = new Map(this.moduleService.modules().map(m => [m.key, m]));
    return ALL_MODULES.map(key => {
      const m = fromApi.get(key) ?? FALLBACK[key];
      return { key, label: m.label, description: m.description, recommends: m.recommends, icon: ICONS[key] };
    });
  });

  isDirty = computed(() => {
    const saved = new Set(this.moduleService.enabled());
    const d = this.draft();
    return saved.size !== d.size || [...d].some(k => !saved.has(k));
  });

  /** Soft-dependency warnings, e.g. POS without Inventory has no product catalog to sell from. */
  warnings = computed(() => {
    const d = this.draft();
    const out: string[] = [];
    for (const c of this.cards()) {
      if (!d.has(c.key)) continue;
      const missing = c.recommends.filter(r => !d.has(r));
      if (missing.length) {
        const names = missing.map(k => this.cards().find(x => x.key === k)?.label ?? k).join(', ');
        out.push(`${c.label} works best with ${names} enabled.`);
      }
    }
    return out;
  });

  activePreset = computed(() => {
    const d = this.draft();
    return this.presets.find(p => p.modules.length === d.size && p.modules.every(k => d.has(k)))?.id ?? null;
  });

  ngOnInit() {
    this.moduleService.load(true).subscribe(enabled => {
      this.draft.set(new Set(enabled));
      this.isLoading.set(false);
    });
  }

  isOn(key: ModuleKey) {
    return this.draft().has(key);
  }

  toggle(key: ModuleKey) {
    const next = new Set(this.draft());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.draft.set(next);
    this.clearBanners();
  }

  applyPreset(modules: ModuleKey[]) {
    this.draft.set(new Set(modules));
    this.clearBanners();
  }

  discard() {
    this.draft.set(new Set(this.moduleService.enabled()));
    this.clearBanners();
  }

  save() {
    const selection = ALL_MODULES.filter(k => this.draft().has(k));
    if (!selection.length) {
      this.bannerError.set('Keep at least one module enabled.');
      return;
    }
    this.isSaving.set(true);
    this.clearBanners();
    this.moduleService.save(selection).subscribe({
      next: () => {
        this.isSaving.set(false);
        const off = ALL_MODULES.filter(k => !selection.includes(k)).map(k => this.cards().find(c => c.key === k)?.label);
        this.bannerSuccess.set(
          off.length
            ? `Saved. Hidden for everyone: ${off.join(', ')}. All their data is kept and returns when re-enabled.`
            : 'Saved. All modules are enabled.'
        );
        // If the current URL now belongs to a disabled module, the guard takes care of it on next navigation.
        void this.router.navigateByUrl('/settings/modules');
      },
      error: err => {
        this.isSaving.set(false);
        this.bannerError.set(err?.error?.error || 'Could not save module settings.');
      },
    });
  }

  private clearBanners() {
    this.bannerError.set(null);
    this.bannerSuccess.set(null);
  }
}
