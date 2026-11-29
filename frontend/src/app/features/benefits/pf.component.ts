import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BenefitsService, Report, apiError } from '../../core/services/benefits.service';
import { HrService, Employee } from '../../core/services/hr.service';
import { AuthService } from '../../core/services/auth.service';

/** Provident Fund: settings, monthly contributions, opening balances/withdrawals, member balances. */
@Component({
  selector: 'app-pf',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar"><div><h1>Provident Fund (PF) <app-help-link topic="pf" /></h1><p>Contribution rates, monthly posting, member balances and PF loans.</p></div></div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    <div class="bn-kpis">
      <div class="bn-kpi"><div class="label">Members</div><div class="value">{{ report()?.totals?.['employees'] ?? 0 }}</div></div>
      <div class="bn-kpi"><div class="label">Total fund</div><div class="value">{{ (report()?.totals?.['total_fund'] ?? 0) | number:'1.2-2' }}</div></div>
      <div class="bn-kpi"><div class="label">PF loans outstanding</div><div class="value">{{ (report()?.totals?.['pf_loan_outstanding'] ?? 0) | number:'1.2-2' }}</div></div>
      <div class="bn-kpi"><div class="label">Available balance</div><div class="value">{{ (report()?.totals?.['available_balance'] ?? 0) | number:'1.2-2' }}</div></div>
    </div>

    @if (isAdmin()) {
      <section class="bn-card">
        <h2><i class="pi pi-cog" aria-hidden="true"></i> PF settings</h2>
        <div class="bn-grid">
          <div class="bn-field"><label for="pf-ee">Employee contribution (% of basic)</label><input id="pf-ee" type="number" min="0" max="100" step="0.5" [(ngModel)]="settings.employee_rate" /></div>
          <div class="bn-field"><label for="pf-er">Employer contribution (% of basic)</label><input id="pf-er" type="number" min="0" max="100" step="0.5" [(ngModel)]="settings.employer_rate" /></div>
          <div class="bn-field"><label for="pf-int">Interest credited (% per year)</label><input id="pf-int" type="number" min="0" max="100" step="0.25" [(ngModel)]="settings.interest_rate" /></div>
          <div class="bn-field"><label for="pf-v">Vesting (months)</label><input id="pf-v" type="number" min="0" [(ngModel)]="settings.vesting_months" /></div>
        </div>
        <div class="bn-actions" style="margin-top: 0.75rem"><button type="button" class="bn-btn primary" (click)="saveSettings()">Save settings</button></div>
      </section>

      <section class="bn-card">
        <h2><i class="pi pi-calendar-plus" aria-hidden="true"></i> Post monthly contributions</h2>
        <div class="bn-filters">
          <div class="bn-field"><label for="pf-period">Month</label><input id="pf-period" type="month" [(ngModel)]="period" /></div>
          <button type="button" class="bn-btn primary" [disabled]="!period || busy()" (click)="postContributions()">Post employee + employer contributions</button>
        </div>
        <p class="hint muted">Posts {{ settings.employee_rate }}% + {{ settings.employer_rate }}% of basic salary for every active employee. Each month can be posted once.</p>
      </section>

      <section class="bn-card">
        <h2><i class="pi pi-plus-circle" aria-hidden="true"></i> Member transaction</h2>
        <div class="bn-grid">
          <div class="bn-field"><label for="pf-emp">Employee</label><select id="pf-emp" [(ngModel)]="txn.employeeId"><option value="">Select</option>@for (e of employees(); track e.id) { <option [value]="e.id">{{ e.firstName }} {{ e.lastName }}</option> }</select></div>
          <div class="bn-field"><label for="pf-type">Type</label><select id="pf-type" [(ngModel)]="txn.type"><option value="OPENING">Opening balance</option><option value="INTEREST">Interest credit</option><option value="WITHDRAWAL">Withdrawal</option><option value="EMPLOYEE_CONTRIBUTION">Employee contribution</option><option value="EMPLOYER_CONTRIBUTION">Employer contribution</option></select></div>
          <div class="bn-field"><label for="pf-amt">Amount</label><input id="pf-amt" type="number" min="0.01" step="0.01" [(ngModel)]="txn.amount" /></div>
          <div class="bn-field"><label for="pf-ref">Reference</label><input id="pf-ref" [(ngModel)]="txn.reference" /></div>
        </div>
        <div class="bn-actions" style="margin-top: 0.75rem"><button type="button" class="bn-btn primary" [disabled]="!txn.employeeId || !(txn.amount > 0) || busy()" (click)="addTxn()">Post transaction</button></div>
      </section>
    }

    <section class="bn-card">
      <h2><i class="pi pi-users" aria-hidden="true"></i> Member balances</h2>
      <div class="bn-table-wrap"><table class="bn-table">
        <thead><tr><th>Employee</th><th>Department</th><th class="num">Own</th><th class="num">Company</th><th class="num">Interest</th><th class="num">Total fund</th><th class="num">PF loan out.</th><th class="num">Available</th></tr></thead>
        <tbody>@for (r of report()?.rows ?? []; track $index) {
          <tr><td>{{ r['employee'] }}</td><td>{{ r['department'] || '-' }}</td><td class="num">{{ num(r['employee_contribution']) | number:'1.2-2' }}</td><td class="num">{{ num(r['employer_contribution']) | number:'1.2-2' }}</td>
            <td class="num">{{ num(r['interest']) | number:'1.2-2' }}</td><td class="num">{{ num(r['total_fund']) | number:'1.2-2' }}</td><td class="num">{{ num(r['pf_loan_outstanding']) | number:'1.2-2' }}</td><td class="num">{{ num(r['available_balance']) | number:'1.2-2' }}</td></tr>
        } @empty { <tr><td colspan="8" class="bn-empty">No PF members yet. Post contributions or opening balances.</td></tr> }</tbody>
      </table></div>
    </section>
  </div>
  `,
})
export class PfComponent implements OnInit {
  private api = inject(BenefitsService);
  private hr = inject(HrService);
  private auth = inject(AuthService);
  employees = signal<Employee[]>([]);
  report = signal<Report | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  settings = { employee_rate: 10, employer_rate: 10, interest_rate: 0, vesting_months: 24 };
  period = new Date().toISOString().slice(0, 7);
  txn = { employeeId: '', type: 'OPENING', amount: 0, reference: '' };
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));

  ngOnInit() {
    this.api.pf().subscribe({ next: r => (this.settings = { ...this.settings, ...(r.settings as Partial<typeof this.settings>) }) });
    this.hr.getEmployees().subscribe({ next: e => this.employees.set(e.filter(x => x.status === 'ACTIVE')) });
    this.loadReport();
  }
  loadReport() { this.api.report('pf-status').subscribe({ next: r => this.report.set(r), error: e => this.error.set(apiError(e)) }); }
  num(v: unknown) { return Number(v) || 0; }

  private done(msg: string) { this.busy.set(false); this.flash.set(msg); this.error.set(null); this.loadReport(); }
  private fail(e: unknown) { this.busy.set(false); this.flash.set(null); this.error.set(apiError(e)); }

  saveSettings() { this.busy.set(true); this.api.savePf(this.settings).subscribe({ next: () => this.done('PF settings saved.'), error: e => this.fail(e) }); }
  postContributions() {
    this.busy.set(true);
    this.api.pfPost({ action: 'post-contributions', period: this.period }).subscribe({
      next: r => this.done(`Posted PF for ${r['period']}: ${r['employees']} employees, total ${r['total']}.`), error: e => this.fail(e),
    });
  }
  addTxn() {
    this.busy.set(true);
    this.api.pfPost({ action: 'transaction', ...this.txn }).subscribe({
      next: r => { this.txn = { employeeId: '', type: 'OPENING', amount: 0, reference: '' }; this.done(`Posted. New balance ${r['balance']}.`); }, error: e => this.fail(e),
    });
  }
}
