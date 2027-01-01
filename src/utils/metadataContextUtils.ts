// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { AsyncLocalStorage } from "node:async_hooks";
import { ForgeSQLMetadata } from "./forgeDriver";
import { ForgeSqlOperation, ExplainAnalyzeRow } from "../core";
import { isReadOnlyQuery, printQueriesWithPlan, withTimeout } from "./sqlUtils";
import type { PushResult } from "@forge/events";
import { AsyncEventPrintQuery } from "../async";
import { getErrorMessage } from "./errorUtils";

const TIMEOUT_ASYNC_EVENT_SENT = 1200;
const DEFAULT_WINDOW_SIZE = 15 * 1000;

/**
 * Lazily loads the optional peer dependency `@forge/events`.
 * It is only needed when `asyncQueueName` is used, so projects that do not use async
 * query analysis do not have to install it. If it cannot be loaded, a warning is logged
 * and `undefined` is returned so the caller can fall back to synchronous execution.
 */
async function loadForgeEvents(
  queueName: string,
): Promise<typeof import("@forge/events") | undefined> {
  try {
    return await import("@forge/events");
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn(
      `[Performance Analysis] asyncQueueName "${queueName}" is set, but the optional dependency "@forge/events" is not installed — falling back to synchronous execution. Install it with: npm install @forge/events -S | ${getErrorMessage(e)}`,
    );
    return undefined;
  }
}

/**
 * Tries to push the query analysis payload to the Forge async queue.
 * Returns `true` when the event was queued; `false` when the caller must fall back to
 * synchronous execution (`@forge/events` is missing, the push failed or timed out).
 */
async function tryQueueAsync(queueName: string, param: AsyncEventPrintQuery): Promise<boolean> {
  const forgeEvents = await loadForgeEvents(queueName);
  if (!forgeEvents) {
    return false;
  }
  try {
    const queue = new forgeEvents.Queue({ key: queueName });
    const eventInfo = await withTimeout<PushResult>(
      queue.push({
        body: param,
        concurrency: {
          key: "orm_" + queueName,
          limit: 2,
        },
      }),
      `Event was not sent within ${TIMEOUT_ASYNC_EVENT_SENT}ms`,
      TIMEOUT_ASYNC_EVENT_SENT,
    );
    // eslint-disable-next-line no-console
    console.warn(
      `[Performance Analysis] Query degradation event queued for async processing | Job ID: ${eventInfo.jobId} | Total DB time: ${param.totalDbExecutionTime}ms | Queries: ${param.statistics.length} | Look for consumer log with jobId: ${eventInfo.jobId}`,
    );
    return true;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn(
      "Async printing failed — falling back to synchronous execution: " + getErrorMessage(e),
      e,
    );
    return false;
  }
}

export type Statistic = { query: string; params: unknown[]; metadata: ForgeSQLMetadata };

export type QueryPlanMode = "TopSlowest" | "SummaryTable";

export type MetadataQueryOptions = {
  mode?: QueryPlanMode;
  summaryTableWindowTime?: number;
  topQueries?: number;
  showSlowestPlans?: boolean;
  /** When true (default), slow-query logs call {@link ForgeSqlOperation.normalizationSQL} before printing. */
  normalizeQuery?: boolean;
  asyncQueueName?: string;
};

export type MetadataQueryContext = {
  totalDbExecutionTime: number;
  totalResponseSize: number;
  beginTime: Date;
  options?: MetadataQueryOptions;
  statistics: Statistic[];
  printQueriesWithPlan: () => Promise<void>;
  forgeSQLORM: ForgeSqlOperation;
};

export const metadataQueryContext = new AsyncLocalStorage<MetadataQueryContext>();

/**
 * Creates default options for metadata query context.
 * @returns Default options object
 */
function createDefaultOptions(): Required<MetadataQueryOptions> {
  return {
    mode: "TopSlowest",
    topQueries: 1,
    summaryTableWindowTime: DEFAULT_WINDOW_SIZE,
    showSlowestPlans: true,
    normalizeQuery: true,
    asyncQueueName: "",
  };
}

/**
 * Merges provided options with defaults, using defaults only for undefined fields.
 * @param options - Optional partial options to merge
 * @returns Complete options object with all fields set
 */
