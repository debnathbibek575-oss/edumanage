import type { Handler, HandlerContext, HandlerEvent, HandlerResponse } from '@netlify/functions';
import serverless from 'serverless-http';
import { createApp } from '../../server/index.ts';

const app = createApp();

const baseHandler = serverless(app, {
  binary: [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream',
  ],
});

export function normalizeNetlifyEvent(event: HandlerEvent): HandlerEvent {
  const rawPath = event.path || '/';
  let normalizedPath = rawPath;

  if (normalizedPath.startsWith('/.netlify/functions/api')) {
    const suffix = normalizedPath.slice('/.netlify/functions/api'.length);
    normalizedPath = suffix.startsWith('/api') ? suffix : `/api${suffix || '/'}`;
  } else if (!normalizedPath.startsWith('/api')) {
    normalizedPath = normalizedPath === '/' ? '/api' : `/api${normalizedPath.startsWith('/') ? '' : '/'}${normalizedPath}`;
  }

  let queryStringParameters = event.queryStringParameters ?? null;
  let multiValueQueryStringParameters = event.multiValueQueryStringParameters ?? null;

  if (event.rawQuery && !queryStringParameters && !multiValueQueryStringParameters) {
    const sp = new URLSearchParams(event.rawQuery);
    const single: Record<string, string> = {};
    const multi: Record<string, string[]> = {};
    for (const [k, v] of sp.entries()) {
      single[k] = v;
      multi[k] = multi[k] || [];
      multi[k].push(v);
    }
    queryStringParameters = single;
    multiValueQueryStringParameters = multi;
  }

  const headers = event.headers || {};
  const existingCtx = (event as unknown as { requestContext?: Record<string, any> }).requestContext || {};
  const forwardedIp =
    existingCtx.identity?.sourceIp ||
    headers['x-nf-client-connection-ip'] ||
    headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    '127.0.0.1';

  return {
    ...event,
    path: normalizedPath,
    headers,
    queryStringParameters,
    multiValueQueryStringParameters,
    requestContext: {
      ...existingCtx,
      requestId: existingCtx.requestId || headers['x-nf-request-id'] || 'netlify-req',
      identity: {
        ...existingCtx.identity,
        sourceIp: forwardedIp,
      },
    },
  } as HandlerEvent;
}

export const handler: Handler = async (event: HandlerEvent, context: HandlerContext): Promise<HandlerResponse> => {
  const normalizedEvent = normalizeNetlifyEvent(event);
  return (await baseHandler(normalizedEvent, context)) as HandlerResponse;
};
