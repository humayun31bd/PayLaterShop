import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BenefitsService, LoanType, APPROVAL_LEVELS, apiError } from '../../core/services/benefits.service';
import { AuthService } from '../../core/services/auth.service';

type Draft = Omit<LoanType, 'id' | 'approval_path'> & { approval_path: string[] };

const BLANK: Draft = {
  code: '', name: '', description: '', interest_method: 'FLAT', interest_rate: 0, min_amount: 0, max_amount: 0, max_salary_multiple: 0,
  max_installments: 12, min_service_months: 0, max_emi_percent_of_basic: 0, approval_path: ['LINE_MANAGER', 'HR'], auto_approve_below: 0,
  is_pf_loan: 0, pf_max_percent: 80, is_active: 1,
};

/** Loan policies (loan types): limits, interest, eligibility and the automated approval path (req 1, 2). */
@Component({
  selector: 'app-loan-policies',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Loan Policies <app-help-link topic="loan-policies" /></h1><p>Each loan type defines who can borrow, how much, the interest and the approval path every application follows.</p></div>
      @if (isAdmin()) { <div class="bn-actions"><button type="button" class="bn-btn primary" (click)="edit()"><i class="pi pi-plus" aria-hidden="true"></i> New loan type</button></div> }
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    <div class="bn-table-wrap"><table class="bn-table">
      <thead><tr><th>Code</th><th>Name</th><th>Interest</th><th class="num">Amount range</th><th class="num">Salary cap</th><th class="num">Max inst.</th>
        <th class="num">Min service</th><th>Approval path</th><th>Status</th><th></th></tr></thead>
      <tbody>@for (t of types(); track t.id) {
        <tr><td class="mono">{{ t.code }}</td><td>{{ t.name }}{{ t.is_pf_loan ? ' (PF)' : '' }}</td><td>{{ t.interest_rate }}% {{ t.interest_method }}</td>
          <td class="num">{{ t.min_amount | number }} - {{ t.max_amount ? (t.max_amount | number) : 'no cap' }}</td>
          <td class="num">{{ t.max_salary_multiple ? t.max_salary_multiple + ' x' : '-' }}</td><td class="num">{{ t.max_installments }}</td>
          <td class="num">{{ t.min_service_months }} m</td><td>{{ pathOf(t).join(' > ') }}{{ t.auto_approve_below ? ' (auto below ' + t.auto_approve_below + ')' : '' }}</td>
          <td><span [class]="'bn-badge ' + (t.is_active ? 'PAID' : 'CANCELLED')">{{ t.is_active ? 'ACTIVE' : 'INACTIVE' }}</span></td>
          <td>@if (isAdmin()) { <button type="button" class="bn-btn sm" (click)="edit(t)">Edit</button> }</td></tr>
      }</tbody>
    </table></div>

    @if (draft(); as d) {
      <div class="bn-dialog-backdrop" (click)="draft.set(null)">
        <div class="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="lt-title" (click)="$event.stopPropagation()" style="width: min(760px, 100%)">
          <h2 id="lt-title">{{ editingId ? 'Edit' : 'New' }} loan type</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <div class="bn-grid">
            <div class="bn-field"><label for="lt-code">Code *</label><input id="lt-code" [(ngModel)]="d.code" maxlength="20" /></div>
            <div class="bn-field"><label for="lt-name">Name *</label><input id="lt-name" [(ngModel)]="d.name" /></div>
            <div class="bn-field full"><label for="lt-desc">Description</label><input id="lt-desc" [(ngModel)]="d.description" /></div>
            <div class="bn-field"><label for="lt-m">Interest method</label><select id="lt-m" [(ngModel)]="d.interest_method"><option value="NONE">None (interest free)</option><option value="FLAT">Flat</option><option value="REDUCING">Reducing balance</option></select></div>
            <div class="bn-field"><label for="lt-r">Interest rate (% per year)</label><input id="lt-r" type="number" min="0" step="0.01" [(ngModel)]="d.interest_rate" /></div>
            <div class="bn-field"><label for="lt-min">Minimum amount</label><input id="lt-min" type="number" min="0" [(ngModel)]="d.min_amount" /></div>
            <div class="bn-field"><label for="lt-max">Maximum amount (0 = no cap)</label><input id="lt-max" type="number" min="0" [(ngModel)]="d.max_amount" /></div>
            <div class="bn-field"><label for="lt-mul">Max x basic salary (0 = none)</label><input id="lt-mul" type="number" min="0" step="0.5" [(ngModel)]="d.max_salary_multiple" /></div>
            <div class="bn-field"><label for="lt-inst">Max installments</label><input id="lt-inst" type="number" min="1" [(ngModel)]="d.max_installments" /></div>
            <div class="bn-field"><label for="lt-svc">Min service (months)</label><input id="lt-svc" type="number" min="0" [(ngModel)]="d.min_service_months" /></div>
            <div class="bn-field"><label for="lt-emi">Max EMI % of basic (0 = none)</label><input id="lt-emi" type="number" min="0" max="100" [(ngModel)]="d.max_emi_percent_of_basic" /></div>
            <div class="bn-field"><label for="lt-auto">Auto-approve below (0 = never)</label><input id="lt-auto" type="number" min="0" [(ngModel)]="d.auto_approve_below" /></div>
            <div class="bn-field"><label for="lt-pf"><input id="lt-pf" type="checkbox" [checked]="!!d.is_pf_loan" (change)="d.is_pf_loan = d.is_pf_loan ? 0 : 1" /> PF loan (limited by PF balance)</label>
              @if (d.is_pf_loan) { <input type="number" min="1" max="100" [(ngModel)]="d.pf_max_percent" aria-label="Max % of PF balance" /> <span class="hint">max % of PF balance</span> }</div>
            <div class="bn-field"><label for="lt-act"><input id="lt-act" type="checkbox" [checked]="!!d.is_active" (change)="d.is_active = d.is_active ? 0 : 1" /> Active (offered to staff)</label></div>
            <fieldset class="bn-field full" style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.6rem">
              <legend style="font-size: 0.8rem; font-weight: 600">Approval path (in order)</legend>
              <div class="bn-steps">
                @for (lvl of d.approval_path; track $index; let i = $index) {
                  <li><span class="bn-badge APPROVED">{{ i + 1 }}. {{ lvl }}</span>
                    <button type="button" class="bn-btn sm" [attr.aria-label]="'Remove ' + lvl" (click)="removeLevel(i)">x</button></li>
                }
              </div>
              <div class="bn-actions" style="margin-top: 0.5rem">
                <select [(ngModel)]="levelToAdd" aria-label="Approval level to add">@for (l of levels; track l) { <option [value]="l">{{ l }}</option> }</select>
                <button type="button" class="bn-btn sm" (click)="addLevel()">Add level</button>
              </div>
            </fieldset>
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
export class LoanPoliciesComponent implements OnInit {
  private api = inject(BenefitsService);
  private auth = inject(AuthService);
  readonly levels = APPROVAL_LEVELS;
  types = signal<LoanType[]>([]);
  draft = signal<Draft | null>(null);
  editingId: string | null = null;
  levelToAdd = 'HR';
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialogError = signal<string | null>(null);
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));

  ngOnInit() { this.load(); }
  load() { this.api.loanTypes().subscribe({ next: t => this.types.set(t), error: e => this.error.set(apiError(e)) }); }

  pathOf(t: LoanType): string[] { try { return JSON.parse(t.approval_path); } catch { return []; } }

  edit(t?: LoanType) {
    this.editingId = t?.id ?? null;
    this.dialogError.set(null);
    this.draft.set(t ? { ...t, approval_path: this.pathOf(t) } : { ...BLANK, approval_path: [...BLANK.approval_path] });
  }
  addLevel() { this.draft.update(d => (d && !d.approval_path.includes(this.levelToAdd) ? { ...d, approval_path: [...d.approval_path, this.levelToAdd] } : d)); }
  removeLevel(i: number) { this.draft.update(d => (d ? { ...d, approval_path: d.approval_path.filter((_, j) => j !== i) } : d)); }

  save() {
    const d = this.draft();
    if (!d) return;
    if (!d.approval_path.length) { this.dialogError.set('Add at least one approval level.'); return; }
    this.busy.set(true);
    this.api.saveLoanType(d, this.editingId ?? undefined).subscribe({
      next: t => { this.busy.set(false); this.draft.set(null); this.flash.set(`Saved loan type ${t.code}.`); this.load(); },
      error: e => { this.busy.set(false); this.dialogError.set(apiError(e)); },
    });
  }
}
