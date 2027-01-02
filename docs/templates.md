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
and keep navigation state in memory. The M7 sandbox has no access to the
service origin’s browser storage. Templates stay private.

| Mode | Launch and data |
| --- | --- |
| Hosted | Open the service URL with a graph ID. The service resolves the graph. The launch HTML carries no full graph copy. |
| Free local | Open a standalone page with embedded graph data. The KG skill’s local viewer works offline. There is no cloud synchronization. |

Cloud templates stay on the service. The KG skill can use graph tools for
remote changes. A template editing API is outside the POC.

## Application declaration and agent capabilities

A complete application has domain-facing conventions and may require or
recommend additional skills, plugins and tools. Expose that declaration to
the agent when selecting or launching the application. Do not conflate these
capabilities with the browser JS dependencies accepted by `createTemplate`.
The existing local app declaration and the open question of skill delivery
are described in [KG skill integration](./skill-integration.md#additional-agent-capabilities).

## M7 calls

Run `pnpm db:migrate` before restarting an older installation. Both `pnpm start`
and `pnpm mcp` serve launch links on the backend's loopback port. The local
prototype uses a single caller. Keep the service running and use trusted modules
only. A template receives the entire selected graph and can make network requests.

1. Register [Publications](../examples/publications.json) with `createWidget`
   or inspect existing interfaces with `listWidgets` and `getWidget`.
2. Call `createTemplate` with the following fields. It returns a private
   `templateId` and the declaration. PostgreSQL stores the application and owner.
3. For an existing application, call `listTemplates({})`. Pass its structured
   content to the KG skill's `suggest-hosted` command to rank by task. Review
   conventions and capabilities. Use `getTemplate({templateId})` to inspect code.
4. Call `launchTemplate({templateId, graphId})`. Verify the returned declaration
   and IDs. Pass the structured content to the skill's `open-hosted` command
   to open a separate tab. For inline display use `displayWidget` instead.

The [skill CLI guide](https://github.com/lebeker/1M_kg_skill/blob/96660a20eced1c8f6b1e5b0d8496f98f522606e4/references/apps.md#hosted-discovery)
covers stdin, the loopback origin and the `--print-only` browser handoff.
Use these fields for `createTemplate`.

| Field | Example and contract |
| --- | --- |
| `declaration` | [Library declaration](../examples/library.json) using the [pinned app fields](./skill-integration.md). Supply id, title, purpose, requires, kinds and edges. Extra conventions survive discovery and launch. The local app name remains distinct from service UUIDs. |
| `code` | Contents of [library.js](../examples/library.js) as a string. Default-export a React component accepting `{graph, widgets}`. The graph has the `getGraph` shape. The example follows `fromNodeId` and `toNodeId` and adapts node labels and descriptions to the widget's props. |
| `widgets` | `{"Publications":"<widget UUID>"}`. Choose aliases explicitly because display names can repeat. Use `{}` for a standalone component. Each launch resolves current owner-scoped modules. A deleted widget fails the launch. |
| `dependencies` | `{"react":"19.2.0"}`. The app and its widgets share one import map. Conflicting package versions fail registration or launch. The wrapper supplies React DOM. |

The browser opens `/apps/:templateId?graphId=…`. The HTML contains the IDs and
a loader. A separate GET of `/apps/:templateId/data?graphId=…` rechecks access
and returns current modules and graph records. The parent sends the payload
to a sandboxed frame with scripts enabled and an opaque origin. Use React
state for navigation. Direct access to the service's browser storage is
unavailable in that frame. Module imports require esm.sh connectivity.

## M7 verification

The [browser test](../apps/web/templates.test.mjs) retains the synthetic kg/1
inputs, tool calls and assertions for the [POC](./poc.md). It starts an isolated
database stack and drives the unmodified host. Build the [pinned M2 basic-host](./m2.md#repeat-the-local-test)
through its build step, leaving ports 18080 and 8081 free. Place the
[pinned KG skill](https://github.com/lebeker/1M_kg_skill/tree/96660a20eced1c8f6b1e5b0d8496f98f522606e4)
in `../1M_kg_skill` relative to the repository root, or set `KG_ENGINE`
to its absolute `scripts/kg.py` path. Install Playwright Chromium or set
`CHROMIUM_PATH` to a compatible executable.

```sh
pnpm build
KG_BASIC_HOST=/absolute/path/to/host MCP_HOST_ORIGIN=http://localhost:18080 \
  pnpm --filter backend test --poc
```

Observed in Chromium 159.0.8154.6 and MCP Apps basic-host 2.2.0 from a fresh stack:

| Check | Observation |
| --- | --- |
| Two orders, same widget | Four views stayed open with the correct summaries. The headings were “Replicative lifespan in budding yeast”, “Ageing of steel components”, “Ageing of steel components”, “Replicative lifespan in budding yeast”. Four reads of `ui://kg/widget.html` occurred. The host did not demonstrate resource caching. The SDK test also exercises concurrent calls against a single resource. |
| Subject and scope | The original question returned the Biology T1–P1 fragment. P1 ranked first among publications. Materials returned no hits and the topic input remained missing. |
| Selection | Web and MCP suggested only Publications for P1. The first paper candidate was P1. The client checked its summary and submitted only P1. |
| Hosted discovery | A second declaration without keywords ranked first for its Russian title, Ukrainian purpose term and short term AI. An unrelated query retained both apps as unranked. The CLI reported unknown host availability before the test added an okf manifest under the temporary home’s .codex/skills directory, then found the manifest. |
| Skill and launch | The skill matched the reading app and identified OpenAlex as optional. Its `open-hosted --print-only` output went directly into a new Playwright tab. The URL and loader carried the Biology ID. No fixture node IDs or titles appeared in HTML. The separate data response identified Biology. |
| Navigation | Selecting T1 showed only P1. All publications showed P1 and P2. The application controlled both views. |

The test exercises the skill CLI with scripted MCP calls and browser automation.
It does not measure an autonomous model's application choice or desktop browser
preferences. Separately, a local `new --app viewer`, `add-node` and `render`
produced a file that opened in offline Chromium with one publication and no
cloud identifier.
