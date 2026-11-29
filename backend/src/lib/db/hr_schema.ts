import { AnyPgColumn, pgTable, integer, text, doublePrecision, boolean, timestamp, jsonb, unique, check, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { sql, relations } from 'drizzle-orm';
import { tenants, users, branches } from './schema';

// --- HR Module Tables ---

export const departments = pgTable('departments', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const designations = pgTable('designations', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  departmentId: text('department_id').references(() => departments.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const employees = pgTable('employees', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }), // Optional, linking to login
  departmentId: text('department_id').references(() => departments.id),
  designationId: text('designation_id').references(() => designations.id),
  branchId: text('branch_id').references(() => branches.id),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  fatherName: text('father_name'),
  motherName: text('mother_name'),
  address: text('address'),
  email: text('email'),
  phone: text('phone'),
  departmentName: text('department_name'),
  designationName: text('designation_name'),
  managerId: text('manager_id'),
  managerName: text('manager_name'),
  jobResponsibility: text('job_responsibility'),
  workingHours: text('working_hours'),
  offDay: text('off_day'),
  shiftInfo: text('shift_info'),
  yearlyBenefits: text('yearly_benefits'),
  nationalId: text('national_id'), // Iqama or Saudi National ID
  iqamaExpiryDate: timestamp('iqama_expiry_date', { withTimezone: true }),
  passportNumber: text('passport_number'),
  passportExpiryDate: timestamp('passport_expiry_date', { withTimezone: true }),
  gosiNumber: text('gosi_number'),
  joiningDate: timestamp('joining_date', { withTimezone: true }),
  basicSalary: doublePrecision('basic_salary').default(0),
  payGrade: text('pay_grade'),
  payScale: text('pay_scale'),
  // Salary comes from this pay scale (grade -> scale -> allowances/deductions).
  payScaleId: text('pay_scale_id'),
  housingAllowance: doublePrecision('housing_allowance').default(0),
  transportAllowance: doublePrecision('transport_allowance').default(0),
  otherAllowance: doublePrecision('other_allowance').default(0),
  profilePicture: text('profile_picture'),
  experiences: text('experiences'), // JSON string array
  skills: text('skills'),           // JSON string array
  educations: text('educations'),   // JSON string array
  documents: text('documents'),     // JSON string array for uploaded docs & IDs
  paymentMethod: text('payment_method').default('BANK').notNull(),
  bankName: text('bank_name'),
  bankBranch: text('bank_branch'),
  bankAccountNo: text('bank_account_no'), // account number or IBAN
  bankRouting: text('bank_routing'), // BD routing number / SWIFT
  status: text('status').default('ACTIVE').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('employee_status_check', sql`${t.status} IN ('ACTIVE','INACTIVE','LEFT')`)
]);

export const attendance = pgTable('attendance', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }).notNull(),
  date: timestamp('date', { withTimezone: true }).notNull(),
  checkIn: timestamp('check_in', { withTimezone: true }),
  checkOut: timestamp('check_out', { withTimezone: true }),
  status: text('status').default('PRESENT').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('attendance_status_check', sql`${t.status} IN ('PRESENT','ABSENT','LATE','LEAVE')`)
]);

export const leaveRequests = pgTable('leave_requests', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }).notNull(),
  leaveType: text('leave_type').notNull(), // Annual, Sick, Unpaid, etc.
  startDate: timestamp('start_date', { withTimezone: true }).notNull(),
  endDate: timestamp('end_date', { withTimezone: true }).notNull(),
  durationDays: doublePrecision('duration_days').notNull(),
  status: text('status').default('PENDING').notNull(), // PENDING, MANAGER_APPROVED, APPROVED, REJECTED
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('leave_status_check', sql`${t.status} IN ('PENDING','MANAGER_APPROVED','APPROVED','REJECTED')`)
]);

export const overtime = pgTable('overtime', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }).notNull(),
  date: timestamp('date', { withTimezone: true }).notNull(),
  hours: doublePrecision('hours').notNull(),
  status: text('status').default('PENDING').notNull(), // PENDING, APPROVED, REJECTED
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('overtime_status_check', sql`${t.status} IN ('PENDING','APPROVED','REJECTED')`)
]);

