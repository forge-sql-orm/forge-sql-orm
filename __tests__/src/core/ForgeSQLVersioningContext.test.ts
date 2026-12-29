// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.useFakeTimers();
vi.setSystemTime(new Date("2023-04-12 00:00:01"));

vi.mock("@forge/sql", () => ({
  sql: {
    prepare: vi.fn((query: string) => {
      const mockResult = {
        query: "MOCK_QUERY",
        _params: [],
        remoteSqlApi: "",
        params: [],
        bindParams: vi.fn().mockImplementation((params) => {
          mockResult.params = params;
          return mockResult;
        }),
        execute: vi.fn().mockResolvedValue({ rows: { affectedRows: 1, insertId: 1 } }),
      } as any;
      return mockResult;
    }),
  },
}));

import { sql } from "@forge/sql";
import { and, eq, inArray, or, sql as drizzleSql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql-proxy";
import ForgeSQLORM, {
  ForgeSqlOperation,
  forgeDriver,
  patchDbWithSelectAliased,
} from "../../../src";
import { testEntity } from "../../entities/TestEntity";
import { testEntityVersion } from "../../entities/TestEntityVersion";
import { testEntityDateVersion } from "../../entities/TestEntityDateVersion";
import { TestEntityVersionDifferentField as testEntityVersionDifferentField } from "../../entities/TestEntityVersionDifferentField";
import { cacheApplicationContext } from "../../../src/utils/cacheContextUtils";
import {
  assertVersionedWhere,
  collectAndEqualityColumns,
  resolveTableVersionInfo,
  versioningApplicationContext,
} from "../../../src/utils/versioningContextUtils";
import { datetime, decimal, int, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core";

const additionalMetadata = {
  test_entity_version: {
    tableName: "test_entity_version",
    versionField: { fieldName: "version" },
  },
  test_entity_date_version: {
    tableName: "test_entity_date_version",
    versionField: { fieldName: "version" },
  },
  test_entity_diff_version: {
    tableName: "test_entity_diff_version",
    versionField: { fieldName: "version_different_field" },
  },
};

function lastQuery(): { query: string; params: unknown[] } {
  const calls = vi.mocked(sql.prepare).mock.calls;
  const index = calls.length - 1;
  const prepared = vi.mocked(sql.prepare).mock.results[index].value;
  return {
    query: calls[index][0],
    params: prepared.bindParams.mock.calls[0] ?? [],
  };
}

describe("Versioning context (Drizzle-style optimistic locking)", () => {
  let forgeSQL: ForgeSqlOperation;

  beforeEach(() => {
    vi.mocked(sql.prepare).mockClear();
    forgeSQL = new ForgeSQLORM({ additionalMetadata });
  });

  describe("outside of versioning context", () => {
    it("update is not changed", async () => {
      await forgeSQL
        .update(testEntityVersion)
        .set({ name: "New" })
        .where(eq(testEntityVersion.id, 1));
      const { query, params } = lastQuery();
      expect(query).toBe(
        "update `test_entity_version` set `name` = ? where `test_entity_version`.`id` = ?",
      );
      expect(params).toEqual(["New", 1]);
    });

    it("insert and delete are not changed", async () => {
      await forgeSQL.insert(testEntityVersion).values({ id: 1, name: "Test" });
      expect(lastQuery().query).toBe(
        "insert into `test_entity_version` (`id`, `name`, `version`) values (?, ?, default)",
      );
      await forgeSQL.delete(testEntityVersion).where(eq(testEntityVersion.id, 1));
      expect(lastQuery().query).toBe(
        "delete from `test_entity_version` where `test_entity_version`.`id` = ?",
      );
    });
  });

  describe("inside versioning context", () => {
    it("update bumps numeric version and checks id + version", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .update(testEntityVersion)
          .set({ name: "New" })
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)));
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "update `test_entity_version` set `name` = ?, `version` = `test_entity_version`.`version` + 1 where (`test_entity_version`.`id` = ? and `test_entity_version`.`version` = ?)",
      );
      expect(params).toEqual(["New", 1, 5]);
    });

    it("update sets new Date for datetime version", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .update(testEntityDateVersion)
          .set({ name: "New" })
          .where(
            and(
              eq(testEntityDateVersion.version, new Date("2000-01-01 00:00:00")),
              eq(testEntityDateVersion.id, 1),
            ),
          );
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "update `test_entity_date_version` set `name` = ?, `version` = ? where (`test_entity_date_version`.`version` = ? and `test_entity_date_version`.`id` = ?)",
      );
      expect(params).toEqual(["New", "2023-04-12 00:00:01.000", "2000-01-01 00:00:00.000", 1]);
    });

    it("update works with a version column whose name differs from the property", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .update(testEntityVersionDifferentField)
          .set({ name: "New" })
          .where(
            and(
              eq(testEntityVersionDifferentField.id, 1),
              eq(testEntityVersionDifferentField.version, 7),
            ),
          );
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "update `test_entity_diff_version` set `name` = ?, `version_different_field` = `test_entity_diff_version`.`version_different_field` + 1 where (`test_entity_diff_version`.`id` = ? and `test_entity_diff_version`.`version_different_field` = ?)",
      );
      expect(params).toEqual(["New", 1, 7]);
    });

    it("update keeps a version value explicitly passed in set()", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .update(testEntityVersion)
          .set({ name: "New", version: 100 })
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)));
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "update `test_entity_version` set `name` = ?, `version` = ? where (`test_entity_version`.`id` = ? and `test_entity_version`.`version` = ?)",
      );
      expect(params).toEqual(["New", 100, 1, 5]);
    });

    it("delete checks id + version", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .delete(testEntityVersion)
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)));
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "delete from `test_entity_version` where (`test_entity_version`.`id` = ? and `test_entity_version`.`version` = ?)",
      );
      expect(params).toEqual([1, 5]);
    });

    it("insert initializes numeric version", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL.insert(testEntityVersion).values({ id: 1, name: "Test", version: 50 });
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "insert into `test_entity_version` (`id`, `name`, `version`) values (?, ?, ?)",
      );
      expect(params).toEqual([1, "Test", 1]);
    });

    it("insert initializes datetime version for every row of a batch", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .insert(testEntityDateVersion)
          .values([{ id: 1, name: "A" } as any, { id: 2, name: "B" } as any]);
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "insert into `test_entity_date_version` (`id`, `name`, `version`) values (?, ?, ?), (?, ?, ?)",
      );
      expect(params).toEqual([
        1,
        "A",
        "2023-04-12 00:00:01.000",
        2,
        "B",
        "2023-04-12 00:00:01.000",
      ]);
    });

    it("insert onDuplicateKeyUpdate bumps version", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .insert(testEntityVersion)
          .values({ id: 1, name: "Test" })
          .onDuplicateKeyUpdate({ set: { name: "Test" } });
      });
      const { query, params } = lastQuery();
      expect(query).toBe(
        "insert into `test_entity_version` (`id`, `name`, `version`) values (?, ?, ?) on duplicate key update `name` = ?, `version` = `test_entity_version`.`version` + 1",
      );
      expect(params).toEqual([1, "Test", 1, "Test"]);
    });

    it("works with the patched drizzle *AndEvictCache / *WithCacheContext builders", async () => {
      const db = patchDbWithSelectAliased(drizzle(forgeDriver), {
        additionalMetadata,
        cacheImplementation: {
          getQueryResultsFromCache: vi.fn().mockResolvedValue(undefined),
          setQueryResult: vi.fn().mockResolvedValue(undefined),
          clearTablesCache: vi.fn().mockResolvedValue(undefined),
          clearExpiredCache: vi.fn().mockResolvedValue(undefined),
        },
      });
      const patched = db as any;
      await versioningApplicationContext.run({ enabled: true }, async () => {
        await patched
          .updateAndEvictCache(testEntityVersion)
          .set({ name: "New" })
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)));
        expect(lastQuery().query).toContain("`version` = `test_entity_version`.`version` + 1");
        await patched
          .deleteWithCacheContext(testEntityVersion)
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)));
        expect(lastQuery().query).toContain("`test_entity_version`.`version` = ?");
        await patched.insertAndEvictCache(testEntityVersion).values({ id: 1, name: "T" });
        expect(lastQuery().params).toEqual([1, "T", 1]);
      });
    });

    it("returns the value of the callback", async () => {
      const result = await forgeSQL.executeWithVersioningContextAndReturnValue(async () => {
        await forgeSQL
          .delete(testEntityVersion)
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)));
        return "done";
      });
      expect(result).toBe("done");
    });

    it("is active only inside the callback", async () => {
      expect(versioningApplicationContext.getStore()).toBeUndefined();
      await forgeSQL.executeWithVersioningContext(async () => {
        expect(versioningApplicationContext.getStore()).toBeDefined();
      });
      expect(versioningApplicationContext.getStore()).toBeUndefined();
    });
  });

  describe("where validation inside versioning context", () => {
    const run = (fn: () => Promise<unknown>) =>
      forgeSQL.executeWithVersioningContext(async () => {
        await fn();
      });

    it("throws when update has no where", async () => {
      await expect(
        run(() => forgeSQL.update(testEntityVersion).set({ name: "New" })),
      ).rejects.toThrow("must be built only from AND-ed eq() conditions");
      expect(vi.mocked(sql.prepare)).not.toHaveBeenCalled();
    });

    it("throws when delete has no where", async () => {
      await expect(run(() => forgeSQL.delete(testEntityVersion))).rejects.toThrow(
        "Versioning context",
      );
      expect(vi.mocked(sql.prepare)).not.toHaveBeenCalled();
    });

    it("throws when version is missing in where", async () => {
      await expect(
        run(() =>
          forgeSQL
            .update(testEntityVersion)
            .set({ name: "New" })
            .where(eq(testEntityVersion.id, 1)),
        ),
      ).rejects.toThrow("eq(<version>, version)");
      expect(vi.mocked(sql.prepare)).not.toHaveBeenCalled();
    });

    it("throws when primary key is missing in where", async () => {
      await expect(
        run(() => forgeSQL.delete(testEntityVersion).where(eq(testEntityVersion.version, 5))),
      ).rejects.toThrow("eq(<id>, value)");
    });

    it("throws when conditions are combined with OR", async () => {
      await expect(
        run(() =>
          forgeSQL
            .delete(testEntityVersion)
            .where(or(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5))),
        ),
      ).rejects.toThrow("Versioning context");
    });

    it("throws when version is not compared by equality", async () => {
      await expect(
        run(() =>
          forgeSQL
            .delete(testEntityVersion)
            .where(and(eq(testEntityVersion.id, 1), inArray(testEntityVersion.version, [5, 6]))),
        ),
      ).rejects.toThrow("Versioning context");
    });

    it("does not touch tables without a version field", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL.update(testEntity).set({ name: "New" }).where(eq(testEntity.id, 1));
        await forgeSQL.delete(testEntity).where(eq(testEntity.id, 1));
      });
      const queries = vi.mocked(sql.prepare).mock.calls.map((c) => c[0]);
      expect(queries).toEqual([
        "update `test_entity` set `name` = ? where `test_entity`.`id` = ?",
        "delete from `test_entity` where `test_entity`.`id` = ?",
      ]);
    });

    it("is skipped when disableOptimisticLocking is true", async () => {
      // ForgeSQLORM is a singleton, so build a separate patched drizzle instance
      const patched = patchDbWithSelectAliased(drizzle(forgeDriver), {
        additionalMetadata,
        disableOptimisticLocking: true,
      }) as any;
      await versioningApplicationContext.run({ enabled: true }, async () => {
        await patched
          .updateWithCacheContext(testEntityVersion)
          .set({ name: "New" })
          .where(eq(testEntityVersion.id, 1));
      });
      expect(lastQuery().query).toBe(
        "update `test_entity_version` set `name` = ? where `test_entity_version`.`id` = ?",
      );
    });
  });

  describe("conflict detection", () => {
    const noRowsAffected = () =>
      vi.mocked(sql.prepare).mockImplementationOnce(
        () =>
          ({
            query: "MOCK_QUERY",
            params: [],
            bindParams: vi.fn().mockReturnThis(),
            execute: vi.fn().mockResolvedValue({ rows: { affectedRows: 0, insertId: 0 } }),
          }) as any,
      );

    it("update throws Optimistic locking failed when no row was affected", async () => {
      noRowsAffected();
      await expect(
        forgeSQL.executeWithVersioningContext(async () => {
          await forgeSQL
            .update(testEntityVersion)
            .set({ name: "New" })
            .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 4)));
        }),
      ).rejects.toThrow(
        "Optimistic locking failed: record in table test_entity_version has been modified",
      );
    });

    it("delete throws Optimistic locking failed when no row was affected", async () => {
      noRowsAffected();
      await expect(
        forgeSQL.executeWithVersioningContext(async () => {
          await forgeSQL
            .delete(testEntityVersion)
            .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 4)));
        }),
      ).rejects.toThrow("Optimistic locking failed");
    });

    it("update with zero affected rows is not an error outside the context", async () => {
      noRowsAffected();
      await expect(
        forgeSQL.update(testEntityVersion).set({ name: "New" }).where(eq(testEntityVersion.id, 1)),
      ).resolves.toBeDefined();
    });
  });

  describe("modifyWithVersioning() built on the versioning context", () => {
    it("deleteById keeps the original error message on conflict", async () => {
      // 1st call: select of the current version, 2nd call: delete without affected rows
      vi.mocked(sql.prepare).mockImplementationOnce(
        () =>
          ({
            query: "MOCK_QUERY",
            params: [],
            bindParams: vi.fn().mockReturnThis(),
            execute: vi.fn().mockResolvedValue({ rows: [{ id: 1, version: 5 }] }),
          }) as any,
      );
      vi.mocked(sql.prepare).mockImplementationOnce(
        () =>
          ({
            query: "MOCK_QUERY",
            params: [],
            bindParams: vi.fn().mockReturnThis(),
            execute: vi.fn().mockResolvedValue({ rows: { affectedRows: 0, insertId: 0 } }),
          }) as any,
      );
      await expect(
        forgeSQL.modifyWithVersioning().deleteById(1, testEntityVersion),
      ).rejects.toThrow("Optimistic locking failed: record with primary key 1 has been modified");
    });

    it("insert with updateIfExists takes the incoming values and advances the version", async () => {
      await forgeSQL
        .modifyWithVersioning()
        .insert(testEntityVersion, [{ id: 1, name: "Test" }], true);
      const { query, params } = lastQuery();
      expect(query).toBe(
        "insert into `test_entity_version` (`id`, `name`, `version`) values (?, ?, ?) on duplicate key update `id` = values(`id`), `name` = values(`name`), `version` = `test_entity_version`.`version` + 1",
      );
      expect(params).toEqual([1, "Test", 1]);
    });

    it("insert with updateIfExists updates only the columns that every row supplies", async () => {
      await forgeSQL
        .modifyWithVersioning()
        .insert(testEntityVersion, [{ id: 1 }, { id: 2, name: "Second" }] as any, true);
      const { query } = lastQuery();
      // `name` is omitted by the first row: it would be overwritten with its default
      expect(query).toContain("on duplicate key update `id` = values(`id`), `version` =");
      expect(query).not.toContain("`name` = values");

      await forgeSQL.modifyWithVersioning().insert(
        testEntityVersion,
        [
          { id: 1, name: "First" },
          { id: 2, name: "Second" },
        ],
        true,
      );
      expect(lastQuery().query).toContain(
        "`id` = values(`id`), `name` = values(`name`), `version` =",
      );
    });

    it("insert with updateIfExists treats an undefined value as omitted", async () => {
      await forgeSQL
        .modifyWithVersioning()
        .insert(testEntityVersion, [{ id: 1, name: undefined }] as any, true);
      expect(lastQuery().query).not.toContain("`name` = values");
      expect(lastQuery().query).toContain("`id` = values(`id`)");
    });

    it("insert with updateIfExists keeps a valid SET when every value is undefined", async () => {
      await forgeSQL
        .modifyWithVersioning()
        .insert(testEntity, [{ id: undefined, name: undefined }] as any, true);
      expect(lastQuery().query).toContain("on duplicate key update");
    });

    it("the no-op fallback of updateIfExists does not suppress the version increment", async () => {
      await forgeSQL
        .modifyWithVersioning()
        .insert(testEntityVersion, [{ id: 1 }, { name: "New" }] as any, true);
      const { query } = lastQuery();
      expect(query).toContain("`version` = `test_entity_version`.`version` + 1");
      expect(query).not.toContain("`version` = `version`");
    });

    it("updateById reads the stored version when the supplied version is undefined or null", async () => {
      for (const supplied of [undefined, null]) {
        vi.mocked(sql.prepare).mockClear();
        vi.mocked(sql.prepare).mockImplementationOnce(
          () =>
            ({
              query: "MOCK_QUERY",
              params: [],
              bindParams: vi.fn().mockReturnThis(),
              execute: vi.fn().mockResolvedValue({ rows: [{ id: 1, version: 5 }] }),
            }) as any,
        );
        await forgeSQL
          .modifyWithVersioning()
          .updateById({ id: 1, name: "x", version: supplied } as any, testEntityVersion);
        // 1st call: select of the stored version, 2nd call: the versioned update
        expect(vi.mocked(sql.prepare)).toHaveBeenCalledTimes(2);
        expect(lastQuery().params).toEqual([1, "x", 1, 5]);
      }
    });

    it("the versioning context does not leak after modifyWithVersioning() calls", async () => {
      await forgeSQL.modifyWithVersioning().insert(testEntityVersion, [{ id: 1, name: "Test" }]);
      expect(versioningApplicationContext.getStore()).toBeUndefined();
    });
  });

  describe("collectAndEqualityColumns", () => {
    it("returns columns of AND-ed equality conditions", () => {
      const where = and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 2))!;
      expect(collectAndEqualityColumns(where)).toEqual([
        testEntityVersion.id,
        testEntityVersion.version,
      ]);
    });

    it("supports nested and()", () => {
      const where = and(
        and(eq(testEntityVersion.id, 1), eq(testEntityVersion.name, "a")),
        eq(testEntityVersion.version, 2),
      )!;
      expect(collectAndEqualityColumns(where)).toHaveLength(3);
    });

    it("returns undefined for OR / IN", () => {
      expect(
        collectAndEqualityColumns(or(eq(testEntityVersion.id, 1), eq(testEntityVersion.id, 2))!),
      ).toBeUndefined();
      expect(collectAndEqualityColumns(inArray(testEntityVersion.id, [1, 2]))).toBeUndefined();
    });
  });

  describe("primary key detection", () => {
    const options = {
      additionalMetadata: {
        table_level_pk: { tableName: "table_level_pk", versionField: { fieldName: "version" } },
      },
    };

    it("supports table-level primaryKey() (drizzle-kit / CLI generated schemas)", () => {
      const tableLevelPk = mysqlTable(
        "table_level_pk",
        {
          id: int().autoincrement().notNull(),
          name: varchar({ length: 50 }),
          version: int().notNull(),
        },
        (table) => [primaryKey({ columns: [table.id], name: "table_level_pk_id" })],
      );
      const info = resolveTableVersionInfo(tableLevelPk, options);
      expect(info?.primaryKeys).toEqual([["id", tableLevelPk.id]]);
    });

    it("collects all columns of a composite primary key", () => {
      const composite = mysqlTable(
        "table_level_pk",
        { a: int().notNull(), b: int().notNull(), version: int().notNull() },
        (table) => [primaryKey({ columns: [table.a, table.b] })],
      );
      const info = resolveTableVersionInfo(composite, options)!;
      expect(info.primaryKeys.map(([name]) => name)).toEqual(["a", "b"]);

      const version = eq(composite.version, 1);
      expect(() =>
        assertVersionedWhere(and(eq(composite.a, 1), eq(composite.b, 2), version), info),
      ).not.toThrow();
      // every key column must be present
      expect(() => assertVersionedWhere(and(eq(composite.a, 1), version), info)).toThrow(
        /eq\(<a>, value\), eq\(<b>, value\)/,
      );
      expect(() => assertVersionedWhere(and(eq(composite.a, 1), eq(composite.b, 2)), info)).toThrow(
        /version/,
      );
    });

    it("rejects update/delete for a table without a primary key", () => {
      const noPk = mysqlTable("table_level_pk", { a: int().notNull(), version: int().notNull() });
      const info = resolveTableVersionInfo(noPk, options)!;
      expect(() => assertVersionedWhere(eq(noPk.version, 1), info)).toThrow(
        /must have a primary key/,
      );
    });
  });

  describe("execution paths and builder validation", () => {
    const noRowsAffected = () =>
      vi.mocked(sql.prepare).mockImplementationOnce(
        () =>
          ({
            query: "MOCK_QUERY",
            params: [],
            bindParams: vi.fn().mockReturnThis(),
            execute: vi.fn().mockResolvedValue({ rows: { affectedRows: 0, insertId: 0 } }),
          }) as any,
      );
    const versionedUpdate = () =>
      forgeSQL
        .update(testEntityVersion)
        .set({ name: "x" })
        .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 1)));

    it("catch() does not swallow an optimistic locking conflict", async () => {
      noRowsAffected();
      await forgeSQL.executeWithVersioningContext(async () => {
        const error = await versionedUpdate().catch((e: unknown) => e);
        expect((error as Error).name).toBe("OptimisticLockingError");
      });
    });

    it("finally() runs the checked execution", async () => {
      noRowsAffected();
      const onFinally = vi.fn();
      await expect(
        forgeSQL.executeWithVersioningContext(async () => {
          await versionedUpdate().finally(onFinally);
        }),
      ).rejects.toThrow("Optimistic locking failed");
      expect(onFinally).toHaveBeenCalled();
    });

    it("validates the where() currently set on a shared builder", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        const builder = forgeSQL.update(testEntityVersion).set({ name: "x" });
        builder.where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 1)));
        await builder; // where() was set on the shared builder, not on the chained result
      });
      expect(lastQuery().query).toContain("`version` = ?");
    });

    it("evicts the table cache when a conflict is detected", async () => {
      const clearTablesCache = vi.fn().mockResolvedValue(undefined);
      const patched = patchDbWithSelectAliased(drizzle(forgeDriver), {
        additionalMetadata,
        cacheImplementation: {
          getQueryResultsFromCache: vi.fn().mockResolvedValue(undefined),
          setQueryResult: vi.fn().mockResolvedValue(undefined),
          clearTablesCache,
          clearExpiredCache: vi.fn().mockResolvedValue(undefined),
        },
      }) as any;
      noRowsAffected();
      await expect(
        versioningApplicationContext.run({ enabled: true }, async () => {
          await patched
            .updateAndEvictCache(testEntityVersion)
            .set({ name: "x" })
            .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 1)));
        }),
      ).rejects.toThrow("Optimistic locking failed");
      expect(clearTablesCache).toHaveBeenCalled();
    });

    describe("plain Drizzle db.insert / db.update / db.delete of a patched db", () => {
      const patch = () =>
        patchDbWithSelectAliased(drizzle(forgeDriver), { additionalMetadata }) as any;
      const where = and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5));

      it("are versioned inside a versioning context", async () => {
        const db = patch();
        await versioningApplicationContext.run({ enabled: true }, async () => {
          await db.update(testEntityVersion).set({ name: "New" }).where(where);
          expect(lastQuery().query).toBe(
            "update `test_entity_version` set `name` = ?, `version` = `test_entity_version`.`version` + 1 where (`test_entity_version`.`id` = ? and `test_entity_version`.`version` = ?)",
          );
          await db.insert(testEntityVersion).values({ id: 1, name: "T" });
          expect(lastQuery().params).toEqual([1, "T", 1]);
        });
      });

      it("require the primary key and the version in where()", async () => {
        const db = patch();
        await expect(
          versioningApplicationContext.run({ enabled: true }, async () => {
            await db
              .update(testEntityVersion)
              .set({ name: "New" })
              .where(eq(testEntityVersion.id, 1));
          }),
        ).rejects.toThrow("must be built only from AND-ed");
      });

      it("detect a conflict", async () => {
        const db = patch();
        noRowsAffected();
        await expect(
          versioningApplicationContext.run({ enabled: true }, async () => {
            await db.delete(testEntityVersion).where(where);
          }),
        ).rejects.toThrow("Optimistic locking failed");
      });

      it("take part in the cache context like the *WithCacheContext builders", async () => {
        const clearTablesCache = vi.fn().mockResolvedValue(undefined);
        const db = patchDbWithSelectAliased(drizzle(forgeDriver), {
          additionalMetadata,
          cacheImplementation: {
            getQueryResultsFromCache: vi.fn().mockResolvedValue(undefined),
            setQueryResult: vi.fn().mockResolvedValue(undefined),
            clearTablesCache,
            clearExpiredCache: vi.fn().mockResolvedValue(undefined),
          },
        }) as any;
        // outside of a cache context nothing is cleared (use *AndEvictCache for that)
        await db.update(testEntityVersion).set({ name: "New" }).where(eq(testEntityVersion.id, 1));
        expect(clearTablesCache).not.toHaveBeenCalled();

        // inside a cache context the table is tracked for clearing at the end of the context
        const context = { tables: new Set<string>() } as any;
        await cacheApplicationContext.run(context, async () => {
          await db.delete(testEntityVersion).where(eq(testEntityVersion.id, 1));
        });
        expect(context.tables.has("test_entity_version")).toBe(true);
      });

      it("are not changed outside of a versioning context", async () => {
        const db = patch();
        await db.update(testEntityVersion).set({ name: "New" }).where(eq(testEntityVersion.id, 1));
        expect(lastQuery().query).toBe(
          "update `test_entity_version` set `name` = ? where `test_entity_version`.`id` = ?",
        );
      });

      it("are not wrapped twice by the cache-aware builders or by repeated patching", async () => {
        const db = patchDbWithSelectAliased(patch(), { additionalMetadata }) as any;
        await versioningApplicationContext.run({ enabled: true }, async () => {
          await db.updateWithCacheContext(testEntityVersion).set({ name: "New" }).where(where);
        });
        const query = lastQuery().query;
        expect(query.split("`version` = ")).toHaveLength(3); // set + where: bumped exactly once
        expect(query).toContain("`version` = `test_entity_version`.`version` + 1");
      });
    });

    it("keeps the version check for prepared queries", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        const prepared = (forgeSQL.update(testEntityVersion).set({ name: "x" }) as any)
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 1)))
          .prepare();
        await prepared.execute();
      });
      expect(lastQuery().query).toContain("`version` = `test_entity_version`.`version` + 1");

      noRowsAffected();
      await expect(
        forgeSQL.executeWithVersioningContext(async () => {
          const prepared = (forgeSQL.delete(testEntityVersion) as any)
            .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 1)))
            .prepare();
          await prepared.execute();
        }),
      ).rejects.toThrow("Optimistic locking failed");
    });

    it("rejects prepare() without a valid where()", async () => {
      await expect(
        forgeSQL.executeWithVersioningContext(async () => {
          (forgeSQL.update(testEntityVersion).set({ name: "x" }) as any).prepare();
        }),
      ).rejects.toThrow("must be built only from AND-ed");
    });

    it("clears the cache for execute(), catch() and finally() like for await", async () => {
      const clearTablesCache = vi.fn().mockResolvedValue(undefined);
      const db = patchDbWithSelectAliased(drizzle(forgeDriver), {
        additionalMetadata,
        cacheImplementation: {
          getQueryResultsFromCache: vi.fn().mockResolvedValue(undefined),
          setQueryResult: vi.fn().mockResolvedValue(undefined),
          clearTablesCache,
          clearExpiredCache: vi.fn().mockResolvedValue(undefined),
        },
      }) as any;
      const update = () =>
        db
          .updateAndEvictCache(testEntityVersion)
          .set({ name: "x" })
          .where(eq(testEntityVersion.id, 1));
      await update().execute();
      await update().catch(() => undefined);
      await update().finally(() => undefined);
      expect(clearTablesCache).toHaveBeenCalledTimes(3);
    });

    it("by-id update does not convert a large decimal version to a number", async () => {
      // ForgeSQLORM is a singleton: reuse the metadata configured for test_entity_version
      const bigTable = mysqlTable("test_entity_version", {
        id: int().primaryKey(),
        name: varchar({ length: 50 }),
        version: decimal({ precision: 20, scale: 0 }).notNull(),
      });
      await forgeSQL
        .modifyWithVersioning()
        .updateById({ id: 1, name: "x", version: "9007199254740993" }, bigTable);
      const { query, params } = lastQuery();
      expect(query).toContain("`version` = `test_entity_version`.`version` + 1");
      expect(params).toContain("9007199254740993");
    });

    it("builders that cannot be executed yet are not thenable", async () => {
      const db = patchDbWithSelectAliased(drizzle(forgeDriver), { additionalMetadata }) as any;
      // returning such a builder from an async function must not try to execute it
      for (const make of [
        () => db.insert(testEntityVersion),
        () => db.update(testEntityVersion),
        () => forgeSQL.insert(testEntityVersion),
        () => forgeSQL.update(testEntityVersion),
      ]) {
        const builder = await (async () => make())();
        expect(builder).toBeDefined();
        expect((builder as any).then).toBeUndefined();
      }
    });

    it("a prepared query is not thenable and does not run when returned from an async function", async () => {
      const db = patchDbWithSelectAliased(drizzle(forgeDriver), { additionalMetadata }) as any;
      for (const inContext of [false, true]) {
        vi.mocked(sql.prepare).mockClear();
        const make = () =>
          db
            .delete(testEntityVersion)
            .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)))
            .prepare();
        const prepared = await (inContext
          ? forgeSQL.executeWithVersioningContextAndReturnValue(async () => make())
          : (async () => make())());
        expect(prepared.then).toBeUndefined();
        expect(vi.mocked(sql.prepare)).not.toHaveBeenCalled();
      }
    });

    it("upsert with an undefined version still bumps the version", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .insert(testEntityVersion)
          .values({ id: 1, name: "T" })
          .onDuplicateKeyUpdate({ set: { name: "New", version: undefined } as any });
      });
      expect(lastQuery().query).toContain("`version` = `test_entity_version`.`version` + 1");
    });

    it("accepts sql.placeholder() in the id and version conditions", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await forgeSQL
          .update(testEntityVersion)
          .set({ name: "New" })
          .where(
            and(
              eq(testEntityVersion.id, drizzleSql.placeholder("id")),
              eq(testEntityVersion.version, drizzleSql.placeholder("version")),
            ),
          )
          .execute({ id: 1, version: 5 });
      });
      expect(lastQuery().params).toEqual(["New", 1, 5]);
    });

    it("db.with(...).update/delete are versioned too", async () => {
      const db = patchDbWithSelectAliased(drizzle(forgeDriver), { additionalMetadata }) as any;
      await forgeSQL.executeWithVersioningContext(async () => {
        expect(() =>
          db.with().delete(testEntityVersion).where(eq(testEntityVersion.id, 1)),
        ).toThrow(/Versioning context: where\(\)/);
        await db
          .with()
          .update(testEntityVersion)
          .set({ name: "New" })
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)));
      });
      expect(lastQuery().query).toContain("`version` = `test_entity_version`.`version` + 1");
    });

    it("forwards the arguments of execute() (placeholders)", async () => {
      const db = patchDbWithSelectAliased(drizzle(forgeDriver), { additionalMetadata }) as any;
      await db
        .update(testEntityVersion)
        .set({ name: drizzleSql.placeholder("name") })
        .where(eq(testEntityVersion.id, 1))
        .execute({ name: "New" });
      expect(lastQuery().params).toEqual(["New", 1]);

      await versioningApplicationContext.run({ enabled: true }, async () => {
        const prepared = db
          .update(testEntityVersion)
          .set({ name: drizzleSql.placeholder("name") })
          .where(and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, 5)))
          .prepare();
        await prepared.execute({ name: "Prepared" });
      });
      expect(lastQuery().params).toEqual(["Prepared", 1, 5]);
    });

    it("keeps versioning for fluent builder methods such as ignore()", async () => {
      await forgeSQL.executeWithVersioningContext(async () => {
        await (forgeSQL.insert(testEntityVersion) as any).ignore().values({ id: 1, name: "T" });
      });
      const { query, params } = lastQuery();
      expect(query).toContain("insert ignore into");
      expect(params).toEqual([1, "T", 1]); // the version is initialized

      await forgeSQL.executeWithVersioningContext(async () => {
        await (forgeSQL.insert(testEntityVersion) as any)
          .ignore()
          .values({ id: 1, name: "T" })
          .onDuplicateKeyUpdate({ set: { name: "T" } });
      });
      expect(lastQuery().query).toContain("`version` = `test_entity_version`.`version` + 1");
    });

    it("rejects insert().select() for versioned tables", async () => {
      await expect(
        forgeSQL.executeWithVersioningContext(async () => {
          forgeSQL.insert(testEntityVersion).select({} as any);
        }),
      ).rejects.toThrow("insert().select() is not supported");
    });

    it("rejects a subquery instead of the version value", () => {
      const info = resolveTableVersionInfo(testEntityVersion, { additionalMetadata })!;
      const subquery = forgeSQL
        .getDrizzleQueryBuilder()
        .select({ v: testEntityVersion.version })
        .from(testEntityVersion);
      expect(() =>
        assertVersionedWhere(
          and(eq(testEntityVersion.id, 1), eq(testEntityVersion.version, subquery as any)),
          info,
        ),
      ).toThrow(/must be built only from AND-ed/);
    });

    it("supports version types with modifiers (decimal(20,0), datetime(3), int unsigned)", () => {
      const metadata = {
        t: { tableName: "t", versionField: { fieldName: "version" } },
      };
      const tables = [
        mysqlTable("t", {
          id: int().primaryKey(),
          version: decimal({ precision: 20, scale: 0 }).notNull(),
        }),
        mysqlTable("t", { id: int().primaryKey(), version: datetime({ fsp: 3 }).notNull() }),
        mysqlTable("t", { id: int().primaryKey(), version: int({ unsigned: true }).notNull() }),
      ];
      const infos = tables.map((t) => resolveTableVersionInfo(t, { additionalMetadata: metadata }));
      expect(infos.every(Boolean)).toBe(true);
      expect(infos.map((i) => i!.isDateVersion)).toEqual([false, true, false]);
    });
  });
});
