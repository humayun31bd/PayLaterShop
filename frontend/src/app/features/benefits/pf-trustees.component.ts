import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { CpfService, Trustee, BOARD_ROLES, SIGN_DOCS, GRATUITY_SIGN_DOCS } from '../../core/services/cpf.service';
import { apiError } from '../../core/services/benefits.service';
import { HrService, Employee } from '../../core/services/hr.service';
import { AuthService } from '../../core/services/auth.service';

interface TrusteeDraft {
  name: string; designation: string; board_role: string; employee_id: string; email: string; phone: string; signature: string | null;
  sign_order: number; is_signatory: boolean; sign_documents: string[]; valid_from: string; valid_to: string; is_active: boolean;
}

/** CPF 3 / Gratuity G5: PF or Gratuity Trustee Board and signatory configuration (route data `fund`). */
@Component({
  selector: 'app-pf-trustees',
  imports: [HelpLinkComponent, FormsModule],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>{{ fund === 'GRATUITY' ? 'Gratuity Trustee Board' : 'PF Trustee Board' }} <app-help-link [topic]="fund === 'GRATUITY' ? 'gratuity-trustees' : 'pf-trustees'" /></h1><p>{{ fund === 'GRATUITY' ? 'Board members of the gratuity fund, which gratuity documents they sign, and in what order. Yearly gratuity statements need the number of signatures set in the gratuity policy.' : 'Board members, who signs which PF documents, and in what order. Profit declarations need the number of signatures set in the PF rules.' }}</p></div>
      @if (isAdmin()) { <div class="bn-actions"><button type="button" class="bn-btn primary" (click)="edit()"><i class="pi pi-user-plus" aria-hidden="true"></i> Add trustee</button></div> }
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    @if (flash()) { <div class="bn-alert success" role="status">{{ flash() }}</div> }

    <div class="bn-table-wrap"><table class="bn-table">
      <thead><tr><th class="num">Order</th><th>Name</th><th>Board role</th><th>Designation</th><th>Signs</th><th>Valid</th><th>Signature</th><th>Status</th><th></th></tr></thead>
      <tbody>@for (t of trustees(); track t.id) {
        <tr><td class="num">{{ t.sign_order }}</td><td><b>{{ t.name }}</b><br /><span class="muted">{{ t.email || '' }}</span></td><td>{{ roleLabel(t.board_role) }}</td><td>{{ t.designation || '-' }}</td>
          <td>{{ t.is_signatory ? docsOf(t).join(', ') : 'not a signatory' }}</td>
          <td class="muted">{{ t.valid_from || 'any' }} to {{ t.valid_to || 'open' }}</td>
          <td>@if (t.signature) { <img [src]="t.signature" alt="Signature of {{ t.name }}" style="height: 28px; max-width: 120px; object-fit: contain" /> } @else { <span class="muted">-</span> }</td>
          <td><span [class]="'bn-badge ' + (t.is_active ? 'PAID' : 'CANCELLED')">{{ t.is_active ? 'ACTIVE' : 'INACTIVE' }}</span></td>
          <td>@if (isAdmin()) { <button type="button" class="bn-btn sm" (click)="edit(t)">Edit</button> <button type="button" class="bn-btn sm danger" (click)="remove(t)">Remove</button> }</td></tr>
      } @empty { <tr><td colspan="9" class="bn-empty">No trustees yet. Add the board members who approve {{ fund === 'GRATUITY' ? 'gratuity statements and sign gratuity documents' : 'PF profit and sign PF documents' }}.</td></tr> }</tbody>
    </table></div>

    @if (draft(); as d) {
      <div class="bn-dialog-backdrop" (click)="draft.set(null)">
        <div class="bn-dialog" role="dialog" aria-modal="true" aria-labelledby="tr-title" (click)="$event.stopPropagation()" style="width: min(720px, 100%)">
          <h2 id="tr-title">{{ editingId ? 'Edit' : 'Add' }} trustee</h2>
          @if (dialogError()) { <div class="bn-alert error" role="alert">{{ dialogError() }}</div> }
          <div class="bn-grid">
            <div class="bn-field"><label for="t-emp">Link to employee (optional)</label>
              <select id="t-emp" [(ngModel)]="d.employee_id" (ngModelChange)="pickEmployee(d)"><option value="">Not an employee</option>@for (e of employees(); track e.id) { <option [value]="e.id">{{ e.firstName }} {{ e.lastName }}</option> }</select></div>
            <div class="bn-field"><label for="t-name">Name *</label><input id="t-name" [(ngModel)]="d.name" maxlength="120" /></div>
            <div class="bn-field"><label for="t-role">Board role</label><select id="t-role" [(ngModel)]="d.board_role">@for (r of roles; track r) { <option [value]="r">{{ roleLabel(r) }}</option> }</select></div>
            <div class="bn-field"><label for="t-des">Designation</label><input id="t-des" [(ngModel)]="d.designation" /></div>
            <div class="bn-field"><label for="t-mail">Email (links a {{ fund === 'GRATUITY' ? 'GRATUITY_TRUSTEE' : 'PF_TRUSTEE' }} login)</label><input id="t-mail" type="email" [(ngModel)]="d.email" /></div>
            <div class="bn-field"><label for="t-ph">Phone</label><input id="t-ph" [(ngModel)]="d.phone" /></div>
            <div class="bn-field"><label for="t-ord">Signing order</label><input id="t-ord" type="number" min="1" max="99" [(ngModel)]="d.sign_order" /></div>
            <div class="bn-field"><label for="t-from">Valid from</label><input id="t-from" type="date" [(ngModel)]="d.valid_from" /></div>
            <div class="bn-field"><label for="t-to">Valid to</label><input id="t-to" type="date" [(ngModel)]="d.valid_to" /></div>
            <div class="bn-field"><label><input type="checkbox" [(ngModel)]="d.is_signatory" /> Authorised signatory</label><label><input type="checkbox" [(ngModel)]="d.is_active" /> Active</label></div>
            @if (d.is_signatory) {
              <fieldset class="bn-field full" style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.6rem">
                <legend style="font-size: 0.8rem; font-weight: 600">Signs these documents</legend>
                <div class="bn-actions">@for (doc of docs; track doc.key) {
                  <label><input type="checkbox" [checked]="d.sign_documents.includes(doc.key)" (change)="toggleDoc(d, doc.key)" /> {{ doc.label }}</label>
                }</div>
              </fieldset>
            }
            <div class="bn-field full"><label for="t-sig">Signature image (PNG or JPEG, max 200 KB)</label>
              <input id="t-sig" type="file" accept="image/png,image/jpeg" (change)="pickSignature($event, d)" />
              @if (d.signature) { <div class="bn-actions"><img [src]="d.signature" alt="Signature preview" style="height: 40px; max-width: 200px; object-fit: contain; border: 1px dashed #cbd5e1" />
                <button type="button" class="bn-btn sm" (click)="d.signature = null">Remove signature</button></div> }</div>
          </div>
          <div class="bn-dialog-actions">
            <button type="button" class="bn-btn" (click)="draft.set(null)">Cancel</button>
            <button type="button" class="bn-btn primary" [disabled]="busy()" (click)="save()">Save trustee</button>
          </div>
        </div>
      </div>
    }
  </div>
  `,
})
export class PfTrusteesComponent implements OnInit {
  private api = inject(CpfService);
  private hr = inject(HrService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  readonly fund: 'PF' | 'GRATUITY' = this.route.snapshot.data['fund'] === 'GRATUITY' ? 'GRATUITY' : 'PF';
  readonly roles = BOARD_ROLES;
  readonly docs = this.fund === 'GRATUITY' ? GRATUITY_SIGN_DOCS : SIGN_DOCS;
  trustees = signal<Trustee[]>([]);
  employees = signal<Employee[]>([]);
  draft = signal<TrusteeDraft | null>(null);
  editingId: string | null = null;
  private sigChanged = false;
  busy = signal(false);
  error = signal<string | null>(null);
  flash = signal<string | null>(null);
  dialogError = signal<string | null>(null);
  isAdmin = computed(() => ['TENANT_ADMIN', 'SUPERADMIN'].includes(this.auth.currentUser()?.role || ''));

  ngOnInit() {
    this.load();
    this.hr.getEmployees().subscribe({ next: e => this.employees.set(e.filter(x => x.status === 'ACTIVE')) });
  }
  load() { this.api.trustees(this.fund).subscribe({ next: t => this.trustees.set(t), error: e => this.error.set(apiError(e)) }); }

  roleLabel(r: string) { return r.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); }
  docsOf(t: Trustee): string[] {
    try { return (JSON.parse(t.sign_documents) as string[]).map(k => this.docs.find(d => d.key === k)?.label ?? k); } catch { return []; }
  }

  edit(t?: Trustee) {
    this.editingId = t?.id ?? null;
    this.sigChanged = false;
    this.dialogError.set(null);
    let docs: string[] = this.docs.map(d => d.key);
    if (t) { try { docs = JSON.parse(t.sign_documents); } catch { /* keep default */ } }
    this.draft.set({
      name: t?.name ?? '', designation: t?.designation ?? '', board_role: t?.board_role ?? 'TRUSTEE', employee_id: t?.employee_id ?? '', email: t?.email ?? '',
      phone: t?.phone ?? '', signature: t?.signature ?? null, sign_order: t?.sign_order ?? this.trustees().length + 1, is_signatory: t ? !!t.is_signatory : true,
      sign_documents: docs, valid_from: t?.valid_from ?? '', valid_to: t?.valid_to ?? '', is_active: t ? !!t.is_active : true,
    });
  }
  pickEmployee(d: TrusteeDraft) {
    const e = this.employees().find(x => x.id === d.employee_id);
    if (e) { d.name ||= `${e.firstName} ${e.lastName}`.trim(); d.email ||= e.email ?? ''; d.designation ||= e.designationName ?? ''; }
  }
  toggleDoc(d: TrusteeDraft, key: string) { d.sign_documents = d.sign_documents.includes(key) ? d.sign_documents.filter(k => k !== key) : [...d.sign_documents, key]; }
  pickSignature(ev: Event, d: TrusteeDraft) {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    if (!['image/png', 'image/jpeg'].includes(f.type) || f.size > 200_000) { this.dialogError.set('Signature must be a PNG or JPEG under 200 KB.'); return; }
    const reader = new FileReader();
    reader.onload = () => { d.signature = String(reader.result); this.sigChanged = true; this.draft.set({ ...d }); };
    reader.readAsDataURL(f);
  }

  save() {
    const d = this.draft();
    if (!d) return;
    if (!d.name.trim()) { this.dialogError.set('Name is required.'); return; }
    const body: Record<string, unknown> = { ...d, employee_id: d.employee_id || null, email: d.email || null, valid_from: d.valid_from || null, valid_to: d.valid_to || null };
    if (this.editingId && !this.sigChanged && d.signature) delete body['signature'];
    this.busy.set(true);
    this.api.saveTrustee(body, this.editingId ?? undefined, this.fund).subscribe({
      next: t => { this.busy.set(false); this.draft.set(null); this.flash.set(`Saved trustee ${t.name}.`); this.load(); },
      error: e => { this.busy.set(false); this.dialogError.set(apiError(e)); },
    });
  }
  remove(t: Trustee) {
    if (!confirm(`Remove ${t.name} from the trustee board?`)) return;
    this.api.deleteTrustee(t.id, this.fund).subscribe({
      next: r => { this.flash.set(r.deactivated ? (r.reason ?? 'Deactivated.') : 'Trustee removed.'); this.load(); },
      error: e => this.error.set(apiError(e)),
    });
  }
}
