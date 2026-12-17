import { Router } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../db/database.ts';
import { requireTeacher } from '../middleware/auth.ts';
import { hashPassword } from '../utils/security.ts';
import { logActivity } from '../services/activity.ts';
import { getBatchCumulativeLeaderboard, recalculateTestRankings } from '../services/ranking.ts';
import { getTeacherStudentFeeSummaries } from '../services/fees.ts';

const router = Router();
router.use(requireTeacher);

// ==========================================
// 1. TEACHER DASHBOARD OVERVIEW
// ==========================================
router.get('/dashboard', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const today = new Date().toISOString().slice(0, 10);

  const [
    studentCountRow,
    batchCountRow,
    todayAttRow,
    upcomingTests,
    upcomingTestsCountRow,
    perfRowObj,
    feeSummaries,
    recentActivities,
    batchDistribution,
    attendanceTrendDesc,
  ] = await Promise.all([
    db.queryOne<{ c: number }>('SELECT COUNT(*) as c FROM students WHERE teacher_id = ?', teacherId),
    db.queryOne<{ c: number }>('SELECT COUNT(*) as c FROM batches WHERE teacher_id = ?', teacherId),
    db.queryOne<{ total_marked: number; present_count: number | null }>(
      `SELECT
         COUNT(*) as total_marked,
         SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) as present_count
       FROM attendance
       WHERE teacher_id = ? AND attendance_date = ?`,
      teacherId,
      today
    ),
    db.queryAll(
      `SELECT t.*, b.name as batch_name
       FROM tests t
       JOIN batches b ON b.id = t.batch_id
       WHERE t.teacher_id = ? AND t.test_date >= ?
       ORDER BY t.test_date ASC
       LIMIT 5`,
      teacherId,
      today
    ),
    db.queryOne<{ c: number }>('SELECT COUNT(*) as c FROM tests WHERE teacher_id = ? AND test_date >= ?', teacherId, today),
    db.queryOne<{ obtained: number; max_total: number }>(
      `SELECT
         COALESCE(SUM(tm.marks_obtained), 0) as obtained,
         COALESCE(SUM(t.max_marks), 0) as max_total
       FROM test_marks tm
       JOIN tests t ON t.id = tm.test_id
       WHERE tm.teacher_id = ?`,
      teacherId
    ),
    getTeacherStudentFeeSummaries(teacherId),
    db.queryAll(
      `SELECT id, actor_role, actor_name, action_type, description, created_at
       FROM activity_logs
       WHERE teacher_id = ?
       ORDER BY id DESC
       LIMIT 10`,
      teacherId
    ),
    db.queryAll(
      `SELECT b.name, b.batch_code, COUNT(s.id) as students
       FROM batches b
       LEFT JOIN students s ON s.batch_id = b.id
       WHERE b.teacher_id = ?
       GROUP BY b.id
       ORDER BY students DESC`,
      teacherId
    ),
    db.queryAll(
      `SELECT attendance_date as date,
              SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) as present,
              SUM(CASE WHEN status = 'Absent' THEN 1 ELSE 0 END) as absent
       FROM attendance
       WHERE teacher_id = ?
       GROUP BY attendance_date
       ORDER BY attendance_date DESC
       LIMIT 7`,
      teacherId
    ),
  ]);

  const studentCount = Number(studentCountRow?.c ?? 0);
  const batchCount = Number(batchCountRow?.c ?? 0);
  const todayAtt = todayAttRow || { total_marked: 0, present_count: 0 };
  const upcomingTestsCount = Number(upcomingTestsCountRow?.c ?? 0);
  const perfRow = perfRowObj || { obtained: 0, max_total: 0 };

  const averagePerformance =
    perfRow.max_total > 0 ? Number(((perfRow.obtained / perfRow.max_total) * 100).toFixed(1)) : 0;

  const totalFeesCollected = feeSummaries.reduce((acc, s) => acc + s.totalPaid, 0);
  const pendingFees = feeSummaries.reduce((acc, s) => acc + s.pendingAmount, 0);
  const overdueStudentsCount = feeSummaries.filter((s) => s.consecutiveUnpaidMonths >= 1 && s.pendingAmount > 0).length;
  const attendanceTrend = attendanceTrendDesc.reverse();

  res.json({
    stats: {
      totalStudents: studentCount,
      totalBatches: batchCount,
      todaysAttendance: {
        present: todayAtt.present_count || 0,
        totalMarked: todayAtt.total_marked || 0,
        percentage:
          todayAtt.total_marked > 0
            ? Number((((todayAtt.present_count || 0) / todayAtt.total_marked) * 100).toFixed(1))
            : 0,
      },
      upcomingTestsCount,
      averagePerformance,
      totalFeesCollected,
      pendingFees,
      overdueOverTwoMonthsCount: overdueStudentsCount,
    },
    upcomingTests,
    recentActivities,
    charts: {
      batchDistribution,
      attendanceTrend,
    },
  });
});

// ==========================================
// 2. BATCH MANAGEMENT
// ==========================================
const batchSchema = z.object({
  batchCode: z.string().trim().min(2).max(32).optional(),
  name: z.string().trim().min(2, 'Batch name is required'),
  subjects: z.string().trim().min(1, 'At least one subject is required'),
  scheduleSummary: z.string().trim().optional().default(''),
  monthlyFee: z.coerce.number().min(0).default(0),
  description: z.string().trim().optional().default(''),
});

