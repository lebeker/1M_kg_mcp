# MCP service roadmap

## 1. Build the MCP server

Define graph and tool contracts. Implement graph discovery, bounded queries
and edits. Use a small synthetic graph to verify that an MCP client can
find a node, follow a relationship, update a property and read back the change.

## 2. Add interactive MCP views

Build a graph widget and a detail panel. Define their data requirements,
actions and selection events. Verify that selecting a node updates the panel
and that a client without a UI can retrieve the same details.

## 3. Add a searchable widget and template registry

Let authors register versioned widgets and compose them into templates.
Expose compatibility checks through MCP so an agent can discover a suitable
view and explain which fields an incompatible view requires.

## 4. Connect the web workspace and hosted storage

Add accounts, graph ownership, persistent revisions and `kg/1` import and
export. Use the same widgets and access rules in both interfaces. Verify
that a web edit appears through MCP and that stale writes cannot overwrite it.

## 5. Enable collaboration, publishing and subscriptions

Support shared editing, published snapshots and subscription plans.
Test that revocation blocks private reads through both interfaces, published
snapshots remain stable and users can export their graphs after cancellation.

See the [project overview](README.md) for the proposed architecture.
