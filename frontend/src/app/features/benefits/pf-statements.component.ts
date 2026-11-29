import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { CpfService, CPF_REPORTS, Signatory } from '../../core/services/cpf.service';
import { BenefitsService, Report, apiError } from '../../core/services/benefits.service';
import { HrService, Employee } from '../../core/services/hr.service';

interface Slip { [k: string]: unknown; employee_id: string; employee: string; transactions?: Array<Record<string, unknown>> }

/** CPF 7-10: PF slip with profit, monthly statement, yearly statement with profit, PF + gratuity combined slip. */
@Component({
  selector: 'app-pf-statements',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  styles: [`
    .slip { border: 1px solid #cbd5e1; border-radius: 10px; padding: 1rem 1.2rem; margin-bottom: 1rem; background: #fff; break-inside: avoid; page-break-after: always; }
    .slip h3 { margin: 0; font-size: 1.05rem; }
    .slip .head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; border-bottom: 2px solid #0f172a; padding-bottom: 0.5rem; margin-bottom: 0.75rem; }
    .slip .kv { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.25rem 1.25rem; font-size: 0.85rem; margin-bottom: 0.75rem; }
    .slip .kv span { color: #64748b; }
    .slip table.sum { width: 100%; border-collapse: collapse; font-size: 0.85rem; margin-bottom: 0.75rem; }
    .slip table.sum td { padding: 0.3rem 0.5rem; border-bottom: 1px solid #f1f5f9; }
    .slip table.sum td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .slip table.sum tr.total td { font-weight: 700; border-top: 2px solid #0f172a; }
    .signs { display: flex; gap: 2rem; flex-wrap: wrap; margin-top: 1.5rem; }
    .sign { min-width: 160px; text-align: center; font-size: 0.8rem; }
    .sign .line { border-top: 1px solid #0f172a; margin-top: 0.25rem; padding-top: 0.25rem; }
    .sign img { height: 36px; max-width: 160px; object-fit: contain; }
    .sign .blank { height: 36px; }
    @media print { .slip { border: 0; } }
  `],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar no-print"><div><h1>PF Statements &amp; Slips <app-help-link topic="pf" /></h1><p>Contributory Provident Fund reports. Every statement reconciles: opening + contributions + profit + adjustments - withdrawals = closing.</p></div></div>

    <div class="bn-tabs no-print" role="tablist">
      @for (r of defs; track r.key) {
        <button type="button" role="tab" class="bn-tab" [class.active]="key() === r.key" [attr.aria-selected]="key() === r.key" (click)="select(r.key)">{{ r.label }}</button>
      }
    </div>

    <div class="bn-card bn-filters no-print">
      @switch (key()) {
        @case ('pf-slip') {
          <div class="bn-field"><label for="s-from">From</label><input id="s-from" type="date" [(ngModel)]="f.from" /></div>
          <div class="bn-field"><label for="s-to">To</label><input id="s-to" type="date" [(ngModel)]="f.to" /></div>
        }
        @case ('pf-monthly') { <div class="bn-field"><label for="s-p">Month</label><input id="s-p" type="month" [(ngModel)]="f.period" /></div> }
        @case ('pf-yearly') { <div class="bn-field"><label for="s-y">Fiscal year</label><input id="s-y" type="number" min="2000" max="2100" [(ngModel)]="f.fiscalYear" /></div> }
        @case ('pf-gratuity') {
          <div class="bn-field"><label for="s-a">As of</label><input id="s-a" type="date" [(ngModel)]="f.asOf" /></div>
          <div class="bn-field"><label for="s-r">Separation reason</label><select id="s-r" [(ngModel)]="f.reason"><option value="TERMINATION">End of contract / termination</option><option value="RESIGNATION">Resignation</option></select></div>
        }
      }
      <div class="bn-field"><label for="s-e">Employee</label><select id="s-e" [(ngModel)]="f.employeeId"><option value="">All employees</option>@for (e of employees(); track e.id) { <option [value]="e.id">{{ e.firstName }} {{ e.lastName }}</option> }</select></div>
      <div class="bn-field"><label for="s-d">Department</label><input id="s-d" [(ngModel)]="f.department" placeholder="All" /></div>
      <button type="button" class="bn-btn primary" (click)="run()"><i class="pi pi-play" aria-hidden="true"></i> Run</button>
      <button type="button" class="bn-btn" [disabled]="!report()" (click)="exportCsv()"><i class="pi pi-file-excel" aria-hidden="true"></i> Export CSV</button>
      <button type="button" class="bn-btn" [disabled]="!report()" (click)="print()"><i class="pi pi-print" aria-hidden="true"></i> Print</button>
      @if (hasSlips()) { <label class="bn-btn"><input type="checkbox" [(ngModel)]="slipView" /> Printable slips</label> }
    </div>

    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }

    @if (report(); as r) {
      @if (slipView && hasSlips()) {
        @for (s of slips(); track s.employee_id) {
          <article class="slip" [attr.aria-label]="r.title + ' for ' + s.employee">
            <div class="head">
              <div><h3>{{ r.key === 'pf-gratuity' ? 'PF and Gratuity Statement' : 'Provident Fund Slip' }}</h3>
                <div class="muted">{{ r.key === 'pf-gratuity' ? 'As of ' + s['asOf'] + ' (' + lower(s['reason']) + ')' : 'Period ' + s['from'] + ' to ' + s['to'] }}</div></div>
              <div style="text-align: right"><b>{{ s.employee }}</b><div class="muted">Member {{ s['member_no'] || '-' }}</div></div>
            </div>
            <div class="kv">
              <div><span>Department:</span> {{ s['department'] || '-' }}</div><div><span>Designation:</span> {{ s['designation'] || '-' }}</div>
              <div><span>Joined:</span> {{ s['joining_date'] || '-' }}</div><div><span>Service:</span> {{ s['service_years'] }} years</div>
              <div><span>ID / Iqama:</span> {{ s['national_id'] || '-' }}</div><div><span>Vested:</span> {{ s['vested_percent'] }}% of company share</div>
            </div>
            @if (r.key === 'pf-slip') {
              <table class="sum">
                <tr><td>Opening balance</td><td class="num">{{ n(s['opening']) | number:'1.2-2' }}</td></tr>
                <tr><td>Own contribution</td><td class="num">{{ n(s['own_contribution']) | number:'1.2-2' }}</td></tr>
                <tr><td>Company contribution</td><td class="num">{{ n(s['company_contribution']) | number:'1.2-2' }}</td></tr>
                <tr><td>Profit (own {{ n(s['profit_own']) | number:'1.2-2' }}, company {{ n(s['profit_company']) | number:'1.2-2' }})</td><td class="num">{{ n(s['profit']) | number:'1.2-2' }}</td></tr>
                @if (n(s['transfer_in'])) { <tr><td>Opening / transfer in</td><td class="num">{{ n(s['transfer_in']) | number:'1.2-2' }}</td></tr> }
                @if (n(s['adjustments'])) { <tr><td>Adjustments</td><td class="num">{{ n(s['adjustments']) | number:'1.2-2' }}</td></tr> }
                @if (n(s['withdrawals'])) { <tr><td>Withdrawals</td><td class="num">-{{ n(s['withdrawals']) | number:'1.2-2' }}</td></tr> }
                @if (n(s['forfeiture'])) { <tr><td>Forfeited (unvested)</td><td class="num">-{{ n(s['forfeiture']) | number:'1.2-2' }}</td></tr> }
                <tr class="total"><td>Closing PF balance</td><td class="num">{{ n(s['closing']) | number:'1.2-2' }}</td></tr>
                <tr><td>PF loan outstanding</td><td class="num">{{ n(s['loan_outstanding']) | number:'1.2-2' }}</td></tr>
                <tr><td>Available balance</td><td class="num">{{ n(s['available']) | number:'1.2-2' }}</td></tr>
                <tr><td>Vested amount</td><td class="num">{{ n(s['vested_amount']) | number:'1.2-2' }}</td></tr>
              </table>
              @if (s.transactions?.length) {
                <details><summary class="no-print">Transactions ({{ s.transactions?.length }})</summary>
                  <table class="bn-table"><thead><tr><th>Date</th><th>Type</th><th>Component</th><th>Reference</th><th class="num">Amount</th></tr></thead>
                    <tbody>@for (t of s.transactions; track $index) { <tr><td>{{ t['txn_date'] }}</td><td>{{ lower(t['type']) }}</td><td>{{ lower(t['component']) }}</td><td>{{ t['reference'] || '' }}</td><td class="num">{{ n(t['amount']) | number:'1.2-2' }}</td></tr> }</tbody></table>
                </details>
              }
            } @else {
              <table class="sum">
                <tr><td>Own contribution</td><td class="num">{{ n(s['own']) | number:'1.2-2' }}</td></tr>
                <tr><td>Company contribution</td><td class="num">{{ n(s['company']) | number:'1.2-2' }}</td></tr>
                <tr><td>Profit (own {{ n(s['profitOwn']) | number:'1.2-2' }}, company {{ n(s['profitCompany']) | number:'1.2-2' }})</td><td class="num">{{ n(s['profit']) | number:'1.2-2' }}</td></tr>
                <tr><td>Total PF fund</td><td class="num">{{ n(s['pf_total']) | number:'1.2-2' }}</td></tr>
                @if (n(s['forfeited'])) { <tr><td>Already forfeited on exit (unvested)</td><td class="num">{{ n(s['forfeited']) | number:'1.2-2' }}</td></tr> }
                <tr><td>Vested ({{ s['vested_percent'] }}% of company share)</td><td class="num">{{ n(s['vested_amount']) | number:'1.2-2' }}</td></tr>
                <tr><td>Less PF loan outstanding</td><td class="num">-{{ n(s['loan_outstanding']) | number:'1.2-2' }}</td></tr>
                <tr class="total"><td>A. PF payable</td><td class="num">{{ n(s['pf_payable']) | number:'1.2-2' }}</td></tr>
                <tr><td>Gratuity ({{ s['gratuityMethod'] }}) on {{ lower(s['gratuityBasis']) }} {{ n(s['gratuity_wage']) | number:'1.2-2' }} x {{ s['gratuity_years'] }} years</td><td class="num"></td></tr>
                <tr class="total"><td>B. Gratuity</td><td class="num">{{ n(s['gratuity']) | number:'1.2-2' }}</td></tr>
                <tr class="total"><td>Total benefit (A + B)</td><td class="num">{{ n(s['total_benefit']) | number:'1.2-2' }}</td></tr>
              </table>
            }
            <div class="signs">
              @for (t of signers(); track t.id) {
                <div class="sign">@if (t.signature) { <img [src]="t.signature" [alt]="'Signature of ' + t.name" /> } @else { <div class="blank"></div> }
                  <div class="line"><b>{{ t.name }}</b><br />{{ t.designation || lower(t.board_role) }}</div></div>
              } @empty { <div class="muted no-print">No signatories configured for this document. Add them under PF Trustee Board.</div> }
            </div>
          </article>
        } @empty { <div class="bn-empty">No employees for these filters.</div> }
      } @else {
        <section class="bn-card">
          <h2>{{ r.title }}</h2>
          <p class="muted" style="margin-top: -0.5rem">Generated {{ r.generatedAt.slice(0, 16).replace('T', ' ') }} &middot; {{ r.rows.length }} rows
            @if (decl(); as d) { &middot; Profit declaration {{ d['decl_no'] }} ({{ d['status'] }}) }</p>
          <div class="bn-table-wrap"><table class="bn-table">
            <thead><tr>@for (c of r.columns; track c.key) { <th [class.num]="c.type === 'money' || c.type === 'number'">{{ c.label }}</th> }</tr></thead>
            <tbody>
              @for (row of r.rows; track $index) {
                <tr>@for (c of r.columns; track c.key) {
                  @if (c.type === 'money') { <td class="num">{{ n(row[c.key]) | number:'1.2-2' }}</td> } @else { <td [class.num]="c.type === 'number'">{{ row[c.key] ?? '' }}</td> }
                }</tr>
              } @empty { <tr><td [attr.colspan]="r.columns.length" class="bn-empty">No PF data for these filters.</td></tr> }
            </tbody>
            <tfoot><tr>@for (c of r.columns; track c.key; let i = $index) {
              @if (i === 0) { <td>Total</td> } @else if (r.totals[c.key] !== undefined && c.type === 'money') { <td class="num">{{ r.totals[c.key] | number:'1.2-2' }}</td> } @else { <td></td> }
            }</tr></tfoot>
          </table></div>
          @if (monthly().length) {
            <h3 style="font-size: 0.9rem; margin: 1rem 0 0.5rem">Month by month</h3>
            <div class="bn-table-wrap"><table class="bn-table">
              <thead><tr><th>Month</th><th class="num">Opening</th><th class="num">Own</th><th class="num">Company</th><th class="num">Profit</th><th class="num">Adj. / in</th><th class="num">Out</th><th class="num">Closing</th></tr></thead>
              <tbody>@for (m of monthly(); track m['month']) {
                <tr><td>{{ m['month'] }}</td><td class="num">{{ n(m['opening']) | number:'1.2-2' }}</td><td class="num">{{ n(m['own_contribution']) | number:'1.2-2' }}</td><td class="num">{{ n(m['company_contribution']) | number:'1.2-2' }}</td>
                  <td class="num">{{ n(m['profit']) | number:'1.2-2' }}</td><td class="num">{{ n(m['adjustments']) | number:'1.2-2' }}</td><td class="num">{{ n(m['withdrawals']) | number:'1.2-2' }}</td><td class="num">{{ n(m['closing']) | number:'1.2-2' }}</td></tr>
              }</tbody>
            </table></div>
          }
          <div class="signs">
            @for (t of signers(); track t.id) {
              <div class="sign">@if (t.signature) { <img [src]="t.signature" [alt]="'Signature of ' + t.name" /> } @else { <div class="blank"></div> }
                <div class="line"><b>{{ t.name }}</b><br />{{ t.designation || lower(t.board_role) }}</div></div>
            }
          </div>
        </section>
      }
    } @else if (loading()) { <div class="bn-empty">Running report...</div> }
  </div>
  `,
})
export class PfStatementsComponent implements OnInit {
  private api = inject(CpfService);
  private benefits = inject(BenefitsService);
  private hr = inject(HrService);
  private route = inject(ActivatedRoute);
  readonly defs = CPF_REPORTS;
  key = signal('pf-slip');
  report = signal<Report | null>(null);
  employees = signal<Employee[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);
  slipView = true;
  private now = new Date();
  f = {
    from: `${this.now.getFullYear()}-01-01`, to: this.now.toISOString().slice(0, 10), period: this.now.toISOString().slice(0, 7),
    fiscalYear: String(this.now.getFullYear() - 1), asOf: this.now.toISOString().slice(0, 10), reason: 'TERMINATION', employeeId: '', department: '',
  };

  ngOnInit() {
    const k = this.route.snapshot.queryParamMap.get('report');
    if (k && CPF_REPORTS.some(d => d.key === k)) this.key.set(k);
    this.hr.getEmployees().subscribe({ next: e => this.employees.set(e) });
    this.run();
  }
  select(k: string) { this.key.set(k); this.report.set(null); this.slipView = k === 'pf-slip' || k === 'pf-gratuity'; this.run(); }
  n(v: unknown) { return Number(v) || 0; }
  lower(v: unknown) { return String(v ?? '').replace(/_/g, ' ').toLowerCase(); }
  hasSlips() { return !!this.report()?.sections?.['slips']; }
  slips(): Slip[] { return Object.values((this.report()?.sections?.['slips'] as Record<string, Slip>) ?? {}).sort((a, b) => a.employee.localeCompare(b.employee)); }
  signers(): Signatory[] { return (this.report()?.sections?.['signatories'] as Signatory[]) ?? []; }
  monthly(): Record<string, unknown>[] { return (this.report()?.sections?.['monthly'] as Record<string, unknown>[]) ?? []; }
  decl(): Record<string, unknown> | null { return (this.report()?.sections?.['declaration'] as Record<string, unknown>) ?? null; }

  private filters(): Record<string, string | undefined> {
    const f = this.f, base = { employeeId: f.employeeId || undefined, department: f.department || undefined };
    switch (this.key()) {
      case 'pf-slip': return { ...base, from: f.from, to: f.to };
      case 'pf-monthly': return { ...base, period: f.period };
      case 'pf-yearly': return { ...base, fiscalYear: f.fiscalYear };
      default: return { ...base, asOf: f.asOf, reason: f.reason };
    }
  }
  run() {
    this.loading.set(true);
    this.error.set(null);
    this.api.report(this.key(), this.filters()).subscribe({
      next: r => { this.report.set(r); this.loading.set(false); },
      error: e => { this.error.set(apiError(e)); this.loading.set(false); },
    });
  }
  exportCsv() {
    this.benefits.reportCsv(this.key(), this.filters()).subscribe({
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
