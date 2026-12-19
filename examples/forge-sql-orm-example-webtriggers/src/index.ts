// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import {
  applySchemaMigrations,
  dropSchemaMigrations,
  dropTableSchemaMigrations,
  slowQuerySchedulerTrigger,
} from "forge-sql-orm";
import ForgeSQL, { clearCacheSchedulerTrigger } from "forge-sql-orm-extra";
import migration from "./migration";

type StaticResponse = { outputKey: "ok" | "error" };

/**
 * All web triggers in manifest.yml are `response.type: static`: the HTTP response is fixed by the
 * manifest (`ok` -> 200, `error` -> 500) and the function only picks one with `outputKey`.
 * The library triggers return a full `{ statusCode, body }`, so map their status code to a key.
 * The details of a failure (for example the environment guard message) are written to the logs.
 */
const toStatic = async (response: Promise<{ statusCode: number }>): Promise<StaticResponse> => {
  const { statusCode } = await response;
  return { outputKey: statusCode >= 200 && statusCode < 300 ? "ok" : "error" };
};

const forgeSQL = new ForgeSQL({ logRawSqlQuery: true, cacheEntityName: "cache" });

export { handler } from "./resolvers";

// Post-install event trigger (not a web trigger): the return value is not used.
export const handlerMigration = async () => {
  return applySchemaMigrations(migration);
};

// Not guarded: runs in every environment.
export const applyMigrations = () => {
  return toStatic(applySchemaMigrations(migration));
};

// Not guarded: intended to run on a schedule in production too.
export const slowQuery = () => {
  return toStatic(slowQuerySchedulerTrigger(forgeSQL, { hours: 1, timeout: 3000 }));
};

export const clearCache = () => {
  return toStatic(clearCacheSchedulerTrigger({ cacheEntityName: "cache" }));
};

// Guarded: only DEVELOPMENT and STAGING, error (HTTP 500) everywhere else.
// (fetchSchemaWebTrigger is not a web trigger here: it returns the schema in the response body,
// which a static web trigger cannot do, so it is called from the resolver, see src/resolvers.)
export const dropMigrations = () => {
  return toStatic(dropSchemaMigrations());
};

export const dropTables = () => {
  return toStatic(dropTableSchemaMigrations());
};
