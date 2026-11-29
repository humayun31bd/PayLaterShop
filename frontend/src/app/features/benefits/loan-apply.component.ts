import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, switchMap, catchError, of } from 'rxjs';
import { BenefitsService, LoanType, Preview, apiError } from '../../core/services/benefits.service';
import { HrService, Employee } from '../../core/services/hr.service';

/** Requirement 1 + 3 + 11: online application with live policy check and automatic calculation. */
@Component({
  selector: 'app-loan-apply',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe, RouterLink],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Apply for a Staff Loan <app-help-link topic="loan-apply" /></h1><p>Fill in the request. Eligibility and the repayment schedule are calculated automatically from the loan policy.</p></div>
      <div class="bn-actions"><a class="bn-btn" routerLink="/benefits/loans">Back to loans</a></div>
    </div>

    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }

    <section class="bn-card">
      <h2><i class="pi pi-user" aria-hidden="true"></i> 1. Applicant and loan</h2>
      <div class="bn-grid">
        <div class="bn-field">
          <label for="a-emp">Employee *</label>
          <select id="a-emp" [(ngModel)]="employeeId" (ngModelChange)="changed()">
            <option value="">Select employee</option>
            @for (e of employees(); track e.id) { <option [value]="e.id">{{ e.firstName }} {{ e.lastName }}{{ e.departmentName ? ' - ' + e.departmentName : '' }}</option> }
          </select>
        </div>
        <div class="bn-field">
          <label for="a-type">Loan type *</label>
          <select id="a-type" [(ngModel)]="loanTypeId" (ngModelChange)="changed()">
            <option value="">Select loan type</option>
            @for (t of activeTypes(); track t.id) { <option [value]="t.id">{{ t.name }}</option> }
          </select>
          @if (selectedType(); as t) { <span class="hint">{{ t.description }}</span> }
        </div>
        <div class="bn-field">
          <label for="a-amt">Amount *</label>
          <input id="a-amt" type="number" min="1" step="0.01" [(ngModel)]="amount" (ngModelChange)="changed()" />
        </div>
        <div class="bn-field">
          <label for="a-inst">Installments (months) *</label>
          <input id="a-inst" type="number" min="1" step="1" [(ngModel)]="installments" (ngModelChange)="changed()" />
          @if (selectedType(); as t) { <span class="hint">Maximum {{ t.max_installments }}</span> }
        </div>
        <div class="bn-field">
          <label for="a-due">First installment date</label>
          <input id="a-due" type="date" [(ngModel)]="firstDueDate" (ngModelChange)="changed()" />
          <span class="hint">Default: 1st of next month</span>
        </div>
        <div class="bn-field full">
          <label for="a-purpose">Purpose</label>
          <textarea id="a-purpose" rows="2" [(ngModel)]="purpose" maxlength="500"></textarea>
        </div>
      </div>
    </section>

    @if (selectedType(); as t) {
      <section class="bn-card">
        <h2><i class="pi pi-shield" aria-hidden="true"></i> 2. Loan policy</h2>
        <div class="bn-grid">
          <div><span class="muted">Interest</span><br /><b>{{ t.interest_rate }}% {{ t.interest_method }}</b></div>
          <div><span class="muted">Amount range</span><br /><b>{{ t.min_amount | number }} - {{ t.max_amount ? (t.max_amount | number) : 'no cap' }}</b></div>
          <div><span class="muted">Salary cap</span><br /><b>{{ t.max_salary_multiple ? t.max_salary_multiple + ' x basic' : 'none' }}</b></div>
          <div><span class="muted">Min. service</span><br /><b>{{ t.min_service_months }} months</b></div>
          <div><span class="muted">Max EMI</span><br /><b>{{ t.max_emi_percent_of_basic ? t.max_emi_percent_of_basic + '% of basic' : 'no cap' }}</b></div>
          <div><span class="muted">Approval path</span><br /><b>{{ path(t) }}</b></div>
        </div>
      </section>
    }

    <section class="bn-card" aria-live="polite">
      <h2><i class="pi pi-calculator" aria-hidden="true"></i> 3. Automatic calculation</h2>
      @if (calculating()) { <div class="bn-empty">Calculating...</div> }
      @else if (!preview()) { <div class="bn-empty">Choose an employee, loan type, amount and installments.</div> }
      @else if (preview(); as p) {
        @if (p.eligible) {
          <div class="bn-alert success"><i class="pi pi-check-circle" aria-hidden="true"></i> Eligible under the {{ p.loanType.name }} policy.</div>
        } @else {
          <div class="bn-alert error" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i>
            <div><b>Not eligible:</b><ul>@for (v of p.violations; track v) { <li>{{ v }}</li> }</ul></div></div>
        }
        <div class="bn-kpis" style="margin-top: 0.75rem">
          <div class="bn-kpi"><div class="label">Monthly installment</div><div class="value">{{ p.calculation.emi | number:'1.2-2' }}</div></div>
          <div class="bn-kpi"><div class="label">Total interest</div><div class="value">{{ p.calculation.totalInterest | number:'1.2-2' }}</div></div>
          <div class="bn-kpi"><div class="label">Total payable</div><div class="value">{{ p.calculation.totalPayable | number:'1.2-2' }}</div></div>
          <div class="bn-kpi"><div class="label">Basic salary</div><div class="value">{{ p.basicSalary | number:'1.2-2' }}</div><div class="sub">{{ p.serviceMonths }} months service</div></div>
          @if (p.pfAvailable !== null) { <div class="bn-kpi"><div class="label">PF available</div><div class="value">{{ p.pfAvailable | number:'1.2-2' }}</div></div> }
        </div>
        <details style="margin-top: 0.75rem">
          <summary>Repayment schedule ({{ p.calculation.schedule.length }} installments)</summary>
          <div class="bn-table-wrap" style="margin-top: 0.5rem"><table class="bn-table">
            <thead><tr><th>#</th><th>Due date</th><th class="num">Opening</th><th class="num">Principal</th><th class="num">Interest</th><th class="num">Installment</th></tr></thead>
            <tbody>@for (l of p.calculation.schedule; track l.installmentNo) {
              <tr><td>{{ l.installmentNo }}</td><td>{{ l.dueDate }}</td><td class="num">{{ l.openingBalance | number:'1.2-2' }}</td><td class="num">{{ l.principal | number:'1.2-2' }}</td><td class="num">{{ l.interest | number:'1.2-2' }}</td><td class="num">{{ l.amount | number:'1.2-2' }}</td></tr>
            }</tbody>
          </table></div>
        </details>
      }
    </section>

    <div class="bn-actions" style="justify-content: flex-end">
      <button type="button" class="bn-btn primary" [disabled]="!canSubmit()" (click)="submit()">
        @if (saving()) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> Submitting... } @else { <i class="pi pi-send" aria-hidden="true"></i> Submit application }
      </button>
    </div>
  </div>
  `,
})
export class LoanApplyComponent implements OnInit {
  private api = inject(BenefitsService);
  private hr = inject(HrService);
  private router = inject(Router);

  employees = signal<Employee[]>([]);
  types = signal<LoanType[]>([]);
  preview = signal<Preview | null>(null);
  calculating = signal(false);
  saving = signal(false);
  error = signal<string | null>(null);

  employeeId = '';
  loanTypeId = '';
  amount: number | null = null;
  installments: number | null = 12;
  firstDueDate = '';
  purpose = '';

  private calc$ = new Subject<void>();
  private tick = signal(0);

  activeTypes = computed(() => this.types().filter(t => t.is_active));
  selectedType = computed(() => { this.tick(); return this.types().find(t => t.id === this.loanTypeId) ?? null; });
  canSubmit = computed(() => !!this.preview()?.eligible && !this.saving() && !this.calculating());

  ngOnInit() {
    this.hr.getEmployees().subscribe({ next: e => this.employees.set(e.filter(x => x.status === 'ACTIVE')) });
    this.api.loanTypes().subscribe({ next: t => this.types.set(t), error: e => this.error.set(apiError(e)) });
    this.calc$.pipe(
      debounceTime(350),
      switchMap(() => {
        if (!this.employeeId || !this.loanTypeId || !(Number(this.amount) > 0) || !(Number(this.installments) >= 1)) {
          this.calculating.set(false);
          return of(null);
        }
        return this.api.preview(this.input()).pipe(catchError(e => { this.error.set(apiError(e)); return of(null); }));
      })
    ).subscribe(p => { this.preview.set(p); this.calculating.set(false); });
  }

  changed() {
    this.tick.update(v => v + 1);
    this.error.set(null);
    this.calculating.set(true);
    this.calc$.next();
  }

  path(t: LoanType) {
    try { return (JSON.parse(t.approval_path) as string[]).map(s => s.replace('_', ' ')).join(' > '); } catch { return t.approval_path; }
  }

  private input() {
    return {
      employeeId: this.employeeId, loanType: this.loanTypeId, amount: Number(this.amount), installments: Number(this.installments),
      firstDueDate: this.firstDueDate || undefined, purpose: this.purpose.trim() || undefined,
    };
  }

  submit() {
    if (!this.canSubmit()) return;
    this.saving.set(true);
    this.api.apply(this.input()).subscribe({
      next: loan => { this.saving.set(false); void this.router.navigate(['/benefits/loans', loan.id], { queryParams: { created: 1 } }); },
      error: e => { this.saving.set(false); this.error.set(apiError(e)); },
    });
  }
}
