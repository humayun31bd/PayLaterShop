import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HrService, OvertimeRecord, Employee } from '../../../core/services/hr.service';

@Component({
  selector: 'app-overtime',
  standalone: true,
  imports: [HelpLinkComponent, CommonModule, FormsModule, ReactiveFormsModule],
  templateUrl: './overtime.component.html',
  styleUrls: ['./overtime.component.scss']
})
export class OvertimeComponent implements OnInit {
  private hrService = inject(HrService);
  private fb = inject(FormBuilder);

  records = signal<OvertimeRecord[]>([]);
  employees = signal<Employee[]>([]);
  isLoading = signal(true);
  isSaving = signal(false);

  selectedEmployeeId = signal<string>('ALL');
  statusFilter = signal<string>('ALL');
  searchQuery = signal<string>('');

  showLogDialog = signal(false);
  showStatusDialog = signal(false);
  selectedRecord = signal<OvertimeRecord | null>(null);

  logForm: FormGroup = this.fb.group({
    employeeId: ['', Validators.required],
    date: [new Date().toISOString().substring(0, 10), Validators.required],
    hours: [1.5, [Validators.required, Validators.min(0.5), Validators.max(12)]],
    reason: ['', Validators.required]
  });

  statusForm: FormGroup = this.fb.group({
    status: ['PENDING', Validators.required]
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
        const reason = (r.reason || '').toLowerCase();
        return name.includes(q) || reason.includes(q);
      });
    }
    return list;
  });

  // KPI Metrics
  totalHours = computed(() => {
    return this.records().reduce((acc, r) => acc + (parseFloat(String(r.hours)) || 0), 0);
  });

  approvedHours = computed(() => {
    return this.records()
      .filter(r => r.status === 'APPROVED')
      .reduce((acc, r) => acc + (parseFloat(String(r.hours)) || 0), 0);
  });

  pendingCount = computed(() => {
    return this.records().filter(r => r.status === 'PENDING').length;
  });

  rejectedCount = computed(() => {
    return this.records().filter(r => r.status === 'REJECTED').length;
  });

  ngOnInit() {
    this.loadEmployees();
    this.loadOvertime();
  }

  loadEmployees() {
    this.hrService.getEmployees().subscribe({
      next: (data) => this.employees.set(data || [])
    });
  }

  loadOvertime() {
    this.isLoading.set(true);
    const empId = this.selectedEmployeeId() === 'ALL' ? undefined : this.selectedEmployeeId();
    this.hrService.getOvertime(empId).subscribe({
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
    this.loadOvertime();
  }

  openLogDialog() {
    const today = new Date().toISOString().substring(0, 10);
    const firstEmp = this.employees().length > 0 ? this.employees()[0].id : '';

    this.logForm.reset({
      employeeId: this.selectedEmployeeId() !== 'ALL' ? this.selectedEmployeeId() : firstEmp,
      date: today,
      hours: 1.5,
      reason: ''
    });
    this.showLogDialog.set(true);
  }

  submitOvertime() {
    if (this.logForm.invalid) {
      this.logForm.markAllAsTouched();
      return;
    }

    const val = this.logForm.value;
    this.isSaving.set(true);
    this.hrService.createOvertime({
      employeeId: val.employeeId,
      date: val.date,
      hours: parseFloat(val.hours),
      reason: val.reason
    }).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showLogDialog.set(false);
        this.loadOvertime();
      },
      error: (err) => {
        this.isSaving.set(false);
        alert('Failed to log overtime: ' + (err.error?.error || err.message));
      }
    });
  }

  openStatusDialog(rec: OvertimeRecord) {
    this.selectedRecord.set(rec);
    this.statusForm.reset({
      status: rec.status
    });
    this.showStatusDialog.set(true);
  }

  submitStatusUpdate() {
    const rec = this.selectedRecord();
    if (!rec) return;

    const newStatus = this.statusForm.value.status;
    this.isSaving.set(true);
    this.hrService.updateOvertime(rec.id, { status: newStatus }).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showStatusDialog.set(false);
        this.loadOvertime();
      },
      error: (err) => {
        this.isSaving.set(false);
        alert('Failed to update overtime status: ' + (err.error?.error || err.message));
      }
    });
  }

  getEmployeeName(empId: string, rec?: OvertimeRecord): string {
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
