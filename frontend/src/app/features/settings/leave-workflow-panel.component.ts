import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import {
  Employee,
  HrService,
  LeaveApproverType,
  LeaveWorkflowSettings,
  LeaveWorkflowStep
} from '../../core/services/hr.service';
import { SettingsHubService, UserItem } from '../../core/services/settings-hub.service';

const APPROVER_TYPES: { value: LeaveApproverType; label: string; hint: string }[] = [
  { value: 'LINE_MANAGER', label: "Applicant's Line Manager", hint: 'Manager set on the employee profile' },
  { value: 'EMPLOYEE', label: 'Specific Employee', hint: 'Employee must have a linked login' },
  { value: 'USER', label: 'Specific User', hint: 'Any login user' },
  { value: 'ROLE', label: 'Any User With Role', hint: 'e.g. all admins' }
];

@Component({
  selector: 'app-leave-workflow-panel',
  imports: [FormsModule],
  templateUrl: './leave-workflow-panel.component.html',
  styleUrls: ['./settings-panel.scss'],
  styles: [`
    .lw-h2 { margin: 0 0 4px; font-size: 1rem; font-weight: 700; color: #0f172a; display: flex; gap: 8px; align-items: center; }
    .lw-check { display: flex; gap: 10px; align-items: flex-start; margin-top: 10px; font-size: .9rem; color: #334155; cursor: pointer; }
    .lw-check input { margin-top: 3px; }
    .lw-steps { list-style: none; padding: 0; margin: 14px 0; display: flex; flex-direction: column; gap: 10px; }
    .lw-step { display: flex; gap: 12px; align-items: flex-start; padding: 12px; border: 1px solid #e2e8f0; border-radius: 10px; background: #f8fafc; }
    .lw-num { width: 28px; height: 28px; flex: none; border-radius: 50%; background: #2563eb; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 700; margin-top: 22px; }
    .lw-fields { flex: 1; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
    .lw-step .row-actions { margin-top: 22px; }
    .lw-hint { color: #475569; font-size: .78rem; }
    .lw-row { display: flex; gap: 8px; }
    .lw-row select { flex: 1; }
    .lw-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .lw-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: #e0e7ff; color: #1e3a8a; font-size: .8rem; }
    .lw-chip button { border: 0; background: transparent; color: inherit; cursor: pointer; padding: 0; }
    .icon-btn.danger:hover:not(:disabled) { color: #dc2626; border-color: #fca5a5; }
  `]
})
export class LeaveWorkflowPanelComponent implements OnInit {
  private http = inject(HttpClient);
  private hr = inject(HrService);
  private hub = inject(SettingsHubService);

  /** Which workflow this panel edits. All share the same settings shape. */
  kind = input<'leave' | 'loan' | 'voucher'>('leave');
  readonly noun = computed(() => this.kind());
  readonly title = computed(() => (this.kind() === 'loan' ? 'Loan Approval Workflow' : this.kind() === 'voucher' ? 'Voucher Approval Workflow' : 'Leave Approval Workflow'));
  private readonly url = computed(() => `/settings/${this.kind()}-workflow`);

  readonly approverTypes = APPROVER_TYPES;
  readonly roles = ['TENANT_ADMIN', 'TENANT_USER'];

  isLoading = signal(true);
  isSaving = signal(false);
  bannerError = signal<string | null>(null);
  bannerSuccess = signal<string | null>(null);

  employees = signal<Employee[]>([]);
  users = signal<UserItem[]>([]);

  enabled = signal(true);
  steps = signal<LeaveWorkflowStep[]>([]);
  notifyApplicant = signal(true);
  notifyApproversOnFinal = signal(true);
  notifyEmployeeIds = signal<string[]>([]);
  notifyEmailsText = signal('');
  addNotifyEmployeeId = signal('');

  notifyEmployees = computed(() => {
    const ids = new Set(this.notifyEmployeeIds());
    return this.employees().filter(e => ids.has(e.id));
  });

  ngOnInit() {
    forkJoin({
      settings: this.http.get<{ success: boolean; data: LeaveWorkflowSettings }>(this.url()).pipe(map(r => r.data)),
      employees: this.hr.getEmployees().pipe(catchError(() => of([] as Employee[]))),
      users: this.hub.getUsers().pipe(map(r => r.users || []), catchError(() => of([] as UserItem[])))
    }).subscribe({
      next: ({ settings, employees, users }) => {
        this.employees.set(employees);
        this.users.set(users);
        this.apply(settings);
        this.isLoading.set(false);
      },
      error: err => {
        this.isLoading.set(false);
        this.bannerError.set(err.error?.error || `Failed to load ${this.noun()} workflow.`);
      }
    });
  }

