import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CpfService, PfMember, Adjustment, COMPONENTS } from '../../core/services/cpf.service';
import { apiError } from '../../core/services/benefits.service';
import { AuthService } from '../../core/services/auth.service';

type Dialog = 'enroll' | 'adjust' | 'exit' | 'opening' | null;

/** PF members (enrolment, voluntary rate, exit with vesting) and CPF 5: modify PF balance with audit trail. */
@Component({
  selector: 'app-pf-members',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>PF Members &amp; Balances <app-help-link topic="pf-members" /></h1><p>Every member's fund split into own contribution, company contribution and profit. Balances can only be changed with a reason, and every change is kept in the audit trail.</p></div>
      @if (isAdmin()) {
        <div class="bn-actions">
          <div class="bn-field"><label for="p-period" class="sr-only">Month</label><input id="p-period" type="month" [(ngModel)]="period" /></div>
          <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="postMonth()"><i class="pi pi-calendar-plus" aria-hidden="true"></i> Post month's contributions</button>
        </div>
      }
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    <div class="bn-kpis">
      <div class="bn-kpi"><div class="label">Members</div><div class="value">{{ memberCount() }}</div><div class="sub">{{ rows().length - memberCount() }} staff not enrolled</div></div>
      <div class="bn-kpi"><div class="label">Own contribution</div><div class="value">{{ total('OWN') | number:'1.2-2' }}</div></div>
      <div class="bn-kpi"><div class="label">Company contribution</div><div class="value">{{ total('COMPANY') | number:'1.2-2' }}</div></div>
      <div class="bn-kpi"><div class="label">Profit</div><div class="value">{{ total('PROFIT_OWN') + total('PROFIT_COMPANY') | number:'1.2-2' }}</div></div>
      <div class="bn-kpi"><div class="label">Total fund</div><div class="value">{{ total('total') | number:'1.2-2' }}</div><div class="sub">PF loans {{ total('loanOutstanding') | number:'1.2-2' }}</div></div>
    </div>

    <div class="bn-card bn-filters no-print">
      <div class="bn-field" style="flex: 1; min-width: 200px"><label for="m-q">Search</label><input id="m-q" [(ngModel)]="q" placeholder="Name, member no or department" /></div>
      <div class="bn-field"><label for="m-s">Show</label><select id="m-s" [(ngModel)]="show"><option value="ALL">All staff</option><option value="MEMBERS">Members only</option><option value="NOT">Not enrolled</option><option value="EXITED">Exited</option></select></div>
    </div>

    <div class="bn-table-wrap"><table class="bn-table">
      <thead><tr><th>Member</th><th>Employee</th><th>Status</th><th class="num">Rate</th><th class="num">Own</th><th class="num">Company</th><th class="num">Profit</th><th class="num">Total</th>
        <th class="num">PF loan</th><th class="num">Vested</th><th class="no-print"></th></tr></thead>
      <tbody>@for (m of visible(); track m.employee_id) {
        <tr><td>{{ m.member_no || '-' }}</td><td><b>{{ m.employee }}</b><br /><span class="muted">{{ m.department || '' }}{{ m.join_date ? ' - joined PF ' + m.join_date : '' }}</span></td>
          <td><span [class]="'bn-badge ' + statusBadge(m)">{{ m.member_status || 'NOT ENROLLED' }}</span></td>
          <td class="num">{{ m.employee_rate !== null ? m.employee_rate + '%' : (m.member_id ? 'rule' : '-') }}</td>
          <td class="num">{{ m.OWN | number:'1.2-2' }}</td><td class="num">{{ m.COMPANY | number:'1.2-2' }}</td><td class="num">{{ m.PROFIT_OWN + m.PROFIT_COMPANY | number:'1.2-2' }}</td>
          <td class="num"><b>{{ m.total | number:'1.2-2' }}</b></td><td class="num">{{ m.loanOutstanding | number:'1.2-2' }}</td>
          <td class="num">{{ m.vested_percent }}% <span class="muted">({{ m.vested_amount | number:'1.0-0' }})</span></td>
          <td class="no-print">@if (isAdmin()) {
            @if (!m.member_id) { <button type="button" class="bn-btn sm" (click)="open('enroll', m)">Enrol</button> }
            @if (m.member_status !== 'EXITED') { <button type="button" class="bn-btn sm" (click)="open('adjust', m)">Modify balance</button> }
            <button type="button" class="bn-btn sm" (click)="open('opening', m)">Opening</button>
            @if (m.member_id && m.member_status !== 'EXITED') { <button type="button" class="bn-btn sm danger" (click)="open('exit', m)">Exit</button> }
          }</td></tr>
      } @empty { <tr><td colspan="11" class="bn-empty">No staff match.</td></tr> }</tbody>
    </table></div>

    <section class="bn-card">
      <h2><i class="pi pi-history" aria-hidden="true"></i> Balance and profit modifications (audit trail)</h2>
      <div class="bn-table-wrap"><table class="bn-table">
        <thead><tr><th>When</th><th>Employee</th><th>Component</th><th>Mode</th><th class="num">Change</th><th class="num">Before</th><th class="num">After</th><th>Reason</th><th>Declaration</th><th>By</th></tr></thead>
        <tbody>@for (a of adjustments(); track a.id) {
          <tr><td class="muted">{{ a.created_at.slice(0, 16).replace('T', ' ') }}</td><td>{{ a.employee }}</td><td>{{ compLabel(a.component) }}</td><td>{{ a.mode }}</td>
            <td class="num" [style.color]="a.amount < 0 ? '#b91c1c' : '#047857'">{{ a.amount > 0 ? '+' : '' }}{{ a.amount | number:'1.2-2' }}</td>
            <td class="num">{{ a.previous_value | number:'1.2-2' }}</td><td class="num">{{ a.new_value | number:'1.2-2' }}</td><td>{{ a.reason }}</td><td>{{ a.decl_no || '-' }}</td><td class="muted">{{ a.created_by }}</td></tr>
        } @empty { <tr><td colspan="10" class="bn-empty">No modifications yet.</td></tr> }</tbody>
      </table></div>
    </section>

    @if (dialog(); as k) {
      <div class="bn-dialog-backdrop" (click)="dialog.set(null)">
        <div class="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="pm-title" (click)="$event.stopPropagation()">
          <h2 id="pm-title">{{ title(k) }}: {{ sel()?.employee }}</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <div class="bn-grid">
            @switch (k) {
              @case ('enroll') {
                <div class="bn-field"><label for="e-d">Join date</label><input id="e-d" type="date" [(ngModel)]="f.date" /></div>
                <div class="bn-field"><label for="e-r">Employee rate % (blank = rule rate)</label><input id="e-r" type="number" min="0" max="100" step="0.5" [(ngModel)]="f.rate" /></div>
                <div class="bn-field"><label for="e-n">Nominee</label><input id="e-n" [(ngModel)]="f.nominee" /></div>
                <div class="bn-field"><label for="e-nr">Relation</label><input id="e-nr" [(ngModel)]="f.relation" /></div>
                <div class="bn-field full"><label><input type="checkbox" [(ngModel)]="f.force" /> Enrol even if the service eligibility is not yet met</label></div>
              }
              @case ('adjust') {
                <div class="bn-field"><label for="a-c">Balance component</label><select id="a-c" [(ngModel)]="f.component">@for (c of components; track c.key) { <option [value]="c.key">{{ c.label }}</option> }</select>
                  <span class="hint">Current: {{ current() | number:'1.2-2' }}</span></div>
                <div class="bn-field"><label for="a-m">Change type</label><select id="a-m" [(ngModel)]="f.mode"><option value="ADJUST">Add / subtract an amount</option><option value="SET">Set the balance to</option></select></div>
                <div class="bn-field"><label for="a-a">{{ f.mode === 'SET' ? 'New balance' : 'Amount (negative to reduce)' }}</label><input id="a-a" type="number" step="0.01" [(ngModel)]="f.amount" />
                  <span class="hint">New balance will be {{ preview() | number:'1.2-2' }}</span></div>
                <div class="bn-field"><label for="a-d">Effective date</label><input id="a-d" type="date" [(ngModel)]="f.date" /></div>
                <div class="bn-field full"><label for="a-r">Reason *</label><input id="a-r" [(ngModel)]="f.reason" placeholder="e.g. Missed contribution for March" /></div>
              }
              @case ('opening') {
                <div class="bn-field"><label for="o-c">Component</label><select id="o-c" [(ngModel)]="f.component">@for (c of components; track c.key) { <option [value]="c.key">{{ c.label }}</option> }</select></div>
                <div class="bn-field"><label for="o-a">Amount</label><input id="o-a" type="number" min="0.01" step="0.01" [(ngModel)]="f.amount" /></div>
                <div class="bn-field"><label for="o-d">As of date</label><input id="o-d" type="date" [(ngModel)]="f.date" /></div>
                <div class="bn-field"><label for="o-r">Reference</label><input id="o-r" [(ngModel)]="f.reason" placeholder="Migrated from old fund" /></div>
              }
              @case ('exit') {
                <p class="full">The member leaves the fund. The company share that is not yet vested ({{ 100 - (sel()?.vested_percent ?? 0) }}% of company contribution and its profit) is forfeited under the PF rules. Settle any PF loan first.</p>
                <div class="bn-field"><label for="x-d">Exit date</label><input id="x-d" type="date" [(ngModel)]="f.date" /></div>
                <div class="bn-field full"><label for="x-r">Reason *</label><input id="x-r" [(ngModel)]="f.reason" placeholder="Resigned / retired / terminated" /></div>
              }
            }
          </div>
          <div class="bn-dialog-actions">
            <button type="button" class="bn-btn" (click)="dialog.set(null)">Cancel</button>
            <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="confirm(k)">Confirm</button>
          </div>
        </div>
      </div>
    }
  </div>
  `,
})
export class PfMembersComponent implements OnInit {
  private api = inject(CpfService);
  private auth = inject(AuthService);
  readonly components = COMPONENTS;
  rows = signal<PfMember[]>([]);
  adjustments = signal<Adjustment[]>([]);
  dialog = signal<Dialog>(null);
  sel = signal<PfMember | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialogError = signal<string | null>(null);
  q = '';
  show = 'ALL';
  period = new Date().toISOString().slice(0, 7);
  f: { date: string; rate: number | null; nominee: string; relation: string; force: boolean; component: string; mode: string; amount: number | null; reason: string } = this.blank();
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));
  memberCount = computed(() => this.rows().filter(r => r.member_id).length);

  ngOnInit() { this.load(); }
  load() {
    this.api.members().subscribe({ next: r => this.rows.set(r), error: e => this.error.set(apiError(e)) });
    this.api.adjustments().subscribe({ next: a => this.adjustments.set(a) });
  }
  visible() {
    const q = this.q.trim().toLowerCase();
    return this.rows().filter(m => {
      if (this.show === 'MEMBERS' && (!m.member_id || m.member_status === 'EXITED')) return false;
      if (this.show === 'NOT' && m.member_id) return false;
      if (this.show === 'EXITED' && m.member_status !== 'EXITED') return false;
      return !q || `${m.employee} ${m.member_no ?? ''} ${m.department ?? ''}`.toLowerCase().includes(q);
    });
  }
  total(k: 'OWN' | 'COMPANY' | 'PROFIT_OWN' | 'PROFIT_COMPANY' | 'total' | 'loanOutstanding') { return this.rows().reduce((a, r) => a + (Number(r[k]) || 0), 0); }
  statusBadge(m: PfMember) { return m.member_status === 'ACTIVE' ? 'PAID' : m.member_status === 'EXITED' ? 'CANCELLED' : m.member_status === 'SUSPENDED' ? 'PENDING' : 'SKIPPED'; }
  compLabel(c: string) { return COMPONENTS.find(x => x.key === c)?.label ?? c; }
  title(k: Exclude<Dialog, null>) { return ({ enroll: 'Enrol in PF', adjust: 'Modify PF balance', exit: 'Exit PF', opening: 'Opening balance' } as const)[k]; }
  current() { const m = this.sel(); return m ? Number(m[this.f.component as 'OWN']) || 0 : 0; }
  preview() { const a = Number(this.f.amount) || 0; return this.f.mode === 'SET' ? a : this.current() + a; }

  private blank() { return { date: new Date().toISOString().slice(0, 10), rate: null, nominee: '', relation: '', force: false, component: 'OWN', mode: 'ADJUST', amount: null, reason: '' }; }
  open(k: Exclude<Dialog, null>, m: PfMember) { this.f = this.blank(); this.sel.set(m); this.dialogError.set(null); this.dialog.set(k); }

  confirm(k: Exclude<Dialog, null>) {
    const m = this.sel();
    if (!m) return;
    const done = (msg: string) => { this.busy.set(false); this.dialog.set(null); this.flash.set(msg); this.error.set(null); this.load(); };
    const fail = (e: unknown) => { this.busy.set(false); this.dialogError.set(apiError(e)); };
    if ((k === 'adjust' || k === 'exit') && this.f.reason.trim().length < 3) { this.dialogError.set('Please give a reason.'); return; }
    if ((k === 'adjust' || k === 'opening') && (this.f.amount === null || !Number.isFinite(Number(this.f.amount)))) { this.dialogError.set('Enter an amount.'); return; }
    this.busy.set(true);
    if (k === 'enroll') {
      this.api.enroll({ employeeId: m.employee_id, joinDate: this.f.date, employeeRate: this.f.rate, nomineeName: this.f.nominee || undefined, nomineeRelation: this.f.relation || undefined, force: this.f.force })
        .subscribe({ next: () => done(`${m.employee} enrolled in the PF.`), error: fail });
    } else if (k === 'adjust') {
      this.api.adjust({ employeeId: m.employee_id, component: this.f.component, mode: this.f.mode, amount: Number(this.f.amount), reason: this.f.reason, date: this.f.date })
        .subscribe({ next: r => done(`PF balance updated. New total ${r.balances.total}.`), error: fail });
    } else if (k === 'opening') {
      this.api.transaction({ employeeId: m.employee_id, type: 'OPENING', component: this.f.component, amount: Number(this.f.amount), date: this.f.date, reference: this.f.reason || undefined })
        .subscribe({ next: () => done('Opening balance posted.'), error: fail });
    } else {
      this.api.exitMember(m.member_id!, this.f.date, this.f.reason)
        .subscribe({ next: r => done(`${m.employee} exited: ${r.vestedPercent}% vested, ${r.forfeited} forfeited to the ${r.forfeitedTo.toLowerCase()}, ${r.payable} payable.`), error: fail });
    }
  }
  postMonth() {
    this.busy.set(true);
    this.api.postContributions(this.period).subscribe({
      next: r => { this.busy.set(false); this.flash.set(`Posted ${r.period}: ${r.employees} members, total ${r.total}${r.enrolled ? `, ${r.enrolled} newly enrolled` : ''}${r.skipped.length ? `, ${r.skipped.length} skipped` : ''}.`); this.error.set(null); this.load(); },
      error: e => { this.busy.set(false); this.error.set(apiError(e)); },
    });
  }
}
