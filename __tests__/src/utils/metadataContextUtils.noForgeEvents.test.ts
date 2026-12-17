// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  saveMetaDataToContext,
  metadataQueryContext,
  MetadataQueryContext,
  normalizeSqlForLoggingRegex,
} from "../../../src/utils/metadataContextUtils";
import { ForgeSqlOperation } from "../../../src/core/ForgeSQLQueryBuilder";

// Simulate a project where the optional peer dependency `@forge/events` is not installed
vi.mock("@forge/events", () => {
  throw new Error("Cannot find module '@forge/events'");
});

describe("metadataContextUtils without @forge/events", () => {
  let explainAnalyzeRaw: ReturnType<typeof vi.fn>;
  let mockContext: MetadataQueryContext;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    explainAnalyzeRaw = vi.fn().mockResolvedValue([]);
    const forgeSQLORM = {
      analyze: vi.fn().mockReturnValue({ explainAnalyzeRaw }),
      normalizationSQL: vi.fn((sql: string) => normalizeSqlForLoggingRegex(sql)),
    } as unknown as ForgeSqlOperation;
    mockContext = {
      totalDbExecutionTime: 0,
      totalResponseSize: 0,
      beginTime: new Date(),
      statistics: [],
      printQueriesWithPlan: vi.fn(),
      forgeSQLORM,
      options: { mode: "TopSlowest", topQueries: 1, asyncQueueName: "testQueue" },
    };
    vi.spyOn(metadataQueryContext, "getStore").mockReturnValue(mockContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs a warning and falls back to synchronous execution", async () => {
    await saveMetaDataToContext("SELECT 1", [], {
      dbExecutionTime: 100,
      responseSize: 1024,
      fields: [],
    });
    await mockContext.printQueriesWithPlan();

    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('"@forge/events" is not installed'),
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining("falling back to synchronous execution"),
    );
    expect(explainAnalyzeRaw).toHaveBeenCalled();
  });
});