router.get('/batches', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = await getDb();

  const batches = await db.queryAll(
    `SELECT b.*,
            (SELECT COUNT(*) FROM students s WHERE s.batch_id = b.id AND s.teacher_id = b.teacher_id) as student_count,
            (SELECT ROUND(AVG(CASE WHEN a.status = 'Present' THEN 100.0 ELSE 0.0 END), 1)
             FROM attendance a WHERE a.batch_id = b.id AND a.teacher_id = b.teacher_id) as avg_attendance,
            (SELECT ROUND(SUM(tm.marks_obtained) * 100.0 / NULLIF(SUM(t.max_marks), 0), 1)
             FROM test_marks tm JOIN tests t ON t.id = tm.test_id
             WHERE t.batch_id = b.id AND t.teacher_id = b.teacher_id) as avg_performance
     FROM batches b
     WHERE b.teacher_id = ?
     ORDER BY b.created_at DESC, b.id DESC`,
    teacherId
  );

  res.json({ batches });
});

router.post('/batches', async (req, res) => {
  const parsed = batchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch payload' });
    return;
  }

  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const data = parsed.data;
  const batchCode = (data.batchCode && data.batchCode.length >= 2
    ? data.batchCode
    : `BCH-${Math.floor(1000 + Math.random() * 9000)}`
  ).toUpperCase();

  const exists = await db.queryOne('SELECT id FROM batches WHERE UPPER(batch_code) = UPPER(?)', batchCode);
  if (exists) {
    res.status(409).json({ error: `Batch ID "${batchCode}" already exists.` });
    return;
  }

  const info = await db.run(
    `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee, description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    batchCode,
    teacherId,
    data.name,
    data.subjects,
    data.scheduleSummary,
    data.monthlyFee,
    data.description
  );

  await logActivity(teacherId, 'teacher', req.user!.name, 'BATCH_CREATED', `Created batch ${data.name} (${batchCode}).`);
  const created = await db.queryOne('SELECT * FROM batches WHERE id = ?', info.lastInsertRowid);
  res.status(201).json({ batch: created });
});

router.put('/batches/:id', async (req, res) => {
  const id = Number(req.params.id);
  const parsed = batchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch data' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const existing = await db.queryOne<{ id: number; batch_code: string }>(
    'SELECT * FROM batches WHERE id = ? AND teacher_id = ?',
    id,
    teacherId
  );
  if (!existing) {
    res.status(404).json({ error: 'Batch not found' });
    return;
  }

  const data = parsed.data;
  const nextCode = data.batchCode ? data.batchCode.toUpperCase() : existing.batch_code;
  const duplicate = await db.queryOne('SELECT id FROM batches WHERE UPPER(batch_code) = UPPER(?) AND id != ?', nextCode, id);
  if (duplicate) {
    res.status(409).json({ error: `Batch ID "${nextCode}" is already used.` });
    return;
  }

  await db.run(
    `UPDATE batches
     SET batch_code = ?, name = ?, subjects = ?, schedule_summary = ?, monthly_fee = ?, description = ?
     WHERE id = ? AND teacher_id = ?`,
    nextCode,
    data.name,
    data.subjects,
    data.scheduleSummary,
    data.monthlyFee,
    data.description,
    id,
    teacherId
  );

  await logActivity(teacherId, 'teacher', req.user!.name, 'BATCH_UPDATED', `Updated batch ${data.name} (${nextCode}).`);
  const updated = await db.queryOne('SELECT * FROM batches WHERE id = ?', id);
  res.json({ batch: updated });
});

router.delete('/batches/:id', async (req, res) => {
  const id = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const existing = await db.queryOne<{ name: string; batch_code: string }>(
    'SELECT name, batch_code FROM batches WHERE id = ? AND teacher_id = ?',
    id,
    teacherId
  );
  if (!existing) {
    res.status(404).json({ error: 'Batch not found' });
    return;
  }
  await db.run('DELETE FROM batches WHERE id = ? AND teacher_id = ?', id, teacherId);
  await logActivity(teacherId, 'teacher', req.user!.name, 'BATCH_DELETED', `Deleted batch ${existing.name} (${existing.batch_code}).`);
  res.json({ ok: true });
});

router.post('/batches/:id/students', async (req, res) => {
  const batchId = Number(req.params.id);
  const { studentId, action } = req.body as { studentId?: number; action?: 'add' | 'remove' };
  const teacherId = req.user!.teacherId;
  const db = await getDb();

  const batch = await db.queryOne<{ id: number; name: string }>('SELECT id, name FROM batches WHERE id = ? AND teacher_id = ?', batchId, teacherId);
  if (!batch) {
    res.status(404).json({ error: 'Batch not found' });
    return;
  }

  const student = await db.queryOne<{ id: number; full_name: string }>(
    'SELECT id, full_name FROM students WHERE id = ? AND teacher_id = ?',
    Number(studentId),
    teacherId
  );
  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  if (action === 'remove') {
    await db.run('UPDATE students SET batch_id = NULL WHERE id = ? AND teacher_id = ?', student.id, teacherId);
    await logActivity(teacherId, 'teacher', req.user!.name, 'BATCH_STUDENT_REMOVED', `Removed ${student.full_name} from ${batch.name}.`);
  } else {
    await db.run('UPDATE students SET batch_id = ? WHERE id = ? AND teacher_id = ?', batchId, student.id, teacherId);
    await logActivity(teacherId, 'teacher', req.user!.name, 'BATCH_STUDENT_ADDED', `Assigned ${student.full_name} to ${batch.name}.`);
  }
  res.json({ ok: true });
});

// ==========================================
// 3. STUDENT MANAGEMENT
// ==========================================
const studentCreateSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  studentCode: z.string().trim().min(3, 'Unique Student ID is required').optional(),
  password: z.string().min(4, 'Password must be at least 4 characters'),
  phone: z.string().trim().min(6, 'Phone number is required'),
  guardianPhone: z.string().trim().min(6, 'Guardian phone number is required'),
  guardianWhatsappConsent: z.boolean().optional().default(true),
  batchId: z.coerce.number().nullable().optional(),
  admissionDate: z.string().trim().min(8, 'Admission date is required'),
  totalCourseFee: z.coerce.number().min(0).default(0),
  monthlyFee: z.coerce.number().min(0).default(0),
  feeDueDay: z.coerce.number().min(1).max(28).default(10),
});

const studentUpdateSchema = studentCreateSchema.extend({
  password: z.string().min(4).or(z.literal('')).optional().default(''),
});

router.get('/students', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const search = String(req.query.search || '').trim();
  const batchId = req.query.batchId ? Number(req.query.batchId) : null;
  const db = await getDb();

  let sql = `
    SELECT s.id, s.student_id, s.full_name, s.phone, s.guardian_phone,
           s.guardian_whatsapp_consent, s.batch_id, s.admission_date,
           s.total_course_fee, s.monthly_fee, s.fee_due_day, s.created_at,
           COALESCE(b.name, 'Unassigned') as batch_name,
           COALESCE(b.batch_code, '-') as batch_code,
           (SELECT ROUND(AVG(CASE WHEN a.status = 'Present' THEN 100.0 ELSE 0.0 END), 1)
            FROM attendance a WHERE a.student_id = s.id) as attendance_pct
    FROM students s
    LEFT JOIN batches b ON b.id = s.batch_id
    WHERE s.teacher_id = ?
  `;
  const params: Array<string | number> = [teacherId];

  if (batchId) {
    sql += ' AND s.batch_id = ?';
    params.push(batchId);
  }
  if (search) {
    sql += ' AND (LOWER(s.full_name) LIKE LOWER(?) OR LOWER(s.student_id) LIKE LOWER(?))';
    params.push(`%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY s.id DESC';

  const students = await db.queryAll(sql, ...params);
  res.json({ students });
});