export const payroll = pgTable('payroll', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }).notNull(),
  month: integer('month').notNull(),
  year: integer('year').notNull(),
  basicSalary: doublePrecision('basic_salary').default(0).notNull(),
  housingAllowance: doublePrecision('housing_allowance').default(0),
  transportAllowance: doublePrecision('transport_allowance').default(0),
  otherAllowance: doublePrecision('other_allowance').default(0),
  allowances: doublePrecision('allowances').default(0).notNull(),
  overtimeHours: doublePrecision('overtime_hours').default(0),
  overtimePay: doublePrecision('overtime_pay').default(0),
  presentDays: integer('present_days').default(0),
  absentDays: integer('absent_days').default(0),
  lateDays: integer('late_days').default(0),
  finesPenalties: doublePrecision('fines_penalties').default(0),
  loanDeduction: doublePrecision('loan_deduction').default(0),
  gosiDeduction: doublePrecision('gosi_deduction').default(0),
  deductions: doublePrecision('deductions').default(0).notNull(), // Includes loans/advances/fines
  // Snapshot of pay-scale allowances/deductions used for this run: [{ kind, code, name, calcType, base, value, amount }]
  components: jsonb('components').$type<unknown[]>(),
  payScaleId: text('pay_scale_id'),
  netSalary: doublePrecision('net_salary').default(0).notNull(),
  startDate: text('start_date'),
  endDate: text('end_date'),
  paymentDate: timestamp('payment_date', { withTimezone: true }),
  paymentMethod: text('payment_method'), // BANK, CASH
  journalVoucherId: text('journal_voucher_id'), // salary JV posted to Accounts when PAID
  status: text('status').default('DRAFT').notNull(), // DRAFT, APPROVED, PAID
  departmentName: text('department_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('payroll_status_check', sql`${t.status} IN ('DRAFT','APPROVED','PAID')`),
  unique('uq_tenant_employee_month_year').on(t.tenantId, t.employeeId, t.month, t.year)
]);

export const loans = pgTable('loans', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }).notNull(),
  amount: doublePrecision('amount').notNull(),
  monthlyInstallment: doublePrecision('monthly_installment').notNull(),
  remainingAmount: doublePrecision('remaining_amount').notNull(),
  status: text('status').default('PENDING').notNull(), // PENDING, APPROVED, ACTIVE, COMPLETED, REJECTED
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check('loan_status_check', sql`${t.status} IN ('PENDING','APPROVED','ACTIVE','COMPLETED','REJECTED')`)
]);

export const payGrades = pgTable('pay_grades', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  gradeCode: text('grade_code').notNull(),
  gradeName: text('grade_name').notNull(),
  minSalary: doublePrecision('min_salary').default(0).notNull(),
  maxSalary: doublePrecision('max_salary').default(0).notNull(),
  housingAllowancePercent: doublePrecision('housing_allowance_percent').default(25).notNull(),
  transportAllowancePercent: doublePrecision('transport_allowance_percent').default(10).notNull(),
  description: text('description'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const payScales = pgTable('pay_scales', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }).notNull(),
  gradeId: text('grade_id').references(() => payGrades.id, { onDelete: 'cascade' }),
  gradeCode: text('grade_code'),
  scaleName: text('scale_name').notNull(),
  basicSalary: doublePrecision('basic_salary').default(0).notNull(),
  housingAllowance: doublePrecision('housing_allowance').default(0).notNull(),
  transportAllowance: doublePrecision('transport_allowance').default(0).notNull(),
  medicalAllowance: doublePrecision('medical_allowance').default(0).notNull(),
  otherAllowances: doublePrecision('other_allowances').default(0).notNull(),
  totalPackage: doublePrecision('total_package').default(0).notNull(),
  incrementRate: doublePrecision('increment_rate').default(0),
  description: text('description'),
  // Allowance / deduction rules (see lib/hr/pay-structure.ts). Legacy fixed columns above are kept in sync.
  components: jsonb('components').$type<unknown[]>().default(sql`'[]'::jsonb`).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
