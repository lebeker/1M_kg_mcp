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

## Run locally

Use Node.js 22.13+, pnpm 10.32.1 and Docker Compose v2.
Automatic single-node binding and the full integration suite also need
a running local Ollama server on 127.0.0.1:11434 with `gemma4:12b`
(about 7.7 GB on the verification machine). Run `ollama pull gemma4:12b`
if absent. Without it, automatic single-node requests with candidates
return `unresolvedInputs`. Explicit bindings, selections, list and graph
retrieval work without Ollama. See [evidence handling](docs/discovery.md#single-node-evidence).

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate
pnpm build
pnpm test
pnpm start
```

Run `pnpm web` separately and open http://127.0.0.1:5186. Search by question or
topic, or use `pnpm lookup <graphId> <nodeId>` through MCP.
Use `pnpm mcp` in place of `pnpm start` for MCP alone on port 41731.

**Local use only.** All clients share the fixed local identity. The database
starts empty. Use [M4 graph operations and exchange](docs/m4.md) to create,
edit, traverse, import and export graphs through MCP or HTTP.
See [M5 search and discovery](docs/m5.md) for the MCP `search` tool,
HTTP filters, browser checks and `pnpm search:rebuild`. The first search
or test run needs network access to cache the embedding model.

See [M3 setup and measurements](docs/m3.md) and the historical
[M2 host verification](docs/m2.md).

See [M6 widget discovery](docs/discovery.md#m6-widget-calls) for selection,
subject search and MCP App display.
