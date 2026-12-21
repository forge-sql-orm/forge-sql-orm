// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import { getAppContext, webTrigger } from "@forge/api";
import { makeResolver } from "@forge/resolver";
import { fetchSchemaWebTrigger } from "forge-sql-orm";

export type TriggerInfo = {
  key: string;
  title: string;
  url: string;
  /** true when the trigger is protected by the DEVELOPMENT/STAGING environment guard */
  guarded: boolean;
  /** true when the trigger deletes data */
  destructive: boolean;
};

export type WebTriggersResult = {
  environmentType: string;
  triggers: TriggerInfo[];
};

export type FetchSchemaResult = { statusCode: number; body: string };

type ResolverDefinitions = {
  getWebTriggers: () => WebTriggersResult;
  fetchSchema: () => FetchSchemaResult;
};

const TRIGGERS = [
  { key: "apply-migrations", title: "Apply migrations", guarded: false, destructive: false },
  { key: "slow-query", title: "Slow queries (last hour)", guarded: false, destructive: false },
  { key: "clear-cache", title: "Clear expired cache", guarded: false, destructive: false },
  { key: "drop-migrations", title: "Drop migrations", guarded: true, destructive: true },
  { key: "drop-tables", title: "Drop tables", guarded: true, destructive: true },
];

export const handler = makeResolver<ResolverDefinitions>({
  getWebTriggers: async () => {
    const triggers = await Promise.all(
      TRIGGERS.map(async (trigger) => ({
        ...trigger,
        url: await webTrigger.getUrl(trigger.key),
      })),
    );
    return { environmentType: getAppContext()?.environmentType ?? "unknown", triggers };
  },

  // fetchSchemaWebTrigger returns the schema in the response body, which a static web trigger
  // cannot do, so it is called from the resolver. The environment guard still applies: outside
  // DEVELOPMENT and STAGING it returns statusCode 500 with the guard message.
  fetchSchema: async () => {
    const { statusCode, body } = await fetchSchemaWebTrigger();
    return { statusCode, body: body ?? "" };
  },
});
