import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edumanage-audit-'));
process.env.SESSION_SECRET = 'audit-session-secret-minimum-32-chars-ok';

import { startLocalLibsqlHttpServer } from './tursoMockServer.ts';
import { assertDatabaseConfig, closeDb, getDb, getDbPath, withTransaction } from '../db/database.ts';
import { createApp, runScheduledWhatsAppChecks } from '../index.ts';
import { resolveSessionSecret, signSessionToken } from '../utils/security.ts';

test('Production config guards: SESSION_SECRET and database env checks are strictly enforced', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSecret = process.env.SESSION_SECRET;
  const prevAuthSecret = process.env.AUTH_SECRET;
  const prevNetlify = process.env.NETLIFY;
  const prevTursoUrl = process.env.TURSO_DATABASE_URL;
  const prevTursoToken = process.env.TURSO_AUTH_TOKEN;

  try {
    // 1. Missing or weak SESSION_SECRET in production must throw (no ephemeral fallback)
    process.env.NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    delete process.env.AUTH_SECRET;
    assert.throws(() => resolveSessionSecret(), /SESSION_SECRET/i);
    assert.throws(() => signSessionToken({ role: 'teacher', id: 1, teacherId: 1, code: 'TCH', name: 'Test' }), /SESSION_SECRET/i);

    process.env.SESSION_SECRET = 'too-short-secret';
    assert.throws(() => resolveSessionSecret(), /SESSION_SECRET/i);

    process.env.SESSION_SECRET = 'valid-production-session-secret-32chars!';
    assert.equal(resolveSessionSecret(), 'valid-production-session-secret-32chars!');

    // 2. Production Netlify/serverless must refuse /tmp SQLite fallback when TURSO_DATABASE_URL is missing
    process.env.NETLIFY = 'true';
    delete process.env.TURSO_DATABASE_URL;
    assert.throws(() => assertDatabaseConfig(), /TURSO_DATABASE_URL/i);
    assert.throws(() => getDbPath(), /TURSO_DATABASE_URL/i);

    // 3. Remote libsql:// in production requires TURSO_AUTH_TOKEN
    process.env.TURSO_DATABASE_URL = 'libsql://example-db.turso.io';
    delete process.env.TURSO_AUTH_TOKEN;
    assert.throws(() => assertDatabaseConfig(), /TURSO_AUTH_TOKEN/i);

    process.env.TURSO_AUTH_TOKEN = 'dummy-token';
    assert.doesNotThrow(() => assertDatabaseConfig());
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret !== undefined) process.env.SESSION_SECRET = prevSecret;
    else delete process.env.SESSION_SECRET;
    if (prevAuthSecret !== undefined) process.env.AUTH_SECRET = prevAuthSecret;
    else delete process.env.AUTH_SECRET;
    if (prevNetlify !== undefined) process.env.NETLIFY = prevNetlify;
    else delete process.env.NETLIFY;
    if (prevTursoUrl !== undefined) process.env.TURSO_DATABASE_URL = prevTursoUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (prevTursoToken !== undefined) process.env.TURSO_AUTH_TOKEN = prevTursoToken;
    else delete process.env.TURSO_AUTH_TOKEN;
  }
});

