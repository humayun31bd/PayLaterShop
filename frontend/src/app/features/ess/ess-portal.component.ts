import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, catchError, of } from 'rxjs';
import { EssBalance, EssBenefits, EssLeave, EssLeaveType, EssLoanType, EssNotification, EssPayslipRow, EssProfile, EssSalarySlip, EssService } from '../../core/services/ess.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';

type Tab = 'overview' | 'leave' | 'payslips' | 'loans' | 'benefits' | 'notifications' | 'profile';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const errText = (e: unknown) => (e as { error?: { error?: string }; message?: string })?.error?.error ?? (e as Error)?.message ?? 'Something went wrong.';

/** Employee Self-Service portal: the signed-in employee's own leave, payslips, loans, notifications and profile. */
@Component({
  selector: 'app-ess-portal',
  standalone: true,
  imports: [FormsModule, DatePipe],
  templateUrl: './ess-portal.component.html',
  styleUrl: './ess-portal.component.scss',
})
export class EssPortalComponent {
  private api = inject(EssService);
  readonly cur = inject(TenantSettingsService);

  tab = signal<Tab>('overview');
  loading = signal(true);
  notLinked = signal<string | null>(null);
  error = signal<string | null>(null);
  ok = signal<string | null>(null);

  me = signal<EssProfile | null>(null);
  leaves = signal<EssLeave[]>([]);
  types = signal<EssLeaveType[]>([]);
  balances = signal<EssBalance[]>([]);
  balYear = signal(new Date().getFullYear());
  payslips = signal<EssPayslipRow[]>([]);
  loans = signal<Array<Record<string, any>>>([]);
  loanTypes = signal<EssLoanType[]>([]);
  notes = signal<EssNotification[]>([]);
  benefits = signal<EssBenefits | null>(null);

  unread = computed(() => this.notes().filter(n => !n.is_read).length);
  pendingLeaves = computed(() => this.leaves().filter(l => l.status === 'PENDING' || l.status === 'MANAGER_APPROVED').length);
  activeLoans = computed(() => this.loans().filter(l => ['APPROVED', 'DISBURSED'].includes(l['status'])));
  outstanding = computed(() => this.activeLoans().reduce((s, l) => s + Number(l['outstanding'] || 0), 0));
  lastPay = computed(() => this.payslips()[0] ?? null);
  quotaBalances = computed(() => this.balances().filter(b => b.entitled != null));

  // Apply leave
  lv = { leaveType: '', startDate: '', endDate: '', reason: '', halfDay: false };
  saving = signal(false);
  // Apply loan
  ln = { loanType: '', amount: 0, installments: 6, purpose: '' };
  preview = signal<{ eligible: boolean; violations: string[]; calc: Record<string, any> } | null>(null);
  // Payslip view
  slip = signal<{ payslip: Record<string, any>; employee: EssProfile; company: string } | null>(null);
  // Profile edit
  edit: Partial<EssProfile> = {};
  editing = signal(false);

