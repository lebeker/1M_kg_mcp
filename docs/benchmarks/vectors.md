---
type: Verification
title: Permission-scoped vector search
description: Dgraph 25.0.0 versus pgvector 0.8.1 on PostgreSQL 17 for M5.
---

# Permission-scoped vector search

M5 now stores vectors in Dgraph and uses an exact scan of the eligible UIDs.
For the local prototype the working gate was correct top-ten results after
authorization and warm retrieval below 100 ms p95 at about 5,000 accessible
records. PostgreSQL was faster. Dgraph met the gate and removed the separate
SQL cache, cross-store reconciliation, cleanup and advisory locking.

## Same-vector comparison

Run `pnpm --filter backend test --bench-vectors` after installing the workspace
dependencies and starting Docker. The [runner](../../apps/backend/benchmarks/vectors.cjs)
uses disposable volumes and its own SQL schema. [Recorded samples](vectors.jsonl)
include the query timings, selected PostgreSQL plan family and disk readings.

The test generated 6,272 node titles across 16 topics, four graphs and two
kinds. The same locally computed, normalized 384-dimensional MiniLM vectors
went to all three paths. Three graphs granted viewer access. The fourth
contained 1,024 private records including exact copies of all 16 query vectors.
Each scope ran three warmups and 32 measured searches, rotating store order.
Timings include client round trips and returning the IDs. The PG microbenchmark
already has authorized graph IDs. Dgraph also traverses the viewer grants.
Query encoding, evidence and the final permission check are excluded here.

Each cell shows median / p95 milliseconds and top-ten recall against an exact
SQL distance sort. Each response was checked for unauthorized IDs. There
were none. The benchmark compares top ten without M5's relevance threshold.

| Eligible records | pgvector | Dgraph exact | Dgraph global HNSW then filter |
|---|---:|---:|---:|
| 128 | 1.07 / 3.48 · 100% | 4.16 / 6.15 · 100% | 6.23 / 9.91 · 2.5% |
| 1,024 | 1.48 / 4.36 · 93.8% | 9.06 / 23.28 · 100% | 6.78 / 11.21 · 29.4% |
| 4,096 | 1.34 / 1.65 · 93.8% | 17.33 / 33.43 · 100% | 6.48 / 17.25 · 20.6% |
| All grants, 5,248 | 1.40 / 3.20 · 93.8% | 23.40 / 40.78 · 100% | 6.76 / 13.55 · 38.8% |
| Study across grants, 585 | 1.67 / 7.80 · 93.1% | 8.21 / 20.48 · 100% | 6.49 / 10.06 · 10.6% |
| Study in small graph, 15 | 1.02 / 1.67 · 100% | 3.72 / 7.94 · 100% | 5.81 / 9.22 · 0% |

PostgreSQL used a non-HNSW plan for the 128 and 15 record scopes and
iterative HNSW elsewhere. Dgraph `similar_to(...,10,...)` selects neighbors
globally before intersecting with allowed UIDs. Its low recall here measures
that strategy under selective permissions. It does not characterize unfiltered
HNSW quality. Overfetching could help but has no fixed safe bound below the
full corpus. The production path traverses grants and applies kind and category
constraints before DQL `math(vector dot $v)` on normalized vectors. Retrieval
work grows with eligible vectors. Rebenchmark before extrapolating to much
larger grants or concurrent users.

## Maintenance with precomputed vectors

| Operation | pgvector | Dgraph exact | Dgraph HNSW |
|---|---:|---:|---:|
| Initial writes | 6.67 s | 1.70 s | 44.90 s |
| Replace 64 vectors | 60 ms | 22 ms | 463 ms |
| Rewrite all 6,272 vectors | 2.14 s | 1.83 s | 36.18 s |

One run per operation, batches of 128, rotating stored values for replacement.
The shared encoder took another 5.36 s for the initial corpus. This measures
database writes with precomputed embeddings. A real rebuild also reads
records, creates documents and runs the model. PG stored M5-style evidence
and kinds alongside vectors. The Dgraph microbenchmark wrote vector predicates
on existing nodes. Raw float data alone takes 1,536 bytes per vector. The
PG relation used 25.0 MiB including 12.3 MiB of HNSW. Dgraph's posting
directory grew by 19.0 MiB for exact vectors and another 128.3 MiB while
building a separate HNSW predicate. These are transient file allocations
subject to flushes, retained versions and compaction. The two Dgraph tests
share the same volume. The numbers are estimates of local disk demand,
not steady-state bytes per vector.

## Whole search service during migration

The [service samples](vector-service.jsonl) cover a single graph with 2,500
nodes and 2,500 directed cites edges in a ring. Including the graph gives
5,001 documents. Titles cycled through eight topics followed by a report
number. This separate one-off comparison used the previous compiled
pgvector SearchIndex and the new Dgraph SearchIndex, sharing the graph,
document construction and model. The adapter restored the old graph
version query and document iterator. The repeatable runner above measures
the storage paths independently of the retired backend.

| Service operation | pgvector | Native Dgraph |
|---|---:|---:|
| Initial search including embedding, model loaded | 9.57 s | 5.75 s |
| 24 warm searches, median | 13.2 ms | 26.1 ms |
| 24 warm searches, p95 | 17.1 ms | 38.9 ms |
| First search after changing one node, median of five | 127.4 ms | 127.4 ms |
| Forced rebuild with embedding | 8.43 s | 5.68 s |
| Incremental storage after initial build, excluding WAL | 20.0 MiB | 9.9 MiB |
| Incremental storage after edits and rebuild, excluding WAL | 30.6 MiB | 18.8 MiB |

Warm searches alternated order over the eight topics. Every edit changed
one label and affected two incident fragments. Times include encoding,
authorization, reading evidence and the revision guard. No browser or MCP
transport time is included. Each store ran one initial load and one full
rebuild in this comparison. Earlier development runs ranged from 6.15 to
6.67 s for PG and 6.39 to 6.72 s for Dgraph rebuilds, including one where
PG won. Expect similar rebuild costs when encoding dominates. Local Docker
load varied and some measurements overlapped with other tests.

PG figures use pg_total_relation_size for search_records including indexes.
Dgraph estimates subtract the original graph's posting directory allocation
from du -sk /dgraph/p after a 3.5 second settling delay. Dgraph's separate
WAL grew by 8.6 MiB on the initial build and another 8.0 MiB by the end.
PG WAL was not measured. Neither number measures long-term disk use after
compaction or vacuum. Keeping embeddings in the graph removes duplicated
text and SQL cleanup. It still costs a scan of the changed graph's searchable
fields per refresh and one atomic mutation per changed graph. Mutation size,
memory and latency on much larger graphs remain untested.

## Existing healthcare graph

Before retiring the local SQL tables, the ten comparisons covered all six
condition labels, hearing, blood sugar, diabetes fragments and kidney
conditions. The initial prototype changed the order of the encoder batches
and reordered some near-ties. Restoring graph, then node, then fragment
order gave identical ranked IDs and evidence on all ten checks, ignoring
floating-point score differences. The migrated store had 168 vectors for
one graph, 80 nodes and 87 fragments. The full kg/1 export matched the
original MCP export after sorting by ID. The hearing condition still bound
to the existing diagnosis widget.
