import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

export interface TenantInfo {
  id?: string;
  name?: string;
  vatNumber?: string;
  email?: string;
  subdomain?: string;
  logoUrl?: string | null;
  status?: string;
  whatsappNumber?: string | null;
  address?: string | null;
  countryCode?: string | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  taxRate?: number | null;
  taxType?: string | null;
  timezone?: string | null;
  dateFormat?: string | null;
  decimalPlaces?: number | null;
  marketingPlan?: string | null;
  businessType?: string | null;
  code?: string | null;
  phone?: string | null;
}

export interface TenantInfoResponse {
  success: boolean;
  tenant: TenantInfo | null;
  error?: string;
}

/**
 * Single reactive source of truth for tenant localization / region settings.
 * Modules (POS, invoicing, quotations, cash book, ...) inject this and read the
 * signals so that changing the Operating Country / Legal Tax Framework in
 * Settings > Tenant & Business Profile updates the whole app without a reload.
 */
@Injectable({ providedIn: 'root' })
export class TenantSettingsService {
  private http = inject(HttpClient);
  private url = '/settings/tenant';

  // Reactive region / tax framework
  readonly currencySymbol = signal('SAR');
  readonly currencyCode = signal('SAR');
  readonly taxRate = signal(15); // percentage, e.g. 15 for VAT
  readonly taxType = signal('VAT');
  readonly timezone = signal('Asia/Riyadh');
  readonly dateFormat = signal('YYYY-MM-DD');
  readonly countryCode = signal('SA');
  readonly decimalPlaces = signal(2);

  // Business identity
  readonly tenantName = signal('');
  readonly vatNumber = signal('');
  readonly logoUrl = signal<string | null>(null);
  readonly tenantEmail = signal('');
  readonly tenantPhone = signal('');
  readonly tenantAddress = signal('');
  readonly loaded = signal(false);

  getTenant(): Observable<TenantInfoResponse> {
    return this.http.get<TenantInfoResponse>(this.url);
  }

  /** Fetch and apply the latest tenant settings (called once on app start). */
  load(): Observable<TenantInfoResponse> {
    return this.getTenant().pipe(tap(res => this.apply(res.tenant)));
  }

  /** Re-fetch and apply (fire-and-forget). */
  refresh(): void {
    this.load().subscribe();
  }

  updateTenant(payload: Partial<TenantInfo>): Observable<TenantInfoResponse> {
    return this.http.put<TenantInfoResponse>(this.url, payload).pipe(tap(res => this.apply(res.tenant)));
  }

  private apply(t: TenantInfo | null): void {
    if (!t) return;
    this.currencySymbol.set(t.currencySymbol || 'SAR');
    this.currencyCode.set(t.currencyCode || 'SAR');
    this.taxRate.set(typeof t.taxRate === 'number' ? t.taxRate : 15);
    this.taxType.set(t.taxType || 'VAT');
    this.timezone.set(t.timezone || 'Asia/Riyadh');
    this.dateFormat.set(t.dateFormat || 'YYYY-MM-DD');
    this.countryCode.set(t.countryCode || 'SA');
    this.decimalPlaces.set(t.decimalPlaces ?? 2);
    this.tenantName.set(t.name || '');
    this.vatNumber.set(t.vatNumber || '');
    this.logoUrl.set(t.logoUrl || null);
    this.tenantEmail.set(t.email || '');
    this.tenantPhone.set(t.phone || '');
    this.tenantAddress.set(t.address || '');
    this.loaded.set(true);
  }
}
