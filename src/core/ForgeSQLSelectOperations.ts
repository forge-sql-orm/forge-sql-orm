// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { UpdateQueryResponse } from "@forge/sql";
import { ForgeSqlOperation, ForgeSqlOrmOptions, SchemaSqlForgeSql } from "./ForgeSQLQueryBuilder";
import {
  AnyMySqlSelectQueryBuilder,
  MySqlSelectDynamic,
} from "drizzle-orm/mysql-core/query-builders/select.types";
import { SqlParameters } from "@forge/sql/out/sql-statement";
import {
  executeRawSqlWithoutMetadata,
  executeRawUpdateSqlWithoutMetadata,
} from "../utils/forgeDriver";

/**
 * Class implementing SQL select operations for ForgeSQL ORM.
 *
 * @deprecated Will be removed in a future major version.
 *
 * **Why it is deprecated**
 * 1. Only the Forge driver should talk to `@forge/sql`. The raw methods of this class call
 *    `@forge/sql` directly, so using them bypasses the observability logic (query metadata,
 *    execution time and response size accounting, slow-query plan printing), and they duplicate
 *    what native `@forge/sql` and the ORM's `execute()` already do.
 * 2. `executeQueryOnlyOne` is the only genuinely useful method; it now lives on the ORM itself.
 *
 * **How to migrate**
 * ```typescript
 * // Before: forgeSQL.fetch().executeQueryOnlyOne(query)
 * const user = await forgeSQL.executeQueryOnlyOne(
 *   forgeSQL.select().from(users).where(eq(users.id, 1)),
 * );
 *
 * // Before: forgeSQL.fetch().executeRawSQL("SELECT * FROM users WHERE active = ?", [true])
 * const [rows] = await forgeSQL.execute<User[]>(sql`SELECT * FROM users WHERE active = ${true}`);
 *
 * // Before: forgeSQL.fetch().executeRawUpdateSQL("UPDATE users SET active = ? WHERE id = ?", [false, 1])
 * const [result] = await forgeSQL.execute(sql`UPDATE users SET active = ${false} WHERE id = ${1}`);
 * ```
 */
export class ForgeSQLSelectOperations implements SchemaSqlForgeSql {
  private readonly options: ForgeSqlOrmOptions;
  private readonly forgeOperations: ForgeSqlOperation;

  /**
   * Creates a new instance of ForgeSQLSelectOperations.
   * @param {ForgeSqlOrmOptions} options - Configuration options for the ORM
   * @param {ForgeSqlOperation} forgeOperations - The ORM instance that `executeQueryOnlyOne` delegates to
   */
  constructor(options: ForgeSqlOrmOptions, forgeOperations: ForgeSqlOperation) {
    this.options = options;
    this.forgeOperations = forgeOperations;
  }

  /**
   * Executes a Drizzle query and returns a single result.
   * Throws an error if more than one record is returned.
   *
   * @template T - The type of the query builder
   * @param {T} query - The Drizzle query to execute
   * @returns {Promise<Awaited<T> extends unknown[] ? Awaited<T>[number] | undefined : Awaited<T> | undefined>} A single result object or undefined
   * @throws {Error} If more than one record is returned
   * @deprecated Use `forgeSQL.executeQueryOnlyOne(query)` instead.
   */
  async executeQueryOnlyOne<T extends MySqlSelectDynamic<AnyMySqlSelectQueryBuilder>>(
    query: T,
  ): Promise<
    Awaited<T> extends unknown[] ? Awaited<T>[number] | undefined : Awaited<T> | undefined
  > {
    return this.forgeOperations.executeQueryOnlyOne(query);
  }

  /**
   * Executes a raw SQL query and returns the results.
   * Logs the query if logging is enabled.
   *
   * @template T - The type of the result objects
   * @param {string} query - The raw SQL query to execute
   * @param {SqlParameters[]} [params] - Optional SQL parameters
   * @returns {Promise<T[]>} A list of results as objects
   * @deprecated Use `const [rows] = await forgeSQL.execute(sql`...`)` instead (goes through the driver).
   */
  async executeRawSQL<T>(query: string, params?: SqlParameters[]): Promise<T[]> {
    if (this.options.logRawSqlQuery) {
      // eslint-disable-next-line no-console
      console.debug(`Executing with SQL ${query}`);
    }
    return executeRawSqlWithoutMetadata<T>(query, params);
  }

  /**
   * Executes a raw SQL update query.
   * @param {string} query - The raw SQL update query
   * @param {SqlParameters[]} [params] - Optional SQL parameters
   * @returns {Promise<UpdateQueryResponse>} The update response containing affected rows
   * @deprecated Use `const [result] = await forgeSQL.execute(sql`...`)` instead (goes through the driver).
   */
  async executeRawUpdateSQL(query: string, params?: unknown[]): Promise<UpdateQueryResponse> {
    if (this.options.logRawSqlQuery) {
      // eslint-disable-next-line no-console
      console.debug(`Executing Update with SQL ${query}`);
    }
    return executeRawUpdateSqlWithoutMetadata(query, params);
  }
}
