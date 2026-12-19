// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql-proxy";
import {
  informationSchemaColumns,
  informationSchemaKeyColumnUsage,
  informationSchemaReferentialConstraints,
  informationSchemaStatistics,
  informationSchemaTables,
} from "../core/SystemTables";
import { forgeDriver } from "./forgeDriver";

/**
 * Builds `CREATE TABLE` statements from `INFORMATION_SCHEMA` (Drizzle models in `SystemTables`).
 *
 * Forge SQL rejects `SHOW CREATE TABLE` with `SQL_POLICY_VIOLATION`, but plain `SELECT`
 * queries on `INFORMATION_SCHEMA` are allowed, so the DDL is reconstructed from them.
 * The statement contains columns, the primary key, secondary indexes and foreign keys.
 * Table options (engine, charset, collation) are not included.
 */

/** A row of `INFORMATION_SCHEMA.COLUMNS`. */
export interface InformationSchemaColumn {
  tableName: string;
  columnName: string;
  position: number;
  columnType: string;
  isNullable: string;
  columnDefault: string | null;
  extra: string | null;
  generationExpression: string | null;
  columnComment: string | null;
}

/** A row of `INFORMATION_SCHEMA.STATISTICS`. */
export interface InformationSchemaIndex {
  tableName: string;
  indexName: string;
  nonUnique: number;
  seqInIndex: number;
  columnName: string | null;
  subPart: number | null;
}

/** A foreign key column: `KEY_COLUMN_USAGE` joined with `REFERENTIAL_CONSTRAINTS`. */
export interface InformationSchemaForeignKey {
  tableName: string;
  constraintName: string;
  columnName: string;
  position: number;
  referencedTableName: string;
  referencedColumnName: string;
  updateRule: string | null;
  deleteRule: string | null;
}

/**
 * Quotes an identifier with backticks.
 */
export function quoteIdentifier(name: string): string {
  return `\`${name.replaceAll("`", "``")}\``;
}

/**
 * Quotes a string literal with single quotes.
 */
export function quoteString(value: string): string {
  return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;
}

function byNumber(a: number, b: number): number {
  return a - b;
}

const TEMPORAL_TYPE = /^(timestamp|datetime|date|time)\b/i;
const TEMPORAL_DEFAULT = /^(current_timestamp|now|localtime|localtimestamp)(\(\d*\))?$/i;
const BIT_TYPE = /^bit\b/i;
const BIT_LITERAL = /^b'[01]+'$/i;

/**
 * Defaults that are written without quotes even if `EXTRA` does not say DEFAULT_GENERATED:
 * `CURRENT_TIMESTAMP` of a temporal column and the bit literal (`b'1'`) of a BIT column.
 * The same text in a string column is a plain string and stays quoted.
 */
function isUnquotedDefault(columnType: string, value: string): boolean {
  if (TEMPORAL_TYPE.test(columnType)) {
    return TEMPORAL_DEFAULT.test(value);
  }
  return BIT_TYPE.test(columnType) && BIT_LITERAL.test(value);
}

function buildDefault(column: InformationSchemaColumn, extra: string): string | undefined {
  const value = column.columnDefault;
  if (value === null || value === undefined) {
    return column.isNullable === "YES" ? "DEFAULT NULL" : undefined;
  }
  if (isUnquotedDefault(column.columnType, value)) {
    return `DEFAULT ${value}`;
  }
  if (extra.includes("DEFAULT_GENERATED")) {
    // expression default, for example (uuid())
    return `DEFAULT (${value})`;
  }
  return `DEFAULT ${quoteString(value)}`;
}

function isGenerated(extra: string): boolean {
  return extra.includes("VIRTUAL GENERATED") || extra.includes("STORED GENERATED");
}

function buildGeneratedClause(column: InformationSchemaColumn, extra: string): string | undefined {
  if (!isGenerated(extra) || !column.generationExpression) {
    return undefined;
  }
  const storage = extra.includes("STORED") ? "STORED" : "VIRTUAL";
  return `GENERATED ALWAYS AS (${column.generationExpression}) ${storage}`;
}

/** TiDB `AUTO_RANDOM`, with the shard bits when `EXTRA` reports them, e.g. `auto_random(5)`. */
function buildAutoRandom(extra: string): string | undefined {
  const match = /AUTO_RANDOM(?:\((\d+)(?:,\s*(\d+))?\))?/.exec(extra);
  if (!match) {
    return undefined;
  }
  const args = [match[1], match[2]].filter((value) => value !== undefined);
  return args.length > 0 ? `AUTO_RANDOM(${args.join(",")})` : "AUTO_RANDOM";
}

