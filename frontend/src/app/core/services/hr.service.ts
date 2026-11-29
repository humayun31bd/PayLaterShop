import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { API_ENDPOINTS } from '../constants/api-endpoints';

export interface EmployeeDocument {
  id: string;
  documentType: string;
  title: string;
  fileUrl: string;
  fileName?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
  notes?: string | null;
}

export interface EmployeeEducation {
  degree: string;
  institution: string;
  passingYear: string;
  result: string;
}

export interface EmployeeExperience {
  company: string;
  period: string;
  responsibilities: string;
}

export interface Employee {
  id: string;
  tenantId?: string;
  firstName: string;
  lastName: string;
  fatherName?: string | null;
  motherName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  departmentName?: string | null;
  designationName?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  jobResponsibility?: string | null;
  workingHours?: string | null;
  offDay?: string | null;
  shiftInfo?: string | null;
  yearlyBenefits?: string | null;
  nationalId?: string | null;
  iqamaExpiryDate?: string | Date | null;
  passportNumber?: string | null;
  passportExpiryDate?: string | Date | null;
  gosiNumber?: string | null;
  joiningDate?: string | Date | null;
  basicSalary?: number | string | null;
  payGrade?: string | null;
  payScale?: string | null;
  payScaleId?: string | null;
  userId?: string | null;
  housingAllowance?: number | string | null;
  transportAllowance?: number | string | null;
  otherAllowance?: number | string | null;
  profilePicture?: string | null;
  experiences?: EmployeeExperience[] | string | null;
  skills?: string[] | string | null;
  educations?: EmployeeEducation[] | string | null;
  documents?: EmployeeDocument[] | string | null;
  paymentMethod?: 'BANK' | 'CASH' | string;
  bankName?: string | null; bankBranch?: string | null; bankAccountNo?: string | null; bankRouting?: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'LEFT' | string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AttendanceRecord {
  id?: string;
  tenantId?: string;
  employeeId: string;
  date: string | Date;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'HALF_DAY' | 'LEAVE';
  checkIn?: string | null;
  checkOut?: string | null;
  notes?: string | null;
  createdAt?: string;
}

export interface PayrollRecord {
  id: string;
  tenantId?: string;
  employeeId: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  designationName?: string;
  departmentName?: string;
  nationalId?: string;
  gosiNumber?: string;
  month: number;
  year: number;
  basicSalary: number | string;
  housingAllowance?: number | string;
  transportAllowance?: number | string;
  otherAllowance?: number | string;
  overtimeHours?: number | string;
  overtimePay?: number | string;
  presentDays?: number;
  absentDays?: number;
  lateDays?: number;
  finesPenalties?: number | string;
  loanDeduction?: number | string;
  gosiDeduction?: number | string;
  deductions?: number | string;
  netSalary: number | string;
  paymentDate?: string | Date | null;
  paymentMethod?: string;
  bankName?: string | null; bankBranch?: string | null; bankAccountNo?: string | null; bankRouting?: string | null;
  status: 'DRAFT' | 'APPROVED' | 'PAID' | string;
  createdAt?: string;
  /** Pay-scale policy lines snapshotted when the cycle ran (allowances + deductions with amounts). */
  components?: PayComputedLine[] | null;
  payScaleId?: string | null;
  startDate?: string;
  endDate?: string;
  joiningDate?: string | null;
}

export interface LeaveRecord {
  id: string;
  tenantId?: string;
  employeeId: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  durationDays: string;
  status: 'PENDING' | 'MANAGER_APPROVED' | 'APPROVED' | 'REJECTED' | string;
  reason?: string;
  firstName?: string;
  lastName?: string;
  createdAt?: string;
}

export type LeaveApproverType = 'LINE_MANAGER' | 'EMPLOYEE' | 'USER' | 'ROLE';

export interface LeaveWorkflowStep {
  label: string;
  approverType: LeaveApproverType;
  approverId?: string | null;
  role?: string | null;
}

export interface LeaveWorkflowSettings {
  enabled: boolean;
  steps: LeaveWorkflowStep[];
  notifyApplicant: boolean;
  notifyApproversOnFinal: boolean;
  notifyEmployeeIds: string[];
  notifyEmails: string[];
}

export interface LeaveWorkflowState {
  status: string;
  steps: (LeaveWorkflowStep & { index: number; state: 'APPROVED' | 'REJECTED' | 'CURRENT' | 'WAITING' })[];
  currentStep: { index: number; label: string } | null;
  approvals: { id: string; step_index: number; step_label: string; decision: string; comment: string | null; decided_by: string | null; decided_at: string }[];
  canDecide: boolean;
  isAdminOverride: boolean;
}

export interface OvertimeRecord {
  id: string;
  tenantId?: string;
  employeeId: string;
  date: string;
  hours: string | number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  reason?: string;
  firstName?: string;
  lastName?: string;
  createdAt?: string;
}

export interface PayGrade {
  id: string;
  tenantId?: string;
  gradeCode: string;
  gradeName: string;
  minSalary: number;
  maxSalary: number;
  housingAllowancePercent?: number;
  transportAllowancePercent?: number;
  description?: string | null;
  isActive?: boolean;
  createdAt?: string;
}

export type PayComponentKind = 'ALLOWANCE' | 'DEDUCTION';

export interface PayComponent {
  kind: PayComponentKind;
  code: string;
  name: string;
  calcType: 'FIXED' | 'PERCENT';
  base: 'BASIC' | 'GROSS';
  value: number;
  active: boolean;
}

export interface PayComputedLine extends PayComponent {
  amount: number;
}

export interface PayBreakdown {
  basic: number;
  allowances: PayComputedLine[];
  deductions: PayComputedLine[];
  totalAllowances: number;
  gross: number;
  totalDeductions: number;
  net: number;
}

export type PayComponentOptions = Record<PayComponentKind, { code: string; name: string }[]>;

export interface PayScale {
  id: string;
  tenantId?: string;
  gradeId?: string | null;
  gradeCode: string;
  scaleName: string;
  basicSalary: number;
  housingAllowance: number;
  transportAllowance: number;
  medicalAllowance?: number;
  otherAllowances?: number;
  totalPackage: number;
  incrementRate: number;
  description?: string | null;
  components?: PayComponent[];
  breakdown?: PayBreakdown;
  isActive?: boolean;
  employeeCount?: number;
  createdAt?: string;
}

export interface LoanRecord {
  id: string;
  tenantId?: string;
  employeeId: string;
  amount: number | string;
  monthlyInstallment: number | string;
  remainingAmount: number | string;
  reason?: string | null;
  status: 'PENDING' | 'APPROVED' | 'ACTIVE' | 'COMPLETED' | 'REJECTED' | string;
  firstName?: string;
  lastName?: string;
  createdAt?: string;
}

@Injectable({
  providedIn: 'root'
})
export class HrService {
  private http = inject(HttpClient);
  private baseUrl = API_ENDPOINTS.hr;

