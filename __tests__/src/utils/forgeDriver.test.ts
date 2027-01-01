// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  forgeDriver,
  executeRawSqlWithoutMetadata,
  executeRawUpdateSqlWithoutMetadata,
  resolveQueryTimeoutMs,
  MAX_QUERY_TIMEOUT_MS,
  DEFAULT_QUERY_TIMEOUT_MS,
  isUpdateQueryResponse,
  ForgeSQLMetadata,
} from "../../../src/utils/forgeDriver";

// Mock dependencies
const mockSaveMetaDataToContext = vi.fn();
const mockGetOperationType = vi.fn();
const mockWithTimeout = vi.fn();

// Mock @forge/sql
const mockSqlPrepare = vi.fn();
const mockBindParams = vi.fn();
const mockExecute = vi.fn();

const createMockSqlStatement = () => ({
  bindParams: mockBindParams,
  execute: mockExecute,
});

vi.mock("../../../src/utils/metadataContextUtils", () => ({
  saveMetaDataToContext: (...args: any[]) => mockSaveMetaDataToContext(...args),
}));

vi.mock("../../../src/utils/requestTypeContextUtils", () => ({
  getOperationType: (...args: any[]) => mockGetOperationType(...args),
}));

vi.mock("../../../src/utils/sqlUtils", () => ({
  withTimeout: (...args: any[]) => mockWithTimeout(...args),
}));

vi.mock("@forge/sql", () => ({
  sql: {
    prepare: (...args: any[]) => mockSqlPrepare(...args),
  },
}));

vi.mock("@forge/sql/out/sql", () => ({
  SQL_API_ENDPOINTS: {
    EXECUTE_DDL: "EXECUTE_DDL",
  },
}));

