import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edumanage-test-'));
process.env.DATABASE_PATH = path.join(tempDir, 'edumanage-test.sqlite');
process.env.SESSION_SECRET = 'test-session-secret-with-at-least-32-chars';

import { createApp } from '../index.ts';
import { closeDb, getDb, getDbPath } from '../db/database.ts';
import { handler as netlifyApiHandler, normalizeNetlifyEvent } from '../../netlify/functions/api.ts';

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

  // 7. WhatsApp Automatic Check (>= 1 consecutive unpaid month + consent + duplicate prevention)
  const wa1 = await reqJson('/api/teacher/whatsapp/check', { method: 'POST', body: JSON.stringify({}) }, t1Token);
  assert.equal(wa1.status, 200);
  // Seeded + Neha Verma (1 unpaid month):
  // Priya Nair (1m, consent=1), Rohan Kulkarni (4m, consent=1), Sneha Gupta (2m, consent=1),
  // Ishita Roy (3m, consent=1), Kabir Joshi (3m, consent=0), Neha Verma (1m, consent=1)
  assert.equal(wa1.data.result.eligibleOverdueCount, 6);
  assert.equal(wa1.data.result.simulatedCount, 5);
  assert.equal(wa1.data.result.skippedNoConsentCount, 1);
  // Explicitly verify student with 1 consecutive unpaid month (Priya Nair & Neha Verma) qualified
  assert.ok(
    wa1.data.result.logsCreated.some((l: any) => l.studentCode === 'STU-2026-002' && l.status === 'simulated'),
    'Student with 1 consecutive unpaid month (Priya Nair) must qualify for WhatsApp reminder'
  );
  assert.ok(
    wa1.data.result.logsCreated.some((l: any) => l.studentName === 'Neha Verma' && l.status === 'simulated'),
    'Newly enrolled student with 1 consecutive unpaid month (Neha Verma) must qualify for WhatsApp reminder'
  );

  // Second run immediately after must prevent duplicate reminders
  const wa2 = await reqJson('/api/teacher/whatsapp/check', { method: 'POST', body: JSON.stringify({}) }, t1Token);
  assert.equal(wa2.status, 200);
  assert.equal(wa2.data.result.simulatedCount, 0);
  assert.equal(wa2.data.result.skippedDuplicateCount, 5);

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
  const reopenedDb = await getDb();
  const persistedBatch = await reopenedDb.queryOne<{ name: string }>(
    'SELECT name FROM batches WHERE id = ?',
    restoredBatchId
  );
  assert.equal(persistedBatch?.name, 'Olympiad Elite');
  process.env.NODE_ENV = prevNodeEnv;

  // 13. WhatsApp Meta Cloud API Template, International Phone Validation, Safe Test Mode, Rejection & Retry (Mock Server - zero real sends)
  const capturedPayloads: Array<{ to: string; body: any; auth: string }> = [];
  let mockShouldReject = true;
  const mockMetaServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
    });
    req.on('end', () => {
      const parsedBody = raw ? JSON.parse(raw) : {};
      capturedPayloads.push({
        to: parsedBody.to,
        body: parsedBody,
        auth: String(req.headers.authorization || ''),
      });
      res.setHeader('Content-Type', 'application/json');
      if (mockShouldReject) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { message: 'Template parameter mismatch', code: 132000 } }));
      } else {
        res.statusCode = 200;
        res.end(JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.mock.accepted.123' }] }));
      }
    });
  });

  await new Promise<void>((resolve) => mockMetaServer.listen(0, '127.0.0.1', () => resolve()));
  const mockPort = (mockMetaServer.address() as any).port;
  process.env.WHATSAPP_API_BASE_URL = `http://127.0.0.1:${mockPort}`;

  try {
    // Configure teacher-scoped Meta credentials + custom template + Safe Test Mode allowlisting ONLY Rohan (+919820334400)
    const secretToken = 'EAAG_NEVER_EXPOSE_TEST_SECRET_TOKEN_XYZ';
    const saveCfg = await reqJson(
      '/api/teacher/whatsapp/settings',
      {
        method: 'PUT',
        body: JSON.stringify({
          enabled: true,
          phoneNumberId: '10998877665544',
          businessAccountId: '20998877665544',
          accessToken: secretToken,
          templateName: 'coaching_fee_notice',
          templateLanguage: 'en_US',
          safeTestMode: true,
          testAllowlistPhones: '+919820334400',
          autoCheckEnabled: true,
        }),
      },
      t1Token
    );
    assert.equal(saveCfg.status, 200);
    // Ensure access token and full phoneNumberId are never exposed in API responses
    assert.equal(JSON.stringify(saveCfg.data).includes(secretToken), false);
    assert.equal(saveCfg.data.settings.hasAccessToken, true);
    assert.equal(saveCfg.data.settings.phoneNumberId, '***5544');
    assert.equal(saveCfg.data.settings.templateName, 'coaching_fee_notice');
    assert.equal(saveCfg.data.settings.templateLanguage, 'en_US');
    assert.equal(saveCfg.data.settings.safeTestMode, true);

    const getCfg = await reqJson('/api/teacher/whatsapp/settings', {}, t1Token);
    assert.equal(getCfg.status, 200);
    assert.equal(JSON.stringify(getCfg.data).includes(secretToken), false);
    assert.equal(getCfg.data.settings.providerMode, 'meta_cloud_api');

    // Run check with forceResend=true while mock Meta API rejects:
    // - Rohan (+919820334400) is allowlisted -> calls mock Meta -> rejected -> MUST be logged as 'failed', NEVER 'sent'
    // - Priya (1m), Sneha (2m), Ishita (3m), Neha (1m) are NOT allowlisted -> Safe Test Mode simulates safely WITHOUT calling mock Meta
    // - Kabir (consent=0) -> skipped_no_consent
    const waMockReject = await reqJson(
      '/api/teacher/whatsapp/check',
      { method: 'POST', body: JSON.stringify({ forceResend: true }) },
      t1Token
    );
    assert.equal(waMockReject.status, 200);
    assert.equal(waMockReject.data.result.sentCount, 0);
    assert.equal(waMockReject.data.result.failedCount, 1);
    assert.equal(waMockReject.data.result.simulatedCount, 4);
    assert.equal(waMockReject.data.result.skippedNoConsentCount, 1);

    assert.equal(capturedPayloads.length, 1);
    assert.equal(capturedPayloads[0].to, '919820334400');
    assert.equal(capturedPayloads[0].body.type, 'template');
    assert.equal(capturedPayloads[0].body.template.name, 'coaching_fee_notice');
    assert.equal(capturedPayloads[0].body.template.language.code, 'en_US');
    assert.equal(capturedPayloads[0].body.template.components[0].parameters.length, 4);
    assert.ok(capturedPayloads[0].body.template.components[0].parameters[0].text.includes('Rohan Kulkarni'));
    assert.ok(capturedPayloads[0].body.template.components[0].parameters[3].text.includes('Dr. Rajesh Sharma'));

    // Find failed log and verify retry works when Meta accepts
    const logsAfterFail = await reqJson('/api/teacher/whatsapp/logs', {}, t1Token);
    const failedLog = logsAfterFail.data.logs.find((l: any) => l.status === 'failed');
    assert.ok(failedLog, 'Failed Meta API attempt must be logged as failed');
    assert.equal(failedLog.http_status, 400);
    assert.ok(failedLog.error_message.includes('132000'));
    assert.equal(JSON.stringify(logsAfterFail.data).includes(secretToken), false);

    mockShouldReject = false;
    const retryRes = await reqJson(`/api/teacher/whatsapp/logs/${failedLog.id}/retry`, { method: 'POST' }, t1Token);
    assert.equal(retryRes.status, 200);
    assert.equal(retryRes.data.result.status, 'sent');
    assert.equal(retryRes.data.result.messageId, 'wamid.mock.accepted.123');

    // Verify invalid international phone format is rejected before calling Meta API
    const badPhoneStu = await reqJson(
      '/api/teacher/students',
      {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'Invalid Phone Student',
          password: 'pass1234',
          phone: '+919900112200',
          guardianPhone: '9876543210', // missing +country code
          guardianWhatsappConsent: true,
          batchId: restoredBatchId,
          admissionDate: '2026-09-01',
          totalCourseFee: 36000,
          monthlyFee: 3000, // creates 1 unpaid due for current month -> triggers >= 1 check
        }),
      },
      t1Token
    );
    assert.equal(badPhoneStu.status, 201);

    const beforeCount = capturedPayloads.length;
    const badPhoneCheck = await reqJson('/api/teacher/whatsapp/check', { method: 'POST', body: JSON.stringify({}) }, t1Token);
    assert.equal(badPhoneCheck.status, 200);
    assert.equal(badPhoneCheck.data.result.failedCount, 1);
    // Meta mock server must NOT have been called for invalid phone
    assert.equal(capturedPayloads.length, beforeCount);
  } finally {
    delete process.env.WHATSAPP_API_BASE_URL;
    await new Promise<void>((resolve) => mockMetaServer.close(() => resolve()));
  }

  // 14. Netlify Functions Express wrapper verification
  const normalized = normalizeNetlifyEvent({
    rawUrl: 'https://example.netlify.app/.netlify/functions/api/health',
    rawQuery: '',
    path: '/.netlify/functions/api/health',
    httpMethod: 'GET',
    headers: { host: 'example.netlify.app' },
    multiValueHeaders: {},
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    body: null,
    isBase64Encoded: false,
  });
  assert.equal(normalized.path, '/api/health');

  const netlifyRes = await netlifyApiHandler(
    {
      rawUrl: 'https://example.netlify.app/.netlify/functions/api/health',
      rawQuery: '',
      path: '/.netlify/functions/api/health',
      httpMethod: 'GET',
      headers: { host: 'example.netlify.app' },
      multiValueHeaders: {},
      queryStringParameters: null,
      multiValueQueryStringParameters: null,
      body: null,
      isBase64Encoded: false,
      requestContext: { identity: { sourceIp: '127.0.0.1' } },
    } as any,
    {} as any
  );
  assert.ok(netlifyRes);
  assert.equal(netlifyRes.statusCode, 200);
  const netlifyBody = JSON.parse(String(netlifyRes.body || '{}'));
  assert.equal(netlifyBody.status, 'ok');
  assert.equal(netlifyBody.database, 'connected');
  assert.equal(netlifyBody.databaseMode, 'local_sqlite');
});
