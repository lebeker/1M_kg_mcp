# M3 implementation plan

**Goal** — Start with an empty database, support CRUD for graphs, nodes, edges and private widgets, restart the entire stack and recover retained records with their original IDs, properties and ownership.

## 1. Set up persistent storage

| Store | Responsibility |
| --- | --- |
| PostgreSQL | Account IDs and private widgets |
| Dgraph | User roots, graphs, access roles, nodes, typed edges and properties for graphs of every size |
| pgvector | Enable and verify the PostgreSQL extension in M3. Build semantic search in M5. |

Add Docker Compose with pinned versions, persistent volumes, health checks and example configuration. Use one Dgraph deployment without dependencies on Enterprise features. Provide repeatable PostgreSQL migrations and Dgraph schema updates. Fail clearly if storage is unavailable.

## 2. Entities and ownership

Application IDs are stable UUIDs. Dgraph UIDs stay inside the adapter. An optional `externalId` preserves an imported identifier within its graph.

| Entity | Core fields | Meaning and storage |
| --- | --- | --- |
| User | `userId` | PostgreSQL `users` owns the account. The Dgraph user root holds its UUID and access edges. |
| Graph | `graphId`, `title`, `description`, `properties` | One Dgraph Graph root owns its UUID, title, description and properties. Nodes point to it via `kg.memberOf`. |
| GraphMember | `graphId`, `userId`, `role` | Dgraph User → Graph via `kg.access` with a role facet. Exactly one owner per graph. Other members are editors or viewers. |
| Node | `nodeId`, `externalId?`, `kind`, `label`, `description?`, `properties` | Dgraph node. Its membership link points to one graph root in M3. The graph ID scopes access independently of node identity. |
| Edge | `edgeId`, `fromNodeId`, `toNodeId`, `type`, `label`, `direction`, `properties` | Native Dgraph relationship between nodes of the same graph. Map the type to a predicate and preserve the original label, direction, ID and metadata on the edge. |
| Widget | `widgetId`, `ownerId`, `name`, `code`, `inputs`, `dependencies` | PostgreSQL `widgets`. A private component belongs to a user and can be reused across graphs. |

A user can belong to many graphs. A graph can have many members. Dgraph commits the owner edge, graph root, nodes and typed relationships in one transaction. Local startup registers the fixed caller. Graph creation and grants require existing accounts. Dgraph checks the caller’s role in each scoped read and update.

### Model checks

- Test the selected Dgraph version with distinct edge types and repeated edges between the same endpoints. Verify that writes preserve edge identity and metadata. Reject unsupported writes explicitly before they can overwrite data.
- Document how external references, fragment boundaries and clone provenance would be represented for M9.

## 3. Files and modules

Paths are relative to the repository root. Keep the existing NestJS modules. Both MCP and HTTP call `OperationsModule`, which uses the `Storage` contract exported by `StorageModule`.

| Path | Responsibility |
| --- | --- |
| `compose.yaml`, `.env.example` | Database services, local connection settings, volumes and health checks. |
| `apps/backend/migrations/postgres/001_initial.sql` | Enable pgvector. Create tables, constraints and indexes. |
| `apps/backend/migrations/dgraph/001_entities.dql` | Define graph roots, membership, application ID lookups and base predicates. |
| `apps/backend/src/storage/migrate.ts` | Run PostgreSQL migrations and apply the Dgraph schema. Expose a root `pnpm db:migrate` command. |
| `apps/web/src/main.tsx` | Accept real graph and node IDs and handle an empty installation. |
| `docs/m3.md` | Record setup, schema decisions, restart checks and measurements. |

### Backend under `apps/backend/src/`

| Path | Responsibility |
| --- | --- |
| `models/user.ts` | User identity and the NestJS injection token for the current user. |
| `models/graph.ts`, `models/graph-member.ts` | Graph metadata and roles. |
| `models/node.ts`, `models/edge.ts`, `models/widget.ts` | Node, edge and widget types and validation. |
| `storage/storage.ts`, `storage/storage.module.ts` | Extend the contract and replace the runtime `MemoryStorage` binding with `PersistentStorage`. |
| `storage/persistent.storage.ts` | Dispatch graph operations to Dgraph and account and widget operations to PostgreSQL. |
| `storage/postgres/client.ts`, `storage/postgres/users.ts`, `storage/postgres/widgets.ts` | Connection pool, transactions, users and widgets. |
| `storage/dgraph/client.ts`, `storage/dgraph/graph.ts`, `storage/dgraph/predicates.ts`, `storage/dgraph/access.ts`, `storage/dgraph/properties.ts` | Client lifecycle, scoped reads and writes, typed edges and predicate mapping. |
| `storage/dgraph/edit.ts` | Replace graph details, edit nodes and typed edges, remove incident edges and delete graphs atomically. |
| `operations/graph.ts`, `operations/widgets.ts`, `operations/binding.ts` | Enforce roles and ownership, load graph data and preserve explicit widget bindings. Register providers in `operations/operations.module.ts`. |
| `config.ts`, `main.ts`, `client.ts` | Database configuration, local caller setup and explicit CLI lookup arguments. |
| `testing/fixtures/`, `testing/database.ts` | Test data and isolated database setup. Remove `storage/memory.storage.ts` from runtime. |
| `crud.test.ts`, `storage.test.ts`, `lookup.test.ts`, `widgets.test.ts` | Storage acceptance checks and M1/M2 regressions. |

## 4. Connect the backend

- Provide create, read, update and delete operations for graphs, nodes, edges and private widgets. Graph updates replace metadata only. Only owners can delete graphs or revoke access.
- Keep the fixed local identity. Replace hardcoded grants with Dgraph access edges. Owners manage access, editors can modify content and viewers can read.
- Check the caller and graph scope in shared operations. Constrain every traversal to the authorized graph. Test that knowing another graph’s node ID grants no access.
- Use a single Dgraph upsert for graph creation. Retry the same payload safely after a lost response.
- Remove runtime fixtures, in-memory fallback and hardcoded graph IDs from the backend, CLI and web page. Keep M1 lookup and M2 widget display working with persisted data.

## 5. Verify and document

1. Start clean, apply migrations twice and verify that no demo graphs appear.
2. Through the storage interface, create two connected nodes in a graph and register a private widget. Record IDs, properties, edge type, roles and widget contents.
3. Restart PostgreSQL, Dgraph and the backend without reseeding. Compare every recorded value. Repeat lookup through MCP and HTTP and display the widget.
4. Test denied reads and writes, replacement, cascading deletion, concurrent edits, invalid edges, interrupted creation and retries. Run the existing M1 and M2 tests against isolated databases.
5. Measure traversal, edits and fragment copies on personal graphs and a larger generated catalogue. Record latency, memory and disk usage. Document how M5 will filter by access and refresh the index after changes.
6. Publish clean-checkout commands and observed results in the repository. Run the workspace build and tests.

**Scope** — M4 exposes operations through MCP and HTTP and adds batches and `kg/1` import/export. M5 adds search and a discovery web app. M3 introduces no substitute search implementation.
