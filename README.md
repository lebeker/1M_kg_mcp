# 1M_kg_mcp

A local prototype for building applications that use a knowledge graph
as their database. Agents and developers supply browser-ready JavaScript
through Model Context Protocol (MCP) tools.

A **widget** accepts a declared input. For example, an agent can ask for
papers on a topic and display the matching nodes in an interactive MCP App.

A **template** is a full application opened in a browser tab. It can combine
widgets with its own navigation and logic across an entire graph.

See the [implementation roadmap](ROADMAP.md), [POC acceptance scenario](docs/poc.md)
and [design decisions](docs/index.md).

## Run M1

Use Node.js 22.13+ and pnpm 10.32.1. From a clean checkout, run these
commands at the repository root. If Corepack reports a signing key error,
use a current Corepack or install pnpm 10.32.1 with npm.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm start
```

Leave the backend running. In another terminal run `pnpm web` and open
the URL Vite prints (normally http://127.0.0.1:5186). The page loads
Biology / P1 via `GET /api/graphs/biology/nodes/P1`. Vite forwards API
requests to the backend on port 41731.

In a third terminal run the SDK client against the Streamable HTTP endpoint
at `http://127.0.0.1:41731/mcp`. It calls `getNode` with `graphId` and `id`.

```sh
pnpm lookup biology P1
```

Both should show `demo-reader` and “Replicative lifespan in budding yeast”.
Try `pnpm lookup materials P3` for the second graph. The in-memory store
implements the shared Storage interface with the [POC fixtures](docs/poc.md).

Stop the backend with Ctrl+C and run `pnpm mcp` in its place. Repeat
`pnpm lookup biology P1`. Expect the same result. The following request
should now return HTTP 404 because the web module is absent.

```sh
curl -i http://127.0.0.1:41731/api/graphs/biology/nodes/P1
```

The integration tests launch both configurations on ephemeral ports, compare
the complete lookup results, and check access with a restricted caller.
Rebuild after backend changes.

**Local use only.** Both modes bind to loopback and inject the same test
caller with read grants on both graphs. Anyone who can reach the server
has those grants. Hosted authentication and widget rendering are outside M1.

## Run M2

See [widget registration, local host setup and test results](docs/m2.md).

## Run the M3 demo

**Temporary test setup.** The app uses in-memory test graphs and a dummy
search provider. The examples exercise API wiring only. Semantic search
is still pending.

After `pnpm build` and `pnpm start`, try a paraphrase through the web API.

```sh
curl -s http://127.0.0.1:41731/api/graphs/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"Studies on senescence of Saccharomyces cells","nodeType":"publication"}'
```

Expect Biology, the T1–P1 edge and P1 as the first publication.
See the [M3 API](docs/discovery.md#m3-api) for the equivalent MCP calls and
input resolution. Run `pnpm test` to check both transports.