router.get('/students/:id', async (req, res) => {
  const id = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();

  const student = await db.queryOne(
    `SELECT s.id, s.student_id, s.full_name, s.phone, s.guardian_phone,
            s.guardian_whatsapp_consent, s.batch_id, s.admission_date,
            s.total_course_fee, s.monthly_fee, s.fee_due_day,
            COALESCE(b.name, 'Unassigned') as batch_name, COALESCE(b.batch_code, '-') as batch_code
     FROM students s
     LEFT JOIN batches b ON b.id = s.batch_id
     WHERE s.id = ? AND s.teacher_id = ?`,
    id,
    teacherId
  );

  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const [attendanceHistory, testResults, dailyPerformance, feeSummaries] = await Promise.all([
    db.queryAll(
      'SELECT id, attendance_date, status, remarks FROM attendance WHERE student_id = ? AND teacher_id = ? ORDER BY attendance_date DESC LIMIT 30',
      id,
      teacherId
    ),
    db.queryAll(
      `SELECT t.id as test_id, t.name as test_name, t.subject, t.test_date, t.max_marks,
              tm.marks_obtained, tm.remarks, rs.rank_position, rs.is_tied
       FROM test_marks tm
       JOIN tests t ON t.id = tm.test_id
       LEFT JOIN ranking_snapshots rs ON rs.test_id = t.id AND rs.student_id = tm.student_id
       WHERE tm.student_id = ? AND tm.teacher_id = ?
       ORDER BY t.test_date DESC`,
      id,
      teacherId
    ),
    db.queryAll(
      `SELECT id, record_date, homework_status, participation_score, performance_score, comments
       FROM daily_performance WHERE student_id = ? AND teacher_id = ? ORDER BY record_date DESC`,
      id,
      teacherId
    ),
    getTeacherStudentFeeSummaries(teacherId),
  ]);

  const feeSummary = feeSummaries.find((f) => f.studentId === id);

  res.json({
    student,
    attendanceHistory,
    testResults,
    dailyPerformance,
    feeSummary,
  });
});

