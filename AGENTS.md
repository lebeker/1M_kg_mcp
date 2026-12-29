# Project context

Before changing a public graph operation, data format, application discovery,
or template contract, read [Skill integration](docs/skill-integration.md)
and the pinned source contracts it links. The [roadmap](ROADMAP.md) defines
delivery order, not a second product or data-format specification.

For changes across the skill/MCP boundary, identify the affected client
behavior and add or update an externally observable compatibility test.
Review against the pinned skill contract independently of the implementation
and its own tests. Resolve conflicting requirements before changing the contract.
