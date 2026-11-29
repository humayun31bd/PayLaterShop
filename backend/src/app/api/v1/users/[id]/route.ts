import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { verifySession } from "@/lib/auth/session";
import { ADMIN_ROLES, cleanRoutes } from "@/lib/auth/access";
import bcrypt from "bcrypt";

const ROLES = new Set(["SUPERADMIN", "TENANT_ADMIN", "TENANT_USER", "EMPLOYEE"]);

/** Admins may manage users of their own tenant only (SUPERADMIN: any). */
async function authorize(req: NextRequest, userId: string) {
  const session = await verifySession(req);
  if (!session) return { error: NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 }) };
  const target = (await db.select().from(users).where(eq(users.id, userId)))[0];
  const isAdmin = ADMIN_ROLES.has(String(session.role));
  const isSelf = String(session.userId) === userId;
  if (!target || (session.role !== "SUPERADMIN" && target.tenantId !== session.tenantId)) {
    return { error: NextResponse.json({ success: false, message: "User not found" }, { status: 404 }) };
  }
  return { session, target, isAdmin, isSelf };
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const a = await authorize(req, params.id);
    if (a.error) return a.error;
    const { session, target, isAdmin, isSelf } = a;
    const body = await req.json();
    const { email, role, password, menuAccess } = body;

    // Non-admins may only change their own password.
    if (!isAdmin && (!isSelf || email || role || menuAccess !== undefined)) {
      return NextResponse.json({ success: false, message: "Only administrators can change users." }, { status: 403 });
    }
    if (role && (!ROLES.has(role) || (role === "SUPERADMIN" && session!.role !== "SUPERADMIN"))) {
      return NextResponse.json({ success: false, message: "Invalid role" }, { status: 400 });
    }
    if (target!.role === "SUPERADMIN" && session!.role !== "SUPERADMIN") {
      return NextResponse.json({ success: false, message: "Cannot change a super administrator." }, { status: 403 });
    }

    const updateData: Record<string, any> = {};
    if (email) updateData.email = email;
    if (role) updateData.role = role;
    if (password) updateData.passwordHash = await bcrypt.hash(password, 10);
    if (menuAccess !== undefined) updateData.menuAccess = cleanRoutes(menuAccess);
    if (!Object.keys(updateData).length) {
      return NextResponse.json({ success: false, message: "Nothing to update" }, { status: 400 });
    }

    const [updatedUser] = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, params.id))
      .returning();

    const { passwordHash: _ph, ...user } = updatedUser;
    return NextResponse.json({ success: true, user });
  } catch (error: any) {
    console.error("PUT User Error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update user" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const a = await authorize(req, params.id);
    if (a.error) return a.error;
    if (!a.isAdmin) {
      return NextResponse.json({ success: false, message: "Only administrators can delete users." }, { status: 403 });
    }
    if (a.isSelf) {
      return NextResponse.json({ success: false, message: "You cannot delete your own login." }, { status: 400 });
    }

    await db.delete(users).where(eq(users.id, params.id));

    return NextResponse.json({ success: true, message: "User deleted successfully" });
  } catch (error: any) {
    console.error("DELETE User Error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to delete user" },
      { status: 500 }
    );
  }
}
