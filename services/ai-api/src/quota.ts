import { AI_LIMITS } from "@hindipdfeditor/translation-contract";

import { ApiError } from "./errors";

export type QuotaSnapshot = { documents: number; pages: number };

export type UsageLimit = { scope: string; maxUnits: number };

function usageError(scope: string): ApiError {
  return scope === "global"
    ? new ApiError(
        "FEATURE_DISABLED",
        "AI features have reached today's limit. Try again tomorrow.",
        503,
      )
    : new ApiError(
        "QUOTA_EXHAUSTED",
        "The free daily AI limit has been reached.",
        429,
      );
}

export interface QuotaStore {
  reserve(
    actorId: string,
    usageDay: string,
    jobId: string,
    pages: number[],
  ): Promise<QuotaSnapshot>;
  /** Adds `units` to each scope's daily total, refusing the call when one would pass its cap. */
  charge(limits: UsageLimit[], usageDay: string, units: number): Promise<void>;
}

function asQuotaError(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/quota_(documents|pages)_exhausted/u.test(message)) {
    throw new ApiError(
      "QUOTA_EXHAUSTED",
      "The free daily AI limit has been reached.",
      429,
    );
  }
  throw error;
}

export class D1QuotaStore implements QuotaStore {
  constructor(private readonly db: D1Database) {}

  async reserve(
    actorId: string,
    usageDay: string,
    jobId: string,
    pages: number[],
  ): Promise<QuotaSnapshot> {
    await this.db
      .batch([
        this.db
          .prepare(
            "INSERT OR IGNORE INTO quota_jobs (actor_id, usage_day, job_id) VALUES (?, ?, ?)",
          )
          .bind(actorId, usageDay, jobId),
        ...[...new Set(pages)].map((page) =>
          this.db
            .prepare(
              "INSERT OR IGNORE INTO quota_pages (actor_id, usage_day, job_id, page_number) VALUES (?, ?, ?, ?)",
            )
            .bind(actorId, usageDay, jobId, page),
        ),
      ])
      .catch(asQuotaError);

    const documentCount = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM quota_jobs WHERE actor_id = ? AND usage_day = ?",
      )
      .bind(actorId, usageDay)
      .first<{ count: number }>();
    const pageCount = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM quota_pages WHERE actor_id = ? AND usage_day = ?",
      )
      .bind(actorId, usageDay)
      .first<{ count: number }>();
    return {
      documents: Number(documentCount?.count ?? 0),
      pages: Number(pageCount?.count ?? 0),
    };
  }

  async charge(
    limits: UsageLimit[],
    usageDay: string,
    units: number,
  ): Promise<void> {
    for (const { scope, maxUnits } of limits) {
      // One statement, so parallel calls cannot pass the cap together. No row back means refused.
      const row = await this.db
        .prepare(
          "INSERT INTO quota_usage (scope, usage_day, units) SELECT ?1, ?2, ?3 WHERE ?3 <= ?4 " +
            "ON CONFLICT (scope, usage_day) DO UPDATE SET units = units + excluded.units " +
            "WHERE units + excluded.units <= ?4 RETURNING units",
        )
        .bind(scope, usageDay, units, maxUnits)
        .first();
      if (!row) throw usageError(scope);
    }
  }
}

export async function deleteExpiredQuotaRows(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(
      "DELETE FROM quota_pages WHERE usage_day < date('now', '-8 days')",
    ),
    db.prepare(
      "DELETE FROM quota_jobs WHERE usage_day < date('now', '-8 days')",
    ),
    db.prepare(
      "DELETE FROM quota_usage WHERE usage_day < date('now', '-8 days')",
    ),
  ]);
}

export class MemoryQuotaStore implements QuotaStore {
  private readonly usage = new Map<string, number>();

  async charge(
    limits: UsageLimit[],
    usageDay: string,
    units: number,
  ): Promise<void> {
    for (const { scope, maxUnits } of limits) {
      const key = `${usageDay}:${scope}`;
      const total = (this.usage.get(key) ?? 0) + units;
      if (total > maxUnits) throw usageError(scope);
      this.usage.set(key, total);
    }
  }

  private readonly jobs = new Set<string>();
  private readonly pages = new Set<string>();

  async reserve(
    actorId: string,
    usageDay: string,
    jobId: string,
    pages: number[],
  ): Promise<QuotaSnapshot> {
    const prefix = `${actorId}:${usageDay}:`;
    const jobKey = `${prefix}${jobId}`;
    const nextJobs = new Set(this.jobs).add(jobKey);
    const nextPages = new Set(this.pages);
    for (const page of pages) nextPages.add(`${jobKey}:${page}`);
    const documents = [...nextJobs].filter((key) =>
      key.startsWith(prefix),
    ).length;
    const pageCount = [...nextPages].filter((key) =>
      key.startsWith(prefix),
    ).length;
    if (
      documents > AI_LIMITS.anonymousDocumentsPerDay ||
      pageCount > AI_LIMITS.anonymousPagesPerDay
    ) {
      throw new ApiError(
        "QUOTA_EXHAUSTED",
        "The free daily AI limit has been reached.",
        429,
      );
    }
    this.jobs.add(jobKey);
    for (const page of pages) this.pages.add(`${jobKey}:${page}`);
    return { documents, pages: pageCount };
  }
}
