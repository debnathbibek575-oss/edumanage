import { getDb } from '../db/database.ts';

export function logActivity(
  teacherId: number,
  actorRole: 'teacher' | 'student' | 'system',
  actorName: string,
  actionType: string,
  description: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO activity_logs (teacher_id, actor_role, actor_name, action_type, description)
     VALUES (?, ?, ?, ?, ?)`
  ).run(teacherId, actorRole, actorName, actionType, description);
}
