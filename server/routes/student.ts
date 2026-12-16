import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { requireStudent } from '../middleware/auth.ts';
import { getBatchCumulativeLeaderboard } from '../services/ranking.ts';
import { getSingleStudentFeeDetail } from '../services/fees.ts';
import { generateStudentReportCardData, generateStudentReportCardPdfBuffer } from '../services/reports.ts';

const router = Router();
router.use(requireStudent);

router.get('/dashboard', (req, res) => {
  const studentId = req.user!.id;
  const teacherId = req.user!.teacherId;
  const db = getDb();

  const profile = db
    .prepare(
      `SELECT s.id, s.student_id, s.full_name, s.phone, s.guardian_phone,
              s.guardian_whatsapp_consent, s.admission_date, s.batch_id,
              s.total_course_fee, s.monthly_fee, s.fee_due_day,
              COALESCE(b.name, 'Unassigned') as batch_name,
              COALESCE(b.batch_code, '-') as batch_code,
              COALESCE(b.subjects, '') as batch_subjects,
              COALESCE(b.schedule_summary, '') as batch_schedule,
              t.name as teacher_name,
              t.institute_name
       FROM students s
       LEFT JOIN batches b ON b.id = s.batch_id
       JOIN teachers t ON t.id = s.teacher_id
       WHERE s.id = ? AND s.teacher_id = ?`
    )
    .get(studentId, teacherId) as
    | {
        id: number;
        student_id: string;
        full_name: string;
        batch_id: number | null;
        batch_name: string;
        batch_code: string;
      }
    | undefined;

  if (!profile) {
    res.status(404).json({ error: 'Student profile not found' });
    return;
  }

  // Own attendance records & percentage
  const attendanceRecords = db
    .prepare(
      `SELECT id, attendance_date, status, remarks
       FROM attendance
       WHERE student_id = ? AND teacher_id = ?
       ORDER BY attendance_date DESC`
    )
    .all(studentId, teacherId) as Array<{ id: number; attendance_date: string; status: 'Present' | 'Absent'; remarks: string }>;

  const totalDays = attendanceRecords.length;
  const presentDays = attendanceRecords.filter((a) => a.status === 'Present').length;
  const attendancePercentage = totalDays > 0 ? Number(((presentDays / totalDays) * 100).toFixed(1)) : 0;

  // Own test marks & examination results
  const examResults = db
    .prepare(
      `SELECT t.id as test_id, t.name as test_name, t.subject, t.test_date, t.max_marks,
              tm.marks_obtained, tm.remarks, rs.rank_position, rs.is_tied
       FROM test_marks tm
       JOIN tests t ON t.id = tm.test_id
       LEFT JOIN ranking_snapshots rs ON rs.test_id = t.id AND rs.student_id = tm.student_id
       WHERE tm.student_id = ? AND tm.teacher_id = ?
       ORDER BY t.test_date DESC`
    )
    .all(studentId, teacherId) as Array<{
    test_id: number;
    test_name: string;
    subject: string;
    test_date: string;
    max_marks: number;
    marks_obtained: number;
    remarks: string;
    rank_position: number | null;
    is_tied: number | null;
  }>;

  const upcomingTests = profile.batch_id
    ? db
        .prepare(
          `SELECT id, name, subject, test_date, max_marks, description
           FROM tests
           WHERE teacher_id = ? AND batch_id = ? AND test_date >= date('now')
           ORDER BY test_date ASC`
        )
        .all(teacherId, profile.batch_id)
    : [];

  // Own daily performance & teacher feedback
  const dailyPerformance = db
    .prepare(
      `SELECT id, record_date, homework_status, participation_score, performance_score, comments
       FROM daily_performance
       WHERE student_id = ? AND teacher_id = ?
       ORDER BY record_date DESC`
    )
    .all(studentId, teacherId);

  // Batch ranking (only public leaderboard ranks/percentages — zero private PII of peers)
  const batchLeaderboard = profile.batch_id
    ? getBatchCumulativeLeaderboard(teacherId, profile.batch_id).map((entry) => ({
        isSelf: entry.studentId === studentId,
        studentCode: entry.studentCode,
        studentName: entry.studentName,
        percentage: entry.percentage,
        testsTaken: entry.testsTaken,
        rankPosition: entry.rankPosition,
        isTied: entry.isTied,
      }))
    : [];

  const myRank = batchLeaderboard.find((e) => e.isSelf) || null;

  // Class routine for own batch
  const classRoutine = profile.batch_id
    ? db
        .prepare(
          `SELECT id, day_of_week, class_date, start_time, end_time, subject, instructor_name, room
           FROM class_routines
           WHERE teacher_id = ? AND batch_id = ?
           ORDER BY CASE day_of_week
             WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
             WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7 END,
             start_time ASC`
        )
        .all(teacherId, profile.batch_id)
    : [];

  // Notices relevant to own batch OR all batches from their teacher
  const notices = db
    .prepare(
      `SELECT n.id, n.category, n.priority, n.title, n.content, n.published_at,
              COALESCE(b.name, 'All Batches') as batch_name
       FROM notices n
       LEFT JOIN batches b ON b.id = n.batch_id
       WHERE n.teacher_id = ? AND (n.batch_id IS NULL OR n.batch_id = ?)
       ORDER BY CASE n.priority WHEN 'Urgent' THEN 1 WHEN 'Important' THEN 2 ELSE 3 END, n.published_at DESC`
    )
    .all(teacherId, profile.batch_id || -1);

  // Own Fee status & payment history
  const fees = getSingleStudentFeeDetail(teacherId, studentId);

  res.json({
    profile,
    attendance: {
      totalDays,
      presentDays,
      absentDays: totalDays - presentDays,
      percentage: attendancePercentage,
      records: attendanceRecords,
    },
    exams: {
      results: examResults,
      upcomingTests,
    },
    dailyPerformance,
    ranking: {
      myRank,
      totalRanked: batchLeaderboard.length,
      leaderboard: batchLeaderboard,
    },
    classRoutine,
    notices,
    fees,
  });
});

router.get('/report-card', async (req, res) => {
  const reportCard = await generateStudentReportCardData(req.user!.teacherId, req.user!.id);
  if (!reportCard) {
    res.status(404).json({ error: 'Report card not found' });
    return;
  }
  res.json({ reportCard });
});

router.get('/report-card/pdf', async (req, res) => {
  const pdf = await generateStudentReportCardPdfBuffer(req.user!.teacherId, req.user!.id);
  if (!pdf) {
    res.status(404).json({ error: 'Report card not found' });
    return;
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="My-Report-Card-${req.user!.code}.pdf"`);
  res.send(pdf);
});

export default router;
