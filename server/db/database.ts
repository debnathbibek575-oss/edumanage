import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient, type Client as LibsqlClient, type InValue, type Transaction as LibsqlTransaction } from '@libsql/client/web';
import { hashPassword } from '../utils/security.ts';

export type DbMode = 'turso' | 'local_sqlite';

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface DbExecutor {
  queryAll<T = Record<string, any>>(sql: string, ...params: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, any>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  run(sql: string, ...params: unknown[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
}

export interface DbClient extends DbExecutor {
  mode: DbMode;
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  backupToFile(destPath: string): Promise<void>;
  close(): void;
}

let dbInstance: DbClient | null = null;
let dbInitPromise: Promise<DbClient> | null = null;
let dbEpoch = 0;

export function isServerlessRuntime(): boolean {
  return (
    process.env.NETLIFY === 'true' ||
    Boolean(process.env.LAMBDA_TASK_ROOT || process.env.AWS_LAMBDA_FUNCTION_NAME)
  );
}

export function isTursoConfigured(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL?.trim());
}

export function getDbMode(): DbMode {
  return isTursoConfigured() ? 'turso' : 'local_sqlite';
}

export function assertDatabaseConfig(): void {
  const url = process.env.TURSO_DATABASE_URL?.trim() || '';
  if (url) {
    if (
      process.env.NODE_ENV === 'production' &&
      (url.startsWith('libsql://') || url.startsWith('https://')) &&
      !process.env.TURSO_AUTH_TOKEN?.trim()
    ) {
      throw new Error('TURSO_AUTH_TOKEN is required in production when using a remote TURSO_DATABASE_URL.');
    }
    return;
  }

  if (isServerlessRuntime() && process.env.NODE_ENV === 'production') {
    throw new Error(
      'TURSO_DATABASE_URL is mandatory in production serverless deployments (Netlify). Refusing to fall back to ephemeral /tmp SQLite storage.'
    );
  }
}

export function getDbPath(): string {
  if (isTursoConfigured()) return process.env.TURSO_DATABASE_URL!.trim();
  if (process.env.DATABASE_PATH) return process.env.DATABASE_PATH;
  if (process.env.EDUMANAGE_DB_PATH) return process.env.EDUMANAGE_DB_PATH;
  if (isServerlessRuntime()) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('TURSO_DATABASE_URL is required in production serverless deployments.');
    }
    return path.join(os.tmpdir(), 'edumanage-dev.sqlite');
  }
  if (process.env.NODE_ENV === 'production') return '/var/data/edumanage.sqlite';
  return path.join(process.cwd(), 'data', 'edumanage.db');
}

export function getBackupsDir(): string {
  if (process.env.BACKUPS_DIR) return process.env.BACKUPS_DIR;
  if (process.env.EDUMANAGE_BACKUPS_DIR) return process.env.EDUMANAGE_BACKUPS_DIR;
  if (isTursoConfigured() || isServerlessRuntime()) {
    return path.join(os.tmpdir(), 'edumanage-backups');
  }
  return path.join(path.dirname(getDbPath()), 'backups');
}

function normalizeParams(params: unknown[]): InValue[] {
  return params.map((p) => (p === undefined ? null : (p as InValue)));
}

function normalizeSqliteParams(params: unknown[]): Array<string | number | bigint | Uint8Array | null> {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p as string | number | bigint | Uint8Array;
  });
}

async function createLocalSqliteClient(dbPath: string): Promise<DbClient> {
  const { DatabaseSync, backup: sqliteBackup } = await import('node:sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.mkdirSync(getBackupsDir(), { recursive: true });

  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA journal_mode = WAL;');
  raw.exec('PRAGMA synchronous = NORMAL;');
  raw.exec('PRAGMA busy_timeout = 5000;');
  raw.exec('PRAGMA foreign_keys = ON;');

  const executor: DbExecutor = {
    async queryAll<T = Record<string, any>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const rows = raw.prepare(sql).all(...normalizeSqliteParams(params)) as Array<Record<string, any>>;
      return rows.map((r) => ({ ...r }) as T);
    },
    async queryOne<T = Record<string, any>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const row = raw.prepare(sql).get(...normalizeSqliteParams(params)) as Record<string, any> | undefined;
      return row ? ({ ...row } as T) : undefined;
    },
    async run(sql: string, ...params: unknown[]): Promise<RunResult> {
      const info = raw.prepare(sql).run(...normalizeSqliteParams(params));
      return {
        lastInsertRowid: Number(info.lastInsertRowid ?? 0),
        changes: Number(info.changes ?? 0),
      };
    },
    async exec(sql: string): Promise<void> {
      raw.exec(sql);
    },
  };

  return {
    mode: 'local_sqlite',
    ...executor,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      raw.exec('BEGIN IMMEDIATE;');
      try {
        const result = await fn(executor);
        raw.exec('COMMIT;');
        return result;
      } catch (err) {
        try {
          raw.exec('ROLLBACK;');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    },
    async backupToFile(destPath: string): Promise<void> {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      await sqliteBackup(raw, destPath);
    },
    close(): void {
      raw.close();
    },
  };
}

