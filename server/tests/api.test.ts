import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edumanage-test-'));
process.env.DATABASE_PATH = path.join(tempDir, 'edumanage-test.sqlite');
process.env.SESSION_SECRET = 'test-session-secret-with-at-least-32-chars';

import { createApp } from '../index.ts';
import { closeDb, getDb, getDbPath } from '../db/database.ts';

let baseUrl = '';
let server: any;

test.before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function reqJson(urlPath: string, options: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, { ...options, headers });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : {} };
}

test('End-to-end Coaching Management API, Security, Rankings, WhatsApp & Reports', async () => {
  // 1. Health check & DATABASE_PATH verification
  assert.equal(getDbPath(), path.join(tempDir, 'edumanage-test.sqlite'));
  const health = await reqJson('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.database, 'connected');

  const devConfig = await reqJson('/api/auth/config');
  assert.equal(devConfig.status, 200);
  assert.equal(devConfig.data.demoMode, true);

  // 2. Teacher login requires exact 3 fields (Name + ID + Password)
  const badLogin = await reqJson('/api/auth/teacher/login', {
    method: 'POST',
    body: JSON.stringify({ teacherName: 'Wrong Name', teacherId: 'TCH-1001', password: 'teacher123' }),
  });
  assert.equal(badLogin.status, 401);

  const t1Login = await reqJson('/api/auth/teacher/login', {
    method: 'POST',
    body: JSON.stringify({ teacherName: 'Dr. Rajesh Sharma', teacherId: 'TCH-1001', password: 'teacher123' }),
  });
  assert.equal(t1Login.status, 200);
  const t1Token = t1Login.data.token as string;
  assert.ok(t1Token);

  // Teacher 2 login to verify strict multi-teacher isolation
  const t2Login = await reqJson('/api/auth/teacher/login', {
    method: 'POST',
    body: JSON.stringify({ teacherName: 'Prof. Ananya Verma', teacherId: 'TCH-1002', password: 'teacher123' }),
  });
  assert.equal(t2Login.status, 200);
  const t2Token = t2Login.data.token as string;

  // 3. Verify Teacher 1 dashboard & Teacher 2 isolation
  const t1Dash = await reqJson('/api/teacher/dashboard', {}, t1Token);
  assert.equal(t1Dash.status, 200);
  assert.equal(t1Dash.data.stats.totalBatches, 3);
  assert.equal(t1Dash.data.stats.totalStudents, 8);

  const t2Dash = await reqJson('/api/teacher/dashboard', {}, t2Token);
  assert.equal(t2Dash.status, 200);
  assert.equal(t2Dash.data.stats.totalBatches, 1);
  assert.equal(t2Dash.data.stats.totalStudents, 1);

  // Teacher 2 cannot fetch Teacher 1's student ID 1
  const crossFetch = await reqJson('/api/teacher/students/1', {}, t2Token);
  assert.equal(crossFetch.status, 404);

  // 4. Student login + RBAC enforcement (cannot access /api/teacher/*)
  const stuLogin = await reqJson('/api/auth/student/login', {
    method: 'POST',
    body: JSON.stringify({ studentName: 'Aarav Patel', studentId: 'STU-2026-001', password: 'student123' }),
  });
  assert.equal(stuLogin.status, 200);
  const stuToken = stuLogin.data.token as string;

  const forbiddenTeacherCall = await reqJson('/api/teacher/students', {}, stuToken);
  assert.equal(forbiddenTeacherCall.status, 403);

  const stuDash = await reqJson('/api/student/dashboard', {}, stuToken);
  assert.equal(stuDash.status, 200);
  assert.equal(stuDash.data.profile.student_id, 'STU-2026-001');
  assert.ok(stuDash.data.attendance.percentage > 0);

  // 5. Fair tie-handling ranking check on seeded Calculus Mid-Term (Aarav 95, Priya 95 -> both #1 tied, Sneha 84 -> #3)
  const rankings = await reqJson('/api/teacher/rankings?batchId=1', {}, t1Token);
  assert.equal(rankings.status, 200);
  const calcSnapshot = rankings.data.examSnapshot;
  assert.equal(calcSnapshot[0].rank_position, 1);
  assert.equal(calcSnapshot[0].is_tied, 1);
  assert.equal(calcSnapshot[1].rank_position, 1);
  assert.equal(calcSnapshot[1].is_tied, 1);
  assert.equal(calcSnapshot[2].rank_position, 3);

  // 6. Batch & Student creation + Attendance + Exam creation & grading
  const newBatch = await reqJson(
    '/api/teacher/batches',
    {
      method: 'POST',
      body: JSON.stringify({ name: 'Olympiad Elite', subjects: 'Math', monthlyFee: 4000 }),
    },
    t1Token
  );
  assert.equal(newBatch.status, 201);
  const newBatchId = newBatch.data.batch.id;

  const newStu = await reqJson(
    '/api/teacher/students',
    {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Neha Verma',
        password: 'pass1234',
        phone: '+919900112233',
        guardianPhone: '+919900112244',
        batchId: newBatchId,
        admissionDate: '2026-12-01',
        totalCourseFee: 48000,
        monthlyFee: 4000,
      }),
    },
    t1Token
  );
  assert.equal(newStu.status, 201);

  // 7. WhatsApp Automatic Check (>2 consecutive unpaid months + consent + duplicate prevention)
  const wa1 = await reqJson('/api/teacher/whatsapp/check', { method: 'POST', body: JSON.stringify({}) }, t1Token);
  assert.equal(wa1.status, 200);
  // Seeded: Rohan Kulkarni (3+ unpaid, consent=1), Ishita Roy (3 unpaid, consent=1), Kabir Joshi (3 unpaid, consent=0)
  assert.equal(wa1.data.result.eligibleOverdueCount, 3);
  assert.equal(wa1.data.result.simulatedCount, 2);
  assert.equal(wa1.data.result.skippedNoConsentCount, 1);

  // Second run immediately after must prevent duplicate reminders
  const wa2 = await reqJson('/api/teacher/whatsapp/check', { method: 'POST', body: JSON.stringify({}) }, t1Token);
  assert.equal(wa2.status, 200);
  assert.equal(wa2.data.result.simulatedCount, 0);
  assert.equal(wa2.data.result.skippedDuplicateCount, 2);

  // 8. Partial payment recording
  const payRes = await reqJson(
    '/api/teacher/fees/payments',
    {
      method: 'POST',
      body: JSON.stringify({
        studentId: 3, // Rohan Kulkarni
        amount: 2500,
        paymentDate: '2026-12-17',
        paymentMethod: 'UPI',
        note: 'Partial installment',
      }),
    },
    t1Token
  );
  assert.equal(payRes.status, 201);
  assert.ok(payRes.data.payment.receiptNo.startsWith('RCPT-'));

  // 9. PDF Report Card, Analytics PDF, and Excel (.xlsx) binary exports
  const pdfCardRes = await fetch(`${baseUrl}/api/student/report-card/pdf`, {
    headers: { Authorization: `Bearer ${stuToken}` },
  });
  assert.equal(pdfCardRes.status, 200);
  const pdfBuf = Buffer.from(await pdfCardRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');

  const analyticsPdfRes = await fetch(`${baseUrl}/api/teacher/analytics/export/pdf`, {
    headers: { Authorization: `Bearer ${t1Token}` },
  });
  assert.equal(analyticsPdfRes.status, 200);
  const aPdfBuf = Buffer.from(await analyticsPdfRes.arrayBuffer());
  assert.equal(aPdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');

  const excelRes = await fetch(`${baseUrl}/api/teacher/analytics/export/excel`, {
    headers: { Authorization: `Bearer ${t1Token}` },
  });
  assert.equal(excelRes.status, 200);
  const xlsxBuf = Buffer.from(await excelRes.arrayBuffer());
  assert.equal(xlsxBuf.subarray(0, 2).toString('utf8'), 'PK');

  // 10. Database SQLite Backup Snapshot & JSON Export/Restore
  const snapRes = await reqJson('/api/teacher/backups/snapshot', { method: 'POST' }, t1Token);
  assert.equal(snapRes.status, 200);
  assert.ok(snapRes.data.sizeBytes > 0);

  const jsonExport = await reqJson('/api/teacher/backups/export-json', {}, t1Token);
  assert.equal(jsonExport.status, 200);
  assert.equal(jsonExport.data.version, '1.0');
  assert.ok(Array.isArray(jsonExport.data.students));

  const restoreRes = await reqJson(
    '/api/teacher/backups/restore-json',
    { method: 'POST', body: JSON.stringify(jsonExport.data) },
    t1Token
  );
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.data.ok, true);

  // 11. Fetch restored batch & student IDs, then verify Attendance + Exam creation & grading
  const batchesAfterRestore = await reqJson('/api/teacher/batches', {}, t1Token);
  const restoredBatch = batchesAfterRestore.data.batches.find((b: any) => b.name === 'Olympiad Elite');
  assert.ok(restoredBatch, 'Restored batch Olympiad Elite should exist');
  const restoredBatchId = restoredBatch.id;

  const studentsAfterRestore = await reqJson('/api/teacher/students?search=Neha', {}, t1Token);
  const restoredStudent = studentsAfterRestore.data.students.find((s: any) => s.full_name === 'Neha Verma');
  assert.ok(restoredStudent, 'Restored student Neha Verma should exist');
  const restoredStudentId = restoredStudent.id;

  const attRes = await reqJson(
    '/api/teacher/attendance/bulk',
    {
      method: 'POST',
      body: JSON.stringify({
        date: '2026-12-17',
        entries: [{ studentId: restoredStudentId, status: 'Present', remarks: 'On time' }],
      }),
    },
    t1Token
  );
  assert.equal(attRes.status, 200);

  const testCreate = await reqJson(
    '/api/teacher/tests',
    {
      method: 'POST',
      body: JSON.stringify({
        batchId: restoredBatchId,
        name: 'Olympiad Diagnostic',
        subject: 'Math',
        testDate: '2026-12-17',
        maxMarks: 50,
      }),
    },
    t1Token
  );
  assert.equal(testCreate.status, 201);
  const createdTestId = testCreate.data.test.id;

  const marksSave = await reqJson(
    `/api/teacher/tests/${createdTestId}/marks`,
    {
      method: 'POST',
      body: JSON.stringify({
        entries: [{ studentId: restoredStudentId, marksObtained: 47, remarks: 'Strong start' }],
      }),
    },
    t1Token
  );
  assert.equal(marksSave.status, 200);

  // 12. Production mode disables demo credentials & preserves DB across restarts without overwriting data
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const prodConfig = await reqJson('/api/auth/config');
  assert.equal(prodConfig.status, 200);
  assert.equal(prodConfig.data.demoMode, false);

  closeDb();
  const reopenedDb = getDb();
  const persistedBatch = reopenedDb
    .prepare('SELECT name FROM batches WHERE id = ?')
    .get(restoredBatchId) as { name: string } | undefined;
  assert.equal(persistedBatch?.name, 'Olympiad Elite');
  process.env.NODE_ENV = prevNodeEnv;
});
