import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HrService, LeaveRecord, Employee, LeaveWorkflowState } from '../../../core/services/hr.service';

@Component({
  selector: 'app-leave',
  standalone: true,
  imports: [HelpLinkComponent, CommonModule, FormsModule, ReactiveFormsModule],
  templateUrl: './leave.component.html',
  styleUrls: ['./leave.component.scss']
})
export class LeaveComponent implements OnInit {
  private hrService = inject(HrService);
  private fb = inject(FormBuilder);

  records = signal<LeaveRecord[]>([]);
  employees = signal<Employee[]>([]);
  isLoading = signal(true);
  isSaving = signal(false);

  selectedEmployeeId = signal<string>('ALL');
  statusFilter = signal<string>('ALL');
  searchQuery = signal<string>('');

  showRequestDialog = signal(false);
  showStatusDialog = signal(false);
  selectedLeave = signal<LeaveRecord | null>(null);
  workflow = signal<LeaveWorkflowState | null>(null);
  workflowLoading = signal(false);
  decisionError = signal<string | null>(null);
  decisionComment = signal('');

  leaveTypes = ['Annual', 'Casual', 'Sick', 'Unpaid', 'Maternity', 'Paternity', 'Hajj/Umrah', 'Emergency', 'Marriage', 'Educational'];

  requestForm: FormGroup = this.fb.group({
    employeeId: ['', Validators.required],
    leaveType: ['Annual', Validators.required],
    startDate: [new Date().toISOString().substring(0, 10), Validators.required],
    endDate: [new Date(Date.now() + 86400000).toISOString().substring(0, 10), Validators.required],
    reason: ['']
  });

  employeeMap = computed(() => {
    const map = new Map<string, Employee>();
    for (const emp of this.employees()) {
      map.set(emp.id, emp);
    }
    return map;
  });

  filteredRecords = computed(() => {
    let list = this.records();
    const empId = this.selectedEmployeeId();
    const st = this.statusFilter();
    const q = this.searchQuery().toLowerCase().trim();

    if (empId !== 'ALL') {
      list = list.filter(r => r.employeeId === empId);
    }
    if (st !== 'ALL') {
      list = list.filter(r => r.status === st);
    }
    if (q) {
      list = list.filter(r => {
        const name = `${r.firstName || ''} ${r.lastName || ''}`.toLowerCase();
        const type = (r.leaveType || '').toLowerCase();
        const reason = (r.reason || '').toLowerCase();
        return name.includes(q) || type.includes(q) || reason.includes(q);
      });
    }
    return list;
  });

  // KPI Metrics
  totalCount = computed(() => this.records().length);
  approvedCount = computed(() => this.records().filter(r => r.status === 'APPROVED').length);
  pendingCount = computed(() => this.records().filter(r => r.status === 'PENDING' || r.status === 'MANAGER_APPROVED').length);
  rejectedCount = computed(() => this.records().filter(r => r.status === 'REJECTED').length);

  ngOnInit() {
    this.loadEmployees();
    this.loadLeaves();
  }

  loadEmployees() {
    this.hrService.getEmployees().subscribe({
      next: (data) => this.employees.set(data || [])
    });
  }

  loadLeaves() {
    this.isLoading.set(true);
    const empId = this.selectedEmployeeId() === 'ALL' ? undefined : this.selectedEmployeeId();
    this.hrService.getLeaves(empId).subscribe({
      next: (data) => {
        this.records.set(data || []);
        this.isLoading.set(false);
      },
      error: () => {
        this.isLoading.set(false);
      }
    });
  }

  onEmployeeFilterChange(empId: string) {
    this.selectedEmployeeId.set(empId);
    this.loadLeaves();
  }

  openRequestDialog() {
    const today = new Date().toISOString().substring(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().substring(0, 10);
    const firstEmp = this.employees().length > 0 ? this.employees()[0].id : '';

    this.requestForm.reset({
      employeeId: this.selectedEmployeeId() !== 'ALL' ? this.selectedEmployeeId() : firstEmp,
      leaveType: 'Annual',
      startDate: today,
      endDate: tomorrow,
      reason: ''
    });
    this.showRequestDialog.set(true);
  }

  submitLeaveRequest() {
    if (this.requestForm.invalid) {
      this.requestForm.markAllAsTouched();
      return;
    }

    const val = this.requestForm.value;
    const start = new Date(val.startDate);
    const end = new Date(val.endDate);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const durationDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1);

    this.isSaving.set(true);
    this.hrService.createLeaveRequest({
      employeeId: val.employeeId,
      leaveType: val.leaveType,
      startDate: val.startDate,
      endDate: val.endDate,
      durationDays: durationDays,
      reason: val.reason
    }).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showRequestDialog.set(false);
        this.loadLeaves();
      },
      error: (err) => {
        this.isSaving.set(false);
        alert('Failed to submit leave request: ' + (err.error?.error || err.message));
      }
    });
  }

  openStatusDialog(rec: LeaveRecord) {
    this.selectedLeave.set(rec);
    this.workflow.set(null);
    this.decisionError.set(null);
    this.decisionComment.set('');
    this.showStatusDialog.set(true);
    this.workflowLoading.set(true);
    this.hrService.getLeaveWorkflow(rec.id).subscribe({
      next: wf => {
        this.workflow.set(wf);
        this.workflowLoading.set(false);
      },
      error: err => {
        this.workflowLoading.set(false);
        this.decisionError.set(err.error?.error || 'Failed to load approval workflow.');
      }
    });
  }

  decide(action: 'APPROVE' | 'REJECT') {
    const rec = this.selectedLeave();
    if (!rec) return;
    const comment = this.decisionComment().trim();
    if (action === 'REJECT' && !comment) {
      this.decisionError.set('Please enter a reason for rejecting.');
      return;
    }
    this.isSaving.set(true);
    this.decisionError.set(null);
    this.hrService.decideLeave(rec.id, action, comment || undefined).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showStatusDialog.set(false);
        this.loadLeaves();
      },
      error: err => {
        this.isSaving.set(false);
        this.decisionError.set(err.error?.error || 'Failed to save decision.');
      }
    });
  }

  statusLabel(status: string): string {
    switch (status) {
      case 'PENDING': return 'Pending';
      case 'MANAGER_APPROVED': return 'In Approval';
      case 'APPROVED': return 'Approved';
      case 'REJECTED': return 'Rejected';
      default: return status;
    }
  }

  getEmployeeName(empId: string, rec?: LeaveRecord): string {
    if (rec?.firstName) {
      return `${rec.firstName} ${rec.lastName || ''}`.trim();
    }
    const emp = this.employeeMap().get(empId);
    return emp ? `${emp.firstName} ${emp.lastName}` : `ID: ${empId}`;
  }

  getEmployeeDept(empId: string): string {
    const emp = this.employeeMap().get(empId);
    return emp ? (emp.departmentName || 'General') : '—';
  }
}
