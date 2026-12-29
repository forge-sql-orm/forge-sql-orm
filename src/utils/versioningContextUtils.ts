// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { AsyncLocalStorage } from "node:async_hooks";
import {
  AnyColumn,
  Column,
  getTableColumns,
  getTableName,
  is,
  Param,
  Placeholder,
  SQL,
  sql,
  StringChunk,
} from "drizzle-orm";
import { MySqlTable } from "drizzle-orm/mysql-core";
import type { ForgeSqlOrmOptions } from "../core/ForgeSQLQueryBuilder";
import { getPrimaryKeys } from "./sqlUtils";

/**
 * Context stored while operations run inside a versioning (optimistic locking) context.
 */
export interface VersioningApplicationContext {
  /** Marker: operations are executed with optimistic locking enforced */
  enabled: true;
}

/**
 * AsyncLocalStorage that enables optimistic locking for Drizzle-style modify operations
 * (`insert*`, `update*`, `delete*` builders from `patchDbWithSelectAliased`).
 *
 * Outside of this context the builders behave exactly as before.
 */
export const versioningApplicationContext = new AsyncLocalStorage<VersioningApplicationContext>();

/**
 * Runs the callback inside a versioning context.
 */
export function runInVersioningContext<T>(callback: () => Promise<T>): Promise<T> {
  return versioningApplicationContext.run({ enabled: true }, callback);
}

/**
 * Thrown when an update/delete inside a versioning context matched no rows,
 * which means the record was modified (or deleted) concurrently.
 */
export class OptimisticLockingError extends Error {
  constructor(public readonly tableName: string) {
    super(`Optimistic locking failed: record in table ${tableName} has been modified`);
    this.name = "OptimisticLockingError";
  }
}

/**
 * Resolved version field information for a table.
 */
export interface TableVersionInfo {
  tableName: string;
  /** Property name of the version column in the Drizzle table object */
  versionKey: string;
  versionColumn: AnyColumn;
  /** true for datetime/timestamp columns, false for numeric columns */
  isDateVersion: boolean;
  primaryKeys: [string, AnyColumn][];
}

/**
 * Strips modifiers from a SQL type: `decimal(20,0)` -> `decimal`, `datetime(3)` -> `datetime`,
 * `int unsigned` -> `int`.
 */
export function baseSqlType(sqlType: string): string {
  return sqlType.split("(")[0].trim().split(" ")[0];
}

const SUPPORTED_VERSION_TYPES = new Set(["datetime", "timestamp", "int", "number", "decimal"]);
const DATE_VERSION_TYPES = new Set(["datetime", "timestamp"]);

/**
 * Resolves version metadata for a table if versioning must be applied.
 * Returns undefined when the table has no version field configured, optimistic locking
 * is disabled, or the configured field is not usable (not found, nullable, unsupported type).
 *
 */
export function resolveTableVersionInfo(
  table: MySqlTable,
  options: ForgeSqlOrmOptions,
): TableVersionInfo | undefined {
  const tableName = getTableName(table);
  const versionMetadata = options.disableOptimisticLocking
    ? undefined
    : options.additionalMetadata?.[tableName]?.versionField;
  if (!versionMetadata) {
    return undefined;
  }

  const columns = getTableColumns(table) as Record<string, AnyColumn>;
  const found = findVersionColumn(columns, versionMetadata.fieldName);
  if (!found?.column.notNull) {
    return undefined;
  }
  const sqlType = baseSqlType(found.column.getSQLType());
  if (!SUPPORTED_VERSION_TYPES.has(sqlType)) {
    return undefined;
  }

  // handles both column-level `.primaryKey()` and table-level `primaryKey({ columns: [...] })`
  const primaryKeys = getPrimaryKeys(table);

  return {
    tableName,
    versionKey: found.key,
    versionColumn: found.column,
    isDateVersion: DATE_VERSION_TYPES.has(sqlType),
    primaryKeys,
  };
}

