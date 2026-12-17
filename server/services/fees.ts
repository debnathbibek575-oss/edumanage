import { getDb, withTransaction, type DbExecutor } from '../db/database.ts';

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

export async function syncOverdueStatuses(teacherId: number, executor?: DbExecutor): Promise<void> {
  const db = executor ?? (await getDb());
  const today = new Date().toISOString().slice(0, 10);

  await db.run(
    `UPDATE fee_dues
     SET status = CASE
       WHEN amount_paid >= amount_due THEN 'Paid'
       WHEN due_date < ? THEN 'Overdue'
       ELSE 'Pending'
     END,
     updated_at = datetime('now')
     WHERE teacher_id = ?`,
    today,
    teacherId
  );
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

export async function getTeacherStudentFeeSummaries(
  teacherId: number,
  batchIdFilter?: number
): Promise<StudentFeeSummary[]> {
  const db = await getDb();
  await syncOverdueStatuses(teacherId, db);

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

  type StudentRow = {
    id: number;
    student_id: string;
    full_name: string;
    batch_id: number | null;
    batch_name: string;
    guardian_phone: string;
    guardian_whatsapp_consent: number;
    total_course_fee: number;
    monthly_fee: number;
  };

  type DueRow = {
    student_id: number;
    billing_month: string;
    due_date: string;
    amount_due: number;
    amount_paid: number;
    status: 'Paid' | 'Pending' | 'Overdue';
  };

  type PaymentSumRow = {
    student_id: number;
    total_paid: number;
  };

  const [students, allDues, paymentSums] = await Promise.all([
    batchIdFilter
      ? db.queryAll<StudentRow>(studentsQuery, teacherId, batchIdFilter)
      : db.queryAll<StudentRow>(studentsQuery, teacherId),
    db.queryAll<DueRow>(
      `SELECT student_id, billing_month, due_date, amount_due, amount_paid, status
       FROM fee_dues
       WHERE teacher_id = ?
       ORDER BY billing_month ASC`,
      teacherId
    ),
    db.queryAll<PaymentSumRow>(
      `SELECT student_id, COALESCE(SUM(amount), 0) as total_paid
       FROM fee_payments
       WHERE teacher_id = ?
       GROUP BY student_id`,
      teacherId
    ),
  ]);

  const duesByStudent = new Map<number, DueRow[]>();
  for (const d of allDues) {
    const list = duesByStudent.get(d.student_id) || [];
    list.push(d);
    duesByStudent.set(d.student_id, list);
  }

  const paidByStudent = new Map<number, number>();
  for (const p of paymentSums) {
    paidByStudent.set(p.student_id, Number(p.total_paid || 0));
  }

  return students.map((s) => {
    const dues = duesByStudent.get(s.id) || [];

    const totalBilled = dues.reduce((acc, d) => acc + d.amount_due, 0);
    const totalPaidFromDues = dues.reduce((acc, d) => acc + d.amount_paid, 0);
    const totalPaid = Math.max(totalPaidFromDues, paidByStudent.get(s.id) || 0);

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

export async function getSingleStudentFeeDetail(teacherId: number, studentId: number) {
  const db = await getDb();
  const summaries = await getTeacherStudentFeeSummaries(teacherId);
  const summary = summaries.find((s) => s.studentId === studentId);

  const [dues, payments] = await Promise.all([
    db.queryAll(
      `SELECT id, billing_month, due_date, amount_due, amount_paid, status, updated_at
       FROM fee_dues
       WHERE student_id = ? AND teacher_id = ?
       ORDER BY billing_month DESC`,
      studentId,
      teacherId
    ),
    db.queryAll(
      `SELECT id, fee_due_id, amount, payment_date, payment_method, receipt_no, note, created_at
       FROM fee_payments
       WHERE student_id = ? AND teacher_id = ?
       ORDER BY payment_date DESC, id DESC`,
      studentId,
      teacherId
    ),
  ]);

  return { summary, dues, payments };
}

export async function recordStudentPayment(params: {
  teacherId: number;
  studentId: number;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  note?: string;
  feeDueId?: number | null;
}) {
  const db = await getDb();
  const { teacherId, studentId, amount, paymentDate, paymentMethod, note = '', feeDueId = null } = params;

  return withTransaction(db, async (tx) => {
    const receiptNo = `RCPT-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const insertRes = await tx.run(
      `INSERT INTO fee_payments (teacher_id, student_id, fee_due_id, amount, payment_date, payment_method, receipt_no, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      teacherId,
      studentId,
      feeDueId,
      amount,
      paymentDate,
      paymentMethod,
      receiptNo,
      note
    );

    let remaining = amount;

    if (feeDueId) {
      const targetDue = await tx.queryOne<{ id: number; amount_due: number; amount_paid: number }>(
        'SELECT id, amount_due, amount_paid FROM fee_dues WHERE id = ? AND student_id = ? AND teacher_id = ?',
        feeDueId,
        studentId,
        teacherId
      );

      if (targetDue) {
        const needed = Math.max(0, targetDue.amount_due - targetDue.amount_paid);
        const applied = Math.min(remaining, needed);
        const newPaid = targetDue.amount_paid + applied;
        await tx.run(`UPDATE fee_dues SET amount_paid = ?, updated_at = datetime('now') WHERE id = ?`, newPaid, targetDue.id);
        remaining -= applied;
      }
    }

    if (remaining > 0) {
      const unpaidDues = await tx.queryAll<{ id: number; amount_due: number; amount_paid: number }>(
        `SELECT id, amount_due, amount_paid
         FROM fee_dues
         WHERE student_id = ? AND teacher_id = ? AND amount_paid < amount_due
         ORDER BY billing_month ASC`,
        studentId,
        teacherId
      );

      for (const due of unpaidDues) {
        if (remaining <= 0) break;
        const needed = Math.max(0, due.amount_due - due.amount_paid);
        const applied = Math.min(remaining, needed);
        const newPaid = due.amount_paid + applied;
        await tx.run(`UPDATE fee_dues SET amount_paid = ?, updated_at = datetime('now') WHERE id = ?`, newPaid, due.id);
        remaining -= applied;
      }
    }

    await syncOverdueStatuses(teacherId, tx);
    return { paymentId: Number(insertRes.lastInsertRowid), receiptNo };
  });
}
