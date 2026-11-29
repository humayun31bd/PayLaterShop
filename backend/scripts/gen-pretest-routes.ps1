param(
  [string]$Root = 'E:\aiprojects\Zatca_website\backend\src\app\api\v1'
)
$files = @{
'hr\recruitment\pre-tests\route.ts' = @'
import { handler, qp } from '@/lib/recruitment/core';
import * as pt from '@/lib/recruitment/pretest';
import { body } from '@/lib/recruitment/core';

/** GET ?circularId= one pre-test (or null); no circularId = all pre-tests. POST upserts config for a circular. */
export const GET = handler(async (a, req) => {
  const circularId = qp(req, 'circularId');
  return { data: circularId ? await pt.getByCircular(a, circularId) : await pt.listAll(a) };
});
export const POST = handler(async (a, req) => {
  const b = await body(req);
  if (!b.circularId) return { success: false, message: 'circularId is required' };
  return { message: 'Pre-test saved', data: await pt.upsertConfig(a, String(b.circularId), b as any) };
});
'@
'hr\recruitment\pre-tests\[id]\questions\route.ts' = @'
import { handler, body } from '@/lib/recruitment/core';
import * as pt from '@/lib/recruitment/pretest';

export const GET = handler(async (a, _req, p) => ({ data: await pt.listQuestions(a, p.id) }));
/** POST { questions: [...] } bulk, or a single question object. */
export const POST = handler(async (a, req, p) => {
  const b = await body(req);
  const items = Array.isArray(b.questions) ? b.questions : [b];
  const r = await pt.addQuestions(a, p.id, items as any);
  return { message: `${r.created} question(s) added`, data: r };
});
'@
'hr\recruitment\pre-tests\[id]\questions\[qid]\route.ts' = @'
import { handler, body } from '@/lib/recruitment/core';
import * as pt from '@/lib/recruitment/pretest';

export const PATCH = handler(async (a, req, p) => ({ message: 'Question updated', data: await pt.updateQuestion(a, p.id, p.qid, (await body(req)) as any) }));
export const DELETE = handler(async (a, _req, p) => {
  const r = await pt.deleteQuestion(a, p.id, p.qid);
  return { message: r.deactivated ? 'Question is on issued papers, so it was deactivated instead of deleted' : 'Question deleted', data: r };
});
'@
'hr\recruitment\pre-tests\[id]\invite\route.ts' = @'
import { handler, body } from '@/lib/recruitment/core';
import * as pt from '@/lib/recruitment/pretest';

/** POST { candidateIds?: string[], regenerate?: boolean }. Plain access codes are returned once. */
export const POST = handler(async (a, req, p) => {
  const b = await body(req);
  const r = await pt.invite(a, p.id, { candidateIds: b.candidateIds, regenerate: !!b.regenerate });
  return { message: `${r.issuedCount} access code(s) issued, ${r.skipped} skipped`, data: r };
});
'@
'hr\recruitment\pre-tests\[id]\results\route.ts' = @'
import { handler } from '@/lib/recruitment/core';
import * as pt from '@/lib/recruitment/pretest';

export const GET = handler(async (a, _req, p) => ({ data: await pt.results(a, p.id) }));
'@
'hr\recruitment\pre-tests\[id]\attempts\[aid]\reset\route.ts' = @'
import { handler } from '@/lib/recruitment/core';
import * as pt from '@/lib/recruitment/pretest';

export const POST = handler(async (a, _req, p) => ({ message: 'Attempt reset. Give the candidate the new access code.', data: await pt.resetAttempt(a, p.id, p.aid) }));
'@
'public\pre-test\start\route.ts' = @'
import { NextRequest, NextResponse } from 'next/server';
import * as pt from '@/lib/recruitment/pretest';
import { fail, limit, noStore, setAttemptCookie } from '@/lib/recruitment/pretest-public';

/** POST /api/v1/public/pre-test/start: candidate sign-in. No staff auth. */
export async function POST(req: NextRequest) {
  try {
    const limited = limit(req, 'start', 10, 10 * 60 * 1000); // brute-force guard: 10 tries / IP / 10 min
    if (limited) return limited;
    const b = await req.json().catch(() => null);
    const trackingId = String(b?.trackingId ?? '').trim(), accessCode = String(b?.accessCode ?? '').trim();
    if (trackingId.length < 3 || trackingId.length > 40 || accessCode.length < 6 || accessCode.length > 16) {
      return NextResponse.json({ success: false, message: 'Enter your tracking ID and access code' }, { status: 400 });
    }
    const { attemptId, deadlineAt } = await pt.start(trackingId, accessCode);
    const res = NextResponse.json({ success: true, data: { deadlineAt } });
    setAttemptCookie(res, await pt.signAttemptToken(attemptId, deadlineAt), deadlineAt);
    return noStore(res);
  } catch (e) { return fail(req, e, 'Could not start the pre-test'); }
}
'@
'public\pre-test\paper\route.ts' = @'
import { NextRequest, NextResponse } from 'next/server';
import * as pt from '@/lib/recruitment/pretest';
import { fail, noStore, requireAttempt } from '@/lib/recruitment/pretest-public';

export async function GET(req: NextRequest) {
  try {
    const s = await requireAttempt(req);
    if ('response' in s) return s.response;
    return noStore(NextResponse.json({ success: true, data: await pt.getPaper(s.attemptId) }));
  } catch (e) { return fail(req, e, 'Could not load the question paper'); }
}
'@
'public\pre-test\answer\route.ts' = @'
import { NextRequest, NextResponse } from 'next/server';
import * as pt from '@/lib/recruitment/pretest';
import { fail, limit, noStore, requireAttempt } from '@/lib/recruitment/pretest-public';

/** POST { questionId, selected: number | null } autosave. */
export async function POST(req: NextRequest) {
  try {
    const limited = limit(req, 'answer', 240, 60 * 1000);
    if (limited) return limited;
    const s = await requireAttempt(req);
    if ('response' in s) return s.response;
    const b = await req.json().catch(() => null);
    const sel = b?.selected === null || b?.selected === undefined ? null : Number(b.selected);
    return noStore(NextResponse.json({ success: true, data: await pt.saveAnswer(s.attemptId, String(b?.questionId ?? ''), sel) }));
  } catch (e) { return fail(req, e, 'Could not save the answer'); }
}
'@
'public\pre-test\submit\route.ts' = @'
import { NextRequest, NextResponse } from 'next/server';
import * as pt from '@/lib/recruitment/pretest';
import { clearAttemptCookie, fail, noStore, requireAttempt } from '@/lib/recruitment/pretest-public';

export async function POST(req: NextRequest) {
  try {
    const s = await requireAttempt(req);
    if ('response' in s) return s.response;
    const r = await pt.submit(s.attemptId);
    const res = NextResponse.json({ success: true, message: 'Your answers were submitted', data: r });
    clearAttemptCookie(res);
    return noStore(res);
  } catch (e) { return fail(req, e, 'Could not submit'); }
}
'@
}
foreach ($k in $files.Keys) {
  $p = Join-Path $Root $k
  New-Item -ItemType Directory -Force -Path (Split-Path $p) | Out-Null
  [IO.File]::WriteAllText($p, $files[$k].Replace("`r`n", "`n"))
  "wrote $k"
}
