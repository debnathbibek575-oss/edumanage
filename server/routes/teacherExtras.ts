import { Router } from 'express';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { backup as sqliteBackup } from 'node:sqlite';
import { getBackupsDir, getDb, withTransaction } from '../db/database.ts';
import { requireTeacher } from '../middleware/auth.ts';
import { logActivity } from '../services/activity.ts';
import {
  getSingleStudentFeeDetail,
  getTeacherStudentFeeSummaries,
  recordStudentPayment,
  syncOverdueStatuses,
} from '../services/fees.ts';
import {
  getTeacherWhatsAppPublicSettings,
  retryWhatsAppLog,
  runAutomaticWhatsAppCheck,
  validateInternationalPhone,
} from '../services/whatsapp.ts';
import {
  generateAnalyticsExcelBuffer,
  generateAnalyticsPdfBuffer,
  generateStudentReportCardData,
  generateStudentReportCardPdfBuffer,
} from '../services/reports.ts';

const router = Router();
router.use(requireTeacher);

// ==========================================
// 9. FEES MANAGEMENT
// ==========================================
router.get('/fees/summary', (req, res) => {
  const teacherId = req.user!.teacherId;
  const batchId = req.query.batchId ? Number(req.query.batchId) : undefined;
  const statusFilter = req.query.status ? String(req.query.status) : undefined;

  let summaries = getTeacherStudentFeeSummaries(teacherId, batchId);
  if (statusFilter && ['Paid', 'Pending', 'Overdue'].includes(statusFilter)) {
    summaries = summaries.filter((s) => s.currentStatus === statusFilter);
  }

  const totals = {
    totalCollected: summaries.reduce((a, b) => a + b.totalPaid, 0),
    totalPending: summaries.reduce((a, b) => a + b.pendingAmount, 0),
    totalOverdue: summaries.reduce((a, b) => a + b.overdueAmount, 0),
    overdueStudentsCount: summaries.filter((s) => s.currentStatus === 'Overdue').length,
    eligibleWhatsappCount: summaries.filter((s) => s.consecutiveUnpaidMonths >= 1 && s.pendingAmount > 0).length,
  };

  res.json({ summaries, totals });
});

router.get('/fees/student/:studentId', (req, res) => {
  const teacherId = req.user!.teacherId;
  const studentId = Number(req.params.studentId);
  const db = getDb();
  const stu = db.prepare('SELECT id FROM students WHERE id = ? AND teacher_id = ?').get(studentId, teacherId);
  if (!stu) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  const detail = getSingleStudentFeeDetail(teacherId, studentId);
  res.json(detail);
});

