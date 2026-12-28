// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import Resolver, { Request } from "@forge/resolver";
import ForgeSQL from "forge-sql-orm";
import migration from "./migration";
import { AnyMySqlTable } from "drizzle-orm/mysql-core";
import { and, eq, getTableColumns, InferInsertModel } from "drizzle-orm";
import type { MySqlUpdateSetSource } from "drizzle-orm/mysql-core/query-builders/update";
import {
  getTableMetadata,
  dropSchemaMigrations,
  applySchemaMigrations,
  fetchSchemaWebTrigger,
} from "forge-sql-orm";
import {
  additionalMetadata,
  testData,
  testDataOptimisticDate,
  testDataOptimisticNumber,
  testDataOptimisticTimestamp,
} from "./entities";

const resolver = new Resolver();
const forgeSQL = new ForgeSQL({ logRawSqlQuery: true, additionalMetadata: additionalMetadata });

type CreatedResponseDataType = {
  id: number;
  testDateColumn: Date;
  testNameColumn: string;
  version: number | Date;
};

type CreatedResponse = {
  testDataId: CreatedResponseDataType;
  testDataOptimisticNumberId: CreatedResponseDataType;
  testDataOptimisticDateId: CreatedResponseDataType;
  testDataOptimisticTimeStampId: CreatedResponseDataType;
};

const createIfNotExists = async <T extends AnyMySqlTable>(
  schema: T,
): Promise<CreatedResponseDataType> => {
  const { tableName } = getTableMetadata(schema);

  let selectQuery = forgeSQL.getDrizzleQueryBuilder().select().from(schema);
  const data = await forgeSQL.fetch().executeQueryOnlyOne(selectQuery);
  if (data) {
    return data as CreatedResponseDataType;
  } else {
    let testDateColumn = new Date();
    let testNameColumn = "test " + tableName;
    await forgeSQL.modifyWithVersioning().insert<T>(schema, [
      {
        id: 1,
        testDateColumn: testDateColumn,
        testNameColumn: testNameColumn,
      } as InferInsertModel<typeof schema>,
    ]);
    const newData = (await forgeSQL
      .fetch()
      .executeQueryOnlyOne(selectQuery)) as CreatedResponseDataType;
    return {
      id: newData.id,
      testDateColumn: newData.testDateColumn,
      testNameColumn: newData.testNameColumn,
      version: newData.version,
    };
  }
};

resolver.define("fetchOrCreateIfNotExists", async (): Promise<CreatedResponse> => {
  let newVar = {
    testDataId: await createIfNotExists(testData),
    testDataOptimisticNumberId: await createIfNotExists(testDataOptimisticNumber),
    testDataOptimisticDateId: await createIfNotExists(testDataOptimisticDate),
    testDataOptimisticTimeStampId: await createIfNotExists(testDataOptimisticTimestamp),
  };
  return newVar;
});

resolver.define(
  "clearAll",
  async (
    req: Request<{
      testDataId: number;
      testDataOptimisticNumberId: number;
      testDataOptimisticDateId: number;
      testDataOptimisticTimeStampId: number;
    }>,
  ): Promise<void> => {
    const {
      testDataId,
      testDataOptimisticNumberId,
      testDataOptimisticDateId,
      testDataOptimisticTimeStampId,
    } = req.payload;
    if (testDataId) {
      await forgeSQL.modifyWithVersioning().deleteById(testDataId, testData);
    }
    if (testDataOptimisticNumberId) {
      await forgeSQL
        .modifyWithVersioning()
        .deleteById(testDataOptimisticNumberId, testDataOptimisticNumber);
    }
    if (testDataOptimisticTimeStampId) {
      await forgeSQL
        .modifyWithVersioning()
        .deleteById(testDataOptimisticTimeStampId, testDataOptimisticTimestamp);
    }
    if (testDataOptimisticDateId) {
      await forgeSQL
        .modifyWithVersioning()
        .deleteById(testDataOptimisticDateId, testDataOptimisticDate);
    }
  },
);

type UpdateMode = "BY_ID" | "CONTEXT";

type UpdatePayload = {
  objectName: string;
  /** BY_ID: `modifyWithVersioning().updateById`; CONTEXT: native Drizzle inside `executeWithVersioningContext` */
  mode?: UpdateMode;
  data:
    | InferInsertModel<typeof testData>
    | InferInsertModel<typeof testDataOptimisticNumber>
    | InferInsertModel<typeof testDataOptimisticDate>
    | InferInsertModel<typeof testDataOptimisticTimestamp>;
};

/** Table behind every tab; `versionKey` is the version column (the same as in `additionalMetadata`) */
const UPDATE_TARGETS: Record<string, { table: AnyMySqlTable; versionKey?: string }> = {
  WITHOUT_VERSIONING: { table: testData },
  OPTIMISTIC_NUMBER: { table: testDataOptimisticNumber, versionKey: "version" },
  OPTIMISTIC_DATE: { table: testDataOptimisticDate, versionKey: "version" },
  OPTIMISTIC_TIMESTAMP: { table: testDataOptimisticTimestamp, versionKey: "version" },
};

/**
 * Scheme 1 - by id: the ORM reads/uses the version, builds `WHERE id = ? AND version = ?`
 * and increments the version.
 */
const updateById = async (table: AnyMySqlTable, data: Record<string, unknown>): Promise<void> => {
  await forgeSQL.modifyWithVersioning().updateById(data as InferInsertModel<typeof table>, table);
};

/**
 * Scheme 2 - versioning context: regular Drizzle `update().set().where()`.
 * Inside the context the version is incremented automatically and `where()` must contain
 * the primary key and the version read earlier; no matched row => OptimisticLockingError.
 */
const updateInContext = async (
  table: AnyMySqlTable,
  versionKey: string | undefined,
  data: Record<string, unknown>,
): Promise<void> => {
  const columns = getTableColumns(table);
  const { id, version, ...changes } = data;
  const conditions = [eq(columns.id, id)];
  if (versionKey) {
    conditions.push(eq(columns[versionKey], version));
  }
  await forgeSQL.executeWithVersioningContext(async () => {
    await forgeSQL
      .update(table)
      .set(changes as MySqlUpdateSetSource<typeof table>)
      .where(and(...conditions));
  });
};

resolver.define("update", async (req: Request<UpdatePayload>): Promise<string> => {
  try {
    const { objectName, data, mode = "BY_ID" } = req.payload;
    const target = UPDATE_TARGETS[objectName];
    if (!target) {
      throw new Error("unsupported " + objectName);
    }
    const values = data as Record<string, unknown>;
    if (mode === "CONTEXT") {
      await updateInContext(target.table, target.versionKey, values);
    } else {
      await updateById(target.table, values);
    }
    return "SUCCESS";
  } catch (e) {
    console.error(e.message, e);
    return e.message;
  }
});

export const handler = resolver.getDefinitions();

export const handlerMigration = async () => {
  return applySchemaMigrations(migration);
};

export const dropMigrations = () => {
  return dropSchemaMigrations();
};

export const fetchMigrations = () => {
  return fetchSchemaWebTrigger();
};
