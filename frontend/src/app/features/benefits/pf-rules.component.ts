import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CpfService, PfRule, GratuityRule, VestingStep, vestingOf } from '../../core/services/cpf.service';
import { apiError } from '../../core/services/benefits.service';
import { AuthService } from '../../core/services/auth.service';

type RuleDraft = Omit<PfRule, 'id' | 'vesting' | 'updated_by' | 'updated_at' | 'synthesized' | 'auto_enroll' | 'employer_matches_voluntary'> & { vesting: VestingStep[]; auto_enroll: boolean; employer_matches_voluntary: boolean };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** CPF 1 + 2: PF contribution rules and fund policy rules (versioned by effective date) plus gratuity rule. */
@Component({
  selector: 'app-pf-rules',
  imports: [HelpLinkComponent, FormsModule],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>PF Rules &amp; Policy <app-help-link topic="pf-rules" /></h1><p>Contribution rules and fund policy of the Contributory Provident Fund. A new version applies from its effective date; older periods keep their own rule.</p></div>
      @if (isAdmin()) { <div class="bn-actions"><button type="button" class="bn-btn primary" (click)="edit()"><i class="pi pi-plus" aria-hidden="true"></i> New rule version</button></div> }
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    @if (current(); as c) {
      <section class="bn-card">
        <h2><i class="pi pi-verified" aria-hidden="true"></i> Rule in force today {{ c.synthesized ? '(legacy PF settings, no CPF rule yet)' : 'since ' + c.effective_from }}</h2>
        <div class="bn-grid">
          <div><span class="muted">Contribution</span><br /><b>{{ c.employee_rate }}% employee + {{ c.employer_rate }}% employer of {{ c.contribution_basis === 'GROSS' ? 'gross salary' : 'basic salary' }}</b></div>
          <div><span class="muted">Eligibility</span><br /><b>{{ c.eligibility_months }} months service, {{ c.auto_enroll ? 'auto-enrol' : 'manual enrolment' }}</b></div>
          <div><span class="muted">Voluntary rate</span><br /><b>{{ c.max_employee_rate ? c.min_employee_rate + '% - ' + c.max_employee_rate + '%' : 'not allowed' }}</b></div>
          <div><span class="muted">Profit</span><br /><b>{{ c.default_profit_rate }}% on {{ methodLabel(c.profit_method) }}, FY starts {{ month(c.fiscal_year_start_month) }}</b></div>
          <div><span class="muted">Vesting (company share)</span><br /><b>{{ vestingText(c) }}</b></div>
          <div><span class="muted">Forfeiture / withdrawal</span><br /><b>to {{ c.forfeiture_to === 'FUND' ? 'fund' : 'company' }}, withdraw up to {{ c.withdrawal_max_percent || 0 }}% of own fund</b></div>
          <div><span class="muted">Trustee signatures</span><br /><b>{{ c.min_signatures ? c.min_signatures + ' to approve profit' : 'not required to post profit' }}</b></div>
        </div>
      </section>
    }

    <section class="bn-card">
      <h2><i class="pi pi-history" aria-hidden="true"></i> Rule versions</h2>
      <div class="bn-table-wrap"><table class="bn-table">
        <thead><tr><th>Effective from</th><th>Basis</th><th class="num">Emp. %</th><th class="num">Comp. %</th><th>Voluntary</th><th class="num">Eligibility</th><th>Profit</th><th>Vesting</th><th class="num">Signatures</th><th>Updated by</th><th></th></tr></thead>
        <tbody>@for (r of rules(); track r.id) {
          <tr><td>{{ r.effective_from }}</td><td>{{ r.contribution_basis }}</td><td class="num">{{ r.employee_rate }}</td><td class="num">{{ r.employer_rate }}</td>
            <td>{{ r.max_employee_rate ? r.min_employee_rate + '-' + r.max_employee_rate + '%' : '-' }}</td><td class="num">{{ r.eligibility_months }} m</td>
            <td>{{ r.default_profit_rate }}% {{ methodLabel(r.profit_method) }}</td><td>{{ vestingText(r) }}</td><td class="num">{{ r.min_signatures }}</td>
            <td class="muted">{{ r.updated_by || '-' }}</td>
            <td>@if (isAdmin()) { <button type="button" class="bn-btn sm" (click)="edit(r)">Edit</button> <button type="button" class="bn-btn sm danger" (click)="remove(r)">Delete</button> }</td></tr>
        } @empty { <tr><td colspan="11" class="bn-empty">No CPF rule yet. Contributions use the basic PF settings until you add one.</td></tr> }</tbody>
      </table></div>
    </section>

    <section class="bn-card">
      <h2><i class="pi pi-gift" aria-hidden="true"></i> Gratuity rule (used on the PF + gratuity slip)</h2>
      <div class="bn-grid">
        <div class="bn-field"><label for="g-m">Method</label><select id="g-m" [(ngModel)]="g.method" [disabled]="!isAdmin()"><option value="SAUDI_EOSB">Saudi labour law EOSB (half month first 5 years, then full month)</option><option value="MONTHS_PER_YEAR">Fixed months per year of service</option></select></div>
        <div class="bn-field"><label for="g-b">Salary basis</label><select id="g-b" [(ngModel)]="g.basis" [disabled]="!isAdmin()"><option value="BASIC">Basic salary</option><option value="GROSS">Gross salary</option></select></div>
        @if (g.method === 'MONTHS_PER_YEAR') { <div class="bn-field"><label for="g-mpy">Months per year</label><input id="g-mpy" type="number" min="0" max="12" step="0.5" [(ngModel)]="g.months_per_year" [disabled]="!isAdmin()" /></div> }
        <div class="bn-field"><label for="g-min">Minimum service (years)</label><input id="g-min" type="number" min="0" step="0.5" [(ngModel)]="g.min_service_years" [disabled]="!isAdmin()" /></div>
        <div class="bn-field"><label for="g-max">Cap (months of salary, 0 = none)</label><input id="g-max" type="number" min="0" [(ngModel)]="g.max_months" [disabled]="!isAdmin()" /></div>
        <div class="bn-field"><label for="g-p">Partial years</label><select id="g-p" [(ngModel)]="g.partial_year" [disabled]="!isAdmin()"><option value="PRORATA">Pro-rata</option><option value="COMPLETED">Completed years only</option><option value="ROUND_6M">Round up from 6 months</option></select></div>
      </div>
      @if (isAdmin()) { <div class="bn-actions" style="margin-top: 0.75rem"><button type="button" class="bn-btn primary" (click)="saveGratuity()">Save gratuity rule</button></div> }
    </section>

    @if (draft(); as d) {
      <div class="bn-dialog-backdrop" (click)="draft.set(null)">
        <div class="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="rule-title" (click)="$event.stopPropagation()" style="width: min(860px, 100%)">
          <h2 id="rule-title">{{ editingId ? 'Edit' : 'New' }} PF rule version</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <h3 class="muted" style="font-size: 0.85rem; margin: 0 0 0.5rem">1. Contribution rules</h3>
          <div class="bn-grid">
            <div class="bn-field"><label for="r-eff">Effective from *</label><input id="r-eff" type="date" [(ngModel)]="d.effective_from" /></div>
            <div class="bn-field"><label for="r-basis">Contribution basis</label><select id="r-basis" [(ngModel)]="d.contribution_basis"><option value="BASIC">Basic salary</option><option value="GROSS">Gross (basic + allowances)</option></select></div>
            <div class="bn-field"><label for="r-ee">Employee rate %</label><input id="r-ee" type="number" min="0" max="100" step="0.5" [(ngModel)]="d.employee_rate" /></div>
            <div class="bn-field"><label for="r-er">Employer rate %</label><input id="r-er" type="number" min="0" max="100" step="0.5" [(ngModel)]="d.employer_rate" /></div>
            <div class="bn-field"><label for="r-vmin">Voluntary min %</label><input id="r-vmin" type="number" min="0" max="100" [(ngModel)]="d.min_employee_rate" /></div>
            <div class="bn-field"><label for="r-vmax">Voluntary max % (0 = fixed)</label><input id="r-vmax" type="number" min="0" max="100" [(ngModel)]="d.max_employee_rate" /></div>
            <div class="bn-field"><label for="r-cap">Monthly cap per side (0 = none)</label><input id="r-cap" type="number" min="0" [(ngModel)]="d.max_monthly_contribution" /></div>
            <div class="bn-field"><label for="r-elig">Eligibility (months of service)</label><input id="r-elig" type="number" min="0" [(ngModel)]="d.eligibility_months" /></div>
            <div class="bn-field"><label><input type="checkbox" [(ngModel)]="d.auto_enroll" /> Auto-enrol eligible staff</label>
              <label><input type="checkbox" [(ngModel)]="d.employer_matches_voluntary" /> Employer matches voluntary rate</label></div>
          </div>
          <h3 class="muted" style="font-size: 0.85rem; margin: 1rem 0 0.5rem">2. Fund policy rules</h3>
          <div class="bn-grid">
            <div class="bn-field"><label for="r-pm">Profit method</label><select id="r-pm" [(ngModel)]="d.profit_method"><option value="AVERAGE_BALANCE">Average monthly balance</option><option value="CLOSING_BALANCE">Closing balance</option><option value="OPENING_BALANCE">Opening balance</option></select></div>
            <div class="bn-field"><label for="r-pr">Default profit rate % / year</label><input id="r-pr" type="number" min="0" max="100" step="0.25" [(ngModel)]="d.default_profit_rate" /></div>
            <div class="bn-field"><label for="r-fy">Fiscal year starts</label><select id="r-fy" [(ngModel)]="d.fiscal_year_start_month">@for (m of months; track $index) { <option [ngValue]="$index + 1">{{ m }}</option> }</select></div>
            <div class="bn-field"><label for="r-ff">Forfeited share goes to</label><select id="r-ff" [(ngModel)]="d.forfeiture_to"><option value="FUND">The fund</option><option value="COMPANY">The company</option></select></div>
            <div class="bn-field"><label for="r-wd">In-service withdrawal (% of own fund)</label><input id="r-wd" type="number" min="0" max="100" [(ngModel)]="d.withdrawal_max_percent" /></div>
            <div class="bn-field"><label for="r-lm">PF loan limit (% of balance)</label><input id="r-lm" type="number" min="0" max="100" [(ngModel)]="d.loan_max_percent" /></div>
            <div class="bn-field"><label for="r-sig">Trustee signatures to approve profit (0 = none)</label><input id="r-sig" type="number" min="0" max="20" [(ngModel)]="d.min_signatures" /></div>
            <fieldset class="bn-field full" style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.6rem">
              <legend style="font-size: 0.8rem; font-weight: 600">Vesting schedule for the company share</legend>
              @for (s of d.vesting; track $index; let i = $index) {
                <div class="bn-actions" style="margin-bottom: 0.35rem">
                  <span class="muted">After</span><input type="number" min="0" step="0.5" style="width: 80px" [(ngModel)]="s.years" [attr.aria-label]="'Years for step ' + (i + 1)" />
                  <span class="muted">years</span><input type="number" min="0" max="100" style="width: 80px" [(ngModel)]="s.percent" [attr.aria-label]="'Percent for step ' + (i + 1)" />
                  <span class="muted">% vested</span>
                  <button type="button" class="bn-btn sm" [attr.aria-label]="'Remove step ' + (i + 1)" (click)="removeStep(i)">x</button>
                </div>
              }
              <button type="button" class="bn-btn sm" (click)="addStep()">Add step</button>
            </fieldset>
            <div class="bn-field full"><label for="r-notes">Notes / trust deed reference</label><input id="r-notes" [(ngModel)]="d.notes" /></div>
          </div>
          <div class="bn-dialog-actions">
            <button type="button" class="bn-btn" (click)="draft.set(null)">Cancel</button>
            <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="save()">Save rule</button>
          </div>
        </div>
      </div>
    }
  </div>
  `,
})
export class PfRulesComponent implements OnInit {
  private api = inject(CpfService);
  private auth = inject(AuthService);
  readonly months = MONTHS;
  rules = signal<PfRule[]>([]);
  current = signal<PfRule | null>(null);
  draft = signal<RuleDraft | null>(null);
  editingId: string | null = null;
  g: GratuityRule = { method: 'SAUDI_EOSB', basis: 'BASIC', months_per_year: 1, min_service_years: 0, max_months: 0, partial_year: 'PRORATA' };
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialogError = signal<string | null>(null);
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));

  ngOnInit() {
    this.load();
    this.api.gratuity().subscribe({ next: r => (this.g = { ...r.rule }) });
  }
  load() { this.api.rules().subscribe({ next: r => { this.rules.set(r.rules); this.current.set(r.current); }, error: e => this.error.set(apiError(e)) }); }

  month(m: number) { return MONTHS[(m || 1) - 1]; }
  methodLabel(m: string) { return ({ AVERAGE_BALANCE: 'average balance', CLOSING_BALANCE: 'closing balance', OPENING_BALANCE: 'opening balance' } as Record<string, string>)[m] ?? m; }
  vestingText(r: PfRule) { return vestingOf(r).map(s => `${s.years}y ${s.percent}%`).join(', ') || '-'; }

  edit(r?: PfRule) {
    this.editingId = r?.id ?? null;
    this.dialogError.set(null);
    const base: RuleDraft = r ? { ...r, vesting: vestingOf(r), auto_enroll: !!r.auto_enroll, employer_matches_voluntary: !!r.employer_matches_voluntary } : {
      effective_from: new Date().toISOString().slice(0, 10), eligibility_months: 3, auto_enroll: true, contribution_basis: 'BASIC', employee_rate: 10, employer_rate: 10,
      min_employee_rate: 0, max_employee_rate: 0, employer_matches_voluntary: false, max_monthly_contribution: 0, profit_method: 'AVERAGE_BALANCE', default_profit_rate: 8,
      fiscal_year_start_month: 1, vesting: [{ years: 0, percent: 0 }, { years: 3, percent: 50 }, { years: 5, percent: 100 }], forfeiture_to: 'FUND',
      withdrawal_max_percent: 0, loan_max_percent: 80, min_signatures: 2, notes: null,
    } as RuleDraft;
    this.draft.set({ ...base, vesting: base.vesting.map(s => ({ ...s })) });
  }
  addStep() { this.draft.update(d => d && { ...d, vesting: [...d.vesting, { years: (d.vesting.at(-1)?.years ?? 0) + 1, percent: 100 }] }); }
  removeStep(i: number) { this.draft.update(d => d && { ...d, vesting: d.vesting.filter((_, j) => j !== i) }); }

  save() {
    const d = this.draft();
    if (!d) return;
    this.busy.set(true);
    this.api.saveRule({ ...d }, this.editingId ?? undefined).subscribe({
      next: r => { this.busy.set(false); this.draft.set(null); this.flash.set(`Saved PF rule effective ${r.effective_from}.`); this.load(); },
      error: e => { this.busy.set(false); this.dialogError.set(apiError(e)); },
    });
  }
  remove(r: PfRule) {
    if (!confirm(`Delete the PF rule effective ${r.effective_from}? Periods after it will use the previous rule.`)) return;
    this.api.deleteRule(r.id).subscribe({ next: () => { this.flash.set('Rule deleted.'); this.load(); }, error: e => this.error.set(apiError(e)) });
  }
  saveGratuity() {
    this.api.saveGratuity(this.g).subscribe({ next: () => { this.flash.set('Gratuity rule saved.'); this.error.set(null); }, error: e => this.error.set(apiError(e)) });
  }
}
