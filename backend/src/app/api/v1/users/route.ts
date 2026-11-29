import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";
import { verifySession } from "@/lib/auth/session";
import { ADMIN_ROLES, cleanRoutes } from "@/lib/auth/access";
import bcrypt from "bcrypt";

const ROLES = new Set(["SUPERADMIN", "TENANT_ADMIN", "TENANT_USER", "EMPLOYEE"]);

/** Never send password hashes to the browser. */
function publicUser(u: typeof users.$inferSelect) {
  const { passwordHash: _ph, ...rest } = u;
  return rest;
}

export async function GET(req: NextRequest) {
  try {
    const session = await verifySession(req);
    if (!session) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    if (!ADMIN_ROLES.has(String(session.role))) {
      return NextResponse.json({ success: false, message: "Only administrators can manage users." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const tenantIdParam = searchParams.get("tenantId");

    let whereCondition;
    if (session.role === "SUPERADMIN") {
      if (tenantIdParam) {
        whereCondition = eq(users.tenantId, tenantIdParam);
      }
    } else {
      whereCondition = eq(users.tenantId, session.tenantId as string);
    }

    const data = await db.query.users.findMany({
      where: whereCondition,
      orderBy: [desc(users.createdAt)],
    });

    return NextResponse.json({ success: true, users: data.map(publicUser) });
  } catch (error) {
    console.error("GET Users Error:", error);
    return NextResponse.json(
      { success: false, message: "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await verifySession(req);
    if (!session) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    if (!ADMIN_ROLES.has(String(session.role))) {
      return NextResponse.json({ success: false, message: "Only administrators can create users." }, { status: 403 });
    }

    const body = await req.json();
    const { email, password, role, tenantId, menuAccess } = body;

    if (!email || !password) {
      return NextResponse.json({ success: false, message: "Email and password are required" }, { status: 400 });
    }
    const newRole = role || "EMPLOYEE";
    if (!ROLES.has(newRole) || (newRole === "SUPERADMIN" && session.role !== "SUPERADMIN")) {
      return NextResponse.json({ success: false, message: "Invalid role" }, { status: 400 });
    }

    const targetTenantId = session.role === "SUPERADMIN" && tenantId ? tenantId : (session.tenantId as string);
    const passwordHash = await bcrypt.hash(password, 10);

    const [newUser] = await db
      .insert(users)
      .values({
        id: crypto.randomUUID(),
        email,
        passwordHash,
        role: newRole,
        tenantId: targetTenantId,
        menuAccess: menuAccess === undefined ? null : cleanRoutes(menuAccess),
      })
      .returning();

    return NextResponse.json({ success: true, user: publicUser(newUser) });
  } catch (error: any) {
    console.error("POST User Error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to create user" },
      { status: 500 }
    );
  }
}