  private apply(s: LeaveWorkflowSettings) {
    this.enabled.set(s.enabled);
    this.steps.set(s.steps.map(x => ({ ...x })));
    this.notifyApplicant.set(s.notifyApplicant);
    this.notifyApproversOnFinal.set(s.notifyApproversOnFinal);
    this.notifyEmployeeIds.set([...s.notifyEmployeeIds]);
    this.notifyEmailsText.set(s.notifyEmails.join(', '));
  }

  addStep() {
    const n = this.steps().length + 1;
    this.steps.update(list => [...list, { label: `Level ${n}`, approverType: 'ROLE', role: 'TENANT_ADMIN' }]);
  }

  removeStep(i: number) {
    this.steps.update(list => list.filter((_, idx) => idx !== i));
  }

  moveStep(i: number, dir: -1 | 1) {
    this.steps.update(list => {
      const j = i + dir;
      if (j < 0 || j >= list.length) return list;
      const copy = [...list];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  patchStep(i: number, patch: Partial<LeaveWorkflowStep>) {
    this.steps.update(list => list.map((s, idx) => {
      if (idx !== i) return s;
      const next = { ...s, ...patch };
      if (patch.approverType) {
        next.approverId = null;
        next.role = patch.approverType === 'ROLE' ? 'TENANT_ADMIN' : null;
      }
      return next;
    }));
  }

  addNotifyEmployee() {
    const id = this.addNotifyEmployeeId();
    if (id && !this.notifyEmployeeIds().includes(id)) this.notifyEmployeeIds.update(l => [...l, id]);
    this.addNotifyEmployeeId.set('');
  }

  removeNotifyEmployee(id: string) {
    this.notifyEmployeeIds.update(l => l.filter(x => x !== id));
  }

  empLabel(e: Employee) {
    return `${e.firstName} ${e.lastName}${e.designationName ? ' (' + e.designationName + ')' : ''}${e.email ? '' : ' - no email'}`;
  }

  approverHint(t: LeaveApproverType) {
    return APPROVER_TYPES.find(a => a.value === t)?.hint ?? '';
  }

  resetDefaults() {
    const loan = this.kind() === 'loan';
    if (this.kind() === 'voucher') {
      this.apply({
        enabled: true,
        steps: [
          { label: 'Accounts Manager', approverType: 'LINE_MANAGER' },
          { label: 'Finance Head', approverType: 'ROLE', role: 'TENANT_ADMIN' }
        ],
        notifyApplicant: true,
        notifyApproversOnFinal: true,
        notifyEmployeeIds: [],
        notifyEmails: []
      });
      return;
    }
    this.apply({
      enabled: true,
      steps: [
        { label: 'Line Manager', approverType: 'LINE_MANAGER' },
        { label: 'HR', approverType: 'ROLE', role: 'TENANT_ADMIN' },
        ...(loan ? [{ label: 'Finance', approverType: 'ROLE' as LeaveApproverType, role: 'TENANT_ADMIN' }] : [])
      ],
      notifyApplicant: true,
      notifyApproversOnFinal: true,
      notifyEmployeeIds: [],
      notifyEmails: []
    });
  }

  save() {
    this.bannerError.set(null);
    this.bannerSuccess.set(null);
    const payload: LeaveWorkflowSettings = {
      enabled: this.enabled(),
      steps: this.steps(),
      notifyApplicant: this.notifyApplicant(),
      notifyApproversOnFinal: this.notifyApproversOnFinal(),
      notifyEmployeeIds: this.notifyEmployeeIds(),
      notifyEmails: this.notifyEmailsText().split(/[,;\s]+/).map(s => s.trim()).filter(Boolean)
    };
    this.isSaving.set(true);
    this.http.put<{ success: boolean; data: LeaveWorkflowSettings }>(this.url(), payload).subscribe({
      next: res => {
        this.isSaving.set(false);
        this.apply(res.data);
        this.bannerSuccess.set(`${this.title()} saved.`);
      },
      error: err => {
        this.isSaving.set(false);
        this.bannerError.set(err.error?.error || `Failed to save ${this.noun()} workflow.`);
      }
    });
  }
}
