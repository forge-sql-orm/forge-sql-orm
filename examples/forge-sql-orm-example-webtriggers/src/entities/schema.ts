// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import {
  bigint,
  binary,
  boolean,
  int,
  mysqlTable,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  // AUTO_RANDOM in the migration; Drizzle has no builder for it
  id: bigint("id", { mode: "number" }).primaryKey(),
  name: varchar("name", { length: 200 }),
});

export const documents = mysqlTable("documents", {
  // DEFAULT (uuid_to_bin(uuid())) in the migration
  id: binary("id", { length: 16 }).primaryKey(),
  title: varchar("title", { length: 200 }),
});

export const tickets = mysqlTable("tickets", {
  id: int("id").primaryKey().autoincrement(),
  subject: varchar("subject", { length: 200 }),
});

export const settings = mysqlTable("settings", {
  id: int("id").primaryKey().autoincrement(),
  // bit(1) DEFAULT b'1' in the migration
  enabled: boolean("enabled").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export type User = typeof users.$inferSelect;
