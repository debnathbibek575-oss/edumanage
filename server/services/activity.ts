import { getDb } from '../db/database.ts';

export async function logActivity(
  teacherId: number,
  actorRole: 'teacher' | 'student' | 'system',
  actorName: string,
  actionType: string,
  description: string
): Promise<void> {
  const db = await getDb();
  await db.run(
    `INSERT INTO activity_logs (teacher_id, actor_role, actor_name, action_type, description)
     VALUES (?, ?, ?, ?, ?)`,
    teacherId,
    actorRole,
    actorName,
    actionType,
    description
  );
}
