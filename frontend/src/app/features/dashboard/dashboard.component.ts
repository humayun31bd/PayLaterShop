import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute } from '@angular/router';
import { DashboardService, DashboardStats, RecentActivityItem } from '../../core/services/dashboard.service';
import { ModuleService } from '../../core/services/module.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss']
})
export class DashboardComponent implements OnInit {
  private dashboardService = inject(DashboardService);
  private route = inject(ActivatedRoute);
  modules = inject(ModuleService);
  tenantSettings = inject(TenantSettingsService);

  /** Set when the module guard redirected here from a page of a disabled module. */
  disabledModuleNotice = signal<string | null>(null);

  canOpen(route: string): boolean {
    return this.modules.isRouteEnabled(route);
  }

  stats = signal<DashboardStats>({
    totalRevenue: 0,
    invoicesCleared: 0,
    overdueAmount: 0,
    totalCashOnHand: 0,
    isZatcaHealthy: true,
    recentActivity: []
  });

  isLoading = signal(true);
  selectedActivity = signal<RecentActivityItem | null>(null);
  showDetailModal = signal(false);

  // Liquidity health ratio
  liquidityRatio = computed(() => {
    const rev = this.stats().totalRevenue;
    const cash = this.stats().totalCashOnHand;
    if (rev <= 0) return 72; // default visual representation
    return Math.min(100, Math.round((cash / rev) * 100));
  });

  ngOnInit() {
    this.route.queryParamMap.subscribe(p => this.disabledModuleNotice.set(p.get('moduleDisabled')));
    this.loadStats();
  }

  loadStats() {
    this.isLoading.set(true);
    this.dashboardService.getDashboardStats().subscribe({
      next: (data) => {
        this.stats.set(data);
        this.isLoading.set(false);
      },
      error: () => {
        this.isLoading.set(false);
      }
    });
  }

  openActivityDetail(item: RecentActivityItem) {
    this.selectedActivity.set(item);
    this.showDetailModal.set(true);
  }

  closeModal() {
    this.showDetailModal.set(false);
  }
}
