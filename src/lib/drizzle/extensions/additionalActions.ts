// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

// qlty-ignore: +qlty:file-complexity
/* eslint-disable @typescript-eslint/no-explicit-any --
 * Drizzle ORM extension internals: this file augments Drizzle's
 * MySqlRemoteDatabase prototype with cache-aware select/insert/update/delete
 * variants. Reproducing the exact 9+ generic chain of MySqlSelectBase /
 * MySqlInsertBuilder / MySqlUpdateBuilder for every wrapper would tightly
 * couple us to private Drizzle types. The `any`s here are deliberate at the
 * Drizzle/ORM boundary; tightening would not improve runtime safety.
 */
import {
  MySqlRawQueryResult,
  MySqlRemoteDatabase,
  MySqlRemotePreparedQueryHKT,
  MySqlRemoteQueryResultHKT,
} from "drizzle-orm/mysql-proxy";

import { SelectedFields } from "drizzle-orm/mysql-core/query-builders/select.types";
import {
  applyFromDriverTransform,
  ForgeSqlOrmOptions,
  mapSelectFieldsWithAlias,
  SelectFromReturnType,
} from "../../..";
import { MySqlSelectBase, MySqlSelectBuilder } from "drizzle-orm/mysql-core";
import { MySqlTable } from "drizzle-orm/mysql-core/table";
import {
  MySqlDeleteBase,
  MySqlInsertBuilder,
  MySqlUpdateBuilder,
} from "drizzle-orm/mysql-core/query-builders";
import { clearCache, getFromCache, setCacheResult } from "../../../utils/cacheUtils";
import {
  assertVersionedWhere,
  cacheApplicationContext,
  evictLocalCacheQuery,
  getQueryLocalCacheQuery,
  initialVersionValue,
  nextVersionValue,
  OptimisticLockingError,
  resolveTableVersionInfo,
  saveQueryLocalCacheQuery,
  saveTableIfInsideCacheContext,
  TableVersionInfo,
  versioningApplicationContext,
} from "../../../utils";
import { isSQLWrapper, SQLWrapper } from "drizzle-orm/sql/sql";
import type { MySqlQueryResultKind } from "drizzle-orm/mysql-core/session";
import { getTableColumns, Query, SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core/dialect";
import {
  GetSelectTableName,
  GetSelectTableSelection,
  SelectResultField,
} from "drizzle-orm/query-builders/select.types";

// ============================================================================
// TYPES AND INTERFACES
// ============================================================================

/**
 * Base interface for query builders that can be executed
 */
interface QueryBuilder {
  execute: (...args: any[]) => Promise<any>;
  then?: (onfulfilled?: any, onrejected?: any) => Promise<any>;
  toSQL?: () => any;
}

/**
 * Error codes that should not trigger cache clearing
 */
const NON_CACHE_CLEARING_ERROR_CODES = ["VALIDATION_ERROR", "CONSTRAINT_ERROR"] as const;

/**
 * Error codes that should trigger cache clearing
 */
const CACHE_CLEARING_ERROR_CODES = ["DEADLOCK", "LOCK_WAIT_TIMEOUT", "CONNECTION_ERROR"] as const;

/**
 * Error message patterns that should not trigger cache clearing
 */
const NON_CACHE_CLEARING_PATTERNS = [/validation/i, /constraint/i] as const;

/**
 * Error message patterns that should trigger cache clearing
 */
const CACHE_CLEARING_PATTERNS = [/timeout/i, /connection/i] as const;

// ============================================================================
// CACHE MANAGEMENT UTILITIES
// ============================================================================

/**
 * Determines whether cache should be cleared based on the error type.
 * Only clears cache for errors that might indicate data consistency issues.
 *
 * @param error - The error that occurred during query execution
 * @returns true if cache should be cleared, false otherwise
 */
function shouldClearCacheOnError(error: any): boolean {
  // Don't clear cache for client-side errors (validation, etc.)
  if (error?.code && NON_CACHE_CLEARING_ERROR_CODES.includes(error.code)) {
    return false;
  }

  if (
    error?.message &&
    NON_CACHE_CLEARING_PATTERNS.some((pattern) => pattern.test(error.message))
  ) {
    return false;
  }

  // Clear cache for database-level errors that might affect data consistency
  if (error?.code && CACHE_CLEARING_ERROR_CODES.includes(error.code)) {
    return true;
  }

  if (error?.message && CACHE_CLEARING_PATTERNS.some((pattern) => pattern.test(error.message))) {
    return true;
  }

  // For unknown errors, be conservative and clear cache
  return true;
}

// ============================================================================
// EXPORTED TYPES
// ============================================================================

/**
 * Type for select queries with field aliasing
 */
export type SelectAliasedType = <TSelection extends SelectedFields>(
  fields: TSelection,
) => MySqlSelectBuilder<TSelection, MySqlRemotePreparedQueryHKT>;

/**
 * Type for select distinct queries with field aliasing
 */
export type SelectAliasedDistinctType = <TSelection extends SelectedFields>(
  fields: TSelection,
) => MySqlSelectBuilder<TSelection, MySqlRemotePreparedQueryHKT>;

/**
 * Type for select queries with field aliasing and caching
 */
export type SelectAliasedCacheableType = <TSelection extends SelectedFields>(
  fields: TSelection,
  cacheTtl?: number,
) => MySqlSelectBuilder<TSelection, MySqlRemotePreparedQueryHKT>;

/**
 * Type for select distinct queries with field aliasing and caching
 */
export type SelectAliasedDistinctCacheableType = <TSelection extends SelectedFields>(
  fields: TSelection,
  cacheTtl?: number,
) => MySqlSelectBuilder<TSelection, MySqlRemotePreparedQueryHKT>;

/**
 * Type for select queries from table with field aliasing
 */
export type SelectAllFromAliasedType = <T extends MySqlTable>(
  table: T,
) => MySqlSelectBase<
  GetSelectTableName<T>,
  GetSelectTableSelection<T>,
  "single",
  MySqlRemotePreparedQueryHKT,
  GetSelectTableName<T> extends string ? Record<string & GetSelectTableName<T>, "not-null"> : {},
  false,
  never,
  {
    [
      K in keyof {
        [Key in keyof GetSelectTableSelection<T>]: SelectResultField<
          GetSelectTableSelection<T>[Key]
        >;
      }
    ]: {
      [Key in keyof GetSelectTableSelection<T>]: SelectResultField<GetSelectTableSelection<T>[Key]>;
    }[K];
  }[],
  any
>;

/**
 * Type for select distinct queries from table with field aliasing
 */
export type SelectAllDistinctFromAliasedType = <T extends MySqlTable>(
  table: T,
) => MySqlSelectBase<
  GetSelectTableName<T>,
  GetSelectTableSelection<T>,
  "single",
  MySqlRemotePreparedQueryHKT,
  GetSelectTableName<T> extends string ? Record<string & GetSelectTableName<T>, "not-null"> : {},
  false,
  never,
  {
    [
      K in keyof {
        [Key in keyof GetSelectTableSelection<T>]: SelectResultField<
          GetSelectTableSelection<T>[Key]
        >;
      }
    ]: {
      [Key in keyof GetSelectTableSelection<T>]: SelectResultField<GetSelectTableSelection<T>[Key]>;
    }[K];
  }[],
  any
>;

/**
 * Type for select queries from table with field aliasing and caching
 */
export type SelectAllFromCacheableAliasedType = <T extends MySqlTable>(
  table: T,
  cacheTtl?: number,
) => MySqlSelectBase<
  GetSelectTableName<T>,
  GetSelectTableSelection<T>,
  "single",
  MySqlRemotePreparedQueryHKT,
  GetSelectTableName<T> extends string ? Record<string & GetSelectTableName<T>, "not-null"> : {},
  false,
  never,
  {
    [
      K in keyof {
        [Key in keyof GetSelectTableSelection<T>]: SelectResultField<
          GetSelectTableSelection<T>[Key]
        >;
      }
    ]: {
      [Key in keyof GetSelectTableSelection<T>]: SelectResultField<GetSelectTableSelection<T>[Key]>;
    }[K];
  }[],
  any
>;

/**
 * Type for select distinct queries from table with field aliasing and caching
 */
export type SelectAllDistinctFromCacheableAliasedType = <T extends MySqlTable>(
  table: T,
  cacheTtl?: number,
) => MySqlSelectBase<
  GetSelectTableName<T>,
  GetSelectTableSelection<T>,
  "single",
  MySqlRemotePreparedQueryHKT,
  GetSelectTableName<T> extends string ? Record<string & GetSelectTableName<T>, "not-null"> : {},
  false,
  never,
  {
    [
      K in keyof {
        [Key in keyof GetSelectTableSelection<T>]: SelectResultField<
          GetSelectTableSelection<T>[Key]
        >;
      }
    ]: {
      [Key in keyof GetSelectTableSelection<T>]: SelectResultField<GetSelectTableSelection<T>[Key]>;
    }[K];
  }[],
  any
>;

/**
 * Type for executing raw SQL queries with local cache
 */
export type ExecuteQuery = <T>(
  query: SQLWrapper | string,
) => Promise<MySqlQueryResultKind<MySqlRemoteQueryResultHKT, T>>;

/**
 * Type for executing raw SQL queries with local and global cache
 */
export type ExecuteQueryCacheable = <T>(
  query: SQLWrapper | string,
  cacheTtl?: number,
) => Promise<MySqlQueryResultKind<MySqlRemoteQueryResultHKT, T>>;

/**
 * Type for insert operations with cache eviction
 */
export type InsertAndEvictCacheType = <TTable extends MySqlTable>(
  table: TTable,
) => MySqlInsertBuilder<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT>;

/**
 * Type for update operations with cache eviction
 */
export type UpdateAndEvictCacheType = <TTable extends MySqlTable>(
  table: TTable,
) => MySqlUpdateBuilder<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT>;

/**
 * Type for delete operations with cache eviction
 */
export type DeleteAndEvictCacheType = <TTable extends MySqlTable>(
  table: TTable,
) => MySqlDeleteBase<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT>;

/**
 * Handles successful query execution with cache management.
 *
 * @param rows - Query result rows
 * @param onfulfilled - Success callback
 * @param table - The table being modified
 * @param options - ForgeSQL ORM options
 * @param isCached - Whether to clear cache immediately
 * @returns Promise with result
 */
async function handleSuccessfulExecution(
  rows: unknown[],
  onfulfilled: any,
  table: MySqlTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
): Promise<any> {
  try {
    await evictLocalCacheQuery(table, options);
    await saveTableIfInsideCacheContext(table);
    if (isCached && !cacheApplicationContext.getStore()) {
      await clearCache(table, options);
    }
    const result = onfulfilled ? onfulfilled(rows) : rows;
    return result;
  } catch (error) {
    // Only clear cache for certain types of errors
    if (shouldClearCacheOnError(error)) {
      await evictLocalCacheQuery(table, options);
      if (isCached) {
        await clearCache(table, options).catch((e) => {
          // eslint-disable-next-line no-console
          console.warn("Ignore cache clear errors", e);
        });
      } else {
        await saveTableIfInsideCacheContext(table);
      }
    }
    throw error;
  }
}

/**
 * Handles a failed execution. After an optimistic locking conflict the record was changed by someone
 * else, so cached reads of the table are stale: evict them before the caller reloads the record.
 */
async function handleFailedExecution(
  error: unknown,
  onrejected: ((reason: unknown) => unknown) | null | undefined,
  table: MySqlTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
): Promise<unknown> {
  if (error instanceof OptimisticLockingError) {
    await evictLocalCacheQuery(table, options);
    if (isCached) {
      await clearCache(table, options).catch((e) => {
        // eslint-disable-next-line no-console
        console.warn("Ignore cache clear errors", e);
      });
    } else {
      await saveTableIfInsideCacheContext(table);
    }
  }
  if (onrejected) {
    return onrejected(error);
  }
  throw error;
}

/**
 * Configuration for function call handling.
 */
interface FunctionCallConfig {
  value: Function;
  target: any;
  args: any[];
  table: MySqlTable;
  options: ForgeSqlOrmOptions;
  isCached: boolean;
}

/**
 * Handles function calls on the wrapped builder.
 *
 * @param config - Configuration for function call handling
 * @returns Function result or wrapped builder
 */
function handleFunctionCall(config: FunctionCallConfig): any {
  const { value, target, args, table, options, isCached } = config;
  const result = value.apply(target, args);
  if (typeof result === "object" && result !== null && ("execute" in result || result === target)) {
    return wrapCacheEvictBuilder(result as QueryBuilder, table, options, isCached);
  }
  return result;
}

const CACHED_PROMISE_PROPS = new Set<string | symbol>(["then", "execute", "catch", "finally"]);

/**
 * `execute` exists only on a builder that can be executed (an insert has no execute before values()).
 * then/catch/finally only on a query promise: a prepared query has execute() but must not run when awaited.
 */
function isCachedPromiseProp(
  target: { execute?: unknown; then?: unknown },
  prop: string | symbol,
): boolean {
  if (!CACHED_PROMISE_PROPS.has(prop) || typeof target.execute !== "function") {
    return false;
  }
  return prop === "execute" || typeof target.then === "function";
}

/** Executes the builder and applies the cache handling to the result or to the failure */
type Fulfilled = ((value: unknown) => unknown) | null;
type Rejected = ((reason: unknown) => unknown) | null;

function createCachedRun(
  target: { execute: (...args: unknown[]) => Promise<unknown[]> },
  table: MySqlTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
) {
  return (executeArgs: unknown[], onfulfilled?: Fulfilled, onrejected?: Rejected) =>
    target.execute(...executeArgs).then(
      (rows: unknown[]) => handleSuccessfulExecution(rows, onfulfilled, table, options, isCached),
      (error: unknown) => handleFailedExecution(error, onrejected, table, options, isCached),
    );
}

/**
 * then/execute/catch/finally all run the query with the same cache handling, so that an explicit
 * `execute()` or `.catch()` has the same cache effects as awaiting the builder.
 * Returns undefined for any other property, and for objects that cannot be executed.
 */
function createCachedPromiseMethod(
  target: QueryBuilder,
  prop: string | symbol,
  table: MySqlTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
) {
  if (!isCachedPromiseProp(target, prop)) {
    return undefined;
  }
  const run = createCachedRun(target, table, options, isCached);
  if (prop === "then") {
    return (onfulfilled?: Fulfilled, onrejected?: Rejected) => run([], onfulfilled, onrejected);
  }
  if (prop === "execute") {
    // forward the arguments, e.g. values of sql.placeholder()
    return (...executeArgs: unknown[]) => run(executeArgs);
  }
  if (prop === "catch") {
    return (onrejected?: Rejected) => run([]).catch(onrejected);
  }
  return (onfinally?: (() => void) | null) => run([]).finally(onfinally);
}

/**
 * Wraps a query builder with cache eviction functionality.
 * Automatically clears cache after successful execution of insert/update/delete operations.
 *
 * @param rawBuilder - The original query builder to wrap
 * @param table - The table being modified (used for cache eviction)
 * @param options - ForgeSQL ORM options including cache configuration
 * @param isCached - Whether to clear cache immediately
 * @returns Wrapped query builder with cache eviction
 */
const wrapCacheEvictBuilder = <TTable extends MySqlTable>(
  rawBuilder: QueryBuilder,
  table: TTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
): QueryBuilder => {
  return new Proxy(rawBuilder, {
    get(target, prop, receiver) {
      const promiseMethod = createCachedPromiseMethod(target, prop, table, options, isCached);
      if (promiseMethod) {
        return promiseMethod;
      }

      const value = Reflect.get(target, prop, receiver);

      if (typeof value === "function") {
        return (...args: any[]) =>
          handleFunctionCall({
            value,
            target,
            args,
            table,
            options,
            isCached,
          });
      }

      return value;
    },
  });
};

/**
 * Creates a query builder with cache eviction wrapper.
 * Generic helper to reduce duplication between insert/update/delete builders.
 */
function createCacheEvictBuilder<TTable extends MySqlTable, TBuilder>(
  builder: QueryBuilder,
  table: TTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
): TBuilder {
  return wrapCacheEvictBuilder(builder, table, options, isCached) as unknown as TBuilder;
}

/**
 * Wraps a modify builder (insert/update/delete) with optimistic locking.
 * Used only inside a versioning context for tables that have a version field configured:
 * - insert: sets the initial version (and bumps it in onDuplicateKeyUpdate)
 * - update: bumps the version in set() unless it is given explicitly; where() must contain eq(primaryKey) and eq(version)
 * - delete: where() must contain eq(primaryKey) and eq(version)
 * - update/delete: throws if no row was affected (the record was modified concurrently)
 */
type VersioningKind = "insert" | "update" | "delete";

/** A Drizzle builder (or prepared query) that the proxies handle dynamically */
interface DynamicBuilder {
  execute?: (...args: unknown[]) => Promise<unknown>;
  then?: (...args: unknown[]) => unknown;
  config?: { where?: SQL };
  [key: string | symbol]: unknown;
}

/** An object argument of set() / values() / onDuplicateKeyUpdate() */
type RowArg = Record<string, unknown>;

type ArgsTransformer = (info: TableVersionInfo, args: unknown[]) => unknown[];

/** update().set(): bump the version unless it is given explicitly (e.g. computed by updateById) */
const transformUpdateSet: ArgsTransformer = (info, args) => {
  const row: RowArg = { ...(args[0] as RowArg) };
  if (row[info.versionKey] !== undefined) {
    return args;
  }
  row[info.versionKey] = nextVersionValue(info);
  return [row];
};

/** insert().values(): initialize the version of every inserted row */
const transformInsertValues: ArgsTransformer = (info, args) => {
  const withInitialVersion = (value: unknown) => ({
    ...(value as RowArg),
    [info.versionKey]: initialVersionValue(info),
  });
  const values = args[0];
  return [Array.isArray(values) ? values.map(withInitialVersion) : withInitialVersion(values)];
};

/** insert().onDuplicateKeyUpdate(): bump the version unless it is given explicitly */
const transformInsertDuplicate: ArgsTransformer = (info, args) => {
  const arg = args[0] as { set?: RowArg } | undefined;
  const set = arg?.set ?? {};
  return [
    set[info.versionKey] !== undefined
      ? arg
      : { ...arg, set: { ...set, [info.versionKey]: nextVersionValue(info) } },
  ];
};

/** insert().select(): the version column cannot be initialized for INSERT ... SELECT */
const rejectInsertSelect: ArgsTransformer = (info) => {
  throw new Error(
    `Versioning context: insert().select() is not supported for table ${info.tableName} because ` +
      `its version cannot be initialized; use insert().values(...) instead`,
  );
};

const ARGS_TRANSFORMERS: Record<string, ArgsTransformer> = {
  "insert.select": rejectInsertSelect,
  "update.set": transformUpdateSet,
  "insert.values": transformInsertValues,
  "insert.onDuplicateKeyUpdate": transformInsertDuplicate,
};

function transformVersioningArgs(
  info: TableVersionInfo,
  kind: VersioningKind,
  prop: string | symbol,
  args: unknown[],
): unknown[] {
  const transformer = typeof prop === "string" ? ARGS_TRANSFORMERS[`${kind}.${prop}`] : undefined;
  return transformer ? transformer(info, args) : args;
}

/** What a wrapped builder needs to know: the table and the kind of statement */
interface VersioningBuilderState {
  info: TableVersionInfo;
  kind: VersioningKind;
  /** true for the object returned by `prepare()`: its where() was already validated at prepare time */
  prepared?: boolean;
}

/**
 * execute(): for update/delete validates the where() that is set on the builder at execution time
 * and fails when no row was affected.
 */
function createVersionedExecute(
  target: DynamicBuilder,
  { info, kind, prepared }: VersioningBuilderState,
) {
  return async (...args: unknown[]) => {
    const execute = getExecute(target, info);
    if (kind === "insert") {
      return execute(...args);
    }
    if (!prepared) {
      assertVersionedWhere(target.config?.where, info);
    }
    const result = await execute(...args);
    assertRowAffected(result, info);
    return result;
  };
}

/** The builder's own execute(), bound to the builder */
function getExecute(target: DynamicBuilder, info: TableVersionInfo) {
  const execute = target.execute;
  if (!execute) {
    throw new Error(`Versioning context: ${info.tableName} builder cannot be executed`);
  }
  return (...args: unknown[]) => execute.apply(target, args);
}

/** update/delete that touched no row means the record was changed (or removed) concurrently */
function assertRowAffected(result: unknown, info: TableVersionInfo): void {
  const header = (result as { affectedRows?: number }[] | undefined)?.[0];
  if (header?.affectedRows === 0) {
    throw new OptimisticLockingError(info.tableName);
  }
}

/**
 * then/catch/finally must run the checked execute, not the raw builder's own execution.
 * Returns undefined for any other property, and for objects that cannot be executed
 * (so they do not turn into thenables).
 */
function createVersionedPromiseMethod(
  target: DynamicBuilder,
  state: VersioningBuilderState,
  prop: string | symbol,
) {
  if (state.prepared || typeof target.execute !== "function" || typeof target.then !== "function") {
    return undefined;
  }
  const run = () => createVersionedExecute(target, state)();
  switch (prop) {
    case "then":
      return (onFulfilled?: Fulfilled, onRejected?: Rejected) =>
        run().then(onFulfilled, onRejected);
    case "catch":
      return (onRejected?: Rejected) => run().catch(onRejected);
    case "finally":
      return (onFinally?: (() => void) | null) => run().finally(onFinally);
    default:
      return undefined;
  }
}

function isBuilder(value: unknown): value is DynamicBuilder {
  return typeof value === "object" && value !== null && "execute" in value;
}

/** where() is validated when it is set; a prepared query has no builder config, so it is validated on prepare() */
function checkBeforeVersionedCall(
  target: DynamicBuilder,
  prop: string | symbol,
  args: unknown[],
  { info, kind }: VersioningBuilderState,
): void {
  if (kind === "insert") {
    return;
  }
  if (prop === "where") {
    assertVersionedWhere(args[0], info);
  } else if (prop === "prepare") {
    assertVersionedWhere(target.config?.where, info);
  }
}

/** Wraps a builder method: validates where(), transforms arguments, re-wraps the returned builder */
function createVersionedMethod(
  target: DynamicBuilder,
  method: (...args: unknown[]) => unknown,
  prop: string | symbol,
  state: VersioningBuilderState,
  self: unknown,
) {
  const isPrepare = prop === "prepare" && state.kind !== "insert";
  return (...args: unknown[]) => {
    checkBeforeVersionedCall(target, prop, args, state);
    const result = method.apply(
      target,
      transformVersioningArgs(state.info, state.kind, prop, args),
    );
    if (result === target) {
      // fluent method that returns the builder itself (e.g. insert().ignore()): keep the same proxy
      return self;
    }
    if (!isBuilder(result)) {
      return result;
    }
    return wrapVersioningBuilder(result, isPrepare ? { ...state, prepared: true } : state);
  };
}

function resolveVersionedMember(
  target: DynamicBuilder,
  prop: string | symbol,
  receiver: unknown,
  state: VersioningBuilderState,
  self: unknown,
) {
  if (prop === "execute") {
    return createVersionedExecute(target, state);
  }
  const promiseMethod = createVersionedPromiseMethod(target, state, prop);
  if (promiseMethod) {
    return promiseMethod;
  }
  const value: unknown = Reflect.get(target, prop, receiver);
  return typeof value === "function"
    ? createVersionedMethod(target, value as (...args: unknown[]) => unknown, prop, state, self)
    : value;
}

function wrapVersioningBuilder<TBuilder extends object>(
  rawBuilder: TBuilder,
  state: VersioningBuilderState,
): TBuilder {
  // fluent methods return this proxy itself, not the receiver (which may be an outer cache proxy)
  const proxy: TBuilder = new Proxy(rawBuilder, {
    get: (target, prop, receiver) =>
      resolveVersionedMember(target as DynamicBuilder, prop, receiver, state, proxy),
  });
  return proxy;
}

/**
 * Applies versioning to the builder only inside a versioning context and only for tables
 * with a configured version field. Otherwise returns the builder untouched.
 */
/**
 * The original Drizzle `insert` / `update` / `delete` of a database, before they are replaced by the
 * versioning-aware ones. The cache-aware builders start from these to avoid wrapping a builder twice.
 */
type RawModifyBuilders = Pick<
  MySqlRemoteDatabase<Record<string, unknown>>,
  "insert" | "update" | "delete" | "with"
>;

const rawModifyBuilders = new WeakMap<object, RawModifyBuilders>();

function applyVersioningIfNeeded<TBuilder extends object, TTable extends MySqlTable>(
  builder: TBuilder,
  table: TTable,
  options: ForgeSqlOrmOptions,
  kind: VersioningKind,
): TBuilder {
  if (!versioningApplicationContext.getStore()) {
    return builder;
  }
  const info = resolveTableVersionInfo(table, options);
  return info ? wrapVersioningBuilder(builder, { info, kind }) : builder;
}

/**
 * Creates an insert query builder that automatically evicts cache after execution.
 *
 * @param db - The database instance
 * @param table - The table to insert into
 * @param options - ForgeSQL ORM options
 * @returns Insert query builder with cache eviction
 */
function insertAndEvictCacheBuilder<TTable extends MySqlTable>(
  db: RawModifyBuilders,
  table: TTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
): MySqlInsertBuilder<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT> {
  const builder = applyVersioningIfNeeded(db.insert(table), table, options, "insert");
  return createCacheEvictBuilder<
    TTable,
    MySqlInsertBuilder<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT>
  >(builder as unknown as QueryBuilder, table, options, isCached);
}

/**
 * Creates an update query builder that automatically evicts cache after execution.
 *
 * @param db - The database instance
 * @param table - The table to update
 * @param options - ForgeSQL ORM options
 * @returns Update query builder with cache eviction
 */
function updateAndEvictCacheBuilder<TTable extends MySqlTable>(
  db: RawModifyBuilders,
  table: TTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
): MySqlUpdateBuilder<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT> {
  const builder = applyVersioningIfNeeded(db.update(table), table, options, "update");
  return createCacheEvictBuilder<
    TTable,
    MySqlUpdateBuilder<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT>
  >(builder as unknown as QueryBuilder, table, options, isCached);
}

/**
 * Creates a delete query builder that automatically evicts cache after execution.
 *
 * @param db - The database instance
 * @param table - The table to delete from
 * @param options - ForgeSQL ORM options
 * @returns Delete query builder with cache eviction
 */
function deleteAndEvictCacheBuilder<TTable extends MySqlTable>(
  db: RawModifyBuilders,
  table: TTable,
  options: ForgeSqlOrmOptions,
  isCached: boolean,
): MySqlDeleteBase<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT> {
  const builder = applyVersioningIfNeeded(db.delete(table), table, options, "delete");
  return createCacheEvictBuilder<
    TTable,
    MySqlDeleteBase<TTable, MySqlRemoteQueryResultHKT, MySqlRemotePreparedQueryHKT>
  >(builder as unknown as QueryBuilder, table, options, isCached);
}

/**
 * Configuration for cached query handling.
 */
interface CachedQueryConfig {
  target: any;
  options: ForgeSqlOrmOptions;
  cacheTtl: number;
  selections: any;
  aliasMap: any;
  onfulfilled?: any;
  onrejected?: any;
}

/**
 * Handles cached query execution with proper error handling.
 *
 * @param config - Configuration for cached query handling
 * @returns Promise with cached result
 */
async function handleCachedQuery(config: CachedQueryConfig): Promise<any> {
  const { target, options, cacheTtl, selections, aliasMap, onfulfilled, onrejected } = config;
  try {
    const localCached = await getQueryLocalCacheQuery(target, options);
    if (localCached) {
      return onfulfilled ? onfulfilled(localCached) : localCached;
    }
    const cacheResult = await getFromCache(target, options);
    if (cacheResult) {
      return onfulfilled ? onfulfilled(cacheResult) : cacheResult;
    }
    const rows = await target.execute();
    const transformed = applyFromDriverTransform(rows, selections, aliasMap);
    await saveQueryLocalCacheQuery(target, transformed, options);
    await setCacheResult(target, options, transformed, cacheTtl).catch((cacheError) => {
      // Log cache error but don't fail the query
      // eslint-disable-next-line no-console
      console.warn("Cache set error:", cacheError);
    });

    return onfulfilled ? onfulfilled(transformed) : transformed;
  } catch (error) {
    if (onrejected) {
      return onrejected(error);
    }
    throw error;
  }
}

/**
 * Configuration for non-cached query handling.
 */
interface NonCachedQueryConfig {
  target: any;
  options: any;
  selections: any;
  aliasMap: any;
  onfulfilled?: any;
  onrejected?: any;
}

/**
 * Handles non-cached query execution.
 *
 * @param config - Configuration for non-cached query handling
 * @returns Promise with transformed result
 */
async function handleNonCachedQuery(config: NonCachedQueryConfig): Promise<any> {
  const { target, options, selections, aliasMap, onfulfilled, onrejected } = config;
  try {
    const localCached = await getQueryLocalCacheQuery(target, options);
    if (localCached) {
      return onfulfilled ? onfulfilled(localCached) : localCached;
    }
    const rows = await target.execute();
    const transformed = applyFromDriverTransform(rows, selections, aliasMap);
    await saveQueryLocalCacheQuery(target, transformed, options);
    return onfulfilled ? onfulfilled(transformed) : transformed;
  } catch (error) {
    if (onrejected) {
      return onrejected(error);
    }
    throw error;
  }
}

/**
 * Creates a select query builder with field aliasing and optional caching support.
 *
 * @param db - The database instance
 * @param fields - The fields to select with aliases
 * @param selectFn - Function to create the base select query
 * @param useCache - Whether to enable caching for this query
 * @param options - ForgeSQL ORM options
 * @param cacheTtl - Optional cache TTL override
 * @returns Select query builder with aliasing and optional caching
 */
/**
 * Creates a catch handler for Promise-like objects
 */
function createCatchHandler(receiver: any): (onrejected: any) => Promise<any> {
  return (onrejected: any) => receiver.then(undefined, onrejected);
}

/**
 * Creates a finally handler for Promise-like objects
 */
function createFinallyHandler(receiver: any): (onfinally: any) => Promise<any> {
  return (onfinally: any) => {
    const handleFinally = (value: any) => Promise.resolve(value).finally(onfinally);
    const handleReject = (reason: any) => Promise.reject(reason).finally(onfinally);
    return receiver.then(handleFinally, handleReject);
  };
}

/**
 * Creates a then handler for cached queries
 */
function createCachedThenHandler(
  target: any,
  options: ForgeSqlOrmOptions,
  cacheTtl: number | undefined,
  selections: any,
  aliasMap: any,
): (onfulfilled?: any, onrejected?: any) => Promise<any> {
  return (onfulfilled?: any, onrejected?: any) => {
    const ttl = cacheTtl ?? options.cacheTTL ?? 120;
    return handleCachedQuery({
      target,
      options,
      cacheTtl: ttl,
      selections,
      aliasMap,
      onfulfilled,
      onrejected,
    });
  };
}

/**
 * Creates a then handler for non-cached queries
 */
function createNonCachedThenHandler(
  target: any,
  options: ForgeSqlOrmOptions,
  selections: any,
  aliasMap: any,
): (onfulfilled?: any, onrejected?: any) => Promise<any> {
  return (onfulfilled?: any, onrejected?: any) => {
    return handleNonCachedQuery({
      target,
      options,
      selections,
      aliasMap,
      onfulfilled,
      onrejected,
    });
  };
}

/**
 * Creates an execute handler that transforms results
 */
function createExecuteHandler(
  target: any,
  selections: any,
  aliasMap: any,
): (...args: any[]) => Promise<any> {
  return async (...args: any[]) => {
    const rows = await target.execute(...args);
    return applyFromDriverTransform(rows, selections, aliasMap);
  };
}

/**
 * Creates a function call handler that wraps results
 */
function createFunctionCallHandler(
  value: Function,
  target: any,
  wrapBuilder: (rawBuilder: any) => any,
): (...args: any[]) => any {
  return (...args: any[]) => {
    const result = value.apply(target, args);
    if (typeof result === "object" && result !== null && "execute" in result) {
      return wrapBuilder(result);
    }
    return result;
  };
}

/**
 * Creates a select query builder with field aliasing and optional caching support.
 *
 * @param db - The database instance
 * @param fields - The fields to select with aliases
 * @param selectFn - Function to create the base select query
 * @param useCache - Whether to enable caching for this query
 * @param options - ForgeSQL ORM options
 * @param cacheTtl - Optional cache TTL override
 * @returns Select query builder with aliasing and optional caching
 */
/**
 * Configuration for aliased select proxy handler.
 */
interface AliasedSelectProxyConfig {
  selections: any;
  aliasMap: any;
  useCache: boolean;
  options: ForgeSqlOrmOptions;
  cacheTtl: number | undefined;
  wrapBuilder: (rawBuilder: any) => any;
}

/**
 * Creates a Proxy handler for aliased select builders.
 */
function createAliasedSelectProxyHandler(config: AliasedSelectProxyConfig) {
  const { selections, aliasMap, useCache, options, cacheTtl, wrapBuilder } = config;
  return {
    get(target: any, prop: string | symbol, receiver: any) {
      // Handle 'then' separately to avoid thenable object issues
      if (prop === "then") {
        return useCache
          ? createCachedThenHandler(target, options, cacheTtl, selections, aliasMap)
          : createNonCachedThenHandler(target, options, selections, aliasMap);
      }

      // Handle other special properties with a map
      const specialHandlers: Record<string | symbol, () => any> = {
        execute: () => createExecuteHandler(target, selections, aliasMap),
        catch: () => createCatchHandler(receiver),
        finally: () => createFinallyHandler(receiver),
      };

      if (prop in specialHandlers) {
        return specialHandlers[prop]();
      }

      const value = Reflect.get(target, prop, receiver);

      if (typeof value === "function") {
        return createFunctionCallHandler(value, target, wrapBuilder);
      }

      return value;
    },
  };
}

/**
 * Configuration for creating aliased select builder.
 */
interface AliasedSelectBuilderConfig<TSelection extends SelectedFields> {
  db: MySqlRemoteDatabase<any>;
  fields: TSelection;
  selectFn: (selections: any) => MySqlSelectBuilder<TSelection, MySqlRemotePreparedQueryHKT>;
  useCache: boolean;
  options: ForgeSqlOrmOptions;
  cacheTtl?: number;
}

function createAliasedSelectBuilder<TSelection extends SelectedFields>(
  config: AliasedSelectBuilderConfig<TSelection>,
): MySqlSelectBuilder<TSelection, MySqlRemotePreparedQueryHKT> {
  const { fields, selectFn, useCache, options, cacheTtl } = config;
  const { selections, aliasMap } = mapSelectFieldsWithAlias(fields);
  const builder = selectFn(selections);

  const wrapBuilder = (rawBuilder: any): any => {
    const handler = createAliasedSelectProxyHandler({
      selections,
      aliasMap,
      useCache,
      options,
      cacheTtl,
      wrapBuilder,
    });
    return new Proxy(rawBuilder, handler);
  };

  return wrapBuilder(builder);
}

// ============================================================================
// CONFIGURATION AND CONSTANTS
// ============================================================================

/**
 * Default options for ForgeSQL ORM
 */
const DEFAULT_OPTIONS: ForgeSqlOrmOptions = {
  logRawSqlQuery: false,
  disableOptimisticLocking: false,
  cacheTTL: 120,
  cacheWrapTable: true,
} as const;

// ============================================================================
// QUERY BUILDER FACTORIES
// ============================================================================

/**
 * Creates a raw SQL query executor with caching support
 */
function createRawQueryExecutor(
  db: MySqlRemoteDatabase<any>,
  options: ForgeSqlOrmOptions,
  useGlobalCache: boolean = false,
) {
  return async function <T extends { [column: string]: any }>(
    query: SQLWrapper | string,
    cacheTtl?: number,
  ): Promise<MySqlRawQueryResult> {
    let sql: Query;

    if (isSQLWrapper(query)) {
      const dialect = (db as unknown as { dialect: MySqlDialect }).dialect;
      sql = dialect.sqlToQuery(query as SQL);
    } else {
      sql = {
        sql: query,
        params: [],
      };
    }

    // Check local cache first
    const localCacheResult = await getQueryLocalCacheQuery(sql, options);
    if (localCacheResult) {
      return localCacheResult as MySqlRawQueryResult;
    }

    // Check global cache if enabled
    if (useGlobalCache) {
      const cacheResult = await getFromCache({ toSQL: () => sql }, options);
      if (cacheResult) {
        return cacheResult as MySqlRawQueryResult;
      }
    }

    // Execute query
    const results = await db.execute<T>(query);

    // Save to local cache
    await saveQueryLocalCacheQuery(sql, results, options);

    // Save to global cache if enabled
    if (useGlobalCache) {
      await setCacheResult(
        { toSQL: () => sql },
        options,
        results,
        cacheTtl ?? options.cacheTTL ?? 120,
      );
    }

    return results;
  };
}

// ============================================================================
// HELPER FUNCTIONS FOR PATCHING
// ============================================================================

/**
 * Sets up select methods with field aliasing.
 */
function setupSelectAliasedMethods(
  db: MySqlRemoteDatabase<any>,
  newOptions: ForgeSqlOrmOptions,
): void {
  // Select aliased without cache
  db.selectAliased = function <TSelection extends SelectedFields>(fields: TSelection) {
    return createAliasedSelectBuilder({
      db,
      fields,
      selectFn: (selections) => db.select(selections),
      useCache: false,
      options: newOptions,
    });
  };

  // Select aliased with cache
  db.selectAliasedCacheable = function <TSelection extends SelectedFields>(
    fields: TSelection,
    cacheTtl?: number,
  ) {
    return createAliasedSelectBuilder({
      db,
      fields,
      selectFn: (selections) => db.select(selections),
      useCache: true,
      options: newOptions,
      cacheTtl,
    });
  };

  // Select aliased distinct without cache
  db.selectAliasedDistinct = function <TSelection extends SelectedFields>(fields: TSelection) {
    return createAliasedSelectBuilder({
      db,
      fields,
      selectFn: (selections) => db.selectDistinct(selections),
      useCache: false,
      options: newOptions,
    });
  };

  // Select aliased distinct with cache
  db.selectAliasedDistinctCacheable = function <TSelection extends SelectedFields>(
    fields: TSelection,
    cacheTtl?: number,
  ) {
    return createAliasedSelectBuilder({
      db,
      fields,
      selectFn: (selections) => db.selectDistinct(selections),
      useCache: true,
      options: newOptions,
      cacheTtl,
    });
  };
}

/**
 * Sets up table-based select methods.
 */
function setupTableBasedSelectMethods(db: MySqlRemoteDatabase<any>): void {
  /**
   * Creates a select query builder for all columns from a table with field aliasing support.
   * This is a convenience method that automatically selects all columns from the specified table.
   *
   * @param table - The table to select from
   * @returns Select query builder with all table columns and field aliasing support
   * @example
   * ```typescript
   * const users = await db.selectFrom(userTable).where(eq(userTable.id, 1));
   * ```
   */
  db.selectFrom = function <T extends MySqlTable>(table: T): SelectFromReturnType<T> {
    return db
      .selectAliased(getTableColumns(table))
      .from(table) as unknown as SelectFromReturnType<T>;
  };

  /**
   * Creates a select query builder for all columns from a table with field aliasing and caching support.
   * This is a convenience method that automatically selects all columns from the specified table with caching enabled.
   *
   * @param table - The table to select from
   * @param cacheTtl - Optional cache TTL override (defaults to global cache TTL)
   * @returns Select query builder with all table columns, field aliasing, and caching support
   * @example
   * ```typescript
   * const users = await db.selectFromCacheable(userTable, 300).where(eq(userTable.id, 1));
   * ```
   */
  db.selectFromCacheable = function <T extends MySqlTable>(
    table: T,
    cacheTtl?: number,
  ): SelectFromReturnType<T> {
    return db
      .selectAliasedCacheable(getTableColumns(table), cacheTtl)
      .from(table) as unknown as SelectFromReturnType<T>;
  };

  /**
   * Creates a select distinct query builder for all columns from a table with field aliasing support.
   * This is a convenience method that automatically selects all distinct columns from the specified table.
   *
   * @param table - The table to select from
   * @returns Select distinct query builder with all table columns and field aliasing support
   * @example
   * ```typescript
   * const uniqueUsers = await db.selectDistinctFrom(userTable).where(eq(userTable.status, 'active'));
   * ```
   */
  db.selectDistinctFrom = function <T extends MySqlTable>(table: T): SelectFromReturnType<T> {
    return db
      .selectAliasedDistinct(getTableColumns(table))
      .from(table) as unknown as SelectFromReturnType<T>;
  };

  /**
   * Creates a select distinct query builder for all columns from a table with field aliasing and caching support.
   * This is a convenience method that automatically selects all distinct columns from the specified table with caching enabled.
   *
   * @param table - The table to select from
   * @param cacheTtl - Optional cache TTL override (defaults to global cache TTL)
   * @returns Select distinct query builder with all table columns, field aliasing, and caching support
   * @example
   * ```typescript
   * const uniqueUsers = await db.selectDistinctFromCacheable(userTable, 300).where(eq(userTable.status, 'active'));
   * ```
   */
  db.selectDistinctFromCacheable = function <T extends MySqlTable>(
    table: T,
    cacheTtl?: number,
  ): SelectFromReturnType<T> {
    return db
      .selectAliasedDistinctCacheable(getTableColumns(table), cacheTtl)
      .from(table) as unknown as SelectFromReturnType<T>;
  };
}

/**
 * Sets up cache-aware modify operations.
 */
function setupCacheAwareModifyMethods(
  db: MySqlRemoteDatabase<any>,
  newOptions: ForgeSqlOrmOptions,
): void {
  // remember the original builders once, even if the same db is patched several times
  let raw = rawModifyBuilders.get(db);
  if (!raw) {
    raw = {
      insert: db.insert.bind(db),
      update: db.update.bind(db),
      delete: db.delete.bind(db),
      with: db.with.bind(db),
    };
    rawModifyBuilders.set(db, raw);
  }
  const rawBuilders = raw;
  // Insert operations
  db.insertWithCacheContext = <TTable extends MySqlTable>(table: TTable) =>
    insertAndEvictCacheBuilder(rawBuilders, table, newOptions, false);
  db.insertAndEvictCache = <TTable extends MySqlTable>(table: TTable) =>
    insertAndEvictCacheBuilder(rawBuilders, table, newOptions, true);

  // Update operations
  db.updateWithCacheContext = <TTable extends MySqlTable>(table: TTable) =>
    updateAndEvictCacheBuilder(rawBuilders, table, newOptions, false);
  db.updateAndEvictCache = <TTable extends MySqlTable>(table: TTable) =>
    updateAndEvictCacheBuilder(rawBuilders, table, newOptions, true);

  // Delete operations
  db.deleteWithCacheContext = <TTable extends MySqlTable>(table: TTable) =>
    deleteAndEvictCacheBuilder(rawBuilders, table, newOptions, false);
  db.deleteAndEvictCache = <TTable extends MySqlTable>(table: TTable) =>
    deleteAndEvictCacheBuilder(rawBuilders, table, newOptions, true);

  // Plain Drizzle builders behave like the *WithCacheContext ones: versioned inside a versioning context,
  // local cache eviction and cache-context tracking (the global cache of the table is cleared at the end
  // of the cache context). Outside of these contexts they behave like the original Drizzle builders.
  Object.assign(db, {
    insert: <TTable extends MySqlTable>(table: TTable) =>
      insertAndEvictCacheBuilder(rawBuilders, table, newOptions, false),
    update: <TTable extends MySqlTable>(table: TTable) =>
      updateAndEvictCacheBuilder(rawBuilders, table, newOptions, false),
    delete: <TTable extends MySqlTable>(table: TTable) =>
      deleteAndEvictCacheBuilder(rawBuilders, table, newOptions, false),
    // db.with(cte).update/delete build their own builders, so they need the same treatment
    with: (...queries: Parameters<RawModifyBuilders["with"]>) => {
      const withBuilders = rawBuilders.with(...queries);
      const raw = {
        update: (table: MySqlTable) => withBuilders.update(table),
        delete: (table: MySqlTable) => withBuilders.delete(table),
      } as unknown as RawModifyBuilders;
      return {
        ...withBuilders,
        update: <TTable extends MySqlTable>(table: TTable) =>
          updateAndEvictCacheBuilder(raw, table, newOptions, false),
        delete: <TTable extends MySqlTable>(table: TTable) =>
          deleteAndEvictCacheBuilder(raw, table, newOptions, false),
      };
    },
  });
}

/**
 * Sets up raw SQL query executors.
 */
function setupRawQueryExecutors(
  db: MySqlRemoteDatabase<any>,
  newOptions: ForgeSqlOrmOptions,
): void {
  /**
   * Executes a raw SQL query with local cache support.
   * This method provides local caching for raw SQL queries within the current invocation context.
   * Results are cached locally and will be returned from cache on subsequent identical queries.
   *
   * @param query - The SQL query to execute (SQLWrapper or string)
   * @returns Promise with query results
   * @example
   * ```typescript
   * // Using SQLWrapper
   * const result = await db.executeQuery(sql`SELECT * FROM users WHERE id = ${userId}`);
   *
   * // Using string
   * const result = await db.executeQuery("SELECT * FROM users WHERE status = 'active'");
   * ```
   */
  db.executeQuery = createRawQueryExecutor(db, newOptions, false);

  /**
   * Executes a raw SQL query with both local and global cache support.
   * This method provides comprehensive caching for raw SQL queries:
   * - Local cache: Within the current invocation context
   * - Global cache: Cross-invocation caching using @forge/kvs
   *
   * @param query - The SQL query to execute (SQLWrapper or string)
   * @param cacheTtl - Optional cache TTL override (defaults to global cache TTL)
   * @returns Promise with query results
   * @example
   * ```typescript
   * // Using SQLWrapper with custom TTL
   * const result = await db.executeQueryCacheable(sql`SELECT * FROM users WHERE id = ${userId}`, 300);
   *
   * // Using string with default TTL
   * const result = await db.executeQueryCacheable("SELECT * FROM users WHERE status = 'active'");
   * ```
   */
  db.executeQueryCacheable = createRawQueryExecutor(db, newOptions, true);
}

// ============================================================================
// MAIN PATCH FUNCTION
// ============================================================================

/**
 * Patches a Drizzle database instance with additional methods for aliased selects and cache management.
 *
 * This function extends the database instance with:
 * - selectAliased: Select with field aliasing support
 * - selectAliasedDistinct: Select distinct with field aliasing support
 * - selectAliasedCacheable: Select with field aliasing and caching
 * - selectAliasedDistinctCacheable: Select distinct with field aliasing and caching
 * - insertAndEvictCache: Insert operations that automatically evict cache
 * - updateAndEvictCache: Update operations that automatically evict cache
 * - deleteAndEvictCache: Delete operations that automatically evict cache
 *
 * @param db - The Drizzle database instance to patch
 * @param options - Optional ForgeSQL ORM configuration
 * @returns The patched database instance with additional methods
 */
export function patchDbWithSelectAliased(
  db: MySqlRemoteDatabase<any>,
  options?: ForgeSqlOrmOptions,
): MySqlRemoteDatabase<any> & {
  selectAliased: SelectAliasedType;
  selectAliasedDistinct: SelectAliasedDistinctType;
  selectAliasedCacheable: SelectAliasedCacheableType;
  selectAliasedDistinctCacheable: SelectAliasedDistinctCacheableType;
  insertWithCacheContext: InsertAndEvictCacheType;
  insertAndEvictCache: InsertAndEvictCacheType;
  updateAndEvictCache: UpdateAndEvictCacheType;
  updateWithCacheContext: UpdateAndEvictCacheType;
  deleteAndEvictCache: DeleteAndEvictCacheType;
  deleteWithCacheContext: DeleteAndEvictCacheType;
} {
  const newOptions = { ...DEFAULT_OPTIONS, ...options };

  setupSelectAliasedMethods(db, newOptions);
  setupTableBasedSelectMethods(db);
  setupCacheAwareModifyMethods(db, newOptions);
  setupRawQueryExecutors(db, newOptions);

  return db;
}
