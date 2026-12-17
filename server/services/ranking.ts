import { getDb, withTransaction } from '../db/database.ts';

export interface RankedEntry {
  studentId: number;
  studentCode: string;
  studentName: string;
  totalMarksObtained: number;
  totalMaxMarks: number;
  percentage: number;
  testsTaken: number;
  rankPosition: number;
  isTied: boolean;
}

export function assignCompetitionRanks<T extends { percentage: number; totalMarksObtained?: number }>(
  sortedDesc: T[]
): Array<T & { rankPosition: number; isTied: boolean }> {
  const keyFn = (item: T) => `${item.percentage.toFixed(2)}`;
  const counts = new Map<string, number>();
  for (const item of sortedDesc) {
    const k = keyFn(item);
    counts.set(k, (counts.get(k) || 0) + 1);
  }

  let currentRank = 0;
  let prevKey: string | null = null;
  return sortedDesc.map((item, index) => {
    const k = keyFn(item);
    if (k !== prevKey) {
      currentRank = index + 1;
      prevKey = k;
    }
    return {
      ...item,
      rankPosition: currentRank,
      isTied: (counts.get(k) || 0) > 1,
    };
  });
}

export async function recalculateTestRankings(teacherId: number, testId: number): Promise<void> {
  const db = await getDb();
  const test = await db.queryOne<{ id: number; batch_id: number; max_marks: number }>(
    'SELECT id, batch_id, max_marks FROM tests WHERE id = ? AND teacher_id = ?',
    testId,
    teacherId
  );

  if (!test) return;

  const rows = await db.queryAll<{ student_id: number; marks_obtained: number }>(
    `SELECT tm.student_id, tm.marks_obtained
     FROM test_marks tm
     JOIN students s ON s.id = tm.student_id
     WHERE tm.test_id = ? AND tm.teacher_id = ?
     ORDER BY tm.marks_obtained DESC, s.full_name ASC`,
    testId,
    teacherId
  );

  const scored = rows.map((r) => ({
    studentId: r.student_id,
    marksObtained: r.marks_obtained,
    percentage: test.max_marks > 0 ? Number(((r.marks_obtained / test.max_marks) * 100).toFixed(2)) : 0,
  }));

  scored.sort((a, b) => b.percentage - a.percentage || b.marksObtained - a.marksObtained);
  const ranked = assignCompetitionRanks(scored);

  await withTransaction(db, async (tx) => {
    await tx.run('DELETE FROM ranking_snapshots WHERE test_id = ? AND teacher_id = ?', testId, teacherId);
    const insertSql = `INSERT INTO ranking_snapshots (teacher_id, batch_id, test_id, student_id, rank_position, is_tied, marks_obtained, max_marks, percentage)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    for (const item of ranked) {
      await tx.run(
        insertSql,
        teacherId,
        test.batch_id,
        testId,
        item.studentId,
        item.rankPosition,
        item.isTied ? 1 : 0,
        item.marksObtained,
        test.max_marks,
        item.percentage
      );
    }
  });
}

export async function getBatchCumulativeLeaderboard(teacherId: number, batchId: number): Promise<RankedEntry[]> {
  const db = await getDb();
  const rows = await db.queryAll<{
    student_id: number;
    student_code: string;
    student_name: string;
    total_obtained: number;
    total_max: number;
    tests_taken: number;
  }>(
    `SELECT
       s.id as student_id,
       s.student_id as student_code,
       s.full_name as student_name,
       COALESCE(SUM(tm.marks_obtained), 0) as total_obtained,
       COALESCE(SUM(t.max_marks), 0) as total_max,
       COUNT(tm.id) as tests_taken
     FROM students s
     LEFT JOIN test_marks tm ON tm.student_id = s.id AND tm.teacher_id = s.teacher_id
     LEFT JOIN tests t ON t.id = tm.test_id AND t.batch_id = ?
     WHERE s.teacher_id = ? AND s.batch_id = ?
     GROUP BY s.id`,
    batchId,
    teacherId,
    batchId
  );

  const evaluated = rows
    .filter((r) => r.tests_taken > 0 && r.total_max > 0)
    .map((r) => ({
      studentId: r.student_id,
      studentCode: r.student_code,
      studentName: r.student_name,
      totalMarksObtained: Number(r.total_obtained.toFixed(2)),
      totalMaxMarks: Number(r.total_max.toFixed(2)),
      percentage: Number(((r.total_obtained / r.total_max) * 100).toFixed(2)),
      testsTaken: r.tests_taken,
    }))
    .sort((a, b) => b.percentage - a.percentage || b.totalMarksObtained - a.totalMarksObtained);

  return assignCompetitionRanks(evaluated);
}
