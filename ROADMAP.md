# MCP implementation roadmap

**Stage 1 complete.** [M1](README.md#run-locally) and [M2](docs/m2.md) passed.
See [M3 implementation and verification](docs/m3.md) for persistent storage.

Each stage ends with a working result that the next stage can build on.

| Stage | Milestones | Result |
| --- | --- | --- |
| 1. Technical proof | M1–M2 | A real MCP host renders an author-supplied widget with the right data for each call. |
| 2. Graph database | M3–M5 | An agent can create, edit and search persistent graphs through MCP. |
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

### M3 · Select a database and persist graph data · requires M1 and M2

- Define stable IDs, graph membership, node and edge properties, ownership
  and external references. Specify how to represent fragment boundaries
  and clone provenance.
- Compare [storage candidates](docs/architecture.md) on graph traversal,
  overlapping graphs, edits and fragment copies. Record latency, operating
  cost and how each option supports filtered vector search. Document the
  choice and how M5 will index changes.
- Implement the database adapter, schema migrations and local setup.
  Persist graphs, nodes, edges, widgets and ownership. Keep synthetic
  fixtures and in-memory storage confined to tests.

**Exit** — Start with an empty database. Write a graph with two connected
nodes and a widget through the storage interface. Restart the backend and
database. Read back the same IDs, properties, edge and ownership without
reloading fixtures. Document how to repeat this from a clean checkout.

### M4 · Create and edit graphs through MCP and the web API · requires M3

- Expose shared operations to create, list, inspect, update and delete
  graphs, nodes and edges. Support neighborhood traversal by ID.
- Support batch writes and `kg/1` import and export. Define validation,
  transaction boundaries and error reporting for invalid references.
- Check write access before applying changes. Define what happens to
  incident edges when a node is deleted.

**Exit** — Starting with an empty database, an agent builds a graph through
MCP, edits it, traverses an edge and deletes a node. Verify the resulting
graph through the web API. Round-trip a `kg/1` export and verify that a
rejected write leaves the graph unchanged.

### M5 · Index and search live graph data · requires M4

- Generate embeddings and query a real vector index. Specify when creates,
  edits and deletions become searchable and how to rebuild the index.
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

## Stage 3 — Prove the complete widget workflow

Load the [acceptance scenario](docs/poc.md) through M4. Starting with a
subject and no graph ID, an agent discovers relevant data, registers or
selects a widget, displays it in an MCP App and reuses it in a browser app.

### M6 · Discover widgets and resolve their inputs · requires M2 and M5

- Implement [input binding](docs/discovery.md) for a single typed node,
  a list of typed nodes or a graph description using M5 search.
- Expose available widgets, interfaces and dependencies through MCP.
  Given selected data, suggest compatible widgets in the web UI.
- Given a widget and a subject, resolve its named inputs and display the
  result through M2. Show missing inputs when a match is incomplete.

**Exit** — The same widget works from a data selection and from a subject
request. The agent supplies neither hand-picked node IDs nor field mappings
for the subject request.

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