function buildValueClauses(column: InformationSchemaColumn, extra: string): string[] {
  const onUpdate = /ON UPDATE (\S+)/.exec(extra);
  return [
    buildDefault(column, extra),
    extra.includes("AUTO_INCREMENT") ? "AUTO_INCREMENT" : undefined,
    buildAutoRandom(extra),
    onUpdate ? `ON UPDATE ${onUpdate[1]}` : undefined,
  ].filter((clause): clause is string => clause !== undefined);
}

/**
 * Builds the definition of a single column, for example
 * `` `name` varchar(200) NOT NULL DEFAULT 'x' ``.
 */
export function buildColumnDefinition(column: InformationSchemaColumn): string {
  const extra = (column.extra ?? "").toUpperCase();
  const parts = [quoteIdentifier(column.columnName), column.columnType];

  const generatedClause = buildGeneratedClause(column, extra);
  if (generatedClause) {
    parts.push(generatedClause);
  }
  if (column.isNullable === "NO") {
    parts.push("NOT NULL");
  }
  if (!isGenerated(extra)) {
    parts.push(...buildValueClauses(column, extra));
  }
  if (column.columnComment) {
    parts.push(`COMMENT ${quoteString(column.columnComment)}`);
  }
  return parts.join(" ");
}

function groupIndexes(indexes: InformationSchemaIndex[]): Map<string, InformationSchemaIndex[]> {
  const groups = new Map<string, InformationSchemaIndex[]>();
  for (const index of indexes) {
    groups.set(index.indexName, [...(groups.get(index.indexName) ?? []), index]);
  }
  // an index with an expression member (no column name) is not supported: skip the whole index,
  // a partial definition would be stricter than the original
  for (const [indexName, rows] of groups) {
    if (rows.some((row) => row.columnName === null || row.columnName === undefined)) {
      groups.delete(indexName);
    }
  }
  return groups;
}

function buildIndexColumns(rows: InformationSchemaIndex[]): string {
  return [...rows]
    .sort((a, b) => byNumber(a.seqInIndex, b.seqInIndex))
    .map((row) => {
      const subPart = row.subPart ? `(${Number(row.subPart)})` : "";
      return `${quoteIdentifier(row.columnName as string)}${subPart}`;
    })
    .join(",");
}

function buildIndexDefinition(indexName: string, rows: InformationSchemaIndex[]): string {
  const columns = buildIndexColumns(rows);
  if (indexName === "PRIMARY") {
    return `PRIMARY KEY (${columns})`;
  }
  const unique = Number(rows[0].nonUnique) === 0 ? "UNIQUE KEY" : "KEY";
  return `${unique} ${quoteIdentifier(indexName)} (${columns})`;
}

function buildIndexDefinitions(indexes: InformationSchemaIndex[]): string[] {
  const definitions = [...groupIndexes(indexes)].map(([indexName, rows]) => ({
    primary: indexName === "PRIMARY",
    definition: buildIndexDefinition(indexName, rows),
  }));
  // primary key first, then the other indexes in the order they were returned
  return [...definitions.filter((d) => d.primary), ...definitions.filter((d) => !d.primary)].map(
    (d) => d.definition,
  );
}

function buildForeignKeyDefinitions(foreignKeys: InformationSchemaForeignKey[]): string[] {
  const groups = new Map<string, InformationSchemaForeignKey[]>();
  for (const foreignKey of foreignKeys) {
    groups.set(foreignKey.constraintName, [
      ...(groups.get(foreignKey.constraintName) ?? []),
      foreignKey,
    ]);
  }

  return [...groups].map(([constraintName, rows]) => {
    const sorted = [...rows].sort((a, b) => byNumber(a.position, b.position));
    const columns = sorted.map((row) => quoteIdentifier(row.columnName)).join(",");
    const referenced = sorted.map((row) => quoteIdentifier(row.referencedColumnName)).join(",");
    const parts = [
      `CONSTRAINT ${quoteIdentifier(constraintName)} FOREIGN KEY (${columns})`,
      `REFERENCES ${quoteIdentifier(sorted[0].referencedTableName)} (${referenced})`,
    ];
    const { deleteRule, updateRule } = sorted[0];
    if (deleteRule && deleteRule !== "NO ACTION") {
      parts.push(`ON DELETE ${deleteRule}`);
    }
    if (updateRule && updateRule !== "NO ACTION") {
      parts.push(`ON UPDATE ${updateRule}`);
    }
    return parts.join(" ");
  });
}