function mergeOptionsWithDefaults(options?: MetadataQueryOptions): Required<MetadataQueryOptions> {
  const defaults = createDefaultOptions();
  return {
    mode: options?.mode ?? defaults.mode,
    topQueries: options?.topQueries ?? defaults.topQueries,
    summaryTableWindowTime: options?.summaryTableWindowTime ?? defaults.summaryTableWindowTime,
    showSlowestPlans: options?.showSlowestPlans ?? defaults.showSlowestPlans,
    normalizeQuery: options?.normalizeQuery ?? defaults.normalizeQuery,
    asyncQueueName: options?.asyncQueueName ?? defaults.asyncQueueName,
  };
}

/**
 * Normalizes SQL query using regex fallback by replacing parameter values with placeholders.
 * Replaces string literals, numeric values, and boolean values with '?' for logging.
 *
 * Note: This is a fallback function used when node-sql-parser fails.
 * It uses simple, safe regex patterns to avoid ReDoS (Regular Expression Denial of Service) vulnerabilities.
 * For proper handling of escaped quotes and complex SQL, use the main normalizeSqlForLogging function
 * which uses node-sql-parser.
 *
 * @param sql - SQL query string to normalize
 * @returns Normalized SQL string with parameters replaced by '?'
 */
export function normalizeSqlForLoggingRegex(sql: string): string {
  let normalized = sql;

  normalized = normalized.replace(/'[^']*'/g, "?");
  normalized = normalized.replace(/"[^"]*"/g, "?");
  normalized = normalized.replace(/\b-?\d+(?:\.\d+)?\b/g, "?");
  normalized = normalized.replace(/\b(true|false)\b/gi, "?");

  normalized = normalized.replace(/\bNULL\b/gi, "?");

  return normalized;
}

/**
 * Normalizes SQL for logging via {@link ForgeSqlOperation.normalizationSQL}.
 * Falls back to {@link normalizeSqlForLoggingRegex} when normalization returns a falsy value or throws.
 *
 * @param sql - SQL query string to normalize
 * @param forgeSqlOperation - Forge SQL ORM instance that supplies the normalization strategy
 * @returns Normalized SQL string with parameters replaced by `?`
 */
export function normalizeSqlForLogging(sql: string, forgeSqlOperation: ForgeSqlOperation): string {
  try {
    const normalizedSql = forgeSqlOperation.normalizationSQL(sql);
    if (!normalizedSql) {
      // eslint-disable-next-line no-console
      console.warn(
        "normalizationSQL returned empty result, falling back to regex-based normalization",
      );
      return normalizeSqlForLoggingRegex(sql);
    }
    return normalizedSql;
  } catch {
    return normalizeSqlForLoggingRegex(sql);
  }
}

/**
 * Formats row information (estRows, actRows) into a string.
 * @param row - ExplainAnalyzeRow object
 * @returns Formatted row info string or null if no row info available
 */
function formatRowInfo(row: ExplainAnalyzeRow): string | null {
  const rowInfo: string[] = [];
  if (row.estRows) rowInfo.push(`estRows:${row.estRows}`);
  if (row.actRows) rowInfo.push(`actRows:${row.actRows}`);
  return rowInfo.length > 0 ? `[${rowInfo.join(", ")}]` : null;
}

/**
 * Formats resource information (memory, disk) into a string.
 * @param row - ExplainAnalyzeRow object
 * @returns Formatted resource info string or null if no resource info available
 */
function formatResourceInfo(row: ExplainAnalyzeRow): string | null {
  const resourceInfo: string[] = [];
  if (row.memory) resourceInfo.push(`memory:${row.memory}`);
  if (row.disk) resourceInfo.push(`disk:${row.disk}`);
  return resourceInfo.length > 0 ? `(${resourceInfo.join(", ")})` : null;
}

/**
 * Formats a single execution plan row into a string.
 * @param row - ExplainAnalyzeRow object
 * @returns Formatted string representation of the row
 */
