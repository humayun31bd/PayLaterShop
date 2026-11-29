import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import {
  StatementKey, StatementMode, StatementOptions, StatementQuery, StatementResult, StatementsService, UNASSIGNED_BRANCH,
} from '../../core/services/statements.service';
import { REPORT_TITLES, ReportDoc, exportExcel, exportPdf, toDoc } from './statement-docs';

/** Tab order requested: Cash Book, Bank Book, Ledger, General Ledger, Treeview Ledger, Receipts & Payments, Trial Balance, Income Statement, Balance Sheet. */
const TABS: StatementKey[] = ['cash-book', 'bank-book', 'ledger', 'general-ledger', 'treeview-ledger', 'receipts-payments', 'trial-balance', 'income-statement', 'balance-sheet'];
/** Reports that honour the account level selector. */
const LEVEL_TABS = new Set<StatementKey>(['trial-balance', 'income-statement', 'balance-sheet']);

interface Slot { loading: boolean; error: string | null; doc: ReportDoc | null }
const idle = (): Slot => ({ loading: false, error: null, doc: null });

@Component({
  selector: 'app-reports',
  imports: [DecimalPipe],
  host: { '[attr.dir]': "ar() ? 'rtl' : 'ltr'", class: 'fs-host' },
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.scss',
})
export class ReportsComponent {
  private api = inject(StatementsService);

  readonly tabs = TABS;
  readonly titles = REPORT_TITLES;
  readonly UNASSIGNED = UNASSIGNED_BRANCH;
  ar = signal(false);

  options = signal<StatementOptions | null>(null);
  optionsError = signal<string | null>(null);