describe("forgeDriver", () => {
  const fieldBuilder = (name: string): ForgeSQLMetadata["fields"][number] => ({
    catalog: "def",
    name,
    schema: "",
    characterSet: 63,
    decimals: 0,
    table: "users",
    orgTable: "users",
    orgName: name,
    flags: 0,
    columnType: 3,
    columnLength: 11,
  });

  // Builds metadata whose ordered `fields` describe the given column names. The
  // Forge SQL API always returns field metadata that matches the columns in the
  // result, so tests should mirror that by listing the columns their rows use.
  const metadataFor = (...names: string[]): ForgeSQLMetadata => ({
    dbExecutionTime: 100,
    responseSize: 1024,
    fields: names.map(fieldBuilder),
  });

  const mockMetadata: ForgeSQLMetadata = metadataFor("id", "name");

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOperationType.mockResolvedValue("QUERY");
    mockWithTimeout.mockImplementation(async (promise) => promise);
    // For execute method: sql.prepare returns synchronously
    // For all method: sql.prepare returns a promise
    // For DDL: sql.prepare(query, SQL_API_ENDPOINTS.EXECUTE_DDL) returns object with bindParams and execute
    mockSqlPrepare.mockImplementation((query: string, endpoint?: string) => {
      // DDL operations use sql.prepare(query, SQL_API_ENDPOINTS.EXECUTE_DDL)
      if (endpoint === "EXECUTE_DDL") {
        return createMockSqlStatement();
      }
      // Check if it's a SELECT query (all method) - return promise
      if (query.trim().toUpperCase().startsWith("SELECT")) {
        return createMockSqlStatement();
      }
      // For execute method (UPDATE/INSERT/DELETE) - return synchronously
      return createMockSqlStatement();
    });
    mockBindParams.mockReturnValue(createMockSqlStatement());
    mockExecute.mockResolvedValue({
      rows: [{ id: 1, name: "Test" }],
      metadata: mockMetadata,
    });
    mockSaveMetaDataToContext.mockResolvedValue(undefined);
  });

  describe("isUpdateQueryResponse", () => {
    it("should return true for valid UpdateQueryResponse", () => {
      const obj = { affectedRows: 1, insertId: 123 };
      expect(isUpdateQueryResponse(obj)).toBe(true);
    });

    it("should return false for null", () => {
      expect(isUpdateQueryResponse(null)).toBe(false);
    });

    it("should return false for non-object", () => {
      expect(isUpdateQueryResponse("string")).toBe(false);
      expect(isUpdateQueryResponse(123)).toBe(false);
      expect(isUpdateQueryResponse(true)).toBe(false);
    });

    it("should return false for object without affectedRows", () => {
      const obj = { insertId: 123 };
      expect(isUpdateQueryResponse(obj)).toBe(false);
    });

    it("should return false for object without insertId", () => {
      const obj = { affectedRows: 1 };
      expect(isUpdateQueryResponse(obj)).toBe(false);
    });

    it("should return false for object with non-number affectedRows", () => {
      const obj = { affectedRows: "1", insertId: 123 };
      expect(isUpdateQueryResponse(obj)).toBe(false);
    });

    it("should return false for object with non-number insertId", () => {
      const obj = { affectedRows: 1, insertId: "123" };
      expect(isUpdateQueryResponse(obj)).toBe(false);
    });
  });

  describe("forgeDriver - DDL operations", () => {
    it("should handle DDL operations with executeDDL", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
        metadata: mockMetadata,
      });

      const result = await forgeDriver("CREATE TABLE users (id INT)", [], "all");

      expect(result).toEqual({ rows: [] });
      expect(mockGetOperationType).toHaveBeenCalled();
      expect(mockSqlPrepare).toHaveBeenCalledWith("CREATE TABLE users (id INT)", "EXECUTE_DDL");
      expect(mockBindParams).toHaveBeenCalledWith([]);
      expect(mockExecute).toHaveBeenCalled();
      expect(mockSaveMetaDataToContext).toHaveBeenCalledWith(
        "CREATE TABLE users (id INT)",
        [],
        mockMetadata,
      );
    });

    it("should handle params for DDL operations", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
        metadata: mockMetadata,
      });

      await forgeDriver("CREATE TABLE users (id INT, name VARCHAR(?))", ["255"], "all");

      expect(mockSqlPrepare).toHaveBeenCalledWith(
        "CREATE TABLE users (id INT, name VARCHAR(?))",
        "EXECUTE_DDL",
      );
      expect(mockBindParams).toHaveBeenCalledWith(["255"]);
    });

    it("should handle null params in DDL operations", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
        metadata: mockMetadata,
      });

      await forgeDriver("CREATE TABLE users (id INT, name VARCHAR(?))", [null], "all");

      expect(mockSqlPrepare).toHaveBeenCalledWith(
        "CREATE TABLE users (id INT, name VARCHAR(?))",
        "EXECUTE_DDL",
      );
      expect(mockBindParams).toHaveBeenCalledWith([null]);
    });

    it("should handle string params with quotes in DDL operations", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
        metadata: mockMetadata,
      });

      await forgeDriver("CREATE TABLE users (name VARCHAR(?))", ["O'Brien"], "all");

      expect(mockSqlPrepare).toHaveBeenCalledWith(
        "CREATE TABLE users (name VARCHAR(?))",
        "EXECUTE_DDL",
      );
      expect(mockBindParams).toHaveBeenCalledWith(["O'Brien"]);
    });

    it("should handle DDL result with UpdateQueryResponse rows", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      const updateResponse = { affectedRows: 1, insertId: 123 };
      mockExecute.mockResolvedValue({
        rows: updateResponse,
        metadata: mockMetadata,
      });

      const result = await forgeDriver("CREATE TABLE users (id INT)", [], "all");

      expect(result).toEqual({
        rows: [updateResponse],
        affectedRows: 1,
        insertId: 123,
      });
    });

    it("should handle DDL result with array rows and execute method", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [{ id: 1 }],
        metadata: mockMetadata,
      });

      const result = await forgeDriver("CREATE TABLE users (id INT)", [], "execute");

      expect(result).toEqual({ rows: [[{ id: 1 }]] });
    });

    it("should handle DDL result with array rows and all method", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [{ id: 1, name: "Test" }],
        metadata: mockMetadata,
      });

      const result = await forgeDriver("CREATE TABLE users (id INT)", [], "all");

      expect(result).toEqual({ rows: [[1, "Test"]] });
    });

    it("should handle DDL result without rows", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        metadata: mockMetadata,
      });

      const result = await forgeDriver("CREATE TABLE users (id INT)", [], "all");

      expect(result).toEqual({ rows: [] });
    });

    it("should handle DDL result without metadata", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
      });

      const result = await forgeDriver("CREATE TABLE users (id INT)", [], "all");

      expect(result).toEqual({ rows: [] });
      expect(mockSaveMetaDataToContext).not.toHaveBeenCalled();
    });
  });

  describe("forgeDriver - execute method (UPDATE/INSERT/DELETE)", () => {
    it("should handle execute method with parameters", async () => {
      const updateResponse = { affectedRows: 1, insertId: 123 };
      mockExecute.mockResolvedValue({
        rows: updateResponse,
        metadata: mockMetadata,
      });

      const result = await forgeDriver(
        "UPDATE users SET name = ? WHERE id = ?",
        ["John", 1],
        "execute",
      );

      expect(result).toEqual({ rows: [updateResponse] });
      expect(mockSqlPrepare).toHaveBeenCalledWith("UPDATE users SET name = ? WHERE id = ?");
      expect(mockBindParams).toHaveBeenCalledWith("John", 1);
      expect(mockSaveMetaDataToContext).toHaveBeenCalledWith(
        "UPDATE users SET name = ? WHERE id = ?",
        ["John", 1],
        mockMetadata,
      );
    });

    it("should handle execute method without parameters", async () => {
      const updateResponse = { affectedRows: 1, insertId: 123 };
      mockExecute.mockResolvedValue({
        rows: updateResponse,
        metadata: mockMetadata,
      });

      const result = await forgeDriver("DELETE FROM users", undefined, "execute");

      expect(result).toEqual({ rows: [updateResponse] });
      expect(mockBindParams).not.toHaveBeenCalled();
      expect(mockSaveMetaDataToContext).toHaveBeenCalledWith("DELETE FROM users", [], mockMetadata);
    });

    it("should handle execute method with empty params array", async () => {
      const updateResponse = { affectedRows: 1, insertId: 123 };
      mockExecute.mockResolvedValue({
        rows: updateResponse,
        metadata: mockMetadata,
      });

      const result = await forgeDriver("DELETE FROM users", [], "execute");

      expect(result).toEqual({ rows: [updateResponse] });
      expect(mockBindParams).toHaveBeenCalledWith();
    });

    it("should handle execute method without rows", async () => {
      mockExecute.mockResolvedValue({
        metadata: mockMetadata,
      });

      const result = await forgeDriver("UPDATE users SET name = ?", ["John"], "execute");

      expect(result).toEqual({ rows: [[]] });
    });

    it("should use withTimeout for execute method", async () => {
      const updateResponse = { affectedRows: 1, insertId: 123 };
      const executePromise = Promise.resolve({
        rows: updateResponse,
        metadata: mockMetadata,
      });
      mockExecute.mockReturnValue(executePromise);
      mockWithTimeout.mockResolvedValue({
        rows: updateResponse,
        metadata: mockMetadata,
      });

      await forgeDriver("UPDATE users SET name = ?", ["John"], "execute");

      expect(mockWithTimeout).toHaveBeenCalledWith(
        executePromise,
        expect.stringContaining("Atlassian @forge/sql did not return"),
        10000,
      );
    });
  });

  describe("forgeDriver - all method (SELECT)", () => {
    it("should handle all method with parameters", async () => {
      mockExecute.mockResolvedValue({
        rows: [{ id: 1, name: "Test" }],
        metadata: mockMetadata,
      });

      const result = await forgeDriver("SELECT * FROM users WHERE id = ?", [1], "all");

      expect(result).toEqual({ rows: [[1, "Test"]] });
      expect(mockSqlPrepare).toHaveBeenCalledWith("SELECT * FROM users WHERE id = ?");
      expect(mockBindParams).toHaveBeenCalledWith(1);
      expect(mockSaveMetaDataToContext).toHaveBeenCalledWith(
        "SELECT * FROM users WHERE id = ?",
        [1],
        mockMetadata,
      );
    });

    it("should handle all method without parameters", async () => {
      mockExecute.mockResolvedValue({
        rows: [{ id: 1, name: "Test" }],
        metadata: mockMetadata,
      });

      const result = await forgeDriver("SELECT * FROM users", undefined, "all");

      expect(result).toEqual({ rows: [[1, "Test"]] });
      expect(mockBindParams).not.toHaveBeenCalled();
      expect(mockSaveMetaDataToContext).toHaveBeenCalledWith(
        "SELECT * FROM users",
        [],
        mockMetadata,
      );
    });

    it("should handle all method with empty params array", async () => {
      mockExecute.mockResolvedValue({
        rows: [{ id: 1, name: "Test" }],
        metadata: mockMetadata,
      });

      const result = await forgeDriver("SELECT * FROM users", [], "all");

      expect(result).toEqual({ rows: [[1, "Test"]] });
      expect(mockBindParams).toHaveBeenCalledWith();
    });

    it("should handle all method without rows", async () => {
      mockExecute.mockResolvedValue({
        metadata: mockMetadata,
      });

      const result = await forgeDriver("SELECT * FROM users WHERE id = ?", [999], "all");

      expect(result).toEqual({ rows: [] });
    });

    it("should transform rows to array of values", async () => {
      mockExecute.mockResolvedValue({
        rows: [
          { id: 1, name: "Test1", email: "test1@example.com" },
          { id: 2, name: "Test2", email: "test2@example.com" },
        ],
        metadata: metadataFor("id", "name", "email"),
      });

      const result = await forgeDriver("SELECT * FROM users", [], "all");

      expect(result).toEqual({
        rows: [
          [1, "Test1", "test1@example.com"],
          [2, "Test2", "test2@example.com"],
        ],
      });
    });

    it("should use withTimeout for all method", async () => {
      const executePromise = Promise.resolve({
        rows: [{ id: 1, name: "Test" }],
        metadata: mockMetadata,
      });
      mockExecute.mockReturnValue(executePromise);
      mockWithTimeout.mockResolvedValue({
        rows: [{ id: 1, name: "Test" }],
        metadata: mockMetadata,
      });

      await forgeDriver("SELECT * FROM users", [], "all");

      expect(mockWithTimeout).toHaveBeenCalledWith(
        executePromise,
        expect.stringContaining("Atlassian @forge/sql did not return"),
        10000,
      );
    });

    it("should handle single row result", async () => {
      mockExecute.mockResolvedValue({
        rows: [{ id: 1, name: "Test" }],
        metadata: mockMetadata,
      });

      const result = await forgeDriver("SELECT * FROM users WHERE id = ?", [1], "all");

      expect(result).toEqual({ rows: [[1, "Test"]] });
    });

    it("should map row values according to the SELECT column order, not the hash key order", async () => {
      // The remote SQL API returns each row as a hash/object. The order of the
      // keys in that hash is NOT guaranteed to match the order of the columns in
      // the SELECT clause. Drizzle consumes the rows positionally, so the driver
      // must align each value with the requested column order rather than relying
      // on the (arbitrary) key ordering returned by the API.
      //
      // Here the query selects "id, name" but the API returns the hash with the
      // keys in the opposite order ("name" before "id"). The driver must still
      // produce [id, name] = [1, "Alice"].
      mockExecute.mockResolvedValue({
        // Note the reversed key order compared to the SELECT clause below.
        rows: [{ name: "Alice", id: 1 }],
        // Field metadata reflects the SELECT column order: id, then name.
        metadata: metadataFor("id", "name"),
      });

      const result = await forgeDriver("SELECT id, name FROM users", [], "all");

      // Expected: values aligned to the SELECT column order (id first, then name).
      expect(result).toEqual({ rows: [[1, "Alice"]] });
    });
  });

  describe("edge cases", () => {
    it("should handle undefined params for DDL", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
        metadata: mockMetadata,
      });

      await forgeDriver("CREATE TABLE users (id INT)", undefined, "all");

      expect(mockSqlPrepare).toHaveBeenCalledWith("CREATE TABLE users (id INT)", "EXECUTE_DDL");
      expect(mockBindParams).toHaveBeenCalledWith([]);
    });

    it("should handle numeric params in DDL", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
        metadata: mockMetadata,
      });

      await forgeDriver("CREATE TABLE users (id INT, count INT(?))", [100], "all");

      expect(mockSqlPrepare).toHaveBeenCalledWith(
        "CREATE TABLE users (id INT, count INT(?))",
        "EXECUTE_DDL",
      );
      expect(mockBindParams).toHaveBeenCalledWith([100]);
    });

    it("should handle multiple params in DDL", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: [],
        metadata: mockMetadata,
      });

      await forgeDriver(
        "CREATE TABLE users (id INT, name VARCHAR(?), age INT(?))",
        ["255", 50],
        "all",
      );

      expect(mockSqlPrepare).toHaveBeenCalledWith(
        "CREATE TABLE users (id INT, name VARCHAR(?), age INT(?))",
        "EXECUTE_DDL",
      );
      expect(mockBindParams).toHaveBeenCalledWith(["255", 50]);
    });

    it("should handle DDL result with non-array, non-UpdateQueryResponse rows", async () => {
      mockGetOperationType.mockResolvedValue("DDL");
      mockExecute.mockResolvedValue({
        rows: "some string" as any,
        metadata: mockMetadata,
      });

      const result = await forgeDriver("CREATE TABLE users (id INT)", [], "all");

      expect(result).toEqual({ rows: [] });
    });
  });
});

describe("executeRawSqlWithoutMetadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBindParams.mockReturnThis();
    mockSqlPrepare.mockReturnValue(createMockSqlStatement());
  });

  it("binds params natively and returns rows without saving metadata", async () => {
    mockExecute.mockResolvedValue({ rows: [{ id: 1 }], metadata: {} });

    const rows = await executeRawSqlWithoutMetadata("SELECT * FROM t WHERE a = ? AND b = ?", [
      1,
      "x",
    ]);

    expect(mockSqlPrepare).toHaveBeenCalledWith("SELECT * FROM t WHERE a = ? AND b = ?");
    expect(mockBindParams).toHaveBeenCalledWith(1, "x");
    expect(rows).toEqual([{ id: 1 }]);
    expect(mockSaveMetaDataToContext).not.toHaveBeenCalled();
  });

  it("does not bind when there are no params", async () => {
    mockExecute.mockResolvedValue({ rows: [] });

    await expect(executeRawSqlWithoutMetadata("SELECT 1")).resolves.toEqual([]);
    expect(mockBindParams).not.toHaveBeenCalled();
  });
});

describe("executeRawUpdateSqlWithoutMetadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBindParams.mockReturnThis();
    mockSqlPrepare.mockReturnValue(createMockSqlStatement());
  });

  it("binds params natively and returns the update response without saving metadata", async () => {
    const response = { affectedRows: 1, insertId: 0 };
    mockExecute.mockResolvedValue({ rows: response });

    const result = await executeRawUpdateSqlWithoutMetadata("UPDATE t SET a = ? WHERE id = ?", [
      "x",
      1,
    ]);

    expect(mockBindParams).toHaveBeenCalledWith("x", 1);
    expect(result).toEqual(response);
    expect(mockSaveMetaDataToContext).not.toHaveBeenCalled();
  });
});