router.post('/students', async (req, res) => {
  const parsed = studentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid student input' });
    return;
  }

  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const data = parsed.data;

  if (data.batchId) {
    const batch = await db.queryOne('SELECT id FROM batches WHERE id = ? AND teacher_id = ?', data.batchId, teacherId);
    if (!batch) {
      res.status(400).json({ error: 'Selected batch does not belong to your account.' });
      return;
    }
  }

  const studentCode = (
    data.studentCode && data.studentCode.length >= 3
      ? data.studentCode
      : `STU-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`
  ).toUpperCase();

  const existing = await db.queryOne('SELECT id FROM students WHERE UPPER(student_id) = UPPER(?)', studentCode);
  if (existing) {
    res.status(409).json({ error: `Student ID "${studentCode}" already exists.` });
    return;
  }

  const passwordHash = hashPassword(data.password);

  const createdId = await withTransaction(db, async (tx) => {
    const info = await tx.run(
      `INSERT INTO students (
         student_id, teacher_id, batch_id, full_name, password_hash,
         phone, guardian_phone, guardian_whatsapp_consent, admission_date,
         total_course_fee, monthly_fee, fee_due_day
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      studentCode,
      teacherId,
      data.batchId || null,
      data.fullName,
      passwordHash,
      data.phone,
      data.guardianPhone,
      data.guardianWhatsappConsent ? 1 : 0,
      data.admissionDate,
      data.totalCourseFee,
      data.monthlyFee,
      data.feeDueDay
    );

    const sid = Number(info.lastInsertRowid);

    // Create current month due automatically if monthlyFee > 0
    if (data.monthlyFee > 0) {
      const monthStr = new Date().toISOString().slice(0, 7);
      const dueDay = String(data.feeDueDay).padStart(2, '0');
      const dueDate = `${monthStr}-${dueDay}`;
      const today = new Date().toISOString().slice(0, 10);
      await tx.run(
        `INSERT INTO fee_dues (teacher_id, student_id, billing_month, due_date, amount_due, amount_paid, status)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
        teacherId,
        sid,
        monthStr,
        dueDate,
        data.monthlyFee,
        dueDate < today ? 'Overdue' : 'Pending'
      );
    }

    return sid;
  });

  await logActivity(teacherId, 'teacher', req.user!.name, 'STUDENT_ADDED', `Enrolled student ${data.fullName} (${studentCode}).`);
  const student = await db.queryOne('SELECT id, student_id, full_name, batch_id FROM students WHERE id = ?', createdId);
  res.status(201).json({ student });
});

router.put('/students/:id', async (req, res) => {
  const id = Number(req.params.id);
  const parsed = studentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid student input' });
    return;
  }

  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const existing = await db.queryOne<{ id: number; student_id: string; password_hash: string }>(
    'SELECT * FROM students WHERE id = ? AND teacher_id = ?',
    id,
    teacherId
  );
  if (!existing) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const data = parsed.data;
  if (data.batchId) {
    const batch = await db.queryOne('SELECT id FROM batches WHERE id = ? AND teacher_id = ?', data.batchId, teacherId);
    if (!batch) {
      res.status(400).json({ error: 'Selected batch does not belong to your account.' });
      return;
    }
  }

  const nextCode = data.studentCode ? data.studentCode.toUpperCase() : existing.student_id;
  const dup = await db.queryOne('SELECT id FROM students WHERE UPPER(student_id) = UPPER(?) AND id != ?', nextCode, id);
  if (dup) {
    res.status(409).json({ error: `Student ID "${nextCode}" is already taken.` });
    return;
  }

  const passwordHash = data.password ? hashPassword(data.password) : existing.password_hash;

  await db.run(
    `UPDATE students
     SET student_id = ?, batch_id = ?, full_name = ?, password_hash = ?,
         phone = ?, guardian_phone = ?, guardian_whatsapp_consent = ?,
         admission_date = ?, total_course_fee = ?, monthly_fee = ?, fee_due_day = ?
     WHERE id = ? AND teacher_id = ?`,
    nextCode,
    data.batchId || null,
    data.fullName,
    passwordHash,
    data.phone,
    data.guardianPhone,
    data.guardianWhatsappConsent ? 1 : 0,
    data.admissionDate,
    data.totalCourseFee,
    data.monthlyFee,
    data.feeDueDay,
    id,
    teacherId
  );

  await logActivity(teacherId, 'teacher', req.user!.name, 'STUDENT_UPDATED', `Updated student profile for ${data.fullName} (${nextCode}).`);
  res.json({ ok: true });
});

router.delete('/students/:id', async (req, res) => {
  const id = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const existing = await db.queryOne<{ full_name: string; student_id: string }>(
    'SELECT full_name, student_id FROM students WHERE id = ? AND teacher_id = ?',
    id,
    teacherId
  );
  if (!existing) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  await db.run('DELETE FROM students WHERE id = ? AND teacher_id = ?', id, teacherId);
  await logActivity(teacherId, 'teacher', req.user!.name, 'STUDENT_REMOVED', `Removed student ${existing.full_name} (${existing.student_id}).`);
  res.json({ ok: true });
});