router.post('/fees/dues/generate', (req, res) => {
  const schema = z.object({
    billingMonth: z.string().regex(/^\d{4}-\d{2}$/, 'Billing month must be YYYY-MM'),
    batchId: z.coerce.number().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid billing month' });
    return;
  }

  const teacherId = req.user!.teacherId;
  const db = getDb();
  const { billingMonth, batchId } = parsed.data;
  const today = new Date().toISOString().slice(0, 10);

  const students = (
    batchId
      ? db.prepare('SELECT id, monthly_fee, fee_due_day FROM students WHERE teacher_id = ? AND batch_id = ?').all(teacherId, batchId)
      : db.prepare('SELECT id, monthly_fee, fee_due_day FROM students WHERE teacher_id = ?').all(teacherId)
  ) as Array<{ id: number; monthly_fee: number; fee_due_day: number }>;

  let created = 0;
  withTransaction(db, () => {
    const existsStmt = db.prepare('SELECT id FROM fee_dues WHERE student_id = ? AND billing_month = ?');
    const insStmt = db.prepare(
      `INSERT INTO fee_dues (teacher_id, student_id, billing_month, due_date, amount_due, amount_paid, status)
       VALUES (?, ?, ?, ?, ?, 0, ?)`
    );

    for (const s of students) {
      if (s.monthly_fee <= 0) continue;
      if (existsStmt.get(s.id, billingMonth)) continue;
      const dueDay = String(s.fee_due_day || 10).padStart(2, '0');
      const dueDate = `${billingMonth}-${dueDay}`;
      insStmt.run(teacherId, s.id, billingMonth, dueDate, s.monthly_fee, dueDate < today ? 'Overdue' : 'Pending');
      created++;
    }
  });

  syncOverdueStatuses(teacherId);
  logActivity(teacherId, 'teacher', req.user!.name, 'FEES_GENERATED', `Generated ${created} monthly fee dues for ${billingMonth}.`);
  res.json({ ok: true, created });
});

router.post('/fees/payments', async (req, res) => {
  const schema = z.object({
    studentId: z.coerce.number(),
    amount: z.coerce.number().positive('Payment amount must be greater than zero'),
    paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid YYYY-MM-DD payment date required'),
    paymentMethod: z.string().trim().min(2).default('Cash'),
    feeDueId: z.coerce.number().nullable().optional(),
    note: z.string().trim().optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment input' });
    return;
  }

  const teacherId = req.user!.teacherId;
  const db = getDb();
  const d = parsed.data;
  const stu = db
    .prepare('SELECT id, full_name FROM students WHERE id = ? AND teacher_id = ?')
    .get(d.studentId, teacherId) as { id: number; full_name: string } | undefined;

  if (!stu) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const payment = recordStudentPayment({
    teacherId,
    studentId: d.studentId,
    amount: d.amount,
    paymentDate: d.paymentDate,
    paymentMethod: d.paymentMethod,
    feeDueId: d.feeDueId ?? null,
    note: d.note,
  });

  logActivity(
    teacherId,
    'teacher',
    req.user!.name,
    'FEE_RECORDED',
    `Recorded ₹${d.amount.toLocaleString('en-IN')} payment from ${stu.full_name} (${payment.receiptNo}).`
  );

  res.status(201).json({ ok: true, payment });
});

router.put('/fees/dues/:dueId/mark-paid', (req, res) => {
  const dueId = Number(req.params.dueId);
  const teacherId = req.user!.teacherId;
  const db = getDb();

  const due = db
    .prepare(
      `SELECT fd.*, s.full_name
       FROM fee_dues fd
       JOIN students s ON s.id = fd.student_id
       WHERE fd.id = ? AND fd.teacher_id = ?`
    )
    .get(dueId, teacherId) as
    | { id: number; student_id: number; billing_month: string; amount_due: number; amount_paid: number; full_name: string }
    | undefined;

  if (!due) {
    res.status(404).json({ error: 'Fee record not found' });
    return;
  }

  const remaining = Math.max(0, due.amount_due - due.amount_paid);
  if (remaining === 0) {
    res.json({ ok: true, message: 'Already paid' });
    return;
  }

  const payment = recordStudentPayment({
    teacherId,
    studentId: due.student_id,
    amount: remaining,
    paymentDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'Cash',
    feeDueId: due.id,
    note: `Marked Paid for ${due.billing_month}`,
  });

  logActivity(
    teacherId,
    'teacher',
    req.user!.name,
    'FEE_MARKED_PAID',
    `Marked ${due.billing_month} fee as Paid for ${due.full_name} (₹${remaining}).`
  );
  res.json({ ok: true, payment });
});

router.get('/fees/collections', (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = getDb();

  const monthlyCollections = db
    .prepare(
      `SELECT substr(payment_date, 1, 7) as month, SUM(amount) as collected, COUNT(*) as transactions
       FROM fee_payments
       WHERE teacher_id = ?
       GROUP BY substr(payment_date, 1, 7)
       ORDER BY month ASC`
    )
    .all(teacherId);

  const recentPayments = db
    .prepare(
      `SELECT fp.*, s.student_id as student_code, s.full_name, COALESCE(b.name, 'Unassigned') as batch_name
       FROM fee_payments fp
       JOIN students s ON s.id = fp.student_id
       LEFT JOIN batches b ON b.id = s.batch_id
       WHERE fp.teacher_id = ?
       ORDER BY fp.payment_date DESC, fp.id DESC
       LIMIT 30`
    )
    .all(teacherId);

  res.json({ monthlyCollections, recentPayments });
});

// ==========================================
// 10. WHATSAPP GUARDIAN REMINDERS
// ==========================================
router.get('/whatsapp/settings', (req, res) => {
  const teacherId = req.user!.teacherId;
  res.json({
    settings: getTeacherWhatsAppPublicSettings(teacherId),
  });
});

router.put('/whatsapp/settings', (req, res) => {
  const schema = z.object({
    enabled: z.boolean().default(true),
    phoneNumberId: z.string().trim().optional(),
    businessAccountId: z.string().trim().optional(),
    accessToken: z.string().trim().optional(),
    templateName: z
      .string()
      .trim()
      .min(1, 'Template name is required')
      .regex(/^[a-z0-9_]+$/, 'Meta template name must use lowercase letters, numbers, and underscores only')
      .default('fee_payment_reminder'),
    templateLanguage: z
      .string()
      .trim()
      .min(2, 'Template language code is required (e.g. en or en_US)')
      .regex(/^[a-z]{2}(_[A-Z]{2})?$/, 'Language code must match Meta format (e.g. en, en_US, hi)')
      .default('en'),
    safeTestMode: z.boolean().default(false),
    testAllowlistPhones: z.string().trim().optional().default(''),
    autoCheckEnabled: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid WhatsApp settings' });
    return;
  }

  const d = parsed.data;
  if (d.testAllowlistPhones) {
    const entries = d.testAllowlistPhones
      .split(/[,;\n]/)
      .map((x) => x.trim())
      .filter(Boolean);
    for (const phone of entries) {
      const check = validateInternationalPhone(phone);
      if (!check.valid) {
        res.status(400).json({ error: `Test allowlist error: ${check.error}` });
        return;
      }
    }
  }

  const teacherId = req.user!.teacherId;
  const db = getDb();
  const existing = db
    .prepare('SELECT phone_number_id, business_account_id, access_token FROM whatsapp_settings WHERE teacher_id = ?')
    .get(teacherId) as
    | { phone_number_id: string; business_account_id: string; access_token: string }
    | undefined;

  const finalPhoneNumberId =
    d.phoneNumberId !== undefined && d.phoneNumberId !== '' && !d.phoneNumberId.startsWith('***')
      ? d.phoneNumberId
      : existing?.phone_number_id || '';
  const finalBusinessId =
    d.businessAccountId !== undefined && d.businessAccountId !== '' && !d.businessAccountId.startsWith('***')
      ? d.businessAccountId
      : existing?.business_account_id || '';
  const finalToken =
    d.accessToken !== undefined && d.accessToken !== '' ? d.accessToken : existing?.access_token || '';

  db.prepare(
    `INSERT INTO whatsapp_settings (
       teacher_id, enabled, phone_number_id, business_account_id, access_token,
       template_name, template_language, safe_test_mode, test_allowlist_phones, auto_check_enabled, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(teacher_id)
     DO UPDATE SET
       enabled = excluded.enabled,
       phone_number_id = excluded.phone_number_id,
       business_account_id = excluded.business_account_id,
       access_token = excluded.access_token,
       template_name = excluded.template_name,
       template_language = excluded.template_language,
       safe_test_mode = excluded.safe_test_mode,
       test_allowlist_phones = excluded.test_allowlist_phones,
       auto_check_enabled = excluded.auto_check_enabled,
       updated_at = datetime('now')`
  ).run(
    teacherId,
    d.enabled ? 1 : 0,
    finalPhoneNumberId,
    finalBusinessId,
    finalToken,
    d.templateName,
    d.templateLanguage,
    d.safeTestMode ? 1 : 0,
    d.testAllowlistPhones,
    d.autoCheckEnabled ? 1 : 0
  );

  res.json({ ok: true, settings: getTeacherWhatsAppPublicSettings(teacherId) });
});

router.get('/whatsapp/logs', (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = getDb();
  const logs = db
    .prepare(
      `SELECT wl.*, s.student_id as student_code, s.full_name as student_name
       FROM whatsapp_logs wl
       JOIN students s ON s.id = wl.student_id
       WHERE wl.teacher_id = ?
       ORDER BY wl.id DESC
       LIMIT 100`
    )
    .all(teacherId);

  res.json({ logs });
});

router.post('/whatsapp/check', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const forceResend = Boolean(req.body?.forceResend);
  try {
    const result = await runAutomaticWhatsAppCheck(teacherId, {
      forceResend,
      actorName: req.user!.name,
    });
    res.json({ result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to run WhatsApp check' });
  }
});

router.post('/whatsapp/logs/:id/retry', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const logId = Number(req.params.id);
  try {
    const result = await retryWhatsAppLog(teacherId, logId);
    res.json({ result });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Log not found' });
  }
});

// ==========================================
// 11. REPORT CARDS & ANALYTICS EXPORTS
// ==========================================
router.get('/report-cards/:studentId', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const studentId = Number(req.params.studentId);
  const data = await generateStudentReportCardData(teacherId, studentId);
  if (!data) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  res.json({ reportCard: data });
});

router.get('/report-cards/:studentId/pdf', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const studentId = Number(req.params.studentId);
  const pdf = await generateStudentReportCardPdfBuffer(teacherId, studentId);
  if (!pdf) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="ReportCard-Student-${studentId}.pdf"`);
  res.send(pdf);
});

router.get('/analytics', (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = getDb();

  const totalStudents = (db.prepare('SELECT COUNT(*) as c FROM students WHERE teacher_id = ?').get(teacherId) as { c: number }).c;
  const totalBatches = (db.prepare('SELECT COUNT(*) as c FROM batches WHERE teacher_id = ?').get(teacherId) as { c: number }).c;

  const batchDistribution = db
    .prepare(
      `SELECT b.name, b.batch_code, COUNT(s.id) as studentCount
       FROM batches b
       LEFT JOIN students s ON s.batch_id = b.id
       WHERE b.teacher_id = ?
       GROUP BY b.id`
    )
    .all(teacherId);

  const dailyAttendance = db
    .prepare(
      `SELECT attendance_date as date,
              SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) as present,
              SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) as absent,
              ROUND(AVG(CASE WHEN status = 'Present' THEN 100.0 ELSE 0.0 END), 1) as rate
       FROM attendance
       WHERE teacher_id = ?
       GROUP BY attendance_date
       ORDER BY attendance_date ASC
       LIMIT 14`
    )
    .all(teacherId);

  const monthlyAttendance = db
    .prepare(
      `SELECT substr(attendance_date, 1, 7) as month,
              ROUND(AVG(CASE WHEN status = 'Present' THEN 100.0 ELSE 0.0 END), 1) as rate,
              COUNT(*) as totalRecords
       FROM attendance
       WHERE teacher_id = ?
       GROUP BY substr(attendance_date, 1, 7)
       ORDER BY month ASC`
    )
    .all(teacherId);

  const testPerformanceTrends = db
    .prepare(
      `SELECT t.id, t.name as testName, t.subject, t.test_date as testDate, b.name as batchName,
              ROUND(AVG(tm.marks_obtained) * 100.0 / NULLIF(t.max_marks, 0), 1) as avgPercentage
       FROM tests t
       JOIN batches b ON b.id = t.batch_id
       JOIN test_marks tm ON tm.test_id = t.id
       WHERE t.teacher_id = ?
       GROUP BY t.id
       ORDER BY t.test_date ASC`
    )
    .all(teacherId);

  const studentImprovement = db
    .prepare(
      `SELECT dp.record_date as date,
              ROUND(AVG(dp.performance_score), 1) as avgDailyScore,
              ROUND(AVG(dp.participation_score) * 2, 1) as participationScaled
       FROM daily_performance dp
       WHERE dp.teacher_id = ?
       GROUP BY dp.record_date
       ORDER BY dp.record_date ASC`
    )
    .all(teacherId);

  const topPerformers = db
    .prepare(
      `SELECT s.id as studentId, s.student_id as studentCode, s.full_name as fullName,
              COALESCE(b.name, 'Unassigned') as batchName,
              ROUND(SUM(tm.marks_obtained) * 100.0 / NULLIF(SUM(t.max_marks), 0), 1) as percentage,
              COUNT(tm.id) as testsTaken
       FROM students s
       JOIN test_marks tm ON tm.student_id = s.id
       JOIN tests t ON t.id = tm.test_id
       LEFT JOIN batches b ON b.id = s.batch_id
       WHERE s.teacher_id = ?
       GROUP BY s.id
       ORDER BY percentage DESC
       LIMIT 6`
    )
    .all(teacherId);

  const monthlyFeeCollection = db
    .prepare(
      `SELECT substr(payment_date, 1, 7) as month, SUM(amount) as collected
       FROM fee_payments
       WHERE teacher_id = ?
       GROUP BY substr(payment_date, 1, 7)
       ORDER BY month ASC`
    )
    .all(teacherId);

  const feeSummaries = getTeacherStudentFeeSummaries(teacherId);
  const totalCollected = feeSummaries.reduce((a, b) => a + b.totalPaid, 0);
  const totalPendingFees = feeSummaries.reduce((a, b) => a + b.pendingAmount, 0);

  res.json({
    overview: {
      totalStudents,
      totalBatches,
      totalCollected,
      totalPendingFees,
    },
    batchDistribution,
    dailyAttendance,
    monthlyAttendance,
    testPerformanceTrends,
    studentImprovement,
    topPerformers,
    monthlyFeeCollection,
  });
});

router.get('/analytics/export/pdf', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const pdf = await generateAnalyticsPdfBuffer(teacherId);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="EduManage-Analytics-Report.pdf"`);
  res.send(pdf);
});