/**
 * Builds one `CREATE TABLE IF NOT EXISTS` statement for a table.
 *
 * @param tableName - Table name
 * @param columns - Rows of `INFORMATION_SCHEMA.COLUMNS` of this table
 * @param indexes - Rows of `INFORMATION_SCHEMA.STATISTICS` of this table (primary key included)
 * @param foreignKeys - Foreign key rows of this table
 * @returns The statement, or `undefined` when the table has no columns
 */
export function buildCreateTableStatement(
  tableName: string,
  columns: InformationSchemaColumn[],
  indexes: InformationSchemaIndex[],
  foreignKeys: InformationSchemaForeignKey[],
): string | undefined {
  if (columns.length === 0) {
    return undefined;
  }
  const definitions = [
    ...[...columns].sort((a, b) => byNumber(a.position, b.position)).map(buildColumnDefinition),
    ...buildIndexDefinitions(indexes),
    ...buildForeignKeyDefinitions(foreignKeys),
  ];
  return `CREATE TABLE IF NOT EXISTS ${quoteIdentifier(tableName)} (\n  ${definitions.join(",\n  ")}\n)`;
}

function createDb() {
  return drizzle(forgeDriver);
}

type Db = ReturnType<typeof createDb>;

async function fetchColumns(db: Db, tables: string[]): Promise<InformationSchemaColumn[]> {
  const currentSchema = sql`DATABASE()`;
  return db
    .select({
      tableName: informationSchemaColumns.tableName,
      columnName: informationSchemaColumns.columnName,
      position: informationSchemaColumns.ordinalPosition,
      columnType: informationSchemaColumns.columnType,
      isNullable: informationSchemaColumns.isNullable,
      columnDefault: informationSchemaColumns.columnDefault,
      extra: informationSchemaColumns.extra,
      generationExpression: informationSchemaColumns.generationExpression,
      columnComment: informationSchemaColumns.columnComment,
    })
    .from(informationSchemaColumns)
    .where(
      and(
        eq(informationSchemaColumns.tableSchema, currentSchema),
        inArray(informationSchemaColumns.tableName, tables),
      ),
    )
    .orderBy(
      asc(informationSchemaColumns.tableName),
      asc(informationSchemaColumns.ordinalPosition),
    );
}

async function fetchIndexes(db: Db, tables: string[]): Promise<InformationSchemaIndex[]> {
  const currentSchema = sql`DATABASE()`;
  return db
    .select({
      tableName: informationSchemaStatistics.tableName,
      indexName: informationSchemaStatistics.indexName,
      nonUnique: informationSchemaStatistics.nonUnique,
      seqInIndex: informationSchemaStatistics.seqInIndex,
      columnName: informationSchemaStatistics.columnName,
      subPart: informationSchemaStatistics.subPart,
    })
    .from(informationSchemaStatistics)
    .where(
      and(
        eq(informationSchemaStatistics.tableSchema, currentSchema),
        inArray(informationSchemaStatistics.tableName, tables),
      ),
    )
    .orderBy(
      asc(informationSchemaStatistics.tableName),
      asc(informationSchemaStatistics.indexName),
      asc(informationSchemaStatistics.seqInIndex),
    );
}

async function fetchForeignKeys(db: Db, tables: string[]): Promise<InformationSchemaForeignKey[]> {
  const currentSchema = sql`DATABASE()`;
  const rows = await db
    .select({
      tableName: informationSchemaKeyColumnUsage.tableName,
      constraintName: informationSchemaKeyColumnUsage.constraintName,
      columnName: informationSchemaKeyColumnUsage.columnName,
      position: informationSchemaKeyColumnUsage.ordinalPosition,
      referencedTableName: informationSchemaKeyColumnUsage.referencedTableName,
      referencedColumnName: informationSchemaKeyColumnUsage.referencedColumnName,
      updateRule: informationSchemaReferentialConstraints.updateRule,
      deleteRule: informationSchemaReferentialConstraints.deleteRule,
    })
    .from(informationSchemaKeyColumnUsage)
    .innerJoin(
      informationSchemaReferentialConstraints,
      and(
        eq(
          informationSchemaReferentialConstraints.constraintSchema,
          informationSchemaKeyColumnUsage.constraintSchema,
        ),
        eq(
          informationSchemaReferentialConstraints.tableName,
          informationSchemaKeyColumnUsage.tableName,
        ),
        eq(
          informationSchemaReferentialConstraints.constraintName,
          informationSchemaKeyColumnUsage.constraintName,
        ),
      ),
    )
    .where(
      and(
        eq(informationSchemaKeyColumnUsage.tableSchema, currentSchema),
        isNotNull(informationSchemaKeyColumnUsage.referencedTableName),
        inArray(informationSchemaKeyColumnUsage.tableName, tables),
      ),
    )
    .orderBy(
      asc(informationSchemaKeyColumnUsage.tableName),
      asc(informationSchemaKeyColumnUsage.constraintName),
      asc(informationSchemaKeyColumnUsage.ordinalPosition),
    );
  return rows.filter(
    (row): row is typeof row & { referencedTableName: string; referencedColumnName: string } =>
      row.referencedTableName !== null && row.referencedColumnName !== null,
  );
}

