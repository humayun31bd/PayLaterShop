import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  HrService,
  PayComponent,
  PayComponentKind,
  PayComponentOptions,
  PayGrade,
  PayScale
} from '../../../core/services/hr.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import { computePayPreview } from './pay-calc';

interface GradeDraft {
  id: string | null;
  gradeCode: string;
  gradeName: string;
  minSalary: number;
  maxSalary: number;
  description: string;
  isActive: boolean;
}

interface ScaleDraft {
  id: string | null;
  gradeId: string;
  scaleName: string;
  basicSalary: number;
  incrementRate: number;
  description: string;
  isActive: boolean;
  components: PayComponent[];
}

const FALLBACK_OPTIONS: PayComponentOptions = {
  ALLOWANCE: [
    { code: 'HOUSE_RENT', name: 'House Rent' },
    { code: 'TRANSPORT', name: 'Transport / Conveyance' },
    { code: 'MEDICAL', name: 'Medical' },
    { code: 'LUNCH', name: 'Lunch' },
    { code: 'HARDSHIP', name: 'Hardship' },
    { code: 'CHARGE', name: 'Charge' },
    { code: 'DISTANCE', name: 'Distance' },
    { code: 'TECHNICAL', name: 'Technical' },
    { code: 'OTHER', name: 'Other' }
  ],
  DEDUCTION: [
    { code: 'PROVIDENT_FUND', name: 'Provident Fund' },
    { code: 'WELFARE_FUND', name: 'Staff Welfare Fund' },
    { code: 'REVENUE_STAMP', name: 'Revenue Stamp' },
    { code: 'INCOME_TAX', name: 'Income Tax' },
    { code: 'MOTORCYCLE_LOAN', name: 'Motor Cycle Loan' },
    { code: 'HOUSE_RENT_DEDUCTION', name: 'House Rent Deduction' },
    { code: 'PF_LOAN', name: 'PF Loan' },
    { code: 'OTHER', name: 'Other' }
  ]
};

@Component({
  selector: 'app-payroll-policy',
  imports: [HelpLinkComponent, DecimalPipe, FormsModule],
  templateUrl: './payroll-policy.component.html',
  styleUrls: ['./payroll-policy.component.scss']
})
export class PayrollPolicyComponent implements OnInit {
  private hr = inject(HrService);
  tenantSettings = inject(TenantSettingsService);

  activeTab = signal<'GRADES' | 'SCALES'>('SCALES');
  grades = signal<PayGrade[]>([]);
  scales = signal<PayScale[]>([]);
  options = signal<PayComponentOptions>(FALLBACK_OPTIONS);
  isLoading = signal(true);
  isSaving = signal(false);
  bannerError = signal<string | null>(null);
  bannerSuccess = signal<string | null>(null);
  dialogError = signal<string | null>(null);

  gradeFilter = signal('ALL');
  searchQuery = signal('');

  gradeDraft = signal<GradeDraft | null>(null);
  scaleDraft = signal<ScaleDraft | null>(null);

  readonly kinds: PayComponentKind[] = ['ALLOWANCE', 'DEDUCTION'];
  readonly currency = computed(() => this.tenantSettings.currencySymbol());

  scaleCountByGrade = computed(() => {
    const m = new Map<string, number>();
    for (const s of this.scales()) if (s.gradeId) m.set(s.gradeId, (m.get(s.gradeId) ?? 0) + 1);
    return m;
  });

