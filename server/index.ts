import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { closeDb, getDb, getDbPath } from './db/database.ts';
import authRoutes from './routes/auth.ts';
import teacherRoutes from './routes/teacher.ts';
import teacherExtrasRoutes from './routes/teacherExtras.ts';
import studentRoutes from './routes/student.ts';
import { runAutomaticWhatsAppCheck } from './services/whatsapp.ts';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  // Lightweight structured request logging (excludes health check noise if desired, never logs secrets)
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      if (process.env.NODE_ENV === 'production' && req.path !== '/api/health') {
        const ms = Date.now() - start;
        console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
      }
    });
    next();
  });

  // Initialize SQLite schema (and dev-only seed if empty)
  getDb();

  app.get('/api/health', (_req, res) => {
    try {
      const db = getDb();
      db.prepare('SELECT 1 as ok').get();
      res.json({
        status: 'ok',
        service: 'EduManage Coaching Platform',
        environment: process.env.NODE_ENV || 'development',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[Health Check Failed]', err);
      res.status(503).json({ status: 'error', database: 'unavailable' });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/teacher', teacherRoutes);
  app.use('/api/teacher', teacherExtrasRoutes);
  app.use('/api/student', studentRoutes);

  // Unknown API routes return clean JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve built React frontend in production
  const distDir = path.join(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0 }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else if (process.env.NODE_ENV === 'production') {
    console.warn('[Startup Warning] dist/ directory not found. Run "npm run build" before starting in production.');
  }

  // Centralized Express error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Unhandled Server Error]', err);
    if (res.headersSent) return;
    const message =
      process.env.NODE_ENV === 'production'
        ? 'Internal server error'
        : err instanceof Error
        ? err.message
        : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return app;
}

const isMainModule =
  process.argv[1] &&
  (path.resolve(process.argv[1]) === path.resolve(import.meta.filename || '') ||
    process.argv[1].endsWith('server/index.ts') ||
    process.argv[1].endsWith('server\\index.ts'));

if (isMainModule) {
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST || '0.0.0.0';
  const app = createApp();

  const server = app.listen(PORT, HOST, () => {
    console.log(
      `EduManage server listening on http://${HOST}:${PORT} (env=${process.env.NODE_ENV || 'development'}, db=${getDbPath()})`
    );
  });

  // Automatic WhatsApp overdue fee check scheduler (every 60 minutes)
  const runAllTeachersWhatsAppCheck = async () => {
    try {
      const db = getDb();
      const teachers = db
        .prepare(
          `SELECT t.id
           FROM teachers t
           LEFT JOIN whatsapp_settings ws ON ws.teacher_id = t.id
           WHERE COALESCE(ws.enabled, 1) = 1 AND COALESCE(ws.auto_check_enabled, 1) = 1`
        )
        .all() as Array<{ id: number }>;

      for (const t of teachers) {
        await runAutomaticWhatsAppCheck(t.id);
      }
    } catch (err) {
      console.error('Scheduled WhatsApp check error:', err);
    }
  };

  const waInterval = setInterval(runAllTeachersWhatsAppCheck, 1000 * 60 * 60);

  // Graceful shutdown for Render restarts & zero-downtime deploys
  const shutdown = (signal: string) => {
    console.log(`Received ${signal}. Closing HTTP server and SQLite connection cleanly...`);
    clearInterval(waInterval);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => {
      closeDb();
      process.exit(1);
    }, 8000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
