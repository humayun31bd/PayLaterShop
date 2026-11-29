import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HrService, PayrollRecord, Employee } from '../../../core/services/hr.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { AccessService } from '../../../core/services/access.service';
import { buildXlsx, downloadBlob, XlsxRow } from '../../../core/utils/xlsx.util';

/** One salary line on a slip / sheet, as defined by the employee's pay scale policy (or engine rules). */
export interface PayLine { code: string; name: string; amount: number; rule: string }

/** A payroll record with every policy line resolved, so all tabs show the same numbers. */
export interface PayView {
  rec: PayrollRecord;
  name: string;
  basic: number;
  earnings: PayLine[];      // basic + policy allowances + overtime
  deductions: PayLine[];    // policy deductions + absence + loans + fines + statutory
  gross: number;
  totalDeductions: number;
  net: number;
  onPolicy: boolean;        // true when the cycle used a pay scale
  issues: string[];         // WPS / bank readiness problems
}

export interface DepartmentPayrollSummary {
  departmentName: string;
  employeeCount: number;
  totalBasic: number;
  totalAllowances: number;
  totalOvertime: number;
  totalDeductions: number;
  totalNet: number;
  draftCount: number;
  approvedCount: number;
  paidCount: number;
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v: unknown) => Number(v) || 0;

@Component({
  selector: 'app-payroll',
  standalone: true,
  imports: [HelpLinkComponent, RouterLink, CommonModule, FormsModule, ReactiveFormsModule],
  templateUrl: './payroll.component.html',
  styleUrls: ['./payroll.component.scss']
})
export class PayrollComponent implements OnInit {
  private hrService = inject(HrService);
  private fb = inject(FormBuilder);
  tenantSettings = inject(TenantSettingsService);
  private access = inject(AccessService);
  isAdmin = computed(() => ['SUPERADMIN', 'TENANT_ADMIN'].includes(this.access.role()));

  activeTab = signal<'ENGINE' | 'PAYSHEET' | 'PAYSLIPS' | 'WPS' | 'POLICY'>('ENGINE');
  records = signal<PayrollRecord[]>([]);
  employees = signal<Employee[]>([]);
  isLoading = signal(true);
  isGenerating = signal(false);
  isBatchProcessing = signal(false);
  message = signal<{ type: 'ok' | 'err'; text: string } | null>(null);

  selectedMonth = signal<number>(new Date().getMonth() + 1);
  selectedYear = signal<number>(new Date().getFullYear());
  departmentFilter = signal<string>('ALL');
  statusFilter = signal<string>('ALL');
  searchQuery = signal<string>('');

  showGenerateDialog = signal(false);
  showPayslipDialog = signal(false);
  selectedPayslip = signal<PayView | null>(null);

  generateForm: FormGroup = this.fb.group({
    month: [new Date().getMonth() + 1, Validators.required],
    year: [new Date().getFullYear(), Validators.required],
    departmentName: ['ALL'],
    startDate: [''],
    endDate: ['']
  });

  months = [
    { value: 1, name: 'January' }, { value: 2, name: 'February' }, { value: 3, name: 'March' },
    { value: 4, name: 'April' }, { value: 5, name: 'May' }, { value: 6, name: 'June' },
    { value: 7, name: 'July' }, { value: 8, name: 'August' }, { value: 9, name: 'September' },
    { value: 10, name: 'October' }, { value: 11, name: 'November' }, { value: 12, name: 'December' }
  ];
  years = (() => { const y = new Date().getFullYear(); return [y - 2, y - 1, y, y + 1]; })();

  /** Country-aware wording: Saudi WPS / GOSI vs Bangladesh bank advice / PF. */
  isSaudi = computed(() => (this.tenantSettings.countryCode() || 'SA').toUpperCase() === 'SA');
  statutoryLabel = computed(() => this.isSaudi() ? 'GOSI Social Insurance' : 'Statutory Deduction');
  wpsTitle = computed(() => this.isSaudi()
    ? 'Wage Protection System (WPS): Salary Information File (SIF)'
    : 'Bank Salary Advice & Disbursement File');
  wpsSubtitle = computed(() => this.isSaudi()
    ? 'MHRSD / Mudad WPS file. Only APPROVED or PAID salaries are exported. Every employee needs an ID number.'
    : 'Bank advice for salary transfer. Only APPROVED or PAID salaries are exported, with the net amount in words.');
  periodLabel = computed(() => `${this.months[this.selectedMonth() - 1]?.name} ${this.selectedYear()}`);