  filteredGrades = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    return this.grades().filter(g => !q || g.gradeCode.toLowerCase().includes(q) || g.gradeName.toLowerCase().includes(q));
  });

  /** Scales grouped under their grade, in grade order. */
  scaleGroups = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const f = this.gradeFilter();
    return this.grades()
      .filter(g => f === 'ALL' || g.id === f)
      .map(g => ({
        grade: g,
        scales: this.scales().filter(s => s.gradeId === g.id && (!q || s.scaleName.toLowerCase().includes(q) || g.gradeCode.toLowerCase().includes(q)))
      }))
      .filter(x => x.scales.length || f !== 'ALL' || !q);
  });

  draftGrade = computed(() => {
    const d = this.scaleDraft();
    return d ? this.grades().find(g => g.id === d.gradeId) ?? null : null;
  });

  preview = computed(() => {
    const d = this.scaleDraft();
    return d ? computePayPreview(d.basicSalary, d.components) : null;
  });

  ngOnInit() {
    this.hr.getPayComponentOptions().subscribe({ next: o => o?.ALLOWANCE && this.options.set(o), error: () => undefined });
    this.load();
  }

  load() {
    this.isLoading.set(true);
    this.hr.getPayGrades().subscribe({
      next: g => {
        this.grades.set(g);
        this.hr.getPayScales().subscribe({
          next: s => { this.scales.set(s); this.isLoading.set(false); },
          error: err => this.fail(err, 'Failed to load pay scales.')
        });
      },
      error: err => this.fail(err, 'Failed to load pay grades.')
    });
  }

  private fail(err: { error?: { error?: string } }, fallback: string) {
    this.isLoading.set(false);
    this.bannerError.set(err?.error?.error || fallback);
  }

  private flash(msg: string) {
    this.bannerError.set(null);
    this.bannerSuccess.set(msg);
    setTimeout(() => this.bannerSuccess.set(null), 4000);
  }

  /* ----------------------------------------------------------- grades */

  openGrade(g?: PayGrade) {
    this.dialogError.set(null);
    this.gradeDraft.set(g
      ? { id: g.id, gradeCode: g.gradeCode, gradeName: g.gradeName, minSalary: +g.minSalary, maxSalary: +g.maxSalary, description: g.description ?? '', isActive: g.isActive !== false }
      : { id: null, gradeCode: `GRADE-${this.grades().length + 1}`, gradeName: '', minSalary: 0, maxSalary: 0, description: '', isActive: true });
  }

  patchGrade(p: Partial<GradeDraft>) {
    this.gradeDraft.update(d => (d ? { ...d, ...p } : d));
  }

  saveGrade() {
    const d = this.gradeDraft();
    if (!d) return;
    if (!d.gradeCode.trim() || !d.gradeName.trim()) { this.dialogError.set('Grade code and name are required.'); return; }
    if (d.maxSalary && d.maxSalary < d.minSalary) { this.dialogError.set('Max salary must be at least the min salary.'); return; }
    this.isSaving.set(true);
    const body = { gradeCode: d.gradeCode, gradeName: d.gradeName, minSalary: d.minSalary, maxSalary: d.maxSalary, description: d.description, isActive: d.isActive };
    const req = d.id ? this.hr.updatePayGrade(d.id, body) : this.hr.createPayGrade(body);
    req.subscribe({
      next: () => { this.isSaving.set(false); this.gradeDraft.set(null); this.flash('Pay grade saved.'); this.load(); },
      error: err => { this.isSaving.set(false); this.dialogError.set(err.error?.error || 'Failed to save pay grade.'); }
    });
  }

  deleteGrade(g: PayGrade) {
    if (!confirm(`Delete grade ${g.gradeCode} and its pay scales? This is blocked if any employee is on one of its scales.`)) return;
    this.hr.deletePayGrade(g.id).subscribe({
      next: () => { this.flash('Pay grade deleted.'); this.load(); },
      error: err => this.bannerError.set(err.error?.error || 'Failed to delete pay grade.')
    });
  }

  /* ----------------------------------------------------------- scales */

  openScale(s?: PayScale, gradeId?: string) {
    this.dialogError.set(null);
    if (s) {
      this.scaleDraft.set({
        id: s.id, gradeId: s.gradeId ?? '', scaleName: s.scaleName, basicSalary: +s.basicSalary,
        incrementRate: +(s.incrementRate || 0), description: s.description ?? '', isActive: s.isActive !== false,
        components: (s.components ?? []).map(c => ({ ...c }))
      });
      return;
    }
    const g = this.grades().find(x => x.id === (gradeId ?? (this.gradeFilter() !== 'ALL' ? this.gradeFilter() : ''))) ?? this.grades()[0];
    if (!g) { this.bannerError.set('Create a pay grade first.'); return; }
    const n = this.scaleCountByGrade().get(g.id) ?? 0;
    this.scaleDraft.set({
      id: null, gradeId: g.id, scaleName: `Scale ${n + 1}`, basicSalary: +g.minSalary || 0, incrementRate: 0, description: '', isActive: true,
      components: [
        { kind: 'ALLOWANCE', code: 'HOUSE_RENT', name: 'House Rent', calcType: 'PERCENT', base: 'BASIC', value: 50, active: true },
        { kind: 'ALLOWANCE', code: 'MEDICAL', name: 'Medical', calcType: 'FIXED', base: 'BASIC', value: 0, active: true },
        { kind: 'DEDUCTION', code: 'PROVIDENT_FUND', name: 'Provident Fund', calcType: 'PERCENT', base: 'BASIC', value: 10, active: true }
      ]
    });
  }

  patchScale(p: Partial<ScaleDraft>) {
    this.scaleDraft.update(d => (d ? { ...d, ...p } : d));
  }

  rows(kind: PayComponentKind): { c: PayComponent; i: number }[] {
    return (this.scaleDraft()?.components ?? []).map((c, i) => ({ c, i })).filter(x => x.c.kind === kind);
  }

  addRow(kind: PayComponentKind) {
    const used = new Set(this.rows(kind).map(r => r.c.code));
    const opt = this.options()[kind].find(o => !used.has(o.code)) ?? this.options()[kind][this.options()[kind].length - 1];
    this.scaleDraft.update(d => d ? {
      ...d,
      components: [...d.components, { kind, code: opt.code, name: opt.name, calcType: 'FIXED', base: 'BASIC', value: 0, active: true }]
    } : d);
  }

  patchRow(i: number, p: Partial<PayComponent>) {
    this.scaleDraft.update(d => {
      if (!d) return d;
      const components = d.components.map((c, idx) => {
        if (idx !== i) return c;
        const next = { ...c, ...p };
        if (p.code) next.name = this.options()[c.kind].find(o => o.code === p.code)?.name ?? next.name;
        if (p.calcType === 'FIXED') next.base = 'BASIC';
        return next;
      });
      return { ...d, components };
    });
  }

  removeRow(i: number) {
    this.scaleDraft.update(d => (d ? { ...d, components: d.components.filter((_, idx) => idx !== i) } : d));
  }

  lineAmount(i: number): number {
    const p = this.preview();
    const c = this.scaleDraft()?.components[i];
    if (!p || !c || !c.active) return 0;
    const pos = this.rows(c.kind).filter(r => r.c.active).findIndex(r => r.i === i);
    const list = c.kind === 'ALLOWANCE' ? p.allowances : p.deductions;
    return pos >= 0 ? list[pos]?.amount ?? 0 : 0;
  }

  saveScale() {
    const d = this.scaleDraft();
    if (!d) return;
    const g = this.draftGrade();
    if (!g) { this.dialogError.set('Select a pay grade.'); return; }
    if (!d.scaleName.trim()) { this.dialogError.set('Scale name is required.'); return; }
    if (!(d.basicSalary > 0)) { this.dialogError.set('Basic salary must be more than zero.'); return; }
    if (g.maxSalary > 0 && (d.basicSalary < g.minSalary || d.basicSalary > g.maxSalary)) {
      this.dialogError.set(`Basic salary must be within ${g.gradeCode} range ${g.minSalary} - ${g.maxSalary}.`);
      return;
    }
    const bad = d.components.find(c => !(c.value >= 0) || (c.calcType === 'PERCENT' && c.value > 100));
    if (bad) { this.dialogError.set(`${bad.name}: enter a valid value (percentages 0 - 100).`); return; }
    this.isSaving.set(true);
    const body: Partial<PayScale> = {
      gradeId: d.gradeId, scaleName: d.scaleName, basicSalary: d.basicSalary, incrementRate: d.incrementRate,
      description: d.description, isActive: d.isActive, components: d.components
    };
    const req = d.id ? this.hr.updatePayScale(d.id, body) : this.hr.createPayScale(body);
    req.subscribe({
      next: res => {
        this.isSaving.set(false);
        this.scaleDraft.set(null);
        const n = (res as { employeesUpdated?: number }).employeesUpdated;
        this.flash(n ? `Pay scale saved. Salary updated for ${n} employee(s).` : 'Pay scale saved.');
        this.load();
      },
      error: err => { this.isSaving.set(false); this.dialogError.set(err.error?.error || 'Failed to save pay scale.'); }
    });
  }

  deleteScale(s: PayScale) {
    if (!confirm(`Delete pay scale ${s.gradeCode} / ${s.scaleName}?`)) return;
    this.hr.deletePayScale(s.id).subscribe({
      next: () => { this.flash('Pay scale deleted.'); this.load(); },
      error: err => this.bannerError.set(err.error?.error || 'Failed to delete pay scale.')
    });
  }

  ruleLabel(c: PayComponent): string {
    return c.calcType === 'FIXED' ? 'Fixed' : `${c.value}% of ${c.base === 'GROSS' ? 'Gross' : 'Basic'}`;
  }
}
