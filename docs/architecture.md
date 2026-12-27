---
type: Design decision
title: Platform architecture
description: Application boundaries, graph operations and storage candidates.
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
`Storage` contract for both graph nodes and private widgets. The demo temporarily seeds
`MemoryStorage` from test fixtures. Remove that factory when M6 installs
persistent adapters. The separate `SearchProvider` receives authorized graph
IDs and type constraints so a database can filter candidates before ranking.
`DummySearch` is a test double for exercising the API until real search is wired.

## Open storage choices

- PostgreSQL is a candidate for accounts, subscriptions, preferences and
  component records. Provider-specific login profiles fit JSONB. See
  [authentication and authorization](./authentication.md) for account linking.
- Dgraph is the preferred candidate for knowledge graphs. The representation
  of overlapping graphs, references, clone provenance and grants is open.
- Evaluate vector search against the discovery workload before adding a
  separate store such as LanceDB.

The design assumes neither an organization hierarchy nor database row policies.