  // Filters, in the order the user fills them in.
  fyId = signal('');
  mode = signal<StatementMode>('RANGE');
  from = signal('');
  to = signal('');
  companyIds = signal<string[]>([]);
  branchIds = signal<string[]>([]);   // empty = all branches
  accountId = signal('');
  /** Bank Book: chosen banks; General Ledger: chosen ledgers. Empty = all. */
  bankIds = signal<string[]>([]);
  glIds = signal<string[]>([]);
  /** Trial Balance / Income Statement / Balance Sheet detail level (0 = every level). */
  level = signal(0);
  readonly levels = [
    { value: 0, label: 'All', labelAr: 'الكل', hint: 'Every account, down to posting ledgers', hintAr: 'كل الحسابات حتى حسابات الترحيل' },
    { value: 1, label: 'Class', labelAr: 'الفئة', hint: 'Level 1: Assets, Liabilities, Equity, Revenue, Expenses', hintAr: 'المستوى 1: الأصول والخصوم وحقوق الملكية والإيرادات والمصروفات' },
    { value: 2, label: 'Group', labelAr: 'المجموعة', hint: 'Level 2: e.g. Current Assets, Operating Expenses', hintAr: 'المستوى 2: مثل الأصول المتداولة' },
    { value: 3, label: 'Sub-group', labelAr: 'المجموعة الفرعية', hint: 'Level 3: e.g. Cash & Bank, Receivables', hintAr: 'المستوى 3: مثل النقد والبنوك' },
    { value: 4, label: 'Control', labelAr: 'الرقابي', hint: 'Level 4: control accounts', hintAr: 'المستوى 4: الحسابات الرقابية' },
    { value: 5, label: 'Ledger', labelAr: 'الأستاذ', hint: 'Level 5: posting ledgers', hintAr: 'المستوى 5: حسابات الترحيل' },
  ];
  levelHint = computed(() => this.levels.find(l => l.value === this.level()) ?? this.levels[0]);
  levelTab = computed(() => LEVEL_TABS.has(this.tab()));
  pickerFor = signal<'ledger' | 'bank-book' | 'general-ledger'>('ledger');
  draft = signal<Set<string>>(new Set());
  accountSearch = signal('');
  accountType = signal('');
  pickerOpen = signal(false);
  readonly accountTypes = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];

  tab = signal<StatementKey>('cash-book');
  generated = signal<StatementQuery | null>(null);
  slots = signal<Record<string, Slot>>({});
  formError = signal<string | null>(null);
  exporting = signal<'' | 'xlsx' | 'pdf' | 'xlsx-all' | 'pdf-all'>('');
  collapsed = signal<Set<string>>(new Set());

  fy = computed(() => this.options()?.financialYears.find(y => y.id === this.fyId()) ?? null);
  branchChoices = computed(() => {
    const o = this.options(); if (!o) return [];
    const cs = new Set(this.companyIds());
    const multi = cs.size > 1;
    return o.branches.filter(b => cs.has(b.companyId)).map(b => ({ ...b, label: multi ? `${b.name} (${o.companies.find(c => c.id === b.companyId)?.name ?? ''})` : b.name }));
  });
  accountChoices = computed(() => {
    const o = this.options(); if (!o) return [];
    const cs = new Set(this.companyIds()), q = this.accountSearch().trim().toLowerCase(), ty = this.accountType(), bank = this.pickerFor() === 'bank-book';
    return o.accounts.filter(a => cs.has(a.companyId) && (!bank || a.isBank) && (!ty || a.type === ty) && (!q || a.name.toLowerCase().includes(q)));
  });
  multiPick = computed(() => this.pickerFor() !== 'ledger');
  private names = (ids: string[]) => { const o = this.options(); return ids.map(i => o?.accounts.find(a => a.id === i)?.name).filter(Boolean).join(', '); };
  bankLabel = computed(() => this.bankIds().length ? this.names(this.bankIds()) : this.t('All banks', 'كل البنوك'));
  glLabel = computed(() => this.glIds().length ? this.names(this.glIds()) : this.t('All ledgers', 'كل الحسابات'));
  selectedAccount = computed(() => this.options()?.accounts.find(a => a.id === this.accountId()) ?? null);
  multiCompany = computed(() => this.companyIds().length > 1);
  current = computed(() => this.slots()[this.tab()] ?? idle());
  /** Filters changed since the last Generate. */
  stale = computed(() => {
    const g = this.generated(); if (!g) return false;
    return JSON.stringify(g) !== JSON.stringify(this.query());
  });

  constructor() {
    this.api.options().subscribe({
      next: o => {
        this.options.set(o);
        const own = o.companies.find(c => c.own) ?? o.companies[0];
        if (own) this.companyIds.set([own.id]);
        const active = o.financialYears.find(y => y.isActive) ?? o.financialYears[0];
        if (active) this.selectYear(active.id);
      },
      error: e => this.optionsError.set(errText(e)),
    });
    // Ledger: forget the chosen account if it no longer belongs to the selected companies.
    effect(() => {
      const o = this.options(), cs = new Set(this.companyIds());
      const cur = untracked(this.accountId);
      if (o && cur && !o.accounts.some(a => a.id === cur && cs.has(a.companyId))) untracked(() => this.accountId.set(''));
      const keep = (ids: string[]) => ids.filter(i => o?.accounts.some(a => a.id === i && cs.has(a.companyId)));
      untracked(() => { this.bankIds.update(keep); this.glIds.update(keep); });
    });
  }

  openPicker(k: 'ledger' | 'bank-book' | 'general-ledger' = 'ledger'): void {
    this.pickerFor.set(k); this.accountSearch.set(''); this.accountType.set('');
    this.draft.set(new Set(k === 'bank-book' ? this.bankIds() : k === 'general-ledger' ? this.glIds() : []));
    this.pickerOpen.set(true);
  }
  choose(id: string): void {
    if (this.multiPick()) { this.draft.update(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); return; }
    this.pickerOpen.set(false); this.pickAccount(id);
  }
  selectAllShown(on: boolean): void { this.draft.update(s => { const n = new Set(s); for (const a of this.accountChoices()) { if (on) n.add(a.id); else n.delete(a.id); } return n; }); }
  clearDraft(): void { this.draft.set(new Set()); }
  allShownPicked(): boolean { const d = this.draft(); return this.accountChoices().every(a => d.has(a.id)); }
  /** Apply multi-selection; nothing ticked means all. */
  applyPick(clear = false): void {
    const ids = clear ? [] : [...this.draft()];
    const k = this.pickerFor();
    if (k === 'bank-book') this.bankIds.set(ids); else this.glIds.set(ids);
    this.pickerOpen.set(false);
    if (this.generated()) this.load(k as StatementKey);
  }
  companyName(id: string): string { return this.options()?.companies.find(c => c.id === id)?.name ?? ''; }

  t(en: string, ar: string): string { return this.ar() ? ar : en; }

  /** Step 1: the financial year sets the allowed dates; defaults to the whole year (or as on today within it). */
  selectYear(id: string): void {
    this.fyId.set(id);
    const y = this.options()?.financialYears.find(x => x.id === id);
    if (!y) { this.from.set(''); this.to.set(''); return; }
    const today = new Date().toISOString().slice(0, 10);
    const end = today >= y.startDate && today <= y.endDate ? today : y.endDate;
    this.from.set(y.startDate);
    this.to.set(end);
  }

  setMode(m: StatementMode): void {
    this.mode.set(m);
    const y = this.fy();
    if (m === 'AS_ON' && y) this.from.set(y.startDate);
  }

  toggleCompany(id: string, on: boolean): void {
    this.companyIds.update(list => on ? [...new Set([...list, id])] : list.filter(x => x !== id));
    // Drop branches of companies that are no longer selected.
    const valid = new Set([...this.branchChoices().map(b => b.id), UNASSIGNED_BRANCH]);
    this.branchIds.update(list => list.filter(b => valid.has(b)));
  }

  toggleBranch(id: string, on: boolean): void {
    this.branchIds.update(list => on ? [...new Set([...list, id])] : list.filter(x => x !== id));
  }

  allBranches(): void { this.branchIds.set([]); }

  query(): StatementQuery {
    return {
      financialYearId: this.fyId(), mode: this.mode(), from: this.mode() === 'AS_ON' ? (this.fy()?.startDate ?? '') : this.from(), to: this.to(),
      companyIds: [...this.companyIds()].sort(), branchIds: [...this.branchIds()].sort(), accountId: this.accountId() || undefined,
    };
  }

  private validate(): string | null {
    const y = this.fy();
    if (!y) return this.t('Select a financial year first.', 'اختر السنة المالية أولاً.');
    if (!this.to() || (this.mode() === 'RANGE' && !this.from())) return this.t('Choose the report dates.', 'حدد تواريخ التقرير.');
    if (this.mode() === 'RANGE' && this.from() > this.to()) return this.t('From date cannot be after To date.', 'تاريخ البداية بعد تاريخ النهاية.');
    const lo = this.mode() === 'AS_ON' ? y.startDate : this.from();
    if (lo < y.startDate || this.to() > y.endDate) return this.t(`Dates must be inside ${y.name} (${y.startDate} to ${y.endDate}).`, `يجب أن تكون التواريخ داخل ${y.name}.`);
    if (!this.companyIds().length) return this.t('Select at least one company.', 'اختر شركة واحدة على الأقل.');
    return null;
  }

  /** Generate: validates, then (re)loads the open tab; other tabs load when opened. */
  generate(): void {
    const err = this.validate();
    this.formError.set(err);
    if (err) return;
    this.generated.set(this.query());
    this.slots.set({});
    this.collapsed.set(new Set());
    this.load(this.tab());
  }

  selectTab(k: StatementKey): void {
    this.tab.set(k);
    if (this.generated() && !this.slots()[k]) this.load(k);
  }

  /** Ledger needs an account, so it can be generated on its own after picking one. */
  pickAccount(id: string): void {
    this.accountId.set(id);
    if (this.generated()) { this.generated.update(g => g ? { ...g, accountId: id || undefined } : g); this.slots.update(s => { const c = { ...s }; delete c['ledger']; return c; }); this.load('ledger'); }
  }

  /** Level changes apply straight away to the three level reports (no need to press Generate again). */
  setLevel(v: number): void {
    if (this.level() === v) return;
    this.level.set(v);
    if (!this.generated()) return;
    this.slots.update(s => { const c = { ...s }; for (const k of LEVEL_TABS) delete c[k]; return c; });
    this.collapsed.set(new Set());
    if (LEVEL_TABS.has(this.tab())) this.load(this.tab());
  }

  /** Per-report extras on top of the generated filter. */
  private extra(k: StatementKey): Partial<StatementQuery> {
    return {
      accountIds: k === 'bank-book' ? this.bankIds() : k === 'general-ledger' ? this.glIds() : [],
      level: LEVEL_TABS.has(k) && this.level() ? this.level() : undefined,
    };
  }

  private load(k: StatementKey): void {
    const g = this.generated(); if (!g) return;
    const q = { ...g, ...this.extra(k) };
    if (k === 'ledger' && !q.accountId) { this.patch(k, { loading: false, error: null, doc: null }); return; }
    this.patch(k, { loading: true, error: null, doc: null });
    this.api.generate(k, q).subscribe({
      next: r => this.patch(k, { loading: false, error: null, doc: toDoc(k, r) }),
      error: e => this.patch(k, { loading: false, error: errText(e), doc: null }),
    });
  }

  private patch(k: StatementKey, s: Slot): void { this.slots.update(all => ({ ...all, [k]: s })); }

  toggleTable(title: string): void {
    this.collapsed.update(s => { const n = new Set(s); if (n.has(title)) n.delete(title); else n.add(title); return n; });
  }

  async export(kind: 'xlsx' | 'pdf'): Promise<void> {
    const doc = this.current().doc;
    if (!doc) { this.formError.set(this.t('Generate the report before exporting.', 'أنشئ التقرير قبل التصدير.')); return; }
    this.exporting.set(kind);
    try { if (kind === 'xlsx') exportExcel([doc]); else await exportPdf([doc]); }
    catch (e) { this.formError.set(`${this.t('Export failed', 'فشل التصدير')}: ${errText(e)}`); }
    finally { this.exporting.set(''); }
  }

  /** All reports in one workbook (one sheet each) or one PDF (one section each). Ledger is included when an account is chosen. */
  exportAll(kind: 'xlsx' | 'pdf'): void {
    const q = this.generated();
    if (!q) { this.formError.set(this.t('Generate the report before exporting.', 'أنشئ التقرير قبل التصدير.')); return; }
    const keys = TABS.filter(k => k !== 'ledger' || q.accountId);
    this.exporting.set(kind === 'xlsx' ? 'xlsx-all' : 'pdf-all');
    forkJoin(keys.map(k => this.api.generate<StatementResult>(k, { ...q, ...this.extra(k) }))).subscribe({
      next: async results => {
        const docs = results.map((r, i) => toDoc(keys[i], r));
        try { if (kind === 'xlsx') exportExcel(docs); else await exportPdf(docs); }
        catch (e) { this.formError.set(`${this.t('Export failed', 'فشل التصدير')}: ${errText(e)}`); }
        finally { this.exporting.set(''); }
      },
      error: e => { this.formError.set(errText(e)); this.exporting.set(''); },
    });
  }

  isNum(v: unknown): v is number { return typeof v === 'number'; }
}

function errText(e: unknown): string {
  if (e instanceof HttpErrorResponse) return (e.error as { error?: string } | null)?.error ?? e.message;
  return e instanceof Error ? e.message : String(e);
}