function wrapTursoRunner(runner: LibsqlClient | LibsqlTransaction): DbExecutor {
  const mapRows = <T>(columns: string[], rows: Array<ArrayLike<unknown>>): T[] => {
    return rows.map((row) => {
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < columns.length; i++) {
        const val = row[i];
        obj[columns[i]] = typeof val === 'bigint' ? Number(val) : val;
      }
      return obj as T;
    });
  };

  return {
    async queryAll<T = Record<string, any>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const res = await runner.execute({ sql, args: normalizeParams(params) });
      return mapRows<T>(res.columns, res.rows as unknown as Array<ArrayLike<unknown>>);
    },
    async queryOne<T = Record<string, any>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const res = await runner.execute({ sql, args: normalizeParams(params) });
      if (res.rows.length === 0) return undefined;
      return mapRows<T>(res.columns, [res.rows[0] as unknown as ArrayLike<unknown>])[0];
    },
    async run(sql: string, ...params: unknown[]): Promise<RunResult> {
      const res = await runner.execute({ sql, args: normalizeParams(params) });
      return {
        lastInsertRowid: Number(res.lastInsertRowid ?? 0),
        changes: Number(res.rowsAffected ?? 0),
      };
    },
    async exec(sql: string): Promise<void> {
      await runner.executeMultiple(sql);
    },
  };
}

