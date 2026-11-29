import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { GratuityService, GratuityMember, Modification, SyncResult, REASONS, reasonLabel } from '../../core/services/gratuity.service';
import { apiError } from '../../core/services/benefits.service';
import { AuthService } from '../../core/services/auth.service';

type Dialog = 'modify' | 'settle' | 'enroll' | 'reverse' | null;

/** G4 automatic membership (sync from HR) and G2 gratuity modifications with audit trail. */
@Component({
  selector: 'app-gratuity-members',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Gratuity Members <app-help-link topic="gratuity-members" /></h1><p>Membership follows HR automatically: eligible staff join when the HR policy allows, and leavers move to settlement. Every change to a member's gratuity needs a reason and is kept in the audit trail.</p></div>
      @if (isAdmin()) { <div class="bn-actions"><button type="button" class="bn-btn primary" [disabled]="busy()" (click)="sync()"><i class="pi pi-sync" aria-hidden="true"></i> Sync membership with HR</button></div> }
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }
    @if (syncResult(); as s) {
      <div class="bn-alert info" role="status"><div>
        <b>HR sync:</b> {{ s.enrolled.length }} enrolled, {{ s.exitPending.length }} moved to settlement, {{ s.reactivated.length }} reactivated, {{ s.skipped.length }} not yet eligible.
        @if (s.skipped.length) { <details><summary>Not yet eligible</summary><ul>@for (k of s.skipped.slice(0, 50); track k.employeeId) { <li>{{ nameOf(k.employeeId) }}: {{ k.reason }}</li> }</ul></details> }
      </div></div>
    }

    <div class="bn-kpis">
      <div class="bn-kpi"><div class="label">Active members</div><div class="value">{{ count('ACTIVE') }}</div><div class="sub">{{ count(null) }} staff not yet members</div></div>
      <div class="bn-kpi"><div class="label">Awaiting settlement</div><div class="value">{{ count('EXIT_PENDING') }}</div></div>
      <div class="bn-kpi"><div class="label">Accrued gratuity</div><div class="value">{{ totalAccrued() | number:'1.2-2' }}</div><div class="sub">termination basis, today</div></div>
      <div class="bn-kpi"><div class="label">Settled</div><div class="value">{{ count('EXITED') }}</div></div>
    </div>

    <div class="bn-card bn-filters">
      <div class="bn-field" style="flex: 1; min-width: 200px"><label for="g-q">Search</label><input id="g-q" [(ngModel)]="q" placeholder="Name, member no or department" /></div>
      <div class="bn-field"><label for="g-s">Show</label><select id="g-s" [(ngModel)]="show"><option value="ALL">All</option><option value="ACTIVE">Active members</option><option value="EXIT_PENDING">Awaiting settlement</option><option value="EXITED">Settled</option><option value="NONE">Not members</option></select></div>
    </div>

    <div class="bn-table-wrap"><table class="bn-table">
      <thead><tr><th>Member</th><th>Employee</th><th>Status</th><th>Joined</th><th class="num">Service</th><th class="num">Wage</th><th class="num">Accrued</th><th class="num">If resigned</th><th class="num">Adjusted</th><th></th></tr></thead>
      <tbody>@for (m of visible(); track m.employee_id) {
        <tr><td>{{ m.member_no || '-' }}</td><td><b>{{ m.employee }}</b><br /><span class="muted">{{ m.department || '' }}</span></td>
          <td><span [class]="'bn-badge ' + badge(m)">{{ statusLabel(m) }}</span>@if (m.source === 'MANUAL') { <span class="muted"> manual</span> }</td>
          <td class="muted">{{ m.join_date || (m.eligible_from ? 'eligible ' + m.eligible_from : '-') }}</td>
          <td class="num">{{ m.service_years }} y</td><td class="num">{{ m.wage | number:'1.2-2' }}</td>
          <td class="num"><b>{{ (m.member_status === 'EXITED' ? m.settlement_amount : m.accrued) | number:'1.2-2' }}</b></td><td class="num">{{ m.on_resignation | number:'1.2-2' }}</td>
          <td class="num">{{ m.adjustments ? (m.adjustments | number:'1.2-2') : '' }}{{ m.adjusted_days ? ' ' + m.adjusted_days + 'd' : '' }}</td>
          <td>@if (isAdmin()) {
            @if (!m.member_id && m.employee_status === 'ACTIVE') { <button type="button" class="bn-btn sm" (click)="open('enroll', m)">Enrol</button> }
            @if (m.member_id && m.member_status !== 'EXITED') { <button type="button" class="bn-btn sm" (click)="open('modify', m)">Modify</button> <button type="button" class="bn-btn sm danger" (click)="open('settle', m)">Settle</button> }
          }</td></tr>
      } @empty { <tr><td colspan="10" class="bn-empty">No staff match.</td></tr> }</tbody>
    </table></div>

    <section class="bn-card">
      <h2><i class="pi pi-history" aria-hidden="true"></i> Gratuity modifications (audit trail)</h2>
      <div class="bn-table-wrap"><table class="bn-table">
        <thead><tr><th>When</th><th>Employee</th><th>Change</th><th class="num">Value</th><th>Effective</th><th class="num">Before</th><th class="num">After</th><th>Reason</th><th>By</th><th>Status</th><th></th></tr></thead>
        <tbody>@for (a of mods(); track a.id) {
          <tr [style.opacity]="a.is_active ? 1 : 0.55"><td class="muted">{{ a.created_at.slice(0, 16).replace('T', ' ') }}</td><td>{{ a.employee }}</td><td>{{ kindLabel(a.kind) }}</td>
            <td class="num">{{ a.kind === 'AMOUNT' && a.value > 0 ? '+' : '' }}{{ a.kind === 'SERVICE_DAYS' ? a.value + ' days' : (a.value | number:'1.2-2') }}</td><td>{{ a.effective_date }}</td>
            <td class="num">{{ a.previous_amount | number:'1.2-2' }}</td><td class="num">{{ a.new_amount | number:'1.2-2' }}</td><td>{{ a.reason }}</td><td class="muted">{{ a.created_by }}</td>
            <td>{{ a.is_active ? 'Active' : 'Reversed' }}@if (a.reversed_by) { <br /><span class="muted">{{ a.reversed_by }}</span> }</td>
            <td>@if (isAdmin() && a.is_active) { <button type="button" class="bn-btn sm" (click)="openReverse(a)">Reverse</button> }</td></tr>
        } @empty { <tr><td colspan="11" class="bn-empty">No modifications yet.</td></tr> }</tbody>
      </table></div>
    </section>

    @if (dialog(); as k) {
      <div class="bn-dialog-backdrop" (click)="dialog.set(null)">
        <div class="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="gm-title" (click)="$event.stopPropagation()">
          <h2 id="gm-title">{{ title(k) }}{{ sel() ? ': ' + sel()!.employee : '' }}</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <div class="bn-grid">
            @switch (k) {
              @case ('modify') {
                <div class="bn-field"><label for="m-k">What to change</label><select id="m-k" [(ngModel)]="f.kind">
                  <option value="AMOUNT">Add / subtract an amount</option><option value="SERVICE_DAYS">Add / subtract service days</option><option value="WAGE_OVERRIDE">Override the wage used</option></select></div>
                <div class="bn-field"><label for="m-v">{{ f.kind === 'SERVICE_DAYS' ? 'Days (negative to reduce)' : f.kind === 'WAGE_OVERRIDE' ? 'Wage' : 'Amount (negative to reduce)' }}</label><input id="m-v" type="number" [step]="f.kind === 'SERVICE_DAYS' ? 1 : 0.01" [(ngModel)]="f.value" /></div>
                <div class="bn-field"><label for="m-d">Effective date</label><input id="m-d" type="date" [(ngModel)]="f.date" /></div>
                <div class="bn-field full"><label for="m-r">Reason *</label><input id="m-r" [(ngModel)]="f.reason" placeholder="e.g. Prior service with group company" /></div>
                <p class="hint full">Current accrued gratuity: {{ sel()?.accrued | number:'1.2-2' }}. The change is kept in the audit trail and can be reversed.</p>
              }
              @case ('settle') {
                <div class="bn-field"><label for="s-d">Exit date</label><input id="s-d" type="date" [(ngModel)]="f.date" /></div>
                <div class="bn-field"><label for="s-r">Separation reason</label><select id="s-r" [(ngModel)]="f.exitReason">@for (r of reasons; track r) { <option [value]="r">{{ label(r) }}</option> }</select></div>
                <div class="bn-field full"><label for="s-n">Note</label><input id="s-n" [(ngModel)]="f.reason" /></div>
                <p class="hint full">The final gratuity is calculated under the policy for the exit date and reason, and the member is notified.</p>
              }
              @case ('enroll') {
                <div class="bn-field"><label for="e-d">Membership date</label><input id="e-d" type="date" [(ngModel)]="f.date" /></div>
                <p class="hint full">Use this only for exceptions; normally membership is created automatically from HR.</p>
              }
              @case ('reverse') {
                <div class="bn-field full"><label for="r-r">Reason for reversing *</label><input id="r-r" [(ngModel)]="f.reason" /></div>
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
export class GratuityMembersComponent implements OnInit {
  private api = inject(GratuityService);
  private auth = inject(AuthService);
  readonly reasons = REASONS;
  rows = signal<GratuityMember[]>([]);
  mods = signal<Modification[]>([]);
  syncResult = signal<SyncResult | null>(null);
  dialog = signal<Dialog>(null);
  sel = signal<GratuityMember | null>(null);
  revTarget: Modification | null = null;
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialogError = signal<string | null>(null);
  q = ''; show = 'ALL';
  f = { kind: 'AMOUNT', value: null as number | null, date: new Date().toISOString().slice(0, 10), reason: '', exitReason: 'TERMINATION' };
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));
  totalAccrued = computed(() => this.rows().filter(r => r.member_status === 'ACTIVE' || r.member_status === 'EXIT_PENDING').reduce((a, r) => a + (r.accrued || 0), 0));

  ngOnInit() { this.load(); }
  load() {
    this.api.members().subscribe({ next: r => this.rows.set(r), error: e => this.error.set(apiError(e)) });
    this.api.modifications().subscribe({ next: m => this.mods.set(m) });
  }
  label(r: string) { return reasonLabel(r); }
  nameOf(id: string) { return this.rows().find(r => r.employee_id === id)?.employee ?? id; }
  count(s: string | null) { return this.rows().filter(r => (s === null ? !r.member_id : r.member_status === s)).length; }
  statusLabel(m: GratuityMember) { return m.member_status === 'EXIT_PENDING' ? 'AWAITING SETTLEMENT' : m.member_status ?? 'NOT A MEMBER'; }
  badge(m: GratuityMember) { return m.member_status === 'ACTIVE' ? 'PAID' : m.member_status === 'EXIT_PENDING' ? 'PENDING' : m.member_status === 'EXITED' ? 'CANCELLED' : 'SKIPPED'; }
  kindLabel(k: string) { return ({ AMOUNT: 'Amount', SERVICE_DAYS: 'Service days', WAGE_OVERRIDE: 'Wage override' } as Record<string, string>)[k] ?? k; }
  title(k: Exclude<Dialog, null>) { return ({ modify: 'Modify gratuity', settle: 'Settle gratuity', enroll: 'Enrol manually', reverse: 'Reverse modification' } as const)[k]; }
  visible() {
    const q = this.q.trim().toLowerCase();
    return this.rows().filter(m => (this.show === 'ALL' || (this.show === 'NONE' ? !m.member_id : m.member_status === this.show))
      && (!q || `${m.employee} ${m.member_no ?? ''} ${m.department ?? ''}`.toLowerCase().includes(q)));
  }

  private reset() { this.f = { kind: 'AMOUNT', value: null, date: new Date().toISOString().slice(0, 10), reason: '', exitReason: 'TERMINATION' }; this.dialogError.set(null); }
  open(k: Exclude<Dialog, null>, m: GratuityMember) { this.reset(); this.sel.set(m); this.dialog.set(k); }
  openReverse(a: Modification) { this.reset(); this.sel.set(null); this.revTarget = a; this.dialog.set('reverse'); }

  sync() {
    this.busy.set(true);
    this.api.sync().subscribe({
      next: r => { this.busy.set(false); this.syncResult.set(r); this.flash.set(null); this.error.set(null); this.load(); },
      error: e => { this.busy.set(false); this.error.set(apiError(e)); },
    });
  }
  confirm(k: Exclude<Dialog, null>) {
    const m = this.sel();
    const done = (msg: string) => { this.busy.set(false); this.dialog.set(null); this.flash.set(msg); this.error.set(null); this.load(); };
    const fail = (e: unknown) => { this.busy.set(false); this.dialogError.set(apiError(e)); };
    if ((k === 'modify' || k === 'reverse') && this.f.reason.trim().length < 3) { this.dialogError.set('Please give a reason.'); return; }
    if (k === 'modify' && !Number.isFinite(Number(this.f.value))) { this.dialogError.set('Enter a value.'); return; }
    this.busy.set(true);
    if (k === 'modify' && m) {
      this.api.modify({ employeeId: m.employee_id, kind: this.f.kind, value: Number(this.f.value), reason: this.f.reason, effectiveDate: this.f.date })
        .subscribe({ next: r => done(`Gratuity modified. Accrued now ${r.calculation.amount.toFixed(2)}.`), error: fail });
    } else if (k === 'settle' && m) {
      this.api.settle(m.member_id!, this.f.date, this.f.exitReason, this.f.reason || undefined)
        .subscribe({ next: r => done(`${m.employee} settled: ${r.calculation.amount.toFixed(2)} (${r.calculation.entitlementPercent}% for ${reasonLabel(this.f.exitReason).toLowerCase()}).`), error: fail });
    } else if (k === 'enroll' && m) {
      this.api.enroll({ employeeId: m.employee_id, joinDate: this.f.date }).subscribe({ next: () => done(`${m.employee} enrolled.`), error: fail });
    } else if (k === 'reverse' && this.revTarget) {
      this.api.reverse(this.revTarget.id, this.f.reason).subscribe({ next: () => done('Modification reversed.'), error: fail });
    } else { this.busy.set(false); }
  }
}
