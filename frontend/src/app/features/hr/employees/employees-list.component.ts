import { HelpLinkComponent } from '../../../shared/help-link.component';
import { Component, OnInit, inject, signal, computed, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { HrService, Employee } from '../../../core/services/hr.service';
import { TenantSettingsService } from '../../../core/services/tenant-settings.service';
import {
  HR_DEPARTMENTS,
  HR_DESIGNATIONS,
  HR_SHIFTS
} from '../../../core/constants/hr-constants';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

type SortField = 'name' | 'email' | 'salary' | 'status' | 'joiningDate';
type SortDir = 'asc' | 'desc';

@Component({
  selector: 'app-employees-list',
  standalone: true,
  imports: [HelpLinkComponent, CommonModule, FormsModule, RouterModule],
  templateUrl: './employees-list.component.html',
  styleUrls: ['./employees-list.component.scss']
})
export class EmployeesListComponent implements OnInit {
  private hrService = inject(HrService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  tenantSettings = inject(TenantSettingsService);

  @ViewChild('csvInput') csvInputRef!: ElementRef<HTMLInputElement>;

  employees = signal<Employee[]>([]);
  isLoading = signal(true);

  // ── Filters ───────────────────────────────────────────────────────
  searchQuery = signal('');
  statusFilter = signal('ALL');
  paymentFilter = signal('ALL');
  departmentFilter = signal('ALL');
  designationFilter = signal('ALL');
  shiftFilter = signal('ALL');
  isGridView = signal(false);

  // ── Sort ──────────────────────────────────────────────────────────
  sortField = signal<SortField>('name');
  sortDir = signal<SortDir>('asc');

  // ── Manage Depts / Desigs modal ──────────────────────────────────
  showManageDepts = signal(false);
  showManageDesigs = signal(false);
  manageDepts = signal<string[]>([...HR_DEPARTMENTS]);
  manageDesigs = signal<string[]>([...HR_DESIGNATIONS]);
  manageQuery = signal('');
  newItemName = signal('');

  // ── CSV Import ────────────────────────────────────────────────────
  isImporting = signal(false);
  importResult = signal<string | null>(null);

  // ── Unique filter options ─────────────────────────────────────────
  departments = computed(() => {
    const set = new Set<string>();
    for (const emp of this.employees()) {
      if (emp.departmentName) set.add(emp.departmentName);
    }
    return Array.from(set).sort();
  });

  designations = computed(() => {
    const set = new Set<string>();
    for (const emp of this.employees()) {
      if (emp.designationName) set.add(emp.designationName);
    }
    return Array.from(set).sort();
  });

  shifts = computed(() => {
    const set = new Set<string>();
    for (const emp of this.employees()) {
      if (emp.workingHours) set.add(emp.workingHours);
      if (emp.shiftInfo) set.add(emp.shiftInfo);
    }
    return Array.from(set).sort();
  });

  // ── Filtered + Sorted employees ───────────────────────────────────
  filteredEmployees = computed(() => {
    let list = this.employees();
    const query = this.searchQuery().toLowerCase().trim();

    if (query) {
      list = list.filter(e =>
        `${e.firstName} ${e.lastName}`.toLowerCase().includes(query) ||
        (e.email && e.email.toLowerCase().includes(query)) ||
        (e.phone && e.phone.toLowerCase().includes(query)) ||
        (e.nationalId && e.nationalId.toLowerCase().includes(query)) ||
        (e.departmentName && e.departmentName.toLowerCase().includes(query)) ||
        (e.designationName && e.designationName.toLowerCase().includes(query))
      );
    }

    if (this.statusFilter() !== 'ALL') {
      list = list.filter(e => e.status === this.statusFilter());
    }
    if (this.paymentFilter() !== 'ALL') {
      list = list.filter(e => e.paymentMethod === this.paymentFilter());
    }
    if (this.departmentFilter() !== 'ALL') {
      list = list.filter(e => e.departmentName === this.departmentFilter());
    }
    if (this.designationFilter() !== 'ALL') {
      list = list.filter(e => e.designationName === this.designationFilter());
    }
    if (this.shiftFilter() !== 'ALL') {
      list = list.filter(e =>
        e.workingHours === this.shiftFilter() || e.shiftInfo === this.shiftFilter()
      );
    }

    // ── Sort ──
    const field = this.sortField();
    const dir = this.sortDir();
    list = [...list].sort((a, b) => {
      let cmp = 0;
      switch (field) {
        case 'name':
          cmp = `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
          break;
        case 'email':
          cmp = (a.email ?? '').localeCompare(b.email ?? '');
          break;
        case 'salary':
          cmp = Number(a.basicSalary ?? 0) - Number(b.basicSalary ?? 0);
          break;
        case 'status':
          cmp = a.status.localeCompare(b.status);
          break;
        case 'joiningDate':
          cmp = (String(a.joiningDate ?? '')).localeCompare(String(b.joiningDate ?? ''));
          break;
      }
      return dir === 'asc' ? cmp : -cmp;
    });

    return list;
  });

  // ── Pagination ────────────────────────────────────────────────────
  pageSize = signal<number>(10);
  currentPage = signal<number>(1);
  readonly pageSizeOptions: number[] = [5, 10, 25, 50, 100];

  totalItems = computed(() => this.filteredEmployees().length);

  totalPages = computed(() => Math.max(1, Math.ceil(this.totalItems() / this.pageSize())));

  paginatedEmployees = computed(() => {
    const list = this.filteredEmployees();
    const size = this.pageSize();
    const maxPage = Math.max(1, Math.ceil(list.length / size));
    const page = Math.min(Math.max(1, this.currentPage()), maxPage);
    const start = (page - 1) * size;
    return list.slice(start, start + size);
  });

  showingStart = computed(() => {
    if (this.totalItems() === 0) return 0;
    const page = Math.min(Math.max(1, this.currentPage()), this.totalPages());
    return (page - 1) * this.pageSize() + 1;
  });

  showingEnd = computed(() => {
    const page = Math.min(Math.max(1, this.currentPage()), this.totalPages());
    return Math.min(page * this.pageSize(), this.totalItems());
  });

  pageNumbers = computed<(number | string)[]>(() => {
    const total = this.totalPages();
    const current = Math.min(Math.max(1, this.currentPage()), total);
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    if (current <= 4) return [1, 2, 3, 4, 5, '...', total];
    if (current >= total - 3) return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
    return [1, '...', current - 1, current, current + 1, '...', total];
  });

  // ── Filter & Sort Handlers ────────────────────────────────────────
  onSearchChange(query: string) { this.searchQuery.set(query); this.currentPage.set(1); }
  onDepartmentChange(dept: string) { this.departmentFilter.set(dept); this.currentPage.set(1); }
  onStatusChange(status: string) { this.statusFilter.set(status); this.currentPage.set(1); }
  onPaymentChange(pay: string) { this.paymentFilter.set(pay); this.currentPage.set(1); }
  onDesignationChange(desig: string) { this.designationFilter.set(desig); this.currentPage.set(1); }
  onShiftChange(shift: string) { this.shiftFilter.set(shift); this.currentPage.set(1); }
  onPageSizeChange(size: number | string) { this.pageSize.set(Number(size)); this.currentPage.set(1); }

  // ── Sort Handler ──────────────────────────────────────────────────
  sortBy(field: SortField) {
    if (this.sortField() === field) {
      this.sortDir.update(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortField.set(field);
      this.sortDir.set('asc');
    }
    this.currentPage.set(1);
  }

  sortIcon(field: SortField): string {
    if (this.sortField() !== field) return 'pi pi-sort-alt sort-inactive';
    return this.sortDir() === 'asc' ? 'pi pi-sort-amount-up-alt' : 'pi pi-sort-amount-down';
  }

  // ── Pagination Navigation ─────────────────────────────────────────
  goToPage(page: number | string) {
    if (typeof page === 'number') {
      this.currentPage.set(Math.min(Math.max(1, page), this.totalPages()));
    }
  }
  nextPage() { if (this.currentPage() < this.totalPages()) this.currentPage.update(p => p + 1); }
  prevPage() { if (this.currentPage() > 1) this.currentPage.update(p => p - 1); }
  firstPage() { this.currentPage.set(1); }
  lastPage() { this.currentPage.set(this.totalPages()); }

  // ── Lifecycle ─────────────────────────────────────────────────────
  ngOnInit() {
    this.loadEmployees();
    this.route.queryParams.subscribe(params => {
      if (params['action'] === 'new') this.router.navigate(['/hr/employees/new']);
    });
  }

  loadEmployees() {
    this.isLoading.set(true);
    this.hrService.getEmployees().subscribe({
      next: (data) => { this.employees.set(Array.isArray(data) ? data : []); this.isLoading.set(false); },
      error: () => { this.isLoading.set(false); }
    });
  }

  openDetail(emp: Employee) { this.router.navigate(['/hr/employees', emp.id]); }
  openEditPage(emp: Employee) { this.router.navigate(['/hr/employees', emp.id, 'edit']); }

  deleteEmployee(emp: Employee) {
    if (!confirm(`Are you sure you want to remove ${emp.firstName} ${emp.lastName}?`)) return;
    this.hrService.deleteEmployee(emp.id).subscribe({
      next: () => this.loadEmployees(),
      error: (err) => alert('Failed to delete employee: ' + (err.error?.error || err.message))
    });
  }

  // ── CSV Import ────────────────────────────────────────────────────
  triggerCsvImport() {
    this.csvInputRef?.nativeElement.click();
  }

  onCsvFileSelected(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;

    this.isImporting.set(true);
    this.importResult.set(null);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = reader.result as string;
        const rows = text.split(/\r?\n/).filter(r => r.trim().length > 0);
        if (rows.length < 2) {
          this.importResult.set('❌ CSV must have a header row and at least one data row.');
          this.isImporting.set(false);
          return;
        }

        const header = rows[0].split(',').map(h => h.trim().toLowerCase().replace(/^"|"$/g, ''));
        const firstNameIdx = header.indexOf('first_name');
        const lastNameIdx = header.indexOf('last_name');

        if (firstNameIdx === -1 || lastNameIdx === -1) {
          this.importResult.set('❌ CSV must have "first_name" and "last_name" columns.');
          this.isImporting.set(false);
          return;
        }

        const emailIdx = header.indexOf('email');
        const phoneIdx = header.indexOf('phone');
        const nationalIdIdx = header.indexOf('national_id');
        const salaryIdx = header.indexOf('basic_salary');
        const paymentIdx = header.indexOf('payment_method');
        const deptIdx = header.indexOf('department_name');
        const desigIdx = header.indexOf('designation_name');
        const statusIdx = header.indexOf('status');

        const dataRows = rows.slice(1);
        const requests = dataRows.map(row => {
          const cols = row.split(',').map(c => c.trim().replace(/^"|"$/g, ''));
          const payload: Partial<Employee> = {
            firstName: cols[firstNameIdx] || '',
            lastName: cols[lastNameIdx] || '',
            status: statusIdx !== -1 ? (cols[statusIdx] || 'ACTIVE') : 'ACTIVE',
          };
          if (emailIdx !== -1 && cols[emailIdx]) payload.email = cols[emailIdx];
          if (phoneIdx !== -1 && cols[phoneIdx]) payload.phone = cols[phoneIdx];
          if (nationalIdIdx !== -1 && cols[nationalIdIdx]) payload.nationalId = cols[nationalIdIdx];
          if (salaryIdx !== -1 && cols[salaryIdx]) payload.basicSalary = Number(cols[salaryIdx]);
          if (paymentIdx !== -1 && cols[paymentIdx]) payload.paymentMethod = cols[paymentIdx].toUpperCase();
          if (deptIdx !== -1 && cols[deptIdx]) payload.departmentName = cols[deptIdx];
          if (desigIdx !== -1 && cols[desigIdx]) payload.designationName = cols[desigIdx];
          return this.hrService.createEmployee(payload).pipe(catchError(() => of(null)));
        });

        forkJoin(requests).subscribe(results => {
          const success = results.filter(r => r !== null).length;
          const failed = results.length - success;
          this.isImporting.set(false);
          this.importResult.set(
            failed === 0
              ? `✅ Imported ${success} employee(s) successfully.`
              : `⚠️ Imported ${success}, failed ${failed}.`
          );
          this.loadEmployees();
          // Reset input so same file can be re-selected
          (event.target as HTMLInputElement).value = '';
        });
      } catch (err) {
        this.isImporting.set(false);
        this.importResult.set('❌ Failed to parse CSV: ' + (err instanceof Error ? err.message : String(err)));
      }
    };
    reader.readAsText(file);
  }

  dismissImportResult() { this.importResult.set(null); }

  // ── Manage Departments ────────────────────────────────────────────
  openManageDepts() {
    this.manageDepts.set([...HR_DEPARTMENTS]);
    this.manageQuery.set('');
    this.newItemName.set('');
    this.showManageDepts.set(true);
  }

  addDept() {
    const name = this.newItemName().trim();
    if (!name) return;
    if (!this.manageDepts().includes(name)) {
      this.manageDepts.update(list => [name, ...list]);
      HR_DEPARTMENTS.unshift(name);
    }
    this.newItemName.set('');
  }

  removeDept(name: string) {
    this.manageDepts.update(list => list.filter(d => d !== name));
    const idx = HR_DEPARTMENTS.indexOf(name);
    if (idx !== -1) HR_DEPARTMENTS.splice(idx, 1);
  }

  // ── Manage Designations ───────────────────────────────────────────
  openManageDesigs() {
    this.manageDesigs.set([...HR_DESIGNATIONS]);
    this.manageQuery.set('');
    this.newItemName.set('');
    this.showManageDesigs.set(true);
  }

  addDesig() {
    const name = this.newItemName().trim();
    if (!name) return;
    if (!this.manageDesigs().includes(name)) {
      this.manageDesigs.update(list => [name, ...list]);
      HR_DESIGNATIONS.unshift(name);
    }
    this.newItemName.set('');
  }

  removeDesig(name: string) {
    this.manageDesigs.update(list => list.filter(d => d !== name));
    const idx = HR_DESIGNATIONS.indexOf(name);
    if (idx !== -1) HR_DESIGNATIONS.splice(idx, 1);
  }

  filteredManageItems(items: string[]): string[] {
    const q = this.manageQuery().toLowerCase();
    return q ? items.filter(i => i.toLowerCase().includes(q)) : items;
  }

  closeManageModals() {
    this.showManageDepts.set(false);
    this.showManageDesigs.set(false);
    this.newItemName.set('');
    this.manageQuery.set('');
  }

  // ── Utility ───────────────────────────────────────────────────────
  avatarBg(emp: Employee): string {
    const colors = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];
    const code = (emp.firstName?.charCodeAt(0) ?? 65) + (emp.lastName?.charCodeAt(0) ?? 65);
    return colors[code % colors.length];
  }
}