  // --- Employees ---
  getEmployees(): Observable<Employee[]> {
    return this.http.get<Employee[] | { error?: string }>(`${this.baseUrl}/employees`).pipe(
      map(data => (Array.isArray(data) ? data : []))
    );
  }

  getEmployeeById(id: string): Observable<Employee> {
    return this.http.get<Employee>(`${this.baseUrl}/employees/${id}`);
  }

  createEmployee(employee: Partial<Employee>): Observable<Employee> {
    return this.http.post<Employee>(`${this.baseUrl}/employees`, employee);
  }

  updateEmployee(id: string, employee: Partial<Employee>): Observable<Employee> {
    return this.http.put<Employee>(`${this.baseUrl}/employees/${id}`, employee);
  }

  deleteEmployee(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`${this.baseUrl}/employees/${id}`);
  }

  // --- Attendance ---
  getAttendance(params?: { startDate?: string; endDate?: string; employeeId?: string }): Observable<{ success: boolean; attendance: AttendanceRecord[] }> {
    let httpParams = new HttpParams();
    if (params?.startDate) httpParams = httpParams.set('startDate', params.startDate);
    if (params?.endDate) httpParams = httpParams.set('endDate', params.endDate);
    if (params?.employeeId) httpParams = httpParams.set('employeeId', params.employeeId);

    return this.http.get<{ success: boolean; attendance: AttendanceRecord[] }>(`${this.baseUrl}/attendance`, {
      params: httpParams
    });
  }

