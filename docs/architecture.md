---
type: Design decision
title: Platform architecture
description: Application boundaries, graph operations and persistent storage.
timestamp: 2026-12-24T11:09:17Z
---

# Platform architecture

Use a pnpm TypeScript monorepo with two applications. The React web app focuses on
searching accessible graphs, inspecting evidence and exploring neighborhoods.
It also provides account and widget controls as those features arrive. One NestJS backend has independent web API and
MCP modules. Both use shared graph operations and permissions. Keep MCP free
of web controllers and browser sessions so it can move to a separate process.

Graphs can stand alone or reference each other. Support sharing a selected
fragment and cloning a fragment into an independently editable graph.
[Discovery](./discovery.md) must respect access to each fragment.

## Existing client and product boundary

The [KG skill](./skill-integration.md) is the existing local product client.
The service extends its graph and application workflow rather than replacing
its semantics. Application discovery must carry agent capability declarations
as well as graph conventions; application identifiers and browser dependencies
are not interchangeable with them. See the pinned client contracts and
compatibility checks in that design note.

## Backend responsibilities

Web and MCP call shared operations for permissions and input binding.
Models define the data and input schemas. MCP owns tool registration and
the HTML wrapper. Each operation receives only the repositories it needs.
Graph lookup uses Nodes. Widget operations use Widgets and shared graph lookup.
StorageModule also exports Users, Graphs, Memberships and Edges. The local
server injects one configured User into both transports. Hosted requests
remain blocked until per-request authentication is implemented.

## Persistent storage

PostgreSQL owns accounts and private widgets. Dgraph owns graph roots,
memberships and content. Dgraph binds the requested graph through the
caller's access edge and checks its role in the same Dgraph transaction.
pgvector is installed for M5. See [M3](m3.md) for the schema, retry
protocol, measurements and proposed reference model.
