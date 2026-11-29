import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { BenefitsService, Loan, apiError } from '../../core/services/benefits.service';

/** Requirement 10: bulk loan approval. Each loan advances one level on its approval path. */
@Component({
  selector: 'app-loan-approvals',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe, RouterLink],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Loan Approvals <app-help-link topic="loan-approvals" /></h1><p>Select applications and approve them together. Each loan moves to the next level of its approval path; the last level makes it APPROVED.</p></div>
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (result(); as r) {
      <div class="bn-alert" [class.success]="!r.failed" [class.warn]="r.failed" role="status">
        <div><b>{{ r.approved }} approved, {{ r.failed }} failed.</b>
          @if (r.failed) { <ul>@for (x of failedResults(); track x.loanId) { <li>{{ x.loanNo || x.loanId }}: {{ x.error }}</li> }</ul> }</div>
      </div>
    }
    <div class="bn-card bn-filters">
      <div class="bn-field"><label for="ap-role">Waiting on</label>
        <select id="ap-role" [(ngModel)]="roleFilter"><option value="ALL">All levels</option>@for (r of roles(); track r) { <option [value]="r">{{ r }}</option> }</select></div>
      <div class="bn-field" style="flex: 1; min-width: 220px"><label for="ap-c">Comment for all</label><input id="ap-c" [(ngModel)]="comment" placeholder="e.g. Monthly approval batch" /></div>
      <button type="button" class="bn-btn success" [disabled]="!selected().size || busy()" (click)="approve()">
        <i class="pi pi-check" aria-hidden="true"></i> Approve selected ({{ selected().size }})</button>
    </div>
    <div class="bn-table-wrap">
      <table class="bn-table">
        <thead><tr>
          <th><input type="checkbox" aria-label="Select all" [checked]="allSelected()" (change)="toggleAll()" /></th>
          <th>Loan no</th><th>Employee</th><th>Type</th><th class="num">Amount</th><th class="num">EMI x Inst.</th><th>Level</th><th>Waiting on</th><th>Applied</th></tr></thead>
        <tbody>
          @for (l of visible(); track l.id) {
            <tr>
              <td><input type="checkbox" [attr.aria-label]="'Select ' + l.loan_no" [checked]="selected().has(l.id)" (change)="toggle(l.id)" /></td>
              <td><a [routerLink]="['/benefits/loans', l.id]">{{ l.loan_no }}</a></td><td>{{ l.first_name }} {{ l.last_name }}</td><td>{{ l.type_name }}</td>
              <td class="num">{{ l.principal | number:'1.2-2' }}</td><td class="num">{{ l.emi | number:'1.2-2' }} x {{ l.installments }}</td>
              <td>{{ l.current_level }} / {{ l.approval_levels }}</td><td><span class="bn-badge PENDING">{{ l.pending_role }}</span></td><td>{{ l.applied_at.slice(0, 10) }}</td>
            </tr>
          } @empty { <tr><td colspan="9" class="bn-empty">{{ loading() ? 'Loading...' : 'Nothing waiting for approval.' }}</td></tr> }
        </tbody>
      </table>
    </div>
  </div>
  `,
})
export class LoanApprovalsComponent implements OnInit {
  private api = inject(BenefitsService);
  loans = signal<Loan[]>([]);
  selected = signal<Set<string>>(new Set());
  loading = signal(true);
  busy = signal(false);
  error = signal<string | null>(null);
  result = signal<{ approved: number; failed: number; results: { loanId: string; loanNo?: string; ok: boolean; error?: string }[] } | null>(null);
  roleFilter = 'ALL';
  comment = '';

  roles = computed(() => [...new Set(this.loans().map(l => l.pending_role).filter((r): r is string => !!r))]);
  visible = computed(() => this.loans());
  allSelected = computed(() => this.loans().length > 0 && this.loans().every(l => this.selected().has(l.id)));
  failedResults = computed(() => (this.result()?.results ?? []).filter(r => !r.ok));

  ngOnInit() { this.load(); }

  load() {
    this.loading.set(true);
    this.api.loans({ status: 'PENDING' }).subscribe({
      next: l => { this.loans.set(this.roleFilter === 'ALL' ? l : l.filter(x => x.pending_role === this.roleFilter)); this.loading.set(false); },
      error: e => { this.error.set(apiError(e)); this.loading.set(false); },
    });
  }

  toggle(id: string) {
    const s = new Set(this.selected());
    s.has(id) ? s.delete(id) : s.add(id);
    this.selected.set(s);
  }
  toggleAll() { this.selected.set(this.allSelected() ? new Set() : new Set(this.loans().map(l => l.id))); }

  approve() {
    this.busy.set(true);
    this.api.bulkApprove([...this.selected()], this.comment || undefined).subscribe({
      next: r => { this.result.set(r); this.selected.set(new Set()); this.busy.set(false); this.load(); },
      error: e => { this.error.set(apiError(e)); this.busy.set(false); },
    });
  }
}
