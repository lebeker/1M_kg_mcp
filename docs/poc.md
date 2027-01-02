---
type: Acceptance scenario
title: MCP proof of concept
description: Test graph discovery, widget delivery and browser application launch.
---

# MCP proof of concept

**Passed in M7.** See the [clean-start results and replay instructions](./templates.md#m7-verification)
for the scripted workflow, tested host and limitations.

Can an agent answer “What do we have on cellular ageing
in yeast?” and turn the result into an interactive application without
changing the service code?

## Test inputs

Use synthetic records with stable IDs. These titles are test strings.

| Graph | ID | Type | Title |
| --- | --- | --- | --- |
| Biology | P1 | publication | Replicative lifespan in budding yeast |
| Biology | P2 | publication | Yeast fermentation temperatures |
| Biology | T1 | topic | Cellular ageing in yeast |
| Materials | P3 | publication | Ageing of steel components |

Connect T1 to P1. Give P1, P2 and P3 distinct summaries. Provide two
author-supplied JavaScript components through the same registration tool.
One accepts a list of publications and displays titles and summaries.
The other requires a topic. Neither contains the test IDs.

## Stage 1 check — two simultaneous calls

Register the publication widget. Request P1 and P3 in separate calls to
the same tool with the same widget. Keep both displays open and repeat in
reverse order. Check that each shows only its requested record. Capture the
host version, resource requests, delivered inputs and rendered titles.
If the host reuses HTML, test delivering the input with each tool result.

## Stage 2 checks — complete workflow

1. Ask the question above without a graph ID. Expect the Biology graph,
   the T1–P1 fragment and P1 as the highest ranked publication. T1 matches
   the words exactly but cannot fill a publication parameter.
2. Restrict the same request to Materials. P1 must disappear. Request a
   topic in Materials and expect no match. The tool must keep the scope.
3. Select P1 in the web interface. Expect the publication widget among
   compatible choices and the topic widget excluded. Repeat from MCP with
   `listWidgets` and `findWidgetInputs` using the original question. Verify P1
   appears first. Have the agent inspect the evidence, exclude irrelevant
   publications and pass its chosen IDs to `displayWidget` in one graph.
4. Have the author submit an application through `createTemplate`. It
   navigates topics, follows edges and passes the resulting publications
   to the registered component. Launch it through the KG skill in a new tab.
5. Inspect the launch response for a graph ID and absence of embedded graph
   records. Select T1 to see P1. Switch to all publications in Biology and
   verify that P2 appears alongside P1. The application controls this state.

**Pass condition** — Both stages pass without editing the host, inserting
test-specific logic into the service or manually transferring results between
steps. Record failures against the milestone that owns the behavior.
