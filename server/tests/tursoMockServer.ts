import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

interface HranaValue {
  type: 'null' | 'integer' | 'float' | 'text' | 'blob';
  value?: string | number;
  base64?: string;
}

function decodeValue(v: HranaValue): string | number | bigint | Uint8Array | null {
  if (!v || v.type === 'null') return null;
  if (v.type === 'integer') return Number(v.value);
  if (v.type === 'float') return Number(v.value);
  if (v.type === 'text') return String(v.value ?? '');
  if (v.type === 'blob') return Uint8Array.from(Buffer.from(v.base64 || '', 'base64'));
  return null;
}

function encodeValue(v: unknown): HranaValue {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'bigint') return { type: 'integer', value: v.toString() };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  }
  if (typeof v === 'string') return { type: 'text', value: v };
  if (v instanceof Uint8Array) return { type: 'blob', base64: Buffer.from(v).toString('base64') };
  return { type: 'text', value: String(v) };
}

function executeStmt(db: DatabaseSync, sqlCache: Map<number, string>, stmtObj: any) {
  const sql = stmtObj.sql ?? sqlCache.get(stmtObj.sql_id);
  if (!sql) {
    throw new Error(`Missing SQL text for statement (sql_id=${stmtObj.sql_id})`);
  }
  const args = Array.isArray(stmtObj.args) ? stmtObj.args.map(decodeValue) : [];
  const prepared = db.prepare(sql);
  const colsMeta = typeof prepared.columns === 'function' ? prepared.columns() : [];

  const upper = sql.trim().toUpperCase();
  const isQuery =
    colsMeta.length > 0 ||
    upper.startsWith('SELECT') ||
    upper.startsWith('WITH') ||
    upper.startsWith('PRAGMA') ||
    upper.startsWith('EXPLAIN');

  if (isQuery) {
    const rawRows = prepared.all(...args) as Array<Record<string, unknown>>;
    const colNames =
      colsMeta.length > 0
        ? colsMeta.map((c: { name: string }) => c.name)
        : rawRows[0]
        ? Object.keys(rawRows[0])
        : [];
    return {
      cols: colNames.map((name: string) => ({ name, decltype: null })),
      rows: rawRows.map((row) => colNames.map((name: string) => encodeValue(row[name]))),
      affected_row_count: 0,
    };
  }

  const info = prepared.run(...args);
  return {
    cols: [],
    rows: [],
    affected_row_count: Number(info.changes ?? 0),
    last_insert_rowid: String(info.lastInsertRowid ?? 0),
  };
}

function evaluateCond(cond: any, stepResults: Array<any>, stepErrors: Array<any>): boolean {
  if (!cond) return true;
  if (cond.type === 'ok') return stepResults[cond.step] !== null && stepResults[cond.step] !== undefined;
  if (cond.type === 'error') return stepErrors[cond.step] !== null && stepErrors[cond.step] !== undefined;
  if (cond.type === 'not') return !evaluateCond(cond.cond, stepResults, stepErrors);
  if (cond.type === 'and') return (cond.conds || []).every((c: any) => evaluateCond(c, stepResults, stepErrors));
  if (cond.type === 'or') return (cond.conds || []).some((c: any) => evaluateCond(c, stepResults, stepErrors));
  return true;
}

export async function startLocalLibsqlHttpServer(dbFilePath: string, expectedAuthToken: string) {
  const rawDb = new DatabaseSync(dbFilePath);
  rawDb.exec('PRAGMA foreign_keys = ON;');

  const sqlCaches = new Map<string, Map<number, string>>();
  let requestCount = 0;

  const server = http.createServer((req, res) => {
    requestCount++;
    const auth = req.headers.authorization;
    if (expectedAuthToken && auth !== `Bearer ${expectedAuthToken}`) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Unauthorized Turso token' }));
      return;
    }

    if (req.method === 'GET' && (req.url === '/v2' || req.url === '/v3')) {
      res.statusCode = req.url === '/v2' ? 200 : 404;
      res.end('');
      return;
    }

    if (req.method !== 'POST' || req.url !== '/v2/pipeline') {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }

    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        const body = JSON.parse(raw || '{}');
        const baton = body.baton || crypto.randomUUID();
        if (!sqlCaches.has(baton)) sqlCaches.set(baton, new Map());
        const sqlCache = sqlCaches.get(baton)!;

        const results: Array<any> = [];
        let closed = false;

        for (const item of body.requests || []) {
          try {
            if (item.type === 'close') {
              closed = true;
              sqlCaches.delete(baton);
              results.push({ type: 'ok', response: { type: 'close' } });
            } else if (item.type === 'store_sql') {
              sqlCache.set(item.sql_id, item.sql);
              results.push({ type: 'ok', response: { type: 'store_sql' } });
            } else if (item.type === 'close_sql') {
              sqlCache.delete(item.sql_id);
              results.push({ type: 'ok', response: { type: 'close_sql' } });
            } else if (item.type === 'sequence') {
              const sqlText = item.sql ?? sqlCache.get(item.sql_id);
              if (sqlText) rawDb.exec(sqlText);
              results.push({ type: 'ok', response: { type: 'sequence' } });
            } else if (item.type === 'execute') {
              const result = executeStmt(rawDb, sqlCache, item.stmt);
              results.push({ type: 'ok', response: { type: 'execute', result } });
            } else if (item.type === 'batch') {
              const steps = item.batch?.steps || [];
              const stepResults: Array<any> = new Array(steps.length).fill(null);
              const stepErrors: Array<any> = new Array(steps.length).fill(null);

              for (let i = 0; i < steps.length; i++) {
                const step = steps[i];
                if (!evaluateCond(step.condition, stepResults, stepErrors)) {
                  continue;
                }
                try {
                  stepResults[i] = executeStmt(rawDb, sqlCache, step.stmt);
                } catch (err) {
                  stepErrors[i] = {
                    message: err instanceof Error ? err.message : String(err),
                    code: 'SQLITE_ERROR',
                  };
                }
              }

              results.push({
                type: 'ok',
                response: {
                  type: 'batch',
                  result: { step_results: stepResults, step_errors: stepErrors },
                },
              });
            } else {
              results.push({
                type: 'error',
                error: { message: `Unsupported request type: ${item.type}`, code: 'UNSUPPORTED' },
              });
            }
          } catch (err) {
            results.push({
              type: 'error',
              error: { message: err instanceof Error ? err.message : String(err), code: 'SQLITE_ERROR' },
            });
          }
        }

        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ baton: closed ? null : baton, base_url: null, results }));
      } catch (err) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Bad pipeline request' }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const url = `http://127.0.0.1:${addr.port}`;

  return {
    url,
    rawDb,
    getRequestCount: () => requestCount,
    async close() {
      rawDb.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