router.get('/analytics/export/excel', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const xlsx = await generateAnalyticsExcelBuffer(teacherId);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="EduManage-Coaching-Data.xlsx"`);
  res.send(xlsx);
});

// ==========================================
// 12. DATABASE BACKUP & RECOVERY
// ==========================================
router.get('/backups', (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = getDb();
  const logs = db
    .prepare('SELECT id, filename, backup_type, size_bytes, created_at FROM backup_logs WHERE teacher_id = ? ORDER BY id DESC LIMIT 20')
    .all(teacherId);
  res.json({ backups: logs });
});

router.post('/backups/snapshot', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = getDb();
  const backupsDir = getBackupsDir();
  fs.mkdirSync(backupsDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `edumanage-snapshot-T${teacherId}-${stamp}.db`;
  const destPath = path.join(backupsDir, filename);

  await sqliteBackup(db, destPath);
  const stats = fs.statSync(destPath);

  db.prepare(`INSERT INTO backup_logs (teacher_id, filename, backup_type, size_bytes) VALUES (?, ?, 'sqlite_snapshot', ?)`).run(
    teacherId,
    filename,
    stats.size
  );

  logActivity(teacherId, 'teacher', req.user!.name, 'DB_BACKUP', `Created SQLite database snapshot (${filename}).`);
  res.json({ ok: true, filename, sizeBytes: stats.size });
});

router.get('/backups/export-json', (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = getDb();

  const payload = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    teacherId,
    batches: db.prepare('SELECT * FROM batches WHERE teacher_id = ?').all(teacherId),
    students: db.prepare('SELECT * FROM students WHERE teacher_id = ?').all(teacherId),
    attendance: db.prepare('SELECT * FROM attendance WHERE teacher_id = ?').all(teacherId),
    tests: db.prepare('SELECT * FROM tests WHERE teacher_id = ?').all(teacherId),
    test_marks: db.prepare('SELECT * FROM test_marks WHERE teacher_id = ?').all(teacherId),
    daily_performance: db.prepare('SELECT * FROM daily_performance WHERE teacher_id = ?').all(teacherId),
    class_routines: db.prepare('SELECT * FROM class_routines WHERE teacher_id = ?').all(teacherId),
    notices: db.prepare('SELECT * FROM notices WHERE teacher_id = ?').all(teacherId),
    fee_dues: db.prepare('SELECT * FROM fee_dues WHERE teacher_id = ?').all(teacherId),
    fee_payments: db.prepare('SELECT * FROM fee_payments WHERE teacher_id = ?').all(teacherId),
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const filename = `edumanage-institute-backup-${new Date().toISOString().slice(0, 10)}.json`;

  db.prepare(`INSERT INTO backup_logs (teacher_id, filename, backup_type, size_bytes) VALUES (?, ?, 'json_export', ?)`).run(
    teacherId,
    filename,
    Buffer.byteLength(jsonStr, 'utf8')
  );

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(jsonStr);
});

router.post('/backups/restore-json', (req, res) => {
  const teacherId = req.user!.teacherId;
  const payload = req.body as {
    version?: string;
    batches?: any[];
    students?: any[];
    attendance?: any[];
    tests?: any[];
    test_marks?: any[];
    daily_performance?: any[];
    class_routines?: any[];
    notices?: any[];
    fee_dues?: any[];
    fee_payments?: any[];
  };

  if (!payload || payload.version !== '1.0' || !Array.isArray(payload.batches) || !Array.isArray(payload.students)) {
    res.status(400).json({ error: 'Invalid backup JSON structure.' });
    return;
  }

  const db = getDb();

  try {
    withTransaction(db, () => {
      // Clear only this teacher's scoped records and restore cleanly
      db.prepare('DELETE FROM fee_payments WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM fee_dues WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM notices WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM class_routines WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM daily_performance WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM ranking_snapshots WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM test_marks WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM tests WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM attendance WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM students WHERE teacher_id = ?').run(teacherId);
      db.prepare('DELETE FROM batches WHERE teacher_id = ?').run(teacherId);

      const batchIdMap = new Map<number, number>();
      const insBatch = db.prepare(
        `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee, description)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const b of payload.batches || []) {
        const r = insBatch.run(
          String(b.batch_code),
          teacherId,
          String(b.name),
          String(b.subjects || ''),
          String(b.schedule_summary || ''),
          Number(b.monthly_fee || 0),
          String(b.description || '')
        );
        batchIdMap.set(Number(b.id), Number(r.lastInsertRowid));
      }

      const studentIdMap = new Map<number, number>();
      const insStudent = db.prepare(
        `INSERT INTO students (student_id, teacher_id, batch_id, full_name, password_hash, phone, guardian_phone, guardian_whatsapp_consent, admission_date, total_course_fee, monthly_fee, fee_due_day)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of payload.students || []) {
        const mappedBatch = s.batch_id ? batchIdMap.get(Number(s.batch_id)) ?? null : null;
        const r = insStudent.run(
          String(s.student_id),
          teacherId,
          mappedBatch,
          String(s.full_name),
          String(s.password_hash),
          String(s.phone || ''),
          String(s.guardian_phone || ''),
          Number(s.guardian_whatsapp_consent ?? 1),
          String(s.admission_date),
          Number(s.total_course_fee || 0),
          Number(s.monthly_fee || 0),
          Number(s.fee_due_day || 10)
        );
        studentIdMap.set(Number(s.id), Number(r.lastInsertRowid));
      }

      const insAtt = db.prepare(
        `INSERT INTO attendance (teacher_id, batch_id, student_id, attendance_date, status, remarks)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const a of payload.attendance || []) {
        const sid = studentIdMap.get(Number(a.student_id));
        const bid = batchIdMap.get(Number(a.batch_id));
        if (sid && bid) insAtt.run(teacherId, bid, sid, String(a.attendance_date), String(a.status), String(a.remarks || ''));
      }

      const testIdMap = new Map<number, number>();
      const insTest = db.prepare(
        `INSERT INTO tests (teacher_id, batch_id, name, subject, test_date, max_marks, description)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const t of payload.tests || []) {
        const bid = batchIdMap.get(Number(t.batch_id));
        if (!bid) continue;
        const r = insTest.run(teacherId, bid, String(t.name), String(t.subject), String(t.test_date), Number(t.max_marks), String(t.description || ''));
        testIdMap.set(Number(t.id), Number(r.lastInsertRowid));
      }

      const insMark = db.prepare(
        `INSERT INTO test_marks (teacher_id, test_id, student_id, marks_obtained, remarks)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const m of payload.test_marks || []) {
        const tid = testIdMap.get(Number(m.test_id));
        const sid = studentIdMap.get(Number(m.student_id));
        if (tid && sid) insMark.run(teacherId, tid, sid, Number(m.marks_obtained), String(m.remarks || ''));
      }

      const insPerf = db.prepare(
        `INSERT INTO daily_performance (teacher_id, batch_id, student_id, record_date, homework_status, participation_score, performance_score, comments)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of payload.daily_performance || []) {
        const sid = studentIdMap.get(Number(p.student_id));
        const bid = p.batch_id ? batchIdMap.get(Number(p.batch_id)) ?? null : null;
        if (sid) insPerf.run(teacherId, bid, sid, String(p.record_date), String(p.homework_status), Number(p.participation_score), Number(p.performance_score), String(p.comments || ''));
      }

      const insRoutine = db.prepare(
        `INSERT INTO class_routines (teacher_id, batch_id, day_of_week, class_date, start_time, end_time, subject, instructor_name, room)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const cr of payload.class_routines || []) {
        const bid = batchIdMap.get(Number(cr.batch_id));
        if (bid) insRoutine.run(teacherId, bid, String(cr.day_of_week), String(cr.class_date || ''), String(cr.start_time), String(cr.end_time), String(cr.subject), String(cr.instructor_name), String(cr.room || 'Room 101'));
      }

      const insNotice = db.prepare(
        `INSERT INTO notices (teacher_id, batch_id, category, priority, title, content, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const n of payload.notices || []) {
        const bid = n.batch_id ? batchIdMap.get(Number(n.batch_id)) ?? null : null;
        insNotice.run(teacherId, bid, String(n.category), String(n.priority || 'Normal'), String(n.title), String(n.content), String(n.published_at || new Date().toISOString()));
      }

      const dueIdMap = new Map<number, number>();
      const insDue = db.prepare(
        `INSERT INTO fee_dues (teacher_id, student_id, billing_month, due_date, amount_due, amount_paid, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const d of payload.fee_dues || []) {
        const sid = studentIdMap.get(Number(d.student_id));
        if (sid) {
          const r = insDue.run(teacherId, sid, String(d.billing_month), String(d.due_date), Number(d.amount_due), Number(d.amount_paid), String(d.status));
          dueIdMap.set(Number(d.id), Number(r.lastInsertRowid));
        }
      }

      const insPay = db.prepare(
        `INSERT INTO fee_payments (teacher_id, student_id, fee_due_id, amount, payment_date, payment_method, receipt_no, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of payload.fee_payments || []) {
        const sid = studentIdMap.get(Number(p.student_id));
        const did = p.fee_due_id ? dueIdMap.get(Number(p.fee_due_id)) ?? null : null;
        if (sid) insPay.run(teacherId, sid, did, Number(p.amount), String(p.payment_date), String(p.payment_method || 'Cash'), String(p.receipt_no), String(p.note || ''));
      }
    });

    logActivity(teacherId, 'teacher', req.user!.name, 'DB_RESTORE', `Restored institute data from JSON backup.`);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed' });
  }
});

export default router;
