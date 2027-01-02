// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { ForgeSqlOperation } from "../core";
import { getHttpResponse, TriggerResponse } from "./";
import { OperationType } from "../utils/requestTypeContextUtils";

export interface TriggerOptions {
  warnThresholdMs?: number;
  memoryThresholdBytes?: number;
  showPlan?: boolean;
  operationType?: OperationType;
  topN?: number;
  hours?: number;
  tables?: "SUMMARY_AND_HISTORY" | "CLUSTER_SUMMARY_AND_HISTORY";
}

/**
 * @deprecated This function is deprecated and will be removed in a future version.
 * It no longer analyzes anything: it only logs a deprecation warning with `console.warn`
 * and returns an HTTP 200 response containing the same message. The `orm` and `options`
 * arguments are ignored and kept only for backward compatibility.
 *
 * Previously it queried the CLUSTER_STATEMENTS_SUMMARY tables directly. That was unreliable
 * for long-running functions, because the statement metadata could be evicted before the
 * function completed.
 *
 * Replacement: use the observability system with `executeWithMetadata` in your resolvers:
 * - **TopSlowest mode** (default): deterministic logging of the SQL digests executed in a resolver
 * - **SummaryTable mode** (optional): uses CLUSTER_STATEMENTS_SUMMARY with a short memory window
 * - Automatic fallback for long-running functions
 * - More reliable post-mortem diagnostics for Timeout and OOM errors
 *
 * Note: `slowQuerySchedulerTrigger` is a different function. It analyzes the TiDB slow query
 * log and is not a direct replacement for this one.
 *
 * For more details and the migration path, see:
 * https://community.developer.atlassian.com/t/practical-sql-observability-for-forge-apps-with-forge-sql-orm/123456
 *
 * @param _orm - Ignored. ForgeSQL ORM instance, kept for backward compatibility
 * @param _options - Ignored. Kept for backward compatibility
 * @returns Promise<TriggerResponse<string>> - HTTP 200 response with the deprecation message
 *
 * @example
 * ```typescript
 * // Old usage (deprecated, only logs a warning now):
 * await topSlowestStatementLastHourTrigger(forgeSQL, { hours: 1 });
 *
 * // New usage (recommended - use executeWithMetadata in your resolvers):
 * await forgeSQL.executeWithMetadata(
 *   async () => {
 *     // your resolver logic
 *   },
 *   async (totalDbTime, totalResponseSize, printPlan) => {
 *     // custom observability logic
 *     if (totalDbTime > 1000) await printPlan();
 *   },
 *   {
 *     mode: "TopSlowest",
 *     topQueries: 1,
 *     showSlowestPlans: true
 *   }
 * );
 * ```
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- arguments are kept for backward compatibility */
export const topSlowestStatementLastHourTrigger = async (
  _orm: ForgeSqlOperation,
  _options?: TriggerOptions,
): Promise<TriggerResponse<string>> => {
  const message =
    "topSlowestStatementLastHourTrigger is deprecated and no longer performs any analysis. " +
    "Use executeWithMetadata (TopSlowest or SummaryTable mode) in your resolvers instead, " +
    "or slowQuerySchedulerTrigger to analyze the TiDB slow query log.";
  // eslint-disable-next-line no-console
  console.warn(message);
  return getHttpResponse(200, message);
};
/* eslint-enable @typescript-eslint/no-unused-vars */