  recordAttendance(record: Partial<AttendanceRecord>): Observable<{ success: boolean; attendance: AttendanceRecord }> {
    return this.http.post<{ success: boolean; attendance: AttendanceRecord }>(`${this.baseUrl}/attendance`, record);
  }

  // --- Leaves ---
  getLeaves(employeeId?: string): Observable<LeaveRecord[]> {
    let httpParams = new HttpParams();
    if (employeeId && employeeId !== 'ALL') {
      httpParams = httpParams.set('employeeId', employeeId);
    }
    return this.http.get<LeaveRecord[]>(`${this.baseUrl}/leaves`, { params: httpParams }).pipe(
      map(data => (Array.isArray(data) ? data : []))
    );
  }

  createLeaveRequest(data: {
    employeeId: string;
    leaveType: string;
    startDate: string;
    endDate: string;
    durationDays?: number;
    reason?: string;
  }): Observable<LeaveRecord> {
    return this.http.post<LeaveRecord>(`${this.baseUrl}/leaves`, data);
  }

  /** Approval progress for one leave request and whether the current user may decide. */
  getLeaveWorkflow(id: string): Observable<LeaveWorkflowState> {
    return this.http
      .get<{ success: boolean; data: LeaveWorkflowState }>(`${this.baseUrl}/leaves/${id}/decision`)
      .pipe(map(r => r.data));
  }

  /** Approve or reject the current approval level of a leave request. */
  decideLeave(id: string, action: 'APPROVE' | 'REJECT', comment?: string): Observable<{ status: string }> {
    return this.http
      .post<{ success: boolean; data: { status: string } }>(`${this.baseUrl}/leaves/${id}/decision`, { action, comment })
      .pipe(map(r => r.data));
  }

  updateLeaveRequest(id: string, data: Partial<LeaveRecord>): Observable<LeaveRecord> {
    return this.http.put<LeaveRecord>(`${this.baseUrl}/leaves/${id}`, data);
  }

  // --- Overtime ---
  getOvertime(employeeId?: string): Observable<OvertimeRecord[]> {
    let httpParams = new HttpParams();
    if (employeeId && employeeId !== 'ALL') {
      httpParams = httpParams.set('employeeId', employeeId);
    }
    return this.http.get<OvertimeRecord[]>(`${this.baseUrl}/overtime`, { params: httpParams }).pipe(
      map(data => (Array.isArray(data) ? data : []))
    );
  }

  createOvertime(data: {
    employeeId: string;
    date: string;
    hours: number | string;
    reason?: string;
  }): Observable<OvertimeRecord> {
    return this.http.post<OvertimeRecord>(`${this.baseUrl}/overtime`, data);
  }

  updateOvertime(id: string, data: { status: string }): Observable<OvertimeRecord> {
    return this.http.put<OvertimeRecord>(`${this.baseUrl}/overtime/${id}`, data);
  }

  // --- Pay Grades & Scales ---
  getPayGrades(): Observable<PayGrade[]> {
    return this.http.get<PayGrade[]>(`${this.baseUrl}/payroll/grades`).pipe(
      map(data => (Array.isArray(data) ? data : []))
    );
  }

