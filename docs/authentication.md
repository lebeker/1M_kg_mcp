---
type: Design proposal
title: Authentication and authorization
description: Web sign-in, account linking and MCP client access.
timestamp: 2026-12-24T11:09:17Z
---

# Authentication and authorization

## M1 and M2 — Shared identity

The [backend modules](./architecture.md) resolve credentials into a common
caller identity. Shared operations check the user's rights to each resource.
An isolated POC can inject a fixed test identity. Hosted deployments disable
this option and reject missing or invalid credentials on protected endpoints.

## M6 — Web sign-in

Proposed initial providers are Google and GitHub. Consider Apple later.
On first sign-in, associate the provider and its stable user ID with an
internal account. To link another provider, the signed-in user proves
control of that identity. Matching email addresses alone never merge accounts.

Passport.js is a candidate for social login. The choice of OAuth authorization
server remains open. A managed provider could handle both functions.

## M6 — Remote MCP access

1. The HTTP MCP server advertises its authorization server through OAuth
   protected resource metadata. The client starts an OAuth 2.1 authorization
   code flow with PKCE.
2. The user signs in and approves access for that client. The authorization
   server issues a token intended for this MCP resource.
3. The MCP module validates the token, including issuer, audience and expiry.
   Each operation requires both the relevant scope and the user's permission
   on the resource. A graph read grant cannot authorize a graph edit.
4. The web app lists connected clients and their grants. Revoking a grant
   blocks further access and token renewal for that grant while preserving
   the user's web session.

Use the [MCP authorization specification](https://modelcontextprotocol.io/specification/latest/basic/authorization)
for discovery and token handling.
