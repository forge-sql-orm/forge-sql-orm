// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { sql, UpdateQueryResponse } from "@forge/sql";
import { saveMetaDataToContext } from "./metadataContextUtils";
import { getOperationType } from "./requestTypeContextUtils";
import { withTimeout } from "./sqlUtils";
import { SQL_API_ENDPOINTS } from "@forge/sql/out/sql";

/**
 * Default time (ms) the driver waits for `@forge/sql` before failing a query.
 * Forge SQL documents its own query limit of about 5 seconds, so this is a safety net above it.
 */
export const DEFAULT_QUERY_TIMEOUT_MS = 10000;

/**
 * Waits for a `@forge/sql` call, failing with a timeout error after `queryTimeoutMs`.
 *
 * `0` disables the driver-side timeout: the call is awaited as is. A call that completes normally
 * returns its result; one that stays pending ends only when Atlassian Forge SQL closes the
 * connection, or when the resolver or another platform timeout fires.
 *
 * A timeout does not cancel the call that is already running, so the statement can still finish
 * on the database side. The outcome of a timed-out write is unknown, and the library does not retry it.
 */
function waitForForgeSql<T>(promise: Promise<T>, queryTimeoutMs: number): Promise<T> {
  if (queryTimeoutMs === 0) {
    return promise;
  }
  const message = `Atlassian @forge/sql did not return a response within ${queryTimeoutMs}ms (${queryTimeoutMs / 1000} seconds), so the request is blocked. Possible causes: slow query, network issues, or exceeding Forge SQL limits.`;
  return withTimeout(promise, message, queryTimeoutMs);
}

/**
 * Largest delay `setTimeout` supports (2^31 - 1 ms, about 24.8 days). Larger values make Node.js
 * fire the timer after 1 ms, so a bigger configured timeout would fail queries almost immediately.
 */
export const MAX_QUERY_TIMEOUT_MS = 2147483647;

/**
 * Returns a valid driver timeout: a finite non-negative number, capped at
 * {@link MAX_QUERY_TIMEOUT_MS}; otherwise the default. `0` is kept and disables the timeout.
 */
export function resolveQueryTimeoutMs(queryTimeoutMs?: number): number {
  if (
    typeof queryTimeoutMs !== "number" ||
    !Number.isFinite(queryTimeoutMs) ||
    queryTimeoutMs < 0
  ) {
    return DEFAULT_QUERY_TIMEOUT_MS;
  }
  return Math.min(queryTimeoutMs, MAX_QUERY_TIMEOUT_MS);
}

/**
 * Metadata structure for Forge SQL query results.
 * Contains execution timing, response size, and field information.
 */
export type ForgeSQLMetadata = {
  dbExecutionTime: number;
  responseSize: number;
  fields: {
    catalog: string;
    name: string;
    schema: string;
    characterSet: number;
    decimals: number;
    table: string;
    orgTable: string;
    orgName: string;
    flags: number;
    columnType: number;
    columnLength: number;
  }[];
};

/**
 * Result structure for Forge SQL queries.
 * Contains rows data and execution metadata.
 */
export interface ForgeSQLResult {
  rows: Record<string, unknown>[] | Record<string, unknown>;
  metadata: ForgeSQLMetadata;
}

/**
 * Driver result structure for Drizzle ORM compatibility.
 */
export interface ForgeDriverResult {
  rows: unknown[];
  insertId?: number;
  affectedRows?: number;
}

/**
 * Query execution method types.
 */
export type QueryMethod = "all" | "execute";

/**
 * Type guard to check if an object is an UpdateQueryResponse.
 *
 * @param obj - The object to check
 * @returns True if the object is an UpdateQueryResponse
 */
export function isUpdateQueryResponse(obj: unknown): obj is UpdateQueryResponse {
  return (
    obj !== null &&
    typeof obj === "object" &&
    typeof (obj as { affectedRows?: unknown }).affectedRows === "number" &&
    typeof (obj as { insertId?: unknown }).insertId === "number"
  );
}

