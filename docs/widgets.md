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

Shared widgets carry an unverified flag and a visible warning so authors can
inspect them before reuse. Users can report a widget. A warning communicates
trust status and provides no execution isolation. Personal widgets need no
publication review.

## Deferred

Keep dependency versions grouped by library. Resolve incompatible combinations
when they arise. Whether templates pin widget revisions or follow updates is
open. Nested widgets, ratings, screenshots and review of popular widgets can wait.
