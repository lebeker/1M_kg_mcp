import { searchRequest } from '../../models/graph';
import { resolutionRequest } from '../../models/widget';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Caller } from '../../models/caller';
import { GraphOperations, LookupError } from '../../operations/graph';

export function registerGraphTools(server: McpServer, caller: Caller, graph: GraphOperations) {
  const annotations = { readOnlyHint: true, openWorldHint: false };
  function response(result: Record<string, unknown>) {
    return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result };
  }

  server.registerTool('searchGraphs', {
    annotations,
    description: 'Rank readable graphs, connected pairs and nodes by subject. Optionally constrain graphId and nodeType.',
    inputSchema: searchRequest,
  }, async request => response(await graph.search(caller, request)));

  server.registerTool('resolveInputs', {
    annotations,
    description: 'Resolve named widget input descriptions to a single typed node, a ranked list or a graph. Reports missing names.',
    inputSchema: resolutionRequest,
  }, async request => response(await graph.resolveInputs(caller, request)));

  server.registerTool('getNode', {
    annotations,
    description: 'Read one node by graph and node ID.',
    inputSchema: { graphId: z.string().min(1), id: z.string().min(1) },
  }, async ({ graphId, id }) => {
    try {
      return response(await graph.getNode(caller, graphId, id));
    } catch (error) {
      if (!(error instanceof LookupError)) throw error;
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
  });
}
