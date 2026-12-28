// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { AsyncLocalStorage } from "node:async_hooks";
import { AnyColumn, getTableColumns, getTableName, SQL, sql } from "drizzle-orm";
import { MySqlTable } from "drizzle-orm/mysql-core";
import type { ForgeSqlOrmOptions } from "../core/ForgeSQLQueryBuilder";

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
  /** Single primary key (undefined for tables with a composite or missing primary key) */
  primaryKeyName?: string;
  primaryKeyColumn?: AnyColumn;
}

const SUPPORTED_VERSION_TYPES = ["datetime", "timestamp", "int", "number", "decimal"];
const DATE_VERSION_TYPES = ["datetime", "timestamp"];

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
  if (options.disableOptimisticLocking) {
    return undefined;
  }
  const tableName = getTableName(table);
  const versionMetadata = options.additionalMetadata?.[tableName]?.versionField;
  if (!versionMetadata) {
    return undefined;
  }

  const columns = getTableColumns(table) as Record<string, AnyColumn>;
  let versionKey = versionMetadata.fieldName;
  let versionColumn = columns[versionKey];
  if (!versionColumn) {
    const found = Object.entries(columns).find(([, c]) => c.name === versionMetadata.fieldName);
    if (found) {
      [versionKey, versionColumn] = found;
    }
  }
  if (!versionColumn || !versionColumn.notNull) {
    return undefined;
  }
  const sqlType = versionColumn.getSQLType();
  if (!SUPPORTED_VERSION_TYPES.includes(sqlType)) {
    return undefined;
  }

  const primaryKeys = Object.entries(columns).filter(([, c]) => c.primary);
  const [primaryKeyName, primaryKeyColumn] = primaryKeys.length === 1 ? primaryKeys[0] : [];

  return {
    tableName,
    versionKey,
    versionColumn,
    isDateVersion: DATE_VERSION_TYPES.includes(sqlType),
    primaryKeyName,
    primaryKeyColumn,
  };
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
 */
export function collectAndEqualityColumns(where: SQL): AnyColumn[] | undefined {
  const columns: AnyColumn[] = [];
  const text = flattenSql(where, columns);
  const segments = text
    .replace(/[()]/g, " ")
    .split(/\s+and\s+/i)
    .map((s) => s.trim());
  const used: AnyColumn[] = [];
  for (const segment of segments) {
    const match = /^§C(\d+)§\s*=\s*§P§$/.exec(segment);
    if (!match) {
      return undefined;
    }
    used.push(columns[Number(match[1])]);
  }
  return used;
}

function flattenSql(node: unknown, columns: AnyColumn[]): string {
  const chunks = (node as { queryChunks?: unknown[] }).queryChunks ?? [];
  return chunks
    .map((chunk) => {
      const c = chunk as {
        constructor?: { name?: string };
        value?: unknown;
        queryChunks?: unknown;
      };
      if (c?.queryChunks) {
        return flattenSql(c, columns);
      }
      if (c?.constructor?.name === "StringChunk" && Array.isArray(c.value)) {
        return c.value.join("");
      }
      if (typeof (c as { getSQLType?: unknown })?.getSQLType === "function") {
        columns.push(chunk as AnyColumn);
        return `§C${columns.length - 1}§`;
      }
      return "§P§";
    })
    .join("");
}

/**
 * Validates that the WHERE condition has equality checks for both the primary key
 * and the version column of the table.
 *
 * @throws Error if the condition is missing or does not contain both checks
 */
export function assertVersionedWhere(where: unknown, info: TableVersionInfo): void {
  if (!info.primaryKeyColumn) {
    throw new Error(
      `Versioning context: table ${info.tableName} must have exactly one primary key for update/delete`,
    );
  }
  const used = where && typeof where === "object" ? collectAndEqualityColumns(where as SQL) : [];
  const hasPk = used?.includes(info.primaryKeyColumn);
  const hasVersion = used?.includes(info.versionColumn);
  if (!used || !hasPk || !hasVersion) {
    throw new Error(
      `Versioning context: where() for table ${info.tableName} must be built only from AND-ed ` +
        `eq() conditions and contain both eq(<${info.primaryKeyName}>, id) and eq(<${info.versionKey}>, version)`,
    );
  }
}
