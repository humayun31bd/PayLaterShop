import { NextResponse } from 'next/server';

/**
 * Legacy endpoint. Leave status is now changed only through the approval workflow
 * (POST /api/v1/hr/leaves/{id}/decision), so approvers and notifications are enforced.
 */
export async function PUT() {
  return NextResponse.json(
    { error: 'Leave status is changed through the approval workflow (POST /api/v1/hr/leaves/{id}/decision).' },
    { status: 410 }
  );
}
