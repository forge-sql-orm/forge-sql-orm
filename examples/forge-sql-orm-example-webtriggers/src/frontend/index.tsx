// SPDX-FileCopyrightText: 2025 Vasyl Zakharchenko
// SPDX-License-Identifier: MIT

import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Button,
  CodeBlock,
  DynamicTable,
  Heading,
  Stack,
  Text,
} from "@forge/react";
import { invoke, router } from "@forge/bridge";

type TriggerInfo = {
  key: string;
  title: string;
  url: string;
  guarded: boolean;
  destructive: boolean;
};
type WebTriggersResult = { environmentType: string; triggers: TriggerInfo[] };
type FetchSchemaResult = { statusCode: number; body: string };

const ALLOWED = ["DEVELOPMENT", "STAGING"];

const head = {
  cells: [
    { key: "trigger", content: "Web trigger" },
    { key: "url", content: "URL" },
    { key: "expected", content: "Expected in this environment" },
    { key: "open", content: "" },
  ],
};

const expected = (trigger: TriggerInfo, environmentType: string): string => {
  if (!trigger.guarded) return 'HTTP 200 {"status": "ok"} (not guarded)';
  return ALLOWED.includes(environmentType)
    ? 'HTTP 200 {"status": "ok"} (allowed)'
    : 'HTTP 500 {"status": "error"} (blocked by the environment guard)';
};

const App = () => {
  const [data, setData] = useState<WebTriggersResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [schema, setSchema] = useState<FetchSchemaResult | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);

  // No external navigation permission is declared on purpose (it is not needed by the library and
  // keeps the app eligible for Runs on Atlassian), so opening may be blocked: copy the URL instead.
  const openTrigger = async (url: string) => {
    try {
      setOpenError(null);
      await router.open(url);
    } catch {
      setOpenError("Could not open the link here: copy the URL from the table into a new tab.");
    }
  };

  const fetchSchema = async () => {
    setSchemaLoading(true);
    try {
      setSchema((await invoke<FetchSchemaResult>("fetchSchema")) as FetchSchemaResult);
    } catch (e) {
      setSchema({ statusCode: 500, body: e instanceof Error ? e.message : "fetchSchema failed" });
    } finally {
      setSchemaLoading(false);
    }
  };

  useEffect(() => {
    const load = async () => {
      try {
        setData((await invoke<WebTriggersResult>("getWebTriggers")) as WebTriggersResult);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load triggers");
      }
    };
    void load();
  }, []);

  if (error) return <Text>Error: {error}</Text>;
  if (!data) return <Text>Loading...</Text>;

  const rows = data.triggers.map((trigger) => ({
    key: trigger.key,
    cells: [
      {
        key: `${trigger.key}-title`,
        content: trigger.destructive ? `${trigger.title} (deletes data)` : trigger.title,
      },
      { key: `${trigger.key}-url`, content: trigger.url },
      { key: `${trigger.key}-expected`, content: expected(trigger, data.environmentType) },
      {
        key: `${trigger.key}-open`,
        content: <Button onClick={() => openTrigger(trigger.url)}>Open in new tab</Button>,
      },
    ],
  }));

  return (
    <Stack space="space.200">
      <Heading as="h2">forge-sql-orm development web triggers</Heading>
      <Text>Current environment: {data.environmentType}</Text>
      <Text>
        Warning: the drop triggers delete data. Use them in development only. The environment guard
        is a safety net, do not rely on it in production: do not declare these triggers in a
        production build at all.
      </Text>
      <Text>
        Guarded triggers must work only in DEVELOPMENT and STAGING (custom environments are
        DEVELOPMENT) and return HTTP 500 in PRODUCTION.
      </Text>
      <DynamicTable head={head} rows={rows} />
      {openError && <Text>{openError}</Text>}
      <Heading as="h3">Fetch schema (called from the resolver)</Heading>
      <Text>
        fetchSchemaWebTrigger returns the schema in the response body, which a static web trigger
        cannot do, so it runs in a resolver and the result is shown here. Expected:{" "}
        {ALLOWED.includes(data.environmentType)
          ? "HTTP 200 with the SQL schema (allowed)"
          : "HTTP 500 with the guard message (blocked by the environment guard)"}
        .
      </Text>
      <Button isDisabled={schemaLoading} onClick={fetchSchema}>
        Fetch schema
      </Button>
      {schema && (
        <Stack space="space.100">
          <Text>HTTP {schema.statusCode}</Text>
          <CodeBlock text={schema.body} language="sql" />
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