/** Finds the version column by property name first, then by database column name. */
function findVersionColumn(
  columns: Record<string, AnyColumn>,
  fieldName: string,
): { key: string; column: AnyColumn } | undefined {
  if (columns[fieldName]) {
    return { key: fieldName, column: columns[fieldName] };
  }
  const entry = Object.entries(columns).find(([, c]) => c.name === fieldName);
  return entry ? { key: entry[0], column: entry[1] } : undefined;
}

/**
 * Value for the version column on insert: `new Date()` for datetime/timestamp, `1` for numbers.
 */
export function initialVersionValue(info: TableVersionInfo): Date | number {
  return info.isDateVersion ? new Date() : 1;
}

/**
 * Value for the version column on update: `new Date()` for datetime/timestamp,
 * `<column> + 1` (evaluated atomically by the database) for numbers.
 */
export function nextVersionValue(info: TableVersionInfo): Date | SQL {
  return info.isDateVersion ? new Date() : sql`${info.versionColumn} + 1`;
}

/**
 * Collects columns used in `column = value` conditions, joined only by AND.
 * Returns undefined when the condition contains anything else (OR, NOT, IN, <>, raw SQL, ...),
 * because such a condition cannot guarantee that the version is compared by equality.
 *
 * The check walks the structure of the Drizzle `SQL` object (no text parsing):
 * - `eq(column, value)` is `[column, " = ", param]`
 * - `and(a, b, ...)` is `["(", SQL[a, " and ", b, ...], ")"]`
 */
export function collectAndEqualityColumns(where: SQL): AnyColumn[] | undefined {
  const columns: AnyColumn[] = [];
  return collectFromSql(where, columns) ? columns : undefined;
}

function stringChunkText(chunk: unknown): string | undefined {
  return is(chunk, StringChunk) ? chunk.value.join("") : undefined;
}

type SqlChunks = SQL["queryChunks"];

/** `eq(column, value)` is `[column, " = ", param]` */
function isEqualityChunks(chunks: SqlChunks): boolean {
  return (
    chunks.length === 3 &&
    is(chunks[0], Column) &&
    stringChunkText(chunks[1]) === " = " &&
    (is(chunks[2], Param) || is(chunks[2], Placeholder))
  );
}

/** `and(...)` wraps the joined conditions in parentheses: `["(", SQL, ")"]` */
function isParenthesizedChunks(chunks: SqlChunks): boolean {
  return (
    chunks.length === 3 &&
    stringChunkText(chunks[0]) === "(" &&
    is(chunks[1], SQL) &&
    stringChunkText(chunks[2]) === ")"
  );
}

function collectFromSql(node: SQL, columns: AnyColumn[]): boolean {
  // empty string chunks are only template padding
  const chunks = node.queryChunks.filter((c) => stringChunkText(c) !== "");

  if (isEqualityChunks(chunks)) {
    columns.push(chunks[0] as AnyColumn);
    return true;
  }
  if (isParenthesizedChunks(chunks)) {
    return collectFromSql(chunks[1] as SQL, columns);
  }
  // a single nested condition, or conditions separated by " and "
  return chunks.every(
    (c) => stringChunkText(c) === " and " || (is(c, SQL) && collectFromSql(c, columns)),
  );
}

/**
 * Validates that the WHERE condition has equality checks for every primary key column
 * (one or several for a composite key) and for the version column of the table.
 *
 * @throws Error if the condition is missing or does not contain both checks
 */
export function assertVersionedWhere(where: unknown, info: TableVersionInfo): void {
  if (info.primaryKeys.length === 0) {
    throw new Error(
      `Versioning context: table ${info.tableName} must have a primary key for update/delete`,
    );
  }
  const used = where && typeof where === "object" ? collectAndEqualityColumns(where as SQL) : [];
  const hasAllKeys = info.primaryKeys.every(([, column]) => used?.includes(column));
  if (!used || !hasAllKeys || !used.includes(info.versionColumn)) {
    const keys = info.primaryKeys.map(([name]) => `eq(<${name}>, value)`).join(", ");
    throw new Error(
      `Versioning context: where() for table ${info.tableName} must be built only from AND-ed ` +
        `eq() conditions and contain ${keys} and eq(<${info.versionKey}>, version)`,
    );
  }
}
