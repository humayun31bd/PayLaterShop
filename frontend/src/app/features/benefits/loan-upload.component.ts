import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, inject, signal } from '@angular/core';
import { DecimalPipe, KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BenefitsService, UploadResult, apiError } from '../../core/services/benefits.service';

const TEMPLATE = 'employeeEmail,loanType,amount,installments,firstDueDate,purpose,status,alreadyPaid\r\nemployee@company.com,PERSONAL,10000,10,2026-12-01,Medical,APPLY,\r\nemployee2@company.com,VEHICLE,60000,24,2026-06-01,Car,DISBURSED,15000\r\n';

/** Requirement 6: staff-based loan upload, categorised by loan type (validate first, then import). */
@Component({
  selector: 'app-loan-upload',
  imports: [HelpLinkComponent, FormsModule, DecimalPipe, KeyValuePipe],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Loan Upload <app-help-link topic="loans" /></h1><p>Upload many staff loans from a CSV file. Rows are checked against each loan type's policy and grouped by loan type. Validate first, then import.</p></div>
      <div class="bn-actions"><button type="button" class="bn-btn" (click)="downloadTemplate()"><i class="pi pi-download" aria-hidden="true"></i> Download template</button></div>
    </div>

    <section class="bn-card">
      <h2><i class="pi pi-info-circle" aria-hidden="true"></i> File format</h2>
      <ul class="muted" style="margin: 0; padding-left: 1.1rem; font-size: 0.85rem">
        <li><b>Employee</b>: employeeEmail, employeeId or employeeCode (national ID)</li>
        <li><b>loanType</b>: loan type code (SAL_ADV, PERSONAL, HOUSE, VEHICLE, PF_LOAN or your own)</li>
        <li><b>status</b>: APPLY (goes through approval), APPROVED (pre-approved) or DISBURSED (existing running loan)</li>
        <li><b>alreadyPaid</b>: for DISBURSED rows, the amount already repaid (marks earliest installments paid)</li>
      </ul>
    </section>

    <section class="bn-card">
      <h2><i class="pi pi-upload" aria-hidden="true"></i> Choose file</h2>
      <div class="bn-grid">
        <div class="bn-field"><label for="u-file">CSV file</label><input id="u-file" type="file" accept=".csv,text/csv" (change)="pick($event)" /></div>
        <div class="bn-field full"><label for="u-text">Or paste CSV</label><textarea id="u-text" rows="6" class="mono" [(ngModel)]="csv" (ngModelChange)="result.set(null)"></textarea></div>
      </div>
      <div class="bn-actions" style="margin-top: 0.75rem">
        <button type="button" class="bn-btn" [disabled]="!csv.trim() || busy()" (click)="run(true)"><i class="pi pi-check-square" aria-hidden="true"></i> 1. Validate</button>
        <button type="button" class="bn-btn primary" [disabled]="!validated() || busy()" (click)="run(false)"><i class="pi pi-cloud-upload" aria-hidden="true"></i> 2. Import valid rows</button>
      </div>
    </section>

    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }

    @if (result(); as r) {
      <div class="bn-alert" [class.success]="!r.failed" [class.warn]="r.failed" role="status">
        {{ r.dryRun ? 'Validation' : 'Import' }}: {{ r.ok }} of {{ r.total }} rows OK, {{ r.failed }} with errors.{{ r.dryRun ? ' Nothing has been saved yet.' : '' }}
      </div>
      <section class="bn-card">
        <h2><i class="pi pi-tags" aria-hidden="true"></i> By loan type</h2>
        <div class="bn-table-wrap"><table class="bn-table">
          <thead><tr><th>Loan type</th><th class="num">Rows</th><th class="num">OK</th><th class="num">Errors</th></tr></thead>
          <tbody>@for (t of r.byType | keyvalue; track t.key) { <tr><td>{{ t.key }}</td><td class="num">{{ t.value.rows }}</td><td class="num">{{ t.value.ok }}</td><td class="num">{{ t.value.failed }}</td></tr> }</tbody>
        </table></div>
      </section>
      <section class="bn-card">
        <h2><i class="pi pi-list" aria-hidden="true"></i> Rows</h2>
        <div class="bn-table-wrap"><table class="bn-table">
          <thead><tr><th>Row</th><th>Result</th><th>Loan type</th><th>Loan no</th><th class="num">EMI</th><th>Message</th></tr></thead>
          <tbody>@for (x of r.results; track x.row) {
            <tr><td>{{ x.row }}</td><td><span [class]="'bn-badge ' + (x.ok ? 'PAID' : 'REJECTED')">{{ x.ok ? 'OK' : 'ERROR' }}</span></td><td>{{ x.loanType || '-' }}</td>
              <td>{{ x.loanNo || '-' }}</td><td class="num">{{ x.emi != null ? (x.emi | number:'1.2-2') : '-' }}</td><td>{{ x.error || '' }}</td></tr>
          }</tbody>
        </table></div>
      </section>
    }
  </div>
  `,
})
export class LoanUploadComponent {
  private api = inject(BenefitsService);
  csv = '';
  busy = signal(false);
  error = signal<string | null>(null);
  result = signal<UploadResult | null>(null);
  validated = signal(false);

  pick(ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) { this.error.set('File is larger than 2 MB.'); return; }
    file.text().then(t => { this.csv = t; this.result.set(null); this.validated.set(false); this.error.set(null); });
  }

  run(dryRun: boolean) {
    this.busy.set(true);
    this.error.set(null);
    this.api.upload(this.csv, dryRun).subscribe({
      next: r => { this.result.set(r); this.validated.set(dryRun && r.ok > 0); this.busy.set(false); },
      error: e => { this.error.set(apiError(e)); this.busy.set(false); },
    });
  }

  downloadTemplate() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'loan-upload-template.csv'; a.click();
    URL.revokeObjectURL(url);
  }
}
