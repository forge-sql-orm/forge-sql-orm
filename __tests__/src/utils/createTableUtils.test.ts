// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { describe, it, expect, vi } from "vitest";
import {
  buildColumnDefinition,
  buildCreateTableStatement,
  quoteIdentifier,
  quoteString,
  generateCreateTableStatements,
  InformationSchemaColumn,
} from "../../../src/utils/createTableUtils";
import { forgeDriver } from "../../../src/utils/forgeDriver";

vi.mock("../../../src/utils/forgeDriver", () => ({
  forgeDriver: vi.fn(),
}));

const column = (overrides: Partial<InformationSchemaColumn> = {}): InformationSchemaColumn => ({
  tableName: "t",
  columnName: "c",
  position: 1,
  columnType: "int",
  isNullable: "NO",
  columnDefault: null,
  extra: "",
  generationExpression: null,
  columnComment: "",
  ...overrides,
});

describe("createTableUtils", () => {
  describe("quoting", () => {
    it("should quote identifiers and escape backticks", () => {
      expect(quoteIdentifier("users")).toBe("`users`");
      expect(quoteIdentifier("we`ird")).toBe("`we``ird`");
    });

    it("should quote strings and escape quotes and backslashes", () => {
      expect(quoteString("it's")).toBe("'it''s'");
      expect(quoteString("a\\b")).toBe("'a\\\\b'");
    });
  });

  describe("buildColumnDefinition", () => {
    it("should build a NOT NULL column", () => {
      expect(buildColumnDefinition(column())).toBe("`c` int NOT NULL");
    });

    it("should build a nullable column with DEFAULT NULL", () => {
      expect(buildColumnDefinition(column({ isNullable: "YES", columnType: "text" }))).toBe(
        "`c` text DEFAULT NULL",
      );
    });

    it("should quote literal defaults", () => {
      expect(
        buildColumnDefinition(column({ columnType: "varchar(10)", columnDefault: "it's" })),
      ).toBe("`c` varchar(10) NOT NULL DEFAULT 'it''s'");
    });

    it("should keep CURRENT_TIMESTAMP and ON UPDATE as expressions", () => {
      expect(
        buildColumnDefinition(
          column({
            columnType: "timestamp",
            columnDefault: "CURRENT_TIMESTAMP",
            extra: "DEFAULT_GENERATED on update CURRENT_TIMESTAMP",
          }),
        ),
      ).toBe("`c` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    });

    it("should wrap other expression defaults in parentheses", () => {
      expect(
        buildColumnDefinition(
          column({ columnDefault: "lower(`x`)", extra: "DEFAULT_GENERATED", columnType: "text" }),
        ),
      ).toBe("`c` text NOT NULL DEFAULT (lower(`x`))");
    });

    it("should keep CURRENT_TIMESTAMP as an expression even without DEFAULT_GENERATED", () => {
      expect(
        buildColumnDefinition(
          column({ columnType: "timestamp", columnDefault: "CURRENT_TIMESTAMP", extra: "" }),
        ),
      ).toBe("`c` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP");
      expect(
        buildColumnDefinition(
          column({ columnType: "datetime(3)", columnDefault: "CURRENT_TIMESTAMP(3)", extra: "" }),
        ),
      ).toBe("`c` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
    });

    it("should keep CURRENT_TIMESTAMP quoted in a string column", () => {
      expect(
        buildColumnDefinition(
          column({ columnType: "varchar(32)", columnDefault: "CURRENT_TIMESTAMP", extra: "" }),
        ),
      ).toBe("`c` varchar(32) NOT NULL DEFAULT 'CURRENT_TIMESTAMP'");
    });

    it("should keep the bit literal default of a BIT column", () => {
      expect(buildColumnDefinition(column({ columnType: "bit(1)", columnDefault: "b'1'" }))).toBe(
        "`c` bit(1) NOT NULL DEFAULT b'1'",
      );
      // a plain string default of another type is still quoted
      expect(
        buildColumnDefinition(column({ columnType: "varchar(10)", columnDefault: "b'1'" })),
      ).toBe("`c` varchar(10) NOT NULL DEFAULT 'b''1'''");
    });

    it("should keep a UUID default of a varchar(36) column", () => {
      expect(
        buildColumnDefinition(
          column({
            columnDefault: "uuid()",
            extra: "DEFAULT_GENERATED",
            columnType: "varchar(36)",
          }),
        ),
      ).toBe("`c` varchar(36) NOT NULL DEFAULT (uuid())");
    });

    it("should keep a uuid_to_bin(uuid()) default of a binary(16) column", () => {
      expect(
        buildColumnDefinition(
          column({
            columnDefault: "uuid_to_bin(uuid())",
            extra: "DEFAULT_GENERATED",
            columnType: "binary(16)",
          }),
        ),
      ).toBe("`c` binary(16) NOT NULL DEFAULT (uuid_to_bin(uuid()))");
    });

    it("should keep AUTO_RANDOM (with and without shard bits)", () => {
      expect(buildColumnDefinition(column({ columnType: "bigint", extra: "auto_random" }))).toBe(
        "`c` bigint NOT NULL AUTO_RANDOM",
      );
      expect(buildColumnDefinition(column({ columnType: "bigint", extra: "auto_random(5)" }))).toBe(
        "`c` bigint NOT NULL AUTO_RANDOM(5)",
      );
      expect(
        buildColumnDefinition(column({ columnType: "bigint", extra: "AUTO_RANDOM(5,64)" })),
      ).toBe("`c` bigint NOT NULL AUTO_RANDOM(5,64)");
    });

    it("should add AUTO_INCREMENT and COMMENT", () => {
      expect(
        buildColumnDefinition(column({ extra: "auto_increment", columnComment: "the id" })),
      ).toBe("`c` int NOT NULL AUTO_INCREMENT COMMENT 'the id'");
    });

    it("should build generated columns without a default", () => {
      expect(
        buildColumnDefinition(
          column({
            columnType: "int",
            isNullable: "YES",
            extra: "STORED GENERATED",
            generationExpression: "`a` + 1",
          }),
        ),
      ).toBe("`c` int GENERATED ALWAYS AS (`a` + 1) STORED");
      expect(
        buildColumnDefinition(
          column({ extra: "VIRTUAL GENERATED", generationExpression: "`a` + 1" }),
        ),
      ).toBe("`c` int GENERATED ALWAYS AS (`a` + 1) VIRTUAL NOT NULL");
    });
  });

  describe("buildCreateTableStatement", () => {
    it("should return undefined for a table without columns", () => {
      expect(buildCreateTableStatement("t", [], [], [])).toBeUndefined();
    });

    it("should order columns by position and put the primary key first", () => {
      const statement = buildCreateTableStatement(
        "t",
        [
          column({ columnName: "b", position: 2 }),
          column({ columnName: "a", position: 1, extra: "auto_increment" }),
        ],
        [
          {
            tableName: "t",
            indexName: "uq",
            nonUnique: 0,
            seqInIndex: 1,
            columnName: "b",
            subPart: null,
          },
          {
            tableName: "t",
            indexName: "PRIMARY",
            nonUnique: 0,
            seqInIndex: 1,
            columnName: "a",
            subPart: null,
          },
        ],
        [],
      );
      expect(statement).toBe(
        "CREATE TABLE IF NOT EXISTS `t` (\n  `a` int NOT NULL AUTO_INCREMENT,\n  `b` int NOT NULL,\n  PRIMARY KEY (`a`),\n  UNIQUE KEY `uq` (`b`)\n)",
      );
    });

    it("should build composite and prefix indexes in sequence order", () => {
      const statement = buildCreateTableStatement(
        "t",
        [
          column({ columnName: "a" }),
          column({ columnName: "b", columnType: "varchar(255)", position: 2 }),
        ],
        [
          {
            tableName: "t",
            indexName: "idx",
            nonUnique: 1,
            seqInIndex: 2,
            columnName: "b",
            subPart: 20,
          },
          {
            tableName: "t",
            indexName: "idx",
            nonUnique: 1,
            seqInIndex: 1,
            columnName: "a",
            subPart: null,
          },
          {
            tableName: "t",
            indexName: "expr",
            nonUnique: 1,
            seqInIndex: 1,
            columnName: null,
            subPart: null,
          },
        ],
        [],
      );
      expect(statement).toContain("KEY `idx` (`a`,`b`(20))");
      expect(statement).not.toContain("expr");
    });

    it("should skip a whole index that contains an expression member", () => {
      const index = (indexName: string, seqInIndex: number, columnName: string | null) => ({
        tableName: "t",
        indexName,
        nonUnique: indexName === "uq_expr" ? 0 : 1,
        seqInIndex,
        columnName,
        subPart: null,
      });
      const statement = buildCreateTableStatement(
        "t",
        [column({ columnName: "a", position: 1 }), column({ columnName: "b", position: 2 })],
        [index("uq_expr", 1, "a"), index("uq_expr", 2, null), index("idx_b", 1, "b")],
        [],
      );
      expect(statement).not.toContain("uq_expr");
      expect(statement).toContain("KEY `idx_b` (`b`)");
    });

    it("should build composite foreign keys with referential rules", () => {
      const statement = buildCreateTableStatement(
        "t",
        [column({ columnName: "a" }), column({ columnName: "b", position: 2 })],
        [],
        [
          {
            tableName: "t",
            constraintName: "fk",
            columnName: "b",
            position: 2,
            referencedTableName: "p",
            referencedColumnName: "y",
            updateRule: "RESTRICT",
            deleteRule: "SET NULL",
          },
          {
            tableName: "t",
            constraintName: "fk",
            columnName: "a",
            position: 1,
            referencedTableName: "p",
            referencedColumnName: "x",
            updateRule: "RESTRICT",
            deleteRule: "SET NULL",
          },
        ],
      );
      expect(statement).toContain(
        "CONSTRAINT `fk` FOREIGN KEY (`a`,`b`) REFERENCES `p` (`x`,`y`) ON DELETE SET NULL ON UPDATE RESTRICT",
      );
    });
  });
  describe("generateCreateTableStatements", () => {
    // forgeDriver returns rows positionally, in the order of the selected fields
    const mockDriver = (rows: {
      columns?: unknown[][];
      indexes?: unknown[][];
      foreignKeys?: unknown[][];
      tables?: unknown[][];
    }) =>
      vi.mocked(forgeDriver).mockImplementation((async (query: string) => {
        if (query.includes("`KEY_COLUMN_USAGE`")) return { rows: rows.foreignKeys ?? [] };
        if (query.includes("`STATISTICS`")) return { rows: rows.indexes ?? [] };
        if (query.includes("`TABLES`")) return { rows: rows.tables ?? [] };
        if (query.includes("`COLUMNS`")) return { rows: rows.columns ?? [] };
        return { rows: [] };
      }) as any);

    it("should not query anything for an empty table list", async () => {
      expect(await generateCreateTableStatements([])).toEqual([]);
      expect(forgeDriver).not.toHaveBeenCalled();
    });

    it("should read INFORMATION_SCHEMA with Drizzle queries and build the statements", async () => {
      mockDriver({
        columns: [
          ["users", "id", 1, "int", "NO", null, "auto_increment", null, ""],
          ["users", "name", 2, "varchar(200)", "YES", null, "", null, ""],
          ["orders", "id", 1, "int", "NO", null, "", null, ""],
          ["orders", "user_id", 2, "int", "NO", null, "", null, ""],
        ],
        indexes: [
          ["users", "PRIMARY", 0, 1, "id", null],
          ["orders", "PRIMARY", 0, 1, "id", null],
          ["orders", "idx_user", 1, 1, "user_id", null],
        ],
        foreignKeys: [["orders", "fk_user", "user_id", 1, "users", "id", "NO ACTION", "CASCADE"]],
      });

      const statements = await generateCreateTableStatements(["users", "orders"]);

      expect(statements).toEqual([
        "CREATE TABLE IF NOT EXISTS `users` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `name` varchar(200) DEFAULT NULL,\n  PRIMARY KEY (`id`)\n)",
        "CREATE TABLE IF NOT EXISTS `orders` (\n  `id` int NOT NULL,\n  `user_id` int NOT NULL,\n  PRIMARY KEY (`id`),\n  KEY `idx_user` (`user_id`),\n  CONSTRAINT `fk_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE\n)",
      ]);

      const queries = vi.mocked(forgeDriver).mock.calls.map(([query]) => query);
      expect(queries).toHaveLength(4);
      for (const query of queries) {
        expect(query).toContain("`information_schema`");
        expect(query).toContain("DATABASE()");
        expect(query.toUpperCase()).not.toContain("SHOW CREATE TABLE");
      }
      // the tables are passed as parameters of the IN (...) filter
      expect(vi.mocked(forgeDriver).mock.calls[0][1]).toEqual(["users", "orders"]);
    });

    it("should complete AUTO_RANDOM of the primary key from TIDB_ROW_ID_SHARDING_INFO", async () => {
      mockDriver({
        columns: [
          ["users", "id", 1, "bigint(20)", "NO", null, "auto_random", null, ""],
          ["users", "name", 2, "varchar(200)", "YES", null, "", null, ""],
          ["events", "id", 1, "bigint(20)", "NO", null, "", null, ""],
          ["plain", "id", 1, "bigint(20)", "NO", null, "", null, ""],
        ],
        indexes: [
          ["users", "PRIMARY", 0, 1, "id", null],
          ["events", "PRIMARY", 0, 1, "id", null],
          ["plain", "PRIMARY", 0, 1, "id", null],
        ],
        tables: [
          ["users", "PK_AUTO_RANDOM_BITS=5"],
          ["events", "PK_AUTO_RANDOM_BITS=3, RANGE_BITS=54"],
          ["plain", null],
        ],
      });

      const statements = await generateCreateTableStatements(["users", "events", "plain"]);

      expect(statements[0]).toContain("`id` bigint(20) NOT NULL AUTO_RANDOM(5),");
      expect(statements[1]).toContain("`id` bigint(20) NOT NULL AUTO_RANDOM(3,54),");
      expect(statements[2]).toContain("`id` bigint(20) NOT NULL,");
    });

    it("should apply AUTO_RANDOM only to the first column of a composite primary key", async () => {
      mockDriver({
        columns: [
          ["t", "id", 1, "bigint(20)", "NO", null, "", null, ""],
          ["t", "tenant", 2, "varchar(20)", "NO", null, "", null, ""],
        ],
        indexes: [
          ["t", "PRIMARY", 0, 1, "id", null],
          ["t", "PRIMARY", 0, 2, "tenant", null],
        ],
        tables: [["t", "PK_AUTO_RANDOM_BITS=5"]],
      });

      const [statement] = await generateCreateTableStatements(["t"]);

      expect(statement).toContain("`id` bigint(20) NOT NULL AUTO_RANDOM(5),");
      expect(statement).toContain("`tenant` varchar(20) NOT NULL,");
    });

    it("should still build the statements when TIDB_ROW_ID_SHARDING_INFO cannot be read", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.mocked(forgeDriver).mockImplementation((async (query: string) => {
        if (query.includes("`TABLES`")) throw new Error("unknown column");
        if (query.includes("`COLUMNS`")) {
          return {
            rows: [["users", "id", 1, "bigint(20)", "NO", null, "auto_random(5)", null, ""]],
          };
        }
        return { rows: [] };
      }) as any);

      const statements = await generateCreateTableStatements(["users"]);

      expect(statements[0]).toContain("`id` bigint(20) NOT NULL AUTO_RANDOM(5)");
    });

    it("should skip tables that have no columns", async () => {
      mockDriver({ columns: [["users", "id", 1, "int", "NO", null, "", null, ""]] });

      const statements = await generateCreateTableStatements(["users", "missing"]);

      expect(statements).toHaveLength(1);
      expect(statements[0]).toContain("`users`");
    });
  });
});
