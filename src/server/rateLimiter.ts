import type { NextFunction, Request, Response } from 'express';

interface BucketRecord {
  timestamps: number[];
}

export interface RateLimitOptions {
  name: string;
  limit: number;
  windowMs: number;
  maxEntries?: number;
}

export function getClientKey(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * In-memory sliding-window rate limiter middleware for Express routes.
 * Emits standard X-RateLimit-* and Retry-After headers and bounds memory growth.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const store = new Map<string, BucketRecord>();
  const maxEntries = options.maxEntries ?? 5000;
  let lastCleanup = Date.now();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - options.windowMs;

    if (now - lastCleanup > options.windowMs || store.size > maxEntries) {
      for (const [k, rec] of store.entries()) {
        const fresh = rec.timestamps.filter((t) => t > cutoff);
        if (fresh.length === 0) store.delete(k);
        else rec.timestamps = fresh;
      }
      lastCleanup = now;
    }

    const key = `${options.name}:${getClientKey(req)}`;
    const record = store.get(key) ?? { timestamps: [] };
    record.timestamps = record.timestamps.filter((t) => t > cutoff);

    if (record.timestamps.length >= options.limit) {
      const oldest = record.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.limit));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('X-RateLimit-Reset', String(retryAfterSec));
      res.status(429).json({
        error: `Příliš mnoho požadavků (${options.name}). Zkuste to znovu za ${retryAfterSec} s.`,
      });
      return;
    }

    record.timestamps.push(now);
    store.set(key, record);
    const remaining = Math.max(0, options.limit - record.timestamps.length);
    const resetSec = Math.max(1, Math.ceil((record.timestamps[0] + options.windowMs - now) / 1000));
    res.setHeader('X-RateLimit-Limit', String(options.limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetSec));
    next();
  };
}
