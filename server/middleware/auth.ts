import type { Request, Response, NextFunction } from 'express';
import { verifySessionToken, type SessionPayload } from '../utils/security.ts';

declare global {
  namespace Express {
    interface Request {
      user?: SessionPayload;
    }
  }
}

export const COOKIE_NAME = 'edumanage_session';

export function extractToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return req.cookies?.[COOKIE_NAME];
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  req.user = payload;
  next();
}

export function requireTeacher(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'teacher') {
      res.status(403).json({ error: 'Access denied. Teacher authorization required.' });
      return;
    }
    next();
  });
}

export function requireStudent(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'student') {
      res.status(403).json({ error: 'Access denied. Student authorization required.' });
      return;
    }
    next();
  });
}
