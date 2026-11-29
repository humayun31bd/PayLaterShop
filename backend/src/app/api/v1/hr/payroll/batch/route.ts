import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { payroll } from "@/lib/db/hr_schema";
import { eq, and } from "drizzle-orm";
import { verifySession } from "@/lib/auth/session";
import { postPayrollRepayments } from "@/lib/benefits/loans";
import { auditLogs } from "@/lib/db/schema";
import { ADMIN_ROLES } from "@/lib/auth/access";
import { postSalaryJournal } from "@/lib/hr/salary-journal";

export async function POST(req: NextRequest) {
  try {
    const session = await verifySession(req);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { month, year, department, action } = body;

    const conditions = [
      eq(payroll.tenantId, session.tenantId as string),
      eq(payroll.month, parseInt(month, 10)),
      eq(payroll.year, parseInt(year, 10)),
    ];

    if (department && department !== 'ALL') {
      conditions.push(eq(payroll.departmentName, department));
    }

    if (action === 'APPROVE_ALL') {
      conditions.push(eq(payroll.status, 'DRAFT'));
      await db
        .update(payroll)
        .set({ status: 'APPROVED', updatedAt: new Date() })
        .where(and(...conditions));
      return NextResponse.json({ success: true, message: "All eligible draft payroll records approved" });
    }

    if (action === 'MARK_ALL_PAID') {
      conditions.push(eq(payroll.status, 'APPROVED'));
      const paid = await db
        .update(payroll)
        .set({ status: 'PAID', paymentDate: new Date(), updatedAt: new Date() })
        .where(and(...conditions))
        .returning({ id: payroll.id });
      // Staff Benefit Management: recover benefit loan installments for each paid salary (idempotent).
      for (const p of paid) {
        try { (await postPayrollRepayments(session.tenantId as string, p.id)); } catch (e) { console.warn('[payroll] benefit loan posting failed', e); }
      }
      let journal = '';
      try {
        const j = await postSalaryJournal(session.tenantId as string, paid.map(p => p.id), String(session.userId));
        journal = j.posted ? ` Journal ${j.voucherNumber} posted to Accounts (gross ${j.gross}, net ${j.net}).` : ` ${j.reason}`;
      } catch (e: any) { journal = ` Accounts posting failed: ${e.message}`; }
      return NextResponse.json({ success: true, message: `${paid.length} approved record(s) marked as paid.${journal}` });
    }

    if (action === 'POST_JOURNAL') {
      // Post (or retry) the salary journal for PAID records of this period that are not yet in Accounts.
      conditions.push(eq(payroll.status, 'PAID'));
      const rows = await db.select({ id: payroll.id }).from(payroll).where(and(...conditions));
      const j = await postSalaryJournal(session.tenantId as string, rows.map(r => r.id), String(session.userId));
      return NextResponse.json({ success: j.posted, ...j, message: j.posted ? `Journal ${j.voucherNumber} posted: gross ${j.gross}, deductions ${j.deductions}, net ${j.net}.` : j.reason });
    }

    if (action === 'REOPEN_ALL') {
      if (!ADMIN_ROLES.has(String(session.role))) return NextResponse.json({ error: "Only an administrator can reopen payroll" }, { status: 403 });
      const reason = String(body.reason || '').trim();
      if (reason.length < 3) return NextResponse.json({ error: "A reason is required to reopen payroll" }, { status: 400 });
      conditions.push(eq(payroll.status, 'APPROVED'));
      const rows = await db.update(payroll).set({ status: 'DRAFT', updatedAt: new Date() }).where(and(...conditions)).returning({ id: payroll.id, employeeId: payroll.employeeId, net: payroll.netSalary });
      await db.insert(auditLogs).values({ tenantId: session.tenantId as string, actorType: 'TENANT', action: 'PAYROLL_REOPEN_BATCH', resourceType: 'payroll', resourceId: `${year}-${month}`,
        metadata: { by: session.userId, email: session.email, reason, department: department || 'ALL', count: rows.length, ids: rows.map(r => r.id) },
        ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0] || null });
      return NextResponse.json({ success: true, reopened: rows.length, message: `${rows.length} approved record(s) reopened to draft. Paid records are not affected.` });
    }

    if (action === 'DELETE_ALL_DRAFTS') {
      conditions.push(eq(payroll.status, 'DRAFT'));
      await db
        .delete(payroll)
        .where(and(...conditions));
      return NextResponse.json({ success: true, message: "Draft records deleted successfully" });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error: any) {
    console.error("POST Payroll Batch Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
