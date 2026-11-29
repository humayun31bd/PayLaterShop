import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CpfService, Declaration, DeclarationDetail, ProfitLine, ProfitUploadResult } from '../../core/services/cpf.service';
import { apiError } from '../../core/services/benefits.service';
import { AuthService } from '../../core/services/auth.service';

const TEMPLATE = 'employeeId,employeeEmail,memberNo,profitOwn,profitCompany,profit,note\r\n,staff@company.com,,1200.50,800.25,,Audited FY profit\r\n,,PF-00002,,,950,Single amount is split by fund share\r\n';

/**
 * CPF 4: employee-wise profit upload (or calculation) as a DRAFT declaration.
 * CPF 3: trustee board signs. CPF 6: posting credits profit and sends the yearly profit + balance notification.
 * CPF 5: profit lines can be modified (before posting directly, after posting through audited adjustments).
 */
@Component({
  selector: 'app-pf-profit',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>PF Profit Distribution <app-help-link topic="pf-profit" /></h1><p>Yearly profit for the fund. Calculate it from the PF rules or upload it employee-wise, have the trustee board sign it, then post it to members. Posting notifies every member of their profit and PF balance.</p></div>
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    @if (isAdmin()) {
      <div class="bn-tabs" role="tablist">
        <button type="button" role="tab" class="bn-tab" [class.active]="mode() === 'calculate'" [attr.aria-selected]="mode() === 'calculate'" (click)="mode.set('calculate')">Calculate profit</button>
        <button type="button" role="tab" class="bn-tab" [class.active]="mode() === 'upload'" [attr.aria-selected]="mode() === 'upload'" (click)="mode.set('upload')">Upload employee-wise profit</button>
      </div>
      @if (mode() === 'calculate') {
        <section class="bn-card">
          <div class="bn-filters">
            <div class="bn-field"><label for="c-y">Fiscal year</label><input id="c-y" type="number" min="2000" max="2100" [(ngModel)]="year" /></div>
            <div class="bn-field"><label for="c-r">Profit rate % (blank = rule rate)</label><input id="c-r" type="number" min="0" max="100" step="0.01" [(ngModel)]="rate" /></div>
            <div class="bn-field"><label for="c-m">Basis</label><select id="c-m" [(ngModel)]="method"><option value="">Rule default</option><option value="AVERAGE_BALANCE">Average monthly balance</option><option value="CLOSING_BALANCE">Closing balance</option><option value="OPENING_BALANCE">Opening balance</option></select></div>
            <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="calculate()"><i class="pi pi-calculator" aria-hidden="true"></i> Calculate draft</button>
          </div>
        </section>
      } @else {
        <section class="bn-card">
          <div class="bn-grid">
            <div class="bn-field"><label for="u-y">Fiscal year *</label><input id="u-y" type="number" min="2000" max="2100" [(ngModel)]="year" (ngModelChange)="upload.set(null)" /></div>
            <div class="bn-field"><label for="u-f">CSV file</label><input id="u-f" type="file" accept=".csv,text/csv" (change)="pickFile($event)" /></div>
            <div class="bn-field"><label>&nbsp;</label><button type="button" class="bn-btn" (click)="downloadTemplate()"><i class="pi pi-download" aria-hidden="true"></i> Download template</button></div>
            <div class="bn-field full"><label for="u-csv">Or paste CSV</label><textarea id="u-csv" rows="5" class="mono" [(ngModel)]="csv" (ngModelChange)="upload.set(null)"></textarea>
              <span class="hint">Identify each employee by employeeId, employeeEmail, employeeCode (national ID) or memberNo. Give profitOwn + profitCompany, or one profit amount (split by each member's fund share).</span></div>
          </div>
          <div class="bn-actions" style="margin-top: 0.75rem">
            <button type="button" class="bn-btn" [disabled]="!csv.trim() || busy()" (click)="runUpload(true)">1. Validate</button>
            <button type="button" class="bn-btn primary" [disabled]="!upload()?.dryRun || !upload()?.ok || busy()" (click)="runUpload(false)">2. Create draft declaration</button>
          </div>
          @if (upload(); as u) {
            <div class="bn-alert" [class.success]="!u.failed" [class.warn]="u.failed" style="margin-top: 0.75rem" role="status">
              {{ u.dryRun ? 'Validation' : 'Import' }} FY {{ u.fiscalYear }}: {{ u.ok }} of {{ u.total }} rows OK, {{ u.failed }} with errors. Total profit {{ u.totalProfit | number:'1.2-2' }}.
              @if (u.existingDeclaration) { FY {{ u.fiscalYear }} already has {{ u.existingDeclaration.decl_no }} ({{ u.existingDeclaration.status }}). }
            </div>
            <div class="bn-table-wrap" style="margin-top: 0.5rem"><table class="bn-table">
              <thead><tr><th>Row</th><th>Result</th><th>Employee</th><th class="num">Profit own</th><th class="num">Profit company</th><th class="num">Total</th><th>Message</th></tr></thead>
              <tbody>@for (x of u.results; track x.row) {
                <tr><td>{{ x.row }}</td><td><span [class]="'bn-badge ' + (x.ok ? 'PAID' : 'REJECTED')">{{ x.ok ? 'OK' : 'ERROR' }}</span></td><td>{{ x.employee || '-' }}</td>
                  <td class="num">{{ x.ok ? (x.profitOwn | number:'1.2-2') : '' }}</td><td class="num">{{ x.ok ? (x.profitCompany | number:'1.2-2') : '' }}</td><td class="num">{{ x.ok ? (x.profit | number:'1.2-2') : '' }}</td><td>{{ x.error || '' }}</td></tr>
              }</tbody>
            </table></div>
          }
        </section>
      }
    }

    <section class="bn-card">
      <h2><i class="pi pi-list" aria-hidden="true"></i> Declarations</h2>
      <div class="bn-table-wrap"><table class="bn-table">
        <thead><tr><th>No</th><th>Fiscal year</th><th>Period</th><th>Source</th><th class="num">Rate</th><th class="num">Members</th><th class="num">Total profit</th><th>Status</th><th>Notified</th><th></th></tr></thead>
        <tbody>@for (d of declarations(); track d.id) {
          <tr class="clickable" (click)="open(d.id)"><td>{{ d.decl_no }}</td><td>{{ d.fiscal_year }}</td><td class="muted">{{ d.period_from }} to {{ d.period_to }}</td><td>{{ d.source }}</td>
            <td class="num">{{ d.rate ? d.rate + '%' : '-' }}</td><td class="num">{{ d.members }}</td><td class="num">{{ d.total_profit | number:'1.2-2' }}</td>
            <td><span [class]="'bn-badge ' + badge(d.status)">{{ d.status }}</span></td><td class="muted">{{ d.notified_at ? d.notified_at.slice(0, 10) : '-' }}</td>
            <td><button type="button" class="bn-btn sm" (click)="open(d.id); $event.stopPropagation()">Open</button></td></tr>
        } @empty { <tr><td colspan="10" class="bn-empty">No profit declared yet.</td></tr> }</tbody>
      </table></div>
    </section>

    @if (detail(); as v) {
      <section class="bn-card" id="decl-detail">
        <div class="bn-toolbar" style="margin-bottom: 0.75rem">
          <h2 style="margin: 0">{{ v.declaration.decl_no }}: FY {{ v.declaration.fiscal_year }} <span [class]="'bn-badge ' + badge(v.declaration.status)">{{ v.declaration.status }}</span></h2>
          <div class="bn-actions no-print">
            @if (v.declaration.status === 'DRAFT') {
              @if (isAdmin()) {
                <select [(ngModel)]="signer" aria-label="Signing trustee"><option value="">Trustee signing...</option>@for (t of unsigned(); track t.id) { <option [value]="t.id">{{ t.name }} ({{ t.board_role }})</option> }</select>
                <button type="button" class="bn-btn success" [disabled]="!signer || busy()" (click)="sign()"><i class="pi pi-pencil" aria-hidden="true"></i> Record signature</button>
                <button type="button" class="bn-btn danger" (click)="remove(v.declaration)">Delete draft</button>
              } @else if (isTrustee()) {
                <button type="button" class="bn-btn success" [disabled]="busy()" (click)="sign()"><i class="pi pi-pencil" aria-hidden="true"></i> Sign as trustee</button>
              }
            }
            @if ((v.declaration.status === 'APPROVED' || (v.declaration.status === 'DRAFT' && v.requiredSignatures === 0)) && isAdmin()) {
              <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="post()"><i class="pi pi-send" aria-hidden="true"></i> Post profit and notify members</button>
            }
            @if (v.declaration.status === 'POSTED' && isAdmin()) {
              <button type="button" class="bn-btn" [disabled]="busy()" (click)="notify()"><i class="pi pi-bell" aria-hidden="true"></i> Re-send notifications</button>
            }
            <button type="button" class="bn-btn" (click)="print()"><i class="pi pi-print" aria-hidden="true"></i> Print</button>
          </div>
        </div>
        <div class="bn-kpis">
          <div class="bn-kpi"><div class="label">Total profit</div><div class="value">{{ v.declaration.total_profit | number:'1.2-2' }}</div><div class="sub">{{ v.declaration.members }} members</div></div>
          <div class="bn-kpi"><div class="label">Basis</div><div class="value" style="font-size: 1rem">{{ v.declaration.source === 'UPLOAD' ? 'Uploaded' : (v.declaration.rate + '% on ' + (v.declaration.method || '').replace('_', ' ').toLowerCase()) }}</div></div>
          <div class="bn-kpi"><div class="label">Signatures</div><div class="value">{{ approvals().length }} / {{ v.requiredSignatures }}</div></div>
          <div class="bn-kpi"><div class="label">Posted</div><div class="value" style="font-size: 1rem">{{ v.declaration.posted_at ? v.declaration.posted_at.slice(0, 10) : 'not yet' }}</div></div>
        </div>
        <div style="margin: 0.75rem 0">
          <b>Trustee board approval:</b>
          <ol class="bn-steps" aria-label="Trustee signatures">
            @for (t of v.trustees; track t.id) {
              <li><span [class]="'bn-badge ' + (signedBy(t.id) ? 'PAID' : 'PENDING')">{{ t.sign_order }}. {{ t.name }}: {{ signedBy(t.id) ? 'SIGNED ' + signedBy(t.id)!.signedAt.slice(0, 10) : 'pending' }}</span></li>
            } @empty { <li class="muted">No trustees are set up to sign profit declarations. Add them under PF Trustee Board.</li> }
          </ol>
        </div>
        <div class="bn-table-wrap"><table class="bn-table">
          <thead><tr><th>Member</th><th>Employee</th><th>Department</th><th class="num">Basis balance</th><th class="num">Profit own</th><th class="num">Profit company</th><th class="num">Profit</th><th class="num">Adjusted</th><th>Note</th><th class="no-print"></th></tr></thead>
          <tbody>@for (l of v.lines; track l.id) {
            <tr><td>{{ l.member_no || '-' }}</td><td>{{ l.employee }}</td><td>{{ l.department || '-' }}</td><td class="num">{{ l.basis_balance | number:'1.2-2' }}</td>
              <td class="num">{{ l.profit_own | number:'1.2-2' }}</td><td class="num">{{ l.profit_company | number:'1.2-2' }}</td><td class="num">{{ l.profit | number:'1.2-2' }}</td>
              <td class="num">{{ l.adjusted ? (l.adjusted | number:'1.2-2') : '' }}</td><td class="muted">{{ l.note || '' }}</td>
              <td class="no-print">@if (isAdmin()) { <button type="button" class="bn-btn sm" (click)="startModify(l)">Modify</button> }</td></tr>
          }</tbody>
          <tfoot><tr><td colspan="4">Total</td><td class="num">{{ sumOf('profit_own') | number:'1.2-2' }}</td><td class="num">{{ sumOf('profit_company') | number:'1.2-2' }}</td><td class="num">{{ sumOf('profit') | number:'1.2-2' }}</td><td class="num">{{ sumOf('adjusted') | number:'1.2-2' }}</td><td colspan="2"></td></tr></tfoot>
        </table></div>
      </section>
    }

    @if (modifying(); as m) {
      <div class="bn-dialog-backdrop" (click)="modifying.set(null)">
        <div class="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="mod-title" (click)="$event.stopPropagation()">
          <h2 id="mod-title">Modify profit: {{ m.employee }}</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <p class="hint">{{ detail()?.declaration?.status === 'POSTED' ? 'The profit is already posted. The difference is posted as an audited adjustment to the member\\'s PF balance.' : 'Changing a draft resets the trustee signatures; the board signs again.' }}</p>
          <div class="bn-grid">
            <div class="bn-field"><label for="m-o">Profit on own</label><input id="m-o" type="number" min="0" step="0.01" [(ngModel)]="mod.profitOwn" /></div>
            <div class="bn-field"><label for="m-c">Profit on company</label><input id="m-c" type="number" min="0" step="0.01" [(ngModel)]="mod.profitCompany" /></div>
            <div class="bn-field full"><label for="m-r">Reason *</label><input id="m-r" [(ngModel)]="mod.reason" /></div>
          </div>
          <div class="bn-dialog-actions">
            <button type="button" class="bn-btn" (click)="modifying.set(null)">Cancel</button>
            <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="saveModify()">Save</button>
          </div>
        </div>
      </div>
    }
  </div>
  `,
})
export class PfProfitComponent implements OnInit {
  private api = inject(CpfService);
  private auth = inject(AuthService);
  mode = signal<'calculate' | 'upload'>('calculate');
  declarations = signal<Declaration[]>([]);
  detail = signal<DeclarationDetail | null>(null);
  upload = signal<ProfitUploadResult | null>(null);
  modifying = signal<ProfitLine | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialogError = signal<string | null>(null);
  year = new Date().getFullYear() - 1;
  rate: number | null = null;
  method = '';
  csv = '';
  signer = '';
  mod = { profitOwn: 0, profitCompany: 0, reason: '' };
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));
  isTrustee = computed(() => ['PF_TRUSTEE', 'TRUSTEE'].includes(String(this.auth.currentUser()?.role || '').toUpperCase()));
  approvals = computed(() => {
    const a = this.detail()?.declaration.approvals;
    return Array.isArray(a) ? a : [];
  });
  unsigned = computed(() => (this.detail()?.trustees ?? []).filter(t => !this.approvals().some(a => a.trusteeId === t.id)));

  ngOnInit() { this.load(); }
  load() { this.api.declarations().subscribe({ next: r => this.declarations.set(r.declarations), error: e => this.error.set(apiError(e)) }); }
  open(id: string) {
    this.api.declaration(id).subscribe({
      next: d => { this.detail.set(d); this.signer = ''; setTimeout(() => document.getElementById('decl-detail')?.scrollIntoView({ behavior: 'smooth' })); },
      error: e => this.error.set(apiError(e)),
    });
  }
  badge(s: string) { return s === 'POSTED' ? 'PAID' : s === 'APPROVED' ? 'APPROVED' : 'PENDING'; }
  signedBy(id: string) { return this.approvals().find(a => a.trusteeId === id) ?? null; }
  sumOf(k: 'profit' | 'profit_own' | 'profit_company' | 'adjusted') { return (this.detail()?.lines ?? []).reduce((a, l) => a + (Number(l[k]) || 0), 0); }

  private ok(msg: string, d?: DeclarationDetail) { this.busy.set(false); this.flash.set(msg); this.error.set(null); if (d) this.detail.set(d); this.load(); }
  private fail(e: unknown) { this.busy.set(false); this.flash.set(null); this.error.set(apiError(e)); }

  calculate() {
    this.busy.set(true);
    this.api.profitAction({ action: 'calculate', fiscalYear: this.year, rate: this.rate ?? undefined, method: this.method || undefined }).subscribe({
      next: d => this.ok(`Draft ${d.declaration.decl_no} created for FY ${d.declaration.fiscal_year}. The trustee board must sign it before posting.`, d), error: e => this.fail(e),
    });
  }
  pickFile(ev: Event) {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    if (f.size > 2_000_000) { this.error.set('File is larger than 2 MB.'); return; }
    f.text().then(t => { this.csv = t; this.upload.set(null); });
  }
  runUpload(dryRun: boolean) {
    this.busy.set(true);
    this.api.profitAction<ProfitUploadResult>({ action: 'upload', fiscalYear: this.year, csv: this.csv, dryRun }).subscribe({
      next: r => {
        this.upload.set(r);
        if (!dryRun && r.declaration) { this.ok(`Draft ${r.declaration.decl_no} created from upload.`); this.open(r.declaration.id); } else this.busy.set(false);
      },
      error: e => this.fail(e),
    });
  }
  downloadTemplate() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'pf-profit-upload-template.csv'; a.click();
    URL.revokeObjectURL(url);
  }
  sign() {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    this.api.profitAction({ action: 'sign', id: d.declaration.id, trusteeId: this.signer || undefined }).subscribe({
      next: r => this.ok(r.declaration.status === 'APPROVED' ? 'Signature recorded. The declaration is approved and can be posted.' : `Signature recorded (${r.signatures} of ${r.requiredSignatures}).`, r),
      error: e => this.fail(e),
    });
  }
  post() {
    const d = this.detail();
    if (!d || !confirm(`Post FY ${d.declaration.fiscal_year} profit of ${d.declaration.total_profit} to ${d.declaration.members} members and notify them?`)) return;
    this.busy.set(true);
    this.api.profitAction({ action: 'post', id: d.declaration.id }).subscribe({
      next: r => this.ok(`Profit posted. ${r.notified} members were notified of their yearly profit and PF balance.`, r), error: e => this.fail(e),
    });
  }
  notify() {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    this.api.profitAction<{ notified: number }>({ action: 'notify', id: d.declaration.id }).subscribe({ next: r => this.ok(`${r.notified} notifications sent again.`), error: e => this.fail(e) });
  }
  remove(d: Declaration) {
    if (!confirm(`Delete draft ${d.decl_no}?`)) return;
    this.api.deleteDeclaration(d.id).subscribe({ next: () => { this.detail.set(null); this.ok('Draft deleted.'); }, error: e => this.fail(e) });
  }
  startModify(l: ProfitLine) {
    this.mod = { profitOwn: l.profit_own + (l.adjusted ? l.adjusted * l.own_ratio : 0), profitCompany: l.profit_company + (l.adjusted ? l.adjusted * (1 - l.own_ratio) : 0), reason: '' };
    this.mod.profitOwn = Math.round(this.mod.profitOwn * 100) / 100;
    this.mod.profitCompany = Math.round(this.mod.profitCompany * 100) / 100;
    this.dialogError.set(null);
    this.modifying.set(l);
  }
  saveModify() {
    const d = this.detail(), l = this.modifying();
    if (!d || !l) return;
    if (this.mod.reason.trim().length < 3) { this.dialogError.set('Please give a reason.'); return; }
    this.busy.set(true);
    this.api.profitAction({ action: 'modify', id: d.declaration.id, employeeId: l.employee_id, profitOwn: Number(this.mod.profitOwn), profitCompany: Number(this.mod.profitCompany), reason: this.mod.reason }).subscribe({
      next: r => { this.modifying.set(null); this.ok(`Profit for ${l.employee} modified.`, r); },
      error: e => { this.busy.set(false); this.dialogError.set(apiError(e)); },
    });
  }
  print() { window.print(); }
}
