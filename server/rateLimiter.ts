export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSec: number;
  remainingInWindow: number;
  reason?: 'minute_burst' | 'daily_quota';
}

export interface RateLimiterConfig {
  maxPerMinute: number;
  maxPerDay: number;
}

/**
 * In-memory sliding-window rate limiter protecting server-side AI endpoints
 * against runaway costs and abuse (per authenticated user and per client IP).
 */
export class SlidingWindowRateLimiter {
  private readonly minuteHits = new Map<string, number[]>();
  private readonly dayHits = new Map<string, number[]>();
  private readonly maxPerMinute: number;
  private readonly maxPerDay: number;

  constructor(config: RateLimiterConfig) {
    this.maxPerMinute = config.maxPerMinute;
    this.maxPerDay = config.maxPerDay;
  }

  consume(key: string, nowMs = Date.now()): RateLimitDecision {
    const minuteWindowMs = 60_000;
    const dayWindowMs = 86_400_000;

    const recentMin = (this.minuteHits.get(key) ?? []).filter((ts) => nowMs - ts < minuteWindowMs);
    const recentDay = (this.dayHits.get(key) ?? []).filter((ts) => nowMs - ts < dayWindowMs);

    if (recentMin.length >= this.maxPerMinute) {
      const oldest = recentMin[0];
      const retryAfterSec = Math.max(1, Math.ceil((minuteWindowMs - (nowMs - oldest)) / 1000));
      this.minuteHits.set(key, recentMin);
      this.dayHits.set(key, recentDay);
      return {
        allowed: false,
        retryAfterSec,
        remainingInWindow: 0,
        reason: 'minute_burst',
      };
    }

    if (recentDay.length >= this.maxPerDay) {
      const oldest = recentDay[0];
      const retryAfterSec = Math.max(60, Math.ceil((dayWindowMs - (nowMs - oldest)) / 1000));
      this.minuteHits.set(key, recentMin);
      this.dayHits.set(key, recentDay);
      return {
        allowed: false,
        retryAfterSec,
        remainingInWindow: 0,
        reason: 'daily_quota',
      };
    }

    recentMin.push(nowMs);
    recentDay.push(nowMs);
    this.minuteHits.set(key, recentMin);
    this.dayHits.set(key, recentDay);

    // Opportunistic memory cleanup when map grows
    if (this.dayHits.size > 2000) {
      this.prune(nowMs);
    }

    return {
      allowed: true,
      retryAfterSec: 0,
      remainingInWindow: Math.max(0, this.maxPerDay - recentDay.length),
    };
  }

  private prune(nowMs: number) {
    for (const [k, timestamps] of this.minuteHits.entries()) {
      const kept = timestamps.filter((ts) => nowMs - ts < 60_000);
      if (kept.length === 0) this.minuteHits.delete(k);
      else this.minuteHits.set(k, kept);
    }
    for (const [k, timestamps] of this.dayHits.entries()) {
      const kept = timestamps.filter((ts) => nowMs - ts < 86_400_000);
      if (kept.length === 0) this.dayHits.delete(k);
      else this.dayHits.set(k, kept);
    }
  }
}
