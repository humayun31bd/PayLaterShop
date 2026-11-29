import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { GratuityService, GratuityPolicy, GratuityCalc, Slab, ScaleStep, REASONS, Reason, parseJson, reasonLabel } from '../../core/services/gratuity.service';
import { apiError } from '../../core/services/benefits.service';
import { HrService, Employee } from '../../core/services/hr.service';
import { AuthService } from '../../core/services/auth.service';

interface Draft {
  effective_from: string; name: string; basis: 'BASIC' | 'GROSS'; slabs: Slab[]; separation_scale: ScaleStep[]; min_service_years: number; max_months: number;
  partial_year: 'COMPLETED' | 'PRORATA' | 'ROUND_6M'; eligibility_months: number; auto_enroll: boolean; service_from: 'JOINING' | 'MEMBERSHIP';
  fiscal_year_start_month: number; min_signatures: number; notes: string;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** G1: gratuity policy rules (versioned) with a calculator to check the policy against an employee. */
@Component({
  selector: 'app-gratuity-policy',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Gratuity Policy <app-help-link topic="gratuity-members" /></h1><p>How gratuity is earned and paid: service slabs, wage basis, entitlement by separation reason, minimum service and cap, plus the HR policy for automatic membership. A new version applies from its effective date.</p></div>
      @if (isAdmin()) { <div class="bn-actions"><button type="button" class="bn-btn primary" (click)="edit()"><i class="pi pi-plus" aria-hidden="true"></i> New policy version</button></div> }
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    @if (current(); as c) {
      <section class="bn-card">
        <h2><i class="pi pi-verified" aria-hidden="true"></i> Policy in force {{ c.synthesized ? '(' + c.name + ', no gratuity policy saved yet)' : 'since ' + c.effective_from + (c.name ? ': ' + c.name : '') }}</h2>
        <div class="bn-grid">
          <div><span class="muted">Earned per year of service</span><br /><b>{{ slabText(c) }}</b></div>
          <div><span class="muted">Wage basis</span><br /><b>Last {{ c.basis === 'GROSS' ? 'gross' : 'basic' }} salary</b></div>
          <div><span class="muted">Entitlement by reason</span><br /><b>{{ scaleText(c) }}</b></div>
          <div><span class="muted">Minimum service / cap</span><br /><b>{{ c.min_service_years }} years / {{ c.max_months ? c.max_months + ' months of wage' : 'no cap' }}</b></div>
          <div><span class="muted">Membership (HR policy)</span><br /><b>{{ c.auto_enroll ? 'Automatic' : 'Manual' }} after {{ c.eligibility_months }} months of service; service counted from {{ c.service_from === 'JOINING' ? 'joining date' : 'membership date' }}</b></div>
          <div><span class="muted">Yearly statement</span><br /><b>FY starts {{ month(c.fiscal_year_start_month) }}, {{ c.min_signatures ? c.min_signatures + ' trustee signatures' : 'no signatures required' }}</b></div>
        </div>
      </section>
    }

    <section class="bn-card">
      <h2><i class="pi pi-history" aria-hidden="true"></i> Policy versions</h2>
      <div class="bn-table-wrap"><table class="bn-table">
        <thead><tr><th>Effective from</th><th>Name</th><th>Slabs</th><th>Basis</th><th class="num">Min service</th><th class="num">Cap</th><th class="num">Eligibility</th><th class="num">Signatures</th><th>Updated by</th><th></th></tr></thead>
        <tbody>@for (p of policies(); track p.id) {
          <tr><td>{{ p.effective_from }}</td><td>{{ p.name || '-' }}</td><td>{{ slabText(p) }}</td><td>{{ p.basis }}</td><td class="num">{{ p.min_service_years }} y</td>
            <td class="num">{{ p.max_months || '-' }}</td><td class="num">{{ p.eligibility_months }} m</td><td class="num">{{ p.min_signatures }}</td><td class="muted">{{ p.updated_by || '-' }}</td>
            <td>@if (isAdmin()) { <button type="button" class="bn-btn sm" (click)="edit(p)">Edit</button> <button type="button" class="bn-btn sm danger" (click)="remove(p)">Delete</button> }</td></tr>
        } @empty { <tr><td colspan="10" class="bn-empty">No gratuity policy yet. The Saudi Labour Law default (or the gratuity rule on PF Rules) is used until you add one.</td></tr> }</tbody>
      </table></div>
    </section>

    <section class="bn-card">
      <h2><i class="pi pi-calculator" aria-hidden="true"></i> Check the policy for an employee</h2>
      <div class="bn-filters">
        <div class="bn-field"><label for="c-e">Employee</label><select id="c-e" [(ngModel)]="cEmp"><option value="">Select</option>@for (e of employees(); track e.id) { <option [value]="e.id">{{ e.firstName }} {{ e.lastName }}</option> }</select></div>
        <div class="bn-field"><label for="c-d">As of</label><input id="c-d" type="date" [(ngModel)]="cDate" /></div>
        <div class="bn-field"><label for="c-r">Separation reason</label><select id="c-r" [(ngModel)]="cReason">@for (r of reasons; track r) { <option [value]="r">{{ label(r) }}</option> }</select></div>
        <button type="button" class="bn-btn primary" [disabled]="!cEmp" (click)="calc()">Calculate</button>
      </div>
      @if (calcResult(); as k) {
        <div class="bn-kpis" style="margin-top: 0.75rem">
          <div class="bn-kpi"><div class="label">Gratuity</div><div class="value">{{ k.amount | number:'1.2-2' }}</div><div class="sub">{{ k.entitlementPercent }}% entitlement ({{ label(k.reason) }})</div></div>
          <div class="bn-kpi"><div class="label">Service</div><div class="value">{{ k.serviceYears }} y</div><div class="sub">counted {{ k.countedYears }} y from {{ k.serviceStart || '-' }}{{ k.adjustedDays ? ', ' + k.adjustedDays + ' days adjusted' : '' }}</div></div>
          <div class="bn-kpi"><div class="label">Wage</div><div class="value">{{ k.wage | number:'1.2-2' }}</div><div class="sub">{{ k.basis.toLowerCase() }}{{ k.wageOverridden ? ' (override)' : '' }}</div></div>
          <div class="bn-kpi"><div class="label">Months earned</div><div class="value">{{ k.months }}</div><div class="sub">{{ k.cappedAt ? 'capped at ' + (k.cappedAt | number:'1.2-2') : 'policy from ' + k.policyFrom }}</div></div>
        </div>
        @if (k.note) { <div class="bn-alert warn" style="margin-top: 0.5rem">{{ k.note }}</div> }
      }
    </section>

    @if (draft(); as d) {
      <div class="bn-dialog-backdrop" (click)="draft.set(null)">
        <div class="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="gp-title" (click)="$event.stopPropagation()" style="width: min(900px, 100%)">
          <h2 id="gp-title">{{ editingId ? 'Edit' : 'New' }} gratuity policy version</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <div class="bn-grid">
            <div class="bn-field"><label for="p-eff">Effective from *</label><input id="p-eff" type="date" [(ngModel)]="d.effective_from" /></div>
            <div class="bn-field"><label for="p-name">Name</label><input id="p-name" [(ngModel)]="d.name" placeholder="e.g. Gratuity Policy 2026" /></div>
            <div class="bn-field"><label for="p-basis">Wage basis</label><select id="p-basis" [(ngModel)]="d.basis"><option value="BASIC">Last basic salary</option><option value="GROSS">Last gross salary</option></select></div>
            <div class="bn-field"><label for="p-part">Partial years</label><select id="p-part" [(ngModel)]="d.partial_year"><option value="PRORATA">Pro-rata</option><option value="COMPLETED">Completed years only</option><option value="ROUND_6M">Round up from 6 months</option></select></div>
            <div class="bn-field"><label for="p-min">Minimum service (years)</label><input id="p-min" type="number" min="0" step="0.5" [(ngModel)]="d.min_service_years" /></div>
            <div class="bn-field"><label for="p-cap">Cap (months of wage, 0 = none)</label><input id="p-cap" type="number" min="0" [(ngModel)]="d.max_months" /></div>
          </div>
          <fieldset class="bn-field full" style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.6rem; margin-top: 0.75rem">
            <legend style="font-size: 0.8rem; font-weight: 600">Service slabs: months of wage earned per year of service</legend>
            @for (s of d.slabs; track $index; let i = $index) {
              <div class="bn-actions" style="margin-bottom: 0.35rem">
                <span class="muted">From</span><input type="number" min="0" step="0.5" style="width: 80px" [(ngModel)]="s.fromYears" [attr.aria-label]="'Slab ' + (i + 1) + ' from years'" />
                <span class="muted">to</span><input type="number" min="0" step="0.5" style="width: 80px" [(ngModel)]="s.toYears" placeholder="above" [attr.aria-label]="'Slab ' + (i + 1) + ' to years'" />
                <span class="muted">years:</span><input type="number" min="0" max="12" step="0.25" style="width: 80px" [(ngModel)]="s.monthsPerYear" [attr.aria-label]="'Slab ' + (i + 1) + ' months per year'" />
                <span class="muted">month(s) per year</span>
                <button type="button" class="bn-btn sm" [attr.aria-label]="'Remove slab ' + (i + 1)" (click)="removeSlab(i)">x</button>
              </div>
            }
            <button type="button" class="bn-btn sm" (click)="addSlab()">Add slab</button>
            <span class="hint">Leave "to" empty on the last slab for "and above". Slabs must follow each other without gaps.</span>
          </fieldset>
          <fieldset class="bn-field full" style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.6rem; margin-top: 0.75rem">
            <legend style="font-size: 0.8rem; font-weight: 600">Entitlement by separation reason (reasons not listed get 100%)</legend>
            @for (s of d.separation_scale; track $index; let i = $index) {
              <div class="bn-actions" style="margin-bottom: 0.35rem">
                <select [(ngModel)]="s.reason" [attr.aria-label]="'Step ' + (i + 1) + ' reason'">@for (r of reasons; track r) { <option [value]="r">{{ label(r) }}</option> }</select>
                <span class="muted">after</span><input type="number" min="0" step="0.5" style="width: 80px" [(ngModel)]="s.minYears" [attr.aria-label]="'Step ' + (i + 1) + ' years'" />
                <span class="muted">years:</span><input type="number" min="0" max="100" style="width: 90px" [(ngModel)]="s.percent" [attr.aria-label]="'Step ' + (i + 1) + ' percent'" />
                <span class="muted">% of gratuity</span>
                <button type="button" class="bn-btn sm" [attr.aria-label]="'Remove step ' + (i + 1)" (click)="removeStep(i)">x</button>
              </div>
            }
            <button type="button" class="bn-btn sm" (click)="addStep()">Add step</button>
          </fieldset>
          <h3 class="muted" style="font-size: 0.85rem; margin: 1rem 0 0.5rem">HR policy: membership and yearly statement</h3>
          <div class="bn-grid">
            <div class="bn-field"><label><input type="checkbox" [(ngModel)]="d.auto_enroll" /> Automatic membership from HR</label></div>
            <div class="bn-field"><label for="p-elig">Eligible after (months of service)</label><input id="p-elig" type="number" min="0" [(ngModel)]="d.eligibility_months" /></div>
            <div class="bn-field"><label for="p-from">Count service from</label><select id="p-from" [(ngModel)]="d.service_from"><option value="JOINING">Joining date</option><option value="MEMBERSHIP">Membership date</option></select></div>
            <div class="bn-field"><label for="p-fy">Fiscal year starts</label><select id="p-fy" [(ngModel)]="d.fiscal_year_start_month">@for (m of months; track $index) { <option [ngValue]="$index + 1">{{ m }}</option> }</select></div>
            <div class="bn-field"><label for="p-sig">Trustee signatures for the yearly statement (0 = none)</label><input id="p-sig" type="number" min="0" max="20" [(ngModel)]="d.min_signatures" /></div>
            <div class="bn-field full"><label for="p-notes">Notes / HR policy reference</label><input id="p-notes" [(ngModel)]="d.notes" /></div>
          </div>
          <div class="bn-dialog-actions">
            <button type="button" class="bn-btn" (click)="draft.set(null)">Cancel</button>
            <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="save()">Save policy</button>
          </div>
        </div>
      </div>
    }
  </div>
  `,
})
export class GratuityPolicyComponent implements OnInit {
  private api = inject(GratuityService);
  private hr = inject(HrService);
  private auth = inject(AuthService);
  readonly reasons = REASONS;
  readonly months = MONTHS;
  policies = signal<GratuityPolicy[]>([]);
  current = signal<GratuityPolicy | null>(null);
  employees = signal<Employee[]>([]);
  draft = signal<Draft | null>(null);
  calcResult = signal<GratuityCalc | null>(null);
  editingId: string | null = null;
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialogError = signal<string | null>(null);
  cEmp = ''; cDate = new Date().toISOString().slice(0, 10); cReason: Reason = 'TERMINATION';
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));

  ngOnInit() {
    this.load();
    this.hr.getEmployees().subscribe({ next: e => this.employees.set(e) });
  }
  load() { this.api.policies().subscribe({ next: r => { this.policies.set(r.policies); this.current.set(r.current); }, error: e => this.error.set(apiError(e)) }); }
  label(r: string) { return reasonLabel(r); }
  month(m: number) { return MONTHS[(m || 1) - 1]; }
  slabText(p: GratuityPolicy) { return parseJson<Slab[]>(p.slabs, []).map(s => `${s.fromYears}-${s.toYears ?? '+'}y: ${s.monthsPerYear} mo`).join(', '); }
  scaleText(p: GratuityPolicy) {
    const s = parseJson<ScaleStep[]>(p.separation_scale, []);
    if (!s.length) return '100% for every reason';
    const by: Record<string, string[]> = {};
    for (const x of s) (by[x.reason] ??= []).push(`${x.minYears}y ${Math.round(x.percent * 10) / 10}%`);
    return Object.entries(by).map(([r, v]) => `${reasonLabel(r)}: ${v.join(', ')}`).join('; ') + '; others 100%';
  }

  edit(p?: GratuityPolicy) {
    this.editingId = p?.id ?? null;
    this.dialogError.set(null);
    const src = p ?? this.current();
    this.draft.set({
      effective_from: p?.effective_from ?? new Date().toISOString().slice(0, 10), name: p?.name ?? '', basis: src?.basis ?? 'BASIC',
      slabs: parseJson<Slab[]>(src?.slabs, [{ fromYears: 0, toYears: 5, monthsPerYear: 0.5 }, { fromYears: 5, toYears: null, monthsPerYear: 1 }]).map(s => ({ ...s })),
      separation_scale: parseJson<ScaleStep[]>(src?.separation_scale, []).map(s => ({ ...s })), min_service_years: src?.min_service_years ?? 0, max_months: src?.max_months ?? 0,
      partial_year: src?.partial_year ?? 'PRORATA', eligibility_months: p?.eligibility_months ?? 3, auto_enroll: p ? !!p.auto_enroll : true, service_from: p?.service_from ?? 'JOINING',
      fiscal_year_start_month: p?.fiscal_year_start_month ?? 1, min_signatures: p?.min_signatures ?? 2, notes: p?.notes ?? '',
    });
  }
  addSlab() { this.draft.update(d => d && { ...d, slabs: [...d.slabs.map((s, i, a) => i === a.length - 1 && s.toYears === null ? { ...s, toYears: s.fromYears + 5 } : s), { fromYears: (d.slabs.at(-1)?.toYears ?? (d.slabs.at(-1)?.fromYears ?? 0) + 5), toYears: null, monthsPerYear: 1 }] }); }
  removeSlab(i: number) { this.draft.update(d => d && { ...d, slabs: d.slabs.filter((_, j) => j !== i) }); }
  addStep() { this.draft.update(d => d && { ...d, separation_scale: [...d.separation_scale, { reason: 'RESIGNATION', minYears: 0, percent: 0 }] }); }
  removeStep(i: number) { this.draft.update(d => d && { ...d, separation_scale: d.separation_scale.filter((_, j) => j !== i) }); }

  save() {
    const d = this.draft();
    if (!d) return;
    const body = { ...d, slabs: d.slabs.map(s => ({ ...s, toYears: s.toYears === null || (s.toYears as unknown) === '' ? null : Number(s.toYears) })) };
    this.busy.set(true);
    this.api.savePolicy(body, this.editingId ?? undefined).subscribe({
      next: p => { this.busy.set(false); this.draft.set(null); this.flash.set(`Saved gratuity policy effective ${p.effective_from}.`); this.load(); },
      error: e => { this.busy.set(false); this.dialogError.set(apiError(e)); },
    });
  }
  remove(p: GratuityPolicy) {
    if (!confirm(`Delete the gratuity policy effective ${p.effective_from}?`)) return;
    this.api.deletePolicy(p.id).subscribe({ next: () => { this.flash.set('Policy deleted.'); this.load(); }, error: e => this.error.set(apiError(e)) });
  }
  calc() {
    this.api.calculate(this.cEmp, this.cDate, this.cReason).subscribe({ next: c => { this.calcResult.set(c); this.error.set(null); }, error: e => this.error.set(apiError(e)) });
  }
}
