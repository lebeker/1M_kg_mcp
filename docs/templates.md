---
type: Design decision
title: Templates
description: How full applications use graphs in a browser tab.
timestamp: 2026-12-23T22:03:48Z
---

# Templates

A template is a complete application with its own logic, navigation and
expectations about node and edge types. It can depend on the entire graph.
The KG skill opens it in a separate browser tab. Only individual
[widgets](./widgets.md) are presented as MCP Apps.

An author can list available widgets, inspect their interfaces and refer to
them by name in application code. `createTemplate` accepts browser-ready
JavaScript and dependencies. A template can implement its own interactions
and state using browser storage or graph metadata. There is no requirement
to publish templates for reuse.

| Mode | Launch and data |
| --- | --- |
| Hosted | Open the service URL with a graph ID. The service resolves the graph. The launch HTML carries no full graph copy. |
| Free local | Open a standalone page with embedded graph data. Size affects load time and CDN imports may need connectivity. There is no cloud synchronization. |

Cloud templates stay on the service. The KG skill can use graph tools for
remote changes. A template editing API is outside the POC.

## Application declaration and agent capabilities

A complete application has domain-facing conventions and may require or
recommend additional skills, plugins and tools. Expose that declaration to
the agent when selecting or launching the application. Do not conflate these
capabilities with the browser JS dependencies accepted by `createTemplate`.
The existing local app declaration and the open question of skill delivery
are described in [KG skill integration](./skill-integration.md#additional-agent-capabilities).