// ==========================================
// 4. ATTENDANCE MANAGEMENT
// ==========================================
router.get('/attendance', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const batchId = req.query.batchId ? Number(req.query.batchId) : null;
  const date = req.query.date ? String(req.query.date) : new Date().toISOString().slice(0, 10);
  const month = req.query.month ? String(req.query.month) : null;
  const db = await getDb();

  if (month) {
    const [records, report] = await Promise.all([
      db.queryAll(
        `SELECT a.*, s.student_id as student_code, s.full_name, b.name as batch_name
         FROM attendance a
         JOIN students s ON s.id = a.student_id
         JOIN batches b ON b.id = a.batch_id
         WHERE a.teacher_id = ? AND substr(a.attendance_date, 1, 7) = ?
         ${batchId ? 'AND a.batch_id = ?' : ''}
         ORDER BY a.attendance_date DESC, s.full_name ASC`,
        ...(batchId ? [teacherId, month, batchId] : [teacherId, month])
      ),
      db.queryAll(
        `SELECT s.id as student_id, s.student_id as student_code, s.full_name,
                COALESCE(b.name, 'Unassigned') as batch_name,
                COUNT(a.id) as total_days,
                SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) as present_days,
                SUM(CASE WHEN a.status = 'Absent' THEN 1 ELSE 0 END) as absent_days
         FROM students s
         LEFT JOIN batches b ON b.id = s.batch_id
         LEFT JOIN attendance a ON a.student_id = s.id AND substr(a.attendance_date, 1, 7) = ?
         WHERE s.teacher_id = ? ${batchId ? 'AND s.batch_id = ?' : ''}
         GROUP BY s.id
         ORDER BY s.full_name ASC`,
        ...(batchId ? [month, teacherId, batchId] : [month, teacherId])
      ),
    ]);

    res.json({ mode: 'monthly', month, records, report });
    return;
  }

  // Daily attendance roster for batch (or all)
  const roster = await db.queryAll(
    `SELECT s.id as student_id, s.student_id as student_code, s.full_name, s.batch_id,
            COALESCE(b.name, 'Unassigned') as batch_name,
            a.id as attendance_id, a.status, a.remarks
     FROM students s
     LEFT JOIN batches b ON b.id = s.batch_id
     LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ?
     WHERE s.teacher_id = ? ${batchId ? 'AND s.batch_id = ?' : ''}
     ORDER BY s.full_name ASC`,
    ...(batchId ? [date, teacherId, batchId] : [date, teacherId])
  );

  res.json({ mode: 'daily', date, roster });
});

const bulkAttendanceSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid YYYY-MM-DD date required'),
  entries: z.array(
    z.object({
      studentId: z.coerce.number(),
      status: z.enum(['Present', 'Absent']),
      remarks: z.string().optional().default(''),
    })
  ),
});

router.post('/attendance/bulk', async (req, res) => {
  const parsed = bulkAttendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid attendance data' });
    return;
  }

  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const { date, entries } = parsed.data;

  await withTransaction(db, async (tx) => {
    const stuSql = 'SELECT id, batch_id FROM students WHERE id = ? AND teacher_id = ?';
    const upsertSql = `INSERT INTO attendance (teacher_id, batch_id, student_id, attendance_date, status, remarks, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(student_id, attendance_date)
       DO UPDATE SET status = excluded.status, remarks = excluded.remarks, batch_id = excluded.batch_id, updated_at = datetime('now')`;

    for (const entry of entries) {
      const stu = await tx.queryOne<{ id: number; batch_id: number | null }>(stuSql, entry.studentId, teacherId);
      if (!stu || !stu.batch_id) continue;
      await tx.run(upsertSql, teacherId, stu.batch_id, stu.id, date, entry.status, entry.remarks);
    }
  });

  await logActivity(teacherId, 'teacher', req.user!.name, 'ATTENDANCE_MARKED', `Saved attendance for ${entries.length} student(s) on ${date}.`);
  res.json({ ok: true, count: entries.length });
});