/**
 * Maps result rows (returned by the Forge SQL API as hashes/objects) into the
 * positional arrays expected by Drizzle ORM.
 *
 * The Forge SQL API returns each row as an object keyed by column name. The key
 * ordering of that object is NOT guaranteed to match the order of the columns in
 * the executed query. Drizzle, however, consumes rows positionally. Relying on
 * `Object.values(row)` therefore risks assigning values to the wrong columns.
 *
 * When field metadata is available, the column order it describes is used as the
 * canonical ordering and each value is looked up by its column name. When no
 * metadata is available (or it does not cover the row), we fall back to
 * `Object.values`, preserving the original behaviour of the driver.
 *
 * @param rows - The rows returned by the Forge SQL API.
 * @param metadata - The query metadata containing the ordered field definitions.
 * @returns The rows as positional value arrays aligned to the field order.
 */
export function mapRowsToValues(
  rows: Record<string, unknown>[],
  metadata?: ForgeSQLMetadata,
): unknown[][] {
  const fields = metadata?.fields;

  if (!fields || fields.length === 0) {
    return rows.map((row) => Object.values(row));
  }

  return rows.map((row) => fields.map((field) => row[field.name]));
}

/**
 * Processes DDL query results and saves metadata to the execution context.
 *
 * @param query - The SQL query string
 * @param params - Query parameters
 * @param method - Execution method ("all" or "execute")
 * @param result - The DDL query result
 * @returns Processed result for Drizzle ORM
 */
async function processDDLResult(
  query: string,
  params: unknown[],
  method: QueryMethod,
  result: { metadata?: unknown; rows?: unknown },
): Promise<ForgeDriverResult> {
  if (result.metadata) {
    await saveMetaDataToContext(query, params, result.metadata as ForgeSQLMetadata);
  }

  if (!result?.rows) {
    return { rows: [] };
  }

  if (isUpdateQueryResponse(result.rows)) {
    const oneRow = result.rows;
    return { ...oneRow, rows: [oneRow] };
  }

  if (Array.isArray(result.rows)) {
    if (method === "execute") {
      return { rows: [result.rows] };
    } else {
      const rows = mapRowsToValues(
        result.rows as Record<string, unknown>[],
        result.metadata as ForgeSQLMetadata | undefined,
      );
      return { rows };
    }
  }

  return { rows: [] };
}

/**
 * Processes execute method results (UPDATE, INSERT, DELETE) and saves metadata to the execution context.
 *
 * @param query - The SQL query string
 * @param params - Query parameters (may be undefined)
 * @returns Processed result for Drizzle ORM
 */
async function processExecuteMethod(
  query: string,
  params: unknown[] | undefined,
  queryTimeoutMs: number,
): Promise<ForgeDriverResult> {
  const sqlStatement = sql.prepare<UpdateQueryResponse>(query);

  if (params) {
    sqlStatement.bindParams(...params);
  }

  const result = await waitForForgeSql(sqlStatement.execute(), queryTimeoutMs);
  await saveMetaDataToContext(query, params ?? [], result.metadata as ForgeSQLMetadata);
  if (!result.rows) {
    return { rows: [[]] };
  }

  return { rows: [result.rows] };
}

/**
 * Processes all method results (SELECT queries) and saves metadata to the execution context.
 *
 * @param query - The SQL query string
 * @param params - Query parameters (may be undefined)
 * @returns Processed result for Drizzle ORM
 */
async function processAllMethod(
  query: string,
  params: unknown[] | undefined,
  queryTimeoutMs: number,
): Promise<ForgeDriverResult> {
  const sqlStatement = sql.prepare<unknown>(query);

  if (params) {
    sqlStatement.bindParams(...params);
  }

  const result = await waitForForgeSql(sqlStatement.execute(), queryTimeoutMs);
  await saveMetaDataToContext(query, params ?? [], result.metadata as ForgeSQLMetadata);

  if (!result.rows) {
    return { rows: [] };
  }

  const rows = mapRowsToValues(
    result.rows as Record<string, unknown>[],
    result.metadata as ForgeSQLMetadata | undefined,
  );

  return { rows };
}

