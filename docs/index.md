---
okf_version: "0.1"
---

# MCP design decisions

Update the relevant page when a decision changes. The [implementation roadmap](../ROADMAP.md)
tracks delivery stages. Deferred ideas stay with their design notes.

- [Widgets](./widgets.md) — How authors supply code and share components.
- [Discovery and input binding](./discovery.md) — How tools match data to widgets in both directions.
- [Templates](./templates.md) — How full applications use graphs in a browser tab.
- [Platform architecture](./architecture.md) — Application boundaries, graph operations and persistent storage.
- [KG skill integration and compatibility](./skill-integration.md) — Existing client, application capabilities and compatibility checks.
- [Authentication and authorization](./authentication.md) — Web sign-in, account linking and MCP client access.
- [MCP proof of concept](./poc.md) — Test graph discovery, widget delivery and browser application launch.
- [M2 widget delivery](./m2.md) — Repeat the local host checks and review results.
- [M3 persistent storage](./m3.md) — Run the databases and repeat the restart test.
- [M4 graph operations and exchange](./m4.md) — Use MCP and HTTP to edit, traverse and exchange graphs.
- [Neighborhood benchmarks](./benchmarks/neighborhood.md) — Compare traversal strategies and measure cursor paging.
- [M5 search storage decision](./search-storage.md) — Why Dgraph replaced pgvector, benchmark history and scaling limits.
- [M5 search and discovery](m5.md) — Search, index maintenance and browser verification.
- [M6 widget discovery](./discovery.md#m6-widget-calls) — Review candidates, bind named roles and [verify display in an MCP Apps host](./discovery.md#direct-selection-in-the-apps-host).
- [M7 hosted applications](./templates.md#m7-calls) — Register a template, choose it with the KG skill and [verify browser launch](./templates.md#m7-verification).