test('Repo hygiene: no secrets or local SQLite database files are tracked by git', () => {
  const tracked = execSync('git ls-files', { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);

  for (const file of tracked) {
    assert.equal(/\.db$|\.sqlite$/i.test(file), false, `Database binary tracked in git: ${file}`);
    assert.equal(/^\.env($|\.)/i.test(file) && file !== '.env.example', false, `Secret env file tracked in git: ${file}`);
  }
});

test('Render Express + Turso (@libsql/client/web) over HTTP: CORS, Bearer auth, cross-origin cookies, PDF/Excel, JSON restore, and WhatsApp scheduler', async () => {
  const tursoToken = 'test-turso-bearer-token-123';
  const sqliteBackingPath = path.join(tempDir, 'turso-backing.sqlite');
  const libsqlServer = await startLocalLibsqlHttpServer(sqliteBackingPath, tursoToken);

  const prevNodeEnv = process.env.NODE_ENV;
  const prevTursoUrl = process.env.TURSO_DATABASE_URL;
  const prevTursoToken = process.env.TURSO_AUTH_TOKEN;
  const prevSeed = process.env.SEED_DEMO_DATA;
  const prevCorsOrigin = process.env.CORS_ORIGIN;

  let httpServer: any;

  try {
    closeDb();
    process.env.NODE_ENV = 'production';
    process.env.SEED_DEMO_DATA = 'true';
    process.env.TURSO_DATABASE_URL = libsqlServer.url;
    process.env.TURSO_AUTH_TOKEN = tursoToken;
    process.env.CORS_ORIGIN = 'https://edumanage-frontend.netlify.app';

    // 1. Concurrent cold-start calls must initialize schema & seed once without UNIQUE race failures
    const clients = await Promise.all([getDb(), getDb(), getDb(), getDb()]);
    const db = clients[0];
    assert.equal(db.mode, 'turso');
    assert.ok(libsqlServer.getRequestCount() > 0);

    const teacherCount = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM teachers');
    assert.equal(teacherCount?.cnt, 2);

    // 2. Transaction commit & rollback over @libsql/client/web HttpTransaction
    const beforeBatches = (await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM batches'))!.cnt;
    await assert.rejects(
      () =>
        withTransaction(db, async (tx) => {
          await tx.run(
            `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee)
             VALUES (?, 1, 'Rollback Batch', 'Physics', 'Mon', 1000)`,
            'BCH-ROLLBACK-1'
          );
          await tx.run(
            `INSERT INTO batches (batch_code, teacher_id, name, subjects, schedule_summary, monthly_fee)
             VALUES (?, 1, 'Duplicate Batch', 'Physics', 'Tue', 1000)`,
            'BCH-ROLLBACK-1'
          );
        }),
      /UNIQUE|SQLITE_ERROR/i
    );
    const afterRollbackBatches = (await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM batches'))!.cnt;
    assert.equal(afterRollbackBatches, beforeBatches);

    // 3. Spin up Render Express app
    const app = createApp();
    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as { port: number };
    const apiBase = `http://127.0.0.1:${addr.port}`;
    const netlifyOrigin = 'https://edumanage-frontend.netlify.app';

    // 4. Health check reports Turso persistent mode
    const healthRes = await fetch(`${apiBase}/api/health`, { headers: { Origin: netlifyOrigin } });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('access-control-allow-origin'), netlifyOrigin);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.databaseMode, 'turso');
    assert.equal(healthJson.persistent, true);

    // 5. Cross-origin login returns Bearer token and SameSite=None; Secure cookie
    const loginRes = await fetch(`${apiBase}/api/auth/teacher/login`, {
      method: 'POST',
      headers: {
        Origin: netlifyOrigin,
        'Content-Type': 'application/json',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ teacherName: 'Dr. Rajesh Sharma', teacherId: 'TCH-1001', password: 'teacher123' }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.headers.get('access-control-allow-origin'), netlifyOrigin);
    assert.equal(loginRes.headers.get('access-control-allow-credentials'), 'true');
    const setCookieHeader = loginRes.headers.get('set-cookie') || '';
    assert.match(setCookieHeader, /edumanage_session=/i);
    assert.match(setCookieHeader, /SameSite=None/i);
    assert.match(setCookieHeader, /Secure/i);

    const loginData = (await loginRes.json()) as { token: string; user: any };
    assert.ok(loginData.token);

    // 6. Authenticated request with Authorization: Bearer token (works even if browser blocks third-party cookies)
    const studentsRes = await fetch(`${apiBase}/api/teacher/students?search=Aarav`, {
      headers: {
        Origin: netlifyOrigin,
        Authorization: `Bearer ${loginData.token}`,
      },
    });
    assert.equal(studentsRes.status, 200);
    const studentsJson = await studentsRes.json();
    assert.equal(studentsJson.students.length, 1);
    assert.equal(studentsJson.students[0].full_name, 'Aarav Patel');
    const aaravId = studentsJson.students[0].id;

    // 7. Binary PDF & Excel downloads with Bearer auth + CORS headers
    const pdfRes = await fetch(`${apiBase}/api/teacher/report-cards/${aaravId}/pdf`, {
      headers: {
        Origin: netlifyOrigin,
        Authorization: `Bearer ${loginData.token}`,
      },
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('access-control-allow-origin'), netlifyOrigin);
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');

    const xlsxRes = await fetch(`${apiBase}/api/teacher/analytics/export/excel`, {
      headers: {
        Origin: netlifyOrigin,
        Authorization: `Bearer ${loginData.token}`,
      },
    });
    assert.equal(xlsxRes.status, 200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBuf.subarray(0, 2).toString('utf8'), 'PK');

    // 8. SQLite snapshot rejected cleanly in Turso mode; JSON export + restore recalculates rankings
    const snapRes = await fetch(`${apiBase}/api/teacher/backups/snapshot`, {
      method: 'POST',
      headers: {
        Origin: netlifyOrigin,
        Authorization: `Bearer ${loginData.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(snapRes.status, 400);

    const exportRes = await fetch(`${apiBase}/api/teacher/backups/export-json`, {
      headers: {
        Origin: netlifyOrigin,
        Authorization: `Bearer ${loginData.token}`,
      },
    });
    assert.equal(exportRes.status, 200);
    const exportedBackup = await exportRes.json();
    assert.ok(exportedBackup.tests.length >= 3);

    const restoreRes = await fetch(`${apiBase}/api/teacher/backups/restore-json`, {
      method: 'POST',
      headers: {
        Origin: netlifyOrigin,
        Authorization: `Bearer ${loginData.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(exportedBackup),
    });
    assert.equal(restoreRes.status, 200);

    const rankingsAfterRestore = await fetch(`${apiBase}/api/teacher/rankings`, {
      headers: {
        Origin: netlifyOrigin,
        Authorization: `Bearer ${loginData.token}`,
      },
    });
    assert.equal(rankingsAfterRestore.status, 200);
    const rankingsJson = await rankingsAfterRestore.json();
    assert.ok(rankingsJson.examSnapshot.length > 0, 'Ranking snapshots must be regenerated on JSON restore');

    // 9. Logout clears cross-origin cookie
    const logoutRes = await fetch(`${apiBase}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: netlifyOrigin,
        'x-forwarded-proto': 'https',
      },
    });
    assert.equal(logoutRes.status, 200);
    const logoutCookieStr = logoutRes.headers.get('set-cookie') || '';
    assert.match(logoutCookieStr, /edumanage_session=/i);
    assert.match(logoutCookieStr, /SameSite=None/i);
    assert.match(logoutCookieStr, /Secure/i);

    // 10. Scheduled WhatsApp check runs cleanly against Turso DB
    const checkedTeachers = await runScheduledWhatsAppChecks();
    assert.equal(checkedTeachers, 2);

    // 11. Existing legacy table missing newer columns migrates cleanly via ensureColumn
    closeDb();
    libsqlServer.rawDb.exec('DROP TABLE IF EXISTS whatsapp_logs;');
    libsqlServer.rawDb.exec(`
      CREATE TABLE whatsapp_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        teacher_id INTEGER NOT NULL,
        student_id INTEGER NOT NULL,
        guardian_phone TEXT NOT NULL,
        pending_amount REAL NOT NULL,
        pending_months INTEGER NOT NULL,
        reminder_cycle_key TEXT NOT NULL,
        message_text TEXT NOT NULL,
        provider_mode TEXT NOT NULL,
        status TEXT NOT NULL,
        provider_message_id TEXT DEFAULT '',
        error_message TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
    const migratedDb = await getDb();
    const migratedCols = await migratedDb.queryAll<{ name: string }>('PRAGMA table_info(whatsapp_logs)');
    assert.ok(migratedCols.some((c) => c.name === 'attempt_count'));
    assert.ok(migratedCols.some((c) => c.name === 'template_name'));
  } finally {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
    closeDb();
    await libsqlServer.close();
    process.env.NODE_ENV = prevNodeEnv;
    if (prevTursoUrl !== undefined) process.env.TURSO_DATABASE_URL = prevTursoUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (prevTursoToken !== undefined) process.env.TURSO_AUTH_TOKEN = prevTursoToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (prevSeed !== undefined) process.env.SEED_DEMO_DATA = prevSeed;
    else delete process.env.SEED_DEMO_DATA;
    if (prevCorsOrigin !== undefined) process.env.CORS_ORIGIN = prevCorsOrigin;
    else delete process.env.CORS_ORIGIN;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
