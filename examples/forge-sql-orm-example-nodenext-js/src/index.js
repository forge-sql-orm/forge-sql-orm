// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { applySchemaMigrations } from "forge-sql-orm";
import migration from "./migration/index.js";

export { handler } from "./resolvers/index.js";

export const handlerMigration = async () => {
  return applySchemaMigrations(migration);
};

/**
 * Static web trigger (Runs on Atlassian): the response is declared in manifest.yml and the
 * function only selects it with `outputKey`.
 *
 * @returns {Promise<{ outputKey: "ok" | "error" }>}
 */
export const applyMigrations = async () => {
  const { statusCode } = await applySchemaMigrations(migration);
  return { outputKey: statusCode >= 200 && statusCode < 300 ? "ok" : "error" };
};
