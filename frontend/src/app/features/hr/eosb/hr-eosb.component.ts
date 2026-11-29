import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { HrService, Employee } from '../../../core/services/hr.service';
import { EosbService, EosbResult, EosbWageBasis, EosbRulesResponse } from '../../../core/services/eosb.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

const today = () => new Date().toISOString().slice(0, 10);

@Component({
  selector: 'app-hr-eosb',
  imports: [HelpLinkComponent, DecimalPipe, FormsModule, RouterLink],
  template: `
    <div class="eosb">
      <header class="eosb-head">
        <div>
          <h1>End of Service Benefits (EOSB) <app-help-link topic="eosb" /></h1>
          @if (rules(); as rr) {
            @if (rr.rules; as r) {
              <p><strong>{{ r.countryName }}</strong> · {{ r.law }} · <a routerLink="/settings/tenant">Change operating country</a></p>
              <p>{{ r.summary }}</p>
            } @else if (!$any(rr).countrySet) {
              <p class="alert warn">Your operating country is not set, so end of service cannot be calculated yet. <a routerLink="/settings/tenant">Set it in Settings &gt; Tenant &amp; Business Profile</a> (supported: {{ rr.supportedCountries.join(', ') }}).</p>
            } @else {
              <p class="alert warn">End of service rules are not available for your operating country ({{ rr.country }}). Supported: {{ rr.supportedCountries.join(', ') }}. <a routerLink="/settings/tenant">Change it in Settings &gt; Tenant Location &amp; Tax Compliance Standard</a>.</p>
            }
          } @else {
            <p>Loading labour law for your operating country...</p>
          }
        </div>
        @if (result()) { <button type="button" class="btn ghost" (click)="print()"><i class="pi pi-print"></i> Print</button> }
      </header>

      @if (rules()?.rules; as law) {
      <form class="card grid" (ngSubmit)="calculate()">
        <div class="fg wide">
          <label for="eosb-emp">Employee</label>
          @if (loadingEmployees()) {
            <p class="muted">Loading employees...</p>
          } @else {
            <select id="eosb-emp" name="emp" [ngModel]="employeeId()" (ngModelChange)="employeeId.set($event); unpaidEdited.set(false); result.set(null)">
              <option value="">Select employee...</option>
              @for (e of employees(); track e.id) {
                <option [value]="e.id">{{ e.firstName }} {{ e.lastName }}{{ e.status && e.status !== 'ACTIVE' ? ' - ' + e.status : '' }}</option>
              }
            </select>
          }
          @if (selected(); as s) {
            <small class="muted">Joined {{ s.joiningDate ? (s.joiningDate + '').slice(0, 10) : 'not set' }} · Basic {{ cur() }} {{ (+(s.basicSalary || 0)) | number:'1.2-2' }}</small>
          }
        </div>
        <div class="fg">
          <label for="eosb-end">Last working day</label>
          <input id="eosb-end" name="end" type="date" [ngModel]="endDate()" (ngModelChange)="endDate.set($event); result.set(null)" />
        </div>
        <div class="fg">
          <label for="eosb-reason">Reason for leaving</label>
          <select id="eosb-reason" name="reason" [ngModel]="reason()" (ngModelChange)="reason.set($event)">
            @for (o of law.reasons; track o.code) { <option [value]="o.code">{{ o.label }}</option> }
          </select>
        </div>
        <div class="fg">
          <label for="eosb-wage">Wage used</label>
          <select id="eosb-wage" name="wage" [ngModel]="wageBasis()" (ngModelChange)="wageBasis.set($event)">
            <option value="FULL_WAGE">Basic + allowances (actual wage)</option>
            <option value="BASIC">Basic salary only (per contract)</option>
          </select>
        </div>
        <div class="fg">
          <label for="eosb-unpaid">Unpaid leave days (excluded)</label>
          <input id="eosb-unpaid" name="unpaid" type="number" min="0" [ngModel]="unpaidDays()" (ngModelChange)="unpaidDays.set(+$event || 0); unpaidEdited.set(true)" aria-describedby="eosb-unpaid-hint" />
          <small id="eosb-unpaid-hint" class="muted">
            @if (unpaidLoading()) { Checking approved unpaid leave... }
            @else if (unpaidEdited()) { Entered manually. <button type="button" class="link" (click)="resetUnpaid()">Use approved leave ({{ unpaidFromLeave() }})</button> }
            @else { From approved Unpaid leave in HR &gt; Leaves. }
          </small>
        </div>
        @if (law.nationalsExcluded) {
          <label class="chk wide"><input type="checkbox" name="nat" [ngModel]="isNational()" (ngModelChange)="isNational.set($event)" /> Employee is a {{ law.countryName }} national (covered by social insurance instead of EOSB)</label>
        }
        @if (validation()) { <p class="alert warn wide" role="alert">{{ validation() }}</p> }
        @if (error()) { <p class="alert err wide" role="alert">{{ error() }}</p> }
        <div class="wide">
          <button type="submit" class="btn primary" [disabled]="calculating()">
            @if (calculating()) { <i class="pi pi-spin pi-spinner"></i> Calculating... } @else { <i class="pi pi-calculator"></i> Calculate EOSB }
          </button>
        </div>
      </form>
      }

      @if (result(); as r) {
        <section class="card result" aria-labelledby="eosb-res">
          <h2 id="eosb-res">{{ r.employeeName }}</h2>
          <p class="muted">{{ r.joiningDate }} to {{ r.endDate }} · {{ r.reasonLabel }} · {{ r.law }}</p>
          <dl>
            <div><dt>Service</dt><dd>{{ r.yearsOfService | number:'1.2-2' }} years ({{ r.serviceDays }} days){{ r.countedYears !== r.yearsOfService ? ' · counted ' + r.countedYears + ' years' : '' }}</dd></div>
            @if (r.unpaidLeaveDays) { <div><dt>Unpaid leave excluded</dt><dd>{{ r.unpaidLeaveDays }} days</dd></div> }
            <div><dt>Basic salary</dt><dd>{{ cur() }} {{ r.basicSalary | number:'1.2-2' }}</dd></div>
            <div><dt>Allowances</dt><dd>{{ cur() }} {{ r.allowances | number:'1.2-2' }}</dd></div>
            <div><dt>Monthly wage used ({{ r.wageBasis === 'BASIC' ? 'basic' : 'basic + allowances' }})</dt><dd>{{ cur() }} {{ r.wage | number:'1.2-2' }}</dd></div>
            <div><dt>Daily wage</dt><dd>{{ cur() }} {{ r.dailyWage | number:'1.2-2' }}</dd></div>
            @for (l of r.lines; track $index) {
              <div><dt>{{ l.label }}</dt><dd>{{ cur() }} {{ l.amount | number:'1.2-2' }}</dd></div>
            }
            <div class="sub"><dt>Full award</dt><dd>{{ cur() }} {{ r.fullAward | number:'1.2-2' }}</dd></div>
            <div><dt>Entitlement</dt><dd>{{ r.entitlementFraction * 100 | number:'1.0-0' }}% · {{ r.entitlementRule }}</dd></div>
            <div class="total"><dt>Payable</dt><dd>{{ cur() }} {{ r.payableAward | number:'1.2-2' }}</dd></div>
          </dl>
          @for (n of r.notes; track $index) { <p class="muted small">• {{ n }}</p> }
          <p class="muted small">Estimate for final settlement. Add any unpaid salary, leave encashment and deductions separately.</p>
        </section>
      }
    </div>
  `,
  styles: [`
    .eosb { padding: 24px; max-width: 900px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .eosb-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
    .eosb-head h1 { margin: 0; font-size: 1.5rem; font-weight: 700; color: #0f172a; }
    .eosb-head p { margin: 4px 0 0; color: #475569; font-size: .9rem; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
    .wide { grid-column: 1 / -1; }
    .fg { display: flex; flex-direction: column; gap: 6px; }
    .fg label { font-size: .85rem; font-weight: 600; color: #334155; }
    .fg input, .fg select { padding: 9px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: .9rem; background: #fff; }
    .muted { color: #64748b; font-size: .82rem; margin: 0; }
    .chk { display: flex; gap: 8px; align-items: center; font-size: .875rem; color: #334155; }
    .small { margin-top: 12px; }
    .link { background: none; border: 0; padding: 0; color: #1d4ed8; text-decoration: underline; cursor: pointer; font: inherit; }
    a { color: #1d4ed8; }
    .alert { padding: 10px 12px; border-radius: 8px; margin: 0; font-size: .875rem; }
    .alert.warn { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
    .alert.err { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    .btn { display: inline-flex; gap: 8px; align-items: center; border-radius: 8px; padding: 10px 18px; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
    .btn.primary { background: #1d4ed8; color: #fff; }
    .btn.primary:disabled { opacity: .6; cursor: default; }
    .btn.ghost { background: #fff; border-color: #cbd5e1; color: #334155; }
    .result h2 { margin: 0; font-size: 1.15rem; }
    dl { margin: 14px 0 0; }
    dl div { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid #f1f5f9; font-size: .9rem; }
    dt { color: #475569; } dd { margin: 0; font-weight: 600; color: #0f172a; text-align: right; }
    dl .sub { border-top: 1px dashed #cbd5e1; }
    dl .total { border-top: 2px solid #0f172a; border-bottom: 0; font-size: 1.1rem; padding-top: 12px; }
    dl .total dd { color: #15803d; }
    @media print { .eosb-head .btn, form { display: none !important; } .card { border: 0; } }
  `],
})
export class HrEosbComponent {
  private hr = inject(HrService);
  private eosb = inject(EosbService);
  tenantSettings = inject(TenantSettingsService);
  readonly cur = computed(() => this.tenantSettings.currencySymbol());
  rules = signal<EosbRulesResponse | null>(null);