function formatPlanRow(row: ExplainAnalyzeRow): string {
  const parts: string[] = [];

  if (row.id) parts.push(row.id);
  if (row.task) parts.push(`task:${row.task}`);
  if (row.operatorInfo) parts.push(row.operatorInfo);

  const rowInfo = formatRowInfo(row);
  if (rowInfo) parts.push(rowInfo);

  if (row.executionInfo) parts.push(`execution info:${row.executionInfo}`);

  const resourceInfo = formatResourceInfo(row);
  if (resourceInfo) parts.push(resourceInfo);

  if (row.accessObject) parts.push(`access object:${row.accessObject}`);

  return parts.join(" | ");
}

/**
 * Formats an execution plan array into a readable string representation.
 * @param planRows - Array of ExplainAnalyzeRow objects representing the execution plan
 * @returns Formatted string representation of the execution plan
 */
function formatExplainPlan(planRows: ExplainAnalyzeRow[]): string {
  if (!planRows || planRows.length === 0) {
    return "No execution plan available";
  }

  return planRows.map(formatPlanRow).join("\n");
}

/**
 * Prints query plans using summary tables if mode is SummaryTable and within time window.
 *
 * Attempts to use CLUSTER_STATEMENTS_SUMMARY table for query analysis if:
 * - Mode is set to "SummaryTable"
 * - Time since query execution start is within the configured window
 *
 * @param context - The async event payload containing query statistics and options
 * @param forgeSQLORM - The ForgeSQL operation instance for database access
 * @returns Promise that resolves to true if summary tables were used, false otherwise
 */
async function printPlansUsingSummaryTables(
  context: AsyncEventPrintQuery,
  forgeSQLORM: ForgeSqlOperation,
): Promise<boolean> {
  const timeDiff = Date.now() - context.beginTime.getTime();
  const options = context.options;
  if (options.mode !== "SummaryTable") {
    return false;
  }

  if (timeDiff <= options.summaryTableWindowTime) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const summaryTableDiffMs = Date.now() - context.beginTime.getTime();
    await printQueriesWithPlan(forgeSQLORM, summaryTableDiffMs);
    return true;
  }
  // eslint-disable-next-line no-console
  console.warn("Summary table window expired — showing query plans instead");
  return false;
}

/**
 * Builds the plan section printed under a slow query.
 *
 * `EXPLAIN ANALYZE` executes the statement, so it is only used for read-only queries;
 * re-running a captured INSERT/UPDATE/DELETE would apply the write a second time.
 * Other statements get a plain `EXPLAIN`, which only builds the plan.
 * A failure is reported as text so one bad query does not stop diagnostics for the others.
 *
 * @param query - The captured query statistic
 * @param forgeSQLORM - The ForgeSQL operation instance for database access
 * @returns The text to print after the query header
 */
async function describeQueryPlan(
  query: AsyncEventPrintQuery["statistics"][number],
  forgeSQLORM: ForgeSqlOperation,
): Promise<string> {
  const analyze = forgeSQLORM.analyze();
  const readOnly = isReadOnlyQuery(query.query);
  try {
    const planRows = readOnly
      ? await analyze.explainAnalyzeRaw(query.query, query.params)
      : await analyze.explainRaw(query.query, query.params);
    const planLabel = readOnly ? "Plan" : "Plan (EXPLAIN only, statement not executed)";
    return `${planLabel}:\n${formatExplainPlan(planRows)}`;
  } catch (error) {
    return `Plan unavailable: ${getErrorMessage(error)}`;
  }
}

/**
 * Prints query plans for the top slowest queries from the statistics.
 *
 * Sorts queries by execution time and prints the top N queries (based on topQueries option).
 * For each query, it can optionally print the execution plan using EXPLAIN ANALYZE.
 *
 * @param context - The async event payload containing query statistics and options
 * @param forgeSQLORM - The ForgeSQL operation instance for database access
 * @returns Promise that resolves when all query plans are printed
 */
async function printTopQueriesPlans(
  context: AsyncEventPrintQuery,
  forgeSQLORM: ForgeSqlOperation,
): Promise<void> {
  const options = context.options;
  const topQueries = context.statistics
    .toSorted((a, b) => b.metadata.dbExecutionTime - a.metadata.dbExecutionTime)
    .slice(0, options.topQueries);

  for (const query of topQueries) {
    const normalizedQuery = options.normalizeQuery
      ? normalizeSqlForLogging(query.query, forgeSQLORM)
      : query.query;
    const header = `SQL: ${normalizedQuery} | Time: ${query.metadata.dbExecutionTime} ms`;
    const plan = options.showSlowestPlans
      ? `\n ${await describeQueryPlan(query, forgeSQLORM)}`
      : "";
    // eslint-disable-next-line no-console
    console.warn(`${header}${plan}`);
  }
}

