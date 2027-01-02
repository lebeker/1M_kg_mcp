# Project context

Before changing a public graph operation, data format, application discovery,
or template contract, read [Skill integration](docs/skill-integration.md)
and the pinned source contracts it links. The [roadmap](ROADMAP.md) defines
delivery order, not a second product or data-format specification.

For changes across the skill/MCP boundary, identify the affected client
behavior and add or update an externally observable compatibility test.
Review against the pinned skill contract independently of the implementation
and its own tests. Resolve conflicting requirements before changing the contract.

## Engineering judgment

- Establish the intended outcome, available information, existing capabilities, and fundamental constraints before choosing an implementation, and keep every design decision traceable to them.
- Treat your own architectural decisions as falsifiable hypotheses and actively seek evidence that would invalidate them, especially when successive fixes increase complexity.
- Never grant a component responsibility for a decision unless it possesses both the information and the capability required to make that decision reliably.
- When a defect is discovered, identify the mistaken assumption that made it possible, reconsider every decision derived from that assumption, and correct the design at its source.
- Independently establish what would constitute convincing evidence of correctness from the user's perspective, then attempt to disprove your solution before presenting it as complete.

## Production dependencies

- Never introduce new production dependencies or change deployment requirements without explicit user approval. Before proposing either, demonstrate why the existing system cannot fulfill the requirement and why the proposed architectural change is necessary.