  createPayGrade(grade: Partial<PayGrade>): Observable<PayGrade> {
    return this.http.post<PayGrade>(`${this.baseUrl}/payroll/grades`, grade);
  }

  getPayScales(): Observable<PayScale[]> {
    return this.http.get<PayScale[]>(`${this.baseUrl}/payroll/scales`).pipe(
      map(data => (Array.isArray(data) ? data : []))
    );
  }

  createPayScale(scale: Partial<PayScale>): Observable<PayScale> {
    return this.http.post<PayScale>(`${this.baseUrl}/payroll/scales`, scale);
  }

  updatePayGrade(id: string, grade: Partial<PayGrade>): Observable<PayGrade> {
    return this.http.put<PayGrade>(`${this.baseUrl}/payroll/grades/${id}`, grade);
  }

  deletePayGrade(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`${this.baseUrl}/payroll/grades/${id}`);
  }

  updatePayScale(id: string, scale: Partial<PayScale>): Observable<PayScale & { employeesUpdated?: number }> {
    return this.http.put<PayScale & { employeesUpdated?: number }>(`${this.baseUrl}/payroll/scales/${id}`, scale);
  }

  deletePayScale(id: string): Observable<{ success: boolean }> {
    return this.http.delete<{ success: boolean }>(`${this.baseUrl}/payroll/scales/${id}`);
  }

  getPayComponentOptions(): Observable<PayComponentOptions> {
    return this.http.get<PayComponentOptions>(`${this.baseUrl}/payroll/components`);
  }

  // --- Payroll ---
  getPayroll(params?: { month?: number; year?: number; department?: string; status?: string }): Observable<PayrollRecord[]> {
    let httpParams = new HttpParams();
    if (params?.month) httpParams = httpParams.set('month', params.month.toString());
    if (params?.year) httpParams = httpParams.set('year', params.year.toString());
    if (params?.department && params.department !== 'ALL') httpParams = httpParams.set('department', params.department);
    if (params?.status && params.status !== 'ALL') httpParams = httpParams.set('status', params.status);

    return this.http.get<PayrollRecord[]>(`${this.baseUrl}/payroll`, {
      params: httpParams
    });
  }

  generatePayroll(payload: { month: number; year: number; department?: string; startDate?: string; endDate?: string }): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/payroll`, payload);
  }

  updatePayrollRecord(id: string, data: { status?: string; reason?: string; finesPenalties?: number; overtimePay?: number; netSalary?: number }): Observable<PayrollRecord> {
    return this.http.put<PayrollRecord>(`${this.baseUrl}/payroll/${id}`, data);
  }

  batchPayrollAction(payload: { month: number; year: number; department?: string; action: 'APPROVE_ALL' | 'MARK_ALL_PAID' | 'DELETE_ALL_DRAFTS' | 'REOPEN_ALL' | 'POST_JOURNAL'; reason?: string }): Observable<{ success: boolean; message?: string }> {
    return this.http.post<{ success: boolean; message?: string }>(`${this.baseUrl}/payroll/batch`, payload);
  }

  // --- Loans & Advances ---
  getLoans(employeeId?: string): Observable<LoanRecord[]> {
    let httpParams = new HttpParams();
    if (employeeId && employeeId !== 'ALL') {
      httpParams = httpParams.set('employeeId', employeeId);
    }
    return this.http.get<LoanRecord[]>(`${this.baseUrl}/loans`, { params: httpParams }).pipe(
      map(data => (Array.isArray(data) ? data : []))
    );
  }

  requestLoan(data: {
    employeeId: string;
    amount: number | string;
    monthlyInstallment: number | string;
    reason?: string;
  }): Observable<LoanRecord> {
    return this.http.post<LoanRecord>(`${this.baseUrl}/loans`, data);
  }

  updateLoanStatus(id: string, data: { status: string }): Observable<LoanRecord> {
    return this.http.put<LoanRecord>(`${this.baseUrl}/loans/${id}`, data);
  }
}
