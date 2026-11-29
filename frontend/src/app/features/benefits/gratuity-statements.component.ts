import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { GratuityService, GStatement, GStatementDetail } from '../../core/services/gratuity.service';
import { apiError } from '../../core/services/benefits.service';
import { AuthService } from '../../core/services/auth.service';

/** G3 yearly gratuity statement and notification, approved by the Gratuity Trustee Board (G5). */
@Component({
  selector: 'app-gratuity-statements',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe],
  styleUrls: ['./benefits.scss'],
  styles: [`
    .signs { display: flex; gap: 2rem; flex-wrap: wrap; margin-top: 1.25rem; }
    .sign { min-width: 160px; text-align: center; font-size: 0.8rem; }
    .sign .line { border-top: 1px solid #0f172a; margin-top: 0.25rem; padding-top: 0.25rem; }
    .sign img { height: 36px; max-width: 160px; object-fit: contain; }
    .sign .blank { height: 36px; }
  `],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar no-print">
      <div><h1>Yearly Gratuity Statements <app-help-link topic="gratuity-trustees" /></h1><p>Each year, freeze every member's accrued gratuity, have the Gratuity Trustee Board sign it, then publish it. Publishing sends each member their yearly gratuity notification.</p></div>
      @if (isAdmin()) {
        <div class="bn-actions">
          <div class="bn-field"><label for="gs-y" class="sr-only">Fiscal year</label><input id="gs-y" type="number" min="2000" max="2100" [(ngModel)]="year" style="width: 110px" /></div>
          <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="generate()"><i class="pi pi-file-plus" aria-hidden="true"></i> Generate statement</button>
        </div>
      }
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    <section class="bn-card no-print">
      <div class="bn-table-wrap"><table class="bn-table">
        <thead><tr><th>No</th><th>Fiscal year</th><th>As of</th><th class="num">Members</th><th class="num">Total accrued</th><th class="num">Change</th><th>Status</th><th>Notified</th><th></th></tr></thead>
        <tbody>@for (s of list(); track s.id) {
          <tr class="clickable" (click)="open(s.id)"><td>{{ s.statement_no }}</td><td>{{ s.fiscal_year }}</td><td>{{ s.as_of }}</td><td class="num">{{ s.members }}</td>
            <td class="num">{{ s.total_accrued | number:'1.2-2' }}</td><td class="num">{{ s.total_increase | number:'1.2-2' }}</td>
            <td><span [class]="'bn-badge ' + badge(s.status)">{{ s.status }}</span></td><td class="muted">{{ s.notified_at ? s.notified_at.slice(0, 10) : '-' }}</td>
            <td><button type="button" class="bn-btn sm" (click)="open(s.id); $event.stopPropagation()">Open</button></td></tr>
        } @empty { <tr><td colspan="9" class="bn-empty">No statements yet. Generate one for a fiscal year.</td></tr> }</tbody>
      </table></div>
    </section>

    @if (detail(); as v) {
      <section class="bn-card" id="gs-detail">
        <div class="bn-toolbar" style="margin-bottom: 0.75rem">
          <h2 style="margin: 0">Gratuity Statement {{ v.statement.statement_no }}: FY {{ v.statement.fiscal_year }} (as of {{ v.statement.as_of }}) <span [class]="'bn-badge ' + badge(v.statement.status)">{{ v.statement.status }}</span></h2>
          <div class="bn-actions no-print">
            @if (v.statement.status === 'DRAFT') {
              @if (isAdmin()) {
                <select [(ngModel)]="signer" aria-label="Signing gratuity trustee"><option value="">Gratuity trustee signing...</option>@for (t of unsigned(); track t.id) { <option [value]="t.id">{{ t.name }} ({{ t.board_role }})</option> }</select>
                <button type="button" class="bn-btn success" [disabled]="!signer || busy()" (click)="sign()">Record signature</button>
                <button type="button" class="bn-btn danger" (click)="remove(v.statement)">Delete draft</button>
              } @else if (isTrustee()) { <button type="button" class="bn-btn success" [disabled]="busy()" (click)="sign()">Sign as trustee</button> }
            }
            @if ((v.statement.status === 'APPROVED' || (v.statement.status === 'DRAFT' && v.requiredSignatures === 0)) && isAdmin()) {
              <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="publish()"><i class="pi pi-send" aria-hidden="true"></i> Publish and notify members</button>
            }
            @if (v.statement.status === 'PUBLISHED' && isAdmin()) { <button type="button" class="bn-btn" [disabled]="busy()" (click)="renotify()"><i class="pi pi-bell" aria-hidden="true"></i> Re-send notifications</button> }
            <button type="button" class="bn-btn" (click)="print()"><i class="pi pi-print" aria-hidden="true"></i> Print</button>
          </div>
        </div>
        <div class="bn-kpis">
          <div class="bn-kpi"><div class="label">Members</div><div class="value">{{ v.statement.members }}</div></div>
          <div class="bn-kpi"><div class="label">Total accrued</div><div class="value">{{ v.statement.total_accrued | number:'1.2-2' }}</div></div>
          <div class="bn-kpi"><div class="label">Change vs last year</div><div class="value">{{ v.statement.total_increase | number:'1.2-2' }}</div></div>
          <div class="bn-kpi"><div class="label">Signatures</div><div class="value">{{ approvals().length }} / {{ v.requiredSignatures }}</div></div>
        </div>
        <ol class="bn-steps no-print" aria-label="Gratuity trustee signatures" style="margin: 0.75rem 0">
          @for (t of v.trustees; track t.id) { <li><span [class]="'bn-badge ' + (signedBy(t.id) ? 'PAID' : 'PENDING')">{{ t.sign_order }}. {{ t.name }}: {{ signedBy(t.id) ? 'SIGNED ' + signedBy(t.id)!.signedAt.slice(0, 10) : 'pending' }}</span></li> }
          @empty { <li class="muted">No gratuity trustees are set up to sign statements. Add them under Gratuity Trustee Board.</li> }
        </ol>
        <div class="bn-table-wrap"><table class="bn-table">
          <thead><tr><th>Member</th><th>Employee</th><th>Department</th><th class="num">Service</th><th class="num">Wage</th><th class="num">Last year</th><th class="num">Accrued</th><th class="num">Change</th><th class="num">If resigned</th><th class="num">Adjusted</th></tr></thead>
          <tbody>@for (l of v.lines; track l.id) {
            <tr><td>{{ l.member_no }}</td><td>{{ l.employee }}</td><td>{{ l.department || '-' }}</td><td class="num">{{ l.service_years }} y</td><td class="num">{{ l.wage | number:'1.2-2' }}</td>
              <td class="num">{{ l.previous_accrued | number:'1.2-2' }}</td><td class="num"><b>{{ l.accrued | number:'1.2-2' }}</b></td><td class="num">{{ l.increase | number:'1.2-2' }}</td>
              <td class="num">{{ l.vested_resignation | number:'1.2-2' }}</td><td class="num">{{ l.adjustments ? (l.adjustments | number:'1.2-2') : '' }}</td></tr>
          }</tbody>
          <tfoot><tr><td colspan="5">Total</td><td class="num">{{ sum('previous_accrued') | number:'1.2-2' }}</td><td class="num">{{ sum('accrued') | number:'1.2-2' }}</td><td class="num">{{ sum('increase') | number:'1.2-2' }}</td><td class="num">{{ sum('vested_resignation') | number:'1.2-2' }}</td><td></td></tr></tfoot>
        </table></div>
        <div class="signs">
          @for (t of v.trustees; track t.id) {
            <div class="sign">@if (t.signature) { <img [src]="t.signature" [alt]="'Signature of ' + t.name" /> } @else { <div class="blank"></div> }
              <div class="line"><b>{{ t.name }}</b><br />{{ t.designation || t.board_role.replace('_', ' ').toLowerCase() }}</div></div>
          }
        </div>
      </section>
    }
  </div>
  `,
})
export class GratuityStatementsComponent implements OnInit {
  private api = inject(GratuityService);
  private auth = inject(AuthService);
  list = signal<GStatement[]>([]);
  detail = signal<GStatementDetail | null>(null);
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  year = new Date().getFullYear() - 1;
  signer = '';
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));
  isTrustee = computed(() => ['GRATUITY_TRUSTEE', 'PF_TRUSTEE', 'TRUSTEE'].includes(String(this.auth.currentUser()?.role || '').toUpperCase()));
  approvals = computed(() => { const a = this.detail()?.statement.approvals; return Array.isArray(a) ? a : []; });
  unsigned = computed(() => (this.detail()?.trustees ?? []).filter(t => !this.approvals().some(a => a.trusteeId === t.id)));

  ngOnInit() { this.load(); }
  load() { this.api.statements().subscribe({ next: s => this.list.set(s), error: e => this.error.set(apiError(e)) }); }
  badge(s: string) { return s === 'PUBLISHED' ? 'PAID' : s === 'APPROVED' ? 'APPROVED' : 'PENDING'; }
  signedBy(id: string) { return this.approvals().find(a => a.trusteeId === id) ?? null; }
  sum(k: 'previous_accrued' | 'accrued' | 'increase' | 'vested_resignation') { return (this.detail()?.lines ?? []).reduce((a, l) => a + (Number(l[k]) || 0), 0); }
  open(id: string) {
    this.api.statement(id).subscribe({ next: d => { this.detail.set(d); this.signer = ''; setTimeout(() => document.getElementById('gs-detail')?.scrollIntoView({ behavior: 'smooth' })); }, error: e => this.error.set(apiError(e)) });
  }
  private ok(msg: string, d?: GStatementDetail) { this.busy.set(false); this.flash.set(msg); this.error.set(null); if (d) this.detail.set(d); this.load(); }
  private fail(e: unknown) { this.busy.set(false); this.flash.set(null); this.error.set(apiError(e)); }

  generate() {
    this.busy.set(true);
    this.api.statementAction({ action: 'generate', fiscalYear: this.year }).subscribe({
      next: d => this.ok(`Statement ${d.statement.statement_no} generated for ${d.statement.members} members (membership was synced with HR first).`, d), error: e => this.fail(e),
    });
  }
  sign() {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    this.api.statementAction({ action: 'sign', id: d.statement.id, trusteeId: this.signer || undefined }).subscribe({
      next: r => this.ok(r.statement.status === 'APPROVED' ? 'Signature recorded. The statement is approved and can be published.' : `Signature recorded (${r.signatures} of ${r.requiredSignatures}).`, r),
      error: e => this.fail(e),
    });
  }
  publish() {
    const d = this.detail();
    if (!d || !confirm(`Publish the FY ${d.statement.fiscal_year} gratuity statement and notify ${d.statement.members} members?`)) return;
    this.busy.set(true);
    this.api.statementAction({ action: 'publish', id: d.statement.id }).subscribe({ next: r => this.ok(`Published. ${r.notified} members were notified of their yearly gratuity.`, r), error: e => this.fail(e) });
  }
  renotify() {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    this.api.statementAction<{ notified: number }>({ action: 'notify', id: d.statement.id }).subscribe({ next: r => this.ok(`${r.notified} notifications sent again.`), error: e => this.fail(e) });
  }
  remove(s: GStatement) {
    if (!confirm(`Delete draft ${s.statement_no}?`)) return;
    this.api.deleteStatement(s.id).subscribe({ next: () => { this.detail.set(null); this.ok('Draft deleted.'); }, error: e => this.fail(e) });
  }
  print() { window.print(); }
}
