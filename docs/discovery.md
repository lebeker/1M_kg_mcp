---
type: Design decision
title: Discovery and input binding
description: How tools match data to widgets in both directions.
timestamp: 2026-12-23T22:03:48Z
---

# Discovery and input binding

A user can start with a subject, a graph fragment or a [widget](./widgets.md).
Search across accessible graphs, subgraphs and nodes. Return a relevant fragment
even when the parent graph covers a much broader subject.

The tool accepts concrete constraints and descriptions. A possible request for
a widget with a `papers` parameter is shown below. The wire format is open.

```json
{
  "papers": {
    "nodeType": "publication",
    "many": true,
    "description": "Studies of cellular ageing in yeast"
  }
}
```

With a graph ID, search within that graph. Without one, use the description
to find plausible graphs. A named input may describe one typed node, a list
of typed nodes or a graph. Check structure and rank candidates by meaning.
The tool fetches the matching data and delivers only the resolved input
as widget props in the per-call tool result. See the [M2 check](./m2.md).

In the other direction, the UI can suggest compatible widgets for a selected
node, subgraph or graph. A preference tool could remember the user's choice.
Semantic relevance and similarity of graph structures are separate search
problems. The structural matching algorithm remains open.

## POC check

The host can learn the UI resource URI from the tool definition before
the backend has selected any data. Test two simultaneous calls to the same
widget with different graph IDs. Each instance must show only its own result,
including when the host reuses the HTML. If the host caches the wrapper,
test passing the resolved input through the per-call tool result instead.

See the [acceptance scenario](./poc.md) for the test inputs.

## M3 API

The temporary demo imports [Biology](../apps/backend/src/testing/fixtures/biology.json) and
[Materials](../apps/backend/src/testing/fixtures/materials.json) at startup. The
`kg/1` projection reads the graph title, node IDs, labels, kinds and optional
descriptions, plus edge endpoints, directions and labels. It rejects duplicate
node IDs and dangling edges. Graph IDs come from the storage registration.

| MCP tool | HTTP POST | Result |
| --- | --- | --- |
| `searchGraphs` | `/api/graphs/search` | Ranked `graphs`, `fragments` and `nodes` arrays |
| `resolveInputs` | `/api/graphs/resolve-inputs` | Named `props` and a list of `missing` names |

Both take the same JSON over either transport. An optional top-level
`graphId` restricts the caller's readable graphs. Unknown and inaccessible
scopes produce empty results. Without a scope, each input searches independently.

For `searchGraphs`, try the following request.

```json
{"query":"Studies on senescence of Saccharomyces cells","nodeType":"publication"}
```

Each fragment represents one edge and its endpoints. Optional `nodeType`
restricts node candidates and requires a matching endpoint in a fragment.
A connected topic can still explain a publication match.

**Temporary search double.** The demo injects [DummySearch](../apps/backend/src/testing/dummy-search.ts)
through [SearchProvider](../apps/backend/src/operations/search.ts). Its hand-written
vocabulary includes the example paraphrase. It exercises transport, permissions
and result shapes. Replace this provider before evaluating semantic quality.
The demo has only one edge, so it cannot establish relative fragment ranking.

For `resolveInputs`, pass the same input declarations accepted by `createWidget`.

```json
{
  "inputs": {
    "papers": {"nodeType":"publication","many":true,"description":"Cellular ageing in yeast"},
    "topic": {"nodeType":"topic","many":false,"description":"Cellular ageing in yeast"},
    "source": {"kind":"graph","description":"Biology"}
  }
}
```

The dummy accepts half the distinct normalized query terms. This produces
false positives. For example, “yeast ageing” also binds the steel paper.
This threshold is private to the test double. Lists keep all
qualifying nodes in rank order. Single inputs take the first match.
Graph props include all nodes and edges of the chosen graph. Missing
singles and graphs return `null`, missing lists return `[]`.

The [integration tests](../apps/backend/src/discovery.test.ts) verified
that the paraphrase ranks Biology and T1–P1 first, with P1 ahead of P2
and P3. Scoping the original question to Materials leaves only P3 in
search and no topic to bind. M2 display still takes explicit bindings,
including the scoped graph ID for a graph prop. M4 connects subject
resolution to widget selection and display.
