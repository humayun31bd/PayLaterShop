import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { BenefitsService, Loan, LoanType, LOAN_STATUSES, apiError } from '../../core/services/benefits.service';

@Component({
  selector: 'app-loans-list',
  imports: [HelpLinkComponent, RouterLink, DecimalPipe, FormsModule],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Employee Loans <app-help-link topic="loans" /></h1><p>All loan applications and running loans. Click a loan to see its schedule, approvals and actions.</p></div>
      <div class="bn-actions"><a class="bn-btn primary" routerLink="/benefits/apply"><i class="pi pi-plus" aria-hidden="true"></i> Apply for loan</a></div>
    </div>

    <div class="bn-card bn-filters" role="search">
      <div class="bn-field"><label for="f-q">Search</label><input id="f-q" [(ngModel)]="q" (keyup.enter)="load()" placeholder="Loan no or employee" /></div>
      <div class="bn-field"><label for="f-status">Status</label>
        <select id="f-status" [(ngModel)]="status" (change)="load()"><option value="ALL">All</option>@for (s of statuses; track s) {<option [value]="s">{{ s }}</option>}</select></div>
      <div class="bn-field"><label for="f-type">Loan type</label>
        <select id="f-type" [(ngModel)]="loanType" (change)="load()"><option value="ALL">All</option>@for (t of types(); track t.id) {<option [value]="t.id">{{ t.name }}</option>}</select></div>
      <button type="button" class="bn-btn" (click)="load()"><i class="pi pi-search" aria-hidden="true"></i> Filter</button>
    </div>

    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }

    <div class="bn-table-wrap">
      <table class="bn-table">
        <thead><tr><th>Loan no</th><th>Employee</th><th>Department</th><th>Type</th><th class="num">Amount</th><th class="num">EMI x Inst.</th>
          <th class="num">Paid</th><th class="num">Outstanding</th><th>Status</th><th>Waiting on</th><th>Applied</th></tr></thead>
        <tbody>
          @if (loading()) { <tr><td colspan="11" class="bn-empty">Loading...</td></tr> }
          @for (l of loans(); track l.id) {
            <tr class="clickable" (click)="open(l)" (keydown.enter)="open(l)" tabindex="0">
              <td><a [routerLink]="['/benefits/loans', l.id]" (click)="$event.stopPropagation()">{{ l.loan_no }}</a></td>
              <td>{{ l.first_name }} {{ l.last_name }}</td><td>{{ l.department_name || '-' }}</td><td>{{ l.type_name }}</td>
              <td class="num">{{ l.principal | number:'1.2-2' }}</td><td class="num">{{ l.emi | number:'1.2-2' }} x {{ l.installments }}</td>
              <td class="num">{{ l.paid_amount | number:'1.2-2' }}</td><td class="num">{{ l.outstanding | number:'1.2-2' }}</td>
              <td><span [class]="'bn-badge ' + l.status">{{ l.status }}</span></td><td>{{ l.pending_role || '-' }}</td><td>{{ l.applied_at.slice(0, 10) }}</td>
            </tr>
          } @empty { @if (!loading()) { <tr><td colspan="11" class="bn-empty">No loans match these filters.</td></tr> } }
        </tbody>
      </table>
    </div>
  </div>
  `,
})
export class LoansListComponent implements OnInit {
  private api = inject(BenefitsService);
  private router = inject(Router);
  readonly statuses = LOAN_STATUSES;
  loans = signal<Loan[]>([]);
  types = signal<LoanType[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);
  q = '';
  status = 'ALL';
  loanType = 'ALL';

  ngOnInit() {
    this.api.loanTypes().subscribe({ next: t => this.types.set(t) });
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.loans({ q: this.q.trim() || undefined, status: this.status, loanType: this.loanType }).subscribe({
      next: l => { this.loans.set(l); this.loading.set(false); this.error.set(null); },
      error: e => { this.error.set(apiError(e)); this.loading.set(false); },
    });
  }

  open(l: Loan) { void this.router.navigate(['/benefits/loans', l.id]); }
}
