import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BenefitsService, LoanDetail, ScheduleLine, apiError } from '../../core/services/benefits.service';
import { AuthService } from '../../core/services/auth.service';

type DialogKind = 'approve' | 'reject' | 'disburse' | 'repay' | 'settle' | 'reschedule' | 'modify' | 'cancel' | null;

/** Loan detail: approval path (req 2), schedule (3, 7), repayment/settlement (4, 5), reschedule (5), cancel (9), timeline. */
@Component({
  selector: 'app-loan-detail',
  imports: [FormsModule, DecimalPipe, RouterLink],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    @if (d(); as v) {
      <div class="bn-toolbar">
        <div>
          <h1>{{ v.loan.loan_no }} <span [class]="'bn-badge ' + v.loan.status">{{ v.loan.status }}</span></h1>
          <p>{{ v.employee.first_name }} {{ v.employee.last_name }} &middot; {{ v.employee.department_name || 'No department' }} &middot; {{ v.type.name }}
            &middot; Applied {{ v.loan.applied_at.slice(0, 10) }} ({{ v.loan.source }})</p>
        </div>
        <div class="bn-actions no-print">
          @if (v.loan.status === 'PENDING') {
            <button type="button" class="bn-btn success" (click)="openDialog('approve')"><i class="pi pi-check" aria-hidden="true"></i> Approve ({{ pendingRole() }})</button>
            <button type="button" class="bn-btn danger" (click)="openDialog('reject')"><i class="pi pi-times" aria-hidden="true"></i> Reject</button>
          }
          @if (v.loan.status === 'APPROVED') {
            <button type="button" class="bn-btn primary" (click)="openDialog('disburse')"><i class="pi pi-money-bill" aria-hidden="true"></i> Disburse</button>
          }
          @if (v.loan.status === 'DISBURSED') {
            <button type="button" class="bn-btn primary" (click)="openDialog('repay')"><i class="pi pi-wallet" aria-hidden="true"></i> Record repayment</button>
            <button type="button" class="bn-btn" (click)="openDialog('settle')"><i class="pi pi-check-circle" aria-hidden="true"></i> Settle in full</button>
          }
          @if (v.loan.status === 'APPROVED' || v.loan.status === 'DISBURSED') {
            <button type="button" class="bn-btn" (click)="openDialog('reschedule')"><i class="pi pi-refresh" aria-hidden="true"></i> Reschedule</button>
          }
          @if (canCancel()) {
            <button type="button" class="bn-btn danger" (click)="openDialog('cancel')"><i class="pi pi-ban" aria-hidden="true"></i> Cancel loan</button>
          }
          <button type="button" class="bn-btn" (click)="print()"><i class="pi pi-print" aria-hidden="true"></i> Print</button>
          <a class="bn-btn" routerLink="/benefits/loans">Back</a>
        </div>
      </div>

      <div class="bn-kpis">
        <div class="bn-kpi"><div class="label">Principal</div><div class="value">{{ v.loan.principal | number:'1.2-2' }}</div><div class="sub">{{ v.loan.interest_rate }}% {{ v.loan.interest_method }}</div></div>
        <div class="bn-kpi"><div class="label">Installment</div><div class="value">{{ v.loan.emi | number:'1.2-2' }}</div><div class="sub">x {{ v.loan.installments }}{{ v.loan.reschedule_count ? ' (rescheduled ' + v.loan.reschedule_count + 'x)' : '' }}</div></div>
        <div class="bn-kpi"><div class="label">Total payable</div><div class="value">{{ v.loan.total_payable | number:'1.2-2' }}</div><div class="sub">interest {{ v.loan.total_interest | number:'1.2-2' }}</div></div>
        <div class="bn-kpi"><div class="label">Paid</div><div class="value">{{ v.loan.paid_amount | number:'1.2-2' }}</div></div>
        <div class="bn-kpi"><div class="label">Outstanding</div><div class="value">{{ v.loan.outstanding | number:'1.2-2' }}</div>
          <div class="sub">{{ v.loan.disbursed_at ? 'disbursed ' + v.loan.disbursed_at.slice(0, 10) + ' (' + v.loan.disbursement_mode + ')' : 'not disbursed' }}</div></div>
      </div>

      @if (v.loan.reject_reason) { <div class="bn-alert error">Rejected: {{ v.loan.reject_reason }}</div> }
      @if (v.loan.cancel_reason) { <div class="bn-alert warn">Cancelled: {{ v.loan.cancel_reason }}</div> }

      <section class="bn-card">
        <h2><i class="pi pi-sitemap" aria-hidden="true"></i> Approval path</h2>
        <ol class="bn-steps" aria-label="Approval path">
          @for (a of v.approvals; track a.id; let last = $last) {
            <li><span [class]="'bn-badge ' + a.status">{{ a.level }}. {{ a.role.replace('_', ' ') }}: {{ a.status }}</span>
              @if (a.acted_by) { <span class="muted">by {{ a.acted_by }}{{ a.comment ? ' (' + a.comment + ')' : '' }}</span> }
              @if (!last) { <span class="arrow" aria-hidden="true">&rarr;</span> }</li>
          }
        </ol>
      </section>

      <div class="bn-tabs no-print" role="tablist">
        @for (t of tabs; track t.id) {
          <button type="button" role="tab" class="bn-tab" [class.active]="tab() === t.id" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)">{{ t.label }}</button>
        }
      </div>

      @if (tab() === 'schedule') {
        <section class="bn-card">
          <div class="bn-toolbar" style="margin-bottom: 0.5rem">
            <h2 style="margin: 0"><i class="pi pi-calendar" aria-hidden="true"></i> Repayment schedule</h2>
            @if (v.loan.status === 'APPROVED' || v.loan.status === 'DISBURSED') {
              <button type="button" class="bn-btn sm no-print" (click)="openDialog('modify')"><i class="pi pi-pencil" aria-hidden="true"></i> Modify schedule</button>
            }
          </div>
          <div class="bn-table-wrap"><table class="bn-table">
            <thead><tr><th>#</th><th>Due date</th><th class="num">Principal</th><th class="num">Interest</th><th class="num">Installment</th><th class="num">Paid</th><th>Status</th><th>Note</th></tr></thead>
            <tbody>
              @for (s of v.schedule; track s.id) {
                <tr><td>{{ s.installment_no }}</td><td>{{ s.due_date }}</td><td class="num">{{ s.principal | number:'1.2-2' }}</td><td class="num">{{ s.interest | number:'1.2-2' }}</td>
                  <td class="num">{{ s.amount | number:'1.2-2' }}</td><td class="num">{{ s.paid_amount | number:'1.2-2' }}</td>
                  <td><span [class]="'bn-badge ' + s.status">{{ s.status }}</span></td><td class="muted">{{ s.note || '' }}</td></tr>
              } @empty { <tr><td colspan="8" class="bn-empty">No active schedule.</td></tr> }
            </tbody>
            <tfoot><tr><td colspan="4">Total</td><td class="num">{{ scheduleTotal() | number:'1.2-2' }}</td><td class="num">{{ schedulePaid() | number:'1.2-2' }}</td><td colspan="2"></td></tr></tfoot>
          </table></div>
        </section>
      } @else if (tab() === 'payments') {
        <section class="bn-card">
          <h2><i class="pi pi-wallet" aria-hidden="true"></i> Repayments</h2>
          <div class="bn-table-wrap"><table class="bn-table">
            <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead>
            <tbody>@for (p of v.payments; track p.id) {
              <tr><td>{{ p.paid_on }}</td><td>{{ p.method }}</td><td>{{ p.reference || '-' }}</td><td class="num">{{ p.amount | number:'1.2-2' }}</td></tr>
            } @empty { <tr><td colspan="4" class="bn-empty">No repayments yet.</td></tr> }</tbody>
          </table></div>
        </section>
      } @else {
        <section class="bn-card">
          <h2><i class="pi pi-history" aria-hidden="true"></i> Timeline</h2>
          <ul class="bn-timeline">@for (e of v.events; track e.id) {
            <li><span class="when">{{ e.created_at.slice(0, 16).replace('T', ' ') }}</span><span><b>{{ e.event.replace('_', ' ') }}</b> by {{ e.actor }} <span class="muted mono">{{ eventDetail(e.details) }}</span></span></li>
          }</ul>
        </section>
      }
    } @else if (!error()) { <div class="bn-empty">Loading loan...</div> }

    @if (dialog(); as k) {
      <div class="bn-dialog-backdrop" (click)="closeDialog()" (keydown.escape)="closeDialog()">
        <div class="bn-dialog" role="dialog" aria-modal="true" [attr.aria-labelledby]="'dlg-title'" (click)="$event.stopPropagation()">
          <h2 id="dlg-title">{{ dialogTitle(k) }}</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <div class="bn-grid">
            @switch (k) {
              @case ('approve') { <div class="bn-field full"><label for="d-c">Comment (optional)</label><textarea id="d-c" rows="2" [(ngModel)]="form.comment"></textarea></div> }
              @case ('reject') { <div class="bn-field full"><label for="d-r">Reason *</label><textarea id="d-r" rows="2" [(ngModel)]="form.reason"></textarea></div> }
              @case ('cancel') {
                <div class="bn-field full"><label for="d-r">Cancellation reason *</label><textarea id="d-r" rows="2" [(ngModel)]="form.reason"></textarea>
                  <span class="hint">Pending and approved loans can be cancelled. Disbursed loans can only be cancelled by an admin before any repayment.</span></div>
              }
              @case ('disburse') {
                <div class="bn-field"><label for="d-m">Mode</label><select id="d-m" [(ngModel)]="form.mode"><option>BANK</option><option>CASH</option><option>CHEQUE</option><option>PAYROLL</option></select></div>
                <div class="bn-field"><label for="d-ref">Reference</label><input id="d-ref" [(ngModel)]="form.reference" /></div>
                <div class="bn-field"><label for="d-date">Date</label><input id="d-date" type="date" [(ngModel)]="form.date" /></div>
              }
              @case ('repay') {
                <div class="bn-field"><label for="d-a">Amount *</label><input id="d-a" type="number" min="0.01" step="0.01" [(ngModel)]="form.amount" />
                  <span class="hint">Outstanding {{ d()?.loan?.outstanding | number:'1.2-2' }}. Paying the full balance settles the loan automatically.</span></div>
                <div class="bn-field"><label for="d-m">Method</label><select id="d-m" [(ngModel)]="form.method"><option>CASH</option><option>BANK</option><option>PAYROLL</option><option>PF_ADJUST</option></select></div>
                <div class="bn-field"><label for="d-ref">Reference</label><input id="d-ref" [(ngModel)]="form.reference" /></div>
              }
              @case ('settle') {
                <p class="full">Pay the full outstanding balance of <b>{{ d()?.loan?.outstanding | number:'1.2-2' }}</b> now and close the loan.</p>
                <div class="bn-field"><label for="d-m">Method</label><select id="d-m" [(ngModel)]="form.method"><option>CASH</option><option>BANK</option></select></div>
                <div class="bn-field"><label for="d-ref">Reference</label><input id="d-ref" [(ngModel)]="form.reference" /></div>
              }
              @case ('reschedule') {
                <div class="bn-field"><label for="d-n">New number of installments *</label><input id="d-n" type="number" min="1" step="1" [(ngModel)]="form.installments" /></div>
                <div class="bn-field"><label for="d-date">New first due date</label><input id="d-date" type="date" [(ngModel)]="form.date" /></div>
                <div class="bn-field full"><label for="d-r">Reason</label><input id="d-r" [(ngModel)]="form.reason" /></div>
                <p class="hint full">Paid installments are kept. The remaining principal is spread over the new installments.</p>
              }
              @case ('modify') {
                <div class="bn-field"><label for="d-i">Installment #</label>
                  <select id="d-i" [(ngModel)]="form.installmentNo">@for (s of dueLines(); track s.id) { <option [ngValue]="s.installment_no">#{{ s.installment_no }} - {{ s.due_date }} - {{ s.amount | number:'1.2-2' }}</option> }</select></div>
                <div class="bn-field"><label for="d-act">Change</label>
                  <select id="d-act" [(ngModel)]="form.modifyAction"><option value="SKIP">Skip (move to end)</option><option value="CHANGE_DATE">Change due date</option><option value="CHANGE_AMOUNT">Change amount</option></select></div>
                @if (form.modifyAction === 'CHANGE_DATE') { <div class="bn-field"><label for="d-date">New due date</label><input id="d-date" type="date" [(ngModel)]="form.date" /></div> }
                @if (form.modifyAction === 'CHANGE_AMOUNT') { <div class="bn-field"><label for="d-a">New amount</label><input id="d-a" type="number" min="0.01" step="0.01" [(ngModel)]="form.amount" />
                  <span class="hint">The difference is balanced into the last installment, so the total stays the same.</span></div> }
                <div class="bn-field full"><label for="d-r">Reason</label><input id="d-r" [(ngModel)]="form.reason" /></div>
              }
            }
          </div>
          <div class="bn-dialog-actions">
            <button type="button" class="bn-btn" (click)="closeDialog()">Close</button>
            <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="confirm(k)">
              @if (busy()) { <i class="pi pi-spin pi-spinner" aria-hidden="true"></i> } Confirm
            </button>
          </div>
        </div>
      </div>
    }
  </div>
  `,
})
export class LoanDetailComponent implements OnInit {
  private api = inject(BenefitsService);
  private route = inject(ActivatedRoute);
  private auth = inject(AuthService);

  readonly tabs = [{ id: 'schedule', label: 'Schedule' }, { id: 'payments', label: 'Repayments' }, { id: 'timeline', label: 'Timeline' }];
  d = signal<LoanDetail | null>(null);
  tab = signal('schedule');
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialog = signal<DialogKind>(null);
  dialogError = signal<string | null>(null);
  busy = signal(false);
  form: { comment?: string; reason?: string; mode?: string; reference?: string; date?: string; amount?: number | null; method?: string; installments?: number | null; installmentNo?: number | null; modifyAction?: string } = {};

  private id = '';
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));
  pendingRole = computed(() => this.d()?.approvals.find(a => a.status === 'PENDING')?.role.replace('_', ' ') ?? '');
  dueLines = computed<ScheduleLine[]>(() => (this.d()?.schedule ?? []).filter(s => s.status === 'DUE'));
  scheduleTotal = computed(() => (this.d()?.schedule ?? []).filter(s => s.status !== 'SKIPPED').reduce((a, s) => a + s.amount, 0));
  schedulePaid = computed(() => (this.d()?.schedule ?? []).reduce((a, s) => a + (s.paid_amount ?? 0), 0));
  canCancel = computed(() => {
    const l = this.d()?.loan;
    if (!l) return false;
    if (l.status === 'PENDING' || l.status === 'APPROVED') return true;
    return l.status === 'DISBURSED' && l.paid_amount === 0 && this.isAdmin();
  });

  ngOnInit() {
    this.id = this.route.snapshot.paramMap.get('id') ?? '';
    if (this.route.snapshot.queryParamMap.get('created')) this.flash.set('Application submitted. The approval path has started and the employee has been notified.');
    this.load();
  }

  load() {
    this.api.loan(this.id).subscribe({ next: v => { this.d.set(v); this.error.set(null); }, error: e => this.error.set(apiError(e)) });
  }

  openDialog(k: Exclude<DialogKind, null>) {
    const l = this.d()?.loan;
    this.form = { mode: 'BANK', method: 'CASH', amount: k === 'repay' ? l?.emi ?? null : null, installments: null, modifyAction: 'SKIP', installmentNo: this.dueLines()[0]?.installment_no ?? null };
    this.dialogError.set(null);
    this.dialog.set(k);
  }
  closeDialog() { if (!this.busy()) this.dialog.set(null); }

  dialogTitle(k: Exclude<DialogKind, null>) {
    return ({ approve: `Approve at ${this.pendingRole()} level`, reject: 'Reject application', disburse: 'Disburse loan', repay: 'Record repayment', settle: 'Settle loan in full', reschedule: 'Reschedule loan', modify: 'Modify schedule', cancel: 'Cancel loan' } as const)[k];
  }

  confirm(k: Exclude<DialogKind, null>) {
    const f = this.form;
    let body: Record<string, unknown>;
    let action: string = k;
    switch (k) {
      case 'approve': body = { comment: f.comment }; break;
      case 'reject': if (!f.reason?.trim()) return this.dialogError.set('Please enter a reason.'); body = { reason: f.reason }; break;
      case 'cancel': if (!f.reason?.trim()) return this.dialogError.set('Please enter a reason.'); body = { reason: f.reason }; break;
      case 'disburse': body = { mode: f.mode, reference: f.reference, date: f.date || undefined }; break;
      case 'repay': if (!(Number(f.amount) > 0)) return this.dialogError.set('Enter an amount greater than zero.'); body = { amount: Number(f.amount), method: f.method, reference: f.reference }; break;
      case 'settle': body = { method: f.method, reference: f.reference }; break;
      case 'reschedule': if (!(Number(f.installments) >= 1)) return this.dialogError.set('Enter the new number of installments.'); body = { installments: Number(f.installments), firstDueDate: f.date || undefined, reason: f.reason }; break;
      case 'modify':
        action = 'modify-schedule';
        body = { reason: f.reason, changes: [{ installmentNo: f.installmentNo, action: f.modifyAction, dueDate: f.date, amount: f.amount != null ? Number(f.amount) : undefined }] };
        break;
    }
    this.busy.set(true);
    this.api.action<unknown>(this.id, action, body).subscribe({
      next: () => { this.busy.set(false); this.dialog.set(null); this.flash.set(`${this.dialogTitle(k)}: done.`); this.load(); },
      error: e => { this.busy.set(false); this.dialogError.set(apiError(e)); },
    });
  }

  eventDetail(details: string | null) {
    if (!details) return '';
    try {
      const o = JSON.parse(details) as Record<string, unknown>;
      return Object.entries(o).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(', ');
    } catch { return ''; }
  }

  print() { window.print(); }
}
