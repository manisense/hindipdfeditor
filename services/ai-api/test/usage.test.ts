/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import type { Env } from "../src/env";
import { D1QuotaStore, MemoryQuotaStore, type QuotaStore } from "../src/quota";
import { networkKey, translationUnits, usageLimits } from "../src/usage";

const MIGRATIONS = new URL("../migrations/", import.meta.url);

/** The parts of D1 that `D1QuotaStore` uses, over a real SQLite database with every migration. */
function sqliteD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort())
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  const prepare = (sql: string, values: (string | number)[] = []) => ({
    bind: (...next: (string | number)[]) => prepare(sql, next),
    first: async () => db.prepare(sql).get(...values) ?? null,
    runNow: () => db.prepare(sql).run(...values),
  });
  return {
    prepare,
    // D1 runs a batch as one transaction: one failure undoes all of it.
    batch: async (statements: ReturnType<typeof prepare>[]) => {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.runNow());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

const DAY = "2026-12-28";
const env = {
  SESSION_SIGNING_SECRET: "0123456789abcdef0123456789abcdef",
  AI_DAILY_UNITS_GLOBAL: "5000",
} as Env;
const from = (ip: string) =>
  new Request("https://api.hindipdfeditor.com/v1/translate", {
    headers: { "CF-Connecting-IP": ip },
  });

describe.each<[string, () => QuotaStore]>([
  ["memory", () => new MemoryQuotaStore()],
  ["d1", () => new D1QuotaStore(sqliteD1())],
])("daily usage cap (%s)", (_name, create) => {
  it("allows usage up to the cap and refuses more", async () => {
    const store = create();
    const limits = [{ scope: "actor:a", maxUnits: 100 }];
    await store.charge(limits, DAY, 60);
    await store.charge(limits, DAY, 40);
    await expect(store.charge(limits, DAY, 1)).rejects.toMatchObject({
      code: "QUOTA_EXHAUSTED",
    });
    await expect(
      store.charge(limits, "2026-12-29", 1),
    ).resolves.toBeUndefined();
  });

  it("refuses a first call over the cap", async () => {
    await expect(
      create().charge([{ scope: "actor:a", maxUnits: 100 }], DAY, 101),
    ).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
  });

  it("reports the shared cap as an outage, not the user's limit", async () => {
    await expect(
      create().charge([{ scope: "global", maxUnits: 1 }], DAY, 2),
    ).rejects.toMatchObject({ code: "FEATURE_DISABLED", retryable: false });
  });
});

describe("usage limits", () => {
  it("gives invented client ids on one network the same network scope", async () => {
    const [, first, all] = await usageLimits(
      from("203.0.113.7"),
      env,
      "actor-1",
      DAY,
    );
    const [, second] = await usageLimits(
      from("203.0.113.7"),
      env,
      "actor-2",
      DAY,
    );
    expect(second!.scope).toBe(first!.scope);
    expect(first!.scope).not.toContain("203.0.113.7");
    expect(all).toEqual({ scope: "global", maxUnits: 5000 });
  });

  it("treats an IPv6 /64 as one network", () => {
    expect(networkKey("2401:4900:1c2a:5::1")).toBe(
      networkKey("2401:4900:1c2a:5:ffff:1:2:3"),
    );
    expect(networkKey("2401:4900:1c2a:5::1")).not.toBe(
      networkKey("2401:4900:1c2a:6::1"),
    );
  });

  it("counts context as well as text", () => {
    expect(
      translationUnits([
        {
          id: "1",
          page: 0,
          text: "abc",
          contextBefore: "de",
          contextAfter: "f",
        },
      ]),
    ).toBe(6);
  });
});

it("a refused request uses none of the daily pages or documents", async () => {
  const store = new D1QuotaStore(sqliteD1());
  const pages = (count: number) =>
    Array.from({ length: count }, (_, index) => index);
  await store.reserve("a", DAY, "job-1", pages(48));
  await expect(
    store.reserve("a", DAY, "job-2", pages(4)),
  ).rejects.toMatchObject({
    code: "QUOTA_EXHAUSTED",
  });
  await expect(store.reserve("a", DAY, "job-1", [0])).resolves.toEqual({
    documents: 1,
    pages: 48,
  });
});