router.put('/attendance/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { status, remarks = '' } = req.body as { status?: string; remarks?: string };
  if (status !== 'Present' && status !== 'Absent') {
    res.status(400).json({ error: 'Status must be Present or Absent' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const resUpdate = await db.run(
    `UPDATE attendance SET status = ?, remarks = ?, updated_at = datetime('now') WHERE id = ? AND teacher_id = ?`,
    status,
    remarks,
    id,
    teacherId
  );

  if (resUpdate.changes === 0) {
    res.status(404).json({ error: 'Attendance record not found' });
    return;
  }
  res.json({ ok: true });
});

// ==========================================
// 5. TESTS & EXAMINATIONS
// ==========================================
const testSchema = z.object({
  batchId: z.coerce.number(),
  name: z.string().trim().min(2, 'Test name is required'),
  subject: z.string().trim().min(1, 'Subject is required'),
  testDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid YYYY-MM-DD test date required'),
  maxMarks: z.coerce.number().positive('Maximum marks must be positive'),
  description: z.string().trim().optional().default(''),
});

router.get('/tests', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const batchId = req.query.batchId ? Number(req.query.batchId) : null;
  const db = await getDb();

  const tests = await db.queryAll(
    `SELECT t.*, b.name as batch_name, b.batch_code,
            COUNT(tm.id) as graded_count,
            (SELECT COUNT(*) FROM students s WHERE s.batch_id = t.batch_id AND s.teacher_id = t.teacher_id) as batch_student_count,
            ROUND(AVG(tm.marks_obtained), 2) as avg_marks,
            ROUND(AVG(tm.marks_obtained) * 100.0 / NULLIF(t.max_marks, 0), 1) as avg_percentage
     FROM tests t
     JOIN batches b ON b.id = t.batch_id
     LEFT JOIN test_marks tm ON tm.test_id = t.id
     WHERE t.teacher_id = ? ${batchId ? 'AND t.batch_id = ?' : ''}
     GROUP BY t.id
     ORDER BY t.test_date DESC, t.id DESC`,
    ...(batchId ? [teacherId, batchId] : [teacherId])
  );

  res.json({ tests });
});

router.post('/tests', async (req, res) => {
  const parsed = testSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid test input' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const d = parsed.data;

  const batch = await db.queryOne<{ id: number; name: string }>('SELECT id, name FROM batches WHERE id = ? AND teacher_id = ?', d.batchId, teacherId);
  if (!batch) {
    res.status(404).json({ error: 'Batch not found' });
    return;
  }

  const info = await db.run(
    `INSERT INTO tests (teacher_id, batch_id, name, subject, test_date, max_marks, description)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    teacherId,
    d.batchId,
    d.name,
    d.subject,
    d.testDate,
    d.maxMarks,
    d.description
  );

  await logActivity(teacherId, 'teacher', req.user!.name, 'TEST_CREATED', `Scheduled test "${d.name}" (${d.subject}) for ${batch.name}.`);
  const created = await db.queryOne('SELECT * FROM tests WHERE id = ?', info.lastInsertRowid);
  res.status(201).json({ test: created });
});

router.put('/tests/:id', async (req, res) => {
  const id = Number(req.params.id);
  const parsed = testSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid test input' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const d = parsed.data;

  const resUp = await db.run(
    `UPDATE tests SET batch_id = ?, name = ?, subject = ?, test_date = ?, max_marks = ?, description = ?
     WHERE id = ? AND teacher_id = ?`,
    d.batchId,
    d.name,
    d.subject,
    d.testDate,
    d.maxMarks,
    d.description,
    id,
    teacherId
  );

  if (resUp.changes === 0) {
    res.status(404).json({ error: 'Test not found' });
    return;
  }
  await recalculateTestRankings(teacherId, id);
  res.json({ ok: true });
});

router.delete('/tests/:id', async (req, res) => {
  const id = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const resDel = await db.run('DELETE FROM tests WHERE id = ? AND teacher_id = ?', id, teacherId);
  if (resDel.changes === 0) {
    res.status(404).json({ error: 'Test not found' });
    return;
  }
  res.json({ ok: true });
});

router.get('/tests/:id/marks', async (req, res) => {
  const testId = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();

  const test = await db.queryOne<{ id: number; batch_id: number; max_marks: number }>(
    `SELECT t.*, b.name as batch_name
     FROM tests t JOIN batches b ON b.id = t.batch_id
     WHERE t.id = ? AND t.teacher_id = ?`,
    testId,
    teacherId
  );

  if (!test) {
    res.status(404).json({ error: 'Test not found' });
    return;
  }

  const students = await db.queryAll(
    `SELECT s.id as student_id, s.student_id as student_code, s.full_name,
            tm.marks_obtained, tm.remarks, rs.rank_position, rs.is_tied
     FROM students s
     LEFT JOIN test_marks tm ON tm.student_id = s.id AND tm.test_id = ?
     LEFT JOIN ranking_snapshots rs ON rs.student_id = s.id AND rs.test_id = ?
     WHERE s.batch_id = ? AND s.teacher_id = ?
     ORDER BY COALESCE(rs.rank_position, 999999) ASC, s.full_name ASC`,
    testId,
    testId,
    test.batch_id,
    teacherId
  );

  res.json({ test, students });
});

router.post('/tests/:id/marks', async (req, res) => {
  const testId = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();

  const test = await db.queryOne<{ id: number; name: string; max_marks: number; batch_id: number }>(
    'SELECT id, name, max_marks, batch_id FROM tests WHERE id = ? AND teacher_id = ?',
    testId,
    teacherId
  );
  if (!test) {
    res.status(404).json({ error: 'Test not found' });
    return;
  }

  const schema = z.object({
    entries: z.array(
      z.object({
        studentId: z.coerce.number(),
        marksObtained: z.coerce.number().min(0).max(test.max_marks, `Marks cannot exceed ${test.max_marks}`),
        remarks: z.string().optional().default(''),
      })
    ),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid marks payload' });
    return;
  }

  await withTransaction(db, async (tx) => {
    const stuCheckSql = 'SELECT id FROM students WHERE id = ? AND teacher_id = ?';
    const upsertSql = `INSERT INTO test_marks (teacher_id, test_id, student_id, marks_obtained, remarks, updated_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(test_id, student_id)
       DO UPDATE SET marks_obtained = excluded.marks_obtained, remarks = excluded.remarks, updated_at = datetime('now')`;

    for (const entry of parsed.data.entries) {
      if (!(await tx.queryOne(stuCheckSql, entry.studentId, teacherId))) continue;
      await tx.run(upsertSql, teacherId, testId, entry.studentId, entry.marksObtained, entry.remarks);
    }
  });

  await recalculateTestRankings(teacherId, testId);
  await logActivity(teacherId, 'teacher', req.user!.name, 'MARKS_UPDATED', `Updated marks and recalculated rankings for "${test.name}".`);
  res.json({ ok: true });
});

// ==========================================
// 6. DAILY PERFORMANCE TRACKING
// ==========================================
const performanceSchema = z.object({
  studentId: z.coerce.number(),
  recordDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  homeworkStatus: z.enum(['Completed', 'Partial', 'Not Done']),
  participationScore: z.coerce.number().int().min(1).max(5),
  performanceScore: z.coerce.number().int().min(1).max(10),
  comments: z.string().trim().optional().default(''),
});

router.get('/performance', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const studentId = req.query.studentId ? Number(req.query.studentId) : null;
  const batchId = req.query.batchId ? Number(req.query.batchId) : null;
  const db = await getDb();

  let sql = `
    SELECT dp.*, s.student_id as student_code, s.full_name, COALESCE(b.name, 'Unassigned') as batch_name
    FROM daily_performance dp
    JOIN students s ON s.id = dp.student_id
    LEFT JOIN batches b ON b.id = s.batch_id
    WHERE dp.teacher_id = ?
  `;
  const params: Array<number> = [teacherId];
  if (studentId) {
    sql += ' AND dp.student_id = ?';
    params.push(studentId);
  }
  if (batchId) {
    sql += ' AND s.batch_id = ?';
    params.push(batchId);
  }
  sql += ' ORDER BY dp.record_date DESC, dp.id DESC LIMIT 100';

  const records = await db.queryAll(sql, ...params);
  res.json({ records });
});

router.post('/performance', async (req, res) => {
  const parsed = performanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid performance record' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const d = parsed.data;

  const student = await db.queryOne<{ id: number; full_name: string; batch_id: number | null }>(
    'SELECT id, full_name, batch_id FROM students WHERE id = ? AND teacher_id = ?',
    d.studentId,
    teacherId
  );
  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const info = await db.run(
    `INSERT INTO daily_performance (teacher_id, batch_id, student_id, record_date, homework_status, participation_score, performance_score, comments)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    teacherId,
    student.batch_id,
    student.id,
    d.recordDate,
    d.homeworkStatus,
    d.participationScore,
    d.performanceScore,
    d.comments
  );

  await logActivity(teacherId, 'teacher', req.user!.name, 'DAILY_PERFORMANCE', `Added daily performance feedback for ${student.full_name}.`);
  const created = await db.queryOne('SELECT * FROM daily_performance WHERE id = ?', info.lastInsertRowid);
  res.status(201).json({ record: created });
});

router.delete('/performance/:id', async (req, res) => {
  const id = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const del = await db.run('DELETE FROM daily_performance WHERE id = ? AND teacher_id = ?', id, teacherId);
  if (del.changes === 0) {
    res.status(404).json({ error: 'Record not found' });
    return;
  }
  res.json({ ok: true });
});

// ==========================================
// 7. STUDENT RANKING & LEADERBOARD
// ==========================================
router.get('/rankings', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = await getDb();

  const batches = await db.queryAll<{ id: number; batch_code: string; name: string }>(
    'SELECT id, batch_code, name FROM batches WHERE teacher_id = ? ORDER BY name ASC',
    teacherId
  );

  const batchId = req.query.batchId ? Number(req.query.batchId) : batches[0]?.id || 0;
  const testId = req.query.testId ? Number(req.query.testId) : null;

  const [leaderboard, batchTests] = await Promise.all([
    batchId ? getBatchCumulativeLeaderboard(teacherId, batchId) : Promise.resolve([]),
    batchId
      ? db.queryAll<{
          id: number;
          name: string;
          subject: string;
          test_date: string;
          max_marks: number;
          ranked_count: number;
        }>(
          `SELECT t.id, t.name, t.subject, t.test_date, t.max_marks,
                  (SELECT COUNT(*) FROM ranking_snapshots rs WHERE rs.test_id = t.id) as ranked_count
           FROM tests t WHERE t.teacher_id = ? AND t.batch_id = ?
           ORDER BY t.test_date DESC`,
          teacherId,
          batchId
        )
      : Promise.resolve([]),
  ]);

  const selectedTestId = testId || batchTests.find((t) => t.ranked_count > 0)?.id || batchTests[0]?.id || null;
  const [examSnapshot, history] = await Promise.all([
    selectedTestId
      ? db.queryAll(
          `SELECT rs.*, s.student_id as student_code, s.full_name as student_name, t.name as test_name, t.subject, t.test_date
           FROM ranking_snapshots rs
           JOIN students s ON s.id = rs.student_id
           JOIN tests t ON t.id = rs.test_id
           WHERE rs.teacher_id = ? AND rs.test_id = ?
           ORDER BY rs.rank_position ASC, s.full_name ASC`,
          teacherId,
          selectedTestId
        )
      : Promise.resolve([]),
    batchId
      ? db.queryAll(
          `SELECT rs.test_id, t.name as test_name, t.test_date, t.subject,
                  rs.student_id, s.full_name as student_name, s.student_id as student_code,
                  rs.rank_position, rs.is_tied, rs.marks_obtained, rs.max_marks, rs.percentage
           FROM ranking_snapshots rs
           JOIN tests t ON t.id = rs.test_id
           JOIN students s ON s.id = rs.student_id
           WHERE rs.teacher_id = ? AND rs.batch_id = ?
           ORDER BY t.test_date DESC, rs.rank_position ASC`,
          teacherId,
          batchId
        )
      : Promise.resolve([]),
  ]);

  res.json({
    batches,
    selectedBatchId: batchId,
    leaderboard,
    batchTests,
    selectedTestId,
    examSnapshot,
    history,
  });
});

// ==========================================
// 8. CLASS ROUTINE & NOTICE BOARD
// ==========================================
const routineSchema = z.object({
  batchId: z.coerce.number(),
  dayOfWeek: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']),
  classDate: z.string().trim().optional().default(''),
  startTime: z.string().trim().min(3),
  endTime: z.string().trim().min(3),
  subject: z.string().trim().min(1),
  instructorName: z.string().trim().min(2),
  room: z.string().trim().optional().default('Room 101'),
});

router.get('/routines', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const batchId = req.query.batchId ? Number(req.query.batchId) : null;
  const db = await getDb();

  const routines = await db.queryAll(
    `SELECT cr.*, b.name as batch_name, b.batch_code
     FROM class_routines cr
     JOIN batches b ON b.id = cr.batch_id
     WHERE cr.teacher_id = ? ${batchId ? 'AND cr.batch_id = ?' : ''}
     ORDER BY CASE cr.day_of_week
       WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
       WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7 END,
       cr.start_time ASC`,
    ...(batchId ? [teacherId, batchId] : [teacherId])
  );

  res.json({ routines });
});