describe("raw SQL logging without metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBindParams.mockReturnThis();
    mockSqlPrepare.mockReturnValue(createMockSqlStatement());
    mockExecute.mockResolvedValue({ rows: [] });
  });

  it("logs only the SQL text, never the params, when logRawSqlQuery is true", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    await executeRawSqlWithoutMetadata("SELECT * FROM t WHERE a = ?", ["secret"], true);
    await executeRawUpdateSqlWithoutMetadata("UPDATE t SET a = ?", ["secret"], true);

    expect(debug).toHaveBeenCalledWith("Executing with SQL SELECT * FROM t WHERE a = ?");
    expect(debug).toHaveBeenCalledWith("Executing Update with SQL UPDATE t SET a = ?");
    expect(JSON.stringify(debug.mock.calls)).not.toContain("secret");
    debug.mockRestore();
  });

  it("does not log when logRawSqlQuery is not set", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    await executeRawSqlWithoutMetadata("SELECT 1");
    await executeRawUpdateSqlWithoutMetadata("UPDATE t SET a = 1");

    expect(debug).not.toHaveBeenCalled();
    debug.mockRestore();
  });
});

describe("queryTimeoutMs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOperationType.mockResolvedValue("DML");
    mockBindParams.mockReturnThis();
    mockSqlPrepare.mockReturnValue(createMockSqlStatement());
    mockWithTimeout.mockImplementation(async (promise) => promise);
    mockExecute.mockResolvedValue({ rows: [], metadata: {} });
  });

  it("uses the 10 second default", async () => {
    await forgeDriver("SELECT 1", [], "all");

    expect(DEFAULT_QUERY_TIMEOUT_MS).toBe(10000);
    expect(mockWithTimeout).toHaveBeenCalledWith(expect.anything(), expect.any(String), 10000);
  });

  it("uses a custom timeout and reports it in the message", async () => {
    await forgeDriver("UPDATE t SET a = 1", [], "execute", 30000);

    expect(mockWithTimeout).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining("within 30000ms (30 seconds)"),
      30000,
    );
  });

  it("caps an oversized timeout to the largest timer delay", async () => {
    await forgeDriver("SELECT 1", [], "all", 2147483648);

    expect(MAX_QUERY_TIMEOUT_MS).toBe(2147483647);
    expect(mockWithTimeout).toHaveBeenCalledWith(expect.anything(), expect.any(String), 2147483647);
  });

  it("does not apply a driver timeout when it is 0", async () => {
    await forgeDriver("SELECT 1", [], "all", 0);
    await forgeDriver("UPDATE t SET a = 1", [], "execute", 0);

    expect(mockWithTimeout).not.toHaveBeenCalled();
    expect(mockExecute).toHaveBeenCalledTimes(2);
  });

  it("does not apply a driver timeout to DDL when it is 0", async () => {
    mockGetOperationType.mockResolvedValue("DDL");

    await forgeDriver("CREATE TABLE t (id INT)", [], "all", 0);

    expect(mockWithTimeout).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 10000],
    [0, 0],
    [2500, 2500],
    [-1, 10000],
    [Number.NaN, 10000],
    [Number.POSITIVE_INFINITY, 10000],
    [2147483647, 2147483647],
    [2147483648, 2147483647],
    [Number.MAX_SAFE_INTEGER, 2147483647],
  ])("resolveQueryTimeoutMs(%s) = %s", (input, expected) => {
    expect(resolveQueryTimeoutMs(input)).toBe(expected);
  });
});
