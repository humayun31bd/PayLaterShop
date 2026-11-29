// End-to-end smoke test for HR > Recruit Employee API (run with backend on :3000).
// Usage: node scripts/test-recruitment.mjs   (uses tenant-grocery-01 test data, cleans up rec_* rows it creates)
import { SignJWT } from 'jose';
import Database from 'better-sqlite3';

const BASE = process.env.API_BASE || 'http://127.0.0.1:3000/api/v1/hr/recruitment';
const TENANT = process.env.TEST_TENANT || 'tenant-grocery-01';
const key = new TextEncoder().encode(process.env.SESSION_SECRET || 'super-secret-key-for-local-dev-only-change-in-prod');
const db = new Database(process.env.SQLITE_DB_PATH || 'sqlite.db');
const admin = db.prepare(`SELECT id, email, role FROM users WHERE tenant_id = ? AND role = 'TENANT_ADMIN' LIMIT 1`).get(TENANT);
const token = await new SignJWT({ userId: admin.id, role: admin.role, email: admin.email, tenantId: TENANT })
  .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('1h').sign(key);

let pass = 0, fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  PASS', msg); } else { fail++; console.log('  FAIL', msg, extra ?? ''); } };
async function api(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...j };
}

const created = { employees: [] };
try {
  console.log('Auth');
  const unauth = await fetch(BASE + '/circulars');
  ok(unauth.status === 401, 'unauthenticated request is rejected');

  console.log('Master data');
  const h = await api('GET', '/master/hierarchy');
  ok(h.success && h.data.departments.length > 0 && h.data.designations.length > 0, 'hierarchy returns departments + designations');
  ok(h.data.jobGrades.length > 0, 'job grades available (pay grades or fallback ladder)');
  ok(h.data.zones.length > 0 && h.data.branches.every(b => b.zone), 'branches resolve to a zone');
  const desig = h.data.designations[0];
  const deptId = desig.departmentId;
  const gradeId = h.data.jobGrades[0].id;
  const branchId = h.data.branches[0]?.id;

  console.log('7.1 Requisitions');
  const bad = await api('POST', '/requisitions', { departmentId: deptId, designationId: desig.id, justification: 'x' });
  ok(bad.status === 400, 'short justification rejected');
  const req = await api('POST', '/requisitions', { departmentId: deptId, designationId: desig.id, branchId, vacanciesCount: 3, justification: 'Smoke test expansion headcount', budgetApproved: true });
  ok(req.success && /^REQ-\d{4}-\d{4}$/.test(req.data.requisitionNo) && req.data.status === 'PENDING_HR', 'requisition created PENDING_HR', req);
  ok(req.data.department?.name && req.data.designation?.title, 'requisition hydrated with department / designation');
  const hr = await api('PATCH', `/requisitions/${req.data.id}/approve`, { status: 'APPROVED_HR' });
  ok(hr.data?.status === 'APPROVED_HR', 'HR approval');
  const mg = await api('PATCH', `/requisitions/${req.data.id}/approve`, { status: 'APPROVED_MANAGEMENT' });
  ok(mg.data?.status === 'APPROVED_MANAGEMENT', 'management approval');
  const rej = await api('PATCH', `/requisitions/${req.data.id}/approve`, { status: 'REJECTED' });
  ok(rej.status === 400, 'rejection without reason refused');
  const approved = await api('GET', '/requisitions?status=APPROVED_MANAGEMENT');
  ok(approved.data.some(r => r.id === req.data.id), 'approved requisition listed for circular linking');

  console.log('7.2 Circulars');
  const circ = await api('POST', '/circulars', {
    title: 'Smoke Test Officer', departmentId: deptId, designationId: desig.id, jobGradeId: gradeId, vacanciesCount: 3,
    applicationDeadline: '2027-12-31', requirements: '### Responsibilities & Context\nRun smoke tests well.', requisitionId: req.data.id,
    minCgpa: 2.5, maxAge: 40, minExperienceYears: 0, minDegree: 'Bachelor',
  });
  ok(circ.success && /^CIR-/.test(circ.data.circularNo) && circ.data.status === 'PUBLISHED', 'circular published', circ);
  const cid = circ.data.id;
  const upd = await api('PUT', `/circulars/${cid}`, { status: 'CLOSED' });
  ok(upd.data?.status === 'CLOSED', 'circular status toggle');
  await api('PUT', `/circulars/${cid}`, { status: 'PUBLISHED' });

  console.log('Candidates');
  const mk = (i, cgpa, dob) => api('POST', '/candidates', {
    circularId: cid, fullName: `Smoke Candidate ${i}`, email: `smoke${i}.${Date.now()}@test.local`, phone: '0500000000',
    dateOfBirth: dob, gender: 'MALE', district: 'Riyadh', highestDegree: 'Bachelor of Science', cgpa, experienceYears: 1,
  });
  const c1 = await mk(1, 3.6, '1998-01-01');
  const c2 = await mk(2, 3.1, '1997-05-05');
  const c3 = await mk(3, 2.0, '1999-01-01'); // below CGPA cutoff
  ok(c1.success && /^CAN-\d{4}-\d{5}$/.test(c1.data.trackingId), 'candidate enrolled with tracking ID', c1);
  ok(c1.data.circular?.designation?.title, 'candidate hydrated with circular.designation');
  const dup = await api('POST', '/candidates', { ...c1.data, circularId: cid, email: c1.data.email });
  ok(dup.status === 400, 'duplicate email per circular refused');

  console.log('7.3 Shortlisting');
  const sim = await api('GET', `/shortlisting?circularId=${cid}&minCgpa=2.5&maxAge=40`);
  ok(sim.data?.dryRun && sim.data.shortlistedCount === 2 && sim.data.disqualifiedCount === 1, 'dry run: 2 qualify, 1 disqualified', sim.data);
  const ex = await api('POST', '/shortlisting', { circularId: cid, minCgpa: 2.5, maxAge: 40 });
  ok(ex.data?.shortlistedCount === 2, 'execute shortlisting');
  const sl = await api('GET', `/candidates?circularId=${cid}&status=SHORTLISTED`);
  ok(sl.data.length === 2, 'two candidates SHORTLISTED');

  console.log('7.4 Exams');
  const hall = await api('POST', '/exam-halls', { hallName: `Smoke Hall ${Date.now()}`, centerLocation: 'Head Office Campus', roomNumber: '101', capacity: 40 });
  ok(hall.success && hall.data.id, 'exam hall created', hall);
  const sch = await api('POST', '/exam-schedules', { circularId: cid, hallId: hall.data.id, examType: 'WRITTEN', examDate: '2027-01-15', startTime: '10:00 AM', endTime: '12:00 PM', totalMarks: 100, passMarks: 50 });
  ok(sch.success && sch.data._count.admitCards === 2, 'exam scheduled, 2 admit cards generated', sch);
  const cards = await api('GET', `/exam-schedules/${sch.data.id}/admit-cards`);
  ok(cards.data.length === 2 && cards.data[0].rollNumber && cards.data[0].candidate?.fullName && cards.data[0].qrCodePayload, 'admit cards hydrated with candidate + QR payload');
  const printed = await api('PATCH', `/exam-schedules/${sch.data.id}/admit-cards`, { isPrinted: true });
  ok(printed.success, 'admit cards marked printed');
  const lists = await api('GET', '/exam-schedules');
  ok(lists.data.schedules.some(s => s.id === sch.data.id) && lists.data.halls.length > 0, 'schedules + halls listing');

  console.log('Tabulation');
  const res = await api('POST', '/exam-results', { examScheduleId: sch.data.id, results: [{ candidateId: c1.data.id, marksObtained: 82 }, { candidateId: c2.data.id, marksObtained: 41 }] });
  ok(res.data?.totalUploaded === 2, 'results uploaded');
  const rl = await api('GET', `/exam-results?examScheduleId=${sch.data.id}`);
  ok(rl.data[0].meritRank === 1 && rl.data[0].candidateId === c1.data.id && rl.data[0].isPassed && !rl.data[1].isPassed, 'merit ranking and pass/fail');
  const st1 = await api('GET', `/candidates/${c1.data.id}`);
  ok(st1.data.status === 'WRITTEN_PASSED', 'passed candidate moves to WRITTEN_PASSED');

  console.log('Viva');
  const board = await api('POST', '/viva-boards', { boardName: 'Smoke Viva Board', circularId: cid, vivaDate: '2027-02-01', vivaTime: '10:00 AM', venue: 'Board Room', vacancies: 1,
    members: [{ name: 'Chair Person', role: 'Board Chairman', designation: 'Director' }, { name: 'Tech Expert', role: 'Technical Expert' }] });
  ok(board.success && board.data.members.length === 2, 'viva board with 2 members', board);
  const att = await api('POST', '/viva-attendance', { candidateId: c1.data.id, vivaBoardId: board.data.id, attendanceStatus: 'PRESENT', queueStatus: 'INSIDE_BOARD' });
  ok(att.success, 'viva attendance recorded');
  const roster = await api('GET', `/viva-attendance?vivaBoardId=${board.data.id}`);
  const r1 = roster.data.find(r => r.candidateId === c1.data.id);
  ok(r1 && r1.attendanceStatus === 'PRESENT' && r1.queueStatus === 'INSIDE_BOARD' && r1.writtenMarks === 82, 'roster reflects attendance + written marks', r1);
  const badScore = await api('POST', '/viva-scores', { vivaBoardId: board.data.id, candidateId: c1.data.id, memberId: board.data.members[0].id, appearanceScore: 11, technicalScore: 10, communicationScore: 5 });
  ok(badScore.status === 400, 'out-of-range viva score refused');
  const sc = await api('POST', '/viva-scores', { vivaBoardId: board.data.id, candidateId: c1.data.id, memberId: board.data.members[0].id, appearanceScore: 8, technicalScore: 16, communicationScore: 8, remarks: 'Good' });
  ok(sc.data?.totalScore === 32, 'viva score 32/40 saved');
  const st2 = await api('GET', `/candidates/${c1.data.id}`);
  ok(st2.data.status === 'SELECTED', 'score >= 25 marks candidate SELECTED');
  const boards = await api('GET', '/viva-boards');
  ok(boards.data.find(b => b.id === board.data.id)?.scores?.length === 1, 'board lists submitted scores');
  const pub = await api('PATCH', '/viva-boards', { vivaBoardId: board.data.id, isPublished: true, selectedCandidateIds: [c1.data.id] });
  ok(pub.data?.isPublished === true, 'merit list published');

  console.log('Deployment & onboarding');
  const dep = await api('POST', '/deployments', { candidateId: c1.data.id, branchId, joiningDeadline: '2027-03-01' });
  ok(dep.success && /^DEP-/.test(dep.data.deploymentLetterNo) && dep.data.deploymentLetterText.includes('Smoke Candidate 1'), 'appointment letter generated', dep);
  ok(!/UDDIPAN/i.test(dep.data.deploymentLetterText), 'letter uses tenant branding, not Uddipan');
  const dep2 = await api('POST', '/deployments', { candidateId: c1.data.id, branchId, joiningDeadline: '2027-03-01' });
  ok(dep2.status === 409, 'duplicate deployment refused');
  const conv = await api('POST', `/deployments/${dep.data.id}/convert-to-employee`);
  ok(conv.success && conv.data.isConvertedToEmployee && conv.data.convertedEmployeeId, 'converted to employee', conv);
  if (conv.data?.convertedEmployeeId) created.employees.push(conv.data.convertedEmployeeId);
  const emp = db.prepare('SELECT first_name, last_name, status, department_id, designation_id FROM employees WHERE id = ?').get(conv.data?.convertedEmployeeId);
  ok(emp && emp.first_name === 'Smoke' && emp.status === 'ACTIVE' && emp.designation_id === desig.id, 'employee row exists in HR Employee Directory', emp);
  const conv2 = await api('POST', `/deployments/${dep.data.id}/convert-to-employee`);
  ok(conv2.status === 409, 'double conversion refused');

  console.log('Settings & RBAC');
  const rb = await api('GET', '/settings/rbac');
  ok(rb.data?.roles.length === 5 && rb.data.permissionsMatrix.length === 10 && rb.data.users.length > 0, 'RBAC settings payload');
  const as = await api('POST', '/settings/rbac', { action: 'ASSIGN_USER_ROLES', userId: admin.id, roleCodes: ['HQ_ADMIN', 'VIVA_BOARD_MEMBER'], scopeType: 'GLOBAL' });
  ok(as.success, 'assign roles');
  const vm = await api('POST', '/settings/rbac', { action: 'ASSIGN_VIVA_MEMBER', userId: admin.id, vivaBoardId: board.data.id, boardRole: 'Technical Expert' });
  ok(vm.success, 'assign viva member');
  const rv = await api('DELETE', `/settings/rbac?vivaBoardId=${board.data.id}&userId=${admin.id}`);
  ok(rv.success, 'revoke viva member');

  console.log('Archive / cancel rules');
  const delc = await api('DELETE', `/circulars/${cid}`);
  ok(delc.data?.archived, 'circular with applicants is archived, not deleted');
  const delr = await api('DELETE', `/requisitions/${req.data.id}`);
  ok(delr.data?.cancelled, 'requisition with circular is cancelled, not deleted');
  const delSch = await api('DELETE', `/exam-schedules/${sch.data.id}`);
  ok(delSch.success, 'exam schedule cancelled');

  console.log('Tenant isolation');
  const other = db.prepare(`SELECT id, email, role FROM users WHERE tenant_id = '336eaf82-a524-4b0a-9326-7197b1e5459e' LIMIT 1`).get();
  if (other) {
    const t2 = await new SignJWT({ userId: other.id, role: other.role, email: other.email, tenantId: '336eaf82-a524-4b0a-9326-7197b1e5459e' }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(key);
    const r = await fetch(`${BASE}/candidates/${c1.data.id}`, { headers: { Authorization: `Bearer ${t2}` } });
    ok(r.status === 404, 'other tenant cannot read candidate');
  }
} catch (e) {
  fail++;
  console.error('ERROR', e);
} finally {
  // Clean up everything this test created in the dev database.
  const t = TENANT;
  db.prepare(`DELETE FROM rec_circulars WHERE tenant_id = ? AND title = 'Smoke Test Officer'`).run(t);
  db.prepare(`DELETE FROM rec_requisitions WHERE tenant_id = ? AND justification = 'Smoke test expansion headcount'`).run(t);
  db.prepare(`DELETE FROM rec_exam_halls WHERE tenant_id = ? AND hall_name LIKE 'Smoke Hall %'`).run(t);
  db.prepare(`DELETE FROM rec_user_roles WHERE tenant_id = ? AND user_id = ?`).run(t, admin.id);
  db.prepare(`DELETE FROM rec_data_scopes WHERE tenant_id = ? AND user_id = ?`).run(t, admin.id);
  for (const id of created.employees) {
    for (const tbl of ['benefit_gratuity_members']) { try { db.prepare(`DELETE FROM ${tbl} WHERE employee_id = ?`).run(id); } catch {} }
    db.prepare('DELETE FROM employees WHERE id = ?').run(id);
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