  readonly tabs: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'overview', label: 'Overview', icon: 'pi pi-home' },
    { id: 'leave', label: 'Leave', icon: 'pi pi-calendar' },
    { id: 'payslips', label: 'Payslips', icon: 'pi pi-wallet' },
    { id: 'loans', label: 'Loans', icon: 'pi pi-money-bill' },
    { id: 'benefits', label: 'PF & Gratuity', icon: 'pi pi-shield' },
    { id: 'notifications', label: 'Notifications', icon: 'pi pi-bell' },
    { id: 'profile', label: 'My Profile', icon: 'pi pi-user' },
  ];

  constructor() { this.load(); this.loadSalary(); }

  // Monthly salary slip (from pay scale + attendance)
  readonly monthList = MONTHS;
  ssYear = signal(new Date().getFullYear());
  ssMonth = signal(new Date().getMonth() + 1);
  salary = signal<EssSalarySlip | null>(null);
  ssError = signal<string | null>(null);
  loadSalary(): void {
    this.salary.set(null); this.ssError.set(null);
    this.api.salarySlip(this.ssYear(), this.ssMonth()).subscribe({ next: s => this.salary.set(s), error: e => this.ssError.set(errText(e)) });
  }
  printSalary(): void {
    const el = document.querySelector('app-ess-portal .ss-slip'); if (!el) return;
    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]')).map(n => n.outerHTML).join('');
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'; document.body.appendChild(f);
    const d = f.contentDocument!; d.open();
    d.write(`<!doctype html><html><head><meta charset="utf-8"><title>Salary slip</title>${styles}<style>@page{size:A4;margin:12mm}body{background:#fff;margin:0}</style></head><body>${el.outerHTML}<div style="display:flex;justify-content:space-between;margin-top:60px"><span style="border-top:1px solid #000;width:28%;text-align:center">Prepared by</span><span style="border-top:1px solid #000;width:28%;text-align:center">Approved by</span><span style="border-top:1px solid #000;width:28%;text-align:center">Employee Signature</span></div></body></html>`);
    d.close();
    setTimeout(() => { f.contentWindow?.print(); setTimeout(() => f.remove(), 1000); }, 800);
  }

  monthName(m: number) { return MONTHS[(Number(m) || 1) - 1] ?? String(m); }
  money(n: unknown) { return `${this.cur.currencySymbol()} ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
  initials() { const p = this.me(); return p ? `${p.firstName?.[0] ?? ''}${p.lastName?.[0] ?? ''}`.toUpperCase() : ''; }
  statusClass(s: string) { return ({ APPROVED: 'ok', PAID: 'ok', DISBURSED: 'ok', SETTLED: 'muted', PENDING: 'warn', MANAGER_APPROVED: 'warn', IN_PROGRESS: 'warn', REJECTED: 'bad', CANCELLED: 'muted' } as Record<string, string>)[s] ?? 'muted'; }
  statusText(s: string) { return s === 'MANAGER_APPROVED' ? 'Manager approved' : s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' '); }

  private flash(msg: string) { this.ok.set(msg); this.error.set(null); setTimeout(() => this.ok.set(null), 4000); }
  private fail(e: unknown) { this.error.set(errText(e)); this.ok.set(null); }

  load(): void {
    this.loading.set(true);
    this.api.me().subscribe({
      next: p => {
        this.me.set(p); this.notLinked.set(null);
        const soft = <T>(o: import('rxjs').Observable<T>, d: T) => o.pipe(catchError(() => of(d)));
        forkJoin({
          lv: soft(this.api.leaves(), { leaves: [], types: [] }),
          bal: soft(this.api.balances(this.balYear()), { year: this.balYear(), presentDays: 0, balances: [] }),
          pay: soft(this.api.payslips(), [] as EssPayslipRow[]),
          loans: soft(this.api.loans(), [] as Array<Record<string, unknown>>),
          lt: soft(this.api.loanTypes(), [] as EssLoanType[]),
          notes: soft(this.api.notifications(), [] as EssNotification[]),
          ben: soft(this.api.benefits(), null as EssBenefits | null),
        }).subscribe(r => {
          this.benefits.set(r.ben);
          this.leaves.set(r.lv.leaves); this.types.set(r.lv.types); this.balances.set(r.bal.balances);
          this.payslips.set(r.pay); this.loans.set(r.loans as Array<Record<string, any>>); this.loanTypes.set(r.lt); this.notes.set(r.notes);
          if (!this.lv.leaveType && r.lv.types.length) this.lv.leaveType = r.lv.types[0].type;
          if (!this.ln.loanType && r.lt.length) this.ln.loanType = r.lt[0].id;
          this.loading.set(false);
        });
      },
      error: e => { this.loading.set(false); if ((e as { status?: number })?.status === 403) this.notLinked.set(errText(e)); else this.fail(e); },
    });
  }

  reloadBalances(): void { this.api.balances(this.balYear()).subscribe({ next: b => this.balances.set(b.balances), error: e => this.fail(e) }); }

  balanceFor(type: string) { return this.balances().find(b => b.type === type) ?? null; }
  leaveDays(): number {
    if (!this.lv.startDate || !this.lv.endDate) return 0;
    if (this.lv.halfDay) return 0.5;
    const d = (Date.parse(this.lv.endDate) - Date.parse(this.lv.startDate)) / 86400000 + 1;
    return d > 0 ? Math.round(d) : 0;
  }

  applyLeave(): void {
    if (this.lv.halfDay) this.lv.endDate = this.lv.startDate;
    this.saving.set(true);
    this.api.applyLeave({ ...this.lv, reason: this.lv.reason || undefined }).subscribe({
      next: () => { this.saving.set(false); this.flash('Leave request sent for approval.'); this.lv = { ...this.lv, startDate: '', endDate: '', reason: '', halfDay: false }; this.load(); },
      error: e => { this.saving.set(false); this.fail(e); },
    });
  }

  withdraw(l: EssLeave): void {
    if (!confirm(`Withdraw your ${l.leaveType} leave request (${l.startDate} to ${l.endDate})?`)) return;
    this.api.withdrawLeave(l.id).subscribe({ next: () => { this.flash('Leave request withdrawn.'); this.load(); }, error: e => this.fail(e) });
  }

  openSlip(p: EssPayslipRow): void { this.api.payslip(p.id).subscribe({ next: s => this.slip.set(s as never), error: e => this.fail(e) }); }
  printSlip(): void { window.print(); }

  previewLoan(): void {
    this.preview.set(null);
    if (!this.ln.loanType || !(this.ln.amount > 0) || !(this.ln.installments > 0)) return;
    this.api.previewLoan({ loanType: this.ln.loanType, amount: Number(this.ln.amount), installments: Number(this.ln.installments) })
      .subscribe({ next: p => this.preview.set(p as never), error: e => this.fail(e) });
  }

  applyLoan(): void {
    this.saving.set(true);
    this.api.applyLoan({ loanType: this.ln.loanType, amount: Number(this.ln.amount), installments: Number(this.ln.installments), purpose: this.ln.purpose || undefined }).subscribe({
      next: () => { this.saving.set(false); this.flash('Loan application submitted for approval.'); this.preview.set(null); this.ln = { ...this.ln, amount: 0, purpose: '' }; this.load(); },
      error: e => { this.saving.set(false); this.fail(e); },
    });
  }

  markAllRead(): void { this.api.markAllRead().subscribe({ next: () => this.notes.update(n => n.map(x => ({ ...x, is_read: 1 }))), error: e => this.fail(e) }); }

  startEdit(): void { const p = this.me(); if (!p) return; this.edit = { email: p.email, phone: p.phone, address: p.address, fatherName: p.fatherName, motherName: p.motherName }; this.editing.set(true); }
  saveProfile(): void {
    this.saving.set(true);
    this.api.updateMe(this.edit).subscribe({
      next: p => { this.me.set(p); this.saving.set(false); this.editing.set(false); this.flash('Profile updated.'); },
      error: e => { this.saving.set(false); this.fail(e); },
    });
  }

  onPhoto(ev: Event): void {
    const f = (ev.target as HTMLInputElement).files?.[0]; if (!f) return;
    if (f.size > 2_000_000) { this.error.set('Photo must be under 2 MB.'); return; }
    const r = new FileReader();
    r.onload = () => this.api.updateMe({ profilePicture: String(r.result) }).subscribe({ next: p => { this.me.set(p); this.flash('Photo updated.'); }, error: e => this.fail(e) });
    r.readAsDataURL(f);
  }
}
