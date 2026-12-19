// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { sql } from "@forge/sql";
import {
  checkProductionEnvironment,
  generateDropTableStatements as generateStatements,
} from "../utils/sqlUtils";
import { getHttpResponse, TriggerResponse } from "./index";
import { getTables } from "../core";
import { extractSqlErrorMessage } from "../utils/errorUtils";

/**
 * ⚠️ DEVELOPMENT AND STAGING ONLY WEB TRIGGER ⚠️
 *
 * This web trigger is designed for DEVELOPMENT and STAGING environments only and will permanently delete all data in the specified tables and sequences.
 * It generates and executes SQL statements to drop tables, their associated constraints, and sequences.
 *
 * @warning This trigger should NEVER be used in production environments because:
 * - It permanently deletes all data in the specified tables and sequences
 * - The operation cannot be undone
 * - It may affect application functionality
 * - It could lead to data loss and system instability
 *
 * @note Uses an allowlist guard (`checkProductionEnvironment`): the function runs only when the Forge environment type is `DEVELOPMENT` or `STAGING`.
 * In `PRODUCTION`, in any unknown environment, or when the app context is unavailable it returns a 500 error and does nothing.
 *
 * @returns {Promise<TriggerResponse<string>>} A response containing:
 * - On success: 200 status with warning message about permanent deletion of tables and sequences
 * - On failure: 500 status with error message (including when called outside DEVELOPMENT and STAGING)
 *
 * @example
 * ```typescript
 * // Example usage in DEVELOPMENT or STAGING only
 * await dropSchemaMigrations();
 * // ⚠️ Warning: This will permanently delete all data in users and orders tables and their sequences
 * ```
 */
export async function dropSchemaMigrations(): Promise<TriggerResponse<string>> {
  const productionCheck = checkProductionEnvironment("dropSchemaMigrations");
  if (productionCheck) {
    return productionCheck;
  }
  try {
    const tables = await getTables();
    // Generate drop statements
    const dropStatements = generateStatements(tables, { sequence: true, table: true });

    // Execute each statement
    for (const statement of dropStatements) {
      // eslint-disable-next-line no-console
      console.debug(`execute DDL: ${statement}`);
      await sql.executeDDL(statement); // NOSONAR sequential on purpose
    }

    return getHttpResponse<string>(
      200,
      "⚠️ All data in these tables has been permanently deleted. This operation cannot be undone.",
    );
  } catch (error) {
    const errorMessage = extractSqlErrorMessage(error);
    // eslint-disable-next-line no-console
    console.error(errorMessage);
    return getHttpResponse<string>(500, errorMessage);
  }
}