/**
 * Reads `TIDB_ROW_ID_SHARDING_INFO` (AUTO_RANDOM settings) of the given tables.
 * The result is only used to complete AUTO_RANDOM columns, so a failure must not break the export.
 *
 * @returns Table name -> `AUTO_RANDOM(bits[,range])`, only for tables that use AUTO_RANDOM
 */
async function fetchAutoRandom(db: Db, tables: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  try {
    const rows = await db
      .select({
        tableName: informationSchemaTables.tableName,
        info: informationSchemaTables.tidbRowIdShardingInfo,
      })
      .from(informationSchemaTables)
      .where(
        and(
          eq(informationSchemaTables.tableSchema, sql`DATABASE()`),
          inArray(informationSchemaTables.tableName, tables),
        ),
      );
    for (const { tableName, info } of rows) {
      const bits = /PK_AUTO_RANDOM_BITS=(\d+)/i.exec(info ?? "")?.[1];
      if (bits) {
        const range = /RANGE_BITS=(\d+)/i.exec(info ?? "")?.[1];
        const args = range ? [bits, range].join(",") : bits;
        result.set(tableName, `AUTO_RANDOM(${args})`);
      }
    }
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("Cannot read TIDB_ROW_ID_SHARDING_INFO, AUTO_RANDOM bits are skipped", error);
  }
  return result;
}

/**
 * Marks the first primary key column of AUTO_RANDOM tables with the AUTO_RANDOM settings of
 * the table, so the column keeps them even if `EXTRA` does not report them.
 */
function applyAutoRandom(
  columns: InformationSchemaColumn[],
  indexes: InformationSchemaIndex[],
  autoRandom: Map<string, string>,
): InformationSchemaColumn[] {
  if (autoRandom.size === 0) {
    return columns;
  }
  return columns.map((column) => {
    const clause = autoRandom.get(column.tableName);
    const isPrimaryKey = indexes.some(
      (index) =>
        index.tableName === column.tableName &&
        index.indexName === "PRIMARY" &&
        index.seqInIndex === 1 &&
        index.columnName === column.columnName,
    );
    return clause && isPrimaryKey
      ? {
          ...column,
          extra:
            `${(column.extra ?? "").replace(/AUTO_RANDOM(\(\d+(,\s*\d+)?\))?/i, "")} ${clause}`.trim(),
        }
      : column;
  });
}

/**
 * Reads the schema of the given tables from `INFORMATION_SCHEMA` with Drizzle queries and builds
 * one `CREATE TABLE IF NOT EXISTS` statement per table.
 *
 * @param tables - Names of the tables of the current database (system tables must be excluded)
 * @returns The statements in the order of `tables`; tables without columns are skipped
 */
export async function generateCreateTableStatements(tables: string[]): Promise<string[]> {
  if (tables.length === 0) {
    return [];
  }
  const db = createDb();
  const columns = await fetchColumns(db, tables);
  const indexes = await fetchIndexes(db, tables);
  const foreignKeys = await fetchForeignKeys(db, tables);
  const autoRandom = await fetchAutoRandom(db, tables);
  const columnsWithAutoRandom = applyAutoRandom(columns, indexes, autoRandom);

  return tables
    .map((tableName) =>
      buildCreateTableStatement(
        tableName,
        columnsWithAutoRandom.filter((row) => row.tableName === tableName),
        indexes.filter((row) => row.tableName === tableName),
        foreignKeys.filter((row) => row.tableName === tableName),
      ),
    )
    .filter((statement): statement is string => Boolean(statement));
}
