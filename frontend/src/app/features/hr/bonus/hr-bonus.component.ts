import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import {
  BonusService, BonusPolicy, BonusEmployee, BonusRun, BonusLine, BonusStatement, Religion, BonusEvent,
} from '../../../core/services/bonus.service';
import { exportExcel, exportPdf, type ReportDoc, type Row } from '../../reports/statement-docs';

type View = 'policy' | 'employees' | 'generate' | 'statements' | 'payslip';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const REL_LABEL: Record<string, string> = { MUSLIM: 'Muslim', HINDU: 'Hindu', CHRISTIAN: 'Christian', BUDDHIST: 'Buddhist', OTHER: 'Other', NOT_DISCLOSED: 'Not disclosed', ALL: 'All employees' };
const errMsg = (e: unknown) => (e instanceof HttpErrorResponse ? e.error?.error : null) || 'Something went wrong.';

/** Festival bonus module. One page per route: policy, eligible employees, generate, statements, payslip. */
@Component({
  selector: 'app-hr-bonus',
  imports: [HelpLinkComponent, DecimalPipe, FormsModule],
  templateUrl: './hr-bonus.component.html',
  styleUrl: './hr-bonus.component.scss',
})
export class HrBonusComponent {
  private api = inject(BonusService);
  readonly view = (inject(ActivatedRoute).snapshot.data['view'] ?? 'generate') as View;
  readonly months = MONTHS;
  readonly relLabel = REL_LABEL;
  readonly religions: Religion[] = ['MUSLIM', 'HINDU', 'CHRISTIAN', 'BUDDHIST', 'OTHER', 'NOT_DISCLOSED'];
  readonly years = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() + 1 - i);

  msg = signal<{ text: string; tone: 'ok' | 'bad' } | null>(null);
  busy = signal(false);

  // policy
  policy = signal<BonusPolicy | null>(null);
  defaults: BonusPolicy | null = null;
  // employees
  employees = signal<BonusEmployee[]>([]);
  empFilter = signal('');
  dirty = new Set<string>();
  // runs
  year = signal(new Date().getFullYear());
  month = signal(new Date().getMonth() + 1);
  eventCode = '';
  paymentDate = '';
  runs = signal<BonusRun[]>([]);
  open = signal<{ run: BonusRun; lines: BonusLine[] } | null>(null);
  showExcluded = signal(false);
  // statements
  stTab = signal<'register' | 'branch' | 'annual'>('register');
  statement = signal<BonusStatement | null>(null);
  // payslip
  slipRunId = '';
  slipEmployee = '';
  slip = signal<{ run: BonusRun; line: BonusLine } | null>(null);

  constructor() {
    if (this.view === 'policy' || this.view === 'generate') this.loadPolicy();
    if (this.view === 'employees') this.loadEmployees();
    if (this.view !== 'policy' && this.view !== 'employees') this.loadRuns();
    if (this.view === 'statements') this.loadStatement();
  }

  private ok(text: string) { this.msg.set({ text, tone: 'ok' }); }
  private bad(e: unknown) { this.msg.set({ text: errMsg(e), tone: 'bad' }); this.busy.set(false); }

  /* ---------------- policy */
  loadPolicy() { this.api.policy().subscribe({ next: r => { this.policy.set(r.policy); this.defaults = r.defaults; }, error: e => this.bad(e) }); }
  addEvent() { this.policy.update(p => p && { ...p, events: [...p.events, { code: '', name: 'New Bonus', religions: ['ALL'], ratePct: 100, month: 1, active: true }] }); }
  removeEvent(i: number) { this.policy.update(p => p && { ...p, events: p.events.filter((_, j) => j !== i) }); }
  toggleRel(ev: BonusEvent, r: Religion | 'ALL') {
    if (r === 'ALL') { ev.religions = ev.religions.includes('ALL') ? [] : ['ALL']; return; }
    const cur = ev.religions.filter(x => x !== 'ALL');
    ev.religions = cur.includes(r) ? cur.filter(x => x !== r) : [...cur, r];
  }
  resetPolicy() { if (this.defaults) this.policy.set(structuredClone(this.defaults)); }
  savePolicy() {
    const p = this.policy(); if (!p) return;
    this.busy.set(true);
    this.api.savePolicy(p).subscribe({ next: r => { this.policy.set(r); this.busy.set(false); this.ok('Bonus policy saved.'); }, error: e => this.bad(e) });
  }

  /* ---------------- employees */
  loadEmployees() { this.api.employees().subscribe({ next: r => { this.employees.set(r); this.dirty.clear(); }, error: e => this.bad(e) }); }
  filteredEmployees = computed(() => {
    const f = this.empFilter().toLowerCase().trim();
    return this.employees().filter(e => !f || `${e.name} ${e.branch ?? ''} ${e.department ?? ''} ${e.designation ?? ''}`.toLowerCase().includes(f));
  });
  empStats = computed(() => {
    const a = this.employees().filter(e => e.status === 'ACTIVE');
    return { active: a.length, eligible: a.filter(e => e.eligibleFlag).length, missing: a.filter(e => !e.religion).length,
      noBranch: a.filter(e => !e.branch).length, noSalary: a.filter(e => !(e.basic > 0)).length };
  });
  touch(e: BonusEmployee) { this.dirty.add(e.id); }
  saveEmployees() {
    const items = this.employees().filter(e => this.dirty.has(e.id)).map(e => ({ employeeId: e.id, religion: e.religion, eligible: e.eligibleFlag }));
    if (!items.length) { this.ok('No changes to save.'); return; }
    this.busy.set(true);
    this.api.saveProfiles(items).subscribe({ next: r => { this.dirty.clear(); this.busy.set(false); this.ok(`Saved ${r.saved} employee(s).`); }, error: e => this.bad(e) });
  }

  /* ---------------- runs */
  scheduled = computed(() => (this.policy()?.events ?? []).filter(e => e.active && e.month === this.month()));
  loadRuns() { this.api.runs(this.year()).subscribe({ next: r => this.runs.set(r), error: e => this.bad(e) }); }
  setYear(y: number) { this.year.set(+y); this.loadRuns(); if (this.view === 'statements') this.loadStatement(); }
  generate() {
    this.busy.set(true); this.msg.set(null);
    this.api.generate({ year: this.year(), month: this.month(), eventCode: this.eventCode || undefined, paymentDate: this.paymentDate || undefined }).subscribe({
      next: r => { this.busy.set(false); this.ok(`Generated ${r.runIds.length} bonus sheet(s) as draft.`); this.loadRuns(); if (r.runIds[0]) this.openRun(r.runIds[0]); },
      error: e => this.bad(e),
    });
  }
  openRun(id: string) { this.api.run(id).subscribe({ next: r => this.open.set(r), error: e => this.bad(e) }); }
  act(action: 'approve' | 'pay' | 'reopen' | 'delete', run: BonusRun) {
    if (action === 'delete' && !confirm(`Delete draft ${run.event_name} ${run.year}?`)) return;
    if (action === 'pay' && !confirm(`Mark ${run.event_name} ${run.year} as paid? It cannot be changed afterwards.`)) return;
    this.busy.set(true);
    this.api.act(action, run.id).subscribe({
      next: () => { this.busy.set(false); this.ok(`${run.event_name}: ${action === 'pay' ? 'marked paid' : action + 'd'}.`); this.loadRuns(); action === 'delete' ? this.open.set(null) : this.openRun(run.id); },
      error: e => this.bad(e),
    });
  }
  openLines = computed(() => (this.open()?.lines ?? []).filter(l => this.showExcluded() || l.eligible));
  excludedCount = computed(() => (this.open()?.lines ?? []).filter(l => !l.eligible).length);

  /* ---------------- statements */
  loadStatement() { this.api.statement(this.year()).subscribe({ next: r => this.statement.set(r), error: e => this.bad(e) }); }
  branchSummary = computed(() => {
    const o = this.open(); if (!o) return [];
    const m = new Map<string, { branch: string; count: number; muslim: number; hindu: number; christian: number; other: number; basic: number; amount: number }>();
    for (const l of o.lines.filter(x => x.eligible)) {
      const k = l.branch || 'No branch';
      const r = m.get(k) ?? { branch: k, count: 0, muslim: 0, hindu: 0, christian: 0, other: 0, basic: 0, amount: 0 };
      r.count++; r.basic += l.salary_base; r.amount += l.amount;
      if (l.religion === 'MUSLIM') r.muslim++; else if (l.religion === 'HINDU') r.hindu++; else if (l.religion === 'CHRISTIAN') r.christian++; else r.other++;
      m.set(k, r);
    }
    return [...m.values()].sort((a, b) => a.branch.localeCompare(b.branch));
  });
  sum = (rows: Array<Record<string, any>>, k: string) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  annualTotal = (runId: string) => (this.statement()?.rows ?? []).reduce((s, r) => s + (r.amounts[runId] ?? 0), 0);

  private docs(): ReportDoc[] {
    const o = this.open();
    const st = this.statement();
    if (this.stTab() === 'annual' && st) {
      const runCols = st.runs.map(r => ({ label: r.event_name.replace(/ Bonus$/, ''), align: 'right' as const, width: 14 }));
      const rows: Row[] = st.rows.map((r, i) => ({ kind: 'normal', cells: [i + 1, r.name, r.branch ?? '', r.designation ?? '', REL_LABEL[r.religion ?? ''] ?? '', r.basic, ...st.runs.map(x => r.amounts[x.id] ?? 0), r.total] }));
      rows.push({ kind: 'total', cells: ['', 'Total', '', '', '', this.sum(st.rows, 'basic'), ...st.runs.map(x => this.annualTotal(x.id)), this.sum(st.rows, 'total')] });
      return [{ title: `Annual Bonus Statement ${st.year}`, subtitle: [`${st.rows.length} employees, ${st.runs.length} bonus events`], tables: [{
        title: 'Annual', columns: [{ label: '#', align: 'left', width: 5 }, { label: 'Employee', align: 'left', width: 28 }, { label: 'Branch', align: 'left', width: 18 },
          { label: 'Designation', align: 'left', width: 18 }, { label: 'Religion', align: 'left', width: 12 }, { label: 'Basic', align: 'right', width: 14 }, ...runCols, { label: 'Total', align: 'right', width: 14 }], rows }] }];
    }
    if (!o) return [];
    const sub = [`${o.run.event_name} ${o.run.year} · Payment date ${o.run.payment_date} · ${o.run.rate_pct}% of ${o.run.basis.toLowerCase()} salary · Status ${o.run.status}`];
    if (this.stTab() === 'branch') {
      const b = this.branchSummary();
      const rows: Row[] = b.map(r => ({ kind: 'normal', cells: [r.branch, r.count, r.muslim, r.hindu, r.christian, r.other, r.basic, r.amount, r.count ? r.amount / r.count : 0] }));
      const n = this.sum(b, 'count'), amt = this.sum(b, 'amount');
      rows.push({ kind: 'total', cells: ['Grand Total', n, this.sum(b, 'muslim'), this.sum(b, 'hindu'), this.sum(b, 'christian'), this.sum(b, 'other'), this.sum(b, 'basic'), amt, n ? amt / n : 0] });
      return [{ title: `Branch-wise Bonus Summary`, subtitle: sub, tables: [{ title: 'Branch', columns: [
        { label: 'Branch', align: 'left', width: 24 }, { label: 'Employees', align: 'right', width: 10 }, { label: 'Muslim', align: 'right', width: 9 }, { label: 'Hindu', align: 'right', width: 9 },
        { label: 'Christian', align: 'right', width: 9 }, { label: 'Other', align: 'right', width: 9 }, { label: 'Total Basic', align: 'right', width: 15 }, { label: 'Total Bonus', align: 'right', width: 15 },
        { label: 'Average', align: 'right', width: 13 }], rows }] }];
    }
    const lines = o.lines.filter(l => l.eligible);
    const rows: Row[] = lines.map((l, i) => ({ kind: 'normal', cells: [i + 1, l.employee_name, l.branch ?? '', l.department ?? '', l.designation ?? '', REL_LABEL[l.religion ?? ''] ?? '', l.salary_base, `${l.rate_pct}%${l.factor < 1 ? ` x ${l.factor}` : ''}`, l.amount, l.reason ?? ''] }));
    rows.push({ kind: 'total', cells: ['', 'Total', '', '', '', '', this.sum(lines, 'salary_base'), '', this.sum(lines, 'amount'), ''] });
    return [{ title: `${o.run.event_name} Register`, subtitle: sub, tables: [{ title: 'Register', columns: [
      { label: '#', align: 'left', width: 5 }, { label: 'Employee', align: 'left', width: 26 }, { label: 'Branch', align: 'left', width: 16 }, { label: 'Department', align: 'left', width: 16 },
      { label: 'Designation', align: 'left', width: 16 }, { label: 'Religion', align: 'left', width: 11 }, { label: 'Basic', align: 'right', width: 13 }, { label: 'Rate', align: 'right', width: 11 },
      { label: 'Bonus', align: 'right', width: 13 }, { label: 'Remarks', align: 'left', width: 20 }], rows }] }];
  }
  excel() { const d = this.docs(); d.length ? exportExcel(d) : this.msg.set({ text: 'Choose a bonus sheet first.', tone: 'bad' }); }
  pdf() { const d = this.docs(); d.length ? exportPdf(d) : this.msg.set({ text: 'Choose a bonus sheet first.', tone: 'bad' }); }

  /* ---------------- payslip */
  slipRun = signal<{ run: BonusRun; lines: BonusLine[] } | null>(null);
  pickSlipRun(id: string) {
    this.slipRunId = id; this.slipEmployee = ''; this.slip.set(null);
    if (id) this.api.run(id).subscribe({ next: r => this.slipRun.set(r), error: e => this.bad(e) }); else this.slipRun.set(null);
  }
  pickSlipEmployee(id: string) {
    this.slipEmployee = id;
    const r = this.slipRun(); const line = r?.lines.find(l => l.employee_id === id && l.eligible);
    this.slip.set(r && line ? { run: r.run, line } : null);
  }
  printSlip() { window.print(); }
  slipExcel() {
    const s = this.slip(); if (!s) return;
    const l = s.line;
    const rows: Row[] = [
      ['Employee', l.employee_name], ['Branch', l.branch ?? ''], ['Department', l.department ?? ''], ['Designation', l.designation ?? ''],
      ['Joining date', l.joining_date ?? ''], ['Service (months)', l.service_months], [`${s.run.basis === 'GROSS' ? 'Gross' : 'Basic'} salary`, l.salary_base],
      ['Rate', `${l.rate_pct}%${l.factor < 1 ? ` x ${l.factor}` : ''}`], ['Payment method', l.payment_method ?? ''],
    ].map(c => ({ kind: 'normal' as const, cells: c }));
    rows.push({ kind: 'total', cells: ['Bonus payable', l.amount] });
    exportExcel([{ title: 'Bonus Payslip', subtitle: [`${s.run.event_name} ${s.run.year} · Payment date ${s.run.payment_date} · ${s.run.status}`],
      tables: [{ title: 'Payslip', columns: [{ label: 'Item', align: 'left', width: 24 }, { label: 'Value', align: 'right', width: 28 }], rows }] }],
      `Bonus-Payslip-${l.employee_name.replace(/\W+/g, '-')}-${s.run.event_code}-${s.run.year}`);
  }
  async slipPdf() {
    const s = this.slip(); if (!s) return;
    const { jsPDF } = await import('jspdf'); const { autoTable } = await import('jspdf-autotable');
    const pdf = new jsPDF({ unit: 'pt', format: 'a5' });
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.text('Bonus Payslip', 30, 40);
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.text(`${s.run.event_name} ${s.run.year} · Paid ${s.run.payment_date}`, 30, 56);
    const l = s.line;
    autoTable(pdf, { startY: 70, theme: 'grid', styles: { fontSize: 9 }, margin: { left: 30, right: 30 }, body: [
      ['Employee', l.employee_name], ['Branch', l.branch ?? ''], ['Department', l.department ?? ''], ['Designation', l.designation ?? ''],
      ['Joining date', l.joining_date ?? ''], ['Service (months)', String(l.service_months)],
      [`${s.run.basis === 'GROSS' ? 'Gross' : 'Basic'} salary`, this.money(l.salary_base)], ['Rate', `${l.rate_pct}%${l.factor < 1 ? ` x ${l.factor} (pro-rata)` : ''}`],
      ['Bonus payable', this.money(l.amount)], ['Payment method', l.payment_method ?? ''], ['Status', s.run.status],
    ], columnStyles: { 0: { fontStyle: 'bold', cellWidth: 130 } } });
    const y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 50;
    pdf.text('Prepared by', 30, y); pdf.text('Approved by', 160, y); pdf.text('Received by', 290, y);
    pdf.save(`Bonus-Payslip-${l.employee_name.replace(/\W+/g, '-')}-${s.run.event_code}-${s.run.year}.pdf`);
  }
  money = (v: number) => (v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