  departments = computed(() => {
    const set = new Set<string>();
    for (const r of this.records()) if (r.departmentName) set.add(r.departmentName);
    return Array.from(set).sort();
  });

  /** Every record resolved through the pay policy. */
  views = computed<PayView[]>(() => this.records().map(r => this.toView(r)));

  filteredViews = computed(() => {
    let list = this.views();
    const dept = this.departmentFilter();
    const st = this.statusFilter();
    const q = this.searchQuery().toLowerCase().trim();
    if (dept !== 'ALL') list = list.filter(v => v.rec.departmentName === dept);
    if (st !== 'ALL') list = list.filter(v => v.rec.status === st);
    if (q) {
      list = list.filter(v => v.name.toLowerCase().includes(q)
        || (v.rec.departmentName || '').toLowerCase().includes(q)
        || (v.rec.designationName || '').toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => (a.rec.departmentName || '').localeCompare(b.rec.departmentName || '') || a.name.localeCompare(b.name));
  });

  /** Kept for template compatibility. */
  filteredRecords = computed(() => this.filteredViews().map(v => v.rec));

  /** Union of earning / deduction columns present this period, in policy order (for the paysheet). */
  earningCols = computed(() => this.columns(this.filteredViews().map(v => v.earnings)));
  deductionCols = computed(() => this.columns(this.filteredViews().map(v => v.deductions)));

  totalNetSalary = computed(() => r2(this.filteredViews().reduce((s, v) => s + v.net, 0)));
  totalBasicSalary = computed(() => r2(this.filteredViews().reduce((s, v) => s + v.basic, 0)));
  totalGross = computed(() => r2(this.filteredViews().reduce((s, v) => s + v.gross, 0)));
  totalAllowances = computed(() => r2(this.totalGross() - this.totalBasicSalary()));
  totalDeductions = computed(() => r2(this.filteredViews().reduce((s, v) => s + v.totalDeductions, 0)));
  colTotal(kind: 'E' | 'D', code: string) {
    return r2(this.filteredViews().reduce((s, v) => s + this.amt(kind === 'E' ? v.earnings : v.deductions, code), 0));
  }

  draftCount = computed(() => this.records().filter(r => r.status === 'DRAFT').length);
  approvedCount = computed(() => this.records().filter(r => r.status === 'APPROVED').length);
  paidCount = computed(() => this.records().filter(r => r.status === 'PAID').length);
  policyCount = computed(() => this.views().filter(v => v.onPolicy).length);

  /** WPS: only approved / paid salaries can be disbursed. */
  wpsViews = computed(() => this.filteredViews().filter(v => v.rec.status === 'APPROVED' || v.rec.status === 'PAID'));
  wpsReady = computed(() => this.wpsViews().filter(v => v.issues.length === 0));
  wpsBlocked = computed(() => this.wpsViews().filter(v => v.issues.length > 0));
  wpsTotal = computed(() => r2(this.wpsReady().reduce((s, v) => s + v.net, 0)));
  wpsByMethod = computed(() => {
    const m = new Map<string, { method: string; count: number; total: number }>();
    for (const v of this.wpsReady()) {
      const k = v.rec.paymentMethod || 'BANK';
      const e = m.get(k) ?? { method: k, count: 0, total: 0 };
      e.count++; e.total = r2(e.total + v.net); m.set(k, e);
    }
    return [...m.values()];
  });

  departmentSummaries = computed<DepartmentPayrollSummary[]>(() => {
    const map = new Map<string, DepartmentPayrollSummary>();
    for (const v of this.views()) {
      const dept = v.rec.departmentName || 'General Staff';
      const item = map.get(dept) ?? {
        departmentName: dept, employeeCount: 0, totalBasic: 0, totalAllowances: 0, totalOvertime: 0,
        totalDeductions: 0, totalNet: 0, draftCount: 0, approvedCount: 0, paidCount: 0
      };
      const ot = this.amt(v.earnings, 'OVERTIME');
      item.employeeCount++;
      item.totalBasic = r2(item.totalBasic + v.basic);
      item.totalOvertime = r2(item.totalOvertime + ot);
      item.totalAllowances = r2(item.totalAllowances + v.gross - v.basic - ot);
      item.totalDeductions = r2(item.totalDeductions + v.totalDeductions);
      item.totalNet = r2(item.totalNet + v.net);
      if (v.rec.status === 'PAID') item.paidCount++;
      else if (v.rec.status === 'APPROVED') item.approvedCount++;
      else item.draftCount++;
      map.set(dept, item);
    }
    return Array.from(map.values()).sort((a, b) => b.totalNet - a.totalNet);
  });

  /** Policy reference shown in the "Pay Policy" tab: the rules this engine applies. */
  policyRules = computed(() => [
    { area: 'Earnings', rule: 'Basic salary and allowances come from the employee\'s Pay Scale (Payroll Policy & Pay Scales). FIXED amounts or % of Basic / Gross.' },
    { area: 'Employees without a pay scale', rule: 'Basic, House Rent, Transport and Other allowance from the employee profile.' },
    { area: 'Absence', rule: 'Each ABSENT day in the cycle deducts Basic / 30.' },
    { area: 'Overtime', rule: 'Approved overtime hours x (Basic / 240) x 1.5.' },
    { area: 'Loans & advances', rule: 'Monthly installment of approved loans plus Staff Benefit loan installments due this month.' },
    { area: 'Statutory', rule: this.isSaudi()
        ? 'GOSI as defined on the pay scale. Employees without a scale: 9.75% of (Basic + Housing) when they have an ID number.'
        : 'Provident Fund, Welfare Fund, Revenue Stamp, Income Tax and others exactly as defined on the pay scale.' },
    { area: 'Locking', rule: 'Re-running a cycle recalculates DRAFT salaries only. APPROVED and PAID salaries are never changed.' },
    { area: 'Approval & payment', rule: 'Draft > Approved > Paid. Only approved or paid salaries go into the bank / WPS file. Paying recovers benefit loan installments.' },
  ]);

  ngOnInit() {
    this.tenantSettings.load().subscribe();
    this.loadPayroll();
  }

  // ---------- policy resolution ----------
  private toView(r: PayrollRecord): PayView {
    const basic = r2(num(r.basicSalary));
    const comps = Array.isArray(r.components) ? r.components : null;
    const earnings: PayLine[] = [{ code: 'BASIC', name: 'Basic Salary', amount: basic, rule: 'Pay scale basic' }];
    const deductions: PayLine[] = [];
    const ruleOf = (c: any) => c.calcType === 'PERCENT' ? `${c.value}% of ${c.base === 'GROSS' ? 'Gross' : 'Basic'}` : 'Fixed';

    if (comps && comps.length) {
      for (const c of comps) {
        if (c.active === false || !num(c.amount)) continue;
        (c.kind === 'ALLOWANCE' ? earnings : deductions).push({ code: c.code, name: c.name, amount: r2(c.amount), rule: ruleOf(c) });
      }
    } else {
      const add = (code: string, name: string, v: unknown) => num(v) && earnings.push({ code, name, amount: r2(num(v)), rule: 'Employee profile' });
      add('HOUSE_RENT', 'House Rent Allowance', r.housingAllowance);
      add('TRANSPORT', 'Transport Allowance', r.transportAllowance);
      add('OTHER', 'Other Allowance', r.otherAllowance);
    }
    const ot = r2(num(r.overtimePay));
    if (ot) earnings.push({ code: 'OVERTIME', name: `Overtime (${num(r.overtimeHours)} hrs)`, amount: ot, rule: 'Basic / 240 x 1.5' });

    // Engine-side deductions not in the pay scale snapshot.
    const policyGosi = r2(deductions.filter(d => d.code === 'GOSI').reduce((s, d) => s + d.amount, 0));
    const gosi = r2(num(r.gosiDeduction));
    if (gosi > policyGosi) deductions.push({ code: 'GOSI', name: this.statutoryLabel(), amount: r2(gosi - policyGosi), rule: '9.75% of Basic + Housing' });
    const absent = num(r.absentDays);
    if (absent) deductions.push({ code: 'ABSENT', name: `Absence (${absent} day${absent === 1 ? '' : 's'})`, amount: r2((basic / 30) * absent), rule: 'Basic / 30 per day' });
    const loan = r2(num(r.loanDeduction));
    if (loan) deductions.push({ code: 'LOAN', name: 'Loan / Advance Installment', amount: loan, rule: 'Approved loans' });
    const fines = r2(num(r.finesPenalties));
    if (fines) deductions.push({ code: 'FINES', name: 'Fines & Penalties', amount: fines, rule: 'Manual' });

    const gross = r2(earnings.reduce((s, e) => s + e.amount, 0));
    let totalDeductions = r2(deductions.reduce((s, d) => s + d.amount, 0));
    const net = r2(num(r.netSalary));
    // Reconcile with the stored net (manual edits): any gap is shown, never hidden.
    const gap = r2(gross - totalDeductions - net);
    if (Math.abs(gap) >= 0.01 && net > 0) {
      deductions.push({ code: 'ADJUST', name: gap > 0 ? 'Other Adjustment' : 'Adjustment (credit)', amount: gap, rule: 'Difference to approved net' });
      totalDeductions = r2(totalDeductions + gap);
    }

    const issues: string[] = [];
    if (this.isSaudi() && !r.nationalId) issues.push('No National / Iqama ID');
    if (net <= 0) issues.push('Net pay is zero');
    if (!r.paymentMethod) issues.push('No payment method');
    if ((r.paymentMethod || 'BANK') === 'BANK' && !r.bankAccountNo) issues.push('No bank account number');

    return {
      rec: r, name: `${r.firstName || ''} ${r.lastName || ''}`.trim() || 'Employee',
      basic, earnings, deductions, gross, totalDeductions, net, onPolicy: !!(comps && comps.length), issues
    };
  }

  private columns(lists: PayLine[][]) {
    const seen = new Map<string, string>();
    for (const l of lists) for (const x of l) if (!seen.has(x.code)) seen.set(x.code, x.code === 'OVERTIME' ? 'Overtime' : x.code === 'ABSENT' ? 'Absence' : x.name);
    return [...seen.entries()].map(([code, name]) => ({ code, name }));
  }

  amt(lines: PayLine[], code: string) { return r2(lines.filter(l => l.code === code).reduce((s, l) => s + l.amount, 0)); }

  // ---------- data ----------
  loadPayroll() {
    this.isLoading.set(true);
    this.hrService.getPayroll({ month: this.selectedMonth(), year: this.selectedYear(), department: 'ALL', status: 'ALL' }).subscribe({
      next: data => { this.records.set(data || []); this.isLoading.set(false); },
      error: err => { this.isLoading.set(false); this.flash('err', err.error?.error || 'Failed to load payroll.'); }
    });
  }

  onPeriodChange() { this.loadPayroll(); }

  private flash(type: 'ok' | 'err', text: string) { this.message.set({ type, text }); }

  setPeriodPreset(preset: 'FULL_MONTH' | '26_TO_25') {
    const v = this.generateForm.value;
    const y = Number(v.year), m = Number(v.month);
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (preset === 'FULL_MONTH') {
      this.generateForm.patchValue({ startDate: iso(new Date(y, m - 1, 1)), endDate: iso(new Date(y, m, 0)) });
    } else {
      this.generateForm.patchValue({ startDate: iso(new Date(y, m - 2, 26)), endDate: iso(new Date(y, m - 1, 25)) });
    }
  }

  openGenerateDialog() {
    this.generateForm.patchValue({ month: this.selectedMonth(), year: this.selectedYear(), departmentName: 'ALL' });
    this.setPeriodPreset('FULL_MONTH');
    this.showGenerateDialog.set(true);
  }

  executeGeneratePayroll() {
    this.isGenerating.set(true);
    const val = this.generateForm.value;
    this.hrService.generatePayroll({
      month: Number(val.month), year: Number(val.year),
      department: val.departmentName === 'ALL' ? undefined : val.departmentName,
      startDate: val.startDate, endDate: val.endDate
    }).subscribe({
      next: (res: any) => {
        this.isGenerating.set(false);
        this.showGenerateDialog.set(false);
        this.selectedMonth.set(Number(val.month));
        this.selectedYear.set(Number(val.year));
        this.flash('ok', res?.message || 'Payroll cycle calculated.');
        this.loadPayroll();
      },
      error: err => { this.isGenerating.set(false); this.flash('err', 'Payroll execution error: ' + (err.error?.error || err.message)); }
    });
  }

  executeBatchAction(action: 'APPROVE_ALL' | 'MARK_ALL_PAID' | 'DELETE_ALL_DRAFTS') {
    const scope = this.departmentFilter() === 'ALL' ? 'all departments' : this.departmentFilter();
    const msg = action === 'APPROVE_ALL' ? `Approve all DRAFT salaries of ${scope} for ${this.periodLabel()}? Approved salaries are locked.`
      : action === 'MARK_ALL_PAID' ? `Mark all APPROVED salaries of ${scope} for ${this.periodLabel()} as PAID? Loan installments will be recovered.`
      : `Delete all DRAFT salaries of ${scope} for ${this.periodLabel()} so you can re-run the cycle?`;
    if (!confirm(msg)) return;
    this.isBatchProcessing.set(true);
    this.hrService.batchPayrollAction({
      month: this.selectedMonth(), year: this.selectedYear(),
      department: this.departmentFilter() === 'ALL' ? undefined : this.departmentFilter(), action
    }).subscribe({
      next: res => { this.isBatchProcessing.set(false); this.flash('ok', res.message || 'Done.'); this.loadPayroll(); },
      error: err => { this.isBatchProcessing.set(false); this.flash('err', 'Batch operation failed: ' + (err.error?.error || err.message)); }
    });
  }

  setStatus(rec: PayrollRecord, status: 'APPROVED' | 'PAID') {
    const who = `${rec.firstName || 'Employee'} ${rec.lastName || ''}`.trim();
    if (!confirm(status === 'PAID' ? `Mark salary as PAID for ${who}?` : `Approve salary for ${who}? It will be locked.`)) return;
    this.hrService.updatePayrollRecord(rec.id, { status }).subscribe({
      next: (res: any) => { const j = res?.journal; this.flash(j && !j.posted ? 'err' : 'ok', `${who}: ${status}.` + (j ? (j.posted ? ` Journal ${j.voucherNumber} posted.` : ` ${j.reason}`) : '')); this.loadPayroll(); },
      error: err => this.flash('err', 'Failed to update status: ' + (err.error?.error || err.message))
    });
  }
  postJournal() {
    this.isBatchProcessing.set(true);
    this.hrService.batchPayrollAction({ month: this.selectedMonth(), year: this.selectedYear(), department: this.departmentFilter() === 'ALL' ? undefined : this.departmentFilter(), action: 'POST_JOURNAL' }).subscribe({
      next: res => { this.isBatchProcessing.set(false); this.flash(res.success ? 'ok' : 'err', res.message || 'Done.'); },
      error: err => { this.isBatchProcessing.set(false); this.flash('err', 'Posting failed: ' + (err.error?.error || err.message)); }
    });
  }
  reopen(rec: PayrollRecord) {
    const who = `${rec.firstName || 'Employee'} ${rec.lastName || ''}`.trim();
    const reason = prompt(`Reopen ${who}'s APPROVED salary to DRAFT? This is recorded in the audit log.\nReason:`);
    if (!reason || reason.trim().length < 3) return;
    this.hrService.updatePayrollRecord(rec.id, { status: 'DRAFT', reason: reason.trim() }).subscribe({
      next: () => { this.flash('ok', `${who}: reopened to DRAFT.`); this.loadPayroll(); },
      error: err => this.flash('err', 'Reopen failed: ' + (err.error?.error || err.message))
    });
  }
  reopenAll() {
    const scope = this.departmentFilter() === 'ALL' ? 'all departments' : this.departmentFilter();
    const reason = prompt(`Reopen all APPROVED (not paid) salaries of ${scope} for ${this.periodLabel()} to DRAFT? This is audited.\nReason:`);
    if (!reason || reason.trim().length < 3) return;
    this.isBatchProcessing.set(true);
    this.hrService.batchPayrollAction({ month: this.selectedMonth(), year: this.selectedYear(), department: this.departmentFilter() === 'ALL' ? undefined : this.departmentFilter(), action: 'REOPEN_ALL', reason: reason.trim() }).subscribe({
      next: res => { this.isBatchProcessing.set(false); this.flash('ok', res.message || 'Reopened.'); this.loadPayroll(); },
      error: err => { this.isBatchProcessing.set(false); this.flash('err', 'Reopen failed: ' + (err.error?.error || err.message)); }
    });
  }
  markAsPaid(rec: PayrollRecord) { this.setStatus(rec, 'PAID'); }

  viewPayslip(v: PayView) { this.selectedPayslip.set(v); this.showPayslipDialog.set(true); }
  closePayslipDialog() { this.showPayslipDialog.set(false); }

  // ---------- words ----------
  inWords(n: number): string {
    const cur = this.tenantSettings.currencyCode() || 'SAR';
    const bd = cur === 'BDT';
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = (x: number) => x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ' ' + ones[x % 10] : ''}`;
    const three = (x: number) => [x >= 100 ? `${ones[Math.floor(x / 100)]} Hundred` : '', two(x % 100)].filter(Boolean).join(' ');
    const south = (x: number): string => {
      if (!x) return '';
      const cr = Math.floor(x / 1e7), lk = Math.floor(x / 1e5) % 100, th = Math.floor(x / 1000) % 100;
      return [cr ? `${south(cr)} Crore` : '', lk ? `${two(lk)} Lakh` : '', th ? `${two(th)} Thousand` : '', three(x % 1000)].filter(Boolean).join(' ');
    };
    const intl = (x: number): string => {
      if (!x) return '';
      const parts: string[] = [];
      for (const [v, w] of [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']] as const) {
        if (x >= v) { parts.push(`${three(Math.floor(x / v) % 1000)} ${w}`); x %= v; }
      }
      if (x) parts.push(three(x));
      return parts.join(' ');
    };
    const v = Math.round(Math.abs(n || 0) * 100);
    const whole = Math.floor(v / 100), cents = v % 100;
    const major = bd ? 'Taka' : cur === 'SAR' ? 'Saudi Riyals' : cur;
    const minor = bd ? 'Paisa' : cur === 'SAR' ? 'Halalas' : 'Cents';
    const w = (bd ? south(whole) : intl(whole)) || 'Zero';
    return bd ? `Taka ${w}${cents ? ` and ${two(cents)} Paisa` : ''} Only` : `${major} ${w}${cents ? ` and ${two(cents)} ${minor}` : ''} Only`;
  }

  // ---------- print ----------
  private printOnly(selector: string, title: string, css: string) {
    const el = document.querySelector(selector) as HTMLElement | null;
    if (!el) return;
    const w = window.open('', '_blank', 'width=1100,height=800');
    if (!w) { this.flash('err', 'Allow pop-ups to print.'); return; }
    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]')).map(s => s.outerHTML).join('');
    w.document.write(`<html><head><title>${title}</title>${styles}<style>
      body { background: #fff !important; margin: 0; font-family: Arial, sans-serif; color: #0f172a; }
      .no-print { display: none !important; } ${css}</style></head><body>${el.outerHTML}</body></html>`);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 400);
  }

  printPayslip() {
    this.printOnly('app-payroll .payslip-content', `Payslip ${this.selectedPayslip()?.name ?? ''} ${this.periodLabel()}`,
      '@page { size: A4 portrait; margin: 12mm; } .payslip-content { padding: 0 !important; }');
  }

  printPaysheet() {
    this.printOnly('app-payroll .paysheet-print', `Paysheet ${this.periodLabel()}`,
      `@page { size: A3 landscape; margin: 8mm; } table { width: 100%; border-collapse: collapse; font-size: 7pt; }
       th, td { border: 1px solid #94a3b8; padding: 2px 4px !important; } thead { display: table-header-group; }
       .table-container { overflow: visible !important; box-shadow: none !important; } .actions-col { display: none !important; }`);
  }

  // ---------- exports ----------
  exportPaysheetXlsx() {
    const vs = this.filteredViews();
    if (!vs.length) { this.flash('err', 'No payroll records to export.'); return; }
    const E = this.earningCols(), D = this.deductionCols();
    const head = ['SL', 'Employee', 'Department', 'Designation', 'Present', 'Absent', ...E.map(c => c.name), 'Gross', ...D.map(c => c.name), 'Total Deductions', 'Net Payable', 'Status'];
    const rows: XlsxRow[] = [
      { cells: [`${this.tenantSettings.tenantName() || 'Company'}: Paysheet ${this.periodLabel()}`], style: 'title' },
      { cells: [] }, { cells: head, style: 'header' },
      ...vs.map((v, i) => ({ cells: [i + 1, v.name, v.rec.departmentName || '', v.rec.designationName || '', num(v.rec.presentDays), num(v.rec.absentDays),
        ...E.map(c => this.amt(v.earnings, c.code)), v.gross, ...D.map(c => this.amt(v.deductions, c.code)), v.totalDeductions, v.net, v.rec.status] })),
      { cells: ['', 'TOTAL', '', '', '', '', ...E.map(c => this.colTotal('E', c.code)), this.totalGross(), ...D.map(c => this.colTotal('D', c.code)), this.totalDeductions(), this.totalNetSalary(), ''], style: 'bold' },
      { cells: [] }, { cells: [`Net payable in words: ${this.inWords(this.totalNetSalary())}`] }
    ];
    downloadBlob(buildXlsx([{ name: 'Paysheet', rows, widths: [5, 26, 18, 18, 8, 8, ...E.map(() => 13), 13, ...D.map(() => 13), 14, 14, 10] }]),
      `Paysheet_${this.selectedYear()}_${String(this.selectedMonth()).padStart(2, '0')}.xlsx`);
  }

  /** Bank-specific salary upload formats. GENERIC keeps the original bank advice / WPS layout. */
  readonly bankFormats = [
    { id: 'GENERIC', label: 'Bank advice / WPS (CSV)' },
    { id: 'DBBL', label: 'Dutch-Bangla Bank (DBBL) bulk upload' },
    { id: 'BRAC', label: 'BRAC Bank salary upload' },
    { id: 'BEFTN', label: 'BEFTN (any BD bank, routing no.)' },
    { id: 'ALRAJHI', label: 'Al Rajhi Bank payroll (WPS)' },
  ];
  bankFormat = signal('GENERIC');

  exportBankFile() {
    const f = this.bankFormat();
    if (f === 'GENERIC') return this.exportWpsCsv();
    // Bank uploads carry only bank-paid staff with an account number.
    const vs = this.wpsReady().filter(v => (v.rec.paymentMethod || 'BANK') === 'BANK');
    if (!vs.length) { this.flash('err', 'No bank-paid salary is ready. Approve payroll and add employee bank account numbers first.'); return; }
    const period = `${this.selectedYear()}${String(this.selectedMonth()).padStart(2, '0')}`;
    const mon = new Date(this.selectedYear(), this.selectedMonth() - 1, 1).toLocaleString('en', { month: 'short' }).toUpperCase();
    const ref = (v: PayView) => `SAL ${mon}${this.selectedYear()} ${v.rec.employeeId}`.slice(0, 35);
    const acc = (v: PayView) => String(v.rec.bankAccountNo || '').replace(/\s+/g, '');
    const q = (s: unknown) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    let headers: string[]; let rows: unknown[][];
    if (f === 'DBBL') {
      headers = ['SL', 'Account Number', 'Account Name', 'Amount', 'Narration'];
      rows = vs.map((v, i) => [i + 1, acc(v), v.name, v.net.toFixed(2), ref(v)]);
    } else if (f === 'BRAC') {
      headers = ['Beneficiary Account No', 'Beneficiary Name', 'Amount', 'Currency', 'Remarks', 'Employee ID'];
      rows = vs.map(v => [acc(v), v.name, v.net.toFixed(2), 'BDT', ref(v), v.rec.employeeId]);
    } else if (f === 'BEFTN') {
      headers = ['SL', 'Beneficiary Name', 'Bank Name', 'Branch Name', 'Routing Number', 'Account Number', 'Account Type', 'Amount', 'Purpose'];
      rows = vs.map((v, i) => [i + 1, v.name, v.rec.bankName, v.rec.bankBranch, v.rec.bankRouting, acc(v), 'SAVINGS', v.net.toFixed(2), ref(v)]);
      const noRouting = vs.filter(v => !v.rec.bankRouting).length;
      if (noRouting) this.flash('err', `${noRouting} employee(s) have no routing number. BEFTN needs it.`);
    } else {
      headers = ['Employee ID', 'Employee Name', 'National/Iqama ID', 'IBAN', 'Bank', 'Basic Salary', 'Housing Allowance', 'Other Earnings', 'Deductions', 'Net Salary', 'Currency', 'Payment Reference'];
      rows = vs.map(v => { const h = this.amt(v.earnings, 'HOUSE_RENT'); return [v.rec.employeeId, v.name, v.rec.nationalId, acc(v), v.rec.bankName || 'RJHI', v.basic.toFixed(2), h.toFixed(2), r2(v.gross - v.basic - h).toFixed(2), v.totalDeductions.toFixed(2), v.net.toFixed(2), 'SAR', ref(v)]; });
      const badIban = vs.filter(v => !/^SA\d{22}$/.test(acc(v).toUpperCase())).length;
      if (badIban) this.flash('err', `${badIban} account(s) are not a valid Saudi IBAN (SA + 22 digits).`);
    }
    const total = r2(vs.reduce((s, v) => s + v.net, 0));
    const csv = '\uFEFF' + [headers.map(q).join(','), ...rows.map(r => r.map(c => typeof c === 'number' || /^\d+(\.\d+)?$/.test(String(c ?? '')) && String(c).length < 12 ? String(c) : q(c)).join(','))].join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${f}_Salary_${period}.csv`, 'text/csv');
    const skipped = this.wpsReady().length - vs.length;
    this.flash('ok', `${f} file: ${vs.length} transfers, total ${total.toLocaleString()}.` + (skipped ? ` ${skipped} cash-paid excluded.` : '') + (this.wpsBlocked().length ? ` ${this.wpsBlocked().length} blocked (see issues).` : ''));
  }

  /** WPS / bank advice: APPROVED or PAID salaries that pass the readiness checks. */
  exportWpsCsv() {
    const vs = this.wpsReady();
    if (!vs.length) {
      this.flash('err', this.wpsViews().length
        ? 'No salary is ready for the bank file. Fix the issues listed in the WPS tab first.'
        : 'Approve the payroll first. Only APPROVED or PAID salaries are exported.');
      return;
    }
    const cur = this.tenantSettings.currencyCode() || 'SAR';
    const q = (s: unknown) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const housingOf = (v: PayView) => this.amt(v.earnings, 'HOUSE_RENT');
    const headers = this.isSaudi()
      ? ['Employee ID', 'Employee Name', 'National/Iqama ID', 'GOSI No', 'Payment Method', 'Basic Salary', 'Housing Allowance', 'Other Earnings', 'Deductions', 'Net Salary', 'Currency', 'Payment Status']
      : ['SL', 'Employee ID', 'Employee Name', 'Department', 'Designation', 'Payment Method', 'Gross Salary', 'Deductions', 'Net Salary', 'Currency', 'Net in Words', 'Payment Status'];
    const rows = vs.map((v, i) => this.isSaudi()
      ? [q(v.rec.employeeId), q(v.name), q(v.rec.nationalId), q(v.rec.gosiNumber), q(v.rec.paymentMethod || 'BANK'),
         v.basic.toFixed(2), housingOf(v).toFixed(2), r2(v.gross - v.basic - housingOf(v)).toFixed(2), v.totalDeductions.toFixed(2), v.net.toFixed(2), q(cur), q(v.rec.status)]
      : [i + 1, q(v.rec.employeeId), q(v.name), q(v.rec.departmentName), q(v.rec.designationName), q(v.rec.paymentMethod || 'BANK'),
         v.gross.toFixed(2), v.totalDeductions.toFixed(2), v.net.toFixed(2), q(cur), q(this.inWords(v.net)), q(v.rec.status)]);
    const netIdx = this.isSaudi() ? 9 : 8;
    const footer = ['', `"TOTAL (${vs.length} employees)"`, ...Array(netIdx - 2).fill(''), this.wpsTotal().toFixed(2), q(cur)];
    while (footer.length < headers.length) footer.push('');
    const csv = '\uFEFF' + [headers.map(q).join(','), ...rows.map(r => r.join(',')), footer.join(',')].join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `${this.isSaudi() ? 'WPS_SIF' : 'Bank_Salary_Advice'}_${this.selectedYear()}_${String(this.selectedMonth()).padStart(2, '0')}.csv`, 'text/csv');
    this.flash('ok', `Exported ${vs.length} salaries, total ${cur} ${this.wpsTotal().toLocaleString()}.`
      + (this.wpsBlocked().length ? ` ${this.wpsBlocked().length} skipped (see issues).` : ''));
  }
}
