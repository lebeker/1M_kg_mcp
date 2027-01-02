# MCP implementation roadmap

**Stage 1 complete.** [M1](README.md#run-locally) and [M2](docs/m2.md) passed.

**M3 complete.** [Persistent storage and CRUD](docs/m3.md) passed verification
and merged in [PR #3](https://github.com/lebeker/1M_kg_mcp/pull/3).

**M4 complete.** [Graph operations and exchange](docs/m4.md) passed verification
in [PR #4](https://github.com/lebeker/1M_kg_mcp/pull/4). See the
[neighborhood benchmarks](docs/benchmarks/neighborhood.md) for traversal and
pagination results.

**M5 complete.** [Search and discovery](docs/m5.md) passed verification in
[PR #7](https://github.com/lebeker/1M_kg_mcp/pull/7). Stage 2 is complete.
The [search storage decision](docs/search-storage.md) records why the original
pgvector plan was replaced by authorization-scoped Dgraph scoring and the
limits of the measurements.

**M6 complete.** [Widget discovery and input binding](docs/discovery.md#m6-widget-calls)
passed [verification](docs/discovery.md#m6-verification) in
[PR #8](https://github.com/lebeker/1M_kg_mcp/pull/8).

**M7 complete.** [Hosted applications](docs/templates.md#m7-calls) passed
the [clean-start browser check](docs/templates.md#m7-verification) with
[service PR #9](https://github.com/lebeker/1M_kg_mcp/pull/9) and
[KG skill PR #1](https://github.com/lebeker/1M_kg_skill/pull/1).
Stage 3 is complete. M8 starts the hosted beta with accounts and client authorization.

Each stage ends with a working result that the next stage can build on.

| Stage | Milestones | Result |
| --- | --- | --- |
| 1. Technical proof | M1–M2 | A real MCP host renders an author-supplied widget with the right data for each call. |
| 2. Graph storage and discovery | M3–M5 | Agents manage persistent graphs through MCP. People search and explore them in the web app. |
| 3. Product POC | M6–M7 | An agent uses the same widget in chat and in a full browser application. |
| 4. Hosted beta | M8–M9 | Users can authorize clients, share data, clone fragments and collaborate. |
| 5. Paid service | M10 | Users can manage a subscription. |

## Stage 1 — Prove code delivery

### M1 · Bootstrap the two applications

- Set up a pnpm TypeScript workspace with a React web app and one NestJS backend.
- Give MCP and the web API separate modules. Both call the same graph operations.
  Start with two synthetic graphs behind a replaceable storage interface.
- Define a shared [caller identity](docs/authentication.md) with an internal
  user ID and granted permissions. Pass it into each graph operation.
- Connect an MCP client and a minimal web page to the same node lookup.

**Exit** — Both resolve the same user and return the same record.
Start MCP without the web controllers
and repeat the lookup. Record the commands for a clean checkout.

### M2 · Render an external widget in an MCP host · requires M1

- Allow an isolated POC to supply a fixed test identity without interactive
  sign-in. Verify that hosted mode rejects unauthenticated protected requests.
- Implement `createWidget`, catalog lookup and display by widget ID. Store
  browser-ready JS, declared inputs and dependencies. Start with explicit node IDs.
- Assemble HTML with esm.sh imports and React startup code. Keep author code
  execution in the client. Verify the host's resource loading and script policy.
- Run the [two-call test](docs/poc.md) before building discovery on this path.

**Exit** — In a named host and version, two simultaneous calls render different
records correctly. Record how each call receives its data. A standalone browser
preview alone cannot establish MCP compatibility.

## Stage 2 — Build a graph database an agent can use

Keep the fixed test identity for local development through M7. Enforce
permissions in shared operations from the first write. The agent must be
able to populate an empty database before we evaluate discovery.

### M3 · Persist and manage graph data · complete

- Implement [persistent storage](docs/architecture.md), schemas and local setup.
  Dgraph owns graphs, membership and typed relationships. PostgreSQL owns
  accounts and private widgets.
- Implement create, read, update and delete through entity repositories
  for graphs, nodes, edges and widgets. Enforce roles, validate endpoints
  and remove incident edges atomically when deleting a node.
- Verify stable IDs, graph isolation, property fidelity and concurrent writes.
  Measure traversal, edits and fragment copies. Document M5 indexing and
  future reference, fragment and clone boundaries.

**Exit** — From a clean checkout, persist a connected graph and private widget,
restart the backend and databases and verify the same content and ownership.
Exercise edits, rejection without partial writes and deletion without orphaned
relationships. Keep synthetic fixtures confined to tests.

### M4 · Expose graph operations and exchange data · complete

- Expose M3 operations through shared services, MCP tools and HTTP routes.
  List accessible graphs, inspect nodes and page through neighborhoods with optional depth.
  Both transports use the same permissions, validation and error semantics.
- Add batch operations and `kg/1` import and export. Keep UUIDs and normalize
  other IDs once on import. Resolve [references](docs/m4.md#import-identifiers)
  across the document while preserving literal values and edge direction.
  Report invalid references by record.
  Define the commit boundary of each batch.

**Exit** — An agent populates an empty database through MCP. The web API
reads the same graph, applies an edit and returns the resulting neighborhood.
Round-trip a `kg/1` document and verify a rejected batch leaves no partial writes.

### M5 · Search and discovery · complete (requires M4)

Budget the search service and web app separately. Both can start after M4
once they agree on result fields, evidence, pagination and access rules.
Stage 2 requires both deliverables.

#### M5a · Search service, MCP and HTTP

- Serve the same ranked results, evidence and pagination through MCP and
  the web app’s HTTP API.
- Generate multilingual passage embeddings and score the authorized subset
  in Dgraph. Specify when creates, edits and deletions become searchable and
  how to rebuild the index. The [storage decision](docs/search-storage.md)
  replaces the original pgvector/ANN direction; it does not change the search
  and discovery requirements.
- Search graphs, fragments and nodes. Apply caller permissions, graph scope
  and type constraints before ranking. Include match evidence and return
  an explicit empty result when nothing fits.
- Evaluate unseen subjects, paraphrases, unrelated records of the same type,
  competing fragments and queries with no relevant results. Record the
  queries, expected results, observed rankings and latency.

**Exit** — Use M4 to add data. A paraphrase finds the expected fragment
ahead of competing fragments. An explicit graph ID excludes a better match
elsewhere. Edit the data and verify the ranking reflects the change. Delete
it and verify it disappears from search, including after an index rebuild.

#### M5b · Search and discovery web app

Build on `apps/web`. The current UUID lookup page is a technical proof.
The main journey starts with a question or topic and ends with a useful
node or fragment in its graph context.

| Work to estimate separately | Deliverable |
| --- | --- |
| Search and results | Search across accessible graphs, narrow by graph and kind, show excerpts, match evidence and source graph. Support loading, empty, error and paginated states. |
| Graph exploration | Open a result, inspect properties and sources, follow typed relationships and expand a bounded neighborhood. Evaluate reuse of the existing `kg/1` viewer for this view. |
| Navigation and state | Link directly to results and nodes. Preserve the query, filters and position when navigating back. |
| Browser verification | Check keyboard access, narrow screens, permission boundaries and responsiveness on personal graphs and a larger catalogue. Measure time to first useful result and neighborhood render. |

Keep editing secondary. M4 supplies changes through MCP and HTTP. M6 adds
widget suggestions for a selection. M7 launches author-built templates.
Neither replaces the platform's search interface.

**Exit** — In a browser, start without IDs, search a topic, explain a match
from the displayed evidence, follow a relationship and return to the same
results. Reload a deep link. Check that inaccessible graphs never appear
in results, counts or neighbors. Compare the selected record with MCP.

## Stage 3 — Prove the complete widget workflow

Load the [acceptance scenario](docs/poc.md) through M4. Starting with a
subject and no graph ID, an agent discovers relevant data, registers or
selects a widget, displays it in an MCP App and reuses it in a browser app.

### M6 · Discover widgets and resolve their inputs · requires M2 and M5

- `listWidgets` exposes private widget interfaces and dependencies.
  The web UI suggests widgets that can display the current graph, node
  or fragment directly.
- `findWidgetInputs` returns paginated M5 evidence for each input. The
  calling agent reviews the records and supplies named bindings to
  `displayWidget`. One record may satisfy multiple roles.
- [Direct node selections](docs/discovery.md#direct-selections) require
  unambiguous `typeOnly` inputs. Ambiguous selections return unresolved
  names without widget code or props.

**Exit** — The same widget works from a data selection and from a subject
request. The user supplies neither node IDs nor field mappings. The agent
reviews evidence across accessible graphs, chooses one complete set of
inputs and submits the bindings through MCP.

### M7 · Launch a hosted template · requires M6

- Implement `createTemplate` and persist applications and ownership. Resolve named
  widget references and expose a launch URL that accepts a graph ID.
- Have the KG skill distinguish inline widget display from opening a template
  in a separate tab. Load graph data through the service after launch.

**Exit** — Pass every [POC check](docs/poc.md) from a clean start. Retain the
test inputs, tool calls and observed results. Identify any host limitations.

## Stage 4 — Make the service usable across accounts

### M8 · Add accounts and authorize MCP clients · requires M7

- Add web sign-in and explicit account linking. Start with Google and GitHub
  as proposed providers. Map each linked identity to the same internal user.
- Implement [MCP authorization](docs/authentication.md) for HTTP clients
  with OAuth 2.1, PKCE, protected resource metadata, consent, scoped tokens
  and a way to revoke connected clients from the web app.
- Enforce resource permissions for each account and limit MCP access to
  the scopes granted to each client.

**Exit** — Sign in with either linked provider and reopen the same graph
after a restore. Connect a read-only MCP client, confirm it can read but
cannot edit, then revoke it and verify access ends while web access continues.
A second account cannot discover private data through search, IDs or launch URLs.

### M9 · Share, clone, collaborate and publish · requires M8

- Grant access to selected nodes and edges through MCP and the web app.
  Support live references and independent copies with new IDs and provenance.
- Add private and shared widgets, source inspection, an unverified warning
  and reporting. Remember widget choices for a node, fragment or graph.
- Add editor permissions, revisions, conflict detection and publication of
  selected snapshots. Apply sharing and publication boundaries to search.

**Exit** — A recipient can inspect a fragment without discovering private
neighbors. Revoking a grant ends live access while an authorized clone
remains independently editable. A saved widget choice grants its author
no access to the data. Two editors can review changes across MCP and web.
A stale write cannot overwrite a newer edit. Later changes leave published
snapshots intact.

## Stage 5 — Deliver the paid service

### M10 · Pilot subscriptions · requires M9

Define paid capabilities from beta usage and measured costs. Add plan
management in the web app and entitlement checks in both backend modules.

**Exit** — Exercise signup, upgrade, cancellation and graph export in a billing
sandbox. Verify identical access decisions across clients and record cost per
active account before setting launch terms.
