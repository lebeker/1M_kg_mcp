---
type: Design decision
title: Platform architecture
description: Application boundaries, graph operations and persistent storage.
timestamp: 2026-12-24T11:09:17Z
---

# Platform architecture

Use a pnpm TypeScript monorepo with two applications. The React web app manages
accounts, graphs and widgets. One NestJS backend has independent web API and
MCP modules. Both use shared graph operations and permissions. Keep MCP free
of web controllers and browser sessions so it can move to a separate process.

Graphs can stand alone or reference each other. Support sharing a selected
fragment and cloning a fragment into an independently editable graph.
[Discovery](./discovery.md) must respect access to each fragment.

## Backend responsibilities

Web and MCP call shared operations for permissions and input binding.
Models define the data and input schemas. MCP owns tool registration and
the HTML wrapper. One NestJS storage provider implements the asynchronous
`Storage` contract for both graph nodes and private widgets.

## Persistent storage

PostgreSQL owns users, graph lifecycle, memberships and private widgets.
Dgraph owns the contents of every graph. The backend checks the user's
role in PostgreSQL before querying the corresponding Dgraph root.
pgvector is installed for M5. See [M3](m3.md) for the schema, recovery
protocol, measurements and proposed reference model.
