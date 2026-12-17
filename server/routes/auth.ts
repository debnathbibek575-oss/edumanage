import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.ts';
import { hashPassword, normalizeName, signSessionToken, verifyPassword } from '../utils/security.ts';
import { COOKIE_NAME, requireAuth } from '../middleware/auth.ts';
import { logActivity } from '../services/activity.ts';

const router = Router();

const teacherLoginSchema = z.object({
  teacherName: z.string().trim().min(2, 'Teacher name is required'),
  teacherId: z.string().trim().min(2, 'Teacher ID is required'),
  password: z.string().min(4, 'Password is required'),
});

const teacherRegisterSchema = z.object({
  teacherName: z.string().trim().min(2, 'Teacher name is required'),
  teacherId: z
    .string()
    .trim()
    .min(3, 'Unique Teacher ID must be at least 3 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'Teacher ID can only contain letters, numbers, hyphens, and underscores'),
  instituteName: z.string().trim().min(2, 'Institute name is required'),
  subjects: z.string().trim().optional().default(''),
  email: z.string().trim().email('Invalid email').or(z.literal('')).optional().default(''),
  phone: z.string().trim().optional().default(''),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const studentLoginSchema = z.object({
  studentName: z.string().trim().min(2, 'Student name is required'),
  studentId: z.string().trim().min(2, 'Student ID is required'),
  password: z.string().min(4, 'Password is required'),
});

function getCookieOptions(req: any) {
  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const host = typeof req.headers.host === 'string' ? req.headers.host : '';
  const isCrossOrigin = Boolean(origin && host && !origin.toLowerCase().includes(host.toLowerCase()));
  return {
    httpOnly: true,
    secure: isSecure,
    sameSite: (isCrossOrigin && isSecure ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  };
}

function setAuthCookie(req: any, res: any, token: string) {
  res.cookie(COOKIE_NAME, token, {
    ...getCookieOptions(req),
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

router.get('/config', (_req, res) => {
  const demoMode = process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEMO_CREDENTIALS !== 'false';
  res.json({ demoMode });
});

router.post('/teacher/login', async (req, res) => {
  const parsed = teacherLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login input' });
    return;
  }

  const { teacherName, teacherId, password } = parsed.data;
  const db = await getDb();
  const teacher = await db.queryOne<{
    id: number;
    teacher_id: string;
    name: string;
    email: string;
    phone: string;
    institute_name: string;
    subjects: string;
    password_hash: string;
  }>('SELECT * FROM teachers WHERE UPPER(teacher_id) = UPPER(?)', teacherId.trim());

  if (!teacher || normalizeName(teacher.name) !== normalizeName(teacherName) || !verifyPassword(password, teacher.password_hash)) {
    res.status(401).json({ error: 'Invalid Teacher Name, Teacher ID, or Password.' });
    return;
  }

  const token = signSessionToken({
    role: 'teacher',
    id: teacher.id,
    teacherId: teacher.id,
    code: teacher.teacher_id,
    name: teacher.name,
  });

  setAuthCookie(req, res, token);
  res.json({
    token,
    user: {
      role: 'teacher',
      id: teacher.id,
      teacherId: teacher.teacher_id,
      name: teacher.name,
      instituteName: teacher.institute_name,
      subjects: teacher.subjects,
      email: teacher.email,
      phone: teacher.phone,
    },
  });
});

router.post('/teacher/register', async (req, res) => {
  const parsed = teacherRegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }

  const { teacherName, teacherId, instituteName, subjects, email, phone, password } = parsed.data;
  const db = await getDb();
  const existing = await db.queryOne('SELECT id FROM teachers WHERE UPPER(teacher_id) = UPPER(?)', teacherId);
  if (existing) {
    res.status(409).json({ error: `Teacher ID "${teacherId}" is already registered.` });
    return;
  }

  const codeUpper = teacherId.toUpperCase();
  const passwordHash = hashPassword(password);

  const info = await db.run(
    `INSERT INTO teachers (teacher_id, name, email, phone, institute_name, subjects, password_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    codeUpper,
    teacherName,
    email,
    phone,
    instituteName,
    subjects,
    passwordHash
  );

  const newTeacherId = Number(info.lastInsertRowid);
  await db.run('INSERT INTO whatsapp_settings (teacher_id, enabled, auto_check_enabled) VALUES (?, 1, 1)', newTeacherId);
  await logActivity(newTeacherId, 'teacher', teacherName, 'TEACHER_REGISTERED', `Created coaching account for ${instituteName}.`);

  const token = signSessionToken({
    role: 'teacher',
    id: newTeacherId,
    teacherId: newTeacherId,
    code: codeUpper,
    name: teacherName,
  });

  setAuthCookie(req, res, token);
  res.status(201).json({
    token,
    user: {
      role: 'teacher',
      id: newTeacherId,
      teacherId: codeUpper,
      name: teacherName,
      instituteName,
      subjects,
      email,
      phone,
    },
  });
});

router.post('/student/login', async (req, res) => {
  const parsed = studentLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login input' });
    return;
  }

  const { studentName, studentId, password } = parsed.data;
  const db = await getDb();
  const student = await db.queryOne<{
    id: number;
    student_id: string;
    teacher_id: number;
    batch_id: number | null;
    batch_name: string | null;
    batch_code: string | null;
    institute_name: string;
    teacher_name: string;
    full_name: string;
    password_hash: string;
    phone: string;
    guardian_phone: string;
    admission_date: string;
  }>(
    `SELECT s.*, b.name as batch_name, b.batch_code, t.institute_name, t.name as teacher_name
     FROM students s
     LEFT JOIN batches b ON b.id = s.batch_id
     JOIN teachers t ON t.id = s.teacher_id
     WHERE UPPER(s.student_id) = UPPER(?)`,
    studentId.trim()
  );

  if (
    !student ||
    normalizeName(student.full_name) !== normalizeName(studentName) ||
    !verifyPassword(password, student.password_hash)
  ) {
    res.status(401).json({ error: 'Invalid Student Name, Student ID, or Password.' });
    return;
  }

  const token = signSessionToken({
    role: 'student',
    id: student.id,
    teacherId: student.teacher_id,
    code: student.student_id,
    name: student.full_name,
  });

  setAuthCookie(req, res, token);
  res.json({
    token,
    user: {
      role: 'student',
      id: student.id,
      studentId: student.student_id,
      name: student.full_name,
      batchId: student.batch_id,
      batchName: student.batch_name || 'Unassigned',
      batchCode: student.batch_code || '-',
      instituteName: student.institute_name,
      teacherName: student.teacher_name,
      admissionDate: student.admission_date,
    },
  });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, getCookieOptions(req));
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  const db = await getDb();
  const user = req.user!;
  if (user.role === 'teacher') {
    const teacher = await db.queryOne<{
      id: number;
      teacher_id: string;
      name: string;
      email: string;
      phone: string;
      institute_name: string;
      subjects: string;
    }>('SELECT id, teacher_id, name, email, phone, institute_name, subjects FROM teachers WHERE id = ?', user.id);
    if (!teacher) {
      res.status(401).json({ error: 'Session no longer valid' });
      return;
    }
    res.json({
      user: {
        role: 'teacher',
        id: teacher.id,
        teacherId: teacher.teacher_id,
        name: teacher.name,
        instituteName: teacher.institute_name,
        subjects: teacher.subjects,
        email: teacher.email,
        phone: teacher.phone,
      },
    });
    return;
  }

  const student = await db.queryOne<{
    id: number;
    student_id: string;
    full_name: string;
    batch_id: number | null;
    admission_date: string;
    batch_name: string | null;
    batch_code: string | null;
    institute_name: string;
    teacher_name: string;
  }>(
    `SELECT s.id, s.student_id, s.full_name, s.batch_id, s.admission_date,
            b.name as batch_name, b.batch_code, t.institute_name, t.name as teacher_name
     FROM students s
     LEFT JOIN batches b ON b.id = s.batch_id
     JOIN teachers t ON t.id = s.teacher_id
     WHERE s.id = ?`,
    user.id
  );

  if (!student) {
    res.status(401).json({ error: 'Session no longer valid' });
    return;
  }

  res.json({
    user: {
      role: 'student',
      id: student.id,
      studentId: student.student_id,
      name: student.full_name,
      batchId: student.batch_id,
      batchName: student.batch_name || 'Unassigned',
      batchCode: student.batch_code || '-',
      instituteName: student.institute_name,
      teacherName: student.teacher_name,
      admissionDate: student.admission_date,
    },
  });
});

export default router;
