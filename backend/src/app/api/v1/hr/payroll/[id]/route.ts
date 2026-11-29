import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { payroll } from "@/lib/db/hr_schema";
import { eq, and } from "drizzle-orm";
import { verifySession } from "@/lib/auth/session";
import { postPayrollRepayments } from "@/lib/benefits/loans";
import { auditLogs } from "@/lib/db/schema";
import { ADMIN_ROLES } from "@/lib/auth/access";
import { postSalaryJournal } from "@/lib/hr/salary-journal";

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await verifySession(req);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();

    // Reopen: APPROVED -> DRAFT is admin-only, needs a reason and is audited. PAID salaries cannot be reopened.
    if (body.status === 'DRAFT') {
      if (!ADMIN_ROLES.has(String(session.role))) return NextResponse.json({ error: "Only an administrator can reopen payroll" }, { status: 403 });
      const reason = String(body.reason || '').trim();
      if (reason.length < 3) return NextResponse.json({ error: "A reason is required to reopen payroll" }, { status: 400 });
      const [cur] = await db.select().from(payroll).where(and(eq(payroll.id, params.id), eq(payroll.tenantId, session.tenantId as string)));
      if (!cur) return NextResponse.json({ error: "Payroll record not found" }, { status: 404 });
      if (cur.status === 'PAID') return NextResponse.json({ error: "Paid salary cannot be reopened" }, { status: 409 });
      if (cur.status !== 'APPROVED') return NextResponse.json({ error: `Only APPROVED payroll can be reopened (current: ${cur.status})` }, { status: 409 });
      const [reopened] = await db.update(payroll).set({ status: 'DRAFT', updatedAt: new Date() }).where(and(eq(payroll.id, params.id), eq(payroll.tenantId, session.tenantId as string), eq(payroll.status, 'APPROVED'))).returning();
      await db.insert(auditLogs).values({ tenantId: session.tenantId as string, actorType: 'TENANT', action: 'PAYROLL_REOPEN', resourceType: 'payroll', resourceId: params.id,
        metadata: { by: session.userId, email: session.email, reason, from: 'APPROVED', to: 'DRAFT', employeeId: cur.employeeId, month: cur.month, year: cur.year, net: cur.netSalary },
        ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0] || null });
      return NextResponse.json(reopened);
    }

    const updateFields: any = {
      updatedAt: new Date(),
    };

    if (body.status !== undefined) {
      updateFields.status = body.status;
      if (body.status === 'PAID') {
        updateFields.paymentDate = new Date();
      }
    }
    if (body.finesPenalties !== undefined) {
      updateFields.finesPenalties = parseFloat(body.finesPenalties) || 0;
    }
    if (body.overtimePay !== undefined) {
      updateFields.overtimePay = parseFloat(body.overtimePay) || 0;
    }
    if (body.netSalary !== undefined) {
      updateFields.netSalary = parseFloat(body.netSalary) || 0;
    }

    const [updated] = await db
      .update(payroll)
      .set(updateFields)
      .where(
        and(
          eq(payroll.id, params.id),
          eq(payroll.tenantId, session.tenantId as string)
        )
      )
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Payroll record not found" }, { status: 404 });
    }

    // Staff Benefit Management: salary paid => benefit loan installments are recovered (idempotent).
    if (updated.status === 'PAID') {
      try { (await postPayrollRepayments(session.tenantId as string, updated.id)); } catch (e) { console.warn('[payroll] benefit loan posting failed', e); }
      try {
        const j = await postSalaryJournal(session.tenantId as string, [updated.id], String(session.userId));
        return NextResponse.json({ ...updated, journal: j });
      } catch (e: any) { return NextResponse.json({ ...updated, journal: { posted: false, reason: `Accounts posting failed: ${e.message}` } }); }
    }

    return NextResponse.json(updated);
  } catch (error: any) {
    console.error("PUT Payroll Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await verifySession(req);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    await db
      .delete(payroll)
      .where(
        and(
          eq(payroll.id, params.id),
          eq(payroll.tenantId, session.tenantId as string)
        )
      );

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE Payroll Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