/**
 * Saves query metadata to the current context and sets up the printQueriesWithPlan function.
 *
 * This function accumulates query statistics in the async context. When printQueriesWithPlan
 * is called, it can either:
 * - Queue the analysis for async processing (if asyncQueueName is provided)
 * - Execute the analysis synchronously (fallback or if asyncQueueName is not set)
 *
 * For async processing, the function sends an event to the specified queue with a timeout.
 * If the event cannot be sent within the timeout, it falls back to synchronous execution.
 *
 * @param stringQuery - The SQL query string
 * @param params - Query parameters used in the query
 * @param metadata - Query execution metadata including execution time and response size
 *
 * @example
 * ```typescript
 * await FORGE_SQL_ORM.executeWithMetadata(
 *   async () => {
 *     // ... queries ...
 *   },
 *   async (totalDbExecutionTime, totalResponseSize, printQueries) => {
 *     if (totalDbExecutionTime > threshold) {
 *       await printQueries(); // Will use async queue if configured
 *     }
 *   },
 *   { asyncQueueName: "degradationQueue" }
 * );
 * ```
 */
export function saveMetaDataToContext(
  stringQuery: string,
  params: unknown[],
  metadata: ForgeSQLMetadata,
): Promise<void> {
  const context = metadataQueryContext.getStore();
  if (!context) {
    return Promise.resolve();
  }

  // Initialize statistics array if needed
  if (!context.statistics) {
    context.statistics = [];
  }

  // Merge options with defaults
  context.options = mergeOptionsWithDefaults(context.options);

  // Add query statistics
  context.statistics.push({ query: stringQuery, params, metadata });

  // Set up printQueriesWithPlan function
  context.printQueriesWithPlan = async () => {
    const options = mergeOptionsWithDefaults(context.options);
    const param: AsyncEventPrintQuery = {
      statistics: context.statistics,
      totalDbExecutionTime: context.totalDbExecutionTime,
      totalResponseSize: context.totalResponseSize,
      beginTime: context.beginTime,
      options,
    };
    if (options.asyncQueueName && (await tryQueueAsync(options.asyncQueueName, param))) {
      return;
    }
    await printDegradationQueries(context.forgeSQLORM, param);
  };

  // Update aggregated metrics
  if (metadata) {
    context.totalResponseSize += metadata.responseSize;
    context.totalDbExecutionTime += metadata.dbExecutionTime;
  }

  return Promise.resolve();
}

/**
 * Prints query degradation analysis for the provided event payload.
 *
 * This function processes query degradation events (either from async queue or synchronous call).
 * It first attempts to use summary tables (CLUSTER_STATEMENTS_SUMMARY) if configured and within
 * the time window. Otherwise, it falls back to printing execution plans for the top slowest queries.
 *
 * @param forgeSQLORM - The ForgeSQL operation instance for database access
 * @param params - The async event payload containing query statistics, options, and metadata
 * @returns Promise that resolves when query analysis is complete
 *
 * @see printPlansUsingSummaryTables - For summary table analysis
 * @see printTopQueriesPlans - For top slowest queries analysis
 */
export async function printDegradationQueries(
  forgeSQLORM: ForgeSqlOperation,
  params: AsyncEventPrintQuery,
): Promise<void> {
  // Try to use summary tables first if enabled
  const usedSummaryTables = await printPlansUsingSummaryTables(params, forgeSQLORM);
  if (usedSummaryTables) {
    return;
  }

  // Fall back to printing top queries plans
  await printTopQueriesPlans(params, forgeSQLORM);
}

/**
 * Gets the latest metadata from the current context.
 * @returns The current metadata context or undefined if not in a context
 */
export function getLastestMetadata(): Promise<MetadataQueryContext | undefined> {
  return Promise.resolve(metadataQueryContext.getStore());
}
