import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { payGrades, payScales, employees } from '@/lib/db/hr_schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { PayStructureError, computePay, readComponents, sanitizeComponents } from './pay-structure';
import { num } from './pay-http';

/* ------------------------------------------------------------------ grades */

export async function listGrades(tenantId: string) {
  return db.select().from(payGrades).where(eq(payGrades.tenantId, tenantId)).orderBy(payGrades.gradeCode);
}

function gradeValues(body: Record<string, unknown>) {
  const gradeCode = String(body.gradeCode ?? '').trim().toUpperCase();
  const gradeName = String(body.gradeName ?? '').trim();
  if (!gradeCode) throw new PayStructureError('Grade code is required.');
  if (!gradeName) throw new PayStructureError('Grade name is required.');
  const minSalary = num(body.minSalary);
  const maxSalary = num(body.maxSalary);
  if (minSalary < 0 || maxSalary < 0) throw new PayStructureError('Salary range cannot be negative.');
  if (maxSalary && maxSalary < minSalary) throw new PayStructureError('Max salary must be at least the min salary.');
  return {
    gradeCode,
    gradeName: gradeName.slice(0, 80),
    minSalary,
    maxSalary,
    description: body.description ? String(body.description).slice(0, 500) : null,
    isActive: body.isActive !== false,
  };
}

async function assertUniqueGradeCode(tenantId: string, code: string, exceptId?: string) {
  const rows = await db.select({ id: payGrades.id }).from(payGrades)
    .where(and(eq(payGrades.tenantId, tenantId), sql`upper(${payGrades.gradeCode}) = ${code}`));
  if (rows.some(r => r.id !== exceptId)) throw new PayStructureError(`Grade code ${code} already exists.`, 409);
}

export async function createGrade(tenantId: string, body: Record<string, unknown>) {
  const v = gradeValues(body);
  await assertUniqueGradeCode(tenantId, v.gradeCode);
  const [row] = await db.insert(payGrades).values({ ...v, tenantId }).returning();
  return row;
}

export async function updateGrade(tenantId: string, id: string, body: Record<string, unknown>) {
  const v = gradeValues(body);
  await assertUniqueGradeCode(tenantId, v.gradeCode, id);
  const [row] = await db.update(payGrades).set({ ...v, updatedAt: new Date() })
    .where(and(eq(payGrades.tenantId, tenantId), eq(payGrades.id, id))).returning();
  if (!row) throw new PayStructureError('Pay grade not found.', 404);
  // keep denormalised grade code on scales + employees in sync
  await db.update(payScales).set({ gradeCode: v.gradeCode }).where(and(eq(payScales.tenantId, tenantId), eq(payScales.gradeId, id)));
  const scaleIds = (await db.select({ id: payScales.id }).from(payScales).where(and(eq(payScales.tenantId, tenantId), eq(payScales.gradeId, id)))).map(s => s.id);
  if (scaleIds.length) {
    await db.update(employees).set({ payGrade: v.gradeCode }).where(and(eq(employees.tenantId, tenantId), inArray(employees.payScaleId, scaleIds)));
  }
  return row;
}

export async function deleteGrade(tenantId: string, id: string) {
  const scaleIds = (await db.select({ id: payScales.id }).from(payScales).where(and(eq(payScales.tenantId, tenantId), eq(payScales.gradeId, id)))).map(s => s.id);
  if (scaleIds.length) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(employees)
      .where(and(eq(employees.tenantId, tenantId), inArray(employees.payScaleId, scaleIds)));
    if (n > 0) throw new PayStructureError(`${n} employee(s) are on a scale of this grade. Move them or untick Active instead.`, 409);
  }
  const res = await db.delete(payGrades).where(and(eq(payGrades.tenantId, tenantId), eq(payGrades.id, id))).returning({ id: payGrades.id });
  if (!res.length) throw new PayStructureError('Pay grade not found.', 404);
  return { success: true };
}

/* ------------------------------------------------------------------ scales */

function withBreakdown<T extends { basicSalary: number; components: unknown }>(s: T) {
  return { ...s, components: readComponents(s.components), breakdown: computePay(s.basicSalary, readComponents(s.components)) };
}

export async function listScales(tenantId: string) {
  const rows = await db.select().from(payScales).where(eq(payScales.tenantId, tenantId)).orderBy(payScales.gradeCode, payScales.basicSalary);
  const counts = await db.select({ id: employees.payScaleId, n: sql<number>`count(*)::int` }).from(employees)
    .where(and(eq(employees.tenantId, tenantId), sql`${employees.payScaleId} IS NOT NULL`)).groupBy(employees.payScaleId);
  const byId = new Map(counts.map(c => [c.id, c.n]));
  return rows.map(r => ({ ...withBreakdown(r), employeeCount: byId.get(r.id) ?? 0 }));
}

