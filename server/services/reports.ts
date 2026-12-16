import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { getDb } from '../db/database.ts';
import { getBatchCumulativeLeaderboard } from './ranking.ts';
import { getTeacherStudentFeeSummaries } from './fees.ts';

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));
    doc.end();
  });
}

export async function generateStudentReportCardData(teacherId: number, studentId: number) {
  const db = getDb();
  const student = db
    .prepare(
      `SELECT s.*, b.name as batch_name, b.batch_code, t.name as teacher_name, t.institute_name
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
        batch_name: string | null;
        batch_code: string | null;
        teacher_name: string;
        institute_name: string;
        phone: string;
        guardian_phone: string;
        admission_date: string;
      }
    | undefined;

  if (!student) return null;

  const attRow = db
    .prepare(
      `SELECT
         COUNT(*) as total_days,
         SUM(CASE WHEN status = 'Present' THEN 1 ELSE 0 END) as present_days
       FROM attendance
       WHERE student_id = ? AND teacher_id = ?`
    )
    .get(studentId, teacherId) as { total_days: number; present_days: number | null };

  const totalDays = attRow.total_days || 0;
  const presentDays = attRow.present_days || 0;
  const attendancePercentage = totalDays > 0 ? Number(((presentDays / totalDays) * 100).toFixed(1)) : 0;

  const tests = db
    .prepare(
      `SELECT
         t.id as test_id,
         t.name as test_name,
         t.subject,
         t.test_date,
         t.max_marks,
         tm.marks_obtained,
         tm.remarks,
         rs.rank_position,
         rs.is_tied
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

  const subjectMap = new Map<string, { subject: string; obtained: number; max: number; count: number }>();
  let totalObtained = 0;
  let totalMax = 0;

  for (const t of tests) {
    totalObtained += t.marks_obtained;
    totalMax += t.max_marks;
    const prev = subjectMap.get(t.subject) || { subject: t.subject, obtained: 0, max: 0, count: 0 };
    prev.obtained += t.marks_obtained;
    prev.max += t.max_marks;
    prev.count += 1;
    subjectMap.set(t.subject, prev);
  }

  const subjectWise = Array.from(subjectMap.values()).map((s) => ({
    subject: s.subject,
    marksObtained: Number(s.obtained.toFixed(1)),
    maxMarks: Number(s.max.toFixed(1)),
    testsCount: s.count,
    percentage: s.max > 0 ? Number(((s.obtained / s.max) * 100).toFixed(1)) : 0,
  }));

  const averagePercentage = totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;
  const averageMarks = tests.length > 0 ? Number((totalObtained / tests.length).toFixed(1)) : 0;

  let batchRank: number | null = null;
  let isRankTied = false;
  let batchRankedCount = 0;

  if (student.batch_id) {
    const leaderboard = getBatchCumulativeLeaderboard(teacherId, student.batch_id);
    batchRankedCount = leaderboard.length;
    const entry = leaderboard.find((e) => e.studentId === studentId);
    if (entry) {
      batchRank = entry.rankPosition;
      isRankTied = entry.isTied;
    }
  }

  const feedbackRows = db
    .prepare(
      `SELECT record_date, homework_status, participation_score, performance_score, comments
       FROM daily_performance
       WHERE student_id = ? AND teacher_id = ?
       ORDER BY record_date DESC
       LIMIT 5`
    )
    .all(studentId, teacherId) as Array<{
    record_date: string;
    homework_status: string;
    participation_score: number;
    performance_score: number;
    comments: string;
  }>;

  let overallGrade = 'Pending Assessment';
  let overallSummary = 'No examination scores recorded yet.';
  if (tests.length > 0) {
    if (averagePercentage >= 90) {
      overallGrade = 'A+ (Distinction)';
      overallSummary = 'Exceptional academic consistency and mastery across evaluated subjects.';
    } else if (averagePercentage >= 80) {
      overallGrade = 'A (Excellent)';
      overallSummary = 'Strong conceptual understanding and dependable examination performance.';
    } else if (averagePercentage >= 70) {
      overallGrade = 'B+ (Good)';
      overallSummary = 'Solid progress with potential to reach top tier through targeted practice.';
    } else if (averagePercentage >= 60) {
      overallGrade = 'B (Satisfactory)';
      overallSummary = 'Steady baseline; regular revision and doubt clearing are recommended.';
    } else {
      overallGrade = 'C (Needs Improvement)';
      overallSummary = 'Requires focused remedial support, consistent homework, and extra practice.';
    }
  }

  return {
    student: {
      id: student.id,
      studentCode: student.student_id,
      fullName: student.full_name,
      batchName: student.batch_name || 'Unassigned',
      batchCode: student.batch_code || '-',
      teacherName: student.teacher_name,
      instituteName: student.institute_name,
      admissionDate: student.admission_date,
    },
    attendance: {
      totalDays,
      presentDays,
      percentage: attendancePercentage,
    },
    academics: {
      testsTaken: tests.length,
      averageMarks,
      averagePercentage,
      batchRank,
      isRankTied,
      batchRankedCount,
      overallGrade,
      overallSummary,
      subjectWise,
      tests: tests.map((t) => ({
        testName: t.test_name,
        subject: t.subject,
        testDate: t.test_date,
        marksObtained: t.marks_obtained,
        maxMarks: t.max_marks,
        percentage: t.max_marks > 0 ? Number(((t.marks_obtained / t.max_marks) * 100).toFixed(1)) : 0,
        rankPosition: t.rank_position,
        isTied: t.is_tied === 1,
        remarks: t.remarks,
      })),
    },
    teacherFeedback: feedbackRows,
    generatedAt: new Date().toISOString().slice(0, 10),
  };
}

export async function generateStudentReportCardPdfBuffer(teacherId: number, studentId: number): Promise<Buffer | null> {
  const data = await generateStudentReportCardData(teacherId, studentId);
  if (!data) return null;

  const doc = new PDFDocument({ size: 'A4', margin: 42 });

  // Header Banner
  doc.rect(0, 0, doc.page.width, 96).fill('#1e3a8a');
  doc.rect(0, 92, doc.page.width, 6).fill('#7c3aed');

  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(data.student.instituteName, 42, 24);
  doc.font('Helvetica').fontSize(11).fillColor('#dbeafe').text('OFFICIAL ACADEMIC PROGRESS & REPORT CARD', 42, 50);
  doc.fontSize(9).text(`Generated: ${data.generatedAt}   |   Mentor: ${data.student.teacherName}`, 42, 68);

  doc.y = 115;

  // Student Info Box
  doc.roundedRect(42, 114, 511, 74, 8).fillAndStroke('#f8fafc', '#cbd5e1');
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text(data.student.fullName, 56, 126);
  doc.font('Helvetica').fontSize(10).fillColor('#475569');
  doc.text(`Student ID: ${data.student.studentCode}`, 56, 146);
  doc.text(`Batch: ${data.student.batchName} (${data.student.batchCode})`, 56, 162);
  doc.text(`Admission Date: ${data.student.admissionDate}`, 320, 146);
  doc.text(`Overall Grade: ${data.academics.overallGrade}`, 320, 162);

  // KPI Boxes
  const kpis = [
    { label: 'Attendance', value: `${data.attendance.percentage}%`, sub: `${data.attendance.presentDays}/${data.attendance.totalDays} days` },
    { label: 'Average Score', value: `${data.academics.averagePercentage}%`, sub: `${data.academics.averageMarks} avg marks` },
    {
      label: 'Batch Rank',
      value: data.academics.batchRank ? `#${data.academics.batchRank}${data.academics.isRankTied ? ' (Tied)' : ''}` : 'N/A',
      sub: data.academics.batchRankedCount ? `of ${data.academics.batchRankedCount} students` : 'No ranked exams',
    },
    { label: 'Tests Evaluated', value: `${data.academics.testsTaken}`, sub: `${data.academics.subjectWise.length} subjects` },
  ];

  let kx = 42;
  const ky = 202;
  for (const kpi of kpis) {
    doc.roundedRect(kx, ky, 121, 62, 6).fillAndStroke('#eff6ff', '#bfdbfe');
    doc.fillColor('#1e40af').font('Helvetica-Bold').fontSize(9).text(kpi.label.toUpperCase(), kx + 10, ky + 10);
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(16).text(kpi.value, kx + 10, ky + 24);
    doc.fillColor('#64748b').font('Helvetica').fontSize(8.5).text(kpi.sub, kx + 10, ky + 45);
    kx += 130;
  }

  let curY = 282;

  // Subject-wise Performance
  doc.fillColor('#1e293b').font('Helvetica-Bold').fontSize(12).text('Subject-Wise Marks Summary', 42, curY);
  curY += 18;

  if (data.academics.subjectWise.length === 0) {
    doc.fillColor('#64748b').font('Helvetica').fontSize(10).text('No subject examinations recorded yet.', 42, curY);
    curY += 20;
  } else {
    doc.rect(42, curY, 511, 22).fill('#e2e8f0');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9.5);
    doc.text('Subject', 52, curY + 6);
    doc.text('Tests', 230, curY + 6);
    doc.text('Marks Obtained', 300, curY + 6);
    doc.text('Max Marks', 400, curY + 6);
    doc.text('Percentage', 480, curY + 6);
    curY += 22;

    for (const sub of data.academics.subjectWise) {
      doc.rect(42, curY, 511, 20).stroke('#e2e8f0');
      doc.fillColor('#1e293b').font('Helvetica').fontSize(9.5);
      doc.text(sub.subject, 52, curY + 5, { width: 170 });
      doc.text(String(sub.testsCount), 230, curY + 5);
      doc.text(String(sub.marksObtained), 300, curY + 5);
      doc.text(String(sub.maxMarks), 400, curY + 5);
      doc.font('Helvetica-Bold').text(`${sub.percentage}%`, 480, curY + 5);
      curY += 20;
    }
    curY += 14;
  }

  // Test-wise Performance
  doc.fillColor('#1e293b').font('Helvetica-Bold').fontSize(12).text('Test-Wise Performance History', 42, curY);
  curY += 18;

  if (data.academics.tests.length === 0) {
    doc.fillColor('#64748b').font('Helvetica').fontSize(10).text('No examination records found.', 42, curY);
    curY += 20;
  } else {
    doc.rect(42, curY, 511, 22).fill('#e2e8f0');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
    doc.text('Test Name', 50, curY + 6);
    doc.text('Subject', 200, curY + 6);
    doc.text('Date', 280, curY + 6);
    doc.text('Score', 355, curY + 6);
    doc.text('%', 430, curY + 6);
    doc.text('Rank', 485, curY + 6);
    curY += 22;

    for (const t of data.academics.tests.slice(0, 8)) {
      if (curY > 700) {
        doc.addPage();
        curY = 48;
      }
      doc.rect(42, curY, 511, 20).stroke('#e2e8f0');
      doc.fillColor('#1e293b').font('Helvetica').fontSize(9);
      doc.text(t.testName, 50, curY + 5, { width: 145 });
      doc.text(t.subject, 200, curY + 5, { width: 75 });
      doc.text(t.testDate, 280, curY + 5);
      doc.text(`${t.marksObtained}/${t.maxMarks}`, 355, curY + 5);
      doc.text(`${t.percentage}%`, 430, curY + 5);
      doc.text(t.rankPosition ? `#${t.rankPosition}${t.isTied ? '*' : ''}` : '-', 485, curY + 5);
      curY += 20;
    }
    curY += 14;
  }

  if (curY > 650) {
    doc.addPage();
    curY = 48;
  }

  // Teacher Feedback
  doc.fillColor('#1e293b').font('Helvetica-Bold').fontSize(12).text('Recent Teacher Feedback & Daily Performance', 42, curY);
  curY += 18;

  if (data.teacherFeedback.length === 0) {
    doc.fillColor('#64748b').font('Helvetica').fontSize(10).text('No daily performance remarks recorded yet.', 42, curY);
    curY += 20;
  } else {
    for (const fb of data.teacherFeedback.slice(0, 4)) {
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9).text(
        `${fb.record_date}  |  Homework: ${fb.homework_status}  |  Participation: ${fb.participation_score}/5  |  Score: ${fb.performance_score}/10`,
        42,
        curY
      );
      curY += 12;
      doc.fillColor('#475569').font('Helvetica').fontSize(9).text(fb.comments || 'No additional comments.', 48, curY, { width: 500 });
      curY += 18;
    }
  }

  curY += 8;
  doc.roundedRect(42, curY, 511, 56, 6).fillAndStroke('#f5f3ff', '#ddd6fe');
  doc.fillColor('#5b21b6').font('Helvetica-Bold').fontSize(10).text('Overall Performance Summary', 54, curY + 10);
  doc.fillColor('#1e293b').font('Helvetica').fontSize(9.5).text(data.academics.overallSummary, 54, curY + 26, { width: 486 });

  return collectPdfBuffer(doc);
}