/**
 * Main Forge SQL driver function for Drizzle ORM integration.
 * Handles DDL operations, execute operations (UPDATE/INSERT/DELETE), and select operations.
 * Automatically saves query execution metadata to the context for performance monitoring.
 *
 * @param query - The SQL query to execute
 * @param params - Query parameters (may be undefined or empty array)
 * @param method - Execution method ("all" for SELECT, "execute" for UPDATE/INSERT/DELETE)
 * @param queryTimeoutMs - Max time to wait for `@forge/sql` (default 10000 ms; `0` disables the driver timeout)
 * @returns Promise with query results compatible with Drizzle ORM
 *
 * @throws {Error} When DDL operations are called with parameters
 *
 * @example
 * ```typescript
 * // DDL operation
 * await forgeDriver("CREATE TABLE users (id INT)", [], "all");
 *
 * // SELECT operation
 * await forgeDriver("SELECT * FROM users WHERE id = ?", [1], "all");
 *
 * // UPDATE operation
 * await forgeDriver("UPDATE users SET name = ? WHERE id = ?", ["John", 1], "execute");
 * ```
 */
export const forgeDriver = async (
  query: string,
  params: unknown[] | undefined,
  method: QueryMethod,
  queryTimeoutMs?: number,
): Promise<ForgeDriverResult> => {
  const timeout = resolveQueryTimeoutMs(queryTimeoutMs);
  const operationType = await getOperationType();
  // Handle DDL operations
  if (operationType === "DDL") {
    const result = await waitForForgeSql(
      sql
        .prepare(query, SQL_API_ENDPOINTS.EXECUTE_DDL)
        .bindParams(params ?? [])
        .execute(),
      timeout,
    );
    return await processDDLResult(query, params ?? [], method, result);
  }

  // Handle execute method (UPDATE, INSERT, DELETE)
  if (method === "execute") {
    return await processExecuteMethod(query, params, timeout);
  }

  // Handle all method (SELECT)
  return await processAllMethod(query, params, timeout);
};

/**
 * Executes a raw SQL statement directly through `@forge/sql`, binding params natively,
 * and returns the result rows as objects keyed by column name.
 *
 * Deliberately bypasses the Drizzle driver path ({@link forgeDriver}): nothing is saved to
 * the metadata context, so diagnostic queries (EXPLAIN, slow query analysis) are not recorded
 * in the statistics that `printQueriesWithPlan` iterates over.
 *
 * @template T - The row type
 * @param query - The raw SQL statement with `?` placeholders
 * @param params - Values bound to the placeholders, in order
 * @param logRawSqlQuery - When true, logs the SQL text (never the bound parameters) to the console
 * @returns The result rows
 */
export async function executeRawSqlWithoutMetadata<T>(
  query: string,
  params: unknown[] = [],
  logRawSqlQuery?: boolean,
): Promise<T[]> {
  if (logRawSqlQuery) {
    // eslint-disable-next-line no-console
    console.debug(`Executing with SQL ${query}`);
  }
  const statement = sql.prepare<T>(query);
  if (params.length) {
    statement.bindParams(...params);
  }
  const result = await statement.execute();
  return result.rows as T[];
}

/**
 * Executes a raw SQL modification statement (INSERT/UPDATE/DELETE) directly through
 * `@forge/sql`, binding params natively. Like {@link executeRawSqlWithoutMetadata}, it bypasses
 * the Drizzle driver path and records nothing in the metadata context.
 *
 * @param query - The raw SQL statement with `?` placeholders
 * @param params - Values bound to the placeholders, in order
 * @param logRawSqlQuery - When true, logs the SQL text (never the bound parameters) to the console
 * @returns The update response containing affected rows
 */
export async function executeRawUpdateSqlWithoutMetadata(
  query: string,
  params: unknown[] = [],
  logRawSqlQuery?: boolean,
): Promise<UpdateQueryResponse> {
  if (logRawSqlQuery) {
    // eslint-disable-next-line no-console
    console.debug(`Executing Update with SQL ${query}`);
  }
  const statement = sql.prepare<UpdateQueryResponse>(query);
  if (params.length) {
    statement.bindParams(...params);
  }
  const result = await statement.execute();
  return result.rows;
}
