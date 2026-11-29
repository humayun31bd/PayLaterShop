import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { employeeForUser } from '@/lib/hr/employee-user';

export const dynamic = 'force-dynamic';

/** GET: the employee record linked to the signed-in login (null when not linked). */
export async function GET(req: NextRequest) {
  const session = await verifySession(req);
  if (!session?.tenantId || !session.userId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const e = await employeeForUser(String(session.tenantId), String(session.userId));
    return NextResponse.json({
      success: true,
      data: e ? {
        id: e.id, firstName: e.firstName, lastName: e.lastName, email: e.email,
        departmentName: e.departmentName, designationName: e.designationName,
        managerId: e.managerId, managerName: e.managerName, joiningDate: e.joiningDate, status: e.status,
      } : null,
    });
  } catch (err) {
    console.error('GET hr/me Error:', err);
    return NextResponse.json({ success: false, error: 'Unexpected error. Please try again.' }, { status: 500 });
  }
}
