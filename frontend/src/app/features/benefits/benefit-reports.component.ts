import { Component, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { BenefitsService, LoanType, Report, REPORT_DEFS, LOAN_STATUSES, apiError } from '../../core/services/benefits.service';

/** The 4 required reports with filters, print and CSV/Excel export. */
@Component({
  selector: 'app-benefit-reports',
  imports: [FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar no-print"><div><h1>Benefit Reports</h1><p>Choose a report, set filters, then view, print or export to Excel (CSV).</p></div></div>

    <div class="bn-tabs no-print" role="tablist">
      @for (r of defs; track r.key) {
        <button type="button" role="tab" class="bn-tab" [class.active]="key() === r.key" [attr.aria-selected]="key() === r.key" (click)="select(r.key)">{{ r.label }}</button>
      }
    </div>

    <div class="bn-card bn-filters no-print">
      @if (key() !== 'pf-status') { <div class="bn-field"><label for="r-from">From</label><input id="r-from" type="date" [(ngModel)]="f.from" /></div> }
      <div class="bn-field"><label for="r-to">To</label><input id="r-to" type="date" [(ngModel)]="f.to" /></div>
      @if (key() !== 'pf-status') {
        <div class="bn-field"><label for="r-type">Loan type</label><select id="r-type" [(ngModel)]="f.loanType"><option value="">All</option>@for (t of types(); track t.id) { <option [value]="t.id">{{ t.name }}</option> }</select></div>
      }
      @if (key() === 'approval-schedule' || key() === 'disbursement') {
        <div class="bn-field"><label for="r-st">Status</label><select id="r-st" [(ngModel)]="f.status"><option value="">All</option>@for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }</select></div>
      }
      <div class="bn-field"><label for="r-dep">Department</label><input id="r-dep" [(ngModel)]="f.department" placeholder="All" /></div>
      <button type="button" class="bn-btn primary" (click)="run()"><i class="pi pi-play" aria-hidden="true"></i> Run</button>
      <button type="button" class="bn-btn" [disabled]="!report()" (click)="exportCsv()"><i class="pi pi-file-excel" aria-hidden="true"></i> Export CSV</button>
      <button type="button" class="bn-btn" [disabled]="!report()" (click)="print()"><i class="pi pi-print" aria-hidden="true"></i> Print</button>
    </div>

    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }

    @if (report(); as r) {
      <section class="bn-card">
        <h2>{{ r.title }}</h2>
        <p class="muted" style="margin-top: -0.5rem">Generated {{ r.generatedAt.slice(0, 16).replace('T', ' ') }} &middot; {{ r.rows.length }} rows</p>
        <div class="bn-table-wrap"><table class="bn-table">
          <thead><tr>@for (c of r.columns; track c.key) { <th [class.num]="c.type === 'money' || c.type === 'number'">{{ c.label }}</th> }</tr></thead>
          <tbody>
            @for (row of r.rows; track $index) {
              <tr>@for (c of r.columns; track c.key) {
                @if (c.type === 'money') { <td class="num">{{ num(row[c.key]) | number:'1.2-2' }}</td> }
                @else if (c.type === 'number') { <td class="num">{{ row[c.key] }}</td> }
                @else if (c.key === 'status' || c.key === 'pf_loan_status') { <td><span [class]="'bn-badge ' + row[c.key]">{{ row[c.key] }}</span></td> }
                @else { <td>{{ row[c.key] ?? '' }}</td> }
              }</tr>
            } @empty { <tr><td [attr.colspan]="r.columns.length" class="bn-empty">No data for these filters.</td></tr> }
          </tbody>
          <tfoot><tr>@for (c of r.columns; track c.key; let i = $index) {
            @if (i === 0) { <td>Total ({{ r.rows.length }})</td> }
            @else if (r.totals[c.key] !== undefined && c.type === 'money') { <td class="num">{{ r.totals[c.key] | number:'1.2-2' }}</td> }
            @else { <td></td> }
          }</tr></tfoot>
        </table></div>
        @if (key() === 'approval-schedule' && scheduleKeys().length) {
          <details style="margin-top: 0.75rem"><summary>Loan schedules ({{ scheduleKeys().length }} loans)</summary>
            @for (k of scheduleKeys(); track k) {
              <h3 style="font-size: 0.9rem; margin: 0.75rem 0 0.25rem">{{ k }}</h3>
              <div class="bn-table-wrap"><table class="bn-table">
                <thead><tr><th>#</th><th>Due</th><th class="num">Principal</th><th class="num">Interest</th><th class="num">Installment</th><th class="num">Paid</th><th>Status</th></tr></thead>
                <tbody>@for (s of schedules()[k]; track $index) {
                  <tr><td>{{ s['installment_no'] }}</td><td>{{ s['due_date'] }}</td><td class="num">{{ num(s['principal']) | number:'1.2-2' }}</td><td class="num">{{ num(s['interest']) | number:'1.2-2' }}</td><td class="num">{{ num(s['amount']) | number:'1.2-2' }}</td><td class="num">{{ num(s['paid_amount']) | number:'1.2-2' }}</td><td><span [class]="'bn-badge ' + s['status']">{{ s['status'] }}</span></td></tr>
                }</tbody>
              </table></div>
            }
          </details>
        }
      </section>
    } @else if (loading()) { <div class="bn-empty">Running report...</div> }
  </div>
  `,
})
export class BenefitReportsComponent implements OnInit {
  private api = inject(BenefitsService);
  private route = inject(ActivatedRoute);
  readonly defs = REPORT_DEFS;
  readonly statuses = LOAN_STATUSES;
  key = signal('approval-schedule');
  types = signal<LoanType[]>([]);
  report = signal<Report | null>(null);
  schedules = signal<Record<string, Record<string, unknown>[]>>({});
  scheduleKeys = signal<string[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);
  f = { from: '', to: '', loanType: '', status: '', department: '' };

  ngOnInit() {
    const k = this.route.snapshot.queryParamMap.get('report');
    if (k && REPORT_DEFS.some(d => d.key === k)) this.key.set(k);
    this.api.loanTypes().subscribe({ next: t => this.types.set(t) });
    this.run();
  }

  select(k: string) { this.key.set(k); this.report.set(null); this.run(); }
  num(v: unknown) { return Number(v) || 0; }

  run() {
    this.loading.set(true);
    this.error.set(null);
    this.api.report(this.key(), this.f).subscribe({
      next: r => {
        this.report.set(r);
        const s = (r.sections?.['schedules'] as Record<string, Record<string, unknown>[]>) ?? {};
        this.schedules.set(s);
        this.scheduleKeys.set(Object.keys(s).slice(0, 50));
        this.loading.set(false);
      },
      error: e => { this.error.set(apiError(e)); this.loading.set(false); },
    });
  }

  exportCsv() {
    this.api.reportCsv(this.key(), this.f).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `${this.key()}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
        URL.revokeObjectURL(url);
      },
      error: e => this.error.set(apiError(e)),
    });
  }

  print() { window.print(); }
}
