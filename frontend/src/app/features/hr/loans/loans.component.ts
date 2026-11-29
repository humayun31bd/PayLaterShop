import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HrService, LoanRecord, Employee } from '../../../core/services/hr.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';

@Component({
  selector: 'app-loans',
  standalone: true,
  imports: [HelpLinkComponent, CommonModule, FormsModule, ReactiveFormsModule],
  templateUrl: './loans.component.html',
  styleUrls: ['./loans.component.scss']
})
export class LoansComponent implements OnInit {
  private hrService = inject(HrService);
  private fb = inject(FormBuilder);
  tenantSettings = inject(TenantSettingsService);

  records = signal<LoanRecord[]>([]);
  employees = signal<Employee[]>([]);
  isLoading = signal(true);
  isSaving = signal(false);

  selectedEmployeeId = signal<string>('ALL');
  statusFilter = signal<string>('ALL');
  searchQuery = signal<string>('');

  showRequestDialog = signal(false);
  showStatusDialog = signal(false);
  selectedRecord = signal<LoanRecord | null>(null);

  loanForm: FormGroup = this.fb.group({
    employeeId: ['', Validators.required],
    amount: [1000, [Validators.required, Validators.min(1)]],
    monthlyInstallment: [250, [Validators.required, Validators.min(1)]],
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
  totalDisbursed = computed(() => {
    return this.records()
      .filter(r => ['APPROVED', 'ACTIVE', 'COMPLETED'].includes(r.status))
      .reduce((acc, r) => acc + (parseFloat(String(r.amount)) || 0), 0);
  });

  totalOutstanding = computed(() => {
    return this.records()
      .filter(r => ['APPROVED', 'ACTIVE'].includes(r.status))
      .reduce((acc, r) => acc + (parseFloat(String(r.remainingAmount)) || 0), 0);
  });

  activeLoansCount = computed(() => {
    return this.records().filter(r => ['APPROVED', 'ACTIVE'].includes(r.status)).length;
  });

  pendingCount = computed(() => {
    return this.records().filter(r => r.status === 'PENDING').length;
  });

  ngOnInit() {
    this.loadEmployees();
    this.loadLoans();
  }

  loadEmployees() {
    this.hrService.getEmployees().subscribe({
      next: (data) => this.employees.set(data || [])
    });
  }

  loadLoans() {
    this.isLoading.set(true);
    const empId = this.selectedEmployeeId() === 'ALL' ? undefined : this.selectedEmployeeId();
    this.hrService.getLoans(empId).subscribe({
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
    this.loadLoans();
  }

  openRequestDialog() {
    const firstEmp = this.employees().length > 0 ? this.employees()[0].id : '';

    this.loanForm.reset({
      employeeId: this.selectedEmployeeId() !== 'ALL' ? this.selectedEmployeeId() : firstEmp,
      amount: 2000,
      monthlyInstallment: 500,
      reason: ''
    });
    this.showRequestDialog.set(true);
  }

  submitLoanRequest() {
    if (this.loanForm.invalid) {
      this.loanForm.markAllAsTouched();
      return;
    }

    const val = this.loanForm.value;
    const amount = parseFloat(val.amount);
    const monthlyInstallment = parseFloat(val.monthlyInstallment);

    if (monthlyInstallment > amount) {
      alert('Monthly installment cannot exceed total loan amount.');
      return;
    }

    this.isSaving.set(true);
    this.hrService.requestLoan({
      employeeId: val.employeeId,
      amount: amount,
      monthlyInstallment: monthlyInstallment,
      reason: val.reason
    }).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showRequestDialog.set(false);
        this.loadLoans();
      },
      error: (err) => {
        this.isSaving.set(false);
        alert('Failed to submit loan request: ' + (err.error?.error || err.message));
      }
    });
  }

  openStatusDialog(rec: LoanRecord) {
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
    this.hrService.updateLoanStatus(rec.id, { status: newStatus }).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showStatusDialog.set(false);
        this.loadLoans();
      },
      error: (err) => {
        this.isSaving.set(false);
        alert('Failed to update loan status: ' + (err.error?.error || err.message));
      }
    });
  }

  getRepaymentProgress(rec: LoanRecord): number {
    const total = parseFloat(String(rec.amount)) || 0;
    const remaining = parseFloat(String(rec.remainingAmount)) || 0;
    if (total <= 0) return 0;
    const repaid = Math.max(0, total - remaining);
    const pct = Math.round((repaid / total) * 100);
    return Math.min(100, Math.max(0, pct));
  }

  getEmployeeName(empId: string, rec?: LoanRecord): string {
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
