import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { employees } from "@/lib/db/hr_schema";
import { eq, and } from "drizzle-orm";
import { verifySession } from "@/lib/auth/session";
import { syncEmployeeSafe, markLeaverSafe } from "@/lib/benefits/gratuity";
import { salaryFromScale } from "@/lib/hr/pay-service";
import { PayStructureError } from "@/lib/hr/pay-structure";
import { resolveUserLink, EmployeeUserError } from "@/lib/hr/employee-user";

function parseDate(val: any): Date | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    // Handle DD/MM/YYYY or DD-MM-YYYY format
    const ddmmyyyy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(trimmed);
    if (ddmmyyyy) {
      const day = parseInt(ddmmyyyy[1], 10);
      const month = parseInt(ddmmyyyy[2], 10) - 1;
      const year = parseInt(ddmmyyyy[3], 10);
      const d = new Date(year, month, day);
      return isNaN(d.getTime()) ? null : d;
    }
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

function parseNumber(val: any, defaultVal = 0): number {
  if (val === null || val === undefined || val === '') return defaultVal;
  const n = parseFloat(val);
  return isNaN(n) ? defaultVal : n;
}

function stringifyJson(val: any): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val);
  } catch (_) {
    return null;
  }
}

function mapEmployeeInput(body: any, tenantId: string) {
  return {
    tenantId: tenantId,
    firstName: body.firstName || body.first_name || '',
    lastName: body.lastName || body.last_name || '',
    fatherName: body.fatherName || body.father_name || null,
    motherName: body.motherName || body.mother_name || null,
    address: body.address || null,
    email: body.email || null,
    phone: body.phone || null,
    departmentName: body.departmentName || body.department_name || null,
    designationName: body.designationName || body.designation_name || null,
    managerId: body.managerId || body.manager_id || null,
    managerName: body.managerName || body.manager_name || null,
    jobResponsibility: body.jobResponsibility || body.job_responsibility || null,
    workingHours: body.workingHours || body.working_hours || null,
    offDay: body.offDay || body.off_day || null,
    shiftInfo: body.shiftInfo || body.shift_info || null,
    yearlyBenefits: body.yearlyBenefits || body.yearly_benefits || null,
    nationalId: body.nationalId || body.national_id || null,
    iqamaExpiryDate: parseDate(body.iqamaExpiryDate || body.iqama_expiry_date),
    passportNumber: body.passportNumber || body.passport_number || null,
    passportExpiryDate: parseDate(body.passportExpiryDate || body.passport_expiry_date),
    gosiNumber: body.gosiNumber || body.gosi_number || null,
    joiningDate: parseDate(body.joiningDate || body.joining_date),
    basicSalary: parseNumber(body.basicSalary || body.basic_salary, 0),
    payGrade: body.payGrade || body.pay_grade || null,
    payScale: body.payScale || body.pay_scale || null,
    payScaleId: body.payScaleId || body.pay_scale_id || null,
    housingAllowance: parseNumber(body.housingAllowance || body.housing_allowance, 0),
    transportAllowance: parseNumber(body.transportAllowance || body.transport_allowance, 0),
    otherAllowance: parseNumber(body.otherAllowance || body.other_allowance, 0),
    profilePicture: body.profilePicture || body.profile_picture || null,
    experiences: stringifyJson(body.experiences),
    skills: stringifyJson(body.skills),
    educations: stringifyJson(body.educations),
    documents: stringifyJson(body.documents),
    paymentMethod: body.paymentMethod || body.payment_method || 'BANK',
    ...(body.bankName !== undefined ? { bankName: body.bankName || null } : {}),
    ...(body.bankBranch !== undefined ? { bankBranch: body.bankBranch || null } : {}),
    ...(body.bankAccountNo !== undefined ? { bankAccountNo: String(body.bankAccountNo || '').replace(/\s+/g, '') || null } : {}),
    ...(body.bankRouting !== undefined ? { bankRouting: body.bankRouting || null } : {}),
    status: body.status || 'ACTIVE',
    updatedAt: new Date(),
  };
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await verifySession(req);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const [emp] = await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, params.id), eq(employees.tenantId, session.tenantId as string)));

    if (!emp) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    return NextResponse.json(emp);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await verifySession(req);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();

    const mapped = mapEmployeeInput(body, session.tenantId as string);
    // Salary comes from the pay scale. An employee already on a scale that was later
    // deactivated can still be edited as long as the scale itself is not changed.
    const [current] = await db.select({ payScaleId: employees.payScaleId }).from(employees)
      .where(and(eq(employees.id, params.id), eq(employees.tenantId, session.tenantId as string)));
    const fromScale = await salaryFromScale(session.tenantId as string, mapped.payScaleId, {
      allowInactive: !!mapped.payScaleId && mapped.payScaleId === current?.payScaleId,
    });
    const baseData = fromScale
      ? { ...mapped, ...fromScale }
      : { ...mapped, payScaleId: null, payGrade: null, payScale: null, basicSalary: 0, housingAllowance: 0, transportAllowance: 0, otherAllowance: 0 };
    // Only touch the login link when the client sends it, so older clients never unlink by accident.
    const updateData = 'userId' in body
      ? { ...baseData, userId: await resolveUserLink(session.tenantId as string, params.id, body.userId) }
      : baseData;

    const [updated] = await db
      .update(employees)
      .set(updateData)
      .where(and(eq(employees.id, params.id), eq(employees.tenantId, session.tenantId as string)))
      .returning();

    // Staff Benefits: keep gratuity membership in line with HR status/joining date (never blocks HR).
    if (updated?.id) (await syncEmployeeSafe(session.tenantId as string, updated.id));

    return NextResponse.json(updated);
  } catch (error: any) {
    if (error instanceof PayStructureError || error instanceof EmployeeUserError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await verifySession(req);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // Staff Benefits: a deleted employee's gratuity membership goes to EXIT_PENDING for settlement.
    (await markLeaverSafe(session.tenantId as string, params.id));

    await db
      .delete(employees)
      .where(and(eq(employees.id, params.id), eq(employees.tenantId, session.tenantId as string)));

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
