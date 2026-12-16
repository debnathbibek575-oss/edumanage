import { getDb, withTransaction } from '../db/database.ts';

export interface StudentFeeSummary {
  studentId: number;
  studentCode: string;
  fullName: string;
  batchId: number | null;
  batchName: string;
  guardianPhone: string;
  guardianWhatsappConsent: boolean;
  totalCourseFee: number;
  monthlyFee: number;
  totalBilled: number;
  totalPaid: number;
  pendingAmount: number;
  overdueAmount: number;
  unpaidMonthsCount: number;
  consecutiveUnpaidMonths: number;
  nextDueDate: string | null;
  currentStatus: 'Paid' | 'Pending' | 'Overdue';
}

export function syncOverdueStatuses(teacherId: number): void {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);

  db.prepare(
    `UPDATE fee_dues
     SET status = CASE
       WHEN amount_paid >= amount_due THEN 'Paid'
       WHEN due_date < ? THEN 'Overdue'
       ELSE 'Pending'
     END,
     updated_at = datetime('now')
     WHERE teacher_id = ?`
  ).run(today, teacherId);
}

function monthDiff(m1: string, m2: string): number {
  const [y1, mo1] = m1.split('-').map(Number);
  const [y2, mo2] = m2.split('-').map(Number);
  return (y2 - y1) * 12 + (mo2 - mo1);
}

export function calculateConsecutiveUnpaidMonths(
  dues: Array<{ billing_month: string; amount_due: number; amount_paid: number; status: string }>
): number {
  const unpaid = dues
    .filter((d) => d.amount_paid < d.amount_due && d.status !== 'Paid')
    .sort((a, b) => a.billing_month.localeCompare(b.billing_month));

  if (unpaid.length === 0) return 0;

  let maxStreak = 1;
  let currentStreak = 1;
  for (let i = 1; i < unpaid.length; i++) {
    if (monthDiff(unpaid[i - 1].billing_month, unpaid[i].billing_month) === 1) {
      currentStreak++;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    } else {
      currentStreak = 1;
    }
  }
  return maxStreak;
}

export function getTeacherStudentFeeSummaries(teacherId: number, batchIdFilter?: number): StudentFeeSummary[] {
  const db = getDb();
  syncOverdueStatuses(teacherId);

  const studentsQuery = batchIdFilter
    ? `SELECT s.*, COALESCE(b.name, 'Unassigned') as batch_name
       FROM students s
       LEFT JOIN batches b ON b.id = s.batch_id
       WHERE s.teacher_id = ? AND s.batch_id = ?
       ORDER BY s.full_name ASC`
    : `SELECT s.*, COALESCE(b.name, 'Unassigned') as batch_name
       FROM students s
       LEFT JOIN batches b ON b.id = s.batch_id
       WHERE s.teacher_id = ?
       ORDER BY s.full_name ASC`;

  const students = (
    batchIdFilter ? db.prepare(studentsQuery).all(teacherId, batchIdFilter) : db.prepare(studentsQuery).all(teacherId)
  ) as Array<{
    id: number;
    student_id: string;
    full_name: string;
    batch_id: number | null;
    batch_name: string;
    guardian_phone: string;
    guardian_whatsapp_consent: number;
    total_course_fee: number;
    monthly_fee: number;
  }>;

  const duesStmt = db.prepare(
    `SELECT billing_month, due_date, amount_due, amount_paid, status
     FROM fee_dues
     WHERE student_id = ? AND teacher_id = ?
     ORDER BY billing_month ASC`
  );
  const paymentsSumStmt = db.prepare(
    `SELECT COALESCE(SUM(amount), 0) as total_paid FROM fee_payments WHERE student_id = ? AND teacher_id = ?`
  );

  return students.map((s) => {
    const dues = duesStmt.all(s.id, teacherId) as Array<{
      billing_month: string;
      due_date: string;
      amount_due: number;
      amount_paid: number;
      status: 'Paid' | 'Pending' | 'Overdue';
    }>;

    const totalBilled = dues.reduce((acc, d) => acc + d.amount_due, 0);
    const totalPaidFromDues = dues.reduce((acc, d) => acc + d.amount_paid, 0);
    const paymentsRow = paymentsSumStmt.get(s.id, teacherId) as { total_paid: number };
    const totalPaid = Math.max(totalPaidFromDues, paymentsRow.total_paid || 0);

    const unpaidDues = dues.filter((d) => d.amount_paid < d.amount_due);
    const pendingAmount = unpaidDues.reduce((acc, d) => acc + Math.max(0, d.amount_due - d.amount_paid), 0);
    const overdueAmount = unpaidDues
      .filter((d) => d.status === 'Overdue')
      .reduce((acc, d) => acc + Math.max(0, d.amount_due - d.amount_paid), 0);

    const consecutiveUnpaidMonths = calculateConsecutiveUnpaidMonths(dues);
    const nextDue = unpaidDues[0]?.due_date || null;

    let currentStatus: 'Paid' | 'Pending' | 'Overdue' = 'Paid';
    if (overdueAmount > 0) currentStatus = 'Overdue';
    else if (pendingAmount > 0) currentStatus = 'Pending';

    return {
      studentId: s.id,
      studentCode: s.student_id,
      fullName: s.full_name,
      batchId: s.batch_id,
      batchName: s.batch_name,
      guardianPhone: s.guardian_phone,
      guardianWhatsappConsent: s.guardian_whatsapp_consent === 1,
      totalCourseFee: s.total_course_fee,
      monthlyFee: s.monthly_fee,
      totalBilled,
      totalPaid,
      pendingAmount,
      overdueAmount,
      unpaidMonthsCount: unpaidDues.length,
      consecutiveUnpaidMonths,
      nextDueDate: nextDue,
      currentStatus,
    };
  });
}