export async function generateAnalyticsPdfBuffer(teacherId: number): Promise<Buffer> {
  const db = getDb();
  const teacher = db.prepare('SELECT name, institute_name FROM teachers WHERE id = ?').get(teacherId) as {
    name: string;
    institute_name: string;
  };
  const batches = db
    .prepare(
      `SELECT b.id, b.batch_code, b.name, COUNT(s.id) as student_count
       FROM batches b
       LEFT JOIN students s ON s.batch_id = b.id
       WHERE b.teacher_id = ?
       GROUP BY b.id`
    )
    .all(teacherId) as Array<{ id: number; batch_code: string; name: string; student_count: number }>;

  const feeSummaries = getTeacherStudentFeeSummaries(teacherId);
  const totalCollected = feeSummaries.reduce((a, b) => a + b.totalPaid, 0);
  const totalPending = feeSummaries.reduce((a, b) => a + b.pendingAmount, 0);
  const overdueStudents = feeSummaries.filter((s) => s.currentStatus === 'Overdue');

  const doc = new PDFDocument({ size: 'A4', margin: 42 });
  doc.rect(0, 0, doc.page.width, 84).fill('#1e3a8a');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(18).text(`${teacher.institute_name} — Analytics & Fee Report`, 42, 24);
  doc.font('Helvetica').fontSize(10).fillColor('#dbeafe').text(`Prepared for: ${teacher.name}   |   Date: ${new Date().toISOString().slice(0, 10)}`, 42, 50);

  let y = 104;
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text('Executive Summary', 42, y);
  y += 20;
  doc.font('Helvetica').fontSize(10).fillColor('#334155');
  doc.text(`Total Batches: ${batches.length}`, 42, y);
  doc.text(`Total Students: ${feeSummaries.length}`, 200, y);
  doc.text(`Total Fees Collected: INR ${totalCollected.toLocaleString('en-IN')}`, 340, y);
  y += 18;
  doc.text(`Total Pending Fees: INR ${totalPending.toLocaleString('en-IN')}`, 42, y);
  doc.text(`Students with Overdue Dues: ${overdueStudents.length}`, 200, y);

  y += 28;
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text('Batch Distribution', 42, y);
  y += 18;
  for (const b of batches) {
    doc.font('Helvetica').fontSize(10).fillColor('#1e293b').text(`• ${b.name} (${b.batch_code}): ${b.student_count} students`, 48, y);
    y += 16;
  }

  y += 16;
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12).text('Student Fee Status Snapshot', 42, y);
  y += 18;
  doc.rect(42, y, 511, 20).fill('#e2e8f0');
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
  doc.text('Student', 48, y + 5);
  doc.text('Batch', 190, y + 5);
  doc.text('Paid', 310, y + 5);
  doc.text('Pending', 385, y + 5);
  doc.text('Status', 475, y + 5);
  y += 20;

  for (const s of feeSummaries.slice(0, 22)) {
    if (y > 740) {
      doc.addPage();
      y = 48;
    }
    doc.rect(42, y, 511, 18).stroke('#e2e8f0');
    doc.fillColor('#1e293b').font('Helvetica').fontSize(8.5);
    doc.text(`${s.fullName} (${s.studentCode})`, 48, y + 5, { width: 138 });
    doc.text(s.batchName, 190, y + 5, { width: 115 });
    doc.text(`INR ${s.totalPaid}`, 310, y + 5);
    doc.text(`INR ${s.pendingAmount}`, 385, y + 5);
    doc.text(`${s.currentStatus} (${s.consecutiveUnpaidMonths}m)`, 475, y + 5);
    y += 18;
  }

  return collectPdfBuffer(doc);
}

