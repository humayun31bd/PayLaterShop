import { Component, computed, inject, input, signal, effect } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SupplierOpsService, SupplierAgingResponse } from '../../../core/services/supplier-ops.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

interface AgingCard {
  title: string;
  amount: number;
  color: string;
  icon: string;
}

/** Port of Flutter SupplierDetailScreen: profile + AP aging matrix + bills / banking tabs. */
@Component({
  selector: 'app-supplier-detail',
  imports: [DecimalPipe, ButtonModule],
  templateUrl: './supplier-detail.component.html',
  styleUrls: ['./supplier-detail.component.scss']
})
export class SupplierDetailComponent {
  private ops = inject(SupplierOpsService);
  private router = inject(Router);
  tenantSettings = inject(TenantSettingsService);

  /** Route param :id (requires withComponentInputBinding) */
  readonly id = input<string>('');

  readonly data = signal<SupplierAgingResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly activeTab = signal<'bills' | 'banking'>('bills');

  readonly supplier = computed(() => this.data()?.supplier ?? null);
  readonly supplierName = computed(() => this.supplier()?.name || 'Supplier');
  readonly initial = computed(() => this.supplierName().substring(0, 1).toUpperCase());
  readonly category = computed(() => this.supplier()?.category || 'MERCHANDISE');
  readonly tier = computed(() => this.supplier()?.supplierTier || 'TIER_2_STANDARD');
  readonly terms = computed(() => this.supplier()?.paymentTerms || 'NET_30');
  readonly hasVat = computed(() => !!this.supplier()?.vatNumber);
  readonly bills = computed(() => this.data()?.bills ?? []);

  readonly tierChip = computed(() => {
    const t = this.tier();
    if (t === 'TIER_1_PREFERRED') return { label: 'Tier 1 Preferred ⭐', color: '#F59E0B' };
    if (t === 'TIER_3_TRIAL') return { label: 'Tier 3 Trial', color: '#64748B' };
    return { label: 'Tier 2 Standard', color: '#3B82F6' };
  });

  readonly agingCards = computed<AgingCard[]>(() => {
    const s = this.data()?.agingSummary;
    return [
      { title: 'Total AP Balance', amount: s?.totalPayable ?? 0, color: '#4361EE', icon: 'pi-wallet' },
      { title: '0–30 Days (Current)', amount: s?.current0to30 ?? 0, color: '#10B981', icon: 'pi-check-circle' },
      { title: '31–60 Days Overdue', amount: s?.days31to60 ?? 0, color: '#F59E0B', icon: 'pi-clock' },
      { title: '61–90 Days Overdue', amount: s?.days61to90 ?? 0, color: '#F97316', icon: 'pi-exclamation-triangle' },
      { title: '90+ Days (Critical)', amount: s?.days90Plus ?? 0, color: '#EF4444', icon: 'pi-exclamation-circle' },
    ];
  });

  readonly bankingInfo = computed(() => [
    { label: 'Banking & IBAN Details', value: this.supplier()?.bankDetails || 'Not provided', icon: 'pi-building-columns' },
    { label: 'Credit & Payment Terms', value: this.terms(), icon: 'pi-money-bill' },
    { label: 'Business Category', value: this.category(), icon: 'pi-shop' },
    { label: 'Vendor Tier Rating', value: this.tier(), icon: 'pi-star' },
  ]);

  constructor() {
    effect(() => {
      const id = this.id();
      if (id) this.load(id);
    });
  }

  refresh(): void {
    const id = this.id();
    if (id) this.load(id);
  }

  private load(id: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.ops.getSupplierAging(id).subscribe({
      next: (d) => {
        this.data.set(d);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        const msg = (e as { error?: { error?: string }; message?: string })?.error?.error ?? (e as Error)?.message ?? 'Unknown error';
        this.error.set(msg);
        this.loading.set(false);
      },
    });
  }

  dateOnly(v: string | null): string {
    return v ? String(v).substring(0, 10) : '-';
  }

  editProfile(): void {
    // The suppliers list hosts the edit dialog.
    this.router.navigate(['/suppliers']);
  }

  back(): void {
    this.router.navigate(['/suppliers']);
  }
}
