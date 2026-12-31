---
type: Design decision
title: M5 search storage and ranking
description: Why the service replaced the original pgvector plan with authorization-scoped Dgraph passage scoring.
timestamp: 2026-12-31
---

# M5 search storage and ranking

**Status: accepted for M5.** The decision supersedes the initial pgvector
direction; it does not change the product requirements for search, discovery,
or the [KG skill contract](skill-integration.md).

## Context and original plan

The [pre-M5 roadmap](https://github.com/lebeker/1M_kg_mcp/blob/47ee2d21a6952156f56d68ba2f18d5d247bccc07/ROADMAP.md)
specified enabling pgvector in M3 for M5. The
[pre-M5 storage note](https://github.com/lebeker/1M_kg_mcp/blob/47ee2d21a6952156f56d68ba2f18d5d247bccc07/docs/m3.md)
planned to resolve authorized graph UUIDs in Dgraph, filter vector queries in
PostgreSQL and reconcile embeddings by graph revision. PostgreSQL already
owned accounts and private widgets; Dgraph owned graph content, relationships,
memberships and authorization.

Search must find relevant graphs, nodes and relationship fragments across an
authorized subset of the catalogue, optionally filtered by graph, category
or kind. An inaccessible or out-of-scope record must not displace a useful
match. Edits, deletions and permission changes must be reflected in search.

## Alternatives and evidence

1. **PostgreSQL + pgvector (original plan).** Resolve the authorized graph
   set in Dgraph and query the separate vector store using that scope.
   This can be made correct with suitable filtered or exact ranking and
   revision validation. It requires maintaining a second derived copy of
   search data and reconciling changes across the two stores.
2. **Global approximate ranking followed by filtering.** In the original
   M5 experiment, global HNSW top-k followed by scope filtering recovered
   only 38.8% of the expected top ten across 5,248 eligible records. Exact
   scoring over the eligible set recovered 100% in the same experiment,
   with 40.78 ms p95. This result is evidence against post-filtering a
   global top-k, not against all HNSW or other approximate index strategies.
3. **Dgraph exact scoring on the authorized subset (selected).** Keep the
   derived search records with the graph data and define the eligible set
   from the caller's graph access, category and kind before ranking. This
   avoids the separate PostgreSQL vector copy and permits search-index
   publication to use the graph revision and the same store's transaction
   conflict key. The cost of exact scoring grows with the eligible set.

### Historical single-vector service comparison

The original M5 PR description reported a separate local experiment with
5,001 documents; the results below are retained for the decision history.

| Measurement | Dgraph | PostgreSQL + pgvector |
| --- | ---: | ---: |
| Warm p95 search latency | 38.9 ms | 17.1 ms |
| Initial incremental storage estimate, excluding WAL | 9.9 MiB | 20.0 MiB |
| Index rebuild, one run | 5.68 s | 8.43 s |

pgvector was faster on warm queries in that experiment, while the Dgraph
version used less estimated incremental storage and rebuilt faster in that
run. The choice is not a claim that Dgraph always outperforms pgvector;
authorization-scoped ranking, co-location with graph revisions and reducing
cross-store synchronization are the deciding considerations. These figures
predate the multilingual passage index and are not measurements of its
performance. No production or hosted cost conclusion follows from them.

## Implemented decision

- Dgraph stores graph, node and edge-fragment embeddings as derived passage
  records. Type, direction, property names and values, identifiers and long
  descriptions are indexed separately from the short result evidence.
- DQL ranks the authorized subset with exact vector math, retaining the best
  passage for each record. This is a deliberate departure from a separate ANN
  index, not a change to the expected search API results.
- Index publication uses a graph revision and model version; the next search
  refreshes dirty graphs and reuses unchanged record inputs. Explicit rebuild
  is available. The final permission/revision check prevents returning a
  result page based on a detected stale authorization snapshot.
- PostgreSQL remains the account and private-widget store. M5 uses stock
  PostgreSQL 17 on clean installations. Existing volumes may retain the
  old vector extension; no destructive PostgreSQL migration is needed.
- The initial English embedding model was replaced by multilingual E5
  passages to support English, Ukrainian and Russian graph content and
  queries without overwriting the original text. The model revision is
  pinned, and the index is rebuilt on version mismatch.

## Current evidence and limitations

See [M5 verification](m5.md) for the actual passage-index tests, queries,
rankings and timings. In the 5,002-node narrow-screen fixture, the first
fragment search including refresh took 8,438 ms, the repeat took 44 ms, and
a bounded graph overview returning 30 node summaries took 55 ms (3,108 bytes).
These individual observations are not p95 or a multi-tenant load test.

Exact scoring is linear in the eligible passage count, and on-demand refresh
adds cold-path latency. Passage count depends on graph content, not just
node count. The previous figures cannot establish the new version's storage
or rebuild costs. Before hosted beta or a scaling claim, benchmark
representative multilingual graphs, different access scopes, concurrent
edits/searches, cold and warm tail latency, passage count, vector storage
and rebuild cost. Reconsider prefiltered ANN, partitioned indices, or a
separate vector store if measurements warrant it; preserve authorization
before ranking and the revision consistency contract in any alternative.

Verification record: [PR #7](https://github.com/lebeker/1M_kg_mcp/pull/7).