export function getSingleStudentFeeDetail(teacherId: number, studentId: number) {
  const db = getDb();
  syncOverdueStatuses(teacherId);

  const summary = getTeacherStudentFeeSummaries(teacherId).find((s) => s.studentId === studentId);
  const dues = db
    .prepare(
      `SELECT id, billing_month, due_date, amount_due, amount_paid, status, updated_at
       FROM fee_dues
       WHERE student_id = ? AND teacher_id = ?
       ORDER BY billing_month DESC`
    )
    .all(studentId, teacherId);

  const payments = db
    .prepare(
      `SELECT id, fee_due_id, amount, payment_date, payment_method, receipt_no, note, created_at
       FROM fee_payments
       WHERE student_id = ? AND teacher_id = ?
       ORDER BY payment_date DESC, id DESC`
    )
    .all(studentId, teacherId);

  return { summary, dues, payments };
}

export function recordStudentPayment(params: {
  teacherId: number;
  studentId: number;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  note?: string;
  feeDueId?: number | null;
}) {
  const db = getDb();
  const { teacherId, studentId, amount, paymentDate, paymentMethod, note = '', feeDueId = null } = params;

  return withTransaction(db, () => {
    const receiptNo = `RCPT-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const insertRes = db
      .prepare(
        `INSERT INTO fee_payments (teacher_id, student_id, fee_due_id, amount, payment_date, payment_method, receipt_no, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(teacherId, studentId, feeDueId, amount, paymentDate, paymentMethod, receiptNo, note);

    let remaining = amount;

    if (feeDueId) {
      const targetDue = db
        .prepare('SELECT id, amount_due, amount_paid FROM fee_dues WHERE id = ? AND student_id = ? AND teacher_id = ?')
        .get(feeDueId, studentId, teacherId) as { id: number; amount_due: number; amount_paid: number } | undefined;

      if (targetDue) {
        const needed = Math.max(0, targetDue.amount_due - targetDue.amount_paid);
        const applied = Math.min(remaining, needed);
        const newPaid = targetDue.amount_paid + applied;
        db.prepare(`UPDATE fee_dues SET amount_paid = ?, updated_at = datetime('now') WHERE id = ?`).run(newPaid, targetDue.id);
        remaining -= applied;
      }
    }

    if (remaining > 0) {
      const unpaidDues = db
        .prepare(
          `SELECT id, amount_due, amount_paid
           FROM fee_dues
           WHERE student_id = ? AND teacher_id = ? AND amount_paid < amount_due
           ORDER BY billing_month ASC`
        )
        .all(studentId, teacherId) as Array<{ id: number; amount_due: number; amount_paid: number }>;

      for (const due of unpaidDues) {
        if (remaining <= 0) break;
        const needed = Math.max(0, due.amount_due - due.amount_paid);
        const applied = Math.min(remaining, needed);
        const newPaid = due.amount_paid + applied;
        db.prepare(`UPDATE fee_dues SET amount_paid = ?, updated_at = datetime('now') WHERE id = ?`).run(newPaid, due.id);
        remaining -= applied;
      }
    }

    syncOverdueStatuses(teacherId);
    return { paymentId: Number(insertRes.lastInsertRowid), receiptNo };
  });
}
