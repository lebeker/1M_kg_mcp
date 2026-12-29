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

## Application and capability discovery

Widget input binding is not the entire application-selection workflow.
The KG skill also needs to discover full applications by task and inspect
their graph conventions and required/recommended agent capabilities, as it
does with local app declarations. Return that information without claiming
that those capabilities are installed in the host. See the
[client contract](./skill-integration.md#additional-agent-capabilities).

## POC check

The host can learn the UI resource URI from the tool definition before
the backend has selected any data. Test two simultaneous calls to the same
widget with different graph IDs. Each instance must show only its own result,
including when the host reuses the HTML. If the host caches the wrapper,
test passing the resolved input through the per-call tool result instead.

See the [acceptance scenario](./poc.md) for the test inputs.