router.post('/routines', async (req, res) => {
  const parsed = routineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid class schedule' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const d = parsed.data;

  const batch = await db.queryOne<{ id: number; name: string }>('SELECT id, name FROM batches WHERE id = ? AND teacher_id = ?', d.batchId, teacherId);
  if (!batch) {
    res.status(404).json({ error: 'Batch not found' });
    return;
  }

  const info = await db.run(
    `INSERT INTO class_routines (teacher_id, batch_id, day_of_week, class_date, start_time, end_time, subject, instructor_name, room)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    teacherId,
    d.batchId,
    d.dayOfWeek,
    d.classDate,
    d.startTime,
    d.endTime,
    d.subject,
    d.instructorName,
    d.room
  );

  await logActivity(teacherId, 'teacher', req.user!.name, 'ROUTINE_ADDED', `Added ${d.dayOfWeek} ${d.subject} class for ${batch.name}.`);
  const created = await db.queryOne('SELECT * FROM class_routines WHERE id = ?', info.lastInsertRowid);
  res.status(201).json({ routine: created });
});

router.put('/routines/:id', async (req, res) => {
  const id = Number(req.params.id);
  const parsed = routineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid class schedule' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const d = parsed.data;
  const resUp = await db.run(
    `UPDATE class_routines
     SET batch_id = ?, day_of_week = ?, class_date = ?, start_time = ?, end_time = ?, subject = ?, instructor_name = ?, room = ?
     WHERE id = ? AND teacher_id = ?`,
    d.batchId,
    d.dayOfWeek,
    d.classDate,
    d.startTime,
    d.endTime,
    d.subject,
    d.instructorName,
    d.room,
    id,
    teacherId
  );

  if (resUp.changes === 0) {
    res.status(404).json({ error: 'Schedule entry not found' });
    return;
  }
  res.json({ ok: true });
});

router.delete('/routines/:id', async (req, res) => {
  const id = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const del = await db.run('DELETE FROM class_routines WHERE id = ? AND teacher_id = ?', id, teacherId);
  if (del.changes === 0) {
    res.status(404).json({ error: 'Schedule entry not found' });
    return;
  }
  res.json({ ok: true });
});

const noticeSchema = z.object({
  batchId: z.coerce.number().nullable().optional(),
  category: z.enum([
    'Exam Notification',
    'Class Cancellation',
    'Holiday Announcement',
    'Important Update',
    'Assignment Notification',
    'Fee Reminder',
  ]),
  priority: z.enum(['Normal', 'Important', 'Urgent']).default('Normal'),
  title: z.string().trim().min(3, 'Title is required'),
  content: z.string().trim().min(5, 'Notice content is required'),
});

router.get('/notices', async (req, res) => {
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const notices = await db.queryAll(
    `SELECT n.*, COALESCE(b.name, 'All Batches') as batch_name
     FROM notices n
     LEFT JOIN batches b ON b.id = n.batch_id
     WHERE n.teacher_id = ?
     ORDER BY CASE n.priority WHEN 'Urgent' THEN 1 WHEN 'Important' THEN 2 ELSE 3 END, n.published_at DESC, n.id DESC`,
    teacherId
  );
  res.json({ notices });
});

router.post('/notices', async (req, res) => {
  const parsed = noticeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid notice' });
    return;
  }
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const d = parsed.data;

  if (d.batchId) {
    const b = await db.queryOne('SELECT id FROM batches WHERE id = ? AND teacher_id = ?', d.batchId, teacherId);
    if (!b) {
      res.status(404).json({ error: 'Batch not found' });
      return;
    }
  }

  const info = await db.run(
    `INSERT INTO notices (teacher_id, batch_id, category, priority, title, content)
     VALUES (?, ?, ?, ?, ?, ?)`,
    teacherId,
    d.batchId || null,
    d.category,
    d.priority,
    d.title,
    d.content
  );

  await logActivity(teacherId, 'teacher', req.user!.name, 'NOTICE_POSTED', `Published ${d.priority} ${d.category}: ${d.title}`);
  const created = await db.queryOne('SELECT * FROM notices WHERE id = ?', info.lastInsertRowid);
  res.status(201).json({ notice: created });
});

router.delete('/notices/:id', async (req, res) => {
  const id = Number(req.params.id);
  const teacherId = req.user!.teacherId;
  const db = await getDb();
  const del = await db.run('DELETE FROM notices WHERE id = ? AND teacher_id = ?', id, teacherId);
  if (del.changes === 0) {
    res.status(404).json({ error: 'Notice not found' });
    return;
  }
  res.json({ ok: true });
});

export default router;
