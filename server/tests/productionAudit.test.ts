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
import { resolveSessionSecret, signSessionToken } from '../utils/security.ts';
import { handler as netlifyApiHandler, normalizeNetlifyEvent } from '../../netlify/functions/api.ts';
import { handler as whatsappCronHandler } from '../../netlify/functions/whatsapp-cron.ts';

test('Production config guards: SESSION_SECRET and serverless persistence are strictly enforced', async () => {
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

test('Turso (@libsql/client/web) over HTTP: concurrent cold start, migrations, transactions, Netlify binary PDF/Excel, JSON restore, and cron', async () => {
  const tursoToken = 'test-turso-bearer-token-123';
  const sqliteBackingPath = path.join(tempDir, 'turso-backing.sqlite');
  const libsqlServer = await startLocalLibsqlHttpServer(sqliteBackingPath, tursoToken);

  const prevNodeEnv = process.env.NODE_ENV;
  const prevTursoUrl = process.env.TURSO_DATABASE_URL;
  const prevTursoToken = process.env.TURSO_AUTH_TOKEN;
  const prevNetlify = process.env.NETLIFY;
  const prevSeed = process.env.SEED_DEMO_DATA;

  try {
    closeDb();
    process.env.NODE_ENV = 'production';
    process.env.NETLIFY = 'true';
    process.env.SEED_DEMO_DATA = 'true';
    process.env.TURSO_DATABASE_URL = libsqlServer.url;
    process.env.TURSO_AUTH_TOKEN = tursoToken;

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
          // Duplicate batch_code triggers constraint failure -> must rollback first insert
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

    // 3. Netlify event normalization when requestContext is omitted and rawQuery is used
    const norm = normalizeNetlifyEvent({
      rawUrl: 'https://site.netlify.app/.netlify/functions/api/teacher/students?search=Aarav',
      rawQuery: 'search=Aarav',
      path: '/.netlify/functions/api/teacher/students',
      httpMethod: 'GET',
      headers: { host: 'site.netlify.app', 'x-nf-client-connection-ip': '203.0.113.5' },
      multiValueHeaders: {},
      queryStringParameters: null,
      multiValueQueryStringParameters: null,
      body: null,
      isBase64Encoded: false,
    });
    assert.equal(norm.path, '/api/teacher/students');
    assert.equal(norm.queryStringParameters?.search, 'Aarav');

    // Helper to invoke Netlify API handler without artificial requestContext
    const callNetlify = async (opts: {
      method: string;
      urlPath: string;
      rawQuery?: string;
      cookie?: string;
      body?: unknown;
    }) => {
      const headers: Record<string, string> = {
        host: 'edumanage.netlify.app',
        'x-forwarded-proto': 'https',
        'x-nf-client-connection-ip': '198.51.100.10',
      };
      if (opts.cookie) headers.cookie = opts.cookie;
      if (opts.body !== undefined) headers['content-type'] = 'application/json';

      const res = await netlifyApiHandler(
        {
          rawUrl: `https://edumanage.netlify.app${opts.urlPath}${opts.rawQuery ? `?${opts.rawQuery}` : ''}`,
          rawQuery: opts.rawQuery || '',
          path: opts.urlPath,
          httpMethod: opts.method,
          headers,
          multiValueHeaders: {},
          queryStringParameters: null,
          multiValueQueryStringParameters: null,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : null,
          isBase64Encoded: false,
        } as any,
        {} as any
      );
      assert.ok(res);
      return res;
    };

    // 4. Health check via Netlify Functions reports Turso persistent mode
    const healthRes = await callNetlify({ method: 'GET', urlPath: '/.netlify/functions/api/health' });
    assert.equal(healthRes.statusCode, 200);
    const healthJson = JSON.parse(healthRes.body || '{}');
    assert.equal(healthJson.databaseMode, 'turso');
    assert.equal(healthJson.persistent, true);

    // 5. Login sets HttpOnly + Secure cookie; authenticated filtered GET with rawQuery works
    const loginRes = await callNetlify({
      method: 'POST',
      urlPath: '/api/auth/teacher/login',
      body: { teacherName: 'Dr. Rajesh Sharma', teacherId: 'TCH-1001', password: 'teacher123' },
    });
    assert.equal(loginRes.statusCode, 200);
    const setCookies =
      loginRes.multiValueHeaders?.['set-cookie'] ||
      (loginRes.headers?.['set-cookie'] ? [String(loginRes.headers['set-cookie'])] : []);
    assert.ok(setCookies.length >= 1, 'Expected Set-Cookie header from login');
    assert.match(String(setCookies[0]), /HttpOnly/i);
    assert.match(String(setCookies[0]), /Secure/i);
    const cookieHeader = String(setCookies[0]).split(';')[0];

    const studentsRes = await callNetlify({
      method: 'GET',
      urlPath: '/.netlify/functions/api/teacher/students',
      rawQuery: 'search=Aarav',
      cookie: cookieHeader,
    });
    assert.equal(studentsRes.statusCode, 200);
    const studentsJson = JSON.parse(studentsRes.body || '{}');
    assert.equal(studentsJson.students.length, 1);
    assert.equal(studentsJson.students[0].full_name, 'Aarav Patel');
    const aaravId = studentsJson.students[0].id;

    // 6. Binary PDF & Excel responses via serverless-http are base64-encoded with valid file signatures
    const pdfRes = await callNetlify({
      method: 'GET',
      urlPath: `/.netlify/functions/api/teacher/report-cards/${aaravId}/pdf`,
      cookie: cookieHeader,
    });
    assert.equal(pdfRes.statusCode, 200);
    assert.equal(pdfRes.isBase64Encoded, true);
    const pdfBuf = Buffer.from(pdfRes.body || '', 'base64');
    assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');

    const xlsxRes = await callNetlify({
      method: 'GET',
      urlPath: '/.netlify/functions/api/teacher/analytics/export/excel',
      cookie: cookieHeader,
    });
    assert.equal(xlsxRes.statusCode, 200);
    assert.equal(xlsxRes.isBase64Encoded, true);
    const xlsxBuf = Buffer.from(xlsxRes.body || '', 'base64');
    assert.equal(xlsxBuf.subarray(0, 2).toString('utf8'), 'PK');

    // 7. SQLite snapshot rejected cleanly in Turso mode; JSON export + restore recalculates rankings
    const snapRes = await callNetlify({
      method: 'POST',
      urlPath: '/.netlify/functions/api/teacher/backups/snapshot',
      cookie: cookieHeader,
      body: {},
    });
    assert.equal(snapRes.statusCode, 400);

    const exportRes = await callNetlify({
      method: 'GET',
      urlPath: '/.netlify/functions/api/teacher/backups/export-json',
      cookie: cookieHeader,
    });
    assert.equal(exportRes.statusCode, 200);
    const exportedBackup = JSON.parse(exportRes.body || '{}');
    assert.ok(exportedBackup.tests.length >= 3);

    const restoreRes = await callNetlify({
      method: 'POST',
      urlPath: '/.netlify/functions/api/teacher/backups/restore-json',
      cookie: cookieHeader,
      body: exportedBackup,
    });
    assert.equal(restoreRes.statusCode, 200);

    const rankingsAfterRestore = await callNetlify({
      method: 'GET',
      urlPath: '/.netlify/functions/api/teacher/rankings',
      cookie: cookieHeader,
    });
    assert.equal(rankingsAfterRestore.statusCode, 200);
    const rankingsJson = JSON.parse(rankingsAfterRestore.body || '{}');
    assert.ok(rankingsJson.examSnapshot.length > 0, 'Ranking snapshots must be regenerated on JSON restore');

    // 8. Logout clears cookie with matching Secure attribute
    const logoutRes = await callNetlify({
      method: 'POST',
      urlPath: '/api/auth/logout',
      cookie: cookieHeader,
    });
    assert.equal(logoutRes.statusCode, 200);
    const logoutCookies =
      logoutRes.multiValueHeaders?.['set-cookie'] ||
      logoutRes.multiValueHeaders?.['Set-Cookie'] ||
      (logoutRes.headers?.['set-cookie']
        ? [String(logoutRes.headers['set-cookie'])]
        : logoutRes.headers?.['Set-Cookie']
        ? [String(logoutRes.headers['Set-Cookie'])]
        : []);
    const logoutCookieStr = String(logoutCookies[0] || '');
    assert.match(logoutCookieStr, /edumanage_session=/i);
    assert.match(logoutCookieStr, /Expires=Thu, 01 Jan 1970/i);
    assert.match(logoutCookieStr, /Secure/i);

    // 9. Scheduled WhatsApp Cron Function runs cleanly against Turso DB
    const cronRes = await whatsappCronHandler({} as any, {} as any);
    assert.equal((cronRes as any)?.statusCode, 200);

    // 10. Existing legacy table missing newer columns still migrates cleanly via ensureColumn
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
    closeDb();
    await libsqlServer.close();
    process.env.NODE_ENV = prevNodeEnv;
    if (prevTursoUrl !== undefined) process.env.TURSO_DATABASE_URL = prevTursoUrl;
    else delete process.env.TURSO_DATABASE_URL;
    if (prevTursoToken !== undefined) process.env.TURSO_AUTH_TOKEN = prevTursoToken;
    else delete process.env.TURSO_AUTH_TOKEN;
    if (prevNetlify !== undefined) process.env.NETLIFY = prevNetlify;
    else delete process.env.NETLIFY;
    if (prevSeed !== undefined) process.env.SEED_DEMO_DATA = prevSeed;
    else delete process.env.SEED_DEMO_DATA;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
