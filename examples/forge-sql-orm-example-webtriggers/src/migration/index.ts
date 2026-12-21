// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import type { MigrationRunner } from "@forge/sql/out/migration";

export default async (migrationRunner: MigrationRunner): Promise<MigrationRunner> => {
  return migrationRunner
    .enqueue(
      "v1_MIGRATION0",
      // AUTO_RANDOM primary key: lets "Fetch schema" show that the schema export keeps it
      "CREATE TABLE IF NOT EXISTS `users` ( `id` bigint NOT NULL PRIMARY KEY AUTO_RANDOM, `name` varchar(200) )",
    )
    .enqueue(
      "v1_MIGRATION1",
      // UUID primary key stored as binary(16): the schema export must keep DEFAULT (uuid_to_bin(uuid()))
      "CREATE TABLE IF NOT EXISTS `documents` ( `id` binary(16) NOT NULL DEFAULT (uuid_to_bin(uuid())), `title` varchar(200), PRIMARY KEY(`id`) )",
    )
    .enqueue(
      "v1_MIGRATION2",
      // classic AUTO_INCREMENT primary key
      "CREATE TABLE IF NOT EXISTS `tickets` ( `id` int NOT NULL AUTO_INCREMENT, `subject` varchar(200), PRIMARY KEY(`id`) )",
    )
    .enqueue(
      "v1_MIGRATION3",
      // DEFAULT CURRENT_TIMESTAMP, ON UPDATE and a BIT default: "Fetch schema" must keep them as expressions/literals
      "CREATE TABLE IF NOT EXISTS `settings` ( `id` int NOT NULL AUTO_INCREMENT, `enabled` bit(1) NOT NULL DEFAULT b'1', `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP, `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, PRIMARY KEY(`id`) )",
    );
};
