import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, shareReplay, tap } from 'rxjs';

export type ModuleKey = 'sales' | 'inventory' | 'procurement' | 'accounting' | 'hr' | 'benefits';

export interface ModuleInfo {
  key: ModuleKey;
  label: string;
  description: string;
  recommends: ModuleKey[];
  enabled: boolean;
}

interface ModulesResponse {
  success: boolean;
  enabledModules: ModuleKey[];
  modules: ModuleInfo[];
  error?: string;
}

export const ALL_MODULES: ModuleKey[] = ['sales', 'inventory', 'procurement', 'accounting', 'hr', 'benefits'];

/** Ready-made combinations offered on the settings page. */
export const MODULE_PRESETS: { id: string; label: string; modules: ModuleKey[] }[] = [
  { id: 'all', label: 'Full ERP (all modules)', modules: ALL_MODULES },
  { id: 'pos-accounts', label: 'POS + Accounts', modules: ['sales', 'inventory', 'accounting'] },
  { id: 'pos-only', label: 'POS only', modules: ['sales', 'inventory'] },
  { id: 'accounts-only', label: 'Accounts only', modules: ['accounting'] },
  { id: 'hris-only', label: 'HRIS only', modules: ['hr'] },
  { id: 'hris-benefits', label: 'HRIS + Staff Benefits', modules: ['hr', 'benefits'] },
  { id: 'hris-accounts', label: 'HRIS + Accounts', modules: ['hr', 'accounting'] },
  { id: 'hris-welfare-accounts', label: 'HRIS + Staff Welfare + Accounts', modules: ['hr', 'benefits', 'accounting'] },
  { id: 'procurement-accounts', label: 'Procurement + Accounts', modules: ['procurement', 'inventory', 'accounting'] },
];

/**
 * UI route prefix -> owning module. Routes not listed here (dashboard, settings, auth) are core
 * and always available.
 */
const ROUTE_MODULES: [RegExp, ModuleKey][] = [
  [/^\/(pos|invoices|clients|customers|orders|kds|analytics)(\/|$)/, 'sales'],
  [/^\/(inventory|products|categories|sub-categories|print-labels)(\/|$)/, 'inventory'],
  [/^\/(purchases|suppliers)(\/|$)/, 'procurement'],
  [/^\/(accounting|reports|payments)(\/|$)/, 'accounting'],
  [/^\/hr(\/|$)/, 'hr'],
  [/^\/benefits(\/|$)/, 'benefits'],
];

/** Settings hub panels that belong to a module. */
const SETTINGS_PANEL_MODULES: Record<string, ModuleKey> = {
  counters: 'sales',
  hardware: 'sales',
  'purchase-flow': 'procurement',
  products: 'inventory',
  'product-settings': 'inventory',
  'product-policy': 'inventory',
  'voucher-policy': 'accounting',
  'financial-year': 'accounting',
  'leave-workflow': 'hr',
};

@Injectable({ providedIn: 'root' })
export class ModuleService {
  private http = inject(HttpClient);
  private url = '/settings/modules';

  /** All modules enabled until the server says otherwise, so nothing flickers away on load. */
  readonly enabled = signal<ModuleKey[]>([...ALL_MODULES]);
  readonly modules = signal<ModuleInfo[]>([]);
  readonly loaded = signal(false);
  readonly enabledSet = computed(() => new Set(this.enabled()));

  private inflight?: Observable<ModuleKey[]>;

  /** Load once per session (re-used by the route guard and layout). */
  load(force = false): Observable<ModuleKey[]> {
    if (this.loaded() && !force) return of(this.enabled());
    if (this.inflight && !force) return this.inflight;
    this.inflight = this.http.get<ModulesResponse>(this.url).pipe(
      tap(res => this.apply(res)),
      map(res => res.enabledModules),
      catchError(() => {
        // Fail open: never lock users out because the settings call failed.
        this.loaded.set(true);
        return of(this.enabled());
      }),
      shareReplay(1)
    );
    return this.inflight;
  }

  save(enabledModules: ModuleKey[]): Observable<ModulesResponse> {
    return this.http.put<ModulesResponse>(this.url, { enabledModules }).pipe(tap(res => this.apply(res)));
  }

  isEnabled(key: ModuleKey): boolean {
    return this.enabledSet().has(key);
  }

  moduleForRoute(url: string): ModuleKey | null {
    const path = url.split(/[?#]/)[0];
    for (const [re, key] of ROUTE_MODULES) if (re.test(path)) return key;
    return null;
  }

  isRouteEnabled(url: string): boolean {
    const mod = this.moduleForRoute(url);
    return !mod || this.isEnabled(mod);
  }

  isSettingsPanelEnabled(panelId: string): boolean {
    const mod = SETTINGS_PANEL_MODULES[panelId];
    return !mod || this.isEnabled(mod);
  }

  reset(): void {
    this.enabled.set([...ALL_MODULES]);
    this.modules.set([]);
    this.loaded.set(false);
    this.inflight = undefined;
  }

  private apply(res: ModulesResponse) {
    if (res?.success && Array.isArray(res.enabledModules)) {
      this.enabled.set(res.enabledModules);
      this.modules.set(res.modules || []);
    }
    this.loaded.set(true);
    this.inflight = undefined;
  }
}
