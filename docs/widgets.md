---
type: Design decision
title: Widgets
description: How authors supply code and share components.
timestamp: 2026-12-23T22:03:48Z
---

# Widgets

A widget is a reusable JavaScript component with a declared input interface.
Developers and agents use the same `createWidget` tool. The platform supplies
the wrapper. Authors supply the widgets.

- Accept browser-ready JavaScript, an input description and dependencies.
  Declare React as a dependency and keep it out of the component bundle.
- The agent [reviews candidates](./discovery.md#m6-widget-calls) and binds
  named inputs. The backend validates the selection and supplies a reusable HTML
  wrapper. Each display result delivers the selected data, dependencies and
  widget module. The wrapper imports dependencies from esm.sh and starts React.
  The client runs the code. The backend neither executes nor compiles it.
- Set `typeOnly: true` on a node input when any record of that kind is
  suitable for [direct selection](./discovery.md#direct-selections).
  By default the caller must review and bind each node role explicitly.
- A widget can run alone as an MCP App or as a named component in a
  [template](./templates.md). The catalog exposes interfaces and dependencies.

M7 resolves each named reference to the current private widget at launch.
An update affects the next launch. A deleted widget or conflicting dependency
version prevents launch. See [template registration](./templates.md#m7-calls).

## Deferred

Sharing, trust warnings, reporting, nested widgets, ratings, screenshots
and publication review remain future work.
