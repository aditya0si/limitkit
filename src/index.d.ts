export interface Decision {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export interface Limiter {
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export interface LimiterOptions {
  limit: number;
  windowMs: number;
  now?: () => number;
}

export class TokenBucket implements Limiter {
  constructor(options: LimiterOptions);
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export class SlidingWindow implements Limiter {
  constructor(options: LimiterOptions);
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export class FixedWindow implements Limiter {
  constructor(options: LimiterOptions);
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export interface RateLimitRequest {
  ip: string;
}

export interface RateLimitResponse {
  status(code: number): RateLimitResponse;
  json(body: {
    error: "rate_limit_exceeded";
    remaining: number;
    resetAt: number;
  }): unknown;
}

export type Next = (error?: Error) => void;
export type Middleware = (
  req: RateLimitRequest,
  res: RateLimitResponse,
  next: Next,
) => Promise<void>;

export function createRateLimitMiddleware(limiter: Limiter): Middleware;