  employees = signal<Employee[]>([]);
  loadingEmployees = signal(true);

  employeeId = signal('');
  endDate = signal(today());
  reason = signal('');
  wageBasis = signal<EosbWageBasis>('BASIC');
  unpaidDays = signal(0);
  unpaidFromLeave = signal(0);
  unpaidEdited = signal(false);
  unpaidLoading = signal(false);
  isNational = signal(false);

  calculating = signal(false);
  validation = signal<string | null>(null);
  error = signal<string | null>(null);
  result = signal<EosbResult | null>(null);

  selected = computed(() => this.employees().find(e => e.id === this.employeeId()) ?? null);

  constructor() {
    // Prefill unpaid leave from approved Unpaid leave whenever the employee or last day changes.
    effect(onCleanup => {
      const id = this.employeeId(), end = this.endDate();
      if (!id || !end) { untracked(() => { this.unpaidFromLeave.set(0); if (!this.unpaidEdited()) this.unpaidDays.set(0); }); return; }
      untracked(() => this.unpaidLoading.set(true));
      const sub = this.eosb.unpaidLeaveDays(id, end).subscribe({
        next: d => { this.unpaidFromLeave.set(d); if (!this.unpaidEdited()) this.unpaidDays.set(d); this.unpaidLoading.set(false); },
        error: () => this.unpaidLoading.set(false),
      });
      onCleanup(() => sub.unsubscribe());
    });
    if (!this.tenantSettings.loaded()) this.tenantSettings.refresh();
    this.eosb.rules().subscribe({
      next: r => {
        this.rules.set(r);
        if (r.rules) {
          this.reason.set(r.rules.reasons[0]?.code ?? '');
          this.wageBasis.set(r.rules.defaultWageBasis);
        }
      },
      error: (e: unknown) => this.error.set(errText(e)),
    });
    this.hr.getEmployees().subscribe({
      next: list => { this.employees.set(Array.isArray(list) ? list : []); this.loadingEmployees.set(false); },
      error: (e: unknown) => { this.error.set(errText(e)); this.loadingEmployees.set(false); },
    });
  }

  calculate(): void {
    this.validation.set(null);
    this.error.set(null);
    if (!this.employeeId()) { this.validation.set('Select an employee.'); return; }
    if (!this.endDate()) { this.validation.set('Enter the last working day.'); return; }
    this.calculating.set(true);
    this.result.set(null);
    this.eosb.calculate({
      employeeId: this.employeeId(), endDate: this.endDate(), reason: this.reason(),
      wageBasis: this.wageBasis(), unpaidLeaveDays: this.unpaidDays(), isNational: this.isNational(),
    }).subscribe({
      next: r => { this.result.set(r); this.calculating.set(false); },
      error: (e: unknown) => { this.error.set(errText(e)); this.calculating.set(false); },
    });
  }

  resetUnpaid() { this.unpaidEdited.set(false); this.unpaidDays.set(this.unpaidFromLeave()); }

  print() { window.print(); }
}

function errText(e: unknown): string {
  if (e instanceof HttpErrorResponse) return (e.error as { error?: string } | null)?.error ?? e.message;
  return String(e);
}
