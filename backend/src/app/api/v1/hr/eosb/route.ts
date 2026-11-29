import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { tenants } from '@/lib/db/schema';
import { employees } from '@/lib/db/hr_schema';
import { verifySession } from '@/lib/auth/session';
import { approvedUnpaidLeaveDays, calculateEosb, EosbError, rulesFor, SUPPORTED_COUNTRIES, type WageBasis } from '@/lib/hr/eosb';

export const dynamic = 'force-dynamic';

/** The operating country set in Settings > Tenant Location & Tax Compliance Standard. Empty = not chosen yet. */
async function tenantCountry(tenantId: string) {
  const [t] = await db.select({ countryCode: tenants.countryCode }).from(tenants).where(eq(tenants.id, tenantId));
  return String(t?.countryCode ?? '').trim().toUpperCase();
}

const NO_COUNTRY = 'Set the operating country first (Settings > Tenant & Business Profile). End of service is calculated under that country\'s labour law.';

/**
 * GET: EOSB rules (law, reasons, defaults) for the tenant's operating country.
 * GET ?employeeId&endDate: also returns approved unpaid leave days to exclude from service.
 */
export async function GET(req: NextRequest) {
  const session = await verifySession(req);
  if (!session?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const tenantId = String(session.tenantId);
  const country = await tenantCountry(tenantId);
  const rules = country ? rulesFor(country) : null;
  const employeeId = req.nextUrl.searchParams.get('employeeId');
  let unpaidLeaveDays: number | undefined;
  if (employeeId) {
    const [e] = await db.select({ joiningDate: employees.joiningDate }).from(employees).where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId)));
    const end = new Date(req.nextUrl.searchParams.get('endDate') || Date.now());
    if (!e) return NextResponse.json({ success: false, error: 'Employee not found.' }, { status: 404 });
    unpaidLeaveDays = e.joiningDate && !isNaN(end.getTime()) ? await approvedUnpaidLeaveDays(tenantId, employeeId, new Date(e.joiningDate), end) : 0;
  }
  return NextResponse.json({ success: true, data: { country: country || null, countrySet: !!country, supported: !!rules, supportedCountries: SUPPORTED_COUNTRIES, rules, unpaidLeaveDays, ...(country ? {} : { message: NO_COUNTRY }) } });
}

/** POST { employeeId, endDate, reason, wageBasis?, unpaidLeaveDays?, isNational? } -> EOSB under the tenant country's labour law. */
export async function POST(req: NextRequest) {
  const session = await verifySession(req);
  if (!session?.tenantId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const tenantId = String(session.tenantId);
    const body = await req.json().catch(() => ({}));
    const employeeId = String(body.employeeId ?? '');
    if (!employeeId) throw new EosbError('Select an employee.');
    const [e] = await db.select().from(employees).where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId)));
    if (!e) throw new EosbError('Employee not found.', 404);
    if (!e.joiningDate) throw new EosbError('Employee joining date is not set.');

    const country = await tenantCountry(tenantId);
    if (!country) throw new EosbError(NO_COUNTRY, 409);
    const basic = Number(e.basicSalary) || 0;
    const allowances = (Number(e.housingAllowance) || 0) + (Number(e.transportAllowance) || 0) + (Number(e.otherAllowance) || 0);
    const wageBasis: WageBasis | undefined = body.wageBasis === 'BASIC' || body.wageBasis === 'FULL_WAGE' ? body.wageBasis : undefined;
    const reason = String(body.reason ?? '').toUpperCase();
    const endDate = new Date(String(body.endDate ?? ''));
    // Unpaid leave: use the HR figure when given, otherwise approved Unpaid leave from the leave module.
    const given = body.unpaidLeaveDays;
    const unpaidLeaveDays = given === undefined || given === null || given === ''
      ? (isNaN(endDate.getTime()) ? 0 : await approvedUnpaidLeaveDays(tenantId, e.id, new Date(e.joiningDate), endDate))
      : Math.max(0, Number(given) || 0);
    const result = calculateEosb({
      country,
      joiningDate: new Date(e.joiningDate),
      endDate,
      reason,
      basicSalary: basic,
      allowances,
      wageBasis,
      unpaidLeaveDays,
      isNational: body.isNational === true,
    });
    const rules = rulesFor(country)!;
    return NextResponse.json({
      success: true,
      data: {
        employeeId: e.id,
        employeeName: `${e.firstName} ${e.lastName}`.trim(),
        joiningDate: new Date(e.joiningDate).toISOString().slice(0, 10),
        endDate: String(body.endDate),
        reason,
        reasonLabel: rules.reasons.find(r => r.code === reason)?.label ?? reason,
        basicSalary: basic,
        allowances,
        unpaidLeaveDays,
        ...result,
      },
    });
  } catch (err) {
    if (err instanceof EosbError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('POST EOSB Error:', err);
    return NextResponse.json({ success: false, error: 'Unexpected error. Please try again.' }, { status: 500 });
  }
}