function createTursoClient(): DbClient {
  const url = process.env.TURSO_DATABASE_URL!.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
  const client = createClient({ url, authToken, intMode: 'number' });
  const runner = wrapTursoRunner(client);

  return {
    mode: 'turso',
    ...runner,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const tx = await client.transaction('write');
      try {
        const result = await fn(wrapTursoRunner(tx));
        await tx.commit();
        return result;
      } catch (err) {
        try {
          await tx.rollback();
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    },
    async backupToFile(_destPath: string): Promise<void> {
      throw new Error('SQLite file snapshot backup is only supported for local SQLite storage. Use JSON Export Backup or Turso point-in-time recovery.');
    },
    close(): void {
      client.close();
    },
  };
}

export async function getDb(): Promise<DbClient> {
  if (dbInstance) return dbInstance;
  if (dbInitPromise) return dbInitPromise;

  const epoch = dbEpoch;
  dbInitPromise = (async () => {
    assertDatabaseConfig();
    const client = isTursoConfigured() ? createTursoClient() : await createLocalSqliteClient(getDbPath());
    try {
      await initSchema(client);
      if (process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_DATA === 'true') {
        await seedIfEmpty(client);
      }
      if (epoch !== dbEpoch) {
        client.close();
        throw new Error('Database initialization was superseded by closeDb().');
      }
      dbInstance = client;
      return client;
    } catch (err) {
      try {
        client.close();
      } catch {
        // ignore close error
      }
      throw err;
    } finally {
      if (!dbInstance && epoch === dbEpoch) {
        dbInitPromise = null;
      }
    }
  })();

  return dbInitPromise;
}

export function closeDb(): void {
  dbEpoch++;
  dbInitPromise = null;
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export async function withTransaction<T>(db: DbClient, fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}

async function initSchema(db: DbClient): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      institute_name TEXT NOT NULL DEFAULT 'EduManage Smart Coaching',
      subjects TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_code TEXT NOT NULL UNIQUE,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      subjects TEXT NOT NULL,
      schedule_summary TEXT NOT NULL DEFAULT '',
      monthly_fee REAL NOT NULL DEFAULT 0,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL UNIQUE,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      phone TEXT NOT NULL,
      guardian_phone TEXT NOT NULL,
      guardian_whatsapp_consent INTEGER NOT NULL DEFAULT 1,
      admission_date TEXT NOT NULL,
      total_course_fee REAL NOT NULL DEFAULT 0,
      monthly_fee REAL NOT NULL DEFAULT 0,
      fee_due_day INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      attendance_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Present', 'Absent')),
      remarks TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, attendance_date)
    );

    CREATE TABLE IF NOT EXISTS tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      subject TEXT NOT NULL,
      test_date TEXT NOT NULL,
      max_marks REAL NOT NULL,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS test_marks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      marks_obtained REAL NOT NULL,
      remarks TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(test_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS ranking_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
      test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      rank_position INTEGER NOT NULL,
      is_tied INTEGER NOT NULL DEFAULT 0,
      marks_obtained REAL NOT NULL,
      max_marks REAL NOT NULL,
      percentage REAL NOT NULL,
      generated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(test_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS daily_performance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      record_date TEXT NOT NULL,
      homework_status TEXT NOT NULL CHECK (homework_status IN ('Completed', 'Partial', 'Not Done')),
      participation_score INTEGER NOT NULL CHECK (participation_score BETWEEN 1 AND 5),
      performance_score INTEGER NOT NULL CHECK (performance_score BETWEEN 1 AND 10),
      comments TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS class_routines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
      day_of_week TEXT NOT NULL CHECK (day_of_week IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')),
      class_date TEXT DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      subject TEXT NOT NULL,
      instructor_name TEXT NOT NULL,
      room TEXT DEFAULT 'Room 101',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('Exam Notification', 'Class Cancellation', 'Holiday Announcement', 'Important Update', 'Assignment Notification', 'Fee Reminder')),
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'Important', 'Urgent')),
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fee_dues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      billing_month TEXT NOT NULL,
      due_date TEXT NOT NULL,
      amount_due REAL NOT NULL,
      amount_paid REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('Paid', 'Pending', 'Overdue')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, billing_month)
    );

    CREATE TABLE IF NOT EXISTS fee_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      fee_due_id INTEGER REFERENCES fee_dues(id) ON DELETE SET NULL,
      amount REAL NOT NULL,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      receipt_no TEXT NOT NULL UNIQUE,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      guardian_phone TEXT NOT NULL,
      pending_amount REAL NOT NULL,
      pending_months INTEGER NOT NULL,
      reminder_cycle_key TEXT NOT NULL,
      message_text TEXT NOT NULL,
      template_name TEXT NOT NULL DEFAULT 'fee_payment_reminder',
      template_language TEXT NOT NULL DEFAULT 'en',
      provider_mode TEXT NOT NULL CHECK (provider_mode IN ('meta_cloud_api', 'sandbox_simulation')),
      status TEXT NOT NULL CHECK (status IN ('sent', 'simulated', 'failed', 'skipped_no_consent', 'skipped_duplicate')),
      provider_message_id TEXT DEFAULT '',
      http_status INTEGER DEFAULT NULL,
      attempt_count INTEGER NOT NULL DEFAULT 1,
      last_attempt_at TEXT NOT NULL DEFAULT (datetime('now')),
      error_message TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_settings (
      teacher_id INTEGER PRIMARY KEY REFERENCES teachers(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 1,
      phone_number_id TEXT DEFAULT '',
      business_account_id TEXT DEFAULT '',
      access_token TEXT DEFAULT '',
      template_name TEXT DEFAULT 'fee_payment_reminder',
      template_language TEXT NOT NULL DEFAULT 'en',
      safe_test_mode INTEGER NOT NULL DEFAULT 0,
      test_allowlist_phones TEXT NOT NULL DEFAULT '',
      auto_check_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      actor_role TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action_type TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS backup_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      backup_type TEXT NOT NULL CHECK (backup_type IN ('sqlite_snapshot', 'json_export')),
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_students_teacher ON students(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_students_batch ON students(batch_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_teacher_date ON attendance(teacher_id, attendance_date);
    CREATE INDEX IF NOT EXISTS idx_test_marks_test ON test_marks(test_id);
    CREATE INDEX IF NOT EXISTS idx_fee_dues_student ON fee_dues(student_id);
    CREATE INDEX IF NOT EXISTS idx_notices_teacher ON notices(teacher_id);
  `);

  // Safe non-destructive migrations for existing databases
  await ensureColumn(db, 'whatsapp_settings', 'template_language', "TEXT NOT NULL DEFAULT 'en'");
  await ensureColumn(db, 'whatsapp_settings', 'safe_test_mode', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'whatsapp_settings', 'test_allowlist_phones', "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, 'whatsapp_logs', 'template_name', "TEXT NOT NULL DEFAULT 'fee_payment_reminder'");
  await ensureColumn(db, 'whatsapp_logs', 'template_language', "TEXT NOT NULL DEFAULT 'en'");
  await ensureColumn(db, 'whatsapp_logs', 'http_status', 'INTEGER DEFAULT NULL');
  await ensureColumn(db, 'whatsapp_logs', 'attempt_count', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn(db, 'whatsapp_logs', 'last_attempt_at', "TEXT NOT NULL DEFAULT ''");
}

async function ensureColumn(db: DbClient, table: string, column: string, definition: string): Promise<void> {
  const cols = await db.queryAll<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    try {
      await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (!msg.includes('duplicate column')) {
        throw err;
      }
    }
  }
}

function formatDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function formatMonthOffset(monthsOffset: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + monthsOffset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function seedIfEmpty(db: DbClient): Promise<void> {
  const countRow = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM teachers');
  if (Number(countRow?.cnt ?? 0) > 0) return;

  await withTransaction(db, async (tx) => {
    const insideTxCount = await tx.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM teachers');
    if (Number(insideTxCount?.cnt ?? 0) > 0) return;
    const teacher1Hash = hashPassword('teacher123');
    const teacher2Hash = hashPassword('teacher123');
    const studentHash = hashPassword('student123');

    const t1Res = await tx.run(
      `INSERT INTO teachers (teacher_id, name, email, phone, institute_name, subjects, password_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'TCH-1001',
      'Dr. Rajesh Sharma',
      'rajesh@edumanage.edu',
      '+919876543210',
      'Apex Scholars Coaching Academy',
      'Physics, Mathematics',
      teacher1Hash
    );
    const t1Id = Number(t1Res.lastInsertRowid);

    const t2Res = await tx.run(
      `INSERT INTO teachers (teacher_id, name, email, phone, institute_name, subjects, password_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'TCH-1002',
      'Prof. Ananya Verma',
      'ananya@edumanage.edu',
      '+919811122233',
      'Horizon Science Institute',
      'Chemistry, Biology',
      teacher2Hash
    );
    const t2Id = Number(t2Res.lastInsertRowid);

    await tx.run('INSERT INTO whatsapp_settings (teacher_id, enabled, auto_check_enabled) VALUES (?, 1, 1)', t1Id);
    await tx.run('INSERT INTO whatsapp_settings (teacher_id, enabled, auto_check_enabled) VALUES (?, 1, 1)', t2Id);

    // Batches for Teacher 1
    const b1Res = await tx.run(
      `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'BCH-JEE-26',
      t1Id,
      'JEE Zenith Batch',
      'Physics, Mathematics, Chemistry',
      'Mon, Wed, Fri • 4:00 PM - 6:30 PM',
      3500,
      'Intensive engineering entrance preparation batch for Class 12 & Dropper students.'
    );
    const b1Id = Number(b1Res.lastInsertRowid);

    const b2Res = await tx.run(
      `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'BCH-FND-10',
      t1Id,
      'Class 10 Foundation',
      'Mathematics, Science',
      'Tue, Thu, Sat • 4:30 PM - 6:00 PM',
      2200,
      'Board exam mastery and Olympiad foundation batch.'
    );
    const b2Id = Number(b2Res.lastInsertRowid);

    const b3Res = await tx.run(
      `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'BCH-NEET-26',
      t1Id,
      'NEET Precision Physics',
      'Physics, Mechanics & Optics',
      'Tue, Thu, Sat • 6:15 PM - 7:45 PM',
      3000,
      'Concept-first physics coaching tailored for medical aspirants.'
    );
    const b3Id = Number(b3Res.lastInsertRowid);

    // Batch for Teacher 2 (isolation verification)
    const b4Res = await tx.run(
      `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'BCH-BIO-11',
      t2Id,
      'Class 11 Bio Mastery',
      'Biology, Organic Chemistry',
      'Mon, Wed, Fri • 5:00 PM - 6:30 PM',
      2800,
      'Detailed NCERT & competitive biology coaching.'
    );
    const b4Id = Number(b4Res.lastInsertRowid);

    // Students for Teacher 1
    const studentsData = [
      {
        code: 'STU-2026-001',
        batchId: b1Id,
        name: 'Aarav Patel',
        phone: '+919820112233',
        guardianPhone: '+919820112200',
        consent: 1,
        admission: formatDateOffset(-140),
        courseFee: 42000,
        monthlyFee: 3500,
      },
      {
        code: 'STU-2026-002',
        batchId: b1Id,
        name: 'Priya Nair',
        phone: '+919820223344',
        guardianPhone: '+919820223300',
        consent: 1,
        admission: formatDateOffset(-135),
        courseFee: 42000,
        monthlyFee: 3500,
      },
      {
        code: 'STU-2026-003',
        batchId: b1Id,
        name: 'Rohan Kulkarni',
        phone: '+919820334455',
        guardianPhone: '+919820334400',
        consent: 1,
        admission: formatDateOffset(-130),
        courseFee: 42000,
        monthlyFee: 3500,
      },
      {
        code: 'STU-2026-004',
        batchId: b1Id,
        name: 'Sneha Gupta',
        phone: '+919820445566',
        guardianPhone: '+919820445500',
        consent: 1,
        admission: formatDateOffset(-120),
        courseFee: 42000,
        monthlyFee: 3500,
      },
      {
        code: 'STU-2026-005',
        batchId: b2Id,
        name: 'Vivaan Mehta',
        phone: '+919820556677',
        guardianPhone: '+919820556600',
        consent: 1,
        admission: formatDateOffset(-110),
        courseFee: 26400,
        monthlyFee: 2200,
      },
      {
        code: 'STU-2026-006',
        batchId: b2Id,
        name: 'Ishita Roy',
        phone: '+919820667788',
        guardianPhone: '+919820667700',
        consent: 1,
        admission: formatDateOffset(-105),
        courseFee: 26400,
        monthlyFee: 2200,
      },
      {
        code: 'STU-2026-007',
        batchId: b2Id,
        name: 'Kabir Joshi',
        phone: '+919820778899',
        guardianPhone: '+919820778800',
        consent: 0,
        admission: formatDateOffset(-100),
        courseFee: 26400,
        monthlyFee: 2200,
      },
      {
        code: 'STU-2026-008',
        batchId: b3Id,
        name: 'Diya Deshmukh',
        phone: '+919820889900',
        guardianPhone: '+919820889911',
        consent: 1,
        admission: formatDateOffset(-95),
        courseFee: 36000,
        monthlyFee: 3000,
      },
    ];

    const insertStudentSql = `INSERT INTO students (student_id, teacher_id, batch_id, full_name, password_hash, phone, guardian_phone, guardian_whatsapp_consent, admission_date, total_course_fee, monthly_fee, fee_due_day)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 10)`;

    const studentIds: number[] = [];
    for (const s of studentsData) {
      const r = await tx.run(
        insertStudentSql,
        s.code,
        t1Id,
        s.batchId,
        s.name,
        studentHash,
        s.phone,
        s.guardianPhone,
        s.consent,
        s.admission,
        s.courseFee,
        s.monthlyFee
      );
      studentIds.push(Number(r.lastInsertRowid));
    }

    // Student for Teacher 2
    await tx.run(
      insertStudentSql,
      'STU-2026-901',
      t2Id,
      b4Id,
      'Meera Krishnan',
      studentHash,
      '+919811990011',
      '+919811990022',
      1,
      formatDateOffset(-60),
      33600,
      2800
    );

    // Attendance for past 10 days + today
    const insertAttendanceSql = `INSERT INTO attendance (teacher_id, batch_id, student_id, attendance_date, status, remarks)
       VALUES (?, ?, ?, ?, ?, ?)`;
    for (let dayOffset = -9; dayOffset <= 0; dayOffset++) {
      const dateStr = formatDateOffset(dayOffset);
      for (let idx = 0; idx < studentsData.length; idx++) {
        const s = studentsData[idx];
        const sid = studentIds[idx];
        const isAbsent =
          (idx === 2 && (dayOffset === -3 || dayOffset === -1)) ||
          (idx === 5 && dayOffset === -2) ||
          (idx === 6 && dayOffset === 0);
        await tx.run(insertAttendanceSql, t1Id, s.batchId, sid, dateStr, isAbsent ? 'Absent' : 'Present', isAbsent ? 'Informed absence' : '');
      }
    }

    // Tests for Teacher 1
    const insertTestSql = `INSERT INTO tests (teacher_id, batch_id, name, subject, test_date, max_marks, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`;
    const test1Id = Number(
      (await tx.run(insertTestSql, t1Id, b1Id, 'Electrostatics Unit Test', 'Physics', formatDateOffset(-25), 100, 'Gauss law, capacitance, and electric potential')).lastInsertRowid
    );
    const test2Id = Number(
      (await tx.run(insertTestSql, t1Id, b1Id, 'Calculus Mid-Term', 'Mathematics', formatDateOffset(-10), 100, 'Limits, continuity, derivatives & integration')).lastInsertRowid
    );
    const test3Id = Number(
      (await tx.run(insertTestSql, t1Id, b2Id, 'Trigonometry & Quadratic Quiz', 'Mathematics', formatDateOffset(-12), 50, 'Chapter 4 & 8 assessment')).lastInsertRowid
    );
    // Upcoming tests
    await tx.run(insertTestSql, t1Id, b1Id, 'Magnetism & EMI Mock Exam', 'Physics', formatDateOffset(5), 100, 'Full JEE pattern objective + numerical test');
    await tx.run(insertTestSql, t1Id, b2Id, 'Light & Optics Assessment', 'Science', formatDateOffset(8), 50, 'Ray diagrams, lenses, and numericals');

    // Marks
    const insertMarkSql = `INSERT INTO test_marks (teacher_id, test_id, student_id, marks_obtained, remarks)
       VALUES (?, ?, ?, ?, ?)`;
    await tx.run(insertMarkSql, t1Id, test1Id, studentIds[0], 92, 'Excellent conceptual clarity');
    await tx.run(insertMarkSql, t1Id, test1Id, studentIds[1], 88, 'Strong problem solving');
    await tx.run(insertMarkSql, t1Id, test1Id, studentIds[2], 74, 'Needs more practice on Gauss law');
    await tx.run(insertMarkSql, t1Id, test1Id, studentIds[3], 88, 'Consistent accuracy');

    await tx.run(insertMarkSql, t1Id, test2Id, studentIds[0], 95, 'Top accuracy in integration');
    await tx.run(insertMarkSql, t1Id, test2Id, studentIds[1], 95, 'Outstanding speed & steps');
    await tx.run(insertMarkSql, t1Id, test2Id, studentIds[2], 78, 'Improved from previous test');
    await tx.run(insertMarkSql, t1Id, test2Id, studentIds[3], 84, 'Good analytical approach');

    await tx.run(insertMarkSql, t1Id, test3Id, studentIds[4], 46, 'Great work');
    await tx.run(insertMarkSql, t1Id, test3Id, studentIds[5], 42, 'Good effort');
    await tx.run(insertMarkSql, t1Id, test3Id, studentIds[6], 35, 'Review quadratic roots');

    // Ranking snapshots for tests 1, 2, 3
    const snapshotSql = `INSERT INTO ranking_snapshots (teacher_id, batch_id, test_id, student_id, rank_position, is_tied, marks_obtained, max_marks, percentage)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await tx.run(snapshotSql, t1Id, b1Id, test1Id, studentIds[0], 1, 0, 92, 100, 92);
    await tx.run(snapshotSql, t1Id, b1Id, test1Id, studentIds[1], 2, 1, 88, 100, 88);
    await tx.run(snapshotSql, t1Id, b1Id, test1Id, studentIds[3], 2, 1, 88, 100, 88);
    await tx.run(snapshotSql, t1Id, b1Id, test1Id, studentIds[2], 4, 0, 74, 100, 74);

    await tx.run(snapshotSql, t1Id, b1Id, test2Id, studentIds[0], 1, 1, 95, 100, 95);
    await tx.run(snapshotSql, t1Id, b1Id, test2Id, studentIds[1], 1, 1, 95, 100, 95);
    await tx.run(snapshotSql, t1Id, b1Id, test2Id, studentIds[3], 3, 0, 84, 100, 84);
    await tx.run(snapshotSql, t1Id, b1Id, test2Id, studentIds[2], 4, 0, 78, 100, 78);

    await tx.run(snapshotSql, t1Id, b2Id, test3Id, studentIds[4], 1, 0, 46, 50, 92);
    await tx.run(snapshotSql, t1Id, b2Id, test3Id, studentIds[5], 2, 0, 42, 50, 84);
    await tx.run(snapshotSql, t1Id, b2Id, test3Id, studentIds[6], 3, 0, 35, 50, 70);

    // Daily performance entries
    const insertPerfSql = `INSERT INTO daily_performance (teacher_id, batch_id, student_id, record_date, homework_status, participation_score, performance_score, comments)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
    await tx.run(insertPerfSql, t1Id, b1Id, studentIds[0], formatDateOffset(-4), 'Completed', 5, 9, 'Solved all bonus rotational mechanics problems in class.');
    await tx.run(insertPerfSql, t1Id, b1Id, studentIds[0], formatDateOffset(-1), 'Completed', 5, 10, 'Led peer doubt-solving session effectively.');
    await tx.run(insertPerfSql, t1Id, b1Id, studentIds[1], formatDateOffset(-2), 'Completed', 5, 9, 'Very neat calculus derivation steps.');
    await tx.run(insertPerfSql, t1Id, b1Id, studentIds[2], formatDateOffset(-2), 'Partial', 3, 7, 'Completed 70% homework; encouraged to ask more questions.');
    await tx.run(insertPerfSql, t1Id, b1Id, studentIds[2], formatDateOffset(0), 'Completed', 4, 8, 'Noticeable improvement in vector resolution speed today!');
    await tx.run(insertPerfSql, t1Id, b2Id, studentIds[4], formatDateOffset(-1), 'Completed', 5, 9, 'Active participation in geometry proofs.');

    // Class Routines
    const insertRoutineSql = `INSERT INTO class_routines (teacher_id, batch_id, day_of_week, class_date, start_time, end_time, subject, instructor_name, room)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await tx.run(insertRoutineSql, t1Id, b1Id, 'Monday', '', '16:00', '17:30', 'Physics', 'Dr. Rajesh Sharma', 'Hall A');
    await tx.run(insertRoutineSql, t1Id, b1Id, 'Monday', '', '17:45', '19:00', 'Mathematics', 'Dr. Rajesh Sharma', 'Hall A');
    await tx.run(insertRoutineSql, t1Id, b1Id, 'Wednesday', '', '16:00', '17:30', 'Physics', 'Dr. Rajesh Sharma', 'Hall A');
    await tx.run(insertRoutineSql, t1Id, b1Id, 'Friday', '', '16:00', '18:00', 'Problem Solving & Doubt Lab', 'Dr. Rajesh Sharma', 'Lab 2');
    await tx.run(insertRoutineSql, t1Id, b2Id, 'Tuesday', '', '16:30', '18:00', 'Mathematics', 'Dr. Rajesh Sharma', 'Room 102');
    await tx.run(insertRoutineSql, t1Id, b2Id, 'Thursday', '', '16:30', '18:00', 'Science', 'Dr. Rajesh Sharma', 'Room 102');
    await tx.run(insertRoutineSql, t1Id, b3Id, 'Saturday', '', '18:15', '19:45', 'Physics Numericals', 'Dr. Rajesh Sharma', 'Hall B');

    // Notices
    const insertNoticeSql = `INSERT INTO notices (teacher_id, batch_id, category, priority, title, content, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`;
    await tx.run(
      insertNoticeSql,
      t1Id,
      b1Id,
      'Exam Notification',
      'Urgent',
      'Magnetism & EMI Mock Exam Scheduled',
      `Full-syllabus Magnetism & Electromagnetic Induction test will be held on ${formatDateOffset(5)} at 4:00 PM sharp. Bring scientific calculators? No — JEE standard rules apply.`,
      `${formatDateOffset(-1)} 10:00:00`
    );
    await tx.run(
      insertNoticeSql,
      t1Id,
      null,
      'Holiday Announcement',
      'Important',
      'Institute Annual Science Conclave — Special Timings',
      'Regular afternoon sessions this Saturday are rescheduled to the morning doubt clinic (9:00 AM - 11:30 AM).',
      `${formatDateOffset(-2)} 14:30:00`
    );
    await tx.run(
      insertNoticeSql,
      t1Id,
      b2Id,
      'Assignment Notification',
      'Normal',
      'Trigonometry Practice Sheet #4 Uploaded',
      'Complete Questions 1 to 25 before Thursday class. Marked as part of weekly homework tracking.',
      `${formatDateOffset(-3)} 16:00:00`
    );
    await tx.run(
      insertNoticeSql,
      t1Id,
      null,
      'Fee Reminder',
      'Important',
      'Monthly Fee Clearance Reminder',
      'Guardians are kindly requested to clear pending monthly tuition dues by the 10th of each month to avoid overdue notices.',
      `${formatDateOffset(-4)} 09:00:00`
    );

    // Fee Dues & Payments
    const m3 = formatMonthOffset(-3);
    const m2 = formatMonthOffset(-2);
    const m1 = formatMonthOffset(-1);
    const m0 = formatMonthOffset(0);

    const insertDueSql = `INSERT INTO fee_dues (teacher_id, student_id, billing_month, due_date, amount_due, amount_paid, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`;
    const insertPaymentSql = `INSERT INTO fee_payments (teacher_id, student_id, fee_due_id, amount, payment_date, payment_method, receipt_no, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

    let receiptCounter = 1001;
    const nextReceipt = () => `RCPT-2026-${receiptCounter++}`;

    // Aarav Patel (idx 0): All Paid!
    for (const m of [m3, m2, m1, m0]) {
      const dueId = Number((await tx.run(insertDueSql, t1Id, studentIds[0], m, `${m}-10`, 3500, 3500, 'Paid')).lastInsertRowid);
      await tx.run(insertPaymentSql, t1Id, studentIds[0], dueId, 3500, `${m}-08`, 'UPI', nextReceipt(), `Monthly fee for ${m}`);
    }

    // Priya Nair (idx 1): m3, m2, m1 Paid; m0 Pending
    for (const m of [m3, m2, m1]) {
      const dueId = Number((await tx.run(insertDueSql, t1Id, studentIds[1], m, `${m}-10`, 3500, 3500, 'Paid')).lastInsertRowid);
      await tx.run(insertPaymentSql, t1Id, studentIds[1], dueId, 3500, `${m}-09`, 'Bank Transfer', nextReceipt(), `Monthly fee for ${m}`);
    }
    await tx.run(insertDueSql, t1Id, studentIds[1], m0, `${m0}-10`, 3500, 0, 'Pending');

    // Rohan Kulkarni (idx 2): 3 consecutive unpaid overdue months (m3, m2, m1) + current month m0 -> triggers WhatsApp reminder!
    await tx.run(insertDueSql, t1Id, studentIds[2], m3, `${m3}-10`, 3500, 0, 'Overdue');
    await tx.run(insertDueSql, t1Id, studentIds[2], m2, `${m2}-10`, 3500, 0, 'Overdue');
    await tx.run(insertDueSql, t1Id, studentIds[2], m1, `${m1}-10`, 3500, 1000, 'Overdue');
    await tx.run(insertPaymentSql, t1Id, studentIds[2], null, 1000, `${m1}-18`, 'Cash', nextReceipt(), `Partial payment towards ${m1}`);
    await tx.run(insertDueSql, t1Id, studentIds[2], m0, `${m0}-10`, 3500, 0, 'Pending');

    // Sneha Gupta (idx 3): m3, m2 Paid; m1 Overdue; m0 Pending
    for (const m of [m3, m2]) {
      const dueId = Number((await tx.run(insertDueSql, t1Id, studentIds[3], m, `${m}-10`, 3500, 3500, 'Paid')).lastInsertRowid);
      await tx.run(insertPaymentSql, t1Id, studentIds[3], dueId, 3500, `${m}-07`, 'Card', nextReceipt(), `Monthly fee for ${m}`);
    }
    await tx.run(insertDueSql, t1Id, studentIds[3], m1, `${m1}-10`, 3500, 0, 'Overdue');
    await tx.run(insertDueSql, t1Id, studentIds[3], m0, `${m0}-10`, 3500, 0, 'Pending');

    // Vivaan Mehta (idx 4): All Paid
    for (const m of [m3, m2, m1, m0]) {
      const dueId = Number((await tx.run(insertDueSql, t1Id, studentIds[4], m, `${m}-10`, 2200, 2200, 'Paid')).lastInsertRowid);
      await tx.run(insertPaymentSql, t1Id, studentIds[4], dueId, 2200, `${m}-05`, 'UPI', nextReceipt(), `Monthly fee for ${m}`);
    }

    // Ishita Roy (idx 5): 3 consecutive unpaid months (m2, m1, m0) -> eligible for WhatsApp reminder!
    const d5m3 = Number((await tx.run(insertDueSql, t1Id, studentIds[5], m3, `${m3}-10`, 2200, 2200, 'Paid')).lastInsertRowid);
    await tx.run(insertPaymentSql, t1Id, studentIds[5], d5m3, 2200, `${m3}-09`, 'Cash', nextReceipt(), `Monthly fee for ${m3}`);
    await tx.run(insertDueSql, t1Id, studentIds[5], m2, `${m2}-10`, 2200, 0, 'Overdue');
    await tx.run(insertDueSql, t1Id, studentIds[5], m1, `${m1}-10`, 2200, 0, 'Overdue');
    await tx.run(insertDueSql, t1Id, studentIds[5], m0, `${m0}-10`, 2200, 0, 'Overdue');

    // Kabir Joshi (idx 6): 3 unpaid months, NO WhatsApp consent
    await tx.run(insertDueSql, t1Id, studentIds[6], m2, `${m2}-10`, 2200, 0, 'Overdue');
    await tx.run(insertDueSql, t1Id, studentIds[6], m1, `${m1}-10`, 2200, 0, 'Overdue');
    await tx.run(insertDueSql, t1Id, studentIds[6], m0, `${m0}-10`, 2200, 0, 'Overdue');

    // Diya Deshmukh (idx 7): All Paid
    for (const m of [m2, m1, m0]) {
      const dueId = Number((await tx.run(insertDueSql, t1Id, studentIds[7], m, `${m}-10`, 3000, 3000, 'Paid')).lastInsertRowid);
      await tx.run(insertPaymentSql, t1Id, studentIds[7], dueId, 3000, `${m}-06`, 'UPI', nextReceipt(), `Monthly fee for ${m}`);
    }

    // Activity logs
    const insertActSql = `INSERT INTO activity_logs (teacher_id, actor_role, actor_name, action_type, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`;
    await tx.run(insertActSql, t1Id, 'teacher', 'Dr. Rajesh Sharma', 'EXAM_PUBLISHED', 'Published Calculus Mid-Term marks and updated batch rankings.', `${formatDateOffset(-1)} 18:15:00`);
    await tx.run(insertActSql, t1Id, 'teacher', 'Dr. Rajesh Sharma', 'NOTICE_POSTED', 'Posted urgent notice: Magnetism & EMI Mock Exam Scheduled.', `${formatDateOffset(-1)} 10:05:00`);
    await tx.run(insertActSql, t1Id, 'teacher', 'Dr. Rajesh Sharma', 'ATTENDANCE_MARKED', 'Recorded today’s attendance across JEE Zenith and Foundation batches.', `${formatDateOffset(0)} 08:45:00`);
    await tx.run(insertActSql, t1Id, 'teacher', 'Dr. Rajesh Sharma', 'FEE_RECORDED', 'Recorded monthly fee payments for Aarav Patel and Diya Deshmukh.', `${formatDateOffset(-2)} 17:20:00`);
  });
}
