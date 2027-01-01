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
a widget with a `papers` parameter is shown below. See the [M6 calls](#m6-widget-calls) below.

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

## M6 widget calls

Register [the publications example](../examples/publications.json) with
`createWidget`. Use `listWidgets({})` to discover the caller's private widgets.
It returns IDs, names, named inputs and browser dependencies. Use `getWidget`
to inspect code. JavaScript dependencies describe the browser runtime. They
make no claims about agent tools or installed KG apps. Full application
registration belongs to M7.

Each required input takes one of these forms:

```json
{
  "papers": { "nodeType": "publication", "many": true, "description": "Studies of cellular ageing in yeast" },
  "topic": { "nodeType": "topic", "many": false, "description": "Cellular ageing in yeast" },
  "map": { "graph": true, "description": "Biology" }
}
```

A node's type is its exact kg/1 `kind`. Node props have the shape of the
`node` in `getNode`, including `title` and `summary` aliases for label and
description. A graph prop contains the entire `getGraph` result, including
metadata, nodes and edges. Declare it only when the component needs all data.

Call `displayWidget` with the returned `widgetId` and one of these choices:

- **Subject** — `{"widgetId":"…","subject":"What do we have on cellular ageing in yeast?"}`.
  Add `graphId` to restrict M5 search. With only a widget ID the service uses
  each input's description as its query (first 512 characters).
- **Selection** — pass `graphId` and an ordered `nodeIds` array. The first
  matching node fills a single input. Lists receive all selected nodes of
  that kind. Graph inputs receive the containing graph. For a graph-only
  widget pass just `graphId` alongside the widget ID.
- **Explicit** — pass `graphId` and `bindings`, mapping node input names to
  one UUID or an ordered array of UUIDs. Graph inputs use the graph ID.

Automatic binding considers up to 50 M5 hits per query. With a subject,
each typed input searches for the subject together with its own description.
A candidate also needs a subject match on the same node. Only the node's
own passages count, so a matching edge or neighbor cannot promote an
unrelated endpoint. Inputs may share a node in every mode. The interface
has no distinctness constraint.

Single-node inputs have a separate [evidence check](#single-node-evidence).
List inputs return ranked retrieval results. Treat lists as suggestions,
including when a description contains a claim about a publication.

A graph input needs evidence for its description and, when supplied, the
subject. The evidence can come from different records in the same graph.
A graph ID restricts subject search. Passing that ID alone selects the graph
directly. Without a scope, prefer the graph covering the most inputs, then
the greatest sum of best scores per input, then graph UUID. Check every
required input before fetching a full graph. A missing match returns an MCP
error with `missingInputs` and no executable module or partial props.

The web app shows compatible widgets on graph, node and fragment pages.
Expand a suggestion for its MCP arguments. The equivalent catalogue filter
is `listWidgets({graphId, nodeIds})` or `GET /api/widgets?graphId=…&nodeIds=…`
(comma-separated IDs). Omit node IDs for a whole-graph selection.

## Single-node evidence

For automatic single-node inputs, M5 supplies candidates in the selected
graph. The resolver checks each candidate in rank order, independently for
each role. The check sees the subject, the full role description and one
node's kind, label, description and properties. It sees neither the other
inputs nor their scores. A change to the set of inputs can still change
the graph chosen for an unscoped request. Use `graphId` to hold scope fixed.

The [local verifier](../apps/backend/src/storage/role-evidence.ts) uses
Ollama at `127.0.0.1:11434` and the installed `gemma4:12b` model. Only use
a trusted local server. The client refuses redirects and checks the model
listing for remote model or host metadata before submitting any records.
No model is installed by the service. The model receives no author code,
graph ID or credentials from the resolver.

- A supported or contradicted decision requires a quote found in the
  record. Bind the first supported node. A contradiction removes only that
  candidate from this role. A quote verifies provenance, not interpretation.
- If no candidate is supported and some evidence is inconclusive, the MCP
  error names `unresolvedInputs`. This includes absent quotes and records
  too large to send intact (7,000 UTF-8 bytes for the serialized input
  within an 8,192-token context). Unavailable models, invalid responses and
  timeouts also leave the affected role unresolved. Each role has a
  45-second verification budget.
- No retrieved candidate or only contradicted candidates gives
  `missingInputs`. Neither error ships partial props or code.
  Inspect records with `search` and `getNode` and use explicit bindings
  when a person or agent has the necessary evidence.

Model judgments are fallible, particularly with ambiguous wording,
translations or adversarial graph text. The check interprets recorded
claims. It cannot verify external facts or compute citation rankings.

## M6 verification

The [MCP regression tests](../apps/backend/src/widgets.test.ts) exercise
same-kind roles, a finding on one endpoint in both edge orders, and missing
graph evidence with and without a matching node input. All three tests failed
against `88ad5dc` and passed with the resolver fixes using PostgreSQL and
Dgraph.

For the host check, use the [M2 basic-host build](./m2.md#repeat-the-local-test)
and a fresh database. The verification used the unmodified basic-host 2.2.0,
MCP Apps Host client 1.0.0 and Chromium 159.0.8154.6. The host ran on
`localhost:18080` with the sandbox on port 8081 and the backend's
`MCP_HOST_ORIGIN` set to `http://localhost:18080`.

Create the [POC graphs](./poc.md#test-inputs) through `createGraph` and
`addBatch`. Use the [fixture titles and summaries](../apps/backend/src/testing/fixtures/graphs.ts)
and fresh UUIDs. Register [publications.json](../examples/publications.json)
once. Call `displayWidget` from the host with the same widget ID each time.
Keep the views open and repeat in reverse order.

| Calls | Arguments besides widget ID | Delivered papers | Rendered titles in order |
| --- | --- | --- | --- |
| 1, 6 | Biology graph ID and P1 in `nodeIds` | P1 | Replicative lifespan in budding yeast |
| 2, 5 | Only `subject` set to “What do we have on cellular ageing in yeast?” | P1, P2 | Replicative lifespan in budding yeast, Yeast fermentation temperatures |
| 3, 4 | Materials graph ID and P3 in `nodeIds` | P3 | Ageing of steel components |

All six views retained their own titles and summaries. The host read
`ui://kg/widget.html` six times, so this run did not exercise HTML caching.
The host's GET probe received the expected HTTP 405 from the POST-only MCP
endpoint. Tool calls and resource reads succeeded.

The overlap regression failed on `327a9c6` with `missingInputs: ["mostCited"]`.
It now passes through MCP with a subject, descriptions alone, a selection
and explicit bindings. The host check repeated the six calls above and
opened a seventh view with two single publication inputs, “Primary
publication” and “Most cited publication”. The synthetic paper explicitly
described itself as both. A subject request delivered the same node ID to
both props and rendered “Magnetic orientation in migratory birds” under
each heading. This checks role reuse, not citation counting.

### Evidence verification after re-review

On `bd00bec`, the MCP test reproduced a switch from the primary paper to
the paper explicitly denying both roles when a second input was added.
An unrelated prize claim with no supporting evidence also incorrectly
resolved. The first multilingual positive test already passed on that
commit. The expanded test also checks the Ukrainian and Russian denials
after removing the positive record.

The revised resolver passed those tests with Ollama 0.40.21 and local
`gemma4:12b` (digest prefix `c7597fc90b86`). The host check repeated calls
1–6, then opened the two-role widget with the reviewer's paraphrase
“The first study in the series is the most frequently referenced.”
A second record explicitly denied both roles. Both returned IDs belonged
to the first record, and both headings showed its title. The host read
the widget resource seven times.

A separate image catalogue case checks that a retraction in a description
can defeat an exact title match. The test verifies through MCP search
that the retracted record ranks first before checking the widget result.
Other tests cover inconclusive evidence, long records, offline and remote
model responses, invented quotes and explicit binding after uncertainty.
