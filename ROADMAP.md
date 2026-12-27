# MCP implementation roadmap

**Stage 1 complete.** [M1](README.md#run-m1) and [M2](docs/m2.md) passed.
[M3](docs/discovery.md#m3-api) is in progress. The demo uses a test double.
Semantic ranking and binding quality still need verification with a real provider.

Each stage ends with a working result that the next stage can build on.

| Stage | Milestones | Result |
| --- | --- | --- |
| 1. Technical proof | M1–M2 | A real MCP host renders an author-supplied widget with the right data for each call. |
| 2. Product POC | M3–M5 | An agent finds graph data and uses the same widget in chat and in a full browser application. |
| 3. Hosted beta | M6–M8 | Separate users can manage apps, share graph fragments and clone them independently. |
| 4. Paid service | M9–M10 | Users can collaborate on persistent graphs and manage a subscription. |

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

## Stage 2 — Prove the complete workflow

**POC definition** — Starting with a subject and no graph ID, an agent can
discover relevant data, register or select a suitable widget, display it in
an MCP App and reuse it in a hosted application with its own interaction logic.
The [acceptance scenario](docs/poc.md) defines the inputs and expected results.

### M3 · Find graphs and resolve widget inputs · requires M1

- Load the test graphs through a `kg/1` importer. Search graphs, fragments
  and individual nodes. Include evidence for why each result matched.
- Implement [input binding](docs/discovery.md) for a node, a list of nodes
  and a graph description. Apply graph scope and type constraints before
  ranking by meaning. Return an explicit empty result when nothing fits.

**Exit** — A paraphrased query finds the expected fragment. A structurally
valid but irrelevant record ranks below it. An explicit graph ID confines
the search even when another graph has a better match.

### M4 · Discover widgets in both directions · requires M2 and M3

- Expose available widgets, interfaces and dependencies through MCP.
  Given selected data, suggest compatible widgets in the web UI.
- Given a widget and a subject, resolve its named inputs and display the
  result through M2. Show missing inputs when a match is incomplete.

**Exit** — The same widget works from a data selection and from a subject
request. The agent supplies neither hand-picked node IDs nor field mappings
for the subject request.

### M5 · Launch a hosted template · requires M4

- Implement `createTemplate` for full JavaScript applications. Resolve named
  widget references and expose a launch URL that accepts a graph ID.
- Have the KG skill distinguish inline widget display from opening a template
  in a separate tab. Load graph data through the service after launch.

**Exit** — Pass every [POC check](docs/poc.md) from a clean start. Retain the
test inputs, tool calls and observed results. Identify any host limitations.

The POC uses one test identity. It needs no production database, billing,
public catalog, new free template or integration with existing demo apps.

## Stage 3 — Make the service usable across accounts

### M6 · Persist data, add social sign-in and authorize MCP clients · requires M5

- Specify graph membership, external references, fragment boundaries and
  clone provenance. Compare [storage candidates](docs/architecture.md) using
  the POC queries, overlapping graphs, edits and fragment copies. Record
  latency, search quality and operating cost before choosing the stores.
- Add web sign-in and explicit account linking. Start with Google and GitHub
  as proposed providers. Map each linked identity to the same internal user.
- Implement [MCP authorization](docs/authentication.md) for HTTP clients
  with OAuth 2.1, PKCE, protected resource metadata, consent, scoped tokens
  and a way to revoke connected clients from the web app.
- Persist graphs, widgets, templates and ownership. Enforce resource
  permissions in shared operations and limit MCP access to granted scopes.

**Exit** — Sign in with either linked provider and reopen the same graph
after a restore. Connect a read-only MCP client, confirm it can read but
cannot edit, then revoke it and verify access ends while web access continues.
A second account cannot discover private data through search, IDs or launch URLs.

### M7 · Share and clone graph fragments · requires M6

Implement grants for selected nodes and edges. Distinguish a live reference
from a copy with its own IDs. Expose both through MCP and the web app.

**Exit** — A recipient can inspect the shared fragment without discovering
private neighbors. Editing a clone leaves the original intact. Revoking a
grant blocks future reads through the reference. An authorized copy remains independent.

### M8 · Share widgets and remember choices · requires M6

Add private and shared visibility, an unverified warning, source inspection
and reporting. Save user preferences for a node, fragment or graph.

**Exit** — A second user can inspect, report or select a shared widget.
Reopening the graph restores a compatible choice without granting the
widget author access to the graph.

## Stage 4 — Deliver paid collaboration

### M9 · Collaborate and publish · requires M7

Add graph revisions, editor permissions, conflict detection and publication
of a selected snapshot. Verify that search respects publication boundaries.

**Exit** — Two editors can review changes across MCP and web. A stale write
cannot erase a newer edit. Later changes leave the published snapshot intact.

### M10 · Pilot subscriptions · requires M8 and M9

Define paid capabilities from beta usage and measured costs. Add plan
management in the web app and entitlement checks in both backend modules.

**Exit** — Exercise signup, upgrade, cancellation and graph export in a billing
sandbox. Verify identical access decisions across clients and record cost per
active account before setting launch terms.
