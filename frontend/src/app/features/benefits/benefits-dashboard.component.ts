import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { BenefitsService, Loan, apiError } from '../../core/services/benefits.service';

@Component({
  selector: 'app-benefits-dashboard',
  imports: [RouterLink, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div>
        <h1>Staff Benefit Management</h1>
        <p>Employee loans, approvals, repayments and provident fund at a glance.</p>
      </div>
      <div class="bn-actions">
        <a class="bn-btn primary" routerLink="/benefits/apply"><i class="pi pi-plus" aria-hidden="true"></i> Apply for loan</a>
        <a class="bn-btn" routerLink="/benefits/approvals"><i class="pi pi-check-square" aria-hidden="true"></i> Approvals ({{ pending().length }})</a>
        <a class="bn-btn" routerLink="/benefits/reports"><i class="pi pi-file-excel" aria-hidden="true"></i> Reports</a>
      </div>
    </div>

    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }

    <div class="bn-kpis">
      <div class="bn-kpi"><div class="label">Awaiting approval</div><div class="value">{{ pending().length }}</div><div class="sub">{{ sum(pending(), 'principal') | number:'1.2-2' }} requested</div></div>
      <div class="bn-kpi"><div class="label">Approved, not disbursed</div><div class="value">{{ byStatus('APPROVED').length }}</div><div class="sub">{{ sum(byStatus('APPROVED'), 'principal') | number:'1.2-2' }}</div></div>
      <div class="bn-kpi"><div class="label">Running loans</div><div class="value">{{ running().length }}</div><div class="sub">{{ sum(running(), 'emi') | number:'1.2-2' }} monthly EMI</div></div>
      <div class="bn-kpi"><div class="label">Outstanding</div><div class="value">{{ sum(running(), 'outstanding') | number:'1.2-2' }}</div><div class="sub">{{ sum(running(), 'paid_amount') | number:'1.2-2' }} recovered</div></div>
      <div class="bn-kpi"><div class="label">Settled</div><div class="value">{{ byStatus('SETTLED').length }}</div><div class="sub">fully repaid</div></div>
    </div>

    <section class="bn-card">
      <h2><i class="pi pi-chart-pie" aria-hidden="true"></i> Outstanding by loan type</h2>
      @if (byType().length) {
        <div class="bn-table-wrap"><table class="bn-table">
          <thead><tr><th>Loan type</th><th class="num">Running</th><th class="num">Disbursed</th><th class="num">Recovered</th><th class="num">Outstanding</th></tr></thead>
          <tbody>
            @for (t of byType(); track t.name) {
              <tr><td>{{ t.name }}</td><td class="num">{{ t.count }}</td><td class="num">{{ t.principal | number:'1.2-2' }}</td><td class="num">{{ t.paid | number:'1.2-2' }}</td><td class="num">{{ t.outstanding | number:'1.2-2' }}</td></tr>
            }
          </tbody>
        </table></div>
      } @else { <div class="bn-empty">No running loans yet.</div> }
    </section>

    <section class="bn-card">
      <h2><i class="pi pi-history" aria-hidden="true"></i> Latest applications</h2>
      @if (loading()) { <div class="bn-empty">Loading...</div> }
      @else if (!loans().length) { <div class="bn-empty">No loans yet. <a routerLink="/benefits/apply">Create the first application</a>.</div> }
      @else {
        <div class="bn-table-wrap"><table class="bn-table">
          <thead><tr><th>Loan no</th><th>Employee</th><th>Type</th><th class="num">Amount</th><th>Status</th><th>Waiting on</th></tr></thead>
          <tbody>
            @for (l of loans().slice(0, 8); track l.id) {
              <tr><td><a [routerLink]="['/benefits/loans', l.id]">{{ l.loan_no }}</a></td><td>{{ l.first_name }} {{ l.last_name }}</td><td>{{ l.type_name }}</td>
                <td class="num">{{ l.principal | number:'1.2-2' }}</td><td><span class="bn-badge" [class]="'bn-badge ' + l.status">{{ l.status }}</span></td><td>{{ l.pending_role || '-' }}</td></tr>
            }
          </tbody>
        </table></div>
      }
    </section>
  </div>
  `,
})
export class BenefitsDashboardComponent implements OnInit {
  private api = inject(BenefitsService);
  loans = signal<Loan[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);

  pending = computed(() => this.byStatus('PENDING'));
  running = computed(() => this.byStatus('DISBURSED'));
  byType = computed(() => {
    const m = new Map<string, { name: string; count: number; principal: number; paid: number; outstanding: number }>();
    for (const l of this.running()) {
      const k = l.type_name || 'Loan';
      const e = m.get(k) ?? { name: k, count: 0, principal: 0, paid: 0, outstanding: 0 };
      e.count++; e.principal += l.principal; e.paid += l.paid_amount; e.outstanding += l.outstanding;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.outstanding - a.outstanding);
  });

  ngOnInit() {
    this.api.loans().subscribe({
      next: l => { this.loans.set(l); this.loading.set(false); },
      error: e => { this.error.set(apiError(e)); this.loading.set(false); },
    });
  }

  byStatus(s: string) { return this.loans().filter(l => l.status === s); }
  sum(list: Loan[], k: 'principal' | 'emi' | 'outstanding' | 'paid_amount') { return list.reduce((a, l) => a + (Number(l[k]) || 0), 0); }
}
