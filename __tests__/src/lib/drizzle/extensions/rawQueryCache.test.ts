// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/mysql-proxy";
import { sql } from "drizzle-orm";
import { forgeDriver, patchDbWithSelectAliased } from "../../../../../src";
import { localCacheApplicationContext } from "../../../../../src/utils/cacheContextUtils";

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock("@forge/sql", () => ({
  sql: {
    prepare: vi.fn(() => ({ bindParams: vi.fn(), execute })),
  },
}));

describe("executeQuery local cache covers only read-only queries", () => {
  const db = patchDbWithSelectAliased(drizzle(forgeDriver), {});

  beforeEach(() => {
    execute.mockReset();
    execute.mockResolvedValue({ rows: [], metadata: { dbExecutionTime: 1, responseSize: 1 } });
  });

  const inLocalContext = <T>(action: () => Promise<T>) =>
    localCacheApplicationContext.run({ cache: {} }, action);

  it("runs a repeated SELECT once", async () => {
    await inLocalContext(async () => {
      await db.executeQuery(sql`SELECT * FROM counters WHERE id = ${1}`);
      await db.executeQuery(sql`SELECT * FROM counters WHERE id = ${1}`);
    });

    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("runs a repeated UPDATE every time", async () => {
    await inLocalContext(async () => {
      await db.executeQuery(sql`UPDATE counters SET n = n + 1 WHERE id = ${1}`);
      await db.executeQuery(sql`UPDATE counters SET n = n + 1 WHERE id = ${1}`);
    });

    expect(execute).toHaveBeenCalledTimes(2);
  });

  it.each([
    "INSERT INTO counters (id) VALUES (1)",
    "DELETE FROM counters WHERE id = 1",
    "REPLACE INTO counters (id) VALUES (1)",
  ])("runs a repeated string statement every time: %s", async (statement) => {
    await inLocalContext(async () => {
      await db.executeQuery(statement);
      await db.executeQuery(statement);
    });

    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("a write clears the local cache, so the next read sees fresh data", async () => {
    execute
      .mockResolvedValueOnce({
        rows: [{ n: 1 }],
        metadata: { dbExecutionTime: 1, responseSize: 1 },
      })
      .mockResolvedValueOnce({ rows: [], metadata: { dbExecutionTime: 1, responseSize: 1 } })
      .mockResolvedValueOnce({
        rows: [{ n: 2 }],
        metadata: { dbExecutionTime: 1, responseSize: 1 },
      });

    await inLocalContext(async () => {
      await db.executeQuery("SELECT n FROM counters WHERE id = 1");
      await db.executeQuery("SELECT n FROM counters WHERE id = 1"); // cached, no DB call
      await db.executeQuery("UPDATE counters SET n = n + 1 WHERE id = 1");
      await db.executeQuery("SELECT n FROM counters WHERE id = 1"); // must hit the DB again
    });

    // SELECT (DB), SELECT (cache), UPDATE (DB), SELECT (DB after the cache was cleared)
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("clears the local cache even when the write fails", async () => {
    execute
      .mockResolvedValueOnce({
        rows: [{ n: 1 }],
        metadata: { dbExecutionTime: 1, responseSize: 1 },
      })
      .mockRejectedValueOnce(new Error("write timed out"))
      .mockResolvedValueOnce({
        rows: [{ n: 2 }],
        metadata: { dbExecutionTime: 1, responseSize: 1 },
      });

    await inLocalContext(async () => {
      await db.executeQuery("SELECT n FROM counters");
      await expect(db.executeQuery("UPDATE counters SET n = n + 1")).rejects.toThrow(
        "Failed query: UPDATE counters SET n = n + 1",
      );
      await db.executeQuery("SELECT n FROM counters");
    });

    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("clears the local cache after DDL", async () => {
    await inLocalContext(async () => {
      await db.executeQuery("SELECT * FROM t");
      await db.executeQuery("ALTER TABLE t ADD COLUMN c INT");
      await db.executeQuery("SELECT * FROM t");
    });

    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("does nothing outside a local cache context", async () => {
    await expect(db.executeQuery("UPDATE counters SET n = 1")).resolves.toBeDefined();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    "UPDATE counters SET n = n + 1",
    "INSERT INTO counters (id) VALUES (1)",
    "DELETE FROM counters WHERE id = 1",
    "CREATE TABLE t (id INT)",
    "WITH a AS (SELECT 1) DELETE FROM counters WHERE id IN (SELECT * FROM a)",
  ])(
    "executeQueryCacheable rejects a non read-only statement without running it: %s",
    async (statement) => {
      await expect(db.executeQueryCacheable(statement)).rejects.toThrow(
        "executeCacheable accepts only read-only queries",
      );
      await expect(db.executeQueryCacheable(sql`${sql.raw(statement)}`)).rejects.toThrow(
        "executeCacheable accepts only read-only queries",
      );

      expect(execute).not.toHaveBeenCalled();
    },
  );
});
