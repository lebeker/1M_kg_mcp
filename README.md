# 1M_kg_mcp

A proposed hosted service for building and sharing interactive knowledge
graph views through the Model Context Protocol (MCP) and a web workspace.

An agent can discover which views fit a graph, query the data and present
an interactive MCP App. In the web workspace, people can manage graphs,
compose views, invite collaborators and publish their work.

## How a view works

A **tool** performs a graph operation, such as finding related nodes.
A **widget** displays part of the graph and declares the data it needs.
A **template** connects widgets to tools and defines how they interact.

For example, selecting a node in a graph widget can update a detail panel
with its properties and connections. The agent can request the same details
as structured data when its host cannot display an interactive view.

The service will provide its own widgets and template registry. Graphs can
move in and out of the service in the portable `kg/1` format. A published
template can be reused with any compatible graph. Its users need separate
permission to access the underlying data.

## Proposed architecture

The MCP server and web API start as separate NestJS modules in one TypeScript
service. They share graph operations, storage and authorization. The MCP
module can run independently. React widgets use adapters for MCP Apps and
the web workspace.

This repository contains the design and [implementation roadmap](ROADMAP.md).
