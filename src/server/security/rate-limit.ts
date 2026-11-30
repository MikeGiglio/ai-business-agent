/**
 * Rate limiting a finestra fissa su PostgreSQL: nessun servizio esterno in più.
 * L'INSERT … ON CONFLICT DO UPDATE è atomico: anche con richieste simultanee il conteggio è corretto.
 */
import { sql } from 'drizzle-orm';
import type { DbOrTx } from '@/server/db/connection';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  retryAfterSeconds: number;
}

export async function hitRateLimit(
  db: DbOrTx,
  key: string,
  windowSeconds: number,
  limit: number,
): Promise<RateLimitResult> {
  const { rows } = await db.execute<{ count: number; window_start: Date }>(sql`
    INSERT INTO rate_limit_counters (key, window_start, count)
    VALUES (${key}, to_timestamp(floor(extract(epoch FROM now()) / ${windowSeconds}) * ${windowSeconds}), 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_counters.count + 1
    RETURNING count, window_start`);
  const row = rows[0]!;
  const windowEnd = new Date(row.window_start).getTime() + windowSeconds * 1000;
  return {
    allowed: row.count <= limit,
    count: row.count,
    limit,
    retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000)),
  };
}

/** Pulizia dei contatori vecchi (cron). */
export async function purgeRateLimits(db: DbOrTx, olderThanHours = 48) {
  await db.execute(
    sql`DELETE FROM rate_limit_counters WHERE window_start < now() - make_interval(hours => ${olderThanHours})`,
  );
}
