// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

export type CreatedResponseDataType = {
  id: number;
  testDateColumn: Date;
  testNameColumn: string;
  version: number | Date;
};

export type CreatedResponse = {
  testDataId: CreatedResponseDataType;
  testDataOptimisticNumberId: CreatedResponseDataType;
  testDataOptimisticDateId: CreatedResponseDataType;
  testDataOptimisticTimeStampId: CreatedResponseDataType;
};

export enum UPDATE_TYPE_ENUM {
  WITHOUT_VERSIONING,
  OPTIMISTIC_NUMBER,
  OPTIMISTIC_DATE,
  OPTIMISTIC_TIMESTAMP,
}

export const UPDATE_TYPES: UPDATE_TYPE[] = Object.keys(UPDATE_TYPE_ENUM).filter((key) =>
  isNaN(Number(key)),
) as UPDATE_TYPE[];

export type UPDATE_TYPE = keyof typeof UPDATE_TYPE_ENUM;

/**
 * How the update is executed on the backend:
 * - BY_ID: `forgeSQL.modifyWithVersioning().updateById(...)`
 * - CONTEXT: native Drizzle `update().set().where()` inside `forgeSQL.executeWithVersioningContext(...)`
 */
export type UPDATE_MODE = "BY_ID" | "CONTEXT";

export const UPDATE_MODES: Record<UPDATE_MODE, { title: string; description: string }> = {
  BY_ID: {
    title: "By id (modifyWithVersioning)",
    description:
      "forgeSQL.modifyWithVersioning().updateById(data, table): the ORM builds WHERE id = ? AND version = ? from the version you send.",
  },
  CONTEXT: {
    title: "Drizzle context (executeWithVersioningContext)",
    description:
      "forgeSQL.executeWithVersioningContext(() => forgeSQL.update(table).set(...).where(and(eq(id), eq(version)))): regular Drizzle query, optimistic locking is enforced by the context.",
  },
};