export async function generateAnalyticsExcelBuffer(teacherId: number): Promise<Buffer> {
  const db = getDb();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'EduManage Smart Coaching';
  workbook.created = new Date();

  const feeSummaries = getTeacherStudentFeeSummaries(teacherId);
  const batches = db
    .prepare('SELECT id, batch_code, name, subjects, schedule_summary, monthly_fee FROM batches WHERE teacher_id = ?')
    .all(teacherId) as Array<{
    id: number;
    batch_code: string;
    name: string;
    subjects: string;
    schedule_summary: string;
    monthly_fee: number;
  }>;

  const attendanceRows = db
    .prepare(
      `SELECT s.student_id, s.full_name, COALESCE(b.name, 'Unassigned') as batch_name,
              COUNT(a.id) as total_days,
              SUM(CASE WHEN a.status = 'Present' THEN 1 ELSE 0 END) as present_days
       FROM students s
       LEFT JOIN batches b ON b.id = s.batch_id
       LEFT JOIN attendance a ON a.student_id = s.id
       WHERE s.teacher_id = ?
       GROUP BY s.id`
    )
    .all(teacherId) as Array<{
    student_id: string;
    full_name: string;
    batch_name: string;
    total_days: number;
    present_days: number | null;
  }>;

  const examRows = db
    .prepare(
      `SELECT t.name as test_name, t.subject, t.test_date, t.max_marks,
              s.student_id, s.full_name, tm.marks_obtained, rs.rank_position
       FROM test_marks tm
       JOIN tests t ON t.id = tm.test_id
       JOIN students s ON s.id = tm.student_id
       LEFT JOIN ranking_snapshots rs ON rs.test_id = t.id AND rs.student_id = s.id
       WHERE tm.teacher_id = ?
       ORDER BY t.test_date DESC, rs.rank_position ASC`
    )
    .all(teacherId) as Array<{
    test_name: string;
    subject: string;
    test_date: string;
    max_marks: number;
    student_id: string;
    full_name: string;
    marks_obtained: number;
    rank_position: number | null;
  }>;

  const overviewSheet = workbook.addWorksheet('Overview');
  overviewSheet.columns = [
    { header: 'Metric', key: 'metric', width: 32 },
    { header: 'Value', key: 'value', width: 24 },
  ];
  overviewSheet.addRows([
    { metric: 'Total Batches', value: batches.length },
    { metric: 'Total Students', value: feeSummaries.length },
    { metric: 'Total Fees Collected (INR)', value: feeSummaries.reduce((a, b) => a + b.totalPaid, 0) },
    { metric: 'Total Pending Fees (INR)', value: feeSummaries.reduce((a, b) => a + b.pendingAmount, 0) },
    { metric: 'Overdue Students Count', value: feeSummaries.filter((s) => s.currentStatus === 'Overdue').length },
    { metric: 'Report Generated At', value: new Date().toISOString() },
  ]);

  const batchSheet = workbook.addWorksheet('Batches');
  batchSheet.columns = [
    { header: 'Batch ID', key: 'batch_code', width: 16 },
    { header: 'Batch Name', key: 'name', width: 26 },
    { header: 'Subjects', key: 'subjects', width: 28 },
    { header: 'Schedule', key: 'schedule_summary', width: 30 },
    { header: 'Monthly Fee', key: 'monthly_fee', width: 14 },
  ];
  batchSheet.addRows(batches);

  const feeSheet = workbook.addWorksheet('Fees');
  feeSheet.columns = [
    { header: 'Student ID', key: 'studentCode', width: 16 },
    { header: 'Student Name', key: 'fullName', width: 24 },
    { header: 'Batch', key: 'batchName', width: 22 },
    { header: 'Total Course Fee', key: 'totalCourseFee', width: 16 },
    { header: 'Monthly Fee', key: 'monthlyFee', width: 14 },
    { header: 'Total Paid', key: 'totalPaid', width: 14 },
    { header: 'Pending Amount', key: 'pendingAmount', width: 16 },
    { header: 'Consecutive Unpaid Months', key: 'consecutiveUnpaidMonths', width: 24 },
    { header: 'Status', key: 'currentStatus', width: 14 },
  ];
  feeSheet.addRows(feeSummaries);

  const attSheet = workbook.addWorksheet('Attendance');
  attSheet.columns = [
    { header: 'Student ID', key: 'student_id', width: 16 },
    { header: 'Student Name', key: 'full_name', width: 24 },
    { header: 'Batch', key: 'batch_name', width: 22 },
    { header: 'Days Recorded', key: 'total_days', width: 14 },
    { header: 'Days Present', key: 'present_days', width: 14 },
    { header: 'Attendance %', key: 'pct', width: 14 },
  ];
  attSheet.addRows(
    attendanceRows.map((r) => ({
      ...r,
      present_days: r.present_days || 0,
      pct: r.total_days > 0 ? Number((((r.present_days || 0) / r.total_days) * 100).toFixed(1)) : 0,
    }))
  );

  const examSheet = workbook.addWorksheet('Exam Results');
  examSheet.columns = [
    { header: 'Test Name', key: 'test_name', width: 28 },
    { header: 'Subject', key: 'subject', width: 16 },
    { header: 'Date', key: 'test_date', width: 14 },
    { header: 'Student ID', key: 'student_id', width: 16 },
    { header: 'Student Name', key: 'full_name', width: 24 },
    { header: 'Marks Obtained', key: 'marks_obtained', width: 16 },
    { header: 'Max Marks', key: 'max_marks', width: 14 },
    { header: 'Rank', key: 'rank_position', width: 10 },
  ];
  examSheet.addRows(examRows);

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
