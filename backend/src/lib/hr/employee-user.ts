import { and, eq, ne } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { employees } from '@/lib/db/hr_schema';

export class EmployeeUserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/**
 * Validate the login account an employee is linked to.
 * The user must belong to the same tenant and may be linked to only one employee.
 * Returns the user id to store, or null to unlink.
 */
export async function resolveUserLink(tenantId: string, employeeId: string | null, rawUserId: unknown): Promise<string | null> {
  const userId = typeof rawUserId === 'string' ? rawUserId.trim() : '';
  if (!userId) return null;
  const [u] = await db.select({ id: users.id, tenantId: users.tenantId }).from(users).where(eq(users.id, userId));
  if (!u || u.tenantId !== tenantId) throw new EmployeeUserError('Login account not found in this company.');
  const clash = await db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName })
    .from(employees)
    .where(and(eq(employees.tenantId, tenantId), eq(employees.userId, userId), ...(employeeId ? [ne(employees.id, employeeId)] : [])))
    .limit(1);
  if (clash.length) throw new EmployeeUserError(`That login is already linked to ${`${clash[0].firstName} ${clash[0].lastName}`.trim()}.`, 409);
  return userId;
}

/** The employee record linked to a login, if any. */
export async function employeeForUser(tenantId: string, userId: string) {
  const [e] = await db.select().from(employees).where(and(eq(employees.tenantId, tenantId), eq(employees.userId, userId))).limit(1);
  return e ?? null;
}
