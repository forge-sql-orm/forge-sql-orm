// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { getHttpResponse, TriggerResponse } from "./index";
import { forgeSystemTables, getTables } from "../core/SystemTables";
import { getTableName } from "drizzle-orm/table";
import { checkProductionEnvironment } from "../utils/sqlUtils";
import { extractSqlErrorMessage } from "../utils/errorUtils";
import { generateCreateTableStatements } from "../utils/createTableUtils";

/**
 * ⚠️ DEVELOPMENT AND STAGING ONLY WEB TRIGGER ⚠️
 *
 * This web trigger retrieves the current database schema from Atlassian Forge SQL.
 * It generates SQL statements that can be used to recreate the database structure.
 *
 * The statements are built from `INFORMATION_SCHEMA` (columns, primary key, indexes and foreign keys)
 * because Forge SQL rejects `SHOW CREATE TABLE` with `SQL_POLICY_VIOLATION`. Table options such as
 * charset and collation are not included, and expression indexes are skipped.
 *
 * @warning This trigger should ONLY be used in DEVELOPMENT and STAGING environments. It:
 * - Exposes your database structure
 * - Disables foreign key checks temporarily
 * - Generates SQL that could potentially be used maliciously
 * - May expose sensitive table names and structures
 *
 * @note Uses an allowlist guard (`checkProductionEnvironment`): the function runs only when the Forge environment type is `DEVELOPMENT` or `STAGING`.
 * In `PRODUCTION`, in any unknown environment, or when the app context is unavailable it returns a 500 error and does nothing.
 *
 * @note The schema is returned in the response body, so this cannot be used as a `response.type: static`
 * web trigger (a static response has a fixed body) and such a trigger would make the app ineligible
 * for Runs on Atlassian when declared as dynamic. Call it from a resolver and show the result instead.
 *
 * @returns {Promise<TriggerResponse<string>>} A response containing SQL statements to recreate the database schema
 * - On success: Returns 200 status with SQL statements
 * - On failure: Returns 500 status with error message (including when called outside DEVELOPMENT and STAGING)
 *
 * @example
 * ```typescript
 * // The response will contain SQL statements like:
 * // SET foreign_key_checks = 0;
 * // CREATE TABLE IF NOT EXISTS users (...);
 * // CREATE TABLE IF NOT EXISTS orders (...);
 * // SET foreign_key_checks = 1;
 * ```
 */
export async function fetchSchemaWebTrigger(): Promise<TriggerResponse<string>> {
  const productionCheck = checkProductionEnvironment("fetchSchemaWebTrigger");
  if (productionCheck) {
    return productionCheck;
  }
  try {
    const tables = await getTables();
    // Forge SQL rejects SHOW CREATE TABLE (SQL_POLICY_VIOLATION): the statements are built from
    // INFORMATION_SCHEMA. System tables are skipped.
    const createTableStatements = await generateCreateTableStatements(
      tables.filter((tableName) => !isSystemTable(tableName)),
    );
    const sqlStatements = wrapWithForeignKeyChecks(createTableStatements);

    return getHttpResponse<string>(200, sqlStatements.join(";\n"));
  } catch (error) {
    const errorMessage = extractSqlErrorMessage(error);
    // eslint-disable-next-line no-console
    console.error(errorMessage);
    return getHttpResponse<string>(500, errorMessage);
  }
}

/**
 * Checks if the table is a system table
 */
function isSystemTable(tableName: string): boolean {
  return forgeSystemTables.some((st) => getTableName(st) === tableName);
}

/**
 * Wraps the SQL statements with foreign key check controls
 */
function wrapWithForeignKeyChecks(statements: string[]): string[] {
  return ["SET foreign_key_checks = 0", ...statements, "SET foreign_key_checks = 1"];
}
