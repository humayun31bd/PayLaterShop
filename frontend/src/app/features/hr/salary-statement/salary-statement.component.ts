import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { buildXlsx, downloadBlob, type XlsxRow } from '../../../core/utils/xlsx.util';

interface Col { key: string; label: string }
interface Line {
  sl: number; employeeId: string; code: string; name: string; division: string; region: string; branch: string;
  department: string; grade: string; designation: string; joinDate: string | null;
  workingDays: number; presentDays: number; absentDays: number;
  earnings: Record<string, number>; deductions: Record<string, number>; gross: number; totalDeductions: number; net: number;
}
interface Total { count: number; earnings: Record<string, number>; deductions: Record<string, number>; gross: number; totalDeductions: number; net: number }
interface Statement {
  year: number; month: number; daysInMonth: number;
  columns: { earnings: Col[]; deductions: Col[] };
  groups: Array<{ division: string; region: string; branch: string; lines: Line[]; total: Total }>;
  grandTotal: Total;
}
interface Org { divisions: Array<{ id: string; name: string }>; regions: Array<{ id: string; name: string; division_id: string }>; branches: Array<{ id: string; name: string; region_id: string | null }> }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const fmt = (v: number) => (v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** HR > Salary Statement and Salary Payslip (route data.view = 'statement' | 'payslip'). */
@Component({
  selector: 'app-salary-statement',
  imports: [HelpLinkComponent, DecimalPipe, FormsModule],
  templateUrl: './salary-statement.component.html',
  styleUrl: './salary-statement.component.scss',
})
export class SalaryStatementComponent {
  private http = inject(HttpClient);
  readonly view = (inject(ActivatedRoute).snapshot.data['view'] ?? 'statement') as 'statement' | 'payslip';
  readonly months = MONTHS;
  readonly years = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() + 1 - i);

  year = signal(new Date().getFullYear());
  month = signal(new Date().getMonth() + 1);
  divisionId = signal('');
  regionId = signal('');
  branchId = signal('');
  employeeId = signal('');
  data = signal<Statement | null>(null);
  org = signal<Org | null>(null);
  loading = signal(false);
  error = signal<string | null>(null);

  regions = computed(() => (this.org()?.regions ?? []).filter(r => !this.divisionId() || r.division_id === this.divisionId()));
  branches = computed(() => {
    const regionIds = new Set(this.regions().map(r => r.id));
    return (this.org()?.branches ?? []).filter(b => this.regionId() ? b.region_id === this.regionId() : !this.divisionId() || (b.region_id && regionIds.has(b.region_id)));
  });
  lines = computed(() => (this.data()?.groups ?? []).flatMap(g => g.lines));
  slip = computed(() => this.lines().find(l => l.employeeId === this.employeeId()) ?? null);
  eCols = computed(() => this.data()?.columns.earnings ?? []);
  dCols = computed(() => this.data()?.columns.deductions ?? []);
  title = computed(() => `${MONTHS[this.month() - 1]} ${this.year()}`);

  constructor() {
    this.http.get<{ data: Org }>('/settings/org-structure').subscribe({ next: r => this.org.set(r.data), error: () => this.org.set(null) });
    this.load();
  }

  setDivision(v: string) { this.divisionId.set(v); this.regionId.set(''); this.branchId.set(''); this.load(); }
  setRegion(v: string) { this.regionId.set(v); this.branchId.set(''); this.load(); }

  load() {
    this.loading.set(true); this.error.set(null);
    const params: Record<string, string> = { year: String(this.year()), month: String(this.month()) };
    if (this.divisionId()) params['divisionId'] = this.divisionId();
    if (this.regionId()) params['regionId'] = this.regionId();
    if (this.branchId()) params['branchId'] = this.branchId();
    this.http.get<{ data: Statement }>('/hr/payroll/statement', { params }).subscribe({
      next: r => {
        this.data.set(r.data); this.loading.set(false);
        if (this.view === 'payslip' && !r.data.groups.some(g => g.lines.some(l => l.employeeId === this.employeeId()))) this.employeeId.set(r.data.groups[0]?.lines[0]?.employeeId ?? '');
      },
      error: e => { this.loading.set(false); this.error.set(e.error?.error || 'Failed to load the salary statement.'); }
    });
  }

  /* ------------------------------------------------------------ exports */
  private header(): string[] {
    return ['SL#', 'Code', 'Employee Name', 'Department', 'Grade', 'Designation', 'Join Date', 'Working Days',
      ...this.eCols().map(c => c.label), 'Gross Salary', ...this.dCols().map(c => c.label), 'Total Deductions', 'Net Pay', 'Signature'];
  }
  private row(l: Line): (string | number)[] {
    return [l.sl, l.code, l.name, l.department, l.grade, l.designation, l.joinDate ?? '', l.workingDays,
      ...this.eCols().map(c => l.earnings[c.key] ?? 0), l.gross, ...this.dCols().map(c => l.deductions[c.key] ?? 0), l.totalDeductions, l.net, ''];
  }
  private totalRow(label: string, t: Total): (string | number)[] {
    return ['', '', `${label} (${t.count})`, '', '', '', '', '',
      ...this.eCols().map(c => t.earnings[c.key] ?? 0), t.gross, ...this.dCols().map(c => t.deductions[c.key] ?? 0), t.totalDeductions, t.net, ''];
  }

  excel() {
    const d = this.data(); if (!d) return;
    const rows: XlsxRow[] = [{ cells: [`Salary Statement - ${this.title()}`], style: 'title' }, { cells: [`Days in month: ${d.daysInMonth}`] }, { cells: [] }];
    for (const g of d.groups) {
      rows.push({ cells: [`Company Division: ${g.division}   |   Region: ${g.region}   |   Branch: ${g.branch}`], style: 'bold' });
      rows.push({ cells: this.header(), style: 'header' });
      for (const l of g.lines) rows.push({ cells: this.row(l) });
      rows.push({ cells: this.totalRow(`${g.branch} total`, g.total), style: 'bold' });
      rows.push({ cells: [] });
    }
    rows.push({ cells: this.totalRow('Grand total', d.grandTotal), style: 'bold' });
    rows.push({ cells: [] }, { cells: [`Grand Total Net Payable: ${d.grandTotal.net.toFixed(2)}`], style: 'bold' }, { cells: [`In words: ${this.inWords(d.grandTotal.net)}`] });
    rows.push({ cells: [] }, { cells: ['Prepared by', '', '', 'Checked by', '', '', 'Approved by'] });
    const widths = [5, 11, 24, 18, 7, 20, 11, 8, ...this.eCols().map(() => 12), 13, ...this.dCols().map(() => 12), 13, 13, 16];
    downloadBlob(buildXlsx([{ name: 'Salary Statement', rows, widths }]), `Salary-Statement-${d.year}-${String(d.month).padStart(2, '0')}.xlsx`);
  }

  async pdf() {
    const d = this.data(); if (!d) return;
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a3' });
    const W = pdf.internal.pageSize.getWidth();
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.text(`Salary Statement - ${this.title()}`, 30, 34);
    let y = 48;
    const head = [this.header()];
    const num = (r: (string | number)[]) => r.map(c => typeof c === 'number' ? (Number.isInteger(c) && c < 1000 ? String(c) : fmt(c)) : c);
    for (const g of d.groups) {
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9);
      pdf.text(`Company Division: ${g.division}   |   Region: ${g.region}   |   Branch: ${g.branch}`, 30, y + 10);
      autoTable(pdf, {
        startY: y + 16, head, body: [...g.lines.map(l => num(this.row(l))), num(this.totalRow(`${g.branch} total`, g.total))],
        styles: { fontSize: 5.6, cellPadding: 2, overflow: 'linebreak', halign: 'right', valign: 'middle' },
        bodyStyles: { minCellHeight: 48 }, // 2/3 inch per employee row: room to sign
        headStyles: { fillColor: [30, 64, 175], textColor: 255, halign: 'center', fontSize: 5.6 },
        columnStyles: { 0: { halign: 'left' }, 1: { halign: 'left' }, 2: { halign: 'left', cellWidth: 70 }, 3: { halign: 'left' }, 4: { halign: 'left' }, 5: { halign: 'left' }, 6: { halign: 'left' }, [head[0].length - 1]: { cellWidth: 90 } },
        margin: { left: 30, right: 30 },
        rowPageBreak: 'avoid',
        didParseCell: c => { if (c.section === 'body' && c.row.index === g.lines.length) { c.cell.styles.fontStyle = 'bold'; c.cell.styles.fillColor = [241, 245, 249]; c.cell.styles.minCellHeight = 0; } },
      });
      y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    }
    autoTable(pdf, { startY: y + 4, body: [num(this.totalRow('Grand total', d.grandTotal))], styles: { fontSize: 5.6, cellPadding: 2, halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] }, margin: { left: 30, right: 30 },
      columnStyles: { 2: { halign: 'left', cellWidth: 70 }, [head[0].length - 1]: { cellWidth: 90 } } });
    y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9);
    pdf.text(`Grand Total Net Payable: ${d.grandTotal.net.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 30, y);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`In words: ${this.inWords(d.grandTotal.net)}`, 30, y + 13, { maxWidth: W - 60 });
    y += 60;
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
    ['Prepared by', 'Checked by', 'Approved by'].forEach((s, i) => { const x = 60 + i * ((W - 120) / 3); pdf.line(x, y, x + 150, y); pdf.text(s, x + 40, y + 12); });
    pdf.save(`Salary-Statement-${d.year}-${String(d.month).padStart(2, '0')}.pdf`);
  }

  /* ------------------------------------------------------------ payslip */
  slipExcel() {
    const l = this.slip(); if (!l) return;
    const rows: XlsxRow[] = [{ cells: [`Salary Payslip - ${this.title()}`], style: 'title' }, { cells: [] },
      ...[['Employee', l.name], ['Code', l.code], ['Company Division', l.division], ['Region', l.region], ['Branch', l.branch], ['Department', l.department],
        ['Grade', l.grade], ['Designation', l.designation], ['Join Date', l.joinDate ?? ''], ['Working Days', l.workingDays]].map(c => ({ cells: c })),
      { cells: [] }, { cells: ['Earnings', 'Amount', '', 'Deductions', 'Amount'], style: 'header' }];
    const n = Math.max(this.eCols().length, this.dCols().length);
    for (let i = 0; i < n; i++) {
      const e = this.eCols()[i], dd = this.dCols()[i];
      rows.push({ cells: [e?.label ?? '', e ? l.earnings[e.key] : '', '', dd?.label ?? '', dd ? l.deductions[dd.key] : ''] });
    }
    rows.push({ cells: ['Gross Salary', l.gross, '', 'Total Deductions', l.totalDeductions], style: 'bold' }, { cells: [] }, { cells: ['Net Pay', l.net], style: 'bold' }, { cells: ['In words', this.inWords(l.net)] });
    downloadBlob(buildXlsx([{ name: 'Payslip', rows, widths: [24, 14, 3, 24, 14] }]), `Payslip-${l.code}-${this.year()}-${String(this.month()).padStart(2, '0')}.xlsx`);
  }

  async slipPdf(all = false) {
    const targets = all ? this.lines() : this.slip() ? [this.slip()!] : [];
    if (!targets.length) return;
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    targets.forEach((l, idx) => {
      if (idx) pdf.addPage();
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.text('Salary Payslip', 40, 46);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.text(`For the month of ${this.title()}`, 40, 62);
      autoTable(pdf, { startY: 76, theme: 'plain', styles: { fontSize: 9, cellPadding: 2 }, margin: { left: 40, right: 40 }, body: [
        ['Employee', l.name, 'Code', l.code], ['Company Division', l.division, 'Region', l.region], ['Branch', l.branch, 'Department', l.department],
        ['Designation', l.designation, 'Grade', l.grade], ['Join Date', l.joinDate ?? '', 'Working Days', `${l.workingDays} (absent ${l.absentDays})`],
      ], columnStyles: { 0: { fontStyle: 'bold', cellWidth: 100 }, 2: { fontStyle: 'bold', cellWidth: 90 } } });
      const n = Math.max(this.eCols().length, this.dCols().length);
      const body = Array.from({ length: n }, (_, i) => {
        const e = this.eCols()[i], d = this.dCols()[i];
        return [e?.label ?? '', e ? fmt(l.earnings[e.key]) : '', d?.label ?? '', d ? fmt(l.deductions[d.key]) : ''];
      });
      body.push(['Gross Salary', fmt(l.gross), 'Total Deductions', fmt(l.totalDeductions)]);
      autoTable(pdf, { startY: (pdf as any).lastAutoTable.finalY + 10, head: [['Earnings', 'Amount', 'Deductions', 'Amount']], body, theme: 'grid',
        styles: { fontSize: 9, cellPadding: 3 }, headStyles: { fillColor: [30, 64, 175] }, margin: { left: 40, right: 40 },
        columnStyles: { 1: { halign: 'right' }, 3: { halign: 'right' } },
        didParseCell: c => { if (c.section === 'body' && c.row.index === body.length - 1) { c.cell.styles.fontStyle = 'bold'; c.cell.styles.fillColor = [241, 245, 249]; } } });
      let y = (pdf as any).lastAutoTable.finalY + 18;
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12); pdf.text(`Net Pay: ${fmt(l.net)}`, 40, y);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.text(`In words: ${this.inWords(l.net)}`, 40, y + 14, { maxWidth: 515 });
      y += 60; pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
      [['Prepared by', 40], ['Approved by', 230], ['Employee Signature', 420]].forEach(([s, x]) => { pdf.line(x as number, y, (x as number) + 130, y); pdf.text(String(s), (x as number) + 20, y + 12); });
    });
    pdf.save(all ? `Payslips-${this.year()}-${String(this.month()).padStart(2, '0')}.pdf` : `Payslip-${targets[0].code}-${this.year()}-${String(this.month()).padStart(2, '0')}.pdf`);
  }

  /** Amount in words, Bangladeshi system (crore, lakh): "Taka One Lakh Twenty Thousand and Fifty Paisa Only". */
  inWords(n: number): string {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = (x: number) => x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ' ' + ones[x % 10] : ''}`;
    const three = (x: number) => [x >= 100 ? `${ones[Math.floor(x / 100)]} Hundred` : '', two(x % 100)].filter(Boolean).join(' ');
    const words = (x: number): string => {
      if (x === 0) return '';
      const crore = Math.floor(x / 1e7), lakh = Math.floor(x / 1e5) % 100, th = Math.floor(x / 1000) % 100, rest = x % 1000;
      return [crore ? `${words(crore)} Crore` : '', lakh ? `${two(lakh)} Lakh` : '', th ? `${two(th)} Thousand` : '', three(rest)].filter(Boolean).join(' ');
    };
    const v = Math.round(Math.abs(n || 0) * 100);
    const taka = Math.floor(v / 100), paisa = v % 100;
    return `Taka ${words(taka) || 'Zero'}${paisa ? ` and ${two(paisa)} Paisa` : ''} Only`;
  }

  /** Print only the payslip template (no sidebar, filters or toolbar). */
  print() {
    this.printOnly('app-salary-statement .slip', `Payslip ${this.slip()?.code ?? ''} ${this.title()}`,
      `@page { size: A4 portrait; margin: 12mm; }
       .slip { border: 0 !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }`);
  }

  /** Print only the salary sheet: A3 landscape, header repeated per page, every employee row 2/3 inch tall for signing. */
  printSheet() {
    this.printOnly('app-salary-statement .sheet', `Salary Statement ${this.title()}`,
      `@page { size: A3 landscape; margin: 8mm; }
       .sheet { border: 0 !important; padding: 0 !important; }
       .sheet h2 { font-size: 13pt; margin: 0 0 4mm; }
       .tw { max-height: none !important; overflow: visible !important; }
       table { font-size: 6.6pt !important; width: 100%; }
       th, td { padding: 1px 3px !important; }
       thead { display: table-header-group; } tfoot { display: table-row-group; }
       thead th, tfoot td { position: static !important; }
       tr { page-break-inside: avoid; break-inside: avoid; }
       tr.emp td { height: 0.6667in; vertical-align: middle; }
       td.sig, th.sig { min-width: 1.3in; width: 1.3in; }
       .sheet-signs { display: flex !important; }`);
  }

  /** Copy one element with the app styles into a hidden iframe and print just that. */
  private printOnly(selector: string, title: string, pageCss: string) {
    const el = document.querySelector(selector);
    if (!el) return;
    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]')).map(n => n.outerHTML).join('\n');
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${styles}
      <style>html, body { background: #fff !important; margin: 0; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      ${pageCss}</style></head><body>${el.outerHTML}</body></html>`);
    doc.close();
    const go = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 1000); };
    // Wait for copied stylesheets to load before printing.
    const links = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[];
    let pending = links.length;
    if (!pending) { setTimeout(go, 50); return; }
    const done = () => { if (--pending === 0) setTimeout(go, 50); };
    links.forEach(l => { l.addEventListener('load', done); l.addEventListener('error', done); });
    setTimeout(() => { if (pending > 0) { pending = 0; go(); } }, 2500);
  }
}
