---
type: Verification
title: Dgraph neighborhood traversal and pagination
---

# Neighborhood traversal and pagination

Dgraph's native traversal beat the application loop on median elapsed time
in all 11 **unpaginated** comparisons. That result led us to use native
traversal for [M4 neighborhoods](../m4.md#neighborhood-traversal).
Pagination changes the cost. It bounds how many records a caller receives
at once and repeats reachability work on subsequent requests.

## Current implementation with cursors

Each measurement follows `nextCursor` to completion with depth omitted.
Times are median milliseconds for one warm-up and three measured runs
per case, excluding fixture creation and result verification.
[Raw samples](pages.jsonl) include the page count, time to the first
page and cumulative time to consume all pages.

| Shape | Nodes | Edges | Page size | Pages | First page (ms) | All pages (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ring | 1,000 | 2,000 | 100 | 20 | 230.41 | 4,580.51 |
| Ring | 1,000 | 2,000 | 1,000 | 2 | 240.29 | 494.16 |
| Tree | 10,000 | 9,999 | 1,000 | 11 | 98.55 | 1,016.73 |

On the ring, the default page size took about 9.3 times as long to drain
as pages of 1,000. It also took longer than the old unpaginated application
loop in the earlier run. A page uses three database requests for access,
candidate selection and record retrieval. Dgraph may visit the entire
component to select candidates. No full result is cached. Use larger pages
to consume a large result, or stop as soon as the needed records arrive.
For an explicit whole-graph read that fits in memory, direct graph membership
avoids repeated traversal and includes disconnected nodes.

Reproduce with `pnpm --filter backend test --bench-neighborhood` after
[local setup](../../README.md#run-locally). The [runner](../../apps/backend/src/testing/neighborhood-bench.ts)
checks page bounds and every node and edge against generated fixtures,
including IDs, properties and stored direction. The samples above used the
runner directly on an isolated test stack.

## Original traversal comparison

[Backend baseline ef074b4](https://github.com/lebeker/1M_kg_mcp/commit/ef074b4)
used a breadth-first loop in TypeScript. The test bypassed the public
API caps with a nonbinding size parameter and infinite depth for unlimited
runs. Native DQL used a prototype that collected UIDs with `@recurse`
and fetched flat records within the same query. Both checked permissions
and filtered links by graph membership. Whole means a direct `Graphs.find`
call, measured only when the expected records were identical.

The table reports median milliseconds over 12 timed samples per method,
following three warm-ups and rotating method order. Server time sums
Dgraph's reported query latency for each run. It does not measure CPU use.
See the [CSV](neighborhood.csv) for minima, maxima, UID counters and combined
JSON request and response bytes from a separate pass.

| Shape | Graph size | Hops | Nodes / edges returned | App | Native | Whole | App / native requests | App / native server ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| ring | 10000 | 3 | 13 / 21 | 18.38 | 9.98 | — | 5 / 2 | 3.67 / 2.91 |
| tree | 1111 | 3 | 1111 / 1110 | 50.00 | 35.87 | 33.56 | 5 / 2 | 27.50 / 21.16 |
| mesh | 512 | 3 | 296 / 1212 | 32.57 | 20.00 | — | 5 / 2 | 12.66 / 9.42 |
| hub | 1001 | 2 | 1001 / 1000 | 53.50 | 33.14 | 28.08 | 4 / 2 | 28.93 / 20.32 |
| tree | 10000 | 4 | 10000 / 9999 | 399.28 | 344.09 | 346.84 | 6 / 2 | 281.93 / 246.63 |
| ring | 1000 | 25 | 101 / 197 | 94.82 | 30.23 | — | 27 / 2 | 18.35 / 20.30 |
| mesh | 512 | all | 512 / 4096 | 100.23 | 74.78 | 41.60 | 8 / 2 | 37.92 / 50.06 |
| hub | 1001 | all | 1001 / 1000 | 54.75 | 32.14 | 29.81 | 4 / 2 | 30.80 / 20.83 |
| split | 2222 | all | 1111 / 1110 | 70.00 | 40.86 | — | 6 / 2 | 36.59 / 25.91 |
| ring | 1000 | all | 1000 / 2000 | 804.11 | 335.06 | 46.42 | 253 / 2 | 210.01 / 311.94 |
| tree | 10000 | all | 10000 / 9999 | 621.38 | 463.95 | 414.36 | 7 / 2 | 437.80 / 366.76 |

The application loop used less cumulative database server time in three
cases. On the full ring, its 253 requests took 804 ms overall, despite
using only 210 ms of reported server time. Native recursion took 335 ms
overall and 312 ms of server time across two requests.

The ring links each node to its next two neighbors. Trees branch ten ways
with mixed edge directions. The hub has inward spokes. The mesh connects
to eight power-of-two offsets. The split fixture includes a 1,111-node tree
and 1,111 isolated nodes. Both traversals returned only the tree. Each
result was checked against an independent calculation over the fixture.

## Environment and interpretation

Both runs used Node 22.13.1 on ARM64, Dgraph v25.0.0, local Docker Compose
with six virtual CPUs and 11.66 GiB available to Docker, and one serial
client. Timings cover repository calls through decoded records. They exclude
HTTP or MCP delivery to the consumer. These were separate runs on synthetic
graphs. They do not establish peak memory use, concurrent throughput, cloud
costs, or performance relative to PostgreSQL or MongoDB.
