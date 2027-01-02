---
type: Design decision
title: KG skill integration and compatibility
description: Shared product context, client contracts and application capabilities.
---

# KG skill integration and compatibility

The existing [KG skill](https://github.com/lebeker/1M_kg_skill) is a product
client, not a demo or an optional import utility. It lets an agent choose the
right application for a task, build and maintain a knowledge graph using the
application's conventions, and deliver an artifact a person can explore.
MCP extends this workflow with persistent graph operations, discovery and
hosted applications. The local skill remains usable without the service.

## Two execution modes

| Concern | Local skill | MCP-backed mode |
| --- | --- | --- |
| Graph | Portable kg/1 document and its companion files | Persistent graph accessed through authorized operations |
| Application | Standalone HTML plus its app declaration; no widget ID required | Hosted full template; individual widgets may additionally render in an MCP host |
| Application selection | Local catalogue and the selected app's declaration | Service discovery; the agent needs the same application semantics |
| Capabilities | Application-declared skills, plugins and tools run or are used in the agent environment | Application-declared agent capabilities remain relevant; browser JS dependencies are separate |

The graph model and application semantics are shared; persistence, resource
identifiers and deployment are not. A local app name is not a hosted widget
identifier. Do not equate the two or require a cloud ID to use a local app.
Where representations differ, document the mapping at the interface.

## Authoritative client context

The pre-MCP baseline is [skill-v0.0.61](https://github.com/lebeker/1M_kg_skill/tree/7393506d685ea118b58e96d563deeca74ba1ff62)
(commit `7393506d685ea118b58e96d563deeca74ba1ff62`).

The [M7 client](https://github.com/lebeker/1M_kg_skill/tree/96660a20eced1c8f6b1e5b0d8496f98f522606e4)
adds hosted discovery and launch while preserving the local kg/1 format.
Consult these pinned M7 sources before changing either side of the interface.

- [SKILL.md](https://github.com/lebeker/1M_kg_skill/blob/96660a20eced1c8f6b1e5b0d8496f98f522606e4/SKILL.md) — the agent workflow, workspace and application selection.
- [references/format.md](https://github.com/lebeker/1M_kg_skill/blob/96660a20eced1c8f6b1e5b0d8496f98f522606e4/references/format.md) — kg/1 field semantics, graph conventions and portability.
- [references/apps.md](https://github.com/lebeker/1M_kg_skill/blob/96660a20eced1c8f6b1e5b0d8496f98f522606e4/references/apps.md) — app declaration, discovery, requirements and local installation model.

These references are pinned so a review is reproducible. The skill owns the
existing file and application contracts; this repository owns the MCP and
hosted service interfaces. Check the current skill version when deliberately
updating compatibility and record the new pinned revision with the agreed
contract changes. Do not independently redefine existing fields or copy
the upstream specification into a second, drifting source of truth.

## Additional agent capabilities

An application declaration describes the domain-specific conventions and
capabilities an agent needs to build and use the graph. The existing skill
distinguishes required from recommended skills, plugins and tools. These
are separate from JS module dependencies needed to run a browser template.

The service's application discovery and template description must make those
requirements and recommendations available to the KG skill/agent, including
the purpose of the capability where supplied. The agent must be able to
distinguish a missing required capability from an optional enhancement,
and a declaration from a capability actually available in its host.
An installed app's own declaration is authoritative in local mode.

A selected hosted application must not lose the capability information when
handed back to the agent. Do not silently substitute a different application
because a dependency is missing. The MCP service neither executes the
agent's skills nor installs them through browser code. How additional skill
definitions are located, versioned and delivered to a host, and how the
host verifies availability, remain open design decisions. This is a
capability of the application-selection workflow, not a new JS package
dependency or a claim that delivery already works.

## Compatibility and acceptance

Prioritize the skill-to-service workflow over comprehensive import/export
or synchronization machinery. File exchange is useful at the boundary, but
passing an import/reimport test does not establish that the agent can use
the service.

Use these checks alongside the [POC scenario](./poc.md). The [M7 verification](./templates.md#m7-verification)
records which steps ran through the CLI and browser. A filesystem check can establish that a
skill file exists. The host must confirm whether it can use the capability.

| Check | Observable result |
| --- | --- |
| Application discovery | From a user task, the real KG skill can identify a suitable service app and its graph conventions and declared additional capabilities. |
| Capability handoff | Required and recommended capabilities remain distinct; a missing required skill/tool is reported rather than assumed available. |
| Graph operations | The skill can populate, read and change the selected graph through MCP with its intended field semantics and relationship endpoints; web and MCP retrieve the same data within the caller's permissions. |
| Delivery | The selected hosted template opens the intended graph; the offline skill continues to create and open a standalone local app without a hosted widget ID. |
| File compatibility (secondary) | An independently authored valid kg/1 fixture preserves schema-defined metadata, ordinary property values and relationships across the supported exchange path. |

A small regression fixture for M4: use a local graph with `meta.app` set
to `viewer`, an additional tool named `viewer`, and a node with ID
`viewer`. If the service normalizes the node's ID, the app name and
declared tool name must remain unchanged, while true relationship
references still resolve. Compare the first round trip to the original
document's semantics, not just to a subsequent export.

Generic custom-property strings are not necessarily references merely
because their contents match an ID. Any scheme for remapping embedded
references must distinguish them from literal values. The
[M4 exchange guide](./m4.md#import-identifiers) describes the service's
explicit tags for custom references. Keep divergent-copy reconciliation separate.

## Review checklist

For a change to a public interface:

1. Identify the affected user workflow, owning component and pinned
   upstream contract before choosing an implementation.
2. Determine which existing local semantics must remain valid in MCP mode.
   Document any intentional divergence rather than introducing it implicitly.
3. Derive acceptance fixtures from the skill's contract or actual skill
   output, independently of the new implementation. Check meaningful
   failure cases as well as happy paths; verify through the real client
   or record why that verification is not yet possible.

See the [roadmap](../ROADMAP.md) for milestone status and delivery order.