async function scaleValues(tenantId: string, body: Record<string, unknown>) {
  const gradeId = String(body.gradeId ?? '');
  if (!gradeId) throw new PayStructureError('Select a pay grade.');
  const [grade] = await db.select().from(payGrades).where(and(eq(payGrades.tenantId, tenantId), eq(payGrades.id, gradeId)));
  if (!grade) throw new PayStructureError('Pay grade not found.', 404);
  const scaleName = String(body.scaleName ?? '').trim();
  if (!scaleName) throw new PayStructureError('Scale name is required.');
  const basicSalary = num(body.basicSalary);
  if (basicSalary <= 0) throw new PayStructureError('Basic salary must be more than zero.');
  if (grade.maxSalary > 0 && (basicSalary < grade.minSalary || basicSalary > grade.maxSalary)) {
    throw new PayStructureError(`Basic salary must be within grade ${grade.gradeCode} range ${grade.minSalary} - ${grade.maxSalary}.`);
  }
  const components = sanitizeComponents(body.components);
  const b = computePay(basicSalary, components);
  return {
    grade,
    values: {
      gradeId: grade.id,
      gradeCode: grade.gradeCode,
      scaleName: scaleName.slice(0, 80),
      basicSalary,
      components,
      housingAllowance: b.housing,
      transportAllowance: b.transport,
      medicalAllowance: 0,
      otherAllowances: b.otherAllowances,
      totalPackage: b.gross,
      incrementRate: num(body.incrementRate),
      description: body.description ? String(body.description).slice(0, 500) : null,
      isActive: body.isActive !== false,
    },
  };
}

export async function createScale(tenantId: string, body: Record<string, unknown>) {
  const { values } = await scaleValues(tenantId, body);
  const [row] = await db.insert(payScales).values({ ...values, tenantId }).returning();
  return withBreakdown(row);
}

export async function updateScale(tenantId: string, id: string, body: Record<string, unknown>) {
  const { values } = await scaleValues(tenantId, body);
  const [row] = await db.update(payScales).set({ ...values, updatedAt: new Date() })
    .where(and(eq(payScales.tenantId, tenantId), eq(payScales.id, id))).returning();
  if (!row) throw new PayStructureError('Pay scale not found.', 404);
  // Re-apply salary to every employee on this scale.
  const linked = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.tenantId, tenantId), eq(employees.payScaleId, id)));
  for (const e of linked) await applyScaleToEmployee(tenantId, e.id, id);
  return { ...withBreakdown(row), employeesUpdated: linked.length };
}

export async function deleteScale(tenantId: string, id: string) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.payScaleId, id)));
  if (n > 0) throw new PayStructureError(`${n} employee(s) are on this scale. Move them or untick Active instead.`, 409);
  const res = await db.delete(payScales).where(and(eq(payScales.tenantId, tenantId), eq(payScales.id, id))).returning({ id: payScales.id });
  if (!res.length) throw new PayStructureError('Pay scale not found.', 404);
  return { success: true };
}

/* ---------------------------------------------------------- employee link */

export async function getScale(tenantId: string, id: string) {
  const [s] = await db.select().from(payScales).where(and(eq(payScales.tenantId, tenantId), eq(payScales.id, id)));
  return s;
}

/**
 * Salary fields an employee gets from a pay scale. Used when saving an employee
 * so salary is never typed by hand.
 */
export async function salaryFromScale(tenantId: string, scaleId: string | null | undefined, opts: { allowInactive?: boolean } = {}) {
  if (!scaleId) return null;
  const s = await getScale(tenantId, scaleId);
  if (!s) throw new PayStructureError('Selected pay scale was not found.', 400);
  if (!s.isActive && !opts.allowInactive) throw new PayStructureError(`Pay scale ${s.gradeCode} / ${s.scaleName} is inactive.`);
  const [g] = s.gradeId ? await db.select().from(payGrades).where(eq(payGrades.id, s.gradeId)) : [];
  if (g && !g.isActive && !opts.allowInactive) throw new PayStructureError(`Pay grade ${g.gradeCode} is inactive.`);
  const b = computePay(s.basicSalary, readComponents(s.components));
  return {
    payScaleId: s.id,
    payGrade: s.gradeCode,
    payScale: s.scaleName,
    basicSalary: b.basic,
    housingAllowance: b.housing,
    transportAllowance: b.transport,
    otherAllowance: b.otherAllowances,
  };
}

async function applyScaleToEmployee(tenantId: string, employeeId: string, scaleId: string) {
  const fields = await salaryFromScale(tenantId, scaleId, { allowInactive: true });
  if (fields) await db.update(employees).set({ ...fields, updatedAt: new Date() }).where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId)));
}

export async function readBody(req: NextRequest) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') throw new PayStructureError('Request body must be JSON.');
  return b as Record<string, unknown>;
}
