// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { topSlowestStatementLastHourTrigger } from "../../../src/webtriggers/topSlowestStatementLastHourTrigger";
import { ForgeSqlOperation } from "../../../src/core/ForgeSQLQueryBuilder";

describe("topSlowestStatementLastHourTrigger (deprecated)", () => {
  let mockOrm: ForgeSqlOperation;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockOrm = {} as ForgeSqlOperation;
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("should only log a deprecation warning and return 200", async () => {
    const result = await topSlowestStatementLastHourTrigger(mockOrm);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain("deprecated");
    expect(result.statusCode).toBe(200);
    expect(result.body).toContain("deprecated");
  });

  it("should ignore options and not touch the ORM", async () => {
    const result = await topSlowestStatementLastHourTrigger(mockOrm, {
      hours: 6,
      warnThresholdMs: 500,
      topN: 5,
    });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(result.statusCode).toBe(200);
  });
});
